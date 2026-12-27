// Været nå på stedssiden (src/sitewx.js), med oppdiktede stasjoner og kameraer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trimNow, siteWxRoutes } from '../../src/sitewx.js';

const NOW = Date.UTC(2026, 11, 27, 12, 0, 0);
const iso = (minAgo) => new Date(NOW - minAgo * 60e3).toISOString();
const st = (id, extra = {}) => ({ id, number: 7, name: 'Prøvetoppen ' + id, visibility: 'all', distance_km: 1.24, elevation_m: 540, credit: 'Testkilden',
  credit_url: 'https://example.invalid/kilde', latest: { time: iso(5), wind_ms: 4.2, gust_ms: 6.1, dir_deg: 225, temp_c: -3.4, rh_pct: 80 }, ...extra });
const h = {
  json: (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } }),
  err: (status, message) => new Response(JSON.stringify({ error: message }), { status }),
};

test('bare ferske, åpne stasjoner, høyst tre, og kameraene ved dem én gang', () => {
  const cam = { id: 'kam-1', name: 'Mot nord', mode: 'image', image: '/api/v1/cameras/kam-1/image', page_url: null };
  const r = trimNow([
    st('a', { cameras: [cam, { id: 'kam-2', name: 'Bare lenke', mode: 'link', page_url: 'https://example.invalid/kam' }] }),
    st('b', { visibility: 'vip' }),
    st('c', { latest: { time: iso(4 * 60), wind_ms: 3 } }),
    st('d', { cameras: [cam] }), st('e'), st('f'),
  ], NOW);
  assert.deepEqual(r.stations.map((s) => s.id), ['a', 'd', 'e']);
  assert.deepEqual(r.stations[0], { id: 'a', no: 7, name: 'Prøvetoppen a', km: 1.24, masl: 540, time: iso(5), wind_ms: 4.2, gust_ms: 6.1, dir_deg: 225,
    temp_c: -3.4, credit: 'Testkilden', credit_url: 'https://example.invalid/kilde' });
  // Kildens adresse til bildet går ikke videre: siden henter det gjennom Workeren
  assert.deepEqual(r.cameras, [{ id: 'kam-1', name: 'Mot nord', image: 'api/sitewx/cam/kam-1', credit: null, credit_url: null }]);
});

test('ugyldige svar gir tomme lister', () => {
  assert.deepEqual(trimNow(null, NOW), { stations: [], cameras: [] });
  assert.deepEqual(trimNow([{ id: '../x', name: 'X', visibility: 'all' }, st('a', { latest: null })], NOW), { stations: [], cameras: [] });
});

test('API-et spør værtjenesten med avrundet punkt og sier fra når den ikke svarer', async () => {
  const calls = [];
  const env = { WX: { stationsNear: async (...a) => { calls.push(a); return [st('a')]; } } };
  const r = await siteWxRoutes(env, '/sitewx', new URL('https://example.invalid/api/sitewx?lat=61.123456&lon=10.98765'), h, NOW);
  assert.deepEqual(calls, [[61.123, 10.988, 15]]);
  assert.equal((await r.json()).stations.length, 1);
  assert.equal((await siteWxRoutes(env, '/sitewx', new URL('https://example.invalid/api/sitewx?lat=&lon=1'), h, NOW)).status, 400);
  const down = await siteWxRoutes({ WX: { stationsNear: async () => { throw new Error('nede'); } } }, '/sitewx', new URL('https://example.invalid/api/sitewx?lat=1&lon=1'), h, NOW);
  assert.deepEqual(await down.json(), { down: true });
});

test('kamerabildet kommer gjennom Workeren, bare som bilde', async () => {
  const body = new Uint8Array([1, 2, 3]).buffer;
  const env = { WX: { cameraImage: async (id) => (id === 'kam-1' ? { type: 'image/jpeg', body, at: NOW } : id === 'kam-3' ? { type: 'text/html', body, at: null } : null) } };
  const ok = await siteWxRoutes(env, '/sitewx/cam/kam-1', null, h, NOW);
  assert.equal(ok.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(ok.headers.get('Last-Modified'), new Date(NOW).toUTCString());
  assert.equal((await ok.arrayBuffer()).byteLength, 3);
  assert.equal((await siteWxRoutes(env, '/sitewx/cam/kam-2', null, h, NOW)).status, 404);
  assert.equal((await siteWxRoutes(env, '/sitewx/cam/kam-3', null, h, NOW)).status, 404);
  assert.equal(await siteWxRoutes(env, '/sitewx/cam/../x', null, h, NOW), null);
});

test('startstedene ved en stasjon: hovedstarten innen 500 m og 150 m i høyde, nærmest først, høyst tre', async () => {
  const { launchesNear } = await import('../../src/sitewx.js');
  const sites = [
    { site: 'provefjell', siteName: 'Prøvefjell', kind: 'launch', main: false, lat: 61.01, lon: 10.0, ele: 500 },
    { site: 'provefjell', siteName: 'Prøvefjell', kind: 'launch', main: true, lat: 61.0, lon: 10.0, ele: 520 },
    { site: 'provefjell', siteName: 'Prøvefjell', kind: 'landing', lat: 61.0, lon: 10.01 },
    { site: 'langtunna', siteName: 'Langt unna', kind: 'launch', main: true, lat: 61.2, lon: 10.0 },
    { site: 'nabo', siteName: 'Nabo', kind: 'launch', main: true, lat: 61.03, lon: 10.0, url: 'https://example.invalid/nabo' },
  ];
  // Standard 500 m: bare starten stasjonen står på, ikke naboen 3,3 km unna
  assert.deepEqual(launchesNear(sites, 61.0, 10.0), [{ id: 'provefjell', name: 'Prøvefjell', lat: 61.0, lon: 10.0, elevation_m: 520, distance_km: 0 }]);
  assert.deepEqual(launchesNear(sites, 61.0, 10.0, 5).map((x) => [x.id, x.distance_km]), [['provefjell', 0], ['nabo', 3.3]]);
  // En stasjon i dalen rett under starten hører ikke til den
  assert.deepEqual(launchesNear(sites, 61.0, 10.0, undefined, 300), []);
  assert.equal(launchesNear(sites, 61.0, 10.0, undefined, 450).length, 1);
  // Uten kjent høyde på starten avgjør avstanden alene
  assert.deepEqual(launchesNear(sites, 61.03, 10.0, undefined, 10).map((x) => x.id), ['nabo']);
  assert.equal(launchesNear(sites, 61.0, 10.0, 15).length, 2);
  assert.throws(() => launchesNear(sites, 61, 10, 50), RangeError);
  assert.throws(() => launchesNear(sites, 'x', 10), RangeError);
});
