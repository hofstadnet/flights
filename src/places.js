// Steder og starter (beslutning 0036): ett startsted per fjell, med startene under. Hver start er ett startsted hos
// kilden (start-ID), med retning og kategori. Turene peker fortsatt på start-ID-en, så stedene er bare et lag oppå:
// import, statistikk og gamle lenker (#/flysted/fl-<id>) virker som før, og navnet hos kilden står på stedssiden.
//
// - Navnet på stedet er stedsnavnet, uten kommune, klubb, kategori, retning og høyde (parseName). Kommunen og de andre
//   stedsnivåene kommer fra værtjenesten over bindingen (WX.placeOf), som slår dem opp på samme måte som for stasjonene.
// - Bare eieren lager og endrer steder. Forslagene (suggestions) regnes ut fra registeret og startstedene hos kilden
//   med flest klubbturer, og eieren godkjenner hvert sted med startene sine.
// - Turer per retning (directions) bruker klubbturene og er bare for eieren, aldri i /api/v1 eller MCP.
// - Stedene i registeret beholder id-en sin (register.sites[].site). Andre steder får id-en «p<start-ID>».

import { int } from './db.js';
import { extCtx, flRow } from './flsites.js';
import { loadSources, pick } from './sources.js';
import { NAME_V, startNames } from './startnames.js';

export const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const MAX_STARTS = 20, MAX_NAME = 80, MAX_ALIASES = 20, MIN_FLIGHTS = 20, GROUP_KM = 3, GEO_PER_RUN = 20;

export function placesSchema(db) {
  return db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS places (id TEXT PRIMARY KEY, name TEXT NOT NULL, club TEXT, aliases TEXT,
      lat REAL, lon REAL, country TEXT, region TEXT, county TEXT, municipality TEXT, locality TEXT, geo_at INTEGER, geo_try INTEGER,
      updated_at INTEGER, updated_by TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS place_starts (start_id TEXT PRIMARY KEY, place_id TEXT NOT NULL, label TEXT, cat TEXT,
      updated_at INTEGER)`),
    db.prepare('CREATE INDEX IF NOT EXISTS place_starts_place ON place_starts (place_id)'),
  ]);
}

// ---------- Navnet ----------
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const CAT = /\b(PPG|SPG|HG|PG|RC|kursbakke|skolebakke|vinsjestart|vinsj)\b/i;
const DIR_WORDS = { nord: 'Nord', sør: 'Sør', syd: 'Sør', øst: 'Øst', vest: 'Vest', nordøst: 'Nordøst', nordvest: 'Nordvest', sørøst: 'Sørøst', sørvest: 'Sørvest' };
const DIR_RE = /(?:^|[\s,-])(nordøst|nordvest|sørøst|sørvest|nord|sør|syd|øst|vest)(?:-?\s*(?:start(?:en)?|topp(?:en)?|vendt))?$/i;
const PART_RE = /(?:^|\s)((?:øvre|nedre|hoved)\s*start(?:en)?|hovedstarten|toppen)$/i;
const CLUB_RE = /\b(riksanlegget|[a-zæøå]*klubb(?:en)?|[a-zæøå]{0,6}(?:pgk|hpk|hgk))\b/i;
const FLAG_RE = /duplikat-?|\(?\s*ikke bruk\s*\)?|\bstengt\b/gi;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Deler navnet fra kilden i stedsnavn og resten: { name, start, cat, club, aliases, flags }. areas er navn på kommuner,
 * øyer og områder (små bokstaver) som tas bort når de står som egen del. Er det fortsatt flere deler igjen, er den første
 * stedet og resten alias. Navnet er et forslag: eieren retter det før stedet lagres.
 */
export function parseName(raw, { areas = new Set() } = {}) {
  let s = clean(raw, 200);
  const flags = [];
  if (/duplikat|ikke bruk/i.test(s)) flags.push('duplikat');
  if (/\bstengt\b/i.test(s)) flags.push('stengt');
  s = s.replace(FLAG_RE, ' ').replace(/[«»"`']/g, '').replace(/\s+/g, ' ').trim();
  const out = { name: '', start: null, cat: null, club: null, aliases: [], flags };
  // Parentesene: høyde tas bort, kategori og klubb til egne felt, resten blir alias
  s = s.replace(/\(([^)]*)\)/g, (m, inner) => {
    const t = inner.trim();
    if (!t || /^\d+\s*m\.?\s*o\.?\s*h\.?$/i.test(t)) return ' ';
    if (CAT.test(t) && t.replace(CAT, '').replace(/[\s,/]/g, '') === '') { out.cat ||= t.match(CAT)[1]; return ' '; }
    if (CLUB_RE.test(t)) { out.club ||= t; return ' '; }
    out.aliases.push(t);
    return ' ';
  }).replace(/\b\d+\s*m\.?\s*o\.?\s*h\.?/gi, ' ').replace(/\s+/g, ' ').trim();
  // Delene: komma, « - », skråstrek og punktum rett foran en stor bokstav skiller
  let parts = s.split(/\s*,\s*|\s+-\s+|\s*\/\s*|\.(?=[A-ZÆØÅ])/).map((x) => x.trim()).filter(Boolean);
  const isArea = (p) => { const k = p.toLowerCase(); return areas.has(k) || [...areas].some((a) => a.length >= 4 && (k === a + 'a' || a === k + 'a')); };
  if (!parts.length) { out.name = clean(raw, MAX_NAME); return out; }
  const kept = parts.filter((p) => !isArea(p));
  parts = kept.length ? kept : parts.slice(-1);
  // Område foran uten komma («Bodø Keiservarden»): første ord tas bort når det er et kjent område
  let first = parts[0].replace(/\s+/g, ' ');
  const words = first.split(' ');
  while (words.length > 1 && isArea(words[0])) words.shift();
  first = words.join(' ');
  // Kategori og klubb i selve navnet
  const cat = first.match(CAT);
  if (cat && first.replace(CAT, '').trim()) { out.cat ||= cat[1]; first = first.replace(CAT, ' ').replace(/\s+/g, ' ').replace(/\s+start$/i, '').trim(); }
  const club = first.match(CLUB_RE);
  if (club && first.replace(CLUB_RE, '').trim()) { out.club ||= club[1]; first = first.replace(CLUB_RE, ' ').replace(/\s+/g, ' ').trim(); }
  // Retning eller del av fjellet sist i navnet blir starten
  const d = first.match(DIR_RE);
  if (d && first.slice(0, d.index).trim()) { out.start = DIR_WORDS[d[1].toLowerCase()]; first = first.slice(0, d.index).trim(); }
  const pt = !out.start && first.match(PART_RE);
  if (pt && first.slice(0, pt.index).trim()) { out.start = cap(pt[1].toLowerCase().replace(/\s+/g, ' ')); first = first.slice(0, pt.index).trim(); }
  if (first === first.toUpperCase() && /[A-ZÆØÅ]{3}/.test(first)) first = first.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
  out.name = clean(first.replace(/[\s,.-]+$/, ''), MAX_NAME) || clean(raw, MAX_NAME);
  for (const p of parts.slice(1)) if (!isArea(p) && !DIR_RE.test(' ' + p) && !CAT.test(p)) out.aliases.push(p);
  out.aliases = [...new Set(out.aliases.map((a) => clean(a, MAX_NAME)).filter((a) => a && a.toLowerCase() !== out.name.toLowerCase()))];
  return out;
}

/** Områder fra navnene selv: deler som står først i minst min navn, med ulike steder etter seg. Små bokstaver. */
export function areasFrom(names, min = 3) {
  const n = new Map();
  for (const raw of names) {
    const parts = clean(raw, 200).split(/\s*,\s*|\s+-\s+|\.(?=[A-ZÆØÅ])/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (parts.length > 1) n.set(parts[0], (n.get(parts[0]) || 0) + 1);
  }
  return new Set([...n].filter(([, c]) => c >= min).map(([k]) => k));
}

// Kjerneordet i et navn: det lengste ordet som ikke er en retning, en del eller et vanlig ord
const COMMON = new Set(['start', 'starten', 'toppen', 'topp', 'nedre', 'øvre', 'hovedstarten', 'landing', 'kursbakke', 'skolebakke', 'fjellet', 'nord', 'sør', 'øst', 'vest', 'nordøst', 'nordvest', 'sørøst', 'sørvest', 'ved', 'og']);
export const coreWord = (name) => (String(name || '').toLowerCase().match(/[\p{L}]{4,}/gu) || []).filter((w) => !COMMON.has(w)).sort((a, b) => b.length - a.length)[0] || null;

export function km(a, b) {
  const la = ((a.lat + b.lat) / 2) * (Math.PI / 180);
  return Math.hypot((a.lat - b.lat) * 111.195, (a.lon - b.lon) * 111.195 * Math.cos(la));
}

/**
 * Grupperer startstedene ([{ startId, name, lat, lon, ... }]) i forslag til steder: samme kjerneord i det rensede navnet
 * og høyst maxKm mellom to av dem (kjeder telles). Gir [[start, …]], største gruppe først.
 */
export function groupStarts(starts, { areas = new Set(), maxKm = GROUP_KM } = {}) {
  const list = starts.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon)).map((s) => ({ ...s, parsed: parseName(s.name, { areas }) }));
  const parent = list.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const byWord = new Map();
  list.forEach((s, i) => { const w = coreWord(s.parsed.name); if (w) { if (!byWord.has(w)) byWord.set(w, []); byWord.get(w).push(i); } });
  for (const ix of byWord.values()) {
    for (let a = 0; a < ix.length; a++) for (let b = a + 1; b < ix.length; b++) if (km(list[ix[a]], list[ix[b]]) <= maxKm) parent[find(ix[a])] = find(ix[b]);
  }
  const groups = new Map();
  list.forEach((s, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); });
  return [...groups.values()].map((g) => g.sort((a, b) => (b.flights || 0) - (a.flights || 0))).sort((a, b) => b.length - a.length || (b[0].flights || 0) - (a[0].flights || 0));
}

/** Retningene til en start fra vindrosen hos kilden: høyst tre retninger gir retningen, flere sier ingenting. */
export const sectorOf = (dirs) => (Array.isArray(dirs) && dirs.length >= 1 && dirs.length <= 3 ? dirs.filter((d) => DIRS.includes(d)) : null);
/** Retningen ved avgang i sporet (grader) til en av de åtte retningene. */
export const dirOfHeading = (deg) => (Number.isFinite(deg) ? DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8] : null);

// ---------- Lagring ----------
// Samme form som id-ene til flystedene i registeret og egne steder (src/sitewx.js)
const okId = (s) => (/^[A-Za-z0-9_-]{1,64}$/.test(String(s || '')) ? String(s) : null);
const okStart = (s) => (/^\d{1,9}$/.test(String(s ?? '')) ? String(s) : null);
const parseJson = (t, d) => { try { return t ? JSON.parse(t) : d; } catch { return d; } };

/** Sjekker et sted fra eieren: { id, name, club, aliases, starts: [{ startId, label, cat }] }. Gir stedet, eller { error }. */
export function checkPlace(b) {
  const id = okId(b?.id), name = clean(b?.name, MAX_NAME);
  if (!id) return { error: 'Ugyldig id' };
  if (!name) return { error: 'Mangler navn' };
  const starts = (Array.isArray(b.starts) ? b.starts : []).map((x) => ({ startId: okStart(x?.startId), label: clean(x?.label, 40) || null, cat: clean(x?.cat, 20) || null })).filter((x) => x.startId);
  if (!starts.length) return { error: 'Stedet må ha minst én start' };
  if (starts.length > MAX_STARTS) return { error: `Høyst ${MAX_STARTS} starter per sted` };
  if (new Set(starts.map((x) => x.startId)).size !== starts.length) return { error: 'Samme start to ganger' };
  const aliases = [...new Set((Array.isArray(b.aliases) ? b.aliases : []).map((a) => clean(a, MAX_NAME)).filter(Boolean))].slice(0, MAX_ALIASES);
  return { id, name, club: clean(b.club, 60) || null, aliases, starts };
}

const FIRST_POS = (col) => `(SELECT f.${col} FROM place_starts s JOIN fl_sites f ON f.key = 's' || s.start_id WHERE s.place_id = places.id ORDER BY s.rowid LIMIT 1)`;
async function savePlace(db, p, by, now = Date.now()) {
  const first = await db.prepare("SELECT lat, lon FROM fl_sites WHERE key = 's' || ?1 AND lat IS NOT NULL").bind(p.starts[0].startId).first();
  const ids = JSON.stringify(p.starts.map((x) => x.startId));
  // Stedene som mister en start hit, får posisjonen fra den første starten de har igjen, og slås opp på nytt
  const losing = (await db.prepare('SELECT DISTINCT place_id FROM place_starts WHERE place_id != ?1 AND start_id IN (SELECT value FROM json_each(?2))').bind(p.id, ids).all()).results.map((r) => r.place_id);
  const old = await db.prepare('SELECT lat, lon FROM places WHERE id = ?1').bind(p.id).first();
  const moved = !old || old.lat !== (first?.lat ?? null) || old.lon !== (first?.lon ?? null);
  await db.batch([
    // En start hører bare til ett sted: flyttes den, går den ut av det gamle
    db.prepare('DELETE FROM place_starts WHERE place_id = ?1 OR start_id IN (SELECT value FROM json_each(?2))').bind(p.id, ids),
    db.prepare(`INSERT INTO places (id, name, club, aliases, lat, lon, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
      ON CONFLICT (id) DO UPDATE SET name = ?2, club = ?3, aliases = ?4, lat = ?5, lon = ?6, updated_at = ?7, updated_by = ?8
        ${moved ? ', geo_at = NULL, geo_try = NULL' : ''}`).bind(p.id, p.name, p.club, JSON.stringify(p.aliases), first?.lat ?? null, first?.lon ?? null, now, by),
    ...p.starts.map((x) => db.prepare('INSERT INTO place_starts (start_id, place_id, label, cat, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(x.startId, p.id, x.label, x.cat, now)),
    // Steder uten starter igjen fjernes
    db.prepare('DELETE FROM places WHERE id != ?1 AND NOT EXISTS (SELECT 1 FROM place_starts s WHERE s.place_id = places.id)').bind(p.id),
    db.prepare(`UPDATE places SET lat = ${FIRST_POS('lat')}, lon = ${FIRST_POS('lon')}, geo_at = NULL, geo_try = NULL WHERE id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(losing)),
  ]);
}

const GEO = ['country', 'region', 'county', 'municipality', 'locality'];
/** Stedene med startene, navnet hos kilden og lenken, for start-ID-ene eller id-ene (eller alle). */
export async function placesFor(env, { starts = null, ids = null } = {}) {
  const db = env.DB;
  let where = '1', bind = [];
  if (starts) { where = 'p.id IN (SELECT place_id FROM place_starts WHERE start_id IN (SELECT value FROM json_each(?1)))'; bind = [JSON.stringify(starts)]; }
  else if (ids) { where = 'p.id IN (SELECT value FROM json_each(?1))'; bind = [JSON.stringify(ids)]; }
  const { results: ps } = await db.prepare(`SELECT p.* FROM places p WHERE ${where} ORDER BY p.name LIMIT 2000`).bind(...bind).all();
  if (!ps.length) return [];
  // Én rad i fl_sites per start (nøkkelen er «s» + start-ID-en), og start-ID-en fra place_starts også når raden mangler
  const { results: ss } = await db.prepare(`SELECT s.start_id AS sid, s.place_id, s.label, s.cat, f.key, f.start_id, f.country_id, f.name, f.lat, f.lon, f.ele, f.details
    FROM place_starts s LEFT JOIN fl_sites f ON f.key = 's' || s.start_id
    WHERE s.place_id IN (SELECT value FROM json_each(?1)) ORDER BY s.rowid`).bind(JSON.stringify(ps.map((p) => p.id))).all();
  const ctx = await extCtx(env), by = new Map();
  for (const r of ss) {
    const fl = r.key ? flRow(r, ctx) : null;
    r.start_id = r.sid;
    if (!by.has(r.place_id)) by.set(r.place_id, []);
    by.get(r.place_id).push({ startId: r.start_id, label: r.label, cat: r.cat, sourceName: fl?.name || null, lat: fl?.lat ?? null, lon: fl?.lon ?? null, ele: fl?.ele ?? null,
      dirs: fl?.details?.directions || [], url: fl?.url || null });
  }
  return ps.map((p) => ({ id: p.id, name: p.name, club: p.club, aliases: parseJson(p.aliases, []), lat: p.lat, lon: p.lon,
    ...Object.fromEntries(GEO.map((k) => [k, p[k] ?? null])), starts: by.get(p.id) || [] }));
}

// ---------- Forslagene ----------
/**
 * Forslag til steder for eieren: stedene i registeret først (med startene som er koblet til dem), så startstedene i
 * Norge med minst MIN_FLIGHTS klubbturer, gruppert med startstedene rundt som har samme kjerneord. Starter som alt hører
 * til et sted, er ikke med. ext: databasen med klubbturene, owner: eieren.
 */
export async function suggestions(env, ext, owner, { min = MIN_FLIGHTS, limit = 200 } = {}) {
  const db = env.DB;
  const taken = new Set((await db.prepare('SELECT start_id FROM place_starts').all()).results.map((r) => r.start_id));
  const done = new Set((await db.prepare('SELECT id FROM places').all()).results.map((r) => r.id));
  const counts = new Map();
  if (ext) {
    const { results } = await ext.prepare(`SELECT start_id, COUNT(*) AS n FROM ext_flights WHERE owner = ?1 AND start_id IS NOT NULL
      AND copy_of IS NULL GROUP BY start_id`).bind(owner).all();
    for (const r of results) counts.set(String(r.start_id), r.n);
  }
  const { results: all } = await db.prepare("SELECT start_id, name, lat, lon, ele, details FROM fl_sites WHERE country_id = '160' AND start_id IS NOT NULL AND lat IS NOT NULL").all();
  const areas = areasFrom(all.map((r) => r.name));
  const site = (r) => ({ startId: String(r.start_id), name: r.name, lat: r.lat, lon: r.lon, ele: r.ele, flights: counts.get(String(r.start_id)) || 0 });
  const free = all.filter((r) => !taken.has(String(r.start_id))).map(site);
  const out = [];
  // Registeret: navnet derfra, startene fra teksten om stedet og startstedene innen GROUP_KM med samme kjerneord
  const cfg = await loadSources(env);
  const reg = (pick(cfg, 'register.sites') || []).filter((s) => s.kind === 'launch' && s.main && okId(s.site));
  const { results: texts } = await db.prepare('SELECT site, data FROM site_texts').all();
  const linked = new Map(texts.map((t) => [t.site, (parseJson(t.data, {}).startIds || []).map(String)]));
  const used = new Set();
  for (const s of reg) {
    if (done.has(s.site)) continue;
    const w = coreWord(s.siteName);
    const ids = new Set((linked.get(s.site) || []).filter((id) => !taken.has(id) && !used.has(id)));
    for (const f of free) if (!used.has(f.startId) && w && coreWord(parseName(f.name, { areas }).name) === w && km(s, f) <= GROUP_KM) ids.add(f.startId);
    const starts = free.filter((f) => ids.has(f.startId)).sort((a, b) => b.flights - a.flights);
    starts.forEach((f) => used.add(f.startId));
    if (!starts.length) continue;
    out.push(proposal(s.site, s.siteName, starts, areas, true));
  }
  for (const g of groupStarts(free.filter((f) => !used.has(f.startId)), { areas })) {
    if (!g.some((f) => f.flights >= min)) continue;
    // Id-en er «p» + den første starten som ikke alt er id for et lagret sted, så et forslag aldri skriver over et sted
    const pid = g.map((f) => 'p' + f.startId).find((x) => !done.has(x));
    if (pid) out.push(proposal(pid, parseName(g[0].name, { areas }).name, g, areas, false));
  }
  out.sort((a, b) => Number(b.register) - Number(a.register) || b.flights - a.flights);
  return { suggestions: out.slice(0, limit), total: out.length, min };
}

function proposal(id, name, starts, areas, register) {
  const ps = starts.map((f) => ({ ...f, parsed: parseName(f.name, { areas }) }));
  const club = ps.map((f) => f.parsed.club).find(Boolean) || null;
  const aliases = [...new Set(ps.flatMap((f) => [f.parsed.name, ...f.parsed.aliases]).filter((a) => a && a.toLowerCase() !== name.toLowerCase()))].slice(0, MAX_ALIASES);
  const far = Math.max(0, ...ps.flatMap((a) => ps.map((b) => km(a, b))));
  return { id, name, club, aliases, register, flights: ps.reduce((n, f) => n + f.flights, 0), spanKm: Math.round(far * 10) / 10,
    starts: ps.map((f) => ({ startId: f.startId, sourceName: f.name, label: f.parsed.start, cat: f.parsed.cat, flights: f.flights, flags: f.parsed.flags, lat: f.lat, lon: f.lon })) };
}

// ---------- Turer per retning ----------
/**
 * Turer per start og retning for et sted (bare eieren): retningen fra vindrosen når starten har høyst tre retninger,
 * ellers fra avgangen i sporet når sporet er analysert. Resten telles som uten retning.
 */
export async function directions(env, ext, owner, place) {
  const ids = place.starts.map((s) => s.startId);
  const { results: counts } = await ext.prepare(`SELECT f.start_id, COUNT(*) AS n FROM json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = j.value
    WHERE f.copy_of IS NULL GROUP BY f.start_id`).bind(owner, JSON.stringify(ids)).all();
  const n = new Map(counts.map((r) => [String(r.start_id), r.n]));
  const wide = place.starts.filter((s) => !sectorOf(s.dirs)).map((s) => s.startId);
  const heads = new Map();
  if (wide.length) {
    const { results } = await ext.prepare(`SELECT f.start_id, json_extract(s.data, '$.to[3]') AS h, COUNT(*) AS n
      FROM json_each(?2) j CROSS JOIN ext_flights f ON f.owner = ?1 AND f.start_id = j.value
      JOIN ext_track_stats s ON s.owner = f.owner AND s.id = f.id
      WHERE f.copy_of IS NULL AND json_type(s.data, '$.to[3]') IN ('integer', 'real') GROUP BY f.start_id, CAST(json_extract(s.data, '$.to[3]') / 45.0 + 0.5 AS INTEGER) % 8`).bind(owner, JSON.stringify(wide)).all();
    for (const r of results) { const d = dirOfHeading(r.h); if (!d) continue; const m = heads.get(String(r.start_id)) || {}; m[d] = (m[d] || 0) + r.n; heads.set(String(r.start_id), m); }
  }
  const rows = place.starts.map((s) => {
    const total = n.get(s.startId) || 0, sec = sectorOf(s.dirs);
    if (sec) return { startId: s.startId, label: s.label, total, byId: { dirs: sec, n: total }, byTrack: null, unknown: 0 };
    const h = heads.get(s.startId) || {}, known = Object.values(h).reduce((a, b) => a + b, 0);
    return { startId: s.startId, label: s.label, total, byId: null, byTrack: h, unknown: Math.max(0, total - known) };
  });
  const total = rows.reduce((a, r) => a + r.total, 0);
  const top = rows.map((r) => ({ startId: r.startId, n: r.byId ? r.byId.n : Math.max(0, ...Object.values(r.byTrack || {})) })).sort((a, b) => b.n - a.n)[0] || null;
  return { place: place.id, total, unknown: rows.reduce((a, r) => a + r.unknown, 0), top: top?.n ? top.startId : null, rows };
}

// ---------- Stedsnivåene ----------
/** Land, landsdel, fylke, kommune og sted for steder som mangler dem, fra værtjenesten (WX.placeOf). */
export async function placesGeoJob(env, limit = GEO_PER_RUN) {
  if (typeof env.WX?.placeOf !== 'function') return { skipped: 'uten værtjenesten' };
  // Uten svar (punktet er utenfor landene, eller oppslaget feilet) prøves stedet igjen etter et døgn
  const now = Date.now();
  const { results } = await env.DB.prepare(`SELECT id, lat, lon FROM places WHERE geo_at IS NULL AND lat IS NOT NULL AND lon IS NOT NULL
    AND (geo_try IS NULL OR geo_try < ?2) LIMIT ?1`).bind(limit, now - 86400e3).all();
  let found = 0;
  for (const p of results) {
    let g = null;
    try { g = await env.WX.placeOf(p.lat, p.lon); } catch { g = null; }
    if (!g || typeof g !== 'object') { await env.DB.prepare('UPDATE places SET geo_try = ?1 WHERE id = ?2').bind(now, p.id).run(); continue; }
    const v = (k) => (typeof g[k] === 'string' ? clean(g[k], 80) || null : null);
    await env.DB.prepare('UPDATE places SET country = ?1, region = ?2, county = ?3, municipality = ?4, locality = ?5, geo_at = ?6, geo_try = NULL WHERE id = ?7')
      .bind(v('country'), v('region'), v('county'), v('municipality'), v('locality'), now, p.id).run();
    found++;
  }
  return { done: results.length, found };
}

// ---------- Rutene ----------
// GET /places (?start=ID,… | ?id=…): stedene, for alle innloggede (navn og starter er offentlige som registeret).
// GET /places/suggestions, POST /places, POST /places/delete, GET /places/directions?id=: bare eieren.
export async function placeRoutes(path, m, req, env, url, me, h, isOwner, extDbOf) {
  if (path !== '/places' && !path.startsWith('/places/')) return null;
  if (!me) return h.err(401, 'Ikke logget inn');
  if (path === '/places' && m === 'GET') {
    const sp = url.searchParams;
    const starts = (sp.get('start') || '').split(',').map(okStart).filter(Boolean).slice(0, 200);
    const ids = (sp.get('id') || '').split(',').map(okId).filter(Boolean).slice(0, 50);
    // Alle stedene bare uten start og id. En start eller id som ikke er gyldig, gir ingen steder
    if ((sp.has('start') && !starts.length) || (sp.has('id') && !ids.length)) return h.json({ places: [] });
    return h.json({ places: await placesFor(env, starts.length ? { starts } : ids.length ? { ids } : {}) });
  }
  // Navnene vi viser for startene, etter navnet hos kilden (src/startnames.js). Like for alle, så de kan mellomlagres.
  if (path === '/places/names' && m === 'GET') return h.json({ v: NAME_V, names: await startNames(env) }, 200, { 'Cache-Control': 'private, max-age=3600' });
  if (!isOwner) return h.err(403, 'Bare eieren av siden');
  if (path === '/places/suggestions' && m === 'GET') {
    return h.json(await suggestions(env, await extDbOf(), me.id, { min: int(url.searchParams.get('min') ?? undefined, MIN_FLIGHTS, 1, 10000), limit: int(url.searchParams.get('limit') ?? undefined, 200, 1, 1000) }));
  }
  if (path === '/places' && m === 'POST') {
    const p = checkPlace(await h.readBody(req, 64e3));
    if (p.error) return h.err(400, p.error);
    await savePlace(env.DB, p, me.id);
    return h.json({ ok: true, place: (await placesFor(env, { ids: [p.id] }))[0] || null });
  }
  if (path === '/places/delete' && m === 'POST') {
    const id = okId((await h.readBody(req, 1e3))?.id);
    if (!id) return h.err(400, 'Ugyldig id');
    await env.DB.batch([env.DB.prepare('DELETE FROM place_starts WHERE place_id = ?1').bind(id), env.DB.prepare('DELETE FROM places WHERE id = ?1').bind(id)]);
    return h.json({ ok: true });
  }
  if (path === '/places/directions' && m === 'GET') {
    const id = okId(url.searchParams.get('id'));
    const place = id && (await placesFor(env, { ids: [id] }))[0];
    if (!place) return h.err(404, 'Fant ikke stedet');
    const ext = await extDbOf();
    if (!ext) return h.json({ place: id, total: 0, unknown: 0, top: null, rows: [] });
    return h.json(await directions(env, ext, me.id, place));
  }
  return h.err(405, 'Ikke tillatt');
}
