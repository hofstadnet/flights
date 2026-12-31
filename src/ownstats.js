// Omregningen av egne turer på serveren (beslutning 0043). Når analysen endres (STATS_VERSION i public/js/summary.js),
// regner den faste jobben «ownstats» om tallene på turene med spor, noen om gangen hvert minutt, med den samme koden som
// nettleseren bruker ved import (public/js/parsers.js, analysis.js og summary.js). Nettleseren venter ikke på den og
// regner ikke om selv: turene viser de gamle tallene til de nye er lagret.
//
// Hvor langt den har kommet, ligger i app_kv («os:cursor», turens id), så den fortsetter der den slapp. Når alle er gått
// gjennom, står «os:done» med versjonen og tiden, og jobben gjør ingenting før versjonen endres eller det har gått et
// døgn (da tar den en ny runde for turer som er lagret med en eldre versjon siden, for eksempel fra en gammel fane).
// Et spor som ikke kan leses, hoppes over og prøves igjen i neste runde. Tallene sjekkes mot sporet som ved lagring
// (capFlight i src/trackcheck.js), og turen lagres bare hvis ingen har endret den imens.
import './browserglobals.js';
import '../public/js/parsers.js';
import '../public/js/analysis.js';
import '../public/js/summary.js';
import { readTrack } from './tracktext.js';
import { trackKeyOf } from './trackkey.js';
import { capFlight, sumOf, trackSummary } from './trackcheck.js';

const { Parsers, Analysis, Summary } = globalThis;
export const V = Summary.STATS_VERSION;
// Høyst så mange turer per kjøring, og så lang tid (veggklokke) før den stopper og tar resten neste minutt. Analysen er
// det meste av tiden, så veggklokka er omtrent CPU-tida. Kjøringen deler CPU-grensen med klubbsporene (src/trackstats.js).
export const PER_RUN = 30, BUDGET = 12e3;
const DAY = 864e5;
// Turer med spor og en eldre analyse (eller ingen). Fra hoveddatabasen, ikke klubbdatabasen.
const OLD = "json_extract(data, '$.track') IS NOT NULL AND COALESCE(json_extract(data, '$.stats.v'), 0) < ?1";

const kvGet = async (db, k) => (await db.prepare('SELECT value FROM app_kv WHERE key = ?').bind(k).first())?.value ?? null;
const kvSet = (db, k, v) => db.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(k, String(v)).run();

/** Nøkkeltallene for ett spor, med høydekilden og forskyvningen piloten har valgt på turen. Kaster når sporet ikke kan leses. */
export function summarizeTrack(name, text, f = {}) {
  return Summary.summarize(Analysis.analyze(Parsers.parse(name, text), { altSource: f.altSource, baroOffset: f.baroOffset }));
}

/** Hvor mange turer med spor som venter på ny analyse (til framdriften på Status). */
export async function ownStatsLeft(db) {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM flights WHERE ${OLD}`).bind(V).first())?.n ?? 0;
}

/** Den faste jobben. Svarer med en kort tekst til Status. */
export async function ownStatsJob(env, { perRun = PER_RUN, budget = BUDGET, clock = Date.now } = {}) {
  const db = env.DB, t0 = clock(), stop = t0 + budget;
  const done = await kvGet(db, 'os:done');
  if (done) {
    const [v, at] = done.split(':').map(Number);
    if (v === V && t0 - at < DAY) return 'ingen turer å regne om';
  }
  // Markøren er «versjon:id». Er versjonen endret siden, starter runden fra begynnelsen.
  const saved = (await kvGet(db, 'os:cursor')) || '', sep = saved.indexOf(':');
  let cursor = sep > 0 && Number(saved.slice(0, sep)) === V ? saved.slice(sep + 1) : '';
  const { results } = await db.prepare(`SELECT id, owner, updated_at, data FROM flights WHERE id > ?2 AND ${OLD} ORDER BY id LIMIT ?3`).bind(V, cursor, perRun).all();
  let n = 0, skipped = 0, changed = 0, seen = 0;
  for (const row of results) {
    if (clock() > stop) break;
    cursor = row.id; seen++;
    try {
      const f = JSON.parse(row.data);
      // Sporet turen peker på (versjonen i track.v, beslutning 0044)
      const obj = await env.TRACKS.get(trackKeyOf(row.id, f));
      // Et spor som mangler eller tilhører en annen, røres ikke (samme regel som når sporet hentes)
      if (!obj || (obj.customMetadata?.owner && obj.customMetadata.owner !== row.owner)) { skipped++; continue; }
      const name = obj.customMetadata?.name || f.track?.file || row.id, { text } = await readTrack(obj);
      f.stats = summarizeTrack(name, text, f);
      const capped = capFlight(f, sumOf(obj.customMetadata?.sum) || trackSummary(name, text));
      if (capped.length) f.capped = capped; else delete f.capped;
      // Ny versjon på turen, så nettleserne henter den på nytt. Er turen endret imens, vinner den endringen, og turen
      // tas i neste runde.
      const rev = Math.max(clock(), (row.updated_at || 0) + 1);
      const res = await db.prepare('UPDATE flights SET data = ?2, updated_at = ?3 WHERE id = ?1 AND COALESCE(updated_at, 0) = ?4')
        .bind(row.id, JSON.stringify(f), rev, row.updated_at || 0).run();
      if (res.meta?.changes) n++; else changed++;
    } catch { skipped++; /* sporet kan ikke leses: prøves igjen i neste runde */ }
  }
  // Kom den til slutten av lista, er runden ferdig
  if (results.length < perRun && seen === results.length) {
    await kvSet(db, 'os:done', `${V}:${t0}`);
    await kvSet(db, 'os:cursor', '');
    return n || skipped || changed ? `${n} turer regnet om, runden er ferdig${skipped ? ` (${skipped} hoppet over)` : ''}${changed ? ` (${changed} endret imens)` : ''}` : 'ingen turer å regne om';
  }
  await kvSet(db, 'os:cursor', `${V}:${cursor}`);
  return `${n} turer regnet om${skipped ? `, ${skipped} hoppet over` : ''}${changed ? `, ${changed} endret imens` : ''}`;
}
