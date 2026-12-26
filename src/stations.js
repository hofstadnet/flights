// Målt i lufta rundt et sted: temperaturfallet mellom en lav og en høy værstasjon, og skybasen regnet fra
// duggpunktet på en stasjon i dalen. Målingene hentes og lagres av værtjenesten (binding WX, RPC lapse); Flylogg
// henter ikke fra stasjonene selv. Bare posisjonen og tidspunktet sendes dit, aldri hvem som spør.
//
// Prøven mot turene fra Kråbøl 2024–2026 (beslutning 0026): skybasen målt i dalen samme dag traff beste høyde
// bedre enn varselet kvelden før, men bare litt (korrelasjon om lag 0,5 mot 0,4). Temperaturfallet ga lite.

const STATION_KEYS = ['id', 'name', 'masl', 'km', 't', 'dewpoint_c'];
const AIR = new Set(['nesten tørradiabatisk', 'middels', 'stabilt']);
// Så langt tilbake det finnes målinger hos værtjenesten (april 2016), og litt fram i tid for klokkeavvik
const FIRST = Date.UTC(2016, 0, 1), AHEAD = 10 * 60e3;

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
function station(s) {
  if (!s || typeof s !== 'object') return undefined;
  const o = {};
  for (const k of STATION_KEYS) {
    const v = s[k];
    if (k === 'id' || k === 'name') { if (typeof v === 'string') o[k] = v.slice(0, 80); }
    else if (k === 't') { if (typeof v === 'string') o.t = v.slice(0, 40); }
    else if (k === 'dewpoint_c') o.dewpoint_c = num(v) ?? null;
    else if (num(v) !== undefined) o[k] = v;
  }
  return o.name ? o : undefined;
}

/** Svaret fra værtjenesten, med bare feltene i skjemaet (schema/v1/lapse.json i hofstadnet/wx). */
export function trimLapse(r) {
  if (!r || typeof r !== 'object') return { none: true };
  const o = { time: typeof r.time === 'string' ? r.time.slice(0, 40) : null };
  if (r.none) return { ...o, none: true };
  for (const k of ['low', 'high', 'base_station']) { const s = station(r[k]); if (s) o[k] = s; }
  if (num(r.lapse_c_per_km) !== undefined) o.lapse_c_per_km = Math.round(r.lapse_c_per_km * 10) / 10;
  if (AIR.has(r.air)) o.air = r.air;
  if (num(r.base_m) !== undefined) o.base_m = Math.round(r.base_m);
  if (o.lapse_c_per_km === undefined && o.base_m === undefined) return { time: o.time, none: true };
  return o;
}

/**
 * GET /api/stations?lat=&lon=[&at=]: temperaturfall og skybase målt rundt punktet ved tidspunktet (ISO-tid, eller nå).
 * Svarer { none: true } når det ikke finnes målinger, og { none: true, down: true } når værtjenesten ikke svarer.
 */
export async function stationsRoute(env, url, h, now = Date.now()) {
  const q = url.searchParams, lat = +q.get('lat'), lon = +q.get('lon');
  const at = q.get('at') ? Date.parse(q.get('at')) : now;
  if (!q.get('lat') || !q.get('lon') || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return h.err(400, 'Mangler posisjon');
  if (!Number.isFinite(at) || at < FIRST || at > now + AHEAD) return h.err(400, 'Ugyldig tidspunkt');
  if (!env.WX || typeof env.WX.lapse !== 'function') return h.json({ none: true, down: true });
  let r;
  try { r = await env.WX.lapse(Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000, new Date(at).toISOString()); } catch { return h.json({ none: true, down: true }); }
  return h.json(trimLapse(r));
}
