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
