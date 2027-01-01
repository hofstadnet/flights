// Flylogg: termikkfarger, fullskjerm, luftrom og kartlag.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { esc, fmtDate, num } from './base.js';
import { cleanup } from './router.js';

// ---------- Termikk, fullskjerm og følg ----------
// Fargeskala for snittstig i en termikk (m/s). Samme skala på alle kart.
const CLIMB = [[0.5, '#7aa6c2', 'under 0,5'], [1, '#4cc38a', '0,5–1'], [1.5, '#c8e03a', '1–1,5'], [2, '#ffd23f', '1,5–2'], [3, '#ff8a3d', '2–3'], [99, '#e8364f', 'over 3']];
const climbColor = (v) => (CLIMB.find(([max]) => v < max) || CLIMB[CLIMB.length - 1])[1];
function climbLegend(title = 'Snittstig i termikken') {
  const c = L.control({ position: 'bottomright' });
  c.onAdd = () => { const d = L.DomUtil.create('div', 'climb-legend'); d.innerHTML = `<b>${title}</b>${CLIMB.map(([, col, t]) => `<span><i style="background:${col}"></i>${t} m/s</span>`).join('')}`; return d; };
  return c;
}
function thermalMarker(t, extra = '') {
  return L.circleMarker([t.lat, t.lon], { radius: 4 + Math.min(10, Math.sqrt(Math.max(0, t.gain)) / 3), color: '#0b1d2a', weight: 1, fillColor: climbColor(t.avg), fillOpacity: 0.85 })
    .bindTooltip(`<b>${num(t.avg, 1)} m/s</b> i snitt · +${num(t.gain)} m${t.top != null ? ` · topp ${num(t.top)} moh` : ''}${t.best30 ? ` · beste 30 s ${num(t.best30, 1)} m/s` : ''}${extra}`);
}
// Valgene for 3D og kartet (kamera, gardin, termikk, farge, luftrom, kartlag …) står i linja på PC. På smal skjerm
// ligger de bak «Visning», så 3D, Kart og Fullskjerm får plass på én linje over kartet (styles.css, .viz-opts).
const VIZ_OPTS_BTN = '<button type="button" class="btn sm vizoptbtn" aria-expanded="false" aria-controls="vizopts">⚙ Visning</button>';
document.addEventListener('click', (e) => {
  const b = e.target.closest('.vizoptbtn'); if (!b) return;
  const box = document.getElementById(b.getAttribute('aria-controls')); if (!box) return;
  const on = !box.classList.contains('open');
  box.classList.toggle('open', on); b.setAttribute('aria-expanded', String(on));
});
// I fullskjerm går menylinja i én rad. Valgene står der bare når hele linja får plass, ellers legges de bak
// «Visning», så linja aldri må dras sidelengs (iPad, smal PC, med knappene for menyene og fullskjerm i tillegg).
function fitVizOpts(tabs) {
  if (!tabs || typeof ResizeObserver === 'undefined') return;
  let raf = 0, w = -1;
  const fit = () => {
    raf = 0;
    tabs.classList.add('measure');
    // Utenfor fullskjerm brytes linja i stedet (PC), så der trengs bare målingen i fullskjerm
    const over = !!tabs.closest('.viz:fullscreen, .viz.pseudo-fs') && tabs.scrollWidth > tabs.clientWidth + 1;
    tabs.classList.remove('measure');
    tabs.classList.toggle('compact', over);
    if (!over) { const box = tabs.querySelector('.viz-opts.open'); if (box) { box.classList.remove('open'); tabs.querySelector('.vizoptbtn')?.setAttribute('aria-expanded', 'false'); } }
  };
  const ro = new ResizeObserver(() => { if (tabs.clientWidth === w) return; w = tabs.clientWidth; if (!raf) raf = requestAnimationFrame(fit); });
  ro.observe(tabs);
  cleanup.push(() => { ro.disconnect(); cancelAnimationFrame(raf); });
  return () => { if (!raf) raf = requestAnimationFrame(fit); };
}
// Fullskjerm for et kort med kart eller 3D. Leaflet og three.js tilpasser seg størrelsen selv (ResizeObserver / invalidateSize).
// Ekte fullskjerm der nettleseren tillater det, ellers fyller kortet hele vinduet. Esc lukker begge.
// hud: { seek(brøk), pos() → brøk, label() → tekst }. Med hud får fullskjermen et valg for å skjule menyene, og da
// en liten avspiller nederst med spoling. Mellomrom spiller av og pauser, piltastene spoler (Shift for lengre).
// icon: en rund ikonknapp under zoomknappene i stedet for tekst, lik den i Været (fire hjørner ut, og inn når den er på).
const FS_OPEN = 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', FS_CLOSE = 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5';
function fullscreenButton(section, onChange, hud, icon) {
  const b = document.createElement('button'); b.className = icon ? 'fsicon' : 'btn sm fsbtn'; b.type = 'button'; b.title = 'Fullskjerm (Esc for å gå ut)';
  let iconPath = null;
  if (icon) {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    iconPath = document.createElementNS(NS, 'path'); svg.append(iconPath); b.append(svg);
  }
  const isOn = () => document.fullscreenElement === section || section.classList.contains('pseudo-fs');
  let wasOn = false, bare = null, hudEl = null, sync = 0, idleT = 0, refit = null;
  const setBare = (v, keep) => {
    section.classList.toggle('bare', v); if (keep) Store.LS.set('fsBare', v);
    if (bare) bare.textContent = v ? 'Vis menyene' : 'Skjul menyene';
    refit?.();
    onChange && onChange(isOn());
  };
  if (hud) {
    bare = document.createElement('button'); bare.className = 'btn sm barebtn'; bare.type = 'button'; bare.title = 'Bare kartet, med en liten avspiller nederst';
    bare.onclick = () => setBare(!section.classList.contains('bare'), true);
    hudEl = document.createElement('div'); hudEl.className = 'fs-hud';
    const mk = (tag, cls, txt, title) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; if (title) { e.title = title; e.setAttribute('aria-label', title); } if (tag === 'button') e.type = 'button'; return e; };
    const menu = mk('button', 'btn sm', '☰', 'Vis menyene'), play = mk('button', 'btn sm hud-play', '▶', 'Spill av / pause (mellomrom)');
    const range = mk('input', 'hud-seek'); range.type = 'range'; range.min = 0; range.max = 1000; range.step = 1; range.title = 'Spol (piltastene)';
    const lab = mk('span', 'hud-time'), spd = mk('button', 'btn sm hud-spd', '', 'Fart'), close = mk('button', 'btn sm', '✕', 'Lukk fullskjerm (Esc)');
    hudEl.append(menu, play, range, lab, spd, close);
    menu.onclick = () => setBare(false, true);
    play.onclick = () => section.querySelector('#play')?.click();
    close.onclick = () => b.click();
    range.oninput = () => hud.seek(+range.value / 1000);
    spd.onclick = () => { const s = section.querySelector('#spd'); if (!s) return; s.selectedIndex = (s.selectedIndex + 1) % s.options.length; s.dispatchEvent(new Event('change')); };
    const playing = () => (section.querySelector('#play')?.textContent || '').includes('❚');
    sync = () => {
      if (document.activeElement !== range) range.value = Math.round(Math.max(0, Math.min(1, hud.pos())) * 1000);
      lab.textContent = hud.label(); play.textContent = playing() ? '❚❚' : '▶';
      const s = section.querySelector('#spd'); spd.textContent = s ? s.options[s.selectedIndex].text.replace(/^Fart:?\s*/, '') : '';
    };
    (section.querySelector('.viz-body') || section).append(hudEl);
    // Menyen og avspilleren tones ut etter 3 sekunder uten bevegelse mens turen spilles av
    const wake = () => { section.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => { if (isOn() && playing()) section.classList.add('idle'); }, 3000); };
    section.addEventListener('pointermove', wake); section.addEventListener('pointerdown', wake);
    let tick = 0;
    const loopSync = () => { if (isOn()) sync(); };
    tick = setInterval(loopSync, 250);
    cleanup.push(() => clearInterval(tick));
    const keys = (e) => {
      if (!isOn() || e.target.closest?.('input:not(.hud-seek), select, textarea')) return;
      if (e.key === ' ') { e.preventDefault(); section.querySelector('#play')?.click(); wake(); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); hud.seek(Math.max(0, Math.min(1, hud.pos() + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 0.05 : 0.01)))); sync(); range.value = Math.round(Math.max(0, Math.min(1, hud.pos())) * 1000); wake(); }
    };
    document.addEventListener('keydown', keys); cleanup.push(() => document.removeEventListener('keydown', keys));
    refit = fitVizOpts(section.querySelector('.viz-tabs'));
  }
  const update = () => {
    if (iconPath) {
      iconPath.setAttribute('d', isOn() ? FS_CLOSE : FS_OPEN);
      b.title = isOn() ? 'Avslutt fullskjerm (Esc)' : 'Fullskjerm'; b.setAttribute('aria-label', isOn() ? 'Avslutt fullskjerm' : 'Fullskjerm');
      b.setAttribute('aria-pressed', String(isOn()));
    } else b.textContent = isOn() ? '✕ Lukk' : '⛶ Fullskjerm';
    document.body.classList.toggle('has-pseudo-fs', section.classList.contains('pseudo-fs'));
    // Bare kartet er standard på smale skjermer. Valget huskes til neste gang.
    if (hud && isOn() !== wasOn) { if (isOn()) setBare(Store.LS.get('fsBare', window.innerWidth < 700)); else { section.classList.remove('bare', 'idle'); } }
    wasOn = isOn(); refit?.();
    onChange && onChange(isOn());
  };
  const pseudo = (on) => { section.classList.toggle('pseudo-fs', on); update(); };
  b.onclick = async () => {
    if (section.classList.contains('pseudo-fs')) return pseudo(false);
    if (document.fullscreenElement) return document.exitFullscreen();
    // Safari på iPad og iPhone går ut av ekte fullskjerm ved et lite drag nedover, for eksempel i pilotlista.
    // Der fyller kortet hele vinduet i stedet, og bare knappen eller Esc lukker det.
    const ios = /iP(ad|hone|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    try { if (ios || !document.fullscreenEnabled) throw new Error(); await section.requestFullscreen(); } catch { pseudo(true); }
  };
  const key = (e) => { if (e.key === 'Escape' && section.classList.contains('pseudo-fs')) pseudo(false); };
  document.addEventListener('fullscreenchange', update); document.addEventListener('keydown', key);
  cleanup.push(() => { document.removeEventListener('fullscreenchange', update); document.removeEventListener('keydown', key); document.body.classList.remove('has-pseudo-fs'); });
  update();
  if (bare) { const f = document.createDocumentFragment(); f.append(bare, b); return f; }
  return b;
}
// Fullskjerm for et enkelt kart. Knappen står under zoomknappene, lik den i Været. section er det som fyller skjermen
// (et kort med overskrift, eller kartet alene); uten section legges kartet i en egen boks (.fsmap).
function mapFullscreen(el, map, section, onChange) {
  if (!el || !map) return;
  let box = section;
  if (!box) {
    box = el.parentElement;
    if (!box?.classList.contains('fsmap') || box.children.length !== 1) {
      box = document.createElement('div'); box.className = 'fsmap fsmap-auto';
      el.before(box); box.append(el);
    }
  } else box.classList.add('fsmap');
  const btn = fullscreenButton(box, onChange || (() => setTimeout(() => map.invalidateSize())), null, true);
  const Ctl = L.Control.extend({ onAdd() { const w = L.DomUtil.create('div', 'leaflet-bar fsctl'); w.append(btn); L.DomEvent.disableClickPropagation(w); return w; } });
  new Ctl({ position: map.zoomControl?.getPosition?.() || 'topleft' }).addTo(map);
  map.invalidateSize();
}
// Musehjulet over et kart eller 3D ruller siden videre. Med Ctrl (⌘ på Mac) zoomer det, og i fullskjerm zoomer det alltid.
// Knipe på styreflaten sender hjulet med Ctrl, så det zoomer som før. Om Ctrl er holdt inne, følges også fra tastene:
// noen mus og musprogrammer sender hjulet uten Ctrl selv om tasten holdes, eller gjør Ctrl+hjul om til Ctrl+pluss/minus.
// Over kartet zoomer da kartet, og nettleseren zoomer ikke hele siden.
{
  const mac = /Mac/.test(navigator.platform || navigator.userAgent);
  const MAPS = '.leaflet-container, .v3d';
  let hintTimer, held = false, over = null;
  const keys = (e) => { held = mac ? e.metaKey : e.ctrlKey; };
  document.addEventListener('keydown', keys, true);
  document.addEventListener('keyup', keys, true);
  window.addEventListener('blur', () => { held = false; });
  document.addEventListener('pointerover', (e) => { over = e.target instanceof Element ? e.target.closest(MAPS) : null; }, true);
  document.addEventListener('wheel', (e) => {
    const box = e.target instanceof Element && e.target.closest(MAPS);
    if (!box) return;
    if (e.ctrlKey || e.metaKey || held) { if (e.cancelable) e.preventDefault(); return; }
    if (box.closest('.pseudo-fs') || (document.fullscreenElement && document.fullscreenElement.contains(box))) return;
    e.stopPropagation();
    const host = box.closest('.viz-body') || box;
    let h = host.querySelector(':scope > .wheel-hint');
    if (!h) { h = document.createElement('div'); h.className = 'wheel-hint'; h.textContent = `Hold ${mac ? '⌘' : 'Ctrl'} og rull for å zoome`; host.append(h); }
    h.classList.add('on'); clearTimeout(hintTimer); hintTimer = setTimeout(() => h.classList.remove('on'), 1200);
  }, { capture: true, passive: false });
  // Ctrl+pluss/minus med pekeren over kartet zoomer ikke siden
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', 'Add', 'Subtract'].includes(e.key) && over && over.isConnected) e.preventDefault();
  }, true);
}
// Luftrommet fra den felles luftromstjenesten, hentet via Workeren (src/airspace.js) for området som vises. Bare
// veiledende: dataene kan være ufullstendige, og AIP og NOTAM gjelder alltid. Grensene gjøres om til { m, gnd }:
// meter, over bakken (GND) eller over havet (MSL og flygenivå).
const FT = 0.3048;
const asM = (l) => ({ m: l.unit === 'FL' ? l.value * 100 * FT : l.unit === 'M' ? l.value : l.value * FT, gnd: l.ref === 'GND' });
// Grensen som tekst, med meter i tillegg (rundet til 10). FL regnes fra standardtrykk, så meteren er omtrentlig.
const m10 = (v) => Math.round(v / 10) * 10;
const asText = (l) => (l.ref === 'GND' && !l.value ? 'bakken' : l.unit === 'FL' ? `FL${l.value} (ca. ${num(m10(asM(l).m))} m)`
  : l.unit === 'M' ? `${num(l.value)} m ${l.ref === 'GND' ? 'over bakken' : 'MSL'} (${num(m10(l.value / FT))} ft)`
    : `${num(l.value)} ft ${l.ref === 'GND' ? 'over bakken' : 'MSL'} (${num(m10(asM(l).m))} m)`);
const AS_COLOR = (q) => (['R', 'P'].includes(q.type) ? '#e8364f' : q.type === 'D' || q.type === 'MTA' || q.type === 'TSA' || q.type === 'TRA' ? '#ff8a3d' : ['CTR', 'TMA', 'CTA', 'ATZ', 'MCTR'].includes(q.type) ? '#3b82f6' : q.type === 'TIZ' || q.type === 'TIA' || q.type === 'RMZ' || q.type === 'TMZ' ? '#a855f7' : q.type === 'ASRA' || q.type === 'GLIDING' ? '#4cc38a' : '#8a94a6');
const AS_CHECK = { cls: 'klassen', lo: 'nedre grense' };
// Siste svar: kreditering, merknad og tidspunkt til teksten ved kartene
const asMeta = { credit: null, controlCredit: null, notice: null, at: null, stale: false, missing: false };
const asCache = new Map();
// b: [minLat, minLon, maxLat, maxLon]. Området utvides litt og holdes under grensen hos tjenesten (8° hver vei).
function loadAirspace(b) {
  const w = Math.max(-180, b[1] - 0.3), s0 = Math.max(-90, b[0] - 0.15);
  const box = [w, s0, Math.min(180, w + 8, b[3] + 0.3), Math.min(90, s0 + 8, b[2] + 0.15)].map((v) => +v.toFixed(2));
  const key = box.join(',');
  if (!asCache.has(key)) asCache.set(key, fetch('api/airspace?bbox=' + key, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { features: [], missing: true }))
    .then((j) => {
      Object.assign(asMeta, { credit: j.credit || asMeta.credit, controlCredit: j.controlCredit || asMeta.controlCredit, notice: j.notice || asMeta.notice, at: j.at ?? null, stale: !!j.stale, missing: !!j.missing });
      return (j.features || []).map((ft) => {
        const q = ft.properties;
        const lo = asM(q.lower), hi = asM(q.upper);
        const chk = q.unconfirmed ? ' · ubekreftet: finnes bare i den andre kilden, sjekk AIP'
          : q.check?.about === 'lo' ? ' · kildene er uenige om nedre grense, den laveste vises, sjekk AIP'
            : q.check?.about === 'aip' ? (q.check.other === 'mangler' ? ' · står ikke i AIP (kan være et tillegg), sjekk AIP' : ` · avviker fra AIP${Number.isFinite(q.check.was) ? ` (opptil ${q.check.was} km)` : ''}, sjekk AIP`)
              : q.check ? ` · kildene er uenige om ${AS_CHECK[q.check.about] || 'sonen'}, sjekk AIP`
                : q.aip?.changed?.length ? (q.aip.changed.includes('lagt til') ? ' · fra AIP' : ` · rettet etter AIP: ${q.aip.changed.join(', ')}`) : '';
        return { ...ft, properties: { ...q, lo, hi, color: AS_COLOR(q), source: j.credit?.label || '', label: `${q.typeLabel || q.type}${q.class ? ', klasse ' + q.class : ''} · ${asText(q.lower)} – ${asText(q.upper)}${q.byNotam ? ' · aktiveres ved NOTAM' : ''}${chk}` } };
      });
    }).catch(() => { asCache.delete(key); asMeta.missing = true; return []; }));
  return asCache.get(key);
}
const airspaceFor = async (b) => airspaceIn(await loadAirspace(b), b);
const bboxOf = (pts) => pts.reduce((b, p) => [Math.min(b[0], p.lat), Math.min(b[1], p.lon), Math.max(b[2], p.lat), Math.max(b[3], p.lon)], [90, 180, -90, -180]);
const AS_MAX = 6000; // luftrom som starter over dette (m), er ikke aktuelle for oss
function airspaceIn(features, b) { // b: [minLat, minLon, maxLat, maxLon]
  return features.filter((ft) => {
    if (ft.properties.lo.m > AS_MAX) return false;
    let a = 90, c = 180, d = -90, e = -180;
    for (const [lon, lat] of ft.geometry.coordinates[0]) { a = Math.min(a, lat); c = Math.min(c, lon); d = Math.max(d, lat); e = Math.max(e, lon); }
    return a <= b[2] && d >= b[0] && c <= b[3] && e >= b[1];
  });
}
// Krediteringen kilden krever, i kartets hjørne når luftrommet vises. Bare https-lenker.
const asAttr = () => {
  const c = asMeta.credit;
  if (!c?.label) return '';
  const link = (t, h) => (h && /^https:\/\//.test(h) ? `<a href="${esc(h)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t));
  const u = asMeta.controlCredit;
  return 'Luftrom: ' + link(c.label, c.href) + (c.license ? ' (' + link(c.license, c.licenseHref) + ')' : '') + (u?.label ? ', ubekreftede soner: ' + link(u.label, u.href) : '');
};
function airspaceLayer(features) {
  return L.geoJSON({ type: 'FeatureCollection', features: features.filter((ft) => ft.properties.lo.m <= AS_MAX) }, {
    attribution: asAttr(),
    style: (ft) => ({ color: ft.properties.color, weight: 1.5, fillColor: ft.properties.color, dashArray: ft.properties.unconfirmed ? '2 4' : ft.properties.byNotam ? '5 5' : null, fillOpacity: ft.properties.unconfirmed ? 0.04 : 0.1 }),
    onEachFeature: (ft, l) => {
      l.bindTooltip(`<b>${esc(ft.properties.name)}</b><br>${esc(ft.properties.label)}${CALL_TYPES.has(ft.properties.type) ? '<br>Trykk for tårnet og nummeret' : ''}<br><span class="muted">${esc(asNote())}</span>`, { sticky: true });
      if (CALL_TYPES.has(ft.properties.type)) l.on('click', (e) => zonePopup(l, ft.properties, e));
    },
  });
}
// Soner der man ringer tårnet eller AFIS før man flyr inn. Trykk viser hvem, hentet fra telefonlista (towers.js, lastet
// først ved trykket, så kartene ikke trenger den ellers).
const CALL_TYPES = new Set(['CTR', 'TIZ', 'TIA', 'ATZ', 'MCTR', 'MATZ']);
async function zonePopup(l, props, e) {
  L.DomEvent.stop(e);
  l.unbindPopup().bindPopup(`<div class="kpop"><b>${esc(props.name)}</b><div class="muted small">Henter tårnet …</div></div>`, { className: 'kpopw', autoPanPadding: [20, 20] }).openPopup(e.latlng);
  const { zoneContactHtml } = await import('./towers.js');
  const html = await zoneContactHtml(props, e.latlng.lat, e.latlng.lng);
  if (l.isPopupOpen()) l.setPopupContent(html);
}
// Luftrommet for det kartet viser, hentet på nytt når kartet flyttes mens laget er på
function liveAirspace(map, group) {
  let t = 0;
  const load = () => {
    if (!map.hasLayer(group)) return;
    const z = map.getBounds();
    const n = ++t;
    loadAirspace([z.getSouth(), z.getWest(), z.getNorth(), z.getEast()]).then((fs) => { if (n !== t) return; group.clearLayers(); airspaceLayer(fs).addTo(group); });
  };
  map.on('overlayadd', (e) => { if (e.layer === group) load(); });
  map.on('moveend', load);
}
// Teksten om luftrommet: kilden, når det ble hentet, og at AIP og NOTAM gjelder. Mangler luftrommet, sier den det.
const AS_NOTICE = 'Luftrommet kan være ufullstendig eller utdatert. AIP og NOTAM gjelder alltid.';
function asNote(m = asMeta) {
  const when = m.at ? ` (hentet ${fmtDate(new Date(m.at).toISOString().slice(0, 10))}${m.stale ? ', tjenesten svarer ikke nå' : ''})` : '';
  if (m.missing && !m.at) return 'Luftrommet mangler: tjenesten svarer ikke. ' + AS_NOTICE;
  return `Luftrom fra ${m.credit?.label || 'luftromstjenesten'}${m.credit?.license ? ', ' + m.credit.license : ''}${when}. ${m.notice || AS_NOTICE}`;
}
const AS_NOTE = AS_NOTICE;

// Hold et punkt synlig på kartet: flytt bare når det nærmer seg kanten
function keepInView(map, ll) { if (map && ll && !map.getBounds().pad(-0.2).contains(ll)) map.panTo(ll, { animate: false }); }
// Kartflisene kommer fra oppsettet for kildene (js/sources.js, docs/kilder.md):
//   tiles.topo  detaljert kart for et område (box), gjennomsiktig utenfor det
//   tiles.base  kart for hele verden, under topo der den har hull og alene langt utenfor området
//   tiles.sat   flyfoto, tiles.shade relieff
// Der en topo-flis har gjennomsiktige områder (utenfor området, havet, eller hele verden når man zoomer ut), legges
// base-flisa under. Fliser langt fra området hentes bare fra base.
const tile = (k) => window.Src.get('tiles.' + k) || {};
const TOPO = tile('topo'), BASE = tile('base');
const TOPO_BOX = Array.isArray(TOPO.box) ? L.latLngBounds(TOPO.box) : null;
const attrOf = (...ks) => ks.map((k) => tile(k).attr).filter(Boolean).join(', ');
// Har flisa gjennomsiktige områder? Sjekkes på en nedskalert kopi. Kan ikke flisa leses, svarer den ja.
const hasGaps = (img) => {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
    return false;
  } catch { return true; }
};
const TopoLayer = L.GridLayer.extend({
  createTile(c, done) {
    const tile = document.createElement('div');
    tile.className = 'topo-tile';
    const img = (url, cors) => {
      const i = document.createElement('img'); i.alt = ''; i.setAttribute('role', 'presentation');
      if (cors) i.crossOrigin = 'anonymous';
      i.src = L.Util.template(url, { x: c.x, y: c.y, z: c.z });
      return i;
    };
    const base = () => {
      if (!BASE.url) { done(null, tile); return; }
      const o = img(BASE.url); o.onload = () => done(null, tile); o.onerror = (e) => done(e, tile); tile.prepend(o);
    };
    const n = 2 ** c.z, lon = (x) => (x / n) * 360 - 180, lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
    if (!TOPO.url || (TOPO_BOX && !TOPO_BOX.intersects(L.latLngBounds([lat(c.y + 1), lon(c.x)], [lat(c.y), lon(c.x + 1)])))) { base(); return tile; }
    const kv = img(TOPO.url, true);
    kv.onload = () => (hasGaps(kv) ? base() : done(null, tile));
    kv.onerror = () => { kv.remove(); base(); };
    tile.append(kv);
    return tile;
  },
});
// Kartene får klassen topo-tiles, så de blir mørke i mørkt tema (styles.css). Flyfoto beholder fargene.
// snap sier hvilke fliser «Del bilde» henter på nytt gjennom Workeren (src/basemap.js, js/app/snapshare.js mapShot)
const topoLayer = () => new TopoLayer({ maxZoom: TOPO.max || 18, className: 'topo-tiles', attribution: attrOf('topo', 'base'), snap: 'topo' });
const TOPO_LABEL = tile('topo').label || 'Kart';
const SAT_LABEL = tile('sat').label || 'Flyfoto';
const satLayer = (maxZoom = 18) => L.tileLayer(tile('sat').url || '', { maxZoom: Math.min(maxZoom, tile('sat').max || maxZoom), attribution: attrOf('sat'), snap: 'sat' });

/**
 * Samme kartoppsett i hele Flylogg som i Været: én knapp «Lag» (samme ikon som «Lag og filtre» i Været) som åpner et
 * panel med bakgrunnen (Kart eller Flyfoto), kartets egne lag og luftrommet, hver for seg av og på som knapper. På smal
 * skjerm kommer panelet opp nedenfra. Luftrom (live) hentes for utsnittet når det slås på. overlays er { navn: lag },
 * og lagene som alt er på kartet, står som på. Gir lagene videre. Hendelsene overlayadd/overlayremove og
 * baselayerchange sendes som fra Leaflets eget lagvalg, så kartene kan følge med som før.
 */
function standardLayers(map, { overlays = {}, airspace = true } = {}) {
  const topo = topoLayer().addTo(map), sat = satLayer();
  const over = { ...overlays };
  let asLayer = null;
  if (airspace) { asLayer = L.layerGroup(); liveAirspace(map, asLayer); }
  const ctl = new LayerPanel({ bases: [[TOPO_LABEL, topo], [SAT_LABEL, sat]], overlays: Object.entries(over), airspace: asLayer }).addTo(map);
  return { topo, sat, asLayer, ctl };
}
const NS = 'http://www.w3.org/2000/svg';
const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function layersIcon() {
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5'); svg.append(p);
  return svg;
}
let panelSeq = 0;
const LayerPanel = L.Control.extend({
  options: { position: 'topleft' },
  initialize(o) { L.Util.setOptions(this, o); },
  onAdd(map) {
    const { bases, overlays, airspace } = this.options;
    const wrap = L.DomUtil.create('div', 'lp');
    L.DomEvent.disableClickPropagation(wrap); L.DomEvent.disableScrollPropagation(wrap);
    const id = `lp-${++panelSeq}`;
    const btn = node('button', 'lp-btn'); btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', id);
    btn.append(layersIcon(), node('span', null, 'Lag'));
    const box = node('section', 'lp-box'); box.id = id; box.hidden = true; box.setAttribute('aria-label', 'Lag');
    const close = node('button', 'lp-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Lukk lag');
    const head = node('div', 'lp-head');
    head.append(node('h2', null, 'Lag'), close);
    box.append(head);
    L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
    const chip = (label, on, click) => {
      const b = node('button', 'lp-chip', label); b.type = 'button';
      b.setAttribute('aria-pressed', String(!!on()));
      b.addEventListener('click', click);
      b.sync = () => b.setAttribute('aria-pressed', String(!!on()));
      return b;
    };
    const chips = [];
    const group = (title, list) => {
      if (!list.length) return;
      const g = node('div', 'lp-group');
      const row = node('div', 'lp-chips'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', title);
      row.append(...list); chips.push(...list);
      g.append(node('h3', null, title), row);
      box.append(g);
    };
    group('Bakgrunn', bases.map(([name, layer]) => chip(name, () => map.hasLayer(layer), () => {
      if (map.hasLayer(layer)) return;
      for (const [, l] of bases) if (l !== layer && map.hasLayer(l)) map.removeLayer(l);
      map.addLayer(layer); layer.bringToBack?.();
      map.fire('baselayerchange', { layer, name });
    })));
    // Som Leaflets lagvalg: overlayadd/overlayremove sendes hver gang et av lagene legges til eller fjernes, også
    // fra en knapp utenfor panelet (som «Spor» over Kart)
    const named = new Map();
    const toggle = (name, layer) => {
      named.set(layer, name);
      return chip(name, () => map.hasLayer(layer), () => { if (map.hasLayer(layer)) map.removeLayer(layer); else map.addLayer(layer); });
    };
    group('Vis', overlays.filter(([n]) => n !== 'Luftrom').map(([n, l]) => toggle(n, l)));
    const as = airspace || overlays.find(([n]) => n === 'Luftrom')?.[1];
    if (as) group('Luftrom', [toggle('Luftrom', as)]);
    const sync = () => chips.forEach((c) => c.sync());
    map.on('layeradd layerremove', (e) => {
      if (named.has(e.layer)) map.fire(e.type === 'layeradd' ? 'overlayadd' : 'overlayremove', { layer: e.layer, name: named.get(e.layer) });
      sync();
    });
    const show = (open) => {
      box.hidden = !open; btn.setAttribute('aria-expanded', String(open));
      map.getContainer().classList.toggle('lp-open', open);
      if (open) {
        // Rett under knappen på bred skjerm (stilarket legger det nederst på smal)
        const c = map.getContainer().getBoundingClientRect(), r = btn.getBoundingClientRect();
        box.style.setProperty('--lp-top', `${Math.round(r.bottom - c.top + 8)}px`);
        sync(); close.focus();
      }
    };
    btn.addEventListener('click', () => show(box.hidden));
    close.addEventListener('click', () => { show(false); btn.focus(); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { show(false); btn.focus(); } });
    // Trykk på kartet lukker panelet, som i Været
    map.on('click', () => { if (!box.hidden) show(false); });
    // Panelet ligger i kartet (nedenfra på mobil), ikke i hjørnet ved knappen
    map.getContainer().append(box);
    this._box = box;
    wrap.append(btn);
    return wrap;
  },
  onRemove() { this._box?.remove(); },
});
export { standardLayers, climbLegend, thermalMarker, VIZ_OPTS_BTN, fullscreenButton, mapFullscreen, airspaceFor, bboxOf, airspaceLayer, liveAirspace, asNote, AS_NOTE, keepInView, tile, BASE, attrOf, topoLayer, TOPO_LABEL, SAT_LABEL, satLayer };
