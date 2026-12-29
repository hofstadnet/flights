// Tømmer databasen til test-Workeren (wrangler dev i .state-e2e, se playwright.config.mjs).
// Hver testfil kaller den først, så filene ikke avhenger av hverandre, og et nytt forsøk i CI begynner med de samme
// dataene som det første. Tabellene beholdes. Både DB og EXT_DB (klubbdataene, src/extdb.js) tømmes.
// Spor i R2 blir liggende, men de hentes bare via turer i databasen.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// wrangler startes direkte med node, ikke via npx: det sparer omtrent et halvt sekund per kall, og hver fil gjør fire
const WRANGLER = fileURLToPath(new URL('../../node_modules/wrangler/bin/wrangler.js', import.meta.url));

export function d1(sql, db = 'DB') {
  const out = execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', db, '--local', '--persist-to', '.state-e2e', '--json', '--command', sql], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
  return JSON.parse(out.slice(out.indexOf('[')))[0].results;
}

export function resetData() {
  for (const db of ['DB', 'EXT_DB']) {
    const tables = d1("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'", db).map((r) => r.name);
    // Merket for skjemaet i app_kv blir stående, ellers lager Workeren skjemaet på nytt ved neste oppstart
    const del = (t) => `DELETE FROM "${t.replace(/"/g, '""')}"` + (t === 'app_kv' ? " WHERE key <> 'schema'" : '');
    if (tables.length) d1(tables.map(del).join('; '), db);
  }
}

/** Setter én verdi i app_kv (for data som bare jobbene skriver, som funnene fra sjekken av nytt utstyr). */
export function setKv(key, value) {
  const q = (x) => "'" + String(x).replace(/'/g, "''") + "'";
  d1(`INSERT INTO app_kv (key, value) VALUES (${q(key)}, ${q(JSON.stringify(value))}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
}
