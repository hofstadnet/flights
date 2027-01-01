// Analysen av klubbsporene (src/extstats.js) i bruk: flytid fra sporet der kilden mangler den, kvalitetsflagg når kilden
// og sporet er uenige, og startretning og termikk per startsted. Oppdiktede piloter, steder og turer i node:sqlite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { extSchema, refreshSums } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';
import { extStatsRoutes, siteSummary } from '../../src/extstats.js';
import { sumQuality } from '../../src/quality.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: r.changes } }; } });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => ({ meta: { changes: db.prepare(x.sql).run(...x.a).changes } })), raw: db };
}
const h = { json: (o) => o, err: (status, message) => ({ status, message }), readBody: async (req) => req.body };

async function setup() {
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, hidden) VALUES ('fl-1', 'eier', 'ext', '1', 'Testpilot', 0), ('fl-2', 'eier', 'ext', '2', 'Skjult', 1)`);
  const add = (id, sec, { pilot = 'fl-1', start = '7', starts = 1, date = '2026-06-01' } = {}) => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved)
    VALUES (?, 'eier', ?, ?, '12:00', ?, 1, 1)`).run(id, pilot, date, JSON.stringify({ startId: start, cls: 'PG', durationSec: sec, starts }));
  const stats = (id, s) => db.raw.prepare(`INSERT INTO ext_track_stats (owner, id, v, data, at) VALUES ('eier', ?, 1, ?, 0)`).run(id, JSON.stringify(s));
  const route = (path, m = 'GET', body = null) => extStatsRoutes(path.split('?')[0], m, { body }, {}, new URL('https://flylogg.test/api' + path), { id: 'eier' }, h, { db, moving: false });
  return { db, add, stats, route };
}

test('flytiden fra sporet brukes der kilden mangler den, og uenighet mellom kilden og sporet flagges', async () => {
  const { db, add, stats } = await setup();
  add('fl-10', 0); stats('fl-10', { dur: 1800 }); // kilden mangler flytid
  add('fl-11', 3600); stats('fl-11', { dur: 600 }); // uenige
  add('fl-12', 3600, { starts: 3, date: '2026-06-02' }); stats('fl-12', { dur: 600 }); // flere starter: tiden hos kilden er summen
  add('fl-13', 1200); stats('fl-13', { dur: 1300 }); // nær nok
  add('fl-14', 600); stats('fl-14', { none: 1 }); // kunne ikke analyseres
  add('fl-15', 0); stats('fl-15', { dur: 999999 }); // ødelagt spor: brukes ikke
  await refreshSums(db, 'eier');
  const sums = JSON.parse(db.raw.prepare(`SELECT sums FROM ext_pilots WHERE id = 'fl-1'`).get().sums);
  assert.equal(sums.sec, 1800 + 3600 * 2 + 1200 + 600);
  assert.equal(sums.max_sec, 3600);
  const site = db.raw.prepare(`SELECT sec FROM ext_pilot_sites WHERE pilot_id = 'fl-1'`).get();
  assert.equal(site.sec, sums.sec);
  const q = sumQuality([{ sums: JSON.stringify(sums) }]);
  assert.deepEqual([q.durFromTrack, q.durDiff, q.trackUnread, q.noDuration], [1, 1, 1, 2]);
});

test('ny analyse gjør at summene regnes ut på nytt, og en eldre versjon overskriver ikke en nyere', async () => {
  const { db, add, route } = await setup();
  add('fl-10', 0);
  await refreshSums(db, 'eier');
  assert.equal(JSON.parse(db.raw.prepare(`SELECT sums FROM ext_pilots WHERE id = 'fl-1'`).get().sums).sec, 0);
  assert.deepEqual(await route('/ext/track-stats', 'PUT', { v: 2, stats: [{ id: '10', s: { dur: 900 } }] }), { saved: 1 });
  // De gamle summene står til de er regnet ut på nytt
  assert.equal(db.raw.prepare(`SELECT stale FROM ext_pilots WHERE id = 'fl-1'`).get().stale, 1);
  assert.deepEqual(await route('/ext/track-stats', 'PUT', { v: 1, stats: [{ id: '10', s: { dur: 1 } }] }), { saved: 0 });
  await refreshSums(db, 'eier');
  assert.equal(JSON.parse(db.raw.prepare(`SELECT sums FROM ext_pilots WHERE id = 'fl-1'`).get().sums).sec, 900);
});

test('startretning, vind, flytid og termikk per startsted, uten skjulte piloter', async () => {
  const { add, stats, route } = await setup();
  const th = (lat, lon, avg) => [lat, lon, avg, 200, 1500];
  add('fl-10', 1000); stats('fl-10', { to: [61.1, 10.1, 900, 271], dur: 1000, wind: { from: 265, speed: 4 }, th: [th(61.11, 10.12, 2), th(61.1101, 10.1201, 3)] });
  add('fl-11', 2000); stats('fl-11', { to: [61.1002, 10.1002, 910, 250], dur: 2000, wind: { from: 280, speed: 3 }, th: [th(61.1102, 10.1202, 1)] });
  add('fl-12', 3000); stats('fl-12', { to: [61.1001, 10.1001, 905, 5], dur: 3000, th: [th(61.2, 10.3, 2)] }); // bare én tur der: ikke et termikksted
  add('fl-13', 600); stats('fl-13', { none: 1 });
  add('fl-14', 600, { pilot: 'fl-2' }); stats('fl-14', { to: [61, 10, 0, 90], dur: 600 });
  add('fl-15', 600, { start: '8' }); stats('fl-15', { to: [62, 11, 0, 90], dur: 600 });
  const s = await route('/ext/track-stats/site?start=7');
  assert.equal(s.n, 3);
  assert.equal(s.sec, 2000);
  assert.equal(s.maxSec, 3000);
  assert.equal(s.dirs[12], 1); // 271° er vest
  assert.equal(s.dirs[11], 1); // 250° er VSV
  assert.equal(s.dirs[0], 1); // 5° er nord
  assert.equal(s.wind.reduce((a, b) => a + b, 0), 2);
  assert.deepEqual(s.to, [61.1001, 10.1001, 905]);
  assert.equal(s.th.length, 1);
  assert.equal(s.th[0].n, 2);
  assert.equal(s.th[0].climb, 2);
  assert.equal((await route('/ext/track-stats/site?start=7,8')).n, 4);
  assert.equal((await route('/ext/track-stats/site?start=x')).status, 400);
  // Ett år (?ar=): bare turene det året
  add('fl-16', 900, { date: '2024-07-02' }); stats('fl-16', { to: [61.1, 10.1, 900, 90], dur: 900 });
  assert.equal((await route('/ext/track-stats/site?start=7&ar=2024')).n, 1);
  assert.equal((await route('/ext/track-stats/site?start=7&ar=2026')).n, 3);
  assert.equal((await route('/ext/track-stats/site?start=7&ar=2025')).n, 0);
  assert.equal((await route('/ext/track-stats/site?start=7&ar=24')).status, 400);
  // Per tur for Utvikling: bare tall, uten skjulte piloter og turer uten analyse, i perioden
  const d = await route('/ext/track-stats/flights?from=2026-01-01&to=2026-12-31');
  assert.equal(d.flights.length, 4);
  assert.ok(d.flights.every((f) => /^\d+$/.test(f.trip) && !('name' in f)));
  assert.ok(!d.flights.some((f) => f.pilot === 'fl-2'));
  assert.equal((await route('/ext/track-stats/flights?from=2024-01-01&to=2024-12-31')).flights.length, 1);
  assert.equal((await route('/ext/track-stats/flights')).flights.length, 5);
  assert.equal((await route('/ext/track-stats/site?start=' + Array.from({ length: 21 }, (_, i) => i + 1).join(','))).status, 400);
  assert.deepEqual(siteSummary([]), { n: 0, tracks: 0, sec: null, maxSec: null, dirs: new Array(16).fill(0), wind: new Array(16).fill(0), to: null, th: [] });
});

test('rekordene per startsted: beste per klasse i hver kategori, bare turer med spor og kjent dato', async () => {
  const { db, add, stats, route } = await setup();
  const setKm = (id, km, cls = 'PG') => db.raw.prepare(`UPDATE ext_flights SET data = json_set(data, '$.distanceKm', ?, '$.cls', ?) WHERE id = ?`).run(km, cls, id);
  add('fl-20', 7200); setKm('fl-20', 12); stats('fl-20', { dur: 7200, maxAlt: 1500, xc: { type: 'Fri flyging', km: 14, all: { free: 14, flat: 9, fai: 7, quad: 10 } } });
  db.raw.prepare(`UPDATE ext_track_stats SET v = 3 WHERE id = 'fl-20'`).run();
  add('fl-21', 3600); setKm('fl-21', 30); // uten spor: ikke med
  add('fl-22', 1800); stats('fl-22', { dur: 1800, xc: { type: 'FAI-trekant', km: 20 } }); // eldre analyse: bare beste type
  add('fl-23', 9000, { starts: 4 }); setKm('fl-23', 50); stats('fl-23', { dur: 900 }); // flere starter: tid og distanse hos kilden er summen
  add('fl-24', 5000); setKm('fl-24', 40, 'PPG'); stats('fl-24', { dur: 5000 });
  add('fl-25', 99999, { pilot: 'fl-2' }); stats('fl-25', { dur: 900 }); // skjult pilot
  add('fl-26', 7000, { start: '8' }); stats('fl-26', { dur: 900 }); // annet startsted
  add('fl-27', 8000, { date: '2014-00-00' }); stats('fl-27', { dur: 8000 }); // ukjent dato
  add('fl-28', 600); stats('fl-28', { none: 1 }); // sporet kunne ikke leses
  const r = await route('/ext/track-stats/records?start=7');
  const top = (k, cls = 'PG') => r.records.filter((x) => x.k === k && x.cls === cls).sort((a, b) => b.val - a.val).map((x) => [x.trip, x.val]);
  assert.deepEqual(top('sec'), [['20', 7200], ['22', 1800]]);
  assert.deepEqual(top('free'), [['20', 14]]);
  assert.deepEqual(top('fai'), [['22', 20], ['20', 7]]);
  assert.deepEqual(top('flat'), [['20', 9]]);
  assert.deepEqual(top('quad'), [['20', 10]]);
  assert.deepEqual(top('alt'), [['20', 1500]]);
  assert.deepEqual(top('free', 'PPG'), [['24', 40]]);
  assert.equal(r.records.find((x) => x.trip === '20').pilot, 'Testpilot');
  assert.ok(!r.records.some((x) => ['21', '25', '26', '27', '28'].includes(x.trip)));
  assert.equal(r.older, 3);
  assert.deepEqual(r.basis, { n: 4, pilots: 1 });
  // Turer med spor hos kilden som ikke er analysert ennå: antallet og den lengste per klasse etter distansen hos kilden
  add('fl-29', 3000, { pilot: 'fl-2' }); setKm('fl-29', 90); // skjult pilot: ikke med
  add('fl-19', 3000, { date: '2015-00-00' }); setKm('fl-19', 80); // ukjent dato: ikke med
  add('fl-18', 3000, { starts: 3 }); setKm('fl-18', 70); // flere starter: distansen er summen
  const w = (await route('/ext/track-stats/records?start=7')).waiting;
  assert.equal(w.n, 2);
  assert.deepEqual(w.best, [{ cls: 'PG', trip: '21', date: '2026-06-01', pilotId: 'fl-1', pilot: 'Testpilot', km: 30 }]);
  assert.deepEqual((await route('/ext/track-stats/records?start=8')).waiting, { n: 0, best: [] });
  assert.deepEqual((await route('/ext/track-stats/records?start=7&ar=2025')).records, []);
  assert.equal((await route('/ext/track-stats/records?start=x')).status, 400);
});

test('rekordene lagres et kvarter, og de sist kjente vises når klubbdatabasen er opptatt', async () => {
  const { add, stats, db } = await setup();
  add('fl-30', 3600); stats('fl-30', { dur: 3600 });
  const kvDb = new DatabaseSync(':memory:');
  kvDb.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  const kv = { prepare: (sql) => { const st = (a = []) => ({ bind: (...b) => st(b), first: async () => kvDb.prepare(sql).get(...a) ?? null, run: async () => kvDb.prepare(sql).run(...a) }); return st(); } };
  let busy = false;
  const ext = { db: { prepare: (sql) => (busy ? { bind: () => ({ all: async () => { throw new Error('D1_ERROR: Database is overloaded'); } }) } : db.prepare(sql)) }, moving: false };
  const get = () => extStatsRoutes('/ext/track-stats/records', 'GET', {}, { DB: kv }, new URL('https://flylogg.test/api/ext/track-stats/records?start=7'), { id: 'eier' }, h, ext);
  const first = await get();
  assert.equal(first.records.find((x) => x.k === 'sec').val, 3600);
  busy = true;
  assert.deepEqual((await get()).records, first.records); // fersk: fra lagringen uten å spørre klubbdatabasen
  kvDb.prepare('UPDATE app_kv SET value = json_set(value, \'$.at\', 0)').run();
  const stale = await get();
  assert.equal(stale.stale, true);
  assert.deepEqual(stale.records, first.records);
  kvDb.exec('DELETE FROM app_kv');
  await assert.rejects(get(), /overloaded/);
});
