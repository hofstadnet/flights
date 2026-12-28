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

// Oppdiktet spor med ett punkt hvert 10. sekund: start (ms), minutter, og en forskyvning østover i meter
const line = (start, minutes, eastM = 0, wobble = 0) => Array.from({ length: minutes * 6 + 1 }, (_, i) => ({
  t: start + i * 10000, lat: 60 + (5 / 111.2) * (i / (minutes * 6)), lon: 10 + (eastM + wobble * Math.sin(i / 3)) / (111200 * Math.cos(60 * Math.PI / 180)), alt: 1000 }));

test('samme spor i to kilder er samme tur, også når det ene slutter litt senere', () => {
  const a = line(0, 60), last = a[a.length - 1];
  const b = [...a, ...Array.from({ length: 12 }, (_, i) => ({ ...last, t: last.t + (i + 1) * 10000 }))]; // to minutter på bakken etter landing
  assert.equal(Peers.sameTrack(a, b), true);
  assert.equal(Peers.sameTrack(a, line(0, 60, 20)), true); // to instrumenter på samme pilot
});

test('to piloter i samme gaggle, som tar av og lander nesten samtidig, er ikke samme tur', () => {
  assert.equal(Peers.sameTrack(line(0, 60), line(20000, 60, 0, 400)), false);
  assert.equal(Peers.sameTrack(line(0, 60), line(0, 60, 250)), false);
  assert.equal(Peers.sameTrack(line(0, 60), line(3600000, 60)), false); // senere samme dag
  assert.equal(Peers.sameTrack(line(0, 60), []), false);
});

test('uniqueFlights beholder den første av like turer og fjerner hovedturen', () => {
  const main = line(0, 60), friend = line(0, 50, 2000);
  const list = [{ n: 'Ola Nordmann', p: friend }, { n: 'Ola D. Nordmann', p: line(0, 50, 2010) }, { n: 'Kari', p: main }, { n: 'Per', p: line(0, 55, 600) }];
  assert.deepEqual(Peers.uniqueFlights(list, (x) => x.p, main).map((x) => x.n), ['Ola Nordmann', 'Per']);
  assert.deepEqual(Peers.uniqueFlights(list, (x) => x.p).map((x) => x.n), ['Ola Nordmann', 'Kari', 'Per']);
});
