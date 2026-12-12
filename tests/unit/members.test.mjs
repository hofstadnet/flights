import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pilotStats } from '../../src/members.js';

const row = (id, date, f) => ({ id, date, data: JSON.stringify(f) });

test('pilotstatistikken summerer per år og startsted', () => {
  const s = pilotStats([
    row('a', '2026-05-01', { duration: 3600, launchName: 'Testheia', category: 'PG', stats: { score: { km: 12.34 } } }),
    row('b', '2026-06-01', { duration: 1800, launchName: 'Testheia', category: 'PG', stats: { score: { km: 3 } } }),
    row('c', '2025-07-01', { duration: 600, launchName: 'Annet sted', category: 'SPG' }),
    { id: 'd', date: '2025-01-01', data: 'ikke json' },
  ]);
  assert.equal(s.n, 3);
  assert.equal(s.sec, 6000);
  assert.equal(s.best, 12.3);
  assert.equal(s.last, '2026-06-01');
  assert.deepEqual(s.years.map((y) => [y.year, y.n]), [['2026', 2], ['2025', 1]]);
  assert.deepEqual(s.sites[0], { name: 'Testheia', n: 2 });
  assert.deepEqual(s.cats, { PG: 2, SPG: 1 });
  assert.equal('bestId' in s, false);
});

test('klubber fra NLF: kortnavn, id og oppslag på navn', async () => {
  const { shortFor, slugFor, nlfByName, nlfById, CLUB_ID } = await import('../../src/club.js');
  const { NLF_HPS } = await import('../../src/nlf-clubs.js');
  assert.equal(shortFor('Bergen Hang- Og Paraglidingklubb'), 'BHPK');
  assert.equal(shortFor('Volda & Ørsta Himmelseglarlag'), 'VØH');
  assert.equal(slugFor('Bergen Hang- Og Paraglidingklubb'), 'bergen-hang-og-parag');
  assert.equal(slugFor('Ålesund Paragliderklubb'), 'alesund-paragliderkl');
  for (const c of NLF_HPS) assert.ok(CLUB_ID.test(slugFor(c.name)), c.name);
  assert.equal(new Set(NLF_HPS.map((c) => c.id)).size, NLF_HPS.length);
  const first = NLF_HPS[0];
  assert.equal(nlfByName(first.name.toUpperCase().replace(/-/g, ' ')).id, first.id);
  assert.equal(nlfById(String(first.id)).name, first.name);
  assert.equal(nlfByName('Finnes ikke'), null);
  const { nlfShort } = await import('../../src/club.js');
  assert.equal(nlfShort(nlfByName('Harstad Hang- og Paragliderklubb')), 'HPGT');
  assert.equal(nlfShort(nlfByName('Bergen Hang- og Paraglidingklubb')), 'BHPK');
});
