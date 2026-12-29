// Flylogg-appen er en modul (js/app.js) som importerer delene i js/app/ med relative adresser. Delene importerer hverandre
// (også i ring), så de kan ikke få hver sin sum. De legges i stedet sammen under én sum av alle filene, i
// /v/<sum>/js/app.js og /v/<sum>/js/app/. Brukes av scripts/dist.mjs og scripts/check-csp.mjs.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const APP_ENTRY = '/js/app.js';
export const APP_DIR = '/js/app';

/** Filene i appen (stier fra roten av dir), med inngangen først. */
export function appFiles(dir) {
  return [APP_ENTRY, ...readdirSync(join(dir, APP_DIR)).filter((n) => n.endsWith('.js')).sort().map((n) => `${APP_DIR}/${n}`)];
}

/** Summen av alle filene i appen, med navnene, så en flyttet eller ny fil også gir ny sum. */
export function appSum(dir) {
  const h = createHash('sha256');
  for (const p of appFiles(dir)) h.update(p + '\0').update(readFileSync(join(dir, p))).update('\0');
  return h.digest('hex').slice(0, 12);
}
