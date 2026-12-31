// Flylogg: startsteder fra sporene, Utstyr og områdene til stedene.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, $$, CATS, WING_TYPES, esc, fmtDate, hours, kpi, nOf, num, toast, view } from './base.js';
import { LAUNCHES, REGISTER, isCustomSite, loadSites, nearest, siteMain, siteName } from './sites.js';
import { matchWing, normWing, wingFromFiles, wings } from './wings.js';
import { mapFullscreen, standardLayers } from './layers.js';
import { EXT_NAME, REG_NAME } from './links.js';
import { clean } from './import.js';
import { cleanup, pageToken, route } from './router.js';
import { catBadge, cbx, myFlights, totals } from './common.js';
import { KINDS, LIMITS as LOG_LIMITS, addLog, gearStatus, kindsFor, logOf, reminders, removeLog, wingStatus } from './gearplan.js';
import { parseCoords, pickLayers, quant } from './stats.js';

// ---------- Bygg opp startsteder fra sporene ----------
const DIRS8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const med = (a) => quant(a, 0.5);
// Grupperer punkter som ligger innen r meter fra gruppens midtpunkt
function clusterPts(items, pos, r) {
  const cl = [];
  for (const it of items) {
    const p = pos(it);
    let best = null, bd = Infinity;
    for (const c of cl) { const d = Analysis.dist(c, p); if (d < bd) { bd = d; best = c; } }
    if (best && bd <= r) { best.items.push(it); const n = best.items.length; best.lat += (p.lat - best.lat) / n; best.lon += (p.lon - best.lon) / n; }
    else cl.push({ lat: p.lat, lon: p.lon, items: [it] });
  }
  return cl;
}

async function pageTakeoffs() {
  view.innerHTML = '<section class="card"><p class="muted">Leser startpunktene i sporene …</p></section>';
  const all = await myFlights();
  loadSites();
  const regLaunch = REGISTER.filter((s) => s.kind === 'launch');
  const withTo = all.filter((f) => f.stats?.to);
  const P = (f) => ({ lat: f.stats.to[0], lon: f.stats.to[1] });
  // Starter som ikke ligger ved et flysted på registeret
  const outside = withTo.filter((f) => !nearest(regLaunch, P(f), 400));
  const props = clusterPts(outside, P, 300).map((c) => {
    const fl = c.items, lat = med(fl.map((f) => f.stats.to[0])), lon = med(fl.map((f) => f.stats.to[1]));
    const hist = new Array(8).fill(0);
    fl.forEach((f) => { const h = f.stats.to[3]; if (h != null) hist[Math.round(h / 45) % 8]++; });
    const tot = hist.reduce((a, b) => a + b, 0);
    const dirs = hist.map((n, i) => [DIRS8[i], n]).filter(([, n]) => tot && n / tot >= 0.2).sort((a, b) => b[1] - a[1]).map(([d]) => d);
    const lds = clusterPts(fl.filter((f) => f.stats.ld), (f) => ({ lat: f.stats.ld[0], lon: f.stats.ld[1] }), 400).sort((a, b) => b.items.length - a.items.length)[0];
    const siteIds = {}; fl.forEach((f) => { if (f.siteId) siteIds[f.siteId] = (siteIds[f.siteId] || 0) + 1; });
    const sid = Object.entries(siteIds).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const cur = sid ? siteMain(sid) : null;
    const years = fl.map((f) => f.date.slice(0, 4)).sort();
    const cats = [...new Set(fl.map((f) => (f.category === 'SPG' ? 'SPG' : 'PG')))];
    return { fl, lat, lon, dirs, hist, cats, sid, cur, name: cur?.siteName || '', from: years[0], to: years[years.length - 1],
      landing: lds && lds.items.length >= 2 ? { lat: med(lds.items.map((f) => f.stats.ld[0])), lon: med(lds.items.map((f) => f.stats.ld[1])), n: lds.items.length } : null };
  }).sort((a, b) => b.fl.length - a.fl.length);
  // Høyde fra terrengmodellen, navneforslag fra appen for steder uten navn
  const [eles, pg] = await Promise.all([
    SiteLookup.elevation(props.flatMap((p) => [p, p.landing || p])),
    SiteLookup.appSites(props.map((p) => ({ lat: p.lat, lon: p.lon })), 400).catch(() => []),
  ]);
  // Nærmeste startsted i flystedsdatabasen fra kilden (innen 400 m)
  const fldb = await Promise.all(props.map((p) => Store.flSites.near(p.lat, p.lon, 0.4).then((r) => r.sites.map((x) => ({ ...x, d: Analysis.dist(p, x) })).filter((x) => x.d <= 400).sort((a, b) => a.d - b.d)[0] || null).catch(() => null)));
  props.forEach((p, i) => {
    p.ele = eles[i * 2]; p.ldEle = p.landing ? eles[i * 2 + 1] : null;
    p.pg = pg[i] || null; p.fldb = fldb[i]; if (!p.name && p.fldb) p.name = p.fldb.name; if (!p.name && p.pg) p.name = p.pg.name;
    p.sel = p.fl.length >= 2;
  });
  // Starter langt fra flystedet de er koblet til: trolig feil startsted
  const far = withTo.filter((f) => f.siteId && !isCustomSite(f.siteId)).map((f) => ({ f, d: Analysis.dist(P(f), siteMain(f.siteId) || P(f)) })).filter((x) => x.d > 1500).sort((a, b) => b.d - a.d);
  // Turer uten spor og uten startsted, gruppert etter startstedet hos kilden
  const groups = new Map();
  all.filter((f) => !f.siteId && !f.track).forEach((f) => { const k = f.extRef?.startId ? 'fl' + f.extRef.startId : 'n' + f.launchName; if (!groups.has(k)) groups.set(k, { name: f.launchName, startId: f.extRef?.startId || null, fl: [] }); groups.get(k).fl.push(f); });
  const noSite = [...groups.values()].sort((a, b) => b.fl.length - a.fl.length);

  function draw() {
    const sel = props.filter((p) => p.sel);
    view.innerHTML = `
      <header class="page-head"><h1><a class="crumb" href="#/flysteder">Flysteder</a> › Bygg opp startsteder</h1></header>
      <div class="kpis">
        ${kpi('Starter med spor', num(withTo.length), `${num(withTo.length - outside.length)} ved et flysted på ${REG_NAME}`)}
        ${kpi('Startsteder som mangler der', num(props.length), `${num(outside.length)} turer · ${props.filter((p) => p.fl.length >= 2).length} med minst to turer`)}
        ${kpi('Turer uten startsted', num(noSite.reduce((s, g) => s + g.fl.length, 0)), `${noSite.length} steder uten koordinater`)}
        ${kpi('Mulig feil startsted', num(far.length), 'start over 1,5 km fra flystedet')}
      </div>
      <section class="card flush"><div class="card-head"><h2>Startsteder som mangler på ${REG_NAME}</h2><span class="sp"></span>
        <button class="btn sm" id="tuse" title="Flytter dine egne startsteder til der du faktisk starter">Bruk posisjonen fra sporene</button>
        <button class="btn sm primary" id="tgeo">Last ned GeoJSON (${sel.length})</button></div>
        <div id="tmap" class="smap" style="height:320px"></div>
        <p class="muted small pad">Posisjonen er medianen av startpunktene i sporene dine, og retningene er der du har startet minst hver femte gang.
          Høyden er fra terrengmodellen (${esc(window.Src.label('geo.elevation', 'høydeoppslaget'))}), høydeforskjellen er til den vanligste landingen. GeoJSON-fila har samme felter som
          ${REG_NAME}, merket <code>reviewed: false</code> og <code>source: flylogg</code>, så stedene kan gjennomgås før de legges inn.</p>
        <div class="hscroll"><table class="tbl"><thead><tr><th></th><th>Navn</th><th class="r">Turer</th><th>År</th><th>Retning</th><th class="r">Høyde</th><th class="r">Høydeforskjell</th><th>Nå koblet til</th></tr></thead><tbody>
        ${props.map((p, i) => `<tr><td>${cbx(`data-sel="${i}" aria-label="Velg ${esc(p.name || 'startstedet')}" ${p.sel ? 'checked' : ''}`)}</td>
          <td><input class="tname" aria-label="Navn på startstedet" data-name="${i}" value="${esc(p.name)}" placeholder="Navn …"></td>
          <td class="r"><a href="#" data-zoom="${i}">${p.fl.length}</a></td><td class="nowrap">${p.from === p.to ? p.from : p.from + '–' + p.to}</td>
          <td>${p.dirs.join(', ') || '–'}</td><td class="r">${p.ele != null ? p.ele + ' m' : '–'}</td>
          <td class="r">${p.ele != null && p.ldEle != null ? Math.max(0, p.ele - p.ldEle) + ' m' : '–'}</td>
          <td>${p.cur ? `${esc(p.cur.siteName)} <span class="badge">${esc(p.cur.source || 'eget')}</span>` : '<span class="muted">ingen</span>'}${p.pg && p.pg.name !== p.name ? `<div class="muted small">appRef: ${esc(p.pg.name)}</div>` : ''}${p.fldb ? `<div class="muted small">${EXT_NAME}: ${p.fldb.url ? `<a href="${esc(p.fldb.url)}" target="_blank" rel="noopener">${esc(p.fldb.name)}</a>` : esc(p.fldb.name)} (${num(p.fldb.d)} m)</div>` : ''}</td></tr>`).join('')}
        </tbody></table></div>
      </section>
      ${noSite.length ? `<section class="card flush"><div class="card-head"><h2>Turer uten startsted</h2><span class="sp"></span><span class="muted small">uten spor, og uten koordinater på ${EXT_NAME}</span></div>
        <table class="tbl"><tbody>${noSite.map((g, i) => `<tr><td>${esc(g.name)}</td><td class="r">${g.fl.length} turer</td><td class="r"><button class="btn sm" data-place="${i}">Plasser på kart</button></td></tr>`).join('')}</tbody></table>
        <p class="muted small pad">Plasserer du et startsted, får alle turene fra det samme startstedet på ${EXT_NAME} det.</p></section>` : ''}
      ${far.length ? `<details class="hn-fold"><summary>${far.length} turer starter over 1,5 km fra flystedet de er koblet til</summary><div class="hscroll"><table class="tbl small"><tbody>
        ${far.slice(0, 60).map((x) => `<tr><td class="nowrap"><a href="#/tur/${esc(x.f.id)}">${esc(x.f.date)}</a></td><td>${esc(siteName(x.f.siteId))}</td><td class="r">${num(x.d / 1000, 1)} km unna</td></tr>`).join('')}</tbody></table></div></details>` : ''}
      <dialog id="pdlg" class="wide-dlg"><form method="dialog">
        <div class="pdlg-head"><h2 id="ptitle"></h2><span class="sp"></span><button class="btn sm" type="button" id="pfull" title="Fullskjerm">⛶ Fullskjerm</button></div>
        <p class="muted small">Klikk der startstedet er, eller skriv inn koordinatene. Bytt til flyfoto eller terreng øverst til høyre i kartet. Søket bruker ${esc(window.Src.label('geo.search', 'stedssøket'))}.</p>
        <p class="prow"><label class="pname">Navn<input id="pname" maxlength="80"></label></p>
        <p class="prow"><input id="pq" aria-label="Søk etter startsted eller sted" placeholder="Søk etter startsted eller sted …"> <button class="btn sm" type="button" id="pgo">Søk</button>
          <input id="pcoord" aria-label="Koordinater" placeholder="Koordinater, f.eks. 68.4312, 17.4521 eller 68°25'52&quot;N 17°27'07&quot;E"> <button class="btn sm" type="button" id="pcgo">Gå til</button></p>
        <div id="phits" class="phits"></div>
        <div id="pmap" class="pmap"></div>
        <p><button class="btn primary" value="ok" id="pok" disabled>Lagre startsted</button> <button class="btn" value="cancel">Avbryt</button> <span class="muted small" id="ppos"></span></p>
      </form></dialog>`;
    // Kart over forslagene
    const map = L.map('tmap');
    standardLayers(map);
    mapFullscreen($('#tmap'), map);
    cleanup.push(() => map.remove());
    const mk = props.map((p) => L.circleMarker([p.lat, p.lon], { radius: 5 + Math.min(10, p.fl.length), color: p.sel ? '#2E7DAF' : '#8A939C', weight: 2, fillOpacity: 0.35 })
      .bindTooltip(`${esc(p.name || 'Uten navn')} · ${p.fl.length} turer`).addTo(map));
    if (props.length) map.fitBounds(L.latLngBounds(props.map((p) => [p.lat, p.lon])).pad(0.1)); else map.setView([65, 14], 4);
    $$('[data-sel]').forEach((el) => el.onchange = () => { props[+el.dataset.sel].sel = el.checked; draw(); });
    $$('[data-name]').forEach((el) => el.onchange = () => { props[+el.dataset.name].name = el.value.trim(); });
    $$('[data-zoom]').forEach((a) => a.onclick = (e) => { e.preventDefault(); const p = props[+a.dataset.zoom]; map.setView([p.lat, p.lon], 14); mk[+a.dataset.zoom].openTooltip(); $('#tmap').scrollIntoView({ behavior: 'smooth' }); });
    $('#tgeo').onclick = () => {
      const feats = [];
      sel.forEach((p) => {
        const name = p.name || `Startsted ${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`, id = slug(name);
        const base = { site_id: id, site_name: name, reviewed: false, source: 'flylogg', flights: p.fl.length, years: p.from === p.to ? p.from : `${p.from}–${p.to}` };
        feats.push({ type: 'Feature', properties: { ...base, kind: 'launch', main: true, name, directions_primary: p.dirs, categories: p.cats, elevation_m: p.ele, height_difference_m: p.ele != null && p.ldEle != null ? Math.max(0, p.ele - p.ldEle) : null }, geometry: { type: 'Point', coordinates: [+p.lon.toFixed(5), +p.lat.toFixed(5)] } });
        if (p.landing) feats.push({ type: 'Feature', properties: { ...base, kind: 'landing', main: false, name: `Landing (fra ${p.landing.n} spor)`, elevation_m: p.ldEle }, geometry: { type: 'Point', coordinates: [+p.landing.lon.toFixed(5), +p.landing.lat.toFixed(5)] } });
      });
      const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', name: 'flylogg-forslag', generated: new Date().toISOString(), features: feats }, null, 2)], { type: 'application/geo+json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'flysteder-forslag.geojson'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast(`${sel.length} startsteder lastet ned`);
    };
    // Egne startsteder (fra kilden, kartdataene o.l.) flyttes til der sporene viser at du starter
    $('#tuse').onclick = async () => {
      const own = Store.LS.get('sites', []); let n = 0;
      props.forEach((p) => {
        if (!p.sid || p.fl.length < 2) return;
        const s = own.find((x) => x.site === p.sid && x.main) || own.find((x) => x.site === p.sid); if (!s) return;
        if (Analysis.dist(s, p) < 30) return;
        s.lat = +p.lat.toFixed(5); s.lon = +p.lon.toFixed(5); if (p.ele != null) s.ele = p.ele; s.directions = p.dirs; s.fromTracks = p.fl.length; if (p.name) s.siteName = p.name; n++;
      });
      Store.LS.set('sites', own); loadSites();
      toast(n ? `${n} egne startsteder flyttet til der du starter` : 'Ingen egne startsteder trengte å flyttes');
    };
    // Plasser startsted på kart for turer uten koordinater
    let pm = null, marker = null, pick = null, group = null, chosen = null;
    $$('[data-place]').forEach((b) => b.onclick = () => {
      group = noSite[+b.dataset.place]; pick = null; chosen = null; $('#pok').disabled = true; $('#ppos').textContent = ''; $('#phits').innerHTML = '';
      $('#ptitle').textContent = group.name; $('#pname').value = group.name.trim();
      // Første ord, uten parenteser, gir som regel treff også når navnet hos kilden er langt eller feil
      $('#pq').value = group.name.replace(/\(.*$|«|»/g, '').replace(/[.]{2,}.*$/, '').trim();
      $('#pdlg').showModal();
      if (!pm) {
        pm = L.map('pmap');
        const layers = pickLayers();
        Object.values(layers)[0].addTo(pm);
        L.control.layers(layers).addTo(pm);
        cleanup.push(() => pm.remove());
        pm.on('click', (e) => setPick(e.latlng.lat, e.latlng.lng));
      }
      if (marker) { marker.remove(); marker = null; }
      pm.setView([62, 10], 4); setTimeout(() => pm.invalidateSize(), 50);
      $('#pgo').click();
    });
    const setPick = (lat, lon) => {
      pick = { lat, lon };
      if (marker) marker.setLatLng([lat, lon]); else marker = L.marker([lat, lon]).addTo(pm);
      $('#pok').disabled = false; $('#ppos').textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`; $('#pcoord').value = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    };
    if ($('#pcgo')) {
      const go = () => { const c = parseCoords($('#pcoord').value); if (!c) return toast('Forstår ikke koordinatene. Skriv f.eks. 68.4312, 17.4521.'); setPick(c.lat, c.lon); pm.setView([c.lat, c.lon], 15); };
      $('#pcgo').onclick = go; $('#pcoord').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
      $('#pfull').onclick = () => { const d = $('#pdlg'); d.classList.toggle('full'); $('#pfull').textContent = d.classList.contains('full') ? '✕ Lukk fullskjerm' : '⛶ Fullskjerm'; setTimeout(() => pm && pm.invalidateSize(), 60); };
      $('#pdlg').addEventListener('close', () => { $('#pdlg').classList.remove('full'); $('#pfull').textContent = '⛶ Fullskjerm'; });
    }
    $('#pgo') && ($('#pgo').onclick = async () => {
      const q = $('#pq').value.trim(); if (!q) return;
      // Først i flystedsdatabasen fra kilden: et treff gir navn og posisjon på startstedet
      let hits = [];
      // Prøver også med ett tegn mindre på slutten, så «Testheiag» finner «Testheia»
      for (const t of [q, q.length > 4 ? q.slice(0, -1) : null].filter(Boolean)) {
        try { hits = (await Store.flSites.search(t)).sites.filter((x) => x.lat != null); } catch { /* ingen database */ }
        if (hits.length) break;
      }
      $('#phits').innerHTML = hits.length ? `<p class="muted small">Startsteder i flystedsdatabasen. Velg ett for å bruke navnet og posisjonen:</p><div class="chips">${hits.map((x, i) =>
        `<button type="button" class="btn sm" data-hit="${i}">${esc(x.name)}${x.ele != null ? ` · ${x.ele} m` : ''}</button>`).join('')}</div>` : '';
      $$('[data-hit]').forEach((b) => b.onclick = () => {
        const x = hits[+b.dataset.hit]; chosen = x;
        $('#pname').value = x.name; setPick(x.lat, x.lon); pm.setView([x.lat, x.lon], 15);
        $$('[data-hit]').forEach((o) => o.classList.toggle('primary', o === b));
      });
      if (hits.length) { pm.fitBounds(L.latLngBounds(hits.map((x) => [x.lat, x.lon])).pad(0.3), { maxZoom: 14 }); return; }
      try {
        const r = await SiteLookup.search(q);
        if (r) pm.setView([r.lat, r.lon], 13); else toast('Fant ikke stedet. Zoom inn og klikk selv.');
      } catch { toast('Søket feilet. Zoom inn og klikk selv.'); }
    });
    $('#pok') && ($('#pok').onclick = async (e) => {
      if (!pick || !group) { e.preventDefault(); return; }
      const name = $('#pname').value.trim() || group.name.trim();
      const own = Store.LS.get('sites', []), pr = Store.LS.get('prefs', {}), map = { ...(pr.extSites || {}) };
      // Et startsted som finnes fra før (samme oppføring i flystedsdatabasen, eller innen 300 m), brukes i stedet for et nytt.
      // Da slås en dublett hos kilden sammen med det riktige startstedet.
      const known = (chosen && map[chosen.startId] && siteMain(map[chosen.startId]) && map[chosen.startId])
        || (LAUNCHES.length ? (nearest(LAUNCHES, pick, 300) || {}).site : null);
      let siteId = known, siteLabel = known ? siteName(known) : name;
      if (!known) {
        const [ele] = await SiteLookup.elevation([pick]);
        const site = { site: 'egen-' + Store.uid(), siteName: name, kind: 'launch', name: 'Start', main: true, lat: +pick.lat.toFixed(5), lon: +pick.lon.toFixed(5), ele: chosen?.ele ?? ele,
          custom: true, source: chosen ? EXT_NAME : 'plassert', sourceType: chosen ? 'ext' : null, extStartId: chosen ? chosen.startId : group.startId, createdAt: Date.now() };
        own.push(site); Store.LS.set('sites', own); loadSites(); siteId = site.site;
      }
      if (group.startId) map[group.startId] = siteId;
      if (chosen) map[chosen.startId] = siteId;
      Store.LS.set('prefs', { ...pr, extSites: map });
      for (const f of group.fl) { f.siteId = siteId; f.launchName = siteLabel; await Store.putFlight(f); }
      await Store.flush();
      toast(`${group.fl.length} turer fikk startstedet ${siteLabel}${known ? ' (fantes fra før)' : ''}`);
      route();
    });
  }
  draw();
}

// Annet utstyr: reserve (pakkes om), sele, instrumenter, hjelm, radio
const GEAR_TYPES = { reserve: 'Reserve', sele: 'Sele', vario: 'Vario/instrument', radio: 'Radio', hjelm: 'Hjelm', annet: 'Annet' };
const DUE_TEXT = { forfalt: ' – forfalt', snart: ' – snart' };
const dueCls = (st) => (st && st.status !== 'ok' ? 'due-' + st.status : '');
// Lenke til håndbok eller dokumenter: bare https, og åpnes uten å sende hvor brukeren kom fra
const safeUrl = (u) => (/^https:\/\/[^\s<>"']+$/i.test(String(u || '')) ? String(u) : '');
const docLink = (u) => (safeUrl(u) ? ` <a class="muted small" href="${esc(safeUrl(u))}" target="_blank" rel="noopener noreferrer">Dokumenter ↗</a>` : '');
function gearCard(today) {
  const g = Store.LS.get('gear', []);
  return `<section class="card flush"><div class="card-head flushhead pad"><h2>Annet utstyr</h2><span class="sp"></span><button class="btn sm" id="gadd">＋ Legg til</button></div>
    ${g.length ? `<div class="hscroll"><table class="tbl gear-tbl"><thead><tr><th>Type</th><th>Navn</th><th>I bruk siden</th><th>Pakket / sjekket</th><th>Neste</th><th></th></tr></thead><tbody>
    ${g.map((x) => { const st = gearStatus(x, today), n = logOf(x, 'packed').length;
      return `<tr><td>${GEAR_TYPES[x.type] || esc(x.type)}</td><td>${esc(x.name)}${x.serial ? ` <span class="muted small">nr. ${esc(x.serial)}</span>` : ''}${docLink(x.docs)}${x.note ? `<div class="muted small">${esc(x.note)}</div>` : ''}</td><td>${x.since ? fmtDate(x.since) : '–'}</td>
        <td>${x.packed ? fmtDate(x.packed) : '–'}${n ? `<div class="muted small">${nOf(n, 'linje', 'linjer')} i loggen</div>` : ''}</td><td class="nowrap ${dueCls(st)}">${st ? fmtDate(st.dueDate) + (DUE_TEXT[st.status] || '') : '–'}</td>
        <td class="nowrap r"><button class="btn sm" data-glog="${esc(x.id)}">${x.type === 'reserve' ? 'Logg ompakking' : 'Logg sjekk'}</button> <button class="btn sm" data-gedit="${esc(x.id)}">Endre</button></td></tr>`; }).join('')}
    </tbody></table></div>` : '<p class="muted pad">Legg inn reserve, sele og instrumenter. Reserven får påminnelse når den skal pakkes om (standard hvert halvår).</p>'}
    <dialog id="gdlg"><form method="dialog" class="fgrid" id="gf"><h2 class="wide" id="gft">Nytt utstyr</h2>
      <label>Type<select name="type">${Object.entries(GEAR_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Navn<input name="gname" required maxlength="80" placeholder="F.eks. Companion SQR 100"></label>
      <label>I bruk siden<input type="date" name="since"></label>
      <label>Sist pakket / sjekket<input type="date" name="packed"></label>
      <label>Intervall (måneder)<input type="number" name="months" min="1" max="60" placeholder="6 for reserve, ellers 24"></label>
      <label>Serienummer<input name="serial" maxlength="40"></label>
      <label class="wide">Håndbok eller dokumenter (lenke)<input type="url" name="docs" maxlength="300" pattern="https://.*" placeholder="https://…"></label>
      <label class="wide">Notat<input name="note" maxlength="300" placeholder="Størrelse, maks vekt …"></label>
      <div class="wide row-actions"><button class="btn" value="cancel" formnovalidate>Avbryt</button><button class="btn" value="del" formnovalidate id="gdel">Fjern</button><span class="sp"></span><button class="btn primary" value="ok">Lagre</button></div></form></dialog>
  </section>`;
}
function bindGear(openLog) {
  const save = (g) => { Store.LS.set('gear', g); route(); };
  const form = $('#gf');
  let editing = null;
  const open = (x) => {
    editing = x ? x.id : null;
    $('#gft').textContent = x ? 'Endre utstyr' : 'Nytt utstyr';
    $('#gdel').hidden = !x;
    const v = x || { type: 'reserve' };
    form.elements.type.value = v.type || 'annet'; form.elements.gname.value = v.name || '';
    for (const k of ['since', 'packed', 'months', 'serial', 'docs', 'note']) form.elements[k].value = v[k] ?? '';
    $('#gdlg').showModal();
  };
  $('#gadd').onclick = () => open(null);
  form.onsubmit = (e) => {
    const how = e.submitter && e.submitter.value;
    if (how === 'cancel') return;
    const g = Store.LS.get('gear', []);
    if (how === 'del') { if (editing && confirm('Fjerne utstyret fra listen? Loggen forsvinner også.')) save(g.filter((x) => x.id !== editing)); return; }
    const d = Object.fromEntries(new FormData(e.target));
    let x = editing && g.find((y) => y.id === editing);
    if (!x) { x = { id: 'g-' + Store.uid() }; g.push(x); }
    Object.assign(x, { type: d.type, name: d.gname.trim(), since: d.since || '', packed: d.packed || '', months: d.months ? +d.months : null,
      serial: d.serial.trim(), docs: safeUrl(d.docs.trim()), note: d.note.trim() });
    save(g);
  };
  $$('[data-gedit]').forEach((b) => b.onclick = () => open(Store.LS.get('gear', []).find((x) => x.id === b.dataset.gedit)));
  $$('[data-glog]').forEach((b) => b.onclick = () => openLog('gear', b.dataset.glog));
}

// Loggen over sjekker og vedlikehold for en vinge eller annet utstyr (js/app/gearplan.js). Én dialog for begge.
const logDialog = () => `<dialog id="ldlg"><form method="dialog" class="fgrid" id="lf"><h2 class="wide" id="lft">Logg</h2>
    <label>Dato<input type="date" name="date" required></label>
    <label>Hva<select name="kind"></select></label>
    <label class="wide">Utført av<input name="by" maxlength="${LOG_LIMITS.by}" placeholder="Meg selv, verksted, kontrollør …"></label>
    <label class="wide">Notat<input name="note" maxlength="${LOG_LIMITS.note}" placeholder="Hva ble gjort, målinger, deler som er byttet …"></label>
    <p class="wide muted small" id="lhint"></p>
    <div class="wide row-actions"><button class="btn" value="cancel" formnovalidate>Lukk</button><span class="sp"></span><button class="btn primary" value="ok">Legg til i loggen</button></div>
    <div class="wide" id="lhist"></div>
  </form></dialog>`;
function bindLog(today) {
  const form = $('#lf');
  let cur = null; // { kind: 'wing' | 'gear', id }
  let dirty = false;
  const listOf = () => (cur.kind === 'wing' ? wings() : Store.LS.get('gear', []));
  const keyOf = () => (cur.kind === 'wing' ? 'lastCheck' : 'packed');
  const store = (l) => { if (cur.kind === 'wing') Store.saveWings(l); else Store.LS.set('gear', l); dirty = true; };
  const draw = () => {
    const item = listOf().find((x) => x.id === cur.id); if (!item) return;
    const log = logOf(item, keyOf());
    $('#lhist').innerHTML = log.length ? `<h3>Historikk</h3><div class="hscroll"><table class="tbl"><thead><tr><th>Dato</th><th>Hva</th><th>Utført av</th><th>Notat</th><th></th></tr></thead><tbody>
      ${log.map((e) => `<tr><td class="nowrap">${fmtDate(e.date)}</td><td>${esc(KINDS[e.kind]?.label || e.kind)}</td><td>${esc(e.by || '')}</td><td>${e.old ? '<span class="muted small">Registrert før loggen fantes</span>' : esc(e.note || '')}</td>
        <td class="r"><button type="button" class="btn sm" data-ldel="${esc(e.id)}" aria-label="Fjern linjen ${fmtDate(e.date)}">Fjern</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted small">Ingen linjer i loggen ennå.</p>';
    $$('[data-ldel]', $('#lhist')).forEach((b) => b.onclick = () => {
      if (!confirm('Fjerne linjen fra loggen?')) return;
      const l = listOf(); removeLog(l.find((x) => x.id === cur.id), b.dataset.ldel, keyOf(), Store.uid); store(l); draw();
    });
  };
  $('#ldlg').addEventListener('close', () => { if (dirty) { dirty = false; route(); } });
  form.onsubmit = (e) => {
    if (e.submitter && e.submitter.value === 'cancel') return;
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    const l = listOf(), item = l.find((x) => x.id === cur.id); if (!item) return;
    try { addLog(item, d, keyOf(), Store.uid); } catch (err) { toast(err.message); return; }
    store(l);
    toast(KINDS[d.kind].resets ? `${KINDS[d.kind].label} registrert ${fmtDate(d.date)}. Neste frist er flyttet.` : 'Lagt til i loggen');
    form.elements.note.value = ''; draw();
  };
  return (kind, id) => {
    cur = { kind, id };
    const item = listOf().find((x) => x.id === id); if (!item) return;
    const reserve = kind === 'gear' && item.type === 'reserve';
    $('#lft').textContent = `Logg for ${item.name || 'utstyret'}`;
    form.elements.kind.replaceChildren(...kindsFor(reserve).map((k) => new Option(KINDS[k].label, k)));
    form.elements.kind.value = reserve ? 'ompakking' : 'sjekk';
    form.elements.date.value = today; form.elements.date.max = today; form.elements.by.value = ''; form.elements.note.value = '';
    $('#lhint').textContent = `${reserve ? 'Ompakking og sjekk' : 'Sjekk'} flytter neste frist. Trimming, reparasjon og annet står bare i loggen.`;
    draw(); $('#ldlg').showModal();
  };
}

// Utstyr: egne vinger i én tabell (i bruk først, så pensjonerte), lånte og demovinger for seg, og annet utstyr.
// Andre vinger (lånt, demo o.l.) har ikke sjekk eller «i bruk»-periode, bare turene de er brukt på.
// Eldre verdier (laant, demo) regnes som andre.
const OWNERSHIP = { egen: 'Min vinge', annen: 'Annen vinge (lånt, demo o.l.)' };
const ownOf = (w) => (!w.ownership || w.ownership === 'egen' ? 'egen' : 'annen');
// Vinger uten modell kobles til vingeregisteret ut fra navnet og skrivemåtene, når koblingen er sikker. Vinger der
// brukeren selv har valgt eller fjernet modellen (modelSet), røres ikke. Navnene på modellene huskes til lenkene.
async function linkModels(stale) {
  const ws = wings(), todo = ws.filter((w) => !w.model && !w.modelSet).slice(0, 50);
  const known = Store.LS.get('prefs', {}).wingModelNames || {};
  const missing = ws.some((w) => w.model && !known[w.model]);
  if (!todo.length && !missing) return;
  const r = await Store.wingModels(todo.length ? todo.map((w) => w.name) : ws.filter((w) => w.model).map((w) => w.name).slice(0, 1)).catch(() => null);
  if (!r || stale()) return;
  const names = { ...known };
  for (const m of r.models) if (ws.some((w) => w.model === m.id)) names[m.id] = `${m.brand} ${m.model}`;
  let n = 0;
  (r.match || []).forEach((x, i) => {
    const w = todo[i]; if (!w || !x.id) return;
    w.model = x.id; n++;
    const m = r.models.find((y) => y.id === x.id); if (m) names[m.id] = `${m.brand} ${m.model}`;
  });
  Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), wingModelNames: names });
  if (n) Store.saveWings(ws);
  if (n || Object.keys(names).length !== Object.keys(known).length) route();
}
async function pageGear() {
  const stale = pageToken();
  const all = await myFlights();
  if (stale()) return;
  const ws = wings();
  const today = new Date().toISOString().slice(0, 10);
  const info = (w) => {
    const l = all.filter((f) => f.wingId === w.id), t = totals(l), d = l.map((f) => f.date).sort();
    const airs = l.map((f) => f.stats?.glide?.air).filter((v) => v > 1 && v < 20).sort((a, b) => a - b);
    // Første og siste tur med vingen, til lenkene
    const byWhen = [...l].sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.start || 0) - (b.start || 0));
    return { t, first: d[0], last: d[d.length - 1], firstF: byWhen[0] || null, lastF: byWhen[byWhen.length - 1] || null, myLd: airs.length >= 3 ? airs[airs.length >> 1] : null,
      st: wingStatus(w, l, today) };
  };
  const own = ws.filter((w) => ownOf(w) === 'egen').sort((a, b) => (b.active - a.active) || String(b.since || '').localeCompare(String(a.since || '')));
  const other = ws.filter((w) => ownOf(w) !== 'egen').map((w) => ({ w, i: info(w) })).sort((a, b) => String(b.i.last || '').localeCompare(String(a.i.last || '')));
  // Vingenavn i turene dine som ikke er koblet til en vinge (eldre importer, eller valgt bort i gjennomgangen)
  const loose = new Map();
  all.filter((f) => !f.wingId && clean(f.gliderInFile)).forEach((f) => {
    const k = normWing(f.gliderInFile);
    if (!loose.has(k)) loose.set(k, { name: f.gliderInFile.replace(/\s+/g, ' ').trim(), names: new Set(), list: [] });
    const g = loose.get(k); g.names.add(f.gliderInFile); g.list.push(f);
  });
  const looseList = [...loose.values()].sort((a, b) => b.list.length - a.list.length).slice(0, 30);
  const looseCard = looseList.length ? `<section class="card flush" id="loose"><div class="card-head pad"><h2>Vingenavn som ikke er koblet</h2><span class="sp"></span><span class="muted small">${nOf(looseList.length, 'navn', 'navn')} · ${nOf(looseList.reduce((x, g) => x + g.list.length, 0), 'tur', 'turer')}</span></div>
      <div class="hscroll"><table class="tbl"><thead><tr><th>Navn i sporfilene</th><th class="r">Turer</th><th>Koble til</th><th></th></tr></thead><tbody>
      ${looseList.map((g, i) => { const m = matchWing(g.name); return `<tr><td><b>${esc(g.name)}</b></td><td class="r">${g.list.length}</td>
        <td><select data-lw="${i}" aria-label="Koble ${esc(g.name)} til vinge"><option value="__new">＋ Opprett som ny vinge</option>${ws.map((w) => `<option value="${w.id}" ${m && m.id === w.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></td>
        <td class="r"><button class="btn sm" data-lwgo="${i}">Koble</button></td></tr>`; }).join('')}
      </tbody></table></div><p class="muted small pad">Navnene står i sporfilene, men turene har ingen vinge, så de mangler i statistikken per vinge og i sjekkvarselet. Er navnet en sele eller et instrument, kan du la det stå.</p></section>` : '';
  // Modellen i vingeregisteret (w.model): valgt i skjemaet, eller koblet ut fra navnet når koblingen er sikker (linkModels)
  const reg = (Store.LS.get('prefs', {}).wingModelNames || {});
  const regLink = (w) => (w.model ? ` <a class="muted small" href="#/vinger/${encodeURIComponent(w.model)}" title="Alle klubbpilotene som flyr modellen">${esc(reg[w.model] || 'i registeret')}</a>` : '');
  // Datoen for en tur, med lenke til turen
  const tripAt = (f) => `<a href="#/tur/${esc(f.id)}">${fmtDate(f.date)}</a>`;
  const tripSpan = (i) => (i.firstF ? `<div class="muted small">Turer ${tripAt(i.firstF)}${i.lastF !== i.firstF ? ' – ' + tripAt(i.lastF) : ''}</div>` : '');
  const nameCell = (w) => `<a href="#/turer/vinge/${encodeURIComponent(w.id)}" title="Turene med denne vingen"><b>${esc(w.name)}</b></a> ${catBadge(w.category)}${w.type ? ` <span class="badge">${WING_TYPES[w.type]}</span>` : ''}${w.cls ? ` <span class="muted small">${esc(w.cls)}</span>` : ''}${regLink(w)}${w.serial ? ` <span class="muted small">nr. ${esc(w.serial)}</span>` : ''}${docLink(w.docs)}`;
  // Neste sjekk: datoen, og flytid og starter siden forrige sjekk (og grensen i timer, når vingen har en)
  const dueCell = (w, i) => {
    const st = i.st;
    if (!st) return w.active && !w.lastCheck ? '<span class="muted small">Ingen sjekk registrert</span>' : '<span class="muted">–</span>';
    const h = hours(st.used.sec);
    return `${fmtDate(st.dueDate)}${st.why === 'dato' ? DUE_TEXT[st.status] || '' : ''}<div class="muted small">${h}${st.dueHours ? ` av ${num(st.dueHours)}` : ''} t · ${nOf(st.used.starts, 'start', 'starter')} siden sist${st.why === 'timer' ? DUE_TEXT[st.status] || '' : ''}</div>`;
  };
  const logCount = (w) => { const n = logOf(w).length; return n ? `<div class="muted small">${nOf(n, 'linje', 'linjer')} i loggen</div>` : ''; };
  const ownRows = own.map((w) => {
    const i = info(w);
    return `<tr class="${w.active ? '' : 'retired'}"><td>${nameCell(w)}${w.active ? '' : ' <span class="badge">pensjonert</span>'}</td>
      <td class="nowrap">${w.since ? fmtDate(w.since) : '–'} – ${w.until ? fmtDate(w.until) : w.active ? 'nå' : i.last ? fmtDate(i.last) : '–'}${tripSpan(i)}</td>
      <td class="r">${i.t.n}</td><td class="r">${hours(i.t.sec)}</td><td class="r">${num(i.t.km, 0)}</td>
      <td class="r nowrap">${w.ld ? num(w.ld, 1) : '–'} / ${i.myLd ? num(i.myLd, 1) : '–'}</td>
      <td class="nowrap ${dueCls(i.st)}">${dueCell(w, i)}${logCount(w)}</td>
      <td class="nowrap r"><button class="btn sm" data-wlog="${esc(w.id)}" title="Sjekk, trimming og reparasjoner">Logg</button> <button class="btn sm" data-edit="${esc(w.id)}">Endre</button></td></tr>`;
  }).join('');
  const otherRows = other.map(({ w, i }) => `<tr><td>${nameCell(w)}</td>
      <td class="nowrap">${i.firstF ? tripAt(i.firstF) + (i.lastF !== i.firstF ? ' – ' + tripAt(i.lastF) : '') : '–'}</td>
      <td class="r">${i.t.n}</td><td class="r">${hours(i.t.sec)}</td><td class="r">${num(i.t.km, 0)}</td>
      <td class="nowrap r"><button class="btn sm" data-edit="${w.id}">Endre</button></td></tr>`).join('');
  // Påminnelsene: det som er forfalt eller snart skal sjekkes (samme regler som varslene på app.hofstad.net)
  const rem = reminders(own, Store.LS.get('gear', []), (id) => all.filter((f) => f.wingId === id), today);
  const remCard = rem.length ? `<section class="card" id="rem"><div class="card-head"><h2>Påminnelser</h2></div><ul class="remlist">
      ${rem.map((r) => `<li class="due-${r.tone === 'bad' ? 'forfalt' : 'snart'}"><b>${esc(r.title)}</b> <span class="muted small">${esc(r.note)}</span></li>`).join('')}</ul></section>` : '';
  view.innerHTML = `
    <header class="page-head"><h1>Utstyr</h1><div class="actions"><a class="btn" href="#/glid">Sammenlign glidetall</a><button class="btn primary" id="add">＋ Ny vinge</button></div></header>
    ${remCard}
    ${looseCard}
    <section class="card flush"><div class="card-head pad"><h2>Mine vinger</h2><span class="sp"></span><span class="muted small">${own.filter((w) => w.active).length} i bruk · ${own.filter((w) => !w.active).length} pensjonert</span></div>
      ${own.length ? `<div class="hscroll"><table class="tbl gear-tbl"><thead><tr><th>Vinge</th><th>I bruk</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th>
        <th class="r" title="Produsentens glidetall / ditt median-glidetall fra sporene">Glidetall</th><th>Neste sjekk</th><th></th></tr></thead><tbody>${ownRows}</tbody></table></div>`
        : '<p class="muted pad">Ingen egne vinger ennå.</p>'}</section>
    <section class="card flush"><div class="card-head pad"><h2>Andre vinger</h2><span class="sp"></span><span class="muted small">${other.length} vinger · ${other.reduce((s, x) => s + x.i.t.n, 0)} turer</span></div>
      ${other.length ? `<div class="hscroll"><table class="tbl gear-tbl"><thead><tr><th>Vinge</th><th>Brukt</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th><th></th></tr></thead><tbody>${otherRows}</tbody></table></div>` : ''}
      <p class="muted small pad">Vinger du har fløyet, men ikke eid (lånt, demo o.l.). De har ikke sjekk eller «i bruk»-periode. Velg «Endre» for å flytte en vinge mellom delene.</p></section>
    ${gearCard(today)}
    ${logDialog()}
    <section class="card"><div class="card-head"><h2>Figuren i 3D</h2></div>
      <label class="inline">Du vises som<select id="fig3d"><option value="">Etter navnet</option><option value="f">Kvinne</option><option value="m">Mann</option><option value="n">Nøytral</option></select></label>
      <p class="muted small">Figuren under vingen i 3D-avspillingen. «Etter navnet» foreslår ut fra fornavnet, ellers nøytral. Valget brukes bare der.</p></section>
    <dialog id="dlg"><form method="dialog" class="fgrid" id="wf">
      <h2 class="wide" id="wft">Ny vinge</h2>
      <label class="wide">Modell i vingeregisteret<input name="wmodel" list="wmodels" placeholder="Skriv merke eller modell, f.eks. Ozone Rush 6" autocomplete="off"><span class="muted small" id="wmhint">Velg fra lista, så fylles klassen inn. Finnes ikke vingen, skriver du navnet under.</span></label>
      <datalist id="wmodels"></datalist>
      <label class="wide">Navn<input name="wname" required placeholder="Produsent og modell"></label>
      <label>Eierskap<select name="ownership">${Object.entries(OWNERSHIP).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Gren<select name="category">${Object.entries(CATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Klasse<input name="cls" placeholder="EN-B, EN-C …"></label>
      <label>Type<select name="type">${Object.entries(WING_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label data-own>I bruk fra<input type="date" name="since"></label>
      <label data-own>I bruk til<input type="date" name="until" title="Tomt = fortsatt i bruk"></label>
      <label data-own>Siste sjekk<input type="date" name="lastCheck"></label>
      <label data-own>Sjekk hver (måneder)<input type="number" name="checkMonths" min="1" max="60"></label>
      <label data-own>eller etter (flytimer)<input type="number" name="checkHours" min="10" max="1000" placeholder="Tomt = bare dato" title="Mange produsenter vil ha sjekk etter et antall timer, f.eks. 100, eller etter to år, det som kommer først"></label>
      <label data-own>Serienummer<input name="serial" maxlength="40"></label>
      <label class="wide" data-own>Håndbok eller dokumenter (lenke)<input type="url" name="docs" maxlength="300" pattern="https://.*" placeholder="https://…"></label>
      <label>Produsentens glidetall<input type="number" step="0.1" min="3" max="15" name="ld"></label>
      <label class="wide">Navn i sporfiler (kommaseparert)<input name="aliases"></label>
      <label>Seletøy i 3D<select name="harness3d"><option value="">Etter vingen</option><option value="pod">Pod</option><option value="open">Åpent seletøy</option><option value="light">Lett seletøy</option><option value="tandem">Tandem</option></select></label>
      <label>Størrelse i 3D<select name="size3d"><option value="">Fra navnet</option></select></label>
      <label class="wide">Farge i 3D<select name="col3d"><option value="">Produsentens standard</option></select><span class="muted small" id="col3hint">Fargevalgene produsenten har for modellen. Vingen vises med denne fargen i 3D-avspillingen.</span></label>
      <label data-col3>Hovedfarge<input type="color" name="col3a" value="#c8f238"></label>
      <label data-col3>Aksentfarge<input type="color" name="col3b" value="#12354a"></label>
      <div class="wide row-actions"><button class="btn" value="cancel" formnovalidate>Avbryt</button><span class="sp"></span><button class="btn primary" value="ok">Lagre</button></div>
    </form></dialog>`;
  let editing = null;
  const form = $('#wf');
  // Vingeregisteret til valget av modell. Navnet i lista er «Merke Modell».
  let regModels = [];
  const regName = (m) => `${m.brand} ${m.model}`;
  const regLabel = (m) => regName(m) + (m.cls && REG_CLS[m.cls] ? ` (${REG_CLS[m.cls]}${m.checked ? '' : ', klasse ikke kontrollert'})` : '');
  Store.wingModels().then((r) => {
    regModels = r.models || [];
    const dl = $('#wmodels'); if (dl) dl.innerHTML = regModels.map((m) => `<option value="${esc(regName(m))}" label="${esc(regLabel(m))}"></option>`).join('');
  }).catch(() => {});
  const REG_CLS = { A: 'EN-A', B: 'EN-B', C: 'EN-C', D: 'EN-D', CCC: 'CCC' };
  form.elements.wmodel.onchange = () => {
    const m = regModels.find((x) => regName(x).toLowerCase() === form.elements.wmodel.value.trim().toLowerCase());
    if (!m) return;
    if (!form.elements.wname.value.trim() || !editing) form.elements.wname.value = regName(m);
    // Bare kontrollert klasse fylles inn. Ellers står den som hint, så piloten sjekker den selv.
    if (REG_CLS[m.cls] && m.checked) form.elements.cls.value = REG_CLS[m.cls];
    $('#wmhint').textContent = REG_CLS[m.cls] && !m.checked ? `Registeret har ${REG_CLS[m.cls]}, men klassen er ikke kontrollert. Sjekk merket på vingen og fyll den inn selv.` : 'Velg fra lista, så fylles klassen inn. Finnes ikke vingen, skriver du navnet under.';
    if (m.kind === 'SPG' || m.kind === 'PG') form.elements.category.value = m.kind === 'SPG' ? 'SPG' : 'PG';
    if (m.cls === 'M') form.elements.type.value = 'mini';
  };
  // Fargen i 3D: produsentens fargevalg for modellen (fra registeret over formene), eller egne farger
  const syncCol3 = () => $$('#wf [data-col3]').forEach((el) => { el.hidden = form.elements.col3d.value !== '__own'; });
  let col3Seq = 0;
  async function loadCol3(cur, curSize = form.elements.size3d.value) {
    const seq = ++col3Seq, m = regModels.find((x) => regName(x).toLowerCase() === form.elements.wmodel.value.trim().toLowerCase());
    const text = form.elements.wname.value.trim() || (m ? regName(m) : '');
    const sel = form.elements.col3d;
    const shape = text || m ? await Store.wingShapes([{ text, model: m ? m.id : null }]).then((x) => x[0]).catch(() => null) : null;
    if (seq !== col3Seq) return;
    const names = shape && shape.colorSrc !== 'ingen' ? shape.colors.map((c) => c.n) : [];
    const ss = form.elements.size3d, sizes = (shape && shape.sizes) || [];
    ss.replaceChildren(new Option(shape && shape.size && sizes.length ? `Fra navnet (${shape.size})` : 'Fra navnet', ''), ...sizes.map((n) => new Option(n, n)));
    ss.value = sizes.includes(curSize) ? curSize : '';
    sel.replaceChildren(new Option(names.length ? `Produsentens standard (${names[0]})` : 'Produsentens standard', ''), ...names.map((n) => new Option(n, n)), new Option('Egne farger', '__own'));
    if (typeof cur === 'string' && names.includes(cur)) sel.value = cur;
    else if (cur && typeof cur === 'object' && Array.isArray(cur.c)) { sel.value = '__own'; form.elements.col3a.value = cur.c[0] || '#c8f238'; form.elements.col3b.value = cur.c[1] || '#12354a'; }
    else sel.value = '';
    $('#col3hint').textContent = names.length ? `${names.length} fargevalg fra produsenten.${shape.known ? '' : ' Målene for modellen mangler, så formen er en standardform.'}` : 'Ingen fargevalg for modellen i registeret ennå. Velg egne farger, eller la den få sporfargen.';
    syncCol3();
  }
  const curCol3 = () => (form.elements.col3d.value === '__own' ? { c: [form.elements.col3a.value, form.elements.col3b.value] } : form.elements.col3d.value);
  form.elements.col3d.onchange = syncCol3;
  form.elements.wname.addEventListener('change', () => loadCol3(curCol3()));
  form.elements.wmodel.addEventListener('change', () => loadCol3(curCol3()));
  const syncOwn = () => $$('#wf [data-own]').forEach((el) => { el.hidden = form.elements.ownership.value !== 'egen'; });
  form.elements.ownership.onchange = syncOwn;
  const openWing = (w) => {
    editing = w ? w.id : null;
    $('#wft').textContent = w ? 'Endre vinge' : 'Ny vinge';
    const v = w || { ownership: 'egen', category: 'PG', since: today, lastCheck: today, checkMonths: 24, aliases: [] };
    form.elements.wname.value = v.name || ''; for (const k of ['category', 'cls', 'type', 'since', 'until', 'lastCheck', 'checkMonths', 'checkHours', 'serial', 'docs', 'ld', 'harness3d']) form.elements[k].value = v[k] ?? '';
    form.elements.ownership.value = ownOf(v); form.elements.aliases.value = (v.aliases || []).join(', ');
    const cur = v.model && regModels.find((x) => x.id === v.model);
    form.elements.wmodel.value = cur ? regName(cur) : '';
    syncOwn(); loadCol3(v.colors3d || '', v.size3d || ''); $('#dlg').showModal();
  };
  $('#add').onclick = () => openWing(null);
  const fig = $('#fig3d');
  fig.value = Store.LS.get('prefs', {}).figure3d || '';
  fig.onchange = () => Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), figure3d: fig.value }).then(() => toast('Figuren er lagret')).catch((e) => toast(e.message));
  $$('[data-lwgo]').forEach((b) => b.onclick = async () => {
    const g = looseList[+b.dataset.lwgo], v = $(`[data-lw="${b.dataset.lwgo}"]`).value;
    let target;
    if (v === '__new') target = wingFromFiles(g);
    else { const list = wings(); target = list.find((w) => w.id === v); if (!target) return; target.aliases = [...new Set([...(target.aliases || []), ...g.names])]; Store.saveWings(list); }
    b.disabled = true;
    for (const f of g.list) { f.wingId = target.id; await Store.putFlight(f); }
    toast(`${nOf(g.list.length, 'tur', 'turer')} koblet til ${target.name}`); route();
  });
  $$('[data-edit]').forEach((b) => b.onclick = () => openWing(ws.find((w) => w.id === b.dataset.edit)));
  form.onsubmit = (e) => {
    if (e.submitter && e.submitter.value === 'cancel') return;
    const d = Object.fromEntries(new FormData(form));
    const list = wings();
    let w = editing && list.find((x) => x.id === editing);
    if (!w) { w = { id: 'w-' + Store.uid() }; list.push(w); }
    const egen = d.ownership === 'egen';
    const pick = regModels.find((x) => regName(x).toLowerCase() === String(d.wmodel || '').trim().toLowerCase());
    // Tomt felt fjerner koblingen, og den kobles ikke av seg selv igjen
    if (pick) { w.model = pick.id; w.modelSet = true; } else if (!String(d.wmodel || '').trim() && w.model) { delete w.model; w.modelSet = true; }
    Object.assign(w, { name: d.wname.trim(), ownership: d.ownership, ownershipSet: true, category: d.category, cls: d.cls.trim(), type: d.type || '', ld: d.ld ? +d.ld : null,
      aliases: d.aliases.split(',').map((x) => x.trim()).filter(Boolean),
      since: egen ? d.since || null : null, until: egen ? d.until || '' : '', lastCheck: egen ? d.lastCheck || d.since || null : null,
      checkMonths: +d.checkMonths || 24, active: egen && !d.until });
    // Flytimer, serienummer og lenke bare på egne vinger
    if (egen && +d.checkHours > 0) w.checkHours = +d.checkHours; else delete w.checkHours;
    if (egen && d.serial.trim()) w.serial = d.serial.trim().slice(0, 40); else delete w.serial;
    if (egen && safeUrl(d.docs.trim())) w.docs = safeUrl(d.docs.trim()); else delete w.docs;
    // Endret datoen for siste sjekk i skjemaet, kommer den i loggen som en sjekk, så historikken stemmer
    if (egen && w.lastCheck && Array.isArray(w.log) && w.log.length && !w.log.some((e) => e.date === w.lastCheck)) addLog(w, { date: w.lastCheck, kind: 'sjekk', note: 'Ført inn under Endre' }, 'lastCheck', Store.uid);
    if (d.size3d) w.size3d = d.size3d; else delete w.size3d;
    if (['pod', 'open', 'light', 'tandem'].includes(d.harness3d)) w.harness3d = d.harness3d; else delete w.harness3d;
    if (d.col3d === '__own') w.colors3d = { c: [d.col3a, d.col3b] }; else if (d.col3d) w.colors3d = d.col3d; else delete w.colors3d;
    Store.saveWings(list); route();
  };
  const openLog = bindLog(today);
  $$('[data-wlog]').forEach((b) => b.onclick = () => openLog('wing', b.dataset.wlog));
  bindGear(openLog);
  linkModels(stale);
}

// ---------- Flysteder ----------
// Land, fylke og kommune per startsted, slått opp fra koordinatene én gang og lagret (kv «siteRegions»).
// Kommune og fylke fra geo.muni innenfor området til tjenesten, ellers geo.reverse, høyst én forespørsel i sekundet (js/sitelookup.js).
const regionOf = (id) => (Store.LS.get('siteRegions', {}) || {})[id] || null;
// Oppslaget kan ta minutter og fortsetter når siden forlates. Siden som venter på det, slippes da (cleanup), ellers ble
// hvert besøk med kart og lister liggende i minnet til oppslaget var ferdig.
let regionJob = false;
const regionSubs = new Set();
function lookupRegions(ids, sub) {
  regionSubs.add(sub); cleanup.push(() => regionSubs.delete(sub));
  if (!regionJob) runRegions(ids);
}
// Egen funksjon, så oppslaget ikke holder på siden som startet det
function runRegions(ids) {
  regionJob = true;
  (async () => {
    const cache = { ...(Store.LS.get('siteRegions', {}) || {}) };
    const todo = ids.filter((id) => !cache[id] && siteMain(id));
    let n = 0;
    for (const id of todo) {
      const m = siteMain(id);
      let r = null;
      try { r = await SiteLookup.region(m); } catch { /* prøves igjen neste gang */ }
      if (r) { cache[id] = r; if (++n % 10 === 0) Store.LS.set('siteRegions', cache); }
      regionSubs.forEach((s) => s.progress?.(todo.indexOf(id) + 1, todo.length));
    }
    if (n) Store.LS.set('siteRegions', cache);
    return n;
  })().catch((e) => { console.error(e); return 0; }).then((n) => {
    regionJob = false;
    const subs = [...regionSubs]; regionSubs.clear();
    subs.forEach((s) => s.done(n));
  });
}
const siteLink = (id, label) => id ? `<a href="#/flysted/${encodeURIComponent(id)}">${label ?? esc(siteName(id))}</a>` : esc(label || '');

export { pageTakeoffs, ownOf, pageGear, regionOf, lookupRegions, siteLink };
