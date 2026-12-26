// Kommende paraglidingkonkurranser i hele verden (XC og hike & fly), hentet av Workeren hver 6. time (cron i
// wrangler.jsonc) og vist under «Konkurranser» i appen. Se beslutning 0010.
//
// - To kilder, med adressene og navnene i oppsettet for kildene (server.competitions i src/sources.js):
//   «paged» svarer med JSON side for side når siden spørres slik nettleseren gjør, og «embedded» legger listen som
//   JSON i HTML-en. Kildene har ingen offisielle API-er. Endres sidene, kommer kilden tom tilbake: da står de forrige dataene urørt, og
//   appen sier fra etter tre tomme kjøringer på rad.
// - Bare offentlige opplysninger om konkurransene lagres (navn, datoer, sted, kategori, antall påmeldte). Ingen
//   opplysninger om pilotene, og ingenting om brukerne sendes til kildene.
// - Hentingen er rolig: få forespørsler per kjøring, og eieren kan be om ny henting høyst hvert 10. minutt.

import { fetchOut } from './outbound.js';
import { loadSources, pick } from './sources.js';

const UA = 'flights.hofstad.net konkurranseoversikt (+https://flights.hofstad.net/personvern)';
const DISCIPLINES = { 'paragliding-xc': 'xc', 'paragliding-hike-fly': 'hf' };
const MAX_PAGES = 15;
const KEEP_DAYS = 30; // ferdige konkurranser blir liggende så lenge
const REFRESH_GAP = 10 * 60 * 1000;
// Kildene i rekkefølge: den første går foran når samme konkurranse står hos begge
export const SOURCES = ['paged', 'embedded'];
/** Oppsettet for kildene: { paged: { base, label }, embedded: { base, label, var } }, eller {} når det mangler. */
export async function compSources(env) { return pick(await loadSources(env), 'server.competitions') || {}; }

// Konkurranser i andre grener enn paraglider-XC og hike & fly
const EXCLUDE = /\b(acro|aerobatic|accuracy|precision|speed ?fly(ing)?|hang ?glid(ing|er)|hg)\b/i;
const HIKE = /hike|h\s?&\s?f\b|bivouac|bivac|vol[- ]biv|trail ?fly|\brace\b.*\bfoot\b/i;

export function compSchema(db) {
  return db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS competitions (id TEXT PRIMARY KEY, source TEXT NOT NULL, name TEXT NOT NULL, start TEXT NOT NULL,
      end TEXT NOT NULL, place TEXT, country TEXT, country_name TEXT, lat REAL, lon REAL, category TEXT, kind TEXT NOT NULL, url TEXT NOT NULL,
      pilots INTEGER, first_seen INTEGER NOT NULL, initial INTEGER NOT NULL DEFAULT 0, seen_at INTEGER NOT NULL)`),
    db.prepare('CREATE INDEX IF NOT EXISTS competitions_end ON competitions (end)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS comp_sources (source TEXT PRIMARY KEY, last_try INTEGER, last_ok INTEGER, first_ok INTEGER,
      count INTEGER, empty_runs INTEGER NOT NULL DEFAULT 0)`),
  ]);
}

// ---------- Tolking ----------
const iso = (d) => {
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(String(d || ''));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};
const text = (s, max = 200) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(+v) ? null : +v);
const coord = (v, lim) => { const n = num(v); return n !== null && Math.abs(n) <= lim && n !== 0 ? n : null; };
const slug = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100);
const kindOf = (name, base) => (HIKE.test(name) ? 'hf' : base);
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

function item(o) {
  if (!o.name || !o.start || !o.end || o.end < o.start || EXCLUDE.test(o.name)) return null;
  if (daysBetween(o.start, o.end) > 45) return null; // medlemskap og ligaer, ikke konkurranser
  return o;
}

// Én side fra «paged»: { events: [...], pagesCount }. root er adressen til kilden, for lenkene.
export function parsePaged(json, base = 'xc', root = '') {
  const out = [];
  for (const e of (json && Array.isArray(json.events) ? json.events : [])) {
    const s = slug((/\/event\/([^/?#]+)/.exec(String(e.eventLink || '')) || [])[1]);
    if (!s) continue;
    const name = text(e.eventTitle);
    const cat = +e.faiCategory;
    // countryTitle er landkoden fra OL, ikke navnet. Appen viser navnet på norsk ut fra ISO-koden.
    const cname = text(e.countryTitle, 60);
    const o = item({
      id: 'paged:' + s, source: 'paged', name, start: iso(e.start), end: iso(e.end), place: text(e.cityTitle, 100) || null,
      country: text(e.countryIso3, 3).toUpperCase() || null, country_name: /^[A-Z]{2,3}$/.test(cname) ? null : cname || null,
      lat: coord(e.latitude, 90), lon: coord(e.longitude, 180), category: cat === 1 || cat === 2 ? 'cat' + cat : 'none',
      kind: e.primaryDiscipline === 'paragliding-hike-fly' ? 'hf' : kindOf(name, base), url: `${root}/event/${s}`, pilots: num(e.participantsCount),
    });
    if (o) out.push(o);
  }
  return out;
}

// Hele listesiden fra «embedded», der listene står i window.<v>.eventLists (v i oppsettet). root er adressen til kilden.
export function parseEmbedded(html, root = '', v = '') {
  if (!/^[A-Za-z_$][\w$]*$/.test(v)) return [];
  const m = new RegExp(`window\\.${v.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}\\.eventLists\\s*=\\s*(\\{[\\s\\S]*?\\});\\s*\\n`).exec(String(html || ''));
  if (!m) return [];
  let data; try { data = JSON.parse(m[1]); } catch { return []; }
  const out = [];
  for (const key of ['current-events', 'next-events']) {
    for (const e of (data[key] && Array.isArray(data[key].content) ? data[key].content : [])) {
      if (e.sport !== 0 && e.sport !== null && e.sport !== undefined) continue; // 0 er paraglider
      let url;
      try { url = new URL(e.status === -1 && e.googleplus_url ? e.googleplus_url : e.url || '', root + '/'); } catch { continue; }
      if (!/^https?:$/.test(url.protocol)) continue;
      const s = slug(root && url.hostname === new URL(root).hostname ? url.pathname.split('/').filter(Boolean).pop() : e.id) || slug(e.id);
      if (!s) continue;
      const name = text(e.title);
      const c = e.country || {};
      const parts = String(e.place || '').split(',').map((x) => x.trim()).filter(Boolean);
      const o = item({
        id: 'embedded:' + s, source: 'embedded', name, start: iso(e.start_date), end: iso(e.end_date),
        place: text(parts.length > 1 ? parts.slice(0, -1).join(', ') : parts[0], 100) || null,
        country: iso3(text(c.ioc_code, 3).toUpperCase()) || null, country_name: text(c.name || (parts.length > 1 ? parts.at(-1) : ''), 60) || null,
        lat: coord(e.lat, 90), lon: coord(e.lon, 180), category: null, kind: kindOf(name, 'xc'), url: url.href, pilots: null,
      });
      if (o) out.push(o);
    }
  }
  return out;
}

// ---------- Henting ----------
async function getPaged(fetchFn, c) {
  const out = [];
  for (const [pg, base] of Object.entries(DISCIPLINES)) {
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = new URLSearchParams({ 'search[mode]': 'list', 'search[pg]': pg, 'search[dates]': 'upcoming', 'search[page]': String(page) });
      const r = await fetchFn(`${c.base}/events?${q}`, { headers: { 'User-Agent': UA, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'Accept-Language': 'en' } });
      if (!r.ok) throw new Error((c.label || 'Kilden') + ' svarte ' + r.status);
      const j = await r.json();
      const list = parsePaged(j, base, c.base);
      out.push(...list);
      if (!j || !Array.isArray(j.events) || !j.events.length || page + 1 >= (+j.pagesCount || 0)) break;
    }
  }
  return out;
}

async function getEmbedded(fetchFn, c) {
  const r = await fetchFn(`${c.base}/events/next`, { headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'en' } });
  if (!r.ok) throw new Error((c.label || 'Kilden') + ' svarte ' + r.status);
  return parseEmbedded(await r.text(), c.base, c.var);
}

const GETTERS = { paged: getPaged, embedded: getEmbedded };

// Lagrer det kildene har nå. En kilde som feiler eller kommer tom, rører ikke det som er lagret fra før.
// cfg: oppsettet for kildene (compSources). En kilde som ikke er satt opp, hoppes over.
export async function refreshCompetitions(db, fetchFn = fetchOut, now = Date.now(), cfg = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  const result = {};
  for (const [source, get] of Object.entries(GETTERS)) {
    if (!cfg[source] || !cfg[source].base) continue;
    let list = [];
    try { list = await get(fetchFn, cfg[source]); } catch (e) { console.error('Konkurranser: henting feilet', source, e && e.message); }
    const seen = new Map(list.map((c) => [c.id, c])); // samme konkurranse to ganger i listen
    const src = await db.prepare('SELECT first_ok FROM comp_sources WHERE source = ?').bind(source).first();
    const initial = src && src.first_ok ? 0 : 1;
    if (!seen.size) {
      await db.prepare(`INSERT INTO comp_sources (source, last_try, empty_runs) VALUES (?1, ?2, 1)
        ON CONFLICT(source) DO UPDATE SET last_try = ?2, empty_runs = empty_runs + 1`).bind(source, now).run();
      result[source] = 0;
      continue;
    }
    const stmts = [...seen.values()].map((c) => db.prepare(`INSERT INTO competitions (id, source, name, start, end, place, country, country_name, lat, lon,
        category, kind, url, pilots, first_seen, initial, seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?15)
      ON CONFLICT(id) DO UPDATE SET name = ?3, start = ?4, end = ?5, place = ?6, country = ?7, country_name = ?8, lat = ?9, lon = ?10,
        category = ?11, kind = ?12, url = ?13, pilots = ?14, seen_at = ?15`)
      .bind(c.id, source, c.name, c.start, c.end, c.place, c.country, c.country_name, c.lat, c.lon, c.category, c.kind, c.url, c.pilots, now, initial));
    // Kommende konkurranser som ikke står i listen lenger, er avlyst eller flyttet
    stmts.push(db.prepare('DELETE FROM competitions WHERE source = ? AND seen_at < ? AND start > ?').bind(source, now, today));
    stmts.push(db.prepare(`INSERT INTO comp_sources (source, last_try, last_ok, first_ok, count, empty_runs) VALUES (?1, ?2, ?2, ?2, ?3, 0)
      ON CONFLICT(source) DO UPDATE SET last_try = ?2, last_ok = ?2, first_ok = COALESCE(first_ok, ?2), count = ?3, empty_runs = 0`).bind(source, now, seen.size));
    await db.batch(stmts);
    result[source] = seen.size;
  }
  const old = new Date(now - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  await db.prepare('DELETE FROM competitions WHERE end < ?').bind(old).run();
  return result;
}

// ---------- Sammenslåing ----------
// Samme konkurranse hos begge kildene: samme startdato, land som passer, og minst ett felles ord i navn og sted.
const STOP = new Set(['the', 'and', 'open', 'cup', 'paragliding', 'paraglider', 'competition', 'championship', 'championships', 'xc', 'fai', 'cat',
  'event', 'race', 'league', 'national', 'international', 'world', 'pwc', 'for', 'del', 'des', 'der', 'die', 'von', 'und', 'with']);
const words = (c) => new Set(`${c.name} ${c.place || ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)));
// «embedded» bruker landkodene fra OL (IOC), «paged» ISO 3166 alpha-3. De som er ulike:
const IOC2ISO = { GER: 'DEU', SUI: 'CHE', NED: 'NLD', POR: 'PRT', CRO: 'HRV', SLO: 'SVN', GRE: 'GRC', BUL: 'BGR', RSA: 'ZAF', CHI: 'CHL', DEN: 'DNK', LAT: 'LVA', INA: 'IDN', MAS: 'MYS', PHI: 'PHL', VIE: 'VNM', IRI: 'IRN', KSA: 'SAU', UAE: 'ARE', URU: 'URY', PAR: 'PRY', CRC: 'CRI', GUA: 'GTM', NEP: 'NPL', MGL: 'MNG', TPE: 'TWN', ALG: 'DZA', MAR: 'MAR', ZIM: 'ZWE', ZAM: 'ZMB', MRI: 'MUS', BAN: 'BGD', SRI: 'LKA', LIB: 'LBN', KUW: 'KWT', OMA: 'OMN', HAI: 'HTI', PUR: 'PRI', ANG: 'AGO', NGR: 'NGA', MON: 'MCO', ISV: 'VIR', BAH: 'BHS', BAR: 'BRB', GRN: 'GRD', ESA: 'SLV', HON: 'HND', NCA: 'NIC', CAM: 'KHM', MYA: 'MMR', TGA: 'TON', VAN: 'VUT', FIJ: 'FJI', SAM: 'WSM', SEY: 'SYC', MAD: 'MDG', TAN: 'TZA', BOT: 'BWA', LES: 'LSO', SUD: 'SDN', GAM: 'GMB', GUI: 'GIN', TOG: 'TGO', BUR: 'BFA', NIG: 'NER', CHA: 'TCD', ARU: 'ABW', ANT: 'ATG', SKN: 'KNA', VIN: 'VCT', LCA: 'LCA' };
const iso3 = (c) => (c ? IOC2ISO[c] || c : null);

// Konkurranser eieren har lagt inn for hånd, har id-en med, så de kan endres og slettes
const link = (r) => (r.source === 'manual' ? { source: r.source, url: r.url, id: r.id } : { source: r.source, url: r.url });

export function mergeCompetitions(rows) {
  const rank = { paged: 0, embedded: 1, manual: 2 };
  const sorted = [...rows].sort((a, b) => (rank[a.source] ?? 3) - (rank[b.source] ?? 3) || a.start.localeCompare(b.start));
  const groups = [];
  for (const r of sorted) {
    const w = words(r);
    const g = groups.find((x) => x.main.start === r.start && !x.links.some((l) => l.source === r.source)
      && (!r.country || !x.main.country || r.country === x.main.country) && [...w].some((v) => x.words.has(v)));
    if (g) {
      g.links.push(link(r));
      for (const k of ['place', 'lat', 'lon', 'country', 'country_name', 'pilots']) if (g.main[k] == null && r[k] != null) g.main[k] = r[k];
      // «paged» har av og til posisjonen til et sted med samme navn i et annet land. «embedded» har posisjonen til arrangementet.
      if (r.source === 'embedded' && r.lat != null && r.lon != null) { g.main.lat = r.lat; g.main.lon = r.lon; }
      g.main.first_seen = Math.min(g.main.first_seen, r.first_seen);
      g.main.initial = g.main.initial && r.initial;
    } else groups.push({ main: { ...r }, words: w, links: [link(r)] });
  }
  return groups.map(({ main, links }) => ({
    id: main.id, name: main.name, start: main.start, end: main.end, place: main.place, country: main.country, countryName: main.country_name,
    lat: main.lat, lon: main.lon, category: main.category, kind: main.kind, pilots: main.pilots, firstSeen: main.first_seen, initial: !!main.initial, links,
  })).sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
}

// ---------- API ----------
// Sjekker en konkurranse lagt inn for hånd. Gir en feilmelding som tekst, ellers konkurransen.
export function manualItem(b) {
  if (!b || typeof b !== 'object') return 'Ugyldig konkurranse';
  const name = text(b.name, 200), start = iso(b.start), end = iso(b.end || b.start), place = text(b.place, 100) || null;
  if (!name) return 'Navnet mangler';
  if (!start || !end || Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end))) return 'Ugyldig dato';
  if (end < start) return 'Sluttdatoen er før startdatoen';
  if (daysBetween(start, end) > 45) return 'En konkurranse kan vare høyst 45 dager';
  let url;
  try { url = new URL(String(b.url || '')); } catch { return 'Lenken må være en hel adresse som begynner med https://'; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Lenken må begynne med https://';
  const country = /^[A-Z]{3}$/.test(String(b.country || '')) ? b.country : null;
  const lat = coord(b.lat, 90), lon = coord(b.lon, 180);
  return { name, start, end, place, country, lat: lat !== null && lon !== null ? lat : null, lon: lat !== null && lon !== null ? lon : null,
    category: ['cat1', 'cat2', 'none'].includes(b.category) ? b.category : null, kind: b.kind === 'hf' ? 'hf' : 'xc', url: url.href.slice(0, 300) };
}

export async function compRoutes(path, m, req, env, me, isOwner, dev, h) {
  if (path !== '/competitions' && !path.startsWith('/competitions/')) return null;
  if (!me) return h.err(401, 'Ikke logget inn');
  const cfg = await compSources(env);
  if (path === '/competitions' && m === 'GET') {
    const today = new Date().toISOString().slice(0, 10);
    const [{ results }, { results: sources }] = await Promise.all([
      env.DB.prepare('SELECT * FROM competitions WHERE end >= ? ORDER BY start').bind(today).all(),
      env.DB.prepare('SELECT source, last_try, last_ok, count, empty_runs FROM comp_sources').all(),
    ]);
    return h.json({
      competitions: mergeCompetitions(results),
      sources: SOURCES.map((id) => {
        const s = sources.find((x) => x.source === id) || {};
        return { id, name: cfg[id]?.label || id, lastTry: s.last_try || null, lastOk: s.last_ok || null, count: s.count || 0, emptyRuns: s.empty_runs || 0 };
      }),
    });
  }
  if (path === '/competitions/refresh' && m === 'POST') {
    if (!isOwner) return h.err(403, 'Bare for eieren av siden');
    const last = await env.DB.prepare('SELECT MAX(last_try) AS t FROM comp_sources').first();
    if (last && last.t && Date.now() - last.t < REFRESH_GAP) return h.err(429, 'Konkurransene ble hentet for under 10 minutter siden');
    return h.json({ counts: await refreshCompetitions(env.DB, fetchOut, Date.now(), cfg) });
  }
  // Konkurranser som eieren legger inn for hånd (Norgescup-runder, Ekstremsportveko o.l.). Hentingen rører dem ikke.
  if (path === '/competitions/manual' && m === 'POST' || /^\/competitions\/manual\/manual:[A-Za-z0-9_-]{1,40}$/.test(path) && (m === 'PUT' || m === 'DELETE')) {
    if (!isOwner) return h.err(403, 'Bare for eieren av siden');
    const id = m === 'POST' ? 'manual:' + crypto.randomUUID().replace(/-/g, '').slice(0, 16) : path.split('/').pop();
    if (m === 'DELETE') {
      await env.DB.prepare("DELETE FROM competitions WHERE id = ? AND source = 'manual'").bind(id).run();
      return h.json({ ok: true });
    }
    const c = manualItem(await h.readBody(req, 4096));
    if (typeof c === 'string') return h.err(400, c);
    const now = Date.now();
    if (m === 'PUT') {
      const r = await env.DB.prepare(`UPDATE competitions SET name = ?2, start = ?3, end = ?4, place = ?5, country = ?6, lat = ?7, lon = ?8, category = ?9, kind = ?10,
        url = ?11, seen_at = ?12 WHERE id = ?1 AND source = 'manual'`).bind(id, c.name, c.start, c.end, c.place, c.country, c.lat, c.lon, c.category, c.kind, c.url, now).run();
      if (!r.meta || !r.meta.changes) return h.err(404, 'Fant ikke konkurransen');
    } else {
      await env.DB.prepare(`INSERT INTO competitions (id, source, name, start, end, place, country, country_name, lat, lon, category, kind, url, pilots, first_seen, initial, seen_at)
        VALUES (?1, 'manual', ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8, ?9, ?10, ?11, NULL, ?12, 0, ?12)`).bind(id, c.name, c.start, c.end, c.place, c.country, c.lat, c.lon, c.category, c.kind, c.url, now).run();
    }
    return h.json({ id });
  }
  // Bare lokalt: oppdiktede konkurranser til nettlesertestene, siden Workeren ikke kan hente fra kildene der
  if (path === '/competitions/dev' && m === 'POST') {
    if (!dev) return h.err(404, 'Ukjent adresse');
    const b = await h.readBody(req, 64 * 1024);
    const now = Date.now();
    const stmts = (Array.isArray(b.competitions) ? b.competitions : []).map((c) => env.DB.prepare(`INSERT OR REPLACE INTO competitions (id, source, name, start, end, place,
        country, country_name, lat, lon, category, kind, url, pilots, first_seen, initial, seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)`)
      .bind(text(c.id, 120), c.source === 'embedded' ? 'embedded' : 'paged', text(c.name), iso(c.start), iso(c.end), c.place ?? null, c.country ?? null, c.country_name ?? null,
        num(c.lat), num(c.lon), c.category ?? null, c.kind === 'hf' ? 'hf' : 'xc', text(c.url, 300), num(c.pilots), num(c.first_seen) ?? now, c.initial ? 1 : 0, now));
    for (const s of SOURCES) {
      stmts.push(env.DB.prepare(`INSERT INTO comp_sources (source, last_try, last_ok, first_ok, count, empty_runs) VALUES (?1, ?2, ?2, ?2, 1, ?3)
        ON CONFLICT(source) DO UPDATE SET last_try = ?2, last_ok = ?2, empty_runs = ?3`).bind(s, now, num((b.emptyRuns || {})[s]) || 0));
    }
    await env.DB.batch(stmts);
    return h.json({ ok: true });
  }
  return h.err(404, 'Ukjent adresse');
}
