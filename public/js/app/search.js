// Flylogg: Søk og sidene for flysteder og starter.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, $$, MONTHS, esc, fmtClock, fmtDate, fmtDur, hours, kpi, nOf, num, toast, view } from './base.js';
import { LANDINGS, LAUNCHES, SITE_IDS, START_NAMES, loadSites, siteMain, siteName, startArea, startLabel } from './sites.js';
import { mapFullscreen, standardLayers } from './layers.js';
import { EXT_NAME, IN_APP, WX_BASE, WX_TGT, wxStationHref } from './links.js';
import { cleanup, pageToken, route } from './router.js';
import { catBadge, flightKm, hasExtPilots, hikeBadge, isMine, osloDate, pilotHrefOf, press, sortFlights, tripLink } from './common.js';
import { pilotKey, pilotName } from './club.js';
import { lookupRegions, regionOf } from './takeoffs.js';
import { WIND_DIRS, WIND_NO, windText } from './pgapp.js';
import { EXT_CLS, extDate, flCountry, flSiteMap, flStartUrl, noTags } from './source.js';
import { siteContacts } from './towers.js';

// ---------- Søk: piloter og flysteder på ett sted (#/sok?q=) ----------
// Brukerne som viser statistikken sin for deg, flystedene du kjenner, og (når du har hentet dem) klubbpilotene og
// startstedene hos kilden. Listene hentes første gang du skriver, og søket skjer her i nettleseren.
async function pageSearch() {
  const stale = pageToken();
  const q0 = new URLSearchParams(location.hash.split('?')[1] || '').get('q') || '';
  view.innerHTML = `<header class="page-head"><div><h1>Søk</h1><div class="muted">Piloter og flysteder</div></div></header>
    <p><input type="search" id="sq" placeholder="Navn på pilot eller flysted" aria-label="Søk etter pilot eller flysted" autocomplete="off" value="${esc(q0)}"></p>
    ${Store.me?.ask ? askBox() : ''}
    <div id="sres" class="sres" aria-live="polite"></div>`;
  if (Store.me?.ask) bindAsk();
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
    if (v.length < 2) { $('#sres').innerHTML = Store.me?.ask && !raw ? '' : '<p class="muted">Skriv minst to bokstaver.</p>'; return; }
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
      <h1>${esc(name)}${areaHtml}</h1>${rawHtml}<div class="muted">${place ? `${num(place.starts.length)} ${place.starts.length === 1 ? 'start' : 'starter'} hos ${EXT_NAME}` : `Startsted hos ${EXT_NAME}, ikke koblet til et flysted i Flylogg`}. ${Store.me?.extRead ? 'Klubbturene er hentet av eieren.' : 'Klubbturene er bare synlige for deg og de som har fått dem i Konto.'}</div></div>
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
    <header class="page-head st-head" id="sthead"><div class="st-head-text"><div class="crumbs"><a href="#/flysteder">Flysteder</a>${g ? ` · ${esc(g.country)}${g.county ? ' · ' + esc(g.county) : ''}${g.muni ? ' · ' + esc(g.muni) : ''}` : ''}</div>
      <h1>${esc(m.siteName)}${Places.area(place)}</h1><div class="muted" id="stsub">${m.ele != null ? num(m.ele) + ' moh' : ''}${m.custom ? (m.ele != null ? ' · ' : '') + esc(m.source || 'eget sted') : ''}${windText(m.wind)}</div></div><div id="strose" class="st-head-rose"></div></header>
    <div class="st-bar"><div class="seg st-tabs" id="sttabs" role="tablist" aria-label="Visning"><button role="tab" data-tab="info">Info</button><button role="tab" data-tab="stat">Statistikk</button></div>
      <nav class="st-jump" id="stjump" aria-label="Gå til på siden" hidden></nav>
      <div class="st-pick" id="stpick" hidden><div class="seg" id="stf" role="group" aria-label="Hvem sine turer"><button class="on" data-f="" aria-pressed="true" title="Dine, de andre har delt med deg, og klubbturene">Alle</button><button data-f="klubb" aria-pressed="false" hidden>Klubb</button><button data-f="mine" aria-pressed="false">Mine</button></div>
      <select id="styr" aria-label="År"><option value="">Alle år</option></select></div></div>
    <div id="st-info" role="tabpanel">
    <div id="stlead"></div>
    <div id="stnew"></div>
    <div id="stnow"></div>
    <div id="stfit"></div>
    <div class="st-two"><div id="sthaz"></div><div id="stair"></div></div>
    <div id="sttwr"></div>
    <section class="card flush st-mapcard" id="stmapcard"><div id="stmap" class="cmap st-bigmap"></div><div id="stlegend" class="st-legend"></div></section>
    <div class="st-two"><div id="ststart"></div><div id="staccess"></div></div>
    <div id="stphotos"></div>
    <div id="stfl"></div>
    <div id="stsum"></div>
    ${Places.sourceCard(place, EXT_NAME)}
    <p class="muted small" id="stmeta"></p>
    </div>
    <div id="st-stat" role="tabpanel" hidden>
    <div id="stdirs"></div>
    <section class="kpis" id="stkpis"></section>
    <section class="card" id="strec" hidden></section>
    <div class="grid2">
      <section class="card"><h2>Turer per år</h2><div id="styears"></div></section>
      <section class="card"><h2 id="stmonthsh">Turer per måned</h2><div id="stmonths"></div></section>
    </div>
    <div id="stxanchor"></div>
    <section class="card flush"><div class="card-head pad"><h2 id="strowsh">Alle turer herfra</h2><span class="sp"></span>
        ${mine.filter((f) => f.track && !f.ext).length >= 2 ? `<a class="btn sm" id="stcmp" href="${esc('#/sammenlign?sted=' + encodeURIComponent(id))}" title="Dine turer herfra i samme kart og graf">Sammenlign mine</a>` : ''}
        </div>
      <div class="hscroll" id="strows"></div>
      <p class="muted small pad" id="stnote">Dine turer og turene andre har delt med deg.</p></section>
    </div>`;
  // Statistikken og lista teller alle turene herfra: dine, de andre har delt med deg, og klubbturene fra startstedene
  // hos kilden som er koblet til flystedet (når du har hentet klubbpiloter). Klubbturene kommer etter, så siden tegnes
  // først med turene i Flylogg. En klubbtur som også er en tur i Flylogg (samme tur-ID hos kilden), telles én gang.
  // Året på Statistikk (?ar=2025, tomt = alle år). Tallene, grafene, lista og klubbsporene følger det. Info viser alltid alle år.
  // Hvem sine turer (?vis=mine eller ?vis=klubb, tomt = alle) styrer også alt på Statistikk.
  const hq = new URLSearchParams(location.hash.split('?')[1] || '');
  let all = l, filt = ['mine', 'klubb'].includes(hq.get('vis')) ? hq.get('vis') : '', shown = 100, year = (hq.get('ar') || '').match(/^(19|20)\d{2}$/)?.[0] || '';
  const pick = (f) => (filt === 'mine' ? isMine(f) : filt === 'klubb' ? !!f.ext : true);
  const inYear = (f) => (!year || f.date.startsWith(year + '-')) && pick(f);
  const when = (f) => (f.ext ? (f.time || '') : f.start ? fmtClock(f.start) : '');
  const dateOf = (f) => (f.ext ? extDate(f.date) : fmtDate(f.date));
  // Hvor mange andre som var i lufta herfra samtidig: turer samme dag der tida fra start til landing overlapper.
  // Turer uten klokkeslett telles ikke (manuelle turer trenger ikke klokkeslett).
  const together = (list) => {
    const span = (f) => { const c = /^(\d{1,2})[:.](\d{2})/.exec(when(f)); if (!c) return null; const a = +c[1] * 60 + +c[2]; return [a, a + Math.max(1, (f.duration || 0) / 60)]; };
    const byDay = new Map(), out = new Map();
    for (const f of list) { const sp = span(f); if (!sp) continue; if (!byDay.has(f.date)) byDay.set(f.date, []); byDay.get(f.date).push([f, sp]); }
    for (const day of byDay.values()) for (const [f, [a, b]] of day) out.set(f, day.filter(([g, [c, d]]) => g !== f && c < b && a < d).length);
    return out;
  };
  const rowsHtml = (list) => { const tog = together(all); return '<table class="tbl small"><thead><tr><th>Dato</th><th>Pilot</th><th>Type</th><th class="r">Tid</th><th class="r">km</th><th class="r">Maks høyde</th><th class="r" title="Andre i lufta herfra samtidig">Samtidig</th></tr></thead><tbody>' + list.slice(0, shown).map((f) => `<tr data-href="#/tur/${f.id}" class="${isMine(f) ? 'mine' : ''}"><td class="nowrap">${tripLink(f.id, dateOf(f) + (when(f) ? ' ' + esc(when(f)) : ''))}</td>
      <td>${f.ext && pilotHrefOf(f) ? `<a href="${pilotHrefOf(f)}">${esc(pilotName(f))}</a>` : esc(pilotName(f))}${f.ext && f.club ? ` <span class="muted small">${esc(f.club)}</span>` : ''}</td><td>${f.category ? catBadge(f.category) : ''}${hikeBadge(f)} ${esc(f.stats?.score?.type || '')}</td><td class="r">${f.duration ? fmtDur(f.duration) : ''}</td>
      <td class="r">${flightKm(f) ? num(flightKm(f), 1) : ''}</td><td class="r">${f.stats?.maxAlt ? num(f.stats.maxAlt) + ' m' : ''}</td>
      <td class="r">${tog.get(f) ? `<a href="#/dag/${esc(f.date)}/${encodeURIComponent(id)}" title="${esc(nOf(tog.get(f), 'annen', 'andre'))} i lufta herfra samtidig. Vis dagen">+${num(tog.get(f))}</a>` : ''}</td></tr>`).join('') + (list.length ? '' : '<tr><td colspan="7" class="muted">Ingen turer herfra ennå.</td></tr>') + '</tbody></table>'
    + (list.length > shown ? `<p class="pad2"><button class="btn sm" id="stmore">Vis alle ${num(list.length)}</button></p>` : ''); };
  const drawRows = () => {
    $('#strows').innerHTML = rowsHtml(all.filter(inYear));
    const more = $('#stmore'); if (more) more.onclick = () => { shown = Infinity; drawRows(); };
  };
  // Rekordene herfra (js/siterecords.js): turene i Flylogg regnes ut her, og klubbturene kommer fra serveren for alle
  // turene herfra (ikke bare de nyeste i lista). Klubbturene hentes på nytt når året endres.
  let recCls = '', recClub = null, recReq = 0, stFlIds = [];
  // Når klubbdatabasen er opptatt (bokmerket henter), prøves det igjen én gang etter et halvt minutt, og med knappen
  const loadRecords = (again = 0) => {
    const req = ++recReq;
    recClub = null;
    if (!stFlIds.length) { drawRecords(); return; }
    const live = () => req === recReq && $('#strec');
    Store.ext.siteRecords(stFlIds.slice(0, 20), year).then((r) => { if (live()) { recClub = r; drawRecords(); } })
      .catch(() => {
        if (!live()) return;
        recClub = { records: [], failed: true }; drawRecords();
        if (!again) setTimeout(() => { if (live() && recClub?.failed) loadRecords(1); }, 30e3);
      });
  };
  const clock = (ms) => new Intl.DateTimeFormat('nb-NO', { timeZone: 'Europe/Oslo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  const drawRecords = () => {
    const box = $('#strec'); if (!box) return;
    const local = filt === 'klubb' ? [] : l.filter(inYear);
    const known = new Set(l.map((f) => String(f.extRef?.tripId || '')).filter(Boolean));
    const club = filt === 'mine' ? [] : (recClub?.records || []).filter((r) => !known.has(r.trip));
    const html = SiteRecords.card({ local, club, cls: recCls, loading: !!stFlIds.length && !recClub && filt !== 'mine', failed: !!recClub?.failed && filt !== 'mine',
      older: filt === 'mine' ? 0 : recClub?.older || 0, basis: filt === 'mine' ? null : recClub?.basis || null,
      stale: filt !== 'mine' && recClub?.stale && recClub.at ? clock(recClub.at) : '', who: (f) => ({ name: pilotName(f), href: pilotHrefOf(f) }), dateOf, clubDate: extDate });
    box.hidden = !html; box.innerHTML = html;
    $$('#strec [data-rc]').forEach((b) => b.onclick = () => { recCls = b.dataset.rc; drawRecords(); });
    const retry = $('#strec [data-rretry]'); if (retry) retry.onclick = () => loadRecords(1);
  };
  const drawStat = () => {
    const sel = all.filter(inYear), selMine = sel.filter(isMine);
    $('#stf [data-f="klubb"]').hidden = !all.some((f) => f.ext) && filt !== 'klubb';
    const pilots = new Set(sel.map((f) => (f.ext ? 'x:' + (f.pilotId || f.pilot?.name) : pilotKey(f)))).size;
    // Lengste tur og distanse står i rekordene under (bare turer med spor), ikke her: turer ført for hånd kan ha summen av en dag
    const lastSel = sel.find((f) => f.date > '0000');
    const years = [...new Set(all.map((f) => f.date.slice(0, 4)).filter((y) => y > '0000'))].sort();
    $('#stkpis').innerHTML = `${kpi('Turer', num(sel.length), `${num(selMine.length)} av dem dine`)}
      ${kpi('Flytid', hours(sel.reduce((s, f) => s + (f.duration || 0), 0)) + ' t', '')}
      ${kpi('Piloter', num(pilots), year || (years.length ? (years[0] === years[years.length - 1] ? years[0] : `${years[0]}–${years[years.length - 1]}`) : ''))}
      ${kpi('Siste tur', lastSel ? esc(dateOf(lastSel)) : '–', lastSel ? esc(pilotName(lastSel)) : '')}`;
    // Årsvelgeren: årene med turer, og året i adressen selv om det ikke har turer
    const opts = [...new Set([...years, ...(year ? [year] : [])])].sort().reverse();
    const ys = $('#styr');
    ys.innerHTML = '<option value="">Alle år</option>' + opts.map((y) => `<option value="${esc(y)}" ${y === year ? 'selected' : ''}>${esc(y)}</option>`).join('');
    ys.disabled = !opts.length;
    // Kort linje nederst på Info med de viktigste tallene for alle år, som går til Statistikk
    const pilotsAll = new Set(all.map((f) => (f.ext ? 'x:' + (f.pilotId || f.pilot?.name) : pilotKey(f)))).size, last = all.find((f) => f.date > '0000');
    $('#stsum').innerHTML = all.length ? `<button type="button" class="card st-sum" id="stsumgo"><span><strong>${num(all.length)}</strong> ${all.length === 1 ? 'tur' : 'turer'} herfra</span>${pilotsAll > 1 ? `<span><strong>${num(pilotsAll)}</strong> piloter</span>` : ''}${last ? `<span>Siste <strong>${esc(dateOf(last))}</strong></span>` : ''}<span class="st-sum-go">Statistikk →</span></button>` : '';
    const go = $('#stsumgo'); if (go) go.onclick = () => { $('#sttabs [data-tab="stat"]')?.click(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    // Turer per år for alle år (høyst de siste 15), og per måned for året som er valgt
    const span = years.length ? years.slice(-15) : [];
    const yList = span.length ? Array.from({ length: +span[span.length - 1] - +span[0] + 1 }, (_, i) => String(+span[0] + i)) : [];
    $('#styears').innerHTML = yList.length ? Charts.bars(yList.map((y) => ({ label: yList.length > 8 ? "'" + y.slice(2) : y, value: all.filter((f) => pick(f) && f.date.startsWith(y + '-')).length })), { unit: 'turer', decimals: 0, name: 'Turer per år' }) : '<p class="muted">Ingen turer ennå.</p>';
    $('#stmonthsh').textContent = year ? `Turer per måned i ${year}` : 'Turer per måned';
    const whoTxt = filt === 'mine' ? 'Mine turer herfra' : filt === 'klubb' ? 'Klubbturer herfra' : 'Alle turer herfra';
    $('#strowsh').textContent = year ? `${whoTxt} i ${year}` : whoTxt;
    // Klubbsporene gjelder ikke dine egne turer
    const xs = $('#xsite'); if (xs) xs.hidden = filt === 'mine';
    $('#stmonths').innerHTML = Charts.bars(MONTHS.map((x, i) => ({ label: x, value: sel.filter((f) => +f.date.slice(5, 7) === i + 1).length })), { unit: 'turer', decimals: 0, name: year ? `Turer per måned i ${year}` : 'Turer per måned' });
    drawRows();
    drawRecords();
  };
  drawStat();
  // Fanene Info og Statistikk. Fra Flysteder og søket åpnes Info (?fane=info), ellers Statistikk.
  // Kartet tegnes på nytt når Info vises.
  const showTab = (tab) => {
    $$('#sttabs button').forEach((x) => { const on = x.dataset.tab === tab; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); x.setAttribute('aria-selected', String(on)); });
    $('#st-info').hidden = tab !== 'info'; $('#st-stat').hidden = tab !== 'stat';
    // Hoppene gjelder delene på Info, så de står bare der
    $('#stjump')?.classList.toggle('off', tab !== 'info');
    $('#stpick').hidden = tab !== 'stat';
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
  // Valget av hvem og år står i adressen (?vis=mine&ar=2025) sammen med fanen
  const setQs = () => {
    const [path, qs] = location.hash.split('?'), sp = new URLSearchParams(qs || '');
    if (year) sp.set('ar', year); else sp.delete('ar');
    if (filt) sp.set('vis', filt); else sp.delete('vis');
    history.replaceState(history.state, '', path + (sp.toString() ? '?' + sp : ''));
  };
  $('#styr').onchange = (e) => { year = /^\d{4}$/.test(e.target.value) ? e.target.value : ''; setQs(); shown = 100; loadRecords(); drawStat(); showXs(); };
  press($$('#stf button'), (x) => x.dataset.f === filt);
  $$('#stf [data-f]').forEach((b) => b.onclick = () => { press($$('#stf button'), (x) => x === b); filt = b.dataset.f; setQs(); shown = 100; drawStat(); });
  const map = L.map('stmap');
  standardLayers(map);
  mapFullscreen($('#stmap'), map);
  // Kartet endrer størrelse når delene over det fylles inn (toppbildet, «Nå», varslene): da tegnes det og tilpasses på nytt
  const ro = new ResizeObserver(() => { map.invalidateSize({ animate: false }); if (map.stBounds) map.fitBounds(map.stBounds, { padding: [40, 40], maxZoom: 14, animate: false }); });
  ro.observe($('#stmap'));
  cleanup.push(() => { ro.disconnect(); map.remove(); });
  const pts = [];
  // Punktene fra startstedslista. Viker for de nummererte merkene når teksten om stedet har egne punkter (siteText).
  map.stBase = L.layerGroup().addTo(map);
  LAUNCHES.filter((x) => x.site === id).forEach((x) => { pts.push([x.lat, x.lon]); L.circleMarker([x.lat, x.lon], { radius: 8, color: '#12354A', weight: 2, fillColor: '#C8F238', fillOpacity: 0.95 }).bindTooltip(esc(x.name || x.siteName) + ' (start)').addTo(map.stBase); });
  LANDINGS.filter((x) => x.site === id).forEach((x) => { pts.push([x.lat, x.lon]); L.circleMarker([x.lat, x.lon], { radius: 6, color: '#12354A', weight: 1.5, fillColor: '#fff', fillOpacity: 0.95 }).bindTooltip(esc(x.name) + ' (landing)').addTo(map.stBase); });
  if (pts.length > 1) { map.stBounds = L.latLngBounds(pts); map.fitBounds(map.stBounds, { padding: [30, 30], maxZoom: 13 }); } else map.setView(pts[0] || [m.lat, m.lon], 12);
  siteAirspace(m, pageToken());
  siteContacts(m, pageToken());
  siteNow(m, pageToken());
  stFit = null;
  stOwn = m.custom ? { m, stale: pageToken(), asked: null } : null;
  if (!m.custom) siteFit(id, pageToken());
  else ownFit();
  // Startretning og termikk fra klubbsporene, for startstedene hos kilden som er koblet til flystedet (js/extsite.js)
  const flIds = [...new Set([...Object.entries(flSiteMap()).filter(([, s]) => s === id).map(([k]) => k), ...(place?.starts || []).map((s) => s.startId)])];
  // Rekordene fra klubbturene som personen ser (serveren avgjør: egne hentede, eller eierens med rettigheten i Konto)
  stFlIds = flIds.map(String).filter((x) => /^\d{1,9}$/.test(x));
  loadRecords();
  placeDirs(place, pageToken());
  // Teksten om stedet fra startstedsregisteret (src/sitetext.js): ingress og «Før du starter» øverst, resten nederst.
  // Har registeret lite tekst, kommer beskrivelsen fra startstedsdatabasen i tillegg.
  siteText(m.custom ? null : id, map, pageToken(), [...flIds, m.extStartId].filter(Boolean), m);
  // Fra klubbsporene: på Statistikk, med eget kart for termikkstedene. Startretningen vises også på Info under
  // «Start og landing», ved siden av retningene i registeret.
  // Kortet tegnes på nytt for året som er valgt; startretningen på Info gjelder alltid alle år.
  stFlown = null;
  let xsDrop = () => {}, xsReq = 0;
  const showXs = () => {
    const req = ++xsReq, y = year;
    xsDrop(); xsDrop = () => {}; $('#xsite')?.remove();
    return ExtSite.show($('#stxanchor'), flIds, { year: y, alive: () => !!$('#stmap') && req === xsReq, map: () => {
      const el = $('#xsmap'); if (!el) return null;
      const xm = L.map(el, { scrollWheelZoom: false }); standardLayers(xm); xm.setView([m.lat, m.lon], 13);
      const ro = new ResizeObserver(() => { xm.invalidateSize({ animate: false }); if (xm.xsBounds) xm.fitBounds(xm.xsBounds, { padding: [30, 30], maxZoom: 14, animate: false }); });
      ro.observe(el); xsDrop = () => { ro.disconnect(); xm.remove(); };
      return xm;
    } }).then((s) => { const xs = $('#xsite'); if (xs) xs.hidden = filt === 'mine'; if (!y && s) { stFlown = s; drawFlown(); drawFit(); if (stOwn && !stFit) ownFit(); } return s; });
  };
  cleanup.push(() => xsDrop());
  showXs();
  if (year && flIds.length) Store.ext.siteTrackStats(flIds.slice(0, 20)).then((s) => { if ($('#stmap')) { stFlown = s; drawFlown(); drawFit(); } }).catch(() => {});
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

// «Ny her?» øverst på Info: nivå og kategori, retningene, veien til start, farene, luftrommet og landingen, hver med
// hopp til delen lenger ned. Bare det teksten har; uten noe av det står kortet ikke.
function newHere(t, { launches, routes, park, glide, landing }) {
  const chips = t.hero?.chips || [];
  const lvl = chips.find((c) => /\bPP\s?[2-5]\b/.test(c)), cats = [...new Set(launches.flatMap((l) => (l.ok ? l.cats || [] : [])))];
  const main = [...new Set(launches.flatMap((l) => (l.ok ? l.dirs.filter((_, i) => (l.q?.[i] || 'p') === 'p') : [])))];
  const walk = routes.filter((r) => r.walkMin || r.km).sort((a, b) => (a.walkMin || 1e9) - (b.walkMin || 1e9))[0];
  const rows = [];
  if (lvl || cats.length) rows.push(['Hvem', [lvl && `Anbefalt nivå ${lvl}`, cats.length && cats.join('/')].filter(Boolean).join(' · '), 'ststart']);
  if (main.length) rows.push(['Vind', `Best i ${main.map((d) => WIND_NO[d] || d).join(', ')}`, 'ststart']);
  if (walk || park) rows.push(['Kom deg dit', [park && 'Parkering', walk && [walk.km != null && num(walk.km, 1) + ' km', walk.up != null && '↑ ' + num(walk.up) + ' m', walk.walkMin && 'ca. ' + walk.walkMin + ' min gange'].filter(Boolean).join(' · ')].filter(Boolean).join(', '), 'staccess']);
  if (t.hazards?.length) rows.push(['Vær klar over', t.hazards.map((h) => h.title).filter(Boolean).slice(0, 3).join(' · ') + (t.hazards.length > 3 ? ` (+${t.hazards.length - 3})` : ''), 'sthaz']);
  if (rows.length) rows.push(['Luftrom', 'Sjekk luftrommet og NOTAM før du flyr', 'stair']);
  if (landing || glide) rows.push(['Landing', [landing, glide && 'glid ' + glide].filter(Boolean).join(' · '), 'ststart']);
  if (rows.length < 2) return '';
  return `<section class="card st-new" aria-labelledby="stnewh"><h2 id="stnewh">Ny her?</h2><p class="muted small">Det viktigste før første tur herfra.</p>
    <dl class="st-new-l">${rows.map(([k, v, to]) => `<div><dt>${esc(k)}</dt><dd><button type="button" class="link" data-jump="${to}">${esc(v)}</button></dd></div>`).join('')}</dl></section>`;
}

// Teksten om et flysted fra startstedsregisteret. Bare tekst og tall kommer fra API-et, og alt settes inn med esc().
// Siden er bygd i den rekkefølgen en pilot trenger: toppen med nøkkelfakta, «Nå», «Før du starter» og luftrommet,
// kartet, start og landing, adkomsten med gangrutene, og bildene. Teksten redigeres i registeret, men siden lenker
// ikke dit (eieren har laget begge).
async function siteText(id, map, stale, flIds = [], m = {}) {
  let j = null;
  if (id) try { const r = await fetch('api/sitetext?' + new URLSearchParams({ site: id }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (r.ok) j = await r.json(); } catch { /* uten tekst */ }
  const t = (j && j.text) || null;
  // Lite tekst i registeret (eller ingen): beskrivelsen fra startstedsdatabasen tas med
  const thin = !t || (!t.hazards?.length && !t.start?.text?.length && !t.start?.launches?.some((l) => l.text));
  const ids = [...new Set([...(t?.startIds || []), ...flIds].map(String))].filter((x) => /^\d{1,9}$/.test(x)).slice(0, 10);
  const fl = thin && ids.length ? await flDescription(ids) : null;
  if (stale() || !$('#st-info') || (!t && !fl)) return;
  if (fl) $('#stfl').innerHTML = flCard(fl);
  if (!t) return;
  const dirs = (l) => (l || []).map((d) => WIND_NO[d] || d).join(' ');
  const acc = t.access || {}, pt = t.points || {};
  const launches = pt.launches?.length ? pt.launches : (t.start?.launches || []).map((l) => ({ ...l, lat: null }));
  const routes = t.routes?.length ? t.routes : pt.route?.length > 1 ? [{ line: pt.route }] : [];

  // Toppen: oversiktsbildet bak navnet, området og nøkkelfaktaene, og en vindrose med alle retningene
  const head = $('#sthead'), hero = t.hero || {};
  if (head) {
    const q = {};
    launches.forEach((l) => l.dirs.forEach((d, i) => { const v = l.q?.[i] || (l.ok ? 'p' : 'n'); if (!q[d] || 'pmn'.indexOf(v) < 'pmn'.indexOf(q[d])) q[d] = v; }));
    const chips = (hero.chips?.length ? hero.chips : [m.ele != null ? num(m.ele) + ' moh' : null]).filter(Boolean);
    if (/^api\/sitetext\/img\//.test(hero.img || '')) { head.classList.add('st-hero'); head.insertAdjacentHTML('afterbegin', `<img class="st-hero-img" src="${esc(hero.img)}" alt="" decoding="async">`); }
    $('#stsub').innerHTML = `${hero.area ? `<span class="st-eyebrow">${esc(hero.area)}</span>` : ''}<ul class="st-chips" aria-label="Nøkkelfakta">${chips.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`;
    if (Object.keys(q).length) $('#strose').innerHTML = bigRose(q);
  }
  // Hopp til delene, som på flystedssiden: knapper, fordi adressen brukes av sidevalget
  const parts = [['stnow', 'Nå'], ['stfit', 'Kan det passe'], ['sthaz', 'Før du starter'], ['stmapcard', 'Kart'], ['ststart', 'Start og landing'], ['staccess', 'Adkomst'], ['stphotos', 'Bilder']];
  const jump = () => { const nav = $('#stjump'); if (!nav) return; const on = parts.filter(([k]) => $('#' + k)?.innerHTML.trim()); nav.innerHTML = on.map(([k, n]) => `<button type="button" data-jump="${k}">${n}</button>`).join(''); nav.hidden = on.length < 3; };
  $('#stjump')?.addEventListener('click', (e) => { const b = e.target.closest('[data-jump]'); if (b) $('#' + b.dataset.jump)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('#stnew')?.addEventListener('click', (e) => { const b = e.target.closest('[data-jump]'); if (b) $('#' + b.dataset.jump)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });

  if (t.lead) $('#stlead').innerHTML = `<p class="st-lead">${esc(t.lead)}</p>`;
  // Før du starter: farene med hele teksten, ved siden av luftrommet
  if (t.hazards?.length) $('#sthaz').innerHTML = `<section class="card st-haz" role="note"><h2><span class="st-haz-i" aria-hidden="true">!</span>Før du starter</h2>${t.hazards.map((h) => `<div class="st-haz-one"><strong>${esc(h.title)}</strong>${h.text ? `<p>${esc(h.text)}</p>` : ''}</div>`).join('')}</section>`;

  // Start og landing: hver start med vindrose og tekst, og landingene med glidet, nummerert som på kartet
  // I mørketida står det én gang over startene, ikke på hver
  const dark = launches.some((l) => l.ok) && !sunUp(m.lat, m.lon);
  const sRows = launches.map((l, i) => `<li class="${l.ok ? '' : 'st-no'}"><span class="st-n ${l.ok ? 'st-n-s' : 'st-n-x'}">S${i + 1}</span>${rose(l.dirs, l.ok)}<span><strong>${esc(dirs(l.dirs))}</strong>${l.cats?.length ? ' · ' + esc(l.cats.join('/')) : l.ok ? '' : ' · ikke egnet'}${l.ok && !dark ? sunLine(l.lat ?? m.lat, l.lon ?? m.lon, l.dirs) : ''}${l.text ? '<br>' + esc(l.text) : ''}</span></li>`);
  const lRows = (pt.landings || []).map((x, i) => `<li><span class="st-n st-n-l">L${i + 1}</span><span></span><span><strong>${esc(x.name || 'Landing')}</strong>${i === 0 && t.landing?.text?.[0] ? '<br>' + esc(t.landing.text[0]) : ''}</span></li>`);
  if (!lRows.length && t.landing?.text?.length) lRows.push(`<li><span class="st-n st-n-l">L</span><span></span><span><strong>Landing</strong><br>${esc(t.landing.text[0])}</span></li>`);
  const moreLand = (t.landing?.text || []).slice(1);
  if (sRows.length || lRows.length) $('#ststart').innerHTML = `<section class="card st-text"><h2>Start og landing</h2>
    ${dark ? '<p class="st-sun small">☀ Sola kommer ikke over horisonten i dag.</p>' : ''}${sRows.length ? `<ul class="st-dirs">${sRows.join('')}</ul>` : ''}
    ${t.start?.text?.length ? `<details class="st-more"><summary>Om starten</summary>${t.start.text.map((x) => `<p>${esc(x)}</p>`).join('')}</details>` : ''}
    ${t.landing?.glide ? `<p class="st-glide"><span>Glid til landing</span> <strong>${esc(t.landing.glide)}</strong></p>` : ''}
    ${lRows.length ? `<ul class="st-dirs">${lRows.join('')}</ul>` : ''}
    ${moreLand.length ? `<details class="st-more"><summary>Om landingen</summary>${moreLand.map((x) => `<p>${esc(x)}</p>`).join('')}</details>` : ''}
    <div id="stflown"></div></section>`;
  drawFlown();

  // Adkomst: parkeringen med veibeskrivelse, gangrutene med lengde, høydemeter, gangtid, høydeprofil og GPX, og
  // teksten om veien opp. Et trykk på ruten viser den på kartet.
  const park = acc.facts?.find((x) => /parkering/i.test(x.label)), way = acc.facts?.filter((x) => x !== park) || [];
  const drive = (pt.parking || []).filter((x) => x.lat != null).map((x) => `<a class="btn sm" href="${esc(`https://www.google.com/maps/dir/?api=1&destination=${x.lat},${x.lon}`)}" target="_blank" rel="noopener">Veibeskrivelse${(pt.parking.length > 1 && x.name) ? ' til ' + esc(x.name) : ''} ↗</a>`);
  const rRows = routes.map((r, i) => {
    const facts = [r.km != null && num(r.km, 1) + ' km', r.up != null && '↑ ' + num(r.up) + ' m', r.walkMin && 'ca. ' + r.walkMin + ' min'].filter(Boolean).join(' · ');
    const gpx = /^api\/sitetext\/gpx\?/.test(r.gpx || '') ? ` <a href="${esc(r.gpx)}" download>GPX ↓</a>` : '';
    return `<li class="st-route"><span class="st-n st-n-g${i}">G${routes.length > 1 ? i + 1 : ''}</span><span></span><span><button type="button" class="st-rbtn" data-route="${i}" title="Vis på kartet"><strong>Gangrute${r.name ? ' ' + esc(r.name) : ''}</strong></button>${facts ? ' · ' + esc(facts) : ''}${gpx}${routeProfile(r, i)}</span></li>`;
  });
  if (park || drive.length || rRows.length || way.length || acc.stats?.length) $('#staccess').innerHTML = `<section class="card st-text"><h2>Adkomst</h2>
    <ul class="st-dirs">${park || pt.parking?.length ? `<li><span class="st-n st-n-p">P</span><span></span><span><strong>Parkering</strong>${park ? '<br>' + esc(park.text) : ''}</span></li>` : ''}${rRows.join('')}
    ${!rRows.length && acc.stats?.length ? `<li><span class="st-n st-n-r">↗</span><span></span><span><strong>Til start</strong> · ${esc(acc.stats.map((x) => `${x.value} ${x.unit || ''}`.trim()).join(' · '))}</span></li>` : ''}</ul>
    ${way.length ? `<details class="st-more"${rRows.length ? '' : ' open'}><summary>Veien opp</summary>${way.map((x) => `<p>${esc(x.text)}</p>`).join('')}</details>` : ''}
    ${drive.length ? `<p class="st-drive">${drive.join(' ')}</p>` : ''}</section>`;

  const ph = t.photos || [];
  if (ph.length) $('#stphotos').innerHTML = `<section class="card"><h2>Bilder <span class="muted small">${num(ph.length)}</span></h2>
    <div class="st-photos">${ph.map((p) => `<figure><a class="st-zoom" href="${esc(p.src)}" data-cap="${esc(p.caption || p.alt || '')}"><img src="${esc(p.src)}" alt="${esc(p.alt || '')}" loading="lazy" decoding="async" width="800" height="450"></a><figcaption>${esc(p.caption || '')}</figcaption></figure>`).join('')}</div>
    ${ph[0].credit ? `<p class="muted small">Foto: ${esc(ph[0].credit)}${ph[0].license ? ', ' + esc(ph[0].license) : ''}</p>` : ''}</section>`;
  // «Ny her?»: det viktigste for en som ikke har vært her før, på ett sted øverst, med hopp til delene under
  $('#stnew').innerHTML = newHere(t, { launches, routes, park: park || pt.parking?.length, glide: t.landing?.glide, landing: pt.landings?.[0]?.name });
  const when = [t.reviewed && 'gjennomgått ' + t.reviewed, t.updated && 'endret ' + t.updated].filter(Boolean).join(', ');
  $('#stmeta').textContent = `${when ? 'Beskrivelsen er ' + when + '. ' : ''}Veiledende: hver pilot vurderer selv stedet og forholdene.`;
  jump(); setTimeout(jump, 2500);

  // Punktene fra registeret på kartet, med de samme merkene som lista: S1.., L1.., P og gangrutene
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
  // Gangrutene: hel linje med mørk kant, så de synes på alle kartlag, og et merke der ruten begynner
  const rLayers = routes.map((r, i) => {
    const col = ROUTE_COLORS[i % ROUTE_COLORS.length], tip = `Gangrute${r.name ? ' ' + r.name : ''}${r.km != null ? ', ' + num(r.km, 1) + ' km' : ''}${r.up != null ? ', ↑ ' + num(r.up) + ' m' : ''}`;
    return L.featureGroup([
      L.polyline(r.line, { color: '#12354A', weight: 7, opacity: 0.75, interactive: false }),
      L.polyline(r.line, { color: col, weight: 4, opacity: 1 }).bindTooltip(esc(tip), { sticky: true }),
      L.circleMarker(r.line[0], { radius: 4, color: '#12354A', weight: 2, fillColor: col, fillOpacity: 1, interactive: false }),
    ]).addTo(map);
  });
  bindProfiles(routes, map);
  $$('#staccess .st-rbtn').forEach((b) => b.onclick = () => {
    const g = rLayers[+b.dataset.route]; if (!g) return;
    $('#stmapcard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    map.fitBounds(g.getBounds(), { padding: [40, 40], maxZoom: 15 });
  });
  // Starter uten eget punkt ligger på hovedstarten: bare den første av dem får et merke, og aldri en som ikke er egnet
  let main = false;
  launches.forEach((x, i) => { if (x.lat == null || !x.ok || (!x.own && main)) return; if (!x.own) main = true; num1([x.lat, x.lon], 'S' + (i + 1), 's'); });
  (pt.landings || []).forEach((x, i) => num1([x.lat, x.lon], 'L' + (i + 1), 'l'));
  (pt.parking || []).forEach((x) => num1([x.lat, x.lon], 'P', 'p'));
  // Forklaringen under kartet, bare med det som er på kartet
  const leg = [launches.some((x) => x.lat != null) && '<span><i class="st-lg st-lg-s"></i>Start</span>', pt.landings?.length && '<span><i class="st-lg st-lg-l"></i>Landing</span>',
    pt.parking?.length && '<span><i class="st-lg st-lg-p"></i>Parkering</span>', ...routes.map((r, i) => `<span><i class="st-lg st-lg-r st-lg-g${i}"></i>Gangrute${routes.length > 1 ? ' ' + (i + 1) : ''}</span>`),
    drawn.size && '<span><i class="st-lg st-lg-sect st-lg-p1"></i>Beste retning</span><span><i class="st-lg st-lg-sect st-lg-m1"></i>Mulig</span>'].filter(Boolean);
  if (leg.length && $('#stlegend')) $('#stlegend').innerHTML = leg.join('');
  const all = [...launches.filter((x) => x.lat != null), ...(pt.landings || []), ...(pt.parking || [])].map((x) => [x.lat, x.lon]).concat(...routes.map((r) => [r.line[0], r.line[r.line.length - 1]]));
  if (all.length > 1) { map.stBounds = L.latLngBounds(all); map.invalidateSize(); map.fitBounds(map.stBounds, { padding: [40, 40], maxZoom: 14 }); }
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

// «Kan det passe nå?»: varselet de neste to døgnene mot startretningene, fra Været (src/sitewx.js, js/sitefit.js).
// Startretningen fra klubbsporene (stFlown) legges til når den kommer, for dem som ser klubbsporene.
let stFit = null, stOwn = null;
// Et eget startsted: retningene fra appen stedet kom fra, ellers fra klubbsporene når de er hentet. Mangler begge, sier
// kortet hva som trengs. Posisjonen, høyden og retningene går til Været, som ikke lagrer dem.
async function ownFit() {
  const o = stOwn, el = $('#stfit');
  if (!o || !el || o.stale()) return;
  const sec = SiteFit.ownSectors(o.m.wind, stFlown?.dirs);
  if (!sec) {
    el.innerHTML = '<section class="card st-fit"><div class="st-now-head"><h2>Kan det passe nå?</h2></div><p class="small muted st-fit-none">Mangler startretning for dette stedet. Vurderingen kommer når stedet har retninger fra appen det kom fra, eller minst 20 starter i klubbsporene.</p></section>';
    return;
  }
  const key = sec.sectors.map((x) => x.from + '-' + x.to).join(',');
  if (o.asked === key) return;
  o.asked = key; o.source = sec.source;
  const q = new URLSearchParams({ lat: o.m.lat, lon: o.m.lon, sec: key });
  if (o.m.ele != null) q.set('ele', Math.round(o.m.ele));
  let r = null;
  try { const x = await fetch('api/sitewx/fit?' + q, { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (x.ok) r = await x.json(); } catch { /* uten vurdering */ }
  if (o.stale() || stOwn !== o) return;
  if (!r?.fit) { if (r && !r.down) el.innerHTML = '<section class="card st-fit"><div class="st-now-head"><h2>Kan det passe nå?</h2></div><p class="small muted st-fit-none">Været har ikke noe varsel innen 10 km fra dette stedet.</p></section>'; return; }
  stFit = r.fit;
  drawFit();
}
async function siteFit(id, stale) {
  let r = null;
  try { const x = await fetch('api/sitewx/fit?' + new URLSearchParams({ site: id }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (x.ok) r = await x.json(); } catch { /* uten vurdering */ }
  if (stale() || !r?.fit) return;
  stFit = r.fit;
  drawFit();
}
function drawFit() {
  const el = $('#stfit');
  if (!el || !stFit) return;
  el.innerHTML = SiteFit.html(stFit, { dirs: stFlown?.dirs || null, wxHref: WX_BASE + 'flyvaer', wxTarget: WX_TGT, own: stOwn?.source || null });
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
// Startretningen fra klubbsporene under «Start og landing» på Info: rosen og den vanligste retningen, så man ser både
// hva registeret anbefaler og hva pilotene faktisk gjør. Tegnes når både teksten og tallene er hentet.
let stFlown = null;
function drawFlown() {
  const s = stFlown, el = $('#stflown');
  if (!s?.n || !el || el.innerHTML) return;
  const t = ExtSite.top(s.dirs || []);
  if (!t) return;
  el.innerHTML = `<div class="st-flown">${ExtSite.rose(s.dirs, 'Startretning')}<div><strong>Slik starter pilotene</strong>
    <p>Mest mot ${esc(t.dir)}, ${num(t.share * 100)} % av ${num(t.n)} starter i klubbsporene.</p>
    <button type="button" class="st-rbtn small" id="stflowngo">Mer fra klubbsporene på Statistikk</button></div></div>`;
  $('#stflowngo').onclick = () => { $('#sttabs [data-tab="stat"]')?.click(); setTimeout(() => $('#xsite')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
}
// Fargene på gangrutene, i samme rekkefølge på kartet og i lista (klassene st-n-g0.. og st-prof-g0..)
const ROUTE_COLORS = ['#FF8A3D', '#3DD6FF', '#E05BFF'];
// Høydeprofilen for én gangrute: lengden bortover og høyden opp, med høyden der ruten begynner og slutter
// Dra (eller piltaster) langs høydeprofilen: avstand, høyde og stigning der, og et merke på samme sted på kartet
function bindProfiles(routes, map) {
  let mk = null;
  const ll2 = (a, b) => { const k = Math.cos(a[0] * Math.PI / 180); return Math.hypot(b[0] - a[0], (b[1] - a[1]) * k) * 111195; };
  $$('#staccess svg.st-prof[data-route]').forEach((svg) => {
    const r = routes[+svg.dataset.route], p = r?.prof, line = r?.line || [];
    if (!p || p.length < 2) return;
    const W = 300, H = 64, top = 12, bot = H - 12, len = p[p.length - 1][0] || 1;
    const lo = Math.min(...p.map((x) => x[1])), span = Math.max(Math.max(...p.map((x) => x[1])) - lo, 20);
    const cum = [0]; for (let k = 1; k < line.length; k++) cum.push(cum[k - 1] + ll2(line[k - 1], line[k]));
    const tot = cum[cum.length - 1] || 1;
    const cur = svg.querySelector('.st-prof-cur'), dot = svg.querySelector('.st-prof-dot'), read = svg.nextElementSibling;
    let fr = 0;
    const show = () => {
      const d = fr * len, j = Math.max(1, p.findIndex((x) => x[0] >= d));
      const a = p[j - 1], b = p[Math.min(j, p.length - 1)], t = b[0] > a[0] ? (d - a[0]) / (b[0] - a[0]) : 0, e = a[1] + (b[1] - a[1]) * t;
      // Stigningen over ca. 30 m rundt punktet, så den ikke hopper for hvert punkt
      const i0 = Math.max(0, j - 2), i1 = Math.min(p.length - 1, j + 1), g = (p[i1][1] - p[i0][1]) / Math.max(p[i1][0] - p[i0][0], 1);
      const x = (fr * W).toFixed(1), y = (bot - (e - lo) / span * (bot - top)).toFixed(1);
      cur.setAttribute('x1', x); cur.setAttribute('x2', x); dot.setAttribute('cx', x); dot.setAttribute('cy', y);
      cur.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
      svg.setAttribute('aria-valuenow', String(Math.round(d)));
      read.textContent = `${num(d / 1000, 2)} km · ${num(e)} moh · ${g >= 0 ? '' : '−'}${num(Math.abs(g) * 100)} % ${g >= 0 ? 'opp' : 'ned'}`;
      if (!line.length || !map) return;
      const want = fr * tot, k = Math.max(1, cum.findIndex((c) => c >= want)), q = Math.min(k, line.length - 1);
      const u = cum[q] > cum[k - 1] ? (want - cum[k - 1]) / (cum[q] - cum[k - 1]) : 0;
      const at = [line[k - 1][0] + (line[q][0] - line[k - 1][0]) * u, line[k - 1][1] + (line[q][1] - line[k - 1][1]) * u];
      if (mk) mk.setLatLng(at);
      else mk = L.circleMarker(at, { radius: 7, color: '#12354A', weight: 2, fillColor: '#FFFFFF', fillOpacity: 1, interactive: false, className: 'st-prof-mk' }).addTo(map);
    };
    const hide = () => { cur.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); read.textContent = ''; if (mk) { mk.remove(); mk = null; } };
    const fromEv = (ev) => { const bx = svg.getBoundingClientRect(); fr = Math.min(1, Math.max(0, (ev.clientX - bx.left) / Math.max(1, bx.width))); show(); };
    svg.addEventListener('pointerdown', (ev) => { try { svg.setPointerCapture(ev.pointerId); } catch {} fromEv(ev); });
    svg.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' || ev.buttons) fromEv(ev); });
    svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') hide(); });
    svg.addEventListener('keydown', (ev) => {
      const step = { ArrowRight: 0.02, ArrowUp: 0.02, ArrowLeft: -0.02, ArrowDown: -0.02, PageUp: 0.1, PageDown: -0.1 }[ev.key];
      if (ev.key === 'Home' || ev.key === 'End') fr = ev.key === 'Home' ? 0 : 1;
      else if (step) fr = Math.min(1, Math.max(0, fr + step));
      else if (ev.key === 'Escape') { hide(); return; } else return;
      ev.preventDefault(); show();
    });
    svg.addEventListener('blur', hide);
  });
}

// Når sola står på starten i dag (js/sun.js), i norsk tid, for en skråning mot startretningen. Terrenget rundt er ikke med.
const osloClock = (t) => new Intl.DateTimeFormat('nb-NO', { timeZone: 'Europe/Oslo', hour: '2-digit', minute: '2-digit' }).format(t);
// Om sola kommer over horisonten i dag (norsk døgn) ved stedet
const osloDay = (now) => { const t0 = Date.parse(osloDate(now) + 'T00:00:00Z'); return t0 - (Date.parse(new Date(t0).toLocaleString('sv-SE', { timeZone: 'Europe/Oslo' }).replace(' ', 'T') + 'Z') - t0); };
function sunUp(lat, lon, now = Date.now()) {
  if (!window.Sun || !Number.isFinite(lat) || !Number.isFinite(lon)) return true;
  const a = osloDay(now);
  for (let t = a; t < a + 864e5; t += 15 * 6e4) if (Sun.position(t, lat, lon).el > 0) return true;
  return false;
}
function sunLine(lat, lon, dirs, now = Date.now()) {
  const aspect = window.Sun?.aspectOf(dirs);
  if (aspect == null || !Number.isFinite(lat) || !Number.isFinite(lon)) return '';
  // Døgnet i norsk tid, fra midnatt til midnatt, med sommertid
  const a = osloDay(now), s = Sun.onSlope(lat, lon, aspect, a, a + 864e5 - 6e4);
  const spans = s.spans;
  const txt = !s.up ? 'Sola kommer ikke over horisonten i dag'
    : !spans.length ? 'Ingen sol rett på starten i dag'
    : s.minutes >= 1425 ? `Sol på starten hele døgnet${s.best ? `, mest rett på ca. ${osloClock(s.best)}` : ''}`
    : `Sol på starten i dag ${spans.map(([a, b]) => `${osloClock(a)}–${osloClock(b)}`).join(', ')}${s.best ? `, mest rett på ca. ${osloClock(s.best)}` : ''}`;
  return `<br><span class="st-sun small" title="Regnet ut fra startretningen og en helning på ca. 25°. Fjell rundt som skygger, er ikke med.">☀ ${esc(txt)}</span>`;
}

function routeProfile(r, i) {
  const p = r.prof || [];
  if (p.length < 2) return '';
  const W = 300, H = 64, top = 12, bot = H - 12, len = p[p.length - 1][0] || 1;
  const lo = Math.min(...p.map((x) => x[1])), hi = Math.max(...p.map((x) => x[1])), span = Math.max(hi - lo, 20);
  const xy = p.map(([d, e]) => [+(d / len * W).toFixed(1), +(bot - (e - lo) / span * (bot - top)).toFixed(1)]);
  // Bratte biter (over 25 % stigning) i rødt, som på flystedssiden
  const steep = xy.slice(1).map((q, k) => ((p[k + 1][1] - p[k][1]) / Math.max(p[k + 1][0] - p[k][0], 1) > 0.25 ? `M${xy[k].join(',')} L${q.join(',')}` : '')).filter(Boolean).join(' ');
  const steepM = p.slice(1).reduce((n, q, k) => n + ((q[1] - p[k][1]) / Math.max(q[0] - p[k][0], 1) > 0.25 ? q[0] - p[k][0] : 0), 0);
  const title = `Høydeprofil: fra ${num(p[0][1])} til ${num(p[p.length - 1][1])} moh over ${num(len / 1000, 1)} km${steepM >= 50 ? `, ca. ${num(Math.round(steepM / 10) * 10)} m brattere enn 25 %` : ''}`;
  return `<svg class="st-prof" viewBox="0 0 ${W} ${H}" role="slider" tabindex="0" data-route="${i}" aria-valuemin="0" aria-valuemax="${Math.round(len)}" aria-valuenow="0" aria-label="${esc(title + '. Dra eller bruk piltastene for å se høyde og stigning langs ruta.')}"><polygon class="st-prof-fill st-prof-g${i}" points="0,${H} ${xy.map((x) => x.join(',')).join(' ')} ${W},${H}"/>
    <polyline class="st-prof-line st-prof-g${i}" points="${xy.map((x) => x.join(',')).join(' ')}"/>${steep ? `<path class="st-prof-steep" d="${steep}"/>` : ''}
    <text x="2" y="${H - 2}" class="st-prof-t">${num(p[0][1])} moh</text><text x="${W - 2}" y="10" text-anchor="end" class="st-prof-t">${num(p[p.length - 1][1])} moh</text>
    <line class="st-prof-cur" x1="0" x2="0" y1="0" y2="${H}" visibility="hidden"/><circle class="st-prof-dot" r="3.5" visibility="hidden"/></svg><span class="st-prof-read small" aria-live="polite"></span>${steepM >= 50 ? `<span class="muted small">Rødt: brattere enn 25 %, ca. ${num(Math.round(steepM / 10) * 10)} m av ruten</span>` : ''}`;
}
// Stor vindrose for hele stedet, som på flystedssiden: beste retninger mørk, mulige lys, resten tomme. q: retning → p/m/n
const bigRose = (q) => {
  const name = (v) => WIND_DIRS.filter((d) => q[d] === v).map((d) => WIND_NO[d] || d).join(', ');
  const label = ['Vindrose.', name('p') && 'Beste retninger: ' + name('p') + '.', name('m') && 'Mulig: ' + name('m') + '.'].filter(Boolean).join(' ');
  return `<svg class="st-bigrose" viewBox="-30 -30 60 60" role="img" aria-label="${esc(label)}"><circle r="27" class="st-bigrose-bg"/>${WIND_DIRS.map((d, i) => {
    const a0 = (i * 45 - 21 - 90) * Math.PI / 180, a1 = (i * 45 + 21 - 90) * Math.PI / 180, f = (v) => v.toFixed(2), R = 22, r = 6;
    return `<path d="M${f(r * Math.cos(a0))},${f(r * Math.sin(a0))} L${f(R * Math.cos(a0))},${f(R * Math.sin(a0))} A${R},${R} 0 0 1 ${f(R * Math.cos(a1))},${f(R * Math.sin(a1))} L${f(r * Math.cos(a1))},${f(r * Math.sin(a1))} A${r},${r} 0 0 0 ${f(r * Math.cos(a0))},${f(r * Math.sin(a0))} Z" class="q-${q[d] || 'x'}"/>`;
  }).join('')}<circle r="3" class="st-bigrose-c"/><text y="-23.5" text-anchor="middle">N</text><text y="27" text-anchor="middle">S</text><text x="-25.5" y="1.5" text-anchor="middle">V</text><text x="25.5" y="1.5" text-anchor="middle">Ø</text></svg>`;
};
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

// ---------- Spør om turene (src/ask.js) ----------
// En prøve, bare for eieren: spørsmålet tolkes av en språkmodell, men tallene, tabellen og lenkene kommer fra databasen.
// Teksten fra KI-en vises bare når alle tallene i den står i treffene (kontrollen på serveren).
const askBox = () => `<section class="card ask" id="ask"><h2>Spør om turene <span class="badge muted" title="Prøve">Prøve</span></h2>
    <form id="askf" class="ask-form"><input type="text" id="askq" maxlength="300" placeholder="F.eks. lengste tur med speedvinge, eller alle turer fra ett sted til et annet" aria-label="Spørsmål om turene" autocomplete="off">
      <button class="btn primary" id="askgo" type="submit">Spør</button></form>
    <p class="muted small">Spørsmålet og treffene (dato, sted, vinge og tall, ikke notater eller navn) sendes til KI-tjenesten, som tolker spørsmålet. Svaret kommer fra turene dine. Spørsmålene lagres ikke.</p>
    <div id="askres" aria-live="polite"></div></section>`;
function bindAsk() {
  const f = $('#askf');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const q = $('#askq').value.trim(), out = $('#askres');
    if (q.length < 3) { out.innerHTML = '<p class="muted">Skriv et spørsmål.</p>'; return; }
    $('#askgo').disabled = true;
    out.innerHTML = '<p class="muted" role="status">Leter i turene …</p>';
    try { out.innerHTML = askHtml(await Store.ask(q)); } catch (err) { out.innerHTML = `<p class="err">${esc(err.message)}</p>`; } finally { $('#askgo').disabled = false; }
  };
}
const kmTxt = (v) => (v > 0 ? num(v, 1) + ' km' : '');
function askHtml(r) {
  const res = r.result;
  const head = `<p class="ask-text">${esc(r.text)}</p>
    ${r.checked ? '<p class="muted small">Teksten er skrevet av KI. Tallene er kontrollert mot treffene.</p>' : '<p class="muted small">Teksten fra KI-en ble holdt tilbake fordi den hadde tall som ikke står i treffene. Tabellen er fra databasen.</p>'}`;
  let body = '';
  if (res?.kind === 'flights') {
    body = `<p class="muted small">${esc([`${nOf(res.total, 'tur', 'turer')}`, res.sort && 'sortert etter ' + res.sort, ...(res.used || [])].filter(Boolean).join(' · '))}</p>
      ${res.rows.length ? `<div class="hscroll"><table class="tbl"><thead><tr><th>Dato</th>${res.rows.some((x) => x.pilot) ? '<th>Pilot</th>' : ''}<th>Start</th><th>Landing</th><th>Vinge</th><th>Tid</th><th title="XC-distanse">XC km</th>${res.rows.some((x) => x.trackKm) ? '<th title="Lengden på sporet">Spor km</th>' : ''}<th>Moh</th></tr></thead><tbody>
      ${res.rows.map((x) => `<tr><td><a href="${esc(x.href)}">${esc(fmtDate(x.date))}</a></td>${res.rows.some((y) => y.pilot) ? `<td>${esc(x.pilot || 'Meg')}</td>` : ''}<td>${esc(x.takeoff || '')}</td><td>${esc(x.landing || '')}</td>
        <td>${esc(x.wing || '')}</td><td>${esc(x.duration || '')}</td><td>${esc(kmTxt(x.km))}</td>${res.rows.some((y) => y.trackKm) ? `<td>${esc(kmTxt(x.trackKm))}</td>` : ''}<td>${x.alt ? esc(num(x.alt)) : ''}</td></tr>`).join('')}</tbody></table></div>
      ${res.total > res.rows.length ? `<p class="muted small">De ${res.rows.length} første av ${num(res.total)}.</p>` : ''}` : ''}
      ${r.map ? `<p><a class="btn${r.mapAsked ? ' primary' : ''}" href="${esc(r.map)}">Vis sporene på kartet</a></p>` : ''}`;
  } else if (res?.kind === 'stats') {
    body = `<p class="muted small">${esc((res.used || []).join(' · '))}</p><div class="hscroll"><table class="tbl"><thead><tr><th>${res.by === 'none' ? '' : 'Gruppe'}</th><th>Turer</th><th>Starter</th><th>Timer</th><th>XC-km</th><th>Lengste</th></tr></thead><tbody>
      ${res.groups.map((g) => `<tr><td>${esc(g.group)}</td><td>${num(g.flights)}</td><td>${num(g.starts)}</td><td>${num(g.hours, 1)}</td><td>${num(g.xc_km_sum, 1)}</td><td>${esc(kmTxt(g.longest_xc_km))}</td></tr>`).join('')}</tbody></table></div>`;
  }
  const cost = Number.isFinite(r.nok) ? `<p class="muted small">${esc(r.model)} · ${num(r.tokens.in)} tokens inn, ${num(r.tokens.out)} ut · ca. ${num(r.nok * 100, 2)} øre</p>` : '';
  return head + body + cost;
}

export { pageSearch, pageNames, pageSite };
