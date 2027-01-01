// Bildene på startstedene (src/flphotos.js): hvilke bokmerket skal hente, at bare eieren lagrer, at alle innloggede ser
// dem, og at et byttet bilde hos kilden hentes på nytt. Oppdiktede startsteder og adresser på example.invalid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { flPhotoSchema, flPhotoRoutes, missingSitePhotos } from '../../src/flphotos.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql), raw: db };
}
function memR2() {
  const m = new Map();
  return { m, async put(k, v, o = {}) { m.set(k, { v: new Uint8Array(v), o }); }, async head(k) { return m.has(k) ? { size: m.get(k).v.byteLength } : null; },
    async get(k) { const x = m.get(k); return x ? { body: new Blob([x.v]).stream(), httpMetadata: x.o.httpMetadata } : null; } };
}
const h = { json: (b, s = 200) => new Response(JSON.stringify(b), { status: s }), err: (s, msg) => new Response(JSON.stringify({ error: msg }), { status: s }) };
const photo = (id, t) => `https://kilde.example.invalid/side?rqtid=3&start_id=${id}&thumb&${t}`;
const rose = 'https://kilde.example.invalid/side?rqtid=17&w=255&r=30';
const JPG = readFileSync(new URL('../fixtures/metaclean/test.jpg', import.meta.url));

async function setup() {
  const db = memD1();
  db.raw.exec('CREATE TABLE fl_sites (key TEXT PRIMARY KEY, start_id TEXT, details TEXT)');
  await flPhotoSchema(db);
  const ins = db.raw.prepare('INSERT INTO fl_sites VALUES (?, ?, ?)');
  ins.run('a', '11', JSON.stringify({ photos: [rose, photo(11, 1)] }));
  ins.run('b', '12', JSON.stringify({ photos: [rose] }));
  ins.run('c', '13', JSON.stringify({ photos: [photo(13, 1)] }));
  ins.run('d', '14', null);
  return { db, env: { DB: db, TRACKS: memR2() } };
}
const call = (env, m, path, me, owner, body) => {
  const url = new URL('https://x.example.invalid/api' + path);
  return flPhotoRoutes(url.pathname.slice(4), m, new Request(url, body ? { method: m, body } : { method: m }), env, url, me, h, owner);
};

test('bare steder med et bilde av selve startstedet skal hentes, og et byttet bilde hentes på nytt', async () => {
  const { db, env } = await setup();
  assert.deepEqual(await missingSitePhotos(db), ['11', '13']);
  const me = { id: 'eier' };
  assert.equal((await call(env, 'GET', '/flsites/missing-photos', { id: 'annen' }, false)).status, 403);
  assert.equal((await call(env, 'PUT', '/flsites/photos/11.s', me, true, JPG)).status, 200);
  assert.deepEqual(await missingSitePhotos(db), ['11', '13'], 'ikke lagret før det store bildet er på plass');
  assert.equal((await call(env, 'PUT', '/flsites/photos/11?w=1600&h=1200', me, true, JPG)).status, 200);
  assert.equal((await call(env, 'PUT', '/flsites/photos/13?none=1', me, true)).status, 200);
  assert.deepEqual(await missingSitePhotos(db), []);
  assert.equal((await call(env, 'PUT', '/flsites/photos/12', me, true, JPG)).status, 404, 'stedet har bare vindrosen');
  // Kilden bytter bildet (nytt tidsstempel i adressen)
  db.raw.prepare('UPDATE fl_sites SET details = ? WHERE start_id = ?').run(JSON.stringify({ photos: [photo(11, 2)] }), '11');
  assert.deepEqual(await missingSitePhotos(db), ['11']);
});

test('alle innloggede ser bildene, bare eieren lagrer, og bildene lagres uten metadata', async () => {
  const { env } = await setup();
  assert.equal((await call(env, 'PUT', '/flsites/photos/11', { id: 'annen' }, false, JPG)).status, 403);
  await call(env, 'PUT', '/flsites/photos/11.s', { id: 'eier' }, true, JPG);
  await call(env, 'PUT', '/flsites/photos/11?w=1600&h=1200', { id: 'eier' }, true, JPG);
  const list = await (await call(env, 'GET', '/flsites/photos?ids=11,13,12', { id: 'annen' }, false)).json();
  assert.deepEqual(list.photos, [{ startId: '11', w: 1600, h: 1200 }]);
  const img = await call(env, 'GET', '/flsites/photos/11.s', { id: 'annen' }, false);
  assert.equal(img.status, 200);
  assert.match(img.headers.get('Cache-Control'), /private/);
  assert.equal((await call(env, 'GET', '/flsites/photos/11', null, false)).status, 401);
  assert.equal((await call(env, 'GET', '/flsites/photos/13', { id: 'annen' }, false)).status, 404);
  const saved = env.TRACKS.m.get('sp/11').v;
  assert.ok(saved.byteLength < JPG.byteLength, 'metadata er vasket bort');
});
