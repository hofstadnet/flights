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
    // Detaljer fra startstedssiden (region, høydeforskjell, retninger, lenke, foto, rekord og alle feltene som tekst)
    for (const c of ['details TEXT', 'details_at INTEGER']) {
      try { await db.prepare(`ALTER TABLE fl_sites ADD COLUMN ${c}`).run(); } catch { /* finnes */ }
    }
  });
}

const clean = (v, n) => String(v ?? '').slice(0, n);
const num = (v, lo, hi) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : null);
// Detaljene gjøres om på nytt ved lesing, så rader lagret med en eldre tolkning blir riktige uten ny henting
const parse = (t) => { try { if (!t) return null; const d = JSON.parse(t); const x = flDetails({ fields: d.fields, links: d.link ? [{ key: 'Link', href: d.link }] : [], photos: d.photos });
  if (!x.directions.length && Array.isArray(d.directions)) x.directions = d.directions.filter((v) => DIRS.includes(v));
  return x; } catch { return null; } };
export const flRow = (r) => ({ key: r.key, startId: r.start_id, countryId: r.country_id, name: r.name, lat: r.lat, lon: r.lon, ele: r.ele, descr: r.descr, details: parse(r.details),
  url: r.start_id ? `https://flightlog.org/fl.html?l=1&a=22&country_id=${r.country_id}&start_id=${r.start_id}` : null });

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const httpUrl = (u) => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) && String(u).length <= 500 ? x.href : null; } catch { return null; } };
// Feltene fra startstedssiden, slik bokmerket leser dem (etikett → tekst, lenker og bilder per etikett), gjort om til faste felter.
// Etikettene er på engelsk (l=1), men norske varianter godtas også.
export function flDetails(raw) {
  const fields = {};
  for (const [k, v] of Object.entries(raw?.fields && typeof raw.fields === 'object' ? raw.fields : {}).slice(0, 40)) {
    const key = clean(k, 40).trim();
    let val = clean(v, 1000).trim();
    // Brødsmulestien øverst på siden har navnet til den innloggede, og «Updated» navnet til den som endret sist: ikke med
    if (!key || /->/.test(key) || /logout|logg ut/i.test(val) || /^(description|beskrivelse)$/i.test(key)) continue;
    if (/^(updated|created|oppdatert|opprettet)$/i.test(key)) val = (val.match(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?/) || [''])[0];
    fields[key] = val;
  }
  const pick = (re) => Object.entries(fields).find(([k]) => re.test(k))?.[1] ?? null;
  const alt = pick(/^(altitude|høyde)$/i) || '';
  const diff = pick(/altitude difference|top to bottom|høydeforskjell/i) || (alt.match(/top to bottom\s*:?\s*(\d+)/i) || [])[1] || null;
  const urls = [...new Set((Array.isArray(raw?.photos) ? raw.photos : []).map(httpUrl).filter(Boolean))];
  // Startretningene står som et bilde av en vindrose (rqtid=17), der w er en bitmaske: N = 128, NE = 64 … NW = 1
  const rose = urls.map((u) => new URL(u)).find((u) => u.searchParams.get('rqtid') === '17' && /^\d{1,3}$/.test(u.searchParams.get('w') || ''));
  const dirText = pick(/direction|retning/i) || '';
  const directions = rose ? DIRS.filter((_, i) => (+rose.searchParams.get('w') >> (7 - i)) & 1)
    : DIRS.filter((d) => new RegExp(`(^|[^A-ZÆØÅ])${d}(?![A-ZÆØÅ])`).test(dirText.toUpperCase().replace(/Ø/g, 'E').replace(/V(?![A-ZÆØÅ])/g, 'W')));
  const links = Array.isArray(raw?.links) ? raw.links.slice(0, 40) : [];
  const link = links.filter((l) => /link|info|lenke/i.test(String(l?.key || ''))).map((l) => httpUrl(l.href)).find(Boolean) || null;
  // Bare bilder av selve startstedet (start_id i adressen), ikke vindrosen og andre ikoner
  const photos = urls.filter((u) => /[?&]start_id=\d+/.test(u) || !/flightlog\.org/.test(u)).slice(0, 5);
  const n = (x) => (x != null && /\d/.test(String(x)) ? num(String(x).match(/-?\d+/)[0], -500, 9000) : null);
  return { region: pick(/^(region|fylke)/i), dropM: n(diff), directions, link, photos, record: pick(/record|rekord/i), fields };
}

// Ruter etter innlogging: POST /flsites (høyst 500 per kall), GET /flsites?lat&lon&km, GET /flsites?start=ID, GET /flsites/stats
export async function flRoutes(path, m, req, env, url, me, h) {
  if (path !== '/flsites' && path !== '/flsites/stats' && path !== '/flsites/details') return null;
  if (!me) return h.err(401, 'Ikke logget inn');
  if (path === '/flsites/stats' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT country_id, COUNT(*) AS n, MAX(updated_at) AS t FROM fl_sites GROUP BY country_id ORDER BY n DESC').all();
    return h.json({ total: results.reduce((s, r) => s + r.n, 0), countries: results });
  }
  // Startsteder i landene som ennå ikke har detaljer fra startstedssiden (bokmerket henter dem), og lagring av detaljene
  if (path === '/flsites/details' && m === 'GET') {
    const cs = (url.searchParams.get('countries') || '').split(',').filter((x) => /^\d{1,5}$/.test(x)).slice(0, 300);
    const limit = Math.min(20000, Math.max(1, +url.searchParams.get('limit') || 1000));
    if (!cs.length) return h.json({ sites: [], left: 0 });
    // Land-ID-ene er sjekket som tall og skrives rett inn: D1 tar høyst 100 bundne verdier per spørring, og det er over 100 land
    const where = `start_id IS NOT NULL AND details_at IS NULL AND country_id IN (${cs.map((c) => `'${c}'`).join(',')})`;
    const left = await env.DB.prepare(`SELECT COUNT(*) AS n FROM fl_sites WHERE ${where}`).first();
    const { results } = await env.DB.prepare(`SELECT start_id, country_id FROM fl_sites WHERE ${where} ORDER BY CAST(start_id AS INTEGER) LIMIT ${limit}`).all();
    return h.json({ sites: results.map((r) => ({ startId: r.start_id, countryId: r.country_id })), left: left.n });
  }
  if (path === '/flsites/details' && m === 'POST') {
    const b = await h.readBody(req, 4e6);
    const list = Array.isArray(b.sites) ? b.sites.slice(0, 200) : [];
    const now = Date.now(), stmts = [];
    for (const x of list) {
      if (!/^\d{1,9}$/.test(String(x?.startId || ''))) continue;
      stmts.push(env.DB.prepare('UPDATE fl_sites SET details = ?1, details_at = ?2 WHERE start_id = ?3').bind(JSON.stringify(flDetails(x)), now, String(x.startId)));
    }
    for (let i = 0; i < stmts.length; i += 100) await env.DB.batch(stmts.slice(i, i + 100));
    return h.json({ ok: true, saved: stmts.length });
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
  const out = (results, total) => ({ total: total ?? results.length, sites: results.map(flRow).map(({ startId, countryId, name, lat, lon, ele, descr, details: d, url }) =>
    ({ startId, countryId, name, lat, lon, eleM: ele ?? null, description: descr || '', url, region: d?.region ?? null, dropM: d?.dropM ?? null,
      directions: d?.directions ?? null, link: d?.link ?? null, photos: d?.photos ?? [], record: d?.record ?? null, fields: d?.fields ?? null })) });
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
