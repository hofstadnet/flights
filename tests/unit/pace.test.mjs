import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pacer } from '../../public/js/app/pace.js';

const busy = (retryAfter = 0) => Object.assign(new Error('Databasen er opptatt'), { status: 503, retryAfter });

test('sporene fra bokmerket: ett om gangen med lengre pauser når databasen er overbelastet, og opp igjen etter 20 på rad', async () => {
  const waits = [];
  const p = pacer({ wait: async (ms) => { waits.push(ms); } });
  assert.equal(p.limit, 4);
  let n = 0;
  assert.equal(await p.run(async () => { if (n++ < 3) throw busy(); return 'ok'; }), 'ok');
  assert.deepEqual(waits, [5000, 10000, 20000]);
  assert.equal(p.limit, 1);
  for (let i = 0; i < 20; i++) await p.run(async () => 1);
  assert.equal(p.limit, 2);
  for (let i = 0; i < 40; i++) await p.run(async () => 1);
  assert.equal(p.limit, 4);
  for (let i = 0; i < 40; i++) await p.run(async () => 1);
  assert.equal(p.limit, 4);
});

test('pausen er minst det serveren ber om, høyst ett minutt, og 4xx og for mange forsøk gir feilen videre', async () => {
  const waits = [];
  const p = pacer({ wait: async (ms) => { waits.push(ms); } });
  await assert.rejects(p.run(async () => { throw busy(30); }), /opptatt/);
  assert.deepEqual(waits, [30000, 30000, 30000, 40000, 60000]);
  waits.length = 0;
  await assert.rejects(p.run(async () => { throw Object.assign(new Error('utløpt'), { status: 401 }); }), /utløpt/);
  assert.deepEqual(waits, []);
  // Ingen svar (nettverk): også pause
  let n = 0;
  assert.equal(await p.run(async () => { if (!n++) throw new TypeError('Failed to fetch'); return 2; }), 2);
  assert.deepEqual(waits, [5000]);
});
