// Flylogg: samlinger og debrief for gruppa.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, esc, fmtDate, fmtDur, kpi, nOf, num, toast, view } from './base.js';
import { siteName, startLabel } from './sites.js';
import { climbLegend, mapFullscreen, thermalMarker, standardLayers } from './layers.js';
import { cleanup, pageToken, route } from './router.js';
import { isMine } from './common.js';
import { activityDays, dayTracks, pageDay } from './day.js';

// ---------- Samlinger: debrief for flere dager og piloter ----------
// En samling er et navn og noen dager (en camp, en tur med klubben), lagret i dine innstillinger (prefs.gatherings), så
// bare du ser den. Den viser turene du allerede kan se: dine, de som er delt med deg, og klubbpilotene du har hentet.
// Utregningen står i js/gathering.js.
const gatherings = () => Gathering.list(Store.LS.get('prefs', {}));
async function saveGatherings(fn) {
  const prefs = Store.LS.get('prefs', {});
  const next = fn(Array.isArray(prefs.gatherings) ? prefs.gatherings : []).map(Gathering.clean).filter(Boolean).slice(0, Gathering.MAX_GATHERINGS);
  await Store.LS.save('prefs', { ...prefs, gatherings: next });
}
const gatheringForm = (g, from) => `<form class="form gform" id="gform"><div class="fgrid">
    <label class="wide">Navn<input name="gname" required maxlength="${Gathering.MAX_NAME}" value="${esc(g?.name || '')}" placeholder="For eksempel camp i juni"></label>
    <label>Fra<input type="date" name="from" required value="${esc(g?.from || from || '')}"></label>
    <label>Til<input type="date" name="to" required value="${esc(g?.to || from || '')}"></label></div>
    <div class="actions"><button class="btn primary">${g ? 'Lagre' : 'Lag samlingen'}</button>${g ? '<button type="button" class="btn danger" id="gdel">Slett samlingen</button>' : ''}</div>
    <p class="muted small">Høyst ${Gathering.MAX_DAYS} dager. Samlingen lagres bare for deg.</p></form>`;
function bindGatheringForm(g) {
  $('#gform').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    const x = Gathering.clean({ ...(g || { id: 'g-' + Store.uid(), createdAt: Date.now() }), name: d.gname, from: d.from, to: d.to });
    if (!x) { toast(`Velg et navn og høyst ${Gathering.MAX_DAYS} dager.`); return; }
    try { await saveGatherings((l) => [...l.filter((y) => y.id !== x.id), x]); } catch (err) { toast(err.message || 'Samlingen ble ikke lagret.'); return; }
    location.hash = '#/samling/' + x.id;
  };
  const del = $('#gdel');
  if (del) del.onclick = async () => {
    if (!confirm(`Slette samlingen «${g.name}»? Turene blir liggende.`)) return;
    try { await saveGatherings((l) => l.filter((y) => y.id !== g.id)); } catch (err) { toast(err.message || 'Samlingen ble ikke slettet.'); return; }
    location.hash = '#/samlinger';
  };
}
const gatheringDates = (g) => (g.from === g.to ? fmtDate(g.from) : `${fmtDate(g.from)} – ${fmtDate(g.to)}`);

// ---------- Debrief: gjennomgang for gruppa (bare Admin) ----------
// #/debrief: «Felles dager» under Dagsvisning: dagene der minst to piloter med spor tok av fra samme sted, nyeste først, og
// samlingene. Ikke eget menypunkt; Debrief er en fane på dagen i Dagsvisning. #/debrief/dato: dagen
// steg for steg (pageDay med debrief). Tilgangen er Admin (eieren eller Admin i Konto). Debriefen bruker bare sporene
// brukeren allerede kan se, og lagrer ingenting, så serveren trenger ingen egen sjekk.
async function pageDebrief(date, site) {
  if (!Store.me?.admin) { view.innerHTML = '<header class="page-head"><h1>Debrief</h1></header><section class="card"><p>Debrief er bare for Admin.</p></section>'; return; }
  if (date && /^\d{4}-\d\d-\d\d$/.test(date)) return pageDay(date, site, { debrief: true });
  const stale = pageToken();
  const hp = new URLSearchParams(location.hash.split('?')[1] || '');
  const thisYear = new Date().getFullYear();
  const year = /^\d{4}$/.test(hp.get('aar') || '') ? +hp.get('aar') : thisYear;
  const q0 = hp.get('q') || '';
  view.innerHTML = `<header class="page-head"><div><div class="crumbs"><a href="#/dag">Dagsvisning</a></div><h1>Felles dager</h1><div class="muted">Dagene der minst to piloter fløy fra samme sted. Velg en dag for debriefen steg for steg, med kart og 3D.</div></div></header>
    <section class="card" id="dblist"><p class="muted" role="status">Finner dagene der flere fløy sammen …</p></section>`;
  // Egne og delte turer, og klubbturene du har hentet, med spor. Gruppert på dato og sted (startstedet).
  const groups = new Map();
  const add = (date2, place, pilot) => {
    if (!date2 || !date2.startsWith(String(year)) || !place) return;
    const k = date2 + '|' + place;
    if (!groups.has(k)) groups.set(k, { date: date2, place, pilots: new Set() });
    groups.get(k).pilots.add(String(pilot || '').trim().toLowerCase());
  };
  for (const f of await Store.allFlights()) if (f.track) add(f.date, f.siteId ? siteName(f.siteId) : startLabel(f.launchName) || '', isMine(f) ? '\u0000me' : f.pilot?.name);
  try {
    const r = await Store.ext.flights({ from: `${year}-01-01`, to: `${year}-12-31`, all: '1', limit: 20000 });
    for (const x of r.flights) if (x.trackSaved) add(x.date, startLabel(x.takeoff) || '', x.pilot);
  } catch { /* bare egne og delte turer */ }
  if (stale()) return;
  const days = [...groups.values()].filter((g) => g.pilots.size >= 2).sort((a, b) => b.date.localeCompare(a.date) || b.pilots.size - a.pilots.size);
  const gs = gatherings();
  const box = $('#dblist');
  const years = [thisYear, thisYear - 1, thisYear - 2];
  box.outerHTML = `<section class="card"><div class="actions"><input type="search" id="dbq" value="${esc(q0)}" placeholder="Søk på sted" aria-label="Søk på sted">
      <select id="dby" aria-label="År">${years.map((y) => `<option value="${y}" ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>
      <span class="muted small" id="dbn"></span></div></section>
    <section class="card flush"><div id="dbtable"></div>
      <p class="muted small pad" id="dbnone" hidden>Ingen dager med minst to piloter fra samme sted i ${year}${q0 ? ' som passer med søket' : ''}.${q0 ? '' : ` <a href="#/debrief?aar=${year - 1}">Se ${year - 1}</a>`}</p></section>
    <section class="card"><div class="card-head flushhead"><h2>Samlinger</h2><span class="sp"></span><a class="btn sm" href="#/samlinger">Ny samling</a></div>
      <p class="muted">Flere dager med flere piloter samlet, for eksempel en camp. Du får tabeller over pilotene og dagene, og termikken fra alle.</p>
      ${gs.length ? `<ul class="plain">${gs.map((g) => `<li><a href="#/samling/${esc(g.id)}">${esc(g.name)}</a> <span class="muted small">${gatheringDates(g)}</span></li>`).join('')}</ul>` : ''}</section>`;
  const draw = () => {
    const q = ($('#dbq').value || '').trim().toLowerCase();
    const shown = q ? days.filter((d) => d.place.toLowerCase().includes(q)) : days;
    // Hele tabellen tegnes på nytt: rader alene blir ikke til rader når HTML-en renses (Trusted Types)
    $('#dbtable').innerHTML = shown.length ? `<table class="tbl rows dbtbl"><thead><tr><th>Dato</th><th>Sted</th><th class="r">Piloter</th><th></th></tr></thead><tbody id="dbrows">${shown.slice(0, 300).map((d) => { const href = `#/debrief/${d.date}?sted=${encodeURIComponent(d.place)}`;
      return `<tr><td data-m="a" data-go><a href="${href}">${fmtDate(d.date)}</a></td><td data-l="Sted">${esc(d.place)}</td><td class="r" data-m="b">${nOf(d.pilots.size, 'pilot', 'piloter')}</td><td data-m="end"><a href="${href}">Debrief</a></td></tr>`; }).join('')}</tbody></table>` : '';
    $('#dbnone').hidden = shown.length > 0;
    $('#dbn').textContent = nOf(shown.length, 'dag', 'dager');
  };
  draw();
  const go = () => { const p = new URLSearchParams([['aar', $('#dby').value], ['q', $('#dbq').value.trim()]].filter(([k, v]) => v && !(k === 'aar' && +v === thisYear))); history.replaceState(null, '', '#/debrief' + (p.toString() ? '?' + p : '')); };
  $('#dbq').oninput = () => { draw(); go(); };
  $('#dby').onchange = () => { go(); route(); };
}

async function pageGatherings() {
  const from = new URLSearchParams(location.hash.split('?')[1] || '').get('fra');
  const list = gatherings();
  view.innerHTML = `<header class="page-head"><div><div class="crumbs"><a href="#/dag">Dagsvisning</a></div><h1>Samlinger</h1></div></header>
    <section class="card"><p>En samling viser flere dager med flere piloter samlet: en camp, en tur med klubben eller en helg i bakken. Du får
      tabeller over pilotene og dagene, og ett kart med termikken fra alle. Bare du ser samlingene, og de viser bare turer du allerede kan se:
      dine, de som er delt med deg, og klubbpilotene du har hentet.</p></section>
    ${list.length ? `<section class="card flush"><table class="tbl rows"><thead><tr><th>Samling</th><th>Dager</th><th class="r">Lengde</th></tr></thead><tbody>
      ${list.map((g) => `<tr><td data-m="a" data-go><a href="#/samling/${esc(g.id)}">${esc(g.name)}</a></td><td data-l="Dager">${gatheringDates(g)}</td><td class="r" data-m="b">${nOf(Gathering.days(g), 'dag', 'dager')}</td></tr>`).join('')}
      </tbody></table></section>` : ''}
    <section class="card"><h2>Ny samling</h2>${gatheringForm(null, from)}</section>`;
  bindGatheringForm(null);
}

async function pageGathering(id) {
  const stale = pageToken();
  const g = gatherings().find((x) => x.id === id);
  if (!g) { view.innerHTML = '<header class="page-head"><h1>Fant ikke samlingen</h1></header><section class="card"><p>Den kan være slettet.</p><a class="btn primary" href="#/samlinger">Til samlingene</a></section>'; return; }
  const head = (extra = '') => `<header class="page-head"><div><div class="crumbs"><a href="#/samlinger">Samlinger</a></div><h1>${esc(g.name)}</h1>
    <div class="muted">${gatheringDates(g)}</div></div>${extra}</header>`;
  view.innerHTML = head() + '<section class="card"><p class="muted" id="gprog" role="status">Henter dagene …</p></section>';
  const act = await activityDays();
  if (stale()) return;
  const ds = Gathering.daysWith(g, act.days);
  // Sporene hentes og analyseres én dag om gangen. Bare sammendraget tas vare på, så minnet holder også for mange piloter.
  const flights = [];
  for (const [i, date] of ds.entries()) {
    const p = $('#gprog'); if (p) p.textContent = `Analyserer ${fmtDate(date)} (dag ${i + 1} av ${ds.length}) …`;
    let tracks = [];
    try { tracks = await dayTracks(date, { circling: true }); } catch { /* dagen vises uten disse */ }
    if (stale()) return;
    const today = [];
    for (const c of tracks) {
      const p0 = c.points[0]; if (!p0) continue;
      today.push({ id: c.f.id, date, name: c.name, me: c.me, club: c.club || (c.me ? Store.me?.clubShort || '' : ''), lat: p0.lat, lon: p0.lon, t0: p0.t, t1: c.points[c.points.length - 1].t,
        sec: (c.points[c.points.length - 1].t - p0.t) / 1000, xcKm: c.f.stats?.score?.km || 0, maxAlt: c.an.maxAlt, glide: c.an.avgGlideRatio,
        site: c.f.siteId ? siteName(c.f.siteId) : startLabel(c.f.launchName) || '',
        thermals: c.an.thermals.map((t) => ({ lat: t.lat, lon: t.lon, avg: t.avg, gain: t.gain, duration: t.duration, top: t.endAlt, best30: t.best30 })) });
    }
    flights.push(...Gathering.dedupe(today));
  }
  // Område: som i dagsvisningen, turer som tok av innen 40 km fra hverandre. Standard er der du fløy, ellers det største.
  const hp = new URLSearchParams(location.hash.split('?')[1] || '');
  const areas = Gathering.areas(flights);
  areas.forEach((a) => { const n = {}; a.list.forEach((x) => { if (x.site) n[x.site] = (n[x.site] || 0) + 1; }); a.name = Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0] || 'Ukjent sted'; });
  let omr = hp.get('omr') || (areas.length > 1 ? (areas.find((a) => a.list.some((x) => x.me)) || areas[0]).id : 'alle');
  if (omr !== 'alle' && !areas.some((a) => a.id === omr)) omr = 'alle';
  const shown = omr === 'alle' ? flights : areas.find((a) => a.id === omr).list;
  const opt = (v, label) => `<option value="${esc(v)}" ${v === omr ? 'selected' : ''}>${esc(label)}</option>`;
  const filt = areas.length > 1 ? `<div class="actions"><select id="garea" title="Turer som tok av innen 40 km fra hverandre">${opt('alle', 'Alle områder')}${areas.map((a) => opt(a.id, `${a.name} (${a.list.length})`)).join('')}</select></div>` : '';
  const edit = `<details class="hn-fold"><summary><h2>Endre samlingen</h2></summary>${gatheringForm(g)}</details>`;
  const notes = `<section class="card"><h2>Notater fra debriefen</h2>
    <textarea id="gnotes" rows="5" maxlength="${Gathering.MAX_NOTES}" aria-label="Notater fra debriefen" placeholder="Hva lærte gruppa, hva gikk bra, hva gjør vi annerledes neste gang …">${esc(g.notes || '')}</textarea>
    <div class="actions"><button class="btn" id="gsave">Lagre notatet</button><span class="muted small">Bare du ser notatet.</span></div></section>`;
  if (!shown.length) {
    view.innerHTML = head(filt) + `<section class="card"><p>Ingen turer med spor fra ${gatheringDates(g)}. Turer du logger eller henter senere, kommer med av seg selv.</p></section>` + notes + edit;
  } else {
    const ps = Gathering.pilots(shown), dd = Gathering.perDay(shown), all = Gathering.sum(shown), th = Gathering.thermals(shown);
    const v = (x, d, unit) => (x != null ? num(x, d) + unit : '–');
    const pct = (x) => (x != null ? num(x * 100) + ' %' : '–');
    view.innerHTML = head(filt) + `
      <section class="kpis">
        ${kpi('Piloter', num(ps.length), `${nOf(shown.length, 'tur', 'turer')} med spor`)}
        ${kpi('Dager', num(dd.length), `av ${nOf(Gathering.days(g), 'dag', 'dager')}`)}
        ${kpi('Flytid', fmtDur(all.sec), 'til sammen')}
        ${kpi('Arbeidsstigning', v(all.climb, 1, ' m/s'), `snitt i ${nOf(all.thermals, 'termikk', 'termikker')}`)}
      </section>
      <section class="card flush"><div class="card-head pad"><h2>Pilotene</h2></div>
        <div class="hscroll"><table class="tbl rows gtbl"><thead><tr><th>Pilot</th><th class="r">Dager</th><th class="r">Turer</th><th class="r">Flytid</th><th class="r">Lengste XC</th><th class="r">Høyest</th>
          <th class="r" title="Høydegevinst i termikk delt på tiden i termikk">Arbeidsstigning</th><th class="r">Beste termikk</th><th class="r">Tid i termikk</th><th class="r" title="Medianen av turene">Glidetall</th></tr></thead><tbody>
        ${ps.map((p) => `<tr><td data-m="a"><b>${esc(p.me ? 'Meg' : p.name)}</b>${p.club ? ` <span class="muted small">${esc(p.club)}</span>` : ''}</td>
          <td class="r" data-l="Dager">${num(p.days)}</td><td class="r" data-l="Turer">${num(p.flights)}</td><td class="r" data-m="b">${fmtDur(p.sec)}</td>
          <td class="r" data-l="XC">${p.xcKm ? num(p.xcKm, 1) + ' km' : '–'}</td><td class="r" data-l="Høyest">${num(p.maxAlt)} m</td>
          <td class="r" data-l="Arbeidsstigning">${v(p.climb, 1, ' m/s')}</td><td class="r" data-l="Beste termikk">${v(p.best, 1, ' m/s')}</td>
          <td class="r" data-l="I termikk">${pct(p.thermalShare)}</td><td class="r" data-l="Glid">${v(p.glide, 1, ' : 1')}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="muted small pad">Arbeidsstigning er høydegevinsten i termikk delt på tiden i termikk. Beste termikk er den med høyest snitt og minst 150 m gevinst.
          Samme navn regnes som samme pilot.</p></section>
      <section class="card flush"><div class="card-head pad"><h2>Dagene</h2></div>
        <table class="tbl rows"><thead><tr><th>Dag</th><th class="r">Piloter</th><th class="r">Turer</th><th class="r">Flytid</th><th class="r">Lengste XC</th><th class="r">Arbeidsstigning</th><th></th></tr></thead><tbody>
        ${dd.map((x) => `<tr><td data-m="a" data-go><a href="#/dag/${x.date}">${fmtDate(x.date)}</a></td><td class="r" data-l="Piloter">${num(x.pilots)}</td><td class="r" data-l="Turer">${num(x.flights)}</td>
          <td class="r" data-m="b">${fmtDur(x.sec)}</td><td class="r" data-l="XC">${x.xcKm ? num(x.xcKm, 1) + ' km' : '–'}</td><td class="r" data-l="Stig">${v(x.climb, 1, ' m/s')}</td>
          <td data-m="end"><a href="#/dag/${x.date}">3D og avspilling</a></td></tr>`).join('')}
        </tbody></table></section>
      <section class="card flush" id="gmapcard"><div class="card-head pad"><h2>Termikken</h2><span class="sp"></span><span class="muted small">${nOf(th.length, 'termikk', 'termikker')} fra ${nOf(ps.length, 'pilot', 'piloter')}</span></div>
        <div id="gmap" class="smap"></div></section>` + notes + edit;
    const map = L.map('gmap');
    standardLayers(map);
    cleanup.push(() => map.remove());
    const canvas = L.canvas({ padding: 0.3 });
    [...th].sort((a, b) => a.avg - b.avg).forEach((t) => {
      const m = thermalMarker(t, ` · ${fmtDate(t.date)} · ${esc(t.me ? 'Meg' : t.name)}`); m.options.renderer = canvas;
      m.on('click', () => { location.hash = '#/tur/' + t.id; }); m.addTo(map);
    });
    climbLegend().addTo(map);
    const pts = th.length ? th : shown;
    map.fitBounds(L.latLngBounds(pts.map((x) => [x.lat, x.lon])), { padding: [20, 20], maxZoom: 13 });
    mapFullscreen($('#gmap'), map, $('#gmapcard'));
  }
  const a = $('#garea'); if (a) a.onchange = () => { location.hash = `#/samling/${g.id}?omr=${encodeURIComponent(a.value)}`; };
  $('#gsave').onclick = async () => {
    const text = $('#gnotes').value;
    try { await saveGatherings((l) => l.map((y) => (y.id === g.id ? { ...y, notes: text } : y))); toast('Notatet er lagret'); } catch (err) { toast(err.message || 'Notatet ble ikke lagret.'); }
  };
  bindGatheringForm(g);
}

export { pageDebrief, pageGatherings, pageGathering };
