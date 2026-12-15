import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStartList, parseClubList } from '../../src/extsync.js';

// Oppdiktet utdrag av startstedssiden i samme form som kilden: datorad, så turer med pilot, klubb og vinge
const row = (time, uid, trip, name, club, glider, dur, km, track = true) => `<tr>
  <td width="35" bgcolor="white">${time}<br></td>
  <td width="45" bgcolor="white" align="right"><a href="?l=1&amp;a=34&amp;user_id=${uid}&amp;trip_id=${trip}">${track ? '<img border="0" src="yi.html?h7=k9r">' : ''}<img border="1" src="yi.html?h7=e3u" height="25" alt="View trip"></a></td>
  <td width="450" bgcolor="white"><a href="?l=1&amp;a=28&amp;user_id=${uid}">${name}</a> &nbsp; - &nbsp; <a href="?l=1&amp;a=43&amp;country_id=160&amp;club_id=8">${club}</a> - <a href="?l=1&amp;a=48&amp;country_id=160">Norway</a><br>${glider}</td>
  <td width="35" bgcolor="white" align="right">${dur}</td>
  <td width="50" bgcolor="white" align="right">${km} km</td>
  <td width="100" bgcolor="white">kommentar</td>
  </tr>`;
const html = `<html><head><title>International Flightlog - Takeoffs - Norway - Testheia - Flights</title></head><body><table>
<tr><td><a href="https://flightlog.org/fl.html?l=2&a=42&country_id=160&start_id=1">English</a></td></tr>
<tr><td bgcolor="white" colspan="6"><b>2026-07-10</b></td></tr>
${row('16:29', '111', '9004', 'Per Hansen', 'Klubb B', 'Vinge B', '01:48', '11.7')}
<tr><td bgcolor="white" colspan="6"><b>2026-06-30</b></td></tr>
${row('14:26', '101', '9003', 'Ola Nordmann', 'Klubb A', 'Vinge A', '01:26', '10.1')}
${row('12:02', '100', '9002', 'Eier Eiersen', 'Klubb E', 'Vinge E', '06:04', '114.4')}
${row('11:28', '222', '9001', 'Kari Nordmann', 'Klubb C', 'Vinge C', '00:26 / 2', '0', false)}
</table></body></html>`;

test('startstedssiden gir bare turene på de valgte datoene, med startsted fra forespørselen', () => {
  const r = parseStartList(html, '1', '160', ['2026-06-30']);
  assert.equal(r.rows, 4);
  assert.deepEqual(r.flights.map((f) => f.tripId), ['9003', '9002', '9001']);
  const m = r.flights[0];
  assert.equal(m.pilotExtId, '101');
  assert.equal(m.date, '2026-06-30');
  assert.equal(m.time, '14:26');
  assert.equal(m.glider, 'Vinge A');
  assert.equal(m.durationSec, 86 * 60);
  assert.equal(m.distanceKm, 10.1);
  assert.equal(m.hasTrack, true);
  assert.equal(m.startId, '1');
  assert.equal(m.countryId, '160');
  assert.equal(m.takeoff, 'Testheia');
  assert.equal(r.flights[2].hasTrack, false);
  assert.equal(r.flights[2].starts, 2);
});

test('pilotene får klubben sin fra startstedssiden', () => {
  const r = parseStartList(html, '1', '160', ['2026-06-30']);
  assert.deepEqual(r.pilots.find((p) => p.extId === '101'), { extId: '101', name: 'Ola Nordmann', club: 'Klubb A', flClub: '8' });
  assert.equal(r.pilots.some((p) => p.extId === '111'), false); // fløy en annen dag
});

test('klubbens turliste tolkes som før', () => {
  const r = parseClubList(html);
  assert.equal(r.flights.length, 4);
  assert.equal(r.flights[0].date, '2026-07-10');
});

// D1 på node:sqlite: prepare/bind/all/run/batch, nok for importExt
import { DatabaseSync } from 'node:sqlite';
import { importExt } from '../../src/ext.js';
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE ext_pilots (id TEXT NOT NULL, owner TEXT NOT NULL, source TEXT NOT NULL, ext_id TEXT NOT NULL, name TEXT, club TEXT,
      hidden INTEGER DEFAULT 0, linked_user TEXT, first_seen INTEGER, updated_at INTEGER, full_at INTEGER, merged_into TEXT, scope TEXT, fl_club TEXT, PRIMARY KEY (owner, id));
    CREATE TABLE ext_flights (id TEXT NOT NULL, owner TEXT NOT NULL, pilot_id TEXT NOT NULL, date TEXT, time TEXT, data TEXT NOT NULL,
      has_track INTEGER DEFAULT 0, track_saved INTEGER DEFAULT 0, updated_at INTEGER, PRIMARY KEY (owner, id));
    CREATE TABLE ext_blocked (owner TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (owner, id));`);
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }), run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => db.prepare(x.sql).run(...x.a)), raw: db };
}

test('piloter utenfor klubben får scope start, og blir klubbpiloter hvis de dukker opp i klubben', async () => {
  const db = fakeD1();
  const r = parseStartList(html, '1', '160', ['2026-06-30']);
  await importExt(db, 'eier', [{ extId: '101', name: 'Klubbpilot', club: 'Klubb E' }], [], null); // finnes fra før som klubbpilot
  await importExt(db, 'eier', r.pilots, r.flights, 'start');
  const p = (id) => db.raw.prepare('SELECT scope, club FROM ext_pilots WHERE id = ?').get('fl-' + id);
  assert.equal(p('101').scope, null); // klubbpiloten forblir klubbpilot
  assert.equal(p('101').club, 'Klubb E'); // og beholder klubben sin
  assert.equal(p('222').scope, 'start');
  assert.equal(p('222').club, 'Klubb C');
  assert.equal(db.raw.prepare('SELECT count(*) n FROM ext_flights').get().n, 3);
  await importExt(db, 'eier', [{ extId: '222', name: 'Kari Nordmann', club: 'Klubb E' }], [], null);
  assert.equal(p('222').scope, null);
});

// Hver kjøring sender årets og fjorårets turlister på nytt. Bare nye og endrede turer skrives, og første punkt i sporet
// (p0) blir med, så det ikke må leses fra R2 igjen.
test('samme side to ganger skriver ingenting, og første punkt i sporet blir med når turen endres', async () => {
  const db = fakeD1();
  const r = parseClubList(html);
  assert.equal(await importExt(db, 'eier', r.pilots, r.flights), 4);
  const row = (id) => ({ ...db.raw.prepare('SELECT date, time, data, updated_at FROM ext_flights WHERE id = ?').get('fl-' + id) });
  const pilot = () => ({ ...db.raw.prepare(`SELECT name, club, updated_at FROM ext_pilots WHERE id = 'fl-101'`).get() });
  // Sporet er lagret, med første punkt
  db.raw.exec(`UPDATE ext_flights SET track_saved = 1, data = json_set(data, '$.p0', json('[68.5,16.5]')), updated_at = 1 WHERE id = 'fl-9003'`);
  db.raw.exec(`UPDATE ext_pilots SET updated_at = 1`);
  const before = row('9003');
  assert.equal(await importExt(db, 'eier', r.pilots, r.flights), 0);
  assert.deepEqual(row('9003'), before);
  assert.equal(pilot().updated_at, 1); // piloten er heller ikke skrevet på nytt

  // Turen endres hos flightlog (ny vinge): data erstattes, men første punkt beholdes
  const changed = r.flights.map((f) => (f.tripId === '9003' ? { ...f, glider: 'Ny vinge' } : f));
  assert.equal(await importExt(db, 'eier', r.pilots, changed), 1);
  const d = JSON.parse(row('9003').data);
  assert.equal(d.glider, 'Ny vinge');
  assert.deepEqual(d.p0, [68.5, 16.5]);
  assert.equal(await importExt(db, 'eier', r.pilots, changed), 0);

  // Dato hentet fra sporet beholdes når flightlog fortsatt mangler dagen, og da er turen uendret
  db.raw.exec(`UPDATE ext_flights SET date = '2026-07-10', time = '16:29', data = json_set(data, '$.date', '2026-07-10', '$.flDate', '2026-07-00', '$.dateFrom', 'spor') WHERE id = 'fl-9004'`);
  const noDay = changed.map((f) => (f.tripId === '9004' ? { ...f, date: '2026-07-00', time: '' } : f));
  assert.equal(await importExt(db, 'eier', r.pilots, noDay), 0);
  assert.equal(row('9004').date, '2026-07-10');
  // Får turen dato hos flightlog, gjelder den
  assert.equal(await importExt(db, 'eier', r.pilots, noDay.map((f) => (f.tripId === '9004' ? { ...f, date: '2026-07-11' } : f))), 1);
  assert.equal(row('9004').date, '2026-07-11');

  // Ny klubb på piloten gjelder fortsatt
  assert.equal(await importExt(db, 'eier', [{ extId: '101', name: 'Ola Nordmann', club: 'Klubb Ny' }], []), 0);
  assert.equal(pilot().club, 'Klubb Ny');
  assert.ok(pilot().updated_at > 1);
});

// ---------- Flere klubber ----------
import { syncSchema, syncRoutes, parseClubCatalogue } from '../../src/extsync.js';
import { extSchema, extRoutes } from '../../src/ext.js';
import { nlfMatch } from '../../src/club.js';

// Oppdiktet klubbliste i samme form som kilden: lenker skrevet med ' og med ", og en nedlagt klubb
const catalogue = `<html><head><title>International Flightlog - Pilots/Clubs - Norway</title></head><body><table>
<tr><td><a href='https://flightlog.org/fl.html?l=2&a=25&country_id=160'>norwegian</a></td></tr>
<tr><td bgcolor='white'><a href='https://flightlog.org/fl.html?l=1&country_id=160&a=26&club_id=20'>Klubb Nord</a></td><td bgcolor='white'>122</a></td></tr>
<tr><td bgcolor="white"><a href="https://flightlog.org/fl.html?l=1&amp;country_id=160&amp;a=26&amp;club_id=7">Klubb Sør</a></td><td bgcolor="white">5</td></tr>
<tr><td bgcolor='white'><a href='https://flightlog.org/fl.html?l=1&country_id=160&a=26&club_id=99'>Øø - Nedlagt klubb</a></td><td bgcolor='white'>0</td></tr>
</table></body></html>`;
const clubPage = (name, pilots) => `<html><head><title>International Flightlog - Pilots/Clubs - Norway - ${name}</title></head><body><table>
${pilots.map(([uid, n]) => `<tr><td><a href='?l=1&a=28&user_id=${uid}'>${n}</a></td></tr>`).join('\n')}</table></body></html>`;

test('klubblista gir id, navn og antall piloter, uten nedlagte klubber', () => {
  assert.deepEqual(parseClubCatalogue(catalogue, '160'), [
    { id: '20', countryId: '160', name: 'Klubb Nord', members: 122 },
    { id: '7', countryId: '160', name: 'Klubb Sør', members: 5 },
  ]);
});

test('klubbene knyttes til NLF-lista på navnet, eller på stedet når det er entydig', () => {
  assert.equal(nlfMatch('Bodø Hang- og Paraglider Klubb')?.id, 27314); // samme navn, annen skrivemåte
  assert.equal(nlfMatch('Narvik Hang- og Paragliderklubb', ['Narvik Hang- og Paragliderklubb'])?.id, 27406); // bare én klubb på stedet
  assert.equal(nlfMatch('Narvik Paragliderlag', ['Narvik Paragliderlag', 'Narvik Hanggliderlag']), null); // to klubber på stedet i den andre lista
  assert.equal(nlfMatch('Testby Paragliderklubb'), null);
});

// D1 i minnet med first(), og tabellene laget av de ekte skjemafunksjonene
function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => db.prepare(x.sql).run(...x.a)), raw: db };
}
const h = { json: (o) => o, err: (status, message) => ({ status, message }), readBody: async (req) => req.body };
const me = { id: 'eier' };

test('fra én klubb til flere: klubben og pilotene fra før får plass i klubblista', async () => {
  const db = memD1(), env = { DB: db };
  await extSchema(db); await syncSchema(db);
  // Slik det var med én klubb: valget i ext_sync, og klubbpiloter uten klubb
  db.raw.exec(`INSERT INTO ext_sync (owner, club_id, country_id, club_name) VALUES ('eier', '20', '160', 'Klubb Nord');
    INSERT INTO ext_pilots (id, owner, source, ext_id, name, club) VALUES ('fl-201', 'eier', 'flightlog', '201', 'Ola Nord', 'Klubb Nord');
    INSERT INTO ext_pilots (id, owner, source, ext_id, name, club, scope) VALUES ('fl-202', 'eier', 'flightlog', '202', 'Kari Start', 'Klubb Sør', 'start');`);
  await syncSchema(db); // neste oppstart
  await syncSchema(db); // og en til: ingenting skjer to ganger
  const p = (id) => ({ ...db.raw.prepare('SELECT fl_club, scope FROM ext_pilots WHERE id = ?').get(id) }); // node:sqlite gir objekter uten prototype
  assert.equal(p('fl-201').fl_club, '20');
  assert.equal(p('fl-202').fl_club, null); // startpiloten har bare klubbnavnet ennå
  let sync = (await syncRoutes('/ext/sync', 'GET', null, env, me, h)).sync;
  assert.deepEqual(sync.clubs.map((c) => [c.id, c.harvest, c.pilots]), [['20', true, 1]]);

  // Klubblista: begge klubbene, og startpiloten får klubben sin ut fra navnet
  assert.deepEqual(await syncRoutes('/ext/sync/page', 'POST', { body: { kind: 'clubs', countryId: '160', html: catalogue } }, env, me, h), { clubs: 2 });
  assert.equal(p('fl-202').fl_club, '7');
  sync = (await syncRoutes('/ext/sync', 'GET', null, env, me, h)).sync;
  assert.deepEqual(sync.clubs.map((c) => [c.id, c.name, c.members, c.harvest, c.short]), [['20', 'Klubb Nord', 122, true, 'KN'], ['7', 'Klubb Sør', 5, false, 'KS']]);

  // Velg en klubb til. En ukjent klubb kan ikke velges.
  const clubs = (await syncRoutes('/ext/sync/clubs/7', 'PUT', { body: { harvest: true } }, env, me, h)).clubs;
  assert.deepEqual(clubs.filter((c) => c.harvest).map((c) => c.id), ['20', '7']);
  assert.equal((await syncRoutes('/ext/sync/clubs/12345', 'PUT', { body: { harvest: true } }, env, me, h)).status, 404);

  // Sidene til en klubb må si hvilken klubb de gjelder
  assert.equal((await syncRoutes('/ext/sync/page', 'POST', { body: { kind: 'club', html: clubPage('Klubb Sør', []) } }, env, me, h)).status, 400);
  const r = await syncRoutes('/ext/sync/page', 'POST', { body: { kind: 'club', club: '7', html: clubPage('Klubb Sør', [['301', 'Per Sør'], ['202', 'Kari Start']]) } }, env, me, h);
  assert.deepEqual(r.pilots, ['301', '202']);
  assert.deepEqual(p('fl-301'), { fl_club: '7', scope: null });
  assert.deepEqual(p('fl-202'), { fl_club: '7', scope: null }); // startpiloten er nå klubbpilot

  // En klubbpilot som dukker opp på et startsted med en annen klubb, beholder klubben sin
  await syncRoutes('/ext/sync/page', 'POST', { body: { kind: 'start', startId: '1', countryId: '160', dates: ['2026-06-30'], html } }, env, me, h);
  assert.deepEqual(p('fl-222'), { fl_club: '8', scope: 'start' }); // ny pilot fra startstedet, med klubben fra siden
  await syncRoutes('/ext/sync/page', 'POST', { body: { kind: 'club', club: '20', html: clubPage('Klubb Nord', [['101', 'Ola Nordmann']]) } }, env, me, h);
  await syncRoutes('/ext/sync/page', 'POST', { body: { kind: 'start', startId: '1', countryId: '160', dates: ['2026-06-30'], html } }, env, me, h);
  assert.deepEqual(p('fl-101'), { fl_club: '20', scope: null });

  // Ferdig: tidspunktet lagres for klubbene som ble hentet
  await syncRoutes('/ext/sync/done', 'POST', { body: { clubs: ['7'] } }, env, me, h);
  const last = Object.fromEntries(db.raw.prepare('SELECT id, last_run FROM ext_clubs').all().map((x) => [x.id, x.last_run]));
  assert.ok(last['7'] > 0);

  // Pilotene i én klubb, med kortnavnet
  const url = new URL('https://flylogg.test/api/ext/pilots?club=7');
  const pl = (await extRoutes('/ext/pilots', 'GET', null, env, url, me, h)).pilots;
  assert.deepEqual(pl.map((x) => [x.extId, x.club.short]).sort(), [['202', 'KS'], ['301', 'KS']]);
});

// Startstedene til klubbturene: ett felles oppslag per startsted, uansett hvor mange piloter som har fløyet der
import { flSchema } from '../../src/flsites.js';
test('startsteder som mangler, slås opp én gang, og de uten koordinater vises som avvik', async () => {
  const db = memD1(), env = { DB: db };
  await extSchema(db); await syncSchema(db); await flSchema(db);
  const fl = (id, pilot, sid, track = 0) => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, data, has_track, track_saved) VALUES (?, 'eier', ?, '2026-06-30', ?, ?, ?)`)
    .run(id, pilot, JSON.stringify({ startId: sid, countryId: '160', takeoff: 'Testheia ' + sid }), track, track);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'flightlog', '1', 'Ola Test'), ('fl-2', 'eier', 'flightlog', '2', 'Kari Test');
    INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon) VALUES ('s10', '10', '160', 'Kjent', 68.1, 16.1);`);
  fl('fl-t1', 'fl-1', '10'); fl('fl-t2', 'fl-1', '20'); fl('fl-t3', 'fl-2', '20', 1); fl('fl-t4', 'fl-2', 30);
  const missing = async () => (await extRoutes('/ext/missing-sites', 'GET', null, env, null, me, h)).sites;
  assert.deepEqual((await missing()).map((s) => [s.startId, s.countryId, s.name]).sort(), [['20', '160', 'Testheia 20'], ['30', '160', 'Testheia 30']]);

  // Med koordinater: én rad i flystedsdatabasen. Uten: én rad i fl_nocoord. Ingen av dem spørres etter igjen.
  assert.deepEqual(await extRoutes('/ext/sites/20', 'PUT', { body: { countryId: '160', name: 'Testheia 20', lat: null, lon: null } }, env, null, me, h), { ok: true, coords: false });
  assert.deepEqual(await extRoutes('/ext/sites/30', 'PUT', { body: { countryId: '160', name: 'Testheia 30', lat: 68.2, lon: 16.2, ele: 640 } }, env, null, me, h), { ok: true, coords: true });
  assert.deepEqual(await missing(), []);
  assert.equal(db.raw.prepare(`SELECT COUNT(*) AS n FROM fl_sites WHERE start_id = '30'`).get().n, 1);
  assert.equal((await extRoutes('/ext/sites/40', 'PUT', { body: { lat: 1, lon: 1 } }, env, null, me, h)).status, 400);

  const issues = await extRoutes('/ext/issues', 'GET', null, env, null, me, h);
  assert.deepEqual(issues.nocoord.map((s) => [s.startId, s.flights, s.pilots, s.tracks]), [['20', 2, 2, 1]]);

  // Får startstedet koordinater senere, forsvinner avviket
  await extRoutes('/ext/sites/20', 'PUT', { body: { countryId: '160', name: 'Testheia 20', lat: 68.3, lon: 16.3 } }, env, null, me, h);
  assert.deepEqual((await extRoutes('/ext/issues', 'GET', null, env, null, me, h)).nocoord, []);
});

// Startstedets posisjon fra første punkt i sporene, når flightlog ikke har koordinater
import { firstPoint, siteFromPoints, saveExtTrack } from '../../src/ext.js';
test('første punkt i et spor, og startstedet som medianen uten spor langt unna', () => {
  assert.deepEqual(firstPoint('<kml><LineString><coordinates>\n 16.123456,68.654321,640 16.2,68.7,700</coordinates></LineString></kml>'), [68.65432, 16.12346]);
  assert.deepEqual(firstPoint('<gx:Track><gx:coord>16.5 68.5 600</gx:coord></gx:Track>'), [68.5, 16.5]);
  assert.equal(firstPoint('<kml></kml>'), null);
  assert.equal(firstPoint('<coordinates>0,0,0</coordinates>'), null);
  // Tre spor starter på toppen, ett ble startet i lufta 10 km unna
  const s = siteFromPoints([[68.5001, 16.5], [68.5, 16.5003], [68.4999, 16.4999], [68.59, 16.5]]);
  assert.equal(s.n, 3);
  assert.ok(Math.abs(s.lat - 68.5) < 0.0005 && Math.abs(s.lon - 16.5) < 0.0005);
  assert.equal(siteFromPoints([]), null);
});

test('startsteder uten koordinater får posisjon fra sporene, også fra spor lagret før', async () => {
  const db = memD1(), store = new Map();
  const env = { DB: db, TRACKS: { put: async (k, v) => { store.set(k, v); }, get: async (k) => (store.has(k) ? { text: async () => store.get(k) } : null) } };
  await extSchema(db); await syncSchema(db); await flSchema(db);
  const kml = (lat, lon) => `<kml><coordinates>${lon},${lat},600 ${lon + 0.01},${lat},700</coordinates></kml>`;
  const fl = (id, sid) => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, data, has_track) VALUES (?, 'eier', 'fl-1', '2026-06-30', ?, 1)`)
    .run(id, JSON.stringify({ startId: sid, countryId: '160', takeoff: 'Testheia ' + sid }));
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'flightlog', '1', 'Ola Test')`);
  fl('fl-51', '50'); fl('fl-52', '50'); fl('fl-61', '60');
  // Et spor lagret før startstedet ble slått opp (som før denne endringen: uten første punkt)
  store.set('x/eier/51', kml(68.5, 16.5));
  db.raw.exec(`UPDATE ext_flights SET track_saved = 1 WHERE id = 'fl-51'`);
  await saveExtTrack(env, 'eier', '52', kml(68.5002, 16.5002));
  await extRoutes('/ext/sites/50', 'PUT', { body: { countryId: '160', name: 'Testheia 50' } }, env, null, me, h);
  await extRoutes('/ext/sites/60', 'PUT', { body: { countryId: '160', name: 'Testheia 60' } }, env, null, me, h);
  const r = await extRoutes('/ext/sites/estimate', 'POST', { body: {} }, env, null, me, h);
  assert.deepEqual([r.read, r.left, r.estimated], [1, false, 1]);
  const nc = (await extRoutes('/ext/issues', 'GET', null, env, null, me, h)).nocoord;
  const s50 = nc.find((s) => s.startId === '50');
  assert.equal(s50.fromTracks, 2);
  assert.ok(Math.abs(s50.lat - 68.5001) < 0.0002);
  assert.equal(nc.find((s) => s.startId === '60').lat, null); // ingen spor derfra
  // «I lufta samtidig» bruker anslaget
  const t = await extRoutes('/ext/times', 'GET', null, env, new URL('https://flylogg.test/api/ext/times'), me, h);
  assert.ok(Math.abs(t.sites['50'][0] - 68.5001) < 0.0002);
});

test('flystedene til klubbpilotene: per startsted, filtrert på klubb eller pilot, med posisjon', async () => {
  const db = memD1(), env = { DB: db };
  await extSchema(db); await syncSchema(db); await flSchema(db);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, fl_club) VALUES ('fl-1', 'eier', 'flightlog', '1', 'Ola Test', '7'), ('fl-2', 'eier', 'flightlog', '2', 'Kari Test', '8');
    INSERT INTO ext_pilots (id, owner, source, ext_id, name, fl_club, hidden) VALUES ('fl-3', 'eier', 'flightlog', '3', 'Skjult Test', '7', 1);
    INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon) VALUES ('s10', '10', '160', 'Testheia', 68.1, 16.1);
    INSERT INTO fl_nocoord (start_id, country_id, name, lat, lon, n) VALUES ('20', '160', 'Prøvefjell', 68.2, 16.2, 2);`);
  const fl = (id, pilot, sid, date, starts = 1) => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, data) VALUES (?, 'eier', ?, ?, ?)`)
    .run(id, pilot, date, JSON.stringify({ startId: sid, countryId: '160', takeoff: sid === '10' ? 'Testheia' : sid === '20' ? 'Prøvefjell' : 'Ukjent topp', starts, durationSec: 600 }));
  fl('fl-a', 'fl-1', '10', '2025-06-01', 2); fl('fl-b', 'fl-2', '10', '2026-07-01'); fl('fl-c', 'fl-1', '20', '2026-08-01'); fl('fl-d', 'fl-2', '30', '0000-00-00'); fl('fl-e', 'fl-3', '10', '2026-09-01');
  const stats = async (q) => (await extRoutes('/ext/site-stats', 'GET', null, env, new URL('https://flylogg.test/api/ext/site-stats?' + new URLSearchParams(q)), me, h)).sites
    .map((s) => [s.startId, s.starts, s.pilots, s.last, s.lat, s.fromTracks]).sort();
  // Alle synlige: den skjulte piloten er ikke med, startstedet uten posisjon har lat null, og en tur uten dato gir ingen «sist»
  assert.deepEqual(await stats({}), [['10', 3, 2, '2026-07-01', 68.1, false], ['20', 1, 1, '2026-08-01', 68.2, true], ['30', 1, 1, null, null, false]]);
  assert.deepEqual(await stats({ club: '7' }), [['10', 2, 1, '2025-06-01', 68.1, false], ['20', 1, 1, '2026-08-01', 68.2, true]]);
  // Én pilot vises også når piloten er skjult
  assert.deepEqual(await stats({ pilot: 'fl-3' }), [['10', 1, 1, '2026-09-01', 68.1, false]]);
  // Ett år for én klubb: bare turene det året
  assert.deepEqual(await stats({ club: '7', year: '2026' }), [['20', 1, 1, '2026-08-01', 68.2, true]]);
  assert.deepEqual(await stats({ club: '7', year: '2025' }), [['10', 2, 1, '2025-06-01', 68.1, false]]);
  assert.deepEqual(await stats({ year: '2024' }), []);
});

test('en klubbpilots turer kan gis til brukeren som kopi, og bare den brukeren ser dem', async () => {
  const db = memD1(), store = new Map();
  const env = { DB: db, TRACKS: { put: async (k, v) => { store.set(k, v); }, get: async (k) => (store.has(k) ? { text: async () => store.get(k) } : null) } };
  await extSchema(db); await syncSchema(db);
  db.raw.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, full_name TEXT, club TEXT, provider TEXT, created_at INTEGER);
    CREATE TABLE access_invites (email_hash TEXT PRIMARY KEY, name TEXT NOT NULL, club TEXT, hint TEXT, created_at INTEGER);
    CREATE TABLE user_emails (email_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER);
    INSERT INTO users (id, full_name) VALUES ('eier', 'Eier Eiersen'), ('ny', 'Ny Pilot'), ('annen', 'Annen Bruker');
    INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'flightlog', '1', 'Ny Pilot'), ('fl-2', 'eier', 'flightlog', '2', 'Kari Test');
    INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved) VALUES
      ('fl-11', 'eier', 'fl-1', '2026-06-01', '12:00', '{"tripId":"11","durationSec":600,"p0":[68,16]}', 1, 1),
      ('fl-12', 'eier', 'fl-1', '2026-06-02', '13:00', '{"tripId":"12","durationSec":300}', 0, 0),
      ('fl-21', 'eier', 'fl-2', '2026-06-01', '12:10', '{"tripId":"21"}', 1, 1);`);
  store.set('x/eier/11', '<kml>11</kml>'); store.set('x/eier/21', '<kml>21</kml>');
  const link = (who, owner, body) => extRoutes('/ext/pilots/fl-1/link', 'PUT', { body }, env, null, who, h, owner);
  assert.equal((await link({ id: 'annen' }, false, { user: 'ny' })).status, 403); // bare eieren av siden
  assert.equal((await link(me, true, { user: 'finnes-ikke' })).status, 400);
  assert.equal((await link(me, true, { user: 'eier' })).status, 400);
  assert.deepEqual(await link(me, true, { user: 'ny' }), { ok: true });

  const shared = (who) => extRoutes('/ext/shared', 'GET', null, env, null, who, h);
  const s = (await shared({ id: 'ny' })).shares;
  assert.equal(s.length, 1);
  assert.equal(s[0].fromName, 'Eier Eiersen');
  assert.equal(s[0].pilotId, 'fl-1');
  assert.deepEqual(s[0].flights.map((f) => [f.tripId, f.date, f.time, f.hasTrack, f.p0]), [['11', '2026-06-01', '12:00', true, undefined], ['12', '2026-06-02', '13:00', false, undefined]]);
  assert.deepEqual((await shared({ id: 'annen' })).shares, []);

  const tracks = async (who, ids) => (await (await extRoutes('/ext/shared/tracks', 'GET', null, env, new URL(`https://flylogg.test/api/ext/shared/tracks?from=eier&ids=${ids}`), who, h)).text());
  assert.equal(await tracks({ id: 'ny' }, '11,21'), '11\n<kml>11</kml>\0'); // ikke sporet til en annen pilot
  assert.equal(await tracks({ id: 'annen' }, '11'), '');

  // Kopien endrer ikke eierens data, og kan tas tilbake
  assert.equal(db.raw.prepare('SELECT count(*) n FROM ext_flights WHERE owner = ?').get('eier').n, 3);
  await link(me, true, { user: null });
  assert.deepEqual((await shared({ id: 'ny' })).shares, []);
});

test('turene kan gis til en tilgang før personen har logget inn, og følger med ved første innlogging', async () => {
  const db = memD1(), env = { DB: db, TRACKS: { get: async () => null } };
  await extSchema(db); await syncSchema(db);
  const hash = 'a'.repeat(64);
  db.raw.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, full_name TEXT, club TEXT, provider TEXT, created_at INTEGER);
    CREATE TABLE access_invites (email_hash TEXT PRIMARY KEY, name TEXT NOT NULL, club TEXT, hint TEXT, created_at INTEGER);
    CREATE TABLE user_emails (email_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER);
    INSERT INTO users (id, full_name) VALUES ('eier', 'Eier Eiersen');
    INSERT INTO access_invites (email_hash, name) VALUES ('${hash}', 'Ny Pilot');
    INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'flightlog', '1', 'Ny Pilot');
    INSERT INTO ext_flights (id, owner, pilot_id, date, data) VALUES ('fl-11', 'eier', 'fl-1', '2026-06-01', '{"tripId":"11"}');`);
  const link = (user) => extRoutes('/ext/pilots/fl-1/link', 'PUT', { body: { user } }, env, null, me, h, true);
  assert.equal((await link('inv:' + 'b'.repeat(64))).status, 400);
  assert.deepEqual(await link('inv:' + hash), { ok: true });
  const shared = async () => (await extRoutes('/ext/shared', 'GET', null, env, null, { id: 'ny' }, h)).shares;
  assert.deepEqual(await shared(), []); // ikke logget inn ennå
  db.raw.exec(`INSERT INTO users (id, full_name) VALUES ('ny', 'Ny Pilot'); INSERT INTO user_emails (email_hash, user_id) VALUES ('${hash}', 'ny');`);
  assert.equal((await shared()).length, 1);
  // Etter innloggingen lagres brukeren i stedet for tilgangen
  await link('inv:' + hash);
  assert.equal(db.raw.prepare('SELECT linked_user FROM ext_pilots WHERE id = ?').get('fl-1').linked_user, 'ny');
});
