// Eksterne piloter: andre piloters offentlige turer fra flightlog.org, hentet av serveren (src/extsync.js).
// Alt er knyttet til brukeren som hentet det (owner) og vises bare for den brukeren. Aldri i det åpne API-et.
// Struktur: pilot (fl-<user_id>, navn) → turer (fl-<trip_id>) → spor (R2 x/<owner>/<trip_id>).
// Kommentarene fra turene lagres ikke. linked_user er satt av til den dagen piloten lager konto og tar over turene.
// Klubben til en pilot er klubben hos flightlog (fl_club → ext_clubs), knyttet til klubben i NLF-lista ut fra navnet.
import { nlfMatch, nlfShort, shortFor } from './club.js';

export function extSchema(db) {
  return db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ext_pilots (id TEXT NOT NULL, owner TEXT NOT NULL, source TEXT NOT NULL, ext_id TEXT NOT NULL,
      name TEXT, club TEXT, hidden INTEGER DEFAULT 0, linked_user TEXT, first_seen INTEGER, updated_at INTEGER, PRIMARY KEY (owner, id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ext_flights (id TEXT NOT NULL, owner TEXT NOT NULL, pilot_id TEXT NOT NULL, date TEXT, time TEXT,
      data TEXT NOT NULL, has_track INTEGER DEFAULT 0, track_saved INTEGER DEFAULT 0, updated_at INTEGER, PRIMARY KEY (owner, id))`),
    // Slettede piloter: bare ID-en, slik at neste henting hopper over dem
    db.prepare('CREATE TABLE IF NOT EXISTS ext_blocked (owner TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (owner, id))'),
    db.prepare('CREATE INDEX IF NOT EXISTS ext_flights_pilot ON ext_flights (owner, pilot_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ext_flights_date ON ext_flights (owner, date)'),
  ]);
}

const ID = /^fl-\d{1,9}$/;
const s = (v, n) => (v == null ? null : String(v).slice(0, n));
const n = (v, lo, hi) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : null);
const CLS = ['PG', 'SPG', 'PPG', 'PPG-T', 'HG', 'SEIL', 'BALLONG', 'TANDEM', 'ANNET'];

function cleanFlight(f) {
  return {
    tripId: String(f.tripId), date: s(f.date, 10), time: s(f.time, 5), durationSec: n(f.durationSec, 0, 86400 * 2) ?? 0, starts: n(f.starts, 1, 999) ?? 1,
    distanceKm: n(f.distanceKm, 0, 5000) ?? 0, odKm: n(f.odKm, 0, 5000), glider: s(f.glider, 120), cls: CLS.includes(f.cls) ? f.cls : 'ANNET', multiplace: !!f.multiplace,
    takeoff: s(f.takeoff, 200), startId: /^\d{1,9}$/.test(String(f.startId || '')) ? String(f.startId) : null,
    countryId: /^\d{1,5}$/.test(String(f.countryId || '')) ? String(f.countryId) : null, hasTrack: !!f.hasTrack,
    icon: /^\w{3}$/.test(String(f.icon || '')) ? f.icon : null, // klasseikonet hos flightlog, for senere omklassifisering
  };
}

// Klubbene eieren kjenner fra flightlog: id → navn, klubben i NLF-lista og kortnavn (HPGT, BHPGK …)
export async function clubNames(db, owner) {
  const { results } = await db.prepare('SELECT id, country_id, name, members, harvest, last_run, prev_run FROM ext_clubs WHERE owner = ?').bind(owner).all();
  const names = results.map((r) => r.name || '');
  return new Map(results.map((r) => {
    const nlf = r.name ? nlfMatch(r.name, names) : null;
    return [r.id, { id: r.id, countryId: r.country_id, name: r.name, members: r.members, harvest: !!r.harvest, lastRun: r.last_run, prevRun: r.prev_run ?? null,
      nlf: nlf ? nlf.id : null, short: nlf ? nlfShort(nlf) : shortFor(r.name || 'Klubb') }];
  }));
}
// Klubbene med antall hentede piloter. Valgte klubber først, så etter navn.
export async function clubList(db, owner) {
  const [clubs, { results }] = await Promise.all([clubNames(db, owner),
    db.prepare('SELECT fl_club, COUNT(*) AS n FROM ext_pilots WHERE owner = ? AND scope IS NULL AND merged_into IS NULL AND fl_club IS NOT NULL GROUP BY fl_club').bind(owner).all()]);
  const n = new Map(results.map((x) => [x.fl_club, x.n]));
  return [...clubs.values()].map((c) => ({ ...c, pilots: n.get(c.id) || 0 }))
    .sort((a, b) => (b.harvest - a.harvest) || String(a.name || '').localeCompare(String(b.name || ''), 'nb'));
}
const clubOf = (clubs, id) => { const c = id ? clubs.get(id) : null; return c ? { id: c.id, name: c.name, short: c.short, nlf: c.nlf } : null; };

// Lagrer piloter og turer for en eier. Brukes av API-et og av bakgrunnsjobben.
// scope: null for klubbpiloter, 'start' for piloter utenfor klubbene. En startpilot som senere dukker opp i en klubb, blir klubbpilot.
// flClub på piloten: klubben hos flightlog. En klubbpilot beholder klubben sin når piloten dukker opp på et startsted.
// Hver kjøring av bokmerket sender klubbenes turlister for i år og i fjor på nytt. Rader der ingenting er endret, skrives
// ikke (WHERE i DO UPDATE), og første punkt i sporet (data.p0) følger med når turen endres, så det ikke må leses fra R2
// igjen. Svaret er antall turer som er nye eller endret.
export async function importExt(db, owner, pilots, flights, scope = null) {
  const now = Date.now(), st = [], fl = [];
  const blocked = new Set((await db.prepare('SELECT id FROM ext_blocked WHERE owner = ?').bind(owner).all()).results.map((x) => x.id));
  // Sammenslåtte piloter: turene havner på piloten de er slått sammen med
  const alias = new Map((await db.prepare('SELECT id, merged_into FROM ext_pilots WHERE owner = ? AND merged_into IS NOT NULL').bind(owner).all()).results.map((x) => [x.id, x.merged_into]));
  for (const p of (pilots || []).slice(0, 2000)) {
    if (!/^\d{1,9}$/.test(String(p.extId)) || !p.name || blocked.has('fl-' + p.extId)) continue;
    const flClub = /^\d{1,6}$/.test(String(p.flClub || '')) ? String(p.flClub) : null;
    // Uttrykkene for klubb, klubb-ID og scope står både i SET og i WHERE, så en uendret pilot ikke skrives
    const club = 'CASE WHEN ?7 IS NULL OR scope IS NOT NULL THEN COALESCE(?5, club) ELSE club END';
    const flc = 'CASE WHEN ?7 IS NULL OR scope IS NOT NULL THEN COALESCE(?8, fl_club) ELSE fl_club END';
    const sc = 'CASE WHEN ?7 IS NULL THEN NULL ELSE scope END';
    st.push(db.prepare(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, club, first_seen, updated_at, scope, fl_club) VALUES (?1, ?2, 'flightlog', ?3, ?4, ?5, ?6, ?6, ?7, ?8)
      ON CONFLICT(owner, id) DO UPDATE SET name = ?4, club = ${club}, fl_club = ${flc}, scope = ${sc}, updated_at = ?6
      WHERE name IS NOT ?4 OR club IS NOT (${club}) OR fl_club IS NOT (${flc}) OR scope IS NOT (${sc})`)
      .bind('fl-' + p.extId, owner, String(p.extId), s(p.name, 120), s(p.club, 120), now, scope, flClub));
  }
  // Dato hentet fra sporet beholdes når flightlog fortsatt mangler dato. Ellers erstattes data, med p0 fra før.
  const keep = `?4 LIKE '%-00%' AND json_extract(data, '$.dateFrom') = 'spor'`;
  const merged = `CASE WHEN json_type(data, '$.p0') IS NULL THEN ?6 ELSE json_set(?6, '$.p0', json(json_extract(data, '$.p0'))) END`;
  for (const f0 of (flights || []).slice(0, 5000)) {
    if (!/^\d{1,9}$/.test(String(f0.tripId)) || !/^\d{1,9}$/.test(String(f0.pilotExtId)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(f0.date)) || blocked.has('fl-' + f0.pilotExtId)) continue;
    const f = cleanFlight(f0);
    fl.push(db.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
      ON CONFLICT(owner, id) DO UPDATE SET pilot_id = ?3, has_track = ?7, updated_at = ?8,
        date = CASE WHEN ${keep} THEN date ELSE ?4 END, time = CASE WHEN ${keep} THEN time ELSE ?5 END, data = CASE WHEN ${keep} THEN data ELSE ${merged} END
      WHERE pilot_id IS NOT ?3 OR has_track IS NOT ?7 OR (NOT (${keep}) AND (date IS NOT ?4 OR time IS NOT ?5 OR data IS NOT (${merged})))`)
      .bind('fl-' + f.tripId, owner, alias.get('fl-' + f0.pilotExtId) || 'fl-' + f0.pilotExtId, f.date, f.time, JSON.stringify(f), f.hasTrack ? 1 : 0, now));
  }
  for (let i = 0; i < st.length; i += 100) await db.batch(st.slice(i, i + 100));
  // D1 svarer med meta.changes per setning: 1 for en ny eller endret tur, 0 når den var lik
  let changed = 0;
  for (let i = 0; i < fl.length; i += 100) for (const r of await db.batch(fl.slice(i, i + 100))) changed += (r && (r.meta ? r.meta.changes : r.changes)) || 0;
  return changed;
}
// Første punkt i et KML-spor: [lat, lon], eller null. <coordinates> har «lon,lat,høyde», <gx:coord> har «lon lat høyde».
export function firstPoint(kml) {
  const m = String(kml || '').match(/<coordinates>\s*(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/) || String(kml || '').match(/<gx:coord>\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lon = +m[1], lat = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0) ? [+lat.toFixed(5), +lon.toFixed(5)] : null;
}

// Startstedets posisjon fra første punkt i flere spor: medianen, uten punkter mer enn 1,5 km unna (spor startet i lufta o.l.)
export function siteFromPoints(points) {
  const med = (l) => { const s = [...l].sort((a, b) => a - b); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
  if (!points.length) return null;
  const c = [med(points.map((p) => p[0])), med(points.map((p) => p[1]))];
  const km = (p) => Math.hypot((p[0] - c[0]) * 111.32, (p[1] - c[1]) * 111.32 * Math.cos((c[0] * Math.PI) / 180));
  const near = points.filter((p) => km(p) <= 1.5);
  if (!near.length) return null;
  return { lat: +med(near.map((p) => p[0])).toFixed(5), lon: +med(near.map((p) => p[1])).toFixed(5), n: near.length };
}

// track_saved: 0 = mangler, 1 = lagret, -1 = flightlog har ikke spor likevel (hentes ikke på nytt)
export async function saveExtTrack(env, owner, tripId, kml) {
  if (typeof kml !== 'string' || !/<coordinates>|<gx:coord>/.test(kml)) {
    await env.DB.prepare('UPDATE ext_flights SET track_saved = -1 WHERE owner = ? AND id = ?').bind(owner, 'fl-' + tripId).run();
    return false;
  }
  await env.TRACKS.put(`x/${owner}/${tripId}`, kml, { httpMetadata: { contentType: 'application/vnd.google-earth.kml+xml; charset=utf-8' } });
  const p0 = firstPoint(kml);
  await env.DB.prepare(`UPDATE ext_flights SET track_saved = 1, data = json_set(data, '$.p0', json(?3)) WHERE owner = ?1 AND id = ?2`)
    .bind(owner, 'fl-' + tripId, JSON.stringify(p0 || [])).run();
  await fixDateFromTrack(env.DB, owner, tripId, kml);
  return true;
}

// Turer der flightlog mangler dato (f.eks. 0000-00-00 eller 2006-00-00): dato og klokkeslett hentes fra sporet.
// Datoen fra flightlog tas vare på i data.flDate, og data.dateFrom = 'spor' viser hvor den nye datoen kom fra.
const OSLO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function trackStart(kml) {
  const m = kml.match(/time_of_first_point="([^"]+)"/) || kml.match(/<when>([^<]+)<\/when>/);
  if (!m) return null;
  const t = Date.parse(m[1] + (/[zZ]|[+-]\d\d:?\d\d$/.test(m[1]) ? '' : 'Z'));
  if (!Number.isFinite(t) || t < Date.UTC(1985, 0, 1) || t > Date.now() + 864e5) return null;
  const p = Object.fromEntries(OSLO.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export async function fixDateFromTrack(db, owner, tripId, kml) {
  const row = await db.prepare('SELECT date, data FROM ext_flights WHERE owner = ? AND id = ?').bind(owner, 'fl-' + tripId).first();
  if (!row || !/-00/.test(row.date || '')) return false;
  const st = trackStart(kml);
  if (!st || (!row.date.startsWith('0000') && row.date.slice(0, 4) !== st.date.slice(0, 4))) return false; // året må stemme hvis det er oppgitt
  const d = JSON.parse(row.data);
  Object.assign(d, { flDate: d.flDate || row.date, date: st.date, time: st.time, dateFrom: 'spor' });
  await db.prepare('UPDATE ext_flights SET date = ?, time = ?, data = ? WHERE owner = ? AND id = ?').bind(st.date, st.time, JSON.stringify(d), owner, 'fl-' + tripId).run();
  return true;
}

const MAX_BATCH = 20;

export async function extRoutes(path, m, req, env, url, me, h, isOwner = false) {
  if (!path.startsWith('/ext/')) return null;
  if (!me) return h.err(401, 'Ikke logget inn'); // bare innlogget eier, aldri API-token
  const db = env.DB;
  if (path === '/ext/clubs' && m === 'GET') return h.json({ clubs: await clubList(db, me.id) });
  if (path === '/ext/pilots' && m === 'GET') {
    // ?club=<id>: bare pilotene i én klubb. ?stats=1: også starter, km, lengste tur, startsteder og flydager per pilot,
    // og årene som har turer. Med ?year= og ?cls= gjelder tallene bare turene det året og i den klassen. Piloter uten
    // slike turer er med, med 0 turer.
    const q = url.searchParams, club = /^\d{1,6}$/.test(q.get('club') || '') ? q.get('club') : null, stats = q.get('stats') === '1';
    const year = stats && /^\d{4}$/.test(q.get('year') || '') ? q.get('year') : null;
    const cls = stats && CLS.includes(q.get('cls')) ? q.get('cls') : null;
    const args = [me.id], arg = (v) => { args.push(v); return '?' + args.length; };
    // «2024-00-00» (ukjent måned og dag) hører også til 2024
    let on = 'f.owner = p.owner AND f.pilot_id = p.id';
    if (year) on += ` AND f.date >= ${arg(year + '-')} AND f.date < ${arg(+year + 1 + '-')}`;
    if (cls) on += ` AND json_extract(f.data, '$.cls') = ${arg(cls)}`;
    const where = club ? ` AND p.fl_club = ${arg(club)}` : '';
    const more = !stats ? '' : `, SUM(CAST(json_extract(f.data, '$.starts') AS INTEGER)) AS starts, SUM(json_extract(f.data, '$.distanceKm')) AS km,
      MAX(CAST(json_extract(f.data, '$.durationSec') AS INTEGER)) AS max_sec, MAX(json_extract(f.data, '$.distanceKm')) AS max_km,
      COUNT(DISTINCT json_extract(f.data, '$.takeoff')) AS sites, COUNT(DISTINCT CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END) AS days`;
    const [{ results }, clubs, years] = await Promise.all([db.prepare(`SELECT p.*, COUNT(f.id) AS n, SUM(f.has_track) AS tracks, SUM(f.track_saved = 1) AS saved, MIN(CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END) AS first, MAX(f.date) AS last,
      SUM(CAST(json_extract(f.data, '$.durationSec') AS INTEGER)) AS sec${more} FROM ext_pilots p LEFT JOIN ext_flights f ON ${on}
      WHERE p.owner = ?1 AND p.merged_into IS NULL AND p.scope IS NULL${where} GROUP BY p.id ORDER BY n DESC`).bind(...args).all(), clubNames(db, me.id),
      stats ? db.prepare(`SELECT DISTINCT substr(date, 1, 4) AS y FROM ext_flights WHERE owner = ? AND date NOT LIKE '0000%' ORDER BY y DESC`).bind(me.id).all().then((x) => x.results.map((r) => r.y)) : null]);
    const al = (await db.prepare('SELECT id, ext_id, name, merged_into FROM ext_pilots WHERE owner = ? AND merged_into IS NOT NULL').bind(me.id).all()).results;
    return h.json({ ...(years ? { years } : {}), pilots: results.map((r) => ({ aliases: al.filter((a) => a.merged_into === r.id).map((a) => ({ id: a.id, extId: a.ext_id, name: a.name, url: `https://flightlog.org/fl.html?l=1&a=28&user_id=${a.ext_id}` })), id: r.id, extId: r.ext_id, source: r.source, name: r.name, hidden: !!r.hidden, linkedUser: r.linked_user,
      n: r.n, tracks: r.tracks || 0, saved: r.saved || 0, first: r.first, last: r.last, sec: r.sec || 0, club: clubOf(clubs, r.fl_club),
      ...(stats ? { starts: r.starts || 0, km: Math.round((r.km || 0) * 10) / 10, maxSec: r.max_sec || 0, maxKm: r.max_km || 0, sites: r.sites || 0, days: r.days || 0 } : {}),
      url: `https://flightlog.org/fl.html?l=1&a=28&user_id=${r.ext_id}` })) });
  }
  // Avvik mot flightlog: det som mangler eller er usikkert, slik at det kan hentes på nytt
  if (path === '/ext/issues' && m === 'GET') {
    const q = (sql) => db.prepare(sql).bind(me.id).all().then((x) => x.results);
    const flt = (where) => q(`SELECT f.id, f.pilot_id, p.name, f.date, f.time, json_extract(f.data, '$.takeoff') AS takeoff, json_extract(f.data, '$.icon') AS icon,
      json_extract(f.data, '$.flDate') AS fl_date, f.has_track, f.track_saved FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE f.owner = ?1 AND ${where} ORDER BY f.date DESC LIMIT 20000`);
    const [missing, empty, nodate, fixed, unknown, notFull, noFlights, nocoord] = await Promise.all([
      flt('f.has_track = 1 AND f.track_saved = 0'), flt('f.track_saved = -1'),
      flt(`f.date LIKE '%-00%'`), flt(`json_extract(f.data, '$.dateFrom') = 'spor'`), flt(`json_extract(f.data, '$.cls') = 'ANNET'`),
      q('SELECT id, ext_id, name FROM ext_pilots WHERE owner = ?1 AND merged_into IS NULL AND scope IS NULL AND full_at IS NULL ORDER BY name'),
      q('SELECT p.id, p.ext_id, p.name FROM ext_pilots p WHERE p.owner = ?1 AND p.merged_into IS NULL AND p.scope IS NULL AND NOT EXISTS (SELECT 1 FROM ext_flights f WHERE f.owner = p.owner AND f.pilot_id = p.id) ORDER BY p.name'),
      q(`SELECT n.start_id, n.country_id, n.name, n.lat, n.lon, n.n AS from_tracks, COUNT(*) AS flights, COUNT(DISTINCT f.pilot_id) AS pilots, SUM(f.track_saved = 1) AS tracks
        FROM ext_flights f JOIN fl_nocoord n ON n.start_id = CAST(json_extract(f.data, '$.startId') AS TEXT)
        WHERE f.owner = ?1 AND NOT EXISTS (SELECT 1 FROM fl_sites s WHERE s.start_id = n.start_id) GROUP BY n.start_id ORDER BY flights DESC LIMIT 2000`),
    ]);
    const fl = (x) => ({ id: x.id, tripId: x.id.slice(3), pilotId: x.pilot_id, pilot: x.name, date: x.date, time: x.time, takeoff: x.takeoff, icon: x.icon, flDate: x.fl_date,
      hasTrack: !!x.has_track, trackSaved: x.track_saved, url: `https://flightlog.org/fl.html?l=1&a=34&trip_id=${x.id.slice(3)}` });
    const pl = (x) => ({ id: x.id, extId: x.ext_id, name: x.name, url: `https://flightlog.org/fl.html?l=1&a=28&user_id=${x.ext_id}` });
    return h.json({ missing: missing.map(fl), empty: empty.map(fl), nodate: nodate.map(fl), fixed: fixed.map(fl), unknown: unknown.map(fl), notFull: notFull.map(pl), noFlights: noFlights.map(pl),
      nocoord: nocoord.map((x) => ({ startId: x.start_id, name: x.name, flights: x.flights, pilots: x.pilots, tracks: x.tracks || 0,
        lat: x.lat, lon: x.lon, fromTracks: x.from_tracks || 0,
        url: `https://flightlog.org/fl.html?l=1&a=22&country_id=${x.country_id}&start_id=${x.start_id}` })) });
  }
  // Merker spor som flightlog leverte tomme, for nytt forsøk ved neste kjøring av bokmerket
  if (path === '/ext/issues/retry-empty' && m === 'POST') {
    const b = await h.readBody(req, 2e5);
    const ids = (Array.isArray(b.trips) ? b.trips : []).filter((t) => /^\d{1,9}$/.test(String(t))).slice(0, 5000);
    const st = ids.length ? ids.map((t) => db.prepare('UPDATE ext_flights SET track_saved = 0 WHERE owner = ? AND id = ? AND track_saved = -1').bind(me.id, 'fl-' + t))
      : [db.prepare('UPDATE ext_flights SET track_saved = 0 WHERE owner = ? AND track_saved = -1').bind(me.id)];
    for (let i = 0; i < st.length; i += 100) await db.batch(st.slice(i, i + 100));
    return h.json({ ok: true });
  }
  let r = path.match(/^\/ext\/pilots\/(fl-\d{1,9})\/(merge|unmerge|refetch)$/);
  if (r && m === 'POST') {
    const from = await db.prepare('SELECT id, merged_into FROM ext_pilots WHERE owner = ? AND id = ?').bind(me.id, r[1]).first();
    if (!from) return h.err(404, 'Ukjent pilot');
    if (r[2] === 'refetch') {
      // Hele turlista (også sammenslåtte kontoer) hentes på nytt ved neste kjøring av bokmerket
      await db.prepare('UPDATE ext_pilots SET full_at = NULL WHERE owner = ?1 AND (id = ?2 OR merged_into = ?2)').bind(me.id, r[1]).run();
      return h.json({ ok: true });
    }
    if (r[2] === 'unmerge') {
      // Skiller ut piloten igjen. Turene hentes på nytt fra pilotsiden ved neste kjøring av bokmerket.
      await db.prepare('UPDATE ext_pilots SET merged_into = NULL, full_at = NULL, updated_at = ? WHERE owner = ? AND id = ?').bind(Date.now(), me.id, r[1]).run();
      return h.json({ ok: true });
    }
    const b = await h.readBody(req, 1000);
    const into = await db.prepare('SELECT id FROM ext_pilots WHERE owner = ? AND id = ? AND merged_into IS NULL').bind(me.id, String(b.into || '')).first();
    if (!into || into.id === from.id) return h.err(400, 'Ugyldig pilot å slå sammen med');
    const now = Date.now();
    await db.batch([
      db.prepare('UPDATE ext_pilots SET merged_into = ?1, updated_at = ?2 WHERE owner = ?3 AND (id = ?4 OR merged_into = ?4)').bind(into.id, now, me.id, from.id),
      db.prepare('UPDATE ext_flights SET pilot_id = ?1, updated_at = ?2 WHERE owner = ?3 AND pilot_id = ?4').bind(into.id, now, me.id, from.id),
    ]);
    return h.json({ ok: true });
  }
  // Eieren av siden kan gi en klubbpilots turer til brukeren til piloten (linked_user). Det er en kopi: eieren beholder
  // sine, og brukeren importerer selv de turene han vil ha (GET /ext/shared). user: null tar det tilbake.
  r = path.match(/^\/ext\/pilots\/(fl-\d{1,9})\/link$/);
  if (r && m === 'PUT') {
    if (!isOwner) return h.err(403, 'Bare eieren av siden');
    const b = await h.readBody(req, 1000);
    // En bruker som har logget inn, eller en tilgang gitt i appen før personen har logget inn («inv:» + sjekksummen av
    // adressen). Den kobles til brukeren ved første innlogging (user_emails), og en brukt tilgang lagres som brukeren.
    let user = b.user == null || b.user === '' ? null : String(b.user);
    const inv = user && /^inv:([0-9a-f]{64})$/.exec(user);
    if (inv) {
      const i = await db.prepare('SELECT e.user_id FROM access_invites i LEFT JOIN user_emails e ON e.email_hash = i.email_hash WHERE i.email_hash = ?').bind(inv[1]).first();
      if (!i) return h.err(400, 'Ukjent bruker');
      if (i.user_id) user = i.user_id;
    }
    if (user && !user.startsWith('inv:') && (user === me.id || !(await db.prepare('SELECT 1 AS x FROM users WHERE id = ?').bind(user).first()))) return h.err(400, 'Ukjent bruker');
    const u = await db.prepare('UPDATE ext_pilots SET linked_user = ?1, updated_at = ?2 WHERE owner = ?3 AND id = ?4 AND merged_into IS NULL').bind(user, Date.now(), me.id, r[1]).run();
    if (!u.meta?.changes && !u.changes) return h.err(404, 'Ukjent pilot');
    return h.json({ ok: true });
  }
  // Turene andre har hentet fra flightlog.org og gitt til meg: bare pilotene som er knyttet til meg, og bare det som
  // er lagret om turene (ingen kommentarer). Sporene hentes med /ext/shared/tracks.
  if (path === '/ext/shared' && m === 'GET') {
    const { results } = await db.prepare(`SELECT p.owner, p.id, p.name, u.full_name, u.name AS owner_name FROM ext_pilots p LEFT JOIN users u ON u.id = p.owner
      WHERE (p.linked_user = ?1 OR p.linked_user IN (SELECT 'inv:' || email_hash FROM user_emails WHERE user_id = ?1)) AND p.merged_into IS NULL AND p.owner != ?1 ORDER BY p.updated_at`).bind(me.id).all();
    const shares = [];
    for (const p of results) {
      const fl = (await db.prepare('SELECT date, time, data, track_saved FROM ext_flights WHERE owner = ? AND pilot_id = ? ORDER BY date, time').bind(p.owner, p.id).all()).results;
      shares.push({ from: p.owner, pilotId: p.id, fromName: p.full_name || p.owner_name || 'Ukjent', pilot: p.name,
        flights: fl.map((x) => { const d = JSON.parse(x.data); delete d.p0; return { ...d, date: x.date, time: x.time, hasTrack: x.track_saved === 1 }; }) });
    }
    return h.json({ shares });
  }
  // Sporene til turer som er gitt til meg, i samme form som /ext/tracks
  if (path === '/ext/shared/tracks' && m === 'GET') {
    const from = String(url.searchParams.get('from') || '');
    const ids = [...new Set((url.searchParams.get('ids') || '').split(','))].filter((x) => /^\d{1,9}$/.test(x));
    if (!ids.length || ids.length > MAX_BATCH) return h.err(400, `Mellom 1 og ${MAX_BATCH} turer`);
    const { results } = await db.prepare(`SELECT f.id FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE f.owner = ?1 AND (p.linked_user = ?2 OR p.linked_user IN (SELECT 'inv:' || email_hash FROM user_emails WHERE user_id = ?2)) AND p.owner != ?2 AND f.track_saved = 1 AND f.id IN (SELECT value FROM json_each(?3))`)
      .bind(from, me.id, JSON.stringify(ids.map((x) => 'fl-' + x))).all();
    const ok = results.map((x) => x.id.slice(3));
    const texts = await Promise.all(ok.map(async (id) => { const o = await env.TRACKS.get(`x/${from}/${id}`); return o ? o.text() : null; }));
    const body = ok.map((id, i) => (texts[i] == null ? '' : `${id}\n${texts[i].replaceAll('\0', '')}\0`)).join('');
    return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
  r = path.match(/^\/ext\/pilots\/(fl-\d{1,9})$/);
  if (r && m === 'PUT') {
    const b = await h.readBody(req, 1000);
    await db.prepare('UPDATE ext_pilots SET hidden = ?1, updated_at = ?2 WHERE owner = ?3 AND id = ?4').bind(b.hidden ? 1 : 0, Date.now(), me.id, r[1]).run();
    return h.json({ ok: true });
  }
  if (r && m === 'DELETE') {
    // Fjerner piloten med alle turer og spor (f.eks. når piloten ber om det)
    const { results } = await db.prepare('SELECT id FROM ext_flights WHERE owner = ? AND pilot_id = ? AND track_saved = 1').bind(me.id, r[1]).all();
    const keys = results.map((x) => `x/${me.id}/${x.id.slice(3)}`);
    for (let i = 0; i < keys.length; i += 500) await env.TRACKS.delete(keys.slice(i, i + 500));
    // Sammenslåtte kontoer for samme pilot slettes og sperres også
    const ids = [r[1], ...(await db.prepare('SELECT id FROM ext_pilots WHERE owner = ? AND merged_into = ?').bind(me.id, r[1]).all()).results.map((x) => x.id)];
    await db.batch([
      db.prepare('DELETE FROM ext_flights WHERE owner = ? AND pilot_id = ?').bind(me.id, r[1]),
      ...ids.flatMap((id) => [db.prepare('DELETE FROM ext_pilots WHERE owner = ? AND id = ?').bind(me.id, id),
        db.prepare('INSERT OR IGNORE INTO ext_blocked (owner, id) VALUES (?, ?)').bind(me.id, id)]),
    ]);
    return h.json({ ok: true, tracks: keys.length });
  }
  if (path === '/ext/blocked' && m === 'GET') {
    const { results } = await db.prepare('SELECT id FROM ext_blocked WHERE owner = ?').bind(me.id).all();
    return h.json({ blocked: results.map((x) => x.id) });
  }
  r = path.match(/^\/ext\/blocked\/(fl-\d{1,9})$/);
  if (r && m === 'DELETE') { await db.prepare('DELETE FROM ext_blocked WHERE owner = ? AND id = ?').bind(me.id, r[1]).run(); return h.json({ ok: true }); }
  if (path === '/ext/import' && m === 'POST') {
    const b = await h.readBody(req, 3e6);
    return h.json({ ok: true, saved: await importExt(db, me.id, Array.isArray(b.pilots) ? b.pilots : [], Array.isArray(b.flights) ? b.flights.slice(0, 2000) : []) });
  }
  // Startstedene klubbturene bruker, som verken finnes i flystedsdatabasen eller er slått opp uten koordinater.
  // Bokmerket slår dem opp én og én, og svaret lagres med PUT /ext/sites/:id.
  if (path === '/ext/missing-sites' && m === 'GET') {
    const { results } = await db.prepare(`SELECT x.sid, x.cid, x.name FROM (SELECT CAST(json_extract(data, '$.startId') AS TEXT) AS sid,
      MAX(CAST(json_extract(data, '$.countryId') AS TEXT)) AS cid, MAX(json_extract(data, '$.takeoff')) AS name FROM ext_flights
      WHERE owner = ?1 AND json_extract(data, '$.startId') IS NOT NULL GROUP BY sid) x
      WHERE x.cid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM fl_sites s WHERE s.start_id = x.sid) AND NOT EXISTS (SELECT 1 FROM fl_nocoord n WHERE n.start_id = x.sid)
      LIMIT 5000`).bind(me.id).all();
    return h.json({ sites: results.filter((r) => /^\d{1,9}$/.test(r.sid) && /^\d{1,5}$/.test(r.cid)).map((r) => ({ startId: r.sid, countryId: r.cid, name: r.name || null })) });
  }
  // Posisjon for startsteder uten koordinater, fra første punkt i de lagrede sporene derfra. Leser høyst 150 spor per kall
  // som ikke har første punkt lagret ennå (eldre spor), og svarer med hvor mange som gjenstår, slik at appen kan kalle igjen.
  if (path === '/ext/sites/estimate' && m === 'POST') {
    const { results: todo } = await db.prepare(`SELECT f.id FROM ext_flights f JOIN fl_nocoord n ON n.start_id = CAST(json_extract(f.data, '$.startId') AS TEXT)
      WHERE f.owner = ?1 AND f.track_saved = 1 AND json_extract(f.data, '$.p0') IS NULL LIMIT 151`).bind(me.id).all();
    const now = todo.slice(0, 150);
    for (const x of now) {
      const obj = await env.TRACKS.get(`x/${me.id}/${x.id.slice(3)}`);
      const p0 = obj ? firstPoint(await obj.text()) : null;
      await db.prepare(`UPDATE ext_flights SET data = json_set(data, '$.p0', json(?3)) WHERE owner = ?1 AND id = ?2`).bind(me.id, x.id, JSON.stringify(p0 || [])).run();
    }
    const { results } = await db.prepare(`SELECT n.start_id, json_extract(f.data, '$.p0') AS p0 FROM ext_flights f
      JOIN fl_nocoord n ON n.start_id = CAST(json_extract(f.data, '$.startId') AS TEXT)
      WHERE f.owner = ?1 AND f.track_saved = 1 AND json_array_length(json_extract(f.data, '$.p0')) = 2`).bind(me.id).all();
    const by = new Map();
    results.forEach((r) => { const p = JSON.parse(r.p0); if (!by.has(r.start_id)) by.set(r.start_id, []); by.get(r.start_id).push(p); });
    const st = [];
    for (const [sid, pts] of by) {
      const s = siteFromPoints(pts);
      if (s) st.push(db.prepare('UPDATE fl_nocoord SET lat = ?1, lon = ?2, n = ?3 WHERE start_id = ?4').bind(s.lat, s.lon, s.n, sid));
    }
    for (let i = 0; i < st.length; i += 100) await db.batch(st.slice(i, i + 100));
    return h.json({ read: now.length, left: todo.length > 150, estimated: st.length });
  }
  const rs = path.match(/^\/ext\/sites\/(\d{1,9})$/);
  if (rs && m === 'PUT') {
    const b = await h.readBody(req, 20000);
    const cid = /^\d{1,5}$/.test(String(b.countryId || '')) ? String(b.countryId) : null;
    if (!cid) return h.err(400, 'Mangler land');
    const name = String(b.name || '').slice(0, 120) || `flightlog-startsted ${rs[1]}`;
    const coord = (v, lim) => (v !== null && v !== '' && Number.isFinite(+v) && Math.abs(+v) <= lim ? +v : null);
    const lat = coord(b.lat, 90), lon = coord(b.lon, 180), ele = coord(b.ele, 9000), now = Date.now();
    if (lat == null || lon == null || (lat === 0 && lon === 0)) {
      await db.prepare(`INSERT INTO fl_nocoord (start_id, country_id, name, checked_at) VALUES (?1, ?2, ?3, ?4)
        ON CONFLICT(start_id) DO UPDATE SET country_id = ?2, name = ?3, checked_at = ?4`).bind(rs[1], cid, name, now).run();
      return h.json({ ok: true, coords: false });
    }
    await db.batch([
      db.prepare(`INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon, ele, descr, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        ON CONFLICT(key) DO UPDATE SET country_id = ?3, name = ?4, lat = ?5, lon = ?6, ele = COALESCE(?7, ele), descr = ?8, updated_at = ?9`)
        .bind('s' + rs[1], rs[1], cid, name, lat, lon, ele == null ? null : Math.round(ele), String(b.description || '').slice(0, 2000), now),
      db.prepare('DELETE FROM fl_nocoord WHERE start_id = ?').bind(rs[1]),
    ]);
    return h.json({ ok: true, coords: true });
  }
  // Flysteder for klubbpilotene: per startsted hos flightlog, med turer, starter, piloter, timer, siste tur og posisjon
  // (flystedsdatabasen, ellers anslaget fra sporene). ?club=<id> eller ?pilot=<id>. Uten filter: alle synlige klubbpiloter.
  if (path === '/ext/site-stats' && m === 'GET') {
    const args = [me.id];
    let where = 'f.owner = ?1';
    if (/^\d{1,6}$/.test(url.searchParams.get('club') || '')) { args.push(url.searchParams.get('club')); where += ` AND p.hidden = 0 AND p.scope IS NULL AND p.fl_club = ?${args.length}`; }
    else if (ID.test(url.searchParams.get('pilot') || '')) { args.push(url.searchParams.get('pilot')); where += ` AND f.pilot_id = ?${args.length}`; }
    else where += ' AND p.hidden = 0 AND p.scope IS NULL';
    // ?year=: bare turene det året («2024-00-00», ukjent måned og dag, hører også til 2024)
    const yr = url.searchParams.get('year');
    if (/^\d{4}$/.test(yr || '')) { args.push(yr + '-', +yr + 1 + '-'); where += ` AND f.date >= ?${args.length - 1} AND f.date < ?${args.length}`; }
    const { results } = await db.prepare(`SELECT CAST(json_extract(f.data, '$.startId') AS TEXT) AS sid, MAX(CAST(json_extract(f.data, '$.countryId') AS TEXT)) AS cid,
      MAX(json_extract(f.data, '$.takeoff')) AS name, COUNT(*) AS n, SUM(COALESCE(CAST(json_extract(f.data, '$.starts') AS INTEGER), 1)) AS starts,
      COUNT(DISTINCT f.pilot_id) AS pilots, SUM(COALESCE(CAST(json_extract(f.data, '$.durationSec') AS INTEGER), 0)) AS sec,
      MAX(CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END) AS last
      FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE ${where} AND json_extract(f.data, '$.startId') IS NOT NULL GROUP BY sid`).bind(...args).all();
    const sids = results.map((r) => r.sid).filter((x) => /^\d{1,9}$/.test(x)), pos = {};
    for (const [table, cond] of [['fl_sites', 'lat IS NOT NULL'], ['fl_nocoord', 'lat IS NOT NULL']]) {
      const rest = sids.filter((x) => !pos[x]);
      for (let i = 0; i < rest.length; i += 90) {
        const part = rest.slice(i, i + 90);
        (await db.prepare(`SELECT start_id, MIN(lat) AS lat, MIN(lon) AS lon FROM ${table} WHERE ${cond} AND start_id IN (${part.map(() => '?').join(',')}) GROUP BY start_id`).bind(...part).all())
          .results.forEach((r) => { pos[r.start_id] = [r.lat, r.lon, table === 'fl_nocoord']; });
      }
    }
    return h.json({ sites: results.filter((r) => /^\d{1,9}$/.test(r.sid)).map((r) => ({ startId: r.sid, countryId: r.cid, name: r.name, n: r.n, starts: r.starts, pilots: r.pilots,
      sec: r.sec, last: r.last, lat: pos[r.sid]?.[0] ?? null, lon: pos[r.sid]?.[1] ?? null, fromTracks: !!pos[r.sid]?.[2],
      url: `https://flightlog.org/fl.html?l=1&a=22&country_id=${r.cid}&start_id=${r.sid}` })) });
  }
  if (path === '/ext/missing-tracks' && m === 'GET') {
    const { results } = await db.prepare('SELECT id FROM ext_flights WHERE owner = ? AND has_track = 1 AND track_saved = 0 ORDER BY date DESC LIMIT 20000').bind(me.id).all();
    return h.json({ trips: results.map((x) => x.id.slice(3)) });
  }
  // Kompakt liste med tidspunkt for alle synlige klubbturer, for å finne hvem som var i lufta samtidig med turene dine
  if (path === '/ext/times' && m === 'GET') {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : '0000-00-00';
    // Posisjonen til startstedet fra flystedsdatabasen, slik at bare piloter i nærheten telles
    // Bare turene fra datoen (indeksen owner, date). Posisjonene slås opp etterpå med indeksen på start_id.
    const { results } = await db.prepare(`SELECT f.id, f.date, f.time, CAST(json_extract(f.data, '$.durationSec') AS INTEGER) AS sec, json_extract(f.data, '$.takeoff') AS takeoff, p.name,
      json_extract(f.data, '$.startId') AS start_id
      FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE f.owner = ? AND f.date >= ? AND p.hidden = 0 AND f.date NOT LIKE '%-00%'`).bind(me.id, from).all();
    const asked = (url.searchParams.get('starts') || '').split(',');
    const sids = [...new Set([...asked, ...results.map((x) => String(x.start_id || ''))].filter((x) => /^\d{1,9}$/.test(x)))].slice(0, 5000);
    const sites = {};
    for (let i = 0; i < sids.length; i += 90) {
      const part = sids.slice(i, i + 90);
      (await db.prepare(`SELECT start_id, MIN(lat) AS lat, MIN(lon) AS lon FROM fl_sites WHERE start_id IN (${part.map(() => '?').join(',')}) GROUP BY start_id`).bind(...part).all())
        .results.forEach((r) => { sites[r.start_id] = [r.lat, r.lon]; });
    }
    // Startsteder uten koordinater hos flightlog: posisjonen anslått fra sporene, hvis den finnes
    const rest = sids.filter((x) => !sites[x]);
    for (let i = 0; i < rest.length; i += 90) {
      const part = rest.slice(i, i + 90);
      (await db.prepare(`SELECT start_id, lat, lon FROM fl_nocoord WHERE lat IS NOT NULL AND start_id IN (${part.map(() => '?').join(',')})`).bind(...part).all())
        .results.forEach((r) => { sites[r.start_id] = [r.lat, r.lon]; });
    }
    return h.json({ times: results.map((x) => { const p = sites[x.start_id] || []; return [x.id.slice(3), x.date, x.time || '', x.sec || 0, x.name, x.takeoff || '', x.start_id || null, p[0] ?? null, p[1] ?? null]; }), sites });
  }
  // Dager med lagrede klubbspor (synlige piloter), til kalenderen i dagsvisningen
  if (path === '/ext/days' && m === 'GET') {
    const { results } = await db.prepare(`SELECT f.date, COUNT(*) AS n FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE f.owner = ? AND p.hidden = 0 AND f.track_saved = 1 AND f.date NOT LIKE '%-00%' GROUP BY f.date`).bind(me.id).all();
    return h.json({ days: results.map((x) => [x.date, x.n]) });
  }
  if (path === '/ext/flights' && m === 'GET') {
    const q = url.searchParams, args = [me.id];
    let sql = `SELECT f.*, p.name AS pilot_name, p.hidden AS hidden, p.fl_club AS fl_club FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id WHERE f.owner = ?1`;
    if (/^\d{1,6}$/.test(q.get('club') || '')) { args.push(q.get('club')); sql += ` AND p.fl_club = ?${args.length}`; }
    if (ID.test(q.get('pilot') || '')) { args.push(q.get('pilot')); sql += ` AND f.pilot_id = ?${args.length}`; }
    if (/^\d{1,9}$/.test(q.get('trip') || '')) { args.push('fl-' + q.get('trip')); sql += ` AND f.id = ?${args.length}`; }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('date') || '')) { args.push(q.get('date')); sql += ` AND f.date = ?${args.length}`; }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '')) { args.push(q.get('from')); sql += ` AND f.date >= ?${args.length}`; }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '')) { args.push(q.get('to')); sql += ` AND f.date <= ?${args.length}`; }
    if (q.get('hidden') !== '1') sql += ' AND p.hidden = 0';
    if (q.get('all') !== '1') sql += ' AND p.scope IS NULL'; // all=1: også piloter utenfor klubben (samtidige turer, åpne en tur)
    sql += ` ORDER BY f.date DESC, f.time DESC LIMIT ${Math.min(20000, Math.max(1, +q.get('limit') || 5000))}`;
    const [{ results }, clubs] = await Promise.all([db.prepare(sql).bind(...args).all(), clubNames(db, me.id)]);
    return h.json({ flights: results.map((x) => ({ id: x.id, pilotId: x.pilot_id, pilot: x.pilot_name, club: clubOf(clubs, x.fl_club)?.short || null, hidden: !!x.hidden, trackSaved: x.track_saved === 1, ...JSON.parse(x.data),
      url: `https://flightlog.org/fl.html?l=1&a=34&trip_id=${x.id.slice(3)}` })) });
  }
  // Mange spor i ett svar, så en travel dag ikke krever én forespørsel per pilot. Teksten komprimeres av Cloudflare
  // (KML-typen gjør ikke det). Hvert spor er «tur-id», linjeskift og KML, avsluttet med NUL, som ikke finnes i XML.
  if (path === '/ext/tracks' && m === 'GET') {
    const ids = [...new Set((url.searchParams.get('ids') || '').split(','))].filter((x) => /^\d{1,9}$/.test(x));
    if (!ids.length || ids.length > MAX_BATCH) return h.err(400, `Mellom 1 og ${MAX_BATCH} turer`);
    const texts = await Promise.all(ids.map(async (id) => { const o = await env.TRACKS.get(`x/${me.id}/${id}`); return o ? o.text() : null; }));
    const body = ids.map((id, i) => (texts[i] == null ? '' : `${id}\n${texts[i].replaceAll('\0', '')}\0`)).join('');
    return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  }
  r = path.match(/^\/ext\/tracks\/(\d{1,9})$/);
  if (r && m === 'PUT') {
    const b = await h.readBody(req, 16e6);
    const row = await db.prepare('SELECT id FROM ext_flights WHERE owner = ? AND id = ?').bind(me.id, 'fl-' + r[1]).first();
    if (!row) return h.err(404, 'Ukjent tur');
    return h.json({ ok: true, empty: !(await saveExtTrack(env, me.id, r[1], b.kml)) });
  }
  if (r && m === 'GET') {
    const o = await env.TRACKS.get(`x/${me.id}/${r[1]}`);
    if (!o) return h.err(404, 'Ingen spor');
    // application/xml, ikke KML-typen: den komprimerer ikke Cloudflare
    return new Response(o.body, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  }
  return null;
}
