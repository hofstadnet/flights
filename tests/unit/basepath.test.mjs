// Flylogg skal kunne stå under en sti på en annen adresse (for eksempel /flylogg/ på en samlet side), i tillegg til på
// sin egen (docs/grunnsti.md). Da må egne filer og API-et nås relativt: «js/app.js» og «api/flights», ikke «/js/app.js».
// Testen stopper nye adresser fra roten til noe siden selv har: mappene og filene i public/, api/, v/ og del.
// Unntak: /cdn-cgi/ hører til innloggingen på verten, og bokmerket bygger adressen fra Flyloggs egen adresse (d + '/js/…').
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../../public/', import.meta.url));
const OWN = new Set([...readdirSync(dir).map((n) => n.replace(/\.[^.]+$/, '')), 'api', 'v', 'del', 'vendor', 'sources']);

export function rootPaths(text) {
  const out = [];
  for (const m of text.matchAll(/(?:href|src|action)=["'](\/(?!\/)[^"']*)["']|(\+ )?["'`](\/[\w.-]+[^"'`\s]*)["'`]/gi)) {
    if (m[2]) continue; // d + '/js/…': en hel adresse til Flylogg, ikke en sti på siden
    const p = m[1] || m[3];
    if (p.startsWith('/cdn-cgi/')) continue;
    const top = p.split('/')[1].replace(/\.[^.]+$/, '');
    if (m[1] || OWN.has(top)) out.push(p);
  }
  return out;
}

test('egne adresser i public/ er relative, så Flylogg virker under en sti', () => {
  const files = ['index.html', 'sw.js', 'manifest.webmanifest', ...readdirSync(dir + 'js').filter((f) => f.endsWith('.js')).map((f) => 'js/' + f), ...readdirSync(dir + 'js/app').map((f) => 'js/app/' + f)];
  for (const f of files) {
    const text = readFileSync(dir + f, 'utf8');
    const found = f.endsWith('.webmanifest') ? [...text.matchAll(/"(\/[^"]*)"/g)].map((m) => m[1]) : rootPaths(text);
    assert.deepEqual(found, [], `${f} har adresser fra roten`);
  }
});

test('sjekken finner adresser fra roten og godtar relative', () => {
  assert.deepEqual(rootPaths('<link href="/styles.css"> fetch(\'/api/flights\') src="/"'), ['/styles.css', '/api/flights', '/']);
  assert.deepEqual(rootPaths('<link href="styles.css"> fetch(\'api\' + path) call(\'GET\', \'/flights\') s.src = d + \'/js/bokmerke.js\''), []);
  assert.deepEqual(rootPaths('<a href="/cdn-cgi/access/logout">'), []);
});
