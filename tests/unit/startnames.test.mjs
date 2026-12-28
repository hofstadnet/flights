// Våre navn på startene hos kilden (src/startnames.js): sikre navn uten godkjenning, usikre med bare det åpenbare
// fjernet, områdene fra navnene og posisjonen, og jobben som slår opp stedsnivåene. Oppdiktede steder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { flSchema } from '../../src/flsites.js';
import { placesSchema } from '../../src/places.js';
import { startName, areasFromRows, areasOf, startNamesJob, startNames, displayNames, COUNTRIES, NAME_V } from '../../src/startnames.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: r.changes } }; } });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => ({ meta: { changes: db.prepare(x.sql).run(...x.a).changes } })), raw: db };
}

const areas = new Set(['testby', 'testøya', 'dalvik', ...COUNTRIES]);
const n = (raw, a = areas) => startName(raw, { areas: a });

test('sikre navn: kjent område, retning, kategori, høyde og land tas bort', () => {
  assert.deepEqual(n('Testby, Knausen'), { name: 'Knausen', start: null, sure: true, cat: null, club: null });
  assert.deepEqual([n('Testby - Knausen vest').name, n('Testby - Knausen vest').start], ['Knausen', 'Vest']);
  assert.deepEqual([n('Testøya, Ramnfjellet SØ').name, n('Testøya, Ramnfjellet SØ').start], ['Ramnfjellet', 'Sørøst']);
  assert.equal(n('Testby Flatmyra PPG').name, 'Flatmyra');
  // Utenfor Norden: land sist, retninger på engelsk og navnet på starten i anførselstegn
  const x = n('Dalvik, Sierra de Prueba, "Brisa" SE and SW, Spain');
  assert.deepEqual([x.name, x.start, x.sure], ['Sierra de Prueba', 'Brisa SE and SW', true]);
  assert.deepEqual([n('Dalvik, Monte Testo, NW').name, n('Dalvik, Monte Testo, NW').start], ['Monte Testo', 'NW']);
});

test('usikre navn: ukjente deler gir bare det åpenbare fjernet', () => {
  const a = n('Prøvetoppen, Ukjentvik. Greece');
  assert.deepEqual([a.name, a.sure], ['Prøvetoppen, Ukjentvik', false]);
  assert.deepEqual([n('Testby, Hovden (1010 m.o.h)').name, n('Testby, Hovden (1010 m.o.h)').sure], ['Hovden', true]);
  assert.equal(n('Knausen, Nordside, lite i bruk').sure, false);
  // Et vanlig ord blir ikke et stedsnavn alene, og klubbkoder med store bokstaver gjør navnet usikkert
  assert.equal(n('Testby Alpinsenter').sure, false);
  assert.equal(n('Testby Alpinsenter').name, 'Testby Alpinsenter');
  assert.equal(n('Testby, TPGK kursbakke').sure, false);
  assert.equal(n('DUPLIKAT-Testby, Holtet').sure, false);
  assert.equal(n('').name, '');
  assert.equal(n('Knausen').name, 'Knausen');
});

test('områdene: først i mange navn med starter langt fra hverandre, men ikke et fjell med flere starter', () => {
  const rows = [
    { name: 'Vidby, Aknuten', lat: 60, lon: 10 }, { name: 'Vidby, Bnuten', lat: 60.2, lon: 10.1 }, { name: 'Vidby - Cnuten', lat: 60.1, lon: 10.4 },
    { name: 'Tettfjell, Nord', lat: 61, lon: 11 }, { name: 'Tettfjell, Sør', lat: 61.01, lon: 11 }, { name: 'Tettfjell, Vest', lat: 61, lon: 11.01 },
    { name: 'Storfjellet, Aby', lat: 62, lon: 9 }, { name: 'Storfjellet, Bby', lat: 63, lon: 9 }, { name: 'Storfjellet, Cby', lat: 64, lon: 9 },
  ];
  const a = areasFromRows(rows);
  assert.ok(a.has('vidby'));
  assert.ok(!a.has('tettfjell'), 'startene ligger tett');
  assert.ok(!a.has('storfjellet'), 'ser ut som et fjell');
  // Fra posisjonen: kommune, sted, fylke og region, og delene av et sammensatt navn
  const b = areasOf(new Set(), { municipality: 'Nord-Testby', county: 'Testfylke og Prøve' });
  assert.ok(b.has('nord-testby') && b.has('testfylke') && b.has('prøve'));
});

test('jobben: stedsnivåene fra værtjenesten i Norden, regionen hos kilden ellers, og navnene regnes ut på nytt', async () => {
  const db = memD1();
  await flSchema(db);
  await placesSchema(db);
  const add = (id, name, lat, lon, details = null) => db.raw.prepare('INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon, details) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('s' + id, String(id), '1', name, lat, lon, details);
  add(1, 'Nyby, Knausen', 68, 16);
  add(2, 'Knausen, Ukjent', 68.01, 16);
  add(3, 'Fjernby, Monte Prova, W', 40, -3, JSON.stringify({ region: 'Fjernby' }));
  const env = { DB: db };
  // Uten værtjenesten venter startene i Norden, og de andre får regionen hos kilden
  let r = await startNamesJob(env);
  assert.deepEqual(r, { looked: 0, found: 0, named: 3 });
  const get = (id) => db.raw.prepare('SELECT * FROM fl_sites WHERE start_id = ?').get(String(id));
  assert.deepEqual([get(3).disp, get(3).disp_start, get(3).disp_sure, get(3).region], ['Monte Prova', 'W', 1, 'Fjernby']);
  assert.equal(get(1).disp_sure, 0, 'kommunen er ikke kjent ennå');
  env.WX = { placeOf: async (lat) => (lat === 68 ? { country: 'NO', region: 'Testlandsdel', county: 'Testfylke', municipality: 'Nyby', locality: null } : null) };
  r = await startNamesJob(env);
  assert.deepEqual(r, { looked: 2, found: 1, named: 1 });
  assert.deepEqual([get(1).disp, get(1).disp_sure, get(1).municipality, get(1).disp_v], ['Knausen', 1, 'Nyby', NAME_V]);
  assert.ok(get(2).geo_try, 'uten svar prøves den igjen om et døgn');
  assert.deepEqual(await startNamesJob(env), { looked: 0, found: 0, named: 0 });
  // Uten svar igjen et døgn senere: starten ligger utenfor landene med oppslag, og prøves ikke flere ganger
  db.raw.exec(`UPDATE fl_sites SET geo_try = 1 WHERE start_id = '2'`);
  assert.deepEqual(await startNamesJob(env), { looked: 1, found: 0, named: 1 });
  assert.ok(get(2).geo_at && !get(2).geo_try);
  // Navnene til nettleseren og til kortene: godkjente steder går foran
  let names = await startNames(env);
  assert.deepEqual(names['Nyby, Knausen'], ['Knausen', 'Nyby']);
  assert.deepEqual(names['Fjernby, Monte Prova, W'], ['Monte Prova', 'Fjernby']);
  db.raw.exec(`INSERT INTO places (id, name, municipality) VALUES ('p1', 'Knausfjellet', 'Nyby'); INSERT INTO place_starts (start_id, place_id) VALUES ('1', 'p1')`);
  names = await startNames(env);
  assert.deepEqual(names['Nyby, Knausen'], ['Knausfjellet', 'Nyby']);
  assert.deepEqual([...await displayNames(db, ['Nyby, Knausen', 'Ukjent', null])], [['Nyby, Knausen', 'Knausfjellet']]);
});
