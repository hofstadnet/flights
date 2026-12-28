// Klubbens område for Flyvær i Været (src/clubarea.js, FlightsAccess.clubArea). D1 er node:sqlite i minnet. Alle
// personer, klubber og steder er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { clubArea } from '../../src/clubarea.js';
import { emailHash, clearKontoCache } from '../../src/access.js';

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ bind: (...b) => stmt(sql, b), first: async () => db.prepare(sql).get(...a) ?? null, all: async () => ({ results: db.prepare(sql).all(...a) }) });
  return { prepare: (sql) => stmt(sql), raw: db };
}

const REGISTER = [
  { site: 'provelia', siteName: 'Prøvelia', kind: 'launch', main: true, lat: 61.123456, lon: 10.654321 },
  { site: 'provelia', siteName: 'Prøvelia', kind: 'landing', lat: 61.1, lon: 10.6 },
  { site: 'testkollen', siteName: 'Testkollen', kind: 'launch', main: true, lat: 62.2, lon: 11.1 },
];

async function setup() {
  const DB = fakeD1();
  DB.raw.exec(`CREATE TABLE user_emails (email_hash TEXT PRIMARY KEY, user_id TEXT); CREATE TABLE users (id TEXT PRIMARY KEY, club TEXT);
    CREATE TABLE clubs (id TEXT PRIMARY KEY, name TEXT, short TEXT); CREATE TABLE flights (id TEXT PRIMARY KEY, owner TEXT, visibility TEXT, data TEXT);`);
  const user = async (email, id, club) => { DB.raw.prepare('INSERT INTO user_emails VALUES (?, ?)').run(await emailHash(email), id); DB.raw.prepare('INSERT INTO users VALUES (?, ?)').run(id, club); };
  await user('a@example.invalid', 'a', 'k1'); await user('b@example.invalid', 'b', 'k1'); await user('c@example.invalid', 'c', null);
  DB.raw.prepare('INSERT INTO clubs VALUES (?, ?, ?)').run('k1', 'Prøveklubben', 'PK');
  let i = 0;
  const fly = (owner, vis, siteId) => DB.raw.prepare('INSERT INTO flights VALUES (?, ?, ?, ?)').run('f' + i++, owner, vis, JSON.stringify({ siteId }));
  // Testkollen har flest turer, men de er private. Prøvelia har tre delte.
  for (let n = 0; n < 6; n++) fly('a', 'privat', 'testkollen');
  fly('a', 'klubb', 'provelia'); fly('b', 'offentlig', 'provelia'); fly('b', 'klubb', 'provelia');
  fly('b', 'klubb', 'eget-sted'); fly('b', 'klubb', 'eget-sted'); fly('b', 'klubb', 'eget-sted'); fly('b', 'klubb', 'eget-sted');
  clearKontoCache();
  // Tilgangen kommer fra Konto (oppdiktet): b og c har Flylogg, a er eieren
  const ACCOUNT = { access: async (email, site) => ({ ok: true, allowed: site === 'flylogg' && ['b@example.invalid', 'c@example.invalid'].includes(email) }) };
  return { DB, ACCOUNT, OWNER_EMAIL: 'a@example.invalid' };
}

test('klubbens område: hovedstarten i registeret med flest delte turer, uten private turer og egne steder', async () => {
  const env = await setup();
  assert.deepEqual(await clubArea(env, ' A@example.invalid ', REGISTER), { club: 'PK', site: 'provelia', name: 'Prøvelia', lat: 61.1235, lon: 10.6543 });
  assert.deepEqual((await clubArea(env, 'b@example.invalid', REGISTER)).site, 'provelia');
});

test('klubbens område: svarer ikke Konto, får bare eieren svar', async () => {
  const env = await setup();
  env.ACCOUNT = { access: async () => { throw new Error('nede'); } };
  assert.equal(await clubArea(env, 'b@example.invalid', REGISTER), null);
  assert.equal((await clubArea(env, 'a@example.invalid', REGISTER)).site, 'provelia');
});

test('klubbens område: null uten klubb, uten tilgang, uten nok turer og for tull', async () => {
  const env = await setup();
  assert.equal(await clubArea(env, 'c@example.invalid', REGISTER), null, 'uten klubb');
  assert.equal(await clubArea(env, 'ukjent@example.invalid', REGISTER), null, 'uten tilgang');
  assert.equal(await clubArea(env, 'b@example.invalid', []), null, 'uten registeret');
  assert.equal(await clubArea(env, '', REGISTER), null);
  assert.equal(await clubArea(env, 'ikke-en-adresse', REGISTER), null);
  env.DB.raw.exec("DELETE FROM flights WHERE id = 'f6'");
  assert.equal(await clubArea(env, 'a@example.invalid', REGISTER), null, 'færre enn tre delte turer');
});

test('klubbens område: eieren er OWNER_ID og står ikke i user_emails (slik det er i drift)', async () => {
  const env = await setup();
  env.DB.raw.prepare('DELETE FROM user_emails WHERE user_id = ?').run('a');
  env.OWNER_ID = 'a';
  assert.equal((await clubArea(env, 'a@example.invalid', REGISTER))?.site, 'provelia');
});
