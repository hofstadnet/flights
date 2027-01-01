// Planene for omregningene i klubbdatabasen (src/ext.js). En setning som skal regne ut én pilot, må slå opp turene og
// analysene til piloten, ikke lese alle til eieren: i drift er det 760 000 turer og 150 000 analyser. 29.12.2026 leste
// glidefarten per vinge alle analysene for hver pilot («SEARCH t7 USING PRIMARY KEY (owner=?)»), og én bolk tok over
// 40 s i lasttesten (tests/load/). Planen avhenger ikke av maskinen, så denne testen er rask og går i hver kjøring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refreshAllSums, refreshSums } from '../../src/ext.js';
import { seed, timedD1 } from '../support/load-db.mjs';

// Oppslag på bare eieren i en stor tabell. Pilotene og klubbene er små.
const WHOLE_OWNER = /^SEARCH \w+ USING (PRIMARY KEY|(COVERING )?INDEX (?!sqlite_autoindex_ext_(pilots|clubs)_)\w+) \(owner=\?\)$/;
// En gruppering som kobles på med LEFT JOIN inne i en delspørring per pilot, regnes ut på nytt for hver rad den kobles mot.
// 31.12.2026 leste vingene til en pilot med 80 vingetekster årene og fartsfordelingen 80 ganger, og én bolk tok 10 s.
const JOINED_GROUP = /^SCAN (?!ext_)\w+ LEFT-JOIN$/;

test('omregningene av summer, måneder, kvalitet og vinger slår opp hver pilot, aldri alle turene til eieren', async (t) => {
  const timer = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => setImmediate(fn); // pausene mellom bolkene
  t.after(() => { globalThis.setTimeout = timer; });
  const db = timedD1();
  const s = await seed(db, { pilots: 30, flights: 6000, tracked: 0.3, maxPerPilot: 1500, big: 3 });
  await refreshSums(db, s.owner);
  db.raw.exec(`UPDATE ext_pilots SET sums = json_set(json_remove(sums, '$.q', '$.qt'), '$.gv', 0), months = NULL`);
  await refreshAllSums(db, { budget: Infinity });
  const bad = [];
  for (const sql of new Set(db.sqls.filter((x) => /^\s*(SELECT|UPDATE|INSERT|DELETE|WITH)\b/i.test(x)))) {
    for (const r of db.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all()) { // parametrene er NULL: planen er den samme
      if (WHOLE_OWNER.test(r.detail) || JOINED_GROUP.test(r.detail)) bad.push(`${r.detail}: ${sql.replace(/\s+/g, ' ').slice(0, 100)}`);
    }
  }
  // Landene per vingetekst for piloter med vingetall fra før landene var med
  db.raw.exec(`UPDATE ext_pilots SET sums = json_remove(sums, '$.gc', '$.gs')`);
  db.sqls.length = 0;
  await refreshAllSums(db, { budget: Infinity });
  assert.ok(db.sqls.some((x) => /json_set\(sums, '\$\.gc'/.test(x)), 'landene ble ikke talt opp');
  assert.ok(db.sqls.some((x) => /json_set\(sums, '\$\.gs'/.test(x)), 'startstedene ble ikke talt opp');
  for (const sql of new Set(db.sqls.filter((x) => /^\s*(SELECT|UPDATE)\b/i.test(x)))) {
    for (const r of db.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all()) if (WHOLE_OWNER.test(r.detail) || JOINED_GROUP.test(r.detail)) bad.push(`${r.detail}: ${sql.replace(/\s+/g, ' ').slice(0, 100)}`);
  }
  assert.ok(db.sqls.some((x) => x.includes("'$.gv'")), 'vingene ble ikke regnet ut');
  assert.deepEqual(bad, []);
});

test('timesjobben starter ingen ny bolk av omregningene som kan vente når tiden er brukt, og resten tas neste gang', async (t) => {
  const timer = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => setImmediate(fn);
  t.after(() => { globalThis.setTimeout = timer; });
  const db = timedD1();
  const s = await seed(db, { pilots: 10, flights: 2000, tracked: 0.3, maxPerPilot: 500, big: 2 });
  await refreshSums(db, s.owner);
  const old = () => db.raw.prepare(`SELECT COUNT(*) AS n FROM ext_pilots WHERE json_extract(sums, '$.gv') = 0`).get().n;
  assert.equal(old(), 10);
  await refreshAllSums(db, { budget: 0 });
  assert.equal(old(), 10);
  await refreshAllSums(db);
  assert.equal(old(), 0);
});
