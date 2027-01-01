// Flylogg: hvem man ringer før man flyr i kontrollert luftrom (#/tarn), og kortet «Ring før du flyr» på stedssidene.
// Del av appen (js/app.js), som modul. Numrene kommer fra den felles luftromstjenesten, som leser dem fra AIP
// (/api/airspace/units og /api/airspace/contacts, src/airspace.js). Flylogg har ingen egen liste over numre: mangler et
// nummer i AIP, står det at det mangler.
import './ready.js';
import { $, esc, num, view } from './base.js';
import { LAUNCHES, loadSites } from './sites.js';
import { cleanup, pageToken } from './router.js';
import { airspaceFor, airspaceLayer, mapFullscreen, standardLayers, topoLayer } from './layers.js';

const NEAR_KM = 10; // flysteder så nær en sone regnes som «ved sonen»
const KIND = { TWR: 'tårn', AFIS: 'AFIS', APP: 'innflyging' };
const kindOf = (t) => KIND[t] || t || '';
const ask = (path, q) => fetch(`api/airspace/${path}?` + new URLSearchParams(q), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const fmtDay = (t) => (Number.isFinite(t) ? new Intl.DateTimeFormat('nb-NO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Oslo' }).format(new Date(t)) : null);
// Utgaven står som mappen hos AIP («2026-11-26-AIRAC/…»): datoen er nok for pilotene
const editionOf = (e) => (typeof e === 'string' ? (/(\d{4}-\d{2}-\d{2})/.exec(e)?.[1] || e.slice(0, 40)) : null);
const ft = (m) => num(Math.round(m / 0.3048 / 100) * 100);
const heights = (z) => (Number.isFinite(z.lo) && Number.isFinite(z.hi) ? `${z.loGnd || z.lo === 0 ? 'bakken' : num(z.lo) + ' moh'}–${num(z.hi)} m (${ft(z.hi)} ft)` : '');

// Avstand i km fra et punkt til kanten av et omriss ([[lon, lat], …]), og om punktet ligger inni
function inside(poly, lat, lon) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
}
function edgeKm(poly, lat, lon) {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180), ky = 110.57;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ax = (a[0] - lon) * kx, ay = (a[1] - lat) * ky, bx = (b[0] - lon) * kx, by = (b[1] - lat) * ky;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
/** Flystedene (hovedstarten) i eller nær sonene: [{ id, name, inside, km }], nærmeste først. */
export function sitesIn(zones, launches = LAUNCHES) {
  const seen = new Map();
  for (const s of launches) {
    if (s.lat == null || s.lon == null || !s.site) continue;
    for (const z of zones) {
      if (!Array.isArray(z.poly) || z.poly.length < 3) continue;
      const isIn = inside(z.poly, s.lat, s.lon), km = isIn ? 0 : edgeKm(z.poly, s.lat, s.lon);
      if (km > NEAR_KM) continue;
      const was = seen.get(s.site);
      if (!was || km < was.km) seen.set(s.site, { id: s.site, name: s.siteName || s.site, inside: isIn, km: Math.round(km * 10) / 10 });
    }
  }
  return [...seen.values()].sort((a, b) => a.km - b.km || a.name.localeCompare(b.name, 'nb'));
}

// AIP-numrene først. Numre som ikke står i AIP (for eksempel oppgitt til klubben), står etter med merkelappen.
const phonesHtml = (u) => (u.phones?.length
  ? u.phones.map((p, i) => `<a class="btn${i ? '' : ' primary'} tw-call" href="tel:${esc(p.tel)}" title="Fra AIP">${esc(p.text)}</a>`).join('')
  : '<span class="tw-none">Nummer mangler i AIP</span>')
  + (u.extra || []).map((p) => `<a class="btn tw-call tw-extra" href="tel:${esc(p.tel)}" title="${esc(p.label)}, står ikke i AIP">${esc(p.text)}<span class="tw-lbl">${esc(p.label)}</span></a>`).join('');
const unitName = (u) => `${esc(u.name)} ${esc(kindOf(u.type))}`;
// Én linje per sone: navn, type, klasse og høyder. Enheten uten sone sier det.
const zonesHtml = (zones) => (zones.length
  ? zones.map((z) => `<div><b>${esc(z.name)}</b> <span class="muted">${[z.typeLabel || z.type, z.cls ? `klasse ${z.cls}` : '', heights(z)].filter(Boolean).map(esc).join(' · ')}</span></div>`).join('')
  : '<span class="muted">Ingen sone koblet i AIP</span>');
const sourceLine = (r) => {
  const s = Object.values(r?.sources || {})[0];
  const ed = editionOf(s?.edition), day = fmtDay(s?.at);
  return s ? `Fra AIP${ed ? `, utgaven fra ${esc(ed)}` : ''}${day ? `, lest ${esc(day)}` : ''}.` : 'AIP er ikke lest ennå.';
};

async function pageTowers() {
  const stale = pageToken();
  loadSites();
  view.innerHTML = '<header class="page-head"><div><div class="crumbs"><a href="#/flysteder">Flysteder</a></div><h1>Tårn og AFIS</h1></div></header><section class="card"><p class="muted">Henter telefonlista …</p></section>';
  const r = await ask('units', { country: 'NO' });
  if (stale()) return;
  if (!r || r.missing) {
    view.innerHTML = '<header class="page-head"><div><div class="crumbs"><a href="#/flysteder">Flysteder</a></div><h1>Tårn og AFIS</h1></div></header><section class="card"><p>Telefonlista er ikke tilgjengelig nå. Sjekk AIP og IPPC før du flyr.</p></section>';
    return;
  }
  const units = (r.units || []).map((u) => ({ ...u, sites: sitesIn(u.zones || []) }));
  const missing = (r.missingZones || []).map((z) => ({ ...z, sites: sitesIn([z]) }));
  // Enhetene med flysteder i eller ved sonene først, så de som gjelder klubben, står øverst
  const all = [...units].sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  // Kort og tabellrad har de samme feltene i samme rekkefølge: telefon, luftrom, flysteder. Mangler et felt, står det.
  const rawQ = (u) => [u.name, kindOf(u.type), u.icao, ...u.zones.map((z) => z.name), ...u.sites.map((s) => s.name)].join(' ').toLowerCase();
  const qOf = (u) => esc(rawQ(u));
  const card = (u) => `<article class="card tw-unit" data-q="${qOf(u)}">
    <div class="tw-top"><h3>${unitName(u)}</h3><span class="muted small">${esc(u.icao || '')}</span></div>
    <dl class="tw-dl"><dt>Telefon</dt><dd class="tw-phones">${phonesHtml(u)}</dd>
      <dt>Luftrom</dt><dd>${zonesHtml(u.zones)}</dd></dl>
  </article>`;
  const row = (u) => `<tr data-q="${qOf(u)}"><td><b>${unitName(u)}</b><div class="muted small">${esc(u.icao || '')}</div></td>
    <td><div class="tw-phones">${phonesHtml(u)}</div></td><td>${zonesHtml(u.zones)}</td></tr>`;
  // Tabellen er én tabell med en rad for hver del, så kolonnene står likt i begge delene
  const table = (parts) => `<section class="card flush"><div class="hscroll"><table class="tbl small tw-table"><thead><tr><th>Enhet</th><th>Telefon</th><th>Luftrom</th></tr></thead>
    ${parts.map(([h, l]) => `<tbody>${h ? `<tr class="tw-sec"><th colspan="3">${h}</th></tr>` : ''}${l.map(row).join('') || '<tr><td colspan="3" class="muted">Ingen enheter her.</td></tr>'}</tbody>`).join('')}</table></div></section>`;
  const MODES = ['kort', 'tabell', 'kart'];
  let mode = MODES.includes(Store.LS.get('prefs', {}).towerView) ? Store.LS.get('prefs', {}).towerView : 'kort';
  const cards = (l) => (l.length ? `<div class="tw-list">${l.map(card).join('')}</div>` : '<div class="hn-empty"><p>Ingen enheter her.</p></div>');
  const src = Object.values(r.sources || {})[0], edition = editionOf(src?.edition);
  view.innerHTML = `
    <header class="page-head"><div><div class="crumbs"><a href="#/flysteder">Flysteder</a></div><h1>Tårn og AFIS</h1>
      <div class="muted">Hvem du ringer før du flyr i en kontrollsone (CTR) eller informasjonssone (TIZ)</div></div>
      <div class="seg" id="twview" role="group" aria-label="Visning">${MODES.map((m) => `<button type="button" data-v="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join('')}</div></header>
    <section class="card tw-note"><p><strong>Ring før start</strong> når du skal fly i eller nær en kontrollsone, og følg det tårnet sier. ${esc(r.contactNotice || '')}</p>
      <p class="muted small">${sourceLine(r)} ${r.stale ? 'Tjenesten svarte ikke, så dette er siste kjente liste. ' : ''}Sjekk alltid luftrom og NOTAM i <a href="https://ippc.no" target="_blank" rel="noopener">IPPC ↗</a>.</p></section>
    <div class="tw-bar"><input type="search" id="twq" class="tw-q" placeholder="Søk tårn, sone, ICAO eller flysted" aria-label="Søk tårn, sone, ICAO eller flysted">
      <span class="muted small" id="twcount" role="status"></span><span class="sp"></span>
      <button type="button" class="btn" id="twprint" title="Skriv ut eller lagre som PDF. Tar med det søket viser.">Kontaktark (PDF)</button>
      <button type="button" class="btn" id="twvcf" title="Kontaktfil for telefonen. Tar med det søket viser.">Til kontakter (vCard)</button></div>
    <div id="twunits"></div>
    ${missing.length ? `<h2 class="tw-h">Soner uten nummer i AIP</h2><section class="card"><p class="small muted">For disse sonene står det ingen enhet med telefon i AIP-utgaven vi har lest. Finn kontakten i AIP eller IPPC før du flyr der.</p>
      <ul class="tw-miss">${missing.map((z) => `<li data-q="${esc([z.name, ...z.sites.map((s) => s.name)].join(' ').toLowerCase())}"><strong>${esc(z.name)}</strong> <span class="muted small">${esc(z.typeLabel || z.type || '')}</span></li>`).join('')}</ul></section>` : ''}
    <p class="muted small">${units.length} enheter og ${missing.length} soner uten nummer.</p>`;
  const q = $('#twq');
  const term = () => q.value.trim().toLowerCase();
  const hit = (u) => !term() || rawQ(u).includes(term());
  const shown = () => all.filter(hit);
  let mapView = null;
  const filter = () => {
    const t = term();
    view.querySelectorAll('[data-q]').forEach((el) => { el.hidden = !!t && !el.dataset.q.includes(t); });
    const n = shown().length;
    $('#twcount').textContent = t ? `Viser ${n} av ${units.length}` : `${units.length} enheter`;
    $('#twprint').disabled = $('#twvcf').disabled = !n;
    mapView?.show(shown(), missing.filter((z) => !t || z.name.toLowerCase().includes(t)));
  };
  const draw = () => {
    mapView?.remove(); mapView = null;
    const parts = [['', all]];
    if (mode === 'kart') {
      $('#twunits').innerHTML = `<section class="card flush kart-card tw-mapcard"><div id="twmap" class="kmap"></div></section>
        <p class="muted small"><span class="kl tw-kl-u" aria-hidden="true"></span> Sone med tårn eller AFIS, trykk for nummeret · <span class="kl tw-kl-m" aria-hidden="true"></span> Sone uten nummer i AIP.
        Enheter uten sone i AIP står i Kort og Tabell.</p>`;
      mapView = towersMap($('#twmap'), $('.tw-mapcard'));
    } else {
      $('#twunits').innerHTML = mode === 'tabell' ? table(parts)
        : cards(all);
    }
    view.querySelectorAll('#twview button').forEach((b) => { const on = b.dataset.v === mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    filter();
  };
  cleanup.push(() => { mapView?.remove(); mapView = null; });
  $('#twview').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.v === mode) return;
    mode = b.dataset.v;
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), towerView: mode });
    draw();
  };
  q.oninput = filter;
  // Kontaktarket: en enkel tabell som bare vises på utskriften, med AIP-utgaven og datoen arket ble laget
  $('#twprint').onclick = () => {
    const l = shown();
    document.getElementById('twsheet')?.remove();
    const sheet = document.createElement('section');
    sheet.id = 'twsheet';
    sheet.className = 'tw-sheet';
    sheet.innerHTML = `<h1>Tårn og AFIS</h1><p>${sourceLine(r)} Laget ${esc(fmtDay(Date.now()))}${term() ? `, søk «${esc(q.value.trim())}»` : ''}. Sjekk AIP og NOTAM før du flyr: numrene kan endres.</p>
      <table><thead><tr><th>Enhet</th><th>Telefon</th><th>Luftrom</th></tr></thead><tbody>${l.map((u) => `<tr><td><b>${unitName(u)}</b><br>${esc(u.icao || '')}</td>
        <td>${[...(u.phones || []).map((p) => esc(p.text)), ...(u.extra || []).map((p) => `${esc(p.text)} (${esc(p.label)})`)].join('<br>') || 'Nummer mangler i AIP'}</td>
        <td>${u.zones.map((z) => `${esc(z.name)}${z.cls ? ` (${esc(z.cls)})` : ''} ${esc(heights(z))}`).join('<br>') || '–'}</td></tr>`).join('')}</tbody></table>`;
    // Arket står rett under body, så resten av siden kan tas helt bort på utskriften
    document.body.append(sheet);
    document.body.classList.add('tw-printing');
    const done = () => { document.body.classList.remove('tw-printing'); sheet.remove(); removeEventListener('afterprint', done); };
    addEventListener('afterprint', done);
    window.print();
  };
  $('#twvcf').onclick = () => {
    const blob = new Blob([vcards(shown(), edition)], { type: 'text/vcard;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tarn-og-afis${term() ? '-' + slug(term()) : ''}${edition ? '-' + edition : ''}.vcf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  draw();
}

const lim = (m, gnd) => (Number.isFinite(m) ? { m, gnd: !!gnd || m === 0 } : null);
// Kartet: sonene til hver enhet med nummeret i et kort, og sonene uten nummer stiplet. Følger søket.
function towersMap(el, box) {
  const map = L.map(el, { zoomControl: true });
  const units = L.layerGroup().addTo(map), miss = L.layerGroup().addTo(map);
  standardLayers(map, { overlays: { 'Med nummer': units, 'Uten nummer': miss }, airspace: false });
  mapFullscreen(el, map, box);
  map.setView([65, 14], 5);
  const ll = (poly) => poly.map(([lon, lat]) => [lat, lon]);
  const pop = (u) => `<div class="kpop tw-pop"><b>${unitName(u)}</b> <span class="muted small">${esc(u.icao || '')}</span>
    <div class="tw-phones">${phonesHtml(u)}</div><div class="small">${zonesHtml(u.zones)}</div></div>`;
  // Merkelappene vises først når kartet er zoomet inn nok til at de ikke dekker hverandre
  const near = () => el.classList.toggle('tw-far', map.getZoom() < 8);
  map.on('zoomend', near); near();
  let first = true;
  return {
    show(list, missing) {
      units.clearLayers(); miss.clearLayers();
      const pts = [];
      for (const u of list) for (const z of u.zones) {
        if (!Array.isArray(z.poly) || z.poly.length < 3) continue;
        const p = ll(z.poly); pts.push(...p);
        L.polygon(p, { color: '#2E7D5B', weight: 2, fillOpacity: 0.12 }).bindTooltip(zoneLabel(z.name, z.cls, lim(z.lo, z.loGnd), lim(z.hi, z.hiGnd)), { permanent: true, direction: 'center', className: 'tw-zlabel' })
          .bindPopup(pop(u), { className: 'kpopw', autoPanPadding: [20, 20] }).addTo(units);
      }
      for (const z of missing) {
        if (!Array.isArray(z.poly) || z.poly.length < 3) continue;
        const p = ll(z.poly); pts.push(...p);
        L.polygon(p, { color: '#B7791F', weight: 2, dashArray: '6 5', fillOpacity: 0.06 }).bindTooltip(zoneLabel(z.name, z.cls, lim(z.lo, z.loGnd), lim(z.hi, z.hiGnd)), { permanent: true, direction: 'center', className: 'tw-zlabel' })
          .bindPopup(`<div class="kpop"><b>${esc(z.name)}</b><div class="tw-none">Nummer mangler i AIP</div><div class="muted small">Finn kontakten i AIP eller IPPC.</div></div>`, { className: 'kpopw' }).addTo(miss);
      }
      if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [25, 25], maxZoom: 10, animate: !first });
      first = false;
    },
    remove() { map.remove(); },
  };
}

// Filnavnet bare med a–z, tall og bindestrek
const slug = (t) => t.replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
// Kontaktfil (vCard 3.0) med ett kort per enhet. Utgaven står i notatet, siden numrene kan endres.
const vesc = (t) => String(t ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
function vcards(list, edition) {
  return list.map((u, i) => {
    const name = `${u.name} ${kindOf(u.type)}`;
    const note = [`${u.icao || ''} ${u.zones.map((z) => z.name).join(', ')}`.trim(), `Fra AIP${edition ? `, utgaven fra ${edition}` : ''}. Sjekk AIP og NOTAM før du flyr.`].filter(Boolean).join('\n');
    return ['BEGIN:VCARD', 'VERSION:3.0', `FN:${vesc(name)}`, `N:;${vesc(name)};;;`, 'ORG:Tårn og AFIS', 'CATEGORIES:Tårn og AFIS',
      ...(u.phones || []).map((p) => `TEL;TYPE=WORK,VOICE:${vesc(p.tel)}`),
      ...(u.extra || []).map((p, j) => `item${i}x${j}.TEL:${vesc(p.tel)}\r\nitem${i}x${j}.X-ABLabel:${vesc(p.label)}`),
      `NOTE:${vesc(note)}`, 'END:VCARD'].join('\r\n');
  }).join('\r\n') + '\r\n';
}

// Kortet på stedssiden: hvem man ringer, øverst i klartekst, og et lite kart med starten og sonene rundt.
// Mangler nummeret, står det.
async function siteContacts(m, stale) {
  if (m?.lat == null || m?.lon == null) return;
  const r = await ask('contacts', { lat: m.lat, lon: m.lon, km: NEAR_KM });
  const el = $('#sttwr');
  if (stale() || !el || !r || r.missing) return;
  const list = r.contacts || [];
  const known = r.coverage === 'full';
  if (!list.length && !known) return;
  const unitLine = (c) => (c.unit ? `${esc(c.unit.name)} ${esc(kindOf(c.unit.type))}` : 'Ingen enhet i AIP');
  const row = (c) => `<li class="tw-row"><div><strong>${esc(c.zone.name)}</strong> <span class="muted small">${c.inside ? 'starten ligger i sonen' : `${num(c.km, 1)} km fra starten`}${c.zone.cls ? ` · klasse ${esc(c.zone.cls)}` : ''}${heights(c.zone) ? ` · ${esc(heights(c.zone))}` : ''}</span>
      <div class="small">${unitLine(c)}</div></div>
    <div class="tw-phones">${c.unit ? phonesHtml(c.unit) : '<span class="tw-none">Nummer mangler i AIP</span>'}</div></li>`;
  // Det viktigste først: ligger starten i en sone, hvem ringer du. Ellers den nærmeste.
  const inside = list.filter((c) => c.inside), first = inside[0] || list[0];
  const lead = !first ? `Ingen kontrollsone eller TIZ innen ${NEAR_KM} km fra starten.`
    : first.inside ? `Starten ligger i <b>${esc(first.zone.name)}</b>${inside.length > 1 ? ` og ${inside.length - 1} sone${inside.length > 2 ? 'r' : ''} til` : ''}. ${first.unit ? `Ring <b>${unitLine(first)}</b> før start.` : '<span class="tw-none">Nummeret mangler i AIP.</span>'}`
      : `Starten ligger utenfor sonene. Nærmeste er <b>${esc(first.zone.name)}</b>, ${num(first.km, 1)} km unna: ring ${first.unit ? `<b>${unitLine(first)}</b>` : 'tårnet'} før du flyr inn i den.`;
  el.innerHTML = `<section class="card tw-site"><div class="card-head flushhead"><h2>Ring før du flyr</h2><span class="sp"></span><a class="small" href="#/tarn">Alle tårn →</a></div>
    <p class="tw-lead${first?.inside ? ' in' : ''}">${lead}</p>
    ${list.length ? `<div class="tw-sitegrid"><ul class="tw-rows">${list.map(row).join('')}</ul><div id="sttwmap" class="tw-sitemap" role="img" aria-label="Kart over starten og sonene rundt"></div></div>` : ''}
    <p class="muted small">${sourceLine(r)} ${esc(r.contactNotice || '')} Trykk på en sone på kartet for nummeret.</p></section>`;
  if (list.length) siteZoneMap($('#sttwmap'), m, list, stale);
}

// Det lille kartet på stedssiden: starten og sonene fra kortet, tegnet med luftromslaget (trykk gir nummeret)
async function siteZoneMap(el, m, list, stale) {
  const map = L.map(el, { zoomControl: true, attributionControl: true });
  cleanup.push(() => map.remove());
  topoLayer().addTo(map);
  map.setView([m.lat, m.lon], 10);
  L.circleMarker([m.lat, m.lon], { radius: 7, color: '#12354A', weight: 2, fillColor: '#fff', fillOpacity: 1 }).bindTooltip('Starten').addTo(map);
  const pad = NEAR_KM / 100;
  const fs = await airspaceFor([m.lat - pad, m.lon - pad * 2, m.lat + pad, m.lon + pad * 2]);
  if (stale() || !el.isConnected) return;
  const names = new Set(list.map((c) => words(c.zone.name)));
  const mine = fs.filter((ft) => names.has(words(ft.properties.name)));
  if (!mine.length) return;
  const layer = airspaceLayer(mine).addTo(map);
  // Grensene med navn, klasse og høyder står fast på hver sone
  layer.eachLayer((l) => { const q = l.feature.properties; l.unbindTooltip().bindTooltip(zoneLabel(q.name, q.class, q.lo, q.hi), { permanent: true, direction: 'center', className: 'tw-zlabel' }); });
  map.fitBounds(layer.getBounds().extend([m.lat, m.lon]), { padding: [12, 12], maxZoom: 11, animate: false });
}
// Merkelappen på en sone: navnet, og klasse og høyder på linja under. lo/hi er { m, gnd }.
const hTxt = (h) => (h.gnd && !h.m ? 'bakken' : `${num(Math.round(h.m / 10) * 10)} m${h.gnd ? ' o. bakken' : ''}`);
const zoneLabel = (name, cls, lo, hi) => `<b>${esc(name)}</b><br>${cls ? `klasse ${esc(cls)} · ` : ''}${lo && hi ? `${hTxt(lo)}–${hTxt(hi)}` : ''}`;
const words = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9æøå]+/g, ' ').trim();

// Kortet når man trykker på en kontrollsone eller TIZ i luftromslaget på kartene (layers.js): tårnet og numrene for
// sonen der man trykket. Hentes først ved trykket.
async function zoneContactHtml(props, lat, lon) {
  const r = await ask('contacts', { lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4, km: 0 });
  const w = words(props.name);
  const c = (r?.contacts || []).find((x) => words(x.zone.name) === w) || (r?.contacts || []).find((x) => x.zone.type === props.type);
  const head = `<b>${esc(props.name)}</b><div class="muted small">${esc(props.label || '')}</div>`;
  if (!r || r.missing) return `<div class="kpop tw-pop">${head}<div class="small">Telefonlista svarer ikke nå. Sjekk AIP.</div></div>`;
  return `<div class="kpop tw-pop">${head}${c?.unit ? `<div><b>${esc(c.unit.name)} ${esc(kindOf(c.unit.type))}</b></div><div class="tw-phones">${phonesHtml(c.unit)}</div>`
    : '<div class="tw-none">Nummer mangler i AIP</div>'}<a class="small" href="#/tarn">Alle tårn og AFIS →</a></div>`;
}

export { pageTowers, siteContacts, zoneContactHtml };
