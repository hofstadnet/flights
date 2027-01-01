// Bildene brukerne hos kilden har lagt på startstedene (ett per sted). Adressen står i detaljene fra startstedssiden
// (fl_sites.details.photos, med start_id, src/flsites.js), med et tidsstempel som endres når bildet byttes. Bokmerket
// henter bildet i eierens nettleser, siden gjør to størrelser av det (public/js/app/photos.js), og Workeren lagrer dem
// uten metadata i R2. Serveren henter aldri noe fra kilden selv (beslutning 0004 og 0049).
//
//   fl_photos: én rad per startsted som er hentet. v: adressen bildet ble hentet fra (et nytt tidsstempel betyr nytt
//     bilde). state: 1 = lagret, -1 = kilden hadde ikke noe bilde likevel. w, h: målene på det store bildet.
//   R2 sp/<start>: stort (høyst 1600 px), sp/<start>.s: lite (høyst 480 px).
//
// Bildene er en del av startstedsregisteret og ses av alle innloggede, som beskrivelsen. Bare eieren henter og lagrer.
import { cleanImage, imageTypeOf } from './metaclean.js';
import { readBytes } from './body.js';

const MAX_BYTES = 2_000_000; // per størrelse, etter at siden har gjort bildet mindre
export const SITE_PHOTO_MISSING = 400; // så mange stedsbilder bokmerket høyst henter per kjøring
const key = (id, small) => `sp/${id}${small ? '.s' : ''}`;

export async function flPhotoSchema(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS fl_photos (start_id TEXT PRIMARY KEY, v TEXT, state INTEGER NOT NULL DEFAULT 0,
    w INTEGER, h INTEGER, bytes INTEGER, updated_at INTEGER) WITHOUT ROWID`).run();
}

// Adressen til bildet av startstedet hos kilden, fra detaljene (vindrosen og andre ikoner har ikke start_id)
const PHOTO_URL = "p.value LIKE '%start_id=%'";

/** Startstedene med et bilde hos kilden som ikke er hentet, eller som er byttet siden sist. */
export async function missingSitePhotos(db, limit = SITE_PHOTO_MISSING) {
  const { results } = await db.prepare(`SELECT s.start_id FROM fl_sites s CROSS JOIN json_each(s.details, '$.photos') p
    LEFT JOIN fl_photos f ON f.start_id = s.start_id
    WHERE s.details IS NOT NULL AND s.start_id IS NOT NULL AND ${PHOTO_URL} AND (f.start_id IS NULL OR f.v IS NOT p.value)
    GROUP BY s.start_id ORDER BY CAST(s.start_id AS INTEGER) LIMIT ?1`).bind(limit).all();
  return results.map((r) => r.start_id);
}

const currentUrl = async (db, id) => (await db.prepare(`SELECT p.value AS u FROM fl_sites s CROSS JOIN json_each(s.details, '$.photos') p
  WHERE s.start_id = ?1 AND ${PHOTO_URL} LIMIT 1`).bind(id).first())?.u || null;

const int = (v, lo, hi) => (Number.isInteger(+v) && +v >= lo && +v <= hi ? +v : null);
const imgResponse = (obj) => new Response(obj.body, { headers: {
  'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
  'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline',
} });

export async function flPhotoRoutes(path, m, req, env, url, me, h, isOwner) {
  if (!path.startsWith('/flsites/photos') && path !== '/flsites/missing-photos') return null;
  if (!me) return h.err(401, 'Ikke logget inn');
  if (path === '/flsites/missing-photos' && m === 'GET') {
    if (!isOwner) return h.err(403, 'Bare eieren av siden');
    return h.json({ sites: await missingSitePhotos(env.DB) });
  }
  // Bildene som er lagret for startstedene: [{ startId, w, h }]
  if (path === '/flsites/photos' && m === 'GET') {
    const ids = (url.searchParams.get('ids') || '').split(',').filter((x) => /^\d{1,9}$/.test(x)).slice(0, 20);
    if (!ids.length) return h.json({ photos: [] });
    const { results } = await env.DB.prepare('SELECT start_id, w, h FROM fl_photos WHERE state = 1 AND start_id IN (SELECT value FROM json_each(?1))')
      .bind(JSON.stringify(ids)).all();
    const by = new Map(results.map((r) => [r.start_id, r]));
    return h.json({ photos: ids.filter((i) => by.has(i)).map((i) => ({ startId: i, w: by.get(i).w, h: by.get(i).h })) }, 200, { 'Cache-Control': 'private, max-age=300' });
  }
  const r = path.match(/^\/flsites\/photos\/(\d{1,9})(\.s)?$/);
  if (!r) return null;
  const id = r[1], small = !!r[2];
  if (m === 'GET') {
    const ok = await env.DB.prepare('SELECT 1 AS x FROM fl_photos WHERE start_id = ?1 AND state = 1').bind(id).first();
    const obj = ok && env.TRACKS ? await env.TRACKS.get(key(id, small)) : null;
    return obj ? imgResponse(obj) : h.err(404, 'Ikke noe bilde');
  }
  if (m !== 'PUT') return null;
  if (!isOwner) return h.err(403, 'Bare eieren av siden');
  const v = await currentUrl(env.DB, id);
  if (!v) return h.err(404, 'Startstedet har ikke noe bilde');
  const now = Date.now();
  if (url.searchParams.get('none') === '1') {
    await env.DB.prepare(`INSERT INTO fl_photos (start_id, v, state, updated_at) VALUES (?1, ?2, -1, ?3)
      ON CONFLICT(start_id) DO UPDATE SET v = ?2, state = -1, updated_at = ?3`).bind(id, v, now).run();
    return h.json({ ok: true, state: -1 });
  }
  const buf = await readBytes(req, MAX_BYTES, 'Bildet er for stort');
  if (!imageTypeOf(buf)) return h.err(415, 'Bare JPEG, PNG og WebP');
  const img = cleanImage(buf);
  if (!img) return h.err(415, 'Bildet kunne ikke leses');
  await env.TRACKS.put(key(id, small), img.bytes, { httpMetadata: { contentType: img.type } });
  // Det lille bildet lagres først. Stedet regnes som lagret når det store er på plass.
  if (!small) {
    const w = int(url.searchParams.get('w'), 1, 4000), hh = int(url.searchParams.get('h'), 1, 4000);
    const smallObj = await env.TRACKS.head(key(id, true));
    await env.DB.prepare(`INSERT INTO fl_photos (start_id, v, state, w, h, bytes, updated_at) VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6)
      ON CONFLICT(start_id) DO UPDATE SET v = ?2, state = 1, w = ?3, h = ?4, bytes = ?5, updated_at = ?6`)
      .bind(id, v, w, hh, img.bytes.byteLength + (smallObj?.size || 0), now).run();
  }
  return h.json({ ok: true, state: small ? 0 : 1 });
}
