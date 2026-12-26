// Stopper navn og adresser på kildene i repoet (docs/kilder.md, beslutning 0031).
//
// Ordene står ikke her, bare i hemmeligheten SOURCE_TERMS (ett ord per linje, store og små bokstaver teller ikke).
// Mangler den, hoppes sjekken over. Treffene skrives som fil og linje, aldri ordet, siden loggen er offentlig.
// Søker i alle filene git kjenner (utenom låsefilen og binærfiler), og i commit-meldingene og navnet på grenen når
// BASE_SHA og HEAD_SHA er satt, og i navnet på grenen, tittelen og beskrivelsen (HEAD_REF, PR_TITLE, PR_BODY), slik arbeidsflyten Kilder gjør på pull requests.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const terms = String(process.env.SOURCE_TERMS || '').split(/\r?\n|,/).map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 3);
if (!terms.length) {
  console.log('Kildesjekken hoppes over: SOURCE_TERMS er ikke satt.');
  process.exit(0);
}

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const SKIP = /(^|\/)package-lock\.json$|\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|gz|zip|pdf)$/i;
const hits = [];
const scan = (where, text) => {
  text.split('\n').forEach((line, i) => {
    const l = line.toLowerCase();
    if (terms.some((t) => l.includes(t))) hits.push(`${where}:${i + 1}`);
  });
};

for (const f of git('ls-files', '-z').split('\0').filter(Boolean)) {
  if (SKIP.test(f)) continue;
  let text;
  try { text = readFileSync(f, 'utf8'); } catch { continue; }
  if (text.includes('\0')) continue;
  scan(f, text);
}

const { BASE_SHA, HEAD_SHA, HEAD_REF, PR_TITLE, PR_BODY } = process.env;
if (BASE_SHA && HEAD_SHA) {
  for (const sha of git('rev-list', `${BASE_SHA}..${HEAD_SHA}`).split('\n').filter(Boolean)) scan(`commit ${sha.slice(0, 12)}`, git('log', '-1', '--format=%B', sha));
}
if (HEAD_REF) scan('grennavnet', HEAD_REF);
if (PR_TITLE) scan('tittelen på pull requesten', PR_TITLE);
if (PR_BODY) scan('beskrivelsen av pull requesten', PR_BODY);

if (hits.length) {
  console.error(`Kildesjekken fant ${hits.length} linjer med navn eller adresser på kilder (docs/kilder.md):`);
  for (const h of hits.slice(0, 200)) console.error('  ' + h);
  process.exit(1);
}
console.log(`Kildesjekken er grønn (${terms.length} ord).`);
