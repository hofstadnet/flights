import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedOrigin } from '../../src/origin.js';

const url = new URL('https://flylogg.example.invalid/api/turer');
const env = { APP_ORIGINS: 'https://app.example.invalid' };

test('eget opphav og manglende Origin godtas', () => {
  assert.equal(allowedOrigin(null, url, env), true);
  assert.equal(allowedOrigin('https://flylogg.example.invalid', url, env), true);
});

test('den samlede siden godtas bare når den står i APP_ORIGINS', () => {
  assert.equal(allowedOrigin('https://app.example.invalid', url, env), true);
  assert.equal(allowedOrigin('https://app.example.invalid', url, {}), false);
});

test('andre opphav avvises', () => {
  assert.equal(allowedOrigin('https://annen.example.invalid', url, env), false);
  assert.equal(allowedOrigin('https://app.example.invalid.annen.invalid', url, env), false);
  assert.equal(allowedOrigin('null', url, env), false);
});
