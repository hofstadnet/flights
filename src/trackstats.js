// Analysen av klubbsporene på serveren (beslutning 0027): den faste jobben «trackstats» går hvert minutt og analyserer
// noen spor om gangen med den samme koden som nettleseren (public/js/parsers.js, analysis.js og extstats.js), med samme
// versjon, så resultatet blir det samme uansett hvor det er regnet ut. Analysen i nettleseren (beslutning 0014) virker
// som før og kan gå samtidig: den som lagrer sist, skriver det samme.
//
// Rekkefølgen: først sporene fra startstedene i PRIORITY (de vi sammenligner med været), så alle de andre fra den nyeste
// datoen og bakover. Hvor langt den har kommet, ligger i app_kv («xs:cursor:<eier>»), så den fortsetter der den slapp.
// Når alle er gått gjennom, starter den på nytt fra toppen én gang i døgnet og tar det som er kommet til.
import './browserglobals.js';
import '../public/js/parsers.js';
import '../public/js/analysis.js';
import '../public/js/extstats.js';
import { getText } from './r2text.js';
import { saveStats } from './extstats.js';

const { Parsers, Analysis, ExtStats } = globalThis;
export const V = ExtStats.V;
// Startsteder hos kilden som tas først: Kråbøl, Harstad Sollifjellet og Bjerkvik
export const PRIORITY = ['359', '235', '1687'];
// Høyst så mange spor per kjøring (60 i minuttet er 3 600 i timen), og så lang tid (veggklokke) før den stopper og tar
// resten neste minutt. Målt i drift: om lag 55 ms CPU og 0,3 s veggklokke per spor (mest lesing fra R2).
export const PER_RUN = 60, BUDGET = 25e3;
const DAY = 864e5;

/** Analysen av ett spor (KML-tekst), eller { none: 1 } når det ikke kan leses. */
export function analyzeKml(id, kml) {
  try { if (kml) return ExtStats.summary(Analysis.analyze(Parsers.parse(id + '.kml', kml))); } catch { /* ødelagt spor */ }
  return { none: 1 };
}

const kvGet = async (db, k) => (await db.prepare('SELECT value FROM app_kv WHERE key = ?').bind(k).first())?.value ?? null;
const kvSet = (db, k, v) => db.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(k, String(v)).run();

// Spor som mangler analyse med denne versjonen: fra startstedene først (indeksen ext_flights_site når den finnes), så fra datoen i markøren
// og bakover (indeksen over lagrede spor). Rader på samme dato som allerede er analysert, hoppes over av LEFT JOIN.
async function todo(ext, owner, cursor, limit) {
  const miss = 'LEFT JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id';
  const p = await ext.prepare(`SELECT f.id, f.date FROM json_each(?3) n CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = n.value
    ${miss} WHERE f.track_saved = 1 AND (s.v IS NULL OR s.v < ?2) LIMIT ?4`).bind(owner, V, JSON.stringify(PRIORITY), limit).all();
  if (p.results.length) return { rows: p.results, prio: true };
  const r = await ext.prepare(`SELECT f.id, f.date FROM ext_flights f INDEXED BY ext_flights_saved ${miss}
    WHERE f.owner = ?1 AND f.track_saved = 1 AND f.date <= ?2 AND (s.v IS NULL OR s.v < ?3) ORDER BY f.date DESC LIMIT ?4`).bind(owner, cursor, V, limit).all();
  return { rows: r.results, prio: false };
}

/**
 * Den faste jobben. env.DB har markørene (app_kv), ext er databasen for klubbdataene. Svarer med en kort tekst til Status,
 * og lagrer tallene for kjøringen i app_kv «xs:last» (antall, veggklokke, byte lest), så farten kan måles.
 */
export async function trackStatsJob(env, ext, { perRun = PER_RUN, budget = BUDGET, clock = Date.now } = {}) {
  const t0 = clock(), stop = t0 + budget;
  const { results: owners } = await ext.prepare('SELECT DISTINCT owner FROM ext_pilots').all();
  let n = 0, bytes = 0, done = 0;
  for (const { owner } of owners) {
    if (n >= perRun || clock() > stop) break;
    const ck = 'xs:cursor:' + owner;
    let cursor = (await kvGet(env.DB, ck)) || '9999-12-31';
    if (cursor.startsWith('done:')) {
      if (t0 - Number(cursor.slice(5)) < DAY) { done++; continue; }
      cursor = '9999-12-31';
    }
    const { rows, prio } = await todo(ext, owner, cursor, perRun - n);
    if (!rows.length) { await kvSet(env.DB, ck, 'done:' + t0); done++; continue; }
    const out = [];
    for (const x of rows) {
      if (clock() > stop) break;
      const trip = x.id.slice(3), kml = await getText(env.TRACKS, `x/${owner}/${trip}`);
      // Klokka i Workers står stille mens koden regner, så bare veggklokka for hele kjøringen kan måles her
      out.push({ id: trip, s: analyzeKml(trip, kml) });
      bytes += kml ? kml.length : 0;
    }
    if (out.length) await saveStats(ext, owner, V, out);
    n += out.length;
    // Markøren flyttes bare for den vanlige gjennomgangen, til datoen for den eldste i omgangen
    if (!prio && out.length) await kvSet(env.DB, ck, rows[out.length - 1].date);
  }
  const wall = clock() - t0;
  await kvSet(env.DB, 'xs:last', JSON.stringify({ at: t0, n, wall, bytes }));
  if (!n) return done === owners.length ? 'ingen spor mangler analyse' : 'ingenting å gjøre nå';
  return `${n} spor analysert på ${Math.round(wall / 1000)} s`;
}
