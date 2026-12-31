// Omregningen av egne turer på serveren (src/ownstats.js): samme tall som nettleseren regner ut ved import, bare turer med
// eldre analyse, markøren fortsetter der den slapp, en tur som er endret imens røres ikke, og når runden er ferdig, gjør
// jobben ingenting før versjonen endres eller det har gått et døgn. Oppdiktede turer og spor i node:sqlite og en falsk R2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ownStatsJob, ownStatsLeft, summarizeTrack, V } from '../../src/ownstats.js';
import { track, igc } from '../e2e/fixtures.mjs';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: r.changes } }; } });
  return { prepare: (sql) => stmt(sql), raw: db };
}
const IGC = igc(track({ minutes: 40, seed: 3, legs: [{ climbTo: 1700, glideKm: 3, bearing: 120 }] }));

function setup() {
  const db = memD1();
  db.raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  db.raw.exec('CREATE TABLE flights (id TEXT PRIMARY KEY, owner TEXT NOT NULL, date TEXT, visibility TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER)');
  const files = new Map();
  const add = (id, { v = V - 1, text = IGC, owner = 'u1', hasTrack = true, tv = null } = {}) => {
    const f = { id, date: '2025-07-15', visibility: 'privat', duration: 2400, ...(hasTrack ? { track: { file: id + '.igc', ...(tv ? { v: tv } : {}) } } : {}), stats: { v, maxAlt: 1 } };
    db.raw.prepare('INSERT INTO flights (id, owner, date, visibility, data, updated_at) VALUES (?, ?, ?, ?, ?, 100)').run(id, owner, f.date, f.visibility, JSON.stringify(f));
    if (text != null) files.set(tv ? `t/${id}/${tv}` : 't/' + id, { text, owner });
  };
  const TRACKS = { get: async (k) => (files.has(k) ? { customMetadata: { owner: files.get(k).owner, name: k.slice(2).split('/')[0] + '.igc' }, text: async () => files.get(k).text } : null) };
  const row = (id) => { const r = db.raw.prepare('SELECT data, updated_at FROM flights WHERE id = ?').get(id); return { ...JSON.parse(r.data), rev: r.updated_at }; };
  return { env: { DB: db, TRACKS }, db, add, row, files };
}

test('serveren regner ut de samme tallene som nettleseren', () => {
  const s = summarizeTrack('a.igc', IGC);
  assert.equal(s.v, V);
  assert.ok(s.maxAlt > 1500);
  assert.ok(s.thermals > 0);
  assert.throws(() => summarizeTrack('b.igc', 'ikke et spor'));
});

test('turer med eldre analyse regnes om, markøren fortsetter der den slapp, og runden blir ferdig', async () => {
  const { env, db, add, row } = setup();
  add('a'); add('b'); add('c', { v: V }); add('d', { hasTrack: false }); add('e', { text: null }); add('f', { owner: 'u1' });
  env.TRACKS.get = ((get) => async (k) => (k === 't/f' ? { customMetadata: { owner: 'u2' }, text: async () => IGC } : get(k)))(env.TRACKS.get);
  assert.equal(await ownStatsLeft(db), 4); // a, b, e, f
  let r = await ownStatsJob(env, { perRun: 1, clock: () => 1e6 });
  assert.match(r, /^1 turer regnet om/);
  assert.equal(row('a').stats.v, V);
  assert.ok(row('a').stats.maxAlt > 1500);
  assert.equal(row('a').rev, 1e6); // ny versjon, så nettleserne henter turen på nytt
  assert.equal(row('b').stats.v, V - 1);
  r = await ownStatsJob(env, { perRun: 10, clock: () => 2e6 });
  assert.match(r, /1 turer regnet om, runden er ferdig \(2 hoppet over\)/); // e mangler spor i R2, f er sporet til en annen
  assert.equal(row('b').stats.v, V);
  assert.equal(row('c').rev, 100); // var allerede regnet om
  assert.equal(row('d').rev, 100); // uten spor
  assert.equal(row('f').stats.v, V - 1);
  // Ferdig: gjør ingenting før det har gått et døgn
  add('g');
  assert.equal(await ownStatsJob(env, { clock: () => 3e6 }), 'ingen turer å regne om');
  assert.equal(row('g').stats.v, V - 1);
  await ownStatsJob(env, { clock: () => 2e6 + 864e5 + 1 });
  assert.equal(row('g').stats.v, V);
});

test('et spor i en versjon (track.v) leses fra versjonen, ikke fra det gamle stedet', async () => {
  const { env, add, row, files } = setup();
  add('v', { tv: 'ny1' });
  files.set('t/v', { text: 'ikke et spor', owner: 'u1' }); // et gammelt spor som turen ikke peker på lenger
  await ownStatsJob(env, { clock: () => 1e6 });
  assert.equal(row('v').stats.v, V);
  assert.ok(row('v').stats.maxAlt > 1500);
});

test('en tur som er endret imens, røres ikke', async () => {
  const { env, db, add, row } = setup();
  add('a');
  const get = env.TRACKS.get;
  env.TRACKS.get = async (k) => { db.raw.prepare('UPDATE flights SET updated_at = 555 WHERE id = ?').run('a'); return get(k); };
  const r = await ownStatsJob(env, { clock: () => 1e6 });
  assert.match(r, /runden er ferdig/);
  assert.equal(row('a').rev, 555);
  assert.equal(row('a').stats.v, V - 1);
});

test('stopper når tida er brukt opp, og tar resten neste gang', async () => {
  const { env, add, row } = setup();
  add('a'); add('b');
  let t = 0;
  const r = await ownStatsJob(env, { budget: 5, clock: () => (t += 3) });
  assert.doesNotMatch(r, /ferdig/);
  assert.equal(row('a').stats.v, V);
  assert.equal(row('b').stats.v, V - 1);
  await ownStatsJob(env, { clock: () => 1e7 });
  assert.equal(row('b').stats.v, V);
});

test('en tid på et langt spor med ett punkt i sekundet', () => {
  const long = igc(track({ minutes: 180, seed: 9, legs: [{ climbTo: 2200, glideKm: 8, bearing: 30 }, { climbTo: 2000, glideKm: 8, bearing: 200 }, { climbTo: 2100, glideKm: 6, bearing: 300 }] }));
  const t = performance.now();
  summarizeTrack('lang.igc', long);
  const ms = performance.now() - t;
  console.log(`# langt spor: ${long.split('\n').length} linjer, ${Math.round(ms)} ms`);
  assert.ok(ms < 5000);
});
