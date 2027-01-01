// Flylogg: «Spør om turene» (#/spor, src/ask.js). Spørsmålet tolkes av en språkmodell, men tallene, tabellen, kartet og
// lenkene kommer fra databasen. Teksten fra KI-en vises bare når alle tallene i den står i treffene (kontrollen på
// serveren). Samtalen holdes bare her i nettleseren, så et oppfølgingsspørsmål får med de siste spørsmålene og svarene.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, esc, fmtDate, nOf, num, view } from './base.js';
import { standardLayers } from './layers.js';
import { cleanup, pageToken } from './router.js';
import { go as openHref } from './preview.js';

// Samtalen på siden: [{ q, r }], nyeste sist. Tømmes med «Ny samtale» og når siden lastes på nytt.
let talk = [];
const PREV = 3;
const EXAMPLES = ['Lengste tur med speedvinge', 'Timer per år', 'Hvem har kommet lengst fra startstedet jeg bruker mest?'];

const kmTxt = (v) => (v > 0 ? num(v, 1) + ' km' : '');

/** Skjemaet, til #/spor og som kort andre steder. */
export const askForm = (id = 'askq') => `<form id="askf" class="ask-form"><input type="text" id="${id}" maxlength="300" placeholder="F.eks. alle turer fra et startsted mot et fjell via et annet" aria-label="Spørsmål om turene" autocomplete="off" enterkeyhint="send">
    <button class="btn primary" id="askgo" type="submit">Spør</button></form>`;

async function pageAsk() {
  const stale = pageToken();
  if (!Store.me?.ask) {
    view.innerHTML = '<header class="page-head"><h1>Spør om turene</h1></header><section class="card"><p>Spørsmålene er ikke slått på for deg.</p></section>';
    return;
  }
  view.innerHTML = `<header class="page-head"><div><h1>Spør om turene <span class="badge muted" title="Første versjon">Prøve</span></h1>
      <div class="muted">Still spørsmål i vanlig tekst om turene du har tilgang til. Svaret kommer fra databasen.</div></div></header>
    <section class="card ask" id="ask">
      <div id="asklog" class="ask-log" aria-live="polite"></div>
      ${askForm()}
      <p class="muted small ask-ex">Prøv: ${EXAMPLES.map((x) => `<button type="button" class="link" data-ex="${esc(x)}">${esc(x)}</button>`).join(' · ')}</p>
      <p class="muted small">Spørsmålet og treffene (dato, sted, vinge og tall, aldri notater eller navn på piloter) sendes til KI-tjenesten, som tolker spørsmålet. Spørsmålene lagres ikke hos oss. <button type="button" class="link" id="asknew" hidden>Ny samtale</button></p>
    </section>`;
  if (stale()) return;
  const input = $('#askq');
  view.querySelectorAll('[data-ex]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.ex; input.focus(); }));
  $('#asknew').addEventListener('click', () => { talk = []; draw(); input.focus(); });
  $('#askf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (q.length < 3) { input.focus(); return; }
    $('#askgo').disabled = true;
    const prev = talk.slice(-PREV).filter((x) => x.r && !x.err).map((x) => ({ q: x.q, a: x.r.text }));
    const item = { q, r: null };
    talk.push(item); draw();
    try { item.r = await Store.ask(q, prev); } catch (err) { item.err = err.message; }
    if (stale()) return;
    $('#askgo').disabled = false; input.value = ''; draw(); input.focus();
  });
  draw();
}

let map = null;
function draw() {
  const log = $('#asklog');
  if (!log) return;
  if (map) { map.remove(); map = null; }
  log.innerHTML = talk.map((x, i) => `<div class="ask-turn"><p class="ask-q"><strong>${esc(x.q)}</strong></p>
    ${x.err ? `<p class="err">${esc(x.err)}</p>` : x.r ? answerHtml(x.r, i === talk.length - 1) : '<p class="muted" role="status">Leter i turene …</p>'}</div>`).join('');
  $('#asknew').hidden = !talk.length;
  const last = talk.at(-1)?.r?.result;
  if (last?.kind === 'flights' && (last.lines?.length || last.marks?.length)) drawMap($('#askmap'), last);
}

/** Svaret: teksten, tabellen fra databasen, kartet (bare på det siste svaret) og kostnaden. */
function answerHtml(r, latest) {
  const res = r.result;
  const head = `<p class="ask-text">${esc(r.text)}</p>
    ${r.checked ? '<p class="muted small">Teksten er skrevet av KI. Tallene er kontrollert mot treffene.</p>' : '<p class="muted small">Teksten fra KI-en ble holdt tilbake fordi den hadde tall som ikke står i treffene. Tabellen er fra databasen.</p>'}`;
  let body = '';
  if (res?.kind === 'flights') {
    const goal = res.rows.some((x) => x.reached != null), pilots = res.rows.some((x) => x.pilot);
    const meta = [nOf(res.total, 'tur', 'turer'), goal && res.reached != null ? `${num(res.reached)} nådde fram` : '', res.sort && 'sortert etter ' + res.sort, ...(res.used || [])];
    body = `<p class="muted small">${esc(meta.filter(Boolean).join(' · '))}</p>
      ${latest && (res.lines?.length || res.marks?.length) ? '<div id="askmap" class="ask-map" role="img" aria-label="Kart med rutene i svaret"></div>' : ''}
      ${res.rows.length ? `<div class="hscroll"><table class="tbl"><thead><tr><th>Dato</th>${pilots ? '<th>Pilot</th>' : ''}<th>Start</th>${goal ? '<th>Målet</th>' : '<th>Landing</th>'}<th>Vinge</th><th>Tid</th><th title="XC-distanse">XC km</th><th>Moh</th></tr></thead><tbody>
      ${res.rows.map((x) => `<tr><td><a href="${esc(x.href)}">${esc(fmtDate(x.date))}</a></td>${pilots ? `<td>${esc(x.pilot || 'Meg')}</td>` : ''}<td>${esc(x.takeoff || '')}</td>
        ${goal ? `<td>${x.reached ? '<span class="badge ok">Nådde fram</span>' : esc(kmTxt(x.goalKm) + ' igjen')}${x.landed ? ' · landet der' : ''}</td>` : `<td>${esc(x.landing || '')}</td>`}
        <td>${esc(x.wing || '')}</td><td>${esc(x.duration || '')}</td><td>${esc(kmTxt(x.km))}</td><td>${x.alt ? esc(num(x.alt)) : ''}</td></tr>`).join('')}</tbody></table></div>
      ${res.total > res.rows.length ? `<p class="muted small">De ${res.rows.length} første av ${num(res.total)}.</p>` : ''}` : ''}
      ${r.map ? `<p><a class="btn${r.mapAsked ? ' primary' : ''}" href="${esc(r.map)}">Vis egne spor på Kart</a></p>` : ''}`;
  } else if (res?.kind === 'stats') {
    body = `<p class="muted small">${esc((res.used || []).join(' · '))}</p><div class="hscroll"><table class="tbl"><thead><tr><th>${res.by === 'none' ? '' : 'Gruppe'}</th><th>Turer</th><th>Starter</th><th>Timer</th><th>XC-km</th><th>Lengste</th></tr></thead><tbody>
      ${res.groups.map((g) => `<tr><td>${esc(g.group)}</td><td>${num(g.flights)}</td><td>${num(g.starts)}</td><td>${num(g.hours, 1)}</td><td>${num(g.xc_km_sum, 1)}</td><td>${esc(kmTxt(g.longest_xc_km))}</td></tr>`).join('')}</tbody></table></div>`;
  }
  const cost = Number.isFinite(r.nok) ? `<p class="muted small">${esc(r.model)} · ${num(r.tokens.in)} tokens inn, ${num(r.tokens.out)} ut · ca. ${num(r.nok * 100, 2)} øre</p>` : '';
  return head + body + cost;
}

// Kartet i svaret: rutene (fra sporet eller linjen gjennom termikkene) og stedene i spørsmålet. Nådd fram i egen farge.
const COLORS = { reached: '#1b9e5a', other: '#d9822b', plain: '#2f6db5' };
function drawMap(el, res) {
  if (!el || !window.L) return;
  map = L.map(el, { scrollWheelZoom: false });
  standardLayers(map);
  const all = [];
  for (const l of res.lines || []) {
    if (!Array.isArray(l.pts) || l.pts.length < 2) continue;
    const color = l.reached === true ? COLORS.reached : l.reached === false ? COLORS.other : COLORS.plain;
    const line = L.polyline(l.pts, { color, weight: l.reached ? 3 : 2, opacity: 0.8 }).addTo(map);
    line.on('click', (e) => openHref('#/tur/' + encodeURIComponent(l.id), e));
    all.push(...l.pts);
  }
  for (const m of res.marks || []) {
    if (!Array.isArray(m.at)) continue;
    L.circleMarker(m.at, { radius: 7, color: '#12354A', weight: 2, fillColor: m.kind === 'goal' ? '#c0392b' : m.kind === 'via' ? '#f1c40f' : '#fff', fillOpacity: 1 })
      .bindTooltip(m.name, { permanent: true, direction: 'top', className: 'ask-mark' }).addTo(map);
    all.push(m.at);
  }
  if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [24, 24], maxZoom: 13 });
  cleanup.push(() => { if (map) { map.remove(); map = null; } });
}

export { pageAsk };
