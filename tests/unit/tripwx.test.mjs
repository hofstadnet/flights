// Været før og under turen (src/tripwx.js og public/js/tripwx.js), med oppdiktede stasjoner og timer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trimTrip, windowOf, tripWxRoute } from '../../src/tripwx.js';
import '../../public/js/tripwx.js';

const TO = Date.UTC(2025, 5, 1, 12, 20), LD = Date.UTC(2025, 5, 1, 13, 40);
const hourIso = (h) => new Date(Date.UTC(2025, 5, 1, h)).toISOString();
const hr = (h, w, d, g = null, extra = {}) => ({ station: 'x', time: hourIso(h), wind_ms: w, gust_ms: g, dir_deg: d, temp_c: 10, dewpoint_c: 4, precip_mm: 0, n: 6, quality: [], ...extra });
const st = (id, km, masl, extra = {}) => ({ id, number: 3, name: 'Prøvetoppen ' + id, visibility: 'all', distance_km: km, elevation_m: masl, credit: 'Testkilden', credit_url: 'https://example.invalid/kilde', ...extra });
const h = {
  json: (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } }),
  err: (status, message) => new Response(JSON.stringify({ error: message }), { status }),
};
const url = (q) => new URL('https://example.invalid/api/tripwx?' + new URLSearchParams(q));

test('tidsrommet er fra timen tre timer før avgang til timen etter landing', () => {
  const w = windowOf(TO, LD);
  assert.equal(new Date(w.from * 1000).toISOString(), hourIso(9));
  assert.equal(new Date(w.to * 1000).toISOString(), hourIso(14));
});

test('høyst tre åpne stasjoner med målinger, og en på høyde med startstedet tas med', () => {
  const win = windowOf(TO, LD);
  const list = [st('a', 1, 40), st('b', 2, 50, { visibility: 'vip' }), st('c', 3, 60), st('d', 4, 70), st('e', 5, 80), st('f', 9, 900), st('g', 1, 10)];
  const hours = { a: [hr(10, 2, 180), hr(12, 4, 225, 7)], b: [hr(10, 2, 180), hr(11, 2, 180)], c: [hr(11, 1, 90), hr(12, 1, 90)],
    d: [hr(12, 3, 200), hr(13, 3, 200)], e: [hr(12, 3, 200), hr(13, 3, 200)], f: [hr(12, 6, 250), hr(13, 7, 250)],
    g: [hr(12, 5, 200)] }; // g har bare én time
  const r = trimTrip(list, hours, win, 880);
  assert.deepEqual(r.map((s) => s.id), ['a', 'c', 'f']);
  assert.equal(r[2].level, true);
  assert.equal(r[0].level, false);
  assert.deepEqual(r[0].hours[1], { t: hourIso(12), w: 4, g: 7, d: 225, temp: 10, td: 4, p: 0 });
  assert.equal(r[0].credit_url, 'https://example.invalid/kilde');
  // Uten høyde: de tre nærmeste
  assert.deepEqual(trimTrip(list, hours, win).map((s) => s.id), ['a', 'c', 'd']);
});

test('timer utenfor tidsrommet og uten vind og temperatur tas ikke med, og ugyldige svar gir tom liste', () => {
  const win = windowOf(TO, LD);
  const r = trimTrip([st('a', 1, 40)], { a: [hr(3, 2, 180), hr(10, 2, 180), hr(11, null, null, null, { temp_c: null }), hr(12, 3, 190)] }, win);
  assert.deepEqual(r[0].hours.map((x) => x.t), [hourIso(10), hourIso(12)]);
  assert.deepEqual(trimTrip(null, null, win), []);
  assert.deepEqual(trimTrip([st('a', 1, 40, { credit_url: 'javascript:alert(1)' })], { a: [hr(10, 1, 1), hr(11, 1, 1)] }, win)[0].credit_url, null);
});

test('API-et: bare posisjon og tidsrom til værtjenesten, og feil gir «down»', async () => {
  const calls = [];
  const env = { WX: {
    stationsNear: async (lat, lon, km) => { calls.push(['near', lat, lon, km]); return [st('a', 1, 40), st('b', 2, 50, { visibility: 'owner' })]; },
    hours: async (ids, from, to) => { calls.push(['hours', ids, from, to]); return { a: [hr(10, 2, 180), hr(12, 4, 225)] }; },
  } };
  const res = await tripWxRoute(env, url({ lat: '61.12345', lon: '10.5', from: new Date(TO).toISOString(), to: new Date(LD).toISOString() }), h, Date.UTC(2026, 0, 1));
  const j = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(j.stations.map((s) => s.id), ['a']);
  assert.deepEqual(calls[0], ['near', 61.123, 10.5, 20]);
  assert.deepEqual(calls[1][1], ['a']); // stasjoner bare eieren ser, spørres ikke etter
  const bad = async (q) => (await tripWxRoute(env, url(q), h, Date.UTC(2026, 0, 1))).status;
  assert.equal(await bad({ lat: 'x', lon: '1', from: hourIso(10), to: hourIso(11) }), 400);
  assert.equal(await bad({ lat: '61', lon: '10', from: hourIso(12), to: hourIso(10) }), 400);
  assert.equal(await bad({ lat: '61', lon: '10', from: '2010-01-01T10:00:00Z', to: '2010-01-01T11:00:00Z' }), 400);
  assert.equal(await bad({ lat: '61', lon: '10', from: hourIso(0), to: new Date(Date.UTC(2025, 5, 1, 13)).toISOString() }), 400); // over 12 timer
  const down = await (await tripWxRoute({ WX: { stationsNear: async () => { throw new Error('nede'); }, hours: async () => ({}) } },
    url({ lat: '61', lon: '10', from: hourIso(10), to: hourIso(11) }), h, Date.UTC(2026, 0, 1))).json();
  assert.deepEqual(down.stations, []);
  assert.equal(down.down, true);
});

test('oppsummeringen: vinden ved avgang, timene før og under turen', () => {
  const s = { hours: [
    { t: hourIso(9), w: 1.8, g: 3, d: 170 }, { t: hourIso(10), w: 2.5, g: 4, d: 190 }, { t: hourIso(12), w: 4.2, g: 9, d: 230 },
    { t: hourIso(13), w: 5.1, g: 8.4, d: 235 }, { t: hourIso(14), w: 7, g: 12, d: 240 },
  ] };
  assert.deepEqual(TripWx.rows(s, TO, LD).map((r) => r.when), ['før', 'før', 'avgang', 'landing', 'etter']);
  const x = TripWx.summary(s, TO, LD);
  assert.equal(x.at.w, 4.2);
  assert.equal(x.before.w, 1.8);
  assert.equal(x.trend, 'økte');
  assert.deepEqual(x.turned, ['S', 'SV']);
  assert.equal(x.maxW, 5.1); // timen etter landing regnes ikke med
  assert.equal(x.maxG, 9);
  assert.equal(x.spread, 4.8);
  // Uten måling ved avgang: ingen oppsummering
  assert.equal(TripWx.summary({ hours: [{ t: hourIso(9), w: 2, d: 180 }] }, TO, LD), null);
  // Nesten stille: retningen regnes ikke som dreiing
  const calm = TripWx.summary({ hours: [{ t: hourIso(9), w: 0.5, d: 0 }, { t: hourIso(12), w: 0.8, d: 180 }] }, TO, LD);
  assert.equal(calm.trend, 'jevn');
  assert.equal(calm.turned, null);
});
