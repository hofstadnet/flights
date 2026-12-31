// Rekordene herfra på flystedsiden (public/js/siterecords.js). Oppdiktede turer og piloter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/format.js';
import '../../public/js/siterecords.js';

const { card, entries, best, classesOf, localValues } = globalThis.SiteRecords;
const who = (f) => ({ name: f.pilot?.name || 'Meg', href: '' });
const dateOf = (f) => f.date;

test('verdiene for en tur i Flylogg, også eldre analyser med bare beste type', () => {
  const v = localValues({ duration: 3600, stats: { maxAlt: 1400, maxAboveTakeoff: 600, altGain: 900, score: { key: 'fai', km: 22, kms: { free: 25, flat: 23, fai: 22, quad: 18 } } } });
  assert.deepEqual(v, { sec: 3600, free: 25, flat: 23, fai: 22, quad: 18, alt: 1400, above: 600, gain: 900 });
  const old = localValues({ duration: 600, starts: 3, stats: { score: { key: 'flat', km: 9 } } });
  assert.equal(old.flat, 9); assert.equal(old.free, null); assert.equal(old.sec, null);
});

test('rekordene samles fra Flylogg og klubbturene, per klasse, beste først', () => {
  const local = [{ id: 'a1', date: '2026-06-01', category: 'PG', duration: 7200, pilot: { name: 'Testpilot A' }, stats: { score: { key: 'free', km: 31, kms: { free: 31 } } } }];
  const club = [
    { k: 'free', cls: 'PG', trip: '501', date: '2025-07-02', pilotId: 'fl-9', pilot: 'Testpilot B', val: 40 },
    { k: 'free', cls: 'PPG', trip: '502', date: '2025-07-03', pilotId: 'fl-8', pilot: 'Testpilot C', val: 80 },
    { k: 'sec', cls: 'PG', trip: '503', date: '2025-07-04', pilotId: 'fl-9', pilot: 'Testpilot B', val: 3600 },
    { k: 'tull', cls: 'PG', trip: '504', val: 9 },
  ];
  const list = entries({ local, club, who, dateOf });
  assert.deepEqual(classesOf(list).map(([c]) => c), ['PG', 'PPG']);
  const pg = best(list, 'PG');
  assert.deepEqual(pg.map(([k]) => k), ['sec', 'free']);
  assert.deepEqual(pg[1][3].map((x) => x.val), [40, 31]);
  assert.equal(pg[1][3][0].href, '#/tur/x-501');
  assert.equal(pg[1][3][0].pilotHref, '#/klubbpiloter/fl-9');
  const html = card({ local, club, who, dateOf });
  assert.match(html, /Rekorder herfra/);
  assert.match(html, /data-rc="PPG"/);
  assert.match(html, /40,0 km/);
  assert.doesNotMatch(html, /80,0 km/); // paramotor står i egen klasse
  assert.match(card({ local, club, who, dateOf, cls: 'PPG' }), /80,0 km/);
});

test('tomt uten turer, og navn escapes', () => {
  assert.equal(card({ local: [], club: [], who, dateOf }), '');
  assert.match(card({ local: [], club: [], who, dateOf, loading: true }), /Henter klubbturene/);
  const html = card({ local: [], club: [{ k: 'sec', cls: 'PG', trip: '1', date: '2025-01-01', pilot: '<b>x</b>', val: 60 }], who, dateOf });
  assert.doesNotMatch(html, /<b>x<\/b>/);
});
