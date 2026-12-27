// Steder med startene under (src/places.js): navnet fra kilden delt i stedsnavn og resten, grupper av starter på samme
// fjell, lagring bare for eieren, turer per retning og stedsnivåene fra værtjenesten. Oppdiktede steder og turer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { extSchema } from '../../src/ext.js';
import { extStatsSchema } from '../../src/extstats.js';
import { flSchema } from '../../src/flsites.js';
import { siteTextSchema } from '../../src/sitetext.js';
import { parseName, areasFrom, groupStarts, coreWord, checkPlace, sectorOf, dirOfHeading, placesSchema, placeRoutes, placesGeoJob, suggestions } from '../../src/places.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: r.changes } }; } });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => ({ meta: { changes: db.prepare(x.sql).run(...x.a).changes } })), raw: db };
}

const areas = new Set(['testby', 'testøya', 'dalen']);

test('navnet: kommune, kategori, klubb, høyde og retning tas ut av stedsnavnet', () => {
  assert.deepEqual(parseName('Testby, Knausen', { areas }), { name: 'Knausen', start: null, cat: null, club: null, aliases: [], flags: [] });
  assert.equal(parseName('Testby - Knausen - Knauslia', { areas }).name, 'Knausen');
  assert.deepEqual(parseName('Testby - Knausen - Knauslia', { areas }).aliases, ['Knauslia']);
  const a = parseName('Dalen, Hornet Øst-start', { areas });
  assert.deepEqual([a.name, a.start], ['Hornet', 'Øst']);
  assert.deepEqual([parseName('Testby Varden Nordstarten', { areas }).name, parseName('Testby Varden Nordstarten', { areas }).start], ['Varden', 'Nord']);
  const b = parseName('Testby Flatmyra PPG', { areas });
  assert.deepEqual([b.name, b.cat], ['Flatmyra', 'PPG']);
  const c = parseName('Testøya, Ramsa (Høgfjellet)', { areas });
  assert.deepEqual([c.name, c.aliases], ['Ramsa', ['Høgfjellet']]);
  assert.equal(parseName('Testby, Toppen (1010 m.o.h)', { areas }).name, 'Toppen');
  assert.equal(parseName('Dalen, Vola (Riksanlegget)', { areas }).club, 'Riksanlegget');
  assert.deepEqual(parseName('DUPLIKAT-Testby, Holtet', { areas }).flags, ['duplikat']);
  assert.equal(parseName('Dalen.Stranda PPG', { areas }).name, 'Stranda');
  assert.equal(parseName('SANDFJELLET').name, 'Sandfjellet');
  // Øya med a til slutt og kommunen uten: «Testøy» er samme område som «Testøya»
  assert.equal(parseName('Testøy, Kollen', { areas }).name, 'Kollen');
  // Uten kjent område: første del er stedet, resten alias
  assert.deepEqual([parseName('Kollen, Nabobygda').name, parseName('Kollen, Nabobygda').aliases], ['Kollen', ['Nabobygda']]);
});

test('områdene kommer fra delene som står først i mange navn', () => {
  assert.deepEqual([...areasFrom(['Testby, A', 'Testby, B', 'Testby - C', 'Annet, D'])], ['testby']);
});

test('grupper: samme kjerneord og nær hverandre blir ett sted, ulike fjell og langt unna blir egne', () => {
  const s = (startId, name, lat, lon, flights = 0) => ({ startId, name, lat, lon, flights });
  const g = groupStarts([
    s('1', 'Dalen, Hornet Øst-start', 61, 10, 100), s('2', 'Dalen, Hornet Sør-start', 61.005, 10.01, 50), s('3', 'Hornet nedre start', 61.01, 10.02, 2),
    s('4', 'Dalen, Knausen', 61.002, 10.001, 9), s('5', 'Hornet', 63, 12, 3),
  ], { areas });
  assert.deepEqual(g.map((x) => x.map((y) => y.startId)), [['1', '2', '3'], ['4'], ['5']]);
  assert.equal(coreWord('Hornet Øst'), 'hornet');
});

test('retningen: høyst tre retninger fra vindrosen, ellers fra sporet', () => {
  assert.deepEqual(sectorOf(['NE', 'E', 'SE']), ['NE', 'E', 'SE']);
  assert.equal(sectorOf(['N', 'NE', 'E', 'SE']), null);
  assert.equal(sectorOf([]), null);
  assert.deepEqual([dirOfHeading(0), dirOfHeading(100), dirOfHeading(350), dirOfHeading(null)], ['N', 'E', 'N', null]);
});

test('stedet sjekkes: id, navn, minst én start, ingen dubletter', () => {
  assert.equal(checkPlace({ id: 'Hor net', name: 'x', starts: [{ startId: '1' }] }).error, 'Ugyldig id');
  assert.equal(checkPlace({ id: 'p1', name: ' ', starts: [{ startId: '1' }] }).error, 'Mangler navn');
  assert.equal(checkPlace({ id: 'p1', name: 'Hornet', starts: [] }).error, 'Stedet må ha minst én start');
  assert.equal(checkPlace({ id: 'p1', name: 'Hornet', starts: [{ startId: '1' }, { startId: '1' }] }).error, 'Samme start to ganger');
  assert.deepEqual(checkPlace({ id: 'p1', name: '<b>Hornet</b>', starts: [{ startId: '1', label: 'Øst' }] }).name, 'bHornet/b');
});

async function setup() {
  const main = memD1(), ext = memD1();
  await flSchema(main); await placesSchema(main); await siteTextSchema(main); await extSchema(ext); await extStatsSchema(ext);
  main.raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  const site = (id, name, lat, lon, w) => main.raw.prepare(`INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon, details) VALUES (?, ?, '160', ?, ?, ?, ?)`)
    .run('s' + id, id, name, lat, lon, JSON.stringify({ photos: [`https://kilde.example.invalid/fl.html?rqtid=17&w=${w}`] }));
  site('101', 'Dalen, Hornet Øst-start', 61, 10, 112); // NE, E, SE
  site('102', 'Dalen, Hornet', 61.004, 10.01, 255); // alle retninger
  site('103', 'Dalen, Knausen', 63, 12, 8);
  let n = 0;
  const fly = (start, heading) => {
    const id = 'fl-' + (++n);
    ext.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved) VALUES (?, 'eier', 'fl-p1', '2025-06-01', '12:00', ?, 1, 1)`)
      .run(id, JSON.stringify({ startId: start }));
    if (heading != null) ext.raw.prepare(`INSERT INTO ext_track_stats (owner, id, v, data, at) VALUES ('eier', ?, 1, ?, 0)`).run(id, JSON.stringify({ to: [61, 10, 700, heading] }));
  };
  for (let i = 0; i < 25; i++) fly('101');
  fly('102', 180); fly('102', 185); fly('102', 270); fly('102', null);
  fly('103');
  const env = { DB: main, SOURCES: JSON.stringify({ ext: { host: 'kilde.example.invalid', links: { start: 'https://kilde.example.invalid/fl.html?start_id={id}' } } }) };
  const h = { json: (b, s = 200) => ({ s, b }), err: (s, msg) => ({ s, b: { error: msg } }), readBody: async (r) => r };
  const call = (path, m, body, { owner = true, q = '' } = {}) => placeRoutes(path, m, body, env, new URL('https://x.invalid' + path + q), { id: owner ? 'eier' : 'annen' }, h, owner, async () => ext);
  return { main, ext, env, call };
}

test('forslag, lagring, retninger og stedsnivåer', async () => {
  const { main, env, call } = await setup();
  assert.equal((await suggestions(env, null, 'eier', { min: 20 })).suggestions.length, 0, 'uten klubbturene er ingen over grensa');
  const { b } = await call('/places/suggestions', 'GET');
  assert.equal(b.suggestions.length, 1);
  assert.deepEqual([b.suggestions[0].name, b.suggestions[0].starts.map((x) => [x.startId, x.label, x.flights])], ['Hornet', [['101', 'Øst', 25], ['102', null, 4]]]);
  // Bare eieren lager steder, alle innloggede ser dem
  assert.equal((await call('/places', 'POST', { id: 'p101', name: 'Hornet', starts: [{ startId: '101' }] }, { owner: false })).s, 403);
  const saved = await call('/places', 'POST', { id: 'p101', name: 'Hornet', club: 'Testklubben', starts: [{ startId: '101', label: 'Øst' }, { startId: '102' }] });
  assert.equal(saved.s, 200);
  assert.deepEqual(saved.b.place.starts.map((x) => [x.startId, x.sourceName, x.url]), [['101', 'Dalen, Hornet Øst-start', 'https://kilde.example.invalid/fl.html?start_id=101'], ['102', 'Dalen, Hornet', 'https://kilde.example.invalid/fl.html?start_id=102']]);
  assert.equal((await call('/places', 'GET', null, { owner: false, q: '?start=102' })).b.places[0].name, 'Hornet');
  assert.equal((await call('/places/suggestions', 'GET')).b.suggestions.length, 0, 'startene er tatt');
  // Retningene: fra vindrosen for 101, fra sporene for 102 (én uten spor)
  const d = (await call('/places/directions', 'GET', null, { q: '?id=p101' })).b;
  assert.equal(d.total, 29);
  assert.deepEqual(d.rows.map((r) => [r.startId, r.total, r.byId?.dirs || null, r.byTrack, r.unknown]), [['101', 25, ['NE', 'E', 'SE'], null, 0], ['102', 4, null, { S: 2, W: 1 }, 1]]);
  assert.equal(d.top, '101');
  assert.equal((await call('/places/directions', 'GET', null, { owner: false, q: '?id=p101' })).s, 403);
  // En start flyttes til et nytt sted og går ut av det gamle
  await call('/places', 'POST', { id: 'p102', name: 'Hornet vest', starts: [{ startId: '102' }] });
  assert.deepEqual((await main.prepare('SELECT start_id, place_id FROM place_starts ORDER BY start_id').all()).results.map((r) => [r.start_id, r.place_id]), [['101', 'p101'], ['102', 'p102']]);
  // En id eller start som ikke er gyldig, gir ingen steder (ikke alle)
  assert.deepEqual((await call('/places', 'GET', null, { q: '?id=%20' })).b.places, []);
  assert.deepEqual((await call('/places', 'GET', null, { q: '?start=x' })).b.places, []);
  // Stedsnivåene fra værtjenesten, og ingenting uten bindingen. Uten svar prøves stedet igjen senere
  assert.deepEqual(await placesGeoJob(env), { skipped: 'uten værtjenesten' });
  env.WX = { placeOf: async () => { throw new Error('nede'); } };
  assert.deepEqual(await placesGeoJob(env), { done: 2, found: 0 });
  assert.deepEqual(await placesGeoJob(env), { done: 0, found: 0 }, 'venter et døgn');
  main.raw.exec('UPDATE places SET geo_try = 1');
  env.WX = { placeOf: async () => ({ country: 'NO', region: 'Testlandsdel', county: 'Testfylke', municipality: 'Testby', locality: null }) };
  assert.deepEqual(await placesGeoJob(env), { done: 2, found: 2 });
  assert.equal((await call('/places', 'GET', null, { q: '?id=p101' })).b.places[0].municipality, 'Testby');
  assert.deepEqual(await placesGeoJob(env), { done: 0, found: 0 });
  // Sletting
  await call('/places/delete', 'POST', { id: 'p102' });
  assert.equal((await call('/places', 'GET', null, { q: '?start=102' })).b.places.length, 0);
});
