// Planene for to setninger som overbelastet klubbdatabasen i drift 31.12.2026 uten at noe annet stoppet dem:
// - Sammendraget til værtjenesten (src/klaff.js) leste alle klubbturene for hvert startsted, fordi eieren manglet i
//   vilkåret og indeksen (owner, start_id, date) ikke kunne brukes. Sju steder etter hverandre hver time.
// - Slettingen av startsteder piloten ikke lenger har turer fra (sitesOf i src/ext.js) leste alle turene til piloten
//   én gang for hvert startsted (NOT EXISTS per rad), og var den tyngste setningen i databasen.
// Planen avhenger ikke av maskinen, så testen er rask. Oppdiktede piloter, steder og turer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refreshSums } from '../../src/ext.js';
import { flSchema } from '../../src/flsites.js';
import { siteSummary } from '../../src/klaff.js';
import { seed, timedD1 } from '../support/load-db.mjs';

const plan = (db, sql) => db.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all().map((r) => r.detail);

test('sammendraget per startsted slår opp startstedet i indeksen, ikke alle klubbturene', async () => {
  const ext = timedD1(), main = timedD1();
  const s = await seed(ext, { pilots: 10, flights: 2000, tracked: 0.3, maxPerPilot: 500, big: 1 });
  // Indeksen lages av en migrering i drift (src/migrate.js), ikke av skjemaet
  ext.raw.exec('CREATE INDEX IF NOT EXISTS ext_flights_site ON ext_flights (owner, start_id, date)');
  ext.raw.prepare("INSERT OR IGNORE INTO ext_sync (owner, club_id, country_id) VALUES (?, '1', '160')").run(s.owner);
  await flSchema(main);
  main.raw.exec(`INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon, ele) VALUES ('fl:9001', '9001', '160', 'Testfjellet', 61.3, 10.4, 700)`);
  ext.sqls.length = 0;
  await siteSummary(main, ext, '9001');
  const sql = ext.sqls.find((x) => /FROM ext_flights f/.test(x));
  assert.ok(sql, 'sammendraget ble ikke spurt etter');
  const p = plan(ext, sql);
  assert.ok(p.some((d) => /^SEARCH f USING INDEX ext_flights_site \(owner=\? AND start_id=\?/.test(d)), p.join('\n'));
  assert.ok(!p.some((d) => /^SCAN f\b/.test(d)), p.join('\n'));
});

test('slettingen av gamle startsteder til pilotene leser turene én gang, ikke én gang per startsted', async (t) => {
  const timer = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => setImmediate(fn); // pausene mellom bolkene
  t.after(() => { globalThis.setTimeout = timer; });
  const db = timedD1();
  const s = await seed(db, { pilots: 10, flights: 2000, tracked: 0.3, maxPerPilot: 500, big: 1 });
  await refreshSums(db, s.owner);
  const del = [...new Set(db.sqls.filter((x) => /^\s*DELETE FROM ext_pilot_sites/.test(x)))];
  assert.ok(del.length, 'slettingen ble ikke kjørt');
  for (const sql of del) {
    const p = plan(db, sql);
    assert.ok(!p.some((d) => /CORRELATED/.test(d)), p.join('\n'));
  }
});

test('slettingen tar bare startstedene uten turer, og beholder resten', async (t) => {
  const timer = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => setImmediate(fn);
  t.after(() => { globalThis.setTimeout = timer; });
  const db = timedD1();
  const s = await seed(db, { pilots: 5, flights: 400, tracked: 0.3, maxPerPilot: 200, big: 1 });
  await refreshSums(db, s.owner);
  const count = () => db.raw.prepare('SELECT COUNT(*) AS n FROM ext_pilot_sites WHERE owner = ?').get(s.owner).n;
  const before = count();
  assert.ok(before > 0);
  // Et startsted som piloten ikke har turer fra, skal bort ved neste utregning
  const p = db.raw.prepare('SELECT id FROM ext_pilots WHERE owner = ? LIMIT 1').get(s.owner).id;
  db.raw.prepare(`INSERT INTO ext_pilot_sites (owner, pilot_id, start_id, country_id, name, n, starts, sec, last) VALUES (?, ?, '999999', '160', 'Borte', 1, 1, 60, '2020-01-01')`).run(s.owner, p);
  db.raw.prepare('UPDATE ext_pilots SET stale = 1 WHERE owner = ?').run(s.owner);
  await refreshSums(db, s.owner);
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM ext_pilot_sites WHERE start_id = '999999'").get().n, 0);
  assert.equal(count(), before);
});
