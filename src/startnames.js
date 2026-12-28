// Våre egne navn på startstedene hos kilden (beslutning 0036). Navnet hos kilden er ofte «kommune, øy - fjell, retning»,
// med land, klubb, høyde eller merknader i tillegg. Vi viser stedsnavnet («Rjåhornet»), og navnet hos kilden står på
// stedssiden og brukes til søk.
//
// - startName gir { name, start, sure }. sure betyr at alt som ble tatt bort, er kjent: område (kommune, sted, fylke,
//   region eller land fra posisjonen, eller et område som står først i mange navn), retning, kategori, høyde, klubb eller
//   merke. Da brukes navnet uten godkjenning. Ellers tas bare det åpenbare bort (land sist, høyde, anførselstegn og
//   merker), og navnet havner i lista til eieren (#/stedsnavn) som før.
// - Steder eieren har godkjent (places), går alltid foran.

import { parseName } from './places.js';

const clean = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const MAX = 80;

// Land som står sist i navnet hos kilden, på engelsk og norsk. Små bokstaver.
export const COUNTRIES = new Set(['norway', 'norge', 'sweden', 'sverige', 'finland', 'denmark', 'danmark', 'iceland', 'island', 'spain', 'spania',
  'españa', 'greece', 'hellas', 'italy', 'italia', 'france', 'frankrike', 'germany', 'tyskland', 'austria', 'østerrike', 'switzerland', 'sveits',
  'slovenia', 'croatia', 'kroatia', 'portugal', 'turkey', 'tyrkia', 'türkiye', 'bulgaria', 'macedonia', 'makedonia', 'north macedonia', 'nord-makedonia',
  'montenegro', 'serbia', 'bosnia', 'albania', 'romania', 'czech republic', 'tsjekkia', 'poland', 'polen', 'hungary', 'ungarn', 'slovakia',
  'brazil', 'brasil', 'colombia', 'argentina', 'chile', 'peru', 'mexico', 'usa', 'canada', 'nepal', 'india', 'south africa', 'sør-afrika',
  'morocco', 'marokko', 'australia', 'new zealand', 'new zealand', 'great britain', 'england', 'scotland', 'skottland', 'wales', 'ireland', 'irland',
  'cyprus', 'kypros', 'malta', 'thailand', 'indonesia', 'philippines', 'filippinene', 'japan', 'china', 'kina', 'georgia', 'armenia', 'kenya', 'uganda']);

// Retninger og merkenavn på engelsk og spansk, som kilden bruker utenfor Norden
const EN_DIR = { n: 'N', ne: 'NE', e: 'E', se: 'SE', s: 'S', sw: 'SW', w: 'W', nw: 'NW', nnw: 'NW', nne: 'NE', ssw: 'SW', sse: 'SE', wnw: 'NW', wsw: 'SW', ene: 'NE', ese: 'SE',
  north: 'N', south: 'S', east: 'E', west: 'W', northeast: 'NE', northwest: 'NW', southeast: 'SE', southwest: 'SW', 'north-east': 'NE', 'north-west': 'NW',
  'south-east': 'SE', 'south-west': 'SW', norte: 'N', sur: 'S', este: 'E', oeste: 'W', poniente: 'W', levante: 'E',
  ø: 'E', v: 'W', nø: 'NE', nv: 'NW', sø: 'SE', sv: 'SW' };
const NB_DIR = { N: 'Nord', NE: 'Nordøst', E: 'Øst', SE: 'Sørøst', S: 'Sør', SW: 'Sørvest', W: 'Vest', NW: 'Nordvest' };
// Forkortet retning sist i navnet, med store bokstaver («Dønnamannen SØ», «Hangur NV»)
const DIR_TAIL = /\s+(N|S|Ø|V|E|W|NØ|NV|SØ|SV|NE|NW|SE|SW)$/;
// Ord som ikke er et stedsnavn alene («Tromsø Alpinsenter» skal ikke bli «Alpinsenter»)
const GENERIC = new Set(['alpinsenter', 'alpinsenteret', 'alpinbakken', 'skisenter', 'skisenteret', 'stolheisen', 'heisen', 'fotballbanen', 'golfbanen',
  'hoppbakken', 'starten', 'start', 'toppen', 'topp', 'kursbakke', 'kursbakken', 'skolebakke', 'skolebakken', 'stranda', 'flyplass', 'flyplassen', 'flystripa', 'flystripe', 'jordet', 'fjellet']);
// Stedsnavn på fjell og høyder: de er ikke områder selv om de står først i mange navn («Storfjellet, …»)
const TERRAIN = /(fjell|fjellet|tind|tinden|toppen|heia|heii|haugen|åsen|kollen|nuten|hornet|varden|aksla|bakken|berget|kammen|nibba|egga|lia|lie|hatten|knuten|skaret|tuva|kampen|ryggen)$/;
// En del som bare er retninger («SE and SW», «N/NW», «"Levante" SE and SW», «West take-off»)
const DIR_FILL = new Set(['and', 'og', 'take', 'off', 'takeoff', 'launch', 'start', 'starten', 'side', 'face']);
const isDirPart = (p, quoted = null) => { const t = String(p).toLowerCase().replace(/["«»]/g, '').split(/[\s/&+,-]+/).filter(Boolean)
  .filter((w, i, a) => !(quoted && i === 0 && a.length > 1 && w === quoted.toLowerCase()));
  return t.some((w) => w in EN_DIR) && t.every((w) => w in EN_DIR || DIR_FILL.has(w)); };
const HEIGHT = /\b\d{2,4}\s*(?:m\.?\s*o\.?\s*h\.?|moh|m\s*asl|masl|m)\b\.?/gi;

/**
 * Navnet vi viser for en start: { name, start, sure }. areas: områder i små bokstaver (kommune, sted, fylke, region,
 * land, og områder som står først i mange navn). Navnet er aldri tomt: uten noe bedre er det navnet hos kilden.
 */
export function startName(raw, { areas = new Set() } = {}) {
  const orig = clean(raw);
  if (!orig) return { name: '', start: null, sure: false };
  // Det åpenbare: land sist, høyde og anførselstegn. Teksten i anførselstegn er navnet på starten («"Levante" SE»).
  let s = orig, quoted = null;
  s = s.replace(/["«»“”]([^"«»“”]{1,30})["«»“”]/g, (m, t) => { quoted ||= t.trim(); return ' ' + t + ' '; });
  const parts0 = s.split(/\s*,\s*|\.\s+(?=[A-ZÆØÅ])|\.(?=[A-ZÆØÅ])/).map((x) => x.trim()).filter(Boolean);
  while (parts0.length > 1 && COUNTRIES.has(parts0[parts0.length - 1].toLowerCase().replace(/\.$/, ''))) parts0.pop();
  s = parts0.join(', ').replace(HEIGHT, ' ').replace(/\(\s*\)/g, ' ').replace(/\s+,/g, ',').replace(/\s+/g, ' ').replace(/[\s,.-]+$/, '').trim();
  const light = clean(s, MAX) || clean(orig, MAX);
  // Retningsdeler sist blir starten
  const parts = s.split(/\s*,\s*/).filter(Boolean);
  let start = null;
  while (parts.length > 1 && isDirPart(parts[parts.length - 1], quoted)) { const d = parts.pop(); start = start ? d + ', ' + start : d; }
  const p = parseName(parts.join(', '), { areas });
  let name = p.name.replace(/\s*-\s*start(?:en)?$/i, '').trim() || p.name;
  const tail = name.match(DIR_TAIL);
  if (tail && name.slice(0, tail.index).trim()) { p.start ||= NB_DIR[EN_DIR[tail[1].toLowerCase()]]; name = name.slice(0, tail.index).trim(); }
  if (!p.start && start) { const d = start.replace(/["«»]/g, '').trim(); p.start = d.length <= 30 ? d : null; }
  const words = name.toLowerCase().split(/\s+/);
  // Ord med bare store bokstaver hos kilden er ofte en klubbkode («TPGK»), ikke et stedsnavn
  const caps = new Set((orig.match(/(?<![\p{L}])[A-ZÆØÅ]{3,}(?![\p{L}])/gu) || []).map((w) => w.toLowerCase()));
  // Sikkert bare uten merker og uten deler vi ikke kjenner, og når navnet er et ord med minst tre bokstaver
  const unknown = p.aliases.filter((a) => !areas.has(a.toLowerCase()) && !isDirPart(a));
  const sure = !p.flags.length && !unknown.length && /\p{L}{3}/u.test(name) && !areas.has(name.toLowerCase()) && name.length <= 60
    && !GENERIC.has(words[0]) && !GENERIC.has(words[words.length - 1]) && !/[A-ZÆØÅ]{3}/.test(name)
    && !words.some((w) => caps.has(w));
  return { name: sure ? name : light, start: sure ? p.start || null : null, sure, cat: sure ? p.cat : null, club: sure ? p.club : null };
}

/** Områdene for én start: fra posisjonen (geo), regionen hos kilden og områdene som står først i mange navn. */
export function areasOf(base, row = {}) {
  const out = new Set(base);
  for (const k of ['municipality', 'locality', 'county', 'region', 'src_region']) {
    const v = clean(row[k], 80).toLowerCase();
    if (v) { out.add(v); for (const w of v.split(/\s+og\s+|\s*-\s*|\s*\/\s*/)) if (w.length >= 3) out.add(w); }
  }
  return out;
}

const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180));

/**
 * Områder fra navnene selv: det som står først i minst min navn (før komma eller « - »), der startene ligger mer enn
 * spreadKm fra hverandre. Startene på samme fjell («Blåtinden, Nord», «Blåtinden, Sør») ligger tett, et område gjør ikke.
 */
export function areasFromRows(rows, { min = 3, spreadKm = 6 } = {}) {
  const by = new Map();
  for (const r of rows) {
    const parts = clean(r.name).split(/\s*,\s*|\s+-\s+|\.(?=[A-ZÆØÅ])/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (parts.length < 2 || !Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
    (by.get(parts[0]) || by.set(parts[0], []).get(parts[0])).push(r);
  }
  const out = new Set();
  for (const [k, list] of by) {
    if (list.length < min || TERRAIN.test(k)) continue;
    let far = 0;
    for (let i = 0; i < list.length && far <= spreadKm; i++) for (let j = i + 1; j < list.length; j++) far = Math.max(far, km(list[i], list[j]));
    if (far > spreadKm) out.add(k);
  }
  return out;
}

// ---------- Jobben ----------
// Versjonen av regelen: øk den når startName endres, så alle navnene regnes ut på nytt
export const NAME_V = 1;
const GEO_PER_RUN = 150;
// Oppslaget i værtjenesten dekker Norge, Sverige og Finland. Utenfor boksen brukes regionen hos kilden.
const NORDIC = (lat, lon) => lat >= 54.5 && lat <= 71.5 && lon >= 4 && lon <= 32;

/**
 * Stedsnivåene for inntil GEO_PER_RUN starter, fra værtjenesten (WX.placeOf), og vårt navn for startene som er nye eller
 * har fått stedsnivåene. Uten svar prøves starten igjen etter et døgn. Starter utenfor Norden får regionen hos kilden.
 */
export async function startNamesJob(env, limit = GEO_PER_RUN) {
  const db = env.DB, now = Date.now();
  let looked = 0, found = 0;
  const { results: todo } = await db.prepare(`SELECT key, lat, lon, geo_try, json_extract(details, '$.region') AS src_region FROM fl_sites
    WHERE geo_at IS NULL AND lat IS NOT NULL AND lon IS NOT NULL AND (geo_try IS NULL OR geo_try < ?2)
    ORDER BY (country_id = '160') DESC LIMIT ?1`).bind(limit, now - 86400e3).all();
  const v = (g, k) => (typeof g?.[k] === 'string' ? clean(g[k], 80) || null : null);
  const stmts = [];
  for (const r of todo) {
    if (!NORDIC(r.lat, r.lon) || typeof env.WX?.placeOf !== 'function') {
      if (NORDIC(r.lat, r.lon)) continue; // venter på værtjenesten
      stmts.push(db.prepare('UPDATE fl_sites SET region = ?1, geo_at = ?2, disp_v = NULL WHERE key = ?3').bind(clean(r.src_region, 80) || null, now, r.key));
      continue;
    }
    let g = null;
    looked++;
    try { g = await env.WX.placeOf(r.lat, r.lon); } catch { g = null; }
    // Uten svar to ganger med et døgn imellom ligger starten utenfor landene med oppslag (f.eks. i Danmark): da brukes
    // regionen hos kilden, som utenfor Norden
    if (!g || typeof g !== 'object') {
      stmts.push(r.geo_try ? db.prepare('UPDATE fl_sites SET region = ?1, geo_at = ?2, geo_try = NULL, disp_v = NULL WHERE key = ?3').bind(clean(r.src_region, 80) || null, now, r.key)
        : db.prepare('UPDATE fl_sites SET geo_try = ?1 WHERE key = ?2').bind(now, r.key));
      continue;
    }
    found++;
    stmts.push(db.prepare(`UPDATE fl_sites SET country = ?1, region = ?2, county = ?3, municipality = ?4, locality = ?5, geo_at = ?6, geo_try = NULL, disp_v = NULL
      WHERE key = ?7`).bind(v(g, 'country'), v(g, 'region'), v(g, 'county'), v(g, 'municipality'), v(g, 'locality'), now, r.key));
  }
  for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
  // Navnene: bare når noe er nytt, men da med områdene fra alle startene
  const need = await db.prepare('SELECT COUNT(*) AS n FROM fl_sites WHERE disp_v IS NOT ?1').bind(NAME_V).first();
  let named = 0;
  if (need?.n) {
    const { results: all } = await db.prepare(`SELECT key, name, lat, lon, disp, disp_start, disp_sure, disp_v, region, county, municipality, locality,
      json_extract(details, '$.region') AS src_region FROM fl_sites LIMIT 100000`).all();
    const base = new Set([...areasFromRows(all), ...COUNTRIES]);
    const up = [];
    for (const r of all) {
      if (r.disp_v === NAME_V) continue;
      const x = startName(r.name, { areas: areasOf(base, r) });
      up.push(db.prepare('UPDATE fl_sites SET disp = ?1, disp_start = ?2, disp_sure = ?3, disp_v = ?4 WHERE key = ?5')
        .bind(x.name || null, x.start, x.sure ? 1 : 0, NAME_V, r.key));
    }
    for (let i = 0; i < up.length; i += 100) await db.batch(up.slice(i, i + 100));
    named = up.length;
  }
  return { looked, found, named };
}

/**
 * Navnene vi viser, etter navnet hos kilden: { [navn hos kilden]: [vårt navn, område] }. Bare der de er ulike, eller
 * der området er kjent. Steder eieren har godkjent (places), går foran regelen.
 */
export async function startNames(env) {
  const { results } = await env.DB.prepare(`SELECT f.name, f.disp, COALESCE(p.municipality, f.municipality, f.locality, f.region) AS area, p.name AS place
    FROM fl_sites f LEFT JOIN place_starts s ON s.start_id = f.start_id LEFT JOIN places p ON p.id = s.place_id
    WHERE f.name IS NOT NULL AND (p.name IS NOT NULL OR (f.disp IS NOT NULL AND f.disp <> f.name) OR f.municipality IS NOT NULL OR f.region IS NOT NULL) LIMIT 100000`).all();
  const out = {};
  for (const r of results) out[r.name] = [r.place || r.disp || r.name, r.area || null];
  return out;
}

/** Vårt navn for noen navn hos kilden: Map(navn hos kilden → vårt navn). Navn som ikke finnes, er ikke med. */
export async function displayNames(db, raws) {
  const list = [...new Set(raws.filter((x) => typeof x === 'string' && x))].slice(0, 500);
  if (!list.length) return new Map();
  const { results } = await db.prepare(`SELECT f.name, COALESCE(p.name, f.disp) AS disp FROM fl_sites f LEFT JOIN place_starts s ON s.start_id = f.start_id
    LEFT JOIN places p ON p.id = s.place_id WHERE f.name IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(list)).all();
  return new Map(results.filter((r) => r.disp).map((r) => [r.name, r.disp]));
}
