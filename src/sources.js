// Oppsettet for tjenestene siden henter fra: adresser, navn, krediteringer og grenser. Det står aldri i repoet, bare i
// databasen (app_kv «sources», JSON) eller lokalt i variabelen SOURCES (.dev.vars). Koden kjenner bare nøytrale nøkler.
//
// Nettleseren får alt utenom «server» fra /sources.json. Content-Security-Policy for sidene lages her fra de samme
// adressene, så bare opprinnelsene i oppsettet er tillatt. Mangler oppsettet, virker siden uten kart og oppslag.
//
// Nøklene er beskrevet i docs/kilder.md.

const KEY = 'sources';
const TTL = 60e3;
let cache = null, cacheAt = 0, cacheOf = null;

/** Oppsettet som objekt, eller {} når det mangler eller ikke kan leses. Hurtigbuffer på ett minutt per isolat. */
export async function loadSources(env, now = Date.now()) {
  if (env.SOURCES) {
    if (cacheOf !== env.SOURCES) { cacheOf = env.SOURCES; cache = parse(env.SOURCES); }
    return cache;
  }
  if (cache && cacheOf === env.DB && now - cacheAt < TTL) return cache;
  let row = null;
  try { row = await env.DB.prepare('SELECT value FROM app_kv WHERE key = ?1').bind(KEY).first(); } catch { /* tabellen finnes ikke ennå */ }
  cache = parse(row && row.value); cacheAt = now; cacheOf = env.DB;
  return cache;
}
const parse = (t) => { try { const j = JSON.parse(t || '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } };

/** Én verdi fra oppsettet med punktum mellom nøklene («server.forecast.url»), eller undefined. */
export function pick(cfg, path) {
  return String(path).split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), cfg);
}

/** Fyller inn {navn} i en adressemal. Verdiene settes inn som de er, så den som kaller, koder dem. */
export function fill(tpl, vars = {}) {
  return String(tpl).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Delen av oppsettet som nettleseren får. Det som står under «server», sendes aldri. */
export function publicSources(cfg) {
  const { server, ...rest } = cfg || {}; // eslint-disable-line no-unused-vars
  return rest;
}

// Opprinnelsen til en https-adresse i oppsettet (malene kan ha {z} o.l. i stien, men aldri i vertsnavnet).
const originOf = (u) => {
  const m = /^https:\/\/([a-z0-9.-]+\.[a-z]{2,})(?::\d+)?(?=[/?#]|$)/i.exec(String(u || ''));
  return m ? 'https://' + m[1].toLowerCase() : null;
};
// Alle adresser under en del av oppsettet
const urlsIn = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(urlsIn) : []);

/**
 * Content-Security-Policy for sidene. BASE_CSP er den samme som i public/_headers (scripts/check-csp.mjs sjekker det).
 * Bilder kan bare komme fra kartflisene («tiles»), og kall bare til oppslagene («geo», «wx») og høydeflisene.
 */
export const BASE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests; require-trusted-types-for 'script'; trusted-types default dompurify xml";
export function pageCsp(cfg) {
  const uniq = (list) => [...new Set(list.map(originOf).filter(Boolean))].sort();
  const tiles = (cfg && cfg.tiles) || {};
  const img = uniq(urlsIn(tiles));
  const connect = uniq([...urlsIn((cfg && cfg.geo) || {}), ...urlsIn((cfg && cfg.wx) || {}), ...urlsIn(tiles.elev || {})]);
  return BASE_CSP
    .replace("img-src 'self' data: blob:", ["img-src 'self' data: blob:", ...img].join(' '))
    .replace("connect-src 'self'", ["connect-src 'self'", ...connect].join(' '));
}

/** /sources.json: oppsettet for nettleseren. Kort hurtigbuffer, så en endring i databasen når fram i løpet av minutter. */
export async function sourcesFile(env) {
  const body = JSON.stringify(publicSources(await loadSources(env)));
  return new Response(body, { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  } });
}

/** Sidene (index.html) med Content-Security-Policy fra oppsettet. Resten av hodene kommer fra public/_headers. */
export async function pageWithCsp(req, env) {
  const res = await env.ASSETS.fetch(req);
  if (!(res.headers.get('Content-Type') || '').startsWith('text/html')) return res;
  const out = new Response(res.body, res);
  out.headers.set('Content-Security-Policy', pageCsp(await loadSources(env)));
  return out;
}

/**
 * Eldre adresser som fortsatt er i bruk utenfor siden (server.legacy i oppsettet), for eksempel bokmerket som er dratt
 * til bokmerkelinja hos brukerne. Navnene står bare i oppsettet:
 *   server.legacy.bookmark: { path, global } → koden til bokmerket (/js/bokmerke.js) på den gamle adressen, med den
 *   gamle funksjonen som kaller den nye med kilden fra oppsettet.
 * Gir null når adressen ikke er en av dem.
 */
export async function legacyFile(req, env, url) {
  const cfg = await loadSources(env), bm = pick(cfg, 'server.legacy.bookmark');
  if (!bm || url.pathname !== bm.path || !/^[A-Za-z_$][\w$]*$/.test(bm.global || '')) return null;
  const plain = new URL(url); plain.pathname = '/js/bokmerke.js'; plain.search = '';
  const res = await env.ASSETS.fetch(new Request(plain, req));
  if (!res.ok) return res;
  const arg = JSON.stringify({ host: pick(cfg, 'ext.host') || '', name: pick(cfg, 'ext.label') || '', page: pick(cfg, 'ext.page') || '' });
  const body = (await res.text()) + `\nwindow[${JSON.stringify(bm.global)}] = function (d, w) { return window.HN_BOOKMARKLET(d, w, ${arg}); };\n`;
  const out = new Response(body, res);
  out.headers.set('Content-Type', 'text/javascript; charset=utf-8');
  out.headers.delete('Content-Length');
  return out;
}
