// Delene av API-et i målingene, og handlingene i revisjonsloggen
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaOf, burning, flush, jobState, record, measure, runJob, slo, SKIP } from '../../src/status.js';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { actionOf } from '../../src/audit.js';

test('delene av API-et har aldri id-er eller navn fra adressen', () => {
  assert.equal(areaOf('/flights/abc123'), 'flights');
  assert.equal(areaOf('/ext/pilots/fl-1'), 'ext/pilots');
  assert.equal(areaOf('/admin/users/u1'), 'admin/users');
  assert.equal(areaOf('/tokens/hemmelig'), 'tokens');
  assert.equal(areaOf('/'), null);
});

test('bare handlinger som endrer tilgang, sletter eller deler noe, logges', () => {
  assert.equal(actionOf('DELETE', '/flights/a1'), 'flight.delete');
  assert.equal(actionOf('PUT', '/flights/a1'), null);
  assert.equal(actionOf('DELETE', '/admin/users/u1'), 'user.delete');
  assert.equal(actionOf('DELETE', '/admin/users/u1/request'), 'user.reject');
  assert.equal(actionOf('GET', '/admin/users'), null);
});

test('sporlageret telles over flere sider, bare når det er bedt om, og en feil koster ikke resten', async () => {
  const saved = [];
  const st = (sql, a = []) => ({ sql, a, bind: (...b) => st(sql, b), first: async () => null, all: async () => ({ results: [{ n: 7 }], meta: { size_after: 1000 } }), run: async () => { saved.push(JSON.parse(a[1])); } });
  const DB = { prepare: (sql) => st(sql), batch: async (l) => { saved.push(JSON.parse(l[0].a[1])); } };
  const list = async ({ cursor }) => (cursor ? { objects: [{ size: 5 }], truncated: false } : { objects: [{ size: 10 }, { size: 20 }], truncated: true, cursor: 'b' });
  assert.equal((await measure({ DB, TRACKS: { list } })).files, undefined);
  const d = await measure({ DB, TRACKS: { list } }, { files: true });
  assert.deepEqual([d.files, d.fileBytes, d.dbBytes, d.extFlights], [3, 35, 1000, 7]);
  assert.equal(saved.at(-1).files, 3);
  await assert.rejects(measure({ DB, TRACKS: { list: async () => { throw new Error('nede'); } } }, { files: true }));
  assert.equal(saved.at(-1).extFlights, 7, 'resten er lagret');
});

function kvDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  const stmt = (sql, a = []) => ({ bind: (...b) => stmt(sql, b), first: async () => raw.prepare(sql).get(...a) ?? null, run: async () => raw.prepare(sql).run(...a) });
  return { raw, prepare: (sql) => stmt(sql), get: (k) => raw.prepare('SELECT value FROM app_kv WHERE key = ?').get(k)?.value };
}

test('faste jobber: utfallet lagres, en feil beholder tidspunktet for siste vellykkede kjøring', async () => {
  const db = kvDb(), log = console.error; console.error = () => {};
  const row = () => JSON.parse(db.get('job:backup'));
  await runJob(db, 'backup', async () => ({ copied: 2, left: 1, removed: 0 }));
  const { ok } = row();
  assert.deepEqual([row().info.left, row().error], [1, null]);
  await runJob(db, 'backup', async () => { throw new Error('nede'); });
  console.error = log;
  assert.deepEqual([row().error, row().ok], ['nede', ok]);
  assert.equal(jobState('backup', row()), 'failed');
  assert.equal(jobState('backup', { ok, error: null }, ok + 14 * 36e5), 'late');
  assert.equal(jobState('backup', { ok, error: null }, ok + 7 * 36e5), 'ok');
  assert.equal(jobState('backup', undefined), 'never');
  assert.equal(db.get('lock:backup'), undefined, 'låsen er tatt bort');
});

test('faste jobber: en jobb som ikke kjørte, skjuler ikke en feil, og en jobb som henger, stopper ikke resten', async () => {
  const db = kvDb(), log = console.error; console.error = () => {};
  await runJob(db, 'migrate', async () => { throw new Error('steg feilet'); });
  assert.equal(await runJob(db, 'migrate', async () => SKIP), SKIP);
  assert.equal(JSON.parse(db.get('job:migrate')).error, 'steg feilet');
  // Over fristen: noteres som feil, og låsen står til jobben er ferdig, så den ikke startes to ganger
  let finish;
  await runJob(db, 'weather', () => new Promise((r) => { finish = r; }), { deadline: 20 });
  assert.match(JSON.parse(db.get('job:weather')).error, /brukte mer enn/);
  let ran = false;
  assert.equal(await runJob(db, 'weather', async () => { ran = true; }), SKIP);
  assert.equal(ran, false);
  finish('ferdig'); await new Promise((r) => setTimeout(r, 10));
  await runJob(db, 'weather', async () => { ran = true; });
  console.error = log;
  assert.equal(ran, true);
  assert.equal(JSON.parse(db.get('job:weather')).error, null);
});

test('målene for tjenesten: andel, feilbudsjett og bare de siste 28 dagene', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const site = (day, n, errors, slow) => ({ day, area: 'flights', n, errors, slow });
  const [a, l, ha] = slo([site('2026-11-01', 100, 100, 100), site('2026-12-01', 600, 1, 0), site('2026-12-24', 400, 1, 20), { day: '2026-12-24', area: 'ext/tracks', n: 9000, errors: 90, slow: 0 }], now);
  assert.deepEqual([a.kind, a.n, a.bad, a.value, Math.round(a.budget * 100)], ['site', 1000, 2, 0.998, 60]);
  assert.deepEqual([l.value, l.budget < 0], [0.98, true]);
  assert.deepEqual([ha.kind, ha.n, ha.value], ['harvest', 9000, 0.99], 'hentingen måles for seg');
  assert.deepEqual(slo([], now).map((x) => [x.value, x.budget]), Array(4).fill([null, null]));
});

test('varselet om mange feil: nok feil, høy andel og nylig, for siden og hentingen hver for seg', () => {
  const now = Date.parse('2026-12-24T12:00:00Z'), r = (area, n, errors, hours = 1, day = '2026-12-24') => ({ day, area, n, errors, last_error: errors ? now - hours * 36e5 : null });
  assert.deepEqual(burning([], now), { site: 'ok', harvest: 'ok' });
  assert.deepEqual(burning([r('kv', 60, 11), r('flights', 400, 0), r('ext/tracks', 12000, 60)], now), { site: 'burning', harvest: 'ok' }, 'mange lagrede spor skjuler ikke feil på siden');
  assert.equal(burning([r('kv', 60, 9)], now).site, 'ok', 'for få feil');
  assert.equal(burning([r('kv', 1000, 11)], now).site, 'ok', 'for lav andel');
  assert.equal(burning([r('kv', 60, 11, 7)], now).site, 'ok', 'ingen nye feil på seks timer');
  assert.equal(burning([r('kv', 60, 11, 1, '2026-12-22')], now).site, 'ok', 'eldre enn i går');
});

test('tallene legges tilbake når databasen er opptatt, og lesing holdes utenfor hentingen', async () => {
  let down = true; const rows = [];
  const db = { prepare: () => ({ bind: (...a) => a }), batch: async (l) => { if (down) throw new Error('D1 DB is overloaded'); rows.push(...l); } };
  await flush({ prepare: db.prepare, batch: async () => {} }); // tømmer det andre tester har lagt igjen
  const now = Date.parse('2026-12-24T12:00:00Z'), rec = (path, status, method) => record({ DB: db }, null, path, status, 100, now, method);
  rec('/kv/prefs', 503, 'PUT'); rec('/ext/tracks/12', 200, 'PUT'); rec('/ext/tracks', 200, 'GET'); rec('/flsites', 200, 'GET');
  await assert.rejects(flush(db));
  rec('/kv/prefs', 503, 'PUT');
  down = false;
  await flush(db);
  assert.deepEqual(rows.map((r) => [r[1], r[2], r[3]]).sort(), [['ext/tracks', 1, 0], ['ext/tracks-read', 1, 0], ['flsites-read', 1, 0], ['kv', 2, 2]]);
});

test('sammendraget til den felles statussiden har bare tilstander og tall, og sendes bare med binding', async () => {
  const { snapshot, sendStatus, JOBS } = await import('../../src/status.js');
  const raw = new DatabaseSync(':memory:');
  raw.exec(`CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE metrics_api (day TEXT, area TEXT, n INTEGER, errors INTEGER, slow INTEGER, ms INTEGER, max_ms INTEGER, last_error INTEGER, PRIMARY KEY (day, area));
    CREATE TABLE metrics_daily (day TEXT PRIMARY KEY, data TEXT, at INTEGER);
    CREATE TABLE audit (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, user_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT);`);
  const stmt = (sql, a = []) => ({ bind: (...b) => stmt(sql, b), first: async () => raw.prepare(sql).get(...a) ?? null,
    all: async () => ({ results: raw.prepare(sql).all(...a) }), run: async () => raw.prepare(sql).run(...a), _run: () => raw.prepare(sql).run(...a) });
  const DB = { prepare: (sql) => stmt(sql), batch: async (l) => l.map((s) => s._run()) };
  const now = Date.UTC(2026, 6, 15, 12), day = new Date(now).toISOString().slice(0, 10);
  for (const id of Object.keys(JOBS)) if (id !== 'move') raw.prepare('INSERT INTO app_kv VALUES (?, ?)').run('job:' + id, JSON.stringify({ at: now - 6e4, ok: now - 6e4, error: null }));
  raw.prepare("INSERT INTO app_kv VALUES ('job:report', ?)").run(JSON.stringify({ at: now, ok: null, error: 'tidsavbrudd' }));
  raw.prepare("INSERT INTO metrics_api VALUES (?, 'flights', 100, 0, 2, 12000, 900, NULL)").run(day);
  raw.prepare("INSERT INTO metrics_daily VALUES (?, ?, ?)").run(day, JSON.stringify({ dbBytes: 5000, flights: 10, extFlights: 90, users: 3, extTracks: 40, extMissing: 60, files: 50, fileBytes: 500000 }), now);
  raw.prepare("INSERT INTO metrics_daily VALUES (?, ?, ?)").run(new Date(now - 86400e3).toISOString().slice(0, 10), JSON.stringify({ dbBytes: 5000, flights: 10, extFlights: 90, users: 3, extTracks: 40, extMissing: 60 }), now - 86400e3);
  raw.prepare("INSERT OR REPLACE INTO app_kv VALUES ('job:weather', ?)").run(JSON.stringify({ at: now - 6e4, ok: now - 4e6, error: 'svar 503 fra https://kilde.example.invalid/x?y=1' }));
  raw.prepare("INSERT INTO audit (at, user_id, action, target) VALUES (?, 'u-eier', 'token.create', 'Hemmelig navn')").run(now - 1000);
  raw.prepare("INSERT INTO audit (at, user_id, action, target) VALUES (?, 'u-annen', 'flight.delete', 'Pilot Testesen')").run(now - 2000);
  const s0 = await snapshot({ DB, OWNER_ID: 'u-eier' }, now);
  // Detaljene: jobbene med feiltekst uten adresse, og revisjonen uten hvem eller hva
  assert.equal(s0.detail.jobs.find((j) => j.id === 'weather').error, 'svar 503 fra [adresse]');
  assert.deepEqual(s0.detail.events.filter((e) => e.kind === 'audit').map((e) => [e.action, e.by]), [['token.create', 'owner'], ['flight.delete', 'user']]);
  assert.equal(s0.detail.api_days[0].requests, 100);
  // Klubbsporene som gjenstår, for prognosen: ingen lagret siste døgn gir per_day 0, ikke null
  assert.deepEqual(s0.detail.backfill, [{ id: 'klubbspor', label: 'Klubbspor', done: 40, total: 100, per_day: 0, rows_per_unit: 0, bytes_per_unit: 10000, store: 'r2' }]);
  for (const bad of ['Hemmelig', 'Testesen', 'u-eier', 'example.invalid']) assert.ok(!JSON.stringify(s0).includes(bad), bad);
  raw.exec("DELETE FROM audit; UPDATE app_kv SET value = '" + JSON.stringify({ at: now - 6e4, ok: now - 6e4, error: null }) + "' WHERE key = 'job:weather'");
  const s = await snapshot({ DB }, now);
  assert.equal(s.schema, 'hofstadnet-status/1');
  assert.equal(s.service, 'flights');
  assert.equal(s.state, 'ok');
  assert.equal(s.jobs.move, undefined);
  assert.equal(s.jobs.report, undefined);
  assert.deepEqual(s.api_24h, { requests: 100, errors: 0, slow: 2, avg_ms: 120 });
  assert.equal(s.slo_28d.availability, 1);
  assert.deepEqual(s.size, { db_bytes: 5000, rows: 100 });
  assert.deepEqual(s.backup, { state: 'ok', age_h: 0 });
  assert.equal(s.sources, null);
  assert.ok(!JSON.stringify(s).includes('users') && JSON.stringify(s).length < 48 * 1024);
  assert.deepEqual(Object.keys(s).sort(), ['api_24h', 'at', 'backup', 'detail', 'errors', 'jobs', 'ok', 'schema', 'service', 'size', 'slo_28d', 'sources', 'state', 'version']);
  // Skjemaet eies av wx. Kopien i contracts/status/ holdes lik av den daglige kontrollen i hofstadnet/operations.
  const { default: Ajv } = await import('ajv/dist/2020.js');
  const { default: addFormats } = await import('ajv-formats');
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
  addFormats(ajv);
  const valid = ajv.compile(JSON.parse(readFileSync(new URL('../../contracts/status/v1.json', import.meta.url))));
  assert.ok(valid(s), JSON.stringify(valid.errors));
  assert.ok(valid(s0), JSON.stringify(valid.errors));
  // Uten data: ingen kjøringer, kall eller målinger ennå
  raw.exec('DELETE FROM app_kv; DELETE FROM metrics_api; DELETE FROM metrics_daily;');
  const bare = await snapshot({ DB }, now);
  assert.ok(valid(bare), 'uten data: ' + JSON.stringify(valid.errors));
  assert.equal(await sendStatus({ DB }, { now }), 'ingen binding');
  const got = [];
  assert.equal(await sendStatus({ DB, STATUS: { report: async (x) => { got.push(x); return { ok: true }; } } }, { now }), 'ok');
  // Bare en positiv kvittering er levert (T20): avslag og tomt svar er feil i jobben
  await assert.rejects(sendStatus({ DB, STATUS: { report: async () => ({ ok: false, error: 'kontrakt: state' }) } }, { now }), /avvist: kontrakt: state/);
  await assert.rejects(sendStatus({ DB, STATUS: { report: async () => undefined } }, { now }), /ingen kvittering/);
  assert.equal(got.length, 1);
  await assert.rejects(sendStatus({ DB, STATUS: { report: () => new Promise(() => {}) } }, { now, timeoutMs: 20 }), /tidsavbrudd/);
});

test('backfill: lagret per døgn mellom de to siste målingene, og ingenting uten tall for klubbsporene', async () => {
  const { backfill } = await import('../../src/status.js');
  const row = (day, d) => ({ day, data: JSON.stringify(d) });
  assert.deepEqual(backfill([]), []);
  assert.deepEqual(backfill([row('2026-07-10', { flights: 1 })]), []);
  const one = backfill([row('2026-07-10', { extTracks: 10, extMissing: 5 })])[0];
  assert.equal(one.per_day, null, 'én måling gir ingen takt');
  assert.equal(one.bytes_per_unit, null);
  const b = backfill([row('2026-07-12', { extTracks: 30, extMissing: 70, files: 4, fileBytes: 1000 }), row('2026-07-10', { extTracks: 10, extMissing: 90 }), { day: '2026-07-11', data: 'ikke json' }])[0];
  assert.deepEqual(b, { id: 'klubbspor', label: 'Klubbspor', done: 30, total: 100, per_day: 10, rows_per_unit: 0, bytes_per_unit: 250, store: 'r2' });
});

test('backfill: sporanalysen med nyeste versjon, fart bare mellom målinger med samme versjon', async () => {
  const { backfill, FETCH_JOBS } = await import('../../src/status.js');
  const row = (day, d) => ({ day, data: JSON.stringify(d) });
  const a = backfill([row('2026-07-10', { extTracks: 100, extMissing: 0, extAnalyzed: 20, extAnalyzedV: 3 }), row('2026-07-12', { extTracks: 100, extMissing: 0, extAnalyzed: 60, extAnalyzedV: 3 })]);
  assert.deepEqual(a.find((x) => x.id === 'sporanalyse'), { id: 'sporanalyse', label: 'Sporanalyse', done: 60, total: 100, per_day: 20, rows_per_unit: null, bytes_per_unit: null, store: 'd1', job: 'trackstats' });
  const b = backfill([row('2026-07-10', { extTracks: 100, extMissing: 0, extAnalyzed: 90, extAnalyzedV: 2 }), row('2026-07-11', { extTracks: 100, extMissing: 0, extAnalyzed: 5, extAnalyzedV: 3 })]);
  assert.equal(b.find((x) => x.id === 'sporanalyse').per_day, null, 'ny versjon: ingen fart ennå');
  assert.equal(FETCH_JOBS.trackstats, 'Sporanalyse');
});
