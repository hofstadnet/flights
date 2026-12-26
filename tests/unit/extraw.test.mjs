// Rådataene fra kilden (src/extsync.js): radene som lagres, at de tolkes likt som sidene, og at slettede piloter fjernes.
// Sidene er oppdiktede, i samme form som kilden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { rawRows, rawKey, saveRaw, forgetRaw, scrubRaw, scrubText, rawSchema, forgetOwner, parsePilotPage, parseClubList, parseStartList } from '../../src/extsync.js';
import { getText } from '../../src/r2text.js';

const head = '<html><head><title>Turkilde - Takeoffs - Norway - Testheia - Flights</title></head><body>'
  + '<table><tr><td>Logget inn som Eier Eiersen</td></tr></table><table>';
const clubRow = (time, uid, trip, name, glider) => `<tr>
  <td width="35">${time}<br></td>
  <td align="right"><a href="?l=1&amp;a=34&amp;user_id=${uid}&amp;trip_id=${trip}"><img src="yi.html?h7=k9r"><img src="yi.html?h7=e3u"></a></td>
  <td><a href="?l=1&amp;a=28&amp;user_id=${uid}">${name}</a> - <a href="?l=1&amp;a=43&amp;country_id=160&amp;club_id=8">Klubb A</a><br>${glider}</td>
  <td align="right">01:26</td><td align="right">10.1 km</td><td>Hemmelig kommentar</td></tr>`;
const startPage = `${head}
<tr><td colspan="6"><b>2026-07-10</b></td></tr>
${clubRow('16:29', '111', '9004', 'Per Hansen', 'Vinge B')}
<tr><td colspan="6"><b>2026-06-30</b></td></tr>
${clubRow('14:26', '101', '9003', 'Ola Nordmann', 'Vinge A')}
${clubRow('12:02', '100', '9002', 'Eier Eiersen', 'Vinge E')}
${clubRow('11:28', '222', '9001', 'Kari Nordmann', 'Vinge C')}
</table></body></html>`;
const listPage = `${head}
<tr><td colspan="6"><b>2026-06-30</b></td></tr>
<tr><td colspan="6"><a href="?l=1&amp;a=47&amp;country_id=160">Norway</a> : <a href="?l=1&amp;a=22&amp;country_id=160&amp;start_id=77">Testheia</a> (redigert av Redaktør Redaktørsen)</td></tr>
${clubRow('14:26', '101', '9003', 'Ola Nordmann', 'Vinge A')}
${clubRow('12:02', '100', '9002', 'Eier Eiersen', 'Vinge E')}
</table></body></html>`;
const pilotPage = `${head}
<tr><td><a href="?l=1&amp;a=34&amp;user_id=101&amp;trip_id=9003"><img src="yi.html?h7=e3u"></a></td>
  <td>2026-06-30 14:26 <a href="?l=1&amp;a=47&amp;country_id=160">Norway</a> : <a href="?a=22&amp;start_id=77">Testheia</a></td>
  <td>Vinge A</td><td>01:26</td><td>10.1 km</td><td>9.0 km</td><td>Hemmelig kommentar</td></tr>
</table></body></html>`;

test('pilotsiden: radene uten kommentar og sidetopp, og de tolkes likt som siden', () => {
  const raw = rawRows(pilotPage, 'pilot', { uid: '101' });
  assert.doesNotMatch(raw, /Hemmelig|Logget inn|Eier Eiersen|<title>/);
  assert.deepEqual(parsePilotPage(raw, '101'), parsePilotPage(pilotPage, '101'));
  assert.equal(rawRows(pilotPage, 'pilot', { uid: '999' }), null); // ingen turer for den piloten
});

test('klubblista: uten egne turer, kommentarer og redaktørnavn, og startstedet følger turene', () => {
  const raw = rawRows(listPage, 'list', { skip: (u) => u === '100' });
  assert.doesNotMatch(raw, /Hemmelig|Logget inn|Eier Eiersen|Redaktør/);
  const a = parseClubList(raw), b = parseClubList(listPage);
  assert.deepEqual(a.flights, b.flights.filter((f) => f.pilotExtId !== '100'));
  assert.equal(a.flights[0].startId, '77');
  assert.equal(a.flights[0].takeoff, 'Testheia');
});

test('startstedssiden: bare de valgte dagene, med tittelen, og de tolkes likt', () => {
  const raw = rawRows(startPage, 'start', { skip: (u) => u === '100', dates: ['2026-06-30'] });
  assert.doesNotMatch(raw, /Hemmelig|Logget inn|Per Hansen|Eier Eiersen/);
  assert.deepEqual(parseStartList(raw, '1', '160', ['2026-06-30']).flights,
    parseStartList(startPage, '1', '160', ['2026-06-30']).flights.filter((f) => f.pilotExtId !== '100'));
});

test('nøklene: per side, med år og side, og ingenting for ukjente sider', () => {
  assert.equal(rawKey('eier', { kind: 'pilot', uid: '101', offset: 1000 }), 'raw/eier/pilot/101/1000');
  assert.equal(rawKey('eier', { kind: 'list', club: '8', year: 2026 }), 'raw/eier/list/8/2026/0');
  assert.equal(rawKey('eier', { kind: 'start', startId: '1' }, '<tr><td>2025-05-01</td></tr>'), 'raw/eier/start/1/2025/0'); // året fra siden
  assert.equal(rawKey('eier', { kind: 'list', club: '../x' }), null);
  assert.equal(rawKey('eier', { kind: 'clubs' }), null);
});

function fakeR2() {
  const m = new Map();
  return {
    m,
    async put(k, v, o) { m.set(k, { v: new Uint8Array(v), o }); },
    async get(k) { const x = m.get(k); return x ? { customMetadata: x.o.customMetadata, arrayBuffer: async () => x.v.buffer, text: async () => new TextDecoder().decode(x.v) } : null; },
    async delete(k) { for (const x of [k].flat()) m.delete(x); },
    async list({ prefix = '', startAfter, limit = 1000, cursor }) {
      const all = [...m.keys()].filter((k) => k.startsWith(prefix) && (!startAfter || k > startAfter)).sort();
      const from = cursor ? +cursor : 0, page = all.slice(from, from + limit);
      return { objects: page.map((key) => ({ key })), truncated: from + limit < all.length, cursor: String(from + limit) };
    },
  };
}
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)');
  const stmt = (sql, a = []) => ({
    bind: (...b) => stmt(sql, b), first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a),
    all: async () => ({ results: db.prepare(sql).all(...a) }),
  });
  const d1 = { db, prepare: (sql) => stmt(sql), batch: async (list) => { db.exec('BEGIN'); try { for (const x of list) await x.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } };
  return d1;
}
async function envWithDb() {
  const env = { TRACKS: fakeR2(), DB: fakeD1() };
  await rawSchema(env.DB);
  return env;
}

test('en slettet pilot fjernes fra rådataene: egne sider med en gang, klubb- og startstedssider av jobben', async () => {
  const env = await envWithDb();
  assert.equal(await saveRaw(env, 'eier', { kind: 'pilot', uid: '101', html: pilotPage }), true);
  assert.equal(await saveRaw(env, 'eier', { kind: 'list', club: '8', year: '2026', html: listPage }, (u) => u === '100'), true);
  assert.equal(await saveRaw(env, 'eier', { kind: 'start', startId: '1', year: '2026', dates: ['2026-06-30'], html: startPage }), true);
  assert.equal(await saveRaw(env, 'annen', { kind: 'list', club: '8', year: '2026', html: listPage }), true);
  assert.equal(await saveRaw(env, 'eier', { kind: 'list', club: '8', html: '<html>ingen turer</html>' }), false);
  assert.match(await getText(env.TRACKS, 'raw/eier/list/8/2026/0'), /Ola Nordmann/);

  await forgetRaw(env, 'eier', ['fl-101']);
  assert.equal(env.TRACKS.m.has('raw/eier/pilot/101/0'), false);
  assert.match(await scrubRaw(env, 300), /rensket 2 sider$/);
  assert.equal(env.TRACKS.m.has('raw/eier/list/8/2026/0'), false); // bare piloten var igjen på klubbsiden
  const start = await getText(env.TRACKS, 'raw/eier/start/1/2026/0');
  assert.doesNotMatch(start, /Ola Nordmann|user_id=101/);
  assert.match(start, /Kari Nordmann/);
  assert.match(await getText(env.TRACKS, 'raw/annen/list/8/2026/0'), /Ola Nordmann/); // en annen eiers data røres ikke
  assert.equal(await scrubRaw(env), 'ingenting å gjøre');
});

test('jobben stopper ved grensen for kall og fortsetter der den slapp', async () => {
  const env = await envWithDb();
  for (let i = 0; i < 5; i++) await saveRaw(env, 'eier', { kind: 'list', club: String(10 + i), year: '2026', html: listPage });
  await forgetRaw(env, 'eier', ['fl-100']);
  let runs = 0;
  while ((await scrubRaw(env, 4)) !== 'ingenting å gjøre' && runs < 20) runs++;
  assert.ok(runs >= 2);
  for (let i = 0; i < 5; i++) assert.doesNotMatch(await getText(env.TRACKS, `raw/eier/list/${10 + i}/2026/0`), /user_id=100/);
  assert.equal(scrubText('<tr><td>a</td></tr>', ['1']), null);
});

test('en sletting mens jobben går, blir ikke borte', async () => {
  const env = await envWithDb();
  for (let i = 0; i < 3; i++) await saveRaw(env, 'eier', { kind: 'list', club: String(10 + i), year: '2026', html: listPage });
  await forgetRaw(env, 'eier', ['fl-100']);
  // Jobben går gjennom første del, så slettes en pilot til før neste kjøring
  assert.match(await scrubRaw(env, 4), /fortsetter$/);
  await forgetRaw(env, 'eier', ['fl-101']);
  for (let runs = 0; (await scrubRaw(env, 4)) !== 'ingenting å gjøre' && runs < 20; runs++);
  for (let i = 0; i < 3; i++) assert.equal(env.TRACKS.m.has(`raw/eier/list/${10 + i}/2026/0`), false); // begge pilotene er fjernet fra alle sidene
  assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS n FROM raw_scrub').get().n, 0);
});

test('køen fra før flyttes fra app_kv', async () => {
  const env = await envWithDb();
  await saveRaw(env, 'eier', { kind: 'list', club: '8', year: '2026', html: listPage });
  env.DB.db.prepare('INSERT INTO app_kv (key, value) VALUES (?, ?)').run('raw:scrub', JSON.stringify([{ owner: 'eier', uids: ['100', '101'], after: '' }]));
  assert.match(await scrubRaw(env), /rensket 1 sider$/);
  assert.equal(env.DB.db.prepare(`SELECT COUNT(*) AS n FROM app_kv WHERE key = 'raw:scrub'`).get().n, 0);
});

test('siden til en sperret pilot lagres ikke', async () => {
  const env = await envWithDb();
  assert.equal(await saveRaw(env, 'eier', { kind: 'pilot', uid: '101', html: pilotPage }, (u) => u === '101'), false);
  assert.equal(env.TRACKS.m.has('raw/eier/pilot/101/0'), false);
});

test('rådata og klubbspor slettes med brukeren', async () => {
  const env = await envWithDb();
  await saveRaw(env, 'eier', { kind: 'list', club: '8', year: '2026', html: listPage });
  await saveRaw(env, 'annen', { kind: 'list', club: '8', year: '2026', html: listPage });
  await env.TRACKS.put('x/eier/1', new Uint8Array([1]), {});
  await forgetRaw(env, 'eier', ['fl-100']);
  await forgetOwner(env, 'eier');
  assert.deepEqual([...env.TRACKS.m.keys()], ['raw/annen/list/8/2026/0']);
  assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS n FROM raw_scrub_pos').get().n, 0);
});
