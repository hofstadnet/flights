// Stopper bygget hvis beslutningsnotatene i docs/decisions/ ikke henger sammen:
//  - hvert notat heter NNNN-navn.md, og ingen numre er brukt to ganger (to pull requests som tok samme nummer)
//  - tabellen i README.md har én rad per notat, med lenke til en fil som finnes
// Kjøres i `npm run check`, også i køen før sammenslåing, så to grener med samme nummer stoppes der.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'decisions');
const errors = [];

const files = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md' && f !== 'template.md');
const byNumber = new Map();
for (const f of files) {
  const m = f.match(/^(\d{4})-[a-z0-9-]+\.md$/);
  if (!m) { errors.push(`docs/decisions/${f}: skal hete NNNN-navn-med-bindestrek.md`); continue; }
  byNumber.set(m[1], [...(byNumber.get(m[1]) || []), f]);
}
for (const [n, fs] of byNumber) {
  if (fs.length > 1) errors.push(`Nummer ${n} er brukt av flere notater: ${fs.join(', ')}. Gi det nyeste neste ledige nummer.`);
}

const readme = readFileSync(join(dir, 'README.md'), 'utf8');
const rows = [...readme.matchAll(/^\|\s*\[(\d{4})\]\(([^)]+)\)/gm)];
const seen = new Map();
for (const [, n, link] of rows) {
  seen.set(n, (seen.get(n) || 0) + 1);
  if (!files.includes(link)) errors.push(`docs/decisions/README.md: ${n} lenker til ${link}, som ikke finnes`);
  else if (!link.startsWith(`${n}-`)) errors.push(`docs/decisions/README.md: ${n} lenker til ${link}, som har et annet nummer`);
}
for (const [n, c] of seen) if (c > 1) errors.push(`docs/decisions/README.md: ${n} står ${c} ganger i tabellen`);
for (const f of files) {
  const n = f.slice(0, 4);
  if (/^\d{4}$/.test(n) && !rows.some(([, , link]) => link === f)) errors.push(`docs/decisions/README.md: ${f} mangler i tabellen`);
}

const numbers = [...byNumber.keys()].map(Number).sort((a, b) => a - b);
if (errors.length) {
  console.error(`Beslutningsnotatene:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`Beslutningsnotatene: ${files.length} notater, høyeste nummer ${String(numbers.at(-1) ?? 0).padStart(4, '0')}.`);
