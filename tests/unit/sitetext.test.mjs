// Teksten om flystedene fra startstedsregisteret (src/sitetext.js). Oppdiktede steder og adresser på example.invalid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRoutes, parseSitePage, plain, registerPages, siteTextJob, siteTextRoutes, siteSummaryOf, PER_RUN } from '../../src/sitetext.js';

const data = { name: 'Testheia', launch: { lat: 61.1, lon: 10.1 }, launches: [{ directions: ['S', 'SW'], categories: ['PG'], text: 'Fra toppen.', lat: 61.10012, lon: 10.10034 }, { directions: ['N'], categories: null, text: 'Ikke egnet.' }],
  landings: [{ name: 'Jordet', lat: 61.09, lon: 10.12, primary: true }], parking: [{ name: 'Parkering', lat: 61.091, lon: 10.121 }],
  routes: [{ file: 'testheia-route.gpx', name: 'fra veien', lengthKm: 1.234, elevationGain: 412.4, fromMasl: 300, toMasl: 712, walkTimeMin: 40,
    line: [[61.091, 10.121], [61.1, 10.1]], profile: [[0, 300, 61.091, 10.121, 5], [10, 305, 61.095, 10.111, 5], [20, 712, 61.1, 10.1, 5]] }] };
const page = (extra = {}) => `<!doctype html><html><body>
<script type="application/json" id="site-data">${JSON.stringify({ ...data, ...extra.data })}</script>
<section class="hero"><img class="hero__img" src="/img/t-o-2400-a.jpeg" srcset="/img/t-o-800-a.webp 800w, /img/t-o-1200-a.webp 1200w" alt="">
<div class="hero__text"><span class="hero__eyebrow">Prøvekommune</span><h1>Testheia</h1><ul class="hero__chips"><li class="hero__status"><a href="#vaer">Vinden nå</a></li> <li>712 moh</li> <li>400 m ned</li> <li>PG</li></ul></div></section>
${extra.noLead ? '' : '<div class="lead"><p>Et rolig sted for &laquo;skliturer&raquo; &amp; termikk.</p></div>'}
<section class="block block--notice"><h2 id="h-hazards">Før du starter</h2>
<div class="hazard"><strong>Kabel</strong><span>Strømkabel over dalen. <script>alert(1)</script></span></div></section>
<section class="block"><h2 id="h-launch">Start og landing</h2>
<h3 id="h-launch-text">Start</h3><div class="prose"><p>Stor slette.</p><p>Gress om sommeren.</p></div>
<ul class="launch-list launch-list--categories"><li data-dirs="S SW"><span class="launch-list__badges"><span class="direction direction--primary">S</span></span>
<span class="launch-list__categories"><span class="tag">PG</span></span><span class="launch-list__texts"><span>Fra toppen.</span><span>Ved varden.</span></span></li>
<li data-dirs="N"><span class="launch-list__badges"><span class="direction direction--none">N</span></span><span class="launch-list__texts"><span>Ikke egnet.</span></span></li></ul>
<h3 id="h-landing">Landing</h3><p class="glide"><span class="glide__label">Glid til landing:</span> <strong>2 km, 400 m ned</strong></p><div class="prose"><p>Jordet ved veien.</p></div>
</section><section class="block"><h2 id="h-access">Adkomst</h2><div class="access-stats"><div><strong>2</strong> <span>km</span><small>Gangrute</small></div></div>
<dl><dt>Parkering</dt><dd>Ved veien.</dd></dl><a href="/flysteder/testheia/testheia-route.gpx" download>GPX</a></section>
<div class="image-grid"><figure><a href="/img/t-1-2400-a.jpeg" class="lightbox-link" data-caption="Oversikt" data-alt="Oversikt over Testheia" data-credit="Ola Test" data-license="CC BY 4.0"
 data-srcset-webp="/img/t-1-400-a.webp 400w, /img/t-1-800-a.webp 800w, /img/t-1-1600-a.webp 1600w"></a></figure></div><a href="#">Se alle 4 bilder</a>
<a href="https://example.invalid/fl.html?start_id=4242">Logg</a>
<section class="block"><details><summary><h2 id="h-log">Lenker</h2></summary><div class="link-group"><h3 class="link-group__title">Vær</h3>
<a class="btn" href="https://vaer.example.invalid/sted/1" target="_blank">Værsiden<span class="visually-hidden"> (åpnes i ny fane)</span></a><a class="btn" href="https://skjult.example.invalid/" hidden>Skjult</a></div>
<div class="link-group"><h3 class="link-group__title">Logg</h3><a class="big-btn" href="https://example.invalid/fl.html?start_id=4242"><span>Testheia i loggen</span></a></div>
<div class="link-group"><h3 class="link-group__title">Mer om stedet</h3><a class="big-btn" href="https://heis.example.invalid/"><span>Heisen<small>Åpningstider for heisen</small></span></a>
<a href="/flysteder/annet/">Intern</a><a href="http://usikker.example.invalid/">Usikker</a><a href="javascript:alert(1)">Skript</a></div></details></section>
<svg class="airspace-profile"><text class="airspace-profile__label">Landing 120 moh</text></svg>
<dl class="metadata"><dt>Sist endret</dt><dd>01.02.2026 av Test</dd><dt>Gjennomgått</dt><dd>03.01.2026 av Test</dd></dl></body></html>`;

test('plain gir ren tekst uten tagger og skript', () => {
  assert.equal(plain('<p>a &amp; <b>b</b></p><p>c</p><script>x()</script>'), 'a & b\nc');
});

test('leser det nødvendige fra en side', () => {
  const r = parseSitePage(page());
  assert.equal(r.name, 'Testheia');
  assert.equal(r.lead, 'Et rolig sted for «skliturer» & termikk.');
  assert.deepEqual(r.hazards, [{ title: 'Kabel', text: 'Strømkabel over dalen.' }]);
  assert.deepEqual(r.start.text, ['Stor slette.', 'Gress om sommeren.']);
  assert.deepEqual(r.start.launches[0], { dirs: ['S', 'SW'], cats: ['PG'], text: 'Fra toppen. Ved varden.', ok: true, q: null });
  assert.equal(r.start.launches[1].ok, false);
  assert.equal(r.landing.glide, '2 km, 400 m ned');
  assert.deepEqual(r.landing.text, ['Jordet ved veien.']);
  assert.deepEqual(r.access.stats, [{ value: '2', unit: 'km', label: 'Gangrute' }]);
  assert.deepEqual(r.access.facts, [{ label: 'Parkering', text: 'Ved veien.' }]);
  assert.equal(r.access.gpx, '/flysteder/testheia/testheia-route.gpx');
  assert.equal(r.photos[0].src, '/img/t-1-800-a.webp');
  assert.equal(r.photos[0].big, '/img/t-1-1600-a.webp');
  // Alle størrelsene, minst først, så nettleseren kan velge
  assert.deepEqual(r.photos[0].set.map((x) => x.w), [400, 800, 1600]);
  assert.deepEqual(r.hero.set, [{ src: '/img/t-o-800-a.webp', w: 800 }, { src: '/img/t-o-1200-a.webp', w: 1200 }]);
  assert.equal(r.photosTotal, 4);
  // Lenkene: gruppene som på siden, bare https, uten skjulte, uten lenken til startstedet hos kilden og uten registeret selv
  const l = parseSitePage(page(), 'https://register.example.invalid').links;
  assert.deepEqual(l, [
    { title: 'Vær', items: [{ text: 'Værsiden', note: null, href: 'https://vaer.example.invalid/sted/1' }] },
    { title: 'Mer om stedet', items: [{ text: 'Heisen', note: 'Åpningstider for heisen', href: 'https://heis.example.invalid/' }] },
  ]);
  assert.equal(r.updated, '01.02.2026');
  assert.equal(r.reviewed, '03.01.2026');
  assert.deepEqual(r.startIds, ['4242']);
  assert.equal(r.points.route.length, 3);
  assert.deepEqual(r.routes, [{ name: 'fra veien', km: 1.23, up: 412, from: 300, to: 712, walkMin: 40, gpx: '/flysteder/testheia/testheia-route.gpx',
    line: [[61.091, 10.121], [61.095, 10.111], [61.1, 10.1]], prof: [[0, 300], [10, 305], [20, 712]] }]);
  assert.equal(r.landingEle, 120);
  assert.deepEqual(r.hero, { area: 'Prøvekommune', chips: ['712 moh', '400 m ned', 'PG'], img: '/img/t-o-1200-a.webp', set: [{ src: '/img/t-o-800-a.webp', w: 800 }, { src: '/img/t-o-1200-a.webp', w: 1200 }] });
  assert.deepEqual(r.points.launches, [{ lat: 61.10012, lon: 10.10034, own: true, dirs: ['S', 'SW'], cats: ['PG'], ok: true, q: null, text: 'Fra toppen.' }, { lat: 61.1, lon: 10.1, own: false, dirs: ['N'], cats: [], ok: false, q: 'n', text: 'Ikke egnet.' }]);
  assert.ok(!JSON.stringify(r).includes('<'));
});

test('en start uten kategorier er egnet når lista ikke sier noe annet', () => {
  const r = parseSitePage(page({ data: { launches: [{ directions: ['S', 'SW'], categories: null, text: 'Fra toppen.' }, { directions: ['N'], categories: ['PG'], text: 'Ikke egnet.' }] } }));
  assert.deepEqual(r.points.launches.map((l) => [l.dirs.join(' '), l.ok]), [['S SW', true], ['N', false]]);
});

test('endret oppbygning gir feil i stedet for halv tekst', () => {
  assert.equal(parseSitePage('<html></html>').error, 'stedsdataene mangler');
  assert.equal(parseSitePage(page({ noLead: true })).error, 'ingressen mangler');
});

test('sidene fra oppsettet: én per sted, bare https og samme opprinnelse', () => {
  const pages = registerPages({ register: { sites: [
    { site: 'a', url: 'https://reg.example.invalid/flysteder/a/' }, { site: 'a', url: 'https://reg.example.invalid/flysteder/a/' },
    { site: 'b', url: 'http://reg.example.invalid/flysteder/b/' }, { site: 'c', url: 'https://other.example.invalid/c/' },
    { site: 'd', url: 'https://reg.example.invalid/flysteder/d/?x=1' }] } });
  assert.deepEqual(pages, [{ site: 'a', url: 'https://reg.example.invalid/flysteder/a/' }, { site: 'd', url: 'https://reg.example.invalid/flysteder/d/' }]);
});

// En liten falsk database med bare det jobben og API-et bruker
function fakeDb() {
  const rows = new Map();
  return { rows, prepare(sql) {
    let args = [];
    const st = { bind: (...a) => { args = a; return st; },
      all: async () => ({ results: [...rows.values()] }),
      first: async () => (/FROM site_texts/.test(sql) ? rows.get(args[0]) || null : null),
      run: async () => {
        if (/^DELETE/.test(sql)) rows.delete(args[0]);
        else if (/data, ok_at/.test(sql)) rows.set(args[0], { site: args[0], url: args[1], data: args[2], ok_at: args[3], tried_at: args[3], errors: 0 });
        else { const o = rows.get(args[0]) || { site: args[0], errors: 0 }; rows.set(args[0], { ...o, url: args[1], tried_at: args[2], errors: o.errors + 1, error: args[3] }); }
        return {};
      } };
    return st;
  } };
}
const cfg = (n) => JSON.stringify({ register: { sites: Array.from({ length: n }, (_, i) => ({ site: 's' + i, url: `https://reg.example.invalid/flysteder/s${i}/` })) } });

test('jobben henter rolig, beholder siste gode tekst og feiler når oppbygningen er endret', async () => {
  const DB = fakeDb(), env = { DB, SOURCES: cfg(PER_RUN + 5) };
  let calls = 0;
  const ok = async () => { calls++; return new Response(page(), { status: 200 }); };
  assert.match(await siteTextJob(env, { now: 1e12, fetcher: ok }), /20 sider/);
  assert.equal(calls, PER_RUN);
  await siteTextJob(env, { now: 1e12 + 3600e3, fetcher: ok });
  assert.equal(calls, PER_RUN + 5); // bare de som ikke er hentet siste døgn
  const before = DB.rows.get('s0').data;
  const broken = async () => new Response('<html>ny side</html>', { status: 200 });
  await assert.rejects(siteTextJob(env, { now: 1e12 + 30 * 3600e3, fetcher: broken }), /kunne ikke leses/);
  assert.equal(DB.rows.get('s0').data, before);
  assert.equal(DB.rows.get('s0').error, 'stedsdataene mangler');
});

test('gangrutene: linjen fra profilen når den er lengre, høyst 3 ruter og 300 punkter, høydemeter fra profilen', () => {
  const long = Array.from({ length: 1000 }, (_, i) => [i * 10, 100 + (i % 2 ? 1 : 0) + i * 0.5, 61 + i * 1e-4, 10]);
  const r = parseRoutes([{ line: [[61, 10], [61.1, 10]], profile: long, url: '/flysteder/x/x-route.gpx' }, { line: [[61, 10]] }, null, { line: [[1, 2], [3, 4]] }, { line: [[5, 6], [7, 8]] }]);
  assert.equal(r.length, 1); // en rute med ett punkt og null blir borte; bare de tre første ses på
  assert.equal(r[0].line.length, 300);
  assert.deepEqual(r[0].line.at(-1), [61.0999, 10]);
  assert.equal(r[0].prof.length, 120);
  assert.equal(r[0].up, 750); // annenhvert steg går 1,5 m opp, de andre 0,5 m ned
  assert.equal(r[0].gpx, '/flysteder/x/x-route.gpx');
  assert.equal(parseRoutes([{ line: [[61, 10], [62, 10]], url: 'https://annet.example.invalid/x.gpx' }])[0].gpx, null);
  assert.deepEqual(parseRoutes('x'), []);
});

test('API-et gir teksten med bildene og GPX-filene gjennom Workeren', async () => {
  const DB = fakeDb(), env = { DB, SOURCES: cfg(1) };
  await siteTextJob(env, { now: 1e12, fetcher: async () => new Response(page()) });
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
  const err = (status, message) => json({ error: message }, status);
  const res = await siteTextRoutes('/sitetext', 'GET', env, new URL('https://x.example.invalid/api/sitetext?site=s0'), { json, err });
  const j = await res.json();
  assert.equal(j.text.photos[0].src, 'api/sitetext/img/t-1-800-a.webp');
  assert.equal(j.text.photos[0].big, 'api/sitetext/img/t-1-1600-a.webp');
  assert.equal(j.text.photos[0].set[2].src, 'api/sitetext/img/t-1-1600-a.webp');
  assert.equal(j.text.access.gpx, undefined);
  assert.equal(j.text.routes[0].gpx, 'api/sitetext/gpx?site=s0&n=0');
  assert.ok(!JSON.stringify(j.text).includes('reg.example.invalid'));
  // GPX-filen hentes fra registeret og sendes videre som nedlasting, bare når den er en GPX-fil
  const real = globalThis.fetch, asked = [];
  try {
    // Fila fra registeret har tider, forfatter, enhet og kommentarer: bare punktene og høyden går videre
    const GPX = `<?xml version="1.0"?><gpx version="1.1" creator="Testenhet SN 123"><metadata><author><name>Test Person</name>
      <email id="test" domain="example.invalid"/></author><time>2026-06-01T10:00:00Z</time></metadata><trk><name>Fra fila</name><cmt>privat</cmt>
      <trkseg><trkpt lat="60.1" lon="10.1"><ele>100.5</ele><time>2026-06-01T10:00:00Z</time><extensions><hr>120</hr></extensions></trkpt>
      <!-- <trkpt lat="1" lon="1"/> --><trkpt lat="60.2" lon="10.2"><ele>150</ele></trkpt></trkseg></trk></gpx>`;
    globalThis.fetch = async (u) => { asked.push(String(u)); return new Response(GPX); };
    const g = await siteTextRoutes('/sitetext/gpx', 'GET', env, new URL('https://x.example.invalid/api/sitetext/gpx?site=s0&n=0'), { json, err });
    assert.equal(g.status, 200);
    const out = await g.text();
    assert.equal((out.match(/<trkpt /g) || []).length, 2);
    assert.match(out, /<trkpt lat="60.1" lon="10.1"><ele>100.5<\/ele><\/trkpt>/);
    for (const s of ['Test Person', 'example.invalid', '<time>', 'Testenhet', 'privat', 'Fra fila', '<hr>', 'lat="1"']) assert.ok(!out.includes(s), s);
    assert.equal(g.headers.get('Content-Type'), 'application/gpx+xml');
    assert.match(g.headers.get('Content-Disposition'), /filename="s0-gangrute\.gpx"/);
    assert.deepEqual(asked, ['https://reg.example.invalid/flysteder/testheia/testheia-route.gpx']);
    globalThis.fetch = async () => new Response('<html>ikke gpx</html>');
    assert.equal((await siteTextRoutes('/sitetext/gpx', 'GET', env, new URL('https://x.example.invalid/api/sitetext/gpx?site=s0&n=0'), { json, err })).status, 404);
    assert.equal((await siteTextRoutes('/sitetext/gpx', 'GET', env, new URL('https://x.example.invalid/api/sitetext/gpx?site=s0&n=2'), { json, err })).status, 404);
  } finally { globalThis.fetch = real; }
  const none = await (await siteTextRoutes('/sitetext', 'GET', env, new URL('https://x.example.invalid/api/sitetext?site=zz'), { json, err })).json();
  assert.equal(none.text, null);
  assert.equal(await siteTextRoutes('/sitetext/img/../x.webp', 'GET', env, new URL('https://x.example.invalid/'), { json, err }), null);
  // Bildene vaskes for metadata (fotograf, kamera, miniatyrbilde) før de sendes videre
  const webp = readFileSync(new URL('../fixtures/metaclean/test.webp', import.meta.url));
  try {
    globalThis.fetch = async () => new Response(webp, { headers: { 'Content-Type': 'image/webp' } });
    const im = await siteTextRoutes('/sitetext/img/t-1-800-a.webp', 'GET', env, new URL('https://x.example.invalid/'), { json, err });
    assert.equal(im.status, 200);
    const b = Buffer.from(await im.arrayBuffer());
    assert.ok(Buffer.from(webp).includes('Test Fotograf') && !b.includes('Test Fotograf') && !b.includes('XMP '));
    globalThis.fetch = async () => new Response('RIFF....WEBPtull', { headers: { 'Content-Type': 'image/webp' } });
    assert.equal((await siteTextRoutes('/sitetext/img/t-1-800-a.webp', 'GET', env, new URL('https://x.example.invalid/'), { json, err })).status, 404);
  } finally { globalThis.fetch = real; }
});

test('sammendraget til filtrene: retninger med vurdering, kategorier, nivå, farer og korteste gangrute', () => {
  const t = {
    hero: { area: 'Prøvekommune', chips: ['475 moh', '396 m ned', 'PP2', 'PG', 'Sommer og høst'] },
    hazards: [{ title: 'Kabel' }, { title: 'Luftrom' }],
    points: { launches: [
      { dirs: ['S', 'SE'], q: 'pm', cats: ['PG', 'SPG'], ok: true },
      { dirs: ['SE'], q: 'p', cats: [], ok: true },
      { dirs: ['N'], q: 'n', cats: [], ok: false },
    ] },
    routes: [{ km: 3.7, up: 440, walkMin: 60 }, { km: 2.1, up: 300, walkMin: 40 }],
  };
  assert.deepEqual(siteSummaryOf(t), { dirs: { S: 'p', SE: 'p' }, cats: ['PG', 'SPG'], level: 'PP2', area: 'Prøvekommune', hazards: 2, walk: { min: 40, km: 2.1, up: 300 } });
  assert.deepEqual(siteSummaryOf({}), { dirs: {}, cats: [], level: null, area: null, hazards: 0, walk: null });
});
