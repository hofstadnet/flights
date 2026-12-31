// «Spør om turene» (src/ask.js): oppslagene, kontrollen av teksten, taket og samtalen med en oppdiktet modell.
// Oppdiktede steder, turer og spor. Ingen kall går ut: fetcher er en falsk modell.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { AskData, ask, askSchema, checkAskConf, checkText, runTool, askAllowed, costUsd, usage, TOOLS, MAX_TOOLS } from '../../src/ask.js';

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

test('oppsettet: standard er Haiku først, bare eieren, tak 300', () => {
  const c = checkAskConf(null);
  assert.deepEqual(c.models, ['claude-haiku-5-5', 'claude-sonnet-5-6']);
  assert.equal(c.audience, 'owner'); assert.equal(c.max_month, 300); assert.equal(c.effort, 'low');
  assert.equal(checkAskConf({ models: ['ugyldig modell!'], audience: 'alle', max_month: -1 }).audience, 'owner');
  assert.equal(askAllowed({ ASK_KEY: 'x' }, c, true), true);
  assert.equal(askAllowed({ ASK_KEY: 'x' }, c, false), false);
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
