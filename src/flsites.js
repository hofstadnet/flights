// Flystedsdatabase fra flightlog.org: alle startsteder per land, hentet med bokmerket (KML-eksporten «view all starts in
// google earth»). Felles for alle brukere, fordi startstedene er offentlige på flightlog.org. Brukes til å foreslå
// startsted og koordinater; flysteder.hpgt.com og egne startsteder går foran.

export function flSchema(db) {
  return db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fl_sites (key TEXT PRIMARY KEY, start_id TEXT, country_id TEXT, name TEXT, lat REAL, lon REAL,
      ele INTEGER, descr TEXT, updated_at INTEGER)`),
    db.prepare('CREATE INDEX IF NOT EXISTS fl_sites_lat ON fl_sites (lat)'),
    db.prepare('CREATE INDEX IF NOT EXISTS fl_sites_start ON fl_sites (start_id)'),
    // Startsteder som er slått opp på flightlog.org uten å ha koordinater. De spørres ikke etter igjen, og vises som avvik.
    db.prepare('CREATE TABLE IF NOT EXISTS fl_nocoord (start_id TEXT PRIMARY KEY, country_id TEXT, name TEXT, checked_at INTEGER)'),
  ]).then(async () => {
    // Posisjon anslått fra første punkt i sporene fra startstedet (lat, lon og antall spor bak anslaget)
    for (const c of ['lat REAL', 'lon REAL', 'n INTEGER']) {
      try { await db.prepare(`ALTER TABLE fl_nocoord ADD COLUMN ${c}`).run(); } catch { /* finnes */ }
    }
  });
}

const clean = (v, n) => String(v ?? '').slice(0, n);
const num = (v, lo, hi) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : null);
export const flRow = (r) => ({ key: r.key, startId: r.start_id, countryId: r.country_id, name: r.name, lat: r.lat, lon: r.lon, ele: r.ele, descr: r.descr,
  url: r.start_id ? `https://flightlog.org/fl.html?l=1&a=22&country_id=${r.country_id}&start_id=${r.start_id}` : null });

// Ruter etter innlogging: POST /flsites (høyst 500 per kall), GET /flsites?lat&lon&km, GET /flsites?start=ID, GET /flsites/stats
export async function flRoutes(path, m, req, env, url, me, h) {
  if (path !== '/flsites' && path !== '/flsites/stats') return null;
  if (!me) return h.err(401, 'Ikke logget inn');
  if (path === '/flsites/stats' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT country_id, COUNT(*) AS n, MAX(updated_at) AS t FROM fl_sites GROUP BY country_id ORDER BY n DESC').all();
    return h.json({ total: results.reduce((s, r) => s + r.n, 0), countries: results });
  }
  if (path === '/flsites' && m === 'GET') {
    const start = url.searchParams.get('start');
    if (start) {
      const ids = start.split(',').filter((x) => /^\d{1,9}$/.test(x)).slice(0, 200);
      if (!ids.length) return h.json({ sites: [] });
      const { results } = await env.DB.prepare(`SELECT * FROM fl_sites WHERE start_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
      return h.json({ sites: results.map(flRow) });
    }
    // Søk på navn, f.eks. for å finne riktig startsted når en oppføring på flightlog.org er en dublett
    const q = (url.searchParams.get('q') || '').trim().slice(0, 60);
    if (q) {
      const words = q.split(/[\s,]+/).filter((w) => w.length >= 2).slice(0, 4);
      if (!words.length) return h.json({ sites: [] });
      const { results } = await env.DB.prepare(`SELECT * FROM fl_sites WHERE ${words.map((_, i) => `name LIKE ?${i + 1}`).join(' AND ')} ORDER BY length(name) LIMIT 12`)
        .bind(...words.map((w) => `%${w}%`)).all();
      return h.json({ sites: results.map(flRow) });
    }
    const lat = num(url.searchParams.get('lat'), -90, 90), lon = num(url.searchParams.get('lon'), -180, 180), km = num(url.searchParams.get('km') ?? 5, 0.05, 100);
    if (lat == null || lon == null) return h.err(400, 'Mangler lat og lon');
    const dLat = km / 111.32, dLon = km / (111.32 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
    const { results } = await env.DB.prepare('SELECT * FROM fl_sites WHERE lat BETWEEN ?1 AND ?2 AND lon BETWEEN ?3 AND ?4 LIMIT 500')
      .bind(lat - dLat, lat + dLat, lon - dLon, lon + dLon).all();
    return h.json({ sites: results.map(flRow) });
  }
  if (path === '/flsites' && m === 'POST') {
    const b = await h.readBody(req, 4e6);
    const list = Array.isArray(b.sites) ? b.sites.slice(0, 500) : [];
    const now = Date.now(), stmts = [];
    for (const s of list) {
      const lat = num(s.lat, -90, 90), lon = num(s.lon, -180, 180);
      const sid = /^\d{1,9}$/.test(String(s.startId || '')) ? String(s.startId) : null, cid = /^\d{1,5}$/.test(String(s.countryId || '')) ? String(s.countryId) : null;
      if (lat == null || lon == null || !cid || !s.name) continue;
      const key = sid ? 's' + sid : `c${cid}-${lat.toFixed(5)},${lon.toFixed(5)}`;
      stmts.push(env.DB.prepare(`INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon, ele, descr, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        ON CONFLICT(key) DO UPDATE SET name = ?4, lat = ?5, lon = ?6, ele = ?7, descr = ?8, updated_at = ?9`)
        .bind(key, sid, cid, clean(s.name, 200), lat, lon, num(s.ele, -500, 9000), clean(s.descr, 3000), now));
    }
    for (let i = 0; i < stmts.length; i += 100) await env.DB.batch(stmts.slice(i, i + 100));
    return h.json({ ok: true, saved: stmts.length });
  }
  return null;
}

// Søk i registeret for det åpne API-et (/api/v1/sites og MCP): start=ID-er, q=navn, lat/lon/km eller country (med limit/offset).
// Bare registeret selv, aldri turer eller klubbpiloter.
export async function flSearch(env, a) {
  const out = (results, total) => ({ total: total ?? results.length, sites: results.map(flRow).map(({ startId, countryId, name, lat, lon, ele, descr, url }) =>
    ({ startId, countryId, name, lat, lon, eleM: ele ?? null, description: descr || '', url })) });
  if (a.start) {
    const ids = String(a.start).split(',').filter((x) => /^\d{1,9}$/.test(x)).slice(0, 200);
    if (!ids.length) return out([]);
    return out((await env.DB.prepare(`SELECT * FROM fl_sites WHERE start_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results);
  }
  const q = String(a.q || '').trim().slice(0, 60);
  if (q) {
    const words = q.split(/[\s,]+/).filter((w) => w.length >= 2).slice(0, 4);
    if (!words.length) return out([]);
    return out((await env.DB.prepare(`SELECT * FROM fl_sites WHERE ${words.map((_, i) => `name LIKE ?${i + 1}`).join(' AND ')} ORDER BY length(name) LIMIT 50`)
      .bind(...words.map((w) => `%${w}%`)).all()).results);
  }
  const lat = num(a.lat, -90, 90), lon = num(a.lon, -180, 180);
  if (lat != null && lon != null) {
    const km = num(a.km ?? 10, 0.05, 100), dLat = km / 111.32, dLon = km / (111.32 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
    return out((await env.DB.prepare('SELECT * FROM fl_sites WHERE lat BETWEEN ?1 AND ?2 AND lon BETWEEN ?3 AND ?4 ORDER BY name LIMIT 500')
      .bind(lat - dLat, lat + dLat, lon - dLon, lon + dLon).all()).results);
  }
  const cid = /^\d{1,5}$/.test(String(a.country ?? '')) ? String(a.country) : null;
  if (!cid) return { error: 'Oppgi start, q, lat og lon, eller country' };
  const limit = Math.min(1000, Math.max(1, +a.limit || 500)), offset = Math.max(0, +a.offset || 0);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM fl_sites WHERE country_id = ?').bind(cid).first();
  return out((await env.DB.prepare('SELECT * FROM fl_sites WHERE country_id = ?1 ORDER BY CAST(start_id AS INTEGER) LIMIT ?2 OFFSET ?3').bind(cid, limit, offset).all()).results, n.n);
}
