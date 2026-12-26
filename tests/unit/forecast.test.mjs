// Værvarsel (src/forecast.js): termikktoppen fra soundingen, tolking av svaret, lagring per ledetid, API-et og jobben.
// Varseltjenesten er byttet ut med en falsk fetch og et oppdiktet oppsett, og D1 er node:sqlite i minnet. Steder og tall er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { thermalTop, parseForecast, fcAt, fcSummary, leadOf, localDate, fcSchema, forecastFor, forecastRoute, forecastJob, VARS, LEVELS, MAX_NEW } from '../../src/forecast.js';
import { wxSchema } from '../../src/weather.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => db.prepare(x.sql).run(...x.a)), raw: db };
}
async function setup() {
  const db = memD1();
  db.raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  await fcSchema(db); await wxSchema(db);
  return { DB: db, SOURCES: JSON.stringify({ server: { forecast: SRC } }) };
}
// Oppdiktet varseltjeneste med to modeller
const SRC = { url: 'https://varsel.example.invalid/v1/forecast', surface: 'm1', upper: 'm2' };
const ID = { S: SRC.surface, U: SRC.upper };
// 24.12.2026 kl. 12 lokal tid (11 UTC)
const NOW = Date.UTC(2026, 11, 24, 11);
const h = { json: (x) => x, err: (s, msg) => ({ status: s, msg }) };
const urlOf = (q) => new URL('https://x/api/forecast?' + new URLSearchParams(q));

// Et svar i samme form som med to modeller: hver variabel har modellen som endelse
const answer = (dates, { t = 14, td = 6 } = {}) => {
  const time = dates.flatMap((d) => Array.from({ length: 24 }, (_, hr) => `${d}T${String(hr).padStart(2, '0')}:00`));
  const hourly = { time }, all = (f) => time.map((x) => f(+x.slice(11, 13)));
  for (const [name, , model] of VARS) hourly[`${name}_${ID[model]}`] = all((hr) => hr + 0.04);
  hourly.temperature_2m_m1 = all(() => t);
  hourly.dew_point_2m_m1 = all(() => td);
  hourly.wind_speed_10m_m1 = all((hr) => (hr === 14 ? null : 3.04));
  hourly.wind_speed_10m_m2 = all(() => 5);
  // Lufta: 10 grader ved 500 m, 4 ved 1500 m, så -2 og -10 lenger opp
  const prof = { 1000: [100, 12], 925: [800, 8], 850: [1500, 4], 800: [2000, 1], 700: [3000, -5], 600: [4200, -12] };
  for (const l of LEVELS) { hourly[`geopotential_height_${l}hPa_m2`] = all(() => prof[l][0]); hourly[`temperature_${l}hPa_m2`] = all(() => prof[l][1]); }
  return { elevation: 300.4, hourly };
};

test('termikktoppen er der pakken ikke lenger er varmere enn lufta, men aldri over skybasen', () => {
  const prof = [[800, 8], [1500, 4], [2000, 1]];
  // 14 grader ved 300 m: pakken er 9,1 ved 800 m (lufta 8) og 2,2 ved 1500 m (lufta 4), så toppen ligger mellom
  const a = thermalTop(300, 14, 0, prof);
  assert.equal(a.cu, false);
  assert.ok(a.top > 800 && a.top < 1500, String(a.top));
  // Varm dag: pakken er varmere hele veien, men skybasen (300 + 125 * 6 = 1050) stopper den
  const b = thermalTop(300, 25, 19, prof);
  assert.deepEqual(b, { top: 1050, base: 1050, cu: true });
  // Uten duggpunkt: ingen skybase, og toppen er øverste flate pakken nådde
  assert.equal(thermalTop(300, 30, null, prof).top, 2000);
  assert.equal(thermalTop(null, 10, 5, prof), null);
});

test('svaret gir timene 6 til 21, bakken fra den første modellen med den andre der den mangler, og termikktopp per time', () => {
  const days = parseForecast(answer(['2026-12-25']), SRC);
  const d = days.get('2026-12-25');
  assert.equal(d.w.length, 16);
  assert.equal(d.e, 300);
  assert.equal(d.w[0], 3); // kl. 6
  assert.equal(d.w[14 - 6], 5); // den første modellen mangler kl. 14
  assert.equal(d.blh[13 - 6], 13);
  const x = fcAt(d, 13);
  assert.equal(x.hour, 13);
  assert.equal(x.base, 1300); // 300 + 125 * 8
  assert.ok(x.top > 300 && x.top < 1300);
  const s = fcSummary(d);
  assert.equal(s.blh, 17);
  assert.equal(s.w, 5);
  assert.equal(parseForecast({}, SRC).size, 0);
});

test('ledetiden regnes i lokal tid', () => {
  assert.equal(localDate(Date.UTC(2026, 11, 24, 23, 30)), '2026-12-25');
  assert.equal(leadOf('2026-12-24', NOW), 0);
  assert.equal(leadOf('2026-12-25', NOW), 1);
  assert.equal(leadOf('2026-12-20', NOW), -4);
  assert.equal(leadOf('2026-13-40', NOW), null);
});

test('varselet hentes én gang, lagres per ledetid og brukes på nytt i tre timer', async () => {
  const env = await setup();
  const urls = [];
  const fetcher = async (u) => { urls.push(u); return new Response(JSON.stringify(answer(['2026-12-24', '2026-12-25']))); };
  const r = await forecastFor(env, 68.8, 16.37, '2026-12-25', { now: NOW, fetcher });
  assert.equal(r.cell, '68.8,16.4');
  assert.equal(r.lead, 1);
  assert.ok(r.day.top.some((x) => x != null));
  assert.match(urls[0], /models=m1%2Cm2/);
  assert.match(urls[0], /start_date=2026-12-24&end_date=2026-12-25/);
  assert.doesNotMatch(urls[0], /user|pilot/);
  await forecastFor(env, 68.8, 16.37, '2026-12-24', { now: NOW + 3600e3, fetcher });
  assert.equal(urls.length, 1); // dagen i dag kom med i samme kall
  const rows = env.DB.raw.prepare('SELECT date, lead FROM wx_fc ORDER BY date').all();
  assert.deepEqual(rows.map((x) => [x.date, x.lead]), [['2026-12-24', 0], ['2026-12-25', 1]]);
  // Dagen etter er det som var varslet dagen før, det som gis for en dag som har vært
  const past = await forecastFor(env, 68.8, 16.37, '2026-12-25', { now: NOW + 2 * 864e5, fetcher });
  assert.equal(past.past, true);
  assert.equal(past.lead, 1);
  assert.equal(urls.length, 1);
  assert.equal(await forecastFor(env, 68.8, 16.37, '2027-01-10', { now: NOW, fetcher }), null); // for langt fram
});

test('API-et: feil gir 400, gamle dager uten varsel gir day: null, og hver bruker har en grense per døgn', async () => {
  const env = await setup();
  let n = 0;
  const fetcher = async () => { n++; return new Response(JSON.stringify(answer(['2026-12-24']))); };
  const me = { id: 'u1' };
  assert.equal((await forecastRoute(env, urlOf({ lat: 'x', lon: 1, date: '2026-12-24' }), h, me, { now: NOW, fetcher })).status, 400);
  const old = await forecastRoute(env, urlOf({ lat: 61.1, lon: 10.4, date: '2026-06-01' }), h, me, { now: NOW, fetcher });
  assert.equal(old.day, null);
  assert.equal(n, 0);
  const r = await forecastRoute(env, urlOf({ lat: 61.1, lon: 10.4, date: '2026-12-24', hour: 13 }), h, me, { now: NOW, fetcher });
  assert.equal(r.hour.hour, 13);
  assert.ok(r.sum.top > 0);
  assert.equal(r.hours.length, 16);
  assert.deepEqual(Object.keys(r.hours[7]).slice(0, 8), ['hour', 'wind10', 'dir10', 'gust', 'wind850', 'dir850', 'wind700', 'dir700']);
  assert.equal(r.hours[7].hour, 13);
  assert.equal(r.hours[7].base, 1300);
  env.DB.raw.prepare("INSERT INTO app_kv (key, value) VALUES ('fc:new', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify({ d: '2026-12-24', u: { u1: MAX_NEW } }));
  const lim = await forecastRoute(env, urlOf({ lat: 62.1, lon: 9.4, date: '2026-12-24' }), h, me, { now: NOW, fetcher });
  assert.equal(lim.limited, true);
  assert.equal(n, 1);
});

test('jobben lagrer varselet for i morgen kl. 20 for rutene med flest flydager, én gang per kveld', async () => {
  const env = await setup();
  const ins = env.DB.raw.prepare("INSERT INTO wx_days (cell, date, data) VALUES (?, ?, '{}')");
  for (let i = 0; i < 5; i++) ins.run('68.8,16.4', `2025-06-0${i + 1}`);
  ins.run('61.1,10.4', '2025-06-01');
  ins.run('59.9,10.7', '2010-06-01'); // for gammel
  const cells = [];
  const fetcher = async (u) => { cells.push(new URL(u).searchParams.get('latitude')); return new Response(JSON.stringify(answer(['2026-12-24', '2026-12-25']))); };
  const at20 = Date.UTC(2026, 11, 24, 19, 47);
  assert.match(await forecastJob(env, { now: NOW, fetcher }), /venter/);
  assert.match(await forecastJob(env, { now: at20, fetcher, cells: 2 }), /lagret for 2 ruter/);
  assert.deepEqual(cells, ['68.8', '61.1']);
  assert.match(await forecastJob(env, { now: at20 + 60e3, fetcher }), /allerede/);
  const r = await forecastFor(env, 68.8, 16.4, '2026-12-25', { now: at20 + 2 * 864e5, fetcher });
  assert.equal(r.past, true);
  assert.equal(r.lead, 1);
});

test('jobben bruker wx_days når værtjenesten mangler busyCells, og prøver igjen senere samme kveld', async () => {
  const env = await setup();
  env.DB.raw.prepare("INSERT INTO wx_days (cell, date, data) VALUES ('68.8,16.4', '2025-06-01', '{}')").run();
  env.WX = { busyCells: async () => { throw new Error('The RPC receiver does not implement the method "busyCells".'); } };
  const fetcher = async () => new Response(JSON.stringify(answer(['2026-12-24', '2026-12-25'])));
  const at21 = Date.UTC(2026, 11, 24, 20, 47);
  assert.match(await forecastJob(env, { now: at21, fetcher }), /lagret for 1 ruter/);
  assert.match(await forecastJob(env, { now: Date.UTC(2026, 11, 24, 22, 47), fetcher }), /allerede/);
});
