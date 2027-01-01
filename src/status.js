// Driftsstatus for eieren: størrelse og vekst (én måling per dag), og svartider og feil i API-et (samlet per dag).
//
// Bare tall om systemet lagres: ingen bruker, IP, adresse med spørrestreng eller innhold. Delene av API-et er faste navn
// («flights», «ext/pilots»), aldri id-er. Svartidene samles i minnet og skrives noen sekunder senere, så hver forespørsel
// ikke gir en skriving. Stoppes Workeren før det, mangler de siste, så tallene er omtrentlige.
import { patient, wait } from './ext.js';
import { extDb } from './extdb.js';
import { logError } from './log.js';
import { aiUsage } from './ask.js';
import { flTextAiUsage } from './fltext.js';

const DAY = 864e5, KEEP_DAYS = 90, DB_MAX = 10 * 1024 ** 3; // D1 tillater høyst 10 GB per database
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);

export function statusSchema(db) {
  return db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS metrics_daily (day TEXT PRIMARY KEY, data TEXT NOT NULL, at INTEGER)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS metrics_api (day TEXT NOT NULL, area TEXT NOT NULL, n INTEGER NOT NULL, errors INTEGER NOT NULL, slow INTEGER NOT NULL,
      ms INTEGER NOT NULL, max_ms INTEGER NOT NULL, last_error INTEGER, PRIMARY KEY (day, area))`),
  ]);
}

/** Delen av API-et for en adresse. Bare de to første leddene, og det andre bare der det er et fast navn. */
export function areaOf(path) {
  const m = /^\/([a-z0-9-]{1,20})(?:\/([a-z-]{1,20})(?=\/|$))?/.exec(path);
  return !m ? null : ['ext', 'admin'].includes(m[1]) && m[2] ? `${m[1]}/${m[2]}` : m[1];
}

const SLOW = 2000, FLUSH_AFTER = 5000;
let pending = new Map(), scheduled = 0;
/** Noterer ett svar. Ukjente adresser og avviste innlogginger telles ikke, så ingen utenfra kan fylle tabellen. */
export function record(env, ctx, path, status, ms, now = Date.now(), method = 'GET') {
  // Å se spor og startsteder i appen («…-read») er noe annet enn at bokmerket lagrer dem
  const a = areaOf(path), area = ['ext/tracks', 'flsites'].includes(a) && method === 'GET' ? a + '-read' : a;
  if (!area || [401, 403, 404].includes(status)) return;
  const k = dayOf(now) + ' ' + area, x = pending.get(k) || { n: 0, errors: 0, slow: 0, ms: 0, max: 0, last: null };
  x.n++; x.ms += ms; x.max = Math.max(x.max, ms);
  if (ms >= SLOW) x.slow++;
  if (status >= 500) { x.errors++; x.last = now; }
  pending.set(k, x);
  // Bare tidspunktet deles mellom forespørsler, aldri ventingen (src/worker.js). Blir den avbrutt, tar en senere over.
  if (!ctx?.waitUntil || now - scheduled < FLUSH_AFTER + 3000) return;
  scheduled = now;
  ctx.waitUntil(wait(FLUSH_AFTER).then(() => flush(env.DB)).catch(() => { /* målingen er ikke viktig nok til å feile på */ }));
}
export async function flush(db) {
  const l = [...pending];
  pending = new Map();
  if (!l.length) return;
  // Er databasen opptatt, legges tallene tilbake til neste gang. Ellers mangler feilene nettopp når de er flest.
  try { await db.batch(l.map(([k, x]) => db.prepare(`INSERT INTO metrics_api (day, area, n, errors, slow, ms, max_ms, last_error) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
    ON CONFLICT(day, area) DO UPDATE SET n = n + ?3, errors = errors + ?4, slow = slow + ?5, ms = ms + ?6, max_ms = MAX(max_ms, ?7), last_error = COALESCE(?8, last_error)`)
    .bind(k.slice(0, 10), k.slice(11), x.n, x.errors, x.slow, Math.round(x.ms), Math.round(x.max), x.last))); } catch (e) {
    for (const [k, x] of l) {
      const y = pending.get(k);
      pending.set(k, !y ? x : { n: x.n + y.n, errors: x.errors + y.errors, slow: x.slow + y.slow, ms: x.ms + y.ms, max: Math.max(x.max, y.max), last: y.last || x.last });
    }
    throw e;
  }
}

// Sporlageret: antall filer og størrelse. Lista leses 1000 filer om gangen, så den måles bare én gang per dag.
async function trackStore(bucket) {
  let cursor, files = 0, bytes = 0;
  for (let i = 0; i < 900; i++) {
    const r = await bucket.list({ cursor, limit: 1000 });
    for (const o of r.objects) { files++; bytes += o.size; }
    if (!r.truncated) return { files, fileBytes: bytes };
    cursor = r.cursor;
  }
  return {}; // for mange filer til å telles i én kjøring: heller ikke noe tall enn et galt
}

/** Måler størrelsen nå, og lagrer den som dagens måling. Sporlageret telles bare når files er satt (cron): det tar tid. */
export async function measure(env, { files = false, now = Date.now() } = {}) {
  const db = env.DB, day = dayOf(now), one = (sql) => patient(() => db.prepare(sql).all()), n = async (sql) => (await one(sql)).results[0].n;
  const before = await db.prepare('SELECT data FROM metrics_daily WHERE day = ?').bind(day).first(), had = before ? JSON.parse(before.data) : {};
  // Klubbdataene ligger i en egen database når de er flyttet (src/extdb.js). Størrelsen er da summen av begge.
  const x = (await extDb(env)).db, xn = async (sql) => (await patient(() => x.prepare(sql).all())).results[0].n;
  const size = async (b) => (await patient(() => b.prepare('SELECT 1 AS n').all())).meta?.size_after ?? null;
  const first = await patient(() => x.prepare('SELECT COUNT(*) AS n FROM ext_flights').all());
  const sizes = x === db ? [first.meta?.size_after ?? null] : [await size(db), first.meta?.size_after ?? null];
  const d = {
    dbBytes: sizes.includes(null) ? null : sizes.reduce((a, b) => a + b, 0), extFlights: first.results[0].n,
    // Samme vilkår som i indeksene ext_flights_saved og ext_flights_missing, så ikke hele tabellen leses
    extTracks: await xn('SELECT COUNT(*) AS n FROM ext_flights WHERE track_saved = 1'),
    extMissing: await xn('SELECT COUNT(*) AS n FROM ext_flights WHERE has_track = 1 AND track_saved = 0'),
    // Sporanalysen med nyeste versjon (den høyeste i tabellen): én gjennomgang av nøklene og versjonen, ikke analysene
    ...(await patient(() => x.prepare('SELECT v, COUNT(*) AS n FROM ext_track_stats GROUP BY v ORDER BY v DESC LIMIT 1').all())
      .then((r) => (r.results[0] ? { extAnalyzed: r.results[0].n, extAnalyzedV: r.results[0].v } : {})).catch(() => ({}))),
    extPilots: await xn('SELECT COUNT(*) AS n FROM ext_pilots WHERE merged_into IS NULL'),
    flights: await n('SELECT COUNT(*) AS n FROM flights'), users: await n('SELECT COUNT(*) AS n FROM users'),
    ...(had.files != null ? { files: had.files, fileBytes: had.fileBytes } : {}),
  };
  const save = () => db.prepare('INSERT INTO metrics_daily (day, data, at) VALUES (?1, ?2, ?3) ON CONFLICT(day) DO UPDATE SET data = ?2, at = ?3').bind(day, JSON.stringify(d), now);
  await db.batch([
    save(),
    db.prepare('DELETE FROM metrics_api WHERE day < ?').bind(dayOf(now - KEEP_DAYS * DAY)),
  ]);
  // Etter at resten er lagret, så en feil her ikke koster hele målingen
  if (files && d.files == null) { Object.assign(d, await trackStore(env.TRACKS)); await save().run(); }
  return d;
}

// De faste jobbene (cron, src/worker.js), og hvor lenge det kan gå mellom to vellykkede kjøringer før noe er galt.
// Siste kjøring ligger i app_kv under «job:<id>»: { at, ok, ms, error, info }.
// move: flyttingen av klubbdataene (src/extdb.js), som slutter å gå når den er ferdig. Den meldes bare når den feiler.
export const JOBS = { migrate: 3, copies: 3, sums: 3, classes: 3, gzip: 3, raw: 3, weather: 3, forecast: 3, klaff: 26, sites: 13, competitions: 13, status: 13, audit: 13, backup: 13, trackstats: 3, ownstats: 3, sitetext: 26, fltext: 26, market: 13, trash: 3, orphans: 13, move: 24 * 365 * 100 }; // timer
// Hver jobb har en frist. Går den over fristen, noteres den som feilet, og de neste jobbene kjøres, så en jobb som henger
// ikke stopper resten (for eksempel sikkerhetskopien, som går sist). Låsen i app_kv «lock:<id>» hindrer at samme jobb
// kjører to ganger samtidig. Den gjelder til jobben er ferdig, eller høyst to ganger fristen.
export const DEADLINE = { backup: 12 * 60e3, move: 10 * 60e3 }; // ms, andre jobber 4 minutter
const deadlineOf = (id) => DEADLINE[id] || 4 * 60e3;
/** Svaret fra en jobb som ikke kjørte, fordi den allerede kjører eller venter: ingenting noteres. */
export const SKIP = Symbol('skip');
/** Kjører en jobb og noterer utfallet. En feil stopper ikke de neste jobbene. */
export async function runJob(db, id, run, { deadline = deadlineOf(id), now = Date.now } = {}) {
  const at = now(), key = 'job:' + id, lock = 'lock:' + id;
  const got = await db.prepare(`INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2
    WHERE CAST(value AS INTEGER) < ?3 RETURNING key`).bind(lock, String(at), at - 2 * deadline).first().catch(() => ({ key: lock }));
  if (!got) return SKIP;
  const unlock = () => db.prepare('DELETE FROM app_kv WHERE key = ?1 AND value = ?2').bind(lock, String(at)).run().catch(() => {});
  let info = null, error = null, timer;
  const job = Promise.resolve().then(run);
  job.then(unlock, unlock); // låsen tas bort når jobben er ferdig, også når den gikk over fristen
  try {
    info = await Promise.race([job, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`brukte mer enn ${Math.round(deadline / 60e3)} min`)), deadline); })]);
  } catch (e) { error = String((e && e.message) || e).slice(0, 160); logError(`Fast jobb «${id}» feilet`, { 'event.name': 'job.failed', 'job.name': id, 'error.type': e?.name }); }
  finally { clearTimeout(timer); }
  if (info === SKIP) return SKIP;
  // Svaret fra jobben når det er en kort tekst («venter: …», «allerede sendt i dag»), så det synes hvorfor en jobb ikke gjorde
  // noe. 31.12.2026 hadde sammendraget til værtjenesten ikke blitt sendt siden 29.12. uten at noe viste hvorfor.
  const done = { at, ms: now() - at, error, info: id === 'backup' ? info || null : typeof info === 'string' ? info.slice(0, 160) : null };
  try {
    const before = await db.prepare('SELECT value FROM app_kv WHERE key = ?').bind(key).first();
    const ok = error ? (before ? JSON.parse(before.value).ok : null) : at;
    await db.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(key, JSON.stringify({ ...done, ok })).run();
  } catch (e) { logError(`Fast jobb «${id}»: utfallet ble ikke lagret`, { 'event.name': 'job.result_not_saved', 'job.name': id }); }
  return info;
}
// Målene for tjenesten (SLO): andelen kall som ikke feiler på serveren, og andelen som svarer raskt nok, siste 28 dager.
// Feilbudsjettet er det som kan gå galt før målet er brutt: ved 99,5 % er det 5 av 1000 kall.
// Bokmerket lagrer flere tusen spor om dagen, og ville skjult feil på sidene. Derfor måles hentingen for seg.
const SLO_DAYS = 28;
export const SLO = [['availability', 0.995, 'errors'], ['latency', 0.99, 'slow']];
// ext/track-stats er analysen av klubbsporene i bakgrunnen (beslutning 0014).
const HARVEST = ['ext/tracks', 'ext/sync', 'ext/import', 'ext/missing-tracks', 'ext/missing-sites', 'ext/sites', 'flsites', 'ext/track-stats'];
const kindOf = (area) => (HARVEST.includes(area) ? 'harvest' : 'site');
const KINDS = ['site', 'harvest'];
/** rows: kall, feil og trege kall per dag og del av API-et. budget: hvor stor del av feilbudsjettet som er igjen (under 0 er målet brutt). */
export function slo(rows, now = Date.now()) {
  const l = rows.filter((d) => d.day > dayOf(now - SLO_DAYS * DAY));
  return KINDS.flatMap((kind) => {
    const k = l.filter((d) => kindOf(d.area) === kind), sum = (x) => k.reduce((t, d) => t + d[x], 0), n = sum('n');
    return SLO.map(([id, target, bad]) => ({ kind, id, target, days: SLO_DAYS, bad: sum(bad), n, value: n ? 1 - sum(bad) / n : null, budget: n ? 1 - sum(bad) / n / (1 - target) : null }));
  });
}
// Varsel når feilbudsjettet brukes opp fort: i dag og i går har minst 2 % av kallene feilet (fire ganger det målet tåler)
// og minst 10, og den siste feilen er nyere enn seks timer. Uten nye feil blir tilstanden ok igjen av seg selv.
const BURN = { rate: 4, min: 10, fresh: 6 * 36e5 };
/** rows: som i slo, med last_error. Gir «ok» eller «burning» for siden og for hentingen. */
export function burning(rows, now = Date.now()) {
  const l = rows.filter((d) => d.day >= dayOf(now - DAY)), target = SLO[0][1];
  return Object.fromEntries(KINDS.map((kind) => {
    const k = l.filter((d) => kindOf(d.area) === kind), sum = (x) => k.reduce((t, d) => t + d[x], 0), errors = sum('errors');
    const hot = errors >= BURN.min && errors / sum('n') >= BURN.rate * (1 - target) && now - Math.max(...k.map((d) => d.last_error || 0)) < BURN.fresh;
    return [kind, hot ? 'burning' : 'ok'];
  }));
}
/** Tilstanden: ok, failed (siste kjøring feilet), late (for lenge siden den gikk) eller never. */
export function jobState(id, row, now = Date.now()) {
  if (!row) return 'never';
  if (row.error) return 'failed';
  return now - row.ok > JOBS[id] * 36e5 ? 'late' : 'ok';
}

// Åpen helsesjekk (/api/v1/health) for varslingen i .github/workflows/driftsvarsel.yml: bare tilstanden til hver fast
// jobb, og om det er for mange feil (burning), ingen tider, feilmeldinger eller tall. Svaret huskes ett minutt i Workeren, så sjekken koster nesten ingenting.
let healthMemo = null;
export async function health(env, now = Date.now()) {
  if (healthMemo && now - healthMemo.at < 60e3) return healthMemo.body;
  const [jobRows, api] = await Promise.all([
    env.DB.prepare("SELECT key, value FROM app_kv WHERE key LIKE 'job:%'").all(),
    env.DB.prepare('SELECT day, area, n, errors, last_error FROM metrics_api WHERE day >= ?').bind(dayOf(now - DAY)).all(),
  ]);
  const last = Object.fromEntries(jobRows.results.map((x) => [x.key.slice(4), JSON.parse(x.value)]));
  const jobs = Object.fromEntries(Object.keys(JOBS).map((id) => [id, jobState(id, last[id], now)]));
  // «never» er ikke en feil: en ny jobb har ikke rukket å gå ennå
  const errors = burning(api.results, now);
  const body = { ok: Object.values(jobs).every((x) => x === 'ok' || x === 'never') && Object.values(errors).every((x) => x === 'ok'), jobs, errors };
  healthMemo = { at: now, body };
  return body;
}

export async function statusRoutes(path, m, env, isOwner, h) {
  if (path !== '/admin/status') return null;
  if (!isOwner) return h.err(403, 'Bare eieren av siden');
  if (m === 'POST') { await measure(env); return h.json({ ok: true }); }
  if (m !== 'GET') return null;
  await flush(env.DB);
  const [days, api, jobs, traffic, perArea] = await Promise.all([
    env.DB.prepare('SELECT day, data, at FROM metrics_daily ORDER BY day DESC LIMIT 400').all(),
    env.DB.prepare(`SELECT area, SUM(n) AS n, SUM(errors) AS errors, SUM(slow) AS slow, SUM(ms) AS ms, MAX(max_ms) AS max, MAX(last_error) AS last FROM metrics_api
      WHERE day > ? GROUP BY area ORDER BY SUM(ms) DESC`).bind(dayOf(Date.now() - 7 * DAY)).all(),
    env.DB.prepare("SELECT key, value FROM app_kv WHERE key LIKE 'job:%'").all(),
    env.DB.prepare('SELECT day, SUM(n) AS n, SUM(errors) AS errors, SUM(slow) AS slow, SUM(ms) AS ms FROM metrics_api GROUP BY day ORDER BY day').all(),
    env.DB.prepare('SELECT day, area, n, errors, slow, last_error FROM metrics_api WHERE day > ?').bind(dayOf(Date.now() - SLO_DAYS * DAY)).all(),
  ]);
  const last = Object.fromEntries(jobs.results.map((x) => [x.key.slice(4), JSON.parse(x.value)]));
  return h.json({ dbMax: DB_MAX, slo: slo(perArea.results), errors: burning(perArea.results), traffic: traffic.results.map((x) => ({ day: x.day, n: x.n, errors: x.errors, slow: x.slow, avg: Math.round(x.ms / x.n) })), jobs: Object.keys(JOBS).map((id) => ({ id, state: jobState(id, last[id]), ...last[id] })), days: days.results.map((x) => ({ ...JSON.parse(x.data), day: x.day, at: x.at })).reverse(),
    api: api.results.map((x) => ({ area: x.area, n: x.n, errors: x.errors, slow: x.slow, avg: Math.round(x.ms / x.n), max: x.max, lastError: x.last })) });
}

// Sammendraget til den felles statussiden (kontrakten hofstadnet-status/1, beskrevet i wx: docs/status.md og
// schema/status/v1.json). Hvert femte minutt over service binding STATUS (RPC report), bare når bindingen finnes.
// Bare tilstander og tall om systemet: aldri brukere, piloter, turer, adresser eller feiltekst.
export const STATUS_SCHEMA = 'hofstadnet-status/1';
const share = (v) => (v == null ? null : Math.round(Math.max(0, Math.min(1, v)) * 1e4) / 1e4);
/** Sammendraget nå. Sendingen selv (job:report) er ikke med i JOBS, så den gjør aldri Flylogg usunn. */
export async function snapshot(env, now = Date.now()) {
  const db = env.DB;
  await flush(db).catch(() => {});
  const [jobRows, api, day] = await Promise.all([
    db.prepare("SELECT key, value FROM app_kv WHERE key LIKE 'job:%'").all(),
    db.prepare('SELECT day, area, n, errors, slow, ms, max_ms, last_error FROM metrics_api WHERE day > ?').bind(dayOf(now - Math.max(SLO_DAYS, 30) * DAY)).all(),
    db.prepare('SELECT data FROM metrics_daily ORDER BY day DESC LIMIT 1').first(),
  ]);
  const last = Object.fromEntries(jobRows.results.map((x) => [x.key.slice(4), JSON.parse(x.value)]));
  // move er ferdig for lenge siden og meldes bare når den feiler (se JOBS)
  const jobs = Object.fromEntries(Object.keys(JOBS).filter((id) => id !== 'move' || last.move?.error).map((id) => [id, jobState(id, last[id], now)]));
  const rows = api.results, recent = rows.filter((d) => d.day >= dayOf(now - DAY)), sum = (x) => recent.reduce((t, d) => t + (d[x] || 0), 0);
  const requests = sum('n'), hot = burning(rows, now), errors = { api: Object.values(hot).every((x) => x === 'ok') ? 'ok' : 'burning' };
  const site = slo(rows, now).filter((x) => x.kind === 'site');
  const failing = Object.values(jobs).filter((x) => x === 'failed' || x === 'late').length, bad = errors.api !== 'ok';
  const b = last.backup, bs = jobState('backup', b, now), d = day ? JSON.parse(day.data) : null;
  return {
    schema: STATUS_SCHEMA, service: 'flights', version: null, at: new Date(now).toISOString(),
    ok: !failing && !bad, state: failing > 1 || (failing && bad) ? 'down' : failing || bad ? 'degraded' : 'ok',
    jobs, sources: null,
    api_24h: { requests, errors: sum('errors'), slow: sum('slow'), avg_ms: requests ? Math.round(sum('ms') / requests) : null },
    slo_28d: { availability: share(site.find((x) => x.id === 'availability')?.value), latency: share(site.find((x) => x.id === 'latency')?.value), freshness: null },
    errors,
    backup: b?.ok ? { state: bs === 'ok' ? 'ok' : 'late', age_h: Math.max(0, Math.round((now - b.ok) / 36e5)) } : null,
    size: d ? { db_bytes: Number.isInteger(d.dbBytes) ? d.dbBytes : null, rows: Number.isInteger(d.flights) && Number.isInteger(d.extFlights) ? d.flights + d.extFlights : null } : null,
    detail: await detail(env, rows, last, now),
  };
}
// ---- Detaljene til Avansert på statussiden (detail i hofstadnet-status/1) ----
const DETAIL_DAYS = 30;
const isoMs = (t) => (Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : null);
const ms0 = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
const int0 = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
/** Feiltekst fra en jobb uten adresser, kort nok for kontrakten. */
export function cleanError(e) {
  return String(e || 'feil').replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[adresse]')
    .replace(/\b[\w.-]+\.(?:no|com|net|org|se|fi|invalid|io|dev|app)\b\S*/gi, '[adresse]').slice(0, 120);
}
const ACTION = /^[a-z][a-z0-9._/-]{0,40}$/;

/**
 * Grafdata, jobbene og den samlede loggen: kall per dag og del, størrelse per dag, jobbene med siste kjøring, og
 * revisjonsloggen siste 30 dager (bare handlingen og om det var eieren, aldri hvem eller hva den gjaldt).
 */
export async function detail(env, rows, last, now = Date.now()) {
  const db = env.DB, from = dayOf(now - DETAIL_DAYS * DAY), week = dayOf(now - 7 * DAY);
  const [days, audits] = await Promise.all([
    db.prepare('SELECT day, data FROM metrics_daily WHERE day >= ? ORDER BY day').bind(from).all().then((r) => r.results).catch(() => []),
    db.prepare('SELECT at, user_id, action FROM audit WHERE at >= ? ORDER BY at DESC LIMIT 60').bind(now - DETAIL_DAYS * DAY).all().then((r) => r.results).catch(() => []),
  ]);
  const byDay = new Map(), byArea = new Map();
  for (const d of rows) {
    const x = byDay.get(d.day) || { requests: 0, errors: 0, slow: 0, ms: 0 };
    x.requests += d.n; x.errors += d.errors; x.slow += d.slow; x.ms += d.ms || 0;
    byDay.set(d.day, x);
    if (d.day <= week) continue;
    const a = byArea.get(d.area) || { requests: 0, errors: 0, slow: 0, ms: 0, max: 0, last: 0 };
    a.requests += d.n; a.errors += d.errors; a.slow += d.slow; a.ms += d.ms || 0; a.max = Math.max(a.max, d.max_ms || 0); a.last = Math.max(a.last, d.last_error || 0);
    byArea.set(d.area, a);
  }
  const areas = [...byArea].filter(([area]) => /^[a-z0-9][a-z0-9/_-]{0,40}$/.test(area)).sort((a, b) => b[1].requests - a[1].requests).slice(0, 40);
  const events = [
    ...audits.filter((a) => ACTION.test(a.action)).map((a) => ({ at: isoMs(a.at), kind: 'audit', action: a.action, by: a.user_id === env.OWNER_ID ? 'owner' : 'user' })),
    ...Object.entries(last).filter(([, j]) => j?.error && j.at >= now - DETAIL_DAYS * DAY).map(([id, j]) => ({ at: isoMs(j.at), kind: 'error', action: `job.${id}`, by: 'system' })),
    ...areas.filter(([, a]) => a.last).map(([area, a]) => ({ at: isoMs(a.last), kind: 'error', action: `api.${area}`.slice(0, 41), by: 'system' })),
  ].filter((e) => e.at && ACTION.test(e.action)).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 100);
  return {
    api_days: [...byDay].filter(([day]) => day >= from).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-31)
      .map(([day, x]) => ({ day, requests: x.requests, errors: x.errors, slow: x.slow, avg_ms: x.requests ? Math.round(x.ms / x.requests) : null })),
    areas_7d: areas.map(([area, a]) => ({ area, requests: a.requests, errors: a.errors, slow: a.slow, avg_ms: a.requests ? Math.round(a.ms / a.requests) : null, max_ms: ms0(a.max), last_error_at: isoMs(a.last) })),
    size_days: days.slice(-31).map((x) => { const d = JSON.parse(x.data); return { day: x.day, db_bytes: int0(d.dbBytes), rows: Number.isInteger(d.flights) && Number.isInteger(d.extFlights) ? d.flights + d.extFlights : null }; }),
    jobs: Object.keys(JOBS).filter((id) => id !== 'move' || last.move?.error).map((id) => {
      const j = last[id];
      return { id, state: jobState(id, j, now), last_at: isoMs(j?.at), ok_at: isoMs(j?.ok), ms: ms0(j?.ms), every_h: JOBS[id] <= 26 ? JOBS[id] : null, error: j?.error ? cleanError(j.error) : null,
        ...(FETCH_JOBS[id] ? { fetch: true, label: FETCH_JOBS[id] } : {}) };
    }),
    events,
    // Bruken av språkmodellen i «Spør om turene», så Status kan vise KI-kostnaden (ingen spørsmål, bare tall)
    ai: [...await aiUsage(db, now).catch(() => []), ...await flTextAiUsage(db, now).catch(() => [])],
    ...(backfill(days).length ? { backfill: backfill(days) } : {}),
  };
}

/**
 * Det som gjenstår å hente, for prognosen på Status (detail.backfill): klubbsporene som kilden har, men som ikke er
 * lagret ennå (R2). per_day er det som faktisk ble lagret mellom de to siste målingene, også når det er 0, og
 * bytes_per_unit snittet per fil i sporlageret.
 */
export function backfill(days) {
  const m = days.map((x) => { try { return { day: x.day, ...JSON.parse(x.data) }; } catch { return null; } })
    .filter((d) => d && Number.isInteger(d.extTracks) && Number.isInteger(d.extMissing)).sort((a, b) => (a.day < b.day ? -1 : 1));
  const now = m.at(-1), prev = m.at(-2);
  if (!now) return [];
  const gap = prev ? (Date.parse(now.day) - Date.parse(prev.day)) / DAY : 0;
  const perDay = prev && gap > 0 ? Math.max(0, Math.round((now.extTracks - prev.extTracks) / gap)) : null;
  const bytes = Number.isInteger(now.files) && now.files > 0 && Number.isInteger(now.fileBytes) ? Math.round(now.fileBytes / now.files) : null;
  const out = [{ id: 'klubbspor', label: 'Klubbspor', done: now.extTracks, total: now.extTracks + now.extMissing, per_day: perDay, rows_per_unit: 0, bytes_per_unit: bytes, store: 'r2' }];
  // Sporanalysen (jobben trackstats): sporene med nyeste versjon av alle lagrede spor. Farten regnes bare mellom to
  // målinger med samme versjon, fordi en ny versjon starter telleren på nytt.
  if (Number.isInteger(now.extAnalyzed) && now.extTracks > 0) {
    const same = prev && gap > 0 && Number.isInteger(prev.extAnalyzed) && prev.extAnalyzedV === now.extAnalyzedV;
    out.push({ id: 'sporanalyse', label: 'Sporanalyse', done: Math.min(now.extAnalyzed, now.extTracks), total: now.extTracks,
      per_day: same ? Math.max(0, Math.round((now.extAnalyzed - prev.extAnalyzed) / gap)) : null, rows_per_unit: null, bytes_per_unit: null, store: 'd1', job: 'trackstats' });
  }
  return out;
}
// Jobbene som henter data, med et kort navn til «Henter nå» på statussiden. Navnene sier hva som hentes, aldri fra hvem.
export const FETCH_JOBS = { trackstats: 'Sporanalyse', weather: 'Vær til turene', forecast: 'Værvarsel til turene', sitetext: 'Tekst om flystedene',
  startnames: 'Startsteder', competitions: 'Konkurranser', market: 'Nytt utstyr', places: 'Stedsnavn' };

/** Sender sammendraget. Uten binding sendes ingenting. Egen frist, så sendingen aldri holder på resten. */
export async function sendStatus(env, { now = Date.now(), timeoutMs = 10e3 } = {}) {
  if (!env.STATUS?.report) return 'ingen binding';
  const snap = await snapshot(env, now);
  let timer, r;
  try {
    r = await Promise.race([env.STATUS.report(snap), new Promise((_, no) => { timer = setTimeout(() => no(new Error('tidsavbrudd')), timeoutMs); })]);
  } finally { clearTimeout(timer); }
  // Bare { ok: true } betyr at Status har godtatt og lagret rapporten. Et avslag eller et tomt svar er en feil i jobben.
  if (r?.ok !== true) throw new Error(r?.ok === false ? `avvist: ${String(r.error || 'ukjent').slice(0, 80)}` : 'ingen kvittering');
  return snap.state;
}
