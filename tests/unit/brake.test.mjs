import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { BRAKE_MS, braked, noteOverload, pace, recentOverload, resetBrake } from '../../src/brake.js';
import { braking } from '../../src/worker.js';

function kvDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  const stmt = (sql, a = []) => ({ bind: (...b) => stmt(sql, b), first: async () => db.prepare(sql).get(...a) ?? null,
    run: async () => { db.prepare(sql).run(...a); return { success: true }; } });
  return { prepare: (sql) => stmt(sql), raw: db };
}
beforeEach(() => resetBrake());

test('bremsen er av til databasen har vært overbelastet, og går av igjen etter BRAKE_MS', async () => {
  const db = kvDb(), t = 1_800_000_000_000;
  assert.equal(await braked(db, t), null);
  await noteOverload(db, t);
  assert.match(await braked(db, t + 60e3), /^venter: klubbdatabasen var overbelastet for 1 min siden/);
  assert.equal(await braked(db, t + BRAKE_MS + 1), null);
});

test('bremsen fra en annen kjøring leses fra app_kv, og et eldre tidspunkt overskriver aldri et nyere', async () => {
  const db = kvDb(), t = 1_800_000_000_000;
  await noteOverload(db, t);
  resetBrake(); // en ny Worker med tomt minne
  assert.ok(await braked(db, t + 1000));
  await noteOverload(db, t - 120e3);
  assert.equal(db.raw.prepare(`SELECT value FROM app_kv WHERE key = 'ext:brake'`).get().value, String(t));
});

test('app_kv skrives høyst én gang i minuttet, og en feil i hoveddatabasen stopper ingenting', async () => {
  const db = kvDb(); let writes = 0;
  const counted = { prepare: (sql) => { if (/^INSERT/.test(sql)) writes++; return db.prepare(sql); } };
  const t = 1_800_000_000_000;
  for (let i = 0; i < 10; i++) await noteOverload(counted, t + i * 1000);
  assert.equal(writes, 1);
  await noteOverload(counted, t + 61e3);
  assert.equal(writes, 2);
  resetBrake();
  const broken = { prepare: () => { throw new Error('nede'); } };
  await noteOverload(broken, t);
  assert.equal(await braked(broken, t + BRAKE_MS + 1), null);
});

test('pausen er tre ganger bolken, minst 200 ms og høyst max, og lengst etter en overbelastning', async () => {
  assert.equal(pace(10), 200);
  assert.equal(pace(500), 1500);
  assert.equal(pace(9000), 10e3);
  await noteOverload(null);
  assert.ok(recentOverload());
  assert.equal(pace(10), 10e3);
});

test('en tung jobb står over mens bremsen er på, og setter den selv når databasen er overbelastet', async () => {
  const env = { DB: kvDb() };
  let runs = 0;
  const job = braking(env, async () => { runs++; throw new Error('D1_ERROR: Database is overloaded'); });
  await assert.rejects(job(), /overloaded/);
  assert.equal(runs, 1);
  assert.match(await job(), /^venter:/);
  assert.equal(runs, 1);
  // Andre feil setter ikke bremsen
  resetBrake(); env.DB.raw.exec('DELETE FROM app_kv');
  const other = braking(env, async () => { throw new Error('noe annet'); });
  await assert.rejects(other(), /noe annet/);
  assert.equal(await braked(env.DB), null);
});
