// Vingeregisteret (src/wingdata.js, src/wings.js): koblingen fra fritekst til modell, størrelsen for seg, og turene per
// vingetekst i summene til klubbpilotene (sums.g) med sidene /ext/wings. Oppdiktede piloter og turer i node:sqlite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { matchGlider, parseRegister, parseChecked, modelById, tokens } from '../../src/wings.js';
import { extSchema, refreshSums, extRoutes, wingMatches, fillGliders, fillGliderCountries, fillGliderSites } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';

const id = (t, fix) => matchGlider(t, fix).id;

test('registeret har unike id-er, kjente klasser og ingen tomme navn', () => {
  const { models, brands } = parseRegister();
  assert.ok(models.length > 900, 'registeret skal ha minst 900 modeller');
  assert.equal(new Set(models.map((m) => m.id)).size, models.length);
  for (const m of models) {
    assert.ok(m.brand && m.model, m.id);
    assert.ok(['', 'A', 'B', 'C', 'D', 'CCC', 'T', 'S', 'M', 'X', 'P', 'H'].includes(m.cls), `${m.id}: ${m.cls}`);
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
  assert.equal(matchGlider('skolevinge').why, 'generell');
  assert.equal(matchGlider('Ozone').why, 'merke');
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
  const add = (owner, pilot, date, glider, sec, km, countryId = '160') => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data) VALUES (?, ?, ?, ?, '12:00', ?)`)
    .run('fl-' + (100 + n++), owner, pilot, date, JSON.stringify({ startId: '7', countryId, cls: 'PG', durationSec: sec, distanceKm: km, glider }));
  add('eier', 'fl-1', '2026-05-01', 'Ozone Zeolite 2 MS', 3600, 40, '204');
  add('eier', 'fl-1', '2026-06-01', 'zeolite2', 7200, 80);
  add('eier', 'fl-1', '2026-06-02', 'Skolevinge', 600, 0);
  add('eier', 'fl-2', '2026-07-01', 'ozone zeolite 2 ml', 1800, 20);
  add('eier', 'fl-3', '2026-07-01', 'Ozone Zeolite 2', 1800, 20);
  add('annen', 'fl-4', '2026-07-01', 'Ozone Zeolite 2', 1800, 20);
  await refreshSums(db, 'eier');
  assert.equal(JSON.parse(db.raw.prepare(`SELECT sums FROM ext_pilots WHERE id = 'fl-1'`).get().sums).gv, 0, 'vingene regnes ikke ut i refreshSums');
  await fillGliders(db);
  const g = JSON.parse(db.raw.prepare(`SELECT json_extract(sums, '$.g') AS g FROM ext_pilots WHERE id = 'fl-1'`).get().g);
  // [turer, sekunder, lengste km, siste, første, sum km, lengste flytid, lengste tur]
  assert.deepEqual(g['ozone zeolite 2 ms'], [1, 3600, 40, '2026-05-01', '2026-05-01', 40, 3600, 'fl-100', { 2026: [1, 3600] }, 'fl-100', 'fl-100', null, null, null, null, 0, null, 0, 0]);
  assert.deepEqual(g.zeolite2, [1, 7200, 80, '2026-06-01', '2026-06-01', 80, 7200, 'fl-101', { 2026: [1, 7200] }, 'fl-101', 'fl-101', null, null, null, null, 0, null, 0, 0]);
  assert.equal(JSON.parse(db.raw.prepare(`SELECT sums FROM ext_pilots WHERE id = 'fl-1'`).get().sums).gv, 6);
  // Turene per land for hver vingetekst (sums.gc)
  assert.deepEqual(JSON.parse(db.raw.prepare(`SELECT json_extract(sums, '$.gc') AS gc FROM ext_pilots WHERE id = 'fl-1'`).get().gc),
    { 'ozone zeolite 2 ms': { 204: 1 }, zeolite2: { 160: 1 }, skolevinge: { 160: 1 } });
  // Piloter med vingetall fra før landene: bare landene telles, vingetallene står
  db.raw.exec(`UPDATE ext_pilots SET sums = json_remove(sums, '$.gc')`);
  const before = db.raw.prepare(`SELECT json_extract(sums, '$.g') AS g FROM ext_pilots WHERE id = 'fl-1'`).get().g;
  assert.ok(await fillGliderCountries(db) >= 2);
  assert.equal(db.raw.prepare(`SELECT json_extract(sums, '$.g') AS g FROM ext_pilots WHERE id = 'fl-1'`).get().g, before);
  assert.deepEqual(JSON.parse(db.raw.prepare(`SELECT json_extract(sums, '$.gc') AS gc FROM ext_pilots WHERE id = 'fl-2'`).get().gc), { 'ozone zeolite 2 ml': { 160: 1 } });
  assert.equal(await fillGliderCountries(db), 0, 'talt opp én gang');
  // Turene per startsted for hver vingetekst (sums.gs), og for piloter med vingetall fra før startstedene
  assert.deepEqual(JSON.parse(db.raw.prepare(`SELECT json_extract(sums, '$.gs') AS gs FROM ext_pilots WHERE id = 'fl-1'`).get().gs),
    { 'ozone zeolite 2 ms': { 7: 1 }, zeolite2: { 7: 1 }, skolevinge: { 7: 1 } });
  db.raw.exec(`UPDATE ext_pilots SET sums = json_remove(sums, '$.gs')`);
  assert.ok(await fillGliderSites(db) >= 2);
  assert.equal(db.raw.prepare(`SELECT json_extract(sums, '$.g') AS g FROM ext_pilots WHERE id = 'fl-1'`).get().g, before);
  assert.deepEqual(JSON.parse(db.raw.prepare(`SELECT json_extract(sums, '$.gs') AS gs FROM ext_pilots WHERE id = 'fl-2'`).get().gs), { 'ozone zeolite 2 ml': { 7: 1 } });
  assert.equal(await fillGliderSites(db), 0, 'talt opp én gang');

  const h = { json: (b, s = 200) => ({ status: s, body: b }), err: (s, e) => ({ status: s, body: { error: e } }), readBody: async (r) => r.body };
  const env = { DB: db, TRACKS: {} };
  const call = (path, me = { id: 'eier' }, m = 'GET', body = null, owner = false) => extRoutes(path, m, { body }, env, new URL('http://x/api' + path), me, h, owner, { db, moving: false });
  const list = await call('/ext/wings');
  const z = list.body.wings.find((w) => w.id === 'ozone.zeolite-2');
  assert.equal(z.pilots, 2, 'skjulte piloter og andres piloter er ikke med');
  assert.equal(z.n, 3);
  assert.equal(z.maxKm, 80);
  assert.equal(z.cls, 'D');
  assert.deepEqual([z.brand, z.model, z.kind], ['Ozone', 'Zeolite 2', 'PG']);
  // Første og siste tur med modellen lenker til turen, og landene med flest turer
  assert.deepEqual([z.first, z.firstTrip, z.holders.first.id, z.last, z.lastTrip, z.holders.last.id], ['2026-05-01', '100', 'fl-1', '2026-07-01', '103', 'fl-2']);
  assert.deepEqual(z.countries, [['160', 2], ['204', 1]]);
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
  assert.deepEqual(one.body.countries, [{ id: '160', n: 2, pilots: 2 }, { id: '204', n: 1, pilots: 1 }]);
  assert.equal((await call('/ext/wings/finnes.ikke')).status, 404);

  // ?more=1: klubbene, årene og stedsnivåene til startstedet per modell. Fylket og landet slås opp i flystedene.
  db.raw.exec(`CREATE TABLE IF NOT EXISTS fl_sites (key TEXT PRIMARY KEY, start_id TEXT, country TEXT, region TEXT, county TEXT)`);
  db.raw.exec(`INSERT INTO fl_sites (key, start_id) VALUES ('a', '7')`);
  db.raw.exec(`INSERT INTO fl_sites (key, start_id, country, region, county) VALUES ('b', '7', 'Testland', 'Testdel', 'Testfylke')`);
  db.raw.exec(`UPDATE ext_pilots SET fl_club = '11' WHERE id = 'fl-1'`);
  const more = await extRoutes('/ext/wings', 'GET', {}, env, new URL('http://x/api/ext/wings?more=1'), { id: 'eier' }, h, false, { db, moving: false });
  const zm = more.body.wings.find((w) => w.id === 'ozone.zeolite-2');
  assert.deepEqual(zm.byClub, [['11', 2, 10800, 1, { 2026: 2 }], ['', 1, 1800, 1, { 2026: 1 }]]);
  assert.deepEqual(zm.years, { 2026: [3, 12600] });
  assert.deepEqual(zm.geo, { f: [['Testfylke|Testland', 3]], r: [['Testdel|Testland', 3]], c: [['Testland', 3]], none: 0 });
  assert.equal(z.byClub, undefined, 'uten ?more=1 er lista som før');
  assert.deepEqual((await call('/ext/wings/ozone.zeolite-2')).body.geo.c, [['Testland', 3]]);
  db.raw.exec(`UPDATE ext_pilots SET fl_club = NULL WHERE id = 'fl-1'`);
  // Bare eieren av siden kan rette en kobling, og rettingen gjelder med en gang
  assert.equal((await call('/ext/wings-fix', { id: 'eier' }, 'PUT', { text: 'Skolevinge', id: 'ozone.mojo-6' })).status, 403);
  assert.equal((await call('/ext/wings-fix', { id: 'eier' }, 'PUT', { text: 'Skolevinge', id: 'finnes.ikke' }, true)).status, 400);
  const fixed = await call('/ext/wings-fix', { id: 'eier' }, 'PUT', { text: 'Skolevinge', id: 'ozone.mojo-6' }, true);
  assert.equal(fixed.body.match.id, 'ozone.mojo-6');
  const after = await call('/ext/wings');
  assert.equal(after.body.wings.find((w) => w.id === 'ozone.mojo-6').pilots, 1);
  assert.equal((await call('/ext/wings', null)).status, 401);
  // Nye spor: de gamle vingetallene vises, og siden regner dem ikke ut (det gjør timesjobben). En ny pilot telles opp med en gang.
  add('eier', 'fl-1', '2026-08-01', 'zeolite2', 600, 5);
  add('eier', 'fl-5', '2026-08-01', 'Ozone Zeolite 2', 600, 5);
  db.raw.exec("INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-5', 'eier', 'ext', '5', 'Ny Testpilot')");
  db.raw.exec("UPDATE ext_pilots SET stale = 1 WHERE id = 'fl-1'");
  await refreshSums(db, 'eier');
  const gv = (p) => JSON.parse(db.raw.prepare('SELECT sums FROM ext_pilots WHERE id = ?').get(p).sums).gv;
  assert.equal((await call('/ext/wings')).body.wings.find((w) => w.id === 'ozone.zeolite-2').n, 4, 'gamle tall for fl-1, og fl-5 er talt');
  assert.deepEqual([gv('fl-1'), gv('fl-5')], [0, 6]);
  await fillGliders(db);
  assert.equal((await call('/ext/wings')).body.wings.find((w) => w.id === 'ozone.zeolite-2').n, 5);
});

test('koblingene huskes mellom oppslagene, og glemmes når rettingene endres', () => {
  const a = wingMatches({});
  a.set('testvinge 23', { id: null, why: 'ukjent' });
  assert.equal(wingMatches({}).get('testvinge 23')?.why, 'ukjent');
  assert.equal(wingMatches({ 'testvinge 23': '' }).has('testvinge 23'), false);
});

test('rekordene per vinge: høyest og raskest bare fra brukbare spor, og bare pilotene i klubben med ?club=', async () => {
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  db.raw.exec('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT)');
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, fl_club) VALUES ('fl-1', 'eier', 'ext', '1', 'Testpilot En', '11'), ('fl-2', 'eier', 'ext', '2', 'Testpilot To', '12')`);
  db.raw.exec(`INSERT INTO ext_pilot_clubs (owner, pilot_id, club_id, seen) VALUES ('eier', 'fl-1', '11', 0), ('eier', 'fl-2', '12', 0)`);
  db.raw.exec(`INSERT INTO ext_clubs (owner, id, country_id, name) VALUES ('eier', '11', '160', 'Prøveklubb Elleve'), ('eier', '12', '160', 'Prøveklubb Tolv')`);
  let n = 0;
  const add = (pilot, glider, km, s) => {
    const id = 'fl-' + (200 + n++);
    db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data) VALUES (?, 'eier', ?, '2026-06-01', '12:00', ?)`)
      .run(id, pilot, JSON.stringify({ startId: '7', cls: 'PG', durationSec: s ? s.dur : 3600, distanceKm: km, glider }));
    if (s) db.raw.prepare(`INSERT INTO ext_track_stats (owner, id, v, data, at) VALUES ('eier', ?, 1, ?, 0)`).run(id, JSON.stringify(s));
    return id.slice(3);
  };
  const ok = (maxAlt, xc, dur, more = {}) => ({ dur, maxAlt, speed: 15, climb: 4, nTh: 5, xc: { km: xc }, ga: [[36.4, 120, 1.1], [44.6, 60, 1.8]], ...more });
  const high = add('fl-1', 'Ozone Zeolite 2', 40, ok(2400, 40, 7200)); // 20 km/t
  const fast = add('fl-1', 'Ozone Zeolite 2', 60, ok(1800, 60, 5400)); // 40 km/t
  add('fl-1', 'Ozone Zeolite 2', 5, ok(9500, 5, 3600)); // høyden er feil i sporet
  add('fl-1', 'Ozone Zeolite 2', 90, ok(1500, 90, 3600, { speed: 40 })); // bil eller fly
  add('fl-1', 'Ozone Zeolite 2', 30, ok(1500, 30, 2000, { nTh: 0 })); // høyden teller, farten ikke (ingen termikk)
  add('fl-1', 'Ozone Zeolite 2', 0); // uten spor: bare antall og tid
  add('fl-2', 'Ozone Zeolite 2', 20, ok(3000, 20, 3600));
  await refreshSums(db, 'eier');
  assert.equal(JSON.parse(db.raw.prepare(`SELECT sums FROM ext_pilots WHERE id = 'fl-1'`).get().sums).gv, 0, 'vingene regnes ikke ut i refreshSums');
  await fillGliders(db);
  const g = JSON.parse(db.raw.prepare(`SELECT json_extract(sums, '$.g') AS g FROM ext_pilots WHERE id = 'fl-1'`).get().g)['ozone zeolite 2'];
  assert.deepEqual(g.slice(11), [2400, 'fl-' + high, 40, 'fl-' + fast, 4, { 36: 480, 44: 240 }, 4, 8]);
  assert.equal(g[0], 6);

  const h = { json: (b, s = 200) => ({ status: s, body: b }), err: (s, e) => ({ status: s, body: { error: e } }), readBody: async (r) => r.body };
  const env = { DB: db, TRACKS: {} };
  const call = (path) => extRoutes(path.split('?')[0], 'GET', {}, env, new URL('http://x/api' + path), { id: 'eier' }, h, false, { db, moving: false });
  const all = (await call('/ext/wings')).body.wings.find((w) => w.id === 'ozone.zeolite-2');
  assert.deepEqual([all.alt, all.altTrip, all.holders.alt.id, all.fast, all.fastTrip, all.holders.fast.id, all.maxKm, all.holders.km.id, all.tracks],
    [3000, String(+high + 6), 'fl-2', 40, fast, 'fl-1', 90, 'fl-1', 5]);
  const club = await call('/ext/wings?club=11');
  assert.equal(club.body.club, '11');
  const z = club.body.wings.find((w) => w.id === 'ozone.zeolite-2');
  assert.deepEqual([z.pilots, z.alt, z.holders.alt.id], [1, 2400, 'fl-1']);
  assert.deepEqual(club.body.clubs.map((c) => c.id).sort(), ['11', '12']);
  const one = (await call('/ext/wings/ozone.zeolite-2')).body.pilots.find((p) => p.id === 'fl-1');
  assert.deepEqual([one.alt, one.altTrip, one.fast, one.fastTrip, one.tracks], [2400, high, 40, fast, 4]);
  // Fart gjennom lufta for modellen: fl-1 har fire brukbare spor, fl-2 ett
  const sp = (await call('/ext/wings/ozone.zeolite-2')).body.speeds;
  assert.deepEqual([sp.flights, sp.glides, sp.pilots, sp.trim, sp.speedShare, sp.speedAvg], [5, 10, 2, 36, 33, 44]);
});

test('anslaget av trimfart og speed: toppen i fordelingen, og glid langt over den er trolig med speed', async () => {
  const { airSpeedSummary } = await import('../../src/wings.js');
  const a = airSpeedSummary({ 30: 100, 34: 900, 36: 1200, 38: 800, 40: 300, 46: 400, 50: 200 }, 12, 80);
  assert.equal(a.trim, 36);
  assert.deepEqual([a.p25, a.p50, a.p75], [34, 36, 38]);
  assert.equal(a.speedShare, Math.round((600 / 3900) * 100));
  assert.equal(a.speedAvg, Math.round((46 * 400 + 50 * 200) / 600));
  assert.deepEqual([a.flights, a.glides], [12, 80]);
  assert.equal(airSpeedSummary({}).trim, null);
  assert.equal(airSpeedSummary({ x: 5, '-4': 3 }).sec, 0);
});

test('hangglidere står som hangglider, og Icaro 2000 blandes ikke med Icaro', () => {
  for (const [t, id] of [['moyes litespeed rx 3,5', 'moyes.litespeed-rx'], ['wills wing u2', 'wills-wing.u2'], ['icaro 2000 laminar', 'icaro-2000.laminar'], ['icaro nikita 4', 'icaro.nikita-4']]) {
    assert.equal(matchGlider(t).id, id, t);
  }
  const { models } = parseRegister();
  assert.equal(models.find((m) => m.id === 'moyes.litesport').kind, 'HG');
});

test('tekster som ikke sier hvilken vinge, og skrivemåter, samles', () => {
  for (const t of ['skolevinge', 'Skole vinge', 'elevskjerm', 'school wing', 'tandem', 'unknown', 'nn', 'l']) assert.equal(matchGlider(t).why, 'generell', t);
  for (const t of ['ozone', 'Gradient', 'swing rød', 'UP M', 'sup air']) assert.equal(matchGlider(t).why, 'merke', t);
  assert.equal(matchGlider('ozone skolevinge test').why, 'ukjent');
  for (const [t, id] of [
    ['ozone russsssh six', 'ozone.rush-6'], ['ozone alpna3', 'ozone.alpina-3'], ['ozone mantram2', 'ozone.mantra-2'], ['skywalk teqila 2', 'skywalk.tequila-2'],
    ['advance oxa2 24', 'advance.omega-xalps-2'], ['ozone r3x 11', 'ozone.rapido-3-x'], ['ozone zero 2 15', 'ozone.zero-2'], ['gin boom12', 'gin.boomerang-12'],
    ['icaro piuma 186 l', 'icaro-2000.piuma'], ['icaro falco', 'icaro.falco'], ['moyes litespeed 5', 'moyes.litespeed'], ['wills wing t2c-154', 'wills-wing.t2c'],
    ['topless ii', 'la-mouette.topless-2'], ['paramania revolution 26', 'paramania.revo'], ['sky paragliders appollo 2', 'sky.apollo-2'],
  ]) assert.equal(matchGlider(t).id, id, t);
});
