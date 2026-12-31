// Tilgang fra den felles kontoen (src/access.js, kontoAccess og keysFor). Oppdiktede adresser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accessEmail, isOwnerEmail, kontoAccess, clearKontoCache, clearCertCache, hasAccess } from '../../src/access.js';

const DB = { prepare: () => ({ bind: () => ({ first: async () => null }) }) };

test('Konto gir tilgang, et ja huskes og en feil gir aldri tilgang', async () => {
  clearKontoCache();
  let calls = 0;
  const ACCOUNT = { access: async (e, site) => { calls++; assert.equal(site, 'flylogg'); return e === 'pilot@example.invalid' ? { ok: true, allowed: true, name: 'Pilot' } : { ok: true, allowed: false }; } };
  const env = { DB, OWNER_EMAIL: 'eier@example.invalid', ACCOUNT };
  assert.equal((await kontoAccess(env, 'Pilot@example.invalid')).name, 'Pilot');
  assert.equal((await kontoAccess(env, 'pilot@example.invalid')).name, 'Pilot');
  assert.equal(calls, 1, 'et ja huskes');
  assert.equal(await kontoAccess(env, 'annen@example.invalid'), null);
  clearKontoCache();
  const down = { DB, OWNER_EMAIL: 'eier@example.invalid', ACCOUNT: { access: async () => { throw new Error('nede'); } } };
  assert.equal(await kontoAccess(down, 'pilot@example.invalid'), null);
  assert.equal(await kontoAccess({ ...down, ACCOUNT: { access: async () => ({ ok: false, allowed: true }) } }, 'pilot@example.invalid'), null);
  assert.equal(await kontoAccess({ DB }, 'pilot@example.invalid'), null);
  assert.equal(isOwnerEmail(down, ' EIER@example.invalid '), true);
  assert.equal(isOwnerEmail(down, 'pilot@example.invalid'), false);
  assert.equal(isOwnerEmail({}, ''), false);
});

test('de gamle tokenene gjelder bare eieren', async () => {
  assert.equal(await hasAccess({ OWNER_ID: 'eier' }, 'eier'), true);
  assert.equal(await hasAccess({ OWNER_ID: 'eier' }, 'u-annen'), false);
  assert.equal(await hasAccess({}, undefined), false);
});

test('en ukjent nøkkel-id henter nøklene til Access høyst én gang i minuttet', async (t) => {
  clearCertCache();
  const real = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = async (input) => {
    assert.equal(String(input instanceof Request ? input.url : input), 'https://team.example.invalid/cdn-cgi/access/certs');
    fetches++;
    return Response.json({ keys: [] });
  };
  t.after(() => { globalThis.fetch = real; clearCertCache(); });
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const req = (kid) => new Request('https://flylogg.example.invalid/api/me', { headers: { 'Cf-Access-Jwt-Assertion': `${b64({ alg: 'RS256', kid })}.${b64({ email: 'x@example.invalid' })}.c2ln` } });
  const env = { ACCESS_TEAM_DOMAIN: 'team.example.invalid', ACCESS_AUD: 'aud' };
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  assert.equal(await accessEmail(req('ukjent-1'), env), null);
  assert.equal(fetches, 1, 'første gang hentes nøklene');
  for (const kid of ['ukjent-2', 'ukjent-3', 'ukjent-4']) assert.equal(await accessEmail(req(kid), env), null);
  assert.equal(fetches, 1, 'nye ukjente id-er innen et minutt henter ikke på nytt');
  t.mock.timers.tick(61_000);
  assert.equal(await accessEmail(req('ukjent-5'), env), null);
  assert.equal(fetches, 2, 'etter et minutt hentes de igjen');
});

test('strict: svarer ikke Konto, er det 503 og ikke et nei', async () => {
  clearKontoCache();
  const env = { DB, ACCOUNT: { access: async () => { throw new Error('nede'); } } };
  await assert.rejects(kontoAccess(env, 'pilot@example.invalid', { strict: true }), (e) => e.status === 503 && e.konto === true);
  await assert.rejects(kontoAccess({ DB, ACCOUNT: { access: async () => ({ ok: false, allowed: false }) } }, 'pilot@example.invalid', { strict: true }), (e) => e.status === 503);
  // Et nei er fortsatt et nei
  assert.equal(await kontoAccess({ DB, ACCOUNT: { access: async () => ({ ok: true, allowed: false }) } }, 'pilot@example.invalid', { strict: true }), null);
});
