// Filer med summen av innholdet i adressen (scripts/dist.mjs) når adressen ikke finnes lenger
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staticFile } from '../../src/files.js';

const long = 'public, max-age=31536000, immutable', asked = [];
const env = { ASSETS: { fetch: async (r) => {
  const p = new URL(r.url).pathname; asked.push(p);
  return p === '/js/app.js' ? new Response('ny', { headers: { 'Cache-Control': 'no-cache' } }) : new Response(null, { status: 404, headers: { 'Cache-Control': long } });
} } };
const get = (p) => { const url = new URL('https://flylogg.example' + p); return staticFile(new Request(url), env, url); };

test('en gammel adresse gir filen slik den er nå, og den mellomlagres ikke', async () => {
  const r = await get('/v/0123456789ab/js/app.js');
  assert.deepEqual([r.status, await r.text(), r.headers.get('Cache-Control')], [200, 'ny', 'no-cache']);
});

test('en 404 under /v/ blir aldri liggende i nettleseren', async () => {
  for (const p of ['/v/0123456789ab/js/finnes-ikke.js', '/v/0123456789ab/../../js/x', '/v/feil/js/app.js', '/v/0123456789ab/js/app.js.map']) {
    const r = await get(p);
    assert.equal(r.status, 404, p);
    if (new URL('https://x' + p).pathname.startsWith('/v/')) assert.equal(r.headers.get('Cache-Control'), 'no-store', p);
  }
});

test('andre adresser går rett til de statiske filene', async () => {
  asked.length = 0;
  assert.equal((await get('/finnes-ikke')).status, 404);
  assert.deepEqual(asked, ['/finnes-ikke']);
});

test('«del til» uten service worker sendes til Logg tur uten at innholdet leses (beslutning 0019)', async () => {
  asked.length = 0;
  const url = new URL('https://flylogg.example/del');
  const r = await staticFile(new Request(url, { method: 'POST', body: 'filer' }), env, url);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('Location'), './#/logg/delt-tom');
  assert.deepEqual(asked, []);
});
