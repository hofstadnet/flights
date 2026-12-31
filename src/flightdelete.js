// Sletting av en egen tur (DELETE /api/flights/<id>), i tre steg som hvert kan avbrytes og fullføres senere (Codex F01):
//   1. I én transaksjon i D1: turen slettes, og et merke «trash:<id>» med eieren legges i app_kv. Er turen endret et annet
//      sted siden nettleseren leste den (X-Versjon), skjer ingenting.
//   2. Sporene i R2 slettes (alle versjoner, src/trackkey.js).
//   3. Merket fjernes.
// Feiler steg 1, står turen og sporet urørt. Feiler steg 2 eller 3, er turen borte for alle, og merket viser at sporene
// skal ryddes: et nytt forsøk på slettingen eller den faste jobben «trash» (finishDeletes) gjør resten. Hvert steg kan
// gjentas uten skade. Turen blir aldri stående uten spor.
import { sweepTracks } from './trackkey.js';

export const TRASH = 'trash:';
const trashKey = (id) => TRASH + id;

/**
 * Steg 1. base: versjonen fra X-Versjon (tekst), eller null for å slette uansett. Svarer { gone: true } når turen er
 * slettet og merket lagt inn, og { gone: false } når turen er endret eller slettet et annet sted.
 */
export async function removeFlight(db, id, owner, base) {
  const cond = 'id = ?1 AND owner = ?2 AND (?3 IS NULL OR COALESCE(updated_at, 0) = ?3)';
  const b = base == null ? null : Number(base);
  const [, del] = await db.batch([
    db.prepare(`INSERT INTO app_kv (key, value) SELECT ?4, ?5 WHERE EXISTS (SELECT 1 FROM flights WHERE ${cond})
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(id, owner, b, trashKey(id), JSON.stringify({ owner, at: Date.now() })),
    db.prepare(`DELETE FROM flights WHERE ${cond}`).bind(id, owner, b),
  ]);
  return { gone: !!del.meta?.changes };
}

/** Eieren i merket for turen, eller null når det ikke finnes noe merke. */
export async function trashOwner(db, id) {
  const row = await db.prepare('SELECT value FROM app_kv WHERE key = ?').bind(trashKey(id)).first();
  try { return row ? JSON.parse(row.value).owner || null : null; } catch { return null; }
}

/**
 * Steg 2 og 3. Sporene slettes som for en tur eierens (også t/<id> fra før versjonene uten eier), for merket viser at
 * turen var eierens. Merket fjernes bare når sporene er borte.
 */
export async function finishDelete(env, id, owner) {
  await sweepTracks(env.TRACKS, id, owner, null);
  await env.DB.prepare('DELETE FROM app_kv WHERE key = ?').bind(trashKey(id)).run();
}

/** Den faste jobben «trash»: fullfører slettinger som ble avbrutt etter steg 1. Svarer med antallet som er fullført. */
export async function finishDeletes(env, max = 50) {
  const { results } = await env.DB.prepare(`SELECT key, value FROM app_kv WHERE key >= ?1 AND key < ?2 ORDER BY key LIMIT ?3`)
    .bind(TRASH, TRASH.slice(0, -1) + String.fromCharCode(TRASH.charCodeAt(TRASH.length - 1) + 1), max).all();
  let done = 0;
  for (const r of results) {
    const id = r.key.slice(TRASH.length);
    let owner = null; try { owner = JSON.parse(r.value).owner; } catch { /* ugyldig merke */ }
    // Et merke uten eier kan ikke ryddes trygt: det fjernes, og sporene står (ingen tur peker på dem, og ingen kan hente dem)
    if (!owner) { await env.DB.prepare('DELETE FROM app_kv WHERE key = ?').bind(r.key).run(); continue; }
    // Er turen lagret på nytt med samme id, hører sporene til den nye turen
    if (await env.DB.prepare('SELECT 1 FROM flights WHERE id = ?').bind(id).first()) { await env.DB.prepare('DELETE FROM app_kv WHERE key = ?').bind(r.key).run(); continue; }
    try { await finishDelete(env, id, owner); done++; } catch { /* prøves igjen neste time */ }
  }
  return done;
}
