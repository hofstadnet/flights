// Rekordene på tvers av startstedene (#/rekorder): rekordene per pilot i summene (sums.r, fillRecords i src/ext.js) og de
// fem beste pilotene per klasse og kategori fra dem (GET /ext/track-stats/best, bestOf i src/extstats.js). Oppdiktede
// piloter og turer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { R_VERSION, fillRecords, refreshSums } from '../../src/ext.js';
import { bestOf, extStatsRoutes } from '../../src/extstats.js';
import { seed, timedD1 } from '../support/load-db.mjs';

const h = { json: (x) => x, err: (status, msg) => ({ status, msg }) };
const best = (db, me, q = '') => { const url = new URL('http://flylogg.example.invalid/api/ext/track-stats/best' + q); return extStatsRoutes('/ext/track-stats/best', 'GET', null, { DB: db }, url, me, h); };
// Oppslag på bare eieren i turene eller analysene (som i tests/unit/plans.test.mjs)
const WHOLE_OWNER = /^SEARCH \w+ USING (PRIMARY KEY|(COVERING )?INDEX (ext_flights_\w+|sqlite_autoindex_ext_track_stats_\w+)) \(owner=\?\)$/;

async function setup() {
  const timer = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => setImmediate(fn); // pausene mellom bolkene
  const db = timedD1();
  const s = await seed(db, { pilots: 30, flights: 3000, tracked: 0.4, maxPerPilot: 400, big: 2 });
  await refreshSums(db, s.owner);
  return { db, s, done: () => { globalThis.setTimeout = timer; } };
}

test('rekordene per pilot er den beste turen i hver kategori, og regnes ut av timesjobben', async (t) => {
  const { db, done } = await setup(); t.after(done);
  assert.equal(db.raw.prepare(`SELECT COUNT(*) AS n FROM ext_pilots WHERE json_extract(sums, '$.rv') = ${R_VERSION}`).get().n, 0);
  db.sqls.length = 0;
  assert.equal(await fillRecords(db), 30);
  for (const sql of new Set(db.sqls.filter((x) => /^\s*UPDATE ext_pilots SET sums = json_set\(sums, '\$\.rv'/.test(x)))) {
    for (const p of db.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all()) assert.doesNotMatch(p.detail, WHOLE_OWNER, sql.slice(0, 80));
  }
  const p = db.raw.prepare(`SELECT id, sums FROM ext_pilots WHERE id = 'fl-1'`).get(), r = JSON.parse(p.sums).r;
  // Lengste distanse hos kilden for piloten (alle turene i oppdiktet data er PG, og analysen har xc.km uten type)
  // Bare turer med analysert spor teller (som rekordene per startsted)
  const km = db.raw.prepare(`SELECT MAX(f.km) AS km FROM ext_flights f JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id WHERE f.pilot_id = 'fl-1' AND f.copy_of IS NULL`).get().km;
  const [val, date, id] = r.PG.free.split('|');
  assert.equal(Number(val), km);
  assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(db.raw.prepare('SELECT km FROM ext_flights WHERE id = ?').get(id).km, km);
  const alt = db.raw.prepare(`SELECT MAX(json_extract(s.data, '$.maxAlt')) AS a FROM ext_flights f JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id WHERE f.pilot_id = 'fl-1'`).get().a;
  assert.equal(Number(r.PG.alt.split('|')[0]), alt);
  // Neste kjøring har ingenting å gjøre, og nye turer (summene regnes ut på nytt) gir rv 0 med de gamle rekordene stående
  assert.equal(await fillRecords(db), 0);
  db.raw.exec(`UPDATE ext_pilots SET stale = 1 WHERE id = 'fl-1'`);
  await refreshSums(db, 'eier');
  const after = JSON.parse(db.raw.prepare(`SELECT sums FROM ext_pilots WHERE id = 'fl-1'`).get().sums);
  assert.equal(after.rv, 0);
  assert.deepEqual(after.r, r);
  assert.equal(await fillRecords(db), 1);
});

test('rekordsiden gir de fem beste pilotene per kategori, uten skjulte piloter, og for den som bare leser uten koblede', async (t) => {
  const { db, done } = await setup(); t.after(done);
  await fillRecords(db);
  const all = await best(db, { id: 'eier' });
  assert.equal(all.pending, 0);
  const free = all.records.filter((x) => x.k === 'free' && x.cls === 'PG');
  assert.equal(free.length, 5);
  assert.deepEqual(free.map((x) => x.val), [...free.map((x) => x.val)].sort((a, b) => b - a));
  assert.equal(new Set(free.map((x) => x.pilotId)).size, 5, 'hver pilot står én gang');
  const top = free[0];
  assert.equal(db.raw.prepare('SELECT MAX(f.km) AS km FROM ext_flights f JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id WHERE f.copy_of IS NULL').get().km, top.val);
  assert.match(top.trip, /^\d+$/);
  // Skjult pilot er ikke med
  db.raw.prepare('UPDATE ext_pilots SET hidden = 1 WHERE id = ?').run(top.pilotId);
  assert.ok(!(await best(db, { id: 'eier' })).records.some((x) => x.pilotId === top.pilotId));
  db.raw.prepare('UPDATE ext_pilots SET hidden = 0, linked_user = ? WHERE id = ?').run('bruker-1', top.pilotId);
  assert.ok((await best(db, { id: 'eier' })).records.some((x) => x.pilotId === top.pilotId));
  assert.ok(!(await best(db, { id: 'eier', extViewer: 'vip-1' })).records.some((x) => x.pilotId === top.pilotId), 'koblede piloter er ikke med for den som bare leser');
  // Ukjent klubb: ingen piloter
  assert.equal((await best(db, { id: 'eier' }, '?club=999')).records.length, 0);
});

test('bestOf tåler ødelagte rekorder og teller pilotene som ikke er regnet ut', () => {
  const r = bestOf([
    { id: 'fl-1', name: 'Testpilot 1', rv: R_VERSION, r: JSON.stringify({ PG: { free: '12.5|2024-05-01|fl-10', alt: 'x|y|z', sec: null }, HG: 'feil' }) },
    { id: 'fl-2', name: 'Testpilot 2', rv: 0, r: '{ikke json' },
    { id: 'fl-3', name: 'Testpilot 3', rv: R_VERSION, r: JSON.stringify({ PG: { free: '30|2023-01-01|fl-11', nope: '1|2020-01-01|fl-1' } }) },
  ]);
  assert.equal(r.pending, 1);
  assert.deepEqual(r.records.map((x) => [x.k, x.val, x.trip, x.pilotId]), [['free', 30, '11', 'fl-3'], ['free', 12.5, '10', 'fl-1']]);
});
