// Flylogg: statistikk, Utvikling og Glidetall.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, $$, CATS, MONTHS, WING_TYPES, esc, fmtDate, fmtDur, hours, kpi, nOf, num, view } from './base.js';
import { siteMain, siteName } from './sites.js';
import { wingById } from './wings.js';
import { BASE, SAT_LABEL, attrOf, tile } from './layers.js';
import { ensureStats } from './import.js';
import { pageToken } from './router.js';
import { catBadge, flightTitle, hasExtPilots, isHike, isMine, myFlights, pageTabs, press, sortFlights, totals } from './common.js';
import { pilotKey } from './club.js';

// ---------- Statistikk ----------
// Samletall fra den nye analysen: poeng, arbeidsstigning (vektet med tid i termikk) og median glidetall
function agg(list) {
  const tr = list.filter((f) => f.stats);
  const tSec = tr.reduce((s, f) => s + (f.stats.thermalSec || 0), 0);
  return {
    ...totals(list),
    xcPts: tr.reduce((s, f) => s + (f.stats.score?.points || 0), 0),
    leoPts: tr.reduce((s, f) => s + (f.stats.score?.leonardo || 0), 0),
    climb: tSec ? tr.reduce((s, f) => s + (f.stats.thermalGain || 0), 0) / tSec : null,
    tSec,
    glide: medianOf(tr.map((f) => f.stats.glideRatio).filter(Boolean)),
    tracked: tr.length,
  };
}
const medianOf = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Liten linjegraf over tid for én verdi per tur
function trend(list, get, { unit = '', d = 1, color = '#204F6D' } = {}) {
  let pts = list.map((f) => ({ f, v: get(f) })).filter((x) => x.v != null && Number.isFinite(x.v));
  if (pts.length < 2) return '<p class="muted small">Trenger minst to turer med spor.</p>';
  // Mange turer: snitt per måned, ellers blir grafen bare støy
  const monthly = pts.length > 40;
  if (monthly) {
    const m = new Map();
    pts.forEach((x) => { const k = x.f.date.slice(0, 7); if (!m.has(k)) m.set(k, []); m.get(k).push(x); });
    pts = [...m.entries()].map(([k, l]) => ({ f: { ...l[0].f, date: k + '-15' }, id: l[0].f.id, n: l.length, v: l.reduce((a, x) => a + x.v, 0) / l.length }));
  }
  const W = 300, H = 90, P = 6;
  const lo = Math.min(...pts.map((x) => x.v)), hi = Math.max(...pts.map((x) => x.v));
  const t0 = Date.parse(pts[0].f.date), t1 = Date.parse(pts[pts.length - 1].f.date) || t0 + 1;
  const X = (f) => P + ((Date.parse(f.date) - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const Y = (v) => H - P - ((v - lo) / Math.max(1e-9, hi - lo)) * (H - 2 * P - 14);
  const path = pts.map((x, i) => `${i ? 'L' : 'M'}${X(x.f).toFixed(1)},${Y(x.v).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1], first = pts[0];
  return `<svg class="trend" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"></path>
    ${pts.map((x) => `<a href="#/tur/${x.id || x.f.id}"><circle cx="${X(x.f)}" cy="${Y(x.v)}" r="${monthly ? 2.5 : 3.5}" fill="${color}"><title>${monthly ? `${MONTHS[+x.f.date.slice(5, 7) - 1]} ${x.f.date.slice(0, 4)}, snitt av ${x.n} turer` : fmtDate(x.f.date)}: ${num(x.v, d)} ${unit}</title></circle></a>`).join('')}
  </svg><div class="trend-foot"><span>${fmtDate(first.f.date)}: ${num(first.v, d)} ${unit}</span><span>${fmtDate(last.f.date)}: <b>${num(last.v, d)} ${unit}</b></span></div>`;
}

// ---------- Utvikling: råd fra sporene over en periode (js/coach.js) ----------
const DEV_PERIODS = { '12m': 'Siste 12 måneder', year: 'I år', last: 'I fjor', all: 'Alle år' };
// Typisk glidetall per klasse, brukt som anslag når produsenten ikke oppgir det og vingen har få turer
const classLd = (w) => { const m = String(w?.cls || '').toUpperCase().match(/CCC|\b(?:EN|LTF)?[- ]?([ABCD])\b/); return !m ? null : m[0] === 'CCC' ? 11 : { A: 7.5, B: 8.5, C: 9.5, D: 10.5 }[m[1]]; };

const devSelect = (period) => `<select id="devp" aria-label="Periode">${Object.entries(DEV_PERIODS).map(([k, v]) => `<option value="${k}" ${k === period ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
// Hvem grafene gjelder (?vis=klubb eller ?vis=alle, standard dine egne). Rådene gjelder bare dine.
const DEV_WHO = { '': 'Mine', klubb: 'Klubb', alle: 'Alle' };
const devWho = (who) => `<div class="seg" id="devw" role="group" aria-label="Hvem sine turer">${Object.entries(DEV_WHO).map(([k, v]) => `<button type="button" data-w="${k}" class="${k === who ? 'on' : ''}" aria-pressed="${k === who}" ${k === 'klubb' && who !== 'klubb' && !Store.me?.owner && !Store.me?.extRead ? 'hidden' : ''}>${v}</button>`).join('')}</div>`;
const devHash = (period, who) => '#/utvikling/' + period + (who ? '?vis=' + who : '');
function bindDevHead(period, who) {
  $('#devp').onchange = (e) => { location.hash = devHash(e.target.value, who); };
  $$('#devw [data-w]').forEach((b) => b.onclick = () => { location.hash = devHash(period, b.dataset.w); });
  // Klubbknappen for den som har hentet klubbpiloter selv
  const kb = $('#devw [data-w="klubb"]');
  if (kb?.hidden) Store.ext.clubs().then((c) => { if (hasExtPilots(c)) kb.hidden = false; }).catch(() => {});
}

async function pageDevelopment(periodArg) {
  const stale = pageToken();
  const period = DEV_PERIODS[periodArg] ? periodArg : '12m';
  const who = Object.keys(DEV_WHO).includes(new URLSearchParams(location.hash.split('?')[1] || '').get('vis') || '') ? new URLSearchParams(location.hash.split('?')[1] || '').get('vis') || '' : '';
  const all = await myFlights();
  if (stale()) return;
  const today = new Date().toISOString().slice(0, 10), y = +today.slice(0, 4);
  const range = period === '12m' ? [new Date(Date.now() - 364 * 864e5).toISOString().slice(0, 10), today]
    : period === 'year' ? [`${y}-01-01`, `${y}-12-31`] : period === 'last' ? [`${y - 1}-01-01`, `${y - 1}-12-31`] : [null, null];
  if (who) return devGroup(period, who, range, all, stale);
  const { s, prev, findings } = Coach.report(all, { from: range[0], to: range[1], ld: (f) => wingById(f.wingId)?.ld || classLd(wingById(f.wingId)), ldEst: (f) => !wingById(f.wingId)?.ld,
    wingName: (id) => wingById(id)?.name || null });
  const F = Coach.fmt;
  const tracked = all.filter((f) => f.stats && (!range[0] || (f.date >= range[0] && f.date <= range[1]))).sort((a, b) => a.date.localeCompare(b.date));
  const delta = (cur, old, d = 1, unit = '') => {
    if (!prev || cur == null || old == null || !prev.flights) return '';
    const x = cur - old; if (Math.abs(x) < Math.pow(10, -d) / 2) return '<span class="muted">som før</span>';
    return `<span class="${x > 0 ? 'up' : 'down'}">${x > 0 ? '+' : '−'}${F(Math.abs(x), d)}${unit}</span> mot forrige periode`;
  };
  const tile = (label, value, sub) => kpi(label, value, sub);
  // Ingen turer i perioden: si det og vis veien videre, i stedet for en side med nuller og streker
  if (!s.flights) {
    view.innerHTML = `${pageTabs('oversikt', 'utvikling')}
      <header class="page-head"><div><h1>Utvikling</h1><div class="muted">Hva sporene dine viser, og hva du kan prøve neste gang</div></div><div class="actions">${devWho(who)}${devSelect(period)}</div></header>
      <section class="card">${all.length ? `<p>Ingen turer i perioden «${esc(DEV_PERIODS[period])}». Siste tur var ${fmtDate(sortFlights([...all])[0].date)}.</p><a class="btn primary" href="#/utvikling/all">Vis alle år</a>`
  : '<p>Her ser du stig, glid og distanse over tid når du har turer med spor i loggen.</p><a class="btn primary" href="#/logg">Logg tur</a>'}</section>`;
    bindDevHead(period, who);
    return;
  }
  const flightLinks = (ids) => ids && ids.length ? `<div class="small">Eksempler: ${ids.map((id) => { const f = all.find((x) => x.id === id); return f ? `<a href="#/tur/${f.id}">${fmtDate(f.date)} ${esc(flightTitle(f))}</a>` : ''; }).join(' · ')}</div>` : '';
  view.innerHTML = `${pageTabs('oversikt', 'utvikling')}
    <header class="page-head"><div><h1>Utvikling</h1><div class="muted">Hva sporene dine viser, og hva du kan prøve neste gang</div></div>
      <div class="actions">${devWho(who)}${devSelect(period)}</div></header>
    <p class="muted">Basert på ${nOf(s.flights, 'tur', 'turer')}${s.tracked !== s.flights ? `, ${s.tracked} av dem med spor` : ''}, ${s.thermals} sirklinger i termikk og ${hours(s.sec)} timer${range[0] ? ` fra ${fmtDate(range[0])} til ${fmtDate(range[1] > today ? today : range[1])}` : ''}.</p>
    <section class="kpis">
      ${tile('Flytid', hours(s.sec) + ' t', delta(s.sec / 3600, prev?.sec / 3600, 1, ' t'))}
      ${tile('Snittstig i termikk', s.climb != null ? F(s.climb) + ' m/s' : '–', delta(s.climb, prev?.climb, 2, ' m/s'))}
      ${tile('Glid gjennom lufta', s.glideAir != null ? F(s.glideAir) : '–', delta(s.glideAir, prev?.glideAir, 1))}
      ${tile('Lengste XC', s.bestKm ? F(s.bestKm) + ' km' : '–', delta(s.bestKm, prev?.bestKm, 1, ' km'))}
    </section>
    <section class="card"><h2>Råd fra sporene</h2>
      ${findings.length ? findings.map((x) => `<div class="insight coach ${x.tone}"><b>${esc(x.title)}</b><p>${esc(x.text)}</p>${x.tip ? `<p class="tip"><span>Prøv:</span> ${esc(x.tip)}</p>` : ''}${flightLinks(x.refs)}</div>`).join('')
        : `<p class="muted">${s.tracked < 5 ? 'For få turer med spor i perioden til å si noe sikkert. Velg en lengre periode, eller importer flere spor.' : 'Ingen tydelige mønstre i perioden. Fortsett sånn.'}</p>`}
      <p class="muted small">Rådene er tommelfingerregler regnet ut fra sporene, ikke en vurdering fra en instruktør. Speedflying regnes ikke med i termikkrådene, og glidetallet sammenlignes bare for vinger der produsentens glidetall er lagt inn under Utstyr.</p></section>
    <section class="card"><h2>Over tid <span class="muted small">turer med spor i perioden, klikk på et punkt for å åpne turen</span></h2>
      <div class="trends">
        <div><h3>Arbeidsstigning</h3>${trend(tracked, (f) => f.stats.workingClimb, { unit: 'm/s', d: 2, color: '#F28B3D' })}</div>
        <div><h3>Glidetall</h3>${trend(tracked, (f) => f.stats.glideRatio, { unit: ': 1', d: 1, color: '#73AABD' })}</div>
        <div><h3>XC-distanse</h3>${trend(tracked, (f) => f.stats.score?.km, { unit: 'km', d: 1, color: Theme.css('--bar') })}</div>
        <div><h3>Tid i termikk</h3>${trend(tracked, (f) => (f.stats.circlingShare ?? null) != null ? f.stats.circlingShare * 100 : null, { unit: '%', d: 0, color: '#7BB33A' })}</div>
      </div>
    </section>
    <section class="card"><h2>Tallene bak</h2><dl class="facts">
      <dt>Termikk</dt><dd>${s.thermals} sirklinger på ${s.thermalFlights} turer · gikk ut mens det steg: ${s.thermals ? Math.round((s.earlyExits / s.thermals) * 100) + ' %' : '–'}</dd>
      <dt>Svingretning</dt><dd>Venstre ${s.left.n} (${s.left.avg != null ? F(s.left.avg) + ' m/s' : '–'}) · høyre ${s.right.n} (${s.right.avg != null ? F(s.right.avg) + ' m/s' : '–'})</dd>
      <dt>Beste minutt</dt><dd>${s.peak60 != null ? F(s.peak60) + ' m/s (median per tur)' : '–'}</dd>
      <dt>Høyest over start</dt><dd>${s.aboveTakeoff != null ? F(s.aboveTakeoff, 0) + ' m (median per tur med termikk)' : '–'}</dd>
      <dt>Andel sirkling</dt><dd>${s.circling != null ? Math.round(s.circling * 100) + ' % av flytiden' : '–'}</dd>
      <dt>XC</dt><dd>${F(s.xcKm, 0)} km totalt · ${s.xcFlights} turer over 10 km</dd>
      <dt>Høydegevinst i termikk</dt><dd>${num(tracked.reduce((x, f) => x + (f.stats.thermalGain || 0), 0) / 1000, 1)} km samlet · ${hours(tracked.reduce((x, f) => x + (f.stats.thermalSec || 0), 0))} timer i termikk</dd>
      <dt>Glid</dt><dd>${num(tracked.reduce((x, f) => x + (f.stats.glideKm || 0), 0), 0)} km samlet</dd>
      ${prev && prev.flights ? `<dt>Forrige periode</dt><dd>${prev.flights} turer, ${hours(prev.sec)} timer (${fmtDate(prev.from)}–${fmtDate(prev.to)})</dd>` : ''}
    </dl></section>`;
  bindDevHead(period, who);
}

// Utvikling for klubben eller alle: stig i termikk, XC og flytid over tid for turene med spor, med dine tall ved siden av.
// Klubb = klubbturene med analysert spor (GET /api/ext/track-stats/flights). Alle = dine, de andre har delt med deg, og
// klubbturene, der en klubbtur som også er en tur i Flylogg, telles én gang. Rådene gjelder bare dine egne turer.
async function devGroup(period, who, range, mine, stale) {
  const inRange = (d) => !range[0] || (d >= range[0] && d <= range[1]);
  view.innerHTML = `${pageTabs('oversikt', 'utvikling')}
    <header class="page-head"><div><h1>Utvikling</h1><div class="muted">${who === 'klubb' ? 'Klubbturene med spor' : 'Alle turene med spor du kan se'}, med dine tall ved siden av</div></div>
      <div class="actions">${devWho(who)}${devSelect(period)}</div></header>
    <div id="devg"><section class="card"><p class="muted">Henter turene …</p></section></div>`;
  bindDevHead(period, who);
  const own = (f) => ({ id: f.id, date: f.date, climb: f.stats?.workingClimb ?? null, km: f.stats?.score?.km ?? null, dur: f.duration || null, me: isMine(f), pilot: pilotKey(f) });
  const [x, flights] = await Promise.all([Store.ext.devStats(range[0], range[1]).catch(() => ({ flights: [] })), who === 'alle' ? Store.allFlights() : []]);
  if (stale() || !$('#devg')) return;
  const known = new Set(flights.map((f) => String(f.extRef?.tripId || '')).filter(Boolean));
  const club = (x.flights || []).filter((f) => /^\d{1,9}$/.test(f.trip) && (who === 'klubb' || !known.has(f.trip)))
    .map((f) => ({ id: 'x-' + f.trip, date: f.date, climb: f.climb, km: f.km, dur: f.dur, me: false, pilot: 'x:' + f.pilot }));
  const list = [...flights.filter((f) => f.stats && f.date && inRange(f.date)).map(own), ...club].sort((a, b) => a.date.localeCompare(b.date));
  const mineL = mine.filter((f) => f.stats && f.date && inRange(f.date)).map(own);
  const med = (l, k) => { const v = l.map((f) => f[k]).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
  const best = (l) => l.reduce((b, f) => ((f.km || 0) > (b?.km || 0) ? f : b), null);
  if (!list.length) {
    $('#devg').innerHTML = `<section class="card"><p>Ingen ${who === 'klubb' ? 'klubbturer' : 'turer'} med analysert spor i perioden «${esc(DEV_PERIODS[period])}».</p><a class="btn" href="${esc(devHash('all', who))}">Vis alle år</a></section>`;
    return;
  }
  const pilots = new Set(list.map((f) => f.pilot)).size, b = best(list);
  const yours = (v, fmt) => (v != null ? `dine: ${fmt(v)}` : 'ingen av dine i perioden');
  $('#devg').innerHTML = `
    <p class="muted">Basert på ${nOf(list.length, 'tur', 'turer')} med spor fra ${nOf(pilots, 'pilot', 'piloter')}${range[0] ? ` fra ${fmtDate(range[0])} til ${fmtDate(range[1])}` : ''}${x.limit ? `, de ${num(x.limit)} nyeste klubbturene` : ''}. Hver prikk er en tur, eller snittet for en måned når det er mange.</p>
    <section class="kpis">
      ${kpi('Turer med spor', num(list.length), `${num(mineL.length)} av dem dine`)}
      ${kpi('Flytid', hours(list.reduce((t, f) => t + (f.dur || 0), 0)) + ' t', yours(mineL.length ? mineL.reduce((t, f) => t + (f.dur || 0), 0) : null, (v) => hours(v) + ' t'))}
      ${kpi('Snittstig i termikk', med(list, 'climb') != null ? num(med(list, 'climb'), 2) + ' m/s' : '–', yours(med(mineL, 'climb'), (v) => num(v, 2) + ' m/s'))}
      ${kpi('Lengste XC', b?.km ? num(b.km, 1) + ' km' : '–', yours(best(mineL)?.km || null, (v) => num(v, 1) + ' km'))}
    </section>
    <section class="card"><h2>Over tid <span class="muted small">${who === 'klubb' ? 'klubbturene' : 'alle turene'} med spor, klikk på et punkt for å åpne turen</span></h2>
      <div class="trends">
        <div><h3>Arbeidsstigning</h3>${trend(list, (f) => f.climb, { unit: 'm/s', d: 2, color: '#F28B3D' })}</div>
        <div><h3>XC-distanse</h3>${trend(list, (f) => f.km, { unit: 'km', d: 1, color: Theme.css('--bar') })}</div>
      </div>
      <p class="muted small">Glidetall og tid i termikk regnes bare for dine egne turer. Se «Mine» for dem og for rådene fra sporene.</p>
    </section>`;
}

// Rekordene blant turene i lista (et år eller alle år). Tom tekst når ingen turer har spor.
function recordsHtml(list) {
  const tracked = list.filter((f) => f.stats).sort((a, b) => a.date.localeCompare(b.date));
  const rec = (fn, fmt, label, filter = () => true) => {
    const f = tracked.filter(filter).reduce((b, x) => ((fn(x) ?? -Infinity) > (b ? fn(b) ?? -Infinity : -Infinity) ? x : b), null);
    return f && fn(f) != null ? `<a class="rec" href="#/tur/${f.id}"><span>${label}</span><b>${fmt(fn(f))}</b><em>${flightTitle(f)}</em><em>${fmtDate(f.date)}</em></a>` : '';
  };
  const longest = list.reduce((b, x) => ((x.duration || 0) > (b ? b.duration : -1) ? x : b), null);
  return [
    longest ? `<a class="rec" href="#/tur/${longest.id}"><span>Lengste tur</span><b>${fmtDur(longest.duration)}</b><em>${flightTitle(longest)}</em><em>${fmtDate(longest.date)}</em></a>` : '',
    rec((f) => f.stats.score ? f.stats.score.km : null, (v) => num(v, 1) + ' km', 'Lengste XC'),
    rec((f) => f.stats.maxAlt, (v) => num(v) + ' moh', 'Høyest'),
    rec((f) => f.stats.maxClimb60 ?? null, (v) => num(v, 1) + ' m/s', 'Sterkeste stig, 60 s'),
    rec((f) => f.stats.glideRatio, (v) => num(v, 1) + ' : 1', 'Beste glidetall', (f) => (f.stats.glideKm || 0) >= 5),
    rec((f) => f.stats.score ? f.stats.score.leonardo : null, (v) => num(v, 1) + ' p', 'Flest Leonardo-poeng'),
    rec((f) => f.stats.workingClimb, (v) => num(v, 2) + ' m/s', 'Beste arbeidsstigning', (f) => f.stats.thermals >= 3),
    rec((f) => f.stats.maxDist ? f.stats.maxDist / 1000 : null, (v) => num(v, 1) + ' km', 'Lengst fra start'),
    rec((f) => /trekant|fai|triangle/i.test(f.stats.score?.type || '') ? f.stats.score.km : null, (v) => num(v, 1) + ' km', 'Største trekant'),
    rec((f) => f.stats.maxAboveTakeoff, (v) => num(v) + ' m', 'Høyest over start'),
    rec((f) => f.stats.altGain, (v) => num(v) + ' m', 'Mest samlet stigning'),
    rec((f) => isHike(f) ? f.stats.hike?.gain ?? null : null, (v) => num(v) + ' m', 'Lengst gått opp'),
  ].filter(Boolean).join('');
}

// Snitt for turene i lista. Per år regnes bare for alle år, fra første tur.
function averagesHtml(list, perYear) {
  const tracked = list.filter((f) => f.stats);
  const sec = list.reduce((x, f) => x + (f.duration || 0), 0), first = list.map((f) => f.date).sort()[0];
  const yrs = first ? Math.max(1, (Date.now() - Date.parse(first)) / (30.44 * 864e5)) / 12 : 1;
  const km = tracked.reduce((x, f) => x + (f.stats.score?.km || 0), 0);
  const act = new Set(list.map((f) => f.date.slice(0, 7))).size;
  const cell = (l, v) => `<div><span class="kpi-l">${l}</span><b>${v}</b></div>`;
  return `<div class="season avg6">
    ${cell('XC per tur med spor', num(km / Math.max(1, tracked.length), 1) + ' km')}
    ${perYear ? cell('Turer per år', num(list.length / yrs, 1)) + cell('Timer per år', num(sec / 3600 / yrs, 1)) : ''}
    ${cell('Turer per aktiv måned', num(list.length / Math.max(1, act), 1))}${cell('Hike &amp; fly', `${list.filter(isHike).length} turer`)}
  </div>`;
}

// Stablede søyler per år (years) eller per måned i et år (year), delt på gren eller vinge. Valgene huskes.
function bindDist(list, years, year) {
  const dst = { m: 'tid', s: 'gren', ...(Store.LS.get('prefs', {}).dist || {}) };
  const MN = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des'];
  const draw = () => {
    const val = (f) => dst.m === 'tid' ? (f.duration || 0) / 3600 : dst.m === 'antall' ? 1 : (f.stats?.score?.km || 0);
    const key = (f) => dst.s === 'gren' ? f.category : (f.wingId || '');
    const lab = (k) => dst.s === 'gren' ? (CATS[k] || k) : ((wingById(k) || {}).name || 'Uten vinge');
    const cols = year ? MN.map((m, i) => [`${year}-${String(i + 1).padStart(2, '0')}`, m]) : years.map((y) => [y, "'" + y.slice(2)]);
    const pick = (f, c) => f.date.startsWith(c);
    const tot = new Map(); list.forEach((f) => { if (cols.some(([c]) => pick(f, c))) tot.set(key(f), (tot.get(key(f)) || 0) + val(f)); });
    const keys = [...tot.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const top = keys.slice(0, 8), other = keys.length > 8;
    const cmap = (k) => (dst.s === 'gren' ? ({ PG: '#2E7DAF', SPG: '#3F9E5A', TANDEM: '#D9822B', HG: '#7E5BC2' }[k] || '#8A939C') : (top.includes(k) ? GLIDE_COLORS[top.indexOf(k) % GLIDE_COLORS.length] : '#B5BCC3'));
    const data = cols.map(([c, l]) => {
      const m = new Map(); list.filter((f) => pick(f, c)).forEach((f) => { const k = top.includes(key(f)) ? key(f) : '_'; m.set(k, (m.get(k) || 0) + val(f)); });
      return { l, m, sum: [...m.values()].reduce((a, b) => a + b, 0) };
    });
    // Samme stil som de andre søylediagrammene (Charts.bars): fast høyde og bredder i prosent, så tekst og søyler ikke
    // skaleres med bredden på kortet. PG, eller vingen med mest, får hovedfargen til grafene.
    const max = Math.max(1e-9, ...data.map((d) => d.sum)), H = 180, bw = 100 / Math.max(1, data.length);
    const main = dst.s === 'gren' ? 'PG' : top[0];
    const fill = (k) => (k === main ? 'class="main"' : `fill="${cmap(k)}"`), swatch = (k) => (k === main ? 'var(--bar)' : cmap(k));
    const fmtV = (v) => dst.m === 'antall' ? num(v) : num(v, v < 10 ? 1 : 0);
    const bars = data.map((d, i) => {
      let y = H - 20; const x = i * bw + bw * 0.15, w = bw * 0.7;
      const segs = [...top, '_'].filter((k) => d.m.get(k)).map((k) => { const h = (d.m.get(k) / max) * (H - 44); y -= h; return `<rect x="${x}%" y="${y}" width="${w}%" height="${Math.max(0.5, h)}" rx="2" ${fill(k)}><title>${esc(k === '_' ? 'Andre' : lab(k))}: ${fmtV(d.m.get(k))}</title></rect>`; }).join('');
      return `<g>${segs}${d.sum ? `<text x="${x + w / 2}%" y="${y - 4}" text-anchor="middle" class="v">${fmtV(d.sum)}</text>` : ''}<text x="${x + w / 2}%" y="${H - 5}" text-anchor="middle">${d.l}</text></g>`;
    }).join('');
    const what = { tid: 'Flytimer', antall: 'Antall turer', km: 'XC km' }[dst.m];
    $('#dist').innerHTML = `<svg class="stackbars" width="100%" height="${H}" role="img" aria-label="${what} per ${year ? 'måned i ' + esc(year) : 'år'}, delt på ${dst.s}">${bars}</svg>
      <div class="legend">${top.map((k) => `<span><i style="background:${swatch(k)}"></i>${esc(lab(k))}</span>`).join('')}${other ? `<span><i style="background:${cmap('_')}"></i>Andre</span>` : ''}</div>`;
    press($$('#dm button'), (b) => b.dataset.v === dst.m);
    press($$('#ds button'), (b) => b.dataset.v === dst.s);
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), dist: { m: dst.m, s: dst.s } });
  };
  $('#dm').onclick = (e) => { const b = e.target.closest('button'); if (b) { dst.m = b.dataset.v; draw(); } };
  $('#ds').onclick = (e) => { const b = e.target.closest('button'); if (b) { dst.s = b.dataset.v; draw(); } };
  draw();
}

// Sammendrag per gruppe (gren, vinge, flysted, år eller måned) for turene som vises i turlista
const GROUPS = {
  tur: ['Tur'],
  gren: ['Gren', (f) => f.category, (k) => catBadge(k) + ' ' + CATS[k], 'fc'],
  vinge: ['Vinge', (f) => f.wingId || '-', (k) => esc((wingById(k) || {}).name || 'Ukjent'), 'fw'],
  sted: ['Flysted', (f) => f.siteId || '-', (k) => (k !== '-' ? esc(siteName(k)) : 'Annet'), 'fs'],
  aar: ['År', (f) => f.date.slice(0, 4), (k) => k, 'fy'],
};
function groupTable(list, g) {
  const [first, keyFn, labelFn, filter] = GROUPS[g];
  const m = new Map();
  list.forEach((f) => { const k = keyFn(f); if (!m.has(k)) m.set(k, []); m.get(k).push(f); });
  const rows = [...m.entries()].map(([k, l]) => ({ k, label: labelFn(k), ...agg(l), last: l.map((f) => f.date).sort().pop() }));
  rows.sort(g === 'aar' ? (a, b) => b.k.localeCompare(a.k) : (a, b) => b.sec - a.sec);
  if (!rows.length) return '<p class="muted pad">Ingen turer.</p>';
  return `<div class="hscroll"><table class="tbl stick"><thead><tr><th>${first}</th><th class="r">Turer</th><th class="r m-hide">Starter</th><th class="r">Timer</th><th class="r">XC km</th><th class="r m-hide">Lengst XC</th><th class="r m-hide">XContest p</th><th class="r m-hide" title="Høydegevinst delt på tid i termikk">Arb.stig</th><th class="r m-hide" title="Median av glidetallet per tur">Glidetall</th><th class="r m-hide">Maks høyde</th><th class="m-hide">Sist</th></tr></thead><tbody>
    ${rows.map((r) => `<tr data-grp="${esc(filter)}" data-gv="${esc(r.k)}"><td><button type="button" class="link rowlink">${r.label}</button></td><td class="r">${r.n}</td><td class="r m-hide">${r.starts}</td><td class="r">${hours(r.sec)}</td><td class="r">${num(r.km, 1)}</td><td class="r m-hide">${r.maxKm ? num(r.maxKm, 1) + ' km' : '–'}</td>
      <td class="r m-hide">${r.xcPts ? num(r.xcPts, 1) : '–'}</td><td class="r m-hide">${r.climb != null ? num(r.climb, 2) + ' m/s' : '–'}</td><td class="r m-hide">${r.glide ? num(r.glide, 1) + ':1' : '–'}</td>
      <td class="r m-hide">${r.maxAlt ? num(r.maxAlt) + ' m' : '–'}</td><td class="nowrap m-hide">${fmtDate(r.last)}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted small pad">Klikk på en rad for å se turene. Arbeidsstigning er høydegevinsten i termikk delt på tiden i termikk, glidetall er medianen per tur.</p>`;
}

// ---------- Utstyr ----------
// ---------- Glidetall: sammenlign vinger over tid og på samme startsted ----------
const GLIDE_COLORS = ['#2E7DAF', '#D9822B', '#3F9E5A', '#B8457A', '#7E5BC2', '#1E9E95', '#C2413B', '#8A6B4E', '#B8901E', '#5C7A99'];
const GLIDE_METRICS = {
  luft: ['Gjennom lufta', 'Glid på minst 300 m, med vinden målt i termikken trukket fra. Best for å sammenligne vinger, men krever termikk på turen.', (f) => f.stats?.glide?.air],
  bakke: ['Over bakken', 'Glid på minst 300 m over bakken. Medvind gir høyere tall, motvind lavere.', (f) => f.stats?.glide?.ground],
  topp: ['Start til landing', 'Rett linje fra start til landing delt på høydeforskjellen, for turer uten løft. Avhenger av hvor du lander.', (f) => f.stats?.sled?.ratio],
};
const quant = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };

async function pageGlide() {
  const st = { metric: 'luft', cat: 'PG', site: '', type: '', ...(Store.LS.get('prefs', {}).glide || {}) };
  view.innerHTML = '<section class="card"><p class="muted">Regner ut glidetall …</p></section>';
  const all = (await ensureStats(await myFlights())).filter((f) => f.track && f.stats);
  let order = [];
  const color = (id) => (!id ? '#8A939C' : GLIDE_COLORS[order.indexOf(id) % GLIDE_COLORS.length]);
  const wname = (id) => (wingById(id) || {}).name || 'Uten vinge';

  function draw() {
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), glide: st });
    const [, mHelp, get] = GLIDE_METRICS[st.metric];
    const base = all.filter((f) => (!st.cat || f.category === st.cat) && (st.type === 'alle' || ((wingById(f.wingId) || {}).type || '') === st.type)).map((f) => ({ f, v: get(f) })).filter((x) => Number.isFinite(x.v) && x.v >= 1 && x.v <= 20);
    const list = base.filter((x) => !st.site || x.f.siteId === st.site);
    // Per vinge
    const by = new Map();
    list.forEach((x) => { const k = x.f.wingId || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(x); });
    const rows = [...by].map(([id, l]) => {
      const v = l.map((x) => x.v), d = l.map((x) => x.f.date).sort();
      return { id, l, n: l.length, med: quant(v, 0.5), p25: quant(v, 0.25), p75: quant(v, 0.75), best: Math.max(...v), from: d[0].slice(0, 4), to: d[d.length - 1].slice(0, 4) };
    }).sort((a, b) => b.med - a.med);
    // Fargene fordeles på vingene som har tall i utvalget, i rekkefølgen de ble tatt i bruk
    order = rows.filter((r) => r.id).map((r) => [r.id, r.l.map((x) => x.f.date).sort()[0]]).sort((a, b) => a[1].localeCompare(b[1])).map(([id]) => id);
    const maxV = Math.ceil(Math.max(6, ...list.map((x) => x.v)));
    const W = 360, X = (v) => 8 + ((v - 1) / (maxV - 1)) * (W - 16);
    const strip = (r) => `<svg class="glide-strip" viewBox="0 0 ${W} 22" preserveAspectRatio="none" aria-hidden="true">
      <rect x="${X(r.p25)}" y="5" width="${Math.max(2, X(r.p75) - X(r.p25))}" height="12" rx="3" fill="${color(r.id)}" opacity=".18"/>
      ${r.l.map((x) => `<circle cx="${X(x.v)}" cy="11" r="2.6" fill="${color(r.id)}" opacity=".55"><title>${esc(x.f.date)}: ${num(x.v, 1)}</title></circle>`).join('')}
      <rect x="${X(r.med) - 1.5}" y="2" width="3" height="18" fill="${color(r.id)}"/></svg>`;
    const ticks = Array.from({ length: maxV }, (_, i) => i + 1).filter((v) => maxV <= 12 || v % 2 === 1);
    // Over tid
    const dates = list.map((x) => Date.parse(x.f.date));
    const t0 = Math.min(...dates), t1 = Math.max(...dates), TW = 720, TH = 220;
    const tx = (d) => 40 + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (TW - 56), ty = (v) => TH - 24 - ((v - 1) / (maxV - 1)) * (TH - 40);
    const years = []; for (let y = new Date(t0).getFullYear(); y <= new Date(t1).getFullYear(); y++) years.push(y);
    // Samme startsted: steder med minst to vinger med minst to turer
    const bySite = new Map();
    base.filter((x) => x.f.siteId).forEach((x) => {
      if (!bySite.has(x.f.siteId)) bySite.set(x.f.siteId, new Map());
      const m = bySite.get(x.f.siteId), k = x.f.wingId || ''; if (!m.has(k)) m.set(k, []); m.get(k).push(x.v);
    });
    const siteRows = [...bySite].map(([sid, m]) => ({ sid, wings: [...m].filter(([, v]) => v.length >= 2).map(([id, v]) => ({ id, n: v.length, med: quant(v, 0.5) })) }))
      .filter((r) => r.wings.length >= 2).sort((a, b) => b.wings.reduce((s, w) => s + w.n, 0) - a.wings.reduce((s, w) => s + w.n, 0));
    const siteOpts = [...bySite.keys()].map((sid) => [sid, siteMain(sid)?.siteName || siteMain(sid)?.name || sid]).sort((a, b) => a[1].localeCompare(b[1], 'nb'));

    view.innerHTML = `
      <header class="page-head"><h1><a class="crumb" href="#/utstyr">Utstyr</a> › Glidetall</h1></header>
      <section class="card filters">
        <div class="seg" role="group" aria-label="Mål">${Object.entries(GLIDE_METRICS).map(([k, [n]]) => `<button class="btn sm ${k === st.metric ? 'primary' : ''}" aria-pressed="${k === st.metric}" data-m="${k}">${n}</button>`).join('')}</div>
        <select id="gcat" aria-label="Gren">${Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${k === st.cat ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <select id="gtype" title="Vingetype"><option value="alle" ${st.type === 'alle' ? 'selected' : ''}>Alle vingetyper</option>${Object.entries(WING_TYPES).map(([k, v]) => `<option value="${k}" ${k === st.type ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <select id="gsite" aria-label="Startsted"><option value="">Alle startsteder</option>${siteOpts.map(([id, n]) => `<option value="${esc(id)}" ${id === st.site ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
        <p class="muted small">${esc(mHelp)} Medianen er den tykke streken, feltet er de midterste 50 % av turene. Vekt, trim, speedbar og luftmasse påvirker også tallet.</p>
      </section>
      ${!list.length ? `<section class="card"><p class="muted">Ingen turer med dette målet${st.site ? ' på dette startstedet' : ''}. Prøv et annet mål eller alle startsteder.</p></section>` : `
      <section class="card flush"><div class="card-head"><h2>Vingene${st.site ? ' på ' + esc(siteMain(st.site)?.siteName || '') : ''}</h2><span class="sp"></span><span class="muted small">${list.length} turer</span></div>
        <div class="hscroll"><table class="tbl glide-tbl"><thead><tr><th>Vinge</th><th>År</th><th class="r">Turer</th><th class="r">Median</th><th class="r">Midt 50 %</th><th class="r">Beste</th><th class="glide-axis">${ticks.map((v) => `<span style="left:${(X(v) / W) * 100}%">${v}</span>`).join('')}</th></tr></thead><tbody>
        ${rows.map((r) => `<tr class="${r.n < 3 ? 'muted' : ''}"><td><span class="dot" style="background:${color(r.id)}"></span>${esc(wname(r.id))}</td><td class="nowrap">${r.from === r.to ? r.from : r.from + '–' + r.to}</td><td class="r">${r.n}</td>
          <td class="r"><b>${num(r.med, 1)}</b></td><td class="r nowrap">${num(r.p25, 1)}–${num(r.p75, 1)}</td><td class="r">${num(r.best, 1)}</td><td class="glide-cell">${strip(r)}</td></tr>`).join('')}
        </tbody></table></div>
        ${rows.some((r) => r.n < 3) ? '<p class="muted small pad">Vinger med færre enn tre turer er tonet ned: der sier tallet lite.</p>' : ''}
      </section>
      <section class="card"><h2>Over tid</h2>
        <svg class="glide-time" viewBox="0 0 ${TW} ${TH}" role="group" aria-label="Glidetall per tur over tid, farget etter vinge">
          ${ticks.map((v) => `<line x1="40" x2="${TW - 16}" y1="${ty(v)}" y2="${ty(v)}" class="gl-grid"/><text x="32" y="${ty(v) + 4}" text-anchor="end" class="gl-lbl">${v}</text>`).join('')}
          ${years.filter((y, i) => years.length < 12 || i % 2 === 0).map((y) => { const x = tx(`${y}-01-01`); return x >= 40 ? `<text x="${x}" y="${TH - 6}" class="gl-lbl" text-anchor="middle">${y}</text>` : ''; }).join('')}
          ${list.map((x) => `<a href="#/tur/${esc(x.f.id)}"><circle cx="${tx(x.f.date)}" cy="${ty(x.v)}" r="3.4" fill="${color(x.f.wingId)}" opacity=".75"><title>${esc(x.f.date)} · ${esc(wname(x.f.wingId))} · ${esc(x.f.launchName || '')}: ${num(x.v, 1)}</title></circle></a>`).join('')}
        </svg>
        <div class="legend">${rows.map((r) => `<span><span class="dot" style="background:${color(r.id)}"></span>${esc(wname(r.id))}</span>`).join('')}</div>
      </section>`}
      ${!st.site && siteRows.length ? `<section class="card flush"><div class="card-head"><h2>Samme startsted</h2><span class="sp"></span><span class="muted small">steder der minst to vinger har minst to turer</span></div>
        <div class="hscroll"><table class="tbl"><thead><tr><th>Startsted</th><th>Vinger (median, antall turer)</th></tr></thead><tbody>
        ${siteRows.slice(0, 25).map((r) => { const best = Math.max(...r.wings.map((w) => w.med)); return `<tr><td><a href="#" data-site="${esc(r.sid)}">${esc(siteMain(r.sid)?.siteName || r.sid)}</a></td><td>${r.wings.sort((a, b) => b.med - a.med).map((w) => `<span class="gl-chip ${w.med === best ? 'best' : ''}"><span class="dot" style="background:${color(w.id)}"></span>${esc(wname(w.id))} <b>${num(w.med, 1)}</b> <span class="muted">(${w.n})</span></span>`).join(' ')}</td></tr>`; }).join('')}
        </tbody></table></div></section>` : ''}`;
    $$('[data-m]').forEach((b) => b.onclick = () => { st.metric = b.dataset.m; draw(); });
    $('#gcat').onchange = (e) => { st.cat = e.target.value; st.site = ''; draw(); };
    $('#gsite').onchange = (e) => { st.site = e.target.value; draw(); };
    $('#gtype').onchange = (e) => { st.type = e.target.value; st.site = ''; draw(); };
    $$('[data-site]').forEach((a) => a.onclick = (e) => { e.preventDefault(); st.site = a.dataset.site; draw(); window.scrollTo(0, 0); });
  }
  draw();
}

// Kartlag for å finne et startsted: topo, flyfoto, terreng (relieff med topo over) og verdenskartet
function pickLayers() {
  const layer = (k, o = {}) => L.tileLayer(tile(k).url || '', { maxZoom: tile(k).max || 18, attribution: attrOf(k), ...o });
  const topo = () => layer('topo', { className: 'topo-tiles' });
  const out = { [tile('topo').label || 'Topokart']: topo(), [SAT_LABEL]: layer('sat') };
  if (tile('shade').url) out['Terreng (relieff og topo)'] = L.layerGroup([layer('shade'), topo().setOpacity(0.55)]);
  if (BASE.url) out[BASE.label || 'Verdenskart'] = layer('base', { className: 'topo-tiles' });
  return out;
}
// Koordinater som desimalgrader («68.4312, 17.4521», også med komma som desimaltegn: «68,4312 17,4521») eller
// grader, minutter og sekunder («68°25'52"N 17°27'07"E», «N68 25.87 E17 27.12»). Sør og vest gir minus.
function parseCoords(txt) {
  const s = String(txt || '').trim().toUpperCase().replace(/[′’]/g, "'").replace(/[″”]/g, '"');
  if (!s) return null;
  const ok = (lat, lon) => (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null);
  let m = s.match(/^(-?\d{1,2}(?:[.,]\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:[.,]\d+)?)$/);
  if (m && !/[°'"NSEØWV]/.test(s)) return ok(+m[1].replace(',', '.'), +m[2].replace(',', '.'));
  const parts = [...s.matchAll(/([NSEØWV])?\s*(\d{1,3}(?:[.,]\d+)?)\s*°?\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*'?)?\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*"?)?\s*([NSEØWV])?/g)].filter((x) => x[2]);
  if (parts.length !== 2) return null;
  const val = (x) => { const d = +x[2].replace(',', '.') + (x[3] ? +x[3].replace(',', '.') / 60 : 0) + (x[4] ? +x[4].replace(',', '.') / 3600 : 0); const h = x[1] || x[5] || ''; return { v: /[SWV]/.test(h) ? -d : d, h }; };
  const a = val(parts[0]), b = val(parts[1]);
  if (/[EØWV]/.test(a.h) && /[NS]/.test(b.h)) return ok(b.v, a.v);
  return ok(a.v, b.v);
}

export { agg, pageDevelopment, recordsHtml, averagesHtml, bindDist, GROUPS, groupTable, quant, pageGlide, pickLayers, parseCoords };
