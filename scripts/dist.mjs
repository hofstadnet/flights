// Lager dist/, som er det som publiseres: en kopi av public/ der skript og stilark også ligger under /v/<sum av innholdet>/.
// HTML-filene peker dit, med relative adresser (v/<sum>/…), så siden også virker under en sti (docs/grunnsti.md).
// Nettleseren kan da beholde filene lenge (public/_headers) uten å spørre serveren ved hvert besøk, og en endret fil
// får ny adresse. De vanlige adressene finnes fortsatt: koden til bokmerket hentes derfra, og
// Workeren bruker dem når en gammel adresse ikke finnes lenger (src/files.js).
// Kjøres av «npm run build», etter scripts/vendor.mjs. Lokalt (npm run dev) brukes public/ direkte.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ENTRY, appFiles, appSum } from './appsum.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');
rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'public'), out, { recursive: true });

const done = new Map();
/** Legger en fil fra dist/ under /v/<sum>/ og gir den nye adressen. path begynner med «/». */
function versioned(path) {
  if (done.has(path)) return done.get(path);
  if (!existsSync(join(out, path))) throw new Error(`${path} finnes ikke`);
  // Appen og delene den importerer (js/app/), under én sum (scripts/appsum.mjs)
  if (path === APP_ENTRY) {
    const sum = appSum(out);
    for (const p of appFiles(out)) {
      mkdirSync(dirname(join(out, `/v/${sum}${p}`)), { recursive: true });
      cpSync(join(out, p), join(out, `/v/${sum}${p}`));
    }
    done.set(path, `/v/${sum}${path}`);
    return done.get(path);
  }
  let body = readFileSync(join(out, path));
  // Stilarkene flytter seg, så adressene i dem må regnes om. De peker tilbake til mappen siden står i («../» for hvert
  // nivå under /v/<sum>/), ikke til roten, så siden også virker under en sti (docs/grunnsti.md).
  const up = '../'.repeat(path.split('/').length);
  if (path.endsWith('.css')) body = Buffer.from(body.toString('utf8').replace(/url\((['"]?)([^'")]+)\1\)/g, (all, q, u) => (/^(data:|\/|#|https?:)/.test(u) ? all : `url(${q}${up}${posix.join(posix.dirname(path), u).slice(1)}${q})`)));
  // Lista over 3D-filene, som også avgjør hvilke skriptadresser siden godtar
  if (path === '/js/security.js') {
    let n = 0;
    body = Buffer.from(body.toString('utf8').replace(/(SCRIPTS_3D = Object\.freeze\(\[)([^\]]*)(\]\))/, (all, a, list, z) => { n++; return a + list.replace(/'([^']+)'/g, (m, f) => `'${versioned(posix.join('/', f)).slice(1)}'`) + z; }));
    if (n !== 1) throw new Error('Fant ikke lista SCRIPTS_3D i js/security.js');
  }
  const to = `/v/${createHash('sha256').update(body).digest('hex').slice(0, 12)}${path}`;
  mkdirSync(dirname(join(out, to)), { recursive: true });
  writeFileSync(join(out, to), body);
  done.set(path, to);
  return to;
}

// konto/… leveres av den felles kontoen over bindingen (src/konto.js) og står ikke i public/
for (const name of readdirSync(out).filter((n) => n.endsWith('.html'))) {
  const html = readFileSync(join(out, name), 'utf8');
  writeFileSync(join(out, name), html.replace(/(<(?:script\b[^>]*\bsrc|link\b[^>]*\brel="stylesheet"[^>]*\bhref)=")([^"]+)(")/g, (m, a, u, z) => (u.startsWith('konto/') ? m : a + versioned(posix.join('/', u)).slice(1) + z)));
}
console.log(`dist: ${done.size} filer har fått adresse etter innholdet`);
