import { test } from 'node:test';
import assert from 'node:assert/strict';
import { airspaceRoute, airspaceGeo, notamsRoute, contactsRoute, unitsRoute, toTask, Airspace } from '../../src/airspace.js';

// Oppdiktede soner i formatet til luftromstjenesten: en TMA fra 1372 m over et kvadrat, en CTR fra bakken i midten,
// og et fareområde ved siden av
const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const lim = (value, unit = 'FT', ref = 'MSL') => ({ value, unit, ref });
const zone = (id, name, type, cls, lo, hi, poly, extra = {}) => ({ id, country: 'NO', name, type, typeLabel: type, cls, lower: lim(Math.round(lo / 0.3048)), upper: lim(Math.round(hi / 0.3048)), lo, hi, loGnd: false, hiGnd: false, byNotam: false, onRequest: false, onDemand: false, activity: null, poly, bb: [poly[0][0], poly[0][1], poly[2][0], poly[2][1]], ...extra });
const ZONES = [
  zone('t', 'Prøve TMA', 'TMA', 'C', 1372, 2895, sq(10, 60, 11, 61)),
  zone('c', 'Prøve CTR', 'CTR', 'D', 0, 762, sq(10.4, 60.4, 10.6, 60.6), { loGnd: true }),
  zone('d', 'EN-D999 Prøve', 'D', null, 0, 3000, sq(11, 60, 11.2, 60.2), { byNotam: true, check: { about: 'lo', other: 100 }, aip: { edition: 'e1', changed: ['omriss'] } }),
];
const META = { ok: true, at: 1000, credit: { label: 'Testkilden', href: 'https://kilde.example.invalid/' }, notice: 'AIP og NOTAM gjelder.', maxBox: 8 };

// Bindingen til tjenesten og et mellomlager som Cache API
function service({ down = false } = {}) {
  const calls = [];
  return {
    calls,
    async zones(a) { calls.push(['zones', a]); if (down) throw new Error('nede'); if (a.bbox[2] - a.bbox[0] > 8) return { ok: false, error: 'bbox kan være høyst 8 grader hver vei' }; return { ...META, zones: ZONES.filter((z) => z.lo <= (a.maxLo ?? 1e9)) }; },
    async at(p) { calls.push(['at', p]); if (down) throw new Error('nede'); const zs = Airspace.zonesAt(ZONES.map(toTask), p.lat, p.lon); return { ...META, zones: ZONES.filter((z) => zs.some((x) => x.name === z.name)).map(({ poly, bb, ...z }) => z), ceiling: { m: 1372, gnd: false, name: 'Prøve TMA', type: 'TMA', cls: 'C', id: 't' } }; },
  };
}
function cacheStore() {
  const m = new Map();
  return { default: { async put(req, res) { m.set(req.url, await res.text()); }, async match(req) { return m.has(req.url) ? new Response(m.get(req.url)) : undefined; } } };
}
const h = { json: (x) => x, err: (s, e) => ({ status: s, error: e }) };
const u = (q) => new URL('https://x/api/airspace' + q);

test('sonene fra tjenesten gjøres om til formatet for oppgavene, og taket regnes som før', () => {
  const z = ZONES.map(toTask);
  assert.deepEqual(z.map((x) => x.cls), ['C', 'D', 'Q']);
  assert.deepEqual(Airspace.ceilingAt(z, 60.2, 10.2), { ceiling: 1372, name: 'Prøve TMA', cls: 'C' });
  assert.deepEqual(Airspace.ceilingAt(z, 60.5, 10.5), { ceiling: 0, name: 'Prøve CTR', cls: 'D' });
  assert.equal(Airspace.ceilingAt(z, 59, 10.5), null);
  const r = Airspace.alongRoute(z, [{ lat: 60.1, lon: 10.8 }, { lat: 60.1, lon: 11.1 }]);
  assert.equal(r.ceiling.name, 'Prøve TMA');
  assert.deepEqual(r.other.map((o) => o.kind), ['fareområde']);
});

test('oppgavene og punktet får sonene, krediteringen og tidspunktet fra tjenesten', async () => {
  const s = service(), opts = { caches: cacheStore() };
  const b = await airspaceRoute({ AIRSPACE: s }, u('/zones?bbox=10.3,60.3,10.7,60.7'), h, opts);
  assert.equal(b.at, 1000);
  assert.equal(b.stale, false);
  assert.equal(b.credit.label, 'Testkilden');
  assert.match(b.notice, /NOTAM/);
  assert.deepEqual(b.zones.map((z) => z.name), ['Prøve TMA', 'Prøve CTR', 'EN-D999 Prøve']);
  const p = await airspaceRoute({ AIRSPACE: s }, u('/zones?lat=60.2&lon=10.2'), h, opts);
  assert.deepEqual(p.ceiling, { ceiling: 1372, gnd: false, name: 'Prøve TMA', cls: 'C' });
  assert.equal((await airspaceRoute({ AIRSPACE: s }, u('/zones?bbox=0,0,20,10'), h, opts)).status, 400);
  assert.equal((await airspaceRoute({ AIRSPACE: s }, u('/zones'), h, opts)).status, 400);
});

test('kartene får GeoJSON med grensene slik AIP skriver dem, uten soner over 6000 m', async () => {
  const s = service();
  const g = await airspaceGeo({ AIRSPACE: s }, u('?bbox=10,60,11.5,61'), h, { caches: cacheStore() });
  assert.equal(s.calls[0][1].maxLo, 6000);
  assert.equal(g.type, 'FeatureCollection');
  const d = g.features.find((f) => f.properties.name === 'EN-D999 Prøve');
  assert.equal(d.geometry.coordinates[0].length, 5, 'ringen er lukket');
  assert.deepEqual(d.properties.check, { about: 'lo', other: 100 });
  assert.equal(d.properties.byNotam, true);
  assert.deepEqual(d.properties.aip, { changed: ['omriss'] });
  assert.deepEqual(g.features[0].properties.lower, { value: 4501, unit: 'FT', ref: 'MSL' });
});

test('når tjenesten er nede, gis siste svar med tidspunktet, ellers at luftrommet mangler', async () => {
  const opts = { caches: cacheStore() };
  await airspaceGeo({ AIRSPACE: service() }, u('?bbox=10,60,11,61'), h, opts);
  const old = await airspaceGeo({ AIRSPACE: service({ down: true }) }, u('?bbox=10,60,11,61'), h, opts);
  assert.equal(old.stale, true);
  assert.equal(old.at, 1000);
  assert.equal(old.features.length, 3);
  const none = await airspaceGeo({ AIRSPACE: service({ down: true }) }, u('?bbox=12,60,13,61'), h, opts);
  assert.deepEqual([none.missing, none.features.length, none.at], [true, 0, null]);
  const nobind = await airspaceRoute({}, u('/zones?lat=1&lon=1'), h, opts);
  assert.equal(nobind.missing, true);
});

test('utganger like under taket i kontrollert luftrom merkes, men ikke de som sluttet langt under eller utenfor', () => {
  const z = ZONES.map(toTask);
  const th = [
    { s: 1, lat: 60.2, lon: 10.2, endAlt: 1300 }, // 72 m under TMA-en
    { s: 2, lat: 60.2, lon: 10.2, endAlt: 900 }, // langt under
    { s: 3, lat: 59.5, lon: 10.2, endAlt: 1350 }, // utenfor sonene
  ];
  const hits = Airspace.exitsAtCeiling(z, th);
  assert.deepEqual(hits.map((x) => [x.t.s, x.name, x.ceiling]), [[1, 'Prøve TMA', 1372]]);
  assert.equal(Airspace.exitsAtCeiling(z, [{ s: 4, lat: 60.2, lon: 10.2, endAlt: 1500 }]).length, 0);
});

test('soner som bare finnes i kontrollkilden, merkes i navnet til oppgavene og på kartet, med krediteringen for den', async () => {
  const x = zone('x-1', 'Bare der D', 'D', null, 0, 600, sq(12, 60, 12.2, 60.2), { unconfirmed: true, check: { about: 'only' } });
  assert.equal(toTask(x).name, 'Bare der D (ubekreftet, sjekk AIP)');
  const env = { AIRSPACE: { async zones() { return { ...META, controlCredit: { label: 'Kontrollen', href: 'https://kontroll.example.invalid/' }, zones: [x] }; } } };
  const g = await airspaceGeo(env, u('?bbox=11,59,13,61'), h, { caches: cacheStore() });
  assert.equal(g.features[0].properties.unconfirmed, true);
  assert.equal(g.controlCredit.label, 'Kontrollen');
});

// Funn fra en uavhengig gjennomgang: en rett linje på om lag 222 m over en 22 m bred sone ga ikke treff med prøvepunkter
test('ruta krysser en smal sone mellom punktene, berører et hjørne, og taket over bakken merkes', () => {
  const narrow = { name: 'Smal C', cls: 'C', lo: 1000, hi: 2000, poly: [[10.001, 59.99], [10.0014, 59.99], [10.0014, 60.01], [10.001, 60.01]] };
  const r = Airspace.alongRoute([narrow], [{ lat: 60, lon: 10 }, { lat: 60, lon: 10.004 }]);
  assert.equal(r.ceiling?.name, 'Smal C');
  const corner = { name: 'Hjørnet', cls: 'D', lo: 500, hi: 900, loGnd: true, poly: [[11, 61], [11.1, 61], [11.1, 61.1], [11, 61.1]] };
  const c = Airspace.alongRoute([corner], [{ lat: 60.9, lon: 10.9 }, { lat: 61, lon: 11 }]);
  assert.deepEqual(c.ceiling, { ceiling: 500, name: 'Hjørnet', cls: 'D', gnd: true });
  assert.equal(Airspace.alongRoute([corner], [{ lat: 60.9, lon: 10.9 }, { lat: 60.95, lon: 10.95 }]).ceiling, null);
});

test('dekningen fra tjenesten føres videre, og en eldre tjeneste uten feltet gir ukjent dekning', async () => {
  const env = { AIRSPACE: { async zones() { return { ...META, coverage: 'full', truncated: false, old: false, zones: [] }; } } };
  const full = await airspaceRoute(env, u('/zones?bbox=10,60,12,61'), h, { caches: cacheStore() });
  assert.equal(full.coverage, 'full');
  const legacy = await airspaceRoute({ AIRSPACE: service() }, u('/zones?bbox=10,60,12,61'), h, { caches: cacheStore() });
  assert.equal(legacy.coverage, 'unknown');
});

test('NOTAM: bare feltene siden trenger, og mangler de, sies det, aldri at det ikke finnes noen', async () => {
  const u = (q) => new URL('https://x.invalid/api/notams?' + q);
  const N = { id: 'n1', series: 'A', number: '0001/26', loc: 'XXBB', fir: 'XXAA', starts: Date.UTC(2026, 11, 26, 6), ends: null, estimated: false, text: 'OPPDIKTET', icao: 'A) XXBB', bb: [1, 1, 1, 1], qcode: 'QX' };
  let asked;
  const r = await notamsRoute({ AIRSPACE: { notams: async (a) => { asked = a; return { ok: true, available: true, updatedAt: Date.UTC(2026, 11, 26, 18), stale: false, credit: { label: 'Prøve', href: 'https://p.example.invalid/' }, notice: 'Merknad.', notams: [N] }; } } }, u('bbox=16,68,17,69'), h);
  assert.deepEqual(asked, { bbox: [16, 68, 17, 69] });
  assert.deepEqual(r.notams[0], { id: 'n1', number: 'A0001/26', loc: 'XXBB', fir: 'XXAA', starts: '2026-12-26T06:00:00Z', ends: null, estimated: false, schedule: null, lower: null, upper: null, text: 'OPPDIKTET' });
  assert.deepEqual([r.available, r.missing, r.updatedAt, r.credit.label], [true, false, '2026-12-26T18:00:00Z', 'Prøve']);
  const off = await notamsRoute({ AIRSPACE: { notams: async () => ({ ok: true, available: false, reason: 'bare testdata', notams: [N] }) } }, u('bbox=16,68,17,69'), h);
  assert.deepEqual([off.available, off.reason, off.notams.length], [false, 'bare testdata', 0]);
  const down = await notamsRoute({ AIRSPACE: { notams: async () => { throw new Error('nede'); } } }, u('bbox=16,68,17,69'), h);
  assert.equal(down.missing, true);
  assert.equal((await notamsRoute({}, u('bbox=0,0,20,20'), h)).status, 400);
});

// Telefonlista: oppdiktede enheter og numre fra tjenesten (RPC contacts og units)
const UNIT = { icao: 'XXTA', name: 'Prøve', type: 'TWR', phones: [{ text: '+47 00 00 00 01', tel: '+4700000001' }, { text: 'tull', tel: 'javascript:x' }], extra: [{ text: '+47 00 00 00 09', tel: '+4700000009', label: 'Oppgitt til klubben' }, { text: 'x', tel: 'nei' }], via: 'aip' };
const contactsSvc = (extra = {}) => ({
  async contacts(p) { return { ...META, coverage: 'full', km: p.km, contactNotice: 'Sjekk AIP.', sources: { NO: { edition: 'E1', at: 5, units: 1 } },
    contacts: [{ zone: { id: 'c', name: 'Prøve CTR', type: 'CTR', typeLabel: 'Kontrollsone', cls: 'D', lo: 0, hi: 762, loGnd: true }, inside: true, km: 0, country: 'NO', unit: UNIT },
      { zone: { id: 'z', name: 'Annen TIZ', type: 'TIZ', cls: 'G', lo: 0, hi: 300 }, inside: false, km: 4.2, country: 'NO', unit: null }] }; },
  async units() { return { ...META, contactNotice: 'Sjekk AIP.', sources: {}, units: [{ ...UNIT, zones: [{ name: 'Prøve CTR', type: 'CTR', poly: sq(10.4, 60.4, 10.6, 60.6) }] }], missing: [{ name: 'Annen TIZ', type: 'TIZ', poly: [] }] }; },
  ...extra,
});

test('hvem man ringer: numrene kommer fra tjenesten, og et nummer som mangler, sies å mangle', async () => {
  const env = { AIRSPACE: contactsSvc() };
  const r = await contactsRoute(env, new URL('https://x/api/airspace/contacts?lat=60.5&lon=10.5&km=15'), h, { caches: cacheStore() });
  assert.equal(r.contacts.length, 2);
  assert.deepEqual(r.contacts[0].unit.phones, [{ text: '+47 00 00 00 01', tel: '+4700000001' }]); // bare ekte numre
  assert.deepEqual(r.contacts[0].unit.extra, [{ text: '+47 00 00 00 09', tel: '+4700000009', label: 'Oppgitt til klubben' }]);
  assert.equal(r.contacts[1].unit, null);
  assert.equal(r.km, 15);
  assert.equal(r.sources.NO.edition, 'E1');
  assert.equal((await contactsRoute(env, new URL('https://x/api/airspace/contacts?lat=x'), h)).status, 400);
  const un = await unitsRoute(env, new URL('https://x/api/airspace/units'), h, { caches: cacheStore() });
  assert.deepEqual([un.units[0].name, un.units[0].zones[0].poly.length, un.missingZones[0].name], ['Prøve', 4, 'Annen TIZ']);
  assert.equal((await unitsRoute(env, new URL('https://x/api/airspace/units?country=xyz'), h)).status, 400);
  // En eldre tjeneste uten metodene: svaret sier at lista mangler
  const old = await contactsRoute({ AIRSPACE: {} }, new URL('https://x/api/airspace/contacts?lat=60&lon=10'), h, { caches: cacheStore() });
  assert.equal(old.missing, true);
});
