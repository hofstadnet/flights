// Flylogg: eksport og Innstillinger.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, $$, esc, num, toast, view } from './base.js';
import { siteName, startLabel } from './sites.js';
import { wingById, wings } from './wings.js';
import { APP_NAME, EXT_NAME, IN_APP, OWN, kontoLink, ownOnly } from './links.js';
import { pageToken, route } from './router.js';
import { defaultVis, isMine, myFlights, saveDefaultVis, sortFlights, visOpts } from './common.js';
import { STATS_VIS } from './club.js';
import { pgApi } from './pgapp.js';

// ---------- Eksport ----------
const csvCell = (v) => { const t = v == null ? '' : String(v); return /[",;\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
function flightsCsv(list) {
  const cols = [['dato', (f) => f.date], ['start', (f) => (f.start ? new Date(f.start).toISOString() : '')], ['gren', (f) => f.category],
    ['vinge', (f) => (wingById(f.wingId) || {}).name || f.gliderInFile || ''], ['startsted', (f) => (f.siteId ? siteName(f.siteId) : startLabel(f.launchName))],
    ['landing', (f) => f.landingName], ['flytid_s', (f) => f.duration], ['starter', (f) => f.starts || 1], ['maks_hoyde_m', (f) => f.stats?.maxAlt],
    ['strekning_km', (f) => (f.stats?.trackLength != null ? (f.stats.trackLength / 1000).toFixed(2) : '')], ['xc_km', (f) => f.stats?.score?.km?.toFixed?.(2) ?? ''],
    ['glidetall_luft', (f) => f.stats?.glide?.air ?? ''], ['synlighet', (f) => f.visibility], ['spor', (f) => (f.track ? 'ja' : 'nei')],
    ['kilde_id', (f) => f.extRef?.tripId || ''], ['app_id', (f) => f.appRef?.id || ''], ['notater', (f) => f.notes || '']];
  return '\uFEFF' + [cols.map(([h]) => h).join(';'), ...list.map((f) => cols.map(([, g]) => csvCell(g(f))).join(';'))].join('\r\n');
}
function download(name, data, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function exportProfile(full) {
  const st = $('#exst'), list = sortFlights((await myFlights()));
  const day = new Date().toISOString().slice(0, 10);
  if (!full) { download(`flylogg-turer-${day}.csv`, flightsCsv(list), 'text/csv'); return; }
  const files = {}, enc = new TextEncoder(), used = new Set();
  const withTrack = list.filter((x) => x.track), missing = [];
  let k = 0, n = 0;
  for (const f of withTrack) {
    st.textContent = `Henter spor ${++n} av ${withTrack.length} …`;
    const tr = await Store.getTrack(f.id).catch(() => null);
    if (!tr || typeof tr.text !== 'string') { missing.push(f); continue; }
    k++;
    let name = `spor/${f.date}_${String(tr.name || f.id).replace(/[\\/:*?"<>|]/g, '_')}`; while (used.has(name)) name = name.replace(/(\.\w+)?$/, '_' + f.id + '$1'); used.add(name);
    files[name] = Parsers.encode(tr.text, tr.enc); f._file = name;
  }
  const strip = (f) => { const { _file, ...x } = f; return { ...x, trackFile: _file || null }; };
  const pr = Store.LS.get('prefs', {});
  files['flylogg.json'] = enc.encode(JSON.stringify({ format: 'flylogg-eksport', version: 1, exported: new Date().toISOString(), user: { name: Store.me?.fullName || Store.me?.name || null },
    flights: list.map(strip), wings: wings(), sites: Store.LS.get('sites', []), prefs: { visibility: pr.visibility, glide: pr.glide, extSites: pr.extSites } }, null, 2));
  files['turer.csv'] = enc.encode(flightsCsv(list));
  files['LESMEG.txt'] = enc.encode('Eksport fra flyloggen ' + day + '.\r\nflylogg.json: alle turer, vinger, egne startsteder og noen innstillinger.\r\nturer.csv: turene som tabell (semikolon, UTF-8).\r\nspor/: sporfilene slik de ble lastet opp.\r\n'
    + (missing.length ? `\r\nUFULLSTENDIG: ${k} av ${withTrack.length} spor kom med. Disse kunne ikke hentes:\r\n${missing.map((f) => `${f.date} ${f.launchName || ''} (${f.id})`).join('\r\n')}\r\n` : ''));
  list.forEach((f) => { delete f._file; });
  st.textContent = 'Pakker …';
  download(`flylogg-${day}.zip`, fflate.zipSync(files, { level: 6 }), 'application/zip');
  st.textContent = `${list.length} ${list.length === 1 ? 'tur' : 'turer'} eksportert. ${k} av ${withTrack.length} spor ble med.`
    + (missing.length ? ` ${missing.length} spor kunne ikke hentes. Se LESMEG.txt i arkivet, og prøv igjen.` : '');
}

// ---------- Innstillinger ----------
// Pilotprofil: profilbilde, sertifikater og litt om piloten. Lagres på serveren, og vises for klubben om piloten vil.
// Samme sertifikater som kilden («Edit my ratings»)
const RATINGS = { PG: ['', 'PP2', 'PP3', 'PP4', 'PP5'], SPG: ['', 'SPG2', 'SPG3', 'SPG4', 'SPG5'], HG: ['', 'SP1', 'SP2', 'SP3', 'SP4', 'SP5'],
  HG2: ['', 'HG2'], PPG: ['', 'PPG'], PHG: ['', 'PHG'], SEIL: ['', 'Seilfly'], BALLONG: ['', 'Ballong'] };
const RATING_LABELS = { PG: 'Paraglider', SPG: 'Speedflying', HG: 'Hang', HG2: 'Hang (stiv vinge)', PPG: 'Paramotor', PHG: 'Motorhang', SEIL: 'Seilfly', BALLONG: 'Ballong' };
const ratingText = (v) => (/^(PP|SPG|SP)\d$/.test(v) ? 'IPPI ' + v : v);
const ratingsLine = (r) => Object.keys(RATINGS).map((k) => r?.[k]).filter(Boolean).map(ratingText).join(', ');
const { initials } = window.Format;
const avatarHtml = (id, stamp, name, cls = '') => stamp
  ? `<img class="avatar ${cls}" src="api/img/u/${encodeURIComponent(id)}?v=${stamp}" alt="">`
  : `<span class="avatar ${cls}">${esc(initials(name))}</span>`;

// Bilde fra fil: beskjæres til kvadrat (profilbilde) eller beholder formen (logo), og skaleres ned i nettleseren
async function shrinkImage(file, size, square) {
  const bmp = await createImageBitmap(file);
  let sw = bmp.width, sh = bmp.height, sx = 0, sy = 0;
  if (square) { const m = Math.min(sw, sh); sx = (sw - m) / 2; sy = (sh - m) / 2; sw = sh = m; }
  const k = Math.min(1, size / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, square ? 'image/jpeg' : 'image/png', 0.85));
}

function profileCard(pr) {
  const me = Store.me || {};
  const sel = (k) => `<select name="r_${k}">${RATINGS[k].map((v) => `<option value="${v}" ${v === (pr.ratings?.[k] || '') ? 'selected' : ''}>${v ? (RATINGS[k].length > 2 ? ratingText(v) : 'Ja') : 'Nei'}</option>`).join('')}</select>`;
  return `<section class="card"><h2>Pilotprofil</h2>
    <div class="avrow">${avatarHtml(me.id, pr.avatar, me.fullName || me.name, 'lg')}
      <div><label class="btn sm">Velg profilbilde<input type="file" id="avfile" accept="image/jpeg,image/png,image/webp" hidden></label>
      ${pr.avatar ? '<button class="btn sm ghost" id="avdel">Fjern bildet</button>' : ''}
      <p class="muted small">Bildet beskjæres til et kvadrat og skaleres ned til 256 × 256 før det lastes opp.</p></div></div>
    <form id="pf" class="fgrid">
      ${Object.keys(RATINGS).map((k) => `<label>${RATING_LABELS[k]} ${sel(k)}</label>`).join('')}
      <label class="wide">Om meg<textarea name="bio" maxlength="300" rows="2">${esc(pr.bio || '')}</textarea></label>
      <label class="chk wide"><input type="checkbox" name="pub" ${pr.pub ? 'checked' : ''}> Vis profilen (bilde, sertifikater og «om meg») for klubben, og for alle hvis statistikken er synlig for alle</label>
      <label class="wide">Hvem ser statistikken din (turer, timer, km, startsteder)<select name="statsVis">${Object.entries(STATS_VIS).map(([k, v]) => `<option value="${k}" ${k === (pr.statsVis || 'privat') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="wide row-actions"><button class="btn primary">Lagre profil</button></div>
    </form>
    <p class="muted small">${me.club ? `Du er medlem av ${esc(me.clubShort || 'klubben')}.` : 'Du er ikke medlem av en klubb. Du kan be om å bli med på klubbsiden.'} Statistikken teller alle turene dine, også private, men selve turene vises bare slik du har delt dem.
      Lisensnummer og fødselsdato lagres ikke her.</p></section>`;
}

async function pageSettings() {
  const stale = pageToken();
  let pg = { connected: false }, pr = {};
  try { pg = await (await pgApi('/status')).json(); } catch { /* vises som ikke koblet */ }
  try { pr = await Store.profile.get(); } catch { /* tom profil */ }
  const me = Store.me || {};
  const n = (await Store.allFlights()).filter((f) => isMine(f) && f.extRef?.tripId).length;
  if (stale()) return;
  view.innerHTML = `
    <header class="page-head"><h1>Innstillinger i Flylogg</h1></header>
    <p class="muted small">Kontoen, nivået, lys eller mørk visning og tokenene for alle sidene står i <a href="konto/">Innstillinger i Konto</a>. Brukere og tilgang står i Admin der.</p>
    <section class="card"><h2>Turene dine</h2>
      <p>${esc(me.fullName || me.name || 'Pilot')}</p>
      <label>Synlighet for nye turer <select id="setvis">${visOpts(defaultVis())}</select></label>
      <div class="acct-look">
        <div><span class="muted small">Tema</span> <div class="design" role="group" aria-label="Tema">${[['light', 'Lyst'], ['auto', 'Som systemet'], ['dark', 'Mørkt']].map(([v, t]) => `<button type="button" data-theme-pick="${v}" aria-pressed="false">${t}</button>`).join('')}</div></div>
      </div>
      <p class="acct-actions"><button type="button" class="btn" id="setlogout">Logg ut</button> <a href="https://hofstad.net/personvern/#flylogg" target="_blank" rel="noopener">Personvern</a></p>
    </section>
    ${profileCard(pr)}
    ${me.owner ? `<section class="card"><h2>Brukere og klubber</h2><p class="muted">Forespørsler om medlemskap, klubben til hver bruker, og nye klubber.</p>${IN_APP ? ownOnly('#/brukere', 'Åpne brukere') : '<a class="btn" href="#/brukere">Åpne brukere</a>'}</section><section class="card"><h2>Status</h2><p class="muted">Størrelse og vekst, svartider, feil og revisjonslogg.</p>${IN_APP ? ownOnly('#/status', 'Åpne status') : '<a class="btn" href="#/status">Åpne status</a>'}</section>` : ''}
    <section class="card flush"><div class="card-head"><h2>Koblinger</h2></div>
      <table class="tbl"><tbody>
        <tr><td><b>${APP_NAME}</b><div class="muted small">Turer, sammenligning, startsteder og luftrom</div></td>
          <td>${pg.connected ? `<span class="badge vis-klubb">Koblet til</span> <span class="muted small">${esc(pg.name || '')}</span>` : '<span class="muted">Ikke koblet</span>'}</td>
          <td class="r"><a class="btn sm" href="#/app">Åpne</a></td></tr>
        <tr><td><b>${EXT_NAME}</b><div class="muted small">Bokmerke som henter turer, spor og startsteder</div></td>
          <td>${n ? `<span class="badge vis-klubb">${num(n)} turer koblet</span>` : '<span class="muted">Ikke hentet ennå</span>'}</td>
          <td class="r"><a class="btn sm" href="#/kilde">Åpne</a></td></tr>
      </tbody></table>
    </section>
    <section class="card"><h2>API og MCP</h2>
      <p class="muted small">Med et personlig token kan andre apper og AI-assistenter lese turene dine. Tokenet kan bare lese, aldri endre eller slette, og
        ser det samme som deg: dine turer, klubbturer og offentlige turer. Tokenene lages og trekkes tilbake i Konto, og gjelder for de sidene du har tilgang til.</p>
      <p>${kontoLink('tokener', 'Åpne Konto › Tokener', 'btn primary')}</p>
      ${IN_APP ? '' : `<div id="tklist" hidden></div>
      <p class="muted small" id="tklimits"></p>`}
      <details><summary>Slik bruker du det</summary>
        <p class="small">REST (JSON), med <code>Authorization: Bearer hn_…</code>:</p>
        <ul class="small">
          <li><code>GET ${esc(OWN)}/api/v1/me</code></li>
          <li><code>GET /api/v1/flights?from=2026-01-01&amp;to=2026-12-31&amp;limit=100&amp;offset=0</code> (dine turer; <code>all=1</code> tar med klubbturer og offentlige)</li>
          <li><code>GET /api/v1/flights/{id}</code> og <code>/api/v1/flights/{id}/track</code> (sporfila)</li>
          <li><code>GET /api/v1/wings</code>, <code>/api/v1/takeoffs</code>, <code>/api/v1/stats?year=2026</code></li>
          <li><code>GET /api/v1/sites?start=235,331</code>, <code>?q=Andøya</code>, <code>?lat=68.8&amp;lon=16.4&amp;km=10</code> eller <code>?country=160&amp;limit=500&amp;offset=0</code> (startstedsregisteret fra ${EXT_NAME}: ID, navn, posisjon, høyde og beskrivelse)</li>
        </ul>
        <p class="small">MCP (for AI-assistenter): legg til <code>${esc(OWN)}/api/mcp</code> som MCP-server med tokenet som Bearer-token.
          Verktøy: <code>list_flights</code>, <code>get_flight</code>, <code>get_stats</code>, <code>list_wings</code>, <code>search_sites</code>, <code>get_track</code>.</p>
      </details>
    </section>
    <section class="card"><h2>Eksporter dataene dine</h2>
      <p class="muted small">Alt flyloggen har om deg: turer med alle felter, sporfilene slik de ble lastet opp, vinger, egne startsteder og innstillinger.
        Koblinger til ${APP_NAME} og ${EXT_NAME} tas med som ID-er, aldri tokener.</p>
      <p><button class="btn primary" id="exzip">Turer og spor (ZIP)</button> <button class="btn" id="excsv">Bare turene (CSV)</button> <span class="muted small" id="exst"></span></p>
    </section>`;
  const fmtTs = (t) => (t ? new Date(t).toLocaleDateString('nb-NO') : '–');
  // De gamle tokenene fra Flylogg (fll_…): bare lista og å trekke tilbake. Nye lages i Konto. Lista vises bare når det
  // finnes noen, og de går ut av seg selv.
  const loadTokens = async () => {
    const { tokens, limits } = await Store.tokens.list();
    const el = $('#tklist'); if (!el) return;
    el.hidden = !tokens.length;
    if (limits) $('#tklimits').textContent = `Hvert token kan brukes ${limits.perMinute} ganger i minuttet og ${limits.daily.toLocaleString('nb-NO')} ganger i døgnet. Over grensen svarer API-et 429 og sier når du kan prøve igjen.`;
    el.innerHTML = tokens.length ? '<p class="small">Gamle tokener fra Flylogg. De virker til de går ut, og nye lages i Konto.</p><table class="tbl small"><tbody>' + tokens.map((t) => `<tr><td><b>${esc(t.name || '')}</b> <code>${esc(t.hint || '')}</code></td><td>bare lesing</td><td>laget ${fmtTs(t.created_at)}</td>
      <td>${t.expires_at ? (t.expires_at < Date.now() ? '<span class="bad">utløpt</span>' : 'utløper ' + fmtTs(t.expires_at)) : '<span class="bad">uten utløp, virker ikke</span>'}</td><td>sist brukt ${fmtTs(t.last_used)}</td><td>${t.calls_today ? `${(+t.calls_today).toLocaleString('nb-NO')} kall i dag` : ''}</td>
      <td class="r"><button class="btn sm" data-revoke="${esc(t.id)}">Trekk tilbake</button></td></tr>`).join('') + '</tbody></table>' : '';
    $$('[data-revoke]').forEach((b) => b.onclick = async () => { if (!confirm('Trekke tilbake tokenet? Programmer som bruker det, mister tilgangen med en gang.')) return; await Store.tokens.revoke(b.dataset.revoke); toast('Tokenet er trukket tilbake'); loadTokens(); });
  };
  if (!IN_APP) loadTokens().catch(() => {});
  $('#exzip').onclick = () => exportProfile(true);
  $('#excsv').onclick = () => exportProfile(false);
  $('#pf').onsubmit = (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    Store.profile.save({ ratings: Object.fromEntries(Object.keys(RATINGS).map((k) => [k, d['r_' + k] || ''])), bio: d.bio.trim(), pub: !!d.pub, statsVis: d.statsVis })
      .then(() => toast('Profilen er lagret'), (x) => toast(x.message));
  };
  $('#avfile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const j = await Store.profile.avatar(await shrinkImage(f, 256, true)); setSidebarAvatar(j.avatar); toast('Profilbildet er lagret'); route(); } catch (x) { toast(x.message); }
  };
  if ($('#avdel')) $('#avdel').onclick = async () => { try { await Store.profile.removeAvatar(); setSidebarAvatar(null); route(); } catch (x) { toast(x.message); } };
  $('#setvis').onchange = (e) => saveDefaultVis(e.target, () => toast('Lagret'));
  // Tema: de samme valgene som i sidemenyen, som er skjult på smal skjerm og med det felles toppfeltet
  const markTheme = () => $$('[data-theme-pick]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themePick === Theme.pref())));
  $$('[data-theme-pick]').forEach((b) => b.onclick = () => { Theme.set(b.dataset.themePick); markTheme(); });
  markTheme(); Theme.apply();
  $('#setlogout').onclick = () => Store.logout();
}

function setSidebarAvatar(stamp) {
  const me = Store.me || {}, el = $('#avatar');
  if (!el) return;
  el.replaceChildren();
  if (stamp) { const img = document.createElement('img'); img.src = `api/img/u/${encodeURIComponent(me.id)}?v=${stamp}`; img.alt = ''; el.append(img); }
  else el.textContent = initials(me.fullName || me.name);
}

export { download, ratingsLine, avatarHtml, shrinkImage, pageSettings, setSidebarAvatar };
