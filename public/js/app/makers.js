// Produsentene i Klubb › Vinger: oversikten over produsentene (#/vinger/produsenter), siden for én produsent
// (#/vinger/produsent/<slug>) og linja med produsenten og generasjonene øverst på modellsiden (#/vinger/<id>).
//
// Produsenten, hjemlandet, logoen, modellene og generasjonene kommer fra vingeregisteret (/api/wings/makers,
// src/makerinfo.js). Tallene (turer, timer, piloter og land) kommer fra klubbvingene (/api/ext/wings), som bare eieren
// og de med rettigheten clubflights får, og regnes sammen her i nettleseren. Uten dem viser sidene bare registeret.
// Logoen er produsentens eget merke og står bare for å vise hvem produsenten er. Uten logo står navnet som tekst.
import { $, $$, esc, fmtDate, hours, kpi, num, view } from './base.js';
import { wings } from './wings.js';
import { byVal, flCountry, saveWingList, sortClick, sortHead } from './source.js';
import { whereCard } from './whoflies.js';

// Nordiske land hos kilden (samme som NORDIC i src/makerinfo.js)
const NORDIC = new Set(['160', '203', '57', '72', '98', '201', '70', '85']);
const REGIONS = [['norge', 'Norge'], ['norden', 'Norden'], ['verden', 'Verden']];
const inRegion = (r, cid) => r === 'verden' || (r === 'norge' ? String(cid) === '160' : NORDIC.has(String(cid)));
// Turene med en modell i området: alle turene for verden, ellers summen av landene (de 20 største per modell)
const tripsIn = (w, r) => (r === 'verden' ? w.n || 0 : (w.countries || []).reduce((x, [cid, n]) => x + (inRegion(r, cid) ? n : 0), 0));
const KIND = { PG: 'Paraglider', TANDEM: 'Tandem', SPG: 'Speed', PPG: 'Paramotor' };
const CLS = { A: 'EN-A', B: 'EN-B', C: 'EN-C', D: 'EN-D', CCC: 'CCC', T: 'Tandem', S: 'Speed', M: 'Mini', X: 'Akro', P: 'Paramotor' };
const GEAR = { harness: 'Seler', reserve: 'Nødskjermer' };
const OWN_GEAR = { sele: 'Sele', reserve: 'Nødskjerm' };

const makerHref = (slug) => '#/vinger/produsent/' + encodeURIComponent(slug);
const modelHref = (id) => '#/vinger/' + encodeURIComponent(id);
const slugOf = (id) => String(id || '').split('.')[0];
const clsOf = (m) => (m.cls ? `${esc(CLS[m.cls] || m.cls)}${m.checked ? '' : '<span class="muted" title="Klassen er ikke kontrollert mot produsentens side eller sertifikatet">?</span>'}` : '<span class="muted">–</span>');
const region = () => ((Store.LS.get('prefs', {}).wingList || {}).region || 'verden');
const saveRegion = (r) => saveWingList({ region: r });
const regionSeg = (r) => `<div class="seg" data-mreg role="group" aria-label="Hvor">${REGIONS.map(([k, t]) => `<button type="button" data-v="${k}" class="${r === k ? 'on' : ''}" aria-pressed="${r === k}">${t}</button>`).join('')}</div>`;
const bindRegion = (draw) => $$('[data-mreg] button').forEach((b) => b.onclick = () => { saveRegion(b.dataset.v); $$('[data-mreg] button').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); draw(b.dataset.v); });
const REGION_NOTE = 'Turene er fra pilotene i de norske klubbene, så Verden betyr hvor norske klubbpiloter har fløyet. Norden er Norge, Sverige, Danmark, Finland, Island, Svalbard, Færøyene og Grønland.';

/** Logoen til produsenten på lys eller mørk flate, eller navnet som tekst. size: 'sm' i tabeller, 'lg' øverst på siden. */
function makerLogo(m, size = 'sm') {
  if (!m) return '';
  return m.logo ? `<span class="mlogo mlogo-${size} mlogo-${m.bg === 'dark' ? 'dark' : 'light'}"><img src="${esc(m.logo)}" alt="${esc(m.name)}" loading="lazy" decoding="async"></span>`
    : `<span class="mlogo mlogo-${size} mlogo-text">${esc(m.name)}</span>`;
}

// Klubbvingene (tallene), eller null for dem som ikke har dem
// Med klubbene og fylkene per modell (?more=1), og klubbnavnene på lista (clubs)
const clubWings = () => Store.ext.wingsMore().then((d) => (d && !d.error ? Object.assign(d.wings || [], { clubs: d.clubs || [] }) : null)).catch(() => null);

/** Oversikten over produsentene: logo, land, modeller og turene i området. */
async function pageMakers(tabs, stale) {
  const [makers, ws] = await Promise.all([Store.wingMakers().catch((e) => ({ error: e.message })), clubWings()]);
  if (stale()) return;
  if (makers.error) { view.innerHTML = tabs + `<section class="card"><p class="bad">Kunne ikke hente produsentene: ${esc(makers.error)}</p></section>`; return; }
  const bySlug = new Map();
  for (const w of ws || []) { const s = slugOf(w.id); const l = bySlug.get(s) || []; l.push(w); bySlug.set(s, l); }
  const st = { sort: ws ? 'n' : 'name', dir: ws ? -1 : 1 };
  view.innerHTML = `${tabs}<header class="page-head"><h1><a class="crumb" href="#/vinger">Vinger</a> › Produsenter</h1><span class="muted">${num(makers.length)} produsenter i vingeregisteret</span></header>
    <section class="card flush"><div class="card-head pad"><h2>Produsentene</h2><span class="sp"></span>
      <input id="mq" type="search" placeholder="Søk etter produsent eller land" aria-label="Søk etter produsent">${ws ? regionSeg(region()) : ''}</div>
      <div id="ml"></div>
      <p class="muted small pad">Hjemlandet er der produsenten har hovedkontoret. Logoene er produsentenes egne merker, hentet fra sidene deres, og står bare for å vise hvem produsenten er.${ws ? ' ' + REGION_NOTE : ''} Klikk på en kolonne for å sortere.</p></section>`;
  const draw = (r = region()) => {
    const q = ($('#mq').value || '').trim().toLowerCase();
    const rows = makers.filter((m) => !q || `${m.name} ${(m.aka || []).join(' ')} ${m.country || ''}`.toLowerCase().includes(q)).map((m) => {
      const l = bySlug.get(m.slug) || [];
      const n = l.reduce((x, w) => x + tripsIn(w, r), 0);
      const top = l.reduce((b, w) => { const t = tripsIn(w, r); return t > (b ? b.t : 0) ? { w, t } : b; }, null);
      return { ...m, n, used: l.filter((w) => tripsIn(w, r) > 0).length, sec: r === 'verden' ? l.reduce((x, w) => x + (w.sec || 0), 0) : null, top };
    });
    const tot = rows.reduce((x, m) => x + m.n, 0) || 1;
    const val = { name: (m) => m.name, country: (m) => m.country || '', share: (m) => m.n, top: (m) => (m.top ? m.top.w.model || '' : '') };
    const cmp = byVal(val[st.sort] || ((m) => m[st.sort] || 0), st.dir);
    rows.sort((a, b) => cmp(a, b) || b.n - a.n || a.name.localeCompare(b.name, 'nb'));
    const COLS = [['name', 'Produsent'], ['country', 'Land'], ['models', 'Modeller', 'r', 'Modeller i vingeregisteret'], ...(ws ? [['used', 'I bruk', 'r', 'Modeller med turer i området'], ['n', 'Turer', 'r'], ['share', 'Andel', '', 'Andel av turene i området'], ['top', 'Mest flydd', '', 'Modellen med flest turer i området']] : [])];
    $('#ml').innerHTML = `<div class="hscroll"><table class="tbl mtbl"><thead><tr>${sortHead(COLS, st, 'ms')}</tr></thead><tbody>
      ${rows.map((m) => { const pct = Math.round((m.n / tot) * 1000) / 10; return `<tr data-href="${esc(makerHref(m.slug))}"><td data-l="Produsent"><a class="rowlink mname" href="${esc(makerHref(m.slug))}">${makerLogo(m)}<b>${esc(m.name)}</b></a>${m.gone ? ' <span class="muted small">finnes ikke lenger</span>' : ''}</td>
        <td data-l="Land">${esc(m.country || '–')}</td><td class="r" data-l="Modeller">${num(m.models)}</td>
        ${ws ? `<td class="r" data-l="I bruk">${num(m.used)}</td><td class="r" data-l="Turer">${num(m.n)}</td><td class="nowrap" data-l="Andel"><meter class="wshare" min="0" max="100" value="${pct}" aria-hidden="true"></meter> ${num(pct, 1)} %</td>
        <td data-l="Mest flydd">${m.top ? `<a href="${esc(modelHref(m.top.w.id))}">${esc(m.top.w.model || m.top.w.name)}</a> <span class="muted small">${num(m.top.t)}</span>` : '<span class="muted">–</span>'}</td>` : ''}</tr>`; }).join('')}
      </tbody></table></div>`;
    $$('#ml [data-ms]').forEach((b) => b.onclick = () => { sortClick(st, b.dataset.ms, ['name', 'country', 'top']); draw(); });
  };
  $('#mq').oninput = () => draw();
  bindRegion(draw);
  draw();
}

/** Siden for én produsent: logo, land, tallene, hvor de flys, modellene, generasjonene, og seler og nødskjermer. */
async function pageMaker(slug, tabs, stale) {
  const [d, ws] = await Promise.all([Store.wingMaker(slug).catch((e) => ({ error: e.message })), clubWings()]);
  if (stale()) return;
  if (d.error) { view.innerHTML = tabs + `<section class="card"><p class="bad">${esc(d.error)}</p><p><a href="#/vinger/produsenter">Alle produsenter</a></p></section>`; return; }
  const m = d.maker, stats = new Map((ws || []).filter((w) => slugOf(w.id) === slug).map((w) => [w.id, w]));
  const famOf = new Map();
  for (const f of d.families) f.ids.forEach((id, i) => famOf.set(id, { f, i }));
  const name = (id) => (d.models.find((x) => x.id === id) || {}).model || id;
  // Egne seler og nødskjermer under Utstyr med produsentens navn i navnet, og egne vinger koblet til modellene
  const mine = Store.LS.get('gear', []).filter((g) => OWN_GEAR[g.type] && ` ${String(g.name || '').toLowerCase()} `.includes(` ${m.name.toLowerCase()} `));
  const myWings = wings().filter((w) => w.model && slugOf(w.model) === slug);
  const st = { kind: '', sort: ws ? 'n' : 'year', dir: -1, q: '', all: !ws, allFam: false };
  const kinds = [...new Set(d.models.map((x) => x.kind))];

  const facts = [m.country ? `<span>Hjemland <b>${esc(m.country)}</b></span>` : '', `<span><b>${num(d.models.length)}</b> modeller i vingeregisteret</span>`,
    d.families.length ? `<span><b>${num(d.families.length)}</b> modeller med flere generasjoner</span>` : '',
    m.site ? `<a href="${esc(m.site)}" target="_blank" rel="noopener noreferrer">Produsentens side ↗</a>` : '', m.gone ? '<span class="muted">Produsenten finnes ikke lenger</span>' : '', m.note ? `<span class="muted">${esc(m.note)}</span>` : ''].filter(Boolean).join('');
  view.innerHTML = `${tabs}<header class="page-head"><h1><a class="crumb" href="#/vinger">Vinger</a> › <a class="crumb" href="#/vinger/produsenter">Produsenter</a> › ${esc(m.name)}</h1></header>
    <section class="card mhead">${makerLogo(m, 'lg')}<div class="mfacts">${facts}</div></section>
    ${ws ? `<div class="mreg-bar">${regionSeg(region())}</div><section class="kpis" id="mkpi"></section>
      <section class="card flush"><div class="card-head pad"><h2>Hvor de flys</h2></div><div id="mland"></div><p class="muted small pad">${REGION_NOTE}</p></section>
      ${makerWhere(stats, ws.clubs)}` : ''}
    ${d.families.length ? `<section class="card flush"><div class="card-head pad"><h2>Generasjoner</h2></div><div id="mfam"></div>
      <p class="muted small pad">Modellene med samme navn og nytt nummer, eldste først.${ws ? ' Tallet er turene i området, og de som flys mest, står først.' : ''}</p></section>` : ''}
    <section class="card flush"><div class="card-head pad"><h2>Modellene</h2><span class="sp"></span>
      <input id="mmq" type="search" placeholder="Søk etter modell" aria-label="Søk etter modell">
      ${kinds.length > 1 ? `<select id="mmk" aria-label="Gren"><option value="">Alle grener</option>${kinds.map((k) => `<option value="${esc(k)}">${esc(KIND[k] || k)}</option>`).join('')}</select>` : ''}</div>
      <div id="mmodels"></div>
      <p class="muted small pad">Året er året modellen kom, eller året for den første testen. Klasse med spørsmålstegn er ikke kontrollert mot produsentens side eller sertifikatet.${ws ? ' Tallene gjelder turene i området over.' : ''} Klikk på en kolonne for å sortere.</p></section>
    ${gearCard(d.gear, mine, myWings, m)}`;

  const draw = (r = region()) => {
    // Tallene for produsenten i området
    const rows = d.models.map((x) => { const w = stats.get(x.id); return { ...x, w, n: w ? tripsIn(w, r) : 0, pilots: w ? w.pilots || 0 : 0, sec: w ? w.sec || 0 : 0 }; });
    if (ws) {
      const used = rows.filter((x) => x.n > 0), n = used.reduce((a, x) => a + x.n, 0);
      const top = used.reduce((b, x) => (x.n > (b ? b.n : 0) ? x : b), null);
      const last = [...stats.values()].reduce((b, w) => (w.last && (!b || w.last > b.last) ? w : b), null);
      const longest = [...stats.values()].reduce((b, w) => ((w.maxKm || 0) > (b ? b.maxKm || 0 : 0) ? w : b), null);
      $('#mkpi').innerHTML = kpi('Turer', num(n), r === 'verden' ? hours(used.reduce((a, x) => a + x.sec, 0)) + ' t' : REGIONS.find(([k]) => k === r)[1])
        + kpi('Modeller i bruk', num(used.length), `av ${num(d.models.length)}`)
        + kpi('Mest flydd', top ? `<a href="${esc(modelHref(top.id))}">${esc(top.model)}</a>` : '–', top ? nTrips(top.n) : '')
        + kpi('Lengste tur', longest && longest.maxKm ? (longest.longest ? `<a href="#/tur/x-${encodeURIComponent(longest.longest)}">${num(longest.maxKm, 0)} km</a>` : num(longest.maxKm, 0) + ' km') : '–', longest && longest.maxKm ? esc(longest.model || longest.name) : '')
        + kpi('Siste tur', last ? (last.lastTrip ? `<a href="#/tur/x-${encodeURIComponent(last.lastTrip)}">${fmtDate(last.last)}</a>` : fmtDate(last.last)) : '–', last ? esc(last.model || last.name) : '');
      drawLands(r);
    }
    drawModels(rows);
    drawFamilies(rows);
  };
  const nTrips = (n) => `${num(n)} ${n === 1 ? 'tur' : 'turer'}`;
  // Landene turene med produsentens vinger er fløyet i, summert over modellene
  const drawLands = (r) => {
    const lands = new Map();
    for (const w of stats.values()) for (const [cid, n] of w.countries || []) if (inRegion(r, cid)) { const l = lands.get(cid) || { n: 0, top: null, topN: 0 }; l.n += n; if (n > l.topN) { l.top = w; l.topN = n; } lands.set(cid, l); }
    const all = [...lands].sort((a, b) => b[1].n - a[1].n), tot = all.reduce((x, [, l]) => x + l.n, 0) || 1;
    $('#mland').innerHTML = !all.length ? '<p class="hn-empty">Ingen turer i området ennå.</p>' : `<div class="hscroll"><table class="tbl"><thead><tr><th>Land</th><th class="r">Turer</th><th>Andel</th><th>Mest flydd</th></tr></thead><tbody>
      ${all.slice(0, 40).map(([cid, l]) => { const pct = Math.round((l.n / tot) * 1000) / 10; return `<tr><td data-l="Land"><b>${esc(flCountry(cid))}</b></td><td class="r" data-l="Turer">${num(l.n)}</td>
        <td class="nowrap" data-l="Andel"><meter class="wshare" min="0" max="100" value="${pct}" aria-hidden="true"></meter> ${num(pct, 1)} %</td>
        <td data-l="Mest flydd"><a href="${esc(modelHref(l.top.id))}">${esc(l.top.model || l.top.name)}</a> <span class="muted small">${num(l.topN)}</span></td></tr>`; }).join('')}</tbody></table></div>`;
  };
  const drawModels = (rows0) => {
    const q = st.q.trim().toLowerCase();
    const match = rows0.filter((x) => (!st.kind || x.kind === st.kind) && (!q || x.model.toLowerCase().includes(q)));
    // Med tallene vises først modellene med turer i området; søk og «Vis alle» tar med resten
    const used = match.filter((x) => x.n > 0).length;
    const rows = st.all || q || !used ? match : match.filter((x) => x.n > 0);
    const val = { model: (x) => x.model, cls: (x) => x.cls || '', gen: (x) => (famOf.get(x.id) ? famOf.get(x.id).f.base : ''), last: (x) => (x.w && x.w.last) || '', link: (x) => (x.link ? 1 : 0) };
    const cmp = byVal(val[st.sort] || ((x) => x[st.sort] || 0), st.dir);
    rows.sort((a, b) => cmp(a, b) || b.n - a.n || (b.year || 0) - (a.year || 0) || a.model.localeCompare(b.model, 'nb'));
    const COLS = [['model', 'Modell'], ['cls', 'Klasse'], ['year', 'År', 'r', 'Året modellen kom, eller året for den første testen'], ['gen', 'Generasjon'], ...(ws ? [['pilots', 'Piloter', 'r'], ['n', 'Turer', 'r'], ['sec', 'Timer', 'r'], ['last', 'Siste', '', 'Siste tur med modellen']] : []), ['link', 'Hos produsenten']];
    $('#mmodels').innerHTML = !rows.length ? '<p class="hn-empty">Ingen modeller med det navnet.</p>' : `<div class="hscroll"><table class="tbl"><thead><tr>${sortHead(COLS, st, 'mms')}</tr></thead><tbody>
      ${rows.map((x) => { const fam = famOf.get(x.id); return `<tr data-href="${esc(modelHref(x.id))}"><td data-l="Modell"><a class="rowlink" href="${esc(modelHref(x.id))}"><b>${esc(x.model)}</b></a>${x.kind !== 'PG' ? ` <span class="badge">${esc(KIND[x.kind] || x.kind)}</span>` : ''}${myWings.some((w) => w.model === x.id) ? ' <span class="badge" title="Du har denne under Utstyr">din</span>' : ''}</td>
        <td data-l="Klasse">${clsOf(x)}</td><td class="r" data-l="År">${x.year || '<span class="muted">–</span>'}</td>
        <td data-l="Generasjon">${fam ? `${esc(fam.f.base)} · ${fam.i + 1} av ${fam.f.ids.length}` : '<span class="muted">–</span>'}</td>
        ${ws ? `<td class="r" data-l="Piloter">${x.pilots ? num(x.pilots) : '–'}</td><td class="r" data-l="Turer">${x.n ? num(x.n) : '–'}</td><td class="r" data-l="Timer">${x.sec ? hours(x.sec) : '–'}</td>
        <td class="nowrap" data-l="Siste">${x.w && x.w.last ? (x.w.lastTrip ? `<a href="#/tur/x-${encodeURIComponent(x.w.lastTrip)}">${fmtDate(x.w.last)}</a>` : fmtDate(x.w.last)) : '–'}</td>` : ''}
        <td data-l="Hos produsenten">${x.link ? `<a class="small" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${/\.pdf(\b|$)/i.test(x.link) ? 'PDF' : 'Side'} ↗</a>` : '<span class="muted">–</span>'}</td></tr>`; }).join('')}
      </tbody></table></div>${rows.length < match.length ? `<p class="pad"><button type="button" class="btn sm" id="mmall">Vis alle ${num(match.length)} modellene</button> <span class="muted small">${num(rows.length)} med turer i området</span></p>` : ''}`;
    if ($('#mmall')) $('#mmall').onclick = () => { st.all = true; drawModels(rows0); };
    $$('#mmodels [data-mms]').forEach((b) => b.onclick = () => { sortClick(st, b.dataset.mms, ['model', 'cls', 'gen']); drawModels(rows0); });
  };
  const drawFamilies = (rows) => {
    if (!$('#mfam')) return;
    const byId = new Map(rows.map((x) => [x.id, x]));
    const fams = d.families.map((f) => ({ f, n: f.ids.reduce((a, id) => a + ((byId.get(id) || {}).n || 0), 0) })).sort((a, b) => b.n - a.n || a.f.base.localeCompare(b.f.base, 'nb'));
    const shown = st.allFam ? fams : fams.slice(0, 12);
    $('#mfam').innerHTML = `<div class="mfams">${shown.map(({ f, n }) => `<div class="mfam"><b>${esc(f.base)}</b>${ws ? ` <span class="muted small">${nTrips(n)}</span>` : ''}
      <div class="chips">${f.ids.map((id) => { const x = byId.get(id) || {}; return `<a class="chip${x.n ? '' : ' chip-off'}" href="${esc(modelHref(id))}" title="${esc(name(id))}${x.year ? ' · ' + x.year : ''}${ws ? ' · ' + nTrips(x.n || 0) : ''}">${esc(name(id))}${x.year ? ` <span class="muted">${x.year}</span>` : ''}</a>`; }).join('')}</div></div>`).join('')}</div>${shown.length < fams.length ? `<p class="pad"><button type="button" class="btn sm" id="mfamall">Vis alle ${num(fams.length)}</button></p>` : ''}`;
    if ($('#mfamall')) $('#mfamall').onclick = () => { st.allFam = true; drawFamilies(rows); };
  };
  $('#mmq').oninput = (e) => { st.q = e.target.value; draw(); };
  if ($('#mmk')) $('#mmk').onchange = (e) => { st.kind = e.target.value; draw(); };
  if (ws) bindRegion(draw);
  draw();
}

// Klubbene og fylkene som flyr produsentens vinger, summert over modellene (alle år)
function makerWhere(stats, clubs) {
  const names = new Map((clubs || []).map((c) => [String(c.id), c.short || c.name]));
  const cl = new Map(), f = new Map();
  let none = 0;
  for (const w of stats.values()) {
    for (const [ck, n, sec] of w.byClub || []) { const c = cl.get(ck) || [ck, 0, 0, null]; c[1] += n; c[2] += sec; cl.set(ck, c); }
    for (const [k, n] of (w.geo || {}).f || []) f.set(k, (f.get(k) || 0) + n);
    none += (w.geo || {}).none || 0;
  }
  return whereCard([...cl.values()], (id) => (id ? names.get(id) || `Klubb ${id}` : 'Uten klubb'), { f: [...f], none });
}

// Seler og nødskjermer: fra sjekken av produsentens side og testlista, og dine egne under Utstyr
function gearCard(gear, mine, myWings, m) {
  const groups = Object.entries(GEAR).map(([k, t]) => [t, gear.filter((g) => g.kind === k)]).filter(([, l]) => l.length);
  if (!groups.length && !mine.length && !myWings.length) return '';
  return `<section class="card"><div class="card-head"><h2>Utstyr fra ${esc(m.name)}</h2></div>
    ${myWings.length || mine.length ? `<p>Du har ${[...myWings.map((w) => `<a href="#/turer/vinge/${encodeURIComponent(w.id)}">${esc(w.name)}</a>`), ...mine.map((g) => `${esc(g.name)} <span class="muted small">(${OWN_GEAR[g.type].toLowerCase()})</span>`)].join(', ')} under <a href="#/utstyr">Utstyr</a>.</p>` : ''}
    ${groups.map(([t, l]) => `<h3 class="mgear-h">${t}</h3><div class="chips">${l.map((g) => (g.url ? `<a class="chip" href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">${esc(g.model)} ↗</a>` : `<span class="chip">${esc(g.model)}${g.date ? ` <span class="muted">testet ${esc(String(g.date).slice(0, 4))}</span>` : ''}</span>`)).join('')}</div>`).join('')}
    ${groups.length ? '<p class="muted small">Seler og nødskjermer fra den ukentlige sjekken av produsentens side og av nye tester. Bare navnet og lenken er tatt vare på.</p>' : ''}</section>`;
}

/**
 * Linja øverst på modellsiden: produsenten med logo og land (lenke til produsentsiden), og generasjonene av modellen
 * med forrige og neste. el er elementet linja skal stå i.
 */
async function fillModelMaker(id, el, stale) {
  if (!el) return;
  const d = await Store.wingMaker(slugOf(id)).catch(() => null);
  if (stale() || !d || !d.maker) return;
  const m = d.maker, f = d.families.find((x) => x.ids.includes(id));
  const name = (i) => (d.models.find((x) => x.id === i) || {}).model || i;
  const year = (i) => (d.models.find((x) => x.id === i) || {}).year;
  const i = f ? f.ids.indexOf(id) : -1;
  const prev = f && i > 0 ? f.ids[i - 1] : null, next = f && i < f.ids.length - 1 ? f.ids[i + 1] : null;
  el.innerHTML = `<section class="card mbar"><a class="mname" href="${esc(makerHref(m.slug))}" title="Alle modellene fra ${esc(m.name)}">${makerLogo(m)}<span><b>${esc(m.name)}</b>${m.country ? ` <span class="muted small">${esc(m.country)}</span>` : ''}<span class="small mall">${num(d.models.length)} modeller ›</span></span></a>
    ${f ? `<nav class="mgen" aria-label="Generasjoner av ${esc(f.base)}">${prev ? `<a class="btn sm" href="${esc(modelHref(prev))}" title="Forrige generasjon">‹ ${esc(name(prev))}</a>` : ''}
      <span class="chips">${f.ids.map((x) => (x === id ? `<span class="chip on" aria-current="page">${esc(name(x))}</span>` : `<a class="chip" href="${esc(modelHref(x))}"${year(x) ? ` title="${year(x)}"` : ''}>${esc(name(x))}</a>`)).join('')}</span>
      ${next ? `<a class="btn sm" href="${esc(modelHref(next))}" title="Neste generasjon">${esc(name(next))} ›</a>` : ''}</nav>` : ''}</section>`;
}

export { makerLogo, makerHref, pageMakers, pageMaker, fillModelMaker };
