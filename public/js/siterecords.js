// Rekordene herfra på Statistikk-fanen på flystedsiden: de beste turene i hver kategori (flytid, fri distanse, trekanter,
// firkant, høyde), per klasse (paraglider, paramotor, hang …). Turene i Flylogg regnes ut i nettleseren fra analysen av
// sporet (stats.score.kms, js/summary.js), og klubbturene kommer ferdig fra serveren (GET /api/ext/track-stats/records,
// src/extstats.js) for alle turene herfra. Egen fil, så den kan testes uten resten av appen (tests/unit/siterecords.test.mjs).
(function (root) {
  'use strict';
  const { esc, num, fmtDur } = root.Format;
  const TOP = 5;
  // Kategoriene i samme rekkefølge som på serveren (RECORDS i src/extstats.js)
  const KINDS = [
    ['sec', 'Lengste flytid', (v) => fmtDur(v)],
    ['free', 'Fri distanse', (v) => num(v, 1) + ' km'],
    ['flat', 'Flat trekant', (v) => num(v, 1) + ' km'],
    ['fai', 'FAI-trekant', (v) => num(v, 1) + ' km'],
    ['quad', 'Firkant', (v) => num(v, 1) + ' km'],
    ['alt', 'Høyeste', (v) => num(v) + ' moh'],
    ['above', 'Høyest over start', (v) => num(v) + ' m'],
    ['gain', 'Mest høydevinning', (v) => num(v) + ' m'],
  ];
  const CLASSES = [['PG', 'Paraglider'], ['TANDEM', 'Tandem'], ['SPG', 'Speed'], ['HG', 'Hang'], ['HG2', 'Hang (stiv vinge)'],
    ['PPG', 'Paramotor'], ['PPG-T', 'Paramotor tandem'], ['SEIL', 'Seilfly'], ['BALLONG', 'Ballong'], ['ANNET', 'Annet']];
  const fin = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0;

  /**
   * Verdiene for en tur i Flylogg, per kategori. Eldre analyser uten kms gir bare den beste typen. Bare turer med spor
   * (analysen i f.stats) er med, som for klubbturene: turer uten spor er bare for antall turer og flytid.
   */
  function localValues(f) {
    if (!f.stats || typeof f.stats !== 'object') return {};
    const s = f.stats, sc = s.score || {}, kms = sc.kms || {};
    const xc = (k) => (fin(kms[k]) ? kms[k] : sc.key === k && fin(sc.km) ? sc.km : null);
    return { sec: (f.starts || 1) === 1 && fin(f.duration) ? f.duration : null, free: xc('free'), flat: xc('flat'), fai: xc('fai'), quad: xc('quad'),
      alt: fin(s.maxAlt) ? s.maxAlt : null, above: fin(s.maxAboveTakeoff) ? s.maxAboveTakeoff : null, gain: fin(s.altGain) ? s.altGain : null };
  }

  /**
   * Alle oppføringene: { k, cls, val, href, name, pilotHref, date, trip }. local: turer i Flylogg, club: rekordene fra
   * serveren, who(f): { name, href } for en tur i Flylogg, dateOf(f) og clubDate(iso): datoen som tekst.
   */
  function entries({ local = [], club = [], who, dateOf, clubDate = (d) => d }) {
    const out = [];
    for (const f of local) {
      const v = localValues(f), w = who(f), cls = String(f.category || 'PG').toUpperCase();
      for (const [k] of KINDS) if (fin(v[k])) out.push({ k, cls, val: v[k], href: '#/tur/' + f.id, name: w.name, pilotHref: w.href || '', date: dateOf(f) });
    }
    for (const r of club) {
      if (!fin(r.val) || !KINDS.some(([k]) => k === r.k)) continue;
      out.push({ k: r.k, cls: r.cls || 'ANNET', val: r.val, href: /^\d{1,9}$/.test(String(r.trip)) ? '#/tur/x-' + r.trip : '', name: r.pilot || 'Ukjent',
        pilotHref: /^fl-\d{1,9}$/.test(r.pilotId || '') ? '#/klubbpiloter/' + r.pilotId : '', date: clubDate(r.date || ''), trip: String(r.trip) });
    }
    return out;
  }

  /** Klassene med oppføringer, i fast rekkefølge (ukjente sist), og klassen som vises først: paraglider om den finnes. */
  function classesOf(list) {
    const have = new Set(list.map((x) => x.cls));
    const known = CLASSES.filter(([c]) => have.has(c));
    const rest = [...have].filter((c) => !CLASSES.some(([k]) => k === c)).sort().map((c) => [c, c]);
    return [...known, ...rest];
  }

  /** De beste i hver kategori for én klasse: [[k, label, fmt, [oppføringer]]], bare kategoriene med noe i. */
  function best(list, cls) {
    return KINDS.map(([k, label, fmt]) => [k, label, fmt, list.filter((x) => x.k === k && x.cls === cls).sort((a, b) => b.val - a.val).slice(0, TOP)])
      .filter((x) => x[3].length);
  }

  const link = (href, text) => (href ? `<a href="${esc(href)}">${text}</a>` : text);

  /** Kortet som HTML, eller '' når det ikke er noe å vise. o.title: overskriften (standard «Rekorder herfra»). */
  function card(o) {
    const list = entries(o), classes = classesOf(list);
    if (!list.length && !o.loading && !o.failed) return '';
    const cls = classes.some(([c]) => c === o.cls) ? o.cls : (classes[0] || ['PG'])[0];
    const rows = best(list, cls);
    const tabs = classes.length > 1 ? `<div class="seg" role="group" aria-label="Klasse">${classes.map(([c, n]) => `<button type="button" data-rc="${esc(c)}" class="${c === cls ? 'on' : ''}" aria-pressed="${c === cls}">${esc(n)}</button>`).join('')}</div>` : '';
    const tile = ([k, label, fmt, top]) => `<div class="srec" data-rec="${esc(k)}"><div class="kpi-l">${esc(label)}</div>
      <div class="srec-v">${link(top[0].href, esc(fmt(top[0].val)))}</div>
      <div class="kpi-s">${link(top[0].pilotHref, esc(top[0].name))}${top[0].date ? ', ' + esc(top[0].date) : ''}</div>
      ${top.length > 1 ? `<details class="srec-more"><summary>Topp ${top.length}</summary><ol>${top.map((x) => `<li>${link(x.href, esc(fmt(x.val)))} · ${link(x.pilotHref, esc(x.name))}${x.date ? ' · ' + esc(x.date) : ''}</li>`).join('')}</ol></details>` : ''}</div>`;
    // Advarsel øverst når klubbturene mangler eller er gamle, så rekordene ikke leses som de beste herfra
    const warn = o.failed ? o.failText || 'Klubbturene kunne ikke hentes nå, så rekordene under gjelder bare turene i Flylogg, ikke alle herfra.'
      : o.stale ? `Databasen er opptatt nå, så dette er rekordene fra ${o.stale}.` : '';
    const basis = o.basis && o.basis.n > 0 ? `Gjelder alle piloter: ${num(o.basis.n)} ${o.basis.n === 1 ? 'tur' : 'turer'} med spor fra ${num(o.basis.pilots)} ${o.basis.pilots === 1 ? 'pilot' : 'piloter'} herfra.` : '';
    // Klubbturer herfra med spor som ikke er hentet og analysert ennå: rekordene kan mangle dem. Er den lengste av dem
    // (distansen hos kilden) lengre enn rekorden i fri distanse, står det øverst, så rekorden ikke leses som den beste herfra.
    const wait = o.waiting && o.waiting.n > 0 ? o.waiting : null;
    const wBest = wait && (wait.best || []).find((x) => (x.cls || 'ANNET') === cls && fin(x.km));
    const freeTop = rows.find(([k]) => k === 'free')?.[3][0]?.val || 0;
    const wLead = wait ? `${num(wait.n)} ${wait.n === 1 ? 'tur' : 'turer'} med spor herfra er ikke hentet og analysert ennå, så ${wait.n === 1 ? 'den' : 'de'} er ikke med i rekordene.` : '';
    const wTrip = wBest ? ` Lengst av dem etter distansen hos kilden: ${link(/^\d{1,9}$/.test(String(wBest.trip)) ? '#/tur/x-' + wBest.trip : '', esc(num(wBest.km, 1) + ' km'))}, `
      + `${link(/^fl-\d{1,9}$/.test(wBest.pilotId || '') ? '#/klubbpiloter/' + wBest.pilotId : '', esc(wBest.pilot || 'Ukjent'))}${wBest.date ? ', ' + esc((o.clubDate || ((d) => d))(wBest.date)) : ''}.` : '';
    const wBeats = !!wBest && wBest.km > freeTop;
    const notes = [
      o.loading ? 'Henter klubbturene herfra …' : '',
      o.older > 0 ? `${num(o.older)} klubbspor herfra er ikke regnet ut på nytt ennå. Til de er det, mangler firkanten og noen av trekantene for dem.` : '',
    ].filter(Boolean);
    return `<div class="card-head"><h2>${esc(o.title || 'Rekorder herfra')}</h2><span class="sp"></span>${tabs}</div>
      ${warn ? `<div class="srec-warn" role="status"><span>${esc(warn)}</span>${o.failed ? '<button type="button" class="btn sm" data-rretry>Prøv igjen</button>' : ''}</div>` : ''}
      ${wait && wBeats ? `<div class="srec-warn srec-wait" role="status"><span>Rekordene kan mangle turer. ${esc(wLead)}${wTrip}</span></div>` : ''}
      ${basis ? `<p class="muted small srec-basis">${esc(basis)}</p>` : ''}
      ${rows.length ? `<div class="srec-grid">${rows.map(tile).join('')}</div>` : o.loading ? '' : '<p class="muted">Ingen rekorder i denne klassen ennå.</p>'}
      ${notes.map((x) => `<p class="muted small">${esc(x)}</p>`).join('')}
      ${wait && !wBeats ? `<p class="muted small srec-wait">${esc(wLead)}${wTrip}</p>` : ''}
      <details class="muted small srec-how"><summary>Slik regnes rutene</summary><p>Fri distanse: fra start via inntil tre vendepunkter til mål, eller distansen som er ført hos kilden når den er lengre.
      Trekant og firkant: lukket rute, der avstanden mellom start og slutt er høyst 20 % av omkretsen, og den trekkes fra.
      FAI-trekant: den korteste siden er minst 28 % av omkretsen. Firkant: hver side er minst 15 % av omkretsen.
      Bare turer med spor og kjent dato er med. Flytid og distansen hos kilden teller bare for turer med én start.</p></details>`;
  }

  root.SiteRecords = { card, entries, best, classesOf, localValues, KINDS };
})(typeof window !== 'undefined' ? window : globalThis);
