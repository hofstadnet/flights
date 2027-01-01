// Klubbdataene i egen database (beslutning 0014). Tabellene ext_* flyttes fra DB til EXT_DB én gang, av den faste
// jobben «move» (hvert minutt), og så leses og skrives de bare der.
//
// Tilstanden står i app_kv «ext:db» i DB:
//   ingen      klubbdataene ligger i DB (også lokalt og i testene, der jobben ikke kjører)
//   moving     kopieres nå. Lesing fra DB, og alt som endrer klubbdata, svarer 503 til kopien er ferdig.
//   ext        flyttet. Alt går til EXT_DB. Tabellene i DB blir liggende til de slettes i en egen endring.
//   failed     antallet rader stemte ikke etter kopieringen. Alt går til DB som før, og jobben melder feilen.
// Workerne husker tilstanden i 10 sekunder, og en fast jobb som startet før, kan gå i inntil 15 minutter. Jobben venter
// derfor 16 minutter etter «moving» før den kopierer, så ingen skriver til DB lenger. Etter «ext» kan en Worker i noen sekunder ennå lese fra DB, som ikke er endret.
// Angre før tabellene i DB er slettet: slett app_kv «ext:db» i DB.
import { extSchema } from './ext.js';
import { syncSchema } from './extsync.js';
import { generated } from './db.js';

const KEY = 'ext:db';
// Tabellene med primærnøkkelen, som kopien går gjennom i rekkefølge
export const EXT_TABLES = {
  ext_pilots: ['owner', 'id'], ext_flights: ['owner', 'id'], ext_blocked: ['owner', 'id'], ext_pilot_sites: ['owner', 'pilot_id', 'start_id'],
  ext_sync: ['owner'], ext_start_scans: ['owner', 'start_id', 'date'], ext_clubs: ['owner', 'id'], ext_track_stats: ['owner', 'id'],
  ext_pilot_clubs: ['owner', 'pilot_id', 'club_id'], ext_photos: ['owner', 'id'],
};
const COL = /^[a-z_][a-z0-9_]*$/;

// Bare en tabell som mangler (helt ny database), gir «ingen tilstand». Andre feil kastes videre: en tilstand som ikke
// kunne leses, må aldri tolkes som at flyttingen ikke er gjort.
async function read(db) {
  const r = await db.prepare('SELECT value FROM app_kv WHERE key = ?').bind(KEY).first()
    .catch((e) => { if (/no such table/i.test(String(e && e.message))) return null; throw e; });
  return r ? JSON.parse(r.value) : null;
}
const write = (db, s) => db.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(KEY, JSON.stringify(s)).run();

let memo = null;
/** Databasen for klubbdataene nå, og om de er under flytting (da skal ingenting endres). */
export async function extDb(env, now = Date.now()) {
  if (!env.EXT_DB) return { db: env.DB, moving: false };
  if (!memo || now - memo.at > 10e3) {
    try { memo = { at: now, s: await read(env.DB) }; } catch (e) { if (!memo) throw e; } // kunne ikke lese: den forrige gjelder litt til
  }
  const mode = memo.s?.mode;
  return { db: mode === 'ext' ? env.EXT_DB : env.DB, moving: mode === 'moving' };
}
export const forgetExtDb = () => { memo = null; };

/** Tabellene i EXT_DB. Kjøres før kopien og ved hver skjemaendring, så nye kolonner kommer med. */
export async function extDbSchema(db) {
  await extSchema(db);
  await syncSchema(db);
}

// Gir opp etter så mange feil på rad, eller så lang tid, og går tilbake til DB, så klubbdataene ikke er låst
const MAX_ERRORS = 5, MAX_MS = 2 * 36e5;
// Ventetiden før kopien: en fast jobb kan gå i 15 minutter, og en som startet før «moving», kan skrive til DB så lenge
const SETTLE = 16 * 60e3;
// Høyst så mange tegn JSON per setning, godt under grensen for én verdi i databasen
const MAX_JSON = 400e3;
// Pilotene har summer og måneder som JSON og leses færre om gangen
const PAGE = { ext_pilots: 100 };

const exists = async (db, t) => !!(await db.prepare(`SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?`).bind(t).first());
const count = async (db, t) => ((await exists(db, t)) ? (await db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first()).n : 0);

/**
 * Ett steg av flyttingen: starter, venter, kopierer så mange rader som rekker innen `budget` ms, eller kontrollerer og
 * bytter. Svarer med en kort tekst om hva som ble gjort.
 */
export async function moveStep(env, { budget = 40e3, rows = 1000, clock = Date.now } = {}) {
  if (!env.EXT_DB) return null;
  let s = await read(env.DB);
  if (s?.mode === 'ext') return null;
  if (s?.mode === 'failed') throw new Error(s.error);
  const t0 = clock();
  if (!s) { await write(env.DB, { mode: 'moving', since: t0, at: 0, after: null, n: {} }); forgetExtDb(); return 'startet'; }
  if (t0 - s.since < SETTLE) return 'venter';
  // Én kopi om gangen: en kjøring som har skrevet tilstanden det siste minuttet, holder på ennå
  if (s.lock && t0 - s.lock < 90e3) return 'i gang';
  const fail = async (error) => { await write(env.DB, { ...s, mode: 'failed', error, lock: null }); forgetExtDb(); throw new Error(error); };
  if (t0 - s.since > MAX_MS) return fail('Flyttingen stoppet: brukte mer enn to timer');
  try { return await copy(env, s, t0, budget, rows, clock, fail); } catch (e) {
    if (/^Flyttingen stoppet/.test(e.message)) throw e;
    s.errors = (s.errors || 0) + 1;
    if (s.errors >= MAX_ERRORS) return fail(`Flyttingen stoppet etter ${MAX_ERRORS} feil: ${String(e.message).slice(0, 100)}`);
    await write(env.DB, { ...s, lock: null });
    throw e;
  }
}

async function copy(env, s, t0, budget, rows, clock, fail) {
  if (!s.schema) { await extDbSchema(env.EXT_DB); s.schema = true; }
  const names = Object.keys(EXT_TABLES);
  // Minst én side per kjøring, så flyttingen alltid kommer videre
  for (let one = true; s.at < names.length && (one || clock() - t0 < budget); one = false) {
    const t = names[s.at], pk = EXT_TABLES[t];
    if (!(await exists(env.DB, t))) { Object.assign(s, { at: s.at + 1, after: null }); continue; }
    // En tabell som ikke er i skjemaet for EXT_DB (for eksempel en ny), lages som i DB
    if (!(await exists(env.EXT_DB, t))) {
      const { sql } = await env.DB.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`).bind(t).first();
      await env.EXT_DB.prepare(sql).run();
    }
    // Kolonner som finnes i DB, men ikke i den nye tabellen (lagt til en gang og ikke i skjemaet lenger), tas med
    if (!s.after) {
      const info = async (db) => (await db.prepare(`SELECT name, type FROM pragma_table_info('${t}')`).all()).results;
      const have = new Set((await info(env.EXT_DB)).map((c) => c.name));
      for (const c of await info(env.DB)) if (!have.has(c.name) && COL.test(c.name)) await env.EXT_DB.prepare(`ALTER TABLE ${t} ADD COLUMN "${c.name}" ${/^[A-Z ]*$/i.test(c.type) ? c.type : ''}`).run();
    }
    const where = s.after ? `WHERE (${pk.join(', ')}) > (${pk.map(() => '?').join(', ')})` : '';
    const size = Math.min(rows, PAGE[t] || rows);
    const { results } = await env.DB.prepare(`SELECT * FROM ${t} ${where} ORDER BY ${pk.join(', ')} LIMIT ${size}`).bind(...(s.after || [])).all();
    if (results.length) {
      const gen = await generated(env.EXT_DB, t), cols = Object.keys(results[0]).filter((c) => COL.test(c) && !gen.has(c));
      const sql = `INSERT OR REPLACE INTO ${t} (${cols.map((c) => `"${c}"`).join(', ')}) SELECT ${cols.map((c) => `j.value ->> '$.${c}'`).join(', ')} FROM json_each(?1) j`;
      // Radene deles i setninger etter størrelsen på JSON-en, ikke antallet
      const st = [];
      let part = [], len = 0;
      for (const r of results) {
        const l = JSON.stringify(r).length;
        if (part.length && len + l > MAX_JSON) { st.push(env.EXT_DB.prepare(sql).bind(JSON.stringify(part))); part = []; len = 0; }
        part.push(r); len += l;
      }
      if (part.length) st.push(env.EXT_DB.prepare(sql).bind(JSON.stringify(part)));
      await env.EXT_DB.batch(st);
      s.n[t] = (s.n[t] || 0) + results.length;
      const last = results[results.length - 1];
      s.after = pk.map((c) => last[c]);
    }
    if (results.length < size) Object.assign(s, { at: s.at + 1, after: null });
    s.lock = clock();
    s.errors = 0;
    await write(env.DB, s);
  }
  if (s.at < names.length) { await write(env.DB, { ...s, lock: null }); return `kopiert ${Object.values(s.n).reduce((a, b) => a + b, 0)} rader`; }
  // Alt er kopiert, og ingenting er endret i DB imens: antallet rader skal være det samme i begge
  const off = [];
  for (const t of names) { const a = await count(env.DB, t), b = await count(env.EXT_DB, t); if (a !== b) off.push(`${t} ${a}/${b}`); }
  if (off.length) return fail(`Flyttingen stoppet, antallet stemmer ikke: ${off.join(', ')}`);
  await write(env.DB, { ...s, mode: 'ext', done: clock(), lock: null });
  forgetExtDb();
  return 'ferdig';
}
