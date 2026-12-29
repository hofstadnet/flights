// Fakta om modellene i vingeregisteret (src/wingspecs.js): at dataene henger sammen med registeret og 3D-målene, at
// lenkene går til produsenten og testorganene, og at ingenting lagres to ganger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPECS, wingInfo, makerLink, testLinks } from '../../src/wingspecs.js';
import { SHAPES } from '../../src/wingshapes.js';
import { modelById } from '../../src/wings.js';
import { SOURCES } from '../support/sources.mjs';

const KEYS = new Set(['w', 'kg', 'en', 'ltf', 'ar', 'a', 'sp', 'tr', 'lab', 'no', 'd', 'ev']);
const norm = (k) => String(k).toUpperCase();

test('hver modell i SPECS finnes i registeret, og feltene er gyldige', () => {
  assert.ok(Object.keys(SPECS).length > 100, 'minst 100 modeller');
  for (const [id, r] of Object.entries(SPECS)) {
    assert.ok(modelById(id), `${id} finnes ikke i registeret`);
    if (r.url) assert.match(r.url, /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//, `${id}: lenken`);
    if (r.url) assert.match(r.read || '', /^20\d\d-\d\d-\d\d$/, `${id}: datoen siden ble lest`);
    if (r.year != null) assert.ok(Number.isInteger(r.year) && r.year > 1985 && r.year <= 2027, `${id}: året`);
    if (r.cells != null) assert.ok(Number.isInteger(r.cells) && r.cells > 5 && r.cells < 150, `${id}: celler`);
    for (const [size, s] of Object.entries(r.sizes || {})) {
      const at = `${id} ${size}`;
      for (const k of Object.keys(s)) assert.ok(KEYS.has(k), `${at}: ukjent felt ${k}`);
      if (s.w) assert.ok(s.w.length === 2 && s.w[0] > 20 && s.w[0] < s.w[1] && s.w[1] < 300, `${at}: vektområdet ${s.w}`);
      if (s.kg != null) assert.ok(s.kg > 0.5 && s.kg < 15, `${at}: vingevekt ${s.kg}`);
      if (s.en) assert.ok(['A', 'B', 'C', 'D', 'CCC'].includes(s.en), `${at}: klasse ${s.en}`);
      if (s.ltf) assert.ok(['1', '1-2', '2', '2-3', '3'].includes(s.ltf), `${at}: LTF ${s.ltf}`);
      if (s.ar != null) assert.ok(s.ar > 3 && s.ar < 9, `${at}: sideforhold ${s.ar}`);
      if (s.d) assert.match(s.d, /^(19|20)\d\d-\d\d-\d\d$/, `${at}: testdato`);
      assert.ok([s.tr, s.lab].filter(Boolean).length <= 1, `${at}: høyst én test`);
      if (s.lab) assert.ok(['EAPR', 'Air Turquoise'].includes(s.lab), `${at}: testorgan ${s.lab}`);
    }
  }
});

test('celler, areal og spenn står ikke både her og i 3D-målene', () => {
  for (const [id, r] of Object.entries(SPECS)) {
    const sh = SHAPES[id];
    if (!sh) continue;
    if (sh.cells) assert.equal(r.cells, undefined, `${id}: cellene står alt i SHAPES`);
    for (const [size, s] of Object.entries(r.sizes || {})) {
      const d = Object.entries(sh.sizes || {}).find(([k]) => norm(k) === norm(size))?.[1];
      if (d && d[0] != null) assert.equal(s.a, undefined, `${id} ${size}: arealet står alt i SHAPES`);
      if (d && d[1] != null) assert.equal(s.sp, undefined, `${id} ${size}: spennet står alt i SHAPES`);
    }
  }
});

test('modellsiden får fakta fra begge stedene, og lenkene går til produsenten og testorganene', () => {
  const z = wingInfo('ozone.zeolite-2');
  assert.equal(z.name, 'Ozone Zeolite 2');
  assert.equal(z.link.url, 'https://flyozone.com/paragliders/products/gliders/zeolite-2');
  assert.equal(z.cells, 71); // fra SHAPES
  const ms = z.sizes.find((s) => s.size === 'MS');
  assert.equal(ms.area, 22); // fra SHAPES
  assert.deepEqual(ms.w, [80, 95]);
  assert.equal(ms.kg, 3.03);
  assert.equal(ms.en, 'D');
  assert.equal(wingInfo('finnes.ikke'), null);
  // En modell uten fakta gir likevel navn og klasse fra registeret
  const empty = wingInfo('flying-planet.spirit');
  assert.equal(empty.sizes.length, 0);
  assert.equal(empty.link, null);
  // Kilden til 3D-målene brukes som lenke når SPECS ikke har noen; håndbøker merkes som PDF
  for (const [id, s] of Object.entries(SHAPES)) {
    const l = makerLink(id);
    if (!SPECS[id]?.url && /https:/.test(s.src || '')) assert.ok(l && l.url.startsWith('https://'), id);
  }
  // Tester hos Air Turquoise får ingen lenke: vilkårene der tillater ikke dyplenker
  assert.deepEqual(testLinks({ lab: 'Air Turquoise', no: 'GS_0446.2011', d: '2011-10-04' }).map((t) => [t.by, t.no, t.url]), [['Air Turquoise', 'GS_0446.2011', null]]);
  for (const r of Object.values(SPECS)) for (const s of Object.values(r.sizes || {})) for (const t of testLinks(s)) assert.ok(!t.url || !t.url.includes('para-test'));
  // Navnet på testorganet bak lista og lenkemalene kommer fra oppsettet (links.wingtest), ikke fra repoet
  const T = SOURCES.links.wingtest;
  assert.deepEqual(testLinks({ tr: -875, no: 'GS-01-1667-07', d: '2007-05-22', ev: -3353 }, T).map((t) => [t.by, t.kind, t.url]), [
    ['Testorganet', 'test', 'https://tester.example.invalid/rapport?id=-875'],
    ['Vurderingen', 'rating', 'https://tester.example.invalid/vurdering/-3353'],
  ]);
  assert.deepEqual(testLinks({ tr: -875, no: 'GS-01-1667-07', ev: -3353 }).map((t) => [t.by, t.no, t.url]), [[null, 'GS-01-1667-07', null]], 'uten oppsett: nummeret uten lenke');
  assert.ok(wingInfo('ozone.zeolite-2', T).sizes.length);
  assert.deepEqual(testLinks({ lab: 'EAPR', no: 'EAPR-GS-7166/09' }).map((t) => [t.by, t.url]), [['EAPR', null]]);
});
