// Stopper bygget hvis siden har kode som Content-Security-Policy ville blokkert eller som svekker den:
//  - innebygde skript, <style>, style-attributter og hendelsesattributter (onclick o.l.) i HTML-filene
//  - skript, stilark eller skrifter fra andre opprinnelser
//  - CSP i public/_headers uten de påkrevde direktivene, eller med 'unsafe-inline' / 'unsafe-eval'
//  - id-er som DOMPurify fjerner fordi de kolliderer med egenskaper på document eller skjemaer (DOM clobbering)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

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

const headers = readFileSync(join(pub, '_headers'), 'utf8');
const csp = (headers.match(/^\s*Content-Security-Policy:\s*(.+)$/m) || [])[1] || '';
const need = ["default-src 'none'", "object-src 'none'", "script-src 'self'", "style-src 'self'", "frame-ancestors 'none'", "base-uri 'none'",
  "require-trusted-types-for 'script'", 'trusted-types default dompurify xml'];
for (const d of need) if (!csp.includes(d)) errors.push(`public/_headers: CSP mangler «${d}»`);
for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", ' *;', 'http:']) {
  if (csp.includes(bad)) errors.push(`public/_headers: CSP har ${bad.trim()}`);
}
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
