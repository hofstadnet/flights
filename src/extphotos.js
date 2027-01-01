// Bildene piloten har lagt på en tur hos kilden (ett per tur). Kilden merker turen med et eget ikon i turlistene
// (PHOTO_ICON i src/extsync.js), og turen får data.photo = true. Bokmerket henter bildet i eierens nettleser, siden
// gjør to størrelser av det (public/js/app/photos.js), og Workeren lagrer dem uten metadata i R2. Serveren henter
// aldri noe fra kilden selv (beslutning 0004 og 0048).
//
//   ext_photos (klubbdatabasen): én rad per tur med bilde. state: 0 = ikke hentet, 1 = lagret, -1 = kilden hadde ikke
//     noe bilde likevel (hentes ikke igjen). w, h: målene på det store bildet. bytes: begge størrelsene til sammen.
//   R2 xp/<eier>/<tur>: stort (høyst 1600 px), xp/<eier>/<tur>.s: lite (høyst 480 px). Eget prefiks, så jobbene for
//     sporene i x/ (komprimering, sletting) aldri rører bildene.
//
// Bildene har samme tilgang som turen: eieren, og den som har klubbturene fra Konto (viewSeen i src/extview.js).
import { cleanImage, imageTypeOf } from './metaclean.js';
import { readBytes } from './body.js';
import { viewSeen } from './extview.js';
import { PHOTO_ICON } from './extsync.js';
import { objText } from './r2text.js';

const MAX_BYTES = 2_000_000; // per størrelse, etter at siden har gjort bildet mindre
export const PHOTO_MISSING = 400; // så mange bilder bokmerket høyst henter per kjøring, nyeste først
const key = (owner, trip, small) => `xp/${owner}/${trip}${small ? '.s' : ''}`;

export async function photoSchema(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS ext_photos (owner TEXT NOT NULL, id TEXT NOT NULL, state INTEGER NOT NULL DEFAULT 0,
    w INTEGER, h INTEGER, bytes INTEGER, updated_at INTEGER, PRIMARY KEY (owner, id)) WITHOUT ROWID`).run();
}

/** Setningene som merker turene med bilde som «ikke hentet». En tur som alt er merket, skrives ikke. */
export const notePhotos = (db, owner, tripIds, now = Date.now()) => tripIds.map((t) => db.prepare(`INSERT INTO ext_photos (owner, id, state, updated_at)
  VALUES (?1, ?2, 0, ?3) ON CONFLICT(owner, id) DO NOTHING`).bind(owner, 'fl-' + t, now));

/** Sletter bildene til turene (id-ene fl-<tur>) i R2 og i tabellen. */
export async function forgetPhotos(env, db, owner, ids) {
  for (let i = 0; i < ids.length; i += 250) {
    const part = ids.slice(i, i + 250);
    if (env.TRACKS) await env.TRACKS.delete(part.flatMap((id) => [key(owner, id.slice(3)), key(owner, id.slice(3), true)]));
    await db.prepare('DELETE FROM ext_photos WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2))').bind(owner, JSON.stringify(part)).run();
  }
}

/** Bildene til turene (id-ene fl-<tur>): Map(id → { state, w, h }). */
export async function savedPhotos(db, owner, ids) {
  if (!ids.length) return new Map();
  const { results } = await db.prepare('SELECT id, state, w, h FROM ext_photos WHERE owner = ?1 AND id IN (SELECT value FROM json_each(?2))')
    .bind(owner, JSON.stringify(ids)).all();
  return new Map(results.map((r) => [r.id, { state: r.state, w: r.w, h: r.h }]));
}

const int = (v, lo, hi) => (Number.isInteger(+v) && +v >= lo && +v <= hi ? +v : null);
const imgResponse = (obj) => new Response(obj.body, { headers: {
  'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
  // Bare noen får se bildene: nettleseren tar vare på dem en stund, men ingen delte mellomlagre
  'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline',
} });

export async function photoRoutes(path, m, req, env, url, me, h, db) {
  if (path === '/ext/missing-photos' && m === 'GET') {
    // Turene med bilde som ikke er hentet, nyeste først. Tabellen har bare turer med bilde (noen titusen), så sorteringen er liten.
    const { results } = await db.prepare(`SELECT p.id FROM ext_photos p JOIN ext_flights f ON f.owner = p.owner AND f.id = p.id
      WHERE p.owner = ?1 AND p.state = 0 ORDER BY f.date DESC LIMIT ?2`).bind(me.id, PHOTO_MISSING).all();
    return h.json({ trips: results.map((r) => r.id.slice(3)) });
  }
  const r = path.match(/^\/ext\/photos\/(\d{1,9})(\.s)?$/);
  if (!r) return null;
  const id = 'fl-' + r[1], small = !!r[2];
  if (m === 'GET') {
    const ok = await db.prepare(`SELECT 1 AS x FROM ext_photos x JOIN ext_flights f ON f.owner = x.owner AND f.id = x.id JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
      WHERE x.owner = ?1 AND x.id = ?2 AND x.state = 1${viewSeen(me)}`).bind(me.id, id).first();
    const obj = ok && env.TRACKS ? await env.TRACKS.get(key(me.id, r[1], small)) : null;
    return obj ? imgResponse(obj) : h.err(404, 'Ikke noe bilde');
  }
  if (m !== 'PUT') return null;
  // Bare turer som er merket med bilde. ?none=1: kilden hadde ikke noe bilde likevel.
  const row = await db.prepare('SELECT state FROM ext_photos WHERE owner = ?1 AND id = ?2').bind(me.id, id).first();
  if (!row) return h.err(404, 'Turen har ikke noe bilde');
  if (url.searchParams.get('none') === '1') {
    await db.prepare('UPDATE ext_photos SET state = -1, updated_at = ?3 WHERE owner = ?1 AND id = ?2').bind(me.id, id, Date.now()).run();
    return h.json({ ok: true, state: -1 });
  }
  const buf = await readBytes(req, MAX_BYTES, 'Bildet er for stort');
  if (!imageTypeOf(buf)) return h.err(415, 'Bare JPEG, PNG og WebP');
  // Siden har tegnet bildet på nytt (uten metadata), men det vaskes her også, så ingenting annet enn pikslene lagres
  const img = cleanImage(buf);
  if (!img) return h.err(415, 'Bildet kunne ikke leses');
  await env.TRACKS.put(key(me.id, r[1], small), img.bytes, { httpMetadata: { contentType: img.type } });
  // Det lille bildet lagres først. Turen regnes som lagret når det store er på plass.
  if (!small) {
    const w = int(url.searchParams.get('w'), 1, 4000), hh = int(url.searchParams.get('h'), 1, 4000);
    const smallObj = await env.TRACKS.head(key(me.id, r[1], true));
    await db.prepare('UPDATE ext_photos SET state = 1, w = ?3, h = ?4, bytes = ?5, updated_at = ?6 WHERE owner = ?1 AND id = ?2')
      .bind(me.id, id, w, hh, img.bytes.byteLength + (smallObj?.size || 0), Date.now()).run();
  }
  return h.json({ ok: true, state: small ? 0 : 1 });
}

// ---------- Turer med bilde i rådataene ----------
// Turene som ble hentet før bildene ble tatt med, har ikonet i rådataene fra kilden (raw/<eier>/, src/extsync.js). Den
// faste jobben «photos» går gjennom dem én gang, litt per kjøring, og merker turene: data.photo og en rad i ext_photos.
// Framdriften står i app_kv «photos:raw» ({ cursor, done }).
const SCAN = 'photos:raw', PER_RUN = 250;
const TRIP_LINE = /trip_id=(\d{1,9})/;
/** Turene med bildeikonet i rådataene fra én side. */
export const photoTrips = (raw) => raw.split('\n').filter((l) => l.includes('h7=' + PHOTO_ICON)).map((l) => (l.match(TRIP_LINE) || [])[1]).filter(Boolean);

export async function markPhotos(db, owner, trips, now = Date.now()) {
  const ids = [...new Set(trips)];
  let n = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    // Bare turer som finnes (en slettet pilot har ingen turer) og som ikke alt er merket
    const { results } = await db.prepare(`SELECT f.id FROM json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.id = 'fl-' || j.value
      WHERE json_extract(f.data, '$.photo') IS NOT 1`).bind(owner, JSON.stringify(part)).all();
    const todo = results.map((r) => r.id.slice(3));
    if (!todo.length) continue;
    await db.batch([db.prepare(`UPDATE ext_flights SET data = json_set(data, '$.photo', json('true')) WHERE owner = ?1 AND id IN (SELECT 'fl-' || value FROM json_each(?2))`)
      .bind(owner, JSON.stringify(todo)), ...notePhotos(db, owner, todo, now)]);
    n += todo.length;
  }
  return n;
}

/** Den faste jobben: høyst PER_RUN sider fra rådataene per kjøring. kv: databasen med app_kv. */
export async function photoScanJob(env, db, kv = env.DB, perRun = PER_RUN) {
  if (!env.TRACKS) return null;
  const st = JSON.parse((await kv.prepare('SELECT value FROM app_kv WHERE key = ?').bind(SCAN).first())?.value || '{}');
  if (st.done) return { done: true };
  let cursor = st.cursor || undefined, pages = 0, marked = 0, truncated = true;
  while (pages < perRun && truncated) {
    const r = await env.TRACKS.list({ prefix: 'raw/', cursor, limit: Math.min(100, perRun - pages) });
    for (const o of r.objects) {
      const owner = o.key.split('/')[1];
      const obj = await env.TRACKS.get(o.key);
      if (!obj) continue;
      const trips = photoTrips(await objText(obj));
      if (trips.length) marked += await markPhotos(db, owner, trips);
      pages++;
    }
    truncated = r.truncated;
    cursor = r.truncated ? r.cursor : undefined;
  }
  await kv.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2')
    .bind(SCAN, JSON.stringify(truncated ? { cursor } : { done: Date.now() })).run();
  return { pages, marked, done: !truncated };
}
