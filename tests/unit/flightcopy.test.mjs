// Endringene i turlista lagt på kopien i nettleseren (public/js/flightcopy.js). Alle turer og steder er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/flightcopy.js';
const { merge } = globalThis.FlightCopy;

const egen = (id) => ({ id, own: true });
const delt = (id, siteId, by = 'Test Medlem') => ({ id, own: false, siteId, sharedBy: by });
const sted = (site, by = 'Test Medlem') => ({ site, name: 'Sted ' + site, sharedBy: by });
const copy = { v: 'a', mx: 1, flights: [egen('a'), delt('b', 'egen-1'), delt('c', 'egen-2')], sites: [sted('egen-1'), sted('egen-2')], revs: [['a', 1], ['b', 1], ['c', 1]] };

test('endrede turer byttes, uendrede beholdes, og turer som er borte, faller ut', () => {
  const m = merge(copy, { v: 'b', mx: 2, flights: [{ ...egen('a'), notes: 'ny' }], sites: [], revs: [['a', 2], ['b', 1]] });
  assert.deepEqual(m.flights.map((f) => f.id), ['a', 'b']);
  assert.equal(m.flights[0].notes, 'ny');
  assert.deepEqual(m.revs, [['a', 2], ['b', 1]]);
});

test('mangler kopien en tur eller har en annen versjon, hentes hele lista', () => {
  assert.equal(merge(copy, { v: 'b', mx: 2, flights: [], sites: [], revs: [['a', 1], ['d', 1]] }), null);
  assert.equal(merge(copy, { v: 'b', mx: 2, flights: [], sites: [], revs: [['a', 3]] }), null);
  assert.equal(merge({}, { v: 'b', mx: 2, flights: [], sites: [], revs: [['a', 1]] }), null);
});

test('et sted fra en annen pilot står bare så lenge en delt tur fra samme pilot peker på det', () => {
  // Turen c deles ikke lenger: stedet egen-2 forsvinner, egen-1 står
  const m = merge(copy, { v: 'b', mx: 2, flights: [], sites: [], revs: [['a', 1], ['b', 1]] });
  assert.deepEqual(m.sites.map((x) => x.site), ['egen-1']);
  // Et nytt sted kommer med den nye turen, og samme id fra en annen pilot holdes for seg
  const n = merge(copy, { v: 'c', mx: 3, flights: [delt('d', 'egen-3', 'Test Gjest')], sites: [sted('egen-3', 'Test Gjest'), sted('egen-1', 'Test Gjest')], revs: [['a', 1], ['b', 1], ['d', 3]] });
  assert.deepEqual(n.sites.map((x) => `${x.site}|${x.sharedBy}`).sort(), ['egen-1|Test Medlem', 'egen-3|Test Gjest']);
});
