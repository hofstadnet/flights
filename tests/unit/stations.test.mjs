// Målt temperaturfall og skybase (src/stations.js): API-et mot en falsk værtjeneste. Stasjoner og tall er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stationsRoute, trimLapse } from '../../src/stations.js';

const h = { json: (x) => x, err: (s, msg) => ({ status: s, msg }) };
const urlOf = (q) => new URL('https://x/api/stations?' + new URLSearchParams(q));
const NOW = Date.UTC(2026, 6, 1, 12);
const low = { id: 'a', name: 'Dalbunn', masl: 200, km: 8.4, t: '2026-07-01T11:50:00Z', dewpoint_c: 7.5 };
const high = { id: 'b', name: 'Fjelltopp', masl: 1000, km: 12, t: '2026-07-01T11:50:00Z', dewpoint_c: null };

test('trimLapse tar bare med feltene i skjemaet', () => {
  const r = trimLapse({ time: '2026-07-01T12:00:00Z', low: { ...low, owner: 'x', lat: 1 }, high, base_station: low, lapse_c_per_km: 8.04,
    air: 'middels', base_m: 1437.6, extra: 'nei' });
  assert.deepEqual(Object.keys(r), ['time', 'low', 'high', 'base_station', 'lapse_c_per_km', 'air', 'base_m']);
  assert.deepEqual(Object.keys(r.low), ['id', 'name', 'masl', 'km', 't', 'dewpoint_c']);
  assert.equal(r.lapse_c_per_km, 8);
  assert.equal(r.base_m, 1438);
  assert.equal(r.high.dewpoint_c, null);
  assert.equal(trimLapse({ time: 't', air: 'ukjent' }).none, true);
  assert.equal(trimLapse({ time: 't', base_m: 900 }).base_m, 900);
  assert.equal(trimLapse(null).none, true);
});

test('GET /api/stations sender posisjon og tid til værtjenesten', async () => {
  const calls = [];
  const env = { WX: { lapse: async (lat, lon, at) => { calls.push([lat, lon, at]); return { time: at, low, high, base_station: low, lapse_c_per_km: 9.1, air: 'nesten tørradiabatisk', base_m: 1500 }; } } };
  const r = await stationsRoute(env, urlOf({ lat: '61.12345', lon: '10.4', at: '2026-06-30T13:00:00Z' }), h, NOW);
  assert.deepEqual(calls[0], [61.123, 10.4, '2026-06-30T13:00:00.000Z']);
  assert.equal(r.base_m, 1500);
  const now = await stationsRoute(env, urlOf({ lat: 61, lon: 10 }), h, NOW);
  assert.equal(now.time, new Date(NOW).toISOString());
  assert.equal((await stationsRoute(env, urlOf({ lat: 'x', lon: 10 }), h, NOW)).status, 400);
  assert.equal((await stationsRoute(env, urlOf({ lon: 10 }), h, NOW)).status, 400);
  assert.equal((await stationsRoute(env, urlOf({ lat: 61, lon: 10, at: '2099-01-01T00:00:00Z' }), h, NOW)).status, 400);
  assert.equal((await stationsRoute(env, urlOf({ lat: 61, lon: 10, at: '2010-01-01T00:00:00Z' }), h, NOW)).status, 400);
  assert.equal(calls.length, 2);
});

test('uten værtjenesten, eller når den feiler, er svaret tomt', async () => {
  assert.deepEqual(await stationsRoute({}, urlOf({ lat: 61, lon: 10 }), h, NOW), { none: true, down: true });
  const env = { WX: { lapse: async () => { throw new Error('nede'); } } };
  assert.deepEqual(await stationsRoute(env, urlOf({ lat: 61, lon: 10 }), h, NOW), { none: true, down: true });
  const none = { WX: { lapse: async () => ({ time: 't', none: true }) } };
  assert.deepEqual(await stationsRoute(none, urlOf({ lat: 61, lon: 10 }), h, NOW), { time: 't', none: true });
});
