// Modellvær til turene (src/weather.js): ruter, datoer, køen hos værtjenesten og den faste jobben.
// Værtjenesten er byttet ut med en falsk (FakeWx), og D1 er node:sqlite i minnet. Steder og turer er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { cellOf, wxDate, fromModelDay, wxAt, wxSchema, weatherJob, wxRoute, moveDays, VARS, MAX_NEW } from '../../src/weather.js';

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => db.prepare(x.sql).run(...x.a)), raw: db };
}
const NOW = Date.UTC(2026, 11, 24);

test('ruta er 0,1°, og bare hele datoer fra 1940 til en knapp uke siden har vær', () => {
  assert.equal(cellOf(61.234, 10.456), '61.2,10.5');
  assert.equal(cellOf(-0.04, 0.04), '0.0,0.0');
  assert.equal(cellOf(0, 0), null);
  assert.equal(cellOf('x', 10), null);
  assert.equal(cellOf(91, 10), null);
  assert.equal(wxDate('2026-06-01', NOW), true);
  assert.equal(wxDate('2026-12-20', NOW), false); // arkivet er ikke så langt ennå
  assert.equal(wxDate('2006-00-00', NOW), false);
  assert.equal(wxDate('1939-07-01', NOW), false);
});

// En dag i datakontrakten til værtjenesten: timene 6 til 21, med verdien f(time) for alle tallene
const contractDay = (cell, date, f = (h) => h) => ({ cell, lat: +cell.split(',')[0], lon: +cell.split(',')[1], date, model: 'reanalyse-test', tz: 'Europe/Oslo', elevation_m: 812,
  hours: Array.from({ length: 16 }, (_, k) => { const h = 6 + k, o = { time: `${date}T${String(h - 2).padStart(2, '0')}:00:00Z`, local_hour: h };
    for (const [name] of VARS) o[name] = f(h); o.dir_deg = 270; o.dewpoint_c = f(h) - 8; return o; }) });
const shortDay = (cell, date, f) => fromModelDay(contractDay(cell, date, f));

// Falsk værtjeneste med samme regler for køen som den ekte: dager som finnes, legges ikke i køen, og prio kan bare øke
class FakeWx {
  days = new Map(); need = new Map(); queued = []; imported = 0;
  async queueModelDays(pairs, prio = 0) {
    let n = 0;
    for (const [c, d] of pairs) {
      const k = c + '|' + d;
      if (this.days.has(k)) continue;
      if (!this.need.has(k) || this.need.get(k) < prio) { this.need.set(k, Math.max(prio, this.need.get(k) ?? 0)); this.queued.push([c, d, prio]); n++; }
    }
    return n;
  }
  async modelDay(cell, date) { const k = cell + '|' + date; return this.days.has(k) ? { day: this.days.get(k), queued: null } : { day: null, queued: this.need.has(k) ? this.need.get(k) : null }; }
  async importModelDays(rows) { for (const r of rows) { this.imported++; this.days.set(r.cell + '|' + r.date, contractDay(r.cell, r.date, (h) => r.data.w[h - 6])); } return rows.length; }
  async busyCells() { return []; }
  put(cell, date, f) { this.days.set(cell + '|' + date, contractDay(cell, date, f)); this.need.delete(cell + '|' + date); }
}

test('dagen fra værtjenesten blir det korte formatet, og tallene ved avgang får anslått skybase', () => {
  const d = shortDay('61.2,10.4', '2026-06-01');
  assert.equal(d.e, 812);
  assert.equal(d.h0, 6);
  assert.equal(d.w.length, 16);
  assert.equal(d.d[0], 270);
  const x = wxAt(d, 14);
  assert.equal(x.hour, 14);
  assert.equal(x.w, 14);
  assert.equal(x.base, 1000); // (14 - 6) * 125 m
  assert.equal(wxAt(d, 3).hour, 6); // utenfor timene: nærmeste
  assert.equal(fromModelDay(null), null);
  assert.equal(fromModelDay({ hours: [] }), null);
});

async function setup() {
  const db = memD1(), ext = memD1();
  db.raw.exec(`CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE users (id TEXT PRIMARY KEY, club TEXT);
    INSERT INTO users VALUES ('eier', 'k1'), ('venn', 'k1'), ('fremmed', 'k2');
    CREATE TABLE flights (id TEXT PRIMARY KEY, owner TEXT NOT NULL, date TEXT, visibility TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER);
    CREATE TABLE fl_sites (key TEXT PRIMARY KEY, start_id TEXT, lat REAL, lon REAL);
    CREATE TABLE fl_nocoord (start_id TEXT PRIMARY KEY, lat REAL, lon REAL);
    INSERT INTO fl_sites VALUES ('s1', '1', 61.21, 10.41);
    INSERT INTO fl_nocoord VALUES ('2', 62.01, 9.01);`);
  ext.raw.exec(`CREATE TABLE ext_flights (id TEXT NOT NULL, owner TEXT NOT NULL, pilot_id TEXT, date TEXT, time TEXT, data TEXT NOT NULL, PRIMARY KEY (owner, id));
    CREATE TABLE ext_track_stats (owner TEXT NOT NULL, id TEXT NOT NULL, v INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER, PRIMARY KEY (owner, id)) WITHOUT ROWID`);
  await wxSchema(db);
  const own = (id, date, data, owner = 'eier', vis = 'privat') => db.raw.prepare(`INSERT INTO flights VALUES (?, ?, ?, ?, ?, 0)
    ON CONFLICT(id) DO UPDATE SET date = excluded.date, data = excluded.data`).run(id, owner, date, vis, JSON.stringify({ id, date, ...data }));
  const club = (id, date, data) => ext.raw.prepare('INSERT INTO ext_flights VALUES (?, ?, ?, ?, ?, ?)').run(id, 'eier', 'fl-1', date, '12:00', JSON.stringify(data));
  const analysed = (id, to) => ext.raw.prepare('INSERT INTO ext_track_stats VALUES (?, ?, 1, ?, 0)').run('eier', id, JSON.stringify({ to }));
  const wx = new FakeWx();
  await db.prepare("INSERT INTO app_kv (key, value) VALUES ('wx:moved', 'done')").run();
  return { db, ext, own, club, analysed, wx };
}

test('den faste jobben finner dagene for egne turer og klubbturer og legger dem i køen hos værtjenesten', async () => {
  const { db, ext, own, club, wx } = await setup();
  own('a', '2026-06-01', { stats: { to: [61.24, 10.44, 800, 90] } }); // ruta 61.2,10.4
  own('b', '2026-06-03', { landingPos: { lat: 61.19, lon: 10.38 } }); // ruta 61.2,10.4, fra landingen
  own('c', '2026-06-03', {}); // uten posisjon: hoppes over
  club('fl-1', '2026-06-02', { startId: '1' }); // fra registeret: 61.2,10.4
  club('fl-2', '2026-06-02', { startId: '2' }); // anslått fra sporene: 62.0,9.0
  club('fl-3', '2026-06-02', { startId: '9', p0: [60.55, 8.55] }); // ukjent startsted: første punkt, ruta 60.6,8.6
  club('fl-4', '2006-00-00', { startId: '1' }); // ukjent dato
  assert.match(await weatherJob({ DB: db, WX: wx }, { ext, now: NOW }), /^5 nye i køen/);
  assert.deepEqual(wx.queued.map((q) => q.slice(0, 2)).sort(), [['60.6,8.6', '2026-06-02'], ['61.2,10.4', '2026-06-01'], ['61.2,10.4', '2026-06-02'],
    ['61.2,10.4', '2026-06-03'], ['62.0,9.0', '2026-06-02']]);
  // Neste kjøring: bare nye turer, og dagen som finnes, kommer ikke i køen igjen
  wx.put('61.2,10.4', '2026-06-01');
  club('fl-5', '2026-06-01', { startId: '1' });
  assert.match(await weatherJob({ DB: db, WX: wx }, { ext, now: NOW }), /^0 nye i køen/);
});

test('uten værtjenesten gjør jobben ingenting, og markørene står', async () => {
  const { db, own } = await setup();
  own('a', '2026-06-01', { stats: { to: [61.2, 10.4] } });
  assert.equal(await weatherJob({ DB: db }, { now: NOW }), 'venter på værtjenesten');
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM app_kv WHERE key LIKE 'wx:own%'").get().n, 0);
});

test('flyttingen tar de lagrede dagene i bolker og så køen, én gang', async () => {
  const { db, wx } = await setup();
  db.raw.prepare("DELETE FROM app_kv WHERE key = 'wx:moved'").run();
  const ins = db.raw.prepare('INSERT INTO wx_days VALUES (?, ?, ?, 0)');
  for (let i = 0; i < 1203; i++) ins.run(`6${Math.floor(i / 400)}.0,10.0`, new Date(Date.UTC(2020, 0, 1) + (i % 400) * 864e5).toISOString().slice(0, 10), JSON.stringify(shortDay('61.2,10.4', '2020-01-01')));
  db.raw.prepare('INSERT INTO wx_need (cell, date, prio, tries) VALUES (?, ?, ?, 0)').run('61.2,10.4', '2026-05-01', 1);
  db.raw.prepare('INSERT INTO wx_need (cell, date, prio, tries) VALUES (?, ?, ?, 3)').run('61.2,10.4', '2026-05-02', 0); // gitt opp
  assert.equal(await moveDays({ DB: db, WX: wx }, { batches: 2 }), 1000);
  assert.equal(wx.need.size, 0, 'køen flyttes til slutt');
  assert.equal(await moveDays({ DB: db, WX: wx }, { batches: 2 }), 203);
  assert.equal(wx.imported, 1203);
  assert.deepEqual([...wx.need], [['61.2,10.4|2026-05-01', 1]]);
  assert.equal(await moveDays({ DB: db, WX: wx }), null);
});

test('API-et: lagret vær med tallene for timen, ellers settes dagen først i køen', async () => {
  const { db, own, wx } = await setup();
  own('a', '2026-06-01', { stats: { to: [61.21, 10.43] } });
  own('b', '2026-12-22', { stats: { to: [61.21, 10.43] } });
  const h = { json: (o) => o, err: (status, message) => ({ status, message }) };
  const get = (q) => wxRoute({ DB: db, WX: wx }, new URL('https://flylogg.test/api/wx?' + new URLSearchParams(q)), h, { id: 'eier' }, NOW);
  assert.equal((await get({ lat: 'x', lon: '1', date: '2026-06-01' })).status, 400);
  assert.equal((await get({ lat: '61.2', lon: '10.4', date: '2026-6-1' })).status, 400);
  assert.deepEqual(await get({ lat: '61.2', lon: '10.4', date: '2026-12-22' }), { cell: '61.2,10.4', date: '2026-12-22', day: null, later: true });
  assert.deepEqual(await get({ lat: '61.21', lon: '10.44', date: '2026-06-01' }), { cell: '61.2,10.4', date: '2026-06-01', day: null, queued: true });
  assert.deepEqual(wx.queued, [['61.2,10.4', '2026-06-01', 1]]);
  wx.put('61.2,10.4', '2026-06-01');
  const r = await get({ lat: '61.2', lon: '10.4', date: '2026-06-01', hour: '15' });
  assert.equal(r.at.hour, 15);
  assert.equal(r.at.w, 15);
});

test('API-et: høyst så mange nye dager i køen per bruker i døgnet, og dager som alt venter, teller ikke', async () => {
  const { db, own, wx } = await setup();
  for (let i = 0; i <= MAX_NEW + 1; i++) own('t' + i, new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10), { stats: { to: [61.2, 10.4] } }, 'eier', 'offentlig');
  const h = { json: (o) => o, err: (status, message) => ({ status, message }) };
  const get = (i, id, now = NOW) => wxRoute({ DB: db, WX: wx }, new URL(`https://flylogg.test/api/wx?lat=61.2&lon=10.4&date=${new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)}`), h, { id }, now);
  for (let i = 0; i < MAX_NEW; i++) assert.equal((await get(i, 'a-1')).queued, true);
  assert.equal((await get(0, 'a-1')).queued, true); // venter alt
  assert.equal((await get(MAX_NEW, 'a-1')).limited, true);
  assert.equal(wx.need.size, MAX_NEW);
  assert.equal((await get(MAX_NEW, 'b-2')).queued, true); // en annen bruker
  assert.equal((await get(MAX_NEW + 1, 'a-1', NOW + 864e5)).queued, true); // neste dag
});

test('API-et svarer bare for dager der brukeren kan se en tur nær ruta, og setter ikke andre dager i køen', async () => {
  const { db, own, wx } = await setup();
  const h = { json: (o) => o, err: (status, message) => ({ status, message }) };
  const get = (who, date, lat = 61.2, lon = 10.4) => wxRoute({ DB: db, WX: wx }, new URL(`https://flylogg.test/api/wx?lat=${lat}&lon=${lon}&date=${date}`), h, who, NOW);
  const eier = { id: 'eier', club: 'k1' }, venn = { id: 'venn', club: 'k1' }, fremmed = { id: 'fremmed', club: 'k2' }, uten = { id: 'ny', club: null };
  own('p', '2026-06-01', { stats: { to: [61.22, 10.41] } }); // privat
  own('k', '2026-06-02', { stats: { to: [61.22, 10.41] } }, 'eier', 'klubb');
  own('o', '2026-06-03', { landingPos: { lat: 60.6, lon: 9.9 } }, 'eier', 'offentlig'); // bare landingen, på en lang tur
  assert.equal((await get(eier, '2026-06-01')).queued, true);
  assert.equal((await get(venn, '2026-06-01')).status, 404); // privat
  assert.equal((await get(venn, '2026-06-02')).queued, true); // samme klubb
  assert.equal((await get(fremmed, '2026-06-02')).status, 404);
  assert.equal((await get(uten, '2026-06-02')).status, 404);
  assert.equal((await get(fremmed, '2026-06-03')).queued, true); // delt med alle, landingen innen 1,5°
  assert.equal((await get(eier, '2026-06-01', 63.4, 10.4)).status, 404); // turen er et annet sted
  assert.equal((await get(eier, '2026-06-04')).status, 404); // ingen tur den dagen
  wx.put('61.2,10.4', '2026-06-05');
  assert.equal((await get(eier, '2026-06-05')).status, 404); // lagret vær røper ikke at noen har fløyet der
  assert.deepEqual([...wx.need.keys()].map((k) => k.split('|')[1]).sort(), ['2026-06-01', '2026-06-02', '2026-06-03']);
});

test('API-et: dager som ennå ligger her, vises til flyttingen er ferdig', async () => {
  const { db, own, wx } = await setup();
  own('a', '2026-06-01', { stats: { to: [61.21, 10.43] } });
  db.raw.prepare("UPDATE app_kv SET value = '61.0,10.0|2020-01-01' WHERE key = 'wx:moved'").run();
  db.raw.prepare('INSERT INTO wx_days VALUES (?, ?, ?, 0)').run('61.2,10.4', '2026-06-01', JSON.stringify(shortDay('61.2,10.4', '2026-06-01')));
  const h = { json: (o) => o, err: (status, message) => ({ status, message }) };
  const r = await wxRoute({ DB: db, WX: wx }, new URL('https://flylogg.test/api/wx?lat=61.2&lon=10.4&date=2026-06-01&hour=9'), h, { id: 'eier' }, NOW);
  assert.equal(r.at.w, 9);
  assert.equal(wx.queued.length, 0);
});

test('turer som får posisjon eller analyse senere, og turer uten spor fra et kjent startsted, får vær i neste runde', async () => {
  const { db, ext, own, club, analysed, wx } = await setup();
  const got = () => wx.queued.splice(0).map((q) => q.slice(0, 2)).sort();
  own('a', '2026-06-01', {}); // ingen posisjon ennå
  own('b', '2026-06-02', { extRef: { startId: '1' } }); // uten spor, startstedet er kjent: 61.2,10.4
  club('fl-1', '2026-06-03', { startId: '1' });
  analysed('fl-1', [60.31, 7.31, 900, 180]); // avgangen i sporet går foran registeret
  await weatherJob({ DB: db, WX: wx }, { ext, now: NOW });
  assert.deepEqual(got(), [['60.3,7.3', '2026-06-03'], ['61.2,10.4', '2026-06-02']]);
  // Turen får posisjon (samme rowid), og en klubbtur får analyse av sporet
  own('a', '2026-06-01', { stats: { to: [62.51, 6.11] } });
  club('fl-2', '2026-06-04', { p0: [59.9, 10.7] });
  await weatherJob({ DB: db, WX: wx }, { ext, now: NOW + 3600e3 });
  assert.deepEqual(got(), [['59.9,10.7', '2026-06-04']]); // ny tur; runden starter ikke på nytt før det har gått et døgn
  analysed('fl-2', [59.71, 10.51, 400, 0]);
  await weatherJob({ DB: db, WX: wx }, { ext, now: NOW + 864e5 + 1 });
  assert.deepEqual(got(), [['59.7,10.5', '2026-06-04'], ['62.5,6.1', '2026-06-01']]);
});

test('API-et: svarer ikke værtjenesten, kommer været senere, og ingenting telles', async () => {
  const { db, own } = await setup();
  own('a', '2026-06-01', { stats: { to: [61.21, 10.43] } });
  const h = { json: (o) => o, err: (status, message) => ({ status, message }) };
  const down = { modelDay: async () => { throw new Error('nede'); }, queueModelDays: async () => { throw new Error('nede'); } };
  const r = await wxRoute({ DB: db, WX: down }, new URL('https://flylogg.test/api/wx?lat=61.2&lon=10.4&date=2026-06-01'), h, { id: 'eier' }, NOW);
  assert.deepEqual(r, { cell: '61.2,10.4', date: '2026-06-01', day: null, later: true });
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM app_kv WHERE key = 'wx:new'").get().n, 0);
});
