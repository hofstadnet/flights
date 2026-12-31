// Flylogg: Turer med klubbturene (#/turer?vis=klubb eller ?vis=alle). Standard er Mine, som er loggboka (pageFlights i
// js/app/flights.js). Klubb viser klubbturene fra kilden for ett år, de nyeste først, og Alle de samme sammen med turene
// i Flylogg du kan se. Klubbturene hentes for året med datoindeksen (GET /api/ext/flights?from=&to=), høyst CLUB_LIMIT.
// Bare for den som ser klubbturene (eieren og de med rettigheten i Konto).
import './ready.js';
import { $, $$, esc, fmtClock, fmtDate, fmtDur, num, view } from './base.js';
import { pageToken } from './router.js';
import { catBadge, flightKm, hasExtPilots, isMine, myFlights, pilotHrefOf, sortFlights, tripLink } from './common.js';
import { pilotName } from './club.js';
import { EXT_CLS, extDate } from './source.js';
import { siteName, startLabel } from './sites.js';

export const WHO = [['alle', 'Alle'], ['klubb', 'Klubb'], ['mine', 'Mine']];
const CLUB_LIMIT = 5000, PAGE = 100;
/** Valget Alle / Klubb / Mine fra adressen (?vis=), standard Mine. */
export const visOf = () => { const v = new URLSearchParams(location.hash.split('?')[1] || '').get('vis'); return WHO.some(([k]) => k === v) ? v : 'mine'; };
export const canClub = () => !!Store.me?.owner || !!Store.me?.extRead;
const hashOf = (vis, year) => { const q = new URLSearchParams(); if (vis !== 'mine') q.set('vis', vis); if (year && vis !== 'mine') q.set('ar', year); return '#/turer' + (q.size ? '?' + q : ''); };
/** Knappene Alle / Klubb / Mine for Turer, som HTML. Klubb er skjult for den som ikke ser klubbturene. */
export const whoSeg = (vis) => `<div class="seg" id="tvis" role="group" aria-label="Hvem sine turer">${WHO.map(([k, t]) => `<button type="button" data-tv="${k}" class="${k === vis ? 'on' : ''}" aria-pressed="${k === vis}"${k === 'klubb' && !canClub() && vis !== 'klubb' ? ' hidden' : ''}>${t}</button>`).join('')}</div>`;
/** Kobler knappene til adressen. year: året som er valgt, så det følger med. */
export function bindWho(year = '') {
  $$('#tvis [data-tv]').forEach((b) => b.onclick = () => { location.hash = hashOf(b.dataset.tv, year); });
  const kb = $('#tvis [data-tv="klubb"]');
  if (kb?.hidden) Store.ext.clubs().then((c) => { if (hasExtPilots(c)) kb.hidden = false; }).catch(() => {});
}

export async function pageClubTrips(vis) {
  const stale = pageToken();
  const now = new Date().getFullYear(), q = new URLSearchParams(location.hash.split('?')[1] || '');
  // Året fra adressen som tall, så ingen tekst fra adressen havner i siden
  const asked = Math.trunc(Number(q.get('ar'))), year = String(asked >= 1997 && asked <= now ? asked : now);
  const years = Array.from({ length: now - 1996 }, (_, i) => String(now - i));
  view.innerHTML = `<header class="page-head"><h1>Turer</h1><span class="sp"></span>${whoSeg(vis)}
      <select id="tyear" aria-label="År">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select></header>
    <section class="card flush" id="tlist" aria-live="polite"><p class="muted pad">Henter turene i ${year} …</p></section>`;
  bindWho(year);
  $('#tyear').onchange = (e) => { location.hash = hashOf(vis, e.target.value); };
  const [own, club] = await Promise.all([vis === 'alle' ? myFlights() : Promise.resolve([]),
    Store.ext.flights({ from: year + '-01-01', to: year + '-12-31', limit: String(CLUB_LIMIT) }).catch((e) => ({ failed: e }))]);
  if (stale()) return;
  const mineInYear = sortFlights(own.filter((f) => f.date.startsWith(year + '-')));
  // Egne turer som også er hentet som klubbtur, står bare én gang (som tur i Flylogg)
  const known = new Set(mineInYear.map((f) => String(f.extRef?.tripId || '')).filter(Boolean));
  const ext = (club.flights || []).filter((f) => !known.has(String(f.tripId)));
  const rows = [
    ...mineInYear.map((f) => ({ date: f.date, time: f.start ? fmtClock(f.start) : '', mine: isMine(f), href: '#/tur/' + f.id, dateText: fmtDate(f.date),
      pilot: pilotName(f), pilotHref: pilotHrefOf(f), site: f.siteId ? siteName(f.siteId) : f.launchName || '', cls: catBadge(f.category), km: flightKm(f), sec: f.duration })),
    ...ext.map((f) => ({ date: f.date, time: /^\d{1,2}:\d{2}$/.test(f.time || '') ? f.time : '', mine: false, href: '#/tur/x-' + f.tripId, dateText: extDate(f.date),
      pilot: f.pilot || 'Ukjent', pilotHref: /^fl-\d{1,9}$/.test(f.pilotId || '') ? '#/klubbpiloter/' + f.pilotId : '', site: startLabel(f.takeoff || ''),
      cls: esc(EXT_CLS[f.cls] || ''), km: +f.distanceKm || 0, sec: +f.durationSec || 0 })),
  ].sort((a, b) => (a.date === b.date ? (a.time < b.time ? 1 : -1) : a.date < b.date ? 1 : -1));
  let shown = PAGE;
  const draw = () => {
    const box = $('#tlist'); if (!box) return;
    const note = club.failed ? '<p class="bad pad">Klubbturene kunne ikke hentes nå. Prøv igjen om litt.</p>'
      : club.limited ? `<p class="muted small pad">Viser de ${num(CLUB_LIMIT)} nyeste klubbturene i ${year}.</p>` : '';
    box.innerHTML = note + (rows.length ? `<div class="hscroll"><table class="tbl small rows"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th><th>Klasse</th><th class="r">km</th><th class="r">Tid</th></tr></thead><tbody>
      ${rows.slice(0, shown).map((r) => `<tr class="${r.mine ? 'mine' : ''}" data-href="${esc(r.href)}"><td class="nowrap">${tripLink(r.href.replace('#/tur/', ''), esc(r.dateText))}${r.time ? ` <span class="muted">${esc(r.time)}</span>` : ''}</td>
        <td data-m="a">${r.pilotHref ? `<a href="${esc(r.pilotHref)}">${esc(r.pilot)}</a>` : esc(r.pilot)}</td><td>${esc(r.site)}</td><td>${r.cls}</td>
        <td class="r" data-m="b" data-u="km">${r.km ? num(r.km, 1) : ''}</td><td class="r" data-m="end">${r.sec ? fmtDur(r.sec) : ''}</td></tr>`).join('')}</tbody></table></div>
      ${rows.length > shown ? `<p class="pad"><button type="button" class="btn sm" id="tmore">Vis flere (${num(Math.min(PAGE, rows.length - shown))} til)</button> <span class="muted small">${num(shown)} av ${num(rows.length)}</span></p>` : ''}`
      : club.failed ? '' : `<p class="muted pad">Ingen turer i ${year}.</p>`);
    const more = $('#tmore'); if (more) more.onclick = () => { shown += PAGE; draw(); };
  };
  draw();
}
