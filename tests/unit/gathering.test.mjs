import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/gathering.js';

const { Gathering } = globalThis;
// Oppdiktede turer på et oppdiktet sted
const fl = (o) => ({ id: 'f' + Math.random(), date: '2026-06-10', name: 'Pilot A', lat: 60, lon: 10, sec: 3600, xcKm: 0, maxAlt: 1000, glide: null, thermals: [], ...o });

test('en samling ryddes: navn, datoer i riktig rekkefølge og høyst 31 dager', () => {
  assert.deepEqual(Gathering.clean({ id: 'g-1', name: '  Camp  i  juni ', from: '2026-06-12', to: '2026-06-10' }),
    { id: 'g-1', name: 'Camp i juni', from: '2026-06-10', to: '2026-06-12' });
  assert.equal(Gathering.clean({ id: 'g-1', name: 'x', from: '2026-06-01', to: '2026-07-02' }), null);
  assert.equal(Gathering.clean({ id: 'g-1', name: '', from: '2026-06-01' }), null);
  assert.equal(Gathering.clean({ id: 'g 1', name: 'x', from: '2026-06-01' }), null);
  assert.equal(Gathering.clean({ id: 'g-1', name: 'x', from: '2026-02-30' }), null);
  assert.equal(Gathering.clean({ id: 'g-1', name: 'x', from: '2026-06-01' }).to, '2026-06-01');
  assert.equal(Gathering.clean({ id: 'g-1', name: 'x', from: '2026-06-01', notes: 'a'.repeat(5000) }).notes.length, Gathering.MAX_NOTES);
  assert.equal(Gathering.days({ from: '2026-06-01', to: '2026-06-30' }), 30);
});

test('lista over samlinger tåler rot i innstillingene og har nyeste først', () => {
  const l = Gathering.list({ gatherings: [null, { id: 'a', name: 'Eldre', from: '2025-05-01' }, { id: 'b', name: 'Nyere', from: '2026-05-01' }, { id: 'c' }] });
  assert.deepEqual(l.map((g) => g.id), ['b', 'a']);
  assert.deepEqual(Gathering.list({}), []);
  assert.deepEqual(Gathering.daysWith({ from: '2026-06-10', to: '2026-06-11' }, ['2026-06-09', '2026-06-10', '2026-06-11', '2026-06-12']), ['2026-06-10', '2026-06-11']);
});

test('pilotene summeres på tvers av dager, og samme navn er samme pilot', () => {
  const th = (gain, duration) => ({ lat: 60, lon: 10, gain, duration, avg: gain / duration });
  const ps = Gathering.pilots([
    fl({ me: true, name: 'Meg', thermals: [th(300, 150)], glide: 8, xcKm: 12 }),
    fl({ me: true, name: 'Meg', date: '2026-06-11', thermals: [th(100, 100)], glide: 10 }),
    fl({ name: 'Pilot A', club: 'XK', sec: 7200 }),
    fl({ name: 'pilot a', date: '2026-06-11', sec: 600, maxAlt: 1500 }),
  ]);
  assert.equal(ps.length, 2);
  const a = ps[0], me = ps[1];
  assert.equal(a.name, 'Pilot A'); assert.equal(a.club, 'XK'); assert.equal(a.days, 2); assert.equal(a.sec, 7800); assert.equal(a.maxAlt, 1500);
  assert.equal(a.climb, null); assert.equal(a.thermalShare, null);
  assert.equal(me.flights, 2); assert.equal(me.climb, 400 / 250); assert.equal(me.thermalShare, 250 / 7200);
  assert.equal(me.glide, 9); assert.equal(me.xcKm, 12); assert.equal(me.best, 2); // bare termikk med minst 150 m teller som beste
});

test('dagene og områdene', () => {
  const l = [fl({}), fl({ name: 'B', date: '2026-06-11' }), fl({ name: 'C', lat: 61, lon: 10 })];
  assert.deepEqual(Gathering.perDay(l).map((d) => [d.date, d.pilots, d.flights]), [['2026-06-10', 2, 2], ['2026-06-11', 1, 1]]);
  const ar = Gathering.areas(l);
  assert.equal(ar.length, 2); assert.equal(ar[0].list.length, 2);
  assert.equal(Gathering.thermals([fl({ name: 'B', thermals: [{ lat: 1, lon: 2, avg: 1, gain: 50, duration: 50 }] })])[0].name, 'B');
});

test('samme tur logget to ganger av samme pilot telles én gang', () => {
  const t = Date.UTC(2026, 5, 10, 10);
  const l = Gathering.dedupe([fl({ t0: t, t1: t + 3600e3 }), fl({ t0: t + 30e3, t1: t + 3620e3 }), fl({ name: 'B', t0: t, t1: t + 3600e3 }), fl({ t0: t + 7200e3, t1: t + 9000e3 })]);
  assert.equal(l.length, 3);
});
