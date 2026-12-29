// Produsentregisteret: hvem produsentene er, og sidene der de viser modellene sine (beslutning 0040).
//
// Den ukentlige sjekken av nytt utstyr (src/market.js) leser sidene her og finner modeller som mangler i
// vingeregisteret. Bare lenkene til modellsidene leses, aldri bilder eller tekst. Robotreglene (robots.txt) sjekkes
// hver gang før en side leses, og en produsent som stenger for roboter, står med robots: false og leses ikke.
//
// Per produsent:
//   name    navnet som i vingeregisteret (src/wingdata.js)
//   site    forsiden
//   robots  false når produsenten stenger for roboter (da leses ingenting)
//   pages   sidene med modellene: { kind, url, link }
//             kind  glider (vinger), harness (seler), reserve (nødskjermer), mixed (alt på én side)
//             url   siden som leses
//             link  regulært uttrykk for lenkene til modellene, med navnet på modellen i gruppe 1
//   skip    navn i lenkene som ikke er modeller (sider om tilbehør, service og lignende)
//
// Nye produsenter: legg dem inn her, åpne sidene og sjekk robotreglene først. Tester: tests/unit/market.test.mjs.

export const MAKERS = [
  { name: 'Ozone', site: 'https://flyozone.com/paragliders', pages: [
    { kind: 'glider', url: 'https://flyozone.com/paragliders/products/gliders', link: '^/paragliders/products/gliders/([a-z0-9-]+)$' },
    { kind: 'harness', url: 'https://flyozone.com/paragliders/products/gliders', link: '^/paragliders/products/harnesses/([a-z0-9-]+)$' },
    { kind: 'reserve', url: 'https://flyozone.com/paragliders/products/gliders', link: '^/paragliders/products/reserves/([a-z0-9-]+)$' },
  ] },
  { name: 'Nova', site: 'https://www.nova.eu/en/', pages: [
    { kind: 'glider', url: 'https://www.nova.eu/en/gliders', link: '^/en/gliders/([a-z0-9-]+)$' },
    { kind: 'harness', url: 'https://www.nova.eu/en/harnesses', link: '^/en/harnesses/([a-z0-9-]+)$' },
    { kind: 'reserve', url: 'https://www.nova.eu/en/parachutes', link: '^/en/parachutes/([a-z0-9-]+)$' },
  ] },
  { name: 'Gin', site: 'https://www.gingliders.com/en/', pages: [
    { kind: 'glider', url: 'https://www.gingliders.com/en/paragliders/', link: '^https://www\\.gingliders\\.com/en/paragliders/[a-z-]+/([a-z0-9-]+)/$' },
    { kind: 'harness', url: 'https://www.gingliders.com/en/harnesses/', link: '^https://www\\.gingliders\\.com/en/harnesses/[a-z-]+/([a-z0-9-]+)/$' },
  ] },
  { name: 'Phi', site: 'https://phi-air.com/', pages: [
    { kind: 'mixed', url: 'https://phi-air.com/', link: '^https://phi-air\\.com/(?:project/)?([a-z0-9_-]+)/$' },
  ], skip: ['dealers', 'imprint', 'feed', 'comments', 'de', 'fr', 'overview', 'ppt', 'author', 'wp-json'] },
  { name: 'Niviuk', site: 'https://niviuk.com/en', pages: [
    { kind: 'mixed', url: 'https://niviuk.com/en/gliders', link: '^https://niviuk\\.com/en/([a-z0-9-]+)$' },
  ] },
  { name: 'Swing', site: 'https://www.swing.de/en/', pages: [
    { kind: 'mixed', url: 'https://www.swing.de/en/paragliders', link: '^https://www\\.swing\\.de/produkte/([a-z0-9-]+)/$' },
  ], skip: ['premodels-harness', 'premodels-paragliders', 'premodels-powerplay', 'premodels-reserve'] },
  { name: 'Skywalk', site: 'https://skywalk.info/', pages: [
    { kind: 'mixed', url: 'https://skywalk.info/product-overview/', link: '^https://skywalk\\.info/project/([a-z0-9-]+)/?$' },
  ] },
  { name: 'UP', site: 'https://www.up-paragliders.com/', pages: [
    { kind: 'glider', url: 'https://www.up-paragliders.com/paragliders', link: '^(?:https://www\\.up-paragliders\\.com)?/paragliders/([a-z0-9-]+)$' },
  ] },
  { name: 'Advance', site: 'https://www.advance.ch/en', robots: false, pages: [] },
];

/** Produsenten med navnet (som i vingeregisteret), eller null. */
export function maker(name) {
  const n = String(name || '').toLowerCase();
  return MAKERS.find((m) => m.name.toLowerCase() === n) || null;
}

/**
 * Om en sti kan leses etter robotreglene for alle roboter («User-agent: *»). Lengste regel vinner, Allow foran
 * Disallow ved lik lengde. Uten regler: ja. * og $ i reglene støttes.
 */
export function robotsAllows(text, path) {
  const groups = [];
  let cur = null, lastWasAgent = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase()); lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && (k === 'allow' || k === 'disallow') && v) cur.rules.push({ allow: k === 'allow', v });
    }
  }
  const rules = groups.filter((g) => g.agents.includes('*')).flatMap((g) => g.rules);
  let best = null;
  for (const r of rules) {
    const end = r.v.endsWith('$'), body = end ? r.v.slice(0, -1) : r.v;
    const re = new RegExp('^' + body.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : ''));
    if (!re.test(path)) continue;
    if (!best || r.v.length > best.v.length || (r.v.length === best.v.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

/** Lenkene til modellene på en side: [{ slug, url }], uten dubletter og uten navnene i skip. */
export function modelLinks(html, page, skip = []) {
  const re = new RegExp(page.link), out = new Map();
  for (const m of String(html || '').matchAll(/href="([^"#?]+)"/g)) {
    const href = m[1].replace(/&amp;/g, '&'), r = href.match(re);
    if (!r || skip.includes(r[1])) continue;
    if (!out.has(r[1])) out.set(r[1], { slug: r[1], url: new URL(href, page.url).href });
  }
  return [...out.values()];
}
