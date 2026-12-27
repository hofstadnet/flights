import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pilotStats } from '../../src/members.js';

const row = (id, date, f) => ({ id, date, data: JSON.stringify(f) });

test('pilotstatistikken summerer per år og startsted', () => {
  const s = pilotStats([
    row('a', '2026-05-01', { duration: 3600, launchName: 'Testheia', siteId: 'testheia', category: 'PG', stats: { score: { km: 12.34 } } }),
    row('b', '2026-06-01', { duration: 1800, launchName: 'Testheia', category: 'PG', stats: { score: { km: 3 } } }),
    row('c', '2025-07-01', { duration: 600, launchName: 'Annet sted', category: 'SPG' }),
    { id: 'd', date: '2025-01-01', data: 'ikke json' },
  ]);
  assert.equal(s.n, 3);
  assert.equal(s.sec, 6000);
  assert.equal(s.best, 12.3);
  assert.equal(s.last, '2026-06-01');
  assert.deepEqual(s.years.map((y) => [y.year, y.n]), [['2026', 2], ['2025', 1]]);
  assert.deepEqual(s.sites[0], { name: 'Testheia', n: 2, siteId: 'testheia' });
  assert.deepEqual(s.sites[1], { name: 'Annet sted', n: 1 });
  assert.deepEqual(s.cats, { PG: 2, SPG: 1 });
  assert.equal('bestId' in s, false);
});

test('klubber fra klubbregisteret: kortnavn, id og oppslag på navn', async () => {
  const { shortFor, slugFor, regByName, regById, regShort, regClubs, useClubs, CLUB_ID } = await import('../../src/club.js');
  const { SOURCES } = await import('../support/sources.mjs');
  useClubs(SOURCES.server.clubs);
  const list = regClubs();
  assert.equal(shortFor('Bergen Hang- Og Paraglidingklubb'), 'BHPK');
  assert.equal(shortFor('Volda & Ørsta Himmelseglarlag'), 'VØH');
  assert.equal(slugFor('Bergen Hang- Og Paraglidingklubb'), 'bergen-hang-og-parag');
  assert.equal(slugFor('Ålesund Paragliderklubb'), 'alesund-paragliderkl');
  for (const c of list) assert.ok(CLUB_ID.test(slugFor(c.name)), c.name);
  assert.equal(new Set(list.map((c) => c.id)).size, list.length);
  const first = list[0];
  assert.equal(regByName(first.name.toUpperCase().replace(/-/g, ' ')).id, first.id);
  assert.equal(regById(String(first.id)).name, first.name);
  assert.equal(regByName('Finnes ikke'), null);
  assert.equal(regShort(regByName('Prøvedal Hang og Paragliderklubb')), 'PHPK'); // kortnavnet fra registeret
  assert.equal(regShort(regByName('Testby Hang- og Paragliderklubb')), 'THPK'); // laget av navnet
  useClubs(null);
  assert.equal(regClubs().length, 0);
});
