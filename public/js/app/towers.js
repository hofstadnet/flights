// Flylogg: hvem man ringer før man flyr i kontrollert luftrom (#/tarn), og kortet «Ring før du flyr» på stedssidene.
// Del av appen (js/app.js), som modul. Numrene kommer fra den felles luftromstjenesten, som leser dem fra AIP
// (/api/airspace/units og /api/airspace/contacts, src/airspace.js). Flylogg har ingen egen liste over numre: mangler et
// nummer i AIP, står det at det mangler.
import './ready.js';
import { $, esc, num, view } from './base.js';
import { LAUNCHES, loadSites } from './sites.js';
import { pageToken } from './router.js';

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
const sitesHtml = (sites) => (sites.length
  ? sites.map((s) => `<a href="#/flysted/${encodeURIComponent(s.id)}?fane=info">${esc(s.name)}</a>${s.inside ? '' : ` <span class="muted">${num(s.km, 1)} km utenfor</span>`}`).join(' · ')
  : `<span class="muted">Ingen innen ${NEAR_KM} km</span>`);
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
  const ours = units.filter((u) => u.sites.length).sort((a, b) => b.sites.length - a.sites.length || a.name.localeCompare(b.name, 'nb'));
  const rest = units.filter((u) => !u.sites.length);
  // Kort og tabellrad har de samme feltene i samme rekkefølge: telefon, luftrom, flysteder. Mangler et felt, står det.
  const qOf = (u) => esc([u.name, u.icao, ...u.zones.map((z) => z.name), ...u.sites.map((s) => s.name)].join(' ').toLowerCase());
  const card = (u) => `<article class="card tw-unit" data-q="${qOf(u)}">
    <div class="tw-top"><h3>${unitName(u)}</h3><span class="muted small">${esc(u.icao || '')}</span></div>
    <dl class="tw-dl"><dt>Telefon</dt><dd class="tw-phones">${phonesHtml(u)}</dd>
      <dt>Luftrom</dt><dd>${zonesHtml(u.zones)}</dd>
      <dt>Flysteder</dt><dd class="tw-sites">${sitesHtml(u.sites)}</dd></dl>
  </article>`;
  const row = (u) => `<tr data-q="${qOf(u)}"><td><b>${unitName(u)}</b><div class="muted small">${esc(u.icao || '')}</div></td>
    <td><div class="tw-phones">${phonesHtml(u)}</div></td><td>${zonesHtml(u.zones)}</td><td class="tw-sites">${sitesHtml(u.sites)}</td></tr>`;
  // Tabellen er én tabell med en rad for hver del, så kolonnene står likt i begge delene
  const table = (parts) => `<section class="card flush"><div class="hscroll"><table class="tbl small tw-table"><thead><tr><th>Enhet</th><th>Telefon</th><th>Luftrom</th><th>Flysteder</th></tr></thead>
    ${parts.map(([h, l]) => `<tbody>${h ? `<tr class="tw-sec"><th colspan="4">${h}</th></tr>` : ''}${l.map(row).join('') || '<tr><td colspan="4" class="muted">Ingen enheter her.</td></tr>'}</tbody>`).join('')}</table></div></section>`;
  let mode = Store.LS.get('prefs', {}).towerView === 'tabell' ? 'tabell' : 'kort';
  const cards = (l) => (l.length ? `<div class="tw-list">${l.map(card).join('')}</div>` : '<div class="hn-empty"><p>Ingen enheter her.</p></div>');
  view.innerHTML = `
    <header class="page-head"><div><div class="crumbs"><a href="#/flysteder">Flysteder</a></div><h1>Tårn og AFIS</h1>
      <div class="muted">Hvem du ringer før du flyr i en kontrollsone (CTR) eller informasjonssone (TIZ)</div></div>
      <div class="tw-tools"><input type="search" id="twq" placeholder="Søk tårn, sone eller flysted" aria-label="Søk tårn, sone eller flysted">
      <div class="seg" id="twview" role="group" aria-label="Visning"><button type="button" data-v="kort">Kort</button><button type="button" data-v="tabell">Tabell</button></div></div></header>
    <section class="card tw-note"><p><strong>Ring før start</strong> når du skal fly i eller nær en kontrollsone, og følg det tårnet sier. ${esc(r.contactNotice || '')}</p>
      <p class="muted small">${sourceLine(r)} ${r.stale ? 'Tjenesten svarte ikke, så dette er siste kjente liste. ' : ''}Sjekk alltid luftrom og NOTAM i <a href="https://ippc.no" target="_blank" rel="noopener">IPPC ↗</a>.</p></section>
    <div id="twunits"></div>
    ${missing.length ? `<h2 class="tw-h">Soner uten nummer i AIP</h2><section class="card"><p class="small muted">For disse sonene står det ingen enhet med telefon i AIP-utgaven vi har lest. Finn kontakten i AIP eller IPPC før du flyr der.</p>
      <ul class="tw-miss">${missing.map((z) => `<li data-q="${esc([z.name, ...z.sites.map((s) => s.name)].join(' ').toLowerCase())}"><strong>${esc(z.name)}</strong> <span class="muted small">${esc(z.typeLabel || z.type || '')}</span>${z.sites.length ? ` · ${z.sites.map((s) => `<a href="#/flysted/${encodeURIComponent(s.id)}?fane=info">${esc(s.name)}</a>`).join(', ')}` : ''}</li>`).join('')}</ul></section>` : ''}
    <p class="muted small">${units.length} enheter og ${missing.length} soner uten nummer.</p>`;
  const q = $('#twq');
  const filter = () => {
    const t = q.value.trim().toLowerCase();
    view.querySelectorAll('[data-q]').forEach((el) => { el.hidden = !!t && !el.dataset.q.includes(t); });
  };
  const draw = () => {
    const parts = ours.length ? [['Ved flystedene', ours], ['Alle andre', rest]] : [['', rest]];
    $('#twunits').innerHTML = mode === 'tabell' ? table(parts)
      : parts.map(([h, l]) => `<h2 class="tw-h">${h || 'Alle'}</h2>${cards(l)}`).join('');
    view.querySelectorAll('#twview button').forEach((b) => { const on = b.dataset.v === mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    filter();
  };
  $('#twview').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.v === mode) return;
    mode = b.dataset.v;
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), towerView: mode });
    draw();
  };
  q.oninput = filter;
  draw();
}

// Kortet på stedssiden: sonene ved starten og hvem man ringer. Mangler nummeret, står det.
async function siteContacts(m, stale) {
  if (m?.lat == null || m?.lon == null) return;
  const r = await ask('contacts', { lat: m.lat, lon: m.lon, km: NEAR_KM });
  const el = $('#sttwr');
  if (stale() || !el || !r || r.missing) return;
  const list = r.contacts || [];
  const known = r.coverage === 'full';
  if (!list.length && !known) return;
  const row = (c) => `<li class="tw-row"><div><strong>${esc(c.zone.name)}</strong> <span class="muted small">${c.inside ? 'starten ligger i sonen' : `${num(c.km, 1)} km fra starten`}${c.zone.cls ? ` · klasse ${esc(c.zone.cls)}` : ''}</span>
      <div class="small">${c.unit ? `${esc(c.unit.name)} ${esc(kindOf(c.unit.type))}` : 'Ingen enhet i AIP'}</div></div>
    <div class="tw-phones">${c.unit ? phonesHtml(c.unit) : '<span class="tw-none">Nummer mangler i AIP</span>'}</div></li>`;
  el.innerHTML = `<section class="card tw-site"><div class="card-head flushhead"><h2>Ring før du flyr</h2><span class="sp"></span><a class="small" href="#/tarn">Alle tårn →</a></div>
    ${list.length ? `<ul class="tw-rows">${list.map(row).join('')}</ul>` : `<p>Ingen kontrollsone eller TIZ innen ${NEAR_KM} km fra starten.</p>`}
    <p class="muted small">${sourceLine(r)} ${esc(r.contactNotice || '')}</p></section>`;
}

export { pageTowers, siteContacts };
