// Luftrommet kommer fra den felles luftromstjenesten (hofstadnet/airspace) over service binding AIRSPACE (RPC
// AirspaceApi, kopien av kontrakten i contracts/rpc/AirspaceApi.json). Flyloggen henter ikke luftrom selv.
//   GET /api/airspace?bbox=vest,sør,øst,nord         sonene som GeoJSON, til kartene og 3D
//   GET /api/airspace/zones?bbox=…  eller ?lat=&lon= sonene i formatet til public/js/airspace.js, og taket over et punkt
// Svarer tjenesten ikke, gis det siste svaret for samme område (Cache API, høyst 14 dager), med tidspunktet og
// stale: true, så siden kan si hvor gammelt det er. Finnes ikke noe, sier svaret at luftrommet mangler.
// Ingenting om brukeren sendes videre: bare området eller punktet.
import '../public/js/airspace.js';

const { Airspace } = globalThis;
export { Airspace };

const KEEP = 14 * 864e5;
const CACHE_HOST = 'https://airspace-cache.invalid';

// Typene hos tjenesten til klassene i public/js/airspace.js: kontrollert luftrom med ICAO-klassen, ellers en gruppe
const GROUP = { R: 'R', P: 'R', D: 'Q', MTA: 'Q', TSA: 'Q', TRA: 'Q', ALERT: 'Q', WARNING: 'Q', ASRA: 'Luftsport', GLIDING: 'Luftsport', TIZ: 'G', TIA: 'G' };
const CONTROLLED = new Set(['CTR', 'TMA', 'CTA', 'ATZ', 'MATZ', 'MCTR']);
export const groupOf = (z) => (CONTROLLED.has(z.type) ? z.cls || z.type : GROUP[z.type] || z.type);

// En sone fra tjenesten til formatet oppgavene og termikken bruker ({ name, cls, lo, hi, poly })
// Soner som bare finnes i kontrollkilden, får det i navnet, så varselet i oppgavesjekken sier det.
export const toTask = (z) => ({ id: z.id, name: z.unconfirmed ? `${z.name} (ubekreftet, sjekk AIP)` : z.name, cls: groupOf(z), lo: z.lo, hi: z.hi, ...(z.loGnd ? { loGnd: true } : {}), poly: z.poly });

// En sone fra tjenesten til GeoJSON for kartene
export const toFeature = (z) => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [[...z.poly, z.poly[0]]] },
  properties: {
    id: z.id, name: z.name, type: z.type, typeLabel: z.typeLabel, class: z.cls, lower: z.lower, upper: z.upper,
    byNotam: !!z.byNotam, onRequest: !!z.onRequest, ...(z.activity ? { activity: z.activity } : {}), ...(z.check ? { check: z.check } : {}), ...(z.unconfirmed ? { unconfirmed: true } : {}),
  },
});

const num = (v, lo, hi) => { const x = Number(v); return v !== null && v !== '' && Number.isFinite(x) && x >= lo && x <= hi ? x : null; };
function bboxOf(q) {
  const b = String(q.get('bbox') || '').split(',').map(Number);
  if (b.length !== 4 || b.some((x) => !Number.isFinite(x)) || b[2] < b[0] || b[3] < b[1]) return null;
  return b.map((x) => Math.round(x * 1000) / 1000);
}
// Dekningen fra tjenesten (coverage, truncated, old). En eldre tjeneste uten feltet regnes som ukjent dekning.
const COVER = new Set(['full', 'partial', 'unknown', 'none']);
const meta = (r) => ({ at: r.at ?? null, credit: r.credit || null, controlCredit: r.controlCredit || null, notice: r.notice || null,
  coverage: COVER.has(r.coverage) ? r.coverage : 'unknown', truncated: !!r.truncated, old: !!r.old });

// Spør tjenesten, og husk svaret. Feiler den, brukes det siste svaret for samme spørsmål.
async function ask(env, key, call, { caches: cs = globalThis.caches, now = Date.now() } = {}) {
  const cache = cs?.default, req = new Request(`${CACHE_HOST}/${key}`);
  let r = null;
  try { r = env.AIRSPACE ? await call() : null; } catch { r = null; }
  if (r?.ok) {
    try { await cache?.put(req, new Response(JSON.stringify({ saved: now, r }), { headers: { 'Cache-Control': `max-age=${KEEP / 1000}` } })); } catch { /* ingen kopi */ }
    return { ...r, stale: false };
  }
  if (r && r.ok === false && r.error && !/tjenesten/.test(r.error)) return { ...r, bad: true };
  try {
    const hit = await cache?.match(req);
    if (hit) { const j = await hit.json(); if (j?.r?.ok && now - j.saved < KEEP) return { ...j.r, stale: true }; }
  } catch { /* ingen kopi */ }
  return null;
}

// GET /api/airspace?bbox=…
export async function airspaceGeo(env, url, h, opts) {
  const b = bboxOf(url.searchParams);
  if (!b) return h.err(400, 'Mangler område (bbox=vest,sør,øst,nord)');
  const r = await ask(env, 'geo/' + b.join(','), () => env.AIRSPACE.zones({ bbox: b, maxLo: 6000 }), opts);
  if (!r) return h.json({ type: 'FeatureCollection', features: [], at: null, missing: true });
  if (r.bad) return h.err(400, r.error);
  return h.json({ type: 'FeatureCollection', ...meta(r), stale: r.stale, features: (r.zones || []).map(toFeature) });
}

// GET /api/airspace/zones?bbox=… eller ?lat=&lon=
export async function airspaceRoute(env, url, h, opts) {
  const q = url.searchParams;
  const lat = num(q.get('lat'), -90, 90), lon = num(q.get('lon'), -180, 180);
  if (lat != null && lon != null) {
    const p = { lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4 };
    const r = await ask(env, `at/${p.lat},${p.lon}`, () => env.AIRSPACE.at(p), opts);
    if (!r) return h.json({ at: null, missing: true, ceiling: null, zones: [] });
    if (r.bad) return h.err(400, r.error);
    const c = r.ceiling;
    return h.json({ ...meta(r), stale: r.stale, ceiling: c ? { ceiling: c.m, gnd: !!c.gnd, name: c.name, cls: c.cls, ...(c.unconfirmed ? { unconfirmed: true } : {}) } : null, zones: (r.zones || []).map(({ name, lo, hi, ...z }) => ({ name, cls: groupOf(z), lo, hi })) });
  }
  const b = bboxOf(q);
  if (!b) return h.err(400, 'Mangler område (bbox) eller punkt (lat og lon)');
  const r = await ask(env, 'zones/' + b.join(','), () => env.AIRSPACE.zones({ bbox: b }), opts);
  if (!r) return h.json({ at: null, missing: true, zones: [] });
  if (r.bad) return h.err(400, r.error);
  return h.json({ ...meta(r), stale: r.stale, zones: (r.zones || []).map(toTask) });
}
