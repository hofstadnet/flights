// Flylogg: Turer som kort (Turer › Mine, valget «Kort / Tabell», som Stasjoner i Været).
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
//
// Hvert kort er en vanlig lenke til turen (Ctrl/⌘-klikk og midtklikk åpner i ny fane, høyreklikk gir nettleserens
// meny). Turer med spor får et lite kart med sporet og høydeprofilen, turer ført for hånd en flate med flytid og antall
// starter, like høy, så lista er like ryddig uansett. Kortene tegnes i sider som radene (growRows i common.js). Sporet
// hentes og kartet lages først når kortet er nær skjermen, høyst tre om gangen, og kartet fjernes igjen når kortet er
// langt utenfor, så en liste med tusenvis av turer aldri har mer enn noen titalls kart i siden.
import './ready.js';
import { esc, fmtClock, fmtDate, fmtDur, nOf, num } from './base.js';
import { catBadge, flightKm, flightTitle, hikeBadge, visBadge } from './common.js';
import { wingById } from './wings.js';
import { topoLayer } from './layers.js';
import { cleanup } from './router.js';
import { cachedPoints, drawTrack, loadPoints, profileSvg, STILL_MAP } from './trackthumb.js';

// Sorteringen på kortene, samme nøkler som kolonnene i tabellen (prefs.flightSort)
const CARD_SORTS = [
  ['date:-1', 'Nyeste først'], ['date:1', 'Eldste først'], ['dur:-1', 'Lengst flytid'], ['km:-1', 'Lengst XC'],
  ['alt:-1', 'Høyest'], ['site:1', 'Flysted A–Å'], ['wing:1', 'Vinge A–Å'],
];
const sortSelect = (sort) => {
  const cur = `${sort.key}:${sort.dir}`, opts = CARD_SORTS.some(([v]) => v === cur) ? CARD_SORTS : [[cur, 'Som i tabellen'], ...CARD_SORTS];
  return `<select id="csort" aria-label="Sorter kortene">${opts.map(([v, t]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
};

const kpi = (label, value) => `<div><b>${value}</b><span>${label}</span></div>`;

/** Ett kort. together: Map id → andre i lufta samtidig. */
const flightCard = (together) => (f) => {
  const s = f.stats || {}, xc = flightKm(f), wing = (wingById(f.wingId) || {}).name || f.gliderInFile || '';
  const others = (together && together.get(f.id)) || [];
  const sub = [`<span class="nowrap">${fmtDate(f.date)}</span>`, f.start ? `<span class="nowrap">${fmtClock(f.start)}</span>` : '', wing ? esc(wing) : ''].filter(Boolean).join(' · ');
  // Tre tall på én linje. Ført for hånd står flytiden og startene på flaten, så de gjentas ikke her.
  const kpis = f.track ? [
    kpi('Flytid', fmtDur(f.duration)),
    xc ? kpi(s.score?.type ? esc(s.score.type) : 'Distanse', num(xc, 1) + ' km') : '',
    Number.isFinite(s.maxAlt) ? kpi('Maks', num(s.maxAlt) + ' moh') : '',
    (f.starts || 1) > 1 ? kpi('Starter', num(f.starts)) : '',
  ].filter(Boolean).slice(0, 3).join('') : '';
  // Ført for hånd: flytiden og startene er det turen har, og det er det flaten viser
  const vis = f.track
    ? `<div class="fcard-map" aria-hidden="true"></div><div class="fcard-prof"></div>`
    : `<div class="fcard-plate"><b>${fmtDur(f.duration)}</b><span>${(f.starts || 1) > 1 ? nOf(f.starts, 'start', 'starter') : 'flytid'}</span></div>`;
  return `<article class="fcard${f.track ? ' trk' : ' hand'}" data-noprev data-fid="${esc(f.id)}">
    <div class="fcard-vis">${vis}<span class="fcard-tag">${f.track ? esc(f.track.format || 'spor') : 'Ført for hånd'}</span></div>
    <div class="fcard-body">
      <h3 class="fcard-title"><a class="fcard-link" href="#/tur/${esc(f.id)}">${flightTitle(f)}${f.landingName ? ` <span class="muted">→ ${esc(f.landingName)}</span>` : ''}</a></h3>
      <div class="fcard-sub muted small">${catBadge(f.category)}${hikeBadge(f)} ${sub}</div>
      ${kpis ? `<div class="fcard-kpis">${kpis}</div>` : ''}
      <div class="fcard-foot">${visBadge(f)}${others.length ? ` <span class="badge src" title="${esc(others.map((o) => o.name).join(', '))}">${nOf(others.length, 'annen', 'andre')} i lufta</span>` : ''}</div>
    </div></article>`;
};

const cardGrid = (list, together) => `<div class="fcards">${list.map(flightCard(together)).join('')}</div>`;

// ---------- Kart og spor når kortet er synlig ----------
const MAX_LOADS = 3;
let live = null;

/** Følger kortene i grid: henter sporet og lager kartet når et kort er nær skjermen. Kall igjen etter nye kort. */
function watchCards(grid, flightsById) {
  if (live && live.grid !== grid) live.stop();
  if (!live) live = start(grid, flightsById);
  live.observe();
}

function start(grid, flightsById) {
  const maps = new Map(); // kort → { map, layer }
  const queue = [], busy = new Set();
  let stopped = false;
  const near = new Set();
  const draw = (el, pts) => {
    const box = el.querySelector('.fcard-map'); if (!box || maps.has(el)) return;
    const map = L.map(box, STILL_MAP);
    map.attributionControl.setPrefix(false); map.attributionControl.setPosition('topright');
    topoLayer().addTo(map);
    const layer = L.layerGroup().addTo(map);
    drawTrack(map, layer, pts, 10);
    maps.set(el, { map, layer });
    const prof = el.querySelector('.fcard-prof');
    if (prof && !prof.firstChild) { const svg = profileSvg(pts, { w: 300, h: 34, cls: 'fcard-svg', stretch: true }); if (svg) prof.append(svg); }
  };
  const failed = (el, f) => {
    el.classList.add('nomap');
    const tag = el.querySelector('.fcard-tag'); if (tag) tag.textContent = 'Sporet er ikke hentet';
    const box = el.querySelector('.fcard-map');
    if (box && !box.childElementCount) box.replaceWith(Object.assign(document.createElement('div'), { className: 'fcard-plate' }));
    const plate = el.querySelector('.fcard-plate');
    if (plate && !plate.childElementCount) { const b = document.createElement('b'), sp = document.createElement('span'); b.textContent = fmtDur(f.duration); sp.textContent = 'flytid'; plate.append(b, sp); }
  };
  const pump = () => {
    while (!stopped && busy.size < MAX_LOADS && queue.length) {
      const el = queue.shift();
      if (!near.has(el) || !el.isConnected) continue;
      const f = flightsById.get(el.dataset.fid); if (!f) continue;
      busy.add(el); el.classList.add('loading');
      loadPoints(f).then((pts) => { if (stopped || !near.has(el)) return; if (pts) draw(el, pts); else failed(el, f); })
        .catch(() => { if (!stopped) failed(el, f); })
        .finally(() => { busy.delete(el); el.classList.remove('loading'); pump(); });
    }
  };
  const drop = (el) => { const m = maps.get(el); if (m) { m.map.remove(); maps.delete(el); } };
  // Nær skjermen: en skjermhøyde før og etter. Langt unna (tre skjermhøyder) fjernes kartet, sporet huskes.
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const el = e.target;
      if (e.isIntersecting) {
        near.add(el);
        if (maps.has(el) || busy.has(el) || el.classList.contains('nomap')) continue;
        const f = flightsById.get(el.dataset.fid), pts = f && cachedPoints(f.id);
        if (pts) draw(el, pts); else if (pts === null && f) failed(el, f); else queue.push(el);
      } else near.delete(el);
    }
    pump();
  }, { rootMargin: '100% 0px 100% 0px' });
  const far = new IntersectionObserver((entries) => { for (const e of entries) if (!e.isIntersecting) drop(e.target); }, { rootMargin: '300% 0px 300% 0px' });
  const ctl = {
    grid,
    observe() {
      for (const el of grid.querySelectorAll('.fcard.trk:not([data-w])')) { el.dataset.w = '1'; io.observe(el); far.observe(el); }
    },
    stop() {
      stopped = true; io.disconnect(); far.disconnect();
      for (const { map } of maps.values()) map.remove();
      maps.clear(); queue.length = 0; near.clear();
      if (live === ctl) live = null;
    },
  };
  cleanup.push(() => ctl.stop());
  return ctl;
}
/** Stopper kortene (når lista tegnes som tabell eller gruppert). */
const stopCards = () => { if (live) live.stop(); };

export { cardGrid, flightCard, sortSelect, watchCards, stopCards };
