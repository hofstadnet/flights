// Regler i Workeren som går på tvers av D1 og R2, prøvd gjennom hele API-et (src/worker.js) med innlogging via Access:
// sletting når R2 svikter, fjerning av tilgang og utmelding, profilbilder som ikke skal huskes, og pgpilot-koblingen.
// D1 er node:sqlite i minnet og R2 et Map, som i de andre testene. Alle personer og adresser er oppdiktede.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../../src/worker.js';
import { emailHash } from '../../src/access.js';

const TEAM = 'team.example.com', AUD = 'aud-test', ORIGIN = 'https://flylogg.example.com';
let keys, realFetch, env, pgCalls = [];

// D1: prepare/bind/first/all/run og batch i én transaksjon
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const val = (v) => (typeof v === 'boolean' ? Number(v) : v);
  const run = (sql, a) => { const r = db.prepare(sql).run(...a); return { meta: { changes: Number(r.changes) } }; };
  const stmt = (sql, a = []) => ({
    sql, a,
    bind: (...b) => stmt(sql, b.map(val)),
    first: async (col) => { const r = db.prepare(sql).get(...a) ?? null; return col && r ? r[col] : r; },
    all: async () => ({ results: db.prepare(sql).all(...a) }),
    run: async () => run(sql, a),
  });
  return {
    prepare: (sql) => stmt(sql),
    batch: async (list) => {
      db.exec('BEGIN');
      try { const out = list.map((s) => run(s.sql, s.a)); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    raw: db,
  };
}

// R2: head/get/put/delete. failDelete simulerer at lagringen er utilgjengelig under sletting.
function fakeR2() {
  const m = new Map();
  return {
    m, failDelete: false,
    async head(k) { const o = m.get(k); return o ? { key: k, customMetadata: o.customMetadata, httpMetadata: o.httpMetadata } : null; },
    async get(k) {
      const o = m.get(k);
      return o ? { key: k, body: o.value, customMetadata: o.customMetadata, httpMetadata: o.httpMetadata, text: async () => (typeof o.value === 'string' ? o.value : new TextDecoder().decode(o.value)),
        arrayBuffer: async () => (typeof o.value === 'string' ? new TextEncoder().encode(o.value) : o.value).slice().buffer } : null;
    },
    async put(k, value, opts = {}) { m.set(k, { value: typeof value === 'string' ? value : new Uint8Array(value), customMetadata: opts.customMetadata || {}, httpMetadata: opts.httpMetadata || {} }); },
    async delete(k) { if (this.failDelete) throw new Error('Simulert brudd i R2'); for (const x of [].concat(k)) m.delete(x); },
  };
}

const b64u = (buf) => Buffer.from(buf).toString('base64url');
async function jwt(email) {
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = b64u(JSON.stringify({ iss: `https://${TEAM}`, aud: [AUD], email, exp: now + 600, nbf: now - 10 }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(head + '.' + body));
  return `${head}.${body}.${b64u(sig)}`;
}

// Ett kall gjennom Workeren. who: e-postadressen som er logget inn hos Access, eller null.
async function call(who, path, { method = 'GET', body, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (who) h['Cf-Access-Jwt-Assertion'] = await jwt(who);
  if (method !== 'GET') { h['X-Flylogg'] = '1'; h.Origin = ORIGIN; }
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
  const r = await worker.fetch(new Request(ORIGIN + '/api' + path, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined), redirect: 'manual' }), env);
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* ikke JSON */ }
  return { status: r.status, json, headers: r.headers };
}

const EIER = 'eier@example.com', MEDLEM = 'medlem@example.com', GJEST = 'gjest@example.com', UTMELDT = 'utmeldt@example.com';

before(async () => {
  const alg = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  keys = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1' };
  realFetch = globalThis.fetch;
  // Ingen kall ut: nøklene til Access og et oppdiktet pgpilot
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === `https://${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [jwk] });
    pgCalls.push(url);
    if (url === 'https://pgpilot.app/oauth/register') return Response.json({ client_id: 'klient-test' });
    if (url === 'https://pgpilot.app/oauth/token') return Response.json({ access_token: 'tilgang-test', refresh_token: 'fornyelse-test', expires_in: 3600, scope: 'flights:read world:read' });
    if (url === 'https://pgpilot.app/api/v1/me') return Response.json({ display_name: 'Pgpilot Testpilot' });
    throw new Error('Uventet kall ut: ' + url + ' ' + (init.method || 'GET'));
  };
  env = {
    DB: fakeD1(), TRACKS: fakeR2(), ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD,
    OWNER_EMAIL: EIER, OWNER_ID: 'eier', OWNER_NAME: 'Testeier', OWNER_CLUB: 'testklubb',
    TOKEN_KEY: b64u(new Uint8Array(32).fill(7)),
  };
  assert.equal((await call(EIER, '/me')).status, 200);
  for (const [email, name, club] of [[MEDLEM, 'Test Medlem', 'testklubb'], [GJEST, 'Test Gjest', null], [UTMELDT, 'Test Utmeldt', 'testklubb']]) {
    assert.equal((await call(EIER, '/admin/access', { method: 'POST', body: { email, name, club } })).status, 200);
  }
});
after(() => { globalThis.fetch = realFetch; });

const flight = (id, visibility = 'privat') => ({ id, date: '2025-07-15', visibility, category: 'PG', duration: 600, starts: 1 });
const inD1 = (id) => !!env.DB.raw.prepare('SELECT id FROM flights WHERE id = ?').get(id);
const inR2 = (id) => env.TRACKS.m.has('t/' + id);

test('sletting: feiler R2, står både tur og spor igjen, og et nytt forsøk sletter begge', async () => {
  assert.equal((await call(EIER, '/tracks/slett1', { method: 'PUT', body: { id: 'slett1', name: 'a.igc', text: 'AXXX\r\n' } })).status, 200);
  assert.equal((await call(EIER, '/flights/slett1', { method: 'PUT', body: flight('slett1') })).status, 200);
  env.TRACKS.failDelete = true;
  try { assert.equal((await call(EIER, '/flights/slett1', { method: 'DELETE' })).status, 500); } finally { env.TRACKS.failDelete = false; }
  assert.deepEqual([inD1('slett1'), inR2('slett1')], [true, true], 'begge står igjen');
  assert.equal((await call(EIER, '/flights/slett1', { method: 'DELETE' })).status, 200);
  assert.deepEqual([inD1('slett1'), inR2('slett1')], [false, false], 'begge er borte');
});

test('spor: Latin-1-filer lagres byte for byte og kommer tilbake som de var', async () => {
  const text = 'HFPLTPILOT:Test Æøå\r\nB1200006000000N01000000EA0010000100\r\n';
  assert.equal((await call(EIER, '/tracks/latin1', { method: 'PUT', body: { id: 'latin1', name: 'a.igc', text, enc: 'latin1' } })).status, 200);
  const lagret = env.TRACKS.m.get('t/latin1');
  assert.deepEqual([...lagret.value], [...Buffer.from(text, 'latin1')], 'R2 har de opprinnelige bytene');
  assert.equal(lagret.customMetadata.enc, 'latin1');
  assert.equal((await call(EIER, '/flights/latin1', { method: 'PUT', body: flight('latin1') })).status, 200);
  const j = (await call(EIER, '/tracks/latin1')).json;
  assert.deepEqual([j.text, j.enc], [text, 'latin1']);
  assert.equal((await call(EIER, '/tracks/latin2', { method: 'PUT', body: { id: 'latin2', name: 'a.igc', text: 'A€', enc: 'latin1' } })).status, 400, 'tegn utenfor Latin-1 avvises');
  assert.equal((await call(EIER, '/tracks/utf8', { method: 'PUT', body: { id: 'utf8', name: 'a.igc', text: 'AØ' } })).status, 200);
  assert.equal((await call(EIER, '/flights/utf8', { method: 'PUT', body: flight('utf8') })).status, 200);
  const u = (await call(EIER, '/tracks/utf8')).json;
  assert.deepEqual([u.text, u.enc], ['AØ', 'utf-8']);
});

test('sletting: et spor uten tur ryddes bare når det er merket med samme eier', async () => {
  await env.TRACKS.put('t/rest-min', 'AXXX', { customMetadata: { owner: 'eier' } });
  await env.TRACKS.put('t/rest-annen', 'AXXX', { customMetadata: { owner: 'noen-andre' } });
  assert.equal((await call(EIER, '/flights/rest-min', { method: 'DELETE' })).status, 200);
  assert.equal((await call(EIER, '/flights/rest-annen', { method: 'DELETE' })).status, 200);
  assert.equal(inR2('rest-min'), false);
  assert.equal(inR2('rest-annen'), true, 'andres spor røres ikke');
});

test('andres profilbilde huskes ikke av nettleseren, ditt eget gjør det', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  assert.equal((await call(EIER, '/profile/avatar', { method: 'PUT', raw: png, headers: { 'Content-Type': 'image/png' } })).status, 200);
  assert.equal((await call(EIER, '/profile', { method: 'PUT', body: { pub: true, statsVis: 'klubb' } })).status, 200);
  const own = await call(EIER, '/img/u/eier'), other = await call(MEDLEM, '/img/u/eier');
  assert.equal(own.status, 200);
  assert.equal(own.headers.get('Cache-Control'), 'private, max-age=300');
  assert.equal(other.status, 200);
  assert.equal(other.headers.get('Cache-Control'), 'no-store');
  assert.equal((await call(GJEST, '/img/u/eier')).status, 404, 'utenfor klubben');
});

test('utmelding av klubben varer, og fjernet tilgang stenger også API-nøklene', async () => {
  assert.equal((await call(UTMELDT, '/me')).json.user.club, 'testklubb');
  const t = (await call(UTMELDT, '/tokens', { method: 'POST', body: { name: 'Test', days: 30 } })).json.token;
  const bearer = { Authorization: 'Bearer ' + t };
  assert.equal((await call(null, '/v1/me', { headers: bearer })).status, 200);
  // Før: klubben i tilgangen ble satt tilbake ved neste kall
  assert.equal((await call(UTMELDT, '/club/leave', { method: 'POST', body: {} })).status, 200);
  assert.equal((await call(UTMELDT, '/me')).json.user.club ?? null, null);
  assert.equal((await call(UTMELDT, '/me')).json.user.club ?? null, null, 'fortsatt utmeldt');
  // Før: nøkkelen virket videre etter at tilgangen var fjernet
  assert.equal((await call(EIER, '/admin/access/' + await emailHash(UTMELDT), { method: 'DELETE' })).status, 200);
  assert.equal((await call(UTMELDT, '/me')).status, 403);
  assert.equal((await call(null, '/v1/me', { headers: bearer })).status, 401);
  assert.equal((await call(null, '/mcp', { method: 'POST', headers: bearer, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).status, 401);
});

test('pgpilot: koblingen må fullføres i nettleseren og av brukeren som startet den', async () => {
  const start = async (who) => {
    const r = await call(who, '/pgpilot/connect');
    assert.equal(r.status, 302);
    const state = new URL(r.headers.get('Location')).searchParams.get('state');
    const cookie = r.headers.get('Set-Cookie');
    assert.match(cookie, /^flylogg_pgp=[^;]+; Path=\/api\/pgpilot\/callback; Max-Age=1800; HttpOnly; SameSite=Lax; Secure$/);
    return { state, cookie: cookie.split(';')[0] };
  };
  const linked = (id) => !!env.DB.raw.prepare("SELECT 1 FROM links WHERE user_id = ? AND provider = 'pgpilot'").get(id);
  const back = (r) => {
    const loc = r.headers.get('Location');
    assert.match(loc, /^[\x21-\x7e]+$/, 'Location er ren ASCII');
    return decodeURIComponent(new URL(loc).hash);
  };

  // En annen bruker starter og sender lenken videre: mottakeren har ikke cookien
  const a = await start(GJEST);
  const lure = await call(MEDLEM, `/pgpilot/callback?code=kode&state=${a.state}`);
  assert.equal(back(lure), '#/pgpilot?feil=annen-nettleser');
  assert.equal(linked((await call(GJEST, '/me')).json.user.id), false);

  // Cookien alene holder ikke når en annen bruker er logget inn
  const b = await start(GJEST);
  const other = await call(MEDLEM, `/pgpilot/callback?code=kode&state=${b.state}`, { headers: { Cookie: b.cookie } });
  assert.equal(back(other), '#/pgpilot?feil=annen-nettleser');

  // Samme nettleser og samme bruker: koblingen lages, og cookien slettes
  const c = await start(GJEST);
  const ok = await call(GJEST, `/pgpilot/callback?code=kode&state=${c.state}`, { headers: { Cookie: c.cookie } });
  assert.equal(back(ok), '#/pgpilot?ok=1');
  assert.match(ok.headers.get('Set-Cookie'), /^flylogg_pgp=; .*Max-Age=0/);
  assert.equal(linked((await call(GJEST, '/me')).json.user.id), true);
  assert.equal(linked((await call(MEDLEM, '/me')).json.user.id), false);
  // Et brukt state kan ikke brukes igjen
  assert.equal(back(await call(GJEST, `/pgpilot/callback?code=kode&state=${c.state}`, { headers: { Cookie: c.cookie } })), '#/pgpilot?feil=ukjent-forespørsel');
});

test('klubbpiloter: tall per pilot for et år og en klasse', async () => {
  const pilots = [{ extId: 7101, name: 'Testpilot Alfa', flClub: 9901 }, { extId: 7102, name: 'Testpilot Beta', flClub: 9901 }];
  const tur = (tripId, pilotExtId, date, durationSec, distanceKm, takeoff, cls = 'PG', starts = 1) => ({ tripId, pilotExtId, date, durationSec, distanceKm, takeoff, cls, starts });
  const flights = [
    tur(71001, 7101, '2024-06-01', 3600, 10, 'Testheia'),
    tur(71002, 7101, '2025-06-01', 1800, 5, 'Testheia'),
    tur(71003, 7101, '2025-06-01', 600, 0, 'Testtoppen', 'PG', 2),
    tur(71004, 7101, '2025-00-00', 1200, 2.5, 'Testheia', 'SPG'), // ukjent måned og dag hører til året
    tur(71005, 7102, '2024-07-01', 900, 1, 'Testtoppen'),
  ];
  assert.equal((await call(EIER, '/ext/import', { method: 'POST', body: { pilots, flights } })).status, 200);
  const get = async (q) => {
    const r = await call(EIER, '/ext/pilots' + q);
    assert.equal(r.status, 200);
    return { years: r.json.years, by: Object.fromEntries(r.json.pilots.map((p) => [p.extId, p])) };
  };
  const pick = (p) => ({ n: p.n, starts: p.starts, sec: p.sec, km: p.km, maxSec: p.maxSec, maxKm: p.maxKm, sites: p.sites, days: p.days });

  // Uten stats: som før, uten de nye tallene og uten årene
  const base = await get('?club=9901');
  assert.equal(base.by['7101'].n, 4);
  assert.equal(base.years, undefined);
  assert.equal('km' in base.by['7101'], false);

  const all = await get('?club=9901&stats=1');
  assert.deepEqual(all.years, ['2025', '2024']);
  assert.deepEqual(pick(all.by['7101']), { n: 4, starts: 5, sec: 7200, km: 17.5, maxSec: 3600, maxKm: 10, sites: 2, days: 2 });

  // Et år: turene det året, også den uten måned og dag. Piloter uten turer er med, med 0.
  const y = await get('?club=9901&stats=1&year=2025');
  assert.deepEqual(pick(y.by['7101']), { n: 3, starts: 4, sec: 3600, km: 7.5, maxSec: 1800, maxKm: 5, sites: 2, days: 1 });
  assert.deepEqual(pick(y.by['7102']), { n: 0, starts: 0, sec: 0, km: 0, maxSec: 0, maxKm: 0, sites: 0, days: 0 });

  // År og klasse
  const spg = await get('?club=9901&stats=1&year=2025&cls=SPG');
  assert.deepEqual(pick(spg.by['7101']), { n: 1, starts: 1, sec: 1200, km: 2.5, maxSec: 1200, maxKm: 2.5, sites: 1, days: 0 });

  // Ugyldige verdier i år og klasse overses
  assert.deepEqual(pick((await get('?club=9901&stats=1&year=20x5&cls=FLY')).by['7101']), pick(all.by['7101']));
});

test('klubblogo: egen logo for mørkt tema, som bare klubben ser og bare eieren endrer', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const put = (who, path) => call(who, path, { method: 'PUT', raw: png, headers: { 'Content-Type': 'image/png' } });
  assert.equal((await put(EIER, '/club/logo')).status, 200);
  assert.equal((await put(EIER, '/club/logo/dark')).status, 200);
  assert.equal((await put(MEDLEM, '/club/logo/dark')).status, 403, 'bare eieren');
  let c = (await call(MEDLEM, '/club')).json.club;
  assert.ok(c.logo && c.logoDark, 'begge logoene er med');
  assert.equal((await call(MEDLEM, '/img/club/testklubb')).status, 200);
  assert.equal((await call(MEDLEM, '/img/club/testklubb/dark')).status, 200);
  assert.equal((await call(GJEST, '/img/club/testklubb/dark')).status, 404, 'utenfor klubben');
  assert.ok(env.TRACKS.m.has('img/club-dark/testklubb'));
  // Fjernes logoen for mørkt tema, står den vanlige igjen
  assert.equal((await call(EIER, '/club/logo/dark', { method: 'DELETE' })).status, 200);
  c = (await call(EIER, '/club')).json.club;
  assert.equal(c.logoDark, null);
  assert.ok(c.logo, 'den vanlige logoen står');
  assert.equal(env.TRACKS.m.has('img/club-dark/testklubb'), false);
  assert.equal((await call(MEDLEM, '/img/club/testklubb/dark')).status, 404);
  assert.equal((await call(EIER, '/club/logo', { method: 'DELETE' })).status, 200);
});

test('API-et gir startstedsregisteret, men aldri klubbpilotenes turer', async () => {
  const t = (await call(EIER, '/tokens', { method: 'POST', body: { name: 'Flysteder', days: 30 } })).json.token;
  const bearer = { Authorization: 'Bearer ' + t };
  env.DB.raw.exec(`INSERT OR REPLACE INTO fl_sites (key, start_id, country_id, name, lat, lon, ele, descr) VALUES
    ('s9001', '9001', '160', 'Testøya, Nordheia', 69.1, 15.8, 320, 'Ring tårnet før flyging'),
    ('s9002', '9002', '160', 'Testøya, Sørheia', 69.0, 15.7, 250, ''),
    ('s9003', '9003', '73', 'Utlandstoppen', 46.1, 7.1, 1800, '')`);
  const get = async (q) => (await call(null, '/v1/sites' + q, { headers: bearer }));
  const one = (await get('?start=9001')).json;
  assert.deepEqual(one.sites, [{ startId: '9001', countryId: '160', name: 'Testøya, Nordheia', lat: 69.1, lon: 15.8, eleM: 320, description: 'Ring tårnet før flyging',
    url: 'https://flightlog.org/fl.html?l=1&a=22&country_id=160&start_id=9001', region: null, dropM: null, directions: null, link: null, photos: [], record: null, fields: null }]);
  assert.deepEqual((await get('?q=Testøya')).json.sites.map((s) => s.startId).sort(), ['9001', '9002']);
  assert.deepEqual((await get('?lat=69.05&lon=15.75&km=20')).json.sites.map((s) => s.startId).sort(), ['9001', '9002']);
  const land = (await get('?country=160&limit=1')).json;
  assert.ok(land.total >= 2); assert.equal(land.sites.length, 1);
  assert.equal((await get('')).status, 400);
  assert.equal((await call(null, '/v1/sites?start=9001')).status, 401, 'uten token');
  const mcp = await call(null, '/mcp', { method: 'POST', headers: bearer, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_sites', arguments: { start: '9002' } } } });
  assert.equal(mcp.json.result.structuredContent.sites[0].name, 'Testøya, Sørheia');
  const tools = (await call(null, '/mcp', { method: 'POST', headers: bearer, body: { jsonrpc: '2.0', id: 2, method: 'tools/list' } })).json.result.tools.map((x) => x.name);
  assert.ok(!tools.some((n) => /ext|club|klubb|pilot/i.test(n)), 'ingen verktøy for klubbpiloter');
});

test('detaljene fra startstedssiden lagres og kommer med i API-et', async () => {
  env.DB.raw.exec(`INSERT OR REPLACE INTO fl_sites (key, start_id, country_id, name, lat, lon, ele, descr) VALUES ('s9101', '9101', '160', 'Testheia', 68.8, 16.3, 600, '')`);
  const left = (await call(EIER, '/flsites/details?countries=160&limit=2000')).json;
  assert.ok(left.sites.some((x) => x.startId === '9101'));
  const saved = await call(EIER, '/flsites/details', { method: 'POST', body: { sites: [{ startId: '9101',
    fields: { Region: 'Troms', Altitude: '600 meters asl', 'Altitude difference': '300 meters', 'Start directions': 'SE S SW W NW', Description: 'dobbelt' },
    links: [{ key: 'Link to more info', href: 'https://example.com/testheia' }, { key: 'Link to more info', href: 'javascript:alert(1)' }], photos: ['https://example.com/bilde.jpg', 'data:x'] }] } });
  assert.equal(saved.json.saved, 1);
  assert.ok(!(await call(EIER, '/flsites/details?countries=160&limit=2000')).json.sites.some((x) => x.startId === '9101'), 'hentes ikke på nytt');
  const t = (await call(EIER, '/tokens', { method: 'POST', body: { name: 'Detaljer', days: 30 } })).json.token;
  const s = (await call(null, '/v1/sites?start=9101', { headers: { Authorization: 'Bearer ' + t } })).json.sites[0];
  assert.deepEqual({ region: s.region, dropM: s.dropM, directions: s.directions, link: s.link, photos: s.photos }, { region: 'Troms', dropM: 300, directions: ['SE', 'S', 'SW', 'W', 'NW'], link: 'https://example.com/testheia', photos: ['https://example.com/bilde.jpg'] });
  assert.equal(s.fields.Description, undefined, 'beskrivelsen står bare én gang');
  assert.equal((await call(null, '/flsites/details?countries=160')).status, 401);
});

test('startretningene leses fra vindrosen, og innlogget navn og redaktør blir ikke med', async () => {
  const { flDetails } = await import('../../src/flsites.js');
  const d = flDetails({ fields: { 'Home -> Takeoffs -> Norway -> Testheia': '[ Test Testesen ] [ logout ]', region: 'Troms', Updated: '2025-09-07 20:33:06 Test Testesen' },
    photos: ['https://flightlog.org/fl.html?rqtid=17&w=31&r=30', 'https://flightlog.org/fl.html?rqtid=3&start_id=9101&thumb&2020'] });
  assert.deepEqual(d.directions, ['SE', 'S', 'SW', 'W', 'NW']);
  assert.deepEqual(d.photos, ['https://flightlog.org/fl.html?rqtid=3&start_id=9101&thumb&2020']);
  assert.deepEqual(d.fields, { region: 'Troms', Updated: '2025-09-07 20:33:06' });
  assert.deepEqual(flDetails({ photos: ['https://flightlog.org/fl.html?rqtid=17&w=129&r=30'] }).directions, ['N', 'NW']);
});

test('startsteder uten detaljer finnes også med over 100 land', async () => {
  env.DB.raw.exec(`INSERT OR REPLACE INTO fl_sites (key, start_id, country_id, name, lat, lon) VALUES ('s9201', '9201', '150', 'Langtborte', 10, 10)`);
  const cs = Array.from({ length: 120 }, (_, i) => String(100 + i)).join(',');
  const r = await call(EIER, '/flsites/details?countries=' + cs + '&limit=20000');
  assert.equal(r.status, 200);
  assert.ok(r.json.sites.some((x) => x.startId === '9201'));
});

