// Administrasjonen brukes bare på Flyloggs egen adresse (src/appguard.js, beslutning 0037): forespørsler med X-HN-App
// fra den samlede siden får ikke endre det som gjelder alle, men pilotens egne endringer virker som før.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_WRITES, APP_ADMIN_ERROR, adminViaApp, appWrite, isAdminWrite, ownerHere } from '../../src/appguard.js';

const req = (method, app = true) => new Request('https://flights.example.invalid/api/x', { method, headers: app ? { 'X-HN-App': '1' } : {} });

// Rutene der eieren endrer noe som gjelder alle. En ny slik rute skal stå her og i ADMIN_WRITES.
const ADMIN = [
  ['POST', '/clubs'], ['PUT', '/club'], ['PUT', '/club/logo'], ['DELETE', '/club/logo'], ['PUT', '/club/logo/dark'], ['DELETE', '/club/logo/dark'],
  ['PUT', '/admin/users/u123'], ['DELETE', '/admin/users/u123'], ['DELETE', '/admin/users/u123/request'], ['POST', '/admin/status'],
  ['POST', '/flsites'], ['POST', '/flsites/details'], ['POST', '/flsites/suggestions'],
  ['POST', '/places'], ['POST', '/places/delete'],
  ['PUT', '/ext/sites/123'], ['PUT', '/ext/wings-fix'], ['PUT', '/ext/pilots/fl-12/link'],
  ['POST', '/competitions/refresh'], ['POST', '/competitions/manual'], ['PUT', '/competitions/manual/manual:abc'], ['DELETE', '/competitions/manual/manual:abc'],
];
// Pilotens egne data, som skal virke under den samlede siden
const OWN = [
  ['PUT', '/flights/t1'], ['DELETE', '/flights/t1'], ['PUT', '/tracks/t1'], ['PUT', '/kv/prefs'], ['PUT', '/kv/gear'], ['PUT', '/profile'],
  ['PUT', '/profile/avatar'], ['DELETE', '/profile/avatar'], ['POST', '/club/request'], ['DELETE', '/club/request'], ['POST', '/club/leave'],
  ['PUT', '/ext/sync'], ['POST', '/ext/sync/page'], ['POST', '/ext/import'], ['PUT', '/ext/pilots/fl-12'], ['DELETE', '/ext/pilots/fl-12'],
  ['POST', '/ext/pilots/fl-12/merge'], ['POST', '/ext/times'], ['PUT', '/ext/tracks/12'], ['PUT', '/ext/track-stats'], ['POST', '/ext/sites/estimate'],
  ['POST', '/app/disconnect'], ['DELETE', '/tokens/abc'],
];

test('administrasjonen står i lista, og pilotens egne endringer gjør det ikke', () => {
  for (const [m, p] of ADMIN) assert.ok(isAdminWrite(m, p), `${m} ${p}`);
  for (const [m, p] of OWN) assert.ok(!isAdminWrite(m, p), `${m} ${p}`);
  for (const [, p] of ADMIN) assert.ok(!isAdminWrite('GET', p), `GET ${p} leser bare`);
  assert.ok(ADMIN_WRITES.length > 5);
});

test('bare endringer fra den samlede siden stoppes, og bare for eieren', () => {
  assert.equal(appWrite(req('POST')), true);
  assert.equal(appWrite(req('GET')), false);
  assert.equal(appWrite(req('HEAD')), false);
  assert.equal(appWrite(req('POST', false)), false);
  assert.equal(adminViaApp(req('PUT'), '/club', true), APP_ADMIN_ERROR);
  assert.equal(adminViaApp(req('PUT', false), '/club', true), null, 'egen adresse');
  assert.equal(adminViaApp(req('GET'), '/club', true), null, 'lesing');
  assert.equal(adminViaApp(req('PUT'), '/club', false), null, 'andre får den vanlige 403 i ruten');
  assert.equal(adminViaApp(req('PUT'), '/flights/t1', true), null, 'egne turer');
});

test('andre endringer fra den samlede siden gjøres som av en vanlig bruker', () => {
  assert.equal(ownerHere(req('POST'), true), false);
  assert.equal(ownerHere(req('GET'), true), true);
  assert.equal(ownerHere(req('POST', false), true), true);
  assert.equal(ownerHere(req('GET'), false), false);
});
