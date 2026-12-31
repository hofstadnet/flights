import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
await import('../../public/js/analysis.js');
const { Analysis } = globalThis;

// Oppdiktet tur, ett punkt i sekundet: står i ett minutt, sirkler opp, glir rett fram, lander og står igjen
function track() {
  const t0 = Date.parse('2025-07-15T10:00:00Z'), lat0 = 60, lon0 = 10, k = Math.cos((lat0 * Math.PI) / 180);
  const points = [];
  let x = 0, y = 0, alt = 1000, t = t0;
  const push = () => points.push({ t, lat: lat0 + y / 111320, lon: lon0 + x / (111320 * k), gps: Math.round(alt), baro: null });
  for (let i = 0; i < 60; i++) { push(); t += 1000; }
  for (let i = 0; i < 600; i++) { const a = (i / 20) * 2 * Math.PI; x = 50 * Math.sin(a); y = 50 - 50 * Math.cos(a); alt += 1.5; push(); t += 1000; }
  for (let i = 0; i < 600; i++) { x += 10; alt -= 1; push(); t += 1000; }
  for (let i = 0; i < 60; i++) { push(); t += 1000; }
  return { points, meta: {}, format: 'IGC' };
}

test('pointsOnly gir samme avgang, landing, høyde, fart og stig som den lette analysen', () => {
  const light = Analysis.analyze(track(), { light: true });
  const only = Analysis.analyze(track(), { pointsOnly: true });
  assert.equal(only.hasTime, true);
  assert.equal(only.takeoffIdx, light.takeoffIdx);
  assert.equal(only.landingIdx, light.landingIdx);
  assert.deepEqual(only.takeoff, light.takeoff);
  assert.deepEqual(only.landing, light.landing);
  assert.equal(only.points.length, light.points.length);
  for (let i = 0; i < only.points.length; i++) {
    const a = only.points[i], b = light.points[i];
    assert.deepEqual([a.t, a.lat, a.lon, a.alt, a.speed, a.vario], [b.t, b.lat, b.lon, b.alt, b.speed, b.vario]);
  }
  // Avgang og landing ligger nær overgangene mellom bakken og lufta (punkt 60 og 1260), innenfor vinduet på 30 sekunder
  assert.ok(only.takeoffIdx > 25 && only.takeoffIdx < 65, 'avgang ' + only.takeoffIdx);
  assert.ok(only.landingIdx > 1255 && only.landingIdx < 1295, 'landing ' + only.landingIdx);
});

test('pointsOnly hopper over snittene, fasene og debriefen', () => {
  const only = Analysis.analyze(track(), { pointsOnly: true });
  assert.equal(only.points[500].vario30, undefined);
  assert.equal(only.points[500].hdg, undefined);
  assert.equal(only.phases, undefined);
  assert.equal(only.insights, undefined);
});

// Oppdiktet tur langs et polygon (hjørnene i meter fra start), ett punkt i sekundet med 8 m/s
function route(corners) {
  const t0 = Date.parse('2025-07-15T10:00:00Z'), lat0 = 60, lon0 = 10, k = Math.cos((lat0 * Math.PI) / 180);
  const points = [];
  let t = t0, alt = 1500;
  const push = (x, y) => { points.push({ t, lat: lat0 + y / 111320, lon: lon0 + x / (111320 * k), gps: Math.round(alt), baro: null }); t += 1000; };
  for (let i = 0; i < 30; i++) push(0, 0);
  for (let c = 0; c < corners.length - 1; c++) {
    const [x1, y1] = corners[c], [x2, y2] = corners[c + 1], n = Math.round(Math.hypot(x2 - x1, y2 - y1) / 8);
    for (let i = 0; i < n; i++) { alt -= 0.05; push(x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n); }
  }
  for (let i = 0; i < 30; i++) push(...corners[corners.length - 1]);
  return { points, meta: {}, format: 'IGC' };
}

test('firkant: en lukket firkant gir firkanten, en trekant gir ingen', () => {
  const sq = Analysis.analyze(route([[0, 0], [5000, 0], [5000, 5000], [0, 5000], [0, 0]]));
  assert.ok(sq.score.quad, 'firkanten finnes');
  assert.ok(Math.abs(sq.score.quad.km - 20) < 1.2, `omtrent 20 km, fikk ${sq.score.quad.km}`);
  // Poengene er som før: firkanten er ikke med i reglene
  assert.ok(!sq.score.all.some((x) => x.key === 'quad'));
  const tri = Analysis.analyze(route([[0, 0], [6000, 0], [3000, 5196], [0, 0]]));
  assert.ok(tri.score.all.some((x) => x.key === 'fai'));
  assert.equal(tri.score.quad, null);
});
