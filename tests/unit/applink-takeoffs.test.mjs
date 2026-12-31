// Startstedene nær et punkt fra appen (/api/app/takeoffs i src/applink.js) når appen ikke svarer: 502, ikke en uventet
// feil (500). Oppdiktet oppsett og adresser på example.invalid, og fetch er byttet ut, så ingenting går ut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appRoutes } from '../../src/applink.js';
import { SOURCES_JSON } from '../support/sources.mjs';

const h = {
  json: (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }),
  err: (status, message) => new Response(JSON.stringify({ error: message }), { status }),
};
const env = { SOURCES: SOURCES_JSON };
const ask = () => {
  const url = new URL('https://example.invalid/api/app/takeoffs?lat=61.2&lon=10.4');
  return appRoutes('/app/takeoffs', 'GET', new Request(url), env, url, { id: 'u1' }, h);
};

test('appen nede gir 502 med en forklaring', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Network connection failed'); });
  const r = await ask();
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /svarer ikke/);
});

test('appen svarer med feil gir 502', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('nei', { status: 503 }));
  assert.equal((await ask()).status, 502);
});

test('appen svarer: startstedene kommer med', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ sites: [{ id: 's1', name: 'Prøvetoppen', lat: 61.2, lng: 10.4, altitude: 900, distance_m: 120 }] }));
  const j = await (await ask()).json();
  assert.deepEqual(j.sites.map((s) => [s.id, s.name, s.lon]), [['s1', 'Prøvetoppen', 10.4]]);
});
