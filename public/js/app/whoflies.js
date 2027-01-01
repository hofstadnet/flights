// Hvem flyr hva (#/vinger/hvem): de mest flydde vingene og produsentene per klubb, fylke, landsdel og land, med en
// sammenligning mellom dem, og kortet «Klubber og fylker» på modellsiden og produsentsiden.
//
// Klubben er klubben piloten hører til. Fylket, landsdelen og landet er der turen startet (posisjonen til startstedet i
// flystedsdatabasen). Tallene er talt opp per pilot i timesjobben (sums.g og sums.gs, src/ext.js) og bare summert her,
// fra /api/ext/wings?more=1, som bare eieren og de med rettigheten clubflights får (beslutning 0052).
import { $, $$, esc, hours, num, view } from './base.js';

const LEVELS = [['klubb', 'Klubb'], ['fylke', 'Fylke'], ['landsdel', 'Landsdel'], ['land', 'Land']];
const GEO = { fylke: 'f', landsdel: 'r', land: 'c' };
const WHAT = [['modell', 'Modeller'], ['produsent', 'Produsenter']];
const KINDS = [['PG', 'Paraglider'], ['TANDEM', 'Tandem'], ['SPG', 'Speed'], ['PPG', 'Paramotor'], ['alle', 'Alle grener']];
const NOTE = 'Klubb er klubben piloten hører til. Fylke, landsdel og land er der turen startet, ut fra posisjonen til startstedet. '
  + 'Turene er fra pilotene i de norske klubbene, så utlandet er der norske klubbpiloter har fløyet.';
const slugOf = (id) => String(id || '').split('.')[0];
const modelHref = (id) => '#/vinger/' + encodeURIComponent(id);
const makerHref = (slug) => '#/vinger/produsent/' + encodeURIComponent(slug);
const pct = (n, t) => (t ? Math.round((n / t) * 1000) / 10 : 0);
// «Fylke|Land»: fylket alene i Norge, ellers med landet
const geoLabel = (k) => { const [a, c] = String(k).split('|'); return c && c !== 'Norge' && a !== c ? `${a} (${c})` : a; };
const seg = (name, list, v) => `<div class="seg" data-${name} role="group">${list.map(([k, t]) => `<button type="button" data-v="${k}" class="${v === k ? 'on' : ''}" aria-pressed="${v === k}">${t}</button>`).join('')}</div>`;
// Nyansen i sammenligningen: fem trinn etter andelen av det største tallet
const heatCls = (v, max) => (v > 0 ? ' hx' + Math.max(1, Math.min(5, Math.ceil((v / (max || 1)) * 5))) : '');

/**
 * Gruppene (klubber, fylker, landsdeler eller land) med turene per vinge eller produsent, fra lista med modeller.
 * year gjelder bare klubbene: fylkene og landene er talt for alle år.
 * Gir Map gruppe → { n, sec, pilots, items: Map nøkkel → { n, sec, pilots } }.
 */
function groupsOf(wings, level, what, year) {
  const out = new Map();
  for (const w of wings) {
    const key = what === 'produsent' ? slugOf(w.id) : w.id;
    const rows = level === 'klubb'
      ? (w.byClub || []).map(([ck, n, sec, pilots, y]) => [ck, year ? +(y || {})[year] || 0 : n, year ? 0 : sec, year ? 0 : pilots])
      : ((w.geo || {})[GEO[level]] || []).map(([k, n]) => [k, n, 0, 0]);
    for (const [g, n, sec, pilots] of rows) {
      if (!n) continue;
      const G = out.get(g) || { n: 0, sec: 0, pilots: 0, items: new Map() };
      G.n += n; G.sec += sec; G.pilots += pilots;
      const it = G.items.get(key) || { n: 0, sec: 0, pilots: 0 };
      it.n += n; it.sec += sec; it.pilots += pilots;
      G.items.set(key, it);
      out.set(g, G);
    }
  }
  return out;
}

/** Siden #/vinger/hvem[/<nivå>|/<klubb-id>]: hvem som flyr hva, med sammenligning. */
async function pageWhoFlies(arg, tabs, stale) {
  const prefs = (Store.LS.get('prefs', {}).wingWho || {});
  const st = { level: 'klubb', what: 'modell', kind: 'PG', year: '', focus: '', ...prefs };
  if (/^\d{1,6}$/.test(arg || '')) { st.level = 'klubb'; st.focus = arg; } else if (LEVELS.some(([k]) => k === arg)) { st.level = arg; st.focus = ''; }
  const save = () => { const p = Store.LS.get('prefs', {}); Store.LS.set('prefs', { ...p, wingWho: { level: st.level, what: st.what, kind: st.kind, year: st.year } }); };
  const d = await Store.ext.wingsMore().catch((e) => ({ error: e.message }));
  if (stale()) return;
  if (d.error) { view.innerHTML = tabs + `<section class="card"><p class="bad">Kunne ikke hente vingene: ${esc(d.error)}</p></section>`; return; }
  const clubs = new Map((d.clubs || []).map((c) => [String(c.id), c]));
  const clubName = (id) => (id ? (clubs.get(id) || {}).short || (clubs.get(id) || {}).name || `Klubb ${id}` : 'Uten klubb');
  const gName = (g) => (st.level === 'klubb' ? clubName(g) : geoLabel(g));
  const byId = new Map((d.wings || []).map((w) => [w.id, w]));
  const itemName = (k) => (st.what === 'produsent' ? ((d.wings || []).find((w) => slugOf(w.id) === k) || {}).brand || k : (byId.get(k) || {}).model || k);
  const itemHref = (k) => (st.what === 'produsent' ? makerHref(k) : modelHref(k));
  const itemLink = (k) => `<a href="${esc(itemHref(k))}">${esc(itemName(k))}</a>${st.what === 'modell' && byId.get(k) ? ` <span class="muted small">${esc(byId.get(k).brand || '')}</span>` : ''}`;
  const years = [...new Set((d.wings || []).flatMap((w) => Object.keys(w.years || {})))].filter((y) => /^\d{4}$/.test(y)).sort().reverse();
  if (st.year && !years.includes(st.year)) st.year = '';

  view.innerHTML = `${tabs}<header class="page-head"><h1><a class="crumb" href="#/vinger">Vinger</a> › Hvem flyr hva</h1><span class="muted">de mest flydde vingene og produsentene</span></header>
    <section class="card whobar"><div class="whoctl">${seg('wlevel', LEVELS, st.level)}${seg('wwhat', WHAT, st.what)}
      <select id="wkind" aria-label="Gren">${KINDS.map(([k, t]) => `<option value="${k}" ${st.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select id="wyear" aria-label="Periode"><option value="">Alle år</option>${years.map((y) => `<option ${y === st.year ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
      <p class="muted small" id="wnote">${NOTE}</p></section>
    <section class="card flush" id="wfocus" hidden></section>
    <section class="card flush"><div class="card-head pad"><h2 id="wcmp-h">Sammenligning</h2><span class="sp"></span><span class="muted small">andelen av turene i hver gruppe</span></div><div id="wcmp"></div></section>
    <section class="card flush"><div class="card-head pad"><h2 id="wgroups-h">Gruppene</h2></div><div id="wgroups"></div></section>`;

  const draw = () => {
    const wings = (d.wings || []).filter((w) => st.kind === 'alle' || w.kind === st.kind);
    const geo = st.level !== 'klubb';
    $('#wyear').disabled = geo;
    $('#wyear').title = geo ? 'Fylke, landsdel og land er talt for alle år' : '';
    const year = geo ? '' : st.year;
    const groups = [...groupsOf(wings, st.level, st.what, year)].sort((a, b) => b[1].n - a[1].n);
    const lvl = LEVELS.find(([k]) => k === st.level)[1].toLowerCase();
    const plural = { klubb: 'klubbene', fylke: 'fylkene', landsdel: 'landsdelene', land: 'landene' }[st.level];
    if (st.focus && !groups.some(([g]) => g === st.focus)) st.focus = '';
    // Sammenligningen: de største vingene eller produsentene som rader, de største gruppene som kolonner
    const cols = groups.slice(0, 8);
    if (st.focus && !cols.some(([g]) => g === st.focus)) cols.unshift(groups.find(([g]) => g === st.focus));
    const tot = new Map();
    for (const [, G] of groups) for (const [k, it] of G.items) tot.set(k, (tot.get(k) || 0) + it.n);
    const rows = [...tot].sort((a, b) => b[1] - a[1]).slice(0, 15);
    const max = Math.max(1, ...cols.flatMap(([, G]) => rows.map(([k]) => pct((G.items.get(k) || {}).n || 0, G.n))));
    $('#wcmp-h').textContent = `Sammenligning mellom ${plural}`;
    $('#wcmp').innerHTML = !rows.length ? '<p class="hn-empty">Ingen turer med vinger i registeret ennå.</p>'
      : `<div class="hscroll"><table class="tbl small heat stick whocmp"><thead><tr><th>${st.what === 'produsent' ? 'Produsent' : 'Modell'}</th>${cols.map(([g]) => `<th class="c"><button type="button" class="linkish${g === st.focus ? ' on' : ''}" data-wg="${esc(g)}">${esc(gName(g))}</button></th>`).join('')}<th class="r">Turer</th></tr></thead><tbody>
      ${rows.map(([k, n]) => `<tr><td>${itemLink(k)}</td>${cols.map(([, G]) => { const v = pct((G.items.get(k) || {}).n || 0, G.n); return `<td class="c${heatCls(v, max)}" title="${num((G.items.get(k) || {}).n || 0)} turer">${v ? num(v, v < 10 ? 1 : 0) + ' %' : ''}</td>`; }).join('')}<td class="r">${num(n)}</td></tr>`).join('')}
      </tbody></table></div><p class="muted small pad">Kolonnene er de ${num(cols.length)} ${plural} med flest turer${year ? ' i ' + year : ''}. Klikk på en for å se alle vingene der.</p>`;
    // Gruppene med de tre mest flydde
    $('#wgroups-h').textContent = `${plural[0].toUpperCase() + plural.slice(1)} (${num(groups.length)})`;
    $('#wgroups').innerHTML = !groups.length ? '<p class="hn-empty">Ingen turer ennå.</p>'
      : `<div class="hscroll"><table class="tbl"><thead><tr><th>${LEVELS.find(([k]) => k === st.level)[1]}</th><th class="r">Turer</th>${geo || year ? '' : '<th class="r">Timer</th>'}<th>Mest flydd</th></tr></thead><tbody>
      ${groups.slice(0, 60).map(([g, G]) => { const top3 = [...G.items].sort((a, b) => b[1].n - a[1].n).slice(0, 3); return `<tr><td data-l="${esc(lvl)}"><button type="button" class="linkish${g === st.focus ? ' on' : ''}" data-wg="${esc(g)}"><b>${esc(gName(g))}</b></button></td>
        <td class="r" data-l="Turer">${num(G.n)}</td>${geo || year ? '' : `<td class="r" data-l="Timer">${hours(G.sec)}</td>`}
        <td data-l="Mest flydd">${top3.map(([k, it]) => `${itemLink(k)} <span class="muted small">${num(pct(it.n, G.n), 0)} %</span>`).join(' · ')}</td></tr>`; }).join('')}
      </tbody></table></div><p class="muted small pad">Hver vinge har med de 15 største ${plural}.</p>`;
    drawFocus(groups, year, geo);
    $$('[data-wg]').forEach((b) => b.onclick = () => { st.focus = st.focus === b.dataset.wg ? '' : b.dataset.wg; draw(); if (st.focus) $('#wfocus').scrollIntoView({ block: 'nearest' }); });
  };
  // Alle vingene eller produsentene i én gruppe
  const drawFocus = (groups, year, geo) => {
    const el = $('#wfocus');
    const hit = groups.find(([g]) => g === st.focus);
    el.hidden = !hit;
    if (!hit) { el.innerHTML = ''; return; }
    const [g, G] = hit;
    const items = [...G.items].sort((a, b) => b[1].n - a[1].n);
    el.innerHTML = `<div class="card-head pad"><h2>${st.what === 'produsent' ? 'Produsentene' : 'Vingene'} i ${esc(gName(g))}${year ? ' ' + year : ''}</h2><span class="sp"></span>
      ${st.level === 'klubb' && g ? `<a class="btn sm" href="#/klubb">Klubbsiden</a>` : ''}<button type="button" class="btn sm" id="wfx">Lukk</button></div>
      <div class="hscroll"><table class="tbl"><thead><tr><th>${st.what === 'produsent' ? 'Produsent' : 'Modell'}</th><th class="r">Turer</th><th>Andel</th>${geo || year ? '' : '<th class="r">Piloter</th><th class="r">Timer</th>'}</tr></thead><tbody>
      ${items.slice(0, 100).map(([k, it]) => { const p = pct(it.n, G.n); return `<tr><td data-l="Vinge">${itemLink(k)}</td><td class="r" data-l="Turer">${num(it.n)}</td>
        <td class="nowrap" data-l="Andel"><meter class="wshare" min="0" max="100" value="${p}" aria-hidden="true"></meter> ${num(p, 1)} %</td>
        ${geo || year ? '' : `<td class="r" data-l="Piloter">${num(it.pilots)}</td><td class="r" data-l="Timer">${hours(it.sec)}</td>`}</tr>`; }).join('')}
      </tbody></table></div>${st.what === 'produsent' && !geo && !year ? '<p class="muted small pad">Piloter er talt per modell, så en pilot med to modeller fra samme produsent telles to ganger.</p>' : ''}`;
    $('#wfx').onclick = () => { st.focus = ''; draw(); };
  };
  const bindSeg = (name, k) => $$(`[data-${name}] button`).forEach((b) => b.onclick = () => {
    st[k] = b.dataset.v; if (k === 'level') st.focus = '';
    $$(`[data-${name}] button`).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    save(); draw();
  });
  bindSeg('wlevel', 'level'); bindSeg('wwhat', 'what');
  $('#wkind').onchange = (e) => { st.kind = e.target.value; save(); draw(); };
  $('#wyear').onchange = (e) => { st.year = e.target.value; save(); draw(); };
  draw();
}

/**
 * Kortet «Klubber og fylker» på modellsiden og produsentsiden. clubs: [[klubb-id, turer, timer, piloter|null]],
 * clubName(id) gir navnet, geo: { f, r, c, none } fra /api/ext/wings. Tomt uten tall.
 */
function whereCard(clubs, clubName, geo) {
  const cl = (clubs || []).filter((c) => c[1] > 0).sort((a, b) => b[1] - a[1]);
  const fy = ((geo || {}).f || []).filter((x) => x[1] > 0);
  if (!cl.length && !fy.length) return '';
  const ct = cl.reduce((x, c) => x + c[1], 0), ft = fy.reduce((x, c) => x + c[1], 0);
  const share = (n, t) => { const p = pct(n, t); return `<td class="nowrap" data-l="Andel"><meter class="wshare" min="0" max="100" value="${p}" aria-hidden="true"></meter> ${num(p, 1)} %</td>`; };
  const pilots = cl.some((c) => c[3] != null);
  return `<div class="grid2 wwhere">
    ${cl.length ? `<section class="card flush"><div class="card-head pad"><h2>Klubbene</h2><span class="sp"></span><a class="small" href="#/vinger/hvem/klubb">Sammenlign ›</a></div>
      <div class="hscroll"><table class="tbl"><thead><tr><th>Klubb</th><th class="r">Turer</th>${pilots ? '<th class="r">Piloter</th>' : ''}<th>Andel</th></tr></thead><tbody>
      ${cl.slice(0, 10).map(([id, n, , p]) => `<tr><td data-l="Klubb"><a href="#/vinger/hvem/${esc(id || 'klubb')}">${esc(clubName(id))}</a></td><td class="r" data-l="Turer">${num(n)}</td>${pilots ? `<td class="r" data-l="Piloter">${p != null ? num(p) : '–'}</td>` : ''}${share(n, ct)}</tr>`).join('')}
      </tbody></table></div><p class="muted small pad">Klubben piloten hører til.</p></section>` : ''}
    ${fy.length ? `<section class="card flush"><div class="card-head pad"><h2>Fylkene</h2><span class="sp"></span><a class="small" href="#/vinger/hvem/fylke">Sammenlign ›</a></div>
      <div class="hscroll"><table class="tbl"><thead><tr><th>Fylke</th><th class="r">Turer</th><th>Andel</th></tr></thead><tbody>
      ${fy.slice(0, 10).map(([k, n]) => `<tr><td data-l="Fylke">${esc(geoLabel(k))}</td><td class="r" data-l="Turer">${num(n)}</td>${share(n, ft)}</tr>`).join('')}
      </tbody></table></div><p class="muted small pad">Der turen startet.${geo.none ? ` ${num(geo.none)} turer er fra startsteder uten fylke ennå.` : ''}</p></section>` : ''}
  </div>`;
}

export { pageWhoFlies, whereCard, groupsOf };
