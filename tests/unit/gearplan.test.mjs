// Oppfølgingen av utstyret (public/js/app/gearplan.js): frister etter dato og flytimer, loggen og påminnelsene.
// Oppdiktede vinger og turer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Ajv from 'ajv/dist/2020.js';
import { addLog, addMonths, gearStatus, logOf, reminders, removeLog, usageSince, wingStatus } from '../../public/js/app/gearplan.js';

let n = 0;
const uid = () => 'id' + ++n;
const wing = (x = {}) => ({ id: 'w-test1', name: 'Testvinge 3', ownership: 'egen', active: true, lastCheck: '2026-01-10', checkMonths: 24, ...x });
const fl = (date, h, starts) => ({ id: 'f' + date + h, date, duration: h * 3600, ...(starts ? { starts } : {}) });

test('addMonths går over året og holder datoformatet', () => {
  assert.equal(addMonths('2026-08-31', 6), '2027-03-03');
  assert.equal(addMonths('2026-01-10', 24), '2028-01-10');
});

test('usageSince teller flytid og starter fra og med datoen', () => {
  const u = usageSince([fl('2026-01-09', 5), fl('2026-01-10', 1, 3), fl('2026-02-01', 2)], '2026-01-10');
  assert.deepEqual(u, { n: 2, starts: 4, sec: 3 * 3600 });
});

test('vingen: ok, snart og forfalt etter dato', () => {
  assert.equal(wingStatus(wing(), [], '2027-06-01').status, 'ok');
  assert.equal(wingStatus(wing(), [], '2027-12-20').status, 'snart');
  const s = wingStatus(wing(), [], '2028-01-11');
  assert.equal(s.status, 'forfalt'); assert.equal(s.dueDate, '2028-01-10'); assert.equal(s.why, 'dato');
});

test('vingen: grensen i flytimer slår til før datoen', () => {
  const w = wing({ checkHours: 100 });
  const many = Array.from({ length: 46 }, (_, i) => fl('2026-03-' + String(1 + (i % 28)).padStart(2, '0'), 2));
  const s = wingStatus(w, many, '2026-06-01');
  assert.equal(s.status, 'snart'); assert.equal(s.why, 'timer'); assert.equal(s.used.sec, 92 * 3600);
  assert.equal(wingStatus(w, [...many, fl('2026-04-01', 8)], '2026-06-01').status, 'forfalt');
  // Turer før sjekken teller ikke
  assert.equal(wingStatus(w, [fl('2025-12-01', 200)], '2026-06-01').status, 'ok');
});

test('vinger som ikke følges opp, gir ingen status', () => {
  assert.equal(wingStatus(wing({ active: false }), [], '2030-01-01'), null);
  assert.equal(wingStatus(wing({ ownership: 'annen' }), [], '2030-01-01'), null);
  assert.equal(wingStatus(wing({ lastCheck: null }), [], '2030-01-01'), null);
});

test('reserven: standard hvert halvår', () => {
  const r = { id: 'g-r1', type: 'reserve', name: 'Testreserve 100', packed: '2026-06-01' };
  assert.equal(gearStatus(r, '2026-11-10').status, 'snart');
  assert.equal(gearStatus(r, '2026-12-02').status, 'forfalt');
  assert.equal(gearStatus({ ...r, type: 'sele' }, '2026-12-02').status, 'ok');
  assert.equal(gearStatus({ ...r, packed: '' }, '2026-12-02'), null);
});

test('loggen: sjekk flytter fristen, trimming gjør det ikke, og sjekken fra før blir en linje', () => {
  const w = wing();
  assert.equal(logOf(w).length, 1); assert.ok(logOf(w)[0].old);
  addLog(w, { date: '2026-05-01', kind: 'trim', by: 'Verksted', note: 'Trimmet A-linene' }, 'lastCheck', uid);
  assert.equal(w.lastCheck, '2026-01-10');
  assert.equal(w.log.length, 2); assert.ok(w.log.every((e) => !e.old && e.id));
  addLog(w, { date: '2026-09-01', kind: 'sjekk', by: '', note: '' }, 'lastCheck', uid);
  assert.equal(w.lastCheck, '2026-09-01');
  assert.deepEqual(w.log.map((e) => e.date), ['2026-09-01', '2026-05-01', '2026-01-10']);
  assert.throws(() => addLog(w, { date: '1.9.2026', kind: 'sjekk' }));
  assert.throws(() => addLog(w, { date: '2026-09-01', kind: '<b>' }));
});

test('loggen: tekst kortes og kontrolltegn fjernes', () => {
  const w = addLog(wing({ lastCheck: null }), { date: '2026-02-01', kind: 'reparasjon', by: 'x'.repeat(100), note: 'a\nb' }, 'lastCheck', uid);
  assert.equal(w.log[0].by.length, 60); assert.equal(w.log[0].note, 'a b');
  assert.equal(w.lastCheck, null);
});

test('fjerne en linje: fristen følger nyeste sjekk som er igjen', () => {
  const w = wing();
  addLog(w, { date: '2026-09-01', kind: 'sjekk' }, 'lastCheck', uid);
  removeLog(w, w.log[0].id, 'lastCheck', uid);
  assert.equal(w.lastCheck, '2026-01-10');
  removeLog(w, w.log[0].id, 'lastCheck', uid);
  assert.equal(w.lastCheck, null); assert.deepEqual(w.log, []);
});

test('reserven: ompakking flytter datoen for siste pakking', () => {
  const r = { id: 'g-r1', type: 'reserve', name: 'Testreserve', packed: '2026-01-01' };
  addLog(r, { date: '2026-07-01', kind: 'ompakking' }, 'packed', uid);
  assert.equal(r.packed, '2026-07-01');
  assert.equal(r.log.at(-1).kind, 'ompakking');
});

test('påminnelsene: forfalte først, og formen følger varsler i kontrakten', () => {
  const ws = [wing({ id: 'w-a', name: 'Testvinge A', lastCheck: '2024-12-01' }), wing({ id: 'w-b', name: 'Testvinge B', lastCheck: '2026-12-10', checkHours: 50 }), wing({ id: 'w-c', lastCheck: '2026-12-01' })];
  const gear = [{ id: 'g-r1', type: 'reserve', name: 'Testreserve', packed: '2026-06-20' }];
  const flights = { 'w-b': [fl('2026-12-20', 45)] };
  const r = reminders(ws, gear, (id) => flights[id] || [], '2027-01-01');
  assert.deepEqual(r.map((x) => [x.id, x.tone]), [['utstyr-w-a-sjekk', 'bad'], ['utstyr-g-r1-pakk', 'bad'], ['utstyr-w-b-sjekk', 'warn']]);
  assert.match(r[2].note, /45 av 50 flytimer/);
  const schema = { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'array', items: { type: 'object', required: ['id', 'category', 'title', 'due', 'tone', 'note', 'href'], additionalProperties: false,
    properties: { id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,39}$' }, category: { const: 'utstyr' }, title: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[^<>]*$' },
      due: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, tone: { enum: ['warn', 'bad'] }, note: { type: 'string', maxLength: 160 }, href: { type: 'string', pattern: '^#/' } } } };
  const ajv = new Ajv(); assert.ok(ajv.validate(schema, r), ajv.errorsText());
  assert.deepEqual(reminders([], [], () => [], '2027-01-01'), []);
});

test('id-ene holder mønsteret også med rare id-er', () => {
  const r = reminders([wing({ id: 'W_ÆØÅ:1/2'.repeat(5), lastCheck: '2020-01-01' })], [], () => [], '2027-01-01');
  assert.match(r[0].id, /^[a-z0-9][a-z0-9-]{0,39}$/);
});

test('ugyldige datoer og intervaller hoppes over i stedet for å feile', () => {
  assert.equal(addMonths('x', 6), null);
  assert.equal(addMonths('2026-13-45', 6), null);
  assert.equal(addMonths('2026-01-10', 1e7), '2028-01-10', 'urimelig intervall gir standarden');
  assert.equal(wingStatus(wing({ lastCheck: 'x' }), [], '2027-01-01'), null);
  assert.equal(wingStatus(wing({ checkMonths: 1e7 }), [], '2027-01-01').dueDate, '2028-01-10');
  assert.equal(gearStatus({ id: 'g1', type: 'reserve', name: 'R', packed: 'x' }, '2027-01-01'), null);
  assert.equal(gearStatus({ id: 'g1', type: 'reserve', name: 'R', packed: '2026-01-01', months: -5 }, '2026-09-01').dueDate, '2026-07-01');
  assert.equal(usageSince([{ date: '2026-02-01', duration: 'abc', starts: -3 }], '2026-01-01').sec, 0);
  const r = reminders([wing({ lastCheck: '9999-99-99' }), { id: 'w2', active: true, lastCheck: 7 }], [{ id: 'g1', packed: {} }, null], () => [], '2027-01-01');
  assert.deepEqual(r, []);
});
