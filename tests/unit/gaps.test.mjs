import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/gaps.js';

const { Gaps } = globalThis;
// Oppdiktede steder og vinger
const SITES = { s1: { id: 's1', name: 'Testfjellet', lat: 61.2, lon: 10.4 }, s2: { id: 's2', name: 'Øvingsbakken', lat: 60, lon: 9 } };
const WINGS = { w1: 'Testvinge 3', w2: 'Speedvinge 2' };
const osloDate = (t) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(t);
const ctx = (others = []) => ({
  osloDate, today: '2026-12-28', others,
  knownSite: (id) => SITES[id] || null,
  siteAt: (p) => Object.values(SITES).find((s) => Math.abs(s.lat - p.lat) < 0.01 && Math.abs(s.lon - p.lon) < 0.01) || null,
  siteByName: (n) => Object.values(SITES).find((s) => s.name.toLowerCase() === n.toLowerCase()) || null,
  wingByText: (t) => (/testvinge/i.test(t) ? { id: 'w1', name: WINGS.w1 } : null),
  wingName: (id) => WINGS[id] || null,
});
const full = (x = {}) => ({ id: 'a', date: '2025-06-01', start: Date.parse('2025-06-01T10:00:00Z'), duration: 3600, starts: 1, category: 'PG',
  wingId: 'w1', siteId: 's1', track: { format: 'igc' }, ...x });
const keys = (l) => l.map((g) => g.key);

test('en komplett tur har ingen hull', () => {
  assert.deepEqual(Gaps.find(full(), ctx()), []);
});

test('tur uten vinge og sted får ett hull for hver, uten forslag når ingenting passer', () => {
  const g = Gaps.find(full({ wingId: '', siteId: '', launchName: 'Ukjent startsted' }), ctx());
  assert.deepEqual(keys(g), ['vinge', 'startsted']);
  assert.ok(g.every((x) => !x.fix));
});

test('uten spor er ikke et hull, og en tur ført for hånd trenger ikke klokkeslett', () => {
  assert.deepEqual(Gaps.find(full({ track: null, start: null, starts: 6 }), ctx()), []);
  // Spor uten tid: da mangler klokkeslettet
  assert.deepEqual(keys(Gaps.find(full({ start: null }), ctx())), ['klokkeslett']);
});

test('vinge foreslås fra navnet i fila, ellers fra nærmeste tur med samme gren innen to måneder', () => {
  const a = Gaps.find(full({ wingId: '', gliderInFile: 'TESTVINGE 3 ML' }), ctx())[0];
  assert.deepEqual(a.fix.patch, { wingId: 'w1' });
  const others = [full({ id: 'b', date: '2025-05-20', wingId: 'w1' }), full({ id: 'c', date: '2025-06-03', wingId: 'w2', category: 'SPG' })];
  const b = Gaps.find(full({ wingId: '' }), ctx(others))[0];
  assert.deepEqual(b.fix.patch, { wingId: 'w1' }); // SPG-turen nærmere i tid hoppes over
  assert.match(b.fix.label, /20\.5\.2025/);
  const far = [full({ id: 'b', date: '2024-01-01', wingId: 'w1' })];
  assert.equal(Gaps.find(full({ wingId: '' }), ctx(far))[0].fix, undefined);
});

test('startsted foreslås fra starten i sporet, så navnet, så stedet samme dag', () => {
  const a = Gaps.find(full({ siteId: '', stats: { to: [60.001, 9.001, 500, 180] } }), ctx())[0];
  assert.deepEqual(a.fix.patch, { siteId: 's2', launchName: 'Øvingsbakken' });
  const b = Gaps.find(full({ siteId: '', track: { format: 'igc' }, launchName: 'testfjellet' }), ctx())[0];
  assert.equal(b.fix.patch.siteId, 's1');
  const c = Gaps.find(full({ siteId: '' }), ctx([full({ id: 'x', siteId: 's2' })]))[0];
  assert.equal(c.fix.patch.siteId, 's2');
  // To ulike steder samme dag: ingen gjetning
  const d = Gaps.find(full({ siteId: '' }), ctx([full({ id: 'x', siteId: 's2' }), full({ id: 'y', siteId: 's1' })]))[0];
  assert.equal(d.fix, undefined);
});

test('dato mot starttid i norsk tid: 00:30 om sommeren er samme dag, ikke dagen før', () => {
  const t = Date.parse('2025-06-01T22:30:00Z'); // 00:30 2. juni i Norge
  const g = Gaps.find(full({ date: '2025-06-01', start: t }), ctx());
  assert.deepEqual(keys(g), ['dato']);
  assert.deepEqual(g[0].fix.patch, { date: '2025-06-02' });
  assert.deepEqual(Gaps.find(full({ date: '2025-06-02', start: t }), ctx()), []);
});

test('urimelig flytid, dato fram i tid og tall serveren ikke lagret er tall som ikke stemmer', () => {
  const g = Gaps.find(full({ date: '2027-01-05', start: Date.parse('2027-01-05T10:00:00Z'), duration: 14 * 3600, capped: ['stats.maxAlt'] }), ctx());
  assert.deepEqual(keys(g), ['framtid', 'flytid', 'grenser']);
  assert.ok(g.every((x) => x.group === 'tall'));
  assert.deepEqual(keys(Gaps.find(full({ duration: 0 }), ctx())), ['flytid']);
});

test('greit skjuler bare det hullet, og kan angres', () => {
  const f = full({ siteId: '', wingId: '' });
  f.gapsOk = Gaps.markOk(f, ['startsted', 'ukjent']);
  assert.deepEqual(f.gapsOk, ['startsted']);
  assert.deepEqual(keys(Gaps.open(f, ctx())), ['vinge']);
  assert.deepEqual(Gaps.markOk(f, ['startsted'], true), []);
});

test('tellingen er turer per gruppe', () => {
  const list = [full({ siteId: '' }), full({ id: 'b', siteId: '', wingId: '' }), full({ id: 'c', track: null }), full({ id: 'd', siteId: '', gapsOk: ['startsted'] })];
  const c = Gaps.count(list, ctx());
  assert.equal(c.total, 2);
  assert.equal(c.startsted, 2);
  assert.equal(c.vinge, 1);
});
