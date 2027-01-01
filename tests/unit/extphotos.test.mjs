// Bildene på klubbturene (src/extphotos.js): ikonet i turlistene, og jobben som merker turene i rådataene som ble hentet
// før bildene ble tatt med. Rutene prøves i tests/unit/worker.test.mjs. Alle turer, piloter og adresser er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { parseClubList, parsePilotPage, rawRows, PHOTO_ICON } from '../../src/extsync.js';
import { extSchema, importExt } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';
import { photoTrips, markPhotos, photoScanJob } from '../../src/extphotos.js';
import { putText } from '../../src/r2text.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => ({ meta: { changes: Number(db.prepare(x.sql).run(...x.a).changes) } })), raw: db };
}
function memR2() {
  const m = new Map();
  return {
    m,
    async put(k, v, o = {}) { m.set(k, { v: typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array(v), o }); },
    async get(k) { const x = m.get(k); return x ? { customMetadata: x.o.customMetadata || {}, body: new Blob([x.v]).stream(), arrayBuffer: async () => x.v.slice().buffer, text: async () => new TextDecoder().decode(x.v) } : null; },
    async list({ prefix = '', cursor, limit = 1000 } = {}) {
      const keys = [...m.keys()].filter((k) => k.startsWith(prefix)).sort(), from = cursor ? +cursor : 0;
      const objects = keys.slice(from, from + limit).map((key) => ({ key }));
      return { objects, truncated: from + limit < keys.length, cursor: String(from + limit) };
    },
  };
}
// Klubbens turliste i samme form som kilden: datorad, startstedrad og turer, med og uten bildeikonet
const row = (uid, trip, photo) => `<tr><td>12:00<br></td><td><a href='?l=1&a=34&user_id=${uid}&trip_id=${trip}'><img border='0' src='yi.html?h7=k9r'>${photo ? `<img border='0' src='yi.html?h7=${PHOTO_ICON}'>` : ''}<img border='1' src='yi.html?h7=e3u' height='25' alt='View trip'></a></td>
  <td><a href='?l=1&a=28&user_id=${uid}'>Testpilot ${uid}</a><br>Testvinge</td><td>00:44</td><td>7.0 km</td><td>kommentar</td></tr>`;
const list = `<table><tr><td>2026-08-24</td></tr><tr><td><a href="?a=47&amp;country_id=160&amp;start_id=5">Testheia</a></td></tr>
${row(501, 9101, true)}${row(502, 9102, false)}</table>`;

test('turlistene: bildeikonet gir photo, andre turer får ikke feltet, og klassen er den samme', () => {
  const r = parseClubList(list);
  assert.equal(r.flights[0].photo, true);
  assert.equal('photo' in r.flights[1], false, 'data for turer uten bilde er uendret');
  assert.equal(r.flights[0].cls, 'PG');
  assert.equal(r.flights[0].hasTrack, true);
  const p = parsePilotPage(`<table><tr><td><img src='yi.html?h7=${PHOTO_ICON}'><img src='yi.html?h7=e3u'></td><td><a href='?l=1&a=34&user_id=7&trip_id=55'>x</a> 2026-05-01 12:00</td><td>Vinge</td><td>01:00</td><td>1 km</td><td>2 km</td><td>k</td></tr></table>`, '7');
  assert.equal(p.flights[0].photo, true);
  // Rådataene tar med ikonet, så jobben finner turen igjen
  assert.deepEqual(photoTrips(rawRows(list, 'list')), ['9101']);
});

test('jobben merker turene med bilde fra rådataene én gang, og bare turer som finnes', async () => {
  const db = memD1(), kv = memD1(), TRACKS = memR2();
  kv.raw.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  await extSchema(db); await syncSchema(db);
  const r = parseClubList(list);
  // Turene hentet før bildene ble tatt med: uten photo
  await importExt(db, 'eier', r.pilots, r.flights.map(({ photo, ...f }) => f));
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM ext_photos').get().n, 0);
  await putText(TRACKS, 'raw/eier/list/8/2026/0', rawRows(list, 'list'));
  await putText(TRACKS, 'raw/eier/list/8/2025/0', rawRows(list.replace('9101', '9199'), 'list')); // turen finnes ikke
  const a = await photoScanJob({ TRACKS }, db, kv, 1);
  assert.equal(a.done, false);
  const b = await photoScanJob({ TRACKS }, db, kv, 1);
  assert.equal(b.done, true);
  assert.equal(a.marked + b.marked, 1);
  assert.deepEqual(db.raw.prepare('SELECT id, state FROM ext_photos').all().map((x) => ({ ...x })), [{ id: 'fl-9101', state: 0 }]);
  assert.equal(JSON.parse(db.raw.prepare("SELECT data FROM ext_flights WHERE id = 'fl-9101'").get().data).photo, true);
  assert.equal(JSON.parse(db.raw.prepare("SELECT data FROM ext_flights WHERE id = 'fl-9102'").get().data).photo, undefined);
  // Ferdig: neste kjøring gjør ingenting, og en tur som alt er merket, skrives ikke på nytt
  assert.deepEqual(await photoScanJob({ TRACKS }, db, kv), { done: true });
  assert.equal(await markPhotos(db, 'eier', ['9101']), 0);
  // En ny import med bildet endrer ikke turen (samme data)
  const again = await importExt(db, 'eier', r.pilots, r.flights);
  assert.equal(again, 0);
});
