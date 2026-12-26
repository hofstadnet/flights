// Komprimerte klubbspor i R2 (src/r2text.js): lagring, lesing av gamle og nye spor, og den faste jobben som gjør om de gamle.
// R2 er et Map med sider på to objekter, og app_kv er node:sqlite i minnet. Sporene er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { putText, getText, compressOld } from '../../src/r2text.js';

function fakeR2() {
  const m = new Map();
  const obj = (k, o) => ({ key: k, size: o.value.length, customMetadata: o.customMetadata,
    text: async () => (typeof o.value === 'string' ? o.value : new TextDecoder().decode(o.value)), arrayBuffer: async () => (typeof o.value === 'string' ? new TextEncoder().encode(o.value) : o.value).slice().buffer });
  return {
    m,
    async put(k, value, opts = {}) { m.set(k, { value: typeof value === 'string' ? value : new Uint8Array(value), customMetadata: opts.customMetadata || {} }); },
    async get(k) { const o = m.get(k); return o ? obj(k, o) : null; },
    async list({ prefix = '', cursor, limit = 1000 }) {
      const keys = [...m.keys()].filter((k) => k.startsWith(prefix)).sort(), from = cursor ? +cursor : 0, page = keys.slice(from, from + Math.min(limit, 2));
      return { objects: page.map((k) => obj(k, m.get(k))), truncated: from + page.length < keys.length, cursor: String(from + page.length) };
    },
  };
}
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  const stmt = (sql, a = []) => ({ bind: (...b) => stmt(sql, b), first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql) };
}
const kml = (n) => `<kml><coordinates>${Array.from({ length: 200 }, (_, i) => `10.${i},61.${n},${600 + i}`).join(' ')}</coordinates></kml>`;

test('spor lagres komprimert og leses tilbake likt, og gamle spor uten merke leses som før', async () => {
  const r2 = fakeR2();
  await putText(r2, 'x/eier/1', kml(1));
  const o = r2.m.get('x/eier/1');
  assert.equal(o.customMetadata.enc, 'gzip');
  assert.ok(o.value.length < kml(1).length / 3, 'mye mindre');
  assert.equal(await getText(r2, 'x/eier/1'), kml(1));
  await r2.put('x/eier/2', kml(2));
  assert.equal(await getText(r2, 'x/eier/2'), kml(2));
  assert.equal(await getText(r2, 'x/eier/3'), null);
});

test('den faste jobben gjør om gamle spor litt om gangen, og stopper når alle er gjort', async () => {
  const r2 = fakeR2(), env = { TRACKS: r2, DB: fakeD1() };
  for (let i = 1; i <= 5; i++) await r2.put(`x/eier/${i}`, kml(i));
  await putText(r2, 'x/eier/6', kml(6));
  await r2.put('t/egen', 'IGC rørt ikke');
  const a = await compressOld(env, 3);
  assert.equal(a.converted, 3);
  const b = await compressOld(env, 3);
  assert.equal(b.converted, 2);
  assert.ok(b.done);
  for (let i = 1; i <= 6; i++) { assert.equal(r2.m.get(`x/eier/${i}`).customMetadata.enc, 'gzip', i); assert.equal(await getText(r2, `x/eier/${i}`), kml(i)); }
  assert.equal(r2.m.get('t/egen').value, 'IGC rørt ikke', 'egne spor røres ikke');
  assert.deepEqual(await compressOld(env, 3), { done: true });
});

test('den faste jobben stopper når tiden er brukt, og tar resten neste gang', async () => {
  const r2 = fakeR2(), env = { TRACKS: r2, DB: fakeD1() };
  for (let i = 1; i <= 5; i++) await r2.put(`x/eier/${i}`, kml(i));
  let t = 0;
  const slow = { budget: 100, clock: () => (t += 40) }; // hvert spor tar 40 ms
  const a = await compressOld(env, 200, slow);
  assert.ok(a.converted > 0 && a.converted < 5 && !a.done, JSON.stringify(a));
  for (let i = 0; i < 10 && !(await compressOld(env, 200, slow)).done; i++);
  for (let i = 1; i <= 5; i++) { assert.equal(r2.m.get(`x/eier/${i}`).customMetadata.enc, 'gzip', i); assert.equal(await getText(r2, `x/eier/${i}`), kml(i)); }
});
