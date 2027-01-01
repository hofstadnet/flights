// Flylogg: konkurranser og lista over flysteder.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, $$, MONTHS, esc, fmtDate, hours, nOf, num, toast, view } from './base.js';
import { LAUNCHES, SITE_IDS, loadSites, nearest, siteMain } from './sites.js';
import { climbLegend, mapFullscreen, thermalMarker, standardLayers } from './layers.js';
import { EXT_NAME, IN_APP, REG_NAME, creditsHtml, ownOnly, srcClass } from './links.js';
import { cleanup, pageToken } from './router.js';
import { isMine, myFlights, pageTabs, press } from './common.js';
import { lookupRegions, regionOf } from './takeoffs.js';
import { WIND_DIRS, WIND_NO, windText } from './pgapp.js';
import { flCountry, flStartUrl } from './source.js';
import { go as openHref } from './preview.js';

// ---------- Konkurranser ----------
// Kommende konkurranser i hele verden fra kildene i oppsettet, hentet av Workeren hver 6. time (src/competitions.js)
const NORDEN = ['NOR', 'SWE', 'DNK', 'FIN', 'ISL', 'FRO'];
const EUROPA = [...NORDEN, 'ALB', 'AND', 'ARM', 'AUT', 'AZE', 'BEL', 'BGR', 'BIH', 'BLR', 'CHE', 'CYP', 'CZE', 'DEU', 'ESP', 'EST', 'FRA', 'GBR', 'GEO', 'GRC',
  'HRV', 'HUN', 'IRL', 'ITA', 'KOS', 'XKX', 'LIE', 'LTU', 'LUX', 'LVA', 'MCO', 'MDA', 'MKD', 'MLT', 'MNE', 'NLD', 'POL', 'PRT', 'ROU', 'RUS', 'SMR', 'SRB',
  'SVK', 'SVN', 'TUR', 'UKR'];
const COMP_REGIONS = { norden: 'Norden', europa: 'Europa', verden: 'Utenfor Europa' };
const COMP_CATS = { cat1: 'FAI Cat 1', cat2: 'FAI Cat 2', none: 'Uten sanksjon' };
const COMP_KINDS = { xc: 'XC', hf: 'Hike & fly' };
// ISO 3166 alpha-3 til alpha-2, så landnavnet kan vises på norsk med Intl.DisplayNames
const ISO3 = new Map('ABWAW AFGAF AGOAO AIAAI ALAAX ALBAL ANDAD AREAE ARGAR ARMAM ASMAS ATAAQ ATFTF ATGAG AUSAU AUTAT AZEAZ BDIBI BELBE BENBJ BESBQ BFABF BGDBD BGRBG BHRBH BHSBS BIHBA BLMBL BLRBY BLZBZ BMUBM BOLBO BRABR BRBBB BRNBN BTNBT BVTBV BWABW CAFCF CANCA CCKCC CHECH CHLCL CHNCN CIVCI CMRCM CODCD COGCG COKCK COLCO COMKM CPVCV CRICR CUBCU CUWCW CXRCX CYMKY CYPCY CZECZ DEUDE DJIDJ DMADM DNKDK DOMDO DZADZ ECUEC EGYEG ERIER ESHEH ESPES ESTEE ETHET FINFI FJIFJ FLKFK FRAFR FROFO FSMFM GABGA GBRGB GEOGE GGYGG GHAGH GIBGI GINGN GLPGP GMBGM GNBGW GNQGQ GRCGR GRDGD GRLGL GTMGT GUFGF GUMGU GUYGY HKGHK HMDHM HNDHN HRVHR HTIHT HUNHU IDNID IMNIM INDIN IOTIO IRLIE IRNIR IRQIQ ISLIS ISRIL ITAIT JAMJM JEYJE JORJO JPNJP KAZKZ KENKE KGZKG KHMKH KIRKI KNAKN KORKR KWTKW LAOLA LBNLB LBRLR LBYLY LCALC LIELI LKALK LSOLS LTULT LUXLU LVALV MACMO MAFMF MARMA MCOMC MDAMD MDGMG MDVMV MEXMX MHLMH MKDMK MLIML MLTMT MMRMM MNEME MNGMN MNPMP MOZMZ MRTMR MSRMS MTQMQ MUSMU MWIMW MYSMY MYTYT NAMNA NCLNC NERNE NFKNF NGANG NICNI NIUNU NLDNL NORNO NPLNP NRUNR NZLNZ OMNOM PAKPK PANPA PCNPN PERPE PHLPH PLWPW PNGPG POLPL PRIPR PRKKP PRTPT PRYPY PSEPS PYFPF QATQA REURE ROURO RUSRU RWARW SAUSA SDNSD SENSN SGPSG SGSGS SHNSH SJMSJ SLBSB SLESL SLVSV SMRSM SOMSO SPMPM SRBRS SSDSS STPST SURSR SVKSK SVNSI SWESE SWZSZ SXMSX SYCSC SYRSY TCATC TCDTD TGOTG THATH TJKTJ TKLTK TKMTM TLSTL TONTO TTOTT TUNTN TURTR TUVTV TWNTW TZATZ UGAUG UKRUA UMIUM URYUY USAUS UZBUZ VATVA VCTVC VENVE VGBVG VIRVI VNMVN VUTVU WLFWF WSMWS YEMYE ZAFZA ZMBZM ZWEZW XKXXK'.split(' ').map((x) => [x.slice(0, 3), x.slice(3)]));
const regionNames = (() => { try { return new Intl.DisplayNames(['nb'], { type: 'region' }); } catch { return null; } })();
const countryLabel = (c) => { const a2 = ISO3.get(c.country); let n = null; try { n = a2 && regionNames ? regionNames.of(a2) : null; } catch { /* ukjent kode */ } return n && n !== a2 ? n : c.countryName || c.country || ''; };
const inRegion = (c, r) => !r || (r === 'norden' ? NORDEN.includes(c.country) : r === 'europa' ? EUROPA.includes(c.country) : !!c.country && !EUROPA.includes(c.country));
function fmtRange(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  if (a === b) return `${d1}. ${MONTHS[m1 - 1]} ${y1}`;
  if (y1 === y2 && m1 === m2) return `${d1}.–${d2}. ${MONTHS[m1 - 1]} ${y1}`;
  if (y1 === y2) return `${d1}. ${MONTHS[m1 - 1]} – ${d2}. ${MONTHS[m2 - 1]} ${y1}`;
  return `${d1}. ${MONTHS[m1 - 1]} ${y1} – ${d2}. ${MONTHS[m2 - 1]} ${y2}`;
}
async function pageComps() {
  const stale = pageToken();
  let data;
  try { data = await Store.comps.list(); } catch (e) { if (!stale()) view.innerHTML = `<header class="page-head"><h1>Konkurranser</h1></header><p>Kunne ikke hente konkurransene: ${esc(e.message)}</p>`; return; }
  if (stale()) return;
  const prefs = Store.LS.get('prefs', {});
  // «Ny» er det som er kommet til siden forrige besøk. Ved første besøk: det som er kommet den siste uken.
  const seenBefore = prefs.compSeen || Date.now() - 7 * 864e5;
  const isNew = (c) => !c.initial && c.firstSeen > seenBefore;
  const all = data.competitions;
  const f = { q: '', region: '', kind: '', cat: '', src: '', nye: false, ...(prefs.compFilter || {}) };
  const countries = [...new Map(all.filter((c) => c.country).map((c) => [c.country, countryLabel(c)])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'nb'));
  const opt = (o, sel) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');
  const ago = (t) => { if (!t) return 'aldri'; const h = (Date.now() - t) / 3600e3; return h < 1 ? 'for under en time siden' : h < 48 ? `for ${Math.round(h)} timer siden` : `for ${Math.round(h / 24)} dager siden`; };
  const broken = data.sources.filter((s) => s.emptyRuns >= 3);
  // Konkurransene endres bare på Flyloggs egen adresse (src/appguard.js). Under den samlede siden lenker eieren dit.
  const owner = !!Store.me?.owner && !IN_APP;
  const srcName = (id) => (id === 'manual' ? 'Arrangør' : (data.sources.find((s) => s.id === id) || {}).name || id);
  // Alle land med norsk navn, til skjemaet for konkurranser som legges inn for hånd
  const allCountries = owner ? [...ISO3.keys()].map((k) => [k, countryLabel({ country: k })]).sort((a, b) => a[1].localeCompare(b[1], 'nb')) : [];
  view.innerHTML = `
    <header class="page-head"><h1>Konkurranser</h1><div class="actions">${owner ? '<button class="btn" id="cadd">Legg inn konkurranse</button><button class="btn" id="crefresh">Hent nå</button>' : Store.me?.owner && IN_APP ? ownOnly('#/konkurranser', 'Legg inn eller hent') : ''}</div></header>
    ${owner ? `<section class="card" id="cformcard" hidden><h2 id="cformh">Legg inn konkurranse</h2>
      <p class="muted small">For konkurranser som ikke står hos kildene, som Norgescup-runder og arrangementer på Ekstremsportveko. Kommer konkurransen senere hos en kilde, slås de sammen.</p>
      <form id="cform" class="fgrid">
        <label class="wide">Navn<input name="cname" required maxlength="200"></label>
        <label>Fra<input name="start" type="date" required></label><label>Til<input name="end" type="date" required></label>
        <label>Sted<input name="place" maxlength="100"></label>
        <label>Land<select name="country"><option value="">Ukjent</option>${allCountries.map(([k, v]) => `<option value="${esc(k)}" ${k === 'NOR' ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label>Type<select name="kind">${opt(COMP_KINDS, 'xc')}</select></label>
        <label>Kategori<select name="category"><option value="">Ukjent</option>${opt(COMP_CATS, '')}</select></label>
        <label class="wide">Lenke til arrangøren<input name="url" type="url" required maxlength="300" placeholder="https://"></label>
        <label class="wide">Posisjon (valgfri)<input name="pos" maxlength="60" placeholder="61.5, 9.1"></label>
        <div class="wide row-actions"><button type="button" class="btn" id="cdel" hidden>Slett</button><span class="sp"></span><button type="button" class="btn" id="ccancel">Avbryt</button><button class="btn primary">Lagre</button></div>
      </form></section>` : ''}
    ${broken.map((s) => `<div class="insight warn"><b>${esc(s.name)} har ikke gitt noen konkurranser de siste ${s.emptyRuns} gangene.</b> Siden deres er trolig endret, så hentingen må rettes. Det som ble hentet ${esc(ago(s.lastOk))}, vises fortsatt.</div>`).join('')}
    <div class="filters">
      <input type="search" id="cq" placeholder="Søk i navn, sted og land …" aria-label="Søk i konkurransene" value="${esc(f.q)}">
      <select id="creg" aria-label="Område"><option value="">Hele verden</option>${opt(COMP_REGIONS, f.region)}${countries.length ? `<optgroup label="Land">${countries.map(([k, v]) => `<option value="land:${esc(k)}" ${f.region === 'land:' + k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</optgroup>` : ''}</select>
      <select id="ckind" aria-label="Type"><option value="">XC og hike & fly</option>${opt(COMP_KINDS, f.kind)}</select>
      <select id="ccat" aria-label="Kategori"><option value="">Alle kategorier</option>${opt(COMP_CATS, f.cat)}</select>
      <select id="csrc" aria-label="Kilde"><option value="">Alle kilder</option>${data.sources.map((s) => `<option value="${esc(s.id)}" ${f.src === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="manual" ${f.src === 'manual' ? 'selected' : ''}>Lagt inn for hånd</option></select>
      <label class="chk"><input type="checkbox" id="cnew" ${f.nye ? 'checked' : ''}> Bare nye</label>
    </div>
    <section class="card flush"><div id="compmap" class="compmap"></div></section>
    <div id="csum" class="sumline"></div>
    <section class="card flush" id="clist"></section>
    <p class="muted small">Konkurransene hentes hver 6. time fra ${data.sources.map((s) => `${esc(s.name)} (${s.lastOk ? `${num(s.count)} hentet ${esc(ago(s.lastOk))}` : 'ikke hentet ennå'})`).join(' og ')}.
      Samme konkurranse hos begge slås sammen. Eieren av siden kan også legge inn konkurranser for hånd. Sjekk alltid datoene og påmeldingen hos arrangøren.</p>`;
  const map = L.map('compmap', { scrollWheelZoom: false, worldCopyJump: true });
  standardLayers(map);
  mapFullscreen($('#compmap'), map);
  const layer = L.layerGroup().addTo(map);
  cleanup.push(() => map.remove());
  // Besøket er registrert når siden forlates, så «ny» står så lenge siden er åpen
  cleanup.push(() => Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), compSeen: Date.now() }));
  const link = (c) => c.links[0].url;
  function draw() {
    const q = f.q.trim().toLowerCase();
    const list = all.filter((c) => (!q || `${c.name} ${c.place || ''} ${countryLabel(c)}`.toLowerCase().includes(q))
      && (f.region.startsWith('land:') ? c.country === f.region.slice(5) : inRegion(c, f.region))
      && (!f.kind || c.kind === f.kind) && (!f.cat || c.category === f.cat) && (!f.src || c.links.some((l) => l.source === f.src)) && (!f.nye || isNew(c)));
    const nNew = list.filter(isNew).length;
    $('#csum').textContent = `${num(list.length)} ${list.length === 1 ? 'konkurranse' : 'konkurranser'}${nNew ? `, ${num(nNew)} ${nNew === 1 ? 'ny' : 'nye'} siden sist` : ''}`;
    let month = '';
    $('#clist').innerHTML = list.length ? `<table class="tbl comps"><thead><tr><th>Dato</th><th>Konkurranse</th><th>Sted</th><th>Kategori</th><th class="r">Påmeldt</th><th>Kilde</th></tr></thead><tbody>${list.map((c) => {
      const m = c.start.slice(0, 7), head = m !== month ? `<tr class="mhead"><td colspan="6">${esc(MONTHS[+m.slice(5) - 1])} ${m.slice(0, 4)}</td></tr>` : '';
      month = m;
      return `${head}<tr data-comp="${esc(c.id)}"><td class="nowrap">${esc(fmtRange(c.start, c.end))}</td>
        <td><a href="${esc(link(c))}" target="_blank" rel="noopener noreferrer"><b>${esc(c.name)}</b></a>${c.kind === 'hf' ? ' <span class="badge hike" title="Hike & fly">H&amp;F</span>' : ''}${isNew(c) ? ' <span class="badge new">Ny</span>' : ''}${owner && c.links.some((l) => l.id) ? ` <button class="btn sm" data-cedit="${esc(c.links.find((l) => l.id).id)}">Endre</button>` : ''}</td>
        <td>${esc([c.place, countryLabel(c)].filter(Boolean).join(', ')) || '<span class="muted">–</span>'}</td>
        <td class="muted">${c.category ? esc(COMP_CATS[c.category] || '') : '–'}</td><td class="r">${c.pilots ? num(c.pilots) : '<span class="muted">–</span>'}</td>
        <td class="nowrap">${c.links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(srcName(l.source))}</a>`).join(' · ')}</td></tr>`;
    }).join('')}</tbody></table>` : `<p class="muted pad">${all.length ? 'Ingen konkurranser passer med utvalget.' : 'Ingen konkurranser er hentet ennå. De hentes hver 6. time.'}</p>`;
    $$('[data-cedit]').forEach((b) => b.onclick = () => openForm(b.dataset.cedit));
    layer.clearLayers();
    const pts = list.filter((c) => c.lat != null && c.lon != null).map((c) => {
      L.circleMarker([c.lat, c.lon], { radius: 7, color: '#12354A', weight: 1.5, fillColor: c.kind === 'hf' ? '#7BB33A' : '#F28B3D', fillOpacity: 0.9 })
        .bindTooltip(esc(`${c.name}: ${fmtRange(c.start, c.end)}`)).on('click', () => window.open(link(c), '_blank', 'noopener')).addTo(layer);
      return [c.lat, c.lon];
    });
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [25, 25], maxZoom: 8 }); else map.setView([50, 10], 3);
  }
  const save = () => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), compFilter: { ...f, q: '' } }); draw(); };
  $('#cq').oninput = (e) => { f.q = e.target.value; draw(); };
  for (const [id, k] of [['#creg', 'region'], ['#ckind', 'kind'], ['#ccat', 'cat'], ['#csrc', 'src']]) $(id).onchange = (e) => { f[k] = e.target.value; save(); };
  $('#cnew').onchange = (e) => { f.nye = e.target.checked; save(); };
  if ($('#crefresh')) $('#crefresh').onclick = async (e) => {
    e.target.disabled = true; toast('Henter konkurransene …');
    try { const r = await Store.comps.refresh(); toast(`Hentet ${Object.entries(r.counts).map(([k, n]) => `${num(n)} fra ${(data.sources.find((s) => s.id === k) || {}).name || k}`).join(' og ')}`); if (!stale()) pageComps(); }
    catch (x) { toast(x.message); e.target.disabled = false; }
  };
  // Skjemaet for konkurranser som legges inn for hånd. editing er null for en ny konkurranse.
  let editing = null;
  function openForm(id) {
    const fm = $('#cform'), card = $('#cformcard');
    if (!fm) return;
    editing = id;
    const c = id ? all.find((x) => x.links.some((l) => l.id === id)) : null;
    const raw = c ? { ...c, url: c.links.find((l) => l.id === id).url } : {};
    fm.reset();
    // Feltet heter cname: DOMPurify fjerner name="name" og name="title", som skygger for egenskaper på skjemaet
    for (const [k, v] of [['cname', 'name'], ['start', 'start'], ['end', 'end'], ['place', 'place'], ['url', 'url']]) fm.elements[k].value = raw[v] || '';
    fm.elements.country.value = c ? c.country || '' : 'NOR';
    fm.elements.kind.value = raw.kind || 'xc';
    fm.elements.category.value = raw.category || '';
    fm.elements.pos.value = c && c.lat != null ? `${c.lat}, ${c.lon}` : '';
    $('#cformh').textContent = id ? 'Endre konkurranse' : 'Legg inn konkurranse';
    $('#cdel').hidden = !id;
    card.hidden = false;
    card.scrollIntoView({ block: 'start' });
    fm.elements.cname.focus();
  }
  if (owner) {
    const fm = $('#cform');
    $('#cadd').onclick = () => openForm(null);
    $('#ccancel').onclick = () => { $('#cformcard').hidden = true; };
    fm.elements.start.onchange = (e) => { const en = fm.elements.end; if (!en.value || en.value < e.target.value) en.value = e.target.value; };
    fm.onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(fm));
      const pm = /^\s*(-?\d+(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)\s*$/.exec(d.pos || '');
      if (d.pos && d.pos.trim() && !pm) { toast('Posisjonen skrives som breddegrad, lengdegrad, for eksempel 61.5, 9.1'); return; }
      const body = { name: d.cname, start: d.start, end: d.end, place: d.place, country: d.country || null, kind: d.kind, category: d.category || null, url: d.url,
        lat: pm ? +pm[1].replace(',', '.') : null, lon: pm ? +pm[2].replace(',', '.') : null };
      try { await (editing ? Store.comps.update(editing, body) : Store.comps.add(body)); toast(editing ? 'Konkurransen er endret' : 'Konkurransen er lagt inn'); if (!stale()) pageComps(); }
      catch (x) { toast(x.message); }
    };
    $('#cdel').onclick = async () => {
      if (!editing || !confirm('Slette konkurransen?')) return;
      try { await Store.comps.remove(editing); toast('Konkurransen er slettet'); if (!stale()) pageComps(); } catch (x) { toast(x.message); }
    };
  }
  draw();
}

// Startstedsregisteret fra kilden (felles for alle), hentet én gang mens appen er åpen
let flRegister = null;
const flRegisterAll = () => (flRegister ||= Store.flSites.all().then(({ sites }) => sites.map(([key, startId, countryId, name, lat, lon, ele, display]) => ({ key, startId, countryId, name, display: display || name, lat, lon, ele })))
  .catch((e) => { flRegister = null; throw e; }));
// Et startsted fra registeret (id fl:<startId>) har egen side i Flylogg (#/flysted/fl-<startId>)
const regHref = (r) => { const m = /^fl:(\d{1,9})$/.exec(r.id || ''); return m ? '#/flysted/fl-' + m[1] + '?fane=info' : ''; };
// Tabellen på Flysteder viser høyst så mange rader; kartet viser alle
const SITES_TABLE_MAX = 400;

async function pageSites() {
  const stale = pageToken();
  loadSites();
  const all = await myFlights();
  if (stale()) return;
  const custom = Store.LS.get('sites', []);
  const myRows = SITE_IDS.map((id) => {
    const l = all.filter((f) => f.siteId === id); const m = siteMain(id);
    return { id, m, n: l.length, sec: l.reduce((s, f) => s + (f.duration || 0), 0), last: l.map((f) => f.date).sort().pop() };
  }).filter((r) => !r.m.custom || r.n);
  let rows = myRows;
  // Hvem flystedene gjelder: meg, en klubb eller en pilot (fra adressen, ?klubb= eller ?pilot=)
  const hp = new URLSearchParams(location.hash.split('?')[1] || '');
  const who0 = /^fl-\d+$/.test(hp.get('pilot') || '') ? 'p:' + hp.get('pilot') : /^\d+$/.test(hp.get('klubb') || '') ? 'c:' + hp.get('klubb') : 'meg';
  // Startstedene til klubbpilotene: samme flysted som et kjent startsted innen 400 m, ellers en egen rad fra kilden
  async function otherRows(who) {
    const stats = await Store.ext.siteStats(who === 'alle' ? {} : who.startsWith('c:') ? { club: who.slice(2) } : { pilot: who.slice(2) });
    const by = new Map(SITE_IDS.map((id) => [id, { id, m: siteMain(id), n: 0, sec: 0, last: '', pilots: 0, starts: 0 }]));
    const nopos = [];
    for (const st of stats) {
      if (st.lat == null) { nopos.push(st); continue; }
      const near = nearest(LAUNCHES, { lat: st.lat, lon: st.lon }, 400);
      const id = near ? near.site : 'fl:' + st.startId;
      if (!by.has(id)) by.set(id, { id, n: 0, sec: 0, last: '', pilots: 0, starts: 0, fl: true,
        m: { siteName: st.name || `startsted ${st.startId}`, lat: st.lat, lon: st.lon, url: st.url, fl: true, fromTracks: st.fromTracks, country: flCountry(st.countryId) } });
      const r = by.get(id);
      r.n += st.starts; r.sec += st.sec; r.pilots += st.pilots; if ((st.last || '') > r.last) r.last = st.last;
    }
    return { rows: [...by.values()].filter((r) => !r.m.custom || r.n), nopos };
  }
  let nopos = [];
  // Under «Alle» kommer startstedene fra registeret som ikke er innen 400 m av et flysted over (rutenett på ca. 1 km)
  let reg = [], regState = '';
  const grid = new Map(), cell = (lat, lon) => `${Math.floor(lat * 100)},${Math.floor(lon * 50)}`;
  LAUNCHES.forEach((x) => { if (x.lat == null) return; const k = cell(x.lat, x.lon); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(x); });
  const nearKnown = (p) => { const a = Math.floor(p.lat * 100), b = Math.floor(p.lon * 50);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const x of grid.get(`${a + i},${b + j}`) || []) if (Analysis.dist(p, x) <= 400) return true;
    return false; };
  async function loadRegister() {
    if (regState) return;
    regState = 'loading';
    const p = $('#sprog'); p.hidden = false; p.textContent = `Henter startstedene fra ${EXT_NAME} …`;
    try {
      const all = await flRegisterAll();
      if (!alive) return;
      reg = all.filter((x) => !nearKnown(x)).map((x) => ({ id: 'fl:' + (x.startId || x.key), n: 0, sec: 0, last: '', pilots: 0, fl: true, reg: true,
        m: { siteName: x.display, sourceName: x.name, lat: x.lat, lon: x.lon, ele: x.ele, fl: true, country: flCountry(x.countryId),
          url: x.startId ? flStartUrl(x.startId, x.countryId) : null } }));
      regState = 'done'; p.hidden = true;
    } catch (e) {
      // Feilen står til brukeren prøver igjen, så den ikke byttes ut med «Henter …» ved neste tegning
      regState = 'failed';
      if (!alive) return;
      const again = document.createElement('button');
      again.type = 'button'; again.className = 'btn sm'; again.textContent = 'Prøv igjen';
      again.onclick = () => { regState = ''; loadRegister(); };
      p.replaceChildren(`Startstedene fra ${window.Src.label('ext', 'kilden')} kunne ikke hentes: ${e.message} `, again);
      return;
    }
    fillCountries(); render();
  }
  // Radene som vises: flystedene over, og under «Alle» også resten av registeret
  const base = () => {
    if (state.mode !== 'alle' || !reg.length) return rows;
    const ids = new Set(rows.map((r) => r.id));
    return [...rows, ...reg.filter((r) => !ids.has(r.id))];
  };
  const regionFor = (r) => (r.fl ? { country: r.m.country, county: `Fra ${EXT_NAME}` } : regionOf(r.id));
  const srcBadge = (m) => (m.fl ? `<span class="badge" title="${m.fromTracks ? 'Posisjonen er regnet ut fra sporene' : `Startsted fra ${EXT_NAME}`}">${EXT_NAME}${m.fromTracks ? ' · fra spor' : ''}</span>` : m.custom ? `<span class="badge src-${srcClass(m)}">${esc(m.source || 'eget')}</span>${windText(m.wind)}` : `<span class="badge src-reg">${esc(window.Src.get('register.short') || 'register')}</span>`);
  const ownN = rows.filter((r) => r.m.custom).length;
  const state = { mode: who0 === 'meg' ? 'alle' : 'mine', country: '', q: '', who: who0, dirs: new Set(), cat: '', lvl: '', now: false };
  // «Kan det passe nå?» per sted fra Været (bare lagret varsel), hentet første gang filteret slås på. NOW_TXT: merket i lista.
  let NOW = null, nowState = '';
  const NOW_TXT = { yes: ['Kan passe nå', 'fit-yes'], maybe: ['Usikkert nå', 'fit-maybe'], no: ['Passer ikke nå', 'fit-no'], dark: ['Ikke flytid nå', 'fit-dark'] };
  // Filtrene som på flystedssiden: vindretning, kategori og nivå, fra teksten om hvert sted (GET /api/sitetext/list).
  // Egne steder har retningene fra appen de kom fra. Steder uten opplysningen er borte når filteret er på.
  let SUM = {};
  const factsOf = (r) => {
    const x = SUM[r.id];
    if (x) return x;
    const w = r.m.wind ? Object.fromEntries(WIND_DIRS.filter((k) => r.m.wind[k] > 0).map((k) => [k, 'p'])) : {};
    return { dirs: w, cats: [], level: null, hazards: 0, walk: null };
  };
  const filtered = () => state.dirs.size || state.cat || state.lvl || state.now;
  const passes = (r) => {
    const f = factsOf(r);
    if (state.dirs.size && ![...state.dirs].some((d) => f.dirs[d])) return false;
    if (state.cat && !f.cats.includes(state.cat)) return false;
    if (state.lvl && !(f.level && f.level <= state.lvl)) return false;
    if (state.now && NOW && NOW[r.id]?.now !== 'yes') return false;
    return true;
  };
  // Kort linje under navnet: retningene (hovedretning sterk, mulig dempet), nivå, gangtid og antall farer
  const factsLine = (r) => {
    const f = factsOf(r), main = WIND_DIRS.filter((d) => f.dirs[d] === 'p'), maybe = WIND_DIRS.filter((d) => f.dirs[d] === 'm');
    const nw = NOW?.[r.id] && NOW_TXT[NOW[r.id].now];
    const bits = [
      nw ? `<span class="fit-chip ${nw[1]}">${esc(nw[0])}</span>` : '',
      main.length || maybe.length ? `<span class="site-dirs" title="Retninger stedet passer for">${main.map((d) => `<b>${WIND_NO[d]}</b>`).join(' ')}${maybe.length ? ` <span class="muted">${maybe.map((d) => WIND_NO[d]).join(' ')}</span>` : ''}</span>` : '',
      f.level ? `<span class="badge" title="Anbefalt nivå">${esc(f.level)}</span>` : '',
      f.walk?.min ? `<span class="muted small" title="Korteste gangrute til start">${esc(String(f.walk.min))} min gange</span>` : '',
      f.hazards ? `<span class="muted small" title="Ting å være klar over før du starter">⚠ ${esc(nOf(f.hazards, 'fare', 'farer'))}</span>` : '',
    ].filter(Boolean);
    return bits.length ? `<div class="site-facts">${bits.join(' ')}</div>` : '';
  };
  view.innerHTML = `${pageTabs('steder', 'flysteder')}
    <header class="page-head"><div><h1>Flysteder</h1><div class="muted">${SITE_IDS.length - custom.length} startsteder fra klubben · ${ownN} egne</div></div>
      <a class="btn" href="#/tarn" title="Hvem du ringer før du flyr i kontrollert luftrom">Tårn og AFIS</a><a class="btn" href="#/startsteder">Bygg opp startsteder</a>${Store.me?.owner ? '<a class="btn" href="#/stedsnavn">Stedsnavn</a>' : ''}
      <select id="swho" aria-label="Hvem" hidden><option value="meg">Meg</option></select>
      <div class="seg" id="sf" role="group" aria-label="Vis"><button data-sf="alle">Alle</button><button data-sf="mine">Der jeg har fløyet</button><button data-sf="egne">Egne steder</button></div></header>
    <div class="grid2 sites">
      <section class="card flush"><div id="smap" class="smap"></div></section>
      <section class="card flush"><div class="card-head pad"><input type="search" id="sq" placeholder="Søk etter flysted" aria-label="Søk etter flysted" class="grow">
        <select id="sc" aria-label="Land"><option value="">Alle land</option></select></div>
        <div class="site-filter pad" id="sfil">
          <div class="seg" id="sdir" role="group" aria-label="Vindretning">${WIND_DIRS.map((d) => `<button type="button" data-dir="${d}" aria-pressed="false" title="Steder som passer i vind fra ${WIND_NO[d]}">${WIND_NO[d]}</button>`).join('')}</div>
          <select id="scat" aria-label="Kategori"><option value="">Alle kategorier</option><option value="PG">PG</option><option value="SPG">SPG</option><option value="PPG">PPG</option><option value="HG">Hang</option><option value="VINSJ">Vinsj</option></select>
          <select id="slvl" aria-label="Mitt nivå"><option value="">Alle nivåer</option><option value="PP2">PP2</option><option value="PP3">PP3 og lavere</option><option value="PP4">PP4 og lavere</option><option value="PP5">PP5 og lavere</option></select>
          <label class="small site-now"><input type="checkbox" id="snow"> Bare steder som kan passe nå</label>
          <button type="button" class="link small" id="sreset" hidden>Nullstill filtre</button>
        </div>
        <p class="muted small pad" id="sfilnote" hidden></p>
        <div class="muted small pad" id="sprog" hidden></div>
        <div class="scroll tall" id="srows"></div></section></div>
    ${creditsHtml()}`;
  const map = L.map('smap');
  const layer = L.layerGroup().addTo(map), regCanvas = L.canvas({ padding: 0.3 });
  let alive = true;
  cleanup.push(() => { alive = false; map.remove(); });
  // Termikkart: all termikk fra turene du kan se (dine og delte), farget etter snittstig
  const thermalsLayer = L.layerGroup({ pane: 'markerPane' });
  const thList = (await Store.allFlights()).flatMap((f) => (f.stats?.th || []).map(([lat, lon, avg, gain, top]) => ({ lat, lon, avg, gain, top, f })));
  const canvas = L.canvas({ padding: 0.3 });
  thList.sort((a, b) => a.avg - b.avg).forEach((t) => {
    const m = thermalMarker(t, ` · ${fmtDate(t.f.date)}${isMine(t.f) ? '' : ' · ' + esc(t.f.pilot?.name || '')}`); m.options.renderer = canvas;
    m.on('click', (e) => openHref('#/tur/' + t.f.id, e)); m.addTo(thermalsLayer);
  });
  const tlegend = climbLegend(`Termikk fra ${num(new Set(thList.map((t) => t.f.id)).size)} turer`);
  standardLayers(map, { overlays: { [`Termikk (${num(thList.length)})`]: thermalsLayer, Flysteder: layer } });
  map.on('overlayadd', (e) => { if (e.layer === thermalsLayer) { tlegend.addTo(map); layer.eachLayer((m) => m.bringToFront && m.bringToFront()); } });
  map.on('overlayremove', (e) => { if (e.layer === thermalsLayer) tlegend.remove(); });
  mapFullscreen($('#smap'), map, $('.sites .card'));

  const countries = () => {
    const c = new Map();
    base().forEach((r) => { const k = regionFor(r)?.country || 'Ukjent land'; c.set(k, (c.get(k) || 0) + 1); });
    return [...c.entries()].sort((a, b) => (a[0] === 'Norge' ? -1 : b[0] === 'Norge' ? 1 : a[0] === 'Ukjent land' ? 1 : b[0] === 'Ukjent land' ? -1 : a[0].localeCompare(b[0], 'nb')));
  };
  const fillCountries = () => {
    $('#sc').replaceChildren(new Option('Alle land', ''), ...countries().map(([k, n]) => new Option(`${k} (${n})`, k)));
    $('#sc').value = state.country;
  };
  let fitted = false;
  function render() {
    const q = state.q.trim().toLowerCase();
    if (state.mode === 'alle') loadRegister();
    const list = base().filter((r) => (state.mode === 'mine' ? r.n : state.mode === 'egne' ? r.m.custom : true))
      .filter((r) => !state.country || (regionFor(r)?.country || 'Ukjent land') === state.country)
      .filter((r) => !q || [r.m.siteName, r.m.sourceName, regionFor(r)?.muni, regionFor(r)?.county].some((x) => x && x.toLowerCase().includes(q)))
      .filter((r) => !filtered() || passes(r));
    $('#sreset').hidden = !filtered();
    const fn = $('#sfilnote');
    fn.hidden = !filtered();
    if (filtered()) fn.textContent = `${nOf(list.length, 'flysted passer', 'flysteder passer')} filtrene. Steder uten retninger, kategori eller nivå er ikke med.${state.now ? ` ${nowState || 'Kan det passe nå: fra varselet i Været med samme regel som Flyvær, ikke vind i høyden, byger eller turbulens.'}` : ''} En grov rettesnor: hver pilot vurderer forholdene selv.`;
    // Land › fylke, så flystedene etter antall turer og navn
    const groups = new Map();
    for (const r of list) {
      const g = regionFor(r), k = `${g?.country || 'Ukjent land'}\u0000${g?.county || ''}`;
      if (!groups.has(k)) groups.set(k, { country: g?.country || 'Ukjent land', county: g?.county || '', l: [] });
      groups.get(k).l.push(r);
    }
    const order = new Map(countries().map(([k], i) => [k, i]));
    const gs = [...groups.values()].sort((a, b) => (order.get(a.country) - order.get(b.country)) || (!a.county) - (!b.county) || a.county.localeCompare(b.county, 'nb'));
    let lastCountry = null;
    const others = state.who !== 'meg', cols = others ? 6 : 5;
    press($$('#sf button'), (x) => x.dataset.sf === state.mode);
    $('#sf [data-sf="mine"]').textContent = others ? 'Der det er fløyet' : 'Der jeg har fløyet';
    // Hele tabellen tegnes på en gang: rader alene (<tr>) tåler ikke rensingen av HTML
    let room = SITES_TABLE_MAX;
    $('#srows').innerHTML = `<table class="tbl sites-tbl rows"><thead><tr><th>Flysted</th><th class="r">Høyde</th><th class="r">${others ? 'Starter' : 'Turer'}</th>${others ? '<th class="r">Piloter</th>' : ''}<th class="r">Timer</th><th>Sist</th></tr></thead><tbody>` + gs.map((g) => {
      if (room <= 0) return '';
      g.l.sort((a, b) => b.n - a.n || a.m.siteName.localeCompare(b.m.siteName, 'nb'));
      const shown = g.l.slice(0, room); room -= shown.length;
      const head = (g.country !== lastCountry && !state.country ? `<tr class="grp-country"><th colspan="${cols}">${esc(g.country)}</th></tr>` : '') +
        `<tr class="grp-county"><th colspan="${cols}">${esc(g.county || (g.country === 'Ukjent land' ? 'Ikke slått opp ennå' : 'Uten fylke'))} <span class="muted">${g.l.length}</span></th></tr>`;
      lastCountry = g.country;
      return head + shown.map((r) => `<tr><td data-m="a" data-go>${!r.fl ? `<a href="#/flysted/${encodeURIComponent(r.id)}?fane=info">${esc(r.m.siteName)}</a>` : regHref(r) ? `<a href="${regHref(r)}">${esc(r.m.siteName)}</a>` : esc(r.m.siteName)}${r.fl && r.m.url ? ` <a class="muted small" href="${esc(r.m.url)}" target="_blank" rel="noopener" title="Åpne kilden">↗</a>` : ''}
        <div class="site-meta">${regionFor(r)?.muni ? `<span class="muted small">${esc(regionFor(r).muni)}</span> ` : ''}${srcBadge(r.m)}${r.m.custom && r.m.mapName && r.m.mapName !== r.m.siteName ? ` <span class="muted small">OSM: ${esc(r.m.mapName)}</span>` : ''}${r.m.custom ? ` <button class="link small" data-ren="${r.id}">Gi nytt navn</button>` : ''}</div>${factsLine(r)}</td>
        <td class="r">${r.m.ele != null ? num(r.m.ele) + ' m' : '–'}</td><td class="r" data-m="b" data-u="${others ? (r.n === 1 ? 'start' : 'starter') : r.n === 1 ? 'tur' : 'turer'}">${r.n || ''}</td>${others ? `<td class="r" data-u="${r.pilots === 1 ? 'pilot' : 'piloter'}">${r.pilots || ''}</td>` : ''}<td class="r" data-u="timer">${r.n ? hours(r.sec) : ''}</td><td class="nowrap" data-l="Sist">${r.last ? fmtDate(r.last) : ''}</td></tr>`).join('');
    }).join('') + (gs.length ? '' : `<tr><td colspan="${cols}" class="muted">Ingen flysteder.</td></tr>`) + '</tbody></table>'
      + (list.length > SITES_TABLE_MAX ? `<p class="muted small pad" id="smore">Lista viser ${num(SITES_TABLE_MAX)} av ${num(list.length)} flysteder. Søk eller velg et land for å se resten. Kartet viser alle.</p>` : '')
      + (others && nopos.length ? `<p class="muted small pad">Uten posisjon (${num(nopos.length)}): ${nopos.sort((a, b) => b.starts - a.starts).slice(0, 60).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name || x.startId)}</a> ${num(x.starts)}`).join(' · ')}${nopos.length > 60 ? ' …' : ''}. Se <a href="#/klubbpiloter/avvik">Avvik</a>.</p>` : '');
    layer.clearLayers();
    list.forEach((r) => L.circleMarker([r.m.lat, r.m.lon], r.reg ? { renderer: regCanvas, radius: 4, color: '#12354A', weight: 1, fillColor: '#fff', fillOpacity: 0.8 } : { radius: 5 + Math.min(10, Math.sqrt(r.n) * 2), color: r.m.custom ? '#F28B3D' : '#12354A', weight: r.m.custom ? 2.5 : 1.5, fillColor: r.n ? '#C8F238' : '#fff', fillOpacity: 0.9 })
      .bindTooltip(r.reg ? `${esc(r.m.siteName)} (${EXT_NAME})` : `${esc(r.m.siteName)}${r.m.custom ? ' (eget)' : r.fl ? ` (${EXT_NAME})` : ''}: ${r.n} ${others ? `${r.n === 1 ? 'start' : 'starter'}, ${nOf(r.pilots, 'pilot', 'piloter')}` : r.n === 1 ? 'tur' : 'turer'}`).on('click', () => { if (!r.fl) location.hash = '#/flysted/' + encodeURIComponent(r.id) + '?fane=info'; else if (regHref(r)) location.hash = regHref(r); else if (r.m.url) window.open(r.m.url, '_blank', 'noopener'); }).addTo(layer));
    // Kartet tilpasses flystedene over (ikke hele verden), med mindre det er søkt eller valgt land
    const fit = state.country || q ? list : list.filter((r) => !r.reg);
    if (fit.length && (!fitted || state.country || q || state.mode !== 'alle')) { map.fitBounds(L.latLngBounds(fit.map((r) => [r.m.lat, r.m.lon])), { padding: [20, 20], maxZoom: 11 }); fitted = true; }
    $$('#srows [data-ren]').forEach((b) => b.onclick = async () => {
      const ss = Store.LS.get('sites', []); const x = ss.find((y) => y.site === b.dataset.ren); if (!x) return;
      const name = prompt('Nytt navn på flystedet', x.siteName); if (!name || !name.trim()) return;
      x.siteName = name.trim(); Store.LS.set('sites', ss);
      for (const f of (await Store.allFlights()).filter((f) => f.siteId === x.site)) { f.launchName = x.siteName; await Store.putFlight(f); }
      pageSites();
    });
  }
  $$('#sf [data-sf]').forEach((b) => b.onclick = () => { state.mode = b.dataset.sf; fillCountries(); render(); });
  $$('#sdir [data-dir]').forEach((b) => b.onclick = () => {
    const d = b.dataset.dir; if (state.dirs.has(d)) state.dirs.delete(d); else state.dirs.add(d);
    press($$('#sdir button'), (x) => state.dirs.has(x.dataset.dir)); render();
  });
  $('#scat').onchange = (e) => { state.cat = e.target.value; render(); };
  $('#slvl').onchange = (e) => { state.lvl = e.target.value; render(); };
  $('#sreset').onclick = () => { state.dirs.clear(); state.cat = ''; state.lvl = ''; state.now = false; $('#snow').checked = false; $('#scat').value = ''; $('#slvl').value = ''; press($$('#sdir button'), () => false); render(); };
  // Svaret hentes for flystedene i registeret (Været kjenner dem), høyst 100, første gang filteret slås på
  const loadNow = async () => {
    if (NOW) return;
    nowState = 'Henter varselet …'; render();
    const ids = SITE_IDS.filter((id) => !siteMain(id)?.custom && /^[a-z0-9-]{1,64}$/.test(id)).slice(0, 100);
    try {
      const r = ids.length ? await Store.sitesNow(ids) : { sites: {} };
      if (!alive) return;
      NOW = r.down ? {} : r.sites || {};
      nowState = r.down ? 'Været svarer ikke nå, så filteret viser ingen steder.' : '';
    } catch (e) { if (!alive) return; NOW = {}; nowState = 'Varselet kunne ikke hentes: ' + e.message; }
    render();
  };
  $('#snow').onchange = (e) => { state.now = e.target.checked; if (state.now) loadNow(); render(); };
  Store.siteSummaries().then((r) => { if (!alive) return; SUM = r?.sites || {}; render(); }).catch(() => {});
  // Velg hvem: meg, alle klubbpiloter, én klubb eller én pilot. Bare når det finnes klubbpiloter (bare for eieren).
  async function setWho(who) {
    state.who = who; fitted = false;
    if (who === 'meg') { rows = myRows; nopos = []; }
    else {
      const p = $('#sprog'); p.hidden = false; p.textContent = 'Henter flystedene …';
      try { ({ rows, nopos } = await otherRows(who)); } catch (e) { p.textContent = e.message; return; }
      if (!alive) return;
      p.hidden = true;
    }
    const u = who === 'meg' ? '#/flysteder' : who === 'alle' ? '#/flysteder?alle=1' : who.startsWith('c:') ? '#/flysteder?klubb=' + who.slice(2) : '#/flysteder?pilot=' + who.slice(2);
    if (location.hash !== u) history.replaceState(null, '', u);
    fillCountries(); render();
  }
  Promise.all([Store.ext.clubs().catch(() => []), Store.ext.pilots('').catch(() => ({ pilots: [] }))]).then(([clubs, { pilots }]) => {
    if (!alive) return;
    const cl = clubs.filter((c) => c.pilots > 0), pl = (pilots || []).filter((x) => !x.merged).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
    if (!cl.length && !pl.length) return;
    const sel = $('#swho');
    sel.innerHTML = `<option value="meg">Meg</option><option value="alle">Alle klubbpiloter</option>
      ${cl.length ? `<optgroup label="Klubb">${cl.map((c) => `<option value="c:${esc(c.id)}">${esc(c.short)} · ${esc(c.name)}</option>`).join('')}</optgroup>` : ''}
      ${pl.length ? `<optgroup label="Pilot">${pl.map((x) => `<option value="p:${esc(x.id)}">${esc(x.name)}</option>`).join('')}</optgroup>` : ''}`;
    sel.value = state.who; if (sel.value !== state.who) sel.value = 'meg';
    sel.hidden = false;
    sel.onchange = () => { state.mode = sel.value === 'meg' ? 'alle' : 'mine'; setWho(sel.value); };
  });
  if (hp.get('alle') === '1') state.who = 'alle';
  $('#sc').onchange = (e) => { state.country = e.target.value; render(); };
  $('#sq').oninput = (e) => { state.q = e.target.value; render(); };
  fillCountries();
  if (state.who !== 'meg') setWho(state.who); else render();
  // Steder uten land og fylke slås opp i bakgrunnen, og lista tegnes på nytt når de er klare
  const missing = myRows.filter((r) => !regionOf(r.id)).map((r) => r.id);
  if (missing.length) {
    const p = $('#sprog'); p.hidden = false; p.textContent = `Slår opp land og fylke for ${missing.length} flysteder …`;
    lookupRegions(missing, { progress: (i, n) => { p.textContent = `Slår opp land og fylke … ${i} av ${n}`; }, done: () => { p.hidden = true; fillCountries(); render(); } });
  }
}

// Ett flysted: alle turer derfra (dine og de du kan se), med kart og tall

export { pageComps, pageSites };
