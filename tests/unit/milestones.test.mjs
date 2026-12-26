import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/milestones.js';

const { Milestones } = globalThis;
// Oppdiktede turer: én tur per dag fra 1. januar, en time hver, på fem ulike startsteder
const day = (i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
const flights = (n, extra = () => ({})) => Array.from({ length: n }, (_, i) => ({ id: 'f' + i, date: day(i), duration: 3600, siteId: 'egen-' + (i % 5), ...extra(i) }));

test('milepælene nås på turen som tar dem over terskelen, i datorekkefølge', () => {
  const { done, next } = Milestones.milestones(flights(12).reverse()); // rekkefølgen inn spiller ingen rolle
  const ids = done.map((d) => d.id);
  assert.deepEqual(ids, ['flights-1', 'sites-5', 'hours-10', 'flights-10']);
  assert.equal(done.find((d) => d.id === 'hours-10').date, day(9));
  assert.equal(done.find((d) => d.id === 'sites-5').flight, 'f4');
  // Neste for hver type, nærmest først
  assert.equal(next[0].id, 'sites-10'); // 5 av 10
  assert.equal(next.find((x) => x.id === 'hours-25').have, 12);
  assert.ok(next.every((x, i) => i === 0 || next[i - 1].share >= x.share));
});

test('XC-distanse, starter og turer hver måned i ett år', () => {
  const l = flights(365, (i) => ({ starts: i === 0 ? 120 : 1, stats: i === 200 ? { score: { km: 55.2 } } : null }));
  const { done } = Milestones.milestones(l);
  const has = (id) => done.find((d) => d.id === id);
  assert.ok(has('starts-100'));
  assert.equal(has('starts-100').flight, 'f0');
  assert.ok(has('xc-50') && !has('xc-100'));
  assert.equal(has('xc-10').flight, 'f200'); // alle tre nås på samme tur
  assert.equal(has('year-2025').date, '2025-12-01');
});

test('turer uten gyldig dato eller tid teller ikke, og en tom logg gir første tur som neste', () => {
  const { done, next } = Milestones.milestones([{ id: 'x', date: '' }, null, { id: 'y', date: '2025-00-00', duration: null }]);
  assert.deepEqual(done.map((d) => d.id), ['flights-1']);
  assert.ok(!done.some((d) => d.kind === 'year'));
  assert.equal(Milestones.milestones([]).next.find((x) => x.kind === 'flights').need, 1);
  assert.ok(next.length > 0);
});
