// Flylogg: klubben, medlemskap, piloter og driftsstatus.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { $, $$, CATS, MONTHS, esc, fmtClock, fmtDate, fmtDur, hours, kpi, nOf, num, toast, view } from './base.js';
import { LAUNCHES, siteMain, siteName, startLabel } from './sites.js';
import { wingById } from './wings.js';
import { mapFullscreen, standardLayers } from './layers.js';
import { EXT_NAME, IN_APP, REG_CLUBS, REG_CLUBS_URL, kontoLink, ownOnly } from './links.js';
import { cleanup, keepFocus, pageToken, route } from './router.js';
import { catBadge, clubTabs, extPilotOf, flightKm, flightTitle, hasExtPilots, isMine, pilotTabs, nameLink, pilotHrefOf, siteHrefOf, sortFlights, totals, tripLink, usersTable } from './common.js';
import { EXT_CLS, extDate, flSiteMap, sortClick, sortHead } from './source.js';
import { avatarHtml, ratingsLine, shrinkImage } from './settings.js';

// ---------- Klubb: statistikk for alle piloter ----------
const shared = (f) => f.visibility && f.visibility !== 'privat';
const pilotName = (f) => (isMine(f) ? (Store.LS.get('session')?.fullName || 'Meg') : f.pilot?.name || 'Ukjent');
const pilotKey = (f) => (isMine(f) ? '__me' : f.pilot?.name || '?');
const PERIODS = { '7': 'Siste 7 dager', '30': 'Siste 30 dager', season: 'Sesongen', all: 'Alle år' };
let clubState = { period: 'season', cat: '', site: '', pilot: '', sort: 'date', dir: -1, shown: 40 };
// Periode og sortering i lista over delte turer huskes i prefs.clubList, som sorteringen på Turer og Vinger
let clubLoaded = false;
const loadClubList = () => { if (clubLoaded) return; clubLoaded = true; const c = Store.LS.get('prefs', {}).clubList || {};
  if (PERIODS[c.period]) clubState.period = c.period; if (typeof c.sort === 'string') clubState.sort = c.sort; if (c.dir === 1 || c.dir === -1) clubState.dir = c.dir; };
const saveClubList = () => { const p = Store.LS.get('prefs', {}); Store.LS.set('prefs', { ...p, clubList: { period: clubState.period, sort: clubState.sort, dir: clubState.dir } }); };

// ---------- Medlemskap og piloter ----------
const STATS_VIS = { privat: 'Bare meg', klubb: 'Klubben', alle: 'Alle som har tilgang til siden' };

// Innmelding: vises på klubbsiden for den som ikke er medlem
async function joinCard() {
  let c = { clubs: [], reg: [], request: null };
  try { c = await Store.members.clubs(); } catch { return ''; }
  if (!c.clubs.length && !(c.reg || []).length) return '';
  const rq = c.request && c.clubs.find((x) => x.id === c.request.club);
  const reg = c.reg || [];
  return `<section class="card"><h2>Bli med i en klubb</h2>
    ${rq ? `<p>Du har bedt om å bli med i <b>${esc(rq.name)}</b>. Eieren av siden må godkjenne det.</p><button class="btn sm" id="jcancel">Trekk forespørselen</button>`
      : `<p class="muted">Klubbmedlemmer ser turene som er delt med klubben. Eieren av siden godkjenner forespørselen.</p>
        ${c.clubs.length ? `<table class="tbl small jointbl"><tbody>${c.clubs.map((x) => `<tr><td>${x.logo ? `<img class="club-logo sm" src="api/img/club/${x.id}?v=${x.logo}" alt="">` : ''}</td><td><b>${esc(x.name)}</b> <span class="muted">${esc(x.short)}${x.reg ? ' · ' + esc(x.reg.city) : ''}</span></td>
          <td class="r muted">${nOf(x.members, 'medlem', 'medlemmer')}</td><td class="r"><button class="btn sm" data-join="${esc(x.id)}">Be om å bli med</button></td></tr>`).join('')}</tbody></table>` : ''}
        ${reg.length ? `<h3>Andre klubber i ${esc(REG_CLUBS)}</h3>
          <p class="muted small">Klubbene i ${esc(REG_CLUBS)}. Klubben legges til her når du ber om å bli med.</p>
          <div class="row-actions"><select id="regpick" aria-label="Klubb"><option value="">Velg klubb …</option>${reg.map((x) => `<option value="${x.id}">${esc(x.name)} (${esc(x.short)}, ${esc(x.city)})</option>`).join('')}</select>
          <button class="btn sm" id="regjoin" disabled>Be om å bli med</button></div>` : ''}`}</section>`;
}
function bindJoin() {
  $$('[data-join]').forEach((b) => b.onclick = async () => { try { await Store.members.request(b.dataset.join); toast('Forespørselen er sendt'); route(); } catch (e) { toast(e.message); } });
  if ($('#jcancel')) $('#jcancel').onclick = async () => { try { await Store.members.cancel(); route(); } catch (e) { toast(e.message); } };
  if ($('#regpick')) {
    $('#regpick').onchange = (e) => { $('#regjoin').disabled = !e.target.value; };
    $('#regjoin').onclick = async () => { try { await Store.members.requestReg(+$('#regpick').value); toast('Forespørselen er sendt'); route(); } catch (e) { toast(e.message); } };
  }
  if ($('#cleave')) $('#cleave').onclick = async () => {
    if (!confirm('Gå ut av klubben? Du ser ikke lenger turene som er delt med klubben, og må be om å bli med igjen.')) return;
    try { await Store.members.leave(); location.reload(); } catch (e) { toast(e.message); }
  };
}

// Eieren av siden: brukerne, forespørsler og klubber
async function pageUsers() {
  if (!Store.me?.owner) { view.innerHTML = '<header class="page-head"><h1>Brukere</h1></header><p>Bare for eieren av siden.</p>'; return; }
  const [{ users }, { clubs }] = await Promise.all([Store.members.users(), Store.members.clubs()]);
  const opts = (sel) => `<option value="">Ingen klubb</option>${clubs.map((c) => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.short)} · ${esc(c.name)}</option>`).join('')}`;
  const cname = (id) => (clubs.find((c) => c.id === id) || {}).name || id;
  const reqs = users.filter((u) => u.request);
  view.innerHTML = `
    <header class="page-head"><h1><a class="crumb" href="konto/admin">Admin</a> › Brukere</h1></header>
    ${reqs.length ? `<section class="card"><h2>Forespørsler</h2><table class="tbl"><tbody>${reqs.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>vil bli med i ${esc(cname(u.request))}</td>
      <td class="muted">${new Date(u.requestAt).toLocaleDateString('nb-NO')}</td>
      <td class="r nowrap"><button class="btn sm primary" data-approve="${esc(u.id)}" data-club="${esc(u.request)}">Godkjenn</button> <button class="btn sm" data-reject="${esc(u.id)}">Avslå</button></td></tr>`).join('')}</tbody></table></section>` : ''}
    <section class="card" id="access"><h2>Tilgang</h2>
      <p>Hvem som får logge inn i Flylogg, styres i Konto. Der gir du tilgang til en person, og personen får en bruker her første gang den logger inn.</p>
      <p>${kontoLink('admin', 'Åpne Konto › Admin')}</p></section>
    <section class="card flush"><div class="card-head pad"><h2>Brukere</h2><span class="sp"></span><span class="muted small">${users.length} som har logget inn</span></div>
      <table class="tbl"><thead><tr><th>Navn</th><th>Klubb</th><th>Første innlogging</th><th>Sist aktiv</th><th></th></tr></thead><tbody>${users.map((u) => `<tr><td>${esc(u.name)}${u.me ? ' <span class="muted">(deg)</span>' : ''}</td>
        <td><select class="sm" data-uclub="${esc(u.id)}" aria-label="Klubben til ${esc(u.name)}">${opts(u.club)}</select></td><td class="muted">${u.since ? new Date(u.since).toLocaleDateString('nb-NO') : '–'}</td>
        <td class="muted nowrap" data-lastseen>${u.lastSeen ? new Date(u.lastSeen).toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' }) : '–'}</td>
        <td class="r">${u.canDelete ? `<button class="btn sm" data-deluser="${esc(u.id)}" data-name="${esc(u.name)}">Slett</button>` : ''}</td></tr>`).join('')}</tbody></table>
      <p class="muted small pad">Hvem som får logge inn, styres i Konto. Her velger du klubben til dem som har logget inn. Sist aktiv er sist personen brukte Flylogg, oppdatert høyst én gang i timen. Bare det siste tidspunktet lagres. Ta tilgangen i Konto før du sletter en bruker, ellers får personen en ny, tom bruker neste gang.</p></section>
    <section class="card"><h2>Ny klubb</h2><form id="newclub" class="fgrid">
      <label>Id<input name="cid" required pattern="[a-z0-9-]{2,20}" placeholder="f.eks. klubba"></label>
      <label>Kortnavn<input name="cshort" required maxlength="12"></label><label class="wide">Navn<input name="cname" required maxlength="80"></label>
      <div class="wide row-actions"><span class="sp"></span><button class="btn primary">Opprett</button></div></form></section>`;
  const setClub = async (id, club) => { try { await Store.members.setClub(id, club); toast('Lagret'); pageUsers(); } catch (e) { toast(e.message); } };
  $$('[data-uclub]').forEach((s) => s.onchange = () => setClub(s.dataset.uclub, s.value || null));
  $$('[data-approve]').forEach((b) => b.onclick = () => setClub(b.dataset.approve, b.dataset.club));
  $$('[data-reject]').forEach((b) => b.onclick = async () => { try { await Store.members.reject(b.dataset.reject); pageUsers(); } catch (e) { toast(e.message); } });
  $$('[data-deluser]').forEach((b) => b.onclick = async () => {
    if (!confirm(`Slette ${b.dataset.name}? Innlogging, innstillinger, koblinger og profilbilde slettes for godt.`)) return;
    try { await Store.members.removeUser(b.dataset.deluser); toast('Brukeren er slettet'); pageUsers(); } catch (x) { toast(x.message); }
  });
  $('#newclub').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { await Store.members.createClub({ id: d.cid, short: d.cshort, name: d.cname }); toast('Klubben er opprettet'); pageUsers(); } catch (x) { toast(x.message); }
  };
}

// Driftsstatus og revisjonslogg, bare for eieren (src/status.js og src/audit.js)
const AUDIT = { 'access.grant': 'Ga tilgang', 'access.revoke': 'Fjernet tilgang', 'access.import': 'Flyttet tilgangslista til appen', 'user.club': 'Endret klubb', 'user.delete': 'Slettet bruker',
  'user.reject': 'Avslo forespørsel om klubb', 'token.create': 'Laget API-nøkkel', 'token.delete': 'Slettet API-nøkkel', 'flight.delete': 'Slettet tur', 'link.delete': 'Fjernet kobling til annen flylogg',
  'pilot.delete': 'Slettet klubbpilot', 'pilot.share': 'Endret hvem som får turene til klubbpiloten', 'club.edit': 'Endret klubben', 'club.logo': 'Endret logoen', 'club.create': 'Opprettet klubb', 'club.leave': 'Gikk ut av klubben' };
const JOB_TEXT = { copies: 'Turer registrert flere ganger', sums: 'Summer for klubbpiloter', classes: 'Klasser på klubbturer', gzip: 'Komprimering av klubbspor', raw: 'Slettede piloter i rådataene', weather: 'Modellvær til turene', forecast: 'Værvarsel for i morgen', klaff: 'Flydager til «dager som kan klaffe»', sites: 'Posisjon på startsteder', move: 'Flytting av klubbdata', trackstats: 'Analyse av klubbspor', ownstats: 'Omregning av egne turer', competitions: 'Konkurranser', status: 'Måling av størrelse', audit: 'Rydding i revisjonsloggen', backup: 'Sikkerhetskopi' };
const JOB_STATE = { ok: ['ok', 'OK'], failed: ['bad', 'Feilet'], late: ['bad', 'Forsinket'], never: ['', 'Ikke kjørt ennå'] };
async function pageStatus() {
  if (!Store.me?.owner) { view.innerHTML = '<header class="page-head"><h1>Status</h1></header><p>Bare for eieren av siden.</p>'; return; }
  const stale = pageToken();
  let [s, log] = await Promise.all([Store.members.status(), Store.members.audit()]);
  if (stale()) return;
  const mb = (b) => (b == null ? '–' : b >= 1024 ** 3 ? num(b / 1024 ** 3, 2) + ' GB' : num(b / 1024 ** 2, 0) + ' MB');
  const when = (t) => new Date(t).toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' });
  const D = s.days, now = D[D.length - 1], ms = (v) => (v >= 1000 ? num(v / 1000, 1) + ' s' : num(v) + ' ms');
  // Vekst per dag over de siste sju dagene som er målt
  const from = D[Math.max(0, D.length - 8)], span = now && from ? (Date.parse(now.day) - Date.parse(from.day)) / 864e5 : 0;
  const per = (k) => (span && now[k] != null && from[k] != null ? (now[k] - from[k]) / span : null);
  const plus = (v, f) => (v == null ? 'veksten vises når det er målt to dager' : `${v >= 0 ? '+' : '−'}${f(Math.abs(v))} per dag`);
  const grow = per('dbBytes'), left = grow > 0 ? (s.dbMax - now.dbBytes) / grow : null;
  const n0 = (v) => num(v, 0), files = D.filter((d) => d.files != null).pop();
  const errors = s.api.reduce((t, x) => t + x.errors, 0), calls = s.api.reduce((t, x) => t + x.n, 0), total = s.api.reduce((t, x) => t + x.avg * x.n, 0);
  // Grafen: hva den viser, og for hvor lang tid. Størrelsene er én måling per dag, kallene er samlet per dag.
  const pct = (v) => num(v * 100, 2) + ' %', T = s.traffic, gb = (v) => num(v, 2) + ' GB';
  const METRICS = { dbBytes: ['Database', D, gb, 0, 1024 ** 3], fileBytes: ['Sporlager', D, gb, 0, 1024 ** 3], extFlights: ['Klubbturer', D, n0], extTracks: ['Klubbspor', D, n0], extMissing: ['Spor som mangler', D, n0],
    n: ['Kall', T, n0, 1], errors: ['Feil', T, n0, 1], slow: ['Trege kall', T, n0, 1], avg: ['Svartid', T, ms] };
  const view0 = Store.LS.get('prefs', {}).statusChart || {}, pick = { m: METRICS[view0.m] ? view0.m : 'dbBytes', days: [14, 30, 90].includes(view0.days) ? view0.days : 30 };
  const segs = (id, l, on, label) => `<div class="seg" id="${id}" role="group" aria-label="${label}">${l.map(([k, t]) => `<button data-v="${k}" class="${String(k) === String(on) ? 'on' : ''}" aria-pressed="${String(k) === String(on)}">${t}</button>`).join('')}</div>`;
  const SLO_TEXT = { availability: ['Tilgjengelighet', 'kall uten feil på serveren', 'feil'], latency: ['Svartid', 'kall som svarer på under 2 sekunder', 'trege'] };
  const KIND = { site: 'Siden', harvest: 'Henting av klubbdata' }, hot = Object.keys(KIND).filter((k) => s.errors?.[k] === 'burning');
  const sloRow = (x) => { const t = SLO_TEXT[x.id], ok = x.value == null || x.value >= x.target; return `<tr><td>${KIND[x.kind]}: ${t[0].toLowerCase()}<div class="muted small">${t[1]}</div></td><td class="r">${pct(x.target)}</td><td class="r">${x.value == null ? '–' : pct(x.value)}</td>
    <td><span class="badge ${x.value == null ? '' : ok ? 'job-ok' : 'job-bad'}">${x.value == null ? 'Ingen kall' : ok ? 'Nådd' : 'Ikke nådd'}</span></td><td class="muted">${x.value == null ? '' : `${num(x.bad)} ${t[2]} av ${num(x.n)} kall. ${x.budget >= 0 ? `${num(x.budget * 100, 0)} % av feilbudsjettet er igjen` : 'Feilbudsjettet er brukt opp'}`}</td></tr>`; };
  const row = (x) => `<tr><td class="nowrap muted">${when(x.at)}</td><td>${esc(x.who || 'Slettet bruker')}</td><td>${esc(AUDIT[x.action] || x.action)}</td><td>${esc(x.target || '')}</td></tr>`;
  const extInfo = (i) => (!('ext' in i) ? '' : i.ext ? `. Klubbdataene: hel kopi fra ${+i.ext.slice(8)}.${+i.ext.slice(5, 7)}.` : '. Klubbdataene: første kopi tas nå');
  const jobInfo = (j) => (j.error ? esc(j.error) : j.info ? (j.info.left || j.info.pending ? `${num(j.info.copied)} filer kopiert sist, flere tas ved neste kjøring` : `alle filene er med, ${num(j.info.copied)} nye sist`) + extInfo(j.info) : '');
  const broken = s.jobs.filter((j) => j.state === 'failed' || j.state === 'late');
  const jobRow = (j) => `<tr><td>${esc(JOB_TEXT[j.id] || j.id)}</td><td><span class="badge job-${JOB_STATE[j.state][0]}">${JOB_STATE[j.state][1]}</span></td><td class="nowrap muted">${j.ok ? when(j.ok) : '–'}</td><td class="muted">${jobInfo(j)}</td></tr>`;
  view.innerHTML = `
    <header class="page-head"><div><div class="crumbs"><a href="konto/admin">Admin</a></div><h1>Status</h1></div><span class="sp"></span>
      <span class="muted small">${now ? 'Målt ' + when(now.at) : 'Ikke målt ennå'}</span><button class="btn sm" id="stmeasure">Mål nå</button></header>
    <p class="muted small">Driften for alle delene står samlet i <a href="https://status.hofstad.net/#/avansert" target="_blank" rel="noopener">Status › Avansert ↗</a>. Her står det bare Flylogg har i tillegg: klubbdataene, revisjonsloggen og «Mål nå».</p>
    ${broken.length ? `<p class="alert" role="alert">${broken.map((j) => `${esc(JOB_TEXT[j.id] || j.id)}: ${JOB_STATE[j.state][1].toLowerCase()}`).join(' · ')}. Se «Faste jobber» under.</p>` : ''}
    ${hot.length ? `<p class="alert" role="alert">Uvanlig mange feil: ${hot.map((k) => KIND[k].toLowerCase()).join(' og ')}. Se hvilke deler det gjelder under «Svartider siste 7 dager».</p>` : ''}
    ${now ? `<section class="kpis">
      ${kpi('Database', mb(now.dbBytes), now.dbBytes == null ? '' : `${num(now.dbBytes / s.dbMax * 100, 1)} % av ${mb(s.dbMax)}`)}
      ${kpi('Sporlager', mb(files?.fileBytes), files ? `${num(files.files)} filer` : 'telles ved neste planlagte måling')}
      ${kpi('Klubbturer', num(now.extFlights), plus(per('extFlights'), n0))}
      ${kpi('Lagrede klubbspor', num(now.extTracks), `${num(now.extMissing)} mangler`)}
      ${kpi('Klubbpiloter', num(now.extPilots), plus(per('extPilots'), n0))}
      ${kpi('Egne turer', num(now.flights), 'alle brukere')}
      ${kpi('Brukere', num(now.users), '')}
      ${kpi('Svartid', calls ? ms(total / calls) : '–', calls ? `${num(errors)} feil av ${num(calls)} kall siste 7 dager` : 'ingen kall målt ennå')}
    </section>
    <p class="muted small">Databasen: ${plus(grow, mb)}.${left ? ` Med samme fart er den full om ${left > 730 ? num(left / 365, 0) + ' år' : num(left, 0) + ' dager'}.` : ''} Størrelsen måles hver sjette time, sporlageret én gang per dag.</p>
    ` : '<section class="card"><p>Ingen målinger ennå. Velg «Mål nå», eller vent til neste planlagte måling.</p></section>'}
    <section class="card"><h2>Utvikling</h2><div class="trend-tools">${segs('stdays', [14, 30, 90].map((d) => [d, d + ' d']), pick.days, 'Periode')}${segs('stmetric', Object.entries(METRICS).map(([k, x]) => [k, x[0]]), pick.m, 'Hva grafen viser')}</div>
      <div id="sttrend"></div><details><summary class="small">Vis tallene</summary><div class="hscroll" id="sttable"></div></details></section>
    <section class="card flush"><div class="card-head"><h2>Mål for tjenesten, siste 28 dager</h2></div><div class="hscroll"><table class="tbl small" id="stslo"><thead><tr><th>Måling</th><th class="r">Mål</th><th class="r">Nå</th><th></th><th></th></tr></thead><tbody>${s.slo.map(sloRow).join('')}</tbody></table></div></section>
    <section class="card flush"><div class="card-head"><h2>Faste jobber</h2></div><div class="hscroll"><table class="tbl small" id="stjobs"><thead><tr><th>Jobb</th><th>Tilstand</th><th>Sist fullført</th><th></th></tr></thead><tbody>${s.jobs.map(jobRow).join('')}</tbody></table></div></section>
    <section class="card flush"><div class="card-head"><h2>Svartider siste 7 dager</h2></div>${s.api.length ? `<div class="hscroll"><table class="tbl small" id="stapi">
      <thead><tr><th>Del av API-et</th><th class="r">Kall</th><th class="r">Snitt</th><th class="r">Tregeste</th><th class="r">Over 2 s</th><th class="r">Feil</th><th>Siste feil</th></tr></thead><tbody>
      ${s.api.map((x) => `<tr><td>${esc(x.area)}</td><td class="r">${num(x.n)}</td><td class="r">${ms(x.avg)}</td><td class="r">${ms(x.max)}</td><td class="r">${num(x.slow)}</td><td class="r">${num(x.errors)}</td><td class="muted nowrap">${x.lastError ? when(x.lastError) : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted pad">Ingen kall er målt ennå.</p>'}
      <p class="muted small pad">Tiden på serveren, uten nettet mellom deg og Cloudflare. Tallene er omtrentlige.</p></section>
    <section class="card flush"><div class="card-head"><h2>Revisjonslogg</h2></div><div class="hscroll"><table class="tbl small" id="staudit"><thead><tr><th>Tid</th><th>Hvem</th><th>Handling</th><th>Gjelder</th></tr></thead>
      <tbody>${log.rows.map(row).join('')}</tbody></table></div>${log.rows.length ? '' : '<p class="muted pad">Ingen handlinger er logget ennå.</p>'}
      ${log.more ? '<p class="pad"><button class="btn sm" id="stmore">Vis eldre</button></p>' : ''}
      <p class="muted small pad">Tilganger, brukere, API-nøkler, slettinger og endringer i klubben. Radene slettes etter ett år.</p></section>`;
  const drawTrend = () => {
    const [name, list, fmt, asBars, div = 1] = METRICS[pick.m], since = new Date(Date.now() - pick.days * 864e5).toISOString().slice(0, 10);
    const points = list.filter((d) => d.day > since).map((d) => ({ day: d.day, v: d[pick.m] == null ? null : d[pick.m] / div }));
    Charts.trend($('#sttrend'), points, { bars: !!asBars, fmt, name });
    $('#sttable').innerHTML = `<table class="tbl small"><thead><tr><th>Dag</th><th class="r">${name}</th></tr></thead><tbody>${points.filter((p) => p.v != null).reverse().map((p) => `<tr><td>${fmtDate(p.day)}</td><td class="r">${fmt(p.v)}</td></tr>`).join('')}</tbody></table>`;
    for (const [id, v] of [['#stmetric', pick.m], ['#stdays', pick.days]]) $$(id + ' button').forEach((b) => { const on = b.dataset.v === String(v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  };
  const choose = (o) => { Object.assign(pick, o); Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), statusChart: { ...pick } }); drawTrend(); };
  $$('#stmetric button').forEach((b) => { b.onclick = () => choose({ m: b.dataset.v }); });
  $$('#stdays button').forEach((b) => { b.onclick = () => choose({ days: +b.dataset.v }); });
  drawTrend();
  $('#stmeasure').onclick = async (e) => { e.target.disabled = true; try { await Store.members.measure(); toast('Målt'); pageStatus(); } catch (x) { e.target.disabled = false; toast(x.message); } };
  const more = $('#stmore');
  if (more) more.onclick = async () => {
    const next = await Store.members.audit(log.rows[log.rows.length - 1].id);
    if (stale()) return;
    $('#staudit tbody').insertAdjacentHTML('beforeend', next.rows.map(row).join('')); log = next; if (!next.more) more.remove();
  };
}

// Piloter som viser statistikken sin for deg
async function pagePilots(id) {
  const stale = pageToken();
  if (id) return pagePilot(id);
  const [{ pilots }, xclubs] = await Promise.all([Store.members.pilots(), Store.ext.clubs().catch(() => [])]);
  if (stale()) return;
  // Har du hentet klubbpiloter, står brukerne og klubbpilotene på samme side
  if (hasExtPilots(xclubs)) { location.replace('#/klubbpiloter'); return; }
  view.innerHTML = `${clubTabs('piloter', xclubs)}
    <header class="page-head"><div><h1>Piloter</h1><div class="muted">Pilotene som viser statistikken sin for deg</div></div></header>
    <section class="card flush"><div class="hscroll" id="plist">${usersTable(pilots)}</div>
      <p class="muted small pad">Hver pilot velger selv hvem som ser statistikken, under Innstillinger › Pilotprofil. Statistikken teller alle turene, også private, men selve turene vises bare slik piloten har delt dem.</p></section>`;
}
async function pagePilot(id) {
  let d;
  try { d = await Store.members.pilot(decodeURIComponent(id)); } catch (e) {
    // 404: piloten finnes ikke, eller viser ikke statistikken for deg (de to skilles ikke, så ingen kan prøve seg fram).
    // Andre feil er serveren eller nettet, og kan prøves igjen.
    const gone = e?.status === 404;
    view.innerHTML = `<header class="page-head"><h1><a class="crumb" href="#/piloter">Piloter</a> › Pilot</h1></header><section class="card">
      ${gone ? '<p>Piloten viser ikke statistikken sin for deg. Turene piloten har delt med deg, finner du under Turer og i Dagsvisning.</p><p><a class="btn" href="#/turer">Til turene</a> <a class="btn" href="#/piloter">Pilotene du kan se</a></p>'
        : `<p>Kunne ikke hente piloten nå${e?.message ? ': ' + esc(e.message) : ''}.</p><p><button type="button" class="btn primary" id="pretry">Prøv igjen</button></p>`}</section>`;
    const again = $('#pretry'); if (again) again.onclick = () => pagePilot(id);
    return;
  }
  const { pilot: p, stats: s } = d;
  const rat = ratingsLine(p.ratings);
  // Året (?ar=2025, tomt = alle år) styrer tallene øverst. Turer per år og startstedene gjelder alle år.
  const ys = (s.years || []).filter((y) => /^\d{4}$/.test(String(y.year)));
  let year = (new URLSearchParams(location.hash.split('?')[1] || '').get('ar') || '').match(/^\d{4}$/)?.[0] || '';
  if (year && !ys.some((y) => String(y.year) === year)) year = '';
  view.innerHTML = `
    <header class="page-head"><div class="club-id">${avatarHtml(p.id, p.avatar, p.name, 'lg')}<div><div class="crumbs"><a href="#/klubb">Klubb</a> › <a href="#/piloter">Piloter</a>${p.club ? ' › ' + esc(p.club) : ''}</div>
      <h1>${esc(p.name)}</h1>${rat ? `<div class="muted">${esc(rat)}</div>` : ''}</div></div>
      ${ys.length ? `<div class="actions"><select id="pyear" aria-label="År"><option value="">Alle år</option>${[...ys].sort((a, b) => String(b.year).localeCompare(String(a.year))).map((y) => `<option value="${esc(y.year)}" ${String(y.year) === year ? 'selected' : ''}>${esc(y.year)}</option>`).join('')}</select></div>` : ''}</header>
    ${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
    <section class="kpis" id="pkpis"></section>
    ${ys.length ? '<section class="card"><h2>Turer per år</h2><div id="pychart"></div></section>' : ''}
    <div class="grid2">
      <section class="card flush"><h2 class="pad">Per år</h2><div id="pyears"></div></section>
      <section class="card flush"><h2 class="pad">Startsteder <span class="muted small">alle år</span></h2><div id="psites"></div></section>
    </div>`;
  const drawKpis = () => {
    const y = year ? ys.find((v) => String(v.year) === year) : null, t = y || s;
    $('#pkpis').innerHTML = `${kpi('Turer', num(t.n), y ? `i ${esc(year)}` : s.last ? 'siste ' + fmtDate(s.last) : '')}
      ${kpi('Flytid', hours(t.sec) + ' t', y ? esc(year) : 'alle år')}
      ${kpi('Distanse', num(t.km, 0) + ' km', !y && s.sites?.length ? `${num(s.sites.length)} startsteder` : '')}
      ${kpi('Lengste tur', t.best ? num(t.best, 1) + ' km' : '–', '')}`;
    $$('#pyears tbody tr').forEach((r) => r.classList.toggle('mine', !!year && r.dataset.y === year));
  };
  if (ys.length) {
    const a = Math.max(+ys.reduce((m, v) => (String(v.year) < m ? String(v.year) : m), '9999'), +ys.reduce((m, v) => (String(v.year) > m ? String(v.year) : m), '0000') - 14);
    const b = +ys.reduce((m, v) => (String(v.year) > m ? String(v.year) : m), '0000');
    const list = Array.from({ length: b - a + 1 }, (_, k) => String(a + k));
    $('#pychart').innerHTML = Charts.bars(list.map((v) => ({ label: list.length > 8 ? "'" + v.slice(2) : v, value: ys.find((x) => String(x.year) === v)?.n || 0 })), { unit: 'turer', decimals: 0, name: 'Turer per år' });
  }
  $('#pyears').innerHTML = `<table class="tbl small"><thead><tr><th>År</th><th class="r">Turer</th><th class="r">Timer</th><th class="r">XC km</th><th class="r">Lengste</th></tr></thead><tbody>
    ${s.years.map((y) => `<tr data-y="${esc(y.year)}"><td>${esc(y.year)}</td><td class="r">${y.n}</td><td class="r">${hours(y.sec)}</td><td class="r">${num(y.km, 0)}</td><td class="r">${y.best ? num(y.best, 1) : '–'}</td></tr>`).join('')}</tbody></table>`;
  $('#psites').innerHTML = `<table class="tbl small"><tbody>${s.sites.map((x) => `<tr><td>${nameLink(siteHrefOf(x.siteId), esc(startLabel(x.name)))}</td><td class="r">${nOf(x.n, 'tur', 'turer')}</td></tr>`).join('') || '<tr><td class="muted">Ingen</td></tr>'}</tbody></table>`;
  drawKpis();
  const sel = $('#pyear');
  if (sel) sel.onchange = () => {
    year = /^\d{4}$/.test(sel.value) ? sel.value : '';
    const [path, qs] = location.hash.split('?'), sp = new URLSearchParams(qs || '');
    if (year) sp.set('ar', year); else sp.delete('ar');
    history.replaceState(history.state, '', path + (sp.toString() ? '?' + sp : ''));
    drawKpis();
  };
  // Er brukeren koblet til en klubbpilot du har hentet, er det samme person: fanen «Alle turene» viser turene fra kilden
  const stale = pageToken();
  const xclubs = await Store.ext.clubs().catch(() => []);
  if (!hasExtPilots(xclubs) || stale()) return;
  const [xp, sync] = await Promise.all([Store.ext.pilots('').then((r) => r.pilots).catch(() => []), p.me ? Store.ext.sync().catch(() => null) : null]);
  const x = extPilotOf(p.id, xp, sync, p.me);
  if (x && !stale()) view.insertAdjacentHTML('afterbegin', pilotTabs(p.id, x.id, 'bruker', EXT_NAME));
}

// Medlemmer som viser profilen for klubben, og (for den som driver siden) navn, kortnavn og logo
function clubMembersCard(cl) {
  if (!cl.club) return '';
  const rat = ratingsLine;
  const rows = cl.members.filter((m) => m.pub || m.me);
  return `<section class="card flush"><div class="card-head pad"><h2>Medlemmer</h2><span class="sp"></span>
      ${cl.canEdit && IN_APP ? ownOnly('#/klubb', 'Endre klubben', 'btn sm') + ' ' : cl.canEdit ? '<button class="btn sm" id="cedit">Endre klubben</button> ' : ''}<button class="btn sm ghost" id="cleave">Gå ut av klubben</button></div>
    ${cl.canEdit && !IN_APP ? `<form id="cform" class="fgrid pad" hidden>
      <label>Navn<input name="clubname" maxlength="80" required value="${esc(cl.club.name)}"></label>
      <label>Kortnavn<input name="short" maxlength="12" required value="${esc(cl.club.short)}"></label>
      <label>Mål for flytimer i året<input name="goal" type="number" min="1" max="100000" step="1" inputmode="numeric" placeholder="Ingen mål" value="${cl.club.goalHours ?? ''}"></label>
      <div class="wide row-actions"><label class="btn sm">Velg logo<input type="file" id="clogo" accept="image/jpeg,image/png,image/webp" hidden></label>
        ${cl.club.logo ? '<button type="button" class="btn sm ghost" id="clogodel">Fjern logoen</button>' : ''}
        <label class="btn sm">Logo for mørkt tema<input type="file" id="clogodark" accept="image/jpeg,image/png,image/webp" hidden></label>
        ${cl.club.logoDark ? '<button type="button" class="btn sm ghost" id="clogodarkdel">Fjern logoen for mørkt tema</button>' : ''}<span class="sp"></span>
        <button class="btn primary sm">Lagre</button></div>
      <p class="wide muted small">Logoen for mørkt tema er valgfri. Uten den lager siden en selv av den vanlige: hvit bakgrunn blir gjennomsiktig, og mørk skrift og mørke ringer blir lyse. Last opp en egen hvis resultatet ikke blir bra.</p></form>` : ''}
    <table class="tbl small"><thead><tr><th></th><th>Pilot</th><th>Sertifikater</th><th>Om</th></tr></thead><tbody>
      ${rows.map((m) => `<tr class="${m.me ? 'mine' : ''}"><td class="avcell">${avatarHtml(m.id, m.avatar, m.name, 'sm')}</td><td>${nameLink('#/piloter/' + encodeURIComponent(m.id), esc(m.name))}${m.me && !m.pub ? ' <span class="muted">(bare synlig for deg)</span>' : ''}</td>
        <td>${esc(rat(m.ratings)) || '<span class="muted">–</span>'}</td><td class="muted">${esc(m.bio)}</td></tr>`).join('')}
    </tbody></table>
    <p class="muted small pad">${nOf(cl.members.length, 'medlem', 'medlemmer')}. Bare de som viser profilen for klubben, står her (Innstillinger › Pilotprofil).</p></section>`;
}
function bindClubEdit(cl) {
  if (!cl.canEdit || !$('#cform')) return;
  $('#cedit').onclick = () => { $('#cform').hidden = !$('#cform').hidden; };
  $('#cform').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    try { await Store.club.save({ name: d.clubname, short: d.short, goalHours: d.goal === '' ? null : Number(d.goal) }); Store.me.clubShort = d.short.trim(); $('#me-sso').textContent = Store.me.clubShort + ' · via ' + Store.me.provider; toast('Klubben er lagret'); route(); } catch (x) { toast(x.message); }
  };
  $('#clogo').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { await Store.club.logo(await shrinkImage(f, 200, false)); toast('Logoen er lagret'); route(); } catch (x) { toast(x.message); }
  };
  if ($('#clogodel')) $('#clogodel').onclick = async () => { try { await Store.club.removeLogo(); route(); } catch (x) { toast(x.message); } };
  $('#clogodark').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { await Store.club.logoDark(await shrinkImage(f, 200, false)); toast('Logoen for mørkt tema er lagret'); route(); } catch (x) { toast(x.message); }
  };
  if ($('#clogodarkdel')) $('#clogodarkdel').onclick = async () => { try { await Store.club.removeLogoDark(); route(); } catch (x) { toast(x.message); } };
}

// Klubblogoen: den vanlige i lyst tema og logoen for mørkt tema i mørkt tema. Uten den siste lager autoDarkLogos en
// i nettleseren (logodark.js). Til den er klar, eller hvis det ikke går, vises den vanlige på en lys flate (styles.css).
const clubLogo = (c) => (c?.logo ? `<img class="club-logo logo-light${c.logoDark ? ' has-dark' : ''}" src="api/img/club/${esc(c.id)}?v=${+c.logo}" alt="">` : '')
  + (c?.logoDark ? `<img class="club-logo logo-dark" src="api/img/club/${esc(c.id)}/dark?v=${+c.logoDark}" alt="">` : '');
const darkLogos = new Map(); // adressen til den vanlige logoen → løfte om en blob-adresse (eller null)
async function makeDarkLogo(src) {
  const r = await fetch(src);
  if (!r.ok) return null;
  const bmp = await createImageBitmap(await r.blob());
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  const im = g.getImageData(0, 0, c.width, c.height);
  if (!window.LogoDark.darken(im.data, c.width, c.height)) return null;
  g.putImageData(im, 0, 0);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  return blob ? URL.createObjectURL(blob) : null;
}
function autoDarkLogos() {
  for (const img of $$('img.club-logo.logo-light:not(.has-dark)')) {
    const src = img.getAttribute('src');
    if (!darkLogos.has(src)) darkLogos.set(src, makeDarkLogo(src).catch(() => null));
    darkLogos.get(src).then((url) => {
      if (!url || !img.isConnected || img.classList.contains('has-dark')) return;
      const dark = document.createElement('img');
      dark.className = 'club-logo logo-dark auto'; dark.alt = ''; dark.src = url;
      img.after(dark); img.classList.add('has-dark');
    });
  }
}
// Toppen av Klubb: logo, navn og opplysninger fra klubbregisteret, med valgene til høyre
const clubHead = (cl, actions) => `<header class="page-head"><div class="club-id">${clubLogo(cl.club)}
      <div><div class="crumbs">Klubb${cl.club ? ' › ' + esc(cl.club.short) : ' › ikke medlem ennå'}</div><h1>${esc(cl.club?.name || 'Alle i Flylogg')}</h1>
        ${cl.club?.reg ? `<div class="muted small">${esc(cl.club.reg.city)}${cl.club.reg.training ? ' · har opplæring' : ''}${cl.club.reg.web ? ` · <a href="${esc(cl.club.reg.web)}" target="_blank" rel="noopener">Nettsiden</a>` : ''}${REG_CLUBS_URL ? ` · <a href="${esc(REG_CLUBS_URL)}" target="_blank" rel="noopener">${esc(REG_CLUBS)}</a>` : ''}</div>` : ''}</div></div>
      <div class="actions">${actions}</div></header>`;
// Valget mellom delte turer i Flylogg og klubbpilotene fra kilden. Vises bare for den som har hentet klubbpiloter.
const clubSrcSeg = (src) => `<div class="seg" role="group" aria-label="Turene som vises">${[['fl', 'Delte turer'], ['x', 'Klubbpiloter']]
  .map(([k, t]) => `<button type="button" data-csrc="${k}" class="${k === src ? 'on' : ''}" aria-pressed="${k === src}">${t}</button>`).join('')}</div>`;
const bindClubSrc = () => $$('[data-csrc]').forEach((b) => b.onclick = () => {
  Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: b.dataset.csrc === 'x' ? 'x' : 'fl' }); route();
});
// Kjente flysteder (fra REGISTER og dine egne) som små grå prikker på klubbkartet, med lenke til flystedet
function addKnownSites(map) {
  const seen = new Set();
  for (const s of LAUNCHES) {
    if (seen.has(s.site)) continue;
    seen.add(s.site);
    const m = siteMain(s.site);
    if (!m || m.lat == null) continue;
    L.circleMarker([m.lat, m.lon], { radius: 3.5, color: '#5D717E', weight: 1, fillColor: '#B4C2CB', fillOpacity: 0.9 })
      .bindTooltip(esc(m.siteName || m.name || '')).on('click', () => { location.hash = '#/flysted/' + encodeURIComponent(s.site); }).addTo(map);
  }
}

// Klubb med klubbpilotene fra kilden: tallene for én klubb og ett år, bare for den som har hentet pilotene.
// Turene derfra har ikke XC-poeng eller høyde, så topplistene bygger på timer, turer og distanse.
// Klubbkartet tilpasses startstedene og kan vises i fullskjerm. Er kartet ikke flyttet, tilpasses det på nytt når
// størrelsen endres, så startstedene fyller skjermen. Musehjulet zoomer med Ctrl (⌘) eller i fullskjerm, som på de andre kartene.
function clubMapFit(map, pts) {
  let fitted = null;
  const fit = () => {
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [25, 25], maxZoom: 10, animate: false }); else map.setView([68.6, 16.5], 8, { animate: false });
    fitted = { c: map.getCenter(), z: map.getZoom() };
  };
  fit();
  // Siden kan tegnes på nytt (temabytte, ny logo) før tidsavbruddet kommer. Da er kartet fjernet, og Leaflet feiler.
  let gone = false;
  const box = $('#cmapbox');
  mapFullscreen($('#cmap'), map, box, () => setTimeout(() => {
    if (gone) return;
    const same = fitted && map.getZoom() === fitted.z && map.project(map.getCenter()).distanceTo(map.project(fitted.c)) < 3;
    map.invalidateSize({ animate: false });
    if (same) fit();
  }));
  cleanup.push(() => { gone = true; map.remove(); });
}

// Bokmerket henter ikke dine egne turer. I din egen klubb legges de derfor til fra loggen din, i samme form som
// klubbturene. Turer som likevel finnes blant klubbturene, telles bare én gang.
const ME = 'meg';
const ownClubFlights = (year, trips) => Store.allFlights().then((l) => l.filter((f) => isMine(f) && f.date?.startsWith(year) && !trips.has(String(f.extRef?.tripId || ''))).map((f) => ({
  own: f, id: f.id, pilotId: ME, pilot: pilotName(f), date: f.date, time: f.start ? fmtClock(f.start) : '', takeoff: f.siteId ? siteName(f.siteId) : startLabel(f.launchName) || '',
  distanceKm: flightKm(f), durationSec: f.duration || 0, cls: f.category })));
// Startstedene med dine turer lagt til: samme startsted-ID eller navn, eller nærmeste innen 500 m
function addOwnSites(used, own) {
  const seen = new Set();
  for (const { own: f, takeoff } of own) {
    const m = f.siteId ? siteMain(f.siteId) : null, pos = m && m.lat != null ? { lat: +m.lat, lon: +m.lon } : null;
    const near = () => pos && used.map((u) => [u, u.lat == null ? Infinity : Analysis.dist(pos, u)]).filter(([, d]) => d <= 500).sort((a, b) => a[1] - b[1])[0]?.[0];
    let u = (f.extRef?.startId && used.find((v) => String(v.startId) === String(f.extRef.startId))) || used.find((v) => v.name && v.name === takeoff) || near();
    if (!u) { u = { startId: null, name: takeoff || 'Ukjent', n: 0, pilots: 0, lat: pos?.lat ?? null, lon: pos?.lon ?? null }; used.push(u); }
    u.n++;
    if (!seen.has(u)) { seen.add(u); u.pilots++; }
  }
  return used;
}

// Hvor mange rader Siste turer viser om gangen, og hvor lenge siden klubbturene sist ble hentet med bokmerket
const RECENT_ROWS = 20;
// Startstedet til en klubbtur lenker til flystedet det er koblet til (prefs.extSites), en egen tur til sitt eget flysted
// Startstedet hos kilden: flystedet det er koblet til, ellers siden for startstedet (#/flysted/fl-<id>)
const extStartHref = (startId) => siteHrefOf(flSiteMap()[startId]) || (/^\d{1,9}$/.test(String(startId ?? '')) ? '#/flysted/fl-' + startId : null);
const xSiteHref = (f) => (f.own ? siteHrefOf(f.own.siteId) : extStartHref(f.startId));
// Startstedet til en tur i dagsvisningen: flystedet i Flylogg, ellers startstedet hos kilden for klubbturer
const flightSiteHref = (f) => siteHrefOf(f.siteId) || (f.ext ? extStartHref(f.startId) : '');
const xUsedHref = (u) => (u.startId != null ? extStartHref(u.startId) : null);
const fetchedAgo = (t) => { const h = (Date.now() - t) / 3600e3; return h < 1 ? 'for under en time siden' : h < 48 ? `for ${Math.round(h)} timer siden` : `${fmtDate(new Date(t).toISOString().slice(0, 10))}`; };
async function pageClubExt(cl, join, xclubs, yearArg, stale) {
  const prefs = Store.LS.get('prefs', {});
  const mine = cl.club?.reg?.id ? xclubs.find((c) => c.reg === cl.club.reg.id) : null;
  const x = xclubs.find((c) => String(c.id) === String(prefs.extClub || '')) || mine || xclubs[0];
  view.innerHTML = clubTabs('klubb', xclubs) + '<section class="card"><p class="muted">Henter klubbpilotene …</p></section>';
  // y = '' er alle år (#/klubb/alle): tallene og topplista fra summene per pilot, lista og grafene fra de 20 000 nyeste turene
  const get = async (y) => {
    const [p, f, s] = await Promise.all([Store.ext.pilots(x.id, { stats: '1', ...(y ? { year: y } : {}) }),
      Store.ext.flights({ club: x.id, ...(y ? { from: y + '-00-00', to: y + '-12-31' } : {}), limit: '20000' }), Store.ext.siteStats({ club: x.id, ...(y ? { year: y } : {}) })]);
    const own = x === mine ? await ownClubFlights(y, new Set((f.flights || []).map((v) => String(v.tripId)))) : [];
    const at = (v) => v.date + ' ' + (v.time || '');
    return [p, { ...f, own, flights: [...(f.flights || []), ...own].sort((a, b) => at(b).localeCompare(at(a))) }, addOwnSites((s || []).map((u) => ({ ...u })), own)];
  };
  const myYears = x === mine ? (await Store.allFlights()).filter(isMine).map((f) => (f.date || '').slice(0, 4)) : [];
  let year = yearArg === 'alle' ? '' : /^[12]\d{3}$/.test(yearArg || '') ? String(+yearArg) : String(new Date().getFullYear());
  let [px, fx, used] = await get(year);
  if (stale()) return;
  // Uten år i adressen og uten turer i år: året før som har turer
  if (!yearArg && !fx.flights.length) {
    const y = [...(px.years || []), ...myYears].filter((v) => v && v < year).sort().pop();
    if (y) { year = y; [px, fx, used] = await get(year); if (stale()) return; }
  }
  const years = [...new Set([year, ...(px.years || []), ...myYears])].filter((y) => /^[12]\d{3}$/.test(y)).sort().reverse();
  const inYear = year ? ' ' + year : '';
  const F = fx.flights, P = (px.pilots || []).filter((q) => !q.hidden && q.n > 0), own = fx.own;
  used.sort((a, b) => b.n - a.n);
  const kmOf = (f) => +f.distanceKm || 0, secOf = (f) => +f.durationSec || 0;
  // Startstedet og tida i turtabellene: «Startsted ikke oppgitt» når kilden ikke har det, og antall starter når tida er
  // samlet for flere starter (ført uten spor)
  const siteCell = (f) => (f.takeoff ? nameLink(xSiteHref(f), esc(startLabel(f.takeoff))) : '<span class="muted">Startsted ikke oppgitt</span>');
  const durCell = (f) => (secOf(f) ? fmtDur(secOf(f)) : '') + ((+f.starts || 1) > 1 ? ` <span class="muted small nowrap" title="Samlet tid for ${+f.starts} starter${f.hasTrack ? '' : ', ført uten spor'}">/ ${+f.starts} starter</span>` : '');
  if (own.length) P.push({ id: ME, name: own[0].pilot, n: own.length, days: new Set(own.map((f) => f.date)).size, sec: own.reduce((t, f) => t + secOf(f), 0),
    km: own.reduce((t, f) => t + kmOf(f), 0), maxKm: Math.max(...own.map(kmOf)), maxSec: Math.max(...own.map(secOf)) });
  const tid = (f) => { const t = String(f.tripId ?? String(f.id || '').slice(3)); return /^\d{1,9}$/.test(t) ? t : ''; };
  const tripHref = (f) => (f.own ? '#/tur/' + encodeURIComponent(f.id) : '#/tur/x-' + tid(f));
  const pilotHref = (id) => (id === ME ? '#/turer' : /^fl-\d{1,9}$/.test(id || '') ? `#/klubbpiloter/${id}${year ? '/' + year : ''}` : '#/klubbpiloter');
  const clubName = x.name || x.short || 'klubben';
  const months = MONTHS.map((m, i) => ({ label: m, value: F.filter((f) => +f.date.slice(5, 7) === i + 1).length }));
  const longest = F.filter((f) => kmOf(f) > 0).sort((a, b) => kmOf(b) - kmOf(a)).slice(0, 10);
  const top = (title, key, fmt) => `<div class="top"><h3>${title}</h3><ol>${[...P].filter((q) => q[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 5)
    .map((q) => `<li class="${q.id === ME ? 'mine' : ''}"><div><span><a href="${esc(pilotHref(q.id))}">${esc(q.name)}</a></span><b>${fmt(q[key], q)}</b></div></li>`).join('') || '<li class="muted">Ingen ennå</li>'}</ol></div>`;
  const actions = `${clubSrcSeg('x')}${xclubs.length > 1 ? `<select id="xclub" aria-label="Velg klubb">${xclubs.map((c) => `<option value="${esc(c.id)}" ${c === x ? 'selected' : ''}>${esc(c.name || c.short || c.id)}</option>`).join('')}</select>` : ''}
      <select id="cyear" aria-label="Velg år"><option value="alle" ${year ? '' : 'selected'}>Alle år</option>${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>`;
  // Alle år med flere turer enn lista har plass til: tallene fra summene per pilot, så de ikke kortes ned
  const T = year || !fx.limited ? { n: F.length, sec: F.reduce((t, f) => t + secOf(f), 0), km: F.reduce((t, f) => t + kmOf(f), 0) }
    : P.reduce((t, q) => ({ n: t.n + (q.n || 0), sec: t.sec + (q.sec || 0), km: t.km + (q.km || 0) }), { n: 0, sec: 0, km: 0 });
  const yList = !year && F.length ? (() => { const ys = F.map((f) => f.date.slice(0, 4)).filter((y) => y > '1900').sort(); const a = +ys[0], b = +ys[ys.length - 1]; return Array.from({ length: Math.min(15, b - a + 1) }, (_, i) => String(b - Math.min(15, b - a + 1) + 1 + i)); })() : [];

  view.innerHTML = `${clubTabs('klubb', xclubs)}
    ${x === mine ? clubHead(cl, actions) : `<header class="page-head"><div><div class="crumbs">Klubb › Klubbpiloter</div><h1>${esc(clubName)}</h1></div><div class="actions">${actions}</div></header>`}
    <section class="kpis">
      ${kpi('Turer', num(T.n), year ? `sesongen ${year}` : 'alle år')}
      ${kpi('Flytid', hours(T.sec) + ' t', x === mine && year ? goalHtml(cl.club, year, T.sec) : 'alle piloter')}
      ${kpi('Piloter', num(year || !fx.limited ? new Set(F.map((f) => f.pilotId)).size : P.length), `av ${num(x.pilots + (x === mine ? 1 : 0))} i klubben`)}
      ${kpi('Distanse', num(T.km, 0) + ' km', `${nOf(F.filter((f) => kmOf(f) >= 15).length, 'tur', 'turer')} over 15 km${!year && fx.limited ? ' blant de nyeste' : ''}`)}
    </section>
    <section class="card flush" id="xrecent"><div class="card-head pad"><h2>Siste turer${year && year !== String(new Date().getFullYear()) ? ' ' + year : ''}</h2>
        <span class="muted small">${x.lastRun ? `hentet ${esc(fetchedAgo(x.lastRun))}` : 'ikke hentet ennå'}</span><span class="sp"></span>
        <a class="btn sm" href="${esc('#/klubbpiloter?klubb=' + x.id)}">Alle ${num(x.pilots)} pilotene</a></div>
      <div id="xrecentl"></div></section>
    <section class="card flush"><h2 class="pad">Lengste turer${inYear || ', alle år'}</h2>
      ${longest.length ? `<div class="hscroll"><table class="tbl small rows" id="xlong"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th><th>Klasse</th><th class="r">km</th><th class="r">Tid</th></tr></thead><tbody>
        ${longest.map((f) => `<tr class="${f.own ? 'mine' : ''}"><td class="nowrap"><a href="${esc(tripHref(f))}">${extDate(f.date)}</a></td><td data-m="a"><a href="${esc(pilotHref(f.pilotId))}">${esc(f.pilot)}</a></td><td>${siteCell(f)}</td>
          <td>${esc(EXT_CLS[f.cls] || '')}</td><td class="r" data-m="b" data-u="km"><b>${num(kmOf(f), 1)}</b></td><td class="r" data-m="end">${durCell(f)}</td></tr>`).join('')}
      </tbody></table></div>` : `<p class="muted pad">Ingen turer med distanse${year ? ' dette året' : ''}.</p>`}</section>
    <div class="grid2">
      <section class="card">${yList.length ? `<h2>Turer per år</h2>${Charts.bars(yList.map((y) => ({ label: yList.length > 8 ? "'" + y.slice(2) : y, value: F.filter((f) => f.date.startsWith(y + '-')).length })), { unit: 'turer', decimals: 0, name: 'Turer per år' })}${fx.limited ? `<p class="muted small">De ${num(F.length)} nyeste turene.</p>` : ''}` : ''}
        <h2>Turer per måned</h2>${Charts.bars(months, { unit: 'turer', decimals: 0, name: 'Turer per måned' })}
        <p class="muted small">Turene til klubbpilotene i ${esc(clubName)}, hentet fra ${EXT_NAME}${x === mine ? ', og dine egne fra loggen din' : ''}. ${Store.me?.extRead ? 'Hentet av eieren, bare lesing.' : 'Bare du og de som har fått klubbturene i Konto, ser dem.'}</p></section>
      <section class="card flush"><h2 class="pad">Startsteder${inYear || ', alle år'}</h2><div class="fsmap" id="cmapbox"><div id="cmap" class="cmap"></div></div>
        <table class="tbl small">${used.slice(0, 4).map((u) => `<tr><td>${nameLink(xUsedHref(u), esc(startLabel(u.name) || ''))}</td><td class="r muted">${nOf(u.pilots, 'pilot', 'piloter')}</td><td class="r">${nOf(u.n, 'tur', 'turer')}</td></tr>`).join('')}</table>
        <p class="muted small pad2">Oransje: startstedene som ble brukt${year ? ' i ' + year : ''}, større jo flere turer. Grå: andre kjente flysteder.</p></section>
    </div>
    ${join}
    <section class="card"><h2>${year ? `Sesongens toppliste <span class="muted small">${year}</span>` : 'Toppliste <span class="muted small">alle år</span>'}</h2>
      <div class="tops" id="xtops">
        ${top('Flest timer', 'sec', (v) => hours(v) + ' t')}
        ${top('Flest turer', 'n', (v, q) => `${nOf(v, 'tur', 'turer')} · ${nOf(q.days, 'dag', 'dager')}`)}
        ${top('Lengste distanse', 'maxKm', (v) => num(v, 1) + ' km')}
        ${top('Lengste tur', 'maxSec', (v) => fmtDur(v))}
        ${top('Mest distanse i alt', 'km', (v) => num(v, 0) + ' km')}
        <div class="top"><h3>Mest brukte startsteder</h3><ol>${used.slice(0, 5).map((u) => `<li><div><span>${nameLink(xUsedHref(u), esc(startLabel(u.name) || ''))}</span><b>${nOf(u.n, 'tur', 'turer')}</b></div></li>`).join('') || '<li class="muted">Ingen ennå</li>'}</ol></div>
      </div></section>`;

  bindClubSrc(); bindJoin(); autoDarkLogos();
  clubStatsNote(stale);
  // Siste turer: de nyeste først, som en tabell. Flere rader legges til med knappen, uten å hente noe nytt.
  let shown = RECENT_ROWS;
  const recentRows = () => {
    const l = F.slice(0, shown), box = $('#xrecentl');
    if (!box) return;
    box.innerHTML = l.length ? `<div class="hscroll"><table class="tbl small rows" id="xrecentt"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th><th>Klasse</th><th class="r">km</th><th class="r">Tid</th></tr></thead><tbody>
        ${l.map((f) => `<tr class="${f.own ? 'mine' : ''}"><td class="nowrap"><a href="${esc(tripHref(f))}">${extDate(f.date)}</a>${/^\d{1,2}:\d{2}$/.test(f.time || '') ? ` <span class="muted">${esc(f.time)}</span>` : ''}</td>
          <td data-m="a"><a href="${esc(pilotHref(f.pilotId))}">${esc(f.pilot)}</a></td><td>${siteCell(f)}</td><td>${esc(EXT_CLS[f.cls] || '')}</td>
          <td class="r" data-m="b" data-u="km">${kmOf(f) ? num(kmOf(f), 1) : ''}</td><td class="r" data-m="end">${durCell(f)}</td></tr>`).join('')}
      </tbody></table></div>${F.length > shown ? `<p class="pad"><button type="button" class="btn sm" id="xrecentm">Vis flere (${num(Math.min(RECENT_ROWS, F.length - shown))} til)</button> <span class="muted small">${num(shown)} av ${num(F.length)}</span></p>` : ''}`
      : `<p class="muted pad">Ingen turer${inYear ? ' i' + inYear : ''}.</p>`;
    const more = $('#xrecentm');
    if (more) more.onclick = () => { shown += RECENT_ROWS; recentRows(); };
  };
  recentRows();
  $('#cyear').onchange = (e) => { location.hash = '#/klubb/' + e.target.value; };
  const xs = $('#xclub');
  if (xs) xs.onchange = () => { const c = xclubs.find((v) => String(v.id) === xs.value); Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extClub: c ? String(c.id) : '' }); route(); };
  const map = L.map('cmap');
  standardLayers(map);
  addKnownSites(map);
  const pts = used.filter((u) => u.lat != null).map((u) => {
    L.circleMarker([u.lat, u.lon], { radius: 5 + Math.min(12, Math.sqrt(u.n) * 2.5), color: '#12354A', weight: 1.5, fillColor: '#F28B3D', fillOpacity: 0.9 })
      .bindTooltip(esc(`${u.name || ''}: ${nOf(u.n, 'tur', 'turer')}, ${nOf(u.pilots, 'pilot', 'piloter')}`)).addTo(map);
    return [u.lat, u.lon];
  });
  clubMapFit(map, pts);
}

// Hvor mange av klubbsporene som er analysert. Analysen går av seg selv på serveren (src/trackstats.js), så siden
// viser bare framdriften, og teller på nytt hvert halve minutt så lenge den står åpen. Vises bare når det er spor igjen.
async function clubStatsNote(stale) {
  let c;
  try { c = await ExtStats.count(); } catch { return; }
  if (stale() || !c.tracks || c.done >= c.tracks) return;
  const first = view.querySelector('section.card');
  if (!first) return;
  const text = (d) => `${num(d.done)} av ${num(d.tracks)} klubbspor er analysert (${num(Math.floor((100 * d.done) / d.tracks))} %).`;
  first.insertAdjacentHTML('beforebegin', `<section class="card" id="xsclub"><p><span class="small" id="xscn">${text(c)}</span></p>
    <p class="muted small">Sporene analyseres av seg selv på serveren, noen hvert minutt, og de fra Kråbøl, Sollifjellet og Bjerkvik først. Analysen gir avgang, høyde og termikk for hver tur, og brukes i statistikk, debrief og sammenligningen med været.</p></section>`);
  const tick = async () => {
    if (stale() || !$('#xscn')) return;
    try { const d = await ExtStats.count(); if (stale() || !$('#xscn')) return; $('#xscn').textContent = d.done >= d.tracks ? `Alle ${num(d.tracks)} klubbspor er analysert.` : text(d); if (d.done >= d.tracks) return; } catch { /* prøver igjen */ }
    setTimeout(tick, 30e3);
  };
  setTimeout(tick, 30e3);
}

// Klubbens timemål for året (satt av eieren under «Endre klubben»), med hvor langt de delte turene har kommet
function goalHtml(club, year, sec) {
  const goal = club?.goalHours;
  if (!goal || year !== String(new Date().getFullYear())) return 'alle piloter';
  const h = sec / 3600, left = Math.max(0, goal - h);
  return `<progress class="goal" max="${goal}" value="${Math.min(h, goal)}" aria-label="${num(h, 0)} av ${num(goal)} timer"></progress>
    ${left ? `mål ${num(goal)} t, ${num(left, 0)} t igjen` : `målet på ${num(goal)} t er nådd`}`;
}
async function pageClub(yearArg) {
  const stale = pageToken();
  loadClubList();
  let cl = { club: null, members: [] };
  const allP = Store.allFlights(), xP = Store.ext.clubs().catch(() => []);
  allP.catch(() => {}); // brukes ikke når klubbpilotene vises
  try { cl = await Store.club.get(); } catch { /* vises uten klubbinfo */ }
  const join = cl.club ? '' : await joinCard();
  // Klubbpilotene fra kilden finnes bare hos den som har hentet dem, og kan da vises i stedet for de delte turene
  const xclubs = (await xP).filter((c) => c.pilots > 0);
  if (stale()) return;
  // Har du hentet klubbpiloter, viser klubbsiden dem som standard (alle i klubben, ikke bare brukerne av Flylogg).
  // «Delte turer» velges i bryteren øverst, og valget huskes.
  // ?klubb=<id> (fra profilen til en pilot) velger klubben og viser klubbpilotene
  const qClub = new URLSearchParams(location.hash.split('?')[1] || '').get('klubb');
  if (qClub && xclubs.some((c) => String(c.id) === qClub)) Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extClub: qClub, clubSrc: 'x' });
  if (xclubs.length && (Store.LS.get('prefs', {}).clubSrc ?? 'x') === 'x') return pageClubExt(cl, join, xclubs, yearArg, stale);
  const everything = await allP;
  if (stale()) return;
  const all = everything.filter(shared);
  const minePrivate = everything.filter((f) => isMine(f) && !shared(f)).length;
  const years = [...new Set(all.map((f) => f.date.slice(0, 4)))].sort().reverse();
  if (!years.length) years.push(String(new Date().getFullYear())); // ingen delte turer ennå
  const year = years.includes(yearArg) ? yearArg : years[0];
  const season = all.filter((f) => f.date.startsWith(year));
  const pilotsN = new Set(season.map(pilotKey)).size;
  const seasonSec = season.reduce((s, f) => s + (f.duration || 0), 0);
  const members = new Set(all.map(pilotKey)).size;

  // Topplister for sesongen
  const byPilot = new Map();
  season.forEach((f) => { const k = pilotKey(f); if (!byPilot.has(k)) byPilot.set(k, { name: pilotName(f), me: isMine(f), href: pilotHrefOf(f), l: [] }); byPilot.get(k).l.push(f); });
  const P = [...byPilot.values()].map((p) => {
    const pts = p.l.map((f) => f.stats?.score?.points || 0).sort((a, b) => b - a);
    return { ...p, xc: pts.slice(0, 6).reduce((s, v) => s + v, 0), n: p.l.length, days: new Set(p.l.map((f) => f.date)).size,
      sec: p.l.reduce((s, f) => s + (f.duration || 0), 0), alt: Math.max(0, ...p.l.map((f) => f.stats?.maxAlt || 0)), km: Math.max(0, ...p.l.map(flightKm)) };
  });
  const top = (title, key, fmt, sub) => `<div class="top"><h3>${title}</h3><ol>${[...P].filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 5)
    .map((p) => `<li class="${p.me ? 'mine' : ''}"><div><span>${nameLink(p.href, esc(p.name))}</span><b>${fmt(p[key], p)}</b></div></li>`).join('') || '<li class="muted">Ingen ennå</li>'}</ol>${sub || ''}</div>`;
  const siteCount = new Map(); season.forEach((f) => f.siteId && siteCount.set(f.siteId, (siteCount.get(f.siteId) || 0) + 1));
  const topSites = [...siteCount.entries()].sort((a, b) => b[1] - a[1]);
  const months = MONTHS.map((m, i) => ({ label: m, value: season.filter((f) => +f.date.slice(5, 7) === i + 1).length }));
  const recent = sortFlights([...all]).slice(0, 6);
  // Lengste turer siste dager (som forsiden til kilden). Finnes ingen, utvides vinduet.
  const lastN = (() => {
    for (const d of [7, 30, 90, 365]) {
      const from = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
      const l = all.filter((f) => f.date >= from && flightKm(f) > 0).sort((a, b) => flightKm(b) - flightKm(a)).slice(0, 10);
      if (l.length) return { d, l };
    }
    return { d: 0, l: [] };
  })();

  view.innerHTML = `${clubTabs('klubb', xclubs)}
    ${clubHead(cl, `${xclubs.length ? clubSrcSeg('fl') : ''}<span class="muted">${nOf(members, 'pilot', 'piloter')} med delte turer</span>
      <select id="cyear" aria-label="Velg år">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>`)}
    <section class="kpis">
      ${kpi('Turer', num(season.length), `sesongen ${year}`)}
      ${kpi('Flytid', hours(seasonSec) + ' t', goalHtml(cl.club, year, seasonSec))}
      ${kpi('Piloter', num(pilotsN), 'som har fløyet i år')}
      ${kpi('XC totalt', num(season.reduce((s, f) => s + flightKm(f), 0), 0) + ' km', `${nOf(season.filter((f) => flightKm(f) >= 15).length, 'tur', 'turer')} over 15 km`)}
    </section>
    ${join}
    <section class="card flush"><h2 class="pad">Lengste turer${lastN.d === 365 ? ' siste år' : lastN.d ? ` siste ${lastN.d} dager` : ''}</h2>
      ${lastN.l.length ? `<table class="tbl small"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th><th>Type</th><th class="r">km</th><th class="r">Tid</th></tr></thead><tbody>
        ${lastN.l.map((f) => `<tr data-href="#/tur/${f.id}" class="${isMine(f) ? 'mine' : ''}"><td class="nowrap">${tripLink(f.id, fmtDate(f.date))}</td><td>${nameLink(pilotHrefOf(f), esc(pilotName(f)))}</td><td>${nameLink(siteHrefOf(f.siteId), flightTitle(f))}</td><td>${catBadge(f.category)} ${esc(f.stats?.score?.type || '')}</td><td class="r"><b>${num(flightKm(f), 1)}</b></td><td class="r">${fmtDur(f.duration)}</td></tr>`).join('')}
      </tbody></table>` : '<p class="muted pad">Ingen delte turer med distanse det siste året.</p>'}</section>
    <div class="grid2">
      <section class="card"><h2>Turer per måned</h2>${Charts.bars(months, { unit: 'turer', decimals: 0, name: 'Turer per måned' })}
        <p class="muted small">Bare turer som er delt med klubben eller offentlig, telles.${minePrivate ? ` ${minePrivate} av dine turer er private og er ikke med. Synligheten endrer du på hver tur.` : ''}</p></section>
      <section class="card flush"><h2 class="pad">Startsteder ${year}</h2><div class="fsmap" id="cmapbox"><div id="cmap" class="cmap"></div></div>
        <table class="tbl small">${topSites.slice(0, 4).map(([s, n]) => `<tr><td>${nameLink(siteHrefOf(s), esc(siteName(s)))}</td><td class="r muted">${siteMain(s)?.ele != null ? num(siteMain(s).ele) + ' m' : ''}</td><td class="r">${nOf(n, 'tur', 'turer')}</td></tr>`).join('')}</table>
        <p class="muted small pad2">Oransje: startstedene som ble brukt i ${year}, større jo flere turer. Grå: andre kjente flysteder.</p></section>
    </div>
    ${clubMembersCard(cl)}
    <section class="card"><h2>Sesongens toppliste <span class="muted small">${year}</span></h2>
      <div class="tops">
        ${top('Topp XC', 'xc', (v) => num(v, 1) + ' p', '<p class="muted small">Sum av de 6 beste turene, XContest-poeng.</p>')}
        ${top('Lengste tur', 'km', (v) => num(v, 1) + ' km')}
        ${top('Flest turer', 'n', (v, p) => `${nOf(v, 'tur', 'turer')} · ${nOf(p.days, 'dag', 'dager')}`)}
        ${top('Flest timer', 'sec', (v) => hours(v) + ' t')}
        ${top('Høyest', 'alt', (v) => num(v) + ' m')}
        <div class="top"><h3>Mest brukte startsteder</h3><ol>${topSites.slice(0, 5).map(([s, n]) => `<li><div><span>${nameLink(siteHrefOf(s), esc(siteName(s)))}</span><b>${nOf(n, 'tur', 'turer')}</b></div></li>`).join('')}</ol></div>
      </div></section>
    <section class="card flush"><h2 class="pad">Siste turer</h2>
      <div class="recent">${recent.map((f) => `<a href="#/tur/${f.id}"><b>${esc(pilotName(f))}</b><span>${flightTitle(f)} · ${fmtDate(f.date)}${f.start ? ', ' + fmtClock(f.start) : ''}</span>
        <em>${fmtDur(f.duration)}${flightKm(f) ? ' · ' + num(flightKm(f), 1) + ' km XC' : ''}</em></a>`).join('')}</div></section>
    <section class="card flush"><div class="card-head pad"><h2>Alle turer</h2><span class="sp"></span>
        <select id="fper" aria-label="Periode">${Object.entries(PERIODS).map(([k, v]) => `<option value="${k}" ${k === clubState.period ? 'selected' : ''}>${v === 'Sesongen' ? 'Sesongen ' + year : v}</option>`).join('')}</select>
        <select id="fcat" aria-label="Gren"><option value="">Alle grener</option>${Object.keys(CATS).map((c) => `<option ${c === clubState.cat ? 'selected' : ''}>${c}</option>`).join('')}</select>
        <select id="fsite" aria-label="Startsted"><option value="">Alle startsteder</option>${[...new Set(all.map((f) => f.siteId).filter(Boolean))].sort((a, b) => siteName(a).localeCompare(siteName(b), 'nb')).map((s) => `<option value="${esc(s)}" ${s === clubState.site ? 'selected' : ''}>${esc(siteName(s))}</option>`).join('')}</select>
        <select id="fpil" aria-label="Pilot"><option value="">Alle piloter</option>${[...new Map(all.map((f) => [pilotKey(f), pilotName(f)])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'nb')).map(([k, n]) => `<option value="${esc(k)}" ${k === clubState.pilot ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      </div><div id="clist"></div></section>`;

  $('#cyear').onchange = (e) => { location.hash = '#/klubb/' + e.target.value; };
  bindClubSrc(); bindClubEdit(cl); bindJoin(); autoDarkLogos(); clubStatsNote(stale);
  const map = L.map('cmap');
  standardLayers(map);
  addKnownSites(map);
  const pts = topSites.filter(([s]) => siteMain(s)?.lat != null).map(([s, n]) => { const m = siteMain(s); L.circleMarker([m.lat, m.lon], { radius: 5 + Math.min(12, Math.sqrt(n) * 2.5), color: '#12354A', weight: 1.5, fillColor: '#F28B3D', fillOpacity: 0.9 }).bindTooltip(`${esc(m.siteName)}: ${nOf(n, 'tur', 'turer')}`).addTo(map); return [m.lat, m.lon]; });
  clubMapFit(map, pts);

  const COLS = [['date', 'Start'], ['pilot', 'Pilot'], ['site', 'Startsted'], ['type', 'Type'], ['km', 'Distanse', 'r'], ['points', 'Poeng', 'r'], ['dur', 'Flytid', 'r'], ['glider', 'Vinge']];
  const val = {
    date: (f) => f.date + String(f.start || 0).padStart(15, '0'), pilot: pilotName, site: (f) => flightTitle(f), type: (f) => f.stats?.score?.type || '',
    km: flightKm, points: (f) => f.stats?.score?.points || 0, dur: (f) => f.duration || 0, glider: (f) => (wingById(f.wingId) || {}).name || f.gliderInFile || '',
  };
  function renderList() {
    const cut = clubState.period === 'season' ? null : clubState.period === 'all' ? 0 : Date.now() - +clubState.period * 864e5;
    let l = all.filter((f) => (cut == null ? f.date.startsWith(year) : Date.parse(f.date) >= cut)
      && (!clubState.cat || f.category === clubState.cat) && (!clubState.site || f.siteId === clubState.site) && (!clubState.pilot || pilotKey(f) === clubState.pilot));
    const v = val[clubState.sort];
    l.sort((a, b) => { const x = v(a), y = v(b); return (typeof x === 'string' ? x.localeCompare(y, 'nb') : x - y) * clubState.dir; });
    const T = totals(l);
    $('#clist').innerHTML = `<p class="muted small pad2">${nOf(l.length, 'tur', 'turer')} · ${hours(T.sec)} timer · ${num(T.km, 0)} km XC · ${nOf(new Set(l.map(pilotKey)).size, 'pilot', 'piloter')}. Klikk på en kolonne for å sortere.</p>
      <div class="hscroll"><table class="tbl clubtbl"><thead><tr><th>#</th>${sortHead(COLS, clubState, 's')}<th></th></tr></thead><tbody>
      ${l.slice(0, clubState.shown).map((f, i) => `<tr class="${isMine(f) ? 'mine' : ''}"><td class="muted">${i + 1}</td><td>${fmtDate(f.date)}${f.start ? ` <span class="muted">${fmtClock(f.start)}</span>` : ''}</td>
        <td><b>${nameLink(pilotHrefOf(f), esc(pilotName(f)))}</b></td><td>${nameLink(siteHrefOf(f.siteId), flightTitle(f))}</td><td>${catBadge(f.category)} ${esc(f.stats?.score?.type || (f.track ? '' : 'uten spor'))}</td>
        <td class="r">${flightKm(f) ? num(flightKm(f), 2) + ' km' : '–'}</td><td class="r"><b>${f.stats?.score ? num(f.stats.score.points, 2) : '–'}</b></td><td class="r">${fmtDur(f.duration)}</td>
        <td>${esc(val.glider(f))}</td><td class="nowrap"><a href="#/tur/${f.id}">Åpne</a>${f.track ? ` · <a href="#/dag/${f.date}">Dagen</a>` : ''}</td></tr>`).join('')}
      </tbody></table></div>
      ${l.length > clubState.shown ? `<p class="pad2"><button class="btn sm" id="more">Vis ${Math.min(40, l.length - clubState.shown)} til</button></p>` : ''}`;
    $$('#clist [data-s]').forEach((b) => b.onclick = () => { const focus = keepFocus($('#clist')); sortClick(clubState, b.dataset.s, ['pilot', 'site', 'glider', 'type']); saveClubList(); renderList(); focus(); });
    const more = $('#more'); if (more) more.onclick = () => { clubState.shown += 40; renderList(); };
  }
  [['#fper', 'period'], ['#fcat', 'cat'], ['#fsite', 'site'], ['#fpil', 'pilot']].forEach(([s, k]) => $(s).onchange = (e) => { clubState[k] = e.target.value; clubState.shown = 40; if (k === 'period') saveClubList(); renderList(); });
  renderList();
}

export { pilotName, pilotKey, STATS_VIS, pageUsers, pageStatus, pagePilots, extStartHref, flightSiteHref, pageClub };
