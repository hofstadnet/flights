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

// Spor uten tur: en import lagrer sporet (t/<id>/<v>) før turen. Feiler lagringen av en ny tur for godt (nettet borte,
// fanen lukket), finnes det ingen tur med id-en, og ingen ny lagring eller sletting rydder den. Den faste jobben
// «orphans» (én gang i døgnet) sletter slike spor når de er eldre enn ORPHAN_MS (godt over PENDING_MS i
// src/trackkey.js), bare når de er merket med en eier, og når det verken finnes en tur eller et slettemerke med id-en.
// Høyst ORPHAN_PAGES sider per kjøring; markøren i app_kv «orphans:cursor» tar resten neste døgn.
export const ORPHAN_MS = 2 * 864e5, ORPHAN_PAGES = 5;
const ORPHAN_CURSOR = 'orphans:cursor';

export async function sweepOrphans(env, { now = Date.now(), pages = ORPHAN_PAGES } = {}) {
  const db = env.DB;
  let cursor = (await db.prepare('SELECT value FROM app_kv WHERE key = ?').bind(ORPHAN_CURSOR).first())?.value || undefined;
  let seen = 0, gone = 0, done = false;
  for (let i = 0; i < pages; i++) {
    const page = await env.TRACKS.list({ prefix: 't/', include: ['customMetadata'], cursor, limit: 1000 });
    seen += page.objects.length;
    const cand = page.objects.filter((o) => o.customMetadata?.owner && o.uploaded != null && now - new Date(o.uploaded).getTime() > ORPHAN_MS);
    const idOf = (k) => k.split('/')[1];
    const ids = [...new Set(cand.map((o) => idOf(o.key)).filter(Boolean))];
    if (ids.length) {
      const { results } = await db.prepare(`SELECT id FROM flights WHERE id IN (SELECT value FROM json_each(?1))
        UNION SELECT substr(key, ${TRASH.length + 1}) FROM app_kv WHERE key IN (SELECT ?2 || value FROM json_each(?1))`)
        .bind(JSON.stringify(ids), TRASH).all();
      const kept = new Set(results.map((r) => r.id));
      const del = cand.filter((o) => !kept.has(idOf(o.key))).map((o) => o.key);
      if (del.length) { await env.TRACKS.delete(del); gone += del.length; }
    }
    if (!page.truncated) { done = true; break; }
    cursor = page.cursor;
  }
  if (done) await db.prepare('DELETE FROM app_kv WHERE key = ?').bind(ORPHAN_CURSOR).run();
  else await db.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(ORPHAN_CURSOR, cursor).run();
  return { seen, gone, done };
}
