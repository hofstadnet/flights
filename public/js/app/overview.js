// Flylogg: Oversikt, appen på telefonen og turtabellen.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, $$, esc, fmtClock, fmtDate, fmtDur, hours, kpi, nOf, num, toast, view } from './base.js';
import { siteMain } from './sites.js';
import { wingById, wingLink, wings } from './wings.js';
import { pageToken } from './router.js';
import { VIS_TEXT, bindFolds, catBadge, defaultVis, flightTitle, foldCard, hikeBadge, isMine, myFlights, pageTabs, saveDefaultVis, sortFlights, totals, tripLink, visBadge, visOpts } from './common.js';
import { gapCtx, gapOwn } from './flights.js';
import { agg, averagesHtml, bindDist, recordsHtml } from './stats.js';
import { ownOf, siteLink } from './takeoffs.js';
import { IN_APP } from './links.js';
import { sortHead } from './source.js';
import { reminders } from './gearplan.js';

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
// Service workeren (sw.js) tar imot filer som deles til Flylogg, og lar siden åpne uten nett (beslutning 0019 og 0045).
// Adressen er fast og godtas av Trusted Types-policyen.
// Filer fra en deling som aldri ble lest inn, kastes etter et døgn (også om Logg tur ikke åpnes)
if (!/^#\/logg\/delt/.test(location.hash)) takeShared(true).catch(() => {});
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker', e.message));
}
// Velkomst til en ny bruker uten turer. Står til første tur er lagret. Inne i den samlede siden står stegene (klubb og
// synlighet) i «Kom i gang» på I dag, så her står bare opplastingen, som ikke kan gjøres der.
function welcomeHtml() {
  const club = !!Store.me?.club;
  if (IN_APP) return `<section class="card welcome" aria-labelledby="wtitle"><h2 id="wtitle">Last opp turene dine</h2>
    <div><p>Dra hele mappa eller arkivet fra appen eller instrumentet. Startsted, landing og vinge kobles automatisk. <a class="btn primary sm" href="#/logg">Last opp spor</a></p>${whereFiles(false)}</div>
    <p class="muted small">Klubb og hvem som ser turene velger du under <a href="../">Kom i gang på I dag</a>.</p></section>`;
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
  const all = sortFlights(await myFlights());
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
  // Utstyr som er forfalt eller snart skal sjekkes eller pakkes om (js/app/gearplan.js)
  const warn = reminders(wings().filter((w) => ownOf(w) === 'egen'), Store.LS.get('gear', []), (id) => all.filter((f) => f.wingId === id), new Date().toISOString().slice(0, 10));
  const label = isAll ? 'alle år' : period;
  const recs = recordsHtml(list);
  // Hull i loggen i perioden: antallet turer per gruppe (js/gaps.js), og lenken til utvalget under Turer
  const gaps = Gaps.count(list.filter(gapOwn), gapCtx(all));
  const gapText = Object.entries(Gaps.GROUPS).filter(([k]) => gaps[k]).map(([k, l]) => `${l.toLowerCase()} ${num(gaps[k])}`).join(', ');
  if (!all.length) {
    view.innerHTML = `${pageTabs('oversikt', 'oversikt')}
      <header class="page-head"><h1>Hei, ${esc(Store.LS.get('session', {}).name || 'pilot')}</h1><div class="actions"><a class="btn primary" href="#/logg">＋ Logg tur</a></div></header>
      ${welcomeHtml()}`;
    if ($('#wvis')) $('#wvis').onchange = (e) => saveDefaultVis(e.target, () => toast('Nye turer: ' + VIS_TEXT[e.target.value].toLowerCase()));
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
    <p class="muted small ov-more" id="ovmore">Dette er dine turer. Det samme for klubben og alle:
      <a href="#/klubb/${isAll ? 'alle' : esc(period)}">Klubb, ${esc(label)}</a> · <a href="#/utvikling/${isAll ? 'all' : period === nowY ? 'year' : 'all'}?vis=alle">Utvikling for alle</a> · <a href="#/flysteder">Flysteder</a></p>
    ${warn.length ? `<div class="alert">⚠ ${warn.slice(0, 4).map((x) => `<b>${esc(x.title)}</b>: ${esc(x.note)}`).join(' · ')}${warn.length > 4 ? ` · ${nOf(warn.length - 4, 'til', 'til')}` : ''} <a href="#/utstyr">Utstyr</a></div>` : ''}
    ${gaps.total ? `<p class="gaptodo"><span aria-hidden="true">⚠</span> ${nOf(gaps.total, 'tur', 'turer')} ${isAll ? '' : 'i ' + period + ' '}har hull i loggen (${gapText}). <a href="#/turer/hull${isAll ? '' : '/' + period}">Rett hullene</a></p>` : ''}
    ${milestonesHtml(all)}
    ${recs ? `<section class="records one-row" id="recs">${recs}</section>
      <div class="recmore"><button class="link" id="recall" aria-expanded="false" aria-controls="recs">Vis alle rekorder${isAll ? '' : ' i ' + period}</button>
        ${Store.me?.owner || Store.me?.extRead ? ' · <a href="#/rekorder">Rekordene for alle og klubben</a> · <a href="#/turer?vis=klubb">Klubbturene</a>' : ''}</div>` : ''}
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
      <td class="fwing${(wingById(f.wingId) || {}).name || f.gliderInFile ? '' : ' m-hide'}" title="${esc((wingById(f.wingId) || {}).name || f.gliderInFile || '')}">${wingLink(esc((wingById(f.wingId) || {}).name || f.gliderInFile || '–'), (wingById(f.wingId) || {}).model, { vinge: f.wingId })}</td>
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

export { whereFiles, takeShared, installHint, bindInstall, pageOverview, realFlight, rememberAirMany, airTogether, togetherCell, mHide, flightRow, flightTable };
