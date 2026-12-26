import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/peers.js';

const { Peers } = globalThis;
// Oppdiktede spor: rett nord fra et oppdiktet sted, ett punkt i minuttet
const tr = (minutes, top, km = 1) => Array.from({ length: minutes + 1 }, (_, i) => ({ t: i * 60000, lat: 60 + (km / 111.2) * (i / minutes), lon: 10, alt: 900 + (top - 900) * Math.sin(Math.PI * i / minutes) }));

test('tallene for et spor', () => {
  const s = Peers.stats(tr(60, 1500, 2));
  assert.equal(s.sec, 3600);
  assert.ok(Math.abs(s.maxAlt - 1500) < 1);
  assert.ok(Math.abs(s.aboveStart - 600) < 1);
  assert.ok(Math.abs(s.maxDist - 2000) < 20);
  assert.equal(Peers.stats([]), null);
});

test('plassering og median mot de andre, og ingenting med færre enn to andre', () => {
  const me = Peers.stats(tr(90, 1400)), a = Peers.stats(tr(60, 1800)), b = Peers.stats(tr(30, 1200)), c = Peers.stats(tr(120, 1300));
  const r = Object.fromEntries(Peers.compare(me, [a, b, c]).map((x) => [x.key, x]));
  assert.deepEqual([r.sec.rank, r.sec.n, r.sec.median, r.sec.best], [2, 4, 4500, 7200]);
  assert.equal(r.maxAlt.rank, 2);
  assert.deepEqual(Peers.compare(me, [a]), []);
});
