// Oppdaterer tilgangslisten (secreten ALLOWED_USERS) i miljøet production og starter Build på main, som publiserer. Det enkleste er likevel å gi
// tilgang i appen (Innstillinger › Brukere, beslutning 0008). Lista her er for dem som skal stå fast utenom appen.
//
//   node scripts/users.mjs            lim inn lista og trykk Ctrl+D (Ctrl+Z og Enter i Windows)
//   node scripts/users.mjs < fil.txt  les lista fra en fil utenfor repoet
//
// Lista er adresser skilt med semikolon eller linjeskift, med navn etter «=» og eventuelt klubb etter «|»:
//   ola@example.com=Ola Nordmann|klubba; kari@example.com=Kari Nordmann
// Uten klubb styres medlemskapet i appen (Innstillinger › Brukere). Skriptet skriver aldri ut adressene, og lista går
// til gh på stdin, ikke som argument. Krever gh, innlogget med tilgang til å endre secrets i repoet.

import { spawnSync } from 'node:child_process';

const ENVS = ['production'];
const EMAIL = /^[^\s@=;|]+@[^\s@=;|]+\.[^\s@=;|]+$/;

const read = () => new Promise((res) => { let s = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', (d) => (s += d)).on('end', () => res(s)); });
if (process.stdin.isTTY) console.error('Lim inn lista, og avslutt med Ctrl+D (Ctrl+Z og Enter i Windows):');
const raw = await read();

const entries = raw.split(/[;\n]/).map((x) => x.trim()).filter(Boolean);
const bad = entries.filter((e) => !EMAIL.test(e.split('=')[0].trim().toLowerCase()));
if (!entries.length) { console.error('Lista er tom. Ingenting er endret.'); process.exit(1); }
if (bad.length) { console.error(`${bad.length} linje(r) har ikke en gyldig adresse først. Ingenting er endret.`); process.exit(1); }
const value = entries.join('; ');
const clubs = entries.filter((e) => e.includes('|')).length;

const gh = (args, input) => {
  const r = spawnSync('gh', args, { input, encoding: 'utf8', stdio: [input == null ? 'ignore' : 'pipe', 'ignore', 'pipe'], shell: false });
  if (r.status !== 0) { console.error(`gh ${args.slice(0, 2).join(' ')} feilet: ${(r.stderr || r.error?.message || '').trim()}`); process.exit(1); }
};

for (const env of ENVS) { gh(['secret', 'set', 'ALLOWED_USERS', '--env', env], value); console.log(`ALLOWED_USERS er oppdatert i ${env}.`); }
console.log(`${entries.length} adresser, ${clubs} med klubb i lista.`);

if (process.argv.includes('--no-run')) process.exit(0);
gh(['workflow', 'run', 'ci.yml', '--ref', 'main']);
console.log('Build er startet på main. Lista gjelder når testene har bestått og Workeren er publisert.');
