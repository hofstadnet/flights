// Flylogg: felles byggesteiner for sidene: faner, merker, synlighet og lenker.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $$, esc, fmtDate, hours, num, toast, view } from './base.js';
import { appState } from './state.js';
import { siteName, startLabel } from './sites.js';
import { STATS_VIS } from './club.js';
import { avatarHtml } from './settings.js';

// ---------- Felles ----------
// Fanene øverst på sider som hører sammen. Hver fane er en egen side med egen adresse, så gamle lenker virker, og
// menyen markerer hovedsiden (NAV_PARENT). hide: faner som ikke skal vises for denne brukeren.
const PAGE_TABS = {
  oversikt: [['oversikt', 'Oversikt'], ['utvikling', 'Utvikling'], ['rekorder', 'Rekorder']],
  // Piloter: brukerne av Flylogg, og for den som har hentet klubbpiloter, samme side som klubbpilotene (#/klubbpiloter)
  klubb: [['klubb', 'Klubb'], ['piloter', 'Piloter'], ['klubbpiloter', 'Piloter'], ['vinger', 'Vinger']],
  // Startstedene som liste (med tall) og på kartet (med turene): ett sted med to visninger
  steder: [['flysteder', 'Flysteder'], ['kart', 'Kart']],
};
const pageTabs = (group, at, hide = []) => `<nav class="tabs pagetabs" aria-label="Faner i ${PAGE_TABS[group][0][1]}">${PAGE_TABS[group].filter(([k]) => !hide.includes(k))
  .map(([k, t]) => `<a class="tab${k === at ? ' active' : ''}" href="#/${k}"${k === at ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
// Én fane for piloter. Eieren og den som har hentet klubbpiloter, får dem og brukerne på samme side (#/klubbpiloter), andre får
// brukerne (#/piloter). clubs: fra Store.ext.clubs()
const hasExtPilots = (clubs = []) => !!Store.me?.owner || clubs.some((c) => c.pilots > 0);
const clubTabs = (at, clubs = []) => hasExtPilots(clubs) ? pageTabs('klubb', at === 'piloter' ? 'klubbpiloter' : at, ['piloter']) : pageTabs('klubb', at, ['klubbpiloter', 'vinger']);
// Samme person i Flylogg og blant klubbpilotene: én pilotside med to faner, i stedet for to sider med en knapp mellom.
// at: 'bruker' eller 'kilde'. extName er HTML-escapet.
const pilotTabs = (userId, extId, at, extName) => `<nav class="tabs pagetabs pilottabs" aria-label="Faner for piloten">${[
  ['bruker', `#/piloter/${encodeURIComponent(userId)}`, 'I Flylogg'], ['kilde', `#/klubbpiloter/${encodeURIComponent(extId)}`, `Alle turene (${extName})`]]
  .map(([k, href, t]) => `<a class="tab${k === at ? ' active' : ''}" href="${href}"${k === at ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
// Valget «Hvem sine turer», likt på alle sider: Alle, Klubb, Mine i den rekkefølgen, med samme ord. vals: verdien hver
// knapp har på siden (den som er standard, er ofte ''); mangler en, får den ingen knapp. Klubb er skjult til klubb er sann
// (eier og den med clubflights). Standard: Alle på sider om steder, kart og rekorder, Mine på sider om egen logg.
// Knappene har data-vis med verdien, class on og aria-pressed som de andre knapperadene (.seg).
const SCOPE = [['alle', 'Alle'], ['klubb', 'Klubb'], ['mine', 'Mine']];
const scopeSeg = (id, on, vals, { klubb = false, titles = {} } = {}) => `<div class="seg scope" id="${id}" role="group" aria-label="Hvem sine turer">${SCOPE
  .filter(([k]) => k in vals).map(([k, t]) => { const v = vals[k]; return `<button type="button" data-vis="${esc(v)}" class="${v === on ? 'on' : ''}" aria-pressed="${v === on}"${k === 'klubb' && !klubb && v !== on ? ' hidden' : ''}${titles[k] ? ` title="${esc(titles[k])}"` : ''}>${t}</button>`; }).join('')}</div>`;
// Brukerne av Flylogg som viser statistikken sin for deg (fra Store.members.pilots)
const usersTable = (pilots) => pilots.length ? `<table class="tbl rows"><thead><tr><th></th><th>Pilot</th><th>Klubb</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th><th class="r">Lengste</th><th>Siste tur</th></tr></thead><tbody>
    ${pilots.map((p) => `<tr data-href="#/piloter/${encodeURIComponent(p.id)}" class="${p.me ? 'mine' : ''}"><td class="avcell" data-m="v">${avatarHtml(p.id, p.avatar, p.name, 'sm')}</td>
      <td data-m="a" data-go><a class="rowlink" href="#/piloter/${encodeURIComponent(p.id)}"><b>${esc(p.name)}</b></a>${p.me ? ` <span class="muted small">(${esc(STATS_VIS[p.statsVis])})</span>` : ''}</td><td>${esc(p.club || '–')}</td>
      <td class="r" data-m="b" data-u="${p.n === 1 ? 'tur' : 'turer'}">${p.n}</td><td class="r" data-u="timer">${hours(p.sec)}</td><td class="r" data-u="km XC">${num(p.km, 0)}</td><td class="r${p.best ? '' : ' m-hide'}" data-l="Lengste">${p.best ? num(p.best, 1) + ' km' : '–'}</td>
      <td class="nowrap" data-l="Siste">${p.last ? fmtDate(p.last) : '–'}</td></tr>`).join('')}</tbody></table>` : '<p class="hn-empty">Ingen piloter viser statistikken sin ennå.</p>';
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
const flightTitle = (f) => `${esc(f.siteId ? siteName(f.siteId) : startLabel(f.launchName) || 'Startsted ikke oppgitt')}`;
// Hike & fly: valgt på turen, ellers automatisk når sporet viser minst 100 m stigning til fots over 300 m før start
const isHike = (f) => f.hike === 'ja' ? true : f.hike === 'nei' ? false : !!(f.stats?.hike && f.stats.hike.gain >= 100 && f.stats.hike.d >= 300 && f.stats.hike.sec < 6 * 3600);
const hikeBadge = (f) => isHike(f) ? ' <span class="badge hike" title="Hike & fly">H&amp;F</span>' : '';
// Turen har et bilde fra piloten (klubbturene fra kilden, src/extphotos.js). Bare et lite bildeikon i listene, ingen tekst.
const photoIcon = (f) => (f && f.photo ? ' <svg class="photo-ic" viewBox="0 0 16 16" role="img" aria-label="Har bilde"><title>Har bilde</title><rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><circle cx="5.5" cy="6.5" r="1.4"/><path d="M2 12.5 6.5 8.5 9 10.5 11.5 8 14 10.5"/></svg>' : '');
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

// Lange lister (flere tusen turer) tegnes i sider: de første `at` radene står alt i tbody, og neste side legges til
// når knappen «Vis N til» under tabellen kommer nær skjermen, eller når den trykkes. Radene som ikke er tegnet, finnes
// ikke i siden, så en mobil med 5 000 turer har like lite å tegne og holde styr på som en med 100. Søk og utvalg
// gjelder hele lista (de lages fra dataene, ikke fra radene). En ny tegning (appState.drawing++) stopper den forrige.
// onMore(n) får antallet rader som står i tabellen etter hver side, så siden kan tegne like mange når du kommer tilbake.
const LIST_PAGE = 100;
// tbody kan også være en annen beholder (turkortene): da er hvert element fra row(f) ett barn av den.
function growRows(tbody, list, at, row, { page = LIST_PAGE, onMore = null } = {}) {
  const mark = ++appState.drawing;
  if (!tbody || at >= list.length) return;
  const rows = tbody.tagName === 'TBODY', after = rows ? tbody.closest('table') : tbody;
  const foot = document.createElement('p'), btn = document.createElement('button'), info = document.createElement('span');
  foot.className = 'pad2 listmore'; btn.type = 'button'; btn.className = 'btn sm'; info.className = 'muted small';
  foot.append(btn, ' ', info);
  (after.closest('.hscroll') || after).after(foot);
  const label = () => { btn.textContent = `Vis ${num(Math.min(page, list.length - at))} til`; info.textContent = `${num(at)} av ${num(list.length)}`; };
  // Nær skjermen: 1,5 skjermhøyder før knappen synes, så radene er der før du ruller fram til dem
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) more(); }, { rootMargin: '0px 0px 150% 0px' }) : null;
  function more() {
    if (mark !== appState.drawing || !tbody.isConnected) { io?.disconnect(); return; }
    const box = document.createElement('div');
    const html = list.slice(at, at + page).map(row).join('');
    if (rows) { box.innerHTML = `<table><tbody>${html}</tbody></table>`; tbody.append(...$$('tbody > tr', box)); }
    else { box.innerHTML = html; tbody.append(...box.children); }
    at = Math.min(list.length, at + page);
    if (onMore) onMore(at);
    if (at >= list.length) { io?.disconnect(); foot.remove(); return; }
    label();
    // Står knappen fortsatt nær skjermen (høy skjerm, korte rader), kommer neste side når den observeres på nytt
    if (io) { io.unobserve(foot); io.observe(foot); }
  }
  btn.onclick = more;
  label();
  if (io) io.observe(foot);
}

export { LIST_PAGE, growRows, scopeSeg, pageTabs, pilotTabs, hasExtPilots, clubTabs, usersTable, extPilotOf, foldCard, bindFolds, flightTitle, isHike, hikeBadge, photoIcon, catBadge, flightKm, totals, isMine, pilotHrefOf, siteHrefOf, dayHrefOf, nameLink, VIS_TEXT, VIS_ICON, visBadge, defaultVis, visChosen, firstVisChoice, saveDefaultVis, visEntries, visOpts, isOwner, myFlights, osloDate, LOG_PARTS, missingLog, sortFlights, cbx, press, tripLink };
