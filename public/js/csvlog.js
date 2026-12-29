// Import av gamle logger fra regneark (CSV): papirlogger, Excel og eksport fra andre flylogger uten spor.
// Bare lesing og tolking. Kobling til startsteder og vinger, gjennomgangen og lagringen ligger i js/app/log.js (pageLog).
// Lastes i nettleseren som window.CsvLog, og i enhetstestene (tests/unit/csvlog.test.mjs).
(function () {
  'use strict';

  const MAX_ROWS = 5000;
  const MAX_TEXT = { site: 100, wing: 100, landing: 100, wind: 100, notes: 2000 };

  // Kolonnene i malen, i rekkefølgen de står der. Er det ingen overskrift, tolkes kolonnene i denne rekkefølgen.
  const TEMPLATE = ['dato', 'starttid', 'startsted', 'gren', 'vinge', 'starter', 'flytid', 'landing', 'vind', 'notat'];
  // Overskrifter som er vanlige i regneark og andre flylogger, på norsk og engelsk. Små bokstaver uten tegn.
  const HEADERS = {
    date: ['dato', 'date', 'dag', 'flydato', 'flightdate', 'day'],
    time: ['starttid', 'tid start', 'avgang', 'klokkeslett', 'kl', 'starttime', 'takeofftime', 'launchtime', 'time'],
    site: ['startsted', 'flysted', 'sted', 'startplass', 'site', 'takeoff', 'launch', 'launchsite', 'takeoffsite', 'location', 'place'],
    category: ['gren', 'type', 'kategori', 'category', 'discipline', 'flytype'],
    wing: ['vinge', 'skjerm', 'glider', 'wing', 'utstyr', 'paraglider', 'equipment'],
    starts: ['starter', 'antall', 'antall starter', 'antallstarter', 'turer', 'antall turer', 'flights', 'launches', 'starts', 'count', 'number'],
    minutes: ['flytid', 'minutter', 'min', 'tid', 'varighet', 'duration', 'flighttime', 'airtime', 'minutes', 'flytid min', 'flytid minutter'],
    hours: ['timer', 'flytid timer', 'flytid t', 'hours', 'flight hours'],
    landing: ['landing', 'landingssted', 'landingsted', 'landingsite'],
    wind: ['vind', 'wind', 'forhold', 'conditions', 'vaer', 'weather'],
    notes: ['notat', 'notater', 'kommentar', 'kommentarer', 'merknad', 'merknader', 'beskrivelse', 'notes', 'note', 'comment', 'comments', 'description', 'remarks'],
  };
  const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ø/g, 'o').replace(/æ/g, 'ae')
    .replace(/[()[\]{}.:_/-]/g, ' ').replace(/\s+/g, ' ').trim();
  const FIELD_OF = new Map();
  const key = (s) => norm(s).replace(/ /g, '');
  for (const [field, names] of Object.entries(HEADERS)) for (const n of names) FIELD_OF.set(key(n), field);

  // Skilletegnet er det av ; , tab og | som står flest ganger i første linje utenfor anførselstegn. Norsk Excel bruker ;.
  function delimiter(text) {
    const line = text.split(/\r?\n/, 1)[0] || '';
    let best = ',', n = 0;
    for (const d of [';', '\t', ',', '|']) {
      let c = 0, q = false;
      for (const ch of line) { if (ch === '"') q = !q; else if (ch === d && !q) c++; }
      if (c > n) { n = c; best = d; }
    }
    return best;
  }

  // CSV etter RFC 4180: felt i anførselstegn kan ha skilletegn, linjeskift og doble anførselstegn.
  function parseCsv(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    const d = delimiter(text), rows = [];
    let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += ch;
      } else if (ch === '"' && field === '') q = true;
      else if (ch === d) { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = ''; rows.push(row); row = [];
        if (rows.length > MAX_ROWS + 1) break;
      } else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim() !== ''));
  }

  // Dato som ÅÅÅÅ-MM-DD. Godtar 2021-05-17, 17.05.2021, 17/5/21, 17.5.2021 og 2021.05.17, med eller uten klokkeslett etter.
  function parseDate(s) {
    s = String(s || '').trim();
    let y, m, d, rest = '', x;
    if ((x = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(.*)$/.exec(s))) [, y, m, d, rest] = x;
    else if ((x = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})(?!\d)(.*)$/.exec(s))) {
      [, d, m, y, rest] = x;
      if (y.length === 2) y = (+y > (new Date().getFullYear() % 100) ? '19' : '20') + y;
    } else return null;
    y = +y; m = +m; d = +d;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (y < 1970 || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    const time = parseTime(rest.replace(/^[T\s,]+/, ''));
    return { date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, time };
  }
  // Klokkeslett som [time, minutt], eller null. 12:30, 12.30, 1230 og 12:30:15.
  function parseTime(s) {
    const x = /^(\d{1,2})[:.]?(\d{2})(?:[:.]\d{2})?$/.exec(String(s || '').trim());
    if (!x || +x[1] > 23 || +x[2] > 59) return null;
    return [+x[1], +x[2]];
  }
  // Flytid i minutter. «1:25» og «01:25:00» er timer og minutter, «1t 25m» og «1 h 25 min» likeså, et tall alene er minutter.
  function parseMinutes(s) {
    s = String(s || '').trim().toLowerCase().replace(',', '.');
    if (!s) return null;
    let x;
    if ((x = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(s))) return +x[1] * 60 + +x[2] + (x[3] ? Math.round(+x[3] / 60) : 0);
    if ((x = /^(?:(\d+(?:\.\d+)?)\s*(?:t|h|timer|time|hours?))?\s*(?:(\d+)\s*(?:m|min|minutter|minutes?))?$/.exec(s)) && (x[1] || x[2])) return Math.round((+x[1] || 0) * 60 + (+x[2] || 0));
    if (/^\d+(\.\d+)?$/.test(s)) return Math.round(+s);
    return null;
  }
  function parseCategory(s) {
    const n = norm(s);
    if (!n) return null;
    if (/tandem/.test(n)) return 'TANDEM';
    if (/speed|spg/.test(n)) return 'SPG';
    if (/^(hg|hang|drage|deltavinge)/.test(n)) return 'HG';
    if (/^(pg|para|skjerm)/.test(n)) return 'PG';
    return undefined; // ukjent verdi
  }
  const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

  // Finner kolonnene. Har første rad minst to kjente overskrifter, er den overskriften. Ellers brukes rekkefølgen i malen.
  function columns(first) {
    const named = first.map((c) => FIELD_OF.get(key(c)) || null);
    if (named.filter(Boolean).length >= 2) {
      const unknown = first.filter((c, i) => !named[i] && c.trim()).map((c) => c.trim());
      // Første kolonne med et navn vinner, så «Tid» etter «Flytid» ikke overstyrer
      const seen = new Set();
      return { header: true, map: named.map((f) => (f && !seen.has(f) ? (seen.add(f), f) : null)), unknown };
    }
    const order = { dato: 'date', starttid: 'time', startsted: 'site', gren: 'category', vinge: 'wing', starter: 'starts', flytid: 'minutes', landing: 'landing', vind: 'wind', notat: 'notes' };
    return { header: false, map: TEMPLATE.map((k) => order[k]), unknown: [] };
  }

  // Tolker hele fila. Gir { rows, header, unknown, cut } der hver rad har line (linjenummer i fila) og enten feltene eller error.
  function read(text) {
    const table = parseCsv(text);
    if (!table.length) return { rows: [], header: false, unknown: [], cut: false };
    const cols = columns(table[0]);
    const body = cols.header ? table.slice(1) : table;
    const cut = body.length > MAX_ROWS;
    const rows = body.slice(0, MAX_ROWS).map((cells, i) => {
      const v = {};
      cols.map.forEach((f, j) => { if (f && cells[j] != null && v[f] == null) v[f] = cells[j].trim(); });
      const line = i + (cols.header ? 2 : 1);
      const d = parseDate(v.date);
      if (!d) return { line, error: v.date ? `ukjent dato «${clip(v.date, 30)}»` : 'mangler dato' };
      if (d.date > new Date(Date.now() + 864e5).toISOString().slice(0, 10)) return { line, error: `datoen ${d.date} er fram i tid` };
      let minutes = v.minutes != null && v.minutes !== '' ? parseMinutes(v.minutes) : null;
      if (minutes == null && v.hours) { const h = parseFloat(String(v.hours).replace(',', '.')); minutes = Number.isFinite(h) ? Math.round(h * 60) : null; if (minutes == null) return { line, error: `ukjent flytid «${clip(v.hours, 30)}»` }; }
      if (minutes == null && v.minutes) return { line, error: `ukjent flytid «${clip(v.minutes, 30)}»` };
      if (minutes != null && (minutes < 0 || minutes > 24 * 60)) return { line, error: 'flytiden er mer enn et døgn' };
      let starts = 1;
      if (v.starts) { starts = parseInt(v.starts, 10); if (!(starts >= 1 && starts <= 200)) return { line, error: `ukjent antall starter «${clip(v.starts, 30)}»` }; }
      const category = parseCategory(v.category);
      const time = parseTime(v.time) || d.time;
      return {
        line, date: d.date, time: time ? `${String(time[0]).padStart(2, '0')}:${String(time[1]).padStart(2, '0')}` : null,
        site: clip(v.site, MAX_TEXT.site), category: category || null, categoryText: category === undefined ? clip(v.category, 30) : null,
        wing: clip(v.wing, MAX_TEXT.wing), starts, minutes: minutes ?? 0, landing: clip(v.landing, MAX_TEXT.landing),
        wind: clip(v.wind, MAX_TEXT.wind), notes: String(v.notes || '').trim().slice(0, MAX_TEXT.notes),
      };
    });
    return { rows, header: cols.header, unknown: cols.unknown, cut };
  }

  // Tidspunkt (ms) for et klokkeslett på en dato i norsk tid, med sommertid.
  function osloTime(date, hhmm) {
    const [y, m, d] = date.split('-').map(Number), [h, mi] = hhmm.split(':').map(Number);
    const guess = Date.UTC(y, m - 1, d, h, mi);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(guess).map((p) => [p.type, p.value]));
    const asOslo = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    return guess - (asOslo - guess);
  }

  // Malen som kan lastes ned: overskrift og to oppdiktede eksempelrader. Semikolon, som norsk Excel bruker.
  const template = () => '\uFEFF' + [TEMPLATE.join(';'),
    '2019-06-15;12:30;Eksempelfjellet;PG;Min vinge 3;2;1:25;Hovedlanding;SV 3 m/s;Første tur over toppen',
    '17.08.2018;;Øvingsbakken;SPG;;5;20;;;Fem korte turer'].join('\r\n') + '\r\n';

  window.CsvLog = { read, parseCsv, parseDate, parseTime, parseMinutes, parseCategory, osloTime, template, TEMPLATE, MAX_ROWS };
})();
