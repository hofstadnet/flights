// Oppsettet for kildene (src/sources.js, docs/kilder.md): det nettleseren får, CSP-en for siden og den gamle adressen
// til bokmerket. Bare det oppdiktede oppsettet i tests/support/sources.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_CSP, fill, pageCsp, pick, publicSources } from '../../src/sources.js';
import { staticFile } from '../../src/files.js';
import { SOURCES, SOURCES_JSON } from '../support/sources.mjs';

const BM = 'window.HN_BOOKMARKLET = function () {};';
const env = (extra = {}) => ({ SOURCES: SOURCES_JSON, ASSETS: { fetch: async (r) => {
  const p = new URL(r.url).pathname;
  if (p === '/js/bokmerke.js') return new Response(BM, { headers: { 'Content-Type': 'text/javascript' } });
  if (p === '/index.html' || p === '/') return new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': BASE_CSP } });
  return new Response(null, { status: 404 });
} }, ...extra });
const get = (p, e = env()) => { const url = new URL('https://flylogg.example' + p); return staticFile(new Request(url), e, url); };

test('malene fylles inn, og stiene leses med punktum', () => {
  assert.equal(fill('https://x.example.invalid/{z}/{x}/{y}', { z: 3, x: 1, y: 2 }), 'https://x.example.invalid/3/1/2');
  assert.equal(fill('{a}{ukjent}', { a: 1 }), '1{ukjent}');
  assert.equal(pick(SOURCES, 'server.app.base'), 'https://app.example.invalid');
  assert.equal(pick(SOURCES, 'finnes.ikke'), undefined);
});

test('nettleseren får alt utenom server-delen', async () => {
  assert.equal('server' in publicSources(SOURCES), false);
  const r = await get('/sources.json');
  const j = await r.json();
  assert.equal(j.tiles.topo.label, 'Topokart');
  assert.equal(j.server, undefined);
  assert.equal(JSON.stringify(j).includes('konk-a'), false);
});

test('CSP-en for siden har bare opprinnelsene i oppsettet, og ingen uten oppsett', async () => {
  const csp = pageCsp(SOURCES);
  const dir = (n) => csp.split(';').map((x) => x.trim()).find((x) => x.startsWith(n + ' '));
  assert.match(dir('img-src'), /https:\/\/topo\.example\.invalid/);
  assert.match(dir('connect-src'), /https:\/\/navn\.example\.invalid/);
  assert.doesNotMatch(dir('connect-src'), /app\.example\.invalid|konk-a/);
  assert.equal(pageCsp({}), BASE_CSP);
  const r = await get('/');
  assert.equal(r.headers.get('Content-Security-Policy'), csp);
});

test('den gamle adressen til bokmerket gir den nye koden med kilden fra oppsettet', async () => {
  const e = env({ SOURCES: JSON.stringify({ ...SOURCES, server: { ...SOURCES.server, legacy: { bookmark: { path: '/js/gammelt.js', global: 'GAMMELT' } } } }) });
  const r = await get('/js/gammelt.js', e);
  assert.equal(r.status, 200);
  const t = await r.text();
  assert.ok(t.startsWith(BM));
  assert.match(t, /window\["GAMMELT"\] = function \(d, w\) \{ return window\.HN_BOOKMARKLET\(d, w, \{"host":"kilde\.example\.invalid","name":"Turkilden","page":"\/side"\}\); \};/);
  assert.equal((await get('/js/gammelt.js')).status, 404); // uten oppsett for den gamle adressen
});
