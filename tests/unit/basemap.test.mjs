// Kartflisene gjennom Workeren til «Del bilde» av kartene (src/basemap.js). Oppdiktet oppsett, ingen nettverk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basemapRoute, tileUrl } from '../../src/basemap.js';

const CFG = { tiles: { topo: { url: 'https://topo.example.invalid/{z}/{y}/{x}.png', max: 18 }, sat: { url: 'https://foto.example.invalid/{z}/{y}/{x}' }, elev: { url: 'https://hoyde.example.invalid/{z}/{x}/{y}' } } };
const err = (status, msg) => new Response(JSON.stringify({ error: msg }), { status });

test('bare bakgrunnskartet fra oppsettet, og bare fliser som finnes', () => {
  assert.equal(tileUrl(CFG, 'topo', 10, 551, 233), 'https://topo.example.invalid/10/233/551.png');
  assert.equal(tileUrl(CFG, 'elev', 10, 1, 1), null, 'høydeflisene er ikke bakgrunnskart');
  assert.equal(tileUrl(CFG, 'base', 10, 1, 1), null, 'mangler i oppsettet');
  assert.equal(tileUrl(CFG, 'topo', 19, 1, 1), null, 'over største zoom');
  assert.equal(tileUrl(CFG, 'topo', 2, 4, 0), null, 'utenfor kartet');
  assert.equal(tileUrl({ tiles: { topo: { url: 'http://topo.example.invalid/{z}/{x}/{y}' } } }, 'topo', 1, 0, 0), null, 'bare https');
});

test('ruten gir bildet, og ingenting annet enn bilder', async () => {
  const seen = [];
  const img = async (u) => { seen.push(u); return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } }); };
  const r = await basemapRoute('/basemap/topo/10/551/233', 'GET', CFG, { err, fetcher: img });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'image/png');
  assert.match(r.headers.get('Cache-Control'), /^private/);
  assert.deepEqual(seen, ['https://topo.example.invalid/10/233/551.png']);
  assert.equal(await basemapRoute('/flights', 'GET', CFG, { err, fetcher: img }), null);
  assert.equal(await basemapRoute('/basemap/topo/10/551/233', 'POST', CFG, { err, fetcher: img }), null);
  assert.equal((await basemapRoute('/basemap/elev/1/0/0', 'GET', CFG, { err, fetcher: img })), null, 'ukjent nøkkel er ikke en flis');
  const html = async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } });
  assert.equal((await basemapRoute('/basemap/sat/3/1/1', 'GET', CFG, { err, fetcher: html })).status, 502);
  const gone = async () => new Response('', { status: 404 });
  assert.equal((await basemapRoute('/basemap/sat/3/1/1', 'GET', CFG, { err, fetcher: gone })).status, 404);
});

test('grense per bruker: over grensen 429 uten henting, og en feil i grensen stopper ikke bildet', async () => {
  const err = (s, m) => new Response(m, { status: s });
  let fetched = 0;
  const img = async () => { fetched++; return new Response('x', { headers: { 'Content-Type': 'image/png' } }); };
  const keys = [];
  const full = { limit: async ({ key }) => { keys.push(key); return { success: false }; } };
  const r = await basemapRoute('/basemap/topo/10/551/233', 'GET', CFG, { err, fetcher: img, limiter: full, who: 'u1' });
  assert.equal(r.status, 429);
  assert.equal(fetched, 0);
  assert.deepEqual(keys, ['tiles:u1']);
  const broken = { limit: async () => { throw new Error('nede'); } };
  assert.equal((await basemapRoute('/basemap/topo/10/551/233', 'GET', CFG, { err, fetcher: img, limiter: broken, who: 'u1' })).status, 200);
});
