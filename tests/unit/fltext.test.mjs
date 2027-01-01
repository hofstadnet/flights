// Egen tekst for startstedene i startstedsdatabasen (src/fltext.js): kontrollen mot originalen, startretningene,
// versjonene av originalen og jobben med en falsk modell. Oppdiktede startsteder og tekster. Ingen kall går ut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { checkFlText, dirsOf, toSiteText, dayOf, flTextSchema, recordVersions, flTextJob, flTextRoutes } from '../../src/fltext.js';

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
  return { prepare: (sql) => stmt(sql), batch: async (l) => { for (const x of l) await x.run(); }, raw: db };
}
async function setup() {
  const db = fakeD1();
  db.raw.exec(`CREATE TABLE fl_sites (key TEXT PRIMARY KEY, start_id TEXT, country_id TEXT, name TEXT, lat REAL, lon REAL, descr TEXT, details TEXT, ele REAL, country TEXT);
    CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT)`);
  await flTextSchema(db);
  return db;
}
const SRC = 'VIKTIG: grunneieren har sagt opp avtalen om landing på jordet 11.06.2026.\n\nStart 315 moh, 198 m høydeforskjell. Krever PP3.\n\nVær obs på R901 og TMA over starten.\n\nRing 12 34 56 78 før du flyr.';
const GOOD = { lead: 'Klippestart over en dal.', notice: ['Grunneieren sa opp avtalen om landing på jordet 11.06.2026, så landingen er stengt.'], level: 'PP3',
  hazards: [{ title: 'Luftrom', text: 'R901 og TMA over starten.' }], start: ['Start 315 moh, 198 m ned.'], landing: [], landing_closed: true, parking: '', way_up: '', time: '', rules: [], dropped: [] };

test('kontrollen: godtar en tekst med bare tall og sikkerhetsopplysninger fra originalen', () => {
  assert.deepEqual(checkFlText(GOOD, SRC), []);
});
test('kontrollen: stopper tall som ikke står der, manglende stengt landing, nivå og luftrom, telefon og lenker', () => {
  assert.match(checkFlText({ ...GOOD, start: ['Start 400 moh.'] }, SRC).join(), /tall som ikke står i originalen: 400/);
  assert.match(checkFlText({ ...GOOD, notice: [], landing_closed: false, lead: 'Fin start.' }, SRC).join(), /stengt eller forbudt/);
  assert.match(checkFlText({ ...GOOD, level: '' }, SRC).join(), /PP3/);
  assert.match(checkFlText({ ...GOOD, hazards: [] }, SRC).join(), /R901/);
  assert.match(checkFlText({ ...GOOD, rules: ['Ring 12 34 56 78.'] }, SRC).join(), /telefonnummer/);
  assert.match(checkFlText({ ...GOOD, rules: ['Se https://example.invalid'] }, SRC).join(), /lenke/);
  assert.deepEqual(checkFlText({ ...GOOD, notice: ['Landingen er stengt siden 11. juni 2026.'] }, SRC), []);
  // Utløpt restriksjon tatt ut med grunn: teller som dekket
  assert.deepEqual(checkFlText({ ...GOOD, hazards: [{ title: 'Luftrom', text: 'TMA over starten.' }], dropped: ['R901 gjaldt bare til 11.06.2026.'] }, SRC), []);
});
test('kontrollen: retter tekst der det skal være liste, og stopper den felles radiofrekvensen og tekst som ikke er norsk', () => {
  assert.match(checkFlText({ ...GOOD, notice: 'Ring 12 34 56 78 før du flyr, landingen er stengt.' }, SRC).join(), /telefonnummer/);
  assert.match(checkFlText({ ...GOOD, rules: ['Bruk 154.175 MHz.'] }, SRC + ' 154.175 MHz').join(), /radiofrekvensen/);
  assert.match(checkFlText({ ...GOOD, lead: 'Ett litet hang och det är inte högt, men finns landning.' }, SRC).join(), /ikke på norsk/);
  assert.equal(toSiteText({ ...GOOD, notice: 'Landingen er stengt.' }, { start_id: '1', details: '{}' }).hazards[0].text, 'Landingen er stengt.');
});
test('startretningene fra vindrosebildet (bitmaske N = 128 … NW = 1), og datoene', () => {
  assert.deepEqual(dirsOf({ directions: [], photos: ['https://start.example.invalid/fl.html?rqtid=17&w=12&r=30'] }), ['S', 'SW']);
  assert.deepEqual(dirsOf({ photos: [] }), []);
  assert.equal(dayOf('2024-06-23 19:59:13'), '23.06.2024');
  const t = toSiteText(GOOD, { start_id: '9901', name: 'Prøvestua', lat: 59.9, lon: 10.4, ele: 315, details: JSON.stringify({ photos: ['x?rqtid=17&w=12'], fields: { created: '2010-01-02 10:00:00', Updated: '2026-06-12 08:00:00' } }) });
  assert.equal(t.hazards[0].notice, true);
  assert.deepEqual(t.hero.chips, ['315 moh', 'PP3']);
  assert.equal(t.hazards.length, 2);
  assert.deepEqual(t.start.launches[0].dirs, ['S', 'SW']);
  assert.equal(t.landing.closed, true);
  assert.equal(t.created, '02.01.2010');
  assert.equal(t.updated, '12.06.2026');
});
test('versjonene: ny rad bare når originalen er ny eller endret', async () => {
  const db = await setup();
  db.raw.prepare("INSERT INTO fl_sites VALUES ('s9901', '9901', '', 'Prøvestua', 59.9, 10.4, ?, '{}', 315, 'NO')").run(SRC);
  assert.equal(await recordVersions(db, 1000), 1);
  assert.equal(await recordVersions(db, 2000), 0);
  db.raw.prepare("UPDATE fl_sites SET descr = ? WHERE key = 's9901'").run(SRC + '\n\nNy parkering ved veien.');
  assert.equal(await recordVersions(db, 3000), 1);
  assert.equal(db.raw.prepare('SELECT count(*) n FROM fl_text_versions').get().n, 2);
});
test('jobben: skriver om med modellen, lagrer bare godkjent tekst som synlig, og Admin kan merke den kvalitetssjekket', async () => {
  const db = await setup();
  db.raw.prepare("INSERT INTO fl_sites VALUES ('s9901', '9901', '31', 'Prøvestua', 59.9, 10.4, ?, '{}', 315, 'NO')").run(SRC);
  db.raw.prepare("INSERT INTO fl_sites VALUES ('s9902', '9902', '31', 'Feilheia', 60.1, 10.5, ?, '{}', 315, 'NO')").run(SRC);
  db.raw.prepare("INSERT INTO app_kv VALUES ('fltext', ?)").run(JSON.stringify({ on: true, per_run: 5 }));
  const fetcher = async (_u, init) => {
    const body = JSON.parse(init.body), bad = body.messages[0].content.includes('Feilheia');
    return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'site_text', input: bad ? { ...GOOD, start: ['Start 999 moh.'] } : GOOD }], usage: { input_tokens: 1000, output_tokens: 200 } }), { status: 200 });
  };
  const env = { DB: db, ASK_KEY: 'test' };
  assert.match(await flTextJob(env, { fetcher }), /2 skrevet om \(1 godkjent\)/);
  const h = { json: (o, s = 200) => new Response(JSON.stringify(o), { status: s }), err: (s, m) => new Response(m, { status: s }) };
  const get = async (p, q, admin = false, m = 'GET') => flTextRoutes(p, m, env, new URL('https://x.example.invalid' + p + '?' + q), admin, h);
  const a = await (await get('/sitetext/fl', 'start=9902,9901')).json();
  assert.equal(a.startId, '9901');
  assert.equal(a.checkedAt, null);
  assert.equal((await get('/sitetext/fl/source', 'start=9901')).status, 403);
  assert.equal((await get('/sitetext/fl/check', 'start=9901', false, 'POST')).status, 403);
  assert.equal((await get('/sitetext/fl/check', 'start=9901', true, 'POST')).status, 200);
  const src = await (await get('/sitetext/fl/source', 'start=9901', true)).json();
  assert.ok(src.text.checkedAt);
  assert.equal(src.versions.length, 1);
  // Den som ikke ble godkjent, vises ikke
  assert.equal((await (await get('/sitetext/fl', 'start=9902')).json()).text, null);
  // Ny versjon av originalen: skrives om på nytt, og merket faller bort
  db.raw.prepare("UPDATE fl_sites SET descr = ? WHERE key = 's9901'").run(SRC + '\n\nNy parkering.');
  await flTextJob(env, { fetcher });
  assert.equal(db.raw.prepare("SELECT checked_at FROM fl_texts WHERE start_id = '9901'").get().checked_at, null);
  assert.ok(db.raw.prepare("SELECT usd FROM fltext_usage").get().usd > 0);
});
test('jobben er av uten nøkkel og uten oppsett', async () => {
  const db = await setup();
  assert.match(await flTextJob({ DB: db }), /ingen nøkkel/);
  assert.match(await flTextJob({ DB: db, ASK_KEY: 'x' }), /omskriving av/);
});
