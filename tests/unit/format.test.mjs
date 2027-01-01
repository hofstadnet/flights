import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/format.js';

const F = globalThis.Format;

test('tid i lufta: minuttene rundes før timene, så det aldri blir 60 minutter', () => {
  assert.equal(F.fmtDur(7199), '2 t 0 min');
  assert.equal(F.fmtDur(3600 + 29), '1 t 0 min');
  assert.equal(F.fmtDur(1790), '30 min');
  assert.equal(F.fmtDur(null), '–');
  assert.equal(F.fmtDur('x'), '–');
});

test('datoer uten dag eller måned, og tomme datoer', () => {
  assert.equal(F.fmtDate('2012-00-00'), '2012');
  assert.match(F.fmtDate('2012-08-00'), /aug.*2012/);
  assert.match(F.fmtDate('2025-07-15'), /15\. jul.*2025/);
  assert.equal(F.fmtDate(''), '–');
  assert.equal(F.fmtDate(undefined), '–');
});

test('forbokstaver uten parentes og tegnsetting', () => {
  assert.equal(F.initials('Gjest (testbruker, eier)'), 'G');
  assert.equal(F.initials('Ola-Kari Nordmann'), 'ON');
  assert.equal(F.initials('åse øvre'), 'ÅØ');
  assert.equal(F.initials('"Test" Pilot'), 'TP');
  assert.equal(F.initials(''), '?');
  assert.equal(F.initials('(  )'), '?');
});

test('tall, antall og tekst som skal inn i HTML', () => {
  assert.equal(F.nOf(1, 'tur', 'turer'), '1 tur');
  assert.equal(F.nOf(2, 'tur', 'turer'), '2 turer');
  assert.equal(F.num(NaN), '–');
  assert.equal(F.km(12345), '12,3 km');
  assert.equal(F.esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

// Samme tilfeller som ago() i Status (worker/tests/unit/ago.test.mjs i status): regelen «Siden» i like-funksjoner.md
test('hvor lenge siden: samme tekst som på de andre sidene', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  assert.equal(F.ago(null, now), 'aldri');
  assert.equal(F.ago(now - 30e3, now), 'nå nettopp');
  assert.equal(F.ago(now + 60e3, now), 'nå nettopp');
  assert.equal(F.ago(now - 12 * 60e3, now), 'for 12 min siden');
  assert.equal(F.ago(new Date(now - 5 * 3600e3).toISOString(), now), 'for 5 t siden');
  assert.equal(F.ago(now - 47 * 3600e3, now), 'for 47 t siden');
  assert.equal(F.ago(Date.parse('2026-12-24T22:30:00Z'), now), '24. des. 2026');
  // Datoen er i norsk tid: 29.12. kl. 23:30 UTC er 30. desember
  assert.equal(F.ago(Date.parse('2026-12-29T23:30:00Z'), now), '30. des. 2026');
});
