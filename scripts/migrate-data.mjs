// Flytter dataene fra den lokale prototypen til flights.hofstad.net (D1 og R2 i Cloudflare).
//
//   node scripts/migrate-data.mjs <mappe med .state> [--owner kristoffer] [--dry-run] [--local-test]
//
// --local-test kopierer til en lokal D1 og R2 i samme mappe i stedet for Cloudflare, for å teste skriptet.
//
// Krever at «npx wrangler login» er gjort, og at database_id i wrangler.jsonc er fylt ut (etter første apply i
// infra/). Bruk en kopi av .state, ikke mappa til en server som kjører. Skriptet kan kjøres flere ganger: rader
// erstattes, og spor som finnes fra før, hoppes over.
//
// Det starter wrangler dev med scripts/migrate/worker.js på port 4342, der kildene er lokale og målene er de ekte
// ressursene (remote bindings), og kaller den til alt er kopiert. Til slutt sammenlignes antall rader.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const stateDir = args.find((a) => !a.startsWith('--'));
const owner = (args[args.indexOf('--owner') + 1] && args.includes('--owner')) ? args[args.indexOf('--owner') + 1] : 'kristoffer';
const dryRun = args.includes('--dry-run');
const localTest = args.includes('--local-test');
const PORT = 4342;

if (!stateDir || !existsSync(join(stateDir, 'v3', 'd1'))) {
  console.error('Oppgi mappa med kopien av .state (den som har v3/d1 og v3/r2).');
  process.exit(1);
}

const cfgText = readFileSync(join(root, 'wrangler.jsonc'), 'utf8');
const dbId = localTest ? '11111111-1111-1111-1111-111111111111' : (cfgText.match(/"database_id":\s*"([0-9a-f-]{36})"/) || [])[1];
if (!dbId || /^0{8}-/.test(dbId)) {
  console.error('database_id i wrangler.jsonc er ikke fylt ut. Kjør infra først (se infra/README.md).');
  process.exit(1);
}

// Den lokale prototypen brukte disse navnene og id-ene. Miniflare finner dataene ut fra dem.
const cfg = {
  name: 'flights-migrate',
  main: resolve(root, 'scripts/migrate/worker.js'),
  compatibility_date: '2026-11-21',
  vars: { OWNER_ID: owner },
  d1_databases: [
    { binding: 'SRC', database_name: 'flylogg-proto', database_id: '00000000-0000-0000-0000-000000000000' },
    { binding: 'DST', database_name: 'flights', database_id: dbId, remote: !localTest },
  ],
  r2_buckets: [
    { binding: 'SRC_R2', bucket_name: 'flylogg-proto-tracks' },
    { binding: 'DST_R2', bucket_name: 'flights-tracks', remote: !localTest },
  ],
  send_metrics: false,
};
const dir = join(root, '.wrangler', 'migrate');
mkdirSync(dir, { recursive: true });
const cfgPath = join(dir, 'wrangler.json');
writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));

if (dryRun) {
  console.log('Oppsett for flyttingen (ingenting er kopiert):\n' + JSON.stringify(cfg, null, 2));
  process.exit(0);
}

// wrangler startes direkte med node (uten skall), så argumentene ikke tolkes av et skall.
const wr = spawn(process.execPath,
  [join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'dev', '-c', cfgPath, '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', resolve(stateDir)],
  { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
// På Windows stopper ikke kill() barna til wrangler (workerd), så hele treet stoppes med taskkill.
const stop = () => {
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(wr.pid), '/t', '/f'], { stdio: 'ignore' });
    else wr.kill();
  } catch { /* ferdig */ }
};
process.on('exit', stop);

const base = `http://127.0.0.1:${PORT}`;
async function get(path) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(base + path);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.status);
      return j;
    } catch (e) {
      if (i >= 5) throw e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
}

for (let i = 0; i < 60; i++) {
  try { await fetch(base + '/tables'); break; } catch { await new Promise((r) => setTimeout(r, 1000)); }
}

console.log(`Lager tabellene: ${(await get('/schema')).statements} setninger`);
const { tables } = await get('/tables');
for (const t of tables) {
  let offset = 0, total = 0;
  for (;;) {
    const r = await get(`/table?name=${t}&offset=${offset}`);
    total += r.n; offset += r.n;
    process.stdout.write(`\r${t}: ${total} rader`);
    if (r.done) break;
  }
  process.stdout.write('\n');
}
for (const prefix of ['t/', `x/${owner}/`]) {
  let cursor = '', copied = 0, skipped = 0;
  for (;;) {
    const r = await get(`/tracks?prefix=${encodeURIComponent(prefix)}&cursor=${encodeURIComponent(cursor)}`);
    copied += r.copied; skipped += r.skipped;
    process.stdout.write(`\rSpor ${prefix}: ${copied} kopiert, ${skipped} fantes eller hoppet over`);
    if (!r.cursor) break;
    cursor = r.cursor;
  }
  process.stdout.write('\n');
}

let ok = true;
for (const t of tables) {
  const c = await get(`/count?name=${t}`);
  const same = c.dst >= c.src;
  ok &&= same;
  console.log(`${same ? '✓' : '✗'} ${t}: lokalt ${c.src}, i Cloudflare ${c.dst}`);
}
stop();
process.exit(ok ? 0 : 1);
