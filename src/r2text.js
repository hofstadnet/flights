// Klubbsporene (R2 x/<eier>/<tur>) lagres komprimert med gzip, merket enc: gzip i metadata. KML krymper til omtrent en
// femdel, så lageret, sikkerhetskopien og kopieringen går raskere og koster mindre. Eldre spor uten merket leses som før,
// og gjøres om litt om gangen av den faste jobben «gzip» (compressOld under).
import { patient } from './ext.js';

const KML = 'application/vnd.google-earth.kml+xml; charset=utf-8';

async function gzip(text) {
  return new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
async function gunzip(buf) {
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

/** Lagrer teksten komprimert. */
export async function putText(bucket, key, text, contentType = KML) {
  await bucket.put(key, await gzip(text), { httpMetadata: { contentType }, customMetadata: { enc: 'gzip' } });
}

/** Teksten i et objekt fra R2, komprimert eller ikke. */
export async function objText(obj) {
  if (!obj) return null;
  return obj.customMetadata?.enc === 'gzip' ? gunzip(await obj.arrayBuffer()) : obj.text();
}
export async function getText(bucket, key) {
  return objText(await bucket.get(key));
}

// Den faste jobben: går gjennom x/ litt om gangen og komprimerer spor som ikke er det. Hvor den kom til, ligger i app_kv
// («gzip:cursor»), og når lista er gått gjennom, starter den ikke på nytt (gzip:done). Høyst PER_RUN spor per kjøring,
// så kjøringen holder seg godt under grensene for kall per kjøring også på gratisplanen. Når R2 svarer tregt, stopper den
// etter BUDGET, før fristen for jobben (DEADLINE i src/status.js), og tar resten neste gang.
const PER_RUN = 200, BUDGET = 150e3; // ms
export async function compressOld(env, perRun = PER_RUN, { budget = BUDGET, clock = Date.now } = {}) {
  const stop = clock() + budget;
  const db = env.DB;
  const get = async (k) => (await db.prepare('SELECT value FROM app_kv WHERE key = ?').bind(k).first())?.value ?? null;
  const set = (k, v) => patient(() => db.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(k, v).run());
  if (await get('gzip:done')) return { done: true };
  let cursor = (await get('gzip:cursor')) || undefined, n = 0, saved = 0;
  while (n < perRun) {
    const r = await env.TRACKS.list({ prefix: 'x/', cursor, limit: Math.min(1000, perRun * 5), include: ['customMetadata'] });
    for (const o of r.objects) {
      if (o.customMetadata?.enc === 'gzip') continue;
      const obj = await env.TRACKS.get(o.key);
      if (!obj || obj.customMetadata?.enc === 'gzip') continue;
      const text = await obj.text();
      await putText(env.TRACKS, o.key, text);
      saved += o.size; n++;
      if (n >= perRun || clock() >= stop) break;
    }
    // Neste kjøring begynner på neste side. Er sida ikke ferdig, tas resten av den med neste gang (komprimerte hoppes over).
    if (n >= perRun || clock() >= stop) break;
    if (!r.truncated) { await set('gzip:done', String(Date.now())); return { converted: n, done: true }; }
    cursor = r.cursor;
    await set('gzip:cursor', cursor);
  }
  return { converted: n, bytesBefore: saved };
}
