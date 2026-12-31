// Sikkerhetskopien (src/backup.js) og gjenopprettingen (scripts/restore.mjs), med node:sqlite og R2 som et Map.
import { forgetExtDb } from '../../src/extdb.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { backup, TABLES, EXT_TABLES } from '../../src/backup.js';
import { toSql, partToSql, manifestSql, manifestKeys, manifestPlan, checkPart } from '../../scripts/restore.mjs';

const DAY = 864e5, T0 = Date.parse('2026-01-10T06:17:00Z');
let clock = T0;
/** R2 som et Map. `locked` er prefiksene med lås i 30 dager, som i infra/main.tf. */
function bucket({ locked = [] } = {}) {
  const m = new Map(), bytes = (v) => (typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array(v));
  const lock = (k) => { const o = m.get(k); if (o && locked.some((p) => k.startsWith(p)) && clock - o.uploaded.getTime() < 30 * DAY) throw new Error('låst: ' + k); };
  return { m, ops: 0,
    head: async (k) => m.get(k) || null,
    get: async (k) => { const o = m.get(k); return o ? { ...o, arrayBuffer: async () => o.value.slice().buffer, text: async () => Buffer.from(o.value).toString() } : null; },
    async put(k, v, o = {}) { this.ops++; lock(k); const value = bytes(v); m.set(k, { key: k, value, size: value.length, etag: Buffer.from(value).toString('hex'), uploaded: new Date(clock), ...o }); },
    async delete(k) { this.ops++; for (const x of [].concat(k)) lock(x); for (const x of [].concat(k)) m.delete(x); },
    // Sortert som i R2, og høyst `limit` (her 2 hvis ikke annet er sagt), så blaingen også prøves
    async list({ prefix, cursor, startAfter, limit = 2 }) {
      this.ops++;
      const all = [...m.values()].filter((o) => o.key.startsWith(prefix) && (!startAfter || o.key > startAfter)).sort((a, b) => (a.key < b.key ? -1 : 1)), at = +cursor || 0, n = Math.min(limit, 2);
      return { objects: all.slice(at, at + n), truncated: at + n < all.length, cursor: String(at + n) };
    } };
}
function database() {
  const raw = new DatabaseSync(':memory:');
  for (const t of [...TABLES, ...EXT_TABLES]) {
    raw.exec(t === 'app_kv' ? 'CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)' : t === 'kv' ? 'CREATE TABLE kv (user_id TEXT, key TEXT, value TEXT, PRIMARY KEY (user_id, key))'
      : t === 'ext_track_stats' ? 'CREATE TABLE ext_track_stats (owner TEXT NOT NULL, id TEXT NOT NULL, data TEXT, PRIMARY KEY (owner, id)) WITHOUT ROWID'
        : `CREATE TABLE ${t} (id TEXT PRIMARY KEY, data TEXT, n INTEGER)`);
  }
  return { raw, prepare: (sql) => ({ bind: (...a) => ({ all: async () => ({ results: raw.prepare(sql).all(...a) }), first: async () => raw.prepare(sql).get(...a) ?? null }) }) };
}
const read = (o) => JSON.parse(gunzipSync(o.value).toString('utf8'));
const at = (t) => { clock = t; return t; };
const env0 = () => ({ DB: database(), TRACKS: bucket(), BACKUP: bucket({ locked: ['db/', 'ext/'] }) });

test('kopien: brukertabellene én gang per dag, med skjema, og borte etter 31 dager', async () => {
  const env = env0();
  for (let i = 0; i < 1100; i++) env.DB.raw.prepare('INSERT INTO flights VALUES (?, ?, ?)').run('f' + i, "Test's tur æøå", null);
  env.DB.raw.prepare('INSERT INTO kv VALUES (?, ?, ?)').run('u1', 'prefs', '{"a":1}');
  for (const k of ['sources', 'ext:db', 'job:sites', 'lock:migrate', 'migrate:lock', 'schema']) env.DB.raw.prepare('INSERT INTO app_kv VALUES (?, ?)').run(k, '{}');
  await backup(env, { now: at(T0) });
  await backup(env, { now: at(T0 + 3600e3) }); // samme dag: fila er låst og lages ikke på nytt
  const kopi = read(env.BACKUP.m.get('db/2026-01-10.json.gz'));
  assert.equal(kopi.tables.flights.length, 1100);
  assert.deepEqual(Object.keys(kopi.tables), TABLES);
  assert.match(kopi.schema.kv, /^CREATE TABLE kv/);

  // Gjenoppretting i en helt tom database: skjemaet følger med
  const tom = new DatabaseSync(':memory:');
  tom.exec(toSql(kopi));
  for (const t of TABLES.filter((x) => x !== 'app_kv')) assert.deepEqual(tom.prepare(`SELECT * FROM ${t}`).all(), env.DB.raw.prepare(`SELECT * FROM ${t}`).all(), t);
  // Oppsettet i app_kv er med, men ikke jobbtilstand, låser og merket for skjemaet
  assert.deepEqual(tom.prepare('SELECT key FROM app_kv ORDER BY key').all().map((x) => x.key), ['ext:db', 'sources']);
  assert.ok(!toSql(kopi, ['kv']).includes('INTO flights'));
  assert.throws(() => toSql({ tables: { 'x; DROP TABLE users': [{ a: 1 }] } }), /Ugyldig navn/);
  assert.throws(() => toSql({ tables: { kv: [{ 'a) VALUES (1); --': 1 }] } }), /Ugyldig navn/);

  await backup(env, { now: at(T0 + 30 * DAY) });
  assert.ok(env.BACKUP.m.has('db/2026-01-10.json.gz'), 'låst og beholdt i 31 dager');
  await backup(env, { now: at(T0 + 32 * DAY) });
  assert.ok(!env.BACKUP.m.has('db/2026-01-10.json.gz'));
});

test('kopien: filene i takt med kilden over flere kjøringer, også klubbsporene, og 30 dager etter sletting', async () => {
  const env = env0();
  for (const k of ['t/a', 't/b', 't/c', 'img/u/u1', 'x/u1/1', 'x/u1/2', 'x/u1/3', 'x/u1/4', 'x/u2/1']) await env.TRACKS.put(k, 'innhold ' + k, { customMetadata: { owner: 'u1' } });
  // Lite budsjett: arbeidet fordeles på flere kjøringer og fortsetter der det slapp
  const first = await backup(env, { now: at(T0), ops: 24 });
  assert.ok(first.pending && first.copied > 0 && first.copied < 9, JSON.stringify(first));
  let total = first.copied;
  for (let i = 0; i < 20 && total < 9; i++) total += (await backup(env, { now: at(T0 + i * 1000), ops: 24 })).copied;
  assert.equal(total, 9);
  const done = await backup(env, { now: at(T0 + 60e3) });
  assert.deepEqual([done.copied, done.left, done.pending, done.failed], [0, 0, false, 0]);
  assert.deepEqual(env.BACKUP.m.get('t/a').customMetadata, { owner: 'u1' });
  assert.equal(Buffer.from(env.BACKUP.m.get('x/u2/1').value).toString(), 'innhold x/u2/1');

  await env.TRACKS.put('t/a', 'endret'); await env.TRACKS.delete('t/b'); await env.TRACKS.delete('x/u1/3'); await env.TRACKS.put('x/u1/25', 'ny');
  const r = await backup(env, { now: at(T0 + DAY) });
  assert.deepEqual([r.copied, r.marked], [2, 2]);
  assert.equal(Buffer.from(env.BACKUP.m.get('t/a').value).toString(), 'endret');
  assert.equal((await backup(env, { now: at(T0 + 29 * DAY) })).removed, 0);
  assert.ok(env.BACKUP.m.has('t/b') && env.BACKUP.m.has('x/u1/3'));
  await env.TRACKS.put('x/u1/3', 'innhold x/u1/3'); // kom tilbake: merket fjernes
  assert.equal((await backup(env, { now: at(T0 + 32 * DAY) })).removed, 1);
  assert.deepEqual([env.BACKUP.m.has('t/b'), env.BACKUP.m.has('gone/t/b'), env.BACKUP.m.has('x/u1/3'), env.BACKUP.m.has('gone/x/u1/3')], [false, false, true, false]);
});

test('kopien: rådataene kopieres selv om klubbsporene ikke er ferdige (raw/ før x/)', async () => {
  const env = env0();
  for (let i = 0; i < 30; i++) await env.TRACKS.put('x/u1/' + String(i).padStart(2, '0'), 'spor ' + i);
  await env.TRACKS.put('raw/u1/pilot/p1/0', 'rådata');
  const r = await backup(env, { now: at(T0), ops: 24 });
  assert.ok(r.pending, 'klubbsporene er ikke ferdige');
  assert.equal(Buffer.from(env.BACKUP.m.get('raw/u1/pilot/p1/0')?.value || '').toString(), 'rådata');
});

test('kopien: en fil som ikke kan kopieres, prøves først neste kjøring, og feiler jobben bare når den feiler igjen', async () => {
  const env = env0();
  for (const k of ['t/a', 't/b', 'x/u1/1', 'x/u1/2']) await env.TRACKS.put(k, 'innhold ' + k);
  const get = env.TRACKS.get, broken = new Set(['x/u1/1']);
  env.TRACKS.get = async (k) => { if (broken.has(k)) throw new Error('Simulert brudd i R2'); return get(k); };
  const a = await backup(env, { now: at(T0) });
  assert.deepEqual([a.copied, a.failed, a.retrying], [3, 0, 1], 'første feil gjør ikke jobben rød');
  const st = () => JSON.parse(Buffer.from(env.BACKUP.m.get('state/backup.json').value).toString());
  assert.deepEqual(st().retry.map((x) => [x.k, x.n]), [['x/u1/1', 1]]);
  // Feiler samme fil igjen, sier feilen hvorfor
  await assert.rejects(backup(env, { now: at(T0 + 1000) }), /1 filer kunne ikke kopieres to ganger på rad \(Error: Simulert brudd i R2\)/);
  assert.equal(st().retry[0].n, 2);
  // Virker R2 igjen, kopieres fila straks, uten å vente på neste gjennomgang
  broken.clear();
  const c = await backup(env, { now: at(T0 + 2000) });
  assert.deepEqual([c.failed, c.retrying], [0, 0]);
  assert.ok(env.BACKUP.m.has('x/u1/1'));
  assert.equal(st().retry, undefined);
  // En fil som er slettet fra kilden mens den sto i lista, er ingen feil
  broken.add('t/b'); await env.TRACKS.put('t/b', 'endret');
  await backup(env, { now: at(T0 + 3000) });
  broken.clear(); await env.TRACKS.delete('t/b');
  assert.equal((await backup(env, { now: at(T0 + 4000) })).failed, 0);
});

test('kopien: filene stopper når tiden er brukt, etter klubbdataene, og resten tas i neste kjøring', async () => {
  const env = env0(), keys = Array.from({ length: 9 }, (_, i) => 'x/u1/' + i);
  for (const k of keys) await env.TRACKS.put(k, 'innhold ' + k);
  let t = 0;
  const slow = { budget: 130, clock: () => (t += 30) }; // ett kall til over() per prefiks før x/
  const a = await backup(env, { now: at(T0), ...slow });
  assert.equal(a.ext, '2026-01-10', 'klubbdataene er hele selv om tiden går ut');
  assert.ok(a.pending && a.copied < 9, JSON.stringify(a));
  for (let i = 1; i < 30 && (await backup(env, { now: at(T0 + i * 1000), ...slow })).pending; i++);
  for (const k of keys) assert.equal(Buffer.from(env.BACKUP.m.get(k)?.value || '').toString(), 'innhold ' + k);
  // Tiden er brukt opp før første side: ingenting går tapt
  assert.equal((await backup(env, { now: at(T0 + 60e3), budget: 0, clock: () => 5 })).copied, 0);
});

test('kopien: klubbdataene i deler, fordelt på kjøringer, og gjenopprettet i en tom database', async () => {
  const env = env0(), db = env.DB.raw;
  for (let i = 0; i < 60000; i++) db.prepare('INSERT INTO ext_flights VALUES (?, ?, ?)').run('fl-' + i, `{"startId":"${i % 7}"}`, i);
  db.prepare('INSERT INTO fl_sites VALUES (?, ?, ?)').run('160:1', "Testtopp's start", 1);
  db.prepare('INSERT INTO ext_blocked VALUES (?, ?, ?)').run('fl-9', null, null);
  db.exec('DROP TABLE fl_nocoord'); // en tabell som ikke finnes ennå, hoppes over
  db.exec('CREATE INDEX ext_flights_n ON ext_flights (n)');

  const a = await backup(env, { now: at(T0), rows: 30000 });
  assert.equal(a.ext, null, 'ingen hel kopi ennå');
  assert.ok(!env.BACKUP.m.has('ext/2026-01-10/manifest.json'));
  // Endres en rad mens kopien tas, kommer den med senere (REPLACE gir ny rowid)
  db.prepare('INSERT OR REPLACE INTO ext_flights VALUES (?, ?, ?)').run('fl-0', '{"startId":"endret"}', 0);
  const b = await backup(env, { now: at(T0 + 6 * 36e5), rows: 30000 });
  assert.equal(b.ext, '2026-01-10');
  const m = JSON.parse(Buffer.from(env.BACKUP.m.get('ext/2026-01-10/manifest.json').value).toString());
  assert.deepEqual(Object.keys(m.tables), EXT_TABLES.filter((t) => t !== 'fl_nocoord'));
  assert.equal(m.tables.ext_flights.parts.length, 3);
  assert.equal(m.tables.ext_flights.rows, 60001);

  const tom = new DatabaseSync(':memory:');
  tom.exec(manifestSql(m));
  for (const key of manifestKeys(m)) {
    const buf = Buffer.from(env.BACKUP.m.get(key).value);
    assert.equal(checkPart(m, 'kopi/' + key.split('/').slice(-2).join('/'), buf), true, 'hver del har sjekksum');
    tom.exec(partToSql(key.split('/')[2], gunzipSync(buf).toString('utf8')));
  }
  // En endret del, eller en del som ikke står i manifestet, stopper gjenopprettingen
  const k0 = manifestKeys(m)[0], b0 = Buffer.from(env.BACKUP.m.get(k0).value);
  assert.throws(() => checkPart(m, k0, Buffer.concat([b0, Buffer.from([0])])), /stemmer ikke/);
  assert.throws(() => checkPart(m, 'kopi/ext_flights/9999.ndjson.gz', b0), /står ikke/);
  // Eldre kopier uten sjekksum godtas (bare at delen står der)
  assert.equal(checkPart({ tables: { ext_flights: { parts: [{ key: k0, rows: 1 }] } } }, k0, Buffer.from('x')), false);
  assert.equal(tom.prepare('SELECT COUNT(*) AS n FROM ext_flights').get().n, 60000);
  assert.ok(tom.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'ext_flights_n'`).get(), 'indeksene er med');
  assert.equal(tom.prepare("SELECT data FROM ext_flights WHERE id = 'fl-0'").get().data, '{"startId":"endret"}');
  assert.equal(tom.prepare("SELECT data FROM fl_sites WHERE id = '160:1'").get().data, "Testtopp's start");
  assert.deepEqual(manifestKeys(m, ['fl_sites']), ['ext/2026-01-10/fl_sites/0000.ndjson.gz']);
  // Planen for gjenopprettingen tar med alle tabellene, også stedene, med databasen fra manifestet (T14)
  const plan = manifestPlan(m);
  assert.deepEqual(plan.map((x) => x.table), Object.keys(m.tables));
  for (const t of ['places', 'place_starts', 'fl_sites']) assert.equal(plan.find((x) => x.table === t).db, 'flights', t);
  assert.equal(plan.find((x) => x.table === 'ext_flights').rows, 60001);
  assert.equal(manifestPlan({ tables: { ext_flights: { db: 'EXT_DB', rows: 1 } } })[0].db, 'flights-ext');
  assert.throws(() => manifestPlan({ tables: { x: { db: 'ANNEN' } } }), /Ukjent database/);

  // Neste uke: en ny kopi. Den gamle er låst i 30 dager og slettes etter 35.
  assert.equal((await backup(env, { now: at(T0 + 3 * DAY) })).extRows, 0, 'bare én kopi per uke');
  await backup(env, { now: at(T0 + 8 * DAY) });
  assert.ok(env.BACKUP.m.has(`ext/2026-01-18/manifest.json`));
  await backup(env, { now: at(T0 + 36 * DAY) });
  assert.ok(!env.BACKUP.m.has('ext/2026-01-10/manifest.json') && !env.BACKUP.m.has('ext/2026-01-10/ext_flights/0000.ndjson.gz'));
});

test('kopien: tabeller uten rowid leses etter primærnøkkelen, og flyttede tabeller fra EXT_DB', async () => {
  const env = env0(), ext = database();
  env.EXT_DB = ext;
  // EXT_DB brukes bare når flyttingen er ferdig (src/extdb.js)
  env.DB.raw.exec(`CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT); INSERT OR REPLACE INTO app_kv VALUES ('ext:db', '{"mode":"ext"}')`);
  forgetExtDb();
  env.DB.raw.exec('DROP TABLE ext_flights');
  // En tom fl_sites i EXT_DB (for eksempel etter en gjenoppretting) skal ikke tas for registeret, som er i DB
  for (const t of EXT_TABLES.filter((x) => x !== 'ext_flights' && x !== 'fl_sites')) ext.raw.exec(`DROP TABLE ${t}`);
  for (let i = 0; i < 2600; i++) ext.raw.prepare('INSERT INTO ext_flights VALUES (?, ?, ?)').run('fl-' + i, null, i);
  for (let i = 0; i < 26000; i++) env.DB.raw.prepare('INSERT INTO ext_track_stats VALUES (?, ?, ?)').run('u' + (i % 3), 'fl-' + i, `{"v":${i}}`);
  await backup(env, { now: at(T0), rows: 1 }); // én del per kjøring, så markøren for primærnøkkelen lagres og brukes
  for (let i = 1; i < 6; i++) await backup(env, { now: at(T0 + i * 1000), rows: 1 });
  const m = JSON.parse(Buffer.from(env.BACKUP.m.get('ext/2026-01-10/manifest.json').value).toString());
  assert.deepEqual([m.tables.ext_flights.db, m.tables.ext_flights.rows, m.tables.ext_track_stats.db, m.tables.ext_track_stats.rows], ['EXT_DB', 2600, 'DB', 26000]);
  assert.equal(m.tables.fl_sites.db, 'DB');
  const tom = new DatabaseSync(':memory:');
  tom.exec(manifestSql(m));
  for (const key of manifestKeys(m)) tom.exec(partToSql(key.split('/')[2], gunzipSync(env.BACKUP.m.get(key).value).toString('utf8')));
  assert.equal(tom.prepare('SELECT COUNT(DISTINCT owner || id) AS n FROM ext_track_stats').get().n, 26000);
  assert.equal(tom.prepare('SELECT COUNT(*) AS n FROM ext_flights').get().n, 2600);
});

test('kopien: en del som ble lagret før kjøringen stoppet, brukes som den er', async () => {
  const env = env0();
  for (let i = 0; i < 30000; i++) env.DB.raw.prepare('INSERT INTO ext_flights VALUES (?, ?, ?)').run('fl-' + i, null, i);
  await backup(env, { now: at(T0), rows: 1 });
  const state = env.BACKUP.m.get('state/backup.json');
  await backup(env, { now: at(T0 + 1000), rows: 1 });
  env.BACKUP.m.set('state/backup.json', state); // som om tilstanden ikke ble lagret etter forrige del
  const r = await backup(env, { now: at(T0 + 2000) });
  assert.equal(r.ext, '2026-01-10');
  const m = JSON.parse(Buffer.from(env.BACKUP.m.get('ext/2026-01-10/manifest.json').value).toString());
  assert.equal(m.tables.ext_flights.rows, 30000);
});

test('kopien: en kopi som er i gang når listen over tabeller endres, startes på nytt', async () => {
  const env = env0();
  for (let i = 0; i < 30000; i++) env.DB.raw.prepare('INSERT INTO ext_flights VALUES (?, ?, ?)').run('fl-' + i, null, i);
  for (let i = 0; i < 10; i++) env.DB.raw.prepare('INSERT INTO ext_track_stats VALUES (?, ?, ?)').run('u1', 'fl-' + i, '{}');
  // Midt i ext_flights (rowid som markør), lagret av en versjon med én tabell mindre foran: plassen peker nå på ext_track_stats
  await env.BACKUP.put('state/backup.json', JSON.stringify({ ext: { snap: '2026-01-09', started: T0 - 6 * 36e5, at: EXT_TABLES.indexOf('ext_track_stats'), after: 25000, part: 1,
    tables: { ext_flights: [{ key: 'ext/2026-01-09/ext_flights/0000.ndjson.gz', rows: 25000 }] }, schema: Object.fromEntries(env.DB.raw.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table'").all().map((x) => [x.name, x.sql])), last: null, rows: null } }));
  const r = await backup(env, { now: at(T0) });
  assert.equal(r.ext, '2026-01-10');
  const m = JSON.parse(Buffer.from(env.BACKUP.m.get('ext/2026-01-10/manifest.json').value).toString());
  assert.deepEqual([m.tables.ext_flights.rows, m.tables.ext_track_stats.rows], [30000, 10]);
});

test('kopien: en feil i én del stopper ikke de andre, og den siste kopien blir stående', async () => {
  const env = env0();
  env.DB.raw.prepare('INSERT INTO fl_sites VALUES (?, ?, ?)').run('160:1', 'Testtopp', 1);
  env.TRACKS.list = async () => { throw new Error('R2 svarte ikke'); };
  await assert.rejects(backup(env, { now: at(T0) }), /^Error: Kopien av filene stoppet: R2 svarte ikke$/);
  assert.ok(env.BACKUP.m.has('ext/2026-01-10/manifest.json') && env.BACKUP.m.has('db/2026-01-10.json.gz'));
  // En fil som ikke kan leses, stopper ikke de andre
  const env2 = env0();
  for (const k of ['x/u1/1', 'x/u1/2', 'x/u1/3']) await env2.TRACKS.put(k, k);
  const get = env2.TRACKS.get;
  env2.TRACKS.get = async (k) => { if (k === 'x/u1/2') throw new Error('borte'); return get(k); };
  assert.equal((await backup(env2, { now: at(T0) })).retrying, 1);
  assert.deepEqual([env2.BACKUP.m.has('x/u1/1'), env2.BACKUP.m.has('x/u1/3')], [true, true]);
  env2.TRACKS.get = get;
  assert.equal((await backup(env2, { now: at(T0 + 1000) })).copied, 1);
  // Dagskopien og klubbkopien stopper i 40 dager: den siste av hver blir likevel stående
  env.DB.prepare = () => { throw new Error('D1 er nede'); };
  await assert.rejects(backup(env, { now: at(T0 + 40 * DAY) }), /Dagskopien stoppet: D1 er nede.*Klubbdataene er ikke kopiert helt på to uker/);
  assert.ok(env.BACKUP.m.has('ext/2026-01-10/manifest.json') && env.BACKUP.m.has('db/2026-01-10.json.gz'));
});

test('kopien: uten bøtta skjer ingenting', async () => { assert.equal(await backup({ DB: null, TRACKS: null }), null); });

test('kopien: langt færre turer enn forrige gang vises som feil', async () => {
  const env = env0(), db = env.DB.raw;
  for (let i = 0; i < 100; i++) db.prepare('INSERT INTO ext_flights VALUES (?, ?, ?)').run('fl-' + i, '{}', i);
  for (let i = 0; i < 10; i++) db.prepare('INSERT INTO flights VALUES (?, ?, ?)').run('f' + i, '{}', i);
  await backup(env, { now: at(T0) });
  db.exec('DELETE FROM ext_flights WHERE n > 10'); db.exec('DELETE FROM flights WHERE n > 2');
  await assert.rejects(backup(env, { now: at(T0 + DAY) }), /Dagskopien har 3 turer, mot 10/);
  await assert.rejects(backup(env, { now: at(T0 + 8 * DAY) }), /Kopien av klubbdataene har 11 turer, mot 100/);
  assert.ok(env.BACKUP.m.has('ext/2026-01-18/manifest.json'), 'kopien lagres likevel');
  await backup(env, { now: at(T0 + 9 * DAY) }); // feilen meldes én gang per kopi
});
