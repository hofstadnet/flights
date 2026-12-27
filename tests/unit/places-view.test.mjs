// Visningen av stedene (public/js/places.js): kommunen ved navnet, navnet hos kilden per start, turer per retning og
// eierens liste. Oppdiktede steder og tall. All tekst skal være escapet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/format.js';
import '../../public/js/places.js';

const { area, startName, sourceCard, dirCard, manage } = globalThis.Places;
const place = { id: 'p1', name: 'Hornet', municipality: 'Testby', county: 'Testfylke', aliases: ['<i>Gammelt</i>'], starts: [
  { startId: '101', label: 'Øst', cat: null, sourceName: 'Dalen, Hornet Øst-start', dirs: ['NE', 'E', 'SE'], url: 'https://kilde.example.invalid/?start_id=101' },
  { startId: '102', label: null, cat: 'PPG', sourceName: 'Dalen, Hornet <b>', dirs: ['N', 'NE', 'E', 'SE', 'S'], url: null },
] };

test('kommunen ved navnet, med fylket bare når navnet og kommunen finnes flere steder', () => {
  assert.match(area(place), /· Testby<\/span>$/);
  assert.match(area(place, { dup: true }), /Testby, Testfylke/);
  assert.equal(area({ name: 'x' }), '');
  assert.equal(startName(place.starts[0]), 'Øst');
  assert.equal(startName({ startId: '9', dirs: ['S', 'SW'] }), 'S, SV');
});

test('kortet med navnet hos kilden escaper teksten og viser ID og lenke', () => {
  const h = sourceCard(place, 'Kilden');
  assert.match(h, /Hos Kilden/);
  assert.match(h, /Dalen, Hornet &lt;b&gt;/);
  assert.match(h, /&lt;i&gt;Gammelt&lt;\/i&gt;/);
  assert.match(h, /start_id=101/);
  assert.doesNotMatch(h, /<b>|<i>/);
  assert.equal(sourceCard(null, 'Kilden'), '');
});

test('turer per retning: fra vindrosen og fra sporene, mest brukt merket, og turene uten retning', () => {
  const d = { total: 30, unknown: 2, top: '101', rows: [{ startId: '101', total: 25, byId: { dirs: ['NE', 'E', 'SE'], n: 25 }, byTrack: null, unknown: 0 },
    { startId: '102', total: 5, byId: null, byTrack: { S: 2, W: 1 }, unknown: 2 }] };
  const h = dirCard(d, place);
  assert.match(h, /NØ, Ø, SØ/);
  assert.match(h, /mest brukt/);
  assert.equal((h.match(/mest brukt/g) || []).length, 1);
  assert.match(h, /Uten retning/);
  assert.ok(h.indexOf('>25<') < h.indexOf('>2<'), 'flest først');
  assert.equal(dirCard({ total: 0, rows: [] }, place), '');
});

test('eierens liste: duplikater er ikke krysset av, og navnet er escapet', () => {
  const h = manage([{ id: 'p1', name: 'Hornet"', register: false, flights: 30, spanKm: 1.2, club: null, aliases: [], starts: [
    { startId: '101', sourceName: 'A', label: 'Øst', cat: null, flights: 25, flags: [] }, { startId: '103', sourceName: 'B', label: null, cat: null, flights: 1, flags: ['duplikat'] }] }], [], 'Kilden');
  assert.match(h, /value="Hornet&quot;"/);
  assert.equal((h.match(/name="on" data-k="\d" checked/g) || []).length, 1);
  assert.match(manage([], [], 'Kilden'), /Ingen forslag igjen/);
});
