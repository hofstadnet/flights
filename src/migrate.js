// Versjonerte migreringer: steg som skal kjøres én gang per database, i rekkefølge, og som er for tunge eller for
// varige til skjemaet (beslutning 0020). Skjemaet (SCHEMAS i src/worker.js og extSchema) lager tabeller og kolonner og
// kjøres hver gang koden endres. Det som står her, kjøres én gang og noteres i tabellen «migrations» i databasen.
//
// Regler for et nytt steg:
// - Legg det sist i lista for databasen det gjelder, med en ny id (dato og et kort navn). Endre aldri et steg som er
//   kjørt i drift: lag et nytt.
// - Steget må tåle å kjøres på nytt (IF NOT EXISTS, addColumn), fordi det kan stoppe halvveis, og testene tømmer tabellene.
// - heavy: steget leser hele tabeller (nye indekser på ext_flights, utfylling av data). Det kjøres bare av den faste
//   jobben «migrate» (scheduled i src/worker.js), aldri i en forespørsel, så ingen venter på det. Spørringene må derfor
//   virke, bare saktere, før steget er kjørt. Lette steg kjøres sammen med skjemaet, før forespørselen.
// - Ingen steg skriver om eller sletter data som ikke kan lages på nytt. Sletting av tabeller i drift krever eierens ja.
// - breaks: steget sletter eller endrer noe som eldre kode bruker (en tabell, en kolonne). Hvert steg med DROP eller RENAME
//   må si breaks: true eller false (testen i tests/unit/migrate.test.mjs stopper et steg uten). Antallet steg med
//   breaks: true er SCHEMA_LEVEL, og hver versjon publiseres med taggen schema-<nivå> (ci.yml). En rollback, for hånd
//   eller etter en røyktest som feilet, tar bare i bruk en versjon med minst dagens nivå (scripts/rollback-check.mjs).
//   Eldre versjoner uten tagg må være laget etter LEGACY_FLOOR. Gjør en endring som bryter, i flere leveranser når det går:
//   først ny kode som tåler begge, så steget som sletter det gamle.

/** Stegene for hoveddatabasen (DB). */
export const MAIN = [
  {
    // De gamle klubbtabellene i hoveddatabasen etter flyttingen til EXT_DB (beslutning 0014). Eieren sa ja 25.12.2026,
    // etter at den første hele sikkerhetskopien av EXT_DB var kontrollert mot den. Bare når klubbdataene er flyttet
    // (app_kv «ext:db» = ext), så lokalt og i testene, der de ligger i DB, skjer ingenting. Skjemaet kan lage tomme
    // tabeller med samme navn igjen. De brukes ikke etter flyttingen.
    id: '2026-12-25-slett-gamle-klubbtabeller',
    heavy: true,
    breaks: true, // versjoner fra før flyttingen leser klubbtabellene i DB
    run: async (db) => {
      const mode = await db.prepare(`SELECT value FROM app_kv WHERE key = 'ext:db'`).first();
      if (!mode || JSON.parse(mode.value).mode !== 'ext') return;
      for (const t of ['ext_track_stats', 'ext_pilot_sites', 'ext_start_scans', 'ext_blocked', 'ext_sync', 'ext_clubs', 'ext_pilots', 'ext_flights']) {
        await db.prepare(`DROP TABLE IF EXISTS ${t}`).run();
      }
    },
  },
  {
    // Som steget over, for klubbene til pilotene (ext_pilot_clubs), som kom etter at steget over var kjørt
    id: '2026-12-26-slett-gamle-klubbmedlemskap',
    breaks: false, // ingen versjon leser ext_pilot_clubs i DB etter flyttingen, og eldre versjoner kjenner ikke tabellen
    run: async (db) => {
      const mode = await db.prepare(`SELECT value FROM app_kv WHERE key = 'ext:db'`).first();
      if (mode && JSON.parse(mode.value).mode === 'ext') await db.prepare('DROP TABLE IF EXISTS ext_pilot_clubs').run();
    },
  },
  {
    // Tokener uten utløp (valget «Uten utløp» ble fjernet 27.12.2026) får utløp ett år fram
    id: '2026-12-27-tokener-far-utlop',
    run: async (db) => {
      const at = Date.parse('2027-12-27T00:00:00Z');
      try { await db.prepare('UPDATE api_tokens SET expires_at = ?1 WHERE expires_at IS NULL').bind(at).run(); } catch (e) {
        if (!/no such table/i.test(String(e?.message))) throw e;
      }
    },
  },
];

/** Stegene for databasen med klubbdataene (EXT_DB, eller DB før flyttingen og lokalt). */
export const EXT = [
  {
    // Startstedet som kolonne (FLIGHT_COLUMNS i src/ext.js): turene fra et startsted en dag (/ext/times, kartet over
    // startsteder). Erstatter indeksen på uttrykket, som spørringene ikke bruker lenger.
    id: '2026-12-24-startsted-kolonne',
    heavy: true,
    breaks: false, // bare en indeks som spørringene ikke bruker lenger; eldre kode virker, bare saktere
    run: async (db) => {
      await db.prepare('CREATE INDEX IF NOT EXISTS ext_flights_site ON ext_flights (owner, start_id, date)').run();
      await db.prepare('DROP INDEX IF EXISTS ext_flights_start').run();
    },
  },
  {
    // Flytiden fra analysen av sporet der kilden mangler den (SEC_SQL i src/quality.js): pilotene med slike turer som
    // ble analysert før dette, regnes ut på nytt. Sporflaggene (sums.qt) fylles av den faste jobben for summene.
    id: '2026-12-24-flytid-fra-spor',
    heavy: true,
    run: async (db) => {
      await db.prepare(`UPDATE ext_pilots SET sums = NULL WHERE sums IS NOT NULL AND (owner, id) IN
        (SELECT f.owner, f.pilot_id FROM ext_track_stats s CROSS JOIN ext_flights f ON f.owner = s.owner AND f.id = s.id
          WHERE COALESCE(f.sec, 0) = 0 AND json_extract(s.data, '$.dur') > 0)`).run();
    },
  },
  {
    // En pilot kan høre til flere klubber (ext_pilot_clubs i src/ext.js). Klubben hver pilot har i dag (fl_club), blir
    // første medlemskap. De andre klubbene kommer med neste kjøring av bokmerket, som alt henter medlemslista til hver klubb.
    id: '2026-12-26-piloter-i-flere-klubber',
    heavy: true,
    run: async (db) => {
      await db.prepare(`INSERT INTO ext_pilot_clubs (owner, pilot_id, club_id, seen) SELECT owner, id, fl_club, ?1 FROM ext_pilots
        WHERE fl_club IS NOT NULL AND scope IS NULL ON CONFLICT(owner, pilot_id, club_id) DO NOTHING`).bind(Date.now()).run();
    },
  },
  {
    // Kopier med samme spor men andre tall hos kilden (markTrackCopies i src/ext.js): pilotene som har slike turer fra før,
    // regnes ut på nytt av den faste jobben for summene, som merker kopiene. Eieren sa ja 28.12.2026.
    id: '2026-12-28-kopier-med-samme-spor',
    heavy: true,
    run: async (db) => {
      await db.prepare(`UPDATE ext_pilots SET sums = NULL WHERE sums IS NOT NULL AND (owner, id) IN
        (SELECT f.owner, f.pilot_id FROM ext_track_stats s CROSS JOIN ext_flights f ON f.owner = s.owner AND f.id = s.id
          WHERE f.copy_of IS NULL AND f.has_track = 1 AND json_extract(s.data, '$.dur') > 0
          GROUP BY f.owner, f.pilot_id, f.date, json_extract(s.data, '$.dur'), json_extract(s.data, '$.to'), json_extract(s.data, '$.ld') HAVING COUNT(*) > 1)`).run();
    },
  },
];

/** Nivået på skjemaet: hvor mange steg som har slettet noe eldre kode bruker. Versjonene publiseres med taggen
 *  schema-<nivå>, og en rollback tar bare i bruk en versjon med minst dette nivået (scripts/rollback-check.mjs). */
export const SCHEMA_LEVEL = [...MAIN, ...EXT].filter((s) => s.breaks === true).length;
/** Versjoner uten tagg (publisert før 28.12.2026) må være laget etter dette: da ble klubbtabellene slettet i DB. */
export const LEGACY_FLOOR = '2026-12-25T00:00:00Z';
/** Nivået versjonene uten tagg kjenner. Er SCHEMA_LEVEL høyere, kan ingen av dem tas i bruk igjen. */
export const LEGACY_LEVEL = 1;

const table = (db) => db.prepare('CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, at INTEGER, ms INTEGER)').run();

/**
 * Kjører stegene i `list` som ikke er kjørt i `db`, i rekkefølge. Uten `heavy` stopper den ved første tunge steg som
 * gjenstår, så rekkefølgen holder. Gir id-ene som ble kjørt nå, og hvor mange som gjenstår.
 */
export async function migrate(db, list, { heavy = false, clock = Date.now } = {}) {
  if (!list.length) return { ran: [], left: 0 };
  await table(db);
  const done = new Set((await db.prepare('SELECT id FROM migrations').all()).results.map((r) => r.id));
  const ran = [];
  for (const step of list) {
    if (done.has(step.id)) continue;
    if (step.heavy && !heavy) break;
    const t = clock();
    await step.run(db);
    await db.prepare('INSERT INTO migrations (id, at, ms) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO NOTHING').bind(step.id, t, clock() - t).run();
    ran.push(step.id);
  }
  return { ran, left: list.filter((s) => !done.has(s.id) && !ran.includes(s.id)).length };
}

/** Om alle stegene er kjørt. Ett oppslag, til Status. */
export async function pending(db, list) {
  if (!list.length) return 0;
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM migrations WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(list.map((s) => s.id))).first()
    .catch((e) => { if (/no such table/i.test(String(e && e.message))) return { n: 0 }; throw e; });
  return list.length - r.n;
}
