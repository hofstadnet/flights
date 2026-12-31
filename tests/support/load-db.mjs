// Klubbdatabasen på node:sqlite med oppdiktede piloter, turer og analyser, i like store mengder som i drift (SCALE), og
// en D1 som måler hver setning. Brukes av lasttesten (tests/load/) og av planene i tests/unit/plans.test.mjs.
import { DatabaseSync } from 'node:sqlite';
import { extSchema } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';
import { extStatsSchema } from '../../src/extstats.js';

export const SCALE = { pilots: 5885, flights: 759523, tracked: 0.2, maxPerPilot: 3343, big: 82 };
// Fast tilfeldighet, så tallene er like fra gang til gang
function rng(seed = 42) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

/** D1 på node:sqlite, som måler hver setning og hver batch. */
export function timedD1() {
  const db = new DatabaseSync(':memory:');
  const log = [];
  const time = (kind, sql, fn) => { const t = performance.now(); try { return fn(); } finally { log.push({ kind, sql: sql.slice(0, 80).replace(/\s+/g, ' '), ms: performance.now() - t }); } };
  const sqls = [];
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b),
    all: async () => time('all', sql, () => ({ results: db.prepare(sql).all(...a) })),
    first: async () => time('first', sql, () => db.prepare(sql).get(...a) ?? null),
    run: async () => time('run', sql, () => { const r = db.prepare(sql).run(...a); return { success: true, meta: { changes: Number(r.changes) } }; }) });
  return { prepare: (sql) => { sqls.push(sql); return stmt(sql); }, batch: async (l) => time('batch', l.map((x) => x.sql).join(' ; '), () => { db.exec('BEGIN'); try { const r = l.map((x) => db.prepare(x.sql).run(...x.a)); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }), raw: db, log, sqls };
}

/** Bygger klubbdatabasen med SCALE oppdiktede piloter, turer og analyser. */
export async function seed(db, scale = SCALE, owner = 'eier') {
  await extSchema(db); await syncSchema(db); await extStatsSchema(db);
  db.raw.exec('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT)');
  const r = rng();
  const gliders = Array.from({ length: 300 }, (_, i) => `Prøveprodusent Modell ${i % 60} ${['S', 'M', 'ML', 'L'][i % 4]}`);
  const sites = Array.from({ length: 1500 }, (_, i) => [String(1000 + i), `Prøvested ${i}`]);
  // Turer per pilot: de største først, så resten jevnt fordelt med litt spredning
  const counts = [];
  for (let i = 0; i < scale.big; i++) counts.push(Math.round(scale.maxPerPilot - (scale.maxPerPilot - 1000) * (i / scale.big)));
  let left = scale.flights - counts.reduce((a, b) => a + b, 0);
  const rest = scale.pilots - scale.big;
  for (let i = 0; i < rest; i++) { const n = i === rest - 1 ? left : Math.max(1, Math.min(left, Math.round((left / (rest - i)) * (0.2 + 1.6 * r())))); counts.push(n); left -= n; }
  db.raw.exec('BEGIN');
  const p = db.raw.prepare(`INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES (?, ?, 'ext', ?, ?)`);
  const f = db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved) VALUES (?, ?, ?, ?, '12:00', ?, ?, ?)`);
  const t = db.raw.prepare(`INSERT INTO ext_track_stats (owner, id, v, data, at) VALUES (?, ?, 3, ?, 0)`);
  let fid = 1;
  counts.forEach((n, i) => {
    // De største pilotene har mange vingetekster, som i drift (over 80 for én pilot, skrevet på mange måter)
    const pid = `fl-${i + 1}`, own = i < scale.big ? gliders.slice(i % 200, i % 200 + 90) : gliders.slice((i * 7) % 290, (i * 7) % 290 + 1 + (i % 5));
    p.run(pid, owner, String(i + 1), `Testpilot ${i + 1}`);
    for (let k = 0; k < n; k++) {
      const id = `fl-${fid++}`, [sid, name] = sites[Math.floor(r() * sites.length)], track = r() < scale.tracked;
      const y = 2005 + Math.floor(r() * 21), date = `${y}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`;
      f.run(id, owner, pid, date, JSON.stringify({ tripId: id.slice(3), date, time: '12:00', durationSec: Math.floor(r() * 18000), starts: 1, distanceKm: Math.round(r() * 1500) / 10,
        glider: own[k % own.length], cls: 'PG', takeoff: name, startId: sid, countryId: '160', hasTrack: track }), track ? 1 : 0, track ? 1 : 0);
      if (track) t.run(owner, id, JSON.stringify({ dur: Math.floor(r() * 18000), maxAlt: Math.floor(500 + r() * 2500), speed: r() * 30, climb: r() * 8, nTh: Math.floor(r() * 20),
        xc: { km: Math.round(r() * 1500) / 10 }, ga: Array.from({ length: Math.floor(r() * 8) }, () => [Math.round(20 + r() * 30), Math.floor(10 + r() * 200)]) }));
    }
  });
  db.raw.exec('COMMIT');
  return { owner, pilots: counts.length, flights: fid - 1 };
}

