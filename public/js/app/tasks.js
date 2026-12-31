// Flylogg: oppgaver for lokal flying, luftrom og NOTAM langs ruta.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { appState } from './state.js';
import { $, esc, fmtDate, fmtDur, km, nOf, num, toast, view } from './base.js';
import { LANDINGS, LAUNCHES, nearest, siteMain, siteName } from './sites.js';
import { asNote, bboxOf, mapFullscreen, standardLayers } from './layers.js';
import { wxStationLink } from './links.js';
import { cleanup } from './router.js';
import { isMine, isOwner, myFlights } from './common.js';
import { compass } from './flight.js';

// ---------- Oppgaver for lokal flying ----------
// Oppgavene lages her, flys med XCTrack (QR-kode eller .xctsk), og turene scores mot dem (js/tasks.js). Lagres under
// «tasks» i kv, bare for deg (src/tasks.js).
const tasksList = () => Store.LS.get('tasks', []);
const saveTasks = (l) => Store.LS.save('tasks', l);
const ROLE_COLOR = { takeoff: '#7A8A99', sss: '#2E7D32', tp: '#F28B3D', ess: '#00838F', goal: '#C62828' };
const taskKm = (t) => (Tasks.complete(t) ? Tasks.optimize(t).m : 0);
// Turer som tok av nær oppgaven: innen 5 km fra første punkt
const nearTask = (t, p) => !!t.tps[0] && Tasks.dist(t.tps[0], p) <= 5000;
const bestAttempt = (t) => {
  const l = (t.attempts || []).filter((a) => a.started);
  return l.filter((a) => a.made).sort((a, b) => a.sec - b.sec)[0] || l.sort((a, b) => b.tagged - a.tagged || b.km - a.km)[0] || null;
};
const attemptText = (a) => (!a ? '–' : !a.started ? 'Ikke startet' : a.made ? `I mål på ${fmtDur(a.sec)}${a.kmh ? ` · ${num(a.kmh, 1)} km/t` : ''}` : `${num(a.km, 1)} km · ${a.tagged} av ${a.of} punkter`);
// Lagrer forsøket på oppgaven. Gir true når noe ble endret.
function putAttempt(t, f, r) {
  const a = { flight: f.id, date: f.date, ...r };
  const l = (t.attempts || []).filter((x) => x.flight !== f.id);
  const before = (t.attempts || []).find((x) => x.flight === f.id);
  if (before && JSON.stringify(before) === JSON.stringify(a)) return false;
  t.attempts = [...l, a].sort((x, y) => (y.date > x.date ? 1 : -1)).slice(0, Tasks.LIMITS.attempts);
  return true;
}
const trackPoints = (an) => an.points.slice(an.takeoffIdx ?? 0, (an.landingIdx ?? an.points.length - 1) + 1);

// Kortet på tursiden: turen scoret mot oppgavene som starter nær avgangen
async function taskCard(f, an) {
  const box = $('#taskres');
  if (!box || !an.hasTime) return;
  const list = tasksList(), near = list.filter((t) => Tasks.complete(t) && nearTask(t, an.takeoff));
  if (!near.length) { box.remove(); return; }
  let changed = false;
  const rows = near.map((t) => {
    const r = Tasks.score(t, trackPoints(an));
    if (putAttempt(t, f, r)) changed = true;
    const others = (t.attempts || []).filter((a) => a.flight !== f.id && a.made);
    const best = others.sort((a, b) => a.sec - b.sec)[0];
    return `<tr><td><a href="#/oppgaver/${esc(t.id)}">${esc(t.name)}</a><div class="muted small">${km(taskKm(t))}</div></td><td>${esc(attemptText(r))}</td>
      <td class="muted">${best ? (r.made && r.sec <= best.sec ? '<b>Beste tid</b>' : `Beste: ${fmtDur(best.sec)}`) : 'Første gang i mål' + (r.made ? '' : ' er ikke nådd')}</td></tr>`;
  });
  box.innerHTML = `<section class="card"><h2>Oppgaver</h2>
    <table class="tbl small"><thead><tr><th>Oppgave</th><th>Denne turen</th><th>Tidligere</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <p class="muted small">Turen er scoret mot oppgavene dine som starter nær avgangen. Start er siste gang du krysset startsylinderen før du tok resten.</p></section>`;
  if (changed && isOwner(f) && isMine(f)) await saveTasks(list).catch((e) => console.warn('Oppgaver', e.message));
}

// Startstedene du har flydd fra og som har posisjon, flest turer først
let sugFlights = [];
function sugSites() {
  const c = new Map(); for (const f of sugFlights) if (f.siteId) c.set(f.siteId, (c.get(f.siteId) || 0) + 1);
  return [...c.keys()].filter((s) => siteMain(s)?.lat != null).sort((a, b) => c.get(b) - c.get(a));
}
// Varselet fra serveren (GET /api/forecast) gjøres om til timene Tasks.suggest bruker
const fcHours = (j) => (j.hours || []).map((h) => ({ hour: h.hour, wind: h.wind10 ?? h.wind, dir: h.dir10 ?? h.dir, gust: h.gust, wind850: h.wind850, dir850: h.dir850,
  base: h.base ?? h.cloudBase, precip: h.precip, lowCloud: h.lowCloud }));
const LEVEL_TEXT = { enkel: 'Enkel', middels: 'Middels', vanskelig: 'Vanskelig' };
// Luftrommet langs en rute, i ruter på 1° nord–sør og 2° øst–vest som dekker alle punktene, husket i fanen. Hver rute
// spørres for seg, så et vendepunkt langt unna gir et nytt utsnitt. complete er bare true når alle rutene er hentet og
// tjenesten sier at dekningen er full; ellers sier siden at dekningen er ufullstendig, aldri at det ikke er noe.
const zoneCache = new Map();
const AIR_CELLS = 12;
function airCells(pts) {
  const ks = new Set();
  for (const p of pts) {
    for (const dy of [-0.05, 0.05]) for (const dx of [-0.1, 0.1]) ks.add(`${Math.floor(p.lat + dy)}:${Math.floor((p.lon + dx) / 2) * 2}`);
  }
  return [...ks].sort();
}
function airCell(k) {
  if (!zoneCache.has(k)) {
    const [y, x] = k.split(':').map(Number);
    zoneCache.set(k, Store.airspace([x, y, x + 2, y + 1]).then((j) => ({ at: j.at, zones: j.zones || [], credit: j.credit, controlCredit: j.controlCredit, notice: j.notice, stale: !!j.stale, missing: !!j.missing, coverage: j.coverage || 'unknown', truncated: !!j.truncated, old: !!j.old }),
      () => { zoneCache.delete(k); return { at: null, zones: [], failed: true, coverage: 'unknown' }; }));
  }
  return zoneCache.get(k);
}
// NOTAM rundt en oppgave (GET /api/notams). Mangler de eller er de gamle, står det, aldri at det ikke finnes noen.
// Bygd som elementer, og teksten settes som tekst.
// Tidsrommet: neste 48 timer som standard (valget huskes). Det som er utenfor, står under «Utenfor tidsrommet».
const NOTAM_WHEN = [['now', 'nå'], ['48h', 'neste 48 timer'], ['today', 'i dag'], ['tomorrow', 'i morgen'], ['7d', 'neste 7 dager'], ['all', 'alle tider']];
function notamWindow(kind, now = Date.now()) {
  const H = 3600e3, day = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  if (kind === 'all') return null;
  if (kind === 'now') return [now, now];
  if (kind === '7d') return [now, now + 7 * 24 * H];
  if (kind === 'today') return [now, day(now) + 24 * H];
  if (kind === 'tomorrow') { const s0 = day(day(now) + 36 * H); return [s0, day(s0 + 36 * H)]; }
  return [now, now + 48 * H];
}
const notamIn = (x, w) => !w || ((!x.starts || Date.parse(x.starts) <= w[1]) && (!x.ends || Date.parse(x.ends) >= w[0]));
let lastNotams = null;
function notamBox(n) {
  lastNotams = n;
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const box = mk('div', 'notams');
  let kind = localStorage.getItem('flights.notamWhen') || '48h';
  if (!NOTAM_WHEN.some(([k]) => k === kind)) kind = '48h';
  const utc = (iso) => new Date(iso).toLocaleString('nb-NO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
  const tail = () => {
    box.append(' ', n?.notice || 'Sjekk alltid offisielle NOTAM før flyging.');
    if (n?.credit?.label) { const a = mk(n.credit.href ? 'a' : 'span', null, n.credit.label); if (n.credit.href) { a.href = n.credit.href; a.target = '_blank'; a.rel = 'noopener'; } box.append(' ', a, '.'); }
  };
  if (!n || n.missing) { box.append(mk('b', null, 'NOTAM mangler nå: tjenesten svarer ikke.')); tail(); return box; }
  if (!n.available) { box.append(mk('b', null, 'NOTAM vises ikke her ennå.')); tail(); return box; }
  const age = n.updatedAt ? `oppdatert kl. ${new Date(n.updatedAt).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' })}` : 'aldri oppdatert';
  if (n.stale) box.append(mk('b', null, `NOTAM kan være utdatert (${age}).`), ' ');
  if (!n.notams.length) box.append(`Fant ingen NOTAM rundt oppgaven i våre data${n.stale ? '' : ` (${age})`}, men de kan mangle.`);
  else {
    const now = Date.now(), win = notamWindow(kind, now), active = (x) => notamIn(x, [now, now]);
    const sorted = [...n.notams].sort((a, b) => (active(b) - active(a)) || ((Date.parse(a.starts) || 0) - (Date.parse(b.starts) || 0)));
    const main = sorted.filter((x) => notamIn(x, win)), later = sorted.filter((x) => !notamIn(x, win));
    const label = NOTAM_WHEN.find(([k]) => k === kind)[1];
    const sel = mk('select', 'notam-when');
    sel.setAttribute('aria-label', 'Tidsrom for NOTAM');
    for (const [k, t] of NOTAM_WHEN) { const o = mk('option', null, t); o.value = k; if (k === kind) o.selected = true; sel.append(o); }
    sel.addEventListener('change', () => { localStorage.setItem('flights.notamWhen', sel.value); $('#tnotam').replaceChildren(notamBox(lastNotams)); });
    const list = (xs) => {
      const ol = mk('ol');
      for (const x of xs) {
        const li = mk('li');
        li.append(mk('b', null, [x.number, x.loc].filter(Boolean).join(' ')));
        if (active(x)) li.append(' ', mk('span', 'notam-now', 'Aktiv nå'));
        li.append(mk('div', 'muted', `${x.starts ? utc(x.starts) : '?'} til ${x.ends ? utc(x.ends) + (x.estimated ? ' (anslått)' : '') : 'permanent'}${x.schedule ? ' · ' + x.schedule : ''}${x.lower || x.upper ? ` · ${x.lower ?? '?'}–${x.upper ?? '?'}` : ''}`));
        li.append(mk('div', 'notam-text', x.text));
        ol.append(li);
      }
      return ol;
    };
    const d = mk('details', 'notam-list');
    d.append(mk('summary', null, `${main.length}${n.truncated ? '+' : ''} NOTAM rundt oppgaven ${label}${n.stale ? '' : ` (${age})`}`));
    d.append(list(main));
    if (later.length) { const r = mk('details', 'notam-rest'); r.append(mk('summary', null, `Utenfor tidsrommet: ${later.length} til`), list(later)); d.append(r); }
    const row = mk('label', 'notam-when-row', 'NOTAM for ');
    row.append(sel);
    box.append(row, d);
  }
  tail();
  return box;
}
async function airForRoute(pts) {
  const ks = airCells(pts.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon)));
  const parts = await Promise.all(ks.slice(0, AIR_CELLS).map(airCell));
  const seen = new Set(), zones = [];
  for (const r of parts) for (const z of r.zones) { const id = z.id || `${z.name}|${z.lo}|${z.poly.length}`; if (!seen.has(id)) { seen.add(id); zones.push(z); } }
  const ats = parts.map((r) => r.at).filter((x) => x != null);
  const why = ks.length > AIR_CELLS ? 'oppgaven er for stor' : parts.some((r) => r.failed) ? 'en del ble ikke hentet' : parts.some((r) => r.missing && !r.at) ? 'tjenesten svarer ikke'
    : parts.some((r) => r.truncated) ? 'det var for mange soner' : parts.some((r) => r.old) ? 'luftrommet er gammelt' : parts.some((r) => r.coverage !== 'full') ? 'ikke alt området er dekket' : null;
  const first = parts.find((r) => r.credit) || parts[0] || {};
  return { key: ks.join(','), zones, at: ats.length ? Math.min(...ats.map((x) => +new Date(x))) : null, credit: first.credit, controlCredit: parts.find((r) => r.controlCredit)?.controlCredit, notice: first.notice,
    stale: parts.some((r) => r.stale), missing: parts.length > 0 && parts.every((r) => r.missing && !r.at), failed: parts.length > 0 && parts.every((r) => r.failed), complete: !why, why };
}
// Høyden til taket: over havet, eller over bakken når sonen starter over bakken (da kan den ikke sammenlignes med starten)
const ceilText = (c) => (c.gnd ? `${num(c.ceiling)} m over bakken` : `${num(c.ceiling)} moh`);
// Teksten om luftrommet langs en oppgave: laveste tak i kontrollert luftrom og andre soner ruta går gjennom
function airText(air, t, alt) {
  if (air.failed) return 'Fikk ikke hentet luftrommet.';
  if (air.missing && !air.at) return 'Luftrommet mangler: tjenesten svarer ikke.';
  if (!air.at) return 'Luftrommet er ikke hentet ennå.';
  const route = Tasks.complete(t) ? [t.tps[0], ...Tasks.optimize(t).pts] : t.tps;
  const r = Airspace.alongRoute(air.zones, route);
  const c = r.ceiling;
  const part = air.complete ? '' : ` Dekningen er ufullstendig (${air.why}), så det kan finnes ${c ? 'lavere tak' : 'TMA eller CTR'} som ikke vises. Sjekk AIP.`;
  const top = !c ? (air.complete ? 'Ingen TMA eller CTR over oppgaven.' : 'Fant ingen TMA eller CTR over oppgaven.')
    : c.ceiling <= 0 ? `Oppgaven går inn i ${c.name}, som går fra bakken. Det krever klarering.`
      : `Laveste tak i kontrollert luftrom langs oppgaven: ${ceilText(c)} (${c.name})${alt != null && !c.gnd ? `, ${num(c.ceiling - alt)} m over start` : ''}.`;
  const other = r.other.length ? ` Går også gjennom ${r.other.map((o) => `${o.name} (${o.kind})`).join(', ')}, som kan være aktive.` : '';
  return top + other + part;
}
// Målt nå ved værstasjonene rundt startstedet (src/stations.js), som kontroll av varselet for i dag
async function measuredNow(s) {
  let r;
  try { r = await Store.stations(s.lat, s.lon); } catch { return; }
  const el = $('#sgst');
  if (!el || r.none) return;
  const parts = [];
  const nm = (x) => wxStationLink(x, esc(x.name));
  if (r.base_m != null) parts.push(`skybase ca. ${num(r.base_m)} moh${r.base_station ? ` (duggpunktet på ${nm(r.base_station)})` : ''}`);
  if (r.lapse_c_per_km != null && r.low && r.high) parts.push(`temperaturfall ${num(r.lapse_c_per_km, 1)} °C per km${r.air ? `, ${esc(r.air)}` : ''} (${nm(r.low)} til ${nm(r.high)})`);
  if (parts.length) el.innerHTML = `<b>Målt nå ved stasjonene:</b> ${parts.join(', ')}. Er skybasen mye lavere enn i varselet, er varselet trolig for godt.`;
}
async function suggestDay(siteId, plus) {
  const out = $('#sgout'), s = siteMain(siteId);
  if (!s) { out.textContent = 'Velg et startsted.'; return; }
  const date = new Date(Date.now() + plus * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Oslo' });
  out.innerHTML = '<p class="muted">Henter værvarselet …</p>';
  let fc;
  try { fc = await Store.forecast(s.lat, s.lon, date); } catch (e) {
    out.innerHTML = `<p class="muted">${e.status === 404 ? 'Værvarselet er ikke tilgjengelig her ennå.' : 'Fikk ikke hentet værvarselet: ' + esc(e.message)}</p>`; return;
  }
  if (fc.limited) { out.innerHTML = '<p class="muted">Du har hentet mange varsler i dag. Prøv igjen i morgen.</p>'; return; }
  if (fc.later) { out.innerHTML = '<p class="muted">Varselet for den dagen er ikke klart ennå.</p>'; return; }
  if (!fc.hours?.length) { out.innerHTML = '<p class="muted">Fant ikke noe varsel for dagen på dette stedet.</p>'; return; }
  const from = sugFlights.filter((f) => f.siteId === siteId);
  const lands = LANDINGS.filter((l) => l.lat != null);
  const landing = lands.filter((l) => l.site === siteId).sort((a, b) => Analysis.dist(s, a) - Analysis.dist(s, b))[0] || nearest(lands, s, 5000);
  const known = [...LAUNCHES, ...LANDINGS].filter((k) => k.lat != null && k.site !== siteId && Analysis.dist(s, k) < 30000).map((k) => ({ lat: k.lat, lon: k.lon, name: k.name || k.siteName }));
  const r = Tasks.suggest({ site: { lat: s.lat, lon: s.lon, alt: s.ele, name: siteName(siteId) }, landing: landing && { lat: landing.lat, lon: landing.lon, name: landing.name }, known,
    hours: fcHours(fc), history: { kms: from.map((f) => f.stats?.score?.km || 0), th: from.flatMap((f) => f.stats?.th || []) } });
  const when = fmtDate(date);
  if (plus === 0) measuredNow(s);
  if (!r.flyable) { out.innerHTML = `<div class="insight warn"><b>Ingen forslag ${esc(when)}.</b> Varselet gir ${esc(r.why.join(', '))} i det meste av dagen.</div><p class="muted small" id="sgst"></p>`; return; }
  const d = r.day;
  out.innerHTML = `<p>${esc(when)}: flybart fra kl. ${r.window.from} til ${r.window.to}, vind ${num(d.wind, 1)} m/s fra ${esc(compass(d.dir))}, kast opp til ${num(d.gust, 1)} m/s, ${num(d.wind850, 1)} m/s i 1500 m${d.baseAgl != null ? `, skybase om lag ${num(d.baseAgl)} m over start` : ''}.</p>
    <div class="sugs">${r.levels.map((l, i) => `<div class="sug"><b>${LEVEL_TEXT[l.level]}</b> · ${num(l.km, 1)} km<div class="muted small">${l.task.tps.slice(2).map((p) => esc(p.name)).join(' → ')}</div><div class="small" data-sugair="${i}"></div><button class="btn sm" data-sug="${i}">Lagre som oppgave</button></div>`).join('')}
      ${Object.values(r.notes || {}).map((n) => `<div class="sug muted small">${esc(n)}</div>`).join('')}</div>
    <p class="small" id="sgst"></p>
    <p class="muted small">Forslagene bygger på et modellvarsel og turene dine, og er ikke en vurdering av om det er trygt å fly. Sjekk været og forholdene selv på stedet.</p>`;
  out.querySelectorAll('[data-sugair]').forEach((el) => { const tk = r.levels[+el.dataset.sugair].task; airForRoute([s, ...tk.tps]).then((air) => { el.textContent = airText(air, tk, s.ele); }); });
  out.querySelectorAll('[data-sug]').forEach((b) => b.onclick = async () => {
    const l = r.levels[+b.dataset.sug];
    if (tasksList().length >= Tasks.LIMITS.tasks) { toast(`Du kan ha høyst ${Tasks.LIMITS.tasks} oppgaver`); return; }
    const t = { ...l.task, id: Store.uid(), name: `${l.task.name} ${fmtDate(date)}`.slice(0, Tasks.LIMITS.name), site: siteId, created: Date.now() };
    try { await saveTasks([...tasksList(), t]); location.hash = '#/oppgaver/' + t.id; } catch (e) { toast(e.message); }
  });
}

async function pageTasks(id) {
  if (id) return pageTask(id);
  sugFlights = await myFlights();
  const list = tasksList();
  view.innerHTML = `
    <header class="page-head"><h1>Oppgaver</h1><div class="actions"><label class="btn">Les inn .xctsk<input type="file" id="timp" accept=".xctsk,.json,.txt,application/json" hidden></label><a class="btn primary" href="#/oppgaver/ny">Ny oppgave</a></div></header>
    <section class="card"><p>Lag en oppgave med start, vendepunkter og mål, som i en konkurranse, og fly den lokalt. Last den inn i XCTrack med QR-koden, så viser appen veien.
      Når du har lastet opp turen, ser du om du kom i mål, hvor lang tid du brukte og hvordan det gikk mot de andre forsøkene dine.</p></section>
    <section class="card" id="sugcard"><h2>Forslag for dagen</h2>
      <p class="muted small">Tre oppgaver, enkel, middels og vanskelig, ut fra værvarselet for startstedet og turene dine derfra. Første etappe går mot vinden, og vendepunktene legges på termikk du har funnet før. Ingen forslag når vinden eller kastene er for sterke.</p>
      ${sugSites().length ? `<div class="filters"><select id="sgsite" aria-label="Startsted">${sugSites().map((s) => `<option value="${esc(s)}">${esc(siteName(s))}</option>`).join('')}</select>
        <select id="sgday" aria-label="Dag">${[0, 1, 2].map((i) => `<option value="${i}">${['I dag', 'I morgen', 'Overmorgen'][i]}</option>`).join('')}</select>
        <button class="btn primary" id="sggo">Lag forslag</button></div>`
        : '<p id="sgnone">Forslagene kommer når du har logget en tur fra et startsted med posisjon. <a href="#/logg">Logg tur</a></p>'}
      <div id="sgout"></div></section>
    <section class="card flush">${list.length ? `<table class="tbl"><thead><tr><th>Oppgave</th><th>Startsted</th><th class="r">Lengde</th><th class="r">Forsøk</th><th>Beste</th></tr></thead><tbody>
      ${list.map((t) => `<tr><td><a href="#/oppgaver/${esc(t.id)}"><b>${esc(t.name)}</b></a></td><td>${t.site ? esc(siteName(t.site)) : '<span class="muted">–</span>'}</td>
        <td class="r">${km(taskKm(t))}</td><td class="r">${num((t.attempts || []).filter((a) => a.started).length)}</td><td>${esc(attemptText(bestAttempt(t)))}</td></tr>`).join('')}
    </tbody></table>` : '<p class="muted pad">Du har ingen oppgaver ennå. Trykk «Ny oppgave» og klikk på kartet for å sette ut punktene, eller les inn en oppgave fra XCTrack.</p>'}</section>`;
  if ($('#sggo')) $('#sggo').onclick = () => suggestDay($('#sgsite').value, +$('#sgday').value).catch((e) => { $('#sgout').textContent = 'Kunne ikke lage forslag: ' + e.message; });
  $('#timp').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      if (file.size > 200000) throw new Error('Fila er for stor til å være en oppgave');
      const p = Tasks.parse(await file.text(), window.fflate && fflate.unzlibSync);
      if (tasksList().length >= Tasks.LIMITS.tasks) throw new Error(`Du kan ha høyst ${Tasks.LIMITS.tasks} oppgaver`);
      const site = nearest(LAUNCHES, p.tps[0], 1000);
      const t = { id: Store.uid(), name: file.name.replace(/\.[^.]+$/, '').replace(/[<>]/g, '').slice(0, Tasks.LIMITS.name) || 'Oppgave', ...(site ? { site: site.site } : {}), created: Date.now(), takeoff: p.takeoff, race: p.race, ...(p.ess ? { ess: true } : {}), ...(p.dir ? { dir: p.dir } : {}), tps: p.tps.map((x) => ({ ...x, alt: x.alt ?? undefined })) };
      await saveTasks([...tasksList(), t]);
      location.hash = '#/oppgaver/' + t.id;
    } catch (x) { toast(x.message); }
  };
}

async function pageTask(id) {
  const isNew = id === 'ny';
  const saved = tasksList().find((t) => t.id === id);
  if (!isNew && !saved) { view.innerHTML = '<header class="page-head"><h1>Fant ikke oppgaven</h1></header><section class="card"><a class="btn" href="#/oppgaver">Til oppgavene</a></section>'; return; }
  const t = saved ? JSON.parse(JSON.stringify(saved)) : { id: Store.uid(), name: '', created: Date.now(), takeoff: true, race: false, startOpen: '11:00', deadline: '18:00', tps: [] };
  let dirty = false;
  const mine = await myFlights();
  // Startstedene du har flydd fra, flest turer først
  const count = new Map(); for (const f of mine) if (f.siteId) count.set(f.siteId, (count.get(f.siteId) || 0) + 1);
  const sites = [...count.keys()].filter((s) => siteMain(s)?.lat != null).sort((a, b) => count.get(b) - count.get(a));
  if (t.site && !sites.includes(t.site) && siteMain(t.site)) sites.unshift(t.site);
  // Navn Flylogg laget selv før («Punkt 3») tas bort, så punktet får kortnavnet (TP1, SSS …). Egne navn blir.
  for (const p of t.tps) if (!Tasks.ownName(p)) p.name = '';
  let savedOnce = !!saved, sel = -1, timer = 0, chain = Promise.resolve();
  const opt = (v, cur, text) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(text)}</option>`;
  view.innerHTML = `
    <header class="page-head"><div><div class="crumbs"><a href="#/oppgaver">Oppgaver</a> /</div><h1 id="th">${esc(t.name || 'Ny oppgave')}</h1></div>
      <div class="actions"><span id="tstate" class="tstate muted small" aria-live="polite"></span><button class="btn" id="tdel" ${savedOnce ? '' : 'hidden'}>Slett</button></div></header>
    <section class="card"><form id="tform" class="fgrid tform">
      <label class="wide">Navn<input name="tname" required maxlength="${Tasks.LIMITS.name}" value="${esc(t.name)}" placeholder="F.eks. Trekanten over dalen"></label>
      <label>Start åpner<input name="topen" type="time" value="${esc(t.startOpen || '11:00')}"></label>
      <label>Frist i mål<input name="tdead" type="time" value="${esc(t.deadline || '18:00')}"></label>
      <details class="wide tmore"><summary>Flere valg: startsted, type start, fart og ESS</summary><div class="fgrid">
        <label>Startsted<select name="tsite"><option value="">Velg på kartet</option>${sites.map((s) => `<option value="${esc(s)}" ${s === t.site ? 'selected' : ''}>${esc(siteName(s))}</option>`).join('')}</select></label>
        <label>Start<select name="trace">${opt('0', t.race ? '1' : '0', 'Tid fra du krysser start')}${opt('1', t.race ? '1' : '0', 'Race: tiden går fra startåpning')}</select></label>
        <label>Start gjelder<select name="tdir">${opt('', t.dir || '', 'Automatisk: ut av sylinderen hvis avgangen er inne i den')}${opt('exit', t.dir || '', 'Ut av sylinderen')}${opt('enter', t.dir || '', 'Inn i sylinderen')}</select></label>
        <label>Fart for beregnet tid (km/t)<input name="tspeed" type="number" min="5" max="80" step="1" value="${esc(t.speed || 20)}"></label>
        <label class="chk wide"><input type="checkbox" name="ttakeoff" ${t.takeoff === false ? '' : 'checked'}> Første punkt er avgangen (TAKEOFF), og SSS er punkt 2</label>
        <label class="chk wide"><input type="checkbox" name="tess" ${t.ess ? 'checked' : ''}> Tiden stopper ved nest siste punkt (ESS), og GOAL er en egen sylinder etterpå</label>
      </div></details>
    </form></section>
    <div class="taskwide">
      <section class="card flush"><div id="taskmap" class="taskmap"></div>
        <p class="muted small maphelp">Trykk på kartet for å legge til et punkt. Dra et punkt for å flytte det, eller trykk på det for å endre radius, rekkefølge eller slette.</p>
        <div id="tsel" class="tsel" hidden></div></section>
      <div class="taskside">
        <div id="tsum" class="sumline"></div>
        <p id="tair" class="muted small" aria-live="polite"></p>
        <div id="tnotam" class="small tnotam"></div>
        <section class="card flush" id="tpts"></section>
        <p class="muted small">TAKEOFF er avgangen, SSS er start på tidtakingen, TP1, TP2 … er vendepunktene, ESS er slutt på tidtakingen og GOAL er mål.
          Punkter uten eget navn får disse navnene, også i QR-koden og fila.</p>
      </div>
    </div>
    <section class="card"><h2>Fly oppgaven</h2>
      <p class="muted small">Skann QR-koden i XCTrack (Oppgave → Konkurranse → Last inn → QR-kode), eller last ned fila og åpne den i appen din. Tidene er norsk tid i dag.</p>
      <div class="row-actions"><button class="btn" id="tqr">Vis QR-kode</button><button class="btn" id="tfile">Last ned .xctsk</button></div>
      <div id="tqrbox" class="qrbox" hidden><canvas id="tqrc" width="10" height="10" aria-label="QR-kode med oppgaven for XCTrack"></canvas></div>
    </section>
    <section class="card" id="tatt"></section>`;
  const form = $('#tform'), fe = form.elements;
  const map = L.map('taskmap');
  const airLayer = L.layerGroup().addTo(map), layer = L.layerGroup().addTo(map), known = L.layerGroup().addTo(map);
  // Oppgaven har sitt eget luftrom (med NOTAM), som kan slås av i samme lagvalg som bakgrunnen
  standardLayers(map, { airspace: false, overlays: { Luftrom: airLayer } });
  mapFullscreen($('#taskmap'), map);
  cleanup.push(() => map.remove());
  let air = null, airAt = null, notamAt = null;
  // Luftrommet: kontrollert luftrom med heltrukken kant, andre soner stiplet. Bare tegnet, klikk går til kartet.
  function drawAir() {
    airLayer.clearLayers();
    for (const z of air?.zones || []) {
      const ctl = Airspace.CONTROLLED.includes(z.cls);
      L.polygon(z.poly.map(([x, y]) => [y, x]), { color: ctl ? '#6A1B9A' : '#7A8A99', weight: 1, dashArray: ctl ? null : '4 4', fillOpacity: ctl ? 0.05 : 0.02, interactive: false }).addTo(airLayer);
    }
  }
  const lastTo = mine.find((f) => f.stats?.to)?.stats.to;
  const center = t.tps[0] || (t.site && siteMain(t.site)) || (lastTo && { lat: lastTo[0], lon: lastTo[1] }) || { lat: 61.1, lon: 10.4 };
  map.setView([center.lat, center.lon], t.tps.length ? 11 : 12);
  const RADIUS = { takeoff: 400, sss: 1000, tp: 400, ess: 400, goal: 400 };
  // Lagres av seg selv litt etter hver endring, så snart oppgaven har start og mål
  const state = (s) => { $('#tstate').textContent = s; };
  function changed(redraw = true) {
    dirty = true; if (redraw) draw();
    clearTimeout(timer);
    if (!Tasks.complete(t)) { state(t.tps.length ? 'Lagres når oppgaven har start og mål' : ''); return; }
    state('Lagrer …'); timer = setTimeout(save, 700);
  }
  // Et nytt punkt settes inn der det gjør veien kortest: mellom to punkter når det ligger mellom dem, ellers sist (nytt mål)
  function insertAt(p) {
    const n = t.tps.length, s = Tasks.sssIndex(t);
    if (!Tasks.complete(t)) return n;
    let best = n, cost = Analysis.dist(t.tps[n - 1], p);
    for (let k = s + 1; k < n; k++) {
      const c = Analysis.dist(t.tps[k - 1], p) + Analysis.dist(p, t.tps[k]) - Analysis.dist(t.tps[k - 1], t.tps[k]);
      if (c < cost) { cost = c; best = k; }
    }
    return best;
  }
  function addPoint(p, name) {
    if (t.tps.length >= Tasks.LIMITS.points) { toast(`En oppgave har høyst ${Tasks.LIMITS.points} punkter`); return; }
    const at = insertAt(p);
    t.tps.splice(at, 0, { name: (name || '').replace(/[<>]/g, '').slice(0, Tasks.LIMITS.name), lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), ...(p.alt != null ? { alt: Math.round(p.alt) } : {}), r: 400 });
    t.tps[at].r = RADIUS[Tasks.roles(t)[at]];
    sel = at; changed();
  }
  // Kjente start- og landingssteder i nærheten kan klikkes for å bli punkter i oppgaven
  function drawKnown() {
    known.clearLayers();
    const c = t.tps[0] || center;
    for (const s of [...LAUNCHES, ...LANDINGS]) {
      if (s.lat == null || Analysis.dist(c, s) > 40000) continue;
      L.circleMarker([s.lat, s.lon], { radius: 4, color: s.kind === 'landing' ? '#1565C0' : '#12354A', weight: 1, fillOpacity: 0.6 })
        .bindTooltip(esc(s.name || s.siteName)).on('click', (e) => { L.DomEvent.stopPropagation(e); addPoint({ lat: s.lat, lon: s.lon, alt: s.ele }, s.name || s.siteName); }).addTo(known);
    }
  }
  map.on('click', (e) => addPoint({ lat: e.latlng.lat, lon: e.latlng.lng }));
  const rText = (r) => (r < 1000 ? r + ' m' : num(r / 1000, r % 1000 ? 1 : 0) + ' km');
  // Det valgte punktet: navn, radius med ett trykk, rekkefølge og sletting, med store knapper for mobil
  function drawSel() {
    const box = $('#tsel'), p = t.tps[sel];
    if (!p) { sel = -1; box.hidden = true; box.innerHTML = ''; return; }
    const rl = Tasks.roles(t), lb = Tasks.labels(t);
    box.hidden = false;
    box.innerHTML = `<div class="tselhead"><span class="tcode role-${rl[sel]}">${esc(lb[sel])}</span><span class="muted small">${esc(Tasks.ROLE_TEXT[rl[sel]])}</span><span class="sp"></span>
        <button class="btn sm" id="tselx" aria-label="Lukk">✕</button></div>
      <label class="tseln">Navn<input id="tseln" maxlength="${Tasks.LIMITS.name}" value="${esc(p.name)}" placeholder="${esc(lb[sel])}"></label>
      <div class="rchips" role="group" aria-label="Radius">${[100, 200, 400, 1000, 2000, 5000].map((r) => `<button class="btn sm${p.r === r ? ' primary' : ''}" data-sr="${r}" aria-pressed="${p.r === r}">${rText(r)}</button>`).join('')}
        <input id="tselr" type="number" min="${Tasks.LIMITS.rMin}" max="${Tasks.LIMITS.rMax}" step="50" value="${p.r}" aria-label="Radius i meter"></div>
      <div class="row-actions"><button class="btn sm" data-sm="-1" ${sel ? '' : 'disabled'}>← Flytt før</button><button class="btn sm" data-sm="1" ${sel < t.tps.length - 1 ? '' : 'disabled'}>Flytt etter →</button>
        <span class="sp"></span><button class="btn sm" id="tseldel">Slett punktet</button></div>`;
  }
  $('#tsel').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || sel < 0) return;
    e.preventDefault();
    if (b.id === 'tselx') { sel = -1; draw(); return; }
    if (b.id === 'tseldel') { t.tps.splice(sel, 1); sel = -1; changed(); return; }
    if (b.dataset.sr) { t.tps[sel].r = +b.dataset.sr; changed(); return; }
    if (b.dataset.sm) { const j = sel + +b.dataset.sm; [t.tps[sel], t.tps[j]] = [t.tps[j], t.tps[sel]]; sel = j; changed(); }
  });
  $('#tsel').addEventListener('change', (e) => {
    if (sel < 0) return;
    if (e.target.id === 'tseln') { t.tps[sel].name = e.target.value.replace(/[<>]/g, '').slice(0, Tasks.LIMITS.name); changed(); }
    if (e.target.id === 'tselr') { const r = Math.round(+e.target.value); if (r >= Tasks.LIMITS.rMin && r <= Tasks.LIMITS.rMax) { t.tps[sel].r = r; changed(); } else draw(); }
  });
  function draw() {
    layer.clearLayers();
    const rl = Tasks.roles(t), lb = Tasks.labels(t);
    t.tps.forEach((p, i) => {
      L.circle([p.lat, p.lon], { radius: p.r, color: ROLE_COLOR[rl[i]], weight: i === sel ? 4 : 2, fillOpacity: i === sel ? 0.16 : 0.08, interactive: false }).addTo(layer);
      // Merket i midten kan dras for å flytte punktet, og trykkes på for å velge det
      // Punkter på samme sted (TAKEOFF og SSS på startstedet) får merket under hverandre, så begge kan trykkes på
      const stack = t.tps.slice(0, i).filter((q) => Analysis.dist(q, p) < 30).length;
      L.marker([p.lat, p.lon], { icon: L.divIcon({ className: `tnum role-${rl[i]}${i === sel ? ' sel' : ''}${stack ? ' st' + Math.min(stack, 3) : ''}`, html: `<span>${esc(lb[i])}</span>`, iconSize: [0, 0] }), draggable: true, autoPan: true, keyboard: false, title: `${lb[i]}: ${Tasks.nameOf(t, i, lb)}` })
        .on('click', (e) => { L.DomEvent.stopPropagation(e); sel = i; draw(); })
        .on('dragend', (e) => { const ll = e.target.getLatLng(); p.lat = +ll.lat.toFixed(6); p.lon = +ll.lng.toFixed(6); delete p.alt; sel = i; changed(); })
        .addTo(layer);
    });
    // Etappene langs den optimerte veien, summen og beregnet tid ut fra farten, fra start (SSS) og utover
    const s0 = Tasks.sssIndex(t), e0 = Tasks.essIndex(t), leg = [], sum = [];
    let len = 0, essLen = 0;
    if (Tasks.complete(t)) {
      const o = Tasks.optimize(t); len = o.m;
      o.legs.forEach((m, k) => { leg[s0 + k + 1] = m; sum[s0 + k + 1] = (sum[s0 + k] || 0) + m; });
      sum[s0] = 0; essLen = Tasks.essDist(t);
      L.polyline(o.pts.map((p) => [p.lat, p.lon]), { color: '#12354A', weight: 2, dashArray: '6 4', interactive: false }).addTo(layer);
    }
    const sp = Math.round(+fe.tspeed.value), speed = sp >= 5 && sp <= 80 ? sp : 20, so = /^(\d\d):(\d\d)$/.exec(fe.topen.value || '');
    const eta = (m) => { if (!so) return '–'; const min = +so[1] * 60 + +so[2] + Math.round(m / 1000 / speed * 60); return min >= 24 * 60 ? '–' : `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`; };
    const essText = e0 < t.tps.length - 1 ? ` · tiden stopper ved ESS etter ${km(essLen, 1)}` : '';
    $('#tsum').textContent = !t.tps.length ? 'Trykk på kartet for å sette ut avgangen, eller velg startstedet under «Flere valg».' : Tasks.complete(t) ? `Optimert lengde fra SSS til GOAL: ${km(len, 1)}${essText} · ${nOf(t.tps.length, 'punkt', 'punkter')} · ca. ${fmtDur(Math.round(essLen / 1000 / speed * 3600))} i ${num(speed, 0)} km/t` : 'Trykk på kartet for å legge til start og mål.';
    $('#tpts').innerHTML = t.tps.length ? `<table class="tbl small"><thead><tr><th>Punkt</th><th>Navn</th><th class="r">Radius (m)</th><th class="r tleg tlegx">Etappe</th><th class="r tleg">Sum</th><th class="r tleg" title="Beregnet tid ut fra farten, regnet fra startåpning">Ca. kl.</th><th class="tbtns"></th></tr></thead><tbody>${t.tps.map((p, i) => `<tr class="${i === sel ? 'sel' : ''}">
      <td><button class="tcode role-${rl[i]}" data-ts="${i}" title="${esc(Tasks.ROLE_TEXT[rl[i]])}" aria-label="Velg ${esc(lb[i])}, ${esc(Tasks.ROLE_TEXT[rl[i]])}">${esc(lb[i])}</button></td>
      <td><input data-tn="${i}" maxlength="${Tasks.LIMITS.name}" value="${esc(p.name)}" placeholder="${esc(lb[i])}" aria-label="Navn på ${esc(lb[i])}"></td>
      <td class="r"><input data-tr="${i}" type="number" min="${Tasks.LIMITS.rMin}" max="${Tasks.LIMITS.rMax}" step="50" value="${p.r}" aria-label="Radius på ${esc(lb[i])} i meter"></td>
      <td class="r nowrap tleg tlegx">${leg[i] != null ? km(leg[i], 1) : ''}</td><td class="r nowrap tleg">${sum[i] != null ? km(sum[i], 1) : ''}</td><td class="r nowrap tleg">${sum[i] != null && i <= e0 ? eta(i === e0 ? essLen : sum[i]) : ''}</td>
      <td class="nowrap tbtns"><button class="btn sm" data-tu="${i}" ${i ? '' : 'disabled'} aria-label="Flytt ${esc(lb[i])} opp">↑</button><button class="btn sm" data-td="${i}" ${i < t.tps.length - 1 ? '' : 'disabled'} aria-label="Flytt ${esc(lb[i])} ned">↓</button><button class="btn sm" data-tx="${i}" aria-label="Fjern ${esc(lb[i])}">✕</button></td></tr>`).join('')}</tbody></table>` : '';
    drawSel();
    drawAttempts();
    // Luftrommet hentes på nytt når et punkt havner i en rute som ikke er hentet
    const pts = t.tps.length ? t.tps : [center], key = airCells(pts).join(',');
    const airLine = () => { $('#tair').textContent = t.tps.length && air ? airText(air, t, t.tps[0]?.alt) + (air.failed ? '' : ' ' + asNote(air)) : ''; };
    if (key === airAt) airLine();
    else { airAt = key; airForRoute(pts).then((a) => { if (airAt !== key) return; air = a; if (a.why === 'en del ble ikke hentet' || a.failed) airAt = null; drawAir(); airLine(); }); }
    // NOTAM rundt oppgaven, hentet på nytt når området endrer seg
    const nb = bboxOf(pts), nkey = [nb[1] - 0.2, nb[0] - 0.1, nb[3] + 0.2, nb[2] + 0.1].map((v) => v.toFixed(1)).join(',');
    if (nkey !== notamAt) {
      notamAt = nkey;
      fetch('api/notams?bbox=' + nkey, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { missing: true })).catch(() => ({ missing: true }))
        .then((n) => { if (notamAt !== nkey) return; if (n.missing) notamAt = null; $('#tnotam').replaceChildren(notamBox(n)); });
    }
  }
  $('#tpts').addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.tn != null) { t.tps[+el.dataset.tn].name = el.value.replace(/[<>]/g, '').slice(0, Tasks.LIMITS.name); changed(); }
    if (el.dataset.tr != null) { const r = Math.round(+el.value); if (r >= Tasks.LIMITS.rMin && r <= Tasks.LIMITS.rMax) { t.tps[+el.dataset.tr].r = r; changed(); } else draw(); }
  });
  $('#tpts').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ts != null) { sel = +b.dataset.ts; draw(); map.panTo([t.tps[sel].lat, t.tps[sel].lon]); return; }
    const i = +(b.dataset.tu ?? b.dataset.td ?? b.dataset.tx);
    if (b.dataset.tx != null) { t.tps.splice(i, 1); sel = -1; } else { const j = b.dataset.tu != null ? i - 1 : i + 1; [t.tps[i], t.tps[j]] = [t.tps[j], t.tps[i]]; sel = j; }
    changed();
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', (e) => { if (e.target.name === 'tname' || e.target.type === 'time') { readForm(); changed(false); } });
  form.addEventListener('change', (e) => { if (['tsite', 'tname'].includes(e.target.name)) return; readForm(); changed(); });
  fe.tsite.onchange = () => {
    const s = siteMain(fe.tsite.value); if (!s) return;
    const p = { name: s.siteName || s.name, lat: s.lat, lon: s.lon, ...(s.ele != null ? { alt: Math.round(s.ele) } : {}), r: 400 };
    if (t.tps.length && t.takeoff !== false) t.tps[0] = p; else t.tps.unshift(p);
    t.site = fe.tsite.value; t.takeoff = true; fe.ttakeoff.checked = true;
    map.setView([s.lat, s.lon], 12); drawKnown(); readForm(); changed();
  };
  function readForm() {
    t.name = fe.tname.value.replace(/[<>]/g, '').trim().slice(0, Tasks.LIMITS.name) || 'Oppgave';
    t.race = fe.trace.value === '1'; t.takeoff = fe.ttakeoff.checked;
    if (fe.tess.checked) t.ess = true; else delete t.ess;
    if (fe.tdir.value === 'exit' || fe.tdir.value === 'enter') t.dir = fe.tdir.value; else delete t.dir;
    const sp = Math.round(+fe.tspeed.value);
    if (sp >= 5 && sp <= 80) t.speed = sp; else delete t.speed;
    const clock = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined);
    t.startOpen = clock(fe.topen.value); t.deadline = clock(fe.tdead.value);
    if (fe.tsite.value) t.site = fe.tsite.value; else delete t.site;
  }
  // Lagrer i rekkefølge, så to raske endringer ikke overskriver hverandre
  function save() {
    clearTimeout(timer);
    chain = chain.then(async () => {
      if (!dirty) return;
      readForm();
      if (!Tasks.complete(t)) return;
      t.updated = Date.now();
      const l = tasksList().filter((x) => x.id !== t.id);
      if (!savedOnce && l.length >= Tasks.LIMITS.tasks) { state(`Ikke lagret: du kan ha høyst ${Tasks.LIMITS.tasks} oppgaver`); return; }
      dirty = false;
      try { await saveTasks([...l, JSON.parse(JSON.stringify(t))]); } catch (e) { dirty = true; state('Ikke lagret'); toast('Kunne ikke lagre oppgaven: ' + e.message); return; }
      if (location.hash.startsWith('#/oppgaver/')) {
        state('Lagret');
        $('#th').textContent = t.name;
        if (!savedOnce) { savedOnce = true; $('#tdel').hidden = false; history.replaceState(null, '', '#/oppgaver/' + t.id); }
      }
    });
    return chain;
  }
  $('#tdel').onclick = async () => {
    if (!confirm(`Slette oppgaven «${t.name}»? Forsøkene på den slettes også, men turene blir.`)) return;
    clearTimeout(timer); dirty = false;
    try { await chain; await saveTasks(tasksList().filter((x) => x.id !== t.id)); location.hash = '#/oppgaver'; } catch (e) { toast(e.message); }
  };
  // Filnavnet bare med a–z, så det virker i alle apper og nettlesere: «Østover» blir «Ostover»
  const fileName = () => (t.name || 'oppgave').replace(/[æÆ]/g, (c) => (c === 'æ' ? 'ae' : 'Ae')).normalize('NFKD').replace(/[øØ]/g, (c) => (c === 'ø' ? 'o' : 'O'))
    .replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 50) || 'oppgave';
  $('#tfile').onclick = () => { readForm(); if (!Tasks.complete(t)) { toast('Oppgaven trenger minst start og mål'); return; } const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(Tasks.toXctsk(t), null, 2)], { type: 'application/octet-stream' }));
    a.download = fileName() + '.xctsk'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#tqr').onclick = () => {
    readForm();
    if (!Tasks.complete(t)) { toast('Oppgaven trenger minst start og mål'); return; }
    const qr = qrcode(0, 'L'); qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    qr.addData(Tasks.toQr(t), 'Byte'); qr.make();
    const n = qr.getModuleCount(), cell = Math.max(3, Math.floor(320 / (n + 8))), size = (n + 8) * cell, c = $('#tqrc'), g = c.getContext('2d');
    c.width = size; c.height = size; g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect((x + 4) * cell, (y + 4) * cell, cell, cell);
    $('#tqrbox').hidden = false;
  };
  // Forsøkene: egne turer med spor som tok av nær oppgaven
  function drawAttempts() {
    const att = (t.attempts || []).filter((a) => a.started), byId = new Map(mine.map((f) => [f.id, f]));
    const made = att.filter((a) => a.made).sort((a, b) => a.sec - b.sec);
    $('#tatt').innerHTML = `<div class="card-head flushhead"><h2>Forsøk</h2><span class="sp"></span>${saved ? '<button class="btn sm" id="tscan">Finn forsøk i turene mine</button>' : ''}</div>
      ${att.length ? `<table class="tbl small"><thead><tr><th>Dato</th><th>Resultat</th><th class="r">Distanse</th><th class="r">Tid</th><th class="r">Fart</th></tr></thead><tbody>
        ${[...att].sort((a, b) => (b.date > a.date ? 1 : -1)).map((a) => `<tr><td>${byId.has(a.flight) ? `<a href="#/tur/${esc(a.flight)}">${fmtDate(a.date)}</a>` : fmtDate(a.date)}</td>
          <td>${a.made ? (a === made[0] ? '<b>I mål, beste tid</b>' : 'I mål') : `${a.tagged} av ${a.of} punkter`}</td><td class="r">${num(a.km, 1)} km</td>
          <td class="r">${a.made ? fmtDur(a.sec) : '–'}</td><td class="r">${a.kmh ? num(a.kmh, 1) + ' km/t' : '–'}</td></tr>`).join('')}</tbody></table>`
      : `<p class="muted">${saved ? 'Ingen forsøk ennå. Turer du laster opp fra samme sted, scores mot oppgaven når du åpner dem, eller trykk «Finn forsøk i turene mine».' : 'Lagre oppgaven først.'}</p>`}
      <p class="muted small">Start er siste gang du krysset startsylinderen før du tok resten av punktene. Distansen er den optimerte veien du har tilbakelagt mot mål.</p>`;
    if ($('#tscan')) $('#tscan').onclick = scan;
  }
  async function scan() {
    const b = $('#tscan'), todo = mine.filter((f) => f.track && isOwner(f) && f.stats?.to && nearTask(t, { lat: f.stats.to[0], lon: f.stats.to[1] }))
      .sort((x, y) => (y.date > x.date ? 1 : -1)).slice(0, 100);
    if (!todo.length) { toast('Fant ingen turer med spor som tok av nær oppgaven'); return; }
    b.disabled = true;
    let k = 0;
    for (const f of todo) {
      b.textContent = `Scorer ${++k} av ${todo.length} …`;
      try {
        const tr = await Store.getTrack(f.id); if (!tr) continue;
        const an = Analysis.analyze(Parsers.parse(tr.name, tr.text), { altSource: f.altSource, baroOffset: f.baroOffset, light: true });
        if (an.hasTime) putAttempt(t, f, Tasks.score(t, trackPoints(an)));
      } catch (e) { console.warn('Oppgave', e.message); }
    }
    const l = tasksList(), cur = l.find((x) => x.id === t.id);
    if (cur) { cur.attempts = t.attempts; try { await saveTasks(l); } catch (e) { toast(e.message); } }
    toast(`${nOf(todo.length, 'tur', 'turer')} er scoret mot oppgaven`);
    drawAttempts();
  }
  drawKnown(); draw();
  if (t.tps.length > 1) map.fitBounds(L.latLngBounds(t.tps.map((p) => [p.lat, p.lon])).pad(0.2));
  // Ulagrede endringer: spør før siden forlates
  // Endringer lagres av seg selv. Bare en oppgave uten start og mål kan ikke lagres, og da spør siden før den forlates.
  appState.leaveGuard = () => (dirty && t.tps.length && !Tasks.complete(t) ? 'Oppgaven trenger start og mål før den kan lagres.' : '');
  cleanup.push(() => { appState.leaveGuard = null; if (dirty && Tasks.complete(t)) save(); });
}

export { tasksList, taskCard, pageTasks };
