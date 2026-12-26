// Kommende konkurranser (src/competitions.js): tolking av kildene, lagring, avlyste konkurranser, tomme kilder og
// sammenslåing av samme konkurranse fra begge kildene. Alle konkurranser, steder og lenker er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { compSchema, compRoutes, manualItem, parsePaged, parseEmbedded, refreshCompetitions, mergeCompetitions } from '../../src/competitions.js';

// Oppdiktede kilder i oppsettet for kildene
const CFG = { paged: { base: 'https://konk-a.example.invalid', label: 'Kilde A' }, embedded: { base: 'https://konk-b.example.invalid', label: 'Kilde B', var: 'TESTDATA' } };
const SOURCES = JSON.stringify({ server: { competitions: CFG } });

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const run = (sql, a) => db.prepare(sql).run(...a);
  const stmt = (sql, a = []) => ({
    sql, a,
    bind: (...b) => stmt(sql, b),
    first: async () => db.prepare(sql).get(...a) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...a) }),
    run: async () => run(sql, a),
  });
  return {
    prepare: (sql) => stmt(sql),
    batch: async (list) => { db.exec('BEGIN'); try { list.forEach((s) => run(s.sql, s.a)); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}

const parseEmb = (html) => parseEmbedded(html, CFG.embedded.base, CFG.embedded.var);
const pagedEvent = (slug, title, start, end, extra = {}) => ({
  eventLink: `/event/${slug}`, eventTitle: title, start, end, cityTitle: 'Fjellby', countryIso3: 'ESP', countryTitle: 'Spain',
  faiCategory: 2, participantsCount: 80, latitude: '42.1', longitude: '1.2', ...extra,
});
const embPage = (list) => `<html><script>
window.TESTDATA.eventLists = ${JSON.stringify({ 'current-events': { content: [] }, 'next-events': { content: list } })};
</script></html>`;
const embEvent = (slug, title, start, end, extra = {}) => ({
  id: 1, url: `/${slug}`, title, start_date: start, end_date: end, sport: 0, status: 1, place: 'Fjellby, Spain',
  country: { ioc_code: 'ESP', name: 'Spain' }, lat: 42.1, lon: 1.2, ...extra,
});

function fakeFetch(pages) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const u = new URL(url);
    if (u.hostname === 'konk-a.example.invalid') {
      const p = pages.paged;
      if (p instanceof Error) throw p;
      if (u.searchParams.get('search[pg]') !== 'paragliding-xc') return new Response(JSON.stringify({ events: [], pagesCount: 0 }));
      const n = +u.searchParams.get('search[page]');
      return new Response(JSON.stringify({ events: p[n] || [], pagesCount: p.length }), { headers: { 'Content-Type': 'application/json' } });
    }
    if (u.hostname === 'konk-b.example.invalid') return new Response(pages.embedded, { headers: { 'Content-Type': 'text/html' } });
    throw new Error('Uventet adresse ' + url);
  };
  fn.calls = calls;
  return fn;
}

test('kilde A: felter, kategori, hike & fly og andre grener som utelates', () => {
  const list = parsePaged({ events: [
    pagedEvent('fjell-open-2027', 'Fjell Open 2027', '2027/05/01', '2027/05/07'),
    pagedEvent('topp-hike-fly', 'Topp Hike & Fly', '2027/06/01', '2027/06/03', { faiCategory: null, latitude: '' }),
    pagedEvent('bratt-race', 'Bratt Race', '2027/06/10', '2027/06/12', { primaryDiscipline: 'paragliding-hike-fly', countryIso3: 'zaf', countryTitle: 'RSA' }),
    pagedEvent('acro-cup', 'Testdal Acro Cup', '2027/06/01', '2027/06/03'),
    pagedEvent('liga', 'Testliga hele året', '2027/01/01', '2027/12/31'),
    { eventLink: 'javascript:alert(1)', eventTitle: 'Uten id', start: '2027/01/01', end: '2027/01/02' },
  ] }, 'xc', CFG.paged.base);
  assert.equal(list.length, 3);
  assert.deepEqual([list[2].kind, list[2].country, list[2].country_name], ['hf', 'ZAF', null], 'grenen fra kilde A, og landkoden er ikke et navn');
  assert.deepEqual(list[0], { id: 'paged:fjell-open-2027', source: 'paged', name: 'Fjell Open 2027', start: '2027-05-01', end: '2027-05-07', place: 'Fjellby',
    country: 'ESP', country_name: 'Spain', lat: 42.1, lon: 1.2, category: 'cat2', kind: 'xc', url: 'https://konk-a.example.invalid/event/fjell-open-2027', pilots: 80 });
  assert.equal(list[1].kind, 'hf');
  assert.equal(list[1].category, 'none');
  assert.equal(list[1].lat, null);
});

test('kilde B: listen i siden, landkoder fra OL og lenker bare med http', () => {
  const list = parseEmb(embPage([
    embEvent('dal-cup-2027', 'Dal Cup 2027', '2027-07-01', '2027-07-05', { country: { ioc_code: 'SUI', name: 'Switzerland' }, place: 'Testdal, Bygd, Switzerland' }),
    embEvent('hg', 'Hang', '2027-07-01', '2027-07-05', { sport: 1 }),
    embEvent('ekstern', 'Ekstern konkurranse', '2027-08-01', '2027-08-02', { status: -1, googleplus_url: 'javascript:alert(1)' }),
  ]));
  assert.equal(list.length, 1);
  assert.equal(list[0].country, 'CHE');
  assert.equal(list[0].place, 'Testdal, Bygd');
  assert.equal(list[0].url, 'https://konk-b.example.invalid/dal-cup-2027');
  assert.deepEqual(parseEmb('<html>endret side</html>'), []);
});

test('henting: lagrer, merker første kjøring, fjerner avlyste og lar tomme kilder stå', async () => {
  const db = fakeD1();
  await compSchema(db);
  const now = Date.UTC(2027, 0, 10);
  let f = fakeFetch({
    paged: [[pagedEvent('a', 'Fjell Open', '2027/05/01', '2027/05/03')], [pagedEvent('b', 'Bre Trophy', '2027/06/01', '2027/06/03')]],
    embedded: embPage([embEvent('c', 'Dal Cup', '2027-07-01', '2027-07-03')]),
  });
  assert.deepEqual(await refreshCompetitions(db, f, now, CFG), { paged: 2, embedded: 1 });
  assert.equal(f.calls.filter((u) => u.includes('konk-a')).length, 3, 'to sider XC og én side hike & fly fra kilde A');
  let rows = (await db.prepare('SELECT id, initial FROM competitions ORDER BY id').all()).results;
  assert.deepEqual(rows.map((r) => [r.id, r.initial]), [['embedded:c', 1], ['paged:a', 1], ['paged:b', 1]]);

  // Andre kjøring: b er avlyst, d er ny. Kilde B har endret siden og gir ingenting.
  f = fakeFetch({ paged: [[pagedEvent('a', 'Fjell Open', '2027/05/01', '2027/05/03'), pagedEvent('d', 'Ny Open', '2027/08/01', '2027/08/03')]], embedded: '<html></html>' });
  await refreshCompetitions(db, f, now + 6 * 3600e3, CFG);
  rows = (await db.prepare('SELECT id, initial FROM competitions ORDER BY id').all()).results;
  assert.deepEqual(rows.map((r) => [r.id, r.initial]), [['embedded:c', 1], ['paged:a', 1], ['paged:d', 0]]);
  const src = (await db.prepare('SELECT * FROM comp_sources ORDER BY source').all()).results;
  assert.equal(src[0].source, 'embedded');
  assert.equal(src[0].empty_runs, 1);
  assert.equal(src[1].empty_runs, 0);

  // En kilde som feiler, teller som tom og sletter ingenting
  f = fakeFetch({ paged: new Error('nede'), embedded: '' });
  await refreshCompetitions(db, f, now + 12 * 3600e3, CFG);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM competitions').first()).n, 3);
});

test('sammenslåing: samme konkurranse fra begge kildene blir én, med kilde A først', () => {
  const base = { place: null, lat: null, lon: null, category: null, kind: 'xc', pilots: null, first_seen: 1, initial: 0, country_name: null };
  const merged = mergeCompetitions([
    { ...base, id: 'embedded:x', source: 'embedded', name: 'Fjell Open 2027', start: '2027-05-01', end: '2027-05-07', country: 'ESP', url: 'https://konk-b.example.invalid/x', lat: 42, lon: 1 },
    { ...base, id: 'paged:x', source: 'paged', name: 'Fjell Paragliding Open', start: '2027-05-01', end: '2027-05-07', country: 'ESP', url: 'https://konk-a.example.invalid/event/x', category: 'cat2' },
    { ...base, id: 'paged:y', source: 'paged', name: 'Fjell Open', start: '2027-05-01', end: '2027-05-07', country: 'FRA', url: 'https://konk-a.example.invalid/event/y' },
  ]);
  assert.equal(merged.length, 2);
  const x = merged.find((c) => c.id === 'paged:x');
  assert.deepEqual(x.links.map((l) => l.source), ['paged', 'embedded']);
  assert.equal(x.lat, 42, 'koordinatene fra den andre kilden');
  assert.equal(x.category, 'cat2');
});

test('API: innlogging kreves, bare eieren henter på nytt, og testdataene bare lokalt', async () => {
  const db = fakeD1();
  await compSchema(db);
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
  const h = { json, err: (status, error) => json({ error }, status), readBody: async (r) => r.json() };
  const env = { DB: db, SOURCES };
  const post = () => new Request('https://x/api/competitions/dev', { method: 'POST', body: JSON.stringify({ competitions: [] }) });
  assert.equal((await compRoutes('/competitions', 'GET', null, env, null, false, false, h)).status, 401);
  const r = await compRoutes('/competitions', 'GET', null, env, { id: 'a' }, false, false, h);
  assert.deepEqual((await r.json()).sources.map((s) => s.id), ['paged', 'embedded']);
  assert.equal((await compRoutes('/competitions/refresh', 'POST', null, env, { id: 'a' }, false, false, h)).status, 403);
  assert.equal((await compRoutes('/competitions/dev', 'POST', post(), env, { id: 'a' }, true, false, h)).status, 404);
  assert.equal((await compRoutes('/competitions/dev', 'POST', post(), env, { id: 'a' }, true, true, h)).status, 200);
  assert.equal(await compRoutes('/annet', 'GET', null, env, { id: 'a' }, false, false, h), null);
});

test('for hånd: sjekk av feltene, og bare eieren kan legge inn, endre og slette', async () => {
  const ok = { name: ' Testcup  runde 1 ', start: '2027-06-01', end: '2027-06-02', place: 'Testdal', country: 'NOR', kind: 'hf', url: 'https://example.com/cup', lat: 61.5, lon: 9.1 };
  assert.deepEqual(manualItem(ok), { name: 'Testcup runde 1', start: '2027-06-01', end: '2027-06-02', place: 'Testdal', country: 'NOR', lat: 61.5, lon: 9.1, category: null, kind: 'hf', url: 'https://example.com/cup' });
  assert.equal(manualItem({ ...ok, url: 'javascript:alert(1)' }), 'Lenken må begynne med https://');
  assert.equal(manualItem({ ...ok, end: '2027-05-01' }), 'Sluttdatoen er før startdatoen');
  assert.equal(manualItem({ ...ok, name: ' ' }), 'Navnet mangler');
  assert.equal(manualItem({ ...ok, lon: null }).lat, null, 'posisjon bare med begge koordinatene');

  const db = fakeD1();
  await compSchema(db);
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
  const h = { json, err: (status, error) => json({ error }, status), readBody: async (r) => r.json() };
  const env = { DB: db, SOURCES }, me = { id: 'a' };
  const req = (m, b) => new Request('https://x/api', { method: m, body: b ? JSON.stringify(b) : undefined });
  assert.equal((await compRoutes('/competitions/manual', 'POST', req('POST', ok), env, me, false, false, h)).status, 403);
  const { id } = await (await compRoutes('/competitions/manual', 'POST', req('POST', ok), env, me, true, false, h)).json();
  assert.match(id, /^manual:[a-f0-9]{16}$/);
  await compRoutes('/competitions/manual/' + id, 'PUT', req('PUT', { ...ok, name: 'Testcup finale' }), env, me, true, false, h);
  let list = (await (await compRoutes('/competitions', 'GET', null, env, me, false, false, h)).json()).competitions;
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Testcup finale');
  assert.deepEqual(list[0].links, [{ source: 'manual', url: 'https://example.com/cup', id }]);
  assert.equal((await compRoutes('/competitions/manual/manual:finnesikke', 'PUT', req('PUT', ok), env, me, true, false, h)).status, 404);
  assert.equal((await compRoutes('/competitions/manual/' + id, 'DELETE', null, env, me, false, false, h)).status, 403);
  await compRoutes('/competitions/manual/' + id, 'DELETE', null, env, me, true, false, h);
  list = (await (await compRoutes('/competitions', 'GET', null, env, me, false, false, h)).json()).competitions;
  assert.equal(list.length, 0);
});

test('for hånd: hentingen rører ikke konkurranser som er lagt inn for hånd', async () => {
  const db = fakeD1();
  await compSchema(db);
  await db.prepare(`INSERT INTO competitions (id, source, name, start, end, kind, url, first_seen, initial, seen_at) VALUES ('manual:x', 'manual', 'Testcup', '2027-06-01', '2027-06-02', 'xc', 'https://example.com', 1, 0, 1)`).run();
  const f = fakeFetch({ paged: [[pagedEvent('a', 'Fjell Open', '2027/05/01', '2027/05/03')]], embedded: embPage([embEvent('c', 'Dal Cup', '2027-07-01', '2027-07-03')]) });
  await refreshCompetitions(db, f, Date.UTC(2027, 0, 10), CFG);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM competitions WHERE source = 'manual'").first()).n, 1);
});
