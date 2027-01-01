// «Spør om turene» (src/ask.js): oppslagene, kontrollen av teksten, taket og samtalen med en oppdiktet modell.
// Oppdiktede steder, turer og spor. Ingen kall går ut: fetcher er en falsk modell.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { AskData, ask, askSchema, checkAskConf, checkText, runTool, askAllowed, costUsd, usage, askTrialJob, OUTSIDE, TOOLS, MAX_TOOLS, routeCheck, densify } from '../../src/ask.js';

// Ingen kall ut av testene: stedsnavnregisteret og modellen er falske
globalThis.fetch = async () => { throw new Error('ingen nett i testene'); };

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const val = (v) => (typeof v === 'boolean' ? Number(v) : v);
  const stmt = (sql, a = []) => ({
    bind: (...b) => stmt(sql, b.map(val)),
    first: async () => db.prepare(sql).get(...a) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...a) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }),
  });
  return { prepare: (sql) => stmt(sql), raw: db };
}

// Oppdiktet: to startsteder 7 km fra hverandre, og en landing
const A = { site: 'toppen', siteName: 'Toppen', lat: 60.5, lon: 10.0 };
const B = { site: 'nabofjell', siteName: 'Nabofjellet', lat: 60.5, lon: 10.128 };
const L = { site: 'jordet', siteName: 'Jordet', kind: 'landing', lat: 60.48, lon: 10.02 };
const fl = (id, o) => ({ id, date: '2026-06-01', category: 'PG', siteId: 'toppen', launchName: 'Toppen', duration: 1800, ...o });
// Et spor (IGC) fra A til B
const igc = (pts) => ['AXXX', 'HFDTE010626', ...pts.map(([lat, lon], i) => {
  const d = (v, w) => { const a = Math.abs(v), g = Math.floor(a), m = Math.round((a - g) * 60000); return String(g).padStart(w, '0') + String(m).padStart(5, '0'); };
  return `B12${String(i).padStart(2, '0')}00${d(lat, 2)}N${d(lon, 3)}EA0100001000`;
})].join('\r\n');

async function setup() {
  const DB = fakeD1();
  DB.raw.exec(`CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE kv (user_id TEXT, key TEXT, value TEXT, PRIMARY KEY (user_id, key));
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, full_name TEXT, club TEXT); CREATE TABLE flights (id TEXT PRIMARY KEY, owner TEXT, date TEXT, visibility TEXT, data TEXT);
    CREATE TABLE fl_sites (key TEXT PRIMARY KEY, start_id TEXT, name TEXT, lat REAL, lon REAL);`);
  await askSchema(DB);
  DB.raw.prepare('INSERT INTO users VALUES (?,?,?,?)').run('u1', 'Testpilot', 'Testpilot Eksempel', null);
  DB.raw.prepare('INSERT INTO kv VALUES (?,?,?)').run('u1', 'sites', JSON.stringify([A, B, L]));
  DB.raw.prepare('INSERT INTO kv VALUES (?,?,?)').run('u1', 'wings', JSON.stringify([{ id: 'w1', name: 'Oppdiktet Speed 11', category: 'SPG' }, { id: 'w2', name: 'Oppdiktet Lett 20', category: 'PG' }]));
  const add = (f) => DB.raw.prepare('INSERT INTO flights VALUES (?,?,?,?,?)').run(f.id, 'u1', f.date, 'privat', JSON.stringify(f));
  add(fl('f1', { category: 'SPG', wingId: 'w1', duration: 300, track: { f: 1 }, stats: { score: { km: 2.44, type: 'Fri distanse' }, maxAlt: 900, to: [60.5, 10.0], ld: [60.48, 10.02], maxDist: 2500 } }));
  add(fl('f2', { category: 'SPG', wingId: 'w1', duration: 420, track: { f: 1 }, stats: { score: { km: 3.06, type: 'Fri distanse' }, maxAlt: 950, to: [60.5, 10.0], ld: [60.48, 10.02], maxDist: 3100 } }));
  add(fl('f3', { date: '2026-07-01', wingId: 'w2', duration: 5400, track: { f: 1 }, stats: { score: { km: 12.5, type: 'FAI-trekant' }, maxAlt: 1500, to: [60.5, 10.0], ld: [60.5, 10.01], maxDist: 7500 } }));
  add(fl('f4', { date: '2026-07-02', wingId: 'w2', duration: 3600 })); // uten spor
  const tracks = new Map([['t/f3', igc([[60.5, 10.0], [60.5, 10.06], [60.5, 10.125], [60.5, 10.01]])], ['t/f1', igc([[60.5, 10.0], [60.48, 10.02]])], ['t/f2', igc([[60.5, 10.0], [60.48, 10.02]])]]);
  const TRACKS = { get: async (k) => (tracks.has(k) ? { customMetadata: { owner: 'u1', name: k.slice(2) + '.igc' }, text: async () => tracks.get(k) } : null) };
  return { DB, TRACKS, ASK_KEY: 'test-nokkel', OWNER_ID: 'u1' };
}
const me = { id: 'u1', club: null };

test('oppsettet: standard er Haiku først, eieren og rettigheten «ask», tak 1000 og 60 per person', () => {
  const c = checkAskConf(null);
  assert.deepEqual(c.models, ['claude-haiku-5-5', 'claude-sonnet-5-6']);
  assert.equal(c.audience, 'right'); assert.equal(c.max_month, 1000); assert.equal(c.max_user, 60); assert.equal(c.effort, 'low');
  assert.equal(checkAskConf({ models: ['ugyldig modell!'], audience: 'alle', max_month: -1 }).audience, 'right');
  assert.equal(askAllowed({ ASK_KEY: 'x' }, c, true), true);
  assert.equal(askAllowed({ ASK_KEY: 'x' }, c, false), false);
  assert.equal(askAllowed({ ASK_KEY: 'x' }, c, false, { rights: ['ask'] }), true, 'VIP og Admin med rettigheten');
  assert.equal(askAllowed({ ASK_KEY: 'x' }, c, false, { rights: ['clubflights'] }), false);
  assert.equal(askAllowed({ ASK_KEY: 'x' }, checkAskConf({ audience: 'owner' }), false, { rights: ['ask'] }), false);
  assert.equal(askAllowed({}, c, true), false, 'uten nøkkel er det av');
  assert.equal(askAllowed({ ASK_KEY: 'x' }, checkAskConf({ audience: 'off' }), true), false);
  assert.ok(Math.abs(costUsd('claude-haiku-5-5', 1e6, 1e6) - 0.6) < 1e-9);
});

test('verktøyene er strenge skjemaer uten fri SQL', () => {
  for (const t of TOOLS) { assert.equal(t.input_schema.additionalProperties, false, t.name); assert.ok(!/sql/i.test(JSON.stringify(t.input_schema)), t.name); }
  assert.deepEqual(TOOLS.map((t) => t.name), ['find_place', 'find_flights', 'flight_stats', 'answer']);
});

test('lengste tur med speedvinge: sortert på XC-distanse, bare SPG', async () => {
  const env = await setup(), d = new AskData(env, me, { owner: true });
  const r = await runTool(d, 'find_flights', { scope: 'mine', category: 'SPG', sort: 'distance' });
  assert.equal(r.total, 2);
  assert.equal(r.rows[0].id, 'f2'); assert.equal(r.rows[0].xc_km, 3.1); assert.equal(r.rows[0].wing, 'Oppdiktet Speed 11');
  assert.equal(r.sorted_by, 'XC-distanse (km)');
  assert.ok(!JSON.stringify(r).includes('Testpilot'), 'navnet på piloten sendes ikke');
});

test('turer uten spor teller i flytid og antall, men ikke i distansen', async () => {
  const env = await setup(), d = new AskData(env, me);
  const r = await runTool(d, 'find_flights', { scope: 'mine', category: 'PG', sort: 'distance' });
  assert.equal(r.total, 1); assert.match(r.without_value, /1 turer mangler/);
  const t = await runTool(d, 'find_flights', { scope: 'mine', category: 'PG', sort: 'duration' });
  assert.equal(t.total, 2); assert.equal(t.rows[0].duration, '1 t 30 min');
  const s = await runTool(d, 'flight_stats', { scope: 'mine', group_by: 'category' });
  const spg = s.groups.find((g) => g.group === 'Speedflying'), pg = s.groups.find((g) => g.group === 'Paraglider');
  assert.equal(spg.flights, 2); assert.equal(pg.flights, 2); assert.equal(pg.hours, 2.5); assert.equal(pg.with_track, 1);
});

test('fra A til B: sporet var innom B, også uten landing der', async () => {
  const env = await setup(), d = new AskData(env, me);
  const p = await runTool(d, 'find_place', { q: 'nabo' });
  assert.equal(p.own[0].id, 'nabofjell');
  const r = await runTool(d, 'find_flights', { scope: 'mine', takeoff: ['toppen'], via: 'nabofjell', sort: 'date' });
  assert.deepEqual(r.rows.map((x) => x.id), ['f3']);
  assert.ok(r.filters.some((x) => /innom/.test(x)));
  assert.match(r.note, /uten spor/);
  const l = await runTool(d, 'find_flights', { scope: 'mine', landing: 'jordet', sort: 'date' });
  assert.deepEqual(l.rows.map((x) => x.id).sort(), ['f1', 'f2']);
  assert.deepEqual(d.results.get(r.id).mapIds, ['f3']);
});

test('ukjente steder gir feil, ikke alle turene', async () => {
  const env = await setup(), d = new AskData(env, me);
  assert.ok((await runTool(d, 'find_flights', { scope: 'mine', takeoff: ['finnes-ikke'], sort: 'date' })).error);
  assert.ok((await runTool(d, 'find_flights', { scope: 'mine', via: 'finnes-ikke', sort: 'date' })).error);
});

test('kontrollen: tall som ikke står i oppslagene stopper teksten', () => {
  const src = [{ rows: [{ xc_km: 3.1, date: '2026-06-01', duration: '1 t 30 min' }] }];
  assert.deepEqual(checkText('Lengste speedtur er 3,1 km, 1.6.2026, og varte 1 t 30 min.', src), []);
  assert.match(checkText('Lengste speedtur er 4,2 km.', src)[0], /4.2/);
  assert.equal(checkText('Det er trygt å fly i dag.', src).length, 1);
});

test('kontrollen: et tall må stå med samme enhet som i oppslagene (flytid er ikke distanse)', () => {
  const src = ['Hvor langt fløy jeg over 20 km?', { rows: [{ xc_km: 12.4, duration: '1 t 25 min', duration_min: 85, max_alt_m: 1450, best_climb_ms: 3.2 }] }, { groups: [{ hours: 4.5, xc_km_sum: 40 }] }];
  assert.deepEqual(checkText('Lengste tur var 12,4 km på 1 t 25 min (85 min), opp til 1450 moh med 3,2 m/s. Totalt 4,5 timer og 40 km, alle over 20 km.', src), []);
  assert.match(checkText('Lengste tur var 85 km.', src).join(), /feil enhet: 85 km/);
  assert.match(checkText('Beste stig var 12,4 m/s.', src).join(), /feil enhet/);
  assert.match(checkText('Turen varte 40 min.', src).join(), /feil enhet/);
});

test('sortering etter sporlengde bruker lengden, ikke om turen har spor', async () => {
  const env = await setup(), d = new AskData(env, me);
  await d.load();
  d.flights = [
    { src: 'own', id: 'a', date: '2026-06-01', start: 0, sec: 600, starts: 1, track: true, trackKm: 4.5, km: 3 },
    { src: 'own', id: 'b', date: '2026-06-02', start: 0, sec: 600, starts: 1, track: true, trackKm: 20.2, km: 1 },
    { src: 'own', id: 'c', date: '2026-06-03', start: 0, sec: 600, starts: 1, track: false, trackKm: null, km: null },
  ];
  const r = await runTool(d, 'find_flights', { scope: 'mine', sort: 'track' });
  assert.deepEqual(r.rows.map((x) => [x.id, x.track_km]), [['b', 20.2], ['a', 4.5]]);
  assert.match(r.sorted_by, /sporet/);
});

// En falsk modell som spiller av en fast samtale: først oppslag, så svaret
function fakeModel(script) {
  let i = 0;
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const step = script[i++];
    return new Response(JSON.stringify({ stop_reason: 'tool_use', usage: { input_tokens: 1000, output_tokens: 100 }, content: step }), { status: 200 });
  };
  return { fetcher, calls };
}

test('hele spørsmålet: oppslag, svar med kontrollerte tall, tabell og kartlenke fra koden', async () => {
  const env = await setup();
  const { fetcher, calls } = fakeModel([
    [{ type: 'tool_use', id: 't1', name: 'find_flights', input: { scope: 'mine', category: 'SPG', sort: 'distance' } }],
    [{ type: 'tool_use', id: 't2', name: 'answer', input: { text: 'Lengste speedtur er 3,1 km XC-distanse, 1.6.2026. Målt etter XC-distanse; flytid kan også være ment.', result: 'q1', map: true } }],
  ]);
  const r = await ask(env, new AskData(env, me, { owner: true }), 'Lengste tur med speedvinge?', { fetcher, today: '2026-12-29' });
  assert.equal(r.checked, true, JSON.stringify(r.issues));
  assert.equal(r.result.kind, 'flights'); assert.equal(r.result.rows[0].href, '#/tur/f2');
  assert.equal(r.map, '#/kart?t=f2,f1'); assert.equal(r.mapAsked, true);
  assert.equal(r.tokens.in, 2000); assert.ok(r.nok > 0);
  assert.equal(calls[0].model, 'claude-haiku-5-5');
  assert.equal(calls[1].messages.at(-1).content[0].type, 'tool_result');
  const u = await usage(env.DB);
  assert.equal(u.reserved, 1); assert.equal(u.done, 1); assert.equal(u.in_tok, 2000);
});

test('oppdiktede tall fra modellen vises ikke, tabellen fra databasen gjør', async () => {
  const env = await setup();
  const { fetcher } = fakeModel([
    [{ type: 'tool_use', id: 't1', name: 'find_flights', input: { scope: 'mine', category: 'SPG', sort: 'distance' } }],
    [{ type: 'tool_use', id: 't2', name: 'answer', input: { text: 'Lengste speedtur er 42 km.', result: 'q1', map: false } }],
  ]);
  const r = await ask(env, new AskData(env, me), 'Lengste speedtur?', { fetcher });
  assert.equal(r.checked, false);
  assert.equal(r.text, 'Fant 2 turer. Se tabellen.');
  assert.equal(r.result.rows.length, 2);
});

test('taket per måned stopper før modellen spørres', async () => {
  const env = await setup();
  let n = 0;
  const fetcher = async () => { n++; return new Response('{}', { status: 500 }); };
  const conf = checkAskConf({ max_month: 1 });
  const first = await ask(env, new AskData(env, me), 'Hvor mange turer?', { fetcher, conf });
  assert.equal(first.status, 502);
  const second = await ask(env, new AskData(env, me), 'Hvor mange turer?', { fetcher, conf });
  assert.equal(second.status, 429); assert.equal(n, 1);
  assert.equal((await ask({ ...env, ASK_KEY: '' }, new AskData(env, me), 'Hei der', { fetcher, conf })).status, 503);
});

test('høyst MAX_TOOLS oppslag per runde, og hvert kall får et resultat', async () => {
  const env = await setup();
  const many = Array.from({ length: MAX_TOOLS + 3 }, (_, i) => ({ type: 'tool_use', id: `t${i}`, name: 'find_flights', input: { scope: 'mine', sort: 'date' } }));
  const { fetcher, calls } = fakeModel([many, [{ type: 'tool_use', id: 'a', name: 'answer', input: { text: 'Se tabellen.', result: 'q1', map: false } }]]);
  await ask(env, new AskData(env, me), 'Alle turene?', { fetcher });
  const res = calls[1].messages.at(-1).content.filter((c) => c.type === 'tool_result');
  assert.equal(res.length, many.length);
  assert.equal(res.filter((c) => c.is_error).length, 3);
});

// ---------- Ruter på tvers av klubbturene ----------
// Oppdiktet: klubbturer fra startstedet hos kilden ved Toppen, innom Knausen og mot Storknuten
const KN = { lat: 60.52, lon: 10.05 }, SK = { lat: 60.55, lon: 10.1 };
async function clubSetup() {
  const env = await setup();
  env.DB.raw.exec(`CREATE TABLE ext_pilots (id TEXT, owner TEXT, name TEXT, hidden INTEGER DEFAULT 0, linked_user TEXT, scope TEXT, PRIMARY KEY (owner, id));
    CREATE TABLE ext_flights (id TEXT, owner TEXT, pilot_id TEXT, date TEXT, time TEXT, takeoff TEXT, start_id TEXT, cls TEXT, sec INTEGER, km REAL, starts INTEGER,
      has_track INTEGER, copy_of TEXT, data TEXT, PRIMARY KEY (owner, id));
    CREATE TABLE ext_track_stats (owner TEXT, id TEXT, v INTEGER, data TEXT, at INTEGER, PRIMARY KEY (owner, id));`);
  env.DB.raw.prepare('INSERT INTO fl_sites VALUES (?,?,?,?,?)').run('k77', '77', 'Toppen hos kilden', 60.5, 10.0);
  env.DB.raw.prepare('INSERT INTO ext_pilots VALUES (?,?,?,?,?,?)').run('fl-1', 'u1', 'Oppdiktet Klubbpilot', 0, null, null);
  env.DB.raw.prepare('INSERT INTO ext_pilots VALUES (?,?,?,?,?,?)').run('fl-2', 'u1', 'Skjult Pilot', 1, null, null);
  const add = (id, pilot, date, line, track = 1) => {
    env.DB.raw.prepare('INSERT INTO ext_flights VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, 'u1', pilot, date, '12:00', 'Toppen', '77', 'PG', 3600, 9.5, 1, track, null, JSON.stringify({ glider: 'Oppdiktet Vinge' }));
    if (line) env.DB.raw.prepare('INSERT INTO ext_track_stats VALUES (?,?,?,?,?)').run('u1', id, 1, JSON.stringify({ to: line[0], th: line.slice(1, -1), ld: line.at(-1), maxDist: 8000, maxAlt: 1400, xc: { km: 9.5 } }), 0);
  };
  add('fl-101', 'fl-1', '2026-06-10', [[60.5, 10.0], [60.52, 10.05], [60.549, 10.099], [60.56, 10.1]]); // nådde fram
  add('fl-102', 'fl-1', '2026-06-11', [[60.5, 10.0], [60.52, 10.05], [60.535, 10.07]]); // mot, 2,3 km igjen
  add('fl-103', 'fl-1', '2026-06-12', [[60.5, 10.0], [60.48, 9.95]]); // andre veien
  add('fl-104', 'fl-1', '2026-06-13', [[60.5, 10.0], [60.52, 10.05], [60.5, 10.0]]); // innom, så tilbake
  add('fl-105', 'fl-2', '2026-06-14', [[60.5, 10.0], [60.52, 10.05], [60.55, 10.1]]); // skjult pilot
  add('fl-106', 'fl-1', '2026-06-15', null, 0); // uten spor
  return env;
}
const names = async (q) => (/knaus/i.test(q) ? [{ name: 'Knausen', type: 'Fjell', kommune: 'Langt unna', lat: 62, lon: 8 }, { name: 'Knausen', type: 'Fjell', kommune: 'Oppdiktet', ...KN }]
  : /storknut/i.test(q) ? [{ name: 'Storknuten', type: 'Fjell', kommune: 'Oppdiktet', ...SK }, { name: 'Storknutveien', type: 'Adressenavn', kommune: 'Oppdiktet', ...SK }] : []);

test('ruta: innom stedene i rekkefølge, og hvor nær målet turen kom', () => {
  const l = densify([{ lat: 60.5, lon: 10 }, { lat: 60.52, lon: 10.05 }, { lat: 60.535, lon: 10.07 }]);
  assert.equal(routeCheck(l, [KN], SK, 1.5).reached, false);
  assert.equal(routeCheck(l, [KN], SK, 1.5).goalKm, 2.3);
  assert.equal(routeCheck(l, [SK], null, 1.5), null, 'ikke innom');
  assert.equal(routeCheck([...l].reverse(), [{ lat: 60.5, lon: 10 }, KN], null, 1.5), null, 'feil rekkefølge');
  assert.ok(densify([{ lat: 60.5, lon: 10 }, { lat: 60.52, lon: 10.05 }]).length > 10, 'punkter langs linjen');
});

test('fjell fra stedsnavnregisteret: nærmest startstedet først, ikke adresser', async () => {
  const env = await clubSetup(), d = new AskData(env, me, { owner: true, names });
  const p = await runTool(d, 'find_place', { q: 'Knausen', near: 'toppen' });
  assert.equal(p.names[0].kommune, 'Oppdiktet'); assert.equal(p.names.length, 1, 'over 150 km unna er ikke med');
  const g = await runTool(d, 'find_place', { q: 'Storknuten' });
  assert.deepEqual(g.names.map((n) => n.name), ['Storknuten']);
});

test('fra A via B mot C på tvers av klubbturene: nådd fram, hvor nær de andre kom, uten pilotnavn til modellen', async () => {
  const env = await clubSetup(), d = new AskData(env, me, { owner: true, names });
  const kn = (await runTool(d, 'find_place', { q: 'Knausen', near: 'toppen' })).names[0].id;
  const sk = (await runTool(d, 'find_place', { q: 'Storknuten', near: 'toppen' })).names[0].id;
  const r = await runTool(d, 'find_flights', { scope: 'alle', takeoff: ['toppen'], via: [kn], toward: sk, sort: 'goal' });
  assert.deepEqual(r.rows.map((x) => x.id), ['x-101', 'x-102']);
  assert.equal(r.reached_goal, 1);
  assert.equal(r.rows[0].reached_goal, true); assert.equal(r.rows[1].goal_km_left, 2.3);
  assert.match(r.note, /linjen fra avgangen/); assert.match(r.note, /uten spor/);
  const sent = JSON.stringify(r);
  assert.ok(!sent.includes('Oppdiktet Klubbpilot') && !sent.includes('Skjult'), 'bare P1, P2 … til modellen');
  assert.equal(r.rows[0].pilot, 'P1');
  const res = d.results.get(r.id);
  assert.equal(res.lines.length, 2); assert.equal(res.marks.map((m) => m.kind).join(), 'start,via,goal');
});

test('klubbturene bare for eieren og dem med rettigheten, og taket per person', async () => {
  const env = await clubSetup();
  const other = { id: 'u2', club: null };
  env.DB.raw.prepare('INSERT INTO users VALUES (?,?,?,?)').run('u2', 'Annen', 'Annen Pilot', null);
  const d = new AskData(env, other, { owner: false, extRead: false, names });
  const r = await runTool(d, 'find_flights', { scope: 'alle', takeoff: ['fl-77'], sort: 'date' });
  assert.equal(r.total, 0, 'ingen klubbturer uten tilgang');
  const conf = checkAskConf({ max_user: 1 });
  const { fetcher } = fakeModel([[{ type: 'tool_use', id: 'a', name: 'answer', input: { text: 'Se tabellen.', result: '', map: false } }]]);
  assert.ok(!(await ask(env, new AskData(env, other), 'Hvor mange turer?', { fetcher, conf })).error);
  assert.equal((await ask(env, new AskData(env, other), 'Hvor mange turer?', { fetcher, conf })).status, 429);
});

test('oppfølging: de forrige spørsmålene går med som sammenheng', async () => {
  const env = await setup();
  const { fetcher, calls } = fakeModel([[{ type: 'tool_use', id: 'a', name: 'answer', input: { text: 'Se tabellen.', result: '', map: false } }]]);
  await ask(env, new AskData(env, me), 'Og i fjor?', { fetcher, prev: [{ q: 'Hvor mange turer i år?', a: 'Du har 4 turer i år.' }] });
  assert.match(calls[0].messages[0].content, /Tidligere i samtalen:\nSpørsmål: Hvor mange turer i år\?\nSvar: Du har 4 turer i år\./);
});

test('prøven: hvert spørsmål med hver modell, resten til neste kjøring, egen rad i forbruket og stopp på beløpet', async () => {
  const env = await setup();
  const models = [];
  const fetcher = async (url, init) => {
    models.push(JSON.parse(init.body).model);
    return new Response(JSON.stringify({ stop_reason: 'tool_use', usage: { input_tokens: 1e6, output_tokens: 0 }, content: [{ type: 'tool_use', id: 'a', name: 'answer', input: { text: 'Se tabellen.', result: '', map: false } }] }), { status: 200 });
  };
  const trial = { models: ['claude-haiku-5-5', 'claude-sonnet-5-6'], questions: ['Hvor mange turer?', { id: 'f1', q: 'Og i fjor?', prev: [{ q: 'Hvor mange i år?', a: 'Fire.' }] }] };
  env.DB.raw.prepare("INSERT INTO app_kv VALUES ('ask_trial', ?)").run(JSON.stringify(trial));
  // Klokka går 10 s hver gang den leses: to svar rekker før grensen, resten legges tilbake
  let t = 0;
  const msg = await askTrialJob(env, { fetcher, clock: () => (t += 10e3) });
  assert.match(msg, /^2 svar, 1 igjen/);
  assert.deepEqual(models, ['claude-haiku-5-5', 'claude-sonnet-5-6']);
  const left = JSON.parse(env.DB.raw.prepare("SELECT value FROM app_kv WHERE key = 'ask_trial'").get().value);
  assert.equal(left.questions.length, 1); assert.equal(left.questions[0].id, 'f1');
  assert.equal((await usage(env.DB)).reserved, 0, 'brukernes tak er ikke brukt');
  const row = env.DB.raw.prepare("SELECT usd FROM ask_usage WHERE month LIKE 'prove-%'").get();
  assert.ok(Math.abs(row.usd - 2.1) < 1e-9);
  // Neste kjøring: taket for prøvene (10 dollar) er ikke nådd, så begge modellene svarer
  t = 0;
  await askTrialJob(env, { fetcher, clock: () => (t += 1) });
  const res = JSON.parse(env.DB.raw.prepare("SELECT value FROM app_kv WHERE key = 'ask_trial_result'").get().value);
  assert.deepEqual(res.out.map((x) => [x.id, x.model]), [['1', 'claude-haiku-5-5'], ['1', 'claude-sonnet-5-6'], ['f1', 'claude-haiku-5-5'], ['f1', 'claude-sonnet-5-6']]);
  // Over beløpet stopper prøven før modellen spørres
  env.DB.raw.prepare("UPDATE ask_usage SET usd = 10 WHERE month LIKE 'prove-%'").run();
  env.DB.raw.prepare("INSERT INTO app_kv VALUES ('ask_trial', ?)").run(JSON.stringify({ questions: ['Hvor mange turer?'] }));
  const n = models.length;
  assert.match(await askTrialJob(env, { fetcher }), /stoppet på beløpet/);
  assert.equal(models.length, n);
});

test('kontrollen: tall med enhet fra filtrene og merknadene i oppslagene godtas («innen 1 km»)', () => {
  const src = [{ filters: ['mot Toppen (nådd fram = innen 1 km)'], note: 'sjekket langs linjen (innen 1,5 km)', rows: [{ xc_km: 9.5 }] }];
  assert.deepEqual(checkText('Nådd fram betyr innen 1 km, og linjen er sjekket innen 1,5 km. Lengste var 9,5 km.', src), []);
  assert.notDeepEqual(checkText('Den kom 3 km fra.', src), []);
});

test('flight_stats per pilot: modellen ser meg, P1 …, siden navnene; registeret gir bare treff på starten av et ord', async () => {
  const env = await setup();
  env.DB.raw.prepare('INSERT INTO fl_sites VALUES (?,?,?,?,?)').run('k1', '901', 'Bergen, Vemånen', 60.4, 5.3);
  env.DB.raw.prepare('INSERT INTO fl_sites VALUES (?,?,?,?,?)').run('k2', '902', 'Oppdiktet Storlitinden Vest', 60.4, 5.3);
  const d = new AskData(env, me, { owner: true, names: async () => [] });
  const s = await runTool(d, 'flight_stats', { scope: 'mine', group_by: 'pilot' });
  assert.deepEqual(s.groups.map((g) => g.group), ['meg']);
  assert.equal(d.results.get(s.id).groups[0].group, 'Deg');
  assert.deepEqual((await runTool(d, 'find_place', { q: 'Månen' })).register, []);
  assert.deepEqual((await runTool(d, 'find_place', { q: 'Storlitind' })).register.map((r) => r.id), ['fl-902']);
});

test('startsted fra stedslista i appen (ikke i egne steder): finnes med navnet, og turene uten spor telles', async () => {
  const env = await setup();
  const add = (f) => env.DB.raw.prepare('INSERT INTO flights VALUES (?,?,?,?,?)').run(f.id, 'u1', f.date, 'privat', JSON.stringify(f));
  add(fl('k1', { siteId: 'lista-fjell', launchName: 'Listefjellet', track: { f: 1 }, stats: { to: [61.0, 11.0], ld: [61.0, 11.01] } }));
  add(fl('k2', { siteId: 'lista-fjell', launchName: 'Listefjellet' }));
  env.DB.raw.prepare('INSERT INTO fl_sites VALUES (?,?,?,?,?)').run('k9', '950', 'Oppdiktet Listefjellet Nord', 61.002, 11.0);
  const d = new AskData(env, me, { owner: true, names: async () => [] });
  const p = await runTool(d, 'find_place', { q: 'Listefjellet' });
  assert.deepEqual(p.own.map((x) => [x.id, x.flights]), [['lista-fjell', 2]]);
  const own = await runTool(d, 'flight_stats', { scope: 'mine', group_by: 'none', takeoff: ['lista-fjell'] });
  assert.equal(own.groups[0].flights, 2);
  const reg = await runTool(d, 'flight_stats', { scope: 'mine', group_by: 'none', takeoff: ['fl-950'] });
  assert.equal(reg.groups[0].flights, 2, 'også turen uten spor, via posisjonen fra turen med spor');
});

test('nabostartsted 1,3 km unna telles ikke med, skrivefeil med enkel bokstav finner stedet, og summen står i oppslaget', async () => {
  const env = await setup();
  const add = (f) => env.DB.raw.prepare('INSERT INTO flights VALUES (?,?,?,?,?)').run(f.id, 'u1', f.date, 'privat', JSON.stringify(f));
  add(fl('h1', { siteId: 'lista-topp', launchName: 'Listetoppen', track: { f: 1 }, stats: { to: [62.0, 12.0], ld: [62.0, 12.01] } }));
  add(fl('h2', { siteId: 'lista-topp', launchName: 'Listetoppen' }));
  add(fl('h3', { siteId: 'lista-nabo', launchName: 'Nabosteinen', track: { f: 1 }, stats: { to: [61.988, 12.0], ld: [61.98, 12.0] } }));
  env.DB.raw.prepare('INSERT INTO fl_sites VALUES (?,?,?,?,?)').run('k7', '960', 'Oppdiktet Listetoppen', 62.0005, 12.0);
  env.DB.raw.prepare('INSERT INTO fl_sites VALUES (?,?,?,?,?)').run('k8', '961', 'Oppdiktet Listetoppen PPG', 62.004, 12.0);
  const d = new AskData(env, me, { owner: true, names: async () => [] });
  const reg = await runTool(d, 'flight_stats', { scope: 'mine', group_by: 'none', takeoff: ['fl-960'] });
  assert.equal(reg.groups[0].flights, 2, 'bare Listetoppen, ikke Nabosteinen 1,3 km unna');
  assert.deepEqual(await d.startIdsNear(await d.place('lista-topp')), ['960'], 'ikke PPG-stedet');
  assert.deepEqual((await runTool(d, 'find_place', { q: 'Listetopen' })).own.map((x) => x.id), ['lista-topp']);
  const by = await runTool(d, 'flight_stats', { scope: 'mine', group_by: 'takeoff' });
  assert.equal(by.total.groups, by.groups.length); assert.equal(by.total.flights, 7);
});

test('urimelige verdier (feil i dataene) holdes utenfor sorteringen og nevnes', async () => {
  const env = await setup();
  env.DB.raw.prepare('INSERT INTO flights VALUES (?,?,?,?,?)').run('bad', 'u1', '2026-08-01', 'privat', JSON.stringify(fl('bad', { track: { f: 1 }, stats: { score: { km: 4800 }, maxClimb: 79 } })));
  const d = new AskData(env, me, { owner: true, names: async () => [] });
  const r = await runTool(d, 'find_flights', { scope: 'mine', sort: 'distance' });
  assert.notEqual(r.rows[0].id, 'bad'); assert.match(r.implausible, /^1 turer har urimelige verdier/);
  assert.ok(!(await runTool(d, 'find_flights', { scope: 'mine', sort: 'climb' })).rows.some((x) => x.id === 'bad'));
});

test('plassholdere fra modellen slipper ikke ut, og P1 i klammer får navnet', async () => {
  const env = await clubSetup();
  const step1 = [{ type: 'tool_use', id: 't1', name: 'find_flights', input: { scope: 'alle', sort: 'distance' } }];
  const a = fakeModel([step1, [{ type: 'tool_use', id: 't2', name: 'answer', input: { text: '{P} fløy lengst.', result: 'q1', map: false } }]]);
  const r = await ask(env, new AskData(env, me, { owner: true, names }), 'Hvem fløy lengst?', { fetcher: a.fetcher });
  assert.equal(r.checked, false); assert.deepEqual(r.issues, ['plassholder']); assert.doesNotMatch(r.text, /\{|P\d/);
  const b = fakeModel([step1, [{ type: 'tool_use', id: 't2', name: 'answer', input: { text: '{P1} fløy lengst.', result: 'q1', map: false } }]]);
  const s = await ask(env, new AskData(env, me, { owner: true, names }), 'Hvem fløy lengst?', { fetcher: b.fetcher });
  assert.equal(s.checked, true, JSON.stringify(s.issues)); assert.doesNotMatch(s.text, /[{}]|\bP\d/);
});

test('spørsmål utenfor turene som stoppes, får en fast tekst, og «innen 1 km» godtas uten oppslag', async () => {
  const env = await setup();
  const a = fakeModel([[{ type: 'tool_use', id: 't1', name: 'answer', input: { text: 'Den er trygg for nybegynnere.', result: '', map: false } }]]);
  const r = await ask(env, new AskData(env, me), 'Beste vinge for nybegynnere?', { fetcher: a.fetcher });
  assert.equal(r.checked, false); assert.equal(r.text, OUTSIDE);
  const b = fakeModel([[{ type: 'tool_use', id: 't1', name: 'answer', input: { text: 'Jeg leser «til» som landet innen 1 km, men fant ikke stedet.', result: '', map: false } }]]);
  assert.equal((await ask(env, new AskData(env, me), 'Turer som landet i Byen?', { fetcher: b.fetcher })).checked, true);
});

test('flight_stats: snitt flytid per tur og antall uten spor står i oppslaget', async () => {
  const env = await setup(), d = new AskData(env, me);
  const s = await runTool(d, 'flight_stats', { scope: 'mine', group_by: 'none' });
  assert.equal(s.groups[0].flights, 4); assert.equal(s.groups[0].without_track, 1);
  assert.equal(s.groups[0].avg_min, Math.round((300 + 420 + 5400 + 3600) / 60 / 4));
  const y = await runTool(d, 'flight_stats', { scope: 'mine', group_by: 'year' });
  assert.equal(y.total.without_track, 1); assert.equal(y.total.avg_min, s.groups[0].avg_min);
});
