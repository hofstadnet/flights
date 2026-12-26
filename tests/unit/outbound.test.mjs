// Tidsgrensen på kall til andre tjenester (src/outbound.js), mot en lokal server som svarer, tier eller stopper midt i.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fetchOut } from '../../src/outbound.js';

let server, base;
before(async () => {
  server = createServer((req, res) => {
    if (req.url === '/ok') { res.writeHead(201, { 'X-Test': 'ja' }); res.end('{"a":1}'); }
    if (req.url === '/tom') { res.writeHead(204); res.end(); }
    if (req.url === '/halv') { res.writeHead(200); res.write('halv'); }
    if (req.url === '/treg') { res.writeHead(200); res.write('en '); setTimeout(() => res.end('to'), 300); }
  });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

test('kall ut: svaret kommer fram med status og hoder', async () => {
  const r = await fetchOut(base + '/ok');
  assert.deepEqual([r.status, r.headers.get('X-Test'), await r.json()], [201, 'ja', { a: 1 }]);
  assert.equal((await fetchOut(base + '/tom')).status, 204);
});

test('kall ut: en tjeneste som tier eller stopper midt i svaret, gir 504', async () => {
  for (const path of ['/tier', '/halv']) await assert.rejects(fetchOut(base + path, {}, { ms: 100 }), (e) => e.status === 504);
});

test('kall ut: med stream gjelder grensen bare til svaret begynner', async () => {
  assert.equal(await (await fetchOut(base + '/treg', {}, { ms: 150, stream: true })).text(), 'en to');
  await assert.rejects(fetchOut(base + '/tier', {}, { ms: 100, stream: true }), (e) => e.status === 504);
});

test('kall ut: andre feil går videre som de er', async () => {
  await assert.rejects(fetchOut('http://127.0.0.1:1/'), (e) => e.status === undefined);
});
