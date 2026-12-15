// Klubbpiloter fra flightlog.org: tolking og lagring av sidene som bokmerket henter i brukerens nettleser.
// Serveren henter ingenting selv.
// Lista over klubbene i landet lagres i ext_clubs, og eieren velger hvilke klubber som hentes (harvest). For hver klubb:
// Første gang: klubbsiden (pilotene) → hver pilots egen turliste med alle sider (all historikk, alle land) → spor.
// Senere: klubbsiden → klubbens turliste for i år og i fjor (nye turer) → nye spor. Nye piloter får full historikk.
import { importExt, clubList } from './ext.js';

const CLS = { e3u: 'PG', f1c: 'SPG', v9n: 'PPG', k7m: 'PPG-T', j4p: 'PPG', tgf: 'HG', q8s: 'SEIL', b5y: 'BALLONG' }; // q8s = seilfly, b5y = varmluftsballong // j4p = paramotor-trike, telles som PPG (ikonet lagres i icon)

export async function syncSchema(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS ext_sync (owner TEXT PRIMARY KEY, club_id TEXT NOT NULL, country_id TEXT NOT NULL, self_id TEXT,
    club_name TEXT, last_run INTEGER, updated_at INTEGER)`).run();
  // full_at: når hele turlisten til piloten sist ble hentet
  try { await db.prepare('ALTER TABLE ext_pilots ADD COLUMN full_at INTEGER').run(); } catch { /* finnes */ }
  // merged_into: piloten er slått sammen med en annen (samme person med flere flightlog-kontoer)
  try { await db.prepare('ALTER TABLE ext_pilots ADD COLUMN merged_into TEXT').run(); } catch { /* finnes */ }
  // scope: NULL = klubbpilot, 'start' = pilot utenfor klubben, funnet på et startsted der eieren fløy samme dag
  try { await db.prepare('ALTER TABLE ext_pilots ADD COLUMN scope TEXT').run(); } catch { /* finnes */ }
  // Startsteder og datoer som er sjekket for andre piloter (startstedssiden hos flightlog, a=42)
  await db.prepare(`CREATE TABLE IF NOT EXISTS ext_start_scans (owner TEXT NOT NULL, start_id TEXT NOT NULL, date TEXT NOT NULL, scanned_at INTEGER,
    PRIMARY KEY (owner, start_id, date))`).run();
  // fl_club: klubben hos flightlog som piloten hører til (id i ext_clubs)
  try { await db.prepare('ALTER TABLE ext_pilots ADD COLUMN fl_club TEXT').run(); } catch { /* finnes */ }
  // Klubbene i landet hos flightlog (navn og antall piloter), og om eieren henter turene deres (harvest)
  await db.prepare(`CREATE TABLE IF NOT EXISTS ext_clubs (owner TEXT NOT NULL, id TEXT NOT NULL, country_id TEXT NOT NULL, name TEXT, members INTEGER,
    harvest INTEGER DEFAULT 0, last_run INTEGER, updated_at INTEGER, PRIMARY KEY (owner, id))`).run();
  // prev_run: når klubbens turliste for i fjor sist ble hentet (den hentes ikke hver gang, se bokmerket)
  try { await db.prepare('ALTER TABLE ext_clubs ADD COLUMN prev_run INTEGER').run(); } catch { /* finnes */ }
  // Fra én klubb til flere, én gang per eier (så lenge eieren ikke har noen klubber i ext_clubs): klubbpilotene hører til
  // klubben i ext_sync, og den klubben blir den første valgte klubben. Sjekken først, så pilottabellen bare leses når det trengs.
  const legacy = await db.prepare(`SELECT 1 AS x FROM ext_sync s WHERE s.club_id != ''
    AND NOT EXISTS (SELECT 1 FROM ext_clubs c WHERE c.owner = s.owner) LIMIT 1`).first();
  if (legacy) await db.batch([
    db.prepare(`UPDATE ext_pilots SET fl_club = (SELECT s.club_id FROM ext_sync s WHERE s.owner = ext_pilots.owner AND s.club_id != '')
      WHERE fl_club IS NULL AND scope IS NULL AND owner IN (SELECT owner FROM ext_sync WHERE club_id != '')
      AND NOT EXISTS (SELECT 1 FROM ext_clubs c WHERE c.owner = ext_pilots.owner)`),
    db.prepare(`INSERT INTO ext_clubs (owner, id, country_id, name, harvest, last_run, updated_at)
      SELECT s.owner, s.club_id, s.country_id, s.club_name, 1, s.last_run, s.updated_at FROM ext_sync s
      WHERE s.club_id != '' AND NOT EXISTS (SELECT 1 FROM ext_clubs c WHERE c.owner = s.owner)`),
  ]);
}

// ---------- Tolking av HTML (Workeren har ikke DOMParser) ----------
const DIGITS = /^\d{1,6}$/;
const PILOT = /a=28&(?:amp;)?user_id=(\d+)['"]?\s*>([^<]+)</g;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const text = (h) => String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m)
  .replace(/[ \t\r]+/g, ' ').trim();
const rows = (html) => html.split(/<tr[\s>]/i).slice(1).map((r) => r.split(/<\/tr>/i)[0]);
const cells = (row) => row.split(/<td\b[^>]*>/i).slice(1).map((c) => c.split(/<\/td>/i)[0]);
const icons = (h) => [...h.matchAll(/h7=(\w{3})/g)].map((x) => x[1]);
const dur = (t) => { const m = t.match(/(\d+):(\d+)(?:\s*\/\s*(\d+))?/); return m ? { sec: (+m[1] * 60 + +m[2]) * 60, starts: m[3] ? +m[3] : 1 } : { sec: 0, starts: 1 }; };
const km = (t) => { const m = t.match(/([\d.]+)\s*km/); return m ? +m[1] : 0; };
function startOf(h) {
  const s = h.match(/start_id=(\d+)[^>]*>([^<]*)</), c = h.match(/a=47&(?:amp;)?country_id=(\d+)/);
  return { startId: s ? s[1] : null, takeoff: s ? text(s[2]) : null, countryId: c ? c[1] : null };
}
function gliderOf(t) { return { glider: t.replace(/\s*\(Multiplace\)\s*$/i, '').trim().slice(0, 120), multiplace: /\(Multiplace\)/i.test(t) }; }

// Klubblista for et land: én rad per klubb, med lenke til klubbsiden og antall piloter. Klubber som er lagt ned hos
// flightlog, har navn som begynner på «Øø» og tas ikke med.
export function parseClubCatalogue(html, countryId) {
  const out = new Map();
  for (const r of rows(html)) {
    const a = r.match(/<a\s[^>]*href=['"]?([^'" >]*)['"]?[^>]*>([^<]+)<\/a>/i);
    if (!a || !/[?&](?:amp;)?a=26(?:&|$)/.test(a[1])) continue;
    const id = (a[1].match(/club_id=(\d{1,6})(?:&|$)/) || [])[1], name = text(a[2]);
    if (!id || !name || /^Øø/i.test(name) || out.has(id)) continue;
    const c = cells(r), members = c.length > 1 ? parseInt(text(c[1]), 10) : NaN;
    out.set(id, { id, countryId: String(countryId), name: name.slice(0, 120), members: Number.isFinite(members) ? members : null });
  }
  return [...out.values()];
}

export function parseClub(html) {
  // Tittelen: «International Flightlog - Pilots/Clubs - Norway - <klubb>». Lenkene er skrevet uten, med ' og med ".
  const title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1], name = title && /Pilots\/Clubs/.test(title) ? title.split(' - ').pop() : null;
  const pilots = new Map();
  for (const m of html.matchAll(PILOT)) if (!pilots.has(m[1])) pilots.set(m[1], text(m[2]));
  return { name: name ? text(name) : null, pilots: [...pilots].map(([extId, n]) => ({ extId, name: n })) };
}

// Pilotens egen turliste (a=28): kolonner ikon | dato tid + land : startsted | vinge | tid | D | OD | kommentar (lagres ikke)
export function parsePilotPage(html, uid) {
  const out = [];
  let n = 0;
  for (const r of rows(html)) {
    const trip = r.match(/a=34&(?:amp;)?user_id=(\d+)&(?:amp;)?trip_id=(\d+)/);
    if (!trip || trip[1] !== uid) continue;
    const c = cells(r);
    if (c.length < 6) continue;
    n++;
    const ic = icons(c[0]), d = text(c[1]).match(/(\d{4}-\d{2}-\d{2})\s*(\d{1,2}:\d{2})?/), du = dur(text(c[3]));
    if (!d) continue;
    out.push({ tripId: trip[2], pilotExtId: uid, date: d[1], time: d[2] || '', durationSec: du.sec, starts: du.starts, distanceKm: km(text(c[4])), odKm: km(text(c[5])),
      ...gliderOf(text(c[2])), cls: CLS[ic[ic.length - 1]] || 'ANNET', icon: ic[ic.length - 1] || null, hasTrack: ic.includes('k9r') || ic.includes('p3t'), ...startOf(c[1]) });
  }
  return { rows: n, flights: out };
}

// Klubbens turliste (a=43): datorader, startstedrader, så turer: tid | ikon | pilot<br>vinge | tid | km | kommentar (lagres ikke).
// Startstedssiden (a=42) har samme rader, men uten startstedrader, og pilotcella har også pilotens klubb (a=43-lenke).
export function parseClubList(html) {
  const out = [], pilots = new Map();
  let date = null, start = null, n = 0;
  for (const r of rows(html)) {
    const c = cells(r);
    const dm = c.length === 1 && text(c[0]).match(/^(\d{4}-\d{2}-\d{2})$/);
    if (dm) { date = dm[1]; start = null; continue; }
    const trip = r.match(/a=34&(?:amp;)?user_id=(\d+)&(?:amp;)?trip_id=(\d+)/);
    if (!trip) { if (/start_id=\d+/.test(r)) start = startOf(r); continue; }
    if (c.length < 5 || !date) continue;
    n++;
    const pm = [...c[2].matchAll(PILOT)][0], cm = c[2].match(/a=43&[^>]*club_id=(\d+)[^>]*>([^<]+)</);
    if (pm) pilots.set(pm[1], { name: text(pm[2]), club: cm ? text(cm[2]) : null, flClub: cm ? cm[1] : null });
    const ic = icons(c[1]), du = dur(text(c[3])), parts = c[2].split(/<br\s*\/?>/i);
    out.push({ tripId: trip[2], pilotExtId: trip[1], date, time: (text(c[0]).match(/\d{1,2}:\d{2}/) || [''])[0], durationSec: du.sec, starts: du.starts,
      distanceKm: km(text(c[4])), ...gliderOf(text(parts[1] || '')), cls: CLS[ic[ic.length - 1]] || 'ANNET', icon: ic[ic.length - 1] || null,
      hasTrack: ic.includes('k9r') || ic.includes('p3t'), ...(start || {}) });
  }
  return { rows: n, flights: out, pilots: [...pilots].map(([extId, p]) => ({ extId, ...p })) };
}

// Startstedssiden (a=42) for ett år: bare turene på de gitte datoene. Startstedet kommer fra forespørselen, navnet fra tittelen
// («… - Takeoffs - <land> - <startsted> - Flights»).
export function parseStartList(html, startId, countryId, dates) {
  const r = parseClubList(html), want = new Set(dates);
  const t = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || '', parts = text(t).split(' - ');
  const takeoff = /Takeoffs/.test(t) && parts.length >= 4 ? parts.slice(3, -1).join(' - ') || null : null;
  const flights = r.flights.filter((f) => want.has(f.date)).map((f) => ({ ...f, startId, countryId, takeoff: takeoff || f.takeoff || null }));
  const ids = new Set(flights.map((f) => f.pilotExtId));
  return { rows: r.rows, flights, pilots: r.pilots.filter((p) => ids.has(p.extId)) };
}

// ---------- API (bare innlogget eier) ----------
// Det bokmerket trenger: flightlog-ID-en til eieren, klubbene (valgte og kjente), piloter med hele historikken og sperrede.
export async function getSync(db, owner) {
  const [r, clubs] = await Promise.all([db.prepare('SELECT * FROM ext_sync WHERE owner = ?').bind(owner).first(), clubList(db, owner)]);
  if (!r && !clubs.length) return null;
  const { results } = await db.prepare('SELECT ext_id FROM ext_pilots WHERE owner = ? AND full_at IS NOT NULL').bind(owner).all();
  const blocked = (await db.prepare('SELECT id FROM ext_blocked WHERE owner = ?').bind(owner).all()).results.map((x) => x.id.slice(3));
  return { selfId: r ? r.self_id : null, lastRun: r ? r.last_run : null, clubs, donePilots: results.map((x) => x.ext_id), blocked };
}

export async function syncRoutes(path, m, req, env, me, h) {
  if (!path.startsWith('/ext/sync')) return null;
  if (!me) return h.err(401, 'Ikke logget inn');
  const db = env.DB;
  if (path === '/ext/sync' && m === 'GET') return h.json({ sync: await getSync(db, me.id) });
  // Eierens egen flightlog-ID, så egne turer ikke lagres som en klubbpilots
  if (path === '/ext/sync' && m === 'PUT') {
    const b = await h.readBody(req, 1000);
    const self = /^\d{1,9}$/.test(String(b.selfId || '')) ? String(b.selfId) : null;
    if (self) await db.prepare(`INSERT INTO ext_sync (owner, club_id, country_id, self_id, updated_at) VALUES (?1, '', '', ?2, ?3)
      ON CONFLICT(owner) DO UPDATE SET self_id = ?2, updated_at = ?3`).bind(me.id, self, Date.now()).run();
    return h.json({ sync: await getSync(db, me.id) });
  }
  // Velg eller fjern mange klubber på én gang («Velg alle» / «Fjern alle»). Ukjente ID-er gjør ingenting.
  if (path === '/ext/sync/clubs' && m === 'PUT') {
    const b = await h.readBody(req, 20000);
    const ids = Array.isArray(b.ids) ? b.ids.map(String).filter((x) => /^\d{1,6}$/.test(x)).slice(0, 1000) : [];
    if (!ids.length) return h.err(400, 'Mangler klubber');
    await db.prepare('UPDATE ext_clubs SET harvest = ?1, updated_at = ?2 WHERE owner = ?3 AND id IN (SELECT value FROM json_each(?4))')
      .bind(b.harvest ? 1 : 0, Date.now(), me.id, JSON.stringify(ids)).run();
    return h.json({ clubs: await clubList(db, me.id) });
  }
  // Velg eller fjern en klubb fra hentingen. Klubben må finnes i lista over klubber.
  const rc = path.match(/^\/ext\/sync\/clubs\/(\d{1,6})$/);
  if (rc && m === 'PUT') {
    const b = await h.readBody(req, 1000);
    if (!(await db.prepare('SELECT 1 AS x FROM ext_clubs WHERE owner = ? AND id = ?').bind(me.id, rc[1]).first())) return h.err(404, 'Ukjent klubb');
    await db.prepare('UPDATE ext_clubs SET harvest = ?1, updated_at = ?2 WHERE owner = ?3 AND id = ?4').bind(b.harvest ? 1 : 0, Date.now(), me.id, rc[1]).run();
    return h.json({ clubs: await clubList(db, me.id) });
  }
  // En side fra flightlog.org, hentet av bokmerket: tolkes her og lagres. HTML-en lagres ikke.
  if (path === '/ext/sync/page' && m === 'POST') {
    const b = await h.readBody(req, 6e6);
    if (typeof b.html !== 'string') return h.err(400, 'Mangler side');
    const sync = await db.prepare('SELECT self_id FROM ext_sync WHERE owner = ?').bind(me.id).first();
    const selfId = sync ? sync.self_id : null;
    const self = (x) => !selfId || (x.pilotExtId !== selfId && x.extId !== selfId);
    // Lista over klubbene i et land. Piloter som bare har klubbnavnet (fra startstedene), får klubben ut fra navnet.
    if (b.kind === 'clubs' && /^\d{1,5}$/.test(String(b.countryId))) {
      const list = parseClubCatalogue(b.html, String(b.countryId)).slice(0, 1000), now = Date.now();
      const st = list.map((c) => db.prepare(`INSERT INTO ext_clubs (owner, id, country_id, name, members, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(owner, id) DO UPDATE SET country_id = ?3, name = ?4, members = ?5, updated_at = ?6`).bind(me.id, c.id, c.countryId, c.name, c.members, now));
      for (let i = 0; i < st.length; i += 100) await db.batch(st.slice(i, i + 100));
      await db.prepare(`UPDATE ext_pilots SET fl_club = (SELECT c.id FROM ext_clubs c WHERE c.owner = ext_pilots.owner AND c.name = ext_pilots.club ORDER BY c.members DESC LIMIT 1)
        WHERE owner = ? AND fl_club IS NULL AND club IS NOT NULL`).bind(me.id).run();
      return h.json({ clubs: list.length });
    }
    if (b.kind === 'pilot' && /^\d{1,9}$/.test(String(b.uid))) {
      if (String(b.uid) === selfId) return h.json({ rows: 0, saved: 0 });
      const r = parsePilotPage(b.html, String(b.uid));
      const saved = await importExt(db, me.id, [], r.flights);
      if (r.rows < 1000) await db.prepare('UPDATE ext_pilots SET full_at = ? WHERE owner = ? AND id = ?').bind(Date.now(), me.id, 'fl-' + b.uid).run();
      return h.json({ rows: r.rows, saved });
    }
    // Andre piloter på et startsted der eieren fløy med spor: nye piloter får scope 'start' og vises ikke som klubbpiloter
    if (b.kind === 'start' && /^\d{1,9}$/.test(String(b.startId)) && /^\d{1,5}$/.test(String(b.countryId))) {
      const dates = (Array.isArray(b.dates) ? b.dates : []).map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 400);
      const r = parseStartList(b.html, String(b.startId), String(b.countryId), dates);
      const saved = await importExt(db, me.id, r.pilots.filter(self), r.flights.filter(self), 'start');
      const now = Date.now();
      const st = dates.map((d) => db.prepare(`INSERT INTO ext_start_scans (owner, start_id, date, scanned_at) VALUES (?1, ?2, ?3, ?4)
        ON CONFLICT(owner, start_id, date) DO UPDATE SET scanned_at = ?4`).bind(me.id, String(b.startId), d, now));
      for (let i = 0; i < st.length; i += 100) await db.batch(st.slice(i, i + 100));
      return h.json({ rows: r.rows, saved });
    }
    // Sidene til én klubb: pilotene i klubben (club) og klubbens turliste (list)
    const club = DIGITS.test(String(b.club || '')) ? await db.prepare('SELECT id, name FROM ext_clubs WHERE owner = ? AND id = ?').bind(me.id, String(b.club)).first() : null;
    if ((b.kind === 'club' || b.kind === 'list') && !club) return h.err(400, 'Ukjent klubb');
    if (b.kind === 'club') {
      const c = parseClub(b.html), name = c.name || club.name;
      const pilots = c.pilots.filter(self).map((p) => ({ ...p, club: name, flClub: club.id }));
      await importExt(db, me.id, pilots, []);
      if (c.name) await db.prepare('UPDATE ext_clubs SET name = ? WHERE owner = ? AND id = ?').bind(c.name, me.id, club.id).run();
      return h.json({ pilots: pilots.map((p) => p.extId), name });
    }
    if (b.kind === 'list') {
      const r = parseClubList(b.html);
      const saved = await importExt(db, me.id, r.pilots.filter(self).map((p) => ({ ...p, club: club.name, flClub: club.id })), r.flights.filter(self));
      return h.json({ rows: r.rows, saved });
    }
    return h.err(400, 'Ukjent side');
  }
  // Startsteder og datoer som er sjekket for andre piloter, slik at bokmerket bare henter det som er nytt
  if (path === '/ext/sync/starts' && m === 'GET') {
    const { results } = await db.prepare('SELECT start_id, date, scanned_at FROM ext_start_scans WHERE owner = ?').bind(me.id).all();
    return h.json({ scans: results.map((x) => ({ key: `${x.start_id}:${x.date}`, at: x.scanned_at })) });
  }
  // Kjøringen er ferdig: tidspunktet for hele kjøringen, for hver klubb som ble hentet, og for klubbene der også
  // fjorårets turliste ble hentet (prevYear)
  if (path === '/ext/sync/done' && m === 'POST') {
    const b = await h.readBody(req, 20000), now = Date.now();
    const list = (x) => (Array.isArray(x) ? x : []).map(String).filter((id) => DIGITS.test(id)).slice(0, 500);
    const ids = list(b.clubs), prev = list(b.prevYear);
    await db.batch([
      db.prepare(`INSERT INTO ext_sync (owner, club_id, country_id, last_run, updated_at) VALUES (?1, '', '', ?2, ?2)
        ON CONFLICT(owner) DO UPDATE SET last_run = ?2`).bind(me.id, now),
      ...ids.map((id) => db.prepare('UPDATE ext_clubs SET last_run = ? WHERE owner = ? AND id = ?').bind(now, me.id, id)),
      ...prev.map((id) => db.prepare('UPDATE ext_clubs SET prev_run = ? WHERE owner = ? AND id = ?').bind(now, me.id, id)),
    ]);
    return h.json({ ok: true });
  }
  return null;
}
