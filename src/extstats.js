// Analysen av klubbsporene (beslutning 0014): nettleseren analyserer sporene med den samme koden som for egne turer
// (public/js/extstats.js) og lagrer et kort sammendrag her, med versjon. Når analysen endres, får den ny versjon, og
// sporene med eldre versjon gis ut på nytt. Bare for eieren av dataene (beslutning 0004), og aldri i /api/v1 eller MCP.
//
// Sammendraget er tall og korte lister: avgang og landing [lat, lon, høyde(, retning)], maks høyde, høydevinning, stig,
// termikk [lat, lon, snitt, vinning, topp], XC-poeng og flytid fra sporet. Ingen navn eller fritekst.
//
// Analysene brukes til:
// - været: avgangen er posisjonen for ruta (src/weather.js)
// - flytid der kilden mangler den, og kvalitetsflagg når kilden og sporet er uenige (SEC_SQL og TRACK_FLAGS i src/quality.js)
// - posisjonen for startsteder uten koordinater (/ext/sites/estimate i src/ext.js)
// - startretning, termikk og flytid per startsted (GET /ext/track-stats/site, siteSummary under)
// - turer på samme rute, til Sammenlign turer (GET /ext/track-stats/route, routeMatches under)

import '../public/js/routes.js';
import { IN_CLUB, MOVING, R_VERSION, clubList, overloaded } from './ext.js';
import { viewSeen } from './extview.js';
import { SEC_SQL } from './quality.js';
import { getText } from './r2text.js';
import { trackPoints } from './trackcheck.js';

const { Routes } = globalThis;

export function extStatsSchema(db) {
  return db.prepare('CREATE TABLE IF NOT EXISTS ext_track_stats (owner TEXT NOT NULL, id TEXT NOT NULL, v INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER, PRIMARY KEY (owner, id)) WITHOUT ROWID').run();
}

const MAX_ITEM = 8192, MAX_PUT = 100, MAX_SITES = 20, MAX_SITE_ROWS = 2000;
// Samme rute: høyst så mange av de nyeste turene fra startstedene nær avgangen leses, og så mange av de likeste gis ut
// MAX_ROUTE_CHECK: så mange av de likeste kontrolleres mot sporene sine (ett oppslag i R2 hver)
const MAX_ROUTE_ROWS = 3000, MAX_ROUTE_OUT = 40, MAX_ROUTE_CHECK = 30;
const MAX_DEV_ROWS = 5000; // Utvikling: de nyeste klubbturene med analysert spor i perioden
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const median = (l) => { if (!l.length) return null; const a = [...l].sort((x, y) => x - y), k = a.length >> 1; return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2; };
const rnd = (x, d = 0) => (x == null ? null : +x.toFixed(d));

/**
 * Sammendraget for et startsted, fra analysene av sporene derfra (rader med to, dur, th og wind som JSON-tekst):
 * antall spor, flytid (median og lengste), startretning og vind i 16 sektorer (fra nord, med klokka), avgangen
 * (median av posisjonene) og de vanligste termikkstedene, samlet i ruter på omtrent 300 m.
 */
export function siteSummary(rows) {
  const dirs = new Array(16).fill(0), wind = new Array(16).fill(0), secs = [], lat = [], lon = [], alt = [], th = new Map();
  const sector = (deg) => Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  const json = (v) => { try { return v == null ? null : JSON.parse(v); } catch { return null; } };
  let n = 0;
  for (const x of rows) {
    const to = json(x.to), list = json(x.th), w = json(x.wind);
    n++;
    if (fin(x.dur) && x.dur > 0 && x.dur <= 172800) secs.push(x.dur);
    if (Array.isArray(to) && fin(to[0]) && fin(to[1])) { lat.push(to[0]); lon.push(to[1]); if (fin(to[2])) alt.push(to[2]); if (fin(to[3])) dirs[sector(to[3])]++; }
    if (w && fin(w.from) && fin(w.speed)) wind[sector(w.from)]++;
    // Hver tur teller én gang per rute, så én lang tur i samme boble ikke blir et termikksted
    const seen = new Set();
    for (const t of Array.isArray(list) ? list : []) {
      if (!Array.isArray(t) || !fin(t[0]) || !fin(t[1]) || !fin(t[2])) continue;
      const k = `${Math.round(t[0] * 360)},${Math.round(t[1] * 180)}`; // ca. 300 × 300 m i Norge
      if (!th.has(k)) th.set(k, { lat: 0, lon: 0, climb: 0, top: [], n: 0, m: 0 });
      const c = th.get(k);
      c.lat += t[0]; c.lon += t[1]; c.climb += t[2]; c.m++;
      if (fin(t[4])) c.top.push(t[4]);
      if (!seen.has(k)) { seen.add(k); c.n++; }
    }
  }
  const hot = [...th.values()].filter((c) => c.n >= 2).sort((a, b) => b.n - a.n || b.climb / b.m - a.climb / a.m).slice(0, 15)
    .map((c) => ({ lat: rnd(c.lat / c.m, 5), lon: rnd(c.lon / c.m, 5), n: c.n, climb: rnd(c.climb / c.m, 1), top: rnd(median(c.top)) }));
  return { n, tracks: secs.length, sec: rnd(median(secs)), maxSec: secs.length ? Math.max(...secs) : null, dirs, wind,
    to: lat.length ? [rnd(median(lat), 5), rnd(median(lon), 5), rnd(median(alt))] : null, th: hot };
}

// Kategoriene for rekordene per startsted, med uttrykket for verdien. Fri distanse er den lengste av distansen hos kilden
// og den fra sporet. Trekantene fra analyser med eldre versjon (bare beste type i xc) tas med til sporene er analysert
// på nytt (versjon RECORDS_V har lengden for hver type i xc.all). Firkanten finnes bare i de nye.
export const RECORDS_V = 3;
const XC = (key, type) => `COALESCE(json_extract(sd, '$.xc.all.${key}'), CASE WHEN json_extract(sd, '$.xc.type') = '${type}' THEN json_extract(sd, '$.xc.km') END)`;
export const RECORDS = [
  // Flytid bare for turer med én start: med flere er tiden hos kilden summen av alle
  ['sec', 'CASE WHEN COALESCE(starts, 1) = 1 AND sec <= 172800 THEN sec END'],
  // Distansen hos kilden bare for turer med én start: med flere kan den være summen av alle
  ['free', `MAX(CASE WHEN COALESCE(starts, 1) = 1 THEN COALESCE(km, 0) ELSE 0 END, COALESCE(${XC('free', 'Fri flyging')}, 0))`],
  ['flat', XC('flat', 'Flat trekant')],
  ['fai', XC('fai', 'FAI-trekant')],
  ['quad', "json_extract(sd, '$.xc.all.quad')"],
  ['alt', "json_extract(sd, '$.maxAlt')"],
  ['above', "json_extract(sd, '$.above')"],
  ['gain', "json_extract(sd, '$.gain')"],
];
const PER_CLASS = 5;
// Rekordene teller bare turer med analysert spor og kjent dato: turer uten spor er bare for antall turer og flytid (ført
// for hånd hos kilden, ofte summen av en dag eller et år). Grunnlaget (antall turer og piloter) følger samme vilkår.
const basisSql = (where) => `SELECT COUNT(*) AS n, COUNT(DISTINCT f.pilot_id) AS pilots, COALESCE(SUM(s.v < ${RECORDS_V}), 0) AS older
  FROM json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = j.value
  JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
  JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
  WHERE f.copy_of IS NULL AND p.hidden = 0 AND f.date NOT LIKE '%-00%' AND json_type(s.data, '$.none') IS NULL${where}`;
// Turene herfra som har spor hos kilden, men som ikke er hentet og analysert ennå, så rekordene kan mangle dem: antallet, og
// den lengste per klasse etter distansen hos kilden (bare turer med én start). Samme vilkår som grunnlaget ellers.
const waitingSql = (where) => `WITH w AS (SELECT f.id, f.date, f.pilot_id AS pid, p.name, f.cls, CASE WHEN COALESCE(f.starts, 1) = 1 THEN COALESCE(f.km, 0) ELSE 0 END AS km
  FROM json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = j.value
  JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
  LEFT JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
  WHERE f.copy_of IS NULL AND p.hidden = 0 AND f.date NOT LIKE '%-00%' AND f.has_track = 1 AND s.id IS NULL${where})
SELECT (SELECT COUNT(*) FROM w) AS n, x.* FROM (SELECT w.*, ROW_NUMBER() OVER (PARTITION BY cls ORDER BY km DESC, date, id) AS rn FROM w WHERE km > 0) x WHERE rn = 1
UNION ALL SELECT (SELECT COUNT(*) FROM w), NULL, NULL, NULL, NULL, NULL, NULL, NULL`;
/** Svaret fra waitingSql som { n, best: [{ cls, trip, date, pilotId, pilot, km }] }. */
export function waitingOf(rows) {
  return { n: rows[0]?.n || 0, best: rows.filter((r) => r.id).map((r) => ({ cls: r.cls || 'ANNET', trip: String(r.id).replace(/^fl-/, ''), date: r.date, pilotId: r.pid, pilot: r.name, km: r.km })) };
}
// Svaret lagres i hoveddatabasen (app_kv) et kvarter, og brukes også når klubbdatabasen er opptatt (bokmerket henter):
// da vises de sist kjente rekordene med tidspunktet, i stedet for ingen.
const RECORDS_FRESH_MS = 15 * 60e3;
// Én rad per tur og kategori (CROSS JOIN mot lista over kategoriene), ikke UNION ALL: D1 tillater få ledd i en sammensatt SELECT
const recordsSql = (where) => `WITH b AS (SELECT f.id, f.date, f.time, f.pilot_id AS pid, p.name, f.cls, f.km, f.starts, ${SEC_SQL} AS sec,
    CASE WHEN json_type(s.data, '$.none') IS NULL THEN s.data END AS sd
  FROM json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = j.value
  JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
  LEFT JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
  WHERE f.copy_of IS NULL AND p.hidden = 0 AND f.date NOT LIKE '%-00%'${where}),
v AS (SELECT b.id, b.date, b.time, b.pid, b.name, b.cls, n.value AS k, CASE n.value ${RECORDS.map(([k, e]) => `WHEN '${k}' THEN ${e}`).join(' ')} END AS val
  FROM b CROSS JOIN json_each('${JSON.stringify(RECORDS.map(([k]) => k))}') n WHERE b.sd IS NOT NULL)
SELECT * FROM (SELECT v.*, ROW_NUMBER() OVER (PARTITION BY k, cls ORDER BY val DESC, date, id) AS rn FROM v WHERE val > 0) WHERE rn <= ${PER_CLASS}`;

/**
 * De fem beste pilotene per klasse og kategori fra rekordene per pilot (rader med id, name, r: JSON-teksten fra sums.r,
 * rv: versjonen), i samme form som rekordene per startsted. pending: piloter uten rekorder med denne versjonen.
 */
export function bestOf(rows) {
  const top = new Map();
  let pending = 0;
  for (const x of rows) {
    if (!(x.rv >= R_VERSION)) pending++;
    let r; try { r = x.r ? JSON.parse(x.r) : null; } catch { r = null; }
    if (!r || typeof r !== 'object') continue;
    for (const [cls, kinds] of Object.entries(r)) {
      if (!kinds || typeof kinds !== 'object') continue;
      for (const [k, v] of Object.entries(kinds)) {
        if (typeof v !== 'string' || !RECORDS.some(([rk]) => rk === k)) continue;
        const [val, date, id] = v.split('|'), num = Number(val);
        if (!(num > 0) || !/^fl-\d{1,9}$/.test(id || '')) continue;
        const key = k + '|' + cls;
        if (!top.has(key)) top.set(key, []);
        top.get(key).push({ k, cls, val: num, trip: id.slice(3), date: date || '', pilotId: x.id, pilot: x.name });
      }
    }
  }
  const records = [];
  for (const l of top.values()) records.push(...l.sort((a, b) => b.val - a.val || (a.date < b.date ? -1 : 1)).slice(0, PER_CLASS));
  return { records, pending };
}

// Tall og korte koder, aldri HTML
const okData = (d) => !!d && typeof d === 'object' && !Array.isArray(d) && !/[<>]/.test(JSON.stringify(d));

// ext: databasen for klubbdataene (src/extdb.js). Under flyttingen lagres ingenting.
export async function extStatsRoutes(path, m, req, env, url, me, h, ext = { db: env.DB, moving: false }) {
  if (!path.startsWith('/ext/track-stats')) return null;
  if (ext.moving && m !== 'GET') return h.err(503, MOVING);
  const db = ext.db;
  const v = Math.floor(Number(url?.searchParams.get('v')));
  // Sporene som er lagret, men ikke analysert med denne versjonen. Følger indeksen over lagrede spor.
  if (path === '/ext/track-stats/todo' && m === 'GET') {
    if (!Number.isSafeInteger(v) || v < 1) return h.err(400, 'Mangler versjon');
    const limit = Math.min(200, Math.max(1, Math.floor(Number(url.searchParams.get('limit'))) || 100));
    const { results } = await db.prepare(`SELECT f.id FROM ext_flights f INDEXED BY ext_flights_saved LEFT JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
      WHERE f.owner = ?1 AND f.track_saved = 1 AND (s.v IS NULL OR s.v < ?2) LIMIT ?3`).bind(me.id, v, limit).all();
    return h.json({ trips: results.map((x) => x.id.slice(3)) });
  }
  // Hvor mange som er analysert med denne versjonen, og hvor mange spor som er lagret
  if (path === '/ext/track-stats/count' && m === 'GET') {
    if (!Number.isSafeInteger(v) || v < 1) return h.err(400, 'Mangler versjon');
    const [a, b] = await Promise.all([
      db.prepare('SELECT COUNT(*) AS n FROM ext_track_stats WHERE owner = ? AND v >= ?').bind(me.id, v).first(),
      db.prepare('SELECT COUNT(*) AS n FROM ext_flights INDEXED BY ext_flights_saved WHERE owner = ? AND track_saved = 1').bind(me.id).first(),
    ]);
    return h.json({ done: a.n, tracks: b.n });
  }
  // Startretning, termikk og flytid fra sporene fra noen startsteder hos kilden (?start=1,2,3), for flystedsiden.
  // Følger indeksen på startsted (ext_flights_site). Skjulte piloter og kopier er ikke med. ?ar=2025 gir bare det året.
  if (path === '/ext/track-stats/site' && m === 'GET') {
    const ids = [...new Set(String(url.searchParams.get('start') || '').split(',').filter((x) => /^\d{1,9}$/.test(x)))];
    if (!ids.length || ids.length > MAX_SITES) return h.err(400, 'Mangler startsted');
    const yr = url.searchParams.get('ar') || '';
    if (yr && !/^(19|20)\d{2}$/.test(yr)) return h.err(400, 'Ugyldig år');
    const args = [me.id, JSON.stringify(ids), MAX_SITE_ROWS];
    const inYear = yr ? (args.push(yr + '-', +yr + 1 + '-'), ' AND f.date >= ?4 AND f.date < ?5') : '';
    const { results } = await db.prepare(`SELECT json_extract(s.data, '$.to') AS "to", json_extract(s.data, '$.dur') AS dur,
        json_extract(s.data, '$.th') AS th, json_extract(s.data, '$.wind') AS wind
      FROM json_each(?2) n CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = n.value
      JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
      JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE f.copy_of IS NULL AND p.hidden = 0 AND json_type(s.data, '$.none') IS NULL${inYear}${viewSeen(me)}
      ORDER BY f.date DESC LIMIT ?3`).bind(...args).all();
    return h.json({ ...siteSummary(results), limit: results.length >= MAX_SITE_ROWS ? MAX_SITE_ROWS : null });
  }
  // Rekordene fra noen startsteder hos kilden (?start=1,2,3, ?ar=2025), for Statistikk på flystedsiden: de fem beste per
  // klasse (PG, PPG, HG …) i hver kategori (RECORDS). Alle klubbturene herfra med analysert spor og kjent dato er
  // med, ikke bare de nyeste, og basis sier hvor mange turer og piloter rekordene bygger på. Følger indeksen på startsted (ext_flights_site). Skjulte piloter og
  // kopier er ikke med. Bare for den som ser klubbturene (eieren og de med rettigheten i Konto, src/extview.js).
  if (path === '/ext/track-stats/records' && m === 'GET') {
    const ids = [...new Set(String(url.searchParams.get('start') || '').split(',').filter((x) => /^\d{1,9}$/.test(x)))];
    if (!ids.length || ids.length > MAX_SITES) return h.err(400, 'Mangler startsted');
    const yr = url.searchParams.get('ar') || '';
    if (yr && !/^(19|20)\d{2}$/.test(yr)) return h.err(400, 'Ugyldig år');
    const args = [me.id, JSON.stringify(ids)];
    const inYear = yr ? (args.push(yr + '-', +yr + 1 + '-'), ' AND f.date >= ?3 AND f.date < ?4') : '';
    const key = `rec:${me.id}:${me.extViewer ? 'v' : 'o'}:${ids.join(',')}:${yr}`;
    const kv = env && env.DB && env.DB !== db ? env.DB : null;
    const saved = kv ? await kv.prepare('SELECT value FROM app_kv WHERE key = ?1').bind(key).first().then((r) => JSON.parse(r?.value || 'null')).catch(() => null) : null;
    if (saved && Date.now() - saved.at < RECORDS_FRESH_MS) return h.json(saved.body);
    try {
      const { results } = await db.prepare(recordsSql(inYear + viewSeen(me))).bind(...args).all();
      const [basis = { n: 0, pilots: 0, older: 0 }] = (await db.prepare(basisSql(inYear + viewSeen(me))).bind(...args).all()).results;
      const waiting = waitingOf((await db.prepare(waitingSql(inYear + viewSeen(me))).bind(...args).all()).results);
      const body = { records: results.map((r) => ({ k: r.k, cls: r.cls || 'ANNET', trip: String(r.id).replace(/^fl-/, ''), date: r.date, time: r.time || '',
        pilotId: r.pid, pilot: r.name, val: r.val })), older: basis.older, basis: { n: basis.n, pilots: basis.pilots }, waiting, at: Date.now() };
      if (kv) await kv.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .bind(key, JSON.stringify({ at: body.at, body })).run().catch(() => {});
      return h.json(body);
    } catch (e) {
      if (saved && overloaded(e)) return h.json({ ...saved.body, stale: true });
      throw e;
    }
  }
  // Rekordene på tvers av alle startstedene (rekordsiden, #/rekorder): de fem beste pilotene per klasse i hver kategori,
  // fra de ferdige rekordene per pilot (sums.r, fillRecords i src/ext.js), aldri fra turene selv. ?club=: bare pilotene i
  // klubben. Hver pilot står med sin beste tur. Skjulte piloter, piloter utenfor klubbene og sammenslåtte er ikke med.
  // pending: piloter som ikke er regnet ut ennå (timesjobben tar dem).
  if (path === '/ext/track-stats/best' && m === 'GET') {
    const club = /^\d{1,6}$/.test(url.searchParams.get('club') || '') ? url.searchParams.get('club') : null;
    const args = [me.id];
    const inClub = club ? ` AND p.id IN ${IN_CLUB(args.push(club))}` : '';
    const [{ results }, clubs] = await Promise.all([db.prepare(`SELECT p.id, p.name, json_extract(p.sums, '$.r') AS r, COALESCE(json_extract(p.sums, '$.rv'), 0) AS rv
      FROM ext_pilots p WHERE p.owner = ?1 AND p.merged_into IS NULL AND p.scope IS NULL AND p.hidden = 0 AND p.sums IS NOT NULL${inClub}${viewSeen(me)}`).bind(...args).all(),
    clubList(db, me.id)]);
    return h.json({ ...bestOf(results), clubs: clubs.filter((c) => c.harvest || c.id === club).map((c) => ({ id: c.id, name: c.name, short: c.short, pilots: c.pilots })),
      club });
  }
  // Klubbturer på samme rute eller samme vei som ruta i ?r= (Routes.encode i public/js/routes.js), de likeste først.
  // Startstedene innen grensen fra avgangen finnes i flystedsdatabasen (fl_sites og fl_nocoord i hoveddatabasen), og
  // turene derfra leses med indeksen på startsted (ext_flights_site). Turer som gikk for kort fra start til å kunne være
  // like, tas bort i spørringen, og for lokale turer også de som landet et annet sted. Skjulte piloter og kopier er ikke med.
  if (path === '/ext/track-stats/route' && m === 'GET') {
    const pts = Routes.decode(url.searchParams.get('r') || '');
    if (!pts) return h.err(400, 'Mangler rute');
    const b = Routes.base(pts), starts = await routeStarts(env.DB, Routes.startPath(b), Routes.startRadius(b));
    if (!starts.length) return h.json({ flights: [], sites: 0, read: 0 });
    // Sporet til turen (strekningen fra Routes.prep, i ?c= med lengst fra start i ?e=): de likeste kontrolleres mot sporene sine
    const c = url.searchParams.has('c') ? Routes.prep(Routes.decode(url.searchParams.get('c') || '') || [], Number(url.searchParams.get('e'))) : null;
    if (url.searchParams.has('c') && !c) return h.err(400, 'Ugyldig spor');
    const { flights, read, checked } = await routeMatches(db, me, starts, pts, c ? { bp: c, tracks: env.TRACKS } : null);
    return h.json({ flights, sites: starts.length, read, checked, limit: read >= MAX_ROUTE_ROWS ? MAX_ROUTE_ROWS : null });
  }
  // Stig i termikk, XC og flytid per klubbtur med analysert spor i en periode (?from=&to=, ÅÅÅÅ-MM-DD), for Utvikling.
  // Følger indeksen over lagrede spor. Skjulte piloter og kopier er ikke med. Bare tall, ingen navn.
  if (path === '/ext/track-stats/flights' && m === 'GET') {
    const day = (k, d) => (/^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get(k) || '') ? url.searchParams.get(k) : d);
    const { results } = await db.prepare(`SELECT f.id, f.date, f.pilot_id AS pid, json_extract(s.data, '$.avgClimb') AS climb,
        json_extract(s.data, '$.xc.km') AS km, json_extract(s.data, '$.dur') AS dur
      FROM ext_flights f INDEXED BY ext_flights_saved JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
      JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE f.owner = ?1 AND f.track_saved = 1 AND f.date >= ?2 AND f.date <= ?3 AND f.copy_of IS NULL AND p.hidden = 0
        AND json_type(s.data, '$.none') IS NULL${viewSeen(me)}
      ORDER BY f.date DESC LIMIT ?4`).bind(me.id, day('from', '0000-00-00'), day('to', '9999-12-31'), MAX_DEV_ROWS).all();
    const n = (v) => (fin(v) ? v : null);
    return h.json({ flights: results.map((r) => ({ trip: String(r.id).replace(/^fl-/, ''), date: r.date, pilot: r.pid, climb: n(r.climb), km: n(r.km), dur: n(r.dur) })),
      limit: results.length >= MAX_DEV_ROWS ? MAX_DEV_ROWS : null });
  }
  if (path === '/ext/track-stats' && m === 'PUT') {
    const b = await h.readBody(req, MAX_PUT * MAX_ITEM + 1024);
    const ver = Math.floor(Number(b?.v));
    if (!Number.isSafeInteger(ver) || ver < 1 || !Array.isArray(b.stats) || b.stats.length > MAX_PUT) return h.err(400, 'Ugyldig analyse');
    const rows = b.stats.filter((x) => x && /^\d{1,9}$/.test(String(x.id)) && okData(x.s) && JSON.stringify(x.s).length <= MAX_ITEM);
    if (rows.length !== b.stats.length) return h.err(400, 'Ugyldig analyse');
    if (!rows.length) return h.json({ saved: 0 });
    return h.json({ saved: await saveStats(db, me.id, ver, rows) });
  }
  return null;
}

// Grader for en avstand i meter rundt et punkt
const box = (p, m) => { const dLat = m / 111320, dLon = m / (111320 * Math.max(0.1, Math.cos((p.lat * Math.PI) / 180))); return [p.lat - dLat, p.lat + dLat, p.lon - dLon, p.lon + dLon]; };

/**
 * Startstedene hos kilden der en tur på samme rute eller samme vei kan ha startet: innen r meter (og 1 km for
 * posisjonen til startstedet) fra punktene i path (starten av ruta), de nærmeste avgangen først (høyst MAX_SITES).
 */
export async function routeStarts(main, path, r) {
  if (!main || !path.length) return [];
  const m = r + 1000, boxes = path.map((p) => box(p, m));
  const [a, b, c, d] = [Math.min(...boxes.map((x) => x[0])), Math.max(...boxes.map((x) => x[1])), Math.min(...boxes.map((x) => x[2])), Math.max(...boxes.map((x) => x[3]))];
  const best = new Map();
  for (const t of ['fl_sites', 'fl_nocoord']) {
    const { results } = await main.prepare(`SELECT start_id, lat, lon FROM ${t} WHERE lat BETWEEN ?1 AND ?2 AND lon BETWEEN ?3 AND ?4 AND start_id IS NOT NULL LIMIT 2000`)
      .bind(a, b, c, d).all();
    for (const x of results) {
      const q = { lat: x.lat, lon: x.lon };
      if (Math.min(...path.map((p) => Routes.dist(p, q))) > m) continue;
      const k = Routes.dist(path[0], q);
      if (!(best.get(String(x.start_id)) <= k)) best.set(String(x.start_id), k);
    }
  }
  return [...best].sort((x, y) => x[1] - y[1]).slice(0, MAX_SITES).map(([id]) => id);
}

/**
 * Turene fra startstedene som er på samme rute eller gikk samme vei som pts (punkter fra Routes.decode), de likeste først. Bare tall,
 * posisjonene for avgang og landing, og navnet på piloten og vingen, som i lista over klubbturer.
 */
export async function routeMatches(db, me, starts, pts, verify = null) {
  const b = Routes.base(pts), args = [me.id, JSON.stringify(starts), MAX_ROUTE_ROWS, Math.floor(Routes.minExtent(b))];
  // Lokal tur: bare samme rute er mulig, så landingen må være innen grensen
  let land = '';
  if (b.ext < Routes.PART_MIN_M) {
    args.push(...box(pts[pts.length - 1], b.lim));
    land = ` AND json_extract(s.data, '$.ld[0]') BETWEEN ?5 AND ?6 AND json_extract(s.data, '$.ld[1]') BETWEEN ?7 AND ?8`;
  }
  const { results } = await db.prepare(`SELECT f.id, f.date, f.time, f.pilot_id AS pid, p.name AS pilot, f.takeoff, json_extract(f.data, '$.glider') AS glider,
      json_extract(s.data, '$.to') AS "to", json_extract(s.data, '$.ld') AS ld, json_extract(s.data, '$.th') AS th,
      json_extract(s.data, '$.dur') AS dur, json_extract(s.data, '$.xc.km') AS km
    FROM json_each(?2) n CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = n.value
    JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
    JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
    WHERE f.copy_of IS NULL AND p.hidden = 0 AND json_type(s.data, '$.none') IS NULL
      AND json_extract(s.data, '$.maxDist') >= ?4${land}${viewSeen(me)}
    ORDER BY f.date DESC LIMIT ?3`).bind(...args).all();
  const json = (v) => { try { return v == null ? null : JSON.parse(v); } catch { return null; } };
  const out = [];
  for (const x of results) {
    const to = json(x.to), ld = json(x.ld), l = Routes.line({ to, ld, th: json(x.th) }), hit = Routes.similar(b, l);
    if (!hit) continue;
    out.push({ trip: String(x.id).replace(/^fl-/, ''), date: x.date, time: x.time || null, pilotId: x.pid, pilot: x.pilot, takeoff: x.takeoff || '',
      glider: typeof x.glider === 'string' ? x.glider.slice(0, 120) : '', dur: fin(x.dur) ? x.dur : null, km: fin(x.km) ? x.km : null,
      to: [rnd(to[0], 5), rnd(to[1], 5)], ld: [rnd(ld[0], 5), rnd(ld[1], 5)], d: hit.d, kind: hit.kind, late: hit.late, reach: hit.reach, score: rnd(hit.score, 3) });
  }
  out.sort((x, y) => x.score - y.score || (x.date < y.date ? 1 : -1));
  if (!verify) return { flights: out.slice(0, MAX_ROUTE_OUT), read: results.length, checked: 0 };
  // Linjene fra analysen er grove (en tur uten termikk er en rett linje), så de likeste kontrolleres mot de ekte sporene,
  // og bare de som fulgte sporet til turen, er med
  const top = out.slice(0, MAX_ROUTE_CHECK);
  const texts = await Promise.all(top.map((x) => getText(verify.tracks, `x/${me.id}/${x.trip}`).catch(() => null)));
  const ok = [];
  top.forEach((x, i) => {
    const hit = texts[i] == null ? null : Routes.check(verify.bp, trackPoints(x.trip + '.kml', texts[i]), { to: x.to, ld: x.ld });
    if (hit) ok.push({ ...x, d: hit.d, kind: hit.kind, late: hit.late, reach: hit.reach, score: rnd(hit.score, 3) });
  });
  ok.sort((x, y) => x.score - y.score || (x.date < y.date ? 1 : -1));
  return { flights: ok.slice(0, MAX_ROUTE_OUT), read: results.length, checked: top.length };
}

/**
 * Lagrer analysene ([{ id: tur-id uten «fl-», s: sammendrag }]) for eieren, fra nettleseren eller jobben på serveren
 * (src/trackstats.js). Bare for turer eieren har med lagret spor, og en nyere versjon overskrives ikke av en eldre.
 * Gir antallet som ble lagret.
 */
export async function saveStats(db, owner, ver, rows, now = Date.now()) {
  const res = await db.batch([...rows.map((x) => db.prepare(`INSERT INTO ext_track_stats (owner, id, v, data, at)
    SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM ext_flights WHERE owner = ?1 AND id = ?2 AND track_saved = 1)
    ON CONFLICT(owner, id) DO UPDATE SET v = ?3, data = ?4, at = ?5 WHERE ext_track_stats.v <= ?3`).bind(owner, 'fl-' + x.id, ver, JSON.stringify(x.s), now)),
  // Summene til pilotene regnes ut på nytt: flytiden fra sporet og kvalitetsflaggene for sporet er med i dem
  db.prepare(`UPDATE ext_pilots SET stale = 1 WHERE owner = ?1 AND sums IS NOT NULL AND stale IS NOT 1 AND id IN
    (SELECT f.pilot_id FROM json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.id = j.value)`).bind(owner, JSON.stringify(rows.map((x) => 'fl-' + x.id)))]);
  return res.slice(0, -1).reduce((n, r) => n + Number(r.meta?.changes ?? r.changes ?? 0), 0);
}
