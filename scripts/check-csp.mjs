// Stopper bygget hvis siden har kode som Content-Security-Policy ville blokkert eller som svekker den:
//  - innebygde skript, <style>, style-attributter og hendelsesattributter (onclick o.l.) i HTML-filene
//  - skript, stilark eller skrifter fra andre opprinnelser
//  - CSP i public/_headers uten de påkrevde direktivene, eller med 'unsafe-inline' / 'unsafe-eval'
//  - id-er som DOMPurify fjerner fordi de kolliderer med egenskaper på document eller skjemaer (DOM clobbering)
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ENTRY, appFiles, appSum } from './appsum.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const errors = [];

const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (n === 'vendor') return [];
  return statSync(p).isDirectory() ? walk(p) : [p];
});

for (const file of walk(pub).filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(file, 'utf8');
  const rel = relative(root, file);
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc=/.test(m[1]) || m[2].trim()) errors.push(`${rel}: innebygd skript`);
    const src = (m[1].match(/\bsrc="([^"]+)"/) || [])[1];
    if (src && /^(https?:)?\/\//.test(src)) errors.push(`${rel}: skript fra annen opprinnelse: ${src}`);
  }
  for (const m of html.matchAll(/<link\b[^>]*href="([^"]+)"/gi)) {
    if (/^(https?:)?\/\//.test(m[1])) errors.push(`${rel}: stilark eller ressurs fra annen opprinnelse: ${m[1]}`);
  }
  if (/<style\b/i.test(html)) errors.push(`${rel}: <style>-blokk`);
  if (/\sstyle\s*=/i.test(html)) errors.push(`${rel}: style-attributt`);
  if (/\son[a-z]+\s*=/i.test(html)) errors.push(`${rel}: hendelsesattributt (onclick o.l.)`);
  if (/javascript:/i.test(html)) errors.push(`${rel}: javascript:-adresse`);
}

// Skriptene skal ikke laste kode fra andre opprinnelser eller bruke eval.
for (const file of walk(pub).filter((f) => f.endsWith('.js'))) {
  const js = readFileSync(file, 'utf8');
  const rel = relative(root, file);
  if (/\beval\s*\(|new Function\s*\(/.test(js)) errors.push(`${rel}: eval eller new Function`);
  if (/\bimport\s*\(\s*['"`]https?:/.test(js)) errors.push(`${rel}: import fra annen opprinnelse`);
}

// Skriptene som hentes etter behov (3D), er det eneste unntaket i Trusted Types-policyen. Lista skal bare ha egne filer som finnes.
const list3d = (readFileSync(join(pub, 'js/security.js'), 'utf8').match(/SCRIPTS_3D = Object\.freeze\(\[([^\]]*)\]\)/) || [])[1] || '';
const files3d = [...list3d.matchAll(/'([^']*)'/g)].map((m) => m[1]);
if (!files3d.length) errors.push('public/js/security.js: fant ikke lista SCRIPTS_3D');
for (const f of files3d) {
  if (!/^(vendor\/three\/[\w.]+|js\/view3d)\.js$/.test(f)) errors.push(`public/js/security.js: ${f} er ikke en del av 3D-visningen`);
  else if (!existsSync(join(pub, f))) errors.push(`public/js/security.js: ${f} finnes ikke (er «npm run build» kjørt?)`);
}

// Det som publiseres (scripts/dist.mjs): alle skript og stilark i HTML-filene, og 3D-filene, ligger under summen av innholdet.
// Er en slik fil endret uten at adressen er det, blir den gamle liggende i nettleserne i et år.
const dist = join(root, 'dist');
if (!existsSync(dist)) errors.push('dist/ finnes ikke (er «npm run build» kjørt?)');
else {
  const refs = readdirSync(dist).filter((n) => n.endsWith('.html')).flatMap((n) => [...readFileSync(join(dist, n), 'utf8').matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => [n, m[1]]));
  const sec = refs.find(([, u]) => u.endsWith('/js/security.js'));
  const list = sec && existsSync(join(dist, sec[1])) && (readFileSync(join(dist, sec[1]), 'utf8').match(/SCRIPTS_3D = Object\.freeze\(\[([^\]]*)\]\)/) || [])[1];
  if (!list) errors.push('dist: fant ikke lista SCRIPTS_3D');
  else refs.push(...[...list.matchAll(/'([^']*)'/g)].map((m) => ['js/security.js', m[1]]));
  for (const [from, u] of refs) {
    // konto/… leveres av den felles kontoen (src/konto.js) med kort hurtiglager, ikke fra dist/
    if (u.startsWith('konto/shell/')) continue;
    // Relative adresser (v/<sum>/…), så siden også virker under en sti (docs/grunnsti.md)
    const sum = (u.match(/^v\/([0-9a-f]{12})\//) || [])[1];
    if (!sum) errors.push(`dist/${from}: ${u} har ikke summen av innholdet i adressen`);
    else if (u.endsWith(APP_ENTRY)) {
      // Appen og delene i js/app/ har én sum for alle filene (scripts/appsum.mjs)
      const at = join(dist, 'v', sum);
      if (!appFiles(join(dist)).every((p) => existsSync(join(at, p))) || appSum(at) !== sum || appSum(dist) !== sum) errors.push(`dist/${from}: ${u} eller delene i js/app/ finnes ikke eller stemmer ikke med innholdet`);
    } else if (!existsSync(join(dist, u)) || createHash('sha256').update(readFileSync(join(dist, u))).digest('hex').slice(0, 12) !== sum) errors.push(`dist/${from}: ${u} finnes ikke eller stemmer ikke med innholdet`);
  }
}

const headers = readFileSync(join(pub, '_headers'), 'utf8');
const csp = (headers.match(/^\s*Content-Security-Policy:\s*(.+)$/m) || [])[1] || '';
const need = ["default-src 'none'", "object-src 'none'", "script-src 'self'", "style-src 'self'", "frame-ancestors 'none'", "base-uri 'none'",
  "require-trusted-types-for 'script'", 'trusted-types default dompurify xml'];
for (const d of need) if (!csp.includes(d)) errors.push(`public/_headers: CSP mangler «${d}»`);
// Siden (/) får CSP fra Workeren (src/sources.js), med kildene fra oppsettet lagt til. Grunnlaget skal være det samme.
const base = (readFileSync(join(root, 'src/sources.js'), 'utf8').match(/BASE_CSP = "([^"]+)"/) || [])[1];
if (base !== csp.trim()) errors.push('public/_headers: CSP er ikke lik BASE_CSP i src/sources.js');
// Ingen andre opprinnelser i hodene: de kommer fra oppsettet for kildene, som ikke står i repoet.
if (/https?:\/\//.test(csp)) errors.push('public/_headers: CSP har en adresse. Kildene legges i oppsettet (docs/kilder.md).');
for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", ' *;', 'http:']) {
  if (csp.includes(bad)) errors.push(`public/_headers: CSP har ${bad.trim()}`);
}
// Service workeren (beslutning 0019 og 0045): én fast fil som tar imot filer som deles til Flylogg og lagrer siden for
// bruk uten nett. Den skal ikke laste annen kode eller sende varsler, og API-et skal aldri mellomlagres der.
const workerSrc = (csp.match(/worker-src ([^;]+)/) || [])[1] || '';
if (workerSrc.trim() !== "'self'") errors.push(`public/_headers: worker-src skal være 'self', er «${workerSrc}»`);
const sw = existsSync(join(pub, 'sw.js')) ? readFileSync(join(pub, 'sw.js'), 'utf8') : '';
if (!sw) errors.push('public/sw.js finnes ikke');
for (const [re, what] of [[/\bimportScripts\b|\bimport\s*\(/, 'laster annen kode'], [/pushManager|['"]push['"]|showNotification/i, 'sender varsler']]) {
  if (re.test(sw.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1'))) errors.push(`public/sw.js ${what}`);
}
if (sw && !/url\.pathname\.startsWith\(`\$\{BASE\}api\/`\)/.test(sw)) errors.push('public/sw.js skal slippe API-et (/api/) rett til nettet');
const scriptSrc = (csp.match(/script-src ([^;]+)/) || [])[1] || '';
if (scriptSrc.trim() !== "'self'") errors.push(`public/_headers: script-src skal bare være 'self', er «${scriptSrc}»`);

// DOMPurify fjerner id="…" når navnet finnes på document eller et skjema (dir, clear, reset o.l.).
// Da finner ikke koden elementet, og siden stopper. Lista dekker navnene som er naturlige å bruke som id.
const CLOBBER = new Set(['dir', 'clear', 'reset', 'submit', 'action', 'method', 'target', 'elements', 'length', 'name', 'title', 'forms',
  'images', 'links', 'cookie', 'domain', 'body', 'head', 'location', 'all', 'embeds', 'plugins', 'scripts', 'anchors', 'fonts', 'children',
  'attributes', 'encoding', 'images', 'open', 'close', 'write', 'hidden', 'timeline', 'fullscreen', 'designMode', 'referrer', 'lang']);
for (const file of walk(pub).filter((f) => /\.(html|js)$/.test(f))) {
  for (const m of readFileSync(file, 'utf8').matchAll(/\bid="([A-Za-z][\w-]*)"/g)) {
    if (CLOBBER.has(m[1])) errors.push(`${relative(root, file)}: id="${m[1]}" fjernes av DOMPurify (kolliderer med document/form)`);
  }
}

if (errors.length) {
  console.error('CSP-sjekken fant feil:\n' + errors.map((e) => ' - ' + e).join('\n'));
  process.exit(1);
}
console.log('CSP-sjekken er grønn.');
