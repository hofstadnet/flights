// Turene per pilot og startsted (ext_pilot_sites) når summene regnes ut på nytt: tallene blir de samme som en full
// opptelling, og bare rader som er endret, skrives. Før ble alle radene slettet og lagt inn på nytt hver gang, også når
// bare analysen av ett spor var ny. Oppdiktede piloter, steder og turer i node:sqlite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { extSchema, refreshSums } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';
import { SEC_SQL } from '../../src/quality.js';

// D1 i minnet. Teller radene setningene mot ext_pilot_sites endrer.
function memD1() {
  const db = new DatabaseSync(':memory:');
  const box = { written: 0 };
  const exec = (x) => { const r = db.prepare(x.sql).run(...x.a); if (/ext_pilot_sites/.test(x.sql) && /^\s*(INSERT|DELETE|UPDATE)/i.test(x.sql)) box.written += Number(r.changes); return r; };
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => ({ meta: { changes: exec({ sql, a }).changes } }) });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => ({ meta: { changes: exec(x).changes } })), raw: db, box };
}

// Full opptelling, slik den gamle koden la radene inn
const FULL = `SELECT owner, pilot_id, start_id, MAX(country_id) AS country_id, MAX(takeoff) AS name, COUNT(*) AS n, SUM(COALESCE(starts, 1)) AS starts,
  SUM(COALESCE(${SEC_SQL}, 0)) AS sec, MAX(CASE WHEN date NOT LIKE '%-00%' THEN date END) AS last
  FROM ext_flights f WHERE copy_of IS NULL AND start_id IS NOT NULL GROUP BY owner, pilot_id, start_id ORDER BY owner, pilot_id, start_id`;
const ROWS = 'SELECT owner, pilot_id, start_id, country_id, name, n, starts, sec, last FROM ext_pilot_sites ORDER BY owner, pilot_id, start_id';

async function setup() {
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'ext', '1', 'Testpilot En'), ('fl-2', 'eier', 'ext', '2', 'Testpilot To')`);
  const add = (id, pilot, start, sec, date = '2026-06-01', starts = 1) => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved)
    VALUES (?, 'eier', ?, ?, '12:00', ?, 1, 1)`).run(id, pilot, date, JSON.stringify({ startId: start, countryId: '160', takeoff: 'Teststed ' + start, cls: 'PG', durationSec: sec, starts }));
  let n = 100;
  for (const pilot of ['fl-1', 'fl-2']) for (const start of ['7', '8', '9']) for (let d = 1; d <= 4; d++) add('fl-' + n++, pilot, start, d * 600, `2026-06-0${d}`, d % 2 + 1);
  const stale = () => db.raw.exec('UPDATE ext_pilots SET sums = NULL');
  const check = () => assert.deepEqual(db.raw.prepare(ROWS).all().map((r) => ({ ...r })), db.raw.prepare(FULL).all().map((r) => ({ ...r })));
  return { db, add, stale, check };
}

test('første utregning legger inn alle radene, og tallene er de samme som en full opptelling', async () => {
  const { db, check } = await setup();
  await refreshSums(db, 'eier');
  check();
  assert.equal(db.box.written, 6);
});

test('ingenting skrives når ingenting er endret, og bare de endrede radene ellers', async () => {
  const { db, add, stale, check } = await setup();
  await refreshSums(db, 'eier');
  // Summene regnes ut på nytt uten at turene er endret (f.eks. etter analysen av et spor som ikke endret flytiden)
  db.box.written = 0; stale();
  await refreshSums(db, 'eier');
  check();
  assert.equal(db.box.written, 0);

  // Ny tur på ett startsted og et nytt startsted: én rad endres og én legges til
  db.box.written = 0; stale();
  add('fl-900', 'fl-1', '7', 900, '2026-07-01'); add('fl-901', 'fl-1', '10', 300, '2026-07-02');
  await refreshSums(db, 'eier');
  check();
  assert.equal(db.box.written, 2);

  // Flytid fra analysen av sporet der kilden mangler den: bare raden for det startstedet endres
  db.box.written = 0; stale();
  db.raw.exec(`UPDATE ext_flights SET data = json_set(data, '$.durationSec', 0) WHERE id = 'fl-901'`);
  db.raw.exec(`INSERT INTO ext_track_stats (owner, id, v, data, at) VALUES ('eier', 'fl-901', 1, '{"dur":1200}', 0)`);
  await refreshSums(db, 'eier');
  check();
  assert.equal(db.box.written, 1);

  // Turene fra to startsteder er borte: radene slettes
  db.box.written = 0; stale();
  db.raw.exec(`DELETE FROM ext_flights WHERE id = 'fl-901' OR (pilot_id = 'fl-2' AND start_id = '9')`);
  await refreshSums(db, 'eier');
  check();
  assert.equal(db.box.written, 2);
});
