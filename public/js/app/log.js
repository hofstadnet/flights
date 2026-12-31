// Flylogg: Logg tur.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { appState } from './state.js';
import { $, $$, CATS, esc, fmtClock, fmtDate, fmtDur, hours, kpi, nOf, num, toast, view } from './base.js';
import { LAUNCHES, SITE_IDS, isCustomSite, loadSites, siteMain, siteName } from './sites.js';
import { SPG_RE, matchWing, wingFromFiles, wings } from './wings.js';
import { APP_NAME, EXT_NAME, REG_NAME, mapLink, srcClass } from './links.js';
import { EXT, attachNote, buildCandidate, fileHints, fromWeb, manualMatch, mergeHints, placeHint, savedVis, saveCandidate } from './import.js';
import { VIS_ICON, cbx, defaultVis, isMine, osloDate, press, sortFlights, visChosen, visEntries, visOpts } from './common.js';
import { bindInstall, installHint, takeShared, whereFiles } from './overview.js';
import { readWind, windFields } from './flight.js';
import { ownOf } from './takeoffs.js';
import { markShared } from './pgapp.js';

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
  appState.leaveGuard = () => (!$('#manual') ? '' : formNow() !== formEmpty ? 'Turen du fyller ut, er ikke lagret.'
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
    if (!again) { appState.leaveGuard = null; toast('Turen er lagret'); location.hash = '#/turer'; return; }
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
    // Flytida i raden turen kom fra (csvMin), ellers sporets flytid omtrent lik (innen 10 min eller en firedel), så to
    // ulike turer samme dag fra samme sted ikke blir én (Codex F19)
    const sameCsvTime = (f, x) => (Number.isFinite(f.csvMin) ? f.csvMin === x.minutes
      : Math.abs((f.duration || 0) - x.minutes * 60) <= Math.max(600, x.minutes * 60 * 0.25));
    // Samme dag, sted og antall starter som en slik tur, men en annen flytid og ingen csvMin (lagret før den fantes): kan
    // være samme tur. Raden lagres, med en merknad, så piloten kan ta den bort. En tur som forsvinner, merkes ikke.
    const csvMaybe = (x) => { const k = nkey(x.site); return !!k && csvTracked.some((f) => f.date === x.date && (f.starts || 1) === x.starts && nkey(f.csvSite) === k && !Number.isFinite(f.csvMin)); };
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
        || (!!k && csvTracked.some((f) => f.date === x.date && (f.starts || 1) === x.starts && nkey(f.csvSite) === k && sameCsvTime(f, x)));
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
      const maybe = !dupe && !tracked && !twin && csvMaybe(x);
      return { ...x, sel: !dupe && !tracked && !twin, dupe: dupe ? 'Finnes fra før' : tracked ? 'Finnes fra før, med spor' : twin ? 'Samme som en rad over' : '',
        maybe: maybe ? 'Samme dag og sted som en tur med spor, men annen flytid. Fjern haken hvis det er samme tur.' : '' };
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
          <td class="nowrap" data-l="Dato">${fmtDate(x.date)}${x.time ? `<div class="muted small">${x.time}</div>` : ''}</td><td data-l="Startsted">${esc(x.site || '–')}${x.dupe || x.maybe ? `<div class="note">${esc(x.dupe || x.maybe)}</div>` : ''}</td>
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
            siteId, launchName: siteId ? siteMain(siteId).name : (x.site || 'Annet'), csvSite: x.site || null, csvMin: x.minutes, landingName: x.landing || 'Hovedlanding',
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
    csvRows = []; csvInfo = null; appState.leaveGuard = null;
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
  if (appState.pendingImport) { const fs = appState.pendingImport; appState.pendingImport = null; setTimeout(() => handle(fs)); }
  else if (/^delt/.test(arg || '')) {
    // Filer delt fra en annen app (sw.js). Adressen byttes til Logg tur, så en ny innlasting ikke leter etter dem igjen.
    history.replaceState(null, '', '#/logg'); appState.hashNow = location.hash;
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
    if (appState.autoSave) { appState.autoSave = false; if (!firstImport || visChosen()) $('#saveAll')?.click(); }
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
            <label>Synlighet<select data-i="${i}" data-k="visibility">${visOpts(savedVis(c))}</select></label>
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
        <div class="seg" role="group" aria-label="Synlighet for turene som lagres">${visEntries().map(([v, t]) => { const own = sel.filter((c) => c.f.pilot.me), on = (own.length ? own : sel).every((c) => savedVis(c) === v); return `<button data-vis="${v}" class="${on ? 'on' : ''}" aria-pressed="${on}">${VIS_ICON[v]} ${t}</button>`; }).join('')}</div>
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
          <td data-l="Synlighet"><select data-i="${i}" data-k="visibility" aria-label="Synlighet">${visOpts(savedVis(c))}</select></td></tr>`; }).join('')}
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
    // Et trykk her er et valg for alle egne turer (visSet), også for turer som får et nytt spor: det som vises, lagres (savedVis)
    $$('#review [data-vis]').forEach((b) => b.onclick = () => { visAll = b.dataset.vis; cands.forEach((c) => { if (c.f.pilot.me) { c.f.visibility = visAll; c.visSet = true; } }); renderReview(); });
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
      // Uten eget valg på raden: egne turer følger fellesvalget (eller turen sporet legges til), andres er «Bare meg»
      if (el.dataset.k === 'pilotMe') { c.f.pilot.me = el.value === '1'; if (!c.visSet) { c.f.visibility = c.f.pilot.me ? (visAll || c.replaces?.visibility || defaultVis()) : 'privat'; if (c.f.pilot.me && visAll) c.visSet = true; } return renderReview(); }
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
      if (appState.sharePending) { const key = appState.sharePending; appState.sharePending = null; if (!failed.length) await markShared(key).catch(() => {}); }
      if (failed.length) { alert(`${failed.length} turer ble ikke lagret:\n` + failed.slice(0, 10).join('\n')); }
      loadSites();
      toast(`${toSave.length - dupes - failed.length} turer lagret${dupes ? `, ${dupes} fantes fra før` : ''}${used.length ? `, ${used.length} nye startsteder` : ''}${created.length ? `, ${nOf(created.length, 'ny vinge', 'nye vinger')}` : ''}`);
      appState.leaveGuard = null;
      // Én tur: åpne den med loggboka framme, så vind, vurdering og notat kan føres mens turen er fersk
      if (toSave.length === 1 && !dupes && !failed.length) { appState.askHow = toSave[0].f.id; location.hash = '#/tur/' + toSave[0].f.id; } else location.hash = '#/turer';
    }
  }
}

export { pageLog };
