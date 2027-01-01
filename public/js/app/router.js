// Flylogg: ruting, menyen og vakten mot å forlate et halvferdig skjema.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { appState } from './state.js';
import { $, $$, esc, view } from './base.js';
import { APP_NAME, IN_APP, ownOnly } from './links.js';
import { pageOverview } from './overview.js';
import { pageFlights } from './flights.js';
import { pageLog } from './log.js';
import { pageFlight } from './flight.js';
import { pageCompare, pageDay } from './day.js';
import { pageDebrief, pageGathering, pageGatherings } from './debrief.js';
import { pageClub, pagePilots, pageStatus, pageUsers } from './club.js';
import { pageDevelopment, pageGlide } from './stats.js';
import { pageRecords } from './records.js';
import { addCardShares } from './snapshare.js';
import { pageGear, pageTakeoffs } from './takeoffs.js';
import { pageTasks } from './tasks.js';
import { pageComps, pageSites } from './comps.js';
import { pageMap } from './map.js';
import { pageAsk } from './ask.js';
import { pageNames, pageSearch, pageSite } from './search.js';
import { pageApp } from './pgapp.js';
import { pageClubPilots, pageSource, pageWings } from './source.js';
import { pageSettings } from './settings.js';
import { pageTowers } from './towers.js';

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
const NAV_PARENT = { debrief: 'dag', samlinger: 'dag', samling: 'dag', tur: 'turer', sammenlign: 'turer', app: 'innstillinger', kilde: 'innstillinger', brukere: 'innstillinger', status: 'innstillinger', glid: 'utstyr', startsteder: 'flysteder', stedsnavn: 'flysteder', flysted: 'flysteder', tarn: 'flysteder', klubbpiloter: 'klubb', vinger: 'klubb', piloter: 'klubb', utvikling: 'oversikt', rekorder: 'oversikt' };
function markNav(page) {
  // Debrief og samlinger ligger under Dagsvisning
  const at = NAV_PARENT[page] || page;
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
function mayLeave() {
  const q = appState.leaveGuard && appState.leaveGuard();
  if (q && !confirm(q + ' Vil du forlate siden likevel?')) return false;
  appState.leaveGuard = null; return true;
}
// Når bokmerket henter til dette vinduet, tar siden imot meldingene fra det. Byttes siden, slutter den å ta imot, og
// bokmerket stopper fordi ingenting blir lagret. Mens hentingen pågår, åpnes andre sider derfor i en ny fane, og denne
// blir stående. Har det ikke kommet noe fra bokmerket på 5 minutter, regnes hentingen som stoppet.
const flRunning = () => Date.now() - appState.flRunAt < 5 * 60e3;
appState.hashNow = location.hash; // etter at bokmerket kan ha byttet adressen over
async function navigate(e) {
  if (flRunning()) {
    const want = location.hash || '#/oversikt';
    if (pageOf(want) !== 'kilde') { history.replaceState(null, '', appState.hashNow); window.open(location.pathname + want, '_blank', 'noopener'); }
    return;
  }
  if (!mayLeave()) { history.pushState(null, '', e.oldURL); return; } // pushState gir ingen ny hashchange
  const from = appState.hashNow, before = document.activeElement; appState.hashNow = location.hash;
  // Samme side med et annet utvalg (år, område, klubb): valget som ble brukt, beholder fokus
  const keep = pageOf(from) === pageOf(appState.hashNow) ? keepFocus() : null;
  const done = route(), gen = routeGen;
  await done;
  const now = document.activeElement;
  if (gen !== routeGen || (now && now !== document.body && now !== before)) return; // forlatt, eller brukeren er i gang
  if (keep) keep();
  if (view.contains(document.activeElement)) return;
  // Tilbake fra en tur: raden den ble åpnet fra
  const row = pageOf(from) === 'tur' && pageOf(appState.hashNow) === 'turer' && $$('#list td a').find((a) => a.getAttribute('href') === from);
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
  // Vinduer over siden (Film, bildet i stort format) ligger utenfor #view og lukkes her, så de ikke blir stående over
  // neste side når piloten går tilbake eller bytter side mens et vindu er åpent
  document.querySelectorAll('body > dialog[open]').forEach((d) => d.close());
  const [, page = 'oversikt', arg, arg2] = (location.hash || '#/oversikt').split('?')[0].split('/');
  markNav(page);
  if (!/^(turer|tur|dag|flysted)$/.test(page)) appState.flightsState = null;
  view.scrollTop = 0; window.scrollTo(0, 0);
  const pages = { oversikt: pageOverview, logg: pageLog, turer: pageFlights, tur: pageFlight, dag: pageDay, debrief: pageDebrief, samlinger: pageGatherings, samling: pageGathering, klubb: pageClub, piloter: pagePilots, brukere: pageUsers, status: pageStatus, utvikling: pageDevelopment, rekorder: pageRecords, utstyr: pageGear, flysteder: pageSites, flysted: pageSite, kart: pageMap, sammenlign: pageCompare, app: pageApp, kilde: pageSource, innstillinger: pageSettings, klubbpiloter: pageClubPilots, vinger: pageWings, glid: pageGlide, startsteder: pageTakeoffs, stedsnavn: pageNames, konkurranser: pageComps, oppgaver: pageTasks, sok: pageSearch, spor: pageAsk, tarn: pageTowers };
  // Statistikken er slått sammen med oversikten og turlista. Gamle lenker sendes videre.
  if (page === 'statistikk') { location.replace('#/oversikt' + (arg ? '/' + arg : '')); return; }
  if (gen !== routeGen) return; // brukeren har gått videre imens
  if (/^(turer|flysted|klubbpiloter)$/.test(page)) prefetch3D(); // herfra åpnes gjerne en tur
  if (IN_APP && OWN_ONLY[page]) { pageOwnOnly(page); return; }
  await (page === '' ? pageOverview : Object.hasOwn(pages, page) ? pages[page] : pageUnknown)(arg, arg2);
  // Del som bilde på kortene med grafer, bare på sidene med egne turer (js/app/snapshare.js)
  if (gen === routeGen && /^(|oversikt|utvikling|glid)$/.test(page)) addCardShares(view, { what: page || 'oversikt' });
}
// Sider som bare virker på Flyloggs egen adresse: administrasjonen, stedene og koblingen til appen (docs/grunnsti.md)
const OWN_ONLY = { brukere: 'Brukere og klubber', status: 'Status for Flylogg', app: APP_NAME, stedsnavn: 'Stedsnavn' };
function pageOwnOnly(page) {
  view.innerHTML = `<header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger i Flylogg</a> › ${OWN_ONLY[page]}</h1></header>
    <section class="card"><p>Denne siden finnes bare på Flyloggs egen adresse.</p><p>${ownOnly(location.hash, 'Åpne der', 'btn primary')}</p></section>`;
}

export { cleanup, pageToken, pageOf, buildTabbar, keepFocus, mayLeave, flRunning, navigate, route };
