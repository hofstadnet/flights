// Analysen av klubbsporene på serveren (src/trackstats.js): samme analyse som i nettleseren, startstedene i PRIORITY
// først, så fra den nyeste datoen og bakover, og markøren gjør at den fortsetter der den slapp. Oppdiktede turer og spor
// i node:sqlite og en falsk R2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { extSchema } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';
import { trackStatsJob, analyzeKml, PRIORITY, V } from '../../src/trackstats.js';
import { track, kml } from '../e2e/fixtures.mjs';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: r.changes } }; } });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => ({ meta: { changes: db.prepare(x.sql).run(...x.a).changes } })), raw: db };
}
const KML = kml(track({ minutes: 30, seed: 5, legs: [{ climbTo: 1600, glideKm: 2, bearing: 90 }] }));

async function setup() {
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  db.raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, hidden) VALUES ('fl-1', 'eier', 'ext', '1', 'Testpilot', 0)`);
  const files = new Map();
  const add = (n, date, start = '7', text = KML) => {
    db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved) VALUES (?, 'eier', 'fl-1', ?, '12:00', ?, 1, 1)`)
      .run('fl-' + n, date, JSON.stringify({ startId: start, cls: 'PG', durationSec: 1800, starts: 1 }));
    if (text != null) files.set(`x/eier/${n}`, text);
  };
  const TRACKS = { get: async (k) => (files.has(k) ? { customMetadata: {}, text: async () => files.get(k) } : null) };
  const done = () => db.raw.prepare('SELECT id, v, data FROM ext_track_stats ORDER BY id').all();
  return { env: { DB: db, TRACKS }, db, add, done };
}

test('analysen på serveren gir det samme sammendraget som i nettleseren', () => {
  const s = analyzeKml('1', KML);
  assert.ok(s.maxAlt > 1400);
  assert.ok(s.nTh > 0);
  assert.equal(s.time, true);
  assert.deepEqual(analyzeKml('2', '<ikke xml'), { none: 1 });
  assert.deepEqual(analyzeKml('3', null), { none: 1 });
});

test('startstedene i PRIORITY tas først, så de nyeste, og markøren fortsetter der den slapp', async () => {
  const { env, db, add, done } = await setup();
  add(1, '2024-05-01'); add(2, '2025-06-01'); add(3, '2026-07-01'); add(4, '2020-01-01', PRIORITY[0]); add(5, '2021-01-01', null, null);
  let r = await trackStatsJob(env, db, { perRun: 1 });
  assert.match(r, /^1 spor analysert/);
  assert.deepEqual(done().map((x) => x.id), ['fl-4']);
  r = await trackStatsJob(env, db, { perRun: 2 });
  assert.deepEqual(done().map((x) => x.id), ['fl-2', 'fl-3', 'fl-4']);
  assert.equal(db.raw.prepare(`SELECT value FROM app_kv WHERE key = 'xs:cursor:eier'`).get().value, '2025-06-01');
  await trackStatsJob(env, db);
  const all = done();
  assert.deepEqual(all.map((x) => x.id), ['fl-1', 'fl-2', 'fl-3', 'fl-4', 'fl-5']);
  assert.ok(all.every((x) => x.v === V));
  assert.deepEqual(JSON.parse(all[4].data), { none: 1 }); // sporet mangler i R2
  const last = JSON.parse(db.raw.prepare(`SELECT value FROM app_kv WHERE key = 'xs:last'`).get().value);
  assert.equal(last.n, 2);
  assert.ok(last.bytes > 0);
  // Ferdig: ingenting før det har gått et døgn
  assert.equal(await trackStatsJob(env, db), 'ingen spor mangler analyse');
  add(6, '2026-08-01');
  assert.equal(await trackStatsJob(env, db), 'ingen spor mangler analyse');
  assert.match(await trackStatsJob(env, db, { clock: () => Date.now() + 2 * 864e5 }), /^1 spor analysert/);
});

test('jobben stopper når tida er brukt opp, og tar resten neste gang', async () => {
  const { env, db, add, done } = await setup();
  for (let i = 1; i <= 5; i++) add(i, `2026-06-0${i}`);
  let t = 0;
  const clock = () => (t += 1000);
  await trackStatsJob(env, db, { budget: 3500, clock });
  const n = done().length;
  assert.ok(n >= 1 && n < 5, `analyserte ${n}`);
  await trackStatsJob(env, db);
  assert.equal(done().length, 5);
});
