// Import av gamle logger fra regneark (public/js/csvlog.js). Alle data er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
await import('../../public/js/format.js');
await import('../../public/js/csvlog.js');
const { CsvLog } = globalThis;

test('malen kan leses inn igjen', () => {
  const r = CsvLog.read(CsvLog.template());
  assert.equal(r.header, true);
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows[0], { line: 2, date: '2019-06-15', time: '12:30', site: 'Eksempelfjellet', category: 'PG', categoryText: null, wing: 'Min vinge 3', starts: 2, minutes: 85,
    landing: 'Hovedlanding', wind: 'SV 3 m/s', notes: 'Første tur over toppen' });
  assert.equal(r.rows[1].date, '2018-08-17');
  assert.equal(r.rows[1].category, 'SPG');
  assert.equal(r.rows[1].starts, 5);
  assert.equal(r.rows[1].minutes, 20);
});

test('engelske overskrifter, komma, anførselstegn og linjeskift i et felt', () => {
  const csv = 'Date,Takeoff,Glider,Flight time,Comments,Pilot ID\r\n2020-05-01,"Testhaugen, nord",Prøvevinge,01:10:00,"Fin dag, ""rolig""\nlandet bra",42\n';
  const r = CsvLog.read(csv);
  assert.deepEqual(r.unknown, ['Pilot ID']);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].site, 'Testhaugen, nord');
  assert.equal(r.rows[0].minutes, 70);
  assert.equal(r.rows[0].notes, 'Fin dag, "rolig"\nlandet bra');
});

test('uten overskrift brukes rekkefølgen i malen, og tab som skilletegn', () => {
  const r = CsvLog.read('3.7.2015\t\tØvingsbakken\tSPG\t\t4\t30\n');
  assert.equal(r.header, false);
  assert.equal(r.rows[0].date, '2015-07-03');
  assert.equal(r.rows[0].starts, 4);
});

test('datoer, flytid og gren i mange former', () => {
  assert.deepEqual(CsvLog.parseDate('17.05.2021'), { date: '2021-05-17', time: null });
  assert.deepEqual(CsvLog.parseDate('2021-05-17 14:05'), { date: '2021-05-17', time: [14, 5] });
  assert.equal(CsvLog.parseDate('17/5/09').date, '2009-05-17');
  assert.equal(CsvLog.parseDate('31.02.2020'), null);
  assert.equal(CsvLog.parseDate('i fjor'), null);
  for (const [s, m] of [['1:25', 85], ['01:25:00', 85], ['1t 25m', 85], ['1 h 25 min', 85], ['2 timer', 120], ['1,5 t', 90], ['45', 45], ['45 min', 45]]) assert.equal(CsvLog.parseMinutes(s), m, s);
  assert.equal(CsvLog.parseMinutes('lenge'), null);
  assert.equal(CsvLog.parseCategory('Speedflying'), 'SPG');
  assert.equal(CsvLog.parseCategory('Tandem PG'), 'TANDEM');
  assert.equal(CsvLog.parseCategory('Paraglider'), 'PG');
  assert.equal(CsvLog.parseCategory(''), null);
  assert.equal(CsvLog.parseCategory('Ballong'), undefined);
});

test('rader med feil får linjenummer og grunn, og resten leses', () => {
  const r = CsvLog.read('dato;startsted;flytid;starter\n2020-01-01;A;10;1\n;B;10;1\nnoe;C;10;1\n2020-01-02;D;lenge;1\n2020-01-03;E;10;null\n2999-01-01;F;10;1\n');
  assert.equal(r.rows[0].site, 'A');
  assert.deepEqual(r.rows.slice(1).map((x) => [x.line, x.error]), [[3, 'mangler dato'], [4, 'ukjent dato «noe»'], [5, 'ukjent flytid «lenge»'], [6, 'ukjent antall starter «null»'], [7, 'datoen 2999-01-01 er fram i tid']]);
});

test('timer som egen kolonne, og lange felt kortes ned', () => {
  const r = CsvLog.read(`dato;timer;notat;startsted\n2020-01-01;1,5;${'x'.repeat(3000)};${'y'.repeat(300)}\n`);
  assert.equal(r.rows[0].minutes, 90);
  assert.equal(r.rows[0].notes.length, 2000);
  assert.equal(r.rows[0].site.length, 100);
});

test('høyst MAX_ROWS rader', () => {
  const r = CsvLog.read('dato;flytid\n' + '2020-01-01;10\n'.repeat(CsvLog.MAX_ROWS + 10));
  assert.equal(r.rows.length, CsvLog.MAX_ROWS);
  assert.equal(r.cut, true);
});

test('starttid i norsk tid, med og uten sommertid', () => {
  assert.equal(new Date(CsvLog.osloTime('2020-07-01', '12:30')).toISOString(), '2020-07-01T10:30:00.000Z');
  assert.equal(new Date(CsvLog.osloTime('2020-01-15', '12:30')).toISOString(), '2020-01-15T11:30:00.000Z');
});

// F07: forskyvningen leses ved selve klokkeslettet, ikke ved et foreløpig tidspunkt
test('norsk tid rundt overgangene mellom sommer- og vintertid', () => {
  const iso = (d, t) => new Date(CsvLog.osloTime(d, t)).toISOString();
  const oslo = (d, t) => new Date(CsvLog.osloTime(d, t)).toLocaleString('sv-SE', { timeZone: 'Europe/Oslo' }).slice(0, 16);
  // Våren: klokka går fra 02:00 til 03:00
  assert.equal(iso('2026-03-29', '01:30'), '2026-03-29T00:30:00.000Z');
  assert.equal(oslo('2026-03-29', '01:30'), '2026-03-29 01:30');
  assert.equal(oslo('2026-03-29', '02:30'), '2026-03-29 03:30', '02:30 finnes ikke og flyttes en time fram');
  assert.equal(iso('2026-03-29', '03:30'), '2026-03-29T01:30:00.000Z');
  // Høsten: 02:00–03:00 finnes to ganger, og den første (sommertid) velges
  assert.equal(iso('2026-10-25', '01:30'), '2026-10-24T23:30:00.000Z');
  assert.equal(iso('2026-10-25', '02:30'), '2026-10-25T00:30:00.000Z');
  assert.equal(iso('2026-10-25', '03:30'), '2026-10-25T02:30:00.000Z');
  assert.equal(oslo('2026-10-25', '03:30'), '2026-10-25 03:30');
  // Midnatt, skuddår og årsskiftet
  assert.equal(iso('2026-03-29', '00:00'), '2026-03-28T23:00:00.000Z');
  assert.equal(iso('2026-10-25', '00:00'), '2026-10-24T22:00:00.000Z');
  assert.equal(iso('2028-02-29', '23:59'), '2028-02-29T22:59:00.000Z');
  assert.equal(iso('2027-01-01', '00:30'), '2026-12-31T23:30:00.000Z');
  // Alle klokkeslett hele året gir samme klokkeslett tilbake, utenom timen som ikke finnes om våren
  for (let day = Date.UTC(2026, 0, 1); day < Date.UTC(2027, 0, 1); day += 864e5) {
    const d = new Date(day).toISOString().slice(0, 10);
    for (let h = 0; h < 24; h++) {
      const t = `${String(h).padStart(2, '0')}:15`;
      if (d === '2026-03-29' && h === 2) continue;
      assert.equal(oslo(d, t), `${d} ${t}`);
    }
  }
});

test('andre tidssoner, også sør for ekvator og med halve timer', () => {
  const at = (d, t, tz) => new Date(window.Format.zonedTime(d, t, tz)).toISOString();
  assert.equal(at('2026-03-08', '02:30', 'America/New_York'), '2026-03-08T07:30:00.000Z', 'finnes ikke, flyttes fram');
  assert.equal(at('2026-11-01', '01:30', 'America/New_York'), '2026-11-01T05:30:00.000Z', 'finnes to ganger, den første');
  assert.equal(at('2026-04-05', '02:30', 'Australia/Sydney'), '2026-04-04T15:30:00.000Z');
  assert.equal(at('2026-07-01', '12:00', 'Asia/Kolkata'), '2026-07-01T06:30:00.000Z');
  assert.equal(at('2026-07-01', '12:00', 'UTC'), '2026-07-01T12:00:00.000Z');
});
