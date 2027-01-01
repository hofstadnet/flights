// Teksten om flystedene fra startstedsregisteret til klubben (oppsettet «register» i src/sources.js), vist på
// stedssiden i Flylogg (#/flysted/<id>). Se beslutning 0034.
//
// - Registeret er der teksten skrives og rettes. Flylogg har bare en kopi av det mest nødvendige: ingress, «Før du
//   starter», start per retning, landing, adkomst, punktene og opptil tre bilder. Vær, luftrom og turer kommer fra våre
//   egne tjenester, så det tas ikke med.
// - Registeret har ingen API. Sidene er laget av samme kode og har lik oppbygning, så Workeren leser dem som tekst.
//   Adressene står i oppsettet (register.sites[].url), aldri her.
// - Kontroll: en side må ha stedsdataene og ingressen. Mangler noe av det, er oppbygningen endret. Da beholdes den
//   siste gode teksten, siden telles som feil, og jobben feiler så Status sier fra.
// - Rolig henting: høyst PER_RUN sider per time, og hver side høyst én gang i døgnet.
// - Bare offentlig tekst om stedene lagres. Ingenting om brukerne sendes til registeret.

import { fetchOut } from './outbound.js';
import { cleanImage } from './metaclean.js';
import { routeGPX } from './tracktext.js';
import { loadSources, pick } from './sources.js';

const UA = 'flights.hofstad.net stedsside (+https://flights.hofstad.net/personvern)';
export const PER_RUN = 20;
const MAX_AGE = 20 * 3600e3;
const MAX_PHOTOS = 8;
const MAX_IMG_BYTES = 8e6;
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function siteTextSchema(db) {
  return db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS site_texts (site TEXT PRIMARY KEY, url TEXT NOT NULL, data TEXT, ok_at INTEGER,
      tried_at INTEGER, errors INTEGER NOT NULL DEFAULT 0, error TEXT)`),
  ]);
}

// ---------- Tolking ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…' };
const decode = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ENT[e.toLowerCase()] ?? m;
});
/** Ren tekst fra en bit HTML: uten tagger, med avsnitt som linjeskift, høyst max tegn. Ingen «<» eller «>» blir igjen. */
export const plain = (html, max = 2000) => {
  const marked = String(html ?? '')
    .replace(/<\/(p|li|div)\s*>|<br\s*\/?>/gi, '\n')
    .replace(/<span class="visually-hidden">[^<]*<\/span>/gi, '');
  // Alt fra «<» til «>» fjernes (innholdet i script, style og svg er aldri tekst vi trenger)
  let out = '', skip = null;
  for (const [i, part] of marked.split('<').entries()) {
    if (!i) { out += part; continue; }
    const end = part.indexOf('>'), tag = (end < 0 ? part : part.slice(0, end)).toLowerCase();
    const name = /^\/?([a-z0-9]+)/.exec(tag)?.[1];
    if (skip) { if (tag.startsWith('/' + skip)) skip = null; continue; }
    if (['script', 'style', 'svg', 'template'].includes(name) && !tag.startsWith('/')) { skip = name; continue; }
    out += end < 0 ? '' : part.slice(end + 1);
  }
  return decode(out).replace(/[<>]/g, '')
    .split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n').slice(0, max);
};
const paras = (html, max) => plain(html, max).split('\n').filter(Boolean);
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? decode(m[1]) : null; };
const num = (v) => (Number.isFinite(+v) ? +v : null);
const coord = (o) => (o && Math.abs(num(o.lat)) <= 90 && Math.abs(num(o.lon)) <= 180 && num(o.lat) ? { lat: +(+o.lat).toFixed(5), lon: +(+o.lon).toFixed(5) } : null);
const cut = (s, max) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim().slice(0, max) || null);
// Innholdet i første element med klassen, fra starttaggen til slutten av elementet (tagger av samme navn telles)
function block(html, cls, from = 0) {
  const re = new RegExp(`<([a-z0-9]+)\\b[^>]*\\bclass="(?:[^"]*\\s)?${cls}(?:\\s[^"]*)?"[^>]*>`, 'gi');
  re.lastIndex = from;
  const m = re.exec(html);
  if (!m) return null;
  const tag = m[1].toLowerCase(), open = new RegExp(`<${tag}\\b|</${tag}>`, 'gi');
  open.lastIndex = m.index + m[0].length;
  let depth = 1, x;
  while ((x = open.exec(html))) { depth += x[0][1] === '/' ? -1 : 1; if (!depth) return { html: html.slice(m.index + m[0].length, x.index), at: m.index, end: open.lastIndex, tag: m[0] }; }
  return null;
}
const all = (html, cls) => { const out = []; let b, at = 0; while (html && (b = block(html, cls, at))) { out.push(b); at = b.end; } return out; };
// Delen av siden mellom en overskrift (id) og neste overskrift på samme eller høyere nivå
function sectionAfter(html, id) {
  const m = new RegExp(`<h([23])[^>]*\\bid="${id}"[^>]*>[\\s\\S]*?</h\\1>`, 'i').exec(html);
  if (!m) return null;
  const rest = html.slice(m.index + m[0].length);
  const next = new RegExp(`<h[2-${m[1]}]\\b|</section>`, 'i').exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}
const dirsOf = (list) => (Array.isArray(list) ? list.filter((d) => DIRS.includes(d)) : []);

// Jevnt utvalg av høyst max elementer, alltid med det første og det siste
const thin = (list, max) => (list.length <= max ? list : Array.from({ length: max }, (_, i) => list[Math.round((i * (list.length - 1)) / (max - 1))]));
const GPX_RE = /^(?:\/[A-Za-z0-9_-]+)*\/[A-Za-z0-9_-]+\.gpx$/;
/**
 * Gangrutene fra parkeringen til start (høyst 3). Linjen tas fra høydeprofilen når den har flere punkter enn den
 * forenklede linjen (profilen har et punkt hver 10. meter, linjen kan være kortet ned til noen få). Lengde, høydemeter
 * og gangtid kommer fra registeret; høydemeter regnes fra profilen når de mangler.
 */
export function parseRoutes(list, html = '') {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 3).map((r) => {
    if (!r || typeof r !== 'object') return null;
    const prof = (Array.isArray(r.profile) ? r.profile : []).filter((p) => Array.isArray(p) && num(p[0]) != null && num(p[1]) != null);
    const fromProf = prof.map((p) => coord({ lat: p[2], lon: p[3] })).filter(Boolean);
    const fromLine = (Array.isArray(r.line) ? r.line : []).map((p) => Array.isArray(p) && coord({ lat: p[0], lon: p[1] })).filter(Boolean);
    const line = thin(fromProf.length > fromLine.length ? fromProf : fromLine, 300).map((p) => [p.lat, p.lon]);
    if (line.length < 2) return null;
    let up = num(r.elevationGain);
    if (up == null && prof.length > 1) up = prof.reduce((s, p, i) => s + (i && p[1] > prof[i - 1][1] ? p[1] - prof[i - 1][1] : 0), 0);
    const round = (v, d = 0) => (v == null ? null : +(+v).toFixed(d));
    const file = typeof r.url === 'string' && GPX_RE.test(r.url) ? r.url
      : typeof r.file === 'string' && /^[A-Za-z0-9_-]+\.gpx$/.test(r.file) ? (new RegExp(`href="((?:\\/[A-Za-z0-9_-]+)*\\/${r.file.replace('.', '\\.')})"`).exec(html)?.[1] || null) : null;
    return {
      name: cut(r.name, 60),
      km: round(num(r.lengthKm), 2),
      up: round(up),
      from: round(num(r.fromMasl)),
      to: round(num(r.toMasl)),
      walkMin: num(r.walkTimeMin) > 0 && num(r.walkTimeMin) < 600 ? Math.round(num(r.walkTimeMin)) : null,
      gpx: file,
      line,
      // Høydeprofilen: [meter fra start, moh], høyst 120 punkter
      prof: thin(prof, 120).map((p) => [Math.round(p[0]), round(p[1])]),
    };
  }).filter(Boolean);
}

/**
 * Det mest nødvendige fra én side i registeret, eller { error } når oppbygningen ikke er som ventet.
 * Kaster aldri. Bare tekst og tall, ingen HTML.
 */
export function parseSitePage(html, base = null) {
  html = String(html || '');
  const dataM = /<script type="application\/json" id="site-data">([\s\S]*?)<\/script>/.exec(html);
  let d = null;
  try { d = dataM && JSON.parse(dataM[1]); } catch { d = null; }
  if (!d || typeof d !== 'object' || !d.name) return { error: 'stedsdataene mangler' };
  const leadB = block(html, 'lead');
  const lead = leadB ? plain(leadB.html, 600) : '';
  if (!lead) return { error: 'ingressen mangler' };

  const hazards = all(html, 'hazard').map((b) => ({
    title: cut(plain((/<strong>([\s\S]*?)<\/strong>/.exec(b.html) || [])[1], 120), 120),
    text: cut(plain((/<span>([\s\S]*?)<\/span>\s*$/.exec(b.html.trim()) || [])[1], 800), 800),
  })).filter((x) => x.title).slice(0, 8);

  const startPart = sectionAfter(html, 'h-launch-text') || '';
  const startProse = block(startPart, 'prose');
  const byDir = all(startPart, 'launch-list').length ? (block(startPart, 'launch-list')?.html.match(/<li\b[\s\S]*?<\/li>/gi) || []) : [];
  const launches = byDir.map((li) => {
    const dirs = dirsOf((attr(li, 'data-dirs') || '').split(/\s+/));
    const cats = [...li.matchAll(/<span class="tag">([^<]{1,8})<\/span>/g)].map((x) => decode(x[1]).trim());
    const texts = block(li, 'launch-list__texts');
    // Hvor god hver retning er, i samme rekkefølge som retningene: p (best), m (mulig) eller n (ikke egnet)
    const cls = [...li.matchAll(/direction--(primary|possible|none)/g)].map((x) => ({ primary: 'p', possible: 'm', none: 'n' })[x[1]]);
    return { dirs, cats, text: texts ? paras(texts.html.replace(/<\/span>/g, '</span>\n'), 800).join(' ') : null, ok: !/direction--none/.test(li) || /direction--(primary|possible)/.test(li),
      q: cls.length === dirs.length ? cls.join('') : null };
  }).filter((x) => x.dirs.length).slice(0, 12);

  // Retningene som står som ikke egnet i lista; stedsdataene sier det ikke selv (kategoriene kan mangle)
  const unfit = new Set(launches.filter((l) => !l.ok).map((l) => l.dirs.join(' ')));
  const quality = new Map(launches.filter((l) => l.q).map((l) => [l.dirs.join(' '), l.q]));

  const landPart = sectionAfter(html, 'h-landing') || '';
  const landProse = block(landPart, 'prose');
  const glide = block(landPart, 'glide');

  const accessPart = sectionAfter(html, 'h-access') || '';
  const stats = (block(accessPart, 'access-stats')?.html.match(/<div>[\s\S]*?<\/div>/gi) || []).map((x) => ({
    value: cut(plain((/<strong>([\s\S]*?)<\/strong>/.exec(x) || [])[1], 20), 20),
    unit: cut(plain((/<span>([\s\S]*?)<\/span>/.exec(x) || [])[1], 10), 10),
    label: cut(plain((/<small>([\s\S]*?)<\/small>/.exec(x) || [])[1], 30), 30),
  })).filter((x) => x.value && x.label).slice(0, 4);
  const facts = [...accessPart.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/gi)]
    .map((x) => ({ label: cut(plain(x[1], 40), 40), text: cut(plain(x[2], 600), 600) })).filter((x) => x.label && x.text).slice(0, 6);
  const gpx = /href="((?:\/[A-Za-z0-9_-]+)*\/?[A-Za-z0-9_-]+\.gpx)"/.exec(html)?.[1] || null;

  // Alle bildene på siden, også de som bare vises i lysboksen der, i samme rekkefølge som der
  const photos = [...new Set(html.match(/<a\b[^>]*class="lightbox-link"[^>]*>/gi) || [])].sort((a, b) => (+attr(a, 'data-lightbox-index') || 0) - (+attr(b, 'data-lightbox-index') || 0)).map((a) => {
    const set = attr(a, 'data-srcset-webp') || '';
    const sizes = set.split(',').map((x) => x.trim().split(/\s+/));
    const pick = (w) => { const v = (sizes.find(([, x]) => x === w) || [])[0]; return /^\/img\/[A-Za-z0-9_-]+\.webp$/.test(v || '') ? v : null; };
    const src = pick('800w');
    // Det store bildet i bildevisningen: 1600 px bredt, ellers 1200, ellers det samme som på siden
    return { src, big: pick('1600w') || pick('1200w') || null, set: sizesOf(set), caption: cut(attr(a, 'data-caption'), 80), alt: cut(attr(a, 'data-alt'), 160),
      credit: cut(attr(a, 'data-credit'), 80), license: cut(attr(a, 'data-license'), 40) };
  }).filter((x, i, l) => x.src && l.findIndex((y) => y.src === x.src) === i);

  const routes = parseRoutes(d.routes, html);

  // Toppen av siden: området, nøkkelfaktaene (høyde, høydeforskjell, kategorier, sesong) og oversiktsbildet
  const heroB = block(html, 'hero');
  const heroSet = heroB ? attr((/<img\b[^>]*class="hero__img"[^>]*>/.exec(heroB.html) || [''])[0], 'srcset') || '' : '';
  const heroSrc = (heroSet.split(',').map((x) => x.trim().split(/\s+/)).find(([, w]) => w === '1200w') || [])[0];
  const hero = heroB ? {
    area: cut(plain(block(heroB.html, 'hero__eyebrow')?.html, 60), 60),
    chips: (block(heroB.html, 'hero__chips')?.html.match(/<li>[\s\S]*?<\/li>/gi) || []).map((x) => cut(plain(x, 30), 30)).filter(Boolean).slice(0, 6),
    img: /^\/img\/[A-Za-z0-9_-]+\.webp$/.test(heroSrc || '') ? heroSrc : null,
    set: sizesOf(heroSet.split(',').filter((x) => /\.webp\s/.test(x + ' ')).join(',')),
  } : null;

  const meta = Object.fromEntries([...html.matchAll(/<dt>(Sist endret|Gjennomgått)<\/dt>\s*<dd>([^<]*)<\/dd>/g)].map((x) => [x[1] === 'Sist endret' ? 'updated' : 'reviewed', (/\d{2}\.\d{2}\.\d{4}/.exec(x[2]) || [])[0] || null]));
  const startIds = [...new Set([...html.matchAll(/start_id=(\d{1,9})/g)].map((x) => x[1]))].slice(0, 10);
  // Lenkene på siden (vær, mer om stedet), gruppert som der. Bare https, ikke lenker til registeret selv, ikke skjulte,
  // og ikke lenker til startstedet hos kilden (start_id), som stedssiden viser fra oppsettet.
  const linkPart = (/<h2 id="h-log">[\s\S]*?<\/details>/.exec(html) || [])[0] || '';
  const links = [...linkPart.matchAll(/<h3 class="link-group__title">([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3 class="link-group__title">|<\/details>)/g)].map((g) => ({
    title: cut(plain(g[1], 40), 40),
    items: [...g[2].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].filter(([, a]) => !/\shidden\b/.test(a)).map(([, a, inner]) => {
      const href = attr('<a' + a + '>', 'href') || '';
      let u = null; try { u = new URL(href); } catch { /* ikke en gyldig adresse */ }
      if (!u || u.protocol !== 'https:' || /start_id=/.test(href) || (base && u.origin === base)) return null;
      const note = plain((/<small>([\s\S]*?)<\/small>/.exec(inner) || [])[1], 100);
      const text = plain(inner.replace(/<small>[\s\S]*?<\/small>/g, '').replace(/<span class="visually-hidden">[\s\S]*?<\/span>/g, '').replace(/<svg[\s\S]*?<\/svg>/g, ''), 60);
      return text ? { text: cut(text, 60), note: cut(note, 100) || null, href: u.href.slice(0, 400) } : null;
    }).filter(Boolean).slice(0, 6),
  })).filter((g) => g.title && g.items.length).slice(0, 4);

  return {
    name: cut(d.name, 80),
    lead,
    hazards,
    start: { text: startProse ? paras(startProse.html, 2000) : [], launches },
    landing: { text: landProse ? paras(landProse.html, 2000) : [], glide: glide ? cut(plain(glide.html.replace(/<span class="glide__label">[\s\S]*?<\/span>/, ''), 60), 60) : null },
    access: { stats, facts, gpx },
    points: {
      // Hver start for seg: retningene, kategoriene og teksten. Uten eget punkt ligger den på hovedstarten.
      launches: (d.launches || []).map((l) => ({ ...(coord(l) || coord(d.launch) || {}), own: !!coord(l), dirs: dirsOf(l.directions), cats: Array.isArray(l.categories) ? l.categories.map((c) => cut(c, 8)).filter(Boolean) : [],
        ok: !unfit.has(dirsOf(l.directions).join(' ')), q: quality.get(dirsOf(l.directions).join(' ')) || null, text: cut(l.text, 800) })).filter((x) => x.dirs.length).slice(0, 12),
      landings: (d.landings || []).map((l) => ({ ...coord(l), name: cut(l.name, 60), main: !!l.primary })).filter((x) => x.lat).slice(0, 8),
      parking: (d.parking || []).map((l) => ({ ...coord(l), name: cut(l.name, 60) })).filter((x) => x.lat).slice(0, 4),
      // Den første gangruten som linje, for sider som er lagret før routes kom (bruk routes)
      route: routes[0]?.line || [],
    },
    routes,
    hero,
    photos: photos.slice(0, MAX_PHOTOS),
    photosTotal: Math.max(photos.length, +(/Se alle (\d{1,3}) bilder/.exec(html)?.[1] || 0)),
    updated: meta.updated || null,
    reviewed: meta.reviewed || null,
    startIds,
    links,
    landingEle: num((/Landing (\d{1,4}) moh/.exec(block(html, 'airspace-profile')?.html || '') || [])[1]),
  };
}

/** Størrelsene i en srcset fra registeret: [{ src, w }] for bilder under /img/ i webp, høyst 2400 px, minst først. */
export function sizesOf(set) {
  return String(set || '').split(',').map((x) => x.trim().split(/\s+/)).map(([src, w]) => ({ src, w: +String(w || '').replace(/w$/, '') }))
    .filter((x) => /^\/img\/[A-Za-z0-9_-]+\.webp$/.test(x.src || '') && Number.isInteger(x.w) && x.w >= 100 && x.w <= 2400)
    .sort((a, b) => a.w - b.w).slice(0, 8);
}

// ---------- Henting ----------
/** Sidene i registeret fra oppsettet: [{ site, url }], én per sted, bare https og samme opprinnelse. */
export function registerPages(cfg) {
  const sites = pick(cfg, 'register.sites') || [];
  const out = new Map();
  let origin = null;
  for (const s of Array.isArray(sites) ? sites : []) {
    if (!s || !s.site || out.has(s.site) || typeof s.url !== 'string') continue;
    let u;
    try { u = new URL(s.url); } catch { continue; }
    if (u.protocol !== 'https:') continue;
    origin ??= u.origin;
    if (u.origin !== origin) continue;
    out.set(String(s.site).slice(0, 80), u.origin + u.pathname);
  }
  return [...out].map(([site, url]) => ({ site, url }));
}

/** Hentejobben (hver time): de PER_RUN sidene som er eldst, og bare de som ikke er hentet siste døgn. */
export async function siteTextJob(env, { now = Date.now(), fetcher = fetchOut } = {}) {
  const pages = registerPages(await loadSources(env));
  if (!pages.length) return 'ingen sider i oppsettet';
  const rows = new Map((await env.DB.prepare('SELECT site, tried_at FROM site_texts').all()).results.map((r) => [r.site, r.tried_at || 0]));
  const due = pages.filter((p) => !(now - (rows.get(p.site) || 0) < MAX_AGE)).sort((a, b) => (rows.get(a.site) || 0) - (rows.get(b.site) || 0)).slice(0, PER_RUN);
  let ok = 0, bad = 0;
  for (const p of due) {
    let parsed, error = null;
    try {
      const r = await fetcher(p.url, { headers: { 'User-Agent': UA, Accept: 'text/html' } }, { ms: 10e3 });
      if (!r.ok) error = 'svarte ' + r.status;
      else { parsed = parseSitePage(await r.text(), new URL(p.url).origin); error = parsed.error || null; }
    } catch (e) { error = String(e?.message || e).slice(0, 80); }
    if (error) {
      bad++;
      await env.DB.prepare(`INSERT INTO site_texts (site, url, tried_at, errors, error) VALUES (?1, ?2, ?3, 1, ?4)
        ON CONFLICT(site) DO UPDATE SET url = ?2, tried_at = ?3, errors = errors + 1, error = ?4`).bind(p.site, p.url, now, error).run();
    } else {
      ok++;
      await env.DB.prepare(`INSERT INTO site_texts (site, url, data, ok_at, tried_at, errors, error) VALUES (?1, ?2, ?3, ?4, ?4, 0, NULL)
        ON CONFLICT(site) DO UPDATE SET url = ?2, data = ?3, ok_at = ?4, tried_at = ?4, errors = 0, error = NULL`).bind(p.site, p.url, JSON.stringify(parsed), now).run();
    }
  }
  // Steder som ikke lenger står i oppsettet, fjernes
  const keep = new Set(pages.map((p) => p.site));
  for (const site of rows.keys()) if (!keep.has(site)) await env.DB.prepare('DELETE FROM site_texts WHERE site = ?1').bind(site).run();
  if (bad) throw new Error(`${bad} av ${due.length} sider kunne ikke leses, siste gode tekst er beholdt`);
  return `${ok} sider oppdatert`;
}

/**
 * Kort sammendrag av teksten for ett sted, til filtrene i lista over flysteder (GET /api/sitetext/list): retningene med
 * vurderingen (p hovedretning, m mulig), kategoriene (PG, SPG, PPG, HG, vinsj), nivået (PP2–PP5), området, antall
 * farer og den korteste gangruten. Bare tall og korte koder fra teksten som er lagret.
 */
export function siteSummaryOf(t) {
  const dirs = {}, cats = new Set();
  for (const l of t?.points?.launches || []) {
    if (!l.ok) continue;
    (l.dirs || []).forEach((d, i) => { const q = l.q?.[i] === 'm' ? 'm' : 'p'; if (!dirs[d] || q === 'p') dirs[d] = q; });
    (l.cats || []).forEach((c) => cats.add(String(c).toUpperCase()));
  }
  const chips = t?.hero?.chips || [];
  for (const c of chips) { const k = /^(PG|SPG|PPG|HG|vinsj)$/i.exec(String(c).trim()); if (k) cats.add(k[1].toUpperCase()); }
  const lvl = chips.map((c) => /\bPP\s?([2-5])\b/.exec(String(c))).find(Boolean);
  const routes = (t?.routes || []).filter((r) => Number.isFinite(r.walkMin) || Number.isFinite(r.km));
  const walk = routes.length ? routes.reduce((a, r) => ((r.walkMin ?? 1e9) < (a.walkMin ?? 1e9) ? r : a)) : null;
  return { dirs, cats: [...cats].filter((c) => /^(PG|SPG|PPG|HG|VINSJ)$/.test(c)).sort(), level: lvl ? 'PP' + lvl[1] : null,
    area: t?.hero?.area ? String(t.hero.area).slice(0, 60) : null, hazards: (t?.hazards || []).length,
    walk: walk ? { min: Number.isFinite(walk.walkMin) ? walk.walkMin : null, km: Number.isFinite(walk.km) ? walk.km : null, up: Number.isFinite(walk.up) ? walk.up : null } : null };
}

// ---------- API ----------
/**
 * GET /api/sitetext?site=<id>: teksten for ett sted, eller { text: null } når den mangler.
 * GET /api/sitetext/list: sammendraget av alle stedene (retninger, kategorier, nivå, farer, gangrute) til filtrene.
 * GET /api/sitetext/img/<fil>.webp: et bilde fra registeret, gjennom Workeren, fordi sidene bare viser bilder fra egen
 * opprinnelse. Bare filer under /img/ hos registeret, og bare webp. Vasket for metadata før det sendes videre.
 * GET /api/sitetext/gpx?site=<id>&n=<nr>: gangruta som GPX med bare punkter og høyde (routeGPX i src/tracktext.js).
 */
export async function siteTextRoutes(path, m, env, url, { json, err }) {
  if (m !== 'GET') return null;
  // Sammendraget for alle stedene med tekst, til filtrene i lista over flysteder (siteSummaryOf over)
  if (path === '/sitetext/list') {
    const { results } = await env.DB.prepare('SELECT site, data FROM site_texts WHERE data IS NOT NULL').all().catch(() => ({ results: [] }));
    const sites = {};
    for (const r of results) { try { sites[r.site] = siteSummaryOf(JSON.parse(r.data)); } catch { /* ødelagt rad */ } }
    return json({ sites }, 200, { 'Cache-Control': 'private, max-age=3600' });
  }
  if (path === '/sitetext') {
    const site = String(url.searchParams.get('site') || '').slice(0, 80);
    if (!site) return err(400, 'Mangler site');
    const row = await env.DB.prepare('SELECT url, data, ok_at FROM site_texts WHERE site = ?1').bind(site).first().catch(() => null);
    if (!row || !row.data) return json({ text: null }, 200, { 'Cache-Control': 'private, max-age=300' });
    const text = JSON.parse(row.data);
    if (text.access?.gpx) text.access.gpx = new URL(text.access.gpx, row.url).href;
    // GPX-filene lastes ned gjennom Workeren, så siden ikke lenker ut til registeret
    (text.routes || []).forEach((r, i) => { r.gpx = r.gpx ? 'api/sitetext/gpx?' + new URLSearchParams({ site, n: String(i) }) : null; });
    delete text.access?.gpx;
    const via = (x) => 'api/sitetext/img/' + x.slice(5);
    const setVia = (l) => (Array.isArray(l) ? l.map((x) => ({ src: via(x.src), w: x.w })) : []);
    text.photos = (text.photos || []).map((p) => ({ ...p, src: via(p.src), big: p.big ? via(p.big) : null, set: setVia(p.set) }));
    if (text.hero?.img) text.hero = { ...text.hero, img: via(text.hero.img), set: setVia(text.hero.set) };
    return json({ text, url: row.url, fetchedAt: row.ok_at }, 200, { 'Cache-Control': 'private, max-age=300' });
  }
  if (path === '/sitetext/gpx') {
    const site = String(url.searchParams.get('site') || '').slice(0, 80), n = +url.searchParams.get('n') || 0;
    const row = site ? await env.DB.prepare('SELECT url, data FROM site_texts WHERE site = ?1').bind(site).first().catch(() => null) : null;
    const route = row?.data ? JSON.parse(row.data).routes?.[n] : null, file = route?.gpx;
    if (!file || !GPX_RE.test(file)) return err(404, 'Ukjent gangrute');
    const r = await fetchOut(new URL(file, row.url).href, { headers: { 'User-Agent': UA, Accept: 'application/gpx+xml' } }, { ms: 10e3 });
    const body = r.ok ? await r.text() : '';
    // Bare punktene og høyden går videre (src/tracktext.js): ingen tider, navn på enheter eller andre felt fra fila
    const clean = /^\s*(<\?xml[^>]*>\s*)?<gpx\b/.test(body) && body.length <= 2e6 ? routeGPX(body, route.name) : null;
    if (!clean) return err(404, 'Ukjent gangrute');
    const name = (site + (n ? '-' + (n + 1) : '') + '-gangrute.gpx').replace(/[^A-Za-z0-9_.-]/g, '');
    return new Response(clean, { headers: { 'Content-Type': 'application/gpx+xml', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
  }
  const im = /^\/sitetext\/img\/([A-Za-z0-9_-]{1,120}\.webp)$/.exec(path);
  if (im) {
    const pages = registerPages(await loadSources(env));
    if (!pages.length) return err(404, 'Ukjent bilde');
    const r = await fetchOut(new URL(pages[0].url).origin + '/img/' + im[1], { headers: { 'User-Agent': UA, Accept: 'image/webp' } }, { ms: 10e3 });
    if (!r.ok || r.headers.get('Content-Type') !== 'image/webp' || Number(r.headers.get('Content-Length')) > MAX_IMG_BYTES) { await r.body?.cancel(); return err(404, 'Ukjent bilde'); }
    // Vasket for metadata (fotograf, rettigheter, kamera, miniatyrbilde) før bildet vises (src/metaclean.js)
    const buf = await r.arrayBuffer(), img = buf.byteLength <= MAX_IMG_BYTES ? cleanImage(buf) : null;
    if (!img || img.type !== 'image/webp') return err(404, 'Ukjent bilde');
    return new Response(img.bytes, { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff' } });
  }
  return null;
}
