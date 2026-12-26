// Formatering av tall, tider og datoer for appen (js/app.js). Egen fil, så den kan testes uten resten av appen
// (tests/unit/format.test.mjs). Første del av oppdelingen av app.js: logikk som ikke trenger siden, flyttes ut hit og
// til egne filer som js/milestones.js og js/coach.js.
(function (root) {
  'use strict';
  const TZ = 'Europe/Oslo';
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des'];

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 0) => (v == null || !Number.isFinite(v) ? '–' : v.toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const nOf = (v, one, many) => `${num(v)} ${v === 1 ? one : many}`; // «1 pilot», «2 piloter»
  const km = (m, d = 1) => (m == null ? '–' : num(m / 1000, d) + ' km');
  // Minuttene rundes før timene regnes ut, så 1 t 59 min 40 s blir «2 t 0 min» og aldri «1 t 60 min»
  const fmtDur = (s) => {
    if (s == null || !Number.isFinite(+s)) return '–';
    const all = Math.round(+s / 60), h = Math.floor(all / 60), m = all % 60;
    return h ? `${h} t ${m} min` : `${m} min`;
  };
  const hours = (s) => num(s / 3600, 1);
  const fmtClock = (ms) => new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(ms);
  const fmtClockS = (ms) => new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ }).format(ms);
  // Datoer uten dag eller måned (2012-08-00 fra kilden) vises som måned eller år, og en tom dato gir ingen feil
  const fmtDate = (d) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
    if (!m) return '–';
    if (m[2] === '00') return m[1];
    const day = m[3] === '00';
    return new Intl.DateTimeFormat('nb-NO', day ? { month: 'short', year: 'numeric', timeZone: TZ } : { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ })
      .format(new Date(`${m[1]}-${m[2]}-${day ? '01' : m[3]}T12:00:00Z`));
  };
  // Forbokstavene i de to første ordene, uten det som står i parentes og uten tegnsetting: «Gjest (testbruker)» → «G»,
  // «Ola-Kari Nordmann» → «ON», «Åse Øvre» → «ÅØ»
  const initials = (name) => {
    const words = String(name || '').replace(/\([^)]*\)?/g, ' ').split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
    return (words.slice(0, 2).map((w) => w[0]).join('') || '?').toUpperCase();
  };

  root.Format = { TZ, MONTHS, esc, num, nOf, km, fmtDur, hours, fmtClock, fmtClockS, fmtDate, initials };
})(typeof window !== 'undefined' ? window : globalThis);
