// Produsentsidene (src/makerinfo.js): profilene, generasjonene og siden for én produsent. Oppdiktede funn fra sjekken
// av markedet, med adresser på example.invalid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PROFILES, NORDIC, generation, families, makerList, makerPage, makerSlug } from '../../src/makerinfo.js';
import { parseRegister } from '../../src/wings.js';

test('generasjonen i modellnavnet', () => {
  assert.deepEqual(generation('Rush 6'), { base: 'Rush', gen: 6 });
  assert.deepEqual(generation('Ion 6 Light'), { base: 'Ion Light', gen: 6 });
  assert.deepEqual(generation('Buzz Z7'), { base: 'Buzz Z', gen: 7 });
  assert.deepEqual(generation('Mojo'), { base: 'Mojo', gen: 1 });
  assert.deepEqual(generation('R10.2'), { base: 'R10.2', gen: 1 });
  assert.deepEqual(generation('Alpina 4 GT'), { base: 'Alpina GT', gen: 4 });
  assert.equal(generation('Mag2lite').gen, 1);
});

test('familiene står med eldste først, og modeller uten flere generasjoner er ikke med', () => {
  const f = families([{ id: 'x.a-3', model: 'A 3' }, { id: 'x.a', model: 'A' }, { id: 'x.a-2', model: 'A 2' }, { id: 'x.solo', model: 'Solo' }]);
  assert.deepEqual(f, [{ base: 'A', ids: ['x.a', 'x.a-2', 'x.a-3'] }]);
});

test('profilene gjelder produsenter i vingeregisteret, med https og logo som finnes', () => {
  const brands = new Set(parseRegister().brands.map((b) => b.name));
  for (const [name, p] of Object.entries(PROFILES)) {
    assert.ok(brands.has(name), `${name} finnes ikke i vingeregisteret`);
    if (p.site) assert.match(p.site, /^https:\/\//);
    if (p.logo) {
      const file = new URL(`../../public/img/makers/${p.logo}.png`, import.meta.url);
      assert.ok(existsSync(file), `mangler logo for ${name}`);
      assert.deepEqual([...readFileSync(file).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${name}: ikke PNG`);
      assert.ok(['light', 'dark'].includes(p.bg), `${name}: bg`);
    }
  }
  assert.ok(NORDIC.includes('160'));
});

test('lista over produsentene har alle i registeret, med slug og antall modeller', () => {
  const list = makerList();
  assert.equal(list.length, parseRegister().brands.length);
  const oz = list.find((m) => m.name === 'Ozone');
  assert.equal(oz.slug, 'ozone');
  assert.equal(oz.logo, 'img/makers/ozone.png');
  assert.ok(oz.models > 50);
  assert.equal(makerSlug('ozone'), 'ozone');
  assert.equal(makerSlug('Finnes ikke'), null);
});

test('siden for én produsent: modellene, generasjonene og seler og nødskjermer fra sjekken', () => {
  const watch = { items: {
    a: { kind: 'harness', maker: 'Ozone', model: 'Testsele', via: 'maker', url: 'https://example.invalid/sele', state: 'baseline' },
    b: { kind: 'harness', maker: 'Ozone', model: 'Testsele', via: 'list', date: '2026-05-01', state: 'new' },
    c: { kind: 'reserve', maker: 'Ozone', model: 'Testskjerm', via: 'list', date: '2025-01-01', state: 'seen' },
    d: { kind: 'harness', maker: 'Nova', model: 'Annen sele', via: 'maker', url: 'https://example.invalid/annen', state: 'new' },
    e: { kind: 'glider', maker: 'Ozone', model: 'Ny vinge', via: 'maker', url: 'https://example.invalid/vinge', state: 'new' },
    f: { kind: 'reserve', maker: 'Ozone', model: 'Usikker', via: 'maker', url: 'http://example.invalid/x', state: 'new' },
  } };
  const p = makerPage('ozone', (id) => (id === 'ozone.rush-6' ? { year: 2024, link: { url: 'https://example.invalid/rush' } } : null), watch);
  assert.equal(p.maker.name, 'Ozone');
  assert.equal(p.maker.country, 'Frankrike');
  const rush = p.models.find((m) => m.id === 'ozone.rush-6');
  assert.equal(rush.year, 2024);
  assert.equal(rush.link, 'https://example.invalid/rush');
  const fam = p.families.find((f) => f.base === 'Rush');
  assert.deepEqual(fam.ids.slice(0, 2), ['ozone.rush', 'ozone.rush-2']);
  assert.equal(fam.ids.at(-1), 'ozone.rush-6');
  assert.deepEqual(p.gear, [
    { kind: 'harness', model: 'Testsele', url: 'https://example.invalid/sele', date: '2026-05-01' },
    { kind: 'reserve', model: 'Testskjerm', url: null, date: '2025-01-01' },
    { kind: 'reserve', model: 'Usikker', url: null, date: null },
  ]);
  assert.equal(makerPage('finnes-ikke'), null);
  assert.deepEqual(makerPage('nova').gear, []);
});

test('en kort merknad om produsenten følger med til siden', () => {
  const m = makerList().find((x) => x.name === 'Flight Design');
  assert.match(m.note, /tidligere/);
  assert.equal(makerList().find((x) => x.name === 'Ozone').note, null);
});

test('andre navn på samme produsent følger med, og registeret kobler dem', () => {
  const f = makerList().find((x) => x.name === 'Finsterwalder');
  assert.ok(f.aka.includes('Charly'));
  const b = parseRegister().brands.find((x) => x.name === 'Finsterwalder');
  assert.ok(b.aliases.includes('charly'));
});

test('Seedwings og Seedwings Europe er to produsenter, og bare merket gjettes ikke til en av dem', async () => {
  const { matchGlider } = await import('../../src/wings.js');
  assert.equal(matchGlider('Seedwings Sensor 510').id, 'seedwings.sensor');
  assert.equal(matchGlider('Seedwings Vertigo').id, 'seedwings-europe.vertigo');
  assert.equal(matchGlider('Seedwings').why, 'merke');
});
