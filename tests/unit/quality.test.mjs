// Kvalitetsflagg på klubbturene (src/quality.js): kolonnen følger turen, og tellingene per pilot stemmer med turene.
// Oppdiktede turer i node:sqlite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { extSchema, refreshSums, refreshAllSums } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';
import { FLAGS, flagsOf, sumQuality } from '../../src/quality.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => db.prepare(x.sql).run(...x.a)), raw: db };
}

async function setup() {
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'ext', '1', 'Testpilot')`);
  const add = (id, cols, data) => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved, copy_of) VALUES (?, 'eier', 'fl-1', ?, ?, ?, ?, ?, ?)`)
    .run(id, cols.date, cols.time ?? '12:00', JSON.stringify({ startId: '7', cls: 'PG', durationSec: 600, ...data }), cols.has ?? 0, cols.saved ?? 0, cols.copy ?? null);
  return { db, add };
}

test('flaggene regnes ut fra turen og følger med når den endres', async () => {
  const { db, add } = await setup();
  add('fl-10', { date: '2026-06-01', has: 1, saved: 1 }, {});
  add('fl-11', { date: '2006-00-00', time: '' }, { cls: 'ANNET', startId: null, durationSec: 0 });
  add('fl-12', { date: '2026-06-01', has: 1, saved: -1, copy: 'fl-10' }, { dateFrom: 'spor' });
  const q = (id) => flagsOf(db.raw.prepare('SELECT quality FROM ext_flights WHERE id = ?').get(id).quality);
  assert.deepEqual(q('fl-10'), ['track', 'saved']);
  assert.deepEqual(q('fl-11'), ['dateUnknown', 'noTime', 'unknownClass', 'noSite', 'noDuration']);
  assert.deepEqual(q('fl-12'), ['track', 'noTrack', 'dateFromTrack', 'copy']);
  db.raw.exec(`UPDATE ext_flights SET track_saved = 1, data = json_set(data, '$.cls', 'PG') WHERE id = 'fl-11'`);
  assert.deepEqual(q('fl-11'), ['saved', 'dateUnknown', 'noTime', 'noSite', 'noDuration']);
  // Bitene for de gamle flaggene står fast: nye legges sist
  assert.deepEqual(FLAGS.map((f) => f[1]), FLAGS.map((_, i) => 2 ** i));
});

test('tellingen per pilot er med i summene, og piloter med summer fra før telles av den faste jobben', async () => {
  const { db, add } = await setup();
  add('fl-10', { date: '2026-06-01', has: 1, saved: 1 }, {});
  add('fl-11', { date: '2026-06-02', has: 1 }, {});
  add('fl-12', { date: '2026-06-01', has: 1, saved: 1, copy: 'fl-10' }, {});
  await refreshSums(db, 'eier');
  const rows = db.raw.prepare('SELECT sums FROM ext_pilots').all();
  const s = sumQuality(rows);
  assert.equal(s.n, 3); // også kopien
  assert.equal(s.track, 3);
  assert.equal(s.saved, 2);
  assert.equal(s.copy, 1);
  assert.equal(s.missing, 0);
  assert.equal(JSON.parse(rows[0].sums).n, 2); // summene ellers er uten kopien, som før
  // Summer fra før tellingen fantes
  db.raw.exec(`UPDATE ext_pilots SET sums = json_remove(sums, '$.q', '$.qn')`);
  assert.equal(sumQuality(db.raw.prepare('SELECT sums FROM ext_pilots').all()).missing, 1);
  await refreshAllSums(db);
  assert.deepEqual(sumQuality(db.raw.prepare('SELECT sums FROM ext_pilots').all()), s);
});
