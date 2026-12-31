import test from 'node:test';
import assert from 'node:assert/strict';
import { konto, isKontoPath } from '../../src/konto.js';

const req = (path, headers = {}) => new Request('https://flights.example.invalid' + path, { headers });

test('bare Konto-stiene går til Konto', () => {
  for (const p of ['/konto', '/konto/', '/konto/konto.js', '/api/konto/me']) assert.equal(isKontoPath(p), true, p);
  for (const p of ['/', '/kontoer', '/api/v1/services', '/api/kontox']) assert.equal(isKontoPath(p), false, p);
});

test('uten binding: feil, aldri tilgang', async () => {
  const r = await konto(req('/api/konto/me'), {});
  assert.equal(r.status, 503);
});

test('filene sendes uten e-post, API-et krever innlogging', async () => {
  const calls = [];
  const env = { ACCOUNT: { handle: async (r, who) => { calls.push(who); return new Response('ok'); } }, ACCESS_TEAM_DOMAIN: 'team.example.invalid', ACCESS_AUD: 'aud' };
  assert.equal((await konto(req('/konto/'), env)).status, 200);
  assert.deepEqual(calls[0], { site: 'flylogg' });
  const r = await konto(req('/api/konto/me', { 'Cf-Access-Jwt-Assertion': 'a.b.c' }), env, async () => { throw new Error('nett'); });
  assert.equal(r.status, 401);
  assert.equal(calls.length, 1);
});

test('feil fra Konto gir 503', async () => {
  const env = { ACCOUNT: { handle: async () => { throw new Error('nede'); } }, DEV_USER: 'eier@example.invalid' };
  const r = await konto(new Request('http://localhost/api/konto/me'), env);
  assert.equal(r.status, 503);
});

test('uten Konto får toppfeltet tomme filer, ikke feil', async () => {
  const r = await konto(req('/konto/shell/chip.js'), {});
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Content-Type'), /javascript/);
  const c = await konto(req('/konto/shell/badges.css'), { ACCOUNT: { handle: async () => { throw new Error('nede'); } } });
  assert.equal(c.status, 200);
  assert.equal(await c.text(), '');
  assert.equal((await konto(req('/konto/'), {})).status, 503);
});

test('fellespakken v1 får også tomme filer når Konto svikter, og siden har reserve for den', async () => {
  const { EMPTY_MOUNT } = await import('../../src/konto.js');
  const down = { ACCOUNT: { handle: async () => new Response('nede', { status: 503 }) } };
  for (const p of ['/konto/shell/v1/shell.js', '/konto/shell/v1/tokens.css', '/konto/shell/v1/shell.css', '/konto/shell/v1/fonts/fonts.css']) {
    const r = await konto(req(p), down);
    assert.equal(r.status, 200, p);
    assert.equal(await r.text(), p.endsWith('.js') ? EMPTY_MOUNT : '', p);
  }
  assert.equal((await konto(req('/konto/shell/v1/../../x.js'), down)).status, 503);
  assert.equal(await (await konto(req('/konto/shell/chip.js'), down)).text(), 'export {};\n');
  // Siden laster pakken før sine egne stiler, men har fargene og sidemenyen som reserve (js/shell.js, styles.css)
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL('../../public/' + f, import.meta.url), 'utf8');
  const html = read('index.html'), css = read('styles.css'), js = read('js/shell.js');
  assert.match(html, /href="konto\/shell\/v1\/tokens\.css"[\s\S]*href="konto\/shell\/v1\/shell\.css"[\s\S]*href="styles\.css"/);
  assert.match(html, /<body class="hn">/);
  assert.match(html, /<body class="hn">\s*(<!--[^]*?-->\s*)?<header data-hn-top><\/header>/);
  assert.match(html, /<nav data-hn-nav><\/nav>\s*<aside class="side">/);
  assert.doesNotMatch(html, /design-fjord|data-design-set/);
  assert.match(css, /^:where\(:root\) \{/m);
  assert.doesNotMatch(css, /^:root \{/m, 'ingen farger med vekt over fellespakken');
  assert.doesNotMatch(css, /Barlow/);
  assert.match(js, /typeof mod\.mountShell !== 'function'/);
  assert.match(js, /classList\.contains\('hn-shell'\)/);
});

test('Konto-siden når Konto ikke svarer: en side som sier det (503), ikke en uventet feil', async () => {
  const env = { ACCOUNT: { handle: async () => { throw new Error('nede'); } } };
  const r = await konto(req('/konto/'), env);
  assert.equal(r.status, 503);
  assert.match(r.headers.get('Content-Type'), /text\/html/);
  const html = await r.text();
  assert.match(html, /Konto svarer ikke akkurat nå/);
  assert.doesNotMatch(html, /<script|style=/);
});
