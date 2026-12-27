import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appRedirect, KILL_SW } from '../../src/redirect.js';

const env = { APP_REDIRECT: 'flylogg', APP_ORIGINS: 'https://app.example.invalid' };
const req = (path, init = {}) => new Request(`https://flylogg.example.invalid${path}`, init);

test('siden sendes videre til den samlede siden med samme spørring', () => {
  assert.equal(appRedirect(req('/'), env).headers.get('Location'), 'https://app.example.invalid/flylogg/');
  assert.equal(appRedirect(req('/?fl=123'), env).headers.get('Location'), 'https://app.example.invalid/flylogg/?fl=123');
  assert.equal(appRedirect(req('/index.html'), env).status, 302);
});

test('API, filer, bokmerket og innlogging blir på egen adresse', () => {
  for (const p of ['/api/v1/flights', '/api/mcp', '/api/login', '/api/app/connect', '/js/bokmerke.js', '/js/app.js', '/styles.css', '/manifest.webmanifest', '/del']) {
    assert.equal(appRedirect(req(p), env), null, p);
  }
  assert.equal(appRedirect(req('/del', { method: 'POST' }), env), null);
});

test('?egen, den samlede siden, lokalt og uten bryter: som før', () => {
  assert.equal(appRedirect(req('/?egen'), env), null);
  assert.equal(appRedirect(req('/', { headers: { 'X-HN-App': '1' } }), env), null);
  assert.equal(appRedirect(new Request('http://localhost:4341/'), env), null);
  assert.equal(appRedirect(req('/'), { APP_ORIGINS: 'https://app.example.invalid' }), null);
});

test('den gamle service workeren rydder og avregistrerer seg', async () => {
  const r = appRedirect(req('/sw.js'), env);
  assert.match(r.headers.get('Content-Type'), /javascript/);
  assert.equal(await r.text(), KILL_SW);
  assert.match(KILL_SW, /unregister/);
  assert.equal(appRedirect(req('/sw.js', { headers: { 'X-HN-App': '1' } }), env), null);
});
