// Modellvær til turene (gjennomgangen i desember 2026, oppgave 16, beslutning 0021).
// Været hentes og lagres av værtjenesten (wx, service binding WX, RPC WxApi), ikke her. Flylogg vet hvilke turer som
// trenger vær og hvem som får se det: den faste jobben «weather» (hver time) finner dagene og legger dem i køen hos
// værtjenesten, og API-et (GET /api/wx) leser dem derfra. Bare koordinatene til ruta (0,1°, «61.2,10.4») og datoen
// sendes, aldri hvem som fløy.
//
// Den faste jobben gjør to ting:
//   1. scan: går gjennom nye turer (egne og klubbturer, etter rowid, med markøren i app_kv «wx:own» og «wx:ext») og
//      legger dagene i køen. En tur som endres, beholder rowid, så i tillegg går en runde gjennom alle turene på nytt,
//      i bolker (markørene «wx:own:s» og «wx:ext:s»), og begynner forfra tidligst et døgn etter forrige start. Da får
//      også turer som har fått posisjon, dato eller analyse av sporet senere, vær.
//   2. move: flytter dagene som ble hentet her før (wx_days) og køen (wx_need) til værtjenesten, i bolker, én gang.
//      Markøren er «wx:moved». Tabellene slettes i en senere endring, når flyttingen er ferdig i drift.
//
// Posisjonen er avgangen der den finnes: analysen av sporet (stats.to på egne turer, ext_track_stats på klubbturer),
// så startstedet i registeret, og til slutt landingen (egne) eller første punkt i sporet (klubbturer). Egne turer uten
// spor får vær når startstedet hos kilden er kjent (ext.startId).
//
// API-et svarer bare for en rute og dag der brukeren kan se en tur, og bare slike dager settes i køen.
import { patient } from './ext.js';

export const HOURS = [6, 21]; // lokal tid (Europe/Oslo). Timene utenfor lagres ikke.
const H0 = HOURS[0], NH = HOURS[1] - HOURS[0] + 1;
const LAG = 6; // dager, som i værtjenesten: arkivet er omtrent fem dager etter
// Navnet i datakontrakten til værtjenesten (schema/v1/model-day.json) → kort navn i svaret til siden
export const VARS = [
  ['wind_ms', 'w'], ['dir_deg', 'd'], ['gust_ms', 'g'], ['wind100_ms', 'w1'], ['dir100_deg', 'd1'], ['temp_c', 't'],
  ['dewpoint_c', 'td'], ['cloud_low_pct', 'c'], ['radiation_wm2', 'r'], ['precip_mm', 'p'],
];

export function wxSchema(db) {
  return db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS wx_days (cell TEXT NOT NULL, date TEXT NOT NULL, data TEXT NOT NULL, at INTEGER,
      PRIMARY KEY (cell, date)) WITHOUT ROWID`),
    // Bare igjen til flyttingen til værtjenesten er ferdig (move). prio = 1: noen venter på dagen.
    db.prepare(`CREATE TABLE IF NOT EXISTS wx_need (cell TEXT NOT NULL, date TEXT NOT NULL, prio INTEGER DEFAULT 0, tries INTEGER DEFAULT 0,
      PRIMARY KEY (cell, date)) WITHOUT ROWID`),
  ]);
}

/** Ruta for et punkt, eller null. 0,1° er rutenettet i reanalysen. */
export function cellOf(lat, lon) {
  lat = +lat; lon = +lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return null;
  const r = (x) => (Math.round(x * 10) / 10).toFixed(1);
  return `${r(lat)},${r(lon)}`;
}
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** En dato som kan ha vær: hel dato fra 1940 til LAG dager før now. */
export function wxDate(date, now = Date.now()) {
  const m = DAY.exec(String(date || ''));
  if (!m || +m[1] < 1940 || m[2] === '00' || m[3] === '00') return false;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return Number.isFinite(t) && t <= now - LAG * 864e5;
}
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** En dag fra værtjenesten (datakontrakten) i det korte formatet siden bruker: { m, h0, e, w: [...], d: [...], … }. */
export function fromModelDay(d) {
  if (!d || !Array.isArray(d.hours) || !d.hours.length) return null;
  const day = { m: d.model, h0: d.hours[0].local_hour ?? H0, e: Number.isFinite(d.elevation_m) ? d.elevation_m : null };
  for (const [name, s] of VARS) day[s] = d.hours.map((h) => (Number.isFinite(h[name]) ? h[name] : null));
  return day;
}

/** Tallene for én time av en dag (lokal tid), med skybasen anslått fra duggpunktet (125 m per grad, over terrenget i modellen). */
export function wxAt(day, hour) {
  if (!day) return null;
  const k = Math.min(NH - 1, Math.max(0, Math.round(hour) - (day.h0 ?? H0)));
  const o = { hour: (day.h0 ?? H0) + k };
  for (const [, s] of VARS) o[s] = day[s]?.[k] ?? null;
  o.base = o.t != null && o.td != null ? Math.max(0, Math.round((o.t - o.td) * 125 / 50) * 50) : null;
  return o;
}

// ---------- 1. Nye turer → køen ----------
const kvGet = async (db, k) => (await db.prepare('SELECT value FROM app_kv WHERE key = ?').bind(k).first())?.value ?? null;
const kvSet = (db, k, v) => db.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(k, String(v)).run();
/** Legger [rute, dato]-par i køen hos værtjenesten, 500 om gangen. Gir antallet nye. */
async function enqueue(env, pairs, prio = 0) {
  const list = [...new Map(pairs.filter((p) => p[0] && p[1]).map((p) => [p[0] + '|' + p[1], [p[0], p[1]]])).values()];
  let n = 0;
  for (let i = 0; i < list.length; i += 500) n += (await env.WX.queueModelDays(list.slice(i, i + 500), prio)) || 0;
  return n;
}
const p0Of = (v) => { try { const p = JSON.parse(v); return Array.isArray(p) && p.length >= 2 ? p : null; } catch { return null; } };
const DAY_MS = 864e5;

/**
 * Leser turene etter markøren `key` og legger dagene i køen. Med `sweep` er markøren runden gjennom alle turene: når
 * den når slutten, begynner den forfra, men tidligst et døgn etter forrige start («<key>:at»).
 */
async function scanFrom(env, key, rows, now, sweep, read, pairsOf) {
  const db = env.DB;
  let after = +(await kvGet(db, key)) || 0;
  if (sweep && after === 0) {
    const at = +(await kvGet(db, key + ':at')) || 0;
    if (now - at < DAY_MS) return 0;
    await kvSet(db, key + ':at', now);
  }
  const results = await read(after, rows);
  const pairs = results.length ? await pairsOf(results) : [];
  const n = await enqueue(env, pairs.filter((p) => p[0] && wxDate(p[1], Infinity)));
  if (results.length) after = results[results.length - 1].r;
  // Runden er ferdig: neste begynner forfra. Markøren for nye turer står ved den siste.
  await kvSet(db, key, sweep && results.length < rows ? 0 : after);
  return n;
}

/** Posisjoner for startsteder hos kilden: registeret, ellers anslaget fra sporene. */
async function sitePos(db, sids) {
  const at = new Map();
  if (!sids.length) return at;
  const { results } = await patient(() => db.prepare(`SELECT start_id, lat, lon FROM fl_sites WHERE start_id IN (SELECT value FROM json_each(?1)) AND lat IS NOT NULL
    UNION ALL SELECT start_id, lat, lon FROM fl_nocoord WHERE start_id IN (SELECT value FROM json_each(?1)) AND lat IS NOT NULL`).bind(JSON.stringify(sids)).all());
  for (const p of results) if (!at.has(p.start_id)) at.set(p.start_id, [p.lat, p.lon]);
  return at;
}

/** Egne turer: avgangen (stats.to), startstedet hos kilden, eller landingen for turer som ikke er regnet om ennå. */
const readOwn = (db) => (after, rows) => patient(() => db.prepare(`SELECT rowid AS r, date,
    json_extract(data, '$.stats.to[0]') AS lat, json_extract(data, '$.stats.to[1]') AS lon,
    CAST(json_extract(data, '$.extRef.startId') AS TEXT) AS sid,
    json_extract(data, '$.landingPos.lat') AS llat, json_extract(data, '$.landingPos.lon') AS llon
  FROM flights WHERE rowid > ?1 ORDER BY rowid LIMIT ?2`).bind(after, rows).all()).then((x) => x.results);
const ownPairs = (db) => async (results) => {
  const at = await sitePos(db, [...new Set(results.filter((x) => x.lat == null && x.sid).map((x) => x.sid))]);
  return results.map((x) => {
    const p = x.lat != null ? [x.lat, x.lon] : (x.sid && at.get(x.sid)) || (x.llat != null ? [x.llat, x.llon] : null);
    return [p ? cellOf(p[0], p[1]) : null, x.date];
  });
};
/** Klubbturer: avgangen i analysen av sporet, startstedet i registeret (eller anslått fra sporene), ellers første punkt i sporet. */
const readExt = (ext) => (after, rows) => patient(() => ext.prepare(`SELECT f.rowid AS r, f.date, CAST(json_extract(f.data, '$.startId') AS TEXT) AS sid,
    json_extract(f.data, '$.p0') AS p0, json_extract(s.data, '$.to') AS "to"
  FROM ext_flights f LEFT JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
  WHERE f.rowid > ?1 ORDER BY f.rowid LIMIT ?2`).bind(after, rows).all()).then((x) => x.results);
const extPairs = (db) => async (results) => {
  const at = await sitePos(db, [...new Set(results.filter((x) => !p0Of(x.to) && x.sid).map((x) => x.sid))]);
  return results.map((x) => {
    const p = p0Of(x.to) || (x.sid && at.get(x.sid)) || p0Of(x.p0);
    return [p ? cellOf(p[0], p[1]) : null, x.date];
  });
};

// ---------- 2. Flyttingen til værtjenesten ----------
const MOVE_ROWS = 500;
/** Flytter høyst batches × MOVE_ROWS lagrede dager, og til slutt køen. Gir antallet flyttet, eller null når det er ferdig. */
export async function moveDays(env, { batches = 20 } = {}) {
  const db = env.DB;
  let at = await kvGet(db, 'wx:moved');
  if (at === 'done') return null;
  let n = 0;
  for (let b = 0; b < batches; b++) {
    const [c, d] = at ? at.split('|') : ['', ''];
    const { results } = await patient(() => db.prepare(`SELECT cell, date, data FROM wx_days WHERE cell > ?1 OR (cell = ?1 AND date > ?2)
      ORDER BY cell, date LIMIT ?3`).bind(c, d, MOVE_ROWS).all());
    if (results.length) {
      await env.WX.importModelDays(results.map((r) => ({ cell: r.cell, date: r.date, data: JSON.parse(r.data) })));
      n += results.length;
      const last = results[results.length - 1];
      at = last.cell + '|' + last.date;
      await kvSet(db, 'wx:moved', at);
    }
    if (results.length < MOVE_ROWS) {
      // Køen: dagene som ventet her, med samme prio
      for (const prio of [1, 0]) {
        const { results: need } = await db.prepare('SELECT cell, date FROM wx_need WHERE prio = ? AND tries < 3').bind(prio).all();
        await enqueue(env, need.map((x) => [x.cell, x.date]), prio);
      }
      await kvSet(db, 'wx:moved', 'done');
      break;
    }
  }
  return n;
}

/** Den faste jobben. Uten værtjenesten (binding WX) gjør den ingenting, så markørene står til den er der. */
export async function weatherJob(env, { ext = null, rows = 10000, sweep = 20000, now = Date.now() } = {}) {
  if (!env.WX) return 'venter på værtjenesten';
  const db = env.DB;
  let own = 0, club = 0;
  for (const [key, n, s] of [['wx:own', rows, false], ['wx:own:s', sweep, true]]) own += await scanFrom(env, key, n, now, s, readOwn(db), ownPairs(db));
  if (ext) for (const [key, n, s] of [['wx:ext', rows, false], ['wx:ext:s', sweep, true]]) club += await scanFrom(env, key, n, now, s, readExt(ext), extPairs(db));
  const moved = await moveDays(env);
  return `${own + club} nye i køen hos værtjenesten${moved != null ? `, ${moved} dager flyttet` : ''}`;
}

// ---------- API ----------
// Så mange nye dager kan én bruker sette i køen per døgn (UTC), i tillegg til kravet om en tur brukeren kan se. Turene
// kommer i køen av seg selv i den faste jobben, så grensen merkes bare av den som åpner svært mange gamle turer samme dag.
export const MAX_NEW = 200;
/** Teller en ny dag for brukeren og gir antallet i dag. Tellerne ligger i én rad, som begynner på nytt hver dag. */
async function countNew(db, uid, now) {
  const r = await db.prepare(`INSERT INTO app_kv (key, value) VALUES ('wx:new', json_object('d', ?1, 'u', json_object(?2, 1)))
    ON CONFLICT(key) DO UPDATE SET value = CASE WHEN json_extract(value, '$.d') = ?1
      THEN json_set(value, '$.u."' || ?2 || '"', COALESCE(json_extract(value, '$.u."' || ?2 || '"'), 0) + 1) ELSE excluded.value END
    RETURNING json_extract(value, '$.u."' || ?2 || '"') AS n`).bind(new Date(now).toISOString().slice(0, 10), uid).first();
  return r.n;
}
// Hvor langt fra en kjent posisjon på turen ruta kan ligge, i grader: avgangen er nær, landingen kan ligge langt unna
// på en XC-tur. Grensene er bare for å se at turen er der, ikke for å finne den.
const NEAR_TO = 0.15, NEAR_LD = 1.5;
/**
 * Om brukeren kan se en tur denne dagen nær ruta: egne turer, og turer andre har delt med alle eller med klubben
 * (samme regel som canSee i src/worker.js). Uten slik tur svarer API-et ikke, så det verken røper hvor andre har fløyet
 * eller fyller køen med dager ingen har turer.
 */
async function seesFlight(db, me, cell, date) {
  // To deler, så indeksene på eier og synlighet brukes (flights har ingen indeks på dato)
  const pos = `json_extract(f.data, '$.stats.to[0]') AS lat, json_extract(f.data, '$.stats.to[1]') AS lon,
    json_extract(f.data, '$.landingPos.lat') AS llat, json_extract(f.data, '$.landingPos.lon') AS llon`;
  const { results } = await db.prepare(`SELECT ${pos} FROM flights f WHERE f.owner = ?2 AND f.date = ?1
    UNION ALL SELECT ${pos} FROM flights f JOIN users u ON u.id = f.owner
    WHERE f.visibility IN ('offentlig', 'klubb') AND f.date = ?1 AND f.owner != ?2 AND (f.visibility = 'offentlig' OR (?3 IS NOT NULL AND u.club = ?3)) LIMIT 400`)
    .bind(date, me.id, me.club || null).all();
  const [clat, clon] = cell.split(',').map(Number);
  const near = (lat, lon, d) => lat != null && Math.abs(lat - clat) <= d && Math.abs(lon - clon) <= d;
  return results.some((x) => near(x.lat, x.lon, NEAR_TO) || near(x.llat, x.llon, NEAR_LD));
}

/** Dagen fra værtjenesten, eller den som ble hentet her før, til flyttingen er ferdig. queued: prio i køen, eller null. */
async function storedDay(env, cell, date) {
  let r = { day: null, queued: null, down: true };
  // Svarer ikke værtjenesten (eller den finnes ikke, som lokalt), svarer API-et at været kommer senere
  if (env.WX) try { r = await env.WX.modelDay(cell, date); } catch { /* r.down */ }
  if (r.day) return { day: fromModelDay(r.day), queued: null };
  if ((await kvGet(env.DB, 'wx:moved')) !== 'done') {
    const row = await env.DB.prepare('SELECT data FROM wx_days WHERE cell = ? AND date = ?').bind(cell, date).first();
    if (row) return { day: JSON.parse(row.data), queued: null };
  }
  return { day: null, queued: r.queued, down: !!r.down };
}

/** GET /api/wx?lat=&lon=&date=&hour=: været ved avgang for en tur brukeren kan se. Finnes det ikke, settes dagen først i køen. */
export async function wxRoute(env, url, h, me, now = Date.now()) {
  const q = url.searchParams, cell = cellOf(q.get('lat'), q.get('lon')), date = q.get('date') || '';
  if (!cell || !DAY.test(date)) return h.err(400, 'Mangler posisjon eller dato');
  if (!(await seesFlight(env.DB, me, cell, date))) return h.err(404, 'Ingen tur der den dagen');
  const hour = Math.min(23, Math.max(0, Math.floor(+q.get('hour')) || 12));
  const { day, queued, down } = await storedDay(env, cell, date);
  if (day) return h.json({ cell, date, day, at: wxAt(day, hour) });
  if (!wxDate(date, now) || down) return h.json({ cell, date, day: null, later: wxDate(date, Infinity) }); // for nylig, eller ugyldig
  if (queued) return h.json({ cell, date, day: null, queued: true });
  if (queued == null && (await countNew(env.DB, me.id, now)) > MAX_NEW) return h.json({ cell, date, day: null, limited: true });
  await enqueue(env, [[cell, date]], 1);
  return h.json({ cell, date, day: null, queued: true });
}
