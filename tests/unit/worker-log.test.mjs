// Loggene fra Workeren har aldri IP, nettleserinfo, spørrestrenger eller innhold fra forespørselen.
// Sjekker at ingen console-kall i src/ tar med forespørselen, adressen eller hodene.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');

test('feil logges med faste felt, og med delen av API-et i stedet for adressen', async () => {
  const { default: worker } = await import('../../src/worker.js');
  const seen = [], error = console.error; console.error = (...x) => seen.push(x);
  const DB = { prepare: () => { throw new Error('D1_ERROR: D1 DB is overloaded.'); }, batch: async () => { throw new Error('D1_ERROR: D1 DB is overloaded.'); } };
  try { await worker.fetch(new Request('http://localhost/api/ext/pilots/fl-123?hemmelig=1', { headers: { 'User-Agent': 'Testleser' } }), { DB, DEV: '1' }, { waitUntil() {} }); } finally { console.error = error; }
  const text = JSON.stringify(seen);
  assert.ok(seen.some(([x]) => x['http.route'] === '/api/ext/pilots' && x['http.response.status_code'] === 503 && x['event.name'] === 'db.overloaded'), text);
  assert.ok(!/fl-123|hemmelig|Testleser/.test(text), text);
});

test('console-kall i Workeren logger ikke forespørselen', () => {
  const bad = [];
  for (const f of readdirSync(src).filter((n) => n.endsWith('.js'))) {
    const lines = readFileSync(join(src, f), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/(console\.(log|info|warn|error|debug)|logError)\s*\(/.test(line) || f === 'log.js') return;
      if (/\b(req|request|url|headers|body|ip|CF-Connecting-IP|user-agent|searchParams|search)\b/i.test(line.replace(/\/\/.*$/, ''))) {
        bad.push(`${f}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(bad, []);
});

test('observability i wrangler.jsonc har ikke logg per kall eller sporing', () => {
  const cfg = readFileSync(join(src, '..', 'wrangler.jsonc'), 'utf8');
  assert.match(cfg, /"invocation_logs":\s*false/);
  assert.match(cfg, /"traces":\s*\{\s*"enabled":\s*false\s*\}/);
});
