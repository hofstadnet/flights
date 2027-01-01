// Flylogg: dagsvisningen og Sammenlign turer.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { appState } from './state.js';
import { $, $$, TZ, esc, fmtClock, fmtClockS, fmtDate, fmtDur, km, kpi, nOf, num, toast, view } from './base.js';
import { LAUNCHES, nearest, siteName, startLabel } from './sites.js';
import { wing3d, wingById, wings3d } from './wings.js';
import { AS_NOTE, VIZ_OPTS_BTN, airspaceFor, airspaceLayer, bboxOf, fullscreenButton, keepInView, standardLayers } from './layers.js';
import { cleanup, pageToken } from './router.js';
import { cbx, flightKm, flightTitle, isMine, nameLink, pilotHrefOf, press, siteHrefOf, sortFlights } from './common.js';
import { COMP_COLORS, EXT_BATCH, LITE3D, aglSpan, kmh, atTime, breathe, compass, firstIdxAt, groundState, liveOthersHtml, mapPool, ready3d, signed } from './flight.js';
import { flightSiteHref } from './club.js';
import { filmButton } from './film.js';

// ---------- Dagsvisning: alle turer på en dag, spilt av med felles klokke ----------
const ME_COLOR = '#9BD11E';
// circling: termikken regnes også ut for alle sporene (samlingene)
async function dayTracks(date, { circling = false } = {}) {
  const list = (await Store.allFlights()).filter((x) => x.track && x.date === date).sort((a, b) => (a.start || 0) - (b.start || 0));
  const out = [];
  let k = 0;
  // Sporene hentes parallelt, og analysene får pauser imellom, så siden svarer mens de regnes ut
  const owns = await mapPool(list, 6, (o) => Store.getTrack(o.id).catch(() => null));
  for (const [i, o] of list.entries()) {
    const t2 = owns[i]; if (!t2) continue;
    await breathe();
    let a2;
    try { a2 = Analysis.analyze(Parsers.parse(t2.name, t2.text), { altSource: o.altSource, baroOffset: o.baroOffset, light: true, circling }); } catch { continue; }
    if (!a2.hasTime) continue;
    const me = isMine(o);
    out.push({ f: o, me, name: me ? 'Meg' : (o.pilot?.name || 'Ukjent pilot'), href: pilotHrefOf(o), color: me ? ME_COLOR : COMP_COLORS[k++ % COMP_COLORS.length],
      points: a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1), an: a2, on: true });
  }
  // Klubbpiloter fra kilden samme dag, med lagret spor (bare synlig for den som hentet dem)
  let ext = [];
  try { ext = (await Store.ext.flights({ date })).flights.filter((x) => x.trackSaved); } catch { /* ingen klubbdata */ }
  ext = ext.filter((x) => !list.some((o) => String(o.extRef?.tripId) === x.tripId));
  // Klubbsporene i samlede forespørsler (20 i hver, tre om gangen) i stedet for ett og ett
  const kmls = new Map(), batches = [];
  for (let i = 0; i < ext.length; i += EXT_BATCH) batches.push(ext.slice(i, i + EXT_BATCH).map((x) => x.tripId));
  await mapPool(batches, 3, async (ids) => { try { for (const [id, t] of await Store.ext.tracks(ids)) kmls.set(id, t); } catch { /* vises uten disse */ } });
  for (const x of ext) {
    const kml = kmls.get(x.tripId); if (!kml) continue;
    await breathe();
    let a2;
    try { a2 = Analysis.analyze(Parsers.parse(x.tripId + '.kml', kml), { light: true, circling }); } catch { continue; }
    if (!a2.hasTime) continue;
    const points = a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1);
    const site = points.length ? nearest(LAUNCHES, points[0], 1500) : null;
    out.push({ f: { id: 'x-' + x.tripId, date, siteId: site ? site.site : null, launchName: x.takeoff || '', startId: x.startId, landingName: '', duration: x.durationSec, gliderInFile: x.glider, pilot: { name: x.pilot }, pilotId: x.pilotId, ext: true, url: x.url, stats: { score: { km: x.distanceKm || 0 } } },
      me: false, name: x.pilot, href: pilotHrefOf(x), club: x.club, color: COMP_COLORS[k++ % COMP_COLORS.length], points, an: a2, on: true });
  }
  // Samme flytur både i loggen og hos kilden (ofte under ulike navn) tegnes bare én gang. Turen i loggen står først og beholdes.
  const uniq = Peers.uniqueFlights(out, (c) => c.points);
  let n = 0;
  uniq.forEach((c) => { if (!c.me) c.color = COMP_COLORS[n++ % COMP_COLORS.length]; });
  return uniq;
}

// Dager med spor: egne og delte turer, og klubbspor fra kilden. Brukes til kalenderen og ← →.
async function activityDays() {
  const mine = new Map(), club = new Map();
  for (const x of await Store.allFlights()) if (x.track) mine.set(x.date, (mine.get(x.date) || 0) + 1);
  try { (await Store.ext.days()).days.forEach(([d, n]) => club.set(d, n)); } catch { /* ingen klubbdata */ }
  return { mine, club, days: [...new Set([...mine.keys(), ...club.keys()])].sort() };
}

// Månedskalender der dager med turer er uthevet: egne turer sterkt, bare klubbturer svakere
function calendarHtml(month, sel, act) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7, today = new Date().toISOString().slice(0, 10);
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span></span>');
  for (let d = 1; d <= n; d++) {
    const iso = `${month}-${String(d).padStart(2, '0')}`, a = act.mine.get(iso) || 0, c = act.club.get(iso) || 0;
    const cls = [a ? 'mine' : c ? 'club' : '', iso === sel ? 'sel' : '', iso === today ? 'today' : ''].filter(Boolean).join(' ');
    const tip = [a ? `${a} egne` : '', c ? `${c} klubbturer` : ''].filter(Boolean).join(', ');
    cells.push(a || c ? `<a class="${cls}" href="#/dag/${iso}" title="${tip}">${d}</a>` : `<span class="${cls}">${d}</span>`);
  }
  const name = first.toLocaleDateString('nb-NO', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const inMonth = act.days.filter((d) => d.startsWith(month)).length;
  return `<div class="cal-head"><button class="btn sm ghost" data-cal="-1" title="Forrige måned" aria-label="Forrige måned">‹</button><b>${name}</b><button class="btn sm ghost" data-cal="1" title="Neste måned" aria-label="Neste måned">›</button></div>
    <div class="cal-grid">${['ma', 'ti', 'on', 'to', 'fr', 'lø', 'sø'].map((x) => `<i>${x}</i>`).join('')}${cells.join('')}</div>
    <div class="cal-foot muted small"><span class="dot mine"></span>egne turer <span class="dot club"></span>klubbturer · ${nOf(inMonth, 'dag', 'dager')} med turer
      <button class="btn sm ghost" data-calj="-1" title="Forrige måned med turer" aria-label="Forrige måned med turer">«</button><button class="btn sm ghost" data-calj="1" title="Neste måned med turer" aria-label="Neste måned med turer">»</button></div>`;
}
function bindCalendar(date, act) {
  const btn = $('#dcal'), pop = $('#dcalpop'); if (!btn || !pop) return;
  let month = date.slice(0, 7);
  const shift = (mo, k) => { const [y, m] = mo.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7); };
  const draw = () => {
    pop.innerHTML = calendarHtml(month, date, act);
    pop.querySelectorAll('[data-cal]').forEach((b) => b.onclick = () => { month = shift(month, +b.dataset.cal); draw(); });
    pop.querySelectorAll('[data-calj]').forEach((b) => b.onclick = () => {
      const months = [...new Set(act.days.map((d) => d.slice(0, 7)))];
      const t = +b.dataset.calj > 0 ? months.find((x) => x > month) : months.filter((x) => x < month).pop();
      if (t) { month = t; draw(); } else toast('Ingen flere måneder med turer');
    });
  };
  const show = (on) => { pop.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) draw(); };
  btn.onclick = () => show(pop.hidden);
  const close = (e) => { if (!pop.hidden && !pop.contains(e.target) && e.target !== btn) show(false); };
  document.addEventListener('click', close, true); cleanup.push(() => document.removeEventListener('click', close, true));
}

// mode.debrief: gjennomgangen for gruppa (#/debrief/dato, bare Admin). Samme kart, 3D og utvalg som dagsvisningen, med
// stegene og rådene fra js/groupdebrief.js under.
// mode.compare: egne turer fra ulike dager (#/sammenlign, pageCompare), med tiden regnet fra avgangen på hver tur.
// Da er det ingen dato, ingen dagsnavigering og ikke noe utvalg. Overskriften og velgeren kommer fra pageCompare.
async function pageDay(date, site, mode = {}) {
  const deb = !!mode.debrief, base = deb ? 'debrief' : 'dag', cmp = mode.compare || null;
  const stale = pageToken();
  // Dagen henter kalenderen, sporene og klubbturene etter hverandre. På tregt nett står det her imens, ikke en tom side.
  if (!cmp) view.innerHTML = `<section class="card"><p class="muted" role="status">${deb ? 'Henter debriefen …' : 'Henter dagen …'}</p></section>`;
  const act = cmp ? null : await activityDays();
  if (stale()) return;
  const days = act ? act.days : [];
  // Tiden i avspillingen: klokka, eller tid siden avgang når turene sammenlignes
  const clk = cmp ? sinceStart : fmtClockS, clkShort = cmp ? sinceStartShort : fmtClock;
  if (!date && !cmp) {
    // Den siste dagen med spor, ellers i dag (klubbpilotene kan ha fløyet)
    date = days[days.length - 1] || new Date().toISOString().slice(0, 10);
    location.replace(`#/dag/${date}`); return;
  }
  load3D().catch(() => {}); // hentes mens sporene analyseres. Feiler det, sier build3d fra.
  let tracks = cmp ? cmp.tracks : await dayTracks(date, { circling: deb });
  if (stale()) return;
  // Utvalg i adressen: ?omr= (område), ?klubb= og ?pilot=. Klubb og pilot følger med til neste og forrige dag.
  const hp = new URLSearchParams(location.hash.split('?')[1] || '');
  tracks.forEach((c) => { if (c.me && !c.club) c.club = Store.me?.clubShort || ''; });
  // Områder: turer som tok av innen 40 km fra hverandre. Navnet er flystedet med flest turer i området.
  const areas = [];
  for (const c of [...tracks].sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0))) {
    const p0 = c.points[0];
    let a = areas.find((x) => Analysis.dist(x.at, p0) < 40000);
    if (!a) { a = { at: p0, list: [], id: `${p0.lat.toFixed(2)}_${p0.lon.toFixed(2)}` }; areas.push(a); }
    a.list.push(c); c.area = a.id;
  }
  areas.forEach((a) => {
    const n = {};
    a.list.forEach((c) => { const k = c.f.siteId ? siteName(c.f.siteId) : startLabel(c.f.launchName) || ''; if (k) n[k] = (n[k] || 0) + 1; });
    a.name = Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0] || 'Ukjent sted';
  });
  areas.sort((a, b) => b.list.length - a.list.length);
  // Standard: området der du fløy, ellers det med flest turer. «Alle» viser hele landet.
  const myArea = tracks.find((c) => c.me)?.area;
  let omr = cmp ? 'alle' : hp.get('omr') || (areas.length > 1 ? myArea || areas[0].id : 'alle');
  // Fra lista over dager i Debrief: ?sted= velger området der stedet ligger
  const sted = hp.get('sted');
  if (sted && !hp.get('omr')) { const a = areas.find((x) => x.list.some((c) => (c.f.siteId ? siteName(c.f.siteId) : startLabel(c.f.launchName) || '') === sted)); if (a) omr = a.id; }
  if (omr !== 'alle' && !areas.some((a) => a.id === omr)) omr = 'alle';
  if (omr !== 'alle') tracks = tracks.filter((c) => c.area === omr);
  const clubs = [...new Set(tracks.map((c) => c.club).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nb'));
  const klubb = !cmp && clubs.includes(hp.get('klubb')) ? hp.get('klubb') : '';
  if (klubb) tracks = tracks.filter((c) => c.club === klubb);
  const names = [...new Set(tracks.map((c) => c.name))].sort((a, b) => (a === 'Meg' ? -1 : b === 'Meg' ? 1 : a.localeCompare(b, 'nb')));
  const pilot = !cmp && names.includes(hp.get('pilot')) ? hp.get('pilot') : '';
  if (pilot) tracks = tracks.filter((c) => c.name === pilot);
  const sites = [...new Set(tracks.map((c) => c.f.siteId).filter(Boolean))];
  if (site) tracks = tracks.filter((c) => c.f.siteId === site);
  const keep = new URLSearchParams([['klubb', klubb], ['pilot', pilot]].filter(([, v]) => v)).toString();
  const dayHref = (d) => `#/${base}/${d}${keep ? '?' + keep : ''}`;
  const di = days.indexOf(date);
  const prev = days[di - 1], next = days[di + 1];
  const opt = (v, label, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(label)}</option>`;
  // Øverst: forrige dag, kalenderen og neste dag på én linje. Utvalget (flysted, område, klubb, pilot, dato og samlinger)
  // står i «Utvalg», som er åpent på PC og lukket på mobil, med antall valg som er i bruk.
  const used = [site, omr && omr !== 'alle', klubb, pilot].filter(Boolean).length;
  const nav = deb ? '<div class="daynav"><a class="btn" href="#/debrief" title="Dager der flere fløy fra samme sted">← Felles dager</a></div>' : `<div class="daynav">
      ${prev ? `<a class="btn" href="${dayHref(prev)}" title="Forrige dag med turer: ${fmtDate(prev)}" aria-label="Forrige dag med turer, ${fmtDate(prev)}">← <span class="dlong">${fmtDate(prev)}</span><span class="dshort">Forrige</span></a>` : ''}
      <span class="calwrap"><button class="btn" id="dcal" title="Kalender med dagene det er fløyet" aria-expanded="false" aria-controls="dcalpop">📅 Kalender</button><div class="calpop card" id="dcalpop" hidden></div></span>
      ${next ? `<a class="btn" href="${dayHref(next)}" title="Neste dag med turer: ${fmtDate(next)}" aria-label="Neste dag med turer, ${fmtDate(next)}"><span class="dlong">${fmtDate(next)}</span><span class="dshort">Neste</span> →</a>` : ''}</div>`;
  const filters = `<details class="dayfilt" id="dfilt"${used || !matchMedia('(max-width: 600px)').matches ? ' open' : ''}><summary>Utvalg${used ? ` <span class="badge">${used}</span>` : ''}</summary><div class="actions">
      <select id="dsite" aria-label="Flysted"><option value="">Alle flysteder</option>${sites.map((s) => `<option value="${esc(s)}" ${s === site ? 'selected' : ''}>${esc(siteName(s))}</option>`).join('')}</select>
      ${areas.length > 1 ? `<select id="darea" title="Turer som tok av innen 40 km fra hverandre">${opt('alle', 'Alle områder', omr)}${areas.map((a) => opt(a.id, `${a.name} (${a.list.length})`, omr)).join('')}</select>` : ''}
      ${clubs.length ? `<select id="dclub" aria-label="Klubb">${opt('', 'Alle klubber', klubb)}${clubs.map((c) => opt(c, c, klubb)).join('')}</select>` : ''}
      ${areas.length || clubs.length ? `<select id="dpilot" aria-label="Pilot">${opt('', 'Alle piloter', pilot)}${names.map((n) => opt(n, n, pilot)).join('')}</select>` : ''}
      ${deb ? '' : `<input type="date" id="ddate" value="${date}" max="${new Date().toISOString().slice(0, 10)}" title="Gå til dato" aria-label="Gå til dato">
      ${Store.me?.admin ? '<a class="btn" href="#/debrief" title="Dager der minst to piloter fløy fra samme sted">Felles dager</a>' : ''}
      <a class="btn" href="#/samlinger?fra=${date}" title="Flere dager og piloter samlet, for eksempel en camp">Samlinger</a>`}</div></details>`;
  const place = omr !== 'alle' ? areas.find((a) => a.id === omr)?.name : '';
  // Debrief er en fane på dagen (bare Admin), ikke en egen side i menyen: samme dag, kart og 3D, med stegene under
  const omrQ = omr && omr !== 'alle' ? '?omr=' + encodeURIComponent(omr) : '';
  const tabs = Store.me?.admin && !cmp ? `<nav class="tabs daytabs" aria-label="Visning av dagen"><a class="tab${deb ? '' : ' active'}" href="#/dag/${date}${omrQ}"${deb ? '' : ' aria-current="page"'}>Dagen</a><a class="tab${deb ? ' active' : ''}" href="#/debrief/${date}${omrQ}"${deb ? ' aria-current="page"' : ''} title="Gjennomgang av dagen for hele gruppa, steg for steg">Debrief</a></nav>` : '';
  const title = cmp ? cmp.head : `<header class="page-head"><div><div class="crumbs">${deb ? '<a href="#/dag">Dagsvisning</a>' : 'Dagsvisning'}</div><h1>${fmtDate(date)}${site ? ' · ' + esc(siteName(site)) : deb && place ? ' · ' + esc(place) : ''}</h1></div>${nav}</header>${tabs}${filters}`;
  // Nytt utvalg: område nullstiller flysted og pilot, klubb nullstiller pilot
  const bindFilters = () => {
    const go = (o) => {
      const q = new URLSearchParams(Object.entries({ omr, klubb, pilot, ...o }).filter(([, v]) => v));
      const keepSite = !('omr' in o) && site;
      location.hash = `#/${base}/${date}${keepSite ? '/' + site : ''}${q.toString() ? '?' + q : ''}`;
    };
    const a = $('#darea'); if (a) a.onchange = () => go({ omr: a.value, pilot: '' });
    const c = $('#dclub'); if (c) c.onchange = () => go({ klubb: c.value, pilot: '' });
    const pl = $('#dpilot'); if (pl) pl.onchange = () => go({ pilot: pl.value });
    const s = $('#dsite'); if (s) s.onchange = () => { const q = new URLSearchParams([['omr', omr], ['klubb', klubb], ['pilot', pilot]].filter(([, v]) => v)).toString(); location.hash = `#/${base}/${date}${s.value ? '/' + s.value : ''}${q ? '?' + q : ''}`; };
  };
  if (!tracks.length) {
    view.innerHTML = title + `<p class="hn-empty">${klubb || pilot || site ? 'Ingen turer med spor med dette utvalget.' : 'Ingen turer med spor denne dagen. Dagene med turer er uthevet i kalenderen.'}</p>`;
    bindDayNav(date, act); bindFilters(); return;
  }

  const best = (fn) => tracks.reduce((b, c) => (fn(c) > fn(b) ? c : b), tracks[0]);
  const xcOf = (c) => c.f.stats?.score?.km || 0;
  const durOf = (c) => (c.points[c.points.length - 1].t - c.points[0].t) / 1000;
  const bx = best(xcOf), bd = best(durOf), ba = best((c) => c.an.maxAlt);
  const pilots = new Set(tracks.map((c) => (c.me ? 'me' : c.name)));
  const kpiHtml = `
    <section class="kpis">
      ${kpi('Piloter', num(pilots.size), `${nOf(tracks.length, 'tur', 'turer')} med spor`)}
      ${kpi('Lengste XC', num(xcOf(bx), 1) + ' km', esc(bx.name))}
      ${kpi('Lengste tur', fmtDur(durOf(bd)), esc(bd.name))}
      ${kpi('Høyest', num(ba.an.maxAlt) + ' moh', esc(ba.name))}
    </section>
`;
  const tableHtml = `      <section class="card flush">
      <table class="tbl daytbl rows"><thead><tr><th>${cbx('id="dall" aria-label="Vis alle pilotene" checked')}</th><th>Pilot</th><th>Vinge</th><th>Flysted</th><th>I lufta</th><th class="r">Tid</th><th class="r">XC</th><th class="r">Maks</th><th></th></tr></thead><tbody>
      ${tracks.map((c, i) => `<tr><td data-m="v">${cbx(`data-d="${i}" aria-label="Vis ${esc(c.name)}" checked`)}</td>
        <td data-m="a"><span class="sw" style="--c:${c.color}"></span> <b>${nameLink(c.href, esc(c.name))}</b>${c.club ? ` <span class="muted small">${esc(c.club)}</span>` : ''}</td>
        <td>${esc((wingById(c.f.wingId) || {}).name || c.f.gliderInFile || '–')}</td>
        <td>${nameLink(flightSiteHref(c.f), esc(c.f.siteId ? siteName(c.f.siteId) : startLabel(c.f.launchName)))}${c.f.landingName ? ' → ' + esc(c.f.landingName) : ''}</td>
        <td>${fmtClock(c.points[0].t)}–${fmtClock(c.points[c.points.length - 1].t)}</td>
        <td class="r" data-m="b">${fmtDur(durOf(c))}</td>${xcOf(c) ? `<td class="r" data-l="XC">${num(xcOf(c), 1)} km</td>` : '<td class="r m-hide">–</td>'}<td class="r" data-l="Maks">${num(c.an.maxAlt)} m</td>
        <td data-m="end" data-go><a href="#/tur/${c.f.id}">Åpne</a></td></tr>`).join('')}
      </tbody></table></section>
`;
  const vizHtml = `      <section class="card flush viz">
      <div class="viz-tabs"><button class="tab active" data-v="3d" aria-pressed="true">3D</button><button class="tab" data-v="map" aria-pressed="false">Kart</button>
        <span class="sp"></span>${VIZ_OPTS_BTN}<div class="viz-opts" id="vizopts">
        <select id="follow" title="Kameraet og kartet følger valgt pilot under avspilling"><option value="">Fritt kamera</option>${tracks.map((c) => `<option value="${c.f.id}">Følg ${esc(c.name)}</option>`).join('')}</select>
        <label class="chk" title="Når kameraet følger en pilot, går det sakte rundt piloten under avspilling"><input type="checkbox" id="orbit3" checked> Sving</label>
        <label class="chk" title="Navnelapper på pilotene i 3D"><input type="checkbox" id="names3" checked> Navn</label>
        <label class="chk" title="Stedsnavn i 3D (der tjenesten for stedsnavn dekker)"><input type="checkbox" id="places3" checked> Steder</label>
        <label class="chk" title="${esc(AS_NOTE)}"><input type="checkbox" id="asp"> Luftrom</label>
        <select id="exag" aria-label="Overdriv høyden"><option value="1">Høyde 1×</option><option value="1.5">1,5×</option><option value="2">2×</option></select>
        <select id="tex" aria-label="Kartlag i 3D"><option value="sat">Flyfoto</option><option value="topo">Kart</option></select>
        <button class="btn sm" id="reset3d">Nullstill</button></div></div>
      <p class="muted small viz-note" id="area3d" hidden></p>
      <div class="viz-body"><div id="v3d" class="v3d"></div><div id="map" class="map" hidden></div>
        <div class="live-stack"><div class="live" id="live"></div><div class="live-others" id="liveo"></div></div></div>
      <div class="player">
        <div class="player-ctl"><button class="btn sm" id="play" aria-label="Spill av eller pause">▶</button>
          <select id="spd" aria-label="Fart på avspillingen"><option value="20">20×</option><option value="60" selected>60×</option><option value="150">150×</option><option value="400">400×</option><option value="1000">1000×</option></select></div>
        <canvas id="baro" class="baro"></canvas>
      </div>
      ${deb ? '<div class="gstep" id="gstep" hidden><button class="btn sm" id="gprev" aria-label="Forrige steg">◀</button><button class="gstep-t" id="gcur" type="button"></button><button class="btn sm" id="gnext" aria-label="Neste steg">▶</button></div>' : ''}
      <p class="muted small pad2">${DAY_NOTE}</p>
    </section>`;
  view.innerHTML = title + (cmp ? compareTable(tracks) + vizHtml.replace(DAY_NOTE, CMP_NOTE) : deb ? vizHtml + `<section class="card gdeb" id="gdeb"><h2>Gjennomgang steg for steg</h2><p class="muted" role="status">Lager gjennomgangen …</p></section>
    <section class="card gadv" id="gadv" hidden></section>` + tableHtml : kpiHtml + tableHtml + vizHtml);
  if (cmp) { cmp.bind(); compareWx(tracks); } else { bindDayNav(date, act); bindFilters(); }

  // Felles klokke: et «spor» med ett punkt hvert 2. sekund
  const T0 = Math.min(...tracks.map((c) => c.points[0].t)), T1 = Math.max(...tracks.map((c) => c.points[c.points.length - 1].t));
  const lat0 = tracks[0].points[0].lat, lon0 = tracks[0].points[0].lon;
  const clockPts = [];
  for (let t = T0; t <= T1; t += 2000) clockPts.push({ t, lat: lat0, lon: lon0, alt: 0, vario: null });
  const clock = { points: clockPts, takeoffIdx: 0, landingIdx: clockPts.length - 1, hasTime: true, phases: [], thermals: [],
    takeoff: { lat: lat0, lon: lon0, alt: 0, t: T0 }, landing: { lat: lat0, lon: lon0, alt: 0, t: T1 } };

  let cur = 0, v3d = null, map = null, markers = {}, playing = false, raf = 0;
  const dayAc = new AbortController();
  const on = () => tracks.filter((c) => c.on);
  // 3D tegner ett terrengkart. Ligger turene langt fra hverandre (f.eks. i forskjellige land), blir det for grovt eller
  // for stort. Da viser 3D bare områdene innen 150 km fra ett område: der piloten du følger tok av, ellers ditt eget
  // eller det med flest turer. Følger du en pilot et annet sted, bygges 3D for det området. Kartet viser alle.
  const NEAR = 150000;
  const areaAt = (id) => areas.find((a) => a.id === id).at;
  const near = (c, id) => Analysis.dist(areaAt(c.area), areaAt(id)) <= NEAR;
  let focus = null; // området 3D viser, eller null når alle får plass
  function pickFocus() {
    const list = on(), ids = [...new Set(list.map((c) => c.area))];
    if (!ids.some((a) => ids.some((b) => Analysis.dist(areaAt(a), areaAt(b)) > 2 * NEAR))) return null;
    const fw = list.find((c) => c.f.id === $('#follow').value);
    if (fw) return focus && near(fw, focus) ? focus : fw.area;
    if (focus && list.some((c) => near(c, focus))) return focus;
    const mine = list.find((c) => c.me);
    return mine ? mine.area : areas.find((a) => ids.includes(a.id)).id;
  }
  const inFocus = () => (focus ? on().filter((c) => near(c, focus)) : on());
  // Klokka står ved den første avgangen blant pilotene i 3D, så terrenget bare dekker dem
  const clockFor = (list) => {
    const s = (list[0] || tracks[0]).points[0];
    return { ...clock, points: clockPts.map((q) => ({ ...q, lat: s.lat, lon: s.lon })) };
  };
  const defs = () => [{ label: 'Høyde', height: 1, unit: 'm', series: on().length ? on().map((c) => ({ get: (p) => (atTime(c.points, p.t) || {}).alt, color: c.color, width: c.me ? 1.8 : 1.2 })) : [{ get: () => null }] }];
  const baro = Charts.panels($('#baro'), clock, defs(), { onHover: (i) => setIdx(i), fmtT: cmp ? sinceStartShort : undefined });

  function setIdx(i) {
    i = Math.max(0, Math.min(clockPts.length - 1, Number.isFinite(+i) ? Math.round(+i) : cur));
    cur = i;
    const t = clockPts[i].t;
    if (v3d) v3d.setIndex(i);
    baro.setCursor(i);
    const rows = on().map((c) => ({ c, q: atTime(c.points, t) }));
    rows.forEach(({ c, q }) => {
      const m = markers[c.f.id]; if (!m) return;
      if (q) m.setLatLng([q.lat, q.lon]).setStyle({ opacity: 1, fillOpacity: 1 }); else m.setStyle({ opacity: 0, fillOpacity: 0 });
    });
    const air = rows.filter((r) => r.q).sort((a, b) => b.q.alt - a.q.alt);
    const state = (c) => (cmp ? `landet etter ${fmtDur(c.points[c.points.length - 1].t / 1000)}` : groundState(c.points, t));
    $('#live').innerHTML = `<div><b>${clk(t)}</b><span>${cmp ? 'etter avgang' : 'klokke'}</span></div><div><b>${air.length} av ${rows.length}</b><span>i lufta</span></div>`;
    const fw = $('#follow').value;
    if (map && fw) { const r = rows.find((x) => x.c.f.id === fw); if (r && r.q) keepInView(map, [r.q.lat, r.q.lon]); }
    $('#liveo').innerHTML = liveOthersHtml([...air, ...rows.filter((r) => !r.q)].map(({ c, q }) => ({ c, q,
      info: q ? `<span>${num(q.alt)} m</span>${aglSpan(v3d, q)}<span class="${q.vario > 0 ? 'up' : 'dn'}">${q.vario != null ? signed(q.vario, 1) + ' m/s' : ''}</span>${kmh(q)}<span class="far">${km(Analysis.dist(c.points[0], q))} fra start</span>` : `<span class="muted">${state(c)}</span>` })), fw, t);
    if (gd) debriefAt(t);
  }
  let buildAc = null;
  async function build3d() {
    // Et nytt bygg stopper det forrige, så bare ett 3D-kart lever
    buildAc?.abort();
    const ac = buildAc = new AbortController();
    dayAc.signal.addEventListener('abort', () => ac.abort(), { once: true });
    if (v3d) { v3d.dispose(); v3d = null; }
    focus = pickFocus();
    const shown = inFocus();
    $('#area3d').hidden = !focus;
    if (focus) $('#area3d').textContent = `Turene ligger langt fra hverandre, så 3D viser bare området rundt ${areas.find((a) => a.id === focus).name}. Velg en pilot for å se et annet sted. Kartet viser alle.`;
    // Luftrommet hentes først. Er dagen forlatt imens, finnes ikke bryterne lenger.
    const [airspace, ok] = await Promise.all([airspaceFor(bboxOf(shown.flatMap((c) => c.points.filter((_, i) => i % 50 === 0)))), ready3d(ac.signal, build3d)]);
    if (ac.signal.aborted || !ok) return;
    const ow = await wings3d(shown.map((c) => ({ wing: wing3d(c.f), fallback: { c: [c.color, '#12354A'], u: '#ffffff' } })));
    if (ac.signal.aborted) return;
    const v = await View3D.create($('#v3d'), clockFor(shown), { signal: ac.signal, lite: LITE3D, texture: $('#tex').value, airspace, airspaceOn: $('#asp').checked, hideMain: true, others: shown.map((c, i) => ({ id: c.f.id, name: c.name, color: c.color, points: c.points, wing: ow[i] })) });
    if (ac.signal.aborted || !v) { v?.dispose(); return; }
    v3d = v;
    v3d.setFollow($('#follow').value); v3d.setOrbit?.($('#orbit3').checked); if ($('#names3')) v3d.setLabels($('#names3').checked); v3d.setPlaces($('#places3').checked);
    v3d.setExaggeration(+$('#exag').value);
    setIdx(cur);
  }
  function buildMapDay() {
    $('#map').hidden = false;
    map = L.map('map');
    fitDayMap(!!$('#follow').value);
    markers = {};
    on().forEach((c) => {
      L.polyline(c.points.filter((_, i) => i % 3 === 0).map((p) => [p.lat, p.lon]), { color: c.color, weight: c.me ? 3.5 : 2.5, opacity: 0.9 }).addTo(map);
      markers[c.f.id] = L.circleMarker([c.points[0].lat, c.points[0].lon], { radius: 7, color: '#fff', fillColor: c.color, fillOpacity: 1, weight: 2 })
        .bindTooltip(esc(c.name), { permanent: true, direction: 'right', className: 'maplbl' }).addTo(map);
    });
    const asLayer = L.layerGroup();
    airspaceFor(bboxOf(on().flatMap((c) => c.points.filter((_, i) => i % 50 === 0)))).then((fs) => airspaceLayer(fs).addTo(asLayer));
    standardLayers(map, { airspace: false, overlays: { Luftrom: asLayer } });
    gmarks = null;
    if (gd) debriefMarks();
  }
  // Kartet viser alle. Ligger turene spredt og du følger en pilot, viser det området 3D viser.
  function fitDayMap(region) {
    const all = (region && focus ? inFocus() : on()).flatMap((c) => c.points.filter((_, i) => i % 20 === 0).map((p) => [p.lat, p.lon]));
    map.fitBounds(L.latLngBounds(all.length ? all : [[lat0, lon0]]), { padding: [20, 20] });
  }
  // Følg en pilot (id), eller ingen (''). Er piloten ikke i lufta nå, hopper klokka til avgangen (eller til jumpTo).
  // Tok piloten av utenfor området 3D viser, bygges 3D for området til piloten.
  function followPilot(id, jumpTo) {
    $('#follow').value = id;
    const c = id ? tracks.find((x) => x.f.id === id) : null;
    if (c && jumpTo == null) {
      const t = clockPts[cur].t;
      if (t < c.points[0].t || t > c.points[c.points.length - 1].t) jumpTo = c.points[0].t;
    }
    if (jumpTo != null) cur = firstIdxAt(clockPts, jumpTo);
    const moved = pickFocus() !== focus;
    if (moved) build3d(); else if (v3d) v3d.setFollow(id);
    // Kartet zoomer til området når det byttes, eller når det viser mye mer enn området (f.eks. hele verden)
    if (map && c && focus && (moved || map.distance(map.getBounds().getSouthWest(), map.getBounds().getNorthEast()) > 4 * NEAR)) fitDayMap(true);
    setIdx(cur);
  }
  build3d();
  setIdx(0);
  cleanup.push(() => { dayAc.abort(); playing = false; cancelAnimationFrame(raf); v3d && v3d.dispose(); map && map.remove(); });

  const refresh = () => {
    baro.setDefs(defs());
    build3d(); // velger også området 3D viser, som kartet bruker
    if (map) { map.remove(); map = null; markers = {}; if (!$('#map').hidden) buildMapDay(); }
  };
  $$('[data-d]').forEach((el) => el.onchange = () => { tracks[+el.dataset.d].on = el.checked; $('#dall').checked = tracks.every((c) => c.on); refresh(); });
  $('#dall').onchange = (e) => { tracks.forEach((c, i) => { c.on = e.target.checked; $(`[data-d="${i}"]`).checked = c.on; }); refresh(); };
  $('#exag').onchange = (e) => v3d && v3d.setExaggeration(+e.target.value);
  $('#tex').onchange = build3d;
  $('#reset3d').onclick = () => v3d && v3d.resetView();
  $('#follow').onchange = (e) => followPilot(e.target.value);
  $('#orbit3').onchange = (e) => v3d && v3d.setOrbit(e.target.checked);
  $('#asp').onchange = (e) => v3d && v3d.setAirspace(e.target.checked);
  if ($('#names3')) $('#names3').onchange = (e) => v3d && v3d.setLabels(e.target.checked);
  $('#places3').onchange = (e) => v3d && v3d.setPlaces(e.target.checked);
  $('.viz .viz-tabs').append(fullscreenButton($('.viz'), () => map && setTimeout(() => map.invalidateSize()), {
    pos: () => cur / Math.max(1, clockPts.length - 1),
    label: () => clkShort(clockPts[cur].t),
    seek: (fr) => setIdx(fr * (clockPts.length - 1)),
  }));
  // Film av avspillingen (js/app/film.js): bare pilotene som er valgt i lista
  const trackOf = (id) => tracks.find((c) => c.on && c.f.id === id)?.points || null;
  $('.viz .viz-tabs').append(filmButton($('.viz'), {
    v3d: () => v3d,
    pilots: () => on().map((c) => ({ id: c.f.id, name: c.me ? Store.me?.name || c.name : c.name })),
    current: () => $('#follow').value,
    follow: (id) => followPilot(id),
    range: (id) => { const p = trackOf(id); return p && p.length ? [p[0].t, p[p.length - 1].t] : null; },
    seek: (T) => setIdx(firstIdxAt(clockPts, T)),
    at: (id, T) => atTime(trackOf(id) || [], T),
    clock: (T) => clk(T),
    title: () => (cmp ? 'Sammenlign turer' : [fmtDate(date), site ? siteName(site) : ''].filter(Boolean).join(' · ')),
    names: () => $('#names3')?.checked ?? true,
    get others() { return on().length > 1; },
    pause: () => { if (playing) $('#play').click(); },
    restore: () => { if (v3d && $('#names3')) v3d.setLabels($('#names3').checked); setIdx(cur); },
  }));
  $('#liveo').addEventListener('click', (e) => {
    const d = e.target.closest('[data-follow]'); if (!d) return;
    if (d.dataset.jump) { followPilot(d.dataset.follow, +d.dataset.jump); return; }
    followPilot($('#follow').value === d.dataset.follow ? '' : d.dataset.follow);
  });
  $$('.viz-tabs [data-v]').forEach((b) => b.onclick = () => {
    press($$('.viz-tabs [data-v]'), (x) => x === b, 'active');
    $('#v3d').hidden = b.dataset.v !== '3d'; $('#map').hidden = b.dataset.v !== 'map';
    if (b.dataset.v === 'map' && !map) { buildMapDay(); setIdx(cur); }
    if (map) map.invalidateSize();
  });
  $('#play').onclick = () => {
    playing = !playing; $('#play').textContent = playing ? '❚❚' : '▶';
    let last = performance.now(), acc = 0;
    const tick = (now) => {
      if (!playing) return;
      const spd = +($('#spd') || {}).value; if (!spd) { playing = false; return; }
      acc += (now - last) * spd; last = now;
      const steps = Math.floor(acc / 2000);
      if (steps) { acc -= steps * 2000; setIdx(Math.min(clockPts.length - 1, cur + steps)); }
      if (cur >= clockPts.length - 1) { playing = false; $('#play').textContent = '▶'; return; }
      raf = requestAnimationFrame(tick);
    };
    if (cur >= clockPts.length - 1) cur = 0;
    if (playing) raf = requestAnimationFrame(tick);
  };

  // ----- Debrief for gruppa (js/groupdebrief.js) -----
  // Hvert steg og hvert råd flytter klokka, kameraet i 3D og kartet til stedet og øyeblikket, og stedet vises som en søyle
  // i 3D og et nummer på kartet. Under avspilling markeres steget man er i.
  var gd = null, gsel = -1, gnow = -2, gmarks = null; // var: setIdx og buildMapDay over bruker dem
  if (deb) startDebrief();
  async function startDebrief() {
    const box = $('#gdeb'), adv = $('#gadv');
    const who = (c) => (c.me ? Store.me?.name || 'Meg' : c.name);
    const list = tracks.map((c) => ({ id: c.f.id, name: who(c), points: c.points, thermals: c.an?.thermals || [] }));
    // Luftrommet (samme tjeneste som ellers i appen) kan forklare at noen gikk ut av termikken like under en grense
    let zones = null;
    try {
      const b = bboxOf(tracks.flatMap((c) => c.points.filter((_, i) => i % 50 === 0)));
      zones = (await Store.airspace([b[1] - 0.05, b[0] - 0.05, b[3] + 0.05, b[2] + 0.05])).zones || null;
    } catch { /* uten luftrom */ }
    if (stale() || !box.isConnected) return;
    await new Promise((r) => setTimeout(r, 0)); // la siden tegne før utregningen
    try { gd = GroupDebrief.build(list, { zones, airspace: window.Airspace, tz: TZ }); } catch (e) { console.error(e); box.innerHTML = '<h2>Gjennomgang steg for steg</h2><p class="alert">Gjennomgangen kunne ikke regnes ut for denne dagen.</p>'; return; }
    if (!gd.steps.length) { box.innerHTML = '<h2>Gjennomgang steg for steg</h2><p>Trenger minst to piloter med spor i utvalget. Velg et annet område eller en annen dag.</p>'; gd = null; return; }
    const nTh = gd.clusters.length;
    box.innerHTML = `<div class="card-head flushhead"><h2>Gjennomgang steg for steg</h2><span class="sp"></span><span class="muted small">${nOf(gd.pilots.length, 'pilot', 'piloter')} · ${nOf(nTh, 'felles termikk', 'felles termikker')}</span></div>
      ${nTh ? '' : '<p class="muted">Ingen felles termikk: pilotene var ikke i samme boble samtidig, eller sporene er for grove til å se det.</p>'}
      <ol class="gsteps">${gd.steps.map((st, i) => `<li class="gst gst-${st.kind}${st.warn ? ' warn' : ''}" data-step="${i}">
        <button type="button" class="gst-h" data-go="${i}" title="Vis i 3D og på kartet"><span class="gno">${i + 1}</span><span class="gst-tt">${esc(st.title)}</span><span class="gst-go" aria-hidden="true">▶</span></button>
        ${st.lines.map((l) => `<p>${esc(l)}</p>`).join('')}
        ${st.rows ? `<div class="hscroll"><table class="tbl small gtbl2"><thead><tr><th>Pilot</th><th>Inn</th><th class="r">Høyde</th><th class="r">Stig</th><th>Retning</th><th class="r">Radius</th><th></th></tr></thead><tbody>
          ${st.rows.map((r) => `<tr${r.opposite ? ' class="opp"' : ''}><td><b>${esc(r.name)}</b></td><td>${fmtClock(r.enter)}</td><td class="r">${num(r.enterAlt)}–${num(r.top)} m</td><td class="r">${num(r.avg, 1)} m/s</td>
            <td>${esc(r.dir)}${r.opposite ? ' ⚠' : ''}</td><td class="r">${r.radius ? num(r.radius) + ' m' : '–'}</td><td><button type="button" class="link small" data-fp="${esc(r.id)}" data-ft="${r.enter}">Følg</button></td></tr>`).join('')}</tbody></table></div>` : ''}</li>`).join('')}</ol>
      <p class="muted small">Felles termikk: to eller flere piloter i samme boble samtidig (innen ${GroupDebrief.NEAR_H + 150} m i minst 20 sekunder). Retningen sammenlignes når pilotene var innen ${GroupDebrief.NEAR_H} m og ${GroupDebrief.NEAR_V} m i høyde.
        Sporene viser ikke vikeplikt, hva pilotene så eller hvorfor de valgte som de gjorde, så dette er et utgangspunkt for praten, ikke en fasit.</p>`;
    const rows = gd.pilots.map((p) => ({ p, l: gd.advice.get(p.id) || [] })).filter((x) => x.l.length);
    adv.hidden = false;
    adv.innerHTML = `<h2>Råd per pilot</h2>
      ${rows.length ? `<div class="gpils">${rows.map(({ p, l }) => `<div class="gpil"><h3>${esc(p.name)}</h3>${l.map((x, k) => `<div class="insight ${x.tone}"><div class="ins-title">${esc(x.title)}</div><div class="ins-text">${esc(x.text)}</div>
        <button type="button" class="link small" data-adv="${esc(p.id)}" data-k="${k}">Vis øyeblikket i 3D</button></div>`).join('')}</div>`).join('')}</div>` : '<p class="muted">Ingen råd ut fra sporene denne dagen.</p>'}
      <p class="muted small">Ett til tre forslag per pilot, ut fra det sporene viser: først retningen i bobla, så stigningen og når pilotene gikk ut, og noe som gikk bra.</p>`;
    const show = () => $('.viz').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    box.addEventListener('click', (e) => {
      const g = e.target.closest('[data-go]'); if (g) { goStep(+g.dataset.go); show(); return; }
      const fp = e.target.closest('[data-fp]'); if (fp) { followPilot(fp.dataset.fp, +fp.dataset.ft); markStep(+fp.closest('[data-step]').dataset.step); show(); }
    });
    adv.addEventListener('click', (e) => {
      const b = e.target.closest('[data-adv]'); if (!b) return;
      const x = (gd.advice.get(b.dataset.adv) || [])[+b.dataset.k]; if (!x) return;
      const k = gd.steps.findIndex((st) => st.kind === 'termikk' && st.cluster === x.cluster);
      followPilot(x.id, x.t);
      v3d?.setSpot(k >= 0 ? gd.steps[k] : null);
      if (k >= 0) markStep(k);
      show();
    });
    $('#gstep').hidden = false;
    $('#gprev').onclick = () => goStep(Math.max(0, (gsel >= 0 ? gsel : Math.max(0, gnow)) - 1));
    $('#gnext').onclick = () => goStep(Math.min(gd.steps.length - 1, (gsel >= 0 ? gsel : gnow) + 1));
    $('#gcur').onclick = () => goStep(gsel >= 0 ? gsel : Math.max(0, gnow));
    if (map) debriefMarks();
    debriefAt(clockPts[cur].t);
    markStep(-1);
  }
  function goStep(i) {
    if (!gd || i < 0 || i >= gd.steps.length) return;
    const st = gd.steps[i];
    $('#follow').value = ''; v3d?.setFollow('');
    setIdx(firstIdxAt(clockPts, st.t));
    v3d?.focusAt(st.lat, st.lon, st.alt);
    v3d?.setSpot(st.kind === 'termikk' ? st : null);
    if (map && !$('#map').hidden) map.setView([st.lat, st.lon], Math.max(map.getZoom(), 13));
    markStep(i);
  }
  // Steget som er valgt: uthevet i lista, og navnet i linja under avspillingen (også i fullskjerm)
  function markStep(i) {
    gsel = i;
    $$('#gdeb .gst').forEach((li) => { const on = +li.dataset.step === i; li.classList.toggle('on', on); if (on) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
    const k = i >= 0 ? i : Math.max(0, gnow), st = gd.steps[k];
    $('#gcur').textContent = `${k + 1}/${gd.steps.length} · ${st.title}`;
  }
  // Under avspilling: steget klokka er i
  function debriefAt(t) {
    const k = GroupDebrief.stepAt(gd.steps, t);
    if (k === gnow) return;
    gnow = k;
    $$('#gdeb .gst').forEach((li) => li.classList.toggle('now', +li.dataset.step === k));
    if (playing && k >= 0) { gsel = -1; markStep(-1); if (gd.steps[k].kind === 'termikk') v3d?.setSpot(gd.steps[k]); }
  }
  // Nummer på kartet for hver felles termikk. Trykk for å gå dit.
  function debriefMarks() {
    gmarks?.remove();
    gmarks = L.layerGroup().addTo(map);
    gd.steps.forEach((st, i) => {
      if (st.kind !== 'termikk') return;
      L.circleMarker([st.lat, st.lon], { radius: 11, color: st.warn ? '#f5a524' : '#C8F238', weight: 3, fillColor: '#12354A', fillOpacity: 0.55 })
        .bindTooltip(String(i + 1), { permanent: true, direction: 'center', className: 'gmark' }).on('click', () => goStep(i)).addTo(gmarks);
    });
  }
}
function bindDayNav(date, act) {
  if (act) bindCalendar(date, act);
  const s = $('#dsite'); if (s) s.onchange = () => { location.hash = `#/dag/${date}${s.value ? '/' + s.value : ''}`; };
  const d = $('#ddate'); if (d) d.onchange = () => { if (/^\d{4}-\d\d-\d\d$/.test(d.value)) location.hash = `#/dag/${d.value}`; };
}

// ---------- Sammenlign turer ----------
// To til seks turer med spor i samme 3D, kart og høydegraf, med nøkkeltallene side om side:
// #/sammenlign?t=<id>,<id>…&x=<tur hos kilden>,…&sted=<flysted>. t er turer i Flylogg (dine egne og de andre har delt
// med deg), x er klubbturer fra kilden (bare for den som ser dem, src/extview.js). Tiden regnes fra avgangen på hver tur,
// så turene starter samtidig i avspillingen. Kart, 3D og graf er dagsvisningen (pageDay med mode.compare).
// «Velg turer» har dine turer fra samme sted, og turene på samme rute som den første turen (js/routes.js): dine egne, de
// andre har delt med deg og klubbturene, også fra andre startsteder. Ingenting lagres.
const CMP_MAX = 6, CMP_LIST = 60, ROUTE_LIST = 15;
const DAY_NOTE = 'Klokka går fra første start til siste landing. Lista til høyre er sortert etter høyde. Dra i grafen for å hoppe i tid.';
const CMP_NOTE = 'Tiden regnes fra avgangen på hver tur, så turene starter samtidig. Lista til høyre er sortert etter høyde. Dra i grafen for å hoppe i tid.';
const hms = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]; };
const p2 = (n) => String(n).padStart(2, '0');
const sinceStart = (ms) => { const [h, m, x] = hms(ms); return `${h}:${p2(m)}:${p2(x)}`; };
const sinceStartShort = (ms) => { const [h, m] = hms(ms); return `${h}:${p2(m)}`; };
const cmpHref = (ids, site, xids = []) => '#/sammenlign?' + new URLSearchParams([['t', ids.join(',')], ['x', xids.join(',')], ['sted', site || '']].filter(([, v]) => v));
const TRIP = /^\d{1,9}$/;
const kmOf = (m) => (m < 1000 ? num(Math.round(m / 10) * 10) + ' m' : num(m / 1000, 1) + ' km');

// Turene på samme rute som base (en tur i Flylogg med analysert spor): { log: [{ f, d }], ext: [{ x, d }] }, de likeste først.
// Klubbturene som alt er i Flylogg (samme tur hos kilden, eller samme dag med avgang og landing på samme sted), er ikke med.
async function routeCandidates(base, all) {
  const b = Routes.base(Routes.line(base.stats));
  if (!b) return null;
  const log = [];
  for (const f of all) {
    if (f.id === base.id) continue;
    const hit = Routes.match(b, Routes.line(f.stats));
    if (hit) log.push({ f, d: hit.d, score: hit.score });
  }
  log.sort((x, y) => x.score - y.score);
  let ext = [];
  try { ext = (await Store.ext.routeFlights(Routes.encode(b.pts))).flights || []; } catch { /* ingen klubbturer */ }
  const refs = new Set(all.map((f) => String(f.extRef?.tripId || '')).filter(Boolean));
  const near = (p, q, m) => Array.isArray(p) && Array.isArray(q) && Routes.dist({ lat: p[0], lon: p[1] }, { lat: q[0], lon: q[1] }) <= m;
  const sameAs = (x) => [base, ...log.map((c) => c.f)].some((f) => f.date === x.date && near(f.stats?.to, x.to, 300) && near(f.stats?.ld, x.ld, 500));
  ext = ext.filter((x) => TRIP.test(String(x.trip)) && !refs.has(String(x.trip)) && !sameAs(x)).map((x) => ({ x, d: x.d }));
  return { log, ext };
}

async function pageCompare() {
  const stale = pageToken();
  const hp = new URLSearchParams(location.hash.split('?')[1] || '');
  // Turer i Flylogg med spor: dine egne og de andre har delt med deg
  const all = sortFlights((await Store.allFlights()).filter((f) => f.track && !f.ext));
  if (stale()) return;
  const mine = all.filter(isMine);
  const byId = new Map(all.map((f) => [f.id, f]));
  const ids = [...new Set((hp.get('t') || '').split(',').filter((id) => byId.has(id)))].slice(0, CMP_MAX);
  const xids = [...new Set((hp.get('x') || '').split(',').filter((x) => TRIP.test(x)))].slice(0, CMP_MAX - ids.length);
  const site = hp.has('sted') ? hp.get('sted') : byId.get(ids[0])?.siteId || '';
  const here = site ? mine.filter((f) => f.siteId === site) : mine;
  // Med bare én tur valgt (fra tursiden) eller ingen (fra flystedet): de nyeste fra samme sted, til sammen tre
  if (ids.length + xids.length < 2) {
    for (const f of here) { if (ids.length + xids.length >= 3) break; if (!ids.includes(f.id)) ids.push(f.id); }
    if (ids.length) { history.replaceState(null, '', cmpHref(ids, site, xids)); appState.hashNow = location.hash; }
  }
  // Stedene der du har minst to turer med spor, med flest turer først
  const count = new Map();
  mine.forEach((f) => { if (f.siteId) count.set(f.siteId, (count.get(f.siteId) || 0) + 1); });
  const sites = [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || siteName(a[0]).localeCompare(siteName(b[0]), 'nb'));
  const shown = here.slice(0, CMP_LIST);
  ids.forEach((id) => { const f = byId.get(id); if (isMine(f) && !shown.includes(f)) shown.push(f); });
  // Turen ruta sammenlignes med: den første valgte turen i Flylogg som har analyse av ruta
  const base = ids.map((id) => byId.get(id)).find((f) => Routes.line(f.stats));
  const who = (f) => (isMine(f) ? '' : (f.pilot?.name || 'Ukjent pilot') + ' · ');
  const facts = (dur, kmv, extra = '') => `${dur ? fmtDur(dur) : ''}${kmv ? ' · ' + num(kmv, 1) + ' km' : ''}${extra}`;
  const row = (f) => `<label class="cmp-pick"><input type="checkbox" data-pick="${esc(f.id)}" ${ids.includes(f.id) ? 'checked' : ''}>
      <span>${fmtDate(f.date)}${f.start ? ' · ' + fmtClock(f.start) : ''}</span><span class="muted">${facts(f.duration, flightKm(f))}${f.stats?.maxAlt ? ' · ' + num(f.stats.maxAlt) + ' moh' : ''}${site ? '' : ' · ' + flightTitle(f)}</span></label>`;
  const head = `<header class="page-head"><div><div class="crumbs"><a href="#/turer">Turer</a></div>
      <h1>Sammenlign turer${site ? ' · ' + esc(siteName(site)) : ''}</h1><div class="muted">Turer med spor, side om side</div></div>
      <div class="actions"><select id="cmpsite" aria-label="Flysted"><option value="">Alle steder</option>${sites.map(([s, n]) => `<option value="${esc(s)}" ${s === site ? 'selected' : ''}>${esc(siteName(s))} (${n})</option>`).join('')}</select>
        ${site ? `<a class="btn" href="${esc(siteHrefOf(site))}">Flystedet</a>` : ''}</div></header>
    <details class="card cmp-choose" id="cmpchoose"${ids.length + xids.length < 2 ? ' open' : ''}><summary><b>Velg turer</b> <span class="muted small" id="cmpn">${nOf(ids.length + xids.length, 'valgt', 'valgt')} av høyst ${CMP_MAX}</span></summary>
      <h3 class="cmp-h">Dine turer${site ? ' herfra' : ''}</h3>
      ${here.length ? `<div class="cmp-list">${shown.map(row).join('')}</div>${here.length > CMP_LIST ? `<p class="muted small">De ${CMP_LIST} nyeste. Velg et flysted for å se de andre.</p>` : ''}` : '<p class="muted">Ingen egne turer med spor her.</p>'}
      <section id="cmproute" aria-live="polite">${base ? `<h3 class="cmp-h">Samme rute som ${esc(who(base) + fmtDate(base.date))}</h3><p class="muted small" id="cmprst">Åpne «Velg turer» for å finne turer på samme rute.</p>`
        : ''}</section>
      <div class="actions"><button class="btn primary" id="cmpgo">Sammenlign valgte</button></div></details>`;
  // Ruta: lages første gang «Velg turer» er åpen, så sammenligningen ikke venter på den
  let routeP = null;
  const routeRow = (key, val, checked, date, name, rest) => `<label class="cmp-pick"><input type="checkbox" ${key}="${esc(val)}" ${checked ? 'checked' : ''}>
      <span>${esc(name)}${fmtDate(date)}</span><span class="muted">${rest}</span></label>`;
  const loadRoute = async () => {
    const box0 = $('#cmproute');
    if (!base || !box0 || box0.dataset.done) return;
    box0.dataset.done = '1';
    const st = $('#cmprst'); if (st) st.textContent = 'Finner turer på samme rute …';
    // Svaret gjenbrukes når siden tegnes på nytt (etter at sporene er lest)
    routeP ||= routeCandidates(base, all);
    const r = await routeP;
    const box = $('#cmproute');
    if (stale() || !box) return;
    if (!r) { box.querySelector('#cmprst').textContent = 'Ruta til turen er ikke analysert ennå.'; return; }
    const group = (title, list, html) => (list.length ? `<h4 class="cmp-h small">${title} (${list.length > ROUTE_LIST ? `${ROUTE_LIST} av ${list.length}` : list.length})</h4><div class="cmp-list">${list.slice(0, ROUTE_LIST).map(html).join('')}</div>` : '');
    const off = (d) => ` · avvik ${kmOf(d)}`;
    const logRow = ({ f, d }) => routeRow('data-pick', f.id, ids.includes(f.id), f.date, who(f), facts(f.duration, flightKm(f), (f.siteId && f.siteId !== base.siteId ? ' · ' + esc(siteName(f.siteId)) : '') + off(d)));
    const extRow = ({ x, d }) => routeRow('data-xpick', x.trip, xids.includes(String(x.trip)), x.date, (x.pilot || 'Klubbpilot') + ' · ', facts(x.dur, x.km, (x.takeoff ? ' · ' + esc(startLabel(x.takeoff) || x.takeoff) : '') + off(d)));
    const own = r.log.filter((c) => isMine(c.f)), others = r.log.filter((c) => !isMine(c.f));
    const html = group('Dine', own, logRow) + group('Andre i Flylogg', others, logRow) + group('Klubbpiloter', r.ext, extRow);
    box.innerHTML = box.querySelector('h3').outerHTML + (html || '<p class="muted small">Ingen andre turer med spor på samme rute ennå.</p>')
      + `<p class="muted small">Samme rute: avgang, termikkene og landing følger hverandre innen ${kmOf(Routes.limit(Routes.resample(Routes.line(base.stats))))} (en firedel av hvor langt turen gikk, og minst ${kmOf(Routes.MIN_M)}). Startstedet kan være et annet.</p>`;
    bindPicks();
  };
  const bindPicks = () => {
    const picks = $$('[data-pick],[data-xpick]');
    const key = (x) => (x.dataset.pick ? 't:' + x.dataset.pick : 'x:' + x.dataset.xpick);
    const chosen = () => [...new Set(picks.filter((x) => x.checked).map(key))];
    const sync = () => {
      const n = chosen().length;
      picks.forEach((x) => { x.disabled = !x.checked && n >= CMP_MAX; });
      $('#cmpn').textContent = `${n} valgt av høyst ${CMP_MAX}`;
      if ($('#cmpgo')) $('#cmpgo').disabled = n < 2;
    };
    // Samme tur kan stå både blant dine herfra og på samme rute: avkryssingen følger med
    picks.forEach((x) => { x.onchange = () => { picks.forEach((y) => { if (y !== x && key(y) === key(x)) y.checked = x.checked; }); sync(); }; });
    if (picks.length) sync();
    const go = $('#cmpgo');
    // Turen ruta gjelder, står først også i neste sammenligning, så samme rute vises igjen
    if (go) go.onclick = () => { const c = chosen().sort((a, b) => (b === 't:' + base?.id) - (a === 't:' + base?.id)); location.hash = cmpHref(c.filter((k) => k[0] === 't').map((k) => k.slice(2)), site, c.filter((k) => k[0] === 'x').map((k) => k.slice(2))); };
  };
  const bind = () => {
    const s = $('#cmpsite'); if (s) s.onchange = () => { location.hash = '#/sammenlign?sted=' + encodeURIComponent(s.value); };
    bindPicks();
    const d = $('#cmpchoose');
    if (d) { d.addEventListener('toggle', () => { if (d.open) loadRoute(); }); if (d.open) loadRoute(); }
  };
  if (ids.length + xids.length < 2) {
    view.innerHTML = head + `<section class="card"><p>Du trenger minst to turer med spor for å sammenligne. Velg turer over: dine egne${site ? ' herfra' : ''}, eller turer på samme rute.</p></section>`;
    bind(); return;
  }
  view.innerHTML = head + '<p class="muted" role="status">Leser sporene …</p>';
  bind();
  const sel = ids.map((id) => byId.get(id));
  const [trs, xs] = await Promise.all([
    mapPool(sel, 4, (f) => Store.getTrack(f.id).catch(() => null)),
    // Klubbturene: turen (pilot, vinge, flytid) og sporene i én forespørsel
    xids.length ? Promise.all([mapPool(xids, 3, (t) => Store.ext.flights({ trip: t, all: '1' }).then((r) => (r.flights || [])[0] || null).catch(() => null)),
      Store.ext.tracks(xids).catch(() => new Map())]) : [[], new Map()],
  ]);
  if (stale()) return;
  const items = [...sel.map((f, i) => ({ f, tr: trs[i], ext: false })),
    ...xids.map((t, i) => { const x = xs[0][i], kml = xs[1].get(t); return x && kml ? { x, tr: { name: t + '.kml', text: kml }, ext: true } : null; }).filter(Boolean)];
  const perDay = {};
  items.forEach((it) => { const d = it.ext ? it.x.date : it.f.date; perDay[d] = (perDay[d] || 0) + 1; });
  const colors = [ME_COLOR, ...COMP_COLORS];
  let tracks = [];
  for (const it of items) {
    if (!it.tr) continue;
    await breathe();
    let an;
    try { an = Analysis.analyze(Parsers.parse(it.tr.name, it.tr.text), it.ext ? { light: true } : { altSource: it.f.altSource, baroOffset: it.f.baroOffset, light: true }); } catch { continue; }
    if (!an.hasTime) continue;
    const raw = an.points.slice(an.takeoffIdx, an.landingIdx + 1);
    if (raw.length < 2) continue;
    const t0 = raw[0].t, x = it.x;
    const f = it.ext ? (() => { const s = nearest(LAUNCHES, raw[0], 1500);
      return { id: 'x-' + x.tripId, date: x.date, siteId: s ? s.site : null, launchName: x.takeoff || '', startId: x.startId, landingName: '', duration: x.durationSec,
        gliderInFile: x.glider, pilot: { name: x.pilot }, pilotId: x.pilotId, ext: true, url: x.url, stats: { score: { km: x.distanceKm || 0 } } }; })() : it.f;
    const date = fmtDate(f.date) + (perDay[f.date] > 1 ? ' kl. ' + fmtClock(t0) : '');
    tracks.push({ f, me: false, name: (it.ext ? (x.pilot || 'Klubbpilot') + ' · ' : who(f)) + date, href: '#/tur/' + encodeURIComponent(f.id),
      color: colors[tracks.length % colors.length], points: raw.map((p) => ({ ...p, t: p.t - t0 })), an, t0, on: true, abs: raw });
  }
  // Samme flytur både i Flylogg og hos kilden tegnes bare én gang (den i Flylogg står først og beholdes)
  tracks = Peers.uniqueFlights(tracks, (c) => c.abs);
  tracks.forEach((c, i) => { c.color = colors[i % colors.length]; delete c.abs; });
  if (stale()) return;
  if (tracks.length < 2) {
    view.innerHTML = head + '<section class="card"><p>Sporene til turene kunne ikke leses, så de kan ikke sammenlignes. Velg andre turer.</p></section>';
    bind(); return;
  }
  await pageDay(null, null, { compare: { tracks, head, bind } });
}
// Nøkkeltallene side om side. Det beste i hver kolonne er uthevet. Avkryssingen bruker samme data-d og #dall som
// dagsvisningen, så pageDay slår turene av og på.
function compareTable(tracks) {
  const vals = tracks.map((c) => {
    const st = c.f.stats || {}, pk = Peers.stats(c.points) || {};
    return { dur: pk.sec, km: st.score?.km || null, alt: c.an.maxAlt, above: pk.aboveStart, far: pk.maxDist, climb: st.maxClimb60 ?? null };
  });
  const best = (k) => Math.max(...vals.map((v) => v[k]).filter(Number.isFinite));
  const cell = (i, k, txt, attrs) => { const v = vals[i][k]; return `<td class="r" ${attrs}>${Number.isFinite(v) && v === best(k) && v > 0 ? `<b class="cmp-best" title="Best av turene">${txt(v)}</b>` : Number.isFinite(v) && v > 0 ? txt(v) : '–'}</td>`; };
  const oneSite = new Set(tracks.map((c) => c.f.siteId || '')).size === 1;
  // Samme vinge på alle turene: står i overskriften i stedet for i en egen kolonne
  const wingOf = (c) => (wingById(c.f.wingId) || {}).name || c.f.gliderInFile || '–';
  const oneWing = new Set(tracks.map(wingOf)).size === 1;
  const wind = (f) => (f.windMs != null || f.windFrom != null ? `${f.windMs != null ? num(f.windMs, 1) + ' m/s' : ''}${f.windFrom != null ? ' fra ' + compass(f.windFrom) : ''}` : esc(String(f.wind || '').trim()));
  return `<section class="card flush"><div class="card-head pad"><h2>Nøkkeltall</h2>${oneWing ? `<span class="muted small">Alle med ${esc(wingOf(tracks[0]))}</span>` : ''}</div><div class="hscroll">
      <table class="tbl daytbl cmptbl rows"><thead><tr><th>${cbx('id="dall" aria-label="Vis alle turene" checked')}</th><th>Tur</th>${oneWing ? '' : '<th>Vinge</th>'}<th class="r">Flytid</th><th class="r">XC</th><th class="r">Høyest</th><th class="r">Over start</th><th class="r" title="Lengst fra start">Fra start</th><th class="r" title="Beste stigning over 60 sekunder">Stig 60 s</th><th>Vind</th><th></th></tr></thead><tbody>
      ${tracks.map((c, i) => `<tr><td data-m="v">${cbx(`data-d="${i}" aria-label="Vis turen ${esc(c.name)}" checked`)}</td>
        <td data-m="a"><b class="nowrap"><span class="sw" style="--c:${c.color}"></span> ${nameLink(c.href, esc(c.name))}</b> <span class="muted small nowrap">kl. ${fmtClock(c.t0)}${c.f.siteId && !oneSite ? ' · ' + esc(siteName(c.f.siteId)) : ''}</span></td>
        ${oneWing ? '' : `<td class="nowrap">${esc(wingOf(c))}</td>`}
        ${cell(i, 'dur', fmtDur, 'data-m="b"')}${cell(i, 'km', (v) => num(v, 1) + ' km', 'data-l="XC"')}${cell(i, 'alt', (v) => num(v) + ' moh', 'data-l="Høyest"')}
        ${cell(i, 'above', (v) => num(v) + ' m', 'data-l="Over start"')}${cell(i, 'far', (v) => km(v), 'data-l="Fra start"')}${cell(i, 'climb', (v) => num(v, 1) + ' m/s', 'data-l="Stig 60 s"')}
        <td data-l="Vind" class="cmp-wind">${wind(c.f) ? `<span title="Logget av deg">${wind(c.f)}</span>` : ''}<span class="muted small" data-wx="${i}" title="Værmodellen ved avgang">…</span></td>
        <td data-m="end" data-go><a href="${c.href}">Åpne</a></td></tr>`).join('')}
      </tbody></table></div>
      <p class="muted small pad">Vinden du logget står først. Under står værmodellen ved avgang (vind 10 m og anslått skybase), samme tall som på tursiden. Det beste i hver kolonne er uthevet.</p></section>`;
}
// Modellværet ved avgang for hver tur, fylt inn etter hvert (samme oppslag som tursiden, Store.wx)
async function compareWx(tracks) {
  await mapPool(tracks.map((c, i) => [c, i]), 3, async ([c, i]) => {
    const p = c.an.takeoff, box = () => $(`[data-wx="${i}"]`);
    let r = null;
    if (p && Number.isFinite(p.lat)) { try { r = await Store.wx(p.lat, p.lon, c.f.date, +fmtClock(c.t0).slice(0, 2)); } catch { /* vises uten */ } }
    const b = box(); if (!b) return;
    const x = r?.day ? r.at : null;
    b.textContent = x ? `Modell: ${x.w != null ? num(x.w, 1) + ' m/s fra ' + compass(x.d) : '–'}${x.base != null ? ', base ca. ' + num(x.base) + ' m' : ''}` : r && (r.later || r.limited) ? 'Modell: ikke ennå' : r ? 'Modell: hentes' : '';
    if (!b.textContent && !b.previousElementSibling) b.textContent = '–';
  });
}

export { ME_COLOR, dayTracks, activityDays, pageDay, pageCompare };
