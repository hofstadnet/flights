// Turer på samme rute (public/js/routes.js) og klubbturene på samme rute (GET /ext/track-stats/route i src/extstats.js).
// Oppdiktede steder, piloter og turer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import '../../public/js/routes.js';
import { extSchema } from '../../src/ext.js';
import { syncSchema } from '../../src/extsync.js';
import { flSchema } from '../../src/flsites.js';
import { extStatsRoutes } from '../../src/extstats.js';

const { Routes } = globalThis;
const M_LAT = 111320, mLon = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);
// Et punkt x meter øst og y meter nord for et oppdiktet sted
const at = (x, y, o = [61, 10]) => [+(o[0] + y / M_LAT).toFixed(5), +(o[1] + x / mLon(o[0])).toFixed(5)];
// En tur som stats: avgang, termikk langs en rett linje mot bearing (grader) og landing etter km
const flight = (km, bearing, { from = [0, 0], th = 6, wobble = 0 } = {}) => {
  const b = (bearing * Math.PI) / 180, p = (f, w = 0) => at(from[0] + Math.sin(b) * km * 1000 * f + Math.cos(b) * w, from[1] + Math.cos(b) * km * 1000 * f - Math.sin(b) * w);
  return { to: [...p(0), 900, bearing], th: Array.from({ length: th }, (_, i) => [...p((i + 1) / (th + 1), i % 2 ? wobble : -wobble), 2, 300, 1800]), ld: [...p(1), 100] };
};

test('samme rute fra et annet startsted er lik, og motsatt retning, annen retning og mye kortere tur er ikke', () => {
  const b = Routes.base(Routes.line(flight(40, 45)));
  assert.ok(b.lim > 9000 && b.lim < 11000, 'grensen er en firedel av lengden');
  // Samme linje, startet 2 km lenger sør og med termikken litt til sidene
  const near = Routes.match(b, Routes.line(flight(42, 45, { from: [0, -2000], wobble: 1500, th: 11 })));
  assert.ok(near && near.d < 4000, 'samme rute');
  assert.equal(Routes.match(b, Routes.line(flight(40, 135))), null, 'annen retning');
  // Motsatt vei: start der den andre landet. Start og landing er langt fra hverandre.
  const back = flight(40, 225, { from: [Math.sin(Math.PI / 4) * 40000, Math.cos(Math.PI / 4) * 40000] });
  assert.equal(Routes.match(b, Routes.line(back)), null, 'motsatt retning');
  assert.equal(Routes.match(b, Routes.line(flight(12, 45))), null, 'mye kortere');
  // En tur ut og tilbake er ikke samme rute som en tur ut, selv med samme lengde fra start
  const outBack = { to: flight(40, 45).to, th: [...flight(40, 45).th, ...[...flight(40, 45).th].reverse()], ld: flight(40, 45).to };
  assert.equal(Routes.match(b, Routes.line(outBack)), null, 'ut og tilbake');
});

test('samme vei: turen som landet tidligere, og den som fløy lenger, er med, men ikke motsatt vei eller en kort tur', () => {
  const b = Routes.base(Routes.line(flight(40, 45)));
  const half = Routes.similar(b, Routes.line(flight(20, 45, { th: 3, wobble: 600 })));
  assert.equal(half?.kind, 'shorter');
  assert.ok(half.reach > 0.4 && half.reach < 0.6, String(half.reach));
  const more = Routes.similar(b, Routes.line(flight(80, 45, { th: 12 })));
  assert.equal(more?.kind, 'longer');
  assert.equal(Routes.similar(b, Routes.line(flight(40, 45, { from: [500, 0] })))?.kind, 'same');
  // Samme rute kommer foran samme vei
  assert.ok(Routes.similar(b, Routes.line(flight(40, 45))).score < half.score);
  assert.equal(Routes.similar(b, Routes.line(flight(20, 225))), null, 'motsatt vei fra samme start');
  assert.equal(Routes.similar(b, Routes.line(flight(20, 100))), null, 'annen retning');
  assert.equal(Routes.similar(b, Routes.line(flight(2, 45))), null, 'lokal tur');
  // Motsatt vei langs hele ruta: starter der den andre landet
  const back = flight(30, 225, { from: [Math.sin(Math.PI / 4) * 40000, Math.cos(Math.PI / 4) * 40000] });
  assert.equal(Routes.similar(b, Routes.line(back)), null);
  // Startet lenger ute langs ruta (et annet startsted 10 km ut) og fløy samme vei
  const late = Routes.similar(b, Routes.line(flight(30, 45, { from: [Math.sin(Math.PI / 4) * 10000, Math.cos(Math.PI / 4) * 10000] })));
  assert.equal(late?.late, true);
  // Startet før og fortsatte forbi: ruta det sammenlignes med, ligger inni den
  assert.equal(Routes.similar(b, Routes.line(flight(70, 45, { from: [-Math.sin(Math.PI / 4) * 10000, -Math.cos(Math.PI / 4) * 10000] })))?.kind, 'longer');
  // Glid uten termikk: bare start og landing, 11 km vestover med landingen 2 km lenger sør, er samme vei
  const glide = Routes.base(Routes.line({ to: [...at(0, 0), 500], ld: [...at(-11200, 1800), 0], th: [] }));
  assert.ok(Routes.similar(glide, Routes.line({ to: [...at(-600, -600), 500], ld: [...at(-9400, -2000), 0], th: [] })));
  assert.equal(Routes.similar(glide, Routes.line({ to: [...at(-9400, -2000), 500], ld: [...at(-600, -600), 0], th: [] })), null, 'motsatt vei');
  // Filteret i databasen slipper gjennom alt som kan være likt
  assert.ok(Routes.minExtent(b) <= 0.2 * 40000 + 1);
});

test('lokale turer: grensen er minst 1,5 km, og en tur et annet sted er ikke med', () => {
  const b = Routes.base(Routes.line(flight(0.8, 90)));
  assert.equal(b.lim, Routes.MIN_M);
  assert.ok(Routes.match(b, Routes.line(flight(1.1, 80, { from: [300, 200] }))));
  assert.equal(Routes.match(b, Routes.line(flight(0.8, 90, { from: [6000, 0] }))), null);
  // Uten avgang eller landing er det ingen rute
  assert.equal(Routes.line({ to: null, ld: [61, 10] }), null);
  assert.equal(Routes.match(b, null), null);
});

test('ruta som tekst tåler bare tall, og høyst 64 punkter', () => {
  const l = Routes.line(flight(20, 10));
  const back = Routes.decode(Routes.encode(l));
  assert.equal(back.length, Routes.N);
  assert.ok(Routes.dist(back[0], l[0]) < 20 && Routes.dist(back[back.length - 1], l[l.length - 1]) < 20);
  for (const bad of ['', '61,10', '61,10;x,y', '61,10;91,10', '61,10;61,10<b>', Array(65).fill('61,10').join(';'), null]) assert.equal(Routes.decode(bad), null, String(bad));
});

function memD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, a = []) => ({ sql, a, bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }),
    first: async () => db.prepare(sql).get(...a) ?? null, run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: r.changes } }; } });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((x) => ({ meta: { changes: db.prepare(x.sql).run(...x.a).changes } })), raw: db };
}
const h = { json: (o) => o, err: (status, message) => ({ status, message }), readBody: async (req) => req.body };

test('klubbturene på samme rute: fra startsteder i nærheten, de likeste først, uten skjulte piloter og andre ruter', async () => {
  const db = memD1(), main = memD1();
  await extSchema(db); await syncSchema(db); await flSchema(main);
  // Tre oppdiktede startsteder: ett ved avgangen, ett 2 km unna og ett 30 km unna
  const site = (id, xy) => { const [lat, lon] = at(...xy); main.raw.prepare(`INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon) VALUES (?, ?, '160', ?, ?, ?)`).run('s' + id, id, 'Testtopp ' + id, lat, lon); };
  site('71', [0, 0]); site('72', [0, -2000]); site('73', [30000, -30000]);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, hidden) VALUES ('fl-1', 'eier', 'ext', '1', 'Testpilot', 0), ('fl-2', 'eier', 'ext', '2', 'Skjult', 1)`);
  const add = (id, start, s, { pilot = 'fl-1', date = '2026-06-01' } = {}) => {
    db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved) VALUES (?, 'eier', ?, ?, '12:00', ?, 1, 1)`)
      .run(id, pilot, date, JSON.stringify({ startId: start, cls: 'PG', glider: 'Testvinge', takeoff: 'Testtopp ' + start }));
    db.raw.prepare(`INSERT INTO ext_track_stats (owner, id, v, data, at) VALUES ('eier', ?, 2, ?, 0)`).run(id, JSON.stringify({ ...s, dur: 3600, xc: { km: 40 }, maxDist: s.ld ? Routes.extent(Routes.line(s)) : null }));
  };
  add('fl-10', '71', flight(40, 45, { wobble: 800 }));
  add('fl-11', '72', flight(41, 45, { from: [0, -2000] }), { date: '2026-06-02' });
  add('fl-12', '71', flight(40, 135)); // annen retning
  add('fl-13', '71', flight(40, 45), { pilot: 'fl-2' }); // skjult pilot
  add('fl-14', '73', flight(40, 45, { from: [30000, -30000] })); // samme retning, men langt unna
  add('fl-15', '71', { none: 1 });
  add('fl-16', '71', flight(20, 45, { th: 3 }), { date: '2026-06-03' }); // samme vei, landet tidligere
  add('fl-17', '71', flight(1, 45, { th: 1 }), { date: '2026-06-04' }); // lokal tur: tas bort i spørringen
  const route = (q) => extStatsRoutes('/ext/track-stats/route', 'GET', {}, { DB: main }, new URL('https://flylogg.test/api/ext/track-stats/route?' + q), { id: 'eier' }, h, { db, moving: false });
  const r = await route('r=' + Routes.encode(Routes.line(flight(40, 45))));
  assert.equal(r.sites, 2);
  assert.deepEqual(r.flights.map((x) => x.trip), ['10', '11', '16']);
  assert.deepEqual(r.flights.map((x) => x.kind), ['same', 'same', 'shorter']);
  assert.equal(r.read, 4, 'den lokale turen og den uten analyse leses ikke');
  assert.ok(r.flights.every((x) => x.pilot === 'Testpilot' && x.glider === 'Testvinge' && x.d >= 0 && x.to.length === 2 && x.ld.length === 2));
  assert.ok(r.flights[0].score <= r.flights[1].score);
  assert.equal((await route('r=61,10')).status, 400);
  // Ingen startsteder i nærheten: ingen turer, og klubbdatabasen leses ikke
  assert.deepEqual(await route('r=' + Routes.encode(Routes.line(flight(40, 45, { from: [-200000, 0] })))), { flights: [], sites: 0, read: 0 });
});

// Et oppdiktet spor: punkter hver 50 m langs linjen gjennom punktene (meter øst og nord), med en runde sirkling ved start
const track = (xy, { circle = 0 } = {}) => {
  const out = [];
  for (let k = 0; k < circle * 24; k++) { const a = (k / 24) * 2 * Math.PI; out.push(at(xy[0][0] + 150 * Math.sin(a), xy[0][1] + 150 - 150 * Math.cos(a))); }
  for (let i = 1; i < xy.length; i++) {
    const [x0, y0] = xy[i - 1], [x1, y1] = xy[i], n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 50));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) out.push(at(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n));
  }
  return out.map(([lat, lon]) => ({ lat, lon }));
};
const kmlOf = (t) => `<kml><Placemark><LineString><coordinates>${t.map((p) => `${p.lon},${p.lat},500`).join(' ')}</coordinates></LineString></Placemark></kml>`;
// Turen det sammenlignes med: først 1 km nord langs ryggen, så 11 km vest, uten termikk
const BASE = [[0, 0], [0, 1000], [-11000, 2000]];

test('sporene: samme vei langs samme rygg er med, men ikke langs en rygg 3 km unna, motsatt vei eller en lokal tur', () => {
  const bp = Routes.prep(track(BASE, { circle: 2 }));
  assert.equal(bp.local, false);
  assert.ok(bp.w > 1000 && bp.w < 1300, 'korridoren er en tidel av hvor langt turen gikk: ' + bp.w);
  // Samme vei 200 m ved siden av, og landet halvveis
  const half = Routes.check(bp, track([[0, 0], [0, 1200], [-5500, 1700]], { circle: 3 }));
  assert.equal(half?.kind, 'shorter');
  assert.ok(half.reach > 0.35 && half.reach < 0.65 && half.d < 400, JSON.stringify(half));
  assert.equal(Routes.check(bp, track([[0, 0], [0, 900], [-11200, 2100]]))?.kind, 'same');
  assert.equal(Routes.check(bp, track([[0, 0], [0, 1000], [-11000, 2000], [-20000, 2500]]))?.kind, 'longer');
  // Samme start og retning, men langs en rygg 3 km lenger sør: linjen fra start til landing ligner, sporet gjør det ikke
  assert.equal(Routes.check(bp, track([[0, 0], [0, -2000], [-11000, -1000]])), null, 'annen rygg');
  assert.equal(Routes.check(bp, track([[-11000, 2000], [0, 1000], [0, 0]])), null, 'motsatt vei');
  assert.equal(Routes.check(bp, track([[0, 0], [0, 1000], [-2000, 1200]])), null, 'for kort (under 3 km)');
  assert.equal(Routes.check(bp, track([[0, 0], [300, 300]])), null, 'lokal tur');
  // Bilturen før avgangen tas bort med avgang og landing fra analysen
  const drive = [...track([[5000, -5000], [0, 0]]), ...track([[0, 0], [0, 900], [-11200, 2100]])];
  assert.notEqual(Routes.check(bp, drive)?.kind, 'same', 'med bilturen ser den ut til å ha startet et annet sted');
  assert.equal(Routes.check(bp, drive, { to: at(0, 0), ld: at(-11200, 2100) })?.kind, 'same', 'uten bilturen');
  // Lokale turer: like når begge holdt seg ved start og landet på samme sted
  const loc = Routes.prep(track([[0, 0], [400, 300], [800, 0]]));
  assert.equal(loc.local, true);
  assert.equal(Routes.check(loc, track([[0, 0], [500, 200], [700, 100]]))?.kind, 'same');
  assert.equal(Routes.check(loc, track([[0, 0], [400, 300], [800, 2500]])), null, 'landet et annet sted');
  // Strekningen sendt til serveren som 64 punkter gir samme svar
  const sent = Routes.prep(Routes.decode(Routes.encode(bp.pts, Routes.MAX_POINTS)), bp.ext);
  assert.equal(Routes.check(sent, track([[0, 0], [0, 1200], [-5500, 1700]], { circle: 3 }))?.kind, 'shorter');
  assert.equal(Routes.check(sent, track([[0, 0], [0, -2000], [-11000, -1000]])), null);
});

test('klubbturene på samme vei kontrolleres mot sporene sine: turen langs en annen rygg faller ut', async () => {
  const db = memD1(), main = memD1();
  await extSchema(db); await syncSchema(db); await flSchema(main);
  const [lat, lon] = at(0, 0);
  main.raw.prepare(`INSERT INTO fl_sites (key, start_id, country_id, name, lat, lon) VALUES ('s81', '81', '160', 'Testtopp 81', ?, ?)`).run(lat, lon);
  db.raw.exec(`INSERT INTO ext_pilots (id, owner, source, ext_id, name, hidden) VALUES ('fl-1', 'eier', 'ext', '1', 'Testpilot', 0)`);
  const tracks = new Map();
  const add = (id, xy, date) => {
    const t = track(xy), s = { to: [t[0].lat, t[0].lon, 500, 0], th: [], ld: [t[t.length - 1].lat, t[t.length - 1].lon, 0] };
    db.raw.prepare(`INSERT INTO ext_flights (id, owner, pilot_id, date, time, data, has_track, track_saved) VALUES (?, 'eier', 'fl-1', ?, '12:00', ?, 1, 1)`)
      .run(id, date, JSON.stringify({ startId: '81', cls: 'PG', glider: 'Testvinge', takeoff: 'Testtopp 81' }));
    db.raw.prepare(`INSERT INTO ext_track_stats (owner, id, v, data, at) VALUES ('eier', ?, 2, ?, 0)`).run(id, JSON.stringify({ ...s, dur: 3600, xc: { km: 11 }, maxDist: Routes.extent(Routes.line(s)) }));
    tracks.set('x/eier/' + id.slice(3), kmlOf(t));
  };
  add('fl-20', [[0, 0], [0, 1100], [-6000, 1800]], '2026-06-01'); // samme rygg, landet tidligere
  add('fl-21', [[0, 0], [0, -2000], [-11000, -1000]], '2026-06-02'); // annen rygg: rett linje fra start til landing ligner
  add('fl-22', [[0, 0], [0, 1000], [-11000, 2100]], '2026-06-03'); // samme rute
  const TRACKS = { get: async (k) => (tracks.has(k) ? { customMetadata: {}, text: async () => tracks.get(k) } : null) };
  const route = (q) => extStatsRoutes('/ext/track-stats/route', 'GET', {}, { DB: main, TRACKS }, new URL('https://flylogg.test/api/ext/track-stats/route?' + q), { id: 'eier' }, h, { db, moving: false });
  const base = track(BASE), bp = Routes.prep(base);
  const r0 = Routes.line({ to: [base[0].lat, base[0].lon], th: [], ld: [base[base.length - 1].lat, base[base.length - 1].lon] });
  // Uten sporet: bare linjene fra analysen, og turen langs den andre ryggen er med
  const rough = await route('r=' + Routes.encode(r0));
  assert.ok(rough.flights.some((x) => x.trip === '21'), 'grovt utvalg');
  const r = await route(new URLSearchParams({ r: Routes.encode(r0), c: Routes.encode(bp.pts, Routes.MAX_POINTS), e: String(Math.round(bp.ext)) }).toString());
  assert.deepEqual(r.flights.map((x) => [x.trip, x.kind]), [['22', 'same'], ['20', 'shorter']]);
  assert.equal(r.checked, rough.flights.length);
  assert.equal((await route('r=' + Routes.encode(r0) + '&c=61,10&e=5000')).status, 400);
});
