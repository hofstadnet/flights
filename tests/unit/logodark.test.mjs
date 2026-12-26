import test from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/logodark.js';

const { darken } = globalThis.LogoDark;
const W = 40;
// Bilde der fn(x, y) gir [r, g, b, a] for hver piksel
const image = (fn) => {
  const d = new Uint8ClampedArray(W * W * 4);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) d.set(fn(x, y), (y * W + x) * 4);
  return d;
};
const px = (d, x, y) => [...d.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
const r = (x, y) => Math.hypot(x - 20, y - 20);

test('hvit bakgrunn blir gjennomsiktig, og mørk ring mot bakgrunnen blir lys', () => {
  const d = image((x, y) => (r(x, y) < 8 ? [30, 140, 220, 255] : r(x, y) < 14 ? [20, 20, 20, 255] : [252, 253, 251, 255]));
  assert.equal(darken(d, W, W), true);
  assert.equal(px(d, 1, 1)[3], 0);
  const ring = px(d, 20, 9);
  assert.ok(Math.min(...ring.slice(0, 3)) > 200, `ringen er ${ring}`);
  assert.deepEqual(px(d, 20, 20), [30, 140, 220, 255]);
});

test('mørke detaljer inne i en farget flate beholdes', () => {
  const d = image((x, y) => (r(x, y) < 3 ? [20, 20, 20, 255] : r(x, y) < 12 ? [30, 140, 220, 255] : [255, 255, 255, 255]));
  darken(d, W, W);
  assert.deepEqual(px(d, 20, 20), [20, 20, 20, 255]);
});

test('logo uten hvit eller gjennomsiktig bakgrunn lar seg ikke endre', () => {
  const d = image(() => [20, 40, 60, 255]);
  const before = [...d];
  assert.equal(darken(d, W, W), false);
  assert.deepEqual([...d], before);
});

test('gjennomsiktig bakgrunn med mørk skrift gir lys skrift', () => {
  const d = image((x, y) => (y > 15 && y < 25 && x > 5 && x < 35 ? [10, 10, 10, 255] : [0, 0, 0, 0]));
  darken(d, W, W);
  assert.ok(px(d, 20, 20)[0] > 200);
});
