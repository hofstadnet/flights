// Vingeregisteret (src/wingdata.js, src/wings.js): koblingen fra fritekst til modell, størrelsen for seg, og turene per
// vingetekst i summene til klubbpilotene (sums.g) med sidene /ext/wings. Oppdiktede piloter og turer i node:sqlite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { matchGlider, parseRegister, parseChecked, modelById, tokens } from '../../src/wings.js';
import { extSchema, refreshSums, extRoutes, wingMatches } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';

const id = (t, fix) => matchGlider(t, fix).id;

test('registeret har unike id-er, kjente klasser og ingen tomme navn', () => {
  const { models, brands } = parseRegister();
  assert.ok(models.length > 900, 'registeret skal ha minst 900 modeller');
  assert.equal(new Set(models.map((m) => m.id)).size, models.length);
  for (const m of models) {
    assert.ok(m.brand && m.model, m.id);
    assert.ok(['', 'A', 'B', 'C', 'D', 'CCC', 'T', 'S', 'M', 'X', 'P'].includes(m.cls), `${m.id}: ${m.cls}`);
  }
  assert.equal(new Set(brands.map((b) => b.name)).size, brands.length, 'samme produsent to ganger');
  // Kontrollerte klasser finnes i registeret og er en EN-klasse eller tandem
  const checked = parseChecked();
  for (const c of checked) assert.ok(['A', 'B', 'C', 'D', 'CCC', 'T'].includes(modelById(c)?.cls), `${c} er kontrollert, men finnes ikke eller har ikke klasse`);
  assert.equal(modelById('ozone.zeolite-2').checked, true);
  assert.equal(modelById('ozone.zeolite-2').cls, 'D');
  assert.equal(modelById('skywalk.chili-5').checked, false);
  // Nyere vinger er med
  for (const x of ['nova.flux', 'ozone.vibe-gt', 'skywalk.chili-6', 'triple-seven.rlight-4', 'bgd.tigra']) assert.ok(modelById(x), x);
});

test('skrivemåtene for samme vinge kobles til samme modell, og størrelsen står for seg', () => {
  for (const t of ['Ozone Zeolite 2', 'zeolite 2', 'Zeolite2', 'Ozone zeolite 2 MS', 'ozon zeolite 2 (rød/hvit)', 'Ozone Zeolight 2']) assert.equal(id(t), 'ozone.zeolite-2', t);
  assert.equal(matchGlider('Ozone Zeolite 2 MS').size, 'MS');
  assert.equal(matchGlider('Ozone Rush 4 ML').size, 'ML');
  assert.equal(matchGlider('Swing Mirage RS 11').size, '11');
  assert.equal(matchGlider('Advance Epsilon 9 / 28m²').size, '28');
  for (const t of ['ozone rush4', 'Ozone Rush 4', 'rush 4', 'OZONE RUSH IV', 'ozone rush 4 2014']) assert.equal(id(t), 'ozone.rush-4', t);
  assert.equal(id('ozone rushsix'), 'ozone.rush-6');
  assert.equal(id('nova ion light 3'), 'nova.ion-3-light');
  assert.equal(id('nova ion 5\uFE0F\u20E3 light'), 'nova.ion-5-light');
  assert.equal(id('buzz z4'), 'ozone.buzz-z4');
  assert.equal(id('ozone buzz z-5 (2016-2018)'), 'ozone.buzz-z5');
  assert.equal(id('advance omega xalps3 24'), 'advance.omega-xalps-3');
  assert.equal(id('advance omega x-alps 3'), 'advance.omega-xalps-3');
  assert.equal(id('Ozone M7'), 'ozone.mantra-m7');
  assert.equal(id('niviuk hook 5p'), 'niviuk.hook-5-p');
  assert.equal(id('Sigma 6.28 xl'), 'advance.sigma-6');
});

test('ulike modeller holdes fra hverandre', () => {
  assert.equal(id('Ozone Zeolite'), 'ozone.zeolite');
  assert.equal(id('Ozone Zeolite GT'), 'ozone.zeolite-gt');
  assert.equal(id('Ozone Zeolite 2 GT'), 'ozone.zeolite-2-gt');
  assert.equal(id('Nova Mentor 7'), 'nova.mentor-7');
  assert.equal(id('Nova Mentor 7 Light'), 'nova.mentor-7-light');
  // En generasjon eller utgave som ikke er i registeret, blir ukjent, ikke den nærmeste
  assert.equal(matchGlider('Ozone Zeolite 9').why, 'ukjent');
  assert.equal(matchGlider('Ozone Rush 4 Pro').why, 'ukjent');
});

test('usikre tekster blir stående som ukjent', () => {
  assert.equal(matchGlider('').why, 'tom');
  assert.equal(matchGlider('skolevinge').why, 'ukjent');
  assert.equal(matchGlider('Ozone').why, 'ukjent');
  assert.equal(matchGlider('Ozone Rush 4 og Gin Bolero 6').why, 'flere');
  // Samme modellnavn hos flere produsenter krever merket
  assert.equal(matchGlider('atlas').why, 'ukjent');
  assert.equal(id('gin atlas'), 'gin.atlas');
  // Selen eller fargen ved siden av vingen
  assert.equal(id('mac velvia & ava x-alps'), 'mac-para.velvia');
  assert.equal(id('ozon alpina 4 l, supair delight 3 sele'), 'ozone.alpina-4');
});

test('rettede koblinger går foran', () => {
  const fix = { 'min gamle vinge': 'gin.bolero-6', 'gin atlas': '' };
  assert.equal(id('Min  gamle vinge', fix), 'gin.bolero-6');
  assert.equal(matchGlider('gin atlas', fix).id, null);
  assert.equal(tokens('Phi-Air Tenor Light').join(' '), 'phiair tenor light');
});

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => db.prepare(x.sql).run(...x.a)), raw: db };
}

test('summene har turene per vingetekst, og /ext/wings kobler dem til registeret', async () => {
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  db.raw.exec('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT)');
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'ext', '1', 'Testpilot En'), ('fl-2', 'eier', 'ext', '2', 'Testpilot To'),
    ('fl-3', 'eier', 'ext', '3', 'Skjult Pilot'), ('fl-4', 'annen', 'ext', '4', 'Andres Pilot')`);
  db.raw.exec(`UPDATE ext_pilots SET hidden = 1 WHERE id = 'fl-3'`);
  let n = 0;
  const add = (owner, pilot, date, glider, sec, km) => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data) VALUES (?, ?, ?, ?, '12:00', ?)`)
    .run('fl-' + (100 + n++), owner, pilot, date, JSON.stringify({ startId: '7', cls: 'PG', durationSec: sec, distanceKm: km, glider }));
  add('eier', 'fl-1', '2026-05-01', 'Ozone Zeolite 2 MS', 3600, 40);
  add('eier', 'fl-1', '2026-06-01', 'zeolite2', 7200, 80);
  add('eier', 'fl-1', '2026-06-02', 'Skolevinge', 600, 0);
  add('eier', 'fl-2', '2026-07-01', 'ozone zeolite 2 ml', 1800, 20);
  add('eier', 'fl-3', '2026-07-01', 'Ozone Zeolite 2', 1800, 20);
  add('annen', 'fl-4', '2026-07-01', 'Ozone Zeolite 2', 1800, 20);
  await refreshSums(db, 'eier');
  const g = JSON.parse(db.raw.prepare(`SELECT json_extract(sums, '$.g') AS g FROM ext_pilots WHERE id = 'fl-1'`).get().g);
  // [turer, sekunder, lengste km, siste, første, sum km, lengste flytid, lengste tur]
  assert.deepEqual(g['ozone zeolite 2 ms'], [1, 3600, 40, '2026-05-01', '2026-05-01', 40, 3600, 'fl-100', { 2026: [1, 3600] }, 'fl-100', 'fl-100']);
  assert.deepEqual(g.zeolite2, [1, 7200, 80, '2026-06-01', '2026-06-01', 80, 7200, 'fl-101', { 2026: [1, 7200] }, 'fl-101', 'fl-101']);
  assert.equal(JSON.parse(db.raw.prepare(`SELECT sums FROM ext_pilots WHERE id = 'fl-1'`).get().sums).gv, 4);

  const h = { json: (b, s = 200) => ({ status: s, body: b }), err: (s, e) => ({ status: s, body: { error: e } }), readBody: async (r) => r.body };
  const env = { DB: db, TRACKS: {} };
  const call = (path, me = { id: 'eier' }, m = 'GET', body = null, owner = false) => extRoutes(path, m, { body }, env, new URL('http://x/api' + path), me, h, owner, { db, moving: false });
  const list = await call('/ext/wings');
  const z = list.body.wings.find((w) => w.id === 'ozone.zeolite-2');
  assert.equal(z.pilots, 2, 'skjulte piloter og andres piloter er ikke med');
  assert.equal(z.n, 3);
  assert.equal(z.maxKm, 80);
  assert.equal(z.cls, 'D');
  assert.ok(list.body.unknown.some((u) => u.text === 'skolevinge'));
  assert.equal(list.body.canFix, false);

  const one = await call('/ext/wings/ozone.zeolite-2');
  assert.deepEqual(one.body.pilots.map((p) => [p.id, p.n, p.sec, p.maxKm]), [['fl-1', 2, 10800, 80], ['fl-2', 1, 1800, 20]]);
  assert.deepEqual(one.body.pilots[0].sizes, ['MS']);
  // Begge skrivemåtene hos fl-1 er samme modell: første og siste, sum og lengste gjelder begge
  assert.deepEqual([one.body.pilots[0].first, one.body.pilots[0].last, one.body.pilots[0].km, one.body.pilots[0].maxSec, one.body.pilots[0].longest],
    ['2026-05-01', '2026-06-01', 120, 7200, '101']);
  assert.deepEqual([one.body.pilots[0].firstTrip, one.body.pilots[0].lastTrip], ['100', '101']);
  // Turer og timer per år for modellen: alle skrivemåtene og pilotene, uten skjulte og andres piloter
  assert.deepEqual(one.body.years, { 2026: [3, 12600] });
  assert.equal((await call('/ext/wings/finnes.ikke')).status, 404);

  // Bare eieren av siden kan rette en kobling, og rettingen gjelder med en gang
  assert.equal((await call('/ext/wings-fix', { id: 'eier' }, 'PUT', { text: 'Skolevinge', id: 'ozone.mojo-6' })).status, 403);
  assert.equal((await call('/ext/wings-fix', { id: 'eier' }, 'PUT', { text: 'Skolevinge', id: 'finnes.ikke' }, true)).status, 400);
  const fixed = await call('/ext/wings-fix', { id: 'eier' }, 'PUT', { text: 'Skolevinge', id: 'ozone.mojo-6' }, true);
  assert.equal(fixed.body.match.id, 'ozone.mojo-6');
  const after = await call('/ext/wings');
  assert.equal(after.body.wings.find((w) => w.id === 'ozone.mojo-6').pilots, 1);
  assert.equal((await call('/ext/wings', null)).status, 401);
});

test('koblingene huskes mellom oppslagene, og glemmes når rettingene endres', () => {
  const a = wingMatches({});
  a.set('testvinge 23', { id: null, why: 'ukjent' });
  assert.equal(wingMatches({}).get('testvinge 23')?.why, 'ukjent');
  assert.equal(wingMatches({ 'testvinge 23': '' }).has('testvinge 23'), false);
});
