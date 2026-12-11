// Loggene fra Workeren har aldri IP, nettleserinfo, spørrestrenger eller innhold fra forespørselen.
// Sjekker at ingen console-kall i src/ tar med forespørselen, adressen eller hodene.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');

test('console-kall i Workeren logger ikke forespørselen', () => {
  const bad = [];
  for (const f of readdirSync(src).filter((n) => n.endsWith('.js'))) {
    const lines = readFileSync(join(src, f), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/console\.(log|info|warn|error|debug)\s*\(/.test(line)) return;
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
