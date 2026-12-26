// Værvarsel for et sted og en dag, og hva som var varslet for dagene det ble fløyet (beslutning 0023).
// Varselet hentes av serveren fra varseltjenesten i oppsettet for kildene (server.forecast i src/sources.js:
// adressen, modellen ved bakken «surface» og modellen i høyden «upper») og lagres per rute på 0,1° (samme rutenett som
// src/weather.js), dag og ledetid (lead: hvor mange døgn før dagen varselet ble hentet, i lokal tid). Bare
// koordinatene til ruta og datoen sendes, aldri hvem som spør.
//
// To modeller i samme kall:
//   - surface (fin oppløsning nær bakken) for vind og kast ved bakken, temperatur, duggpunkt, skydekke og nedbør.
//     Der den mangler, brukes upper.
//   - upper for vind og temperatur i trykkflatene, grenselaget, CAPE, løftet indeks og frysegrensen.
// Termikktoppen regnes ut her som i en sounding: en luftpakke fra bakken stiger tørradiabatisk til den ikke lenger er
// varmere enn lufta rundt, men ikke over skybasen (anslått fra temperatur og duggpunkt, 125 m per grad).
//
// Prøven på Sollifjellet i desember 2026 viste at grenselaget i modellene ligger rundt 1 000 m over det som ble fløyet,
// så det vises, men brukes ikke som termikktopp.
import { cellOf } from './weather.js';
import { patient } from './ext.js';
import { loadSources, pick } from './sources.js';

export const HOURS = [6, 21]; // lokal tid (Europe/Oslo)
const H0 = HOURS[0], NH = HOURS[1] - HOURS[0] + 1;
export const DAYS_AHEAD = 6; // i dag og seks døgn fram
const FRESH = 3 * 3600e3; // et varsel brukes på nytt i tre timer
const TZ = 'Europe/Oslo';
// Modellene i VARS: S er modellen ved bakken, U modellen i høyden. Navnene hos tjenesten står i oppsettet.
const SURF = 'S', UPPER = 'U';
export const LEVELS = [1000, 925, 850, 800, 700, 600]; // hPa, for termikktoppen
// Navnet i svaret → kort navn i lagringen, modellen og antall desimaler
export const VARS = [
  ['wind_speed_10m', 'w', SURF, 1], ['wind_direction_10m', 'd', SURF, 0], ['wind_gusts_10m', 'g', SURF, 1],
  ['temperature_2m', 't', SURF, 1], ['dew_point_2m', 'td', SURF, 1], ['cloud_cover', 'cc', SURF, 0],
  ['cloud_cover_low', 'c', SURF, 0], ['precipitation', 'p', SURF, 1],
  ['wind_speed_850hPa', 'w850', UPPER, 1], ['wind_direction_850hPa', 'd850', UPPER, 0],
  ['wind_speed_700hPa', 'w700', UPPER, 1], ['wind_direction_700hPa', 'd700', UPPER, 0],
  ['boundary_layer_height', 'blh', UPPER, 0], ['cape', 'cape', UPPER, 0], ['lifted_index', 'li', UPPER, 1],
  ['freezing_level_height', 'fz', UPPER, 0],
];
const PROFILE = LEVELS.flatMap((l) => [`temperature_${l}hPa`, `geopotential_height_${l}hPa`]);

export function fcSchema(db) {
  return db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS wx_fc (cell TEXT NOT NULL, date TEXT NOT NULL, lead INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER,
      PRIMARY KEY (cell, date, lead)) WITHOUT ROWID`),
  ]);
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Datoen i lokal tid for et tidspunkt. */
export function localDate(now = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}
export function localHour(now = Date.now()) {
  return +new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(new Date(now));
}
const dayNo = (d) => Date.parse(d + 'T00:00:00Z') / 864e5;
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/** Døgn fra i dag (lokal tid) til datoen, eller null for en ugyldig dato. */
export function leadOf(date, now = Date.now()) {
  if (!DAY.test(String(date || '')) || !Number.isFinite(Date.parse(date + 'T00:00:00Z'))) return null;
  return dayNo(date) - dayNo(localDate(now));
}

/**
 * Termikktoppen (moh) fra en sounding: pakken starter med temperaturen t ved bakken z0 og kjøles 9,8 grader per km.
 * prof: [[høyde, temperatur], …] for trykkflatene. Toppen er der pakken ikke lenger er varmere enn lufta, men aldri
 * over skybasen. Gir { top, base, cu } (cu: toppen er skybasen, altså cumulus), eller null.
 */
export function thermalTop(z0, t, td, prof) {
  if (![z0, t].every(Number.isFinite)) return null;
  const base = Number.isFinite(td) ? z0 + Math.max(0, t - td) * 125 : null;
  const pts = [[z0, t], ...prof.filter(([z, te]) => Number.isFinite(z) && Number.isFinite(te) && z > z0).sort((a, b) => a[0] - b[0])];
  let dry = null;
  for (let i = 1; i < pts.length && dry == null; i++) {
    const [za, ta] = pts[i - 1], [zb, tb] = pts[i];
    const ea = t - 9.8 * (za - z0) / 1000 - ta, eb = t - 9.8 * (zb - z0) / 1000 - tb; // pakken minus lufta
    if (eb <= 0) dry = ea <= 0 ? za : za + (zb - za) * ea / (ea - eb);
  }
  if (dry == null) dry = pts.length > 1 ? pts[pts.length - 1][0] : z0; // varmere hele veien opp til 600 hPa
  const cu = base != null && base < dry;
  const r50 = (x) => Math.round(x / 50) * 50;
  return { top: r50(cu ? base : dry), base: base == null ? null : r50(base), cu };
}

/** Dagene i et svar: dato → { e, h0, w: [...], …, top: [...], base: [...], cu: [...] } for timene HOURS. */
export function parseForecast(j, models = {}) {
  const out = new Map(), h = j && j.hourly;
  if (!h || !Array.isArray(h.time)) return out;
  const id = { [SURF]: models.surface, [UPPER]: models.upper };
  const v = (name, model, i) => { const x = (h[`${name}_${id[model]}`] ?? h[name])?.[i]; return Number.isFinite(x) ? x : null; };
  const e = Number.isFinite(j.elevation) ? Math.round(j.elevation) : null;
  h.time.forEach((tm, i) => {
    const date = String(tm).slice(0, 10), k = +String(tm).slice(11, 13) - H0;
    if (!DAY.test(date) || k < 0 || k >= NH) return;
    let day = out.get(date);
    if (!day) {
      day = { e, h0: H0, m: [id[SURF], id[UPPER]] };
      for (const [, s] of VARS) day[s] = new Array(NH).fill(null);
      for (const s of ['top', 'base', 'cu']) day[s] = new Array(NH).fill(null);
      out.set(date, day);
    }
    for (const [name, s, model, dec] of VARS) {
      let x = v(name, model, i);
      if (x == null && model === SURF) x = v(name, UPPER, i); // utenfor området til modellen ved bakken
      day[s][k] = x == null ? null : +x.toFixed(dec);
    }
    const prof = LEVELS.map((l) => [v(`geopotential_height_${l}hPa`, UPPER, i), v(`temperature_${l}hPa`, UPPER, i)]);
    const tt = thermalTop(e, day.t[k], day.td[k], prof);
    if (tt) { day.top[k] = tt.top; day.base[k] = tt.base; day.cu[k] = tt.cu ? 1 : 0; }
  });
  for (const [date, day] of out) if (!day.w.some((x) => x != null)) out.delete(date);
  return out;
}

/** Tallene for én time (lokal tid) av en dag. */
export function fcAt(day, hour) {
  if (!day) return null;
  const k = Math.min(NH - 1, Math.max(0, Math.round(hour) - (day.h0 ?? H0)));
  const o = { hour: (day.h0 ?? H0) + k };
  for (const s of [...VARS.map((x) => x[1]), 'top', 'base', 'cu']) o[s] = day[s]?.[k] ?? null;
  return o;
}
/** Alle timene som en liste med lesbare navn (vind i m/s, retning den blåser fra, høyder i moh, nedbør i mm per time). */
export function fcHours(day) {
  if (!day) return [];
  return day.w.map((_, k) => ({ hour: (day.h0 ?? H0) + k, wind10: day.w[k], dir10: day.d[k], gust: day.g[k], wind850: day.w850[k], dir850: day.d850[k],
    wind700: day.w700[k], dir700: day.d700[k], temp: day.t[k], dew: day.td[k], base: day.base?.[k] ?? null, top: day.top?.[k] ?? null, cu: day.cu?.[k] === 1,
    blh: day.blh[k], cape: day.cape[k], li: day.li[k], freezing: day.fz[k], precip: day.p[k], lowCloud: day.c[k], cloud: day.cc[k] }));
}
/** Sammendrag for dagen kl. 11–17: høyeste termikktopp, sterkeste vind og kast, og om det er cumulus. */
export function fcSummary(day) {
  if (!day) return null;
  const ks = Array.from({ length: 7 }, (_, i) => 11 + i - (day.h0 ?? H0)).filter((k) => k >= 0 && k < NH);
  const max = (s) => { const l = ks.map((k) => day[s]?.[k]).filter(Number.isFinite); return l.length ? Math.max(...l) : null; };
  return { top: max('top'), blh: max('blh'), w: max('w'), g: max('g'), w850: max('w850'), cape: max('cape'), cu: ks.some((k) => day.cu?.[k] === 1) };
}

/** Oppsettet for varseltjenesten ({ url, surface, upper }), eller null når det mangler. */
export async function forecastSource(env) {
  const c = pick(await loadSources(env), 'server.forecast');
  return c && c.url && c.surface && c.upper ? c : null;
}

export async function fetchForecast(cell, from, to, fetcher = fetch, src = null) {
  if (!src) throw Object.assign(new Error('Værvarselet er ikke satt opp'), { stop: true });
  const [lat, lon] = cell.split(',');
  const q = new URLSearchParams({ latitude: lat, longitude: lon, start_date: from, end_date: to,
    hourly: [...new Set([...VARS.map((x) => x[0]), ...PROFILE])].join(','), models: `${src.surface},${src.upper}`, wind_speed_unit: 'ms', timezone: TZ });
  const res = await fetcher(`${src.url}?${q}`, { signal: AbortSignal.timeout(20000), headers: { Accept: 'application/json' } });
  if (res.status === 429) throw Object.assign(new Error('Værvarselet: for mange kall'), { stop: true });
  if (!res.ok) throw new Error('Værvarselet svarte ' + res.status);
  return parseForecast(await res.json(), src);
}

const save = (db, cell, days, now) => {
  const st = [];
  for (const [date, day] of days) {
    const lead = leadOf(date, now);
    if (lead == null || lead < 0) continue;
    st.push(db.prepare('INSERT INTO wx_fc (cell, date, lead, data, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(cell, date, lead) DO UPDATE SET data = ?4, at = ?5')
      .bind(cell, date, lead, JSON.stringify(day), now));
  }
  return st.length ? patient(() => db.batch(st)) : null;
};

/**
 * Varselet for et punkt og en dag fra i dag til DAYS_AHEAD fram. Bruker det lagrede hvis det er ferskt, ellers hentes
 * hele perioden fra i dag til datoen i ett kall og lagres. Gir { cell, date, lead, at, day } eller null.
 * For eldre datoer gis det som var lagret, med kortest ledetid først (ingenting hentes).
 */
export async function forecastFor(env, lat, lon, date, { now = Date.now(), fetcher = fetch, fetch: mayFetch = true } = {}) {
  const cell = cellOf(lat, lon), lead = leadOf(date, now);
  if (!cell || lead == null || lead > DAYS_AHEAD) return null;
  const db = env.DB;
  if (lead < 0) return saved(db, cell, date);
  const row = await db.prepare('SELECT data, at FROM wx_fc WHERE cell = ? AND date = ? AND lead = ?').bind(cell, date, lead).first();
  if (row && now - row.at < FRESH) return { cell, date, lead, at: row.at, day: JSON.parse(row.data) };
  if (!mayFetch) return row ? { cell, date, lead, at: row.at, day: JSON.parse(row.data) } : null;
  const days = await fetchForecast(cell, localDate(now), date, fetcher, await forecastSource(env));
  await save(db, cell, days, now);
  const day = days.get(date);
  return day ? { cell, date, lead, at: now, day } : null;
}
/** Det som var varslet for en dag som har vært: alle ledetidene, med dagen før først (det man så kvelden før). */
export async function saved(db, cell, date) {
  const { results } = await db.prepare('SELECT lead, data, at FROM wx_fc WHERE cell = ? AND date = ? ORDER BY (lead = 1) DESC, lead').bind(cell, date).all();
  if (!results.length) return null;
  const r = results[0];
  return { cell, date, lead: r.lead, at: r.at, day: JSON.parse(r.data), past: true, leads: results.map((x) => x.lead) };
}

// ---------- Den faste jobben ----------
// Hver kveld kl. 20 (lokal tid) lagres varselet for i morgen for rutene der det flys mest, så det som var varslet kan
// sammenlignes med turene etterpå. Rutene er de med flest dager med modellvær de siste tre årene, fra værtjenesten
// (busyCells), eller fra wx_days her når værtjenesten ikke svarer eller ikke har den ennå. Feiler en kjøring, prøves
// den igjen hver time til midnatt, så én feil ikke gjør at dagen mangler.
export const CELLS = 25;
export async function forecastJob(env, { now = Date.now(), fetcher = fetch, cells = CELLS, hour = 20 } = {}) {
  const db = env.DB, today = localDate(now);
  if (localHour(now) < hour) return 'venter til kl. ' + hour;
  const done = await db.prepare("SELECT value FROM app_kv WHERE key = 'fc:day'").first();
  if (done?.value === today) return 'allerede hentet i dag';
  let results = [];
  if (env.WX) try { results = (await env.WX.busyCells(addDays(today, -3 * 365), cells)) || []; } catch { /* reserve under */ }
  if (!results.length) ({ results } = await patient(() => db.prepare(`SELECT cell, COUNT(*) AS n FROM wx_days WHERE date >= ?1 GROUP BY cell ORDER BY n DESC, cell LIMIT ?2`)
    .bind(addDays(today, -3 * 365), cells).all()));
  const tomorrow = addDays(today, 1), src = await forecastSource(env);
  if (!src) return 'varseltjenesten er ikke satt opp';
  let ok = 0, failed = 0;
  for (let i = 0; i < results.length; i += 4) {
    const part = results.slice(i, i + 4);
    const got = await Promise.allSettled(part.map((r) => fetchForecast(r.cell, today, tomorrow, fetcher, src)));
    if (got.some((x) => x.status === 'rejected' && x.reason?.stop)) { failed += results.length - i; break; }
    for (let k = 0; k < part.length; k++) {
      if (got[k].status === 'fulfilled' && got[k].value.size) { await save(db, part[k].cell, got[k].value, now); ok++; } else failed++;
    }
  }
  await db.prepare("INSERT INTO app_kv (key, value) VALUES ('fc:day', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(today).run();
  return `varsel for ${tomorrow} lagret for ${ok} ruter${failed ? `, ${failed} feilet` : ''}`;
}

// ---------- API ----------
// Så mange nye varsler (kall til varseltjenesten) kan én bruker utløse per døgn (UTC). Et varsel brukes på nytt i tre timer.
export const MAX_NEW = 100;
async function countNew(db, uid, now) {
  const r = await db.prepare(`INSERT INTO app_kv (key, value) VALUES ('fc:new', json_object('d', ?1, 'u', json_object(?2, 1)))
    ON CONFLICT(key) DO UPDATE SET value = CASE WHEN json_extract(value, '$.d') = ?1
      THEN json_set(value, '$.u."' || ?2 || '"', COALESCE(json_extract(value, '$.u."' || ?2 || '"'), 0) + 1) ELSE excluded.value END
    RETURNING json_extract(value, '$.u."' || ?2 || '"') AS n`).bind(new Date(now).toISOString().slice(0, 10), uid).first();
  return r.n;
}
/**
 * GET /api/forecast?lat=&lon=&date=[&hour=]: varselet for ruta og dagen, for innloggede. Fram i tid hentes det ved
 * behov. For en dag som har vært, gis det som var lagret (past: true), eller day: null.
 */
export async function forecastRoute(env, url, h, me, { now = Date.now(), fetcher = fetch } = {}) {
  const q = url.searchParams, lat = q.get('lat'), lon = q.get('lon'), date = q.get('date') || localDate(now);
  const cell = cellOf(lat, lon), lead = leadOf(date, now);
  if (!cell || lead == null) return h.err(400, 'Mangler posisjon eller dato');
  if (lead > DAYS_AHEAD) return h.json({ cell, date, lead, day: null, later: true });
  const hour = Math.min(23, Math.max(0, Math.floor(+q.get('hour')) || 13));
  const out = (r) => h.json(r ? { ...r, hour: fcAt(r.day, hour), sum: fcSummary(r.day), hours: fcHours(r.day) } : { cell, date, lead, day: null, hours: [] });
  let r = await forecastFor(env, lat, lon, date, { now, fetcher, fetch: false });
  if (lead < 0 || (r && now - r.at < FRESH)) return out(r);
  if ((await countNew(env.DB, me.id, now)) > MAX_NEW) return r ? out(r) : h.json({ cell, date, lead, day: null, limited: true });
  try { r = await forecastFor(env, lat, lon, date, { now, fetcher }); } catch (e) {
    if (r) return out(r);
    return h.err(502, e.message);
  }
  return out(r);
}
