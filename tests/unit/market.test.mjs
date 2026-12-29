// Produsentregisteret (src/makers.js) og den ukentlige sjekken av nytt utstyr (src/market.js). Oppdiktede sider og
// adresser på example.invalid, så ingen kall går ut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAKERS, robotsAllows, modelLinks, maker } from '../../src/makers.js';
import { parseList, baseName, slugName, knownGlider, merge, marketJob, marketRoutes, readMakers } from '../../src/market.js';
import { SOURCES } from '../support/sources.mjs';
import { parseRegister } from '../../src/wings.js';

const X = 'example.invalid';
function fakeDb() {
  const kv = new Map();
  return { kv, prepare(sql) { return { bind: (...a) => ({
    first: async () => (/SELECT value/.test(sql) && kv.has(a[0]) ? { value: kv.get(a[0]) } : null),
    run: async () => { if (/INSERT INTO app_kv/.test(sql)) kv.set(a[0], a[1]); return {}; },
  }) }; } };
}
const row = (type, name, mk, no, d) => `<li class="rad"><b>${type} ${name}</b><i>${mk}</i><s>${no} (${d})</s></li>`;
const listPage = (rows) => `<ul>${rows.join('')}</ul>`;

test('produsentregisteret: navnene finnes i vingeregisteret, sidene er https, og lenkemønstrene er gyldige', () => {
  const brands = new Set(parseRegister().brands.map((b) => b.name));
  for (const m of MAKERS) {
    assert.ok(brands.has(m.name), `${m.name} finnes ikke i vingeregisteret`);
    assert.match(m.site, /^https:\/\//);
    for (const p of m.pages) {
      assert.ok(['glider', 'harness', 'reserve', 'mixed'].includes(p.kind), `${m.name}: ${p.kind}`);
      assert.match(p.url, /^https:\/\//);
      assert.doesNotThrow(() => new RegExp(p.link));
      assert.match(p.link, /\(/, `${m.name}: lenkemønsteret mangler gruppe for navnet`);
    }
    if (m.robots === false) assert.equal(m.pages.length, 0, `${m.name} stenger for roboter og skal ikke ha sider`);
  }
  assert.equal(maker('ozone').name, 'Ozone');
  assert.equal(maker('Advance').robots, false);
});

test('robotreglene for alle roboter følges', () => {
  const t = 'User-agent: *\nDisallow: /privat/\nAllow: /privat/ok\nDisallow: /*.json$\n\nUser-agent: annen\nDisallow: /';
  assert.equal(robotsAllows(t, '/'), true);
  assert.equal(robotsAllows(t, '/privat/x'), false);
  assert.equal(robotsAllows(t, '/privat/ok/1'), true);
  assert.equal(robotsAllows(t, '/a/b.json'), false);
  assert.equal(robotsAllows(t, '/a/b.jsonx'), true);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /', '/en'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow:', '/en'), true);
  assert.equal(robotsAllows('', '/en'), true);
});

test('lenkene til modellene leses fra siden, uten dubletter og sider som ikke er modeller', () => {
  const page = { kind: 'glider', url: `https://p.${X}/vinger`, link: '^/vinger/([a-z0-9-]+)$' };
  const html = '<a href="/vinger/alfa-2">A</a><a href="/vinger/alfa-2">A</a><a href="/vinger/beta">B</a><a href="/seler/x">S</a><a href="/vinger/tilbehor">T</a>';
  assert.deepEqual(modelLinks(html, page, ['tilbehor']), [{ slug: 'alfa-2', url: `https://p.${X}/vinger/alfa-2` }, { slug: 'beta', url: `https://p.${X}/vinger/beta` }]);
});

test('navnene ryddes: størrelsen tas bort, lenken blir et navn, og merket må stå i navnet', () => {
  assert.equal(baseName('Skywalk Chili 6 75'), 'Skywalk Chili 6');
  assert.equal(baseName('Ozone Zeolite 2 MS'), 'Ozone Zeolite 2');
  assert.equal(baseName('Testvinge 125+'), 'Testvinge');
  assert.equal(baseName('Gin Boomerang 12 S'), 'Gin Boomerang 12');
  assert.equal(slugName('mito-3-rs'), 'Mito 3 RS');
  assert.equal(knownGlider('Ozone Zeolite 2'), 'ozone.zeolite-2');
  assert.equal(knownGlider('Skywalk chili6'), 'skywalk.chili-6');
  assert.equal(knownGlider('Oppdiktet Pulse'), null, 'en modell med samme navn hos en annen produsent er ikke kjent');
});

test('testlista leses med formatet fra oppsettet', () => {
  const html = listPage([row('Vinge', 'Ozone Zeolite 2 MS', 'Testfabrikk AS', 'TEST-1', '02.03.2026'), '<li class="rad"><i>uten navn</i></li>']);
  assert.deepEqual(parseList(html, SOURCES.server.market.format), [{ name: 'Ozone Zeolite 2 MS', maker: 'Testfabrikk AS', test: 'TEST-1', date: '2026-03-02' }]);
  assert.deepEqual(parseList(html, null), []);
  // Tegn i navnet leses én gang: &amp;lt; blir &lt;, ikke <
  assert.equal(parseList(listPage([row('Vinge', 'Pr&uuml;fe &amp;lt;1&amp;gt; &#39;X&#39;', 'A', 'T', '01.01.2026')]), SOURCES.server.market.format)[0].name, "Prüfe &lt;1&gt; 'X'");
});

test('første gang er seler og nødskjermer kjent fra før, mens vinger som mangler i registeret, alltid er nye', () => {
  const w = { runs: {}, items: {} };
  const found = [
    { key: 'a', kind: 'glider', maker: 'Ozone', model: 'Zeolite 2', via: 'maker' },
    { key: 'b', kind: 'glider', maker: 'Ozone', model: 'Oppdiktet 9', via: 'maker' },
    { key: 'c', kind: 'harness', maker: 'Ozone', model: 'Sele 1', via: 'maker' },
  ];
  assert.equal(merge(w, found, { first: true, today: '2026-01-01' }), 1);
  assert.deepEqual([w.items.a.state, w.items.b.state, w.items.c.state], ['known', 'new', 'baseline']);
  assert.equal(w.items.a.id, 'ozone.zeolite-2');
  w.items.b.state = 'seen';
  assert.equal(merge(w, [...found, { key: 'd', kind: 'reserve', maker: 'Ozone', model: 'Skjerm 2', via: 'maker' }], { first: false, today: '2026-01-08' }), 1);
  assert.equal(w.items.b.state, 'seen', 'skjult forblir skjult');
  assert.equal(w.items.d.state, 'new');
  assert.equal(w.items.c.seen, '2026-01-08');
});

test('jobben leser testlista og produsentene én gang i uka, og bare eieren ser og skjuler funnene', async () => {
  const DB = fakeDb(), env = { DB, SOURCES: JSON.stringify(SOURCES) };
  const calls = [];
  const pages = {
    [`https://liste.${X}/vinger`]: listPage([row('Vinge', 'Ozone Zeolite 2 MS', 'Testfabrikk', 'T-1', '01.12.2026'), row('Vinge', 'Ozone Zeolite 2 ML', 'Testfabrikk', 'T-2', '05.12.2026'), row('Vinge', 'Oppdiktet Alfa 3 S', 'Oppdiktet AS', 'T-3', '10.12.2026')]),
    [`https://liste.${X}/seler`]: listPage([row('Sele', 'Oppdiktet Sele M', 'Oppdiktet AS', 'S-1', '10.12.2026')]),
  };
  const fetcher = async (url) => { calls.push(url); return pages[url] ? new Response(pages[url]) : new Response('nei', { status: 404 }); };
  const makers = [];
  const res = await marketJob(env, { now: Date.parse('2026-12-29T12:00:00Z'), fetcher, pause: 0, makers });
  assert.match(res, /^1 nye/);
  const w = JSON.parse(DB.kv.get('market:watch'));
  const byModel = Object.fromEntries(Object.values(w.items).map((x) => [x.model, x]));
  assert.equal(byModel['Ozone Zeolite 2'].state, 'known');
  assert.equal(byModel['Ozone Zeolite 2'].date, '2026-12-05', 'nyeste test for modellen');
  assert.equal(byModel['Oppdiktet Alfa 3'].state, 'new');
  assert.equal(byModel['Oppdiktet Sele'].state, 'baseline');
  // Neste kjøring samme uke gjør ingenting
  const n = calls.length;
  assert.equal(await marketJob(env, { now: Date.parse('2026-12-30T12:00:00Z'), fetcher, pause: 0, makers }), 'venter til neste uke');
  assert.equal(calls.length, n);
  // Lista: bare eieren
  const h = { json: (b, s = 200) => ({ s, b }), err: (s, msg) => ({ s, msg }), readBody: async (r) => r };
  assert.equal((await marketRoutes('/wings/market', 'GET', null, env, false, h)).s, 403);
  const v = await marketRoutes('/wings/market', 'GET', null, env, true, h);
  assert.equal(v.b.label, 'Testlista');
  assert.deepEqual(v.b.items.map((x) => x.model), ['Oppdiktet Alfa 3']);
  const key = v.b.items[0].key;
  assert.equal((await marketRoutes('/wings/market/seen', 'POST', { key }, env, false, h)).s, 403);
  assert.equal((await marketRoutes('/wings/market/seen', 'POST', { key }, env, true, h)).b.ok, true);
  assert.equal((await marketRoutes('/wings/market', 'GET', null, env, true, h)).b.items[0].state, 'seen');
  assert.equal((await marketRoutes('/wings/market/seen', 'POST', { key: 'finnes.ikke' }, env, true, h)).s, 404);
});

test('produsentsidene leses bare når robotreglene tillater det', async () => {
  const makers = [
    { name: 'Ozone', site: `https://a.${X}/`, pages: [{ kind: 'glider', url: `https://a.${X}/vinger`, link: '^/vinger/([a-z0-9-]+)$' }] },
    { name: 'Nova', site: `https://b.${X}/`, pages: [{ kind: 'glider', url: `https://b.${X}/vinger`, link: '^/vinger/([a-z0-9-]+)$' }] },
    { name: 'Advance', site: `https://c.${X}/`, robots: false, pages: [] },
  ];
  const calls = [];
  const fetcher = async (url) => {
    calls.push(url);
    if (url === `https://b.${X}/robots.txt`) return new Response('User-agent: *\nDisallow: /');
    if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    return new Response('<a href="/vinger/zeolite-2">Z</a><a href="/vinger/ny-vinge">N</a>');
  };
  const r = await readMakers(makers, fetcher, 0);
  assert.deepEqual(r.blocked, ['Nova', 'Advance']);
  assert.ok(!calls.includes(`https://b.${X}/vinger`), 'siden som stenger for roboter, leses ikke');
  assert.ok(!calls.some((u) => u.includes(`c.${X}`)));
  assert.deepEqual(r.found.map((f) => f.model), ['Zeolite 2', 'Ny Vinge']);
});
