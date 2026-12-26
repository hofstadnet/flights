// Tilgang fra den felles kontoen (src/access.js, kontoAccess). Oppdiktede adresser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { emailHasAccess, kontoAccess, clearKontoCache } from '../../src/access.js';

const DB = { prepare: () => ({ bind: () => ({ first: async () => null }) }) };

test('Konto gir tilgang, et ja huskes og en feil gir aldri tilgang', async () => {
  clearKontoCache();
  let calls = 0;
  const ACCOUNT = { access: async (e, site) => { calls++; assert.equal(site, 'flylogg'); return e === 'pilot@example.invalid' ? { ok: true, allowed: true, name: 'Pilot' } : { ok: true, allowed: false }; } };
  const env = { DB, OWNER_EMAIL: 'eier@example.invalid', ACCOUNT };
  assert.equal(await emailHasAccess(env, 'Pilot@example.invalid'), true);
  assert.equal((await kontoAccess(env, 'pilot@example.invalid')).name, 'Pilot');
  assert.equal(calls, 1);
  assert.equal(await emailHasAccess(env, 'annen@example.invalid'), false);
  clearKontoCache();
  const down = { DB, OWNER_EMAIL: 'eier@example.invalid', ACCOUNT: { access: async () => { throw new Error('nede'); } } };
  assert.equal(await emailHasAccess(down, 'pilot@example.invalid'), false);
  assert.equal(await emailHasAccess({ ...down, ACCOUNT: { access: async () => ({ ok: false }) } }, 'pilot@example.invalid'), false);
  assert.equal(await emailHasAccess(down, 'eier@example.invalid'), true);
  assert.equal(await kontoAccess({ DB }, 'pilot@example.invalid'), null);
});
