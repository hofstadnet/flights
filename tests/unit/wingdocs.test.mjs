// Dokumentene til modellene i vingeregisteret (src/wingdocs.js): at de henger sammen med registeret, bare lenker til
// produsentens eget domene, og at modellsiden får dem med lineplanen først.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOCS, DOC_KINDS, MAKER_DOCS, DOCS_READ } from '../../src/wingdocs.js';
import { SPECS, wingInfo } from '../../src/wingspecs.js';
import { modelById } from '../../src/wings.js';

const root = (url) => new URL(url).hostname.split('.').slice(-2)[0];

test('hver modell i DOCS finnes i registeret, og feltene er gyldige', () => {
  assert.ok(Object.keys(DOCS).length > 100, 'minst 100 modeller');
  assert.match(DOCS_READ, /^20\d\d-\d\d-\d\d$/);
  for (const [id, docs] of Object.entries(DOCS)) {
    assert.ok(modelById(id), `${id} finnes ikke i registeret`);
    assert.ok(docs.length, `${id}: tom liste`);
    const seen = new Set();
    for (const d of docs) {
      for (const k of Object.keys(d)) assert.ok(['k', 'url', 'lang', 'size'].includes(k), `${id}: ukjent felt ${k}`);
      assert.ok(DOC_KINDS.includes(d.k), `${id}: ukjent type ${d.k}`);
      assert.match(d.url, /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//, `${id}: lenken`);
      assert.ok(!seen.has(d.url), `${id}: samme fil to ganger`);
      seen.add(d.url);
      if (d.lang) for (const l of d.lang) assert.ok(['en', 'de', 'fr', 'it', 'es'].includes(l), `${id}: språk ${l}`);
      if (d.size) assert.match(d.size, /^(\d{2}|XXS|XS|S|MS|M|ML|L|XL|XXL)$/, `${id}: størrelse ${d.size}`);
    }
  }
});

test('lenkene går til produsentens eget domene, det samme som modellsiden', () => {
  for (const [id, docs] of Object.entries(DOCS)) {
    const page = SPECS[id] && SPECS[id].url;
    assert.ok(page, `${id}: dokumentene er funnet på modellsiden i SPECS`);
    const want = root(page) === 'flyozone' ? 'flyozone' : root(page);
    for (const d of docs) assert.equal(root(d.url), want, `${id}: ${d.url} er ikke hos produsenten`);
  }
  for (const [brand, url] of Object.entries(MAKER_DOCS)) {
    assert.match(url, /^https:\/\//, brand);
  }
});

test('modellsiden får dokumentene med lineplanen først, og produsentens nedlastinger når vi ikke har egne', () => {
  const f = wingInfo('nova.factor');
  assert.equal(f.docs[0].k, 'lines');
  assert.ok(f.docs.some((d) => d.k === 'manual'));
  assert.equal(f.docsRead, DOCS_READ);
  assert.equal(f.makerDocs, null);
  // Størrelsene får projisert spenn, rotkorde og linelengde fra 3D-målene
  const s19 = f.sizes.find((s) => s.size === '19');
  assert.equal(s19.pspan, 9.04);
  assert.equal(s19.lines, 6.67);
  // Ozone: mappen hos produsenten når modellsiden har den, ellers nedlastingssiden
  assert.deepEqual(wingInfo('ozone.zeolite-2').docs.map((d) => d.k), ['folder']);
  const rush = wingInfo('ozone.rush-4');
  assert.equal(rush.docs.length, 0);
  assert.equal(rush.makerDocs, MAKER_DOCS.Ozone);
  // Produsent uten nedlastingsside her: ingen lenke
  const none = wingInfo('flying-planet.spirit');
  assert.deepEqual([none.docs, none.makerDocs, none.docsRead], [[], null, null]);
});
