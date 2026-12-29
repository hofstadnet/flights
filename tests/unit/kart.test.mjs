// Startstedene i et utsnitt av kartet (sitesInBox i src/flsites.js): få starter gis hver for seg, mange slås sammen i
// ruter, og navnet er vårt. Oppdiktede steder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { flSchema, sitesInBox, BOX_MAX } from '../../src/flsites.js';
import { placesSchema } from '../../src/places.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: r.changes } }; } });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => ({ meta: { changes: db.prepare(x.sql).run(...x.a).changes } })), raw: db };
}

async function setup() {
  const db = memD1();
  await flSchema(db); await placesSchema(db);
  const add = db.raw.prepare('INSERT INTO fl_sites (key, start_id, country_id, name, disp, municipality, lat, lon, ele) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  add.run('k1', '1', '160', 'Testby, Knausen SV', 'Knausen', 'Testby', 68.5, 16.5, 600);
  add.run('k2', '2', '160', 'Fjernvik', null, null, 60, 10, 300);
  db.raw.prepare('UPDATE fl_sites SET details = ? WHERE key = ?').run(JSON.stringify({ fields: {}, directions: ['SW', 'W'] }), 'k2');
  // Et tett felt med mange starter langt fra de to
  for (let i = 0; i < BOX_MAX + 50; i++) add.run('m' + i, String(1000 + i), '160', 'Mange ' + i, null, null, 62 + (i % 30) * 0.01, 8 + Math.floor(i / 30) * 0.01, 100);
  return db;
}

test('få starter: hver for seg med vårt navn og kommunen, godkjent sted går foran', async () => {
  const db = await setup();
  let r = await sitesInBox(db, [68, 16, 69, 17], 10);
  assert.equal(r.total, 1);
  assert.deepEqual(r.clusters, []);
  assert.deepEqual(r.sites[0], { key: 'k1', startId: '1', countryId: '160', name: 'Knausen', muni: 'Testby', lat: 68.5, lon: 16.5, ele: 600 });
  db.raw.exec(`INSERT INTO places (id, name, municipality) VALUES ('p1', 'Knausfjellet', 'Testby'); INSERT INTO place_starts (start_id, place_id) VALUES ('1', 'p1')`);
  r = await sitesInBox(db, [68, 16, 69, 17], 10);
  assert.equal(r.sites[0].name, 'Knausfjellet');
  // Uten vårt navn: navnet hos kilden
  assert.equal((await sitesInBox(db, [59, 9, 61, 11], 10)).sites[0].name, 'Fjernvik');
  // Startretningene fra kilden er med når de finnes, og mangler ellers (ingen gjettet retning)
  assert.deepEqual((await sitesInBox(db, [59, 9, 61, 11], 10)).sites[0].dirs, ['SW', 'W']);
  assert.equal('dirs' in r.sites[0], false);
});

test('mange starter: ruter med antall, og enslige starter gis som start', async () => {
  const db = await setup();
  const r = await sitesInBox(db, [55, 4, 71, 31], 5);
  assert.equal(r.total, BOX_MAX + 52);
  const inClusters = r.clusters.reduce((s, c) => s + c.n, 0);
  assert.equal(inClusters + r.sites.length, r.total, 'alle startene er med én gang');
  assert.ok(r.clusters.length >= 1 && r.clusters.length < 10);
  assert.ok(r.sites.some((x) => x.key === 'k1') && r.sites.some((x) => x.key === 'k2'));
  for (const c of r.clusters) assert.ok(c.box[0] <= c.lat && c.lat <= c.box[2] && c.box[1] <= c.lon && c.lon <= c.box[3]);
  // Zoomet inn på feltet: flere og mindre ruter
  const z = await sitesInBox(db, [61.9, 7.9, 62.4, 8.2], 12);
  assert.ok(z.clusters.length + z.sites.length > r.clusters.length);
});
