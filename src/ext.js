// Eksterne piloter: andre piloters offentlige turer fra kilden, hentet av serveren (src/extsync.js).
// Alt er knyttet til brukeren som hentet det (owner) og vises bare for den brukeren. Aldri i det åpne API-et.
// Struktur: pilot (fl-<user_id>, navn) → turer (fl-<trip_id>) → spor (R2 x/<owner>/<trip_id>).
// Kommentarene fra turene lagres ikke. linked_user er satt av til den dagen piloten lager konto og tar over turene.
// Klubben til en pilot er klubben hos kilden (fl_club → ext_clubs), knyttet til klubben i klubbregisteret ut fra navnet.
import { noteOverload, pace, recentOverload } from './brake.js';
import { viewSeen } from './extview.js';
import { clubStats } from './clubstats.js';
import { addColumn, int } from './db.js';
import { note } from './audit.js';
import { putText, getText, objText } from './r2text.js';
import { extStatsSchema, RECORDS } from './extstats.js';
import { regMatch, regShort, shortFor } from './club.js';
import { suggest, siteStmt } from './flsites.js';
import { forgetRaw } from './extsync.js';
import { photoSchema, notePhotos, forgetPhotos, photoRoutes, savedPhotos } from './extphotos.js';
import { QUALITY_SQL, QUALITY_COUNTS, TRACK_COUNTS, SEC_SQL, ALT_SQL, FAST_SQL, TRACK_OK, flagsOf, sumQuality } from './quality.js';
import { fill, loadSources, pick as cfgAt } from './sources.js';
import { matchGlider, modelById, modelName, CLASSES, airSpeedSummary } from './wings.js';

// Avvik på turen selv: tomt spor, dato hentet fra sporet eller ukjent klasse
// Kolonnene i ext_flights som regnes ut fra data (extSchema). Navn, type og uttrykk.
export const FLIGHT_COLUMNS = [
  ['start_id TEXT', "CAST(json_extract(data, '$.startId') AS TEXT)"],
  ['country_id TEXT', "CAST(json_extract(data, '$.countryId') AS TEXT)"],
  ['takeoff TEXT', "json_extract(data, '$.takeoff')"],
  ['cls TEXT', "json_extract(data, '$.cls')"],
  ['sec INTEGER', "CAST(json_extract(data, '$.durationSec') AS INTEGER)"],
  ['km REAL', "json_extract(data, '$.distanceKm')"],
  ['starts INTEGER', "CAST(json_extract(data, '$.starts') AS INTEGER)"],
];
const ODD = `(track_saved = -1 OR json_extract(data, '$.dateFrom') = 'spor' OR json_extract(data, '$.cls') = 'ANNET')`;

export async function extSchema(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ext_pilots (id TEXT NOT NULL, owner TEXT NOT NULL, source TEXT NOT NULL, ext_id TEXT NOT NULL,
      name TEXT, club TEXT, hidden INTEGER DEFAULT 0, linked_user TEXT, first_seen INTEGER, updated_at INTEGER, PRIMARY KEY (owner, id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ext_flights (id TEXT NOT NULL, owner TEXT NOT NULL, pilot_id TEXT NOT NULL, date TEXT, time TEXT,
      data TEXT NOT NULL, has_track INTEGER DEFAULT 0, track_saved INTEGER DEFAULT 0, updated_at INTEGER, PRIMARY KEY (owner, id))`),
    // Slettede piloter: bare ID-en, slik at neste henting hopper over dem
    db.prepare('CREATE TABLE IF NOT EXISTS ext_blocked (owner TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (owner, id))'),
    // Med datoen i indeksen leses bare turene i det valgte året. Erstatter ext_flights_pilot (owner, pilot_id).
    db.prepare('CREATE INDEX IF NOT EXISTS ext_flights_pilot_date ON ext_flights (owner, pilot_id, date)'),
    db.prepare('DROP INDEX IF EXISTS ext_flights_pilot'),
    db.prepare('CREATE INDEX IF NOT EXISTS ext_flights_date ON ext_flights (owner, date)'),
    // Turer med lagret spor (kalenderen), og turer der sporet mangler (bokmerket)
    db.prepare('CREATE INDEX IF NOT EXISTS ext_flights_saved ON ext_flights (owner, date, pilot_id) WHERE track_saved = 1'),
    db.prepare('CREATE INDEX IF NOT EXISTS ext_flights_missing ON ext_flights (owner, date) WHERE has_track = 1 AND track_saved = 0'),
    // Turene til en pilot, talt opp per startsted. Fylles av refreshSums.
    // Klubbene hos kilden som en pilot hører til. En pilot kan være med i flere klubber (også i flere land). Lagres for
    // kontoen hos kilden (fl-<id>), ikke piloten den er slått sammen med, så sammenslåing og utskilling ikke må flytte
    // noe. seen: sist sett i klubben, oppdateres høyst hver 30. dag så en vanlig kjøring ikke skriver noe.
    db.prepare(`CREATE TABLE IF NOT EXISTS ext_pilot_clubs (owner TEXT NOT NULL, pilot_id TEXT NOT NULL, club_id TEXT NOT NULL, seen INTEGER,
      PRIMARY KEY (owner, pilot_id, club_id)) WITHOUT ROWID`),
    db.prepare('CREATE INDEX IF NOT EXISTS ext_pilot_clubs_club ON ext_pilot_clubs (owner, club_id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS ext_pilot_sites (owner TEXT NOT NULL, pilot_id TEXT NOT NULL, start_id TEXT NOT NULL, country_id TEXT, name TEXT,
      n INTEGER, starts INTEGER, sec INTEGER, last TEXT, PRIMARY KEY (owner, pilot_id, start_id)) WITHOUT ROWID`),
  ]);
  // Tunge indekser hver for seg, så den første ikke går tapt hvis databasen stopper den neste. Nye tunge indekser legges
  // i migreringene (src/migrate.js), som ext_flights_site for turene fra et startsted en dag.
  // De få turene som vises som avvik. Oppslaget må ha nøyaktig samme vilkår (ODD) for å bruke indeksen.
  await db.prepare(`CREATE INDEX IF NOT EXISTS ext_flights_odd ON ext_flights (owner, date) WHERE ${ODD}`).run();
  // Summene per pilot som JSON. NULL: turene er endret, og summene må regnes ut på nytt.
  await addColumn(db, 'ext_pilots', 'sums TEXT');
  // 1: turene eller sporene er endret etter at summene ble regnet ut. De gamle summene beholdes og vises til de er regnet
  // ut på nytt (refreshSums), så et oppslag ikke venter på alle pilotene som får nye spor mens bokmerket henter.
  await addColumn(db, 'ext_pilots', 'stale INTEGER');
  // Turene per startsted, klasse og måned som JSON (src/clubstats.js). Regnes ut sammen med summene. NULL: ikke regnet ut ennå.
  await addColumn(db, 'ext_pilots', 'months TEXT');
  // copy_of: turen er en kopi av en annen tur (markCopies under). Den beholdes, men er ikke med i lister og tall.
  await addColumn(db, 'ext_flights', 'copy_of TEXT');
  await db.prepare('CREATE INDEX IF NOT EXISTS ext_flights_copies ON ext_flights (owner, pilot_id) WHERE copy_of IS NOT NULL').run();
  // Feltene fra kilden som spørringene bruker, som kolonner. De regnes ut fra data når de leses (VIRTUAL), så ingenting
  // skrives om, data er fortsatt originalen, og de kan ikke komme ut av takt med den. Indeksene på dem lages av
  // migreringene i src/migrate.js. Sikkerhetskopien og flyttingen hopper over dem (generated i src/db.js).
  for (const [c, expr] of FLIGHT_COLUMNS) await addColumn(db, 'ext_flights', `${c} GENERATED ALWAYS AS (${expr}) VIRTUAL`);
  // Kvalitetsflaggene (src/quality.js), regnet ut fra kolonnene over
  await addColumn(db, 'ext_flights', `quality INTEGER GENERATED ALWAYS AS (${QUALITY_SQL}) VIRTUAL`);
  // Analysen av klubbsporene, lagret fra nettleseren med versjon (src/extstats.js, beslutning 0014)
  await extStatsSchema(db);
  // Bildene på turene (src/extphotos.js)
  await photoSchema(db);
}

// Samme tur kan være registrert flere ganger hos kilden, for eksempel når en pilot laster opp loggen sin på nytt. To turer
// er samme tur når pilot, dato, klokkeslett, varighet, distanse og startsted er like, og begge har spor (da er tidene målt).
// Like turer uten spor kan være flere korte turer ført for hånd, så de røres ikke. Turen med lagret spor beholdes, ellers
// den eldste. Regnes ut sammen med summene, så merkene følger med når turene endres.
//
// Bare turer der piloten har flere med samme dato og klokkeslett, leses og sammenlignes (d), og de som er merket fra før.
// Å sammenligne alle turene holdt databasen opptatt i flere sekunder.
// Endringene samles først i ett JSON-objekt (j), så selve oppdateringen slår opp turene med ID. Med UPDATE … FROM valgte
// databasen i drift å gå gjennom alle turene og lete etter hver av dem i endringene.
const markCopies = (db, owner, ids) => db.prepare(`WITH d AS (SELECT pilot_id, date, time FROM ext_flights INDEXED BY ext_flights_pilot_date
      WHERE owner = ?1 AND pilot_id IN (SELECT value FROM json_each(?2)) GROUP BY pilot_id, date, time HAVING COUNT(*) > 1
    UNION SELECT pilot_id, date, time FROM ext_flights INDEXED BY ext_flights_copies
      WHERE owner = ?1 AND pilot_id IN (SELECT value FROM json_each(?2)) AND copy_of IS NOT NULL),
  t AS (SELECT f.id, f.pilot_id, f.date, f.time, f.track_saved, f.copy_of, f.sec AS sec, f.km AS km,
      f.start_id AS sid, f.has_track = 1 AND f.time GLOB '[0-9][0-9]:[0-9][0-9]' AND f.date NOT LIKE '%-00%'
        AND f.sec > 0 AND f.start_id IS NOT NULL AS ok
    FROM d CROSS JOIN ext_flights f INDEXED BY ext_flights_pilot_date ON f.owner = ?1 AND f.pilot_id = d.pilot_id AND f.date IS d.date AND f.time IS d.time),
  g AS (SELECT id, copy_of, ok, FIRST_VALUE(id) OVER
      (PARTITION BY pilot_id, date, time, ok, sec, km, sid ORDER BY track_saved = 1 DESC, CAST(substr(id, 4) AS INTEGER)) AS first FROM t),
  c AS (SELECT id, copy_of, CASE WHEN ok AND first != id THEN first END AS first FROM g),
  j AS MATERIALIZED (SELECT json_group_object(id, first) AS j FROM c WHERE copy_of IS NOT first)
  UPDATE ext_flights SET copy_of = json_extract((SELECT j FROM j), '$."' || id || '"')
  WHERE owner = ?1 AND id IN (SELECT key FROM json_each((SELECT j FROM j)))`).bind(owner, ids);
// Samme tur kan også være lastet opp på nytt hos kilden med litt andre tall (distanse regnet ut på nytt, annet klokkeslett
// eller vingenavn). Da er sporet det samme: lik analyse av sporet (ext_track_stats: flytid i sekunder, avgang og landing
// med posisjon og høyde) hos samme pilot samme dag. To ulike flyturer får ikke samme avgang og landing på desimalen og
// samme flytid på sekundet. Kjøres rett etter markCopies i samme batch, som har tatt bort merkene den selv ikke kjenner
// igjen: turen med lagret spor og laveste id beholdes, og en tur som alt er en kopi etter markCopies, velges aldri.
const markTrackCopies = (db, owner, ids) => db.prepare(`WITH t AS (SELECT f.id, f.pilot_id, f.date, f.copy_of, f.track_saved,
      s.data ->> '$.dur' AS dur, s.data ->> '$.to' AS t0, s.data ->> '$.ld' AS t1
    FROM ext_flights f INDEXED BY ext_flights_pilot_date JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
    WHERE f.owner = ?1 AND f.pilot_id IN (SELECT value FROM json_each(?2)) AND f.has_track = 1
      AND (s.data ->> '$.dur') > 0 AND json_array_length(s.data, '$.to') >= 2 AND json_array_length(s.data, '$.ld') >= 2),
  g AS (SELECT id, copy_of, FIRST_VALUE(id) OVER (PARTITION BY pilot_id, date, dur, t0, t1
      ORDER BY copy_of IS NULL DESC, track_saved = 1 DESC, CAST(substr(id, 4) AS INTEGER)) AS first FROM t),
  j AS MATERIALIZED (SELECT json_group_object(id, first) AS j FROM g WHERE first != id AND copy_of IS NULL)
  UPDATE ext_flights SET copy_of = json_extract((SELECT j FROM j), '$."' || id || '"')
  WHERE owner = ?1 AND id IN (SELECT key FROM json_each((SELECT j FROM j)))`).bind(owner, ids);
// Turene som var lagret før merkingen fantes. Kjøres fra cron til alle pilotene er tatt (app_kv «copies»), i små bolker.
// kv: databasen med app_kv (DB), når klubbdataene ligger i en egen database
export async function markAllCopies(db, pause = 500, kv = db) {
  if (await patient(() => kv.prepare(`SELECT value FROM app_kv WHERE key = 'copies'`).first())) return;
  const { results } = await patient(() => db.prepare('SELECT owner, id FROM ext_pilots WHERE merged_into IS NULL ORDER BY owner, id').all());
  for (const owner of new Set(results.map((x) => x.owner))) {
    const all = results.filter((x) => x.owner === owner).map((x) => x.id);
    for (let i = 0; i < all.length; i += SUM_BATCH) {
      const ids = JSON.stringify(all.slice(i, i + SUM_BATCH));
      await patient(() => db.batch([markCopies(db, owner, ids), markTrackCopies(db, owner, ids), db.prepare(`UPDATE ext_pilots SET sums = NULL WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2))
        AND EXISTS (SELECT 1 FROM ext_flights f WHERE f.owner = ?1 AND f.pilot_id = ext_pilots.id AND f.copy_of IS NOT NULL)`).bind(owner, ids)]));
      await wait(pause);
    }
  }
  await kv.prepare(`INSERT INTO app_kv (key, value) VALUES ('copies', '1') ON CONFLICT(key) DO NOTHING`).run();
}

// Å telle opp alle klubbturene er for tregt til å gjøres i hvert oppslag. Summene lagres derfor per pilot (ext_pilots.sums
// og ext_pilot_sites). Endrede turer og spor setter stale = 1 i samme batch (STALE). Neste oppslag regner dem ut så langt
// tiden rekker, og cron tar resten. En sammenslåing setter sums til NULL (staleSums): de regnes alltid ut før svaret.
const STALE = 'UPDATE ext_pilots SET stale = 1 WHERE owner = ?1 AND sums IS NOT NULL AND stale IS NOT 1';
const staleSums = (db, owner, id) => db.prepare('UPDATE ext_pilots SET sums = NULL WHERE owner = ?1 AND id = ?2').bind(owner, id);
// D1 stopper alle oppslag («overloaded») når den får for mye arbeid på ti sekunder. Mange piloter regnes derfor ut i små
// bolker. Pilotene uten summer (som en side venter på) får en pause like lang som bolken tok. Omregningene som kan vente
// (gamle summer, måneder, kvalitet, vinger) venter tre ganger så lenge og stopper helt når databasen har vært overbelastet
// (src/brake.js). Hver bolk er lagret for seg, så et avbrudd fortsetter der det slapp. Lasttesten i tests/load/ måler
// bolkene mot like mye oppdiktet data som i drift.
// Bolkene måles i turer, ikke bare i piloter: 25 piloter kan ha 100 turer eller 50 000. De største var de som ble
// regnet ut oftest, og stoppet databasen for alle andre.
const SUM_BATCH = 25, SUM_FLIGHTS = 3000;
/** Deler pilotene (ids) i bolker på høyst 25 piloter og 3000 turer. stale: hopp over dem som er regnet ut i mellomtiden. */
export async function* sumBatches(db, owner, ids, { stale = false } = {}) {
  for (let i = 0; i < ids.length; i += SUM_BATCH) {
    const { results } = await patient(() => db.prepare(`SELECT p.id, (SELECT COUNT(*) FROM ext_flights f INDEXED BY ext_flights_pilot_date
        WHERE f.owner = p.owner AND f.pilot_id = p.id) AS n
      FROM ext_pilots p WHERE p.owner = ?1 AND p.id IN (SELECT value FROM json_each(?2))${stale ? ' AND (p.sums IS NULL OR p.stale = 1)' : ''}`).bind(owner, JSON.stringify(ids.slice(i, i + SUM_BATCH))).all());
    let batch = [], n = 0;
    for (const x of results) {
      if (batch.length && n + x.n > SUM_FLIGHTS) { yield JSON.stringify(batch); batch = []; n = 0; }
      batch.push(x.id); n += x.n;
    }
    if (batch.length) yield JSON.stringify(batch);
  }
}
const MONTHS = `(WITH tur AS MATERIALIZED (SELECT COALESCE(start_id, 'n:' || COALESCE(takeoff, '')) AS sid,
    takeoff AS name, country_id AS cid, cls AS cls, substr(date, 1, 7) AS ym,
    COALESCE(starts, 1) AS starts, COALESCE(${SEC_SQL}, 0) AS sec, COALESCE(km, 0) AS km
    FROM ext_flights f WHERE f.owner = ext_pilots.owner AND f.pilot_id = ext_pilots.id AND f.copy_of IS NULL)
  SELECT json_object('s', json((SELECT json_group_object(sid, json_array(name, cid)) FROM (SELECT sid, MAX(name) AS name, MAX(cid) AS cid FROM tur GROUP BY sid))),
    'm', json((SELECT json_group_array(json_array(sid, cls, ym, starts, sec, km)) FROM (SELECT sid, cls, ym, SUM(starts) AS starts, SUM(sec) AS sec, MAX(km) AS km FROM tur GROUP BY sid, cls, ym)))))`;
export const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
export const overloaded = (e) => /overloaded|too many requests queued|exceeded timeout|storage operation exceeded/i.test(String(e && e.message));
export async function patient(fn, pause = 3000) {
  for (let i = 0; ; i++) {
    // Bremsen i minnet (src/brake.js): omregningene i samme kjøring stopper før neste bolk
    try { return await fn(); } catch (e) { if (!overloaded(e)) throw e; noteOverload(null); if (i >= 3) throw e; await wait(pause * (i + 1)); }
  }
}
// Når en utregning sist gjorde noe, per eier. Samtidige oppslag venter så lenge den er i gang, og tar over hvis den er
// avbrutt. Bare tidspunktet deles: et løfte fra en annen forespørsel kan aldri ventes på i Workers.
// Pilotene uten summer (sums NULL) regnes alltid ut før svaret, først. Pilotene med gamle summer (stale = 1) regnes ut
// bare så lenge det er tid igjen (budget, ms): resten tar cron, som ikke har noen grense, og de gamle summene vises så lenge.
// Bare når noen mangler summer, venter oppslaget på en utregning som er i gang. id: bare den ene piloten.
const working = new Map();
// cron: fra de faste jobbene. Pilotene med gamle summer regnes da ut i rolig tempo, og ikke mens bremsen er på.
export async function refreshSums(db, owner, { id = null, budget = Infinity, cron = false } = {}) {
  const start = Date.now();
  const { results } = await patient(() => db.prepare(`SELECT id, sums IS NULL AS none FROM ext_pilots WHERE owner = ?1 AND (?2 IS NULL OR id = ?2)
    AND (sums IS NULL OR stale = 1) ORDER BY none DESC`).bind(owner, id).all());
  if (!results.length) return;
  if (id) return doRefresh(db, owner, results);
  const none = results.filter((x) => x.none);
  if (none.length) {
    while (Date.now() - (working.get(owner) || 0) < 5000) await wait(300);
    try { await doRefresh(db, owner, none); } finally { working.delete(owner); }
  }
  const old = results.filter((x) => !x.none);
  // En side regner ikke ut gamle summer mens databasen nylig var overbelastet (src/brake.js): da leser den bare, og cron
  // tar dem når bremsen slipper
  if (old.length && Date.now() - start < budget && (cron || !recentOverload())) await doRefresh(db, owner, old, start + budget, cron);
}
// calm: pilotene med gamle summer fra cron, som kan vente. De regnes ut i rolig tempo (pace) og ikke mens bremsen er på.
async function doRefresh(db, owner, results, until = Infinity, calm = false) {
  let rest = 0;
  // stale: to sider som åpnes samtidig, regner ellers ut de samme pilotene hver for seg
  for await (const ids of sumBatches(db, owner, results.map((x) => x.id), { stale: true })) {
    if (Date.now() + rest >= until || (calm && calmStop())) break;
    if (rest) await wait(rest);
    const t = Date.now();
    working.set(owner, t);
    await patient(() => db.batch([
      markCopies(db, owner, ids),
      markTrackCopies(db, owner, ids),
      // Bare radene som er endret, skrives (sitesOf). Før ble alle startstedene til pilotene slettet og lagt inn på nytt
      // hver gang, også når bare analysen av ett spor var ny, og det ble rundt en million skrevne rader i døgnet.
      ...sitesOf(db, owner, ids),
      // Vingene (sums.g) regnes ikke ut her, men av fillGliders i timesjobben, i rolig tempo: de gamle står til da (gv 0)
      db.prepare(`UPDATE ext_pilots SET sums = json_set((SELECT json_object('n', COUNT(*), 'tracks', SUM(f.has_track), 'saved', SUM(f.track_saved = 1),
          'first', MIN(CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END), 'last', MAX(f.date), 'sec', SUM(${SEC_SQL}),
          'starts', SUM(f.starts), 'km', SUM(f.km),
          'max_sec', MAX(${SEC_SQL}), 'max_km', MAX(f.km),
          'sites', COUNT(DISTINCT f.takeoff), 'days', COUNT(DISTINCT CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END))
        FROM ext_flights f WHERE f.owner = ext_pilots.owner AND f.pilot_id = ext_pilots.id AND f.copy_of IS NULL),
          '$.g', json(COALESCE(json_extract(ext_pilots.sums, '$.g'), '{}')), '$.gv', 0,
          '$.r', json(COALESCE(json_extract(ext_pilots.sums, '$.r'), '{}')), '$.rv', 0), months = ${MONTHS}, stale = NULL
        WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2))`).bind(owner, ids),
      qualityOf(db, owner, ids),
    ]));
    rest = calm ? pace(Date.now() - t) : Math.min(2000, Date.now() - t);
  }
}
// Turene til pilotene (ids) talt opp per startsted, i ext_pilot_sites. Startsteder piloten ikke lenger har turer fra, slettes,
// og bare rader der et tall eller navnet er endret, skrives. Gir to setninger til en batch.
const sitesOf = (db, owner, ids) => [
  // Startstedene som fortsatt har turer, finnes med én gjennomgang av turene til pilotene. Med NOT EXISTS per rad ble alle
  // turene til piloten lest én gang for hvert startsted: 85 000 rader per bolk, og den tyngste setningen i klubbdatabasen
  // 31.12.2026 (35 min databasetid i døgnet)
  db.prepare(`DELETE FROM ext_pilot_sites WHERE owner = ?1 AND pilot_id IN (SELECT value FROM json_each(?2))
    AND (pilot_id, start_id) NOT IN (SELECT f.pilot_id, f.start_id FROM ext_flights f INDEXED BY ext_flights_pilot_date
      WHERE f.owner = ?1 AND f.pilot_id IN (SELECT value FROM json_each(?2)) AND f.copy_of IS NULL AND f.start_id IS NOT NULL)`).bind(owner, ids),
  db.prepare(`INSERT INTO ext_pilot_sites (owner, pilot_id, start_id, country_id, name, n, starts, sec, last)
    SELECT owner, pilot_id, start_id AS sid, MAX(country_id),
      MAX(takeoff), COUNT(*), SUM(COALESCE(starts, 1)),
      SUM(COALESCE(${SEC_SQL}, 0)), MAX(CASE WHEN date NOT LIKE '%-00%' THEN date END)
    FROM ext_flights f WHERE owner = ?1 AND pilot_id IN (SELECT value FROM json_each(?2)) AND copy_of IS NULL AND start_id IS NOT NULL
    GROUP BY owner, pilot_id, sid
    ON CONFLICT (owner, pilot_id, start_id) DO UPDATE SET country_id = excluded.country_id, name = excluded.name, n = excluded.n,
      starts = excluded.starts, sec = excluded.sec, last = excluded.last
    WHERE country_id IS NOT excluded.country_id OR name IS NOT excluded.name OR n IS NOT excluded.n
      OR starts IS NOT excluded.starts OR sec IS NOT excluded.sec OR last IS NOT excluded.last`).bind(owner, ids),
];
// Antallet turer med hvert kvalitetsflagg (src/quality.js) i summene: sums.q, sums.qt for flaggene som sammenligner med
// analysen av sporet, og sums.qn for alle turene, også kopiene
const qualityOf = (db, owner, ids) => db.prepare(`UPDATE ext_pilots SET sums = json_set(sums, '$.q', json((SELECT ${QUALITY_COUNTS} FROM ext_flights f
    WHERE f.owner = ext_pilots.owner AND f.pilot_id = ext_pilots.id)), '$.qn', (SELECT COUNT(*) FROM ext_flights f WHERE f.owner = ext_pilots.owner AND f.pilot_id = ext_pilots.id),
    '$.qt', json((SELECT ${TRACK_COUNTS} FROM ext_flights f LEFT JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
      WHERE f.owner = ext_pilots.owner AND f.pilot_id = ext_pilots.id)))
  WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2)) AND sums IS NOT NULL`).bind(owner, ids);
// Koblingen fra vingetekst til modell, husket i Workeren mellom oppslagene: å koble de over 20 000 tekstene tar et par
// sekunder hver gang. Tømmes når rettingene endres (og ellers når Workeren startes på nytt), og høyst 50 000 tekster.
let wingMemo = { key: null, map: new Map() };
export function wingMatches(fix) {
  const key = JSON.stringify(fix);
  if (wingMemo.key !== key || wingMemo.map.size > 50000) wingMemo = { key, map: new Map() };
  return wingMemo.map;
}
/** Rettede koblinger fra vingetekst til modell i vingeregisteret (app_kv «wings:fix» i hoveddatabasen). */
export async function wingFixes(main) {
  const r = await main.prepare("SELECT value FROM app_kv WHERE key = 'wings:fix'").first().catch(() => null);
  try { return r ? JSON.parse(r.value) : {}; } catch { return {}; }
}
// Turene per vingetekst i summene (sums.g): tekst (små bokstaver, trimmet) → [turer, sekunder, lengste km, siste dato,
// første dato, sum km, lengste flytid i sekunder, id til den lengste turen (km), { år: [turer, sekunder] }, id til
// første og siste tur, høyeste punkt (moh.) og turen, beste snittfart over XC-distansen (km/t) og turen, turer med brukbart
// spor, fart gjennom lufta per glid som { km/t i hele partall: sekunder }, turer med glid, glid]. Det etter turene med
// brukbart spor er fra analysen av sporene (src/quality.js: ALT_SQL, FAST_SQL, ga i public/js/extstats.js), så det bare
// finnes for turer med spor.
// sums.gv = G_VERSION når alle feltene er med; eldre summer fylles i bolker fra cron (fillGliders). Teksten er originalen fra kilden. Koblingen til
// en modell i vingeregisteret gjøres når den leses (src/wings.js), så turene skrives aldri om, og en bedre kobling gjelder
// med en gang.
export const G_VERSION = 6;
// Så mange piloter uten vinger i summene (nye piloter) regnes ut når vingesiden åpnes. Piloter med eldre vinger (gv under
// G_VERSION, også etter nye spor) viser de gamle tallene til timesjobben har regnet dem ut: opptellingen er tung, og 20
// slike på siden tok 52 s 30.12.2026 mens 428 piloter ventet.
const WINGS_ON_PAGE = 20;
// Flytiden på turen f med analysen t (LEFT JOIN): som SEC_SQL i src/quality.js, men uten en egen delspørring per tur
const SEC_T = (f, t) => `COALESCE(NULLIF(${f}.sec, 0), CASE WHEN CAST(json_extract(${t}.data, '$.dur') AS INTEGER) BETWEEN 1 AND 172800 THEN CAST(json_extract(${t}.data, '$.dur') AS INTEGER) END, ${f}.sec)`;
const GL = (f) => `lower(trim(json_extract(${f}.data, '$.glider')))`;
// Turene til piloten (ext_pilots i UPDATE) med analysen av sporet, uten kopier
const PILOT_FLIGHTS = (f, t) => `ext_flights ${f} LEFT JOIN ext_track_stats ${t} ON ${t}.owner = ${f}.owner AND ${t}.id = ${f}.id
        WHERE ${f}.owner = ext_pilots.owner AND ${f}.pilot_id = ext_pilots.id AND ${f}.copy_of IS NULL`;
// Summene per vingetekst for hver pilot, med én gjennomgang av turene: turen til hver rekord (lengste, første, siste,
// høyest, raskest) finnes med MAX/MIN over tekst der verdien står først med fast bredde og tur-id-en sist, i stedet for
// en egen delspørring per vingetekst (det ble for tungt for databasen i drift 29.12.2026).
// Turene per land for hver vingetekst til piloten (ext_pilots i UPDATE), som { tekst: { land-id hos kilden: turer } } i sums.gc.
// Én gjennomgang av turene i indeksen, uten analysen av sporene.
const GLIDER_COUNTRIES = `json(COALESCE((SELECT json_group_object(cg, json(cj)) FROM (SELECT cg, json_group_object(cid, cn) AS cj
      FROM (SELECT ${GL('f4')} AS cg, f4.country_id AS cid, COUNT(*) AS cn FROM ext_flights f4 INDEXED BY ext_flights_pilot_date
        WHERE f4.owner = ext_pilots.owner AND f4.pilot_id = ext_pilots.id AND f4.copy_of IS NULL AND f4.country_id IS NOT NULL GROUP BY cg, cid HAVING cg <> '')
      GROUP BY cg)), '{}'))`;
// Turene per startsted for hver vingetekst til piloten, som { tekst: { startsted-id hos kilden: turer } } i sums.gs. Samme
// gjennomgang som landene. Fylket, landsdelen og landet til startstedet slås opp i flystedsdatabasen når vingesidene leses
// (fl_sites), så et startsted som får stedsnivåene senere, telles med uten ny opptelling (beslutning 0052).
const GLIDER_SITES = `json(COALESCE((SELECT json_group_object(sg, json(sj)) FROM (SELECT sg, json_group_object(sid, sn) AS sj
      FROM (SELECT ${GL('f5')} AS sg, f5.start_id AS sid, COUNT(*) AS sn FROM ext_flights f5 INDEXED BY ext_flights_pilot_date
        WHERE f5.owner = ext_pilots.owner AND f5.pilot_id = ext_pilots.id AND f5.copy_of IS NULL AND f5.start_id IS NOT NULL GROUP BY sg, sid HAVING sg <> '')
      GROUP BY sg)), '{}'))`;
// Kolonnene per vingetekst fra den første grupperingen. Årene (yj) og fartsfordelingen (hj) telles i hver sin gruppering og
// samles med UNION ALL og GROUP BY på teksten. En LEFT JOIN mot dem regnet dem ut på nytt for hver vingetekst: en pilot med
// 80 vingetekster leste hundretusener av rader, og én bolk tok 10 s alene og overbelastet databasen 31.12.2026.
const G_COLS = ['n', 'sec', 'km', 'last', 'first', 'kmsum', 'maxsec', 'longk', 'firstk', 'lastk', 'alt', 'altk', 'fast', 'fastk', 'ntr', 'nfa', 'nga'];
const G_NULLS = G_COLS.map((c) => `NULL AS ${c}`).join(', ');
const gliderOf = (db, owner, ids) => db.prepare(`UPDATE ext_pilots SET sums = json_set(sums, '$.gv', ${G_VERSION}, '$.gc', ${GLIDER_COUNTRIES}, '$.gs', ${GLIDER_SITES}, '$.g', json(COALESCE((SELECT json_group_object(g, json_array(n, sec, km, last, first, kmsum, maxsec,
      substr(longk, 11), json(COALESCE(yj, '{}')), substr(firstk, 16), substr(lastk, 16), alt, substr(altk, 6), fast, substr(fastk, 7), ntr,
      CASE WHEN nga > 0 THEN json(hj) END, nfa, nga))
    FROM (SELECT g, ${G_COLS.map((c) => `MAX(${c}) AS ${c}`).join(', ')}, MAX(yj) AS yj, MAX(hj) AS hj FROM (
    SELECT ${GL('f')} AS g, COUNT(*) AS n, SUM(COALESCE(${SEC_T('f', 't')}, 0)) AS sec, MAX(f.km) AS km,
      MAX(CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END) AS last, MIN(CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END) AS first,
      ROUND(SUM(COALESCE(f.km, 0)), 1) AS kmsum, MAX(${SEC_T('f', 't')}) AS maxsec,
      MAX(CASE WHEN f.km > 0 THEN printf('%010.3f', f.km) || f.id END) AS longk,
      MIN(CASE WHEN f.date NOT LIKE '%-00%' THEN printf('%-10s%-5s', f.date, COALESCE(f.time, '')) || f.id END) AS firstk,
      MAX(CASE WHEN f.date NOT LIKE '%-00%' THEN printf('%-10s%-5s', f.date, COALESCE(f.time, '')) || f.id END) AS lastk,
      MAX(${ALT_SQL('t')}) AS alt, MAX(CASE WHEN ${ALT_SQL('t')} IS NOT NULL THEN printf('%05d', ${ALT_SQL('t')}) || f.id END) AS altk,
      MAX(${FAST_SQL('t')}) AS fast, MAX(CASE WHEN ${FAST_SQL('t')} IS NOT NULL THEN printf('%06.1f', ${FAST_SQL('t')}) || f.id END) AS fastk,
      SUM(CASE WHEN ${TRACK_OK('t')} THEN 1 ELSE 0 END) AS ntr,
      SUM(CASE WHEN ${TRACK_OK('t')} AND json_array_length(t.data, '$.ga') > 0 THEN 1 ELSE 0 END) AS nfa,
      COALESCE(SUM(CASE WHEN ${TRACK_OK('t')} THEN json_array_length(t.data, '$.ga') END), 0) AS nga, NULL AS yj, NULL AS hj
      FROM ${PILOT_FLIGHTS('f', 't')} GROUP BY g HAVING g <> ''
    UNION ALL SELECT yg, ${G_NULLS}, json_group_object(y, json_array(yn, ysec)), NULL FROM (SELECT ${GL('f3')} AS yg, substr(f3.date, 1, 4) AS y, COUNT(*) AS yn,
      SUM(COALESCE(${SEC_T('f3', 't3')}, 0)) AS ysec FROM ${PILOT_FLIGHTS('f3', 't3')} AND f3.date NOT LIKE '0000%' GROUP BY yg, y) GROUP BY yg
    UNION ALL SELECT hg, ${G_NULLS}, NULL, json_group_object(b, bsec) FROM (SELECT ${GL('f7')} AS hg, CAST(ROUND(json_extract(j.value, '$[0]') / 2.0) * 2 AS INTEGER) AS b,
      CAST(SUM(json_extract(j.value, '$[1]')) AS INTEGER) AS bsec FROM ext_flights f7 INDEXED BY ext_flights_pilot_date CROSS JOIN ext_track_stats t7 ON t7.owner = f7.owner AND t7.id = f7.id, json_each(t7.data, '$.ga') j
      WHERE f7.owner = ext_pilots.owner AND f7.pilot_id = ext_pilots.id AND f7.copy_of IS NULL AND ${TRACK_OK('t7')} GROUP BY hg, b) GROUP BY hg
    ) GROUP BY g HAVING MAX(n) IS NOT NULL ORDER BY MAX(n) DESC LIMIT 200)), '{}')))
  WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2)) AND sums IS NOT NULL`).bind(owner, ids);
// Piloter som har summer fra før vingene var med: telles i bolker fra cron, høyst `max` piloter per kjøring
// Som de andre omregningene fra cron venter den tre ganger så lenge som spørringen tok (pace i src/brake.js), og stopper
// når databasen er overbelastet.
// only: bare pilotene til én eier (fra vingesiden, høyst noen få om gangen).
// only: bare én eier, fra vingesiden, og da bare piloter som ikke har vinger i summene i det hele tatt
export async function fillGliders(db, max = 400, only = null) {
  // Nye piloter har tomme vinger ('{}') til de er talt opp første gang
  const old = ` OR (COALESCE(json_extract(sums, '$.gv'), 1) < ${G_VERSION}${only ? ` AND json_extract(sums, '$.g') = '{}'` : ''})`;
  const { results } = await patient(() => db.prepare(`SELECT owner, id FROM ext_pilots WHERE sums IS NOT NULL
    AND (json_type(sums, '$.g') IS NULL${old}) AND merged_into IS NULL AND (?2 IS NULL OR owner = ?2) LIMIT ?1`).bind(max, only).all());
  for (const owner of new Set(results.map((x) => x.owner))) {
    const all = results.filter((x) => x.owner === owner).map((x) => x.id);
    for await (const ids of sumBatches(db, owner, all)) {
      if (!only && calmStop()) return results.length;
      const t = Date.now();
      await patient(() => gliderOf(db, owner, ids).run());
      if (!only) await wait(pace(Date.now() - t));
    }
  }
  return results.length;
}
// Rekordene til hver pilot per klasse (sums.r): { klasse: { kategori: «verdi|dato|tur-id» } } med den beste turen i hver
// kategori fra RECORDS i src/extstats.js (flytid, fri distanse, trekanter, firkant, høyde), for rekordsiden på tvers av
// startstedene (GET /ext/track-stats/best). Som rekordene per startsted teller bare turer med analysert spor og kjent
// dato. Én gjennomgang av turene til piloten i indeksen. Som vingene regnes de ikke
// ut hvert minutt, men av timesjobben i rolig tempo (fillRecords): de gamle står til da (rv 0). Verdien har fast bredde
// (printf %015.3f), så MAX over teksten gir den største.
export const R_VERSION = 1;
const recordsOf = (db, owner, ids) => db.prepare(`UPDATE ext_pilots SET sums = json_set(sums, '$.rv', ${R_VERSION}, '$.r', json(COALESCE((SELECT json_group_object(cls, json(rj))
    FROM (SELECT cls, json_object(${RECORDS.map(([k, e]) => `'${k}', MAX(CASE WHEN (${e}) > 0 THEN printf('%015.3f', ${e}) || '|' || COALESCE(date, '') || '|' || id END)`).join(', ')}) AS rj
      FROM (SELECT f.id, f.date, COALESCE(f.cls, 'ANNET') AS cls, f.km, f.starts, ${SEC_T('f', 't')} AS sec,
          CASE WHEN json_type(t.data, '$.none') IS NULL THEN t.data END AS sd
        FROM ext_flights f INDEXED BY ext_flights_pilot_date LEFT JOIN ext_track_stats t ON t.owner = f.owner AND t.id = f.id
        WHERE f.owner = ext_pilots.owner AND f.pilot_id = ext_pilots.id AND f.copy_of IS NULL AND f.date NOT LIKE '%-00%') WHERE sd IS NOT NULL GROUP BY cls)), '{}')))
  WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2)) AND sums IS NOT NULL`).bind(owner, ids);
// Piloter uten rekorder med denne versjonen: i bolker fra cron, høyst `max` per kjøring, i rolig tempo (pace)
export async function fillRecords(db, max = 1000) {
  const { results } = await patient(() => db.prepare(`SELECT owner, id FROM ext_pilots WHERE sums IS NOT NULL
    AND COALESCE(json_extract(sums, '$.rv'), 0) < ${R_VERSION} AND merged_into IS NULL LIMIT ?1`).bind(max).all());
  for (const owner of new Set(results.map((x) => x.owner))) {
    const all = results.filter((x) => x.owner === owner).map((x) => x.id);
    for await (const ids of sumBatches(db, owner, all)) {
      if (calmStop()) return results.length;
      const t = Date.now();
      await patient(() => recordsOf(db, owner, ids).run());
      await wait(pace(Date.now() - t));
    }
  }
  return results.length;
}
// Piloter som har vingetall fra før landene var med (sums.gc): bare landene telles, i bolker fra cron, så de gamle
// vingetallene ikke må regnes ut på nytt. Nye og endrede piloter får landene av gliderOf.
const countriesOf = (db, owner, ids) => db.prepare(`UPDATE ext_pilots SET sums = json_set(sums, '$.gc', ${GLIDER_COUNTRIES})
  WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2)) AND sums IS NOT NULL`).bind(owner, ids);
export async function fillGliderCountries(db, max = 1000) {
  const { results } = await patient(() => db.prepare(`SELECT owner, id FROM ext_pilots WHERE sums IS NOT NULL AND json_type(sums, '$.g') = 'object'
    AND json_type(sums, '$.gc') IS NULL AND merged_into IS NULL LIMIT ?1`).bind(max).all());
  for (const owner of new Set(results.map((x) => x.owner))) {
    const all = results.filter((x) => x.owner === owner).map((x) => x.id);
    for await (const ids of sumBatches(db, owner, all)) {
      if (calmStop()) return results.length;
      const t = Date.now();
      await patient(() => countriesOf(db, owner, ids).run());
      await wait(pace(Date.now() - t));
    }
  }
  return results.length;
}
// Piloter som har vingetall fra før startstedene var med (sums.gs): bare startstedene telles, i bolker fra cron, som landene
const gliderSitesOf = (db, owner, ids) => db.prepare(`UPDATE ext_pilots SET sums = json_set(sums, '$.gs', ${GLIDER_SITES})
  WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2)) AND sums IS NOT NULL`).bind(owner, ids);
export async function fillGliderSites(db, max = 1000) {
  const { results } = await patient(() => db.prepare(`SELECT owner, id FROM ext_pilots WHERE sums IS NOT NULL AND json_type(sums, '$.g') = 'object'
    AND json_type(sums, '$.gs') IS NULL AND merged_into IS NULL LIMIT ?1`).bind(max).all());
  for (const owner of new Set(results.map((x) => x.owner))) {
    const all = results.filter((x) => x.owner === owner).map((x) => x.id);
    for await (const ids of sumBatches(db, owner, all)) {
      if (calmStop()) return results.length;
      const t = Date.now();
      await patient(() => gliderSitesOf(db, owner, ids).run());
      await wait(pace(Date.now() - t));
    }
  }
  return results.length;
}
// Piloter som har summer fra før kvalitetsflaggene (eller sporflaggene, sums.qt) fantes: telles i bolker fra cron, høyst
// `max` piloter per kjøring
async function fillQuality(db, max = 2000) {
  const { results } = await patient(() => db.prepare(`SELECT owner, id FROM ext_pilots WHERE sums IS NOT NULL AND (json_type(sums, '$.q') IS NULL OR json_type(sums, '$.qt') IS NULL)
    AND merged_into IS NULL LIMIT ?1`).bind(max).all());
  for (const owner of new Set(results.map((x) => x.owner))) {
    const all = results.filter((x) => x.owner === owner).map((x) => x.id);
    for await (const ids of sumBatches(db, owner, all)) {
      if (calmStop()) return results.length;
      const t = Date.now();
      await patient(() => qualityOf(db, owner, ids).run());
      await wait(pace(Date.now() - t));
    }
  }
  return results.length;
}
// Piloter som har summer fra før månedene fantes. club: bare pilotene i én klubb, ellers alle.
// cron: fra timesjobben, i rolig tempo og ikke mens bremsen er på. En side som venter på tallene, regner dem alltid ut.
async function fillMonths(db, owner, club = null, cron = false) {
  const { results } = await patient(() => db.prepare('SELECT id FROM ext_pilots WHERE owner = ?1 AND months IS NULL AND merged_into IS NULL AND scope IS NULL AND (?2 IS NULL OR id IN ' + IN_CLUB(2) + ')').bind(owner, club).all());
  let rest = 0;
  for await (const ids of sumBatches(db, owner, results.map((x) => x.id))) {
    if (cron && calmStop()) return;
    if (rest) await wait(rest);
    const t = Date.now();
    await patient(() => db.prepare(`UPDATE ext_pilots SET months = ${MONTHS} WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2))`).bind(owner, ids).run());
    rest = cron ? pace(Date.now() - t) : Math.min(2000, Date.now() - t);
  }
}
// Hvert minutt etter analysen av sporene (src/worker.js): pilotene med gamle summer, høyst `budget` ms. Analysen og
// bokmerket gjør hele tiden piloter stale, og ellers ville de ventet til timesjobben.
export async function refreshStale(db, budget = 20e3) {
  const { results } = await patient(() => db.prepare('SELECT DISTINCT owner FROM ext_pilots WHERE sums IS NULL OR stale = 1').all());
  const until = Date.now() + budget;
  for (const x of results) if (Date.now() < until) await refreshSums(db, x.owner, { budget: until - Date.now(), cron: true });
}
// Fra cron, så summene oftest er klare før noen åpner sidene
// Timesjobben «sums» har fire minutter (src/status.js). Omregningene som kan vente, starter ingen ny bolk etter SUMS_CRON_MS,
// så jobben blir ferdig i tide, og resten tas neste time.
const SUMS_CRON_MS = 200e3;
let cronUntil = Infinity;
const calmStop = () => recentOverload() || Date.now() >= cronUntil;
export async function refreshAllSums(db, { budget = SUMS_CRON_MS } = {}) {
  cronUntil = Date.now() + budget;
  try { await allSums(db); } finally { cronUntil = Infinity; }
}
async function allSums(db) {
  const { results } = await patient(() => db.prepare('SELECT DISTINCT owner FROM ext_pilots WHERE sums IS NULL OR stale = 1').all());
  for (const x of results) await refreshSums(db, x.owner, { cron: true });
  const { results: old } = await patient(() => db.prepare('SELECT DISTINCT owner FROM ext_pilots WHERE months IS NULL AND merged_into IS NULL AND scope IS NULL').all());
  for (const x of old) await fillMonths(db, x.owner, null, true);
  await fillQuality(db);
  await fillGliders(db);
  await fillGliderCountries(db);
  await fillGliderSites(db);
  await fillRecords(db);
}

const ID = /^fl-\d{1,9}$/, SUMS_BUDGET = 1500;
const s = (v, n) => (v == null ? null : String(v).slice(0, n));
const n = (v, lo, hi) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : null);
const CLS = ['PG', 'SPG', 'PPG', 'PPG-T', 'HG', 'HG2', 'SEIL', 'BALLONG', 'TANDEM', 'ANNET'];

function cleanFlight(f) {
  return {
    tripId: String(f.tripId), date: s(f.date, 10), time: s(f.time, 5), durationSec: n(f.durationSec, 0, 86400 * 2) ?? 0, starts: n(f.starts, 1, 999) ?? 1,
    distanceKm: n(f.distanceKm, 0, 5000) ?? 0, odKm: n(f.odKm, 0, 5000), glider: s(f.glider, 120), cls: CLS.includes(f.cls) ? f.cls : 'ANNET', multiplace: !!f.multiplace,
    takeoff: s(f.takeoff, 200), startId: /^\d{1,9}$/.test(String(f.startId || '')) ? String(f.startId) : null,
    countryId: /^\d{1,5}$/.test(String(f.countryId || '')) ? String(f.countryId) : null, hasTrack: !!f.hasTrack,
    icon: /^\w{3}$/.test(String(f.icon || '')) ? f.icon : null, // klasseikonet hos kilden, for senere omklassifisering
    // Piloten har lagt et bilde på turen (src/extphotos.js). Bare med når det finnes, så de andre turene er uendret.
    ...(f.photo === true ? { photo: true } : {}),
  };
}

const years = (t) => { try { const a = JSON.parse(t || '[]'); return Array.isArray(a) ? a.filter((y) => Number.isInteger(y)) : []; } catch { return []; } };
// Klubbene eieren kjenner fra kilden: id → navn, klubben i klubbregisteret og kortnavn
export async function clubNames(db, owner) {
  const { results } = await db.prepare('SELECT id, country_id, name, members, harvest, last_run, prev_run, years_done FROM ext_clubs WHERE owner = ?').bind(owner).all();
  const names = results.map((r) => r.name || '');
  return new Map(results.map((r) => {
    const reg = r.name ? regMatch(r.name, names) : null;
    return [r.id, { id: r.id, countryId: r.country_id, name: r.name, members: r.members, harvest: !!r.harvest, lastRun: r.last_run, prevRun: r.prev_run ?? null, yearsDone: years(r.years_done),
      reg: reg ? reg.id : null, short: reg ? regShort(reg) : shortFor(r.name || 'Klubb') }];
  }));
}
// Klubbene med antall hentede piloter. Valgte klubber først, så etter navn.
export async function clubList(db, owner) {
  const [clubs, { results }] = await Promise.all([clubNames(db, owner),
    // En pilot i flere klubber telles i hver av dem, men bare én gang per klubb
    db.prepare(`SELECT pc.club_id, COUNT(DISTINCT COALESCE(x.merged_into, x.id)) AS n FROM ext_pilot_clubs pc JOIN ext_pilots x ON x.owner = pc.owner AND x.id = pc.pilot_id
      WHERE pc.owner = ? AND x.scope IS NULL GROUP BY pc.club_id`).bind(owner).all()]);
  const n = new Map(results.map((x) => [x.club_id, x.n]));
  return [...clubs.values()].map((c) => ({ ...c, pilots: n.get(c.id) || 0 }))
    .sort((a, b) => (b.harvest - a.harvest) || String(a.name || '').localeCompare(String(b.name || ''), 'nb'));
}
// Landet, landsdelen og fylket til startstedene (fl_sites, fra posisjonen), som Map startsted-id → { c, r, f }
async function siteGeo(main, ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 2000) {
    const { results } = await main.prepare(`SELECT start_id AS sid, country AS c, region AS r, county AS f FROM fl_sites WHERE start_id IN (SELECT value FROM json_each(?1))`)
      .bind(JSON.stringify(ids.slice(i, i + 2000))).all().catch(() => ({ results: [] }));
    for (const x of results) if (!out.get(String(x.sid))?.c) out.set(String(x.sid), x); // flere rader per startsted: den med land
  }
  return out;
}
// Turene per fylke, landsdel og land (de 15 største av hver) fra turene per startsted: { f: [[«fylke|land», turer]], r, c, none }.
// none er turene fra startsteder uten stedsnivåer ennå.
function geoOf(sites, geo) {
  const f = new Map(), r = new Map(), c = new Map();
  let none = 0;
  const add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
  for (const [sid, n] of sites) {
    const g = geo && geo.get(sid);
    if (!g || !g.c) { none += n; continue; }
    add(c, g.c, n);
    if (g.r) add(r, `${g.r}|${g.c}`, n);
    if (g.f) add(f, `${g.f}|${g.c}`, n);
  }
  const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 15);
  return { f: top(f), r: top(r), c: top(c), none };
}
const clubOf = (clubs, id) => { const c = id ? clubs.get(id) : null; return c ? { id: c.id, name: c.name, short: c.short, reg: c.reg } : null; };
// Medlemskap ut fra klubben som står på piloten (fl_club), for piloter som fikk klubben uten å komme via importExt.
// ?1 er tidspunktet. Resten av vilkåret og ON CONFLICT legges til der det brukes.
export const MEMBERS_FROM_PILOTS = `INSERT INTO ext_pilot_clubs (owner, pilot_id, club_id, seen) SELECT owner, id, fl_club, ?1 FROM ext_pilots
  WHERE fl_club IS NOT NULL AND scope IS NULL`;
// Pilotene (etter sammenslåing) som hører til klubben i parameter n. ?1 er eieren. Brukes som «p.id IN (…)».
export const IN_CLUB = (n) => `(SELECT COALESCE(x.merged_into, x.id) FROM ext_pilot_clubs pc JOIN ext_pilots x ON x.owner = pc.owner AND x.id = pc.pilot_id
  WHERE pc.owner = ?1 AND pc.club_id = ?${n})`;
// Klubbene til hver pilot (etter sammenslåing): Map(pilot-id → [klubb-id]), den første er klubben piloten ble hentet fra først
async function clubsOfPilots(db, owner, id = null) {
  const { results } = await db.prepare(`SELECT COALESCE(x.merged_into, x.id) AS pid, pc.club_id, x.fl_club FROM ext_pilot_clubs pc
    JOIN ext_pilots x ON x.owner = pc.owner AND x.id = pc.pilot_id WHERE pc.owner = ?1 AND (?2 IS NULL OR COALESCE(x.merged_into, x.id) = ?2)`).bind(owner, id).all();
  const out = new Map();
  for (const r of results) { const l = out.get(r.pid) || []; if (!l.includes(r.club_id)) l[r.club_id === r.fl_club ? 'unshift' : 'push'](r.club_id); out.set(r.pid, l); }
  return out;
}

// Lagrer piloter og turer for en eier. Brukes av API-et og av bakgrunnsjobben.
// scope: null for klubbpiloter, 'start' for piloter utenfor klubbene. En startpilot som senere dukker opp i en klubb, blir klubbpilot.
// flClub på piloten: klubben hos kilden. Første klubb blir stående i fl_club, og hver klubb piloten er sett i, lagres i
// ext_pilot_clubs. En klubbpilot beholder klubbene sine når piloten dukker opp på et startsted.
// Hver kjøring av bokmerket sender klubbenes turlister for i år og i fjor på nytt. Rader der ingenting er endret, skrives
// ikke (WHERE i DO UPDATE), og første punkt i sporet (data.p0) følger med når turen endres, så det ikke må leses fra R2
// igjen. Svaret er antall turer som er nye eller endret.
export async function importExt(db, owner, pilots, flights, scope = null) {
  const now = Date.now(), st = [], fl = [], ids = [], photos = [];
  const blocked = new Set((await db.prepare('SELECT id FROM ext_blocked WHERE owner = ?').bind(owner).all()).results.map((x) => x.id));
  // Sammenslåtte piloter: turene havner på piloten de er slått sammen med
  const alias = new Map((await db.prepare('SELECT id, merged_into FROM ext_pilots WHERE owner = ? AND merged_into IS NOT NULL').bind(owner).all()).results.map((x) => [x.id, x.merged_into]));
  for (const p of (pilots || []).slice(0, 2000)) {
    if (!/^\d{1,9}$/.test(String(p.extId)) || !p.name || blocked.has('fl-' + p.extId)) continue;
    const flClub = /^\d{1,6}$/.test(String(p.flClub || '')) ? String(p.flClub) : null;
    // Uttrykkene for klubb, klubb-ID og scope står både i SET og i WHERE, så en uendret pilot ikke skrives
    // Klubben og klubbnavnet byttes ikke når piloten også er med i en annen klubb (det ga en skriving per klubb og kjøring)
    // En startpilot som dukker opp i en klubb, får klubben derfra.
    const club = `CASE WHEN ?7 IS NULL AND scope IS NOT NULL THEN COALESCE(?5, club)
      WHEN (?7 IS NULL OR scope IS NOT NULL) AND (fl_club IS NULL OR ?8 IS NULL OR fl_club = ?8) THEN COALESCE(?5, club) ELSE club END`;
    const flc = `CASE WHEN ?7 IS NULL AND scope IS NOT NULL THEN COALESCE(?8, fl_club) WHEN ?7 IS NULL OR scope IS NOT NULL THEN COALESCE(fl_club, ?8) ELSE fl_club END`;
    const sc = 'CASE WHEN ?7 IS NULL THEN NULL ELSE scope END';
    st.push(db.prepare(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, club, first_seen, updated_at, scope, fl_club) VALUES (?1, ?2, 'ext', ?3, ?4, ?5, ?6, ?6, ?7, ?8)
      ON CONFLICT(owner, id) DO UPDATE SET name = ?4, club = ${club}, fl_club = ${flc}, scope = ${sc}, updated_at = ?6
      WHERE name IS NOT ?4 OR club IS NOT (${club}) OR fl_club IS NOT (${flc}) OR scope IS NOT (${sc})`)
      .bind('fl-' + p.extId, owner, String(p.extId), s(p.name, 120), s(p.club, 120), now, scope, flClub));
    if (flClub && !scope) st.push(db.prepare(`INSERT INTO ext_pilot_clubs (owner, pilot_id, club_id, seen) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(owner, pilot_id, club_id) DO UPDATE SET seen = ?4 WHERE seen IS NULL OR seen < ?4 - 2592000000`).bind(owner, 'fl-' + p.extId, flClub, now));
  }
  // Dato hentet fra sporet beholdes når kilden fortsatt mangler dato. Ellers erstattes data, med p0 fra før.
  const keep = `?4 LIKE '%-00%' AND json_extract(data, '$.dateFrom') = 'spor'`;
  const merged = `CASE WHEN json_type(data, '$.p0') IS NULL THEN ?6 ELSE json_set(?6, '$.p0', json(json_extract(data, '$.p0'))) END`;
  for (const f0 of (flights || []).slice(0, 5000)) {
    if (!/^\d{1,9}$/.test(String(f0.tripId)) || !/^\d{1,9}$/.test(String(f0.pilotExtId)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(f0.date)) || blocked.has('fl-' + f0.pilotExtId)) continue;
    const f = cleanFlight(f0);
    const pid = alias.get('fl-' + f0.pilotExtId) || 'fl-' + f0.pilotExtId;
    ids.push(['fl-' + f.tripId, pid]);
    if (f.photo) photos.push(f.tripId);
    fl.push(db.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
      ON CONFLICT(owner, id) DO UPDATE SET pilot_id = ?3, has_track = ?7, updated_at = ?8,
        date = CASE WHEN ${keep} THEN date ELSE ?4 END, time = CASE WHEN ${keep} THEN time ELSE ?5 END, data = CASE WHEN ${keep} THEN data ELSE ${merged} END
      WHERE pilot_id IS NOT ?3 OR has_track IS NOT ?7 OR (NOT (${keep}) AND (date IS NOT ?4 OR time IS NOT ?5 OR data IS NOT (${merged})))`)
      .bind('fl-' + f.tripId, owner, pid, f.date, f.time, JSON.stringify(f), f.hasTrack ? 1 : 0, now));
  }
  for (let i = 0; i < st.length; i += 100) await db.batch(st.slice(i, i + 100));
  // Turene med bilde får en rad i ext_photos, så bokmerket henter bildet (src/extphotos.js). Finnes raden, skrives ingenting.
  const ph = notePhotos(db, owner, photos, now);
  for (let i = 0; i < ph.length; i += 100) await db.batch(ph.slice(i, i + 100));
  // D1 svarer med meta.changes per setning: 1 for en ny eller endret tur, 0 når den var lik
  let changed = 0;
  for (let i = 0; i < fl.length; i += 100) {
    const part = JSON.stringify(Object.fromEntries(ids.slice(i, i + 100)));
    const res = await db.batch([
      // Turer som flyttes til en annen pilot: også summene til piloten de flyttes fra. CROSS JOIN gjør at bare turene i
      // bolken slås opp. Med JOIN kan databasen velge å lese alle turene for hver av dem.
      db.prepare(`${STALE} AND id IN
        (SELECT f.pilot_id FROM json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.id = j.key WHERE f.pilot_id IS NOT j.value)`).bind(owner, part),
      ...fl.slice(i, i + 100),
      // updated_at er satt til now bare på turene som er nye eller endret
      db.prepare(`${STALE} AND id IN
        (SELECT f.pilot_id FROM json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.id = j.key WHERE f.updated_at = ?3)`).bind(owner, part, now),
    ]);
    for (const r of res.slice(1, -1)) changed += (r && (r.meta ? r.meta.changes : r.changes)) || 0;
  }
  return changed;
}
// Første punkt i et KML-spor: [lat, lon], eller null. <coordinates> har «lon,lat,høyde», <gx:coord> har «lon lat høyde».
export function firstPoint(kml) {
  const m = String(kml || '').match(/<coordinates>\s*(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/) || String(kml || '').match(/<gx:coord>\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lon = +m[1], lat = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0) ? [+lat.toFixed(5), +lon.toFixed(5)] : null;
}

// Startstedets posisjon fra første punkt i flere spor: medianen, uten punkter mer enn 1,5 km unna (spor startet i lufta o.l.)
export function siteFromPoints(points) {
  const med = (l) => { const s = [...l].sort((a, b) => a - b); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
  if (!points.length) return null;
  const c = [med(points.map((p) => p[0])), med(points.map((p) => p[1]))];
  const km = (p) => Math.hypot((p[0] - c[0]) * 111.32, (p[1] - c[1]) * 111.32 * Math.cos((c[0] * Math.PI) / 180));
  const near = points.filter((p) => km(p) <= 1.5);
  if (!near.length) return null;
  return { lat: +med(near.map((p) => p[0])).toFixed(5), lon: +med(near.map((p) => p[1])).toFixed(5), n: near.length };
}

// Posisjon for startsteder uten koordinater (fl_nocoord), fra avgangen i analysen av sporene derfra (ext_track_stats),
// ellers første punkt i sporet. Første punkt kan være i bilen eller på vei opp, avgangen er der piloten tok av. Leser
// høyst 150 spor per kall som verken er analysert eller har første punkt lagret ennå (eldre spor), og svarer med om det
// gjenstår flere (left). Startstedene tas SITE_BATCH om gangen, så hver spørring er kort og andre kall slipper til.
// Anslaget skrives i registeret bare for eieren av siden (toRegistry). Fra andre blir det et forslag.
const SITE_BATCH = 200, SITE_TRACKS = 150;
export async function estimateSites(env, db, owner, toRegistry) {
  const main = env.DB, ids = (await main.prepare('SELECT start_id FROM fl_nocoord ORDER BY start_id').all()).results.map((x) => x.start_id);
  const batches = [];
  for (let i = 0; i < ids.length; i += SITE_BATCH) batches.push(JSON.stringify(ids.slice(i, i + SITE_BATCH)));
  const todo = [], by = new Map();
  for (const nc of batches) {
    if (todo.length > SITE_TRACKS) break;
    const { results } = await patient(() => db.prepare(`SELECT f.id FROM json_each(?2) n CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = n.value
      WHERE f.owner = ?1 AND f.track_saved = 1 AND json_extract(f.data, '$.p0') IS NULL
        AND NOT EXISTS (SELECT 1 FROM ext_track_stats s WHERE s.owner = f.owner AND s.id = f.id AND json_array_length(json_extract(s.data, '$.to')) >= 2) LIMIT ?3`)
      .bind(owner, nc, SITE_TRACKS + 1 - todo.length).all());
    todo.push(...results);
  }
  const now = todo.slice(0, SITE_TRACKS);
  for (const x of now) {
    const obj = await env.TRACKS.get(`x/${owner}/${x.id.slice(3)}`);
    const p0 = obj ? firstPoint(await objText(obj)) : null;
    await db.prepare(`UPDATE ext_flights SET data = json_set(data, '$.p0', json(?3)) WHERE owner = ?1 AND id = ?2`).bind(owner, x.id, JSON.stringify(p0 || [])).run();
  }
  for (const nc of batches) {
    const { results } = await patient(() => db.prepare(`SELECT start_id, p0 FROM (SELECT n.value AS start_id,
        CASE WHEN json_array_length(json_extract(s.data, '$.to')) >= 2 THEN json_array(json_extract(s.data, '$.to[0]'), json_extract(s.data, '$.to[1]'))
          ELSE json_extract(f.data, '$.p0') END AS p0
      FROM json_each(?2) n CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = n.value
      LEFT JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
      WHERE f.owner = ?1 AND f.track_saved = 1) WHERE json_array_length(p0) = 2`).bind(owner, nc).all());
    results.forEach((r) => { const p = JSON.parse(r.p0); if (!by.has(r.start_id)) by.set(r.start_id, []); by.get(r.start_id).push(p); });
  }
  const st = [], est = [];
  for (const [sid, pts] of by) {
    const s = siteFromPoints(pts);
    // Et uendret anslag skrives ikke på nytt
    if (s && toRegistry) st.push(main.prepare('UPDATE fl_nocoord SET lat = ?1, lon = ?2, n = ?3 WHERE start_id = ?4 AND (lat IS NOT ?1 OR lon IS NOT ?2 OR n IS NOT ?3)').bind(s.lat, s.lon, s.n, sid));
    else if (s) est.push({ key: 's' + sid, kind: 'estimate', startId: sid, data: { lat: s.lat, lon: s.lon, n: s.n } });
  }
  for (let i = 0; i < st.length; i += 100) await main.batch(st.slice(i, i + 100));
  return { read: now.length, left: todo.length > SITE_TRACKS, estimated: st.length + (est.length ? await suggest(main, owner, est) : 0) };
}
// Den faste jobben «sites»: det samme for klubbturene til eieren av siden, så posisjonene ikke venter på at noen trykker
// på knappen. Er det flere enn 150 eldre spor å lese, tas resten i neste kjøring.
export const sitesJob = async (env, db) => (env.OWNER_ID ? estimateSites(env, db, env.OWNER_ID, true) : null);

// Piloten som har turen: summene regnes ut på nytt (STALE)
const staleByTrip = (db, owner, tripId) => db.prepare(`${STALE} AND id = (SELECT pilot_id FROM ext_flights WHERE owner = ?1 AND id = ?2)`).bind(owner, 'fl-' + tripId);

// track_saved: 0 = mangler, 1 = lagret, -1 = kilden har ikke spor likevel (hentes ikke på nytt)
export async function saveExtTrack(env, owner, tripId, kml, db = env.DB) {
  if (typeof kml !== 'string' || !/<coordinates>|<gx:coord>/.test(kml)) {
    await db.batch([db.prepare('UPDATE ext_flights SET track_saved = -1 WHERE owner = ? AND id = ?').bind(owner, 'fl-' + tripId), staleByTrip(db, owner, tripId)]);
    return false;
  }
  await putText(env.TRACKS, `x/${owner}/${tripId}`, kml);
  const p0 = firstPoint(kml);
  await db.batch([db.prepare(`UPDATE ext_flights SET track_saved = 1, data = json_set(data, '$.p0', json(?3)) WHERE owner = ?1 AND id = ?2`)
    .bind(owner, 'fl-' + tripId, JSON.stringify(p0 || [])), staleByTrip(db, owner, tripId),
    // Et nytt spor må analyseres på nytt (src/extstats.js)
    db.prepare('DELETE FROM ext_track_stats WHERE owner = ? AND id = ?').bind(owner, 'fl-' + tripId)]);
  await fixDateFromTrack(db, owner, tripId, kml);
  return true;
}

// Turer der kilden mangler dato (f.eks. 0000-00-00 eller 2006-00-00): dato og klokkeslett hentes fra sporet.
// Datoen fra kilden tas vare på i data.flDate, og data.dateFrom = 'spor' viser hvor den nye datoen kom fra.
const OSLO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function trackStart(kml) {
  const m = kml.match(/time_of_first_point="([^"]+)"/) || kml.match(/<when>([^<]+)<\/when>/);
  if (!m) return null;
  const t = Date.parse(m[1] + (/[zZ]|[+-]\d\d:?\d\d$/.test(m[1]) ? '' : 'Z'));
  if (!Number.isFinite(t) || t < Date.UTC(1985, 0, 1) || t > Date.now() + 864e5) return null;
  const p = Object.fromEntries(OSLO.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export async function fixDateFromTrack(db, owner, tripId, kml) {
  const row = await db.prepare('SELECT date, data FROM ext_flights WHERE owner = ? AND id = ?').bind(owner, 'fl-' + tripId).first();
  if (!row || !/-00/.test(row.date || '')) return false;
  const st = trackStart(kml);
  if (!st || (!row.date.startsWith('0000') && row.date.slice(0, 4) !== st.date.slice(0, 4))) return false; // året må stemme hvis det er oppgitt
  const d = JSON.parse(row.data);
  Object.assign(d, { flDate: d.flDate || row.date, date: st.date, time: st.time, dateFrom: 'spor' });
  await db.batch([db.prepare('UPDATE ext_flights SET date = ?, time = ?, data = ? WHERE owner = ? AND id = ?').bind(st.date, st.time, JSON.stringify(d), owner, 'fl-' + tripId), staleByTrip(db, owner, tripId)]);
  return true;
}

const MAX_BATCH = 20;
// Svaret på endringer mens klubbdataene flyttes til en egen database (src/extdb.js)
export const MOVING = 'Klubbdataene flyttes til en egen database. Prøv igjen om noen minutter.';

// Turene (id-ene hos kilden) blant ids som den som bare leser (viewSeen i src/extview.js), får se sporet til
const viewable = async (db, me, ids) => new Set((await db.prepare(`SELECT f.id FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
  WHERE f.owner = ?1 AND f.id IN (SELECT 'fl-' || value FROM json_each(?2))${viewSeen(me)}`).bind(me.id, JSON.stringify(ids)).all()).results.map((x) => x.id.slice(3)));

// Startstedene uten koordinater (fl_nocoord, som ikke finnes i fl_sites) i registeret, og klubbturene derfra
async function nocoordFlights(db, main, owner) {
  const { results: nc } = await main.prepare(`SELECT n.start_id, n.country_id, n.name, n.lat, n.lon, n.n AS from_tracks FROM fl_nocoord n
    WHERE NOT EXISTS (SELECT 1 FROM fl_sites s WHERE s.start_id = n.start_id)`).all();
  if (!nc.length) return [];
  const { results } = await db.prepare(`SELECT n.value AS start_id, COUNT(*) AS flights, COUNT(DISTINCT f.pilot_id) AS pilots, SUM(f.track_saved = 1) AS tracks
    FROM json_each(?2) n CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = n.value
    WHERE f.owner = ?1 GROUP BY n.value ORDER BY flights DESC LIMIT 2000`).bind(owner, JSON.stringify(nc.map((x) => x.start_id))).all();
  const by = new Map(nc.map((x) => [x.start_id, x]));
  return results.map((x) => ({ ...by.get(x.start_id), ...x }));
}
// Gamle koblinger til en tilgang gitt i appen før Konto («inv:» + sjekksummen av adressen), som linked_user kan peke på
const invitesOf = async (main, user) => JSON.stringify([user, ...(await main.prepare(`SELECT 'inv:' || email_hash AS x FROM user_emails WHERE user_id = ?`).bind(user).all()).results.map((r) => r.x)]);

// ext: databasen for klubbdataene (src/extdb.js). Startstedsregisteret, brukerne og tilgangene ligger alltid i env.DB (main),
// så oppslag som trenger begge, gjøres i to steg.
export async function extRoutes(path, m, req, env, url, me, h, isOwner = false, ext = { db: env.DB, moving: false }) {
  // Lenkene til sidene hos kilden kommer fra oppsettet for kildene (ext.links), ikke fra koden
  const links = cfgAt(await loadSources(env), 'ext.links') || {};
  const extLink = (k, v) => (links[k] ? fill(links[k], v) : null);
  if (!path.startsWith('/ext/')) return null;
  if (!me) return h.err(401, 'Ikke logget inn'); // bare innlogget eier, aldri API-token
  // Under flyttingen endres ingenting, heller ikke summene, så kopien blir lik. /ext/times bare leser.
  if (ext.moving && m !== 'GET' && path !== '/ext/times') return h.err(503, MOVING);
  const db = ext.db, main = env.DB;
  // Et oppslag bruker høyst 1,5 s på piloter som har fått nye turer eller spor. Resten tar cron.
  const sums = (id = null) => (ext.moving ? null : refreshSums(db, me.id, { id, budget: SUMS_BUDGET }));
  if (path === '/ext/clubs' && m === 'GET') return h.json({ clubs: await clubList(db, me.id) });
  if (path === '/ext/pilots' && m === 'GET') {
    // ?club=<id>: bare pilotene i én klubb. ?stats=1: også starter, km, lengste tur, startsteder og flydager per pilot,
    // og årene som har turer. Med ?year= og ?cls= gjelder tallene bare turene det året og i den klassen. Piloter uten
    // slike turer er med, med 0 turer.
    const q = url.searchParams, club = /^\d{1,6}$/.test(q.get('club') || '') ? q.get('club') : null, stats = q.get('stats') === '1';
    const year = stats && /^\d{4}$/.test(q.get('year') || '') ? q.get('year') : null;
    const cls = stats && CLS.includes(q.get('cls')) ? q.get('cls') : null;
    const args = [me.id], arg = (v) => { args.push(v); return '?' + args.length; };
    // «2024-00-00» (ukjent måned og dag) hører også til 2024
    let on = 'f.owner = p.owner AND f.pilot_id = p.id AND f.copy_of IS NULL';
    if (year) on += ` AND f.date >= ${arg(year + '-')} AND f.date < ${arg(+year + 1 + '-')}`;
    if (cls) on += ` AND f.cls = ${arg(cls)}`;
    const where = (club ? ` AND p.id IN ${IN_CLUB(args.push(club))}` : '') + (ID.test(q.get('id') || '') ? ` AND p.id = ${arg(q.get('id'))}` : '') + viewSeen(me); // ?id=: bare én pilot
    const more = !stats ? '' : `, SUM(f.starts) AS starts, SUM(f.km) AS km,
      MAX(f.sec) AS max_sec, MAX(f.km) AS max_km,
      COUNT(DISTINCT f.takeoff) AS sites, COUNT(DISTINCT CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END) AS days`;
    // Uten år og klasse: de lagrede summene. Ellers telles turene i utvalget opp.
    const live = year || cls;
    if (!live) await sums(ID.test(q.get('id') || '') ? q.get('id') : null);
    const [{ results }, clubs, years] = await Promise.all([!live ? db.prepare(`SELECT p.id, p.ext_id, p.source, p.name, p.hidden, p.linked_user, p.fl_club, p.sums FROM ext_pilots p
      WHERE p.owner = ?1 AND p.merged_into IS NULL AND p.scope IS NULL${where}`).bind(...args).all()
      .then((x) => ({ results: x.results.map((p) => ({ ...p, ...JSON.parse(p.sums || '{"n":0}') })).sort((a, b) => b.n - a.n) })) : db.prepare(`SELECT p.id, p.ext_id, p.source, p.name, p.hidden, p.linked_user, p.fl_club, COUNT(f.id) AS n, SUM(f.has_track) AS tracks, SUM(f.track_saved = 1) AS saved, MIN(CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END) AS first, MAX(f.date) AS last,
      SUM(f.sec) AS sec${more} FROM ext_pilots p LEFT JOIN ext_flights f ON ${on}
      WHERE p.owner = ?1 AND p.merged_into IS NULL AND p.scope IS NULL${where} GROUP BY p.id ORDER BY n DESC`).bind(...args).all(), clubNames(db, me.id),
      // Ett oppslag i indeksen per år, i stedet for å lese alle turene
      stats ? db.prepare(`WITH RECURSIVE y(d) AS (SELECT MAX(date) FROM ext_flights WHERE owner = ?1
        UNION ALL SELECT (SELECT MAX(date) FROM ext_flights WHERE owner = ?1 AND date < substr(y.d, 1, 4)) FROM y WHERE y.d IS NOT NULL)
        SELECT substr(d, 1, 4) AS y FROM y WHERE d IS NOT NULL AND d NOT LIKE '0000%'`).bind(me.id).all().then((x) => x.results.map((r) => r.y)) : null]);
    const al = (await db.prepare('SELECT id, ext_id, name, merged_into FROM ext_pilots WHERE owner = ? AND merged_into IS NOT NULL').bind(me.id).all()).results;
    const memb = await clubsOfPilots(db, me.id, ID.test(q.get('id') || '') ? q.get('id') : null);
    return h.json({ ...(years ? { years } : {}), pilots: results.map((r) => ({ aliases: al.filter((a) => a.merged_into === r.id).map((a) => ({ id: a.id, extId: a.ext_id, name: a.name, url: extLink('pilot', { id: a.ext_id }) })), id: r.id, extId: r.ext_id, source: r.source, name: r.name, hidden: !!r.hidden, linkedUser: me.extViewer ? null : r.linked_user,
      n: r.n, tracks: r.tracks || 0, saved: r.saved || 0, first: r.first, last: r.last, sec: r.sec || 0, club: clubOf(clubs, r.fl_club),
      // Alle klubbene til piloten, med klubben piloten ble hentet fra først
      clubs: (memb.get(r.id) || (r.fl_club ? [r.fl_club] : [])).map((id) => clubOf(clubs, id)).filter(Boolean),
      ...(stats ? { starts: r.starts || 0, km: Math.round((r.km || 0) * 10) / 10, maxSec: r.max_sec || 0, maxKm: r.max_km || 0, sites: r.sites || 0, days: r.days || 0 } : {}),
      url: extLink('pilot', { id: r.ext_id }) })) });
  }
  // Vingene klubbpilotene flyr, koblet til vingeregisteret (src/wings.js), ut fra turene per vingetekst i summene (sums.g).
  // /ext/wings: modellene med antall piloter, turer og timer, og tekstene som ikke kunne kobles. /ext/wings/<id>: pilotene
  // som flyr modellen. Bare pilotene eieren ser ellers (ikke skjulte eller sammenslåtte), og bare for den som hentet dem.
  // ?club= gir bare pilotene i én klubb. Rekordene (lengste, høyest, raskest) har turen og piloten som holder dem.
  if ((path === '/ext/wings' || path.startsWith('/ext/wings/')) && m === 'GET') {
    let id = null;
    if (path !== '/ext/wings') { try { id = decodeURIComponent(path.slice(11)); } catch { return h.err(404, 'Ukjent vinge'); } }
    if (id != null && !modelById(id)) return h.err(404, 'Ukjent vinge');
    await sums();
    // Noen få nye piloter uten vinger i summene. Eldre vinger (også etter nye spor) tar fillGliders i timesjobben i rolig
    // tempo (vingene er den tyngste delen av summene), og de gamle tallene vises så lenge.
    if (!ext.moving) await fillGliders(db, WINGS_ON_PAGE, me.id);
    const fix = await wingFixes(main);
    const seen = wingMatches(fix), match = (g) => { if (!seen.has(g)) seen.set(g, matchGlider(g, fix)); return seen.get(g); };
    const club = /^\d{1,6}$/.test(url.searchParams.get('club') || '') ? url.searchParams.get('club') : null;
    // ?more=1: også klubbene, årene og startstedene per modell (oversikten over hvem som flyr hva, og produsentsidene)
    const more = !id && url.searchParams.get('more') === '1';
    const { results } = await db.prepare(`SELECT id, name, fl_club, scope, json_extract(sums, '$.g') AS g, json_extract(sums, '$.gc') AS gc${more || id ? ", json_extract(sums, '$.gs') AS gs" : ''} FROM ext_pilots
      WHERE owner = ?1 AND merged_into IS NULL AND hidden = 0 AND sums IS NOT NULL AND (?2 IS NULL OR id IN ${IN_CLUB(2)})${viewSeen(me, '')}`).bind(me.id, club).all();
    const clubs = id ? await clubNames(db, me.id) : null;
    const per = new Map(), unknown = new Map(), pilots = [];
    let waiting = 0, total = 0, linked = 0;
    const byYear = {}, air = {}, lands = {}, unknownBy = {}; // unknownBy: turer uten kobling per grunn (why i matchGlider)
    // Turene per land for vingen: { land-id: [turer, piloter] } (bare på siden for én vinge), og for lista de 20 landene
    // med flest turer per modell
    const addLand = (to, c) => { for (const [cid, cn] of Object.entries(c || {})) if (/^\d{1,5}$/.test(cid) && +cn > 0) to.set(cid, (to.get(cid) || 0) + +cn); };
    const addSite = (to, c) => { for (const [sid, sn] of Object.entries(c || {})) if (/^\d{1,9}$/.test(sid) && +sn > 0) to.set(sid, (to.get(sid) || 0) + +sn); };
    const siteSum = new Map(); // turene per startsted for vingen (bare på siden for én vinge)
    for (const p of results) {
      if (p.g == null) { waiting++; continue; }
      let g; try { g = JSON.parse(p.g); } catch { continue; }
      let gc = null; try { gc = p.gc ? JSON.parse(p.gc) : null; } catch { /* uten land */ }
      let gs = null; try { gs = p.gs ? JSON.parse(p.gs) : null; } catch { /* uten startsteder */ }
      const mine = new Map();
      for (const [text, [n, sec, km, last, first, kmSum, maxSec, longId, years, firstId, lastId, alt, altId, fast, fastId, tracks, airHist, airFlights, airGlides]] of Object.entries(g)) {
        total += n;
        const hit = match(text);
        if (!hit.id) { const u = unknown.get(text) || { text, n: 0, pilots: 0, why: hit.why }; u.n += n; u.pilots++; unknown.set(text, u); unknownBy[hit.why] = (unknownBy[hit.why] || 0) + n; continue; }
        linked += n;
        const x = mine.get(hit.id) || { n: 0, sec: 0, km: 0, last: null, first: null, kmSum: 0, maxSec: 0, longest: null, alt: 0, altTrip: null, fast: 0, fastTrip: null, tracks: 0, sizes: new Set(), texts: new Set(), lands: new Map(), sites: new Map(), years: {} };
        if (gc && gc[text] && typeof gc[text] === 'object') addLand(x.lands, gc[text]);
        if ((more || id) && gs && gs[text] && typeof gs[text] === 'object') addSite(x.sites, gs[text]);
        if (more && years && typeof years === 'object') for (const [y, v] of Object.entries(years)) if (/^\d{4}$/.test(y) && Array.isArray(v)) { const a = x.years[y] || (x.years[y] = [0, 0]); a[0] += +v[0] || 0; a[1] += +v[1] || 0; }
        x.n += n; x.sec += sec || 0;
        const trip = (v) => (typeof v === 'string' ? v.slice(3) : null);
        // Høyest og raskest bare fra spor (src/quality.js), turer med brukbart spor talt for seg
        if ((alt || 0) > x.alt) { x.alt = alt; x.altTrip = trip(altId); }
        if ((fast || 0) > x.fast) { x.fast = fast; x.fastTrip = trip(fastId); }
        x.tracks += tracks || 0;
        // Farten gjennom lufta per glid, samlet for modellen og per størrelse (bare på siden for én vinge)
        if (id && hit.id === id && airHist && typeof airHist === 'object') {
          for (const key of ['', hit.size || '?']) {
            const a = air[key] || (air[key] = { hist: {}, flights: 0, glides: 0, pilots: new Set() });
            for (const [b, sec] of Object.entries(airHist)) if (/^\d{1,3}$/.test(b)) a.hist[b] = (a.hist[b] || 0) + (+sec || 0);
            a.flights += airFlights || 0; a.glides += airGlides || 0; a.pilots.add(p.id);
          }
        }
        if (last && (!x.last || last > x.last)) { x.last = last; x.lastTrip = trip(lastId); }
        // Flere skrivemåter av samme modell slås sammen: første og siste, sum og lengste gjelder alle
        if (first && (!x.first || first < x.first)) { x.first = first; x.firstTrip = trip(firstId); }
        x.kmSum += kmSum || 0; x.maxSec = Math.max(x.maxSec, maxSec || 0);
        if ((km || 0) > x.km) { x.km = km || 0; x.longest = typeof longId === 'string' ? longId.slice(3) : null; }
        // Turer og timer per år for modellen, summert over pilotene (bare på siden for én vinge)
        if (id && hit.id === id && years && typeof years === 'object') {
          for (const [y, [yn, ysec]] of Object.entries(years)) { if (!/^\d{4}$/.test(y)) continue; const t = byYear[y] || (byYear[y] = [0, 0]); t[0] += yn || 0; t[1] += ysec || 0; }
        }
        if (hit.size) x.sizes.add(hit.size); x.texts.add(text);
        mine.set(hit.id, x);
      }
      for (const [mid, x] of mine) {
        if (id) { if (mid === id) { for (const [cid, cn] of x.lands) { const l = lands[cid] || (lands[cid] = [0, 0]); l[0] += cn; l[1]++; } addSite(siteSum, Object.fromEntries(x.sites)); }
          if (mid === id) pilots.push({ id: p.id, name: p.name, club: clubOf(clubs, p.fl_club), clubId: p.fl_club ? String(p.fl_club) : null, clubPilot: p.scope == null, n: x.n, sec: x.sec, maxKm: x.km, last: x.last, first: x.first, lastTrip: x.lastTrip || null, firstTrip: x.firstTrip || null, km: Math.round(x.kmSum * 10) / 10, maxSec: x.maxSec, longest: x.longest,
          alt: x.alt || null, altTrip: x.altTrip, fast: x.fast || null, fastTrip: x.fastTrip, tracks: x.tracks, sizes: [...x.sizes], texts: [...x.texts].slice(0, 5) }); continue; }
        const t = per.get(mid) || { pilots: 0, n: 0, sec: 0, km: 0, maxKm: 0, longest: null, alt: 0, altTrip: null, fast: 0, fastTrip: null, tracks: 0, maxSec: 0, last: null, first: null, lastTrip: null, firstTrip: null, holders: {}, lands: new Map(), sites: new Map(), byClub: new Map(), years: {} };
        for (const [cid, cn] of x.lands) t.lands.set(cid, (t.lands.get(cid) || 0) + cn);
        if (more) {
          for (const [sid, sn] of x.sites) t.sites.set(sid, (t.sites.get(sid) || 0) + sn);
          for (const [y, [yn, ys]] of Object.entries(x.years)) { const a = t.years[y] || (t.years[y] = [0, 0]); a[0] += yn; a[1] += ys; }
          // Klubben piloten hører til (den piloten ble hentet fra), med turene per år
          const ck = p.fl_club ? String(p.fl_club) : '';
          const c = t.byClub.get(ck) || { n: 0, sec: 0, pilots: 0, y: {} };
          c.n += x.n; c.sec += x.sec; c.pilots++;
          for (const [y, [yn]] of Object.entries(x.years)) c.y[y] = (c.y[y] || 0) + yn;
          t.byClub.set(ck, c);
        }
        t.pilots++; t.n += x.n; t.sec += x.sec; t.km += x.kmSum; t.tracks += x.tracks; t.maxSec = Math.max(t.maxSec, x.maxSec);
        // Første og siste tur med modellen blant pilotene, med turen og piloten
        if (x.last && (!t.last || x.last > t.last)) { t.last = x.last; t.lastTrip = x.lastTrip || null; t.holders.last = { id: p.id, name: p.name }; }
        if (x.first && (!t.first || x.first < t.first)) { t.first = x.first; t.firstTrip = x.firstTrip || null; t.holders.first = { id: p.id, name: p.name }; }
        // Hvem som holder rekordene for modellen: piloten og turen
        const who = { id: p.id, name: p.name };
        if (x.km > t.maxKm) { t.maxKm = x.km; t.longest = x.longest; t.holders.km = who; }
        if (x.alt > t.alt) { t.alt = x.alt; t.altTrip = x.altTrip; t.holders.alt = who; }
        if (x.fast > t.fast) { t.fast = x.fast; t.fastTrip = x.fastTrip; t.holders.fast = who; }
        per.set(mid, t);
      }
    }
    const info = (mid) => { const w = modelById(mid); return { id: mid, brand: w.brand, model: w.model, name: modelName(w), cls: w.cls, clsName: CLASSES[w.cls] || '', kind: w.kind, checked: w.checked }; };
    if (id) {
      const speeds = air[''] ? { ...airSpeedSummary(air[''].hist, air[''].flights, air[''].glides), pilots: air[''].pilots.size,
        sizes: Object.entries(air).filter(([k]) => k).map(([size, a]) => ({ size, ...airSpeedSummary(a.hist, a.flights, a.glides), pilots: a.pilots.size }))
          .filter((x) => x.flights >= 3).sort((a, b) => b.flights - a.flights) } : null;
      return h.json({ wing: info(id), pilots: pilots.sort((a, b) => b.n - a.n), years: byYear, speeds, waiting,
        countries: Object.entries(lands).map(([cid, [n0, ps]]) => ({ id: cid, n: n0, pilots: ps })).sort((a, b) => b.n - a.n),
        geo: geoOf(siteSum, await siteGeo(main, [...siteSum.keys()])) });
    }
    const clubList0 = await clubList(db, me.id).catch(() => []);
    const geo = more ? await siteGeo(main, [...new Set([...per.values()].flatMap((t) => [...t.sites.keys()]))]) : null;
    return h.json({ club, clubs: clubList0.filter((c) => c.pilots).map((c) => ({ id: c.id, name: c.name, short: c.short, reg: c.reg, pilots: c.pilots })),
      wings: [...per].map(([mid, { lands: tl, sites: ts, byClub, years: ty, ...t }]) => ({ ...info(mid), ...t, km: Math.round(t.km * 10) / 10, alt: t.alt || null, fast: t.fast || null,
        countries: [...tl].sort((a, b) => b[1] - a[1]).slice(0, 20),
        // Klubbene som flyr modellen: [klubb-id, turer, timer (sek), piloter, { år: turer }], de 15 største
        ...(more ? { years: ty, byClub: [...byClub].sort((a, b) => b[1].n - a[1].n).slice(0, 15).map(([ck, c]) => [ck, c.n, c.sec, c.pilots, c.y]), geo: geoOf(ts, geo) } : {}),
      })).sort((a, b) => b.pilots - a.pilots || b.n - a.n),
      unknown: [...unknown.values()].sort((a, b) => b.n - a.n).slice(0, 300), unknownBy, total, linked, waiting, canFix: isOwner });
  }
  // Rett koblingen for en vingetekst (bare eieren av siden): id = modell, '' = ikke en vinge, null = fjern rettingen
  if (path === '/ext/wings-fix' && m === 'PUT') {
    if (!isOwner) return h.err(403, 'Bare eieren av siden kan rette vingeregisteret');
    const b = await h.readBody(req, 2000);
    const text = typeof b.text === 'string' ? b.text.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 120) : '';
    if (!text) return h.err(400, 'Mangler tekst');
    if (b.id != null && b.id !== '' && !modelById(b.id)) return h.err(400, 'Ukjent vinge');
    const fix = await wingFixes(main);
    if (b.id == null) delete fix[text]; else fix[text] = b.id;
    if (Object.keys(fix).length > 5000) return h.err(400, 'For mange rettinger');
    await main.prepare("INSERT INTO app_kv (key, value) VALUES ('wings:fix', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(fix)).run();
    return h.json({ ok: true, match: matchGlider(text, fix) });
  }
  // Statistikken på Klubbpiloter, for én klubb (?club=) eller alle, og for én klasse (?cls=) eller alle
  if (path === '/ext/club-stats' && m === 'GET') {
    const q = url.searchParams, club = /^\d{1,6}$/.test(q.get('club') || '') ? q.get('club') : null;
    await sums(); if (!ext.moving) await fillMonths(db, me.id, club);
    // Månedene for alle klubbpilotene er for mye å holde i minnet samtidig, så de leses i bolker
    const stats = clubStats(CLS.includes(q.get('cls')) ? q.get('cls') : null);
    for (let after = ''; after != null;) {
      const { results } = await db.prepare(`SELECT id, hidden, sums, months FROM ext_pilots WHERE owner = ?1 AND id > ?3 AND merged_into IS NULL AND scope IS NULL AND (?2 IS NULL OR id IN ${IN_CLUB(2)})${viewSeen(me, '')}
        ORDER BY id LIMIT 500`).bind(me.id, club, after).all();
      results.forEach(stats.add);
      after = results.length === 500 ? results[499].id : null;
    }
    return h.json(stats.result());
  }
  // Avvik mot kilden: det som mangler eller er usikkert, slik at det kan hentes på nytt
  if (path === '/ext/issues' && m === 'GET') {
    const q = (sql) => db.prepare(sql).bind(me.id).all().then((x) => x.results);
    const flt = (where, more = '', index = '') => q(`SELECT f.id, f.pilot_id, p.name, f.date, f.time, f.takeoff AS takeoff, json_extract(f.data, '$.icon') AS icon,
      json_extract(f.data, '$.flDate') AS fl_date, f.has_track, f.track_saved${more} FROM ext_flights f ${index} JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE f.owner = ?1 AND ${where} ORDER BY f.date DESC LIMIT 20000`);
    const odd = q(`SELECT o.*, p.name FROM (SELECT id, pilot_id, date, time, takeoff AS takeoff, json_extract(data, '$.icon') AS icon,
      json_extract(data, '$.flDate') AS fl_date, has_track, track_saved, json_extract(data, '$.dateFrom') AS date_from, cls AS cls
      FROM ext_flights WHERE owner = ?1 AND ${ODD} ORDER BY date DESC LIMIT 60000) o JOIN ext_pilots p ON p.owner = ?1 AND p.id = o.pilot_id ORDER BY o.date DESC`);
    const [missing, odds, copies, nodate, notFull, noFlights, nocoord, sumsRows] = await Promise.all([
      flt('f.has_track = 1 AND f.track_saved = 0'), odd, flt('f.copy_of IS NOT NULL', ', f.copy_of', 'INDEXED BY ext_flights_copies'), flt(`f.date LIKE '%-00%'`),
      q('SELECT id, ext_id, name FROM ext_pilots WHERE owner = ?1 AND merged_into IS NULL AND scope IS NULL AND full_at IS NULL ORDER BY name'),
      q('SELECT p.id, p.ext_id, p.name FROM ext_pilots p WHERE p.owner = ?1 AND p.merged_into IS NULL AND p.scope IS NULL AND NOT EXISTS (SELECT 1 FROM ext_flights f WHERE f.owner = p.owner AND f.pilot_id = p.id) ORDER BY p.name'),
      nocoordFlights(db, main, me.id),
      // Kvalitetsflaggene for alle turene, fra tellingene per pilot (src/quality.js)
      q('SELECT sums FROM ext_pilots WHERE owner = ?1 AND merged_into IS NULL'),
    ]);
    const empty = odds.filter((x) => x.track_saved === -1), fixed = odds.filter((x) => x.date_from === 'spor'), unknown = odds.filter((x) => x.cls === 'ANNET');
    const fl = (x) => ({ id: x.id, tripId: x.id.slice(3), pilotId: x.pilot_id, pilot: x.name, date: x.date, time: x.time, takeoff: x.takeoff, icon: x.icon, flDate: x.fl_date,
      hasTrack: !!x.has_track, trackSaved: x.track_saved, url: extLink('trip', { id: x.id.slice(3) }) });
    const pl = (x) => ({ id: x.id, extId: x.ext_id, name: x.name, url: extLink('pilot', { id: x.ext_id }) });
    return h.json({ quality: sumQuality(sumsRows), missing: missing.map(fl), empty: empty.map(fl), copies: copies.map((x) => ({ ...fl(x), copyOf: x.copy_of.slice(3) })), nodate: nodate.map(fl), fixed: fixed.map(fl), unknown: unknown.map(fl), notFull: notFull.map(pl), noFlights: noFlights.map(pl),
      nocoord: nocoord.map((x) => ({ startId: x.start_id, name: x.name, flights: x.flights, pilots: x.pilots, tracks: x.tracks || 0,
        lat: x.lat, lon: x.lon, fromTracks: x.from_tracks || 0,
        url: extLink('start', { id: x.start_id, country: x.country_id }) })) });
  }
  // Merker spor som kilden leverte tomme, for nytt forsøk ved neste kjøring av bokmerket
  if (path === '/ext/issues/retry-empty' && m === 'POST') {
    const b = await h.readBody(req, 2e5);
    const ids = (Array.isArray(b.trips) ? b.trips : []).filter((t) => /^\d{1,9}$/.test(String(t))).slice(0, 5000);
    const st = ids.length ? ids.map((t) => db.prepare('UPDATE ext_flights SET track_saved = 0 WHERE owner = ? AND id = ? AND track_saved = -1').bind(me.id, 'fl-' + t))
      : [db.prepare('UPDATE ext_flights SET track_saved = 0 WHERE owner = ? AND track_saved = -1').bind(me.id)];
    for (let i = 0; i < st.length; i += 100) await db.batch(st.slice(i, i + 100));
    return h.json({ ok: true });
  }
  let r = path.match(/^\/ext\/pilots\/(fl-\d{1,9})\/(merge|unmerge|refetch)$/);
  if (r && m === 'POST') {
    const from = await db.prepare('SELECT id, merged_into FROM ext_pilots WHERE owner = ? AND id = ?').bind(me.id, r[1]).first();
    if (!from) return h.err(404, 'Ukjent pilot');
    if (r[2] === 'refetch') {
      // Hele turlista (også sammenslåtte kontoer) hentes på nytt ved neste kjøring av bokmerket
      await db.prepare('UPDATE ext_pilots SET full_at = NULL WHERE owner = ?1 AND (id = ?2 OR merged_into = ?2)').bind(me.id, r[1]).run();
      return h.json({ ok: true });
    }
    if (r[2] === 'unmerge') {
      // Skiller ut piloten igjen. Turene hentes på nytt fra pilotsiden ved neste kjøring av bokmerket.
      await db.prepare('UPDATE ext_pilots SET merged_into = NULL, full_at = NULL, updated_at = ? WHERE owner = ? AND id = ?').bind(Date.now(), me.id, r[1]).run();
      return h.json({ ok: true });
    }
    const b = await h.readBody(req, 1000);
    const into = await db.prepare('SELECT id FROM ext_pilots WHERE owner = ? AND id = ? AND merged_into IS NULL').bind(me.id, String(b.into || '')).first();
    if (!into || into.id === from.id) return h.err(400, 'Ugyldig pilot å slå sammen med');
    const now = Date.now();
    await db.batch([
      db.prepare('UPDATE ext_pilots SET merged_into = ?1, updated_at = ?2 WHERE owner = ?3 AND (id = ?4 OR merged_into = ?4)').bind(into.id, now, me.id, from.id),
      db.prepare('UPDATE ext_flights SET pilot_id = ?1, updated_at = ?2 WHERE owner = ?3 AND pilot_id = ?4').bind(into.id, now, me.id, from.id),
      staleSums(db, me.id, into.id), staleSums(db, me.id, from.id),
    ]);
    return h.json({ ok: true });
  }
  // Eieren av siden kan gi en klubbpilots turer til brukeren til piloten (linked_user). Det er en kopi: eieren beholder
  // sine, og brukeren importerer selv de turene han vil ha (GET /ext/shared). user: null tar det tilbake.
  r = path.match(/^\/ext\/pilots\/(fl-\d{1,9})\/link$/);
  if (r && m === 'PUT') {
    if (!isOwner) return h.err(403, 'Bare eieren av siden');
    const b = await h.readBody(req, 1000);
    // En bruker som har logget inn. Tilganger som ikke er tatt i bruk («inv:»), finnes ikke lenger: tilgang gis i Konto.
    const user = b.user == null || b.user === '' ? null : String(b.user);
    if (user && (user === me.id || !(await main.prepare('SELECT 1 AS x FROM users WHERE id = ?').bind(user).first()))) return h.err(400, 'Ukjent bruker');
    const u = await db.prepare('UPDATE ext_pilots SET linked_user = ?1, updated_at = ?2 WHERE owner = ?3 AND id = ?4 AND merged_into IS NULL').bind(user, Date.now(), me.id, r[1]).run();
    if (!u.meta?.changes && !u.changes) return h.err(404, 'Ukjent pilot');
    return h.json({ ok: true });
  }
  // Turene andre har hentet fra kilden og gitt til meg: bare pilotene som er knyttet til meg, og bare det som
  // er lagret om turene (ingen kommentarer). Sporene hentes med /ext/shared/tracks.
  if (path === '/ext/shared' && m === 'GET') {
    const { results } = await db.prepare(`SELECT p.owner, p.id, p.name FROM ext_pilots p
      WHERE p.linked_user IN (SELECT value FROM json_each(?2)) AND p.merged_into IS NULL AND p.owner != ?1 ORDER BY p.updated_at`).bind(me.id, await invitesOf(main, me.id)).all();
    const names = new Map((await main.prepare('SELECT id, full_name, name FROM users WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify([...new Set(results.map((p) => p.owner))])).all()).results.map((u) => [u.id, u]));
    const shares = [];
    for (const p0 of results) {
      const u = names.get(p0.owner) || {}, p = { ...p0, full_name: u.full_name, owner_name: u.name };
      const fl = (await db.prepare('SELECT date, time, data, track_saved FROM ext_flights WHERE owner = ? AND pilot_id = ? AND copy_of IS NULL ORDER BY date, time').bind(p.owner, p.id).all()).results;
      shares.push({ from: p.owner, pilotId: p.id, fromName: p.full_name || p.owner_name || 'Ukjent', pilot: p.name,
        flights: fl.map((x) => { const d = JSON.parse(x.data); delete d.p0; return { ...d, date: x.date, time: x.time, hasTrack: x.track_saved === 1 }; }) });
    }
    return h.json({ shares });
  }
  // Sporene til turer som er gitt til meg, i samme form som /ext/tracks
  if (path === '/ext/shared/tracks' && m === 'GET') {
    const from = String(url.searchParams.get('from') || '');
    const ids = [...new Set((url.searchParams.get('ids') || '').split(','))].filter((x) => /^\d{1,9}$/.test(x));
    if (!ids.length || ids.length > MAX_BATCH) return h.err(400, `Mellom 1 og ${MAX_BATCH} turer`);
    const { results } = await db.prepare(`SELECT f.id FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE f.owner = ?1 AND p.linked_user IN (SELECT value FROM json_each(?4)) AND p.owner != ?2 AND f.track_saved = 1 AND f.id IN (SELECT value FROM json_each(?3))`)
      .bind(from, me.id, JSON.stringify(ids.map((x) => 'fl-' + x)), await invitesOf(main, me.id)).all();
    const ok = results.map((x) => x.id.slice(3));
    const texts = await Promise.all(ok.map(async (id) => { return getText(env.TRACKS, `x/${from}/${id}`); }));
    const body = ok.map((id, i) => (texts[i] == null ? '' : `${id}\n${texts[i].replaceAll('\0', '')}\0`)).join('');
    return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
  r = path.match(/^\/ext\/pilots\/(fl-\d{1,9})$/);
  if (r && m === 'PUT') {
    const b = await h.readBody(req, 1000);
    await db.prepare('UPDATE ext_pilots SET hidden = ?1, updated_at = ?2 WHERE owner = ?3 AND id = ?4').bind(b.hidden ? 1 : 0, Date.now(), me.id, r[1]).run();
    return h.json({ ok: true });
  }
  if (r && m === 'DELETE') {
    // Fjerner piloten med alle turer og spor (f.eks. når piloten ber om det). Loggen får bare id-en, ikke navnet.
    note(req, r[1]);
    const { results } = await db.prepare('SELECT id FROM ext_flights WHERE owner = ? AND pilot_id = ? AND track_saved = 1').bind(me.id, r[1]).all();
    const keys = results.map((x) => `x/${me.id}/${x.id.slice(3)}`);
    for (let i = 0; i < keys.length; i += 500) await env.TRACKS.delete(keys.slice(i, i + 500));
    // Sammenslåtte kontoer for samme pilot slettes og sperres også
    const ids = [r[1], ...(await db.prepare('SELECT id FROM ext_pilots WHERE owner = ? AND merged_into = ?').bind(me.id, r[1]).all()).results.map((x) => x.id)];
    // Rådataene fra kilden først (src/extsync.js), mens de sammenslåtte pilotene fortsatt kan slås opp
    await forgetRaw(env, me.id, ids);
    // Bildene på turene (src/extphotos.js)
    const withPhoto = (await db.prepare(`SELECT x.id FROM ext_photos x JOIN ext_flights f ON f.owner = x.owner AND f.id = x.id WHERE x.owner = ?1 AND f.pilot_id = ?2`).bind(me.id, r[1]).all()).results.map((x) => x.id);
    await forgetPhotos(env, db, me.id, withPhoto);
    await db.batch([
      db.prepare('DELETE FROM ext_track_stats WHERE owner = ?1 AND id IN (SELECT id FROM ext_flights WHERE owner = ?1 AND pilot_id = ?2)').bind(me.id, r[1]),
      db.prepare('DELETE FROM ext_flights WHERE owner = ? AND pilot_id = ?').bind(me.id, r[1]),
      db.prepare('DELETE FROM ext_pilot_sites WHERE owner = ? AND pilot_id = ?').bind(me.id, r[1]),
      ...ids.flatMap((id) => [db.prepare('DELETE FROM ext_pilots WHERE owner = ? AND id = ?').bind(me.id, id),
        db.prepare('DELETE FROM ext_pilot_clubs WHERE owner = ? AND pilot_id = ?').bind(me.id, id),
        db.prepare('INSERT OR IGNORE INTO ext_blocked (owner, id) VALUES (?, ?)').bind(me.id, id)]),
    ]);
    return h.json({ ok: true, tracks: keys.length });
  }
  if (path === '/ext/blocked' && m === 'GET') {
    const { results } = await db.prepare('SELECT id FROM ext_blocked WHERE owner = ?').bind(me.id).all();
    return h.json({ blocked: results.map((x) => x.id) });
  }
  r = path.match(/^\/ext\/blocked\/(fl-\d{1,9})$/);
  if (r && m === 'DELETE') { await db.prepare('DELETE FROM ext_blocked WHERE owner = ? AND id = ?').bind(me.id, r[1]).run(); return h.json({ ok: true }); }
  if (path === '/ext/import' && m === 'POST') {
    const b = await h.readBody(req, 3e6);
    return h.json({ ok: true, saved: await importExt(db, me.id, Array.isArray(b.pilots) ? b.pilots.filter(Boolean) : [], Array.isArray(b.flights) ? b.flights.slice(0, 2000).filter(Boolean) : []) });
  }
  // Startstedene klubbturene bruker, som verken finnes i flystedsdatabasen eller er slått opp uten koordinater.
  // Bokmerket slår dem opp én og én, og svaret lagres med PUT /ext/sites/:id.
  if (path === '/ext/missing-sites' && m === 'GET') {
    await sums();
    const { results: used } = await db.prepare(`SELECT start_id AS sid, MAX(country_id) AS cid, MAX(name) AS name FROM ext_pilot_sites
      WHERE owner = ?1 GROUP BY start_id HAVING cid IS NOT NULL`).bind(me.id).all();
    // Så de som verken er i registeret eller foreslått av meg
    const { results: left } = used.length ? await main.prepare(`SELECT x.value AS sid FROM json_each(?2) x
      WHERE NOT EXISTS (SELECT 1 FROM fl_sites s WHERE s.start_id = x.value) AND NOT EXISTS (SELECT 1 FROM fl_nocoord n WHERE n.start_id = x.value)
        AND NOT EXISTS (SELECT 1 FROM fl_suggestions g WHERE g.key = 's' || x.value AND g.kind IN ('site', 'nocoord') AND g.updated_by = ?1)`)
      .bind(me.id, JSON.stringify(used.map((x) => x.sid))).all() : { results: [] };
    const keep = new Set(left.map((x) => x.sid)), results = used.filter((x) => keep.has(x.sid)).slice(0, 5000);
    return h.json({ sites: results.filter((r) => /^\d{1,9}$/.test(r.sid) && /^\d{1,5}$/.test(r.cid)).map((r) => ({ startId: r.sid, countryId: r.cid, name: r.name || null })) });
  }
  // Posisjon for startsteder uten koordinater, fra sporene (estimateSites over). Appen kaller igjen så lenge left er sann.
  if (path === '/ext/sites/estimate' && m === 'POST') return h.json(await estimateSites(env, db, me.id, isOwner));
  const rs = path.match(/^\/ext\/sites\/(\d{1,9})$/);
  if (rs && m === 'PUT') {
    const b = await h.readBody(req, 20000);
    const cid = /^\d{1,5}$/.test(String(b.countryId || '')) ? String(b.countryId) : null;
    if (!cid) return h.err(400, 'Mangler land');
    const name = String(b.name || '').slice(0, 120) || `startsted ${rs[1]}`;
    const coord = (v, lim) => (v !== null && v !== '' && Number.isFinite(+v) && Math.abs(+v) <= lim ? +v : null);
    const lat = coord(b.lat, 90), lon = coord(b.lon, 180), ele = coord(b.ele, 9000), now = Date.now();
    const hasCoords = !(lat == null || lon == null || (lat === 0 && lon === 0));
    const site = { key: 's' + rs[1], startId: rs[1], countryId: cid, name, lat, lon, ele: ele == null ? null : Math.round(ele), descr: String(b.description || '').slice(0, 2000) };
    // Andre enn eieren endrer ikke registeret. Et startsted som mangler der, blir et forslag til eieren.
    if (!isOwner) {
      const known = await main.prepare(`SELECT (SELECT COUNT(*) FROM fl_sites WHERE start_id = ?1) AS s, (SELECT COUNT(*) FROM fl_nocoord WHERE start_id = ?1) AS n`).bind(rs[1]).first();
      if (known.s || known.n) return h.json({ ok: true, coords: !!known.s, suggested: false });
      const { key, startId, countryId, ...data } = site;
      const n = await suggest(main, me.id, [{ key, kind: hasCoords ? 'site' : 'nocoord', startId, countryId, data: hasCoords ? data : { name } }]);
      return h.json({ ok: true, coords: hasCoords, suggested: n > 0 });
    }
    if (!hasCoords) {
      await main.prepare(`INSERT INTO fl_nocoord (start_id, country_id, name, checked_at) VALUES (?1, ?2, ?3, ?4)
        ON CONFLICT(start_id) DO UPDATE SET country_id = ?2, name = ?3, checked_at = ?4`).bind(rs[1], cid, name, now).run();
      return h.json({ ok: true, coords: false });
    }
    await main.batch([siteStmt(main, site, me.id, true), main.prepare('DELETE FROM fl_nocoord WHERE start_id = ?').bind(rs[1])]);
    return h.json({ ok: true, coords: true });
  }
  // Flysteder for klubbpilotene: per startsted hos kilden, med turer, starter, piloter, timer, siste tur og posisjon
  // (flystedsdatabasen, ellers anslaget fra sporene). ?club=<id> eller ?pilot=<id>. Uten filter: alle synlige klubbpiloter.
  // POST /ext/site-stats { year?, exclude: [tur-ID hos kilden] }: det samme, uten turene som alt er i Flylogg (Kart: «Alle
  // turer» teller hver tur én gang). Høyst 20 000 ID-er.
  const post = path === '/ext/site-stats' && m === 'POST' ? await h.readBody(req, 4e5) : null;
  if (post && !Array.isArray(post.exclude ?? [])) return h.err(400, 'exclude må være en liste');
  if (path === '/ext/site-stats' && (m === 'GET' || post)) {
    const q = post ? new URLSearchParams(/^\d{4}$/.test(String(post.year || '')) ? { year: String(post.year) } : {}) : url.searchParams;
    const skip = post ? [...new Set((post.exclude || []).slice(0, 20000).map((x) => String(x).replace(/^fl-/, '')).filter((x) => /^[A-Za-z0-9_]{1,40}$/.test(x)).map((x) => 'fl-' + x))] : [];
    const args = [me.id];
    let where = 'f.owner = ?1';
    if (/^\d{1,6}$/.test(q.get('club') || '')) { args.push(q.get('club')); where += ` AND p.hidden = 0 AND p.scope IS NULL AND p.id IN ${IN_CLUB(args.length)}`; }
    else if (ID.test(q.get('pilot') || '')) { args.push(q.get('pilot')); where += ` AND f.pilot_id = ?${args.length}`; }
    else where += ' AND p.hidden = 0 AND p.scope IS NULL';
    // ?year=: bare turene det året («2024-00-00», ukjent måned og dag, hører også til 2024)
    const yr = q.get('year');
    if (/^\d{4}$/.test(yr || '')) { args.push(yr + '-', +yr + 1 + '-'); where += ` AND f.date >= ?${args.length - 1} AND f.date < ?${args.length}`; }
    if (skip.length) { args.push(JSON.stringify(skip)); where += ` AND f.id NOT IN (SELECT value FROM json_each(?${args.length}))`; }
    where += viewSeen(me);
    // Per tur når året er valgt eller noen turer skal holdes utenfor, ellers fra summene per pilot og startsted
    const byYear = /^\d{4}$/.test(yr || '') || skip.length > 0;
    if (!byYear) await sums();
    const { results } = await db.prepare(!byYear ? `SELECT f.start_id AS sid, MAX(f.country_id) AS cid, MAX(f.name) AS name, SUM(f.n) AS n, SUM(f.starts) AS starts,
      COUNT(*) AS pilots, SUM(f.sec) AS sec, MAX(f.last) AS last FROM ext_pilot_sites f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE ${where} GROUP BY f.start_id` : `SELECT f.start_id AS sid, MAX(f.country_id) AS cid,
      MAX(f.takeoff) AS name, COUNT(*) AS n, SUM(COALESCE(f.starts, 1)) AS starts,
      COUNT(DISTINCT f.pilot_id) AS pilots, SUM(COALESCE(${SEC_SQL}, 0)) AS sec,
      MAX(CASE WHEN f.date NOT LIKE '%-00%' THEN f.date END) AS last
      FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE ${where} AND f.copy_of IS NULL AND f.start_id IS NOT NULL GROUP BY sid`).bind(...args).all();
    const sids = results.map((r) => r.sid).filter((x) => /^\d{1,9}$/.test(x)), pos = {};
    // Ett oppslag per tabell. Anslaget fra sporene brukes bare der flystedsdatabasen mangler posisjon.
    // Egne forslag som eieren ikke har sett ennå, brukes bare når registeret mangler posisjon
    (await main.prepare(`SELECT start_id, json_extract(data, '$.lat') AS lat, json_extract(data, '$.lon') AS lon, kind FROM fl_suggestions
      WHERE updated_by = ?1 AND kind IN ('site', 'estimate') AND start_id IN (SELECT value FROM json_each(?2))`).bind(me.id, JSON.stringify(sids)).all())
      .results.forEach((r) => { if (r.lat != null) pos[r.start_id] = [r.lat, r.lon, r.kind === 'estimate']; });
    for (const table of ['fl_nocoord', 'fl_sites']) {
      (await main.prepare(`SELECT start_id, MIN(lat) AS lat, MIN(lon) AS lon FROM ${table} WHERE lat IS NOT NULL AND start_id IN (SELECT value FROM json_each(?1)) GROUP BY start_id`)
        .bind(JSON.stringify(sids)).all()).results.forEach((r) => { pos[r.start_id] = [r.lat, r.lon, table === 'fl_nocoord']; });
    }
    return h.json({ sites: results.filter((r) => /^\d{1,9}$/.test(r.sid)).map((r) => ({ startId: r.sid, countryId: r.cid, name: r.name, n: r.n, starts: r.starts, pilots: r.pilots,
      sec: r.sec, last: r.last, lat: pos[r.sid]?.[0] ?? null, lon: pos[r.sid]?.[1] ?? null, fromTracks: !!pos[r.sid]?.[2],
      url: extLink('start', { id: r.sid, country: r.cid }) })) });
  }
  // Bildene på turene (src/extphotos.js)
  const phr = await photoRoutes(path, m, req, env, url, me, h, db);
  if (phr) return phr;
  if (path === '/ext/missing-tracks' && m === 'GET') {
    // Klubbpilotene først (scope IS NULL), nyeste først, deretter piloter utenfor klubbene. To oppslag som begge følger
    // indeksen ext_flights_missing og stopper ved grensen, i stedet for én sortering av alle turene som mangler spor.
    const q = (club, n) => db.prepare(`SELECT f.id FROM ext_flights f INDEXED BY ext_flights_missing LEFT JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE f.owner = ?1 AND f.has_track = 1 AND f.track_saved = 0 AND (p.id IS NOT NULL AND p.scope IS NULL) = ?2 ORDER BY f.date DESC LIMIT ?3`).bind(me.id, club ? 1 : 0, n).all();
    const first = (await q(true, 20000)).results;
    const rest = first.length < 20000 ? (await q(false, 20000 - first.length)).results : [];
    return h.json({ trips: [...first, ...rest].map((x) => x.id.slice(3)) });
  }
  // Kompakt liste med tidspunkt for klubbturene (synlige piloter) nær turene dine, for å finne hvem som var i lufta samtidig.
  // flights: [dato, lat, lon, startsted hos kilden] per tur, der posisjonen eller startstedet kan være null. Svaret har
  // bare turer samme dag, fra samme startsted eller innen 25 km (appen avgjør til slutt).
  if (path === '/ext/times' && m === 'POST') {
    const b = await h.readBody(req, 2e6);
    const num = (v, max) => typeof v === 'number' && Math.abs(v) <= max;
    const own = (Array.isArray(b.flights) ? b.flights : []).slice(0, 20000).filter((x) => Array.isArray(x) && /^\d{4}-\d{2}-\d{2}$/.test(x[0]) && !/-00/.test(x[0]))
      .map(([date, lat, lon, sid]) => ({ date, pos: num(lat, 90) && num(lon, 180) ? [lat, lon] : null, sid: /^\d{1,9}$/.test(String(sid ?? '')) ? String(sid) : null }));
    if (!own.length) return h.json({ times: [], sites: {} });
    // Posisjonene: flystedsdatabasen, og ellers anslaget fra sporene
    const pos = new Map();
    for (const t of ['fl_nocoord', 'fl_sites']) {
      (await main.prepare(`SELECT start_id, MIN(lat) AS lat, MIN(lon) AS lon FROM ${t} WHERE lat IS NOT NULL AND start_id IS NOT NULL GROUP BY start_id`).all())
        .results.forEach((r) => pos.set(r.start_id, [r.lat, r.lon]));
    }
    const near = (p, q) => { const y = Math.abs(p[0] - q[0]); if (y > 0.25) return false; const x = Math.abs(p[1] - q[1]);
      return Math.hypot(y, Math.min(x, 360 - x) * Math.cos((p[0] * Math.PI) / 180)) * 111.32 <= 26; };
    // Startstedene som teller for hver dag. Samme sted regnes ut én gang.
    const memo = new Map(), days = new Map();
    for (const o of own) {
      const p = o.pos || pos.get(o.sid) || null, key = (p || []).join() + '|' + o.sid;
      if (!memo.has(key)) {
        const l = p ? [...pos].filter(([, q]) => near(p, q)).map(([id]) => id) : [];
        if (o.sid) l.push(o.sid);
        memo.set(key, l);
      }
      if (!days.has(o.date)) days.set(o.date, new Set());
      const d = days.get(o.date); memo.get(key).forEach((x) => d.add(x));
    }
    // Ett oppslag i indeksen (owner, startsted, dato) per dag og startsted
    const pairs = [...days].flatMap(([d, l]) => [...l].map((x) => [d, x]));
    const { results } = await db.prepare(`SELECT f.id, f.date, f.time, f.sec AS sec, f.takeoff AS takeoff, p.name,
      d.value ->> 1 AS start_id
      FROM json_each(?2) d CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = d.value ->> 1 AND f.date = d.value ->> 0
      JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id WHERE p.hidden = 0 AND f.copy_of IS NULL${viewSeen(me)}`).bind(me.id, JSON.stringify(pairs)).all();
    const sites = {};
    own.forEach((o) => { if (o.sid && pos.has(o.sid)) sites[o.sid] = pos.get(o.sid); });
    return h.json({ times: results.map((x) => { const p = pos.get(x.start_id) || []; return [x.id.slice(3), x.date, x.time || '', x.sec || 0, x.name, x.takeoff || '', x.start_id, p[0] ?? null, p[1] ?? null]; }), sites });
  }
  // Dager med lagrede klubbspor (synlige piloter), til kalenderen i dagsvisningen
  if (path === '/ext/days' && m === 'GET') {
    // Hele oppslaget gjøres i indeksen ext_flights_saved. Kopiene er få og trekkes fra med sin egen indeks. Den må nevnes ved
    // navn (INDEXED BY): ellers velger databasen datoindeksen på grunn av GROUP BY, og leser alle klubbturene.
    const seen = `AND pilot_id NOT IN (SELECT id FROM ext_pilots WHERE owner = ?1 AND (hidden = 1${me.extViewer ? ' OR linked_user IS NOT NULL' : ''})) GROUP BY date`;
    const [all, copies] = (await Promise.all([db.prepare(`SELECT date, COUNT(*) AS n FROM ext_flights WHERE owner = ?1 AND track_saved = 1 AND date NOT LIKE '%-00%' ${seen}`).bind(me.id).all(),
      db.prepare(`SELECT date, COUNT(*) AS n FROM ext_flights INDEXED BY ext_flights_copies WHERE owner = ?1 AND copy_of IS NOT NULL AND track_saved = 1 ${seen}`).bind(me.id).all()])).map((x) => x.results);
    const extra = new Map(copies.map((x) => [x.date, x.n]));
    return h.json({ days: all.map((x) => [x.date, x.n - (extra.get(x.date) || 0)]) });
  }
  if (path === '/ext/flights' && m === 'GET') {
    const q = url.searchParams, args = [me.id];
    // Med en klubb: pilotene først, så turene til hver av dem (CROSS JOIN låser rekkefølgen). Ellers leses alle klubbturene.
    // Indeksen må nevnes ved navn: med datoer i utvalget velger databasen ellers datoindeksen, og leser alles turer for hver pilot.
    // ?start=: turene fra startstedene hos kilden (høyst 20, kommaskilt), til siden for et flysted. Startstedene først
    // (CROSS JOIN), så indeksen på startsted brukes: med «start_id IN (…)» valgte databasen uten statistikk datoindeksen og
    // leste alle klubbturene for hvert kall (31.12.2026: 770 000 rader per kall, og klubbdatabasen ble overbelastet).
    const starts = (q.get('start') || '').split(',').filter((x) => /^\d{1,9}$/.test(x)).slice(0, 20);
    const bySite = starts.length && !ID.test(q.get('pilot') || '') && !q.get('trip');
    if (bySite) args.push(JSON.stringify(starts));
    const from = bySite ? 'json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = j.value JOIN ext_pilots p'
      : /^\d{1,6}$/.test(q.get('club') || '') && !ID.test(q.get('pilot') || '') && !q.get('trip') ? 'ext_pilots p CROSS JOIN ext_flights f INDEXED BY ext_flights_pilot_date' : 'ext_flights f JOIN ext_pilots p';
    // track_sec: flytiden fra analysen av sporet, bare for turer der kilden mangler den
    let sql = `SELECT f.*, p.name AS pilot_name, p.hidden AS hidden, p.fl_club AS fl_club, CASE WHEN COALESCE(f.sec, 0) = 0 THEN ${SEC_SQL} END AS track_sec`;
    const body = ` FROM ${from} ON p.owner = f.owner AND p.id = f.pilot_id WHERE f.owner = ?1`;
    sql += body; const head = sql.length - body.length;
    if (/^\d{1,6}$/.test(q.get('club') || '')) { args.push(q.get('club')); sql += ` AND p.id IN ${IN_CLUB(args.length)}`; }
    if (ID.test(q.get('pilot') || '')) { args.push(q.get('pilot')); sql += ` AND f.pilot_id = ?${args.length}`; }
    if (starts.length && !bySite) { args.push(JSON.stringify(starts)); sql += ` AND f.start_id IN (SELECT value FROM json_each(?${args.length}))`; }
    if (/^\d{1,9}$/.test(q.get('trip') || '')) { args.push('fl-' + q.get('trip')); sql += ` AND f.id = ?${args.length}`; } else sql += ' AND f.copy_of IS NULL'; // en kopi åpnes bare med sin egen adresse
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('date') || '')) { args.push(q.get('date')); sql += ` AND f.date = ?${args.length}`; }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '')) { args.push(q.get('from')); sql += ` AND f.date >= ?${args.length}`; }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '')) { args.push(q.get('to')); sql += ` AND f.date <= ?${args.length}`; }
    if (q.get('hidden') !== '1' || me.extViewer) sql += ' AND p.hidden = 0';
    sql += viewSeen(me);
    if (q.get('all') !== '1') sql += ' AND p.scope IS NULL'; // all=1: også piloter utenfor klubben (samtidige turer, åpne en tur)
    // ?totals=1 med ?start=: tallene for alle turene fra startstedene (antall, piloter, flytid og den lengste), ikke bare
    // for de som kommer i lista, så en stor startplass ikke får feil rekord (indeksen ext_flights_site)
    const totals = starts.length && q.get('totals') === '1' && !q.get('trip')
      ? db.prepare(`WITH t AS (SELECT f.id, f.pilot_id, f.km, p.name AS pilot_name, ${SEC_SQL} AS s${sql.slice(head)})
          SELECT (SELECT COUNT(*) FROM t) AS n, (SELECT COUNT(DISTINCT pilot_id) FROM t) AS pilots, (SELECT COALESCE(SUM(s), 0) FROM t) AS sec,
            (SELECT json_object('id', id, 'km', km, 'pilot', pilot_name) FROM t WHERE km > 0 ORDER BY km DESC LIMIT 1) AS best`).bind(...args).first()
      : null;
    const limit = int(q.get('limit') || 5000, 5000, 1, 20000);
    sql += ` ORDER BY f.date DESC, f.time DESC LIMIT ${limit}`;
    const [{ results }, clubs, tot] = await Promise.all([db.prepare(sql).bind(...args).all(), clubNames(db, me.id), totals]);
    // Én tur: om bildet er hentet, og målene, så tursiden kan vise det (src/extphotos.js)
    const pics = q.get('trip') ? await savedPhotos(db, me.id, results.filter((x) => x.data.includes('"photo":true')).map((x) => x.id)) : new Map();
    return h.json({ ...(tot ? { totals: { flights: tot.n, pilots: tot.pilots, sec: tot.sec, best: tot.best ? JSON.parse(tot.best) : null } } : {}),
      ...(results.length === limit ? { limited: limit } : {}),
      flights: results.map((x) => ({ id: x.id, pilotId: x.pilot_id, pilot: x.pilot_name, club: clubOf(clubs, x.fl_club)?.short || null, hidden: !!x.hidden, trackSaved: x.track_saved === 1, ...JSON.parse(x.data),
      ...(x.track_sec > 0 ? { durationSec: x.track_sec, durationFrom: 'spor' } : {}),
      // Lagret: målene. Kilden hadde ikke noe bilde likevel: photoNone.
      ...(pics.get(x.id)?.state === 1 ? { photoSaved: { w: pics.get(x.id).w, h: pics.get(x.id).h } } : pics.get(x.id)?.state === -1 ? { photoNone: true } : {}),
      quality: x.quality ?? null, flags: [...(x.quality == null ? [] : flagsOf(x.quality)), ...(x.track_sec > 0 ? ['durFromTrack'] : [])],
      url: extLink('trip', { id: x.id.slice(3) }) })) });
  }
  // Mange spor i ett svar, så en travel dag ikke krever én forespørsel per pilot. Teksten komprimeres av Cloudflare
  // (KML-typen gjør ikke det). Hvert spor er «tur-id», linjeskift og KML, avsluttet med NUL, som ikke finnes i XML.
  if (path === '/ext/tracks' && m === 'GET') {
    const ids = [...new Set((url.searchParams.get('ids') || '').split(','))].filter((x) => /^\d{1,9}$/.test(x));
    if (!ids.length || ids.length > MAX_BATCH) return h.err(400, `Mellom 1 og ${MAX_BATCH} turer`);
    if (me.extViewer) { const ok = await viewable(db, me, ids); ids.splice(0, ids.length, ...ids.filter((id) => ok.has(id))); }
    const texts = await Promise.all(ids.map(async (id) => { return getText(env.TRACKS, `x/${me.id}/${id}`); }));
    const body = ids.map((id, i) => (texts[i] == null ? '' : `${id}\n${texts[i].replaceAll('\0', '')}\0`)).join('');
    return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  }
  r = path.match(/^\/ext\/tracks\/(\d{1,9})$/);
  if (r && m === 'PUT') {
    const b = await h.readBody(req, 16e6);
    const row = await db.prepare('SELECT id FROM ext_flights WHERE owner = ? AND id = ?').bind(me.id, 'fl-' + r[1]).first();
    if (!row) return h.err(404, 'Ukjent tur');
    return h.json({ ok: true, empty: !(await saveExtTrack(env, me.id, r[1], b.kml, db)) });
  }
  if (r && m === 'GET') {
    if (me.extViewer && !(await viewable(db, me, [r[1]])).has(r[1])) return h.err(404, 'Ingen spor');
    const o = await env.TRACKS.get(`x/${me.id}/${r[1]}`);
    if (!o) return h.err(404, 'Ingen spor');
    // Ren tekst: appen tolker KML-en selv, og Cloudflare komprimerer teksten (KML-typen gjør den ikke det med)
    return new Response(await objText(o), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  }
  return null;
}
