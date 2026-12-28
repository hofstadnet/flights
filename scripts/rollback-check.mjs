// Om en versjon av Workeren kan tas i bruk igjen ved en rollback (beslutning 0020, src/migrate.js). Brukes av
// rollback.yml og av «Tilbake ved feil» i ci.yml.
//   npx wrangler versions view <id> --json | node scripts/rollback-check.mjs     skriver hvorfor og gir 0 eller 1
//   node scripts/rollback-check.mjs --tag                                         taggen nye versjoner publiseres med
// En versjon med taggen schema-<n> virker mot skjemaet når n er minst SCHEMA_LEVEL. En eldre versjon uten tagg må være
// laget etter LEGACY_FLOOR, og bare så lenge nivået er LEGACY_LEVEL.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { LEGACY_FLOOR, LEGACY_LEVEL, SCHEMA_LEVEL } from '../src/migrate.js';

export const tagFor = (level = SCHEMA_LEVEL) => `schema-${level}`;

/** { ok, why } for en versjon slik `wrangler versions view --json` gir den. */
export function canRollBack(v, { level = SCHEMA_LEVEL, floor = LEGACY_FLOOR } = {}) {
  const tag = v?.annotations?.['workers/tag'] ?? v?.metadata?.annotations?.['workers/tag'];
  const m = typeof tag === 'string' ? /^schema-(\d+)$/.exec(tag) : null;
  if (m) {
    const n = Number(m[1]);
    return n >= level ? { ok: true, why: `nivå ${n} på skjemaet, minst ${level}` }
      : { ok: false, why: `versjonen kjenner nivå ${n} på skjemaet, men databasen har nivå ${level}: den bruker noe som er slettet` };
  }
  // Versjonene uten tagg er fra før taggen kom (28.12.2026), da nivået var LEGACY_LEVEL. Kommer et nytt steg som bryter,
  // kan ingen av dem tas i bruk igjen
  if (level > LEGACY_LEVEL) return { ok: false, why: `versjonen har ingen tagg og er fra før nivå ${level} på skjemaet` };
  const created = v?.metadata?.created_on;
  if (!created || !Number.isFinite(Date.parse(created))) return { ok: false, why: 'fant ikke når versjonen ble laget' };
  return Date.parse(created) >= Date.parse(floor) ? { ok: true, why: `uten tagg, laget ${created}, etter ${floor}` }
    : { ok: false, why: `versjonen er fra ${created}, før ${floor}: den bruker tabeller som er slettet` };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  if (process.argv.includes('--tag')) { process.stdout.write(tagFor() + '\n'); process.exit(0); }
  let v;
  try { const text = readFileSync(0, 'utf8'); v = JSON.parse(text.slice(text.indexOf('{'))); } catch { console.error('Fikk ikke lest versjonen (JSON fra wrangler versions view --json)'); process.exit(1); }
  const r = canRollBack(v);
  console.log(r.why);
  process.exit(r.ok ? 0 : 1);
}
