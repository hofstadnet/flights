// Flylogg: ruting, sider og import. Starter når Store vet hvem som er logget inn, og oppsettet for kildene er hentet (js/sources.js).
Promise.all([Store.ready, Src.ready]).then(function () {
  'use strict';
  // ---------- Hjelpere for siden (js/ui.js) ----------
  const { $, $$, toast, kpi } = window.UI;
  const NARROW = '(max-width: 1000px)'; // samme grense som i styles.css
  const view = $('#view');
  const TZ = 'Europe/Oslo';
  const CATS = { PG: 'Paraglider', SPG: 'Speedflying (SPG)', TANDEM: 'Tandem', HG: 'Hang' };
  // Vingetype innen grenen: mini- og single skin-vinger glir annerledes og holdes for seg i sammenligninger
  const WING_TYPES = { '': 'Vanlig vinge', mini: 'Miniwing', single: 'Single skin' };

  // Leaflet avslutter en zoom og endrer størrelse litt etterpå, også når kartet er fjernet i mellomtiden, og feiler da
  const mapRemove = L.Map.prototype.remove;
  L.Map.include({ remove() { mapRemove.call(this); this._animatingZoom = false; this._loaded = false; return this; } });

  // ---------- Formatering (js/format.js) ----------
  const { esc, num, nOf, km, fmtDur, hours, fmtClock, fmtClockS, fmtDate, MONTHS } = window.Format;

  // ---------- Flysteder (startstedsregisteret til klubben) ----------
  // Startstedene og landingene i registeret (register.sites i oppsettet for kildene, js/sources.js). Navnet og
  // lisensen vises fra oppsettet (register.label, credits).
  const REGISTER = window.Src.get('register.sites') || [];
  const LAUNCHES = [], LANDINGS = [], SITE_IDS = [];
  // Egne flysteder (fra kartdataene, filnavn eller stedsnavn) ligger i localStorage. extra = forslag under import.
  function loadSites(extra = []) {
    LAUNCHES.length = 0; LANDINGS.length = 0; SITE_IDS.length = 0;
    for (const x of [...REGISTER, ...Store.LS.get('sites', []), ...Store.sharedSites, ...extra]) (x.kind === 'landing' ? LANDINGS : LAUNCHES).push(x);
    SITE_IDS.push(...new Set(LAUNCHES.map((x) => x.site)));
  }
  loadSites();
  const isCustomSite = (id) => !!(LAUNCHES.find((x) => x.site === id) || {}).custom;
  const siteName = (id) => (LAUNCHES.find((s) => s.site === id) || {}).siteName || id || 'Ukjent';
  const siteMain = (id) => LAUNCHES.find((s) => s.site === id && s.main) || LAUNCHES.find((s) => s.site === id);
  // Våre navn på startene hos kilden (src/startnames.js): navnet hos kilden → [vårt navn, kommune eller område].
  // Mellomlagres i 6 timer. Navnet hos kilden står fortsatt på stedssiden og brukes til søk og kobling.
  let START_NAMES = Store.LS.get('startNames', null)?.names || {};
  const startLabel = (n) => (n && START_NAMES[n]?.[0]) || n;
  const startArea = (n) => (n && START_NAMES[n]?.[1]) || null;
  (async () => {
    const c = Store.LS.get('startNames', null);
    if (c && Date.now() - c.at < 6 * 3600e3) return;
    try { const r = await Store.places.names(); START_NAMES = r.names || {}; Store.LS.set('startNames', { at: Date.now(), names: START_NAMES }); } catch { /* uten innlogging eller nett: navnene hos kilden */ }
  })();
  function nearest(list, p, maxM) {
    let best = null, bd = Infinity;
    for (const s of list) { const d = Analysis.dist(p, s); if (d < bd) { bd = d; best = s; } }
    return bd <= maxM ? { ...best, distance: bd } : null;
  }

  // ---------- Vinger ----------
  const wings = () => Store.wings();
  const wingById = (id) => wings().find((w) => w.id === id);
  // Vingen i 3D: teksten gir målene (View3D.wingShape), fargene fra egen vinge under Utstyr når de er valgt
  // Vingen til 3D-avspillingen: teksten, pilotens eget fargevalg (egne vinger) og klubbpiloten (fargen eieren har satt)
  const wing3d = (f) => {
    if (f.ext) return { text: f.gliderInFile || '', pilot: f.pilotId || null };
    const w = isMine(f) ? wingById(f.wingId) : null;
    return { text: (w && w.name) || f.gliderInFile || '', model: (w && w.model) || null, pick: (w && w.colors3d) || null, size: (w && w.size3d) || null };
  };
  // Henter formene for vingene og gir { shape, color } til View3D. Ukjente modeller uten egen farge får sporfargen (fallback).
  async function wings3d(list) {
    const shapes = await Store.wingShapes(list.map((x) => x.wing)).catch(() => null);
    return list.map((x, i) => {
      const s = shapes && shapes[i];
      if (!s) return null;
      const color = s.colorSrc === 'ingen' ? x.fallback : s.color;
      return { shape: s, color };
    });
  }
  function matchWing(name) {
    if (!name) return null;
    const n = name.toLowerCase().replace(/\s+/g, ' ').trim();
    return wings().find((w) => [w.name, ...(w.aliases || [])].some((a) => a && n.includes(a.toLowerCase()))) || null;
  }

  // Vingelista fra kilden («Edit my wings»): vingene der er egne, med periode. Vinger som bare finnes på turene,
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
      // Samme navn først, ellers en vinge der navnet fra kilden inneholder et kjent navn (Nova Mentor 2 XS → Nova Mentor 2)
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

  // Vingenavn fra kilden er fasit. Finnes vingen ikke under Utstyr, opprettes den (tidligste dato blir «i bruk fra»).
  const SPG_RE = /mirage|speed|blade|nano|session|hook|kestrel|fazer|mitril|r-?zero|\bflash\b/i;
  function ensureWing(name, cat, date) {
    if (date && !/^(19[89]|20)\d\d-/.test(date)) date = null;
    name = String(name || '').replace(/\s+/g, ' ').trim();
    if (!name || /^(ukjent|unknown|-)$/i.test(name)) return null;
    const ws = wings();
    let w = matchWing(name);
    if (w) {
      if (w.from === 'ext' && date && (!w.since || date < w.since)) { const x = ws.find((y) => y.id === w.id); x.since = date; Store.saveWings(ws); }
      return w;
    }
    w = { id: 'w-' + Store.uid(), name, category: cat === 'SPG' || SPG_RE.test(name) ? 'SPG' : 'PG', cls: '', aliases: [name], since: date || null, lastCheck: date || null, checkMonths: 24, active: false, from: 'ext' };
    if (flOwned && !flOwned.includes(normWing(name))) w.ownership = 'annen';
    ws.push(w); Store.saveWings(ws);
    return w;
  }

  // Ny egen vinge fra et vingenavn i sporfilene: gren etter flertallet av turene, i bruk fra den første turen.
  // g: { name, names, list } der list er kandidater ({ f }) eller turer.
  function wingFromFiles(g) {
    const fs = g.list.map((x) => x.f || x), cats = fs.map((f) => f.category);
    const first = fs.map((f) => f.date).filter((d) => /^(19[89]|20)\d\d-\d\d-\d\d$/.test(d)).sort()[0] || null;
    const w = { id: 'w-' + Store.uid(), name: g.name, category: cats.filter((x) => x === 'SPG').length > cats.length / 2 ? 'SPG' : 'PG', cls: '',
      aliases: [...g.names], since: first, lastCheck: first, checkMonths: 24, active: true };
    const ws = wings(); ws.push(w); Store.saveWings(ws);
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
      onEachFeature: (ft, l) => l.bindTooltip(`<b>${esc(ft.properties.name)}</b><br>${esc(ft.properties.label)}<br><span class="muted">${esc(asNote())}</span>`, { sticky: true }),
    });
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
  const topoLayer = () => new TopoLayer({ maxZoom: TOPO.max || 18, className: 'topo-tiles', attribution: attrOf('topo', 'base') });
  const TOPO_LABEL = tile('topo').label || 'Kart';
  const SAT_LABEL = tile('sat').label || 'Flyfoto';
  const satLayer = (maxZoom = 18) => L.tileLayer(tile('sat').url || '', { maxZoom: Math.min(maxZoom, tile('sat').max || maxZoom), attribution: attrOf('sat') });
  // Lenke til et punkt i et kart utenfor siden (links.map), eller null
  // Navnet på kilden for turer og startsteder, slik det vises i siden (ext.label i oppsettet). HTML-escapet.
  const EXT_NAME = esc(window.Src.label('ext', 'kilden'));
  // Navnet på appen i appkoblingen (app.label i oppsettet), som over
  const APP_NAME = esc(window.Src.label('app', 'appen'));
  // Under den samlede siden (app.hofstad.net/flylogg/) stoppes det åpne API-et, MCP, tokenene og administrasjonen
  // (docs/grunnsti.md). Valg som bare virker på Flyloggs egen adresse, lenker dit med ↗. Lenkene til Været går til
  // /vaeret/ der, ellers til wx.hofstad.net.
  const IN_APP = /^\/flylogg\//.test(location.pathname);
  const OWN = IN_APP ? 'https://flights.hofstad.net' : location.origin;
  const WX_BASE = IN_APP ? '/vaeret/' : 'https://wx.hofstad.net/';
  const WX_TGT = IN_APP ? '' : ' target="_blank" rel="noopener"';
  const wxStationHref = (s) => (s && (s.no || s.id) ? WX_BASE + '#/stasjon/' + encodeURIComponent(s.no || s.id) : '');
  const wxStationLink = (s, html) => { const h = wxStationHref(s); return h ? `<a class="inlink" href="${esc(h)}"${WX_TGT}>${html}</a>` : html; };
  // ?egen: egen adresse sender ikke videre til den samlede siden (src/redirect.js)
  const ownOnly = (hash, text, cls = 'btn') => `<a class="${cls}" href="${esc(OWN + '/?egen' + hash)}" target="_blank" rel="noopener">${text} ↗</a>`;
  // Konto › Admin og Konto › Tokener (konto/admin, konto/tokener). Den samlede siden stopper dem, så der går lenken til
  // Konto på Flyloggs egen adresse.
  const kontoLink = (page, text, cls = 'btn') => (IN_APP ? `<a class="${cls}" href="${esc(OWN + '/konto/' + page)}" target="_blank" rel="noopener">${text} ↗</a>` : `<a class="${cls}" href="konto/${esc(page)}">${text}</a>`);
  // Lenkene til Været og Status i HTML-en går til de andre delene på samme side under app.hofstad.net
  if (IN_APP) {
    document.querySelectorAll('[data-app-href]').forEach((a) => { a.setAttribute('href', a.dataset.appHref); a.querySelector('.ext-mark')?.remove(); });
    document.querySelectorAll('[data-app-hide]').forEach((x) => { x.hidden = true; });
  }
  // Navnet på startstedsregisteret til klubben (register.label i oppsettet), som over
  const REG_NAME = esc(window.Src.label('register', 'startstedsregisteret'));
  // Klubbregisteret (clubs.label og clubs.link i oppsettet)
  const REG_CLUBS = window.Src.label('clubs', 'klubbregisteret');
  const REG_CLUBS_URL = window.Src.get('clubs.link') || '';
  // Fargen på merket for kilden til et eget startsted
  const srcClass = (x) => (x.sourceType === 'map' || x.sourceType === 'app' ? x.sourceType : x.source === 'filnavn' ? 'file' : 'name');
  const mapLink = (lat, lon, z = 15) => window.Src.url('links.map', { lat: (+lat).toFixed(5), lon: (+lon).toFixed(5), z });
  // Lenke som åpnes i ny fane, eller bare teksten når adressen mangler. text er HTML (allerede escapet).
  const linkTo = (u, text) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${text}</a>` : text);
  // Kildene og krediteringene fra oppsettet (credits: [{ text, url }]), vist der dataene brukes
  const creditsHtml = () => {
    const list = window.Src.get('credits');
    return Array.isArray(list) && list.length ? `<p class="muted small credits">Kilder: ${list.map((c) => linkTo(c.url, esc(c.text))).join(' · ')}</p>` : '';
  };

  // ---------- Import ----------
  // Opplysninger fra nettjenester per fil (relPath): notater, vinge og startsted fra kilden
  const EXT = new Map();
  const fromWeb = (path) => /^(app|ext)\//.test(path || '');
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
  // Et filnavn er bare et startstedsnavn når det har et ord som ligner et stedsnavn. Dato, klokkeslett, løpenummer,
  // instrumentkoder («XCT-ABC-01») og ord som «test» og «track» er ikke steder.
  const DATEISH = /(^|[\s_.-])(\d{4}[-_.]?\d{2}[-_.]?\d{2}|\d{1,2}[._-]\d{1,2}[._-]\d{2,4})(?=$|[\s_.T-])/g;
  const NOT_PLACE = /^(test|track|tracklog|spor|flight|flytur|tur|log|logg|igc|gpx|kml|xct|xctrack|flyskyhy|seeyou|navigator|flymaster|syride|skytraxx|oudie|naviter|vario|gps|garmin|untitled|uten|navn|ny|new|copy|kopi|export|eksport|file|fil|pg|hg|spg|xc)$/i;
  function placeHint(v) {
    const t = String(v ?? '').replace(/_+/g, ' ').replace(DATEISH, ' ').replace(/(^|\s)\d{1,2}[-_.:h]\d{2}([-_.:]\d{2})?(?=$|\s)/g, ' ')
      .replace(/\s+/g, ' ').replace(/^[\s.:-]+|[\s.:-]+$/g, '').trim();
    const words = t.split(/[\s.-]+/).filter((w) => /^\p{L}{2,}$/u.test(w) && !NOT_PLACE.test(w) && !/^\p{Lu}{2,3}$/u.test(w));
    return words.length ? t : null;
  }
  // Eldre importer kunne gi egne startsteder navn etter filnavnet («2025-05-20-test2»), og steder uten treff i
  // stedsnavnene fikk koordinatene som navn («Startsted 61,700, 8,900»). De får navnet til et kjent startsted innen 400 m,
  // et startsted fra appen eller nærmeste stedsnavn, og turene derfra får det nye navnet. Steder med koordinater
  // som navn prøves igjen høyst én gang i uka (named). Navn brukeren har gitt selv, røres ikke.
  const COORD_NAME = /^Startsted -?\d+[.,]\d+, -?\d+[.,]\d+$/;
  const RETRY_NAME = 7 * 864e5;
  async function cleanFileSiteNames() {
    const own = Store.LS.get('sites', []), now0 = Date.now();
    // Bare steder som fortsatt heter det filnavnet ga (hint), eller koordinatene. Et navn brukeren har skrevet selv, er ulikt begge.
    const fromFile = (x) => x.source === 'filnavn' && x.siteName === x.hint && !placeHint(x.siteName);
    const fromCoords = (x) => x.source === 'koordinater' && COORD_NAME.test(x.siteName || '') && !(now0 - (x.named || 0) < RETRY_NAME);
    const bad = own.filter((x) => x.custom && (fromFile(x) || fromCoords(x))).slice(0, 30);
    if (!bad.length) return 0;
    const known = LAUNCHES.filter((l) => !l.custom && Number.isFinite(l.lat) && Number.isFinite(l.lon));
    const near = (x) => known.map((l) => [l, SiteLookup.dist(x, l)]).filter(([, d]) => d <= 400).sort((a, b) => a[1] - b[1])[0]?.[0];
    const renamed = new Map(), tried = new Set();
    for (const x of bad) {
      if (!Number.isFinite(x.lat)) continue;
      const k = near(x);
      const pg = k ? null : (await SiteLookup.appSites([x], 400))[0];
      const pn = k || pg ? null : await SiteLookup.placeName(x);
      const name = k ? k.siteName : pg ? pg.name : pn ? pn.name : null;
      if (name) renamed.set(x.site, { siteName: name, source: k ? 'nærmeste startsted' : pg ? APP_NAME : pn.source, sourceKind: pn?.kind || null });
      else if (fromFile(x)) renamed.set(x.site, { siteName: `Startsted ${num(x.lat, 3)}, ${num(x.lon, 3)}`, source: 'koordinater', named: now0 });
      else tried.add(x.site);
    }
    const now = Store.LS.get('sites', []); // les på nytt: listen kan ha endret seg imens
    for (const x of now) {
      if (renamed.has(x.site) && (fromFile(x) || (x.source === 'koordinater' && COORD_NAME.test(x.siteName || '')))) Object.assign(x, renamed.get(x.site));
      else if (tried.has(x.site)) x.named = now0;
    }
    Store.LS.set('sites', now); loadSites();
    // Turene får bare et nytt navn når stedet fikk et ekte navn, ikke bare koordinatene på nytt
    const real = new Set([...renamed].filter(([, v]) => v.source !== 'koordinater').map(([k]) => k));
    for (const f of (await Store.allFlights()).filter((f) => renamed.has(f.siteId))) { f.launchName = renamed.get(f.siteId).siteName; await Store.putFlight(f); }
    return real.size;
  }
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
    if (!inSub && segs.length) h.site = placeHint(segs.join(' - ').replace(/\s+(speed\s*fly\w*\s*)?\d*$/i, '').trim());
    // En mappe som heter som en vinge («Ozone Zeolite 2») sier hvilken vinge turen er fløyet med
    if (inSub && !/^\d/.test(top) && !h.lent) h.folderGear = top;
    return h;
  }
  const mergeHints = (list) => list.reduce((a, b) => {
    for (const k of Object.keys(b)) if (a[k] == null || a[k] === false) a[k] = b[k];
    return a;
  }, {});
  const shareName = (a, b) => { const t = (x) => String(x || '').toLowerCase().split(/[\s.]+/).filter((w) => w.length > 1); const A = t(a); return t(b).some((w) => A.includes(w)); };

  // Turer for andre piloter (tandempassasjer, en venns spor) starter som «Bare meg»: piloten har ikke sagt ja til å dele
  const ownTrip = (hints, pilotName) => !!(fromWeb(hints.relPath) || isMeName(pilotName));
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
    if (EXT.get(hints.relPath)?.cat) cat = EXT.get(hints.relPath).cat; // klassen fra kilden er fasit
    return {
      sel: true, name, relPath: hints.relPath || name, fromZip, format: track.format, text, meta: track.meta, an, opts, hints, glider,
      gliderFrom: extGlider || clean(track.meta.glider) ? 'fil' : hints.folderGear ? 'mappe' : hints.gear ? 'filnavn' : null,
      f: {
        id: Store.uid(),
        // Datoen er dagen i norsk tid da turen startet, ikke datoen i UTC fra fila (en tur 00:30 om sommeren er 22:30 UTC dagen før)
        date: start ? osloDate(start) : track.meta.date || osloDate(),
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
        notes: ext?.notes || (hints.lent && !isMeName(pilotName) ? 'Fløyet med utlånt vinge.' : ''), rating: 0, wind: '', visibility: ownTrip(hints, pilotName) ? defaultVis() : 'privat', createdAt: Date.now(),
        ...(ext?.extRef ? { extRef: ext.extRef } : {}),
      },
    };
  }

  // Tall som serveren ikke lagret (capped, src/trackcheck.js)
  const CAPPED = { duration: 'flytida', starts: 'antall starter', 'stats.score': 'XC-poengene', 'stats.trackLength': 'sporlengden', 'stats.straight': 'avstanden fra start til landing',
    'stats.maxDist': 'største avstand fra start', 'stats.glideKm': 'glidedistansen', 'stats.maxAlt': 'makshøyden', 'stats.takeoffAlt': 'starthøyden', 'stats.landingAlt': 'landingshøyden' };
  // Nøkkeltallene som lagres på turen (public/js/summary.js)
  const { summarize, STATS_VERSION } = window.Summary;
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

  // En egen tur uten spor som et nytt spor hører til: samme dag, én start, og starttid innen en halvtime. Uten
  // starttid må flytida være omtrent den samme, og det må være den eneste slike turen den dagen. Turer som allerede
  // har fått et spor i samme import (taken), hoppes over.
  function manualMatch(existing, f, taken = new Set()) {
    if (!f.start) return null;
    const near = existing.filter((o) => !o.track && !o.ext && isOwner(o) && isMine(o) && o.date === f.date && (o.starts || 1) === 1 && !taken.has(o.id));
    const gap = (o) => Math.abs(o.start - f.start);
    const byTime = near.filter((o) => o.start && gap(o) <= 30 * 60000).sort((a, b) => gap(a) - gap(b));
    if (byTime.length) return byTime[0];
    const byDur = near.filter((o) => !o.start && o.duration && f.duration && Math.abs(o.duration - f.duration) <= Math.max(600, f.duration * 0.25));
    return byDur.length === 1 ? byDur[0] : null;
  }
  const attachNote = (o) => `Legges til turen du førte uten spor, ${fmtDate(o.date)}${o.start ? ' kl. ' + fmtClock(o.start) : ''} (${fmtDur(o.duration)})`;

  async function saveCandidate(c) {
    // Vario-fil som erstatter et spor fra appen: behold turens id, synlighet, notater og koblingen til appen
    if (c.replaces) {
      const o = c.replaces;
      // Turen beholder sin synlighet. Bare et valg piloten har gjort på raden i gjennomgangen (visSet), endrer den, så
      // en automatisk import (bokmerket) aldri gjør en tur synlig for flere enn før.
      c.f = { ...c.f, id: o.id, visibility: (c.visSet && c.f.visibility) || o.visibility || c.f.visibility, notes: o.notes || c.f.notes, lesson: o.lesson || c.f.lesson, rating: o.rating ?? c.f.rating, incident: o.incident ?? c.f.incident,
        wingId: c.f.wingId || o.wingId, appRef: o.appRef || c.f.appRef, extRef: o.extRef || c.f.extRef, replacedTrack: o.track ? { file: o.track.file, path: o.track.path } : null,
        wind: o.wind || c.f.wind, windFrom: o.windFrom ?? c.f.windFrom ?? null, windMs: o.windMs ?? c.f.windMs ?? null, hike: o.hike || c.f.hike, createdAt: o.createdAt || c.f.createdAt,
        ...(o.csvSite ? { csvSite: o.csvSite } : {}) };
      // Turen var ført for hånd: gren og vinge er pilotens valg. Startstedet fra sporet vinner, ellers det som var ført.
      if (c.replaces === c.attach) {
        Object.assign(c.f, { category: o.category || c.f.category, wingId: o.wingId || c.f.wingId, updatedAt: Date.now() });
        if (!c.f.siteId && o.siteId) Object.assign(c.f, { siteId: o.siteId, launchName: o.launchName });
      }
    }
    await Store.putTrack({ id: c.f.id, name: c.name, text: c.text, ...(c.enc === 'latin1' ? { enc: 'latin1' } : {}) });
    try { await Store.putFlight(c.f); } catch (e) {
      // Turen fantes fra før (for eksempel lagret fra en annen fane): sporet som ble sendt først, ryddes bort
      if (e.duplicate && !c.replaces) await Store.deleteFlight(c.f.id).catch(() => {});
      throw e;
    }
  }

  // ---------- Ruting ----------
  let cleanup = [];
  // Hver navigering får et nummer. En side som fortsatt laster når brukeren går videre, skal ikke tegne over den nye
  // siden eller binde seg til bryterne der: pageToken() gir en sjekk som er sann når siden er forlatt.
  let routeGen = 0;
  const pageToken = () => { const g = routeGen; return () => g !== routeGen; };
  const pageOf = (hash) => (hash || '#/oversikt').split('?')[0].split('/')[1] || 'oversikt';
  // Bokmerket åpner vinduet med ?fl=. Eldre bokmerker peker på en side med et annet navn, så et vindu fra bokmerket går
  // alltid til siden for kilden.
  if (/[?&]fl=/.test(location.search) && pageOf(location.hash) !== 'kilde') history.replaceState(null, '', location.pathname + location.search + '#/kilde');
  // Undersidene markerer hovedsiden de hører til
  const NAV_PARENT = { samlinger: 'dag', samling: 'dag', tur: 'turer', sammenlign: 'turer', app: 'innstillinger', kilde: 'innstillinger', brukere: 'innstillinger', status: 'innstillinger', glid: 'utstyr', startsteder: 'flysteder', stedsnavn: 'flysteder', flysted: 'flysteder', klubbpiloter: 'klubb', vinger: 'klubb', piloter: 'klubb', utvikling: 'oversikt' };
  function markNav(page) {
    // Samlinger ligger under Debrief for Admin, ellers under Dagsvisning
    const at = /^samling/.test(page) && Store.me?.admin ? 'debrief' : NAV_PARENT[page] || page;
    $$('[data-nav]').forEach((a) => {
      const on = a.dataset.nav === at;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', page === at ? 'page' : 'true'); else a.removeAttribute('aria-current');
    });
    $('#tabmore')?.classList.toggle('active', !!$('#moremenu [data-nav].active'));
    // Det felles toppfeltet (js/shell.js) markerer bare lik adresse. Her markeres hovedsiden også på undersider.
    $$('.hn-nav a[href*="#/"]').forEach((a) => {
      const on = a.getAttribute('href').split('#/')[1]?.split(/[/?]/)[0] === at;
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  // Menylinja nederst på smal skjerm: fire valg og «Mer» med resten av sidene. Lenkene kopieres fra sidemenyen, så
  // ikoner og navn bare står ett sted.
  function buildTabbar() {
    const bar = $('#tabbar'), menu = document.createElement('div'), more = document.createElement('button');
    const link = (key, text) => {
      const a = $(`.side [data-nav="${key}"]`).cloneNode(true);
      a.className = key === 'logg' ? 'cta' : ''; a.removeAttribute('title'); a.removeAttribute('aria-label');
      const t = a.querySelector('span') || a.appendChild(document.createElement('span'));
      if (text) t.textContent = text;
      return a;
    };
    const tabs = [['oversikt'], ['turer'], ['logg'], ['dag', 'Dag']];
    const rest = $$('.side nav [data-nav]').map((a) => [a.dataset.nav]).filter(([k]) => !tabs.some(([t]) => t === k));
    menu.id = 'moremenu'; menu.className = 'moremenu'; menu.hidden = true;
    menu.append(...[...rest, ['innstillinger', 'Innstillinger i Flylogg']].map(([k, t]) => link(k, t)));
    more.type = 'button'; more.id = 'tabmore'; more.setAttribute('aria-expanded', 'false'); more.setAttribute('aria-controls', 'moremenu');
    const ico = document.createElement('span'), label = document.createElement('span');
    ico.className = 'dots'; ico.setAttribute('aria-hidden', 'true'); label.textContent = 'Mer';
    more.append(ico, label);
    // Lenkene til de andre sidene på domenet kommer sist, under en strek
    const sites = $$('.side nav a.ext').map((a) => a.cloneNode(true));
    if (sites.length) { const hr = document.createElement('hr'); hr.className = 'moresep'; menu.append(hr, ...sites); }
    bar.append(...tabs.map(([k, t]) => link(k, t)), more, menu);
    const open = (on) => { menu.hidden = !on; more.setAttribute('aria-expanded', String(on)); };
    more.onclick = () => { open(menu.hidden); if (!menu.hidden) menu.querySelector('a').focus({ preventScroll: true }); };
    menu.addEventListener('click', (e) => { if (e.target.closest('a')) open(false); });
    document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target) && !more.contains(e.target)) open(false); }, true);
    // Esc lukker menyen, og den lukkes også når tastaturet går videre ut av den
    bar.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { open(false); more.focus({ preventScroll: true }); } });
    bar.addEventListener('focusout', (e) => { if (!menu.hidden && e.relatedTarget && !menu.contains(e.relatedTarget) && e.relatedTarget !== more) open(false); });
  }
  // Fokus etter navigering: skjermlesere og tastatur starter på overskriften. Siden ruller ikke av det.
  function focusHeading() {
    const h = $('#view h1'); if (!h) return;
    h.tabIndex = -1; h.focus({ preventScroll: true });
  }
  // Husker hvilken knapp, lenke eller overskrift som har fokus, og gir det tilbake når innholdet er tegnet på nytt
  function keepFocus(root = view) {
    const a = document.activeElement;
    if (!a || a === document.body || !root.contains(a)) return () => {};
    if (a.matches('h1')) return focusHeading;
    const at = [...a.attributes].find((x) => x.name === 'id' || x.name === 'href' || x.name.startsWith('data-'));
    return () => {
      if (!at || (document.activeElement && document.activeElement !== document.body)) return;
      const el = [...root.querySelectorAll(a.tagName)].find((x) => x.getAttribute(at.name) === at.value);
      if (el) el.focus({ preventScroll: true });
    };
  }
  // En side med noe som ikke er lagret, setter leaveGuard til en funksjon som gir spørsmålet, eller '' når alt er lagret
  let leaveGuard = null;
  function mayLeave() {
    const q = leaveGuard && leaveGuard();
    if (q && !confirm(q + ' Vil du forlate siden likevel?')) return false;
    leaveGuard = null; return true;
  }
  // Når bokmerket henter til dette vinduet, tar siden imot meldingene fra det. Byttes siden, slutter den å ta imot, og
  // bokmerket stopper fordi ingenting blir lagret. Mens hentingen pågår, åpnes andre sider derfor i en ny fane, og denne
  // blir stående. Har det ikke kommet noe fra bokmerket på 5 minutter, regnes hentingen som stoppet.
  let flRunAt = 0;
  const flRunning = () => Date.now() - flRunAt < 5 * 60e3;
  let hashNow = location.hash;
  async function navigate(e) {
    if (flRunning()) {
      const want = location.hash || '#/oversikt';
      if (pageOf(want) !== 'kilde') { history.replaceState(null, '', hashNow); window.open(location.pathname + want, '_blank', 'noopener'); }
      return;
    }
    if (!mayLeave()) { history.pushState(null, '', e.oldURL); return; } // pushState gir ingen ny hashchange
    const from = hashNow, before = document.activeElement; hashNow = location.hash;
    // Samme side med et annet utvalg (år, område, klubb): valget som ble brukt, beholder fokus
    const keep = pageOf(from) === pageOf(hashNow) ? keepFocus() : null;
    const done = route(), gen = routeGen;
    await done;
    const now = document.activeElement;
    if (gen !== routeGen || (now && now !== document.body && now !== before)) return; // forlatt, eller brukeren er i gang
    if (keep) keep();
    if (view.contains(document.activeElement)) return;
    // Tilbake fra en tur: raden den ble åpnet fra
    const row = pageOf(from) === 'tur' && pageOf(hashNow) === 'turer' && $$('#list td a').find((a) => a.getAttribute('href') === from);
    if (row) row.focus({ preventScroll: true }); else focusHeading();
  }
  // Viser siden i adressen. Feiler den (serveren svarer ikke), sier siden fra i stedet for å la forrige side stå.
  async function route() {
    if (flRunning()) return; // siden må stå, også ved f.eks. temabytte
    const gen = ++routeGen;
    try { await showPage(gen); } catch (e) {
      if (gen !== routeGen) return;
      console.error(e);
      view.innerHTML = `<header class="page-head"><h1>Siden kunne ikke vises</h1></header>
        <section class="card" role="alert"><p>${esc(e.status ? e.message : navigator.onLine === false ? 'Du er uten nett.' : 'Noe gikk galt da siden ble hentet.')}</p>
        <button class="btn primary" id="retry">Prøv igjen</button></section>`;
      $('#retry').onclick = () => route();
    }
    if (gen === routeGen) { setTitle(); scrollFocus(); }
  }
  // Et felt som kan rulles, men ikke har noe å trykke på, må kunne få fokus, ellers når ikke tastaturet innholdet
  const scrollFocus = () => $$('.hscroll, .scroll', view).forEach((el) => {
    if (el.hasAttribute('tabindex') || el.querySelector('a[href], button, input, select') || (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)) return;
    el.tabIndex = 0; el.setAttribute('role', 'group');
    el.setAttribute('aria-label', el.closest('section, details')?.querySelector('h2, summary')?.textContent.trim() || 'Tabell');
  });
  const setTitle = () => { const h = $('h1', view)?.textContent.replace(/\s+/g, ' ').trim(); document.title = h ? `${h.slice(0, 80)} – Flylogg` : 'Flylogg'; };
  function pageUnknown() {
    view.innerHTML = '<header class="page-head"><h1>Fant ikke siden</h1></header><section class="card"><p>Adressen finnes ikke i Flylogg.</p><a class="btn primary" href="#/oversikt">Til oversikten</a></section>';
  }
  async function showPage(gen) {
    cleanup.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
    cleanup = [];
    const [, page = 'oversikt', arg, arg2] = (location.hash || '#/oversikt').split('?')[0].split('/');
    markNav(page);
    if (!/^(turer|tur|dag|flysted)$/.test(page)) flightsState = null;
    view.scrollTop = 0; window.scrollTo(0, 0);
    const pages = { oversikt: pageOverview, logg: pageLog, turer: pageFlights, tur: pageFlight, dag: pageDay, debrief: pageDebrief, samlinger: pageGatherings, samling: pageGathering, klubb: pageClub, piloter: pagePilots, brukere: pageUsers, status: pageStatus, utvikling: pageDevelopment, utstyr: pageGear, flysteder: pageSites, flysted: pageSite, kart: pageMap, sammenlign: pageCompare, app: pageApp, kilde: pageSource, innstillinger: pageSettings, klubbpiloter: pageClubPilots, vinger: pageWings, glid: pageGlide, startsteder: pageTakeoffs, stedsnavn: pageNames, konkurranser: pageComps, oppgaver: pageTasks, sok: pageSearch };
    // Statistikken er slått sammen med oversikten og turlista. Gamle lenker sendes videre.
    if (page === 'statistikk') { location.replace('#/oversikt' + (arg ? '/' + arg : '')); return; }
    if (page !== 'logg') await ensureStats(await Store.allFlights()); // gjør bare noe etter at analysen er endret
    if (gen !== routeGen) return; // brukeren har gått videre imens
    if (/^(turer|flysted|klubbpiloter)$/.test(page)) prefetch3D(); // herfra åpnes gjerne en tur
    if (IN_APP && OWN_ONLY[page]) { pageOwnOnly(page); return; }
    await (page === '' ? pageOverview : Object.hasOwn(pages, page) ? pages[page] : pageUnknown)(arg, arg2);
  }
  // Sider som bare virker på Flyloggs egen adresse: administrasjonen, stedene og koblingen til appen (docs/grunnsti.md)
  const OWN_ONLY = { brukere: 'Brukere og klubber', status: 'Status for Flylogg', app: APP_NAME, stedsnavn: 'Stedsnavn' };
  function pageOwnOnly(page) {
    view.innerHTML = `<header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger i Flylogg</a> › ${OWN_ONLY[page]}</h1></header>
      <section class="card"><p>Denne siden finnes bare på Flyloggs egen adresse.</p><p>${ownOnly(location.hash, 'Åpne der', 'btn primary')}</p></section>`;
  }

  // ---------- Felles ----------
  // Fanene øverst på sider som hører sammen. Hver fane er en egen side med egen adresse, så gamle lenker virker, og
  // menyen markerer hovedsiden (NAV_PARENT). hide: faner som ikke skal vises for denne brukeren.
  const PAGE_TABS = {
    oversikt: [['oversikt', 'Oversikt'], ['utvikling', 'Utvikling']],
    // Piloter: brukerne av Flylogg, og for den som har hentet klubbpiloter, samme side som klubbpilotene (#/klubbpiloter)
    klubb: [['klubb', 'Klubb'], ['piloter', 'Piloter'], ['klubbpiloter', 'Piloter'], ['vinger', 'Vinger']],
  };
  const pageTabs = (group, at, hide = []) => `<nav class="tabs pagetabs" aria-label="Faner i ${PAGE_TABS[group][0][1]}">${PAGE_TABS[group].filter(([k]) => !hide.includes(k))
    .map(([k, t]) => `<a class="tab${k === at ? ' active' : ''}" href="#/${k}"${k === at ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
  // Én fane for piloter. Eieren og den som har hentet klubbpiloter, får dem og brukerne på samme side (#/klubbpiloter), andre får
  // brukerne (#/piloter). clubs: fra Store.ext.clubs()
  const hasExtPilots = (clubs = []) => !!Store.me?.owner || clubs.some((c) => c.pilots > 0);
  const clubTabs = (at, clubs = []) => hasExtPilots(clubs) ? pageTabs('klubb', at === 'piloter' ? 'klubbpiloter' : at, ['piloter']) : pageTabs('klubb', at, ['klubbpiloter', 'vinger']);
  // Brukerne av Flylogg som viser statistikken sin for deg (fra Store.members.pilots)
  const usersTable = (pilots) => pilots.length ? `<table class="tbl rows"><thead><tr><th></th><th>Pilot</th><th>Klubb</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th><th class="r">Lengste</th><th>Siste tur</th></tr></thead><tbody>
      ${pilots.map((p) => `<tr data-href="#/piloter/${encodeURIComponent(p.id)}" class="${p.me ? 'mine' : ''}"><td class="avcell" data-m="v">${avatarHtml(p.id, p.avatar, p.name, 'sm')}</td>
        <td data-m="a" data-go><a class="rowlink" href="#/piloter/${encodeURIComponent(p.id)}"><b>${esc(p.name)}</b></a>${p.me ? ` <span class="muted small">(${esc(STATS_VIS[p.statsVis])})</span>` : ''}</td><td>${esc(p.club || '–')}</td>
        <td class="r" data-m="b" data-u="${p.n === 1 ? 'tur' : 'turer'}">${p.n}</td><td class="r" data-u="timer">${hours(p.sec)}</td><td class="r" data-u="km XC">${num(p.km, 0)}</td><td class="r${p.best ? '' : ' m-hide'}" data-l="Lengste">${p.best ? num(p.best, 1) + ' km' : '–'}</td>
        <td class="nowrap" data-l="Siste">${p.last ? fmtDate(p.last) : '–'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted pad">Ingen piloter viser statistikken sin ennå.</p>';
  // Klubbpiloten som er samme person som brukeren: koblet av eieren (linkedUser) eller, for deg selv, din egen konto hos
  // kilden (selfId). Aldri ut fra navnet. pilots: fra Store.ext.pilots, sync: fra Store.ext.sync
  const extPilotOf = (userId, pilots, sync, isMe) => pilots.find((x) => x.linkedUser === userId)
    || (isMe && sync?.selfId ? pilots.find((x) => x.extId === String(sync.selfId) || x.aliases?.some((a) => a.extId === String(sync.selfId))) : null) || null;
  // Et kort som kan foldes sammen. Kortene er lukket til de åpnes, og valget huskes i prefs (folds).
  const foldCard = (key, title, hint, body) => `<details class="hn-fold" data-fold="${key}"${Store.LS.get('prefs', {}).folds?.[key] ? ' open' : ''}><summary><h2>${title}</h2><span class="muted small">${hint}</span></summary>${body}</details>`;
  const bindFolds = () => $$('[data-fold]', view).forEach((d) => d.addEventListener('toggle', () => {
    const prefs = Store.LS.get('prefs', {}), k = d.dataset.fold;
    if (!!prefs.folds?.[k] !== d.open) Store.LS.set('prefs', { ...prefs, folds: { ...prefs.folds, [k]: d.open } });
  }));
  const flightTitle = (f) => `${esc(f.siteId ? siteName(f.siteId) : startLabel(f.launchName))}`;
  // Hike & fly: valgt på turen, ellers automatisk når sporet viser minst 100 m stigning til fots over 300 m før start
  const isHike = (f) => f.hike === 'ja' ? true : f.hike === 'nei' ? false : !!(f.stats?.hike && f.stats.hike.gain >= 100 && f.stats.hike.d >= 300 && f.stats.hike.sec < 6 * 3600);
  const hikeBadge = (f) => isHike(f) ? ' <span class="badge hike" title="Hike & fly">H&amp;F</span>' : '';
  const catBadge = (c) => `<span class="badge cat-${esc(c)}">${c === 'TANDEM' ? 'Tandem' : esc(c)}</span>`;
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
  // Lenkene fra navn i lister: piloten til profilen (#/piloter/<bruker>), en klubbpilot til siden sin (#/klubbpiloter/fl-<id>),
  // og startstedet til flystedet. Uten adresse blir navnet stående som tekst.
  const pilotHrefOf = (f) => (/^fl-\d{1,9}$/.test(f.pilotId || '') ? '#/klubbpiloter/' + f.pilotId : isMine(f) && Store.me?.id ? '#/piloter/' + encodeURIComponent(Store.me.id)
    : f.pilot?.id ? '#/piloter/' + encodeURIComponent(f.pilot.id) : '');
  const siteHrefOf = (siteId) => (siteId ? '#/flysted/' + encodeURIComponent(siteId) : '');
  // Dagen turen ble fløyet, fra startstedet når det er kjent (Dagsvisning)
  const dayHrefOf = (f) => (/^\d{4}-\d{2}-\d{2}$/.test(f.date || '') ? '#/dag/' + f.date + (f.siteId ? '/' + encodeURIComponent(f.siteId) : '') : '');
  const nameLink = (href, html) => (href ? `<a class="inlink" href="${esc(href)}">${html}</a>` : html);
  const VIS_TEXT = { privat: 'Bare meg', klubb: 'Klubben', offentlig: 'Alle i Flylogg' };
  const VIS_ICON = { privat: '🔒', klubb: '👥', offentlig: '🌐' };
  // Teksten står i .vis-t, så turlista kan vise bare ikonet på smal skjerm (teksten er der fortsatt for skjermlesere)
  const visBadge = (f) => `<span class="badge vis vis-${esc(f.visibility)}" title="Synlig for: ${esc(VIS_TEXT[f.visibility] || f.visibility)}"><span aria-hidden="true">${VIS_ICON[f.visibility] || ''}</span> <span class="vis-t">${esc(VIS_TEXT[f.visibility] || f.visibility)}</span></span>`;
  const defaultVis = () => (Store.LS.get('prefs', {}).visibility) || 'offentlig';
  // Har brukeren valgt hvem som skal se nye turer? Lagrede turer endres aldri av dette valget.
  // Et valg som ennå ikke er bekreftet av serveren, regnes ikke som valgt.
  const visChosen = () => !!Store.LS.get('prefs', {}).visibility && Store.LS.confirmed('prefs');
  // Før noe lagres av seg selv for en ny bruker (ingen egne turer og ikke valgt ennå), spørres det én gang i box.
  // Valget blir standarden for nye turer.
  async function firstVisChoice(box) {
    // Spørres også når det finnes turer, men ingen bekreftet standard (lagringen av valget kan ha feilet før)
    if (!box || visChosen()) return;
    // Kortet legges øverst i box og fjernes etterpå, så det som alt står der (som resultatet fra bokmerket), blir stående
    const wrap = document.createElement('div');
    wrap.innerHTML = `<section class="card visask first"><h2>Hvem skal se turene?</h2>
      <div class="seg" role="group" aria-label="Synlighet for turene som lagres">${visEntries().map(([v, t]) => `<button data-vis="${v}" aria-pressed="false">${VIS_ICON[v]} ${t}</button>`).join('')}</div>
      <p class="muted small">Bare meg: ingen andre. Klubben: innloggede medlemmer av klubben din. Alle i Flylogg: alle som kan logge inn i Flylogg, ikke åpent på nettet. Notater og vurderinger vises aldri til andre. Andre ser vingen og sporet med tid og posisjon, også før avgang og etter landing. Valget blir standarden for nye turer, og kan endres under Turer og Innstillinger.</p></section>`;
    box.prepend(wrap);
    // Ingenting lagres før serveren har tatt imot valget. Feiler det, står kortet med feilen, og et nytt trykk prøver igjen.
    for (;;) {
      const v = await new Promise((ok) => $$('[data-vis]', wrap).forEach((b) => { b.onclick = () => ok(b.dataset.vis); }));
      try { await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), visibility: v }); break; }
      catch (e) {
        let m = wrap.querySelector('.alert');
        if (!m) { m = document.createElement('div'); m.className = 'alert'; wrap.querySelector('section').append(m); }
        m.textContent = `Valget ble ikke lagret, og ingen turer er lagret ennå. Trykk igjen for å prøve på nytt. (${e.message})`;
      }
    }
    wrap.remove();
  }
  // Synligheten for nye turer gjelder først når serveren har lagret den. Feiler lagringen, står det forrige valget.
  async function saveDefaultVis(sel, done) {
    const before = defaultVis(), v = sel.value;
    sel.disabled = true; toast('Lagrer …');
    try { await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), visibility: v }); done(); }
    catch (e) { sel.value = before; toast('Kunne ikke lagre synligheten, den er fortsatt ' + VIS_TEXT[before].toLowerCase() + '. Prøv igjen. (' + e.message + ')'); }
    finally { sel.disabled = false; }
  }
  // Uten klubb gir «Klubben» ingen andre: valget vises da bare der det alt er valgt, og sier hva det betyr
  const visEntries = (sel) => Object.entries(VIS_TEXT).filter(([v]) => v !== 'klubb' || Store.me?.club || sel === 'klubb')
    .map(([v, t]) => [v, v === 'klubb' && !Store.me?.club ? 'Klubben (du er ikke i en klubb, så ingen andre ser den)' : t]);
  const visOpts = (sel) => visEntries(sel).map(([v, t]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${t}</option>`).join('');
  const isOwner = (f) => f.own !== false; // lastet opp av meg (kan også være en annen pilots spor)
  const myFlights = async () => (await Store.allFlights()).filter(isMine);
  // Dagens dato i norsk tid (toISOString gir gårsdagen etter midnatt om sommeren)
  const osloDate = (t = Date.now()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(t);
  // Det som mangler i loggboka for en egen tur: vinge, vind, notat og vurdering (Turer › Loggbok, Oversikt og tursiden)
  const LOG_PARTS = { vinge: (f) => !f.wingId, vind: (f) => !String(f.wind || '').trim() && f.windFrom == null && f.windMs == null,
    notat: (f) => !String(f.notes || '').trim(), vurdering: (f) => !+f.rating };
  const missingLog = (f) => (f.ext || !isOwner(f) || !isMine(f) ? [] : Object.keys(LOG_PARTS).filter((k) => LOG_PARTS[k](f)));
  const sortFlights = (l) => l.sort((a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || '')) || (b.start || 0) - (a.start || 0));

  // Avkryssingsboks alene i en tabellrute: etiketten rundt gir en trykkflate på minst 24 px. attrs må ha aria-label.
  const cbx = (attrs) => `<label class="cbx"><input type="checkbox" ${attrs}></label>`;
  // Valgt knapp i en gruppe: klassen for utseendet og aria-pressed for skjermlesere
  const press = (btns, isOn, cls = 'on') => btns.forEach((b) => { const on = !!isOn(b); b.classList.toggle(cls, on); b.setAttribute('aria-pressed', String(on)); });
  // Datoen i en turrad er en lenke til turen, så radene også virker med tastatur, skjermleser og «åpne i ny fane»
  const tripLink = (id, text) => `<a class="rowlink" href="#/tur/${id}">${text}</a>`;

  // ---------- Oversikt: nøkkeltall, rekorder, fordeling og sesong for et år eller alle år ----------
  // #/oversikt/<år> eller #/oversikt/alle. Uten valg vises året med den siste turen. #/statistikk/<år> sendes hit.
  // Hvor sporfilene ligger. Brukes i velkomsten og under Logg tur.
  const whereFiles = (open) => `<details class="wherefiles"${open ? ' open' : ''}><summary>Hvor finner jeg filene?</summary><ul>
    <li><b>App på telefonen</b> (XCTrack, Flyskyhy, SeeYou Navigator o.l.): åpne turen i loggboka i appen og velg å dele eller eksportere den som IGC. På Android kan du legge Flylogg på hjemskjermen og dele fila rett til Flylogg. Ellers lagrer du fila og laster den opp her. Noen apper har også en mappe med alle sporene, på Android ofte under <i>Android/data</i>.</li>
    <li><b>Vario eller GPS-instrument</b> (Skytraxx, Flymaster, Syride o.l.): koble instrumentet til PC-en med USB, eller bruk programmet fra produsenten. Sporene er IGC-filer, ofte i en mappe som heter noe med «flights» eller «tracks». Dra hele mappa hit.</li>
    <li><b>Turer du har lastet opp før</b> (XContest, Leonardo o.l.): IGC-fila kan som regel lastes ned fra siden til hver tur.</li>
    <li><b>Klokke</b>: eksporter turen som GPX fra appen til klokka.</li>
    <li><b>Papirlogg eller regneark</b>: bruk fanen «Uten spor (manuell)» under <a href="#/logg">Logg tur</a>. Én tur kan være en hel dag med flere starter. Et regneark lagret som CSV leses inn med alle radene på én gang, og der finnes en mal.</li>
  </ul><p class="muted small">Har du mange filer, kan du pakke dem i en .zip eller velge hele mappa. Samme tur i flere filer blir én tur.</p></details>`;
  // ---------- Appen på telefonen (beslutning 0019) ----------
  // Filene en annen app delte til Flylogg, fra IndexedDB der sw.js la dem. Tas ut én gang, og er de eldre enn et døgn,
  // kastes de. Filer uten kjent filendelse får en ut fra innholdet, så importen kjenner dem igjen.
  const SHARE_DB = 'flylogg-delt', SHARE_STORE = 'filer', SHARE_KEY = 'siste';
  async function takeShared(onlyOld = false) {
    if (!window.indexedDB) return [];
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open(SHARE_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(SHARE_STORE);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    let got = null;
    try {
      await new Promise((res, rej) => {
        const tx = db.transaction(SHARE_STORE, 'readwrite'), st = tx.objectStore(SHARE_STORE), g = st.get(SHARE_KEY);
        g.onsuccess = () => { got = g.result || null; if (got && (!onlyOld || !(Date.now() - got.at <= 864e5))) st.delete(SHARE_KEY); };
        tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
      });
    } finally { db.close(); }
    if (onlyOld || !got || !Array.isArray(got.files) || !(Date.now() - got.at <= 864e5)) return [];
    const out = [];
    for (const f of got.files) {
      if (!(f instanceof Blob)) continue;
      const name = String(f.name || 'delt-fil').replace(/[\\/]/g, '_').slice(-120);
      if (/\.(igc|kml|gpx|zip)$/i.test(name)) { out.push(f); continue; }
      const kind = Parsers.sniff(new Uint8Array(await f.slice(0, 4096).arrayBuffer()));
      out.push(kind ? new File([f], `${name}.${kind}`, { type: f.type, lastModified: f.lastModified }) : f);
    }
    return out;
  }
  // Tilbudet om å installere fra Chrome (beforeinstallprompt). Kommer bare når siden ikke alt er installert.
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); installPrompt = e;
    $$('.installapp').forEach((el) => { el.hidden = false; });
    const btn = $('#installbtn'), tip = $('#installtip');
    if (btn) btn.hidden = false;
    if (tip) tip.hidden = true;
  });
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const touchPhone = () => matchMedia('(pointer: coarse)').matches;
  const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // Kortet på Logg tur: vises på telefon og nettbrett når Flylogg ikke er installert, og ellers når Chrome tilbyr installering
  function installHint() {
    if (standalone()) return '';
    const show = touchPhone() || !!installPrompt;
    return `<section class="card installapp"${show ? '' : ' hidden'}><h2>Del turen rett fra flyappen</h2>
      <p>Legg Flylogg på hjemskjermen. Da står Flylogg i delingsmenyen på telefonen, og du kan dele IGC-fila fra XCTrack, Flyskyhy, SeeYou Navigator eller en annen flyapp rett hit etter landing.</p>
      ${isIos() ? '<p class="muted small">På iPhone og iPad: trykk Del i Safari og velg «Legg til på Hjem-skjerm». Deling av filer til Flylogg virker foreløpig bare på Android, så på iPhone lagrer du fila i Filer og laster den opp her.</p>'
        : `<p class="muted small" id="installtip"${installPrompt ? ' hidden' : ''}>Åpne menyen i Chrome (⋮) og velg «Installer app» eller «Legg til på startsiden».</p>
      <button class="btn primary" type="button" id="installbtn"${installPrompt ? '' : ' hidden'}>Installer Flylogg</button>`}</section>`;
  }
  function bindInstall() {
    const b = $('#installbtn'); if (!b) return;
    b.onclick = async () => {
      if (!installPrompt) return;
      const p = installPrompt; installPrompt = null;
      await p.prompt();
      const { outcome } = await p.userChoice;
      if (outcome === 'accepted') { $$('.installapp').forEach((el) => el.remove()); toast('Flylogg er installert'); }
    };
  }
  // Service workeren tar bare imot filer som deles til Flylogg (sw.js). Adressen er fast og godtas av Trusted Types-policyen.
  // Filer fra en deling som aldri ble lest inn, kastes etter et døgn (også om Logg tur ikke åpnes)
  if (!/^#\/logg\/delt/.test(location.hash)) takeShared(true).catch(() => {});
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker', e.message));
  }
  // Velkomst til en ny bruker uten turer. Står til første tur er lagret.
  function welcomeHtml() {
    const club = !!Store.me?.club;
    return `<section class="card welcome" aria-labelledby="wtitle"><h2 id="wtitle">Velkommen til Flylogg</h2>
      <p>Her samles turene dine med spor, startsted og vinge. Tre steg, så er du i gang:</p>
      <ol class="steps">
        <li><b>Last opp turene dine.</b> Dra hele mappa eller arkivet fra appen eller instrumentet. Startsted, landing og vinge kobles automatisk. <a class="btn primary sm" href="#/logg">Last opp spor</a>${whereFiles(false)}</li>
        <li><b>Bli med i klubben.</b> ${club ? `Du er medlem av ${esc(Store.me.clubShort || 'klubben')}. ✓` : `Da ser du klubbens turer og topplister. <a href="#/klubb">Be om å bli med</a>`}</li>
        <li><b>Velg hvem som ser turene.</b> <label class="inline">Nye turer <select id="wvis">${visOpts(defaultVis())}</select></label>
          <div class="muted small">Bare meg: ingen andre. Klubben: innloggede medlemmer av klubben din. Alle i Flylogg: alle som kan logge inn i Flylogg, ikke åpent på nettet. Notater og vurderinger vises aldri til andre.</div></li>
      </ol></section>`;
  }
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
    const warn = wings().filter((w) => w.active && ownOf(w) === 'egen' && w.lastCheck).map((w) => ({ w, due: addMonths(w.lastCheck, w.checkMonths) })).filter((x) => x.due < new Date().toISOString().slice(0, 10));
    const label = isAll ? 'alle år' : period;
    const recs = recordsHtml(list);
    const todo = list.filter((f) => missingLog(f).length).length;
    // Hull i loggen i perioden: antallet turer per gruppe (js/gaps.js), og lenken til utvalget under Turer
    const gaps = Gaps.count(list.filter(gapOwn), gapCtx(all));
    const gapText = Object.entries(Gaps.GROUPS).filter(([k]) => gaps[k]).map(([k, l]) => `${l.toLowerCase()} ${num(gaps[k])}`).join(', ');
    if (!all.length) {
      view.innerHTML = `${pageTabs('oversikt', 'oversikt')}
        <header class="page-head"><h1>Hei, ${esc(Store.LS.get('session', {}).name || 'pilot')}</h1><div class="actions"><a class="btn primary" href="#/logg">＋ Logg tur</a></div></header>
        ${welcomeHtml()}`;
      $('#wvis').onchange = (e) => saveDefaultVis(e.target, () => toast('Nye turer: ' + VIS_TEXT[e.target.value].toLowerCase()));
      return;
    }
    view.innerHTML = `${pageTabs('oversikt', 'oversikt')}
      <header class="page-head"><h1>Hei, ${esc(Store.LS.get('session', {}).name || 'pilot')}</h1><div class="actions">
        <select id="ovp" aria-label="Periode">${years.map((y) => `<option value="${y}" ${y === period ? 'selected' : ''}>${y}</option>`).join('')}<option value="alle" ${isAll ? 'selected' : ''}>Alle år</option></select>
        <a class="btn primary" href="#/logg">＋ Logg tur</a></div></header>
      <section class="kpis">
        ${kpi('Turer, ' + label, num(t.n), `<a href="#/turer${isAll ? '' : '/aar/' + period}">${nOf(t.starts, 'start', 'starter')} · se turene</a>`)}
        ${kpi('Flytid, ' + label, hours(t.sec) + ' t', `${fmtDur(t.sec / Math.max(1, t.n))} per tur`)}
        ${kpi('XC, ' + label, num(t.km, 1) + ' km', isAll ? `${num(t.pts, 1)} poeng totalt` : `${num(sum6(list, 'points'), 1)} p, 6 beste`)}
        ${kpi('Siste 90 dager', nOf(last90.length, 'tur', 'turer'), daysSince != null ? daysSince < 1 ? 'Sist fløyet i dag' : `Sist fløyet for ${nOf(daysSince, 'dag', 'dager')} siden` : '')}
      </section>
      ${warn.length ? `<div class="alert">⚠ ${warn.map((x) => `<b>${esc(x.w.name)}</b>: sjekk var forfalt ${fmtDate(x.due)}`).join(' · ')} <a href="#/utstyr">Utstyr</a></div>` : ''}
      ${todo ? `<p class="logtodo"><span aria-hidden="true">✎</span> ${nOf(todo, 'tur', 'turer')} ${isAll ? '' : 'i ' + period + ' '}mangler vinge, vind, notat eller vurdering. <a href="#/turer/loggbok${isAll ? '' : '/' + period}">Fullfør loggboka</a></p>` : ''}
      ${gaps.total ? `<p class="gaptodo"><span aria-hidden="true">⚠</span> ${nOf(gaps.total, 'tur', 'turer')} ${isAll ? '' : 'i ' + period + ' '}har hull i loggen (${gapText}). <a href="#/turer/hull${isAll ? '' : '/' + period}">Rett hullene</a></p>` : ''}
      ${milestonesHtml(all)}
      ${recs ? `<section class="records one-row" id="recs">${recs}</section>
        <div class="recmore"><button class="link" id="recall" aria-expanded="false" aria-controls="recs">Vis alle rekorder${isAll ? '' : ' i ' + period}</button></div>` : ''}
      <section class="card"><div class="card-head flushhead"><h2>${isAll ? 'Per år' : 'Per måned, ' + period}</h2><span class="sp"></span>
        <div class="seg" id="dm" role="group" aria-label="Mål">${[['tid', 'Tid'], ['antall', 'Antall'], ['km', 'XC km']].map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('')}</div>
        <div class="seg" id="ds" role="group" aria-label="Fordelt på">${[['gren', 'Gren'], ['vinge', 'Vinge']].map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('')}</div></div>
        <div id="dist"></div></section>
      <div class="grid2 lastrow">
        <section class="card"><h2>Siste tur</h2>
          ${last ? `<a class="last" href="#/tur/${last.id}">
            <div class="last-title">${catBadge(last.category)} ${flightTitle(last)} <span class="muted">${fmtDate(last.date)}</span></div>
            <div class="last-stats"><div><b>${fmtDur(last.duration)}</b><span>flytid</span></div>
              <div><b>${last.stats && last.stats.score ? num(last.stats.score.km, 1) + ' km' : '–'}</b><span>${last.stats && last.stats.score ? last.stats.score.type : 'distanse'}</span></div>
              <div><b>${last.stats ? num(last.stats.maxAlt) + ' m' : '–'}</b><span>maks høyde</span></div></div>
            ${last.track ? '<div class="muted">Åpne for 3D, barogram og termikk →</div>' : ''}</a>` : '<p>Ingen turer ennå.</p>'}
        </section>
        <div class="folds">${foldCard('snitt', 'Snitt, ' + label, 'per tur og måned', averagesHtml(list, isAll))}
        ${isAll ? foldCard('sesong', 'Sesongene', 'år for år', `
          <table class="tbl small"><thead><tr><th>År</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th><th class="r" title="Summen av de 6 beste turene">XContest</th><th class="r" title="Summen av de 6 beste turene">Leonardo</th></tr></thead><tbody>
            ${years.map((y) => { const l = all.filter((f) => f.date.startsWith(y)), a = totals(l); return `<tr data-href="#/oversikt/${y}"><td><a class="rowlink" href="#/oversikt/${y}">${y}</a></td><td class="r">${a.n}</td><td class="r">${hours(a.sec)}</td><td class="r">${num(a.km, 1)}</td><td class="r"><b>${num(sum6(l, 'points'), 1)}</b></td><td class="r">${num(sum6(l, 'leonardo'), 1)}</td></tr>`; }).join('')}
          </tbody></table><p class="muted small">XContest og Leonardo: summen av de 6 beste turene i året. Poengene er omtrentlige.</p>`)
        : foldCard('sesong', 'Sesongen ' + period, 'de 6 beste turene', `
          <div class="season"><div><span class="kpi-l">XContest, 6 beste</span><b>${num(sum6(list, 'points'), 1)} p</b></div>
            <div><span class="kpi-l">Leonardo, 6 beste</span><b>${num(sum6(list, 'leonardo'), 1)} p</b></div></div>
          ${tracked.some((f) => f.stats.score) ? `<table class="tbl small"><thead><tr><th>#</th><th>Dato</th><th>Flysted</th><th class="r">km</th><th class="r">XContest</th></tr></thead><tbody>
            ${best6(list, 'points').map((f, i) => `<tr data-href="#/tur/${f.id}"><td>${i + 1}</td><td class="nowrap">${tripLink(f.id, fmtDate(f.date))}</td><td>${flightTitle(f)}</td><td class="r">${num(f.stats.score.km, 1)}</td><td class="r"><b>${num(f.stats.score.points, 1)}</b></td></tr>`).join('')}
          </tbody></table>` : '<p class="muted">Ingen turer med spor dette året.</p>'}
          <p class="muted small">XContest teller de 6 beste turene i året. Poengene er omtrentlige.</p>`)}
        </div>
      </div>`;
    bindFolds();
    $('#ovp').onchange = (e) => { location.hash = '#/oversikt/' + e.target.value; };
    if ($('#recall')) $('#recall').onclick = (e) => { const open = $('#recs').classList.toggle('one-row'); e.target.setAttribute('aria-expanded', String(!open)); e.target.textContent = open ? `Vis alle rekorder${isAll ? '' : ' i ' + period}` : 'Vis færre'; };
    bindDist(list, isAll ? years.slice().reverse() : null, isAll ? null : period);
  }
  // Milepæler (js/milestones.js): de tre siste som er nådd, og de tre nærmeste. Gjelder alle årene.
  function milestonesHtml(all) {
    const { done, next } = Milestones.milestones(all);
    if (!done.length) return '';
    const fmtHave = (x) => (x.kind === 'hours' ? num(x.have, 1) : num(x.have, x.kind === 'xc' ? 1 : 0));
    return `<section class="card miles" aria-labelledby="milesh"><h2 id="milesh">Milepæler</h2><div class="miles-grid">
      <ul class="miles-done">${done.slice(-3).reverse().map((d) => `<li><span class="miles-ico" aria-hidden="true">★</span><div><b>${esc(d.title)}</b>
        <span class="muted small">${d.flight ? `<a href="#/tur/${esc(d.flight)}">${fmtDate(d.date)}</a>` : fmtDate(d.date)}</span></div></li>`).join('')}</ul>
      <ul class="miles-next">${next.slice(0, 3).map((x) => `<li><div class="miles-row"><span>${esc(x.title)}</span><span class="muted small">${fmtHave(x)} av ${num(x.need)} ${x.unit}</span></div>
        <progress max="${x.need}" value="${Math.min(x.have, x.need)}" aria-label="${esc(x.title)}: ${fmtHave(x)} av ${num(x.need)} ${x.unit}"></progress></li>`).join('')}</ul>
    </div><p class="muted small">${nOf(done.length, 'milepæl', 'milepæler')} nådd i alt.</p></section>`;
  }
  function addMonths(d, m) { const x = new Date(d + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + (m || 24)); return x.toISOString().slice(0, 10); }

  // Hvem andre var i lufta samtidig med turene: delte turer og klubbpiloter fra kilden (bare synlige piloter).
  // Regnes ut fra starttid og flytid, uten å laste sporene. Bare piloter som startet innen 25 km teller (eller fra samme
  // startsted hos kilden når posisjonen er ukjent). Turer uten klokkeslett telles ikke.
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
    // Serveren får dagen og stedet for hver tur, og svarer bare med klubbturene i nærheten de dagene. Turer fra samme
    // sted samme dag sendes én gang.
    const ask = [...new Set(list.filter((f) => f.start).map((f) => { const m = f.siteId && siteMain(f.siteId), ok = m && m.lat != null;
      return JSON.stringify([f.date, ok ? +m.lat : null, ok ? +m.lon : null, f.extRef?.startId ? String(f.extRef.startId) : null]); }))].map((x) => JSON.parse(x));
    let times = [], sites = {};
    try { ({ times, sites } = await Store.ext.times(ask)); } catch { /* ingen klubbdata */ }
    const posOf = (f) => { const m = f.siteId && siteMain(f.siteId); if (m && m.lat != null) return { lat: m.lat, lon: m.lon }; const s = sites[String(f.extRef?.startId || '')]; return s ? { lat: s[0], lon: s[1] } : null; };
    const byDate = new Map();
    const add = (d, o) => { if (!byDate.has(d)) byDate.set(d, []); byDate.get(d).push(o); };
    const air = airWindows();
    times.forEach(([trip, date, time, sec, name, takeoff, startId, lat, lon]) => { if (!time) return; const w = air[trip]; if (w === 0) return;
      const t0 = w ? w[0] : new Date(`${date}T${time}:00`).getTime();
      add(date, { key: 'x-' + trip, t0, t1: w ? w[1] : t0 + Math.max(sec, 60) * 1000, name, where: takeoff, startId: startId ? String(startId) : null, pos: lat != null ? { lat, lon } : null }); });
    (await Store.allFlights()).filter((o) => !isMine(o) && o.start).forEach((o) => add(o.date, { key: o.id, t0: o.start, t1: o.start + (o.duration || 60) * 1000, name: o.pilot?.name || o.sharedBy || 'Ukjent pilot', where: flightTitle(o), startId: o.extRef?.startId ? String(o.extRef.startId) : null, pos: posOf(o) }));
    for (const f of list) {
      if (!f.start || !byDate.has(f.date)) continue;
      const a0 = f.start, a1 = f.start + (f.duration || 60) * 1000, own = String(f.extRef?.tripId || ''), p = posOf(f), sid = f.extRef?.startId ? String(f.extRef.startId) : null;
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

  // Tabeller med klassen «rows» blir rader på to linjer på smal skjerm (styles.css), uten egen HTML for mobil:
  // data-m="a" står først på første linje og data-m="b" til høyre på den, resten kommer på andre linje i samme rekkefølge.
  // data-l og data-u er tekst foran og bak verdien (overskriften over kolonnen vises ikke der). Lenken i data-go dekker
  // hele raden. m-hide skjules på smal skjerm; mHide lar kolonnen det sorteres på, være synlig.
  const mHide = (sorted) => (k) => (k === sorted ? '' : ' m-hide');
  // Kolonner som også skjules på nettbrett (601–1100 px), med mindre lista er sortert på dem
  const tHide = (sorted) => (k) => (k === sorted ? '' : ' t-hide');
  // sort: { key, dir } gjør overskriftene klikkbare (data-sk), pila viser gjeldende sortering
  const flightRow = (together, sort) => (f) => { const mh = mHide(sort?.key), th2 = tHide(sort?.key); return `<tr data-href="#/tur/${f.id}">
        <td data-go class="fdate">${tripLink(f.id, `<span class="nowrap">${fmtDate(f.date)}</span>${f.start ? ` <span class="muted nowrap">${fmtClock(f.start)}</span>` : ''}`)}</td>
        <td>${catBadge(f.category)}${hikeBadge(f)}</td>
        <td data-m="a">${f.siteId ? siteLink(f.siteId) : flightTitle(f)}</td>
        <td class="fwing${(wingById(f.wingId) || {}).name || f.gliderInFile ? '' : ' m-hide'}" title="${esc((wingById(f.wingId) || {}).name || f.gliderInFile || '')}">${esc((wingById(f.wingId) || {}).name || f.gliderInFile || '–')}</td>
        <td class="r" data-m="b">${fmtDur(f.duration)}</td><td class="r${mh('starts')}${th2('starts')}" data-l="Starter">${f.starts || 1}</td>
        ${f.stats && f.stats.score ? `<td class="r" data-l="XC">${num(f.stats.score.km, 1)} km</td>` : '<td class="r m-hide">–</td>'}
        <td class="r${mh('alt')}" data-l="Maks">${f.stats ? num(f.stats.maxAlt) + ' m' : '–'}</td>
        ${together ? `<td class="r" data-u="samtidig">${togetherCell(together.get(f.id))}</td>` : ''}
        <td class="${(mh('src') + th2('src')).trim()}">${f.track ? `<span class="badge src">${f.track.format}</span>` : '<span class="muted">manuell</span>'}</td><td class="${mh('vis').trim()}">${visBadge(f)}</td></tr>`; };
  function flightTable(list, together, sort) {
    if (!list.length) return '<p class="muted">Ingen turer.</p>';
    const th = (k, label, cls = '', title = '') => sort ? sortHead([[k, label || '<span class="sr">Gren</span>', cls, title]], { sort: sort.key, dir: sort.dir }, 'sk') : `<th class="${cls}"${title ? ` title="${title}"` : ''}>${label}</th>`;
    const mh = mHide(sort?.key), th2 = tHide(sort?.key);
    return `<table class="tbl rows"><thead><tr>${th('date', 'Dato')}${th('cat', '')}${th('site', 'Flysted')}${th('wing', 'Vinge')}${th('dur', 'Tid', 'r')}${th('starts', 'Starter', 'r' + mh('starts') + th2('starts'))}${th('km', 'XC', 'r')}${th('alt', 'Maks', 'r' + mh('alt'))}${together ? th('tg', 'Samtidig', 'r', 'Andre piloter i lufta samtidig') : ''}${th('src', 'Kilde', (mh('src') + th2('src')).trim())}${th('vis', 'Synlig', mh('vis').trim())}</tr></thead><tbody>
      ${list.map(flightRow(together, sort)).join('')}
      </tbody></table>`;
  }
  view.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a,button,input,select')) location.hash = tr.dataset.href;
  });

  // ---------- Turer ----------
  // Søk, utvalg og plassering i lista mens du er inne på en tur (og på dagen eller flystedet derfra), så lista er som
  // før når du kommer tilbake. Bare i minnet: borte når siden lastes på nytt og ved utlogging. route() tømmer den når
  // du går til en annen side.
  let flightsState = null;
  // Hundrevis av rader tar tid å tegne. De første vises straks, og resten fylles på i små porsjoner etterpå. En ny tegning
  // av lista (drawing++) stopper påfyllingen av den forrige.
  const LIST_FIRST = 60, LIST_MORE = 150;
  let drawing = 0;
  function drawRest(tbody, list, at, row, done) {
    const mark = ++drawing;
    const more = () => {
      if (mark !== drawing || !tbody.isConnected) return;
      const box = document.createElement('div');
      box.innerHTML = `<table><tbody>${list.slice(at, at + LIST_MORE).map(row).join('')}</tbody></table>`;
      tbody.append(...$$('tbody > tr', box)); at += LIST_MORE;
      if (done) done();
      if (at < list.length) setTimeout(more);
    };
    setTimeout(more);
  }
  // ---------- Hull i loggen (Turer › Hull i loggen, #/turer/hull/<år>, js/gaps.js) ----------
  // Bare egne turer, som i loggboka. Ingenting endres før piloten godtar et forslag, setter noe selv eller merker som greit.
  const gapOwn = (f) => !f.ext && isOwner(f) && isMine(f);
  const gapCtx = (others) => {
    const site = (s) => (s ? { id: s.site, name: s.siteName || s.name } : null);
    return {
      osloDate, today: osloDate(), others,
      knownSite: (id) => site(siteMain(id)),
      siteAt: (p) => (Number.isFinite(p.lat) && Number.isFinite(p.lon) ? site(nearest(LAUNCHES, p, 1000)) : null),
      siteByName: (n) => { const k = n.toLowerCase(); return site(LAUNCHES.find((x) => [x.siteName, x.name].some((v) => v && v.toLowerCase() === k))); },
      wingByText: (t) => { const w = matchWing(t); return w ? { id: w.id, name: w.name } : null; },
      wingName: (id) => (wingById(id) || {}).name || null,
    };
  };
  // Endringen på turen fra et forslag. Startstedet får navnet på hovedstarten, som når det velges i loggboka.
  const gapPatch = (f, patch) => {
    Object.assign(f, patch);
    if (patch.siteId) f.launchName = (siteMain(patch.siteId) || {}).name || patch.launchName || f.launchName;
    f.updatedAt = Date.now();
  };
  // Lagrer turene som edit(f) endret (edit gir true), seks om gangen. Gir antallet lagret og feilene.
  async function saveGapEdits(list, edit) {
    const todo = list.filter((f) => edit(f));
    let n = 0; const errs = [];
    await Promise.all(Array.from({ length: 6 }, async () => { while (todo.length) { const f = todo.pop(); try { await Store.putFlight(f); n++; } catch (e) { errs.push(e.message); } } }));
    if (errs.length) toast(`${nOf(errs.length, 'tur', 'turer')} ble ikke lagret: ${errs[0]}`);
    return n;
  }
  const GAP_PAGE = 200;
  // Tabellen med hullene. g: { kind, showOk, sel, limit, ctx }
  function gapTable(list, g) {
    const rows = list.slice(0, g.limit);
    const inGroup = (x) => g.kind === 'alle' || x.group === g.kind;
    const row = (f) => {
      const ok = new Set(f.gapsOk || []), all = Gaps.find(f, g.ctx).filter(inGroup);
      const items = all.filter((x) => !ok.has(x.key) || g.showOk).map((x) => {
        const done = ok.has(x.key), ref = `${f.id}:${x.key}`;
        let act = '';
        if (done) act = `<span class="muted small">Merket greit</span> <button class="link" data-gundo="${ref}">Angre</button>`;
        else {
          if (x.fix) act += `<button class="btn sm" data-gfix="${ref}" title="Godta forslaget">Bruk: ${esc(x.fix.label)}</button>`;
          if (x.key === 'spor') act += '<a class="btn sm" href="#/logg">Last opp spor</a>';
          if (x.key === 'klokkeslett' && !f.track) act += `<span class="gapin"><input type="time" data-gtime="${f.id}" aria-label="Starttid ${fmtDate(f.date)}"><button class="btn sm" data-gset="${f.id}:klokkeslett">Lagre</button></span>`;
          if (x.key === 'flytid' && !f.track) act += `<span class="gapin"><input inputmode="numeric" size="5" placeholder="t:mm" data-gdur="${f.id}" aria-label="Flytid ${fmtDate(f.date)}, t:mm"><button class="btn sm" data-gset="${f.id}:flytid">Lagre</button></span>`;
          if (x.key === 'grenser' || (x.key === 'flytid' && f.track)) act += `<a class="btn sm" href="#/tur/${f.id}">Åpne turen</a>`;
          act += `<button class="btn sm" data-gok="${ref}">Greit</button>`;
        }
        return `<li class="${done ? 'okd' : ''}"><span class="gaptext">${esc(x.text)}</span><span class="gapact">${act}</span></li>`;
      }).join('');
      const wing = (wingById(f.wingId) || {}).name || f.gliderInFile || '';
      return `<tr data-gid="${f.id}"><td class="cb">${cbx(`data-gsel="${f.id}" aria-label="Velg turen ${fmtDate(f.date)}" ${g.sel.has(f.id) ? 'checked' : ''}`)}</td>
        <td class="gaptrip">${tripLink(f.id, `<span class="nowrap">${fmtDate(f.date)}</span>${f.start ? ` <span class="muted nowrap">${fmtClock(f.start)}</span>` : ''}`)}
          <div class="muted small">${catBadge(f.category)} ${f.siteId ? esc(siteName(f.siteId)) : esc(f.launchName || 'Uten startsted')}${wing ? ' · ' + esc(wing) : ''} · ${fmtDur(f.duration)}${f.track ? '' : ' · manuell'}</div></td>
        <td><ul class="gaplist">${items}</ul></td></tr>`;
    };
    const opt = (l) => l.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
    const myW = wings().filter((w) => ownOf(w) === 'egen' && w.active), otherW = wings().filter((w) => !myW.includes(w));
    return `<div class="gaphead">
        <p class="muted small">Forslagene endrer ingenting før du godtar dem. Det som ikke er en feil, merker du som greit, så forsvinner det fra lista. Gamle turer uten spor er vanlig.</p>
        <div class="gaprow"><div class="seg" id="gk" role="group" aria-label="Hva som mangler">${[['alle', 'Alle', g.counts.total], ...Object.entries(Gaps.GROUPS).map(([k, l]) => [k, l, g.counts[k]])]
          .map(([k, l, n]) => `<button data-gk="${k}" aria-pressed="${k === g.kind}" class="${k === g.kind ? 'on' : ''}">${l}<span>${n}</span></button>`).join('')}</div>
        <label class="chk"><input type="checkbox" id="gshow" ${g.showOk ? 'checked' : ''}> Vis også det som er merket greit</label></div>
      </div>
      ${list.length ? `<div class="gapbulk" role="group" aria-label="De valgte turene"><b id="gseln">${nOf(g.sel.size, 'tur', 'turer')} valgt</b>
        <button class="btn sm" data-gb="fix">Godta forslagene</button>
        <select data-gb="wing" aria-label="Sett vinge på de valgte uten vinge"><option value="">Sett vinge …</option>${myW.length ? `<optgroup label="Mine vinger">${opt(myW.map((w) => [w.id, w.name]))}</optgroup>` : ''}${otherW.length ? `<optgroup label="Andre vinger">${opt(otherW.map((w) => [w.id, w.name]))}</optgroup>` : ''}</select>
        <select data-gb="site" aria-label="Sett startsted på de valgte uten startsted"><option value="">Sett startsted …</option>${opt(SITE_IDS.map((id) => [id, siteName(id)]).sort((a, b) => a[1].localeCompare(b[1], 'nb')))}</select>
        <button class="btn sm" data-gb="ok">Merk som greit</button></div>
      <div class="hscroll"><table class="tbl cards gaps"><thead><tr><th>${cbx(`id="gall" aria-label="Velg alle" ${rows.length && rows.every((f) => g.sel.has(f.id)) ? 'checked' : ''}`)}</th><th>Tur</th><th>Hull og forslag</th></tr></thead>
        <tbody>${rows.map(row).join('')}</tbody></table></div>
      ${list.length > rows.length ? `<div class="row-actions pad2"><button class="btn" data-gmore>Vis ${Math.min(GAP_PAGE, list.length - rows.length)} til</button> <span class="muted small">${rows.length} av ${list.length}</span></div>` : ''}`
      : `<div class="empty"><p>${g.counts.total ? 'Ingen hull av denne typen i utvalget.' : 'Ingen hull i loggen i utvalget. Bra ført!'}</p></div>`}`;
  }
  const FLIGHT_FIELDS = ['q', 'fc', 'fy', 'fw', 'fs', 'fv', 'fl'];
  async function pageFlights(arg, arg2) {
    const stale = pageToken(), kept = flightsState && flightsState.hash === location.hash ? flightsState : null;
    const all = sortFlights(await myFlights());
    if (stale()) return;
    const years = [...new Set(all.map((f) => f.date.slice(0, 4)))].sort().reverse();
    const usedSites = [...new Set(all.map((f) => f.siteId).filter(Boolean))];
    view.innerHTML = `
      <header class="page-head"><h1>Turer</h1><div class="actions">
        <button class="btn" id="csv">Eksporter CSV</button><a class="btn primary" href="#/logg">＋ Logg tur</a></div></header>
      <div class="filters">
        <input type="search" id="q" placeholder="Søk i flysted, vinge, notat …" aria-label="Søk i turene">
        <select id="fc" aria-label="Gren"><option value="">Alle grener</option>${Object.entries(CATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <select id="fy" aria-label="År"><option value="">Alle år</option>${years.map((y) => `<option>${y}</option>`).join('')}</select>
        <select id="fw" aria-label="Vinge"><option value="">Alle vinger</option>${wings().map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select>
        <select id="fs" aria-label="Flysted"><option value="">Alle flysteder</option>${usedSites.map((s) => `<option value="${esc(s)}">${esc(siteName(s))}</option>`).join('')}</select>
        <select id="fv" aria-label="Synlighet"><option value="">Uansett synlighet</option>${visOpts('')}</select>
        <select id="fl" aria-label="Loggbok"><option value="">Hele loggboka</option><option value="noe">Mangler noe i loggboka</option>${Object.keys(LOG_PARTS).map((k) => `<option value="${k}">Mangler ${k}</option>`).join('')}<option value="hull">Hull i loggen (spor, vinge, sted, tid, tall)</option></select>
        <label class="chk"><input type="checkbox" id="ftg"> Bare med andre i lufta</label>
      </div>
      <details class="hn-fold"><summary><b>Hvem ser turene?</b> <span class="muted small">Nye turer: <span id="vnow">${esc(VIS_TEXT[defaultVis()])}</span></span></summary>
        <div> <span class="muted small">Bare meg: ingen andre. Klubben: innloggede medlemmer av klubben din. Alle i Flylogg: alle innloggede. Notater, det du lærte, vurdering og hendelser vises aldri til andre. Vingenavnet vises, og sporet med tid, posisjon og høyde, også før avgang og etter landing. Resten av sporfilen får bare du.</span></div>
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
    // Hull i loggen (utvalget «hull»): gruppen som vises, om det som er merket greit vises, og de valgte turene
    const gap = { kind: 'alle', showOk: false, sel: new Set(), limit: GAP_PAGE, ctx: null, counts: null };
    let group = GROUPS[Store.LS.get('prefs', {}).flightGroup] ? Store.LS.get('prefs', {}).flightGroup : 'tur';
    const sort = { key: 'date', dir: -1, ...(Store.LS.get('prefs', {}).flightSort || {}) };
    const sortVal = {
      date: (f) => f.date + (f.start ? String(f.start).padStart(15, '0') : ''), cat: (f) => f.category || '', site: (f) => String(flightTitle(f)).toLowerCase(),
      wing: (f) => ((wingById(f.wingId) || {}).name || f.gliderInFile || '').toLowerCase(), dur: (f) => f.duration || 0, starts: (f) => f.starts || 1,
      km: (f) => flightKm(f), alt: (f) => (f.stats ? f.stats.maxAlt : -1), tg: (f) => (together && together.get(f.id) || []).length,
      src: (f) => (f.track ? f.track.format : ''), vis: (f) => f.visibility || '',
    };
    // Tom liste: enten er loggen tom, eller så treffer ikke utvalget
    const noFlights = (any) => (any ? '<div class="empty"><p>Ingen turer passer med utvalget.</p><button class="btn" type="button" data-clear>Nullstill utvalget</button></div>'
      : '<div class="empty"><p>Du har ingen turer i loggen ennå. Last opp sporfiler, eller skriv inn turer uten spor.</p><a class="btn primary" href="#/logg">Logg tur</a></div>');
    const apply = (whole) => {
      const q = $('#q').value.toLowerCase(), c = $('#fc').value, y = $('#fy').value, w = $('#fw').value, s = $('#fs').value, v = $('#fv').value, tgOnly = $('#ftg').checked, lg = $('#fl').value;
      const gctx = gap.ctx = lg === 'hull' ? gapCtx(all) : null;
      const gapIn = (x) => gap.kind === 'alle' || x.group === gap.kind;
      const gapHas = (f) => gapOwn(f) && (gap.showOk ? Gaps.find(f, gctx) : Gaps.open(f, gctx)).some(gapIn);
      const logOk = (f) => !lg || (lg === 'hull' ? gapHas(f) : lg === 'noe' ? missingLog(f).length > 0 : missingLog(f).includes(lg));
      const tgN = (f) => (together && together.get(f.id) || []).length;
      shown = all.filter((f) => (!c || f.category === c) && (!y || f.date.startsWith(y)) && (!w || f.wingId === w) && (!s || f.siteId === s) && (!v || f.visibility === v) && (!tgOnly || tgN(f) > 0) && logOk(f) &&
        (!q || [siteName(f.siteId), f.launchName, f.landingName, (wingById(f.wingId) || {}).name, f.notes, ...(together && together.get(f.id) || []).map((x) => x.name)].join(' ').toLowerCase().includes(q)));
      const sv = sortVal[sort.key] || sortVal.date;
      shown = [...shown].sort((a, b) => { const x = sv(a), y2 = sv(b); return (x < y2 ? -1 : x > y2 ? 1 : 0) * sort.dir || sortVal.date(b).localeCompare(sortVal.date(a)); });
      const t = totals(shown), focus = keepFocus($('#list'));
      $('#sum').innerHTML = `<b>${t.n}</b> ${t.n === 1 ? 'tur' : 'turer'} · <b>${t.starts}</b> ${t.starts === 1 ? 'start' : 'starter'} · <b>${hours(t.sec)}</b> timer · <b>${num(t.km, 1)}</b> km XC`;
      // Alt på én gang når plasseringen i lista skal beholdes: tilbake fra en tur, rullet ned, eller en rad har fokus
      const tg = together || new Map(), first = whole === true || window.scrollY > 200 || document.activeElement?.closest('#list td') ? shown.length : LIST_FIRST;
      drawing++;
      $('#grp').hidden = lg === 'hull';
      if (lg === 'hull') {
        // Tellingen per gruppe er for utvalget uten gruppevalget
        gap.counts = Gaps.count(all.filter((f) => gapOwn(f) && (!c || f.category === c) && (!y || f.date.startsWith(y)) && (!w || f.wingId === w) && (!s || f.siteId === s) && (!v || f.visibility === v)), gctx);
        const ids = new Set(shown.map((f) => f.id));
        [...gap.sel].forEach((id) => { if (!ids.has(id)) gap.sel.delete(id); });
        $('#list').innerHTML = gapTable(shown, gap);
      } else $('#list').innerHTML = !shown.length ? noFlights(all.length) : group === 'tur' ? flightTable(shown.slice(0, first), tg, sort) : groupTable(shown, group);
      if (lg !== 'hull' && group === 'tur' && shown.length > first) drawRest($('#list tbody'), shown, first, flightRow(tg, sort));
      press($$('#grp button'), (b) => b.dataset.v === group);
      $('#vn').textContent = shown.length;
      focus();
      Object.assign(state, { group, together, tg: tgOnly, ids: lg && lg !== 'hull' ? shown.map((f) => f.id) : null }); FLIGHT_FIELDS.forEach((id) => { state[id] = $('#' + id).value; });
      // Filtrene står i adressen (#/turer?fy=2026&fs=…), så de kan deles og bokmerkes. Etter # sendes de aldri til serveren.
      const sp = new URLSearchParams();
      FLIGHT_FIELDS.forEach((id) => { if ($('#' + id).value) sp.set(id, $('#' + id).value); });
      if (tgOnly) sp.set('ftg', '1');
      const next = location.hash.split('?')[0] + (sp.size ? '?' + sp : '');
      if (next !== location.hash) { history.replaceState(history.state, '', next); state.hash = location.hash; }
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
      if (e.target.closest('[data-clear]')) { FLIGHT_FIELDS.forEach((id) => { $('#' + id).value = ''; }); $('#ftg').checked = false; apply(); $('#q').focus(); return; }
      // En rad i sammendraget filtrerer lista på gruppen og viser turene
      const gr = e.target.closest('tr[data-grp]');
      if (gr) { const sel = $('#' + gr.dataset.grp); if (sel && [...sel.options].some((o) => o.value === gr.dataset.gv)) sel.value = gr.dataset.gv; group = 'tur'; apply(); return; }
      const h = e.target.closest('[data-sk]'); if (!h) return;
      const k = h.dataset.sk;
      if (sort.key === k) sort.dir = -sort.dir; else { sort.key = k; sort.dir = /^(site|wing|cat|src|vis)$/.test(k) ? 1 : -1; }
      Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flightSort: { key: sort.key, dir: sort.dir } });
      apply();
    });
    // Hull i loggen: forslag, egne verdier, greit, og det samme for flere valgte turer om gangen
    const gapFlight = (ref) => { const [id, key] = ref.split(':'); return [all.find((f) => f.id === id), key]; };
    const gapRun = async (el, list, edit, done) => {
      if (el) el.disabled = true;
      const n = await saveGapEdits(list, edit);
      if (n && done) toast(done(n));
      if (!stale()) apply(true); // siden kan være forlatt mens turene ble lagret
    };
    const gapSel = () => all.filter((f) => gap.sel.has(f.id));
    const gapKeys = (f) => Gaps.open(f, gap.ctx).filter((x) => gap.kind === 'alle' || x.group === gap.kind);
    $('#list').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-gk],[data-gfix],[data-gok],[data-gundo],[data-gset],[data-gmore],button[data-gb]');
      if (!b) return;
      if (b.dataset.gk) { gap.kind = b.dataset.gk; gap.limit = GAP_PAGE; apply(true); return; }
      if (b.hasAttribute('data-gmore')) { gap.limit += GAP_PAGE; apply(true); return; }
      if (b.dataset.gfix) {
        const [f, key] = gapFlight(b.dataset.gfix), x = f && Gaps.open(f, gap.ctx).find((g) => g.key === key && g.fix);
        if (x) await gapRun(b, [f], (t) => { gapPatch(t, x.fix.patch); return true; }, () => 'Lagret');
        return;
      }
      if (b.dataset.gok || b.dataset.gundo) {
        const [f, key] = gapFlight(b.dataset.gok || b.dataset.gundo);
        if (f) await gapRun(b, [f], (t) => { t.gapsOk = Gaps.markOk(t, [key], !!b.dataset.gundo); t.updatedAt = Date.now(); return true; });
        return;
      }
      if (b.dataset.gset) {
        const [f, key] = gapFlight(b.dataset.gset);
        if (!f) return;
        if (key === 'klokkeslett') {
          const v = $(`[data-gtime="${f.id}"]`).value;
          if (!/^\d{2}:\d{2}$/.test(v)) { toast('Skriv inn klokkeslettet'); return; }
          await gapRun(b, [f], (t) => { t.start = CsvLog.osloTime(t.date, v); t.updatedAt = Date.now(); return true; }, () => 'Lagret');
        } else {
          const sec = parseDur($(`[data-gdur="${f.id}"]`).value);
          if (!sec) { toast('Skriv flytida som t:mm, f.eks. 1:25'); return; }
          await gapRun(b, [f], (t) => { t.duration = sec; t.updatedAt = Date.now(); return true; }, () => 'Lagret');
        }
        return;
      }
      const sel = gapSel();
      if (!sel.length) { toast('Velg turene først'); return; }
      if (b.dataset.gb === 'fix') {
        const fixes = new Map(sel.map((f) => [f, gapKeys(f).filter((x) => x.fix)]).filter(([, l]) => l.length));
        if (!fixes.size) { toast('Ingen forslag for de valgte turene'); return; }
        if (!confirm(`Godta forslagene på ${nOf(fixes.size, 'tur', 'turer')}?`)) return;
        await gapRun(b, [...fixes.keys()], (t) => { fixes.get(t).forEach((x) => gapPatch(t, x.fix.patch)); return true; }, (n) => `${nOf(n, 'tur', 'turer')} rettet`);
      } else if (b.dataset.gb === 'ok') {
        const n = sel.filter((f) => gapKeys(f).length).length;
        if (!n) { toast('Ingenting å merke for de valgte turene'); return; }
        if (!confirm(`Merke ${gap.kind === 'alle' ? 'alle hullene' : '«' + Gaps.GROUPS[gap.kind].toLowerCase() + '»'} som greit på ${nOf(n, 'tur', 'turer')}?`)) return;
        await gapRun(b, sel, (t) => { const k = gapKeys(t).map((x) => x.key); if (!k.length) return false; t.gapsOk = Gaps.markOk(t, k); t.updatedAt = Date.now(); return true; }, (k) => `${nOf(k, 'tur', 'turer')} merket greit`);
      }
    });
    $('#list').addEventListener('change', async (e) => {
      const t = e.target;
      if (t.id === 'gshow') { gap.showOk = t.checked; apply(true); return; }
      if (t.id === 'gall') $$('[data-gsel]', $('#list')).forEach((x) => { x.checked = t.checked; if (t.checked) gap.sel.add(x.dataset.gsel); else gap.sel.delete(x.dataset.gsel); });
      else if (t.dataset.gsel) { if (t.checked) gap.sel.add(t.dataset.gsel); else gap.sel.delete(t.dataset.gsel); }
      else if (t.matches('select[data-gb]') && t.value) {
        const isWing = t.dataset.gb === 'wing', v = t.value, label = t.selectedOptions[0].textContent, what = isWing ? 'vinge' : 'startsted';
        t.value = '';
        const field = isWing ? 'wingId' : 'siteId', list = gapSel().filter((f) => !f[field]);
        if (!list.length) { toast(gap.sel.size ? `De valgte turene har alt ${what}` : 'Velg turene først'); return; }
        if (!confirm(`Sette ${isWing ? 'vingen' : 'startstedet'} «${label}» på ${nOf(list.length, 'tur', 'turer')} uten ${what}?`)) return;
        await gapRun(t, list, (f) => { gapPatch(f, { [field]: v }); return true; }, (n) => `${nOf(n, 'tur', 'turer')} lagret`);
        return;
      }
      const n = $('#gseln');
      if (n) n.textContent = nOf(gap.sel.size, 'tur', 'turer') + ' valgt';
    });
    // #/turer/vinge/<id>: turene med én vinge (lenken fra Utstyr)
    if (arg === 'vinge' && wingById(arg2)) $('#fw').value = arg2;
    // #/turer/aar/<år>: turene i ett år (lenken fra oversikten)
    if (arg === 'aar' && years.includes(arg2)) { $('#fy').value = arg2; group = 'tur'; }
    // #/turer/loggbok/<år>: turene som mangler noe i loggboka (lenken fra oversikten)
    if (arg === 'loggbok') { $('#fl').value = 'noe'; if (years.includes(arg2)) $('#fy').value = arg2; group = 'tur'; }
    // #/turer/hull/<år>: hull i loggen (lenken fra oversikten)
    if (arg === 'hull') { $('#fl').value = 'hull'; if (years.includes(arg2)) $('#fy').value = arg2; }
    // Filtrene fra adressen (se apply)
    const fromUrl = new URLSearchParams(location.hash.split('?')[1] || '');
    if (!kept && fromUrl.size) {
      FLIGHT_FIELDS.forEach((id) => { const v = fromUrl.get(id); if (v == null) return; const el = $('#' + id); el.value = v.slice(0, 80); if (el.selectedIndex === -1) el.value = ''; });
      $('#ftg').checked = fromUrl.get('ftg') === '1';
    }
    if (kept) {
      FLIGHT_FIELDS.forEach((id) => { const el = $('#' + id); el.value = kept[id] || ''; if (el.selectedIndex === -1) el.value = ''; });
      $('#ftg').checked = !!kept.tg; group = kept.group || group; together = kept.together || null;
    }
    const state = flightsState = { hash: location.hash };
    apply(!!kept);
    if (kept) window.scrollTo(0, kept.top || 0);
    cleanup.push(() => { state.top = window.scrollY; });
    airTogether(all).then((tg) => { if (stale()) return; together = tg; apply(); });
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Logg tur ----------
  async function pageLog(arg) {
    const siteOpts = (sel) => `<option value="">Annet / ukjent</option>` + SITE_IDS.map((id) => `<option value="${esc(id)}" ${id === sel ? 'selected' : ''}>${esc(siteName(id))}</option>`).join('');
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
      <div class="tabs"><button class="tab active" data-tab="up" aria-pressed="true">Last opp spor</button><button class="tab" data-tab="man" aria-pressed="false">Uten spor (manuell)</button></div>
      <section data-pane="up">
        <div id="upintro">
        <label class="drop" id="drop">
          <input type="file" id="files" multiple accept=".igc,.kml,.gpx,.zip" hidden>
          <input type="file" id="dirpick" webkitdirectory multiple hidden>
          <div class="drop-ico">⇪</div>
          <div><b>Slipp filer her</b> eller klikk for å velge</div>
          <div class="muted">.igc (anbefalt), .gpx fra klokke, .kml – eller en .zip eller en hel mappe. Hundrevis av filer går fint.</div>
          <div class="muted">Startsted, landing og vinge kobles automatisk. Samme tur i to formater (IGC + KML) blir én tur.</div>
        </label>
        <div class="row-actions"><button class="btn" id="pickdir">Velg mappe …</button></div>
        ${installHint()}
        ${whereFiles(false)}
        </div>
        <div id="review"></div>
      </section>
      <section data-pane="man" hidden>
        <form class="card form" id="manual">
          <p class="muted">For SPG og andre turer uten sporlogg. Én rad kan være en hel økt med flere starter.</p>
          <div class="fgrid">
            <label>Dato<input type="date" name="date" required value="${osloDate()}" max="${osloDate()}"></label>
            <label>Starttid <span class="muted">(valgfri)</span><input type="time" name="startTime"></label>
            <label>Gren<select name="category">${catOpts('PG')}</select></label>
            <label>Flysted<select name="siteId" id="msite">${siteOpts('')}<option value="__ny">＋ Nytt startsted …</option></select></label>
            <label class="wide" id="mnewsite" hidden>Navn på startstedet<input name="newSite" maxlength="80" placeholder="f.eks. Toppen i bakken"></label>
            <label>Vinge<select name="wingId" id="mwing">${wingOpts(myWing, null, true)}</select></label>
            <label class="wide" id="mnew" hidden>Annen vinge<input name="newWing" placeholder="Produsent og modell, f.eks. Ozone Rush 6 MS"></label>
            <label>Antall starter<input type="number" name="starts" min="1" value="1"></label>
            <label>Samlet flytid (min)<input type="number" name="minutes" min="0" value="10"></label>
            <label>Landing<input name="landingName" placeholder="Hovedlanding"></label>
            ${windFields({})}
            <label class="wide">Notat<textarea name="notes" rows="3" placeholder="Forhold, hendelser, læring …"></textarea></label>
            <label>Synlighet<select name="visibility">${visOpts(defaultVis())}</select></label>
          </div>
          <div class="row-actions"><button class="btn primary" value="ferdig">Lagre tur</button><button class="btn" value="igjen">Lagre og legg inn en til</button></div>
        </form>
        <section class="card csvcard" aria-labelledby="csvh"><h2 id="csvh">Gamle logger fra regneark</h2>
          <p>Har du loggen i et regneark, på papir eller i en annen flylogg uten spor? Lagre den som CSV (i Excel: Lagre som › CSV) og last den opp her. Hver rad blir en tur, eller en økt med flere starter.</p>
          <p class="muted small">Kolonnene kjennes igjen på overskriften: dato, starttid, startsted, gren, vinge, starter, flytid (minutter eller t:mm), landing, vind og notat. Bare dato må være med. Engelske overskrifter fra andre flylogger går også. Uten overskrift leses kolonnene i rekkefølgen i malen.</p>
          <input type="file" id="csvfile" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden>
          <div class="row-actions"><button class="btn primary" type="button" id="csvpick">Velg CSV-fil …</button><button class="btn" type="button" id="csvtpl">Last ned mal</button></div>
          <div id="csvreview"></div>
        </section>
      </section>`;
    $$('.tab').forEach((b) => b.onclick = () => {
      press($$('.tab'), (x) => x === b, 'active');
      $$('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== b.dataset.tab));
    });
    $('#mwing').onchange = (e) => { $('#mnew').hidden = e.target.value !== '__ny'; if (!$('#mnew').hidden) $('#mnew input').focus(); };
    $('#msite').onchange = (e) => { $('#mnewsite').hidden = e.target.value !== '__ny'; if (!$('#mnewsite').hidden) $('#mnewsite input').focus(); };
    // Spør før siden forlates med et utfylt skjema eller en import som ikke er lagret. Temaet kan byttes uten at noe
    // forsvinner (siden tegnes ikke på nytt, se start()).
    const formNow = () => JSON.stringify([...new FormData($('#manual'))]);
    let formEmpty = formNow();
    leaveGuard = () => (!$('#manual') ? '' : formNow() !== formEmpty ? 'Turen du fyller ut, er ikke lagret.'
      : cands.some((c) => c.sel) || csvRows.some((r) => r.sel) ? 'Importen er ikke lagret.' : '');
    $('#manual').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target)), again = e.submitter?.value === 'igjen';
      const newSite = d.siteId === '__ny' ? String(d.newSite || '').replace(/\s+/g, ' ').trim() : '';
      if (d.siteId === '__ny' && !newSite) { toast('Skriv navnet på startstedet'); return; }
      if (newSite) d.siteId = '';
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
        id: Store.uid(), date: d.date, start: d.startTime ? CsvLog.osloTime(d.date, d.startTime) : null, category: d.category, wingId: d.wingId, siteId: d.siteId,
        launchName: d.siteId ? siteMain(d.siteId)?.name || 'Annet' : newSite || 'Annet', landingName: d.landingName || 'Hovedlanding',
        duration: (+d.minutes || 0) * 60, starts: +d.starts || 1, track: null, stats: null, notes: d.notes, wind: d.wind, ...readWind(d),
        rating: 0, visibility: d.visibility, createdAt: Date.now(),
      });
      if (!again) { leaveGuard = null; toast('Turen er lagret'); location.hash = '#/turer'; return; }
      // Neste tur: dato, gren, sted, vinge og synlighet står, resten tømmes
      const form = e.target;
      ['startTime', 'notes', 'wind', 'windMs', 'landingName'].forEach((n) => { if (form.elements[n]) form.elements[n].value = ''; });
      form.elements.windFrom.value = ''; form.elements.starts.value = '1';
      if (newSite) { form.elements.newSite.value = newSite; }
      if (d.wingId && form.elements.wingId.value === '__ny') { $('#mwing').innerHTML = wingOpts(d.wingId, null, true); $('#mnew').hidden = true; }
      formEmpty = formNow();
      toast(`Turen ${fmtDate(d.date)} er lagret. Fyll inn den neste.`);
      form.elements.minutes.focus();
    };

    // ---- Gamle logger fra regneark (CSV, js/csvlog.js) ----
    // Radene blir turer uten spor. Startsteder og vinger kobles på navnet, og navn som ikke finnes, kan kobles for hånd.
    let csvDupe = () => false, csvRows = [], csvErrors = [], csvInfo = null, csvShown = 100, csvVis = defaultVis(), csvCat = 'PG';
    const csvSites = new Map(), csvWings = new Map(); // navn → valgt startsted-id / vinge-id, '__new' eller ''
    const nkey = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    $('#csvpick').onclick = () => $('#csvfile').click();
    $('#csvtpl').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([CsvLog.template()], { type: 'text/csv;charset=utf-8' }));
      a.download = 'flylogg-mal.csv'; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    $('#csvfile').onchange = async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) { $('#csvreview').innerHTML = '<div class="alert">Fila er større enn 5 MB. Del den i flere filer.</div>'; return; }
      const { text } = Parsers.decode(new Uint8Array(await file.arrayBuffer()));
      const r = CsvLog.read(text);
      csvErrors = r.rows.filter((x) => x.error);
      csvInfo = { name: file.name, unknown: r.unknown, cut: r.cut, header: r.header };
      const mine = (await Store.allFlights()).filter(isMine), existing = mine.filter((f) => !f.track);
      // Rader fra regnearket som senere har fått et spor (csvSite beholdes, se saveCandidate). Flytida er da sporets.
      const csvTracked = mine.filter((f) => f.track && f.csvSite);
      // Turer med spor har ofte en annen flytid enn den som er ført i regnearket: samme dag og start innen en halvtime holder
      const withTrack = mine.filter((f) => f.track && f.start);
      const siteOf = (name) => { const k = nkey(name); return k ? (LAUNCHES.find((x) => nkey(x.siteName) === k) || {}).site || '' : ''; };
      csvSites.clear(); csvWings.clear();
      const seen = new Set();
      // Samme dato, flytid og antall starter, og samme sted: navnet fra regnearket (csvSite, lagret på turen), navnet i
      // loggen, eller stedet raden er koblet til nå. Da gir en ny import av samme fil ingen doble turer, også når
      // stedsnavnet er koblet til et annet sted.
      csvDupe = (x) => {
        const k = nkey(x.site), to = csvSites.get(k) || '';
        return existing.some((f) => f.date === x.date && (f.duration || 0) === x.minutes * 60 && (f.starts || 1) === x.starts
          && ((to && f.siteId === to) || [f.csvSite, f.launchName, f.siteId ? siteName(f.siteId) : ''].some((n) => (n && nkey(n) === k) || (!x.site && /^(annet|ukjent)/i.test(n || '')))))
          || (!!k && csvTracked.some((f) => f.date === x.date && (f.starts || 1) === x.starts && nkey(f.csvSite) === k));
      };
      csvRows = r.rows.filter((x) => !x.error).map((x) => {
        if (x.site && !csvSites.has(nkey(x.site))) csvSites.set(nkey(x.site), siteOf(x.site));
        if (x.wing && !csvWings.has(nkey(x.wing))) csvWings.set(nkey(x.wing), (matchWing(x.wing) || {}).id || '__new');
        // Samme dato, startsted og flytid som en tur uten spor i loggen, eller som en rad over: finnes fra før
        const id = JSON.stringify([x.date, nkey(x.site), x.minutes, x.starts]);
        const dupe = csvDupe(x);
        const at = x.time ? CsvLog.osloTime(x.date, x.time) : null;
        const tracked = at && x.starts === 1 && withTrack.some((f) => f.date === x.date && Math.abs(f.start - at) <= 30 * 60000);
        const twin = seen.has(id); seen.add(id);
        return { ...x, sel: !dupe && !tracked && !twin, dupe: dupe ? 'Finnes fra før' : tracked ? 'Finnes fra før, med spor' : twin ? 'Samme som en rad over' : '' };
      });
      csvShown = 100; renderCsv();
    };
    const csvCatOf = (x) => x.category || csvCat;
    function renderCsv() {
      const box = $('#csvreview');
      if (!csvInfo) { box.innerHTML = ''; return; }
      const sel = csvRows.filter((x) => x.sel), sec = sel.reduce((t, x) => t + x.minutes * 60, 0), starts = sel.reduce((t, x) => t + x.starts, 0);
      const years = sel.map((x) => x.date.slice(0, 4)).sort();
      const siteNames = [...csvSites.keys()], wingNames = [...csvWings.keys()];
      const label = (field, k) => (csvRows.find((x) => nkey(x[field]) === k) || {})[field] || k;
      const count = (field, k) => csvRows.filter((x) => nkey(x[field]) === k).length;
      const noCat = csvRows.some((x) => !x.category);
      box.innerHTML = `
        <p class="muted small">${esc(csvInfo.name)}: ${nOf(csvRows.length + csvErrors.length, 'rad', 'rader')}${csvInfo.header ? '' : ', uten overskrift'}.${csvInfo.unknown.length ? ` Kolonner som ikke brukes: ${csvInfo.unknown.map(esc).join(', ')}.` : ''}</p>
        ${csvInfo.cut ? `<div class="alert">Fila har flere enn ${num(CsvLog.MAX_ROWS)} rader. De første er lest inn. Del fila for å få med resten.</div>` : ''}
        <section class="kpis">
          ${kpi('Turer til lagring', num(sel.length), !years.length ? '' : years[0] === years[years.length - 1] ? years[0] : `${years[0]}–${years[years.length - 1]}`)}
          ${kpi('Starter', num(starts), '')}
          ${kpi('Flytid', hours(sec) + ' t', '')}
          ${kpi('Hoppet over', num(csvRows.length - sel.length + csvErrors.length), `${csvErrors.length} med feil · ${csvRows.filter((x) => x.dupe).length} finnes fra før`)}
        </section>
        ${sel.length ? `<div class="fgrid csvopts"><label>Hvem skal se turene?<select id="csvvis">${visOpts(csvVis)}</select></label>
          ${noCat ? `<label>Gren for rader uten gren<select id="csvcat">${catOpts(csvCat)}</select></label>` : ''}</div>` : ''}
        ${siteNames.length ? `<div class="hscroll"><table class="tbl"><thead><tr><th>Startsted i fila</th><th class="r">Rader</th><th>Koble til</th></tr></thead><tbody>
          ${siteNames.map((k, i) => `<tr><td>${esc(label('site', k))}</td><td class="r">${count('site', k)}</td><td><select data-csvsite="${i}" aria-label="Startsted for ${esc(k)}"><option value="">Bare navnet (ingen posisjon)</option>${SITE_IDS.map((id) => `<option value="${esc(id)}" ${id === csvSites.get(k) ? 'selected' : ''}>${esc(siteName(id))}</option>`).join('')}</select></td></tr>`).join('')}
          </tbody></table></div>` : ''}
        ${wingNames.length ? `<div class="hscroll"><table class="tbl"><thead><tr><th>Vinge i fila</th><th class="r">Rader</th><th>Koble til</th></tr></thead><tbody>
          ${wingNames.map((k, i) => { const v = csvWings.get(k); return `<tr><td>${esc(label('wing', k))}</td><td class="r">${count('wing', k)}</td><td><select data-csvwing="${i}" aria-label="Vinge for ${esc(k)}"><option value="__new" ${v === '__new' ? 'selected' : ''}>＋ Opprett som ny vinge</option><option value="" ${v === '' ? 'selected' : ''}>Ikke koble</option>${wings().map((w) => `<option value="${w.id}" ${w.id === v ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></td></tr>`; }).join('')}
          </tbody></table></div>` : ''}
        ${csvRows.length ? `<div class="hscroll"><table class="tbl csvrows cards"><thead><tr><th>${cbx(`id="csvall" aria-label="Velg alle" ${csvRows.every((x) => x.sel || x.dupe) && sel.length ? 'checked' : ''}`)}</th><th class="r">Linje</th><th>Dato</th><th>Startsted</th><th>Gren</th><th>Vinge</th><th class="r">Starter</th><th class="r">Flytid</th><th>Notat</th></tr></thead><tbody>
          ${csvRows.slice(0, csvShown).map((x, i) => `<tr class="${x.sel ? '' : 'off'}"><td class="cb">${cbx(`data-csvrow="${i}" aria-label="Ta med linje ${x.line}" ${x.sel ? 'checked' : ''}`)}</td><td class="r" data-l="Linje">${x.line}</td>
            <td class="nowrap" data-l="Dato">${fmtDate(x.date)}${x.time ? `<div class="muted small">${x.time}</div>` : ''}</td><td data-l="Startsted">${esc(x.site || '–')}${x.dupe ? `<div class="note">${esc(x.dupe)}</div>` : ''}</td>
            <td data-l="Gren">${esc(CATS[csvCatOf(x)] || csvCatOf(x))}${x.categoryText ? `<div class="muted small">i fila: ${esc(x.categoryText)}</div>` : ''}</td><td data-l="Vinge">${esc(x.wing || '–')}</td><td class="r" data-l="Starter">${x.starts}</td><td class="r" data-l="Flytid">${fmtDur(x.minutes * 60)}</td>
            <td class="muted small" data-l="Notat">${esc(x.notes.length > 80 ? x.notes.slice(0, 80) + '…' : x.notes)}</td></tr>`).join('')}
          </tbody></table></div>
          ${csvRows.length > csvShown ? `<p class="pad2"><button class="btn sm" type="button" id="csvmore">Vis ${Math.min(200, csvRows.length - csvShown)} til av ${csvRows.length - csvShown}</button></p>` : ''}` : ''}
        ${csvErrors.length ? `<details class="pad2"${csvRows.length ? '' : ' open'}><summary class="muted">${nOf(csvErrors.length, 'rad kunne', 'rader kunne')} ikke leses</summary><div class="muted small">${csvErrors.slice(0, 300).map((x) => `Linje ${x.line}: ${esc(x.error)}`).join('<br>')}</div></details>` : ''}
        ${!csvRows.length && !csvErrors.length ? '<div class="alert">Fant ingen rader i fila.</div>' : ''}
        <div class="row-actions"><button class="btn primary" type="button" id="csvsave" ${sel.length ? '' : 'disabled'}>Lagre ${sel.length} turer</button><button class="btn" type="button" id="csvclear">Tøm</button></div>`;
      const on = (sel2, fn) => { const el = $(sel2, box); if (el) el.onchange = fn; };
      on('#csvvis', (e) => { csvVis = e.target.value; });
      on('#csvcat', (e) => { csvCat = e.target.value; renderCsv(); });
      // Ny kobling av et stedsnavn: radene med navnet vurderes på nytt mot loggen
      $$('[data-csvsite]', box).forEach((el) => el.onchange = () => {
        const k = siteNames[+el.dataset.csvsite]; csvSites.set(k, el.value);
        let changed = false;
        csvRows.filter((x) => nkey(x.site) === k && (!x.dupe || x.dupe === 'Finnes fra før')).forEach((x) => {
          const d = csvDupe(x) ? 'Finnes fra før' : '';
          if (d !== x.dupe) { x.dupe = d; x.sel = !d; changed = true; }
        });
        if (changed) renderCsv();
      });
      $$('[data-csvwing]', box).forEach((el) => el.onchange = () => { csvWings.set(wingNames[+el.dataset.csvwing], el.value); });
      $$('[data-csvrow]', box).forEach((el) => el.onchange = () => { csvRows[+el.dataset.csvrow].sel = el.checked; renderCsv(); });
      on('#csvall', (e) => { csvRows.forEach((x) => { if (!x.dupe || !e.target.checked) x.sel = e.target.checked; }); renderCsv(); });
      const more = $('#csvmore', box); if (more) more.onclick = () => { csvShown += 200; renderCsv(); };
      $('#csvclear', box).onclick = () => { csvRows = []; csvErrors = []; csvInfo = null; renderCsv(); };
      $('#csvsave', box).onclick = saveCsv;
    }
    async function saveCsv() {
      const toSave = csvRows.filter((x) => x.sel);
      if (!toSave.length) return;
      $('#csvsave').disabled = true;
      // Nye vinger først, én per navn, i bruk fra første rad med vingen
      const wingIds = new Map();
      for (const [k, v] of csvWings) {
        const rows = toSave.filter((x) => nkey(x.wing) === k);
        if (!rows.length || !v) continue;
        if (v !== '__new') { wingIds.set(k, v); continue; }
        const names = new Set(rows.map((x) => x.wing));
        wingIds.set(k, wingFromFiles({ name: rows[0].wing, names, list: rows.map((x) => ({ date: x.date, category: csvCatOf(x) })) }).id);
      }
      let next = 0, done = 0; const failed = [];
      const status = (n) => { $('#csvsave').textContent = `Lagrer ${n} av ${toSave.length} …`; };
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (next < toSave.length) {
          const x = toSave[next++], siteId = csvSites.get(nkey(x.site)) || '';
          try {
            await Store.putFlight({
              id: Store.uid(), date: x.date, start: x.time ? CsvLog.osloTime(x.date, x.time) : null, category: csvCatOf(x), wingId: wingIds.get(nkey(x.wing)) || '',
              siteId, launchName: siteId ? siteMain(siteId).name : (x.site || 'Annet'), csvSite: x.site || null, landingName: x.landing || 'Hovedlanding',
              duration: x.minutes * 60, starts: x.starts, track: null, stats: null, notes: x.notes, wind: x.wind, rating: 0,
              visibility: csvVis, createdAt: Date.now(),
            });
          } catch (e) { failed.push(`Linje ${x.line}: ${e.message}`); }
          done++; if (await breathe()) status(done);
        }
      }));
      await Store.flush();
      if (failed.length) alert(`${failed.length} turer ble ikke lagret:\n` + failed.slice(0, 10).join('\n'));
      const ok = toSave.length - failed.length;
      toast(`${nOf(ok, 'tur', 'turer')} fra regnearket er lagret`);
      csvRows = []; csvInfo = null; leaveGuard = null;
      location.hash = '#/turer';
    }

    let savingAll = false, cands = [], skipped = [], errors = [], warnings = [], newSites = [], shown = 60, filter = 'alle', detail = false;
    // Slippsonen og hjelpen skjules mens en import gjennomgås, og «Velg andre filer» tar fram filvelgeren igjen
    const intro = (on) => { $('#upintro').hidden = !on; };
    const toReview = () => { const t = $('#review')?.getBoundingClientRect().top; if (t != null && (t < 0 || t > innerHeight * 0.4)) $('#review').scrollIntoView({ block: 'start' }); };
    // Synligheten for hele importen. Første import (ingen egne turer fra før) lagrer valget som standard for nye turer.
    let visAll = null, firstImport = false;
    const drop = $('#drop');
    ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
    drop.addEventListener('drop', async (e) => { e.preventDefault(); handle(await droppedFiles(e.dataTransfer)); });
    $('#files').onchange = (e) => handle([...e.target.files]);
    $('#dirpick').onchange = (e) => handle([...e.target.files].map((f) => withPath(f, f.webkitRelativePath.split('/').slice(1).join('/'))));
    $('#pickdir').onclick = () => $('#dirpick').click();
    if (pendingImport) { const fs = pendingImport; pendingImport = null; setTimeout(() => handle(fs)); }
    else if (/^delt/.test(arg || '')) {
      // Filer delt fra en annen app (sw.js). Adressen byttes til Logg tur, så en ny innlasting ikke leter etter dem igjen.
      history.replaceState(null, '', '#/logg'); hashNow = location.hash;
      const fs = arg === 'delt-avvist' ? [] : await takeShared().catch(() => []);
      const why = arg === 'delt-avvist' ? 'En annen nettside prøvde å sende filer til Flylogg. De er ikke tatt imot.' : arg === 'delt-feil' ? 'Filene som ble delt, kunne ikke leses. Prøv å dele dem på nytt, eller last dem opp her.'
        : arg === 'delt-mange' ? `Det ble delt flere filer enn Flylogg tar imot på én gang. De første ${fs.length} er lest inn. Last opp resten her, gjerne som en .zip.` : '';
      const from = `${nOf(fs.length, 'fil', 'filer')} er delt til Flylogg fra en annen app. Se over at det er dine turer før du lagrer.`;
      if (fs.length) setTimeout(() => handle(fs).then(() => { $('#review').insertAdjacentHTML('afterbegin', `<div class="alert shared">${esc(why || from)}</div>`); }));
      else $('#review').innerHTML = `<div class="alert">${esc(why || 'Fant ingen filer fra delingen. Åpne Flylogg én gang på telefonen og del fila på nytt, eller last den opp her.')}</div>`;
    }
    bindInstall();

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
      cands = []; skipped = []; errors = []; warnings = []; newSites = []; shown = 60; filter = 'alle'; detail = false; loadSites();
      files = files.filter((f) => /\.(igc|kml|gpx|zip)$/i.test(f.name));
      if (!files.length) { intro(true); $('#review').innerHTML = '<div class="alert">Fant ingen .igc-, .kml-, .gpx- eller .zip-filer.</div>'; return; }
      // På mobil står gjennomgangen ellers under skjermkanten, og det ser ut som om ingenting skjer
      intro(false); progress('Leser filer', 0, files.length, ''); toReview();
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
      // Første import, eller ingen bekreftet standard for deling ennå (for eksempel fordi lagringen av valget feilet sist):
      // gjennomgangen stopper ved valget, og valget blir standarden
      firstImport = !existing.some(isMine) || !visChosen(); visAll = defaultVis();
      const attached = new Set();
      for (const [i, { en, tr, hints }] of best.entries()) {
        if (await breathe()) progress('Analyserer turer', i, best.length, en.relPath);
        try {
          const c = await buildCandidate(en.name, en.text, en.fromZip, hints, tr);
          c.enc = en.enc;
          const samePilot = (f) => (f.pilot?.name || null) === (c.f.pilot.name || null) || (isMine(f) && c.f.pilot.me);
          const dupe = existing.find((f) => f.track && (f.track.hash === c.f.track.hash || (samePilot(f) && f.start && c.f.start && Math.abs(f.start - c.f.start) < 120000)));
          const twin = cands.find((o) => o.sel && (o.f.pilot.me === c.f.pilot.me && (o.f.pilot.me || o.f.pilot.name === c.f.pilot.name)) && o.f.start && c.f.start && Math.abs(o.f.start - c.f.start) < 120000);
          // Sporet fra appen (ofte appens egen sporing uten vario) viker for en vario-fil av samme tur
          if (dupe && fromWeb(dupe.track?.path) && !fromWeb(c.f.track.path)) { c.replaces = dupe; c.note = `Erstatter sporet fra ${dupe.track.path.split('/')[0]}. Fila fra varioen er mer nøyaktig.`; }
          else if (dupe) { c.sel = false; c.dupe = true; c.note = 'Finnes allerede i loggen'; }
          // Turen finnes her uten spor: legg sporet fra kilden til den
          const fill = EXT.get(c.relPath)?.fill;
          const fillTo = fill && !dupe ? existing.find((f) => f.id === fill && !f.track) : null;
          // Turen er ført for hånd eller fra regneark samme dag og tid: sporet legges til den i stedet for å bli en ny tur
          const manual = !dupe && !fillTo && !twin && c.f.pilot.me ? manualMatch(existing, c.f, attached) : null;
          if (fillTo) { c.replaces = fillTo; c.sel = true; c.dupe = false; c.note = `Legger sporet fra ${EXT_NAME} til turen som manglet spor`; }
          else if (manual) { attached.add(manual.id); c.replaces = manual; c.attach = manual; c.note = attachNote(manual); }
          else if (twin) {
            if ((RANK[c.format] || 0) > (RANK[twin.format] || 0)) { twin.sel = false; twin.dupe = true; twin.note = `Samme tur som ${c.relPath}`; }
            else { c.sel = false; c.dupe = true; c.note = `Samme tur som ${twin.relPath}`; }
          }
          // Sporet legges til en tur som finnes: raden viser turens synlighet, og det som står der, lagres (saveCandidate)
          if (c.replaces) c.f.visibility = c.replaces.visibility || c.f.visibility;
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
      // 4. Startsteder som ikke finnes i registeret
      await resolveSites();
      renderReview(); toReview();
      // Første import stopper ved valget av hvem som skal se turene, også for turer som er gitt til brukeren
      if (autoSave) { autoSave = false; if (!firstImport || visChosen()) $('#saveAll')?.click(); }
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
      // Flystedsdatabasen fra kilden (felles for alle brukere) først, så appen og kartdataene
      progress('Slår opp startsteder i flystedsdatabasen', 0, clusters.length, `${clusters.length} startsteder er ikke på ${REG_NAME}`);
      const fls = await Promise.all(clusters.map((k) => Store.flSites.near(k.lat, k.lon, 0.6)
        .then((r) => r.sites.map((x) => ({ ...x, d: Analysis.dist(k, x) })).filter((x) => x.d <= 500).sort((a, b) => a.d - b.d)[0] || null).catch(() => null)));
      progress(`Slår opp startsteder hos ${APP_NAME}`, 0, clusters.length, `${fls.filter(Boolean).length} funnet i flystedsdatabasen`);
      const pgp = await SiteLookup.appSites(clusters);
      progress('Slår opp startsteder i ' + window.Src.label('geo.pois', 'kartdataene'), 0, clusters.length, `${pgp.filter(Boolean).length} funnet hos ${APP_NAME}`);
      let near = [];
      const rest = clusters.filter((_, i) => !pgp[i] && !fls[i]);
      try { const o = rest.length ? await SiteLookup.pois(rest) : []; near = clusters.map((k, i) => pgp[i] || o[rest.indexOf(k)] || null); } catch (e) { near = pgp; warnings.push(e.message + '. Navnene på startstedene er tatt fra filnavn og stedsnavn i stedet. Prøv igjen senere, eller rett navnene under.'); }
      for (const [i, k] of clusters.entries()) {
        const o = near[i], fl = fls[i];
        const hint = Object.entries(k.hints).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
        let name = fl?.name || o?.name, source = fl ? EXT_NAME : o ? o.source : null, sourceType = fl ? 'ext' : o?.kind || null, url = fl?.url || o?.url || null, extra = null;
        if (!name && placeHint(hint)) { name = placeHint(hint); source = 'filnavn'; }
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
          cat: [...new Set(k.members.map((m) => m.f.category))], url: url || mapLink(k.lat, k.lon, 14),
          custom: true, source, sourceType, sourceKind: extra, hint, mapName: o?.kind === 'map' ? o.name || null : null, wind: o?.wind || null, appId: o?.appId || null,
          extStartId: fl?.startId || null, description: fl?.descr || '', createdAt: Date.now(),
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
        if (!m.has(key)) m.set(key, { key, name: c.glider, names: new Set(), list: [], inFile: false });
        const g = m.get(key); g.names.add(c.glider); g.list.push(c); if (c.gliderFrom !== 'filnavn') g.inFile = true;
      });
      return [...m.values()].sort((a, b) => b.list.length - a.list.length);
    };
    // Valget per vingenavn i «Vinger i filene». Navn fra selve fila eller mappa blir ny vinge, navn i parentes i filnavnet
    // ikke (det er ofte en sele eller et instrument).
    const uwChoice = new Map();
    const uwPick = (w) => uwChoice.get(w.key) || (w.inFile ? '__new' : '__skip');
    const FILTERS = {
      alle: ['Alle', () => true], nye: ['Til lagring', (c) => c.sel], steder: ['Nye startsteder', (c) => isCustomSite(c.f.siteId) && newSites.some((x) => x.site === c.f.siteId)],
      vinge: ['Uten vinge', (c) => c.sel && !c.f.wingId], andre: ['Andre piloter', (c) => !c.f.pilot.me], dup: ['Finnes fra før / dobbel', (c) => c.dupe],
    };

    function renderReview() {
      if (!cands.length && !errors.length) { $('#review').innerHTML = ''; intro(true); return; }
      intro(false);
      const sel = cands.filter((c) => c.sel);
      const T = { n: sel.length, sec: sel.reduce((x, c) => x + (c.f.duration || 0), 0), others: sel.filter((c) => !c.f.pilot.me).length };
      const years = sel.map((c) => c.f.date.slice(0, 4)).sort();
      const uw = unmatchedWings();
      const usedNew = newSites.filter((x) => cands.some((c) => c.f.siteId === x.site));
      const list = cands.filter(FILTERS[filter][1]);
      const wingSel = (i) => { const v = uwPick(uw[i]); return `<select data-uw="${i}" aria-label="Koble ${esc(uw[i].name)} til vinge"><option value="__new" ${v === '__new' ? 'selected' : ''}>＋ Opprett som ny vinge</option><option value="__skip" ${v === '__skip' ? 'selected' : ''}>Ikke en vinge (sele, instrument …)</option>${wings().map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select>`; };
      const attachSel = (c, i) => (c.attach ? `<select class="attachsel" data-i="${i}" data-k="attach" aria-label="Sporet og turen uten spor"><option value="1" ${c.replaces === c.attach ? 'selected' : ''}>Legg sporet til turen</option><option value="0" ${c.replaces === c.attach ? '' : 'selected'}>Lagre som en ny tur</option></select>` : '');
      const newSiteOf = (c) => newSites.find((x) => x.site === c.f.siteId);
      const head = `<div class="row-actions revtop"><button class="btn sm" type="button" id="otherfiles">Velg andre filer</button></div>`;
      // Én til tre egne turer uten noe som må avklares (vingenavn, første import, filer som ikke kunne leses): et kort kort med det viktigste.
      // «Se alle detaljer» gir hele gjennomgangen.
      const quick = !detail && cands.length <= 3 && sel.length === cands.length && sel.length && !firstImport && !uw.length && !errors.length && sel.every((c) => c.f.pilot.me);
      if (quick) {
        $('#review').innerHTML = `${head}${warnings.map((w) => `<div class="alert">${esc(w)}</div>`).join('')}<section class="card quick" aria-labelledby="qh"><h2 id="qh">${sel.length === 1 ? 'Turen er klar til lagring' : `${sel.length} turer er klare til lagring`}</h2>
          ${sel.map((c) => { const i = cands.indexOf(c), ns = newSiteOf(c); return `<div class="qf">
            <div class="qf-head"><b>${fmtDate(c.f.date)}${c.f.start ? ' kl. ' + fmtClock(c.f.start) : ''}</b><span class="muted">${fmtDur(c.f.duration)}${c.f.stats.score ? ' · ' + num(c.f.stats.score.km, 1) + ' km' : ''}</span></div>
            ${c.note ? `<div class="note">${esc(c.note)}</div>` : ''}${attachSel(c, i)}
            <div class="fgrid qf-grid">
              ${ns ? `<label>Nytt startsted<input class="sname" data-site="${esc(ns.site)}" value="${esc(ns.siteName)}"></label>` : ''}
              <label>${ns ? 'Eller velg et du har' : 'Startsted'}<select data-i="${i}" data-k="siteId">${siteOpts(c.f.siteId)}</select></label>
              <label>Vinge<select data-i="${i}" data-k="wingId">${wingOpts(c.f.wingId)}</select></label>
              <label>Synlighet<select data-i="${i}" data-k="visibility">${visOpts(c.f.visibility)}</select></label>
            </div></div>`; }).join('')}
          <div class="row-actions savebar"><button class="btn primary" id="saveAll">${sel.length === 1 ? 'Lagre turen' : `Lagre ${sel.length} turer`}</button>
            <button class="btn" type="button" id="detail">Se alle detaljer</button><button class="btn" id="clearrev">Avbryt</button></div></section>`;
      } else {
      $('#review').innerHTML = `${head}
        <section class="kpis">
          ${kpi('Turer til lagring', num(T.n), years.length ? `${years[0]}–${years[years.length - 1]}` : '')}
          ${kpi('Flytid', hours(T.sec) + ' t', T.others ? `${nOf(T.others, 'tur', 'turer')} fra andre piloter` : 'bare dine egne turer')}
          ${kpi('Nye startsteder', num(usedNew.length), `ikke på ${REG_NAME}`)}
          ${kpi('Hoppet over', num(skipped.length + cands.filter((c) => c.dupe).length), `${skipped.length} kopier · ${cands.filter((c) => c.dupe).length} finnes fra før`)}
        </section>
        ${warnings.map((w) => `<div class="alert">${esc(w)}</div>`).join('')}
        ${sel.length ? `<section class="card visask${firstImport ? ' first' : ''}"><h2>Hvem skal se turene?</h2>
          <div class="seg" role="group" aria-label="Synlighet for turene som lagres">${visEntries().map(([v, t]) => { const own = sel.filter((c) => c.f.pilot.me), on = (own.length ? own : sel).every((c) => c.f.visibility === v); return `<button data-vis="${v}" class="${on ? 'on' : ''}" aria-pressed="${on}">${VIS_ICON[v]} ${t}</button>`; }).join('')}</div>
          <p class="muted small">Bare meg: ingen andre. Klubben: innloggede medlemmer av klubben din. Alle i Flylogg: alle som kan logge inn i Flylogg, ikke åpent på nettet. Notater og vurderinger vises aldri til andre. ${firstImport ? `Andre ser vingen og sporet med tid og posisjon, også før avgang og etter landing. Valget blir også standarden for nye turer, og kan endres under Turer og Innstillinger.` : `Gjelder turene i denne importen. Hver tur kan også endres i lista under.`}${sel.some((c) => !c.f.pilot.me) ? ' Turer for andre piloter står som Bare meg til du endrer dem på raden, fordi de ikke har sagt ja til å dele sporet.' : ''}</p></section>` : ''}
        ${usedNew.length ? `<section class="card flush"><div class="card-head"><h2>Nye startsteder <span class="muted">${nOf(usedNew.length, 'sted', 'steder')} som ikke finnes på ${REG_NAME}</span></h2></div>
          <div class="hscroll"><table class="tbl sitetbl cards"><thead><tr><th>Navn</th><th>Kilde</th><th class="r">Høyde</th><th class="r">Turer</th><th>Posisjon</th><th>Slå sammen med</th></tr></thead><tbody>
          ${usedNew.map((x) => { const n = cands.filter((c) => c.f.siteId === x.site).length; return `<tr>
            <td><input class="sname" aria-label="Navn på startstedet" data-site="${esc(x.site)}" value="${esc(x.siteName)}">${x.hint && x.hint !== x.siteName ? `<div class="muted small">filnavn: ${esc(x.hint)}</div>` : ''}</td>
            <td data-l="Kilde"><span class="badge src-${srcClass(x)}">${esc(x.source)}</span>${x.sourceKind ? `<div class="muted small">${esc(x.sourceKind)}</div>` : ''}</td>
            <td class="r" data-l="Høyde">${x.ele != null ? num(x.ele) + ' m' : '–'}</td><td class="r" data-l="Turer">${n}</td>
            <td data-l="Posisjon"><a href="${esc(x.url)}" target="_blank" rel="noopener">${num(x.lat, 4)}, ${num(x.lon, 4)}</a></td>
            <td data-l="Slå sammen med"><select data-merge="${esc(x.site)}" aria-label="Slå sammen ${esc(x.siteName)} med"><option value="">– behold som eget –</option>${SITE_IDS.filter((id) => id !== x.site).map((id) => `<option value="${esc(id)}">${esc(siteName(id))}</option>`).join('')}</select></td></tr>`; }).join('')}
          </tbody></table></div>
          <p class="muted small pad2">Navnene er hentet fra kartdataene der stedet er registrert, ellers fra filnavnet eller nærmeste stedsnavn. Rett navnet her. Stedene lagres som dine egne flysteder og kan foreslås for ${REG_NAME} senere.</p></section>` : ''}
        ${uw.length ? `<section class="card flush"><div class="card-head"><h2>Vinger i filene <span class="muted">ikke koblet til utstyret ditt</span></h2></div>
          <table class="tbl"><thead><tr><th>Navn i fila</th><th class="r">Turer</th><th>Koble til</th></tr></thead><tbody>
          ${uw.map((w, i) => `<tr><td><b>${esc(w.name)}</b>${w.names.size > 1 ? `<div class="muted small">også ${[...w.names].filter((x) => x !== w.name).map(esc).join(', ')}</div>` : ''}</td><td class="r">${w.list.length}</td><td>${wingSel(i)}</td></tr>`).join('')}
          </tbody></table><p class="muted small pad2">Vingene med «Opprett som ny vinge» legges under Utstyr når du lagrer, så statistikk per vinge og sjekkvarsel virker. Velg en vinge du har fra før hvis det er samme vinge med et annet navn. Navnet huskes, så neste import kobles av seg selv. Navn i parentes i filnavnet kan være en sele eller et instrument, og står som «Ikke en vinge» til du velger noe annet.</p></section>` : ''}
        <section class="card flush">
          <div class="card-head"><h2>Turer</h2><span class="sp"></span>
            <div class="seg" role="group" aria-label="Vis">${Object.entries(FILTERS).map(([k, [t, fn]]) => `<button class="${k === filter ? 'on' : ''}" aria-pressed="${k === filter}" data-f="${k}">${t} <span>${cands.filter(fn).length}</span></button>`).join('')}</div></div>
          <div class="hscroll"><table class="tbl review cards"><thead><tr><th>${cbx(`id="selall" aria-label="Velg alle" ${list.length && list.every((c) => c.sel) ? 'checked' : ''}`)}</th><th>Tur</th><th>Gren og pilot</th><th>Flysted</th><th>Vinge</th><th class="r">Tid</th><th>Synlighet</th></tr></thead><tbody>
          ${list.slice(0, shown).map((c) => { const i = cands.indexOf(c); return `<tr class="${c.sel ? '' : 'off'}">
            <td class="cb">${cbx(`data-i="${i}" data-k="sel" aria-label="Ta med ${esc(c.relPath)}" ${c.sel ? 'checked' : ''}`)}</td>
            <td class="fcell"><b class="nowrap">${fmtDate(c.f.date)}${c.f.start ? ' ' + fmtClock(c.f.start) : ''}</b>
              <div class="muted small"><span class="badge src">${c.format}</span> <span title="${esc(c.relPath)}">${esc(c.relPath)}</span></div>${c.fromZip ? `<div class="muted small">fra ${esc(c.fromZip)}</div>` : ''}${c.note ? `<div class="note">${esc(c.note)}</div>` : ''}${attachSel(c, i)}</td>
            <td data-l="Gren og pilot"><select data-i="${i}" data-k="category" aria-label="Gren">${catOpts(c.f.category)}</select>
              <select data-i="${i}" data-k="pilotMe" aria-label="Pilot"><option value="1" ${c.f.pilot.me ? 'selected' : ''}>Meg</option><option value="0" ${c.f.pilot.me ? '' : 'selected'}>${esc(c.f.pilot.name || 'Annen pilot')}</option></select>
              ${c.f.pilot.me ? '' : '<div class="muted small">teller ikke i din statistikk</div>'}</td>
            <td data-l="Flysted"><select data-i="${i}" data-k="siteId" aria-label="Flysted">${siteOpts(c.f.siteId)}</select><div class="muted small">→ ${esc(c.f.landingName)}</div></td>
            <td data-l="Vinge"><select data-i="${i}" data-k="wingId" aria-label="Vinge">${wingOpts(c.f.wingId)}</select>${c.glider && !c.f.wingId ? `<div class="muted small">i fila: ${esc(c.glider)}</div>` : ''}</td>
            <td class="r" data-l="Tid"><b>${fmtDur(c.f.duration)}</b><div class="muted small">${c.f.stats.score ? num(c.f.stats.score.km, 1) + ' km' : ''}</div></td>
            <td data-l="Synlighet"><select data-i="${i}" data-k="visibility" aria-label="Synlighet">${visOpts(c.f.visibility)}</select></td></tr>`; }).join('')}
          </tbody></table></div>
          ${list.length > shown ? `<p class="pad2"><button class="btn sm" id="more">Vis ${Math.min(100, list.length - shown)} til av ${list.length - shown}</button></p>` : ''}
          ${errors.length ? `<details class="pad2"><summary class="muted">${errors.length} filer kunne ikke leses</summary><div class="muted small">${errors.map(esc).join('<br>')}</div></details>` : ''}
          ${skipped.length ? `<details class="pad2"><summary class="muted">${skipped.length} filer er kopier av en tur i et bedre format</summary><div class="muted small">${skipped.slice(0, 300).map((x) => `${esc(x.path)}: ${esc(x.why)}`).join('<br>')}</div></details>` : ''}
          <div class="row-actions pad savebar"><button class="btn primary" id="saveAll" ${sel.length ? '' : 'disabled'}>Lagre ${sel.length} turer</button>
            <button class="btn" id="clearrev">Tøm</button></div></section>`;
      }
      $('#otherfiles').onclick = () => $('#files').click();
      const det = $('#detail'); if (det) det.onclick = () => { detail = true; renderReview(); };

      $$('#review [data-f]').forEach((b) => b.onclick = () => { filter = b.dataset.f; shown = 60; renderReview(); });
      // Valget øverst gjelder egne turer. Turer for andre piloter endres bare på raden.
      $$('#review [data-vis]').forEach((b) => b.onclick = () => { visAll = b.dataset.vis; cands.forEach((c) => { if (c.f.pilot.me) c.f.visibility = visAll; }); renderReview(); });
      const more = $('#more'); if (more) more.onclick = () => { shown += 100; renderReview(); };
      if ($('#selall')) $('#selall').onchange = (e) => { list.forEach((c) => { if (!c.dupe || !e.target.checked) c.sel = e.target.checked; }); renderReview(); };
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
        const w = uw[+el.dataset.uw];
        if (el.value === '__new' || el.value === '__skip') { uwChoice.set(w.key, el.value); return; }
        const ws = wings(), target = ws.find((x) => x.id === el.value); if (!target) return;
        target.aliases = [...new Set([...(target.aliases || []), ...w.names])];
        Store.saveWings(ws);
        w.list.forEach((c) => { c.f.wingId = target.id; });
        toast(`${w.list.length} turer koblet til ${target.name}`); renderReview();
      });
      $$('#review [data-k]').forEach((el) => el.onchange = () => {
        const c = cands[+el.dataset.i];
        if (el.dataset.k === 'sel') { c.sel = el.checked; return renderReview(); }
        if (el.dataset.k === 'pilotMe') { c.f.pilot.me = el.value === '1'; if (!c.visSet) c.f.visibility = c.f.pilot.me ? (visAll || defaultVis()) : 'privat'; return renderReview(); }
        if (el.dataset.k === 'visibility') c.visSet = true;
        if (el.dataset.k === 'attach') {
          c.replaces = el.value === '1' ? c.attach : null;
          c.note = el.value === '1' ? attachNote(c.attach) : 'Lagres som en ny tur. Turen uten spor blir stående.';
          return renderReview();
        }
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
        // Ett trykk om gangen: et nytt trykk mens valget eller turene lagres, gjør ingenting
        if (savingAll) return;
        savingAll = true; $('#saveAll').disabled = true;
        try { await saveAll(); } finally { savingAll = false; const b = $('#saveAll'); if (b) b.disabled = false; }
      };
      async function saveAll() {
        const toSave = cands.filter((c) => c.sel);
        // Vingenavn fra filene blir vinger under Utstyr, med mindre brukeren har sagt at navnet ikke er en vinge
        const created = unmatchedWings().filter((w) => uwPick(w) === '__new').map((w) => { const t = wingFromFiles(w); w.list.forEach((c) => { c.f.wingId = t.id; }); return t; });
        // Første import: synligheten som er valgt i gjennomgangen, blir standarden for nye turer
        // Feiler lagringen av valget, lagres ingen turer: ellers kunne neste import starte med en annen standard uten å spørre
        if (firstImport && visAll && (visAll !== defaultVis() || !visChosen())) {
          try { await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), visibility: visAll }); }
          catch (e) { toast(`Kunne ikke lagre hvem som skal se turene, så ingen turer er lagret. Trykk Lagre for å prøve igjen. (${e.message})`); return; }
        }
        // Egne flysteder som faktisk brukes, lagres sammen med turene
        const used = newSites.filter((x) => toSave.some((c) => c.f.siteId === x.site));
        if (used.length) Store.LS.set('sites', [...Store.LS.get('sites', []), ...used]);
        // Seks samtidige kall til serveren. Feil samles og vises, resten lagres.
        let next = 0, done = 0, dupes = 0; const failed = [];
        progress('Lagrer turer', 0, toSave.length, '');
        await Promise.all(Array.from({ length: 6 }, async () => {
          while (next < toSave.length) {
            const c = toSave[next++];
            try { await saveCandidate(c); } catch (e) { if (e.duplicate) dupes++; else failed.push(`${c.relPath}: ${e.message}`); }
            done++; if (await breathe()) progress('Lagrer turer', done, toSave.length, c.relPath);
          }
        }));
        await Store.flush();
        // Turer gitt av en annen bruker: merket settes bare når alt er lagret
        if (sharePending) { const key = sharePending; sharePending = null; if (!failed.length) await markShared(key).catch(() => {}); }
        if (failed.length) { alert(`${failed.length} turer ble ikke lagret:\n` + failed.slice(0, 10).join('\n')); }
        loadSites();
        toast(`${toSave.length - dupes - failed.length} turer lagret${dupes ? `, ${dupes} fantes fra før` : ''}${used.length ? `, ${used.length} nye startsteder` : ''}${created.length ? `, ${nOf(created.length, 'ny vinge', 'nye vinger')}` : ''}`);
        leaveGuard = null;
        // Én tur: åpne den med loggboka framme, så vind, vurdering og notat kan føres mens turen er fersk
        if (toSave.length === 1 && !dupes && !failed.length) { askHow = toSave[0].f.id; location.hash = '#/tur/' + toSave[0].f.id; } else location.hash = '#/turer';
      }
    }
  }

  // ---------- Én tur ----------
  const PHASE_LABEL = { termikk: 'Termikk', soaring: 'Soaring', glid: 'Glid', 'forsøk': 'Sirkling uten løft' };
  const PHASE_ICON = { termikk: '⟳', soaring: '〰', glid: '↘', 'forsøk': '○' };
  const compass = (d) => ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'][Math.round(d / 45) % 8];
  // Vinden piloten oppgir på turen: retning (grader den blåser fra) og styrke som tall, så de kan telles og
  // sammenlignes, og fritekst i tillegg. Turer fra før har bare friteksten.
  const windFields = (f) => `<label>Vind fra<select name="windFrom"><option value="">–</option>${[0, 45, 90, 135, 180, 225, 270, 315]
      .map((g) => `<option value="${g}" ${f.windFrom === g ? 'selected' : ''}>${compass(g)}</option>`).join('')}</select></label>
    <label>Vindstyrke (m/s)<input name="windMs" type="number" inputmode="decimal" min="0" max="40" step="0.5" value="${f.windMs ?? ''}"></label>
    <label>Vind, merknad<input name="wind" value="${esc(f.wind || '')}" placeholder="f.eks. byig, økende"></label>`;
  const readWind = (d) => {
    const from = d.windFrom === '' || d.windFrom == null ? null : +d.windFrom, ms = d.windMs === '' || d.windMs == null ? null : +String(d.windMs).replace(',', '.');
    return { windFrom: Number.isInteger(from) && from >= 0 && from < 360 ? from : null, windMs: Number.isFinite(ms) && ms >= 0 && ms <= 40 ? ms : null };
  };
  const signed = (v, d = 0) => (v > 0 ? '+' : '') + num(v, d);
  // En klubbpilots tur fra kilden (#/tur/x-<trip_id>), gjort om til samme form som en tur i loggen. Bare for eieren.
  async function extFlight(tripId) {
    const x = ((await Store.ext.flights({ trip: tripId, hidden: '1', all: '1' })).flights || [])[0];
    if (!x) return {};
    const f = { id: 'x-' + tripId, extId: x.id, ext: true, own: false, pilot: { name: x.pilot, me: false, club: x.club }, pilotId: x.pilotId, sharedBy: x.pilot, url: x.url,
      date: x.date, start: null, duration: x.durationSec, starts: x.starts, category: x.cls, cls: x.cls, launchName: x.takeoff || 'Ukjent startsted', landingName: '',
      gliderInFile: x.glider, visibility: 'privat', flDate: x.flDate, dateFrom: x.dateFrom, distanceKm: x.distanceKm, hasTrack: x.hasTrack,
      track: x.trackSaved ? { format: 'KML', device: `${EXT_NAME}` } : null };
    let tr = null;
    if (f.track) { const kml = await Store.ext.track(tripId); if (kml) tr = { name: tripId + '.kml', text: kml }; else f.track = null; }
    return { f, tr };
  }
  function extInfoCard(f) {
    return `<section class="card"><h2>Fra ${EXT_NAME}</h2><dl class="facts">
      <dt>Pilot</dt><dd><a href="#/klubbpiloter/${esc(f.pilotId)}">${esc(f.pilot.name)}</a>${f.pilot.club ? ` <span class="badge">${esc(f.pilot.club)}</span>` : ''}</dd>
      <dt>Klasse</dt><dd>${esc(EXT_CLS[f.cls] || f.cls)}</dd><dt>Vinge</dt><dd>${esc(f.gliderInFile || '–')}</dd>
      <dt>Startsted</dt><dd>${nameLink(extStartHref(f.startId), esc(startLabel(f.launchName)))}</dd><dt>Starter</dt><dd>${f.starts}</dd><dt>Flytid hos ${EXT_NAME}</dt><dd>${fmtDur(f.duration)}</dd>
      ${f.distanceKm ? `<dt>Distanse hos ${EXT_NAME}</dt><dd>${num(f.distanceKm, 1)} km</dd>` : ''}
      ${f.dateFrom === 'spor' ? `<dt>Dato</dt><dd>Hentet fra sporet. ${EXT_NAME} har ${esc(f.flDate)}.</dd>` : ''}
      <dt>Spor</dt><dd>${f.track ? 'lagret' : f.hasTrack ? 'ikke hentet ennå' : 'ingen'}</dd></dl>
      <p class="muted small">Klubbpilotenes turer er bare synlige for deg. Kommentarer fra ${EXT_NAME} lagres ikke.</p>
      <a class="btn sm" href="${esc(f.url)}" target="_blank" rel="noopener">Åpne på ${EXT_NAME} ↗</a></section>`;
  }

  async function pageFlight(id) {
    const stale = pageToken();
    let f, tr = null;
    if (/^x-\d{1,9}$/.test(id || '')) ({ f, tr } = await extFlight(id.slice(2)));
    else f = await Store.getFlight(id);
    if (stale()) return;
    if (!f) {
      view.innerHTML = '<header class="page-head"><h1>Fant ikke turen</h1></header><section class="card"><p>Turen er slettet, eller den er ikke delt med deg.</p><a class="btn primary" href="#/turer">Til turene dine</a></section>';
      return;
    }
    const wing = wingById(f.wingId);
    const head = `
      <header class="page-head flight-head">
        <div><div class="crumbs">${f.ext ? `<a href="#/klubbpiloter">Piloter</a> / <a href="#/klubbpiloter/${esc(f.pilotId)}">${esc(f.pilot.name)}</a> /` : `<a href="${esc(flightsState?.hash || '#/turer')}">Turer</a> /`}</div>
          <h1>${catBadge(f.category)}${hikeBadge(f)} ${f.siteId ? siteLink(f.siteId) : f.ext ? nameLink(extStartHref(f.startId), flightTitle(f)) : flightTitle(f)}${f.landingName ? ` <span class="arrow">→</span> <span class="land">${esc(f.landingName)}</span>` : ''}</h1>
          <div class="muted">${f.ext ? `<b>${esc(f.pilot.name)}</b> · ${nameLink(dayHrefOf(f), extDate(f.date))}` : nameLink(dayHrefOf(f), fmtDate(f.date))}${f.start ? ' · ' + fmtClock(f.start) : ''} · ${esc(wing ? wing.name : f.gliderInFile || 'Ukjent vinge')}
            ${f.track ? ` · ${esc(f.track.device || f.track.format)}${f.track.signed ? ' · signert IGC' : ''}` : ''} · ${visBadge(f)}${f.own === false && !f.ext ? ` · delt av ${esc(f.sharedBy)}` : ''}</div>
          ${Array.isArray(f.capped) && isOwner(f) ? `<div class="muted">Serveren lagret ikke ${esc(f.capped.map((k) => CAPPED[k] || k).join(', '))}, fordi tallet ikke kan stemme med sporet eller er over grensen. De andre ser turen uten dem.</div>` : ''}</div>
        <div class="actions">${f.ext ? `<a class="btn" href="${esc(f.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a>` : ''}${isOwner(f) ? '<button class="btn" id="editbtn">Rediger</button>' : ''}${f.track && isMine(f) && !f.ext ? `<a class="btn" id="cmpbtn" href="${esc('#/sammenlign?t=' + encodeURIComponent(f.id))}" title="Turen i samme kart og graf som andre turer du har fløyet herfra">Sammenlign</a>` : ''}${f.track && isOwner(f) ? '<button class="btn" id="dl">Last ned spor</button>' : ''}${isOwner(f) ? '<button class="btn" id="del">Slett</button>' : ''}</div>
      </header>`;
    if (!f.track) {
      view.innerHTML = head + `<section class="kpis">${kpi('Flytid', fmtDur(f.duration), '')}${kpi('Starter', f.starts || 1, '')}${kpi('Gren', f.ext ? EXT_CLS[f.cls] || f.cls : CATS[f.category], '')}</section>` + (f.ext ? extInfoCard(f) : logbookCard(f) + nextIncomplete(f));
      bindCommon(f); return;
    }
    load3D().catch(() => {}); // hentes mens turen analyseres. Feiler det, sier build3d fra.
    // Analysen huskes i side-økten (nøkkelen endres når turen endres), så turen åpnes raskere neste gang
    const anKey = [f.id, f.updatedAt || '', f.altSource || '', f.baroOffset || 0].join(':');
    let cached = anCache.get(anKey);
    if (!cached) {
      if (!tr) tr = await Store.getTrack(f.id);
      if (stale()) return;
      // Turen finnes, men sporet er borte (slettet et annet sted, eller et avbrutt opplasting): si det i stedet for å feile
      if (!tr) {
        view.innerHTML = head + `<section class="card"><div class="alert">Sporet til turen finnes ikke lenger. Det kan være slettet i en annen fane eller på en annen enhet. Tallene og loggboka under er det som var lagret.</div></section><section class="kpis">${kpi('Flytid', fmtDur(f.duration), '')}${kpi('Starter', f.starts || 1, '')}</section>` + (isOwner(f) ? logbookCard(f) : '');
        bindCommon(f); return;
      }
      const tk = Parsers.parse(tr.name, tr.text);
      cached = { tr, track: tk, an: Analysis.analyze(tk, { altSource: f.altSource, baroOffset: f.baroOffset }) };
      anCache.set(anKey, cached);
      if (anCache.size > 8) anCache.delete(anCache.keys().next().value);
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
        if (compsCache.size > 8) compsCache.delete(compsCache.keys().next().value);
        if (location.hash !== myRoute) return;
        if (!c.length || $('#play')?.textContent !== '▶') { $('#compwait')?.remove(); return; }
        const y = window.scrollY, vy = view.scrollTop, focus = keepFocus();
        route().then(() => { window.scrollTo(0, y); view.scrollTop = vy; focus(); });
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

    // På smal skjerm kommer 3D og kartet rett under overskriften, så tallene og pilotlista
    const narrow = matchMedia(NARROW).matches;
    const compsHtml = comps.length ? `<section class="card companions"><div class="card-head flushhead"><h2>I lufta samtidig</h2><span class="sp"></span>
          ${otherStart ? `<label class="chk" title="Skjul piloter som tok av fra et annet startsted"><input type="checkbox" id="samestart" ${onlySame ? 'checked' : ''}> Bare samme startsted</label>` : ''}
          <label class="chk"><input type="checkbox" id="allc" ${shownComps().every((c) => c.on) ? 'checked' : ''}> Velg alle</label></div>
        <div class="comp-list" id="complist">${comps.map((c, i) => `<label class="comp" style="--c:${c.color}" ${onlySame && !c.sameStart ? 'hidden' : ''}><input type="checkbox" data-c="${i}" ${c.on ? 'checked' : ''}><span class="sw"></span>
          <span><b>${esc(c.name)}</b>${c.club ? ` <span class="muted small">${esc(c.club)}</span>` : ''}<br><span class="muted small">${esc(c.f.gliderInFile || (wingById(c.f.wingId) || {}).name || '')} · ${fmtClock(c.points[0].t)}–${fmtClock(c.points[c.points.length - 1].t)}${c.overlap ? ` · nærmest ${km(c.minDist)}` : ' · ikke i lufta samtidig'}${c.overlap && c.isXC && c.sameWay ? ' · samme vei' : ''}${c.overlap && c.isXC && c.share >= 0.25 ? ` · nær deg ${num(c.share * 100)} % av tiden` : ''}${c.sameStart ? '' : ' · annet startsted'}</span></span>
          ${c.f.ext ? `<a class="small" href="#/tur/x-${esc(c.f.id.slice(3))}">Åpne</a> <a class="small" href="${esc(c.f.url)}" target="_blank" rel="noopener">↗</a>` : `<a class="small" href="#/tur/${c.f.id}">Åpne</a>`}</label>`).join('')}</div>
        <p class="compmore" hidden><button type="button" class="btn sm" id="compall" aria-expanded="false" aria-controls="complist"></button></p>
        ${comps.some((c) => c.capped) ? `<p class="muted small">Mange i lufta: de ${AUTO_MAX} som var nærmest deg, er slått på. Kryss av for flere.</p>` : ''}
        <p class="muted small">Turer samme dag som er delt med klubben eller offentlig, og piloter fra ${EXT_NAME}, i klubben eller på samme startsted (bare synlig for deg). Avspillingen følger klokka, så alle flyttes samtidig i 3D, på kartet og i grafen.
          <a href="#/dag/${f.date}${f.siteId ? '/' + f.siteId : ''}">Vis hele dagen fra første start til siste landing →</a>${Store.me?.admin ? ` <a href="#/debrief/${f.date}${f.siteId ? '/' + f.siteId : ''}">Debrief for gruppa →</a>` : ''}</p></section>` : compsPending ? '<section class="card" id="compwait"><p class="muted small">Ser etter piloter i lufta samtidig …</p></section>' : '';
    // Turen mot de andre i lufta samtidig (js/peers.js): de som vises i lista, uten dine egne andre turer
    const peerRows = an.hasTime ? Peers.compare(Peers.stats(an.points.slice(an.takeoffIdx, an.landingIdx + 1)), shownComps().filter((c) => !c.person).map((c) => Peers.stats(c.points))) : [];
    const peerVal = (k, v) => (k === 'sec' ? fmtDur(v) : k === 'maxDist' ? km(v) : num(v) + ' m');
    const peersHtml = peerRows.length ? `<section class="card peers"><h2>Mot de andre i lufta</h2>
        <dl class="facts">${peerRows.map((r) => `<dt>${r.label}</dt><dd><b>${peerVal(r.key, r.value)}</b> · nr. ${r.rank} av ${r.n} <span class="muted small">median ${peerVal(r.key, r.median)}, best ${peerVal(r.key, r.best)}</span></dd>`).join('')}</dl>
        <p class="muted small">Pilotene i lista over${onlySame ? ' fra samme startsted' : ''}, regnet fra sporene fra avgang til landing. Over start er høyeste punkt minus høyden der hver pilot tok av.</p></section>` : '';
    const vizHtml = `
      <section class="card flush viz">
        <div class="viz-tabs"><button class="tab active" data-v="3d" aria-pressed="true">3D</button><button class="tab" data-v="map" aria-pressed="false">Kart</button>
          <span class="sp"></span>${VIZ_OPTS_BTN}<div class="viz-opts" id="vizopts">
          <select id="follow" title="Kameraet og kartet følger valgt pilot under avspilling"><option value="">Fritt kamera</option><option value="main">Følg ${esc(isMine(f) ? 'meg' : f.pilot?.name || 'piloten')}</option>${followOpts(comps)}</select>
          <label class="chk" title="Når kameraet følger en pilot, går det sakte rundt piloten under avspilling"><input type="checkbox" id="orbit3" checked> Sving</label>
          <label class="chk"><input type="checkbox" id="curt" checked> Gardin</label>
          <label class="chk"><input type="checkbox" id="therm3" checked> Termikk</label>
          ${comps.length ? '<label class="chk" title="Navnelapper på de andre pilotene i 3D"><input type="checkbox" id="names3" checked> Navn</label>' : ''}
          <label class="chk" title="Stedsnavn i 3D (der tjenesten for stedsnavn dekker)"><input type="checkbox" id="places3" checked> Steder</label>
          <select id="col3" title="Farge på sporet"><option value="vario">Farge: stig/synk</option><option value="alt">Farge: høyde</option></select>
          <label class="chk" title="${esc(AS_NOTE)}"><input type="checkbox" id="asp"> Luftrom</label>
          <select id="exag" title="Overdriv høyden"><option value="1">Høyde 1×</option><option value="1.5">1,5×</option><option value="2">2×</option></select>
          <select id="tex" aria-label="Kartlag i 3D"><option value="sat">Flyfoto</option><option value="topo">Topokart</option></select>
          <button class="btn sm" id="reset3d">Nullstill</button></div></div>
        <div class="viz-body"><div id="v3d" class="v3d"></div><div id="map" class="map" hidden></div>
          <div class="live-stack"><div class="live" id="live"></div><div class="live-others" id="liveo"></div></div></div>
        <div class="player">
          <div class="player-ctl"><button class="btn sm" id="play" aria-label="Spill av eller pause">▶</button>
            <select id="spd" aria-label="Fart på avspillingen"><option value="10">10×</option><option value="20" selected>20×</option><option value="60">60×</option><option value="150">150×</option><option value="400">400×</option></select></div>
          <canvas id="baro" class="baro"></canvas>
        </div>
        <div class="legend">
          <span><i class="ph-termikk"></i>Termikk ${fmtDur(sumSec(phaseSum('termikk')))}</span><span><i class="ph-soaring"></i>Soaring ${fmtDur(sumSec(phaseSum('soaring')))}</span>
          <span><i class="ph-glid"></i>Glid ${fmtDur(sumSec(phaseSum('glid')))}</span><span><i class="ph-att"></i>Sirkling uten løft ${fmtDur(sumSec(an.attempts))}</span>
          <span><i class="ground"></i>Bakken</span>${an.hasBaro ? `<span><i class="alt2"></i>${an.altSource === 'baro' ? 'GPS' : 'Baro'}-høyde</span>` : ''}
        </div>
      </section>`;
    view.innerHTML = head + logTop(f) + (narrow ? vizHtml : '') + `
      <section class="kpis six">
        ${kpi('Flytid', fmtDur(an.duration), an.hasTime ? `${fmtClock(an.takeoff.t)}–${fmtClock(an.landing.t)}` : 'ingen tid i fila')}
        ${kpi(xc.best.type, num(xc.best.km, 1) + ' km', `XContest ${num(xc.best.points, 2)} p · Leonardo ${num(leo.best.points, 2)} p`)}
        ${kpi('Maks høyde', num(an.maxAlt) + ' moh', `+${num(an.maxAboveTakeoff)} m over start`)}
        ${kpi('Arbeidsstigning', an.avgThermalClimb != null ? num(an.avgThermalClimb, 1) + ' m/s' : '–', `${an.thermals.length} ${an.thermals.length === 1 ? 'gang' : 'ganger'} i termikk · ${num(an.thermalShare * 100)} % av tiden`)}
        ${kpi('Glidetall', an.avgGlideRatio ? num(an.avgGlideRatio, 1) + ' : 1' : '–', `median · ${num(an.glideKm, 0)} km glid`)}
        ${kpi('Vind (estimert)', an.wind ? `${num(an.wind.speed * 3.6)} km/t` : '–', an.wind ? `fra ${compass(an.wind.from)} (${num(an.wind.from)}°), beregnet fra ${nOf(an.wind.n, 'sirkling', 'sirklinger')}` : 'trenger sirkling')}
      </section>
      ${narrow ? compsHtml + peersHtml : compsHtml + peersHtml + vizHtml}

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
          <div id="airexit"></div>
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
          <p class="muted small">Poengene er regnet ut her etter reglene til XContest og Leonardo, og kan avvike litt fra det du får når du laster opp turen der.</p>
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
          <div id="wxday" class="wxday"></div>
          <div id="wx"><button class="btn sm" id="wxbtn">Hent modellvarsel for turen</button>
            <p class="muted small">Henter timesvind fra værmodellen ved startstedet for dagen, i flere høyder, så du kan sammenligne med det du målte.</p></div>
        </section>
      </div>

      <div class="grid2">
        <section class="card"><h2>Høyde og stig</h2>
          <dl class="facts">
            <dt>Maks høyde GPS</dt><dd>${num(an.altSources.gps)} moh</dd>
            ${an.hasBaro ? `<dt>Maks høyde baro (standardatmosfære)</dt><dd>${num(an.altSources.baroISA)} moh</dd>` : ''}
            ${an.altSources.baroCal != null && f.baroOffset ? `<dt>Maks høyde baro, kalibrert</dt><dd>${num(an.altSources.baroCal)} moh <span class="muted">(${signed(f.baroOffset)} m mot startstedets ${num(an.takeoff.alt)} moh)</span></dd>` : ''}
            <dt>Bruk høyde fra</dt><dd><select id="alts" aria-label="Bruk høyde fra"><option value="gps" ${an.altSource === 'gps' ? 'selected' : ''}>GPS</option>${an.hasBaro ? `<option value="baro" ${an.altSource === 'baro' ? 'selected' : ''}>Baro${f.baroOffset ? ' (kalibrert)' : ''}</option>` : ''}</select></dd>
            <dt>Lavest / høydegevinst</dt><dd>${num(an.minAlt)} moh / ${num(an.altGain)} m</dd>
            <dt>Maks stig / synk, 10 s</dt><dd>${num(an.maxClimb, 1)} / ${num(an.maxSink, 1)} m/s</dd>
            <dt>Maks stig / synk, 60 s</dt><dd>${num(an.maxClimb60, 1)} / ${num(an.maxSink60, 1)} m/s</dd>
            <dt>Toppfart over bakken</dt><dd>${num(an.maxSpeed * 3.6)} km/t</dd>
            <dt>Sirkling</dt><dd>${num(an.circlingShare * 100)} % av tiden, ${an.leftShare != null ? num(an.leftShare * 100) + ' % venstre' : ''}</dd>
            <dt>Startsted</dt><dd>${!f.siteId ? '–' : siteMain(f.siteId)?.url ? `<a href="${esc(siteMain(f.siteId).url)}" target="_blank" rel="noopener">${esc(siteName(f.siteId))} ↗</a>` : esc(siteName(f.siteId))}</dd>
            <dt>Landing</dt><dd>${num(an.landing.lat, 5)}, ${num(an.landing.lon, 5)} <button class="link" id="geo">Finn stedsnavn</button></dd>
          </dl>
          <p class="muted small">Tjenestene viser ulik makshøyde fordi de bruker ulik kilde: ${EXT_NAME} bruker GPS (${num(an.altSources.gps)} m), andre bruker baro eller korrigerer den.</p>
        </section>
        ${f.ext ? extInfoCard(f) : ''}
      </div>
      ${pgCompareCard(f, an)}
      ${!f.ext && isOwner(f) && isMine(f) && tasksList().length ? '<div id="taskres"></div>' : ''}
      ${f.ext || isOwner(f) ? '' : logbookCard(f)}`;
    bindCommon(f, tr);
    taskCard(f, an).catch((e) => console.warn('Oppgaver', e.message));

    // Synkronisert avspilling: 3D, kart, grafer og direkteverdier
    let cur = A, v3d = null, map = null, mapMarker = null, mapOthers = {}, playing = false, raf = 0;
    const pageAc = new AbortController(); // stopper nedlasting av kartfliser når siden forlates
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
        return { c, q, info: q ? `<span>${num(q.alt)} m</span>${aglSpan(v3d, q)}<span class="${q.alt >= p.alt ? 'up' : 'dn'} far">${signed(q.alt - p.alt)} m</span><span>${q.vario != null ? signed(q.vario, 1) + ' m/s' : ''}</span><span class="far">${km(Analysis.dist(p, q))} unna</span>` : `<span class="muted">${groundState(c.points, T)}</span>` };
      })], fw, T);
      const ph = late == null ? an.phases.find((x) => A + x.s <= i && i <= A + x.e) : null;
      $('#live').innerHTML = `<div><b>${an.hasTime ? fmtClockS(T) : '–'}</b><span>${late != null ? 'landet' : ph ? PHASE_LABEL[ph.type].toLowerCase() : 'klokke'}</span></div>
        <div><b>${num(p.alt)} m</b><span>høyde</span></div>
        ${g ? (g.agl != null ? `<div><b>${num(g.agl)} m</b><span>over bakken</span></div>` : '<div title="Terrengdata mangler for dette punktet"><b>–</b><span>over bakken</span></div>') : ''}
        <div><b style="color:${p.vario > 0 ? '#ff7a59' : '#8ec5ff'}">${p.vario != null ? signed(p.vario, 1) : '–'}</b><span>m/s</span></div>
        <div><b>${p.speed != null ? num(p.speed * 3.6) : '–'}</b><span>km/t</span></div>
        <div><b>${km(Analysis.dist(an.takeoff, p))}</b><span>fra start</span></div>`;
    }
    let buildAc = null;
    async function build3d() {
      // Et nytt bygg stopper det forrige, så bare ett 3D-kart lever
      buildAc?.abort();
      const ac = buildAc = new AbortController();
      pageAc.signal.addEventListener('abort', () => ac.abort(), { once: true });
      if (v3d) { v3d.dispose(); v3d = null; }
      // Luftrommet hentes først. Er siden forlatt imens, finnes ikke bryterne lenger.
      const [airspace, ok] = await Promise.all([airspaceFor(bboxOf(an.points)), ready3d(ac.signal, build3d)]);
      if (ac.signal.aborted || !ok) return;
      const on3 = comps.filter((c) => c.on);
      const [mw, ...ow] = await wings3d([{ wing: wing3d(f), fallback: null }, ...on3.map((c) => ({ wing: wing3d(c.f), fallback: { c: [c.color, '#12354A'], u: '#ffffff' } }))]);
      if (ac.signal.aborted) return;
      const v = await View3D.create($('#v3d'), an, { signal: ac.signal, lite: LITE3D, texture: $('#tex').value, airspace, airspaceOn: $('#asp').checked, wing: mw && { shape: mw.shape, color: mw.color || undefined }, others: on3.map((c, i) => ({ id: c.f.id, name: c.name, color: c.color, points: c.points, wing: ow[i] })) });
      // Siden er forlatt, eller et nytt bygg er startet, mens 3D ble bygget
      if (ac.signal.aborted || !v) { v?.dispose(); return; }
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
    cleanup.push(() => { pageAc.abort(); playing = false; cancelAnimationFrame(raf); v3d && v3d.dispose(); map && map.remove(); });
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
      press($$('.viz-tabs [data-v]'), (x) => x === b, 'active');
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
        const nm = (await SiteLookup.placeNames(an.landing, 1500, 3))[0];
        $('#geo').outerHTML = nm ? `<b>${esc(nm.name)}</b> <span class="muted">(${esc(nm.kind)}, ${num(nm.distance)} m unna)</span>` : 'Fant ikke stedsnavn';
      } catch { toast('Kunne ikke hente stedsnavn'); }
    };
    $('#wxbtn').onclick = () => loadWeather(an, f);
    showWxDay(an, f);
    showCeilingExits(an);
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
    // Bare de første i lista vises til «Vis alle (n)». De andre er like fullt med i 3D og på kartet når de er krysset av.
    const fewComps = () => {
      const list = $('#complist'), btn = $('#compall'); if (!list) return;
      const l = [...list.children].filter((x) => !x.hidden), all = btn.getAttribute('aria-expanded') === 'true';
      l.forEach((x, i) => x.classList.toggle('more', i >= COMPS_SHOWN && !all));
      btn.parentElement.hidden = l.length <= COMPS_SHOWN;
      btn.textContent = all ? 'Vis færre' : `Vis alle (${l.length})`;
    };
    if ($('#compall')) $('#compall').onclick = (e) => { e.target.setAttribute('aria-expanded', String(e.target.getAttribute('aria-expanded') !== 'true')); fewComps(); };
    fewComps();
    if (ss) ss.onchange = () => {
      onlySame = ss.checked;
      comps.forEach((c, i) => {
        const el = $(`[data-c="${i}"]`); el.closest('.comp').hidden = onlySame && !c.sameStart;
        if (onlySame && !c.sameStart && c.on) { c.on = false; el.checked = false; }
      });
      fewComps();
      $('#allc').checked = shownComps().every((c) => c.on); refreshComps();
    };
  }

  // 3D-koden hentes først når den trengs (js/load3d.js). Svarer true når den er klar, og false når siden er forlatt eller
  // koden ikke kom. Da står det en melding i rammen, med en knapp som prøver igjen (retry), og resten av siden virker.
  async function ready3d(signal, retry) {
    const box = $('#v3d');
    box.querySelectorAll('.v3d-status').forEach((e) => e.remove());
    if (window.View3D) return true;
    const st = document.createElement('div');
    st.className = 'v3d-status'; st.setAttribute('role', 'status'); st.textContent = 'Henter 3D …';
    box.append(st);
    signal.addEventListener('abort', () => st.remove(), { once: true });
    try { await load3D(); st.remove(); return !signal.aborted; } catch {
      if (signal.aborted) return false;
      const b = document.createElement('button');
      b.className = 'btn sm'; b.type = 'button'; b.textContent = 'Prøv igjen'; b.onclick = () => retry();
      st.replaceChildren('Fikk ikke hentet 3D-visningen. Sjekk nettforbindelsen, eller bruk kartet. ', b);
      return false;
    }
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
  // En pilot uten punkt ved klokka: før sporets første punkt har piloten ikke startet ennå, etter det siste har piloten
  // landet. Sporene er kuttet ved avgang og landing, så tidene er pilotens egne.
  function groundState(points, t) {
    const a = points[0]?.t, b = points[points.length - 1]?.t;
    if (a != null && t < a) return (a - t <= 15 * 60e3 ? 'gjør seg klar · ' : '') + `starter ${fmtClock(a)}`;
    if (b != null && t > b) return `landet ${fmtClock(b)}`;
    return 'på bakken';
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
  // Et punkt tar rundt 130 byte. De eldste sporene går ut når det er over 400 spor eller 600 000 punkter (ca. 80 MB).
  const airN = new Map();
  const trimAirCache = () => {
    let n = 0;
    for (const k of airN.keys()) if (airCache.has(k)) n += airN.get(k); else airN.delete(k);
    for (const k of airCache.keys()) {
      if (airCache.size <= 400 && n <= 600000) break;
      airCache.delete(k); n -= airN.get(k) || 0; airN.delete(k);
    }
  };
  const airDone = (key, pts) => { if (airCache.has(key)) { airN.set(key, pts ? pts.length : 0); trimAirCache(); } return pts; };
  // De andre sporene trenger bare høyde, fart og stig (pointsOnly), ikke hele analysen
  const airOf = (name, text, opts) => {
    const a2 = Analysis.analyze(Parsers.parse(name, text), { ...opts, pointsOnly: true });
    return a2.hasTime ? a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1) : null;
  };
  function airPoints(key, load, opts) {
    if (!airCache.has(key)) {
      airCache.set(key, load().then((t) => (t ? airOf(t.name, t.text, opts) : null)).then((pts) => airDone(key, pts)).catch(() => { airCache.delete(key); return null; }));
      trimAirCache();
    }
    return airCache.get(key);
  }
  // Lar nettleseren tegne og svare mellom sporene når mange analyseres etter hverandre (høyst ~30 ms om gangen)
  let lastBreath = 0;
  const breathe = () => (performance.now() - lastBreath < 30 ? null : new Promise((r) => setTimeout(() => { lastBreath = performance.now(); r(); }, 0)));
  // Klubbspor fra kilden: 20 i hver forespørsel, tre forespørsler om gangen, og hvert spor analysert én gang per side-økt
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
        done.get(id)(airDone('x:' + id, pts));
        await breathe();
      }
    });
    return Promise.all(wanted);
  }
  // Kilden oppgir klokkeslettet i lokal tid uten sone. Forskyvningen til UTC leses av sporene som er hentet:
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
    // Klubbpiloter fra kilden samme dag (bare mine turer, bare synlige piloter med lagret spor)
    if (isMine(f) || f.ext) {
      const ext = (await extP).filter((x) => !(x.id === f.extId || same.some((o) => String(o.extRef?.tripId) === x.tripId)));
      // Bare turer som kan ha vært i lufta samtidig, etter klokkeslettet og varigheten hos kilden (med 30 minutter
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
        out.push({ f: { id: x.id, gliderInFile: x.glider, pilot: { name: x.pilot }, pilotId: x.pilotId, ext: true, url: x.url }, name: x.pilot, club: x.club, color: COMP_COLORS[out.length % COMP_COLORS.length], points, ...sc, on: sc.auto });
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
    // Samme spor under et annet navn: en venns fil i loggen og den samme turen hos kilden («Ola Nordmann» og «Ola D. Nordmann»),
    // eller hovedturen selv i den andre kilden. Vises bare én gang, og aldri som en annen pilot på sin egen tur.
    const uniq = Peers.uniqueFlights(out, (c) => c.points, an.points.slice(an.takeoffIdx, an.landingIdx + 1));
    out.splice(0, out.length, ...uniq);
    // Høyst AUTO_MAX velges automatisk (de som var nærmest deg lengst, deretter nærmest), så 3D og kartet holder seg
    // raske på dager med mange piloter. De andre står i lista og kan slås på.
    const auto = out.filter((c) => c.on).sort((a, b) => (b.sameStart ? 1 : 0) - (a.sameStart ? 1 : 0) || (b.share || 0) - (a.share || 0) || a.minDist - b.minDist);
    auto.slice(AUTO_MAX).forEach((c) => { c.on = false; c.capped = true; });
    // De som vises, står først, så de er blant de få som er synlige i lista
    out.sort((a, b) => b.on - a.on);
    out.forEach((c, i) => { c.color = COMP_COLORS[i % COMP_COLORS.length]; });
    return out;
  }
  const AUTO_MAX = 8;
  const COMPS_SHOWN = 5;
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

  // Lagret modellvær ved avgang (reanalysen via Workeren, src/weather.js): det samme som klubbturene får, så turene kan
  // sammenlignes. Finnes det ikke ennå, settes dagen i kø, og det kommer innen en time.
  async function showWxDay(an, f) {
    const box = $('#wxday');
    if (!box || !an.takeoff || !Number.isFinite(an.takeoff.lat)) return;
    let r;
    const h0 = an.takeoff.t ? +fmtClock(an.takeoff.t).slice(0, 2) : 12;
    try { r = await Store.wx(an.takeoff.lat, an.takeoff.lon, f.date, h0); } catch { return; }
    if (!box.isConnected) return;
    if (!r.day) { box.innerHTML = `<p class="muted small">${r.later ? 'Modellværet ved avgang kommer omtrent en uke etter turen.' : r.limited ? 'Modellværet ved avgang er ikke hentet ennå. Prøv igjen i morgen.' : 'Modellværet ved avgang hentes og vises her innen en time.'}</p>`; return; }
    const x = r.at;
    const wind = (sp, dir) => (sp == null ? '–' : `${num(sp, 1)} m/s fra ${compass(dir)} (${num(dir)}°)`);
    box.innerHTML = `<h3 class="small">Værmodellen ved avgang, kl. ${String(x.hour).padStart(2, '0')}</h3>
      <dl class="kv small">
        <dt>Vind 10 m</dt><dd>${wind(x.w, x.d)}${x.g != null ? `, kast ${num(x.g, 1)} m/s` : ''}</dd>
        <dt>Vind 100 m</dt><dd>${wind(x.w1, x.d1)}</dd>
        <dt>Temperatur</dt><dd>${num(x.t, 1)}° (duggpunkt ${num(x.td, 1)}°)</dd>
        <dt>Skybase, anslått</dt><dd>${x.base != null ? `ca. ${num(x.base)} m over bakken i modellen` : '–'}</dd>
        <dt>Lavt skydekke</dt><dd>${num(x.c)} %</dd>
        <dt>Solinnstråling</dt><dd>${num(x.r)} W/m²</dd>
        <dt>Nedbør</dt><dd>${num(x.p, 1)} mm</dd>
      </dl>
      <p class="muted small">Reanalysen ${esc(window.Src.label('wx.reanalysis', ''))} for ruta på 0,1° rundt avgangen (modellen har terrenget i ${num(r.day.e)} moh). Tallene lagres, så turene kan sammenlignes med samme modell.</p>
      <div id="fcday"></div><div id="stday"></div>`;
    showFcDay(an, f, h0);
    showStDay(an);
  }

  // Målt ved værstasjonene rundt avgangen (src/stations.js, fra værtjenesten): skybasen fra duggpunktet i dalen og
  // temperaturfallet mellom en lav og en høy stasjon, ved toppen av den høyeste termikken (ellers en time etter avgang).
  async function showStDay(an) {
    if (!an.takeoff?.t || an.takeoff.t < Date.UTC(2016, 3, 1)) return;
    const top = (an.thermals || []).filter((t) => Number.isFinite(t.endAlt) && t.startT).sort((a, b) => b.endAlt - a.endAlt)[0];
    const at = top ? top.startT + (top.duration || 0) * 1000 : Math.min(an.takeoff.t + 3600e3, an.landing?.t || Infinity);
    let r;
    try { r = await Store.stations(an.takeoff.lat, an.takeoff.lon, at); } catch { return; }
    const box = $('#stday');
    if (!box || !box.isConnected || r.none) return;
    const st = (x) => `${wxStationLink(x, esc(x.name))} (${num(x.masl)} moh, ${num(x.km, 0)} km unna)`;
    const diff = r.base_m != null && Number.isFinite(an.maxAlt) ? ` (${an.maxAlt >= r.base_m ? num(an.maxAlt - r.base_m) + ' m over' : num(r.base_m - an.maxAlt) + ' m under'} skybasen)` : '';
    box.innerHTML = `<h3 class="small">Målt ved værstasjonene, kl. ${esc(fmtClock(at))}</h3>
      <dl class="kv small">
        ${r.base_m != null ? `<dt>Skybase, målt</dt><dd>ca. ${num(r.base_m)} moh${r.base_station ? `, fra duggpunktet på ${st(r.base_station)}` : ''}</dd>
        <dt>Fløyet</dt><dd>høyest ${num(an.maxAlt)} moh${diff}</dd>` : ''}
        ${r.lapse_c_per_km != null && r.low && r.high ? `<dt>Temperaturfall</dt><dd>${num(r.lapse_c_per_km, 1)} °C per km${r.air ? ` (${esc(r.air)})` : ''}, mellom ${st(r.low)} og ${st(r.high)}</dd>` : ''}
      </dl>
      <p class="muted small">Målinger fra værstasjonene, hentet av værtjenesten. Skybasen er regnet fra forskjellen mellom temperatur og duggpunkt i dalen (125 m per grad), og er et tak, ikke et løfte. I prøven mot turene fra Kråbøl traff den beste høyde innen 300 m på litt over halvparten av dagene, litt oftere enn varselet. Temperaturfallet mellom to stasjoner sa lite om hvor høyt det gikk.</p>`;
  }

  // Gikk piloten ut av termikken like under taket i kontrollert luftrom? Da er luftrommet en mulig forklaring, ikke
  // termikken. Bare utganger mens det fortsatt steg (innsikten «early» i js/analysis.js) regnes med.
  async function showCeilingExits(an) {
    const early = new Set((an.insights.find((x) => x.key === 'early') || { refs: [] }).refs);
    const ths = an.thermals.filter((t) => early.has(t.s));
    if (!ths.length || !window.Airspace) return;
    let j;
    const b = bboxOf(ths); // [sør, vest, nord, øst]; API-et vil ha vest, sør, øst, nord
    try { j = await Store.airspace([b[1] - 0.05, b[0] - 0.05, b[3] + 0.05, b[2] + 0.05]); } catch { return; }
    const box = $('#airexit');
    if (!box || !box.isConnected) return;
    const hits = Airspace.exitsAtCeiling(j.zones || [], ths);
    if (!hits.length) return;
    const names = [...new Set(hits.map((x) => `${x.name} (fra ${num(x.ceiling)} moh)`))].join(', ');
    box.innerHTML = `<div class="insight"><div class="ins-title">Luftrommet kan forklare ${hits.length === ths.length ? 'utgangene' : `${hits.length} av ${ths.length} utganger`}</div>
      <div class="ins-text">Du gikk ut mens det fortsatt steg, like under taket i kontrollert luftrom: ${esc(names)}. Termikken kan ha gått høyere. Med klarering kan taket være et annet.</div>
      <div class="ins-stat">Toppen av termikken: ${hits.map((x) => num(x.t.endAlt) + ' moh').join(', ')}</div></div>`;
  }

  // Det som var varslet for dagen (src/forecast.js), mot det som ble fløyet. Finnes bare for dager der varselet ble
  // lagret på forhånd: rutene der det flys mest (hver kveld), og steder noen har sett varselet for.
  async function showFcDay(an, f, h0) {
    let r;
    try { r = await Store.forecast(an.takeoff.lat, an.takeoff.lon, f.date, h0); } catch { return; }
    const box = $('#fcday');
    if (!box || !box.isConnected || !r.day || !r.past) return;
    const x = r.hour, s = r.sum || {};
    const tops = (an.thermals || []).map((t) => t.endAlt).filter(Number.isFinite);
    const thTop = tops.length ? Math.max(...tops) : null;
    const when = r.lead === 1 ? 'kvelden før' : r.lead === 0 ? 'samme dag' : `${r.lead} døgn før`;
    const diff = (a, b) => (a == null || b == null ? '' : ` (${a >= b ? num(a - b) + ' m over' : num(b - a) + ' m under'} varselet)`);
    box.innerHTML = `<h3 class="small">Varslet ${when}, kl. ${String(x.hour).padStart(2, '0')}</h3>
      <dl class="kv small">
        <dt>Termikktopp, anslått</dt><dd>${x.top != null ? `ca. ${num(x.top)} moh${x.cu ? ' (skybasen)' : ''}` : '–'}, høyest kl. 11–17: ${s.top != null ? num(s.top) + ' moh' : '–'}</dd>
        <dt>Fløyet</dt><dd>høyest ${num(an.maxAlt)} moh${diff(an.maxAlt, s.top)}${thTop != null ? `, øverste termikktopp ${num(thTop)} moh` : ''}</dd>
        <dt>Vind 10 m</dt><dd>${x.w == null ? '–' : `${num(x.w, 1)} m/s fra ${compass(x.d)}`}${x.g != null ? `, kast ${num(x.g, 1)} m/s` : ''}</dd>
        <dt>Vind 850 hPa</dt><dd>${x.w850 == null ? '–' : `${num(x.w850, 1)} m/s fra ${compass(x.d850)}`}</dd>
        <dt>Grenselag, CAPE</dt><dd>${x.blh != null ? num(x.blh) + ' m over bakken' : '–'}, ${num(x.cape)} J/kg</dd>
      </dl>
      <p class="muted small">Varselet fra ${esc(window.Src.label('wx.forecast', 'værmodellene'))} slik det var lagret ${when}. Termikktoppen er regnet som i en sounding fra temperaturen ved bakken, og er aldri over skybasen. Grenselaget i modellene ligger ofte langt over det som flys.</p>`;
  }

  // Modellvind for dagen ved startstedet (historisk varsel, wx.hist i oppsettet for kildene), i flere trykkflater.
  async function loadWeather(an, f) {
    const box = $('#wx');
    box.innerHTML = '<p class="muted">Henter …</p>';
    const levels = [['10m', 'Bakken (10 m)'], ['925hPa', '≈ 800 m'], ['850hPa', '≈ 1500 m'], ['700hPa', '≈ 3000 m']];
    const vars = levels.flatMap(([l]) => [`wind_speed_${l}`, `wind_direction_${l}`]).concat(['cloud_cover_low', 'temperature_2m']);
    const u = window.Src.url('wx.hist', { lat: an.takeoff.lat.toFixed(3), lon: an.takeoff.lon.toFixed(3), date: f.date, vars: vars.join(',') });
    if (!u) { box.innerHTML = '<p class="muted">Modellvinden er ikke satt opp.</p>'; return; }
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
      </tbody></table></div><p class="muted small">km/t, pila viser hvor vinden blåser. Kilde: ${esc(window.Src.label('wx.hist', 'historisk modellvarsel'))}, historisk modellvarsel for stedet.</p>`;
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
      const c = Charts.varioColor(p.vario);
      seg.push([p.lat, p.lon]);
      if ((c !== col && seg.length > 1) || i === pts.length - 1) {
        L.polyline(seg, { color: col || c, weight: 3, opacity: 1 }).addTo(layer);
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
    L.control.layers({ [TOPO_LABEL]: topo, [SAT_LABEL]: sat }, { Termikk: thermals, [best.type]: xc, Spor: layer, Luftrom: asLayer }).addTo(map);
    const mapOthers = {};
    const og = L.layerGroup().addTo(map);
    others.forEach((c) => {
      L.polyline(c.points.filter((_, i) => i % 3 === 0).map((p) => [p.lat, p.lon]), { color: c.color, weight: 2.5, opacity: 0.85 }).bindTooltip(esc(c.name)).addTo(og);
      mapOthers[c.f.id] = L.circleMarker([c.points[0].lat, c.points[0].lon], { radius: 6, color: '#fff', fillColor: c.color, fillOpacity: 1, weight: 2 }).bindTooltip(esc(c.name), { permanent: true, direction: 'right', className: 'maplbl' }).addTo(og);
    });
    if (others.length) L.control.layers(null, { 'Andre piloter': og }, { position: 'bottomleft' }).addTo(map);
    const mapMarker = L.circleMarker([pts[0].lat, pts[0].lon], { radius: 7, color: '#12354A', fillColor: '#C8F238', fillOpacity: 1, weight: 2 }).addTo(map);
    return { map, mapMarker, mapOthers };
  }

  const durText = (sec) => `${Math.floor((sec || 0) / 3600)}:${String(Math.round(((sec || 0) % 3600) / 60)).padStart(2, '0')}`;
  const parseDur = (v) => { const m = String(v).trim().match(/^(\d{1,2})(?::(\d{1,2}))?$/); return m ? (+m[1] * 60 + +(m[2] || 0)) * 60 : null; };
  const timeText = (t) => (t ? new Date(t).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' }) : '');

  // Loggboka øverst på en tur med spor: vinge, startsted, synlighet, vurdering og notat rett under tittelen. «Endre»
  // folder ut skjemaet der, så det ikke ligger nederst på en lang side. Bare for eieren. Turer uten spor har skjemaet
  // rett under tallene allerede.
  let savedFlight = null; // turen som nettopp ble lagret, så siden kan si det etter at den er tegnet på nytt
  let askHow = null; // turen som nettopp ble importert alene: loggboka står åpen med «Hvordan var turen?»
  function logTop(f) {
    if (f.ext || !isOwner(f)) return '';
    const wing = wingById(f.wingId), saved = savedFlight === f.id, ask = askHow === f.id;
    savedFlight = null; askHow = null;
    const notes = String(f.notes || '').trim(), lesson = String(f.lesson || '').trim(), miss = missingLog(f);
    return `<details class="logtop" id="logtop"${ask ? ' open' : ''}><summary class="card logsum"><span class="sr">Loggbok</span>
        <span><b>Vinge</b>${esc(wing ? wing.name : f.gliderInFile || 'Ikke valgt')}</span>
        <span><b>Startsted</b>${esc(f.siteId ? siteName(f.siteId) : startLabel(f.launchName) || 'Ukjent')}</span>
        <span><b>Synlighet</b>${visBadge(f)}</span>
        ${+f.rating ? `<span><b>Vurdering</b>${'★'.repeat(+f.rating)}</span>` : ''}${f.incident ? `<span><b>Hendelse</b>${esc(f.incident)}</span>` : ''}
        <span class="ls-notes"><b>Notat</b>${notes ? esc(notes.length > 160 ? notes.slice(0, 160) + '…' : notes) : '<i class="muted">Ingen notat ennå</i>'}</span>
        ${lesson ? `<span class="ls-notes"><b>Lærte</b>${esc(lesson.length > 160 ? lesson.slice(0, 160) + '…' : lesson)}</span>` : ''}
        ${miss.length ? `<span class="ls-miss"><b>Mangler</b>${esc(miss.join(', '))}</span>` : ''}
        <span class="ls-edit">${saved ? '<span class="saved" role="status">✓ Lagret</span>' : ''}<span class="btn sm">✎ Endre loggboka</span></span>
      </summary>${logbookCard(f, ask)}</details>${nextIncomplete(f)}`;
  }
  // Kom brukeren fra Turer med et loggbok-filter: lenke til neste tur i den lista
  function nextIncomplete(f) {
    const ids = flightsState?.ids, k = ids ? ids.indexOf(f.id) : -1;
    if (k < 0 || k >= ids.length - 1) return '';
    return `<p class="lognext"><a href="#/tur/${esc(ids[k + 1])}">Neste tur som mangler noe i loggboka →</a> <span class="muted small">${k + 1} av ${ids.length}</span></p>`;
  }
  function logbookCard(f, ask = false) {
    if (!isOwner(f)) {
      return `<section class="card"><h2>Loggbok</h2><p class="muted">Turen er delt av ${esc(f.sharedBy || f.pilot?.name || 'en annen pilot')} (${esc(VIS_TEXT[f.visibility] || f.visibility)}). Bare den som lastet den opp, kan endre eller slette den.</p>
        ${f.notes ? `<p>${esc(f.notes)}</p>` : ''}</section>`;
    }
    const manual = !f.track;
    const opt = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
    const sites = [['', 'Annet / ukjent'], ...SITE_IDS.map((id) => [id, siteName(id)])];
    const wl = [['', '–'], ...wings().filter((w) => w.active || w.id === f.wingId || ownOf(w) !== 'egen').map((w) => [w.id, `${w.name} (${w.category})`])];
    return `<section class="card"><div class="card-head"><h2>${ask ? 'Hvordan var turen?' : 'Loggbok'}</h2><span class="sp"></span>
        <span class="muted small">${ask ? 'Turen er lagret. Før vind, vurdering, notat og hva du lærte mens du husker det.' : ''}${!f.track && missingLog(f).length ? `<span class="ls-miss">Mangler ${esc(missingLog(f).join(', '))}</span> · ` : ''}${f.updatedAt ? 'Sist endret ' + fmtDate(new Date(f.updatedAt).toISOString().slice(0, 10)) + ' ' + timeText(f.updatedAt) : ''}</span></div>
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
        ${windFields(f)}
        <label>Vurdering<select name="rating">${[0, 1, 2, 3, 4, 5].map((r) => `<option value="${r}" ${r === +f.rating ? 'selected' : ''}>${r ? '★'.repeat(r) : '–'}</option>`).join('')}</select></label>
        <label>Synlighet<select name="visibility">${opt([['privat', 'Bare meg'], ['klubb', 'Klubben'], ['offentlig', 'Alle i Flylogg']], f.visibility)}</select></label>
        <label>Hendelse<select name="incident">${opt([['', 'Ingen'], ['Klapp', 'Klapp'], ['Reserve', 'Reserve'], ['Hard landing', 'Hard landing'], ['Annet', 'Annet']], f.incident || '')}</select></label>
        <label class="wide">Notat<textarea name="notes" rows="3">${esc(f.notes || '')}</textarea></label>
        <label class="wide">Lærte og gjør annerledes <span class="muted">(valgfritt, bare du ser det)</span><textarea name="lesson" rows="2" maxlength="2000" placeholder="Hva gikk bra, hva vil du øve på neste gang …">${esc(f.lesson || '')}</textarea></label>
        <div class="wide"><button class="btn primary">Lagre endringer</button> <span class="muted small" id="lbmsg" role="status"></span></div>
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
        // Starttiden vises og føres i norsk tid, uansett hvilken tidssone nettleseren står i. Uendret dato og klokkeslett
        // beholder tidspunktet som det var (også sekundene). Sammenlignes før datoen på turen endres.
        const sameTime = f.start && d.date === f.date && d.startTime === timeText(f.start);
        f.date = d.date; f.duration = sec; f.starts = Math.max(1, +d.starts || 1);
        f.start = sameTime ? f.start : d.startTime ? CsvLog.osloTime(d.date, d.startTime) : null;
      }
      const before = { siteId: f.siteId };
      ['category', 'wingId', 'siteId', 'wind', 'visibility', 'incident', 'notes', 'hike'].forEach((k) => { f[k] = d[k]; });
      f.lesson = String(d.lesson || '').slice(0, 2000);
      Object.assign(f, readWind(d));
      f.landingName = d.landingName || 'Hovedlanding';
      f.launchName = f.siteId && siteMain(f.siteId) ? siteMain(f.siteId).name : (f.launchName || 'Annet');
      f.rating = +d.rating; f.updatedAt = Date.now();
      const hadSite = !!before.siteId;
      try { await Store.putFlight(f); } catch (err) {
        if (!err.deleted) { $('#lbmsg').textContent = 'Ble ikke lagret: ' + err.message; return; }
        // Slettet i en annen fane eller på en annen enhet: utkastet står i skjemaet, og piloten velger selv om det skal bli en ny tur
        const m = $('#lbmsg');
        m.textContent = `Turen er slettet et annet sted${f.track ? ', også sporet' : ''}, så endringene er ikke lagret. `;
        const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.id = 'lbnew';
        b.textContent = f.track ? 'Lagre loggboka som en ny tur uten spor' : 'Lagre som en ny tur';
        b.onclick = async () => {
          const { own, rev, sharedBy, capped, ...rest } = f;
          const copy = { ...rest, id: Store.uid(), track: null, stats: f.track ? null : f.stats, createdAt: Date.now(), updatedAt: Date.now() };
          try { await Store.putFlight(copy); toast('Lagret som en ny tur'); location.hash = '#/tur/' + copy.id; } catch (e2) { m.textContent = 'Ble ikke lagret: ' + e2.message; }
        };
        m.append(b);
        return;
      }
      // Startsted valgt på en tur fra kilden: gjelder alle turene uten startsted fra samme startsted der
      const fsid = f.extRef?.startId;
      if (!hadSite && f.siteId && fsid) {
        const prefs = Store.LS.get('prefs', {});
        Store.LS.set('prefs', { ...prefs, extSites: { ...(prefs.extSites || {}), [fsid]: f.siteId } });
        const same = (await Store.allFlights()).filter((o) => o.id !== f.id && isMine(o) && !o.siteId && String(o.extRef?.startId) === String(fsid));
        for (const o of same) { o.siteId = f.siteId; o.launchName = f.launchName; await Store.putFlight(o); }
        toast(same.length ? `Lagret. ${same.length} andre turer fra samme startsted på ${EXT_NAME} fikk det også.` : 'Endringene er lagret');
      } else toast('Endringene er lagret');
      savedFlight = f.id;
      route(); // tegn siden på nytt med de nye tallene
    };
    const del = $('#del');
    if (del) del.onclick = async () => { if (confirm('Slette turen?')) { await Store.deleteFlight(f.id); location.hash = '#/turer'; } };
    const dl = $('#dl'); if (dl) dl.onclick = () => download(tr.name, Parsers.encode(tr.text, tr.enc), 'application/octet-stream');
    const eb = $('#editbtn'), top = $('#logtop');
    if (eb && lb) eb.onclick = () => { if (top) top.open = true; lb.scrollIntoView({ behavior: 'smooth', block: 'center' }); lb.querySelector('input, select').focus({ preventScroll: true }); };
  }

  // ---------- Dagsvisning: alle turer på en dag, spilt av med felles klokke ----------
  const ME_COLOR = '#9BD11E';
  // circling: termikken regnes også ut for alle sporene (samlingene)
  async function dayTracks(date, { circling = false } = {}) {
    const list = (await Store.allFlights()).filter((x) => x.track && x.date === date).sort((a, b) => (a.start || 0) - (b.start || 0));
    const out = [];
    let k = 0;
    // Sporene hentes parallelt, og analysene får pauser imellom, så siden svarer mens de regnes ut
    const owns = await mapPool(list, 6, (o) => Store.getTrack(o.id).catch(() => null));
    for (const [i, o] of list.entries()) {
      const t2 = owns[i]; if (!t2) continue;
      await breathe();
      let a2;
      try { a2 = Analysis.analyze(Parsers.parse(t2.name, t2.text), { altSource: o.altSource, baroOffset: o.baroOffset, light: true, circling }); } catch { continue; }
      if (!a2.hasTime) continue;
      const me = isMine(o);
      out.push({ f: o, me, name: me ? 'Meg' : (o.pilot?.name || 'Ukjent pilot'), href: pilotHrefOf(o), color: me ? ME_COLOR : COMP_COLORS[k++ % COMP_COLORS.length],
        points: a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1), an: a2, on: true });
    }
    // Klubbpiloter fra kilden samme dag, med lagret spor (bare synlig for den som hentet dem)
    let ext = [];
    try { ext = (await Store.ext.flights({ date })).flights.filter((x) => x.trackSaved); } catch { /* ingen klubbdata */ }
    ext = ext.filter((x) => !list.some((o) => String(o.extRef?.tripId) === x.tripId));
    // Klubbsporene i samlede forespørsler (20 i hver, tre om gangen) i stedet for ett og ett
    const kmls = new Map(), batches = [];
    for (let i = 0; i < ext.length; i += EXT_BATCH) batches.push(ext.slice(i, i + EXT_BATCH).map((x) => x.tripId));
    await mapPool(batches, 3, async (ids) => { try { for (const [id, t] of await Store.ext.tracks(ids)) kmls.set(id, t); } catch { /* vises uten disse */ } });
    for (const x of ext) {
      const kml = kmls.get(x.tripId); if (!kml) continue;
      await breathe();
      let a2;
      try { a2 = Analysis.analyze(Parsers.parse(x.tripId + '.kml', kml), { light: true, circling }); } catch { continue; }
      if (!a2.hasTime) continue;
      const points = a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1);
      const site = points.length ? nearest(LAUNCHES, points[0], 1500) : null;
      out.push({ f: { id: 'x-' + x.tripId, date, siteId: site ? site.site : null, launchName: x.takeoff || '', startId: x.startId, landingName: '', duration: x.durationSec, gliderInFile: x.glider, pilot: { name: x.pilot }, ext: true, url: x.url, stats: { score: { km: x.distanceKm || 0 } } },
        me: false, name: x.pilot, href: pilotHrefOf(x), club: x.club, color: COMP_COLORS[k++ % COMP_COLORS.length], points, an: a2, on: true });
    }
    // Samme flytur både i loggen og hos kilden (ofte under ulike navn) tegnes bare én gang. Turen i loggen står først og beholdes.
    const uniq = Peers.uniqueFlights(out, (c) => c.points);
    let n = 0;
    uniq.forEach((c) => { if (!c.me) c.color = COMP_COLORS[n++ % COMP_COLORS.length]; });
    return uniq;
  }

  // Dager med spor: egne og delte turer, og klubbspor fra kilden. Brukes til kalenderen og ← →.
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
    return `<div class="cal-head"><button class="btn sm ghost" data-cal="-1" title="Forrige måned" aria-label="Forrige måned">‹</button><b>${name}</b><button class="btn sm ghost" data-cal="1" title="Neste måned" aria-label="Neste måned">›</button></div>
      <div class="cal-grid">${['ma', 'ti', 'on', 'to', 'fr', 'lø', 'sø'].map((x) => `<i>${x}</i>`).join('')}${cells.join('')}</div>
      <div class="cal-foot muted small"><span class="dot mine"></span>egne turer <span class="dot club"></span>klubbturer · ${nOf(inMonth, 'dag', 'dager')} med turer
        <button class="btn sm ghost" data-calj="-1" title="Forrige måned med turer" aria-label="Forrige måned med turer">«</button><button class="btn sm ghost" data-calj="1" title="Neste måned med turer" aria-label="Neste måned med turer">»</button></div>`;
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
    const show = (on) => { pop.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) draw(); };
    btn.onclick = () => show(pop.hidden);
    const close = (e) => { if (!pop.hidden && !pop.contains(e.target) && e.target !== btn) show(false); };
    document.addEventListener('click', close, true); cleanup.push(() => document.removeEventListener('click', close, true));
  }

  // mode.debrief: gjennomgangen for gruppa (#/debrief/dato, bare Admin). Samme kart, 3D og utvalg som dagsvisningen, med
  // stegene og rådene fra js/groupdebrief.js under.
  // mode.compare: egne turer fra ulike dager (#/sammenlign, pageCompare), med tiden regnet fra avgangen på hver tur.
  // Da er det ingen dato, ingen dagsnavigering og ikke noe utvalg. Overskriften og velgeren kommer fra pageCompare.
  async function pageDay(date, site, mode = {}) {
    const deb = !!mode.debrief, base = deb ? 'debrief' : 'dag', cmp = mode.compare || null;
    const stale = pageToken();
    const act = cmp ? null : await activityDays();
    if (stale()) return;
    const days = act ? act.days : [];
    // Tiden i avspillingen: klokka, eller tid siden avgang når turene sammenlignes
    const clk = cmp ? sinceStart : fmtClockS, clkShort = cmp ? sinceStartShort : fmtClock;
    if (!date && !cmp) {
      // Den siste dagen med spor, ellers i dag (klubbpilotene kan ha fløyet)
      date = days[days.length - 1] || new Date().toISOString().slice(0, 10);
      location.replace(`#/dag/${date}`); return;
    }
    load3D().catch(() => {}); // hentes mens sporene analyseres. Feiler det, sier build3d fra.
    let tracks = cmp ? cmp.tracks : await dayTracks(date, { circling: deb });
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
      a.list.forEach((c) => { const k = c.f.siteId ? siteName(c.f.siteId) : startLabel(c.f.launchName) || ''; if (k) n[k] = (n[k] || 0) + 1; });
      a.name = Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0] || 'Ukjent sted';
    });
    areas.sort((a, b) => b.list.length - a.list.length);
    // Standard: området der du fløy, ellers det med flest turer. «Alle» viser hele landet.
    const myArea = tracks.find((c) => c.me)?.area;
    let omr = cmp ? 'alle' : hp.get('omr') || (areas.length > 1 ? myArea || areas[0].id : 'alle');
    // Fra lista over dager i Debrief: ?sted= velger området der stedet ligger
    const sted = hp.get('sted');
    if (sted && !hp.get('omr')) { const a = areas.find((x) => x.list.some((c) => (c.f.siteId ? siteName(c.f.siteId) : startLabel(c.f.launchName) || '') === sted)); if (a) omr = a.id; }
    if (omr !== 'alle' && !areas.some((a) => a.id === omr)) omr = 'alle';
    if (omr !== 'alle') tracks = tracks.filter((c) => c.area === omr);
    const clubs = [...new Set(tracks.map((c) => c.club).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nb'));
    const klubb = !cmp && clubs.includes(hp.get('klubb')) ? hp.get('klubb') : '';
    if (klubb) tracks = tracks.filter((c) => c.club === klubb);
    const names = [...new Set(tracks.map((c) => c.name))].sort((a, b) => (a === 'Meg' ? -1 : b === 'Meg' ? 1 : a.localeCompare(b, 'nb')));
    const pilot = !cmp && names.includes(hp.get('pilot')) ? hp.get('pilot') : '';
    if (pilot) tracks = tracks.filter((c) => c.name === pilot);
    const sites = [...new Set(tracks.map((c) => c.f.siteId).filter(Boolean))];
    if (site) tracks = tracks.filter((c) => c.f.siteId === site);
    const keep = new URLSearchParams([['klubb', klubb], ['pilot', pilot]].filter(([, v]) => v)).toString();
    const dayHref = (d) => `#/${base}/${d}${keep ? '?' + keep : ''}`;
    const di = days.indexOf(date);
    const prev = days[di - 1], next = days[di + 1];
    const opt = (v, label, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(label)}</option>`;
    // Øverst: forrige dag, kalenderen og neste dag på én linje. Utvalget (flysted, område, klubb, pilot, dato og samlinger)
    // står i «Utvalg», som er åpent på PC og lukket på mobil, med antall valg som er i bruk.
    const used = [site, omr && omr !== 'alle', klubb, pilot].filter(Boolean).length;
    const nav = deb ? '<div class="daynav"><a class="btn" href="#/debrief">← Alle dager</a></div>' : `<div class="daynav">
        ${prev ? `<a class="btn" href="${dayHref(prev)}" title="Forrige dag med turer: ${fmtDate(prev)}" aria-label="Forrige dag med turer, ${fmtDate(prev)}">← <span class="dlong">${fmtDate(prev)}</span><span class="dshort">Forrige</span></a>` : ''}
        <span class="calwrap"><button class="btn" id="dcal" title="Kalender med dagene det er fløyet" aria-expanded="false" aria-controls="dcalpop">📅 Kalender</button><div class="calpop card" id="dcalpop" hidden></div></span>
        ${next ? `<a class="btn" href="${dayHref(next)}" title="Neste dag med turer: ${fmtDate(next)}" aria-label="Neste dag med turer, ${fmtDate(next)}"><span class="dlong">${fmtDate(next)}</span><span class="dshort">Neste</span> →</a>` : ''}</div>`;
    const filters = `<details class="dayfilt" id="dfilt"${used || !matchMedia('(max-width: 600px)').matches ? ' open' : ''}><summary>Utvalg${used ? ` <span class="badge">${used}</span>` : ''}</summary><div class="actions">
        <select id="dsite" aria-label="Flysted"><option value="">Alle flysteder</option>${sites.map((s) => `<option value="${esc(s)}" ${s === site ? 'selected' : ''}>${esc(siteName(s))}</option>`).join('')}</select>
        ${areas.length > 1 ? `<select id="darea" title="Turer som tok av innen 40 km fra hverandre">${opt('alle', 'Alle områder', omr)}${areas.map((a) => opt(a.id, `${a.name} (${a.list.length})`, omr)).join('')}</select>` : ''}
        ${clubs.length ? `<select id="dclub" aria-label="Klubb">${opt('', 'Alle klubber', klubb)}${clubs.map((c) => opt(c, c, klubb)).join('')}</select>` : ''}
        ${areas.length || clubs.length ? `<select id="dpilot" aria-label="Pilot">${opt('', 'Alle piloter', pilot)}${names.map((n) => opt(n, n, pilot)).join('')}</select>` : ''}
        ${deb ? '' : `<input type="date" id="ddate" value="${date}" max="${new Date().toISOString().slice(0, 10)}" title="Gå til dato" aria-label="Gå til dato">
        ${Store.me?.admin ? `<a class="btn" href="#/debrief/${date}${omr && omr !== 'alle' ? '?omr=' + encodeURIComponent(omr) : ''}" title="Gjennomgang av dagen for hele gruppa, steg for steg">Debrief</a>` : ''}
        <a class="btn" href="#/samlinger?fra=${date}" title="Flere dager og piloter samlet, for eksempel en camp">Samlinger</a>`}</div></details>`;
    const place = omr !== 'alle' ? areas.find((a) => a.id === omr)?.name : '';
    const title = cmp ? cmp.head : `<header class="page-head"><div><div class="crumbs">${deb ? '<a href="#/debrief">Debrief</a>' : 'Dagsvisning'}</div><h1>${fmtDate(date)}${site ? ' · ' + esc(siteName(site)) : deb && place ? ' · ' + esc(place) : ''}</h1></div>${nav}</header>${filters}`;
    // Nytt utvalg: område nullstiller flysted og pilot, klubb nullstiller pilot
    const bindFilters = () => {
      const go = (o) => {
        const q = new URLSearchParams(Object.entries({ omr, klubb, pilot, ...o }).filter(([, v]) => v));
        const keepSite = !('omr' in o) && site;
        location.hash = `#/${base}/${date}${keepSite ? '/' + site : ''}${q.toString() ? '?' + q : ''}`;
      };
      const a = $('#darea'); if (a) a.onchange = () => go({ omr: a.value, pilot: '' });
      const c = $('#dclub'); if (c) c.onchange = () => go({ klubb: c.value, pilot: '' });
      const pl = $('#dpilot'); if (pl) pl.onchange = () => go({ pilot: pl.value });
      const s = $('#dsite'); if (s) s.onchange = () => { const q = new URLSearchParams([['omr', omr], ['klubb', klubb], ['pilot', pilot]].filter(([, v]) => v)).toString(); location.hash = `#/${base}/${date}${s.value ? '/' + s.value : ''}${q ? '?' + q : ''}`; };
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
    const kpiHtml = `
      <section class="kpis">
        ${kpi('Piloter', num(pilots.size), `${nOf(tracks.length, 'tur', 'turer')} med spor`)}
        ${kpi('Lengste XC', num(xcOf(bx), 1) + ' km', esc(bx.name))}
        ${kpi('Lengste tur', fmtDur(durOf(bd)), esc(bd.name))}
        ${kpi('Høyest', num(ba.an.maxAlt) + ' moh', esc(ba.name))}
      </section>
`;
    const tableHtml = `      <section class="card flush">
        <table class="tbl daytbl rows"><thead><tr><th>${cbx('id="dall" aria-label="Vis alle pilotene" checked')}</th><th>Pilot</th><th>Vinge</th><th>Flysted</th><th>I lufta</th><th class="r">Tid</th><th class="r">XC</th><th class="r">Maks</th><th></th></tr></thead><tbody>
        ${tracks.map((c, i) => `<tr><td data-m="v">${cbx(`data-d="${i}" aria-label="Vis ${esc(c.name)}" checked`)}</td>
          <td data-m="a"><span class="sw" style="--c:${c.color}"></span> <b>${nameLink(c.href, esc(c.name))}</b>${c.club ? ` <span class="muted small">${esc(c.club)}</span>` : ''}</td>
          <td>${esc((wingById(c.f.wingId) || {}).name || c.f.gliderInFile || '–')}</td>
          <td>${nameLink(flightSiteHref(c.f), esc(c.f.siteId ? siteName(c.f.siteId) : startLabel(c.f.launchName)))}${c.f.landingName ? ' → ' + esc(c.f.landingName) : ''}</td>
          <td>${fmtClock(c.points[0].t)}–${fmtClock(c.points[c.points.length - 1].t)}</td>
          <td class="r" data-m="b">${fmtDur(durOf(c))}</td>${xcOf(c) ? `<td class="r" data-l="XC">${num(xcOf(c), 1)} km</td>` : '<td class="r m-hide">–</td>'}<td class="r" data-l="Maks">${num(c.an.maxAlt)} m</td>
          <td data-m="end" data-go><a href="#/tur/${c.f.id}">Åpne</a></td></tr>`).join('')}
        </tbody></table></section>
`;
    const vizHtml = `      <section class="card flush viz">
        <div class="viz-tabs"><button class="tab active" data-v="3d" aria-pressed="true">3D</button><button class="tab" data-v="map" aria-pressed="false">Kart</button>
          <span class="sp"></span>${VIZ_OPTS_BTN}<div class="viz-opts" id="vizopts">
          <select id="follow" title="Kameraet og kartet følger valgt pilot under avspilling"><option value="">Fritt kamera</option>${tracks.map((c) => `<option value="${c.f.id}">Følg ${esc(c.name)}</option>`).join('')}</select>
          <label class="chk" title="Når kameraet følger en pilot, går det sakte rundt piloten under avspilling"><input type="checkbox" id="orbit3" checked> Sving</label>
          <label class="chk" title="Navnelapper på pilotene i 3D"><input type="checkbox" id="names3" checked> Navn</label>
          <label class="chk" title="Stedsnavn i 3D (der tjenesten for stedsnavn dekker)"><input type="checkbox" id="places3" checked> Steder</label>
          <label class="chk" title="${esc(AS_NOTE)}"><input type="checkbox" id="asp"> Luftrom</label>
          <select id="exag" aria-label="Overdriv høyden"><option value="1">Høyde 1×</option><option value="1.5">1,5×</option><option value="2">2×</option></select>
          <select id="tex" aria-label="Kartlag i 3D"><option value="sat">Flyfoto</option><option value="topo">Topokart</option></select>
          <button class="btn sm" id="reset3d">Nullstill</button></div></div>
        <p class="muted small viz-note" id="area3d" hidden></p>
        <div class="viz-body"><div id="v3d" class="v3d"></div><div id="map" class="map" hidden></div>
          <div class="live-stack"><div class="live" id="live"></div><div class="live-others" id="liveo"></div></div></div>
        <div class="player">
          <div class="player-ctl"><button class="btn sm" id="play" aria-label="Spill av eller pause">▶</button>
            <select id="spd" aria-label="Fart på avspillingen"><option value="20">20×</option><option value="60" selected>60×</option><option value="150">150×</option><option value="400">400×</option><option value="1000">1000×</option></select></div>
          <canvas id="baro" class="baro"></canvas>
        </div>
        ${deb ? '<div class="gstep" id="gstep" hidden><button class="btn sm" id="gprev" aria-label="Forrige steg">◀</button><button class="gstep-t" id="gcur" type="button"></button><button class="btn sm" id="gnext" aria-label="Neste steg">▶</button></div>' : ''}
        <p class="muted small pad2">${DAY_NOTE}</p>
      </section>`;
    view.innerHTML = title + (cmp ? compareTable(tracks) + vizHtml.replace(DAY_NOTE, CMP_NOTE) : deb ? vizHtml + `<section class="card gdeb" id="gdeb"><h2>Gjennomgang steg for steg</h2><p class="muted" role="status">Lager gjennomgangen …</p></section>
      <section class="card gadv" id="gadv" hidden></section>` + tableHtml : kpiHtml + tableHtml + vizHtml);
    if (cmp) { cmp.bind(); compareWx(tracks); } else { bindDayNav(date, act); bindFilters(); }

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
    const baro = Charts.panels($('#baro'), clock, defs(), { onHover: (i) => setIdx(i), fmtT: cmp ? sinceStartShort : undefined });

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
      const state = (c) => (cmp ? `landet etter ${fmtDur(c.points[c.points.length - 1].t / 1000)}` : groundState(c.points, t));
      $('#live').innerHTML = `<div><b>${clk(t)}</b><span>${cmp ? 'etter avgang' : 'klokke'}</span></div><div><b>${air.length} av ${rows.length}</b><span>i lufta</span></div>`;
      const fw = $('#follow').value;
      if (map && fw) { const r = rows.find((x) => x.c.f.id === fw); if (r && r.q) keepInView(map, [r.q.lat, r.q.lon]); }
      $('#liveo').innerHTML = liveOthersHtml([...air, ...rows.filter((r) => !r.q)].map(({ c, q }) => ({ c, q,
        info: q ? `<span>${num(q.alt)} m</span>${aglSpan(v3d, q)}<span class="${q.vario > 0 ? 'up' : 'dn'}">${q.vario != null ? signed(q.vario, 1) + ' m/s' : ''}</span><span class="far">${km(Analysis.dist(c.points[0], q))} fra start</span>` : `<span class="muted">${state(c)}</span>` })), fw, t);
      if (gd) debriefAt(t);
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
      const [airspace, ok] = await Promise.all([airspaceFor(bboxOf(shown.flatMap((c) => c.points.filter((_, i) => i % 50 === 0)))), ready3d(ac.signal, build3d)]);
      if (ac.signal.aborted || !ok) return;
      const ow = await wings3d(shown.map((c) => ({ wing: wing3d(c.f), fallback: { c: [c.color, '#12354A'], u: '#ffffff' } })));
      if (ac.signal.aborted) return;
      const v = await View3D.create($('#v3d'), clockFor(shown), { signal: ac.signal, lite: LITE3D, texture: $('#tex').value, airspace, airspaceOn: $('#asp').checked, hideMain: true, others: shown.map((c, i) => ({ id: c.f.id, name: c.name, color: c.color, points: c.points, wing: ow[i] })) });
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
          .bindTooltip(esc(c.name), { permanent: true, direction: 'right', className: 'maplbl' }).addTo(map);
      });
      const asLayer = L.layerGroup();
      airspaceFor(bboxOf(on().flatMap((c) => c.points.filter((_, i) => i % 50 === 0)))).then((fs) => airspaceLayer(fs).addTo(asLayer));
      L.control.layers({ [TOPO_LABEL]: topo, [SAT_LABEL]: sat }, { Luftrom: asLayer }).addTo(map);
      gmarks = null;
      if (gd) debriefMarks();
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
      label: () => clkShort(clockPts[cur].t),
      seek: (fr) => setIdx(fr * (clockPts.length - 1)),
    }));
    $('#liveo').addEventListener('click', (e) => {
      const d = e.target.closest('[data-follow]'); if (!d) return;
      if (d.dataset.jump) { followPilot(d.dataset.follow, +d.dataset.jump); return; }
      followPilot($('#follow').value === d.dataset.follow ? '' : d.dataset.follow);
    });
    $$('.viz-tabs [data-v]').forEach((b) => b.onclick = () => {
      press($$('.viz-tabs [data-v]'), (x) => x === b, 'active');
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

    // ----- Debrief for gruppa (js/groupdebrief.js) -----
    // Hvert steg og hvert råd flytter klokka, kameraet i 3D og kartet til stedet og øyeblikket, og stedet vises som en søyle
    // i 3D og et nummer på kartet. Under avspilling markeres steget man er i.
    var gd = null, gsel = -1, gnow = -2, gmarks = null; // var: setIdx og buildMapDay over bruker dem
    if (deb) startDebrief();
    async function startDebrief() {
      const box = $('#gdeb'), adv = $('#gadv');
      const who = (c) => (c.me ? Store.me?.name || 'Meg' : c.name);
      const list = tracks.map((c) => ({ id: c.f.id, name: who(c), points: c.points, thermals: c.an?.thermals || [] }));
      // Luftrommet (samme tjeneste som ellers i appen) kan forklare at noen gikk ut av termikken like under en grense
      let zones = null;
      try {
        const b = bboxOf(tracks.flatMap((c) => c.points.filter((_, i) => i % 50 === 0)));
        zones = (await Store.airspace([b[1] - 0.05, b[0] - 0.05, b[3] + 0.05, b[2] + 0.05])).zones || null;
      } catch { /* uten luftrom */ }
      if (stale() || !box.isConnected) return;
      await new Promise((r) => setTimeout(r, 0)); // la siden tegne før utregningen
      try { gd = GroupDebrief.build(list, { zones, airspace: window.Airspace, tz: TZ }); } catch (e) { console.error(e); box.innerHTML = '<h2>Gjennomgang steg for steg</h2><p class="alert">Gjennomgangen kunne ikke regnes ut for denne dagen.</p>'; return; }
      if (!gd.steps.length) { box.innerHTML = '<h2>Gjennomgang steg for steg</h2><p>Trenger minst to piloter med spor i utvalget. Velg et annet område eller en annen dag.</p>'; gd = null; return; }
      const nTh = gd.clusters.length;
      box.innerHTML = `<div class="card-head flushhead"><h2>Gjennomgang steg for steg</h2><span class="sp"></span><span class="muted small">${nOf(gd.pilots.length, 'pilot', 'piloter')} · ${nOf(nTh, 'felles termikk', 'felles termikker')}</span></div>
        ${nTh ? '' : '<p class="muted">Ingen felles termikk: pilotene var ikke i samme boble samtidig, eller sporene er for grove til å se det.</p>'}
        <ol class="gsteps">${gd.steps.map((st, i) => `<li class="gst gst-${st.kind}${st.warn ? ' warn' : ''}" data-step="${i}">
          <button type="button" class="gst-h" data-go="${i}" title="Vis i 3D og på kartet"><span class="gno">${i + 1}</span><span class="gst-tt">${esc(st.title)}</span><span class="gst-go" aria-hidden="true">▶</span></button>
          ${st.lines.map((l) => `<p>${esc(l)}</p>`).join('')}
          ${st.rows ? `<div class="hscroll"><table class="tbl small gtbl2"><thead><tr><th>Pilot</th><th>Inn</th><th class="r">Høyde</th><th class="r">Stig</th><th>Retning</th><th class="r">Radius</th><th></th></tr></thead><tbody>
            ${st.rows.map((r) => `<tr${r.opposite ? ' class="opp"' : ''}><td><b>${esc(r.name)}</b></td><td>${fmtClock(r.enter)}</td><td class="r">${num(r.enterAlt)}–${num(r.top)} m</td><td class="r">${num(r.avg, 1)} m/s</td>
              <td>${esc(r.dir)}${r.opposite ? ' ⚠' : ''}</td><td class="r">${r.radius ? num(r.radius) + ' m' : '–'}</td><td><button type="button" class="link small" data-fp="${esc(r.id)}" data-ft="${r.enter}">Følg</button></td></tr>`).join('')}</tbody></table></div>` : ''}</li>`).join('')}</ol>
        <p class="muted small">Felles termikk: to eller flere piloter i samme boble samtidig (innen ${GroupDebrief.NEAR_H + 150} m i minst 20 sekunder). Retningen sammenlignes når pilotene var innen ${GroupDebrief.NEAR_H} m og ${GroupDebrief.NEAR_V} m i høyde.
          Sporene viser ikke vikeplikt, hva pilotene så eller hvorfor de valgte som de gjorde, så dette er et utgangspunkt for praten, ikke en fasit.</p>`;
      const rows = gd.pilots.map((p) => ({ p, l: gd.advice.get(p.id) || [] })).filter((x) => x.l.length);
      adv.hidden = false;
      adv.innerHTML = `<h2>Råd per pilot</h2>
        ${rows.length ? `<div class="gpils">${rows.map(({ p, l }) => `<div class="gpil"><h3>${esc(p.name)}</h3>${l.map((x, k) => `<div class="insight ${x.tone}"><div class="ins-title">${esc(x.title)}</div><div class="ins-text">${esc(x.text)}</div>
          <button type="button" class="link small" data-adv="${esc(p.id)}" data-k="${k}">Vis øyeblikket i 3D</button></div>`).join('')}</div>`).join('')}</div>` : '<p class="muted">Ingen råd ut fra sporene denne dagen.</p>'}
        <p class="muted small">Ett til tre forslag per pilot, ut fra det sporene viser: først retningen i bobla, så stigningen og når pilotene gikk ut, og noe som gikk bra.</p>`;
      const show = () => $('.viz').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      box.addEventListener('click', (e) => {
        const g = e.target.closest('[data-go]'); if (g) { goStep(+g.dataset.go); show(); return; }
        const fp = e.target.closest('[data-fp]'); if (fp) { followPilot(fp.dataset.fp, +fp.dataset.ft); markStep(+fp.closest('[data-step]').dataset.step); show(); }
      });
      adv.addEventListener('click', (e) => {
        const b = e.target.closest('[data-adv]'); if (!b) return;
        const x = (gd.advice.get(b.dataset.adv) || [])[+b.dataset.k]; if (!x) return;
        const k = gd.steps.findIndex((st) => st.kind === 'termikk' && st.cluster === x.cluster);
        followPilot(x.id, x.t);
        v3d?.setSpot(k >= 0 ? gd.steps[k] : null);
        if (k >= 0) markStep(k);
        show();
      });
      $('#gstep').hidden = false;
      $('#gprev').onclick = () => goStep(Math.max(0, (gsel >= 0 ? gsel : Math.max(0, gnow)) - 1));
      $('#gnext').onclick = () => goStep(Math.min(gd.steps.length - 1, (gsel >= 0 ? gsel : gnow) + 1));
      $('#gcur').onclick = () => goStep(gsel >= 0 ? gsel : Math.max(0, gnow));
      if (map) debriefMarks();
      debriefAt(clockPts[cur].t);
      markStep(-1);
    }
    function goStep(i) {
      if (!gd || i < 0 || i >= gd.steps.length) return;
      const st = gd.steps[i];
      $('#follow').value = ''; v3d?.setFollow('');
      setIdx(firstIdxAt(clockPts, st.t));
      v3d?.focusAt(st.lat, st.lon, st.alt);
      v3d?.setSpot(st.kind === 'termikk' ? st : null);
      if (map && !$('#map').hidden) map.setView([st.lat, st.lon], Math.max(map.getZoom(), 13));
      markStep(i);
    }
    // Steget som er valgt: uthevet i lista, og navnet i linja under avspillingen (også i fullskjerm)
    function markStep(i) {
      gsel = i;
      $$('#gdeb .gst').forEach((li) => { const on = +li.dataset.step === i; li.classList.toggle('on', on); if (on) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
      const k = i >= 0 ? i : Math.max(0, gnow), st = gd.steps[k];
      $('#gcur').textContent = `${k + 1}/${gd.steps.length} · ${st.title}`;
    }
    // Under avspilling: steget klokka er i
    function debriefAt(t) {
      const k = GroupDebrief.stepAt(gd.steps, t);
      if (k === gnow) return;
      gnow = k;
      $$('#gdeb .gst').forEach((li) => li.classList.toggle('now', +li.dataset.step === k));
      if (playing && k >= 0) { gsel = -1; markStep(-1); if (gd.steps[k].kind === 'termikk') v3d?.setSpot(gd.steps[k]); }
    }
    // Nummer på kartet for hver felles termikk. Trykk for å gå dit.
    function debriefMarks() {
      gmarks?.remove();
      gmarks = L.layerGroup().addTo(map);
      gd.steps.forEach((st, i) => {
        if (st.kind !== 'termikk') return;
        L.circleMarker([st.lat, st.lon], { radius: 11, color: st.warn ? '#f5a524' : '#C8F238', weight: 3, fillColor: '#12354A', fillOpacity: 0.55 })
          .bindTooltip(String(i + 1), { permanent: true, direction: 'center', className: 'gmark' }).on('click', () => goStep(i)).addTo(gmarks);
      });
    }
  }
  function bindDayNav(date, act) {
    if (act) bindCalendar(date, act);
    const s = $('#dsite'); if (s) s.onchange = () => { location.hash = `#/dag/${date}${s.value ? '/' + s.value : ''}`; };
    const d = $('#ddate'); if (d) d.onchange = () => { if (/^\d{4}-\d\d-\d\d$/.test(d.value)) location.hash = `#/dag/${d.value}`; };
  }

  // ---------- Sammenlign egne turer ----------
  // To til seks av dine egne turer med spor, gjerne fra samme sted på ulike dager, i samme 3D, kart og høydegraf, med
  // nøkkeltallene side om side. #/sammenlign?t=<id>,<id>…&sted=<flysted>. Tiden regnes fra avgangen på hver tur, så
  // turene starter samtidig i avspillingen. Kart, 3D og graf er dagsvisningen (pageDay med mode.compare). Bare dine egne
  // turer (isMine), og ingenting lagres.
  const CMP_MAX = 6, CMP_LIST = 60;
  const DAY_NOTE = 'Klokka går fra første start til siste landing. Lista til høyre er sortert etter høyde. Dra i grafen for å hoppe i tid.';
  const CMP_NOTE = 'Tiden regnes fra avgangen på hver tur, så turene starter samtidig. Lista til høyre er sortert etter høyde. Dra i grafen for å hoppe i tid.';
  const hms = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]; };
  const p2 = (n) => String(n).padStart(2, '0');
  const sinceStart = (ms) => { const [h, m, x] = hms(ms); return `${h}:${p2(m)}:${p2(x)}`; };
  const sinceStartShort = (ms) => { const [h, m] = hms(ms); return `${h}:${p2(m)}`; };
  const cmpHref = (ids, site) => '#/sammenlign?' + new URLSearchParams([['t', ids.join(',')], ['sted', site || '']].filter(([, v]) => v));
  async function pageCompare() {
    const stale = pageToken();
    const hp = new URLSearchParams(location.hash.split('?')[1] || '');
    const mine = sortFlights((await Store.allFlights()).filter((f) => f.track && isMine(f) && !f.ext));
    if (stale()) return;
    const byId = new Map(mine.map((f) => [f.id, f]));
    const ids = [...new Set((hp.get('t') || '').split(',').filter((id) => byId.has(id)))].slice(0, CMP_MAX);
    const site = hp.has('sted') ? hp.get('sted') : byId.get(ids[0])?.siteId || '';
    const here = site ? mine.filter((f) => f.siteId === site) : mine;
    // Med bare én tur valgt (fra tursiden) eller ingen (fra flystedet): de nyeste fra samme sted, til sammen tre
    if (ids.length < 2) {
      for (const f of here) { if (ids.length >= 3) break; if (!ids.includes(f.id)) ids.push(f.id); }
      if (ids.length) { history.replaceState(null, '', cmpHref(ids, site)); hashNow = location.hash; }
    }
    // Stedene der du har minst to turer med spor, med flest turer først
    const count = new Map();
    mine.forEach((f) => { if (f.siteId) count.set(f.siteId, (count.get(f.siteId) || 0) + 1); });
    const sites = [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || siteName(a[0]).localeCompare(siteName(b[0]), 'nb'));
    const shown = here.slice(0, CMP_LIST);
    ids.forEach((id) => { if (!shown.some((f) => f.id === id)) shown.push(byId.get(id)); });
    const row = (f) => `<label class="cmp-pick"><input type="checkbox" data-pick="${esc(f.id)}" ${ids.includes(f.id) ? 'checked' : ''}>
        <span>${fmtDate(f.date)}${f.start ? ' · ' + fmtClock(f.start) : ''}</span><span class="muted">${fmtDur(f.duration)}${flightKm(f) ? ' · ' + num(flightKm(f), 1) + ' km' : ''}${f.stats?.maxAlt ? ' · ' + num(f.stats.maxAlt) + ' moh' : ''}${site ? '' : ' · ' + flightTitle(f)}</span></label>`;
    const head = `<header class="page-head"><div><div class="crumbs"><a href="#/turer">Turer</a> /</div>
        <h1>Sammenlign turer${site ? ' · ' + esc(siteName(site)) : ''}</h1><div class="muted">Dine egne turer med spor, side om side</div></div>
        <div class="actions"><select id="cmpsite" aria-label="Flysted"><option value="">Alle steder</option>${sites.map(([s, n]) => `<option value="${esc(s)}" ${s === site ? 'selected' : ''}>${esc(siteName(s))} (${n})</option>`).join('')}</select>
          ${site ? `<a class="btn" href="${esc(siteHrefOf(site))}">Flystedet</a>` : ''}</div></header>
      <details class="card cmp-choose" id="cmpchoose"${ids.length < 2 ? ' open' : ''}><summary><b>Velg turer</b> <span class="muted small" id="cmpn">${nOf(ids.length, 'valgt', 'valgt')} av høyst ${CMP_MAX}</span></summary>
        ${here.length ? `<div class="cmp-list">${shown.map(row).join('')}</div>${here.length > CMP_LIST ? `<p class="muted small">De ${CMP_LIST} nyeste. Velg et flysted for å se de andre.</p>` : ''}
        <div class="actions"><button class="btn primary" id="cmpgo">Sammenlign valgte</button></div>` : '<p class="muted">Ingen turer med spor her.</p>'}</details>`;
    const bind = () => {
      const s = $('#cmpsite'); if (s) s.onchange = () => { location.hash = '#/sammenlign?sted=' + encodeURIComponent(s.value); };
      const picks = $$('[data-pick]');
      const sync = () => {
        const n = picks.filter((x) => x.checked).length;
        picks.forEach((x) => { x.disabled = !x.checked && n >= CMP_MAX; });
        $('#cmpn').textContent = `${n} valgt av høyst ${CMP_MAX}`;
        if ($('#cmpgo')) $('#cmpgo').disabled = n < 2;
      };
      picks.forEach((x) => { x.onchange = sync; }); if (picks.length) sync();
      const go = $('#cmpgo'); if (go) go.onclick = () => { location.hash = cmpHref(picks.filter((x) => x.checked).map((x) => x.dataset.pick), site); };
    };
    if (ids.length < 2) {
      view.innerHTML = head + `<section class="card"><p>Du trenger minst to egne turer med spor ${site ? 'herfra' : ''} for å sammenligne. Turer uten spor, og turer andre har delt med deg, er ikke med.</p></section>`;
      bind(); return;
    }
    view.innerHTML = head + '<p class="muted" role="status">Leser sporene …</p>';
    bind();
    const sel = ids.map((id) => byId.get(id));
    const trs = await mapPool(sel, 4, (f) => Store.getTrack(f.id).catch(() => null));
    if (stale()) return;
    const perDay = {};
    sel.forEach((f) => { perDay[f.date] = (perDay[f.date] || 0) + 1; });
    const colors = [ME_COLOR, ...COMP_COLORS], tracks = [];
    for (const [i, f] of sel.entries()) {
      if (!trs[i]) continue;
      await breathe();
      let an;
      try { an = Analysis.analyze(Parsers.parse(trs[i].name, trs[i].text), { altSource: f.altSource, baroOffset: f.baroOffset, light: true }); } catch { continue; }
      if (!an.hasTime) continue;
      const raw = an.points.slice(an.takeoffIdx, an.landingIdx + 1);
      if (raw.length < 2) continue;
      const t0 = raw[0].t;
      tracks.push({ f, me: false, name: fmtDate(f.date) + (perDay[f.date] > 1 ? ' kl. ' + fmtClock(t0) : ''), href: '#/tur/' + encodeURIComponent(f.id),
        color: colors[tracks.length % colors.length], points: raw.map((p) => ({ ...p, t: p.t - t0 })), an, t0, on: true });
    }
    if (stale()) return;
    if (tracks.length < 2) {
      view.innerHTML = head + '<section class="card"><p>Sporene til turene kunne ikke leses, så de kan ikke sammenlignes. Velg andre turer.</p></section>';
      bind(); return;
    }
    await pageDay(null, null, { compare: { tracks, head, bind } });
  }
  // Nøkkeltallene side om side. Det beste i hver kolonne er uthevet. Avkryssingen bruker samme data-d og #dall som
  // dagsvisningen, så pageDay slår turene av og på.
  function compareTable(tracks) {
    const vals = tracks.map((c) => {
      const st = c.f.stats || {}, pk = Peers.stats(c.points) || {};
      return { dur: pk.sec, km: st.score?.km || null, alt: c.an.maxAlt, above: pk.aboveStart, far: pk.maxDist, climb: st.maxClimb60 ?? null };
    });
    const best = (k) => Math.max(...vals.map((v) => v[k]).filter(Number.isFinite));
    const cell = (i, k, txt, attrs) => { const v = vals[i][k]; return `<td class="r" ${attrs}>${Number.isFinite(v) && v === best(k) && v > 0 ? `<b class="cmp-best" title="Best av turene">${txt(v)}</b>` : Number.isFinite(v) && v > 0 ? txt(v) : '–'}</td>`; };
    const oneSite = new Set(tracks.map((c) => c.f.siteId || '')).size === 1;
    // Samme vinge på alle turene: står i overskriften i stedet for i en egen kolonne
    const wingOf = (c) => (wingById(c.f.wingId) || {}).name || c.f.gliderInFile || '–';
    const oneWing = new Set(tracks.map(wingOf)).size === 1;
    const wind = (f) => (f.windMs != null || f.windFrom != null ? `${f.windMs != null ? num(f.windMs, 1) + ' m/s' : ''}${f.windFrom != null ? ' fra ' + compass(f.windFrom) : ''}` : esc(String(f.wind || '').trim()));
    return `<section class="card flush"><div class="card-head pad"><h2>Nøkkeltall</h2>${oneWing ? `<span class="muted small">Alle med ${esc(wingOf(tracks[0]))}</span>` : ''}</div><div class="hscroll">
        <table class="tbl daytbl cmptbl rows"><thead><tr><th>${cbx('id="dall" aria-label="Vis alle turene" checked')}</th><th>Tur</th>${oneWing ? '' : '<th>Vinge</th>'}<th class="r">Flytid</th><th class="r">XC</th><th class="r">Høyest</th><th class="r">Over start</th><th class="r" title="Lengst fra start">Fra start</th><th class="r" title="Beste stigning over 60 sekunder">Stig 60 s</th><th>Vind</th><th></th></tr></thead><tbody>
        ${tracks.map((c, i) => `<tr><td data-m="v">${cbx(`data-d="${i}" aria-label="Vis turen ${esc(c.name)}" checked`)}</td>
          <td data-m="a"><b class="nowrap"><span class="sw" style="--c:${c.color}"></span> ${nameLink(c.href, esc(c.name))}</b> <span class="muted small nowrap">kl. ${fmtClock(c.t0)}${c.f.siteId && !oneSite ? ' · ' + esc(siteName(c.f.siteId)) : ''}</span></td>
          ${oneWing ? '' : `<td class="nowrap">${esc(wingOf(c))}</td>`}
          ${cell(i, 'dur', fmtDur, 'data-m="b"')}${cell(i, 'km', (v) => num(v, 1) + ' km', 'data-l="XC"')}${cell(i, 'alt', (v) => num(v) + ' moh', 'data-l="Høyest"')}
          ${cell(i, 'above', (v) => num(v) + ' m', 'data-l="Over start"')}${cell(i, 'far', (v) => km(v), 'data-l="Fra start"')}${cell(i, 'climb', (v) => num(v, 1) + ' m/s', 'data-l="Stig 60 s"')}
          <td data-l="Vind" class="cmp-wind">${wind(c.f) ? `<span title="Logget av deg">${wind(c.f)}</span>` : ''}<span class="muted small" data-wx="${i}" title="Værmodellen ved avgang">…</span></td>
          <td data-m="end" data-go><a href="${c.href}">Åpne</a></td></tr>`).join('')}
        </tbody></table></div>
        <p class="muted small pad">Vinden du logget står først. Under står værmodellen ved avgang (vind 10 m og anslått skybase), samme tall som på tursiden. Det beste i hver kolonne er uthevet.</p></section>`;
  }
  // Modellværet ved avgang for hver tur, fylt inn etter hvert (samme oppslag som tursiden, Store.wx)
  async function compareWx(tracks) {
    await mapPool(tracks.map((c, i) => [c, i]), 3, async ([c, i]) => {
      const p = c.an.takeoff, box = () => $(`[data-wx="${i}"]`);
      let r = null;
      if (p && Number.isFinite(p.lat)) { try { r = await Store.wx(p.lat, p.lon, c.f.date, +fmtClock(c.t0).slice(0, 2)); } catch { /* vises uten */ } }
      const b = box(); if (!b) return;
      const x = r?.day ? r.at : null;
      b.textContent = x ? `Modell: ${x.w != null ? num(x.w, 1) + ' m/s fra ' + compass(x.d) : '–'}${x.base != null ? ', base ca. ' + num(x.base) + ' m' : ''}` : r && (r.later || r.limited) ? 'Modell: ikke ennå' : r ? 'Modell: hentes' : '';
      if (!b.textContent && !b.previousElementSibling) b.textContent = '–';
    });
  }

  // ---------- Samlinger: debrief for flere dager og piloter ----------
  // En samling er et navn og noen dager (en camp, en tur med klubben), lagret i dine innstillinger (prefs.gatherings), så
  // bare du ser den. Den viser turene du allerede kan se: dine, de som er delt med deg, og klubbpilotene du har hentet.
  // Utregningen står i js/gathering.js.
  const gatherings = () => Gathering.list(Store.LS.get('prefs', {}));
  async function saveGatherings(fn) {
    const prefs = Store.LS.get('prefs', {});
    const next = fn(Array.isArray(prefs.gatherings) ? prefs.gatherings : []).map(Gathering.clean).filter(Boolean).slice(0, Gathering.MAX_GATHERINGS);
    await Store.LS.save('prefs', { ...prefs, gatherings: next });
  }
  const gatheringForm = (g, from) => `<form class="form gform" id="gform"><div class="fgrid">
      <label class="wide">Navn<input name="gname" required maxlength="${Gathering.MAX_NAME}" value="${esc(g?.name || '')}" placeholder="For eksempel camp i juni"></label>
      <label>Fra<input type="date" name="from" required value="${esc(g?.from || from || '')}"></label>
      <label>Til<input type="date" name="to" required value="${esc(g?.to || from || '')}"></label></div>
      <div class="actions"><button class="btn primary">${g ? 'Lagre' : 'Lag samlingen'}</button>${g ? '<button type="button" class="btn danger" id="gdel">Slett samlingen</button>' : ''}</div>
      <p class="muted small">Høyst ${Gathering.MAX_DAYS} dager. Samlingen lagres bare for deg.</p></form>`;
  function bindGatheringForm(g) {
    $('#gform').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      const x = Gathering.clean({ ...(g || { id: 'g-' + Store.uid(), createdAt: Date.now() }), name: d.gname, from: d.from, to: d.to });
      if (!x) { toast(`Velg et navn og høyst ${Gathering.MAX_DAYS} dager.`); return; }
      try { await saveGatherings((l) => [...l.filter((y) => y.id !== x.id), x]); } catch (err) { toast(err.message || 'Samlingen ble ikke lagret.'); return; }
      location.hash = '#/samling/' + x.id;
    };
    const del = $('#gdel');
    if (del) del.onclick = async () => {
      if (!confirm(`Slette samlingen «${g.name}»? Turene blir liggende.`)) return;
      try { await saveGatherings((l) => l.filter((y) => y.id !== g.id)); } catch (err) { toast(err.message || 'Samlingen ble ikke slettet.'); return; }
      location.hash = '#/samlinger';
    };
  }
  const gatheringDates = (g) => (g.from === g.to ? fmtDate(g.from) : `${fmtDate(g.from)} – ${fmtDate(g.to)}`);

  // ---------- Debrief: gjennomgang for gruppa (bare Admin) ----------
  // #/debrief: dagene der minst to piloter med spor tok av fra samme sted, nyeste først, og samlingene. #/debrief/dato: dagen
  // steg for steg (pageDay med debrief). Tilgangen er Admin (eieren eller Admin i Konto). Debriefen bruker bare sporene
  // brukeren allerede kan se, og lagrer ingenting, så serveren trenger ingen egen sjekk.
  async function pageDebrief(date, site) {
    if (!Store.me?.admin) { view.innerHTML = '<header class="page-head"><h1>Debrief</h1></header><section class="card"><p>Debrief er bare for Admin.</p></section>'; return; }
    if (date && /^\d{4}-\d\d-\d\d$/.test(date)) return pageDay(date, site, { debrief: true });
    const stale = pageToken();
    const hp = new URLSearchParams(location.hash.split('?')[1] || '');
    const thisYear = new Date().getFullYear();
    const year = /^\d{4}$/.test(hp.get('aar') || '') ? +hp.get('aar') : thisYear;
    const q0 = hp.get('q') || '';
    view.innerHTML = `<header class="page-head"><div><h1>Debrief</h1><div class="muted">Gå gjennom en dag for hele gruppa, steg for steg, med kart og 3D</div></div></header>
      <section class="card" id="dblist"><p class="muted" role="status">Finner dagene der flere fløy sammen …</p></section>`;
    // Egne og delte turer, og klubbturene du har hentet, med spor. Gruppert på dato og sted (startstedet).
    const groups = new Map();
    const add = (date2, place, pilot) => {
      if (!date2 || !date2.startsWith(String(year)) || !place) return;
      const k = date2 + '|' + place;
      if (!groups.has(k)) groups.set(k, { date: date2, place, pilots: new Set() });
      groups.get(k).pilots.add(String(pilot || '').trim().toLowerCase());
    };
    for (const f of await Store.allFlights()) if (f.track) add(f.date, f.siteId ? siteName(f.siteId) : startLabel(f.launchName) || '', isMine(f) ? '\u0000me' : f.pilot?.name);
    try {
      const r = await Store.ext.flights({ from: `${year}-01-01`, to: `${year}-12-31`, all: '1', limit: 20000 });
      for (const x of r.flights) if (x.trackSaved) add(x.date, startLabel(x.takeoff) || '', x.pilot);
    } catch { /* bare egne og delte turer */ }
    if (stale()) return;
    const days = [...groups.values()].filter((g) => g.pilots.size >= 2).sort((a, b) => b.date.localeCompare(a.date) || b.pilots.size - a.pilots.size);
    const gs = gatherings();
    const box = $('#dblist');
    const years = [thisYear, thisYear - 1, thisYear - 2];
    box.outerHTML = `<section class="card"><div class="actions"><input type="search" id="dbq" value="${esc(q0)}" placeholder="Søk på sted" aria-label="Søk på sted">
        <select id="dby" aria-label="År">${years.map((y) => `<option value="${y}" ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>
        <span class="muted small" id="dbn"></span></div></section>
      <section class="card flush"><div id="dbtable"></div>
        <p class="muted small pad" id="dbnone" hidden>Ingen dager med minst to piloter fra samme sted${q0 ? ' som passer med søket' : ''}.</p></section>
      <section class="card"><div class="card-head flushhead"><h2>Samlinger</h2><span class="sp"></span><a class="btn sm" href="#/samlinger">Ny samling</a></div>
        <p class="muted">Flere dager med flere piloter samlet, for eksempel en camp. Du får tabeller over pilotene og dagene, og termikken fra alle.</p>
        ${gs.length ? `<ul class="plain">${gs.map((g) => `<li><a href="#/samling/${esc(g.id)}">${esc(g.name)}</a> <span class="muted small">${gatheringDates(g)}</span></li>`).join('')}</ul>` : ''}</section>`;
    const draw = () => {
      const q = ($('#dbq').value || '').trim().toLowerCase();
      const shown = q ? days.filter((d) => d.place.toLowerCase().includes(q)) : days;
      // Hele tabellen tegnes på nytt: rader alene blir ikke til rader når HTML-en renses (Trusted Types)
      $('#dbtable').innerHTML = shown.length ? `<table class="tbl rows dbtbl"><thead><tr><th>Dato</th><th>Sted</th><th class="r">Piloter</th><th></th></tr></thead><tbody id="dbrows">${shown.slice(0, 300).map((d) => { const href = `#/debrief/${d.date}?sted=${encodeURIComponent(d.place)}`;
        return `<tr><td data-m="a" data-go><a href="${href}">${fmtDate(d.date)}</a></td><td data-l="Sted">${esc(d.place)}</td><td class="r" data-m="b">${nOf(d.pilots.size, 'pilot', 'piloter')}</td><td data-m="end"><a href="${href}">Debrief</a></td></tr>`; }).join('')}</tbody></table>` : '';
      $('#dbnone').hidden = shown.length > 0;
      $('#dbn').textContent = nOf(shown.length, 'dag', 'dager');
    };
    draw();
    const go = () => { const p = new URLSearchParams([['aar', $('#dby').value], ['q', $('#dbq').value.trim()]].filter(([k, v]) => v && !(k === 'aar' && +v === thisYear))); history.replaceState(null, '', '#/debrief' + (p.toString() ? '?' + p : '')); };
    $('#dbq').oninput = () => { draw(); go(); };
    $('#dby').onchange = () => { go(); route(); };
  }

  async function pageGatherings() {
    const from = new URLSearchParams(location.hash.split('?')[1] || '').get('fra');
    const list = gatherings();
    view.innerHTML = `<header class="page-head"><div><div class="crumbs"><a href="#/dag">Dagsvisning</a></div><h1>Samlinger</h1></div></header>
      <section class="card"><p>En samling viser flere dager med flere piloter samlet: en camp, en tur med klubben eller en helg i bakken. Du får
        tabeller over pilotene og dagene, og ett kart med termikken fra alle. Bare du ser samlingene, og de viser bare turer du allerede kan se:
        dine, de som er delt med deg, og klubbpilotene du har hentet.</p></section>
      ${list.length ? `<section class="card flush"><table class="tbl rows"><thead><tr><th>Samling</th><th>Dager</th><th class="r">Lengde</th></tr></thead><tbody>
        ${list.map((g) => `<tr><td data-m="a" data-go><a href="#/samling/${esc(g.id)}">${esc(g.name)}</a></td><td data-l="Dager">${gatheringDates(g)}</td><td class="r" data-m="b">${nOf(Gathering.days(g), 'dag', 'dager')}</td></tr>`).join('')}
        </tbody></table></section>` : ''}
      <section class="card"><h2>Ny samling</h2>${gatheringForm(null, from)}</section>`;
    bindGatheringForm(null);
  }

  async function pageGathering(id) {
    const stale = pageToken();
    const g = gatherings().find((x) => x.id === id);
    if (!g) { view.innerHTML = '<header class="page-head"><h1>Fant ikke samlingen</h1></header><section class="card"><p>Den kan være slettet.</p><a class="btn primary" href="#/samlinger">Til samlingene</a></section>'; return; }
    const head = (extra = '') => `<header class="page-head"><div><div class="crumbs"><a href="#/samlinger">Samlinger</a></div><h1>${esc(g.name)}</h1>
      <div class="muted">${gatheringDates(g)}</div></div>${extra}</header>`;
    view.innerHTML = head() + '<section class="card"><p class="muted" id="gprog" role="status">Henter dagene …</p></section>';
    const act = await activityDays();
    if (stale()) return;
    const ds = Gathering.daysWith(g, act.days);
    // Sporene hentes og analyseres én dag om gangen. Bare sammendraget tas vare på, så minnet holder også for mange piloter.
    const flights = [];
    for (const [i, date] of ds.entries()) {
      const p = $('#gprog'); if (p) p.textContent = `Analyserer ${fmtDate(date)} (dag ${i + 1} av ${ds.length}) …`;
      let tracks = [];
      try { tracks = await dayTracks(date, { circling: true }); } catch { /* dagen vises uten disse */ }
      if (stale()) return;
      const today = [];
      for (const c of tracks) {
        const p0 = c.points[0]; if (!p0) continue;
        today.push({ id: c.f.id, date, name: c.name, me: c.me, club: c.club || (c.me ? Store.me?.clubShort || '' : ''), lat: p0.lat, lon: p0.lon, t0: p0.t, t1: c.points[c.points.length - 1].t,
          sec: (c.points[c.points.length - 1].t - p0.t) / 1000, xcKm: c.f.stats?.score?.km || 0, maxAlt: c.an.maxAlt, glide: c.an.avgGlideRatio,
          site: c.f.siteId ? siteName(c.f.siteId) : startLabel(c.f.launchName) || '',
          thermals: c.an.thermals.map((t) => ({ lat: t.lat, lon: t.lon, avg: t.avg, gain: t.gain, duration: t.duration, top: t.endAlt, best30: t.best30 })) });
      }
      flights.push(...Gathering.dedupe(today));
    }
    // Område: som i dagsvisningen, turer som tok av innen 40 km fra hverandre. Standard er der du fløy, ellers det største.
    const hp = new URLSearchParams(location.hash.split('?')[1] || '');
    const areas = Gathering.areas(flights);
    areas.forEach((a) => { const n = {}; a.list.forEach((x) => { if (x.site) n[x.site] = (n[x.site] || 0) + 1; }); a.name = Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0] || 'Ukjent sted'; });
    let omr = hp.get('omr') || (areas.length > 1 ? (areas.find((a) => a.list.some((x) => x.me)) || areas[0]).id : 'alle');
    if (omr !== 'alle' && !areas.some((a) => a.id === omr)) omr = 'alle';
    const shown = omr === 'alle' ? flights : areas.find((a) => a.id === omr).list;
    const opt = (v, label) => `<option value="${esc(v)}" ${v === omr ? 'selected' : ''}>${esc(label)}</option>`;
    const filt = areas.length > 1 ? `<div class="actions"><select id="garea" title="Turer som tok av innen 40 km fra hverandre">${opt('alle', 'Alle områder')}${areas.map((a) => opt(a.id, `${a.name} (${a.list.length})`)).join('')}</select></div>` : '';
    const edit = `<details class="hn-fold"><summary><h2>Endre samlingen</h2></summary>${gatheringForm(g)}</details>`;
    const notes = `<section class="card"><h2>Notater fra debriefen</h2>
      <textarea id="gnotes" rows="5" maxlength="${Gathering.MAX_NOTES}" aria-label="Notater fra debriefen" placeholder="Hva lærte gruppa, hva gikk bra, hva gjør vi annerledes neste gang …">${esc(g.notes || '')}</textarea>
      <div class="actions"><button class="btn" id="gsave">Lagre notatet</button><span class="muted small">Bare du ser notatet.</span></div></section>`;
    if (!shown.length) {
      view.innerHTML = head(filt) + `<section class="card"><p>Ingen turer med spor fra ${gatheringDates(g)}. Turer du logger eller henter senere, kommer med av seg selv.</p></section>` + notes + edit;
    } else {
      const ps = Gathering.pilots(shown), dd = Gathering.perDay(shown), all = Gathering.sum(shown), th = Gathering.thermals(shown);
      const v = (x, d, unit) => (x != null ? num(x, d) + unit : '–');
      const pct = (x) => (x != null ? num(x * 100) + ' %' : '–');
      view.innerHTML = head(filt) + `
        <section class="kpis">
          ${kpi('Piloter', num(ps.length), `${nOf(shown.length, 'tur', 'turer')} med spor`)}
          ${kpi('Dager', num(dd.length), `av ${nOf(Gathering.days(g), 'dag', 'dager')}`)}
          ${kpi('Flytid', fmtDur(all.sec), 'til sammen')}
          ${kpi('Arbeidsstigning', v(all.climb, 1, ' m/s'), `snitt i ${nOf(all.thermals, 'termikk', 'termikker')}`)}
        </section>
        <section class="card flush"><div class="card-head pad"><h2>Pilotene</h2></div>
          <div class="hscroll"><table class="tbl rows gtbl"><thead><tr><th>Pilot</th><th class="r">Dager</th><th class="r">Turer</th><th class="r">Flytid</th><th class="r">Lengste XC</th><th class="r">Høyest</th>
            <th class="r" title="Høydegevinst i termikk delt på tiden i termikk">Arbeidsstigning</th><th class="r">Beste termikk</th><th class="r">Tid i termikk</th><th class="r" title="Medianen av turene">Glidetall</th></tr></thead><tbody>
          ${ps.map((p) => `<tr><td data-m="a"><b>${esc(p.me ? 'Meg' : p.name)}</b>${p.club ? ` <span class="muted small">${esc(p.club)}</span>` : ''}</td>
            <td class="r" data-l="Dager">${num(p.days)}</td><td class="r" data-l="Turer">${num(p.flights)}</td><td class="r" data-m="b">${fmtDur(p.sec)}</td>
            <td class="r" data-l="XC">${p.xcKm ? num(p.xcKm, 1) + ' km' : '–'}</td><td class="r" data-l="Høyest">${num(p.maxAlt)} m</td>
            <td class="r" data-l="Arbeidsstigning">${v(p.climb, 1, ' m/s')}</td><td class="r" data-l="Beste termikk">${v(p.best, 1, ' m/s')}</td>
            <td class="r" data-l="I termikk">${pct(p.thermalShare)}</td><td class="r" data-l="Glid">${v(p.glide, 1, ' : 1')}</td></tr>`).join('')}
          </tbody></table></div>
          <p class="muted small pad">Arbeidsstigning er høydegevinsten i termikk delt på tiden i termikk. Beste termikk er den med høyest snitt og minst 150 m gevinst.
            Samme navn regnes som samme pilot.</p></section>
        <section class="card flush"><div class="card-head pad"><h2>Dagene</h2></div>
          <table class="tbl rows"><thead><tr><th>Dag</th><th class="r">Piloter</th><th class="r">Turer</th><th class="r">Flytid</th><th class="r">Lengste XC</th><th class="r">Arbeidsstigning</th><th></th></tr></thead><tbody>
          ${dd.map((x) => `<tr><td data-m="a" data-go><a href="#/dag/${x.date}">${fmtDate(x.date)}</a></td><td class="r" data-l="Piloter">${num(x.pilots)}</td><td class="r" data-l="Turer">${num(x.flights)}</td>
            <td class="r" data-m="b">${fmtDur(x.sec)}</td><td class="r" data-l="XC">${x.xcKm ? num(x.xcKm, 1) + ' km' : '–'}</td><td class="r" data-l="Stig">${v(x.climb, 1, ' m/s')}</td>
            <td data-m="end"><a href="#/dag/${x.date}">3D og avspilling</a></td></tr>`).join('')}
          </tbody></table></section>
        <section class="card flush" id="gmapcard"><div class="card-head pad"><h2>Termikken</h2><span class="sp"></span><span class="muted small">${nOf(th.length, 'termikk', 'termikker')} fra ${nOf(ps.length, 'pilot', 'piloter')}</span></div>
          <div id="gmap" class="smap"></div></section>` + notes + edit;
      const map = L.map('gmap');
      topoLayer().addTo(map);
      cleanup.push(() => map.remove());
      const canvas = L.canvas({ padding: 0.3 });
      [...th].sort((a, b) => a.avg - b.avg).forEach((t) => {
        const m = thermalMarker(t, ` · ${fmtDate(t.date)} · ${esc(t.me ? 'Meg' : t.name)}`); m.options.renderer = canvas;
        m.on('click', () => { location.hash = '#/tur/' + t.id; }); m.addTo(map);
      });
      climbLegend().addTo(map);
      const pts = th.length ? th : shown;
      map.fitBounds(L.latLngBounds(pts.map((x) => [x.lat, x.lon])), { padding: [20, 20], maxZoom: 13 });
      mapFullscreen($('#gmap'), map, $('#gmapcard'));
    }
    const a = $('#garea'); if (a) a.onchange = () => { location.hash = `#/samling/${g.id}?omr=${encodeURIComponent(a.value)}`; };
    $('#gsave').onclick = async () => {
      const text = $('#gnotes').value;
      try { await saveGatherings((l) => l.map((y) => (y.id === g.id ? { ...y, notes: text } : y))); toast('Notatet er lagret'); } catch (err) { toast(err.message || 'Notatet ble ikke lagret.'); }
    };
    bindGatheringForm(g);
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
    let c = { clubs: [], reg: [], request: null };
    try { c = await Store.members.clubs(); } catch { return ''; }
    if (!c.clubs.length && !(c.reg || []).length) return '';
    const rq = c.request && c.clubs.find((x) => x.id === c.request.club);
    const reg = c.reg || [];
    return `<section class="card"><h2>Bli med i en klubb</h2>
      ${rq ? `<p>Du har bedt om å bli med i <b>${esc(rq.name)}</b>. Eieren av siden må godkjenne det.</p><button class="btn sm" id="jcancel">Trekk forespørselen</button>`
        : `<p class="muted">Klubbmedlemmer ser turene som er delt med klubben. Eieren av siden godkjenner forespørselen.</p>
          ${c.clubs.length ? `<table class="tbl small"><tbody>${c.clubs.map((x) => `<tr><td>${x.logo ? `<img class="club-logo sm" src="api/img/club/${x.id}?v=${x.logo}" alt="">` : ''}</td><td><b>${esc(x.name)}</b> <span class="muted">${esc(x.short)}${x.reg ? ' · ' + esc(x.reg.city) : ''}</span></td>
            <td class="r muted">${nOf(x.members, 'medlem', 'medlemmer')}</td><td class="r"><button class="btn sm" data-join="${esc(x.id)}">Be om å bli med</button></td></tr>`).join('')}</tbody></table>` : ''}
          ${reg.length ? `<h3>Andre klubber i ${esc(REG_CLUBS)}</h3>
            <p class="muted small">Klubbene i ${esc(REG_CLUBS)}. Klubben legges til her når du ber om å bli med.</p>
            <div class="row-actions"><select id="regpick" aria-label="Klubb"><option value="">Velg klubb …</option>${reg.map((x) => `<option value="${x.id}">${esc(x.name)} (${esc(x.short)}, ${esc(x.city)})</option>`).join('')}</select>
            <button class="btn sm" id="regjoin" disabled>Be om å bli med</button></div>` : ''}`}</section>`;
  }
  function bindJoin() {
    $$('[data-join]').forEach((b) => b.onclick = async () => { try { await Store.members.request(b.dataset.join); toast('Forespørselen er sendt'); route(); } catch (e) { toast(e.message); } });
    if ($('#jcancel')) $('#jcancel').onclick = async () => { try { await Store.members.cancel(); route(); } catch (e) { toast(e.message); } };
    if ($('#regpick')) {
      $('#regpick').onchange = (e) => { $('#regjoin').disabled = !e.target.value; };
      $('#regjoin').onclick = async () => { try { await Store.members.requestReg(+$('#regpick').value); toast('Forespørselen er sendt'); route(); } catch (e) { toast(e.message); } };
    }
    if ($('#cleave')) $('#cleave').onclick = async () => {
      if (!confirm('Gå ut av klubben? Du ser ikke lenger turene som er delt med klubben, og må be om å bli med igjen.')) return;
      try { await Store.members.leave(); location.reload(); } catch (e) { toast(e.message); }
    };
  }

  // Eieren av siden: brukerne, forespørsler og klubber
  async function pageUsers() {
    if (!Store.me?.owner) { view.innerHTML = '<header class="page-head"><h1>Brukere</h1></header><p>Bare for eieren av siden.</p>'; return; }
    const [{ users }, { clubs }] = await Promise.all([Store.members.users(), Store.members.clubs()]);
    const opts = (sel) => `<option value="">Ingen klubb</option>${clubs.map((c) => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.short)} · ${esc(c.name)}</option>`).join('')}`;
    const cname = (id) => (clubs.find((c) => c.id === id) || {}).name || id;
    const reqs = users.filter((u) => u.request);
    view.innerHTML = `
      <header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger i Flylogg</a> › Brukere</h1></header>
      ${reqs.length ? `<section class="card"><h2>Forespørsler</h2><table class="tbl"><tbody>${reqs.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>vil bli med i ${esc(cname(u.request))}</td>
        <td class="muted">${new Date(u.requestAt).toLocaleDateString('nb-NO')}</td>
        <td class="r nowrap"><button class="btn sm primary" data-approve="${esc(u.id)}" data-club="${esc(u.request)}">Godkjenn</button> <button class="btn sm" data-reject="${esc(u.id)}">Avslå</button></td></tr>`).join('')}</tbody></table></section>` : ''}
      <section class="card" id="access"><h2>Tilgang</h2>
        <p>Hvem som får logge inn i Flylogg, styres i Konto. Der gir du tilgang til en person, og personen får en bruker her første gang den logger inn.</p>
        <p>${kontoLink('admin', 'Åpne Konto › Admin')}</p></section>
      <section class="card flush"><div class="card-head pad"><h2>Brukere</h2><span class="sp"></span><span class="muted small">${users.length} som har logget inn</span></div>
        <table class="tbl"><thead><tr><th>Navn</th><th>Klubb</th><th>Første innlogging</th><th>Sist aktiv</th><th></th></tr></thead><tbody>${users.map((u) => `<tr><td>${esc(u.name)}${u.me ? ' <span class="muted">(deg)</span>' : ''}</td>
          <td><select class="sm" data-uclub="${esc(u.id)}" aria-label="Klubben til ${esc(u.name)}">${opts(u.club)}</select></td><td class="muted">${u.since ? new Date(u.since).toLocaleDateString('nb-NO') : '–'}</td>
          <td class="muted nowrap" data-lastseen>${u.lastSeen ? new Date(u.lastSeen).toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' }) : '–'}</td>
          <td class="r">${u.canDelete ? `<button class="btn sm" data-deluser="${esc(u.id)}" data-name="${esc(u.name)}">Slett</button>` : ''}</td></tr>`).join('')}</tbody></table>
        <p class="muted small pad">Hvem som får logge inn, styres i Konto. Her velger du klubben til dem som har logget inn. Sist aktiv er sist personen brukte Flylogg, oppdatert høyst én gang i timen. Bare det siste tidspunktet lagres. Ta tilgangen i Konto før du sletter en bruker, ellers får personen en ny, tom bruker neste gang.</p></section>
      <section class="card"><h2>Ny klubb</h2><form id="newclub" class="fgrid">
        <label>Id<input name="cid" required pattern="[a-z0-9-]{2,20}" placeholder="f.eks. klubba"></label>
        <label>Kortnavn<input name="cshort" required maxlength="12"></label><label class="wide">Navn<input name="cname" required maxlength="80"></label>
        <div class="wide row-actions"><span class="sp"></span><button class="btn primary">Opprett</button></div></form></section>`;
    const setClub = async (id, club) => { try { await Store.members.setClub(id, club); toast('Lagret'); pageUsers(); } catch (e) { toast(e.message); } };
    $$('[data-uclub]').forEach((s) => s.onchange = () => setClub(s.dataset.uclub, s.value || null));
    $$('[data-approve]').forEach((b) => b.onclick = () => setClub(b.dataset.approve, b.dataset.club));
    $$('[data-reject]').forEach((b) => b.onclick = async () => { try { await Store.members.reject(b.dataset.reject); pageUsers(); } catch (e) { toast(e.message); } });
    $$('[data-deluser]').forEach((b) => b.onclick = async () => {
      if (!confirm(`Slette ${b.dataset.name}? Innlogging, innstillinger, koblinger og profilbilde slettes for godt.`)) return;
      try { await Store.members.removeUser(b.dataset.deluser); toast('Brukeren er slettet'); pageUsers(); } catch (x) { toast(x.message); }
    });
    $('#newclub').onsubmit = async (e) => {
      e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
      try { await Store.members.createClub({ id: d.cid, short: d.cshort, name: d.cname }); toast('Klubben er opprettet'); pageUsers(); } catch (x) { toast(x.message); }
    };
  }

  // Driftsstatus og revisjonslogg, bare for eieren (src/status.js og src/audit.js)
  const AUDIT = { 'access.grant': 'Ga tilgang', 'access.revoke': 'Fjernet tilgang', 'access.import': 'Flyttet tilgangslista til appen', 'user.club': 'Endret klubb', 'user.delete': 'Slettet bruker',
    'user.reject': 'Avslo forespørsel om klubb', 'token.create': 'Laget API-nøkkel', 'token.delete': 'Slettet API-nøkkel', 'flight.delete': 'Slettet tur', 'link.delete': 'Fjernet kobling til annen flylogg',
    'pilot.delete': 'Slettet klubbpilot', 'pilot.share': 'Endret hvem som får turene til klubbpiloten', 'club.edit': 'Endret klubben', 'club.logo': 'Endret logoen', 'club.create': 'Opprettet klubb', 'club.leave': 'Gikk ut av klubben' };
  const JOB_TEXT = { copies: 'Turer registrert flere ganger', sums: 'Summer for klubbpiloter', classes: 'Klasser på klubbturer', gzip: 'Komprimering av klubbspor', raw: 'Slettede piloter i rådataene', weather: 'Modellvær til turene', forecast: 'Værvarsel for i morgen', klaff: 'Flydager til «dager som kan klaffe»', sites: 'Posisjon på startsteder', move: 'Flytting av klubbdata', trackstats: 'Analyse av klubbspor', competitions: 'Konkurranser', status: 'Måling av størrelse', audit: 'Rydding i revisjonsloggen', backup: 'Sikkerhetskopi' };
  const JOB_STATE = { ok: ['ok', 'OK'], failed: ['bad', 'Feilet'], late: ['bad', 'Forsinket'], never: ['', 'Ikke kjørt ennå'] };
  async function pageStatus() {
    if (!Store.me?.owner) { view.innerHTML = '<header class="page-head"><h1>Status</h1></header><p>Bare for eieren av siden.</p>'; return; }
    const stale = pageToken();
    let [s, log] = await Promise.all([Store.members.status(), Store.members.audit()]);
    if (stale()) return;
    const mb = (b) => (b == null ? '–' : b >= 1024 ** 3 ? num(b / 1024 ** 3, 2) + ' GB' : num(b / 1024 ** 2, 0) + ' MB');
    const when = (t) => new Date(t).toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' });
    const D = s.days, now = D[D.length - 1], ms = (v) => (v >= 1000 ? num(v / 1000, 1) + ' s' : num(v) + ' ms');
    // Vekst per dag over de siste sju dagene som er målt
    const from = D[Math.max(0, D.length - 8)], span = now && from ? (Date.parse(now.day) - Date.parse(from.day)) / 864e5 : 0;
    const per = (k) => (span && now[k] != null && from[k] != null ? (now[k] - from[k]) / span : null);
    const plus = (v, f) => (v == null ? 'veksten vises når det er målt to dager' : `${v >= 0 ? '+' : '−'}${f(Math.abs(v))} per dag`);
    const grow = per('dbBytes'), left = grow > 0 ? (s.dbMax - now.dbBytes) / grow : null;
    const n0 = (v) => num(v, 0), files = D.filter((d) => d.files != null).pop();
    const errors = s.api.reduce((t, x) => t + x.errors, 0), calls = s.api.reduce((t, x) => t + x.n, 0), total = s.api.reduce((t, x) => t + x.avg * x.n, 0);
    // Grafen: hva den viser, og for hvor lang tid. Størrelsene er én måling per dag, kallene er samlet per dag.
    const pct = (v) => num(v * 100, 2) + ' %', T = s.traffic, gb = (v) => num(v, 2) + ' GB';
    const METRICS = { dbBytes: ['Database', D, gb, 0, 1024 ** 3], fileBytes: ['Sporlager', D, gb, 0, 1024 ** 3], extFlights: ['Klubbturer', D, n0], extTracks: ['Klubbspor', D, n0], extMissing: ['Spor som mangler', D, n0],
      n: ['Kall', T, n0, 1], errors: ['Feil', T, n0, 1], slow: ['Trege kall', T, n0, 1], avg: ['Svartid', T, ms] };
    const view0 = Store.LS.get('prefs', {}).statusChart || {}, pick = { m: METRICS[view0.m] ? view0.m : 'dbBytes', days: [14, 30, 90].includes(view0.days) ? view0.days : 30 };
    const segs = (id, l, on, label) => `<div class="seg" id="${id}" role="group" aria-label="${label}">${l.map(([k, t]) => `<button data-v="${k}" class="${String(k) === String(on) ? 'on' : ''}" aria-pressed="${String(k) === String(on)}">${t}</button>`).join('')}</div>`;
    const SLO_TEXT = { availability: ['Tilgjengelighet', 'kall uten feil på serveren', 'feil'], latency: ['Svartid', 'kall som svarer på under 2 sekunder', 'trege'] };
    const KIND = { site: 'Siden', harvest: 'Henting av klubbdata' }, hot = Object.keys(KIND).filter((k) => s.errors?.[k] === 'burning');
    const sloRow = (x) => { const t = SLO_TEXT[x.id], ok = x.value == null || x.value >= x.target; return `<tr><td>${KIND[x.kind]}: ${t[0].toLowerCase()}<div class="muted small">${t[1]}</div></td><td class="r">${pct(x.target)}</td><td class="r">${x.value == null ? '–' : pct(x.value)}</td>
      <td><span class="badge ${x.value == null ? '' : ok ? 'job-ok' : 'job-bad'}">${x.value == null ? 'Ingen kall' : ok ? 'Nådd' : 'Ikke nådd'}</span></td><td class="muted">${x.value == null ? '' : `${num(x.bad)} ${t[2]} av ${num(x.n)} kall. ${x.budget >= 0 ? `${num(x.budget * 100, 0)} % av feilbudsjettet er igjen` : 'Feilbudsjettet er brukt opp'}`}</td></tr>`; };
    const row = (x) => `<tr><td class="nowrap muted">${when(x.at)}</td><td>${esc(x.who || 'Slettet bruker')}</td><td>${esc(AUDIT[x.action] || x.action)}</td><td>${esc(x.target || '')}</td></tr>`;
    const extInfo = (i) => (!('ext' in i) ? '' : i.ext ? `. Klubbdataene: hel kopi fra ${+i.ext.slice(8)}.${+i.ext.slice(5, 7)}.` : '. Klubbdataene: første kopi tas nå');
    const jobInfo = (j) => (j.error ? esc(j.error) : j.info ? (j.info.left || j.info.pending ? `${num(j.info.copied)} filer kopiert sist, flere tas ved neste kjøring` : `alle filene er med, ${num(j.info.copied)} nye sist`) + extInfo(j.info) : '');
    const broken = s.jobs.filter((j) => j.state === 'failed' || j.state === 'late');
    const jobRow = (j) => `<tr><td>${esc(JOB_TEXT[j.id] || j.id)}</td><td><span class="badge job-${JOB_STATE[j.state][0]}">${JOB_STATE[j.state][1]}</span></td><td class="nowrap muted">${j.ok ? when(j.ok) : '–'}</td><td class="muted">${jobInfo(j)}</td></tr>`;
    view.innerHTML = `
      <header class="page-head"><div><div class="crumbs"><a href="#/innstillinger">Innstillinger i Flylogg</a> /</div><h1>Status</h1></div><span class="sp"></span>
        <span class="muted small">${now ? 'Målt ' + when(now.at) : 'Ikke målt ennå'}</span><button class="btn sm" id="stmeasure">Mål nå</button></header>
      ${broken.length ? `<p class="alert" role="alert">${broken.map((j) => `${esc(JOB_TEXT[j.id] || j.id)}: ${JOB_STATE[j.state][1].toLowerCase()}`).join(' · ')}. Se «Faste jobber» under.</p>` : ''}
      ${hot.length ? `<p class="alert" role="alert">Uvanlig mange feil: ${hot.map((k) => KIND[k].toLowerCase()).join(' og ')}. Se hvilke deler det gjelder under «Svartider siste 7 dager».</p>` : ''}
      ${now ? `<section class="kpis">
        ${kpi('Database', mb(now.dbBytes), now.dbBytes == null ? '' : `${num(now.dbBytes / s.dbMax * 100, 1)} % av ${mb(s.dbMax)}`)}
        ${kpi('Sporlager', mb(files?.fileBytes), files ? `${num(files.files)} filer` : 'telles ved neste planlagte måling')}
        ${kpi('Klubbturer', num(now.extFlights), plus(per('extFlights'), n0))}
        ${kpi('Lagrede klubbspor', num(now.extTracks), `${num(now.extMissing)} mangler`)}
        ${kpi('Klubbpiloter', num(now.extPilots), plus(per('extPilots'), n0))}
        ${kpi('Egne turer', num(now.flights), 'alle brukere')}
        ${kpi('Brukere', num(now.users), '')}
        ${kpi('Svartid', calls ? ms(total / calls) : '–', calls ? `${num(errors)} feil av ${num(calls)} kall siste 7 dager` : 'ingen kall målt ennå')}
      </section>
      <p class="muted small">Databasen: ${plus(grow, mb)}.${left ? ` Med samme fart er den full om ${left > 730 ? num(left / 365, 0) + ' år' : num(left, 0) + ' dager'}.` : ''} Størrelsen måles hver sjette time, sporlageret én gang per dag.</p>
      ` : '<section class="card"><p>Ingen målinger ennå. Velg «Mål nå», eller vent til neste planlagte måling.</p></section>'}
      <section class="card"><h2>Utvikling</h2><div class="trend-tools">${segs('stdays', [14, 30, 90].map((d) => [d, d + ' dager']), pick.days, 'Periode')}${segs('stmetric', Object.entries(METRICS).map(([k, x]) => [k, x[0]]), pick.m, 'Hva grafen viser')}</div>
        <div id="sttrend"></div><details><summary class="small">Vis tallene</summary><div class="hscroll" id="sttable"></div></details></section>
      <section class="card flush"><div class="card-head"><h2>Mål for tjenesten, siste 28 dager</h2></div><div class="hscroll"><table class="tbl small" id="stslo"><thead><tr><th>Måling</th><th class="r">Mål</th><th class="r">Nå</th><th></th><th></th></tr></thead><tbody>${s.slo.map(sloRow).join('')}</tbody></table></div></section>
      <section class="card flush"><div class="card-head"><h2>Faste jobber</h2></div><div class="hscroll"><table class="tbl small" id="stjobs"><thead><tr><th>Jobb</th><th>Tilstand</th><th>Sist fullført</th><th></th></tr></thead><tbody>${s.jobs.map(jobRow).join('')}</tbody></table></div></section>
      <section class="card flush"><div class="card-head"><h2>Svartider siste 7 dager</h2></div>${s.api.length ? `<div class="hscroll"><table class="tbl small" id="stapi">
        <thead><tr><th>Del av API-et</th><th class="r">Kall</th><th class="r">Snitt</th><th class="r">Tregeste</th><th class="r">Over 2 s</th><th class="r">Feil</th><th>Siste feil</th></tr></thead><tbody>
        ${s.api.map((x) => `<tr><td>${esc(x.area)}</td><td class="r">${num(x.n)}</td><td class="r">${ms(x.avg)}</td><td class="r">${ms(x.max)}</td><td class="r">${num(x.slow)}</td><td class="r">${num(x.errors)}</td><td class="muted nowrap">${x.lastError ? when(x.lastError) : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted pad">Ingen kall er målt ennå.</p>'}
        <p class="muted small pad">Tiden på serveren, uten nettet mellom deg og Cloudflare. Tallene er omtrentlige.</p></section>
      <section class="card flush"><div class="card-head"><h2>Revisjonslogg</h2></div><div class="hscroll"><table class="tbl small" id="staudit"><thead><tr><th>Tid</th><th>Hvem</th><th>Handling</th><th>Gjelder</th></tr></thead>
        <tbody>${log.rows.map(row).join('')}</tbody></table></div>${log.rows.length ? '' : '<p class="muted pad">Ingen handlinger er logget ennå.</p>'}
        ${log.more ? '<p class="pad"><button class="btn sm" id="stmore">Vis eldre</button></p>' : ''}
        <p class="muted small pad">Tilganger, brukere, API-nøkler, slettinger og endringer i klubben. Radene slettes etter ett år.</p></section>`;
    const drawTrend = () => {
      const [name, list, fmt, asBars, div = 1] = METRICS[pick.m], since = new Date(Date.now() - pick.days * 864e5).toISOString().slice(0, 10);
      const points = list.filter((d) => d.day > since).map((d) => ({ day: d.day, v: d[pick.m] == null ? null : d[pick.m] / div }));
      Charts.trend($('#sttrend'), points, { bars: !!asBars, fmt, name });
      $('#sttable').innerHTML = `<table class="tbl small"><thead><tr><th>Dag</th><th class="r">${name}</th></tr></thead><tbody>${points.filter((p) => p.v != null).reverse().map((p) => `<tr><td>${fmtDate(p.day)}</td><td class="r">${fmt(p.v)}</td></tr>`).join('')}</tbody></table>`;
      for (const [id, v] of [['#stmetric', pick.m], ['#stdays', pick.days]]) $$(id + ' button').forEach((b) => { const on = b.dataset.v === String(v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    };
    const choose = (o) => { Object.assign(pick, o); Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), statusChart: { ...pick } }); drawTrend(); };
    $$('#stmetric button').forEach((b) => { b.onclick = () => choose({ m: b.dataset.v }); });
    $$('#stdays button').forEach((b) => { b.onclick = () => choose({ days: +b.dataset.v }); });
    drawTrend();
    $('#stmeasure').onclick = async (e) => { e.target.disabled = true; try { await Store.members.measure(); toast('Målt'); pageStatus(); } catch (x) { e.target.disabled = false; toast(x.message); } };
    const more = $('#stmore');
    if (more) more.onclick = async () => {
      const next = await Store.members.audit(log.rows[log.rows.length - 1].id);
      if (stale()) return;
      $('#staudit tbody').insertAdjacentHTML('beforeend', next.rows.map(row).join('')); log = next; if (!next.more) more.remove();
    };
  }

  // Piloter som viser statistikken sin for deg
  async function pagePilots(id) {
    const stale = pageToken();
    if (id) return pagePilot(id);
    const [{ pilots }, xclubs] = await Promise.all([Store.members.pilots(), Store.ext.clubs().catch(() => [])]);
    if (stale()) return;
    // Har du hentet klubbpiloter, står brukerne og klubbpilotene på samme side
    if (hasExtPilots(xclubs)) { location.replace('#/klubbpiloter'); return; }
    view.innerHTML = `${clubTabs('piloter', xclubs)}
      <header class="page-head"><div><h1>Piloter</h1><div class="muted">Pilotene som viser statistikken sin for deg</div></div></header>
      <section class="card flush"><div class="hscroll" id="plist">${usersTable(pilots)}</div>
        <p class="muted small pad">Hver pilot velger selv hvem som ser statistikken, under Innstillinger › Pilotprofil. Statistikken teller alle turene, også private, men selve turene vises bare slik piloten har delt dem.</p></section>`;
  }
  async function pagePilot(id) {
    let d;
    try { d = await Store.members.pilot(decodeURIComponent(id)); } catch (e) {
      // 404: piloten finnes ikke, eller viser ikke statistikken for deg (de to skilles ikke, så ingen kan prøve seg fram).
      // Andre feil er serveren eller nettet, og kan prøves igjen.
      const gone = e?.status === 404;
      view.innerHTML = `<header class="page-head"><h1><a class="crumb" href="#/piloter">Piloter</a> › Pilot</h1></header><section class="card">
        ${gone ? '<p>Piloten viser ikke statistikken sin for deg. Turene piloten har delt med deg, finner du under Turer og i Dagsvisning.</p><p><a class="btn" href="#/turer">Til turene</a> <a class="btn" href="#/piloter">Pilotene du kan se</a></p>'
          : `<p>Kunne ikke hente piloten nå${e?.message ? ': ' + esc(e.message) : ''}.</p><p><button type="button" class="btn primary" id="pretry">Prøv igjen</button></p>`}</section>`;
      const again = $('#pretry'); if (again) again.onclick = () => pagePilot(id);
      return;
    }
    const { pilot: p, stats: s } = d;
    const rat = ratingsLine(p.ratings);
    view.innerHTML = `
      <header class="page-head"><div class="club-id">${avatarHtml(p.id, p.avatar, p.name, 'lg')}<div><div class="crumbs"><a href="#/klubb">Klubb</a> › <a href="#/piloter">Piloter</a>${p.club ? ' · ' + esc(p.club) : ''}</div>
        <h1>${esc(p.name)}</h1>${rat ? `<div class="muted">${esc(rat)}</div>` : ''}</div></div><div class="actions" id="pext"></div></header>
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
    $('#psites').innerHTML = `<table class="tbl small"><tbody>${s.sites.map((x) => `<tr><td>${nameLink(siteHrefOf(x.siteId), esc(startLabel(x.name)))}</td><td class="r">${nOf(x.n, 'tur', 'turer')}</td></tr>`).join('') || '<tr><td class="muted">Ingen</td></tr>'}</tbody></table>`;
    // Er brukeren koblet til en klubbpilot du har hentet, lenker profilen dit (samme person, alle turene fra kilden)
    const stale = pageToken();
    const xclubs = await Store.ext.clubs().catch(() => []);
    if (!hasExtPilots(xclubs) || stale()) return;
    const [xp, sync] = await Promise.all([Store.ext.pilots('').then((r) => r.pilots).catch(() => []), p.me ? Store.ext.sync().catch(() => null) : null]);
    const x = extPilotOf(p.id, xp, sync, p.me);
    if (x && !stale() && $('#pext')) $('#pext').innerHTML = `<a class="btn" href="#/klubbpiloter/${esc(x.id)}">Alle turene fra ${EXT_NAME} →</a>`;
  }

  // Medlemmer som viser profilen for klubben, og (for den som driver siden) navn, kortnavn og logo
  function clubMembersCard(cl) {
    if (!cl.club) return '';
    const rat = ratingsLine;
    const rows = cl.members.filter((m) => m.pub || m.me);
    return `<section class="card flush"><div class="card-head pad"><h2>Medlemmer</h2><span class="sp"></span>
        ${cl.canEdit && IN_APP ? ownOnly('#/klubb', 'Endre klubben', 'btn sm') + ' ' : cl.canEdit ? '<button class="btn sm" id="cedit">Endre klubben</button> ' : ''}<button class="btn sm ghost" id="cleave">Gå ut av klubben</button></div>
      ${cl.canEdit && !IN_APP ? `<form id="cform" class="fgrid pad" hidden>
        <label>Navn<input name="clubname" maxlength="80" required value="${esc(cl.club.name)}"></label>
        <label>Kortnavn<input name="short" maxlength="12" required value="${esc(cl.club.short)}"></label>
        <label>Mål for flytimer i året<input name="goal" type="number" min="1" max="100000" step="1" inputmode="numeric" placeholder="Ingen mål" value="${cl.club.goalHours ?? ''}"></label>
        <div class="wide row-actions"><label class="btn sm">Velg logo<input type="file" id="clogo" accept="image/jpeg,image/png,image/webp" hidden></label>
          ${cl.club.logo ? '<button type="button" class="btn sm ghost" id="clogodel">Fjern logoen</button>' : ''}
          <label class="btn sm">Logo for mørkt tema<input type="file" id="clogodark" accept="image/jpeg,image/png,image/webp" hidden></label>
          ${cl.club.logoDark ? '<button type="button" class="btn sm ghost" id="clogodarkdel">Fjern logoen for mørkt tema</button>' : ''}<span class="sp"></span>
          <button class="btn primary sm">Lagre</button></div>
        <p class="wide muted small">Logoen for mørkt tema er valgfri. Uten den lager siden en selv av den vanlige: hvit bakgrunn blir gjennomsiktig, og mørk skrift og mørke ringer blir lyse. Last opp en egen hvis resultatet ikke blir bra.</p></form>` : ''}
      <table class="tbl small"><thead><tr><th></th><th>Pilot</th><th>Sertifikater</th><th>Om</th></tr></thead><tbody>
        ${rows.map((m) => `<tr class="${m.me ? 'mine' : ''}"><td class="avcell">${avatarHtml(m.id, m.avatar, m.name, 'sm')}</td><td>${nameLink('#/piloter/' + encodeURIComponent(m.id), esc(m.name))}${m.me && !m.pub ? ' <span class="muted">(bare synlig for deg)</span>' : ''}</td>
          <td>${esc(rat(m.ratings)) || '<span class="muted">–</span>'}</td><td class="muted">${esc(m.bio)}</td></tr>`).join('')}
      </tbody></table>
      <p class="muted small pad">${nOf(cl.members.length, 'medlem', 'medlemmer')}. Bare de som viser profilen for klubben, står her (Innstillinger › Pilotprofil).</p></section>`;
  }
  function bindClubEdit(cl) {
    if (!cl.canEdit || !$('#cform')) return;
    $('#cedit').onclick = () => { $('#cform').hidden = !$('#cform').hidden; };
    $('#cform').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      try { await Store.club.save({ name: d.clubname, short: d.short, goalHours: d.goal === '' ? null : Number(d.goal) }); Store.me.clubShort = d.short.trim(); $('#me-sso').textContent = Store.me.clubShort + ' · via ' + Store.me.provider; toast('Klubben er lagret'); route(); } catch (x) { toast(x.message); }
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
  const clubLogo = (c) => (c?.logo ? `<img class="club-logo logo-light${c.logoDark ? ' has-dark' : ''}" src="api/img/club/${esc(c.id)}?v=${+c.logo}" alt="">` : '')
    + (c?.logoDark ? `<img class="club-logo logo-dark" src="api/img/club/${esc(c.id)}/dark?v=${+c.logoDark}" alt="">` : '');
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
  // Toppen av Klubb: logo, navn og opplysninger fra klubbregisteret, med valgene til høyre
  const clubHead = (cl, actions) => `<header class="page-head"><div class="club-id">${clubLogo(cl.club)}
        <div><div class="crumbs">Klubb${cl.club ? ' · ' + esc(cl.club.short) : ''}</div><h1>${esc(cl.club?.name || 'Klubb')}</h1>
          ${cl.club?.reg ? `<div class="muted small">${esc(cl.club.reg.city)}${cl.club.reg.training ? ' · har opplæring' : ''}${cl.club.reg.web ? ` · <a href="${esc(cl.club.reg.web)}" target="_blank" rel="noopener">Nettsiden</a>` : ''}${REG_CLUBS_URL ? ` · <a href="${esc(REG_CLUBS_URL)}" target="_blank" rel="noopener">${esc(REG_CLUBS)}</a>` : ''}</div>` : ''}</div></div>
        <div class="actions">${actions}</div></header>`;
  // Valget mellom delte turer i Flylogg og klubbpilotene fra kilden. Vises bare for den som har hentet klubbpiloter.
  const clubSrcSeg = (src) => `<div class="seg" role="group" aria-label="Turene som vises">${[['fl', 'Delte turer'], ['x', 'Klubbpiloter']]
    .map(([k, t]) => `<button type="button" data-csrc="${k}" class="${k === src ? 'on' : ''}" aria-pressed="${k === src}">${t}</button>`).join('')}</div>`;
  const bindClubSrc = () => $$('[data-csrc]').forEach((b) => b.onclick = () => {
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: b.dataset.csrc === 'x' ? 'x' : 'fl' }); route();
  });
  // Kjente flysteder (fra REGISTER og dine egne) som små grå prikker på klubbkartet, med lenke til flystedet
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

  // Klubb med klubbpilotene fra kilden: tallene for én klubb og ett år, bare for den som har hentet pilotene.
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
    // Siden kan tegnes på nytt (temabytte, ny logo) før tidsavbruddet kommer. Da er kartet fjernet, og Leaflet feiler.
    let gone = false;
    const box = $('#cmapbox');
    mapFullscreen($('#cmap'), map, box, () => setTimeout(() => {
      if (gone) return;
      const same = fitted && map.getZoom() === fitted.z && map.project(map.getCenter()).distanceTo(map.project(fitted.c)) < 3;
      map.invalidateSize({ animate: false });
      if (same) fit();
    }));
    cleanup.push(() => { gone = true; map.remove(); });
  }

  // Bokmerket henter ikke dine egne turer. I din egen klubb legges de derfor til fra loggen din, i samme form som
  // klubbturene. Turer som likevel finnes blant klubbturene, telles bare én gang.
  const ME = 'meg';
  const ownClubFlights = (year, trips) => Store.allFlights().then((l) => l.filter((f) => isMine(f) && f.date?.startsWith(year) && !trips.has(String(f.extRef?.tripId || ''))).map((f) => ({
    own: f, id: f.id, pilotId: ME, pilot: pilotName(f), date: f.date, time: f.start ? fmtClock(f.start) : '', takeoff: f.siteId ? siteName(f.siteId) : startLabel(f.launchName) || '',
    distanceKm: flightKm(f), durationSec: f.duration || 0, cls: f.category })));
  // Startstedene med dine turer lagt til: samme startsted-ID eller navn, eller nærmeste innen 500 m
  function addOwnSites(used, own) {
    const seen = new Set();
    for (const { own: f, takeoff } of own) {
      const m = f.siteId ? siteMain(f.siteId) : null, pos = m && m.lat != null ? { lat: +m.lat, lon: +m.lon } : null;
      const near = () => pos && used.map((u) => [u, u.lat == null ? Infinity : Analysis.dist(pos, u)]).filter(([, d]) => d <= 500).sort((a, b) => a[1] - b[1])[0]?.[0];
      let u = (f.extRef?.startId && used.find((v) => String(v.startId) === String(f.extRef.startId))) || used.find((v) => v.name && v.name === takeoff) || near();
      if (!u) { u = { startId: null, name: takeoff || 'Ukjent', n: 0, pilots: 0, lat: pos?.lat ?? null, lon: pos?.lon ?? null }; used.push(u); }
      u.n++;
      if (!seen.has(u)) { seen.add(u); u.pilots++; }
    }
    return used;
  }

  // Hvor mange rader Siste turer viser om gangen, og hvor lenge siden klubbturene sist ble hentet med bokmerket
  const RECENT_ROWS = 20;
  // Startstedet til en klubbtur lenker til flystedet det er koblet til (prefs.extSites), en egen tur til sitt eget flysted
  // Startstedet hos kilden: flystedet det er koblet til, ellers siden for startstedet (#/flysted/fl-<id>)
  const extStartHref = (startId) => siteHrefOf(flSiteMap()[startId]) || (/^\d{1,9}$/.test(String(startId ?? '')) ? '#/flysted/fl-' + startId : null);
  const xSiteHref = (f) => (f.own ? siteHrefOf(f.own.siteId) : extStartHref(f.startId));
  // Startstedet til en tur i dagsvisningen: flystedet i Flylogg, ellers startstedet hos kilden for klubbturer
  const flightSiteHref = (f) => siteHrefOf(f.siteId) || (f.ext ? extStartHref(f.startId) : '');
  const xUsedHref = (u) => (u.startId != null ? extStartHref(u.startId) : null);
  const fetchedAgo = (t) => { const h = (Date.now() - t) / 3600e3; return h < 1 ? 'for under en time siden' : h < 48 ? `for ${Math.round(h)} timer siden` : `${fmtDate(new Date(t).toISOString().slice(0, 10))}`; };
  async function pageClubExt(cl, join, xclubs, yearArg, stale) {
    const prefs = Store.LS.get('prefs', {});
    const mine = cl.club?.reg?.id ? xclubs.find((c) => c.reg === cl.club.reg.id) : null;
    const x = xclubs.find((c) => String(c.id) === String(prefs.extClub || '')) || mine || xclubs[0];
    view.innerHTML = clubTabs('klubb', xclubs) + '<section class="card"><p class="muted">Henter klubbpilotene …</p></section>';
    const get = async (y) => {
      const [p, f, s] = await Promise.all([Store.ext.pilots(x.id, { stats: '1', year: y }),
        Store.ext.flights({ club: x.id, from: y + '-00-00', to: y + '-12-31', limit: '20000' }), Store.ext.siteStats({ club: x.id, year: y })]);
      const own = x === mine ? await ownClubFlights(y, new Set((f.flights || []).map((v) => String(v.tripId)))) : [];
      const at = (v) => v.date + ' ' + (v.time || '');
      return [p, { ...f, own, flights: [...(f.flights || []), ...own].sort((a, b) => at(b).localeCompare(at(a))) }, addOwnSites((s || []).map((u) => ({ ...u })), own)];
    };
    const myYears = x === mine ? (await Store.allFlights()).filter(isMine).map((f) => (f.date || '').slice(0, 4)) : [];
    let year = /^[12]\d{3}$/.test(yearArg || '') ? String(+yearArg) : String(new Date().getFullYear());
    let [px, fx, used] = await get(year);
    if (stale()) return;
    // Uten år i adressen og uten turer i år: året før som har turer
    if (!yearArg && !fx.flights.length) {
      const y = [...(px.years || []), ...myYears].filter((v) => v && v < year).sort().pop();
      if (y) { year = y; [px, fx, used] = await get(year); if (stale()) return; }
    }
    const years = [...new Set([year, ...(px.years || []), ...myYears])].filter((y) => /^[12]\d{3}$/.test(y)).sort().reverse();
    const F = fx.flights, P = (px.pilots || []).filter((q) => !q.hidden && q.n > 0), own = fx.own;
    used.sort((a, b) => b.n - a.n);
    const kmOf = (f) => +f.distanceKm || 0, secOf = (f) => +f.durationSec || 0;
    if (own.length) P.push({ id: ME, name: own[0].pilot, n: own.length, days: new Set(own.map((f) => f.date)).size, sec: own.reduce((t, f) => t + secOf(f), 0),
      km: own.reduce((t, f) => t + kmOf(f), 0), maxKm: Math.max(...own.map(kmOf)), maxSec: Math.max(...own.map(secOf)) });
    const tid = (f) => { const t = String(f.tripId ?? String(f.id || '').slice(3)); return /^\d{1,9}$/.test(t) ? t : ''; };
    const tripHref = (f) => (f.own ? '#/tur/' + encodeURIComponent(f.id) : '#/tur/x-' + tid(f));
    const pilotHref = (id) => (id === ME ? '#/turer' : /^fl-\d{1,9}$/.test(id || '') ? `#/klubbpiloter/${id}/${year}` : '#/klubbpiloter');
    const clubName = x.name || x.short || 'klubben';
    const months = MONTHS.map((m, i) => ({ label: m, value: F.filter((f) => +f.date.slice(5, 7) === i + 1).length }));
    const longest = F.filter((f) => kmOf(f) > 0).sort((a, b) => kmOf(b) - kmOf(a)).slice(0, 10);
    const top = (title, key, fmt) => `<div class="top"><h3>${title}</h3><ol>${[...P].filter((q) => q[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 5)
      .map((q) => `<li class="${q.id === ME ? 'mine' : ''}"><div><span><a href="${esc(pilotHref(q.id))}">${esc(q.name)}</a></span><b>${fmt(q[key], q)}</b></div></li>`).join('') || '<li class="muted">Ingen ennå</li>'}</ol></div>`;
    const actions = `${clubSrcSeg('x')}${xclubs.length > 1 ? `<select id="xclub" aria-label="Velg klubb">${xclubs.map((c) => `<option value="${esc(c.id)}" ${c === x ? 'selected' : ''}>${esc(c.name || c.short || c.id)}</option>`).join('')}</select>` : ''}
        <select id="cyear" aria-label="Velg år">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>`;

    view.innerHTML = `${clubTabs('klubb', xclubs)}
      ${x === mine ? clubHead(cl, actions) : `<header class="page-head"><div><div class="crumbs">Klubb · klubbpiloter</div><h1>${esc(clubName)}</h1></div><div class="actions">${actions}</div></header>`}
      <section class="kpis">
        ${kpi('Turer', num(F.length), `sesongen ${year}`)}
        ${kpi('Flytid', hours(F.reduce((t, f) => t + secOf(f), 0)) + ' t', x === mine ? goalHtml(cl.club, year, F.reduce((t, f) => t + secOf(f), 0)) : 'alle piloter')}
        ${kpi('Piloter', num(new Set(F.map((f) => f.pilotId)).size), `av ${num(x.pilots + (x === mine ? 1 : 0))} i klubben`)}
        ${kpi('Distanse', num(F.reduce((t, f) => t + kmOf(f), 0), 0) + ' km', `${nOf(F.filter((f) => kmOf(f) >= 15).length, 'tur', 'turer')} over 15 km`)}
      </section>
      <section class="card flush" id="xrecent"><div class="card-head pad"><h2>Siste turer${year !== String(new Date().getFullYear()) ? ' ' + year : ''}</h2>
          <span class="muted small">${x.lastRun ? `hentet ${esc(fetchedAgo(x.lastRun))}` : 'ikke hentet ennå'}</span><span class="sp"></span>
          <a class="btn sm" href="${esc('#/klubbpiloter?klubb=' + x.id)}">Alle ${num(x.pilots)} pilotene</a></div>
        <div id="xrecentl"></div></section>
      <section class="card flush"><h2 class="pad">Lengste turer ${year}</h2>
        ${longest.length ? `<div class="hscroll"><table class="tbl small rows" id="xlong"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th><th>Klasse</th><th class="r">km</th><th class="r">Tid</th></tr></thead><tbody>
          ${longest.map((f) => `<tr class="${f.own ? 'mine' : ''}"><td class="nowrap"><a href="${esc(tripHref(f))}">${extDate(f.date)}</a></td><td data-m="a"><a href="${esc(pilotHref(f.pilotId))}">${esc(f.pilot)}</a></td><td>${nameLink(xSiteHref(f), esc(startLabel(f.takeoff) || ''))}</td>
            <td>${esc(EXT_CLS[f.cls] || '')}</td><td class="r" data-m="b" data-u="km"><b>${num(kmOf(f), 1)}</b></td><td class="r" data-m="end">${secOf(f) ? fmtDur(secOf(f)) : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted pad">Ingen turer med distanse dette året.</p>'}</section>
      <div class="grid2">
        <section class="card"><h2>Turer per måned</h2>${Charts.bars(months, { unit: 'turer', decimals: 0, name: 'Turer per måned' })}
          <p class="muted small">Turene til klubbpilotene i ${esc(clubName)}, hentet fra ${EXT_NAME}${x === mine ? ', og dine egne fra loggen din' : ''}. Bare du ser dem.</p></section>
        <section class="card flush"><h2 class="pad">Startsteder ${year}</h2><div class="fsmap" id="cmapbox"><div id="cmap" class="cmap"></div></div>
          <table class="tbl small">${used.slice(0, 4).map((u) => `<tr><td>${nameLink(xUsedHref(u), esc(startLabel(u.name) || ''))}</td><td class="r muted">${nOf(u.pilots, 'pilot', 'piloter')}</td><td class="r">${nOf(u.n, 'tur', 'turer')}</td></tr>`).join('')}</table>
          <p class="muted small pad2">Oransje: startstedene som ble brukt i ${year}, større jo flere turer. Grå: andre kjente flysteder.</p></section>
      </div>
      ${join}
      <section class="card"><h2>Sesongens toppliste <span class="muted small">${year}</span></h2>
        <div class="tops" id="xtops">
          ${top('Flest timer', 'sec', (v) => hours(v) + ' t')}
          ${top('Flest turer', 'n', (v, q) => `${nOf(v, 'tur', 'turer')} · ${nOf(q.days, 'dag', 'dager')}`)}
          ${top('Lengste distanse', 'maxKm', (v) => num(v, 1) + ' km')}
          ${top('Lengste tur', 'maxSec', (v) => fmtDur(v))}
          ${top('Mest distanse i alt', 'km', (v) => num(v, 0) + ' km')}
          <div class="top"><h3>Mest brukte startsteder</h3><ol>${used.slice(0, 5).map((u) => `<li><div><span>${nameLink(xUsedHref(u), esc(startLabel(u.name) || ''))}</span><b>${nOf(u.n, 'tur', 'turer')}</b></div></li>`).join('') || '<li class="muted">Ingen ennå</li>'}</ol></div>
        </div></section>`;

    bindClubSrc(); bindJoin(); autoDarkLogos();
    clubStatsNote(stale);
    // Siste turer: de nyeste først, som en tabell. Flere rader legges til med knappen, uten å hente noe nytt.
    let shown = RECENT_ROWS;
    const recentRows = () => {
      const l = F.slice(0, shown), box = $('#xrecentl');
      if (!box) return;
      box.innerHTML = l.length ? `<div class="hscroll"><table class="tbl small rows" id="xrecentt"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th><th>Klasse</th><th class="r">km</th><th class="r">Tid</th></tr></thead><tbody>
          ${l.map((f) => `<tr class="${f.own ? 'mine' : ''}"><td class="nowrap"><a href="${esc(tripHref(f))}">${extDate(f.date)}</a>${/^\d{1,2}:\d{2}$/.test(f.time || '') ? ` <span class="muted">${esc(f.time)}</span>` : ''}</td>
            <td data-m="a"><a href="${esc(pilotHref(f.pilotId))}">${esc(f.pilot)}</a></td><td>${nameLink(xSiteHref(f), esc(startLabel(f.takeoff) || ''))}</td><td>${esc(EXT_CLS[f.cls] || '')}</td>
            <td class="r" data-m="b" data-u="km">${kmOf(f) ? num(kmOf(f), 1) : ''}</td><td class="r" data-m="end">${secOf(f) ? fmtDur(secOf(f)) : ''}</td></tr>`).join('')}
        </tbody></table></div>${F.length > shown ? `<p class="pad"><button type="button" class="btn sm" id="xrecentm">Vis flere (${num(Math.min(RECENT_ROWS, F.length - shown))} til)</button> <span class="muted small">${num(shown)} av ${num(F.length)}</span></p>` : ''}`
        : `<p class="muted pad">Ingen turer i ${year}.</p>`;
      const more = $('#xrecentm');
      if (more) more.onclick = () => { shown += RECENT_ROWS; recentRows(); };
    };
    recentRows();
    $('#cyear').onchange = (e) => { location.hash = '#/klubb/' + e.target.value; };
    const xs = $('#xclub');
    if (xs) xs.onchange = () => { const c = xclubs.find((v) => String(v.id) === xs.value); Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extClub: c ? String(c.id) : '' }); route(); };
    const map = L.map('cmap');
    topoLayer().addTo(map);
    addKnownSites(map);
    const pts = used.filter((u) => u.lat != null).map((u) => {
      L.circleMarker([u.lat, u.lon], { radius: 5 + Math.min(12, Math.sqrt(u.n) * 2.5), color: '#12354A', weight: 1.5, fillColor: '#F28B3D', fillOpacity: 0.9 })
        .bindTooltip(esc(`${u.name || ''}: ${nOf(u.n, 'tur', 'turer')}, ${nOf(u.pilots, 'pilot', 'piloter')}`)).addTo(map);
      return [u.lat, u.lon];
    });
    clubMapFit(map, pts);
  }

  // Hvor mange av klubbsporene som er analysert. Analysen går av seg selv på serveren (src/trackstats.js), så siden
  // viser bare framdriften, og teller på nytt hvert halve minutt så lenge den står åpen. Vises bare når det er spor igjen.
  async function clubStatsNote(stale) {
    let c;
    try { c = await ExtStats.count(); } catch { return; }
    if (stale() || !c.tracks || c.done >= c.tracks) return;
    const first = view.querySelector('section.card');
    if (!first) return;
    const text = (d) => `${num(d.done)} av ${num(d.tracks)} klubbspor er analysert (${num(Math.floor((100 * d.done) / d.tracks))} %).`;
    first.insertAdjacentHTML('beforebegin', `<section class="card" id="xsclub"><p><span class="small" id="xscn">${text(c)}</span></p>
      <p class="muted small">Sporene analyseres av seg selv på serveren, noen hvert minutt, og de fra Kråbøl, Sollifjellet og Bjerkvik først. Analysen gir avgang, høyde og termikk for hver tur, og brukes i statistikk, debrief og sammenligningen med været.</p></section>`);
    const tick = async () => {
      if (stale() || !$('#xscn')) return;
      try { const d = await ExtStats.count(); if (stale() || !$('#xscn')) return; $('#xscn').textContent = d.done >= d.tracks ? `Alle ${num(d.tracks)} klubbspor er analysert.` : text(d); if (d.done >= d.tracks) return; } catch { /* prøver igjen */ }
      setTimeout(tick, 30e3);
    };
    setTimeout(tick, 30e3);
  }

  // Klubbens timemål for året (satt av eieren under «Endre klubben»), med hvor langt de delte turene har kommet
  function goalHtml(club, year, sec) {
    const goal = club?.goalHours;
    if (!goal || year !== String(new Date().getFullYear())) return 'alle piloter';
    const h = sec / 3600, left = Math.max(0, goal - h);
    return `<progress class="goal" max="${goal}" value="${Math.min(h, goal)}" aria-label="${num(h, 0)} av ${num(goal)} timer"></progress>
      ${left ? `mål ${num(goal)} t, ${num(left, 0)} t igjen` : `målet på ${num(goal)} t er nådd`}`;
  }
  async function pageClub(yearArg) {
    const stale = pageToken();
    let cl = { club: null, members: [] };
    const allP = Store.allFlights(), xP = Store.ext.clubs().catch(() => []);
    allP.catch(() => {}); // brukes ikke når klubbpilotene vises
    try { cl = await Store.club.get(); } catch { /* vises uten klubbinfo */ }
    const join = cl.club ? '' : await joinCard();
    // Klubbpilotene fra kilden finnes bare hos den som har hentet dem, og kan da vises i stedet for de delte turene
    const xclubs = (await xP).filter((c) => c.pilots > 0);
    if (stale()) return;
    // Har du hentet klubbpiloter, viser klubbsiden dem som standard (alle i klubben, ikke bare brukerne av Flylogg).
    // «Delte turer» velges i bryteren øverst, og valget huskes.
    // ?klubb=<id> (fra profilen til en pilot) velger klubben og viser klubbpilotene
    const qClub = new URLSearchParams(location.hash.split('?')[1] || '').get('klubb');
    if (qClub && xclubs.some((c) => String(c.id) === qClub)) Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extClub: qClub, clubSrc: 'x' });
    if (xclubs.length && (Store.LS.get('prefs', {}).clubSrc ?? 'x') === 'x') return pageClubExt(cl, join, xclubs, yearArg, stale);
    const everything = await allP;
    if (stale()) return;
    const all = everything.filter(shared);
    const minePrivate = everything.filter((f) => isMine(f) && !shared(f)).length;
    const years = [...new Set(all.map((f) => f.date.slice(0, 4)))].sort().reverse();
    if (!years.length) years.push(String(new Date().getFullYear())); // ingen delte turer ennå
    const year = years.includes(yearArg) ? yearArg : years[0];
    const season = all.filter((f) => f.date.startsWith(year));
    const pilotsN = new Set(season.map(pilotKey)).size;
    const seasonSec = season.reduce((s, f) => s + (f.duration || 0), 0);
    const members = new Set(all.map(pilotKey)).size;

    // Topplister for sesongen
    const byPilot = new Map();
    season.forEach((f) => { const k = pilotKey(f); if (!byPilot.has(k)) byPilot.set(k, { name: pilotName(f), me: isMine(f), href: pilotHrefOf(f), l: [] }); byPilot.get(k).l.push(f); });
    const P = [...byPilot.values()].map((p) => {
      const pts = p.l.map((f) => f.stats?.score?.points || 0).sort((a, b) => b - a);
      return { ...p, xc: pts.slice(0, 6).reduce((s, v) => s + v, 0), n: p.l.length, days: new Set(p.l.map((f) => f.date)).size,
        sec: p.l.reduce((s, f) => s + (f.duration || 0), 0), alt: Math.max(0, ...p.l.map((f) => f.stats?.maxAlt || 0)), km: Math.max(0, ...p.l.map(flightKm)) };
    });
    const top = (title, key, fmt, sub) => `<div class="top"><h3>${title}</h3><ol>${[...P].filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 5)
      .map((p) => `<li class="${p.me ? 'mine' : ''}"><div><span>${nameLink(p.href, esc(p.name))}</span><b>${fmt(p[key], p)}</b></div></li>`).join('') || '<li class="muted">Ingen ennå</li>'}</ol>${sub || ''}</div>`;
    const siteCount = new Map(); season.forEach((f) => f.siteId && siteCount.set(f.siteId, (siteCount.get(f.siteId) || 0) + 1));
    const topSites = [...siteCount.entries()].sort((a, b) => b[1] - a[1]);
    const months = MONTHS.map((m, i) => ({ label: m, value: season.filter((f) => +f.date.slice(5, 7) === i + 1).length }));
    const recent = sortFlights([...all]).slice(0, 6);
    // Lengste turer siste dager (som forsiden til kilden). Finnes ingen, utvides vinduet.
    const lastN = (() => {
      for (const d of [7, 30, 90, 365]) {
        const from = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
        const l = all.filter((f) => f.date >= from && flightKm(f) > 0).sort((a, b) => flightKm(b) - flightKm(a)).slice(0, 10);
        if (l.length) return { d, l };
      }
      return { d: 0, l: [] };
    })();

    view.innerHTML = `${clubTabs('klubb', xclubs)}
      ${clubHead(cl, `${xclubs.length ? clubSrcSeg('fl') : ''}<span class="muted">${nOf(members, 'pilot', 'piloter')} med delte turer</span>
        <select id="cyear" aria-label="Velg år">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>`)}
      <section class="kpis">
        ${kpi('Turer', num(season.length), `sesongen ${year}`)}
        ${kpi('Flytid', hours(seasonSec) + ' t', goalHtml(cl.club, year, seasonSec))}
        ${kpi('Piloter', num(pilotsN), 'som har fløyet i år')}
        ${kpi('XC totalt', num(season.reduce((s, f) => s + flightKm(f), 0), 0) + ' km', `${nOf(season.filter((f) => flightKm(f) >= 15).length, 'tur', 'turer')} over 15 km`)}
      </section>
      <section class="card flush"><h2 class="pad">Lengste turer${lastN.d === 365 ? ' siste år' : lastN.d ? ` siste ${lastN.d} dager` : ''}</h2>
        ${lastN.l.length ? `<table class="tbl small"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th><th>Type</th><th class="r">km</th><th class="r">Tid</th></tr></thead><tbody>
          ${lastN.l.map((f) => `<tr data-href="#/tur/${f.id}" class="${isMine(f) ? 'mine' : ''}"><td class="nowrap">${tripLink(f.id, fmtDate(f.date))}</td><td>${nameLink(pilotHrefOf(f), esc(pilotName(f)))}</td><td>${nameLink(siteHrefOf(f.siteId), flightTitle(f))}</td><td>${catBadge(f.category)} ${esc(f.stats?.score?.type || '')}</td><td class="r"><b>${num(flightKm(f), 1)}</b></td><td class="r">${fmtDur(f.duration)}</td></tr>`).join('')}
        </tbody></table>` : '<p class="muted pad">Ingen delte turer med distanse det siste året.</p>'}</section>
      <div class="grid2">
        <section class="card"><h2>Turer per måned</h2>${Charts.bars(months, { unit: 'turer', decimals: 0, name: 'Turer per måned' })}
          <p class="muted small">Bare turer som er delt med klubben eller offentlig, telles.${minePrivate ? ` ${minePrivate} av dine turer er private og er ikke med. Synligheten endrer du på hver tur.` : ''}</p></section>
        <section class="card flush"><h2 class="pad">Startsteder ${year}</h2><div class="fsmap" id="cmapbox"><div id="cmap" class="cmap"></div></div>
          <table class="tbl small">${topSites.slice(0, 4).map(([s, n]) => `<tr><td>${nameLink(siteHrefOf(s), esc(siteName(s)))}</td><td class="r muted">${siteMain(s)?.ele != null ? num(siteMain(s).ele) + ' m' : ''}</td><td class="r">${nOf(n, 'tur', 'turer')}</td></tr>`).join('')}</table>
          <p class="muted small pad2">Oransje: startstedene som ble brukt i ${year}, større jo flere turer. Grå: andre kjente flysteder.</p></section>
      </div>
      ${join}${clubMembersCard(cl)}
      <section class="card"><h2>Sesongens toppliste <span class="muted small">${year}</span></h2>
        <div class="tops">
          ${top('Topp XC', 'xc', (v) => num(v, 1) + ' p', '<p class="muted small">Sum av de 6 beste turene, XContest-poeng.</p>')}
          ${top('Lengste tur', 'km', (v) => num(v, 1) + ' km')}
          ${top('Flest turer', 'n', (v, p) => `${nOf(v, 'tur', 'turer')} · ${nOf(p.days, 'dag', 'dager')}`)}
          ${top('Flest timer', 'sec', (v) => hours(v) + ' t')}
          ${top('Høyest', 'alt', (v) => num(v) + ' m')}
          <div class="top"><h3>Mest brukte startsteder</h3><ol>${topSites.slice(0, 5).map(([s, n]) => `<li><div><span>${nameLink(siteHrefOf(s), esc(siteName(s)))}</span><b>${nOf(n, 'tur', 'turer')}</b></div></li>`).join('')}</ol></div>
        </div></section>
      <section class="card flush"><h2 class="pad">Siste turer</h2>
        <div class="recent">${recent.map((f) => `<a href="#/tur/${f.id}"><b>${esc(pilotName(f))}</b><span>${flightTitle(f)} · ${fmtDate(f.date)}${f.start ? ', ' + fmtClock(f.start) : ''}</span>
          <em>${fmtDur(f.duration)}${flightKm(f) ? ' · ' + num(flightKm(f), 1) + ' km XC' : ''}</em></a>`).join('')}</div></section>
      <section class="card flush"><div class="card-head pad"><h2>Alle turer</h2><span class="sp"></span>
          <select id="fper" aria-label="Periode">${Object.entries(PERIODS).map(([k, v]) => `<option value="${k}" ${k === clubState.period ? 'selected' : ''}>${v === 'Sesongen' ? 'Sesongen ' + year : v}</option>`).join('')}</select>
          <select id="fcat" aria-label="Gren"><option value="">Alle grener</option>${Object.keys(CATS).map((c) => `<option ${c === clubState.cat ? 'selected' : ''}>${c}</option>`).join('')}</select>
          <select id="fsite" aria-label="Startsted"><option value="">Alle startsteder</option>${[...new Set(all.map((f) => f.siteId).filter(Boolean))].sort((a, b) => siteName(a).localeCompare(siteName(b), 'nb')).map((s) => `<option value="${esc(s)}" ${s === clubState.site ? 'selected' : ''}>${esc(siteName(s))}</option>`).join('')}</select>
          <select id="fpil" aria-label="Pilot"><option value="">Alle piloter</option>${[...new Map(all.map((f) => [pilotKey(f), pilotName(f)])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'nb')).map(([k, n]) => `<option value="${esc(k)}" ${k === clubState.pilot ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
        </div><div id="clist"></div></section>`;

    $('#cyear').onchange = (e) => { location.hash = '#/klubb/' + e.target.value; };
    bindClubSrc(); bindClubEdit(cl); bindJoin(); autoDarkLogos(); clubStatsNote(stale);
    const map = L.map('cmap');
    topoLayer().addTo(map);
    addKnownSites(map);
    const pts = topSites.filter(([s]) => siteMain(s)?.lat != null).map(([s, n]) => { const m = siteMain(s); L.circleMarker([m.lat, m.lon], { radius: 5 + Math.min(12, Math.sqrt(n) * 2.5), color: '#12354A', weight: 1.5, fillColor: '#F28B3D', fillOpacity: 0.9 }).bindTooltip(`${esc(m.siteName)}: ${nOf(n, 'tur', 'turer')}`).addTo(map); return [m.lat, m.lon]; });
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
      $('#clist').innerHTML = `<p class="muted small pad2">${nOf(l.length, 'tur', 'turer')} · ${hours(T.sec)} timer · ${num(T.km, 0)} km XC · ${nOf(new Set(l.map(pilotKey)).size, 'pilot', 'piloter')}. Klikk på en kolonne for å sortere.</p>
        <div class="hscroll"><table class="tbl clubtbl"><thead><tr><th>#</th>${sortHead(COLS, clubState, 's')}<th></th></tr></thead><tbody>
        ${l.slice(0, clubState.shown).map((f, i) => `<tr class="${isMine(f) ? 'mine' : ''}"><td class="muted">${i + 1}</td><td>${fmtDate(f.date)}${f.start ? ` <span class="muted">${fmtClock(f.start)}</span>` : ''}</td>
          <td><b>${nameLink(pilotHrefOf(f), esc(pilotName(f)))}</b></td><td>${nameLink(siteHrefOf(f.siteId), flightTitle(f))}</td><td>${catBadge(f.category)} ${esc(f.stats?.score?.type || (f.track ? '' : 'uten spor'))}</td>
          <td class="r">${flightKm(f) ? num(flightKm(f), 2) + ' km' : '–'}</td><td class="r"><b>${f.stats?.score ? num(f.stats.score.points, 2) : '–'}</b></td><td class="r">${fmtDur(f.duration)}</td>
          <td>${esc(val.glider(f))}</td><td class="nowrap"><a href="#/tur/${f.id}">Åpne</a>${f.track ? ` · <a href="#/dag/${f.date}">Dagen</a>` : ''}</td></tr>`).join('')}
        </tbody></table></div>
        ${l.length > clubState.shown ? `<p class="pad2"><button class="btn sm" id="more">Vis ${Math.min(40, l.length - clubState.shown)} til</button></p>` : ''}`;
      $$('#clist [data-s]').forEach((b) => b.onclick = () => { const focus = keepFocus($('#clist')); sortClick(clubState, b.dataset.s, ['pilot', 'site', 'glider', 'type']); renderList(); focus(); });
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

  const devSelect = (period) => `<select id="devp" aria-label="Periode">${Object.entries(DEV_PERIODS).map(([k, v]) => `<option value="${k}" ${k === period ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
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
    // Ingen turer i perioden: si det og vis veien videre, i stedet for en side med nuller og streker
    if (!s.flights) {
      view.innerHTML = `${pageTabs('oversikt', 'utvikling')}
        <header class="page-head"><div><h1>Utvikling</h1><div class="muted">Hva sporene dine viser, og hva du kan prøve neste gang</div></div>${devSelect(period)}</header>
        <section class="card">${all.length ? `<p>Ingen turer i perioden «${esc(DEV_PERIODS[period])}». Siste tur var ${fmtDate(sortFlights([...all])[0].date)}.</p><a class="btn primary" href="#/utvikling/all">Vis alle år</a>`
    : '<p>Her ser du stig, glid og distanse over tid når du har turer med spor i loggen.</p><a class="btn primary" href="#/logg">Logg tur</a>'}</section>`;
      $('#devp').onchange = (e) => { location.hash = '#/utvikling/' + e.target.value; };
      return;
    }
    const flightLinks = (ids) => ids && ids.length ? `<div class="small">Eksempler: ${ids.map((id) => { const f = all.find((x) => x.id === id); return f ? `<a href="#/tur/${f.id}">${fmtDate(f.date)} ${esc(flightTitle(f))}</a>` : ''; }).join(' · ')}</div>` : '';
    view.innerHTML = `${pageTabs('oversikt', 'utvikling')}
      <header class="page-head"><div><h1>Utvikling</h1><div class="muted">Hva sporene dine viser, og hva du kan prøve neste gang</div></div>
        ${devSelect(period)}</header>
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
    const regLaunch = REGISTER.filter((s) => s.kind === 'launch');
    const withTo = all.filter((f) => f.stats?.to);
    const P = (f) => ({ lat: f.stats.to[0], lon: f.stats.to[1] });
    // Starter som ikke ligger ved et flysted på registeret
    const outside = withTo.filter((f) => !nearest(regLaunch, P(f), 400));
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
    // Høyde fra terrengmodellen, navneforslag fra appen for steder uten navn
    const [eles, pg] = await Promise.all([
      SiteLookup.elevation(props.flatMap((p) => [p, p.landing || p])),
      SiteLookup.appSites(props.map((p) => ({ lat: p.lat, lon: p.lon })), 400).catch(() => []),
    ]);
    // Nærmeste startsted i flystedsdatabasen fra kilden (innen 400 m)
    const fldb = await Promise.all(props.map((p) => Store.flSites.near(p.lat, p.lon, 0.4).then((r) => r.sites.map((x) => ({ ...x, d: Analysis.dist(p, x) })).filter((x) => x.d <= 400).sort((a, b) => a.d - b.d)[0] || null).catch(() => null)));
    props.forEach((p, i) => {
      p.ele = eles[i * 2]; p.ldEle = p.landing ? eles[i * 2 + 1] : null;
      p.pg = pg[i] || null; p.fldb = fldb[i]; if (!p.name && p.fldb) p.name = p.fldb.name; if (!p.name && p.pg) p.name = p.pg.name;
      p.sel = p.fl.length >= 2;
    });
    // Starter langt fra flystedet de er koblet til: trolig feil startsted
    const far = withTo.filter((f) => f.siteId && !isCustomSite(f.siteId)).map((f) => ({ f, d: Analysis.dist(P(f), siteMain(f.siteId) || P(f)) })).filter((x) => x.d > 1500).sort((a, b) => b.d - a.d);
    // Turer uten spor og uten startsted, gruppert etter startstedet hos kilden
    const groups = new Map();
    all.filter((f) => !f.siteId && !f.track).forEach((f) => { const k = f.extRef?.startId ? 'fl' + f.extRef.startId : 'n' + f.launchName; if (!groups.has(k)) groups.set(k, { name: f.launchName, startId: f.extRef?.startId || null, fl: [] }); groups.get(k).fl.push(f); });
    const noSite = [...groups.values()].sort((a, b) => b.fl.length - a.fl.length);

    function draw() {
      const sel = props.filter((p) => p.sel);
      view.innerHTML = `
        <header class="page-head"><h1><a class="crumb" href="#/flysteder">Flysteder</a> › Bygg opp startsteder</h1></header>
        <div class="kpis">
          ${kpi('Starter med spor', num(withTo.length), `${num(withTo.length - outside.length)} ved et flysted på ${REG_NAME}`)}
          ${kpi('Startsteder som mangler der', num(props.length), `${num(outside.length)} turer · ${props.filter((p) => p.fl.length >= 2).length} med minst to turer`)}
          ${kpi('Turer uten startsted', num(noSite.reduce((s, g) => s + g.fl.length, 0)), `${noSite.length} steder uten koordinater`)}
          ${kpi('Mulig feil startsted', num(far.length), 'start over 1,5 km fra flystedet')}
        </div>
        <section class="card flush"><div class="card-head"><h2>Startsteder som mangler på ${REG_NAME}</h2><span class="sp"></span>
          <button class="btn sm" id="tuse" title="Flytter dine egne startsteder til der du faktisk starter">Bruk posisjonen fra sporene</button>
          <button class="btn sm primary" id="tgeo">Last ned GeoJSON (${sel.length})</button></div>
          <div id="tmap" class="smap" style="height:320px"></div>
          <p class="muted small pad">Posisjonen er medianen av startpunktene i sporene dine, og retningene er der du har startet minst hver femte gang.
            Høyden er fra terrengmodellen (${esc(window.Src.label('geo.elevation', 'høydeoppslaget'))}), høydeforskjellen er til den vanligste landingen. GeoJSON-fila har samme felter som
            ${REG_NAME}, merket <code>reviewed: false</code> og <code>source: flylogg</code>, så stedene kan gjennomgås før de legges inn.</p>
          <div class="hscroll"><table class="tbl"><thead><tr><th></th><th>Navn</th><th class="r">Turer</th><th>År</th><th>Retning</th><th class="r">Høyde</th><th class="r">Høydeforskjell</th><th>Nå koblet til</th></tr></thead><tbody>
          ${props.map((p, i) => `<tr><td>${cbx(`data-sel="${i}" aria-label="Velg ${esc(p.name || 'startstedet')}" ${p.sel ? 'checked' : ''}`)}</td>
            <td><input class="tname" aria-label="Navn på startstedet" data-name="${i}" value="${esc(p.name)}" placeholder="Navn …"></td>
            <td class="r"><a href="#" data-zoom="${i}">${p.fl.length}</a></td><td class="nowrap">${p.from === p.to ? p.from : p.from + '–' + p.to}</td>
            <td>${p.dirs.join(', ') || '–'}</td><td class="r">${p.ele != null ? p.ele + ' m' : '–'}</td>
            <td class="r">${p.ele != null && p.ldEle != null ? Math.max(0, p.ele - p.ldEle) + ' m' : '–'}</td>
            <td>${p.cur ? `${esc(p.cur.siteName)} <span class="badge">${esc(p.cur.source || 'eget')}</span>` : '<span class="muted">ingen</span>'}${p.pg && p.pg.name !== p.name ? `<div class="muted small">appRef: ${esc(p.pg.name)}</div>` : ''}${p.fldb ? `<div class="muted small">${EXT_NAME}: ${p.fldb.url ? `<a href="${esc(p.fldb.url)}" target="_blank" rel="noopener">${esc(p.fldb.name)}</a>` : esc(p.fldb.name)} (${num(p.fldb.d)} m)</div>` : ''}</td></tr>`).join('')}
          </tbody></table></div>
        </section>
        ${noSite.length ? `<section class="card flush"><div class="card-head"><h2>Turer uten startsted</h2><span class="sp"></span><span class="muted small">uten spor, og uten koordinater på ${EXT_NAME}</span></div>
          <table class="tbl"><tbody>${noSite.map((g, i) => `<tr><td>${esc(g.name)}</td><td class="r">${g.fl.length} turer</td><td class="r"><button class="btn sm" data-place="${i}">Plasser på kart</button></td></tr>`).join('')}</tbody></table>
          <p class="muted small pad">Plasserer du et startsted, får alle turene fra det samme startstedet på ${EXT_NAME} det.</p></section>` : ''}
        ${far.length ? `<details class="hn-fold"><summary>${far.length} turer starter over 1,5 km fra flystedet de er koblet til</summary><div class="hscroll"><table class="tbl small"><tbody>
          ${far.slice(0, 60).map((x) => `<tr><td class="nowrap"><a href="#/tur/${esc(x.f.id)}">${esc(x.f.date)}</a></td><td>${esc(siteName(x.f.siteId))}</td><td class="r">${num(x.d / 1000, 1)} km unna</td></tr>`).join('')}</tbody></table></div></details>` : ''}
        <dialog id="pdlg" class="wide-dlg"><form method="dialog">
          <div class="pdlg-head"><h2 id="ptitle"></h2><span class="sp"></span><button class="btn sm" type="button" id="pfull" title="Fullskjerm">⛶ Fullskjerm</button></div>
          <p class="muted small">Klikk der startstedet er, eller skriv inn koordinatene. Bytt til flyfoto eller terreng øverst til høyre i kartet. Søket bruker ${esc(window.Src.label('geo.search', 'stedssøket'))}.</p>
          <p class="prow"><label class="pname">Navn<input id="pname" maxlength="80"></label></p>
          <p class="prow"><input id="pq" aria-label="Søk etter startsted eller sted" placeholder="Søk etter startsted eller sted …"> <button class="btn sm" type="button" id="pgo">Søk</button>
            <input id="pcoord" aria-label="Koordinater" placeholder="Koordinater, f.eks. 68.4312, 17.4521 eller 68°25'52&quot;N 17°27'07&quot;E"> <button class="btn sm" type="button" id="pcgo">Gå til</button></p>
          <div id="phits" class="phits"></div>
          <div id="pmap" class="pmap"></div>
          <p><button class="btn primary" value="ok" id="pok" disabled>Lagre startsted</button> <button class="btn" value="cancel">Avbryt</button> <span class="muted small" id="ppos"></span></p>
        </form></dialog>`;
      // Kart over forslagene
      const map = L.map('tmap');
      topoLayer().addTo(map);
      mapFullscreen($('#tmap'), map);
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
      // Egne startsteder (fra kilden, kartdataene o.l.) flyttes til der sporene viser at du starter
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
        // Første ord, uten parenteser, gir som regel treff også når navnet hos kilden er langt eller feil
        $('#pq').value = group.name.replace(/\(.*$|«|»/g, '').replace(/[.]{2,}.*$/, '').trim();
        $('#pdlg').showModal();
        if (!pm) {
          pm = L.map('pmap');
          const layers = pickLayers();
          Object.values(layers)[0].addTo(pm);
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
        // Først i flystedsdatabasen fra kilden: et treff gir navn og posisjon på startstedet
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
          const r = await SiteLookup.search(q);
          if (r) pm.setView([r.lat, r.lon], 13); else toast('Fant ikke stedet. Zoom inn og klikk selv.');
        } catch { toast('Søket feilet. Zoom inn og klikk selv.'); }
      });
      $('#pok') && ($('#pok').onclick = async (e) => {
        if (!pick || !group) { e.preventDefault(); return; }
        const name = $('#pname').value.trim() || group.name.trim();
        const own = Store.LS.get('sites', []), pr = Store.LS.get('prefs', {}), map = { ...(pr.extSites || {}) };
        // Et startsted som finnes fra før (samme oppføring i flystedsdatabasen, eller innen 300 m), brukes i stedet for et nytt.
        // Da slås en dublett hos kilden sammen med det riktige startstedet.
        const known = (chosen && map[chosen.startId] && siteMain(map[chosen.startId]) && map[chosen.startId])
          || (LAUNCHES.length ? (nearest(LAUNCHES, pick, 300) || {}).site : null);
        let siteId = known, siteLabel = known ? siteName(known) : name;
        if (!known) {
          const [ele] = await SiteLookup.elevation([pick]);
          const site = { site: 'egen-' + Store.uid(), siteName: name, kind: 'launch', name: 'Start', main: true, lat: +pick.lat.toFixed(5), lon: +pick.lon.toFixed(5), ele: chosen?.ele ?? ele,
            custom: true, source: chosen ? EXT_NAME : 'plassert', sourceType: chosen ? 'ext' : null, extStartId: chosen ? chosen.startId : group.startId, createdAt: Date.now() };
          own.push(site); Store.LS.set('sites', own); loadSites(); siteId = site.site;
        }
        if (group.startId) map[group.startId] = siteId;
        if (chosen) map[chosen.startId] = siteId;
        Store.LS.set('prefs', { ...pr, extSites: map });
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
  // Vinger uten modell kobles til vingeregisteret ut fra navnet og skrivemåtene, når koblingen er sikker. Vinger der
  // brukeren selv har valgt eller fjernet modellen (modelSet), røres ikke. Navnene på modellene huskes til lenkene.
  async function linkModels(stale) {
    const ws = wings(), todo = ws.filter((w) => !w.model && !w.modelSet).slice(0, 50);
    const known = Store.LS.get('prefs', {}).wingModelNames || {};
    const missing = ws.some((w) => w.model && !known[w.model]);
    if (!todo.length && !missing) return;
    const r = await Store.wingModels(todo.length ? todo.map((w) => w.name) : ws.filter((w) => w.model).map((w) => w.name).slice(0, 1)).catch(() => null);
    if (!r || stale()) return;
    const names = { ...known };
    for (const m of r.models) if (ws.some((w) => w.model === m.id)) names[m.id] = `${m.brand} ${m.model}`;
    let n = 0;
    (r.match || []).forEach((x, i) => {
      const w = todo[i]; if (!w || !x.id) return;
      w.model = x.id; n++;
      const m = r.models.find((y) => y.id === x.id); if (m) names[m.id] = `${m.brand} ${m.model}`;
    });
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), wingModelNames: names });
    if (n) Store.saveWings(ws);
    if (n || Object.keys(names).length !== Object.keys(known).length) route();
  }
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
    // Vingenavn i turene dine som ikke er koblet til en vinge (eldre importer, eller valgt bort i gjennomgangen)
    const loose = new Map();
    all.filter((f) => !f.wingId && clean(f.gliderInFile)).forEach((f) => {
      const k = normWing(f.gliderInFile);
      if (!loose.has(k)) loose.set(k, { name: f.gliderInFile.replace(/\s+/g, ' ').trim(), names: new Set(), list: [] });
      const g = loose.get(k); g.names.add(f.gliderInFile); g.list.push(f);
    });
    const looseList = [...loose.values()].sort((a, b) => b.list.length - a.list.length).slice(0, 30);
    const looseCard = looseList.length ? `<section class="card flush" id="loose"><div class="card-head pad"><h2>Vingenavn som ikke er koblet</h2><span class="sp"></span><span class="muted small">${nOf(looseList.length, 'navn', 'navn')} · ${nOf(looseList.reduce((x, g) => x + g.list.length, 0), 'tur', 'turer')}</span></div>
        <div class="hscroll"><table class="tbl"><thead><tr><th>Navn i sporfilene</th><th class="r">Turer</th><th>Koble til</th><th></th></tr></thead><tbody>
        ${looseList.map((g, i) => { const m = matchWing(g.name); return `<tr><td><b>${esc(g.name)}</b></td><td class="r">${g.list.length}</td>
          <td><select data-lw="${i}" aria-label="Koble ${esc(g.name)} til vinge"><option value="__new">＋ Opprett som ny vinge</option>${ws.map((w) => `<option value="${w.id}" ${m && m.id === w.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></td>
          <td class="r"><button class="btn sm" data-lwgo="${i}">Koble</button></td></tr>`; }).join('')}
        </tbody></table></div><p class="muted small pad">Navnene står i sporfilene, men turene har ingen vinge, så de mangler i statistikken per vinge og i sjekkvarselet. Er navnet en sele eller et instrument, kan du la det stå.</p></section>` : '';
    // Modellen i vingeregisteret (w.model): valgt i skjemaet, eller koblet ut fra navnet når koblingen er sikker (linkModels)
    const reg = (Store.LS.get('prefs', {}).wingModelNames || {});
    const regLink = (w) => (w.model ? ` <a class="muted small" href="#/vinger/${encodeURIComponent(w.model)}" title="Alle klubbpilotene som flyr modellen">${esc(reg[w.model] || 'i registeret')}</a>` : '');
    const nameCell = (w) => `<a href="#/turer/vinge/${encodeURIComponent(w.id)}" title="Turene med denne vingen"><b>${esc(w.name)}</b></a> ${catBadge(w.category)}${w.type ? ` <span class="badge">${WING_TYPES[w.type]}</span>` : ''}${w.cls ? ` <span class="muted small">${esc(w.cls)}</span>` : ''}${regLink(w)}`;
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
      ${looseCard}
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
        <label class="wide">Modell i vingeregisteret<input name="wmodel" list="wmodels" placeholder="Skriv merke eller modell, f.eks. Ozone Rush 6" autocomplete="off"><span class="muted small" id="wmhint">Velg fra lista, så fylles klassen inn. Finnes ikke vingen, skriver du navnet under.</span></label>
        <datalist id="wmodels"></datalist>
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
        <label>Størrelse i 3D<select name="size3d"><option value="">Fra navnet</option></select></label>
        <label class="wide">Farge i 3D<select name="col3d"><option value="">Produsentens standard</option></select><span class="muted small" id="col3hint">Fargevalgene produsenten har for modellen. Vingen vises med denne fargen i 3D-avspillingen.</span></label>
        <label data-col3>Hovedfarge<input type="color" name="col3a" value="#c8f238"></label>
        <label data-col3>Aksentfarge<input type="color" name="col3b" value="#12354a"></label>
        <div class="wide row-actions"><button class="btn" value="cancel" formnovalidate>Avbryt</button><span class="sp"></span><button class="btn primary" value="ok">Lagre</button></div>
      </form></dialog>`;
    let editing = null;
    const form = $('#wf');
    // Vingeregisteret til valget av modell. Navnet i lista er «Merke Modell».
    let regModels = [];
    const regName = (m) => `${m.brand} ${m.model}`;
    const regLabel = (m) => regName(m) + (m.cls && REG_CLS[m.cls] ? ` (${REG_CLS[m.cls]}${m.checked ? '' : ', klasse ikke kontrollert'})` : '');
    Store.wingModels().then((r) => {
      regModels = r.models || [];
      const dl = $('#wmodels'); if (dl) dl.innerHTML = regModels.map((m) => `<option value="${esc(regName(m))}" label="${esc(regLabel(m))}"></option>`).join('');
    }).catch(() => {});
    const REG_CLS = { A: 'EN-A', B: 'EN-B', C: 'EN-C', D: 'EN-D', CCC: 'CCC' };
    form.elements.wmodel.onchange = () => {
      const m = regModels.find((x) => regName(x).toLowerCase() === form.elements.wmodel.value.trim().toLowerCase());
      if (!m) return;
      if (!form.elements.wname.value.trim() || !editing) form.elements.wname.value = regName(m);
      // Bare kontrollert klasse fylles inn. Ellers står den som hint, så piloten sjekker den selv.
      if (REG_CLS[m.cls] && m.checked) form.elements.cls.value = REG_CLS[m.cls];
      $('#wmhint').textContent = REG_CLS[m.cls] && !m.checked ? `Registeret har ${REG_CLS[m.cls]}, men klassen er ikke kontrollert. Sjekk merket på vingen og fyll den inn selv.` : 'Velg fra lista, så fylles klassen inn. Finnes ikke vingen, skriver du navnet under.';
      if (m.kind === 'SPG' || m.kind === 'PG') form.elements.category.value = m.kind === 'SPG' ? 'SPG' : 'PG';
      if (m.cls === 'M') form.elements.type.value = 'mini';
    };
    // Fargen i 3D: produsentens fargevalg for modellen (fra registeret over formene), eller egne farger
    const syncCol3 = () => $$('#wf [data-col3]').forEach((el) => { el.hidden = form.elements.col3d.value !== '__own'; });
    let col3Seq = 0;
    async function loadCol3(cur, curSize = form.elements.size3d.value) {
      const seq = ++col3Seq, m = regModels.find((x) => regName(x).toLowerCase() === form.elements.wmodel.value.trim().toLowerCase());
      const text = form.elements.wname.value.trim() || (m ? regName(m) : '');
      const sel = form.elements.col3d;
      const shape = text || m ? await Store.wingShapes([{ text, model: m ? m.id : null }]).then((x) => x[0]).catch(() => null) : null;
      if (seq !== col3Seq) return;
      const names = shape && shape.colorSrc !== 'ingen' ? shape.colors.map((c) => c.n) : [];
      const ss = form.elements.size3d, sizes = (shape && shape.sizes) || [];
      ss.replaceChildren(new Option(shape && shape.size && sizes.length ? `Fra navnet (${shape.size})` : 'Fra navnet', ''), ...sizes.map((n) => new Option(n, n)));
      ss.value = sizes.includes(curSize) ? curSize : '';
      sel.replaceChildren(new Option(names.length ? `Produsentens standard (${names[0]})` : 'Produsentens standard', ''), ...names.map((n) => new Option(n, n)), new Option('Egne farger', '__own'));
      if (typeof cur === 'string' && names.includes(cur)) sel.value = cur;
      else if (cur && typeof cur === 'object' && Array.isArray(cur.c)) { sel.value = '__own'; form.elements.col3a.value = cur.c[0] || '#c8f238'; form.elements.col3b.value = cur.c[1] || '#12354a'; }
      else sel.value = '';
      $('#col3hint').textContent = names.length ? `${names.length} fargevalg fra produsenten.${shape.known ? '' : ' Målene for modellen mangler, så formen er en standardform.'}` : 'Ingen fargevalg for modellen i registeret ennå. Velg egne farger, eller la den få sporfargen.';
      syncCol3();
    }
    const curCol3 = () => (form.elements.col3d.value === '__own' ? { c: [form.elements.col3a.value, form.elements.col3b.value] } : form.elements.col3d.value);
    form.elements.col3d.onchange = syncCol3;
    form.elements.wname.addEventListener('change', () => loadCol3(curCol3()));
    form.elements.wmodel.addEventListener('change', () => loadCol3(curCol3()));
    const syncOwn = () => $$('#wf [data-own]').forEach((el) => { el.hidden = form.elements.ownership.value !== 'egen'; });
    form.elements.ownership.onchange = syncOwn;
    const openWing = (w) => {
      editing = w ? w.id : null;
      $('#wft').textContent = w ? 'Endre vinge' : 'Ny vinge';
      const v = w || { ownership: 'egen', category: 'PG', since: today, lastCheck: today, checkMonths: 24, aliases: [] };
      form.elements.wname.value = v.name || ''; for (const k of ['category', 'cls', 'type', 'since', 'until', 'lastCheck', 'checkMonths', 'ld']) form.elements[k].value = v[k] ?? '';
      form.elements.ownership.value = ownOf(v); form.elements.aliases.value = (v.aliases || []).join(', ');
      const cur = v.model && regModels.find((x) => x.id === v.model);
      form.elements.wmodel.value = cur ? regName(cur) : '';
      syncOwn(); loadCol3(v.colors3d || '', v.size3d || ''); $('#dlg').showModal();
    };
    $('#add').onclick = () => openWing(null);
    $$('[data-lwgo]').forEach((b) => b.onclick = async () => {
      const g = looseList[+b.dataset.lwgo], v = $(`[data-lw="${b.dataset.lwgo}"]`).value;
      let target;
      if (v === '__new') target = wingFromFiles(g);
      else { const list = wings(); target = list.find((w) => w.id === v); if (!target) return; target.aliases = [...new Set([...(target.aliases || []), ...g.names])]; Store.saveWings(list); }
      b.disabled = true;
      for (const f of g.list) { f.wingId = target.id; await Store.putFlight(f); }
      toast(`${nOf(g.list.length, 'tur', 'turer')} koblet til ${target.name}`); route();
    });
    $$('[data-edit]').forEach((b) => b.onclick = () => openWing(ws.find((w) => w.id === b.dataset.edit)));
    form.onsubmit = (e) => {
      if (e.submitter && e.submitter.value === 'cancel') return;
      const d = Object.fromEntries(new FormData(form));
      const list = wings();
      let w = editing && list.find((x) => x.id === editing);
      if (!w) { w = { id: 'w-' + Store.uid() }; list.push(w); }
      const egen = d.ownership === 'egen';
      const pick = regModels.find((x) => regName(x).toLowerCase() === String(d.wmodel || '').trim().toLowerCase());
      // Tomt felt fjerner koblingen, og den kobles ikke av seg selv igjen
      if (pick) { w.model = pick.id; w.modelSet = true; } else if (!String(d.wmodel || '').trim() && w.model) { delete w.model; w.modelSet = true; }
      Object.assign(w, { name: d.wname.trim(), ownership: d.ownership, ownershipSet: true, category: d.category, cls: d.cls.trim(), type: d.type || '', ld: d.ld ? +d.ld : null,
        aliases: d.aliases.split(',').map((x) => x.trim()).filter(Boolean),
        since: egen ? d.since || null : null, until: egen ? d.until || '' : '', lastCheck: egen ? d.lastCheck || d.since || null : null,
        checkMonths: +d.checkMonths || 24, active: egen && !d.until });
      if (d.size3d) w.size3d = d.size3d; else delete w.size3d;
      if (d.col3d === '__own') w.colors3d = { c: [d.col3a, d.col3b] }; else if (d.col3d) w.colors3d = d.col3d; else delete w.colors3d;
      Store.saveWings(list); route();
    };
    $$('[data-check]').forEach((b) => b.onclick = () => { const l = wings(); l.find((w) => w.id === b.dataset.check).lastCheck = today; Store.saveWings(l); toast('Sjekk registrert i dag'); route(); });
    bindGear();
    linkModels(stale);
  }

  // ---------- Flysteder ----------
  // Land, fylke og kommune per startsted, slått opp fra koordinatene én gang og lagret (kv «siteRegions»).
  // Kommune og fylke fra geo.muni innenfor området til tjenesten, ellers geo.reverse, høyst én forespørsel i sekundet (js/sitelookup.js).
  const regionOf = (id) => (Store.LS.get('siteRegions', {}) || {})[id] || null;
  // Oppslaget kan ta minutter og fortsetter når siden forlates. Siden som venter på det, slippes da (cleanup), ellers ble
  // hvert besøk med kart og lister liggende i minnet til oppslaget var ferdig.
  let regionJob = false;
  const regionSubs = new Set();
  function lookupRegions(ids, sub) {
    regionSubs.add(sub); cleanup.push(() => regionSubs.delete(sub));
    if (!regionJob) runRegions(ids);
  }
  // Egen funksjon, så oppslaget ikke holder på siden som startet det
  function runRegions(ids) {
    regionJob = true;
    (async () => {
      const cache = { ...(Store.LS.get('siteRegions', {}) || {}) };
      const todo = ids.filter((id) => !cache[id] && siteMain(id));
      let n = 0;
      for (const id of todo) {
        const m = siteMain(id);
        let r = null;
        try { r = await SiteLookup.region(m); } catch { /* prøves igjen neste gang */ }
        if (r) { cache[id] = r; if (++n % 10 === 0) Store.LS.set('siteRegions', cache); }
        regionSubs.forEach((s) => s.progress?.(todo.indexOf(id) + 1, todo.length));
      }
      if (n) Store.LS.set('siteRegions', cache);
      return n;
    })().catch((e) => { console.error(e); return 0; }).then((n) => {
      regionJob = false;
      const subs = [...regionSubs]; regionSubs.clear();
      subs.forEach((s) => s.done(n));
    });
  }
  const siteLink = (id, label) => id ? `<a href="#/flysted/${encodeURIComponent(id)}">${label ?? esc(siteName(id))}</a>` : esc(label || '');

  // ---------- Oppgaver for lokal flying ----------
  // Oppgavene lages her, flys med XCTrack (QR-kode eller .xctsk), og turene scores mot dem (js/tasks.js). Lagres under
  // «tasks» i kv, bare for deg (src/tasks.js).
  const tasksList = () => Store.LS.get('tasks', []);
  const saveTasks = (l) => Store.LS.save('tasks', l);
  const ROLE_COLOR = { takeoff: '#7A8A99', sss: '#2E7D32', tp: '#F28B3D', ess: '#00838F', goal: '#C62828' };
  const taskKm = (t) => (Tasks.complete(t) ? Tasks.optimize(t).m : 0);
  // Turer som tok av nær oppgaven: innen 5 km fra første punkt
  const nearTask = (t, p) => !!t.tps[0] && Tasks.dist(t.tps[0], p) <= 5000;
  const bestAttempt = (t) => {
    const l = (t.attempts || []).filter((a) => a.started);
    return l.filter((a) => a.made).sort((a, b) => a.sec - b.sec)[0] || l.sort((a, b) => b.tagged - a.tagged || b.km - a.km)[0] || null;
  };
  const attemptText = (a) => (!a ? '–' : !a.started ? 'Ikke startet' : a.made ? `I mål på ${fmtDur(a.sec)}${a.kmh ? ` · ${num(a.kmh, 1)} km/t` : ''}` : `${num(a.km, 1)} km · ${a.tagged} av ${a.of} punkter`);
  // Lagrer forsøket på oppgaven. Gir true når noe ble endret.
  function putAttempt(t, f, r) {
    const a = { flight: f.id, date: f.date, ...r };
    const l = (t.attempts || []).filter((x) => x.flight !== f.id);
    const before = (t.attempts || []).find((x) => x.flight === f.id);
    if (before && JSON.stringify(before) === JSON.stringify(a)) return false;
    t.attempts = [...l, a].sort((x, y) => (y.date > x.date ? 1 : -1)).slice(0, Tasks.LIMITS.attempts);
    return true;
  }
  const trackPoints = (an) => an.points.slice(an.takeoffIdx ?? 0, (an.landingIdx ?? an.points.length - 1) + 1);

  // Kortet på tursiden: turen scoret mot oppgavene som starter nær avgangen
  async function taskCard(f, an) {
    const box = $('#taskres');
    if (!box || !an.hasTime) return;
    const list = tasksList(), near = list.filter((t) => Tasks.complete(t) && nearTask(t, an.takeoff));
    if (!near.length) { box.remove(); return; }
    let changed = false;
    const rows = near.map((t) => {
      const r = Tasks.score(t, trackPoints(an));
      if (putAttempt(t, f, r)) changed = true;
      const others = (t.attempts || []).filter((a) => a.flight !== f.id && a.made);
      const best = others.sort((a, b) => a.sec - b.sec)[0];
      return `<tr><td><a href="#/oppgaver/${esc(t.id)}">${esc(t.name)}</a><div class="muted small">${km(taskKm(t))}</div></td><td>${esc(attemptText(r))}</td>
        <td class="muted">${best ? (r.made && r.sec <= best.sec ? '<b>Beste tid</b>' : `Beste: ${fmtDur(best.sec)}`) : 'Første gang i mål' + (r.made ? '' : ' er ikke nådd')}</td></tr>`;
    });
    box.innerHTML = `<section class="card"><h2>Oppgaver</h2>
      <table class="tbl small"><thead><tr><th>Oppgave</th><th>Denne turen</th><th>Tidligere</th></tr></thead><tbody>${rows.join('')}</tbody></table>
      <p class="muted small">Turen er scoret mot oppgavene dine som starter nær avgangen. Start er siste gang du krysset startsylinderen før du tok resten.</p></section>`;
    if (changed && isOwner(f) && isMine(f)) await saveTasks(list).catch((e) => console.warn('Oppgaver', e.message));
  }

  // Startstedene du har flydd fra og som har posisjon, flest turer først
  let sugFlights = [];
  function sugSites() {
    const c = new Map(); for (const f of sugFlights) if (f.siteId) c.set(f.siteId, (c.get(f.siteId) || 0) + 1);
    return [...c.keys()].filter((s) => siteMain(s)?.lat != null).sort((a, b) => c.get(b) - c.get(a));
  }
  // Varselet fra serveren (GET /api/forecast) gjøres om til timene Tasks.suggest bruker
  const fcHours = (j) => (j.hours || []).map((h) => ({ hour: h.hour, wind: h.wind10 ?? h.wind, dir: h.dir10 ?? h.dir, gust: h.gust, wind850: h.wind850, dir850: h.dir850,
    base: h.base ?? h.cloudBase, precip: h.precip, lowCloud: h.lowCloud }));
  const LEVEL_TEXT = { enkel: 'Enkel', middels: 'Middels', vanskelig: 'Vanskelig' };
  // Luftrommet langs en rute, i ruter på 1° nord–sør og 2° øst–vest som dekker alle punktene, husket i fanen. Hver rute
  // spørres for seg, så et vendepunkt langt unna gir et nytt utsnitt. complete er bare true når alle rutene er hentet og
  // tjenesten sier at dekningen er full; ellers sier siden at dekningen er ufullstendig, aldri at det ikke er noe.
  const zoneCache = new Map();
  const AIR_CELLS = 12;
  function airCells(pts) {
    const ks = new Set();
    for (const p of pts) {
      for (const dy of [-0.05, 0.05]) for (const dx of [-0.1, 0.1]) ks.add(`${Math.floor(p.lat + dy)}:${Math.floor((p.lon + dx) / 2) * 2}`);
    }
    return [...ks].sort();
  }
  function airCell(k) {
    if (!zoneCache.has(k)) {
      const [y, x] = k.split(':').map(Number);
      zoneCache.set(k, Store.airspace([x, y, x + 2, y + 1]).then((j) => ({ at: j.at, zones: j.zones || [], credit: j.credit, controlCredit: j.controlCredit, notice: j.notice, stale: !!j.stale, missing: !!j.missing, coverage: j.coverage || 'unknown', truncated: !!j.truncated, old: !!j.old }),
        () => { zoneCache.delete(k); return { at: null, zones: [], failed: true, coverage: 'unknown' }; }));
    }
    return zoneCache.get(k);
  }
  // NOTAM rundt en oppgave (GET /api/notams). Mangler de eller er de gamle, står det, aldri at det ikke finnes noen.
  // Bygd som elementer, og teksten settes som tekst.
  // Tidsrommet: neste 48 timer som standard (valget huskes). Det som er utenfor, står under «Utenfor tidsrommet».
  const NOTAM_WHEN = [['now', 'nå'], ['48h', 'neste 48 timer'], ['today', 'i dag'], ['tomorrow', 'i morgen'], ['7d', 'neste 7 dager'], ['all', 'alle tider']];
  function notamWindow(kind, now = Date.now()) {
    const H = 3600e3, day = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
    if (kind === 'all') return null;
    if (kind === 'now') return [now, now];
    if (kind === '7d') return [now, now + 7 * 24 * H];
    if (kind === 'today') return [now, day(now) + 24 * H];
    if (kind === 'tomorrow') { const s0 = day(day(now) + 36 * H); return [s0, day(s0 + 36 * H)]; }
    return [now, now + 48 * H];
  }
  const notamIn = (x, w) => !w || ((!x.starts || Date.parse(x.starts) <= w[1]) && (!x.ends || Date.parse(x.ends) >= w[0]));
  let lastNotams = null;
  function notamBox(n) {
    lastNotams = n;
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const box = mk('div', 'notams');
    let kind = localStorage.getItem('flights.notamWhen') || '48h';
    if (!NOTAM_WHEN.some(([k]) => k === kind)) kind = '48h';
    const utc = (iso) => new Date(iso).toLocaleString('nb-NO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
    const tail = () => {
      box.append(' ', n?.notice || 'Sjekk alltid offisielle NOTAM før flyging.');
      if (n?.credit?.label) { const a = mk(n.credit.href ? 'a' : 'span', null, n.credit.label); if (n.credit.href) { a.href = n.credit.href; a.target = '_blank'; a.rel = 'noopener'; } box.append(' ', a, '.'); }
    };
    if (!n || n.missing) { box.append(mk('b', null, 'NOTAM mangler nå: tjenesten svarer ikke.')); tail(); return box; }
    if (!n.available) { box.append(mk('b', null, 'NOTAM vises ikke her ennå.')); tail(); return box; }
    const age = n.updatedAt ? `oppdatert kl. ${new Date(n.updatedAt).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' })}` : 'aldri oppdatert';
    if (n.stale) box.append(mk('b', null, `NOTAM kan være utdatert (${age}).`), ' ');
    if (!n.notams.length) box.append(`Fant ingen NOTAM rundt oppgaven i våre data${n.stale ? '' : ` (${age})`}, men de kan mangle.`);
    else {
      const now = Date.now(), win = notamWindow(kind, now), active = (x) => notamIn(x, [now, now]);
      const sorted = [...n.notams].sort((a, b) => (active(b) - active(a)) || ((Date.parse(a.starts) || 0) - (Date.parse(b.starts) || 0)));
      const main = sorted.filter((x) => notamIn(x, win)), later = sorted.filter((x) => !notamIn(x, win));
      const label = NOTAM_WHEN.find(([k]) => k === kind)[1];
      const sel = mk('select', 'notam-when');
      sel.setAttribute('aria-label', 'Tidsrom for NOTAM');
      for (const [k, t] of NOTAM_WHEN) { const o = mk('option', null, t); o.value = k; if (k === kind) o.selected = true; sel.append(o); }
      sel.addEventListener('change', () => { localStorage.setItem('flights.notamWhen', sel.value); $('#tnotam').replaceChildren(notamBox(lastNotams)); });
      const list = (xs) => {
        const ol = mk('ol');
        for (const x of xs) {
          const li = mk('li');
          li.append(mk('b', null, [x.number, x.loc].filter(Boolean).join(' ')));
          if (active(x)) li.append(' ', mk('span', 'notam-now', 'Aktiv nå'));
          li.append(mk('div', 'muted', `${x.starts ? utc(x.starts) : '?'} til ${x.ends ? utc(x.ends) + (x.estimated ? ' (anslått)' : '') : 'permanent'}${x.schedule ? ' · ' + x.schedule : ''}${x.lower || x.upper ? ` · ${x.lower ?? '?'}–${x.upper ?? '?'}` : ''}`));
          li.append(mk('div', 'notam-text', x.text));
          ol.append(li);
        }
        return ol;
      };
      const d = mk('details', 'notam-list');
      d.append(mk('summary', null, `${main.length}${n.truncated ? '+' : ''} NOTAM rundt oppgaven ${label}${n.stale ? '' : ` (${age})`}`));
      d.append(list(main));
      if (later.length) { const r = mk('details', 'notam-rest'); r.append(mk('summary', null, `Utenfor tidsrommet: ${later.length} til`), list(later)); d.append(r); }
      const row = mk('label', 'notam-when-row', 'NOTAM for ');
      row.append(sel);
      box.append(row, d);
    }
    tail();
    return box;
  }
  async function airForRoute(pts) {
    const ks = airCells(pts.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon)));
    const parts = await Promise.all(ks.slice(0, AIR_CELLS).map(airCell));
    const seen = new Set(), zones = [];
    for (const r of parts) for (const z of r.zones) { const id = z.id || `${z.name}|${z.lo}|${z.poly.length}`; if (!seen.has(id)) { seen.add(id); zones.push(z); } }
    const ats = parts.map((r) => r.at).filter((x) => x != null);
    const why = ks.length > AIR_CELLS ? 'oppgaven er for stor' : parts.some((r) => r.failed) ? 'en del ble ikke hentet' : parts.some((r) => r.missing && !r.at) ? 'tjenesten svarer ikke'
      : parts.some((r) => r.truncated) ? 'det var for mange soner' : parts.some((r) => r.old) ? 'luftrommet er gammelt' : parts.some((r) => r.coverage !== 'full') ? 'ikke alt området er dekket' : null;
    const first = parts.find((r) => r.credit) || parts[0] || {};
    return { key: ks.join(','), zones, at: ats.length ? Math.min(...ats.map((x) => +new Date(x))) : null, credit: first.credit, controlCredit: parts.find((r) => r.controlCredit)?.controlCredit, notice: first.notice,
      stale: parts.some((r) => r.stale), missing: parts.length > 0 && parts.every((r) => r.missing && !r.at), failed: parts.length > 0 && parts.every((r) => r.failed), complete: !why, why };
  }
  // Høyden til taket: over havet, eller over bakken når sonen starter over bakken (da kan den ikke sammenlignes med starten)
  const ceilText = (c) => (c.gnd ? `${num(c.ceiling)} m over bakken` : `${num(c.ceiling)} moh`);
  // Teksten om luftrommet langs en oppgave: laveste tak i kontrollert luftrom og andre soner ruta går gjennom
  function airText(air, t, alt) {
    if (air.failed) return 'Fikk ikke hentet luftrommet.';
    if (air.missing && !air.at) return 'Luftrommet mangler: tjenesten svarer ikke.';
    if (!air.at) return 'Luftrommet er ikke hentet ennå.';
    const route = Tasks.complete(t) ? [t.tps[0], ...Tasks.optimize(t).pts] : t.tps;
    const r = Airspace.alongRoute(air.zones, route);
    const c = r.ceiling;
    const part = air.complete ? '' : ` Dekningen er ufullstendig (${air.why}), så det kan finnes ${c ? 'lavere tak' : 'TMA eller CTR'} som ikke vises. Sjekk AIP.`;
    const top = !c ? (air.complete ? 'Ingen TMA eller CTR over oppgaven.' : 'Fant ingen TMA eller CTR over oppgaven.')
      : c.ceiling <= 0 ? `Oppgaven går inn i ${c.name}, som går fra bakken. Det krever klarering.`
        : `Laveste tak i kontrollert luftrom langs oppgaven: ${ceilText(c)} (${c.name})${alt != null && !c.gnd ? `, ${num(c.ceiling - alt)} m over start` : ''}.`;
    const other = r.other.length ? ` Går også gjennom ${r.other.map((o) => `${o.name} (${o.kind})`).join(', ')}, som kan være aktive.` : '';
    return top + other + part;
  }
  // Målt nå ved værstasjonene rundt startstedet (src/stations.js), som kontroll av varselet for i dag
  async function measuredNow(s) {
    let r;
    try { r = await Store.stations(s.lat, s.lon); } catch { return; }
    const el = $('#sgst');
    if (!el || r.none) return;
    const parts = [];
    const nm = (x) => wxStationLink(x, esc(x.name));
    if (r.base_m != null) parts.push(`skybase ca. ${num(r.base_m)} moh${r.base_station ? ` (duggpunktet på ${nm(r.base_station)})` : ''}`);
    if (r.lapse_c_per_km != null && r.low && r.high) parts.push(`temperaturfall ${num(r.lapse_c_per_km, 1)} °C per km${r.air ? `, ${esc(r.air)}` : ''} (${nm(r.low)} til ${nm(r.high)})`);
    if (parts.length) el.innerHTML = `<b>Målt nå ved stasjonene:</b> ${parts.join(', ')}. Er skybasen mye lavere enn i varselet, er varselet trolig for godt.`;
  }
  async function suggestDay(siteId, plus) {
    const out = $('#sgout'), s = siteMain(siteId);
    if (!s) { out.textContent = 'Velg et startsted.'; return; }
    const date = new Date(Date.now() + plus * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Oslo' });
    out.innerHTML = '<p class="muted">Henter værvarselet …</p>';
    let fc;
    try { fc = await Store.forecast(s.lat, s.lon, date); } catch (e) {
      out.innerHTML = `<p class="muted">${e.status === 404 ? 'Værvarselet er ikke tilgjengelig her ennå.' : 'Fikk ikke hentet værvarselet: ' + esc(e.message)}</p>`; return;
    }
    if (fc.limited) { out.innerHTML = '<p class="muted">Du har hentet mange varsler i dag. Prøv igjen i morgen.</p>'; return; }
    if (fc.later) { out.innerHTML = '<p class="muted">Varselet for den dagen er ikke klart ennå.</p>'; return; }
    if (!fc.hours?.length) { out.innerHTML = '<p class="muted">Fant ikke noe varsel for dagen på dette stedet.</p>'; return; }
    const from = sugFlights.filter((f) => f.siteId === siteId);
    const lands = LANDINGS.filter((l) => l.lat != null);
    const landing = lands.filter((l) => l.site === siteId).sort((a, b) => Analysis.dist(s, a) - Analysis.dist(s, b))[0] || nearest(lands, s, 5000);
    const known = [...LAUNCHES, ...LANDINGS].filter((k) => k.lat != null && k.site !== siteId && Analysis.dist(s, k) < 30000).map((k) => ({ lat: k.lat, lon: k.lon, name: k.name || k.siteName }));
    const r = Tasks.suggest({ site: { lat: s.lat, lon: s.lon, alt: s.ele, name: siteName(siteId) }, landing: landing && { lat: landing.lat, lon: landing.lon, name: landing.name }, known,
      hours: fcHours(fc), history: { kms: from.map((f) => f.stats?.score?.km || 0), th: from.flatMap((f) => f.stats?.th || []) } });
    const when = fmtDate(date);
    if (plus === 0) measuredNow(s);
    if (!r.flyable) { out.innerHTML = `<div class="insight warn"><b>Ingen forslag ${esc(when)}.</b> Varselet gir ${esc(r.why.join(', '))} i det meste av dagen.</div><p class="muted small" id="sgst"></p>`; return; }
    const d = r.day;
    out.innerHTML = `<p>${esc(when)}: flybart fra kl. ${r.window.from} til ${r.window.to}, vind ${num(d.wind, 1)} m/s fra ${esc(compass(d.dir))}, kast opp til ${num(d.gust, 1)} m/s, ${num(d.wind850, 1)} m/s i 1500 m${d.baseAgl != null ? `, skybase om lag ${num(d.baseAgl)} m over start` : ''}.</p>
      <div class="sugs">${r.levels.map((l, i) => `<div class="sug"><b>${LEVEL_TEXT[l.level]}</b> · ${num(l.km, 1)} km<div class="muted small">${l.task.tps.slice(2).map((p) => esc(p.name)).join(' → ')}</div><div class="small" data-sugair="${i}"></div><button class="btn sm" data-sug="${i}">Lagre som oppgave</button></div>`).join('')}
        ${Object.values(r.notes || {}).map((n) => `<div class="sug muted small">${esc(n)}</div>`).join('')}</div>
      <p class="small" id="sgst"></p>
      <p class="muted small">Forslagene bygger på et modellvarsel og turene dine, og er ikke en vurdering av om det er trygt å fly. Sjekk været og forholdene selv på stedet.</p>`;
    out.querySelectorAll('[data-sugair]').forEach((el) => { const tk = r.levels[+el.dataset.sugair].task; airForRoute([s, ...tk.tps]).then((air) => { el.textContent = airText(air, tk, s.ele); }); });
    out.querySelectorAll('[data-sug]').forEach((b) => b.onclick = async () => {
      const l = r.levels[+b.dataset.sug];
      if (tasksList().length >= Tasks.LIMITS.tasks) { toast(`Du kan ha høyst ${Tasks.LIMITS.tasks} oppgaver`); return; }
      const t = { ...l.task, id: Store.uid(), name: `${l.task.name} ${fmtDate(date)}`.slice(0, Tasks.LIMITS.name), site: siteId, created: Date.now() };
      try { await saveTasks([...tasksList(), t]); location.hash = '#/oppgaver/' + t.id; } catch (e) { toast(e.message); }
    });
  }

  async function pageTasks(id) {
    if (id) return pageTask(id);
    sugFlights = await myFlights();
    const list = tasksList();
    view.innerHTML = `
      <header class="page-head"><h1>Oppgaver</h1><div class="actions"><label class="btn">Les inn .xctsk<input type="file" id="timp" accept=".xctsk,.json,.txt,application/json" hidden></label><a class="btn primary" href="#/oppgaver/ny">Ny oppgave</a></div></header>
      <section class="card"><p>Lag en oppgave med start, vendepunkter og mål, som i en konkurranse, og fly den lokalt. Last den inn i XCTrack med QR-koden, så viser appen veien.
        Når du har lastet opp turen, ser du om du kom i mål, hvor lang tid du brukte og hvordan det gikk mot de andre forsøkene dine.</p></section>
      <section class="card" id="sugcard"><h2>Forslag for dagen</h2>
        <p class="muted small">Tre oppgaver, enkel, middels og vanskelig, ut fra værvarselet for startstedet og turene dine derfra. Første etappe går mot vinden, og vendepunktene legges på termikk du har funnet før. Ingen forslag når vinden eller kastene er for sterke.</p>
        <div class="filters"><select id="sgsite" aria-label="Startsted">${sugSites().map((s) => `<option value="${esc(s)}">${esc(siteName(s))}</option>`).join('') || '<option value="">Ingen startsteder med posisjon</option>'}</select>
          <select id="sgday" aria-label="Dag">${[0, 1, 2].map((i) => `<option value="${i}">${['I dag', 'I morgen', 'Overmorgen'][i]}</option>`).join('')}</select>
          <button class="btn primary" id="sggo">Lag forslag</button></div>
        <div id="sgout"></div></section>
      <section class="card flush">${list.length ? `<table class="tbl"><thead><tr><th>Oppgave</th><th>Startsted</th><th class="r">Lengde</th><th class="r">Forsøk</th><th>Beste</th></tr></thead><tbody>
        ${list.map((t) => `<tr><td><a href="#/oppgaver/${esc(t.id)}"><b>${esc(t.name)}</b></a></td><td>${t.site ? esc(siteName(t.site)) : '<span class="muted">–</span>'}</td>
          <td class="r">${km(taskKm(t))}</td><td class="r">${num((t.attempts || []).filter((a) => a.started).length)}</td><td>${esc(attemptText(bestAttempt(t)))}</td></tr>`).join('')}
      </tbody></table>` : '<p class="muted pad">Du har ingen oppgaver ennå. Trykk «Ny oppgave» og klikk på kartet for å sette ut punktene, eller les inn en oppgave fra XCTrack.</p>'}</section>`;
    $('#sggo').onclick = () => suggestDay($('#sgsite').value, +$('#sgday').value).catch((e) => { $('#sgout').textContent = 'Kunne ikke lage forslag: ' + e.message; });
    $('#timp').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        if (file.size > 200000) throw new Error('Fila er for stor til å være en oppgave');
        const p = Tasks.parse(await file.text(), window.fflate && fflate.unzlibSync);
        if (tasksList().length >= Tasks.LIMITS.tasks) throw new Error(`Du kan ha høyst ${Tasks.LIMITS.tasks} oppgaver`);
        const site = nearest(LAUNCHES, p.tps[0], 1000);
        const t = { id: Store.uid(), name: file.name.replace(/\.[^.]+$/, '').replace(/[<>]/g, '').slice(0, Tasks.LIMITS.name) || 'Oppgave', ...(site ? { site: site.site } : {}), created: Date.now(), takeoff: p.takeoff, race: p.race, ...(p.ess ? { ess: true } : {}), ...(p.dir ? { dir: p.dir } : {}), tps: p.tps.map((x) => ({ ...x, alt: x.alt ?? undefined })) };
        await saveTasks([...tasksList(), t]);
        location.hash = '#/oppgaver/' + t.id;
      } catch (x) { toast(x.message); }
    };
  }

  async function pageTask(id) {
    const isNew = id === 'ny';
    const saved = tasksList().find((t) => t.id === id);
    if (!isNew && !saved) { view.innerHTML = '<header class="page-head"><h1>Fant ikke oppgaven</h1></header><section class="card"><a class="btn" href="#/oppgaver">Til oppgavene</a></section>'; return; }
    const t = saved ? JSON.parse(JSON.stringify(saved)) : { id: Store.uid(), name: '', created: Date.now(), takeoff: true, race: false, startOpen: '11:00', deadline: '18:00', tps: [] };
    let dirty = false;
    const mine = await myFlights();
    // Startstedene du har flydd fra, flest turer først
    const count = new Map(); for (const f of mine) if (f.siteId) count.set(f.siteId, (count.get(f.siteId) || 0) + 1);
    const sites = [...count.keys()].filter((s) => siteMain(s)?.lat != null).sort((a, b) => count.get(b) - count.get(a));
    if (t.site && !sites.includes(t.site) && siteMain(t.site)) sites.unshift(t.site);
    // Navn Flylogg laget selv før («Punkt 3») tas bort, så punktet får kortnavnet (TP1, SSS …). Egne navn blir.
    for (const p of t.tps) if (!Tasks.ownName(p)) p.name = '';
    let savedOnce = !!saved, sel = -1, timer = 0, chain = Promise.resolve();
    const opt = (v, cur, text) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(text)}</option>`;
    view.innerHTML = `
      <header class="page-head"><div><div class="crumbs"><a href="#/oppgaver">Oppgaver</a> /</div><h1 id="th">${esc(t.name || 'Ny oppgave')}</h1></div>
        <div class="actions"><span id="tstate" class="tstate muted small" aria-live="polite"></span><button class="btn" id="tdel" ${savedOnce ? '' : 'hidden'}>Slett</button></div></header>
      <section class="card"><form id="tform" class="fgrid tform">
        <label class="wide">Navn<input name="tname" required maxlength="${Tasks.LIMITS.name}" value="${esc(t.name)}" placeholder="F.eks. Trekanten over dalen"></label>
        <label>Start åpner<input name="topen" type="time" value="${esc(t.startOpen || '11:00')}"></label>
        <label>Frist i mål<input name="tdead" type="time" value="${esc(t.deadline || '18:00')}"></label>
        <details class="wide tmore"><summary>Flere valg: startsted, type start, fart og ESS</summary><div class="fgrid">
          <label>Startsted<select name="tsite"><option value="">Velg på kartet</option>${sites.map((s) => `<option value="${esc(s)}" ${s === t.site ? 'selected' : ''}>${esc(siteName(s))}</option>`).join('')}</select></label>
          <label>Start<select name="trace">${opt('0', t.race ? '1' : '0', 'Tid fra du krysser start')}${opt('1', t.race ? '1' : '0', 'Race: tiden går fra startåpning')}</select></label>
          <label>Start gjelder<select name="tdir">${opt('', t.dir || '', 'Automatisk: ut av sylinderen hvis avgangen er inne i den')}${opt('exit', t.dir || '', 'Ut av sylinderen')}${opt('enter', t.dir || '', 'Inn i sylinderen')}</select></label>
          <label>Fart for beregnet tid (km/t)<input name="tspeed" type="number" min="5" max="80" step="1" value="${esc(t.speed || 20)}"></label>
          <label class="chk wide"><input type="checkbox" name="ttakeoff" ${t.takeoff === false ? '' : 'checked'}> Første punkt er avgangen (TAKEOFF), og SSS er punkt 2</label>
          <label class="chk wide"><input type="checkbox" name="tess" ${t.ess ? 'checked' : ''}> Tiden stopper ved nest siste punkt (ESS), og GOAL er en egen sylinder etterpå</label>
        </div></details>
      </form></section>
      <div class="taskwide">
        <section class="card flush"><div id="taskmap" class="taskmap"></div>
          <p class="muted small maphelp">Trykk på kartet for å legge til et punkt. Dra et punkt for å flytte det, eller trykk på det for å endre radius, rekkefølge eller slette.</p>
          <div id="tsel" class="tsel" hidden></div></section>
        <div class="taskside">
          <div id="tsum" class="sumline"></div>
          <p id="tair" class="muted small" aria-live="polite"></p>
          <div id="tnotam" class="small tnotam"></div>
          <section class="card flush" id="tpts"></section>
          <p class="muted small">TAKEOFF er avgangen, SSS er start på tidtakingen, TP1, TP2 … er vendepunktene, ESS er slutt på tidtakingen og GOAL er mål.
            Punkter uten eget navn får disse navnene, også i QR-koden og fila.</p>
        </div>
      </div>
      <section class="card"><h2>Fly oppgaven</h2>
        <p class="muted small">Skann QR-koden i XCTrack (Oppgave → Konkurranse → Last inn → QR-kode), eller last ned fila og åpne den i appen din. Tidene er norsk tid i dag.</p>
        <div class="row-actions"><button class="btn" id="tqr">Vis QR-kode</button><button class="btn" id="tfile">Last ned .xctsk</button></div>
        <div id="tqrbox" class="qrbox" hidden><canvas id="tqrc" width="10" height="10" aria-label="QR-kode med oppgaven for XCTrack"></canvas></div>
      </section>
      <section class="card" id="tatt"></section>`;
    const form = $('#tform'), fe = form.elements;
    const map = L.map('taskmap');
    topoLayer().addTo(map);
    mapFullscreen($('#taskmap'), map);
    cleanup.push(() => map.remove());
    const airLayer = L.layerGroup().addTo(map), layer = L.layerGroup().addTo(map), known = L.layerGroup().addTo(map);
    let air = null, airAt = null, notamAt = null;
    // Luftrommet: kontrollert luftrom med heltrukken kant, andre soner stiplet. Bare tegnet, klikk går til kartet.
    function drawAir() {
      airLayer.clearLayers();
      for (const z of air?.zones || []) {
        const ctl = Airspace.CONTROLLED.includes(z.cls);
        L.polygon(z.poly.map(([x, y]) => [y, x]), { color: ctl ? '#6A1B9A' : '#7A8A99', weight: 1, dashArray: ctl ? null : '4 4', fillOpacity: ctl ? 0.05 : 0.02, interactive: false }).addTo(airLayer);
      }
    }
    const lastTo = mine.find((f) => f.stats?.to)?.stats.to;
    const center = t.tps[0] || (t.site && siteMain(t.site)) || (lastTo && { lat: lastTo[0], lon: lastTo[1] }) || { lat: 61.1, lon: 10.4 };
    map.setView([center.lat, center.lon], t.tps.length ? 11 : 12);
    const RADIUS = { takeoff: 400, sss: 1000, tp: 400, ess: 400, goal: 400 };
    // Lagres av seg selv litt etter hver endring, så snart oppgaven har start og mål
    const state = (s) => { $('#tstate').textContent = s; };
    function changed(redraw = true) {
      dirty = true; if (redraw) draw();
      clearTimeout(timer);
      if (!Tasks.complete(t)) { state(t.tps.length ? 'Lagres når oppgaven har start og mål' : ''); return; }
      state('Lagrer …'); timer = setTimeout(save, 700);
    }
    // Et nytt punkt settes inn der det gjør veien kortest: mellom to punkter når det ligger mellom dem, ellers sist (nytt mål)
    function insertAt(p) {
      const n = t.tps.length, s = Tasks.sssIndex(t);
      if (!Tasks.complete(t)) return n;
      let best = n, cost = Analysis.dist(t.tps[n - 1], p);
      for (let k = s + 1; k < n; k++) {
        const c = Analysis.dist(t.tps[k - 1], p) + Analysis.dist(p, t.tps[k]) - Analysis.dist(t.tps[k - 1], t.tps[k]);
        if (c < cost) { cost = c; best = k; }
      }
      return best;
    }
    function addPoint(p, name) {
      if (t.tps.length >= Tasks.LIMITS.points) { toast(`En oppgave har høyst ${Tasks.LIMITS.points} punkter`); return; }
      const at = insertAt(p);
      t.tps.splice(at, 0, { name: (name || '').replace(/[<>]/g, '').slice(0, Tasks.LIMITS.name), lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), ...(p.alt != null ? { alt: Math.round(p.alt) } : {}), r: 400 });
      t.tps[at].r = RADIUS[Tasks.roles(t)[at]];
      sel = at; changed();
    }
    // Kjente start- og landingssteder i nærheten kan klikkes for å bli punkter i oppgaven
    function drawKnown() {
      known.clearLayers();
      const c = t.tps[0] || center;
      for (const s of [...LAUNCHES, ...LANDINGS]) {
        if (s.lat == null || Analysis.dist(c, s) > 40000) continue;
        L.circleMarker([s.lat, s.lon], { radius: 4, color: s.kind === 'landing' ? '#1565C0' : '#12354A', weight: 1, fillOpacity: 0.6 })
          .bindTooltip(esc(s.name || s.siteName)).on('click', (e) => { L.DomEvent.stopPropagation(e); addPoint({ lat: s.lat, lon: s.lon, alt: s.ele }, s.name || s.siteName); }).addTo(known);
      }
    }
    map.on('click', (e) => addPoint({ lat: e.latlng.lat, lon: e.latlng.lng }));
    const rText = (r) => (r < 1000 ? r + ' m' : num(r / 1000, r % 1000 ? 1 : 0) + ' km');
    // Det valgte punktet: navn, radius med ett trykk, rekkefølge og sletting, med store knapper for mobil
    function drawSel() {
      const box = $('#tsel'), p = t.tps[sel];
      if (!p) { sel = -1; box.hidden = true; box.innerHTML = ''; return; }
      const rl = Tasks.roles(t), lb = Tasks.labels(t);
      box.hidden = false;
      box.innerHTML = `<div class="tselhead"><span class="tcode role-${rl[sel]}">${esc(lb[sel])}</span><span class="muted small">${esc(Tasks.ROLE_TEXT[rl[sel]])}</span><span class="sp"></span>
          <button class="btn sm" id="tselx" aria-label="Lukk">✕</button></div>
        <label class="tseln">Navn<input id="tseln" maxlength="${Tasks.LIMITS.name}" value="${esc(p.name)}" placeholder="${esc(lb[sel])}"></label>
        <div class="rchips" role="group" aria-label="Radius">${[100, 200, 400, 1000, 2000, 5000].map((r) => `<button class="btn sm${p.r === r ? ' primary' : ''}" data-sr="${r}" aria-pressed="${p.r === r}">${rText(r)}</button>`).join('')}
          <input id="tselr" type="number" min="${Tasks.LIMITS.rMin}" max="${Tasks.LIMITS.rMax}" step="50" value="${p.r}" aria-label="Radius i meter"></div>
        <div class="row-actions"><button class="btn sm" data-sm="-1" ${sel ? '' : 'disabled'}>← Flytt før</button><button class="btn sm" data-sm="1" ${sel < t.tps.length - 1 ? '' : 'disabled'}>Flytt etter →</button>
          <span class="sp"></span><button class="btn sm" id="tseldel">Slett punktet</button></div>`;
    }
    $('#tsel').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || sel < 0) return;
      e.preventDefault();
      if (b.id === 'tselx') { sel = -1; draw(); return; }
      if (b.id === 'tseldel') { t.tps.splice(sel, 1); sel = -1; changed(); return; }
      if (b.dataset.sr) { t.tps[sel].r = +b.dataset.sr; changed(); return; }
      if (b.dataset.sm) { const j = sel + +b.dataset.sm; [t.tps[sel], t.tps[j]] = [t.tps[j], t.tps[sel]]; sel = j; changed(); }
    });
    $('#tsel').addEventListener('change', (e) => {
      if (sel < 0) return;
      if (e.target.id === 'tseln') { t.tps[sel].name = e.target.value.replace(/[<>]/g, '').slice(0, Tasks.LIMITS.name); changed(); }
      if (e.target.id === 'tselr') { const r = Math.round(+e.target.value); if (r >= Tasks.LIMITS.rMin && r <= Tasks.LIMITS.rMax) { t.tps[sel].r = r; changed(); } else draw(); }
    });
    function draw() {
      layer.clearLayers();
      const rl = Tasks.roles(t), lb = Tasks.labels(t);
      t.tps.forEach((p, i) => {
        L.circle([p.lat, p.lon], { radius: p.r, color: ROLE_COLOR[rl[i]], weight: i === sel ? 4 : 2, fillOpacity: i === sel ? 0.16 : 0.08, interactive: false }).addTo(layer);
        // Merket i midten kan dras for å flytte punktet, og trykkes på for å velge det
        // Punkter på samme sted (TAKEOFF og SSS på startstedet) får merket under hverandre, så begge kan trykkes på
        const stack = t.tps.slice(0, i).filter((q) => Analysis.dist(q, p) < 30).length;
        L.marker([p.lat, p.lon], { icon: L.divIcon({ className: `tnum role-${rl[i]}${i === sel ? ' sel' : ''}${stack ? ' st' + Math.min(stack, 3) : ''}`, html: `<span>${esc(lb[i])}</span>`, iconSize: [0, 0] }), draggable: true, autoPan: true, keyboard: false, title: `${lb[i]}: ${Tasks.nameOf(t, i, lb)}` })
          .on('click', (e) => { L.DomEvent.stopPropagation(e); sel = i; draw(); })
          .on('dragend', (e) => { const ll = e.target.getLatLng(); p.lat = +ll.lat.toFixed(6); p.lon = +ll.lng.toFixed(6); delete p.alt; sel = i; changed(); })
          .addTo(layer);
      });
      // Etappene langs den optimerte veien, summen og beregnet tid ut fra farten, fra start (SSS) og utover
      const s0 = Tasks.sssIndex(t), e0 = Tasks.essIndex(t), leg = [], sum = [];
      let len = 0, essLen = 0;
      if (Tasks.complete(t)) {
        const o = Tasks.optimize(t); len = o.m;
        o.legs.forEach((m, k) => { leg[s0 + k + 1] = m; sum[s0 + k + 1] = (sum[s0 + k] || 0) + m; });
        sum[s0] = 0; essLen = Tasks.essDist(t);
        L.polyline(o.pts.map((p) => [p.lat, p.lon]), { color: '#12354A', weight: 2, dashArray: '6 4', interactive: false }).addTo(layer);
      }
      const sp = Math.round(+fe.tspeed.value), speed = sp >= 5 && sp <= 80 ? sp : 20, so = /^(\d\d):(\d\d)$/.exec(fe.topen.value || '');
      const eta = (m) => { if (!so) return '–'; const min = +so[1] * 60 + +so[2] + Math.round(m / 1000 / speed * 60); return min >= 24 * 60 ? '–' : `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`; };
      const essText = e0 < t.tps.length - 1 ? ` · tiden stopper ved ESS etter ${km(essLen, 1)}` : '';
      $('#tsum').textContent = !t.tps.length ? 'Trykk på kartet for å sette ut avgangen, eller velg startstedet under «Flere valg».' : Tasks.complete(t) ? `Optimert lengde fra SSS til GOAL: ${km(len, 1)}${essText} · ${nOf(t.tps.length, 'punkt', 'punkter')} · ca. ${fmtDur(Math.round(essLen / 1000 / speed * 3600))} i ${num(speed, 0)} km/t` : 'Trykk på kartet for å legge til start og mål.';
      $('#tpts').innerHTML = t.tps.length ? `<table class="tbl small"><thead><tr><th>Punkt</th><th>Navn</th><th class="r">Radius (m)</th><th class="r tleg tlegx">Etappe</th><th class="r tleg">Sum</th><th class="r tleg" title="Beregnet tid ut fra farten, regnet fra startåpning">Ca. kl.</th><th class="tbtns"></th></tr></thead><tbody>${t.tps.map((p, i) => `<tr class="${i === sel ? 'sel' : ''}">
        <td><button class="tcode role-${rl[i]}" data-ts="${i}" title="${esc(Tasks.ROLE_TEXT[rl[i]])}" aria-label="Velg ${esc(lb[i])}, ${esc(Tasks.ROLE_TEXT[rl[i]])}">${esc(lb[i])}</button></td>
        <td><input data-tn="${i}" maxlength="${Tasks.LIMITS.name}" value="${esc(p.name)}" placeholder="${esc(lb[i])}" aria-label="Navn på ${esc(lb[i])}"></td>
        <td class="r"><input data-tr="${i}" type="number" min="${Tasks.LIMITS.rMin}" max="${Tasks.LIMITS.rMax}" step="50" value="${p.r}" aria-label="Radius på ${esc(lb[i])} i meter"></td>
        <td class="r nowrap tleg tlegx">${leg[i] != null ? km(leg[i], 1) : ''}</td><td class="r nowrap tleg">${sum[i] != null ? km(sum[i], 1) : ''}</td><td class="r nowrap tleg">${sum[i] != null && i <= e0 ? eta(i === e0 ? essLen : sum[i]) : ''}</td>
        <td class="nowrap tbtns"><button class="btn sm" data-tu="${i}" ${i ? '' : 'disabled'} aria-label="Flytt ${esc(lb[i])} opp">↑</button><button class="btn sm" data-td="${i}" ${i < t.tps.length - 1 ? '' : 'disabled'} aria-label="Flytt ${esc(lb[i])} ned">↓</button><button class="btn sm" data-tx="${i}" aria-label="Fjern ${esc(lb[i])}">✕</button></td></tr>`).join('')}</tbody></table>` : '';
      drawSel();
      drawAttempts();
      // Luftrommet hentes på nytt når et punkt havner i en rute som ikke er hentet
      const pts = t.tps.length ? t.tps : [center], key = airCells(pts).join(',');
      const airLine = () => { $('#tair').textContent = t.tps.length && air ? airText(air, t, t.tps[0]?.alt) + (air.failed ? '' : ' ' + asNote(air)) : ''; };
      if (key === airAt) airLine();
      else { airAt = key; airForRoute(pts).then((a) => { if (airAt !== key) return; air = a; if (a.why === 'en del ble ikke hentet' || a.failed) airAt = null; drawAir(); airLine(); }); }
      // NOTAM rundt oppgaven, hentet på nytt når området endrer seg
      const nb = bboxOf(pts), nkey = [nb[1] - 0.2, nb[0] - 0.1, nb[3] + 0.2, nb[2] + 0.1].map((v) => v.toFixed(1)).join(',');
      if (nkey !== notamAt) {
        notamAt = nkey;
        fetch('api/notams?bbox=' + nkey, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { missing: true })).catch(() => ({ missing: true }))
          .then((n) => { if (notamAt !== nkey) return; if (n.missing) notamAt = null; $('#tnotam').replaceChildren(notamBox(n)); });
      }
    }
    $('#tpts').addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.tn != null) { t.tps[+el.dataset.tn].name = el.value.replace(/[<>]/g, '').slice(0, Tasks.LIMITS.name); changed(); }
      if (el.dataset.tr != null) { const r = Math.round(+el.value); if (r >= Tasks.LIMITS.rMin && r <= Tasks.LIMITS.rMax) { t.tps[+el.dataset.tr].r = r; changed(); } else draw(); }
    });
    $('#tpts').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.ts != null) { sel = +b.dataset.ts; draw(); map.panTo([t.tps[sel].lat, t.tps[sel].lon]); return; }
      const i = +(b.dataset.tu ?? b.dataset.td ?? b.dataset.tx);
      if (b.dataset.tx != null) { t.tps.splice(i, 1); sel = -1; } else { const j = b.dataset.tu != null ? i - 1 : i + 1; [t.tps[i], t.tps[j]] = [t.tps[j], t.tps[i]]; sel = j; }
      changed();
    });
    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('input', (e) => { if (e.target.name === 'tname' || e.target.type === 'time') { readForm(); changed(false); } });
    form.addEventListener('change', (e) => { if (['tsite', 'tname'].includes(e.target.name)) return; readForm(); changed(); });
    fe.tsite.onchange = () => {
      const s = siteMain(fe.tsite.value); if (!s) return;
      const p = { name: s.siteName || s.name, lat: s.lat, lon: s.lon, ...(s.ele != null ? { alt: Math.round(s.ele) } : {}), r: 400 };
      if (t.tps.length && t.takeoff !== false) t.tps[0] = p; else t.tps.unshift(p);
      t.site = fe.tsite.value; t.takeoff = true; fe.ttakeoff.checked = true;
      map.setView([s.lat, s.lon], 12); drawKnown(); readForm(); changed();
    };
    function readForm() {
      t.name = fe.tname.value.replace(/[<>]/g, '').trim().slice(0, Tasks.LIMITS.name) || 'Oppgave';
      t.race = fe.trace.value === '1'; t.takeoff = fe.ttakeoff.checked;
      if (fe.tess.checked) t.ess = true; else delete t.ess;
      if (fe.tdir.value === 'exit' || fe.tdir.value === 'enter') t.dir = fe.tdir.value; else delete t.dir;
      const sp = Math.round(+fe.tspeed.value);
      if (sp >= 5 && sp <= 80) t.speed = sp; else delete t.speed;
      const clock = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined);
      t.startOpen = clock(fe.topen.value); t.deadline = clock(fe.tdead.value);
      if (fe.tsite.value) t.site = fe.tsite.value; else delete t.site;
    }
    // Lagrer i rekkefølge, så to raske endringer ikke overskriver hverandre
    function save() {
      clearTimeout(timer);
      chain = chain.then(async () => {
        if (!dirty) return;
        readForm();
        if (!Tasks.complete(t)) return;
        t.updated = Date.now();
        const l = tasksList().filter((x) => x.id !== t.id);
        if (!savedOnce && l.length >= Tasks.LIMITS.tasks) { state(`Ikke lagret: du kan ha høyst ${Tasks.LIMITS.tasks} oppgaver`); return; }
        dirty = false;
        try { await saveTasks([...l, JSON.parse(JSON.stringify(t))]); } catch (e) { dirty = true; state('Ikke lagret'); toast('Kunne ikke lagre oppgaven: ' + e.message); return; }
        if (location.hash.startsWith('#/oppgaver/')) {
          state('Lagret');
          $('#th').textContent = t.name;
          if (!savedOnce) { savedOnce = true; $('#tdel').hidden = false; history.replaceState(null, '', '#/oppgaver/' + t.id); }
        }
      });
      return chain;
    }
    $('#tdel').onclick = async () => {
      if (!confirm(`Slette oppgaven «${t.name}»? Forsøkene på den slettes også, men turene blir.`)) return;
      clearTimeout(timer); dirty = false;
      try { await chain; await saveTasks(tasksList().filter((x) => x.id !== t.id)); location.hash = '#/oppgaver'; } catch (e) { toast(e.message); }
    };
    // Filnavnet bare med a–z, så det virker i alle apper og nettlesere: «Østover» blir «Ostover»
    const fileName = () => (t.name || 'oppgave').replace(/[æÆ]/g, (c) => (c === 'æ' ? 'ae' : 'Ae')).normalize('NFKD').replace(/[øØ]/g, (c) => (c === 'ø' ? 'o' : 'O'))
      .replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 50) || 'oppgave';
    $('#tfile').onclick = () => { readForm(); if (!Tasks.complete(t)) { toast('Oppgaven trenger minst start og mål'); return; } const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(Tasks.toXctsk(t), null, 2)], { type: 'application/octet-stream' }));
      a.download = fileName() + '.xctsk'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    $('#tqr').onclick = () => {
      readForm();
      if (!Tasks.complete(t)) { toast('Oppgaven trenger minst start og mål'); return; }
      const qr = qrcode(0, 'L'); qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
      qr.addData(Tasks.toQr(t), 'Byte'); qr.make();
      const n = qr.getModuleCount(), cell = Math.max(3, Math.floor(320 / (n + 8))), size = (n + 8) * cell, c = $('#tqrc'), g = c.getContext('2d');
      c.width = size; c.height = size; g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect((x + 4) * cell, (y + 4) * cell, cell, cell);
      $('#tqrbox').hidden = false;
    };
    // Forsøkene: egne turer med spor som tok av nær oppgaven
    function drawAttempts() {
      const att = (t.attempts || []).filter((a) => a.started), byId = new Map(mine.map((f) => [f.id, f]));
      const made = att.filter((a) => a.made).sort((a, b) => a.sec - b.sec);
      $('#tatt').innerHTML = `<div class="card-head flushhead"><h2>Forsøk</h2><span class="sp"></span>${saved ? '<button class="btn sm" id="tscan">Finn forsøk i turene mine</button>' : ''}</div>
        ${att.length ? `<table class="tbl small"><thead><tr><th>Dato</th><th>Resultat</th><th class="r">Distanse</th><th class="r">Tid</th><th class="r">Fart</th></tr></thead><tbody>
          ${[...att].sort((a, b) => (b.date > a.date ? 1 : -1)).map((a) => `<tr><td>${byId.has(a.flight) ? `<a href="#/tur/${esc(a.flight)}">${fmtDate(a.date)}</a>` : fmtDate(a.date)}</td>
            <td>${a.made ? (a === made[0] ? '<b>I mål, beste tid</b>' : 'I mål') : `${a.tagged} av ${a.of} punkter`}</td><td class="r">${num(a.km, 1)} km</td>
            <td class="r">${a.made ? fmtDur(a.sec) : '–'}</td><td class="r">${a.kmh ? num(a.kmh, 1) + ' km/t' : '–'}</td></tr>`).join('')}</tbody></table>`
        : `<p class="muted">${saved ? 'Ingen forsøk ennå. Turer du laster opp fra samme sted, scores mot oppgaven når du åpner dem, eller trykk «Finn forsøk i turene mine».' : 'Lagre oppgaven først.'}</p>`}
        <p class="muted small">Start er siste gang du krysset startsylinderen før du tok resten av punktene. Distansen er den optimerte veien du har tilbakelagt mot mål.</p>`;
      if ($('#tscan')) $('#tscan').onclick = scan;
    }
    async function scan() {
      const b = $('#tscan'), todo = mine.filter((f) => f.track && isOwner(f) && f.stats?.to && nearTask(t, { lat: f.stats.to[0], lon: f.stats.to[1] }))
        .sort((x, y) => (y.date > x.date ? 1 : -1)).slice(0, 100);
      if (!todo.length) { toast('Fant ingen turer med spor som tok av nær oppgaven'); return; }
      b.disabled = true;
      let k = 0;
      for (const f of todo) {
        b.textContent = `Scorer ${++k} av ${todo.length} …`;
        try {
          const tr = await Store.getTrack(f.id); if (!tr) continue;
          const an = Analysis.analyze(Parsers.parse(tr.name, tr.text), { altSource: f.altSource, baroOffset: f.baroOffset, light: true });
          if (an.hasTime) putAttempt(t, f, Tasks.score(t, trackPoints(an)));
        } catch (e) { console.warn('Oppgave', e.message); }
      }
      const l = tasksList(), cur = l.find((x) => x.id === t.id);
      if (cur) { cur.attempts = t.attempts; try { await saveTasks(l); } catch (e) { toast(e.message); } }
      toast(`${nOf(todo.length, 'tur', 'turer')} er scoret mot oppgaven`);
      drawAttempts();
    }
    drawKnown(); draw();
    if (t.tps.length > 1) map.fitBounds(L.latLngBounds(t.tps.map((p) => [p.lat, p.lon])).pad(0.2));
    // Ulagrede endringer: spør før siden forlates
    // Endringer lagres av seg selv. Bare en oppgave uten start og mål kan ikke lagres, og da spør siden før den forlates.
    leaveGuard = () => (dirty && t.tps.length && !Tasks.complete(t) ? 'Oppgaven trenger start og mål før den kan lagres.' : '');
    cleanup.push(() => { leaveGuard = null; if (dirty && Tasks.complete(t)) save(); });
  }

  // ---------- Konkurranser ----------
  // Kommende konkurranser i hele verden fra kildene i oppsettet, hentet av Workeren hver 6. time (src/competitions.js)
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
    // Konkurransene endres bare på Flyloggs egen adresse (src/appguard.js). Under den samlede siden lenker eieren dit.
    const owner = !!Store.me?.owner && !IN_APP;
    const srcName = (id) => (id === 'manual' ? 'Arrangør' : (data.sources.find((s) => s.id === id) || {}).name || id);
    // Alle land med norsk navn, til skjemaet for konkurranser som legges inn for hånd
    const allCountries = owner ? [...ISO3.keys()].map((k) => [k, countryLabel({ country: k })]).sort((a, b) => a[1].localeCompare(b[1], 'nb')) : [];
    view.innerHTML = `
      <header class="page-head"><h1>Konkurranser</h1><div class="actions">${owner ? '<button class="btn" id="cadd">Legg inn konkurranse</button><button class="btn" id="crefresh">Hent nå</button>' : Store.me?.owner && IN_APP ? ownOnly('#/konkurranser', 'Legg inn eller hent') : ''}</div></header>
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
        <input type="search" id="cq" placeholder="Søk i navn, sted og land …" aria-label="Søk i konkurransene" value="${esc(f.q)}">
        <select id="creg" aria-label="Område"><option value="">Hele verden</option>${opt(COMP_REGIONS, f.region)}${countries.length ? `<optgroup label="Land">${countries.map(([k, v]) => `<option value="land:${esc(k)}" ${f.region === 'land:' + k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</optgroup>` : ''}</select>
        <select id="ckind" aria-label="Type"><option value="">XC og hike & fly</option>${opt(COMP_KINDS, f.kind)}</select>
        <select id="ccat" aria-label="Kategori"><option value="">Alle kategorier</option>${opt(COMP_CATS, f.cat)}</select>
        <select id="csrc" aria-label="Kilde"><option value="">Alle kilder</option>${data.sources.map((s) => `<option value="${esc(s.id)}" ${f.src === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="manual" ${f.src === 'manual' ? 'selected' : ''}>Lagt inn for hånd</option></select>
        <label class="chk"><input type="checkbox" id="cnew" ${f.nye ? 'checked' : ''}> Bare nye</label>
      </div>
      <section class="card flush"><div id="compmap" class="compmap"></div></section>
      <div id="csum" class="sumline"></div>
      <section class="card flush" id="clist"></section>
      <p class="muted small">Konkurransene hentes hver 6. time fra ${data.sources.map((s) => `${esc(s.name)} (${s.lastOk ? `${num(s.count)} hentet ${esc(ago(s.lastOk))}` : 'ikke hentet ennå'})`).join(' og ')}.
        Samme konkurranse hos begge slås sammen. Eieren av siden kan også legge inn konkurranser for hånd. Sjekk alltid datoene og påmeldingen hos arrangøren.</p>`;
    const map = L.map('compmap', { scrollWheelZoom: false, worldCopyJump: true });
    topoLayer().addTo(map);
    mapFullscreen($('#compmap'), map);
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

  // Startstedsregisteret fra kilden (felles for alle), hentet én gang mens appen er åpen
  let flRegister = null;
  const flRegisterAll = () => (flRegister ||= Store.flSites.all().then(({ sites }) => sites.map(([key, startId, countryId, name, lat, lon, ele, display]) => ({ key, startId, countryId, name, display: display || name, lat, lon, ele })))
    .catch((e) => { flRegister = null; throw e; }));
  // Et startsted fra registeret (id fl:<startId>) har egen side i Flylogg (#/flysted/fl-<startId>)
  const regHref = (r) => { const m = /^fl:(\d{1,9})$/.exec(r.id || ''); return m ? '#/flysted/fl-' + m[1] + '?fane=info' : ''; };
  // Tabellen på Flysteder viser høyst så mange rader; kartet viser alle
  const SITES_TABLE_MAX = 400;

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
    // Startstedene til klubbpilotene: samme flysted som et kjent startsted innen 400 m, ellers en egen rad fra kilden
    async function otherRows(who) {
      const stats = await Store.ext.siteStats(who === 'alle' ? {} : who.startsWith('c:') ? { club: who.slice(2) } : { pilot: who.slice(2) });
      const by = new Map(SITE_IDS.map((id) => [id, { id, m: siteMain(id), n: 0, sec: 0, last: '', pilots: 0, starts: 0 }]));
      const nopos = [];
      for (const st of stats) {
        if (st.lat == null) { nopos.push(st); continue; }
        const near = nearest(LAUNCHES, { lat: st.lat, lon: st.lon }, 400);
        const id = near ? near.site : 'fl:' + st.startId;
        if (!by.has(id)) by.set(id, { id, n: 0, sec: 0, last: '', pilots: 0, starts: 0, fl: true,
          m: { siteName: st.name || `startsted ${st.startId}`, lat: st.lat, lon: st.lon, url: st.url, fl: true, fromTracks: st.fromTracks, country: flCountry(st.countryId) } });
        const r = by.get(id);
        r.n += st.starts; r.sec += st.sec; r.pilots += st.pilots; if ((st.last || '') > r.last) r.last = st.last;
      }
      return { rows: [...by.values()].filter((r) => !r.m.custom || r.n), nopos };
    }
    let nopos = [];
    // Under «Alle» kommer startstedene fra registeret som ikke er innen 400 m av et flysted over (rutenett på ca. 1 km)
    let reg = [], regState = '';
    const grid = new Map(), cell = (lat, lon) => `${Math.floor(lat * 100)},${Math.floor(lon * 50)}`;
    LAUNCHES.forEach((x) => { if (x.lat == null) return; const k = cell(x.lat, x.lon); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(x); });
    const nearKnown = (p) => { const a = Math.floor(p.lat * 100), b = Math.floor(p.lon * 50);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const x of grid.get(`${a + i},${b + j}`) || []) if (Analysis.dist(p, x) <= 400) return true;
      return false; };
    async function loadRegister() {
      if (regState) return;
      regState = 'loading';
      const p = $('#sprog'); p.hidden = false; p.textContent = `Henter startstedene fra ${EXT_NAME} …`;
      try {
        const all = await flRegisterAll();
        if (!alive) return;
        reg = all.filter((x) => !nearKnown(x)).map((x) => ({ id: 'fl:' + (x.startId || x.key), n: 0, sec: 0, last: '', pilots: 0, fl: true, reg: true,
          m: { siteName: x.display, sourceName: x.name, lat: x.lat, lon: x.lon, ele: x.ele, fl: true, country: flCountry(x.countryId),
            url: x.startId ? flStartUrl(x.startId, x.countryId) : null } }));
        regState = 'done'; p.hidden = true;
      } catch (e) {
        // Feilen står til brukeren prøver igjen, så den ikke byttes ut med «Henter …» ved neste tegning
        regState = 'failed';
        if (!alive) return;
        const again = document.createElement('button');
        again.type = 'button'; again.className = 'btn sm'; again.textContent = 'Prøv igjen';
        again.onclick = () => { regState = ''; loadRegister(); };
        p.replaceChildren(`Startstedene fra ${window.Src.label('ext', 'kilden')} kunne ikke hentes: ${e.message} `, again);
        return;
      }
      fillCountries(); render();
    }
    // Radene som vises: flystedene over, og under «Alle» også resten av registeret
    const base = () => {
      if (state.mode !== 'alle' || !reg.length) return rows;
      const ids = new Set(rows.map((r) => r.id));
      return [...rows, ...reg.filter((r) => !ids.has(r.id))];
    };
    const regionFor = (r) => (r.fl ? { country: r.m.country, county: `Fra ${EXT_NAME}` } : regionOf(r.id));
    const srcBadge = (m) => (m.fl ? `<span class="badge" title="${m.fromTracks ? 'Posisjonen er regnet ut fra sporene' : `Startsted fra ${EXT_NAME}`}">${EXT_NAME}${m.fromTracks ? ' · fra spor' : ''}</span>` : m.custom ? `<span class="badge src-${srcClass(m)}">${esc(m.source || 'eget')}</span>${windText(m.wind)}` : `<span class="badge src-reg">${esc(window.Src.get('register.short') || 'register')}</span>`);
    const ownN = rows.filter((r) => r.m.custom).length;
    const state = { mode: who0 === 'meg' ? 'alle' : 'mine', country: '', q: '', who: who0 };
    view.innerHTML = `
      <header class="page-head"><div><h1>Flysteder</h1><div class="muted">${SITE_IDS.length - custom.length} startsteder fra ${REG_NAME} · ${ownN} egne</div></div>
        <a class="btn" href="#/startsteder">Bygg opp startsteder</a>${Store.me?.owner ? '<a class="btn" href="#/stedsnavn">Stedsnavn</a>' : ''}
        <select id="swho" aria-label="Hvem" hidden><option value="meg">Meg</option></select>
        <div class="seg" id="sf" role="group" aria-label="Vis"><button data-sf="alle">Alle</button><button data-sf="mine">Der jeg har fløyet</button><button data-sf="egne">Egne steder</button></div></header>
      <div class="grid2 sites">
        <section class="card flush"><div id="smap" class="smap"></div></section>
        <section class="card flush"><div class="card-head pad"><input type="search" id="sq" placeholder="Søk etter flysted" aria-label="Søk etter flysted" class="grow">
          <select id="sc" aria-label="Land"><option value="">Alle land</option></select></div>
          <div class="muted small pad" id="sprog" hidden></div>
          <div class="scroll tall" id="srows"></div></section></div>
      ${creditsHtml()}`;
    const map = L.map('smap');
    topoLayer().addTo(map);
    const layer = L.layerGroup().addTo(map), regCanvas = L.canvas({ padding: 0.3 });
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
    const asLayer = L.layerGroup(); liveAirspace(map, asLayer);
    L.control.layers(null, { [`Termikk (${num(thList.length)})`]: thermalsLayer, Flysteder: layer, Luftrom: asLayer }, { collapsed: false }).addTo(map);
    map.on('overlayadd', (e) => { if (e.layer === thermalsLayer) { tlegend.addTo(map); layer.eachLayer((m) => m.bringToFront && m.bringToFront()); } });
    map.on('overlayremove', (e) => { if (e.layer === thermalsLayer) tlegend.remove(); });
    mapFullscreen($('#smap'), map, $('.sites .card'));

    const countries = () => {
      const c = new Map();
      base().forEach((r) => { const k = regionFor(r)?.country || 'Ukjent land'; c.set(k, (c.get(k) || 0) + 1); });
      return [...c.entries()].sort((a, b) => (a[0] === 'Norge' ? -1 : b[0] === 'Norge' ? 1 : a[0] === 'Ukjent land' ? 1 : b[0] === 'Ukjent land' ? -1 : a[0].localeCompare(b[0], 'nb')));
    };
    const fillCountries = () => {
      $('#sc').replaceChildren(new Option('Alle land', ''), ...countries().map(([k, n]) => new Option(`${k} (${n})`, k)));
      $('#sc').value = state.country;
    };
    let fitted = false;
    function render() {
      const q = state.q.trim().toLowerCase();
      if (state.mode === 'alle') loadRegister();
      const list = base().filter((r) => (state.mode === 'mine' ? r.n : state.mode === 'egne' ? r.m.custom : true))
        .filter((r) => !state.country || (regionFor(r)?.country || 'Ukjent land') === state.country)
        .filter((r) => !q || [r.m.siteName, r.m.sourceName, regionFor(r)?.muni, regionFor(r)?.county].some((x) => x && x.toLowerCase().includes(q)));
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
      press($$('#sf button'), (x) => x.dataset.sf === state.mode);
      $('#sf [data-sf="mine"]').textContent = others ? 'Der det er fløyet' : 'Der jeg har fløyet';
      // Hele tabellen tegnes på en gang: rader alene (<tr>) tåler ikke rensingen av HTML
      let room = SITES_TABLE_MAX;
      $('#srows').innerHTML = `<table class="tbl sites-tbl rows"><thead><tr><th>Flysted</th><th class="r">Høyde</th><th class="r">${others ? 'Starter' : 'Turer'}</th>${others ? '<th class="r">Piloter</th>' : ''}<th class="r">Timer</th><th>Sist</th></tr></thead><tbody>` + gs.map((g) => {
        if (room <= 0) return '';
        g.l.sort((a, b) => b.n - a.n || a.m.siteName.localeCompare(b.m.siteName, 'nb'));
        const shown = g.l.slice(0, room); room -= shown.length;
        const head = (g.country !== lastCountry && !state.country ? `<tr class="grp-country"><th colspan="${cols}">${esc(g.country)}</th></tr>` : '') +
          `<tr class="grp-county"><th colspan="${cols}">${esc(g.county || (g.country === 'Ukjent land' ? 'Ikke slått opp ennå' : 'Uten fylke'))} <span class="muted">${g.l.length}</span></th></tr>`;
        lastCountry = g.country;
        return head + shown.map((r) => `<tr><td data-m="a" data-go>${!r.fl ? `<a href="#/flysted/${encodeURIComponent(r.id)}?fane=info">${esc(r.m.siteName)}</a>` : regHref(r) ? `<a href="${regHref(r)}">${esc(r.m.siteName)}</a>` : esc(r.m.siteName)}${r.m.url ? ` <a class="muted small" href="${esc(r.m.url)}" target="_blank" rel="noopener" title="Åpne kilden">↗</a>` : ''}
          <div class="site-meta">${regionFor(r)?.muni ? `<span class="muted small">${esc(regionFor(r).muni)}</span> ` : ''}${srcBadge(r.m)}${r.m.custom && r.m.mapName && r.m.mapName !== r.m.siteName ? ` <span class="muted small">OSM: ${esc(r.m.mapName)}</span>` : ''}${r.m.custom ? ` <button class="link small" data-ren="${r.id}">Gi nytt navn</button>` : ''}</div></td>
          <td class="r">${r.m.ele != null ? num(r.m.ele) + ' m' : '–'}</td><td class="r" data-m="b" data-u="${others ? (r.n === 1 ? 'start' : 'starter') : r.n === 1 ? 'tur' : 'turer'}">${r.n || ''}</td>${others ? `<td class="r" data-u="${r.pilots === 1 ? 'pilot' : 'piloter'}">${r.pilots || ''}</td>` : ''}<td class="r" data-u="timer">${r.n ? hours(r.sec) : ''}</td><td class="nowrap" data-l="Sist">${r.last ? fmtDate(r.last) : ''}</td></tr>`).join('');
      }).join('') + (gs.length ? '' : `<tr><td colspan="${cols}" class="muted">Ingen flysteder.</td></tr>`) + '</tbody></table>'
        + (list.length > SITES_TABLE_MAX ? `<p class="muted small pad" id="smore">Lista viser ${num(SITES_TABLE_MAX)} av ${num(list.length)} flysteder. Søk eller velg et land for å se resten. Kartet viser alle.</p>` : '')
        + (others && nopos.length ? `<p class="muted small pad">Uten posisjon (${num(nopos.length)}): ${nopos.sort((a, b) => b.starts - a.starts).slice(0, 60).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name || x.startId)}</a> ${num(x.starts)}`).join(' · ')}${nopos.length > 60 ? ' …' : ''}. Se <a href="#/klubbpiloter/avvik">Avvik</a>.</p>` : '');
      layer.clearLayers();
      list.forEach((r) => L.circleMarker([r.m.lat, r.m.lon], r.reg ? { renderer: regCanvas, radius: 4, color: '#12354A', weight: 1, fillColor: '#fff', fillOpacity: 0.8 } : { radius: 5 + Math.min(10, Math.sqrt(r.n) * 2), color: r.m.custom ? '#F28B3D' : '#12354A', weight: r.m.custom ? 2.5 : 1.5, fillColor: r.n ? '#C8F238' : '#fff', fillOpacity: 0.9 })
        .bindTooltip(r.reg ? `${esc(r.m.siteName)} (${EXT_NAME})` : `${esc(r.m.siteName)}${r.m.custom ? ' (eget)' : r.fl ? ` (${EXT_NAME})` : ''}: ${r.n} ${others ? `${r.n === 1 ? 'start' : 'starter'}, ${nOf(r.pilots, 'pilot', 'piloter')}` : r.n === 1 ? 'tur' : 'turer'}`).on('click', () => { if (!r.fl) location.hash = '#/flysted/' + encodeURIComponent(r.id) + '?fane=info'; else if (regHref(r)) location.hash = regHref(r); else if (r.m.url) window.open(r.m.url, '_blank', 'noopener'); }).addTo(layer));
      // Kartet tilpasses flystedene over (ikke hele verden), med mindre det er søkt eller valgt land
      const fit = state.country || q ? list : list.filter((r) => !r.reg);
      if (fit.length && (!fitted || state.country || q || state.mode !== 'alle')) { map.fitBounds(L.latLngBounds(fit.map((r) => [r.m.lat, r.m.lon])), { padding: [20, 20], maxZoom: 11 }); fitted = true; }
      $$('#srows [data-ren]').forEach((b) => b.onclick = async () => {
        const ss = Store.LS.get('sites', []); const x = ss.find((y) => y.site === b.dataset.ren); if (!x) return;
        const name = prompt('Nytt navn på flystedet', x.siteName); if (!name || !name.trim()) return;
        x.siteName = name.trim(); Store.LS.set('sites', ss);
        for (const f of (await Store.allFlights()).filter((f) => f.siteId === x.site)) { f.launchName = x.siteName; await Store.putFlight(f); }
        pageSites();
      });
    }
    $$('#sf [data-sf]').forEach((b) => b.onclick = () => { state.mode = b.dataset.sf; fillCountries(); render(); });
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
      lookupRegions(missing, { progress: (i, n) => { p.textContent = `Slår opp land og fylke … ${i} av ${n}`; }, done: () => { p.hidden = true; fillCountries(); render(); } });
    }
  }

  // Ett flysted: alle turer derfra (dine og de du kan se), med kart og tall
  // ---------- Kart: startstedene og turene i ett kart (#/kart?vis=mine|alle&ar=ÅÅÅÅ&omrade=klubb|mine|norge) ----------
  // Startstedene hentes for utsnittet (GET /flsites?bbox) og slås sammen i ruter når kartet er zoomet ut. Turene er de du
  // kan se (dine og de andre har delt med klubben eller alle), samlet per startsted, og sporene hentes først når få
  // turer er i utsnittet. Kartet starter i området rundt klubben, ikke hele landet.
  const KART_TRACKS = 40; // høyst så mange spor i utsnittet, ellers bare startstedene
  const KART_TRACK_ZOOM = 10;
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
    const state = { vis: hp.get('vis') === 'alle' ? 'alle' : 'mine', year: years.includes(hp.get('ar')) ? hp.get('ar') : '',
      area: ['klubb', 'mine', 'norge'].includes(hp.get('omrade')) ? hp.get('omrade') : 'klubb' };
    const home = kartHome(all);
    const club = Store.me?.clubShort;
    view.innerHTML = `
      <header class="page-head"><div><h1>Kart</h1><div class="muted">Startsteder og turer${club ? ' · ' + esc(club) : ''}</div></div>
        <div class="kart-filters">
          <div class="seg" id="kvis" role="group" aria-label="Turer"><button data-v="mine">Mine turer</button><button data-v="alle" title="Dine og turene andre har delt med deg">Alle jeg ser</button></div>
          <select id="kyear" aria-label="År"><option value="">Alle år</option>${years.map((y) => `<option value="${y}">${y}</option>`).join('')}</select>
          <select id="karea" aria-label="Område"><option value="klubb">${club ? 'Klubbens område' : 'Mitt område'}</option><option value="mine">Alle turene</option><option value="norge">Hele Norge</option></select>
        </div></header>
      <section class="card flush kart-card"><div id="kmap" class="kmap"></div></section>
      <p class="muted small kart-legend"><span class="kl kl-f" aria-hidden="true"></span> Turer, tallet er antall · <span class="kl kl-s" aria-hidden="true"></span> Startsted · <span class="kl kl-c" aria-hidden="true"></span> Flere startsteder, trykk for å zoome inn. Sporene vises når høyst ${KART_TRACKS} turer er i utsnittet.</p>
      <p class="muted small" id="knote" role="status"></p>
      ${creditsHtml()}`;
    $('#kyear').value = state.year; $('#karea').value = state.area;
    const map = L.map('kmap', { zoomControl: true });
    topoLayer().addTo(map);
    let alive = true;
    cleanup.push(() => { alive = false; map.remove(); });
    const sitesLayer = L.layerGroup().addTo(map), flightsLayer = L.layerGroup().addTo(map), tracksLayer = L.layerGroup().addTo(map);
    const thermalsLayer = L.layerGroup({ pane: 'markerPane' }), asLayer = L.layerGroup();
    const canvas = L.canvas({ padding: 0.3 });
    const narrow = matchMedia('(max-width: 700px)').matches;
    L.control.layers(null, { Startsteder: sitesLayer, Turer: flightsLayer, Spor: tracksLayer, Termikk: thermalsLayer, Luftrom: asLayer }, { collapsed: narrow }).addTo(map);
    liveAirspace(map, asLayer);
    mapFullscreen($('#kmap'), map, $('.kart-card'));
    const note = (t) => { $('#knote').textContent = t; };

    // Startstedene: kjente steder (registeret og dine egne) står fast; resten av startstedene hentes for utsnittet
    const known = SITE_IDS.map((id) => siteMain(id)).filter((m) => m && m.lat != null && !m.custom);
    const grid = new Map(), cell = (lat, lon) => `${Math.floor(lat * 100)},${Math.floor(lon * 50)}`;
    LAUNCHES.forEach((x) => { if (x.lat == null) return; const k = cell(x.lat, x.lon); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(x); });
    const nearKnown = (p) => { const a = Math.floor(p.lat * 100), b = Math.floor(p.lon * 50);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const x of grid.get(`${a + i},${b + j}`) || []) if (Analysis.dist(p, x) <= 400) return true;
      return false; };
    const siteMarker = (lat, lon, name, sub, href) => L.circleMarker([lat, lon], { renderer: canvas, radius: 5, color: '#12354A', weight: 1.5, fillColor: '#fff', fillOpacity: 0.95 })
      .bindTooltip(`${esc(name)}${sub ? ` <span class="muted">· ${esc(sub)}</span>` : ''}`).on('click', () => { if (href) location.hash = href; });
    let siteGen = 0;
    async function drawSites() {
      if (!map.hasLayer(sitesLayer)) return;
      const g = ++siteGen, b = map.getBounds().pad(0.15), z = map.getZoom();
      const box = [Math.max(-90, b.getSouth()), Math.max(-180, b.getWest()), Math.min(90, b.getNorth()), Math.min(180, b.getEast())];
      let r;
      try { r = await Store.flSites.box(box, z); } catch (e) { if (g === siteGen && alive) note('Startstedene kunne ikke hentes: ' + e.message); return; }
      if (g !== siteGen || !alive) return;
      sitesLayer.clearLayers();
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
      shown = all.filter((f) => (state.vis === 'alle' || isMine(f)) && (!state.year || f.date.startsWith(state.year))).map((f) => ({ f, p: posOf(f) })).filter((x) => x.p);
      const u = '#/kart' + (() => { const q = new URLSearchParams(); if (state.vis === 'alle') q.set('vis', 'alle'); if (state.year) q.set('ar', state.year); if (state.area !== 'klubb') q.set('omrade', state.area); const s = q.toString(); return s ? '?' + s : ''; })();
      if (location.hash !== u) history.replaceState(null, '', u);
      press($$('#kvis button'), (x) => x.dataset.v === state.vis);
      // Termikken fra turene i utvalget
      thermalsLayer.clearLayers();
      shown.flatMap(({ f }) => (f.stats?.th || []).map(([lat, lon, avg, gain, top]) => ({ lat, lon, avg, gain, top, f }))).sort((a, b) => a.avg - b.avg).forEach((t) => {
        const m = thermalMarker(t, ` · ${fmtDate(t.f.date)}`); m.options.renderer = canvas; m.on('click', () => { location.hash = '#/tur/' + t.f.id; }); m.addTo(thermalsLayer);
      });
    }
    // Samlet per startsted (eller per punkt på ca. 1 km uten startsted), med antall turer
    function drawFlights() {
      flightsLayer.clearLayers();
      const groups = new Map();
      for (const x of shown) {
        const k = x.f.siteId && siteMain(x.f.siteId) ? 's:' + x.f.siteId : `p:${Math.round(x.p.lat * 100)},${Math.round(x.p.lon * 50)}`;
        if (!groups.has(k)) groups.set(k, { l: [], p: x.f.siteId && siteMain(x.f.siteId)?.lat != null ? { lat: siteMain(x.f.siteId).lat, lon: siteMain(x.f.siteId).lon } : x.p, name: x.f.siteId ? siteName(x.f.siteId) : startLabel(x.f.launchName) || 'Ukjent startsted' });
        groups.get(k).l.push(x);
      }
      // Grupper som ville ligget oppå hverandre ved denne zoomen (under 40 skjermpunkter), slås sammen med den største
      const z = map.getZoom(), merged = [];
      for (const g of [...groups.values()].sort((a, b) => b.l.length - a.l.length)) {
        const pt = map.project([g.p.lat, g.p.lon], z);
        const m = merged.find((x) => x.pt.distanceTo(pt) < 40);
        if (m) { m.l.push(...g.l); m.names.push(g.name); } else merged.push({ ...g, pt, l: [...g.l], names: [g.name] });
      }
      for (const g of merged) {
        if (g.names.length > 1) g.name = `${g.names[0]} og ${nOf(g.names.length - 1, 'sted', 'steder')} til`;
        const n = g.l.length, d = Math.round(Math.min(44, 20 + Math.sqrt(n) * 3)), mine = g.l.filter((x) => isMine(x.f)).length;
        L.marker([g.p.lat, g.p.lon], { icon: L.divIcon({ className: 'kfl', html: `<span>${num(n)}</span>`, iconSize: [d, d] }), keyboard: false, zIndexOffset: 500, title: `${g.name}: ${nOf(n, 'tur', 'turer')}` })
          .bindTooltip(`<b>${esc(g.name)}</b><br>${nOf(n, 'tur', 'turer')}${state.vis === 'alle' ? ` (${num(mine)} dine)` : ''} · ${hours(g.l.reduce((s, x) => s + (x.f.duration || 0), 0))} t`)
          .on('click', () => {
            const b = L.latLngBounds(g.l.map((x) => [x.p.lat, x.p.lon])); b.extend([g.p.lat, g.p.lon]);
            map.fitBounds(b.pad(0.5), { maxZoom: 13, padding: [40, 40] });
            if (map.getZoom() >= 13 && g.l.length > KART_TRACKS && g.p) note(`${nOf(g.l.length, 'tur', 'turer')} herfra. Velg et år for å se sporene.`);
          }).addTo(flightsLayer);
      }
    }
    // Sporene for turene i utsnittet, når de er få nok
    let trackGen = 0;
    async function drawTracks() {
      const g = ++trackGen;
      if (!map.hasLayer(tracksLayer)) return;
      const b = map.getBounds().pad(0.3);
      const inView = shown.filter((x) => x.f.track && b.contains([x.p.lat, x.p.lon]));
      if (map.getZoom() < KART_TRACK_ZOOM || inView.length > KART_TRACKS) {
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
      if (state.area === 'mine' && shown.length) map.fitBounds(L.latLngBounds(shown.map((x) => [x.p.lat, x.p.lon])), { padding: [30, 30], maxZoom: 11 });
      else if (state.area === 'klubb' && home) map.setView([home.lat, home.lon], 10);
      else map.fitBounds(NORGE);
    }
    let t = 0;
    map.on('zoomend', () => drawFlights());
    map.on('moveend', () => { clearTimeout(t); t = setTimeout(() => { if (alive) { drawSites(); drawTracks(); } }, 250); });
    map.on('overlayadd', (e) => { if (e.layer === sitesLayer) drawSites(); if (e.layer === tracksLayer) drawTracks(); });
    const redo = () => { pick(); drawFlights(); drawTracks(); };
    $$('#kvis button').forEach((b) => b.onclick = () => { state.vis = b.dataset.v; redo(); if (state.area === 'mine') place(); });
    $('#kyear').onchange = (e) => { state.year = e.target.value; redo(); if (state.area === 'mine') place(); };
    $('#karea').onchange = (e) => { state.area = e.target.value; pick(); place(); };
    pick();
    place();
    drawFlights();
    if (!home && state.area === 'klubb') note('Ingen turer ennå. Kartet viser hele landet.');
  }

  // ---------- Søk: piloter og flysteder på ett sted (#/sok?q=) ----------
  // Brukerne som viser statistikken sin for deg, flystedene du kjenner, og (når du har hentet dem) klubbpilotene og
  // startstedene hos kilden. Listene hentes første gang du skriver, og søket skjer her i nettleseren.
  async function pageSearch() {
    const stale = pageToken();
    const q0 = new URLSearchParams(location.hash.split('?')[1] || '').get('q') || '';
    view.innerHTML = `<header class="page-head"><div><h1>Søk</h1><div class="muted">Piloter og flysteder</div></div></header>
      <p><input type="search" id="sq" placeholder="Navn på pilot eller flysted" aria-label="Søk etter pilot eller flysted" autocomplete="off" value="${esc(q0)}"></p>
      <div id="sres" class="sres" aria-live="polite"></div>`;
    loadSites();
    let data = null;
    const load = () => (data ||= (async () => {
      const [users, xclubs] = await Promise.all([Store.members.pilots().then((r) => r.pilots).catch(() => []), Store.ext.clubs().catch(() => [])]);
      const ext = hasExtPilots(xclubs) ? await Promise.all([Store.ext.pilots('').then((r) => r.pilots).catch(() => []), Store.ext.siteStats({}).catch(() => [])]) : [[], []];
      const map = flSiteMap();
      return {
        pilots: [...users.map((p) => ({ name: p.name, href: '#/piloter/' + encodeURIComponent(p.id), note: [p.club, 'i Flylogg'].filter(Boolean).join(' · '), n: p.n })),
          ...ext[0].map((p) => ({ name: p.name, alt: p.aliases.map((a) => a.name).join(' '), href: '#/klubbpiloter/' + p.id, note: (p.clubs?.length ? p.clubs : p.club ? [p.club] : []).map((c) => c.short).join(', '), n: p.n }))],
        sites: [...SITE_IDS.map((id) => ({ name: siteName(id), href: '#/flysted/' + encodeURIComponent(id) + '?fane=info', note: '' })),
          ...ext[1].filter((x) => x.startId && !(map[x.startId] && siteMain(map[x.startId])))
            .map((x) => ({ name: x.name || `Startsted ${x.startId}`, href: '#/flysted/fl-' + x.startId, note: `${flCountry(x.countryId)} · ${nOf(x.starts || 0, 'start', 'starter')}`, n: x.starts || 0 }))],
      };
    })());
    // Uten forskjell på store og små bokstaver og aksenter, og ø/æ/å som o/ae/a, så «hoyfjell» finner «Høyfjell»
    const norm = (t) => String(t || '').toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const list = (title, items, v) => {
      const hits = items.filter((x) => norm(x.name + ' ' + (x.alt || '')).includes(v)).sort((a, b) => (norm(a.name).startsWith(v) ? 0 : 1) - (norm(b.name).startsWith(v) ? 0 : 1) || (b.n || 0) - (a.n || 0) || a.name.localeCompare(b.name, 'nb'));
      return `<section class="card flush"><div class="card-head pad"><h2>${title}</h2><span class="sp"></span><span class="muted small">${num(hits.length)}</span></div>
        ${hits.length ? `<ul>${hits.slice(0, 30).map((x) => `<li><a href="${esc(x.href)}">${esc(x.name)}</a>${x.note ? ` <span class="muted small">${esc(x.note)}</span>` : ''}</li>`).join('')}</ul>${hits.length > 30 ? `<p class="muted small pad">Og ${num(hits.length - 30)} til. Skriv mer.</p>` : ''}` : '<p class="muted pad">Ingen treff.</p>'}</section>`;
    };
    const run = async () => {
      const raw = $('#sq')?.value.trim() || '', v = norm(raw);
      history.replaceState(null, '', '#/sok' + (raw ? '?q=' + encodeURIComponent(raw) : ''));
      if (v.length < 2) { $('#sres').innerHTML = '<p class="muted">Skriv minst to bokstaver.</p>'; return; }
      const d = await load();
      if (stale() || norm($('#sq')?.value.trim()) !== v) return; // du har skrevet mer imens
      $('#sres').innerHTML = list('Piloter', d.pilots, v) + list('Flysteder', d.sites, v);
    };
    $('#sq').oninput = run;
    $('#sq').focus();
    run();
  }

  // Klubbturene fra startstedene hos kilden, nyeste først, med lenke til turen og piloten. Bare for den som har hentet
  // klubbpiloter (Store.ext). Tabellen viser de 100 første, og en knapp viser resten.
  function extStartTable(box, list) {
    const tid = (f) => String(f.tripId ?? String(f.id || '').slice(3));
    let shown = 100;
    const draw = () => {
      box.innerHTML = !list.length ? '<p class="muted pad">Ingen klubbturer herfra.</p>' : `<div class="hscroll"><table class="tbl small rows"><thead><tr><th>Dato</th><th>Pilot</th><th>Klubb</th><th>Klasse</th><th class="r">Tid</th><th class="r">km</th></tr></thead><tbody>
        ${list.slice(0, shown).map((f) => `<tr><td class="nowrap" data-m="a">${/^\d{1,9}$/.test(tid(f)) ? `<a class="rowlink" href="#/tur/x-${tid(f)}">${extDate(f.date)}</a>` : extDate(f.date)}${f.time ? ` <span class="muted small">${esc(f.time)}</span>` : ''}</td>
          <td data-m="b">${/^fl-\d{1,9}$/.test(f.pilotId || '') ? `<a href="#/klubbpiloter/${esc(f.pilotId)}">${esc(f.pilot || '')}</a>` : esc(f.pilot || '')}</td><td>${esc(f.club || '')}</td>
          <td>${esc(EXT_CLS[f.cls] || f.cls || '')}</td><td class="r">${f.durationSec ? fmtDur(f.durationSec) : ''}</td><td class="r">${f.distanceKm ? num(f.distanceKm, 1) : ''}</td></tr>`).join('')}</tbody></table></div>
        ${list.length > shown ? `<p class="pad2"><button class="btn sm" data-more>Vis alle ${num(list.length)}</button></p>` : ''}`;
      const more = $('[data-more]', box); if (more) more.onclick = () => { shown = Infinity; draw(); };
    };
    draw();
  }
  // Et startsted hos kilden som ikke er koblet til et flysted i Flylogg (#/flysted/fl-<id>): alle klubbturene derfra.
  // Er det koblet, går adressen til flystedet.
  async function pageExtStart(startId) {
    const own = flSiteMap()[startId];
    if (own && siteMain(own)) { location.replace('#/flysted/' + encodeURIComponent(own)); return; }
    const stale = pageToken();
    view.innerHTML = '<section class="card"><p class="muted">Henter turene herfra …</p></section>';
    // Hører starten til et sted, vises hele stedet: stedet i registeret har egen side, ellers samles startene her
    const place = await Store.places.byStart([startId]).then((r) => r.places?.[0] || null).catch(() => null);
    if (stale()) return;
    if (place && siteMain(place.id)) { location.replace('#/flysted/' + encodeURIComponent(place.id) + (location.hash.includes('?') ? '?' + location.hash.split('?')[1] : '')); return; }
    const ids = place ? place.starts.map((s) => s.startId).slice(0, 20) : [startId];
    const { flights, totals, limited } = await Store.ext.flights({ start: ids.join(','), all: '1', limit: 5000, totals: '1' }).catch(() => ({ flights: [] }));
    if (stale()) return;
    // Uten turer herfra: navnet fra registeret hos kilden
    const fs0 = flights.length ? null : await Store.flSites.byStart([startId]).then((r) => r.sites?.[0] || null).catch(() => null);
    if (stale()) return;
    if (fs0?.name) START_NAMES[fs0.name] ||= [fs0.display || fs0.name, fs0.area || null];
    const f0 = flights[0], raw = f0?.takeoff || fs0?.name || '', name = place?.name || startLabel(raw) || `Startsted ${startId}`;
    // Uten sted: vårt navn med kommunen dempet, og navnet hos kilden under når det er et annet
    const areaHtml = place ? Places.area(place) : startArea(raw) ? ` <span class="muted place-area">· ${esc(startArea(raw))}</span>` : '';
    const rawHtml = !place && raw && raw !== name ? `<div class="muted small" id="srcname">Hos ${EXT_NAME}: ${esc(raw)}</div>` : '';
    // Tallene gjelder alle turene herfra (totals fra serveren). Lista har bare de nyeste.
    const pilots = totals ? totals.pilots : new Set(flights.map((f) => f.pilotId)).size, sec = totals ? totals.sec : flights.reduce((a, f) => a + (f.durationSec || 0), 0);
    const best = totals ? (totals.best && { distanceKm: totals.best.km, pilot: totals.best.pilot })
      : flights.reduce((b, f) => ((f.distanceKm || 0) > (b?.distanceKm || 0) ? f : b), null);
    view.innerHTML = `<header class="page-head"><div><div class="crumbs"><a href="#/flysteder">Flysteder</a>${f0?.countryId ? ' · ' + esc(flCountry(f0.countryId)) : ''}</div>
        <h1>${esc(name)}${areaHtml}</h1>${rawHtml}<div class="muted">${place ? `${num(place.starts.length)} ${place.starts.length === 1 ? 'start' : 'starter'} hos ${EXT_NAME}` : `Startsted hos ${EXT_NAME}, ikke koblet til et flysted i Flylogg`}. Klubbturene er bare synlige for deg.</div></div>
        <div class="actions"><a class="btn" href="${esc(flStartUrl(startId, f0?.countryId || ''))}" target="_blank" rel="noopener">${EXT_NAME} ↗</a></div></header>
      <section class="kpis">${kpi('Turer', num(totals ? totals.flights : flights.length), '')}${kpi('Piloter', num(pilots), '')}${kpi('Flytid', hours(sec) + ' t', '')}
        ${kpi('Lengste', best?.distanceKm ? num(best.distanceKm, 1) + ' km' : '–', best?.distanceKm ? esc(best.pilot || '') : '')}</section>
      <div id="stdirs"></div>
      <section class="card flush"><div class="card-head pad"><h2>${limited ? `De ${num(limited)} nyeste turene herfra` : 'Alle turene herfra'}</h2><span class="sp"></span><span class="muted small">nyeste først</span></div><div id="xstrows"></div></section>
      ${Places.sourceCard(place, EXT_NAME)}
      <div id="sttext"></div>`;
    extStartTable($('#xstrows'), flights);
    siteText(null, null, stale, ids);
    placeDirs(place, stale);
  }
  // Turer per retning for stedet (bare eieren, fra klubbturene): fyller #stdirs når svaret kommer
  function placeDirs(place, stale) {
    if (!place || !Store.me?.owner) return;
    Store.places.directions(place.id).then((d) => { if (!stale() && $('#stdirs')) $('#stdirs').innerHTML = Places.dirCard(d, place); }).catch(() => {});
  }
  // Eierens liste over forslag til steder (#/stedsnavn): ett sted per fjell, med startene hos kilden under (src/places.js)
  async function pageNames() {
    if (!Store.me?.owner) { view.innerHTML = '<header class="page-head"><h1>Stedsnavn</h1></header><section class="card"><p>Bare eieren av siden ordner stedene.</p></section>'; return; }
    const stale = pageToken();
    view.innerHTML = '<header class="page-head"><h1><a class="crumb" href="#/flysteder">Flysteder</a> › Stedsnavn</h1></header><section class="card"><p class="muted">Lager forslagene …</p></section>';
    const [sug, saved] = await Promise.all([Store.places.suggestions(), Store.places.all()]);
    if (stale()) return;
    view.innerHTML = `<header class="page-head"><div><h1><a class="crumb" href="#/flysteder">Flysteder</a> › Stedsnavn</h1>
        <div class="muted">Ett sted per fjell, med startene under. Navnet er stedsnavnet, og kommunen kommer fra posisjonen. Turene beholder ID-en hos ${EXT_NAME}.</div></div></header>
      <p class="muted small">${num(sug.total)} forslag: stedene i registeret og startstedene med minst ${num(sug.min)} klubbturer, med startene rundt som har samme navn.</p>
      ${Places.manage(sug.suggestions, saved.places || [], EXT_NAME)}`;
    $$('[data-ok]').forEach((b) => b.onclick = async () => {
      const i = +b.dataset.ok, sec = b.closest('[data-i]'), p = Places.readForm(sec, sug.suggestions[i]);
      if (!p.name || !p.starts.length) { toast('Stedet må ha navn og minst én start'); return; }
      b.disabled = true;
      try { await Store.places.save(p); toast(`${p.name} er lagret`); sec.hidden = true; } catch (e) { toast(e.message); b.disabled = false; }
    });
    $$('[data-del]').forEach((b) => b.onclick = async () => { try { await Store.places.remove(b.dataset.del); route(); } catch (e) { toast(e.message); } });
  }
  async function pageSite(id) {
    loadSites();
    id = decodeURIComponent(id || '');
    if (/^fl-\d{1,9}$/.test(id)) return pageExtStart(id.slice(3));
    const m = siteMain(id);
    if (!m) { view.innerHTML = '<header class="page-head"><h1>Flysted</h1></header><p>Fant ikke flystedet.</p>'; return; }
    const everything = await Store.allFlights();
    // Stedet med startene under (js/places.js): kommunen ved navnet, navnet hos kilden og turer per retning
    const place = await Store.places.byId(id).then((r) => r.places?.[0] || null).catch(() => null);
    const l = sortFlights(everything.filter((f) => f.siteId === id));
    const mine = l.filter(isMine);
    const g = regionOf(id);
    view.innerHTML = `
      <header class="page-head"><div><div class="crumbs"><a href="#/flysteder">Flysteder</a>${g ? ` · ${esc(g.country)}${g.county ? ' · ' + esc(g.county) : ''}${g.muni ? ' · ' + esc(g.muni) : ''}` : ''}</div>
        <h1>${esc(m.siteName)}${Places.area(place)}</h1><div class="muted">${m.ele != null ? num(m.ele) + ' moh · ' : ''}${m.custom ? esc(m.source || 'eget sted') : `${REG_NAME}`}${windText(m.wind)}</div></div>
        <div class="actions">${m.url ? `<a class="btn" id="stdesc" href="${esc(m.url)}" target="_blank" rel="noopener">Se beskrivelsen ↗</a>` : ''}</div></header>
      <div class="seg st-tabs" id="sttabs" role="tablist" aria-label="Visning"><button role="tab" data-tab="info">Info</button><button role="tab" data-tab="stat">Statistikk</button></div>
      <div id="st-info" role="tabpanel">
      <div id="stlead"></div>
      <div id="stnow"></div>
      <div class="grid2">
        <div class="st-left"><section class="card flush"><div id="stmap" class="cmap"></div></section><div id="stair"></div><div id="stphotos"></div></div>
        <div id="sttext"></div>
      </div>
      ${Places.sourceCard(place, EXT_NAME)}
      </div>
      <div id="st-stat" role="tabpanel" hidden>
      <div id="stdirs"></div>
      <section class="kpis" id="stkpis"></section>
      <div class="grid2">
        <section class="card"><h2>Turer per måned</h2><div id="stmonths"></div></section>
      </div>
      <section class="card flush"><div class="card-head pad"><h2>Alle turer herfra</h2><span class="sp"></span>
          ${mine.filter((f) => f.track && !f.ext).length >= 2 ? `<a class="btn sm" id="stcmp" href="${esc('#/sammenlign?sted=' + encodeURIComponent(id))}" title="Dine turer herfra i samme kart og graf">Sammenlign mine</a>` : ''}
          <div class="seg" id="stf" role="group" aria-label="Vis"><button class="on" data-f="" aria-pressed="true">Alle</button><button data-f="mine" aria-pressed="false">Mine</button></div></div>
        <div class="hscroll" id="strows"></div>
        <p class="muted small pad" id="stnote">Dine turer og turene andre har delt med deg.</p></section>
      </div>`;
    // Statistikken og lista teller alle turene herfra: dine, de andre har delt med deg, og klubbturene fra startstedene
    // hos kilden som er koblet til flystedet (når du har hentet klubbpiloter). Klubbturene kommer etter, så siden tegnes
    // først med turene i Flylogg. En klubbtur som også er en tur i Flylogg (samme tur-ID hos kilden), telles én gang.
    let all = l, filt = '', shown = 100;
    const when = (f) => (f.ext ? (f.time || '') : f.start ? fmtClock(f.start) : '');
    const dateOf = (f) => (f.ext ? extDate(f.date) : fmtDate(f.date));
    const rowsHtml = (list) => '<table class="tbl small"><thead><tr><th>Dato</th><th>Pilot</th><th>Type</th><th class="r">Tid</th><th class="r">km</th><th class="r">Maks høyde</th></tr></thead><tbody>' + list.slice(0, shown).map((f) => `<tr data-href="#/tur/${f.id}" class="${isMine(f) ? 'mine' : ''}"><td class="nowrap">${tripLink(f.id, dateOf(f) + (when(f) ? ' ' + esc(when(f)) : ''))}</td>
        <td>${f.ext && pilotHrefOf(f) ? `<a href="${pilotHrefOf(f)}">${esc(pilotName(f))}</a>` : esc(pilotName(f))}${f.ext && f.club ? ` <span class="muted small">${esc(f.club)}</span>` : ''}</td><td>${f.category ? catBadge(f.category) : ''}${hikeBadge(f)} ${esc(f.stats?.score?.type || '')}</td><td class="r">${f.duration ? fmtDur(f.duration) : ''}</td>
        <td class="r">${flightKm(f) ? num(flightKm(f), 1) : ''}</td><td class="r">${f.stats?.maxAlt ? num(f.stats.maxAlt) + ' m' : ''}</td></tr>`).join('') + (list.length ? '' : '<tr><td colspan="6" class="muted">Ingen turer herfra ennå.</td></tr>') + '</tbody></table>'
      + (list.length > shown ? `<p class="pad2"><button class="btn sm" id="stmore">Vis alle ${num(list.length)}</button></p>` : '');
    const drawRows = () => {
      $('#strows').innerHTML = rowsHtml(filt ? mine : all);
      const more = $('#stmore'); if (more) more.onclick = () => { shown = Infinity; drawRows(); };
    };
    const drawStat = () => {
      const pilots = new Set(all.map((f) => (f.ext ? 'x:' + (f.pilotId || f.pilot?.name) : pilotKey(f)))).size;
      const longest = all.reduce((b, f) => (flightKm(f) > flightKm(b || {}) ? f : b), null);
      const longestT = all.reduce((b, f) => ((f.duration || 0) > (b?.duration || 0) ? f : b), null);
      const years = [...new Set(all.map((f) => f.date.slice(0, 4)).filter((y) => y > '0000'))].sort();
      $('#stkpis').innerHTML = `${kpi('Turer', num(all.length), `${num(mine.length)} av dem dine`)}
        ${kpi('Flytid', hours(all.reduce((s, f) => s + (f.duration || 0), 0)) + ' t', `${pilots} ${pilots === 1 ? 'pilot' : 'piloter'}`)}
        ${kpi('Lengste XC', longest && flightKm(longest) ? num(flightKm(longest), 1) + ' km' : '–', longest && flightKm(longest) ? esc(pilotName(longest)) + ', ' + dateOf(longest) : '')}
        ${kpi('Lengste tur', longestT ? fmtDur(longestT.duration) : '–', years.length ? (years[0] === years[years.length - 1] ? years[0] : `${years[0]}–${years[years.length - 1]}`) : '')}`;
      $('#stmonths').innerHTML = Charts.bars(MONTHS.map((x, i) => ({ label: x, value: all.filter((f) => +f.date.slice(5, 7) === i + 1).length })), { unit: 'turer', decimals: 0, name: 'Turer per måned' });
      drawRows();
    };
    drawStat();
    // Fanene Info og Statistikk. Fra Flysteder og søket åpnes Info (?fane=info), ellers Statistikk.
    // Kartet tegnes på nytt når Info vises.
    const showTab = (tab) => {
      $$('#sttabs button').forEach((x) => { const on = x.dataset.tab === tab; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); x.setAttribute('aria-selected', String(on)); });
      $('#st-info').hidden = tab !== 'info'; $('#st-stat').hidden = tab !== 'stat';
      if (tab === 'info') setTimeout(() => { if (!$('#stmap')) return; map.invalidateSize(); if (map.stBounds) map.fitBounds(map.stBounds, { padding: [40, 40], maxZoom: 14 }); }, 0);
    };
    // Fanen står i adressen (?fane=info eller ?fane=statistikk), så den kan deles og står igjen etter tilbake
    $$('#sttabs [data-tab]').forEach((b) => b.onclick = () => {
      showTab(b.dataset.tab);
      const [path, qs] = location.hash.split('?'), sp = new URLSearchParams(qs || '');
      sp.set('fane', b.dataset.tab === 'info' ? 'info' : 'statistikk');
      history.replaceState(history.state, '', path + '?' + sp);
    });
    showTab(new URLSearchParams(location.hash.split('?')[1] || '').get('fane') === 'info' ? 'info' : 'stat');
    $$('#stf [data-f]').forEach((b) => b.onclick = () => { press($$('#stf button'), (x) => x === b); filt = b.dataset.f; shown = 100; drawRows(); });
    const map = L.map('stmap');
    topoLayer().addTo(map);
    mapFullscreen($('#stmap'), map);
    cleanup.push(() => map.remove());
    const pts = [];
    // Punktene fra startstedslista. Viker for de nummererte merkene når teksten om stedet har egne punkter (siteText).
    map.stBase = L.layerGroup().addTo(map);
    LAUNCHES.filter((x) => x.site === id).forEach((x) => { pts.push([x.lat, x.lon]); L.circleMarker([x.lat, x.lon], { radius: 8, color: '#12354A', weight: 2, fillColor: '#C8F238', fillOpacity: 0.95 }).bindTooltip(esc(x.name || x.siteName) + ' (start)').addTo(map.stBase); });
    LANDINGS.filter((x) => x.site === id).forEach((x) => { pts.push([x.lat, x.lon]); L.circleMarker([x.lat, x.lon], { radius: 6, color: '#12354A', weight: 1.5, fillColor: '#fff', fillOpacity: 0.95 }).bindTooltip(esc(x.name) + ' (landing)').addTo(map.stBase); });
    if (pts.length > 1) { map.stBounds = L.latLngBounds(pts); map.fitBounds(map.stBounds, { padding: [30, 30], maxZoom: 13 }); } else map.setView(pts[0] || [m.lat, m.lon], 12);
    siteAirspace(m, pageToken());
    siteNow(m, pageToken());
    // Startretning og termikk fra klubbsporene, for startstedene hos kilden som er koblet til flystedet (js/extsite.js)
    const flIds = [...new Set([...Object.entries(flSiteMap()).filter(([, s]) => s === id).map(([k]) => k), ...(place?.starts || []).map((s) => s.startId)])];
    placeDirs(place, pageToken());
    // Teksten om stedet fra startstedsregisteret (src/sitetext.js): ingress og «Før du starter» øverst, resten nederst.
    // Har registeret lite tekst, kommer beskrivelsen fra startstedsdatabasen i tillegg.
    siteText(m.custom ? null : id, map, pageToken(), [...flIds, m.extStartId].filter(Boolean));
    ExtSite.show($('#stmap')?.closest('.grid2'), flIds, { map, alive: () => !!$('#stmap') });
    // Klubbturene fra startstedene hos kilden som er koblet til flystedet: alle piloter, lagt inn i statistikken og lista
    if (flIds.length) {
      const stale = pageToken();
      Store.ext.flights({ start: flIds.slice(0, 20).join(','), all: '1', limit: 5000 }).then(({ flights, limited }) => {
        if (stale() || !$('#stkpis')) return;
        const known = new Set(l.map((f) => String(f.extRef?.tripId || '')).filter(Boolean));
        const club = (flights || []).filter((x) => /^\d{1,9}$/.test(String(x.tripId || '')) && !known.has(String(x.tripId))).map((x) => ({
          id: 'x-' + x.tripId, ext: true, own: false, date: x.date || '0000-00-00', time: x.time || '', duration: x.durationSec || 0, category: x.cls || '',
          pilot: { name: x.pilot || 'Ukjent', me: false }, pilotId: x.pilotId, club: x.club || '', stats: { score: { km: x.distanceKm || 0 } } }));
        if (!club.length) return;
        const at = (f) => f.date + ' ' + when(f);
        all = [...l, ...club].sort((a, b) => at(b).localeCompare(at(a)));
        // Kortet ned til de nyeste: sagt rett ut, så tallene ikke leses som alle turene herfra
        $('#stnote').textContent = `Dine turer, turene andre har delt med deg, og ${limited ? `de ${num(club.length)} nyeste klubbturene` : `${num(club.length)} klubbturer`} fra ${EXT_NAME}.${limited ? ' Eldre klubbturer er ikke med i tallene.' : ''} Klubbturene ser bare du.`;
        drawStat();
      }).catch(() => {});
    }
    if (!g) lookupRegions([id], { done: (n) => { if (n) pageSite(encodeURIComponent(id)); } });
  }

  // Teksten om et flysted fra startstedsregisteret. Bare tekst og tall kommer fra API-et, og alt settes inn med esc().
  // Teksten redigeres i registeret, så siden lenker dit for resten og for å melde fra om feil.
  async function siteText(id, map, stale, flIds = []) {
    let j = null;
    if (id) try { const r = await fetch('api/sitetext?' + new URLSearchParams({ site: id }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (r.ok) j = await r.json(); } catch { /* uten tekst */ }
    const t = (j && j.text) || null;
    // Lite tekst i registeret (eller ingen): beskrivelsen fra startstedsdatabasen tas med
    const thin = !t || (!t.hazards?.length && !t.start?.text?.length && !t.start?.launches?.some((l) => l.text));
    const ids = [...new Set([...(t?.startIds || []), ...flIds].map(String))].filter((x) => /^\d{1,9}$/.test(x)).slice(0, 10);
    const fl = thin && ids.length ? await flDescription(ids) : null;
    if (stale() || !$('#sttext') || (!t && !fl)) return;
    if (!t) { $('#sttext').innerHTML = `<section class="card st-text"><div class="card-head flushhead"><h2>Om stedet</h2></div>${flCard(fl, true)}</section>`; return; }
    const dirs = (l) => (l || []).map((d) => WIND_NO[d] || d).join(' ');
    const page = /^https:\/\//.test(j.url || '') ? j.url : null;
    // Hele siden lenkes fra kortet, så knappen øverst trengs ikke når teksten vises her
    if (page) $('#stdesc')?.remove();
    // Øverst: ingressen og farene, med teksten til hver fare bak et trykk
    $('#stlead').innerHTML = `${t.lead ? `<p class="st-lead">${esc(t.lead)}</p>` : ''}${t.hazards?.length ? `<div class="alert st-haz" role="note"><strong>Før du starter</strong>${t.hazards.map((h) => h.text ? `<details><summary>${esc(h.title)}</summary><p>${esc(h.text)}</p></details>` : `<div>${esc(h.title)}</div>`).join('')}</div>` : ''}`;
    // Elementene på stedet: hver start med sine retninger, landingene og parkeringen, nummerert likt som på kartet.
    // Resten av teksten ligger bak «Mer».
    const acc = t.access || {}, pt = t.points || {}, more = [];
    if (t.start?.text?.length) more.push(['Om starten', t.start.text]);
    if (t.landing?.text?.length > 1) more.push(['Om landingen', t.landing.text.slice(1)]);
    const launches = pt.launches?.length ? pt.launches : (t.start?.launches || []).map((l) => ({ ...l, lat: null }));
    const rows = [];
    launches.forEach((l, i) => rows.push(`<li class="${l.ok ? '' : 'st-no'}"><span class="st-n ${l.ok ? 'st-n-s' : 'st-n-x'}">S${i + 1}</span>${rose(l.dirs, l.ok)}<span><strong>${esc(dirs(l.dirs))}</strong>${l.cats?.length ? ' · ' + esc(l.cats.join('/')) : l.ok ? '' : ' · ikke egnet'}${l.text ? '<br>' + esc(l.text) : ''}</span></li>`));
    (pt.landings || []).forEach((x, i) => rows.push(`<li><span class="st-n st-n-l">L${i + 1}</span><span></span><span><strong>${esc(x.name || 'Landing')}</strong>${i === 0 && t.landing?.glide ? ' · glid ' + esc(t.landing.glide) : ''}${i === 0 && t.landing?.text?.[0] ? '<br>' + esc(t.landing.text[0]) : ''}</span></li>`));
    if (!pt.landings?.length && (t.landing?.text?.length || t.landing?.glide)) rows.push(`<li><span class="st-n st-n-l">L</span><span></span><span><strong>Landing</strong>${t.landing.glide ? ' · glid ' + esc(t.landing.glide) : ''}${t.landing.text?.[0] ? '<br>' + esc(t.landing.text[0]) : ''}</span></li>`);
    const park = acc.facts?.find((x) => /parkering/i.test(x.label)), way = acc.facts?.filter((x) => x !== park) || [];
    if (park || pt.parking?.length) rows.push(`<li><span class="st-n st-n-p">P</span><span></span><span><strong>Parkering</strong>${park ? '<br>' + esc(park.text) : ''}</span></li>`);
    if (acc.stats?.length || way.length || acc.gpx) rows.push(`<li><span class="st-n st-n-r">↗</span><span></span><span><strong>Til start</strong>${acc.stats?.length ? ' · ' + esc(acc.stats.map((x) => `${x.value} ${x.unit || ''}`.trim()).join(' · ')) : ''}${way.length ? '<br>' + way.map((x) => esc(x.text)).join(' ') : ''}${/^https:\/\//.test(acc.gpx || '') ? ` <a href="${esc(acc.gpx)}" target="_blank" rel="noopener">Gangrute (GPX) ↗</a>` : ''}</span></li>`);
    const ph = t.photos || [];
    const when = [t.reviewed && 'gjennomgått ' + t.reviewed, t.updated && 'endret ' + t.updated].filter(Boolean).join(', ');
    $('#sttext').innerHTML = `<section class="card st-text"><div class="card-head flushhead"><h2>Om stedet</h2><span class="sp"></span>${page ? `<a class="small" href="${esc(page)}" target="_blank" rel="noopener">Hele siden ↗</a>` : ''}</div>
      ${rows.length ? `<ul class="st-dirs">${rows.join('')}</ul>` : ''}
      ${more.map(([h, l]) => `<details class="st-more"><summary>${esc(h)}</summary>${l.map((x) => `<p>${esc(x)}</p>`).join('')}</details>`).join('')}
      ${fl ? flCard(fl, true) : ''}
      <p class="muted small">Fra ${REG_NAME}${when ? ', ' + esc(when) : ''}${page ? ` · <a href="${esc(page)}#h-report" target="_blank" rel="noopener">Meld fra om endring ↗</a>` : ''}. Veiledende: hver pilot vurderer selv stedet og forholdene.</p></section>`;
    if (ph.length && $('#stphotos')) $('#stphotos').innerHTML = `<section class="card"><div class="card-head flushhead"><h2>Bilder</h2><span class="sp"></span>${page && t.photosTotal > ph.length ? `<a class="small" href="${esc(page)}#h-images" target="_blank" rel="noopener">Alle ${t.photosTotal} ↗</a>` : ''}</div>
      <div class="st-photos">${ph.map((p) => `<figure><a class="st-zoom" href="${esc(p.src)}" data-cap="${esc(p.caption || p.alt || '')}"><img src="${esc(p.src)}" alt="${esc(p.alt || '')}" loading="lazy" decoding="async" width="800" height="450"></a><figcaption>${esc(p.caption || '')}</figcaption></figure>`).join('')}</div>
      ${ph[0].credit ? `<p class="muted small">Foto: ${esc(ph[0].credit)}${ph[0].license ? ', ' + esc(ph[0].license) : ''}</p>` : ''}</section>`;
    // Punktene fra registeret på kartet, med de samme merkene som lista: S1.., L1.., P og gangruten
    if (!map || !$('#stmap')) return;
    if (launches.some((x) => x.lat != null) || pt.landings?.length) map.stBase?.clearLayers();
    const marks = [];
    const num1 = (ll, label, cls) => marks.push({ ll: L.latLng(ll), line: L.polyline([ll, ll], { color: '#12354A', weight: 1.5, opacity: 0.9, interactive: false }).addTo(map),
      mk: L.circleMarker(ll, { radius: 9, color: '#12354A', weight: 2, fillColor: cls === 's' ? '#C8F238' : cls === 'p' ? '#5B8DEF' : '#fff', fillOpacity: 1 })
        .bindTooltip(label, { permanent: true, direction: 'center', className: 'st-maplabel' }).addTo(map) });
    // Vindretningene for hver start som sektorer på kartet, som på flystedssiden: 45° per retning, pekende mot der vinden
    // kommer fra. Grønn er best, gul er mulig, grå er ikke egnet. Starter på samme punkt tegnes én gang per retning.
    const SECT = { p: '#7CC242', m: '#F2C230', n: '#8A97A3' }, drawn = new Set();
    for (const x of launches) {
      if (x.lat == null) continue;
      x.dirs.forEach((d, i) => {
        const q = x.q?.[i] || (x.ok ? 'p' : 'n'), key = `${x.lat},${x.lon},${d}`, deg = WIND_DIRS.indexOf(d) * 45;
        if (deg < 0 || drawn.has(key)) return;
        drawn.add(key);
        const R = 260, pts = [[x.lat, x.lon]];
        for (let a = deg - 22.5; a <= deg + 22.5 + 1e-9; a += 7.5) {
          const r = (a * Math.PI) / 180;
          pts.push([x.lat + (R * Math.cos(r)) / 111320, x.lon + (R * Math.sin(r)) / (111320 * Math.cos((x.lat * Math.PI) / 180))]);
        }
        L.polygon(pts, { color: SECT[q], weight: 1, opacity: 0.9, fillColor: SECT[q], fillOpacity: q === 'n' ? 0.18 : 0.35, interactive: false }).addTo(map);
      });
    }
    if (pt.route?.length > 1) L.polyline(pt.route, { color: '#C8F238', weight: 3, dashArray: '6 6' }).bindTooltip('Gangrute til start').addTo(map);
    // Starter uten eget punkt ligger på hovedstarten: bare den første av dem får et merke, og aldri en som ikke er egnet
    let main = false;
    launches.forEach((x, i) => { if (x.lat == null || !x.ok || (!x.own && main)) return; if (!x.own) main = true; num1([x.lat, x.lon], 'S' + (i + 1), 's'); });
    (pt.landings || []).forEach((x, i) => num1([x.lat, x.lon], 'L' + (i + 1), 'l'));
    (pt.parking || []).forEach((x) => num1([x.lat, x.lon], 'P', 'p'));
    const all = [...launches.filter((x) => x.lat != null), ...(pt.landings || []), ...(pt.parking || [])].map((x) => [x.lat, x.lon]);
    if (all.length > 1) { map.stBounds = L.latLngBounds(all); map.fitBounds(map.stBounds, { padding: [40, 40], maxZoom: 14 }); }
    // Merker som ligger oppå hverandre, flyttes ut i en ring rundt punktet med en strek tilbake dit, så alle kan leses.
    // Regnes på nytt ved hver zoom, så de står på plass når det er plass.
    const spread = () => {
      const placed = [], R = 26;
      for (const x of marks) {
        const p = map.latLngToLayerPoint(x.ll);
        let q = p;
        for (let k = 0; k < 16 && placed.some((o) => o.distanceTo(q) < 22); k++) {
          const a = (k * 2 * Math.PI) / 8 - Math.PI / 2, r = R * (k < 8 ? 1 : 1.9);
          q = p.add([Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)]);
        }
        placed.push(q);
        const at = q === p ? x.ll : map.layerPointToLatLng(q);
        x.mk.setLatLng(at); x.line.setLatLngs([x.ll, at]);
      }
    };
    map.on('zoomend', spread);
    spread();
  }

  // Været nå: de nærmeste stasjonene med siste måling og webkameraene ved dem, fra Været (src/sitewx.js). Én lav rad.
  async function siteNow(m, stale) {
    if (m?.lat == null || m?.lon == null) return;
    let r = null;
    try { const x = await fetch('api/sitewx?' + new URLSearchParams({ lat: m.lat, lon: m.lon }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (x.ok) r = await x.json(); } catch { /* uten været */ }
    if (stale() || !$('#stnow') || !r || r.down || (!r.stations?.length && !r.cameras?.length)) return;
    const pt = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const from = (d) => (Number.isFinite(d) ? WIND_NO[pt[Math.round(((d % 360) + 360) % 360 / 45) % 8]] : '');
    const mins = (t) => { const n = Math.max(0, Math.round((Date.now() - Date.parse(t)) / 60e3)); return n < 60 ? `${n} min` : `${Math.round(n / 60)} t`; };
    const one = (v) => (v == null ? '' : (Math.round(v * 10) / 10).toLocaleString('nb-NO'));
    // Pila peker dit vinden blåser (fra retningen + 180°)
    const arrow = (d) => (Number.isFinite(d) ? `<svg class="st-now-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2 L12 13 L8 10.5 L4 13 Z" transform="rotate(${Math.round(d + 180)} 8 8)"/></svg>` : '');
    const wxBase = WX_BASE, inApp = IN_APP, tgt = WX_TGT, wxLink = wxStationHref;
    const credits = [...new Set([...r.stations, ...r.cameras].map((x) => x.credit).filter(Boolean))];
    // Stasjoner på starten (samme regel som lenken fra Været: innen 500 m og høyst 150 m i høyde) er startens egne
    // målinger. De andre er bare i nærheten, med avstand og høyde.
    const isOn = (x) => x.km != null && x.km <= 0.5 && (m.ele == null || x.masl == null || Math.abs(x.masl - m.ele) <= 150);
    const onStart = r.stations.filter(isOn), near = r.stations.filter((x) => !isOn(x));
    const stRow = (s) => `<li><a href="${esc(wxLink(s))}"${tgt}><span class="st-now-name">${esc(s.name)}</span><span class="muted">${s.km != null ? one(s.km) + ' km' : ''}${s.masl != null ? ' · ' + num(s.masl) + ' moh' : ''}</span>
        <span class="st-now-val">${s.wind_ms != null ? `${arrow(s.dir_deg)}<strong>${one(s.wind_ms)}</strong>${s.gust_ms != null ? ` (${one(s.gust_ms)})` : ''} m/s ${esc(from(s.dir_deg))}` : ''}${s.temp_c != null ? ` · ${one(s.temp_c)} °C` : ''}</span><span class="muted">${mins(s.time)} siden</span></a></li>`;
    $('#stnow').innerHTML = `<section class="card st-now"><div class="st-now-head"><h2>Nå</h2><span class="sp"></span><a class="small" href="${wxBase}"${tgt}>Været${inApp ? '' : ' ↗'}</a></div>
      ${onStart.length ? `<p class="st-now-group">På starten</p><ul class="st-now-list">${onStart.map(stRow).join('')}</ul>` : ''}
      ${near.length ? `<p class="st-now-group">I nærheten</p><ul class="st-now-list">${near.map(stRow).join('')}</ul>` : ''}
      ${r.cameras.length ? `<div class="st-now-cams">${r.cameras.map((c) => `<figure><a class="st-zoom" href="${esc(c.image)}" data-cap="${esc(c.name)}"><img src="${esc(c.image)}" alt="${esc(c.name)}" loading="lazy"></a><figcaption>${esc(c.name)}</figcaption></figure>`).join('')}</div>` : ''}
      ${credits.length ? `<p class="st-now-credit muted">${credits.map(esc).join(' · ')}</p>` : ''}</section>`;
    // Kamerabilder som ikke kommer, skjules i stedet for å stå tomme
    $$('#stnow .st-now-cams img').forEach((img) => img.addEventListener('error', () => { const f = img.closest('figure'); if (f) f.hidden = true; }, { once: true }));
  }

  // Luftrommet over starten som en høydeprofil: start, landing og grensen for nærmeste luftrom over, fra den felles
  // luftromstjenesten (/api/airspace/zones?lat=&lon=). Landingshøyden kommer fra registeret når den finnes der.
  async function siteAirspace(m, stale) {
    if (m?.lat == null || m?.lon == null) return;
    let a = null, landEle = null;
    try { a = await (await fetch('api/airspace/zones?' + new URLSearchParams({ lat: m.lat, lon: m.lon }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } })).json(); } catch { /* uten luftrom */ }
    if (!m.custom) try { const r = await fetch('api/sitetext?' + new URLSearchParams({ site: m.site }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (r.ok) landEle = (await r.json()).text?.landingEle ?? null; } catch { /* uten landing */ }
    if (stale() || !$('#stair') || !a || a.missing) return;
    const start = Number.isFinite(m.ele) ? m.ele : null, c = a.ceiling;
    const ft = (x) => num(Math.round(x / 0.3048 / 100) * 100);
    let svg = '', title;
    if (c && !c.gnd && start != null) {
      // Tegning sett fra siden, som på flystedssiden: luftrommet som et bånd øverst, terrenget med start og landing
      // under, og en pil fra starten opp til grensen med avstanden. Høyden er i skala; terrenget mellom er bare antydet.
      const gap = c.ceiling - start, land = landEle != null && landEle < start ? landEle : null;
      const lo = Math.max(0, (land ?? start) - Math.max(80, gap * 0.15)), W = 360, H = 150, top = 40, bot = H - 8;
      const y = (h) => +(bot - (bot - top) * (h - lo) / Math.max(c.ceiling - lo, 1)).toFixed(1);
      const ys = y(start), yl = land != null ? y(land) : Math.min(bot - 4, ys + 40), xs = 110, xl = 262;
      const ground = [[0, Math.min(bot - 2, ys + 26)], [55, ys + 10], [xs, ys], [180, (ys + yl) / 2 + 6], [xl, yl], [W, Math.min(bot - 2, yl + 4)]];
      title = `${c.name} begynner ${num(gap)} m over starten: grensen er ${num(c.ceiling)} moh, og starten ligger på ${num(start)} moh.`;
      const ya = (ys - 7 + top + 3) / 2;
      svg = `<svg class="st-air" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
        <defs><marker id="st-air-head" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z" class="st-air-headm"/></marker></defs>
        <rect x="0" y="0" width="${W}" height="${top}" class="st-air-band"/><line x1="0" x2="${W}" y1="${top}" y2="${top}" class="st-air-limit"/>
        <text x="10" y="17" class="st-air-name">${esc(c.name)}${c.cls ? ' · klasse ' + esc(c.cls) : ''}${c.unconfirmed ? ' · ubekreftet' : ''}</text>
        <text x="10" y="32" class="st-air-small st-air-onband">fra ${num(c.ceiling)} moh (${ft(c.ceiling)} ft)</text>
        <polygon points="${ground.map((p) => p.join(',')).join(' ')} ${W},${H} 0,${H}" class="st-air-terrain"/>
        ${ys - top > 24 ? `<line x1="${xs}" x2="${xs}" y1="${ys - 7}" y2="${top + 3}" class="st-air-arrow" marker-start="url(#st-air-head)" marker-end="url(#st-air-head)"/>` : ''}
        <text x="${xs - 10}" y="${ya + 4}" text-anchor="end" class="st-air-gap">${num(gap)} m</text>
        <text x="${xs - 10}" y="${ya + 17}" text-anchor="end" class="st-air-small">over start</text>
        ${land != null ? `<circle cx="${xl}" cy="${yl}" r="5" class="st-air-landing"/><text x="${xl}" y="${Math.max(top + 14, yl - 10)}" text-anchor="middle" class="st-air-label">Landing ${num(land)} moh</text>` : ''}
        <circle cx="${xs}" cy="${ys}" r="5.5" class="st-air-launch"/><text x="${xs + 12}" y="${ys + 5}" class="st-air-label">Start ${num(start)} moh</text></svg>`;
    } else title = c?.gnd ? `${c.name} går helt ned til bakken her.` : c ? `${c.name} fra ${num(c.ceiling)} moh.` : a.coverage === 'full' ? 'Ingen kontrollert luftrom over starten.' : 'Luftrommet over starten er ikke kjent.';
    // Med tegning står navn, klasse og grense i den; uten tegning står svaret som tekst
    const head = svg ? '' : `<p class="st-air-head">${esc(title)}</p>`;
    $('#stair').innerHTML = `<section class="card st-air-card"><div class="card-head flushhead"><h2>Luftrom over starten</h2><span class="sp"></span><a class="small" href="https://ippc.no" target="_blank" rel="noopener">IPPC ↗</a></div>
      ${head}${svg}<p class="muted small">${a.stale ? 'Siste kjente luftrom. ' : ''}Fra den felles luftromstjenesten. Veiledende: sjekk NOTAM og IPPC før du flyr.</p></section>`;
  }

  // Bildene på stedssiden (fra flystedssiden og webkameraene) åpnes store i et vindu over siden. Trykk hvor som helst,
  // ✕ eller Esc lukker. Lenken til bildet virker som før om skriptet ikke kjører.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a.st-zoom'); if (!a) return;
    e.preventDefault();
    let d = document.getElementById('st-lb');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'st-lb'; d.className = 'st-lb';
      const img = document.createElement('img'), cap = document.createElement('p'), x = document.createElement('button');
      x.type = 'button'; x.className = 'st-lb-x'; x.textContent = '✕'; x.title = 'Lukk (Esc)'; x.setAttribute('aria-label', 'Lukk');
      d.append(x, img, cap); document.body.append(d);
      d.addEventListener('click', () => d.close());
    }
    const img = d.querySelector('img');
    img.src = a.getAttribute('href'); img.alt = a.querySelector('img')?.alt || '';
    d.querySelector('p').textContent = a.dataset.cap || '';
    d.showModal();
  });
  // Liten vindrose for én start: sektorene for retningene er fylt
  const rose = (list, ok = true) => `<svg class="st-rose${ok ? '' : ' off'}" viewBox="-12 -12 24 24" aria-hidden="true"><circle r="11" class="st-rose-bg"/>${WIND_DIRS.map((d, i) => {
    const a0 = (i * 45 - 22.5 - 90) * Math.PI / 180, a1 = (i * 45 + 22.5 - 90) * Math.PI / 180, f = (v) => v.toFixed(2);
    return `<path d="M0,0 L${f(11 * Math.cos(a0))},${f(11 * Math.sin(a0))} A11,11 0 0 1 ${f(11 * Math.cos(a1))},${f(11 * Math.sin(a1))} Z" class="${(list || []).includes(d) ? 'on' : ''}"/>`;
  }).join('')}</svg>`;
  // Beskrivelsen fra startstedsdatabasen (fl_sites) for startstedene: den lengste, uten HTML
  async function flDescription(ids) {
    let sites = [];
    try { sites = (await Store.flSites.byStart(ids)).sites || []; } catch { return null; }
    const clean = (x) => noTags(x.descr).replace(/&lt;|&gt;/g, '').trim();
    const best = sites.filter((x) => clean(x)).sort((a, b) => clean(b).length - clean(a).length)[0];
    return best ? { text: clean(best).slice(0, 3000), record: best.details?.record || null, dirs: Array.isArray(best.details?.directions) ? best.details.directions : [], url: best.url || flStartUrl(best.startId, best.countryId || '') } : null;
  }
  const flCard = (fl, inner) => `<${inner ? 'div' : 'section class="card"'} class="st-fl"><h3>Beskrivelse</h3>${fl.dirs?.length ? `<p class="st-fldirs">${rose(fl.dirs)}<span>Startretninger: <strong>${esc(fl.dirs.map((d) => WIND_NO[d] || d).join(' '))}</strong></span></p>` : ''}${fl.text.split(/\n+/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${esc(x)}</p>`).join('')}
    ${fl.record ? `<p><strong>Stedsrekord:</strong> ${esc(fl.record)}</p>` : ''}
    <p class="muted small">Skrevet av brukerne hos ${EXT_NAME}${/^https:\/\//.test(fl.url || '') ? ` · <a href="${esc(fl.url)}" target="_blank" rel="noopener">Se der ↗</a>` : ''}</p></${inner ? 'div' : 'section'}>`;

  // ---------- appen ----------
  const WIND_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const WIND_NO = { N: 'N', NE: 'NØ', E: 'Ø', SE: 'SØ', S: 'S', SW: 'SV', W: 'V', NW: 'NV' };
  const windText = (w) => { if (!w) return ''; const d = WIND_DIRS.filter((k) => w[k] > 0); return d.length ? ` <span class="muted small" title="Vindretninger fra ${APP_NAME}">vind ${d.map((k) => WIND_NO[k]).join(', ')}</span>` : ''; };
  async function pgApi(path, opts = {}) {
    const r = await fetch('api/app' + path, { credentials: 'same-origin', ...opts, headers: { 'X-Flylogg': '1', ...(opts.headers || {}) } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.error || 'Feil ' + r.status), { status: r.status }); }
    return r;
  }
  // Kobler turer i appkoblingen til turene i loggen: starttid innen 5 min, ellers samme dag, start innen 1,5 km og lik flytid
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
          // Starttid innen 5 min, eller avgangen vår ligger inne i opptaket hos appen (som kan starte før avgang)
          const end = Date.parse(p.end_time) || t + (p.duration_sec || 0) * 1000;
          const d = Math.abs(f.start - t), inside = f.start >= t - 60000 && f.start <= end;
          const score = d < 300000 ? d : inside ? 300000 + d : Infinity;
          if (score < bd) { best = f; bd = score; }
          continue;
        }
        const sameDay = f.date === osloDate(t);
        const site = siteMain(f.siteId);
        const near = site && p.launch_lat != null ? Analysis.dist(site, { lat: p.launch_lat, lon: p.launch_lng }) < 1500 : true;
        const dur = f.duration && p.duration_sec ? Math.abs(f.duration - p.duration_sec) / Math.max(f.duration, p.duration_sec) : 1;
        if (sameDay && near && dur < 0.25 && 600000 + dur * 1e6 < bd) { best = f; bd = 600000 + dur * 1e6; }
      }
      if (best) { used.add(best.id); pairs.push({ f: best, p }); }
    }
    // Turer appen har to ganger (f.eks. tatt opp i appen og importert fra kilden): samme tidsrom som en tur som alt er koblet
    const dupOf = (p) => { const t = ts(p), end = Date.parse(p.end_time) || t + (p.duration_sec || 0) * 1000; return pairs.find((x) => x.f.start && (Math.abs(x.f.start - t) < 300000 || (x.f.start >= t - 60000 && x.f.start <= end)))?.f || null; };
    const onlyPg = pgl.filter((p) => !pairs.some((x) => x.p === p));
    onlyPg.forEach((p) => { p.dupOf = dupOf(p); });
    return { pairs, onlyPg, onlyOwn: own.filter((f) => !used.has(f.id)) };
  }
  const pgSummary = (p) => ({ id: p.id, start: p.start_time, dur: p.duration_sec, dist: p.total_distance, maxAlt: p.max_altitude, gain: p.max_altitude_gain, launchAlt: p.launch_alt,
    climb: p.max_climb, sink: p.max_sink, speed: p.max_speed, xcKm: p.xc_distance_m != null ? p.xc_distance_m / 1000 : null, xcPts: p.xc_score, xcType: p.xc_type, site: p.takeoff_site_name, glider: p.glider_type, imported: p.source_platform, synced: Date.now() });

  function pgCompareCard(f, an) {
    const p = f.appRef; if (!p) return '';
    const XT = { free: 'fri flyging', free_flight: 'fri flyging', flat: 'flat trekant', flat_triangle: 'flat trekant', fai: 'FAI-trekant', fai_triangle: 'FAI-trekant', triangle: 'trekant', out_and_return: 'ut og hjem' };
    const row = (label, ours, theirs, fmt, unit = '') => {
      const d = ours != null && theirs != null ? ours - theirs : null;
      return `<tr><td>${label}</td><td class="r">${ours != null ? fmt(ours) + unit : '–'}</td><td class="r">${theirs != null ? fmt(theirs) + unit : '–'}</td><td class="r muted">${d != null && Math.abs(d) > 1e-6 ? (d > 0 ? '+' : '−') + fmt(Math.abs(d)) + unit : ''}</td></tr>`;
    };
    const sc = an.score?.best;
    return `<section class="card flush"><div class="card-head"><h2>Samme tur hos ${APP_NAME}</h2><span class="sp"></span><span class="muted small">hentet ${fmtDate(new Date(p.synced).toISOString().slice(0, 10))}${p.imported ? ` · importert dit fra ${esc(p.imported)}` : ''}</span></div>
      <table class="tbl"><thead><tr><th></th><th class="r">Flyloggen</th><th class="r">${APP_NAME}</th><th class="r">Forskjell</th></tr></thead><tbody>
      ${row('Flytid', f.duration, p.dur, (v) => fmtDur(v))}
      ${row('Sporlengde', an.trackLength, p.dist, (v) => num(v / 1000, 1), ' km')}
      ${row('Maks høyde', an.maxAlt, p.maxAlt, (v) => num(v), ' moh')}
      ${row('Høyde over start', an.maxAboveTakeoff, p.gain, (v) => num(v), ' m')}
      ${row('Beste stig (30–60 s)', an.maxClimb60, p.climb, (v) => num(v, 1), ' m/s')}
      ${row('XC-distanse', sc ? sc.km : null, p.xcKm, (v) => num(v, 1), ' km')}
      ${row('XC-poeng', sc ? sc.points : null, p.xcPts, (v) => num(v, 1), ' p')}
      </tbody></table>
      <p class="muted small pad2">${sc && p.xcType ? `Flyloggen: ${esc(sc.type)}. appRef: ${esc(XT[p.xcType] || p.xcType)}. ` : ''}Forskjeller kommer av høydekilde (GPS eller baro), hvor start og landing settes, og glatting. ${APP_NAME} bruker 30 s snitt for stig, vi 60 s.</p></section>`;
  }

  // Svar fra appkoblingen (src/applink.js), som tekst
  const PG_ERRORS = {
    'annen-nettleser': 'Den ble startet i en annen nettleser eller av en annen bruker. Start koblingen på nytt her.',
    'utløpt': 'Det tok for lang tid. Start koblingen på nytt.',
    'ukjent-forespørsel': 'Forespørselen er ukjent eller allerede brukt. Start koblingen på nytt.',
    'mangler-kode': `${APP_NAME} sendte ikke noe svar. Start koblingen på nytt.`,
    access_denied: `Du avslo tilgangen hos ${APP_NAME}.`,
  };
  async function pageApp() {
    const stale = pageToken();
    const q = new URLSearchParams((location.hash.split('?')[1]) || '');
    let st = { connected: false };
    try { st = await (await pgApi('/status')).json(); } catch (e) { toast(e.message); }
    if (stale()) return;
    view.innerHTML = `
      <header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger i Flylogg</a> › ${APP_NAME}</h1></header>
      ${q.get('ok') ? `<div class="alert ok">Koblet til ${APP_NAME}.</div>` : q.get('feil') ? `<div class="alert">Koblingen ble ikke laget. ${esc(PG_ERRORS[q.get('feil')] || `(${q.get('feil')})`)}</div>` : ''}
      <section class="card">
        <h2>Kobling</h2>
        ${st.connected ? `<p>Koblet til <b>${st.name ? esc(st.name) : APP_NAME}</b>. Tilgangen varer til ${fmtDate(new Date(st.expiresAt).toISOString().slice(0, 10))}${st.scope ? ` (${esc(st.scope)})` : ''}.</p>
          <p><button class="btn primary" id="pgsync">Hent turene fra ${APP_NAME}</button> <button class="btn" id="pgdis">Koble fra</button></p>`
        : `<p>Koble flyloggen til ${APP_NAME} for å hente turene dine derfra og sammenligne tallene. Du logger inn hos ${APP_NAME} og godkjenner lesetilgang.</p>
          <p><a class="btn primary" href="api/app/connect">Koble til ${APP_NAME}</a></p>`}
        <p class="muted small">Tilgangen er bare lesing (flights:read, world:read). Tokenet lagres kryptert på serveren og sendes aldri til nettleseren. «Koble fra» trekker det tilbake hos ${APP_NAME}.
          Startsteder og luftrom fra ${APP_NAME} brukes uansett, uten kobling.</p>
      </section>
      <div id="pgres"></div>`;
    if (!st.connected) return;
    $('#pgdis').onclick = async () => { if (!confirm(`Koble fra ${APP_NAME}? Tokenet trekkes tilbake og slettes.`)) return; await pgApi('/disconnect', { method: 'POST' }); location.hash = '#/app'; route(); };
    $('#pgsync').onclick = async () => {
      const res = $('#pgres');
      res.innerHTML = `<section class="card"><p class="muted">Henter turene fra ${APP_NAME} …</p></section>`;
      let pgl;
      try { pgl = (await (await pgApi('/flights')).json()).flights; } catch (e) { res.innerHTML = `<div class="alert">${esc(e.message)}</div>`; return; }
      // appen lagrer også gåturer, bilturer og ukjent aktivitet. Ta bare med flyturer: merket «fly», eller importert fra kilden.
      const all = pgl;
      pgl = all.filter((p) => (p.activity_type === 'fly' || p.source_platform === window.Src.get('app.extPlatform')) && /paraglide|speedfly|hangglide|tandem/.test(p.equipment_kind || ''));
      const own = (await Store.allFlights()).filter((f) => isMine(f));
      const m = matchPg(own, pgl);
      // Lagre koblingen og tallene fra appen på turene som har endret seg
      const changed = m.pairs.filter(({ f, p }) => !f.appRef || f.appRef.id !== p.id || f.appRef.dur !== p.duration_sec || f.appRef.xcPts !== p.xc_score);
      let n = 0;
      res.innerHTML = `<section class="card"><p class="muted">Kobler ${changed.length} turer …</p></section>`;
      await Promise.all(Array.from({ length: 6 }, async () => { while (changed.length) { const { f, p } = changed.pop(); f.appRef = pgSummary(p); await Store.putFlight(f); n++; } }));
      const noDate = (p) => !p.start_time || p.start_time < '1971';
      const sel = new Set(m.onlyPg.filter((p) => p.track_point_count > 0 && !noDate(p) && !p.dupOf).map((p) => p.id));
      const draw = () => {
        res.innerHTML = `
          <div class="kpis">
            ${kpi(`Flyturer hos ${APP_NAME}`, num(pgl.length), all.length > pgl.length ? `${all.length - pgl.length} andre aktiviteter er utelatt` : '')}
            ${kpi('Koblet til turer her', num(m.pairs.length), `${n} oppdatert nå`)}
            ${kpi(`Bare hos ${APP_NAME}`, num(m.onlyPg.length), `${m.onlyPg.filter((p) => p.track_point_count > 0).length} med spor`)}
            ${kpi('Bare her', num(m.onlyOwn.length), 'egne turer uten treff')}
          </div>
          ${m.onlyPg.length ? `<section class="card flush"><div class="card-head"><h2>Bare hos ${APP_NAME}</h2><span class="sp"></span><button class="btn primary sm" id="pgimp">Importer ${sel.size} valgte</button></div>
            <div class="hscroll"><table class="tbl"><thead><tr><th></th><th>Dato</th><th>Startsted</th><th>Vinge</th><th class="r">Tid</th><th class="r">XC</th><th>Kilde</th></tr></thead><tbody>
            ${m.onlyPg.sort((a, b) => b.start_time.localeCompare(a.start_time)).map((p) => `<tr><td>${cbx(`data-pg="${p.id}" aria-label="Importer turen" ${sel.has(p.id) ? 'checked' : ''} ${p.track_point_count > 0 ? '' : `disabled title="Ingen spor hos ${APP_NAME}"`}`)}</td>
              <td class="nowrap">${noDate(p) ? `<span class="muted" title="${APP_NAME} har ikke dato for turen">ukjent dato</span>` : `${fmtDate(p.start_time.slice(0, 10))} <span class="muted">${fmtClock(Date.parse(p.start_time))}</span>`}</td><td>${esc(p.takeoff_site_name || '–')}</td><td>${esc(p.glider_type || '–')}</td>
              <td class="r">${fmtDur(p.duration_sec)}</td><td class="r">${p.xc_distance_m ? num(p.xc_distance_m / 1000, 1) + ' km' : '–'}</td><td>${p.source_platform ? esc(p.source_platform) : APP_NAME}${p.track_point_count ? '' : ' · uten spor'}${p.dupOf ? ` · <a href="#/tur/${p.dupOf.id}" title="Samme tidsrom som en tur som alt er koblet">dublett hos ${APP_NAME}</a>` : ''}</td></tr>`).join('')}
            </tbody></table></div><p class="muted small pad2">Valgte turer lastes ned som IGC fra ${APP_NAME} og går gjennom vanlig import, der du ser over startsted, vinge og synlighet før lagring.</p></section>` : ''}
          ${m.onlyOwn.length ? `<details class="hn-fold"><summary>${m.onlyOwn.length} turer finnes bare her</summary><p class="muted small">${m.onlyOwn.slice(0, 80).map((f) => `<a href="#/tur/${f.id}">${fmtDate(f.date)} ${esc(siteName(f.siteId))}</a>`).join(' · ')}</p></details>` : ''}`;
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
                const file = new File([bytes], name); file.relPath = 'app/' + name; files.push(file);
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
  // («fra:pilot»), og autoSave lagrer turene med spor når importen har analysert dem. sharePending er turene som venter
  // på at lagringen av sporene er ferdig: først da merkes de som importert (sharedDone), så en import som stopper
  // underveis (nettbrudd, lukket fane) tas igjen neste gang. Turer som alt er lagret, hoppes over da.
  let autoShared = null, autoSave = false, sharePending = null;
  const shareKey = (x) => `${x.from}:${x.pilotId}`;
  const markShared = (key) => { const prefs = Store.LS.get('prefs', {}); return Store.LS.save('prefs', { ...prefs, sharedDone: { ...(prefs.sharedDone || {}), [key]: Date.now() } }); };
  async function checkShared() {
    let shares = [];
    try { shares = await Store.ext.shared(); } catch { return; }
    const done = Store.LS.get('prefs', {}).sharedDone || {};
    const todo = shares.find((x) => !done[shareKey(x)]);
    if (!todo) return;
    autoShared = shareKey(todo);
    toast(`Importerer turene ${todo.fromName} har hentet fra ${EXT_NAME} for deg …`);
    if (location.hash !== '#/kilde') location.hash = '#/kilde'; else route();
  }

  // ---------- Kilden (bokmerke til de har et API) ----------
  // Opprinnelsen, forsiden og lenkene til kilden står i oppsettet (ext i js/sources.js). Uten oppsettet godtas ingen
  // meldinger fra bokmerket (opprinnelsen blir siden selv), og lenkene blir borte.
  const FL = window.Src.get('ext.origin') || location.origin;
  const flUrl = (id) => window.Src.url('ext.links.trip', { id });
  const flStartUrl = (id, country = '') => window.Src.url('ext.links.start', { id: encodeURIComponent(id), country: encodeURIComponent(country) });
  // «2026-10-30 15:44» er lokal tid
  const flTime = (s) => { const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})/.exec(s || ''); const t = m ? new Date(`${m[1]}T${m[2].padStart(2, '0')}:${m[3]}:00`).getTime() : NaN; return Number.isFinite(t) ? t : null; };
  // Kilden godtar datoer som «2024-01-00»: slike turer kan ikke lagres før datoen er rettet der
  const flDate = (s) => { const d = String(s || '').slice(0, 10); return /^(19[89]\d|20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : null; }; // også «0001-01-01» finnes der
  // Teksten uten HTML: alt fra «<» til «>» fjernes, og ingen «<» blir stående
  const noTags = (t) => String(t || '').split('<').map((p, i) => (i ? p.slice(p.indexOf('>') + 1) : p)).join('').replaceAll('>', '');
  // Notatet: beskrivelsen uten statistikken GpsDump legger inn, pluss det private notatet
  const flNotes = (x) => [noTags(x.description).replace(/&lt;|&gt;/g, '').replace(/\s*(\d{4}-\d{2}-\d{2}\s*)?(pre\s*)?Flight statistics[\s\S]*$/i, '').trim(),
    x.privateNote ? `Privat notat fra ${EXT_NAME}: ` + String(x.privateNote).trim() : ''].filter(Boolean).join('\n\n').slice(0, 4000);
  const flCat = (x) => (x.tandem ? 'TANDEM' : x.cls === 'SPG' ? 'SPG' : x.cls === 'HG' ? 'HG' : 'PG');
  const flSiteMap = () => Store.LS.get('prefs', {}).extSites || {};

  // ---------- Klubbpiloter: andre piloters turer fra kilden (bare for meg) ----------
  // Kilden har noen turer uten dag eller måned (0000-00-00, 2000-00-00)
  const extDate = (d) => !d ? '' : !/-00/.test(d) ? fmtDate(d) : /^0000/.test(d) ? 'ukjent dato' : d.slice(0, 4);
  // Landene hos kilden (country_id), kontrollert mot posisjonen til startstedene i flystedsdatabasen. Andre vises som «Land <id>».
  const FL_COUNTRY = { 160: 'Norge', 203: 'Sverige', 57: 'Danmark', 72: 'Finland', 98: 'Island', 201: 'Svalbard', 81: 'Tyskland', 204: 'Sveits', 14: 'Østerrike',
    73: 'Frankrike', 105: 'Italia', 195: 'Spania', 171: 'Portugal', 215: 'Tyrkia', 56: 'Tsjekkia', 170: 'Polen', 189: 'Slovakia', 97: 'Ungarn', 53: 'Kroatia',
    27: 'Bosnia-Hercegovina', 2: 'Albania', 126: 'Nord-Makedonia', 80: 'Georgia', 193: 'Sør-Afrika', 110: 'Kenya', 30: 'Brasil', 47: 'Colombia', 43: 'Chile',
    54: 'Cuba', 60: 'Den dominikanske republikk', 223: 'USA', 38: 'Canada', 13: 'Australia', 209: 'Thailand', 100: 'Indonesia', 99: 'India', 101: 'Iran', 104: 'Israel' };
  const flCountry = (id) => FL_COUNTRY[id] || (id ? `Land ${id}` : 'Ukjent land');
  const EXT_CLS = { PG: 'PG', SPG: 'SPG', PPG: 'Paramotor', 'PPG-T': 'Paramotor tandem', HG: 'Hang', HG2: 'Hang (stiv vinge)', SEIL: 'Seilfly', BALLONG: 'Ballong', TANDEM: 'PG tandem', ANNET: 'Annet' };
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
  // Kvalitetsflaggene for alle klubbturene (src/quality.js), talt per pilot på serveren. Andelen av alle turene.
  const QUALITY_TEXT = [['track', `Har spor hos ${EXT_NAME}`], ['saved', 'Sporet er lagret her'], ['noTrack', `${EXT_NAME} hadde ikke spor likevel`],
    ['dateFromTrack', 'Dato hentet fra sporet'], ['dateUnknown', 'Ukjent måned eller dag'], ['noTime', 'Uten klokkeslett'], ['copy', 'Registrert flere ganger'],
    ['unknownClass', 'Ukjent klasse'], ['noSite', 'Uten startsted'], ['noDuration', 'Uten flytid'],
    ['durFromTrack', 'Flytid hentet fra sporet'], ['durDiff', 'Flytiden i sporet er en annen'], ['trackUnread', 'Sporet kunne ikke leses']];
  const qualityCard = (q) => (!q || !q.n ? '' : `<section class="card flush"><div class="card-head pad"><h2>Datakvalitet <span class="muted">(${num(q.n)} turer)</span></h2></div>
    <p class="muted small pad">Hvor mange av turene som har hvert merke. Merkene regnes ut av databasen fra turen selv, så de følger med når turen endres. De tre siste sammenligner med analysen av sporet.${q.missing ? ` ${num(q.missing)} piloter er ikke talt ennå, og telles i bakgrunnen.` : ''}</p>
    <div class="hscroll"><table class="tbl small"><thead><tr><th>Merke</th><th class="r">Turer</th><th class="r">Andel</th></tr></thead><tbody>
      ${QUALITY_TEXT.map(([k, t]) => `<tr><td>${t}</td><td class="r">${num(q[k] || 0)}</td><td class="r">${num(((q[k] || 0) / q.n) * 100, 1)} %</td></tr>`).join('')}
    </tbody></table></div></section>`);
  async function pageClubIssues() {
    view.innerHTML = '<section class="card"><p class="muted">Sjekker avvik …</p></section>';
    const x = await Store.ext.issues();
    const noPos = (x.nocoord || []).filter((s) => s.lat == null);
    const head = `<header class="page-head"><div><div class="crumbs"><a href="#/klubb">Klubb</a> › <a href="#/klubbpiloter">Piloter</a></div><h1>Avvik</h1></div><span class="muted">det vi har, mot det ${EXT_NAME} har</span></header>`;
    const flTable = (l, extra) => `<div class="hscroll"><table class="tbl small"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th>${extra ? `<th>${extra[0]}</th>` : ''}<th></th></tr></thead><tbody>
      ${l.slice(0, 300).map((f) => `<tr><td class="nowrap"><a href="#/tur/x-${esc(f.tripId)}">${extDate(f.date)}</a> <span class="muted">${esc(f.time || '')}</span></td><td><a href="#/klubbpiloter/${f.pilotId}">${esc(f.pilot)}</a></td><td>${esc(startLabel(f.takeoff) || '–')}</td>
        ${extra ? `<td>${extra[1](f)}</td>` : ''}<td><a class="small" href="${esc(f.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a></td></tr>`).join('')}</tbody></table></div>
      ${l.length > 300 ? `<p class="muted small pad">Viser 300 av ${num(l.length)}.</p>` : ''}`;
    const byPilot = (l) => { const m = new Map(); l.forEach((f) => m.set(f.pilot, (m.get(f.pilot) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${esc(n)} ${num(c)}`).join(' · '); };
    const sec = (title, n, body, note, btn) => `<section class="card flush"><div class="card-head pad"><h2>${title} <span class="muted">(${num(n)})</span></h2><span class="sp"></span>${btn || ''}</div>
      <p class="muted small pad">${note}</p>${n ? body : '<p class="pad">Ingen.</p>'}</section>`;
    const plList = (l) => `<p class="pad">${l.map((p) => `<a href="#/klubbpiloter/${p.id}">${esc(p.name)}</a> <a class="small" href="${esc(p.url)}" target="_blank" rel="noopener">↗</a>`).join(' · ')}</p>`;
    view.innerHTML = head + `
      <div class="kpis">${kpi('Spor mangler', num(x.missing.length), 'hentes ved neste kjøring')}${kpi('Tomme spor', num(x.empty.length), `${EXT_NAME} ga ikke spor`)}
        ${kpi('Uten dato', num(x.nodate.length), `${num(x.fixed.length)} rettet fra sporet`)}${kpi('Ukjent klasse', num(x.unknown.length), '')}
        ${kpi('Startsted uten koordinater', num((x.nocoord || []).length), `${num((x.nocoord || []).filter((s) => s.lat != null).length)} plassert fra sporene`)}</div>
      ${qualityCard(x.quality)}
      ${noPos.length ? `<div class="alert">⚠ ${num(noPos.length)} startsteder mangler koordinater på ${EXT_NAME} og har ingen spor å regne ut posisjonen fra. Turene derfra kan ikke plasseres ut fra startstedet, og telles ikke med i «I lufta samtidig». Se lista under.</div>` : ''}
      ${sec('Spor som mangler', x.missing.length, `<p class="pad small">${byPilot(x.missing)}</p>` + flTable(x.missing),
        `${EXT_NAME} viser at turen har spor, men det er ikke lagret her ennå. Neste kjøring av bokmerket henter disse.`)}
      ${sec('Tomme spor', x.empty.length, flTable(x.empty),
        `${EXT_NAME} viste spor-ikonet, men filen hadde ingen punkter. De hoppes over ved senere kjøringer, med mindre du ber om nytt forsøk.`,
        x.empty.length ? '<button class="btn sm" id="iretry">Prøv igjen ved neste kjøring</button>' : '')}
      ${sec('Registrert flere ganger', (x.copies || []).length, flTable(x.copies || [], ['Telles som', (f) => `<a href="#/tur/x-${esc(f.copyOf)}">turen som beholdes</a>`]),
        'Samme pilot, dato, klokkeslett, varighet, distanse og startsted, og begge med spor. Bare én av dem vises og telles. Slettes kopien hos kilden, endres ingenting her.')}
      ${sec('Turer uten fullstendig dato', x.nodate.length, `<p class="pad small">${byPilot(x.nodate)}</p>` + flTable(x.nodate, ['Spor', (f) => f.hasTrack ? (f.trackSaved === 1 ? 'lagret' : 'mangler') : '']),
        `Datoen hos ${EXT_NAME} er 0000-00-00 eller bare året. Som regel samleføringer for et helt år. Har turen spor, hentes datoen fra sporet når det lagres.`)}
      ${sec('Dato hentet fra sporet', x.fixed.length, flTable(x.fixed, [`Hos ${EXT_NAME}`, (f) => esc(f.flDate || '')]), `Turer der datoen manglet hos ${EXT_NAME} og er hentet fra sporet.`)}
      ${sec('Ukjent klasse', x.unknown.length, flTable(x.unknown, ['Ikon', (f) => esc(f.icon || '–')]), `Klasseikonet hos ${EXT_NAME} er ukjent. Turene telles som «Annet».`)}
      ${sec('Startsteder uten koordinater', (x.nocoord || []).length, `<div class="hscroll"><table class="tbl small"><thead><tr><th>Startsted</th><th class="r">Turer</th><th class="r">Piloter</th><th class="r">Med spor</th><th>Posisjon</th><th></th></tr></thead><tbody>
        ${(x.nocoord || []).slice(0, 300).map((s) => `<tr><td>${esc(s.name || s.startId)}</td><td class="r">${num(s.flights)}</td><td class="r">${num(s.pilots)}</td><td class="r">${num(s.tracks)}</td>
          <td class="nowrap">${s.lat != null ? `${linkTo(mapLink(s.lat, s.lon), `${(+s.lat).toFixed(4)}, ${(+s.lon).toFixed(4)}`)} <span class="muted">fra ${num(s.fromTracks)} spor</span>` : '<span class="muted">mangler</span>'}</td>
          <td><a class="small" href="${esc(s.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a></td></tr>`).join('')}</tbody></table></div>`,
        `Startstedene er slått opp på ${EXT_NAME}, men har ingen koordinater der. De spørres ikke etter igjen. Har noen fløyet derfra med spor, regnes posisjonen ut fra første punkt i sporene (medianen, uten spor som starter mer enn 1,5 km unna). Får startstedet koordinater på ${EXT_NAME}, går de foran.`,
        (x.nocoord || []).some((s) => s.tracks && s.lat == null) ? '<button class="btn sm" id="iest">Regn ut fra sporene</button>' : '')}
      ${sec('Piloter uten hele turlista', x.notFull.length, plList(x.notFull), 'Hele turlista til disse er ikke hentet, eller er satt til å hentes på nytt. Neste kjøring av bokmerket henter den.')}
      ${sec('Piloter uten turer', x.noFlights.length, plList(x.noFlights), `Står i klubben hos ${EXT_NAME}, men har ingen registrerte turer.`)}`;
    const eb = $('#iest');
    if (eb) eb.onclick = async () => { eb.disabled = true; await estimateSites((t) => { eb.textContent = t; }); route(); };
    const rb = $('#iretry');
    if (rb) rb.onclick = async () => { await Store.ext.retryEmpty([]); toast('De tomme sporene prøves på nytt ved neste kjøring av bokmerket'); route(); };
  }

  // Id-en i klubbregisteret til klubben din, for å finne den samme klubben blant klubbene fra kilden
  const myClubReg = () => Store.club.get().then((c) => c.club?.reg?.id || null).catch(() => null);

  // Overskrifter som sorterer en tabell. Knapper, så de også virker med tastatur. cols: [nøkkel, tekst, klasse, forklaring].
  // s: { sort, dir }, der dir er 1 (stigende) eller -1 (synkende). attr: navnet på data-attributtet til knappene.
  const sortHead = (cols, s, attr) => cols.map(([k, t, c = '', tip = '']) => `<th class="${c}"${tip ? ` title="${esc(tip)}"` : ''}${s.sort === k ? ` aria-sort="${s.dir < 0 ? 'descending' : 'ascending'}"` : ''}>`
    + `<button type="button" class="link sorthead" data-${attr}="${k}">${t}${s.sort === k ? `<span aria-hidden="true">${s.dir < 0 ? ' ▾' : ' ▴'}</span>` : ''}</button></th>`).join('');
  // Et nytt klikk på samme kolonne snur rekkefølgen. En ny kolonne sorterer stigende hvis den står i asc, ellers synkende.
  const sortClick = (s, k, asc) => { s.dir = s.sort === k ? -s.dir : asc.includes(k) ? 1 : -1; s.sort = k; };
  const byVal = (v, dir) => (a, b) => { const x = v(a), y = v(b); return (typeof x === 'string' ? x.localeCompare(y, 'nb') : x - y) * dir; };

  // ---------- Vinger ----------
  // Vingene klubbpilotene flyr, koblet til vingeregisteret (src/wings.js). Vingeteksten fra kilden er fritekst; koblingen
  // gjøres på serveren når siden leses, så turene skrives aldri om. Usikre tekster står som ukjent, og eieren kan rette dem.
  const WING_KIND = { PG: 'PG', TANDEM: 'Tandem', SPG: 'Speed', PPG: 'Paramotor' };
  // Klassen er bare sikker når den er kontrollert mot produsenten (checked). Ellers vises den med spørsmålstegn.
  const UNCHECKED = 'Klassen er ikke kontrollert mot produsentens side eller sertifikatet';
  const wingCls = (w) => (!w.cls ? '' : w.checked ? `<span class="badge">${esc(w.clsName || w.cls)}</span>` : `<span class="badge muted" title="${UNCHECKED}">${esc(w.clsName || w.cls)}?</span>`);
  async function pageWings(id) {
    const stale = pageToken();
    const tabs = pageTabs('klubb', 'vinger', ['piloter']);
    view.innerHTML = tabs + '<section class="card"><p class="muted">Henter vingene …</p></section>';
    if (id) return pageWing(decodeURIComponent(id), tabs, stale);
    const d = await Store.ext.wings().catch((e) => ({ error: e.message }));
    // Vingeregisteret rettes bare på Flyloggs egen adresse (src/appguard.js)
    const ownerInApp = !!d.canFix && IN_APP;
    if (ownerInApp) d.canFix = false;
    if (stale()) return;
    if (d.error) { view.innerHTML = tabs + `<section class="card"><p class="bad">Kunne ikke hente vingene: ${esc(d.error)}</p></section>`; return; }
    const st = { q: '', kind: 'PG', ...(Store.LS.get('prefs', {}).wingList || {}) };
    const head = `${tabs}<header class="page-head"><h1>Vinger</h1><span class="muted">klubbpilotene fra ${EXT_NAME} · bare synlig for deg</span></header>`;
    if (!d.wings.length && !d.unknown.length) {
      view.innerHTML = head + `<section class="card"><p class="muted">Ingen vinger ennå. ${d.waiting ? `Vingene til ${nOf(d.waiting, 'pilot', 'piloter')} telles opp nå, prøv igjen om noen minutter.` : 'Vingene kommer fra turene til klubbpilotene. Hent klubbpiloter først.'}</p></section>`;
      return;
    }
    const share = d.total ? Math.round((d.linked / d.total) * 100) : 0;
    const draw = () => {
      const q = st.q.trim().toLowerCase();
      const list = d.wings.filter((w) => (st.kind === 'alle' || w.kind === st.kind) && (!q || w.name.toLowerCase().includes(q)));
      $('#wl').innerHTML = list.length ? `<div class="hscroll"><table class="tbl"><thead><tr><th>Vinge</th><th>Klasse</th><th class="r">Piloter</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">Lengste</th><th>Sist</th></tr></thead><tbody>
        ${list.slice(0, 400).map((w) => `<tr data-href="#/vinger/${encodeURIComponent(w.id)}"><td data-l="Vinge"><a class="rowlink" href="#/vinger/${encodeURIComponent(w.id)}"><b>${esc(w.name)}</b></a></td>
          <td data-l="Klasse">${wingCls(w) || '<span class="muted">–</span>'}</td><td class="r" data-l="Piloter">${num(w.pilots)}</td><td class="r" data-l="Turer">${num(w.n)}</td>
          <td class="r" data-l="Timer">${hours(w.sec)}</td><td class="r" data-l="Lengste">${w.maxKm ? num(w.maxKm, 0) + ' km' : '–'}</td><td class="nowrap" data-l="Sist">${extDate(w.last)}</td></tr>`).join('')}
        </tbody></table></div>${list.length > 400 ? `<p class="muted small pad">Viser 400 av ${num(list.length)}. Søk for å finne flere.</p>` : ''}` : '<p class="muted pad">Ingen vinger med det navnet.</p>';
      $$('#wl tr[data-href]').forEach((tr) => tr.onclick = (e) => { if (!e.target.closest('a')) location.hash = tr.dataset.href; });
    };
    view.innerHTML = head + `
      <section class="card flush"><div class="card-head pad"><h2>Vingene som flys</h2><span class="sp"></span>
        <input id="wq" type="search" placeholder="Søk etter merke eller modell" aria-label="Søk etter vinge" value="${esc(st.q)}">
        <select id="wk" aria-label="Gren">${[['PG', 'Paraglider'], ['TANDEM', 'Tandem'], ['SPG', 'Speed'], ['PPG', 'Paramotor'], ['alle', 'Alle']].map(([k, v]) => `<option value="${k}" ${st.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div id="wl"></div>
        <p class="muted small pad">${num(share)} % av turene med vinge er koblet til en modell i vingeregisteret (${num(d.wings.length)} modeller). Størrelsen er holdt utenfor. Klasse med spørsmålstegn er ikke kontrollert mot produsentens side eller sertifikatet.${d.waiting ? ` Vingene til ${nOf(d.waiting, 'pilot', 'piloter')} telles opp ennå.` : ''}</p></section>
      ${d.unknown.length ? foldCard('wunk', 'Vingetekster som ikke er koblet', `${num(d.unknown.length)} tekster · ${d.canFix ? 'velg riktig vinge' : ownerInApp ? 'rettes på Flyloggs egen adresse' : 'bare eieren kan rette dem'}`, `<div class="hscroll"><table class="tbl"><thead><tr><th>Tekst hos ${EXT_NAME}</th><th class="r">Turer</th><th class="r">Piloter</th><th>Hvorfor</th>${d.canFix ? '<th>Koble til</th>' : ''}</tr></thead><tbody>
        ${d.unknown.slice(0, 150).map((u, i) => `<tr><td data-l="Tekst">${esc(u.text)}</td><td class="r" data-l="Turer">${num(u.n)}</td><td class="r" data-l="Piloter">${num(u.pilots)}</td>
          <td data-l="Hvorfor" class="muted small">${u.why === 'flere' ? 'flere vinger i feltet' : u.why === 'ukjent' && u.fixed ? 'satt til «ikke en vinge»' : 'finnes ikke i registeret'}</td>
          ${d.canFix ? `<td data-l="Koble til"><input list="wmodels" data-wfix="${i}" aria-label="Vinge for ${esc(u.text)}" placeholder="Merke og modell"> <button class="btn sm" data-wnone="${i}" title="Teksten er ikke en vinge (sele, skolevinge o.l.)">Ikke en vinge</button></td>` : ''}</tr>`).join('')}
        </tbody></table></div><datalist id="wmodels"></datalist>`) : ''}`;
    $('#wq').oninput = (e) => { st.q = e.target.value; draw(); };
    $('#wk').onchange = (e) => { st.kind = e.target.value; Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), wingList: { kind: st.kind } }); draw(); };
    draw(); bindFolds();
    if (d.canFix && d.unknown.length) {
      const reg = await Store.wingModels().catch(() => ({ models: [] }));
      if (stale()) return;
      const byName = new Map(reg.models.map((m) => [`${m.brand} ${m.model}`.toLowerCase(), m.id]));
      $('#wmodels').innerHTML = reg.models.map((m) => `<option value="${esc(m.brand + ' ' + m.model)}"></option>`).join('');
      const save = async (i, mid, el) => {
        try { const r = await Store.ext.fixWing(d.unknown[i].text, mid); el.closest('tr').classList.add('retired'); toast(r.match.id ? 'Koblet. Gjelder alle turene med teksten.' : 'Merket som ikke en vinge'); } catch (e) { toast('Kunne ikke lagre: ' + e.message); }
      };
      $$('[data-wfix]').forEach((el) => el.onchange = () => { const mid = byName.get(el.value.trim().toLowerCase()); if (mid) save(+el.dataset.wfix, mid, el); else if (el.value) toast('Velg en vinge fra lista'); });
      $$('[data-wnone]').forEach((b) => b.onclick = () => save(+b.dataset.wnone, '', b));
    }
  }
  async function pageWing(id, tabs, stale) {
    const d = await Store.ext.wing(id).catch((e) => ({ error: e.message }));
    if (stale()) return;
    if (d.error) { view.innerHTML = tabs + `<section class="card"><p class="bad">${esc(d.error)}</p><p><a href="#/vinger">Alle vinger</a></p></section>`; return; }
    const w = d.wing, ps = d.pilots, tot = ps.reduce((x, p) => ({ n: x.n + p.n, sec: x.sec + p.sec, km: Math.max(x.km, p.maxKm || 0) }), { n: 0, sec: 0, km: 0 });
    const mine = wings().filter((x) => x.model === id);
    view.innerHTML = `${tabs}<header class="page-head"><h1><a class="crumb" href="#/vinger">Vinger</a> › ${esc(w.name)}</h1><span>${wingCls(w)} <span class="badge">${esc(WING_KIND[w.kind] || w.kind)}</span></span></header>
      <section class="kpis">${kpi('Piloter', num(ps.length), '')}${kpi('Turer', num(tot.n), '')}${kpi('Flytid', hours(tot.sec) + ' t', '')}${kpi('Lengste tur', tot.km ? num(tot.km, 0) + ' km' : '–', '')}</section>
      ${mine.length ? `<p class="small">Du har ${mine.map((x) => `<a href="#/turer/vinge/${encodeURIComponent(x.id)}">${esc(x.name)}</a>`).join(', ')} under <a href="#/utstyr">Utstyr</a>.</p>` : ''}
      <section class="card flush"><div class="card-head pad"><h2>Pilotene</h2><span class="sp"></span><span class="muted small">fra ${EXT_NAME} · bare synlig for deg</span></div>
        ${ps.length ? `<div class="hscroll"><table class="tbl"><thead><tr><th>Pilot</th><th>Klubb</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">Lengste</th><th>Størrelse</th><th>Sist</th><th class="col3" hidden>Farge i 3D</th></tr></thead><tbody>
        ${ps.map((p) => `<tr data-href="#/klubbpiloter/${esc(p.id)}"><td data-l="Pilot"><a class="rowlink" href="#/klubbpiloter/${esc(p.id)}"><b>${esc(p.name || '–')}</b></a>${p.clubPilot ? '' : ' <span class="muted small" title="Funnet på et startsted, ikke i klubbene du henter">utenfor klubben</span>'}</td>
          <td data-l="Klubb">${p.club ? `<span title="${esc(p.club.name || '')}">${esc(p.club.short || p.club.name)}</span>` : ''}</td><td class="r" data-l="Turer">${num(p.n)}</td><td class="r" data-l="Timer">${hours(p.sec)}</td>
          <td class="r" data-l="Lengste">${p.maxKm ? num(p.maxKm, 0) + ' km' : '–'}</td><td data-l="Størrelse">${esc(p.sizes.join(', ')) || '<span class="muted">–</span>'}</td><td class="nowrap" data-l="Sist">${extDate(p.last)}</td><td class="col3" data-l="Farge i 3D" data-c3="${esc(p.id)}" hidden></td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted pad">Ingen klubbpiloter med denne vingen.</p>'}
        <p class="muted small pad">Tallene gjelder turene der vingen er ført hos ${EXT_NAME}. Turer registrert flere ganger er telt én gang.</p></section>`;
    $$('tr[data-href]').forEach((tr) => tr.onclick = (e) => { if (!e.target.closest('a, select')) location.hash = tr.dataset.href; });
    // Fargen i 3D per pilot (bare eieren): produsentens fargevalg for modellen. Ukjent farge = produsentens standard.
    const [colors, shape] = await Promise.all([Store.wingColors(id).catch(() => null), Store.wingShapes([{ text: w.name, model: id }]).then((x) => x[0]).catch(() => null)]);
    if (stale() || !colors || !shape || shape.colorSrc === 'ingen') return;
    const names = shape.colors.map((c) => c.n);
    $$('.col3').forEach((el) => { el.hidden = false; });
    $$('[data-c3]').forEach((td) => {
      const cur = colors[td.dataset.c3], sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Farge i 3D');
      sel.append(new Option(`Standard (${names[0]})`, ''), ...names.map((n) => new Option(n, n)));
      if (cur && typeof cur === 'object') sel.append(new Option('Egne farger', '__own'));
      sel.value = typeof cur === 'string' && names.includes(cur) ? cur : cur ? '__own' : '';
      sel.onchange = () => { if (sel.value === '__own') return; Store.setWingColor(td.dataset.c3, id, sel.value || null).then(() => toast('Fargen er lagret')).catch((e) => toast(e.message)); };
      td.append(sel);
    });
  }

  async function pageClubPilots(pid, arg2) {
    if (pid === 'avvik') return pageClubIssues();
    if (pid) return pageClubPilot(pid, arg2);
    const stale = pageToken();
    const tabs = pageTabs('klubb', 'klubbpiloter', ['piloter']);
    view.innerHTML = tabs + '<section class="card"><p class="muted">Henter klubbpilotene …</p></section>';
    // Klubben som vises: fra adressen (?klubb=), sist valgte, klubben din, ellers alle
    const clubs = (await Store.ext.clubs().catch(() => [])).filter((c) => c.pilots > 0);
    let club = new URLSearchParams(location.hash.split('?')[1] || '').get('klubb') ?? Store.LS.get('prefs', {}).extClub ?? null;
    if (club === null) { const mine = await myClubReg(); club = (clubs.find((c) => mine && c.reg === mine) || (clubs.length === 1 ? clubs[0] : null))?.id || ''; }
    if (club && !clubs.some((c) => c.id === club)) club = '';
    const st = { cls: 'PG', pyear: '', pcls: 'alle', psort: 'n', pdir: -1, ...(Store.LS.get('prefs', {}).clubStats || {}) };
    // År og klasse fra innstillingene brukes bare når de er gyldige
    const okYear = (v) => (/^[12]\d{3}$/.test(v || '') ? String(+v) : '');
    const okCls = (v, none) => Object.keys(EXT_CLS).find((k) => k === v) || none;
    st.pyear = okYear(st.pyear); st.pcls = okCls(st.pcls, 'alle');
    // Tallene i pilotlista gjelder året og klassen som er valgt der
    const pq = () => ({ stats: 1, ...(st.pyear ? { year: st.pyear } : {}), ...(st.pcls !== 'alle' ? { cls: st.pcls } : {}) });
    const [{ pilots, years: pyears = [] }, cs, users] = await Promise.all([Store.ext.pilots(club, pq()),
      Store.ext.clubStats({ ...(club ? { club } : {}), ...(st.cls !== 'alle' ? { cls: st.cls } : {}) }),
      Store.members.pilots().then((r) => r.pilots).catch(() => [])]);
    if (stale()) return;
    const clubSel = clubs.length < 2 ? '' : `<select id="xclub" aria-label="Klubb"><option value="">Alle klubber</option>${clubs.map((c) => `<option value="${esc(c.id)}" ${c.id === club ? 'selected' : ''}>${esc(c.short)} · ${esc(c.name)} (${num(c.pilots)})</option>`).join('')}</select>`;
    const head = `${tabs}<header class="page-head"><h1>Piloter</h1><span class="muted">klubbpilotene fra ${EXT_NAME} er bare synlige for deg</span><span class="sp"></span>${clubSel}<a class="btn sm" href="#/klubbpiloter/avvik">Avvik mot ${EXT_NAME}</a></header>`;
    // Brukerne av Flylogg øverst, så alle pilotene finnes på én side
    const usersCard = users.length ? `<section class="card flush"><div class="card-head pad"><h2>I Flylogg</h2><span class="sp"></span><span class="muted small">brukerne som viser statistikken sin for deg</span></div><div class="hscroll" id="plist">${usersTable(users)}</div></section>` : '';
    if (!pilots.length) {
      view.innerHTML = head + usersCard + `<section class="card"><p>Ingen klubbpiloter ennå. Velg klubben under <a href="#/kilde">Innstillinger › ${EXT_NAME}</a> og kjør bokmerket.</p></section>`;
      return;
    }
    // Statistikk for synlige piloter, regnet ut av serveren: de 30 mest brukte startstedene per måned og år, og starter per
    // land og år for de siste 15 årene med turer
    const { sites, years, perYear: yTot, total } = cs;
    const mmax = Math.max(1, ...sites.flatMap((x) => x.m)), ymax = Math.max(1, ...sites.flatMap((x) => x.y));
    const byCountry = new Map();
    cs.countries.forEach((c) => { const k = flCountry(c.id || null), x = byCountry.get(k) || { y: years.map(() => 0), n: 0 }; c.y.forEach((v, i) => { x.y[i] += v; x.n += v; }); byCountry.set(k, x); });
    const countriesY = [...byCountry.entries()].sort((a, b) => b[1].n - a[1].n);
    const cmax = Math.max(1, ...countriesY.flatMap(([, x]) => x.y));
    const heat = (v, max) => `<td class="c" style="background:rgba(46,125,175,${v ? 0.1 + 0.6 * v / max : 0})">${v ? num(v) : ''}</td>`;
    const yearly = st.view === 'år';
    const best = yTot.reduce((b, t, i) => (t.n > (yTot[b]?.n || 0) ? i : b), 0);
    view.innerHTML = head + `
      <div class="kpis">${kpi('Piloter', num(pilots.length), `${num(pilots.filter((p) => p.hidden).length)} skjult`)}${kpi('Turer', num(total.n), `${num(total.tracks)} med spor, ${num(total.saved)} lagret`)}
        ${kpi('Flytid', hours(total.sec) + ' t', 'alle piloter')}${kpi('Fra', extDate(total.first), 'første tur')}</div>
      ${usersCard}
      <section class="card flush"><div class="card-head pad"><h2>Startsteder ${yearly ? 'per år' : 'gjennom året'}</h2><span class="sp"></span>
        <div class="seg" id="cview" role="group" aria-label="Fordelt på"><button data-v="måned" class="${yearly ? '' : 'on'}" aria-pressed="${!yearly}">Måned</button><button data-v="år" class="${yearly ? 'on' : ''}" aria-pressed="${yearly}">År</button></div>
        <div class="seg" id="ccls" role="group" aria-label="Klasse">${[['PG', 'PG'], ['SPG', 'SPG'], ['TANDEM', 'PG tandem'], ['HG', 'Hang'], ['HG2', 'Hang (stiv)'], ['PPG', 'Paramotor'], ['SEIL', 'Seilfly'], ['alle', 'Alle']].map(([k, l]) => `<button data-v="${k}" class="${k === st.cls ? 'on' : ''}" aria-pressed="${k === st.cls}">${l}</button>`).join('')}</div></div>
        <div class="hscroll"><table class="tbl small heat stick"><thead><tr><th>Startsted</th>${(yearly ? years : MONTHS).map((m) => `<th class="c">${yearly ? `'${m.slice(2)}` : m}</th>`).join('')}<th class="r">Starter</th><th class="r">Piloter</th><th class="r">Lengst</th></tr></thead><tbody>
        ${sites.map((x) => `<tr><td>${esc(startLabel(x.name))}</td>${yearly ? x.y.map((v) => heat(v, ymax)).join('') : x.m.map((v) => heat(v, mmax)).join('')}<td class="r">${num(x.n)}</td><td class="r">${x.pilots}</td><td class="r">${x.km ? num(x.km, 1) + ' km' : ''}</td></tr>`).join('')}
        </tbody></table></div><p class="muted small pad">Antall starter ${yearly ? `per år (${years[0] || ''}–${years[years.length - 1] || ''})` : 'per måned, alle år,'} for de 30 mest brukte startstedene, uten skjulte piloter.</p></section>
      ${years.length ? `<section class="card flush"><div class="card-head pad"><h2>År og land</h2><span class="sp"></span><span class="muted small">Mest flydd: ${years[best]} med ${num(yTot[best].n)} starter</span></div>
        <div class="hscroll"><table class="tbl small heat stick"><thead><tr><th>Land</th>${years.map((y) => `<th class="c">'${y.slice(2)}</th>`).join('')}<th class="r">Starter</th></tr></thead><tbody>
        ${countriesY.slice(0, 15).map(([c, x]) => `<tr><td>${esc(c)}</td>${x.y.map((v) => heat(v, cmax)).join('')}<td class="r">${num(x.n)}</td></tr>`).join('')}
        <tr class="sum"><th>Starter</th>${yTot.map((t) => `<td class="c"><b>${t.n ? num(t.n) : ''}</b></td>`).join('')}<td class="r"><b>${num(yTot.reduce((a, t) => a + t.n, 0))}</b></td></tr>
        <tr><th>Piloter</th>${yTot.map((t) => `<td class="c">${t.pilots || ''}</td>`).join('')}<td></td></tr>
        <tr><th>Timer</th>${yTot.map((t) => `<td class="c">${t.sec ? hours(t.sec) : ''}</td>`).join('')}<td></td></tr>
        </tbody></table></div><p class="muted small pad">Starter per land og år, og hvor mange piloter som fløy og hvor mange timer, med klassen som er valgt over. Uten skjulte piloter.</p></section>` : ''}
      <section class="card flush"><div class="card-head pad"><h2>Klubbpiloter</h2><span class="sp"></span>
        <select id="pyear" aria-label="År for tallene"><option value="">Alle år</option>${[...new Set([...pyears, ...(st.pyear ? [st.pyear] : [])])].sort().reverse().map((y) => `<option value="${esc(y)}" ${y === st.pyear ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select>
        <select id="pcls" aria-label="Klasse for tallene"><option value="alle">Alle klasser</option>${Object.entries(EXT_CLS).filter(([k]) => k !== 'PPG-T').map(([k, t]) => `<option value="${esc(k)}" ${k === st.pcls ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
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
      const mh = mHide(ps.sort);
      const link = (p) => esc(`#/klubbpiloter/${p.id}` + (st.pyear ? '/' + st.pyear : '') + (st.pcls !== 'alle' ? '?klasse=' + st.pcls : ''));
      const row = (p) => `<tr class="${p.hidden ? 'muted' : ''}" data-pname="${esc([p.name, ...p.aliases.map((a) => a.name)].join(' ').toLowerCase())}"><td data-m="v">${cbx(`data-ph="${esc(p.id)}" ${p.hidden ? '' : 'checked'} title="Ta med i statistikk og sammenligning" aria-label="Ta med ${esc(p.name)} i statistikken"`)}</td>
          <td data-m="a" data-go><a href="${link(p)}">${esc(p.name)}</a>${p.aliases.length ? ` <span class="muted" title="Flere ${EXT_NAME}-kontoer">+${p.aliases.length}</span>` : ''}</td><td>${(p.clubs?.length ? p.clubs : p.club ? [p.club] : []).map((c) => `<span title="${esc(c.name || '')}">${esc(c.short)}</span>`).join(', ')}</td>
          <td class="r" data-m="b" data-u="${p.n === 1 ? 'tur' : 'turer'}">${num(p.n)}</td><td class="r${mh('days')}" data-u="${p.days === 1 ? 'dag' : 'dager'}">${num(p.days)}</td><td class="r" data-u="timer">${hours(p.sec)}</td><td class="r" data-u="km">${p.km ? num(p.km, 0) : ''}</td>
          <td class="r${mh('maxSec')}" data-l="Lengste">${p.maxSec ? fmtDur(p.maxSec) : ''}</td><td class="r${mh('maxKm')}" data-l="Maks" data-u="km">${p.maxKm ? num(p.maxKm, 1) : ''}</td><td class="r${mh('sites')}" data-u="${p.sites === 1 ? 'sted' : 'steder'}">${num(p.sites)}</td>
          <td class="r${mh('saved')}" data-l="Spor">${num(p.saved)} / ${num(p.tracks)}</td><td class="nowrap${mh('first')}" data-l="Første">${extDate(p.first)}</td><td class="nowrap" data-l="Siste">${extDate(p.last)}</td>
          <td class="nowrap" data-m="end"><a class="small" href="${esc(p.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a> <button class="btn sm" data-pdel="${esc(p.id)}">Slett</button></td></tr>`;
      const first = window.scrollY > 200 && $('#ptbl tbody') ? list.length : LIST_FIRST;
      drawing++;
      $('#ptbl').innerHTML = !list.length ? `<p class="muted pad">Ingen av pilotene har turer i utvalget (${esc(what)}).</p>` : `
        <p class="muted small pad2">${num(list.length)} ${list.length === 1 ? 'pilot' : 'piloter'} · ${num(T.n)} turer · ${hours(T.sec)} timer${T.km ? ` · ${num(T.km, 0)} km` : ''}${narrowed ? ` i utvalget (${esc(what)})` : ''}.${plist.length > list.length ? ` ${num(plist.length - list.length)} uten turer i utvalget vises ikke.` : ''} Klikk på en kolonne for å sortere.</p>
        <div class="hscroll"><table class="tbl small rows"><thead><tr><th>Vis</th>${sortHead(PCOLS, ps, 'ps')}<th></th></tr></thead><tbody>
        ${list.slice(0, first).map(row).join('')}
        </tbody></table></div>`;
      if (list.length > first) drawRest($('#ptbl tbody'), list, first, row, search);
      search();
    }
    renderPilots();
    // Ett sett hendelser for hele tabellen: radene kommer i porsjoner, og alle skal virke
    $('#ptbl').onclick = async (e) => {
      const sortBy = e.target.closest('[data-ps]'), del = e.target.closest('[data-pdel]');
      if (sortBy) { const focus = keepFocus($('#ptbl')); sortClick(ps, sortBy.dataset.ps, ['name', 'club', 'first']); save({ psort: ps.sort, pdir: ps.dir }); renderPilots(); focus(); }
      if (!del) return;
      const p = plist.find((x) => x.id === del.dataset.pdel);
      // Med et år eller en klasse valgt gjelder tallene i lista bare utvalget, så de står ikke i spørsmålet
      if (!confirm(`Slette ${p.name} med ${st.pyear || st.pcls !== 'alle' ? 'alle turer og spor' : `${p.n} turer og ${p.saved} spor`} fra flyloggen? Senere hentinger hopper over piloten.`)) return;
      await Store.ext.remove(p.id); toast(`${p.name} er slettet`); route();
    };
    $('#ptbl').onchange = async (e) => { const el = e.target.closest('[data-ph]'); if (!el) return; await Store.ext.setHidden(el.dataset.ph, !el.checked); route(); };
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
    if (!/^fl-\d{1,9}$/.test(pid)) { view.innerHTML = '<header class="page-head"><h1><a class="crumb" href="#/klubbpiloter">Piloter</a></h1></header><p>Finner ikke piloten.</p>'; return; }
    view.innerHTML = '<section class="card"><p class="muted">Henter piloten …</p></section>';
    // all=1: også piloter utenfor klubbene, som dem fra samme startsted samme dag
    const [{ pilots }, { flights }] = await Promise.all([Store.ext.pilots('', { id: pid }), Store.ext.flights({ hidden: '1', all: '1', limit: 20000, pilot: pid })]);
    if (stale()) return;
    const p = pilots.find((x) => x.id === pid);
    const name = p?.name || flights[0]?.pilot || 'Ukjent pilot', clubShort = p?.club?.short || flights[0]?.club || '';
    // Klubbene piloten er medlem av, med lenke til klubbsiden. Mangler de, er de ikke hentet ennå.
    const pClubs = p?.clubs?.length ? p.clubs : p?.club ? [p.club] : [];
    const clubsLine = pClubs.length
      ? `${pClubs.length === 1 ? 'Medlem av' : 'Medlem av klubbene'} ${pClubs.map((c) => `<a href="#/klubb?klubb=${encodeURIComponent(c.id)}">${esc(c.name || c.short || 'klubben')}</a>`).join(', ')}`
      : `Klubben er ikke hentet ennå. Den kommer med neste kjøring av bokmerket.`;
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
    const rec = (label, f, value, sub = (x) => extDate(x.date)) => (f ? `<a class="rec" href="#/tur/x-${esc(f.tripId)}"><span>${label}</span><b>${value(f)}</b><em>${esc(startLabel(f.takeoff) || 'Ukjent startsted')}</em><em>${sub(f)}</em></a>` : '');
    const records = rec('Lengste tur', longest, (f) => fmtDur(f.durationSec)) + rec('Lengste distanse', farthest, (f) => num(f.distanceKm, 1) + ' km')
      + (first !== last ? rec('Første tur', first, (f) => extDate(f.date), (f) => fmtDur(f.durationSec)) : '') + rec('Siste tur', last, (f) => extDate(f.date), (f) => fmtDur(f.durationSec));
    // Flytimer per måned for et år, ellers per år: de siste 15 årene fram til siste år med turer, også år uten turer
    const span = years.length ? Array.from({ length: Math.min(15, +years[0] - +years[years.length - 1] + 1) }, (_, i) => String(+years[0] - i)) : [];
    const chart = year
      ? Charts.bars(MONTHS.map((m, i) => ({ label: m, value: l.filter((f) => +(f.date || '').slice(5, 7) === i + 1).reduce((a, f) => a + (f.durationSec || 0), 0) / 3600 })), { unit: 't', name: 'Timer per måned' })
      : Charts.bars(span.reverse().map((y) => ({ label: `'${y.slice(2)}`, title: y, value: (byYear.get(y)?.sec || 0) / 3600 })), { unit: 't', name: 'Timer per år' });
    const outside = year ? l.filter((f) => !/^\d{4}-(0[1-9]|1[0-2])/.test(f.date || '')).length : l.filter((f) => !yearOf(f)).length;
    const what = [year || 'alle år', cls ? EXT_CLS[cls] : ''].filter(Boolean).join(', ');
    const yearSel = `<select id="pyr" aria-label="År"><option value="">Alle år</option>${years.map((y) => `<option value="${esc(y)}" ${y === year ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select>`;
    const clsSel = classes.length > 1 ? `<select id="pkl" aria-label="Klasse"><option value="">Alle klasser</option>${classes.map((c) => `<option value="${esc(c)}" ${c === cls ? 'selected' : ''}>${esc(EXT_CLS[c] || c)}</option>`).join('')}</select>` : '';
    const sum = (x, label, href) => `<tr class="sum"><th>${href ? `<a href="${esc(href)}">${label}</a>` : label}</th><td class="r"><b>${num(x.n)}</b></td><td class="r"><b>${num(x.dates.size)}</b></td><td class="r"><b>${hours(x.sec)}</b></td><td class="r"><b>${x.km ? num(x.km, 0) : ''}</b></td><td class="r"><b>${x.maxSec ? fmtDur(x.maxSec) : ''}</b></td></tr>`;
    view.innerHTML = `<header class="page-head"><div><div class="crumbs"><a href="#/klubb">Klubb</a> › <a href="#/klubbpiloter${p?.club?.id ? '?klubb=' + esc(p.club.id) : ''}">Piloter</a></div>
        <h1>${esc(name)}${clubShort ? ` <span class="badge"${p?.club?.name ? ` title="${esc(p.club.name)}"` : ''}>${esc(clubShort)}</span>` : ''}</h1>
        <p class="pclubs muted">${clubsLine}</p></div>
        <div class="actions">${yearSel}${clsSel}${p ? `<button class="btn sm" id="prefetch">Hent turlista på nytt</button> <a class="btn sm" href="${esc(p.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a>` : ''}<span id="puser"></span></div></header>
      <p class="muted small">Fra ${EXT_NAME}, bare synlig for deg. Tallene gjelder ${esc(what)}.</p>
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
      ${p ? `<section class="card"><h2>Kontoer</h2><div class="small">${p.aliases.length ? `<p>Slått sammen med: ${p.aliases.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)} (${EXT_NAME} ${esc(a.extId)}) ↗</a> <button class="btn sm" data-unmerge="${esc(a.id)}">Skill ut</button>`).join(' · ')}</p>` : ''}
          <p><label>Samme person som <select id="pmerge"><option value="">Velg pilot …</option>${pilots.filter((x) => x.id !== p.id).sort((a, b) => a.name.localeCompare(b.name, 'nb')).map((x) => `<option value="${esc(x.id)}">${esc(x.name)} (${num(x.n)} turer)</option>`).join('')}</select></label>
          <button class="btn sm" id="pmergebtn">Slå sammen</button></p><p class="muted">Turene til piloten du velger, flyttes hit, og senere hentinger fra den kontoen havner også her.</p>
          ${Store.me?.owner && IN_APP ? `<p class="muted">Turene gis til en bruker på Flyloggs egen adresse. ${ownOnly(location.hash, 'Åpne der', 'small')}</p>` : Store.me?.owner ? `<p><label>Gi turene til brukeren <select id="plink"><option value="">Ingen</option></select></label></p>
          <p class="muted">Når piloten har fått tilgang under Innstillinger › Brukere, kan du gi turene du har hentet, til den brukeren, også før første innlogging.
            Det er en kopi: du beholder dine. Turene importeres i loggen til piloten første gang piloten åpner Flylogg, med spor, vinge og startsted, men uten kommentarer.</p>` : ''}</div></section>` : ''}`;
    // Er klubbpiloten koblet til en bruker som viser statistikken sin for deg, lenker siden til profilen i Flylogg
    if (p) Promise.all([Store.members.pilots().then((r) => r.pilots).catch(() => []), Store.ext.sync().catch(() => null)]).then(([users, sync]) => {
      const u = users.find((x) => extPilotOf(x.id, [p], sync, x.me));
      if (u && !stale() && $('#puser')) $('#puser').innerHTML = ` <a class="btn sm" href="#/piloter/${encodeURIComponent(u.id)}">Profilen i Flylogg →</a>`;
    });
    // Startsteder, år og vinger, sortert på kolonnen du klikker på. Lange lister viser de første og en knapp for resten.
    const gval = (k) => ({ k: ([key]) => key, days: ([, x]) => x.dates.size, last: ([, x]) => x.last || '' }[k] || (([, x]) => x[k] || 0));
    function sortTable(id, cols, rows, st, row, { limit = Infinity, foot = '' } = {}) {
      const draw = () => {
        const cmp = byVal(gval(st.sort), st.dir), list = [...rows].sort((a, b) => cmp(a, b) || String(a[0]).localeCompare(String(b[0]), 'nb'));
        const shown = st.all ? list : list.slice(0, limit);
        $(id).innerHTML = !list.length ? '<p class="muted pad">Ingen turer.</p>' : `<div class="hscroll"><table class="tbl small"><thead><tr>${sortHead(cols, st, 'ts')}</tr></thead><tbody>
          ${shown.map(row).join('')}${foot}</tbody></table></div>${list.length > shown.length ? `<p class="pad2"><button class="btn sm" data-tall>Vis alle ${num(list.length)}</button></p>` : ''}`;
        $$(`${id} [data-ts]`).forEach((b) => b.onclick = () => { const focus = keepFocus($(id)); sortClick(st, b.dataset.ts, ['k']); draw(); focus(); });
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
      $('#ptrips').innerHTML = !rows.length ? '<p class="muted pad">Ingen turer i utvalget.</p>' : `<div class="hscroll"><table class="tbl small rows"><thead><tr>${sortHead(FCOLS, fs, 'fs')}<th>Spor</th></tr></thead><tbody>
        ${rows.slice(0, fs.shown).map((f) => `<tr><td class="nowrap" data-go><a href="#/tur/x-${esc(f.tripId)}">${extDate(f.date)}</a> <span class="muted">${esc(f.time || '')}</span>${f.dateFrom === 'spor' ? ` <span class="muted" title="Datoen mangler hos ${EXT_NAME} (${esc(f.flDate)}) og er hentet fra sporet">*</span>` : ''}</td>
          <td>${esc(EXT_CLS[f.cls] || f.cls)}</td><td data-m="a">${esc(startLabel(f.takeoff) || '–')}</td><td>${esc(f.glider || '')}</td><td class="r${mHide(fs.sort)('starts')}" data-l="Starter">${num(f.starts || 1)}</td><td class="r" data-m="b">${fmtDur(f.durationSec)}</td><td class="r" data-u="km">${f.distanceKm ? num(f.distanceKm, 1) : ''}</td>
          <td data-m="end"${f.trackSaved || f.hasTrack ? ' data-l="Spor"' : ''}>${f.trackSaved ? 'lagret' : f.hasTrack ? '<span class="muted">mangler</span>' : ''} <a class="small" href="${esc(f.url)}" target="_blank" rel="noopener" aria-label="Turen hos ${EXT_NAME}">↗</a></td></tr>`).join('')}
        </tbody></table></div>${rows.length > fs.shown ? `<p class="pad2"><button class="btn sm" id="pmore">Vis ${num(Math.min(200, rows.length - fs.shown))} til</button> <span class="muted small">${num(fs.shown)} av ${num(rows.length)} vises</span></p>` : ''}`;
      $$('#ptrips [data-fs]').forEach((b) => b.onclick = () => { const focus = keepFocus($('#ptrips')); sortClick(fs, b.dataset.fs, ['cls', 'takeoff', 'glider']); renderTrips(); focus(); });
      const more = $('#pmore'); if (more) more.onclick = () => { fs.shown += 200; renderTrips(); };
    }
    renderTrips();
    $('#pyr').onchange = (e) => { location.hash = to(years.find((y) => y === e.target.value) || '', cls); };
    if ($('#pkl')) $('#pkl').onchange = (e) => { location.hash = to(year, classes.find((c) => c === e.target.value) || ''); };
    if (!p) return;
    if ($('#plink')) {
      // Brukerne som har logget inn. Tilgang gis i Konto, og personen finnes her først etter første innlogging.
      Store.members.users().then(({ users }) => {
        const sel = $('#plink'); if (!sel) return;
        const list = users.filter((u) => !u.me).map((u) => ({ id: u.id, name: u.name || u.id })).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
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

  // Landene der bokmerket henter lista over klubbene (ett oppslag per land og kjøring). Norge er standard. Pilotene
  // hentes bare for klubbene som er valgt, så et land her gir ingen henting av turer før du velger klubber der.
  const flClubCountries = () => { const l = Store.LS.get('prefs', {}).flClubCountries; return Array.isArray(l) && l.length ? l.map(String).filter((x) => /^\d{1,5}$/.test(x)) : ['160']; };
  // Klubbene hos kilden under Innstillinger: valgte først, med søk og land. Et valg lagres med en gang.
  function renderFlClubs(clubs) {
    const box = $('#flclubs'), info = $('#flclubn');
    if (!box || !info) return;
    const picked = clubs.filter((c) => c.harvest);
    const lands = flClubCountries(), inList = [...new Set(clubs.map((c) => String(c.countryId || '')))].filter(Boolean);
    const landOpts = [...new Set([...lands, ...inList])].map((id) => [id, flCountry(id)]).sort((a, b) => a[1].localeCompare(b[1], 'nb'));
    const landSel = $('#flcland')?.value ?? '';
    info.textContent = !clubs.length ? `Kjør bokmerket én gang, så kommer lista over klubbene på ${EXT_NAME} her.`
      : `${picked.length ? `${picked.length} ${picked.length === 1 ? 'klubb' : 'klubber'} valgt: ${picked.map((c) => c.short).join(', ')}.` : 'Ingen klubber valgt.'} Lista kommer fra ${EXT_NAME} og oppdateres når du kjører bokmerket.`;
    const countryPick = `<details class="small" id="flcountries"><summary>Klubblista hentes fra: ${esc(lands.map(flCountry).join(', '))}</summary>
        <p class="muted">Bokmerket henter lista over klubbene i landene som er krysset av, med ett oppslag per land. Turene hentes bare for klubbene du velger i lista under.</p>
        <div class="chips">${Object.entries(FL_COUNTRY).sort((a, b) => a[1].localeCompare(b[1], 'nb')).map(([id, n]) => `<label class="chk"><input type="checkbox" data-flland="${esc(id)}" ${lands.includes(id) ? 'checked' : ''}> ${esc(n)}</label>`).join(' ')}</div></details>`;
    if (!clubs.length) { box.innerHTML = countryPick; bindCountries(); return; }
    const q = ($('#flclubq')?.value || '').trim().toLowerCase();
    const shown = (c) => (!q || String(c.name || '').toLowerCase().includes(q)) && (!landSel || String(c.countryId) === landSel);
    box.innerHTML = `${countryPick}<p class="row-actions"><input type="search" id="flclubq" placeholder="Finn klubb" aria-label="Finn klubb" value="${esc(q)}">
        ${landOpts.length > 1 ? `<select id="flcland" aria-label="Land"><option value="">Alle land</option>${landOpts.map(([id, n]) => `<option value="${esc(id)}" ${id === landSel ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}
        <button class="btn sm" id="flcall" title="Velger alle klubbene som vises i lista">Velg alle</button>
        <button class="btn sm" id="flcnone" title="Fjerner valget på alle klubbene som vises i lista">Fjern alle</button></p>
      <div class="scroll"><table class="tbl small"><thead><tr><th>Hent</th><th>Klubb</th><th>Land</th><th>Kortnavn</th><th class="r" title="Piloter i klubben på ${EXT_NAME}">Piloter</th><th class="r" title="Piloter som er hentet hit">Hentet</th><th>Sist hentet</th></tr></thead><tbody>
      ${clubs.map((c) => `<tr data-name="${esc(String(c.name || '').toLowerCase())}" data-land="${esc(String(c.countryId || ''))}"${shown(c) ? '' : ' hidden'}>
        <td><input type="checkbox" data-flc="${esc(c.id)}" ${c.harvest ? 'checked' : ''} aria-label="Hent ${esc(c.name || c.id)}"></td>
        <td>${esc(c.name || c.id)}</td><td>${esc(flCountry(c.countryId))}</td><td><span class="badge" title="${c.reg ? `Fra ${esc(REG_CLUBS)}` : 'Laget av navnet'}">${esc(c.short)}</span></td>
        <td class="r">${c.members ?? ''}</td><td class="r">${c.pilots ? num(c.pilots) : ''}</td><td class="nowrap">${c.lastRun ? fmtDate(new Date(c.lastRun).toISOString().slice(0, 10)) : ''}</td></tr>`).join('')}
      </tbody></table></div>`;
    // Søket og landet snevrer inn lista, og «Velg alle» gjelder bare klubbene som vises
    const filter = () => { const v = $('#flclubq').value.trim().toLowerCase(), l = $('#flcland')?.value || ''; $$('#flclubs tr[data-name]').forEach((tr) => { tr.hidden = (!!v && !tr.dataset.name.includes(v)) || (!!l && tr.dataset.land !== l); }); };
    $('#flclubq').oninput = filter;
    if ($('#flcland')) $('#flcland').onchange = filter;
    bindCountries();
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
    // Landene for klubblista lagres i innstillingene dine. Minst ett land.
    function bindCountries() {
      $$('[data-flland]').forEach((el) => el.onchange = async () => {
        const on = $$('[data-flland]').filter((x) => x.checked).map((x) => x.dataset.flland);
        if (!on.length) { el.checked = true; toast('Velg minst ett land'); return; }
        try {
          await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), flClubCountries: on });
          toast(`Klubblista hentes fra ${on.map(flCountry).join(', ')} neste gang du kjører bokmerket`);
          const open = $('#flcountries')?.open; renderFlClubs(clubs); if ($('#flcountries')) $('#flcountries').open = !!open;
        } catch (e) { el.checked = !el.checked; toast(e.message); }
      });
    }
    $$('[data-flc]').forEach((el) => el.onchange = async () => {
      const c = clubs.find((x) => x.id === el.dataset.flc);
      try {
        renderFlClubs(await Store.ext.setClub(el.dataset.flc, el.checked));
        toast(el.checked ? `${c.name} hentes neste gang du kjører bokmerket` : `${c.name} hentes ikke lenger. Det som er hentet, blir liggende.`);
      } catch (e) { el.checked = !el.checked; toast(e.message); }
    });
  }

  // Forslag til startstedsregisteret fra andre brukere. Bare eieren ser dem, og godtar eller avviser alt fra én bruker om gangen.
  async function flSuggestions() {
    const el = $('#flsug');
    if (!el) return;
    let r;
    try { r = await Store.flSites.suggestions(20); } catch { return; }
    if (!$('#flsug')) return;
    if (!r.total) { el.innerHTML = ''; return; }
    const kind = { site: 'Nytt startsted', nocoord: 'Uten koordinater', details: 'Detaljer', estimate: 'Posisjon fra spor' };
    const who = new Map(r.users.map((u) => [u.id, u.name || u.id]));
    const pos = (d) => (Number.isFinite(d?.lat) && Number.isFinite(d?.lon) ? ` (${d.lat.toFixed(4)}, ${d.lon.toFixed(4)})` : '');
    el.innerHTML = `<div class="alert"><p><strong>${num(r.total)} forslag til startstedsregisteret</strong> fra andre brukere venter. De er ikke i registeret, API-et eller MCP før du godtar dem.</p>
      <ul class="small">${r.users.map((u, i) => `<li>${esc(u.name || u.id)}: ${num(u.n)} forslag
        ${IN_APP ? '' : `<button class="btn sm" data-sug="accept" data-i="${i}">Godta alle</button> <button class="btn sm" data-sug="reject" data-i="${i}">Avvis alle</button>`}</li>`).join('')}</ul>
      ${IN_APP ? `<p class="small">Forslagene godtas eller avvises på Flyloggs egen adresse. ${ownOnly(location.hash, 'Åpne der', 'small')}</p>` : ''}
      <details><summary class="small">De siste ${num(r.suggestions.length)}</summary><ul class="small">${r.suggestions.map((x) => `<li>${esc(kind[x.kind] || x.kind)} ${esc(x.startId || x.key)}:
        ${esc(x.data?.name || x.current || '')}${pos(x.data)}${x.data?.descr ? ` – ${esc(String(x.data.descr).slice(0, 120))}` : ''}${x.data?.record ? ` – rekord: ${esc(x.data.record)}` : ''}${x.data?.link ? ` – lenke: ${esc(x.data.link)}` : ''}
        <span class="muted">fra ${esc(who.get(x.by) || x.by)}</span></li>`).join('')}</ul></details></div>`;
    $$('#flsug [data-sug]').forEach((b) => { b.onclick = async () => {
      const u = r.users[+b.dataset.i];
      $$('#flsug [data-sug]').forEach((y) => { y.disabled = true; });
      try {
        let n = 0, x;
        do { x = await Store.flSites.decide(b.dataset.sug, u.id); n += x.done; } while (x.left);
        toast(b.dataset.sug === 'accept' ? `${num(n)} forslag lagt inn i registeret` : `${num(n)} forslag avvist`);
      } catch (e) { toast(e.message); }
      flSuggestions();
    }; });
  }

  async function pageSource() {
    // Bokmerket laster koden fra flyloggen hver gang (beslutning 0009). Reserven har hele koden i lenken.
    const bm = { host: window.Src.get('ext.host') || '', name: window.Src.label('ext', ''), page: window.Src.get('ext.page') || '' };
    // Bokmerket henter alltid koden fra Flyloggs egen adresse (OWN), også under den samlede siden
    const code = window.HN_BOOKMARK(OWN, false, bm), full = window.HN_BOOKMARK(OWN, true, bm);
    view.innerHTML = `
      <header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger i Flylogg</a> › ${EXT_NAME}</h1></header>
      <section class="card">
        <h2>Hent turene dine</h2>
        <ol class="steps">
          <li>Dra knappen under til bokmerkelinja i nettleseren (én gang).</li>
          <li>Gå til ${linkTo(window.Src.get('ext.home'), EXT_NAME)} og logg inn.</li>
          <li>Trykk på bokmerket. Det åpner flyloggen i et nytt vindu og sender turene hit.${IN_APP ? ` Bokmerket åpner Flylogg på ${esc(OWN.replace(/^https:\/\//, ''))}, og turene havner i den samme flyloggen.` : ''}</li>
        </ol>
        <p><a class="btn primary" id="flbm">Hent fra ${EXT_NAME}</a></p>
        ${code !== full ? `<p class="muted small">Bokmerket henter siste versjon fra flyloggen hver gang du bruker det, så du må bare dra det én gang.
          Får du en melding om at det ikke kunne lastes, kan du dra <a id="flbmfull">bokmerket med all koden</a> til bokmerkelinja i stedet.
          Det må dras på nytt når bokmerket endres.</p>` : ''}
        <p><label>Flystedsdatabase <select id="fldb">${[['', 'Ikke hent'], ['mine', 'Landene jeg har fløyet i'], ['all', 'Alle land (tar lang tid)']].map(([k, v]) => `<option value="${k}" ${k === (Store.LS.get('prefs', {}).flDb ?? 'mine') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <span class="muted small" id="fldbn"></span></p>
        <div id="flsug"></div>
        <p class="muted small">Bokmerket henter også detaljene fra hver startstedsside (region, startretninger, lenke, foto og høydeforskjellen som er skrevet inn der), for alle startstedene i databasen. Første gang tar det flere timer; stopper det, fortsetter neste kjøring der det slapp.</p>
        <h3>Klubbenes turer</h3>
        <p class="muted small" id="flclubn">Henter klubbene …</p>
        <div id="flclubs"></div>
        <p><a class="small" href="#/klubbpiloter">Se klubbpilotene →</a></p>
        <h3>Analyse av klubbsporene</h3>
        <p class="muted small">Sporene analyseres her i nettleseren, slik som dine egne turer: avgang, landing, høyde, termikk, XC-poeng og vind.
          Resultatet lagres, så det kan brukes i statistikk og kart uten at sporene hentes på nytt. Det skjer av seg selv på serveren, noen spor hvert minutt,
          og her i nettleseren etter hver henting. Knappen analyserer her i tillegg, så det går fortere, så lenge siden står åpen.</p>
        <p><span class="muted small" id="xsn">Teller …</span> <button class="btn" id="xsgo" hidden>Analyser sporene</button></p>
        <p class="muted small">Klubbenes turer er alle de offentlige turene til pilotene i klubbene du velger på ${EXT_NAME}, med pilot, vinge, startsted og spor.
          Første gang hentes hele historikken til hver pilot (alle sider, alle år og land). Senere hentes bare nye turer fra klubbens turliste,
          og hele historikken til nye piloter. Bare de avhukede klubbene får pilotene og turlistene sine hentet, så huk av alle for å få alle pilotene.
          Sporene hentes for alle turene som er lagret, også fra klubber du har fjernet valget på, høyst 20 000 per kjøring, klubbpilotene og de nyeste først.
          Kommentarene tas ikke med. Bare du ser dem, og de er aldri med i det åpne API-et.
          Første gang tar det lang tid med mange klubber. Lukker du vinduet, fortsetter bokmerket der det slapp neste gang.</p>
        <p class="muted small">Bokmerket kjører på ${EXT_NAME} i din egen økt, også for private turer, og flyloggen ser aldri innloggingen din.
          Det laster ned eksporten med alle turene, og henter bare de startstedene og sporene (KML) som mangler her.
          ${EXT_NAME} har ikke noe API ennå, så dette er en midlertidig løsning. Vinge, klasse og startsted fra ${EXT_NAME} er fasit.</p>
      </section>
      <div id="flold"></div><div id="flown"></div><div id="flres"></div>`;
    $('#flbm').setAttribute('href', code);
    if ($('#flbmfull')) $('#flbmfull').setAttribute('href', full);
    Store.ext.clubs().then(renderFlClubs).catch(() => renderFlClubs([]));
    const xsLeft = pageToken();
    const xsCount = () => ExtStats.count().then((c) => {
      if (xsLeft() || !$('#xsn')) return;
      $('#xsn').textContent = c.tracks ? `${num(c.done)} av ${num(c.tracks)} spor er analysert.` : 'Ingen klubbspor er hentet ennå.';
      $('#xsgo').hidden = !c.tracks || c.done >= c.tracks || ExtStats.running;
    }).catch(() => { if (!xsLeft() && $('#xsn')) { $('#xsn').textContent = 'Fikk ikke telt sporene.'; $('#xsgo').hidden = ExtStats.running; } });
    const xsRun = () => {
      if ($('#xsgo')) $('#xsgo').hidden = true;
      return ExtStats.run({ stop: xsLeft, onProgress: (n) => { if (!xsLeft() && $('#xsn')) $('#xsn').textContent = `Analyserer … ${num(n)} spor så langt.`; } })
        .then(xsCount).catch((e) => { if ($('#xsn')) $('#xsn').textContent = 'Analysen stoppet: ' + e.message; });
    };
    $('#xsgo').onclick = xsRun;
    xsCount();
    $('#fldb').onchange = (e) => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flDb: e.target.value }); };
    Store.flSites.stats().then((st) => { if ($('#fldbn')) $('#fldbn').textContent = st.total ? `${num(st.total)} startsteder fra ${st.countries.length} land i databasen nå.` : 'Databasen er tom.'; })
      .catch(() => { if ($('#fldbn')) $('#fldbn').textContent = 'Fikk ikke telt startstedene i databasen nå. Prøv igjen senere.'; });
    if (Store.me?.owner) flSuggestions();
    else if ($('#flsug')) $('#flsug').innerHTML = '<p class="muted small">Startsteder og detaljer du henter som mangler i databasen, sendes som forslag til eieren av siden, som legger dem inn.</p>';
    $$('#flbm, #flbmfull').forEach((a) => { a.onclick = (e) => { e.preventDefault(); toast(`Dra lenken til bokmerkelinja, og trykk på bokmerket på ${EXT_NAME}.`); }; });

    // Egne turer (gjennomgangen) i #flown, framdriften og klubbene i #flres, så framdriften ikke skriver over gjennomgangen
    const res = $('#flres'), own = $('#flown'), siteInfo = new Map(), kml = new Map(), fails = [];
    let list = [], plan = null;
    const show = (t) => { res.innerHTML = `<section class="card"><p class="muted">${t}</p>${flRunning() ? '<p class="muted small">La dette vinduet stå på denne siden til hentingen er ferdig. Andre sider åpnes i en ny fane så lenge.</p>' : ''}</section>`; };
    if (!window.opener) { sharedFromOthers(); return; }
    let total = 0, dbSaved = 0, clubQ = Promise.resolve(), clubP = new Set(), clubActive = 0, clubWait = [], clubN = 0, clubTracks = 0, clubSaved = 0, clubFail = 0, clubOn = false, bmV = 0;
    let clubSites = new Map(), sitesOk = 0, sitesNo = 0, detailsSaved = 0, detailsLeft = 0;
    const clubsDone = [], clubsPrev = [];
    // Gjennomgangen av egne turer er vist (bokmerket sier fra når egne turer er hentet, før klubbene)
    let ownShown = false;
    // Versjonen av meldingene fra bokmerket. Et eldre bokmerke virker, men henter tregere og må dras på nytt.
    const BM_V = 7;
    // Klubbens turliste for i fjor: hver gang i januar–mars (turer fra i fjor logges sent), ellers når den er eldre enn en uke
    const needPrev = (x) => new Date().getMonth() < 3 || !x.prevRun || Date.now() - x.prevRun > 7 * 864e5;
    show(`Venter på turene fra ${EXT_NAME} …`);
    const onMsg = async (e) => {
      if (e.origin !== FL || e.source !== window.opener || !e.data || typeof e.data.type !== 'string') return;
      const d = e.data;
      if (plan || d.type === 'flylogg-list') flRunAt = Date.now();
      if (d.type === 'flylogg-hello') { if (!plan) window.opener.postMessage({ type: 'flylogg-ready' }, FL); return; }
      if (d.type === 'flylogg-list' && Array.isArray(d.flights)) {
        // Bokmerket venter på svaret. Mens flyloggen jobber, sier den fra hvert 5. sekund, og en feil sendes tilbake.
        const beat = setInterval(() => window.opener?.postMessage({ type: 'flylogg-busy' }, FL), 5000);
        try {
        list = d.flights.filter((x) => x && /^\d+$/.test(String(x.tripId)));
        show(`Sammenligner ${num(list.length)} turer fra ${EXT_NAME} med turene her …`);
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
        // Klubbene: lista over klubbene i landene du har valgt (Norge som standard) hentes hver gang (til valget over),
        // pilotene bare for de valgte klubbene.
        // Et bokmerke fra før det kunne hente flere klubber (uten v), får ingen klubber, bare beskjed om å legge det inn på nytt.
        let club = null;
        try {
          let c = await Store.ext.sync();
          if (/^\d+$/.test(String(d.user || '')) && (!c || c.selfId !== String(d.user))) c = await Store.ext.setSync({ selfId: String(d.user) });
          const picked = (c?.clubs || []).filter((x) => x.harvest);
          bmV = +d.v || 0;
          if (d.v >= 2) {
            club = { clubs: picked.map((x) => ({ clubId: x.id, countryId: x.countryId, name: x.name, prevYear: needPrev(x) })), countries: [...new Set([...flClubCountries(), ...picked.map((x) => String(x.countryId))])],
              donePilots: c?.donePilots || [], starts: picked.length ? await startsToScan(list) : [] };
          } else if (picked.length) {
            $('#flold').innerHTML = `<div class="alert">Bokmerket ditt er fra før det kunne hente flere klubber, så klubbene hoppes over denne gangen. Dra knappen «Hent fra ${EXT_NAME}» til bokmerkelinja på nytt, og bruk det nye bokmerket neste gang.</div>`;
          }
          if (d.v === 2 && picked.length) {
            $('#flold').innerHTML = `<div class="alert">Bokmerket ditt slår ikke opp startstedene til klubbene. Dra knappen «Hent fra ${EXT_NAME}» til bokmerkelinja på nytt, og bruk det nye bokmerket neste gang.</div>`;
          } else if (d.v >= 3 && d.v < BM_V) {
            $('#flold').innerHTML = `<div class="alert">Bokmerket ditt er en eldre versjon, som henter tregere. Dra knappen «Hent fra ${EXT_NAME}» til bokmerkelinja på nytt, slett det gamle, og bruk det nye neste gang.${code !== full ? ' Det nye henter alltid siste versjon, så da slipper du å dra det på nytt senere.' : ''}</div>`;
          }
        } catch { /* ingen klubber */ }
        clubOn = !!(club && (club.clubs.length || club.starts.length));
        window.opener.postMessage({ type: 'flylogg-want', tracks: plan.tracks, sites: plan.sitesNeeded, countries, skipCountries, club, details }, FL);
        show(`${list.length} turer på ${EXT_NAME}. ${plan.matched} finnes her. Henter ${plan.sitesNeeded.length} startsteder og ${plan.tracks.length} spor …`);
        } catch (err) {
          flRunAt = 0;
          const msg = `Flyloggen stoppet før hentingen: ${err?.message || err}`;
          res.innerHTML = `<div class="alert">${esc(msg)}</div>`;
          window.opener?.postMessage({ type: 'flylogg-error', message: msg }, FL);
        } finally { clearInterval(beat); }
      } else if (d.type === 'flylogg-start') { total = (+d.sites || 0) + (+d.tracks || 0); }
      // Egne turer er hentet. De vises med en gang, så nye turer ikke venter på klubbene, som kan ta timer.
      else if (d.type === 'flylogg-own-done' && plan && !ownShown) { ownShown = true; await review(true); }
      else if (d.type === 'flylogg-site' && d.site && /^\d+$/.test(String(d.site.startId))) siteInfo.set(String(d.site.startId), d.site);
      else if (d.type === 'flylogg-track' && /^\d+$/.test(String(d.tripId)) && typeof d.kml === 'string' && d.kml.length < 15e6) {
        kml.set(String(d.tripId), d.kml);
        show(`Henter fra ${EXT_NAME} … ${siteInfo.size + kml.size + fails.length} av ${total}`);
      } else if (d.type === 'flylogg-sitedb' && Array.isArray(d.sites)) {
        let saved = 0;
        for (let i = 0; i < d.sites.length; i += 500) { const r = await Store.flSites.save(d.sites.slice(i, i + 500)); saved += (r.saved || 0) + (r.suggested || 0); }
        dbSaved += saved;
        show(`Flystedsdatabasen: land ${+d.index || 0} av ${+d.of || 0}, ${num(dbSaved)} startsteder ${Store.me?.owner ? 'lagret' : 'sendt som forslag'} …`);
      } else if (d.type === 'flylogg-sitedetails' && Array.isArray(d.sites)) {
        try { const r = await Store.flSites.saveDetails(d.sites.slice(0, 200)); detailsSaved += (r.saved || 0) + (r.suggested || 0); } catch (e) { fails.push(`startstedsdetaljer: ${esc(e.message)}`); }
        show(`Detaljer om startstedene: ${num(detailsSaved)} ${Store.me?.owner ? 'lagret' : 'sendt som forslag'}${detailsLeft > 0 ? `, ${num(detailsLeft)} gjenstår til neste kjøring` : ''} …`);
      } else if (d.type === 'flylogg-club-page' && /^\w{1,20}$/.test(String(d.id)) && typeof d.html === 'string' && d.html.length < 6e6) {
        // Bokmerket henter siden, serveren tolker den. Svaret styrer neste side.
        let r = {};
        try { r = await Store.ext.page({ kind: d.kind, uid: d.uid, club: d.club, html: d.html, startId: d.startId, countryId: d.countryId, dates: d.dates, offset: d.offset, year: d.year }); } catch (e) { fails.push(`klubbside: ${esc(e.message)}`); }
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
      } else if (d.type === 'flylogg-club-track') {
        // Et spor som ikke kan lagres (f.eks. for stort), telles som feilet, så bokmerket ikke venter på kvittering for det
        clubFail++;
        window.opener?.postMessage({ type: 'flylogg-club-saved', n: clubSaved + clubFail }, FL);
      } else if (d.type === 'flylogg-fail') fails.push(`${esc(String(d.id))}: ${esc(String(d.message || ''))}`);
      else if (d.type === 'flylogg-error') { flRunAt = 0; res.innerHTML = `<div class="alert">${esc(String(d.message || 'Ukjent feil'))}</div>`; }
      else if (d.type === 'flylogg-done' && plan) { flRunAt = 0; window.removeEventListener('message', onMsg); await clubQ; await Promise.allSettled([...clubP]); if (clubOn) await Store.ext.syncDone(clubsDone, clubsPrev).catch(() => {}); if (clubOn) await estimateSites((t) => show(t)); Store.ext.clubs().then(renderFlClubs).catch(() => {});
        if (!ownShown) { ownShown = true; await review(true); }
        const clubMsg = `Klubbenes turer: ${num(clubN)} nye eller endrede turer og ${num(clubSaved)} spor lagret${clubFail ? `. ${num(clubFail)} spor ble ikke lagret og hentes neste gang du kjører bokmerket` : ''}`;
        if (clubOn) show(clubMsg); else res.innerHTML = '';
        if (clubOn && clubSaved) xsRun(); if (clubOn) toast(clubMsg); }
    };
    window.addEventListener('message', onMsg);
    cleanup.push(() => window.removeEventListener('message', onMsg));
    window.opener.postMessage({ type: 'flylogg-ready' }, FL);

    // Turer fra kilden som en annen bruker har hentet og gitt deg (en kopi). De går gjennom samme kobling og
    // gjennomgang som turene fra bokmerket, med spor og startsteder fra flyloggen i stedet for fra kilden.
    async function sharedFromOthers() {
      let shares = [];
      try { shares = await Store.ext.shared(); } catch { return; }
      if (!shares.length || !$('#flold')) return;
      $('#flold').innerHTML = `<section class="card"><h2>Turer gitt til deg</h2>
        ${shares.map((x, i) => `<p>${esc(x.fromName)} har hentet ${num(x.flights.length)} turer for ${esc(x.pilot)} fra ${EXT_NAME} (${num(x.flights.filter((f) => f.hasTrack).length)} med spor).
          <button class="btn sm primary" data-share="${i}">Se over og importer</button></p>`).join('')}
        <p class="muted small">Bare de offentlige turene på ${EXT_NAME}, uten kommentarer. Turer som finnes her fra før, kobles som med bokmerket. Du velger selv hva som lagres.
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
          res.innerHTML = '';
          if (auto) {
            // Første gang: lagres uten gjennomgang. Knappen over kan brukes igjen, og turer som finnes, kobles bare.
            // Merket om at turene er importert, lagres først når serveren har tatt imot turene.
            // En ny bruker velger først hvem som skal se turene, før noe lagres
            await firstVisChoice(res);
            if ($('#flman')) await $('#flman').onclick();
            if ($('#flimp')) { autoSave = true; sharePending = shareKey(x); $('#flimp').onclick(); } else { await markShared(shareKey(x)); toast('Turene er importert'); }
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
    // Vinge og klasse fra kilden er fasit for turene som finnes her.
    async function planFl(items) {
      const own = (await Store.allFlights()).filter((f) => isMine(f));
      const byTrip = new Map(own.filter((f) => f.extRef?.tripId).map((f) => [String(f.extRef.tripId), f]));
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
          if (String(f.extRef?.tripId) !== String(x.tripId) || (w && f.wingId !== w.id) || f.category !== cat) {
            f.extRef = { tripId: x.tripId, url: flUrl(x.tripId), startId: x.startId || null };
            if (w) { f.wingId = w.id; f.wingFrom = 'ext'; }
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

    // Startsteder fra kilden gir bare et utgangspunkt: koordinater, beskrivelse og lenke.
    // Flysteder her (registeret, gjennomgått) går foran, så appen. Høyden hentes fra koordinatene, ikke fra kilden.
    async function saveFlSites() {
      const prefs = Store.LS.get('prefs', {}), smap = { ...(prefs.extSites || {}) }, own = Store.LS.get('sites', []);
      const names = new Map(list.filter((x) => x.startId).map((x) => [String(x.startId), x.takeoff]));
      // Startsteder uten koordinater hos kilden spørres ikke etter igjen
      for (const s of siteInfo.values()) if ((s.lat == null || s.lon == null) && !smap[s.startId]) smap[s.startId] = '';
      const todo = [...siteInfo.values()].filter((s) => s.lat != null && s.lon != null);
      let created = 0, linkedSites = 0, fromPg = 0;
      const rest = [];
      for (const s of todo) { const near = nearest(LAUNCHES, s, 400); if (near) { smap[s.startId] = near.site; linkedSites++; } else rest.push(s); }
      let pg = [];
      try { pg = await SiteLookup.appSites(rest.map((s) => ({ lat: +s.lat, lon: +s.lon })), 400); } catch { pg = []; }
      let eles = [];
      try { eles = await SiteLookup.elevation(rest.map((s) => ({ lat: +s.lat, lon: +s.lon }))); } catch { eles = []; }
      rest.forEach((s, i) => {
        const p = pg[i];
        const site = {
          site: 'egen-' + Store.uid(), siteName: p?.name || names.get(s.startId) || `startsted ${s.startId}`, kind: 'launch', name: 'Start', main: true,
          lat: +(+(p?.lat ?? s.lat)).toFixed(5), lon: +(+(p?.lon ?? s.lon)).toFixed(5), ele: eles[i] ?? p?.ele ?? null, wind: p?.wind || null, appId: p?.appId || null,
          description: s.description || '', url: flStartUrl(s.startId), custom: true,
          source: p ? APP_NAME : EXT_NAME, sourceType: p ? 'app' : 'ext', extStartId: s.startId, createdAt: Date.now(),
        };
        if (p) fromPg++;
        own.push(site); LAUNCHES.push(site); smap[s.startId] = site.site; created++;
      });
      Store.LS.set('sites', own); Store.LS.set('prefs', { ...prefs, extSites: smap });
      loadSites();
      // Turer uten startsted får det når startstedet blir kjent, også fra en tur med spor fra samme startsted hos kilden
      let filled = 0;
      const flights = await Store.allFlights();
      const votes = new Map();
      flights.filter((f) => isMine(f) && f.siteId && f.extRef?.startId).forEach((f) => {
        const v = votes.get(f.extRef.startId) || new Map(); v.set(f.siteId, (v.get(f.siteId) || 0) + 1); votes.set(f.extRef.startId, v);
      });
      for (const [sid, v] of votes) if (!smap[sid]) smap[sid] = [...v].sort((a, b) => b[1] - a[1])[0][0];
      Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extSites: smap });
      const fill = [];
      for (const f of flights) {
        const sid = f.extRef?.startId && smap[f.extRef.startId];
        if (isMine(f) && !f.siteId && sid) { f.siteId = sid; f.launchName = siteMain(sid)?.name || f.launchName; fill.push(f); filled++; }
      }
      await Promise.all(Array.from({ length: 6 }, async () => { while (fill.length) await Store.putFlight(fill.pop()); }));
      return { created, linkedSites, fromPg, filled, smap };
    }

    // auto: turene fra bokmerket lagres med en gang, uten gjennomgang og uten å bytte side, så hentingen fra klubbene går videre.
    // Turene som er gitt deg av andre (sharedFromOthers), vises med knappene.
    async function review(auto = false) {
      own.innerHTML = '<section class="card"><p class="muted">Kobler startsteder …</p></section>';
      const st = await saveFlSites();
      const byId = new Map(list.map((x) => [String(x.tripId), x]));
      const trackRows = plan.tracks.filter((id) => kml.has(id) && /<coordinates>|<gx:coord>/.test(kml.get(id))).map((id) => ({ x: byId.get(id), fill: plan.fill.get(id) || null }));
      const fillN = trackRows.filter((r) => r.fill).length;
      const siteOf = (x) => (x.startId && st.smap[x.startId]) || '';
      own.innerHTML = `
        <div class="kpis">
          ${kpi(`Turer på ${EXT_NAME}`, num(list.length), `${plan.twice.length ? `${plan.twice.length} ført to ganger der` : ''}`)}
          ${kpi('Finnes her fra før', num(plan.matched), `${plan.linked} oppdatert med vinge, klasse og kobling`)}
          ${kpi('Med spor', num(trackRows.length), `${trackRows.length - fillN} nye · ${fillN} spor til turer her`)}
          ${kpi('Uten spor', num(plan.manual.length), 'lagres som manuelle turer')}
        </div>
        <section class="card">
          ${auto ? `<p id="flauto">${trackRows.length || plan.manual.length ? `Lagrer ${num(trackRows.length + plan.manual.length)} nye turer …` : 'Alle turene finnes her fra før.'}</p>` : `<p>${trackRows.length ? `<button class="btn primary" id="flimp">Importer ${trackRows.length} med spor</button> ` : ''}${plan.manual.length ? `<button class="btn" id="flman">Lagre ${plan.manual.length} uten spor</button>` : ''}${!trackRows.length && !plan.manual.length ? 'Alle turene finnes her fra før.' : ''}</p>`}
          <p class="muted small">Startsteder: ${st.linkedSites} koblet til flysteder her, ${st.created} nye (${st.fromPg} fra ${APP_NAME}, ${st.created - st.fromPg} fra ${EXT_NAME}).${st.filled ? ` ${st.filled} turer uten startsted fikk det.` : ''}
            ${auto ? `Nye turer lagres med en gang, med vinge, klasse, startsted og notat fra ${EXT_NAME}. Du kan endre dem under Turer.` : `Turer med spor går gjennom importen, der du ser over før lagring. Turer uten spor får dato, flytid, antall starter, klasse, startsted, vinge og notat fra ${EXT_NAME}.`}</p>
        </section>
        ${plan.manual.length ? `<details class="hn-fold"><summary>${plan.manual.length} turer uten spor</summary><div class="hscroll"><table class="tbl small"><thead><tr><th>Dato</th><th>Startsted</th><th>Vinge</th><th>Klasse</th><th class="r">Tid</th><th class="r">Starter</th></tr></thead><tbody>
          ${plan.manual.map((x) => `<tr><td class="nowrap">${esc(x.date || '')}</td><td>${esc(x.takeoff || '–')}</td><td>${esc(x.glider || '–')}</td><td>${esc(flCat(x))}</td><td class="r">${fmtDur(x.durationSec)}</td><td class="r">${x.starts}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
        ${plan.badDate.length ? `<details class="hn-fold"><summary>${plan.badDate.length} turer har ugyldig dato på ${EXT_NAME}</summary><p class="muted small">Rett datoen der og hent på nytt: ${plan.badDate.map((x) => `<a href="${flUrl(esc(String(x.tripId)))}" target="_blank" rel="noopener">${esc(String(x.date || 'uten dato'))}</a>`).join(' · ')}</p></details>` : ''}
        ${fails.length ? `<details class="hn-fold"><summary>${fails.length} kunne ikke hentes</summary><p class="muted small">${fails.join('<br>')}</p></details>` : ''}`;
      if ($('#flimp')) $('#flimp').onclick = () => {
        pendingImport = trackRows.map(fileOf);
        location.hash = '#/logg';
      };
      if ($('#flman')) $('#flman').onclick = async () => {
        const btn = $('#flman'); btn.disabled = true;
        const k = await saveManual((i) => { btn.textContent = `Lagrer ${i} av ${plan.manual.length} …`; });
        toast(`${k} turer uten spor er lagret`); btn.textContent = 'Lagret';
      };
      if (auto && (trackRows.length || plan.manual.length)) {
        const out = $('#flauto'), say = (t) => { if (out) out.textContent = t; };
        let k = 0, r = { saved: 0, dupes: 0, failed: [] };
        // En ny bruker velger først hvem som skal se turene, før noe lagres. Kortet står over resultatet for egne turer,
        // fordi #flres skrives over av hentingen fra klubbene mens det venter.
        await firstVisChoice(own);
        try {
          if (plan.manual.length) k = await saveManual((i) => say(`Lagrer turer uten spor … ${i} av ${plan.manual.length}`));
          if (trackRows.length) r = await saveTracks(trackRows.map(fileOf), (i) => say(`Lagrer turer med spor … ${i} av ${trackRows.length}`));
        } catch (e) { r.failed.push(e.message); }
        const msg = `${nOf(r.saved + k, 'ny tur', 'nye turer')} lagret (${num(r.saved)} med spor, ${num(k)} uten)${r.dupes ? `, ${num(r.dupes)} fantes fra før` : ''}`;
        say(msg + (r.failed.length ? `. ${num(r.failed.length)} kunne ikke lagres og prøves igjen neste gang: ${r.failed.slice(0, 5).join(' · ')}` : '.'));
        toast(msg);
      }
      // KML-fila for en tur fra kilden, med det kilden vet om turen (EXT), som importen bruker
      function fileOf({ x, fill }) {
        const site = String(x.takeoff || '').replace(/[\\/:*?"<>|]/g, '').slice(0, 60);
        const name = `${(x.date || '').replace(' ', '_').replace(':', '-')} - ${site}${x.glider ? ` (${String(x.glider).replace(/[\\/:*?"<>|()]/g, '')})` : ''}.kml`;
        const file = new File([kml.get(String(x.tripId))], name); file.relPath = 'ext/' + x.tripId + '/' + name;
        EXT.set(file.relPath, { fill, notes: flNotes(x), glider: x.glider || null, cat: flCat(x), siteId: siteOf(x) || null, extRef: { tripId: x.tripId, url: flUrl(x.tripId), startId: x.startId || null } });
        return file;
      }
      // Turene uten spor som manuelle turer, seks om gangen. Gir antallet.
      async function saveManual(onProgress) {
        let k = 0; const todo = [...plan.manual];
        await Promise.all(Array.from({ length: 6 }, async () => {
          while (todo.length) {
            const x = todo.pop(), date = flDate(x.date), cat = flCat(x), wing = ensureWing(x.glider, cat, date);
            const sid = siteOf(x) || (flSite(x.takeoff) || {}).site || '';
            await Store.putFlight({
              id: Store.uid(), date, start: flTime(x.date), category: cat, wingId: wing ? wing.id : '', gliderInFile: x.glider || null,
              siteId: sid, launchName: sid ? siteMain(sid).name : (x.takeoff || 'Ukjent startsted'), landingName: 'Ukjent',
              duration: +x.durationSec || 0, starts: x.starts || 1, track: null, stats: null, notes: flNotes(x), wind: '', rating: 0, visibility: defaultVis(),
              extRef: { tripId: x.tripId, url: flUrl(x.tripId), startId: x.startId || null }, createdAt: Date.now(),
            }).catch((e) => { if (!e.duplicate) throw e; }); // lagret fra før, for eksempel fra en annen fane
            onProgress(++k);
          }
        }));
        await Store.flush();
        return k;
      }
    }
    // Lagrer turer med spor fra kilden uten gjennomgangen på Logg tur, med de samme reglene: en tur som finnes (samme spor
    // eller starttid), hoppes over, og et spor til en tur uten spor (fra kilden eller ført for hånd) legges til den.
    async function saveTracks(files, onProgress) {
      const existing = await Store.allFlights(), attached = new Set(), failed = [];
      let saved = 0, dupes = 0, i = 0;
      for (const file of files) {
        onProgress(++i);
        try {
          const text = await file.text();
          const c = await buildCandidate(file.name, text, false, { ...fileHints(file.relPath), relPath: file.relPath });
          const dupe = existing.find((f) => f.track && isMine(f) && (f.track.hash === c.f.track.hash || (f.start && c.f.start && Math.abs(f.start - c.f.start) < 120000)));
          if (dupe) { dupes++; continue; }
          const fill = EXT.get(file.relPath)?.fill, fillTo = fill ? existing.find((f) => f.id === fill && !f.track) : null;
          const manual = fillTo ? null : manualMatch(existing, c.f, attached);
          if (fillTo) c.replaces = fillTo;
          else if (manual) { attached.add(manual.id); c.replaces = manual; c.attach = manual; }
          await saveCandidate(c);
          existing.push(c.f); saved++;
        } catch (e) { if (e.duplicate) dupes++; else failed.push(`${file.name}: ${e.message}`); }
      }
      await Store.flush();
      return { saved, dupes, failed };
    }
  }
  // Startsted ut fra navnet, når kilden ikke ga koordinater
  function flSite(name) {
    const n = String(name || '').toLowerCase();
    return LAUNCHES.filter((s) => s.main && s.siteName && n.includes(s.siteName.toLowerCase())).sort((a, b) => b.siteName.length - a.siteName.length)[0] || null;
  }

  // ---------- Eksport ----------
  const csvCell = (v) => { const t = v == null ? '' : String(v); return /[",;\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  function flightsCsv(list) {
    const cols = [['dato', (f) => f.date], ['start', (f) => (f.start ? new Date(f.start).toISOString() : '')], ['gren', (f) => f.category],
      ['vinge', (f) => (wingById(f.wingId) || {}).name || f.gliderInFile || ''], ['startsted', (f) => (f.siteId ? siteName(f.siteId) : startLabel(f.launchName))],
      ['landing', (f) => f.landingName], ['flytid_s', (f) => f.duration], ['starter', (f) => f.starts || 1], ['maks_hoyde_m', (f) => f.stats?.maxAlt],
      ['strekning_km', (f) => (f.stats?.trackLength != null ? (f.stats.trackLength / 1000).toFixed(2) : '')], ['xc_km', (f) => f.stats?.score?.km?.toFixed?.(2) ?? ''],
      ['glidetall_luft', (f) => f.stats?.glide?.air ?? ''], ['synlighet', (f) => f.visibility], ['spor', (f) => (f.track ? 'ja' : 'nei')],
      ['kilde_id', (f) => f.extRef?.tripId || ''], ['app_id', (f) => f.appRef?.id || ''], ['notater', (f) => f.notes || '']];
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
      flights: list.map(strip), wings: wings(), sites: Store.LS.get('sites', []), prefs: { visibility: pr.visibility, glide: pr.glide, extSites: pr.extSites } }, null, 2));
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
  // Samme sertifikater som kilden («Edit my ratings»)
  const RATINGS = { PG: ['', 'PP2', 'PP3', 'PP4', 'PP5'], SPG: ['', 'SPG2', 'SPG3', 'SPG4', 'SPG5'], HG: ['', 'SP1', 'SP2', 'SP3', 'SP4', 'SP5'],
    HG2: ['', 'HG2'], PPG: ['', 'PPG'], PHG: ['', 'PHG'], SEIL: ['', 'Seilfly'], BALLONG: ['', 'Ballong'] };
  const RATING_LABELS = { PG: 'Paraglider', SPG: 'Speedflying', HG: 'Hang', HG2: 'Hang (stiv vinge)', PPG: 'Paramotor', PHG: 'Motorhang', SEIL: 'Seilfly', BALLONG: 'Ballong' };
  const ratingText = (v) => (/^(PP|SPG|SP)\d$/.test(v) ? 'IPPI ' + v : v);
  const ratingsLine = (r) => Object.keys(RATINGS).map((k) => r?.[k]).filter(Boolean).map(ratingText).join(', ');
  const { initials } = window.Format;
  const avatarHtml = (id, stamp, name, cls = '') => stamp
    ? `<img class="avatar ${cls}" src="api/img/u/${encodeURIComponent(id)}?v=${stamp}" alt="">`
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
    const n = (await Store.allFlights()).filter((f) => isMine(f) && f.extRef?.tripId).length;
    if (stale()) return;
    view.innerHTML = `
      <header class="page-head"><h1>Innstillinger i Flylogg</h1></header>
      <p class="muted small">Kontoen, nivået, lys eller mørk visning og tokenene for alle sidene står i <a href="konto/">Innstillinger i Konto</a>. Brukere og tilgang står i Admin der.</p>
      <section class="card"><h2>Turene dine</h2>
        <p>${esc(me.fullName || me.name || 'Pilot')}</p>
        <label>Synlighet for nye turer <select id="setvis">${visOpts(defaultVis())}</select></label>
        <div class="acct-look">
          <div><span class="muted small">Tema</span> <div class="design" role="group" aria-label="Tema">${[['light', 'Lyst'], ['auto', 'Som systemet'], ['dark', 'Mørkt']].map(([v, t]) => `<button type="button" data-theme-pick="${v}" aria-pressed="false">${t}</button>`).join('')}</div></div>
        </div>
        <p class="acct-actions"><button type="button" class="btn" id="setlogout">Logg ut</button> <a href="https://hofstad.net/personvern/#flylogg" target="_blank" rel="noopener">Personvern</a></p>
      </section>
      ${profileCard(pr)}
      ${me.owner ? `<section class="card"><h2>Brukere og klubber</h2><p class="muted">Forespørsler om medlemskap, klubben til hver bruker, og nye klubber.</p>${IN_APP ? ownOnly('#/brukere', 'Åpne brukere') : '<a class="btn" href="#/brukere">Åpne brukere</a>'}</section><section class="card"><h2>Status</h2><p class="muted">Størrelse og vekst, svartider, feil og revisjonslogg.</p>${IN_APP ? ownOnly('#/status', 'Åpne status') : '<a class="btn" href="#/status">Åpne status</a>'}</section>` : ''}
      <section class="card flush"><div class="card-head"><h2>Koblinger</h2></div>
        <table class="tbl"><tbody>
          <tr><td><b>${APP_NAME}</b><div class="muted small">Turer, sammenligning, startsteder og luftrom</div></td>
            <td>${pg.connected ? `<span class="badge vis-klubb">Koblet til</span> <span class="muted small">${esc(pg.name || '')}</span>` : '<span class="muted">Ikke koblet</span>'}</td>
            <td class="r"><a class="btn sm" href="#/app">Åpne</a></td></tr>
          <tr><td><b>${EXT_NAME}</b><div class="muted small">Bokmerke som henter turer, spor og startsteder</div></td>
            <td>${n ? `<span class="badge vis-klubb">${num(n)} turer koblet</span>` : '<span class="muted">Ikke hentet ennå</span>'}</td>
            <td class="r"><a class="btn sm" href="#/kilde">Åpne</a></td></tr>
        </tbody></table>
      </section>
      <section class="card"><h2>API og MCP</h2>
        <p class="muted small">Med et personlig token kan andre apper og AI-assistenter lese turene dine. Tokenet kan bare lese, aldri endre eller slette, og
          ser det samme som deg: dine turer, klubbturer og offentlige turer. Tokenene lages og trekkes tilbake i Konto, og gjelder for de sidene du har tilgang til.</p>
        <p>${kontoLink('tokener', 'Åpne Konto › Tokener', 'btn primary')}</p>
        ${IN_APP ? '' : `<div id="tklist" hidden></div>
        <p class="muted small" id="tklimits"></p>`}
        <details><summary>Slik bruker du det</summary>
          <p class="small">REST (JSON), med <code>Authorization: Bearer hn_…</code>:</p>
          <ul class="small">
            <li><code>GET ${esc(OWN)}/api/v1/me</code></li>
            <li><code>GET /api/v1/flights?from=2026-01-01&amp;to=2026-12-31&amp;limit=100&amp;offset=0</code> (dine turer; <code>all=1</code> tar med klubbturer og offentlige)</li>
            <li><code>GET /api/v1/flights/{id}</code> og <code>/api/v1/flights/{id}/track</code> (sporfila)</li>
            <li><code>GET /api/v1/wings</code>, <code>/api/v1/takeoffs</code>, <code>/api/v1/stats?year=2026</code></li>
            <li><code>GET /api/v1/sites?start=235,331</code>, <code>?q=Andøya</code>, <code>?lat=68.8&amp;lon=16.4&amp;km=10</code> eller <code>?country=160&amp;limit=500&amp;offset=0</code> (startstedsregisteret fra ${EXT_NAME}: ID, navn, posisjon, høyde og beskrivelse)</li>
          </ul>
          <p class="small">MCP (for AI-assistenter): legg til <code>${esc(OWN)}/api/mcp</code> som MCP-server med tokenet som Bearer-token.
            Verktøy: <code>list_flights</code>, <code>get_flight</code>, <code>get_stats</code>, <code>list_wings</code>, <code>search_sites</code>, <code>get_track</code>.</p>
        </details>
      </section>
      <section class="card"><h2>Eksporter dataene dine</h2>
        <p class="muted small">Alt flyloggen har om deg: turer med alle felter, sporfilene slik de ble lastet opp, vinger, egne startsteder og innstillinger.
          Koblinger til ${APP_NAME} og ${EXT_NAME} tas med som ID-er, aldri tokener.</p>
        <p><button class="btn primary" id="exzip">Turer og spor (ZIP)</button> <button class="btn" id="excsv">Bare turene (CSV)</button> <span class="muted small" id="exst"></span></p>
      </section>`;
    const fmtTs = (t) => (t ? new Date(t).toLocaleDateString('nb-NO') : '–');
    // De gamle tokenene fra Flylogg (fll_…): bare lista og å trekke tilbake. Nye lages i Konto. Lista vises bare når det
    // finnes noen, og de går ut av seg selv.
    const loadTokens = async () => {
      const { tokens, limits } = await Store.tokens.list();
      const el = $('#tklist'); if (!el) return;
      el.hidden = !tokens.length;
      if (limits) $('#tklimits').textContent = `Hvert token kan brukes ${limits.perMinute} ganger i minuttet og ${limits.daily.toLocaleString('nb-NO')} ganger i døgnet. Over grensen svarer API-et 429 og sier når du kan prøve igjen.`;
      el.innerHTML = tokens.length ? '<p class="small">Gamle tokener fra Flylogg. De virker til de går ut, og nye lages i Konto.</p><table class="tbl small"><tbody>' + tokens.map((t) => `<tr><td><b>${esc(t.name || '')}</b> <code>${esc(t.hint || '')}</code></td><td>bare lesing</td><td>laget ${fmtTs(t.created_at)}</td>
        <td>${t.expires_at ? (t.expires_at < Date.now() ? '<span class="bad">utløpt</span>' : 'utløper ' + fmtTs(t.expires_at)) : '<span class="bad">uten utløp, virker ikke</span>'}</td><td>sist brukt ${fmtTs(t.last_used)}</td><td>${t.calls_today ? `${(+t.calls_today).toLocaleString('nb-NO')} kall i dag` : ''}</td>
        <td class="r"><button class="btn sm" data-revoke="${esc(t.id)}">Trekk tilbake</button></td></tr>`).join('') + '</tbody></table>' : '';
      $$('[data-revoke]').forEach((b) => b.onclick = async () => { if (!confirm('Trekke tilbake tokenet? Programmer som bruker det, mister tilgangen med en gang.')) return; await Store.tokens.revoke(b.dataset.revoke); toast('Tokenet er trukket tilbake'); loadTokens(); });
    };
    if (!IN_APP) loadTokens().catch(() => {});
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
    // Tema: de samme valgene som i sidemenyen, som er skjult på smal skjerm og med det felles toppfeltet
    const markTheme = () => $$('[data-theme-pick]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themePick === Theme.pref())));
    $$('[data-theme-pick]').forEach((b) => b.onclick = () => { Theme.set(b.dataset.themePick); markTheme(); });
    markTheme(); Theme.apply();
    $('#setlogout').onclick = () => Store.logout();
  }

  function setSidebarAvatar(stamp) {
    const me = Store.me || {}, el = $('#avatar');
    if (!el) return;
    el.replaceChildren();
    if (stamp) { const img = document.createElement('img'); img.src = `api/img/u/${encodeURIComponent(me.id)}?v=${stamp}`; img.alt = ''; el.append(img); }
    else el.textContent = initials(me.fullName || me.name);
  }

  // ---------- Pålogging ----------
  // Uten innlogging vises forsiden. «Logg inn med Google» går til /api/login: Access står foran /api/ og logger inn,
  // og Workeren sender tilbake hit. Siden man var på, huskes i sessionStorage så lenge. Testbrukerne finnes bare lokalt.
  const NEXT = 'flylogg.next';
  async function start() {
    const me = Store.me;
    // Innlogget på en annen side på domenet (js/sso.js): én tur innom /api/login, så er man inne her også, uten å
    // trykke. Uten hint, uten nett, uten tilgang eller etter ett forsøk vises forsiden som vanlig.
    const saveNext = () => { if (location.hash.startsWith('#/')) sessionStorage.setItem(NEXT, location.hash); };
    if (!me && !Store.denied && !Store.failed && window.HnSso?.tryAuto(saveNext)) return;
    if (!me) {
      $('#login').hidden = false; $('#app').hidden = true;
      $('#login-dev').hidden = !Store.local; $('#login-google').hidden = Store.local;
      $('#login-denied').hidden = !Store.denied;
      $('#login-failed').hidden = !Store.failed; $('#login-retry').onclick = () => location.reload();
      $('#login-google').onclick = saveNext;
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
    // Debrief er bare for Admin (eieren eller Admin i Konto). Lenken tas bort før menylinja nederst kopierer menyen.
    if (!me.admin) $('.side [data-nav="debrief"]')?.remove();
    $('#me-name').textContent = me.name;
    $('#me-sso').textContent = (me.club ? (me.clubShort || 'Klubben') + ' · ' : 'Ikke i klubben · ') + 'via ' + me.provider;
    setSidebarAvatar(null);
    Store.profile.get().then((p) => setSidebarAvatar(p.avatar), () => {});
    $('#logout').onclick = () => { if (mayLeave()) Store.logout(); };
    // Logg ut i den felles menyen (fellespakken, shell/v1/local.js) spør her først. Vil man bli fordi noe ikke er lagret,
    // slettes ingenting. Lytteren under er reserven når pakken ikke er lastet.
    (window.hnLeaveChecks ||= []).push(() => { if (!mayLeave()) return false; Store.prepareLogout(); return true; });
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('.hn-nav a[href$="/cdn-cgi/access/logout"]');
      if (!a) return;
      e.preventDefault();
      if (mayLeave()) Store.logout();
    });
    buildTabbar();
    $$('.theme [data-theme-set]').forEach((b) => b.onclick = () => Theme.set(b.dataset.themeSet));
    Theme.apply();
    // Grafer og 3D leser fargene når de tegnes. Logg tur og Innstillinger har ingen, og kan ha et halvferdig skjema.
    window.addEventListener('themechange', () => {
      if (/^(logg|innstillinger)$/.test(pageOf(location.hash))) return;
      const y = window.scrollY, focus = keepFocus();
      route().then(() => { window.scrollTo(0, y); focus(); });
    });
    window.addEventListener('hashchange', navigate);
    window.addEventListener('beforeunload', (e) => { if (flRunning() || (leaveGuard && leaveGuard())) e.preventDefault(); });
    route();
    checkShared();
    cleanFileSiteNames().then((n) => { if (n) { toast(`${nOf(n, 'startsted', 'startsteder')} hadde filnavnet som navn og har fått stedsnavn i stedet`); if (!/^(logg|innstillinger)$/.test(pageOf(location.hash))) route(); } }, (e) => console.warn('Startstedsnavn', e.message));
  }

  window.App = { fmtClock, num, esc };
  start();
});
