// Kvalitetsflagg per klubbtur (gjennomgangen i desember 2026, oppgave 17). Ett heltall der hver bit sier noe om hvor
// sikre tallene på turen er. Det er en VIRTUAL generert kolonne (quality på ext_flights), regnet ut fra de andre
// kolonnene hver gang den leses, så den aldri blir gammel når en tur endres, og den tar ikke plass.
// Antallet turer med hvert flagg telles per pilot sammen med summene (ext_pilots.sums.q, src/ext.js), så Avvik kan vise
// tallene for alle turene uten å lese dem.

/** Flaggene: navn, bit og vilkåret i SQL. Nye flagg legges sist, så bitene for de gamle står. */
export const FLAGS = [
  ['track', 1, 'has_track = 1'], // kilden har spor
  ['saved', 2, 'track_saved = 1'], // sporet er lagret her
  ['noTrack', 4, 'track_saved = -1'], // kilden hadde ikke spor likevel
  ['dateFromTrack', 8, "json_extract(data, '$.dateFrom') = 'spor'"], // datoen hos kilden manglet og er tatt fra sporet
  ['dateUnknown', 16, "date LIKE '%-00%'"], // ukjent måned eller dag
  ['noTime', 32, "COALESCE(time, '') NOT GLOB '*[0-9]:[0-9][0-9]'"], // uten klokkeslett
  ['copy', 64, 'copy_of IS NOT NULL'], // samme tur er registrert flere ganger
  ['unknownClass', 128, "cls = 'ANNET'"], // ukjent klasse
  ['noSite', 256, 'start_id IS NULL'], // uten startsted hos kilden
  ['noDuration', 512, 'COALESCE(sec, 0) = 0'], // uten flytid
];
/** Uttrykket for kolonnen. Bruker kolonnene fra FLIGHT_COLUMNS (src/ext.js), så den må komme etter dem. */
export const QUALITY_SQL = FLAGS.map(([, bit, sql]) => `(CASE WHEN ${sql} THEN ${bit} ELSE 0 END)`).join(' + ');
/** Antallet turer med hvert flagg, som JSON-liste i samme rekkefølge som FLAGS, for turene i f. */
export const QUALITY_COUNTS = `json_array(${FLAGS.map(([, bit]) => `SUM((f.quality & ${bit}) != 0)`).join(', ')})`;

// Flagg som sammenligner kilden med analysen av sporet (ext_track_stats, src/extstats.js). De kan ikke være i kolonnen,
// som bare ser turen selv, så de telles for seg i sums.qt med f for turen og s for analysen (LEFT JOIN).
const DUR = "CAST(json_extract(s.data, '$.dur') AS INTEGER)";
export const TRACK_FLAGS = [
  ['durFromTrack', `COALESCE(f.sec, 0) = 0 AND ${DUR} BETWEEN 1 AND 172800`], // kilden mangler flytid: den er tatt fra sporet
  // Kilden og sporet er uenige om flytiden med mer enn 10 minutter og en firedel. Turer med flere starter er utelatt,
  // der er tiden hos kilden summen av alle.
  ['durDiff', `f.sec > 0 AND ${DUR} > 0 AND COALESCE(f.starts, 1) = 1 AND ABS(f.sec - ${DUR}) > MAX(600, f.sec / 4)`],
  ['trackUnread', "json_extract(s.data, '$.none') = 1"], // sporet er lagret, men kunne ikke analyseres
];
/** Antallet turer med hvert sporflagg, som JSON-liste i samme rekkefølge som TRACK_FLAGS, for turene i f og analysene i s. */
export const TRACK_COUNTS = `json_array(${TRACK_FLAGS.map(([, sql]) => `COALESCE(SUM(${sql}), 0)`).join(', ')})`;
/** Flytiden på en tur: fra kilden, ellers fra analysen av sporet. f er turen. */
// Flytid fra sporet over to døgn er en feil i sporet og brukes ikke.
export const SEC_SQL = `COALESCE(NULLIF(f.sec, 0), (SELECT CASE WHEN ${DUR} BETWEEN 1 AND 172800 THEN ${DUR} END FROM ext_track_stats s WHERE s.owner = f.owner AND s.id = f.id), f.sec)`;

/** Navnene på flaggene i et tall. */
export const flagsOf = (q) => FLAGS.filter(([, bit]) => (q & bit) !== 0).map(([name]) => name);

/** Summen av tellingene per pilot (sums.q), som { n, track: …, saved: … }. Piloter uten telling ennå er talt i missing. */
export function sumQuality(rows) {
  const out = { n: 0, missing: 0, ...Object.fromEntries([...FLAGS, ...TRACK_FLAGS].map(([name]) => [name, 0])) };
  for (const r of rows) {
    let s = null;
    try { s = r.sums ? JSON.parse(r.sums) : null; } catch { /* hopp over */ }
    if (!s || !Array.isArray(s.q)) { out.missing++; continue; }
    out.n += s.qn || 0;
    FLAGS.forEach(([name], i) => { out[name] += +s.q[i] || 0; });
    if (Array.isArray(s.qt)) TRACK_FLAGS.forEach(([name], i) => { out[name] += +s.qt[i] || 0; });
  }
  return out;
}

// Rekordene per vinge (høyest og raskest, sums.g i src/ext.js) bygger bare på spor som ser ut som en flytur. t er analysen
// av sporet (ext_track_stats). Grensene er satt etter tallene i drift 29.12.2026: over 35 m/s (126 km/h) bakkefart i ti
// sekunder eller 15 m/s stig er bil, fly eller feil i GPS-en, og et spor under fem minutter er ingen tur.
const TJ = (t, k) => `json_extract(${t}.data, '$.${k}')`;
export const TRACK_OK = (t) => `(${t}.v IS NOT NULL AND ${TJ(t, 'none')} IS NULL AND ${TJ(t, 'dur')} >= 300
  AND COALESCE(${TJ(t, 'speed')}, 0) <= 35 AND COALESCE(${TJ(t, 'climb')}, 0) <= 15)`;
/** Høyeste punkt i sporet (moh.), eller NULL. Over 8 000 moh. er feil i sporet. */
export const ALT_SQL = (t) => `(CASE WHEN ${TRACK_OK(t)} AND ${TJ(t, 'maxAlt')} BETWEEN 1 AND 8000 THEN CAST(ROUND(${TJ(t, 'maxAlt')}) AS INTEGER) END)`;
/**
 * Snittfarten over XC-distansen (km/t), eller NULL: minst 10 km, en halvtime og tre termikkbobler, så glidet fra
 * toppen og bilturer uten termikk ikke teller. Over 60 km/t er ikke trodd.
 */
export const FAST_SQL = (t) => `(CASE WHEN ${TRACK_OK(t)} AND ${TJ(t, 'xc.km')} >= 10 AND ${TJ(t, 'dur')} >= 1800 AND COALESCE(${TJ(t, 'nTh')}, 0) >= 3
  AND ${TJ(t, 'xc.km')} * 3600.0 / ${TJ(t, 'dur')} <= 60 THEN ROUND(${TJ(t, 'xc.km')} * 3600.0 / ${TJ(t, 'dur')}, 1) END)`;
