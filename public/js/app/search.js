// Flylogg: Søk og sidene for flysteder og starter.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, $$, MONTHS, esc, fmtClock, fmtDate, fmtDur, hours, kpi, nOf, num, toast, view } from './base.js';
import { LANDINGS, LAUNCHES, SITE_IDS, START_NAMES, loadSites, siteMain, siteName, startArea, startLabel } from './sites.js';
import { mapFullscreen, standardLayers } from './layers.js';
import { EXT_NAME, IN_APP, WX_BASE, WX_TGT, wxStationHref } from './links.js';
import { cleanup, pageToken, route } from './router.js';
import { catBadge, photoIcon, flightKm, hasExtPilots, hikeBadge, isMine, osloDate, pilotHrefOf, press, scopeSeg, sortFlights, tripLink } from './common.js';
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
    ${Store.me?.ask ? '<p class="ask-link"><a class="btn" href="#/spor">Spør om turene i vanlig tekst →</a></p>' : ''}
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
      ${hits.length ? `<ul>${hits.slice(0, 30).map((x) => `<li><a href="${esc(x.href)}">${esc(x.name)}</a>${x.note ? ` <span class="muted small">${esc(x.note)}</span>` : ''}</li>`).join('')}</ul>${hits.length > 30 ? `<p class="muted small pad">Og ${num(hits.length - 30)} til. Skriv mer.</p>` : ''}` : '<p class="hn-empty">Ingen treff.</p>'}</section>`;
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
    box.innerHTML = !list.length ? '<p class="hn-empty">Ingen klubbturer herfra.</p>' : `<div class="hscroll"><table class="tbl small rows"><thead><tr><th>Dato</th><th>Pilot</th><th>Klubb</th><th>Klasse</th><th class="r">Tid</th><th class="r">km</th></tr></thead><tbody>
      ${list.slice(0, shown).map((f) => `<tr><td class="nowrap" data-m="a">${/^\d{1,9}$/.test(tid(f)) ? `<a class="rowlink" href="#/tur/x-${tid(f)}">${extDate(f.date)}</a>` : extDate(f.date)}${f.time ? ` <span class="muted small">${esc(f.time)}</span>` : ''}${photoIcon(f)}</td>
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
  view.innerHTML = `<header class="page-head"><div><div class="crumbs"><a href="#/flysteder">Flysteder</a>${f0?.countryId ? ' › ' + esc(flCountry(f0.countryId)) : ''}</div>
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
    <header class="page-head st-head" id="sthead"><div class="st-head-text"><div class="crumbs"><a href="#/flysteder">Flysteder</a>${g ? ` › ${esc(g.country)}${g.county ? ' › ' + esc(g.county) : ''}${g.muni ? ' › ' + esc(g.muni) : ''}` : ''}</div>
      <h1>${esc(m.siteName)}${Places.area(place)}</h1><div class="muted" id="stsub">${m.ele != null ? num(m.ele) + ' moh' : ''}${m.custom ? (m.ele != null ? ' · ' : '') + esc(m.source || 'eget sted') : ''}${windText(m.wind)}</div></div><div id="strose" class="st-head-rose"></div></header>
    <div class="st-bar"><div class="seg st-tabs" id="sttabs" role="tablist" aria-label="Visning"><button role="tab" data-tab="info">Info</button><button role="tab" data-tab="stat">Statistikk</button><button role="tab" data-tab="kilde" id="stsrctab" hidden title="Originalteksten fra startstedsdatabasen med tidligere versjoner, bare for Admin">Kilde</button></div>
      <nav class="st-jump" id="stjump" aria-label="Gå til på siden" hidden></nav>
      <div class="st-pick" id="stpick" hidden>${scopeSeg('stf', '', { alle: '', klubb: 'klubb', mine: 'mine' }, { titles: { alle: 'Dine, de andre har delt med deg, og klubbturene' } })}
      <select id="styr" aria-label="År"><option value="">Alle år</option></select></div></div>
    <div id="st-info" role="tabpanel">
    <div id="stlead"></div>
    <div id="stfl"></div>
    <!-- Samme mal for alle steder, i rekkefølgen fra flystedssiden. På PC: hovedkolonnen med vinden nå, start og landing og
         adkomsten, og til høyre «Før du starter» med luftrommet, bildene og flyaktiviteten. På mobil én
         kolonne i rekkefølgen under (order i styles.css). -->
    <div class="st-grid">
    <div class="st-col st-col-main">
    <section class="card st-sub st-nowbox" id="stnowbox" aria-labelledby="stnowh"><h2 id="stnowh">Vinden nå – kan det passe?</h2>
      <div id="stnow"><p class="st-empty small">Henter målingene …</p></div><div id="stfit"></div></section>
    <!-- Kartet står ved siden av start, landing og adkomsten på brede skjermer og blir stående mens man ruller, så det
         man peker på i lista, synes på kartet. Smalere: kartet først. -->
    <div class="st-geo" id="stgeo">
      <div class="st-geo-map"><div class="card st-mapcard" id="stmapcard"><div id="stmap" class="cmap st-bigmap"></div><div id="stlegend" class="st-legend"></div></div></div>
      <div class="st-geo-txt">
        <section class="card st-sub st-land" id="stland" aria-labelledby="stlandh"><h2 id="stlandh">Start og landing</h2><div id="ststart"></div></section>
        <div id="staccess"></div>
      </div>
    </div>
    </div>
    <div class="st-col st-col-rail">
    <section class="card st-sub st-hazbox" id="sthazbox" aria-labelledby="sthazh"><h2 id="sthazh"><span class="st-haz-i" aria-hidden="true">!</span>Før du starter</h2>
      <div id="sthaz"></div><div id="stair"></div><div id="sttwr"></div></section>
    <div id="stphotos"></div>
    <div id="stsum"></div>
    <div id="stlinks"></div>
    <section class="card st-report" id="streport" aria-labelledby="streporth"><h2 id="streporth">Meld fra om endring</h2>
      <p class="muted">Ny landing, stengt vei, ny fare eller noe som er feil? Skriv kort hva og hvor.</p>
      <button type="button" class="btn sm" id="streportgo">Meld fra om endring</button></section>
    </div>
    </div>
    ${Places.sourceCard(place, EXT_NAME)}
    <p class="muted small" id="stmeta"></p>
    </div>
    <div id="st-src" role="tabpanel" hidden></div>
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
      older: filt === 'mine' ? 0 : recClub?.older || 0, basis: filt === 'mine' ? null : recClub?.basis || null, waiting: filt === 'mine' ? null : recClub?.waiting || null,
      stale: filt !== 'mine' && recClub?.stale && recClub.at ? clock(recClub.at) : '', who: (f) => ({ name: pilotName(f), href: pilotHrefOf(f) }), dateOf, clubDate: extDate });
    box.hidden = !html; box.innerHTML = html;
    $$('#strec [data-rc]').forEach((b) => b.onclick = () => { recCls = b.dataset.rc; drawRecords(); });
    const retry = $('#strec [data-rretry]'); if (retry) retry.onclick = () => loadRecords(1);
  };
  const drawStat = () => {
    const sel = all.filter(inYear), selMine = sel.filter(isMine);
    $('#stf [data-vis="klubb"]').hidden = !all.some((f) => f.ext) && filt !== 'klubb';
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
    // «Flyaktivitet» på Info, som på flystedssiden: turer, piloter og siste tur for alle år, de siste dagene med turer,
    // og veien videre til rekordene og resten av statistikken
    const days = [];
    for (const f of all) { if (!(f.date > '0000')) continue; const d = days.find((x) => x.date === f.date); if (d) { d.n++; d.sec += f.duration || 0; } else if (days.length < 3) days.push({ date: f.date, f, n: 1, sec: f.duration || 0 }); }
    // Kort dato uten år når turen er fra det siste året («31. des.»), ellers med år
    const shortDate = (d) => { const t = Date.parse(d + 'T12:00:00Z'); if (!Number.isFinite(t)) return d; const o = { day: 'numeric', month: 'short', timeZone: 'Europe/Oslo' };
      if (Date.now() - t > 330 * 864e5) o.year = 'numeric'; return new Date(t).toLocaleDateString('nb-NO', o); };
    $('#stsum').innerHTML = `<section class="card st-act" aria-labelledby="stacth"><h2 id="stacth">Flyaktivitet</h2>
      ${all.length ? `<dl class="st-act-k"><div><dd>${num(all.length)}</dd><dt>${all.length === 1 ? 'tur' : 'turer'} herfra</dt></div><div><dd>${num(pilotsAll)}</dd><dt>${pilotsAll === 1 ? 'pilot' : 'piloter'}</dt></div><div><dd>${last ? esc(shortDate(last.date)) : '–'}</dd><dt>siste tur</dt></div></dl>
      <p class="st-now-group">Siste dager med turer</p><ul class="st-act-days">${days.map((d) => `<li><a href="${esc('#/dag/' + d.date + '/' + encodeURIComponent(id))}">${esc(shortDate(d.date))}</a><span>${d.n === 1 ? '1 tur' : num(d.n) + ' turer'}${d.sec ? ' · ' + esc(fmtDur(d.sec)) : ''}</span></li>`).join('')}</ul>
      <button type="button" class="btn sm st-act-go" data-go="stat">Rekorder og all statistikk →</button>` : '<p class="st-empty">Ingen turer herfra ennå.</p>'}</section>`;
    $$('#stsum [data-go]').forEach((b) => b.onclick = () => { $('#sttabs [data-tab="stat"]')?.click(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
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
    $('#st-info').hidden = tab !== 'info'; $('#st-stat').hidden = tab !== 'stat'; $('#st-src').hidden = tab !== 'kilde';
    if (tab === 'kilde') sourceTab();
    // Hoppene gjelder delene på Info, så de står bare der
    $('#stjump')?.classList.toggle('off', tab !== 'info');
    $('#stpick').hidden = tab !== 'stat';
    if (tab === 'info') setTimeout(() => { if (!$('#stmap')) return; map.invalidateSize(); if (map.stBounds) map.fitBounds(map.stBounds, { padding: [40, 40], maxZoom: 14 }); }, 0);
  };
  // Fanen står i adressen (?fane=info eller ?fane=statistikk), så den kan deles og står igjen etter tilbake
  $$('#sttabs [data-tab]').forEach((b) => b.onclick = () => {
    showTab(b.dataset.tab);
    const [path, qs] = location.hash.split('?'), sp = new URLSearchParams(qs || '');
    sp.set('fane', b.dataset.tab === 'info' ? 'info' : b.dataset.tab === 'kilde' ? 'kilde' : 'statistikk');
    history.replaceState(history.state, '', path + '?' + sp);
  });
  const fane = new URLSearchParams(location.hash.split('?')[1] || '').get('fane');
  showTab(fane === 'info' ? 'info' : fane === 'kilde' && Store.me?.admin ? 'kilde' : 'stat');
  // Valget av hvem og år står i adressen (?vis=mine&ar=2025) sammen med fanen
  const setQs = () => {
    const [path, qs] = location.hash.split('?'), sp = new URLSearchParams(qs || '');
    if (year) sp.set('ar', year); else sp.delete('ar');
    if (filt) sp.set('vis', filt); else sp.delete('vis');
    history.replaceState(history.state, '', path + (sp.toString() ? '?' + sp : ''));
  };
  $('#styr').onchange = (e) => { year = /^\d{4}$/.test(e.target.value) ? e.target.value : ''; setQs(); shown = 100; loadRecords(); drawStat(); showXs(); };
  press($$('#stf button'), (x) => x.dataset.vis === filt);
  $$('#stf [data-vis]').forEach((b) => b.onclick = () => { press($$('#stf button'), (x) => x === b); filt = b.dataset.vis; setQs(); shown = 100; drawStat(); });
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

// Teksten om et flysted fra startstedsregisteret. Bare tekst og tall kommer fra API-et, og alt settes inn med esc().
// Siden er bygd i den rekkefølgen en pilot trenger: toppen med nøkkelfakta, «Nå», «Før du starter» og luftrommet,
// kartet, start og landing, adkomsten med gangrutene, og bildene. Teksten redigeres i registeret, men siden lenker
// ikke dit (eieren har laget begge).
async function siteText(id, map, stale, flIds = [], m = {}) {
  let j = null;
  if (id) try { const r = await fetch('api/sitetext?' + new URLSearchParams({ site: id }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (r.ok) j = await r.json(); } catch { /* uten tekst */ }
  let t = (j && j.text) || null, own = null;
  const ids = [...new Set([...(t?.startIds || []), ...flIds].map(String))].filter((x) => /^\d{1,9}$/.test(x)).slice(0, 10);
  // Uten tekst i registeret: egen tekst skrevet om fra beskrivelsen i startstedsdatabasen, i samme form (src/fltext.js)
  if (!t && ids.length) try { const r = await fetch('api/sitetext/fl?' + new URLSearchParams({ start: ids.join(',') }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (r.ok) { own = await r.json(); t = own.text || null; if (!t) own = null; } } catch { /* uten */ }
  if (ids.length && Store.me?.admin && $('#stsrctab')) { $('#stsrctab').hidden = false; $('#stsrctab').dataset.ids = ids.join(','); if ($('#st-src') && !$('#st-src').hidden) sourceTab(); }
  // Lite tekst i registeret (eller ingen): beskrivelsen fra startstedsdatabasen tas med
  const thin = !t || (!t.hazards?.length && !t.start?.text?.length && !t.start?.launches?.some((l) => l.text));
  const [fl, flPh] = await Promise.all([thin && ids.length ? flDescription(ids) : null, ids.length ? Store.flSites.photos(ids).catch(() => []) : []]);
  if (stale() || !$('#st-info')) return;
  if (fl) $('#stfl').innerHTML = flCard(fl);
  // Bildene fra brukerne hos kilden (src/flphotos.js) kommer etter bildene i registeret
  const srcPh = flPh.map(flPhoto);
  if (!t) {
    showPhotos(srcPh);
    // Ingen beskrivelse i registeret: delene sier det i stedet for å stå tomme
    if (fl?.warn?.length) $('#sthaz').innerHTML = `<p class="small">Fra beskrivelsen øverst på siden:</p>${flWarnList(fl.warn)}<p class="st-empty">Ellers er ingen farer beskrevet. Spør lokale piloter før første tur.</p>`;
    else {
      $('#sthaz').innerHTML = '<p class="st-empty">Ingen farer er beskrevet for dette stedet. Det betyr ikke at stedet er trygt: spør lokale piloter før første tur.</p>';
      $('#sthazbox')?.classList.add('st-hazbox-none');
    }
    $('#ststart').innerHTML = '<p class="st-empty">Start og landing er ikke beskrevet for dette stedet. Se over landingen før du flyr.</p>';
    return;
  }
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
    if (/^api\/sitetext\/img\//.test(hero.img || '')) { head.classList.add('st-hero'); head.insertAdjacentHTML('afterbegin', `<img class="st-hero-img" src="${esc(hero.img)}"${hero.set?.length ? ` srcset="${esc(srcset(hero.set))}" sizes="100vw"` : ''} alt="" decoding="async">`); }
    $('#stsub').innerHTML = `${hero.area ? `<span class="st-eyebrow">${esc(hero.area)}</span>` : ''}<ul class="st-chips" aria-label="Nøkkelfakta">${chips.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`;
    if (Object.keys(q).length) $('#strose').innerHTML = bigRose(q);
    if (Object.keys(q).length) { stSectors = q; $$('#stnow svg.st-dial[data-site] .ring').forEach((c) => { if (!c.nextElementSibling?.classList.contains('sector')) c.insertAdjacentHTML('afterend', dialSectors(siteSectors(q))); }); }
  }
  // Hopp til delene, som på flystedssiden: knapper, fordi adressen brukes av sidevalget
  const parts = [['stnowbox', 'Nå'], ['sthazbox', 'Før du starter'], ['stland', 'Start og landing'], ['staccess', 'Adkomst'], ['stphotos', 'Bilder'], ['stsum', 'Flyaktivitet'], ['stlinks', 'Lenker']];
  const jump = () => { const nav = $('#stjump'); if (!nav) return; const on = parts.filter(([k]) => $('#' + k)?.innerHTML.trim()); nav.innerHTML = on.map(([k, n]) => `<button type="button" data-jump="${k}">${n}</button>`).join(''); nav.hidden = on.length < 3; spy(on); };
  // Markerer delen man står i, som på flystedssiden
  let io = null;
  const spy = (on) => {
    io?.disconnect();
    if (!('IntersectionObserver' in window)) return;
    const seen = new Map();
    io = new IntersectionObserver((es) => {
      es.forEach((e) => seen.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : null));
      const cur = [...seen].filter(([, t]) => t != null).sort((a, b) => a[1] - b[1])[0]?.[0];
      $('#stjump')?.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.jump === cur));
    }, { rootMargin: '-80px 0px -55% 0px' });
    on.forEach(([k]) => { const el = $('#' + k); if (el) io.observe(el); });
  };
  // «Meld fra om endring»: den felles «Meld fra» fra menyen, med stedet fylt inn. Kan den ikke åpnes med teksten
  // (eldre meny), trykkes menyens egen knapp.
  $('#streportgo')?.addEventListener('click', async () => {
    let ok = false;
    try { const mod = await import(new URL('konto/shell/v1/shell.js', document.baseURI).href); ok = await mod.openReport?.(null, { text: `${m.name || t.name || id}: `, kind: 'forslag' }); } catch { /* prøver menyknappen */ }
    if (!ok) document.querySelector('.hn-me-meld')?.click();
  });
  $('#stjump')?.addEventListener('click', (e) => { const b = e.target.closest('[data-jump]'); if (b) $('#' + b.dataset.jump)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });

  if (t.lead) $('#stlead').innerHTML = `<p class="st-lead">${esc(t.lead)}</p>`;
  const notices = (t.hazards || []).filter((h) => h.notice).map((h) => h.text);
  if (t.landing?.closed && !notices.some((x) => /landing/i.test(x))) notices.unshift('Landingen er stengt ifølge beskrivelsen.');
  if (notices.length) $('#stfl').innerHTML = `<div class="st-fl-imp" role="note"><strong>Viktig</strong>${flWarnList(notices)}</div>`;
  // Før du starter: farene med hele teksten, i samme kort som luftrommet. Uten farer i beskrivelsen står det, og at det
  // ikke betyr at stedet er trygt. Siden finner aldri på farer, regler eller landing.
  $('#sthaz').innerHTML = t.hazards?.length ? `<div class="st-haz" role="note">${t.hazards.map((h) => `<div class="st-haz-one"><strong>${esc(h.title)}</strong>${h.text ? `<p>${esc(h.text)}</p>` : ''}</div>`).join('')}</div>`
    : fl?.warn?.length ? `<p class="small">Fra beskrivelsen øverst på siden:</p>${flWarnList(fl.warn)}<p class="st-empty">Ellers er ingen farer beskrevet. Spør lokale piloter før første tur.</p>`
    : '<p class="st-empty">Ingen farer er beskrevet for dette stedet ennå. Det betyr ikke at stedet er trygt: spør lokale piloter før første tur.</p>';
  $('#sthazbox')?.classList.toggle('st-hazbox-none', !t.hazards?.length && !fl?.warn?.length);

  // Start og landing: hver start med vindrose og tekst, og landingene med glidet, nummerert som på kartet
  // I mørketida står det én gang over startene, ikke på hver
  const dark = launches.some((l) => l.ok) && !sunUp(m.lat, m.lon);
  const sRows = launches.map((l, i) => `<li class="${l.ok ? '' : 'st-no'}" data-s="${i}"${l.lat != null ? ' tabindex="0"' : ''}><span class="st-n ${l.ok ? 'st-n-s' : 'st-n-x'}">S${i + 1}</span>${rose(l.dirs, l.ok)}<span><strong>${esc(dirs(l.dirs))}</strong>${l.cats?.length ? ' · ' + esc(l.cats.join('/')) : l.ok ? '' : ' · ikke egnet'}${l.ok && !dark ? sunLine(l.lat ?? m.lat, l.lon ?? m.lon, l.dirs) : ''}${l.text ? '<br>' + esc(l.text) : ''}</span></li>`);
  const lRows = (pt.landings || []).map((x, i) => `<li data-l="${i}" tabindex="0"><span class="st-n st-n-l">L${i + 1}</span><span></span><span><strong>${esc(x.name || 'Landing')}</strong>${i === 0 && t.landing?.text?.[0] ? '<br>' + esc(t.landing.text[0]) : ''}</span></li>`);
  if (!lRows.length && t.landing?.text?.length && !/mangler\.?$/i.test(t.landing.text[0])) lRows.push(`<li><span class="st-n st-n-l">L</span><span></span><span><strong>Landing</strong><br>${esc(t.landing.text[0])}</span></li>`);
  const moreLand = (t.landing?.text || []).slice(1);
  // Tekster i registeret som bare sier at noe mangler, vises som det: grått, ikke som en beskrivelse
  const missing = (x) => /^(Startbeskrivelse|Landingsbeskrivelse|Beskrivelse av startområdet)[^.]* mangler\.?$|^Ikke registrert ennå$/i.test(String(x || '').trim());
  const para = (x) => `<p${missing(x) ? ' class="st-empty"' : ''}>${esc(x)}</p>`;
  const startText = (t.start?.text || []).filter(Boolean);
  $('#ststart').innerHTML = `<div class="st-text"><h3>Start</h3>
    ${startText.length ? startText.map(para).join('') : sRows.length ? '' : '<p class="st-empty">Starten er ikke beskrevet ennå.</p>'}
    ${dark ? '<p class="st-sun small">☀ Sola kommer ikke over horisonten i dag.</p>' : ''}${sRows.length ? `<p class="st-now-group">Starter per vindretning</p><ul class="st-dirs">${sRows.join('')}</ul>` : ''}
    <div id="stflown"></div>
    <h3>Landing</h3>
    ${t.landing?.closed ? '<p class="st-closed">⚠ Landingen er stengt ifølge beskrivelsen. Finn en annen landing før du flyr.</p>' : ''}
    ${t.landing?.glide ? `<p class="st-glide"><span>Glid til landing</span> <strong>${esc(t.landing.glide)}</strong></p>` : ''}
    ${lRows.length ? `<ul class="st-dirs">${lRows.join('')}</ul>` : '<p class="st-empty">Landingen er ikke beskrevet ennå. Se over landingen før du flyr.</p>'}
    ${moreLand.length ? moreLand.map(para).join('') : ''}</div>`;
  drawFlown();

  // Adkomst: parkeringen med veibeskrivelse, gangrutene med lengde, høydemeter, gangtid, høydeprofil og GPX, og
  // teksten om veien opp. Et trykk på ruten viser den på kartet.
  const park = acc.facts?.find((x) => /parkering/i.test(x.label) && !missing(x.text));
  // Veibeskrivelse til hver parkering: én knapp. På iPhone og iPad åpner kartadressen til Apple kartappen telefonen
  // bruker; ellers Google Maps, som åpner appen på Android og nettsiden på PC.
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const route = (x) => (ios ? `https://maps.apple.com/?daddr=${x.lat},${x.lon}&dirflg=d` : `https://www.google.com/maps/dir/?api=1&destination=${x.lat},${x.lon}`);
  const drive = (pt.parking || []).filter((x) => x.lat != null).map((x) => `<a class="btn primary st-drive-go" href="${esc(route(x))}" target="_blank" rel="noopener">Veibeskrivelse til ${esc((pt.parking.length > 1 && x.name) || 'parkeringen')} ↗</a>`);
  const rRows = routes.map((r, i) => {
    const facts = [r.km != null && num(r.km, 1) + ' km', r.up != null && '↑ ' + num(r.up) + ' m', r.walkMin && 'ca. ' + r.walkMin + ' min'].filter(Boolean).join(' · ');
    const gpx = /^api\/sitetext\/gpx\?/.test(r.gpx || '') ? ` <a href="${esc(r.gpx)}" download>GPX ↓</a>` : '';
    return `<li class="st-route"><span class="st-n st-n-g${i}">G${routes.length > 1 ? i + 1 : ''}</span><span></span><span><button type="button" class="st-rbtn" data-route="${i}" title="Vis på kartet"><strong>Gangrute${r.name ? ' ' + esc(r.name) : ''}</strong></button>${facts ? ' · ' + esc(facts) : ''}${gpx}${routeProfile(r, i)}</span></li>`;
  });
  // Som på flystedssiden: tallene for gangruten øverst, rutene med høydeprofil, parkeringen og veien opp som tekst, og
  // knappene til veibeskrivelsen. Det som ikke er registrert, står grått.
  const stats = (acc.stats || []).filter((x) => x && x.value != null).slice(0, 3);
  const facts = (acc.facts || []).filter((x) => x && x.label);
  $('#staccess').innerHTML = `<section class="card st-text st-acc"><h2>Adkomst</h2>
    ${stats.length ? `<div class="st-acc-k">${stats.map((x) => `<div><strong>${esc(x.value)}</strong> ${esc(x.unit || '')}<span>${esc(x.label || '')}</span></div>`).join('')}</div>` : ''}
    ${rRows.length ? `<ul class="st-dirs">${rRows.join('')}</ul>` : ''}
    ${facts.length ? `<dl class="st-acc-f">${facts.map((x) => `<div${/parker/i.test(x.label) && pt.parking?.some((y) => y.lat != null) ? ' data-p="0" tabindex="0"' : ''}><dt>${esc(x.label)}</dt><dd${missing(x.text) ? ' class="st-empty"' : ''}>${esc(missing(x.text) ? 'Ikke beskrevet ennå' : x.text)}</dd></div>`).join('')}</dl>`
      : rRows.length || stats.length ? '' : '<p class="st-empty">Adkomsten er ikke beskrevet ennå.</p>'}
    ${drive.length ? `<div class="st-drive">${drive.join('')}</div>` : ''}</section>`;

  showPhotos([...(t.photos || []), ...srcPh]);
  // Lenkene fra beskrivelsen (vær, mer om stedet), gruppert som der. Åpnes i ny fane.
  const links = (t.links || []).filter((g) => g.items?.length);
  $('#stlinks').innerHTML = links.length ? `<section class="card st-links"><h2>Lenker</h2>${links.map((g) => `<p class="st-now-group">${esc(g.title)}</p><ul class="st-links-l">${g.items.map((x) => `<li><a href="${esc(x.href)}" target="_blank" rel="noopener"><span>${esc(x.text)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><span aria-hidden="true">↗</span></a></li>`).join('')}</ul>`).join('')}</section>` : '';
  // Datoene som på kilden: opprettet og sist oppdatert, og om et menneske har kvalitetssjekket teksten. Den egne teksten
  // er skrevet maskinelt og er ikke kontrollert før Admin har merket den.
  const checked = own ? (own.checkedAt ? shortDay(own.checkedAt) : null) : t.reviewed;
  const when = [t.created && 'Opprettet ' + t.created, t.updated && 'Sist oppdatert ' + t.updated, checked && 'Kvalitetssjekket ' + checked].filter(Boolean).join(' · ');
  $('#stmeta').textContent = `${when ? when + '. ' : ''}${own && !own.checkedAt ? 'Teksten er skrevet maskinelt fra beskrivelsen i startstedsdatabasen og er ikke kontrollert. ' : ''}Veiledende: hver pilot vurderer selv stedet og forholdene.`;
  jump(); setTimeout(jump, 2500);

  // Punktene fra registeret på kartet, med de samme merkene som lista: S1.., L1.., P og gangrutene
  if (!map || !$('#stmap')) return;
  if (launches.some((x) => x.lat != null) || pt.landings?.length) map.stBase?.clearLayers();
  const marks = [];
  const num1 = (ll, label, cls) => { const mk = L.circleMarker(ll, { radius: 9, color: '#12354A', weight: 2, fillColor: cls === 's' ? '#C8F238' : cls === 'p' ? '#5B8DEF' : '#fff', fillOpacity: 1 })
      .bindTooltip(label, { permanent: true, direction: 'center', className: 'st-maplabel' }).addTo(map);
    marks.push({ ll: L.latLng(ll), line: L.polyline([ll, ll], { color: '#12354A', weight: 1.5, opacity: 0.9, interactive: false }).addTo(map), mk }); return mk; };
  // Vindretningene for hver start som sektorer på kartet, som på flystedssiden: 45° per retning, pekende mot der vinden
  // kommer fra. Grønn er best, gul er mulig, grå er ikke egnet. Starter på samme punkt tegnes én gang per retning.
  const SECT = { p: '#7CC242', m: '#F2C230', n: '#8A97A3' }, drawn = new Set(), sectOf = new Map(), keysOf = launches.map(() => []);
  launches.forEach((x, li) => {
    if (x.lat == null) return;
    x.dirs.forEach((d, i) => {
      const q = x.q?.[i] || (x.ok ? 'p' : 'n'), key = `${x.lat},${x.lon},${d}`, deg = WIND_DIRS.indexOf(d) * 45;
      if (deg >= 0) keysOf[li].push(key);
      if (deg < 0 || drawn.has(key)) return;
      drawn.add(key);
      const R = 260, pts = [[x.lat, x.lon]];
      for (let a = deg - 22.5; a <= deg + 22.5 + 1e-9; a += 7.5) {
        const r = (a * Math.PI) / 180;
        pts.push([x.lat + (R * Math.cos(r)) / 111320, x.lon + (R * Math.sin(r)) / (111320 * Math.cos((x.lat * Math.PI) / 180))]);
      }
      const base = { weight: 1, fillOpacity: q === 'n' ? 0.18 : 0.35 };
      sectOf.set(key, { base, g: L.polygon(pts, { color: SECT[q], opacity: 0.9, fillColor: SECT[q], interactive: false, ...base }).addTo(map) });
    });
  });
  // Peker man på en start i lista (eller går dit med tastaturet), blir retningene til den starten tydelige på kartet og
  // de andre dempet, som gangrutene. Et trykk viser starten på kartet.
  // Kartet rulles fram bare når det ikke alt synes (på brede skjermer står det fast ved siden av lista)
  const showMap = () => { const c = $('#stmapcard'), r = c?.getBoundingClientRect(); if (r && (r.top < 0 || r.bottom > innerHeight)) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  const lightS = (li) => {
    const on = li == null ? null : new Set(keysOf[li]);
    sectOf.forEach(({ base, g }, key) => g.setStyle(on == null ? base : on.has(key) ? { weight: 3, fillOpacity: 0.7 } : { weight: 1, fillOpacity: 0.06 }));
    if (on) keysOf[li].forEach((k) => sectOf.get(k)?.g.bringToFront());
  };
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
    showMap();
    map.fitBounds(g.getBounds(), { padding: [40, 40], maxZoom: 15 });
  });
  // Starter uten eget punkt ligger på hovedstarten: bare den første av dem får et merke, og aldri en som ikke er egnet
  let main = false;
  const sMk = [];
  launches.forEach((x, i) => { if (x.lat == null || !x.ok || (!x.own && main)) return; if (!x.own) main = true; sMk[i] = num1([x.lat, x.lon], 'S' + (i + 1), 's'); });
  // Starter uten eget merke ligger på hovedstarten
  launches.forEach((x, i) => { if (!sMk[i] && x.lat != null) sMk[i] = sMk.find(Boolean); });
  const lMk = (pt.landings || []).map((x, i) => num1([x.lat, x.lon], 'L' + (i + 1), 'l'));
  const pMk = (pt.parking || []).filter((x) => x.lat != null).map((x) => num1([x.lat, x.lon], 'P', 'p'));
  // Peker man på en start, landing eller parkering i lista, blir merket stort og oransje på kartet (og startens retninger
  // tydelige). Et trykk (også på mobil) viser stedet på kartet.
  const lightM = (on) => marks.forEach(({ mk }) => { const y = on?.includes(mk); mk.setStyle({ color: y ? '#F28B3D' : '#12354A', weight: y ? 4 : 2 }); mk.setRadius(y ? 13 : 9); if (y) mk.bringToFront(); });
  const hot = (el, mks, light = () => {}) => {
    const list = mks.filter(Boolean); if (!list.length) return;
    const on = () => { lightM(list); light(true); }, off = () => { lightM(null); light(false); };
    el.classList.add('st-hot');
    el.addEventListener('pointerenter', on); el.addEventListener('pointerleave', off); el.addEventListener('focus', on); el.addEventListener('blur', off);
    el.addEventListener('click', () => { showMap(); const b = L.latLngBounds(list.map((m) => m.getLatLng())); if (list.length > 1) map.fitBounds(b, { padding: [40, 40], maxZoom: 15 }); else map.setView(b.getCenter(), Math.max(map.getZoom(), 15)); on(); });
  };
  $$('#ststart .st-dirs li[data-s]').forEach((el) => { const i = +el.dataset.s; hot(el, [sMk[i]], (y) => lightS(y && keysOf[i]?.length ? i : null)); });
  $$('#ststart .st-dirs li[data-l]').forEach((el) => hot(el, [lMk[+el.dataset.l]]));
  $$('#staccess [data-p]').forEach((el) => hot(el, pMk));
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
  const none = (txt) => { if (!stale() && $('#stnow')) $('#stnow').innerHTML = `<p class="st-empty small">${esc(txt)}</p>`; };
  if (m?.lat == null || m?.lon == null) return none('Stedet har ingen posisjon, så Været kan ikke finne målinger her.');
  let r = null;
  // Med flystedet velger Været stasjonene og bare kameraene som hører til stedet, etter hvem som ser på (src/sitewx.js)
  const q = { lat: m.lat, lon: m.lon };
  if (!m.custom && /^[a-z0-9-]{1,64}$/.test(m.site || '')) { q.site = m.site; if (m.ele != null) q.ele = Math.round(m.ele); }
  try { const x = await fetch('api/sitewx?' + new URLSearchParams(q), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (x.ok) r = await x.json(); } catch { /* uten været */ }
  if (stale() || !$('#stnow')) return;
  if (!r || r.down) return none('Været svarer ikke akkurat nå. Prøv igjen om litt.');
  if (!r.stations?.length && !r.cameras?.length) return none('Ingen målestasjon innen 15 km har målt de siste tre timene, og ingen webkamera hører til stedet.');
  const from = (d) => (Number.isFinite(d) ? 'Fra ' + COMPASS16[Math.round((((d % 360) + 360) % 360) / 22.5) % 16] : '');
  const mins = (t) => { const n = Math.max(1, Math.round((Date.now() - Date.parse(t)) / 60e3)); return n < 60 ? `${n} min siden` : `${Math.round(n / 60)} t siden`; };
  // Én desimal på vind, kast og temperatur, som på stasjonskortet i Været og «Favoritter nå» på I dag
  const one1 = (v) => (v == null ? '–' : (Math.round(v * 10) / 10 || 0).toLocaleString('nb-NO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const one = (v) => (v == null ? '' : (Math.round(v * 10) / 10).toLocaleString('nb-NO'));
  const wxBase = WX_BASE, inApp = IN_APP, tgt = WX_TGT, wxLink = wxStationHref;
  const credits = [...new Set([...r.stations, ...r.cameras].map((x) => x.credit).filter(Boolean))];
  // Stasjoner på starten (samme regel som lenken fra Været: innen 500 m og høyst 150 m i høyde) er startens egne
  // målinger. De andre er bare i nærheten, med avstand og høyde.
  const isOn = (x) => (typeof x.on === 'boolean' ? x.on : x.km != null && x.km <= 0.5 && (m.ele == null || x.masl == null || Math.abs(x.masl - m.ele) <= 150));
  const onStart = r.stations.filter(isOn), near = r.stations.filter((x) => !isOn(x));
  // Målinger med kvalitetsflagg fra Været (ising, frosset måler): vinden vises ikke som ekte, bare grunnen
  const QTXT = { icing: 'Mulig ising', calm_cold: 'Mulig fastfrosset måler' };
  const doubt = (s) => (s.quality || []).map((k) => QTXT[k]).find(Boolean) || '';
  // Samme rad som «Favoritter nå» på I dag (hofstadnet/app public/app.js stationsEl): ringen med sektorene og pila,
  // navnet med retning, hvordan den passer, temperatur og alder, og vind og kast til høyre i fargen Været har regnet ut
  const stRow = (s) => {
    const flag = s.flag || doubt(s), calm = s.wind_ms === 0 && !s.gust_ms;
    const line = [flag ? '' : calm ? 'Stille' : from(s.dir_deg), flag ? '' : s.fit || '', s.temp_c != null ? one1(s.temp_c) + ' °C' : '', mins(s.time), !isOn(s) && s.km != null ? one(s.km) + ' km unna' : ''].filter(Boolean);
    const tone = flag ? 'calm' : s.tone;
    return `<li class="st-now-li${tone ? ' tone-' + tone : ''}"><a class="st-now-st" href="${esc(wxLink(s))}"${tgt} data-wx="${esc(s.id)}">${dialSvg(flag ? null : s.dir_deg, calm || !!flag, s.sectors, tone)}<span class="st-now-nm"><span class="st-now-name">${esc(s.name)}</span>
      <span class="st-now-line">${line.map((x) => `<span>${esc(x)}</span>`).join(' · ')}</span>${flag ? `<span class="st-now-warn" title="Vinden herfra vises ikke">⚠ ${esc(flag)}</span>` : ''}</span>
      <span class="st-now-w">${!flag && s.wind_ms != null ? `<strong>${one1(s.wind_ms)}</strong><span>kast ${one1(s.gust_ms)} m/s</span>` : ''}</span></a></li>`;
  };
  $('#stnow').innerHTML = `<section class="card st-now"><div class="st-now-head"><h2>Nå</h2><span class="sp"></span><a class="small" href="${wxBase}"${tgt}>Været${inApp ? '' : ' ↗'}</a></div>
    ${!onStart.length && !r.cameras.length ? '<p class="st-empty small">Ingen målestasjon på starten, og ingen webkamera hører til stedet.</p>' : ''}
    ${onStart.length ? `<p class="st-now-group">På starten</p><ul class="st-now-list">${onStart.map(stRow).join('')}</ul>` : ''}
    ${near.length ? `<p class="st-now-group">I nærheten</p><ul class="st-now-list">${near.map(stRow).join('')}</ul>` : ''}
    ${r.cameras.length ? `<div class="st-now-cams" data-gallery="kamera">${r.cameras.map((c) => { const note = c.view || (c.on ? 'På starten' : ''); return `<figure><a class="st-zoom" href="${esc(c.image)}" data-cap="${esc(c.name + (note ? ' · ' + note : ''))}"><img src="${esc(c.image)}" alt="${esc(c.name)}" loading="lazy"></a><figcaption>${esc(c.name)}${note ? `<span class="st-now-view">${esc(note)}</span>` : ''}</figcaption></figure>`; }).join('')}</div>` : ''}
    ${credits.length ? `<p class="st-now-credit muted">${credits.map(esc).join(' · ')}</p>` : ''}</section>`;
  // Kamerabilder som ikke kommer, skjules i stedet for å stå tomme
  $$('#stnow .st-now-cams img').forEach((img) => img.addEventListener('error', () => { const f = img.closest('figure'); if (f) f.hidden = true; }, { once: true }));
  if (inApp) $$('#stnow a.st-now-st[data-wx]').forEach(wxViewer);
}

// På den samlede siden åpner et trykk på en stasjon det samme vinduet fra Været som på I dag (vaeret/overlay.js, viewer i
// hofstadnet/app docs/produkt.md), og peking med mus viser oversikten. Svarer ikke Været, følges lenken som før.
let wxMod = null;
const wxOverlay = () => (wxMod ??= import('/vaeret/overlay.js').catch(() => { wxMod = null; return null; }));
const plainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
function wxViewer(a) {
  const what = { kind: 'station', id: a.dataset.wx, href: a.href };
  a.addEventListener('click', async (e) => {
    if (!plainClick(e)) return;
    e.preventDefault();
    const mod = await wxOverlay();
    const ok = await mod?.open?.(what).catch(() => false);
    if (!ok) location.href = a.href;
  });
  let timer = 0, hide = null;
  a.addEventListener('pointerenter', (e) => {
    wxOverlay();
    if (e.pointerType !== 'mouse' || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    timer = setTimeout(async () => { const mod = await wxOverlay(); hide = mod?.peek?.({ kind: 'station', id: what.id }, a) || null; }, 250);
  });
  const off = () => { clearTimeout(timer); hide?.(); hide = null; };
  a.addEventListener('pointerleave', off);
  a.addEventListener('click', off);
}

// Stasjonene på stedssiden ser ut som «Favoritter nå» på I dag og stasjonskortet i Været: samme ring (dirDial i wx
// public/card.js, dial i hofstadnet/app public/app.js) med sektorene til stasjonen fra Været (grønn best, gul mulig) og
// pila dit vinden blåser, grønn når Været sier at vinden står rett inn og er passe. Gir Været ingen sektorer (eldre
// svar), brukes startretningene til stedet.
let stSectors = null;
const DIAL_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const COMPASS16 = ['N', 'NNØ', 'NØ', 'ØNØ', 'Ø', 'ØSØ', 'SØ', 'SSØ', 'S', 'SSV', 'SV', 'VSV', 'V', 'VNV', 'NV', 'NNV'];
const dialPt = (a) => `${(50 + 42 * Math.sin((a * Math.PI) / 180)).toFixed(2)} ${(50 - 42 * Math.cos((a * Math.PI) / 180)).toFixed(2)}`;
// Startretningene til stedet (retning → p/m/n) som sektorer på 45°
const siteSectors = (q) => (q ? DIAL_DIRS.flatMap((d, i) => (q[d] === 'p' || q[d] === 'm' ? [{ from: i * 45 - 22.5, to: i * 45 + 22.5, q: q[d] === 'm' ? 'marginal' : 'good' }] : [])) : []);
function dialSectors(list) {
  return (list || []).map((x) => {
    const span = ((x.to - x.from) % 360 + 360) % 360 || 360;
    return `<path class="sector${x.q === 'marginal' ? ' marginal' : ''}" d="M ${dialPt(x.from)} A 42 42 0 ${span > 180 ? 1 : 0} 1 ${dialPt(x.from + Math.min(span, 359.9))}"/>`;
  }).join('');
}
function dialSvg(dir, calm, sectors, tone) {
  const needle = Number.isFinite(dir) && !calm ? `<g transform="rotate(${Math.round((dir + 180) % 360)} 50 50)"><path class="arrow" d="M 50 22 L 62 45 L 55 42.5 L 55 76 L 45 76 L 45 42.5 L 38 45 Z"/></g>` : '<circle class="calm-dot" cx="50" cy="50" r="5"/>';
  const own = Array.isArray(sectors);
  return `<svg class="st-dial${tone ? ' tone-' + tone : ''}"${own ? '' : ' data-site'} viewBox="0 0 100 100" aria-hidden="true"><circle class="ring" cx="50" cy="50" r="42"/>${dialSectors(own ? sectors : siteSectors(stSectors))}${needle}</svg>`;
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

// Bildet av startstedet fra brukerne hos kilden: to størrelser, lagret av bokmerket (src/flphotos.js)
function flPhoto(p) {
  const big = `api/flsites/photos/${p.startId}`, k = p.w && p.h ? Math.min(1, 480 / Math.max(p.w, p.h)) : 0;
  const cap = `Fra brukerne hos ${EXT_NAME}`;
  return { src: big + '.s', big, set: p.w ? [{ src: big + '.s', w: Math.round(p.w * k) }, { src: big, w: p.w }] : [], alt: 'Bilde av startstedet', caption: cap };
}

// Bildene: det første stort, de andre under. Alle åpnes i den felles bildevisningen, der man blar i dem.
function showPhotos(ph) {
  const box = $('#stphotos');
  if (!box || !ph.length) return;
  const cr = ph.find((p) => p.credit);
  box.innerHTML = `<section class="card st-gal"><h2>Bilder <span class="muted small">${num(ph.length)}</span></h2>
    <div class="st-photos" data-gallery="bilder">${ph.map((p, i) => `<figure><a class="st-zoom" href="${esc(p.big || p.src)}" data-set="${esc(srcset(p.set))}" data-cap="${esc(p.caption || p.alt || '')}"><img src="${esc(p.src)}"${p.set?.length ? ` srcset="${esc(srcset(p.set))}" sizes="${i ? '(max-width: 900px) 50vw, 190px' : '(max-width: 900px) 100vw, 380px'}"` : ''} alt="${esc(p.alt || '')}" loading="lazy" decoding="async" width="800" height="450"></a><figcaption>${esc(p.caption || '')}</figcaption></figure>`).join('')}</div>
    ${cr ? `<p class="muted small">Foto: ${esc(cr.credit)}${cr.license ? ', ' + esc(cr.license) : ''}</p>` : ''}</section>`;
}

// Bildene på stedssiden (stedsbildene og webkameraene) åpnes store i ett felles vindu over siden, og man blar i bildene
// i samme gruppe (data-gallery, ellers kortet de står i): sveip på mobil, piltastene eller knappene på PC, med «2 / 5».
// Trykk på bildet eller utenfor, ✕ eller Esc lukker. Lenken til bildet virker som før om skriptet ikke kjører.
// Bildene i flere størrelser (fra registeret, 400–2400 px, og fra kilden, 480 og 1600 px): nettleseren henter den som passer plassen og skjermen
const srcset = (l) => (Array.isArray(l) ? l.filter((x) => x && /^api\/(sitetext\/img\/[A-Za-z0-9_-]+\.webp|flsites\/photos\/\d{1,9}(\.s)?)$/.test(x.src) && Number.isInteger(x.w)).map((x) => `${x.src} ${x.w}w`).join(', ') : '');
const LB = { list: [], i: 0 };
function lbShow(d) {
  const a = LB.list[LB.i]; if (!a) return;
  const img = d.querySelector('img');
  // Fullskjerm: største utgave som passer skjermen når bildet har flere størrelser
  if (a.dataset.set) { img.sizes = '96vw'; img.srcset = a.dataset.set; } else img.removeAttribute('srcset');
  img.src = a.getAttribute('href'); img.alt = a.querySelector('img')?.alt || '';
  d.querySelector('.st-lb-cap').textContent = a.dataset.cap || '';
  const many = LB.list.length > 1;
  d.querySelector('.st-lb-n').textContent = many ? `${LB.i + 1} / ${LB.list.length}` : '';
  d.querySelectorAll('.st-lb-nav').forEach((b) => { b.hidden = !many; });
}
function lbStep(d, k) { if (LB.list.length < 2) return; LB.i = (LB.i + k + LB.list.length) % LB.list.length; lbShow(d); }
function lightbox() {
  let d = document.getElementById('st-lb');
  if (d) return d;
  d = document.createElement('dialog'); d.id = 'st-lb'; d.className = 'st-lb'; d.setAttribute('aria-label', 'Bilde');
  const img = document.createElement('img'), cap = document.createElement('p'), n = document.createElement('p'), x = document.createElement('button');
  // Bildet kan ikke dras (da kommer ikke sveipet fram med mus)
  img.draggable = false;
  cap.className = 'st-lb-cap'; n.className = 'st-lb-n muted';
  x.type = 'button'; x.className = 'st-lb-x'; x.textContent = '✕'; x.title = 'Lukk (Esc)'; x.setAttribute('aria-label', 'Lukk');
  const nav = (k, t, label) => { const b = document.createElement('button'); b.type = 'button'; b.className = `st-lb-nav st-lb-${k < 0 ? 'prev' : 'next'}`; b.textContent = t; b.title = label; b.setAttribute('aria-label', label);
    b.addEventListener('click', (e) => { e.stopPropagation(); lbStep(d, k); }); return b; };
  d.append(x, nav(-1, '‹', 'Forrige bilde (←)'), img, nav(1, '›', 'Neste bilde (→)'), cap, n); document.body.append(d);
  d.addEventListener('click', () => d.close());
  d.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); lbStep(d, -1); } else if (e.key === 'ArrowRight') { e.preventDefault(); lbStep(d, 1); } });
  // Sveip: minst 40 px sideveis og mer sideveis enn opp/ned. Et sveip lukker ikke vinduet.
  let sx = null, sy = 0, swiped = false;
  d.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; swiped = false; });
  d.addEventListener('pointerup', (e) => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { swiped = true; lbStep(d, dx < 0 ? 1 : -1); } });
  d.addEventListener('click', (e) => { if (swiped) { e.stopImmediatePropagation(); swiped = false; } }, true);
  return d;
}
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a.st-zoom'); if (!a) return;
  e.preventDefault();
  const group = a.closest('[data-gallery]') || a.closest('section') || document;
  LB.list = [...group.querySelectorAll('a.st-zoom')]; LB.i = Math.max(0, LB.list.indexOf(a));
  const d = lightbox();
  lbShow(d);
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
// Dato som i registeret: 23.06.2024, i norsk tid
const shortDay = (ms) => new Date(ms).toLocaleDateString('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Oslo' });
// Fanen «Kilde» (bare Admin): originalteksten fra startstedsdatabasen uendret, med de tidligere versjonene og hva som er
// endret fra forrige (linjer som er nye er merket +, linjer som er borte −), og om den egne teksten er godkjent av
// kontrollen og kvalitetssjekket. Knappen merker teksten som kvalitetssjekket etter at man har lest den mot originalen.
async function sourceTab() {
  const box = $('#st-src'), ids = ($('#stsrctab')?.dataset.ids || '').split(',').filter(Boolean);
  if (!box || box.dataset.done === '1' || !ids.length) return;
  box.dataset.done = '1';
  box.innerHTML = '<section class="card"><p class="st-empty small">Henter originalen …</p></section>';
  let j = null;
  try { const r = await fetch('api/sitetext/fl/source?' + new URLSearchParams({ start: ids[0] }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); if (r.ok) j = await r.json(); } catch { /* uten */ }
  if (!j) { box.dataset.done = ''; box.innerHTML = '<section class="card"><p class="st-empty">Fikk ikke hentet originalen. Prøv igjen om litt.</p></section>'; return; }
  const v = j.versions || [], t = j.text;
  const lines = (x) => String(x || '').split(/\n+/).map((y) => y.trim()).filter(Boolean);
  const diff = (cur, prev) => { const a = new Set(lines(prev)), b = new Set(lines(cur));
    return [...lines(cur).filter((x) => !a.has(x)).map((x) => `<li class="st-src-add">+ ${esc(x)}</li>`), ...lines(prev).filter((x) => !b.has(x)).map((x) => `<li class="st-src-del">− ${esc(x)}</li>`)].join(''); };
  const status = !t ? 'Ingen egen tekst ennå. Siden viser originalen.'
    : t.ok ? `Egen tekst skrevet ${shortDay(t.writtenAt)}${t.model ? ' (' + esc(t.model) + ')' : ''}, godkjent av kontrollen mot originalen.${t.checkedAt ? ' Kvalitetssjekket ' + shortDay(t.checkedAt) + '.' : ' Ikke kvalitetssjekket.'}${v[0] && v[0].seenAt > t.versionAt ? ' Originalen er endret etterpå, så teksten skrives om på nytt.' : ''}`
    : `Egen tekst ble ikke godkjent av kontrollen (${esc((t.issues || []).join('; '))}). Siden viser originalen.`;
  box.innerHTML = `<section class="card st-src"><h2>Kilde</h2><p class="small">${status}</p>
    ${t?.ok ? `<p><button type="button" class="btn" id="stcheck">${t.checkedAt ? 'Fjern «Kvalitetssjekket»' : 'Merk som kvalitetssjekket'}</button></p>` : ''}
    ${v.length ? v.map((x, i) => `<details${i ? '' : ' open'}><summary>${i ? 'Tidligere versjon' : 'Nåværende'}, sett ${shortDay(x.seenAt)}${x.srcUpdated ? ' · oppdatert hos kilden ' + esc(x.srcUpdated.slice(0, 10)) : ''}</summary>
      ${v[i + 1] ? `<p class="st-now-group">Endret fra forrige</p><ul class="st-src-diff">${diff(x.descr, v[i + 1].descr) || '<li class="muted">Bare mellomrom eller rekkefølge</li>'}</ul>` : ''}
      <div class="st-src-text">${lines(x.descr).map((y) => `<p>${esc(y)}</p>`).join('')}</div></details>`).join('') : '<p class="st-empty">Ingen original er lagret ennå.</p>'}</section>`;
  const b = $('#stcheck');
  if (b) b.onclick = async () => {
    b.disabled = true;
    const r = await fetch('api/sitetext/fl/check?' + new URLSearchParams({ start: j.startId, ...(t.checkedAt ? { off: '1' } : {}) }), { method: 'POST', credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }).catch(() => null);
    if (r?.ok) { t.checkedAt = (await r.json()).checkedAt; box.dataset.done = ''; sourceTab(); } else { b.disabled = false; b.textContent = 'Fikk ikke lagret. Prøv igjen'; }
  };
}
// Beskrivelsen fra startstedsdatabasen (fl_sites) for startstedene: den lengste, uten HTML
async function flDescription(ids) {
  let sites = [];
  try { sites = (await Store.flSites.byStart(ids)).sites || []; } catch { return null; }
  const clean = (x) => noTags(x.descr).replace(/&lt;|&gt;/g, '').trim();
  const best = sites.filter((x) => clean(x)).sort((a, b) => clean(b).length - clean(a).length)[0];
  return best ? { text: clean(best).slice(0, 3000), warn: flWarnings(clean(best).slice(0, 3000)), record: best.details?.record || null, dirs: Array.isArray(best.details?.directions) ? best.details.directions : [], url: best.url || flStartUrl(best.startId, best.countryId || '') } : null;
}
// Viktige meldinger i beskrivelsen (stengt landing, oppsagt avtale med grunneieren, restriksjonsområder, krav til
// nivå) løftes fram øverst og under «Før du starter», så de ikke drukner i teksten. Bare avsnitt som står der, aldri
// noe siden finner på. Høyst fem, og hvert avsnitt kortet ned.
const FL_WARN = /\b(viktig|vikitig|important|notice|stengt|closed|sagt opp|cancel+ed|restriksjon\w*|restriction|forbudt|prohibited|PP3|SP3|be aware)\b/i;
function flWarnings(text) {
  return text.split(/\n+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && FL_WARN.test(x))
    .slice(0, 5).map((x) => (x.length > 300 ? x.slice(0, 297).replace(/\s+\S*$/, '') + ' …' : x));
}
const flWarnList = (w) => `<ul class="st-fl-warn" role="list">${w.map((x) => `<li>⚠ ${esc(x)}</li>`).join('')}</ul>`;
const flCard = (fl, inner) => `<${inner ? 'div' : 'section class="card"'} class="st-fl"><h3>Beskrivelse</h3>${fl.warn?.length ? `<div class="st-fl-imp"><strong>Viktig fra beskrivelsen</strong>${flWarnList(fl.warn)}</div>` : ''}${fl.dirs?.length ? `<p class="st-fldirs">${rose(fl.dirs)}<span>Startretninger: <strong>${esc(fl.dirs.map((d) => WIND_NO[d] || d).join(' '))}</strong></span></p>` : ''}${fl.text.split(/\n+/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${esc(x)}</p>`).join('')}
  ${fl.record ? `<p><strong>Stedsrekord:</strong> ${esc(fl.record)}</p>` : ''}
  <p class="muted small">Skrevet av brukerne hos ${EXT_NAME}${/^https:\/\//.test(fl.url || '') ? ` · <a href="${esc(fl.url)}" target="_blank" rel="noopener">Se der ↗</a>` : ''}</p></${inner ? 'div' : 'section'}>`;

export { pageSearch, pageNames, pageSite };
