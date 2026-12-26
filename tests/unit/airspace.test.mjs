import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refreshAirspace, airspaceRoute, KEY, Airspace } from '../../src/airspace.js';

// Oppdiktede soner: en TMA fra 1372 m over et kvadrat, en CTR fra bakken i midten, og et fareområde ved siden av
const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const feature = (name, cls, lo, hi, poly) => ({ type: 'Feature', properties: { name, class: cls, 'from (m amsl)': lo, 'to (m amsl)': hi }, geometry: { type: 'Polygon', coordinates: [poly] } });
const geo = (extra = 0) => ({ type: 'FeatureCollection', features: [
  feature('Prøve TMA', 'C', 1372, 2895, sq(10, 60, 11, 61)),
  feature('Prøve CTR', 'D', 0, 762, sq(10.4, 60.4, 10.6, 60.6)),
  feature('EN D999 Prøve', 'Q', 0, 3000, sq(11, 60, 11.2, 60.2)),
  ...Array.from({ length: extra }, (_, i) => feature('Fyll ' + i, 'G', 3000, 5000, sq(20 + i, 70, 20.5 + i, 70.5))),
] });

test('taket over et punkt er laveste nedre grense i kontrollert luftrom', () => {
  const z = Airspace.compact(geo());
  assert.deepEqual(Airspace.ceilingAt(z, 60.2, 10.2), { ceiling: 1372, name: 'Prøve TMA', cls: 'C' });
  assert.deepEqual(Airspace.ceilingAt(z, 60.5, 10.5), { ceiling: 0, name: 'Prøve CTR', cls: 'D' });
  assert.equal(Airspace.ceilingAt(z, 59, 10.5), null);
  // Fareområdet gir ikke tak, men står i lista langs ruta
  const r = Airspace.alongRoute(z, [{ lat: 60.1, lon: 10.8 }, { lat: 60.1, lon: 11.1 }]);
  assert.equal(r.ceiling.name, 'Prøve TMA');
  assert.deepEqual(r.other.map((o) => o.kind), ['fareområde']);
});

function bucket() {
  const m = new Map();
  return {
    m,
    async head(k) { const o = m.get(k); return o ? { customMetadata: o.meta } : null; },
    async get(k) { const o = m.get(k); return o ? { customMetadata: o.meta, text: async () => o.body, body: null } : null; },
    async put(k, body, opt) { m.set(k, { body, meta: opt.customMetadata }); },
  };
}
const fetcher = (body, ok = true) => async () => ({ ok, status: ok ? 200 : 500, text: async () => JSON.stringify(body) });
const h = { json: (x) => x, err: (s, e) => ({ status: s, error: e }) };

test('jobben henter én gang i døgnet, og et dårlig svar rører ikke kopien', async () => {
  const env = { TRACKS: bucket(), SOURCES: JSON.stringify({ server: { airspace: { zones: 'https://luftrom.example.invalid/sones.geojson' } } }) };
  assert.match(await refreshAirspace(env, { now: 1000, fetcher: fetcher(geo(60)) }), /63 soner/);
  assert.equal(await refreshAirspace(env, { now: 2000, fetcher: fetcher(geo(60)) }), 'fersk');
  await assert.rejects(refreshAirspace(env, { now: 2e8, fetcher: fetcher(geo(0)) }), /for få soner/);
  await assert.rejects(refreshAirspace(env, { now: 2e8, fetcher: fetcher({}, false) }), /svarte 500/);
  assert.equal(env.TRACKS.m.get(KEY).meta.at, '1000');
  const p = await airspaceRoute(env, new URL('https://x/api/airspace/zones?lat=60.2&lon=10.2'), h);
  assert.equal(p.ceiling.name, 'Prøve TMA');
  const b = await airspaceRoute(env, new URL('https://x/api/airspace/zones?bbox=10.3,60.3,10.7,60.7'), h);
  assert.deepEqual(b.zones.map((z) => z.name).sort(), ['Prøve CTR', 'Prøve TMA']);
  assert.equal((await airspaceRoute(env, new URL('https://x/api/airspace/zones?bbox=0,0,10,10'), h)).status, 400);
});

test('utganger like under taket i kontrollert luftrom merkes, men ikke de som sluttet langt under eller utenfor', () => {
  const z = Airspace.compact(geo());
  const th = [
    { s: 1, lat: 60.2, lon: 10.2, endAlt: 1300 }, // 72 m under TMA-en
    { s: 2, lat: 60.2, lon: 10.2, endAlt: 900 }, // langt under
    { s: 3, lat: 59.5, lon: 10.2, endAlt: 1350 }, // utenfor sonene
  ];
  const hits = Airspace.exitsAtCeiling(z, th);
  assert.deepEqual(hits.map((x) => [x.t.s, x.name, x.ceiling]), [[1, 'Prøve TMA', 1372]]);
  assert.equal(Airspace.exitsAtCeiling(z, [{ s: 4, lat: 60.2, lon: 10.2, endAlt: 1500 }]).length, 0); // over taket: klarert eller feil
});
