// Flylogg: turer i ny fane og forhåndsvisning av en tur.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
//
// 1. Rader som er lenker (tr[data-href]): vanlig klikk åpner i samme fane som før. Ctrl/⌘-klikk, Shift-klikk og
//    midtklikk åpner i ny fane, som på en vanlig lenke. Lenkene i radene er ekte <a>, så høyreklikk › «Åpne i ny fane»
//    virker på dem.
// 2. Forhåndsvisning (bare med mus, (hover: hover) and (pointer: fine)): hold over en lenke eller rad til en tur i
//    litt under et halvt sekund, så kommer et kort med kartet og sporet, høydeprofilen og nøkkeltallene, og knappene
//    «Åpne» og «Ny fane». Sporet hentes først når kortet vises, og huskes for de siste turene i side-økten.
//    På telefon og nettbrett vises ikke kortet: der gir et langt trykk på lenken nettleserens egen meny.
import './ready.js';
import { esc, fmtClock, fmtDate, fmtDur, num, view } from './base.js';
import { catBadge, flightTitle } from './common.js';
import { wingById } from './wings.js';
import { topoLayer } from './layers.js';
import { extFlight } from './flight.js';
import { extDate } from './source.js';

// ---------- Ny fane ----------
const newTab = (e) => e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1;
/** Går til adressen, i ny fane når Ctrl/⌘/Shift holdes eller det er midtklikk. e kan være en Leaflet-hendelse. */
function go(href, e) {
  const ev = e && (e.originalEvent || e);
  if (ev && newTab(ev)) window.open(href, '_blank', 'noopener');
  else location.hash = href;
}
const rowOf = (e) => {
  const tr = e.target.closest && e.target.closest('tr[data-href]');
  return tr && view.contains(tr) && !e.target.closest('a,button,input,select,label,summary') ? tr : null;
};
view.addEventListener('click', (e) => { const tr = rowOf(e); if (tr) go(tr.dataset.href, e); });
view.addEventListener('auxclick', (e) => { if (e.button !== 1) return; const tr = rowOf(e); if (tr) { e.preventDefault(); go(tr.dataset.href, e); } });
// Midtklikk utenfor en lenke starter ellers automatisk rulling i Windows
view.addEventListener('mousedown', (e) => { if (e.button === 1 && rowOf(e)) e.preventDefault(); });

// ---------- Forhåndsvisning ----------
const TRIP = /^#\/tur\/((?:x-)?[\w-]{1,80})$/;
const SHOW_MS = 450, HIDE_MS = 250, W = 300, H = 170;
const canHover = matchMedia('(hover: hover) and (pointer: fine)');
const NS = 'http://www.w3.org/2000/svg';
const pointsCache = new Map(); // id → [{ lat, lon, alt }] eller null (uten spor)

let card = null, map = null, lineLayer = null, cur = null, showT = 0, hideT = 0, seq = 0;

function tripOf(el) {
  const a = el.closest && el.closest('a[href^="#/tur/"], tr[data-href^="#/tur/"]');
  // Turkortene (js/app/tripcards.js, data-noprev) viser kartet selv
  if (!a || (card && card.contains(a)) || a.closest('[data-noprev]')) return null;
  const m = (a.getAttribute('href') || a.dataset.href || '').match(TRIP);
  if (!m) return null;
  // En lenke inne i en rad viser samme tur som raden, så kortet hører til raden (flytter seg ikke mellom cellene)
  const row = a.tagName === 'A' && a.closest('tr[data-href]');
  return { el: row && row.dataset.href === a.getAttribute('href') ? row : a, id: m[1] };
}

function build() {
  card = document.createElement('div');
  card.className = 'tprev'; card.hidden = true;
  card.setAttribute('role', 'region'); card.setAttribute('aria-label', 'Forhåndsvisning av turen');
  card.innerHTML = `<div class="tprev-map"></div><div class="tprev-body">
    <div class="tprev-title"></div><div class="tprev-sub muted small"></div>
    <div class="tprev-kpis"></div><div class="tprev-prof"></div><p class="tprev-note muted small"></p>
    <div class="tprev-act"><a class="btn sm primary tprev-open" href="#/turer">Åpne</a><a class="btn sm tprev-tab" href="#/turer" target="_blank" rel="noopener" title="Eller Ctrl-klikk / midtklikk på turen">Ny fane ↗</a></div></div>`;
  document.body.append(card);
  card.addEventListener('pointerenter', () => clearTimeout(hideT));
  card.addEventListener('pointerleave', (e) => { if (!cur || !cur.el.contains(e.relatedTarget)) hideSoon(); });
  card.querySelector('.tprev-open').addEventListener('click', () => hide());
  map = L.map(card.querySelector('.tprev-map'), { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, attributionControl: true, zoomSnap: 0.25, fadeAnimation: false, zoomAnimation: false });
  map.attributionControl.setPrefix(false);
  topoLayer().addTo(map);
  lineLayer = L.layerGroup().addTo(map);
}

function place(el) {
  const r = el.getBoundingClientRect(), cw = card.offsetWidth, ch = card.offsetHeight, gap = 8;
  const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
  // Under lenken når det er plass, ellers over. Vannrett ved musa for brede rader, ved lenken ellers.
  let top = r.bottom + gap; if (top + ch > vh - 8 && r.top - gap - ch > 8) top = r.top - gap - ch;
  top = Math.max(8, Math.min(top, vh - ch - 8));
  const x = r.width > 360 && cur?.x != null ? cur.x - 40 : r.left;
  const left = Math.max(8, Math.min(x, vw - cw - 8));
  card.style.left = left + 'px'; card.style.top = top + 'px';
}

const kpiHtml = (label, value) => `<div><b>${value}</b><span>${label}</span></div>`;

async function loadFlight(id) {
  if (id.startsWith('x-')) { const { f, tr } = await extFlight(id.slice(2)); return { f, tr }; }
  return { f: await Store.getFlight(id), tr: null };
}
async function loadPoints(f, tr) {
  if (pointsCache.has(f.id)) return pointsCache.get(f.id);
  let pts = null;
  if (f.track) {
    if (!tr) tr = await Store.getTrack(f.id);
    if (tr) {
      const all = Parsers.parse(tr.name, tr.text).points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      const step = Math.max(1, Math.ceil(all.length / 400));
      pts = all.filter((_, i) => i % step === 0 || i === all.length - 1).map((p) => ({ lat: p.lat, lon: p.lon, alt: p.gps ?? p.baro }));
      if (pts.length < 2) pts = null;
    }
  }
  pointsCache.set(f.id, pts);
  if (pointsCache.size > 40) pointsCache.delete(pointsCache.keys().next().value);
  return pts;
}

// Høydeprofilen som SVG, laget med DOM (ingen HTML fra tekst, ingen style-attributter)
function profile(pts) {
  const alts = pts.map((p) => p.alt).filter(Number.isFinite);
  const box = card.querySelector('.tprev-prof'); box.replaceChildren();
  if (alts.length < 2) return;
  const lo = Math.min(...alts), hi = Math.max(...alts), span = Math.max(50, hi - lo), w = 276, h = 44;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('class', 'tprev-svg'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Høydeprofil, fra ${num(lo)} til ${num(hi)} moh`);
  const xy = alts.map((a, i) => `${((i / (alts.length - 1)) * w).toFixed(1)},${(h - 2 - ((a - lo) / span) * (h - 6)).toFixed(1)}`);
  const area = document.createElementNS(NS, 'polygon'); area.setAttribute('points', `0,${h} ${xy.join(' ')} ${w},${h}`); area.setAttribute('class', 'a');
  const line = document.createElementNS(NS, 'polyline'); line.setAttribute('points', xy.join(' ')); line.setAttribute('class', 'l');
  svg.append(area, line);
  box.append(svg);
}

function drawMap(pts) {
  lineLayer.clearLayers();
  const ll = pts.map((p) => [p.lat, p.lon]);
  L.polyline(ll, { color: '#F28B3D', weight: 3, opacity: 0.95, interactive: false }).addTo(lineLayer);
  L.circleMarker(ll[0], { radius: 4, color: '#12354A', weight: 1.5, fillColor: '#4cc38a', fillOpacity: 1, interactive: false }).addTo(lineLayer);
  L.circleMarker(ll[ll.length - 1], { radius: 4, color: '#12354A', weight: 1.5, fillColor: '#e8364f', fillOpacity: 1, interactive: false }).addTo(lineLayer);
  map.invalidateSize(false);
  map.fitBounds(L.latLngBounds(ll), { padding: [14, 14], maxZoom: 15, animate: false });
}

async function show(t) {
  if (!card) build();
  const my = ++seq, href = '#/tur/' + t.id;
  card.querySelector('.tprev-open').setAttribute('href', href);
  card.querySelector('.tprev-tab').setAttribute('href', href);
  card.querySelector('.tprev-title').textContent = 'Henter turen …';
  for (const k of ['.tprev-sub', '.tprev-kpis', '.tprev-prof', '.tprev-note']) card.querySelector(k).replaceChildren();
  card.classList.remove('nomap'); card.classList.add('loading');
  card.hidden = false; place(t.el);
  let f, tr, pts = null;
  try { ({ f, tr } = await loadFlight(t.id)); } catch { f = null; }
  if (my !== seq || card.hidden) return;
  if (!f) { card.querySelector('.tprev-title').textContent = 'Fant ikke turen'; card.classList.remove('loading'); card.classList.add('nomap'); place(t.el); return; }
  const wing = wingById(f.wingId);
  card.querySelector('.tprev-title').innerHTML = `${catBadge(f.category)} ${flightTitle(f)}${f.landingName ? ` <span class="muted">→ ${esc(f.landingName)}</span>` : ''}`;
  card.querySelector('.tprev-sub').innerHTML = [f.ext ? esc(f.pilot.name) + ' · ' + extDate(f.date) : fmtDate(f.date), f.start ? fmtClock(f.start) : '', esc(wing ? wing.name : f.gliderInFile || ''), f.own === false && !f.ext && f.sharedBy ? 'delt av ' + esc(f.sharedBy) : ''].filter(Boolean).join(' · ');
  const s = f.stats || {}, xcKm = s.score ? s.score.km : f.distanceKm;
  card.querySelector('.tprev-kpis').innerHTML = [
    kpiHtml('Flytid', fmtDur(f.duration)),
    xcKm ? kpiHtml(s.score?.type ? esc(s.score.type) : 'Distanse', num(xcKm, 1) + ' km') : '',
    Number.isFinite(s.maxAlt) ? kpiHtml('Maks', num(s.maxAlt) + ' moh') : '',
    s.thermals ? kpiHtml('Termikker', num(s.thermals)) : (f.starts > 1 ? kpiHtml('Starter', num(f.starts)) : ''),
  ].join('');
  place(t.el);
  try { pts = await loadPoints(f, tr); } catch { pts = null; }
  if (my !== seq || card.hidden) return;
  card.classList.remove('loading');
  if (pts) { drawMap(pts); profile(pts); }
  else { card.classList.add('nomap'); card.querySelector('.tprev-note').textContent = f.track || f.hasTrack ? 'Sporet er ikke hentet.' : 'Ført uten spor.'; }
  place(t.el);
}

function hide() {
  clearTimeout(showT); clearTimeout(hideT); seq++; cur = null;
  if (card) card.hidden = true;
}
function hideSoon() { clearTimeout(hideT); hideT = setTimeout(hide, HIDE_MS); }

document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse' || !canHover.matches) return;
  if (card && card.contains(e.target)) return;
  const t = tripOf(e.target);
  if (!t) return;
  if (cur && cur.el === t.el) { clearTimeout(hideT); return; }
  clearTimeout(showT); clearTimeout(hideT);
  const visible = card && !card.hidden;
  cur = { ...t, x: e.clientX };
  // Er kortet alt oppe, byttes turen med en gang; ellers venter vi litt, så kortet ikke blinker når musa bare går forbi
  showT = setTimeout(() => { if (cur && cur.el === t.el) show(cur); }, visible ? 120 : SHOW_MS);
});
document.addEventListener('pointerout', (e) => {
  if (!cur || e.pointerType !== 'mouse') return;
  if (!cur.el.contains(e.target)) return;
  const to = e.relatedTarget;
  if (to && (cur.el.contains(to) || (card && card.contains(to)))) return;
  clearTimeout(showT);
  if (card && !card.hidden) hideSoon(); else cur = null;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && card && !card.hidden) hide(); });
document.addEventListener('pointerdown', (e) => { if (card && !card.hidden && !card.contains(e.target)) hide(); }, true);
window.addEventListener('hashchange', hide);
window.addEventListener('scroll', () => { if (card && !card.hidden) hide(); }, { passive: true, capture: true });

export { go, newTab };
