// Hvor sporet til en egen tur ligger i R2. Nye spor lagres som en egen versjon (t/<id>/<v>), og turen peker på den med
// track.v. Turen og versjonen den peker på, byttes i samme lagring av turen, så en avbrutt import etterlater enten hele
// den gamle eller hele den nye (Codex F04). Turer fra før versjonene har sporet i t/<id>.
export const TRACK_V = /^[A-Za-z0-9_-]{1,40}$/;
export const validV = (v) => typeof v === 'string' && TRACK_V.test(v);
export const trackKey = (id, v) => (validV(v) ? `t/${id}/${v}` : `t/${id}`);
/** Nøkkelen til sporet turen peker på nå. f: turen (data fra databasen, objekt eller JSON-tekst). */
export function trackKeyOf(id, f) {
  let v = null;
  try { v = (typeof f === 'string' ? JSON.parse(f) : f)?.track?.v; } catch { /* ugyldig data gir det gamle stedet */ }
  return trackKey(id, v);
}

// En versjon som ikke er tatt i bruk ennå, kan høre til en import som pågår i en annen fane. Den ryddes først etter en time.
export const PENDING_MS = 3600e3;

/**
 * Rydder sporene til en tur som turen ikke peker på lenger: den gamle versjonen etter et bytte (prev), og versjoner som
 * ble liggende etter en avbrutt import (eldre enn PENDING_MS). keep: nøkkelen turen peker på (null rydder alt, når turen
 * er slettet). Bare spor merket med samme eier slettes, og t/<id> fra før versjonene uten eier når turen er eierens.
 * orphan: det finnes ingen tur, så også t/<id> må være merket med eieren.
 */
export async function sweepTracks(bucket, id, owner, keep, { prev = null, now = Date.now(), orphan = false } = {}) {
  const gone = [];
  const old = (o) => keep == null || o.key === prev || (o.uploaded != null && now - new Date(o.uploaded).getTime() > PENDING_MS);
  const legacy = await bucket.head(`t/${id}`);
  if (legacy && `t/${id}` !== keep && (keep == null || prev === `t/${id}`) && (legacy.customMetadata?.owner === owner || (!orphan && !legacy.customMetadata?.owner))) gone.push(`t/${id}`);
  for (let cursor; ;) {
    const page = await bucket.list({ prefix: `t/${id}/`, include: ['customMetadata'], cursor });
    for (const o of page.objects) if (o.key !== keep && o.customMetadata?.owner === owner && old(o)) gone.push(o.key);
    if (!page.truncated) break;
    cursor = page.cursor;
  }
  if (gone.length) await bucket.delete(gone);
  return gone.length;
}
