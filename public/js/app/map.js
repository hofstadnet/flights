// Flylogg: Kart: startstedene og turene i ett kart.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, $$, esc, fmtDate, fmtDur, hours, nOf, num, view } from './base.js';
import { LAUNCHES, SITE_IDS, loadSites, nearest, siteMain, siteName, startLabel } from './sites.js';
import { liveAirspace, mapFullscreen, thermalMarker, topoLayer } from './layers.js';
import { creditsHtml } from './links.js';
import { cleanup, pageToken } from './router.js';
import { isMine, pageTabs, press, siteHrefOf } from './common.js';
import { COMP_COLORS, mapPool } from './flight.js';
import { ME_COLOR } from './day.js';

// ---------- Kart: startstedene og turene i ett kart (#/kart?vis=mine|alle&ar=ÅÅÅÅ&omrade=klubb|mine|norge&spor=1) ----------
// Startstedene hentes for utsnittet (GET /flsites?bbox) og slås sammen i ruter når kartet er zoomet ut. Turene er de du
// kan se (dine og de andre har delt med klubben eller alle), samlet per startsted. Trykk på et startsted eller tallet
// viser et lite kort med «Åpne startstedet», dobbeltklikk åpner det med en gang. Sporene er av til de slås på, og
// hentes da først når få turer er i utsnittet. For eieren tar «Alle turer» også med de hentede klubbturene (antall per startsted, uten spor),
// uten turene som alt er i Flylogg. Kartet starter i området rundt klubben, ikke hele landet.
const PINNED_MAX = 60; // høyst så mange bestemte turer i adressen (#/kart?t=…), samme som MAP_MAX i src/ask.js
const KART_TRACKS = 40; // høyst så mange spor i utsnittet, ellers bare startstedene
const KART_TRACK_ZOOM = 10;
const KART_DIR_ZOOM = 9; // startretningene vises fra dette zoomnivået, så de ikke ligger oppå hverandre når kartet er zoomet ut
const DIR_PX = 26; // lengden på sektorene i skjermpunkter, lik ved alle zoomnivåer
const DIR_COLOR = { good: '#7CC242', marginal: '#F2C230' };
const DIR_DEG = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
// Startretningene for stedene i registeret (GET /sitetext/sectors), hentet én gang per besøk
let sectorsP = null;
const registerSectors = () => (sectorsP ||= Store.siteSectors().then((r) => new Map((r.sites || []).map((x) => [x.id, x.sectors]))).catch(() => { sectorsP = null; return new Map(); }));
/** Retningene fra kilden (['N', 'SW', …]) som sektorer på 45° rundt hver retning. */
const dirSectors = (dirs) => (dirs || []).filter((d) => d in DIR_DEG).map((d) => ({ from: (DIR_DEG[d] - 22.5 + 360) % 360, to: (DIR_DEG[d] + 22.5) % 360, quality: 'good' }));
/** Sektorene som vifte rundt startstedet, pekende mot der vinden kommer fra, med fast lengde på skjermen. */
function sectorPolys(lat, lon, sectors, z, renderer) {
  const m = (DIR_PX * 156543.034 * Math.cos((lat * Math.PI) / 180)) / 2 ** z, cl = Math.cos((lat * Math.PI) / 180);
  return sectors.map((x) => {
    const span = ((x.to - x.from + 360) % 360) || 360, pts = [[lat, lon]];
    for (let a = 0; a <= span + 1e-9; a += Math.min(7.5, span)) {
      const r = ((x.from + a) * Math.PI) / 180;
      pts.push([lat + (m * Math.cos(r)) / 111320, lon + (m * Math.sin(r)) / (111320 * cl)]);
    }
    const c = DIR_COLOR[x.quality] || DIR_COLOR.good;
    return L.polygon(pts, { renderer, color: c, weight: 1, opacity: 0.95, fillColor: c, fillOpacity: 0.55, interactive: false });
  });
}
const NORGE = [[57.8, 4.5], [71.3, 31.2]];
const kartTracks = new Map(); // tur-id → forenklet spor ([lat, lon] …), bare i minnet
async function kartTrack(f) {
  if (kartTracks.has(f.id)) return kartTracks.get(f.id);
  const p = Store.getTrack(f.id).then((tr) => {
    if (!tr) return null;
    const pts = Parsers.parse(tr.name, tr.text).points.filter((q) => Number.isFinite(q.lat) && Number.isFinite(q.lon));
    const step = Math.max(1, Math.ceil(pts.length / 300));
    return pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map((q) => [q.lat, q.lon]);
  }).catch(() => null);
  kartTracks.set(f.id, p);
  const r = await p; if (!r) kartTracks.delete(f.id);
  return r;
}
// Området rundt klubben: startstedet med flest turer de siste tre årene blant turene du ser (delt med klubben eller
// dine egne). Uten turer: null, og kartet viser hele landet.
function kartHome(all) {
  const from = String(new Date().getFullYear() - 3), n = new Map();
  for (const f of all) if (f.siteId && (f.date || '') >= from && siteMain(f.siteId)?.lat != null) n.set(f.siteId, (n.get(f.siteId) || 0) + 1);
  const top = [...n.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  const m = siteMain(top[0]);
  return { lat: m.lat, lon: m.lon, name: m.siteName };
}
async function pageMap() {
  const stale = pageToken();
  loadSites();
  const all = (await Store.allFlights()).filter((f) => f.date);
  if (stale()) return;
  const hp = new URLSearchParams(location.hash.split('?')[1] || '');
  const years = [...new Set(all.map((f) => f.date.slice(0, 4)))].sort().reverse();
  // Eieren og de som leser klubbturene (Konto), ser dem også og starter med alle turene samlet; de andre med sine egne
  const withExt = !!Store.me?.owner || !!Store.me?.extRead, defVis = withExt ? 'alle' : 'mine';
  // Bestemte turer (#/kart?t=<id>,<id>…, høyst PINNED_MAX), f.eks. fra «Spør om turene»: bare de, med sporene uansett zoom
  const pinned = new Set((hp.get('t') || '').split(',').filter((id) => /^[A-Za-z0-9_-]{1,64}$/.test(id)).slice(0, PINNED_MAX));
  // Sporene er av til de slås på (?spor=1), så kartet ikke henter mange spor ved hvert flytt. Bestemte turer viser dem.
  const state = { vis: ['alle', 'mine'].includes(hp.get('vis')) ? hp.get('vis') : defVis, year: years.includes(hp.get('ar')) ? hp.get('ar') : '',
    area: ['klubb', 'mine', 'norge'].includes(hp.get('omrade')) ? hp.get('omrade') : 'klubb', tracks: pinned.size > 0 || hp.get('spor') === '1' };
  const home = kartHome(all);
  const club = Store.me?.clubShort;
  view.innerHTML = `${pageTabs('steder', 'kart')}
    <header class="page-head"><div><h1>Kart</h1><div class="muted">Startsteder og turer${club ? ' · ' + esc(club) : ''}</div></div>
      <div class="kart-filters">
        <div class="seg" id="kvis" role="group" aria-label="Turer"><button data-v="mine">Mine turer</button><button data-v="alle" title="${withExt ? 'Dine, de andre har delt med deg, og klubbturene' : 'Dine og turene andre har delt med deg'}">Alle turer</button></div>
        <select id="kyear" aria-label="År"><option value="">Alle år</option>${years.map((y) => `<option value="${y}">${y}</option>`).join('')}</select>
        <select id="karea" aria-label="Område"><option value="klubb">${club ? 'Klubbens område' : 'Mitt område'}</option><option value="mine">Alle turene</option><option value="norge">Hele Norge</option></select>
        <div class="seg"><button id="ktrk" title="Sporene hentes når høyst ${KART_TRACKS} turer er i utsnittet">Spor</button></div>
      </div></header>
    <section class="card flush kart-card"><div id="kmap" class="kmap"></div></section>
    <p class="muted small kart-legend"><span class="kl kl-f" aria-hidden="true"></span> Turer, tallet er antall <span id="kwhat"></span> · <span class="kl kl-s" aria-hidden="true"></span> Startsted · <span class="kl kl-d" aria-hidden="true"></span> Startretning, når kartet er zoomet inn (gul: mulig) · <span class="kl kl-c" aria-hidden="true"></span> Flere startsteder, trykk for å zoome inn. Trykk på et startsted for å åpne det, eller dobbeltklikk. «Spor» viser sporene når høyst ${KART_TRACKS} turer er i utsnittet.</p>
    <p class="kart-pinned" id="kpinned" hidden></p>
    <p class="muted small" id="knote" role="status"></p>
    ${creditsHtml()}`;
  $('#kyear').value = state.year; $('#karea').value = state.area;
  const map = L.map('kmap', { zoomControl: true });
  topoLayer().addTo(map);
  let alive = true;
  cleanup.push(() => { alive = false; map.remove(); });
  const sitesLayer = L.layerGroup().addTo(map), flightsLayer = L.layerGroup().addTo(map), tracksLayer = L.layerGroup();
  if (state.tracks) tracksLayer.addTo(map);
  const thermalsLayer = L.layerGroup({ pane: 'markerPane' }), asLayer = L.layerGroup();
  const narrow = matchMedia('(max-width: 700px)').matches, touch = matchMedia('(pointer: coarse)').matches;
  // Større treffområde rundt de små startstedene med finger
  const canvas = L.canvas({ padding: 0.3, tolerance: touch ? 10 : 3 });
  L.control.layers(null, { Startsteder: sitesLayer, Turer: flightsLayer, Spor: tracksLayer, Termikk: thermalsLayer, Luftrom: asLayer }, { collapsed: narrow }).addTo(map);
  liveAirspace(map, asLayer);
  mapFullscreen($('#kmap'), map, $('.kart-card'));
  // Teksten under kartet: meldinger, ellers fordelingen for stedet du sist trykket på
  let picked = '';
  const note = (t) => { $('#knote').textContent = t || picked; };

  // Startstedene: kjente steder (registeret og dine egne) står fast; resten av startstedene hentes for utsnittet
  const known = SITE_IDS.map((id) => siteMain(id)).filter((m) => m && m.lat != null && !m.custom);
  const grid = new Map(), cell = (lat, lon) => `${Math.floor(lat * 100)},${Math.floor(lon * 50)}`;
  LAUNCHES.forEach((x) => { if (x.lat == null) return; const k = cell(x.lat, x.lon); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(x); });
  const nearKnown = (p) => { const a = Math.floor(p.lat * 100), b = Math.floor(p.lon * 50);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const x of grid.get(`${a + i},${b + j}`) || []) if (Analysis.dist(p, x) <= 400) return true;
    return false; };
  // Kortet ved et startsted: navnet og «Åpne startstedet». Dobbeltklikk åpner stedet med en gang.
  const sitePop = (name, sub, href) => `<div class="kpop"><b>${esc(name)}</b>${sub ? `<div class="muted small">${esc(sub)}</div>` : ''}${href ? `<a class="btn small primary" href="${esc(href)}">Åpne startstedet</a>` : '<div class="muted small">Ingen side for stedet ennå</div>'}</div>`;
  const openOnDbl = (m, href) => m.on('dblclick', (e) => { L.DomEvent.stop(e); if (href) location.hash = href; });
  const siteMarker = (lat, lon, name, sub, href) => openOnDbl(L.circleMarker([lat, lon], { renderer: canvas, radius: 6, color: '#12354A', weight: 1.5, fillColor: '#fff', fillOpacity: 0.95 })
    .bindTooltip(`${esc(name)}${sub ? ` <span class="muted">· ${esc(sub)}</span>` : ''}`).bindPopup(sitePop(name, sub, href), { className: 'kpopw', autoPanPadding: [20, 20] }), href);
  let siteGen = 0;
  async function drawSites() {
    if (!map.hasLayer(sitesLayer)) return;
    const g = ++siteGen, b = map.getBounds().pad(0.15), z = map.getZoom();
    const box = [Math.max(-90, b.getSouth()), Math.max(-180, b.getWest()), Math.min(90, b.getNorth()), Math.min(180, b.getEast())];
    let r, sec = new Map();
    try { [r, sec] = await Promise.all([Store.flSites.box(box, z), z >= KART_DIR_ZOOM ? registerSectors() : sec]); } catch (e) { if (g === siteGen && alive) note('Startstedene kunne ikke hentes: ' + e.message); return; }
    if (g !== siteGen || !alive) return;
    sitesLayer.clearLayers();
    // Startretningene først, så merkene ligger over. Bare kjente retninger: steder uten får ingen vifte.
    let fans = 0;
    const fan = (lat, lon, list) => { fans++; sectorPolys(lat, lon, list, z, canvas).forEach((p) => p.addTo(sitesLayer)); };
    if (z >= KART_DIR_ZOOM) {
      for (const m of known) if (b.contains([m.lat, m.lon]) && sec.get(m.site)?.length) fan(m.lat, m.lon, sec.get(m.site));
      for (const s of r.sites) if (s.dirs?.length && !nearKnown(s)) fan(s.lat, s.lon, dirSectors(s.dirs));
    }
    $('#kmap').dataset.retninger = String(fans); // antall steder med startretning i utsnittet (testene leser det)
    for (const m of known) if (b.contains([m.lat, m.lon])) siteMarker(m.lat, m.lon, m.siteName, '', siteHrefOf(m.site) + '?fane=info').addTo(sitesLayer);
    for (const s of r.sites) {
      if (nearKnown(s)) continue;
      siteMarker(s.lat, s.lon, s.name, s.muni, s.startId ? '#/flysted/fl-' + s.startId + '?fane=info' : '').addTo(sitesLayer);
    }
    for (const c of r.clusters) {
      const d = c.n < 10 ? 26 : c.n < 100 ? 32 : 40;
      L.marker([c.lat, c.lon], { icon: L.divIcon({ className: 'kcl', html: `<span>${num(c.n)}</span>`, iconSize: [d, d] }), keyboard: false, title: `${num(c.n)} startsteder` })
        .on('click', () => map.fitBounds(L.latLngBounds([c.box[0], c.box[1]], [c.box[2], c.box[3]]), { padding: [30, 30], maxZoom: Math.min(16, z + 3) })).addTo(sitesLayer);
    }
    note('');
  }

  // Turene i utvalget: posisjonen er startpunktet i sporet, ellers startstedet
  const posOf = (f) => (f.stats?.to ? { lat: f.stats.to[0], lon: f.stats.to[1] } : siteMain(f.siteId)?.lat != null ? { lat: siteMain(f.siteId).lat, lon: siteMain(f.siteId).lon } : null);
  let shown = [];
  function pick() {
    shown = all.filter((f) => (pinned.size ? pinned.has(f.id) : (state.vis === 'alle' || isMine(f)) && (!state.year || f.date.startsWith(state.year)))).map((f) => ({ f, p: posOf(f) })).filter((x) => x.p);
    const u = '#/kart' + (() => { const q = new URLSearchParams(); if (pinned.size) q.set('t', [...pinned].join(',')); if (state.vis !== defVis) q.set('vis', state.vis); if (state.year) q.set('ar', state.year); if (state.area !== 'klubb') q.set('omrade', state.area); if (state.tracks && !pinned.size) q.set('spor', '1'); const s = q.toString(); return s ? '?' + s : ''; })();
    if (location.hash !== u) history.replaceState(null, '', u);
    press($$('#kvis button'), (x) => x.dataset.v === state.vis);
    $('#kwhat').textContent = `(${state.vis === 'mine' ? 'dine turer' : withExt ? 'dine, delte og klubbturene' : 'dine og delte turer'}, ${state.year || 'alle år'})`;
    // Termikken fra turene i utvalget
    thermalsLayer.clearLayers();
    shown.flatMap(({ f }) => (f.stats?.th || []).map(([lat, lon, avg, gain, top]) => ({ lat, lon, avg, gain, top, f }))).sort((a, b) => a.avg - b.avg).forEach((t) => {
      const m = thermalMarker(t, ` · ${fmtDate(t.f.date)}`); m.options.renderer = canvas; m.on('click', () => { location.hash = '#/tur/' + t.f.id; }); m.addTo(thermalsLayer);
    });
  }
  // Klubbturene per startsted hos kilden for året (bare eieren), uten turene som alt er i Flylogg. Hentes én gang per år.
  const extTrips = [...new Set(all.map((f) => f.extRef?.tripId).filter((x) => x != null).map(String))];
  const extCache = new Map();
  let ext = [];
  async function loadExt() {
    if (!withExt || state.vis !== 'alle' || pinned.size) { ext = []; return; }
    const y = state.year;
    if (!extCache.has(y)) extCache.set(y, Store.ext.siteStatsSkip(y, extTrips).catch((e) => { extCache.delete(y); note('Klubbturene kunne ikke hentes: ' + e.message); return []; }));
    const list = await extCache.get(y);
    if (y === state.year && state.vis === 'alle') ext = (list || []).filter((x) => x.lat != null && x.n > 0);
  }
  // Samlet per startsted (eller per punkt på ca. 1 km uten startsted), med antall turer. Klubbturene legges på det
  // kjente flystedet innen 400 m, ellers på startstedet hos kilden.
  function drawFlights() {
    flightsLayer.clearLayers();
    const groups = new Map();
    const add = (k, p, name, href) => { if (!groups.has(k)) groups.set(k, { l: [], ext: 0, pts: [], p, name, href }); return groups.get(k); };
    for (const x of shown) {
      const k = x.f.siteId && siteMain(x.f.siteId) ? 's:' + x.f.siteId : `p:${Math.round(x.p.lat * 100)},${Math.round(x.p.lon * 50)}`;
      add(k, x.f.siteId && siteMain(x.f.siteId)?.lat != null ? { lat: siteMain(x.f.siteId).lat, lon: siteMain(x.f.siteId).lon } : x.p, x.f.siteId ? siteName(x.f.siteId) : startLabel(x.f.launchName) || 'Ukjent startsted', x.f.siteId && siteMain(x.f.siteId) ? siteHrefOf(x.f.siteId) + '?fane=info' : '').l.push(x);
    }
    const launches = ext.length ? LAUNCHES.filter((x) => x.lat != null) : [];
    for (const e of ext) {
      const s = nearest(launches, e, 400);
      const g = s && siteMain(s.site)?.lat != null ? add('s:' + s.site, { lat: siteMain(s.site).lat, lon: siteMain(s.site).lon }, siteName(s.site), siteHrefOf(s.site) + '?fane=info') : add('x:' + e.startId, { lat: e.lat, lon: e.lon }, startLabel(e.name) || e.name || 'Ukjent startsted', e.startId ? '#/flysted/fl-' + e.startId + '?fane=info' : '');
      g.ext += e.n; g.pts.push({ lat: e.lat, lon: e.lon });
    }
    // Grupper som ville ligget oppå hverandre ved denne zoomen (under 40 skjermpunkter), slås sammen med den største
    const z = map.getZoom(), merged = [];
    for (const g of [...groups.values()].sort((a, b) => b.l.length - a.l.length)) {
      const pt = map.project([g.p.lat, g.p.lon], z);
      const m = merged.find((x) => x.pt.distanceTo(pt) < 40);
      if (m) { m.l.push(...g.l); m.ext += g.ext; m.pts.push(...g.pts); m.names.push(g.name); m.links.push([g.name, g.href]); } else merged.push({ ...g, pt, l: [...g.l], pts: [...g.pts], names: [g.name], links: [[g.name, g.href]] });
    }
    for (const g of merged) {
      if (g.names.length > 1) g.name = `${g.names[0]} og ${nOf(g.names.length - 1, 'sted', 'steder')} til`;
      const n = g.l.length + g.ext, d = Math.round(Math.min(44, 20 + Math.sqrt(n) * 3)), mine = g.l.filter((x) => isMine(x.f)).length;
      // Fordelingen: dine, delte (fra andre i Flylogg) og klubbturene
      const parts = state.vis === 'alle' ? [[mine, 'dine'], [g.l.length - mine, 'delte'], [g.ext, 'klubbturer']].filter(([v]) => v > 0).map(([v, t]) => `${num(v)} ${t}`) : [];
      const split = parts.length > 1 || g.ext ? ` (${parts.join(', ')})` : '';
      const hrs = g.l.length ? ` · ${hours(g.l.reduce((s, x) => s + (x.f.duration || 0), 0))} t${g.ext ? ' i Flylogg' : ''}` : '';
      // Kortet: tallene, «Åpne startstedet» (ett per sted når flere er slått sammen) og «Zoom inn»
      const links = g.links.filter(([, h]) => h).slice(0, 6);
      const pop = `<div class="kpop"><b>${esc(g.name)}</b><div class="muted small">${nOf(n, 'tur', 'turer')}${esc(split)}${hrs}</div>`
        + (links.length === 1 ? `<a class="btn small primary" href="${esc(links[0][1])}">Åpne startstedet</a>`
          : links.length ? `<div class="kpop-list">${links.map(([nm, h]) => `<a href="${esc(h)}">${esc(nm)}</a>`).join('')}</div>` : '')
        + '<button type="button" class="btn small ghost kzoom">Zoom inn</button></div>';
      const zoomIn = () => {
        map.closePopup();
        const b = L.latLngBounds([...g.l.map((x) => [x.p.lat, x.p.lon]), ...g.pts.map((x) => [x.lat, x.lon])]); b.extend([g.p.lat, g.p.lon]);
        map.fitBounds(b.pad(0.5), { maxZoom: 13, padding: [40, 40] });
        if (map.getZoom() >= 13 && g.l.length > KART_TRACKS && g.p) note(`${nOf(g.l.length, 'tur', 'turer')} herfra. Velg et år for å se sporene.`);
      };
      const mk = L.marker([g.p.lat, g.p.lon], { icon: L.divIcon({ className: 'kfl', html: `<span>${num(n)}</span>`, iconSize: [d, d] }), keyboard: false, zIndexOffset: 500, title: `${g.name}: ${nOf(n, 'tur', 'turer')}${split}` })
        .bindTooltip(`<b>${esc(g.name)}</b><br>${nOf(n, 'tur', 'turer')}${esc(split)}${hrs}`)
        .bindPopup(pop, { className: 'kpopw', autoPanPadding: [20, 20] })
        .on('click', () => { picked = `${g.name}: ${nOf(n, 'tur', 'turer')}${split}.`; note(''); })
        .on('popupopen', (e) => { const z = e.popup.getElement()?.querySelector('.kzoom'); if (z) z.onclick = zoomIn; });
      openOnDbl(mk, links.length === 1 ? links[0][1] : '').addTo(flightsLayer);
    }
  }
  // Sporene for turene i utsnittet, når de er få nok
  let trackGen = 0;
  async function drawTracks() {
    const g = ++trackGen;
    if (!map.hasLayer(tracksLayer)) return;
    const b = map.getBounds().pad(0.3);
    const inView = pinned.size ? shown.filter((x) => x.f.track) : shown.filter((x) => x.f.track && b.contains([x.p.lat, x.p.lon]));
    if (!pinned.size && (map.getZoom() < KART_TRACK_ZOOM || inView.length > KART_TRACKS)) {
      tracksLayer.clearLayers();
      if (inView.length > KART_TRACKS && map.getZoom() >= KART_TRACK_ZOOM) note(`${nOf(inView.length, 'tur', 'turer')} i utsnittet. Zoom inn eller velg et år for å se sporene.`);
      return;
    }
    const lines = await mapPool(inView, 6, (x) => kartTrack(x.f));
    if (g !== trackGen || !alive) return;
    tracksLayer.clearLayers();
    let k = 0;
    inView.forEach((x, i) => {
      const pts = lines[i]; if (!pts || pts.length < 2) return;
      const me = isMine(x.f), color = me ? ME_COLOR : COMP_COLORS[k++ % COMP_COLORS.length];
      L.polyline(pts, { color, weight: 2.5, opacity: 0.85 })
        .bindTooltip(`<b>${fmtDate(x.f.date)}</b> · ${esc(me ? 'Meg' : x.f.pilot?.name || 'Ukjent pilot')} · ${esc(x.f.siteId ? siteName(x.f.siteId) : startLabel(x.f.launchName) || '')} · ${fmtDur(x.f.duration)}`, { sticky: true })
        .on('mouseover', (e) => e.target.setStyle({ weight: 5, opacity: 1 })).on('mouseout', (e) => e.target.setStyle({ weight: 2.5, opacity: 0.85 }))
        .on('click', () => { location.hash = '#/tur/' + x.f.id; }).addTo(tracksLayer);
    });
    note('');
  }
  function place() {
    if (pinned.size && shown.length) map.fitBounds(L.latLngBounds(shown.map((x) => [x.p.lat, x.p.lon])).pad(0.6), { padding: [30, 30], maxZoom: 12 });
    else if (state.area === 'mine' && shown.length) map.fitBounds(L.latLngBounds(shown.map((x) => [x.p.lat, x.p.lon])), { padding: [30, 30], maxZoom: 11 });
    else if (state.area === 'klubb' && home) map.setView([home.lat, home.lon], 10);
    else map.fitBounds(NORGE);
  }
  let t = 0;
  map.on('zoomend', () => drawFlights());
  map.on('moveend', () => { clearTimeout(t); t = setTimeout(() => { if (alive) { drawSites(); drawTracks(); } }, 250); });
  // «Spor» over kartet og laget i kartvalgene er samme bryter; adressen husker valget
  const syncTracks = () => { state.tracks = map.hasLayer(tracksLayer); press([$('#ktrk')], () => state.tracks); pick(); };
  map.on('overlayadd', (e) => { if (e.layer === sitesLayer) drawSites(); if (e.layer === tracksLayer) { syncTracks(); drawTracks(); } });
  map.on('overlayremove', (e) => { if (e.layer === tracksLayer) { trackGen++; syncTracks(); note(''); } });
  $('#ktrk').onclick = () => { if (map.hasLayer(tracksLayer)) map.removeLayer(tracksLayer); else map.addLayer(tracksLayer); };
  const redo = () => { picked = ''; pick(); drawFlights(); drawTracks(); loadExt().then(() => { if (alive) drawFlights(); }); };
  $$('#kvis button').forEach((b) => b.onclick = () => { state.vis = b.dataset.v; redo(); if (state.area === 'mine') place(); });
  $('#kyear').onchange = (e) => { state.year = e.target.value; redo(); if (state.area === 'mine') place(); };
  $('#karea').onchange = (e) => { state.area = e.target.value; pick(); place(); };
  pick();
  press([$('#ktrk')], () => state.tracks);
  place();
  drawFlights();
  loadExt().then(() => { if (alive) drawFlights(); });
  if (!home && state.area === 'klubb' && !pinned.size) note('Ingen turer ennå. Kartet viser hele landet.');
  if (pinned.size) {
    $('#kpinned').hidden = false;
    $('#kpinned').innerHTML = `Viser ${nOf(shown.length, 'tur', 'turer')} fra svaret${shown.length < pinned.size ? ` (${num(pinned.size - shown.length)} uten posisjon)` : ''}. <a href="#/kart">Vis alle turer</a>`;
    $$('#kvis button, #kyear, #karea').forEach((x) => { x.disabled = true; });
  }
}

export { pageMap };
