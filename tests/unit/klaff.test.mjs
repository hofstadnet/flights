// Sammendraget per startsted og dag til værtjenesten (src/klaff.js): bare tall, ingen navn eller id, én gang i
// døgnet, og jobben venter uten å feile når værtjenesten ikke har metoden ennå. Oppdiktede piloter, steder og turer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { extSchema } from '../../src/ext.js';
import { flSchema } from '../../src/flsites.js';
import { siteSummary, klaffJob } from '../../src/klaff.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: r.changes } }; } });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => ({ meta: { changes: db.prepare(x.sql).run(...x.a).changes } })), raw: db };
}

async function setup() {
  const ext = memD1(), main = memD1();
  await extSchema(ext); await flSchema(main); // fl_sites ligger i hoveddatabasen, som i drift
  main.raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  ext.raw.exec('CREATE TABLE IF NOT EXISTS ext_sync (owner TEXT PRIMARY KEY, club_id TEXT NOT NULL, country_id TEXT NOT NULL)');
  ext.raw.exec("INSERT INTO ext_sync (owner, club_id, country_id) VALUES ('eier', '1', '160')");
  main.raw.exec(`INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon, ele) VALUES ('fl:9001', '9001', '160', 'Testfjellet', 61.3, 10.4, 700)`);
  const add = (id, pilot, date, km, th) => {
    ext.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved) VALUES (?, 'eier', ?, ?, '12:00', ?, 1, 1)`)
      .run(id, pilot, date, JSON.stringify({ startId: '9001', cls: 'PG', durationSec: 3600, distanceKm: km }));
    if (th) ext.raw.prepare(`INSERT INTO ext_track_stats (owner, id, v, data, at) VALUES ('eier', ?, 1, ?, 0)`).run(id, JSON.stringify({ th }));
  };
  add('fl-1', 'fl-p1', '2025-06-01', 22.44, [[0, 0, 0, 900, 1650.4], [0, 0, 0, 900, 1820.2]]);
  add('fl-2', 'fl-p2', '2025-06-01', 5, null);
  add('fl-3', 'fl-p1', '2025-06-02', 3, [[0, 0, 0, 700, 800]]);
  add('fl-4', 'fl-p1', '2019-06-02', 3, null); // før FROM
  add('fl-5', 'fl-p1', '2025-07-00', 3, null); // dato uten dag
  return { ext, main };
}

test('sammendraget: tall per dag, høyeste termikktopp og ingen navn eller id', async () => {
  const { ext, main } = await setup();
  const s = await siteSummary(main, ext, '9001');
  assert.deepEqual(s, { id: '9001', name: 'Testfjellet', lat: 61.3, lon: 10.4, takeoff_m: 700, days: [
    { date: '2025-06-01', pilots: 2, km: 22.4, top_m: 1820 },
    { date: '2025-06-02', pilots: 1, km: 3, top_m: 800 },
  ] });
  assert.doesNotMatch(JSON.stringify(s), /fl-p|fl-\d|eier/);
  assert.equal(await siteSummary(main, ext, '404'), null);
});

test('jobben sender én gang i døgnet, og venter når værtjenesten mangler metoden', async () => {
  const { ext, main } = await setup();
  const sent = [];
  const env = { DB: main, WX: { importFlyDays: async (x) => { sent.push(x); return { sites: x.length, days: x[0].days.length }; } } };
  const now = Date.UTC(2026, 11, 26, 3);
  assert.equal(await klaffJob(env, ext, { now, sites: ['9001', '404'] }), '1 steder og 2 dager sendt');
  assert.equal(sent.length, 1);
  assert.match(await klaffJob(env, ext, { now: now + 3600e3, sites: ['9001'] }), /allerede/);
  assert.equal(sent.length, 1);
  const missing = { DB: main, WX: { importFlyDays: async () => { throw new Error('The RPC receiver does not implement the method "importFlyDays".'); } } };
  assert.equal(await klaffJob(missing, ext, { now: now + 864e5, sites: ['9001'] }), 'venter på værtjenesten');
  const down = { DB: main, WX: { importFlyDays: async () => { throw new Error('nede'); } } };
  await assert.rejects(klaffJob(down, ext, { now: now + 864e5, sites: ['9001'] }), /nede/);
  assert.equal(await klaffJob({ DB: main }, ext, { now }), 'værtjenesten mangler');
});

test('flydagene til «Kan det passe nå?»: antall piloter per flysted og dag siste 30 dager, én gang i døgnet', async () => {
  const { ext, main } = await setup();
  const { fitDays, fitDaysJob } = await import('../../src/klaff.js');
  main.raw.exec('CREATE TABLE site_texts (site TEXT PRIMARY KEY, url TEXT NOT NULL, data TEXT)');
  main.raw.prepare("INSERT INTO site_texts (site, url, data) VALUES ('testfjellet', 'https://example.invalid/a', ?), ('uten', 'https://example.invalid/b', '{}')").run(JSON.stringify({ startIds: ['9001'] }));
    const now = Date.UTC(2025, 5, 20);
  const list = await fitDays(main, ext, { now });
  assert.deepEqual(list, [{ takeoff: 'testfjellet', days: [{ date: '2025-06-01', pilots: 2 }, { date: '2025-06-02', pilots: 1 }] }]);
  assert.doesNotMatch(JSON.stringify(list), /fl-p|fl-\d|eier|Testfjellet/);
  assert.deepEqual(await fitDays(main, ext, { now: Date.UTC(2025, 8, 1) }), [{ takeoff: 'testfjellet', days: [] }], 'eldre enn 30 dager er ikke med');
  const sent = [];
  const env = { DB: main, WX: { importFitDays: async (x) => { sent.push(x); return { sites: x.length, days: 2 }; } } };
  assert.equal(await fitDaysJob(env, ext, { now }), '1 steder og 2 dager sendt');
  assert.match(await fitDaysJob(env, ext, { now: now + 3600e3 }), /allerede/);
  assert.equal(sent.length, 1);
  const missing = { DB: main, WX: { importFitDays: async () => { throw new Error('The RPC receiver does not implement the method "importFitDays".'); } } };
  assert.equal(await fitDaysJob(missing, ext, { now: now + 864e5 }), 'venter på værtjenesten');
});
