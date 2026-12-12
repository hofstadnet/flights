import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/coach.js';

const { Coach } = globalThis;

// Oppdiktede turer med samme stats-felt som analysis.js lagrer
const flight = (i, s = {}, extra = {}) => ({
  id: 'f' + i, date: `2026-0${4 + (i % 5)}-${String(10 + (i % 15)).padStart(2, '0')}`, duration: 3600, category: 'PG', wingId: 'w1',
  stats: { v: 10, thermals: 4, thermalSec: 800, thermalGain: 1200, earlyExits: 0, maxClimb60: 2.5, maxAboveTakeoff: 600, circlingShare: 0.3,
    left: { n: 2, avg: 1.5 }, right: { n: 2, avg: 1.5 }, glide: { air: 8.5 }, score: { km: 12 }, ...s },
  ...extra,
});
const titles = (r) => r.findings.map((x) => x.title);

test('å gå ut av termikken tidlig gir et råd med eksempler', () => {
  const list = Array.from({ length: 10 }, (_, i) => flight(i, { earlyExits: 2 }));
  const r = Coach.report(list, { now: Date.parse('2026-10-01') });
  const f = r.findings.find((x) => x.title.startsWith('Du går ut av termikken'));
  assert.ok(f);
  assert.equal(f.tone, 'warn');
  assert.match(f.text, /20 av 40 ganger/);
  assert.equal(f.refs.length, 3);
});

test('ensidig svingretning og svakere side oppdages', () => {
  const one = Array.from({ length: 10 }, (_, i) => flight(i, { left: { n: 4, avg: 1.4 }, right: { n: 0, avg: null } }));
  assert.ok(titles(Coach.report(one, { now: Date.parse('2026-10-01') })).includes('Du svinger nesten bare mot venstre'));
  const weak = Array.from({ length: 10 }, (_, i) => flight(i, { left: { n: 2, avg: 1.0 }, right: { n: 2, avg: 1.6 } }));
  assert.ok(titles(Coach.report(weak, { now: Date.parse('2026-10-01') })).includes('Du stiger dårligere når du svinger mot venstre'));
});

test('svak sentrering, lav høyde og dårlig glid gir råd, og vingens glidetall brukes', () => {
  const list = Array.from({ length: 8 }, (_, i) => flight(i, { thermalGain: 500, thermalSec: 1000, maxClimb60: 2.0, maxAboveTakeoff: 150, glide: { air: 6.5 } }, { wingId: null }));
  const r = Coach.report(list, { ld: () => 9, now: Date.parse('2026-10-01') });
  const t = titles(r);
  assert.ok(t.includes('Du finner gode kjerner, men holder dem ikke'));
  assert.ok(t.includes('Du kommer sjelden høyt over start'));
  assert.ok(t.includes('Du glir dårligere enn vingen kan'));
  assert.equal(r.findings[r.findings.length - 1].tone === 'good' || r.findings.every((x) => x.tone !== 'good'), true);
});

test('for få turer gir ingen termikkråd, og perioden sammenlignes med forrige', () => {
  const r = Coach.report([flight(1, { earlyExits: 4 })], { from: '2026-01-01', to: '2026-12-31', now: Date.parse('2026-10-01') });
  assert.equal(r.findings.filter((x) => /termikk/i.test(x.title)).length, 0);
  assert.equal(r.prev.from, '2025-01-01');
  assert.equal(r.prev.to, '2025-12-31');
  assert.equal(r.s.climb, 1.5);
});

test('speedflying regnes ikke med i termikkene', () => {
  const list = Array.from({ length: 10 }, (_, i) => flight(i, { earlyExits: 3 }, { category: 'SPG' }));
  const r = Coach.report(list, { now: Date.parse('2026-10-01') });
  assert.equal(r.s.thermals, 0);
});

test('tall i mellomsjiktet gir milde råd, og det som går bra vises', () => {
  const list = Array.from({ length: 12 }, (_, i) => flight(i, { thermals: 6, earlyExits: 1, thermalGain: 1100, thermalSec: 1000, maxClimb60: 1.9,
    left: { n: 3, avg: 1.1 }, right: { n: 3, avg: 1.1 }, maxAboveTakeoff: 700 }));
  const r = Coach.report(list, { now: Date.parse('2026-10-01') });
  const t = titles(r);
  assert.ok(t.includes('Du går av og til ut av termikken mens det fortsatt stiger'));
  assert.ok(t.includes('Sentreringen kan bli bedre'));
  assert.ok(t.includes('Du sirkler like godt begge veier'));
  assert.ok(t.includes('12 turer over 10 km'));
  assert.equal(r.findings[0].tone === 'good', false);
});

test('glidet sammenlignes med dine beste glid på samme vinge, og klasseanslag merkes', () => {
  const list = Array.from({ length: 10 }, (_, i) => flight(i, { glide: { air: i < 6 ? 5 : 9 } }));
  const r = Coach.report(list, { wingName: () => 'Testvinge', now: Date.parse('2026-10-01') });
  const f = r.findings.find((x) => x.title === 'Glidet varierer mye fra tur til tur');
  assert.ok(f);
  assert.match(f.text, /Testvinge/);
  const few = Array.from({ length: 6 }, (_, i) => flight(i, { glide: { air: 6 } }));
  const r2 = Coach.report(few, { ld: () => 8.5, ldEst: () => true, now: Date.parse('2026-10-01') });
  assert.match(r2.findings.find((x) => x.title === 'Du glir dårligere enn vingen kan').text, /anslag/);
});
