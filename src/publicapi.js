// Åpent API for flyloggen: personlige tokener, REST under /api/v1 og MCP under /api/mcp.
//
// - Tokenene kan bare lese. Bare SHA-256 av tokenet lagres; selve tokenet vises én gang når det lages.
// - /api/v1 og /api/mcp godtar bare «Authorization: Bearer …», aldri økt-cookien. Da kan ikke andre nettsider
//   bruke innloggingen i nettleseren (CSRF), og CORS kan være åpen.
// - Tilgangen er den samme som i appen: egne turer, klubbturer i samme klubb og offentlige turer. Andres turer
//   kommer uten notater og private felt.
// - Loggene får aldri token, spørrestreng eller innhold fra forespørselen.

import { latin1Encode, readTrack } from './tracktext.js';
import { flSearch } from './flsites.js';

const PREFIX = 'fll_';
const MAX_TOKENS = 20;
const MCP_VERSION = '2025-06-18';

export function apiSchema(db) {
  return db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS api_tokens (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT, hash TEXT NOT NULL UNIQUE, hint TEXT, scope TEXT NOT NULL, created_at INTEGER, expires_at INTEGER, last_used INTEGER)'),
    db.prepare('CREATE INDEX IF NOT EXISTS api_tokens_user ON api_tokens (user_id)'),
  ]);
}

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '600' };

// Administrasjon av tokener (krever innlogget økt, kalles fra appen)
export async function tokenRoutes(path, m, req, env, me, h) {
  if (!path.startsWith('/tokens')) return null;
  if (!me) return h.err(401, 'Ikke logget inn');
  if (path === '/tokens' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT id, name, hint, scope, created_at, expires_at, last_used FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC').bind(me.id).all();
    return h.json({ tokens: results });
  }
  if (path === '/tokens' && m === 'POST') {
    const b = await h.readBody(req, 1024);
    const name = String(b.name || '').trim().slice(0, 60) || 'Token';
    const days = [30, 90, 365, 0].includes(+b.days) ? +b.days : 90;
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ?').bind(me.id).first();
    if (n.n >= MAX_TOKENS) return h.err(400, `Du kan ha høyst ${MAX_TOKENS} tokener`);
    const t = PREFIX + h.token(), id = h.token().slice(0, 12);
    await env.DB.prepare('INSERT INTO api_tokens (id, user_id, name, hash, hint, scope, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
      .bind(id, me.id, name, await h.sha256(t), t.slice(0, 8) + '…', 'read', Date.now(), days ? Date.now() + days * 864e5 : null).run();
    return h.json({ id, token: t, name, scope: 'read' });
  }
  const r = path.match(/^\/tokens\/([A-Za-z0-9_-]{1,20})$/);
  if (r && m === 'DELETE') {
    await env.DB.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?').bind(r[1], me.id).run();
    return h.json({ ok: true });
  }
  return h.err(404, 'Ukjent adresse');
}

async function tokenUser(req, env, h) {
  const a = req.headers.get('Authorization') || '';
  const t = a.startsWith('Bearer ') ? a.slice(7).trim() : '';
  if (!t.startsWith(PREFIX) || t.length > 100) return null;
  const row = await env.DB.prepare('SELECT t.id AS tid, t.expires_at, t.last_used, u.* FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.hash = ?').bind(await h.sha256(t)).first();
  if (!row || (row.expires_at && row.expires_at < Date.now())) return null;
  if (!row.last_used || Date.now() - row.last_used > 60000) await env.DB.prepare('UPDATE api_tokens SET last_used = ? WHERE id = ?').bind(Date.now(), row.tid).run();
  return row;
}

async function kvOf(env, userId, key) {
  const r = await env.DB.prepare('SELECT value FROM kv WHERE user_id = ? AND key = ?').bind(userId, key).first();
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
}

// Tur i API-form. Andres turer: uten notater, vinge-id, koblinger og private felt.
function apiFlight(f, own, wingName, owner) {
  const s = f.stats || {};
  const base = {
    id: f.id, date: f.date, start: f.start ? new Date(f.start).toISOString() : null, category: f.category,
    glider: wingName || f.gliderInFile || null, takeoff: f.launchName || null, takeoffId: f.siteId || null, landing: f.landingName || null,
    durationSec: f.duration ?? null, starts: f.starts || 1, hasTrack: !!f.track, visibility: f.visibility,
    stats: f.track ? {
      maxAltM: s.maxAlt ?? null, maxAboveTakeoffM: s.maxAboveTakeoff ?? null, trackKm: s.trackLength != null ? +(s.trackLength / 1000).toFixed(2) : null,
      xc: s.score ? { type: s.score.type, km: +(+s.score.km).toFixed(2), points: +(+s.score.points).toFixed(1) } : null, maxClimbMs: s.maxClimb ?? null, thermals: s.thermals ?? null,
      glideAir: s.glide?.air ?? null, glideGround: s.glide?.ground ?? null, takeoff: s.to ? { lat: s.to[0], lon: s.to[1], altM: s.to[2], headingDeg: s.to[3] } : null,
      landing: s.ld ? { lat: s.ld[0], lon: s.ld[1], altM: s.ld[2] } : null,
    } : null,
    own,
  };
  if (own) return { ...base, notes: f.notes || '', rating: f.rating || 0, wingId: f.wingId || null, flightlog: f.flightlog ? { tripId: f.flightlog.tripId } : null };
  return { ...base, pilot: owner };
}

async function visibleRows(me, env, { mine, from, to }) {
  const q = mine
    ? env.DB.prepare(`SELECT f.id, f.owner, f.data, u.full_name AS owner_full FROM flights f JOIN users u ON u.id = f.owner WHERE f.owner = ?1 AND (?2 IS NULL OR f.date >= ?2) AND (?3 IS NULL OR f.date <= ?3) ORDER BY f.date DESC`).bind(me.id, from, to)
    : env.DB.prepare(`SELECT f.id, f.owner, f.data, u.full_name AS owner_full FROM flights f JOIN users u ON u.id = f.owner
        WHERE (f.owner = ?1 OR f.visibility = 'offentlig' OR (f.visibility = 'klubb' AND ?4 IS NOT NULL AND u.club = ?4)) AND (?2 IS NULL OR f.date >= ?2) AND (?3 IS NULL OR f.date <= ?3) ORDER BY f.date DESC`).bind(me.id, from, to, me.club);
  return (await q.all()).results;
}

async function flightsFor(me, env, opt) {
  const rows = await visibleRows(me, env, opt);
  const wings = new Map(((await kvOf(env, me.id, 'wings')) || []).map((w) => [w.id, w.name]));
  return rows.map((r) => { const f = JSON.parse(r.data); const own = r.owner === me.id; return apiFlight(f, own, own ? wings.get(f.wingId) : null, own ? null : r.owner_full); });
}

const isDate = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

async function stats(me, env, year) {
  const list = (await flightsFor(me, env, { mine: true, from: year ? `${year}-01-01` : null, to: year ? `${year}-12-31` : null }));
  const sum = (k) => list.reduce((s, f) => s + (k(f) || 0), 0);
  const by = (k) => { const m = {}; list.forEach((f) => { const x = k(f) || 'ukjent'; m[x] = m[x] || { flights: 0, hours: 0 }; m[x].flights++; m[x].hours += (f.durationSec || 0) / 3600; }); return Object.fromEntries(Object.entries(m).map(([a, v]) => [a, { flights: v.flights, hours: +v.hours.toFixed(1) }])); };
  return {
    year: year || 'alle', flights: list.length, starts: sum((f) => f.starts), hours: +(sum((f) => f.durationSec) / 3600).toFixed(1),
    xcKm: +sum((f) => f.stats?.xc?.km).toFixed(1), maxAltM: Math.max(0, ...list.map((f) => f.stats?.maxAltM || 0)),
    byCategory: by((f) => f.category), byGlider: by((f) => f.glider), byTakeoff: by((f) => f.takeoff),
  };
}

async function trackText(me, env, id) {
  const row = await env.DB.prepare('SELECT f.owner, f.visibility, u.club AS owner_club FROM flights f JOIN users u ON u.id = f.owner WHERE f.id = ?').bind(id).first();
  if (!row || !(row.owner === me.id || row.visibility === 'offentlig' || (row.visibility === 'klubb' && me.club && row.owner_club === me.club))) return null;
  const obj = await env.TRACKS.get('t/' + id);
  return obj ? { name: obj.customMetadata?.name || id, ...(await readTrack(obj)) } : null;
}

// ---------- REST ----------
async function rest(path, url, me, env, h) {
  const q = url.searchParams;
  if (path === '/v1/me') return h.json({ id: me.id, name: me.full_name || me.name, club: me.club || null });
  if (path === '/v1/flights') {
    const limit = Math.min(500, Math.max(1, +q.get('limit') || 100)), offset = Math.max(0, +q.get('offset') || 0);
    const all = await flightsFor(me, env, { mine: q.get('all') !== '1', from: isDate(q.get('from')), to: isDate(q.get('to')) });
    return h.json({ total: all.length, limit, offset, flights: all.slice(offset, offset + limit) });
  }
  let r = path.match(/^\/v1\/flights\/([A-Za-z0-9_-]{1,64})$/);
  if (r) {
    const row = await env.DB.prepare('SELECT f.owner, f.visibility, f.data, u.club AS owner_club, u.full_name AS owner_full FROM flights f JOIN users u ON u.id = f.owner WHERE f.id = ?').bind(r[1]).first();
    if (!row || !(row.owner === me.id || row.visibility === 'offentlig' || (row.visibility === 'klubb' && me.club && row.owner_club === me.club))) return h.err(404, 'Fant ikke turen');
    const f = JSON.parse(row.data), own = row.owner === me.id;
    const wings = own ? new Map(((await kvOf(env, me.id, 'wings')) || []).map((w) => [w.id, w.name])) : new Map();
    return h.json(apiFlight(f, own, wings.get(f.wingId), own ? null : row.owner_full));
  }
  r = path.match(/^\/v1\/flights\/([A-Za-z0-9_-]{1,64})\/track$/);
  if (r) {
    const t = await trackText(me, env, r[1]);
    if (!t) return h.err(404, 'Fant ikke sporet');
    const latin1 = t.enc === 'latin1';
    return new Response(latin1 ? latin1Encode(t.text) : t.text, { headers: { 'Content-Type': `text/plain; charset=${latin1 ? 'iso-8859-1' : 'utf-8'}`, 'Content-Disposition': `attachment; filename="${t.name.replace(/[^\w.\- ]/g, '_')}"`, 'Cache-Control': 'no-store', ...cors } });
  }
  if (path === '/v1/wings') return h.json({ wings: ((await kvOf(env, me.id, 'wings')) || []).map(({ id, name, category, cls, type, since, active }) => ({ id, name, category, class: cls || null, type: type || null, since, active })) });
  if (path === '/v1/takeoffs') return h.json({ takeoffs: ((await kvOf(env, me.id, 'sites')) || []).filter((s) => s.kind !== 'landing').map(({ site, siteName, lat, lon, ele, source, url: u }) => ({ id: site, name: siteName, lat, lon, eleM: ele ?? null, source: source || null, url: u || null })), note: 'Egne startsteder. Flystedene fra flysteder.hpgt.com finnes i flysteder.hpgt.com/flysteder.geojson.' });
  if (path === '/v1/sites') { const r = await flSearch(env, Object.fromEntries(q)); return r.error ? h.err(400, r.error) : h.json(r); }
  if (path === '/v1/stats') { const y = q.get('year'); return h.json(await stats(me, env, /^\d{4}$/.test(y || '') ? y : null)); }
  return h.err(404, 'Ukjent adresse');
}

// ---------- MCP (JSON-RPC over HTTP, uten økter) ----------
const TOOLS = [
  { name: 'list_flights', description: 'Lister pilotens turer, nyeste først. Valgfritt datofilter (YYYY-MM-DD).', inputSchema: { type: 'object', properties: { from: { type: 'string', description: 'Fra og med dato, YYYY-MM-DD' }, to: { type: 'string', description: 'Til og med dato, YYYY-MM-DD' }, takeoff: { type: 'string', description: 'Del av navnet på startstedet' }, glider: { type: 'string', description: 'Del av vingenavnet' }, limit: { type: 'number', description: 'Høyst så mange (standard 50, maks 500)' } } } },
  { name: 'get_flight', description: 'Henter én tur med nøkkeltall: høyder, strekning, XC, termikk, glidetall, start og landing.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'get_stats', description: 'Oppsummering: antall turer, starter, timer, XC-km og fordeling per gren, vinge og startsted.', inputSchema: { type: 'object', properties: { year: { type: 'number', description: 'Bare dette året' } } } },
  { name: 'list_wings', description: 'Vingene til piloten med gren, type og når de ble tatt i bruk.', inputSchema: { type: 'object', properties: {} } },
  { name: 'search_sites', description: 'Startstedsregisteret fra flightlog.org: ID, navn, posisjon, høyde og beskrivelse. Søk med ID-er, navn, posisjon eller hele land (Norge = 160).', inputSchema: { type: 'object', properties: { start: { type: 'string', description: 'Kommaseparerte start-ID-er' }, q: { type: 'string', description: 'Del av navnet' }, lat: { type: 'number' }, lon: { type: 'number' }, km: { type: 'number', description: 'Radius, standard 10' }, country: { type: 'string', description: 'Land-ID' }, limit: { type: 'number' }, offset: { type: 'number' } } } },
  { name: 'get_track', description: 'Sporfila (IGC, GPX eller KML) for en tur. Kan være stor.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
];

async function callTool(name, a, me, env, h) {
  if (name === 'list_flights') {
    let l = await flightsFor(me, env, { mine: true, from: isDate(a.from), to: isDate(a.to) });
    if (a.takeoff) l = l.filter((f) => (f.takeoff || '').toLowerCase().includes(String(a.takeoff).toLowerCase()));
    if (a.glider) l = l.filter((f) => (f.glider || '').toLowerCase().includes(String(a.glider).toLowerCase()));
    const lim = Math.min(500, Math.max(1, +a.limit || 50));
    return { total: l.length, flights: l.slice(0, lim).map(({ id, date, start, category, glider, takeoff, durationSec, starts, hasTrack, stats: s }) => ({ id, date, start, category, glider, takeoff, durationSec, starts, hasTrack, maxAltM: s?.maxAltM, xcKm: s?.xc?.km })) };
  }
  if (name === 'get_flight') { const r = await rest(`/v1/flights/${String(a.id || '').replace(/[^A-Za-z0-9_-]/g, '')}`, new URL('http://x/'), me, env, h); return r.status === 200 ? r.json() : { error: 'Fant ikke turen' }; }
  if (name === 'get_stats') return stats(me, env, Number.isInteger(+a.year) && a.year ? String(a.year) : null);
  if (name === 'list_wings') { const r = await rest('/v1/wings', new URL('http://x/'), me, env, h); return r.json(); }
  if (name === 'search_sites') return flSearch(env, a || {});
  if (name === 'get_track') { const t = await trackText(me, env, String(a.id || '').replace(/[^A-Za-z0-9_-]/g, '')); return t ? { name: t.name, text: t.text.slice(0, 2e6) } : { error: 'Fant ikke sporet' }; }
  throw Object.assign(new Error('Ukjent verktøy'), { rpc: -32602 });
}

async function mcp(req, me, env, h) {
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST', ...cors } });
  const body = await h.readBody(req, 64 * 1024);
  const one = async (msg) => {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Ugyldig forespørsel' } };
    if (msg.id === undefined) return null; // varsler (f.eks. notifications/initialized) får ikke svar
    const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
    try {
      if (msg.method === 'initialize') return ok({ protocolVersion: MCP_VERSION, capabilities: { tools: {} }, serverInfo: { name: 'flylogg', version: '0.1.0' }, instructions: 'Flyloggen til piloten: turer, nøkkeltall, vinger og spor. Bare lesing.' });
      if (msg.method === 'ping') return ok({});
      if (msg.method === 'tools/list') return ok({ tools: TOOLS });
      if (msg.method === 'tools/call') {
        const res = await callTool(msg.params?.name, msg.params?.arguments || {}, me, env, h);
        return ok({ content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res, isError: !!res?.error });
      }
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Ukjent metode' } };
    } catch (e) { return { jsonrpc: '2.0', id: msg.id, error: { code: e.rpc || -32603, message: e.rpc ? e.message : 'Noe gikk galt' } }; }
  };
  const out = Array.isArray(body) ? (await Promise.all(body.slice(0, 20).map(one))).filter(Boolean) : await one(body);
  if (!out || (Array.isArray(out) && !out.length)) return new Response(null, { status: 202, headers: cors });
  return h.json(out, 200, cors);
}

// /api/v1/* og /api/mcp. Returnerer null for andre adresser.
export async function publicRoutes(path, req, env, url, h) {
  if (!(path === '/mcp' || path.startsWith('/v1/'))) return null;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const me = await tokenUser(req, env, h);
  if (!me) return h.json({ error: 'Mangler eller ugyldig token. Send «Authorization: Bearer fll_…».' }, 401, { 'WWW-Authenticate': 'Bearer', ...cors });
  if (path === '/mcp') return mcp(req, me, env, h);
  if (req.method !== 'GET') return h.json({ error: 'API-et kan bare lese' }, 405, cors);
  const r = await rest(path, url, me, env, h);
  for (const [k, v] of Object.entries(cors)) r.headers.set(k, v);
  return r;
}
