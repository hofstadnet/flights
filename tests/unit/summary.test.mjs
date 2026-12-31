// Nøkkeltallene på en tur (public/js/summary.js) og XC-poengene (public/js/analysis.js) mot oppdiktede fasitturer:
// en rett linje, en FAI-trekant og en flat trekant med kjente lengder. Fasiten er regnet for hånd fra geometrien.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
await import('../../public/js/analysis.js');
await import('../../public/js/summary.js');
const { Analysis, Summary } = globalThis;

const lat0 = 60, lon0 = 10, k = Math.cos((lat0 * Math.PI) / 180), T0 = Date.parse('2025-07-15T10:00:00Z');
// Et spor som står i ett minutt, flyr beina (meter øst og nord) i 10 m/s med jevn synk, og står ett minutt etter landing.
// circle: sekunder med sirkling og 1,5 m/s stig før beina.
function track(legs, { circle = 0, alt0 = 1500 } = {}) {
  const points = [];
  let x = 0, y = 0, t = T0, alt = alt0;
  const push = () => points.push({ t, lat: lat0 + y / 111320, lon: lon0 + x / (111320 * k), gps: Math.round(alt), baro: null });
  for (let i = 0; i < 60; i++) { push(); t += 1000; }
  for (let i = 0; i < circle; i++) { const a = (i / 20) * 2 * Math.PI; x = 50 * Math.sin(a); y = 50 - 50 * Math.cos(a); alt += 1.5; push(); t += 1000; }
  for (const [dx, dy] of legs) {
    const n = Math.round(Math.hypot(dx, dy) / 10);
    for (let i = 0; i < n; i++) { x += dx / n; y += dy / n; alt -= 0.3; push(); t += 1000; }
  }
  for (let i = 0; i < 60; i++) { push(); t += 1000; }
  return { points, meta: {}, format: 'IGC' };
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} skulle vært ${b} ± ${tol}`);

test('XC: rett linje på 20 km gir fri flyging på 20 km, 20 poeng hos XContest og 30 hos Leonardo', () => {
  const s = Analysis.analyze(track([[20000, 0]])).score;
  assert.equal(s.best.key, 'free');
  near(s.best.km, 20, 0.1, 'km');
  near(s.best.points, s.best.km * 1.0, 1e-9, 'XContest');
  near(s.rules.leonardo.best.points, s.best.km * 1.5, 1e-9, 'Leonardo');
});

test('XC: likesidet trekant på 3 × 10 km tilbake til start gir FAI-trekant med faktor 1,4 og 2,0', () => {
  const s = Analysis.analyze(track([[10000, 0], [-5000, 8660], [-5000, -8660]])).score;
  assert.equal(s.best.key, 'fai');
  near(s.best.km, 30, 0.3, 'km (omkrets minus lukking)');
  near(s.best.points, s.best.km * 1.4, 1e-9, 'XContest');
  assert.equal(s.rules.leonardo.best.key, 'fai');
  near(s.rules.leonardo.best.points, s.best.km * 2.0, 1e-9, 'Leonardo');
  assert.ok(s.best.closing < 0.5, 'lukket');
});

test('XC: trekant med et kort bein (under 28 %) er flat, og gir mer enn fri flyging med faktor 1,2', () => {
  const s = Analysis.analyze(track([[20000, 0], [-10000, 3000], [-10000, -3000]])).score;
  assert.equal(s.best.key, 'flat');
  near(s.best.km, 20 + 2 * Math.hypot(10000, 3000) / 1000, 0.4, 'km');
  near(s.best.points, s.best.km * 1.2, 1e-9, 'XContest');
  assert.ok(s.all.every((r) => r.key !== 'fai' || r.km < s.best.km - 5), 'en FAI-trekant her er mye kortere');
});

test('summarize: tallene som lagres, med versjon, start, landing og termikk', () => {
  const an = Analysis.analyze(track([[5000, 0]], { circle: 600 }));
  const s = Summary.summarize(an);
  assert.equal(s.v, Summary.STATS_VERSION);
  assert.deepEqual(s.score, { type: an.score.best.type, key: an.score.best.key, km: an.score.best.km, points: an.score.best.points, leonardo: an.score.rules.leonardo.best.points,
    kms: Object.fromEntries(an.score.all.map((x) => [x.key, +x.km.toFixed(2)])) });
  near(s.trackLength, an.trackLength, 1e-9, 'sporlengde');
  assert.ok(s.trackLength > 5000 && s.trackLength < 5000 + 600 * 16 + 500, 'sporlengden er sirklingen og glidet');
  near(s.maxAlt, 1500 + 900, 15, 'makshøyde etter 600 s med 1,5 m/s');
  near(s.takeoffAlt, 1500, 15, 'starthøyde');
  assert.ok(s.thermals >= 1 && s.th.length >= 1, 'termikken er med');
  const [lat, lon, avg, gain] = s.th[0];
  near(lat, 60, 0.01, 'termikkens breddegrad'); near(lon, 10, 0.01, 'termikkens lengdegrad');
  near(avg, 1.5, 0.3, 'snittstig'); assert.ok(gain > 600, 'høydevinning ' + gain);
  assert.equal(s.to.length, 4, 'startpunkt med høyde og retning');
  near(s.to[0], 60, 0.01, 'start'); near(s.ld[1], 10 + 5000 / (111320 * k), 0.01, 'landing');
  assert.deepEqual([s.hike.gain, s.hike.d], [0, 0], 'stod stille før start: ingen gåtur (isHike i js/app/common.js krever 100 m og 300 m)');
  assert.ok(s.thermalSec > 400 && s.thermalSec <= 620, 'tid i termikk ' + s.thermalSec);
});

test('summarize: gåtur før start gir stigning, strekning og tid', () => {
  // 15 minutter gange opp 300 m før start
  const t = track([[5000, 0]], { alt0: 1500 });
  const walk = Array.from({ length: 900 }, (_, i) => ({ t: T0 - (900 - i) * 1000, lat: lat0 - 0.01 + (0.01 * i) / 900, lon: lon0, gps: Math.round(1200 + i / 3), baro: null }));
  const s = Summary.summarize(Analysis.analyze({ ...t, points: [...walk, ...t.points] }));
  assert.ok(s.hike, 'gåturen er med');
  near(s.hike.gain, 300, 20, 'stigning'); near(s.hike.d, 1113, 60, 'strekning (0,01 grad nord)'); near(s.hike.sec, 960, 70, 'tid');
});
