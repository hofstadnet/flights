// Været «nå» på stedssiden: de nærmeste værstasjonene med siste måling og webkameraene ved dem. Alt hentes fra
// værtjenesten over bindingen WX (RPC stationsNear og cameraImage). Flylogg lagrer ingenting og henter ikke fra
// stasjonene eller kameraene selv. Bare posisjonen og kamera-id-en sendes dit, aldri hvem som spør.
// Værtjenesten gir bare stasjoner og kameraer som alle innloggede kan se (visibility «all»), og Flylogg filtrerer
// på det samme en gang til.

const RADIUS_KM = 15;
const MAX_STATIONS = 3;
const MAX_CAMERAS = 3;
// Eldre målinger enn dette er ikke «nå»
const MAX_AGE_MS = 3 * 3600e3;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const IMAGE = /^image\/(jpeg|png|webp)$/;

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x, n) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, n) : null);
const web = (x) => (typeof x === 'string' && /^https:\/\/[^\s"'<>]{1,300}$/.test(x) ? x : null);

/** Stasjonene fra værtjenesten til det siden trenger: de nærmeste med en fersk måling, og kameraene ved dem. */
export function trimNow(list, now = Date.now()) {
  const stations = [], cameras = [], seen = new Set();
  for (const s of Array.isArray(list) ? list : []) {
    if (!s || s.visibility !== 'all' || !ID.test(String(s.id)) || !str(s.name, 80)) continue;
    const l = s.latest, t = Date.parse(l?.time || '');
    const fresh = Number.isFinite(t) && t <= now + 10 * 60e3 && now - t <= MAX_AGE_MS;
    if (fresh && stations.length < MAX_STATIONS && (num(l.wind_ms) != null || num(l.temp_c) != null)) {
      stations.push({
        id: String(s.id), no: Number.isInteger(s.number) && s.number > 0 ? s.number : null, name: str(s.name, 80),
        km: num(s.distance_km), masl: num(s.elevation_m), time: new Date(t).toISOString(),
        wind_ms: num(l.wind_ms), gust_ms: num(l.gust_ms), dir_deg: num(l.dir_deg), temp_c: num(l.temp_c),
        credit: str(s.credit, 120), credit_url: web(s.credit_url),
      });
    }
    for (const c of Array.isArray(s.cameras) ? s.cameras : []) {
      if (cameras.length >= MAX_CAMERAS || c?.mode !== 'image' || !ID.test(String(c.id)) || seen.has(String(c.id))) continue;
      seen.add(String(c.id));
      cameras.push({ id: String(c.id), name: str(c.name, 60) || 'Webkamera', image: `api/sitewx/cam/${encodeURIComponent(c.id)}`,
        credit: str(c.credit, 120), credit_url: web(c.credit_url) });
    }
  }
  return { stations, cameras };
}

/**
 * GET /api/sitewx?lat=&lon=: { stations, cameras } rundt punktet, eller { down: true } når værtjenesten ikke svarer.
 * GET /api/sitewx/cam/<id>: siste bilde fra kameraet gjennom Workeren (samme opprinnelse, så CSP-en holder).
 */
export async function siteWxRoutes(env, path, url, h, now = Date.now()) {
  if (path === '/sitewx') {
    const q = url.searchParams, lat = +q.get('lat'), lon = +q.get('lon');
    if (!q.get('lat') || !q.get('lon') || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return h.err(400, 'Mangler posisjon');
    if (!env.WX || typeof env.WX.stationsNear !== 'function') return h.json({ down: true });
    let list;
    try { list = await env.WX.stationsNear(Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000, RADIUS_KM); } catch { return h.json({ down: true }); }
    return h.json(trimNow(list, now), 200, { 'Cache-Control': 'private, max-age=60' });
  }
  const m = /^\/sitewx\/cam\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (m) {
    if (!env.WX || typeof env.WX.cameraImage !== 'function') return h.err(404, 'Ukjent kamera');
    let r;
    try { r = await env.WX.cameraImage(m[1]); } catch { return h.err(502, 'Værtjenesten svarer ikke'); }
    if (!r || !IMAGE.test(r.type || '') || !r.body?.byteLength) return h.err(404, 'Ukjent kamera');
    const headers = { 'Content-Type': r.type, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox" };
    if (num(r.at) != null) headers['Last-Modified'] = new Date(r.at).toUTCString();
    return new Response(r.body, { headers });
  }
  return null;
}
