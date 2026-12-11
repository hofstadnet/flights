// Innloggingen via Cloudflare Access (src/access.js): bare en gyldig JWT for eierens e-postadresse slipper inn,
// og testinnloggingen finnes bare lokalt.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { accessEmail, accessUser, isDev } from '../../src/access.js';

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

test('testinnloggingen finnes bare lokalt med DEV_LOGIN=1', () => {
  assert.equal(isDev({ DEV_LOGIN: '1' }, new URL('http://localhost:4341/')), true);
  assert.equal(isDev({ DEV_LOGIN: '1' }, new URL('http://127.0.0.1:4341/')), true);
  assert.equal(isDev({ DEV_LOGIN: '1' }, new URL('https://flights.hofstad.net/')), false);
  assert.equal(isDev({}, new URL('http://localhost:4341/')), false);
});
