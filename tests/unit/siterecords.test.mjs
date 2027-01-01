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

test('turer uten spor gir ingen rekorder, og kortet sier hva rekordene gjelder', () => {
  assert.deepEqual(localValues({ duration: 72000, distanceKm: 100 }), {});
  const club = [{ k: 'free', cls: 'PG', trip: '601', date: '2025-07-02', pilotId: 'fl-9', pilot: 'Testpilot B', val: 40 }];
  const ok = card({ local: [], club, who, dateOf, basis: { n: 12, pilots: 4 } });
  assert.match(ok, /Gjelder alle piloter: 12 turer med spor fra 4 piloter herfra/);
  assert.doesNotMatch(ok, /srec-warn/);
  const failed = card({ local: [{ id: 'a', date: '2026-06-01', duration: 600, stats: { maxAlt: 900 } }], club: [], who, dateOf, failed: true });
  assert.match(failed, /class="srec-warn"[\s\S]*bare turene i Flylogg[\s\S]*data-rretry/);
  assert.match(card({ local: [], club, who, dateOf, stale: '31. des. 21:00' }), /rekordene fra 31\. des\. 21:00/);
});

test('kortet vises med feilen også uten turer, og overskriften kan byttes', () => {
  assert.match(card({ local: [], club: [], who, dateOf, failed: true }), /srec-warn/);
  assert.match(card({ local: [], club: [{ k: 'free', cls: 'PG', trip: '1', val: 5 }], who, dateOf, title: 'Rekorder <alle>' }), /<h2>Rekorder &lt;alle&gt;<\/h2>/);
});

test('turer med spor som ikke er analysert ennå: øverst når den lengste slår rekorden, ellers som merknad', () => {
  const club = [{ k: 'free', cls: 'PG', trip: '501', date: '2025-07-02', pilotId: 'fl-9', pilot: 'Testpilot B', val: 20 }];
  const waiting = { n: 1686, best: [{ cls: 'PG', trip: '777', date: '2016-07-04', pilotId: 'fl-7', pilot: 'Testpilot <D>', km: 26.7 }] };
  const html = card({ club, who, dateOf, waiting });
  assert.match(html, /srec-warn srec-wait/);
  assert.match(html, /Rekordene kan mangle turer/);
  assert.match(html, /1\s686 turer med spor herfra er ikke hentet/);
  assert.match(html, /href="#\/tur\/x-777">26,7 km/);
  assert.match(html, /href="#\/klubbpiloter\/fl-7">Testpilot &lt;D&gt;/);
  const low = card({ club, who, dateOf, waiting: { n: 1, best: [{ ...waiting.best[0], km: 5 }] } });
  assert.doesNotMatch(low, /srec-warn/);
  assert.match(low, /1 tur med spor herfra er ikke hentet og analysert ennå, så den er ikke med/);
  assert.doesNotMatch(card({ club, who, dateOf, waiting: { n: 0, best: [] } }), /srec-wait/);
  // Den lengste i en annen klasse nevnes ikke i paraglider-visningen
  assert.doesNotMatch(card({ club, who, dateOf, waiting: { n: 2, best: [{ ...waiting.best[0], cls: 'PPG', km: 90 }] } }), /90,0 km/);
});
