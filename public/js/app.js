// Flylogg: ruting, sider og import. Starter når Store vet hvem som er logget inn.
Store.ready.then(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const view = $('#view');
  const TZ = 'Europe/Oslo';
  const CATS = { PG: 'Paraglider', SPG: 'Speedflying (SPG)', TANDEM: 'Tandem', HG: 'Hang' };
  // Vingetype innen grenen: mini- og single skin-vinger glir annerledes og holdes for seg i sammenligninger
  const WING_TYPES = { '': 'Vanlig vinge', mini: 'Miniwing', single: 'Single skin' };

  // ---------- Formatering ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 0) => (v == null || !Number.isFinite(v) ? '–' : v.toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const km = (m, d = 1) => (m == null ? '–' : num(m / 1000, d) + ' km');
  const fmtDur = (s) => { if (s == null) return '–'; const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} t ${m} min` : `${m} min`; };
  const hours = (s) => num(s / 3600, 1);
  const fmtClock = (ms) => new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(ms);
  const fmtClockS = (ms) => new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ }).format(ms);
  // Datoer uten dag eller måned (2012-08-00 fra flightlog) vises som måned eller år, og en tom dato gir ingen feil
  const fmtDate = (d) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
    if (!m) return '–';
    if (m[2] === '00') return m[1];
    const day = m[3] === '00';
    return new Intl.DateTimeFormat('nb-NO', day ? { month: 'short', year: 'numeric', timeZone: TZ } : { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ })
      .format(new Date(`${m[1]}-${m[2]}-${day ? '01' : m[3]}T12:00:00Z`));
  };
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des'];

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 3500);
  }

  // ---------- Flysteder (HPGT) ----------
  const HPGT = window.HPGT_SITES || [];
  const LAUNCHES = [], LANDINGS = [], SITE_IDS = [];
  // Egne flysteder (fra OpenStreetMap, filnavn eller stedsnavn) ligger i localStorage. extra = forslag under import.
  function loadSites(extra = []) {
    LAUNCHES.length = 0; LANDINGS.length = 0; SITE_IDS.length = 0;
    for (const x of [...HPGT, ...Store.LS.get('sites', []), ...Store.sharedSites, ...extra]) (x.kind === 'landing' ? LANDINGS : LAUNCHES).push(x);
    SITE_IDS.push(...new Set(LAUNCHES.map((x) => x.site)));
  }
  loadSites();
  const isCustomSite = (id) => !!(LAUNCHES.find((x) => x.site === id) || {}).custom;
  const siteName = (id) => (LAUNCHES.find((s) => s.site === id) || {}).siteName || id || 'Ukjent';
  const siteMain = (id) => LAUNCHES.find((s) => s.site === id && s.main) || LAUNCHES.find((s) => s.site === id);
  function nearest(list, p, maxM) {
    let best = null, bd = Infinity;
    for (const s of list) { const d = Analysis.dist(p, s); if (d < bd) { bd = d; best = s; } }
    return bd <= maxM ? { ...best, distance: bd } : null;
  }

  // ---------- Vinger ----------
  const wings = () => Store.wings();
  const wingById = (id) => wings().find((w) => w.id === id);
  function matchWing(name) {
    if (!name) return null;
    const n = name.toLowerCase().replace(/\s+/g, ' ').trim();
    return wings().find((w) => [w.name, ...(w.aliases || [])].some((a) => a && n.includes(a.toLowerCase()))) || null;
  }

  // Vingelista fra flightlog.org («Edit my wings»): vingene der er egne, med periode. Vinger som bare finnes på turene,
  // er andres (lånt, demo o.l.). Eierskap brukeren har satt selv, røres ikke.
  const normWing = (n) => String(n || '').replace(/\s+/g, ' ').trim().toLowerCase();
  // Lista huskes i innstillingene, så nye vinger fra senere importer også blir riktig merket
  let flOwned = (Store.LS.get('prefs', {}).flOwnedWings || null);
  const wingDate = (v, end) => !v ? '' : v.length === 4 ? v + (end ? '-12-31' : '-01-01') : v.length === 7 ? v + (end ? '-28' : '-01') : v;
  function applyOwnedWings(rows) {
    const clean = rows.filter((r) => r && typeof r.name === 'string' && r.name.trim() && !/^\d+$/.test(r.name.trim())).slice(0, 200); // bare tall er en ID, ikke et navn
    if (!clean.length) return; // tom liste: ikke merk alle vingene som lånt
    flOwned = clean.map((r) => normWing(r.name));
    const pr = Store.LS.get('prefs', {}); pr.flOwnedWings = flOwned; Store.LS.set('prefs', pr);
    const ownedIds = new Set();
    for (const r of clean) {
      const from = wingDate(String(r.from || ''), false), to = wingDate(String(r.to || ''), true);
      const n = normWing(r.name);
      // Samme navn først, ellers en vinge der navnet fra flightlog inneholder et kjent navn (Nova Mentor 2 XS → Nova Mentor 2)
      let w0 = wings().find((w) => [w.name, ...(w.aliases || [])].some((a) => normWing(a) === n)) || ensureWing(r.name, null, from || null);
      if (!w0) continue;
      const ws = wings(), w = ws.find((x) => x.id === w0.id);
      ownedIds.add(w.id);
      if (!(w.aliases || []).some((a) => normWing(a) === n)) w.aliases = [...(w.aliases || []), r.name.replace(/\s+/g, ' ').trim()];
      if (!w.ownershipSet) w.ownership = 'egen';
      if (from) { w.since = from; w.until = to || null; w.active = !to; if (!w.lastCheck) w.lastCheck = from; }
      Store.saveWings(ws);
    }
    const ws = wings();
    let changed = false;
    for (const w of ws) {
      if (ownedIds.has(w.id) || w.ownershipSet) continue;
      const o = 'annen';
      if (w.ownership !== o || w.active) { w.ownership = o; w.active = false; changed = true; }
    }
    if (changed) Store.saveWings(ws);
  }

  // Vingenavn fra flightlog.org er fasit. Finnes vingen ikke under Utstyr, opprettes den (tidligste dato blir «i bruk fra»).
  const SPG_RE = /mirage|speed|blade|nano|session|hook|kestrel|fazer|mitril|r-?zero|\bflash\b/i;
  function ensureWing(name, cat, date) {
    if (date && !/^(19[89]|20)\d\d-/.test(date)) date = null;
    name = String(name || '').replace(/\s+/g, ' ').trim();
    if (!name || /^(ukjent|unknown|-)$/i.test(name)) return null;
    const ws = wings();
    let w = matchWing(name);
    if (w) {
      if (w.from === 'flightlog' && date && (!w.since || date < w.since)) { const x = ws.find((y) => y.id === w.id); x.since = date; Store.saveWings(ws); }
      return w;
    }
    w = { id: 'w-' + Store.uid(), name, category: cat === 'SPG' || SPG_RE.test(name) ? 'SPG' : 'PG', cls: '', aliases: [name], since: date || null, lastCheck: date || null, checkMonths: 24, active: false, from: 'flightlog' };
    if (flOwned && !flOwned.includes(normWing(name))) w.ownership = 'annen';
    ws.push(w); Store.saveWings(ws);
    return w;
  }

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
  // Fullskjerm for et kort med kart eller 3D. Leaflet og three.js tilpasser seg størrelsen selv (ResizeObserver / invalidateSize).
  // Ekte fullskjerm der nettleseren tillater det, ellers fyller kortet hele vinduet. Esc lukker begge.
  // hud: { seek(brøk), pos() → brøk, label() → tekst }. Med hud får fullskjermen et valg for å skjule menyene, og da
  // en liten avspiller nederst med spoling. Mellomrom spiller av og pauser, piltastene spoler (Shift for lengre).
  function fullscreenButton(section, onChange, hud) {
    const b = document.createElement('button'); b.className = 'btn sm fsbtn'; b.type = 'button'; b.title = 'Fullskjerm (Esc for å gå ut)';
    const isOn = () => document.fullscreenElement === section || section.classList.contains('pseudo-fs');
    let wasOn = false, bare = null, hudEl = null, sync = 0, idleT = 0;
    const setBare = (v, keep) => {
      section.classList.toggle('bare', v); if (keep) Store.LS.set('fsBare', v);
      if (bare) bare.textContent = v ? 'Vis menyene' : 'Skjul menyene';
      onChange && onChange(isOn());
    };
    if (hud) {
      bare = document.createElement('button'); bare.className = 'btn sm barebtn'; bare.type = 'button'; bare.title = 'Bare kartet, med en liten avspiller nederst';
      bare.onclick = () => setBare(!section.classList.contains('bare'), true);
      hudEl = document.createElement('div'); hudEl.className = 'fs-hud';
      const mk = (tag, cls, txt, title) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; if (title) e.title = title; if (tag === 'button') e.type = 'button'; return e; };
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
    }
    const update = () => {
      b.textContent = isOn() ? '✕ Lukk' : '⛶ Fullskjerm'; document.body.classList.toggle('has-pseudo-fs', section.classList.contains('pseudo-fs'));
      // Bare kartet er standard på smale skjermer. Valget huskes til neste gang.
      if (hud && isOn() !== wasOn) { if (isOn()) setBare(Store.LS.get('fsBare', window.innerWidth < 700)); else { section.classList.remove('bare', 'idle'); } }
      wasOn = isOn();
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
  // Luftrom fra flysteder.hpgt.com (openAIP, CC BY-NC 4.0), hentet via Workeren. Bare veiledende: sjekk alltid AIP og NOTAM.
  // Grensene gjøres om til { m, gnd }: meter, over bakken (GND) eller over havet (MSL og flygenivå).
  const FT = 0.3048;
  const asM = (l) => ({ m: l.unit === 'FL' ? l.value * 100 * FT : l.unit === 'M' ? l.value : l.value * FT, gnd: l.ref === 'GND' });
  const asText = (l) => (l.ref === 'GND' && !l.value ? 'bakken' : l.unit === 'FL' ? `FL${l.value}` : `${num(l.value)} ${l.unit === 'M' ? 'm' : 'ft'} ${l.ref === 'GND' ? 'over bakken' : 'MSL'} (${num(asM(l).m)} m)`);
  const AS_COLOR = (q) => (['R', 'P'].includes(q.type) ? '#e8364f' : q.type === 'D' || q.type === 'MTA' || q.type === 'TSA' ? '#ff8a3d' : ['CTR', 'TMA', 'CTA'].includes(q.type) ? '#3b82f6' : q.type === 'TIZ' || q.type === 'RMZ' || q.type === 'TMZ' ? '#a855f7' : q.type === 'ASRA' ? '#4cc38a' : '#8a94a6');
  const loadAirspace = () => (loadAirspace.p = loadAirspace.p || fetch('/api/airspace', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { features: [] }))
    .then((j) => (j.features || []).map((ft) => {
      const q = ft.properties;
      const lo = asM(q.lower), hi = asM(q.upper);
      return { ...ft, properties: { ...q, lo, hi, color: AS_COLOR(q), source: 'flysteder.hpgt.com', label: `${q.typeLabel || q.type}${q.class ? ', klasse ' + q.class : ''} · ${asText(q.lower)} – ${asText(q.upper)}${q.byNotam ? ' · aktiveres ved NOTAM' : ''}` } };
    })).catch(() => []));
  // pgpilot (luftrom.info/openAIP) for områder utenfor klubbens region. Formatet gjøres om til det samme som over.
  const PG_TYPE = { CTA: 'CTA', TMA: 'TMA', CTR: 'CTR', TIZ: 'TIZ', TIA: 'TIZ', RMZ: 'RMZ', TMZ: 'TMZ', R: 'R', P: 'P', D: 'D' };
  async function pgAirspace(b) {
    const key = b.map((v) => v.toFixed(2)).join(',');
    pgAirspace.c = pgAirspace.c || {};
    if (!pgAirspace.c[key]) pgAirspace.c[key] = fetch('/api/pgpilot/airspaces?b=' + key, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { features: [] })).then((j) => (j.features || []).map((ft) => {
      const q = ft.properties || {};
      const type = PG_TYPE[(q.typeLabel || '').toUpperCase()] || (q.category === 'restricted' ? 'R' : q.category === 'danger' ? 'D' : q.typeLabel);
      const lo = { m: +q.floorM || 0, gnd: q.floorRef === 'GND' || q.floorRef === 'SFC' }, hi = { m: +q.ceilingM || 0, gnd: q.ceilingRef === 'GND' };
      return { ...ft, properties: { name: q.name, type, class: q.classLabel, lo, hi, color: AS_COLOR({ type }), source: 'pgpilot', label: `${q.typeLabel || ''}${q.classLabel ? ', klasse ' + q.classLabel : ''} · ${q.floorLabel || num(lo.m) + ' m'} – ${q.ceilingLabel || num(hi.m) + ' m'}` } };
    })).catch(() => []);
    return pgAirspace.c[key];
  }
  // Velg kilde for et område: [minLat, minLon, maxLat, maxLon]
  async function airspaceFor(b) {
    const c = { lat: (b[0] + b[2]) / 2, lon: (b[1] + b[3]) / 2 };
    const nearClub = HPGT.some((x) => x.kind !== 'landing' && Analysis.dist(c, x) < 60000);
    if (nearClub) return airspaceIn(await loadAirspace(), b);
    const pad = [b[0] - 0.2, b[1] - 0.4, b[2] + 0.2, b[3] + 0.4];
    return pgAirspace([pad[1], pad[0], Math.min(pad[3], pad[1] + 6), Math.min(pad[2], pad[0] + 4)]);
  }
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
  function airspaceLayer(features) {
    return L.geoJSON({ type: 'FeatureCollection', features: features.filter((ft) => ft.properties.lo.m <= AS_MAX) }, {
      style: (ft) => ({ color: ft.properties.color, weight: 1.5, fillColor: ft.properties.color, fillOpacity: 0.1, dashArray: ft.properties.byNotam ? '5 5' : null }),
      onEachFeature: (ft, l) => l.bindTooltip(`<b>${esc(ft.properties.name)}</b><br>${esc(ft.properties.label)}`, { sticky: true }),
    });
  }
  const AS_NOTE = 'Luftrom fra flysteder.hpgt.com (openAIP, CC BY-NC 4.0) nær klubbens flysteder, ellers fra pgpilot.app. Bare veiledende – sjekk alltid AIP og NOTAM før du flyr.';

  // Hold et punkt synlig på kartet: flytt bare når det nærmer seg kanten
  function keepInView(map, ll) { if (map && ll && !map.getBounds().pad(-0.2).contains(ll)) map.panTo(ll, { animate: false }); }
  // Topokartet: Kartverket i Norge og OpenStreetMap ellers, så steder utenfor Norge også får kart. Kartverkets fliser er
  // gjennomsiktige utenfor Norge, så der en Kartverket-flis har hull (Sverige, Finland, havet, eller hele verden når man
  // zoomer ut), legges OpenStreetMap under. Fliser langt fra Norge hentes bare fra OpenStreetMap.
  const KV_TILE = 'https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/{z}/{y}/{x}.png';
  const OSM_TILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const KV_BOX = L.latLngBounds([57.5, 4], [71.5, 31.5]);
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
      const osm = () => { const o = img(OSM_TILE); o.onload = () => done(null, tile); o.onerror = (e) => done(e, tile); tile.prepend(o); };
      const n = 2 ** c.z, lon = (x) => (x / n) * 360 - 180, lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
      if (!KV_BOX.intersects(L.latLngBounds([lat(c.y + 1), lon(c.x)], [lat(c.y), lon(c.x + 1)]))) { osm(); return tile; }
      const kv = img(KV_TILE, true);
      kv.onload = () => (hasGaps(kv) ? osm() : done(null, tile));
      kv.onerror = () => { kv.remove(); osm(); };
      tile.append(kv);
      return tile;
    },
  });
  // Kartene får klassen topo-tiles, så de blir mørke i mørkt tema (styles.css). Flyfoto beholder fargene.
  const topoLayer = () => new TopoLayer({ maxZoom: 18, className: 'topo-tiles', attribution: '© Kartverket, © OpenStreetMap' });
  const TOPO_LABEL = 'Kart (Kartverket, OpenStreetMap)';
  const satLayer = (maxZoom = 18) => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom, attribution: '© Esri' });

  // ---------- Import ----------
  // Opplysninger fra nettjenester per fil (relPath): notater, vinge og startsted fra flightlog.org
  const EXT = new Map();
  const fromWeb = (path) => /^(pgpilot|flightlog)\//.test(path || '');
  function hashText(t) { let h = 2166136261; for (let i = 0; i < t.length; i += 7) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }

  function analyzeTrack(track, siteEle) {
    const first = track.points.find((p) => p.baro != null);
    const opts = {};
    if (first && siteEle != null) { opts.altSource = 'baro'; opts.baroOffset = siteEle - first.baro; }
    return { an: Analysis.analyze(track, opts), opts };
  }

  // Pilotnavnet i fila avgjør om turen er min. Uten navn antas den å være min.
  function isMeName(n) {
    if (!n) return true;
    const me = (Store.LS.get('session', {}).fullName || Store.LS.get('session', {}).name || '').toLowerCase();
    return !!me && n.toLowerCase().includes(me.split(' ')[0]);
  }

  // Hint fra filnavn og mappe. Mange piloter navngir filene selv: «2021-01-30_11-44 - Hinnstein (Supair Taska).igc»,
  // og legger andres spor i egne mapper: «2021-05-24 - XC Heia/… - Ola (Vinge X).igc».
  const JUNK = /^(nkn|nil|null|default|paraglider|glider|unknown|none|ukjent|-+)?$/i;
  const clean = (v) => { const t = String(v ?? '').trim(); return t && !JUNK.test(t) ? t : null; };
  const LEAD = /^(\d{4}-\d{2}-\d{2}[_-]\d{2}-\d{2}(-\d{2})?|\d{12}|\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2}-[A-Z]{3}-[A-Z0-9]+-\d{2})\s*(-\s*)?/;
  function fileHints(relPath) {
    const parts = String(relPath || '').split('/');
    const file = parts.pop();
    const stem = file.replace(/\.[^.]+$/, '');
    let gear = clean((stem.match(/\(([^)]+)\)\s*$/) || [])[1]);
    if (gear && /landing|tandem|test|øving|kurs/i.test(gear)) gear = null; // en merknad, ikke utstyr
    const rest = stem.replace(/\([^)]*\)\s*$/, '').trim().replace(/\s*-$/, '').replace(LEAD, '').trim();
    const segs = rest.split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean);
    const inSub = parts.length > 0;
    const top = parts[0] || '';
    const h = { gear, site: null, pilot: null, folderGear: null, lent: /lån/i.test(top), spg: /speed\s*fl|\bspg\b/i.test(stem) };
    // I undermapper er siste ledd pilotens navn (ett eller to ord med stor forbokstav)
    if (inSub && segs.length && /^\p{Lu}[\p{L}.]*( \p{Lu}[\p{L}.]*)?$/u.test(segs[segs.length - 1])) h.pilot = segs.pop();
    if (!inSub && segs.length) h.site = segs.join(' - ').replace(/\s+(speed\s*fly\w*\s*)?\d*$/i, '').trim() || null;
    // En mappe som heter som en vinge («Ozone Zeolite 2») sier hvilken vinge turen er fløyet med
    if (inSub && !/^\d/.test(top) && !h.lent) h.folderGear = top;
    return h;
  }
  const mergeHints = (list) => list.reduce((a, b) => {
    for (const k of Object.keys(b)) if (a[k] == null || a[k] === false) a[k] = b[k];
    return a;
  }, {});
  const shareName = (a, b) => { const t = (x) => String(x || '').toLowerCase().split(/[\s.]+/).filter((w) => w.length > 1); const A = t(a); return t(b).some((w) => A.includes(w)); };

  async function buildCandidate(name, text, fromZip, hints = {}, parsed = null) {
    const track = parsed || Parsers.parse(name, text);
    if (track.points.length < 10) throw new Error('For få punkter i sporet');
    let { an } = analyzeTrack(track);
    const launch = nearest(LAUNCHES, an.takeoff, 1500);
    let opts = {};
    if (launch && launch.ele != null && an.hasBaro) ({ an, opts } = analyzeTrack(track, launch.ele));
    const landing = nearest(LANDINGS, an.landing, 800);
    // Vinge: fila først, så mappenavn, så parentes i filnavnet. «NKN», «Default» o.l. regnes som tomt.
    const extGlider = EXT.get(hints.relPath)?.glider || null;
    const glider = extGlider || clean(track.meta.glider) || hints.folderGear || hints.gear || null;
    const wing = extGlider ? ensureWing(extGlider, hints.spg ? 'SPG' : null, track.meta.date) : matchWing(glider);
    // Pilot: navnet i filnavnet vinner hvis det ikke ligner på navnet i fila (lånt instrument, «NIL» osv.)
    let pilotName = clean(track.meta.pilot);
    if (hints.pilot && (!pilotName || !shareName(pilotName, hints.pilot))) pilotName = hints.pilot;
    hints.ownAccount = fromWeb(hints.relPath);
    const ext = EXT.get(hints.relPath) || null;
    const start = an.takeoff.t || track.meta.startTime || null;
    let cat = wing ? wing.category : 'PG';
    if (hints.spg || (!wing && an.duration && an.duration < 900 && an.avgSpeed > 11)) cat = 'SPG';
    if (EXT.get(hints.relPath)?.cat) cat = EXT.get(hints.relPath).cat; // klassen fra flightlog.org er fasit
    return {
      sel: true, name, relPath: hints.relPath || name, fromZip, format: track.format, text, meta: track.meta, an, opts, hints, glider,
      f: {
        id: Store.uid(),
        date: track.meta.date || (start ? new Date(start).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)),
        start, category: cat, wingId: wing ? wing.id : '', gliderInFile: glider,
        pilot: { name: pilotName, me: hints.ownAccount || isMeName(pilotName), inFile: clean(track.meta.pilot) },
        siteId: launch ? launch.site : (ext?.siteId || ''), launchName: launch ? launch.name : ext?.siteId ? siteMain(ext.siteId).name : (hints.site || 'Ukjent startsted'),
        landingName: landing ? `${landing.siteName}: ${landing.name}` : (an.straight < 1500 ? 'Toplanding / nær start' : 'Utelanding'),
        landingSite: landing ? landing.site : null,
        landingPos: { lat: an.landing.lat, lon: an.landing.lon },
        duration: an.duration, starts: 1,
        track: { file: name, path: hints.relPath || null, format: track.format, device: track.meta.device || null, signed: !!track.meta.signed, hash: hashText(text), points: track.points.length, approxTime: !!track.meta.approxTime },
        altSource: opts.altSource || 'gps', baroOffset: opts.baroOffset || 0,
        stats: summarize(an),
        notes: ext?.notes || (hints.lent && !isMeName(pilotName) ? 'Fløyet med utlånt vinge.' : ''), rating: 0, wind: '', visibility: defaultVis(), createdAt: Date.now(),
        ...(ext?.flightlog ? { flightlog: ext.flightlog } : {}),
      },
    };
  }

  function summarize(an) {
    return {
      trackLength: an.trackLength, straight: an.straight, maxDist: an.maxDistFromTakeoff,
      maxAlt: an.maxAlt, takeoffAlt: an.takeoff.alt, maxAboveTakeoff: an.maxAboveTakeoff, altGain: an.altGain,
      maxClimb: an.maxClimb, maxSink: an.maxSink, maxSpeed: an.maxSpeed, avgSpeed: an.avgSpeed,
      thermals: an.thermals.length, circlingShare: an.circlingShare, avgThermalClimb: an.avgThermalClimb, avgGlideRatio: an.avgGlideRatio,
      score: an.score ? { type: an.score.best.type, key: an.score.best.key, km: an.score.best.km, points: an.score.best.points, leonardo: an.score.rules.leonardo.best.points } : null,
      workingClimb: an.avgThermalClimb, glideRatio: an.avgGlideRatio,
      v: STATS_VERSION,
      thermalSec: an.thermals.reduce((x, t) => x + t.duration, 0), thermalGain: an.thermals.reduce((x, t) => x + t.gain, 0),
      glideKm: an.glideKm, maxClimb60: an.maxClimb60,
      glide: an.glideStats ? Object.fromEntries(Object.entries(an.glideStats).map(([k, v]) => [k, v == null ? null : +(+v).toFixed(2)])) : null,
      sled: an.sled ? { d: Math.round(an.sled.d), drop: Math.round(an.sled.drop), ratio: +an.sled.ratio.toFixed(2) } : null,
      landingAlt: an.landing.alt,
      // Gåturen før start (hvis sporet er slått på før start): stigning, strekning og tid
      hike: (() => {
        const P = an.points, i0 = an.takeoffIdx ?? 0;
        if (i0 < 10) return null;
        const pre = P.slice(0, i0 + 1).filter((q) => Number.isFinite(q.alt));
        if (pre.length < 10) return null;
        let gain = 0, d = 0, lo = pre[0].alt;
        for (let i = 1; i < pre.length; i++) { d += Analysis.dist(pre[i - 1], pre[i]); lo = Math.min(lo, pre[i].alt); }
        gain = pre[pre.length - 1].alt - lo;
        return { gain: Math.round(gain), d: Math.round(d), sec: Math.round((pre[pre.length - 1].t - pre[0].t) / 1000) };
      })(),
      // Startpunkt med retning (de første ~20 s etter start) og landingspunkt, til å bygge opp flysteder
      to: (() => {
        const P = an.points, i0 = an.takeoffIdx ?? 0, a = P[i0];
        if (!a) return null;
        const b = P.slice(i0).find((q) => q.t - a.t >= 20000 && Analysis.dist(a, q) > 40);
        return [+a.lat.toFixed(5), +a.lon.toFixed(5), Math.round(a.alt), b ? Math.round((Analysis.bearing(a, b) + 360) % 360) : null];
      })(),
      ld: an.landing ? [+an.landing.lat.toFixed(5), +an.landing.lon.toFixed(5), Math.round(an.landing.alt)] : null,
      left: an.left, right: an.right, wind: an.wind,
      bestThermal: an.bestThermal ? { avg: an.bestThermal.avg, gain: an.bestThermal.gain } : null,
      th: an.thermals.filter((t) => t.gain >= 30).map((t) => [+t.lat.toFixed(5), +t.lon.toFixed(5), +t.avg.toFixed(2), Math.round(t.gain), Math.round(t.endAlt)]),
      earlyExits: (an.insights.find((x) => x.key === 'early') || { refs: [] }).refs.length,
    };
  }
  const STATS_VERSION = 10; // 10: gåturen før start (hike & fly) // 9: start- og landingspunkt med startretning // 8: 8: glidetall over bakken, gjennom lufta og start til landing // 7: termikkene lagres for termikkartet // 3: filter mot høydehopp i GPS, 4–5: ødelagt baro
  // Turer lagret med en eldre analyse regnes om når statistikken åpnes
  async function ensureStats(list) {
    const todo = list.filter((f) => f.track && !(f.stats && f.stats.v === STATS_VERSION));
    let k = 0, t = 0;
    for (const f of todo) {
      if (todo.length > 10 && performance.now() - t > 150) { view.innerHTML = `<section class="card progress"><div class="prog-head"><b>Regner om turene med ny analyse</b><span class="muted">${k} av ${todo.length}</span></div><div class="pbar"><i style="width:${(k / todo.length) * 100}%"></i></div></section>`; await new Promise((r) => setTimeout(r)); t = performance.now(); }
      k++;
      const tr = await Store.getTrack(f.id); if (!tr) continue;
      try { f.stats = summarize(Analysis.analyze(Parsers.parse(tr.name, tr.text), { altSource: f.altSource, baroOffset: f.baroOffset })); await Store.putFlight(f); } catch (e) { console.error(e); }
    }
    return list;
  }

  async function saveCandidate(c) {
    // Vario-fil som erstatter et spor fra pgpilot: behold turens id, synlighet, notater og koblingen til pgpilot
    if (c.replaces) {
      const o = c.replaces;
      c.f = { ...c.f, id: o.id, visibility: o.visibility || c.f.visibility, notes: o.notes || c.f.notes, rating: o.rating ?? c.f.rating, incident: o.incident ?? c.f.incident,
        wingId: c.f.wingId || o.wingId, pgpilot: o.pgpilot || c.f.pgpilot, flightlog: o.flightlog || c.f.flightlog, replacedTrack: o.track ? { file: o.track.file, path: o.track.path } : null };
    }
    await Store.putTrack({ id: c.f.id, name: c.name, text: c.text, ...(c.enc === 'latin1' ? { enc: 'latin1' } : {}) });
    await Store.putFlight(c.f);
  }

  // ---------- Ruting ----------
  let cleanup = [];
  // Hver navigering får et nummer. En side som fortsatt laster når brukeren går videre, skal ikke tegne over den nye
  // siden eller binde seg til bryterne der: pageToken() gir en sjekk som er sann når siden er forlatt.
  let routeGen = 0;
  const pageToken = () => { const g = routeGen; return () => g !== routeGen; };
  async function route() {
    const gen = ++routeGen;
    cleanup.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
    cleanup = [];
    const [, page = 'oversikt', arg, arg2] = (location.hash || '#/oversikt').split('?')[0].split('/');
    $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === page || (page === 'tur' && a.dataset.nav === 'turer') || (/^(pgpilot|flightlog)$/.test(page) && a.dataset.nav === 'innstillinger') || (page === 'glid' && a.dataset.nav === 'utstyr') || (page === 'brukere' && a.dataset.nav === 'innstillinger') || (/^(startsteder|flysted)$/.test(page) && a.dataset.nav === 'flysteder')));
    view.scrollTop = 0; window.scrollTo(0, 0);
    const pages = { oversikt: pageOverview, logg: pageLog, turer: pageFlights, tur: pageFlight, dag: pageDay, klubb: pageClub, piloter: pagePilots, brukere: pageUsers, utvikling: pageDevelopment, utstyr: pageGear, flysteder: pageSites, flysted: pageSite, pgpilot: pagePgpilot, flightlog: pageFlightlog, innstillinger: pageSettings, klubbpiloter: pageClubPilots, glid: pageGlide, startsteder: pageTakeoffs, konkurranser: pageComps };
    // Statistikken er slått sammen med oversikten og turlista. Gamle lenker sendes videre.
    if (page === 'statistikk') { location.replace('#/oversikt' + (arg ? '/' + arg : '')); return; }
    if (page !== 'logg') await ensureStats(await Store.allFlights()); // gjør bare noe etter at analysen er endret
    if (gen !== routeGen) return; // brukeren har gått videre imens
    await (pages[page] || pageOverview)(arg, arg2);
  }

  // ---------- Felles ----------
  const flightTitle = (f) => `${esc(f.siteId ? siteName(f.siteId) : f.launchName)}`;
  // Hike & fly: valgt på turen, ellers automatisk når sporet viser minst 100 m stigning til fots over 300 m før start
  const isHike = (f) => f.hike === 'ja' ? true : f.hike === 'nei' ? false : !!(f.stats?.hike && f.stats.hike.gain >= 100 && f.stats.hike.d >= 300 && f.stats.hike.sec < 6 * 3600);
  const hikeBadge = (f) => isHike(f) ? ' <span class="badge hike" title="Hike & fly">H&amp;F</span>' : '';
  const catBadge = (c) => `<span class="badge cat-${c}">${c === 'TANDEM' ? 'Tandem' : c}</span>`;
  const flightKm = (f) => (f.stats && f.stats.score ? f.stats.score.km : 0);
  function totals(list) {
    return {
      n: list.length,
      starts: list.reduce((s, f) => s + (f.starts || 1), 0),
      sec: list.reduce((s, f) => s + (f.duration || 0), 0),
      km: list.reduce((s, f) => s + flightKm(f), 0),
      pts: list.reduce((s, f) => s + (f.stats && f.stats.score ? f.stats.score.points : 0), 0),
      maxDur: Math.max(0, ...list.map((f) => f.duration || 0)),
      maxKm: Math.max(0, ...list.map(flightKm)),
      maxAlt: Math.max(0, ...list.map((f) => (f.stats ? f.stats.maxAlt : 0))),
    };
  }
  const isMine = (f) => f.own !== false && (!f.pilot || f.pilot.me !== false);
  const VIS_TEXT = { privat: 'Bare meg', klubb: 'Klubben', offentlig: 'Offentlig' };
  const VIS_ICON = { privat: '🔒', klubb: '👥', offentlig: '🌐' };
  const visBadge = (f) => `<span class="badge vis vis-${esc(f.visibility)}" title="Synlig for: ${esc(VIS_TEXT[f.visibility] || f.visibility)}">${VIS_ICON[f.visibility] || ''} ${esc(VIS_TEXT[f.visibility] || f.visibility)}</span>`;
  const defaultVis = () => (Store.LS.get('prefs', {}).visibility) || 'offentlig';
  // Synligheten for nye turer gjelder først når serveren har lagret den. Feiler lagringen, står det forrige valget.
  async function saveDefaultVis(sel, done) {
    const before = defaultVis(), v = sel.value;
    sel.disabled = true; toast('Lagrer …');
    try { await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), visibility: v }); done(); }
    catch (e) { sel.value = before; toast('Kunne ikke lagre synligheten, den er fortsatt ' + VIS_TEXT[before].toLowerCase() + '. Prøv igjen. (' + e.message + ')'); }
    finally { sel.disabled = false; }
  }
  const visOpts = (sel) => Object.entries(VIS_TEXT).map(([v, t]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${t}</option>`).join('');
  const isOwner = (f) => f.own !== false; // lastet opp av meg (kan også være en annen pilots spor)
  const myFlights = async () => (await Store.allFlights()).filter(isMine);
  const sortFlights = (l) => l.sort((a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || '')) || (b.start || 0) - (a.start || 0));

  // ---------- Oversikt: nøkkeltall, rekorder, fordeling og sesong for et år eller alle år ----------
  // #/oversikt/<år> eller #/oversikt/alle. Uten valg vises året med den siste turen. #/statistikk/<år> sendes hit.
  async function pageOverview(periodArg) {
    const stale = pageToken();
    const all = sortFlights(await ensureStats(await myFlights()));
    if (stale()) return;
    const years = [...new Set(all.map((f) => f.date.slice(0, 4)))].sort().reverse();
    const nowY = String(new Date().getFullYear());
    const period = periodArg === 'alle' || years.includes(periodArg) ? periodArg : (years.includes(nowY) || !years.length ? nowY : years[0]);
    const isAll = period === 'alle';
    const list = isAll ? all : all.filter((f) => f.date.startsWith(period));
    const tracked = list.filter((f) => f.stats);
    const t = agg(list);
    const last = all[0];
    const daysSince = last ? Math.floor((Date.now() - Date.parse(last.date)) / 864e5) : null;
    const last90 = all.filter((f) => Date.now() - Date.parse(f.date) < 90 * 864e5);
    const best6 = (l, key) => [...l].filter((f) => f.stats?.score).sort((a, b) => (b.stats.score[key] || 0) - (a.stats.score[key] || 0)).slice(0, 6);
    const sum6 = (l, key) => best6(l, key).reduce((s, f) => s + (f.stats.score[key] || 0), 0);
    const warn = wings().filter((w) => w.active && ownOf(w) === 'egen').map((w) => ({ w, due: addMonths(w.lastCheck, w.checkMonths) })).filter((x) => x.due < new Date().toISOString().slice(0, 10));
    const label = isAll ? 'alle år' : period;
    const recs = recordsHtml(list);
    view.innerHTML = `
      <header class="page-head"><h1>Hei, ${esc(Store.LS.get('session', {}).name || 'pilot')}</h1><div class="actions">
        <select id="ovp" aria-label="Periode">${years.map((y) => `<option value="${y}" ${y === period ? 'selected' : ''}>${y}</option>`).join('')}<option value="alle" ${isAll ? 'selected' : ''}>Alle år</option></select>
        <a class="btn primary" href="#/logg">＋ Logg tur</a></div></header>
      <section class="kpis">
        ${kpi('Turer, ' + label, num(t.n), `<a href="#/turer${isAll ? '' : '/aar/' + period}">${num(t.starts)} starter · se turene</a>`)}
        ${kpi('Flytid, ' + label, hours(t.sec) + ' t', `${fmtDur(t.sec / Math.max(1, t.n))} per tur`)}
        ${kpi('XC, ' + label, num(t.km, 1) + ' km', isAll ? `${num(t.pts, 1)} poeng totalt` : `${num(sum6(list, 'points'), 1)} p, 6 beste`)}
        ${kpi('Siste 90 dager', num(last90.length) + ' turer', daysSince != null ? `Sist fløyet for ${daysSince} dager siden` : '')}
      </section>
      ${warn.length ? `<div class="alert">⚠ ${warn.map((x) => `<b>${esc(x.w.name)}</b>: sjekk var forfalt ${fmtDate(x.due)}`).join(' · ')} <a href="#/utstyr">Utstyr</a></div>` : ''}
      ${recs ? `<section class="records one-row" id="recs">${recs}</section>
        <div class="recmore"><button class="link" id="recall">Vis alle rekorder${isAll ? '' : ' i ' + period}</button></div>` : ''}
      <section class="card"><div class="card-head flushhead"><h2>${isAll ? 'Per år' : 'Per måned, ' + period}</h2><span class="sp"></span>
        <div class="seg" id="dm">${[['tid', 'Tid'], ['antall', 'Antall'], ['km', 'XC km']].map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('')}</div>
        <div class="seg" id="ds">${[['gren', 'Gren'], ['vinge', 'Vinge']].map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('')}</div></div>
        <div id="dist"></div></section>
      <div class="grid2">
        <section class="card"><h2>Siste tur</h2>
          ${last ? `<a class="last" href="#/tur/${last.id}">
            <div class="last-title">${catBadge(last.category)} ${flightTitle(last)} <span class="muted">${fmtDate(last.date)}</span></div>
            <div class="last-stats"><div><b>${fmtDur(last.duration)}</b><span>flytid</span></div>
              <div><b>${last.stats && last.stats.score ? num(last.stats.score.km, 1) + ' km' : '–'}</b><span>${last.stats && last.stats.score ? last.stats.score.type : 'distanse'}</span></div>
              <div><b>${last.stats ? num(last.stats.maxAlt) + ' m' : '–'}</b><span>maks høyde</span></div></div>
            ${last.track ? '<div class="muted">Åpne for 3D, barogram og termikk →</div>' : ''}</a>` : '<p>Ingen turer ennå.</p>'}
          <h3 class="subh">Snitt, ${label}</h3>${averagesHtml(list, isAll)}
        </section>
        ${isAll ? `<section class="card"><h2>Sesongene</h2>
          <table class="tbl small"><thead><tr><th>År</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th><th class="r" title="Summen av de 6 beste turene">XContest</th><th class="r" title="Summen av de 6 beste turene">Leonardo</th></tr></thead><tbody>
            ${years.map((y) => { const l = all.filter((f) => f.date.startsWith(y)), a = totals(l); return `<tr data-href="#/oversikt/${y}"><td>${y}</td><td class="r">${a.n}</td><td class="r">${hours(a.sec)}</td><td class="r">${num(a.km, 1)}</td><td class="r"><b>${num(sum6(l, 'points'), 1)}</b></td><td class="r">${num(sum6(l, 'leonardo'), 1)}</td></tr>`; }).join('')}
          </tbody></table><p class="muted small">XContest og Leonardo: summen av de 6 beste turene i året. Poengene er omtrentlige.</p></section>`
        : `<section class="card"><h2>Sesongen ${period}</h2>
          <div class="season"><div><span class="kpi-l">XContest, 6 beste</span><b>${num(sum6(list, 'points'), 1)} p</b></div>
            <div><span class="kpi-l">Leonardo, 6 beste</span><b>${num(sum6(list, 'leonardo'), 1)} p</b></div></div>
          ${tracked.some((f) => f.stats.score) ? `<table class="tbl small"><thead><tr><th>#</th><th>Dato</th><th>Flysted</th><th class="r">km</th><th class="r">XContest</th></tr></thead><tbody>
            ${best6(list, 'points').map((f, i) => `<tr data-href="#/tur/${f.id}"><td>${i + 1}</td><td class="nowrap">${fmtDate(f.date)}</td><td>${flightTitle(f)}</td><td class="r">${num(f.stats.score.km, 1)}</td><td class="r"><b>${num(f.stats.score.points, 1)}</b></td></tr>`).join('')}
          </tbody></table>` : '<p class="muted">Ingen turer med spor dette året.</p>'}
          <p class="muted small">XContest teller de 6 beste turene i året. Poengene er omtrentlige.</p></section>`}
      </div>`;
    $('#ovp').onchange = (e) => { location.hash = '#/oversikt/' + e.target.value; };
    if ($('#recall')) $('#recall').onclick = (e) => { const open = $('#recs').classList.toggle('one-row'); e.target.textContent = open ? `Vis alle rekorder${isAll ? '' : ' i ' + period}` : 'Vis færre'; };
    bindDist(list, isAll ? years.slice().reverse() : null, isAll ? null : period);
  }
  const kpi = (label, value, sub) => `<div class="kpi"><div class="kpi-l">${label}</div><div class="kpi-v">${value}</div><div class="kpi-s">${sub || ''}</div></div>`;
  function addMonths(d, m) { const x = new Date(d + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + (m || 24)); return x.toISOString().slice(0, 10); }

  // Hvem andre var i lufta samtidig med turene: delte turer og klubbpiloter fra flightlog.org (bare synlige piloter).
  // Regnes ut fra starttid og flytid, uten å laste sporene. Bare piloter som startet innen 25 km teller (eller fra samme
  // startsted hos flightlog når posisjonen er ukjent). Turer uten klokkeslett telles ikke.
  const NEAR_M = 25000;

  // En tur teller som flytur bare når sporet viser en avgang: minst ett minutt fra avgang til landing, og enten 30 m
  // høydeforskjell eller 300 m fra startpunktet. Spor som er startet på bakken lenge før avgang, kuttes ved avgangen
  // (Analysis finner den på farten). Tidsvinduet fra sporet huskes per klubbtur, så tellingen i turlista bruker det.
  const realFlight = (points) => {
    if (points.length < 10 || (points[points.length - 1].t - points[0].t) < 60000) return false;
    let lo = Infinity, hi = -Infinity, far = 0;
    for (const p of points) { lo = Math.min(lo, p.alt); hi = Math.max(hi, p.alt); far = Math.max(far, Analysis.dist(points[0], p)); }
    return hi - lo >= 30 || far >= 300;
  };
  const airWindows = () => Store.LS.get('extAir', {});
  // Lufttidene til klubbspor som er analysert, lagret samlet (ett skriv for mange spor)
  const rememberAirMany = (w) => { if (!Object.keys(w).length) return; Store.LS.set('extAir', Object.assign(airWindows(), w)); };

  async function airTogether(list) {
    const res = new Map();
    if (!list.length) return res;
    const from = list.reduce((a, f) => (f.date < a ? f.date : a), list[0].date);
    const starts = [...new Set(list.filter((f) => !f.siteId && f.flightlog?.startId).map((f) => String(f.flightlog.startId)))];
    let times = [], sites = {};
    try { ({ times, sites } = await Store.ext.times(from, starts)); } catch { /* ingen klubbdata */ }
    const posOf = (f) => { const m = f.siteId && siteMain(f.siteId); if (m && m.lat != null) return { lat: m.lat, lon: m.lon }; const s = sites[String(f.flightlog?.startId || '')]; return s ? { lat: s[0], lon: s[1] } : null; };
    const byDate = new Map();
    const add = (d, o) => { if (!byDate.has(d)) byDate.set(d, []); byDate.get(d).push(o); };
    const air = airWindows();
    times.forEach(([trip, date, time, sec, name, takeoff, startId, lat, lon]) => { if (!time) return; const w = air[trip]; if (w === 0) return;
      const t0 = w ? w[0] : new Date(`${date}T${time}:00`).getTime();
      add(date, { key: 'x-' + trip, t0, t1: w ? w[1] : t0 + Math.max(sec, 60) * 1000, name, where: takeoff, startId: startId ? String(startId) : null, pos: lat != null ? { lat, lon } : null }); });
    (await Store.allFlights()).filter((o) => !isMine(o) && o.start).forEach((o) => add(o.date, { key: o.id, t0: o.start, t1: o.start + (o.duration || 60) * 1000, name: o.pilot?.name || o.sharedBy || 'Ukjent pilot', where: flightTitle(o), startId: o.flightlog?.startId ? String(o.flightlog.startId) : null, pos: posOf(o) }));
    for (const f of list) {
      if (!f.start || !byDate.has(f.date)) continue;
      const a0 = f.start, a1 = f.start + (f.duration || 60) * 1000, own = String(f.flightlog?.tripId || ''), p = posOf(f), sid = f.flightlog?.startId ? String(f.flightlog.startId) : null;
      const near = (o) => (sid && o.startId === sid) || (p && o.pos && Analysis.dist(p, o.pos) <= NEAR_M);
      const l = byDate.get(f.date).filter((o) => o.key !== 'x-' + own && o.t0 <= a1 && o.t1 >= a0 && near(o));
      // Samme person kan finnes både som klubbpilot og som delt tur (f.eks. «Ola D. Nordmann» og «Ola Nordmann»):
      // en delt tur hoppes over når en klubbpilot med samme fornavn er i lufta samtidig
      const first = (n) => String(n || '').trim().split(/\s+/)[0].toLowerCase();
      const extFirst = new Set(l.filter((o) => o.key.startsWith('x-')).map((o) => first(o.name)));
      const uniq = l.filter((o) => o.key.startsWith('x-') || !extFirst.has(first(o.name)));
      const names = [...new Map(uniq.map((o) => [o.name, o])).values()];
      if (names.length) res.set(f.id, names);
    }
    return res;
  }
  const togetherCell = (l) => l && l.length ? `<span class="badge src" title="${esc(l.map((o) => `${o.name} (${o.where})`).join('\n'))}">${l.length}</span>` : '';

  // sort: { key, dir } gjør overskriftene klikkbare (data-sk), pila viser gjeldende sortering
  function flightTable(list, together, sort) {
    if (!list.length) return '<p class="muted">Ingen turer.</p>';
    const th = (k, label, cls = '', title = '') => sort ? `<th class="sortable ${cls}" data-sk="${k}"${title ? ` title="${title}"` : ''}>${label}${sort.key === k ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>` : `<th class="${cls}"${title ? ` title="${title}"` : ''}>${label}</th>`;
    return `<table class="tbl"><thead><tr>${th('date', 'Dato')}${th('cat', '')}${th('site', 'Flysted')}${th('wing', 'Vinge', 'm-hide')}${th('dur', 'Tid', 'r')}${th('starts', 'Starter', 'r m-hide')}${th('km', 'XC', 'r')}${th('alt', 'Maks', 'r m-hide')}${together ? th('tg', 'Samtidig', 'r', 'Andre piloter i lufta samtidig') : ''}${th('src', 'Kilde', 'm-hide')}${th('vis', 'Synlig for', 'm-hide')}</tr></thead><tbody>
      ${list.map((f) => `<tr data-href="#/tur/${f.id}">
        <td>${fmtDate(f.date)}${f.start ? ` <span class="muted">${fmtClock(f.start)}</span>` : ''}</td>
        <td>${catBadge(f.category)}${hikeBadge(f)}</td>
        <td>${f.siteId ? siteLink(f.siteId) : flightTitle(f)}</td>
        <td class="m-hide">${esc((wingById(f.wingId) || {}).name || f.gliderInFile || '–')}</td>
        <td class="r">${fmtDur(f.duration)}</td><td class="r m-hide">${f.starts || 1}</td>
        <td class="r">${f.stats && f.stats.score ? num(f.stats.score.km, 1) + ' km' : '–'}</td>
        <td class="r m-hide">${f.stats ? num(f.stats.maxAlt) + ' m' : '–'}</td>
        ${together ? `<td class="r">${togetherCell(together.get(f.id))}</td>` : ''}
        <td class="m-hide">${f.track ? `<span class="badge src">${f.track.format}</span>` : '<span class="muted">manuell</span>'}</td><td class="m-hide">${visBadge(f)}</td></tr>`).join('')}
      </tbody></table>`;
  }
  view.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a,button,input,select')) location.hash = tr.dataset.href;
  });

  // ---------- Turer ----------
  async function pageFlights(arg, arg2) {
    const stale = pageToken();
    const all = sortFlights(await myFlights());
    if (stale()) return;
    const years = [...new Set(all.map((f) => f.date.slice(0, 4)))].sort().reverse();
    const usedSites = [...new Set(all.map((f) => f.siteId).filter(Boolean))];
    view.innerHTML = `
      <header class="page-head"><h1>Turer</h1><div class="actions">
        <button class="btn" id="csv">Eksporter CSV</button><a class="btn primary" href="#/logg">＋ Logg tur</a></div></header>
      <div class="filters">
        <input type="search" id="q" placeholder="Søk i flysted, vinge, notat …">
        <select id="fc"><option value="">Alle grener</option>${Object.entries(CATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <select id="fy"><option value="">Alle år</option>${years.map((y) => `<option>${y}</option>`).join('')}</select>
        <select id="fw"><option value="">Alle vinger</option>${wings().map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select>
        <select id="fs"><option value="">Alle flysteder</option>${usedSites.map((s) => `<option value="${s}">${esc(siteName(s))}</option>`).join('')}</select>
        <select id="fv"><option value="">All synlighet</option>${visOpts('')}</select>
        <label class="chk"><input type="checkbox" id="ftg"> Bare med andre i lufta</label>
      </div>
      <details class="card visbar"><summary><b>Hvem ser turene?</b> <span class="muted small">Nye turer: <span id="vnow">${esc(VIS_TEXT[defaultVis()])}</span></span></summary>
        <div> <span class="muted small">Bare meg: ingen andre. Klubben: innloggede medlemmer av klubben din. Offentlig: alle innloggede. Notater, vurdering og hendelser vises aldri til andre. Vingenavnet vises, og sporfilen kan lastes ned slik du lastet den opp, med navn og vinge fra fila og posisjoner før avgang og etter landing.</span></div>
        <div class="visctl">
          <label>Nye turer <select id="vdef">${visOpts(defaultVis())}</select></label>
          <label>De <b id="vn">0</b> turene som vises <select id="vbulk">${visOpts('')}</select></label>
          <button class="btn sm" id="vapply">Endre</button>
        </div>
      </details>
      <div class="sumrow"><div id="sum" class="sumline"></div><span class="sp"></span>
        <div class="seg" id="grp" role="group" aria-label="Vis">${Object.entries(GROUPS).map(([k, [l]]) => `<button data-v="${k}">${k === 'tur' ? 'Turer' : 'Per ' + l.toLowerCase()}</button>`).join('')}</div></div>
      <section class="card flush" id="list"></section>`;
    let shown = all, together = null;
    let group = GROUPS[Store.LS.get('prefs', {}).flightGroup] ? Store.LS.get('prefs', {}).flightGroup : 'tur';
    const sort = { key: 'date', dir: -1, ...(Store.LS.get('prefs', {}).flightSort || {}) };
    const sortVal = {
      date: (f) => f.date + (f.start ? String(f.start).padStart(15, '0') : ''), cat: (f) => f.category || '', site: (f) => String(flightTitle(f)).toLowerCase(),
      wing: (f) => ((wingById(f.wingId) || {}).name || f.gliderInFile || '').toLowerCase(), dur: (f) => f.duration || 0, starts: (f) => f.starts || 1,
      km: (f) => flightKm(f), alt: (f) => (f.stats ? f.stats.maxAlt : -1), tg: (f) => (together && together.get(f.id) || []).length,
      src: (f) => (f.track ? f.track.format : ''), vis: (f) => f.visibility || '',
    };
    const apply = () => {
      const q = $('#q').value.toLowerCase(), c = $('#fc').value, y = $('#fy').value, w = $('#fw').value, s = $('#fs').value, v = $('#fv').value, tgOnly = $('#ftg').checked;
      const tgN = (f) => (together && together.get(f.id) || []).length;
      shown = all.filter((f) => (!c || f.category === c) && (!y || f.date.startsWith(y)) && (!w || f.wingId === w) && (!s || f.siteId === s) && (!v || f.visibility === v) && (!tgOnly || tgN(f) > 0) &&
        (!q || [siteName(f.siteId), f.launchName, f.landingName, (wingById(f.wingId) || {}).name, f.notes, ...(together && together.get(f.id) || []).map((x) => x.name)].join(' ').toLowerCase().includes(q)));
      const sv = sortVal[sort.key] || sortVal.date;
      shown = [...shown].sort((a, b) => { const x = sv(a), y2 = sv(b); return (x < y2 ? -1 : x > y2 ? 1 : 0) * sort.dir || sortVal.date(b).localeCompare(sortVal.date(a)); });
      const t = totals(shown);
      $('#sum').innerHTML = `<b>${t.n}</b> turer · <b>${t.starts}</b> starter · <b>${hours(t.sec)}</b> timer · <b>${num(t.km, 1)}</b> km XC`;
      $('#list').innerHTML = group === 'tur' ? flightTable(shown, together || new Map(), sort) : groupTable(shown, group);
      $$('#grp button').forEach((b) => b.classList.toggle('on', b.dataset.v === group));
      $('#vn').textContent = shown.length;
    };
    $('#vdef').onchange = (e) => saveDefaultVis(e.target, () => { $('#vnow').textContent = VIS_TEXT[e.target.value]; toast('Nye turer blir ' + VIS_TEXT[e.target.value].toLowerCase()); });
    $('#grp').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; group = b.dataset.v; Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flightGroup: group }); apply(); };
    $('#vapply').onclick = async () => {
      const v = $('#vbulk').value, list = shown.filter((f) => f.visibility !== v);
      if (!list.length) { toast('Ingen turer å endre'); return; }
      if (!confirm(`Sette ${list.length} turer til «${VIS_TEXT[v]}»?`)) return;
      let n = 0;
      await Promise.all(Array.from({ length: 6 }, async () => { while (list.length) { const f = list.pop(); f.visibility = v; f.updatedAt = Date.now(); await Store.putFlight(f); n++; } }));
      toast(`${n} turer satt til ${VIS_TEXT[v].toLowerCase()}`); apply();
    };
    $$('.filters input, .filters select').forEach((el) => el.addEventListener('input', apply));
    $('#csv').onclick = () => {
      const rows = [['dato', 'start', 'gren', 'flysted', 'landing', 'vinge', 'sekunder', 'starter', 'xc_type', 'xc_km', 'xc_poeng', 'maks_hoyde', 'notat']];
      shown.forEach((f) => rows.push([f.date, f.start ? new Date(f.start).toISOString() : '', f.category, siteName(f.siteId), f.landingName, (wingById(f.wingId) || {}).name || '',
        f.duration || '', f.starts || 1, f.stats?.score?.type || '', f.stats?.score?.km?.toFixed(2) || '', f.stats?.score?.points?.toFixed(2) || '', f.stats ? Math.round(f.stats.maxAlt) : '', f.notes || '']));
      download('flylogg.csv', rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n'), 'text/csv');
    };
    // Klikk på en overskrift sorterer, klikk igjen snur rekkefølgen. Valget huskes.
    $('#list').addEventListener('click', (e) => {
      // En rad i sammendraget filtrerer lista på gruppen og viser turene
      const gr = e.target.closest('tr[data-grp]');
      if (gr) { const sel = $('#' + gr.dataset.grp); if (sel && [...sel.options].some((o) => o.value === gr.dataset.gv)) sel.value = gr.dataset.gv; group = 'tur'; apply(); return; }
      const h = e.target.closest('th[data-sk]'); if (!h) return;
      const k = h.dataset.sk;
      if (sort.key === k) sort.dir = -sort.dir; else { sort.key = k; sort.dir = /^(site|wing|cat|src|vis)$/.test(k) ? 1 : -1; }
      Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flightSort: { key: sort.key, dir: sort.dir } });
      apply();
    });
    // #/turer/vinge/<id>: turene med én vinge (lenken fra Utstyr)
    if (arg === 'vinge' && wingById(arg2)) $('#fw').value = arg2;
    // #/turer/aar/<år>: turene i ett år (lenken fra oversikten)
    if (arg === 'aar' && years.includes(arg2)) { $('#fy').value = arg2; group = 'tur'; }
    apply();
    airTogether(all).then((tg) => { together = tg; apply(); });
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Logg tur ----------
  async function pageLog() {
    const siteOpts = (sel) => `<option value="">Annet / ukjent</option>` + SITE_IDS.map((id) => `<option value="${id}" ${id === sel ? 'selected' : ''}>${esc(siteName(id))}</option>`).join('');
    const wingOpt = (w, sel) => `<option value="${w.id}" ${w.id === sel ? 'selected' : ''}>${esc(w.name)} (${w.category})</option>`;
    const wingOpts = (sel, cat, add) => {
      const mine = wings().filter((w) => ownOf(w) === 'egen' && (w.active || w.id === sel));
      const other = wings().filter((w) => ownOf(w) !== 'egen');
      return `<option value="">Velg vinge</option>`
        + (mine.length ? `<optgroup label="Mine vinger">${mine.map((w) => wingOpt(w, sel)).join('')}</optgroup>` : '')
        + (other.length ? `<optgroup label="Andre vinger">${other.map((w) => wingOpt(w, sel)).join('')}</optgroup>` : '')
        + (add ? '<option value="__ny">＋ Annen vinge (lånt, demo o.l.) …</option>' : '');
    };
    const myWing = (wings().find((w) => ownOf(w) === 'egen' && w.active) || {}).id || '';
    const catOpts = (sel) => Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');
    view.innerHTML = `
      <header class="page-head"><h1>Logg tur</h1></header>
      <div class="tabs"><button class="tab active" data-tab="up">Last opp spor</button><button class="tab" data-tab="man">Uten spor (manuell)</button></div>
      <section data-pane="up">
        <label class="drop" id="drop">
          <input type="file" id="files" multiple accept=".igc,.kml,.gpx,.zip" hidden>
          <input type="file" id="dirpick" webkitdirectory multiple hidden>
          <div class="drop-ico">⇪</div>
          <div><b>Slipp filer her</b> eller klikk for å velge</div>
          <div class="muted">.igc (anbefalt), .gpx fra klokke, .kml – eller en .zip eller en hel mappe. Hundrevis av filer går fint.</div>
          <div class="muted">Startsted, landing og vinge kobles automatisk. Samme tur i to formater (IGC + KML) blir én tur.</div>
        </label>
        <div class="row-actions"><button class="btn" id="pickdir">Velg mappe …</button></div>
        <div id="review"></div>
      </section>
      <section data-pane="man" hidden>
        <form class="card form" id="manual">
          <p class="muted">For SPG og andre turer uten sporlogg. Én rad kan være en hel økt med flere starter.</p>
          <div class="fgrid">
            <label>Dato<input type="date" name="date" required value="${new Date().toISOString().slice(0, 10)}"></label>
            <label>Gren<select name="category">${catOpts('PG')}</select></label>
            <label>Flysted<select name="siteId">${siteOpts('')}</select></label>
            <label>Vinge<select name="wingId" id="mwing">${wingOpts(myWing, null, true)}</select></label>
            <label class="wide" id="mnew" hidden>Annen vinge<input name="newWing" placeholder="Produsent og modell, f.eks. Ozone Rush 6 MS"></label>
            <label>Antall starter<input type="number" name="starts" min="1" value="1"></label>
            <label>Samlet flytid (min)<input type="number" name="minutes" min="0" value="10"></label>
            <label>Landing<input name="landingName" placeholder="Hovedlanding"></label>
            <label>Vind<input name="wind" placeholder="f.eks. N 4 m/s"></label>
            <label class="wide">Notat<textarea name="notes" rows="3" placeholder="Forhold, hendelser, læring …"></textarea></label>
            <label>Synlighet<select name="visibility">${visOpts(defaultVis())}</select></label>
          </div>
          <button class="btn primary">Lagre tur</button>
        </form>
      </section>`;
    $$('.tab').forEach((b) => b.onclick = () => {
      $$('.tab').forEach((x) => x.classList.toggle('active', x === b));
      $$('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== b.dataset.tab));
    });
    $('#mwing').onchange = (e) => { $('#mnew').hidden = e.target.value !== '__ny'; if (!$('#mnew').hidden) $('#mnew input').focus(); };
    $('#manual').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      if (d.wingId === '__ny') {
        const name = String(d.newWing || '').replace(/\s+/g, ' ').trim();
        if (!name) { toast('Skriv navnet på vingen'); return; }
        const known = matchWing(name);
        if (known) d.wingId = known.id;
        else {
          const w = { id: 'w-' + Store.uid(), name, category: d.category === 'SPG' || SPG_RE.test(name) ? 'SPG' : 'PG', cls: '', aliases: [name], since: null, lastCheck: null,
            checkMonths: 24, active: false, ownership: 'annen', ownershipSet: true };
          Store.saveWings([...wings(), w]); d.wingId = w.id;
        }
      }
      await Store.putFlight({
        id: Store.uid(), date: d.date, start: null, category: d.category, wingId: d.wingId, siteId: d.siteId,
        launchName: d.siteId ? siteMain(d.siteId).name : 'Annet', landingName: d.landingName || 'Hovedlanding',
        duration: (+d.minutes || 0) * 60, starts: +d.starts || 1, track: null, stats: null, notes: d.notes, wind: d.wind,
        rating: 0, visibility: d.visibility, createdAt: Date.now(),
      });
      toast('Turen er lagret'); location.hash = '#/turer';
    };

    let cands = [], skipped = [], errors = [], warnings = [], newSites = [], shown = 60, filter = 'alle';
    const drop = $('#drop');
    ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
    drop.addEventListener('drop', async (e) => { e.preventDefault(); handle(await droppedFiles(e.dataTransfer)); });
    $('#files').onchange = (e) => handle([...e.target.files]);
    $('#dirpick').onchange = (e) => handle([...e.target.files].map((f) => withPath(f, f.webkitRelativePath.split('/').slice(1).join('/'))));
    $('#pickdir').onclick = () => $('#dirpick').click();
    if (pendingImport) { const fs = pendingImport; pendingImport = null; setTimeout(() => handle(fs)); }

    // Gi siden luft omtrent ti ganger i sekundet, ikke etter hver fil (skjulte faner bremser hver pause til 1 s)
    let lastBreath = 0;
    async function breathe() {
      if (performance.now() - lastBreath < 100) return false;
      // Skjult fane: MessageChannel blir ikke bremset slik setTimeout blir
      await new Promise((r) => { if (document.hidden) { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); } else setTimeout(r); });
      lastBreath = performance.now(); return true;
    }
    function withPath(file, path) { file.relPath = path || file.name; return file; }
    // Mapper som dras inn: gå gjennom alle undermapper
    async function droppedFiles(dt) {
      const entries = [...dt.items].map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
      if (!entries.some((en) => en.isDirectory)) return [...dt.files];
      const out = [];
      const walk = async (en, prefix) => { const f = await new Promise((res, rej) => en.file(res, rej)); out.push(withPath(f, prefix + f.name)); };
      for (const en of entries) await (en.isDirectory ? walkDir(en, '') : walk(en, ''));
      async function walkDir(dir, prefix) {
        const reader = dir.createReader();
        for (;;) {
          const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          if (!batch.length) break;
          for (const c of batch) {
            if (c.isDirectory) await walkDir(c, `${prefix}${c.name}/`);
            else { const f = await new Promise((res, rej) => c.file(res, rej)); out.push(withPath(f, prefix + f.name)); }
          }
        }
      }
      return out;
    }

    function progress(label, n, total, detail = '') {
      $('#review').innerHTML = `<section class="card progress"><div class="prog-head"><b>${label}</b><span class="muted">${n} av ${total}</span></div>
        <div class="pbar"><i style="width:${total ? (n / total) * 100 : 0}%"></i></div><div class="muted small ellipsis">${esc(detail)}</div></section>`;
    }

    // Samme tur ligger ofte i flere filer: IGC + KML, en kopi i en undermappe, eller en GpsDump-KML med og uten navn.
    // Grupper filene, og analyser bare den beste i hver gruppe (IGC > GPX > KML, ekte tid > beregnet tid, flest punkter).
    function groupKey(en) {
      const dt = en.name.match(/^(\d{4}-\d{2}-\d{2}_\d{2}-\d{2})/);
      return dt ? 'dt:' + dt[1] : 'stem:' + en.name.replace(/\.[^.]+$/, '').toLowerCase();
    }
    const RANK = { IGC: 3, GPX: 2, KML: 1 };

    async function handle(files) {
      cands = []; skipped = []; errors = []; warnings = []; newSites = []; shown = 60; filter = 'alle'; loadSites();
      files = files.filter((f) => /\.(igc|kml|gpx|zip)$/i.test(f.name));
      if (!files.length) { $('#review').innerHTML = '<div class="alert">Fant ingen .igc-, .kml-, .gpx- eller .zip-filer.</div>'; return; }
      const many = files.length > 5;
      // 1. Les filene (zip pakkes ut)
      const entries = [];
      for (const [i, file] of files.entries()) {
        if (await breathe()) progress('Leser filer', i, files.length, file.relPath || file.name);
        try { (await Parsers.readFile(file)).forEach((en) => entries.push({ ...en, relPath: en.fromZip ? en.name : (file.relPath || file.name) })); }
        catch (e) { errors.push(`${file.name}: ${e.message}`); }
      }
      // 2. Grupper og velg beste fil per tur
      const groups = new Map();
      entries.forEach((en) => { const k = groupKey(en); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(en); });
      const best = [];
      for (const list of groups.values()) {
        const parsed = list.map((en) => { try { return { en, tr: Parsers.parse(en.name, en.text) }; } catch (e) { errors.push(`${en.relPath}: ${e.message}`); return null; } }).filter(Boolean);
        if (!parsed.length) continue;
        const score = (x) => (RANK[x.tr.format] || 0) * 1e7 + (x.tr.points[0]?.t != null && !x.tr.meta.approxTime ? 1e6 : 0) + x.tr.points.length;
        parsed.sort((a, b) => score(b) - score(a));
        const hints = mergeHints(parsed.map((x) => ({ ...fileHints(x.en.relPath), relPath: x.en.relPath })));
        hints.relPath = parsed[0].en.relPath;
        best.push({ ...parsed[0], hints });
        parsed.slice(1).forEach((x) => skipped.push({ path: x.en.relPath, why: `samme tur som ${parsed[0].en.relPath}` }));
      }
      best.sort((a, b) => (a.tr.points[0]?.t || 0) - (b.tr.points[0]?.t || 0));
      // 3. Analyser
      const existing = await Store.allFlights();
      for (const [i, { en, tr, hints }] of best.entries()) {
        if (await breathe()) progress('Analyserer turer', i, best.length, en.relPath);
        try {
          const c = await buildCandidate(en.name, en.text, en.fromZip, hints, tr);
          c.enc = en.enc;
          const samePilot = (f) => (f.pilot?.name || null) === (c.f.pilot.name || null) || (isMine(f) && c.f.pilot.me);
          const dupe = existing.find((f) => f.track && (f.track.hash === c.f.track.hash || (samePilot(f) && f.start && c.f.start && Math.abs(f.start - c.f.start) < 120000)));
          const twin = cands.find((o) => o.sel && (o.f.pilot.me === c.f.pilot.me && (o.f.pilot.me || o.f.pilot.name === c.f.pilot.name)) && o.f.start && c.f.start && Math.abs(o.f.start - c.f.start) < 120000);
          // Sporet fra pgpilot (ofte appens egen sporing uten vario) viker for en vario-fil av samme tur
          if (dupe && fromWeb(dupe.track?.path) && !fromWeb(c.f.track.path)) { c.replaces = dupe; c.note = `Erstatter sporet fra ${dupe.track.path.split('/')[0]}. Fila fra varioen er mer nøyaktig.`; }
          else if (dupe) { c.sel = false; c.dupe = true; c.note = 'Finnes allerede i loggen'; }
          // Turen finnes her uten spor: legg sporet fra flightlog.org til den
          const fill = EXT.get(c.relPath)?.fill;
          const fillTo = fill && !dupe ? existing.find((f) => f.id === fill && !f.track) : null;
          if (fillTo) { c.replaces = fillTo; c.sel = true; c.dupe = false; c.note = 'Legger sporet fra flightlog.org til turen som manglet spor'; }
          else if (twin) {
            if ((RANK[c.format] || 0) > (RANK[twin.format] || 0)) { twin.sel = false; twin.dupe = true; twin.note = `Samme tur som ${c.relPath}`; }
            else { c.sel = false; c.dupe = true; c.note = `Samme tur som ${twin.relPath}`; }
          }
          if (!c.f.wingId && !many) {
            // Én fil uten vinge (typisk GPX fra klokke): bruk sist brukte vinge i samme gren
            const lastUsed = sortFlights(existing.filter((f) => f.category === c.f.category && f.wingId))[0];
            if (lastUsed) { c.f.wingId = lastUsed.wingId; c.note = (c.note ? c.note + '. ' : '') + 'Vinge satt til sist brukte'; }
          }
          if (!c.an.hasTime) c.note = (c.note ? c.note + '. ' : '') + 'Sporet har ingen tidsstempler: tid, fart og termikk mangler';
          if (c.meta.approxTime) c.note = (c.note ? c.note + '. ' : '') + 'Tida er beregnet fra start og slutt i fila (GpsDump), så fart og stig er omtrentlig';
          cands.push(c);
        } catch (e) { errors.push(`${en.relPath}: ${e.message}`); }
      }
      // 4. Startsteder som ikke finnes i flysteder.hpgt.com
      await resolveSites();
      renderReview();
      if (autoSave) { autoSave = false; $('#saveAll')?.click(); }
    }

    // Klynger av ukjente startsteder (innenfor 1,2 km) slås opp én gang hver
    async function resolveSites() {
      const un = cands.filter((c) => !c.dupe && !c.f.siteId && c.an?.takeoff?.lat != null);
      if (!un.length) return;
      const clusters = [];
      for (const c of un) {
        const p = c.an.takeoff;
        let k = clusters.find((x) => Analysis.dist(x, p) < 1200);
        if (!k) { k = { lat: p.lat, lon: p.lon, members: [], hints: {}, alts: [] }; clusters.push(k); }
        k.members.push(c); k.alts.push(p.alt);
        if (c.hints.site) k.hints[c.hints.site] = (k.hints[c.hints.site] || 0) + 1;
        k.lat = k.members.reduce((x, m) => x + m.an.takeoff.lat, 0) / k.members.length;
        k.lon = k.members.reduce((x, m) => x + m.an.takeoff.lon, 0) / k.members.length;
      }
      // Flystedsdatabasen fra flightlog.org (felles for alle brukere) først, så pgpilot og OpenStreetMap
      progress('Slår opp startsteder i flystedsdatabasen', 0, clusters.length, `${clusters.length} startsteder er ikke på flysteder.hpgt.com`);
      const fls = await Promise.all(clusters.map((k) => Store.flSites.near(k.lat, k.lon, 0.6)
        .then((r) => r.sites.map((x) => ({ ...x, d: Analysis.dist(k, x) })).filter((x) => x.d <= 500).sort((a, b) => a.d - b.d)[0] || null).catch(() => null)));
      progress('Slår opp startsteder hos pgpilot', 0, clusters.length, `${fls.filter(Boolean).length} funnet i flystedsdatabasen`);
      const pgp = await SiteLookup.pgpilot(clusters);
      progress('Slår opp startsteder i OpenStreetMap', 0, clusters.length, `${pgp.filter(Boolean).length} funnet hos pgpilot`);
      let osm = [];
      const rest = clusters.filter((_, i) => !pgp[i] && !fls[i]);
      try { const o = rest.length ? await SiteLookup.osm(rest) : []; osm = clusters.map((k, i) => pgp[i] || o[rest.indexOf(k)] || null); } catch (e) { osm = pgp; warnings.push(e.message + '. Navnene på startstedene er tatt fra filnavn og stedsnavn i stedet. Prøv igjen senere, eller rett navnene under.'); }
      for (const [i, k] of clusters.entries()) {
        const o = osm[i], fl = fls[i];
        const hint = Object.entries(k.hints).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
        let name = fl?.name || o?.name, source = fl ? 'flightlog.org' : o ? (o.source === 'pgpilot' ? 'pgpilot' : 'OpenStreetMap') : null, url = fl?.url || o?.url || null, extra = null;
        if (!name && hint) { name = hint; source = 'filnavn'; }
        if (!name) {
          progress('Finner stedsnavn', i, clusters.length, `${num(k.lat, 4)}, ${num(k.lon, 4)}`);
          const pn = await SiteLookup.placeName(k);
          if (pn) { name = pn.name; source = pn.source; extra = pn.kind || null; }
        }
        if (!name) { name = `Startsted ${num(k.lat, 3)}, ${num(k.lon, 3)}`; source = 'koordinater'; }
        const alts = k.alts.filter(Number.isFinite).sort((a, b) => a - b);
        const site = {
          site: 'egen-' + Store.uid(), siteName: name, kind: 'launch', name: 'Start', main: true,
          lat: +k.lat.toFixed(5), lon: +k.lon.toFixed(5), ele: fl?.ele ?? o?.ele ?? (alts.length ? Math.round(alts[alts.length >> 1]) : null),
          cat: [...new Set(k.members.map((m) => m.f.category))], url: url || `https://www.openstreetmap.org/?mlat=${k.lat.toFixed(5)}&mlon=${k.lon.toFixed(5)}#map=14/${k.lat.toFixed(5)}/${k.lon.toFixed(5)}`,
          custom: true, source, sourceKind: extra, hint, osmName: o?.source === 'pgpilot' ? null : o?.name || null, wind: o?.wind || null, pgpilotId: o?.pgpilotId || null,
          flightlogStartId: fl?.startId || null, description: fl?.descr || '', createdAt: Date.now(),
        };
        newSites.push(site);
        k.members.forEach((m) => { m.f.siteId = site.site; m.f.launchName = name; });
      }
      loadSites(newSites);
    }

    const unmatchedWings = () => {
      const m = new Map();
      cands.filter((c) => c.sel && c.f.pilot.me && !c.f.wingId && c.glider).forEach((c) => { // bare dine turer: andres vinger er ikke ditt utstyr
        const key = c.glider.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!m.has(key)) m.set(key, { name: c.glider, names: new Set(), list: [] });
        m.get(key).names.add(c.glider); m.get(key).list.push(c);
      });
      return [...m.values()].sort((a, b) => b.list.length - a.list.length);
    };
    const FILTERS = {
      alle: ['Alle', () => true], nye: ['Til lagring', (c) => c.sel], steder: ['Nye startsteder', (c) => isCustomSite(c.f.siteId) && newSites.some((x) => x.site === c.f.siteId)],
      vinge: ['Uten vinge', (c) => c.sel && !c.f.wingId], andre: ['Andre piloter', (c) => !c.f.pilot.me], dup: ['Finnes fra før / dobbel', (c) => c.dupe],
    };

    function renderReview() {
      if (!cands.length && !errors.length) { $('#review').innerHTML = ''; return; }
      const sel = cands.filter((c) => c.sel);
      const T = { n: sel.length, sec: sel.reduce((x, c) => x + (c.f.duration || 0), 0), others: sel.filter((c) => !c.f.pilot.me).length };
      const years = sel.map((c) => c.f.date.slice(0, 4)).sort();
      const uw = unmatchedWings();
      const usedNew = newSites.filter((x) => cands.some((c) => c.f.siteId === x.site));
      const list = cands.filter(FILTERS[filter][1]);
      const wingSel = (i, v) => `<select data-uw="${i}"><option value="">Velg …</option><option value="__new">＋ Opprett som ny vinge</option>${wings().map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select>`;
      $('#review').innerHTML = `
        <section class="kpis">
          ${kpi('Turer til lagring', num(T.n), years.length ? `${years[0]}–${years[years.length - 1]}` : '')}
          ${kpi('Flytid', hours(T.sec) + ' t', `${T.others} av turene er andre piloters`)}
          ${kpi('Nye startsteder', num(usedNew.length), 'ikke på flysteder.hpgt.com')}
          ${kpi('Hoppet over', num(skipped.length + cands.filter((c) => c.dupe).length), `${skipped.length} kopier · ${cands.filter((c) => c.dupe).length} finnes fra før`)}
        </section>
        ${warnings.map((w) => `<div class="alert">${esc(w)}</div>`).join('')}
        ${usedNew.length ? `<section class="card flush"><div class="card-head"><h2>Nye startsteder <span class="muted">${usedNew.length} steder som ikke finnes på flysteder.hpgt.com</span></h2></div>
          <div class="hscroll"><table class="tbl sitetbl"><thead><tr><th>Navn</th><th>Kilde</th><th class="r">Høyde</th><th class="r">Turer</th><th>Posisjon</th><th>Slå sammen med</th></tr></thead><tbody>
          ${usedNew.map((x) => { const n = cands.filter((c) => c.f.siteId === x.site).length; return `<tr>
            <td><input class="sname" data-site="${x.site}" value="${esc(x.siteName)}">${x.hint && x.hint !== x.siteName ? `<div class="muted small">filnavn: ${esc(x.hint)}</div>` : ''}</td>
            <td><span class="badge src-${x.source === 'OpenStreetMap' ? 'osm' : x.source === 'pgpilot' ? 'pgp' : x.source === 'filnavn' ? 'file' : 'name'}">${esc(x.source)}</span>${x.sourceKind ? `<div class="muted small">${esc(x.sourceKind)}</div>` : ''}</td>
            <td class="r">${x.ele != null ? num(x.ele) + ' m' : '–'}</td><td class="r">${n}</td>
            <td><a href="${esc(x.url)}" target="_blank" rel="noopener">${num(x.lat, 4)}, ${num(x.lon, 4)}</a></td>
            <td><select data-merge="${x.site}"><option value="">– behold som eget –</option>${SITE_IDS.filter((id) => id !== x.site).map((id) => `<option value="${id}">${esc(siteName(id))}</option>`).join('')}</select></td></tr>`; }).join('')}
          </tbody></table></div>
          <p class="muted small pad2">Navnene er hentet fra OpenStreetMap der stedet er registrert, ellers fra filnavnet eller nærmeste stedsnavn (Kartverket, Nominatim). Rett navnet her. Stedene lagres som dine egne flysteder og kan foreslås for flysteder.hpgt.com senere.</p></section>` : ''}
        ${uw.length ? `<section class="card flush"><div class="card-head"><h2>Vinger i filene <span class="muted">ikke koblet til utstyret ditt</span></h2></div>
          <table class="tbl"><thead><tr><th>Navn i fila</th><th class="r">Turer</th><th>Koble til</th></tr></thead><tbody>
          ${uw.map((w, i) => `<tr><td><b>${esc(w.name)}</b>${w.names.size > 1 ? `<div class="muted small">også ${[...w.names].filter((x) => x !== w.name).map(esc).join(', ')}</div>` : ''}</td><td class="r">${w.list.length}</td><td>${wingSel(i)}</td></tr>`).join('')}
          </tbody></table><p class="muted small pad2">Navnet huskes, så neste import kobles av seg selv. En sele eller et instrument i filnavnet kan bare stå tom.</p></section>` : ''}
        <section class="card flush">
          <div class="card-head"><h2>Turer</h2><span class="sp"></span>
            <div class="seg">${Object.entries(FILTERS).map(([k, [t, fn]]) => `<button class="${k === filter ? 'on' : ''}" data-f="${k}">${t} <span>${cands.filter(fn).length}</span></button>`).join('')}</div></div>
          <div class="hscroll"><table class="tbl review"><thead><tr><th><input type="checkbox" id="selall" ${list.length && list.every((c) => c.sel) ? 'checked' : ''}></th><th>Fil</th><th>Dato / start</th><th>Gren</th><th>Pilot</th><th>Flysted</th><th>Vinge</th><th class="r">Tid</th><th class="r">XC</th><th>Synlighet</th></tr></thead><tbody>
          ${list.slice(0, shown).map((c) => { const i = cands.indexOf(c); return `<tr class="${c.sel ? '' : 'off'}">
            <td><input type="checkbox" data-i="${i}" data-k="sel" ${c.sel ? 'checked' : ''}></td>
            <td class="fcell"><span class="badge src">${c.format}</span> <span title="${esc(c.relPath)}">${esc(c.relPath)}</span>${c.fromZip ? `<div class="muted small">fra ${esc(c.fromZip)}</div>` : ''}${c.note ? `<div class="note">${esc(c.note)}</div>` : ''}</td>
            <td class="nowrap">${fmtDate(c.f.date)}${c.f.start ? `<div class="muted small">${fmtClock(c.f.start)}</div>` : ''}</td>
            <td><select data-i="${i}" data-k="category">${catOpts(c.f.category)}</select></td>
            <td><select data-i="${i}" data-k="pilotMe"><option value="1" ${c.f.pilot.me ? 'selected' : ''}>Meg</option><option value="0" ${c.f.pilot.me ? '' : 'selected'}>${esc(c.f.pilot.name || 'Annen pilot')}</option></select>
              ${c.f.pilot.me ? '' : '<div class="muted small">teller ikke i din statistikk</div>'}</td>
            <td><select data-i="${i}" data-k="siteId">${siteOpts(c.f.siteId)}</select><div class="muted small">→ ${esc(c.f.landingName)}</div></td>
            <td><select data-i="${i}" data-k="wingId">${wingOpts(c.f.wingId)}</select>${c.glider && !c.f.wingId ? `<div class="muted small">i fila: ${esc(c.glider)}</div>` : ''}</td>
            <td class="r">${fmtDur(c.f.duration)}</td>
            <td class="r">${c.f.stats.score ? num(c.f.stats.score.km, 1) + ' km' : '–'}</td>
            <td><select data-i="${i}" data-k="visibility">${visOpts(c.f.visibility)}</select></td></tr>`; }).join('')}
          </tbody></table></div>
          ${list.length > shown ? `<p class="pad2"><button class="btn sm" id="more">Vis ${Math.min(100, list.length - shown)} til av ${list.length - shown}</button></p>` : ''}
          ${errors.length ? `<details class="pad2"><summary class="muted">${errors.length} filer kunne ikke leses</summary><div class="muted small">${errors.map(esc).join('<br>')}</div></details>` : ''}
          ${skipped.length ? `<details class="pad2"><summary class="muted">${skipped.length} filer er kopier av en tur i et bedre format</summary><div class="muted small">${skipped.slice(0, 300).map((x) => `${esc(x.path)}: ${esc(x.why)}`).join('<br>')}</div></details>` : ''}
          <div class="row-actions pad"><button class="btn primary" id="saveAll" ${sel.length ? '' : 'disabled'}>Lagre ${sel.length} turer</button>
            <button class="btn" id="clearrev">Tøm</button></div></section>`;

      $$('#review [data-f]').forEach((b) => b.onclick = () => { filter = b.dataset.f; shown = 60; renderReview(); });
      const more = $('#more'); if (more) more.onclick = () => { shown += 100; renderReview(); };
      $('#selall').onchange = (e) => { list.forEach((c) => { if (!c.dupe || !e.target.checked) c.sel = e.target.checked; }); renderReview(); };
      $$('#review .sname').forEach((el) => el.onchange = () => {
        const x = newSites.find((y) => y.site === el.dataset.site); x.siteName = el.value.trim() || x.siteName;
        cands.filter((c) => c.f.siteId === x.site).forEach((c) => { c.f.launchName = x.siteName; });
        loadSites(newSites);
      });
      $$('#review [data-merge]').forEach((el) => el.onchange = () => {
        if (!el.value) return;
        cands.filter((c) => c.f.siteId === el.dataset.merge).forEach((c) => { c.f.siteId = el.value; c.f.launchName = siteMain(el.value).name; });
        newSites = newSites.filter((x) => x.site !== el.dataset.merge); loadSites(newSites); renderReview();
      });
      $$('#review [data-uw]').forEach((el) => el.onchange = () => {
        const w = uw[+el.dataset.uw]; if (!el.value) return;
        const ws = wings(); let target;
        if (el.value === '__new') {
          const cats = w.list.map((c) => c.f.category); const cat = cats.filter((x) => x === 'SPG').length > cats.length / 2 ? 'SPG' : 'PG';
          const first = w.list.map((c) => c.f.date).sort()[0];
          target = { id: 'w-' + Store.uid(), name: w.name, category: cat, cls: '', aliases: [...w.names], since: first, lastCheck: first, checkMonths: 24, active: true };
          ws.push(target);
        } else { target = ws.find((x) => x.id === el.value); target.aliases = [...new Set([...(target.aliases || []), ...w.names])]; }
        Store.saveWings(ws);
        w.list.forEach((c) => { c.f.wingId = target.id; });
        toast(`${w.list.length} turer koblet til ${target.name}`); renderReview();
      });
      $$('#review [data-k]').forEach((el) => el.onchange = () => {
        const c = cands[+el.dataset.i];
        if (el.dataset.k === 'sel') { c.sel = el.checked; return renderReview(); }
        if (el.dataset.k === 'pilotMe') { c.f.pilot.me = el.value === '1'; return renderReview(); }
        c.f[el.dataset.k] = el.value;
        if (el.dataset.k === 'siteId') c.f.launchName = el.value ? siteMain(el.value).name : 'Annet';
        if (el.dataset.k === 'wingId' && c.glider && el.value) {
          // Husk navnet fra fila som alias, så neste import kobles av seg selv
          const ws = wings(); const w = ws.find((x) => x.id === el.value);
          if (w && !matchWing(c.glider)) { w.aliases = [...(w.aliases || []), c.glider]; Store.saveWings(ws); toast(`«${c.glider}» kobles til ${w.name} heretter`); }
        }
      });
      $('#clearrev').onclick = () => { cands = []; errors = []; skipped = []; newSites = []; loadSites(); renderReview(); };
      $('#saveAll').onclick = async () => {
        const toSave = cands.filter((c) => c.sel);
        // Egne flysteder som faktisk brukes, lagres sammen med turene
        const used = newSites.filter((x) => toSave.some((c) => c.f.siteId === x.site));
        if (used.length) Store.LS.set('sites', [...Store.LS.get('sites', []), ...used]);
        // Seks samtidige kall til serveren. Feil samles og vises, resten lagres.
        let next = 0, done = 0; const failed = [];
        progress('Lagrer turer', 0, toSave.length, '');
        await Promise.all(Array.from({ length: 6 }, async () => {
          while (next < toSave.length) {
            const c = toSave[next++];
            try { await saveCandidate(c); } catch (e) { failed.push(`${c.relPath}: ${e.message}`); }
            done++; if (await breathe()) progress('Lagrer turer', done, toSave.length, c.relPath);
          }
        }));
        await Store.flush();
        if (failed.length) { alert(`${failed.length} turer ble ikke lagret:\n` + failed.slice(0, 10).join('\n')); }
        loadSites();
        toast(`${toSave.length} turer lagret${used.length ? `, ${used.length} nye startsteder` : ''}`);
        location.hash = toSave.length === 1 ? '#/tur/' + toSave[0].f.id : '#/turer';
      };
    }
  }

  // ---------- Én tur ----------
  const PHASE_LABEL = { termikk: 'Termikk', soaring: 'Soaring', glid: 'Glid', 'forsøk': 'Sirkling uten løft' };
  const PHASE_ICON = { termikk: '⟳', soaring: '〰', glid: '↘', 'forsøk': '○' };
  const compass = (d) => ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'][Math.round(d / 45) % 8];
  const signed = (v, d = 0) => (v > 0 ? '+' : '') + num(v, d);
  // En klubbpilots tur fra flightlog.org (#/tur/x-<trip_id>), gjort om til samme form som en tur i loggen. Bare for eieren.
  async function extFlight(tripId) {
    const x = ((await Store.ext.flights({ trip: tripId, hidden: '1', all: '1' })).flights || [])[0];
    if (!x) return {};
    const f = { id: 'x-' + tripId, extId: x.id, ext: true, own: false, pilot: { name: x.pilot, me: false, club: x.club }, pilotId: x.pilotId, sharedBy: x.pilot, url: x.url,
      date: x.date, start: null, duration: x.durationSec, starts: x.starts, category: x.cls, cls: x.cls, launchName: x.takeoff || 'Ukjent startsted', landingName: '',
      gliderInFile: x.glider, visibility: 'privat', flDate: x.flDate, dateFrom: x.dateFrom, distanceKm: x.distanceKm, hasTrack: x.hasTrack,
      track: x.trackSaved ? { format: 'KML', device: 'flightlog.org' } : null };
    let tr = null;
    if (f.track) { const kml = await Store.ext.track(tripId); if (kml) tr = { name: tripId + '.kml', text: kml }; else f.track = null; }
    return { f, tr };
  }
  function extInfoCard(f) {
    return `<section class="card"><h2>Fra flightlog.org</h2><dl class="facts">
      <dt>Pilot</dt><dd><a href="#/klubbpiloter/${esc(f.pilotId)}">${esc(f.pilot.name)}</a>${f.pilot.club ? ` <span class="badge">${esc(f.pilot.club)}</span>` : ''}</dd>
      <dt>Klasse</dt><dd>${esc(EXT_CLS[f.cls] || f.cls)}</dd><dt>Vinge</dt><dd>${esc(f.gliderInFile || '–')}</dd>
      <dt>Startsted</dt><dd>${esc(f.launchName)}</dd><dt>Starter</dt><dd>${f.starts}</dd><dt>Flytid hos flightlog</dt><dd>${fmtDur(f.duration)}</dd>
      ${f.distanceKm ? `<dt>Distanse hos flightlog</dt><dd>${num(f.distanceKm, 1)} km</dd>` : ''}
      ${f.dateFrom === 'spor' ? `<dt>Dato</dt><dd>Hentet fra sporet. Flightlog har ${esc(f.flDate)}.</dd>` : ''}
      <dt>Spor</dt><dd>${f.track ? 'lagret' : f.hasTrack ? 'ikke hentet ennå' : 'ingen'}</dd></dl>
      <p class="muted small">Klubbpilotenes turer er bare synlige for deg. Kommentarer fra flightlog lagres ikke.</p>
      <a class="btn sm" href="${esc(f.url)}" target="_blank" rel="noopener">Åpne på flightlog.org ↗</a></section>`;
  }

  async function pageFlight(id) {
    const stale = pageToken();
    let f, tr = null;
    if (/^x-\d{1,9}$/.test(id || '')) ({ f, tr } = await extFlight(id.slice(2)));
    else f = await Store.getFlight(id);
    if (stale()) return;
    if (!f) { view.innerHTML = '<p>Fant ikke turen.</p>'; return; }
    const wing = wingById(f.wingId);
    const head = `
      <header class="page-head flight-head">
        <div><div class="crumbs">${f.ext ? `<a href="#/klubbpiloter">Klubbpiloter</a> / <a href="#/klubbpiloter/${esc(f.pilotId)}">${esc(f.pilot.name)}</a> /` : '<a href="#/turer">Turer</a> /'}</div>
          <h1>${catBadge(f.category)}${hikeBadge(f)} ${f.siteId ? siteLink(f.siteId) : flightTitle(f)}${f.landingName ? ` <span class="arrow">→</span> <span class="land">${esc(f.landingName)}</span>` : ''}</h1>
          <div class="muted">${f.ext ? `<b>${esc(f.pilot.name)}</b> · ${extDate(f.date)}` : fmtDate(f.date)}${f.start ? ' · ' + fmtClock(f.start) : ''} · ${esc(wing ? wing.name : f.gliderInFile || 'Ukjent vinge')}
            ${f.track ? ` · ${esc(f.track.device || f.track.format)}${f.track.signed ? ' · signert IGC' : ''}` : ''} · ${visBadge(f)}${f.own === false && !f.ext ? ` · delt av ${esc(f.sharedBy)}` : ''}</div></div>
        <div class="actions">${f.ext ? `<a class="btn" href="${esc(f.url)}" target="_blank" rel="noopener">flightlog.org ↗</a>` : ''}${isOwner(f) ? '<button class="btn" id="editbtn">Rediger</button>' : ''}${f.track && isOwner(f) ? '<button class="btn" id="dl">Last ned spor</button>' : ''}${isOwner(f) ? '<button class="btn" id="del">Slett</button>' : ''}</div>
      </header>`;
    if (!f.track) {
      view.innerHTML = head + `<section class="kpis">${kpi('Flytid', fmtDur(f.duration), '')}${kpi('Starter', f.starts || 1, '')}${kpi('Gren', f.ext ? EXT_CLS[f.cls] || f.cls : CATS[f.category], '')}</section>` + (f.ext ? extInfoCard(f) : logbookCard(f));
      bindCommon(f); return;
    }
    // Analysen huskes i side-økten (nøkkelen endres når turen endres), så turen åpnes raskere neste gang
    const anKey = [f.id, f.updatedAt || '', f.altSource || '', f.baroOffset || 0].join(':');
    let cached = anCache.get(anKey);
    if (!cached) {
      if (!tr) tr = await Store.getTrack(f.id);
      if (stale()) return;
      const tk = Parsers.parse(tr.name, tr.text);
      cached = { tr, track: tk, an: Analysis.analyze(tk, { altSource: f.altSource, baroOffset: f.baroOffset }) };
      anCache.set(anKey, cached);
      if (anCache.size > 20) anCache.delete(anCache.keys().next().value);
    }
    const { track, an } = cached; tr = cached.tr;
    const s = an.score, xc = s.rules.xcontest, leo = s.rules.leonardo;
    const A = an.takeoffIdx;
    if (f.ext && an.hasTime) f.start = an.takeoff.t;
    // Piloter i lufta samtidig: turen vises med en gang, og siden tegnes på nytt når de andre sporene er analysert
    // (ikke mens avspillingen går). Svaret huskes, så neste besøk tar dem med fra start.
    const compKey = anKey + ':' + f.date;
    let comps = compsCache.get(compKey);
    const compsPending = !comps;
    if (compsPending) {
      comps = [];
      const myRoute = location.hash;
      companions(f, an).then((c) => {
        compsCache.set(compKey, c);
        if (compsCache.size > 20) compsCache.delete(compsCache.keys().next().value);
        if (location.hash !== myRoute) return;
        if (!c.length || $('#play')?.textContent !== '▶') { $('#compwait')?.remove(); return; }
        const y = window.scrollY, vy = view.scrollTop;
        route().then(() => { window.scrollTo(0, y); view.scrollTop = vy; });
      }).catch((e) => { console.error(e); $('#compwait')?.remove(); });
    }
    // Bare piloter fra samme startsted vises, med mindre du slår av filteret
    const otherStart = comps.some((c) => !c.sameStart);
    let onlySame = otherStart && comps.some((c) => c.sameStart);
    if (onlySame) comps.forEach((c) => { if (!c.sameStart) c.on = false; });
    const shownComps = () => comps.filter((c) => !onlySame || c.sameStart);
    const totalSec = an.duration || 1;
    const phaseBar = an.phases.map((p) => `<span class="pb ph-${p.type === 'forsøk' ? 'att' : p.type}" style="width:${(p.duration / totalSec) * 100}%" data-t="${A + p.s}" title="${PHASE_LABEL[p.type]} ${fmtClock(p.startT)}, ${fmtDur(p.duration)}"></span>`).join('');
    const phaseSum = (t) => an.phases.filter((p) => p.type === t);
    const sumSec = (l) => l.reduce((x, p) => x + p.duration, 0);

    view.innerHTML = head + `
      <section class="kpis six">
        ${kpi('Flytid', fmtDur(an.duration), an.hasTime ? `${fmtClock(an.takeoff.t)}–${fmtClock(an.landing.t)}` : 'ingen tid i fila')}
        ${kpi(xc.best.type, num(xc.best.km, 1) + ' km', `XContest ${num(xc.best.points, 2)} p · Leonardo ${num(leo.best.points, 2)} p`)}
        ${kpi('Maks høyde', num(an.maxAlt) + ' moh', `+${num(an.maxAboveTakeoff)} m over start`)}
        ${kpi('Arbeidsstigning', an.avgThermalClimb != null ? num(an.avgThermalClimb, 1) + ' m/s' : '–', `${an.thermals.length} ${an.thermals.length === 1 ? 'gang' : 'ganger'} i termikk · ${num(an.thermalShare * 100)} % av tiden`)}
        ${kpi('Glidetall', an.avgGlideRatio ? num(an.avgGlideRatio, 1) + ' : 1' : '–', `median · ${num(an.glideKm, 0)} km glid`)}
        ${kpi('Vind (estimert)', an.wind ? `${num(an.wind.speed * 3.6)} km/t` : '–', an.wind ? `fra ${compass(an.wind.from)} (${num(an.wind.from)}°), beregnet fra ${an.wind.n} sirklinger` : 'trenger sirkling')}
      </section>
      ${comps.length ? `<section class="card companions"><div class="card-head flushhead"><h2>I lufta samtidig</h2><span class="sp"></span>
          ${otherStart ? `<label class="chk" title="Skjul piloter som tok av fra et annet startsted"><input type="checkbox" id="samestart" ${onlySame ? 'checked' : ''}> Bare samme startsted</label>` : ''}
          <label class="chk"><input type="checkbox" id="allc" ${shownComps().every((c) => c.on) ? 'checked' : ''}> Vis alle</label></div>
        <div class="comp-list">${comps.map((c, i) => `<label class="comp" style="--c:${c.color}" ${onlySame && !c.sameStart ? 'hidden' : ''}><input type="checkbox" data-c="${i}" ${c.on ? 'checked' : ''}><span class="sw"></span>
          <span><b>${esc(c.name)}</b>${c.club ? ` <span class="muted small">${esc(c.club)}</span>` : ''}<br><span class="muted small">${esc(c.f.gliderInFile || (wingById(c.f.wingId) || {}).name || '')} · ${fmtClock(c.points[0].t)}–${fmtClock(c.points[c.points.length - 1].t)}${c.overlap ? ` · nærmest ${km(c.minDist)}` : ' · ikke i lufta samtidig'}${c.overlap && c.isXC && c.sameWay ? ' · samme vei' : ''}${c.overlap && c.isXC && c.share >= 0.25 ? ` · nær deg ${num(c.share * 100)} % av tiden` : ''}${c.sameStart ? '' : ' · annet startsted'}</span></span>
          ${c.f.ext ? `<a class="small" href="#/tur/x-${esc(c.f.id.slice(3))}">Åpne</a> <a class="small" href="${esc(c.f.url)}" target="_blank" rel="noopener">↗</a>` : `<a class="small" href="#/tur/${c.f.id}">Åpne</a>`}</label>`).join('')}</div>
        ${comps.some((c) => c.capped) ? `<p class="muted small">Mange i lufta: de ${AUTO_MAX} som var nærmest deg, er slått på. Kryss av for flere.</p>` : ''}
        <p class="muted small">Turer samme dag som er delt med klubben eller offentlig, og piloter fra flightlog.org, i klubben eller på samme startsted (bare synlig for deg). Avspillingen følger klokka, så alle flyttes samtidig i 3D, på kartet og i grafen.
          <a href="#/dag/${f.date}${f.siteId ? '/' + f.siteId : ''}">Vis hele dagen fra første start til siste landing →</a></p></section>` : compsPending ? '<section class="card" id="compwait"><p class="muted small">Ser etter piloter i lufta samtidig …</p></section>' : ''}
      <section class="card flush viz">
        <div class="viz-tabs"><button class="tab active" data-v="3d">3D</button><button class="tab" data-v="map">Kart</button>
          <span class="sp"></span>
          <select id="follow" title="Kameraet og kartet følger valgt pilot under avspilling"><option value="">Fritt kamera</option><option value="main">Følg ${esc(isMine(f) ? 'meg' : f.pilot?.name || 'piloten')}</option>${followOpts(comps)}</select>
          <label class="chk" title="Når kameraet følger en pilot, går det sakte rundt piloten under avspilling"><input type="checkbox" id="orbit3" checked> Sving</label>
          <label class="chk"><input type="checkbox" id="curt" checked> Gardin</label>
          <label class="chk"><input type="checkbox" id="therm3" checked> Termikk</label>
          ${comps.length ? '<label class="chk" title="Navnelapper på de andre pilotene i 3D"><input type="checkbox" id="names3" checked> Navn</label>' : ''}
          <label class="chk" title="Stedsnavn fra Kartverket i 3D (bare Norge)"><input type="checkbox" id="places3" checked> Steder</label>
          <select id="col3" title="Farge på sporet"><option value="vario">Farge: stig/synk</option><option value="alt">Farge: høyde</option></select>
          <label class="chk" title="${esc(AS_NOTE)}"><input type="checkbox" id="asp"> Luftrom</label>
          <select id="exag" title="Overdriv høyden"><option value="1">Høyde 1×</option><option value="1.5">1,5×</option><option value="2">2×</option></select>
          <select id="tex"><option value="sat">Flyfoto</option><option value="topo">Topokart</option></select>
          <button class="btn sm" id="reset3d">Nullstill</button></div>
        <div class="viz-body"><div id="v3d" class="v3d"></div><div id="map" class="map" hidden></div>
          <div class="live" id="live"></div><div class="live-others" id="liveo"></div></div>
        <div class="player">
          <div class="player-ctl"><button class="btn sm" id="play">▶</button>
            <select id="spd"><option value="10">10×</option><option value="20" selected>20×</option><option value="60">60×</option><option value="150">150×</option><option value="400">400×</option></select></div>
          <canvas id="baro" class="baro"></canvas>
        </div>
        <div class="legend">
          <span><i class="ph-termikk"></i>Termikk ${fmtDur(sumSec(phaseSum('termikk')))}</span><span><i class="ph-soaring"></i>Soaring ${fmtDur(sumSec(phaseSum('soaring')))}</span>
          <span><i class="ph-glid"></i>Glid ${fmtDur(sumSec(phaseSum('glid')))}</span><span><i class="ph-att"></i>Sirkling uten løft ${fmtDur(sumSec(an.attempts))}</span>
          <span><i class="ground"></i>Bakken</span>${an.hasBaro ? `<span><i class="alt2"></i>${an.altSource === 'baro' ? 'GPS' : 'Baro'}-høyde</span>` : ''}
        </div>
      </section>

      <section class="card flush">
        <div class="card-head"><h2>Grafer</h2><span class="sp"></span>
          <label class="chk">Stig snittet over <select id="vwin"><option value="vario">10 s</option><option value="vario30">30 s</option><option value="vario60" selected>60 s</option></select></label></div>
        <canvas id="graphs" class="graphs"></canvas>
      </section>

      <div class="grid2">
        <section class="card"><h2>Debrief</h2>
          ${an.insights.length ? an.insights.map((x) => `<div class="insight ${x.tone}" data-t="${A + x.refs[0]}">
            <div class="ins-title">${esc(x.title)}</div><div class="ins-text">${esc(x.text)}</div>
            <div class="ins-stat">${esc(x.stat)}</div><button class="link small">Vis ${x.refs.length > 1 ? 'første av ' + x.refs.length : ''} i grafen</button></div>`).join('') : '<p class="muted">For lite sirkling til å si noe.</p>'}
          <p class="muted small">Termikk: sirkling i minst 40 sekunder, med minst én hel sving på 30 sekunder, og høyere ut enn inn. Soaring: rett fram uten å tape høyde. Glid: rett fram med høydetap.</p>
        </section>
        <section class="card"><h2>Distanse og poeng</h2>
          <dl class="facts">
            <dt>Rett linje start–landing</dt><dd>${km(an.straight)}</dd>
            <dt>Maks avstand fra start</dt><dd>${km(an.maxDistFromTakeoff)}</dd>
            <dt>Fri distanse (3 vendepunkter)</dt><dd><b>${km(xc.rows[0].km * 1000, 2)}</b></dd>
            <dt>Sporlengde</dt><dd>${km(an.trackLength)} · snitt ${an.avgSpeed ? num(an.avgSpeed * 3.6) + ' km/t' : '–'}</dd>
          </dl>
          <table class="tbl small scoretbl"><thead><tr><th>Type</th><th class="r">Distanse</th><th class="r">XContest</th><th class="r">Leonardo</th></tr></thead><tbody>
            ${xc.rows.map((x, i) => { const l = leo.rows[i]; return `<tr><td>${x.type}${x.closing != null ? `<div class="muted small">lukket innen ${num(x.closing, 2)} km</div>` : ''}</td><td class="r">${num(x.km, 2)} km</td>
              <td class="r ${x === xc.best ? 'best' : ''}">${num(x.points, 2)} <span class="muted">×${num(x.factor, 1)}</span></td><td class="r ${l === leo.best ? 'best' : ''}">${num(l.points, 2)} <span class="muted">×${num(l.factor, 2)}</span></td></tr>`; }).join('')}
          </tbody></table>
          <p class="muted small">Beregnet i nettleseren og omtrentlig. Leonardo-faktoren 1,5 for fri flyging stemmer med 88,39 p for denne turen der. Bruk <code>igc-xc-score</code> i en ekte løsning.</p>
        </section>
      </div>

      <div class="grid2">
        <section class="card flush"><div class="card-head"><h2>Tidslinje</h2><span class="sp"></span><span class="muted small">termikk ${an.thermals.length} · glid ${an.glides.length} · soaring ${phaseSum('soaring').length}</span></div>
          <div class="phasebar">${phaseBar}</div>
          <div class="scroll tall"><ol class="timeline">${an.phases.map((p) => phaseRow(p, A)).join('')}</ol></div>
        </section>
        <section class="card"><h2>Vind og vær</h2>
          ${an.wind ? `<p>Estimert fra hvordan sirklene drev: <b>${num(an.wind.speed * 3.6)} km/t fra ${compass(an.wind.from)}</b> (${num(an.wind.speed, 1)} m/s, ${num(an.wind.from)}°).</p>` : ''}
          <div class="scroll"><table class="tbl small"><thead><tr><th>Termikk</th><th>Tid</th><th class="r">Høyde</th><th class="r">Vind</th><th>Fra</th></tr></thead><tbody>
            ${an.thermals.filter((t) => t.wind).map((t) => `<tr data-t="${A + t.s}"><td>nr. ${t.no}</td><td>${fmtClock(t.startT)}</td><td class="r">${num((t.startAlt + t.endAlt) / 2)} m</td><td class="r">${num(t.wind.speed * 3.6)} km/t</td><td><span class="arrow-dir" style="transform:rotate(${t.wind.from + 180}deg)">↑</span> ${compass(t.wind.from)}</td></tr>`).join('')}
          </tbody></table></div>
          <div id="wx"><button class="btn sm" id="wxbtn">Hent modellvarsel for turen (Open-Meteo)</button>
            <p class="muted small">Henter timesvind fra værmodellen ved startstedet for dagen, i flere høyder, så du kan sammenligne med det du målte.</p></div>
        </section>
      </div>

      <div class="grid2">
        <section class="card"><h2>Høyde og stig</h2>
          <dl class="facts">
            <dt>Maks høyde GPS</dt><dd>${num(an.altSources.gps)} moh</dd>
            ${an.hasBaro ? `<dt>Maks høyde baro (standardatmosfære)</dt><dd>${num(an.altSources.baroISA)} moh</dd>` : ''}
            ${an.altSources.baroCal != null && f.baroOffset ? `<dt>Maks høyde baro, kalibrert</dt><dd>${num(an.altSources.baroCal)} moh <span class="muted">(${signed(f.baroOffset)} m mot startstedets ${num(an.takeoff.alt)} moh)</span></dd>` : ''}
            <dt>Bruk høyde fra</dt><dd><select id="alts"><option value="gps" ${an.altSource === 'gps' ? 'selected' : ''}>GPS</option>${an.hasBaro ? `<option value="baro" ${an.altSource === 'baro' ? 'selected' : ''}>Baro${f.baroOffset ? ' (kalibrert)' : ''}</option>` : ''}</select></dd>
            <dt>Lavest / høydegevinst</dt><dd>${num(an.minAlt)} moh / ${num(an.altGain)} m</dd>
            <dt>Maks stig / synk, 10 s</dt><dd>${num(an.maxClimb, 1)} / ${num(an.maxSink, 1)} m/s</dd>
            <dt>Maks stig / synk, 60 s</dt><dd>${num(an.maxClimb60, 1)} / ${num(an.maxSink60, 1)} m/s</dd>
            <dt>Toppfart over bakken</dt><dd>${num(an.maxSpeed * 3.6)} km/t</dd>
            <dt>Sirkling</dt><dd>${num(an.circlingShare * 100)} % av tiden, ${an.leftShare != null ? num(an.leftShare * 100) + ' % venstre' : ''}</dd>
            <dt>Startsted</dt><dd>${f.siteId ? `<a href="${esc(siteMain(f.siteId).url)}" target="_blank" rel="noopener">${esc(siteName(f.siteId))} ↗</a>` : '–'}</dd>
            <dt>Landing</dt><dd>${num(an.landing.lat, 5)}, ${num(an.landing.lon, 5)} <button class="link" id="geo">Finn stedsnavn</button></dd>
          </dl>
          <p class="muted small">Tjenestene viser ulik makshøyde fordi de bruker ulik kilde: flightlog.org bruker GPS (${num(an.altSources.gps)} m), andre bruker baro eller korrigerer den.</p>
        </section>
        ${f.ext ? extInfoCard(f) : ''}
      </div>
      ${pgCompareCard(f, an)}
      ${f.ext ? '' : logbookCard(f)}`;
    bindCommon(f, tr);

    // Synkronisert avspilling: 3D, kart, grafer og direkteverdier
    let cur = A, v3d = null, map = null, mapMarker = null, mapOthers = {}, playing = false, raf = 0, gone = false;
    const ac = new AbortController(); // stopper nedlasting av kartfliser når siden forlates
    const otherAlt = an.altSource === 'baro' ? (p) => p.gps : (p) => (p.baro != null ? p.baro + (f.baroOffset || 0) : null);
    // Avspillingen slutter når den siste av de viste pilotene har landet, ikke når hovedturen lander
    let late = null;
    const endT = () => comps.reduce((m, c) => c.on && c.points.length ? Math.max(m, c.points[c.points.length - 1].t) : m, an.points[an.landingIdx].t);
    const baroDefs = () => [
      { label: 'Høyde', height: 1, unit: 'm', phases: true, ground: true, series: [{ get: (p) => p.alt, color: '#12354A', width: 1.6 },
        // De andre pilotene tegnes etter klokka, så sporene deres fortsetter etter at hovedturen har landet
        ...comps.filter((c) => c.on).map((c) => ({ at: (t) => (atTime(c.points, t) || {}).alt, color: c.color, width: 1.1 })),
        ...(an.hasBaro && !comps.some((c) => c.on) ? [{ get: otherAlt, color: '#73AABD', width: 1, dash: [3, 3] }] : [])] },
    ];
    // tl: klokka når man drar forbi landingen, mens andre viste piloter fortsatt er i lufta
    const baro = Charts.panels($('#baro'), an, baroDefs(), { onHover: (i, tl) => setIdx(i, tl), tEnd: () => endT() });
    const graphDefs = (vk) => [
      { label: 'Stig (m/s)', height: 1, zero: true, series: [{ get: (p) => p[vk], color: '#B4380B', width: 1.2 }] },
      { label: 'Fart over bakken og nettoforflytning, snitt 60 s (km/t)', height: 1, minZero: true, series: [{ get: (p) => p.speed60 != null ? p.speed60 * 3.6 : null, color: '#12354A' }, { get: (p) => p.drift60 != null ? p.drift60 * 3.6 : null, color: '#F28B3D' }] },
      { label: 'Avstand fra start (km)', height: 0.8, minZero: true, series: [{ get: (p) => Analysis.dist(an.takeoff, p) / 1000, color: '#204F6D', width: 1.6 }] },
    ];
    const graphs = Charts.panels($('#graphs'), an, graphDefs('vario60'), { onHover: (i) => setIdx(i) });
    $('#vwin').onchange = (e) => graphs.setDefs(graphDefs(e.target.value));

    // Turen som vises, øverst i lista ved 3D-kartet, så et klikk følger den igjen. Egne turer samme dag havner under samme navn.
    const mainC = { f: { id: 'main' }, person: isMine(f) ? 'Meg' : null, name: isMine(f) ? 'Meg' : f.pilot?.name || 'Piloten', color: '#12354A',
      points: an.points.slice(A, an.landingIdx + 1) };
    // tl: klokka etter at hovedturen har landet, mens andre viste piloter fortsatt er i lufta. Hovedturen står da på landingen.
    function setIdx(i, tl) {
      cur = i; late = tl ?? null;
      const p = an.points[i], T = late ?? p.t;
      const g = v3d ? v3d.setIndex(i, T) : null;
      baro.setCursor(i, late); graphs.setCursor(i);
      if (mapMarker) mapMarker.setLatLng([p.lat, p.lon]);
      const fw = $('#follow').value;
      if (map && fw) { const q = fw === 'main' ? p : atTime((comps.find((c) => c.f.id === fw) || {}).points || [], T); if (q) keepInView(map, [q.lat, q.lon]); }
      const on = comps.filter((c) => c.on);
      const mainInfo = `<span>${num(p.alt)} m</span><span>${p.vario != null ? signed(p.vario, 1) + ' m/s' : ''}</span>`;
      $('#liveo').innerHTML = liveOthersHtml([...(on.length ? [{ c: mainC, q: p, info: mainInfo }] : []), ...on.map((c) => {
        const q = atTime(c.points, T);
        if (mapOthers[c.f.id]) { if (q) mapOthers[c.f.id].setLatLng([q.lat, q.lon]).setStyle({ opacity: 1, fillOpacity: 1 }); else mapOthers[c.f.id].setStyle({ opacity: 0, fillOpacity: 0 }); }
        return { c, q, info: q ? `<span>${num(q.alt)} m</span>${aglSpan(v3d, q)}<span class="${q.alt >= p.alt ? 'up' : 'dn'} far">${signed(q.alt - p.alt)} m</span><span>${q.vario != null ? signed(q.vario, 1) + ' m/s' : ''}</span><span class="far">${km(Analysis.dist(p, q))} unna</span>` : '<span class="muted">på bakken</span>' };
      })], fw, T);
      const ph = late == null ? an.phases.find((x) => A + x.s <= i && i <= A + x.e) : null;
      $('#live').innerHTML = `<div><b>${an.hasTime ? fmtClockS(T) : '–'}</b><span>${late != null ? 'landet' : ph ? PHASE_LABEL[ph.type].toLowerCase() : 'klokke'}</span></div>
        <div><b>${num(p.alt)} m</b><span>høyde</span></div>
        ${g ? (g.agl != null ? `<div><b>${num(g.agl)} m</b><span>over bakken</span></div>` : '<div title="Terrengdata mangler for dette punktet"><b>–</b><span>over bakken</span></div>') : ''}
        <div><b style="color:${p.vario > 0 ? '#ff7a59' : '#8ec5ff'}">${p.vario != null ? signed(p.vario, 1) : '–'}</b><span>m/s</span></div>
        <div><b>${p.speed != null ? num(p.speed * 3.6) : '–'}</b><span>km/t</span></div>
        <div><b>${km(Analysis.dist(an.takeoff, p))}</b><span>fra start</span></div>`;
    }
    async function build3d() {
      if (v3d) v3d.dispose();
      // Luftrommet hentes først. Er siden forlatt imens, finnes ikke bryterne lenger.
      const airspace = await airspaceFor(bboxOf(an.points));
      if (gone) return;
      const v = await View3D.create($('#v3d'), an, { signal: ac.signal, lite: LITE3D, texture: $('#tex').value, airspace, airspaceOn: $('#asp').checked, others: comps.filter((c) => c.on).map((c) => ({ id: c.f.id, name: c.name, color: c.color, points: c.points })) });
      // Siden er forlatt eller tegnet på nytt mens 3D ble bygget
      if (gone || !v) { v?.dispose(); return; }
      v3d = v;
      v3d.setFollow($('#follow').value); v3d.setOrbit?.($('#orbit3').checked); if ($('#names3')) v3d.setLabels($('#names3').checked); v3d.setPlaces($('#places3').checked);
      v3d.setExaggeration(+$('#exag').value); v3d.setCurtain($('#curt').checked); v3d.setThermals($('#therm3').checked); v3d.setColorMode($('#col3').value);
      setIdx(cur, late);
      const step = Math.max(1, Math.floor((an.landingIdx - A) / 600));
      const ground = [];
      for (let i = A; i <= an.landingIdx; i += step) ground.push([i, v3d.groundAt(an.points[i].lat, an.points[i].lon)]);
      baro.setGround(ground);
    }
    build3d();
    cleanup.push(() => { gone = true; ac.abort(); playing = false; cancelAnimationFrame(raf); v3d && v3d.dispose(); map && map.remove(); });
    setIdx(cur);

    $('#exag').onchange = (e) => v3d && v3d.setExaggeration(+e.target.value);
    $('#curt').onchange = (e) => v3d && v3d.setCurtain(e.target.checked);
    $('#therm3').onchange = (e) => v3d && v3d.setThermals(e.target.checked);
    $('#col3').onchange = (e) => v3d && v3d.setColorMode(e.target.value);
    $('#follow').onchange = (e) => { v3d && v3d.setFollow(e.target.value); setIdx(cur); };
    $('#orbit3').onchange = (e) => v3d && v3d.setOrbit(e.target.checked);
    $('#asp').onchange = (e) => v3d && v3d.setAirspace(e.target.checked);
    if ($('#names3')) $('#names3').onchange = (e) => v3d && v3d.setLabels(e.target.checked);
    $('#places3').onchange = (e) => v3d && v3d.setPlaces(e.target.checked);
    {
      const t0 = () => an.points[A].t, span = () => Math.max(1, endT() - t0()), now = () => late ?? an.points[cur].t;
      const hud = {
        pos: () => (now() - t0()) / span(),
        label: () => `${fmtClock(now())} · ${fmtDur(Math.max(0, (now() - t0()) / 1000))}`,
        seek: (fr) => {
          const T = t0() + fr * span(), landT = an.points[an.landingIdx].t;
          if (T > landT) return setIdx(an.landingIdx, T);
          let lo = A, hi = an.landingIdx;
          while (lo < hi) { const m = (lo + hi) >> 1; if (an.points[m].t < T) lo = m + 1; else hi = m; }
          setIdx(lo);
        },
      };
      $('.viz .viz-tabs').append(fullscreenButton($('.viz'), () => map && setTimeout(() => map.invalidateSize()), hud));
    }
    $('#liveo').addEventListener('click', (e) => {
      const d = e.target.closest('[data-follow]'); if (!d) return; const s = $('#follow');
      if (d.dataset.jump) { s.value = d.dataset.follow; s.onchange({ target: s }); const t = +d.dataset.jump; if (t < an.points[A].t || t > endT()) toast('Turen er utenfor tiden på denne turen'); else if (t > an.points[an.landingIdx].t) setIdx(an.landingIdx, t); else setIdx(firstIdxAt(an.points, t)); return; }
      s.value = s.value === d.dataset.follow ? '' : d.dataset.follow; s.onchange({ target: s });
    });
    $('#tex').onchange = build3d;
    $('#reset3d').onclick = () => v3d && v3d.resetView();
    $('#alts').onchange = async (e) => {
      if (f.ext) { toast('Høydekilden kan bare endres på dine egne turer'); e.target.value = an.altSource; return; }
      f.altSource = e.target.value; f.stats = summarize(Analysis.analyze(track, { altSource: f.altSource, baroOffset: f.baroOffset }));
      await Store.putFlight(f); route();
    };
    view.querySelectorAll('[data-t]').forEach((r) => r.addEventListener('click', () => {
      setIdx(+r.dataset.t);
      $('.viz').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    $$('.viz-tabs [data-v]').forEach((b) => b.onclick = () => {
      $$('.viz-tabs [data-v]').forEach((x) => x.classList.toggle('active', x === b));
      $('#v3d').hidden = b.dataset.v !== '3d'; $('#map').hidden = b.dataset.v !== 'map';
      if (b.dataset.v === 'map' && !map) { ({ map, mapMarker, mapOthers } = buildMap($('#map'), an, comps.filter((c) => c.on))); setIdx(cur); }
      if (map) map.invalidateSize();
    });
    $('#play').onclick = () => {
      playing = !playing; $('#play').textContent = playing ? '❚❚' : '▶';
      let last = performance.now();
      const tick = (now) => {
        if (!playing) return;
        const spd = +($('#spd') || {}).value; if (!spd) { playing = false; return; }
        const dt = (now - last) * spd; last = now;
        const end = endT(), landT = an.points[an.landingIdx].t;
        let i = cur; const target = (late ?? an.points[cur].t) + dt;
        while (i < an.landingIdx && an.points[i].t < target) i++;
        // Etter landingen går klokka videre så lenge en av de viste pilotene er i lufta
        if (i >= an.landingIdx && target > landT && end > landT) setIdx(an.landingIdx, Math.min(target, end)); else setIdx(i);
        if (i >= an.landingIdx && target >= end) { playing = false; $('#play').textContent = '▶'; return; }
        raf = requestAnimationFrame(tick);
      };
      if (cur >= an.landingIdx && (late ?? an.points[cur].t) >= endT()) { cur = A; late = null; }
      if (playing) raf = requestAnimationFrame(tick);
    };
    $('#geo').onclick = async () => {
      try {
        const u = `https://ws.geonorge.no/stedsnavn/v1/punkt?nord=${an.landing.lat}&ost=${an.landing.lon}&koordsys=4258&radius=1500&treffPerSide=3&utkoordsys=4258`;
        const j = await (await fetch(u)).json();
        const nm = (j.navn || [])[0];
        $('#geo').outerHTML = nm ? `<b>${esc(nm.stedsnavn[0].skrivemåte)}</b> <span class="muted">(${esc(nm.navneobjekttype)}, ${num(nm.meterFraPunkt)} m unna)</span>` : 'Fant ikke stedsnavn';
      } catch { toast('Kunne ikke hente stedsnavn'); }
    };
    $('#wxbtn').onclick = () => loadWeather(an, f);
    const refreshComps = () => {
      // «Følg» har bare pilotene som vises. Er den som ble fulgt, tatt bort, følger kameraet hovedturen.
      const fs = $('#follow'), fv = fs.value;
      const mainOpt = fs.querySelector('[value="main"]').outerHTML;
      fs.innerHTML = '<option value="">Fritt kamera</option>' + mainOpt + followOpts(comps);
      fs.value = !fv || fv === 'main' || comps.some((c) => c.on && c.f.id === fv) ? fv : 'main';
      baro.setDefs(baroDefs());
      if (map) { map.remove(); map = null; mapOthers = {}; if (!$('#map').hidden) { ({ map, mapMarker, mapOthers } = buildMap($('#map'), an, comps.filter((c) => c.on))); } }
      build3d(); setIdx(cur);
    };
    $$('[data-c]').forEach((el) => el.onchange = () => { comps[+el.dataset.c].on = el.checked; $('#allc').checked = shownComps().every((c) => c.on); refreshComps(); });
    const allc = $('#allc'); if (allc) allc.onchange = () => { comps.forEach((c, i) => { if (onlySame && !c.sameStart) return; c.on = allc.checked; $(`[data-c="${i}"]`).checked = allc.checked; }); refreshComps(); };
    const ss = $('#samestart');
    if (ss) ss.onchange = () => {
      onlySame = ss.checked;
      comps.forEach((c, i) => {
        const el = $(`[data-c="${i}"]`); el.closest('.comp').hidden = onlySame && !c.sameStart;
        if (onlySame && !c.sameStart && c.on) { c.on = false; el.checked = false; }
      });
      $('#allc').checked = shownComps().every((c) => c.on); refreshComps();
    };
  }

  // Lista til høyre i 3D: én rad per person. Har personen flere turer samme dag, står turene under navnet, og et klikk
  // på en tur følger den og hopper til avgangen. Et klikk på navnet følger turen som er i lufta (eller den første).
  // Høyde over bakken for en pilot i lufta, fra terrenget i 3D-kartet. Tom før kartet er bygget.
  const aglSpan = (v3d, q) => {
    const g = v3d ? v3d.groundAt(q.lat, q.lon) : null;
    return g != null && Number.isFinite(g) ? `<span class="agl" title="Høyde over bakken (above ground level)">${num(Math.max(0, q.alt - g))} m AGL</span>` : '';
  };
  // Valgene i «Følg»: bare pilotene som vises. Har en pilot flere turer, står avgangen bak navnet.
  function followOpts(comps) {
    const on = comps.filter((c) => c.on), n = {};
    on.forEach((c) => { n[c.name] = (n[c.name] || 0) + 1; });
    return on.map((c) => `<option value="${c.f.id}">Følg ${esc(c.name)}${n[c.name] > 1 ? ' · ' + fmtClock(c.points[0].t) : ''}</option>`).join('');
  }
  function liveOthersHtml(items, fw, t) {
    const groups = new Map();
    for (const it of items) { const k = it.c.person || it.c.name; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
    return [...groups.entries()].map(([name, l]) => {
      l.sort((a, b) => a.c.points[0].t - b.c.points[0].t);
      const act = l.find((x) => x.q) || l.find((x) => x.c.f.id === fw) || l[0], c = act.c;
      const head = `<div class="lo${l.some((x) => x.c.f.id === fw) ? ' following' : ''}" data-follow="${c.f.id}" title="Klikk for å følge" style="--c:${c.color}"><span class="sw"></span><b>${esc(name)}</b>${act.info}</div>`;
      if (l.length < 2) return head;
      return `<div class="lo-grp">${head}${l.map((x, i) => {
        const a = x.c.points[0].t, b = x.c.points[x.c.points.length - 1].t;
        return `<div class="lo-trip${x.c.f.id === fw ? ' on' : ''}${x.q ? ' air' : ''}" data-follow="${x.c.f.id}" data-jump="${a}" title="Følg turen og hopp til avgangen" style="--c:${x.c.color}">Tur ${i + 1} · ${fmtClock(a)}–${fmtClock(b)}${x.q ? ' · i lufta' : ''}</div>`;
      }).join('')}</div>`;
    }).join('');
  }
  const firstIdxAt = (points, t) => { let lo = 0, hi = points.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (points[m].t < t) lo = m + 1; else hi = m; } return lo; };

  // Andre turer samme dag (andre piloter, eller dine egne andre turer), med punkter klare for avspilling.
  const COMP_COLORS = ['#E4572E', '#7B2CBF', '#00A6A6', '#D4A017', '#2E86AB', '#C2185B'];
  // Hvem som skal vises automatisk i «I lufta samtidig»:
  //  - samme startsted: tok av innen 1,5 km fra din avgang
  //  - på en lokal tur (under 5 km fra start) vises alle fra samme startsted som var i lufta samtidig
  //  - på en distansetur vises de som fløy samme vei (minst 40 % så langt, retning innen ca. 45°),
  //    eller som var innen 3 km fra deg minst en firedel av tiden. Lokale turer og gagglen som dro
  //    en annen vei, ligger i lista, men er ikke valgt.
  function compScorer(an) {
    const t0 = an.takeoff;
    const far = (pts) => { let best = { d: 0, p: pts[0] }; for (let i = 0; i < pts.length; i += 10) { const d = Analysis.dist(t0, pts[i]); if (d > best.d) best = { d, p: pts[i] }; } return best; };
    const vec = (p) => [(p.lon - t0.lon) * Math.cos((t0.lat * Math.PI) / 180), p.lat - t0.lat];
    const mine = far(an.points.slice(an.takeoffIdx, an.landingIdx + 1)), myV = vec(mine.p);
    const isXC = mine.d >= 5000;
    return (points) => {
      const overlap = points[0].t <= an.landing.t && points[points.length - 1].t >= an.takeoff.t;
      let minDist = Infinity, near = 0, n = 0;
      for (let i = an.takeoffIdx; i <= an.landingIdx; i += 30) {
        n++;
        const q = atTime(points, an.points[i].t); if (!q) continue;
        const d = Analysis.dist(an.points[i], q);
        minDist = Math.min(minDist, d); if (d < 3000) near++;
      }
      const sameStart = Analysis.dist(t0, points[0]) < 1500;
      const theirs = far(points), v = vec(theirs.p);
      const cos = (myV[0] * v[0] + myV[1] * v[1]) / (Math.hypot(...myV) * Math.hypot(...v) || 1);
      const sameWay = isXC && theirs.d >= 0.4 * mine.d && cos > 0.7;
      const share = n ? near / n : 0;
      const auto = overlap && minDist < 30000 && (isXC ? sameWay || share >= 0.25 : true);
      return { overlap, minDist, sameStart, sameWay, share, auto, isXC };
    };
  }
  // Punktene i lufta for et spor, analysert én gang per side-økt. Sporene hentes parallelt (mapPool).
  const airCache = new Map();
  const anCache = new Map();
  const compsCache = new Map();
  const trimAirCache = () => { while (airCache.size > 400) airCache.delete(airCache.keys().next().value); };
  // De andre sporene trenger bare høyde, fart og stig (pointsOnly), ikke hele analysen
  const airOf = (name, text, opts) => {
    const a2 = Analysis.analyze(Parsers.parse(name, text), { ...opts, pointsOnly: true });
    return a2.hasTime ? a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1) : null;
  };
  function airPoints(key, load, opts) {
    if (!airCache.has(key)) {
      airCache.set(key, load().then((t) => (t ? airOf(t.name, t.text, opts) : null)).catch(() => { airCache.delete(key); return null; }));
      trimAirCache();
    }
    return airCache.get(key);
  }
  // Lar nettleseren tegne og svare mellom sporene når mange analyseres etter hverandre (høyst ~30 ms om gangen)
  let lastBreath = 0;
  const breathe = () => (performance.now() - lastBreath < 30 ? null : new Promise((r) => setTimeout(() => { lastBreath = performance.now(); r(); }, 0)));
  // Klubbspor fra flightlog.org: 20 i hver forespørsel, tre forespørsler om gangen, og hvert spor analysert én gang per side-økt
  const EXT_BATCH = 20;
  function extAirPoints(tripIds) {
    const todo = [...new Set(tripIds)].filter((id) => !airCache.has('x:' + id));
    const done = new Map();
    for (const id of todo) airCache.set('x:' + id, new Promise((r) => done.set(id, r)));
    const wanted = tripIds.map((id) => airCache.get('x:' + id));
    trimAirCache();
    const batches = [];
    for (let i = 0; i < todo.length; i += EXT_BATCH) batches.push(todo.slice(i, i + EXT_BATCH));
    mapPool(batches, 3, async (ids) => {
      let got = null;
      try { got = await Store.ext.tracks(ids); } catch { /* nettverksfeil: prøves igjen neste gang */ }
      for (const id of ids) {
        if (!got) { airCache.delete('x:' + id); done.get(id)(null); continue; }
        const kml = got.get(id);
        let pts = null;
        if (kml) try { pts = airOf(id + '.kml', kml, {}); } catch { /* ødelagt spor */ }
        done.get(id)(pts);
        await breathe();
      }
    });
    return Promise.all(wanted);
  }
  // Flightlog.org oppgir klokkeslettet i lokal tid uten sone. Forskyvningen til UTC leses av sporene som er hentet:
  // avgangen i sporet minus klokkeslettet lest som UTC, rundet til nærmeste kvarter (median, så enkeltturer ikke styrer).
  const flClock = (x) => (/^\d\d:\d\d$/.test(x.time || '') ? Date.parse(`${x.date}T${x.time}:00Z`) : null);
  function flOffset(list, pts) {
    const d = list.map((x) => { const p = pts.get(x.tripId), t = flClock(x); return p && t != null ? p[0].t - t : null; }).filter((v) => v != null).sort((a, b) => a - b);
    return d.length ? Math.round(d[d.length >> 1] / 900000) * 900000 : null;
  }
  async function mapPool(list, n, fn) {
    const res = new Array(list.length); let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; res[k] = await fn(list[k], k); } }));
    return res;
  }

  async function companions(f, an) {
    const score = compScorer(an);
    const same = (await Store.allFlights()).filter((x) => x.id !== f.id && x.track && x.date === f.date)
      .sort((a, b) => (a.start || 0) - (b.start || 0));
    const out = [];
    const extP = (isMine(f) || f.ext) ? Store.ext.flights({ date: f.date, all: '1' }).then((r) => r.flights.filter((x) => x.trackSaved)).catch(() => []) : Promise.resolve([]);
    const ownPts = await mapPool(same, 8, (o) => airPoints('o:' + o.id + ':' + (o.updatedAt || '') + ':' + (o.baroOffset || 0) + (o.altSource || ''),
      () => Store.getTrack(o.id), { altSource: o.altSource, baroOffset: o.baroOffset }));
    for (const [k, o] of same.entries()) {
      const points = ownPts[k];
      if (!points || !realFlight(points)) continue;
      const sc = score(points);
      out.push({ f: o, person: isMine(o) ? 'Meg' : null, name: isMine(o) ? (f.ext ? 'Meg' : `Meg (tur kl. ${o.start ? fmtClock(o.start) : '?'})`) : o.pilot?.name || 'Ukjent pilot', color: COMP_COLORS[out.length % COMP_COLORS.length], points, ...sc, on: sc.auto });
    }
    // Klubbpiloter fra flightlog.org samme dag (bare mine turer, bare synlige piloter med lagret spor)
    if (isMine(f) || f.ext) {
      const ext = (await extP).filter((x) => !(x.id === f.extId || same.some((o) => String(o.flightlog?.tripId) === x.tripId)));
      // Bare turer som kan ha vært i lufta samtidig, etter klokkeslettet og varigheten på flightlog.org (med 30 minutter
      // slingringsmonn). Først hentes turene som passer med nettleserens tidssone. Sporene deres gir den riktige forskyvningen,
      // og de andre turene sjekkes med den. Uten tid i sporene hentes alle, som før.
      const pts = new Map();
      const fetchPts = async (list) => { const r = await extAirPoints(list.map((x) => x.tripId)); list.forEach((x, i) => pts.set(x.tripId, r[i])); };
      const timed = an.hasTime && an.takeoff.t != null;
      const near = (x, off) => {
        const t = flClock(x); if (t == null) return true;
        const a = t + off, b = a + (x.durationSec || 3 * 3600) * 1000;
        return b >= an.takeoff.t - COMP_MARGIN && a <= an.landing.t + COMP_MARGIN;
      };
      // getTimezoneOffset er UTC minus lokal tid i minutter (−120 om sommeren i Norge): lokal 18:39 er 16:39 UTC
      const first = timed ? ext.filter((x) => near(x, new Date(`${f.date}T12:00:00`).getTimezoneOffset() * 60000)) : ext;
      await fetchPts(first);
      const off = timed ? flOffset(first, pts) : null;
      await fetchPts(ext.filter((x) => !pts.has(x.tripId) && (off == null || near(x, off))));
      const air = {};
      for (const x of ext) {
        const points = pts.get(x.tripId);
        if (!points) continue;
        const real = realFlight(points);
        air[x.tripId] = real ? [points[0].t, points[points.length - 1].t] : 0;
        if (!real) continue;
        const sc = score(points);
        out.push({ f: { id: x.id, gliderInFile: x.glider, pilot: { name: x.pilot }, ext: true, url: x.url }, name: x.pilot, club: x.club, color: COMP_COLORS[out.length % COMP_COLORS.length], points, ...sc, on: sc.auto });
      }
      rememberAirMany(air);
    }
    // Piloter som verken tok av fra samme startsted eller var innen 30 km fra deg mens du fløy, tas ikke med.
    // De fløy et annet sted i landet samme dag. Dine egne turer samme dag står alltid.
    for (let i = out.length - 1; i >= 0; i--) {
      const c = out[i];
      if (!c.person && !c.sameStart && !(c.overlap && c.minDist < 30000)) out.splice(i, 1);
    }
    // Samme tur logget to ganger (samme pilot, avgang og landing innen ett minutt) vises bare én gang
    for (let i = out.length - 1; i >= 0; i--) {
      const c = out[i], t0 = c.points[0].t, t1 = c.points[c.points.length - 1].t;
      if (out.some((d, j) => j < i && d.name === c.name && Math.abs(d.points[0].t - t0) < 60000 && Math.abs(d.points[d.points.length - 1].t - t1) < 60000)) out.splice(i, 1);
    }
    out.forEach((c, i) => { c.color = COMP_COLORS[i % COMP_COLORS.length]; });
    // Høyst AUTO_MAX velges automatisk (de som var nærmest deg lengst, deretter nærmest), så 3D og kartet holder seg
    // raske på dager med mange piloter. De andre står i lista og kan slås på.
    const auto = out.filter((c) => c.on).sort((a, b) => (b.sameStart ? 1 : 0) - (a.sameStart ? 1 : 0) || (b.share || 0) - (a.share || 0) || a.minDist - b.minDist);
    auto.slice(AUTO_MAX).forEach((c) => { c.on = false; c.capped = true; });
    return out;
  }
  const AUTO_MAX = 8;
  const COMP_MARGIN = 30 * 60000;
  // Lett 3D (grovt kart, lav oppløsning) for maskiner uten skjermkort. Slås på med localStorage «lite3d» = 1, brukes av nettlesertestene.
  const LITE3D = (() => { try { return localStorage.getItem('lite3d') === '1'; } catch { return false; } })();
  function atTime(points, t) {
    if (t == null || t < points[0].t || t > points[points.length - 1].t) return null;
    let lo = 0, hi = points.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (points[m].t < t) lo = m + 1; else hi = m; }
    return points[lo];
  }

  function phaseRow(p, A) {
    const t = p.thermal;
    let det = '';
    if (p.type === 'termikk') det = `<span><em>økning</em> ${signed(p.delta)} m</span><span><em>stig</em> ${num(t.avg, 1)} m/s</span><span><em>beste 30 s</em> ${num(t.best30, 1)}</span><span><em>svinger</em> ${num(t.turns, 0)} ${t.dir === 'V' ? '↺' : '↻'}</span><span><em>radius</em> ${num(t.radius || 0)} m</span>`;
    else if (p.type === 'forsøk') det = `<span><em>tapt</em> ${num(-p.delta)} m</span><span><em>svinger</em> ${num(t.turns, 0)} ${t.dir === 'V' ? '↺' : '↻'}</span>`;
    else if (p.type === 'glid') det = `<span><em>dist</em> ${km(p.dist)}</span><span><em>glid</em> ${p.ratio ? num(p.ratio, 1) + ':1' : '–'}</span><span><em>tapt</em> ${num(-p.delta)} m</span><span><em>fart</em> ${num(p.speed * 3.6)} km/t</span>`;
    else det = `<span><em>dist</em> ${km(p.dist)}</span><span><em>${p.delta >= 0 ? 'vunnet' : 'tapt'}</em> ${num(Math.abs(p.delta))} m</span><span><em>fart</em> ${num(p.speed * 3.6)} km/t</span>`;
    return `<li class="ph ph-${p.type === 'forsøk' ? 'att' : p.type}" data-t="${A + p.s}"><span class="ph-time">${fmtClock(p.startT)}</span>
      <div><div class="ph-title"><span class="ph-ico">${PHASE_ICON[p.type]}</span> ${PHASE_LABEL[p.type]}${t && p.type === 'termikk' ? ' ' + t.no : ''}<span class="ph-dur">${fmtDur(p.duration)}</span></div>
      <div class="ph-det">${det}</div></div></li>`;
  }

  // Modellvind for dagen ved startstedet (Open-Meteo, historisk varsel), i flere trykkflater.
  async function loadWeather(an, f) {
    const box = $('#wx');
    box.innerHTML = '<p class="muted">Henter …</p>';
    const levels = [['10m', 'Bakken (10 m)'], ['925hPa', '≈ 800 m'], ['850hPa', '≈ 1500 m'], ['700hPa', '≈ 3000 m']];
    const vars = levels.flatMap(([l]) => [`wind_speed_${l}`, `wind_direction_${l}`]).concat(['cloud_cover_low', 'temperature_2m']);
    const u = `https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=${an.takeoff.lat.toFixed(3)}&longitude=${an.takeoff.lon.toFixed(3)}&start_date=${f.date}&end_date=${f.date}&hourly=${vars.join(',')}&wind_speed_unit=ms&timezone=Europe%2FOslo`;
    try {
      const j = await (await fetch(u)).json();
      if (!j.hourly) throw new Error(j.reason || 'ingen data');
      const h0 = +fmtClock(an.takeoff.t).slice(0, 2), h1 = +fmtClock(an.landing.t).slice(0, 2);
      const hrs = j.hourly.time.map((t, i) => [t, i]).filter(([t]) => { const h = +t.slice(11, 13); return h >= h0 - 1 && h <= h1 + 1; });
      const cell = (l, i) => { const sp = j.hourly[`wind_speed_${l}`][i], dr = j.hourly[`wind_direction_${l}`][i];
        return sp == null ? '<td>–</td>' : `<td class="wxc" style="background:${windBg(sp)}"><span class="arrow-dir" style="transform:rotate(${dr + 180}deg)">↑</span> ${num(sp * 3.6)}</td>`; };
      box.innerHTML = `<div class="scroll"><table class="tbl small wx"><thead><tr><th>Høyde</th>${hrs.map(([t]) => `<th class="r">${t.slice(11, 13)}</th>`).join('')}</tr></thead><tbody>
        ${[...levels].reverse().map(([l, name]) => `<tr><td>${name}</td>${hrs.map(([, i]) => cell(l, i)).join('')}</tr>`).join('')}
        <tr><td>Lavt skydekke</td>${hrs.map(([, i]) => `<td class="r">${num(j.hourly.cloud_cover_low[i])} %</td>`).join('')}</tr>
        <tr><td>Temperatur</td>${hrs.map(([, i]) => `<td class="r">${num(j.hourly.temperature_2m[i])}°</td>`).join('')}</tr>
      </tbody></table></div><p class="muted small">km/t, pila viser hvor vinden blåser. Kilde: Open-Meteo, historisk varsel. En ekte versjon bør bruke MET (MEPS) og klubbens værstasjoner.</p>`;
    } catch (e) { box.innerHTML = `<p class="muted">Fikk ikke hentet varselet (${esc(e.message)}).</p>`; }
  }
  const windBg = (ms) => ms < 4 ? '#E6F4D7' : ms < 7 ? '#FFF1B8' : ms < 10 ? '#FDD9B5' : '#F6B3A8';


  function buildMap(el, an, others = []) {
    el.hidden = false;
    const map = L.map(el, { zoomControl: true });
    const topo = topoLayer().addTo(map), sat = satLayer();
    const pts = an.points.slice(an.takeoffIdx, an.landingIdx + 1);
    map.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lon])), { padding: [20, 20] });
    // Del sporet i biter med samme farge
    let seg = [], col = null;
    const layer = L.layerGroup().addTo(map);
    L.polyline(pts.map((p) => [p.lat, p.lon]), { color: '#12354A', weight: 6, opacity: 0.85 }).addTo(layer);
    pts.forEach((p, i) => {
      const c = View3D.colorFor(p.vario).getHexString();
      seg.push([p.lat, p.lon]);
      if ((c !== col && seg.length > 1) || i === pts.length - 1) {
        L.polyline(seg, { color: '#' + (col || c), weight: 3, opacity: 1 }).addTo(layer);
        seg = [[p.lat, p.lon]];
      }
      col = c;
    });
    const thermals = L.layerGroup().addTo(map);
    [...an.thermals].sort((a, b) => a.avg - b.avg).forEach((t) => thermalMarker({ ...t, top: t.endAlt }).addTo(thermals));
    const legend = climbLegend().addTo(map);
    map.on('overlayremove', (e) => { if (e.layer === thermals) legend.remove(); });
    map.on('overlayadd', (e) => { if (e.layer === thermals) legend.addTo(map); });
    const best = an.score.best;
    const xc = L.layerGroup().addTo(map);
    L.polyline(best.path.map((p) => [p.lat, p.lon]), { color: '#12354A', weight: 2, dashArray: '6 6' }).addTo(xc);
    best.path.forEach((p, i) => L.circleMarker([p.lat, p.lon], { radius: 5, color: '#12354A', fillColor: '#fff', fillOpacity: 1, weight: 2 }).bindTooltip(i === 0 ? 'Start' : i === best.path.length - 1 ? 'Mål' : 'Vendepunkt ' + i).addTo(xc));
    L.marker([an.takeoff.lat, an.takeoff.lon], { title: 'Start' }).addTo(map);
    const asLayer = L.layerGroup();
    airspaceFor(bboxOf(an.points)).then((fs) => airspaceLayer(fs).addTo(asLayer));
    L.control.layers({ [TOPO_LABEL]: topo, 'Flyfoto (Esri)': sat }, { Termikk: thermals, [best.type]: xc, Spor: layer, Luftrom: asLayer }).addTo(map);
    const mapOthers = {};
    const og = L.layerGroup().addTo(map);
    others.forEach((c) => {
      L.polyline(c.points.filter((_, i) => i % 3 === 0).map((p) => [p.lat, p.lon]), { color: c.color, weight: 2.5, opacity: 0.85 }).bindTooltip(c.name).addTo(og);
      mapOthers[c.f.id] = L.circleMarker([c.points[0].lat, c.points[0].lon], { radius: 6, color: '#fff', fillColor: c.color, fillOpacity: 1, weight: 2 }).bindTooltip(c.name, { permanent: true, direction: 'right', className: 'maplbl' }).addTo(og);
    });
    if (others.length) L.control.layers(null, { 'Andre piloter': og }, { position: 'bottomleft' }).addTo(map);
    const mapMarker = L.circleMarker([pts[0].lat, pts[0].lon], { radius: 7, color: '#12354A', fillColor: '#C8F238', fillOpacity: 1, weight: 2 }).addTo(map);
    return { map, mapMarker, mapOthers };
  }

  const durText = (sec) => `${Math.floor((sec || 0) / 3600)}:${String(Math.round(((sec || 0) % 3600) / 60)).padStart(2, '0')}`;
  const parseDur = (v) => { const m = String(v).trim().match(/^(\d{1,2})(?::(\d{1,2}))?$/); return m ? (+m[1] * 60 + +(m[2] || 0)) * 60 : null; };
  const timeText = (t) => (t ? new Date(t).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' }) : '');

  function logbookCard(f) {
    if (!isOwner(f)) {
      return `<section class="card"><h2>Loggbok</h2><p class="muted">Turen er delt av ${esc(f.sharedBy || f.pilot?.name || 'en annen pilot')} (${esc(VIS_TEXT[f.visibility] || f.visibility)}). Bare den som lastet den opp, kan endre eller slette den.</p>
        ${f.notes ? `<p>${esc(f.notes)}</p>` : ''}</section>`;
    }
    const manual = !f.track;
    const opt = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
    const sites = [['', 'Annet / ukjent'], ...SITE_IDS.map((id) => [id, siteName(id)])];
    const wl = [['', '–'], ...wings().filter((w) => w.active || w.id === f.wingId || ownOf(w) !== 'egen').map((w) => [w.id, `${w.name} (${w.category})`])];
    return `<section class="card"><div class="card-head"><h2>Loggbok</h2><span class="sp"></span>
        <span class="muted small">${f.updatedAt ? 'Sist endret ' + fmtDate(new Date(f.updatedAt).toISOString().slice(0, 10)) + ' ' + timeText(f.updatedAt) : ''}</span></div>
      <form class="fgrid" id="lb">
        <h3 class="wide fsec">Turen</h3>
        ${manual ? `
          <label>Dato<input type="date" name="date" required value="${esc(f.date)}"></label>
          <label>Starttid <span class="muted">(valgfri)</span><input type="time" name="startTime" value="${timeText(f.start)}"></label>
          <label>Flytid (t:mm)<input name="dur" required pattern="\\d{1,2}(:\\d{1,2})?" value="${durText(f.duration)}" title="F.eks. 1:25 eller 0:08"></label>
          <label>Antall starter<input type="number" name="starts" min="1" max="99" required value="${f.starts || 1}"></label>`
        : `<div class="wide ro">
            <span><b>Dato</b>${fmtDate(f.date)}</span><span><b>I lufta</b>${timeText(f.start)}–${f.start ? timeText(f.start + f.duration * 1000) : ''}</span>
            <span><b>Flytid</b>${fmtDur(f.duration)}</span><span><b>Starter</b>1</span>
            <span class="muted small">Dato, tid og flytid kommer fra sporet og kan ikke endres. Er sporet feil, slett turen og last opp på nytt, eller legg den inn manuelt.</span></div>`}
        <label>Gren<select name="category">${opt(Object.entries(CATS), f.category)}</select></label>
        <label>Hike &amp; fly<select name="hike">${opt([['', f.stats?.hike ? `Automatisk (${f.stats.hike.gain} m opp til fots)` : 'Automatisk fra sporet'], ['ja', 'Ja, gikk opp'], ['nei', 'Nei']], f.hike || '')}</select></label>
        <label>Vinge<select name="wingId">${opt(wl, f.wingId || '')}</select></label>
        <label>Startsted<select name="siteId">${opt(sites, f.siteId || '')}</select></label>
        <label>Landing<input name="landingName" value="${esc(f.landingName || '')}" placeholder="Hovedlanding"></label>
        <h3 class="wide fsec">Logg</h3>
        <label>Vind<input name="wind" value="${esc(f.wind || '')}"></label>
        <label>Vurdering<select name="rating">${[0, 1, 2, 3, 4, 5].map((r) => `<option value="${r}" ${r === +f.rating ? 'selected' : ''}>${r ? '★'.repeat(r) : '–'}</option>`).join('')}</select></label>
        <label>Synlighet<select name="visibility">${opt([['privat', 'Bare meg'], ['klubb', 'Klubben'], ['offentlig', 'Offentlig']], f.visibility)}</select></label>
        <label>Hendelse<select name="incident">${opt([['', 'Ingen'], ['Klapp', 'Klapp'], ['Reserve', 'Reserve'], ['Hard landing', 'Hard landing'], ['Annet', 'Annet']], f.incident || '')}</select></label>
        <label class="wide">Notat<textarea name="notes" rows="3">${esc(f.notes || '')}</textarea></label>
        <div class="wide"><button class="btn primary">Lagre endringer</button> <span class="muted small" id="lbmsg">Bilder og video kan legges ved her i en ekte versjon (R2).</span></div>
      </form></section>`;
  }
  function bindCommon(f, tr) {
    const lb = $('#lb');
    if (lb) lb.onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      if (!f.track) {
        const sec = parseDur(d.dur);
        if (sec == null) { $('#lbmsg').textContent = 'Skriv flytid som t:mm, f.eks. 1:25.'; return; }
        f.date = d.date; f.duration = sec; f.starts = Math.max(1, +d.starts || 1);
        f.start = d.startTime ? new Date(`${d.date}T${d.startTime}`).getTime() : null;
      }
      const before = { siteId: f.siteId };
      ['category', 'wingId', 'siteId', 'wind', 'visibility', 'incident', 'notes', 'hike'].forEach((k) => { f[k] = d[k]; });
      f.landingName = d.landingName || 'Hovedlanding';
      f.launchName = f.siteId ? siteMain(f.siteId).name : (f.launchName || 'Annet');
      f.rating = +d.rating; f.updatedAt = Date.now();
      const hadSite = !!before.siteId;
      await Store.putFlight(f);
      // Startsted valgt på en tur fra flightlog.org: gjelder alle turene uten startsted fra samme startsted der
      const fsid = f.flightlog?.startId;
      if (!hadSite && f.siteId && fsid) {
        const prefs = Store.LS.get('prefs', {});
        Store.LS.set('prefs', { ...prefs, flightlogSites: { ...(prefs.flightlogSites || {}), [fsid]: f.siteId } });
        const same = (await Store.allFlights()).filter((o) => o.id !== f.id && isMine(o) && !o.siteId && String(o.flightlog?.startId) === String(fsid));
        for (const o of same) { o.siteId = f.siteId; o.launchName = f.launchName; await Store.putFlight(o); }
        toast(same.length ? `Lagret. ${same.length} andre turer fra samme startsted på flightlog.org fikk det også.` : 'Endringene er lagret');
      } else toast('Endringene er lagret');
      route(); // tegn siden på nytt med de nye tallene
    };
    const del = $('#del');
    if (del) del.onclick = async () => { if (confirm('Slette turen?')) { await Store.deleteFlight(f.id); location.hash = '#/turer'; } };
    const dl = $('#dl'); if (dl) dl.onclick = () => download(tr.name, Parsers.encode(tr.text, tr.enc), 'application/octet-stream');
    const eb = $('#editbtn'); if (eb && lb) eb.onclick = () => { lb.scrollIntoView({ behavior: 'smooth', block: 'center' }); lb.querySelector('input, select').focus({ preventScroll: true }); };
  }

  // ---------- Dagsvisning: alle turer på en dag, spilt av med felles klokke ----------
  const ME_COLOR = '#9BD11E';
  async function dayTracks(date) {
    const list = (await Store.allFlights()).filter((x) => x.track && x.date === date).sort((a, b) => (a.start || 0) - (b.start || 0));
    const out = [];
    let k = 0;
    // Sporene hentes parallelt, og analysene får pauser imellom, så siden svarer mens de regnes ut
    const owns = await mapPool(list, 6, (o) => Store.getTrack(o.id).catch(() => null));
    for (const [i, o] of list.entries()) {
      const t2 = owns[i]; if (!t2) continue;
      await breathe();
      let a2;
      try { a2 = Analysis.analyze(Parsers.parse(t2.name, t2.text), { altSource: o.altSource, baroOffset: o.baroOffset, light: true }); } catch { continue; }
      if (!a2.hasTime) continue;
      const me = isMine(o);
      out.push({ f: o, me, name: me ? 'Meg' : (o.pilot?.name || 'Ukjent pilot'), color: me ? ME_COLOR : COMP_COLORS[k++ % COMP_COLORS.length],
        points: a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1), an: a2, on: true });
    }
    // Klubbpiloter fra flightlog.org samme dag, med lagret spor (bare synlig for den som hentet dem)
    let ext = [];
    try { ext = (await Store.ext.flights({ date })).flights.filter((x) => x.trackSaved); } catch { /* ingen klubbdata */ }
    ext = ext.filter((x) => !list.some((o) => String(o.flightlog?.tripId) === x.tripId));
    // Klubbsporene i samlede forespørsler (20 i hver, tre om gangen) i stedet for ett og ett
    const kmls = new Map(), batches = [];
    for (let i = 0; i < ext.length; i += EXT_BATCH) batches.push(ext.slice(i, i + EXT_BATCH).map((x) => x.tripId));
    await mapPool(batches, 3, async (ids) => { try { for (const [id, t] of await Store.ext.tracks(ids)) kmls.set(id, t); } catch { /* vises uten disse */ } });
    for (const x of ext) {
      const kml = kmls.get(x.tripId); if (!kml) continue;
      await breathe();
      let a2;
      try { a2 = Analysis.analyze(Parsers.parse(x.tripId + '.kml', kml), { light: true }); } catch { continue; }
      if (!a2.hasTime) continue;
      const points = a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1);
      const site = points.length ? nearest(LAUNCHES, points[0], 1500) : null;
      out.push({ f: { id: 'x-' + x.tripId, date, siteId: site ? site.site : null, launchName: x.takeoff || '', landingName: '', duration: x.durationSec, gliderInFile: x.glider, pilot: { name: x.pilot }, ext: true, url: x.url, stats: { score: { km: x.distanceKm || 0 } } },
        me: false, name: x.pilot, club: x.club, color: COMP_COLORS[k++ % COMP_COLORS.length], points, an: a2, on: true });
    }
    return out;
  }

  // Dager med spor: egne og delte turer, og klubbspor fra flightlog.org. Brukes til kalenderen og ← →.
  async function activityDays() {
    const mine = new Map(), club = new Map();
    for (const x of await Store.allFlights()) if (x.track) mine.set(x.date, (mine.get(x.date) || 0) + 1);
    try { (await Store.ext.days()).days.forEach(([d, n]) => club.set(d, n)); } catch { /* ingen klubbdata */ }
    return { mine, club, days: [...new Set([...mine.keys(), ...club.keys()])].sort() };
  }

  // Månedskalender der dager med turer er uthevet: egne turer sterkt, bare klubbturer svakere
  function calendarHtml(month, sel, act) {
    const [y, m] = month.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1)), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7, today = new Date().toISOString().slice(0, 10);
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<span></span>');
    for (let d = 1; d <= n; d++) {
      const iso = `${month}-${String(d).padStart(2, '0')}`, a = act.mine.get(iso) || 0, c = act.club.get(iso) || 0;
      const cls = [a ? 'mine' : c ? 'club' : '', iso === sel ? 'sel' : '', iso === today ? 'today' : ''].filter(Boolean).join(' ');
      const tip = [a ? `${a} egne` : '', c ? `${c} klubbturer` : ''].filter(Boolean).join(', ');
      cells.push(a || c ? `<a class="${cls}" href="#/dag/${iso}" title="${tip}">${d}</a>` : `<span class="${cls}">${d}</span>`);
    }
    const name = first.toLocaleDateString('nb-NO', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const inMonth = act.days.filter((d) => d.startsWith(month)).length;
    return `<div class="cal-head"><button class="btn sm ghost" data-cal="-1" title="Forrige måned">‹</button><b>${name}</b><button class="btn sm ghost" data-cal="1" title="Neste måned">›</button></div>
      <div class="cal-grid">${['ma', 'ti', 'on', 'to', 'fr', 'lø', 'sø'].map((x) => `<i>${x}</i>`).join('')}${cells.join('')}</div>
      <div class="cal-foot muted small"><span class="dot mine"></span>egne turer <span class="dot club"></span>klubbturer · ${inMonth} dager med turer
        <button class="btn sm ghost" data-calj="-1" title="Forrige måned med turer">«</button><button class="btn sm ghost" data-calj="1" title="Neste måned med turer">»</button></div>`;
  }
  function bindCalendar(date, act) {
    const btn = $('#dcal'), pop = $('#dcalpop'); if (!btn || !pop) return;
    let month = date.slice(0, 7);
    const shift = (mo, k) => { const [y, m] = mo.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7); };
    const draw = () => {
      pop.innerHTML = calendarHtml(month, date, act);
      pop.querySelectorAll('[data-cal]').forEach((b) => b.onclick = () => { month = shift(month, +b.dataset.cal); draw(); });
      pop.querySelectorAll('[data-calj]').forEach((b) => b.onclick = () => {
        const months = [...new Set(act.days.map((d) => d.slice(0, 7)))];
        const t = +b.dataset.calj > 0 ? months.find((x) => x > month) : months.filter((x) => x < month).pop();
        if (t) { month = t; draw(); } else toast('Ingen flere måneder med turer');
      });
    };
    btn.onclick = () => { pop.hidden = !pop.hidden; if (!pop.hidden) draw(); };
    const close = (e) => { if (!pop.isConnected) return document.removeEventListener('click', close, true); if (!pop.hidden && !pop.contains(e.target) && e.target !== btn) pop.hidden = true; };
    document.addEventListener('click', close, true);
  }

  async function pageDay(date, site) {
    const stale = pageToken();
    const act = await activityDays();
    if (stale()) return;
    const days = act.days;
    if (!date) {
      // Den siste dagen med spor, ellers i dag (klubbpilotene kan ha fløyet)
      date = days[days.length - 1] || new Date().toISOString().slice(0, 10);
      location.replace(`#/dag/${date}`); return;
    }
    let tracks = await dayTracks(date);
    if (stale()) return;
    // Utvalg i adressen: ?omr= (område), ?klubb= og ?pilot=. Klubb og pilot følger med til neste og forrige dag.
    const hp = new URLSearchParams(location.hash.split('?')[1] || '');
    tracks.forEach((c) => { if (c.me && !c.club) c.club = Store.me?.clubShort || ''; });
    // Områder: turer som tok av innen 40 km fra hverandre. Navnet er flystedet med flest turer i området.
    const areas = [];
    for (const c of [...tracks].sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0))) {
      const p0 = c.points[0];
      let a = areas.find((x) => Analysis.dist(x.at, p0) < 40000);
      if (!a) { a = { at: p0, list: [], id: `${p0.lat.toFixed(2)}_${p0.lon.toFixed(2)}` }; areas.push(a); }
      a.list.push(c); c.area = a.id;
    }
    areas.forEach((a) => {
      const n = {};
      a.list.forEach((c) => { const k = c.f.siteId ? siteName(c.f.siteId) : c.f.launchName || ''; if (k) n[k] = (n[k] || 0) + 1; });
      a.name = Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0] || 'Ukjent sted';
    });
    areas.sort((a, b) => b.list.length - a.list.length);
    // Standard: området der du fløy, ellers det med flest turer. «Alle» viser hele landet.
    const myArea = tracks.find((c) => c.me)?.area;
    let omr = hp.get('omr') || (areas.length > 1 ? myArea || areas[0].id : 'alle');
    if (omr !== 'alle' && !areas.some((a) => a.id === omr)) omr = 'alle';
    if (omr !== 'alle') tracks = tracks.filter((c) => c.area === omr);
    const clubs = [...new Set(tracks.map((c) => c.club).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nb'));
    const klubb = clubs.includes(hp.get('klubb')) ? hp.get('klubb') : '';
    if (klubb) tracks = tracks.filter((c) => c.club === klubb);
    const names = [...new Set(tracks.map((c) => c.name))].sort((a, b) => (a === 'Meg' ? -1 : b === 'Meg' ? 1 : a.localeCompare(b, 'nb')));
    const pilot = names.includes(hp.get('pilot')) ? hp.get('pilot') : '';
    if (pilot) tracks = tracks.filter((c) => c.name === pilot);
    const sites = [...new Set(tracks.map((c) => c.f.siteId).filter(Boolean))];
    if (site) tracks = tracks.filter((c) => c.f.siteId === site);
    const keep = new URLSearchParams([['klubb', klubb], ['pilot', pilot]].filter(([, v]) => v)).toString();
    const dayHref = (d) => `#/dag/${d}${keep ? '?' + keep : ''}`;
    const di = days.indexOf(date);
    const prev = days[di - 1], next = days[di + 1];
    const opt = (v, label, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(label)}</option>`;
    const filters = areas.length || clubs.length ? `<div class="actions dayfilt">
        ${areas.length > 1 ? `<select id="darea" title="Turer som tok av innen 40 km fra hverandre">${opt('alle', 'Alle områder', omr)}${areas.map((a) => opt(a.id, `${a.name} (${a.list.length})`, omr)).join('')}</select>` : ''}
        ${clubs.length ? `<select id="dclub">${opt('', 'Alle klubber', klubb)}${clubs.map((c) => opt(c, c, klubb)).join('')}</select>` : ''}
        <select id="dpilot">${opt('', 'Alle piloter', pilot)}${names.map((n) => opt(n, n, pilot)).join('')}</select></div>` : '';
    const nav = `<div class="actions">
        ${prev ? `<a class="btn" href="${dayHref(prev)}">← ${fmtDate(prev)}</a>` : ''}
        <span class="calwrap"><button class="btn" id="dcal" title="Kalender med dagene det er fløyet">📅 Kalender</button><div class="calpop card" id="dcalpop" hidden></div></span>
        <input type="date" id="ddate" value="${date}" max="${new Date().toISOString().slice(0, 10)}" title="Gå til dato">
        <select id="dsite"><option value="">Alle flysteder</option>${sites.map((s) => `<option value="${s}" ${s === site ? 'selected' : ''}>${esc(siteName(s))}</option>`).join('')}</select>
        ${next ? `<a class="btn" href="${dayHref(next)}">${fmtDate(next)} →</a>` : ''}</div>`;
    const title = `<header class="page-head"><div><div class="crumbs">Dagsvisning</div><h1>${fmtDate(date)}${site ? ' · ' + esc(siteName(site)) : ''}</h1></div>${nav}</header>${filters}`;
    // Nytt utvalg: område nullstiller flysted og pilot, klubb nullstiller pilot
    const bindFilters = () => {
      const go = (o) => {
        const q = new URLSearchParams(Object.entries({ omr, klubb, pilot, ...o }).filter(([, v]) => v));
        const keepSite = !('omr' in o) && site;
        location.hash = `#/dag/${date}${keepSite ? '/' + site : ''}${q.toString() ? '?' + q : ''}`;
      };
      const a = $('#darea'); if (a) a.onchange = () => go({ omr: a.value, pilot: '' });
      const c = $('#dclub'); if (c) c.onchange = () => go({ klubb: c.value, pilot: '' });
      const pl = $('#dpilot'); if (pl) pl.onchange = () => go({ pilot: pl.value });
      const s = $('#dsite'); if (s) s.onchange = () => { const q = new URLSearchParams([['omr', omr], ['klubb', klubb], ['pilot', pilot]].filter(([, v]) => v)).toString(); location.hash = `#/dag/${date}${s.value ? '/' + s.value : ''}${q ? '?' + q : ''}`; };
    };
    if (!tracks.length) {
      view.innerHTML = title + `<p>${klubb || pilot || site ? 'Ingen turer med spor med dette utvalget.' : 'Ingen turer med spor denne dagen. Dagene med turer er uthevet i kalenderen.'}</p>`;
      bindDayNav(date, act); bindFilters(); return;
    }

    const best = (fn) => tracks.reduce((b, c) => (fn(c) > fn(b) ? c : b), tracks[0]);
    const xcOf = (c) => c.f.stats?.score?.km || 0;
    const durOf = (c) => (c.points[c.points.length - 1].t - c.points[0].t) / 1000;
    const bx = best(xcOf), bd = best(durOf), ba = best((c) => c.an.maxAlt);
    const pilots = new Set(tracks.map((c) => (c.me ? 'me' : c.name)));
    view.innerHTML = title + `
      <section class="kpis">
        ${kpi('Piloter', num(pilots.size), `${tracks.length} turer med spor`)}
        ${kpi('Lengste XC', num(xcOf(bx), 1) + ' km', esc(bx.name))}
        ${kpi('Lengste tur', fmtDur(durOf(bd)), esc(bd.name))}
        ${kpi('Høyest', num(ba.an.maxAlt) + ' moh', esc(ba.name))}
      </section>
      <section class="card flush">
        <table class="tbl daytbl"><thead><tr><th><input type="checkbox" id="dall" checked></th><th>Pilot</th><th>Vinge</th><th>Flysted</th><th>I lufta</th><th class="r">Tid</th><th class="r">XC</th><th class="r">Maks</th><th></th></tr></thead><tbody>
        ${tracks.map((c, i) => `<tr><td><input type="checkbox" data-d="${i}" checked></td>
          <td><span class="sw" style="--c:${c.color}"></span> <b>${esc(c.name)}</b>${c.club ? ` <span class="muted small">${esc(c.club)}</span>` : ''}</td>
          <td>${esc((wingById(c.f.wingId) || {}).name || c.f.gliderInFile || '–')}</td>
          <td>${esc(c.f.siteId ? siteName(c.f.siteId) : c.f.launchName)} → ${esc(c.f.landingName)}</td>
          <td>${fmtClock(c.points[0].t)}–${fmtClock(c.points[c.points.length - 1].t)}</td>
          <td class="r">${fmtDur(durOf(c))}</td><td class="r">${xcOf(c) ? num(xcOf(c), 1) + ' km' : '–'}</td><td class="r">${num(c.an.maxAlt)} m</td>
          <td><a href="#/tur/${c.f.id}">Åpne</a></td></tr>`).join('')}
        </tbody></table></section>
      <section class="card flush viz">
        <div class="viz-tabs"><button class="tab active" data-v="3d">3D</button><button class="tab" data-v="map">Kart</button>
          <span class="sp"></span>
          <select id="follow" title="Kameraet og kartet følger valgt pilot under avspilling"><option value="">Fritt kamera</option>${tracks.map((c) => `<option value="${c.f.id}">Følg ${esc(c.name)}</option>`).join('')}</select>
          <label class="chk" title="Når kameraet følger en pilot, går det sakte rundt piloten under avspilling"><input type="checkbox" id="orbit3" checked> Sving</label>
          <label class="chk" title="Navnelapper på pilotene i 3D"><input type="checkbox" id="names3" checked> Navn</label>
          <label class="chk" title="Stedsnavn fra Kartverket i 3D (bare Norge)"><input type="checkbox" id="places3" checked> Steder</label>
          <label class="chk" title="${esc(AS_NOTE)}"><input type="checkbox" id="asp"> Luftrom</label>
          <select id="exag"><option value="1">Høyde 1×</option><option value="1.5">1,5×</option><option value="2">2×</option></select>
          <select id="tex"><option value="sat">Flyfoto</option><option value="topo">Topokart</option></select>
          <button class="btn sm" id="reset3d">Nullstill</button></div>
        <p class="muted small viz-note" id="area3d" hidden></p>
        <div class="viz-body"><div id="v3d" class="v3d"></div><div id="map" class="map" hidden></div>
          <div class="live" id="live"></div><div class="live-others" id="liveo"></div></div>
        <div class="player">
          <div class="player-ctl"><button class="btn sm" id="play">▶</button>
            <select id="spd"><option value="20">20×</option><option value="60" selected>60×</option><option value="150">150×</option><option value="400">400×</option><option value="1000">1000×</option></select></div>
          <canvas id="baro" class="baro"></canvas>
        </div>
        <p class="muted small pad2">Klokka går fra første start til siste landing. Lista til høyre er sortert etter høyde. Dra i grafen for å hoppe i tid.</p>
      </section>`;
    bindDayNav(date, act); bindFilters();

    // Felles klokke: et «spor» med ett punkt hvert 2. sekund
    const T0 = Math.min(...tracks.map((c) => c.points[0].t)), T1 = Math.max(...tracks.map((c) => c.points[c.points.length - 1].t));
    const lat0 = tracks[0].points[0].lat, lon0 = tracks[0].points[0].lon;
    const clockPts = [];
    for (let t = T0; t <= T1; t += 2000) clockPts.push({ t, lat: lat0, lon: lon0, alt: 0, vario: null });
    const clock = { points: clockPts, takeoffIdx: 0, landingIdx: clockPts.length - 1, hasTime: true, phases: [], thermals: [],
      takeoff: { lat: lat0, lon: lon0, alt: 0, t: T0 }, landing: { lat: lat0, lon: lon0, alt: 0, t: T1 } };

    let cur = 0, v3d = null, map = null, markers = {}, playing = false, raf = 0;
    const dayAc = new AbortController();
    const on = () => tracks.filter((c) => c.on);
    // 3D tegner ett terrengkart. Ligger turene langt fra hverandre (f.eks. i forskjellige land), blir det for grovt eller
    // for stort. Da viser 3D bare områdene innen 150 km fra ett område: der piloten du følger tok av, ellers ditt eget
    // eller det med flest turer. Følger du en pilot et annet sted, bygges 3D for det området. Kartet viser alle.
    const NEAR = 150000;
    const areaAt = (id) => areas.find((a) => a.id === id).at;
    const near = (c, id) => Analysis.dist(areaAt(c.area), areaAt(id)) <= NEAR;
    let focus = null; // området 3D viser, eller null når alle får plass
    function pickFocus() {
      const list = on(), ids = [...new Set(list.map((c) => c.area))];
      if (!ids.some((a) => ids.some((b) => Analysis.dist(areaAt(a), areaAt(b)) > 2 * NEAR))) return null;
      const fw = list.find((c) => c.f.id === $('#follow').value);
      if (fw) return focus && near(fw, focus) ? focus : fw.area;
      if (focus && list.some((c) => near(c, focus))) return focus;
      const mine = list.find((c) => c.me);
      return mine ? mine.area : areas.find((a) => ids.includes(a.id)).id;
    }
    const inFocus = () => (focus ? on().filter((c) => near(c, focus)) : on());
    // Klokka står ved den første avgangen blant pilotene i 3D, så terrenget bare dekker dem
    const clockFor = (list) => {
      const s = (list[0] || tracks[0]).points[0];
      return { ...clock, points: clockPts.map((q) => ({ ...q, lat: s.lat, lon: s.lon })) };
    };
    const defs = () => [{ label: 'Høyde', height: 1, unit: 'm', series: on().length ? on().map((c) => ({ get: (p) => (atTime(c.points, p.t) || {}).alt, color: c.color, width: c.me ? 1.8 : 1.2 })) : [{ get: () => null }] }];
    const baro = Charts.panels($('#baro'), clock, defs(), { onHover: (i) => setIdx(i) });

    function setIdx(i) {
      i = Math.max(0, Math.min(clockPts.length - 1, Number.isFinite(+i) ? Math.round(+i) : cur));
      cur = i;
      const t = clockPts[i].t;
      if (v3d) v3d.setIndex(i);
      baro.setCursor(i);
      const rows = on().map((c) => ({ c, q: atTime(c.points, t) }));
      rows.forEach(({ c, q }) => {
        const m = markers[c.f.id]; if (!m) return;
        if (q) m.setLatLng([q.lat, q.lon]).setStyle({ opacity: 1, fillOpacity: 1 }); else m.setStyle({ opacity: 0, fillOpacity: 0 });
      });
      const air = rows.filter((r) => r.q).sort((a, b) => b.q.alt - a.q.alt);
      const state = (c) => (t < c.points[0].t ? `starter ${fmtClock(c.points[0].t)}` : 'landet');
      $('#live').innerHTML = `<div><b>${fmtClockS(t)}</b><span>klokke</span></div><div><b>${air.length} av ${rows.length}</b><span>i lufta</span></div>`;
      const fw = $('#follow').value;
      if (map && fw) { const r = rows.find((x) => x.c.f.id === fw); if (r && r.q) keepInView(map, [r.q.lat, r.q.lon]); }
      $('#liveo').innerHTML = liveOthersHtml([...air, ...rows.filter((r) => !r.q)].map(({ c, q }) => ({ c, q,
        info: q ? `<span>${num(q.alt)} m</span>${aglSpan(v3d, q)}<span class="${q.vario > 0 ? 'up' : 'dn'}">${q.vario != null ? signed(q.vario, 1) + ' m/s' : ''}</span><span class="far">${km(Analysis.dist(c.points[0], q))} fra start</span>` : `<span class="muted">${state(c)}</span>` })), fw, t);
    }
    let buildAc = null;
    async function build3d() {
      // Et nytt bygg stopper det forrige, så bare ett 3D-kart lever
      buildAc?.abort();
      const ac = buildAc = new AbortController();
      dayAc.signal.addEventListener('abort', () => ac.abort(), { once: true });
      if (v3d) { v3d.dispose(); v3d = null; }
      focus = pickFocus();
      const shown = inFocus();
      $('#area3d').hidden = !focus;
      if (focus) $('#area3d').textContent = `Turene ligger langt fra hverandre, så 3D viser bare området rundt ${areas.find((a) => a.id === focus).name}. Velg en pilot for å se et annet sted. Kartet viser alle.`;
      // Luftrommet hentes først. Er dagen forlatt imens, finnes ikke bryterne lenger.
      const airspace = await airspaceFor(bboxOf(shown.flatMap((c) => c.points.filter((_, i) => i % 50 === 0))));
      if (ac.signal.aborted) return;
      const v = await View3D.create($('#v3d'), clockFor(shown), { signal: ac.signal, lite: LITE3D, texture: $('#tex').value, airspace, airspaceOn: $('#asp').checked, hideMain: true, others: shown.map((c) => ({ id: c.f.id, name: c.name, color: c.color, points: c.points })) });
      if (ac.signal.aborted || !v) { v?.dispose(); return; }
      v3d = v;
      v3d.setFollow($('#follow').value); v3d.setOrbit?.($('#orbit3').checked); if ($('#names3')) v3d.setLabels($('#names3').checked); v3d.setPlaces($('#places3').checked);
      v3d.setExaggeration(+$('#exag').value);
      setIdx(cur);
    }
    function buildMapDay() {
      $('#map').hidden = false;
      map = L.map('map');
      const topo = topoLayer().addTo(map), sat = satLayer();
      fitDayMap(!!$('#follow').value);
      markers = {};
      on().forEach((c) => {
        L.polyline(c.points.filter((_, i) => i % 3 === 0).map((p) => [p.lat, p.lon]), { color: c.color, weight: c.me ? 3.5 : 2.5, opacity: 0.9 }).addTo(map);
        markers[c.f.id] = L.circleMarker([c.points[0].lat, c.points[0].lon], { radius: 7, color: '#fff', fillColor: c.color, fillOpacity: 1, weight: 2 })
          .bindTooltip(c.name, { permanent: true, direction: 'right', className: 'maplbl' }).addTo(map);
      });
      const asLayer = L.layerGroup();
      airspaceFor(bboxOf(on().flatMap((c) => c.points.filter((_, i) => i % 50 === 0)))).then((fs) => airspaceLayer(fs).addTo(asLayer));
      L.control.layers({ [TOPO_LABEL]: topo, 'Flyfoto (Esri)': sat }, { Luftrom: asLayer }).addTo(map);
    }
    // Kartet viser alle. Ligger turene spredt og du følger en pilot, viser det området 3D viser.
    function fitDayMap(region) {
      const all = (region && focus ? inFocus() : on()).flatMap((c) => c.points.filter((_, i) => i % 20 === 0).map((p) => [p.lat, p.lon]));
      map.fitBounds(L.latLngBounds(all.length ? all : [[lat0, lon0]]), { padding: [20, 20] });
    }
    // Følg en pilot (id), eller ingen (''). Er piloten ikke i lufta nå, hopper klokka til avgangen (eller til jumpTo).
    // Tok piloten av utenfor området 3D viser, bygges 3D for området til piloten.
    function followPilot(id, jumpTo) {
      $('#follow').value = id;
      const c = id ? tracks.find((x) => x.f.id === id) : null;
      if (c && jumpTo == null) {
        const t = clockPts[cur].t;
        if (t < c.points[0].t || t > c.points[c.points.length - 1].t) jumpTo = c.points[0].t;
      }
      if (jumpTo != null) cur = firstIdxAt(clockPts, jumpTo);
      const moved = pickFocus() !== focus;
      if (moved) build3d(); else if (v3d) v3d.setFollow(id);
      // Kartet zoomer til området når det byttes, eller når det viser mye mer enn området (f.eks. hele verden)
      if (map && c && focus && (moved || map.distance(map.getBounds().getSouthWest(), map.getBounds().getNorthEast()) > 4 * NEAR)) fitDayMap(true);
      setIdx(cur);
    }
    build3d();
    setIdx(0);
    cleanup.push(() => { dayAc.abort(); playing = false; cancelAnimationFrame(raf); v3d && v3d.dispose(); map && map.remove(); });

    const refresh = () => {
      baro.setDefs(defs());
      build3d(); // velger også området 3D viser, som kartet bruker
      if (map) { map.remove(); map = null; markers = {}; if (!$('#map').hidden) buildMapDay(); }
    };
    $$('[data-d]').forEach((el) => el.onchange = () => { tracks[+el.dataset.d].on = el.checked; $('#dall').checked = tracks.every((c) => c.on); refresh(); });
    $('#dall').onchange = (e) => { tracks.forEach((c, i) => { c.on = e.target.checked; $(`[data-d="${i}"]`).checked = c.on; }); refresh(); };
    $('#exag').onchange = (e) => v3d && v3d.setExaggeration(+e.target.value);
    $('#tex').onchange = build3d;
    $('#reset3d').onclick = () => v3d && v3d.resetView();
    $('#follow').onchange = (e) => followPilot(e.target.value);
    $('#orbit3').onchange = (e) => v3d && v3d.setOrbit(e.target.checked);
    $('#asp').onchange = (e) => v3d && v3d.setAirspace(e.target.checked);
    if ($('#names3')) $('#names3').onchange = (e) => v3d && v3d.setLabels(e.target.checked);
    $('#places3').onchange = (e) => v3d && v3d.setPlaces(e.target.checked);
    $('.viz .viz-tabs').append(fullscreenButton($('.viz'), () => map && setTimeout(() => map.invalidateSize()), {
      pos: () => cur / Math.max(1, clockPts.length - 1),
      label: () => fmtClock(clockPts[cur].t),
      seek: (fr) => setIdx(fr * (clockPts.length - 1)),
    }));
    $('#liveo').addEventListener('click', (e) => {
      const d = e.target.closest('[data-follow]'); if (!d) return;
      if (d.dataset.jump) { followPilot(d.dataset.follow, +d.dataset.jump); return; }
      followPilot($('#follow').value === d.dataset.follow ? '' : d.dataset.follow);
    });
    $$('.viz-tabs [data-v]').forEach((b) => b.onclick = () => {
      $$('.viz-tabs [data-v]').forEach((x) => x.classList.toggle('active', x === b));
      $('#v3d').hidden = b.dataset.v !== '3d'; $('#map').hidden = b.dataset.v !== 'map';
      if (b.dataset.v === 'map' && !map) { buildMapDay(); setIdx(cur); }
      if (map) map.invalidateSize();
    });
    $('#play').onclick = () => {
      playing = !playing; $('#play').textContent = playing ? '❚❚' : '▶';
      let last = performance.now(), acc = 0;
      const tick = (now) => {
        if (!playing) return;
        const spd = +($('#spd') || {}).value; if (!spd) { playing = false; return; }
        acc += (now - last) * spd; last = now;
        const steps = Math.floor(acc / 2000);
        if (steps) { acc -= steps * 2000; setIdx(Math.min(clockPts.length - 1, cur + steps)); }
        if (cur >= clockPts.length - 1) { playing = false; $('#play').textContent = '▶'; return; }
        raf = requestAnimationFrame(tick);
      };
      if (cur >= clockPts.length - 1) cur = 0;
      if (playing) raf = requestAnimationFrame(tick);
    };
  }
  function bindDayNav(date, act) {
    if (act) bindCalendar(date, act);
    const s = $('#dsite'); if (s) s.onchange = () => { location.hash = `#/dag/${date}${s.value ? '/' + s.value : ''}`; };
    const d = $('#ddate'); if (d) d.onchange = () => { if (/^\d{4}-\d\d-\d\d$/.test(d.value)) location.hash = `#/dag/${d.value}`; };
  }

  // ---------- Klubb: statistikk for alle piloter ----------
  const shared = (f) => f.visibility && f.visibility !== 'privat';
  const pilotName = (f) => (isMine(f) ? (Store.LS.get('session')?.fullName || 'Meg') : f.pilot?.name || 'Ukjent');
  const pilotKey = (f) => (isMine(f) ? '__me' : f.pilot?.name || '?');
  const PERIODS = { '7': 'Siste 7 dager', '30': 'Siste 30 dager', season: 'Sesongen', all: 'Alt' };
  let clubState = { period: 'season', cat: '', site: '', pilot: '', sort: 'date', dir: -1, shown: 40 };

  // ---------- Medlemskap og piloter ----------
  const STATS_VIS = { privat: 'Bare meg', klubb: 'Klubben', alle: 'Alle som har tilgang til siden' };

  // Innmelding: vises på klubbsiden for den som ikke er medlem
  async function joinCard() {
    let c = { clubs: [], nlf: [], request: null };
    try { c = await Store.members.clubs(); } catch { return ''; }
    if (!c.clubs.length && !(c.nlf || []).length) return '';
    const rq = c.request && c.clubs.find((x) => x.id === c.request.club);
    const nlf = c.nlf || [];
    return `<section class="card"><h2>Bli med i en klubb</h2>
      ${rq ? `<p>Du har bedt om å bli med i <b>${esc(rq.name)}</b>. Eieren av siden må godkjenne det.</p><button class="btn sm" id="jcancel">Trekk forespørselen</button>`
        : `<p class="muted">Klubbmedlemmer ser turene som er delt med klubben. Eieren av siden godkjenner forespørselen.</p>
          ${c.clubs.length ? `<table class="tbl small"><tbody>${c.clubs.map((x) => `<tr><td>${x.logo ? `<img class="club-logo sm" src="/api/img/club/${x.id}?v=${x.logo}" alt="">` : ''}</td><td><b>${esc(x.name)}</b> <span class="muted">${esc(x.short)}${x.nlf ? ' · ' + esc(x.nlf.city) : ''}</span></td>
            <td class="r muted">${x.members} medlemmer</td><td class="r"><button class="btn sm" data-join="${esc(x.id)}">Be om å bli med</button></td></tr>`).join('')}</tbody></table>` : ''}
          ${nlf.length ? `<h3>Andre klubber i NLF</h3>
            <p class="muted small">Hang-, para- og speedgliderklubbene i Norges Luftsportforbund. Klubben legges til her når du ber om å bli med.</p>
            <div class="row-actions"><select id="nlfpick"><option value="">Velg klubb …</option>${nlf.map((x) => `<option value="${x.id}">${esc(x.name)} (${esc(x.short)}, ${esc(x.city)})</option>`).join('')}</select>
            <button class="btn sm" id="nlfjoin" disabled>Be om å bli med</button></div>` : ''}`}</section>`;
  }
  function bindJoin() {
    $$('[data-join]').forEach((b) => b.onclick = async () => { try { await Store.members.request(b.dataset.join); toast('Forespørselen er sendt'); route(); } catch (e) { toast(e.message); } });
    if ($('#jcancel')) $('#jcancel').onclick = async () => { try { await Store.members.cancel(); route(); } catch (e) { toast(e.message); } };
    if ($('#nlfpick')) {
      $('#nlfpick').onchange = (e) => { $('#nlfjoin').disabled = !e.target.value; };
      $('#nlfjoin').onclick = async () => { try { await Store.members.requestNlf(+$('#nlfpick').value); toast('Forespørselen er sendt'); route(); } catch (e) { toast(e.message); } };
    }
    if ($('#cleave')) $('#cleave').onclick = async () => {
      if (!confirm('Gå ut av klubben? Du ser ikke lenger turene som er delt med klubben, og må be om å bli med igjen.')) return;
      try { await Store.members.leave(); location.reload(); } catch (e) { toast(e.message); }
    };
  }

  // Eieren av siden: brukerne, forespørsler og klubber
  async function pageUsers() {
    if (!Store.me?.owner) { view.innerHTML = '<header class="page-head"><h1>Brukere</h1></header><p>Bare for eieren av siden.</p>'; return; }
    const [{ users }, { clubs }, access] = await Promise.all([Store.members.users(), Store.members.clubs(), Store.members.access()]);
    const opts = (sel) => `<option value="">Ingen klubb</option>${clubs.map((c) => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.short)} · ${esc(c.name)}</option>`).join('')}`;
    const cname = (id) => (clubs.find((c) => c.id === id) || {}).name || id;
    const reqs = users.filter((u) => u.request);
    view.innerHTML = `
      <header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger</a> › Brukere</h1></header>
      ${reqs.length ? `<section class="card"><h2>Forespørsler</h2><table class="tbl"><tbody>${reqs.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>vil bli med i ${esc(cname(u.request))}</td>
        <td class="muted">${new Date(u.requestAt).toLocaleDateString('nb-NO')}</td>
        <td class="r nowrap"><button class="btn sm primary" data-approve="${esc(u.id)}" data-club="${esc(u.request)}">Godkjenn</button> <button class="btn sm" data-reject="${esc(u.id)}">Avslå</button></td></tr>`).join('')}</tbody></table></section>` : ''}
      <section class="card flush" id="access"><div class="card-head pad"><h2>Tilgang</h2><span class="sp"></span><span class="muted small">${access.invites.length + access.listed.length} i tillegg til deg</span></div>
        <form id="grant" class="fgrid pad">
          <label>E-post (Google-konto)<input name="email" type="email" required maxlength="254" autocomplete="off"></label>
          <label>Navn<input name="fullname" required maxlength="80" autocomplete="off"></label>
          <label>Klubb<select name="club">${opts(null)}</select></label>
          <div class="wide row-actions"><span class="muted small">Personen logger inn med Google-kontoen for adressen. Adressen lagres ikke, bare navnet og en forkortet adresse.
            Står Google-innloggingen i testmodus, må adressen også legges inn som testbruker hos Google.</span><span class="sp"></span><button class="btn primary">Gi tilgang</button></div></form>
        ${access.invites.length || access.listed.length ? `<table class="tbl"><thead><tr><th>Navn</th><th>Adresse</th><th>Klubb</th><th>Status</th><th></th></tr></thead><tbody>
          ${access.invites.map((x) => `<tr><td>${esc(x.name)}</td><td class="muted">${esc(x.hint || '')}</td><td>${x.club ? esc(cname(x.club)) : '<span class="muted">–</span>'}</td>
            <td class="muted">${x.used ? 'Har logget inn' : 'Ikke logget inn ennå'} · gitt ${new Date(x.since).toLocaleDateString('nb-NO')}${x.onList ? '<br>Står også på lista i GitHub, så tilgangen varer til lista er fjernet' : ''}</td>
            <td class="r"><button class="btn sm" data-unaccess="${esc(x.id)}" data-name="${esc(x.name)}">Fjern tilgang</button></td></tr>`).join('')}
          ${access.listed.map((x) => `<tr><td>${esc(x.name)}</td><td class="muted">${esc(x.hint)}</td><td>${x.club ? esc(cname(x.club)) : '<span class="muted">–</span>'}</td>
            <td class="muted" colspan="2">Tilgangslisten i GitHub (endres med scripts/users.mjs)</td></tr>`).join('')}</tbody></table>` : ''}
        ${access.listed.length ? `<div class="row-actions pad"><span class="muted small">${access.listed.length === 1 ? 'Én adresse' : `${access.listed.length} adresser`} står på tilgangslisten i GitHub.
          Flytt dem inn i appen, så kan du endre og fjerne dem her. Etterpå kan secreten ALLOWED_USERS fjernes fra miljøet production.</span>
          <span class="sp"></span><button class="btn sm" id="importlist">Flytt til appen</button></div>` : ''}
      </section>
      <section class="card flush"><div class="card-head pad"><h2>Brukere</h2><span class="sp"></span><span class="muted small">${users.length} med tilgang som har logget inn</span></div>
        <table class="tbl"><thead><tr><th>Navn</th><th>Klubb</th><th>Første innlogging</th></tr></thead><tbody>${users.map((u) => `<tr><td>${esc(u.name)}${u.me ? ' <span class="muted">(deg)</span>' : ''}</td>
          <td><select class="sm" data-uclub="${esc(u.id)}">${opts(u.club)}</select></td><td class="muted">${u.since ? new Date(u.since).toLocaleDateString('nb-NO') : '–'}</td></tr>`).join('')}</tbody></table>
        <p class="muted small pad">Hvem som får logge inn, styres under Tilgang over. Her velger du klubben til dem som har logget inn.</p></section>
      <section class="card"><h2>Ny klubb</h2><form id="newclub" class="fgrid">
        <label>Id<input name="cid" required pattern="[a-z0-9-]{2,20}" placeholder="f.eks. klubba"></label>
        <label>Kortnavn<input name="cshort" required maxlength="12"></label><label class="wide">Navn<input name="cname" required maxlength="80"></label>
        <div class="wide row-actions"><span class="sp"></span><button class="btn primary">Opprett</button></div></form></section>`;
    const setClub = async (id, club) => { try { await Store.members.setClub(id, club); toast('Lagret'); pageUsers(); } catch (e) { toast(e.message); } };
    $$('[data-uclub]').forEach((s) => s.onchange = () => setClub(s.dataset.uclub, s.value || null));
    $$('[data-approve]').forEach((b) => b.onclick = () => setClub(b.dataset.approve, b.dataset.club));
    $$('[data-reject]').forEach((b) => b.onclick = async () => { try { await Store.members.reject(b.dataset.reject); pageUsers(); } catch (e) { toast(e.message); } });
    $('#grant').onsubmit = async (e) => {
      e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
      try { await Store.members.grant({ email: d.email, name: d.fullname, club: d.club || null }); toast(`${d.fullname} har fått tilgang`); pageUsers(); } catch (x) { toast(x.message); }
    };
    if ($('#importlist')) $('#importlist').onclick = async () => {
      try { const r = await Store.members.importList(); toast(r.moved === 1 ? 'Én adresse er flyttet inn i appen' : `${r.moved} adresser er flyttet inn i appen`); pageUsers(); } catch (x) { toast(x.message); }
    };
    $$('[data-unaccess]').forEach((b) => b.onclick = async () => {
      if (!confirm(`Fjerne tilgangen til ${b.dataset.name}? Turene og innstillingene blir liggende, men personen kan ikke logge inn, og API-tokenene til personen slettes.`)) return;
      try { await Store.members.revoke(b.dataset.unaccess); toast('Tilgangen er fjernet'); pageUsers(); } catch (x) { toast(x.message); }
    });
    $('#newclub').onsubmit = async (e) => {
      e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
      try { await Store.members.createClub({ id: d.cid, short: d.cshort, name: d.cname }); toast('Klubben er opprettet'); pageUsers(); } catch (x) { toast(x.message); }
    };
  }

  // Piloter som viser statistikken sin for deg
  async function pagePilots(id) {
    const stale = pageToken();
    if (id) return pagePilot(id);
    const { pilots } = await Store.members.pilots();
    if (stale()) return;
    view.innerHTML = `
      <header class="page-head"><div><h1>Piloter</h1><div class="muted">Pilotene som viser statistikken sin for deg</div></div>
        ${Store.me?.owner ? `<div class="actions"><input type="search" id="xpq" placeholder="Finn klubbpilot" aria-label="Finn klubbpilot" autocomplete="off"><a class="btn sm" href="#/klubbpiloter">Alle klubbpiloter</a></div>` : ''}</header>
      <div id="xpres"></div>
      <section class="card flush"><div class="hscroll" id="plist"></div>
        <p class="muted small pad">Hver pilot velger selv hvem som ser statistikken, under Innstillinger › Pilotprofil. Statistikken teller alle turene, også private, men selve turene vises bare slik piloten har delt dem.</p></section>`;
    $('#plist').innerHTML = pilots.length ? `<table class="tbl"><thead><tr><th></th><th>Pilot</th><th>Klubb</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th><th class="r">Lengste</th><th>Siste tur</th></tr></thead><tbody>
      ${pilots.map((p) => `<tr data-href="#/piloter/${encodeURIComponent(p.id)}" class="${p.me ? 'mine' : ''}"><td class="avcell">${avatarHtml(p.id, p.avatar, p.name, 'sm')}</td>
        <td><b>${esc(p.name)}</b>${p.me ? ` <span class="muted small">(${esc(STATS_VIS[p.statsVis])})</span>` : ''}</td><td>${esc(p.club || '–')}</td>
        <td class="r">${p.n}</td><td class="r">${hours(p.sec)}</td><td class="r">${num(p.km, 0)}</td><td class="r">${p.best ? num(p.best, 1) + ' km' : '–'}</td>
        <td class="nowrap">${p.last ? fmtDate(p.last) : '–'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted pad">Ingen piloter viser statistikken sin ennå.</p>';
    // Søk blant klubbpilotene, så en pilot kan åpnes uten å gå via Klubb. Lista hentes først når du skriver.
    if (!$('#xpq')) return;
    let ext = null;
    $('#xpq').oninput = async (e) => {
      const v = e.target.value.trim().toLowerCase(), box = $('#xpres');
      if (!v) { box.innerHTML = ''; return; }
      ext = ext || Store.ext.pilots('').then((r) => r.pilots).catch(() => { ext = null; return []; }); // prøv igjen ved neste tegn
      const all = await ext;
      if (stale() || $('#xpq').value.trim().toLowerCase() !== v) return; // du har skrevet mer imens
      const hits = all.filter((p) => [p.name, ...p.aliases.map((a) => a.name)].join(' ').toLowerCase().includes(v)).sort((a, b) => b.n - a.n);
      box.innerHTML = `<section class="card flush">${hits.length ? `<div class="hscroll"><table class="tbl small"><thead><tr><th>Klubbpilot</th><th>Klubb</th><th class="r">Turer</th><th class="r">Timer</th><th>Siste tur</th></tr></thead><tbody>
        ${hits.slice(0, 20).map((p) => `<tr><td><a href="#/klubbpiloter/${esc(p.id)}">${esc(p.name)}</a></td><td>${p.club ? `<span title="${esc(p.club.name || '')}">${esc(p.club.short)}</span>` : ''}</td><td class="r">${num(p.n)}</td><td class="r">${hours(p.sec)}</td><td class="nowrap">${extDate(p.last)}</td></tr>`).join('')}</tbody></table></div>
        ${hits.length > 20 ? `<p class="muted small pad">Og ${num(hits.length - 20)} til. Skriv mer av navnet.</p>` : ''}` : '<p class="muted pad">Ingen klubbpiloter med det navnet.</p>'}</section>`;
    };
  }
  async function pagePilot(id) {
    let d;
    try { d = await Store.members.pilot(decodeURIComponent(id)); } catch { view.innerHTML = '<header class="page-head"><h1>Pilot</h1></header><p>Finnes ikke, eller statistikken er ikke synlig for deg.</p>'; return; }
    const { pilot: p, stats: s } = d;
    const rat = ratingsLine(p.ratings);
    view.innerHTML = `
      <header class="page-head"><div class="club-id">${avatarHtml(p.id, p.avatar, p.name, 'lg')}<div><div class="crumbs"><a href="#/piloter">Piloter</a>${p.club ? ' · ' + esc(p.club) : ''}</div>
        <h1>${esc(p.name)}</h1>${rat ? `<div class="muted">${esc(rat)}</div>` : ''}</div></div></header>
      ${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
      <section class="kpis">
        ${kpi('Turer', num(s.n), s.last ? 'siste ' + fmtDate(s.last) : '')}
        ${kpi('Flytid', hours(s.sec) + ' t', '')}
        ${kpi('XC totalt', num(s.km, 0) + ' km', '')}
        ${kpi('Lengste tur', s.best ? num(s.best, 1) + ' km' : '–', '')}
      </section>
      <div class="grid2">
        <section class="card flush"><h2 class="pad">Per år</h2><div id="pyears"></div></section>
        <section class="card flush"><h2 class="pad">Mest brukte startsteder</h2><div id="psites"></div></section>
      </div>`;
    $('#pyears').innerHTML = `<table class="tbl small"><thead><tr><th>År</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th><th class="r">Lengste</th></tr></thead><tbody>
      ${s.years.map((y) => `<tr><td>${esc(y.year)}</td><td class="r">${y.n}</td><td class="r">${hours(y.sec)}</td><td class="r">${num(y.km, 0)}</td><td class="r">${y.best ? num(y.best, 1) : '–'}</td></tr>`).join('')}</tbody></table>`;
    $('#psites').innerHTML = `<table class="tbl small"><tbody>${s.sites.map((x) => `<tr><td>${esc(x.name)}</td><td class="r">${x.n} turer</td></tr>`).join('') || '<tr><td class="muted">Ingen</td></tr>'}</tbody></table>`;
  }

  // Medlemmer som viser profilen for klubben, og (for den som driver siden) navn, kortnavn og logo
  function clubMembersCard(cl) {
    if (!cl.club) return '';
    const rat = ratingsLine;
    const rows = cl.members.filter((m) => m.pub || m.me);
    return `<section class="card flush"><div class="card-head pad"><h2>Medlemmer</h2><span class="sp"></span>
        ${cl.canEdit ? '<button class="btn sm" id="cedit">Endre klubben</button> ' : ''}<button class="btn sm ghost" id="cleave">Gå ut av klubben</button></div>
      ${cl.canEdit ? `<form id="cform" class="fgrid pad" hidden>
        <label>Navn<input name="clubname" maxlength="80" required value="${esc(cl.club.name)}"></label>
        <label>Kortnavn<input name="short" maxlength="12" required value="${esc(cl.club.short)}"></label>
        <div class="wide row-actions"><label class="btn sm">Velg logo<input type="file" id="clogo" accept="image/jpeg,image/png,image/webp" hidden></label>
          ${cl.club.logo ? '<button type="button" class="btn sm ghost" id="clogodel">Fjern logoen</button>' : ''}
          <label class="btn sm">Logo for mørkt tema<input type="file" id="clogodark" accept="image/jpeg,image/png,image/webp" hidden></label>
          ${cl.club.logoDark ? '<button type="button" class="btn sm ghost" id="clogodarkdel">Fjern logoen for mørkt tema</button>' : ''}<span class="sp"></span>
          <button class="btn primary sm">Lagre</button></div>
        <p class="wide muted small">Logoen for mørkt tema er valgfri. Uten den lager siden en selv av den vanlige: hvit bakgrunn blir gjennomsiktig, og mørk skrift og mørke ringer blir lyse. Last opp en egen hvis resultatet ikke blir bra.</p></form>` : ''}
      <table class="tbl small"><thead><tr><th></th><th>Pilot</th><th>Sertifikater</th><th>Om</th></tr></thead><tbody>
        ${rows.map((m) => `<tr class="${m.me ? 'mine' : ''}"><td class="avcell">${avatarHtml(m.id, m.avatar, m.name, 'sm')}</td><td>${esc(m.name)}${m.me && !m.pub ? ' <span class="muted">(bare synlig for deg)</span>' : ''}</td>
          <td>${esc(rat(m.ratings)) || '<span class="muted">–</span>'}</td><td class="muted">${esc(m.bio)}</td></tr>`).join('')}
      </tbody></table>
      <p class="muted small pad">${cl.members.length} medlemmer. Bare de som viser profilen for klubben, står her (Innstillinger › Pilotprofil).</p></section>`;
  }
  function bindClubEdit(cl) {
    if (!cl.canEdit || !$('#cform')) return;
    $('#cedit').onclick = () => { $('#cform').hidden = !$('#cform').hidden; };
    $('#cform').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      try { await Store.club.save({ name: d.clubname, short: d.short }); Store.me.clubShort = d.short.trim(); $('#me-sso').textContent = Store.me.clubShort + ' · via ' + Store.me.provider; toast('Klubben er lagret'); route(); } catch (x) { toast(x.message); }
    };
    $('#clogo').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { await Store.club.logo(await shrinkImage(f, 200, false)); toast('Logoen er lagret'); route(); } catch (x) { toast(x.message); }
    };
    if ($('#clogodel')) $('#clogodel').onclick = async () => { try { await Store.club.removeLogo(); route(); } catch (x) { toast(x.message); } };
    $('#clogodark').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { await Store.club.logoDark(await shrinkImage(f, 200, false)); toast('Logoen for mørkt tema er lagret'); route(); } catch (x) { toast(x.message); }
    };
    if ($('#clogodarkdel')) $('#clogodarkdel').onclick = async () => { try { await Store.club.removeLogoDark(); route(); } catch (x) { toast(x.message); } };
  }

  // Klubblogoen: den vanlige i lyst tema og logoen for mørkt tema i mørkt tema. Uten den siste lager autoDarkLogos en
  // i nettleseren (logodark.js). Til den er klar, eller hvis det ikke går, vises den vanlige på en lys flate (styles.css).
  const clubLogo = (c) => (c?.logo ? `<img class="club-logo logo-light${c.logoDark ? ' has-dark' : ''}" src="/api/img/club/${esc(c.id)}?v=${+c.logo}" alt="">` : '')
    + (c?.logoDark ? `<img class="club-logo logo-dark" src="/api/img/club/${esc(c.id)}/dark?v=${+c.logoDark}" alt="">` : '');
  const darkLogos = new Map(); // adressen til den vanlige logoen → løfte om en blob-adresse (eller null)
  async function makeDarkLogo(src) {
    const r = await fetch(src);
    if (!r.ok) return null;
    const bmp = await createImageBitmap(await r.blob());
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    const im = g.getImageData(0, 0, c.width, c.height);
    if (!window.LogoDark.darken(im.data, c.width, c.height)) return null;
    g.putImageData(im, 0, 0);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    return blob ? URL.createObjectURL(blob) : null;
  }
  function autoDarkLogos() {
    for (const img of $$('img.club-logo.logo-light:not(.has-dark)')) {
      const src = img.getAttribute('src');
      if (!darkLogos.has(src)) darkLogos.set(src, makeDarkLogo(src).catch(() => null));
      darkLogos.get(src).then((url) => {
        if (!url || !img.isConnected || img.classList.contains('has-dark')) return;
        const dark = document.createElement('img');
        dark.className = 'club-logo logo-dark auto'; dark.alt = ''; dark.src = url;
        img.after(dark); img.classList.add('has-dark');
      });
    }
  }
  // Toppen av Klubb: logo, navn og opplysninger fra NLF, med valgene til høyre
  const clubHead = (cl, actions) => `<header class="page-head"><div class="club-id">${clubLogo(cl.club)}
        <div><div class="crumbs">Klubb${cl.club ? ' · ' + esc(cl.club.short) : ''}</div><h1>${esc(cl.club?.name || 'Klubb')}</h1>
          ${cl.club?.nlf ? `<div class="muted small">${esc(cl.club.nlf.city)}${cl.club.nlf.training ? ' · har opplæring' : ''}${cl.club.nlf.web ? ` · <a href="${esc(cl.club.nlf.web)}" target="_blank" rel="noopener">Nettsiden</a>` : ''} · <a href="https://klubber.nlf.no/klubber/HPS" target="_blank" rel="noopener">NLF</a></div>` : ''}</div></div>
        <div class="actions">${actions}</div></header>`;
  // Valget mellom delte turer i Flylogg og klubbpilotene fra flightlog.org. Vises bare for den som har hentet klubbpiloter.
  const clubSrcSeg = (src) => `<div class="seg" role="group" aria-label="Turene som vises">${[['fl', 'Delte turer'], ['x', 'Klubbpiloter']]
    .map(([k, t]) => `<button type="button" data-csrc="${k}" class="${k === src ? 'on' : ''}" aria-pressed="${k === src}">${t}</button>`).join('')}</div>`;
  const bindClubSrc = () => $$('[data-csrc]').forEach((b) => b.onclick = () => {
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: b.dataset.csrc === 'x' ? 'x' : 'fl' }); route();
  });
  // Kjente flysteder (fra HPGT og dine egne) som små grå prikker på klubbkartet, med lenke til flystedet
  function addKnownSites(map) {
    const seen = new Set();
    for (const s of LAUNCHES) {
      if (seen.has(s.site)) continue;
      seen.add(s.site);
      const m = siteMain(s.site);
      if (!m || m.lat == null) continue;
      L.circleMarker([m.lat, m.lon], { radius: 3.5, color: '#5D717E', weight: 1, fillColor: '#B4C2CB', fillOpacity: 0.9 })
        .bindTooltip(esc(m.siteName || m.name || '')).on('click', () => { location.hash = '#/flysted/' + encodeURIComponent(s.site); }).addTo(map);
    }
  }

  // Klubb med klubbpilotene fra flightlog.org: tallene for én klubb og ett år, bare for den som har hentet pilotene.
  // Turene derfra har ikke XC-poeng eller høyde, så topplistene bygger på timer, turer og distanse.
  // Klubbkartet tilpasses startstedene og kan vises i fullskjerm. Er kartet ikke flyttet, tilpasses det på nytt når
  // størrelsen endres, så startstedene fyller skjermen. Musehjulet zoomer med Ctrl (⌘) eller i fullskjerm, som på de andre kartene.
  function clubMapFit(map, pts) {
    let fitted = null;
    const fit = () => {
      if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [25, 25], maxZoom: 10, animate: false }); else map.setView([68.6, 16.5], 8, { animate: false });
      fitted = { c: map.getCenter(), z: map.getZoom() };
    };
    fit();
    const box = $('#cmapbox');
    box.append(fullscreenButton(box, () => setTimeout(() => {
      const same = fitted && map.getZoom() === fitted.z && map.project(map.getCenter()).distanceTo(map.project(fitted.c)) < 3;
      map.invalidateSize({ animate: false });
      if (same) fit();
    })));
    cleanup.push(() => map.remove());
  }

  async function pageClubExt(cl, join, xclubs, yearArg, stale) {
    const prefs = Store.LS.get('prefs', {});
    const mine = cl.club?.nlf?.id ? xclubs.find((c) => c.nlf === cl.club.nlf.id) : null;
    const x = xclubs.find((c) => String(c.id) === String(prefs.extClub || '')) || mine || xclubs[0];
    view.innerHTML = '<section class="card"><p class="muted">Henter klubbpilotene …</p></section>';
    const get = (y) => Promise.all([Store.ext.pilots(x.id, { stats: '1', year: y }),
      Store.ext.flights({ club: x.id, from: y + '-00-00', to: y + '-12-31', limit: '20000' }), Store.ext.siteStats({ club: x.id, year: y })]);
    let year = /^[12]\d{3}$/.test(yearArg || '') ? String(+yearArg) : String(new Date().getFullYear());
    let [px, fx, used] = await get(year);
    if (stale()) return;
    // Uten år i adressen og uten turer i år: året før som har turer
    if (!yearArg && !fx.flights.length) {
      const y = (px.years || []).find((v) => v < year);
      if (y) { year = y; [px, fx, used] = await get(year); if (stale()) return; }
    }
    const years = [...new Set([year, ...(px.years || [])])].filter((y) => /^[12]\d{3}$/.test(y)).sort().reverse();
    const F = fx.flights || [], P = (px.pilots || []).filter((q) => !q.hidden && q.n > 0);
    used = [...(used || [])].sort((a, b) => b.n - a.n);
    const kmOf = (f) => +f.distanceKm || 0, secOf = (f) => +f.durationSec || 0;
    const nOf = (v, one, many) => `${num(v)} ${v === 1 ? one : many}`;
    const tid = (f) => { const t = String(f.tripId ?? String(f.id || '').slice(3)); return /^\d{1,9}$/.test(t) ? t : ''; };
    const pilotHref = (id) => (/^fl-\d{1,9}$/.test(id || '') ? `#/klubbpiloter/${id}/${year}` : '#/klubbpiloter');
    const clubName = x.name || x.short || 'klubben';
    const months = MONTHS.map((m, i) => ({ label: m, value: F.filter((f) => +f.date.slice(5, 7) === i + 1).length }));
    const longest = F.filter((f) => kmOf(f) > 0).sort((a, b) => kmOf(b) - kmOf(a)).slice(0, 10);
    const top = (title, key, fmt) => `<div class="top"><h3>${title}</h3><ol>${[...P].filter((q) => q[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 5)
      .map((q) => `<li><div><span><a href="${esc(pilotHref(q.id))}">${esc(q.name)}</a></span><b>${fmt(q[key], q)}</b></div></li>`).join('') || '<li class="muted">Ingen ennå</li>'}</ol></div>`;
    const actions = `${clubSrcSeg('x')}${xclubs.length > 1 ? `<select id="xclub" aria-label="Velg klubb">${xclubs.map((c) => `<option value="${esc(c.id)}" ${c === x ? 'selected' : ''}>${esc(c.name || c.short || c.id)}</option>`).join('')}</select>` : ''}
        <select id="cyear" aria-label="Velg år">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>`;

    view.innerHTML = `
      ${x === mine ? clubHead(cl, actions) : `<header class="page-head"><div><div class="crumbs">Klubb · klubbpiloter</div><h1>${esc(clubName)}</h1></div><div class="actions">${actions}</div></header>`}
      <section class="kpis">
        ${kpi('Flyturer', num(F.length), `sesongen ${year}`)}
        ${kpi('Flytid', hours(F.reduce((t, f) => t + secOf(f), 0)) + ' t', 'alle piloter')}
        ${kpi('Piloter', num(new Set(F.map((f) => f.pilotId)).size), `av ${num(x.pilots)} i klubben`)}
        ${kpi('Distanse', num(F.reduce((t, f) => t + kmOf(f), 0), 0) + ' km', `${F.filter((f) => kmOf(f) >= 15).length} turer over 15 km`)}
      </section>
      <section class="card flush"><h2 class="pad">Lengste turer ${year}</h2>
        ${longest.length ? `<div class="hscroll"><table class="tbl small" id="xlong"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th><th>Klasse</th><th class="r">km</th><th class="r">Tid</th></tr></thead><tbody>
          ${longest.map((f) => `<tr><td class="nowrap"><a href="#/tur/x-${tid(f)}">${extDate(f.date)}</a></td><td><a href="${esc(pilotHref(f.pilotId))}">${esc(f.pilot)}</a></td><td>${esc(f.takeoff || '')}</td>
            <td>${esc(EXT_CLS[f.cls] || '')}</td><td class="r"><b>${num(kmOf(f), 1)}</b></td><td class="r">${secOf(f) ? fmtDur(secOf(f)) : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted pad">Ingen turer med distanse dette året.</p>'}</section>
      <div class="grid2">
        <section class="card"><h2>Flyturer per måned</h2>${Charts.bars(months, { unit: 'turer', decimals: 0 })}
          <p class="muted small">Turene til klubbpilotene i ${esc(clubName)}, hentet fra flightlog.org. Bare du ser dem.</p></section>
        <section class="card flush"><h2 class="pad">Startsteder ${year}</h2><div class="fsmap" id="cmapbox"><div id="cmap" class="cmap"></div></div>
          <table class="tbl small">${used.slice(0, 4).map((u) => `<tr><td>${esc(u.name || '')}</td><td class="r muted">${nOf(u.pilots, 'pilot', 'piloter')}</td><td class="r">${nOf(u.n, 'flytur', 'flyturer')}</td></tr>`).join('')}</table>
          <p class="muted small pad2">Oransje: startstedene som ble brukt i ${year}, større jo flere turer. Grå: andre kjente flysteder.</p></section>
      </div>
      ${join}
      <section class="card"><h2>Sesongens toppliste <span class="muted small">${year}</span></h2>
        <div class="tops" id="xtops">
          ${top('Flest timer', 'sec', (v) => hours(v) + ' t')}
          ${top('Flest flyturer', 'n', (v, q) => `${nOf(v, 'tur', 'turer')} · ${nOf(q.days, 'dag', 'dager')}`)}
          ${top('Lengste distanse', 'maxKm', (v) => num(v, 1) + ' km')}
          ${top('Lengste tur', 'maxSec', (v) => fmtDur(v))}
          ${top('Mest distanse i alt', 'km', (v) => num(v, 0) + ' km')}
          <div class="top"><h3>Mest brukte starter</h3><ol>${used.slice(0, 5).map((u) => `<li><div><span>${esc(u.name || '')}</span><b>${nOf(u.n, 'tur', 'turer')}</b></div></li>`).join('') || '<li class="muted">Ingen ennå</li>'}</ol></div>
        </div></section>
      <section class="card flush"><div class="card-head pad"><h2>Siste turer</h2><span class="sp"></span><a class="btn sm" href="${esc('#/klubbpiloter?klubb=' + x.id)}">Alle ${num(x.pilots)} pilotene</a></div>
        <div class="recent">${F.slice(0, 6).map((f) => `<a href="#/tur/x-${tid(f)}"><b>${esc(f.pilot)}</b><span>${esc(f.takeoff || '')} · ${extDate(f.date)}${/^\d{1,2}:\d{2}$/.test(f.time || '') ? ', ' + f.time : ''}</span>
          <em>${secOf(f) ? fmtDur(secOf(f)) : ''}${kmOf(f) ? ' · ' + num(kmOf(f), 1) + ' km' : ''}</em></a>`).join('') || '<p class="muted pad">Ingen turer dette året.</p>'}</div></section>`;

    bindClubSrc(); bindJoin(); autoDarkLogos();
    $('#cyear').onchange = (e) => { location.hash = '#/klubb/' + e.target.value; };
    const xs = $('#xclub');
    if (xs) xs.onchange = () => { const c = xclubs.find((v) => String(v.id) === xs.value); Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extClub: c ? String(c.id) : '' }); route(); };
    const map = L.map('cmap');
    topoLayer().addTo(map);
    addKnownSites(map);
    const pts = used.filter((u) => u.lat != null).map((u) => {
      L.circleMarker([u.lat, u.lon], { radius: 5 + Math.min(12, Math.sqrt(u.n) * 2.5), color: '#12354A', weight: 1.5, fillColor: '#F28B3D', fillOpacity: 0.9 })
        .bindTooltip(esc(`${u.name || ''}: ${nOf(u.n, 'flytur', 'flyturer')}, ${nOf(u.pilots, 'pilot', 'piloter')}`)).addTo(map);
      return [u.lat, u.lon];
    });
    clubMapFit(map, pts);
  }

  async function pageClub(yearArg) {
    const stale = pageToken();
    let cl = { club: null, members: [] };
    const allP = Store.allFlights(), xP = Store.ext.clubs().catch(() => []);
    allP.catch(() => {}); // brukes ikke når klubbpilotene vises
    try { cl = await Store.club.get(); } catch { /* vises uten klubbinfo */ }
    const join = cl.club ? '' : await joinCard();
    // Klubbpilotene fra flightlog.org finnes bare hos den som har hentet dem, og kan da vises i stedet for de delte turene
    const xclubs = (await xP).filter((c) => c.pilots > 0);
    if (stale()) return;
    if (xclubs.length && Store.LS.get('prefs', {}).clubSrc === 'x') return pageClubExt(cl, join, xclubs, yearArg, stale);
    const everything = await allP;
    if (stale()) return;
    const all = everything.filter(shared);
    const minePrivate = everything.filter((f) => isMine(f) && !shared(f)).length;
    const years = [...new Set(all.map((f) => f.date.slice(0, 4)))].sort().reverse();
    if (!years.length) years.push(String(new Date().getFullYear())); // ingen delte turer ennå
    const year = years.includes(yearArg) ? yearArg : years[0];
    const season = all.filter((f) => f.date.startsWith(year));
    const pilotsN = new Set(season.map(pilotKey)).size;
    const members = new Set(all.map(pilotKey)).size;

    // Topplister for sesongen
    const byPilot = new Map();
    season.forEach((f) => { const k = pilotKey(f); if (!byPilot.has(k)) byPilot.set(k, { name: pilotName(f), me: isMine(f), l: [] }); byPilot.get(k).l.push(f); });
    const P = [...byPilot.values()].map((p) => {
      const pts = p.l.map((f) => f.stats?.score?.points || 0).sort((a, b) => b - a);
      return { ...p, xc: pts.slice(0, 6).reduce((s, v) => s + v, 0), n: p.l.length, days: new Set(p.l.map((f) => f.date)).size,
        sec: p.l.reduce((s, f) => s + (f.duration || 0), 0), alt: Math.max(0, ...p.l.map((f) => f.stats?.maxAlt || 0)), km: Math.max(0, ...p.l.map(flightKm)) };
    });
    const top = (title, key, fmt, sub) => `<div class="top"><h3>${title}</h3><ol>${[...P].filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 5)
      .map((p) => `<li class="${p.me ? 'mine' : ''}"><div><span>${esc(p.name)}</span><b>${fmt(p[key], p)}</b></div></li>`).join('') || '<li class="muted">Ingen ennå</li>'}</ol>${sub || ''}</div>`;
    const siteCount = new Map(); season.forEach((f) => f.siteId && siteCount.set(f.siteId, (siteCount.get(f.siteId) || 0) + 1));
    const topSites = [...siteCount.entries()].sort((a, b) => b[1] - a[1]);
    const months = MONTHS.map((m, i) => ({ label: m, value: season.filter((f) => +f.date.slice(5, 7) === i + 1).length }));
    const recent = sortFlights([...all]).slice(0, 6);
    // Lengste turer siste dager (som forsiden til flightlog.org). Finnes ingen, utvides vinduet.
    const lastN = (() => {
      for (const d of [7, 30, 90, 365]) {
        const from = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
        const l = all.filter((f) => f.date >= from && flightKm(f) > 0).sort((a, b) => flightKm(b) - flightKm(a)).slice(0, 10);
        if (l.length) return { d, l };
      }
      return { d: 0, l: [] };
    })();

    view.innerHTML = `
      ${clubHead(cl, `${xclubs.length ? clubSrcSeg('fl') : '<a class="btn sm" href="#/klubbpiloter">Klubbpiloter fra flightlog.org</a>'}<span class="muted">${members} piloter med delte turer</span>
        <select id="cyear" aria-label="Velg år">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>`)}
      <section class="kpis">
        ${kpi('Flyturer', num(season.length), `sesongen ${year}`)}
        ${kpi('Flytid', hours(season.reduce((s, f) => s + (f.duration || 0), 0)) + ' t', 'alle piloter')}
        ${kpi('Piloter', num(pilotsN), 'som har fløyet i år')}
        ${kpi('XC totalt', num(season.reduce((s, f) => s + flightKm(f), 0), 0) + ' km', `${season.filter((f) => flightKm(f) >= 15).length} turer over 15 km`)}
      </section>
      <section class="card flush"><h2 class="pad">Lengste turer${lastN.d === 365 ? ' siste år' : lastN.d ? ` siste ${lastN.d} dager` : ''}</h2>
        ${lastN.l.length ? `<table class="tbl small"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th><th>Type</th><th class="r">km</th><th class="r">Tid</th></tr></thead><tbody>
          ${lastN.l.map((f) => `<tr data-href="#/tur/${f.id}" class="${isMine(f) ? 'mine' : ''}"><td>${fmtDate(f.date)}</td><td>${esc(pilotName(f))}</td><td>${flightTitle(f)}</td><td>${catBadge(f.category)} ${esc(f.stats?.score?.type || '')}</td><td class="r"><b>${num(flightKm(f), 1)}</b></td><td class="r">${fmtDur(f.duration)}</td></tr>`).join('')}
        </tbody></table>` : '<p class="muted pad">Ingen delte turer med distanse det siste året.</p>'}</section>
      <div class="grid2">
        <section class="card"><h2>Flyturer per måned</h2>${Charts.bars(months, { unit: 'turer', decimals: 0 })}
          <p class="muted small">Bare turer som er delt med klubben eller offentlig, telles.${minePrivate ? ` ${minePrivate} av dine turer er private og er ikke med. Synligheten endrer du på hver tur.` : ''}</p></section>
        <section class="card flush"><h2 class="pad">Startsteder ${year}</h2><div class="fsmap" id="cmapbox"><div id="cmap" class="cmap"></div></div>
          <table class="tbl small">${topSites.slice(0, 4).map(([s, n]) => `<tr><td>${esc(siteName(s))}</td><td class="r muted">${siteMain(s).ele != null ? siteMain(s).ele + ' m' : ''}</td><td class="r">${n} flyturer</td></tr>`).join('')}</table>
          <p class="muted small pad2">Oransje: startstedene som ble brukt i ${year}, større jo flere turer. Grå: andre kjente flysteder.</p></section>
      </div>
      ${join}${clubMembersCard(cl)}
      <section class="card"><h2>Sesongens toppliste <span class="muted small">${year}</span></h2>
        <div class="tops">
          ${top('Topp XC', 'xc', (v) => num(v, 1) + ' p', '<p class="muted small">Sum av de 6 beste turene, XContest-poeng.</p>')}
          ${top('Lengste tur', 'km', (v) => num(v, 1) + ' km')}
          ${top('Flest flyturer', 'n', (v, p) => `${v} turer · ${p.days} dager`)}
          ${top('Flest timer', 'sec', (v) => hours(v) + ' t')}
          ${top('Høyest', 'alt', (v) => num(v) + ' m')}
          <div class="top"><h3>Mest brukte starter</h3><ol>${topSites.slice(0, 5).map(([s, n]) => `<li><div><span>${esc(siteName(s))}</span><b>${n} turer</b></div></li>`).join('')}</ol></div>
        </div></section>
      <section class="card flush"><h2 class="pad">Siste turer</h2>
        <div class="recent">${recent.map((f) => `<a href="#/tur/${f.id}"><b>${esc(pilotName(f))}</b><span>${flightTitle(f)} · ${fmtDate(f.date)}${f.start ? ', ' + fmtClock(f.start) : ''}</span>
          <em>${fmtDur(f.duration)}${flightKm(f) ? ' · ' + num(flightKm(f), 1) + ' km XC' : ''}</em></a>`).join('')}</div></section>
      <section class="card flush"><div class="card-head pad"><h2>Alle turer</h2><span class="sp"></span>
          <select id="fper">${Object.entries(PERIODS).map(([k, v]) => `<option value="${k}" ${k === clubState.period ? 'selected' : ''}>${v === 'Sesongen' ? 'Sesongen ' + year : v}</option>`).join('')}</select>
          <select id="fcat"><option value="">Alle grener</option>${Object.keys(CATS).map((c) => `<option ${c === clubState.cat ? 'selected' : ''}>${c}</option>`).join('')}</select>
          <select id="fsite"><option value="">Alle startsteder</option>${[...new Set(all.map((f) => f.siteId).filter(Boolean))].sort((a, b) => siteName(a).localeCompare(siteName(b), 'nb')).map((s) => `<option value="${s}" ${s === clubState.site ? 'selected' : ''}>${esc(siteName(s))}</option>`).join('')}</select>
          <select id="fpil"><option value="">Alle piloter</option>${[...new Map(all.map((f) => [pilotKey(f), pilotName(f)])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'nb')).map(([k, n]) => `<option value="${esc(k)}" ${k === clubState.pilot ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
        </div><div id="clist"></div></section>`;

    $('#cyear').onchange = (e) => { location.hash = '#/klubb/' + e.target.value; };
    bindClubSrc(); bindClubEdit(cl); bindJoin(); autoDarkLogos();
    const map = L.map('cmap');
    topoLayer().addTo(map);
    addKnownSites(map);
    const pts = topSites.map(([s, n]) => { const m = siteMain(s); L.circleMarker([m.lat, m.lon], { radius: 5 + Math.min(12, Math.sqrt(n) * 2.5), color: '#12354A', weight: 1.5, fillColor: '#F28B3D', fillOpacity: 0.9 }).bindTooltip(`${m.siteName}: ${n} flyturer`).addTo(map); return [m.lat, m.lon]; });
    clubMapFit(map, pts);

    const COLS = [['date', 'Start'], ['pilot', 'Pilot'], ['site', 'Startsted'], ['type', 'Type'], ['km', 'Distanse', 'r'], ['points', 'Poeng', 'r'], ['dur', 'Flytid', 'r'], ['glider', 'Vinge']];
    const val = {
      date: (f) => f.date + String(f.start || 0).padStart(15, '0'), pilot: pilotName, site: (f) => flightTitle(f), type: (f) => f.stats?.score?.type || '',
      km: flightKm, points: (f) => f.stats?.score?.points || 0, dur: (f) => f.duration || 0, glider: (f) => (wingById(f.wingId) || {}).name || f.gliderInFile || '',
    };
    function renderList() {
      const cut = clubState.period === 'season' ? null : clubState.period === 'all' ? 0 : Date.now() - +clubState.period * 864e5;
      let l = all.filter((f) => (cut == null ? f.date.startsWith(year) : Date.parse(f.date) >= cut)
        && (!clubState.cat || f.category === clubState.cat) && (!clubState.site || f.siteId === clubState.site) && (!clubState.pilot || pilotKey(f) === clubState.pilot));
      const v = val[clubState.sort];
      l.sort((a, b) => { const x = v(a), y = v(b); return (typeof x === 'string' ? x.localeCompare(y, 'nb') : x - y) * clubState.dir; });
      const T = totals(l);
      $('#clist').innerHTML = `<p class="muted small pad2">${l.length} turer · ${hours(T.sec)} timer · ${num(T.km, 0)} km XC · ${new Set(l.map(pilotKey)).size} piloter. Klikk på en kolonne for å sortere.</p>
        <div class="hscroll"><table class="tbl clubtbl"><thead><tr><th>#</th>${COLS.map(([k, t, c]) => `<th class="sortable ${c || ''}" data-s="${k}">${t}${clubState.sort === k ? (clubState.dir < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('')}<th></th></tr></thead><tbody>
        ${l.slice(0, clubState.shown).map((f, i) => `<tr class="${isMine(f) ? 'mine' : ''}"><td class="muted">${i + 1}</td><td>${fmtDate(f.date)}${f.start ? ` <span class="muted">${fmtClock(f.start)}</span>` : ''}</td>
          <td><b>${esc(pilotName(f))}</b></td><td>${flightTitle(f)}</td><td>${catBadge(f.category)} ${esc(f.stats?.score?.type || (f.track ? '' : 'uten spor'))}</td>
          <td class="r">${flightKm(f) ? num(flightKm(f), 2) + ' km' : '–'}</td><td class="r"><b>${f.stats?.score ? num(f.stats.score.points, 2) : '–'}</b></td><td class="r">${fmtDur(f.duration)}</td>
          <td>${esc(val.glider(f))}</td><td class="nowrap"><a href="#/tur/${f.id}">Åpne</a>${f.track ? ` · <a href="#/dag/${f.date}">Dagen</a>` : ''}</td></tr>`).join('')}
        </tbody></table></div>
        ${l.length > clubState.shown ? `<p class="pad2"><button class="btn sm" id="more">Vis ${Math.min(40, l.length - clubState.shown)} til</button></p>` : ''}`;
      $$('#clist [data-s]').forEach((th) => th.onclick = () => {
        const k = th.dataset.s; clubState.dir = clubState.sort === k ? -clubState.dir : (['pilot', 'site', 'glider', 'type'].includes(k) ? 1 : -1); clubState.sort = k; renderList();
      });
      const more = $('#more'); if (more) more.onclick = () => { clubState.shown += 40; renderList(); };
    }
    [['#fper', 'period'], ['#fcat', 'cat'], ['#fsite', 'site'], ['#fpil', 'pilot']].forEach(([s, k]) => $(s).onchange = (e) => { clubState[k] = e.target.value; clubState.shown = 40; renderList(); });
    renderList();
  }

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

  async function pageDevelopment(periodArg) {
    const stale = pageToken();
    const period = DEV_PERIODS[periodArg] ? periodArg : '12m';
    const all = await myFlights();
    if (stale()) return;
    const today = new Date().toISOString().slice(0, 10), y = +today.slice(0, 4);
    const range = period === '12m' ? [new Date(Date.now() - 364 * 864e5).toISOString().slice(0, 10), today]
      : period === 'year' ? [`${y}-01-01`, `${y}-12-31`] : period === 'last' ? [`${y - 1}-01-01`, `${y - 1}-12-31`] : [null, null];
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
    const flightLinks = (ids) => ids && ids.length ? `<div class="small">Eksempler: ${ids.map((id) => { const f = all.find((x) => x.id === id); return f ? `<a href="#/tur/${f.id}">${fmtDate(f.date)} ${esc(flightTitle(f))}</a>` : ''; }).join(' · ')}</div>` : '';
    view.innerHTML = `
      <header class="page-head"><div><h1>Utvikling</h1><div class="muted">Hva sporene dine viser, og hva du kan prøve neste gang</div></div>
        <select id="devp">${Object.entries(DEV_PERIODS).map(([k, v]) => `<option value="${k}" ${k === period ? 'selected' : ''}>${v}</option>`).join('')}</select></header>
      <p class="muted">Basert på ${s.flights} turer${s.tracked !== s.flights ? `, ${s.tracked} av dem med spor` : ''}, ${s.thermals} sirklinger i termikk og ${hours(s.sec)} timer${range[0] ? ` fra ${fmtDate(range[0])} til ${fmtDate(range[1] > today ? today : range[1])}` : ''}.</p>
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
          <div><h3>XC-distanse</h3>${trend(tracked, (f) => f.stats.score?.km, { unit: 'km', d: 1, color: '#204F6D' })}</div>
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
    $('#devp').onchange = (e) => { location.hash = '#/utvikling/' + e.target.value; };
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
      $$('#dm button').forEach((b) => b.classList.toggle('on', b.dataset.v === dst.m));
      $$('#ds button').forEach((b) => b.classList.toggle('on', b.dataset.v === dst.s));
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
    return `<div class="hscroll"><table class="tbl"><thead><tr><th>${first}</th><th class="r">Turer</th><th class="r m-hide">Starter</th><th class="r">Timer</th><th class="r">XC km</th><th class="r m-hide">Lengst XC</th><th class="r m-hide">XContest p</th><th class="r m-hide" title="Høydegevinst delt på tid i termikk">Arb.stig</th><th class="r m-hide" title="Median av glidetallet per tur">Glidetall</th><th class="r m-hide">Maks høyde</th><th class="m-hide">Sist</th></tr></thead><tbody>
      ${rows.map((r) => `<tr data-grp="${esc(filter)}" data-gv="${esc(r.k)}"><td>${r.label}</td><td class="r">${r.n}</td><td class="r m-hide">${r.starts}</td><td class="r">${hours(r.sec)}</td><td class="r">${num(r.km, 1)}</td><td class="r m-hide">${r.maxKm ? num(r.maxKm, 1) + ' km' : '–'}</td>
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
          <div class="seg" role="group" aria-label="Mål">${Object.entries(GLIDE_METRICS).map(([k, [n]]) => `<button class="btn sm ${k === st.metric ? 'primary' : ''}" data-m="${k}">${n}</button>`).join('')}</div>
          <select id="gcat">${Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${k === st.cat ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <select id="gtype" title="Vingetype"><option value="alle" ${st.type === 'alle' ? 'selected' : ''}>Alle vingetyper</option>${Object.entries(WING_TYPES).map(([k, v]) => `<option value="${k}" ${k === st.type ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <select id="gsite"><option value="">Alle startsteder</option>${siteOpts.map(([id, n]) => `<option value="${esc(id)}" ${id === st.site ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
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
          <svg class="glide-time" viewBox="0 0 ${TW} ${TH}" role="img" aria-label="Glidetall per tur over tid, farget etter vinge">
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

  // Kartlag for å finne et startsted: topo, flyfoto, terreng (relieff med topo over) og OpenStreetMap
  function pickLayers() {
    const topo = () => L.tileLayer('https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/{z}/{y}/{x}.png', { maxZoom: 18, className: 'topo-tiles', attribution: '© Kartverket' });
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '© Esri' });
    const shade = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: '© Esri' });
    return {
      'Topokart (Kartverket)': topo(),
      'Flyfoto (Esri)': sat,
      'Terreng (relieff og topo)': L.layerGroup([shade, topo().setOpacity(0.55)]),
      'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, className: 'topo-tiles', attribution: '© OpenStreetMap' }),
    };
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

  // ---------- Bygg opp startsteder fra sporene ----------
  const DIRS8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const med = (a) => quant(a, 0.5);
  // Grupperer punkter som ligger innen r meter fra gruppens midtpunkt
  function clusterPts(items, pos, r) {
    const cl = [];
    for (const it of items) {
      const p = pos(it);
      let best = null, bd = Infinity;
      for (const c of cl) { const d = Analysis.dist(c, p); if (d < bd) { bd = d; best = c; } }
      if (best && bd <= r) { best.items.push(it); const n = best.items.length; best.lat += (p.lat - best.lat) / n; best.lon += (p.lon - best.lon) / n; }
      else cl.push({ lat: p.lat, lon: p.lon, items: [it] });
    }
    return cl;
  }

  async function pageTakeoffs() {
    view.innerHTML = '<section class="card"><p class="muted">Leser startpunktene i sporene …</p></section>';
    const all = await ensureStats(await myFlights());
    loadSites();
    const hpgtLaunch = HPGT.filter((s) => s.kind === 'launch');
    const withTo = all.filter((f) => f.stats?.to);
    const P = (f) => ({ lat: f.stats.to[0], lon: f.stats.to[1] });
    // Starter som ikke ligger ved et flysted på flysteder.hpgt.com
    const outside = withTo.filter((f) => !nearest(hpgtLaunch, P(f), 400));
    const props = clusterPts(outside, P, 300).map((c) => {
      const fl = c.items, lat = med(fl.map((f) => f.stats.to[0])), lon = med(fl.map((f) => f.stats.to[1]));
      const hist = new Array(8).fill(0);
      fl.forEach((f) => { const h = f.stats.to[3]; if (h != null) hist[Math.round(h / 45) % 8]++; });
      const tot = hist.reduce((a, b) => a + b, 0);
      const dirs = hist.map((n, i) => [DIRS8[i], n]).filter(([, n]) => tot && n / tot >= 0.2).sort((a, b) => b[1] - a[1]).map(([d]) => d);
      const lds = clusterPts(fl.filter((f) => f.stats.ld), (f) => ({ lat: f.stats.ld[0], lon: f.stats.ld[1] }), 400).sort((a, b) => b.items.length - a.items.length)[0];
      const siteIds = {}; fl.forEach((f) => { if (f.siteId) siteIds[f.siteId] = (siteIds[f.siteId] || 0) + 1; });
      const sid = Object.entries(siteIds).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      const cur = sid ? siteMain(sid) : null;
      const years = fl.map((f) => f.date.slice(0, 4)).sort();
      const cats = [...new Set(fl.map((f) => (f.category === 'SPG' ? 'SPG' : 'PG')))];
      return { fl, lat, lon, dirs, hist, cats, sid, cur, name: cur?.siteName || '', from: years[0], to: years[years.length - 1],
        landing: lds && lds.items.length >= 2 ? { lat: med(lds.items.map((f) => f.stats.ld[0])), lon: med(lds.items.map((f) => f.stats.ld[1])), n: lds.items.length } : null };
    }).sort((a, b) => b.fl.length - a.fl.length);
    // Høyde fra terrengmodellen, navneforslag fra pgpilot for steder uten navn
    const [eles, pg] = await Promise.all([
      SiteLookup.elevation(props.flatMap((p) => [p, p.landing || p])),
      SiteLookup.pgpilot(props.map((p) => ({ lat: p.lat, lon: p.lon })), 400).catch(() => []),
    ]);
    // Nærmeste startsted i flystedsdatabasen fra flightlog.org (innen 400 m)
    const fldb = await Promise.all(props.map((p) => Store.flSites.near(p.lat, p.lon, 0.4).then((r) => r.sites.map((x) => ({ ...x, d: Analysis.dist(p, x) })).filter((x) => x.d <= 400).sort((a, b) => a.d - b.d)[0] || null).catch(() => null)));
    props.forEach((p, i) => {
      p.ele = eles[i * 2]; p.ldEle = p.landing ? eles[i * 2 + 1] : null;
      p.pg = pg[i] || null; p.fldb = fldb[i]; if (!p.name && p.fldb) p.name = p.fldb.name; if (!p.name && p.pg) p.name = p.pg.name;
      p.sel = p.fl.length >= 2;
    });
    // Starter langt fra flystedet de er koblet til: trolig feil startsted
    const far = withTo.filter((f) => f.siteId && !isCustomSite(f.siteId)).map((f) => ({ f, d: Analysis.dist(P(f), siteMain(f.siteId) || P(f)) })).filter((x) => x.d > 1500).sort((a, b) => b.d - a.d);
    // Turer uten spor og uten startsted, gruppert etter startstedet på flightlog.org
    const groups = new Map();
    all.filter((f) => !f.siteId && !f.track).forEach((f) => { const k = f.flightlog?.startId ? 'fl' + f.flightlog.startId : 'n' + f.launchName; if (!groups.has(k)) groups.set(k, { name: f.launchName, startId: f.flightlog?.startId || null, fl: [] }); groups.get(k).fl.push(f); });
    const noSite = [...groups.values()].sort((a, b) => b.fl.length - a.fl.length);

    function draw() {
      const sel = props.filter((p) => p.sel);
      view.innerHTML = `
        <header class="page-head"><h1><a class="crumb" href="#/flysteder">Flysteder</a> › Bygg opp startsteder</h1></header>
        <div class="kpis">
          ${kpi('Starter med spor', num(withTo.length), `${num(withTo.length - outside.length)} ved et flysted på flysteder.hpgt.com`)}
          ${kpi('Startsteder som mangler der', num(props.length), `${num(outside.length)} turer · ${props.filter((p) => p.fl.length >= 2).length} med minst to turer`)}
          ${kpi('Turer uten startsted', num(noSite.reduce((s, g) => s + g.fl.length, 0)), `${noSite.length} steder uten koordinater`)}
          ${kpi('Mulig feil startsted', num(far.length), 'start over 1,5 km fra flystedet')}
        </div>
        <section class="card flush"><div class="card-head"><h2>Startsteder som mangler på flysteder.hpgt.com</h2><span class="sp"></span>
          <button class="btn sm" id="tuse" title="Flytter dine egne startsteder til der du faktisk starter">Bruk posisjonen fra sporene</button>
          <button class="btn sm primary" id="tgeo">Last ned GeoJSON (${sel.length})</button></div>
          <div id="tmap" class="smap" style="height:320px"></div>
          <p class="muted small pad">Posisjonen er medianen av startpunktene i sporene dine, og retningene er der du har startet minst hver femte gang.
            Høyden er fra terrengmodellen (Copernicus via Open-Meteo), høydeforskjellen er til den vanligste landingen. GeoJSON-fila har samme felter som
            flysteder.hpgt.com, merket <code>reviewed: false</code> og <code>source: flylogg</code>, så stedene kan gjennomgås før de legges inn.</p>
          <div class="hscroll"><table class="tbl"><thead><tr><th></th><th>Navn</th><th class="r">Turer</th><th>År</th><th>Retning</th><th class="r">Høyde</th><th class="r">Høydeforskjell</th><th>Nå koblet til</th></tr></thead><tbody>
          ${props.map((p, i) => `<tr><td><input type="checkbox" data-sel="${i}" ${p.sel ? 'checked' : ''}></td>
            <td><input class="tname" data-name="${i}" value="${esc(p.name)}" placeholder="Navn …"></td>
            <td class="r"><a href="#" data-zoom="${i}">${p.fl.length}</a></td><td class="nowrap">${p.from === p.to ? p.from : p.from + '–' + p.to}</td>
            <td>${p.dirs.join(', ') || '–'}</td><td class="r">${p.ele != null ? p.ele + ' m' : '–'}</td>
            <td class="r">${p.ele != null && p.ldEle != null ? Math.max(0, p.ele - p.ldEle) + ' m' : '–'}</td>
            <td>${p.cur ? `${esc(p.cur.siteName)} <span class="badge">${esc(p.cur.source || 'eget')}</span>` : '<span class="muted">ingen</span>'}${p.pg && p.pg.name !== p.name ? `<div class="muted small">pgpilot: ${esc(p.pg.name)}</div>` : ''}${p.fldb ? `<div class="muted small">flightlog.org: ${p.fldb.url ? `<a href="${esc(p.fldb.url)}" target="_blank" rel="noopener">${esc(p.fldb.name)}</a>` : esc(p.fldb.name)} (${num(p.fldb.d)} m)</div>` : ''}</td></tr>`).join('')}
          </tbody></table></div>
        </section>
        ${noSite.length ? `<section class="card flush"><div class="card-head"><h2>Turer uten startsted</h2><span class="sp"></span><span class="muted small">uten spor, og uten koordinater på flightlog.org</span></div>
          <table class="tbl"><tbody>${noSite.map((g, i) => `<tr><td>${esc(g.name)}</td><td class="r">${g.fl.length} turer</td><td class="r"><button class="btn sm" data-place="${i}">Plasser på kart</button></td></tr>`).join('')}</tbody></table>
          <p class="muted small pad">Plasserer du et startsted, får alle turene fra det samme startstedet på flightlog.org det.</p></section>` : ''}
        ${far.length ? `<details class="card"><summary>${far.length} turer starter over 1,5 km fra flystedet de er koblet til</summary><div class="hscroll"><table class="tbl small"><tbody>
          ${far.slice(0, 60).map((x) => `<tr><td class="nowrap"><a href="#/tur/${esc(x.f.id)}">${esc(x.f.date)}</a></td><td>${esc(siteName(x.f.siteId))}</td><td class="r">${num(x.d / 1000, 1)} km unna</td></tr>`).join('')}</tbody></table></div></details>` : ''}
        <dialog id="pdlg" class="wide-dlg"><form method="dialog">
          <div class="pdlg-head"><h2 id="ptitle"></h2><span class="sp"></span><button class="btn sm" type="button" id="pfull" title="Fullskjerm">⛶ Fullskjerm</button></div>
          <p class="muted small">Klikk der startstedet er, eller skriv inn koordinatene. Bytt til flyfoto eller terreng øverst til høyre i kartet. Søket bruker OpenStreetMap (Nominatim).</p>
          <p class="prow"><label class="pname">Navn<input id="pname" maxlength="80"></label></p>
          <p class="prow"><input id="pq" placeholder="Søk etter startsted eller sted …"> <button class="btn sm" type="button" id="pgo">Søk</button>
            <input id="pcoord" placeholder="Koordinater, f.eks. 68.4312, 17.4521 eller 68°25'52&quot;N 17°27'07&quot;E"> <button class="btn sm" type="button" id="pcgo">Gå til</button></p>
          <div id="phits" class="phits"></div>
          <div id="pmap" class="pmap"></div>
          <p><button class="btn primary" value="ok" id="pok" disabled>Lagre startsted</button> <button class="btn" value="cancel">Avbryt</button> <span class="muted small" id="ppos"></span></p>
        </form></dialog>`;
      // Kart over forslagene
      const map = L.map('tmap');
      topoLayer().addTo(map);
      cleanup.push(() => map.remove());
      const mk = props.map((p) => L.circleMarker([p.lat, p.lon], { radius: 5 + Math.min(10, p.fl.length), color: p.sel ? '#2E7DAF' : '#8A939C', weight: 2, fillOpacity: 0.35 })
        .bindTooltip(`${esc(p.name || 'Uten navn')} · ${p.fl.length} turer`).addTo(map));
      if (props.length) map.fitBounds(L.latLngBounds(props.map((p) => [p.lat, p.lon])).pad(0.1)); else map.setView([65, 14], 4);
      $$('[data-sel]').forEach((el) => el.onchange = () => { props[+el.dataset.sel].sel = el.checked; draw(); });
      $$('[data-name]').forEach((el) => el.onchange = () => { props[+el.dataset.name].name = el.value.trim(); });
      $$('[data-zoom]').forEach((a) => a.onclick = (e) => { e.preventDefault(); const p = props[+a.dataset.zoom]; map.setView([p.lat, p.lon], 14); mk[+a.dataset.zoom].openTooltip(); $('#tmap').scrollIntoView({ behavior: 'smooth' }); });
      $('#tgeo').onclick = () => {
        const feats = [];
        sel.forEach((p) => {
          const name = p.name || `Startsted ${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`, id = slug(name);
          const base = { site_id: id, site_name: name, reviewed: false, source: 'flylogg', flights: p.fl.length, years: p.from === p.to ? p.from : `${p.from}–${p.to}` };
          feats.push({ type: 'Feature', properties: { ...base, kind: 'launch', main: true, name, directions_primary: p.dirs, categories: p.cats, elevation_m: p.ele, height_difference_m: p.ele != null && p.ldEle != null ? Math.max(0, p.ele - p.ldEle) : null }, geometry: { type: 'Point', coordinates: [+p.lon.toFixed(5), +p.lat.toFixed(5)] } });
          if (p.landing) feats.push({ type: 'Feature', properties: { ...base, kind: 'landing', main: false, name: `Landing (fra ${p.landing.n} spor)`, elevation_m: p.ldEle }, geometry: { type: 'Point', coordinates: [+p.landing.lon.toFixed(5), +p.landing.lat.toFixed(5)] } });
        });
        const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', name: 'flylogg-forslag', generated: new Date().toISOString(), features: feats }, null, 2)], { type: 'application/geo+json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'flysteder-forslag.geojson'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        toast(`${sel.length} startsteder lastet ned`);
      };
      // Egne startsteder (fra flightlog.org, OpenStreetMap o.l.) flyttes til der sporene viser at du starter
      $('#tuse').onclick = async () => {
        const own = Store.LS.get('sites', []); let n = 0;
        props.forEach((p) => {
          if (!p.sid || p.fl.length < 2) return;
          const s = own.find((x) => x.site === p.sid && x.main) || own.find((x) => x.site === p.sid); if (!s) return;
          if (Analysis.dist(s, p) < 30) return;
          s.lat = +p.lat.toFixed(5); s.lon = +p.lon.toFixed(5); if (p.ele != null) s.ele = p.ele; s.directions = p.dirs; s.fromTracks = p.fl.length; if (p.name) s.siteName = p.name; n++;
        });
        Store.LS.set('sites', own); loadSites();
        toast(n ? `${n} egne startsteder flyttet til der du starter` : 'Ingen egne startsteder trengte å flyttes');
      };
      // Plasser startsted på kart for turer uten koordinater
      let pm = null, marker = null, pick = null, group = null, chosen = null;
      $$('[data-place]').forEach((b) => b.onclick = () => {
        group = noSite[+b.dataset.place]; pick = null; chosen = null; $('#pok').disabled = true; $('#ppos').textContent = ''; $('#phits').innerHTML = '';
        $('#ptitle').textContent = group.name; $('#pname').value = group.name.trim();
        // Første ord, uten parenteser, gir som regel treff også når navnet på flightlog.org er langt eller feil
        $('#pq').value = group.name.replace(/\(.*$|«|»/g, '').replace(/[.]{2,}.*$/, '').trim();
        $('#pdlg').showModal();
        if (!pm) {
          pm = L.map('pmap');
          const layers = pickLayers();
          layers['Topokart (Kartverket)'].addTo(pm);
          L.control.layers(layers).addTo(pm);
          cleanup.push(() => pm.remove());
          pm.on('click', (e) => setPick(e.latlng.lat, e.latlng.lng));
        }
        if (marker) { marker.remove(); marker = null; }
        pm.setView([62, 10], 4); setTimeout(() => pm.invalidateSize(), 50);
        $('#pgo').click();
      });
      const setPick = (lat, lon) => {
        pick = { lat, lon };
        if (marker) marker.setLatLng([lat, lon]); else marker = L.marker([lat, lon]).addTo(pm);
        $('#pok').disabled = false; $('#ppos').textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`; $('#pcoord').value = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
      };
      if ($('#pcgo')) {
        const go = () => { const c = parseCoords($('#pcoord').value); if (!c) return toast('Forstår ikke koordinatene. Skriv f.eks. 68.4312, 17.4521.'); setPick(c.lat, c.lon); pm.setView([c.lat, c.lon], 15); };
        $('#pcgo').onclick = go; $('#pcoord').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
        $('#pfull').onclick = () => { const d = $('#pdlg'); d.classList.toggle('full'); $('#pfull').textContent = d.classList.contains('full') ? '✕ Lukk fullskjerm' : '⛶ Fullskjerm'; setTimeout(() => pm && pm.invalidateSize(), 60); };
        $('#pdlg').addEventListener('close', () => { $('#pdlg').classList.remove('full'); $('#pfull').textContent = '⛶ Fullskjerm'; });
      }
      $('#pgo') && ($('#pgo').onclick = async () => {
        const q = $('#pq').value.trim(); if (!q) return;
        // Først i flystedsdatabasen fra flightlog.org: et treff gir navn og posisjon på startstedet
        let hits = [];
        // Prøver også med ett tegn mindre på slutten, så «Testheiag» finner «Testheia»
        for (const t of [q, q.length > 4 ? q.slice(0, -1) : null].filter(Boolean)) {
          try { hits = (await Store.flSites.search(t)).sites.filter((x) => x.lat != null); } catch { /* ingen database */ }
          if (hits.length) break;
        }
        $('#phits').innerHTML = hits.length ? `<p class="muted small">Startsteder i flystedsdatabasen. Velg ett for å bruke navnet og posisjonen:</p><div class="chips">${hits.map((x, i) =>
          `<button type="button" class="btn sm" data-hit="${i}">${esc(x.name)}${x.ele != null ? ` · ${x.ele} m` : ''}</button>`).join('')}</div>` : '';
        $$('[data-hit]').forEach((b) => b.onclick = () => {
          const x = hits[+b.dataset.hit]; chosen = x;
          $('#pname').value = x.name; setPick(x.lat, x.lon); pm.setView([x.lat, x.lon], 15);
          $$('[data-hit]').forEach((o) => o.classList.toggle('primary', o === b));
        });
        if (hits.length) { pm.fitBounds(L.latLngBounds(hits.map((x) => [x.lat, x.lon])).pad(0.3), { maxZoom: 14 }); return; }
        try {
          const r = await (await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`)).json();
          if (r[0]) pm.setView([+r[0].lat, +r[0].lon], 13); else toast('Fant ikke stedet. Zoom inn og klikk selv.');
        } catch { toast('Søket feilet. Zoom inn og klikk selv.'); }
      });
      $('#pok') && ($('#pok').onclick = async (e) => {
        if (!pick || !group) { e.preventDefault(); return; }
        const name = $('#pname').value.trim() || group.name.trim();
        const own = Store.LS.get('sites', []), pr = Store.LS.get('prefs', {}), map = { ...(pr.flightlogSites || {}) };
        // Et startsted som finnes fra før (samme oppføring i flystedsdatabasen, eller innen 300 m), brukes i stedet for et nytt.
        // Da slås en dublett på flightlog.org sammen med det riktige startstedet.
        const known = (chosen && map[chosen.startId] && siteMain(map[chosen.startId]) && map[chosen.startId])
          || (LAUNCHES.length ? (nearest(LAUNCHES, pick, 300) || {}).site : null);
        let siteId = known, siteLabel = known ? siteName(known) : name;
        if (!known) {
          const [ele] = await SiteLookup.elevation([pick]);
          const site = { site: 'egen-' + Store.uid(), siteName: name, kind: 'launch', name: 'Start', main: true, lat: +pick.lat.toFixed(5), lon: +pick.lon.toFixed(5), ele: chosen?.ele ?? ele,
            custom: true, source: chosen ? 'flightlog' : 'plassert', flightlogStartId: chosen ? chosen.startId : group.startId, createdAt: Date.now() };
          own.push(site); Store.LS.set('sites', own); loadSites(); siteId = site.site;
        }
        if (group.startId) map[group.startId] = siteId;
        if (chosen) map[chosen.startId] = siteId;
        Store.LS.set('prefs', { ...pr, flightlogSites: map });
        for (const f of group.fl) { f.siteId = siteId; f.launchName = siteLabel; await Store.putFlight(f); }
        await Store.flush();
        toast(`${group.fl.length} turer fikk startstedet ${siteLabel}${known ? ' (fantes fra før)' : ''}`);
        route();
      });
    }
    draw();
  }

  // Annet utstyr: reserve (pakkes om), sele, instrumenter, hjelm, radio
  const GEAR_TYPES = { reserve: 'Reserve', sele: 'Sele', vario: 'Vario/instrument', radio: 'Radio', hjelm: 'Hjelm', annet: 'Annet' };
  function gearCard(today) {
    const g = Store.LS.get('gear', []);
    return `<section class="card flush"><div class="card-head flushhead pad"><h2>Annet utstyr</h2><span class="sp"></span><button class="btn sm" id="gadd">＋ Legg til</button></div>
      ${g.length ? `<div class="hscroll"><table class="tbl"><thead><tr><th>Type</th><th>Navn</th><th>I bruk siden</th><th>Pakket / sjekket</th><th>Neste</th><th></th></tr></thead><tbody>
      ${g.map((x) => { const due = x.packed ? addMonths(x.packed, x.months || (x.type === 'reserve' ? 6 : 24)) : null; const late = due && due < today;
        return `<tr><td>${GEAR_TYPES[x.type] || x.type}</td><td>${esc(x.name)}${x.note ? `<div class="muted small">${esc(x.note)}</div>` : ''}</td><td>${x.since ? fmtDate(x.since) : '–'}</td>
          <td>${x.packed ? fmtDate(x.packed) : '–'}</td><td class="${late ? 'bad' : ''}">${due ? fmtDate(due) + (late ? ' – forfalt' : '') : '–'}</td>
          <td class="nowrap"><button class="btn sm" data-gpack="${x.id}">${x.type === 'reserve' ? 'Pakket i dag' : 'Sjekket i dag'}</button> <button class="btn sm" data-gdel="${x.id}">Fjern</button></td></tr>`; }).join('')}
      </tbody></table></div>` : '<p class="muted pad">Legg inn reserve, sele og instrumenter. Reserven får varsel når den skal pakkes om (standard hvert halvår).</p>'}
      <dialog id="gdlg"><form method="dialog" class="fgrid" id="gf"><h2 class="wide">Nytt utstyr</h2>
        <label>Type<select name="type">${Object.entries(GEAR_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label>Navn<input name="gname" required placeholder="F.eks. Companion SQR 100"></label>
        <label>I bruk siden<input type="date" name="since"></label>
        <label>Sist pakket / sjekket<input type="date" name="packed"></label>
        <label>Intervall (måneder)<input type="number" name="months" min="1" max="60" placeholder="6 for reserve, ellers 24"></label>
        <label class="wide">Notat<input name="note" placeholder="Størrelse, maks vekt, serienummer …"></label>
        <div class="wide row-actions"><button class="btn" value="cancel" formnovalidate>Avbryt</button><button class="btn primary" value="ok">Lagre</button></div></form></dialog>
    </section>`;
  }
  function bindGear() {
    const today = new Date().toISOString().slice(0, 10);
    const save = (g) => { Store.LS.set('gear', g); route(); };
    $('#gadd').onclick = () => $('#gdlg').showModal();
    $('#gf').onsubmit = (e) => {
      if (e.submitter && e.submitter.value === 'cancel') return;
      const d = Object.fromEntries(new FormData(e.target));
      save([...Store.LS.get('gear', []), { id: 'g-' + Store.uid(), type: d.type, name: d.gname.trim(), since: d.since || '', packed: d.packed || '', months: d.months ? +d.months : null, note: d.note.trim() }]);
    };
    $$('[data-gpack]').forEach((b) => b.onclick = () => { const g = Store.LS.get('gear', []); g.find((x) => x.id === b.dataset.gpack).packed = today; save(g); });
    $$('[data-gdel]').forEach((b) => b.onclick = () => { if (confirm('Fjerne utstyret fra listen?')) save(Store.LS.get('gear', []).filter((x) => x.id !== b.dataset.gdel)); });
  }

  // Utstyr: egne vinger i én tabell (i bruk først, så pensjonerte), lånte og demovinger for seg, og annet utstyr.
  // Andre vinger (lånt, demo o.l.) har ikke sjekk eller «i bruk»-periode, bare turene de er brukt på.
  // Eldre verdier (laant, demo) regnes som andre.
  const OWNERSHIP = { egen: 'Min vinge', annen: 'Annen vinge (lånt, demo o.l.)' };
  const ownOf = (w) => (!w.ownership || w.ownership === 'egen' ? 'egen' : 'annen');
  async function pageGear() {
    const stale = pageToken();
    const all = await myFlights();
    if (stale()) return;
    const ws = wings();
    const today = new Date().toISOString().slice(0, 10);
    const info = (w) => {
      const l = all.filter((f) => f.wingId === w.id), t = totals(l), d = l.map((f) => f.date).sort();
      const airs = l.map((f) => f.stats?.glide?.air).filter((v) => v > 1 && v < 20).sort((a, b) => a - b);
      return { t, first: d[0], last: d[d.length - 1], myLd: airs.length >= 3 ? airs[airs.length >> 1] : null,
        since: totals(l.filter((f) => f.date >= (w.lastCheck || '0'))), due: w.lastCheck ? addMonths(w.lastCheck, w.checkMonths || 24) : '' };
    };
    const own = ws.filter((w) => ownOf(w) === 'egen').sort((a, b) => (b.active - a.active) || String(b.since || '').localeCompare(String(a.since || '')));
    const other = ws.filter((w) => ownOf(w) !== 'egen').map((w) => ({ w, i: info(w) })).sort((a, b) => String(b.i.last || '').localeCompare(String(a.i.last || '')));
    const nameCell = (w) => `<a href="#/turer/vinge/${encodeURIComponent(w.id)}" title="Turene med denne vingen"><b>${esc(w.name)}</b></a> ${catBadge(w.category)}${w.type ? ` <span class="badge">${WING_TYPES[w.type]}</span>` : ''}${w.cls ? ` <span class="muted small">${esc(w.cls)}</span>` : ''}`;
    const ownRows = own.map((w) => {
      const i = info(w), late = w.active && i.due && i.due < today;
      return `<tr class="${w.active ? '' : 'retired'}"><td>${nameCell(w)}${w.active ? '' : ' <span class="badge">pensjonert</span>'}</td>
        <td class="nowrap">${w.since ? fmtDate(w.since) : '–'} – ${w.until ? fmtDate(w.until) : w.active ? 'nå' : i.last ? fmtDate(i.last) : '–'}</td>
        <td class="r">${i.t.n}</td><td class="r">${hours(i.t.sec)}</td><td class="r">${num(i.t.km, 0)}</td>
        <td class="r nowrap">${w.ld ? num(w.ld, 1) : '–'} / ${i.myLd ? num(i.myLd, 1) : '–'}</td>
        <td class="nowrap ${late ? 'bad' : ''}">${w.active && i.due ? `${fmtDate(i.due)}${late ? ' – forfalt' : ''}<div class="muted small">${hours(i.since.sec)} t siden sist</div>` : '<span class="muted">–</span>'}</td>
        <td class="nowrap r">${w.active ? `<button class="btn sm" data-check="${w.id}" title="Registrer sjekk i dag">Sjekket</button> ` : ''}<button class="btn sm" data-edit="${w.id}">Endre</button></td></tr>`;
    }).join('');
    const otherRows = other.map(({ w, i }) => `<tr><td>${nameCell(w)}</td>
        <td class="nowrap">${i.first ? fmtDate(i.first) + (i.last !== i.first ? ' – ' + fmtDate(i.last) : '') : '–'}</td>
        <td class="r">${i.t.n}</td><td class="r">${hours(i.t.sec)}</td><td class="r">${num(i.t.km, 0)}</td>
        <td class="nowrap r"><button class="btn sm" data-edit="${w.id}">Endre</button></td></tr>`).join('');
    view.innerHTML = `
      <header class="page-head"><h1>Utstyr</h1><div class="actions"><a class="btn" href="#/glid">Sammenlign glidetall</a><button class="btn primary" id="add">＋ Ny vinge</button></div></header>
      <section class="card flush"><div class="card-head pad"><h2>Mine vinger</h2><span class="sp"></span><span class="muted small">${own.filter((w) => w.active).length} i bruk · ${own.filter((w) => !w.active).length} pensjonert</span></div>
        ${own.length ? `<div class="hscroll"><table class="tbl gear-tbl"><thead><tr><th>Vinge</th><th>I bruk</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th>
          <th class="r" title="Produsentens glidetall / ditt median-glidetall fra sporene">Glidetall</th><th>Neste sjekk</th><th></th></tr></thead><tbody>${ownRows}</tbody></table></div>`
          : '<p class="muted pad">Ingen egne vinger ennå.</p>'}</section>
      <section class="card flush"><div class="card-head pad"><h2>Andre vinger</h2><span class="sp"></span><span class="muted small">${other.length} vinger · ${other.reduce((s, x) => s + x.i.t.n, 0)} turer</span></div>
        ${other.length ? `<div class="hscroll"><table class="tbl gear-tbl"><thead><tr><th>Vinge</th><th>Brukt</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th><th></th></tr></thead><tbody>${otherRows}</tbody></table></div>` : ''}
        <p class="muted small pad">Vinger du har fløyet, men ikke eid (lånt, demo o.l.). De har ikke sjekk eller «i bruk»-periode. Velg «Endre» for å flytte en vinge mellom delene.</p></section>
      ${gearCard(today)}
      <dialog id="dlg"><form method="dialog" class="fgrid" id="wf">
        <h2 class="wide" id="wft">Ny vinge</h2>
        <label class="wide">Navn<input name="wname" required placeholder="Produsent og modell"></label>
        <label>Eierskap<select name="ownership">${Object.entries(OWNERSHIP).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label>Gren<select name="category">${Object.entries(CATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label>Klasse<input name="cls" placeholder="EN-B, EN-C …"></label>
        <label>Type<select name="type">${Object.entries(WING_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label data-own>I bruk fra<input type="date" name="since"></label>
        <label data-own>I bruk til<input type="date" name="until" title="Tomt = fortsatt i bruk"></label>
        <label data-own>Siste sjekk<input type="date" name="lastCheck"></label>
        <label data-own>Sjekk hver (måneder)<input type="number" name="checkMonths" min="1" max="60"></label>
        <label>Produsentens glidetall<input type="number" step="0.1" min="3" max="15" name="ld"></label>
        <label class="wide">Navn i sporfiler (kommaseparert)<input name="aliases"></label>
        <div class="wide row-actions"><button class="btn" value="cancel" formnovalidate>Avbryt</button><span class="sp"></span><button class="btn primary" value="ok">Lagre</button></div>
      </form></dialog>`;
    let editing = null;
    const form = $('#wf');
    const syncOwn = () => $$('#wf [data-own]').forEach((el) => { el.hidden = form.elements.ownership.value !== 'egen'; });
    form.elements.ownership.onchange = syncOwn;
    const openWing = (w) => {
      editing = w ? w.id : null;
      $('#wft').textContent = w ? 'Endre vinge' : 'Ny vinge';
      const v = w || { ownership: 'egen', category: 'PG', since: today, lastCheck: today, checkMonths: 24, aliases: [] };
      form.elements.wname.value = v.name || ''; for (const k of ['category', 'cls', 'type', 'since', 'until', 'lastCheck', 'checkMonths', 'ld']) form.elements[k].value = v[k] ?? '';
      form.elements.ownership.value = ownOf(v); form.elements.aliases.value = (v.aliases || []).join(', ');
      syncOwn(); $('#dlg').showModal();
    };
    $('#add').onclick = () => openWing(null);
    $$('[data-edit]').forEach((b) => b.onclick = () => openWing(ws.find((w) => w.id === b.dataset.edit)));
    form.onsubmit = (e) => {
      if (e.submitter && e.submitter.value === 'cancel') return;
      const d = Object.fromEntries(new FormData(form));
      const list = wings();
      let w = editing && list.find((x) => x.id === editing);
      if (!w) { w = { id: 'w-' + Store.uid() }; list.push(w); }
      const egen = d.ownership === 'egen';
      Object.assign(w, { name: d.wname.trim(), ownership: d.ownership, ownershipSet: true, category: d.category, cls: d.cls.trim(), type: d.type || '', ld: d.ld ? +d.ld : null,
        aliases: d.aliases.split(',').map((x) => x.trim()).filter(Boolean),
        since: egen ? d.since || null : null, until: egen ? d.until || '' : '', lastCheck: egen ? d.lastCheck || d.since || null : null,
        checkMonths: +d.checkMonths || 24, active: egen && !d.until });
      Store.saveWings(list); route();
    };
    $$('[data-check]').forEach((b) => b.onclick = () => { const l = wings(); l.find((w) => w.id === b.dataset.check).lastCheck = today; Store.saveWings(l); toast('Sjekk registrert i dag'); route(); });
    bindGear();
  }

  // ---------- Flysteder ----------
  // Land, fylke og kommune per startsted, slått opp fra koordinatene én gang og lagret (kv «siteRegions»).
  // Norge: Kartverkets kommuneinfo. Utenfor Norge: OpenStreetMap (Nominatim), høyst én forespørsel i sekundet.
  const regionOf = (id) => (Store.LS.get('siteRegions', {}) || {})[id] || null;
  let regionJob = null;
  function lookupRegions(ids, onProgress) {
    if (regionJob) return regionJob;
    regionJob = (async () => {
      const cache = { ...(Store.LS.get('siteRegions', {}) || {}) };
      const todo = ids.filter((id) => !cache[id] && siteMain(id));
      let n = 0, osmAt = 0;
      for (const id of todo) {
        const m = siteMain(id);
        let r = null;
        try {
          const k = await fetch(`https://ws.geonorge.no/kommuneinfo/v1/punkt?nord=${m.lat.toFixed(5)}&ost=${m.lon.toFixed(5)}&koordsys=4258`);
          if (k.ok) { const j = await k.json(); if (j.fylkesnavn) r = { country: 'Norge', county: j.fylkesnavn, muni: j.kommunenavn || '' }; }
          if (!r) {
            const wait = osmAt + 1100 - Date.now(); if (wait > 0) await new Promise((x) => setTimeout(x, wait));
            osmAt = Date.now();
            const o = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=nb,en&lat=${m.lat.toFixed(5)}&lon=${m.lon.toFixed(5)}`);
            if (o.ok) { const a = (await o.json()).address || {}; if (a.country) r = { country: a.country, county: a.state || a.county || a.region || '', muni: a.municipality || a.city || a.town || a.village || a.county || '' }; }
          }
        } catch { /* prøves igjen neste gang */ }
        if (r) { cache[id] = r; if (++n % 10 === 0) Store.LS.set('siteRegions', cache); }
        onProgress && onProgress(todo.indexOf(id) + 1, todo.length);
      }
      if (n) Store.LS.set('siteRegions', cache);
      regionJob = null;
      return n;
    })();
    return regionJob;
  }
  const siteLink = (id, label) => id ? `<a href="#/flysted/${encodeURIComponent(id)}">${label ?? esc(siteName(id))}</a>` : esc(label || '');

  // ---------- Konkurranser ----------
  // Kommende konkurranser i hele verden fra CIVL og Airtribune, hentet av Workeren hver 6. time (src/competitions.js)
  const NORDEN = ['NOR', 'SWE', 'DNK', 'FIN', 'ISL', 'FRO'];
  const EUROPA = [...NORDEN, 'ALB', 'AND', 'ARM', 'AUT', 'AZE', 'BEL', 'BGR', 'BIH', 'BLR', 'CHE', 'CYP', 'CZE', 'DEU', 'ESP', 'EST', 'FRA', 'GBR', 'GEO', 'GRC',
    'HRV', 'HUN', 'IRL', 'ITA', 'KOS', 'XKX', 'LIE', 'LTU', 'LUX', 'LVA', 'MCO', 'MDA', 'MKD', 'MLT', 'MNE', 'NLD', 'POL', 'PRT', 'ROU', 'RUS', 'SMR', 'SRB',
    'SVK', 'SVN', 'TUR', 'UKR'];
  const COMP_REGIONS = { norden: 'Norden', europa: 'Europa', verden: 'Utenfor Europa' };
  const COMP_CATS = { cat1: 'FAI Cat 1', cat2: 'FAI Cat 2', none: 'Uten sanksjon' };
  const COMP_KINDS = { xc: 'XC', hf: 'Hike & fly' };
  // ISO 3166 alpha-3 til alpha-2, så landnavnet kan vises på norsk med Intl.DisplayNames
  const ISO3 = new Map('ABWAW AFGAF AGOAO AIAAI ALAAX ALBAL ANDAD AREAE ARGAR ARMAM ASMAS ATAAQ ATFTF ATGAG AUSAU AUTAT AZEAZ BDIBI BELBE BENBJ BESBQ BFABF BGDBD BGRBG BHRBH BHSBS BIHBA BLMBL BLRBY BLZBZ BMUBM BOLBO BRABR BRBBB BRNBN BTNBT BVTBV BWABW CAFCF CANCA CCKCC CHECH CHLCL CHNCN CIVCI CMRCM CODCD COGCG COKCK COLCO COMKM CPVCV CRICR CUBCU CUWCW CXRCX CYMKY CYPCY CZECZ DEUDE DJIDJ DMADM DNKDK DOMDO DZADZ ECUEC EGYEG ERIER ESHEH ESPES ESTEE ETHET FINFI FJIFJ FLKFK FRAFR FROFO FSMFM GABGA GBRGB GEOGE GGYGG GHAGH GIBGI GINGN GLPGP GMBGM GNBGW GNQGQ GRCGR GRDGD GRLGL GTMGT GUFGF GUMGU GUYGY HKGHK HMDHM HNDHN HRVHR HTIHT HUNHU IDNID IMNIM INDIN IOTIO IRLIE IRNIR IRQIQ ISLIS ISRIL ITAIT JAMJM JEYJE JORJO JPNJP KAZKZ KENKE KGZKG KHMKH KIRKI KNAKN KORKR KWTKW LAOLA LBNLB LBRLR LBYLY LCALC LIELI LKALK LSOLS LTULT LUXLU LVALV MACMO MAFMF MARMA MCOMC MDAMD MDGMG MDVMV MEXMX MHLMH MKDMK MLIML MLTMT MMRMM MNEME MNGMN MNPMP MOZMZ MRTMR MSRMS MTQMQ MUSMU MWIMW MYSMY MYTYT NAMNA NCLNC NERNE NFKNF NGANG NICNI NIUNU NLDNL NORNO NPLNP NRUNR NZLNZ OMNOM PAKPK PANPA PCNPN PERPE PHLPH PLWPW PNGPG POLPL PRIPR PRKKP PRTPT PRYPY PSEPS PYFPF QATQA REURE ROURO RUSRU RWARW SAUSA SDNSD SENSN SGPSG SGSGS SHNSH SJMSJ SLBSB SLESL SLVSV SMRSM SOMSO SPMPM SRBRS SSDSS STPST SURSR SVKSK SVNSI SWESE SWZSZ SXMSX SYCSC SYRSY TCATC TCDTD TGOTG THATH TJKTJ TKLTK TKMTM TLSTL TONTO TTOTT TUNTN TURTR TUVTV TWNTW TZATZ UGAUG UKRUA UMIUM URYUY USAUS UZBUZ VATVA VCTVC VENVE VGBVG VIRVI VNMVN VUTVU WLFWF WSMWS YEMYE ZAFZA ZMBZM ZWEZW XKXXK'.split(' ').map((x) => [x.slice(0, 3), x.slice(3)]));
  const regionNames = (() => { try { return new Intl.DisplayNames(['nb'], { type: 'region' }); } catch { return null; } })();
  const countryLabel = (c) => { const a2 = ISO3.get(c.country); let n = null; try { n = a2 && regionNames ? regionNames.of(a2) : null; } catch { /* ukjent kode */ } return n && n !== a2 ? n : c.countryName || c.country || ''; };
  const inRegion = (c, r) => !r || (r === 'norden' ? NORDEN.includes(c.country) : r === 'europa' ? EUROPA.includes(c.country) : !!c.country && !EUROPA.includes(c.country));
  function fmtRange(a, b) {
    const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
    if (a === b) return `${d1}. ${MONTHS[m1 - 1]} ${y1}`;
    if (y1 === y2 && m1 === m2) return `${d1}.–${d2}. ${MONTHS[m1 - 1]} ${y1}`;
    if (y1 === y2) return `${d1}. ${MONTHS[m1 - 1]} – ${d2}. ${MONTHS[m2 - 1]} ${y1}`;
    return `${d1}. ${MONTHS[m1 - 1]} ${y1} – ${d2}. ${MONTHS[m2 - 1]} ${y2}`;
  }
  async function pageComps() {
    const stale = pageToken();
    let data;
    try { data = await Store.comps.list(); } catch (e) { if (!stale()) view.innerHTML = `<header class="page-head"><h1>Konkurranser</h1></header><p>Kunne ikke hente konkurransene: ${esc(e.message)}</p>`; return; }
    if (stale()) return;
    const prefs = Store.LS.get('prefs', {});
    // «Ny» er det som er kommet til siden forrige besøk. Ved første besøk: det som er kommet den siste uken.
    const seenBefore = prefs.compSeen || Date.now() - 7 * 864e5;
    const isNew = (c) => !c.initial && c.firstSeen > seenBefore;
    const all = data.competitions;
    const f = { q: '', region: '', kind: '', cat: '', src: '', nye: false, ...(prefs.compFilter || {}) };
    const countries = [...new Map(all.filter((c) => c.country).map((c) => [c.country, countryLabel(c)])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'nb'));
    const opt = (o, sel) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');
    const ago = (t) => { if (!t) return 'aldri'; const h = (Date.now() - t) / 3600e3; return h < 1 ? 'for under en time siden' : h < 48 ? `for ${Math.round(h)} timer siden` : `for ${Math.round(h / 24)} dager siden`; };
    const broken = data.sources.filter((s) => s.emptyRuns >= 3);
    const owner = !!Store.me?.owner;
    const srcName = (id) => (id === 'manual' ? 'Arrangør' : (data.sources.find((s) => s.id === id) || {}).name || id);
    // Alle land med norsk navn, til skjemaet for konkurranser som legges inn for hånd
    const allCountries = owner ? [...ISO3.keys()].map((k) => [k, countryLabel({ country: k })]).sort((a, b) => a[1].localeCompare(b[1], 'nb')) : [];
    view.innerHTML = `
      <header class="page-head"><h1>Konkurranser</h1><div class="actions">${owner ? '<button class="btn" id="cadd">Legg inn konkurranse</button><button class="btn" id="crefresh">Hent nå</button>' : ''}</div></header>
      ${owner ? `<section class="card" id="cformcard" hidden><h2 id="cformh">Legg inn konkurranse</h2>
        <p class="muted small">For konkurranser som ikke står hos kildene, som Norgescup-runder og arrangementer på Ekstremsportveko. Kommer konkurransen senere hos en kilde, slås de sammen.</p>
        <form id="cform" class="fgrid">
          <label class="wide">Navn<input name="cname" required maxlength="200"></label>
          <label>Fra<input name="start" type="date" required></label><label>Til<input name="end" type="date" required></label>
          <label>Sted<input name="place" maxlength="100"></label>
          <label>Land<select name="country"><option value="">Ukjent</option>${allCountries.map(([k, v]) => `<option value="${esc(k)}" ${k === 'NOR' ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
          <label>Type<select name="kind">${opt(COMP_KINDS, 'xc')}</select></label>
          <label>Kategori<select name="category"><option value="">Ukjent</option>${opt(COMP_CATS, '')}</select></label>
          <label class="wide">Lenke til arrangøren<input name="url" type="url" required maxlength="300" placeholder="https://"></label>
          <label class="wide">Posisjon (valgfri)<input name="pos" maxlength="60" placeholder="61.5, 9.1"></label>
          <div class="wide row-actions"><button type="button" class="btn" id="cdel" hidden>Slett</button><span class="sp"></span><button type="button" class="btn" id="ccancel">Avbryt</button><button class="btn primary">Lagre</button></div>
        </form></section>` : ''}
      ${broken.map((s) => `<div class="insight warn"><b>${esc(s.name)} har ikke gitt noen konkurranser de siste ${s.emptyRuns} gangene.</b> Siden deres er trolig endret, så hentingen må rettes. Det som ble hentet ${esc(ago(s.lastOk))}, vises fortsatt.</div>`).join('')}
      <div class="filters">
        <input type="search" id="cq" placeholder="Søk i navn, sted og land …" value="${esc(f.q)}">
        <select id="creg"><option value="">Hele verden</option>${opt(COMP_REGIONS, f.region)}${countries.length ? `<optgroup label="Land">${countries.map(([k, v]) => `<option value="land:${esc(k)}" ${f.region === 'land:' + k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</optgroup>` : ''}</select>
        <select id="ckind"><option value="">XC og hike & fly</option>${opt(COMP_KINDS, f.kind)}</select>
        <select id="ccat"><option value="">Alle kategorier</option>${opt(COMP_CATS, f.cat)}</select>
        <select id="csrc"><option value="">Alle kilder</option>${data.sources.map((s) => `<option value="${esc(s.id)}" ${f.src === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="manual" ${f.src === 'manual' ? 'selected' : ''}>Lagt inn for hånd</option></select>
        <label class="chk"><input type="checkbox" id="cnew" ${f.nye ? 'checked' : ''}> Bare nye</label>
      </div>
      <section class="card flush"><div id="compmap" class="compmap"></div></section>
      <div id="csum" class="sumline"></div>
      <section class="card flush" id="clist"></section>
      <p class="muted small">Konkurransene hentes hver 6. time fra ${data.sources.map((s) => `${esc(s.name)} (${s.lastOk ? `${num(s.count)} hentet ${esc(ago(s.lastOk))}` : 'ikke hentet ennå'})`).join(' og ')}.
        Samme konkurranse hos begge slås sammen. Eieren av siden kan også legge inn konkurranser for hånd. Sjekk alltid datoene og påmeldingen hos arrangøren.</p>`;
    const map = L.map('compmap', { scrollWheelZoom: false, worldCopyJump: true });
    topoLayer().addTo(map);
    const layer = L.layerGroup().addTo(map);
    cleanup.push(() => map.remove());
    // Besøket er registrert når siden forlates, så «ny» står så lenge siden er åpen
    cleanup.push(() => Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), compSeen: Date.now() }));
    const link = (c) => c.links[0].url;
    function draw() {
      const q = f.q.trim().toLowerCase();
      const list = all.filter((c) => (!q || `${c.name} ${c.place || ''} ${countryLabel(c)}`.toLowerCase().includes(q))
        && (f.region.startsWith('land:') ? c.country === f.region.slice(5) : inRegion(c, f.region))
        && (!f.kind || c.kind === f.kind) && (!f.cat || c.category === f.cat) && (!f.src || c.links.some((l) => l.source === f.src)) && (!f.nye || isNew(c)));
      const nNew = list.filter(isNew).length;
      $('#csum').textContent = `${num(list.length)} ${list.length === 1 ? 'konkurranse' : 'konkurranser'}${nNew ? `, ${num(nNew)} ${nNew === 1 ? 'ny' : 'nye'} siden sist` : ''}`;
      let month = '';
      $('#clist').innerHTML = list.length ? `<table class="tbl comps"><thead><tr><th>Dato</th><th>Konkurranse</th><th>Sted</th><th>Kategori</th><th class="r">Påmeldt</th><th>Kilde</th></tr></thead><tbody>${list.map((c) => {
        const m = c.start.slice(0, 7), head = m !== month ? `<tr class="mhead"><td colspan="6">${esc(MONTHS[+m.slice(5) - 1])} ${m.slice(0, 4)}</td></tr>` : '';
        month = m;
        return `${head}<tr data-comp="${esc(c.id)}"><td class="nowrap">${esc(fmtRange(c.start, c.end))}</td>
          <td><a href="${esc(link(c))}" target="_blank" rel="noopener noreferrer"><b>${esc(c.name)}</b></a>${c.kind === 'hf' ? ' <span class="badge hike" title="Hike & fly">H&amp;F</span>' : ''}${isNew(c) ? ' <span class="badge new">Ny</span>' : ''}${owner && c.links.some((l) => l.id) ? ` <button class="btn sm" data-cedit="${esc(c.links.find((l) => l.id).id)}">Endre</button>` : ''}</td>
          <td>${esc([c.place, countryLabel(c)].filter(Boolean).join(', ')) || '<span class="muted">–</span>'}</td>
          <td class="muted">${c.category ? esc(COMP_CATS[c.category] || '') : '–'}</td><td class="r">${c.pilots ? num(c.pilots) : '<span class="muted">–</span>'}</td>
          <td class="nowrap">${c.links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(srcName(l.source))}</a>`).join(' · ')}</td></tr>`;
      }).join('')}</tbody></table>` : `<p class="muted pad">${all.length ? 'Ingen konkurranser passer med utvalget.' : 'Ingen konkurranser er hentet ennå. De hentes hver 6. time.'}</p>`;
      $$('[data-cedit]').forEach((b) => b.onclick = () => openForm(b.dataset.cedit));
      layer.clearLayers();
      const pts = list.filter((c) => c.lat != null && c.lon != null).map((c) => {
        L.circleMarker([c.lat, c.lon], { radius: 7, color: '#12354A', weight: 1.5, fillColor: c.kind === 'hf' ? '#7BB33A' : '#F28B3D', fillOpacity: 0.9 })
          .bindTooltip(esc(`${c.name}: ${fmtRange(c.start, c.end)}`)).on('click', () => window.open(link(c), '_blank', 'noopener')).addTo(layer);
        return [c.lat, c.lon];
      });
      if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [25, 25], maxZoom: 8 }); else map.setView([50, 10], 3);
    }
    const save = () => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), compFilter: { ...f, q: '' } }); draw(); };
    $('#cq').oninput = (e) => { f.q = e.target.value; draw(); };
    for (const [id, k] of [['#creg', 'region'], ['#ckind', 'kind'], ['#ccat', 'cat'], ['#csrc', 'src']]) $(id).onchange = (e) => { f[k] = e.target.value; save(); };
    $('#cnew').onchange = (e) => { f.nye = e.target.checked; save(); };
    if ($('#crefresh')) $('#crefresh').onclick = async (e) => {
      e.target.disabled = true; toast('Henter konkurransene …');
      try { const r = await Store.comps.refresh(); toast(`Hentet ${Object.entries(r.counts).map(([k, n]) => `${num(n)} fra ${(data.sources.find((s) => s.id === k) || {}).name || k}`).join(' og ')}`); if (!stale()) pageComps(); }
      catch (x) { toast(x.message); e.target.disabled = false; }
    };
    // Skjemaet for konkurranser som legges inn for hånd. editing er null for en ny konkurranse.
    let editing = null;
    function openForm(id) {
      const fm = $('#cform'), card = $('#cformcard');
      if (!fm) return;
      editing = id;
      const c = id ? all.find((x) => x.links.some((l) => l.id === id)) : null;
      const raw = c ? { ...c, url: c.links.find((l) => l.id === id).url } : {};
      fm.reset();
      // Feltet heter cname: DOMPurify fjerner name="name" og name="title", som skygger for egenskaper på skjemaet
      for (const [k, v] of [['cname', 'name'], ['start', 'start'], ['end', 'end'], ['place', 'place'], ['url', 'url']]) fm.elements[k].value = raw[v] || '';
      fm.elements.country.value = c ? c.country || '' : 'NOR';
      fm.elements.kind.value = raw.kind || 'xc';
      fm.elements.category.value = raw.category || '';
      fm.elements.pos.value = c && c.lat != null ? `${c.lat}, ${c.lon}` : '';
      $('#cformh').textContent = id ? 'Endre konkurranse' : 'Legg inn konkurranse';
      $('#cdel').hidden = !id;
      card.hidden = false;
      card.scrollIntoView({ block: 'start' });
      fm.elements.cname.focus();
    }
    if (owner) {
      const fm = $('#cform');
      $('#cadd').onclick = () => openForm(null);
      $('#ccancel').onclick = () => { $('#cformcard').hidden = true; };
      fm.elements.start.onchange = (e) => { const en = fm.elements.end; if (!en.value || en.value < e.target.value) en.value = e.target.value; };
      fm.onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(fm));
        const pm = /^\s*(-?\d+(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)\s*$/.exec(d.pos || '');
        if (d.pos && d.pos.trim() && !pm) { toast('Posisjonen skrives som breddegrad, lengdegrad, for eksempel 61.5, 9.1'); return; }
        const body = { name: d.cname, start: d.start, end: d.end, place: d.place, country: d.country || null, kind: d.kind, category: d.category || null, url: d.url,
          lat: pm ? +pm[1].replace(',', '.') : null, lon: pm ? +pm[2].replace(',', '.') : null };
        try { await (editing ? Store.comps.update(editing, body) : Store.comps.add(body)); toast(editing ? 'Konkurransen er endret' : 'Konkurransen er lagt inn'); if (!stale()) pageComps(); }
        catch (x) { toast(x.message); }
      };
      $('#cdel').onclick = async () => {
        if (!editing || !confirm('Slette konkurransen?')) return;
        try { await Store.comps.remove(editing); toast('Konkurransen er slettet'); if (!stale()) pageComps(); } catch (x) { toast(x.message); }
      };
    }
    draw();
  }

  async function pageSites() {
    const stale = pageToken();
    loadSites();
    const all = await myFlights();
    if (stale()) return;
    const custom = Store.LS.get('sites', []);
    const myRows = SITE_IDS.map((id) => {
      const l = all.filter((f) => f.siteId === id); const m = siteMain(id);
      return { id, m, n: l.length, sec: l.reduce((s, f) => s + (f.duration || 0), 0), last: l.map((f) => f.date).sort().pop() };
    }).filter((r) => !r.m.custom || r.n);
    let rows = myRows;
    // Hvem flystedene gjelder: meg, en klubb eller en pilot (fra adressen, ?klubb= eller ?pilot=)
    const hp = new URLSearchParams(location.hash.split('?')[1] || '');
    const who0 = /^fl-\d+$/.test(hp.get('pilot') || '') ? 'p:' + hp.get('pilot') : /^\d+$/.test(hp.get('klubb') || '') ? 'c:' + hp.get('klubb') : 'meg';
    // Startstedene til klubbpilotene: samme flysted som et kjent startsted innen 400 m, ellers en egen rad fra flightlog.org
    async function otherRows(who) {
      const stats = await Store.ext.siteStats(who === 'alle' ? {} : who.startsWith('c:') ? { club: who.slice(2) } : { pilot: who.slice(2) });
      const by = new Map(SITE_IDS.map((id) => [id, { id, m: siteMain(id), n: 0, sec: 0, last: '', pilots: 0, starts: 0 }]));
      const nopos = [];
      for (const st of stats) {
        if (st.lat == null) { nopos.push(st); continue; }
        const near = nearest(LAUNCHES, { lat: st.lat, lon: st.lon }, 400);
        const id = near ? near.site : 'fl:' + st.startId;
        if (!by.has(id)) by.set(id, { id, n: 0, sec: 0, last: '', pilots: 0, starts: 0, fl: true,
          m: { siteName: st.name || `flightlog-startsted ${st.startId}`, lat: st.lat, lon: st.lon, url: st.url, fl: true, fromTracks: st.fromTracks, country: flCountry(st.countryId) } });
        const r = by.get(id);
        r.n += st.starts; r.sec += st.sec; r.pilots += st.pilots; if ((st.last || '') > r.last) r.last = st.last;
      }
      return { rows: [...by.values()].filter((r) => !r.m.custom || r.n), nopos };
    }
    let nopos = [];
    const regionFor = (r) => (r.fl ? { country: r.m.country, county: 'Fra flightlog.org' } : regionOf(r.id));
    const srcBadge = (m) => (m.fl ? `<span class="badge" title="${m.fromTracks ? 'Posisjonen er regnet ut fra sporene' : 'Startsted fra flightlog.org'}">flightlog${m.fromTracks ? ' · fra spor' : ''}</span>` : m.custom ? `<span class="badge src-${m.source === 'OpenStreetMap' ? 'osm' : m.source === 'pgpilot' ? 'pgp' : m.source === 'filnavn' ? 'file' : 'name'}">${esc(m.source || 'eget')}</span>${windText(m.wind)}` : '<span class="badge src-hpgt">HPGT</span>');
    const ownN = rows.filter((r) => r.m.custom).length;
    const state = { mode: who0 === 'meg' ? 'alle' : 'mine', country: '', q: '', who: who0 };
    view.innerHTML = `
      <header class="page-head"><div><h1>Flysteder</h1><div class="muted">${SITE_IDS.length - custom.length} startsteder fra flysteder.hpgt.com · ${ownN} egne</div></div>
        <a class="btn" href="#/startsteder">Bygg opp startsteder</a>
        <select id="swho" aria-label="Hvem" hidden><option value="meg">Meg</option></select>
        <div class="seg" id="sf"><button data-sf="alle">Alle</button><button data-sf="mine">Der jeg har fløyet</button><button data-sf="egne">Egne steder</button></div></header>
      <div class="grid2 sites">
        <section class="card flush"><div id="smap" class="smap"></div></section>
        <section class="card flush"><div class="card-head pad"><input type="search" id="sq" placeholder="Søk etter flysted" class="grow">
          <select id="sc"><option value="">Alle land</option></select></div>
          <div class="muted small pad" id="sprog" hidden></div>
          <div class="scroll tall" id="srows"></div></section></div>
      <p class="muted small">Flystedene hentes fra den åpne GeoJSON-fila til flysteder.hpgt.com (CC BY 4.0). Startsteder som ikke finnes der, slås opp i OpenStreetMap
        (© OpenStreetMap-bidragsytere, ODbL), ellers brukes navnet i filnavnet eller nærmeste stedsnavn fra Kartverket. De lagres som dine egne steder.
        Land, fylke og kommune slås opp hos Kartverket og OpenStreetMap.</p>`;
    const map = L.map('smap');
    topoLayer().addTo(map);
    const layer = L.layerGroup().addTo(map);
    let alive = true;
    cleanup.push(() => { alive = false; map.remove(); });
    // Termikkart: all termikk fra turene du kan se (dine og delte), farget etter snittstig
    const thermalsLayer = L.layerGroup({ pane: 'markerPane' });
    const thList = (await Store.allFlights()).flatMap((f) => (f.stats?.th || []).map(([lat, lon, avg, gain, top]) => ({ lat, lon, avg, gain, top, f })));
    const canvas = L.canvas({ padding: 0.3 });
    thList.sort((a, b) => a.avg - b.avg).forEach((t) => {
      const m = thermalMarker(t, ` · ${fmtDate(t.f.date)}${isMine(t.f) ? '' : ' · ' + esc(t.f.pilot?.name || '')}`); m.options.renderer = canvas;
      m.on('click', () => { location.hash = '#/tur/' + t.f.id; }); m.addTo(thermalsLayer);
    });
    const tlegend = climbLegend(`Termikk fra ${num(new Set(thList.map((t) => t.f.id)).size)} turer`);
    const asLayer = L.layerGroup(); loadAirspace().then((fs) => airspaceLayer(fs).addTo(asLayer));
    L.control.layers(null, { [`Termikk (${num(thList.length)})`]: thermalsLayer, Flysteder: layer, Luftrom: asLayer }, { collapsed: false }).addTo(map);
    map.on('overlayadd', (e) => { if (e.layer === thermalsLayer) { tlegend.addTo(map); layer.eachLayer((m) => m.bringToFront && m.bringToFront()); } });
    map.on('overlayremove', (e) => { if (e.layer === thermalsLayer) tlegend.remove(); });
    $('.sites .card').append(fullscreenButton($('.sites .card'), () => setTimeout(() => map.invalidateSize())));

    const countries = () => {
      const c = new Map();
      rows.forEach((r) => { const k = regionFor(r)?.country || 'Ukjent land'; c.set(k, (c.get(k) || 0) + 1); });
      return [...c.entries()].sort((a, b) => (a[0] === 'Norge' ? -1 : b[0] === 'Norge' ? 1 : a[0] === 'Ukjent land' ? 1 : b[0] === 'Ukjent land' ? -1 : a[0].localeCompare(b[0], 'nb')));
    };
    const fillCountries = () => {
      $('#sc').replaceChildren(new Option('Alle land', ''), ...countries().map(([k, n]) => new Option(`${k} (${n})`, k)));
      $('#sc').value = state.country;
    };
    let fitted = false;
    function render() {
      const q = state.q.trim().toLowerCase();
      const list = rows.filter((r) => (state.mode === 'mine' ? r.n : state.mode === 'egne' ? r.m.custom : true))
        .filter((r) => !state.country || (regionFor(r)?.country || 'Ukjent land') === state.country)
        .filter((r) => !q || [r.m.siteName, regionFor(r)?.muni, regionFor(r)?.county].some((x) => x && x.toLowerCase().includes(q)));
      // Land › fylke, så flystedene etter antall turer og navn
      const groups = new Map();
      for (const r of list) {
        const g = regionFor(r), k = `${g?.country || 'Ukjent land'}\u0000${g?.county || ''}`;
        if (!groups.has(k)) groups.set(k, { country: g?.country || 'Ukjent land', county: g?.county || '', l: [] });
        groups.get(k).l.push(r);
      }
      const order = new Map(countries().map(([k], i) => [k, i]));
      const gs = [...groups.values()].sort((a, b) => (order.get(a.country) - order.get(b.country)) || (!a.county) - (!b.county) || a.county.localeCompare(b.county, 'nb'));
      let lastCountry = null;
      const others = state.who !== 'meg', cols = others ? 6 : 5;
      $$('#sf button').forEach((x) => x.classList.toggle('on', x.dataset.sf === state.mode));
      $('#sf [data-sf="mine"]').textContent = others ? 'Der det er fløyet' : 'Der jeg har fløyet';
      // Hele tabellen tegnes på en gang: rader alene (<tr>) tåler ikke rensingen av HTML
      $('#srows').innerHTML = `<table class="tbl sites-tbl"><thead><tr><th>Flysted</th><th class="r">Høyde</th><th class="r">${others ? 'Starter' : 'Turer'}</th>${others ? '<th class="r">Piloter</th>' : ''}<th class="r">Timer</th><th>Sist</th></tr></thead><tbody>` + gs.map((g) => {
        g.l.sort((a, b) => b.n - a.n || a.m.siteName.localeCompare(b.m.siteName, 'nb'));
        const head = (g.country !== lastCountry && !state.country ? `<tr class="grp-country"><th colspan="${cols}">${esc(g.country)}</th></tr>` : '') +
          `<tr class="grp-county"><th colspan="${cols}">${esc(g.county || (g.country === 'Ukjent land' ? 'Ikke slått opp ennå' : 'Uten fylke'))} <span class="muted">${g.l.length}</span></th></tr>`;
        lastCountry = g.country;
        return head + g.l.map((r) => `<tr><td>${r.fl ? esc(r.m.siteName) : siteLink(r.id, esc(r.m.siteName))}${r.m.url ? ` <a class="muted small" href="${esc(r.m.url)}" target="_blank" rel="noopener" title="Åpne kilden">↗</a>` : ''}
          <div class="site-meta">${regionFor(r)?.muni ? `<span class="muted small">${esc(regionFor(r).muni)}</span> ` : ''}${srcBadge(r.m)}${r.m.custom && r.m.osmName && r.m.osmName !== r.m.siteName ? ` <span class="muted small">OSM: ${esc(r.m.osmName)}</span>` : ''}${r.m.custom ? ` <button class="link small" data-ren="${r.id}">Gi nytt navn</button>` : ''}</div></td>
          <td class="r">${r.m.ele != null ? num(r.m.ele) + ' m' : '–'}</td><td class="r">${r.n || ''}</td>${others ? `<td class="r">${r.pilots || ''}</td>` : ''}<td class="r">${r.n ? hours(r.sec) : ''}</td><td class="nowrap">${r.last ? fmtDate(r.last) : ''}</td></tr>`).join('');
      }).join('') + (gs.length ? '' : `<tr><td colspan="${cols}" class="muted">Ingen flysteder.</td></tr>`) + '</tbody></table>'
        + (others && nopos.length ? `<p class="muted small pad">Uten posisjon (${num(nopos.length)}): ${nopos.sort((a, b) => b.starts - a.starts).slice(0, 60).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name || x.startId)}</a> ${num(x.starts)}`).join(' · ')}${nopos.length > 60 ? ' …' : ''}. Se <a href="#/klubbpiloter/avvik">Avvik</a>.</p>` : '');
      layer.clearLayers();
      list.forEach((r) => L.circleMarker([r.m.lat, r.m.lon], { radius: 5 + Math.min(10, Math.sqrt(r.n) * 2), color: r.m.custom ? '#F28B3D' : '#12354A', weight: r.m.custom ? 2.5 : 1.5, fillColor: r.n ? '#C8F238' : '#fff', fillOpacity: 0.9 })
        .bindTooltip(`${esc(r.m.siteName)}${r.m.custom ? ' (eget)' : r.fl ? ' (flightlog)' : ''}: ${r.n} ${others ? `starter, ${r.pilots} piloter` : 'turer'}`).on('click', () => { if (!r.fl) location.hash = '#/flysted/' + encodeURIComponent(r.id); else window.open(r.m.url, '_blank', 'noopener'); }).addTo(layer));
      if (list.length && (!fitted || state.country || state.mode !== 'alle')) { map.fitBounds(L.latLngBounds(list.map((r) => [r.m.lat, r.m.lon])), { padding: [20, 20], maxZoom: 11 }); fitted = true; }
      $$('#srows [data-ren]').forEach((b) => b.onclick = async () => {
        const ss = Store.LS.get('sites', []); const x = ss.find((y) => y.site === b.dataset.ren); if (!x) return;
        const name = prompt('Nytt navn på startstedet', x.siteName); if (!name || !name.trim()) return;
        x.siteName = name.trim(); Store.LS.set('sites', ss);
        for (const f of (await Store.allFlights()).filter((f) => f.siteId === x.site)) { f.launchName = x.siteName; await Store.putFlight(f); }
        pageSites();
      });
    }
    $$('#sf [data-sf]').forEach((b) => b.onclick = () => { state.mode = b.dataset.sf; render(); });
    // Velg hvem: meg, alle klubbpiloter, én klubb eller én pilot. Bare når det finnes klubbpiloter (bare for eieren).
    async function setWho(who) {
      state.who = who; fitted = false;
      if (who === 'meg') { rows = myRows; nopos = []; }
      else {
        const p = $('#sprog'); p.hidden = false; p.textContent = 'Henter flystedene …';
        try { ({ rows, nopos } = await otherRows(who)); } catch (e) { p.textContent = e.message; return; }
        if (!alive) return;
        p.hidden = true;
      }
      const u = who === 'meg' ? '#/flysteder' : who === 'alle' ? '#/flysteder?alle=1' : who.startsWith('c:') ? '#/flysteder?klubb=' + who.slice(2) : '#/flysteder?pilot=' + who.slice(2);
      if (location.hash !== u) history.replaceState(null, '', u);
      fillCountries(); render();
    }
    Promise.all([Store.ext.clubs().catch(() => []), Store.ext.pilots('').catch(() => ({ pilots: [] }))]).then(([clubs, { pilots }]) => {
      if (!alive) return;
      const cl = clubs.filter((c) => c.pilots > 0), pl = (pilots || []).filter((x) => !x.merged).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
      if (!cl.length && !pl.length) return;
      const sel = $('#swho');
      sel.innerHTML = `<option value="meg">Meg</option><option value="alle">Alle klubbpiloter</option>
        ${cl.length ? `<optgroup label="Klubb">${cl.map((c) => `<option value="c:${esc(c.id)}">${esc(c.short)} · ${esc(c.name)}</option>`).join('')}</optgroup>` : ''}
        ${pl.length ? `<optgroup label="Pilot">${pl.map((x) => `<option value="p:${esc(x.id)}">${esc(x.name)}</option>`).join('')}</optgroup>` : ''}`;
      sel.value = state.who; if (sel.value !== state.who) sel.value = 'meg';
      sel.hidden = false;
      sel.onchange = () => { state.mode = sel.value === 'meg' ? 'alle' : 'mine'; setWho(sel.value); };
    });
    if (hp.get('alle') === '1') state.who = 'alle';
    $('#sc').onchange = (e) => { state.country = e.target.value; render(); };
    $('#sq').oninput = (e) => { state.q = e.target.value; render(); };
    fillCountries();
    if (state.who !== 'meg') setWho(state.who); else render();
    // Steder uten land og fylke slås opp i bakgrunnen, og lista tegnes på nytt når de er klare
    const missing = myRows.filter((r) => !regionOf(r.id)).map((r) => r.id);
    if (missing.length) {
      const p = $('#sprog'); p.hidden = false; p.textContent = `Slår opp land og fylke for ${missing.length} flysteder …`;
      lookupRegions(missing, (i, n) => { if (alive) p.textContent = `Slår opp land og fylke … ${i} av ${n}`; })
        .then(() => { if (!alive) return; p.hidden = true; fillCountries(); render(); });
    }
  }

  // Ett flysted: alle turer derfra (dine og de du kan se), med kart og tall
  async function pageSite(id) {
    loadSites();
    id = decodeURIComponent(id || '');
    const m = siteMain(id);
    if (!m) { view.innerHTML = '<header class="page-head"><h1>Flysted</h1></header><p>Fant ikke flystedet.</p>'; return; }
    const everything = await Store.allFlights();
    const l = sortFlights(everything.filter((f) => f.siteId === id));
    const mine = l.filter(isMine);
    const g = regionOf(id);
    const pilots = new Set(l.map(pilotKey)).size;
    const longest = l.reduce((b, f) => (flightKm(f) > flightKm(b || {}) ? f : b), null);
    const longestT = l.reduce((b, f) => ((f.duration || 0) > (b?.duration || 0) ? f : b), null);
    const years = [...new Set(l.map((f) => f.date.slice(0, 4)))].sort();
    view.innerHTML = `
      <header class="page-head"><div><div class="crumbs"><a href="#/flysteder">Flysteder</a>${g ? ` · ${esc(g.country)}${g.county ? ' · ' + esc(g.county) : ''}${g.muni ? ' · ' + esc(g.muni) : ''}` : ''}</div>
        <h1>${esc(m.siteName)}</h1><div class="muted">${m.ele != null ? num(m.ele) + ' moh · ' : ''}${m.custom ? esc(m.source || 'eget sted') : 'flysteder.hpgt.com'}${windText(m.wind)}</div></div>
        <div class="actions">${m.url ? `<a class="btn" href="${esc(m.url)}" target="_blank" rel="noopener">Se beskrivelsen ↗</a>` : ''}</div></header>
      <section class="kpis">
        ${kpi('Turer', num(l.length), `${num(mine.length)} av dem dine`)}
        ${kpi('Flytid', hours(l.reduce((s, f) => s + (f.duration || 0), 0)) + ' t', `${pilots} ${pilots === 1 ? 'pilot' : 'piloter'}`)}
        ${kpi('Lengste XC', longest && flightKm(longest) ? num(flightKm(longest), 1) + ' km' : '–', longest && flightKm(longest) ? esc(pilotName(longest)) + ', ' + fmtDate(longest.date) : '')}
        ${kpi('Lengste tur', longestT ? fmtDur(longestT.duration) : '–', years.length ? (years[0] === years[years.length - 1] ? years[0] : `${years[0]}–${years[years.length - 1]}`) : '')}
      </section>
      <div class="grid2">
        <section class="card flush"><div id="stmap" class="cmap"></div></section>
        <section class="card"><h2>Turer per måned</h2>${Charts.bars(MONTHS.map((x, i) => ({ label: x, value: l.filter((f) => +f.date.slice(5, 7) === i + 1).length })), { unit: 'turer', decimals: 0 })}</section>
      </div>
      <section class="card flush"><div class="card-head pad"><h2>Alle turer herfra</h2><span class="sp"></span>
          <div class="seg" id="stf"><button class="on" data-f="">Alle</button><button data-f="mine">Mine</button></div></div>
        <div class="hscroll" id="strows"></div>
        <p class="muted small pad">Dine turer og turene andre har delt med deg. Klubbpiloter fra flightlog.org står under Klubb.</p></section>`;
    const rowsHtml = (list) => '<table class="tbl small"><thead><tr><th>Dato</th><th>Pilot</th><th>Type</th><th class="r">Tid</th><th class="r">km</th><th class="r">Maks høyde</th></tr></thead><tbody>' + list.map((f) => `<tr data-href="#/tur/${f.id}" class="${isMine(f) ? 'mine' : ''}"><td class="nowrap">${fmtDate(f.date)}${f.start ? ' ' + fmtClock(f.start) : ''}</td>
        <td>${esc(pilotName(f))}</td><td>${catBadge(f.category)}${hikeBadge(f)} ${esc(f.stats?.score?.type || '')}</td><td class="r">${fmtDur(f.duration)}</td>
        <td class="r">${flightKm(f) ? num(flightKm(f), 1) : ''}</td><td class="r">${f.stats?.maxAlt ? num(f.stats.maxAlt) + ' m' : ''}</td></tr>`).join('') + (list.length ? '' : '<tr><td colspan="6" class="muted">Ingen turer herfra ennå.</td></tr>') + '</tbody></table>';
    $('#strows').innerHTML = rowsHtml(l);
    $$('#stf [data-f]').forEach((b) => b.onclick = () => { $$('#stf button').forEach((x) => x.classList.toggle('on', x === b)); $('#strows').innerHTML = rowsHtml(b.dataset.f ? mine : l); });
    const map = L.map('stmap');
    topoLayer().addTo(map);
    cleanup.push(() => map.remove());
    const pts = [];
    LAUNCHES.filter((x) => x.site === id).forEach((x) => { pts.push([x.lat, x.lon]); L.circleMarker([x.lat, x.lon], { radius: 8, color: '#12354A', weight: 2, fillColor: '#C8F238', fillOpacity: 0.95 }).bindTooltip(esc(x.name || x.siteName) + ' (start)').addTo(map); });
    LANDINGS.filter((x) => x.site === id).forEach((x) => { pts.push([x.lat, x.lon]); L.circleMarker([x.lat, x.lon], { radius: 6, color: '#12354A', weight: 1.5, fillColor: '#fff', fillOpacity: 0.95 }).bindTooltip(esc(x.name) + ' (landing)').addTo(map); });
    if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 13 }); else map.setView(pts[0] || [m.lat, m.lon], 12);
    if (!g) lookupRegions([id]).then((n) => { if (n && location.hash.startsWith('#/flysted/')) pageSite(encodeURIComponent(id)); });
  }

  // ---------- pgpilot ----------
  const WIND_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const WIND_NO = { N: 'N', NE: 'NØ', E: 'Ø', SE: 'SØ', S: 'S', SW: 'SV', W: 'V', NW: 'NV' };
  const windText = (w) => { if (!w) return ''; const d = WIND_DIRS.filter((k) => w[k] > 0); return d.length ? ` <span class="muted small" title="Vindretninger fra pgpilot">vind ${d.map((k) => WIND_NO[k]).join(', ')}</span>` : ''; };
  async function pgApi(path, opts = {}) {
    const r = await fetch('/api/pgpilot' + path, { credentials: 'same-origin', ...opts, headers: { 'X-Flylogg': '1', ...(opts.headers || {}) } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.error || 'Feil ' + r.status), { status: r.status }); }
    return r;
  }
  // Kobler pgpilot-turer til turene i loggen: starttid innen 5 min, ellers samme dag, start innen 1,5 km og lik flytid
  function matchPg(own, pgl) {
    const used = new Set(), pairs = [];
    const ts = (p) => Date.parse(p.start_time);
    const cand = own.filter((f) => f.date);
    for (const p of [...pgl].sort((a, b) => ts(a) - ts(b))) {
      const t = ts(p);
      let best = null, bd = Infinity;
      for (const f of cand) {
        if (used.has(f.id)) continue;
        if (f.start) {
          // Starttid innen 5 min, eller avgangen vår ligger inne i opptaket hos pgpilot (som kan starte før avgang)
          const end = Date.parse(p.end_time) || t + (p.duration_sec || 0) * 1000;
          const d = Math.abs(f.start - t), inside = f.start >= t - 60000 && f.start <= end;
          const score = d < 300000 ? d : inside ? 300000 + d : Infinity;
          if (score < bd) { best = f; bd = score; }
          continue;
        }
        const sameDay = f.date === new Date(t).toISOString().slice(0, 10);
        const site = siteMain(f.siteId);
        const near = site && p.launch_lat != null ? Analysis.dist(site, { lat: p.launch_lat, lon: p.launch_lng }) < 1500 : true;
        const dur = f.duration && p.duration_sec ? Math.abs(f.duration - p.duration_sec) / Math.max(f.duration, p.duration_sec) : 1;
        if (sameDay && near && dur < 0.25 && 600000 + dur * 1e6 < bd) { best = f; bd = 600000 + dur * 1e6; }
      }
      if (best) { used.add(best.id); pairs.push({ f: best, p }); }
    }
    // Turer pgpilot har to ganger (f.eks. tatt opp i appen og importert fra flightlog.org): samme tidsrom som en tur som alt er koblet
    const dupOf = (p) => { const t = ts(p), end = Date.parse(p.end_time) || t + (p.duration_sec || 0) * 1000; return pairs.find((x) => x.f.start && (Math.abs(x.f.start - t) < 300000 || (x.f.start >= t - 60000 && x.f.start <= end)))?.f || null; };
    const onlyPg = pgl.filter((p) => !pairs.some((x) => x.p === p));
    onlyPg.forEach((p) => { p.dupOf = dupOf(p); });
    return { pairs, onlyPg, onlyOwn: own.filter((f) => !used.has(f.id)) };
  }
  const pgSummary = (p) => ({ id: p.id, start: p.start_time, dur: p.duration_sec, dist: p.total_distance, maxAlt: p.max_altitude, gain: p.max_altitude_gain, launchAlt: p.launch_alt,
    climb: p.max_climb, sink: p.max_sink, speed: p.max_speed, xcKm: p.xc_distance_m != null ? p.xc_distance_m / 1000 : null, xcPts: p.xc_score, xcType: p.xc_type, site: p.takeoff_site_name, glider: p.glider_type, imported: p.source_platform, synced: Date.now() });

  function pgCompareCard(f, an) {
    const p = f.pgpilot; if (!p) return '';
    const XT = { free: 'fri flyging', free_flight: 'fri flyging', flat: 'flat trekant', flat_triangle: 'flat trekant', fai: 'FAI-trekant', fai_triangle: 'FAI-trekant', triangle: 'trekant', out_and_return: 'ut og hjem' };
    const row = (label, ours, theirs, fmt, unit = '') => {
      const d = ours != null && theirs != null ? ours - theirs : null;
      return `<tr><td>${label}</td><td class="r">${ours != null ? fmt(ours) + unit : '–'}</td><td class="r">${theirs != null ? fmt(theirs) + unit : '–'}</td><td class="r muted">${d != null && Math.abs(d) > 1e-6 ? (d > 0 ? '+' : '−') + fmt(Math.abs(d)) + unit : ''}</td></tr>`;
    };
    const sc = an.score?.best;
    return `<section class="card flush"><div class="card-head"><h2>Samme tur hos pgpilot</h2><span class="sp"></span><span class="muted small">hentet ${fmtDate(new Date(p.synced).toISOString().slice(0, 10))}${p.imported ? ` · importert dit fra ${esc(p.imported)}` : ''}</span></div>
      <table class="tbl"><thead><tr><th></th><th class="r">Flyloggen</th><th class="r">pgpilot</th><th class="r">Forskjell</th></tr></thead><tbody>
      ${row('Flytid', f.duration, p.dur, (v) => fmtDur(v))}
      ${row('Sporlengde', an.trackLength, p.dist, (v) => num(v / 1000, 1), ' km')}
      ${row('Maks høyde', an.maxAlt, p.maxAlt, (v) => num(v), ' moh')}
      ${row('Høyde over start', an.maxAboveTakeoff, p.gain, (v) => num(v), ' m')}
      ${row('Beste stig (30–60 s)', an.maxClimb60, p.climb, (v) => num(v, 1), ' m/s')}
      ${row('XC-distanse', sc ? sc.km : null, p.xcKm, (v) => num(v, 1), ' km')}
      ${row('XC-poeng', sc ? sc.points : null, p.xcPts, (v) => num(v, 1), ' p')}
      </tbody></table>
      <p class="muted small pad2">${sc && p.xcType ? `Flyloggen: ${esc(sc.type)}. pgpilot: ${esc(XT[p.xcType] || p.xcType)}. ` : ''}Forskjeller kommer av høydekilde (GPS eller baro), hvor start og landing settes, og glatting. pgpilot bruker 30 s snitt for stig, vi 60 s.</p></section>`;
  }

  // Svar fra pgpilot-koblingen (src/pgpilot.js), som tekst
  const PG_ERRORS = {
    'annen-nettleser': 'Den ble startet i en annen nettleser eller av en annen bruker. Start koblingen på nytt her.',
    'utløpt': 'Det tok for lang tid. Start koblingen på nytt.',
    'ukjent-forespørsel': 'Forespørselen er ukjent eller allerede brukt. Start koblingen på nytt.',
    'mangler-kode': 'pgpilot sendte ikke noe svar. Start koblingen på nytt.',
    access_denied: 'Du avslo tilgangen hos pgpilot.',
  };
  async function pagePgpilot() {
    const stale = pageToken();
    const q = new URLSearchParams((location.hash.split('?')[1]) || '');
    let st = { connected: false };
    try { st = await (await pgApi('/status')).json(); } catch (e) { toast(e.message); }
    if (stale()) return;
    view.innerHTML = `
      <header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger</a> › pgpilot</h1></header>
      ${q.get('ok') ? '<div class="alert ok">Koblet til pgpilot.</div>' : q.get('feil') ? `<div class="alert">Koblingen ble ikke laget. ${esc(PG_ERRORS[q.get('feil')] || `(${q.get('feil')})`)}</div>` : ''}
      <section class="card">
        <h2>Kobling</h2>
        ${st.connected ? `<p>Koblet til <b>${esc(st.name || 'pgpilot')}</b>. Tilgangen varer til ${fmtDate(new Date(st.expiresAt).toISOString().slice(0, 10))}${st.scope ? ` (${esc(st.scope)})` : ''}.</p>
          <p><button class="btn primary" id="pgsync">Hent turene fra pgpilot</button> <button class="btn" id="pgdis">Koble fra</button></p>`
        : `<p>Koble flyloggen til pgpilot.app for å hente turene dine derfra og sammenligne tallene. Du logger inn hos pgpilot og godkjenner lesetilgang.</p>
          <p><a class="btn primary" href="/api/pgpilot/connect">Koble til pgpilot</a></p>`}
        <p class="muted small">Tilgangen er bare lesing (flights:read, world:read). Tokenet lagres kryptert på serveren og sendes aldri til nettleseren. «Koble fra» trekker det tilbake hos pgpilot.
          Startsteder og luftrom fra pgpilot brukes uansett, uten kobling.</p>
      </section>
      <div id="pgres"></div>`;
    if (!st.connected) return;
    $('#pgdis').onclick = async () => { if (!confirm('Koble fra pgpilot? Tokenet trekkes tilbake og slettes.')) return; await pgApi('/disconnect', { method: 'POST' }); location.hash = '#/pgpilot'; route(); };
    $('#pgsync').onclick = async () => {
      const res = $('#pgres');
      res.innerHTML = '<section class="card"><p class="muted">Henter turene fra pgpilot …</p></section>';
      let pgl;
      try { pgl = (await (await pgApi('/flights')).json()).flights; } catch (e) { res.innerHTML = `<div class="alert">${esc(e.message)}</div>`; return; }
      // pgpilot lagrer også gåturer, bilturer og ukjent aktivitet. Ta bare med flyturer: merket «fly», eller importert fra flightlog.org.
      const all = pgl;
      pgl = all.filter((p) => (p.activity_type === 'fly' || p.source_platform === 'flightlog') && /paraglide|speedfly|hangglide|tandem/.test(p.equipment_kind || ''));
      const own = (await Store.allFlights()).filter((f) => isMine(f));
      const m = matchPg(own, pgl);
      // Lagre koblingen og tallene fra pgpilot på turene som har endret seg
      const changed = m.pairs.filter(({ f, p }) => !f.pgpilot || f.pgpilot.id !== p.id || f.pgpilot.dur !== p.duration_sec || f.pgpilot.xcPts !== p.xc_score);
      let n = 0;
      res.innerHTML = `<section class="card"><p class="muted">Kobler ${changed.length} turer …</p></section>`;
      await Promise.all(Array.from({ length: 6 }, async () => { while (changed.length) { const { f, p } = changed.pop(); f.pgpilot = pgSummary(p); await Store.putFlight(f); n++; } }));
      const noDate = (p) => !p.start_time || p.start_time < '1971';
      const sel = new Set(m.onlyPg.filter((p) => p.track_point_count > 0 && !noDate(p) && !p.dupOf).map((p) => p.id));
      const draw = () => {
        res.innerHTML = `
          <div class="kpis">
            ${kpi('Flyturer hos pgpilot', num(pgl.length), all.length > pgl.length ? `${all.length - pgl.length} andre aktiviteter er utelatt` : '')}
            ${kpi('Koblet til turer her', num(m.pairs.length), `${n} oppdatert nå`)}
            ${kpi('Bare hos pgpilot', num(m.onlyPg.length), `${m.onlyPg.filter((p) => p.track_point_count > 0).length} med spor`)}
            ${kpi('Bare her', num(m.onlyOwn.length), 'egne turer uten treff')}
          </div>
          ${m.onlyPg.length ? `<section class="card flush"><div class="card-head"><h2>Bare hos pgpilot</h2><span class="sp"></span><button class="btn primary sm" id="pgimp">Importer ${sel.size} valgte</button></div>
            <div class="hscroll"><table class="tbl"><thead><tr><th></th><th>Dato</th><th>Startsted</th><th>Vinge</th><th class="r">Tid</th><th class="r">XC</th><th>Kilde</th></tr></thead><tbody>
            ${m.onlyPg.sort((a, b) => b.start_time.localeCompare(a.start_time)).map((p) => `<tr><td><input type="checkbox" data-pg="${p.id}" ${sel.has(p.id) ? 'checked' : ''} ${p.track_point_count > 0 ? '' : 'disabled title="Ingen spor hos pgpilot"'}></td>
              <td class="nowrap">${noDate(p) ? '<span class="muted" title="pgpilot har ikke dato for turen">ukjent dato</span>' : `${fmtDate(p.start_time.slice(0, 10))} <span class="muted">${fmtClock(Date.parse(p.start_time))}</span>`}</td><td>${esc(p.takeoff_site_name || '–')}</td><td>${esc(p.glider_type || '–')}</td>
              <td class="r">${fmtDur(p.duration_sec)}</td><td class="r">${p.xc_distance_m ? num(p.xc_distance_m / 1000, 1) + ' km' : '–'}</td><td>${p.source_platform ? esc(p.source_platform) : 'pgpilot-appen'}${p.track_point_count ? '' : ' · uten spor'}${p.dupOf ? ` · <a href="#/tur/${p.dupOf.id}" title="Samme tidsrom som en tur som alt er koblet">dublett hos pgpilot</a>` : ''}</td></tr>`).join('')}
            </tbody></table></div><p class="muted small pad2">Valgte turer lastes ned som IGC fra pgpilot og går gjennom vanlig import, der du ser over startsted, vinge og synlighet før lagring.</p></section>` : ''}
          ${m.onlyOwn.length ? `<details class="card"><summary>${m.onlyOwn.length} turer finnes bare her</summary><p class="muted small">${m.onlyOwn.slice(0, 80).map((f) => `<a href="#/tur/${f.id}">${fmtDate(f.date)} ${esc(siteName(f.siteId))}</a>`).join(' · ')}</p></details>` : ''}`;
        $$('[data-pg]').forEach((c) => c.onchange = () => { c.checked ? sel.add(c.dataset.pg) : sel.delete(c.dataset.pg); $('#pgimp').textContent = `Importer ${sel.size} valgte`; });
        const imp = $('#pgimp');
        if (imp) imp.onclick = async () => {
          if (!sel.size) return;
          imp.disabled = true;
          const ids = [...sel], files = []; let k = 0, done = 0;
          await Promise.all(Array.from({ length: 4 }, async () => {
            while (k < ids.length) {
              const id = ids[k++], p = pgl.find((x) => x.id === id);
              try {
                const bytes = await (await pgApi('/igc/' + id)).arrayBuffer();
                const name = `${p.start_time.slice(0, 16).replace('T', '_').replace(':', '-')}${p.takeoff_site_name ? ' - ' + p.takeoff_site_name.replace(/[\\/:*?"<>|]/g, '') : ''}.igc`;
                const file = new File([bytes], name); file.relPath = 'pgpilot/' + name; files.push(file);
              } catch (e) { toast(e.message); }
              imp.textContent = `Henter ${++done} av ${ids.length} …`;
            }
          }));
          pendingImport = files; location.hash = '#/logg';
        };
      };
      draw();
    };
    if (q.get('ok')) $('#pgsync').click();
  }
  let pendingImport = null;
  // Turer en annen bruker har gitt deg, importeres av seg selv første gang: autoShared er turene som skal importeres
  // («fra:pilot»), og autoSave lagrer turene med spor når importen har analysert dem.
  let autoShared = null, autoSave = false;
  const shareKey = (x) => `${x.from}:${x.pilotId}`;
  async function checkShared() {
    let shares = [];
    try { shares = await Store.ext.shared(); } catch { return; }
    const done = Store.LS.get('prefs', {}).sharedDone || {};
    const todo = shares.find((x) => !done[shareKey(x)]);
    if (!todo) return;
    autoShared = shareKey(todo);
    toast(`Importerer turene ${todo.fromName} har hentet fra flightlog.org for deg …`);
    if (location.hash !== '#/flightlog') location.hash = '#/flightlog'; else route();
  }

  // ---------- flightlog.org (bokmerke til de har et API) ----------
  const FL = 'https://flightlog.org';
  const flUrl = (id) => `${FL}/fl.html?l=1&a=34&trip_id=${id}`;
  // «2026-10-30 15:44» er lokal tid
  const flTime = (s) => { const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})/.exec(s || ''); const t = m ? new Date(`${m[1]}T${m[2].padStart(2, '0')}:${m[3]}:00`).getTime() : NaN; return Number.isFinite(t) ? t : null; };
  // flightlog.org godtar datoer som «2024-01-00»: slike turer kan ikke lagres før datoen er rettet der
  const flDate = (s) => { const d = String(s || '').slice(0, 10); return /^(19[89]\d|20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : null; }; // også «0001-01-01» finnes der
  // Notatet: beskrivelsen uten statistikken GpsDump legger inn, pluss det private notatet
  const flNotes = (x) => [String(x.description || '').replace(/<[^>]+>/g, '').replace(/&lt;|&gt;/g, '').replace(/\s*(\d{4}-\d{2}-\d{2}\s*)?(pre\s*)?Flight statistics[\s\S]*$/i, '').trim(),
    x.privateNote ? 'Privat notat fra flightlog: ' + String(x.privateNote).trim() : ''].filter(Boolean).join('\n\n').slice(0, 4000);
  const flCat = (x) => (x.tandem ? 'TANDEM' : x.cls === 'SPG' ? 'SPG' : x.cls === 'HG' ? 'HG' : 'PG');
  const flSiteMap = () => Store.LS.get('prefs', {}).flightlogSites || {};

  // ---------- Klubbpiloter: andre piloters turer fra flightlog.org (bare for meg) ----------
  // flightlog har noen turer uten dag eller måned (0000-00-00, 2000-00-00)
  const extDate = (d) => !d ? '' : !/-00/.test(d) ? fmtDate(d) : /^0000/.test(d) ? 'ukjent dato' : d.slice(0, 4);
  // Landene hos flightlog.org (country_id), kontrollert mot posisjonen til startstedene i flystedsdatabasen. Andre vises som «Land <id>».
  const FL_COUNTRY = { 160: 'Norge', 203: 'Sverige', 57: 'Danmark', 72: 'Finland', 98: 'Island', 201: 'Svalbard', 81: 'Tyskland', 204: 'Sveits', 14: 'Østerrike',
    73: 'Frankrike', 105: 'Italia', 195: 'Spania', 171: 'Portugal', 215: 'Tyrkia', 56: 'Tsjekkia', 170: 'Polen', 189: 'Slovakia', 97: 'Ungarn', 53: 'Kroatia',
    27: 'Bosnia-Hercegovina', 2: 'Albania', 126: 'Nord-Makedonia', 80: 'Georgia', 193: 'Sør-Afrika', 110: 'Kenya', 30: 'Brasil', 47: 'Colombia', 43: 'Chile',
    54: 'Cuba', 60: 'Den dominikanske republikk', 223: 'USA', 38: 'Canada', 13: 'Australia', 209: 'Thailand', 100: 'Indonesia', 99: 'India', 101: 'Iran', 104: 'Israel' };
  const flCountry = (id) => FL_COUNTRY[id] || (id ? `Land ${id}` : 'Ukjent land');
  const EXT_CLS = { PG: 'PG', SPG: 'SPG', PPG: 'Paramotor', 'PPG-T': 'Paramotor tandem', HG: 'Hang', SEIL: 'Seilfly', BALLONG: 'Ballong', TANDEM: 'Tandem', ANNET: 'Annet' };
  // Posisjon for startsteder uten koordinater, fra første punkt i sporene. Serveren leser høyst 150 eldre spor per kall.
  async function estimateSites(say) {
    let read = 0;
    for (let k = 0; k < 200; k++) {
      let r;
      try { r = await Store.ext.estimateSites(); } catch { return; }
      read += r.read || 0;
      if (read) say(`Regner ut startsteder fra sporene … ${num(read)} spor lest`);
      if (!r.left) return r;
    }
  }
  async function pageClubIssues() {
    view.innerHTML = '<section class="card"><p class="muted">Sjekker avvik …</p></section>';
    const x = await Store.ext.issues();
    const noPos = (x.nocoord || []).filter((s) => s.lat == null);
    const head = `<header class="page-head"><h1><a class="crumb" href="#/klubb">Klubb</a> › <a class="crumb" href="#/klubbpiloter">Klubbpiloter</a> › Avvik</h1><span class="muted">det vi har, mot det flightlog.org har</span></header>`;
    const flTable = (l, extra) => `<div class="hscroll"><table class="tbl small"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th>${extra ? `<th>${extra[0]}</th>` : ''}<th></th></tr></thead><tbody>
      ${l.slice(0, 300).map((f) => `<tr><td class="nowrap"><a href="#/tur/x-${esc(f.tripId)}">${extDate(f.date)}</a> <span class="muted">${esc(f.time || '')}</span></td><td><a href="#/klubbpiloter/${f.pilotId}">${esc(f.pilot)}</a></td><td>${esc(f.takeoff || '–')}</td>
        ${extra ? `<td>${extra[1](f)}</td>` : ''}<td><a class="small" href="${esc(f.url)}" target="_blank" rel="noopener">flightlog ↗</a></td></tr>`).join('')}</tbody></table></div>
      ${l.length > 300 ? `<p class="muted small pad">Viser 300 av ${num(l.length)}.</p>` : ''}`;
    const byPilot = (l) => { const m = new Map(); l.forEach((f) => m.set(f.pilot, (m.get(f.pilot) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${esc(n)} ${num(c)}`).join(' · '); };
    const sec = (title, n, body, note, btn) => `<section class="card flush"><div class="card-head pad"><h2>${title} <span class="muted">(${num(n)})</span></h2><span class="sp"></span>${btn || ''}</div>
      <p class="muted small pad">${note}</p>${n ? body : '<p class="pad">Ingen.</p>'}</section>`;
    const plList = (l) => `<p class="pad">${l.map((p) => `<a href="#/klubbpiloter/${p.id}">${esc(p.name)}</a> <a class="small" href="${esc(p.url)}" target="_blank" rel="noopener">↗</a>`).join(' · ')}</p>`;
    view.innerHTML = head + `
      <div class="kpis">${kpi('Spor mangler', num(x.missing.length), 'hentes ved neste kjøring')}${kpi('Tomme spor', num(x.empty.length), 'flightlog ga ikke spor')}
        ${kpi('Uten dato', num(x.nodate.length), `${num(x.fixed.length)} rettet fra sporet`)}${kpi('Ukjent klasse', num(x.unknown.length), '')}
        ${kpi('Startsted uten koordinater', num((x.nocoord || []).length), `${num((x.nocoord || []).filter((s) => s.lat != null).length)} plassert fra sporene`)}</div>
      ${noPos.length ? `<div class="alert">⚠ ${num(noPos.length)} startsteder mangler koordinater på flightlog.org og har ingen spor å regne ut posisjonen fra. Turene derfra kan ikke plasseres ut fra startstedet, og telles ikke med i «I lufta samtidig». Se lista under.</div>` : ''}
      ${sec('Spor som mangler', x.missing.length, `<p class="pad small">${byPilot(x.missing)}</p>` + flTable(x.missing),
        'Flightlog viser at turen har spor, men det er ikke lagret her ennå. Neste kjøring av bokmerket henter disse.')}
      ${sec('Tomme spor', x.empty.length, flTable(x.empty),
        'Flightlog viste spor-ikonet, men filen hadde ingen punkter. De hoppes over ved senere kjøringer, med mindre du ber om nytt forsøk.',
        x.empty.length ? '<button class="btn sm" id="iretry">Prøv igjen ved neste kjøring</button>' : '')}
      ${sec('Turer uten fullstendig dato', x.nodate.length, `<p class="pad small">${byPilot(x.nodate)}</p>` + flTable(x.nodate, ['Spor', (f) => f.hasTrack ? (f.trackSaved === 1 ? 'lagret' : 'mangler') : '']),
        'Datoen hos flightlog er 0000-00-00 eller bare året. Som regel samleføringer for et helt år. Har turen spor, hentes datoen fra sporet når det lagres.')}
      ${sec('Dato hentet fra sporet', x.fixed.length, flTable(x.fixed, ['Hos flightlog', (f) => esc(f.flDate || '')]), 'Turer der datoen manglet hos flightlog og er hentet fra sporet.')}
      ${sec('Ukjent klasse', x.unknown.length, flTable(x.unknown, ['Ikon', (f) => esc(f.icon || '–')]), 'Klasseikonet hos flightlog er ukjent. Turene telles som «Annet».')}
      ${sec('Startsteder uten koordinater', (x.nocoord || []).length, `<div class="hscroll"><table class="tbl small"><thead><tr><th>Startsted</th><th class="r">Turer</th><th class="r">Piloter</th><th class="r">Med spor</th><th>Posisjon</th><th></th></tr></thead><tbody>
        ${(x.nocoord || []).slice(0, 300).map((s) => `<tr><td>${esc(s.name || s.startId)}</td><td class="r">${num(s.flights)}</td><td class="r">${num(s.pilots)}</td><td class="r">${num(s.tracks)}</td>
          <td class="nowrap">${s.lat != null ? `<a href="https://www.openstreetmap.org/?mlat=${+s.lat}&mlon=${+s.lon}#map=15/${+s.lat}/${+s.lon}" target="_blank" rel="noopener">${(+s.lat).toFixed(4)}, ${(+s.lon).toFixed(4)}</a> <span class="muted">fra ${num(s.fromTracks)} spor</span>` : '<span class="muted">mangler</span>'}</td>
          <td><a class="small" href="${esc(s.url)}" target="_blank" rel="noopener">flightlog ↗</a></td></tr>`).join('')}</tbody></table></div>`,
        'Startstedene er slått opp på flightlog.org, men har ingen koordinater der. De spørres ikke etter igjen. Har noen fløyet derfra med spor, regnes posisjonen ut fra første punkt i sporene (medianen, uten spor som starter mer enn 1,5 km unna). Får startstedet koordinater på flightlog.org, går de foran.',
        (x.nocoord || []).some((s) => s.tracks && s.lat == null) ? '<button class="btn sm" id="iest">Regn ut fra sporene</button>' : '')}
      ${sec('Piloter uten hele turlista', x.notFull.length, plList(x.notFull), 'Hele turlista til disse er ikke hentet, eller er satt til å hentes på nytt. Neste kjøring av bokmerket henter den.')}
      ${sec('Piloter uten turer', x.noFlights.length, plList(x.noFlights), 'Står i klubben hos flightlog, men har ingen registrerte turer.')}`;
    const eb = $('#iest');
    if (eb) eb.onclick = async () => { eb.disabled = true; await estimateSites((t) => { eb.textContent = t; }); route(); };
    const rb = $('#iretry');
    if (rb) rb.onclick = async () => { await Store.ext.retryEmpty([]); toast('De tomme sporene prøves på nytt ved neste kjøring av bokmerket'); route(); };
  }

  // NLF-id-en til klubben din, for å finne den samme klubben blant klubbene fra flightlog.org
  const myClubNlf = () => Store.club.get().then((c) => c.club?.nlf?.id || null).catch(() => null);

  // Overskrifter som sorterer en tabell. Knapper, så de også virker med tastatur. cols: [nøkkel, tekst, klasse, forklaring].
  // s: { sort, dir }, der dir er 1 (stigende) eller -1 (synkende). attr: navnet på data-attributtet til knappene.
  const sortHead = (cols, s, attr) => cols.map(([k, t, c = '', tip = '']) => `<th class="${c}"${tip ? ` title="${esc(tip)}"` : ''}${s.sort === k ? ` aria-sort="${s.dir < 0 ? 'descending' : 'ascending'}"` : ''}>`
    + `<button type="button" class="link sorthead" data-${attr}="${k}">${t}${s.sort === k ? (s.dir < 0 ? ' ▾' : ' ▴') : ''}</button></th>`).join('');
  // Et nytt klikk på samme kolonne snur rekkefølgen. En ny kolonne sorterer stigende hvis den står i asc, ellers synkende.
  const sortClick = (s, k, asc) => { s.dir = s.sort === k ? -s.dir : asc.includes(k) ? 1 : -1; s.sort = k; };
  const byVal = (v, dir) => (a, b) => { const x = v(a), y = v(b); return (typeof x === 'string' ? x.localeCompare(y, 'nb') : x - y) * dir; };

  async function pageClubPilots(pid, arg2) {
    if (pid === 'avvik') return pageClubIssues();
    if (pid) return pageClubPilot(pid, arg2);
    const stale = pageToken();
    view.innerHTML = '<section class="card"><p class="muted">Henter klubbpilotene …</p></section>';
    // Klubben som vises: fra adressen (?klubb=), sist valgte, klubben din, ellers alle
    const clubs = (await Store.ext.clubs().catch(() => [])).filter((c) => c.pilots > 0);
    let club = new URLSearchParams(location.hash.split('?')[1] || '').get('klubb') ?? Store.LS.get('prefs', {}).extClub ?? null;
    if (club === null) { const mine = await myClubNlf(); club = (clubs.find((c) => mine && c.nlf === mine) || (clubs.length === 1 ? clubs[0] : null))?.id || ''; }
    if (club && !clubs.some((c) => c.id === club)) club = '';
    const st = { cls: 'PG', pyear: '', pcls: 'alle', psort: 'n', pdir: -1, ...(Store.LS.get('prefs', {}).clubStats || {}) };
    // År og klasse fra innstillingene brukes bare når de er gyldige
    const okYear = (v) => (/^[12]\d{3}$/.test(v || '') ? String(+v) : '');
    const okCls = (v, none) => Object.keys(EXT_CLS).find((k) => k === v) || none;
    st.pyear = okYear(st.pyear); st.pcls = okCls(st.pcls, 'alle');
    // Tallene i pilotlista gjelder året og klassen som er valgt der
    const pq = () => ({ stats: 1, ...(st.pyear ? { year: st.pyear } : {}), ...(st.pcls !== 'alle' ? { cls: st.pcls } : {}) });
    const [{ pilots, years: pyears = [] }, { flights }] = await Promise.all([Store.ext.pilots(club, pq()),
      Store.ext.flights({ hidden: '1', limit: 20000, ...(club ? { club } : {}) })]);
    if (stale()) return;
    const clubSel = clubs.length < 2 ? '' : `<select id="xclub" aria-label="Klubb"><option value="">Alle klubber</option>${clubs.map((c) => `<option value="${esc(c.id)}" ${c.id === club ? 'selected' : ''}>${esc(c.short)} · ${esc(c.name)} (${num(c.pilots)})</option>`).join('')}</select>`;
    const hiddenIds = new Set(pilots.filter((p) => p.hidden).map((p) => p.id));
    const head = `<header class="page-head"><h1><a class="crumb" href="#/klubb">Klubb</a> › Klubbpiloter</h1><span class="muted">fra flightlog.org · bare synlig for deg</span><span class="sp"></span>${clubSel}<a class="btn sm" href="#/klubbpiloter/avvik">Avvik mot flightlog</a></header>`;
    if (!pilots.length) {
      view.innerHTML = head + `<section class="card"><p>Ingen klubbpiloter ennå. Velg klubben under <a href="#/flightlog">Innstillinger › flightlog.org</a> og kjør bokmerket.</p></section>`;
      return;
    }
    // Statistikk for synlige piloter: startsteder per måned (når på året flys hvert sted)
    const vis = flights.filter((f) => !hiddenIds.has(f.pilotId) && (st.cls === 'alle' || f.cls === st.cls));
    const bySite = new Map();
    vis.forEach((f) => { const k = f.takeoff || 'Ukjent'; if (!bySite.has(k)) bySite.set(k, { n: 0, sec: 0, km: 0, m: new Array(12).fill(0), pilots: new Set(), startId: f.startId }); const x = bySite.get(k); x.n += f.starts || 1; x.sec += f.durationSec || 0; x.km = Math.max(x.km, f.distanceKm || 0); if (+f.date.slice(5, 7) >= 1) x.m[+f.date.slice(5, 7) - 1] += f.starts || 1; x.pilots.add(f.pilotId); });
    const sites = [...bySite.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 30);
    const mmax = Math.max(1, ...sites.flatMap(([, x]) => x.m));
    // Per år: de siste 15 årene med turer. Starter per startsted og år, og per land og år.
    const yearOf = (f) => (/^\d{4}/.test(f.date || '') && !/^0000/.test(f.date) ? f.date.slice(0, 4) : null);
    const years = [...new Set(vis.map(yearOf).filter(Boolean))].sort().slice(-15);
    const yIdx = new Map(years.map((y, i) => [y, i]));
    const byYear = new Map(), byCountry = new Map(), yTot = years.map(() => ({ n: 0, sec: 0, pilots: new Set() }));
    vis.forEach((f) => {
      const i = yIdx.get(yearOf(f)); if (i == null) return;
      const k = f.takeoff || 'Ukjent', c = flCountry(f.countryId), n = f.starts || 1;
      if (!byYear.has(k)) byYear.set(k, new Array(years.length).fill(0)); byYear.get(k)[i] += n;
      if (!byCountry.has(c)) byCountry.set(c, { y: new Array(years.length).fill(0), n: 0 }); byCountry.get(c).y[i] += n; byCountry.get(c).n += n;
      yTot[i].n += n; yTot[i].sec += f.durationSec || 0; yTot[i].pilots.add(f.pilotId);
    });
    const ymax = Math.max(1, ...sites.flatMap(([k]) => byYear.get(k) || []));
    const countriesY = [...byCountry.entries()].sort((a, b) => b[1].n - a[1].n);
    const cmax = Math.max(1, ...countriesY.flatMap(([, x]) => x.y));
    const heat = (v, max) => `<td class="c" style="background:rgba(46,125,175,${v ? 0.12 + 0.75 * v / max : 0})">${v ? num(v) : ''}</td>`;
    const yearly = st.view === 'år';
    const best = yTot.reduce((b, t, i) => (t.n > (yTot[b]?.n || 0) ? i : b), 0);
    view.innerHTML = head + `
      <div class="kpis">${kpi('Piloter', num(pilots.length), `${num(pilots.filter((p) => p.hidden).length)} skjult`)}${kpi('Turer', num(flights.length), `${num(flights.filter((f) => f.hasTrack).length)} med spor, ${num(flights.filter((f) => f.trackSaved).length)} lagret`)}
        ${kpi('Flytid', hours(flights.reduce((a, f) => a + (f.durationSec || 0), 0)) + ' t', 'alle piloter')}${kpi('Fra', extDate(flights.map((f) => f.date).filter((d) => !/-00/.test(d)).sort()[0]), 'første tur')}</div>
      <section class="card flush"><div class="card-head pad"><h2>Startsteder ${yearly ? 'per år' : 'gjennom året'}</h2><span class="sp"></span>
        <div class="seg" id="cview"><button data-v="måned" class="${yearly ? '' : 'on'}">Måned</button><button data-v="år" class="${yearly ? 'on' : ''}">År</button></div>
        <div class="seg" id="ccls">${[['PG', 'PG'], ['SPG', 'SPG'], ['HG', 'Hang'], ['PPG', 'Paramotor'], ['SEIL', 'Seilfly'], ['alle', 'Alle']].map(([k, l]) => `<button data-v="${k}" class="${k === st.cls ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="hscroll"><table class="tbl small heat"><thead><tr><th>Startsted</th>${(yearly ? years : MONTHS).map((m) => `<th class="c">${yearly ? `'${m.slice(2)}` : m}</th>`).join('')}<th class="r">Starter</th><th class="r">Piloter</th><th class="r">Lengst</th></tr></thead><tbody>
        ${sites.map(([k, x]) => `<tr><td>${esc(k)}</td>${yearly ? (byYear.get(k) || years.map(() => 0)).map((v) => heat(v, ymax)).join('') : x.m.map((v) => heat(v, mmax)).join('')}<td class="r">${num(x.n)}</td><td class="r">${x.pilots.size}</td><td class="r">${x.km ? num(x.km, 1) + ' km' : ''}</td></tr>`).join('')}
        </tbody></table></div><p class="muted small pad">Antall starter ${yearly ? `per år (${years[0] || ''}–${years[years.length - 1] || ''})` : 'per måned, alle år,'} for de 30 mest brukte startstedene, uten skjulte piloter.</p></section>
      ${years.length ? `<section class="card flush"><div class="card-head pad"><h2>År og land</h2><span class="sp"></span><span class="muted small">Mest flydd: ${years[best]} med ${num(yTot[best].n)} starter</span></div>
        <div class="hscroll"><table class="tbl small heat"><thead><tr><th>Land</th>${years.map((y) => `<th class="c">'${y.slice(2)}</th>`).join('')}<th class="r">Starter</th></tr></thead><tbody>
        ${countriesY.slice(0, 15).map(([c, x]) => `<tr><td>${esc(c)}</td>${x.y.map((v) => heat(v, cmax)).join('')}<td class="r">${num(x.n)}</td></tr>`).join('')}
        <tr class="sum"><th>Starter</th>${yTot.map((t) => `<td class="c"><b>${t.n ? num(t.n) : ''}</b></td>`).join('')}<td class="r"><b>${num(yTot.reduce((a, t) => a + t.n, 0))}</b></td></tr>
        <tr><th>Piloter</th>${yTot.map((t) => `<td class="c">${t.pilots.size || ''}</td>`).join('')}<td></td></tr>
        <tr><th>Timer</th>${yTot.map((t) => `<td class="c">${t.sec ? hours(t.sec) : ''}</td>`).join('')}<td></td></tr>
        </tbody></table></div><p class="muted small pad">Starter per land og år, og hvor mange piloter som fløy og hvor mange timer, med klassen som er valgt over. Uten skjulte piloter.</p></section>` : ''}
      <section class="card flush"><div class="card-head pad"><h2>Piloter</h2><span class="sp"></span>
        <select id="pyear" aria-label="År for tallene"><option value="">Alle år</option>${[...new Set([...pyears, ...(st.pyear ? [st.pyear] : [])])].sort().reverse().map((y) => `<option value="${esc(y)}" ${y === st.pyear ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select>
        <select id="pcls" aria-label="Klasse for tallene"><option value="alle">Alle klasser</option>${Object.entries(EXT_CLS).map(([k, t]) => `<option value="${esc(k)}" ${k === st.pcls ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <input type="search" id="psq" placeholder="Finn pilot" aria-label="Finn pilot">
        <a class="btn sm" href="#/flysteder?${club ? 'klubb=' + esc(club) : 'alle=1'}">Flystedene på kartet</a></div><div id="ptbl"></div>
      <p class="muted small pad">Tallene gjelder året og klassen som er valgt. Skjulte piloter er ikke med i statistikken over eller i «I lufta samtidig». «Slett» fjerner piloten med alle turer og spor for godt, f.eks. hvis piloten ber om det: senere kjøringer av bokmerket hopper over piloten.</p></section>`;
    // Pilotlista: tall for året og klassen som er valgt, sortert på kolonnen du klikker på. Med et år eller en klasse
    // vises bare pilotene som har turer i utvalget.
    const PCOLS = [['name', 'Pilot'], ['club', 'Klubb'], ['n', 'Turer', 'r'], ['days', 'Dager', 'r', 'Flydager'], ['sec', 'Timer', 'r', 'Flytid i timer'],
      ['km', 'Km', 'r', 'Samlet distanse'], ['maxSec', 'Lengste', 'r', 'Lengste tur'], ['maxKm', 'Maks km', 'r', 'Lengste distanse'],
      ['sites', 'Steder', 'r', 'Startsteder'], ['saved', 'Spor', 'r', 'Lagrede spor av sporene som finnes'], ['first', 'Første', '', 'Første tur'], ['last', 'Siste', '', 'Siste tur']];
    const pval = { name: (p) => p.name, club: (p) => p.club?.short || '', first: (p) => p.first || '9999', last: (p) => p.last || '' };
    const ps = { sort: PCOLS.some(([k]) => k === st.psort) ? st.psort : 'n', dir: st.pdir === 1 ? 1 : -1 };
    const save = (x) => { Object.assign(st, x); Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubStats: { ...st } }); };
    let plist = pilots;
    // Søk i pilotlista: navnet, også navnene på sammenslåtte kontoer
    const search = () => { const v = $('#psq').value.trim().toLowerCase(); $$('tr[data-pname]').forEach((tr) => { tr.hidden = !!v && !tr.dataset.pname.includes(v); }); };
    function renderPilots() {
      const narrowed = !!st.pyear || st.pcls !== 'alle';
      const what = [st.pyear, st.pcls !== 'alle' ? EXT_CLS[st.pcls] : ''].filter(Boolean).join(', ');
      const v = pval[ps.sort] || ((p) => p[ps.sort] || 0), cmp = byVal(v, ps.dir);
      const list = plist.filter((p) => !narrowed || p.n > 0).sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name, 'nb'));
      const T = list.reduce((a, p) => ({ n: a.n + p.n, sec: a.sec + p.sec, km: a.km + (p.km || 0) }), { n: 0, sec: 0, km: 0 });
      const link = (p) => esc(`#/klubbpiloter/${p.id}` + (st.pyear ? '/' + st.pyear : '') + (st.pcls !== 'alle' ? '?klasse=' + st.pcls : ''));
      $('#ptbl').innerHTML = !list.length ? `<p class="muted pad">Ingen av pilotene har turer i utvalget (${esc(what)}).</p>` : `
        <p class="muted small pad2">${num(list.length)} ${list.length === 1 ? 'pilot' : 'piloter'} · ${num(T.n)} turer · ${hours(T.sec)} timer${T.km ? ` · ${num(T.km, 0)} km` : ''}${narrowed ? ` i utvalget (${esc(what)})` : ''}.${plist.length > list.length ? ` ${num(plist.length - list.length)} uten turer i utvalget vises ikke.` : ''} Klikk på en kolonne for å sortere.</p>
        <div class="hscroll"><table class="tbl small"><thead><tr><th>Vis</th>${sortHead(PCOLS, ps, 'ps')}<th></th></tr></thead><tbody>
        ${list.map((p) => `<tr class="${p.hidden ? 'muted' : ''}" data-pname="${esc([p.name, ...p.aliases.map((a) => a.name)].join(' ').toLowerCase())}"><td><input type="checkbox" data-ph="${esc(p.id)}" ${p.hidden ? '' : 'checked'} title="Ta med i statistikk og sammenligning" aria-label="Ta med ${esc(p.name)} i statistikken"></td>
          <td><a href="${link(p)}">${esc(p.name)}</a>${p.aliases.length ? ` <span class="muted" title="Flere flightlog-kontoer">+${p.aliases.length}</span>` : ''}</td><td>${p.club ? `<span title="${esc(p.club.name || '')}">${esc(p.club.short)}</span>` : ''}</td>
          <td class="r">${num(p.n)}</td><td class="r">${num(p.days)}</td><td class="r">${hours(p.sec)}</td><td class="r">${p.km ? num(p.km, 0) : ''}</td>
          <td class="r">${p.maxSec ? fmtDur(p.maxSec) : ''}</td><td class="r">${p.maxKm ? num(p.maxKm, 1) : ''}</td><td class="r">${num(p.sites)}</td>
          <td class="r">${num(p.saved)} / ${num(p.tracks)}</td><td class="nowrap">${extDate(p.first)}</td><td class="nowrap">${extDate(p.last)}</td>
          <td class="nowrap"><a class="small" href="${esc(p.url)}" target="_blank" rel="noopener">flightlog ↗</a> <button class="btn sm" data-pdel="${esc(p.id)}">Slett</button></td></tr>`).join('')}
        </tbody></table></div>`;
      $$('#ptbl [data-ps]').forEach((b) => b.onclick = () => { sortClick(ps, b.dataset.ps, ['name', 'club', 'first']); save({ psort: ps.sort, pdir: ps.dir }); renderPilots(); });
      $$('#ptbl [data-ph]').forEach((el) => el.onchange = async () => { await Store.ext.setHidden(el.dataset.ph, !el.checked); route(); });
      $$('#ptbl [data-pdel]').forEach((b) => b.onclick = async () => {
        const p = plist.find((x) => x.id === b.dataset.pdel);
        // Med et år eller en klasse valgt gjelder tallene i lista bare utvalget, så de står ikke i spørsmålet
        if (!confirm(`Slette ${p.name} med ${narrowed ? 'alle turer og spor' : `${p.n} turer og ${p.saved} spor`} fra flyloggen? Senere hentinger hopper over piloten.`)) return;
        await Store.ext.remove(p.id); toast(`${p.name} er slettet`); route();
      });
      search();
    }
    renderPilots();
    $('#psq').oninput = search;
    // Et annet år eller en annen klasse henter bare tallene per pilot på nytt. Bare det siste svaret brukes.
    let seq = 0;
    const refresh = async () => {
      const my = ++seq;
      try { const r = await Store.ext.pilots(club, pq()); if (!stale() && my === seq) { plist = r.pilots; renderPilots(); } } catch (e) { toast(e.message); }
    };
    $('#pyear').onchange = (e) => { save({ pyear: okYear(e.target.value) }); refresh(); };
    $('#pcls').onchange = (e) => { save({ pcls: okCls(e.target.value, 'alle') }); refresh(); };
    $('#ccls').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; save({ cls: b.dataset.v }); route(); };
    $('#cview').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; save({ view: b.dataset.v }); route(); };
    if ($('#xclub')) $('#xclub').onchange = (e) => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extClub: e.target.value }); location.hash = '#/klubbpiloter' + (e.target.value ? '?klubb=' + e.target.value : ''); };
  }

  // Én klubbpilot som en oversikt, slik forsiden er for deg: nøkkeltall, rekorder, flytimer, startsteder, vinger, år og
  // turene. For alle år eller ett år (#/klubbpiloter/<id>/<år>), og for alle klasser eller én (?klasse=SPG).
  async function pageClubPilot(pid, yearArg) {
    const stale = pageToken();
    if (!/^fl-\d{1,9}$/.test(pid)) { view.innerHTML = '<header class="page-head"><h1><a class="crumb" href="#/klubbpiloter">Klubbpiloter</a></h1></header><p>Finner ikke piloten.</p>'; return; }
    view.innerHTML = '<section class="card"><p class="muted">Henter piloten …</p></section>';
    // all=1: også piloter utenfor klubbene, som dem fra samme startsted samme dag
    const [{ pilots }, { flights }] = await Promise.all([Store.ext.pilots(''), Store.ext.flights({ hidden: '1', all: '1', limit: 20000, pilot: pid })]);
    if (stale()) return;
    const p = pilots.find((x) => x.id === pid);
    const name = p?.name || flights[0]?.pilot || 'Ukjent pilot', clubShort = p?.club?.short || flights[0]?.club || '';
    const kl = new URLSearchParams(location.hash.split('?')[1] || '').get('klasse');
    // Klassen og året fra adressen brukes bare når de er gyldige
    const cls = Object.keys(EXT_CLS).find((k) => k === kl) || '', year = /^[12]\d{3}$/.test(yearArg || '') ? String(+yearArg) : '';
    const to = (y, c) => `#/klubbpiloter/${pid}${y ? '/' + y : ''}${c ? '?klasse=' + c : ''}`;
    const yearOf = (f) => (/^\d{4}/.test(f.date || '') && !/^0000/.test(f.date) ? f.date.slice(0, 4) : null);
    const known = (f) => !/-00/.test(f.date || '');
    const inCls = flights.filter((f) => !cls || f.cls === cls);
    const l = inCls.filter((f) => !year || yearOf(f) === year);
    const years = [...new Set([...flights.map(yearOf).filter(Boolean), ...(year ? [year] : [])])].sort().reverse();
    const classes = [...new Set([...flights.map((f) => f.cls), ...(cls ? [cls] : [])])].sort();
    // Tall per gruppe (år, startsted, vinge, klasse, land): turer, starter, flydager, tid, km, lengste og siste dato
    const group = (list, key) => {
      const m = new Map();
      for (const f of list) {
        const k = key(f); if (k == null) continue;
        if (!m.has(k)) m.set(k, { n: 0, starts: 0, dates: new Set(), sec: 0, km: 0, maxSec: 0, maxKm: 0, last: '' });
        const x = m.get(k);
        x.n++; x.starts += f.starts || 1; x.sec += f.durationSec || 0; x.km += f.distanceKm || 0;
        x.maxSec = Math.max(x.maxSec, f.durationSec || 0); x.maxKm = Math.max(x.maxKm, f.distanceKm || 0);
        if (known(f)) x.dates.add(f.date);
        if ((f.date || '') > x.last) x.last = f.date;
      }
      return m;
    };
    const none = { n: 0, starts: 0, dates: new Set(), sec: 0, km: 0, maxSec: 0, maxKm: 0, last: '' };
    const T = group(l, () => 1).get(1) || none, TC = group(inCls, () => 1).get(1) || none;
    const byYear = group(inCls, yearOf);
    const sites = [...group(l, (f) => f.takeoff || 'Ukjent startsted')].sort((a, b) => b[1].starts - a[1].starts);
    const wings = [...group(l, (f) => f.glider || 'Ukjent vinge')].sort((a, b) => b[1].sec - a[1].sec || b[1].n - a[1].n);
    const byCls = [...group(l, (f) => f.cls || 'ANNET')].sort((a, b) => b[1].n - a[1].n);
    const byLand = [...group(l, (f) => flCountry(f.countryId))].sort((a, b) => b[1].n - a[1].n);
    // Rekorder. Turene kommer med nyeste dato først.
    const top = (g) => l.reduce((b, f) => ((g(f) || 0) > (b ? g(b) || 0 : 0) ? f : b), null);
    const longest = top((f) => f.durationSec), farthest = top((f) => f.distanceKm);
    const dated = l.filter(known), last = dated[0] || l[0], first = dated[dated.length - 1];
    const rec = (label, f, value, sub = (x) => extDate(x.date)) => (f ? `<a class="rec" href="#/tur/x-${esc(f.tripId)}"><span>${label}</span><b>${value(f)}</b><em>${esc(f.takeoff || 'Ukjent startsted')}</em><em>${sub(f)}</em></a>` : '');
    const records = rec('Lengste tur', longest, (f) => fmtDur(f.durationSec)) + rec('Lengste distanse', farthest, (f) => num(f.distanceKm, 1) + ' km')
      + (first !== last ? rec('Første tur', first, (f) => extDate(f.date), (f) => fmtDur(f.durationSec)) : '') + rec('Siste tur', last, (f) => extDate(f.date), (f) => fmtDur(f.durationSec));
    // Flytimer per måned for et år, ellers per år: de siste 15 årene fram til siste år med turer, også år uten turer
    const span = years.length ? Array.from({ length: Math.min(15, +years[0] - +years[years.length - 1] + 1) }, (_, i) => String(+years[0] - i)) : [];
    const chart = year
      ? Charts.bars(MONTHS.map((m, i) => ({ label: m, value: l.filter((f) => +(f.date || '').slice(5, 7) === i + 1).reduce((a, f) => a + (f.durationSec || 0), 0) / 3600 })), { unit: 't' })
      : Charts.bars(span.reverse().map((y) => ({ label: `'${y.slice(2)}`, title: y, value: (byYear.get(y)?.sec || 0) / 3600 })), { unit: 't' });
    const outside = year ? l.filter((f) => !/^\d{4}-(0[1-9]|1[0-2])/.test(f.date || '')).length : l.filter((f) => !yearOf(f)).length;
    const what = [year || 'alle år', cls ? EXT_CLS[cls] : ''].filter(Boolean).join(', ');
    const yearSel = `<select id="pyr" aria-label="År"><option value="">Alle år</option>${years.map((y) => `<option value="${esc(y)}" ${y === year ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select>`;
    const clsSel = classes.length > 1 ? `<select id="pkl" aria-label="Klasse"><option value="">Alle klasser</option>${classes.map((c) => `<option value="${esc(c)}" ${c === cls ? 'selected' : ''}>${esc(EXT_CLS[c] || c)}</option>`).join('')}</select>` : '';
    const sum = (x, label, href) => `<tr class="sum"><th>${href ? `<a href="${esc(href)}">${label}</a>` : label}</th><td class="r"><b>${num(x.n)}</b></td><td class="r"><b>${num(x.dates.size)}</b></td><td class="r"><b>${hours(x.sec)}</b></td><td class="r"><b>${x.km ? num(x.km, 0) : ''}</b></td><td class="r"><b>${x.maxSec ? fmtDur(x.maxSec) : ''}</b></td></tr>`;
    view.innerHTML = `<header class="page-head"><h1><a class="crumb" href="#/klubb">Klubb</a> › <a class="crumb" href="#/klubbpiloter">Klubbpiloter</a> › ${esc(name)}${clubShort ? ` <span class="badge"${p?.club?.name ? ` title="${esc(p.club.name)}"` : ''}>${esc(clubShort)}</span>` : ''}</h1>
        <div class="actions">${yearSel}${clsSel}${p ? `<button class="btn sm" id="prefetch">Hent turlista på nytt</button> <a class="btn sm" href="${esc(p.url)}" target="_blank" rel="noopener">flightlog.org ↗</a>` : ''}</div></header>
      <p class="muted small">Fra flightlog.org, bare synlig for deg. Tallene gjelder ${esc(what)}.</p>
      <section class="kpis">
        ${kpi('Turer', num(T.n), `${num(T.starts)} starter · ${num(T.dates.size)} flydager`)}
        ${kpi('Flytid', hours(T.sec) + ' t', T.n ? 'snitt ' + fmtDur(T.sec / T.n) : '')}
        ${kpi('Distanse', num(T.km, 0) + ' km', T.maxKm ? 'lengste ' + num(T.maxKm, 1) + ' km' : '')}
        ${kpi('Startsteder', num(sites.length), sites[0] ? 'mest ' + esc(sites[0][0]) : '')}
      </section>
      ${records ? `<section class="records">${records}</section>` : ''}
      <div class="grid2">
        <section class="card"><h2>Flytimer ${year ? 'per måned, ' + esc(year) : 'per år'}</h2>${chart}${outside ? `<p class="muted small">${num(outside)} ${outside === 1 ? 'tur' : 'turer'} uten ${year ? 'måned' : 'år'} er ikke med.</p>` : ''}</section>
        <section class="card flush"><div class="card-head pad"><h2>Startsteder</h2><span class="sp"></span><a class="small" href="#/flysteder?pilot=${esc(pid)}">Se på kartet →</a></div>
          <div id="psites"></div></section>
      </div>
      <div class="grid2">
        <section class="card flush"><h2 class="pad">Per år${cls ? ', ' + esc(EXT_CLS[cls]) : ''}</h2>
          <div id="pyears"></div></section>
        <section class="card flush"><h2 class="pad">Vinger</h2>
          <div id="pwings"></div>
          <p class="small pad"><b>Klasser:</b> ${byCls.map(([k, x]) => `${esc(EXT_CLS[k] || k)} <span class="muted">${num(x.n)}</span>`).join(' · ') || '–'}<br>
            <b>Land:</b> ${byLand.map(([k, x]) => `${esc(k)} <span class="muted">${num(x.n)}</span>`).join(' · ') || '–'}</p></section>
      </div>
      <section class="card flush"><div class="card-head pad"><h2>Turer</h2><span class="sp"></span><span class="muted small">Klikk på en kolonne for å sortere</span></div><div id="ptrips"></div></section>
      ${p ? `<section class="card"><h2>Kontoer</h2><div class="small">${p.aliases.length ? `<p>Slått sammen med: ${p.aliases.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)} (flightlog ${esc(a.extId)}) ↗</a> <button class="btn sm" data-unmerge="${esc(a.id)}">Skill ut</button>`).join(' · ')}</p>` : ''}
          <p><label>Samme person som <select id="pmerge"><option value="">Velg pilot …</option>${pilots.filter((x) => x.id !== p.id).sort((a, b) => a.name.localeCompare(b.name, 'nb')).map((x) => `<option value="${esc(x.id)}">${esc(x.name)} (${num(x.n)} turer)</option>`).join('')}</select></label>
          <button class="btn sm" id="pmergebtn">Slå sammen</button></p><p class="muted">Turene til piloten du velger, flyttes hit, og senere hentinger fra den kontoen havner også her.</p>
          ${Store.me?.owner ? `<p><label>Gi turene til brukeren <select id="plink"><option value="">Ingen</option></select></label></p>
          <p class="muted">Når piloten har fått tilgang under Innstillinger › Brukere, kan du gi turene du har hentet, til den brukeren, også før første innlogging.
            Det er en kopi: du beholder dine. Turene importeres i loggen til piloten første gang piloten åpner Flylogg, med spor, vinge og startsted, men uten kommentarer.</p>` : ''}</div></section>` : ''}`;
    // Startsteder, år og vinger, sortert på kolonnen du klikker på. Lange lister viser de første og en knapp for resten.
    const gval = (k) => ({ k: ([key]) => key, days: ([, x]) => x.dates.size, last: ([, x]) => x.last || '' }[k] || (([, x]) => x[k] || 0));
    function sortTable(id, cols, rows, st, row, { limit = Infinity, foot = '' } = {}) {
      const draw = () => {
        const cmp = byVal(gval(st.sort), st.dir), list = [...rows].sort((a, b) => cmp(a, b) || String(a[0]).localeCompare(String(b[0]), 'nb'));
        const shown = st.all ? list : list.slice(0, limit);
        $(id).innerHTML = !list.length ? '<p class="muted pad">Ingen turer.</p>' : `<div class="hscroll"><table class="tbl small"><thead><tr>${sortHead(cols, st, 'ts')}</tr></thead><tbody>
          ${shown.map(row).join('')}${foot}</tbody></table></div>${list.length > shown.length ? `<p class="pad2"><button class="btn sm" data-tall>Vis alle ${num(list.length)}</button></p>` : ''}`;
        $$(`${id} [data-ts]`).forEach((b) => b.onclick = () => { sortClick(st, b.dataset.ts, ['k']); draw(); });
        const all = $(`${id} [data-tall]`); if (all) all.onclick = () => { st.all = true; draw(); };
      };
      draw();
    }
    sortTable('#psites', [['k', 'Startsted'], ['starts', 'Starter', 'r'], ['sec', 'Timer', 'r'], ['maxKm', 'Maks km', 'r'], ['last', 'Siste']], sites, { sort: 'starts', dir: -1 },
      ([k, x]) => `<tr><td>${esc(k)}</td><td class="r">${num(x.starts)}</td><td class="r">${hours(x.sec)}</td><td class="r">${x.maxKm ? num(x.maxKm, 1) : ''}</td><td class="nowrap">${extDate(x.last)}</td></tr>`, { limit: 10 });
    sortTable('#pyears', [['k', 'År'], ['n', 'Turer', 'r'], ['days', 'Dager', 'r'], ['sec', 'Timer', 'r'], ['km', 'Km', 'r'], ['maxSec', 'Lengste', 'r']],
      years.filter((y) => byYear.has(y)).map((y) => [y, byYear.get(y)]), { sort: 'k', dir: -1 },
      ([y, x]) => `<tr class="${y === year ? 'mine' : ''}"><td><a href="${esc(to(y, cls))}">${esc(y)}</a></td><td class="r">${num(x.n)}</td><td class="r">${num(x.dates.size)}</td><td class="r">${hours(x.sec)}</td><td class="r">${x.km ? num(x.km, 0) : ''}</td><td class="r">${x.maxSec ? fmtDur(x.maxSec) : ''}</td></tr>`,
      { foot: sum(TC, 'Alle år', year ? to('', cls) : '') });
    if (wings.length) sortTable('#pwings', [['k', 'Vinge'], ['n', 'Turer', 'r'], ['sec', 'Timer', 'r'], ['last', 'Siste']], wings, { sort: 'sec', dir: -1 },
      ([k, x]) => `<tr><td>${esc(k)}</td><td class="r">${num(x.n)}</td><td class="r">${hours(x.sec)}</td><td class="nowrap">${extDate(x.last)}</td></tr>`, { limit: 8 });
    // Turene i utvalget, sortert på kolonnen du klikker på. De første 100 vises, og flere kan hentes fram.
    const FCOLS = [['date', 'Dato'], ['cls', 'Klasse'], ['takeoff', 'Startsted'], ['glider', 'Vinge'], ['starts', 'Starter', 'r'], ['sec', 'Tid', 'r'], ['km', 'km', 'r']];
    const fval = { date: (f) => `${f.date || ''} ${f.time || ''}`, cls: (f) => EXT_CLS[f.cls] || f.cls || '', takeoff: (f) => f.takeoff || '', glider: (f) => f.glider || '',
      starts: (f) => f.starts || 1, sec: (f) => f.durationSec || 0, km: (f) => f.distanceKm || 0 };
    const fs = { sort: 'date', dir: -1, shown: 100 };
    function renderTrips() {
      const cmp = byVal(fval[fs.sort], fs.dir);
      const rows = [...l].sort((a, b) => cmp(a, b) || fval.date(b).localeCompare(fval.date(a)));
      $('#ptrips').innerHTML = !rows.length ? '<p class="muted pad">Ingen turer i utvalget.</p>' : `<div class="hscroll"><table class="tbl small"><thead><tr>${sortHead(FCOLS, fs, 'fs')}<th>Spor</th></tr></thead><tbody>
        ${rows.slice(0, fs.shown).map((f) => `<tr><td class="nowrap"><a href="#/tur/x-${esc(f.tripId)}">${extDate(f.date)}</a> <span class="muted">${esc(f.time || '')}</span>${f.dateFrom === 'spor' ? ` <span class="muted" title="Datoen mangler hos flightlog (${esc(f.flDate)}) og er hentet fra sporet">*</span>` : ''}</td>
          <td>${esc(EXT_CLS[f.cls] || f.cls)}</td><td>${esc(f.takeoff || '–')}</td><td>${esc(f.glider || '')}</td><td class="r">${num(f.starts || 1)}</td><td class="r">${fmtDur(f.durationSec)}</td><td class="r">${f.distanceKm ? num(f.distanceKm, 1) : ''}</td>
          <td>${f.trackSaved ? 'lagret' : f.hasTrack ? '<span class="muted">mangler</span>' : ''} <a class="small" href="${esc(f.url)}" target="_blank" rel="noopener" aria-label="Turen hos flightlog.org">↗</a></td></tr>`).join('')}
        </tbody></table></div>${rows.length > fs.shown ? `<p class="pad2"><button class="btn sm" id="pmore">Vis ${num(Math.min(200, rows.length - fs.shown))} til</button> <span class="muted small">${num(fs.shown)} av ${num(rows.length)} vises</span></p>` : ''}`;
      $$('#ptrips [data-fs]').forEach((b) => b.onclick = () => { sortClick(fs, b.dataset.fs, ['cls', 'takeoff', 'glider']); renderTrips(); });
      const more = $('#pmore'); if (more) more.onclick = () => { fs.shown += 200; renderTrips(); };
    }
    renderTrips();
    $('#pyr').onchange = (e) => { location.hash = to(years.find((y) => y === e.target.value) || '', cls); };
    if ($('#pkl')) $('#pkl').onchange = (e) => { location.hash = to(year, classes.find((c) => c === e.target.value) || ''); };
    if (!p) return;
    if ($('#plink')) {
      // Brukerne, og tilgangene som ikke er brukt ennå (personen har ikke logget inn)
      Promise.all([Store.members.users(), Store.members.access().catch(() => ({ invites: [] }))]).then(([{ users }, { invites }]) => {
        const sel = $('#plink'); if (!sel) return;
        const list = [...users.filter((u) => !u.me).map((u) => ({ id: u.id, name: u.name || u.id })),
          ...(invites || []).filter((i) => !i.used).map((i) => ({ id: 'inv:' + i.id, name: `${i.name} (har ikke logget inn ennå)` }))].sort((a, b) => a.name.localeCompare(b.name, 'nb'));
        sel.insertAdjacentHTML('beforeend', list.map((u) => `<option value="${esc(u.id)}" ${u.id === p.linkedUser ? 'selected' : ''}>${esc(u.name)}</option>`).join(''));
        if (p.linkedUser && !list.some((u) => u.id === p.linkedUser)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(p.linkedUser)}" selected>Bruker som er fjernet</option>`);
      }).catch(() => {});
      $('#plink').onchange = async (e) => {
        const sel = e.target, u = sel.value, label = sel.options[sel.selectedIndex].textContent;
        sel.disabled = true;
        try { await Store.ext.link(p.id, u || null); p.linkedUser = u || null; toast(u ? `${label} kan nå importere turene til ${p.name}` : `Turene til ${p.name} er ikke lenger gitt til noen`); }
        catch (err) { sel.value = p.linkedUser || ''; toast('Kunne ikke lagre: ' + err.message); }
        finally { sel.disabled = false; }
      };
    }
    $('#prefetch').onclick = async () => { await Store.ext.refetch(p.id); toast(`Hele turlista til ${p.name} hentes på nytt neste gang du kjører bokmerket`); };
    $('#pmergebtn').onclick = async () => {
      const o = pilots.find((x) => x.id === $('#pmerge').value); if (!o) return;
      if (!confirm(`Slå sammen ${o.name} (${o.n} turer) med ${p.name}?`)) return;
      await Store.ext.merge(o.id, p.id); toast(`${o.name} er slått sammen med ${p.name}`); route();
    };
    $$('[data-unmerge]').forEach((b) => b.onclick = async () => {
      if (!confirm('Skille ut kontoen igjen? Turene flyttes tilbake neste gang du kjører bokmerket.')) return;
      await Store.ext.unmerge(b.dataset.unmerge); toast('Skilt ut. Kjør bokmerket for å hente turene på nytt.'); route();
    });
  }

  // Klubbene hos flightlog.org under Innstillinger: valgte først, med søk. Et valg lagres med en gang.
  function renderFlClubs(clubs) {
    const box = $('#flclubs'), info = $('#flclubn');
    if (!box || !info) return;
    const picked = clubs.filter((c) => c.harvest);
    info.textContent = !clubs.length ? 'Kjør bokmerket én gang, så kommer lista over klubbene på flightlog.org her.'
      : `${picked.length ? `${picked.length} ${picked.length === 1 ? 'klubb' : 'klubber'} valgt: ${picked.map((c) => c.short).join(', ')}.` : 'Ingen klubber valgt.'} Lista kommer fra flightlog.org og oppdateres når du kjører bokmerket.`;
    if (!clubs.length) { box.innerHTML = ''; return; }
    const q = ($('#flclubq')?.value || '').trim().toLowerCase();
    box.innerHTML = `<p class="row-actions"><input type="search" id="flclubq" placeholder="Finn klubb" aria-label="Finn klubb" value="${esc(q)}">
        <button class="btn sm" id="flcall" title="Velger alle klubbene som vises i lista">Velg alle</button>
        <button class="btn sm" id="flcnone" title="Fjerner valget på alle klubbene som vises i lista">Fjern alle</button></p>
      <div class="scroll"><table class="tbl small"><thead><tr><th>Hent</th><th>Klubb</th><th>Kortnavn</th><th class="r" title="Piloter i klubben på flightlog.org">Piloter</th><th class="r" title="Piloter som er hentet hit">Hentet</th><th>Sist hentet</th></tr></thead><tbody>
      ${clubs.map((c) => `<tr data-name="${esc(String(c.name || '').toLowerCase())}"${q && !String(c.name || '').toLowerCase().includes(q) ? ' hidden' : ''}>
        <td><input type="checkbox" data-flc="${esc(c.id)}" ${c.harvest ? 'checked' : ''} aria-label="Hent ${esc(c.name || c.id)}"></td>
        <td>${esc(c.name || c.id)}</td><td><span class="badge" title="${c.nlf ? 'Fra klubblista til NLF' : 'Laget av navnet'}">${esc(c.short)}</span></td>
        <td class="r">${c.members ?? ''}</td><td class="r">${c.pilots ? num(c.pilots) : ''}</td><td class="nowrap">${c.lastRun ? fmtDate(new Date(c.lastRun).toISOString().slice(0, 10)) : ''}</td></tr>`).join('')}
      </tbody></table></div>`;
    $('#flclubq').oninput = (e) => { const v = e.target.value.trim().toLowerCase(); $$('#flclubs tr[data-name]').forEach((tr) => { tr.hidden = !!v && !tr.dataset.name.includes(v); }); };
    // «Velg alle» og «Fjern alle» gjelder klubbene som vises, så søket kan snevre inn utvalget
    const bulk = async (on) => {
      const ids = $$('#flclubs tr[data-name]').filter((tr) => !tr.hidden).map((tr) => tr.querySelector('[data-flc]').dataset.flc)
        .filter((id) => !!clubs.find((x) => x.id === id)?.harvest !== on);
      if (!ids.length) { toast(on ? 'Alle klubbene i lista er allerede valgt' : 'Ingen av klubbene i lista er valgt'); return; }
      const n = `${ids.length} ${ids.length === 1 ? 'klubb' : 'klubber'}`;
      if (on && !confirm(`Velge ${n} til? Første gang hentes hele historikken til hver pilot, så det tar lang tid med mange klubber.`)) return;
      if (!on && !confirm(`Fjerne valget på ${n}? Det som er hentet, blir liggende.`)) return;
      try {
        renderFlClubs(await Store.ext.setClubs(ids, on));
        toast(on ? `${n} hentes neste gang du kjører bokmerket` : `${n} hentes ikke lenger. Det som er hentet, blir liggende.`);
      } catch (e) { toast(e.message); }
    };
    $('#flcall').onclick = () => bulk(true);
    $('#flcnone').onclick = () => bulk(false);
    $$('[data-flc]').forEach((el) => el.onchange = async () => {
      const c = clubs.find((x) => x.id === el.dataset.flc);
      try {
        renderFlClubs(await Store.ext.setClub(el.dataset.flc, el.checked));
        toast(el.checked ? `${c.name} hentes neste gang du kjører bokmerket` : `${c.name} hentes ikke lenger. Det som er hentet, blir liggende.`);
      } catch (e) { el.checked = !el.checked; toast(e.message); }
    });
  }

  async function pageFlightlog() {
    // Bokmerket laster koden fra flyloggen hver gang (beslutning 0009). Reserven har hele koden i lenken.
    const code = window.FLIGHTLOG_BOOKMARK(location.origin), full = window.FLIGHTLOG_BOOKMARK(location.origin, true);
    view.innerHTML = `
      <header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger</a> › flightlog.org</h1></header>
      <section class="card">
        <h2>Hent turene dine</h2>
        <ol class="steps">
          <li>Dra knappen under til bokmerkelinja i nettleseren (én gang).</li>
          <li>Gå til <a href="${FL}/" target="_blank" rel="noopener">flightlog.org</a> og logg inn.</li>
          <li>Trykk på bokmerket. Det åpner flyloggen i et nytt vindu og sender turene hit.</li>
        </ol>
        <p><a class="btn primary" id="flbm">Hent fra flightlog.org</a></p>
        ${code !== full ? `<p class="muted small">Bokmerket henter siste versjon fra flyloggen hver gang du bruker det, så du må bare dra det én gang.
          Får du en melding om at det ikke kunne lastes, kan du dra <a id="flbmfull">bokmerket med all koden</a> til bokmerkelinja i stedet.
          Det må dras på nytt når bokmerket endres.</p>` : ''}
        <p><label>Flystedsdatabase <select id="fldb">${[['', 'Ikke hent'], ['mine', 'Landene jeg har fløyet i'], ['all', 'Alle land (tar lang tid)']].map(([k, v]) => `<option value="${k}" ${k === (Store.LS.get('prefs', {}).flDb ?? 'mine') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <span class="muted small" id="fldbn"></span></p>
        <p class="muted small">Bokmerket henter også detaljene fra hver startstedsside (region, startretninger, lenke, foto og høydeforskjellen som er skrevet inn der), for alle startstedene i databasen. Første gang tar det flere timer; stopper det, fortsetter neste kjøring der det slapp.</p>
        <h3>Klubbenes turer</h3>
        <p class="muted small" id="flclubn">Henter klubbene …</p>
        <div id="flclubs"></div>
        <p><a class="small" href="#/klubbpiloter">Se klubbpilotene →</a></p>
        <p class="muted small">Klubbenes turer er alle de offentlige turene til pilotene i klubbene du velger på flightlog.org, med pilot, vinge, startsted og spor.
          Første gang hentes hele historikken til hver pilot (alle sider, alle år og land). Senere hentes bare nye turer fra klubbens turliste,
          og hele historikken til nye piloter. Kommentarene tas ikke med. Bare du ser dem, og de er aldri med i det åpne API-et.
          Første gang tar det lang tid med mange klubber. Lukker du vinduet, fortsetter bokmerket der det slapp neste gang.</p>
        <p class="muted small">Bokmerket kjører på flightlog.org i din egen økt, også for private turer, og flyloggen ser aldri innloggingen din.
          Det laster ned eksporten med alle turene, og henter bare de startstedene og sporene (KML) som mangler her.
          flightlog.org har ikke noe API ennå, så dette er en midlertidig løsning. Vinge, klasse og startsted fra flightlog.org er fasit.</p>
      </section>
      <div id="flold"></div><div id="flres"></div>`;
    $('#flbm').setAttribute('href', code);
    if ($('#flbmfull')) $('#flbmfull').setAttribute('href', full);
    Store.ext.clubs().then(renderFlClubs).catch(() => renderFlClubs([]));
    $('#fldb').onchange = (e) => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flDb: e.target.value }); };
    Store.flSites.stats().then((st) => { if ($('#fldbn')) $('#fldbn').textContent = st.total ? `${num(st.total)} startsteder fra ${st.countries.length} land i databasen nå.` : 'Databasen er tom.'; }).catch(() => {});
    $$('#flbm, #flbmfull').forEach((a) => { a.onclick = (e) => { e.preventDefault(); toast('Dra lenken til bokmerkelinja, og trykk på bokmerket på flightlog.org.'); }; });

    const res = $('#flres'), siteInfo = new Map(), kml = new Map(), fails = [];
    let list = [], plan = null;
    const show = (t) => { res.innerHTML = `<section class="card"><p class="muted">${t}</p></section>`; };
    if (!window.opener) { sharedFromOthers(); return; }
    let total = 0, dbSaved = 0, clubQ = Promise.resolve(), clubP = new Set(), clubActive = 0, clubWait = [], clubN = 0, clubTracks = 0, clubSaved = 0, clubFail = 0, clubOn = false, bmV = 0;
    let clubSites = new Map(), sitesOk = 0, sitesNo = 0, detailsSaved = 0, detailsLeft = 0;
    const clubsDone = [], clubsPrev = [];
    // Versjonen av meldingene fra bokmerket. Et eldre bokmerke virker, men henter tregere og må dras på nytt.
    const BM_V = 7;
    // Klubbens turliste for i fjor: hver gang i januar–mars (turer fra i fjor logges sent), ellers når den er eldre enn en uke
    const needPrev = (x) => new Date().getMonth() < 3 || !x.prevRun || Date.now() - x.prevRun > 7 * 864e5;
    show('Venter på turene fra flightlog.org …');
    const onMsg = async (e) => {
      if (e.origin !== FL || e.source !== window.opener || !e.data || typeof e.data.type !== 'string') return;
      const d = e.data;
      if (d.type === 'flylogg-hello') { if (!plan) window.opener.postMessage({ type: 'flylogg-ready' }, FL); return; }
      if (d.type === 'flylogg-list' && Array.isArray(d.flights)) {
        // Bokmerket venter på svaret. Mens flyloggen jobber, sier den fra hvert 5. sekund, og en feil sendes tilbake.
        const beat = setInterval(() => window.opener?.postMessage({ type: 'flylogg-busy' }, FL), 5000);
        try {
        list = d.flights.filter((x) => x && /^\d+$/.test(String(x.tripId)));
        show(`Sammenligner ${num(list.length)} turer fra flightlog.org med turene her …`);
        if (Array.isArray(d.wings)) applyOwnedWings(d.wings);
        plan = await planFl(list);
        show('Finner klubbene og startstedene som skal hentes …');
        const dbMode = Store.LS.get('prefs', {}).flDb ?? 'mine';
        const countries = dbMode === 'all' ? ['all'] : dbMode === 'mine' ? [...new Set(['160', ...list.map((x) => String(x.countryId || '')).filter((x) => /^\d+$/.test(x))])] : [];
        let skipCountries = [], dbCountries = [];
        try { dbCountries = (await Store.flSites.stats()).countries.filter((c) => c.n > 0).map((c) => String(c.country_id)); skipCountries = dbCountries; } catch { /* henter alt */ }
        // Detaljer fra startstedssidene (region, retninger, lenke, foto …) for alle startstedene i databasen som mangler dem.
        // Lagres underveis, så stopper hentingen, fortsetter neste kjøring der den slapp.
        let details = [];
        if (dbMode && dbCountries.length) {
          try { const r = await Store.flSites.missingDetails(dbCountries); details = r.sites; detailsLeft = r.left - r.sites.length; } catch { /* hoppes over */ }
        }
        // Klubbene: lista over klubbene i Norge hentes hver gang (til valget over), pilotene bare for de valgte klubbene.
        // Et bokmerke fra før det kunne hente flere klubber (uten v), får ingen klubber, bare beskjed om å legge det inn på nytt.
        let club = null;
        try {
          let c = await Store.ext.sync();
          if (/^\d+$/.test(String(d.user || '')) && (!c || c.selfId !== String(d.user))) c = await Store.ext.setSync({ selfId: String(d.user) });
          const picked = (c?.clubs || []).filter((x) => x.harvest);
          bmV = +d.v || 0;
          if (d.v >= 2) {
            club = { clubs: picked.map((x) => ({ clubId: x.id, countryId: x.countryId, name: x.name, prevYear: needPrev(x) })), countries: [...new Set(['160', ...picked.map((x) => x.countryId)])],
              donePilots: c?.donePilots || [], starts: picked.length ? await startsToScan(list) : [] };
          } else if (picked.length) {
            $('#flold').innerHTML = '<div class="alert">Bokmerket ditt er fra før det kunne hente flere klubber, så klubbene hoppes over denne gangen. Dra knappen «Hent fra flightlog.org» til bokmerkelinja på nytt, og bruk det nye bokmerket neste gang.</div>';
          }
          if (d.v === 2 && picked.length) {
            $('#flold').innerHTML = '<div class="alert">Bokmerket ditt slår ikke opp startstedene til klubbene. Dra knappen «Hent fra flightlog.org» til bokmerkelinja på nytt, og bruk det nye bokmerket neste gang.</div>';
          } else if (d.v >= 3 && d.v < BM_V) {
            $('#flold').innerHTML = `<div class="alert">Bokmerket ditt er en eldre versjon, som henter tregere. Dra knappen «Hent fra flightlog.org» til bokmerkelinja på nytt, slett det gamle, og bruk det nye neste gang.${code !== full ? ' Det nye henter alltid siste versjon, så da slipper du å dra det på nytt senere.' : ''}</div>`;
          }
        } catch { /* ingen klubber */ }
        clubOn = !!(club && (club.clubs.length || club.starts.length));
        window.opener.postMessage({ type: 'flylogg-want', tracks: plan.tracks, sites: plan.sitesNeeded, countries, skipCountries, club, details }, FL);
        show(`${list.length} turer på flightlog.org. ${plan.matched} finnes her. Henter ${plan.sitesNeeded.length} startsteder og ${plan.tracks.length} spor …`);
        } catch (err) {
          const msg = `Flyloggen stoppet før hentingen: ${err?.message || err}`;
          res.innerHTML = `<div class="alert">${esc(msg)}</div>`;
          window.opener?.postMessage({ type: 'flylogg-error', message: msg }, FL);
        } finally { clearInterval(beat); }
      } else if (d.type === 'flylogg-start') { total = (+d.sites || 0) + (+d.tracks || 0); }
      else if (d.type === 'flylogg-site' && d.site && /^\d+$/.test(String(d.site.startId))) siteInfo.set(String(d.site.startId), d.site);
      else if (d.type === 'flylogg-track' && /^\d+$/.test(String(d.tripId)) && typeof d.kml === 'string' && d.kml.length < 15e6) {
        kml.set(String(d.tripId), d.kml);
        show(`Henter fra flightlog.org … ${siteInfo.size + kml.size + fails.length} av ${total}`);
      } else if (d.type === 'flylogg-sitedb' && Array.isArray(d.sites)) {
        let saved = 0;
        for (let i = 0; i < d.sites.length; i += 500) saved += (await Store.flSites.save(d.sites.slice(i, i + 500))).saved || 0;
        dbSaved += saved;
        show(`Flystedsdatabasen: land ${+d.index || 0} av ${+d.of || 0}, ${num(dbSaved)} startsteder lagret …`);
      } else if (d.type === 'flylogg-sitedetails' && Array.isArray(d.sites)) {
        try { detailsSaved += (await Store.flSites.saveDetails(d.sites.slice(0, 200))).saved || 0; } catch (e) { fails.push(`startstedsdetaljer: ${esc(e.message)}`); }
        show(`Detaljer om startstedene: ${num(detailsSaved)} lagret${detailsLeft > 0 ? `, ${num(detailsLeft)} gjenstår til neste kjøring` : ''} …`);
      } else if (d.type === 'flylogg-club-page' && /^\w{1,20}$/.test(String(d.id)) && typeof d.html === 'string' && d.html.length < 6e6) {
        // Bokmerket henter siden, serveren tolker den. Svaret styrer neste side.
        let r = {};
        try { r = await Store.ext.page({ kind: d.kind, uid: d.uid, club: d.club, html: d.html, startId: d.startId, countryId: d.countryId, dates: d.dates }); } catch (e) { fails.push(`klubbside: ${esc(e.message)}`); }
        clubN += r.saved || 0;
        window.opener.postMessage({ type: 'flylogg-club-ok', id: d.id, ...r }, FL);
        if (d.kind === 'clubs') Store.ext.clubs().then(renderFlClubs).catch(() => {});
        show(`Klubbenes turer: ${num(clubN)} nye eller endrede …`);
      } else if (d.type === 'flylogg-club-done' && /^\d+$/.test(String(d.club))) {
        clubsDone.push(String(d.club));
        if (d.prevYear === true) clubsPrev.push(String(d.club));
      } else if (d.type === 'flylogg-club-listed') {
        await clubQ;
        const miss = (await Store.ext.missingTracks()).trips;
        clubTracks = miss.length;
        // Startstedene klubbturene bruker, men som mangler i flystedsdatabasen. Bare det nye bokmerket (v3) slår dem opp.
        const sites = bmV >= 3 ? await Store.ext.missingSites().catch(() => []) : [];
        clubSites = new Map(sites.map((s) => [s.startId, s]));
        window.opener.postMessage({ type: 'flylogg-club-want', tracks: miss, sites: sites.map((s) => ({ startId: s.startId, countryId: s.countryId })) }, FL);
        show(`Klubbenes turer: ${num(clubN)} nye eller endrede. Slår opp ${num(sites.length)} startsteder og henter ${num(miss.length)} spor …`);
      } else if (d.type === 'flylogg-club-site' && d.site && clubSites.has(String(d.site.startId))) {
        const s = clubSites.get(String(d.site.startId));
        const put = () => Store.ext.putSite({ startId: s.startId, countryId: s.countryId, name: s.name, lat: d.site.lat, lon: d.site.lon, ele: d.site.ele, description: d.site.description });
        clubQ = clubQ.then(() => put().catch(() => new Promise((r) => setTimeout(r, 5000)).then(put)).then((r) => { if (r.coords) sitesOk++; else sitesNo++; }).catch(() => {}));
        if ((sitesOk + sitesNo) % 10 === 0) show(`Startstedene til klubbene: ${num(sitesOk + sitesNo)} av ${num(clubSites.size)} slått opp${sitesNo ? `, ${num(sitesNo)} uten koordinater` : ''} …`);
      } else if (d.type === 'flylogg-club-track' && /^\d+$/.test(String(d.tripId)) && typeof d.kml === 'string' && d.kml.length < 15e6) {
        // Fire spor lagres om gangen. Prøver igjen etter en pause hvis serveren ikke svarer (f.eks. omstart). Det som
        // ikke lagres, hentes ved neste kjøring. Bokmerket får kvittering for hvert spor, og venter når det ligger for
        // langt foran. Er innloggingen utløpt, stoppes hentingen med beskjed om det.
        const put = () => Store.ext.putTrack(String(d.tripId), d.kml);
        const p = (async () => {
          while (clubActive >= 4) await new Promise((r) => clubWait.push(r));
          clubActive++;
          try { await put().catch((e) => { if (e.status === 401) throw e; return new Promise((r) => setTimeout(r, 5000)).then(put); }); clubSaved++; }
          catch (e) {
            clubFail++;
            if (e.status === 401) window.opener?.postMessage({ type: 'flylogg-error', message: 'Innloggingen i flyloggen er utløpt. Last flyloggen på nytt, logg inn og kjør bokmerket igjen.' }, FL);
          } finally { clubActive--; clubWait.shift()?.(); }
          window.opener?.postMessage({ type: 'flylogg-club-saved', n: clubSaved + clubFail }, FL);
        })();
        clubP.add(p); p.finally(() => clubP.delete(p));
        if (clubSaved % 10 === 0) show(`Klubbenes spor: ${num(clubSaved)} av ${num(clubTracks)} lagret${clubFail ? `, ${num(clubFail)} feilet` : ''} …`);
      } else if (d.type === 'flylogg-fail') fails.push(`${esc(String(d.id))}: ${esc(String(d.message || ''))}`);
      else if (d.type === 'flylogg-error') res.innerHTML = `<div class="alert">${esc(String(d.message || 'Ukjent feil'))}</div>`;
      else if (d.type === 'flylogg-done' && plan) { window.removeEventListener('message', onMsg); await clubQ; await Promise.allSettled([...clubP]); if (clubOn) await Store.ext.syncDone(clubsDone, clubsPrev).catch(() => {}); if (clubOn) await estimateSites((t) => show(t)); Store.ext.clubs().then(renderFlClubs).catch(() => {}); await review(); if (clubOn) toast(`Klubbenes turer: ${num(clubN)} nye eller endrede turer og ${num(clubSaved)} spor lagret${clubFail ? `. ${num(clubFail)} spor ble ikke lagret og hentes neste gang du kjører bokmerket` : ''}`); }
    };
    window.addEventListener('message', onMsg);
    cleanup.push(() => window.removeEventListener('message', onMsg));
    window.opener.postMessage({ type: 'flylogg-ready' }, FL);

    // Turer fra flightlog.org som en annen bruker har hentet og gitt deg (en kopi). De går gjennom samme kobling og
    // gjennomgang som turene fra bokmerket, med spor og startsteder fra flyloggen i stedet for fra flightlog.org.
    async function sharedFromOthers() {
      let shares = [];
      try { shares = await Store.ext.shared(); } catch { return; }
      if (!shares.length || !$('#flold')) return;
      $('#flold').innerHTML = `<section class="card"><h2>Turer gitt til deg</h2>
        ${shares.map((x, i) => `<p>${esc(x.fromName)} har hentet ${num(x.flights.length)} turer for ${esc(x.pilot)} fra flightlog.org (${num(x.flights.filter((f) => f.hasTrack).length)} med spor).
          <button class="btn sm primary" data-share="${i}">Se over og importer</button></p>`).join('')}
        <p class="muted small">Bare de offentlige turene på flightlog.org, uten kommentarer. Turer som finnes her fra før, kobles som med bokmerket. Du velger selv hva som lagres.
          Med bokmerket får du også private turer og vingelista din.</p></section>`;
      const first = autoShared && shares.findIndex((x) => shareKey(x) === autoShared);
      $$('#flold [data-share]').forEach((b) => b.onclick = async () => {
        const x = shares[+b.dataset.share], auto = autoShared === shareKey(x);
        autoShared = null;
        $$('#flold [data-share]').forEach((y) => { y.disabled = true; });
        try {
          list = x.flights.filter((f) => /^\d+$/.test(String(f.tripId))).map((f) => ({ tripId: String(f.tripId), date: `${f.date || ''} ${f.time || ''}`.trim(), durationSec: f.durationSec || 0,
            starts: f.starts || 1, glider: f.glider || '', cls: f.cls, tandem: !!f.multiplace, takeoff: f.takeoff || '', startId: f.startId || null, countryId: f.countryId || null, hasTrack: !!f.hasTrack }));
          show(`Sammenligner ${num(list.length)} turer med turene her …`);
          plan = await planFl(list);
          siteInfo.clear(); kml.clear();
          const ids = plan.sitesNeeded.map((y) => y.startId);
          for (let i = 0; i < ids.length; i += 200) {
            for (const st of (await Store.flSites.byStart(ids.slice(i, i + 200))).sites) {
              if (!siteInfo.has(st.startId)) siteInfo.set(st.startId, { startId: st.startId, countryId: st.countryId, lat: st.lat, lon: st.lon, description: st.descr || '' });
            }
          }
          for (let i = 0; i < plan.tracks.length; i += 20) {
            show(`Henter spor … ${num(i)} av ${num(plan.tracks.length)}`);
            for (const [id, t] of await Store.ext.sharedTracks(x.from, plan.tracks.slice(i, i + 20))) kml.set(id, t);
          }
          await review();
          if (auto) {
            // Første gang: lagres uten gjennomgang. Knappen over kan brukes igjen, og turer som finnes, kobles bare.
            const prefs = Store.LS.get('prefs', {});
            await Store.LS.save('prefs', { ...prefs, sharedDone: { ...(prefs.sharedDone || {}), [shareKey(x)]: Date.now() } });
            if ($('#flman')) await $('#flman').onclick();
            if ($('#flimp')) { autoSave = true; $('#flimp').onclick(); } else toast('Turene er importert');
          }
        } catch (err) { res.innerHTML = `<div class="alert">Importen stoppet: ${esc(err?.message || String(err))}</div>`; }
        finally { $$('#flold [data-share]').forEach((y) => { y.disabled = false; }); }
      });
      if (first != null && first >= 0) $(`#flold [data-share="${first}"]`).click();
    }

    // Startsteder der du fløy med spor: bokmerket henter startstedssiden for året og lagrer de andre pilotene som fløy
    // der samme dag (også utenfor klubben). En dato sjekkes på nytt til 14 dager etter turen, fordi andre logger senere.
    async function startsToScan(items) {
      let scans = [];
      try { scans = (await Store.ext.startScans()).scans || []; } catch { /* sjekker alt */ }
      const at = new Map(scans.map((x) => [x.key, x.at])), by = new Map();
      for (const x of items) {
        const date = String(x.date || '').slice(0, 10), sid = String(x.startId || ''), cid = String(x.countryId || '');
        if (!x.hasTrack || !/^\d+$/.test(sid) || !/^\d+$/.test(cid) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '1990') continue;
        const done = at.get(`${sid}:${date}`);
        if (done && done > Date.parse(date) + 14 * 864e5) continue;
        const k = `${sid}:${date.slice(0, 4)}`;
        if (!by.has(k)) by.set(k, { startId: sid, countryId: cid, year: date.slice(0, 4), dates: [] });
        if (!by.get(k).dates.includes(date)) by.get(k).dates.push(date);
      }
      return [...by.values()];
    }

    // Kobler turlisten til turene her: lagret kobling, starttid innen 15 min, eller samme dag og lik flytid.
    // Vinge og klasse fra flightlog.org er fasit for turene som finnes her.
    async function planFl(items) {
      const own = (await Store.allFlights()).filter((f) => isMine(f));
      const byTrip = new Map(own.filter((f) => f.flightlog?.tripId).map((f) => [String(f.flightlog.tripId), f]));
      const used = new Set(), keys = new Set(), smap = flSiteMap();
      const p = { tracks: [], fill: new Map(), manual: [], newTrack: [], twice: [], badDate: [], matched: 0, linked: 0, sitesNeeded: [] };
      const needSite = new Map(), save = [];
      for (const x of items) {
        const date = flDate(x.date), t = flTime(x.date), dur = +x.durationSec || 0;
        const key = `${x.date}|${dur}|${x.starts}`;
        if (/\d:\d{2}$/.test(x.date || '') && keys.has(key)) { p.twice.push(x); continue; } // ført to ganger der
        keys.add(key);
        if (x.startId && !(x.startId in smap) && x.countryId) needSite.set(String(x.startId), { startId: String(x.startId), countryId: String(x.countryId) });
        let f = byTrip.get(String(x.tripId)) || null;
        if (!f && date) f = own.find((o) => !used.has(o.id) && ((o.start && t && Math.abs(o.start - t) < 15 * 60000) || (o.date === date && o.duration != null && dur && Math.abs(o.duration - dur) <= 90)));
        if (f) {
          used.add(f.id); p.matched++;
          const w = ensureWing(x.glider, flCat(x), date || f.date), cat = flCat(x);
          if (String(f.flightlog?.tripId) !== String(x.tripId) || (w && f.wingId !== w.id) || f.category !== cat) {
            f.flightlog = { tripId: x.tripId, url: flUrl(x.tripId), startId: x.startId || null };
            if (w) { f.wingId = w.id; f.wingFrom = 'flightlog'; }
            f.category = cat;
            save.push(f); p.linked++;
          }
          if (!f.track && x.hasTrack) { p.tracks.push(String(x.tripId)); p.fill.set(String(x.tripId), f.id); }
        } else if (x.hasTrack) { p.tracks.push(String(x.tripId)); p.newTrack.push(x); }
        else if (date) p.manual.push(x);
        else p.badDate.push(x);
      }
      // Seks om gangen: første gang kobles hundrevis av turer, og én og én tok flere minutter
      await Promise.all(Array.from({ length: 6 }, async () => { while (save.length) await Store.putFlight(save.pop()); }));
      p.sitesNeeded = [...needSite.values()];
      return p;
    }

    // Startsteder fra flightlog.org gir bare et utgangspunkt: koordinater, beskrivelse og lenke.
    // Flysteder her (HPGT, gjennomgått) går foran, så pgpilot. Høyden hentes fra koordinatene, ikke fra flightlog.org.
    async function saveFlSites() {
      const prefs = Store.LS.get('prefs', {}), smap = { ...(prefs.flightlogSites || {}) }, own = Store.LS.get('sites', []);
      const names = new Map(list.filter((x) => x.startId).map((x) => [String(x.startId), x.takeoff]));
      // Startsteder uten koordinater på flightlog.org spørres ikke etter igjen
      for (const s of siteInfo.values()) if ((s.lat == null || s.lon == null) && !smap[s.startId]) smap[s.startId] = '';
      const todo = [...siteInfo.values()].filter((s) => s.lat != null && s.lon != null);
      let created = 0, linkedSites = 0, fromPg = 0;
      const rest = [];
      for (const s of todo) { const near = nearest(LAUNCHES, s, 400); if (near) { smap[s.startId] = near.site; linkedSites++; } else rest.push(s); }
      let pg = [];
      try { pg = await SiteLookup.pgpilot(rest.map((s) => ({ lat: +s.lat, lon: +s.lon })), 400); } catch { pg = []; }
      let eles = [];
      try { eles = await SiteLookup.elevation(rest.map((s) => ({ lat: +s.lat, lon: +s.lon }))); } catch { eles = []; }
      rest.forEach((s, i) => {
        const p = pg[i];
        const site = {
          site: 'egen-' + Store.uid(), siteName: p?.name || names.get(s.startId) || `flightlog-startsted ${s.startId}`, kind: 'launch', name: 'Start', main: true,
          lat: +(+(p?.lat ?? s.lat)).toFixed(5), lon: +(+(p?.lon ?? s.lon)).toFixed(5), ele: eles[i] ?? p?.ele ?? null, wind: p?.wind || null, pgpilotId: p?.pgpilotId || null,
          description: s.description || '', url: `${FL}/fl.html?l=1&a=22&start_id=${s.startId}`, custom: true,
          source: p ? 'pgpilot' : 'flightlog.org', flightlogStartId: s.startId, createdAt: Date.now(),
        };
        if (p) fromPg++;
        own.push(site); LAUNCHES.push(site); smap[s.startId] = site.site; created++;
      });
      Store.LS.set('sites', own); Store.LS.set('prefs', { ...prefs, flightlogSites: smap });
      loadSites();
      // Turer uten startsted får det når startstedet blir kjent, også fra en tur med spor fra samme startsted på flightlog.org
      let filled = 0;
      const flights = await Store.allFlights();
      const votes = new Map();
      flights.filter((f) => isMine(f) && f.siteId && f.flightlog?.startId).forEach((f) => {
        const v = votes.get(f.flightlog.startId) || new Map(); v.set(f.siteId, (v.get(f.siteId) || 0) + 1); votes.set(f.flightlog.startId, v);
      });
      for (const [sid, v] of votes) if (!smap[sid]) smap[sid] = [...v].sort((a, b) => b[1] - a[1])[0][0];
      Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flightlogSites: smap });
      const fill = [];
      for (const f of flights) {
        const sid = f.flightlog?.startId && smap[f.flightlog.startId];
        if (isMine(f) && !f.siteId && sid) { f.siteId = sid; f.launchName = siteMain(sid)?.name || f.launchName; fill.push(f); filled++; }
      }
      await Promise.all(Array.from({ length: 6 }, async () => { while (fill.length) await Store.putFlight(fill.pop()); }));
      return { created, linkedSites, fromPg, filled, smap };
    }

    async function review() {
      show('Kobler startsteder …');
      const st = await saveFlSites();
      const byId = new Map(list.map((x) => [String(x.tripId), x]));
      const trackRows = plan.tracks.filter((id) => kml.has(id) && /<coordinates>|<gx:coord>/.test(kml.get(id))).map((id) => ({ x: byId.get(id), fill: plan.fill.get(id) || null }));
      const fillN = trackRows.filter((r) => r.fill).length;
      const siteOf = (x) => (x.startId && st.smap[x.startId]) || '';
      res.innerHTML = `
        <div class="kpis">
          ${kpi('Turer på flightlog.org', num(list.length), `${plan.twice.length ? `${plan.twice.length} ført to ganger der` : ''}`)}
          ${kpi('Finnes her fra før', num(plan.matched), `${plan.linked} oppdatert med vinge, klasse og kobling`)}
          ${kpi('Med spor', num(trackRows.length), `${trackRows.length - fillN} nye · ${fillN} spor til turer her`)}
          ${kpi('Uten spor', num(plan.manual.length), 'lagres som manuelle turer')}
        </div>
        <section class="card">
          <p>${trackRows.length ? `<button class="btn primary" id="flimp">Importer ${trackRows.length} med spor</button> ` : ''}${plan.manual.length ? `<button class="btn" id="flman">Lagre ${plan.manual.length} uten spor</button>` : ''}${!trackRows.length && !plan.manual.length ? 'Alle turene finnes her fra før.' : ''}</p>
          <p class="muted small">Startsteder: ${st.linkedSites} koblet til flysteder her, ${st.created} nye (${st.fromPg} fra pgpilot, ${st.created - st.fromPg} fra flightlog.org).${st.filled ? ` ${st.filled} turer uten startsted fikk det.` : ''}
            Turer med spor går gjennom importen, der du ser over før lagring. Turer uten spor får dato, flytid, antall starter, klasse, startsted, vinge og notat fra flightlog.org.</p>
        </section>
        ${plan.manual.length ? `<details class="card"><summary>${plan.manual.length} turer uten spor</summary><div class="hscroll"><table class="tbl small"><thead><tr><th>Dato</th><th>Startsted</th><th>Vinge</th><th>Klasse</th><th class="r">Tid</th><th class="r">Starter</th></tr></thead><tbody>
          ${plan.manual.map((x) => `<tr><td class="nowrap">${esc(x.date || '')}</td><td>${esc(x.takeoff || '–')}</td><td>${esc(x.glider || '–')}</td><td>${esc(flCat(x))}</td><td class="r">${fmtDur(x.durationSec)}</td><td class="r">${x.starts}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
        ${plan.badDate.length ? `<details class="card"><summary>${plan.badDate.length} turer har ugyldig dato på flightlog.org</summary><p class="muted small">Rett datoen der og hent på nytt: ${plan.badDate.map((x) => `<a href="${flUrl(esc(String(x.tripId)))}" target="_blank" rel="noopener">${esc(String(x.date || 'uten dato'))}</a>`).join(' · ')}</p></details>` : ''}
        ${fails.length ? `<details class="card"><summary>${fails.length} kunne ikke hentes</summary><p class="muted small">${fails.join('<br>')}</p></details>` : ''}`;
      if ($('#flimp')) $('#flimp').onclick = () => {
        pendingImport = trackRows.map(({ x, fill }) => {
          const site = String(x.takeoff || '').replace(/[\\/:*?"<>|]/g, '').slice(0, 60);
          const name = `${(x.date || '').replace(' ', '_').replace(':', '-')} - ${site}${x.glider ? ` (${String(x.glider).replace(/[\\/:*?"<>|()]/g, '')})` : ''}.kml`;
          const file = new File([kml.get(String(x.tripId))], name); file.relPath = 'flightlog/' + x.tripId + '/' + name;
          EXT.set(file.relPath, { fill, notes: flNotes(x), glider: x.glider || null, cat: flCat(x), siteId: siteOf(x) || null, flightlog: { tripId: x.tripId, url: flUrl(x.tripId), startId: x.startId || null } });
          return file;
        });
        location.hash = '#/logg';
      };
      if ($('#flman')) $('#flman').onclick = async () => {
        const btn = $('#flman'); btn.disabled = true;
        let k = 0; const todo = [...plan.manual];
        await Promise.all(Array.from({ length: 6 }, async () => {
          while (todo.length) {
            const x = todo.pop(), date = flDate(x.date), cat = flCat(x), wing = ensureWing(x.glider, cat, date);
            const sid = siteOf(x) || (flSite(x.takeoff) || {}).site || '';
            await Store.putFlight({
              id: Store.uid(), date, start: flTime(x.date), category: cat, wingId: wing ? wing.id : '', gliderInFile: x.glider || null,
              siteId: sid, launchName: sid ? siteMain(sid).name : (x.takeoff || 'Ukjent startsted'), landingName: 'Ukjent',
              duration: +x.durationSec || 0, starts: x.starts || 1, track: null, stats: null, notes: flNotes(x), wind: '', rating: 0, visibility: defaultVis(),
              flightlog: { tripId: x.tripId, url: flUrl(x.tripId), startId: x.startId || null }, createdAt: Date.now(),
            });
            btn.textContent = `Lagrer ${++k} av ${plan.manual.length} …`;
          }
        }));
        await Store.flush();
        toast(`${k} turer uten spor er lagret`); btn.textContent = 'Lagret';
      };
    }
  }
  // Startsted ut fra navnet, når flightlog.org ikke ga koordinater
  function flSite(name) {
    const n = String(name || '').toLowerCase();
    return LAUNCHES.filter((s) => s.main && s.siteName && n.includes(s.siteName.toLowerCase())).sort((a, b) => b.siteName.length - a.siteName.length)[0] || null;
  }

  // ---------- Eksport ----------
  const csvCell = (v) => { const t = v == null ? '' : String(v); return /[",;\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  function flightsCsv(list) {
    const cols = [['dato', (f) => f.date], ['start', (f) => (f.start ? new Date(f.start).toISOString() : '')], ['gren', (f) => f.category],
      ['vinge', (f) => (wingById(f.wingId) || {}).name || f.gliderInFile || ''], ['startsted', (f) => (f.siteId ? siteName(f.siteId) : f.launchName)],
      ['landing', (f) => f.landingName], ['flytid_s', (f) => f.duration], ['starter', (f) => f.starts || 1], ['maks_hoyde_m', (f) => f.stats?.maxAlt],
      ['strekning_km', (f) => (f.stats?.trackLength != null ? (f.stats.trackLength / 1000).toFixed(2) : '')], ['xc_km', (f) => f.stats?.score?.km?.toFixed?.(2) ?? ''],
      ['glidetall_luft', (f) => f.stats?.glide?.air ?? ''], ['synlighet', (f) => f.visibility], ['spor', (f) => (f.track ? 'ja' : 'nei')],
      ['flightlog_id', (f) => f.flightlog?.tripId || ''], ['pgpilot_id', (f) => f.pgpilot?.id || ''], ['notater', (f) => f.notes || '']];
    return '\uFEFF' + [cols.map(([h]) => h).join(';'), ...list.map((f) => cols.map(([, g]) => csvCell(g(f))).join(';'))].join('\r\n');
  }
  function download(name, data, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  async function exportProfile(full) {
    const st = $('#exst'), list = sortFlights((await myFlights()));
    const day = new Date().toISOString().slice(0, 10);
    if (!full) { download(`flylogg-turer-${day}.csv`, flightsCsv(list), 'text/csv'); return; }
    const files = {}, enc = new TextEncoder(), used = new Set();
    const withTrack = list.filter((x) => x.track), missing = [];
    let k = 0, n = 0;
    for (const f of withTrack) {
      st.textContent = `Henter spor ${++n} av ${withTrack.length} …`;
      const tr = await Store.getTrack(f.id).catch(() => null);
      if (!tr || typeof tr.text !== 'string') { missing.push(f); continue; }
      k++;
      let name = `spor/${f.date}_${String(tr.name || f.id).replace(/[\\/:*?"<>|]/g, '_')}`; while (used.has(name)) name = name.replace(/(\.\w+)?$/, '_' + f.id + '$1'); used.add(name);
      files[name] = Parsers.encode(tr.text, tr.enc); f._file = name;
    }
    const strip = (f) => { const { _file, ...x } = f; return { ...x, trackFile: _file || null }; };
    const pr = Store.LS.get('prefs', {});
    files['flylogg.json'] = enc.encode(JSON.stringify({ format: 'flylogg-eksport', version: 1, exported: new Date().toISOString(), user: { name: Store.me?.fullName || Store.me?.name || null },
      flights: list.map(strip), wings: wings(), sites: Store.LS.get('sites', []), prefs: { visibility: pr.visibility, glide: pr.glide, flightlogSites: pr.flightlogSites } }, null, 2));
    files['turer.csv'] = enc.encode(flightsCsv(list));
    files['LESMEG.txt'] = enc.encode('Eksport fra flyloggen ' + day + '.\r\nflylogg.json: alle turer, vinger, egne startsteder og noen innstillinger.\r\nturer.csv: turene som tabell (semikolon, UTF-8).\r\nspor/: sporfilene slik de ble lastet opp.\r\n'
      + (missing.length ? `\r\nUFULLSTENDIG: ${k} av ${withTrack.length} spor kom med. Disse kunne ikke hentes:\r\n${missing.map((f) => `${f.date} ${f.launchName || ''} (${f.id})`).join('\r\n')}\r\n` : ''));
    list.forEach((f) => { delete f._file; });
    st.textContent = 'Pakker …';
    download(`flylogg-${day}.zip`, fflate.zipSync(files, { level: 6 }), 'application/zip');
    st.textContent = `${list.length} ${list.length === 1 ? 'tur' : 'turer'} eksportert. ${k} av ${withTrack.length} spor ble med.`
      + (missing.length ? ` ${missing.length} spor kunne ikke hentes. Se LESMEG.txt i arkivet, og prøv igjen.` : '');
  }

  // ---------- Innstillinger ----------
  // Pilotprofil: profilbilde, sertifikater og litt om piloten. Lagres på serveren, og vises for klubben om piloten vil.
  // Samme sertifikater som flightlog.org («Edit my ratings»)
  const RATINGS = { PG: ['', 'PP2', 'PP3', 'PP4', 'PP5'], SPG: ['', 'SPG2', 'SPG3', 'SPG4', 'SPG5'], HG: ['', 'SP1', 'SP2', 'SP3', 'SP4', 'SP5'],
    HG2: ['', 'HG2'], PPG: ['', 'PPG'], PHG: ['', 'PHG'], SEIL: ['', 'Seilfly'], BALLONG: ['', 'Ballong'] };
  const RATING_LABELS = { PG: 'Paraglider', SPG: 'Speedflying', HG: 'Hang', HG2: 'Hang (stiv vinge)', PPG: 'Paramotor', PHG: 'Motorhang', SEIL: 'Seilfly', BALLONG: 'Ballong' };
  const ratingText = (v) => (/^(PP|SPG|SP)\d$/.test(v) ? 'IPPI ' + v : v);
  const ratingsLine = (r) => Object.keys(RATINGS).map((k) => r?.[k]).filter(Boolean).map(ratingText).join(', ');
  const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const avatarHtml = (id, stamp, name, cls = '') => stamp
    ? `<img class="avatar ${cls}" src="/api/img/u/${encodeURIComponent(id)}?v=${stamp}" alt="">`
    : `<span class="avatar ${cls}">${esc(initials(name))}</span>`;

  // Bilde fra fil: beskjæres til kvadrat (profilbilde) eller beholder formen (logo), og skaleres ned i nettleseren
  async function shrinkImage(file, size, square) {
    const bmp = await createImageBitmap(file);
    let sw = bmp.width, sh = bmp.height, sx = 0, sy = 0;
    if (square) { const m = Math.min(sw, sh); sx = (sw - m) / 2; sy = (sh - m) / 2; sw = sh = m; }
    const k = Math.min(1, size / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, square ? 'image/jpeg' : 'image/png', 0.85));
  }

  function profileCard(pr) {
    const me = Store.me || {};
    const sel = (k) => `<select name="r_${k}">${RATINGS[k].map((v) => `<option value="${v}" ${v === (pr.ratings?.[k] || '') ? 'selected' : ''}>${v ? (RATINGS[k].length > 2 ? ratingText(v) : 'Ja') : 'Nei'}</option>`).join('')}</select>`;
    return `<section class="card"><h2>Pilotprofil</h2>
      <div class="avrow">${avatarHtml(me.id, pr.avatar, me.fullName || me.name, 'lg')}
        <div><label class="btn sm">Velg profilbilde<input type="file" id="avfile" accept="image/jpeg,image/png,image/webp" hidden></label>
        ${pr.avatar ? '<button class="btn sm ghost" id="avdel">Fjern bildet</button>' : ''}
        <p class="muted small">Bildet beskjæres til et kvadrat og skaleres ned til 256 × 256 før det lastes opp.</p></div></div>
      <form id="pf" class="fgrid">
        ${Object.keys(RATINGS).map((k) => `<label>${RATING_LABELS[k]} ${sel(k)}</label>`).join('')}
        <label class="wide">Om meg<textarea name="bio" maxlength="300" rows="2">${esc(pr.bio || '')}</textarea></label>
        <label class="chk wide"><input type="checkbox" name="pub" ${pr.pub ? 'checked' : ''}> Vis profilen (bilde, sertifikater og «om meg») for klubben, og for alle hvis statistikken er synlig for alle</label>
        <label class="wide">Hvem ser statistikken din (turer, timer, km, startsteder)<select name="statsVis">${Object.entries(STATS_VIS).map(([k, v]) => `<option value="${k}" ${k === (pr.statsVis || 'privat') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <div class="wide row-actions"><button class="btn primary">Lagre profil</button></div>
      </form>
      <p class="muted small">${me.club ? `Du er medlem av ${esc(me.clubShort || 'klubben')}.` : 'Du er ikke medlem av en klubb. Du kan be om å bli med på klubbsiden.'} Statistikken teller alle turene dine, også private, men selve turene vises bare slik du har delt dem.
        Lisensnummer og fødselsdato lagres ikke her.</p></section>`;
  }

  async function pageSettings() {
    const stale = pageToken();
    let pg = { connected: false }, pr = {};
    try { pg = await (await pgApi('/status')).json(); } catch { /* vises som ikke koblet */ }
    try { pr = await Store.profile.get(); } catch { /* tom profil */ }
    const me = Store.me || {};
    const n = (await Store.allFlights()).filter((f) => isMine(f) && f.flightlog?.tripId).length;
    if (stale()) return;
    view.innerHTML = `
      <header class="page-head"><h1>Innstillinger</h1></header>
      <section class="card"><h2>Konto</h2>
        <p>${esc(me.fullName || me.name || 'Pilot')}</p>
        <label>Synlighet for nye turer <select id="setvis">${visOpts(defaultVis())}</select></label>
        <div class="acct-look">
          <div><span class="muted small">Tema</span> <div class="design" role="group" aria-label="Tema">${[['light', 'Lyst'], ['auto', 'Som systemet'], ['dark', 'Mørkt']].map(([v, t]) => `<button type="button" data-theme-pick="${v}" aria-pressed="false">${t}</button>`).join('')}</div></div>
          <div><span class="muted small">Design</span> <div class="design" role="group" aria-label="Design"><button type="button" data-design-set="flylogg" aria-pressed="false">Flylogg</button><button type="button" data-design-set="fjord" aria-pressed="false">Fjord</button></div></div>
        </div>
        <p class="acct-actions"><button type="button" class="btn" id="setlogout">Logg ut</button> <a href="/personvern" target="_blank" rel="noopener">Personvern</a></p>
      </section>
      ${profileCard(pr)}
      ${me.owner ? '<section class="card"><h2>Brukere og klubber</h2><p class="muted">Forespørsler om medlemskap, klubben til hver bruker, og nye klubber.</p><a class="btn" href="#/brukere">Åpne brukere</a></section>' : ''}
      <section class="card flush"><div class="card-head"><h2>Koblinger</h2></div>
        <table class="tbl"><tbody>
          <tr><td><b>pgpilot.app</b><div class="muted small">Turer, sammenligning, startsteder og luftrom</div></td>
            <td>${pg.connected ? `<span class="badge vis-klubb">Koblet til</span> <span class="muted small">${esc(pg.name || '')}</span>` : '<span class="muted">Ikke koblet</span>'}</td>
            <td class="r"><a class="btn sm" href="#/pgpilot">Åpne</a></td></tr>
          <tr><td><b>flightlog.org</b><div class="muted small">Bokmerke som henter turer, spor og startsteder</div></td>
            <td>${n ? `<span class="badge vis-klubb">${num(n)} turer koblet</span>` : '<span class="muted">Ikke hentet ennå</span>'}</td>
            <td class="r"><a class="btn sm" href="#/flightlog">Åpne</a></td></tr>
        </tbody></table>
      </section>
      <section class="card"><h2>API og MCP</h2>
        <p class="muted small">Med et personlig token kan andre apper og AI-assistenter lese turene dine. Tokenet kan bare lese, aldri endre eller slette, og
          ser det samme som deg: dine turer, klubbturer og offentlige turer. Tokenet vises bare én gang. Behandle det som et passord.</p>
        <p><input id="tkname" placeholder="Navn, f.eks. Claude eller Android" style="width:240px"> <select id="tkdays"><option value="30">30 dager</option><option value="90" selected>90 dager</option><option value="365">1 år</option><option value="0">Uten utløp</option></select>
          <button class="btn primary" id="tknew">Lag token</button></p>
        <div id="tkshow"></div>
        <div id="tklist"><p class="muted">Henter …</p></div>
        <details><summary>Slik bruker du det</summary>
          <p class="small">REST (JSON), med <code>Authorization: Bearer fll_…</code>:</p>
          <ul class="small">
            <li><code>GET ${esc(location.origin)}/api/v1/me</code></li>
            <li><code>GET /api/v1/flights?from=2026-01-01&amp;to=2026-12-31&amp;limit=100&amp;offset=0</code> (dine turer; <code>all=1</code> tar med klubbturer og offentlige)</li>
            <li><code>GET /api/v1/flights/{id}</code> og <code>/api/v1/flights/{id}/track</code> (sporfila)</li>
            <li><code>GET /api/v1/wings</code>, <code>/api/v1/takeoffs</code>, <code>/api/v1/stats?year=2026</code></li>
            <li><code>GET /api/v1/sites?start=235,331</code>, <code>?q=Andøya</code>, <code>?lat=68.8&amp;lon=16.4&amp;km=10</code> eller <code>?country=160&amp;limit=500&amp;offset=0</code> (startstedsregisteret fra flightlog.org: ID, navn, posisjon, høyde og beskrivelse)</li>
          </ul>
          <p class="small">MCP (for AI-assistenter): legg til <code>${esc(location.origin)}/api/mcp</code> som MCP-server med tokenet som Bearer-token.
            Verktøy: <code>list_flights</code>, <code>get_flight</code>, <code>get_stats</code>, <code>list_wings</code>, <code>search_sites</code>, <code>get_track</code>.</p>
        </details>
      </section>
      <section class="card"><h2>Eksporter dataene dine</h2>
        <p class="muted small">Alt flyloggen har om deg: turer med alle felter, sporfilene slik de ble lastet opp, vinger, egne startsteder og innstillinger.
          Koblinger til pgpilot og flightlog.org tas med som ID-er, aldri tokener.</p>
        <p><button class="btn primary" id="exzip">Turer og spor (ZIP)</button> <button class="btn" id="excsv">Bare turene (CSV)</button> <span class="muted small" id="exst"></span></p>
      </section>`;
    const fmtTs = (t) => (t ? new Date(t).toLocaleDateString('nb-NO') : '–');
    const loadTokens = async () => {
      const { tokens } = await Store.tokens.list();
      $('#tklist').innerHTML = tokens.length ? '<table class="tbl small"><tbody>' + tokens.map((t) => `<tr><td><b>${esc(t.name || '')}</b> <code>${esc(t.hint || '')}</code></td><td>bare lesing</td><td>laget ${fmtTs(t.created_at)}</td>
        <td>${t.expires_at ? (t.expires_at < Date.now() ? '<span class="bad">utløpt</span>' : 'utløper ' + fmtTs(t.expires_at)) : 'uten utløp'}</td><td>sist brukt ${fmtTs(t.last_used)}</td>
        <td class="r"><button class="btn sm" data-revoke="${esc(t.id)}">Trekk tilbake</button></td></tr>`).join('') + '</tbody></table>' : '<p class="muted">Ingen tokener.</p>';
      $$('[data-revoke]').forEach((b) => b.onclick = async () => { await Store.tokens.revoke(b.dataset.revoke); toast('Tokenet er trukket tilbake'); loadTokens(); });
    };
    loadTokens();
    $('#tknew').onclick = async () => {
      const r = await Store.tokens.create($('#tkname').value, +$('#tkdays').value);
      $('#tkshow').innerHTML = `<div class="alert ok"><p>Kopier tokenet nå. Det vises ikke igjen.</p><p><input id="tkval" readonly style="width:100%;font-family:monospace"></p><button class="btn sm" id="tkcopy">Kopier</button></div>`;
      $('#tkval').value = r.token; $('#tkname').value = '';
      $('#tkcopy').onclick = async () => { await navigator.clipboard.writeText(r.token); toast('Kopiert'); };
      loadTokens();
    };
    $('#exzip').onclick = () => exportProfile(true);
    $('#excsv').onclick = () => exportProfile(false);
    $('#pf').onsubmit = (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      Store.profile.save({ ratings: Object.fromEntries(Object.keys(RATINGS).map((k) => [k, d['r_' + k] || ''])), bio: d.bio.trim(), pub: !!d.pub, statsVis: d.statsVis })
        .then(() => toast('Profilen er lagret'), (x) => toast(x.message));
    };
    $('#avfile').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const j = await Store.profile.avatar(await shrinkImage(f, 256, true)); setSidebarAvatar(j.avatar); toast('Profilbildet er lagret'); route(); } catch (x) { toast(x.message); }
    };
    if ($('#avdel')) $('#avdel').onclick = async () => { try { await Store.profile.removeAvatar(); setSidebarAvatar(null); route(); } catch (x) { toast(x.message); } };
    $('#setvis').onchange = (e) => saveDefaultVis(e.target, () => toast('Lagret'));
    // Tema og design: de samme valgene som i sidemenyen, som er skjult på smal skjerm
    const markTheme = () => $$('[data-theme-pick]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themePick === Theme.pref())));
    $$('[data-theme-pick]').forEach((b) => b.onclick = () => { Theme.set(b.dataset.themePick); markTheme(); });
    markTheme(); Theme.apply();
    $('#setlogout').onclick = () => Store.logout();
  }

  function setSidebarAvatar(stamp) {
    const me = Store.me || {}, el = $('#avatar');
    if (!el) return;
    el.replaceChildren();
    if (stamp) { const img = document.createElement('img'); img.src = `/api/img/u/${encodeURIComponent(me.id)}?v=${stamp}`; img.alt = ''; el.append(img); }
    else el.textContent = initials(me.fullName || me.name);
  }

  // ---------- Pålogging ----------
  // Uten innlogging vises forsiden. «Logg inn med Google» går til /api/login: Access står foran /api/ og logger inn,
  // og Workeren sender tilbake hit. Siden man var på, huskes i sessionStorage så lenge. Testbrukerne finnes bare lokalt.
  const NEXT = 'flylogg.next';
  async function start() {
    const me = Store.me;
    if (!me) {
      $('#login').hidden = false; $('#app').hidden = true;
      $('#login-dev').hidden = !Store.local; $('#login-google').hidden = Store.local;
      $('#login-denied').hidden = !Store.denied;
      $('#login-google').onclick = () => { if (location.hash.startsWith('#/')) sessionStorage.setItem(NEXT, location.hash); };
      $$('#login [data-user]').forEach((b) => b.onclick = async () => {
        b.disabled = true;
        try { await Store.login(b.dataset.user, b.dataset.provider || 'Test'); } catch (e) { b.disabled = false; toast(e.message); }
      });
      return;
    }
    const next = sessionStorage.getItem(NEXT);
    if (next) {
      sessionStorage.removeItem(NEXT);
      if (next.startsWith('#/') && !location.hash.startsWith('#/')) history.replaceState(null, '', next);
    }
    $('#app').hidden = false;
    $('#me-name').textContent = me.name;
    $('#me-sso').textContent = (me.club ? (me.clubShort || 'Klubben') + ' · ' : 'Ikke i klubben · ') + 'via ' + me.provider;
    setSidebarAvatar(null);
    Store.profile.get().then((p) => setSidebarAvatar(p.avatar), () => {});
    $('#logout').onclick = () => Store.logout();
    $$('.theme [data-theme-set]').forEach((b) => b.onclick = () => Theme.set(b.dataset.themeSet));
    Theme.apply();
    window.addEventListener('themechange', () => route()); // grafer og 3D leser fargene når de tegnes
    window.addEventListener('hashchange', route);
    route();
    checkShared();
  }

  window.App = { fmtClock, num };
  start();
});
