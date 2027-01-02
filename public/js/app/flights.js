// Flylogg: Turer og Hull i loggen.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { appState } from './state.js';
import { $, $$, CATS, esc, fmtClock, fmtDate, fmtDur, hours, nOf, num, toast, view } from './base.js';
import { LAUNCHES, SITE_IDS, nearest, siteMain, siteName } from './sites.js';
import { matchWing, wingById, wings } from './wings.js';
import { cleanup, keepFocus, pageToken } from './router.js';
import { LIST_PAGE, LOG_PARTS, VIS_TEXT, catBadge, cbx, defaultVis, growRows, flightKm, flightTitle, isMine, isOwner, missingLog, myFlights, osloDate, press, saveDefaultVis, sortFlights, totals, tripLink, visOpts } from './common.js';
import { airTogether, flightRow, flightTable } from './overview.js';
import { parseDur } from './flight.js';
import { GROUPS, groupTable } from './stats.js';
import { ownOf } from './takeoffs.js';
import { download } from './settings.js';
import { bindWho, pageClubTrips, visOf, whoSeg } from './clubtrips.js';
import { cardGrid, flightCard, sortSelect, stopCards, watchCards } from './tripcards.js';

// ---------- Turer ----------
// Søk, utvalg og plassering i lista mens du er inne på en tur (og på dagen eller flystedet derfra), så lista er som
// før når du kommer tilbake. Bare i minnet: borte når siden lastes på nytt og ved utlogging. route() tømmer den når
// du går til en annen side.
// drawRest: hundrevis av rader tar tid å tegne. De første vises straks, og resten fylles på i små porsjoner etterpå. En ny
// tegning av lista (drawing++) stopper påfyllingen av den forrige. Brukes der alle radene må finnes i siden (pilotlista,
// der søket skjuler rader). Turer kan ha flere tusen rader og tegnes i sider i stedet (growRows i common.js).
const LIST_FIRST = 60, LIST_MORE = 150;
function drawRest(tbody, list, at, row, done) {
  const mark = ++appState.drawing;
  const more = () => {
    if (mark !== appState.drawing || !tbody.isConnected) return;
    const box = document.createElement('div');
    box.innerHTML = `<table><tbody>${list.slice(at, at + LIST_MORE).map(row).join('')}</tbody></table>`;
    tbody.append(...$$('tbody > tr', box)); at += LIST_MORE;
    if (done) done();
    if (at < list.length) setTimeout(more);
  };
  setTimeout(more);
}
// ---------- Hull i loggen (Turer › Hull i loggen, #/turer/hull/<år>, js/gaps.js) ----------
// Bare egne turer, som i loggboka. Ingenting endres før piloten godtar et forslag, setter noe selv eller velger «Trenger ikke fylles ut».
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
      if (done) act = '<span class="muted small">Trenger ikke fylles ut</span>';
      else {
        if (x.fix) act += `<button class="btn sm" data-gfix="${ref}" title="Godta forslaget">Bruk: ${esc(x.fix.label)}</button>`;
        if (x.key === 'klokkeslett') act += `<a class="btn sm" href="#/tur/${f.id}">Åpne turen</a>`;
        if (x.key === 'flytid' && !f.track) act += `<span class="gapin"><input inputmode="numeric" size="5" placeholder="t:mm" data-gdur="${f.id}" aria-label="Flytid ${fmtDate(f.date)}, t:mm"><button class="btn sm" data-gset="${f.id}:flytid">Lagre</button></span>`;
        if (x.key === 'grenser' || (x.key === 'flytid' && f.track)) act += `<a class="btn sm" href="#/tur/${f.id}">Åpne turen</a>`;
      }
      return `<li class="${done ? 'okd' : ''}"><span class="gaptext">${esc(x.text)}</span><span class="gapact">${act}</span></li>`;
    }).join('');
    const wing = (wingById(f.wingId) || {}).name || f.gliderInFile || '';
    // Én knapp for hele turen: det som står igjen, trenger ikke fylles ut (eller angre det)
    const openN = all.filter((x) => !ok.has(x.key)).length, doneN = all.length - openN;
    const rowAct = (openN ? `<button class="btn sm" data-gok="${f.id}" title="Det som står igjen på turen, er ikke en feil. Det forsvinner fra lista.">Trenger ikke fylles ut</button>` : '')
      + (doneN && g.showOk ? `<button class="link" data-gundo="${f.id}">Angre «trenger ikke fylles ut»</button>` : '');
    return `<tr data-gid="${f.id}"><td class="cb">${cbx(`data-gsel="${f.id}" aria-label="Velg turen ${fmtDate(f.date)}" ${g.sel.has(f.id) ? 'checked' : ''}`)}</td>
      <td class="gaptrip">${tripLink(f.id, `<span class="nowrap">${fmtDate(f.date)}</span>${f.start ? ` <span class="muted nowrap">${fmtClock(f.start)}</span>` : ''}`)}
        <div class="muted small">${catBadge(f.category)} ${f.siteId ? esc(siteName(f.siteId)) : esc(f.launchName || 'Uten startsted')}${wing ? ' · ' + esc(wing) : ''} · ${fmtDur(f.duration)}${f.track ? '' : ' · manuell'}</div></td>
      <td><ul class="gaplist">${items}</ul>${rowAct ? `<div class="gaprowact">${rowAct}</div>` : ''}</td></tr>`;
  };
  const opt = (l) => l.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  const myW = wings().filter((w) => ownOf(w) === 'egen' && w.active), otherW = wings().filter((w) => !myW.includes(w));
  return `<div class="gaphead">
      <p class="muted small">Forslagene endrer ingenting før du godtar dem. Er det som står igjen på en tur ikke en feil, velger du «Trenger ikke fylles ut», så forsvinner turen fra lista. Turer uten spor er ikke hull: de teller i antall turer og flytid, og turene med spor brukes til analysene.</p>
      <div class="gaprow"><div class="seg" id="gk" role="group" aria-label="Hva som mangler">${[['alle', 'Alle', g.counts.total], ...Object.entries(Gaps.GROUPS).filter(([k]) => g.counts[k] || k === g.kind).map(([k, l]) => [k, l, g.counts[k]])]
        .map(([k, l, n]) => `<button data-gk="${k}" aria-pressed="${k === g.kind}" class="${k === g.kind ? 'on' : ''}">${l}<span>${n}</span></button>`).join('')}</div>
      <label class="chk"><input type="checkbox" id="gshow" ${g.showOk ? 'checked' : ''}> Vis også det som ikke trenger å fylles ut</label></div>
    </div>
    ${list.length ? `<div class="gapbulk" role="group" aria-label="De valgte turene"><b id="gseln">${nOf(g.sel.size, 'tur', 'turer')} valgt</b>
      <button class="btn sm" data-gb="fix">Godta forslagene</button>
      <select data-gb="wing" aria-label="Sett vinge på de valgte uten vinge"><option value="">Sett vinge …</option>${myW.length ? `<optgroup label="Mine vinger">${opt(myW.map((w) => [w.id, w.name]))}</optgroup>` : ''}${otherW.length ? `<optgroup label="Andre vinger">${opt(otherW.map((w) => [w.id, w.name]))}</optgroup>` : ''}</select>
      <select data-gb="site" aria-label="Sett startsted på de valgte uten startsted"><option value="">Sett startsted …</option>${opt(SITE_IDS.map((id) => [id, siteName(id)]).sort((a, b) => a[1].localeCompare(b[1], 'nb')))}</select>
      <button class="btn sm" data-gb="ok">Trenger ikke fylles ut</button></div>
    <div class="hscroll"><table class="tbl cards gaps"><thead><tr><th>${cbx(`id="gall" aria-label="Velg alle" ${rows.length && rows.every((f) => g.sel.has(f.id)) ? 'checked' : ''}`)}</th><th>Tur</th><th>Hull og forslag</th></tr></thead>
      <tbody>${rows.map(row).join('')}</tbody></table></div>
    ${list.length > rows.length ? `<div class="row-actions pad2"><button class="btn" data-gmore>Vis ${Math.min(GAP_PAGE, list.length - rows.length)} til</button> <span class="muted small">${rows.length} av ${list.length}</span></div>` : ''}`
    : `<div class="hn-empty"><p>${g.counts.total ? 'Ingen hull av denne typen i utvalget.' : 'Ingen hull i loggen i utvalget. Bra ført!'}</p></div>`}`;
}
const FLIGHT_FIELDS = ['q', 'fc', 'fy', 'fw', 'fs', 'fv', 'fl'];
async function pageFlights(arg, arg2) {
  // Klubb og Alle (?vis=): klubbturene for ett år, i js/app/clubtrips.js. Mine er loggboka under.
  if (!arg && visOf() !== 'mine') return pageClubTrips(visOf());
  const stale = pageToken(), kept = appState.flightsState && appState.flightsState.hash === location.hash ? appState.flightsState : null;
  const all = sortFlights(await myFlights());
  if (stale()) return;
  const years = [...new Set(all.map((f) => f.date.slice(0, 4)))].sort().reverse();
  const usedSites = [...new Set(all.map((f) => f.siteId).filter(Boolean))];
  view.innerHTML = `
    <header class="page-head"><h1>Turer</h1>${whoSeg('mine')}<div class="actions">
      <button class="btn" id="csv">Eksporter CSV</button><a class="btn primary" href="#/logg">＋ Logg tur</a></div></header>
    <div class="filters">
      <input type="search" id="q" placeholder="Søk i flysted, vinge, notat …" aria-label="Søk i turene">
      <select id="fc" aria-label="Gren"><option value="">Alle grener</option>${Object.entries(CATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <select id="fy" aria-label="År"><option value="">Alle år</option>${years.map((y) => `<option>${y}</option>`).join('')}</select>
      <select id="fw" aria-label="Vinge"><option value="">Alle vinger</option>${wings().map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select>
      <select id="fs" aria-label="Flysted"><option value="">Alle flysteder</option>${usedSites.map((s) => `<option value="${esc(s)}">${esc(siteName(s))}</option>`).join('')}</select>
      <select id="fv" aria-label="Synlighet"><option value="">Uansett synlighet</option>${visOpts('')}</select>
      <select id="fl" aria-label="Loggbok"><option value="">Hele loggboka</option><option value="noe">Mangler noe i loggboka</option>${Object.keys(LOG_PARTS).map((k) => `<option value="${k}">Mangler ${k}</option>`).join('')}<option value="hull">Hull i loggen (vinge, sted, flytid, tall)</option></select>
      <label class="chk"><input type="checkbox" id="ftg"> Bare med andre i lufta</label>
    </div>
    <details class="hn-fold"><summary><b>Hvem ser turene?</b> <span class="muted small">Nye turer: <span id="vnow">${esc(VIS_TEXT[defaultVis()])}</span></span></summary>
      <div> <span class="muted small">Bare meg: ingen andre. Klubben: innloggede medlemmer av klubben din. Alle i Flylogg: alle innloggede. Notater, det du lærte, vurdering og hendelser vises aldri til andre. Vingenavnet vises, og sporet med tid, posisjon og høyde, også før avgang og etter landing. Resten av sporfilen får bare du.</span></div>
      <div class="visctl">
        <label>Nye turer <select id="vdef">${visOpts(defaultVis())}</select></label>
        <label>De <b id="vn">0</b> turene i utvalget <select id="vbulk">${visOpts('')}</select></label>
        <button class="btn sm" id="vapply">Endre</button>
      </div>
    </details>
    <div class="sumrow"><div id="sum" class="sumline"></div><span class="sp"></span>
      <span id="csortbox"></span>
      <div class="seg" id="fview" role="group" aria-label="Visning av lista"><button type="button" data-fv="kort">Kort</button><button type="button" data-fv="tabell">Tabell</button></div>
      <div class="seg" id="grp" role="group" aria-label="Vis">${Object.entries(GROUPS).map(([k, [l]]) => `<button data-v="${k}">${k === 'tur' ? 'Turer' : 'Per ' + l.toLowerCase()}</button>`).join('')}</div></div>
    <section class="card flush" id="list"></section>`;
  let shown = all, together = null;
  // Hull i loggen (utvalget «hull»): gruppen som vises, om det som er merket greit vises, og de valgte turene
  const gap = { kind: 'alle', showOk: false, sel: new Set(), limit: GAP_PAGE, ctx: null, counts: null };
  // Kort eller tabell for turene (prefs.flightView, følger personen mellom enheter). Standard tabell.
  let look = Store.LS.get('prefs', {}).flightView === 'kort' ? 'kort' : 'tabell';
  let group = GROUPS[Store.LS.get('prefs', {}).flightGroup] ? Store.LS.get('prefs', {}).flightGroup : 'tur';
  const sort = { key: 'date', dir: -1, ...(Store.LS.get('prefs', {}).flightSort || {}) };
  const sortVal = {
    date: (f) => f.date + (f.start ? String(f.start).padStart(15, '0') : ''), cat: (f) => f.category || '', site: (f) => String(flightTitle(f)).toLowerCase(),
    wing: (f) => ((wingById(f.wingId) || {}).name || f.gliderInFile || '').toLowerCase(), dur: (f) => f.duration || 0, starts: (f) => f.starts || 1,
    km: (f) => flightKm(f), alt: (f) => (f.stats ? f.stats.maxAlt : -1), tg: (f) => (together && together.get(f.id) || []).length,
    src: (f) => (f.track ? f.track.format : ''), vis: (f) => f.visibility || '',
  };
  // Tom liste: enten er loggen tom, eller så treffer ikke utvalget
  const noFlights = (any) => (any ? '<div class="hn-empty"><p>Ingen turer passer med utvalget.</p><button class="btn" type="button" data-clear>Nullstill utvalget</button></div>'
    : '<div class="hn-empty"><p>Du har ingen turer i loggen ennå. Last opp sporfiler, eller skriv inn turer uten spor.</p><a class="btn primary" href="#/logg">Logg tur</a></div>');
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
    // Sider på LIST_PAGE rader (growRows). Like mange rader som før når plasseringen i lista skal beholdes: tilbake fra en
    // tur, rullet ned, eller en rad har fokus. Ellers (nytt søk eller utvalg) fra toppen.
    const keep = whole === true || window.scrollY > 200 || document.activeElement?.closest('#list td, #list .fcard');
    const tg = together || new Map(), first = Math.max(LIST_PAGE, keep ? state.shown || 0 : 0);
    appState.drawing++;
    const cards = lg !== 'hull' && group === 'tur' && look === 'kort';
    $('#grp').hidden = lg === 'hull';
    if (lg === 'hull') {
      // Tellingen per gruppe er for utvalget uten gruppevalget
      gap.counts = Gaps.count(all.filter((f) => gapOwn(f) && (!c || f.category === c) && (!y || f.date.startsWith(y)) && (!w || f.wingId === w) && (!s || f.siteId === s) && (!v || f.visibility === v)), gctx);
      const ids = new Set(shown.map((f) => f.id));
      [...gap.sel].forEach((id) => { if (!ids.has(id)) gap.sel.delete(id); });
      $('#list').innerHTML = gapTable(shown, gap);
    } else $('#list').innerHTML = !shown.length ? noFlights(all.length) : group !== 'tur' ? groupTable(shown, group) : cards ? cardGrid(shown.slice(0, first), tg) : flightTable(shown.slice(0, first), tg, sort);
    state.shown = Math.min(first, shown.length);
    if (cards && shown.length) {
      const grid = $('#list .fcards'), byId = new Map(shown.map((f) => [f.id, f]));
      watchCards(grid, byId);
      if (shown.length > first) growRows(grid, shown, first, flightCard(tg), { onMore: (n) => { state.shown = n; watchCards(grid, byId); } });
    } else {
      stopCards();
      if (lg !== 'hull' && group === 'tur' && shown.length > first) growRows($('#list tbody'), shown, first, flightRow(tg, sort), { onMore: (n) => { state.shown = n; } });
    }
    // Kortene står rett på bakgrunnen, tabellen i et kort
    $('#list').classList.toggle('card', !cards); $('#list').classList.toggle('flush', !cards); $('#list').classList.toggle('fcards-wrap', cards);
    $('#fview').hidden = lg === 'hull' || group !== 'tur';
    $('#csortbox').innerHTML = cards ? sortSelect(sort) : '';
    press($$('#fview button'), (b) => b.dataset.fv === look);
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
  $('#fview').onclick = (e) => { const b = e.target.closest('button'); if (!b || b.dataset.fv === look) return; look = b.dataset.fv; Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flightView: look }); apply(); };
  // Sorteringen på kortene: samme valg som en klikket kolonne i tabellen, og huskes likt
  $('#csortbox').addEventListener('change', (e) => {
    const [k, d] = e.target.value.split(':'); sort.key = k; sort.dir = Number(d) || -1;
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flightSort: { key: sort.key, dir: sort.dir } });
    apply();
  });
  $('#grp').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; group = b.dataset.v; Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flightGroup: group }); apply(); };
  $('#vapply').onclick = async () => {
    const v = $('#vbulk').value, list = shown.filter((f) => f.visibility !== v);
    if (!list.length) { toast('Ingen turer å endre'); return; }
    if (!confirm(`Sette ${list.length} turer til «${VIS_TEXT[v]}»?`)) return;
    let n = 0;
    await Promise.all(Array.from({ length: 6 }, async () => { while (list.length) { const f = list.pop(); f.visibility = v; f.updatedAt = Date.now(); await Store.putFlight(f); n++; } }));
    toast(`${n} turer satt til ${VIS_TEXT[v].toLowerCase()}`); apply();
  };
  // Søket venter til du slutter å skrive (hver bokstav ville tegnet lista på nytt), de andre utvalgene virker straks
  let typing = 0;
  $$('.filters input, .filters select').forEach((el) => el.addEventListener('input', el.id === 'q' ? () => { clearTimeout(typing); typing = setTimeout(() => { if (!stale()) apply(); }, 200); } : apply));
  bindWho();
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
      const f = all.find((x) => x.id === (b.dataset.gok || b.dataset.gundo));
      if (!f) return;
      const keys = b.dataset.gok ? gapKeys(f).map((x) => x.key) : Gaps.find(f, gap.ctx).filter((x) => gap.kind === 'alle' || x.group === gap.kind).map((x) => x.key);
      if (keys.length) await gapRun(b, [f], (t) => { t.gapsOk = Gaps.markOk(t, keys, !!b.dataset.gundo); t.updatedAt = Date.now(); return true; });
      return;
    }
    if (b.dataset.gset) {
      const [f] = gapFlight(b.dataset.gset);
      if (!f) return;
      const sec = parseDur($(`[data-gdur="${f.id}"]`).value);
      if (!sec) { toast('Skriv flytida som t:mm, f.eks. 1:25'); return; }
      await gapRun(b, [f], (t) => { t.duration = sec; t.updatedAt = Date.now(); return true; }, () => 'Lagret');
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
      if (!confirm(`${gap.kind === 'alle' ? 'Det som står igjen' : '«' + Gaps.GROUPS[gap.kind] + '»'} på ${nOf(n, 'tur', 'turer')} trenger ikke fylles ut?`)) return;
      await gapRun(b, sel, (t) => { const k = gapKeys(t).map((x) => x.key); if (!k.length) return false; t.gapsOk = Gaps.markOk(t, k); t.updatedAt = Date.now(); return true; }, (k) => `${nOf(k, 'tur', 'turer')} tatt ut av lista`);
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
  // shown: radene som står i tabellen, så like mange tegnes når du kommer tilbake fra en tur
  const state = appState.flightsState = { hash: location.hash, shown: kept ? kept.shown : 0 };
  apply(!!kept);
  if (kept) window.scrollTo(0, kept.top || 0);
  cleanup.push(() => { state.top = window.scrollY; });
  // Samtidig-kolonnen fylles når svaret kommer. Uten noen i lufta samtidig er lista den samme, og tegnes ikke på nytt.
  airTogether(all).then((tg) => { if (stale()) return; together = tg; if (tg.size || $('#ftg').checked || sort.key === 'tg') apply(); });
}

export { LIST_FIRST, drawRest, gapOwn, gapCtx, pageFlights };
