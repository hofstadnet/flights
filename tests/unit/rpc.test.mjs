// Kontraktene for kallene mellom Workerne (service binding med entrypoint): contracts/rpc/<Entrypoint>.json.
//  - FlightsAccess eies av Flylogg og skal ha nøyaktig metodene i kontrakten.
//  - Hver binding med entrypoint i wrangler.jsonc skal ha en kontrakt, og koden kaller bare metoder som står der.
//    WxApi og StatusIngest er kopier fra wx og statussiden, og holdes like av den daglige kontrollen i
//    hofstadnet/operations (contracts.json).
// Slik stopper en test her et kall til en metode som ikke finnes, i stedet for at det feiler i drift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const REPO = 'hofstadnet/flights';
const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const contracts = Object.fromEntries(readdirSync(new URL('contracts/rpc/', root)).filter((f) => f.endsWith('.json'))
  .map((f) => [f.slice(0, -5), JSON.parse(read('contracts/rpc/' + f))]));
const bindings = [...read('wrangler.jsonc').matchAll(/\{\s*"binding":\s*"(\w+)",\s*"service":\s*"([\w-]+)",\s*"entrypoint":\s*"(\w+)"\s*\}/g)]
  .map(([, binding, service, entrypoint]) => ({ binding, service, entrypoint }));
/** Metodene koden i src/ kaller på en binding: env.X.m, env.X?.m og this.env.X.m. */
function callsOf(binding) {
  const out = new Map();
  for (const f of readdirSync(new URL('src/', root)).filter((f) => f.endsWith('.js'))) {
    for (const [, m] of read('src/' + f).matchAll(new RegExp(`\\benv\\.${binding}\\??\\.(\\w+)`, 'g'))) out.set(m, 'src/' + f);
  }
  return out;
}

test('kontraktene har feltene som trengs', () => {
  for (const [name, c] of Object.entries(contracts)) {
    assert.equal(c.entrypoint, name, name);
    assert.match(c.owner, /^hofstadnet\/[\w-]+$/, name);
    assert.equal(c.contract, `rpc/${name}/1`, name);
    for (const [m, d] of Object.entries(c.methods)) assert.ok(Array.isArray(d.args) && typeof d.returns === 'string', `${name}.${m}`);
  }
});

test('FlightsAccess har nøyaktig metodene i kontrakten, og svarer bare ja eller nei', async () => {
  const mod = await import('../../src/worker.js');
  const own = Object.entries(contracts).filter(([, c]) => c.owner === REPO);
  assert.deepEqual(own.map(([n]) => n), ['FlightsAccess']);
  for (const [name, c] of own) {
    const methods = Object.getOwnPropertyNames(mod[name].prototype).filter((m) => m !== 'constructor').sort();
    assert.deepEqual(methods, Object.keys(c.methods).sort(), name);
  }
  const rpc = Object.assign(Object.create(mod.FlightsAccess.prototype), { env: { OWNER_EMAIL: 'eier@example.invalid' } });
  assert.equal(await rpc.hasWeatherAccess('EIER@example.invalid'), true);
  assert.equal(await rpc.hasWeatherAccess(''), false);
});

test('hver binding har en kontrakt, og koden kaller bare metoder i den', () => {
  assert.ok(bindings.length >= 2);
  for (const b of bindings) {
    const c = contracts[b.entrypoint];
    assert.ok(c, `${b.binding} → ${b.entrypoint} mangler contracts/rpc/${b.entrypoint}.json`);
    assert.equal(c.service, b.service, b.binding);
    const calls = callsOf(b.binding);
    assert.ok(calls.size > 0, `ingen kall på ${b.binding} funnet`);
    for (const [m, file] of calls) assert.ok(c.methods[m], `${file} kaller ${b.binding}.${m}, som ikke står i ${b.entrypoint}`);
  }
});
