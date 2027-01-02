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
    // Bare kameraene ved stasjoner på selve starten: et kamera ved en stasjon lenger unna viser sjelden starten
    if (!(num(s.distance_km) != null && s.distance_km <= LAUNCH_NEAR_KM)) continue;
    for (const c of Array.isArray(s.cameras) ? s.cameras : []) {
      if (c?.near_m != null || cameras.length >= MAX_CAMERAS || c?.mode !== 'image' || !ID.test(String(c.id)) || seen.has(String(c.id))) continue;
      seen.add(String(c.id));
      cameras.push({ id: String(c.id), name: str(c.name, 60) || 'Webkamera', image: `api/sitewx/cam/${encodeURIComponent(c.id)}`,
        credit: str(c.credit, 120), credit_url: web(c.credit_url) });
    }
  }
  return { stations, cameras };
}

// Været nå ved et flysted (RPC takeoffNow i Været, wx schema/v1/takeoffnow.json): stasjonene innen 15 km og bare
// kameraene som hører til stedet, koblet for hånd i Været eller på stasjonene på selve starten. Kvalitetsflaggene følger
// målingen, så siden kan si «Mulig ising» i stedet for å vise vinden som ekte.
const QUALITY = new Set(['icing', 'calm_cold']);
const SITE_ID = /^[a-z0-9-]{1,64}$/;

/** Hvem som ser på, til Været: eieren, eller rettighetene og unntakene fra Konto. Aldri navn eller adresse. */
export function whoOf(me, isOwner) {
  if (isOwner) return { owner: true };
  const list = (x) => (Array.isArray(x) ? x.filter((r) => typeof r === 'string').slice(0, 200) : []);
  return { owner: false, rights: list(me?.rights), deny: list(me?.deny) };
}

// Retningsringen slik Været har regnet den (stationOut i wx src/produkt.js), så ringen og fargene er de samme som på
// stasjonskortet og «Favoritter nå»: sektorene til stasjonen, tone, fit og flag. Eldre svar uten dem gir null.
const TONES = new Set(['ok', 'warn', 'bad', 'calm']);
const FITS = new Set(['Rett inn', 'Grenseretning', 'Utenfor']);
const deg = (v) => (typeof v === 'number' && v >= 0 && v <= 360 ? v : null);
function ringOf(s) {
  const sectors = Array.isArray(s.sectors) ? s.sectors.slice(0, 8).filter((x) => deg(x?.from) != null && deg(x?.to) != null)
    .map((x) => ({ from: x.from, to: x.to, q: x.q === 'marginal' ? 'marginal' : 'good' })) : null;
  return { sectors, tone: TONES.has(s.tone) ? s.tone : null, fit: FITS.has(s.fit) ? s.fit : null, flag: str(s.flag, 80) };
}

/** Svaret fra takeoffNow til det siden trenger: { stations, cameras }, samme form som trimNow, med on_start, quality og view. */
export function trimTakeoffNow(r, now = Date.now()) {
  const stations = [], cameras = [];
  for (const s of Array.isArray(r?.stations) ? r.stations : []) {
    if (!s || !ID.test(String(s.id)) || !str(s.name, 80)) continue;
    const l = s.latest, t = Date.parse(l?.time || '');
    const fresh = Number.isFinite(t) && t <= now + 10 * 60e3 && now - t <= MAX_AGE_MS;
    if (!fresh || stations.length >= MAX_STATIONS + 1 || (num(l.wind_ms) == null && num(l.temp_c) == null)) continue;
    stations.push({
      id: String(s.id), no: Number.isInteger(s.number) && s.number > 0 ? s.number : null, name: str(s.name, 80),
      km: num(s.distance_km), masl: num(s.elevation_m), time: new Date(t).toISOString(), on: s.on_start === true,
      wind_ms: num(l.wind_ms), gust_ms: num(l.gust_ms), dir_deg: num(l.dir_deg), temp_c: num(l.temp_c),
      quality: (Array.isArray(l.quality) ? l.quality : []).filter((q) => QUALITY.has(q)),
      credit: s.kind === 'private' ? null : str(s.credit, 120), credit_url: null,
      ...ringOf(s),
    });
  }
  for (const c of Array.isArray(r?.cameras) ? r.cameras : []) {
    if (cameras.length >= MAX_CAMERAS * 2 || !c || !ID.test(String(c.id))) continue;
    cameras.push({ id: String(c.id), name: str(c.name, 60) || 'Webkamera', image: `api/sitewx/cam/${encodeURIComponent(c.id)}`,
      view: str(c.view, 120), on: c.on_start === true, linked: c.linked === true, credit: str(c.credit, 120), credit_url: null });
  }
  return { stations, cameras };
}

// «Kan det passe nå?» fra Været (RPC takeoffFit, beslutning 0020 i wx): varselet de neste to døgnene mot retningene på
// stedet, med samme regel som Flyvær. Bare id-en til stedet sendes dit. Flylogg kontrollerer svaret og sender bare
// tallene og kodene videre, aldri tekst fra Været.
const STATES = new Set(['yes', 'maybe', 'no']);
const REASONS = new Set(['dir', 'wind', 'gust', 'rain', 'base', 'unknown', 'dark']);
const SITE = /^[a-z0-9-]{1,64}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const t = (x) => (typeof x === 'string' && TIME.test(x) ? x : null);
const why = (x) => (REASONS.has(x) ? x : null);

/**
 * Posisjonen for et eget startsted fra spørringen: lat, lon, ele (valgfri) og sec=fra-til,fra-til (grader, høyst 16).
 * Posisjonen rundes til 4 desimaler (ca. 10 m). null når noe er ugyldig.
 */
export function placeOf(q) {
  const lat = Number(q.get('lat')), lon = Number(q.get('lon')), ele = q.get('ele');
  if (!q.get('lat') || !q.get('lon') || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null;
  const e = ele == null || ele === '' ? null : Number(ele);
  if (e != null && !(e > -100 && e < 9000)) return null;
  const parts = String(q.get('sec') || '').split(',').filter(Boolean);
  if (!parts.length || parts.length > 16) return null;
  const sectors = [];
  for (const x of parts) {
    const m = /^(\d{1,3})-(\d{1,3})$/.exec(x);
    if (!m || +m[1] > 360 || +m[2] > 360) return null;
    sectors.push({ from: +m[1], to: +m[2], quality: 'good' });
  }
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  return { lat: r4(lat), lon: r4(lon), elevation_m: e == null ? null : Math.round(e), sectors };
}

/** Svaret fra Været til det siden trenger, eller null når det ikke er gyldig. */
export function trimFit(r) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.hours) || !r.verdict || !STATES.has(r.verdict.state)) return null;
  const hours = r.hours.slice(0, 60).filter((h) => t(h?.valid) && STATES.has(h.state)).map((h) => ({ valid: h.valid, state: h.state,
    share: num(h.share), models: Number.isInteger(h.models) ? h.models : null, wind_ms: num(h.wind_ms), gust_ms: num(h.gust_ms), dir_deg: num(h.dir_deg), why: why(h.why) }));
  const v = r.verdict;
  const windows = (Array.isArray(v.windows) ? v.windows : []).slice(0, 10).filter((w) => t(w?.from) && t(w?.to) && (w.state === 'yes' || w.state === 'maybe'))
    .map((w) => ({ from: w.from, to: w.to, state: w.state }));
  const lim = r.limits && typeof r.limits === 'object' ? Object.fromEntries(['WIND_MAX', 'GUST_MAX', 'GUST_HARD', 'GUST_SPREAD', 'RAIN_MM', 'BASE_MARGIN'].map((k) => [k, num(r.limits[k])])) : {};
  const near = Number.isFinite(r.near_km) && r.near_km >= 0 && r.near_km < 100 ? Math.round(r.near_km * 10) / 10 : null;
  return { generated: t(r.generated), issued: t(r.issued), limits: lim, hours, near_km: near,
    verdict: { state: v.state, from: t(v.from), to: t(v.to), reason: why(v.reason), windows }, track: trimTrack(r.track) };
}

const NOW_STATES = ['yes', 'maybe', 'no', 'dark'], FIT_STATES = ['yes', 'maybe', 'no'];
/** Svaret fra takeoffsNow (wx schema/v1/sitesnow.json) som { id: { now, state, from, to } }, bare for stedene vi spurte om. */
export function trimSitesNow(r, ids) {
  const want = new Set(ids), out = {};
  for (const x of Array.isArray(r?.sites) ? r.sites : []) {
    if (!x || !want.has(x.takeoff) || !NOW_STATES.includes(x.now) || !FIT_STATES.includes(x.state)) continue;
    out[x.takeoff] = { now: x.now, state: x.state, from: t(x.from), to: t(x.to) };
  }
  return out;
}

const count = (x) => (Number.isInteger(x) && x >= 0 && x < 1e7 ? x : 0);
/** Hvor ofte svaret har truffet (wx fitTrack): bare tallene per ledetid og svar, ellers null. */
export function trimTrack(x) {
  if (!x || typeof x !== 'object' || !x.leads || typeof x.leads !== 'object') return null;
  const leads = {};
  for (const lead of ['0', '1']) {
    const l = x.leads[lead] || {};
    leads[lead] = Object.fromEntries(['yes', 'maybe', 'no'].map((k) => [k, Object.fromEntries(['days', 'measured', 'windy', 'flown'].map((f) => [f, count(l[k]?.[f])]))]));
  }
  return { windy_ms: num(x.windy_ms), gusty_ms: num(x.gusty_ms), leads };
}

/**
 * GET /api/sitewx/now?sites=<a,b,…>: «Kan det passe nå?» for mange flysteder fra lagret varsel ({ sites } eller { down: true }).
 * GET /api/sitewx/fit?site=<flysted>: «Kan det passe nå?» ({ fit } eller { fit: null }), { down: true } når Været
 * ikke svarer.
 * GET /api/sitewx?lat=&lon=[&site=&ele=]: { stations, cameras } rundt punktet, eller { down: true } når værtjenesten ikke
 * svarer. Med site: stasjonene og bare kameraene som hører til flystedet (RPC takeoffNow), etter hvem som spør (who).
 * GET /api/sitewx/cam/<id>: siste bilde fra kameraet gjennom Workeren (samme opprinnelse, så CSP-en holder), det personen
 * i who ser.
 */
export async function siteWxRoutes(env, path, url, h, now = Date.now(), who = null) {
  if (path === '/sitewx/fit' && url.searchParams.has('lat')) {
    // Et eget startsted: posisjonen, høyden og retningene går til Været (RPC positionFit), som ikke lagrer dem
    const place = placeOf(url.searchParams);
    if (!place) return h.err(400, 'Mangler posisjon eller retninger');
    if (!env.WX || typeof env.WX.positionFit !== 'function') return h.json({ down: true });
    let r;
    try { r = await env.WX.positionFit(place); } catch { return h.json({ down: true }); }
    return h.json({ fit: trimFit(r) }, 200, { 'Cache-Control': 'private, max-age=600' });
  }
  // «Kan det passe nå?» for mange flysteder på en gang (?sites=a,b,…, høyst 100), til filteret på Flysteder: bare fra
  // varsel som Været har lagret (RPC takeoffsNow), så lista aldri henter varsler. Bare id, tilstand og tider går ut.
  if (path === '/sitewx/now') {
    const ids = [...new Set(String(url.searchParams.get('sites') || '').split(','))].filter((x) => SITE.test(x)).slice(0, 100);
    if (!ids.length) return h.err(400, 'Mangler flysted');
    if (!env.WX || typeof env.WX.takeoffsNow !== 'function') return h.json({ down: true });
    let r;
    try { r = await env.WX.takeoffsNow(ids); } catch { return h.json({ down: true }); }
    if (!r) return h.json({ sites: {} }, 200, { 'Cache-Control': 'private, max-age=600' });
    return h.json({ sites: trimSitesNow(r, ids) }, 200, { 'Cache-Control': 'private, max-age=600' });
  }
  if (path === '/sitewx/fit') {
    const site = url.searchParams.get('site') || '';
    if (!SITE.test(site)) return h.err(400, 'Mangler flysted');
    if (!env.WX || typeof env.WX.takeoffFit !== 'function') return h.json({ down: true });
    let r;
    try { r = await env.WX.takeoffFit(site); } catch { return h.json({ down: true }); }
    return h.json({ fit: trimFit(r) }, 200, { 'Cache-Control': 'private, max-age=600' });
  }
  if (path === '/sitewx') {
    const q = url.searchParams, lat = +q.get('lat'), lon = +q.get('lon');
    if (!q.get('lat') || !q.get('lon') || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return h.err(400, 'Mangler posisjon');
    // Et flysted: Været velger stasjonene og kameraene som hører til stedet, etter hvem som spør
    const site = q.get('site') || '', ele = q.get('ele');
    if (SITE_ID.test(site) && typeof env.WX?.takeoffNow === 'function') {
      const e = ele == null || ele === '' ? null : Number(ele);
      let r;
      try { r = await env.WX.takeoffNow(site, { lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4, elevation_m: Number.isFinite(e) ? Math.round(e) : null }, who || { owner: false }); } catch { return h.json({ down: true }); }
      return h.json(trimTakeoffNow(r, now), 200, { 'Cache-Control': 'private, max-age=60' });
    }
    if (!env.WX || typeof env.WX.stationsNear !== 'function') return h.json({ down: true });
    let list;
    try { list = await env.WX.stationsNear(Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000, RADIUS_KM); } catch { return h.json({ down: true }); }
    return h.json(trimNow(list, now), 200, { 'Cache-Control': 'private, max-age=60' });
  }
  const m = /^\/sitewx\/cam\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (m) {
    if (!env.WX || typeof env.WX.cameraImage !== 'function') return h.err(404, 'Ukjent kamera');
    let r;
    try { r = await env.WX.cameraImage(m[1], who || undefined); } catch { return h.err(502, 'Værtjenesten svarer ikke'); }
    if (!r || !IMAGE.test(r.type || '') || !r.body?.byteLength) return h.err(404, 'Ukjent kamera');
    const headers = { 'Content-Type': r.type, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox" };
    if (num(r.at) != null) headers['Last-Modified'] = new Date(r.at).toUTCString();
    return new Response(r.body, { headers });
  }
  return null;
}

// Hvilke startsteder en værstasjon hører til (felles regel med Været, som lenker fra stasjonssiden til stedssiden):
// hovedstarten ligger innen 500 m i luftlinje, og høyden skiller høyst 150 m når begge høydene er kjent. Stasjonene som
// står på et startsted, ligger 20–120 m fra hovedstarten; nærmeste feil kobling var 900 m unna (desember 2026). Bare
// id, navn, posisjon og høyde, som alt vises på stedssiden. Ingen kildenavn eller adresser.
export const LAUNCH_NEAR_KM = 0.5;
export const LAUNCH_NEAR_DZ = 150;
const rad = (d) => (d * Math.PI) / 180;
const km = (a, b) => 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2)));

/**
 * Hovedstartene innen km (standard 0,5, høyst 15) fra punktet, nærmest først, høyst 3:
 * [{ id, name, lat, lon, elevation_m, distance_km }]. Med ele (stasjonens høyde) faller starter med kjent høyde som
 * skiller mer enn 150 m, bort.
 */
export function launchesNear(sites, lat, lon, radius = LAUNCH_NEAR_KM, ele = null) {
  lat = Number(lat); lon = Number(lon); radius = Number(radius ?? LAUNCH_NEAR_KM);
  const z = ele == null || ele === '' ? null : num(Number(ele));
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && radius > 0 && radius <= 15)) throw new RangeError('ugyldig punkt');
  const main = new Map();
  for (const x of Array.isArray(sites) ? sites : []) {
    if (x?.kind !== 'launch' || !ID.test(String(x.site)) || num(x.lat) == null || num(x.lon) == null) continue;
    if (!main.has(x.site) || (x.main && !main.get(x.site).main)) main.set(x.site, x);
  }
  return [...main.values()].map((x) => ({ id: String(x.site), name: str(x.siteName || x.name, 80) || String(x.site), lat: x.lat, lon: x.lon,
    elevation_m: num(x.ele), distance_km: Math.round(km({ lat, lon }, x) * 10) / 10 }))
    .filter((x) => x.distance_km <= radius && (z == null || x.elevation_m == null || Math.abs(x.elevation_m - z) <= LAUNCH_NEAR_DZ)).sort((a, b) => a.distance_km - b.distance_km).slice(0, 3);
}
