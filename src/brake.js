// Bremsen for de tunge jobbene mot klubbdatabasen. D1 stopper alle oppslag («overloaded») når den får for mye arbeid på ti
// sekunder, og da er det sidene og bokmerket som skal få databasen, ikke omregningene i bakgrunnen. 29.12.2026 regnet
// cron ut rekordene per vinge for alle pilotene på nytt hvert minutt mens databasen var overbelastet, i over en time.
//
// Når et oppslag eller en jobb møter en overbelastet database (noteOverload), står de tunge jobbene over i BRAKE_MS
// (braked). Tidspunktet ligger i minnet til Workeren, så løkkene i samme kjøring stopper straks (recentOverload), og i
// app_kv i hoveddatabasen («ext:brake»), så de neste kjøringene også venter. Hoveddatabasen er en annen enn klubbdatabasen
// og er ikke overbelastet når klubbdatabasen er det. Den skrives høyst én gang i minuttet.
export const BRAKE_MS = 15 * 60e3;
const KEY = 'ext:brake', WRITE_MS = 60e3;
let last = 0, written = 0;

/** Husker at databasen var overbelastet nå. db: hoveddatabasen (app_kv), eller ingen for bare minnet. Feiler aldri. */
export async function noteOverload(db, now = Date.now()) {
  last = Math.max(last, now);
  if (!db || now - written < WRITE_MS) return;
  written = now;
  try {
    await db.prepare(`INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2
      WHERE CAST(value AS INTEGER) < ?3`).bind(KEY, String(now), now).run();
  } catch { /* bremsen i minnet gjelder uansett */ }
}

/** Sant når denne Workeren har møtt en overbelastet database de siste BRAKE_MS. Uten oppslag, til løkkene. */
export const recentOverload = (now = Date.now()) => now - last < BRAKE_MS;

/**
 * Teksten jobben melder når den står over («venter: …»), eller null når den kan gå. Leser app_kv, så også overbelastning
 * sett av en annen kjøring teller. En feil ved lesingen bremser ikke.
 */
export async function braked(db, now = Date.now()) {
  let at = last;
  try {
    const row = db && await db.prepare('SELECT value FROM app_kv WHERE key = ?1').bind(KEY).first();
    if (row) at = Math.max(at, Number(row.value) || 0);
  } catch { /* en feil ved lesingen bremser ikke */ }
  const left = at + BRAKE_MS - now;
  return left > 0 ? `venter: klubbdatabasen var overbelastet for ${Math.round((now - at) / 60e3)} min siden` : null;
}

/**
 * Pausen etter en bolk som tok `ms`: tre ganger så lang, så jobben bruker høyst en firedel av databasen, og aldri over
 * `max`. En bolk som traff en overbelastet database, venter lengst.
 */
export const pace = (ms, max = 10e3) => (recentOverload() ? max : Math.min(max, Math.max(200, 3 * ms)));

// Til testene
export const resetBrake = () => { last = 0; written = 0; };
