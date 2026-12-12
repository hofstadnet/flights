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
  assert.deepEqual(r.pilots.find((p) => p.extId === '101'), { extId: '101', name: 'Ola Nordmann', club: 'Klubb A' });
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
      hidden INTEGER DEFAULT 0, linked_user TEXT, first_seen INTEGER, updated_at INTEGER, full_at INTEGER, merged_into TEXT, scope TEXT, PRIMARY KEY (owner, id));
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
