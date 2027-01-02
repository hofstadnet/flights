// Været nå på stedssiden (src/sitewx.js), med oppdiktede stasjoner og kameraer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trimNow, trimTakeoffNow, whoOf, trimSitesNow, siteWxRoutes, trimFit, trimTrack, placeOf } from '../../src/sitewx.js';

const NOW = Date.UTC(2026, 11, 27, 12, 0, 0);
const iso = (minAgo) => new Date(NOW - minAgo * 60e3).toISOString();
const st = (id, extra = {}) => ({ id, number: 7, name: 'Prøvetoppen ' + id, visibility: 'all', distance_km: 1.24, elevation_m: 540, credit: 'Testkilden',
  credit_url: 'https://example.invalid/kilde', latest: { time: iso(5), wind_ms: 4.2, gust_ms: 6.1, dir_deg: 225, temp_c: -3.4, rh_pct: 80 }, ...extra });
const h = {
  json: (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } }),
  err: (status, message) => new Response(JSON.stringify({ error: message }), { status }),
};

test('bare ferske, åpne stasjoner, høyst tre, og bare kameraene ved stasjonene på starten, én gang', () => {
  const cam = { id: 'kam-1', name: 'Mot nord', mode: 'image', image: '/api/v1/cameras/kam-1/image', page_url: null };
  const r = trimNow([
    st('a', { distance_km: 0.2, cameras: [cam, { id: 'kam-2', name: 'Bare lenke', mode: 'link', page_url: 'https://example.invalid/kam' }, { ...cam, id: 'kam-5', near_m: 900 }] }),
    st('b', { visibility: 'vip' }),
    st('c', { latest: { time: iso(4 * 60), wind_ms: 3 } }),
    st('d', { cameras: [cam, { ...cam, id: 'kam-9', name: 'Veien 1,2 km unna' }] }), st('e'), st('f'),
  ], NOW);
  assert.deepEqual(r.stations.map((s) => s.id), ['a', 'd', 'e']);
  assert.deepEqual(r.stations[0], { id: 'a', no: 7, name: 'Prøvetoppen a', km: 0.2, masl: 540, time: iso(5), wind_ms: 4.2, gust_ms: 6.1, dir_deg: 225,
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

test('flystedet: Været velger stasjoner og kameraer etter hvem som spør, og isingen følger målingen', async () => {
  const calls = [];
  const answer = { v: 1, stations: [
    { id: 'privat-9', number: 3, name: 'Toppen (A)', kind: 'private', distance_km: 0.1, elevation_m: 540, on_start: true, credit: 'Eier Testesen',
      latest: { time: iso(5), wind_ms: 0, gust_ms: 0, dir_deg: null, temp_c: -4, quality: ['icing', 'calm_cold', 'ukjent'] } },
    { id: 'dal-1', number: 4, name: 'Dalen', kind: 'official', distance_km: 2.1, elevation_m: 50, on_start: false, credit: 'Åpen kilde',
      latest: { time: iso(5), wind_ms: 2.1, gust_ms: 3, dir_deg: 200, temp_c: -1, quality: [] } },
    { id: 'gammel', number: 5, name: 'Gammel', kind: 'road', distance_km: 3, elevation_m: 50, on_start: false, credit: null,
      latest: { time: iso(5 * 60), wind_ms: 2, gust_ms: 3, dir_deg: 200, temp_c: -1, quality: [] } },
  ], cameras: [
    { id: 'vei-4', name: 'Veien mot byen', credit: 'Veikilden', view: 'Ser mot toppen', linked: true, on_start: false },
    { id: 'kam-1', name: 'Toppen mot nord', credit: null, view: null, linked: false, on_start: true },
    { id: '../x', name: 'Ugyldig', view: null },
  ] };
  const env = { WX: { takeoffNow: async (...a) => { calls.push(a); return answer; }, stationsNear: async () => { throw new Error('skal ikke brukes'); } } };
  const who = whoOf({ rights: ['private', 5], deny: ['station:9'] }, false);
  const r = await (await siteWxRoutes(env, '/sitewx', new URL('https://example.invalid/api/sitewx?lat=68.803891&lon=16.36667&site=toppen&ele=563'), h, NOW, who)).json();
  assert.deepEqual(calls, [['toppen', { lat: 68.8039, lon: 16.3667, elevation_m: 563 }, { owner: false, rights: ['private'], deny: ['station:9'] }]]);
  assert.deepEqual(r.stations.map((s) => [s.id, s.on, s.quality]), [['privat-9', true, ['icing', 'calm_cold']], ['dal-1', false, []]]);
  assert.equal(r.stations[0].credit, null, 'ingen eier for private stasjoner');
  assert.deepEqual(r.cameras, [
    { id: 'vei-4', name: 'Veien mot byen', image: 'api/sitewx/cam/vei-4', view: 'Ser mot toppen', on: false, linked: true, credit: 'Veikilden', credit_url: null },
    { id: 'kam-1', name: 'Toppen mot nord', image: 'api/sitewx/cam/kam-1', view: null, on: true, linked: false, credit: null, credit_url: null },
  ]);
  assert.deepEqual(whoOf({ rights: ['private'] }, true), { owner: true });
  assert.deepEqual(trimTakeoffNow(null, NOW), { stations: [], cameras: [] });
  const down = await siteWxRoutes({ WX: { takeoffNow: async () => { throw new Error('nede'); } } }, '/sitewx', new URL('https://example.invalid/api/sitewx?lat=1&lon=1&site=toppen'), h, NOW);
  assert.deepEqual(await down.json(), { down: true });
});

test('kamerabildet spør Været med hvem som ser på', async () => {
  const seen = [];
  const env = { WX: { cameraImage: async (id, who) => { seen.push(who); return { type: 'image/jpeg', body: new Uint8Array([1]).buffer, at: null }; } } };
  await siteWxRoutes(env, '/sitewx/cam/kam-1', null, h, NOW, { owner: false, rights: ['private'], deny: [] });
  assert.deepEqual(seen, [{ owner: false, rights: ['private'], deny: [] }]);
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

// «Kan det passe nå?» (GET /api/sitewx/fit): bare id-en til stedet går til Været, og bare kjente koder og tall kommer tilbake
const FIT = { v: 1, takeoff: 'provetoppen', generated: '2026-07-01T04:00:00Z', issued: '2026-07-01T03:30:00Z', elevation_m: 500, sectors: [],
  limits: { WIND_MAX: 6, GUST_MAX: 8, GUST_HARD: 10, RAIN_MM: 0.2, BASE_MARGIN: 200, X: 1 }, day_hours: [10, 18], span_h: 48,
  hours: [{ valid: '2026-07-01T09:00:00Z', state: 'yes', share: 1, models: 2, wind_ms: 3, gust_ms: 6, dir_deg: 230, why: null },
    { valid: '2026-07-01T10:00:00Z', state: 'maybe', share: 0.5, models: 2, wind_ms: 3, gust_ms: 9, dir_deg: 230, why: '<b>gust</b>' },
    { valid: 'i morgen', state: 'yes' }],
  verdict: { state: 'yes', from: '2026-07-01T08:00:00Z', to: '2026-07-01T11:00:00Z', reason: null, windows: [{ from: '2026-07-01T08:00:00Z', to: '2026-07-01T11:00:00Z', state: 'yes' }, { from: 'x', to: 'y', state: 'yes' }] } };

test('svaret fra Været kontrolleres: ukjente koder, tider og felt faller bort', () => {
  const r = trimFit(FIT);
  assert.equal(r.hours.length, 2);
  assert.equal(r.hours[1].why, null, 'ukjent grunn');
  assert.equal(r.verdict.windows.length, 1);
  assert.deepEqual(Object.keys(r.limits).sort(), ['BASE_MARGIN', 'GUST_HARD', 'GUST_MAX', 'GUST_SPREAD', 'RAIN_MM', 'WIND_MAX']);
  assert.equal(trimFit(null), null);
  assert.equal(trimFit({ ...FIT, verdict: { state: 'trygt' } }), null);
});

test('API-et sender bare stedet til Været og sier fra når det ikke svarer', async () => {
  const asked = [];
  const env = { WX: { takeoffFit: async (id) => { asked.push(id); return FIT; } } };
  const url = (q) => new URL('https://x.example.invalid/api/sitewx/fit?' + q);
  const r = await siteWxRoutes(env, '/sitewx/fit', url('site=provetoppen'), h);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).fit.verdict.state, 'yes');
  assert.deepEqual(asked, ['provetoppen']);
  assert.equal((await siteWxRoutes(env, '/sitewx/fit', url('site=../x'), h)).status, 400);
  assert.deepEqual(await (await siteWxRoutes({ WX: { takeoffFit: async () => { throw new Error('nede'); } } }, '/sitewx/fit', url('site=a'), h)).json(), { down: true });
  assert.deepEqual(await (await siteWxRoutes({}, '/sitewx/fit', url('site=a'), h)).json(), { down: true });
  assert.deepEqual(await (await siteWxRoutes({ WX: { takeoffFit: async () => null } }, '/sitewx/fit', url('site=a'), h)).json(), { fit: null });
});

test('trimTrack: bare tallene per ledetid og svar går videre', () => {
  const cell = { days: 5, measured: 4, windy: 1, flown: 2, extra: 'x' };
  const r = trimTrack({ since: '2026-12-30', windy_ms: 8, gusty_ms: 12, leads: { 1: { yes: cell, maybe: { days: -1 }, no: {} }, 0: null }, x: 'y' });
  assert.deepEqual(r.leads['1'].yes, { days: 5, measured: 4, windy: 1, flown: 2 });
  assert.deepEqual(r.leads['1'].maybe, { days: 0, measured: 0, windy: 0, flown: 0 });
  assert.deepEqual(r.leads['0'].no, { days: 0, measured: 0, windy: 0, flown: 0 });
  assert.equal(r.x, undefined);
  assert.equal(trimTrack(null), null);
  assert.equal(trimFit(FIT).track, null, 'uten track fra Været');
});

test('eget startsted: posisjonen rundes, retningene kontrolleres, og svaret går gjennom trimFit', async () => {
  const q = (s) => new URL('https://example.invalid/api/sitewx/fit?' + s).searchParams;
  assert.deepEqual(placeOf(q('lat=61.123456&lon=10.98765&ele=612.4&sec=200-280,337-22')), { lat: 61.1235, lon: 10.9877, elevation_m: 612,
    sectors: [{ from: 200, to: 280, quality: 'good' }, { from: 337, to: 22, quality: 'good' }] });
  assert.equal(placeOf(q('lat=61&lon=10')), null, 'uten retninger');
  assert.equal(placeOf(q('lat=61&lon=10&sec=1-999')), null);
  assert.equal(placeOf(q('lat=61&lon=10&sec=1-20&ele=x')), null);
  assert.equal(placeOf(q('lat=91&lon=10&sec=1-20')), null);
  let got = null;
  const env = { WX: { positionFit: async (p) => { got = p; return { ...FIT, takeoff: null, near_km: 3.21 }; } } };
  const r = await siteWxRoutes(env, '/sitewx/fit', new URL('https://example.invalid/api/sitewx/fit?lat=61&lon=10&sec=200-280'), h, NOW);
  const body = await r.json();
  assert.equal(body.fit.near_km, 3.2);
  assert.deepEqual(got, { lat: 61, lon: 10, elevation_m: null, sectors: [{ from: 200, to: 280, quality: 'good' }] });
  assert.equal((await siteWxRoutes(env, '/sitewx/fit', new URL('https://example.invalid/api/sitewx/fit?lat=61&lon=10'), h, NOW)).status, 400);
  const down = await siteWxRoutes({ WX: {} }, '/sitewx/fit', new URL('https://example.invalid/api/sitewx/fit?lat=61&lon=10&sec=1-20'), h, NOW);
  assert.deepEqual(await down.json(), { down: true });
});

test('kan det passe nå for mange flysteder: bare stedene vi spurte om og gyldige verdier, og Været nede', async () => {
  const r = { v: 1, generated: '2026-07-01T08:00:00Z', sites: [
    { takeoff: 'provestart', now: 'yes', state: 'yes', from: '2026-07-01T09:00:00Z', to: '2026-07-01T14:00:00Z', issued: '2026-07-01T06:00:00Z' },
    { takeoff: 'annet', now: 'yes', state: 'yes', from: null, to: null, issued: '2026-07-01T06:00:00Z' },
    { takeoff: 'rart', now: 'trygt', state: 'yes', from: null, to: null, issued: '2026-07-01T06:00:00Z' },
  ] };
  assert.deepEqual(trimSitesNow(r, ['provestart', 'rart']), { provestart: { now: 'yes', state: 'yes', from: '2026-07-01T09:00:00Z', to: '2026-07-01T14:00:00Z' } });
  assert.deepEqual(trimSitesNow(null, ['x']), {});
  let asked = null;
  const env = { WX: { takeoffsNow: async (ids) => { asked = ids; return r; } } };
  const ok = await siteWxRoutes(env, '/sitewx/now', new URL('https://example.invalid/api/sitewx/now?sites=provestart,../x,provestart'), h, NOW);
  assert.deepEqual(asked, ['provestart']);
  assert.deepEqual(Object.keys((await ok.json()).sites), ['provestart']);
  assert.equal((await siteWxRoutes(env, '/sitewx/now', new URL('https://example.invalid/api/sitewx/now?sites='), h, NOW)).status, 400);
  const down = await siteWxRoutes({ WX: { takeoffsNow: async () => { throw new Error('nede'); } } }, '/sitewx/now', new URL('https://example.invalid/api/sitewx/now?sites=a'), h, NOW);
  assert.deepEqual(await down.json(), { down: true });
});

test('retningsringen kommer ferdig regnet fra Været, og ukjente verdier stoppes', () => {
  const l = { time: iso(5), wind_ms: 2.1, gust_ms: 3, dir_deg: 200, temp_c: -1, quality: [] };
  const r = trimTakeoffNow({ stations: [
    { id: 'dal-1', name: 'Dalen', kind: 'official', distance_km: 2, latest: l, tone: 'ok', fit: 'Rett inn', flag: null,
      sectors: [{ from: 180, to: 240, q: 'good' }, { from: 240, to: 260, q: 'marginal' }, { from: 'x', to: 10 }, { from: 400, to: 10 }] },
    { id: 'gml', name: 'Eldre svar', kind: 'road', distance_km: 3, latest: l },
    { id: 'rar', name: 'Rar', kind: 'road', distance_km: 4, latest: l, tone: 'grønn', fit: '<b>', flag: 'Mulig ising', sectors: 'feil' },
  ] }, NOW);
  assert.deepEqual(r.stations.map(({ sectors, tone, fit, flag }) => ({ sectors, tone, fit, flag })), [
    { sectors: [{ from: 180, to: 240, q: 'good' }, { from: 240, to: 260, q: 'marginal' }], tone: 'ok', fit: 'Rett inn', flag: null },
    { sectors: null, tone: null, fit: null, flag: null },
    { sectors: null, tone: null, fit: null, flag: 'Mulig ising' },
  ]);
});
