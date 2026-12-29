// Flylogg: appkoblingen og turer som deles til Flylogg.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { appState } from './state.js';
import { $, $$, esc, fmtClock, fmtDate, fmtDur, kpi, num, toast, view } from './base.js';
import { siteMain, siteName } from './sites.js';
import { APP_NAME, EXT_NAME } from './links.js';
import { pageToken, route } from './router.js';
import { cbx, isMine, osloDate } from './common.js';

// ---------- appen ----------
const WIND_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const WIND_NO = { N: 'N', NE: 'NØ', E: 'Ø', SE: 'SØ', S: 'S', SW: 'SV', W: 'V', NW: 'NV' };
const windText = (w) => { if (!w) return ''; const d = WIND_DIRS.filter((k) => w[k] > 0); return d.length ? ` <span class="muted small" title="Vindretninger fra ${APP_NAME}">vind ${d.map((k) => WIND_NO[k]).join(', ')}</span>` : ''; };
async function pgApi(path, opts = {}) {
  const r = await fetch('api/app' + path, { credentials: 'same-origin', ...opts, headers: { 'X-Flylogg': '1', ...(opts.headers || {}) } });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.error || 'Feil ' + r.status), { status: r.status }); }
  return r;
}
// Kobler turer i appkoblingen til turene i loggen: starttid innen 5 min, ellers samme dag, start innen 1,5 km og lik flytid
function matchPg(own, pgl) {
  const used = new Set(), pairs = [];
  const ts = (p) => Date.parse(p.start_time);
  const cand = own.filter((f) => f.date);
  for (const p of [...pgl].sort((a, b) => ts(a) - ts(b))) {
    const t = ts(p);
    let best = null, bd = Infinity;
    for (const f of cand) {
      if (used.has(f.id)) continue;
      if (f.start) {
        // Starttid innen 5 min, eller avgangen vår ligger inne i opptaket hos appen (som kan starte før avgang)
        const end = Date.parse(p.end_time) || t + (p.duration_sec || 0) * 1000;
        const d = Math.abs(f.start - t), inside = f.start >= t - 60000 && f.start <= end;
        const score = d < 300000 ? d : inside ? 300000 + d : Infinity;
        if (score < bd) { best = f; bd = score; }
        continue;
      }
      const sameDay = f.date === osloDate(t);
      const site = siteMain(f.siteId);
      const near = site && p.launch_lat != null ? Analysis.dist(site, { lat: p.launch_lat, lon: p.launch_lng }) < 1500 : true;
      const dur = f.duration && p.duration_sec ? Math.abs(f.duration - p.duration_sec) / Math.max(f.duration, p.duration_sec) : 1;
      if (sameDay && near && dur < 0.25 && 600000 + dur * 1e6 < bd) { best = f; bd = 600000 + dur * 1e6; }
    }
    if (best) { used.add(best.id); pairs.push({ f: best, p }); }
  }
  // Turer appen har to ganger (f.eks. tatt opp i appen og importert fra kilden): samme tidsrom som en tur som alt er koblet
  const dupOf = (p) => { const t = ts(p), end = Date.parse(p.end_time) || t + (p.duration_sec || 0) * 1000; return pairs.find((x) => x.f.start && (Math.abs(x.f.start - t) < 300000 || (x.f.start >= t - 60000 && x.f.start <= end)))?.f || null; };
  const onlyPg = pgl.filter((p) => !pairs.some((x) => x.p === p));
  onlyPg.forEach((p) => { p.dupOf = dupOf(p); });
  return { pairs, onlyPg, onlyOwn: own.filter((f) => !used.has(f.id)) };
}
const pgSummary = (p) => ({ id: p.id, start: p.start_time, dur: p.duration_sec, dist: p.total_distance, maxAlt: p.max_altitude, gain: p.max_altitude_gain, launchAlt: p.launch_alt,
  climb: p.max_climb, sink: p.max_sink, speed: p.max_speed, xcKm: p.xc_distance_m != null ? p.xc_distance_m / 1000 : null, xcPts: p.xc_score, xcType: p.xc_type, site: p.takeoff_site_name, glider: p.glider_type, imported: p.source_platform, synced: Date.now() });

function pgCompareCard(f, an) {
  const p = f.appRef; if (!p) return '';
  const XT = { free: 'fri flyging', free_flight: 'fri flyging', flat: 'flat trekant', flat_triangle: 'flat trekant', fai: 'FAI-trekant', fai_triangle: 'FAI-trekant', triangle: 'trekant', out_and_return: 'ut og hjem' };
  const row = (label, ours, theirs, fmt, unit = '') => {
    const d = ours != null && theirs != null ? ours - theirs : null;
    return `<tr><td>${label}</td><td class="r">${ours != null ? fmt(ours) + unit : '–'}</td><td class="r">${theirs != null ? fmt(theirs) + unit : '–'}</td><td class="r muted">${d != null && Math.abs(d) > 1e-6 ? (d > 0 ? '+' : '−') + fmt(Math.abs(d)) + unit : ''}</td></tr>`;
  };
  const sc = an.score?.best;
  return `<section class="card flush"><div class="card-head"><h2>Samme tur hos ${APP_NAME}</h2><span class="sp"></span><span class="muted small">hentet ${fmtDate(new Date(p.synced).toISOString().slice(0, 10))}${p.imported ? ` · importert dit fra ${esc(p.imported)}` : ''}</span></div>
    <table class="tbl"><thead><tr><th></th><th class="r">Flyloggen</th><th class="r">${APP_NAME}</th><th class="r">Forskjell</th></tr></thead><tbody>
    ${row('Flytid', f.duration, p.dur, (v) => fmtDur(v))}
    ${row('Sporlengde', an.trackLength, p.dist, (v) => num(v / 1000, 1), ' km')}
    ${row('Maks høyde', an.maxAlt, p.maxAlt, (v) => num(v), ' moh')}
    ${row('Høyde over start', an.maxAboveTakeoff, p.gain, (v) => num(v), ' m')}
    ${row('Beste stig (30–60 s)', an.maxClimb60, p.climb, (v) => num(v, 1), ' m/s')}
    ${row('XC-distanse', sc ? sc.km : null, p.xcKm, (v) => num(v, 1), ' km')}
    ${row('XC-poeng', sc ? sc.points : null, p.xcPts, (v) => num(v, 1), ' p')}
    </tbody></table>
    <p class="muted small pad2">${sc && p.xcType ? `Flyloggen: ${esc(sc.type)}. appRef: ${esc(XT[p.xcType] || p.xcType)}. ` : ''}Forskjeller kommer av høydekilde (GPS eller baro), hvor start og landing settes, og glatting. ${APP_NAME} bruker 30 s snitt for stig, vi 60 s.</p></section>`;
}

// Svar fra appkoblingen (src/applink.js), som tekst
const PG_ERRORS = {
  'annen-nettleser': 'Den ble startet i en annen nettleser eller av en annen bruker. Start koblingen på nytt her.',
  'utløpt': 'Det tok for lang tid. Start koblingen på nytt.',
  'ukjent-forespørsel': 'Forespørselen er ukjent eller allerede brukt. Start koblingen på nytt.',
  'mangler-kode': `${APP_NAME} sendte ikke noe svar. Start koblingen på nytt.`,
  access_denied: `Du avslo tilgangen hos ${APP_NAME}.`,
};
async function pageApp() {
  const stale = pageToken();
  const q = new URLSearchParams((location.hash.split('?')[1]) || '');
  let st = { connected: false };
  try { st = await (await pgApi('/status')).json(); } catch (e) { toast(e.message); }
  if (stale()) return;
  view.innerHTML = `
    <header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger i Flylogg</a> › ${APP_NAME}</h1></header>
    ${q.get('ok') ? `<div class="alert ok">Koblet til ${APP_NAME}.</div>` : q.get('feil') ? `<div class="alert">Koblingen ble ikke laget. ${esc(PG_ERRORS[q.get('feil')] || `(${q.get('feil')})`)}</div>` : ''}
    <section class="card">
      <h2>Kobling</h2>
      ${st.connected ? `<p>Koblet til <b>${st.name ? esc(st.name) : APP_NAME}</b>. Tilgangen varer til ${fmtDate(new Date(st.expiresAt).toISOString().slice(0, 10))}${st.scope ? ` (${esc(st.scope)})` : ''}.</p>
        <p><button class="btn primary" id="pgsync">Hent turene fra ${APP_NAME}</button> <button class="btn" id="pgdis">Koble fra</button></p>`
      : `<p>Koble flyloggen til ${APP_NAME} for å hente turene dine derfra og sammenligne tallene. Du logger inn hos ${APP_NAME} og godkjenner lesetilgang.</p>
        <p><a class="btn primary" href="api/app/connect">Koble til ${APP_NAME}</a></p>`}
      <p class="muted small">Tilgangen er bare lesing (flights:read, world:read). Tokenet lagres kryptert på serveren og sendes aldri til nettleseren. «Koble fra» trekker det tilbake hos ${APP_NAME}.
        Startsteder og luftrom fra ${APP_NAME} brukes uansett, uten kobling.</p>
    </section>
    <div id="pgres"></div>`;
  if (!st.connected) return;
  $('#pgdis').onclick = async () => { if (!confirm(`Koble fra ${APP_NAME}? Tokenet trekkes tilbake og slettes.`)) return; await pgApi('/disconnect', { method: 'POST' }); location.hash = '#/app'; route(); };
  $('#pgsync').onclick = async () => {
    const res = $('#pgres');
    res.innerHTML = `<section class="card"><p class="muted">Henter turene fra ${APP_NAME} …</p></section>`;
    let pgl;
    try { pgl = (await (await pgApi('/flights')).json()).flights; } catch (e) { res.innerHTML = `<div class="alert">${esc(e.message)}</div>`; return; }
    // appen lagrer også gåturer, bilturer og ukjent aktivitet. Ta bare med flyturer: merket «fly», eller importert fra kilden.
    const all = pgl;
    pgl = all.filter((p) => (p.activity_type === 'fly' || p.source_platform === window.Src.get('app.extPlatform')) && /paraglide|speedfly|hangglide|tandem/.test(p.equipment_kind || ''));
    const own = (await Store.allFlights()).filter((f) => isMine(f));
    const m = matchPg(own, pgl);
    // Lagre koblingen og tallene fra appen på turene som har endret seg
    const changed = m.pairs.filter(({ f, p }) => !f.appRef || f.appRef.id !== p.id || f.appRef.dur !== p.duration_sec || f.appRef.xcPts !== p.xc_score);
    let n = 0;
    res.innerHTML = `<section class="card"><p class="muted">Kobler ${changed.length} turer …</p></section>`;
    await Promise.all(Array.from({ length: 6 }, async () => { while (changed.length) { const { f, p } = changed.pop(); f.appRef = pgSummary(p); await Store.putFlight(f); n++; } }));
    const noDate = (p) => !p.start_time || p.start_time < '1971';
    const sel = new Set(m.onlyPg.filter((p) => p.track_point_count > 0 && !noDate(p) && !p.dupOf).map((p) => p.id));
    const draw = () => {
      res.innerHTML = `
        <div class="kpis">
          ${kpi(`Flyturer hos ${APP_NAME}`, num(pgl.length), all.length > pgl.length ? `${all.length - pgl.length} andre aktiviteter er utelatt` : '')}
          ${kpi('Koblet til turer her', num(m.pairs.length), `${n} oppdatert nå`)}
          ${kpi(`Bare hos ${APP_NAME}`, num(m.onlyPg.length), `${m.onlyPg.filter((p) => p.track_point_count > 0).length} med spor`)}
          ${kpi('Bare her', num(m.onlyOwn.length), 'egne turer uten treff')}
        </div>
        ${m.onlyPg.length ? `<section class="card flush"><div class="card-head"><h2>Bare hos ${APP_NAME}</h2><span class="sp"></span><button class="btn primary sm" id="pgimp">Importer ${sel.size} valgte</button></div>
          <div class="hscroll"><table class="tbl"><thead><tr><th></th><th>Dato</th><th>Startsted</th><th>Vinge</th><th class="r">Tid</th><th class="r">XC</th><th>Kilde</th></tr></thead><tbody>
          ${m.onlyPg.sort((a, b) => b.start_time.localeCompare(a.start_time)).map((p) => `<tr><td>${cbx(`data-pg="${p.id}" aria-label="Importer turen" ${sel.has(p.id) ? 'checked' : ''} ${p.track_point_count > 0 ? '' : `disabled title="Ingen spor hos ${APP_NAME}"`}`)}</td>
            <td class="nowrap">${noDate(p) ? `<span class="muted" title="${APP_NAME} har ikke dato for turen">ukjent dato</span>` : `${fmtDate(p.start_time.slice(0, 10))} <span class="muted">${fmtClock(Date.parse(p.start_time))}</span>`}</td><td>${esc(p.takeoff_site_name || '–')}</td><td>${esc(p.glider_type || '–')}</td>
            <td class="r">${fmtDur(p.duration_sec)}</td><td class="r">${p.xc_distance_m ? num(p.xc_distance_m / 1000, 1) + ' km' : '–'}</td><td>${p.source_platform ? esc(p.source_platform) : APP_NAME}${p.track_point_count ? '' : ' · uten spor'}${p.dupOf ? ` · <a href="#/tur/${p.dupOf.id}" title="Samme tidsrom som en tur som alt er koblet">dublett hos ${APP_NAME}</a>` : ''}</td></tr>`).join('')}
          </tbody></table></div><p class="muted small pad2">Valgte turer lastes ned som IGC fra ${APP_NAME} og går gjennom vanlig import, der du ser over startsted, vinge og synlighet før lagring.</p></section>` : ''}
        ${m.onlyOwn.length ? `<details class="hn-fold"><summary>${m.onlyOwn.length} turer finnes bare her</summary><p class="muted small">${m.onlyOwn.slice(0, 80).map((f) => `<a href="#/tur/${f.id}">${fmtDate(f.date)} ${esc(siteName(f.siteId))}</a>`).join(' · ')}</p></details>` : ''}`;
      $$('[data-pg]').forEach((c) => c.onchange = () => { c.checked ? sel.add(c.dataset.pg) : sel.delete(c.dataset.pg); $('#pgimp').textContent = `Importer ${sel.size} valgte`; });
      const imp = $('#pgimp');
      if (imp) imp.onclick = async () => {
        if (!sel.size) return;
        imp.disabled = true;
        const ids = [...sel], files = []; let k = 0, done = 0;
        await Promise.all(Array.from({ length: 4 }, async () => {
          while (k < ids.length) {
            const id = ids[k++], p = pgl.find((x) => x.id === id);
            try {
              const bytes = await (await pgApi('/igc/' + id)).arrayBuffer();
              const name = `${p.start_time.slice(0, 16).replace('T', '_').replace(':', '-')}${p.takeoff_site_name ? ' - ' + p.takeoff_site_name.replace(/[\\/:*?"<>|]/g, '') : ''}.igc`;
              const file = new File([bytes], name); file.relPath = 'app/' + name; files.push(file);
            } catch (e) { toast(e.message); }
            imp.textContent = `Henter ${++done} av ${ids.length} …`;
          }
        }));
        appState.pendingImport = files; location.hash = '#/logg';
      };
    };
    draw();
  };
  if (q.get('ok')) $('#pgsync').click();
}
// Turer en annen bruker har gitt deg, importeres av seg selv første gang: autoShared er turene som skal importeres
// («fra:pilot»), og autoSave lagrer turene med spor når importen har analysert dem. sharePending er turene som venter
// på at lagringen av sporene er ferdig: først da merkes de som importert (sharedDone), så en import som stopper
// underveis (nettbrudd, lukket fane) tas igjen neste gang. Turer som alt er lagret, hoppes over da.
const shareKey = (x) => `${x.from}:${x.pilotId}`;
const markShared = (key) => { const prefs = Store.LS.get('prefs', {}); return Store.LS.save('prefs', { ...prefs, sharedDone: { ...(prefs.sharedDone || {}), [key]: Date.now() } }); };
async function checkShared() {
  let shares = [];
  try { shares = await Store.ext.shared(); } catch { return; }
  const done = Store.LS.get('prefs', {}).sharedDone || {};
  const todo = shares.find((x) => !done[shareKey(x)]);
  if (!todo) return;
  appState.autoShared = shareKey(todo);
  toast(`Importerer turene ${todo.fromName} har hentet fra ${EXT_NAME} for deg …`);
  if (location.hash !== '#/kilde') location.hash = '#/kilde'; else route();
}

export { WIND_DIRS, WIND_NO, windText, pgApi, pgCompareCard, pageApp, shareKey, markShared, checkShared };
