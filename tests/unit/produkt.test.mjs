// Meny, kort og søk til den samlede siden (src/produkt.js), prøvd gjennom hele API-et med innlogging via Access og mot
// skjemaet i contracts/produkt/v1.json. D1 er node:sqlite i minnet, som i worker.test.mjs. Alle personer, steder og
// adresser er oppdiktede.
import { SOURCES } from '../support/sources.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import Ajv from 'ajv/dist/2020.js';
import worker from '../../src/worker.js';
import { osloDay, norm } from '../../src/produkt.js';

const TEAM = 'team.example.com', AUD = 'aud-test', ORIGIN = 'https://flylogg.example.com';
let keys, realFetch, env;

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
    batch: async (list) => { db.exec('BEGIN'); try { const out = list.map((s) => run(s.sql, s.a)); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    raw: db,
  };
}
const fakeR2 = () => { const m = new Map(); return { m, async head(k) { return m.has(k) ? { key: k, customMetadata: {} } : null; }, async get() { return null; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); }, async list() { return { objects: [], truncated: false }; } }; };

const b64u = (buf) => Buffer.from(buf).toString('base64url');
async function jwt(email) {
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = b64u(JSON.stringify({ iss: `https://${TEAM}`, aud: [AUD], email, exp: now + 600, nbf: now - 10 }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(head + '.' + body));
  return `${head}.${body}.${b64u(sig)}`;
}
async function call(who, path, { method = 'GET', body } = {}) {
  const h = {};
  if (who) h['Cf-Access-Jwt-Assertion'] = await jwt(who);
  if (method !== 'GET') { h['X-Flylogg'] = '1'; h.Origin = ORIGIN; h['Content-Type'] = 'application/json'; }
  const r = await worker.fetch(new Request(ORIGIN + '/api' + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined }), env);
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* ikke JSON */ }
  return { status: r.status, json, headers: r.headers };
}

const schema = JSON.parse(readFileSync(new URL('../../contracts/produkt/v1.json', import.meta.url)));
const ajv = new Ajv({ allErrors: true, strict: false });
ajv.addSchema(schema);
const check = (kind, body) => { const ok = ajv.validate({ $ref: `hofstadnet-produkt/1#/$defs/${kind}` }, body); assert.ok(ok, kind + ': ' + ajv.errorsText()); };

const EIER = 'eier@example.com', MEDLEM = 'medlem@example.com', GJEST = 'gjest@example.com', UTEN = 'uten@example.com', ADMIN = 'admin@example.com';
const today = osloDay();
const SITES = [{ site: 'provetoppen', siteName: 'Prøvetoppen', kind: 'launch', main: true, lat: 61.1, lon: 10.1, ele: 820 },
  { site: 'provetoppen', siteName: 'Prøvetoppen', kind: 'landing', name: 'Landing', lat: 61.0, lon: 10.0 },
  { site: 'testlia', siteName: 'Testlia', kind: 'launch', main: true, lat: 61.2, lon: 10.2 }];
const flight = (id, visibility, extra = {}) => ({ id, date: today, visibility, category: 'PG', duration: 4800, starts: 1, siteId: 'provetoppen', stats: { score: { km: 12.4 } }, ...extra });

before(async () => {
  const alg = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  keys = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1' };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === `https://${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [jwk] });
    throw new Error('Uventet kall ut: ' + url);
  };
  env = {
    DB: fakeD1(), TRACKS: fakeR2(), ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD,
    OWNER_EMAIL: EIER, OWNER_ID: 'eier', OWNER_NAME: 'Testeier', OWNER_CLUB: 'testklubb',
    TOKEN_KEY: b64u(new Uint8Array(32).fill(7)), SOURCES: JSON.stringify({ ...SOURCES, register: { ...SOURCES.register, sites: SITES } }),
  };
  assert.equal((await call(EIER, '/me')).status, 200);
  // Tilgangen gis i Konto (beslutning 0037): en oppdiktet Konto som sier ja til de to, og eieren setter klubben
  const people = new Map([[MEDLEM, 'Test Medlem'], [GJEST, 'Test Gjest'], [ADMIN, 'Test Admin']]);
  env.ACCOUNT = { access: async (email, site) => ({ ok: true, allowed: site === 'flylogg' && people.has(email), name: people.get(email), admin: email === ADMIN }) };
  for (const [email, club] of [[MEDLEM, 'testklubb'], [GJEST, null]]) {
    const me = await call(email, '/me');
    assert.equal(me.status, 200);
    if (club) assert.equal((await call(EIER, '/admin/users/' + me.json.user.id, { method: 'PUT', body: { club } })).status, 200);
  }
  const put = async (who, f) => assert.equal((await call(who, '/flights/' + f.id, { method: 'PUT', body: f })).status, 200, f.id);
  await put(EIER, flight('eier1', 'privat'));
  await put(EIER, flight('eier2', 'privat', { date: '2024-06-01', siteId: 'testlia', duration: 1800 }));
  await put(MEDLEM, flight('medlem1', 'klubb', { siteId: 'testlia', stats: { score: { km: 30 } } }));
  await put(MEDLEM, flight('medlem2', 'privat', { siteId: 'testlia' }));
  await put(MEDLEM, flight('medlem3', 'offentlig', { date: '2024-06-01', launchName: 'Fjellkanten', siteId: undefined }));
  assert.equal((await call(MEDLEM, '/profile', { method: 'PUT', body: { statsVis: 'klubb' } })).status, 200);
  const task = { id: 'oppg1', name: 'Trekanten', created: 1, tps: [{ name: 'A', lat: 61.1, lon: 10.1, r: 400 }], attempts: [{ flight: 'eier1', date: today, v: 1, started: true, made: false, tagged: 2, of: 3, km: 5 }] };
  assert.equal((await call(EIER, '/kv/tasks', { method: 'PUT', body: [task, { id: 'oppg2', name: 'Rundt fjellet', created: 2, tps: [] }] })).status, 200);
});
after(() => { globalThis.fetch = realFetch; });

test('meny: Debrief er ikke et eget punkt (fane i Dagsvisning), og /me sier hvem som er Admin', async () => {
  const ids = async (who) => (await call(who, '/produkt/v1/meny')).json.items.map((x) => x.id);
  for (const who of [EIER, ADMIN]) {
    const l = await ids(who);
    assert.ok(!l.includes('debrief'), who);
    assert.ok(l.includes('dag'), who);
    assert.equal((await call(who, '/me')).json.user.admin, true, who);
  }
  for (const who of [MEDLEM, GJEST]) {
    assert.ok(!(await ids(who)).includes('debrief'), who);
    assert.equal((await call(who, '/me')).json.user.admin, false, who);
  }
  const r = await call(EIER, '/produkt/v1/meny');
  check('meny', r.json);
  assert.ok(r.json.items.length <= 14);
  assert.ok(r.json.items.every((x) => !('admin' in x)));
  // Admin i Konto er ikke eieren: eierens administrasjon er fortsatt stengt
  assert.equal((await call(ADMIN, '/me')).json.user.owner, false);
});

test('meny: følger kontrakten, høyst ett hovedpunkt, og kan mellomlagres privat i ett minutt', async () => {
  const r = await call(MEDLEM, '/produkt/v1/meny');
  assert.equal(r.status, 200);
  check('meny', r.json);
  assert.equal(r.json.items.filter((x) => x.primary).length, 1);
  // Samme punkter og grupper som Flyloggs egen sidemeny, med ikon på alle
  assert.deepEqual(r.json.items.map((x) => `${x.group}/${x.id}`), ['Meg/oversikt', 'Meg/logg', 'Meg/turer', 'Meg/utstyr', 'Meg/oppgaver',
    'Fellesskap/sok', 'Fellesskap/dag', 'Fellesskap/klubb', 'Fellesskap/konkurranser', 'Fellesskap/kart', 'Fellesskap/flysteder', 'Meg/innstillinger']);
  assert.ok(r.json.items.every((x) => x.icon));
  assert.deepEqual(r.json.items.filter((x) => x.tab).map((x) => x.id), ['oversikt', 'turer', 'dag']);
  assert.equal(r.headers.get('Cache-Control'), 'private, max-age=60');
  assert.equal((await call(MEDLEM, '/produkt/v1/meny', { method: 'POST', body: {} })).status, 405);
});

test('uten tilgang: tomme svar, ingen feil', async () => {
  for (const who of [null, UTEN]) {
    for (const [p, k, kind] of [['meny', 'items', 'meny'], ['kort', 'cards', 'kort'], ['sok?q=prove', 'hits', 'sok'], ['varsler', 'items', 'varsler']]) {
      const r = await call(who, '/produkt/v1/' + p);
      assert.equal(r.status, 200, p);
      check(kind, r.json);
      assert.deepEqual(r.json[k], [], `${who} ${p}`);
    }
  }
});

test('varsler: påminnelsene om utstyret, forfalt først, bare egne, etter kontrakten', async () => {
  const who = ADMIN;
  assert.equal((await call(who, '/me')).status, 200);
  const wings = [
    { id: 'w-gammel', name: 'Prøvevinge Gammel', ownership: 'egen', active: true, lastCheck: '2020-01-01', checkMonths: 24 },
    { id: 'w-timer', name: 'Prøvevinge Timer', ownership: 'egen', active: true, lastCheck: today, checkMonths: 24, checkHours: 12 },
    { id: 'w-laant', name: 'Prøvevinge Lånt', ownership: 'annen', active: true, lastCheck: '2020-01-01' },
    { id: 'w-pensjon', name: 'Prøvevinge Pensjonert', ownership: 'egen', active: false, lastCheck: '2020-01-01' },
  ];
  assert.equal((await call(who, '/kv/wings', { method: 'PUT', body: wings })).status, 200);
  assert.equal((await call(who, '/kv/gear', { method: 'PUT', body: [{ id: 'g-res', type: 'reserve', name: 'Prøvereserve <b>', packed: '2020-01-01' }, { id: 'g-ny', type: 'sele', name: 'Prøvesele', packed: today }] })).status, 200);
  for (let i = 0; i < 3; i++) {
    assert.equal((await call(who, '/flights/admin-tur' + i, { method: 'PUT', body: flight('admin-tur' + i, 'privat', { wingId: 'w-timer', duration: 3 * 3600, starts: 2 }) })).status, 200);
  }
  const r = await call(who, '/produkt/v1/varsler');
  assert.equal(r.status, 200);
  check('varsler', r.json);
  assert.equal(r.json.part, 'flylogg');
  assert.deepEqual(r.json.items.map((x) => [x.id, x.tone]), [['utstyr-g-res-pakk', 'bad'], ['utstyr-w-gammel-sjekk', 'bad'], ['utstyr-w-timer-sjekk', 'warn']]);
  assert.match(r.json.items[2].note, /9 av 12 flytimer/);
  assert.ok(!JSON.stringify(r.json).includes('<'), 'ingen < eller > i teksten');
  assert.match(r.headers.get('Cache-Control'), /private/);
  // Andre ser ikke påminnelsene
  const other = (await call(GJEST, '/produkt/v1/varsler')).json;
  assert.deepEqual(other.items, []);
});

test('kort: egne turer, klubben i dag og oppgaver, etter kontrakten', async () => {
  const r = await call(EIER, '/produkt/v1/kort');
  check('kort', r.json);
  const by = Object.fromEntries(r.json.cards.map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(by).sort(), ['klubben-i-dag', 'mine-turer', 'oppgaver']);
  assert.deepEqual(by['mine-turer'].rows.map((x) => x.label), ['Prøvetoppen', 'Testlia'], 'nyeste først, navnet fra registeret');
  assert.deepEqual(by['mine-turer'].rows.map((x) => x.href), ['#/tur/eier1', '#/tur/eier2'], 'hver rad lenker til turen');
  assert.match(by['mine-turer'].rows[0].value, /^I dag · 1 t 20 min · 12,4 km$/);
  // Medlemmets private tur telles ikke, klubbturen gjør det
  const club = by['klubben-i-dag'].rows;
  assert.deepEqual(club.map((x) => [x.label, x.value]), [['Prøvetoppen', '1 pilot · lengste 12,4 km'], ['Testlia', '1 pilot · lengste 30 km']].sort((a, b) => a[0] === 'Testlia' ? -1 : 1));
  assert.ok(!JSON.stringify(by['klubben-i-dag']).includes('Medlem'), 'ingen navn i klubbkortet');
  assert.deepEqual(by.oppgaver.rows.map((x) => [x.label, x.value, x.tone]), [['Trekanten', '2 av 3 punkter', 'warn'], ['Rundt fjellet', 'Ikke prøvd', 'calm']]);
});

test('kort: uten klubb og uten turer', async () => {
  const r = await call(GJEST, '/produkt/v1/kort');
  check('kort', r.json);
  assert.deepEqual(r.json.cards.map((c) => [c.id, c.kind]), [['mine-turer', 'status']], 'ikke klubbkort, ikke oppgaver');
});

test('kort: «Kom i gang» for en ny pilot, ferdig etter turer, valg og klubb', async () => {
  const ny = (await call(GJEST, '/produkt/v1/kort')).json;
  check('kort', ny);
  const steg = Object.fromEntries(ny.steps.map((x) => [x.id, x]));
  assert.equal(steg.synlighet.done, false);
  assert.equal(steg['forste-tur'].done, false);
  assert.equal(steg.synlighet.href, '#/innstillinger');
  const eier = (await call(EIER, '/produkt/v1/kort')).json;
  check('kort', eier);
  const e = Object.fromEntries(eier.steps.map((x) => [x.id, x]));
  assert.equal(e['forste-tur'].done, true, 'eieren har turer');
  assert.equal(e.klubb.done, true, 'eieren er i klubben');
  // Valget for nye turer i Flylogg gjør steget ferdig, og standarden er uendret
  env.DB.raw.prepare(`INSERT INTO kv (user_id, key, value) VALUES ((SELECT id FROM users WHERE full_name = 'Test Gjest'), 'prefs', '{"visibility":"offentlig"}') ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value`).run();
  const etter = (await call(GJEST, '/produkt/v1/kort')).json;
  assert.ok(etter.steps.find((x) => x.id === 'synlighet').done);
});

test('søk: steder, piloter og turer etter synligheten', async () => {
  const q = async (who, s) => { const r = await call(who, '/produkt/v1/sok?q=' + encodeURIComponent(s)); check('sok', r.json); return r.json.hits; };
  assert.deepEqual(await q(EIER, 'p'), [], 'minst to tegn');
  const steder = await q(EIER, 'prove');
  assert.deepEqual(steder.filter((x) => x.kind === 'sted'), [{ kind: 'sted', label: 'Prøvetoppen', sub: 'Flysted · 820 moh', href: '#/flysted/provetoppen' }], 'landingen er ikke eget sted');
  assert.ok(steder.some((x) => x.href === '#/tur/eier1'));
  // Medlemmet viser statistikken for klubben: eieren (samme klubb) finner det, gjesten ikke
  assert.ok((await q(EIER, 'medlem')).some((x) => x.kind === 'pilot' && x.label === 'Test Medlem'));
  assert.ok(!(await q(GJEST, 'medlem')).some((x) => x.kind === 'pilot'));
  // Turer: klubbturen bare for klubben, den private bare for eieren, den offentlige for alle
  const ids = async (who, s) => (await q(who, s)).filter((x) => x.kind === 'tur').map((x) => x.href).sort();
  assert.deepEqual(await ids(EIER, 'testlia'), ['#/tur/eier2', '#/tur/medlem1']);
  assert.deepEqual(await ids(GJEST, 'testlia'), []);
  assert.deepEqual(await ids(MEDLEM, 'testlia'), ['#/tur/medlem1', '#/tur/medlem2']);
  assert.deepEqual(await ids(GJEST, 'fjellkanten'), ['#/tur/medlem3']);
  assert.deepEqual(await ids(GJEST, '1.6.2024'), ['#/tur/medlem3'], 'på dato');
  const andres = (await q(EIER, 'fjellkanten')).find((x) => x.href === '#/tur/medlem3');
  assert.match(andres.sub, /Test Medlem$/, 'andres turer viser piloten');
});

test('søk: startsteder fra registeret går til flystedet i Flylogg, uten dobbelt navn', async () => {
  await call(EIER, '/produkt/v1/sok?q=xx'); // lager tabellene
  env.DB.raw.exec(`CREATE TABLE IF NOT EXISTS fl_sites (key TEXT PRIMARY KEY, start_id TEXT, country_id TEXT, name TEXT, lat REAL, lon REAL, ele REAL)`);
  const ins = env.DB.raw.prepare('INSERT OR REPLACE INTO fl_sites (key, start_id, country_id, name, lat, lon, ele) VALUES (?, ?, ?, ?, ?, ?, ?)');
  ins.run('k1', '4242', '160', 'Registerheia', 61.3, 10.3, 612.4);
  ins.run('k2', '4243', '160', 'Prøvetoppen', 61.1, 10.1, 820);
  const r = await call(GJEST, '/produkt/v1/sok?q=' + encodeURIComponent('registerh'));
  check('sok', r.json);
  assert.deepEqual(r.json.hits, [{ kind: 'sted', label: 'Registerheia', sub: 'Flysted · 612 moh', href: '#/flysted/fl-4242' }]);
  const p = (await call(EIER, '/produkt/v1/sok?q=' + encodeURIComponent('prøvet'))).json.hits.filter((x) => x.kind === 'sted');
  assert.deepEqual(p.map((x) => x.href), ['#/flysted/provetoppen'], 'samme navn som et eget flysted vises én gang');
});

test('søk: høyst 8 treff, og søketeksten havner ikke i loggen', async () => {
  const logged = [], orig = { log: console.log, error: console.error, warn: console.warn };
  for (const k of Object.keys(orig)) console[k] = (...a) => logged.push(a.join(' '));
  try {
    const r = await call(EIER, '/produkt/v1/sok?q=' + encodeURIComponent('hemmeligsok'));
    check('sok', r.json);
    for (let i = 0; i < 12; i++) assert.equal((await call(EIER, `/flights/mange${i}`, { method: 'PUT', body: flight(`mange${i}`, 'privat', { date: `2023-05-${String(i + 1).padStart(2, '0')}` }) })).status, 200);
    assert.equal((await call(EIER, '/produkt/v1/sok?q=prove')).json.hits.length, 8);
  } finally { Object.assign(console, orig); }
  assert.ok(!logged.some((x) => x.includes('hemmeligsok')));
});

test('norm: æ, ø og å som i søket i Flylogg', () => {
  assert.equal(norm('Høyfjell Ærøy Åsen'), 'hoyfjell aeroy asen');
});

test('klubbpiloter: bare for den som har hentet dem, uten skjulte, og en koblet pilot telles én gang', async () => {
  const db = env.DB.raw;
  const pilot = db.prepare('INSERT INTO ext_pilots (id, owner, source, ext_id, name, hidden, linked_user) VALUES (?, ?, ?, ?, ?, ?, ?)');
  pilot.run('fl-11', 'eier', 'kilde', '11', 'Klubbpilot Prøvesen', 0, null);
  pilot.run('fl-12', 'eier', 'kilde', '12', 'Skjult Pilot', 1, null);
  const medlem = db.prepare("SELECT id FROM users WHERE full_name = 'Test Medlem'").get().id;
  pilot.run('fl-13', 'eier', 'kilde', '13', 'Test Medlem', 0, medlem);
  const trip = db.prepare('INSERT INTO ext_flights (id, owner, pilot_id, date, data) VALUES (?, ?, ?, ?, ?)');
  trip.run('fl-901', 'eier', 'fl-11', today, JSON.stringify({ takeoff: 'Klubbhaugen', distanceKm: 55.5 }));
  trip.run('fl-902', 'eier', 'fl-12', today, JSON.stringify({ takeoff: 'Klubbhaugen', distanceKm: 99 }));
  trip.run('fl-903', 'eier', 'fl-13', today, JSON.stringify({ takeoff: 'Testlia', distanceKm: 2 }));
  const rows = (await call(EIER, '/produkt/v1/kort')).json.cards.find((c) => c.id === 'klubben-i-dag').rows;
  assert.deepEqual(rows.map((x) => [x.label, x.value]).sort(), [['Klubbhaugen', '1 pilot · lengste 55,5 km'], ['Prøvetoppen', '1 pilot · lengste 12,4 km'], ['Testlia', '1 pilot · lengste 30 km']]);
  const sok = async (who) => (await call(who, '/produkt/v1/sok?q=pr%C3%B8vesen')).json.hits;
  assert.deepEqual(await sok(EIER), [{ kind: 'pilot', label: 'Klubbpilot Prøvesen', sub: 'Klubbpilot', href: '#/klubbpiloter/fl-11' }]);
  assert.deepEqual(await sok(MEDLEM), [], 'andre ser ikke klubbpilotene eieren har hentet');
  assert.ok(!(await call(EIER, '/produkt/v1/sok?q=skjult')).json.hits.length);
  assert.equal((await call(EIER, '/produkt/v1/sok?q=test%20medlem')).json.hits.filter((x) => x.kind === 'pilot').length, 1, 'koblet pilot bare én gang');
});

// «Last ned alt ditt» (src/eksport.js): bare egne turer, spor og innstillinger, etter kontrakten
test('eksport: bare egne turer og innstillinger, spor hentes ett og ett, og bare egne', async () => {
  const spor = 'AXXX test\r\nHFDTE010124\r\nB1200006110000N01010000EA0082000820\r\n';
  // R2 med eier på sporene, som i drift
  const store = new Map(), real = { get: env.TRACKS.get, head: env.TRACKS.head, put: env.TRACKS.put };
  env.TRACKS.put = async (k, v, o) => { store.set(k, { v, meta: o?.customMetadata || {} }); };
  env.TRACKS.head = async (k) => (store.has(k) ? { key: k, customMetadata: store.get(k).meta } : null);
  env.TRACKS.get = async (k) => (store.has(k) ? { body: new Blob([store.get(k).v]).stream(), customMetadata: store.get(k).meta } : null);
  assert.equal((await call(EIER, '/tracks/eier3', { method: 'PUT', body: { id: 'eier3', name: 'fil..med:rart.igc', text: spor } })).status, 200);
  assert.equal((await call(EIER, '/flights/eier3', { method: 'PUT', body: flight('eier3', 'klubb', { track: { file: 'fil..med:rart.igc', format: 'IGC', hash: 'h1' } }) })).status, 200);
  try {
    const r = await call(EIER, '/produkt/v1/eksport');
    assert.equal(r.status, 200);
    check('eksport', r.json);
    assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
    const data = r.json.files.find((f) => f.path === 'flylogg.json').json;
    assert.deepEqual(data.flights.map((f) => f.id).filter((id) => !id.startsWith('mange')).sort(), ['eier1', 'eier2', 'eier3']);
    assert.ok(data.flights.every((f) => /^(eier|mange)/.test(f.id)), 'bare egne turer');
    assert.ok(!JSON.stringify(r.json).includes('medlem'), 'ingen andres turer');
    assert.deepEqual(data.tasks.map((t) => t.id), ['oppg1', 'oppg2']);
    const csv = r.json.files.find((f) => f.path === 'turer.csv').text;
    assert.equal(csv.split('\r\n').length, data.flights.length + 1);
    const track = r.json.files.find((f) => f.href);
    assert.match(track.path, /^spor\/\d{4}-\d\d-\d\d_fil_med_rart\.igc$/);
    assert.equal(data.flights.find((f) => f.id === 'eier3').trackFile, track.path);
    const got = await worker.fetch(new Request(ORIGIN + '/' + track.href, { headers: { 'Cf-Access-Jwt-Assertion': await jwt(EIER) } }), env);
    assert.equal(got.status, 200);
    assert.equal(await got.text(), spor);
    // Andres spor og turer finnes ikke for deg
    const other = await worker.fetch(new Request(ORIGIN + '/' + track.href, { headers: { 'Cf-Access-Jwt-Assertion': await jwt(MEDLEM) } }), env);
    assert.equal(other.status, 404);
    assert.equal((await call(MEDLEM, '/produkt/v1/eksport/spor/medlem1')).status, 404, 'uten spor i R2');
    assert.equal((await call(EIER, '/produkt/v1/eksport/spor/medlem1')).status, 404, 'en annens tur');
    assert.equal((await call(EIER, '/produkt/v1/eksport', { method: 'POST', body: {} })).status, 405);
  } finally { Object.assign(env.TRACKS, real); }
  for (const who of [null, UTEN]) {
    const r = await call(who, '/produkt/v1/eksport');
    assert.equal(r.status, 200);
    check('eksport', r.json);
    assert.equal(r.json.files.length, 0);
  }
});
