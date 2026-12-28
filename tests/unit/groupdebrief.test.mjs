import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/airspace.js';
import '../../public/js/groupdebrief.js';

const { GroupDebrief: G, Airspace } = globalThis;
// Oppdiktede spor rundt et oppdiktet sted. Hver pilot: glid inn til bobla, sirkler der og glir ut igjen.
const C = { lat: 61.5, lon: 9.5 }, T0 = Date.UTC(2025, 6, 1, 10, 0, 0);
const mLat = 111320, mLon = 111320 * Math.cos((C.lat * Math.PI) / 180);
/**
 * Et spor. enter/leave: sekunder etter T0. dir 1 høyre, -1 venstre, eller en liste [[sek, dir], …] for bytte underveis.
 * r: radius (m), climb (m/s), alt: høyde inn, off: [nord, øst] i meter fra senteret, dt: sekunder mellom punktene.
 */
function pilot(id, { enter = 0, leave = 600, dir = 1, r = 50, climb = 2, alt = 1000, off = [0, 0], dt = 1, period = 24 } = {}) {
  const pts = [];
  const cx = C.lat + off[0] / mLat, cy = C.lon + off[1] / mLon;
  // 120 s glid inn fra sør
  for (let s = enter - 120; s < enter; s += dt) {
    const k = (enter - s) * 10;
    pts.push({ t: T0 + s * 1000, lat: cx - (k + r) / mLat, lon: cy, alt: alt + (enter - s) * 1.2 });
  }
  const s0 = pts.length;
  const dirAt = (s) => (Array.isArray(dir) ? dir.filter(([a]) => a <= s).pop()?.[1] ?? dir[0][1] : dir);
  // Sirkling: vinkelen øker med sola (høyre, med klokka sett ovenfra) når dir = 1
  let a = Math.PI, h = alt;
  for (let s = enter; s <= leave; s += dt) {
    pts.push({ t: T0 + s * 1000, lat: cx + (r * Math.cos(a)) / mLat, lon: cy + (r * Math.sin(a)) / mLon, alt: h });
    a += dirAt(s) * (2 * Math.PI / period) * dt; h += climb * dt;
  }
  const e = pts.length - 1, top = pts[e];
  for (let s = 1; s <= 180; s += dt) pts.push({ t: top.t + s * 1000, lat: top.lat + (s * 10) / mLat, lon: top.lon, alt: top.alt - s * 1.2 });
  const th = { s: s0, e, gain: top.alt - alt, duration: leave - enter, lat: cx, lon: cy, startAlt: alt, endAlt: top.alt };
  return { id, name: id, points: pts, thermals: [th] };
}
const advice = (r, id) => r.advice.get(id) || [];

test('fire svinger mot høyre og én mot venstre i samme boble', () => {
  const ps = [
    pilot('Alfa', { enter: 0, off: [0, 0] }),
    pilot('Bravo', { enter: 30, off: [20, 0], alt: 1010 }),
    pilot('Charlie', { enter: 60, off: [-20, 10], alt: 1030, dir: -1 }),
    pilot('Delta', { enter: 70, off: [10, -20], alt: 990 }),
    pilot('Echo', { enter: 90, off: [0, 20], alt: 1020 }),
  ];
  const r = G.build(ps);
  assert.equal(r.clusters.length, 1);
  const c = r.clusters[0];
  assert.equal(c.first.name, 'Alfa');
  assert.ok(c.firstSure);
  assert.equal(c.dir, 1);
  assert.equal(c.majDir, 1);
  const a = advice(r, 'Charlie');
  assert.equal(a[0].tone, 'warn');
  assert.match(a[0].title, /Svingte mot venstre mens 4 andre svingte mot høyre/);
  assert.ok(Number.isFinite(a[0].t) && a[0].cluster === 0);
  // De som fulgte retningen, får ingen advarsel om retningen
  for (const n of ['Bravo', 'Delta', 'Echo']) assert.ok(!advice(r, n).some((x) => /Svingte (mot|motsatt)/.test(x.title)), n);
  // Steget for termikken sier fra om den som svingte motsatt, og har en rad per pilot
  const st = r.steps.find((s) => s.kind === 'termikk');
  assert.ok(st.warn);
  assert.ok(st.lines.some((l) => /Charlie svingte mot venstre/.test(l)));
  assert.equal(st.rows.length, 5);
  assert.equal(st.rows.find((x) => x.name === 'Charlie').dir, 'venstre');
  assert.deepEqual(r.steps.map((s) => s.kind), ['start', 'termikk', 'landing']);
});

test('den første svinger mot venstre, de som kom etter mot høyre: de som kom etter fikk feil', () => {
  const r = G.build([
    pilot('Alfa', { enter: 0, dir: -1 }),
    pilot('Bravo', { enter: 60, off: [20, 0], alt: 1080 }),
  ]);
  const c = r.clusters[0];
  assert.equal(c.dir, -1);
  assert.match(advice(r, 'Bravo')[0].title, /Svingte motsatt av Alfa, som var i bobla først/);
  const a = advice(r, 'Alfa');
  assert.ok(a.some((x) => x.tone === 'info' && /Du var først/.test(x.title)));
  assert.ok(!a.some((x) => /Svingte/.test(x.title)));
});

test('motsatt retning med stor høydeforskjell er ikke en advarsel', () => {
  const r = G.build([
    pilot('Alfa', { enter: 0, alt: 1000, climb: 1 }),
    pilot('Bravo', { enter: 30, alt: 1500, dir: -1, climb: 1 }),
  ]);
  assert.equal(r.clusters.length, 1);
  assert.ok(!advice(r, 'Bravo').some((x) => /Svingte/.test(x.title)));
  const st = r.steps.find((s) => s.kind === 'termikk');
  assert.ok(st.lines.some((l) => /hver sin vei, men med over 150 m høydeforskjell/.test(l)));
  assert.ok(!st.warn);
});

test('flertallet bytter retning', () => {
  const sw = [[0, 1], [300, -1]];
  const r = G.build([
    pilot('Alfa', { enter: 0, dir: sw, leave: 700 }),
    pilot('Bravo', { enter: 20, dir: sw, off: [15, 0], leave: 700, alt: 1020 }),
    pilot('Charlie', { enter: 40, dir: sw, off: [0, 15], leave: 700, alt: 1040 }),
  ]);
  const c = r.clusters[0];
  assert.ok(c.switchAt, 'bytte funnet');
  assert.equal(c.switchAt.from, 1);
  assert.equal(c.switchAt.to, -1);
  assert.ok(r.steps[1].lines.some((l) => /Flertallet byttet fra høyre til venstre/.test(l)));
});

test('grove spor: retningen avgjøres ikke, og det står hvorfor', () => {
  const r = G.build([
    pilot('Alfa', { enter: 0 }),
    pilot('Bravo', { enter: 30, dir: -1, dt: 15, off: [20, 0], alt: 1010 }),
  ]);
  assert.equal(r.clusters.length, 1);
  assert.ok(!advice(r, 'Bravo').some((x) => /Svingte/.test(x.title)));
  const st = r.steps[1];
  assert.ok(st.lines.some((l) => /Bravo har et punkt bare hvert 15\. sekund/.test(l)));
  assert.equal(st.rows.find((x) => x.name === 'Bravo').dir, '?');
});

test('omtrent samtidig inn: ingen sier hvem som var først', () => {
  const r = G.build([pilot('Alfa', { enter: 0 }), pilot('Bravo', { enter: 5, dir: -1, off: [20, 0], alt: 1010 })]);
  assert.equal(r.clusters[0].firstSure, false);
  assert.ok(r.steps[1].lines[0].includes('omtrent samtidig'));
});

test('steg dårligere med vid sving, og gikk ut mens det fortsatt steg', () => {
  const r = G.build([
    pilot('Alfa', { enter: 0, r: 40, climb: 2.5, leave: 700 }),
    pilot('Bravo', { enter: 30, r: 110, climb: 1.2, alt: 1020, leave: 300 }),
  ]);
  const a = advice(r, 'Bravo');
  assert.ok(a.some((x) => x.title === 'Prøv tettere sving' && /radius rundt 1\d\d m/.test(x.text)), JSON.stringify(a));
  assert.ok(a.some((x) => x.title === 'Gikk ut mens det fortsatt steg' && /Alfa ble igjen, steg/.test(x.text)));
  assert.ok(advice(r, 'Alfa').some((x) => x.tone === 'good'));
  assert.ok(a.length <= 3);
});

test('luftrom over utgangen nevnes som mulig årsak', () => {
  const sq = (d) => [[C.lon - d, C.lat - d], [C.lon + d, C.lat - d], [C.lon + d, C.lat + d], [C.lon - d, C.lat + d], [C.lon - d, C.lat - d]];
  const zones = [{ name: 'Testsone', cls: 'D', lo: 1700, hi: 3000, poly: sq(0.05) }];
  const r = G.build([
    pilot('Alfa', { enter: 0, climb: 2, leave: 700 }),
    pilot('Bravo', { enter: 30, climb: 2, alt: 1000, leave: 330 }),
  ], { zones, airspace: Airspace });
  const x = advice(r, 'Bravo').find((y) => y.title === 'Gikk ut mens det fortsatt steg');
  assert.ok(x);
  assert.match(x.text, /like under Testsone \(fra 1\s700 moh\), så luftrommet kan være grunnen/);
});

test('to bobler etter hverandre gir glid imellom, og steget ved en tid', () => {
  const later = (p, sec, off) => {
    const q = pilot(p.id, { enter: sec, leave: sec + 300, off, alt: 1100 });
    const shift = p.points.filter((x) => x.t < q.points[0].t);
    const s = shift.length;
    return { ...p, points: [...shift, ...q.points], thermals: [...p.thermals, ...q.thermals.map((t) => ({ ...t, s: t.s + s, e: t.e + s }))] };
  };
  const a = later(pilot('Alfa', { enter: 0, leave: 300 }), 900, [6000, 0]);
  const b = later(pilot('Bravo', { enter: 30, leave: 300, off: [20, 0], alt: 1010 }), 960, [6020, 0]);
  const r = G.build([a, b]);
  assert.equal(r.clusters.length, 2);
  assert.deepEqual(r.steps.map((s) => s.kind), ['start', 'termikk', 'glid', 'termikk', 'landing']);
  assert.match(r.steps[2].title, /Glid til neste termikk/);
  const inSecond = r.steps[3].t + 60e3;
  assert.equal(G.stepAt(r.steps, inSecond), 3);
  assert.equal(G.stepAt(r.steps, T0 - 200e3), -1);
});

test('færre enn to piloter gir ingen gjennomgang', () => {
  const r = G.build([pilot('Alfa')]);
  assert.deepEqual([r.clusters.length, r.steps.length], [0, 0]);
});
