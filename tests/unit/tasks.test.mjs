import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/format.js';
import '../../public/js/tasks.js';
import { validTasks } from '../../src/tasks.js';

const { Tasks } = globalThis;
// Oppdiktet oppgave på et tenkt sted: avgang, start (ut av sylinderen), ett vendepunkt øst og mål lenger øst
const task = () => ({
  id: 'abc123', name: 'Prøve', created: 1, takeoff: true, race: false, startOpen: '11:00', deadline: '18:00',
  tps: [
    { name: 'Avgang', lat: 60, lon: 10, alt: 800, r: 400 },
    { name: 'Start', lat: 60, lon: 10, alt: 800, r: 1000 },
    { name: 'Øst', lat: 60, lon: 10.1, r: 400 },
    { name: 'Mål', lat: 60, lon: 10.2, alt: 200, r: 400 },
  ],
});
// Spor langs breddegrad 60 fra lon a til b, ett punkt hvert sekund med fart v m/s
function line(a, b, t0 = 0, v = 10) {
  const m = Tasks.dist({ lat: 60, lon: a }, { lat: 60, lon: b }), n = Math.ceil(m / v);
  return Array.from({ length: n + 1 }, (_, i) => ({ t: t0 + i * 1000, lat: 60, lon: a + ((b - a) * i) / n }));
}

test('rollene følger av rekkefølgen: avgang, start, vendepunkter og mål', () => {
  assert.deepEqual(Tasks.roles(task()), ['takeoff', 'sss', 'tp', 'goal']);
  assert.deepEqual(Tasks.roles({ ...task(), takeoff: false }), ['sss', 'tp', 'tp', 'goal']);
  assert.equal(Tasks.complete({ takeoff: true, tps: task().tps.slice(0, 2) }), false);
});

test('polyline-kodingen er den samme som Googles og går fram og tilbake', () => {
  assert.equal(Tasks.encNum(Math.round(-179.9832104 * 1e5)), '`~oia@');
  for (const n of [0, 1, -1, 400, 1000, 6000000, -2000000]) assert.deepEqual(Tasks.decNums(Tasks.encNum(n)), [n]);
});

test('optimert lengde går fra kanten av startsylinderen til kanten av målet', () => {
  const t = task(), o = Tasks.optimize(t);
  const centre = Tasks.dist(t.tps[1], t.tps[3]);
  // Vendepunktet ligger på linja, så veien er rett: senteravstanden minus startradius og målradius
  assert.ok(Math.abs(o.m - (centre - 1000 - 400)) < 5, `lengde ${o.m}`);
  assert.equal(o.pts.length, 3);
});

test('et spor som tar alle punktene, er i mål med tid og fart', () => {
  const r = Tasks.score(task(), line(10, 10.21));
  assert.equal(r.started, true);
  assert.equal(r.made, true);
  assert.equal(r.tagged, 2);
  assert.equal(r.of, 2);
  // Start ved 1000 m fra sentrum, mål ved 400 m fra målet: 10 m/s
  const want = (Tasks.optimize(task()).m) / 10;
  assert.ok(Math.abs(r.sec - want) < 3, `tid ${r.sec} mot ${want}`);
  assert.ok(Math.abs(r.kmh - 36) < 0.5);
});

test('et spor som snur før målet, får distansen det kom og punktene det tok', () => {
  const r = Tasks.score(task(), [...line(10, 10.15), ...line(10.15, 10.12, 1e6)]);
  assert.equal(r.made, false);
  assert.equal(r.tagged, 1);
  const total = Tasks.optimize(task()).m / 1000, left = Tasks.dist({ lat: 60, lon: 10.15 }, { lat: 60, lon: 10.2 }) / 1000 - 0.4;
  assert.ok(Math.abs(r.km - (total - left)) < 0.05, `km ${r.km}`);
});

test('siste start gjelder: å gå tilbake og starte på nytt gir kortere tid', () => {
  const pts = [...line(10, 10.02), ...line(10.02, 10, 5e5), ...line(10, 10.21, 1e6)];
  const r = Tasks.score(task(), pts);
  assert.equal(r.made, true);
  assert.ok(r.startT >= 1e6, 'starten er den siste kryssingen');
});

test('uten kryssing av startsylinderen er oppgaven ikke startet', () => {
  const r = Tasks.score(task(), line(10, 10.005));
  assert.equal(r.started, false);
  assert.equal(r.km, 0);
});

test('tidene i fila er UTC ut fra norsk tid den dagen', () => {
  assert.equal(Tasks.utcTime('11:00', '2026-01-15'), '10:00:00Z');
  assert.equal(Tasks.utcTime('11:00', '2026-07-01'), '09:00:00Z');
  assert.equal(Tasks.utcTime('nei', '2026-07-01'), null);
});

test('.xctsk versjon 1 har typene, retningen på starten og tidene', () => {
  const x = Tasks.toXctsk(task(), '2026-07-01');
  assert.deepEqual(x.turnpoints.map((p) => p.type || ''), ['TAKEOFF', 'SSS', '', 'ESS']);
  assert.equal(x.sss.direction, 'EXIT');
  assert.equal(x.sss.type, 'ELAPSED-TIME');
  assert.deepEqual(x.sss.timeGates, ['09:00:00Z']);
  assert.equal(x.goal.deadline, '16:00:00Z');
  assert.equal(x.turnpoints[1].radius, 1000);
});

test('QR-koden og fila leses inn igjen med samme punkter', () => {
  for (const text of [Tasks.toQr(task(), '2026-07-01'), JSON.stringify(Tasks.toXctsk(task(), '2026-07-01'))]) {
    const p = Tasks.parse(text);
    assert.equal(p.takeoff, true);
    assert.equal(p.tps.length, 4);
    p.tps.forEach((q, i) => {
      const o = task().tps[i];
      assert.ok(Math.abs(q.lat - o.lat) < 1e-5 && Math.abs(q.lon - o.lon) < 1e-5);
      assert.equal(q.r, o.r);
    });
  }
  assert.ok(Tasks.toQr(task()).startsWith('XCTSK:{"taskType":"CLASSIC","version":2'));
  assert.throws(() => Tasks.parse('ikke json'), /ikke en oppgave/);
  assert.throws(() => Tasks.parse('{"version":1,"turnpoints":[{"waypoint":{"lat":1,"lon":2}}]}'), /2 til/);
});

// Med egen slutt på tidtakingen: avgang, start, vendepunkt, ESS og mål et stykke etter
const essTask = () => ({ ...task(), ess: true, tps: [...task().tps.slice(0, 3), { name: 'Slutt', lat: 60, lon: 10.2, r: 400 }, { name: 'Mål', lat: 60, lon: 10.25, r: 400 }] });

test('med egen slutt på tidtakingen stopper tiden ved nest siste punkt, men mål må nås', () => {
  const t = essTask();
  assert.deepEqual(Tasks.roles(t), ['takeoff', 'sss', 'tp', 'ess', 'goal']);
  assert.equal(Tasks.essIndex(t), 3);
  // For få punkter: uten noe mellom start og nest siste blir det ikke egen slutt
  assert.equal(Tasks.essIndex({ ...task(), ess: true, tps: task().tps.slice(0, 3) }), 2);
  const r = Tasks.score(t, line(10, 10.26));
  assert.equal(r.made, true);
  const ess = Tasks.dist(t.tps[1], t.tps[3]) - 1000 - 400;
  assert.ok(Math.abs(Tasks.essDist(t) - ess) < 5);
  // Tiden er fram til ESS i 10 m/s, og farten regnes over fartsetappen
  assert.ok(Math.abs(r.sec - ess / 10) < 6, `tid ${r.sec} mot ${ess / 10}`);
  assert.ok(Math.abs(r.kmh - 36) < 0.5);
  // Tar ESS, men ikke mål: ikke i mål
  assert.equal(Tasks.score(t, line(10, 10.22)).made, false);
});

test('egen slutt på tidtakingen og valgt retning på starten følger med i fila og QR-koden', () => {
  const t = { ...essTask(), dir: 'enter' };
  const x = Tasks.toXctsk(t, '2026-07-01');
  assert.deepEqual(x.turnpoints.map((p) => p.type || ''), ['TAKEOFF', 'SSS', '', 'ESS', '']);
  assert.equal(x.sss.direction, 'ENTER');
  const q = JSON.parse(Tasks.toQr(t, '2026-07-01').slice(6));
  assert.deepEqual(q.t.map((p) => p.t || 0), [0, 2, 0, 3, 0]);
  assert.equal(q.s.d, 1);
  for (const text of [Tasks.toQr(t), JSON.stringify(x)]) {
    const p = Tasks.parse(text);
    assert.equal(p.ess, true);
    assert.equal(p.dir, 'enter');
  }
  assert.equal(Tasks.parse(Tasks.toQr(task())).ess, false);
  assert.equal(Tasks.startDir({ ...task(), dir: 'exit' }), 'EXIT');
});

test('serveren godtar bare oppgaver med kjente felt, grenser og uten HTML', () => {
  const t = task();
  const att = { flight: 'f1', date: '2026-07-01', ...Tasks.score(t, line(10, 10.21)) };
  assert.equal(validTasks([{ ...t, attempts: [att] }]), true);
  assert.equal(validTasks([]), true);
  assert.equal(validTasks({}), false);
  assert.equal(validTasks([{ ...t, name: '<img>' }]), false);
  assert.equal(validTasks([{ ...t, extra: 1 }]), false);
  assert.equal(validTasks([t, t]), false, 'samme id to ganger');
  assert.equal(validTasks([{ ...t, tps: Array.from({ length: 26 }, () => t.tps[0]) }]), false);
  assert.equal(validTasks([{ ...t, tps: [{ ...t.tps[0], r: 10 }] }]), false);
  assert.equal(validTasks([{ ...t, startOpen: '25:00' }]), false);
  assert.equal(validTasks([{ ...essTask(), dir: 'exit', speed: 25 }]), true);
  assert.equal(validTasks([{ ...t, dir: 'opp' }]), false);
  assert.equal(validTasks([{ ...t, speed: 500 }]), false);
  assert.equal(validTasks([{ ...t, ess: 'ja' }]), false);
  assert.equal(validTasks([{ ...t, attempts: [{ ...att, flight: '../x' }] }]), false);
});

// Oppdiktet varsel: timene 9 til 19 med samme vær, og endringer for enkelte timer
const hours = (over = {}, at = {}) => Array.from({ length: 11 }, (_, i) => ({ hour: 9 + i, wind: 3, dir: 270, gust: 5, wind850: 5, dir850: 270, base: 2200, precip: 0, lowCloud: 10, ...over, ...(at[9 + i] || {}) }));
const site = { lat: 60, lon: 10, alt: 800, name: 'Prøvetoppen' };

test('en god dag gir tre forslag med første etappe mot vinden og mål på landingen', () => {
  const r = Tasks.suggest({ site, landing: { lat: 60, lon: 10.02, name: 'Jordet' }, hours: hours(), history: { kms: [4, 6, 8, 10, 20] } });
  assert.equal(r.flyable, true);
  assert.deepEqual(r.window, { from: 9, to: 20 });
  assert.deepEqual(r.levels.map((l) => l.level), ['enkel', 'middels', 'vanskelig']);
  assert.ok(r.levels[0].km < r.levels[1].km && r.levels[1].km < r.levels[2].km);
  for (const l of r.levels) {
    assert.equal(Tasks.complete(l.task), true);
    assert.equal(l.task.tps.at(-1).name, 'Jordet');
    // Vinden kommer fra vest (270°), så første vendepunkt ligger vest for start
    assert.ok(l.task.tps[2].lon < site.lon, l.level);
  }
  assert.equal(validTasks(r.levels.map((l, i) => ({ ...l.task, id: 'f' + i, created: 1 }))), true);
});

test('for mye vind eller kast gir ingen forslag, og sier hvorfor', () => {
  const r = Tasks.suggest({ site, hours: hours({ wind: 9, gust: 14 }) });
  assert.equal(r.flyable, false);
  assert.equal(r.levels.length, 0);
  assert.ok(r.why.includes('for sterk vind ved bakken'));
  assert.equal(Tasks.suggest({ site, hours: hours({ precip: 1 }) }).why[0], 'nedbør');
});

test('vind i høyden stopper den vanskelige oppgaven, men ikke de andre', () => {
  const r = Tasks.suggest({ site, hours: hours({ wind850: 8.5 }) });
  assert.deepEqual(r.levels.map((l) => l.level), ['enkel', 'middels']);
  assert.match(r.notes.vanskelig, /vind/);
});

test('flybart vær bare om ettermiddagen gir vinduet og kortere oppgaver', () => {
  const at = Object.fromEntries([9, 10, 11, 12, 13, 14, 15].map((h) => [h, { precip: 2 }]));
  const r = Tasks.suggest({ site, hours: hours({}, at), history: { kms: [10, 10, 10] } });
  assert.deepEqual(r.window, { from: 16, to: 20 });
  assert.equal(r.levels[0].task.startOpen, '16:00');
  const long = Tasks.suggest({ site, hours: hours(), history: { kms: [10, 10, 10] } });
  assert.ok(r.levels[1].km < long.levels[1].km);
});

test('vendepunktene legges på termikk fra turene når den er nær', () => {
  const west = { lat: 60, lon: 10 - 0.054 }; // om lag 3 km vest
  const th = Array.from({ length: 5 }, () => [west.lat + 0.001, west.lon, 2.1, 300, 1800]);
  const r = Tasks.suggest({ site, hours: hours(), history: { kms: [10, 10, 10], th } }); // enkel: 6 km ut og tilbake, vendepunktet 3 km vest
  const tp = r.levels[0].task.tps[2];
  assert.match(tp.name, /^Termikk \(5 ganger\)$/);
});

test('punktene får kortnavnene fra konkurranser når de ikke har eget navn, også i fila', () => {
  const t = { ...task(), tps: task().tps.map((p, i) => ({ ...p, name: ['', 'Punkt 2', 'Bua', 'tp9'][i] })) };
  assert.deepEqual(Tasks.labels(t), ['TAKEOFF', 'SSS', 'TP1', 'GOAL']);
  assert.deepEqual(Tasks.labels({ ...essTask() }), ['TAKEOFF', 'SSS', 'TP1', 'ESS', 'GOAL']);
  assert.deepEqual(Tasks.toXctsk(t).turnpoints.map((p) => p.waypoint.name), ['TAKEOFF', 'SSS', 'Bua', 'GOAL']);
  assert.deepEqual(JSON.parse(Tasks.toQr(t).slice(6)).t.map((p) => p.n), ['TAKEOFF', 'SSS', 'Bua', 'GOAL']);
});
