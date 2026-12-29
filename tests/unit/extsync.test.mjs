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
const html = `<html><head><title>Turkilde - Takeoffs - Norway - Testheia - Flights</title></head><body><table>
<tr><td><a href="https://kilde.example.invalid/side?l=2&a=42&country_id=160&start_id=1">English</a></td></tr>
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
      hidden INTEGER DEFAULT 0, linked_user TEXT, first_seen INTEGER, updated_at INTEGER, full_at INTEGER, merged_into TEXT, scope TEXT, fl_club TEXT, sums TEXT, stale INTEGER, PRIMARY KEY (owner, id));
    CREATE TABLE ext_flights (id TEXT NOT NULL, owner TEXT NOT NULL, pilot_id TEXT NOT NULL, date TEXT, time TEXT, data TEXT NOT NULL,
      has_track INTEGER DEFAULT 0, track_saved INTEGER DEFAULT 0, updated_at INTEGER, PRIMARY KEY (owner, id));
    CREATE TABLE ext_blocked (owner TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (owner, id));
    CREATE TABLE ext_pilot_clubs (owner TEXT NOT NULL, pilot_id TEXT NOT NULL, club_id TEXT NOT NULL, seen INTEGER, PRIMARY KEY (owner, pilot_id, club_id)) WITHOUT ROWID;`);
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

// En pilot kan være med i flere klubber, også i et annet land. Første klubb står på piloten, og hver klubb lagres for seg.
// Neste kjøring skriver ingenting: klubben på piloten byttes ikke fram og tilbake.
test('en pilot i to klubber beholder den første, og begge klubbene lagres', async () => {
  const db = fakeD1();
  const a = { extId: '501', name: 'Pilot i to klubber', club: 'Klubb A', flClub: '8' }, b = { ...a, club: 'Klubb Utland', flClub: '9001' };
  await importExt(db, 'eier', [a], []);
  await importExt(db, 'eier', [b], []);
  const p = () => ({ ...db.raw.prepare(`SELECT club, fl_club, updated_at FROM ext_pilots WHERE id = 'fl-501'`).get() });
  assert.deepEqual([p().club, p().fl_club], ['Klubb A', '8']);
  const clubs = () => db.raw.prepare(`SELECT club_id FROM ext_pilot_clubs WHERE pilot_id = 'fl-501' ORDER BY club_id`).all().map((x) => x.club_id);
  assert.deepEqual(clubs(), ['8', '9001']);
  db.raw.exec('UPDATE ext_pilots SET updated_at = 1');
  const changes = () => db.raw.prepare('SELECT total_changes() AS n').get().n;
  const before = changes();
  await importExt(db, 'eier', [a], []); await importExt(db, 'eier', [b], []);
  assert.equal(changes(), before);
  assert.equal(p().updated_at, 1);
  // En pilot som bare er sett på et startsted, blir ikke medlem av klubben derfra
  await importExt(db, 'eier', [{ extId: '502', name: 'Gjest', club: 'Klubb A', flClub: '8' }], [], 'start');
  assert.equal(db.raw.prepare(`SELECT COUNT(*) AS n FROM ext_pilot_clubs WHERE pilot_id = 'fl-502'`).get().n, 0);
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

  // Turen endres hos kilden (ny vinge): data erstattes, men første punkt beholdes
  const changed = r.flights.map((f) => (f.tripId === '9003' ? { ...f, glider: 'Ny vinge' } : f));
  assert.equal(await importExt(db, 'eier', r.pilots, changed), 1);
  const d = JSON.parse(row('9003').data);
  assert.equal(d.glider, 'Ny vinge');
  assert.deepEqual(d.p0, [68.5, 16.5]);
  assert.equal(await importExt(db, 'eier', r.pilots, changed), 0);

  // Dato hentet fra sporet beholdes når kilden fortsatt mangler dagen, og da er turen uendret
  db.raw.exec(`UPDATE ext_flights SET date = '2026-07-10', time = '16:29', data = json_set(data, '$.date', '2026-07-10', '$.flDate', '2026-07-00', '$.dateFrom', 'spor') WHERE id = 'fl-9004'`);
  const noDay = changed.map((f) => (f.tripId === '9004' ? { ...f, date: '2026-07-00', time: '' } : f));
  assert.equal(await importExt(db, 'eier', r.pilots, noDay), 0);
  assert.equal(row('9004').date, '2026-07-10');
  // Får turen dato hos kilden, gjelder den
  assert.equal(await importExt(db, 'eier', r.pilots, noDay.map((f) => (f.tripId === '9004' ? { ...f, date: '2026-07-11' } : f))), 1);
  assert.equal(row('9004').date, '2026-07-11');

  // Ny klubb på piloten gjelder fortsatt
  assert.equal(await importExt(db, 'eier', [{ extId: '101', name: 'Ola Nordmann', club: 'Klubb Ny' }], []), 0);
  assert.equal(pilot().club, 'Klubb Ny');
  assert.ok(pilot().updated_at > 1);
});

// ---------- Flere klubber ----------
import { syncSchema, syncRoutes, parseClubCatalogue, rawSchema } from '../../src/extsync.js';
import { extSchema, extRoutes } from '../../src/ext.js';
import { regMatch, useClubs } from '../../src/club.js';
import { SOURCES } from '../support/sources.mjs';

// Oppdiktet klubbliste i samme form som kilden: lenker skrevet med ' og med ", og en nedlagt klubb
const catalogue = `<html><head><title>Turkilde - Pilots/Clubs - Norway</title></head><body><table>
<tr><td><a href='https://kilde.example.invalid/side?l=2&a=25&country_id=160'>norwegian</a></td></tr>
<tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=20'>Klubb Nord</a></td><td bgcolor='white'>122</a></td></tr>
<tr><td bgcolor="white"><a href="https://kilde.example.invalid/side?l=1&amp;country_id=160&amp;a=26&amp;club_id=7">Klubb Sør</a></td><td bgcolor="white">5</td></tr>
<tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=99'>Øø - Nedlagt klubb</a></td><td bgcolor='white'>0</td></tr>
</table></body></html>`;
const clubPage = (name, pilots) => `<html><head><title>Turkilde - Pilots/Clubs - Norway - ${name}</title></head><body><table>
${pilots.map(([uid, n]) => `<tr><td><a href='?l=1&a=28&user_id=${uid}'>${n}</a></td></tr>`).join('\n')}</table></body></html>`;

test('klubblista gir id, navn og antall piloter, uten nedlagte klubber', () => {
  assert.deepEqual(parseClubCatalogue(catalogue, '160'), [
    { id: '20', countryId: '160', name: 'Klubb Nord', members: 122 },
    { id: '7', countryId: '160', name: 'Klubb Sør', members: 5 },
  ]);
});

test('klubbene knyttes til klubbregisteret på navnet, eller på stedet når det er entydig', () => {
  useClubs(SOURCES.server.clubs);
  assert.equal(regMatch('Testby Hang- og Paraglider Klubb')?.id, 102); // samme navn, annen skrivemåte
  assert.equal(regMatch('Fjellbygd Hang- og Paragliderklubb', ['Fjellbygd Hang- og Paragliderklubb'])?.id, 103); // bare én klubb på stedet
  assert.equal(regMatch('Fjellbygd Paragliderlag', ['Fjellbygd Paragliderlag', 'Fjellbygd Hanggliderlag']), null); // to klubber på stedet i den andre lista
  assert.equal(regMatch('Ukjentby Paragliderklubb'), null);
  useClubs(null);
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
    INSERT INTO ext_pilots (id, owner, source, ext_id, name, club) VALUES ('fl-201', 'eier', 'ext', '201', 'Ola Nord', 'Klubb Nord');
    INSERT INTO ext_pilots (id, owner, source, ext_id, name, club, scope) VALUES ('fl-202', 'eier', 'ext', '202', 'Kari Start', 'Klubb Sør', 'start');`);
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
  // Eldre år som er hentet på nytt, legges til de som var hentet, uten dobbelt, og uten å endre tidspunktet for kjøringen
  const run = db.raw.prepare('SELECT last_run FROM ext_sync').get().last_run;
  await syncRoutes('/ext/sync/done', 'POST', { body: { years: { 7: [2024, 2023] } } }, env, me, h);
  await syncRoutes('/ext/sync/done', 'POST', { body: { years: { 7: [2023, 2022, 'x'], 99999999: [2020] } } }, env, me, h);
  assert.deepEqual(JSON.parse(db.raw.prepare("SELECT years_done FROM ext_clubs WHERE id = '7'").get().years_done), [2024, 2023, 2022]);
  assert.equal(db.raw.prepare('SELECT last_run FROM ext_sync').get().last_run, run);
  sync = (await syncRoutes('/ext/sync', 'GET', null, env, me, h)).sync;
  assert.deepEqual(sync.clubs.find((c) => c.id === '7').yearsDone, [2024, 2023, 2022]);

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
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'ext', '1', 'Ola Test'), ('fl-2', 'eier', 'ext', '2', 'Kari Test');
    INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon) VALUES ('s10', '10', '160', 'Kjent', 68.1, 16.1);`);
  fl('fl-t1', 'fl-1', '10'); fl('fl-t2', 'fl-1', '20'); fl('fl-t3', 'fl-2', '20', 1); fl('fl-t4', 'fl-2', 30);
  const missing = async () => (await extRoutes('/ext/missing-sites', 'GET', null, env, null, me, h, true)).sites;
  assert.deepEqual((await missing()).map((s) => [s.startId, s.countryId, s.name]).sort(), [['20', '160', 'Testheia 20'], ['30', '160', 'Testheia 30']]);

  // Med koordinater: én rad i flystedsdatabasen. Uten: én rad i fl_nocoord. Ingen av dem spørres etter igjen.
  assert.deepEqual(await extRoutes('/ext/sites/20', 'PUT', { body: { countryId: '160', name: 'Testheia 20', lat: null, lon: null } }, env, null, me, h, true), { ok: true, coords: false });
  assert.deepEqual(await extRoutes('/ext/sites/30', 'PUT', { body: { countryId: '160', name: 'Testheia 30', lat: 68.2, lon: 16.2, ele: 640 } }, env, null, me, h, true), { ok: true, coords: true });
  assert.deepEqual(await missing(), []);
  assert.equal(db.raw.prepare(`SELECT COUNT(*) AS n FROM fl_sites WHERE start_id = '30'`).get().n, 1);
  assert.equal((await extRoutes('/ext/sites/40', 'PUT', { body: { lat: 1, lon: 1 } }, env, null, me, h, true)).status, 400);

  const issues = await extRoutes('/ext/issues', 'GET', null, env, null, me, h, true);
  assert.deepEqual(issues.nocoord.map((s) => [s.startId, s.flights, s.pilots, s.tracks]), [['20', 2, 2, 1]]);

  // Får startstedet koordinater senere, forsvinner avviket
  await extRoutes('/ext/sites/20', 'PUT', { body: { countryId: '160', name: 'Testheia 20', lat: 68.3, lon: 16.3 } }, env, null, me, h, true);
  assert.deepEqual((await extRoutes('/ext/issues', 'GET', null, env, null, me, h, true)).nocoord, []);
});

// Startstedets posisjon fra første punkt i sporene, når kilden ikke har koordinater
import { firstPoint, siteFromPoints, saveExtTrack, sitesJob, refreshSums, markAllCopies, sumBatches } from '../../src/ext.js';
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
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'ext', '1', 'Ola Test')`);
  fl('fl-51', '50'); fl('fl-52', '50'); fl('fl-61', '60');
  // Et spor lagret før startstedet ble slått opp (som før denne endringen: uten første punkt)
  store.set('x/eier/51', kml(68.5, 16.5));
  db.raw.exec(`UPDATE ext_flights SET track_saved = 1 WHERE id = 'fl-51'`);
  await saveExtTrack(env, 'eier', '52', kml(68.5002, 16.5002));
  await extRoutes('/ext/sites/50', 'PUT', { body: { countryId: '160', name: 'Testheia 50' } }, env, null, me, h, true);
  await extRoutes('/ext/sites/60', 'PUT', { body: { countryId: '160', name: 'Testheia 60' } }, env, null, me, h, true);
  const r = await extRoutes('/ext/sites/estimate', 'POST', { body: {} }, env, null, me, h, true);
  assert.deepEqual([r.read, r.left, r.estimated], [1, false, 1]);
  const nc = (await extRoutes('/ext/issues', 'GET', null, env, null, me, h, true)).nocoord;
  const s50 = nc.find((s) => s.startId === '50');
  assert.equal(s50.fromTracks, 2);
  assert.ok(Math.abs(s50.lat - 68.5001) < 0.0002);
  assert.equal(nc.find((s) => s.startId === '60').lat, null); // ingen spor derfra
  // «I lufta samtidig» bruker anslaget
  const t = await extRoutes('/ext/times', 'POST', { body: { flights: [['2026-06-30', null, null, '50']] } }, env, null, me, h, true);
  assert.ok(Math.abs(t.sites['50'][0] - 68.5001) < 0.0002);
});

test('den faste jobben gir startsteder posisjon fra sporene, også når de er flere enn én bolk', async () => {
  const db = memD1(), env = { DB: db, TRACKS: { get: async () => ({ text: async () => '<coordinates>16.5,68.5,600</coordinates>' }) } };
  await extSchema(db); await syncSchema(db); await flSchema(db);
  const add = db.raw.prepare('INSERT INTO fl_nocoord (start_id) VALUES (?)');
  for (let i = 1000; i < 1450; i++) add.run(String(i));
  // Et eldre spor fra det første startstedet, og ett med første punkt lagret fra det siste
  db.raw.exec(`INSERT INTO ext_flights (id, owner, pilot_id, date, data, has_track, track_saved) VALUES ('fl-1', 'eier', 'fl-1', '2026-06-30', '{"startId":"1000"}', 1, 1),
    ('fl-2', 'eier', 'fl-1', '2026-06-30', '{"startId":"1449","p0":[68.7,16.7]}', 1, 1), ('fl-3', 'annen', 'fl-1', '2026-06-30', '{"startId":"1001","p0":[68.7,16.7]}', 1, 1)`);
  const found = () => db.raw.prepare('SELECT start_id, lat FROM fl_nocoord WHERE lat IS NOT NULL ORDER BY start_id').all().map((x) => [x.start_id, x.lat]);
  assert.equal(await sitesJob(env, db), null); // ingen eier satt: ingenting skjer
  assert.deepEqual(found(), []);
  assert.deepEqual(await sitesJob({ ...env, OWNER_ID: 'eier' }, db), { read: 1, left: false, estimated: 2 });
  assert.deepEqual(found(), [['1000', 68.5], ['1449', 68.7]]);
});

test('flystedene til klubbpilotene: per startsted, filtrert på klubb eller pilot, med posisjon', async () => {
  const db = memD1(), env = { DB: db };
  await extSchema(db); await syncSchema(db); await flSchema(db);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, fl_club) VALUES ('fl-1', 'eier', 'ext', '1', 'Ola Test', '7'), ('fl-2', 'eier', 'ext', '2', 'Kari Test', '8');
    INSERT INTO ext_pilots (id, owner, source, ext_id, name, fl_club, hidden) VALUES ('fl-3', 'eier', 'ext', '3', 'Skjult Test', '7', 1);
    INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon) VALUES ('s10', '10', '160', 'Testheia', 68.1, 16.1);
    INSERT INTO fl_nocoord (start_id, country_id, name, lat, lon, n) VALUES ('20', '160', 'Prøvefjell', 68.2, 16.2, 2);
    INSERT INTO ext_pilot_clubs (owner, pilot_id, club_id) SELECT owner, id, fl_club FROM ext_pilots;`);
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
  // POST (Kart, «Alle turer»): turene som alt er i Flylogg (tur-ID-en hos kilden), telles ikke to ganger
  const skip = async (body) => (await extRoutes('/ext/site-stats', 'POST', { body }, env, new URL('https://flylogg.test/api/ext/site-stats'), me, h)).sites
    .map((s) => [s.startId, s.n]).sort();
  assert.deepEqual(await skip({ exclude: ['a', 'fl-b', 'ukjent'] }), [['20', 1], ['30', 1]]);
  assert.deepEqual(await skip({ year: 2026, exclude: [] }), [['10', 1], ['20', 1]]);
  assert.deepEqual(await skip({}), [['10', 2], ['20', 1], ['30', 1]]);
  assert.equal((await extRoutes('/ext/site-stats', 'POST', { body: { exclude: 'fl-a' } }, env, new URL('https://flylogg.test/api/ext/site-stats'), me, h)).status, 400);
});

test('summene per pilot følger med når turer og spor kommer til, endres, flyttes og slettes', async () => {
  const db = memD1(), env = { DB: db, TRACKS: { put: async () => {}, delete: async () => {}, list: async () => ({ objects: [], truncated: false }) } };
  await extSchema(db); await syncSchema(db); await flSchema(db); db.raw.exec('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT)'); await rawSchema(db);
  const p = (extId) => ({ extId, name: 'Testpilot ' + extId, flClub: '7' });
  const f = (tripId, pilotExtId, startId, x = {}) => ({ tripId, pilotExtId, date: '2026-06-01', durationSec: 600, distanceKm: 1.5, startId, countryId: '160', takeoff: 'Testheia ' + startId, hasTrack: true, ...x });
  const get = async (path, q) => extRoutes(path, 'GET', null, env, new URL('https://flylogg.test/api' + path + '?' + new URLSearchParams(q)), me, h);
  const pilots = async () => Object.fromEntries((await get('/ext/pilots', { stats: '1' })).pilots.map((x) => [x.extId, [x.n, x.sec, x.saved, x.sites]]));
  const sites = async () => (await get('/ext/site-stats', {})).sites.map((x) => [x.startId, x.n, x.pilots]).sort();
  await importExt(db, 'eier', [p('1'), p('2')], [f('11', '1', '10'), f('12', '1', '20'), f('21', '2', '10')]);
  assert.deepEqual(await pilots(), { 1: [2, 1200, 0, 2], 2: [1, 600, 0, 1] });
  assert.deepEqual(await sites(), [['10', 2, 2], ['20', 1, 1]]);
  // Bare piloten med endringer regnes ut på nytt
  // De gamle summene beholdes (stale = 1) til neste oppslag eller cron har regnet dem ut på nytt
  const stale = () => db.raw.prepare('SELECT id FROM ext_pilots WHERE sums IS NULL OR stale = 1 ORDER BY id').all().map((x) => x.id);
  await importExt(db, 'eier', [p('1'), p('2')], [f('11', '1', '10'), f('12', '1', '20'), f('21', '2', '10', { durationSec: 900 })]);
  assert.deepEqual(stale(), ['fl-2']);
  assert.deepEqual((await pilots())['2'], [1, 900, 0, 1]);
  // Lagret spor, også i kalenderen
  await saveExtTrack(env, 'eier', '11', '<coordinates>16,68,1</coordinates>');
  assert.deepEqual(stale(), ['fl-1']);
  assert.equal((await pilots())['1'][2], 1);
  assert.deepEqual((await get('/ext/days', {})).days, [['2026-06-01', 1]]);
  // En tur som flyttes til en annen pilot, endrer begge
  await importExt(db, 'eier', [], [f('12', '2', '20')]);
  assert.deepEqual(await pilots(), { 1: [1, 600, 1, 1], 2: [2, 1500, 0, 2] });
  // Slått sammen
  await extRoutes('/ext/pilots/fl-1/merge', 'POST', { body: { into: 'fl-2' } }, env, null, me, h);
  assert.deepEqual(await pilots(), { 2: [3, 2100, 1, 2] });
  assert.deepEqual(await sites(), [['10', 2, 1], ['20', 1, 1]]);
  // Skjult pilot: ute av startstedene og kalenderen uten ny utregning
  await extRoutes('/ext/pilots/fl-2', 'PUT', { body: { hidden: true } }, env, null, me, h);
  assert.deepEqual(await sites(), []);
  assert.deepEqual((await get('/ext/days', {})).days, []);
  await extRoutes('/ext/pilots/fl-2', 'DELETE', null, env, null, me, h);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM ext_pilot_sites').get().n, 0);
});

test('et oppslag venter ikke på piloter som har fått nye spor: de gamle summene vises, og cron regner dem ut', async () => {
  const db = memD1(), env = { DB: db, TRACKS: { put: async () => {} } };
  await extSchema(db); await syncSchema(db); await flSchema(db); db.raw.exec('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT)'); await rawSchema(db);
  const p = (extId) => ({ extId, name: 'Testpilot ' + extId, flClub: '7' });
  const f = (tripId, pilotExtId, x = {}) => ({ tripId, pilotExtId, date: '2026-06-01', durationSec: 600, startId: '10', countryId: '160', takeoff: 'Testheia', hasTrack: true, ...x });
  const get = async (path, q) => extRoutes(path, 'GET', null, env, new URL('https://flylogg.test/api' + path + '?' + new URLSearchParams(q)), me, h);
  await importExt(db, 'eier', [p('1'), p('2')], [f('11', '1'), f('21', '2')]);
  const saved = async (q = {}) => Object.fromEntries((await get('/ext/pilots', q)).pilots.map((x) => [x.extId, x.saved]));
  assert.deepEqual(await saved(), { 1: 0, 2: 0 });
  await saveExtTrack(env, 'eier', '11', '<coordinates>16,68,1</coordinates>');
  await saveExtTrack(env, 'eier', '21', '<coordinates>16,68,1</coordinates>');
  const stale = () => db.raw.prepare('SELECT id FROM ext_pilots WHERE stale = 1 ORDER BY id').all().map((x) => x.id);
  assert.deepEqual(stale(), ['fl-1', 'fl-2']);
  // Uten tid igjen står de gamle summene, og ingenting regnes ut
  await refreshSums(db, 'eier', { budget: 0 });
  assert.deepEqual(stale(), ['fl-1', 'fl-2']);
  assert.equal(JSON.parse(db.raw.prepare(`SELECT sums FROM ext_pilots WHERE id = 'fl-1'`).get().sums).saved, 0);
  // Pilotsiden (?id=) regner bare ut den ene piloten
  assert.deepEqual(await saved({ id: 'fl-1' }), { 1: 1 });
  assert.deepEqual(stale(), ['fl-2']);
  // Cron har ingen grense og tar resten
  await refreshSums(db, 'eier');
  assert.deepEqual(stale(), []);
  assert.deepEqual(await saved(), { 1: 1, 2: 1 });
});

test('en tur som er registrert flere ganger, telles og vises én gang, uten at noe slettes', async () => {
  const db = memD1(), env = { DB: db, TRACKS: { put: async () => {} } };
  db.raw.exec('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT)');
  await extSchema(db); await syncSchema(db); await flSchema(db);
  const f = (tripId, x = {}) => ({ tripId, pilotExtId: '1', date: '2025-06-01', time: '11:23', durationSec: 16380, distanceKm: 75.8, startId: '10', countryId: '160', takeoff: 'Testheia', cls: 'PG', hasTrack: true, ...x });
  const get = async (path, q = {}) => extRoutes(path, 'GET', null, env, new URL('https://flylogg.test/api' + path + '?' + new URLSearchParams(q)), me, h);
  const copies = () => db.raw.prepare('SELECT id, copy_of FROM ext_flights WHERE copy_of IS NOT NULL ORDER BY id').all().map((x) => [x.id, x.copy_of]);
  const byHand = { hasTrack: false, durationSec: 300, distanceKm: 0 };
  await importExt(db, 'eier', [{ extId: '1', name: 'Testpilot', flClub: '7' }], [f('100', { glider: 'Vinge P 23' }), f('200', { glider: 'VINGE P' }), // samme tur
    f('300', { time: '16:40' }), f('301', { distanceKm: 75.1 }), f('302', { startId: '20' }), // ulike turer
    f('400', byHand), f('401', byHand), f('500', { time: '' }), f('501', { time: '' })]); // ført for hånd, eller uten klokkeslett
  const n = async (q = {}) => (await get('/ext/pilots', { stats: '1', ...q })).pilots[0].n;
  // Turer fra før merkingen fantes: tas én gang, og summene til piloten regnes ut på nytt
  db.raw.exec(`UPDATE ext_pilots SET sums = '{"n":9}'`);
  await markAllCopies(db, 0);
  assert.deepEqual(copies(), [['fl-200', 'fl-100']]);
  assert.deepEqual([await n(), await n({ year: '2025' })], [8, 8]);
  const list = async (q) => (await get('/ext/flights', q)).flights.map((x) => x.tripId).sort();
  assert.deepEqual(await list({}), ['100', '300', '301', '302', '400', '401', '500', '501']);
  assert.deepEqual(await list({ trip: '200' }), ['200']); // lenken til kopien virker fortsatt
  assert.equal((await get('/ext/site-stats', { year: '2025' })).sites.find((x) => x.startId === '10').n, 7);
  assert.equal((await get('/ext/site-stats')).sites.find((x) => x.startId === '10').n, 7);
  assert.deepEqual((await get('/ext/issues')).copies.map((x) => [x.tripId, x.copyOf]), [['200', '100']]);
  // Bare kopien har lagret spor: da er det den som beholdes
  await saveExtTrack(env, 'eier', '200', '<coordinates>16,68,1</coordinates>');
  assert.equal(await n(), 8);
  assert.deepEqual(copies(), [['fl-100', 'fl-200']]);
  assert.deepEqual((await get('/ext/days')).days, [['2025-06-01', 1]]);
  await saveExtTrack(env, 'eier', '100', '<coordinates>16,68,1</coordinates>');
  await n();
  assert.deepEqual((await get('/ext/days')).days, [['2025-06-01', 1]], 'begge har lagret spor, dagen har én tur');
  // Rettes den ene hos kilden, er de to ulike turer igjen
  await importExt(db, 'eier', [], [f('100', { durationSec: 900 })]);
  assert.equal(await n(), 9);
  assert.deepEqual(copies(), []);
  // Får originalen et annet klokkeslett, står kopien alene igjen, og merket skal bort
  await importExt(db, 'eier', [], [f('600', { time: '09:00' }), f('601', { time: '09:00' })]);
  await n(); assert.deepEqual(copies(), [['fl-601', 'fl-600']]);
  await importExt(db, 'eier', [], [f('600', { time: '10:00' })]);
  await n(); assert.deepEqual(copies(), []);
});

import { saveStats, extStatsSchema } from '../../src/extstats.js';
import { resetBrake } from '../../src/brake.js';
test('samme spor lastet opp på nytt med andre tall hos kilden, er også en kopi, og to ulike spor er det ikke', async () => {
  const db = memD1(), env = { DB: db, TRACKS: { put: async () => {} } };
  db.raw.exec('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT)');
  await extSchema(db); await syncSchema(db); await flSchema(db); await extStatsSchema(db);
  const f = (tripId, x = {}) => ({ tripId, pilotExtId: '1', date: '2025-06-01', time: '11:23', durationSec: 16380, distanceKm: 75.8, startId: '10', countryId: '160', takeoff: 'Testheia', cls: 'PG', hasTrack: true, ...x });
  const copies = () => db.raw.prepare('SELECT id, copy_of FROM ext_flights WHERE copy_of IS NOT NULL ORDER BY id').all().map((x) => [x.id, x.copy_of]);
  const n = async () => (await extRoutes('/ext/pilots', 'GET', null, env, new URL('https://flylogg.test/api/ext/pilots?stats=1'), me, h)).pilots[0].n;
  // 100 og 200: samme fil, men ny distanse og et annet klokkeslett hos kilden. 300: en annen tur samme dag, nesten samme spor.
  await importExt(db, 'eier', [{ extId: '1', name: 'Testpilot' }], [f('100'), f('200', { time: '12:10', distanceKm: 76.1 }), f('300', { time: '12:10', distanceKm: 30 })]);
  for (const id of ['100', '200', '300']) await saveExtTrack(env, 'eier', id, '<coordinates>16,68,1</coordinates>');
  const same = { dur: 16301, to: [61.1, 7.2, 900, 90], ld: [61.3, 7.5, 200] };
  await saveStats(db, 'eier', 1, [{ id: '100', s: same }, { id: '200', s: same }, { id: '300', s: { ...same, dur: 16302, to: [61.10002, 7.2, 900, 90] } }]);
  assert.equal(await n(), 2);
  assert.deepEqual(copies(), [['fl-200', 'fl-100']]);
  // Merket står etter neste utregning også, selv om reglen for like tall hos kilden ikke kjenner det igjen
  db.raw.exec('UPDATE ext_pilots SET sums = NULL');
  assert.equal(await n(), 2);
  assert.deepEqual(copies(), [['fl-200', 'fl-100']]);
  // Endres analysen av sporet, er de ulike turer igjen
  await saveStats(db, 'eier', 2, [{ id: '200', s: { ...same, dur: 9000 } }]);
  assert.equal(await n(), 3);
  assert.deepEqual(copies(), []);
});

test('summene tåler at databasen er overbelastet, og fortsetter der de slapp', async (t) => {
  t.after(() => resetBrake()); // bremsen i minnet (src/brake.js) skal ikke følge med til de neste testene
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  await importExt(db, 'eier', [{ extId: '1', name: 'Testpilot En' }], [{ tripId: '1', pilotExtId: '1', date: '2026-06-01', durationSec: 600, startId: '10', countryId: '160', takeoff: 'T' }]);
  const batch = db.batch; let n = 0;
  db.batch = async (l) => { if (n++ === 0) throw new Error('D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.'); return batch(l); };
  await refreshSums(db, 'eier');
  assert.equal(n, 2);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM ext_pilots WHERE sums IS NULL').get().n, 0);
  // Andre feil sendes videre med én gang
  db.raw.exec('UPDATE ext_pilots SET sums = NULL');
  db.batch = async () => { throw new Error('noe annet'); };
  await assert.rejects(refreshSums(db, 'eier'), /noe annet/);
});

// I drift tok en bolk med 25 store piloter rundt ett sekund per spørring, og databasen avviste alle andre imens
test('summene regnes ut i bolker etter antall turer, og piloter som er ferdige, regnes ikke ut på nytt', async () => {
  const db = memD1();
  await extSchema(db); await syncSchema(db);
  const add = db.raw.prepare("INSERT INTO ext_flights (id, owner, pilot_id, date, data) VALUES (?, 'eier', ?, '2026-06-01', '{}')");
  const size = { 'fl-1': 2000, 'fl-2': 900, 'fl-3': 200, 'fl-4': 4000, 'fl-5': 0 };
  let id = 0;
  db.raw.exec('BEGIN');
  for (const [p, n] of [...Object.entries(size), ...Array.from({ length: 30 }, (_, i) => ['fl-' + (100 + i), 1])]) {
    db.raw.prepare("INSERT INTO ext_pilots (id, owner, source, ext_id) VALUES (?, 'eier', 'ext', ?)").run(p, p.slice(3));
    for (let i = 0; i < n; i++) add.run('fl-' + ++id, p);
  }
  db.raw.exec('COMMIT');
  const ids = db.raw.prepare('SELECT id FROM ext_pilots ORDER BY id').all().map((x) => x.id), n = (p) => size[p] ?? 1;
  const all = async (o) => { const l = []; for await (const b of sumBatches(db, 'eier', ids, o)) l.push(JSON.parse(b)); return l; };
  const l = await all();
  assert.deepEqual(l.flat().sort(), [...ids].sort());
  for (const b of l) assert.ok(b.length <= 25 && (b.length === 1 || b.reduce((t, p) => t + n(p), 0) <= 3000), b.join());
  assert.ok(l.some((b) => b.length === 1 && b[0] === 'fl-4')); // én pilot deles ikke

  db.raw.exec("UPDATE ext_pilots SET sums = '{}' WHERE id = 'fl-4'");
  assert.equal((await all({ stale: true })).flat().includes('fl-4'), false);
  await refreshSums(db, 'eier');
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM ext_pilots WHERE sums IS NULL').get().n, 0);
  assert.equal(db.raw.prepare("SELECT sums FROM ext_pilots WHERE id = 'fl-4'").get().sums, '{}');
  assert.equal(JSON.parse(db.raw.prepare("SELECT sums FROM ext_pilots WHERE id = 'fl-1'").get().sums).n, 2000);
});

test('hvem som var i lufta: bare klubbturer samme dag, fra samme startsted eller i nærheten', async () => {
  const db = memD1(), env = { DB: db };
  await extSchema(db); await syncSchema(db); await flSchema(db);
  db.raw.exec(`INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon) VALUES ('s10', '10', '160', 'Testheia', 68.1, 16.1), ('s11', '11', '160', 'Nabotoppen', 68.2, 16.1), ('s12', '12', '160', 'Langt unna', 69.5, 16.1);`);
  const f = (tripId, startId, date = '2026-06-01', pilotExtId = '1') => ({ tripId, pilotExtId, date, time: '12:00', durationSec: 600, startId, countryId: '160', takeoff: 'T' + startId });
  await importExt(db, 'eier', [{ extId: '1', name: 'Testpilot En' }, { extId: '2', name: 'Skjult Pilot' }],
    [f('1', '10'), f('2', '11'), f('3', '12'), f('4', '10', '2026-06-02'), f('5', '99'), f('6', '10', '2026-06-01', '2')]);
  db.raw.exec(`UPDATE ext_pilots SET hidden = 1 WHERE id = 'fl-2'`);
  const ask = async (flights) => (await extRoutes('/ext/times', 'POST', { body: { flights } }, env, null, me, h)).times.map((x) => x[0]).sort();
  assert.deepEqual(await ask([['2026-06-01', 68.1, 16.1, null]]), ['1', '2']);
  assert.deepEqual(await ask([['2026-06-01', null, null, '10']]), ['1', '2']); // posisjonen slås opp fra startstedet
  assert.deepEqual(await ask([['2026-06-01', null, null, '99']]), ['5']); // ukjent posisjon: bare samme startsted
  // Dagene holdes fra hverandre: Langt unna gjelder bare dagen du var der
  assert.deepEqual(await ask([['2026-06-01', 69.5, 16.1, null], ['2026-06-02', 68.1, 16.1, null]]), ['3', '4']);
  assert.deepEqual(await ask([]), []);
  assert.deepEqual(await ask('tull'), []);
});

test('en klubbpilots turer kan gis til brukeren som kopi, og bare den brukeren ser dem', async () => {
  const db = memD1(), store = new Map();
  const env = { DB: db, TRACKS: { put: async (k, v) => { store.set(k, v); }, get: async (k) => (store.has(k) ? { text: async () => store.get(k) } : null) } };
  await extSchema(db); await syncSchema(db);
  db.raw.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, full_name TEXT, club TEXT, provider TEXT, created_at INTEGER);
    CREATE TABLE user_emails (email_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER);
    INSERT INTO users (id, full_name) VALUES ('eier', 'Eier Eiersen'), ('ny', 'Ny Pilot'), ('annen', 'Annen Bruker');
    INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'ext', '1', 'Ny Pilot'), ('fl-2', 'eier', 'ext', '2', 'Kari Test');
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

test('turene gis bare til en bruker som har logget inn, ikke til en gammel tilgang («inv:»)', async () => {
  const db = memD1(), env = { DB: db, TRACKS: { get: async () => null } };
  await extSchema(db); await syncSchema(db);
  const hash = 'a'.repeat(64);
  db.raw.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, full_name TEXT, club TEXT, provider TEXT, created_at INTEGER);
    CREATE TABLE user_emails (email_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER);
    INSERT INTO users (id, full_name) VALUES ('eier', 'Eier Eiersen'), ('ny', 'Ny Pilot');
    INSERT INTO user_emails (email_hash, user_id) VALUES ('${hash}', 'ny');
    INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'ext', '1', 'Ny Pilot');
    INSERT INTO ext_flights (id, owner, pilot_id, date, data) VALUES ('fl-11', 'eier', 'fl-1', '2026-06-01', '{"tripId":"11"}');`);
  const link = (user) => extRoutes('/ext/pilots/fl-1/link', 'PUT', { body: { user } }, env, null, me, h, true);
  assert.equal((await link('inv:' + hash)).status, 400);
  const shared = async () => (await extRoutes('/ext/shared', 'GET', null, env, null, { id: 'ny' }, h)).shares;
  assert.deepEqual(await shared(), []);
  assert.deepEqual(await link('ny'), { ok: true });
  assert.equal((await shared()).length, 1);
  // En gammel kobling til en tilgang før Konto («inv:» + sjekksummen) følger fortsatt brukeren
  db.raw.prepare('UPDATE ext_pilots SET linked_user = ? WHERE id = ?').run('inv:' + hash, 'fl-1');
  assert.equal((await shared()).length, 1);
});

test('ikonet med T er vanlig tandem, og turer som er lagret med feil klasse, rettes én gang', async () => {
  const { fixClasses } = await import('../../src/extsync.js'), { appSchema } = await import('../../src/applink.js');
  assert.equal(parseStartList(html.replaceAll('h7=e3u', 'h7=k7m'), '1', '160', ['2026-06-30']).flights[0].cls, 'TANDEM');
  const hg2 = parseStartList(html.replaceAll('h7=e3u', 'h7=r2x'), '1', '160', ['2026-06-30']).flights[0];
  assert.equal(hg2.cls, 'HG2');
  const db = memD1();
  await appSchema(db); await extSchema(db); await syncSchema(db);
  const tur = (tripId, icon, cls) => ({ tripId, pilotExtId: '1', date: '2026-06-01', durationSec: 600, icon, cls, takeoff: 'T' });
  await importExt(db, 'eier', [{ extId: '1', name: 'Testpilot En' }], [tur('1', 'k7m', 'PPG-T'), tur('2', 'e3u', 'PG'), tur('3', 'v9n', 'PPG'), tur('4', 'zzz', 'ANNET'), tur('5', null, 'HG'), tur('6', 'r2x', 'ANNET')]);
  const before = db.raw.prepare("SELECT json_remove(data, '$.cls') AS d FROM ext_flights ORDER BY id").all();
  const cls = () => db.raw.prepare("SELECT json_extract(data, '$.cls') AS c FROM ext_flights ORDER BY id").all().map((x) => x.c);
  await fixClasses(db, 0);
  assert.deepEqual(cls(), ['TANDEM', 'PG', 'PPG', 'ANNET', 'HG', 'HG2']);
  assert.deepEqual(db.raw.prepare("SELECT json_remove(data, '$.cls') AS d FROM ext_flights ORDER BY id").all(), before);
  // Klassen beholdes når turen hentes på nytt
  await importExt(db, 'eier', [], [{ ...hg2, tripId: '6', pilotExtId: '1' }]);
  assert.equal(cls()[5], 'HG2');
  // Merket stemmer: turene leses ikke på nytt
  db.raw.exec("UPDATE ext_flights SET data = json_set(data, '$.cls', 'PPG-T') WHERE id = 'fl-1'");
  await fixClasses(db, 0);
  assert.equal(cls()[0], 'PPG-T');
});

test('lagring av en bolk slår bare opp turene i bolken, aldri alle turene', async () => {
  const db = memD1(), prepare = db.prepare.bind(db), used = [];
  const { appSchema } = await import('../../src/applink.js');
  await appSchema(db); await extSchema(db); await syncSchema(db);
  db.prepare = (sql) => { used.push(sql); return prepare(sql); };
  await importExt(db, 'eier', [{ extId: '1', name: 'Testpilot En' }], [{ tripId: '1', pilotExtId: '1', date: '2026-06-01', durationSec: 600, cls: 'PG', takeoff: 'T' }]);
  const stale = used.filter((x) => /json_each[^]*JOIN ext_flights/.test(x));
  assert.equal(stale.length, 2);
  for (const sql of stale) {
    assert.match(sql, /json_each\(\?2\) j CROSS JOIN ext_flights/); // rekkefølgen er låst, uansett statistikk i databasen
    const plan = db.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all(...(sql.includes('?3') ? ['e', '{}', 1] : ['e', '{}'])).map((x) => x.detail);
    assert.ok(plan.some((x) => /SEARCH f USING (PRIMARY KEY|INDEX sqlite_autoindex\w*) \(owner=\? AND id=\?\)/.test(x)), plan.join(' | '));
  }
});

// Det ligger flere hundre tusen klubbturer i drift. Leser ett oppslag alle, blir hele databasen opptatt, og alt annet stopper.
test('ingen av oppslagene leser alle klubbturene', async () => {
  const db = memD1(), asked = new Set(), prepare = db.prepare;
  await extSchema(db); await syncSchema(db); await flSchema(db);
  db.prepare = (sql) => { asked.add(sql); return prepare(sql); };
  await importExt(db, 'eier', [{ extId: '1', name: 'Testpilot', flClub: '7' }], [{ tripId: '1', pilotExtId: '1', date: '2025-06-01', time: '11:23', durationSec: 600, startId: '10', countryId: '160', takeoff: 'T', hasTrack: true }]);
  const get = (path, q = {}) => extRoutes(path, 'GET', null, { DB: db, SOURCES: '{}' }, new URL('https://flylogg.test/api' + path + '?' + new URLSearchParams(q)), me, h);
  for (const [path, q] of [['/ext/days'], ['/ext/pilots', { stats: '1' }], ['/ext/pilots', { stats: '1', year: '2025', club: '7' }], ['/ext/pilots', { stats: '1', cls: 'PG', club: '7' }],
    ['/ext/flights', { club: '7' }], ['/ext/flights', { club: '7', from: '2025-00-00', to: '2025-12-31' }], ['/ext/flights', { pilot: 'fl-1' }], ['/ext/flights', { trip: '1' }], ['/ext/flights', { date: '2025-06-01' }],
    ['/ext/site-stats', { club: '7', year: '2025' }], ['/ext/site-stats', { pilot: 'fl-1', year: '2025' }], ['/ext/site-stats', { club: '7' }], ['/ext/club-stats', { club: '7' }], ['/ext/clubs'], ['/ext/missing-tracks']]) await get(path, q);
  await extRoutes('/ext/times', 'POST', { body: { flights: [['2025-06-01', 68, 16, '10']] } }, { DB: db, SOURCES: '{}' }, null, me, h);
  const slow = [];
  for (const sql of asked) {
    if (!/^\s*(SELECT|WITH|UPDATE|DELETE|INSERT)/.test(sql)) continue;
    // I drift gikk UPDATE … FROM gjennom alle turene, også når planen her var god
    if (/UPDATE ext_flights SET [^]* FROM \(/.test(sql)) slow.push(['UPDATE … FROM', sql.replace(/\s+/g, ' ').slice(0, 140)]);
    const plan = db.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all().map((x) => x.detail);
    // Bare eieren i oppslaget betyr alle turene. Et oppslag som bare leser indeksen, og de små indeksene med vilkår, er i orden.
    for (const d of plan) if (/^SCAN (f|ext_flights)\b(?!.*COVERING)/.test(d) || (/^SEARCH (f|ext_flights) USING INDEX \S+ \(owner=\?\)/.test(d) && !/ext_flights_(copies|missing|odd)/.test(d))) slow.push([d, sql.replace(/\s+/g, ' ').slice(0, 140)]);
    // Pilotene først: databasen i drift kan velge datoindeksen, og da leses alle turene i perioden om igjen for hver pilot.
    // Databasen her velger annerledes, så det kontrolleres at oppslaget selv sier hvilken indeks som skal brukes.
    if (/ext_pilots p CROSS JOIN ext_flights f(?! INDEXED BY ext_flights_pilot_date)/.test(sql)) slow.push(['mangler INDEXED BY', sql.replace(/\s+/g, ' ').slice(0, 140)]);
  }
  assert.deepEqual(slow, []);
});

// Fasiten er slik siden regnet det ut selv, fra alle turene
test('statistikken på Klubbpiloter: tallene per måned gir det samme som å telle alle turene', async () => {
  const db = memD1(); await extSchema(db); await syncSchema(db);
  let seed = 7; const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const pilots = Array.from({ length: 700 }, (_, i) => ({ extId: String(i + 1), name: 'Testpilot ' + i, flClub: i < 9 ? '7' : '8' }));
  const flights = Array.from({ length: 1500 }, (_, i) => {
    const site = rnd(45), none = site === 44;
    return { tripId: String(i + 1), pilotExtId: String(1 + rnd(rnd(3) ? 9 : 700)), date: `${2005 + rnd(20)}-${String(rnd(13)).padStart(2, '0')}-${String(rnd(28)).padStart(2, '0')}`, time: null, durationSec: rnd(9000),
      starts: 1 + rnd(4), distanceKm: rnd(900) / 10, cls: ['PG', 'SPG', 'HG'][rnd(3)], startId: none ? null : String(100 + site), countryId: String(160 + (site % 3)), takeoff: none ? null : 'Sted ' + site, hasTrack: false };
  });
  await importExt(db, 'eier', pilots, flights);
  db.raw.exec("UPDATE ext_pilots SET hidden = 1 WHERE id = 'fl-3'");
  const get = (q) => extRoutes('/ext/club-stats', 'GET', null, { DB: db }, new URL('https://flylogg.test/api/ext/club-stats?' + new URLSearchParams(q)), me, h);
  const sum = (l) => l.reduce((t, f) => t + f.starts, 0), sec = (l) => l.reduce((t, f) => t + f.durationSec, 0), who = (l) => new Set(l.map((f) => f.pilotExtId)).size;
  for (const [club, cls] of [['7', 'PG'], ['7', ''], ['', 'SPG'], ['', '']]) {
    const got = await get({ club, cls }), all = flights.filter((f) => !club || +f.pilotExtId <= 9), vis = all.filter((f) => f.pilotExtId !== '3' && (!cls || f.cls === cls));
    assert.deepEqual([got.total.n, got.total.sec, got.total.first], [all.length, sec(all), all.map((f) => f.date).filter((d) => !d.includes('-00')).sort()[0]]);
    const years = [...new Set(vis.map((f) => f.date.slice(0, 4)))].sort().slice(-15);
    assert.deepEqual(got.years, years);
    assert.equal(got.sites.length, 30);
    for (const x of got.sites) {
      const l = vis.filter((f) => (f.takeoff || 'Ukjent') === x.name);
      assert.deepEqual([x.n, x.km, x.pilots], [sum(l), Math.max(...l.map((f) => f.distanceKm)), who(l)]);
      assert.deepEqual(x.m, Array.from({ length: 12 }, (_, i) => sum(l.filter((f) => +f.date.slice(5, 7) === i + 1))));
      assert.deepEqual(x.y, years.map((y) => sum(l.filter((f) => f.date.startsWith(y)))));
    }
    got.perYear.forEach((t, i) => { const l = vis.filter((f) => f.date.startsWith(years[i])); assert.deepEqual(t, { n: sum(l), sec: sec(l), pilots: who(l) }); });
    assert.equal(got.countries.reduce((t, c) => t + c.y.reduce((a, b) => a + b, 0), 0), got.perYear.reduce((t, y) => t + y.n, 0));
  }
  // Piloter fra før månedene fantes, fylles ut ved oppslaget. Kommer det en ny tur, følger tallene med.
  db.raw.exec('UPDATE ext_pilots SET months = NULL');
  const n = async () => (await get({})).perYear.reduce((t, y) => t + y.n, 0), before = await n();
  assert.ok(before > 0);
  await importExt(db, 'eier', [pilots[0]], [{ ...flights[0], tripId: '99999', pilotExtId: '1', date: '2024-06-01', starts: 5 }]);
  assert.equal(await n(), before + 5);
});

test('sporene som mangler, hentes for klubbpilotene først og nyeste først', async () => {
  const db = memD1(), env = { DB: db };
  await extSchema(db); await syncSchema(db);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, scope) VALUES ('fl-1', 'eier', 'ext', '1', 'Klubb Testpilot', NULL), ('fl-2', 'eier', 'ext', '2', 'Start Testpilot', 'start')`);
  const fl = (id, pilot, date) => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, data, has_track, track_saved) VALUES (?, 'eier', ?, ?, '{}', 1, 0)`).run(id, pilot, date);
  fl('fl-10', 'fl-2', '2026-08-01'); fl('fl-11', 'fl-1', '2025-05-01'); fl('fl-12', 'fl-1', '2026-07-01'); fl('fl-13', 'fl-9', '2026-09-01');
  const r = await extRoutes('/ext/missing-tracks', 'GET', null, env, null, me, h);
  assert.deepEqual(r.trips, ['12', '11', '13', '10']);
});

test('analysen av klubbspor: bare egne turer med spor, ingen HTML, og en eldre versjon skriver ikke over en nyere', async () => {
  const { extStatsRoutes } = await import('../../src/extstats.js');
  const db = memD1(), env = { DB: db };
  await extSchema(db); await syncSchema(db);
  db.raw.exec(`INSERT INTO ext_flights (id, owner, pilot_id, date, data, has_track, track_saved) VALUES ('fl-1', 'eier', 'fl-9', '2026-06-01', '{}', 1, 1), ('fl-2', 'eier', 'fl-9', '2026-06-02', '{}', 1, 0), ('fl-3', 'annen', 'fl-9', '2026-06-02', '{}', 1, 1)`);
  const url = (q) => new URL('http://x/api' + q);
  const call = (p, m, body, q = '') => extStatsRoutes(p, m, { body }, env, url(p + q), me, h);
  assert.deepEqual((await call('/ext/track-stats/todo', 'GET', null, '?v=1')).trips, ['1']);
  assert.equal((await call('/ext/track-stats', 'PUT', { v: 1, stats: [{ id: '1', s: { maxAlt: 1500 } }, { id: '2', s: { maxAlt: 1 } }, { id: '3', s: { maxAlt: 1 } }] })).saved, 1, 'bare egen tur med lagret spor');
  assert.equal((await call('/ext/track-stats', 'PUT', { v: 1, stats: [{ id: '1', s: { note: '<b>x</b>' } }] })).status, 400);
  assert.deepEqual((await call('/ext/track-stats/todo', 'GET', null, '?v=1')).trips, []);
  assert.deepEqual((await call('/ext/track-stats/todo', 'GET', null, '?v=2')).trips, ['1'], 'ny versjon gir sporet ut på nytt');
  await call('/ext/track-stats', 'PUT', { v: 2, stats: [{ id: '1', s: { maxAlt: 1600 } }] });
  assert.equal((await call('/ext/track-stats', 'PUT', { v: 1, stats: [{ id: '1', s: { maxAlt: 1 } }] })).saved, 0, 'eldre versjon skriver ikke over');
  assert.deepEqual(await call('/ext/track-stats/count', 'GET', null, '?v=2'), { done: 1, tracks: 1 });
});

// ---------- Klubbdataene i egen database (beslutning 0014, src/extdb.js) ----------
import { extDb, forgetExtDb, moveStep } from '../../src/extdb.js';

async function twoDbs() {
  const main = memD1(), x = memD1();
  await extSchema(main); await syncSchema(main); await flSchema(main);
  main.raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  return { DB: main, EXT_DB: x };
}

test('flyttingen kopierer alle klubbtabellene, stopper endringer imens, og bytter når antallet stemmer', async () => {
  const env = await twoDbs(), main = env.DB;
  main.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, sums) VALUES ('fl-1', 'eier', 'ext', '1', 'Ola Test', '{"n":1}'), ('fl-2', 'annen', 'ext', '2', 'Kari Test', NULL);
    INSERT INTO ext_blocked (owner, id) VALUES ('eier', 'fl-9');
    INSERT INTO ext_pilot_sites (owner, pilot_id, start_id, n) VALUES ('eier', 'fl-1', '10', 3);
    INSERT INTO ext_clubs (owner, id, country_id, name, harvest) VALUES ('eier', '7', '160', 'Testklubb', 1);
    ALTER TABLE ext_clubs ADD COLUMN gammel TEXT; UPDATE ext_clubs SET gammel = 'fra før';`); // en kolonne som ikke er i skjemaet lenger, følger med
  main.raw.exec(`INSERT INTO ext_track_stats (owner, id, v, data, at) VALUES ('eier', 'fl-100', 1, '{"maxAlt":1500}', 5)`);
  const ins = main.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved, updated_at) VALUES (?, ?, 'fl-1', '2026-06-01', '12:00', ?, 1, ?, 5)`);
  for (let i = 0; i < 2500; i++) ins.run('fl-' + (100 + i), i % 2 ? 'eier' : 'annen', JSON.stringify({ takeoff: 'Testheia «' + i + '»', durationSec: i }), i % 3 ? 1 : 0);
  let now = 1e12;
  const clock = () => now;
  forgetExtDb();
  assert.equal(await moveStep(env, { clock }), 'startet');
  const x = await extDb(env, now);
  assert.equal(x.db, main);
  assert.equal(x.moving, true);
  // Endringer svarer 503 under flyttingen, lesing går som før
  assert.equal((await extRoutes('/ext/import', 'POST', { body: { pilots: [], flights: [] } }, env, null, me, h, false, x)).status, 503);
  assert.equal((await syncRoutes('/ext/sync/done', 'POST', { body: {} }, env, me, h, x)).status, 503);
  assert.equal((await extRoutes('/ext/flights', 'GET', null, env, new URL('https://flylogg.test/api/ext/flights'), me, h, false, x)).flights.length, 1250);
  assert.equal(await moveStep(env, { clock }), 'venter'); // Workerne får tid til å se at flyttingen er i gang
  now += 16 * 60e3 + 1;
  assert.equal(await moveStep(env, { clock, budget: 0, rows: 1000 }), 'kopiert 2 rader'); // én side (pilotene), så er tiden ute
  // En kjøring som ble stoppet midt i, holder låsen i 90 sekunder
  const st = JSON.parse(main.raw.prepare(`SELECT value FROM app_kv WHERE key = 'ext:db'`).get().value);
  main.raw.prepare(`UPDATE app_kv SET value = ? WHERE key = 'ext:db'`).run(JSON.stringify({ ...st, lock: now }));
  assert.equal(await moveStep(env, { clock }), 'i gang');
  now += 91e3;
  assert.equal(await moveStep(env, { clock, rows: 1000 }), 'ferdig');
  forgetExtDb();
  const y = await extDb(env, now);
  assert.equal(y.db, env.EXT_DB);
  assert.equal(y.moving, false);
  for (const t of ['ext_pilots', 'ext_flights', 'ext_blocked', 'ext_pilot_sites', 'ext_clubs', 'ext_track_stats']) {
    assert.deepEqual(env.EXT_DB.raw.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all(), main.raw.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all(), t);
  }
  // Nå skrives det bare til den nye databasen
  await extRoutes('/ext/pilots/fl-1', 'PUT', { body: { hidden: true } }, env, null, me, h, false, y);
  assert.equal(env.EXT_DB.raw.prepare(`SELECT hidden FROM ext_pilots WHERE id = 'fl-1'`).get().hidden, 1);
  assert.equal(main.raw.prepare(`SELECT hidden FROM ext_pilots WHERE id = 'fl-1'`).get().hidden, 0);
  assert.equal(await moveStep(env, { clock }), null); // ferdig, gjør ingenting
});

test('flyttingen stopper og går tilbake til den gamle databasen når antallet ikke stemmer', async () => {
  const env = await twoDbs(), main = env.DB;
  main.raw.exec(`INSERT INTO ext_blocked (owner, id) VALUES ('eier', 'fl-1'), ('eier', 'fl-2')`);
  let now = 1e12;
  const clock = () => now;
  forgetExtDb();
  await moveStep(env, { clock });
  now += 16 * 60e3 + 1;
  // Noe skriver til DB etter at tabellen er kopiert (skal ikke skje): da byttes det ikke
  env.EXT_DB.raw.exec('CREATE TABLE IF NOT EXISTS ext_blocked (owner TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (owner, id))');
  env.EXT_DB.raw.exec(`INSERT INTO ext_blocked (owner, id) VALUES ('eier', 'fl-3')`);
  await assert.rejects(moveStep(env, { clock }), /antallet stemmer ikke|ext_blocked 2\/3/);
  forgetExtDb();
  const x = await extDb(env, now);
  assert.equal(x.db, main);
  assert.equal(x.moving, false);
});

test('med klubbdataene i egen database: startsteder, tilganger og brukere slås opp i hoveddatabasen', async () => {
  const env = await twoDbs(), main = env.DB, db = env.EXT_DB;
  await extSchema(db); await syncSchema(db);
  const x = { db, moving: false };
  const fl = (id, pilot, sid, track = 0) => db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, data, has_track, track_saved) VALUES (?, 'eier', ?, '2026-06-30', ?, ?, ?)`)
    .run(id, pilot, JSON.stringify({ startId: sid, countryId: '160', takeoff: 'Testheia ' + sid }), track, track);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name) VALUES ('fl-1', 'eier', 'ext', '1', 'Ola Test'), ('fl-2', 'eier', 'ext', '2', 'Kari Test')`);
  main.raw.exec(`INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon) VALUES ('s10', '10', '160', 'Kjent', 68.1, 16.1);
    INSERT INTO fl_nocoord (start_id, country_id, name) VALUES ('20', '160', 'Testheia 20')`);
  fl('fl-t1', 'fl-1', '10'); fl('fl-t2', 'fl-1', '20'); fl('fl-t3', 'fl-2', '20', 1); fl('fl-t4', 'fl-2', '30');
  const missing = (await extRoutes('/ext/missing-sites', 'GET', null, env, null, me, h, true, x)).sites;
  assert.deepEqual(missing.map((s) => s.startId), ['30']);
  const issues = await extRoutes('/ext/issues', 'GET', null, env, null, me, h, true, x);
  assert.deepEqual(issues.nocoord.map((s) => [s.startId, s.name, s.flights, s.pilots, s.tracks]), [['20', 'Testheia 20', 2, 2, 1]]);
  assert.deepEqual(await extRoutes('/ext/sites/30', 'PUT', { body: { countryId: '160', name: 'Testheia 30', lat: 68.2, lon: 16.2 } }, env, null, me, h, true, x), { ok: true, coords: true });
  assert.equal(main.raw.prepare(`SELECT COUNT(*) AS n FROM fl_sites WHERE start_id = '30'`).get().n, 1);
  const sites = (await extRoutes('/ext/site-stats', 'GET', null, env, new URL('https://flylogg.test/api/ext/site-stats?year=2026'), me, h, false, x)).sites;
  assert.deepEqual(sites.map((s) => [s.startId, s.lat]).sort(), [['10', 68.1], ['20', null], ['30', 68.2]]);
});

test('sider med uferdige merker tolkes i samme tid som andre sider', () => {
  const n = 1e6, fill = (x) => x.repeat(Math.ceil(n / x.length));
  for (const x of ['<', '<a ', '<a href=', 'href=', 'start_id=1', '<td ', '1', '\n']) {
    for (const [name, run] of [
      ['klubblista', () => parseClubCatalogue('<tr>' + (x === 'href=' ? '<a ' : '') + fill(x), '160')],
      ['turlista', () => parseClubList('<tr><td>2026-07-10</td><tr>' + ('<td>' + fill(x)).repeat(6) + 'a=34&user_id=1&trip_id=2')],
    ]) {
      const t = performance.now();
      run();
      assert.ok(performance.now() - t < 3000, `${name}, ${JSON.stringify(x)}: ${Math.round(performance.now() - t)} ms`);
    }
  }
});

test('klubblista gir id, navn og antall piloter, og tåler en tegnkode som ikke finnes', () => {
  const r = parseClubCatalogue('<table><tr><td><a name="x">Topp</a> <a class="k" href="?l=1&a=26&country_id=160&club_id=8">Klubb &#198;&#9999999999;</a></td><td>12</td></tr></table>', '160');
  assert.equal(r.length, 1);
  assert.equal(r[0].id, '8');
  assert.equal(r[0].name, 'Klubb Æ');
});

test('tallene for et startsted gjelder alle turene, også når lista er kortet ned', async () => {
  const db = memD1(), env = { DB: db, TRACKS: { put: async () => {} } };
  db.raw.exec('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT)');
  await extSchema(db); await syncSchema(db); await flSchema(db);
  const f = (tripId, pilotExtId, date, km) => ({ tripId, pilotExtId, date, time: '12:00', durationSec: 600, distanceKm: km, startId: '10', countryId: '160', takeoff: 'Testheia', cls: 'PG', hasTrack: false });
  await importExt(db, 'eier', [{ extId: '1', name: 'Testpilot En', flClub: '7' }, { extId: '2', name: 'Testpilot To', flClub: '7' }],
    [f('900', '1', '2020-06-01', 88.5), f('901', '1', '2025-06-01', 3), f('902', '2', '2025-06-02', 4), f('903', '2', '2025-06-03', 0), { ...f('904', '1', '2025-06-04', 9), startId: '20' }]);
  const get = async (q) => extRoutes('/ext/flights', 'GET', null, env, new URL('https://flylogg.test/api/ext/flights?' + new URLSearchParams(q)), me, h);
  const r = await get({ start: '10', all: '1', limit: '2', totals: '1' });
  assert.deepEqual(r.flights.map((x) => x.tripId), ['903', '902']);
  assert.equal(r.limited, 2);
  // Den eldste turen er utenfor lista, men er rekorden
  assert.deepEqual(r.totals, { flights: 4, pilots: 2, sec: 2400, best: { id: 'fl-900', km: 88.5, pilot: 'Testpilot En' } });
  const all = await get({ start: '10', all: '1' });
  assert.equal(all.limited, undefined);
  assert.equal(all.totals, undefined);
});

// Klubblista med et startsted som bare er tekst hos kilden (uten lenke til registeret), etter et med lenke samme dag
test('startsted uten lenke i klubblista gir navnet uten ID, og ikke stedet over', async () => {
  const { rawRows } = await import('../../src/extsync.js');
  const list = `<table>
<tr><td bgcolor="white" colspan="6"><b>2026-07-10</b></td></tr>
<tr><td><a href="?l=1&amp;a=47&amp;country_id=160&amp;start_id=7">Norway : Testheia</a></td></tr>
${row('10:00', '111', '9010', 'Per Hansen', 'Klubb B', 'Vinge B', '01:00', '5')}
<tr><td bgcolor="white">Testland : Kystbakken &amp; sand</td></tr>
${row('13:50', '112', '9011', 'Ola Nordmann', 'Klubb B', 'Vinge C', '03:30<br>/ 10', '3.0')}
<tr><td bgcolor="white" colspan="6"><b>2026-07-09</b></td></tr>
<tr><td bgcolor="white">Testland : Kystbakken</td></tr>
${row('12:00', '112', '9012', 'Ola Nordmann', 'Klubb B', 'Vinge C', '00:20', '1')}
</table>`;
  const r = parseClubList(list);
  assert.deepEqual(r.flights.map((f) => [f.tripId, f.startId, f.takeoff]), [['9010', '7', 'Norway : Testheia'], ['9011', null, 'Testland : Kystbakken & sand'], ['9012', null, 'Testland : Kystbakken']]);
  assert.equal(r.flights[1].starts, 10);
  assert.equal(r.flights[1].durationSec, 210 * 60);
  // Rådataene tar med raden, så tolkingen gir det samme
  const again = parseClubList(rawRows(list, 'list'));
  assert.deepEqual(again.flights.map((f) => [f.tripId, f.startId, f.takeoff]), r.flights.map((f) => [f.tripId, f.startId, f.takeoff]));
});
