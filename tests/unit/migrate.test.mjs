import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { migrate, pending, EXT, MAIN } from '../../src/migrate.js';
import { extSchema } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';
import { generated } from '../../src/db.js';
import { backup } from '../../src/backup.js';
import { forgetExtDb } from '../../src/extdb.js';
import { partToSql, manifestSql, manifestKeys } from '../../scripts/restore.mjs';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => db.prepare(x.sql).run(...x.a)), raw: db };
}

test('migreringene kjøres én gang, i rekkefølge, og de tunge bare når de er bedt om', async () => {
  const db = memD1(), ran = [];
  const list = [
    { id: 'a', run: async () => { ran.push('a'); } },
    { id: 'b', heavy: true, run: async () => { ran.push('b'); } },
    { id: 'c', run: async () => { ran.push('c'); } },
  ];
  assert.equal(await pending(db, list), 3);
  assert.deepEqual(await migrate(db, list), { ran: ['a'], left: 2 }); // stopper ved det tunge, så c ikke kommer før b
  assert.deepEqual(await migrate(db, list, { heavy: true }), { ran: ['b', 'c'], left: 0 });
  assert.deepEqual(await migrate(db, list, { heavy: true }), { ran: [], left: 0 });
  assert.deepEqual(ran, ['a', 'b', 'c']);
  assert.equal(await pending(db, list), 0);
  // Et steg som feiler, noteres ikke, og prøves igjen neste gang
  const bad = [{ id: 'd', run: async () => { throw new Error('opptatt'); } }];
  await assert.rejects(migrate(db, bad), /opptatt/);
  assert.equal(await pending(db, bad), 1);
});

test('feltene i klubbturene er kolonner som følger data, og startstedet slås opp i indeksen', async () => {
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  await extSchema(db); // neste oppstart: kolonnene finnes fra før
  db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, data) VALUES ('fl-1', 'eier', 'fl-9', '2026-06-30', ?)`)
    .run(JSON.stringify({ startId: 1234, countryId: 160, takeoff: 'Testheia', cls: 'PG', durationSec: '3600', distanceKm: 12.5, starts: 2 }));
  const row = { ...db.raw.prepare(`SELECT start_id, country_id, takeoff, cls, sec, km, starts FROM ext_flights`).get() };
  assert.deepEqual(row, { start_id: '1234', country_id: '160', takeoff: 'Testheia', cls: 'PG', sec: 3600, km: 12.5, starts: 2 });
  // Endres data, følger kolonnene med
  db.raw.exec(`UPDATE ext_flights SET data = json_set(data, '$.startId', 99)`);
  assert.equal(db.raw.prepare('SELECT start_id FROM ext_flights').get().start_id, '99');
  assert.deepEqual([...await generated(db, 'ext_flights')].sort(), ['cls', 'country_id', 'km', 'quality', 'sec', 'start_id', 'starts', 'takeoff']);

  await migrate(db, EXT, { heavy: true });
  const plan = db.raw.prepare(`EXPLAIN QUERY PLAN SELECT id FROM ext_flights f WHERE f.owner = 'eier' AND f.start_id = '99' AND f.date = '2026-06-30'`).all().map((x) => x.detail).join(' ');
  assert.match(plan, /ext_flights_site/);
  const idx = db.raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'ext_flights'`).all().map((x) => x.name);
  assert.ok(!idx.includes('ext_flights_start'), 'den gamle indeksen på uttrykket er borte');
});

test('sikkerhetskopien tar ikke med kolonnene som regnes ut, og kan legges inn igjen', async () => {
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  db.raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, data) VALUES ('fl-1', 'eier', 'fl-9', '2026-06-30', ?)`).run(JSON.stringify({ startId: 7, durationSec: 60 }));
  const m = new Map();
  const bucket = {
    head: async (k) => (m.has(k) ? { customMetadata: m.get(k).meta || {} } : null),
    put: async (k, v, o = {}) => { m.set(k, { value: v instanceof ArrayBuffer ? Buffer.from(v) : v, meta: o.customMetadata }); },
    get: async (k) => (m.has(k) ? { text: async () => String(m.get(k).value), json: async () => JSON.parse(String(m.get(k).value)) } : null),
    list: async () => ({ objects: [], truncated: false }),
    delete: async (k) => { m.delete(k); },
  };
  const empty = { list: async () => ({ objects: [], truncated: false }) };
  forgetExtDb();
  const now = Date.UTC(2026, 0, 10, 3);
  for (let i = 0; i < 3; i++) await backup({ DB: db, BACKUP: bucket, TRACKS: empty }, { now: now + i * 6 * 36e5 });
  const manifest = [...m.keys()].find((k) => /^ext\/.*manifest\.json$/.test(k));
  assert.ok(manifest, 'kopien av klubbdataene er ferdig');
  const man = JSON.parse(String(m.get(manifest).value));
  const part = man.tables.ext_flights.parts[0].key;
  const line = JSON.parse(gunzipSync(m.get(part).value).toString('utf8').split('\n')[0]);
  assert.ok(!('start_id' in line) && !('sec' in line), 'bare kolonnene som lagres');
  const tom = new DatabaseSync(':memory:');
  tom.exec(manifestSql(man));
  for (const key of manifestKeys(man)) tom.exec(partToSql(key.split('/')[2], gunzipSync(m.get(key).value).toString('utf8')));
  assert.equal(tom.prepare('SELECT start_id FROM ext_flights').get().start_id, '7');
});

test('de gamle klubbtabellene i hoveddatabasen slettes bare når klubbdataene er flyttet', async () => {
  const tables = (db) => db.raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ext_%'`).all().map((x) => x.name);
  const step = MAIN.find((x) => x.id === '2026-12-25-slett-gamle-klubbtabeller');
  assert.ok(step.heavy, 'kjøres av den faste jobben, ikke i en forespørsel');
  // Lokalt og i testene ligger klubbdataene i hoveddatabasen: ingenting slettes
  const local = memD1();
  local.raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  await extSchema(local); await syncSchema(local);
  const before = tables(local);
  assert.ok(before.includes('ext_flights'));
  await step.run(local);
  assert.deepEqual(tables(local), before);
  // Etter flyttingen: tabellene i hoveddatabasen slettes, og andre tabeller står
  local.raw.prepare(`INSERT INTO app_kv (key, value) VALUES ('ext:db', '{"mode":"ext"}')`).run();
  await step.run(local);
  await MAIN.find((x) => x.id === '2026-12-26-slett-gamle-klubbmedlemskap').run(local); // tabellen som kom senere
  // ext_photos kom etter flyttingen og ligger bare tom i hoveddatabasen (src/extphotos.js)
  assert.deepEqual(tables(local).filter((t) => t !== 'ext_photos'), []);
  assert.ok(local.raw.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'app_kv'`).get());
  await step.run(local); // tåler å kjøres på nytt
});

test('tokener uten utløp får utløp, og uten tabellen skjer ingenting', async () => {
  const step = MAIN.find((x) => x.id === '2026-12-27-tokener-far-utlop');
  await step.run(memD1());
  const db = memD1();
  db.raw.exec('CREATE TABLE api_tokens (id TEXT PRIMARY KEY, expires_at INTEGER)');
  db.raw.exec("INSERT INTO api_tokens VALUES ('evig', NULL), ('kort', 123)");
  await step.run(db);
  assert.deepEqual(db.raw.prepare('SELECT id, expires_at FROM api_tokens ORDER BY id').all().map((r) => ({ ...r })),
    [{ id: 'evig', expires_at: Date.parse('2027-12-27T00:00:00Z') }, { id: 'kort', expires_at: 123 }]);
});

test('hvert steg som sletter eller gir nytt navn, sier om det bryter med eldre kode, og rollback følger nivået (F19)', async () => {
  const { MAIN, EXT, SCHEMA_LEVEL } = await import('../../src/migrate.js');
  const { canRollBack, tagFor } = await import('../../scripts/rollback-check.mjs');
  for (const s of [...MAIN, ...EXT]) {
    if (/\b(DROP|RENAME)\b/i.test(String(s.run))) assert.equal(typeof s.breaks, 'boolean', `${s.id} sletter noe og må si breaks: true eller false`);
  }
  assert.equal(SCHEMA_LEVEL, [...MAIN, ...EXT].filter((s) => s.breaks === true).length);
  assert.equal(tagFor(), `schema-${SCHEMA_LEVEL}`);
  const tagged = (n) => ({ annotations: { 'workers/tag': `schema-${n}` }, metadata: { created_on: '2026-12-29T10:00:00Z' } });
  assert.equal(canRollBack(tagged(SCHEMA_LEVEL)).ok, true);
  assert.equal(canRollBack(tagged(SCHEMA_LEVEL - 1)).ok, false, 'en versjon fra før et steg som bryter');
  assert.equal(canRollBack(tagged(1), { level: 2 }).ok, false, 'et nytt steg som bryter, stenger for eldre versjoner uten at noen dato flyttes');
  // Eldre versjoner uten tagg: datoen
  assert.equal(canRollBack({ metadata: { created_on: '2026-12-28T09:58:46.597Z' } }).ok, true);
  assert.equal(canRollBack({ metadata: { created_on: '2026-12-24T23:53:45.034Z' } }).ok, false);
  assert.equal(canRollBack({ metadata: {} }).ok, false);
  // Et nytt steg som bryter, gjør også eldre versjoner uten tagg ubrukelige (de kjenner nivå 0)
  assert.equal(canRollBack({ metadata: { created_on: '2026-12-28T09:58:46.597Z' } }, { level: 2 }).ok, false);
});
