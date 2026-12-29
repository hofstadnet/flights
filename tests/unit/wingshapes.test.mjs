// Formene og fargene til vingene i 3D (src/wingshapes.js): at registeret henger sammen med vingeregisteret, at målene er
// fornuftige, og at fargen velges i riktig rekkefølge (eget valg, navnet i teksten, produsentens standard).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHAPES, PATTERNS, shapeFor, cleanPick, colorKey, harnessFor } from '../../src/wingshapes.js';
import { modelById } from '../../src/wings.js';

const HEX = /^#[0-9A-F]{6}$/i;

test('hver modell finnes i vingeregisteret og har kilde, mønster og gyldige farger', () => {
  for (const [id, s] of Object.entries(SHAPES)) {
    assert.ok(modelById(id), `${id} finnes ikke i vingeregisteret`);
    assert.match(s.src, /^https:\/\//, `${id} mangler kilde`);
    if (s.design) assert.ok(PATTERNS[s.design], `${id}: ukjent mønster ${s.design}`);
    for (const c of s.colors || []) {
      assert.ok(c.n && c.c.length >= 1, `${id}: fargevalg uten navn eller farger`);
      for (const h of [...c.c, ...(c.u ? [c.u] : [])]) assert.match(h, HEX, `${id} ${c.n}: ${h}`);
    }
    assert.equal(new Set((s.colors || []).map((c) => c.n)).size, (s.colors || []).length, `${id}: to fargevalg med samme navn`);
  }
});

test('målene er innenfor det en skjerm kan ha', () => {
  for (const [id, s] of Object.entries(SHAPES)) {
    for (const [size, d] of Object.entries(s.sizes || {})) {
      const [area, span, proj, chord] = d;
      assert.ok(area > 5 && area < 50, `${id} ${size}: areal ${area}`);
      if (span) assert.ok(span > 4 && span < 18, `${id} ${size}: spenn ${span}`);
      if (span && proj) assert.ok(proj < span, `${id} ${size}: projisert spenn er større enn flatt`);
      if (chord && span) assert.ok(chord < span / 2, `${id} ${size}: rotkorde ${chord}`);
    }
    if (s.def && Object.keys(s.sizes || {}).length) assert.ok(s.sizes[s.def], `${id}: standardstørrelsen ${s.def} finnes ikke`);
  }
});

test('mønstrene har bare kjente former og farger', () => {
  for (const [name, p] of Object.entries(PATTERNS)) {
    for (const it of p) {
      assert.ok(['seg', 'box', 'poly'].includes(it.t), `${name}: ${it.t}`);
      assert.ok(it.z === 'u' || Number.isInteger(it.z), `${name}: z ${it.z}`);
    }
  }
});

test('størrelse og fargevalg leses av vingeteksten', () => {
  const a = shapeFor('Swing Mirage 2 RS 9.5 (Flash)');
  assert.equal(a.id, 'swing.mirage-2-rs');
  assert.equal(a.size, '9.5');
  assert.equal(a.color.n, 'Flash');
  assert.equal(a.colorSrc, 'navn');
  const b = shapeFor('Ozone Buzz Z4 ML');
  assert.equal(b.size, 'ML');
  assert.equal(b.known, true);
  assert.equal(b.colorSrc, 'standard');
  assert.equal(b.color, SHAPES['ozone.buzz-z4'].colors[0]);
});

test('eget fargevalg går foran teksten, og ugyldige farger avvises', () => {
  assert.equal(shapeFor('Swing Mirage 2 RS 9.5 (Flash)', { pick: 'Nightshade' }).color.n, 'Nightshade');
  const own = shapeFor('Ozone Zeolite 2 MS', { pick: { c: ['#112233', 'rød'], u: '#ffffff' } });
  assert.deepEqual(own.color.c, ['#112233']);
  assert.equal(own.colorSrc, 'egen');
  assert.equal(cleanPick({ c: ['<script>'] }), null);
  assert.equal(cleanPick('  Flash  '), 'Flash');
});

test('valgt modell går foran koblingen av teksten', () => {
  assert.equal(shapeFor('Min gamle vinge', { model: 'ozone.zeolite-2' }).id, 'ozone.zeolite-2');
});

test('ukjente vinger får standardform uten fargevalg', () => {
  const u = shapeFor('Hjemmelaget skjerm');
  assert.equal(u.known, false);
  assert.equal(u.colorSrc, 'ingen');
  assert.equal(u.dims.length, 3);
});

test('nøkkelen for klubbpilotens farge er pilot og modell', () => {
  assert.equal(colorKey('fl-1', 'ozone.zeolite-2'), 'fl-1|ozone.zeolite-2');
});

test('valgt størrelse går foran størrelsen i teksten', () => {
  const s = shapeFor('Ozone Zeolite 2', { size: 'ML' });
  assert.equal(s.size, 'ML');
  assert.ok(s.sizes.includes('ML'));
  assert.equal(shapeFor('Ozone Zeolite 2 MS', { size: 'ML' }).size, 'ML');
});

test('seletøyet i 3D: eget valg går foran, ellers etter klassen', () => {
  assert.equal(shapeFor('Ozone Zeolite 2 ML').harness, 'pod');
  assert.equal(shapeFor('Nova Bantam 14').harness, 'light');
  assert.equal(shapeFor('Swing Mirage 2 RS 9.5').harness, 'light');
  assert.equal(shapeFor('Advance Bibeta 6').harness, 'tandem');
  assert.equal(shapeFor('Nova Bantam 14', { harness: 'pod' }).harness, 'pod');
  assert.equal(shapeFor('Nova Bantam 14', { harness: 'tull' }).harness, 'light');
  assert.equal(harnessFor('A'), 'open');
  assert.equal(harnessFor(''), 'pod');
});

test('figuren i 3D: bare nøytral, kvinne eller mann', () => {
  assert.equal(shapeFor('Nova Bantam 14').figure, '');
  assert.equal(shapeFor('Nova Bantam 14', { figure: 'f' }).figure, 'f');
  assert.equal(shapeFor('Ukjent vinge', { figure: 'm' }).figure, 'm');
  assert.equal(shapeFor('Nova Bantam 14', { figure: 'x' }).figure, '');
});

test('figuren foreslås ut fra fornavnet når ingen er valgt', async () => {
  const { figureFromName } = await import('../../src/firstnames.js');
  const { figureFor } = await import('../../src/wingshapes.js');
  assert.equal(figureFromName('Kari Nordmann'), 'f');
  assert.equal(figureFromName('Ola Nordmann'), 'm');
  assert.equal(figureFromName('Bjørn-Tore Prøve'), 'm');
  assert.equal(figureFromName('Kari-Anne Prøve'), 'f');
  assert.equal(figureFromName('Robin Prøve'), '');
  assert.equal(figureFromName(''), '');
  assert.equal(figureFor('', 'Kari Nordmann'), 'f');
  assert.equal(figureFor('m', 'Kari Nordmann'), 'm');
  assert.equal(figureFor('n', 'Kari Nordmann'), '');
});
