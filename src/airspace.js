// Luftrommet i Norge fra fila i oppsettet for kildene (server.airspace.zones, GeoJSON tolket fra AIP). Jobben «airspace»
// henter fila én gang i døgnet og lagrer sonene i R2 (airspace/no.json). Innloggede kan hente sonene i et område og taket over et punkt.
// Geometrien er felles med nettleseren (public/js/airspace.js). Ingenting om brukeren sendes til kilden.
import '../public/js/airspace.js';
import { loadSources, pick } from './sources.js';

export const KEY = 'airspace/no.json';
const MAX_BYTES = 5 * 1024 * 1024, DAY = 864e5;
const { Airspace } = globalThis;
export { Airspace };

// Henter på nytt når kopien er over et døgn gammel. En feil eller et svar uten soner rører ikke det som er lagret.
export async function refreshAirspace(env, { now = Date.now(), fetcher = fetch, force = false } = {}) {
  const head = await env.TRACKS.head(KEY);
  if (!force && head && now - Number(head.customMetadata?.at || 0) < DAY) return 'fersk';
  const source = pick(await loadSources(env), 'server.airspace.zones');
  if (!source) return 'kilden er ikke satt opp';
  const r = await fetcher(source, { signal: AbortSignal.timeout(20000), headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Luftrommet svarte ' + r.status);
  const text = await r.text();
  if (text.length > MAX_BYTES) throw new Error('Luftromsfila er for stor');
  const zones = Airspace.compact(JSON.parse(text));
  if (zones.length < 50) throw new Error('Luftromsfila har for få soner: ' + zones.length);
  await env.TRACKS.put(KEY, JSON.stringify(zones), { httpMetadata: { contentType: 'application/json' }, customMetadata: { at: String(now), n: String(zones.length) } });
  return `${zones.length} soner`;
}

// Sonene holdes i minnet i Workeren til kopien i R2 er byttet
let mem = null;
async function load(env) {
  const o = await env.TRACKS.get(KEY);
  if (!o) return null;
  const at = Number(o.customMetadata?.at || 0);
  if (mem && mem.at === at) { await o.body?.cancel?.(); return mem; }
  mem = { at, zones: JSON.parse(await o.text()) };
  return mem;
}
const num = (v, lo, hi) => { const x = Number(v); return v !== null && v !== '' && Number.isFinite(x) && x >= lo && x <= hi ? x : null; };

// GET /api/airspace?bbox=minLon,minLat,maxLon,maxLat (høyst 3° hver vei) og GET /api/airspace?lat=&lon= (taket over punktet)
export async function airspaceRoute(env, url, h) {
  const q = url.searchParams, data = await load(env);
  if (!data) return h.json({ at: null, zones: [], ceiling: null });
  const lat = num(q.get('lat'), -90, 90), lon = num(q.get('lon'), -180, 180);
  if (lat != null && lon != null) {
    return h.json({ at: data.at, ceiling: Airspace.ceilingAt(data.zones, lat, lon), zones: Airspace.zonesAt(data.zones, lat, lon).map(({ name, cls, lo, hi }) => ({ name, cls, lo, hi })) });
  }
  const b = String(q.get('bbox') || '').split(',').map(Number);
  if (b.length !== 4 || b.some((x) => !Number.isFinite(x)) || b[2] < b[0] || b[3] < b[1] || b[2] - b[0] > 3 || b[3] - b[1] > 3) return h.err(400, 'Mangler område (bbox) eller punkt (lat og lon)');
  const zones = data.zones.filter((z) => { const [x0, y0, x1, y1] = z.bb || (z.bb = z.poly.reduce((a, [x, y]) => [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)], [Infinity, Infinity, -Infinity, -Infinity])); return x1 >= b[0] && x0 <= b[2] && y1 >= b[1] && y0 <= b[3]; })
    .map(({ name, cls, lo, hi, poly }) => ({ name, cls, lo, hi, poly }));
  return h.json({ at: data.at, zones });
}
