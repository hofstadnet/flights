// Når sola står på starten (public/js/sun.js). Kjente verdier for solas høyde, og sol på skråninger mot ulike kanter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/sun.js';

const { position, aspectOf, onSlope } = globalThis.Sun;
const at = (s) => Date.parse(s);

test('solas høyde og retning ved middag, sommer og vinter', () => {
  const s = position(at('2025-06-21T11:17:00Z'), 59.91, 10.75);
  assert.ok(Math.abs(s.el - 53.6) < 0.5, `høyde ${s.el}`);
  assert.ok(Math.abs(s.az - 180) < 2, `retning ${s.az}`);
  const w = position(at('2025-12-21T11:17:00Z'), 59.91, 10.75);
  assert.ok(Math.abs(w.el - 6.7) < 0.5, `høyde ${w.el}`);
  const m = position(at('2025-06-21T03:00:00Z'), 59.91, 10.75);
  assert.ok(m.az > 45 && m.az < 90, 'morgensola står i nordøst');
});

test('retningen skråningen vender mot, fra startretningene', () => {
  assert.equal(aspectOf(['S']), 180);
  assert.ok(Math.abs(aspectOf(['SW', 'W']) - 247.5) < 1e-9);
  assert.equal(aspectOf(['N', 'S']), null);
  assert.equal(aspectOf([]), null);
});

test('sol på starten: vest får ettermiddagen, øst morgenen, og ingen sol i mørketida', () => {
  const day = [at('2025-06-01T00:00:00Z') - 2 * 36e5, at('2025-06-01T22:00:00Z')];
  const e = onSlope(61.2, 10.4, 90, ...day), w = onSlope(61.2, 10.4, 270, ...day);
  assert.ok(e.best < w.best, 'øst har sterkest sol før vest');
  assert.ok(new Date(e.spans[0][0]).getUTCHours() < 4, 'sola når østsida tidlig');
  assert.ok(new Date(w.spans.at(-1)[1]).getUTCHours() >= 18, 'og vestsida sent');
  const n = onSlope(68.8, 16.5, 180, at('2025-12-21T00:00:00Z'), at('2025-12-21T23:59:00Z'));
  assert.deepEqual([n.spans.length, n.up], [0, false]);
  // Nordside om vinteren lenger sør: sola er oppe, men ikke på starten
  const nn = onSlope(61.2, 10.4, 0, at('2025-12-21T00:00:00Z'), at('2025-12-21T23:59:00Z'));
  assert.deepEqual([nn.spans.length, nn.up], [0, true]);
});
