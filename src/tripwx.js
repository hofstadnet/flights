// Været før og under en tur: timeverdiene fra de nærmeste værstasjonene, fra tre timer før avgang til timen etter
// landing. Målingene hentes og lagres av værtjenesten (binding WX, RPC stationsNear og hours, timene i obs_hour der);
// Flylogg lagrer ingenting og henter ikke fra stasjonene selv. Bare posisjonen og tidsrommet sendes dit, aldri hvem
// som spør eller hvilken tur det gjelder. Værtjenesten gir bare stasjoner alle innloggede kan se, og Flylogg
// filtrerer på det samme en gang til.

export const RADIUS_KM = 20;
export const BEFORE_H = 3, AFTER_H = 1;
const MAX_STATIONS = 3, CANDIDATES = 8;
// Lengste tur vi spør for, og så langt tilbake værtjenesten har timeverdier (april 2016, litt slark for klokka)
const MAX_FLIGHT_MS = 12 * 3600e3, FIRST = Date.UTC(2016, 0, 1), AHEAD = 10 * 60e3;
// En stasjon på høyde med startstedet (innen så mange meter) tas med selv om den ikke er blant de nærmeste
const NEAR_HEIGHT_M = 300;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const r1 = (x) => (num(x) == null ? null : Math.round(x * 10) / 10);
const str = (x, n) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, n) : null);
const web = (x) => (typeof x === 'string' && /^https:\/\/[^\s"'<>]{1,300}$/.test(x) ? x : null);

/** Tidsrommet i hele UTC-timer (sekunder) som spørres etter: timen tre timer før avgang til timen etter landing. */
export function windowOf(fromMs, toMs) {
  const h = 3600;
  return { from: Math.floor(fromMs / 1000 / h) * h - BEFORE_H * h, to: Math.floor(toMs / 1000 / h) * h + AFTER_H * h };
}

/** Én time fra værtjenesten (schema/v1 hour i wx) til de få tallene siden viser, eller null uten vind og temperatur. */
function hourOf(x, from, to) {
  const t = Date.parse(x?.time || '');
  if (!Number.isFinite(t) || t / 1000 < from || t / 1000 > to) return null;
  const o = { t: new Date(t).toISOString(), w: r1(x.wind_ms), g: r1(x.gust_ms), d: num(x.dir_deg) == null ? null : Math.round(x.dir_deg) % 360,
    temp: r1(x.temp_c), td: r1(x.dewpoint_c), p: r1(x.precip_mm) };
  return o.w == null && o.temp == null ? null : o;
}

/**
 * Stasjonene og timene fra værtjenesten til det siden trenger: høyst tre stasjoner med målinger i tidsrommet,
 * nærmest først, og en stasjon på høyde med startstedet (ele) hvis en slik har målinger og ikke alt er med.
 */
export function trimTrip(list, hours, win, ele = null) {
  const by = hours && typeof hours === 'object' ? hours : {};
  const withData = [];
  for (const s of Array.isArray(list) ? list : []) {
    if (!s || s.visibility !== 'all' || !ID.test(String(s.id)) || !str(s.name, 80)) continue;
    const hs = (Array.isArray(by[s.id]) ? by[s.id] : []).map((x) => hourOf(x, win.from, win.to)).filter(Boolean)
      .sort((a, b) => (a.t < b.t ? -1 : 1));
    if (hs.length < 2) continue;
    withData.push({
      id: String(s.id), no: Number.isInteger(s.number) && s.number > 0 ? s.number : null, name: str(s.name, 80),
      km: num(s.distance_km), masl: num(s.elevation_m), credit: str(s.credit, 120), credit_url: web(s.credit_url), hours: hs.slice(0, 24),
    });
  }
  let out = withData.slice(0, MAX_STATIONS);
  if (num(ele) != null && !out.some((s) => s.masl != null && Math.abs(s.masl - ele) <= NEAR_HEIGHT_M)) {
    const high = withData.find((s) => s.masl != null && Math.abs(s.masl - ele) <= NEAR_HEIGHT_M);
    if (high) out = [...out.slice(0, MAX_STATIONS - 1), high];
  }
  for (const s of out) s.level = num(ele) != null && s.masl != null && Math.abs(s.masl - ele) <= NEAR_HEIGHT_M;
  return out;
}

/**
 * GET /api/tripwx?lat=&lon=&from=&to=[&ele=]: målt ved de nærmeste værstasjonene fra tre timer før avgang (from, ISO)
 * til timen etter landing (to, ISO). Svarer { from, to, stations } og { stations: [], down: true } når værtjenesten
 * ikke svarer. Ingen stasjoner med målinger gir en tom liste, og siden viser da ingenting.
 */
export async function tripWxRoute(env, url, h, now = Date.now()) {
  const q = url.searchParams, lat = +q.get('lat'), lon = +q.get('lon');
  if (!q.get('lat') || !q.get('lon') || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return h.err(400, 'Mangler posisjon');
  const a = Date.parse(q.get('from') || ''), b = Date.parse(q.get('to') || '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < FIRST || b < a || b - a > MAX_FLIGHT_MS || b > now + AHEAD) return h.err(400, 'Ugyldig tidsrom');
  const ele = q.get('ele') == null || q.get('ele') === '' ? null : Math.round(+q.get('ele'));
  if (ele != null && !(ele > -100 && ele < 9000)) return h.err(400, 'Ugyldig høyde');
  const win = windowOf(a, b);
  const out = { from: new Date(win.from * 1000).toISOString(), to: new Date(win.to * 1000).toISOString() };
  if (!env.WX || typeof env.WX.stationsNear !== 'function' || typeof env.WX.hours !== 'function') return h.json({ ...out, stations: [], down: true });
  let list, hours;
  try {
    list = (await env.WX.stationsNear(Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000, RADIUS_KM) || [])
      .filter((s) => s && s.visibility === 'all' && ID.test(String(s.id))).slice(0, CANDIDATES);
    hours = list.length ? await env.WX.hours(list.map((s) => String(s.id)), win.from, win.to) : {};
  } catch { return h.json({ ...out, stations: [], down: true }); }
  return h.json({ ...out, stations: trimTrip(list, hours, win, ele) }, 200, { 'Cache-Control': 'private, max-age=600' });
}
