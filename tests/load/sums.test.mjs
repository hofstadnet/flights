// Lasttest for omregningene i klubbdatabasen (src/ext.js): summene, kvaliteten og vingene regnes ut for like mye
// oppdiktet data som i drift, og hver bolk må holde seg under en grense. 29.12.2026 gjorde en ny utregning av rekordene
// per vinge hver bolk så tung at klubbdatabasen stoppet alle oppslag («overloaded») i timevis. Tallene under er fra drift
// samme dag: 5 885 piloter, 759 523 turer, 149 266 analyserte spor, den største piloten har 3 343 turer og 82 har over
// 1 000. Bare oppdiktede navn, steder og vinger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { G_VERSION, R_VERSION, refreshAllSums, refreshSums } from '../../src/ext.js';
import { SCALE, seed, timedD1 } from '../support/load-db.mjs';

// Høyeste tid for én bolk (høyst 25 piloter og 3 000 turer), som andel av én hel opptelling av alle turene på samme
// maskin, så grensen er like streng på en rask PC som i CI. Utregningen av vingene som stoppet klubbdatabasen 29.12.2026,
// lå på 0,33, og den rettede på 0,10. Glidefarten per vinge lå på over 30 før planen ble rettet (tests/unit/plans.test.mjs).
const BATCH_SHARE = Number(process.env.LOAD_BATCH_SHARE || 0.2);

test('omregningene av summene og vingene holder hver bolk under grensen ved like mye data som i drift', { timeout: 15 * 60e3 }, async (t) => {
  const db = timedD1();
  const s = await seed(db);
  assert.equal(s.flights, SCALE.flights);
  // Maskinens fart: én hel opptelling av alle turene
  const t0 = performance.now();
  db.raw.prepare('SELECT COUNT(*), SUM(km), SUM(sec), COUNT(DISTINCT takeoff) FROM ext_flights').get();
  const scan = performance.now() - t0;
  // Pausene mellom bolkene (src/brake.js pace) hoppes over: testen måler bolkene, ikke tempoet, som har egne enhetstester
  const timer = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => setImmediate(fn);
  t.after(() => { globalThis.setTimeout = timer; });
  // 1) Summene for alle pilotene, i bolkene refreshSums lager selv (som etter en import, eller når en ny versjon av
  //    summene regner alle ut på nytt)
  db.log.length = 0;
  await refreshSums(db, s.owner);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM ext_pilots WHERE sums IS NULL').get().n, 0);
  // 2) Omregningen fra cron når vingene får en ny versjon (fillGliders, med pausene mellom bolkene), for de 120 største
  //    pilotene og hver femtiende av resten
  const some = 'CAST(substr(id, 4) AS INTEGER) <= 120 OR CAST(substr(id, 4) AS INTEGER) % 50 = 0';
  // Som i drift: de andre har vingene fra før
  db.raw.exec(`UPDATE ext_pilots SET sums = json_set(sums, '$.gv', ${G_VERSION})`);
  db.raw.exec(`UPDATE ext_pilots SET sums = json_set(sums, '$.gv', 0) WHERE ${some}`);
  await refreshAllSums(db, { budget: Infinity });
  assert.equal(db.raw.prepare(`SELECT COUNT(*) AS n FROM ext_pilots WHERE (${some}) AND json_extract(sums, '$.gv') = 0`).get().n, 0);
  // 3) Landene per vingetekst for piloter som har vingetallene fra før landene var med (fillGliderCountries)
  db.raw.exec(`UPDATE ext_pilots SET sums = json_set(sums, '$.gc', json('{}')) WHERE NOT (${some})`);
  db.raw.exec(`UPDATE ext_pilots SET sums = json_remove(sums, '$.gc') WHERE ${some}`);
  await refreshAllSums(db, { budget: Infinity });
  assert.equal(db.raw.prepare(`SELECT COUNT(*) AS n FROM ext_pilots WHERE (${some}) AND json_type(sums, '$.gc') IS NULL`).get().n, 0);
  // 3b) Startstedene per vingetekst (fillGliderSites), på samme måte
  db.raw.exec(`UPDATE ext_pilots SET sums = json_set(sums, '$.gs', json('{}')) WHERE NOT (${some})`);
  db.raw.exec(`UPDATE ext_pilots SET sums = json_remove(sums, '$.gs') WHERE ${some}`);
  await refreshAllSums(db, { budget: Infinity });
  assert.equal(db.raw.prepare(`SELECT COUNT(*) AS n FROM ext_pilots WHERE (${some}) AND json_type(sums, '$.gs') IS NULL`).get().n, 0);
  // 4) Rekordene per pilot (fillRecords) ble regnet ut i de samme kjøringene, høyst 1 000 piloter per kjøring
  assert.ok(db.raw.prepare(`SELECT COUNT(*) AS n FROM ext_pilots WHERE json_extract(sums, '$.rv') = ${R_VERSION}`).get().n >= 1000, 'rekordene ble ikke regnet ut');
  // Bolkene: en batch eller én skrivende setning
  const batches = db.log.filter((x) => x.kind === 'batch' || x.kind === 'run');
  assert.ok(batches.length >= 10, `for få bolker: ${batches.length}`);
  const worst = batches.reduce((a, b) => (b.ms > a.ms ? b : a));
  const slow = db.log.filter((x) => x.kind !== 'batch').sort((a, b) => b.ms - a.ms).slice(0, 3).map((x) => `${Math.round(x.ms)} ms: ${x.sql}`);
  console.log(`hel opptelling ${Math.round(scan)} ms. Bolker: ${batches.length}, tregeste ${Math.round(worst.ms)} ms (${(worst.ms / scan).toFixed(2)}),`
    + ` snitt ${Math.round(batches.reduce((a, b) => a + b.ms, 0) / batches.length)} ms. Tregeste enkeltsetninger:\n  ${slow.join('\n  ')}`);
  assert.ok(worst.ms <= BATCH_SHARE * scan, `tregeste bolk tok ${(worst.ms / scan).toFixed(2)} av en hel opptelling, grensen er ${BATCH_SHARE}.`
    + ' Gjør utregningen lettere eller bolkene mindre.');
});
