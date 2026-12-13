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
