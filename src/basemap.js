// Kartflisene gjennom Workeren, bare til «Del bilde» av kartene (public/js/app/snapshare.js, mapShot). Kartene på siden
// henter flisene rett fra kilden, men de kan ikke leses av lerretet i nettleseren (ingen CORS), så bildet ville blitt
// tomt. Når et kart deles, hentes flisene i utsnittet på nytt her, fra egen opprinnelse.
//
// - Bare nøklene for bakgrunnskartet i oppsettet for kildene (tiles.topo, tiles.base, tiles.sat), aldri andre
//   adresser: dette er ingen åpen mellomtjener. Adressene står bare i oppsettet (src/sources.js).
// - Bare innloggede (ruten ligger etter innloggingen i src/worker.js). Svaret er et bilde og ingenting annet.
// - Ingen logger med koordinater eller hvem som spør.
// - Høyst 600 fliser i minuttet per bruker (bindingen TILE_LIMIT, per Cloudflare-sted), godt over det ett bilde
//   trenger. Over grensen svares 429, og bildet lages uten de flisene.

import { fill } from './sources.js';

export const BASEMAP_KEYS = ['topo', 'base', 'sat'];
const PATH = /^\/basemap\/(topo|base|sat)\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})$/;

/** Adressen til flisa fra oppsettet, eller null når nøkkelen, zoomen eller flisa er utenfor. */
export function tileUrl(cfg, k, z, x, y) {
  const t = cfg?.tiles?.[k];
  if (!BASEMAP_KEYS.includes(k) || !t || typeof t.url !== 'string' || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?\//i.test(t.url)) return null;
  const max = Number.isFinite(t.max) ? t.max : 19;
  if (!Number.isInteger(z) || z < 0 || z > Math.min(max, 20)) return null;
  const n = 2 ** z;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= n || y >= n) return null;
  return fill(t.url, { z, x, y, s: 'a', r: '' });
}

/** GET /api/basemap/<nøkkel>/<z>/<x>/<y>: flisa som bilde, eller null når stien ikke er en flis. */
export async function basemapRoute(path, method, cfg, { err, fetcher = fetch, limiter = null, who = '' } = {}) {
  const m = method === 'GET' ? PATH.exec(path) : null;
  if (!m) return null;
  const url = tileUrl(cfg, m[1], +m[2], +m[3], +m[4]);
  if (!url) return err(404, 'Ukjent kartflis');
  if (limiter && who) {
    let ok = true;
    try { ok = (await limiter.limit({ key: `tiles:${who}` })).success; } catch { ok = true; }
    if (!ok) return err(429, 'For mange kartfliser nå');
  }
  let r;
  try {
    r = await fetcher(url, { cf: { cacheTtl: 86400, cacheEverything: true } });
  } catch { return err(502, 'Kartflisa kunne ikke hentes'); }
  const type = r.headers.get('Content-Type') || '';
  if (!r.ok || !/^image\/(png|jpeg|webp)\b/.test(type)) return err(r.status === 404 ? 404 : 502, 'Kartflisa kunne ikke hentes');
  return new Response(r.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
}
