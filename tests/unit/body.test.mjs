// Lesing av kroppen i forespørsler med en hard grense (src/body.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBody, readBytes } from '../../src/body.js';

const post = (body, headers = {}) => new Request('http://x/', { method: 'POST', body, headers, duplex: 'half' });
const status = (n) => (e) => e.status === n;

test('JSON leses som objekt eller liste, også med norske tegn', async () => {
  assert.deepEqual(await readBody(post('{"navn":"Åse"}'), 100), { navn: 'Åse' });
  assert.deepEqual(await readBody(post('[1,2]'), 100), [1, 2]);
});

test('andre verdier og ugyldig JSON gir 400', async () => {
  for (const x of ['null', '1', '"a"', 'true', '{', '']) await assert.rejects(readBody(post(x), 100), status(400), x);
});

test('grensen er i byte, og Content-Length over grensen avvises med en gang', async () => {
  assert.equal((await readBytes(post('a'.repeat(100)), 100)).length, 100);
  await assert.rejects(readBytes(post('a'.repeat(101)), 100), status(413));
  await assert.rejects(readBytes(post('å'.repeat(51)), 100), status(413));
  await assert.rejects(readBytes(post('a', { 'Content-Length': '101' }), 100), status(413));
});

test('uten Content-Length stopper lesingen ved grensen', async () => {
  let sent = 0;
  const stream = new ReadableStream({ pull(c) { sent++; if (sent > 1000) c.close(); else c.enqueue(new Uint8Array(1000)); } });
  await assert.rejects(readBody(post(stream), 5000), status(413));
  assert.ok(sent < 20, `${sent} biter lest`);
});
