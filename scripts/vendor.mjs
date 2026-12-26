// Kopierer bibliotekene og skriftene fra node_modules til public/vendor/, så siden laster alt fra egen opprinnelse.
// Versjonene er låst i package.json og package-lock.json. public/vendor/ ligger ikke i git og lages ved hvert bygg.
// Kjøres av «npm run build».
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = (p) => join(root, 'node_modules', p);
const out = join(root, 'public', 'vendor');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const files = {
  'leaflet/leaflet.js': 'leaflet/dist/leaflet.js',
  'leaflet/leaflet.css': 'leaflet/dist/leaflet.css',
  'leaflet/images': 'leaflet/dist/images',
  'three/three.min.js': 'three/build/three.min.js',
  'three/OrbitControls.js': 'three/examples/js/controls/OrbitControls.js',
  'three/LineSegmentsGeometry.js': 'three/examples/js/lines/LineSegmentsGeometry.js',
  'three/LineGeometry.js': 'three/examples/js/lines/LineGeometry.js',
  'three/LineMaterial.js': 'three/examples/js/lines/LineMaterial.js',
  'three/LineSegments2.js': 'three/examples/js/lines/LineSegments2.js',
  'three/Line2.js': 'three/examples/js/lines/Line2.js',
  'fflate/fflate.js': 'fflate/umd/index.js',
  'qrcode/qrcode.js': 'qrcode-generator/dist/qrcode.js',
  'dompurify/purify.min.js': 'dompurify/dist/purify.min.js',
};
for (const [to, from] of Object.entries(files)) {
  mkdirSync(dirname(join(out, to)), { recursive: true });
  cpSync(nm(from), join(out, to), { recursive: true });
}

// Skriftene: bare latin (dekker æ, ø og å) og vektene siden bruker. ?v= er en sum av innholdet: filene mellomlagres lenge
// i nettleseren (public/_headers), og en ny versjon av skriften får ny adresse.
const fonts = [
  ['Inter', '@fontsource/inter', 'inter', [400, 500, 600, 700]],
  ['Inter Tight', '@fontsource/inter-tight', 'inter-tight', [400, 500, 600, 700, 800]],
  // Etikettene i designet «Fjord» (public/design-fjord.css)
  ['IBM Plex Mono', '@fontsource/ibm-plex-mono', 'ibm-plex-mono', [500, 600]],
];
mkdirSync(join(out, 'fonts'), { recursive: true });
let css = '/* Laget av scripts/vendor.mjs fra @fontsource. Ikke rediger. */\n';
for (const [family, pkg, prefix, weights] of fonts) {
  for (const w of weights) {
    const file = `${prefix}-latin-${w}-normal.woff2`;
    cpSync(nm(`${pkg}/files/${file}`), join(out, 'fonts', file));
    const sum = createHash('sha256').update(readFileSync(join(out, 'fonts', file))).digest('hex').slice(0, 10);
    css += `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${w};src:url(./${file}?v=${sum}) format('woff2');}\n`;
  }
}
writeFileSync(join(out, 'fonts', 'fonts.css'), css);
console.log('vendor: kopierte bibliotekene og skriftene til public/vendor/');
