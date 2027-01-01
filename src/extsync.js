// Klubbpiloter fra kilden: tolking og lagring av sidene som bokmerket henter i brukerens nettleser.
// Serveren henter ingenting selv.
// Lista over klubbene i landet lagres i ext_clubs, og eieren velger hvilke klubber som hentes (harvest). For hver klubb:
// Første gang: klubbsiden (pilotene) → hver pilots egen turliste med alle sider (all historikk, alle land) → spor.
// Senere: klubbsiden → klubbens turliste for i år og i fjor (nye turer) → nye spor. Nye piloter får full historikk.
import { addColumn } from './db.js';
import { importExt, clubList, patient, wait, MOVING, MEMBERS_FROM_PILOTS } from './ext.js';
import { putText, getText } from './r2text.js';

const CLS = { e3u: 'PG', f1c: 'SPG', v9n: 'PPG', k7m: 'TANDEM', j4p: 'PPG', tgf: 'HG', r2x: 'HG2', q8s: 'SEIL', b5y: 'BALLONG' }; // k7m = PG tandem (T), v9n = paramotor (P), også når den er fløyet som tandem, r2x = hangglider med stiv vinge, q8s = seilfly, b5y = varmluftsballong // j4p = paramotor-trike, telles som PPG (ikonet lagres i icon)

export async function syncSchema(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS ext_sync (owner TEXT PRIMARY KEY, club_id TEXT NOT NULL, country_id TEXT NOT NULL, self_id TEXT,
    club_name TEXT, last_run INTEGER, updated_at INTEGER)`).run();
  // full_at: når hele turlisten til piloten sist ble hentet
  await addColumn(db, 'ext_pilots', 'full_at INTEGER');
  // merged_into: piloten er slått sammen med en annen (samme person med flere kilde-kontoer)
  await addColumn(db, 'ext_pilots', 'merged_into TEXT');
  // scope: NULL = klubbpilot, 'start' = pilot utenfor klubben, funnet på et startsted der eieren fløy samme dag
  await addColumn(db, 'ext_pilots', 'scope TEXT');
  // Startsteder og datoer som er sjekket for andre piloter (startstedssiden hos kilden, a=42)
  await db.prepare(`CREATE TABLE IF NOT EXISTS ext_start_scans (owner TEXT NOT NULL, start_id TEXT NOT NULL, date TEXT NOT NULL, scanned_at INTEGER,
    PRIMARY KEY (owner, start_id, date))`).run();
  // fl_club: klubben hos kilden som piloten hører til (id i ext_clubs)
  await addColumn(db, 'ext_pilots', 'fl_club TEXT');
  // Klubbene i landet hos kilden (navn og antall piloter), og om eieren henter turene deres (harvest)
  await db.prepare(`CREATE TABLE IF NOT EXISTS ext_clubs (owner TEXT NOT NULL, id TEXT NOT NULL, country_id TEXT NOT NULL, name TEXT, members INTEGER,
    harvest INTEGER DEFAULT 0, last_run INTEGER, updated_at INTEGER, PRIMARY KEY (owner, id))`).run();
  // prev_run: når klubbens turliste for i fjor sist ble hentet (den hentes ikke hver gang, se bokmerket)
  await addColumn(db, 'ext_clubs', 'prev_run INTEGER');
  // years_done: årene klubbens turliste er hentet etter at startsteder som bare er tekst, ble tatt med (JSON-liste). Eldre år
  // hentes på nytt én gang, litt per kjøring, så turene får startstedet.
  await addColumn(db, 'ext_clubs', 'years_done TEXT');
  // Fra én klubb til flere, én gang per eier (så lenge eieren ikke har noen klubber i ext_clubs): klubbpilotene hører til
  // klubben i ext_sync, og den klubben blir den første valgte klubben. Sjekken først, så pilottabellen bare leses når det trengs.
  const legacy = await db.prepare(`SELECT 1 AS x FROM ext_sync s WHERE s.club_id != ''
    AND NOT EXISTS (SELECT 1 FROM ext_clubs c WHERE c.owner = s.owner) LIMIT 1`).first();
  if (legacy) await db.batch([
    db.prepare(`UPDATE ext_pilots SET fl_club = (SELECT s.club_id FROM ext_sync s WHERE s.owner = ext_pilots.owner AND s.club_id != '')
      WHERE fl_club IS NULL AND scope IS NULL AND owner IN (SELECT owner FROM ext_sync WHERE club_id != '')
      AND NOT EXISTS (SELECT 1 FROM ext_clubs c WHERE c.owner = ext_pilots.owner)`),
    db.prepare(MEMBERS_FROM_PILOTS + ` AND owner IN (SELECT owner FROM ext_sync WHERE club_id != '') AND NOT EXISTS (SELECT 1 FROM ext_clubs c WHERE c.owner = ext_pilots.owner)
      ON CONFLICT(owner, pilot_id, club_id) DO NOTHING`).bind(Date.now()),
    db.prepare(`INSERT INTO ext_clubs (owner, id, country_id, name, harvest, last_run, updated_at)
      SELECT s.owner, s.club_id, s.country_id, s.club_name, 1, s.last_run, s.updated_at FROM ext_sync s
      WHERE s.club_id != '' AND NOT EXISTS (SELECT 1 FROM ext_clubs c WHERE c.owner = s.owner)`),
  ]);
}

// Når et ikon får en annen klasse i CLS, rettes turene som alt er lagret, ut fra ikonet. Kjøres fra cron, én gang per
// endring (app_kv «classes»), i små bolker med pauser. Et avbrudd gjør ingenting: turer som er rettet, hoppes over.
const FIX_ROWS = 5000;
// kv: databasen med app_kv (DB), når klubbdataene ligger i en egen database
export async function fixClasses(db, pause = 500, kv = db) {
  const mark = JSON.stringify(CLS);
  if ((await patient(() => kv.prepare(`SELECT value FROM app_kv WHERE key = 'classes'`).first()))?.value === mark) return;
  const { top } = await patient(() => db.prepare('SELECT COALESCE(MAX(rowid), 0) AS top FROM ext_flights').first());
  for (let from = 0; from < top; from += FIX_ROWS) {
    await patient(() => db.prepare(`UPDATE ext_flights SET data = json_set(data, '$.cls', json_extract(?1, '$.' || json_extract(data, '$.icon')))
      WHERE rowid > ?2 AND rowid <= ?3 AND json_extract(?1, '$.' || json_extract(data, '$.icon')) != json_extract(data, '$.cls')`).bind(mark, from, from + FIX_ROWS).run());
    await wait(pause);
  }
  await kv.prepare(`INSERT INTO app_kv (key, value) VALUES ('classes', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1`).bind(mark).run();
}

// ---------- Tolking av HTML (Workeren har ikke DOMParser) ----------
const DIGITS = /^\d{1,6}$/;
const PILOT = /a=28&(?:amp;)?user_id=(\d+)['"]?\s*>([^<]+)</g;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
// Teksten uten merker. Alt fra en «<» til neste «>» eller «<» er borte, også når merket er uferdig.
const stripTags = (h) => h.split('<').map((p, i) => (i ? p.slice((p.indexOf('>') + 1) || p.length) : p)).join('');
const codePoint = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : '');
// Uttrykkene under har faste øvre lengder og stopper ved neste «<», så tiden vokser i takt med størrelsen på siden
const text = (h) => stripTags(String(h || '').replace(/<br\s*\/?>/gi, '\n'))
  .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? codePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m)
  .replace(/[ \t\r]+/g, ' ').trim();
const rows = (html) => html.split(/<tr[\s>]/i).slice(1).map((r) => r.split(/<\/tr>/i)[0]);
const cells = (row) => row.split(/<td\b[^<>]*>/i).slice(1).map((c) => c.split(/<\/td>/i)[0]);
const icons = (h) => [...h.matchAll(/h7=(\w{3})/g)].map((x) => x[1]);
// Ikonet for at piloten har lagt et bilde på turen hos kilden. Bare turer med bilde får feltet (photo: true), så data
// for alle de andre turene er uendret og ikke skrives om.
export const PHOTO_ICON = 'c2m';
const photoOf = (ic) => (ic.includes(PHOTO_ICON) ? { photo: true } : {});
const dur = (t) => { const m = t.match(/(\d{1,5}):(\d{1,5})(?:\s*\/\s*(\d+))?/); return m ? { sec: (+m[1] * 60 + +m[2]) * 60, starts: m[3] ? +m[3] : 1 } : { sec: 0, starts: 1 }; };
const km = (t) => { const m = t.match(/([\d.]{1,12})\s{0,9}km/); return m ? +m[1] : 0; };
function startOf(h) {
  const s = h.match(/start_id=(\d{1,9})[^<>]{0,300}>([^<]*)</), c = h.match(/a=47&(?:amp;)?country_id=(\d+)/);
  return { startId: s ? s[1] : null, takeoff: s ? text(s[2]) : null, countryId: c ? c[1] : null };
}
// Startstedrad uten lenke i klubblista: startstedet er skrevet som tekst hos kilden og finnes ikke i registeret der (vanlig
// for steder i utlandet). Én celle med kort tekst som ikke er en dato. Navnet brukes, uten startsted-ID.
function plainStart(c) {
  if (c.length !== 1 || /<a\s/i.test(c[0])) return null;
  const t = text(c[0]);
  return t && t.length <= 150 && !/^\d{4}-\d{2}-\d{2}$/.test(t) ? { startId: null, takeoff: t, countryId: null } : null;
}
const escText = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function gliderOf(full) { const t = full.slice(0, 500); return { glider: t.replace(/\s*\(Multiplace\)\s*$/i, '').trim().slice(0, 120), multiplace: /\(Multiplace\)/i.test(t) }; }

// Klubblista for et land: én rad per klubb, med lenke til klubbsiden og antall piloter. Klubber som er lagt ned hos
// kilden, har navn som begynner på «Øø» og tas ikke med.
export function parseClubCatalogue(html, countryId) {
  const out = new Map();
  for (const r of rows(html)) {
    const a = [...r.matchAll(/<a\s([^<>]*)>([^<]+)<\/a>/gi)].map((x) => [x[0], (x[1].match(/href=['"]?([^'" >]*)/i) || [])[1], x[2]]).find((x) => x[1] != null);
    if (!a || !/[?&](?:amp;)?a=26(?:&|$)/.test(a[1])) continue;
    const id = (a[1].match(/club_id=(\d{1,6})(?:&|$)/) || [])[1], name = text(a[2]);
    if (!id || !name || /^Øø/i.test(name) || out.has(id)) continue;
    const c = cells(r), members = c.length > 1 ? parseInt(text(c[1]), 10) : NaN;
    out.set(id, { id, countryId: String(countryId), name: name.slice(0, 120), members: Number.isFinite(members) ? members : null });
  }
  return [...out.values()];
}

export function parseClub(html) {
  // Tittelen: «… - Pilots/Clubs - Norway - <klubb>». Lenkene er skrevet uten, med ' og med ".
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
      ...gliderOf(text(c[2])), cls: CLS[ic[ic.length - 1]] || 'ANNET', icon: ic[ic.length - 1] || null, hasTrack: ic.includes('k9r') || ic.includes('p3t'), ...startOf(c[1]), ...photoOf(ic) });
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
    if (!trip) { if (/start_id=\d+/.test(r)) start = startOf(r); else if (date) start = plainStart(c) || start; continue; }
    if (c.length < 5 || !date) continue;
    n++;
    const pm = [...c[2].matchAll(PILOT)][0], cm = c[2].match(/a=43&[^<>]{0,200}club_id=(\d{1,9})[^<>]{0,200}>([^<]+)</);
    if (pm) pilots.set(pm[1], { name: text(pm[2]), club: cm ? text(cm[2]) : null, flClub: cm ? cm[1] : null });
    const ic = icons(c[1]), du = dur(text(c[3])), parts = c[2].split(/<br\s*\/?>/i);
    out.push({ tripId: trip[2], pilotExtId: trip[1], date, time: (text(c[0]).match(/\d{1,2}:\d{2}/) || [''])[0], durationSec: du.sec, starts: du.starts,
      distanceKm: km(text(c[4])), ...gliderOf(text(parts[1] || '')), cls: CLS[ic[ic.length - 1]] || 'ANNET', icon: ic[ic.length - 1] || null,
      hasTrack: ic.includes('k9r') || ic.includes('p3t'), ...(start || {}), ...photoOf(ic) });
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

// ---------- Rådataene fra kilden ----------
// Radene som tolkes, lagres komprimert i R2, så tolkingen kan rettes og kjøres på nytt uten å hente alt igjen (Q2 i
// gjennomgangen, docs/funksjoner.md). Bare cellene som leses tas med: aldri kommentarfeltet (beslutning 0004), sidetoppen
// med navnet til den som er logget inn hos kilden, eller eierens egne turer. Sperrede (slettede) piloter tas ikke med.
// Nøklene, én per side, skrives over ved neste henting av samme side:
//   raw/<eier>/pilot/<pilot>/<offset>   pilotens turliste (a=28)
//   raw/<eier>/list/<klubb>/<år>/<offset>   klubbens turliste (a=43)
//   raw/<eier>/start/<startsted>/<år>/<offset>   startstedssiden (a=42), med tittelen (navnet på startstedet)
// Innholdet er HTML med én <tr> per linje og bare <td> uten attributter, som parsePilotPage og parseClubList leser som før.
const TRIP = /a=34&(?:amp;)?user_id=(\d+)&(?:amp;)?trip_id=(\d+)/;
const line = (c) => `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`;
/** Radene som lagres som rådata fra en side, eller null når siden ikke har turer. skip(uid): piloter som ikke tas med. */
// dates: på startstedssiden bare turene på disse datoene, som parseStartList
export function rawRows(html, kind, { uid = null, skip = () => false, dates = null } = {}) {
  const out = [], want = dates ? new Set(dates) : null;
  let trips = 0, date = null;
  if (kind === 'start') {
    const t = (html.match(/<title>([^<]*)<\/title>/i) || [])[1];
    if (t) out.push(`<title>${t}</title>`);
  }
  for (const r of rows(html)) {
    const c = cells(r), trip = r.match(TRIP);
    if (kind === 'pilot') {
      if (skip(uid)) return null; // sperrede piloter lagres ikke, heller ikke sin egen side
      if (!trip || trip[1] !== uid || c.length < 6) continue;
      out.push(line(c.slice(0, 6))); trips++; // ikon | dato og startsted | vinge | tid | D | OD, uten kommentaren
      continue;
    }
    if (!trip) {
      if (c.length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(text(c[0]))) { date = text(c[0]); if (!want || want.has(date)) out.push(line([date])); }
      else if (kind === 'list' && /start_id=\d+/.test(r)) { const s = startOf(r); if (s.startId) out.push(line([`<a href="?a=47&amp;country_id=${s.countryId || ''}&amp;start_id=${s.startId}">${s.takeoff || ''}</a>`])); }
      else if (kind === 'list' && date) { const s = plainStart(c); if (s) out.push(line([escText(s.takeoff)])); }
      continue;
    }
    if (c.length < 5 || skip(trip[1]) || (want && !want.has(date))) continue;
    out.push(line(c.slice(0, 5))); trips++; // tid | ikon | pilot og vinge | tid | km, uten kommentaren
  }
  return trips ? out.join('\n') + '\n' : null;
}
const KEY_ID = /^\d{1,9}$/;
/** Nøkkelen for rådataene fra en side, eller null når siden ikke kan plasseres. */
export function rawKey(owner, b, raw) {
  const off = /^\d{1,6}$/.test(String(b.offset ?? '')) ? String(+b.offset) : '0';
  // Året fra bokmerket, ellers fra første dato på siden (bokmerket som var lastet før denne endringen)
  const year = /^\d{4}$/.test(String(b.year ?? '')) ? String(b.year) : ((raw || '').match(/<td>(\d{4})-\d\d-\d\d<\/td>/) || [])[1] || '0000';
  if (b.kind === 'pilot' && KEY_ID.test(String(b.uid))) return `raw/${owner}/pilot/${b.uid}/${off}`;
  if (b.kind === 'list' && KEY_ID.test(String(b.club))) return `raw/${owner}/list/${b.club}/${year}/${off}`;
  if (b.kind === 'start' && KEY_ID.test(String(b.startId))) return `raw/${owner}/start/${b.startId}/${year}/${off}`;
  return null;
}
const HTML = 'text/html; charset=utf-8';
/** Lagrer rådataene fra en side. En feil her stopper ikke lagringen av turene, som allerede er gjort. */
export async function saveRaw(env, owner, b, skip) {
  if (!env.TRACKS) return false;
  try {
    const dates = b.kind === 'start' ? (Array.isArray(b.dates) ? b.dates : []).map(String) : null;
    const raw = rawRows(b.html, b.kind, { uid: String(b.uid ?? ''), skip, dates });
    const key = raw && rawKey(owner, b, raw);
    if (!key) return false;
    await putText(env.TRACKS, key, raw, HTML);
    return true;
  } catch { return false; }
}

// En pilot som slettes, fjernes også fra rådataene. Pilotens egne sider slettes med en gang. Klubb- og startstedssidene
// har mange piloter, og gås gjennom av den faste jobben «raw» (scrubRaw), litt om gangen. Køen står i hoveddatabasen:
// raw_scrub har én rad per eier og pilot, og raw_scrub_pos har hvor langt jobben er kommet for eieren (after, siste
// nøkkel som er gått gjennom) og en teller (gen) som øker ved hver ny sletting. Jobben skriver bare framdriften når
// telleren er den samme som da den begynte, så en sletting mens jobben går, aldri blir borte.
export async function rawSchema(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS raw_scrub (owner TEXT NOT NULL, uid TEXT NOT NULL, PRIMARY KEY (owner, uid))'),
    db.prepare(`CREATE TABLE IF NOT EXISTS raw_scrub_pos (owner TEXT PRIMARY KEY, after TEXT NOT NULL DEFAULT '', gen INTEGER NOT NULL DEFAULT 0)`),
  ]);
}
const OLD_QUEUE = 'raw:scrub'; // køen i app_kv før raw_scrub, flyttes ved første kjøring
const queue = (db, owner, uids, after = '') => [
  ...uids.map((u) => db.prepare('INSERT OR IGNORE INTO raw_scrub (owner, uid) VALUES (?, ?)').bind(owner, u)),
  // Begynner på nytt for eieren, så sider som er gått gjennom før, også blir sjekket for de nye pilotene
  db.prepare(`INSERT INTO raw_scrub_pos (owner, after, gen) VALUES (?1, ?2, 1) ON CONFLICT(owner) DO UPDATE SET after = ?2, gen = gen + 1`).bind(owner, after),
];
export async function deletePrefix(bucket, prefix) {
  for (let cursor; ;) {
    const page = await bucket.list({ prefix, cursor });
    const keys = page.objects.map((o) => o.key);
    if (keys.length) await bucket.delete(keys);
    if (!page.truncated) return;
    cursor = page.cursor;
  }
}
/** Kalles når piloter slettes: sidene deres slettes, og de settes i kø for å fjernes fra klubb- og startstedssidene. */
export async function forgetRaw(env, owner, ids) {
  const uids = ids.map((id) => String(id).replace(/^fl-/, '')).filter((x) => KEY_ID.test(x));
  if (!uids.length || !env.TRACKS) return;
  // Køen først, så piloten blir renset selv om slettingen av sidene stopper underveis
  await env.DB.batch(queue(env.DB, owner, uids));
  for (const u of uids) await deletePrefix(env.TRACKS, `raw/${owner}/pilot/${u}/`);
}
/** Når en bruker slettes: rådataene, klubbsporene og køen for brukeren. */
export async function forgetOwner(env, owner) {
  await env.DB.batch(['raw_scrub', 'raw_scrub_pos'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE owner = ?`).bind(owner)));
  if (!env.TRACKS) return;
  for (const p of [`raw/${owner}/`, `x/${owner}/`, `xp/${owner}/`]) await deletePrefix(env.TRACKS, p);
}
/** Fjerner linjene med pilotene fra én side. Svarer med teksten, eller null når ingenting er endret. */
export function scrubText(raw, uids) {
  const drop = new Set(uids);
  const lines = raw.split('\n'), kept = lines.filter((l) => ![...l.matchAll(/user_id=(\d+)/g)].some((m) => drop.has(m[1])));
  return kept.length === lines.length ? null : kept.join('\n');
}
/** Den faste jobben: høyst `ops` kall mot R2 per kjøring, så den holder seg under grensene. */
export async function scrubRaw(env, ops = 300) {
  const db = env.DB;
  const old = await db.prepare('SELECT value FROM app_kv WHERE key = ?').bind(OLD_QUEUE).first();
  if (old) {
    const jobs = JSON.parse(old.value || '[]');
    await db.batch([...jobs.flatMap((j) => queue(db, j.owner, j.uids, j.after || '')), db.prepare('DELETE FROM app_kv WHERE key = ?').bind(OLD_QUEUE)]);
  }
  let used = 0, changed = 0, last = '', left = false;
  while (used < ops) {
    const job = await db.prepare('SELECT owner, after, gen FROM raw_scrub_pos WHERE owner > ? ORDER BY owner LIMIT 1').bind(last).first();
    if (!job) break;
    last = job.owner;
    const uids = (await db.prepare('SELECT uid FROM raw_scrub WHERE owner = ?').bind(job.owner).all()).results.map((x) => x.uid);
    const base = `raw/${job.owner}/`;
    let after = job.after, all = true;
    for (;;) {
      const page = await env.TRACKS.list({ prefix: base, startAfter: after || undefined, limit: 100 }); used++;
      for (const o of page.objects) {
        if (used + 2 > ops) { all = false; break; }
        if (!o.key.startsWith(base + 'pilot/')) {
          const text = await getText(env.TRACKS, o.key); used++;
          const rest = text == null ? null : scrubText(text, uids);
          if (rest != null) { if (TRIP.test(rest)) await putText(env.TRACKS, o.key, rest, HTML); else await env.TRACKS.delete(o.key); used++; changed++; }
        }
        after = o.key;
      }
      if (!all || !page.truncated || used >= ops) { if (page.truncated) all = false; break; }
    }
    const same = (sql, ...b) => db.prepare(sql).bind(job.owner, job.gen, ...b);
    if (all) {
      // Ferdig: pilotene som ble renset, og framdriften tas bort, men bare når ingen nye slettinger er kommet til
      await db.batch([
        same(`DELETE FROM raw_scrub WHERE owner = ?1 AND uid IN (SELECT value FROM json_each(?3))
          AND EXISTS (SELECT 1 FROM raw_scrub_pos WHERE owner = ?1 AND gen = ?2)`, JSON.stringify(uids)),
        same('DELETE FROM raw_scrub_pos WHERE owner = ?1 AND gen = ?2'),
      ]);
    } else {
      await same('UPDATE raw_scrub_pos SET after = ?3 WHERE owner = ?1 AND gen = ?2', after).run();
      left = true;
    }
  }
  if (!left && await db.prepare('SELECT 1 FROM raw_scrub_pos LIMIT 1').first()) left = true;
  if (!changed && !left && !used) return 'ingenting å gjøre';
  return `rensket ${changed} sider${left ? ', fortsetter' : ''}`;
}

// ---------- API (bare innlogget eier) ----------
// Det bokmerket trenger: kilde-ID-en til eieren, klubbene (valgte og kjente), piloter med hele historikken og sperrede.
export async function getSync(db, owner) {
  const [r, clubs] = await Promise.all([db.prepare('SELECT * FROM ext_sync WHERE owner = ?').bind(owner).first(), clubList(db, owner)]);
  if (!r && !clubs.length) return null;
  const { results } = await db.prepare('SELECT ext_id FROM ext_pilots WHERE owner = ? AND full_at IS NOT NULL').bind(owner).all();
  const blocked = (await db.prepare('SELECT id FROM ext_blocked WHERE owner = ?').bind(owner).all()).results.map((x) => x.id.slice(3));
  return { selfId: r ? r.self_id : null, lastRun: r ? r.last_run : null, clubs, donePilots: results.map((x) => x.ext_id), blocked };
}

export async function syncRoutes(path, m, req, env, me, h, ext = { db: env.DB, moving: false }) {
  if (!path.startsWith('/ext/sync')) return null;
  if (!me) return h.err(401, 'Ikke logget inn');
  if (ext.moving && m !== 'GET') return h.err(503, MOVING);
  const db = ext.db;
  if (path === '/ext/sync' && m === 'GET') return h.json({ sync: await getSync(db, me.id) });
  // Eierens egen kilde-ID, så egne turer ikke lagres som en klubbpilots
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
  // En side fra kilden, hentet av bokmerket: tolkes her og lagres. Hele HTML-en lagres ikke, bare radene som tolkes (saveRaw).
  if (path === '/ext/sync/page' && m === 'POST') {
    const b = await h.readBody(req, 6e6);
    if (typeof b.html !== 'string') return h.err(400, 'Mangler side');
    const sync = await db.prepare('SELECT self_id FROM ext_sync WHERE owner = ?').bind(me.id).first();
    const selfId = sync ? sync.self_id : null;
    const self = (x) => !selfId || (x.pilotExtId !== selfId && x.extId !== selfId);
    // Rådataene fra sidene med turer (saveRaw over), uten eierens egne turer og uten sperrede piloter
    const raw = async () => {
      const blocked = new Set((await db.prepare('SELECT id FROM ext_blocked WHERE owner = ?').bind(me.id).all()).results.map((x) => x.id.slice(3)));
      await saveRaw(env, me.id, b, (uid) => uid === selfId || blocked.has(uid));
    };
    // Lista over klubbene i et land. Piloter som bare har klubbnavnet (fra startstedene), får klubben ut fra navnet.
    if (b.kind === 'clubs' && /^\d{1,5}$/.test(String(b.countryId))) {
      const list = parseClubCatalogue(b.html, String(b.countryId)).slice(0, 1000), now = Date.now();
      const st = list.map((c) => db.prepare(`INSERT INTO ext_clubs (owner, id, country_id, name, members, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(owner, id) DO UPDATE SET country_id = ?3, name = ?4, members = ?5, updated_at = ?6`).bind(me.id, c.id, c.countryId, c.name, c.members, now));
      for (let i = 0; i < st.length; i += 100) await db.batch(st.slice(i, i + 100));
      const u = await db.prepare(`UPDATE ext_pilots SET fl_club = (SELECT c.id FROM ext_clubs c WHERE c.owner = ext_pilots.owner AND c.name = ext_pilots.club ORDER BY c.members DESC LIMIT 1)
        WHERE owner = ? AND fl_club IS NULL AND club IS NOT NULL`).bind(me.id).run();
      // Klubbpilotene som fikk en klubb nå, blir medlem av den. Pilottabellen leses bare når noe ble endret.
      if ((u?.meta?.changes ?? u?.changes ?? 0) > 0) await db.prepare(MEMBERS_FROM_PILOTS + ` AND owner = ?2 ON CONFLICT(owner, pilot_id, club_id) DO NOTHING`).bind(now, me.id).run();
      return h.json({ clubs: list.length });
    }
    if (b.kind === 'pilot' && /^\d{1,9}$/.test(String(b.uid))) {
      if (String(b.uid) === selfId) return h.json({ rows: 0, saved: 0 });
      const r = parsePilotPage(b.html, String(b.uid));
      const saved = await importExt(db, me.id, [], r.flights);
      if (r.rows < 1000) await db.prepare('UPDATE ext_pilots SET full_at = ? WHERE owner = ? AND id = ?').bind(Date.now(), me.id, 'fl-' + b.uid).run();
      await raw();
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
      await raw();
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
      await raw();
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
    // years: { klubb: [år, …] } med årene som er hentet på nytt. Kommer også midt i en kjøring, uten clubs.
    const yrs = Object.entries(b.years && typeof b.years === 'object' ? b.years : {}).filter(([id]) => DIGITS.test(id)).slice(0, 500)
      .map(([id, a]) => [id, JSON.stringify((Array.isArray(a) ? a : []).map(Number).filter((y) => Number.isInteger(y) && y >= 1970 && y <= 2100).slice(0, 200))]);
    await db.batch([
      ...(b.years && !ids.length ? [] : [db.prepare(`INSERT INTO ext_sync (owner, club_id, country_id, last_run, updated_at) VALUES (?1, '', '', ?2, ?2)
        ON CONFLICT(owner) DO UPDATE SET last_run = ?2`).bind(me.id, now)]),
      ...yrs.map(([id, a]) => db.prepare(`UPDATE ext_clubs SET years_done = (SELECT json_group_array(y) FROM (SELECT DISTINCT value AS y FROM json_each(COALESCE(years_done, '[]'))
        UNION SELECT value FROM json_each(?3) ORDER BY y DESC)) WHERE owner = ?1 AND id = ?2`).bind(me.id, id, a)),
      ...ids.map((id) => db.prepare('UPDATE ext_clubs SET last_run = ? WHERE owner = ? AND id = ?').bind(now, me.id, id)),
      ...prev.map((id) => db.prepare('UPDATE ext_clubs SET prev_run = ? WHERE owner = ? AND id = ?').bind(now, me.id, id)),
    ]);
    return h.json({ ok: true });
  }
  return null;
}
