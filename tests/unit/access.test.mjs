// Innloggingen via Cloudflare Access (src/access.js): bare en gyldig JWT for eieren eller en adresse den felles kontoen
// (Konto, binding ACCOUNT) sier ja til, slipper inn, og testinnloggingen finnes bare lokalt. De gamle listene
// (ALLOWED_USERS, access_invites) slipper ikke inn lenger (beslutning 0037).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { accessEmail, accessUser, clearKontoCache, emailHash, emailHint, isDev } from '../../src/access.js';

const TEAM = 'team.cloudflareaccess.com';
const AUD = 'aud-123';
let keys, otherKeys, realFetch;

const b64u = (buf) => Buffer.from(buf).toString('base64url');
async function sign(payload, { k = keys, kid = 'k1', alg = 'RS256' } = {}) {
  const head = b64u(JSON.stringify({ alg, kid, typ: 'JWT' }));
  const body = b64u(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k.privateKey, new TextEncoder().encode(head + '.' + body));
  return `${head}.${body}.${b64u(sig)}`;
}
const now = () => Math.floor(Date.now() / 1000);
const good = (extra = {}) => ({ iss: `https://${TEAM}`, aud: [AUD], email: 'Eier@Example.com', exp: now() + 600, nbf: now() - 10, ...extra });
const req = (jwt) => new Request('https://flights.hofstad.net/api/me', { headers: jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {} });
const env = (extra = {}) => ({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, OWNER_EMAIL: 'eier@example.com', OWNER_ID: 'eier', ...extra });

before(async () => {
  const alg = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  keys = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  otherKeys = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1' };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(String(url), `https://${TEAM}/cdn-cgi/access/certs`);
    return new Response(JSON.stringify({ keys: [jwk] }));
  };
});
after(() => { globalThis.fetch = realFetch; });

test('gyldig JWT gir e-postadressen med små bokstaver', async () => {
  assert.equal(await accessEmail(req(await sign(good())), env()), 'eier@example.com');
});

test('mangler eller ødelagt JWT avvises', async () => {
  assert.equal(await accessEmail(req(null), env()), null);
  assert.equal(await accessEmail(req('a.b'), env()), null);
  assert.equal(await accessEmail(req('x.y.z'), env()), null);
});

test('feil mottaker, utsteder eller utløpt JWT avvises', async () => {
  assert.equal(await accessEmail(req(await sign(good({ aud: ['annen-app'] }))), env()), null);
  assert.equal(await accessEmail(req(await sign(good({ iss: 'https://annet.cloudflareaccess.com' }))), env()), null);
  assert.equal(await accessEmail(req(await sign(good({ exp: now() - 1 }))), env()), null);
  assert.equal(await accessEmail(req(await sign(good({ nbf: now() + 3600 }))), env()), null);
});

test('ACCESS_AUD kan ha flere mottakere skilt med komma', async () => {
  const many = env({ ACCESS_AUD: `annen-app, ${AUD}` });
  assert.equal(await accessEmail(req(await sign(good())), many), 'eier@example.com');
  assert.equal(await accessEmail(req(await sign(good({ aud: ['tredje-app'] }))), many), null);
  assert.equal(await accessEmail(req(await sign(good({ aud: [''] }))), env({ ACCESS_AUD: `${AUD},` })), null);
});

test('signatur med en annen nøkkel eller annen algoritme avvises', async () => {
  assert.equal(await accessEmail(req(await sign(good(), { k: otherKeys })), env()), null);
  assert.equal(await accessEmail(req(await sign(good(), { kid: 'ukjent' })), env()), null);
  assert.equal(await accessEmail(req(await sign(good(), { alg: 'none' })), env()), null);
});

test('uten ACCESS_AUD slipper ingen inn', async () => {
  assert.equal(await accessEmail(req(await sign(good())), env({ ACCESS_AUD: '' })), null);
});

test('bare eierens e-postadresse blir en bruker', async () => {
  const row = { id: 'eier', name: 'Eier', full_name: 'Eier', club: null, provider: 'Google' };
  const db = { prepare: () => ({ bind: () => ({ first: async () => row, run: async () => ({}) }) }) };
  const u = await accessUser(req(await sign(good())), { ...env(), DB: db });
  assert.equal(u.id, 'eier');
  assert.equal(await accessUser(req(await sign(good({ email: 'annen@example.com' }))), { ...env(), DB: db }), null);
  assert.equal(await accessUser(req(await sign(good())), { ...env({ OWNER_EMAIL: '' }), DB: db }), null);
});

test('DEV_USER gjelder bare uten JWT på localhost, aldri på den ekte adressen', async () => {
  const row = { id: 'eier', name: 'Eier', full_name: 'Eier', club: null, provider: 'Google' };
  const db = { prepare: () => ({ bind: () => ({ first: async () => row, run: async () => ({}) }) }) };
  const local = new Request('http://localhost:4341/api/me');
  assert.equal((await accessUser(local, { ...env({ DEV_USER: 'Eier@example.com' }), DB: db })).id, 'eier');
  assert.equal(await accessUser(req(), { ...env({ DEV_USER: 'eier@example.com' }), DB: db }), null);
  assert.equal(await accessUser(local, { ...env(), DB: db }), null);
});

test('testinnloggingen finnes bare lokalt med DEV_LOGIN=1', () => {
  assert.equal(isDev({ DEV_LOGIN: '1' }, new URL('http://localhost:4341/')), true);
  assert.equal(isDev({ DEV_LOGIN: '1' }, new URL('http://127.0.0.1:4341/')), true);
  assert.equal(isDev({ DEV_LOGIN: '1' }, new URL('https://flights.hofstad.net/')), false);
  assert.equal(isDev({}, new URL('http://localhost:4341/')), false);
});

// En liten D1-lignende database i minnet, så SQL-en i accessUser faktisk kjøres.
function memoryDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, full_name TEXT, club TEXT, provider TEXT, created_at INTEGER)');
  db.exec('CREATE TABLE clubs (id TEXT PRIMARY KEY, name TEXT, short TEXT, logo INTEGER DEFAULT 0, updated_at INTEGER)');
  db.exec('CREATE TABLE user_emails (email_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER)');
  db.exec('CREATE TABLE access_invites (email_hash TEXT PRIMARY KEY, name TEXT NOT NULL, club TEXT, hint TEXT, created_at INTEGER)');
  const prepare = (sql) => ({ bind: (...a) => ({
    first: async () => db.prepare(sql).get(...a) ?? null,
    run: async () => db.prepare(sql).run(...a),
  }) });
  return { prepare, raw: db };
}
// Konto, oppdiktet: people er adressene med tilgang til Flylogg, med navn
const kontoEnv = (db, people = {}, extra = {}) => {
  clearKontoCache();
  return { ...env(extra), DB: db, ACCOUNT: { access: async (email, site) => ({ ok: true, allowed: site === 'flylogg' && Object.hasOwn(people, email), name: people[email] }) } };
};

test('adresse med tilgang i Konto får egen bruker, og samme bruker neste gang', async () => {
  const db = memoryDb();
  const e = kontoEnv(db, { 'ola@example.com': 'Ola Nordmann' });
  const u1 = await accessUser(req(await sign(good({ email: 'OLA@example.com' }))), e);
  assert.ok(u1 && u1.id !== 'eier' && /^u[0-9a-z]{10,12}$/.test(u1.id));
  assert.equal(u1.full_name, 'Ola Nordmann');
  const u2 = await accessUser(req(await sign(good({ email: 'ola@example.com' }))), e);
  assert.equal(u2.id, u1.id);
  // Adressen lagres ikke, bare SHA-256 av den.
  const rows = db.raw.prepare('SELECT * FROM user_emails').all();
  assert.equal(rows.length, 1);
  assert.match(rows[0].email_hash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(db.raw.prepare('SELECT * FROM users').all()).includes('@'));
});

test('uten navn fra Konto brukes delen før @, og nytt navn i Konto oppdaterer brukeren', async () => {
  const db = memoryDb();
  const u1 = await accessUser(req(await sign(good({ email: 'kari@example.com' }))), kontoEnv(db, { 'kari@example.com': '' }));
  assert.equal(u1.full_name, 'kari');
  const u2 = await accessUser(req(await sign(good({ email: 'kari@example.com' }))), kontoEnv(db, { 'kari@example.com': 'Kari Nordmann' }));
  assert.equal(u2.id, u1.id);
  assert.equal(u2.full_name, 'Kari Nordmann');
});

test('uten ja fra Konto, med feil fra Konto eller uten Konto slipper ingen andre enn eieren inn', async () => {
  const db = memoryDb();
  const t = await sign(good({ email: 'ola@example.com' }));
  assert.equal(await accessUser(req(await sign(good({ email: 'annen@example.com' }))), kontoEnv(db, { 'ola@example.com': 'Ola' })), null);
  assert.ok(await accessUser(req(t), kontoEnv(db, { 'ola@example.com': 'Ola' })));
  assert.equal(await accessUser(req(t), kontoEnv(db, {})), null, 'tilgangen er tatt i Konto');
  clearKontoCache();
  for (const ACCOUNT of [undefined, { access: async () => { throw new Error('nede'); } }, { access: async () => ({ ok: false, allowed: true }) }]) {
    // Uten Konto: ingen tilgang. Svarer ikke Konto: en feil (503) som siden viser, aldri tilgang
    if (ACCOUNT) await assert.rejects(accessUser(req(t), { ...env(), DB: db, ACCOUNT }), (e) => e.status === 503 && e.konto === true);
    else assert.equal(await accessUser(req(t), { ...env(), DB: db, ACCOUNT }), null);
    assert.equal((await accessUser(req(await sign(good())), { ...env(), DB: db, ACCOUNT })).id, 'eier');
  }
});

test('eieren beholder OWNER_ID selv om Konto også sier ja, og får OWNER_CLUB', async () => {
  const db = memoryDb();
  const u = await accessUser(req(await sign(good())), kontoEnv(db, { 'eier@example.com': 'Noen andre' }, { OWNER_CLUB: 'klubba' }));
  assert.equal(u.id, 'eier');
  assert.equal(u.club, 'klubba');
  assert.equal(db.raw.prepare('SELECT count(*) n FROM user_emails').get().n, 0);
});

test('klubben settes i appen og røres ikke ved innloggingen', async () => {
  const db = memoryDb();
  const t = await sign(good({ email: 'ola@example.com' }));
  const u1 = await accessUser(req(t), kontoEnv(db, { 'ola@example.com': 'Ola' }));
  assert.equal(u1.club, null);
  db.raw.prepare('UPDATE users SET club = ? WHERE id = ?').run('klubba', u1.id);
  assert.equal((await accessUser(req(t), kontoEnv(db, { 'ola@example.com': 'Ola' }))).club, 'klubba');
});

test('en gammel tilgang gitt i appen (access_invites) og ALLOWED_USERS slipper ikke inn', async () => {
  const db = memoryDb();
  db.raw.prepare('INSERT INTO access_invites (email_hash, name, club, hint, created_at) VALUES (?, ?, ?, ?, 0)')
    .run(await emailHash('ola@example.com'), 'Ola', null, emailHint('ola@example.com'));
  const t = await sign(good({ email: 'ola@example.com' }));
  assert.equal(await accessUser(req(t), { ...env({ ALLOWED_USERS: 'ola@example.com=Ola' }), DB: db }), null);
  assert.equal(db.raw.prepare('SELECT count(*) n FROM user_emails').get().n, 0);
});

test('adressen kortes til et hint', () => {
  assert.equal(emailHint('ola@example.com'), 'o…@example.com');
});
