// Kortet med startretning, vind og termikk fra klubbsporene på flystedsiden (public/js/extsite.js). Oppdiktede tall.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/format.js';
import '../../public/js/extsite.js';

const { html, rose, top, from } = globalThis.ExtSite;
const dirs = (o) => { const a = new Array(16).fill(0); for (const [i, n] of Object.entries(o)) a[i] = n; return a; };

test('vanligste retning med andel, og retning og avstand fra avgangen', () => {
  assert.deepEqual(top(dirs({ 12: 3, 11: 1 })), { dir: 'V', share: 0.75, n: 4 });
  assert.equal(top(dirs({})), null);
  const d = from([61, 10], [61.01, 10]);
  assert.equal(d.dir, 'N');
  assert.ok(Math.abs(d.m - 1113) < 2);
  assert.equal(from([61, 10], [61, 9.99]).dir, 'V');
});

test('rosen har en sektor per retning med turer, og en tekst for skjermlesere', () => {
  const svg = rose(dirs({ 0: 2, 4: 1 }), 'Startretning');
  assert.equal((svg.match(/<path /g) || []).length, 2);
  assert.match(svg, /role="img" aria-label="Startretning: flest fra N \(67 % av 3\)"/);
  assert.doesNotMatch(svg, /style=/); // ingen style-attributter (Content-Security-Policy)
  assert.match(rose(dirs({}), 'Vind'), /Vind: ingen data/);
});

test('kortet viser flytid, startretning og termikkstedene, og er tomt uten spor', () => {
  assert.equal(html({ n: 0 }), '');
  const out = html({ n: 3, sec: 2000, maxSec: 3000, dirs: dirs({ 12: 2, 0: 1 }), wind: dirs({ 12: 2 }), to: [61.1, 10.1, 900],
    th: [{ lat: 61.11, lon: 10.1, n: 2, climb: 2.4, top: 1500 }] });
  assert.match(out, /Fra klubbsporene/);
  assert.match(out, /33 min/);
  assert.match(out, /lengste 50 min/);
  assert.match(out, /67 % av 3 starter/);
  assert.match(out, /1,1 km N/);
  assert.match(out, /2,4 m\/s/);
  assert.doesNotMatch(out, /style=/);
});
