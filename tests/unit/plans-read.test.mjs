// Planene for leserutene mot klubbdatabasen som sidene bruker (flystedsiden, dagsvisningen, rekordene). Et oppslag for
// noen startsteder eller én dag skal slå opp i indeksen for det, ikke lese alle klubbturene til eieren: 31.12.2026 leste
// GET /ext/flights?start=… alle 770 000 turene for hvert kall, fordi databasen uten statistikk valgte datoindeksen for
// «start_id IN (…)», og klubbdatabasen ble overbelastet (rekordene på flystedsiden feilet). D1 har ingen statistikk
// (ANALYZE), så testen kjører uten. Planen avhenger ikke av maskinen, så testen er rask og går i hver kjøring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extRoutes } from '../../src/ext.js';
import { extStatsRoutes } from '../../src/extstats.js';
import { seed, timedD1 } from '../support/load-db.mjs';

// Oppslag på bare eieren i turene eller analysene
const WHOLE_OWNER = /^SEARCH \w+ USING (PRIMARY KEY|(COVERING )?INDEX (ext_flights_\w+|sqlite_autoindex_ext_track_stats_\w+)) \(owner=\?\)$/;
const ROUTES = [
  '/ext/flights?start=1001,1002&all=1&limit=5000&totals=1', // flystedsiden: lista og tallene
  '/ext/flights?start=1001&all=1&limit=5000&from=2024-01-01&to=2024-12-31', // ett år
  '/ext/flights?date=2020-05-05&all=1', // dagsvisningen
  '/ext/track-stats/records?start=1001,1002',
  '/ext/track-stats/records?start=1001&ar=2024',
  '/ext/track-stats/site?start=1001,1002',
];

test('leserutene for startsteder og dager slår opp i indeksen, aldri alle klubbturene til eieren', async () => {
  const db = timedD1();
  await seed(db, { pilots: 40, flights: 6000, tracked: 0.3, maxPerPilot: 800, big: 2 });
  db.raw.exec('CREATE INDEX IF NOT EXISTS ext_flights_site ON ext_flights (owner, start_id, date)'); // src/migrate.js
  const h = { json: (x) => x, err: (status, msg) => ({ status, msg }) }, me = { id: 'eier' }, env = { DB: db };
  const bad = [];
  for (const u of ROUTES) {
    db.sqls.length = 0;
    const url = new URL('http://flylogg.example.invalid/api' + u), path = url.pathname.slice(4);
    const r = path.startsWith('/ext/track-stats') ? await extStatsRoutes(path, 'GET', null, env, url, me, h) : await extRoutes(path, 'GET', null, env, url, me, h, true);
    assert.ok(r && !r.status, `${u} svarte ikke: ${JSON.stringify(r)?.slice(0, 100)}`);
    for (const sql of new Set(db.sqls.filter((x) => /^\s*(SELECT|WITH)\b/i.test(x)))) {
      for (const p of db.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all()) if (WHOLE_OWNER.test(p.detail)) bad.push(`${u}: ${p.detail}: ${sql.replace(/\s+/g, ' ').slice(0, 90)}`);
    }
  }
  assert.deepEqual(bad, []);
});
