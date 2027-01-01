// Flylogg: kilden: klubbpiloter, vingeregisteret og flystedene der.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { pacer } from './pace.js';
import { appState } from './state.js';
import { $, $$, MONTHS, esc, fmtDate, fmtDur, hours, kpi, nOf, num, toast, view } from './base.js';
import { LAUNCHES, loadSites, nearest, siteMain, startLabel } from './sites.js';
import { applyOwnedWings, figure3d, myName, harness3d, ensureWing, matchGliders, wingLink, wings } from './wings.js';
import { fillWingFacts } from './wingfacts.js';
import { fillMarket } from './market.js';
import { fillModelMaker, makerHref, pageMaker, pageMakers } from './makers.js';
import { pageWhoFlies, whereCard } from './whoflies.js';
import { APP_NAME, EXT_NAME, IN_APP, OWN, REG_CLUBS, linkTo, mapLink, ownOnly } from './links.js';
import { EXT, buildCandidate, fileHints, manualMatch, saveCandidate } from './import.js';
import { cleanup, flRunning, keepFocus, pageToken, route } from './router.js';
import { bindFolds, catBadge, photoIcon, cbx, defaultVis, extPilotOf, firstVisChoice, flightKm, foldCard, isMine, myFlights, pageTabs, pilotTabs, usersTable } from './common.js';
import { mHide, airTogether, togetherCell } from './overview.js';
import { LIST_FIRST, drawRest } from './flights.js';
import { markShared, shareKey } from './pgapp.js';
import { extStartHref } from './club.js';
import { savePhoto } from './photos.js';

// ---------- Kilden (bokmerke til de har et API) ----------
// Opprinnelsen, forsiden og lenkene til kilden står i oppsettet (ext i js/sources.js). Uten oppsettet godtas ingen
// meldinger fra bokmerket (opprinnelsen blir siden selv), og lenkene blir borte.
const FL = window.Src.get('ext.origin') || location.origin;
const flUrl = (id) => window.Src.url('ext.links.trip', { id });
const flStartUrl = (id, country = '') => window.Src.url('ext.links.start', { id: encodeURIComponent(id), country: encodeURIComponent(country) });
// «2026-10-30 15:44» er lokal tid
const flTime = (s) => { const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})/.exec(s || ''); const t = m ? new Date(`${m[1]}T${m[2].padStart(2, '0')}:${m[3]}:00`).getTime() : NaN; return Number.isFinite(t) ? t : null; };
// Kilden godtar datoer som «2024-01-00»: slike turer kan ikke lagres før datoen er rettet der
const flDate = (s) => { const d = String(s || '').slice(0, 10); return /^(19[89]\d|20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : null; }; // også «0001-01-01» finnes der
// Teksten uten HTML: alt fra «<» til «>» fjernes, og ingen «<» blir stående
const noTags = (t) => String(t || '').split('<').map((p, i) => (i ? p.slice(p.indexOf('>') + 1) : p)).join('').replaceAll('>', '');
// Notatet: beskrivelsen uten statistikken GpsDump legger inn, pluss det private notatet
const flNotes = (x) => [noTags(x.description).replace(/&lt;|&gt;/g, '').replace(/\s*(\d{4}-\d{2}-\d{2}\s*)?(pre\s*)?Flight statistics[\s\S]*$/i, '').trim(),
  x.privateNote ? `Privat notat fra ${EXT_NAME}: ` + String(x.privateNote).trim() : ''].filter(Boolean).join('\n\n').slice(0, 4000);
const flCat = (x) => (x.tandem ? 'TANDEM' : x.cls === 'SPG' ? 'SPG' : x.cls === 'HG' ? 'HG' : 'PG');
const flSiteMap = () => Store.LS.get('prefs', {}).extSites || {};

// ---------- Klubbpiloter: andre piloters turer fra kilden (bare for meg) ----------
// Kilden har noen turer uten dag eller måned (0000-00-00, 2000-00-00)
const extDate = (d) => !d ? '' : !/-00/.test(d) ? fmtDate(d) : /^0000/.test(d) ? 'ukjent dato' : d.slice(0, 4);
// Landene hos kilden (country_id), kontrollert mot posisjonen til startstedene i flystedsdatabasen. Andre vises som «Land <id>».
const FL_COUNTRY = { 160: 'Norge', 203: 'Sverige', 57: 'Danmark', 72: 'Finland', 98: 'Island', 201: 'Svalbard', 81: 'Tyskland', 204: 'Sveits', 14: 'Østerrike',
  73: 'Frankrike', 105: 'Italia', 195: 'Spania', 171: 'Portugal', 215: 'Tyrkia', 56: 'Tsjekkia', 170: 'Polen', 189: 'Slovakia', 97: 'Ungarn', 53: 'Kroatia',
  27: 'Bosnia-Hercegovina', 2: 'Albania', 126: 'Nord-Makedonia', 80: 'Georgia', 193: 'Sør-Afrika', 110: 'Kenya', 30: 'Brasil', 47: 'Colombia', 43: 'Chile',
  54: 'Cuba', 60: 'Den dominikanske republikk', 223: 'USA', 38: 'Canada', 13: 'Australia', 209: 'Thailand', 100: 'Indonesia', 99: 'India', 101: 'Iran', 104: 'Israel',
  84: 'Hellas', 138: 'Mexico', 144: 'Marokko', 190: 'Slovenia', 33: 'Bulgaria', 149: 'Nepal', 174: 'Réunion', 153: 'New Zealand', 76: 'Fransk Polynesia',
  221: 'De forente arabiske emirater', 222: 'Storbritannia', 242: 'Serbia', 243: 'Montenegro', 150: 'Nederland', 10: 'Argentina', 167: 'Peru', 175: 'Romania',
  141: 'Monaco', 129: 'Malaysia', 117: 'Latvia', 51: 'Costa Rica', 62: 'Ecuador', 220: 'Ukraina', 230: 'Vietnam', 113: 'Sør-Korea', 107: 'Japan',
  89: 'Guatemala', 82: 'Ghana', 85: 'Grønland', 26: 'Bolivia', 115: 'Kirgisistan', 123: 'Litauen', 168: 'Filippinene', 147: 'Namibia', 5: 'Andorra',
  55: 'Kypros', 161: 'Oman', 162: 'Pakistan', 11: 'Armenia', 109: 'Kasakhstan', 21: 'Belgia', 103: 'Irland', 206: 'Taiwan', 127: 'Madagaskar', 102: 'Irak',
  96: 'Hongkong', 95: 'Honduras', 70: 'Færøyene', 229: 'Venezuela', 44: 'Kina', 142: 'Mongolia', 63: 'Egypt', 132: 'Malta', 219: 'Uganda', 108: 'Jordan',
  136: 'Mauritius', 71: 'Fiji', 64: 'El Salvador', 207: 'Tadsjikistan', 15: 'Aserbajdsjan', 122: 'Liechtenstein', 208: 'Tanzania', 148: 'Nauru',
  172: 'Puerto Rico', 176: 'Russland', 6: 'Angola' };
const flCountry = (id) => FL_COUNTRY[id] || (id ? `Land ${id}` : 'Ukjent land');
const EXT_CLS = { PG: 'PG', SPG: 'SPG', PPG: 'Paramotor', 'PPG-T': 'Paramotor tandem', HG: 'Hang', HG2: 'Hang (stiv vinge)', SEIL: 'Seilfly', BALLONG: 'Ballong', TANDEM: 'PG tandem', ANNET: 'Annet' };
// Posisjon for startsteder uten koordinater, fra første punkt i sporene. Serveren leser høyst 150 eldre spor per kall.
async function estimateSites(say) {
  let read = 0;
  for (let k = 0; k < 200; k++) {
    let r;
    try { r = await Store.ext.estimateSites(); } catch { return; }
    read += r.read || 0;
    if (read) say(`Regner ut startsteder fra sporene … ${num(read)} spor lest`);
    if (!r.left) return r;
  }
}
// Kvalitetsflaggene for alle klubbturene (src/quality.js), talt per pilot på serveren. Andelen av alle turene.
const QUALITY_TEXT = [['track', `Har spor hos ${EXT_NAME}`], ['saved', 'Sporet er lagret her'], ['noTrack', `${EXT_NAME} hadde ikke spor likevel`],
  ['dateFromTrack', 'Dato hentet fra sporet'], ['dateUnknown', 'Ukjent måned eller dag'], ['noTime', 'Uten klokkeslett'], ['copy', 'Registrert flere ganger'],
  ['unknownClass', 'Ukjent klasse'], ['noSite', 'Uten startsted'], ['noDuration', 'Uten flytid'],
  ['durFromTrack', 'Flytid hentet fra sporet'], ['durDiff', 'Flytiden i sporet er en annen'], ['trackUnread', 'Sporet kunne ikke leses']];
const qualityCard = (q) => (!q || !q.n ? '' : `<section class="card flush"><div class="card-head pad"><h2>Datakvalitet <span class="muted">(${num(q.n)} turer)</span></h2></div>
  <p class="muted small pad">Hvor mange av turene som har hvert merke. Merkene regnes ut av databasen fra turen selv, så de følger med når turen endres. De tre siste sammenligner med analysen av sporet.${q.missing ? ` ${num(q.missing)} piloter er ikke talt ennå, og telles i bakgrunnen.` : ''}</p>
  <div class="hscroll"><table class="tbl small"><thead><tr><th>Merke</th><th class="r">Turer</th><th class="r">Andel</th></tr></thead><tbody>
    ${QUALITY_TEXT.map(([k, t]) => `<tr><td>${t}</td><td class="r">${num(q[k] || 0)}</td><td class="r">${num(((q[k] || 0) / q.n) * 100, 1)} %</td></tr>`).join('')}
  </tbody></table></div></section>`);
async function pageClubIssues() {
  view.innerHTML = '<section class="card"><p class="muted">Sjekker avvik …</p></section>';
  const x = await Store.ext.issues();
  const noPos = (x.nocoord || []).filter((s) => s.lat == null);
  const head = `<header class="page-head"><div><div class="crumbs"><a href="#/klubb">Klubb</a> › <a href="#/klubbpiloter">Piloter</a></div><h1>Avvik</h1></div><span class="muted">det vi har, mot det ${EXT_NAME} har</span></header>`;
  const flTable = (l, extra) => `<div class="hscroll"><table class="tbl small"><thead><tr><th>Dato</th><th>Pilot</th><th>Startsted</th>${extra ? `<th>${extra[0]}</th>` : ''}<th></th></tr></thead><tbody>
    ${l.slice(0, 300).map((f) => `<tr><td class="nowrap"><a href="#/tur/x-${esc(f.tripId)}">${extDate(f.date)}</a> <span class="muted">${esc(f.time || '')}</span></td><td><a href="#/klubbpiloter/${f.pilotId}">${esc(f.pilot)}</a></td><td>${esc(startLabel(f.takeoff) || '–')}</td>
      ${extra ? `<td>${extra[1](f)}</td>` : ''}<td><a class="small" href="${esc(f.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a></td></tr>`).join('')}</tbody></table></div>
    ${l.length > 300 ? `<p class="muted small pad">Viser 300 av ${num(l.length)}.</p>` : ''}`;
  const byPilot = (l) => { const m = new Map(); l.forEach((f) => m.set(f.pilot, (m.get(f.pilot) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${esc(n)} ${num(c)}`).join(' · '); };
  const sec = (title, n, body, note, btn) => `<section class="card flush"><div class="card-head pad"><h2>${title} <span class="muted">(${num(n)})</span></h2><span class="sp"></span>${btn || ''}</div>
    <p class="muted small pad">${note}</p>${n ? body : '<p class="pad">Ingen.</p>'}</section>`;
  const plList = (l) => `<p class="pad">${l.map((p) => `<a href="#/klubbpiloter/${p.id}">${esc(p.name)}</a> <a class="small" href="${esc(p.url)}" target="_blank" rel="noopener">↗</a>`).join(' · ')}</p>`;
  view.innerHTML = head + `
    <div class="kpis">${kpi('Spor mangler', num(x.missing.length), 'hentes ved neste kjøring')}${kpi('Tomme spor', num(x.empty.length), `${EXT_NAME} ga ikke spor`)}
      ${kpi('Uten dato', num(x.nodate.length), `${num(x.fixed.length)} rettet fra sporet`)}${kpi('Ukjent klasse', num(x.unknown.length), '')}
      ${kpi('Startsted uten koordinater', num((x.nocoord || []).length), `${num((x.nocoord || []).filter((s) => s.lat != null).length)} plassert fra sporene`)}</div>
    ${qualityCard(x.quality)}
    ${noPos.length ? `<div class="alert">⚠ ${num(noPos.length)} startsteder mangler koordinater på ${EXT_NAME} og har ingen spor å regne ut posisjonen fra. Turene derfra kan ikke plasseres ut fra startstedet, og telles ikke med i «I lufta samtidig». Se lista under.</div>` : ''}
    ${sec('Spor som mangler', x.missing.length, `<p class="pad small">${byPilot(x.missing)}</p>` + flTable(x.missing),
      `${EXT_NAME} viser at turen har spor, men det er ikke lagret her ennå. Neste kjøring av bokmerket henter disse.`)}
    ${sec('Tomme spor', x.empty.length, flTable(x.empty),
      `${EXT_NAME} viste spor-ikonet, men filen hadde ingen punkter. De hoppes over ved senere kjøringer, med mindre du ber om nytt forsøk.`,
      x.empty.length ? '<button class="btn sm" id="iretry">Prøv igjen ved neste kjøring</button>' : '')}
    ${sec('Registrert flere ganger', (x.copies || []).length, flTable(x.copies || [], ['Telles som', (f) => `<a href="#/tur/x-${esc(f.copyOf)}">turen som beholdes</a>`]),
      'Samme pilot, dato, klokkeslett, varighet, distanse og startsted, og begge med spor. Bare én av dem vises og telles. Slettes kopien hos kilden, endres ingenting her.')}
    ${sec('Turer uten fullstendig dato', x.nodate.length, `<p class="pad small">${byPilot(x.nodate)}</p>` + flTable(x.nodate, ['Spor', (f) => f.hasTrack ? (f.trackSaved === 1 ? 'lagret' : 'mangler') : '']),
      `Datoen hos ${EXT_NAME} er 0000-00-00 eller bare året. Som regel samleføringer for et helt år. Har turen spor, hentes datoen fra sporet når det lagres.`)}
    ${sec('Dato hentet fra sporet', x.fixed.length, flTable(x.fixed, [`Hos ${EXT_NAME}`, (f) => esc(f.flDate || '')]), `Turer der datoen manglet hos ${EXT_NAME} og er hentet fra sporet.`)}
    ${sec('Ukjent klasse', x.unknown.length, flTable(x.unknown, ['Ikon', (f) => esc(f.icon || '–')]), `Klasseikonet hos ${EXT_NAME} er ukjent. Turene telles som «Annet».`)}
    ${sec('Startsteder uten koordinater', (x.nocoord || []).length, `<div class="hscroll"><table class="tbl small"><thead><tr><th>Startsted</th><th class="r">Turer</th><th class="r">Piloter</th><th class="r">Med spor</th><th>Posisjon</th><th></th></tr></thead><tbody>
      ${(x.nocoord || []).slice(0, 300).map((s) => `<tr><td>${esc(s.name || s.startId)}</td><td class="r">${num(s.flights)}</td><td class="r">${num(s.pilots)}</td><td class="r">${num(s.tracks)}</td>
        <td class="nowrap">${s.lat != null ? `${linkTo(mapLink(s.lat, s.lon), `${(+s.lat).toFixed(4)}, ${(+s.lon).toFixed(4)}`)} <span class="muted">fra ${num(s.fromTracks)} spor</span>` : '<span class="muted">mangler</span>'}</td>
        <td><a class="small" href="${esc(s.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a></td></tr>`).join('')}</tbody></table></div>`,
      `Startstedene er slått opp på ${EXT_NAME}, men har ingen koordinater der. De spørres ikke etter igjen. Har noen fløyet derfra med spor, regnes posisjonen ut fra første punkt i sporene (medianen, uten spor som starter mer enn 1,5 km unna). Får startstedet koordinater på ${EXT_NAME}, går de foran.`,
      (x.nocoord || []).some((s) => s.tracks && s.lat == null) ? '<button class="btn sm" id="iest">Regn ut fra sporene</button>' : '')}
    ${sec('Piloter uten hele turlista', x.notFull.length, plList(x.notFull), 'Hele turlista til disse er ikke hentet, eller er satt til å hentes på nytt. Neste kjøring av bokmerket henter den.')}
    ${sec('Piloter uten turer', x.noFlights.length, plList(x.noFlights), `Står i klubben hos ${EXT_NAME}, men har ingen registrerte turer.`)}`;
  const eb = $('#iest');
  if (eb) eb.onclick = async () => { eb.disabled = true; await estimateSites((t) => { eb.textContent = t; }); route(); };
  const rb = $('#iretry');
  if (rb) rb.onclick = async () => { await Store.ext.retryEmpty([]); toast('De tomme sporene prøves på nytt ved neste kjøring av bokmerket'); route(); };
}

// Id-en i klubbregisteret til klubben din, for å finne den samme klubben blant klubbene fra kilden
const myClubReg = () => Store.club.get().then((c) => c.club?.reg?.id || null).catch(() => null);

// Overskrifter som sorterer en tabell. Knapper, så de også virker med tastatur. cols: [nøkkel, tekst, klasse, forklaring].
// s: { sort, dir }, der dir er 1 (stigende) eller -1 (synkende). attr: navnet på data-attributtet til knappene.
const sortHead = (cols, s, attr) => cols.map(([k, t, c = '', tip = '']) => `<th class="${c}"${tip ? ` title="${esc(tip)}"` : ''}${s.sort === k ? ` aria-sort="${s.dir < 0 ? 'descending' : 'ascending'}"` : ''}>`
  + `<button type="button" class="link sorthead" data-${attr}="${k}">${t}${s.sort === k ? `<span aria-hidden="true">${s.dir < 0 ? ' ▾' : ' ▴'}</span>` : ''}</button></th>`).join('');
// Et nytt klikk på samme kolonne snur rekkefølgen. En ny kolonne sorterer stigende hvis den står i asc, ellers synkende.
const sortClick = (s, k, asc) => { s.dir = s.sort === k ? -s.dir : asc.includes(k) ? 1 : -1; s.sort = k; };
const byVal = (v, dir) => (a, b) => { const x = v(a), y = v(b); return (typeof x === 'string' ? x.localeCompare(y, 'nb') : x - y) * dir; };

// ---------- Vinger ----------
// Vingene klubbpilotene flyr, koblet til vingeregisteret (src/wings.js). Vingeteksten fra kilden er fritekst; koblingen
// gjøres på serveren når siden leses, så turene skrives aldri om. Usikre tekster står som ukjent, og eieren kan rette dem.
const WING_KIND = { PG: 'PG', TANDEM: 'Tandem', SPG: 'Speed', PPG: 'Paramotor', HG: 'Hang' };
// Figuren piloten vises som i 3D (bare et valg av figur)
const FIG_OPTS = [['', 'Etter navnet'], ['f', 'Kvinne'], ['m', 'Mann'], ['n', 'Nøytral']];
// Klassen er bare sikker når den er kontrollert mot produsenten (checked). Ellers vises den med spørsmålstegn.
const UNCHECKED = 'Klassen er ikke kontrollert mot produsentens side eller sertifikatet';
const wingCls = (w) => (!w.cls ? '' : w.checked ? `<span class="badge">${esc(w.clsName || w.cls)}</span>` : `<span class="badge muted" title="${UNCHECKED}">${esc(w.clsName || w.cls)}?</span>`);
// Valgene på vingesiden (gren, hvem, sortering), lagret sammen i prefs.wingList
const saveWingList = (x) => { const p = Store.LS.get('prefs', {}); Store.LS.set('prefs', { ...p, wingList: { ...(p.wingList || {}), ...x } }); };
// Grenen til en egen vinge, som på klubbvingene
const OWN_KIND = { PG: 'PG', SPG: 'SPG', TANDEM: 'TANDEM', HG: 'HG' };
// Et eget spor som ser ut som en flytur: samme grenser som for klubbsporene (TRACK_OK i src/quality.js)
const okTrack = (f) => !!f.stats && (f.duration || 0) >= 300 && (f.stats.maxSpeed ?? 0) <= 35 && (f.stats.maxClimb ?? 0) <= 15;
const ownAlt = (f) => (okTrack(f) && f.stats.maxAlt >= 1 && f.stats.maxAlt <= 8000 ? Math.round(f.stats.maxAlt) : null);
const ownFast = (f) => {
  const km = f.stats?.score?.km || 0;
  if (!okTrack(f) || km < 10 || (f.duration || 0) < 1800 || (f.stats.thermals || 0) < 3) return null;
  const v = (km * 3600) / f.duration;
  return v <= 60 ? Math.round(v * 10) / 10 : null;
};
// Tallene per egen vinge (Utstyr) fra turene dine, i samme form som klubbvingene fra serveren
async function ownWingStats() {
  const all = await myFlights();
  return wings().map((w) => {
    const l = all.filter((f) => f.wingId === w.id);
    if (!l.length) return null;
    const best = (fn) => l.reduce((b, f) => { const v = fn(f); return v != null && v > 0 && (!b || v > b.v) ? { v, f } : b; }, null);
    const km = best(flightKm), alt = best(ownAlt), fast = best(ownFast);
    const byDate = l.filter((f) => f.date).sort((a, b) => String(a.date + (a.time || '')).localeCompare(String(b.date + (b.time || ''))));
    return { id: w.id, own: true, reg: w.model || null, name: w.name, kind: OWN_KIND[w.category] || 'PG', cls: w.cls || '', clsName: w.cls || '', checked: true,
      n: l.length, sec: l.reduce((x, f) => x + (f.duration || 0), 0), maxKm: km ? km.v : 0, longest: km ? km.f.id : null,
      alt: alt ? alt.v : null, altTrip: alt ? alt.f.id : null, fast: fast ? fast.v : null, fastTrip: fast ? fast.f.id : null,
      tracks: l.filter(okTrack).length, first: byDate[0]?.date || null, firstTrip: byDate[0]?.id || null,
      last: byDate.at(-1)?.date || null, lastTrip: byDate.at(-1)?.id || null };
  }).filter(Boolean);
}
// Din rad i pilotlista på modellsiden (#/vinger/<id>): turene med de egne vingene som er koblet til modellen, samlet i
// samme form som klubbpilotene fra serveren. Turene per år legges til i years. null uten egne turer med modellen.
async function ownModelRow(model, years) {
  const ws = wings().filter((w) => w.model === model);
  if (!ws.length) return null;
  const ids = new Set(ws.map((w) => w.id)), l = (await myFlights().catch(() => [])).filter((f) => ids.has(f.wingId));
  if (!l.length) return null;
  const best = (fn) => l.reduce((b, f) => { const v = fn(f); return v != null && v > 0 && (!b || v > b.v) ? { v, f } : b; }, null);
  const km = best(flightKm), alt = best(ownAlt), fast = best(ownFast);
  const byDate = l.filter((f) => f.date).sort((a, b) => String(a.date + (a.time || '')).localeCompare(String(b.date + (b.time || ''))));
  // Navnet lenker til den egne vingen med flest turer
  const count = new Map(); for (const f of l) count.set(f.wingId, (count.get(f.wingId) || 0) + 1);
  const wingId = [...count].sort((a, b) => b[1] - a[1])[0][0];
  for (const f of l) { const y = String(f.date || '').slice(0, 4); if (!/^\d{4}$/.test(y)) continue; const t = years[y] || (years[y] = [0, 0]); t[0]++; t[1] += f.duration || 0; }
  return { id: 'meg', own: true, wingId, name: myName() || 'Deg', club: null, clubPilot: true,
    n: l.length, sec: l.reduce((x, f) => x + (f.duration || 0), 0), km: Math.round(l.reduce((x, f) => x + (flightKm(f) || 0), 0) * 10) / 10,
    maxKm: km ? km.v : 0, longest: km ? km.f.id : null, maxSec: l.reduce((x, f) => Math.max(x, f.duration || 0), 0),
    alt: alt ? alt.v : null, altTrip: alt ? alt.f.id : null, fast: fast ? fast.v : null, fastTrip: fast ? fast.f.id : null,
    tracks: l.filter(okTrack).length, first: byDate[0]?.date || null, firstTrip: byDate[0]?.id || null,
    last: byDate.at(-1)?.date || null, lastTrip: byDate.at(-1)?.id || null,
    sizes: [...new Set(ws.map((w) => w.size3d).filter(Boolean))], texts: ws.map((w) => w.name) };
}
// Dine egne turer lagt inn i modellene i oversikten (#/vinger, alle klubbpilotene): én pilot til, turene, timene og
// rekordene dine, med turene dine i ownTrips (de har egne adresser). Modeller bare du flyr, legges til fra registeret.
async function addOwnToModels(list) {
  const own = (await ownWingStats().catch(() => [])).filter((w) => w.reg);
  if (!own.length) return;
  const rows = await Promise.all([...new Set(own.map((w) => w.reg))].map(async (reg) => ({ reg, row: await ownModelRow(reg, {}) })));
  const byId = new Map(list.map((w) => [w.id, w]));
  const reg = rows.some((r) => r.row && !byId.has(r.reg)) ? await Store.wingModels().catch(() => null) : null;
  const regById = new Map(((reg && reg.models) || []).map((m) => [m.id, m]));
  const who = { id: 'meg', name: myName() || 'Deg' };
  for (const { reg: mid, row: me } of rows) {
    if (!me) continue;
    let w = byId.get(mid);
    if (!w) {
      const m = regById.get(mid);
      if (!m) continue;
      w = { id: mid, brand: m.brand, model: m.model, name: `${m.brand} ${m.model}`, cls: m.cls || '', clsName: (reg.classes || {})[m.cls] || m.cls || '', kind: m.kind, checked: m.checked,
        pilots: 0, n: 0, sec: 0, km: 0, maxKm: 0, alt: null, fast: null, tracks: 0, maxSec: 0, first: null, last: null, holders: {}, countries: [] };
      list.push(w); byId.set(mid, w);
    }
    w.holders = w.holders || {}; w.ownTrips = [];
    const mark = (t) => { if (t) w.ownTrips.push(t); };
    w.pilots = (w.pilots || 0) + 1; w.n += me.n; w.sec += me.sec; w.km = Math.round(((w.km || 0) + me.km) * 10) / 10;
    w.tracks = (w.tracks || 0) + me.tracks; w.maxSec = Math.max(w.maxSec || 0, me.maxSec);
    if (me.maxKm > (w.maxKm || 0)) { w.maxKm = me.maxKm; w.longest = me.longest; w.holders.km = who; mark(me.longest); }
    if (me.alt && me.alt > (w.alt || 0)) { w.alt = me.alt; w.altTrip = me.altTrip; w.holders.alt = who; mark(me.altTrip); }
    if (me.fast && me.fast > (w.fast || 0)) { w.fast = me.fast; w.fastTrip = me.fastTrip; w.holders.fast = who; mark(me.fastTrip); }
    if (me.first && (!w.first || me.first < w.first)) { w.first = me.first; w.firstTrip = me.firstTrip; w.holders.first = who; mark(me.firstTrip); }
    if (me.last && (!w.last || me.last > w.last)) { w.last = me.last; w.lastTrip = me.lastTrip; w.holders.last = who; mark(me.lastTrip); }
  }
}
// Rekordene blant vingene i lista: flest turer, timer og piloter, og lengste, høyeste og raskeste tur med piloten.
// Hver flis lenker til turen (eller vingen), uten lenker inni.
function wingRecords(list, club, tripHref) {
  const top = (k) => list.reduce((b, w) => ((w[k] || 0) > (b ? b[k] || 0 : 0) ? w : b), null);
  const who = (w, k) => (club && w.holders && w.holders[k] ? ` · ${esc(w.holders[k].name || '')}` : '');
  const wingHref = (w) => (w.own ? '#/turer/vinge/' : '#/vinger/') + encodeURIComponent(w.id);
  const tile = (label, k, fmt, trip, hk) => {
    const w = top(k);
    if (!w) return '';
    const href = trip && w[trip] ? tripHref(w, w[trip]) : wingHref(w);
    return `<a class="rec" href="${esc(href)}"><span>${label}</span><b>${fmt(w[k])}</b><em>${esc(w.name)}${hk ? who(w, hk) : ''}</em></a>`;
  };
  return [
    tile('Flest turer', 'n', (v) => num(v)),
    tile('Flest timer', 'sec', (v) => hours(v) + ' t'),
    club ? tile('Flest piloter', 'pilots', (v) => num(v)) : '',
    tile('Lengste tur', 'maxKm', (v) => num(v, 0) + ' km', 'longest', 'km'),
    tile('Høyest', 'alt', (v) => num(v) + ' moh', 'altTrip', 'alt'),
    tile('Raskest snitt', 'fast', (v) => num(v, 1) + ' km/t', 'fastTrip', 'fast'),
  ].filter(Boolean).join('') || '<p class="muted">Ingen turer ennå.</p>';
}
async function pageWings(id, arg2) {
  const stale = pageToken();
  const tabs = pageTabs('klubb', 'vinger', ['piloter']);
  view.innerHTML = tabs + '<section class="card"><p class="muted">Henter vingene …</p></section>';
  // Produsentene: oversikten (#/vinger/produsenter) og én produsent (#/vinger/produsent/<slug>), js/app/makers.js
  if (id === 'produsenter') return pageMakers(tabs, stale);
  if (id === 'produsent' && arg2) return pageMaker(decodeURIComponent(arg2), tabs, stale);
  // Hvem flyr hva: per klubb, fylke, landsdel og land (#/vinger/hvem[/<nivå>|/<klubb-id>]), js/app/whoflies.js
  if (id === 'hvem') return pageWhoFlies(arg2 ? decodeURIComponent(arg2) : '', tabs, stale);
  if (id) return pageWing(decodeURIComponent(id), tabs, stale);
  // Hvem tallene gjelder: alle pilotene, pilotene i én klubb (klubb-id) eller egne vinger ('mine'). Huskes som valget av gren.
  const st = { q: '', kind: 'PG', scope: '', sort: 'pilots', dir: -1, ...(Store.LS.get('prefs', {}).wingList || {}) };
  const club = st.scope && st.scope !== 'mine' ? st.scope : '';
  const [d, own, reg0] = await Promise.all([Store.ext.wings(club).catch((e) => ({ error: e.message })), st.scope === 'mine' ? ownWingStats() : null,
    st.scope === 'mine' ? Store.wingModels().catch(() => null) : null]);
  // Egne vinger med modell fra registeret får produsent og modell derfra, ellers står navnet som modell
  if (own) { const byId = new Map(((reg0 && reg0.models) || []).map((m) => [m.id, m])); for (const w of own) { const m = byId.get(w.reg); w.brand = m ? m.brand : ''; w.model = m ? m.model : w.name; } }
  // Alle klubbpilotene: dine egne turer med vinger koblet til registeret telles med på modellen, som på modellsiden
  if (!own && !club && !d.error) await addOwnToModels(d.wings || (d.wings = []));
  // Vingeregisteret rettes bare på Flyloggs egen adresse (src/appguard.js)
  const ownerInApp = !!d.canFix && IN_APP;
  if (ownerInApp) d.canFix = false;
  if (stale()) return;
  if (d.error) { view.innerHTML = tabs + `<section class="card"><p class="bad">Kunne ikke hente vingene: ${esc(d.error)}</p></section>`; return; }
  // Klubben finnes ikke lenger blant klubbene: tilbake til alle
  if (club && !(d.clubs || []).some((c) => c.id === club)) { saveWingList({ scope: '' }); return pageWings(); }
  const head = `${tabs}<header class="page-head"><h1>Vinger</h1><span class="muted">klubbpilotene fra ${EXT_NAME} · bare synlig for deg</span><span class="sp"></span><a class="btn sm" href="#/vinger/hvem">Hvem flyr hva ›</a><a class="btn sm" href="#/vinger/produsenter">Produsentene ›</a></header>`;
  if (!d.wings.length && !d.unknown.length && !own) {
    view.innerHTML = head + `<section class="card"><p class="muted">Ingen vinger ennå. ${d.waiting ? `Vingene til ${nOf(d.waiting, 'pilot', 'piloter')} telles opp nå, prøv igjen om noen minutter.` : 'Vingene kommer fra turene til klubbpilotene. Hent klubbpiloter først.'}</p></section>`;
    return;
  }
  const share = d.total ? Math.round((d.linked / d.total) * 100) : 0;
  // Tekster uten kobling: de som mangler i registeret (eller har flere vinger) står i tabellen, mens tekster som ikke sier
  // hvilken vinge det er («skolevinge», bare produsenten), er samlet i én linje over den, så lista blir kort
  const VAGUE = { generell: 'sier ikke hvilken vinge', merke: 'bare produsenten' };
  const all = (d.unknown || []).map((u, i) => [u, i]);
  const missing = all.filter(([u]) => !VAGUE[u.why]), vague = all.filter(([u]) => VAGUE[u.why]);
  const vagueNote = vague.length ? `<p class="muted small pad">${Object.entries(VAGUE).map(([k, t]) => {
    const g = vague.filter(([u]) => u.why === k);
    return g.length ? `${t[0].toUpperCase() + t.slice(1)}: ${num((d.unknownBy || {})[k] || g.reduce((x, [u]) => x + u.n, 0))} turer (${g.slice(0, 6).map(([u]) => `«${esc(u.text)}»`).join(', ')}${g.length > 6 ? ' …' : ''}).` : '';
  }).filter(Boolean).join(' ')} De teller ikke som mangler i registeret.</p>` : '';
  const rows = own || d.wings;
  const scopeName = st.scope === 'mine' ? 'dine egne turer' : club ? (d.clubs.find((c) => c.id === club) || {}).short || 'klubben' : 'alle klubbpilotene';
  // Kolonnene kan sorteres: produsent, modell, klasse og gren (når alle grenene vises), tallene, landet med flest turer og
  // første og siste tur. Piloter og land står ikke for egne vinger.
  const colsFor = () => [['brand', 'Produsent'], ['model', 'Modell'], ['cls', 'Klasse'], ...(st.kind === 'alle' ? [['kind', 'Gren']] : []), ...(own ? [] : [['pilots', 'Piloter', 'r']]), ['n', 'Turer', 'r'], ['sec', 'Timer', 'r'], ['maxKm', 'Lengste', 'r', 'Lengste tur (XC-distanse)'],
    ['alt', 'Høyest', 'r', 'Høyeste punkt i et spor (moh.)'], ['fast', 'Raskest', 'r', 'Beste snittfart over XC-distansen på en tur med spor (km/t)'], ...(own ? [] : [['land', 'Mest i', '', 'Landet med flest turer med vingen']]),
    ['first', 'Første', '', 'Første tur med vingen'], ['last', 'Siste', '', 'Siste tur med vingen']];
  const topLand = (w) => (w.countries && w.countries[0] ? w.countries[0][0] : null);
  const val = { brand: (w) => w.brand || '', model: (w) => w.model || w.name, cls: (w) => w.cls || '', kind: (w) => WING_KIND[w.kind] || w.kind || '',
    land: (w) => (topLand(w) ? flCountry(topLand(w)) : ''), first: (w) => w.first || '', last: (w) => w.last || '' };
  const wingHref = (w) => (w.own ? '#/turer/vinge/' : '#/vinger/') + encodeURIComponent(w.id);
  const tripHref = (w, t) => (t ? (w.own || (w.ownTrips && w.ownTrips.includes(t)) ? '#/tur/' : '#/tur/x-') + encodeURIComponent(t) : '');
  const cell = (w, v, t, txt) => (v ? (t ? `<a href="${esc(tripHref(w, t))}">${txt}</a>` : txt) : '–');
  const dateCell = (w, d0, t) => (!d0 ? '–' : cell(w, d0, t, own ? fmtDate(d0) : extDate(d0)));
  const filtered = () => { const q = st.q.trim().toLowerCase(); return rows.filter((w) => (st.kind === 'alle' || w.kind === st.kind) && (!q || `${w.brand || ''} ${w.name}`.toLowerCase().includes(q))); };
  const draw = () => {
    const COLS = colsFor();
    if (st.sort === 'name') st.sort = 'model';
    if (!COLS.some(([k]) => k === st.sort)) { st.sort = 'n'; st.dir = -1; }
    const get = val[st.sort] || ((w) => w[st.sort] || 0), cmp = byVal(get, st.dir);
    const list = filtered().sort((a, b) => cmp(a, b) || b.n - a.n);
    $('#wrec').innerHTML = wingRecords(list, !own, tripHref);
    $('#wl').innerHTML = list.length ? `<div class="hscroll"><table class="tbl"><thead><tr>${sortHead(COLS, st, 'wls')}</tr></thead><tbody>
      ${list.slice(0, 400).map((w) => `<tr data-href="${esc(wingHref(w))}"><td data-l="Produsent">${w.brand ? (w.reg || !w.own ? `<a href="${esc(makerHref(String(w.reg || w.id).split('.')[0]))}">${esc(w.brand)}</a>` : esc(w.brand)) : '<span class="muted">–</span>'}</td>
        <td data-l="Modell"><a class="rowlink" href="${esc(wingHref(w))}"><b>${esc(w.model || w.name)}</b></a></td>
        <td data-l="Klasse">${wingCls(w) || '<span class="muted">–</span>'}</td>${st.kind === 'alle' ? `<td data-l="Gren">${esc(WING_KIND[w.kind] || w.kind || '')}</td>` : ''}${own ? '' : `<td class="r" data-l="Piloter">${num(w.pilots)}</td>`}<td class="r" data-l="Turer">${num(w.n)}</td>
        <td class="r" data-l="Timer">${hours(w.sec)}</td><td class="r" data-l="Lengste">${cell(w, w.maxKm, w.longest, num(w.maxKm, 0) + ' km')}</td>
        <td class="r" data-l="Høyest">${cell(w, w.alt, w.altTrip, num(w.alt) + ' moh')}</td><td class="r" data-l="Raskest">${cell(w, w.fast, w.fastTrip, num(w.fast, 1) + ' km/t')}</td>
        ${own ? '' : `<td data-l="Mest i">${topLand(w) ? esc(flCountry(topLand(w))) : '<span class="muted">–</span>'}</td>`}
        <td class="nowrap" data-l="Første">${dateCell(w, w.first, w.firstTrip)}</td><td class="nowrap" data-l="Siste">${dateCell(w, w.last, w.lastTrip)}</td></tr>`).join('')}
      </tbody></table></div>${list.length > 400 ? `<p class="muted small pad">Viser 400 av ${num(list.length)}. Søk for å finne flere.</p>` : ''}` : '<p class="hn-empty">Ingen vinger med det navnet.</p>';
    $$('#wl [data-wls]').forEach((b) => b.onclick = () => { const focus = keepFocus($('#wl')); sortClick(st, b.dataset.wls, ['brand', 'model', 'cls', 'kind', 'land']); saveWingList({ sort: st.sort, dir: st.dir }); draw(); focus(); });
    drawStats(list);
  };
  // Statistikken for vingene i lista (samme gren og søk): turer og timer per produsent, klasse, gren eller land, med
  // andelen av turene og vingen det flys mest med i hver gruppe. Regnes ut i nettleseren fra lista, ikke på serveren.
  const STAT_BY = [['brand', 'Produsent'], ['cls', 'Klasse'], ['kind', 'Gren'], ...(own ? [] : [['land', 'Land']])];
  if (!STAT_BY.some(([k]) => k === st.stat)) st.stat = 'brand';
  const drawStats = (list) => {
    const groups = new Map(), add = (key, w, n0, sec) => {
      const g = groups.get(key) || { key, wings: 0, n: 0, sec: 0, top: null, topN: 0 };
      g.wings++; g.n += n0; g.sec += sec;
      if (n0 > g.topN) { g.top = w; g.topN = n0; }
      groups.set(key, g);
    };
    for (const w of list) {
      if (st.stat === 'land') { for (const [cid, cn] of w.countries || []) add(flCountry(cid), w, cn, null); continue; }
      add(st.stat === 'brand' ? w.brand || 'Ukjent produsent' : st.stat === 'cls' ? (w.clsName || w.cls || 'Ukjent klasse') + (w.cls && !w.checked ? '?' : '') : WING_KIND[w.kind] || w.kind || 'Ukjent', w, w.n || 0, w.sec || 0);
    }
    const all = [...groups.values()], tot = all.reduce((x, g) => x + g.n, 0) || 1, land = st.stat === 'land';
    const ss = st.statSort || { sort: 'n', dir: -1 };
    const sv = { key: (g) => g.key }, cmp = byVal(sv[ss.sort] || ((g) => g[ss.sort] || 0), ss.dir);
    all.sort((a, b) => cmp(a, b) || b.n - a.n);
    const name = (STAT_BY.find(([k]) => k === st.stat) || [])[1] || '';
    const COLS = [['key', name], ['wings', 'Vinger', 'r', 'Modeller med turer'], ['n', 'Turer', 'r'], ...(land ? [] : [['sec', 'Timer', 'r']]), ['share', 'Andel', '', 'Andel av turene i lista'], ['top', 'Mest flydd', '', 'Vingen med flest turer i gruppen']];
    $('#wstat').innerHTML = !all.length ? `<p class="hn-empty">${land ? 'Ingen land ennå. Landene telles opp i bakgrunnen.' : 'Ingen vinger.'}</p>` : `<div class="hscroll"><table class="tbl"><thead><tr>${sortHead(COLS, ss, 'wss')}</tr></thead><tbody>
      ${all.slice(0, 200).map((g) => { const pct = Math.round((g.n / tot) * 1000) / 10; return `<tr><td data-l="${esc(name)}">${st.stat === 'brand' && g.top && (g.top.reg || !g.top.own) && g.top.brand ? `<a href="${esc(makerHref(String(g.top.reg || g.top.id).split('.')[0]))}"><b>${esc(g.key)}</b></a>` : `<b>${esc(g.key)}</b>`}</td><td class="r" data-l="Vinger">${num(g.wings)}</td><td class="r" data-l="Turer">${num(g.n)}</td>
        ${land ? '' : `<td class="r" data-l="Timer">${hours(g.sec)}</td>`}<td class="nowrap" data-l="Andel"><meter class="wshare" min="0" max="100" value="${pct}" aria-hidden="true"></meter> ${num(pct, 1)} %</td>
        <td data-l="Mest flydd">${g.top ? `<a href="${esc(wingHref(g.top))}">${esc(g.top.name)}</a> <span class="muted small">${num(g.topN)}</span>` : '–'}</td></tr>`; }).join('')}
      </tbody></table></div>`;
    $$('#wstat [data-wss]').forEach((b) => b.onclick = () => { const focus = keepFocus($('#wstat')); sortClick(ss, b.dataset.wss, ['key', 'top']); st.statSort = ss; drawStats(list); focus(); });
    $$('#wstatby button').forEach((b) => { const on = b.dataset.v === st.stat; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  };
  const scopes = [['', 'Alle klubbpilotene'], ...(d.clubs || []).map((c) => [c.id, c.short || c.name]), ['mine', 'Mine vinger']];
  const tracks = rows.reduce((x, w) => x + (w.tracks || 0), 0);
  view.innerHTML = head + `
    <section class="card flush"><div class="card-head pad"><h2>Vingene som flys</h2><span class="sp"></span>
      <input id="wq" type="search" placeholder="Søk etter produsent eller modell" aria-label="Søk etter vinge" value="${esc(st.q)}">
      <select id="wscope" aria-label="Hvem">${scopes.map(([k, v]) => `<option value="${esc(k)}" ${st.scope === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <select id="wk" aria-label="Gren">${[['PG', 'Paraglider'], ['TANDEM', 'Tandem'], ['SPG', 'Speed'], ['PPG', 'Paramotor'], ['HG', 'Hangglider'], ['alle', 'Alle']].map(([k, v]) => `<option value="${k}" ${st.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="pad"><h3 class="wrec-h">Rekorder blant ${esc(scopeName)}</h3><section class="records" id="wrec"></section></div>
      <div id="wl"></div>
      <p class="muted small pad">${own ? 'Vingene under Utstyr, med turene dine.' : `${num(share)} % av turene med vinge er koblet til en modell i vingeregisteret (${num(d.wings.length)} modeller). Størrelsen er holdt utenfor.`}
        Høyest og raskest bygger bare på turer med spor (${num(tracks)} spor): spor med fart som bil eller fly, urimelig stig eller høyde over 8 000 moh. er holdt utenfor.
        Raskest er snittfarten over XC-distansen på turer over 10 km og en halvtime med termikk, og sier ingenting om vind, vekt eller seletøy. Turer uten spor teller bare i turer og timer.
        Klikk på en kolonne for å sortere.${own ? '' : ' Klasse med spørsmålstegn er ikke kontrollert mot produsentens side eller sertifikatet.'}${d.waiting ? ` Vingene til ${nOf(d.waiting, 'pilot', 'piloter')} telles opp ennå.` : ''}</p></section>
    <section class="card flush"><div class="card-head pad"><h2>Statistikk</h2><span class="sp"></span>
      <div class="seg" id="wstatby" role="group" aria-label="Fordelt på">${STAT_BY.map(([k, t]) => `<button type="button" data-v="${k}" class="${st.stat === k ? 'on' : ''}" aria-pressed="${st.stat === k}">${t}</button>`).join('')}</div></div>
      <div id="wstat"></div>
      <p class="muted small pad">Fordelingen gjelder vingene i lista over (samme gren og søk${own ? '' : ' og hvem'}). Andel er andelen av turene. ${own ? '' : 'Landet er landet startstedet ligger i hos kilden. '}Klikk på en kolonne for å sortere.</p></section>
    ${d.canFix || ownerInApp ? '<div id="wmarket"></div>' : ''}
    ${d.unknown.length && !own && !club ? foldCard('wunk', 'Vingetekster som ikke er koblet', `${num(missing.length)} tekster mangler i registeret${vague.length ? ` · ${num(vague.length)} sier ikke hvilken vinge` : ''} · ${d.canFix ? 'velg riktig vinge' : ownerInApp ? 'rettes på Flyloggs egen adresse' : 'bare eieren kan rette dem'}`, `${vagueNote}<div class="hscroll"><table class="tbl"><thead><tr><th>Tekst hos ${EXT_NAME}</th><th class="r">Turer</th><th class="r">Piloter</th><th>Hvorfor</th>${d.canFix ? '<th>Koble til</th>' : ''}</tr></thead><tbody>
      ${missing.slice(0, 100).map(([u, i]) => `<tr><td data-l="Tekst">${esc(u.text)}</td><td class="r" data-l="Turer">${num(u.n)}</td><td class="r" data-l="Piloter">${num(u.pilots)}</td>
        <td data-l="Hvorfor" class="muted small">${u.why === 'flere' ? 'flere vinger i feltet' : u.why === 'ukjent' && u.fixed ? 'satt til «ikke en vinge»' : 'finnes ikke i registeret'}</td>
        ${d.canFix ? `<td data-l="Koble til"><input list="wmodels" data-wfix="${i}" aria-label="Vinge for ${esc(u.text)}" placeholder="Merke og modell"> <button class="btn sm" data-wnone="${i}" title="Teksten er ikke en vinge (sele, skolevinge o.l.)">Ikke en vinge</button></td>` : ''}</tr>`).join('')}
      </tbody></table></div><datalist id="wmodels"></datalist>`) : ''}`;
  $('#wq').oninput = (e) => { st.q = e.target.value; draw(); };
  $('#wk').onchange = (e) => { st.kind = e.target.value; saveWingList({ kind: st.kind }); draw(); };
  $('#wscope').onchange = (e) => { saveWingList({ scope: e.target.value }); pageWings(); };
  $$('#wstatby button').forEach((b) => b.onclick = () => { st.stat = b.dataset.v; st.statSort = { sort: 'n', dir: -1 }; saveWingList({ stat: st.stat }); drawStats(filtered()); });
  draw(); bindFolds();
  if (d.canFix || ownerInApp) fillMarket(stale, d.canFix);
  if (d.canFix && $('#wmodels')) {
    const reg = await Store.wingModels().catch(() => ({ models: [] }));
    if (stale()) return;
    const byName = new Map(reg.models.map((m) => [`${m.brand} ${m.model}`.toLowerCase(), m.id]));
    $('#wmodels').innerHTML = reg.models.map((m) => `<option value="${esc(m.brand + ' ' + m.model)}"></option>`).join('');
    const save = async (i, mid, el) => {
      try { const r = await Store.ext.fixWing(d.unknown[i].text, mid); el.closest('tr').classList.add('retired'); toast(r.match.id ? 'Koblet. Gjelder alle turene med teksten.' : 'Merket som ikke en vinge'); } catch (e) { toast('Kunne ikke lagre: ' + e.message); }
    };
    $$('[data-wfix]').forEach((el) => el.onchange = () => { const mid = byName.get(el.value.trim().toLowerCase()); if (mid) save(+el.dataset.wfix, mid, el); else if (el.value) toast('Velg en vinge fra lista'); });
    $$('[data-wnone]').forEach((b) => b.onclick = () => save(+b.dataset.wnone, '', b));
  }
}
async function pageWing(id, tabs, stale) {
  const d = await Store.ext.wing(id).catch((e) => ({ error: e.message }));
  if (stale()) return;
  if (d.error) { view.innerHTML = tabs + `<section class="card"><p class="bad">${esc(d.error)}</p><p><a href="#/vinger">Alle vinger</a></p></section>`; return; }
  const w = d.wing, ps = d.pilots;
  // Dine egne turer med vingen (Utstyr, koblet til modellen) står i lista sammen med klubbpilotene, også når du ikke selv
  // er klubbpilot hos kilden. Turene med egne vinger er aldri blant klubbturene, så ingenting telles to ganger.
  const me = await ownModelRow(id, d.years || (d.years = {}));
  if (stale()) return;
  if (me) ps.push(me);
  // Tallene for vingen samlet, fra summene per pilot (regnet ut i bakgrunnen, sums.g i src/ext.js)
  const tot = ps.reduce((x, p) => ({ n: x.n + p.n, sec: x.sec + p.sec, km: x.km + (p.km || 0), maxSec: Math.max(x.maxSec, p.maxSec || 0),
    first: p.first && (!x.first || p.first < x.first) ? p.first : x.first }), { n: 0, sec: 0, km: 0, maxSec: 0, first: null });
  const best = ps.reduce((b, p) => ((p.maxKm || 0) > (b ? b.maxKm || 0 : 0) ? p : b), null);
  const clubsOf = new Map(ps.filter((p) => p.club).map((p) => [p.club.id, p.club]));
  const mine = wings().filter((x) => x.model === id);
  // Turene lenker til turen, og bare pilotnavnet til pilotsiden (eierens valg 29.12.2026)
  // Egne turer har egne adresser (#/tur/<id>), klubbturene #/tur/x-<id>
  const tripHref = (p, trip) => (p && p.own ? '#/tur/' : '#/tur/x-') + encodeURIComponent(trip);
  const dateOf = (p, d) => (p && p.own ? fmtDate(d) : extDate(d));
  const tripAt = (p, d, trip) => (trip ? `<a href="${esc(tripHref(p, trip))}">${dateOf(p, d)}</a>` : dateOf(p, d));
  const kmLink = (p) => (p.longest ? `<a href="${esc(tripHref(p, p.longest))}">${num(p.maxKm, 0)} km</a>` : num(p.maxKm, 0) + ' km');
  const tripVal = (p, trip, txt) => (trip ? `<a href="${esc(tripHref(p, trip))}">${txt}</a>` : txt);
  const pilotHref = (p) => (p.own ? '#/turer/vinge/' + encodeURIComponent(p.wingId) : '#/klubbpiloter/' + encodeURIComponent(p.id));
  // Høyest og raskest med vingen, fra sporene (src/quality.js)
  const topBy = (k) => ps.reduce((b, p) => ((p[k] || 0) > (b ? b[k] || 0 : 0) ? p : b), null);
  const high = topBy('alt'), fast = topBy('fast');
  // Første og siste tur med vingen blant pilotene, med lenke til turen og piloten
  const firstP = ps.reduce((b, p) => (p.first && (!b || p.first < b.first) ? p : b), null);
  const lastP = ps.reduce((b, p) => (p.last && (!b || p.last > b.last) ? p : b), null);
  const holder = (p) => (p ? `<a href="${esc(pilotHref(p))}">${esc(p.name || '')}</a>` : '');
  view.innerHTML = `${tabs}<header class="page-head"><h1><a class="crumb" href="#/vinger">Vinger</a> › <a class="crumb" href="${esc(makerHref(id.split('.')[0]))}">${esc(w.brand)}</a> › ${esc(w.model)}</h1><span>${wingCls(w)} <span class="badge">${esc(WING_KIND[w.kind] || w.kind)}</span></span></header>
    <div id="wmaker"></div>
    <section class="kpis">${kpi('Piloter', num(ps.length), clubsOf.size ? `${num(clubsOf.size)} ${clubsOf.size === 1 ? 'klubb' : 'klubber'}` : '')}${kpi('Turer', num(tot.n), firstP ? `fra ${tripAt(firstP, firstP.first, firstP.firstTrip)}` : '')}${kpi('Flytid', hours(tot.sec) + ' t', tot.maxSec ? 'lengste ' + fmtDur(tot.maxSec) : '')}${kpi('Distanse', tot.km ? num(tot.km, 0) + ' km' : '–', 'XC totalt')}${kpi('Lengste tur', best && best.maxKm ? kmLink(best) : '–', best && best.maxKm ? holder(best) : '')}${kpi('Høyest', high ? tripVal(high, high.altTrip, num(high.alt) + ' moh') : '–', holder(high))}${kpi('Raskest snitt', fast ? tripVal(fast, fast.fastTrip, num(fast.fast, 1) + ' km/t') : '–', fast ? holder(fast) : 'XC over 10 km med spor')}${kpi('Første tur', firstP ? tripAt(firstP, firstP.first, firstP.firstTrip) : '–', holder(firstP))}${kpi('Siste tur', lastP ? tripAt(lastP, lastP.last, lastP.lastTrip) : '–', holder(lastP))}</section>
    ${yearsCard(d.years)}
    ${landsCard(d.countries)}
    ${whereCard(clubRows(ps), (cid) => { const c = clubsOf.get(cid); return c ? c.short || c.name : cid ? `Klubb ${cid}` : 'Uten klubb'; }, d.geo)}
    ${speedCard(d.speeds)}
    <div id="wfacts"></div>
    <section class="card wingprev" id="wprev" hidden><div class="card-head"><h2>Vingen i 3D</h2><span class="sp"></span><span class="muted small" id="wprev-who"></span></div>
      <div class="wingprev-box" id="wprev-box"></div><div class="wcols" id="wprev-cols" role="group" aria-label="Fargevalg"></div>
      <p class="muted small">Forenklet modell etter målene og fargevalgene fra produsenten. Dra for å se den fra andre kanter.</p></section>
    ${mine.length ? `<p class="small">Du har ${mine.map((x) => `<a href="#/turer/vinge/${encodeURIComponent(x.id)}">${esc(x.name)}</a>`).join(', ')} under <a href="#/utstyr">Utstyr</a>.</p>` : ''}
    <section class="card flush"><div class="card-head pad"><h2>Pilotene</h2><span class="sp"></span>
      ${clubsOf.size > 1 ? `<label class="small">Klubb <select id="wclub"><option value="">Alle klubber</option>${[...clubsOf.values()].sort((a, b) => String(a.short || a.name).localeCompare(String(b.short || b.name), 'nb')).map((c) => `<option value="${esc(c.id)}">${esc(c.short || c.name)}</option>`).join('')}</select></label>` : ''}
      <span class="muted small">fra ${EXT_NAME} · bare synlig for deg</span></div>
      <div id="wpilots"></div>
      <p class="muted small pad">Tallene gjelder turene der vingen er ført hos ${EXT_NAME}, med alle skrivemåtene av vingen, og dine egne turer med vingen under Utstyr (merket «deg»). Turer registrert flere ganger er telt én gang. Klikk på en kolonne for å sortere.</p></section>`;
  fillWingFacts(id, stale);
  fillModelMaker(id, $('#wmaker'), stale);
  const prev = wingPreview(id, w, ps, mine, stale);
  // Pilotlista kan sorteres på hver kolonne og filtreres på klubb. Fargen i 3D (under) legges inn på nytt hver gang.
  const COLS = [['name', 'Pilot'], ['club', 'Klubb'], ['n', 'Turer', 'r'], ['sec', 'Timer', 'r'], ['km', 'Km', 'r'], ['maxKm', 'Lengste', 'r'], ['alt', 'Høyest', 'r', 'Høyeste punkt i et spor (moh.)'], ['fast', 'Raskest', 'r', 'Beste snittfart over XC-distansen på en tur med spor (km/t)'], ['first', 'Første'], ['last', 'Siste'], ['size', 'Størrelse']];
  const val = { name: (p) => p.name || '', club: (p) => (p.club ? p.club.short || p.club.name || '' : ''), size: (p) => (p.sizes || []).join(', '), first: (p) => p.first || '', last: (p) => p.last || '' };
  const st = { sort: 'n', dir: -1, club: '' };
  let paint = null;
  const draw = () => {
    const get = val[st.sort] || ((p) => p[st.sort] || 0), cmp = byVal(get, st.dir);
    const list = ps.filter((p) => !st.club || p.club?.id === st.club).sort((a, b) => cmp(a, b) || String(a.name || '').localeCompare(String(b.name || ''), 'nb'));
    $('#wpilots').innerHTML = !list.length ? '<p class="hn-empty">Ingen piloter med denne vingen.</p>' : `<div class="hscroll"><table class="tbl"><thead><tr>${sortHead(COLS, st, 'ws')}<th class="col3"${paint ? '' : ' hidden'}>Farge i 3D</th><th class="col3"${paint ? '' : ' hidden'}>Figur i 3D</th></tr></thead><tbody>
      ${list.map((p) => `<tr><td data-l="Pilot"><a class="rowlink" href="${esc(pilotHref(p))}"><b>${esc(p.name || '–')}</b></a>${p.own ? ' <span class="badge" title="Dine egne turer med vingen under Utstyr">deg</span>' : p.clubPilot ? '' : ' <span class="muted small" title="Funnet på et startsted, ikke i klubbene du henter">utenfor klubben</span>'}</td>
        <td data-l="Klubb">${p.club ? `<a href="#/klubb?klubb=${encodeURIComponent(p.club.id)}" title="${esc(p.club.name || '')}">${esc(p.club.short || p.club.name)}</a>` : ''}</td><td class="r" data-l="Turer">${num(p.n)}</td><td class="r" data-l="Timer">${hours(p.sec)}</td>
        <td class="r" data-l="Km">${p.km ? num(p.km, 0) : '–'}</td><td class="r" data-l="Lengste">${p.maxKm ? kmLink(p) : '–'}</td>
        <td class="r" data-l="Høyest">${p.alt ? tripVal(p, p.altTrip, num(p.alt) + ' moh') : '–'}</td><td class="r" data-l="Raskest">${p.fast ? tripVal(p, p.fastTrip, num(p.fast, 1) + ' km/t') : '–'}</td>
        <td class="nowrap" data-l="Første">${p.first ? tripAt(p, p.first, p.firstTrip) : '–'}</td><td class="nowrap" data-l="Siste">${p.last ? tripAt(p, p.last, p.lastTrip) : '–'}</td>
        <td data-l="Størrelse">${esc((p.sizes || []).join(', ')) || '<span class="muted">–</span>'}</td><td class="col3" data-l="Farge i 3D"${p.own ? '' : ` data-c3="${esc(p.id)}"`}${paint ? '' : ' hidden'}>${p.own ? '<a class="small" href="#/utstyr">Under Utstyr</a>' : ''}</td><td class="col3" data-l="Figur i 3D"${p.own ? '' : ` data-f3="${esc(p.id)}"`}${paint ? '' : ' hidden'}></td></tr>`).join('')}
      </tbody></table></div>`;
    $$('#wpilots [data-ws]').forEach((b) => b.onclick = () => { const focus = keepFocus($('#wpilots')); sortClick(st, b.dataset.ws, ['name', 'club', 'first', 'size']); draw(); focus(); });
    if (paint) paint();
  };
  draw();
  if ($('#wclub')) $('#wclub').onchange = (e) => { st.club = e.target.value; draw(); };
  // Fargen i 3D per pilot (bare eieren): produsentens fargevalg for modellen. Ukjent farge = produsentens standard.
  const [colors, shape, figures] = await Promise.all([Store.wingColors(id).catch(() => null), Store.wingShapes([{ text: w.name, model: id }]).then((x) => x[0]).catch(() => null), Store.wingFigures().catch(() => ({}))]);
  if (stale() || !colors || !shape || shape.colorSrc === 'ingen') return;
  const names = shape.colors.map((c) => c.n);
  paint = () => {
    $$('#wpilots .col3').forEach((el) => { el.hidden = false; });
    $$('#wpilots [data-c3]').forEach((td) => {
      const cur = colors[td.dataset.c3], sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Farge i 3D');
      sel.append(new Option(`Standard (${names[0]})`, ''), ...names.map((n) => new Option(n, n)));
      if (cur && typeof cur === 'object') sel.append(new Option('Egne farger', '__own'));
      sel.value = typeof cur === 'string' && names.includes(cur) ? cur : cur ? '__own' : '';
      sel.onchange = () => { if (sel.value === '__own') return; Store.setWingColor(td.dataset.c3, id, sel.value || null).then(() => { colors[td.dataset.c3] = sel.value || null; toast('Fargen er lagret'); prev.then((pv) => pv && pv.pick(sel.value || names[0])); }).catch((e) => toast(e.message)); };
      td.append(sel);
    });
    // Figuren i 3D per pilot: bare et valg av figur, ikke vist andre steder
    $$('#wpilots [data-f3]').forEach((td) => {
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Figur i 3D');
      sel.append(...FIG_OPTS.map(([v, n]) => new Option(n, v)));
      sel.value = figures[td.dataset.f3] || '';
      sel.onchange = () => Store.setWingFigure(td.dataset.f3, sel.value).then(() => { figures[td.dataset.f3] = sel.value; toast('Figuren er lagret'); }).catch((e) => toast(e.message));
      td.append(sel);
    });
  };
  paint();
}

// Fart gjennom lufta for vingen (anslag): fordelingen av farten på rette glid, med anslått trimfart og andelen av
// glidetiden som trolig er med speed (src/wings.js, airSpeedSummary). Vises først når det er nok turer å bygge på.
const SPEED_MIN_FLIGHTS = 5, SPEED_MIN_GLIDES = 30;
function speedCard(sp) {
  if (!sp || sp.flights < SPEED_MIN_FLIGHTS || sp.glides < SPEED_MIN_GLIDES || !sp.trim) return '';
  const ks = Object.keys(sp.hist).map(Number).sort((a, b) => a - b);
  const span = []; for (let k = ks[0]; k <= ks[ks.length - 1]; k += 2) span.push(k);
  const chart = Charts.bars(span.map((k) => ({ label: k % 4 === 0 ? String(k) : '', title: `${k} km/t`, value: (sp.hist[k] || 0) / 60 })), { unit: 'min', name: 'Glidetid per fart gjennom lufta' });
  const sizes = (sp.sizes || []).filter((x) => x.trim && x.size !== '?');
  return `<section class="card wspeed"><div class="card-head"><h2>Fart gjennom lufta</h2><span class="badge muted" title="Regnet ut fra sporene, ikke målt">anslag</span><span class="sp"></span>
      <span class="muted small">${nOf(sp.flights, 'tur', 'turer')} · ${nOf(sp.glides, 'glid', 'glid')} · ${nOf(sp.pilots, 'pilot', 'piloter')}</span></div>
    <div class="kpis">${kpi('Trimfart', `ca. ${num(sp.trim)} km/t`, 'toppen i fordelingen')}${kpi('Midt 50 %', `${num(sp.p25)}–${num(sp.p75)} km/t`, 'spredning på glidene')}${kpi('Trolig med speed', `${num(sp.speedShare)} %`, sp.speedAvg ? `av glidetiden, snitt ${num(sp.speedAvg)} km/t` : 'av glidetiden')}</div>
    ${chart}
    ${sizes.length > 1 ? `<div class="hscroll"><table class="tbl"><thead><tr><th>Størrelse</th><th class="r">Turer</th><th class="r">Trimfart</th><th class="r">Midt 50 %</th><th class="r">Trolig speed</th></tr></thead><tbody>
      ${sizes.map((x) => `<tr><td data-l="Størrelse">${esc(x.size)}</td><td class="r" data-l="Turer">${num(x.flights)}</td><td class="r" data-l="Trimfart">${num(x.trim)} km/t</td><td class="r" data-l="Midt 50 %">${num(x.p25)}–${num(x.p75)} km/t</td><td class="r" data-l="Trolig speed">${num(x.speedShare)} %</td></tr>`).join('')}
    </tbody></table></div>` : ''}
    <p class="muted small">Farten gjennom lufta på rette glid mellom termikkene: farten over bakken med vinden målt i termikken trukket fra. Sporene sier ikke når speeden er brukt, så trimfarten er der de fleste glidene ligger, og glid mer enn 8 km/t raskere er regnet som trolig med speed. Vekt, seletøy og om lufta stiger eller synker under glidet er ikke kjent og gir spredning.${sizes.length > 1 ? ' Størrelsen er den som står i vingeteksten.' : ''}</p></section>`;
}

// Turer, timer og piloter per klubb for vingen, fra pilotlista: [[klubb-id, turer, timer, piloter]]
function clubRows(ps) {
  const m = new Map();
  for (const p of ps) { if (p.own) continue; const k = p.clubId || (p.club ? String(p.club.id) : ''); const c = m.get(k) || [k, 0, 0, 0]; c[1] += p.n || 0; c[2] += p.sec || 0; c[3]++; m.set(k, c); }
  return [...m.values()];
}

// Landene vingen flys i: turer og piloter per land (landet startstedet ligger i hos kilden), fra summene (sums.gc).
// Tomt før landene for pilotene er talt opp i bakgrunnen.
function landsCard(cs) {
  if (!cs || !cs.length) return '';
  const tot = cs.reduce((x, c) => x + c.n, 0) || 1;
  return `<section class="card flush wlands"><div class="card-head pad"><h2>Land</h2><span class="sp"></span><span class="muted small">mest i ${esc(flCountry(cs[0].id))}</span></div>
    <div class="hscroll"><table class="tbl"><thead><tr><th>Land</th><th class="r">Turer</th><th class="r">Piloter</th><th>Andel</th></tr></thead><tbody>
    ${cs.slice(0, 30).map((c) => { const pct = Math.round((c.n / tot) * 1000) / 10; return `<tr><td data-l="Land"><b>${esc(flCountry(c.id))}</b></td><td class="r" data-l="Turer">${num(c.n)}</td><td class="r" data-l="Piloter">${num(c.pilots)}</td>
      <td class="nowrap" data-l="Andel"><meter class="wshare" min="0" max="100" value="${pct}" aria-hidden="true"></meter> ${num(pct, 1)} %</td></tr>`; }).join('')}
    </tbody></table></div><p class="muted small pad">Landet startstedet ligger i hos ${EXT_NAME}. Turer uten startsted er ikke med.</p></section>`;
}

// Turer og timer per år for en vinge, fra summene (sums.g). Tomt før summene for pilotene er fylt.
function yearsCard(years) {
  const ys = Object.keys(years || {}).filter((y) => /^\d{4}$/.test(y)).sort();
  if (!ys.length) return '';
  const span = []; for (let y = +ys[0]; y <= +ys[ys.length - 1]; y++) span.push(String(y));
  const bars = (i, name, unit, f) => Charts.bars(span.map((y) => ({ label: `'${y.slice(2)}`, title: y, value: f((years[y] || [0, 0])[i]) })), { unit, name });
  return `<section class="grid2 wyears"><section class="card"><h2>Turer per år</h2>${bars(0, 'Turer per år', '', (v) => v)}</section>
    <section class="card"><h2>Timer per år</h2>${bars(1, 'Timer per år', 't', (v) => v / 3600)}</section></section>`;
}

// Vingen i 3D øverst på modellsiden, med produsentens fargevalg som knapper. Kommer man fra en pilot (?pilot=) eller en
// egen vinge (?vinge=), vises den i fargene og størrelsen til den. 3D-koden hentes først her (js/load3d.js), og siden
// står uten kortet hvis den ikke kommer. Gir { pick(navn) } så fargen kan byttes fra tabellen, eller null.
async function wingPreview(id, w, ps, mine, stale) {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const pilot = ps.find((p) => p.id === q.get('pilot')) || null, own = mine.find((x) => x.id === q.get('vinge')) || null;
  const item = own ? { text: own.name, model: id, pick: own.colors3d || null, size: own.size3d || null, harness: harness3d(own), figure: figure3d(), name: myName() } : { text: w.name, model: id, ...(pilot ? { pilot: pilot.id, name: pilot.name || '', size: (pilot.sizes || [])[0] || null } : {}) };
  const [shape] = await Promise.all([Store.wingShapes([item]).then((x) => x && x[0]).catch(() => null), load3D().catch(() => null)]);
  const card = $('#wprev');
  if (stale() || !shape || !window.View3D || !card) return null;
  card.hidden = false;
  const who = own ? own.name : pilot ? pilot.name || '' : '';
  $('#wprev-who').textContent = [who, shape.size ? 'str. ' + shape.size : ''].filter(Boolean).join(' · ');
  let v;
  try { v = View3D.wingPreview($('#wprev-box'), { shape, color: shape.color }); } catch { card.hidden = true; return null; }
  cleanup.push(() => v.dispose());
  // Knappene: produsentens fargevalg, og pilotens egne farger først når de ikke er et av dem
  const list = shape.colorSrc === 'ingen' ? [] : [...shape.colors];
  if (shape.color && list.length && !list.some((c) => c.n === shape.color.n)) list.unshift({ ...shape.color, n: shape.color.n || 'Egne farger' });
  const cols = $('#wprev-cols');
  const btns = list.map((c) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'wcol'; b.setAttribute('aria-pressed', String(c.n === shape.color?.n));
    const sw = document.createElement('span'); sw.className = 'wsw'; sw.setAttribute('aria-hidden', 'true');
    // Fargene settes fra skriptet: CSP tillater ikke style-attributter i HTML
    for (const hex of [...(c.c || []).slice(0, 3), c.u].filter(Boolean)) { const i = document.createElement('i'); i.style.background = hex; sw.append(i); }
    b.append(sw, document.createTextNode(c.n));
    b.onclick = () => pick(c.n);
    cols.append(b);
    return [c.n, b, c];
  });
  function pick(n) {
    const hit = btns.find(([k]) => k === n);
    if (!hit) return;
    btns.forEach(([, b]) => b.setAttribute('aria-pressed', String(b === hit[1])));
    v.set(hit[2]);
  }
  if (btns.length < 2) cols.hidden = true;
  return { pick };
}

async function pageClubPilots(pid, arg2) {
  if (pid === 'avvik') return pageClubIssues();
  if (pid) return pageClubPilot(pid, arg2);
  const stale = pageToken();
  const tabs = pageTabs('klubb', 'klubbpiloter', ['piloter']);
  view.innerHTML = tabs + '<section class="card"><p class="muted">Henter klubbpilotene …</p></section>';
  // Klubben som vises: fra adressen (?klubb=), sist valgte, klubben din, ellers alle
  const clubs = (await Store.ext.clubs().catch(() => [])).filter((c) => c.pilots > 0);
  let club = new URLSearchParams(location.hash.split('?')[1] || '').get('klubb') ?? Store.LS.get('prefs', {}).extClub ?? null;
  if (club === null) { const mine = await myClubReg(); club = (clubs.find((c) => mine && c.reg === mine) || (clubs.length === 1 ? clubs[0] : null))?.id || ''; }
  if (club && !clubs.some((c) => c.id === club)) club = '';
  const st = { cls: 'PG', pyear: '', pcls: 'alle', psort: 'n', pdir: -1, ...(Store.LS.get('prefs', {}).clubStats || {}) };
  // År og klasse fra innstillingene brukes bare når de er gyldige
  const okYear = (v) => (/^[12]\d{3}$/.test(v || '') ? String(+v) : '');
  const okCls = (v, none) => Object.keys(EXT_CLS).find((k) => k === v) || none;
  st.pyear = okYear(st.pyear); st.pcls = okCls(st.pcls, 'alle');
  // Tallene i pilotlista gjelder året og klassen som er valgt der
  const pq = () => ({ stats: 1, ...(st.pyear ? { year: st.pyear } : {}), ...(st.pcls !== 'alle' ? { cls: st.pcls } : {}) });
  const [{ pilots, years: pyears = [] }, cs, users] = await Promise.all([Store.ext.pilots(club, pq()),
    Store.ext.clubStats({ ...(club ? { club } : {}), ...(st.cls !== 'alle' ? { cls: st.cls } : {}) }),
    Store.members.pilots().then((r) => r.pilots).catch(() => [])]);
  if (stale()) return;
  const clubSel = clubs.length < 2 ? '' : `<select id="xclub" aria-label="Klubb"><option value="">Alle klubber</option>${clubs.map((c) => `<option value="${esc(c.id)}" ${c.id === club ? 'selected' : ''}>${esc(c.short)} · ${esc(c.name)} (${num(c.pilots)})</option>`).join('')}</select>`;
  const head = `${tabs}<header class="page-head"><h1>Piloter</h1><span class="muted">${Store.me?.extRead ? `klubbpilotene fra ${EXT_NAME}, hentet av eieren (bare lesing)` : `klubbpilotene fra ${EXT_NAME}, synlige for deg og de som har fått klubbturene i Konto`}</span><span class="sp"></span>${clubSel}${Store.me?.extRead ? '' : `<a class="btn sm" href="#/klubbpiloter/avvik">Avvik mot ${EXT_NAME}</a>`}</header>`;
  // Brukerne av Flylogg øverst, så alle pilotene finnes på én side
  const usersCard = users.length ? `<section class="card flush"><div class="card-head pad"><h2>I Flylogg</h2><span class="sp"></span><span class="muted small">brukerne som viser statistikken sin for deg</span></div><div class="hscroll" id="plist">${usersTable(users)}</div></section>` : '';
  if (!pilots.length) {
    view.innerHTML = head + usersCard + `<section class="card"><p>Ingen klubbpiloter ennå. Velg klubben under <a href="#/kilde">Innstillinger › ${EXT_NAME}</a> og kjør bokmerket.</p></section>`;
    return;
  }
  // Statistikk for synlige piloter, regnet ut av serveren: de 30 mest brukte startstedene per måned og år, og starter per
  // land og år for de siste 15 årene med turer
  const { sites, years, perYear: yTot, total } = cs;
  const mmax = Math.max(1, ...sites.flatMap((x) => x.m)), ymax = Math.max(1, ...sites.flatMap((x) => x.y));
  const byCountry = new Map();
  cs.countries.forEach((c) => { const k = flCountry(c.id || null), x = byCountry.get(k) || { y: years.map(() => 0), n: 0 }; c.y.forEach((v, i) => { x.y[i] += v; x.n += v; }); byCountry.set(k, x); });
  const countriesY = [...byCountry.entries()].sort((a, b) => b[1].n - a[1].n);
  const cmax = Math.max(1, ...countriesY.flatMap(([, x]) => x.y));
  const heat = (v, max) => `<td class="c" style="background:rgba(46,125,175,${v ? 0.1 + 0.6 * v / max : 0})">${v ? num(v) : ''}</td>`;
  const yearly = st.view === 'år';
  const best = yTot.reduce((b, t, i) => (t.n > (yTot[b]?.n || 0) ? i : b), 0);
  view.innerHTML = head + `
    <div class="kpis">${kpi('Piloter', num(pilots.length), `${num(pilots.filter((p) => p.hidden).length)} skjult`)}${kpi('Turer', num(total.n), `${num(total.tracks)} med spor, ${num(total.saved)} lagret`)}
      ${kpi('Flytid', hours(total.sec) + ' t', 'alle piloter')}${kpi('Fra', extDate(total.first), 'første tur')}</div>
    ${usersCard}
    <section class="card flush"><div class="card-head pad"><h2>Startsteder ${yearly ? 'per år' : 'gjennom året'}</h2><span class="sp"></span>
      <div class="seg" id="cview" role="group" aria-label="Fordelt på"><button data-v="måned" class="${yearly ? '' : 'on'}" aria-pressed="${!yearly}">Måned</button><button data-v="år" class="${yearly ? 'on' : ''}" aria-pressed="${yearly}">År</button></div>
      <div class="seg" id="ccls" role="group" aria-label="Klasse">${[['PG', 'PG'], ['SPG', 'SPG'], ['TANDEM', 'PG tandem'], ['HG', 'Hang'], ['HG2', 'Hang (stiv)'], ['PPG', 'Paramotor'], ['SEIL', 'Seilfly'], ['alle', 'Alle']].map(([k, l]) => `<button data-v="${k}" class="${k === st.cls ? 'on' : ''}" aria-pressed="${k === st.cls}">${l}</button>`).join('')}</div></div>
      <div class="hscroll"><table class="tbl small heat stick"><thead><tr><th>Startsted</th>${(yearly ? years : MONTHS).map((m) => `<th class="c">${yearly ? `'${m.slice(2)}` : m}</th>`).join('')}<th class="r">Starter</th><th class="r">Piloter</th><th class="r">Lengst</th></tr></thead><tbody>
      ${sites.map((x) => `<tr><td>${esc(startLabel(x.name))}</td>${yearly ? x.y.map((v) => heat(v, ymax)).join('') : x.m.map((v) => heat(v, mmax)).join('')}<td class="r">${num(x.n)}</td><td class="r">${x.pilots}</td><td class="r">${x.km ? num(x.km, 1) + ' km' : ''}</td></tr>`).join('')}
      </tbody></table></div><p class="muted small pad">Antall starter ${yearly ? `per år (${years[0] || ''}–${years[years.length - 1] || ''})` : 'per måned, alle år,'} for de 30 mest brukte startstedene, uten skjulte piloter.</p></section>
    ${years.length ? `<section class="card flush"><div class="card-head pad"><h2>År og land</h2><span class="sp"></span><span class="muted small">Mest flydd: ${years[best]} med ${num(yTot[best].n)} starter</span></div>
      <div class="hscroll"><table class="tbl small heat stick"><thead><tr><th>Land</th>${years.map((y) => `<th class="c">'${y.slice(2)}</th>`).join('')}<th class="r">Starter</th></tr></thead><tbody>
      ${countriesY.slice(0, 15).map(([c, x]) => `<tr><td>${esc(c)}</td>${x.y.map((v) => heat(v, cmax)).join('')}<td class="r">${num(x.n)}</td></tr>`).join('')}
      <tr class="sum"><th>Starter</th>${yTot.map((t) => `<td class="c"><b>${t.n ? num(t.n) : ''}</b></td>`).join('')}<td class="r"><b>${num(yTot.reduce((a, t) => a + t.n, 0))}</b></td></tr>
      <tr><th>Piloter</th>${yTot.map((t) => `<td class="c">${t.pilots || ''}</td>`).join('')}<td></td></tr>
      <tr><th>Timer</th>${yTot.map((t) => `<td class="c">${t.sec ? hours(t.sec) : ''}</td>`).join('')}<td></td></tr>
      </tbody></table></div><p class="muted small pad">Starter per land og år, og hvor mange piloter som fløy og hvor mange timer, med klassen som er valgt over. Uten skjulte piloter.${byCountry.has('Ukjent land') ? ` «Ukjent land» er turer der ${EXT_NAME} verken har startsted eller land.` : ''}</p></section>` : ''}
    <section class="card flush"><div class="card-head pad"><h2>Klubbpiloter</h2><span class="sp"></span>
      <select id="pyear" aria-label="År for tallene"><option value="">Alle år</option>${[...new Set([...pyears, ...(st.pyear ? [st.pyear] : [])])].sort().reverse().map((y) => `<option value="${esc(y)}" ${y === st.pyear ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select>
      <select id="pcls" aria-label="Klasse for tallene"><option value="alle">Alle klasser</option>${Object.entries(EXT_CLS).filter(([k]) => k !== 'PPG-T').map(([k, t]) => `<option value="${esc(k)}" ${k === st.pcls ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <input type="search" id="psq" placeholder="Finn pilot" aria-label="Finn pilot">
      <a class="btn sm" href="#/flysteder?${club ? 'klubb=' + esc(club) : 'alle=1'}">Flystedene på kartet</a></div><div id="ptbl"></div>
    <p class="muted small pad">Tallene gjelder året og klassen som er valgt. Skjulte piloter er ikke med i statistikken over eller i «I lufta samtidig». «Slett» fjerner piloten med alle turer og spor for godt, f.eks. hvis piloten ber om det: senere kjøringer av bokmerket hopper over piloten.</p></section>`;
  // Pilotlista: tall for året og klassen som er valgt, sortert på kolonnen du klikker på. Med et år eller en klasse
  // vises bare pilotene som har turer i utvalget.
  const PCOLS = [['name', 'Pilot'], ['club', 'Klubb'], ['n', 'Turer', 'r'], ['days', 'Dager', 'r', 'Flydager'], ['sec', 'Timer', 'r', 'Flytid i timer'],
    ['km', 'Km', 'r', 'Samlet distanse'], ['maxSec', 'Lengste', 'r', 'Lengste tur'], ['maxKm', 'Maks km', 'r', 'Lengste distanse'],
    ['sites', 'Steder', 'r', 'Startsteder'], ['saved', 'Spor', 'r', 'Lagrede spor av sporene som finnes'], ['first', 'Første', '', 'Første tur'], ['last', 'Siste', '', 'Siste tur']];
  const pval = { name: (p) => p.name, club: (p) => p.club?.short || '', first: (p) => p.first || '9999', last: (p) => p.last || '' };
  const ps = { sort: PCOLS.some(([k]) => k === st.psort) ? st.psort : 'n', dir: st.pdir === 1 ? 1 : -1 };
  const save = (x) => { Object.assign(st, x); Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubStats: { ...st } }); };
  let plist = pilots;
  // Søk i pilotlista: navnet, også navnene på sammenslåtte kontoer
  const search = () => { const v = $('#psq').value.trim().toLowerCase(); $$('tr[data-pname]').forEach((tr) => { tr.hidden = !!v && !tr.dataset.pname.includes(v); }); };
  function renderPilots() {
    const narrowed = !!st.pyear || st.pcls !== 'alle';
    const what = [st.pyear, st.pcls !== 'alle' ? EXT_CLS[st.pcls] : ''].filter(Boolean).join(', ');
    const v = pval[ps.sort] || ((p) => p[ps.sort] || 0), cmp = byVal(v, ps.dir);
    const list = plist.filter((p) => !narrowed || p.n > 0).sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name, 'nb'));
    const T = list.reduce((a, p) => ({ n: a.n + p.n, sec: a.sec + p.sec, km: a.km + (p.km || 0) }), { n: 0, sec: 0, km: 0 });
    const mh = mHide(ps.sort);
    const link = (p) => esc(`#/klubbpiloter/${p.id}` + (st.pyear ? '/' + st.pyear : '') + (st.pcls !== 'alle' ? '?klasse=' + st.pcls : ''));
    const ro = !!Store.me?.extRead; // leser bare: ingen avkrysning for statistikken og ingen sletting
    const row = (p) => `<tr class="${p.hidden ? 'muted' : ''}" data-pname="${esc([p.name, ...p.aliases.map((a) => a.name)].join(' ').toLowerCase())}">${ro ? '' : `<td data-m="v">${cbx(`data-ph="${esc(p.id)}" ${p.hidden ? '' : 'checked'} title="Ta med i statistikk og sammenligning" aria-label="Ta med ${esc(p.name)} i statistikken"`)}</td>`}
        <td data-m="a" data-go><a href="${link(p)}">${esc(p.name)}</a>${p.aliases.length ? ` <span class="muted" title="Flere ${EXT_NAME}-kontoer">+${p.aliases.length}</span>` : ''}</td><td>${(p.clubs?.length ? p.clubs : p.club ? [p.club] : []).map((c) => `<span title="${esc(c.name || '')}">${esc(c.short)}</span>`).join(', ')}</td>
        <td class="r" data-m="b" data-u="${p.n === 1 ? 'tur' : 'turer'}">${num(p.n)}</td><td class="r${mh('days')}" data-u="${p.days === 1 ? 'dag' : 'dager'}">${num(p.days)}</td><td class="r" data-u="timer">${hours(p.sec)}</td><td class="r" data-u="km">${p.km ? num(p.km, 0) : ''}</td>
        <td class="r${mh('maxSec')}" data-l="Lengste">${p.maxSec ? fmtDur(p.maxSec) : ''}</td><td class="r${mh('maxKm')}" data-l="Maks" data-u="km">${p.maxKm ? num(p.maxKm, 1) : ''}</td><td class="r${mh('sites')}" data-u="${p.sites === 1 ? 'sted' : 'steder'}">${num(p.sites)}</td>
        <td class="r${mh('saved')}" data-l="Spor">${num(p.saved)} / ${num(p.tracks)}</td><td class="nowrap${mh('first')}" data-l="Første">${extDate(p.first)}</td><td class="nowrap" data-l="Siste">${extDate(p.last)}</td>
        <td class="nowrap" data-m="end"><a class="small" href="${esc(p.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a>${ro ? '' : ` <button class="btn sm" data-pdel="${esc(p.id)}">Slett</button>`}</td></tr>`;
    const first = window.scrollY > 200 && $('#ptbl tbody') ? list.length : LIST_FIRST;
    appState.drawing++;
    $('#ptbl').innerHTML = !list.length ? `<p class="hn-empty">Ingen av pilotene har turer i utvalget (${esc(what)}).</p>` : `
      <p class="muted small pad2">${num(list.length)} ${list.length === 1 ? 'pilot' : 'piloter'} · ${num(T.n)} turer · ${hours(T.sec)} timer${T.km ? ` · ${num(T.km, 0)} km` : ''}${narrowed ? ` i utvalget (${esc(what)})` : ''}.${plist.length > list.length ? ` ${num(plist.length - list.length)} uten turer i utvalget vises ikke.` : ''} Klikk på en kolonne for å sortere.</p>
      <div class="hscroll"><table class="tbl small rows"><thead><tr>${ro ? '' : '<th>Vis</th>'}${sortHead(PCOLS, ps, 'ps')}<th></th></tr></thead><tbody>
      ${list.slice(0, first).map(row).join('')}
      </tbody></table></div>`;
    if (list.length > first) drawRest($('#ptbl tbody'), list, first, row, search);
    search();
  }
  renderPilots();
  // Ett sett hendelser for hele tabellen: radene kommer i porsjoner, og alle skal virke
  $('#ptbl').onclick = async (e) => {
    const sortBy = e.target.closest('[data-ps]'), del = e.target.closest('[data-pdel]');
    if (sortBy) { const focus = keepFocus($('#ptbl')); sortClick(ps, sortBy.dataset.ps, ['name', 'club', 'first']); save({ psort: ps.sort, pdir: ps.dir }); renderPilots(); focus(); }
    if (!del) return;
    const p = plist.find((x) => x.id === del.dataset.pdel);
    // Med et år eller en klasse valgt gjelder tallene i lista bare utvalget, så de står ikke i spørsmålet
    if (!confirm(`Slette ${p.name} med ${st.pyear || st.pcls !== 'alle' ? 'alle turer og spor' : `${p.n} turer og ${p.saved} spor`} fra flyloggen? Senere hentinger hopper over piloten.`)) return;
    await Store.ext.remove(p.id); toast(`${p.name} er slettet`); route();
  };
  $('#ptbl').onchange = async (e) => { const el = e.target.closest('[data-ph]'); if (!el) return; await Store.ext.setHidden(el.dataset.ph, !el.checked); route(); };
  $('#psq').oninput = search;
  // Et annet år eller en annen klasse henter bare tallene per pilot på nytt. Bare det siste svaret brukes.
  let seq = 0;
  const refresh = async () => {
    const my = ++seq;
    try { const r = await Store.ext.pilots(club, pq()); if (!stale() && my === seq) { plist = r.pilots; renderPilots(); } } catch (e) { toast(e.message); }
  };
  $('#pyear').onchange = (e) => { save({ pyear: okYear(e.target.value) }); refresh(); };
  $('#pcls').onchange = (e) => { save({ pcls: okCls(e.target.value, 'alle') }); refresh(); };
  $('#ccls').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; save({ cls: b.dataset.v }); route(); };
  $('#cview').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; save({ view: b.dataset.v }); route(); };
  if ($('#xclub')) $('#xclub').onchange = (e) => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extClub: e.target.value }); location.hash = '#/klubbpiloter' + (e.target.value ? '?klubb=' + e.target.value : ''); };
}

// Én klubbpilot som en oversikt, slik forsiden er for deg: nøkkeltall, rekorder, flytimer, startsteder, vinger, år og
// turene. For alle år eller ett år (#/klubbpiloter/<id>/<år>), og for alle klasser eller én (?klasse=SPG).
async function pageClubPilot(pid, yearArg) {
  const stale = pageToken();
  if (!/^fl-\d{1,9}$/.test(pid)) { view.innerHTML = '<header class="page-head"><h1><a class="crumb" href="#/klubbpiloter">Piloter</a></h1></header><p>Finner ikke piloten.</p>'; return; }
  view.innerHTML = '<section class="card"><p class="muted">Henter piloten …</p></section>';
  // all=1: også piloter utenfor klubbene, som dem fra samme startsted samme dag
  const [{ pilots }, { flights }] = await Promise.all([Store.ext.pilots('', { id: pid }), Store.ext.flights({ hidden: '1', all: '1', limit: 20000, pilot: pid })]);
  if (stale()) return;
  const p = pilots.find((x) => x.id === pid);
  // Vingene lenker til modellen i registeret: de mest brukte tekstene kobles på serveren før siden tegnes
  const gcount = new Map(); for (const f of flights) if (f.glider) gcount.set(f.glider, (gcount.get(f.glider) || 0) + 1);
  const wingOf = await matchGliders([...gcount].sort((a, b) => b[1] - a[1]).map(([g]) => g));
  if (stale()) return;
  const name = p?.name || flights[0]?.pilot || 'Ukjent pilot', clubShort = p?.club?.short || flights[0]?.club || '';
  // Klubbene piloten er medlem av, med lenke til klubbsiden. Mangler de, er de ikke hentet ennå.
  const pClubs = p?.clubs?.length ? p.clubs : p?.club ? [p.club] : [];
  const clubsLine = pClubs.length
    ? `${pClubs.length === 1 ? 'Medlem av' : 'Medlem av klubbene'} ${pClubs.map((c) => `<a href="#/klubb?klubb=${encodeURIComponent(c.id)}">${esc(c.name || c.short || 'klubben')}</a>`).join(', ')}`
    : `Klubben er ikke hentet ennå. Den kommer med neste kjøring av bokmerket.`;
  const kl = new URLSearchParams(location.hash.split('?')[1] || '').get('klasse');
  // Klassen og året fra adressen brukes bare når de er gyldige
  const cls = Object.keys(EXT_CLS).find((k) => k === kl) || '', year = /^[12]\d{3}$/.test(yearArg || '') ? String(+yearArg) : '';
  const to = (y, c) => `#/klubbpiloter/${pid}${y ? '/' + y : ''}${c ? '?klasse=' + c : ''}`;
  const yearOf = (f) => (/^\d{4}/.test(f.date || '') && !/^0000/.test(f.date) ? f.date.slice(0, 4) : null);
  const known = (f) => !/-00/.test(f.date || '');
  const inCls = flights.filter((f) => !cls || f.cls === cls);
  const l = inCls.filter((f) => !year || yearOf(f) === year);
  const years = [...new Set([...flights.map(yearOf).filter(Boolean), ...(year ? [year] : [])])].sort().reverse();
  const classes = [...new Set([...flights.map((f) => f.cls), ...(cls ? [cls] : [])])].sort();
  // Tall per gruppe (år, startsted, vinge, klasse, land): turer, starter, flydager, tid, km, lengste og siste dato
  const group = (list, key) => {
    const m = new Map();
    for (const f of list) {
      const k = key(f); if (k == null) continue;
      if (!m.has(k)) m.set(k, { n: 0, starts: 0, dates: new Set(), sec: 0, km: 0, maxSec: 0, maxKm: 0, last: '', first: '', lastTrip: null, firstTrip: null, texts: new Map() });
      const x = m.get(k), when = `${f.date || ''} ${f.time || ''}`;
      x.n++; x.starts += f.starts || 1; x.sec += f.durationSec || 0; x.km += f.distanceKm || 0;
      x.maxSec = Math.max(x.maxSec, f.durationSec || 0); x.maxKm = Math.max(x.maxKm, f.distanceKm || 0);
      if (known(f)) x.dates.add(f.date);
      if ((f.date || '') > x.last) x.last = f.date;
      // Første og siste tur (med lenke): bare turer med kjent dato teller
      if (known(f) && f.date && (!x.firstTrip || when < x.firstWhen)) { x.first = f.date; x.firstWhen = when; x.firstTrip = f.tripId; }
      if (known(f) && f.date && (!x.lastTrip || when > x.lastWhen)) { x.lastWhen = when; x.lastTrip = f.tripId; }
      if (f.glider) x.texts.set(f.glider, (x.texts.get(f.glider) || 0) + 1);
    }
    return m;
  };
  const none = { n: 0, starts: 0, dates: new Set(), sec: 0, km: 0, maxSec: 0, maxKm: 0, last: '' };
  const T = group(l, () => 1).get(1) || none, TC = group(inCls, () => 1).get(1) || none;
  const byYear = group(inCls, yearOf);
  const sites = [...group(l, (f) => f.takeoff || 'Ukjent startsted')].sort((a, b) => b[1].starts - a[1].starts);
  // Vingene slås sammen per modell i registeret, så ulike skrivemåter av samme vinge blir én rad (første og siste tur
  // gjelder alle). Navnet er skrivemåten piloten har brukt mest. Tekster som ikke er koblet, står hver for seg.
  const wings = [...group(l, (f) => (f.glider ? (wingOf.get(f.glider) ? 'm:' + wingOf.get(f.glider) : f.glider) : 'Ukjent vinge'))]
    .map(([k, x]) => [x.texts.size ? [...x.texts].sort((a, b) => b[1] - a[1])[0][0] : k, x])
    .sort((a, b) => b[1].sec - a[1].sec || b[1].n - a[1].n);
  const byCls = [...group(l, (f) => f.cls || 'ANNET')].sort((a, b) => b[1].n - a[1].n);
  const byLand = [...group(l, (f) => flCountry(f.countryId))].sort((a, b) => b[1].n - a[1].n);
  // Rekorder. Turene kommer med nyeste dato først.
  const top = (g) => l.reduce((b, f) => ((g(f) || 0) > (b ? g(b) || 0 : 0) ? f : b), null);
  const longest = top((f) => f.durationSec), farthest = top((f) => f.distanceKm);
  const dated = l.filter(known), last = dated[0] || l[0], first = dated[dated.length - 1];
  const rec = (label, f, value, sub = (x) => extDate(x.date)) => (f ? `<a class="rec" href="#/tur/x-${esc(f.tripId)}"><span>${label}</span><b>${value(f)}</b><em>${esc(startLabel(f.takeoff) || 'Ukjent startsted')}</em><em>${sub(f)}</em></a>` : '');
  const records = rec('Lengste tur', longest, (f) => fmtDur(f.durationSec)) + rec('Lengste distanse', farthest, (f) => num(f.distanceKm, 1) + ' km')
    + (first !== last ? rec('Første tur', first, (f) => extDate(f.date), (f) => fmtDur(f.durationSec)) : '') + rec('Siste tur', last, (f) => extDate(f.date), (f) => fmtDur(f.durationSec));
  // Flytimer per måned for et år, ellers per år: de siste 15 årene fram til siste år med turer, også år uten turer
  const span = years.length ? Array.from({ length: Math.min(15, +years[0] - +years[years.length - 1] + 1) }, (_, i) => String(+years[0] - i)) : [];
  const chart = year
    ? Charts.bars(MONTHS.map((m, i) => ({ label: m, value: l.filter((f) => +(f.date || '').slice(5, 7) === i + 1).reduce((a, f) => a + (f.durationSec || 0), 0) / 3600 })), { unit: 't', name: 'Timer per måned' })
    : Charts.bars(span.reverse().map((y) => ({ label: `'${y.slice(2)}`, title: y, value: (byYear.get(y)?.sec || 0) / 3600 })), { unit: 't', name: 'Timer per år' });
  const outside = year ? l.filter((f) => !/^\d{4}-(0[1-9]|1[0-2])/.test(f.date || '')).length : l.filter((f) => !yearOf(f)).length;
  const what = [year || 'alle år', cls ? EXT_CLS[cls] : ''].filter(Boolean).join(', ');
  const yearSel = `<select id="pyr" aria-label="År"><option value="">Alle år</option>${years.map((y) => `<option value="${esc(y)}" ${y === year ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select>`;
  const clsSel = classes.length > 1 ? `<select id="pkl" aria-label="Klasse"><option value="">Alle klasser</option>${classes.map((c) => `<option value="${esc(c)}" ${c === cls ? 'selected' : ''}>${esc(EXT_CLS[c] || c)}</option>`).join('')}</select>` : '';
  const sum = (x, label, href) => `<tr class="sum"><th>${href ? `<a href="${esc(href)}">${label}</a>` : label}</th><td class="r"><b>${num(x.n)}</b></td><td class="r"><b>${num(x.dates.size)}</b></td><td class="r"><b>${hours(x.sec)}</b></td><td class="r"><b>${x.km ? num(x.km, 0) : ''}</b></td><td class="r"><b>${x.maxSec ? fmtDur(x.maxSec) : ''}</b></td></tr>`;
  view.innerHTML = `<header class="page-head"><div><div class="crumbs"><a href="#/klubb">Klubb</a> › <a href="#/klubbpiloter${p?.club?.id ? '?klubb=' + esc(p.club.id) : ''}">Piloter</a></div>
      <h1>${esc(name)}${clubShort ? ` <span class="badge"${p?.club?.name ? ` title="${esc(p.club.name)}"` : ''}>${esc(clubShort)}</span>` : ''}</h1>
      <p class="pclubs muted">${clubsLine}</p></div>
      <div class="actions">${yearSel}${clsSel}${p ? `${Store.me?.extRead ? '' : '<button class="btn sm" id="prefetch">Hent turlista på nytt</button> '}<a class="btn sm" href="${esc(p.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a>` : ''}</div></header>
    <p class="muted small">Fra ${EXT_NAME}, bare synlig for deg. Tallene gjelder ${esc(what)}.</p>
    <section class="kpis">
      ${kpi('Turer', num(T.n), `${num(T.starts)} starter · ${num(T.dates.size)} flydager`)}
      ${kpi('Flytid', hours(T.sec) + ' t', T.n ? 'snitt ' + fmtDur(T.sec / T.n) : '')}
      ${kpi('Distanse', num(T.km, 0) + ' km', `${num(sites.length)} startsteder`)}
      ${kpi('Lengste tur', T.maxKm ? num(T.maxKm, 1) + ' km' : '–', T.maxSec ? 'lengst i tid ' + fmtDur(T.maxSec) : '')}
    </section>
    ${records ? `<section class="records">${records}</section>` : ''}
    <div class="grid2">
      <section class="card flush"><h2 class="pad">Per år${cls ? ', ' + esc(EXT_CLS[cls]) : ''}</h2>
        <div id="pyears"></div></section>
      <section class="card flush"><div class="card-head pad"><h2>Startsteder</h2><span class="sp"></span><a class="small" href="#/flysteder?pilot=${esc(pid)}">Se på kartet →</a></div>
        <div id="psites"></div></section>
    </div>
    <div class="grid2">
      <section class="card"><h2>Flytimer ${year ? 'per måned, ' + esc(year) : 'per år'}</h2>${chart}${outside ? `<p class="muted small">${num(outside)} ${outside === 1 ? 'tur' : 'turer'} uten ${year ? 'måned' : 'år'} er ikke med.</p>` : ''}</section>
      <section class="card flush"><h2 class="pad">Vinger</h2>
        <div id="pwings"></div>
        <p class="small pad"><b>Klasser:</b> ${byCls.map(([k, x]) => `${esc(EXT_CLS[k] || k)} <span class="muted">${num(x.n)}</span>`).join(' · ') || '–'}<br>
          <b>Land:</b> ${byLand.map(([k, x]) => `${esc(k)} <span class="muted">${num(x.n)}</span>`).join(' · ') || '–'}</p></section>
    </div>
    <section class="card flush"><div class="card-head pad"><h2>Turer</h2><span class="sp"></span><span class="muted small">Klikk på en kolonne for å sortere</span></div><div id="ptrips"></div></section>
    ${p && !Store.me?.extRead ? `<section class="card"><h2>Kontoer</h2><div class="small">${p.aliases.length ? `<p>Slått sammen med: ${p.aliases.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)} (${EXT_NAME} ${esc(a.extId)}) ↗</a> <button class="btn sm" data-unmerge="${esc(a.id)}">Skill ut</button>`).join(' · ')}</p>` : ''}
        <p><label>Samme person som <select id="pmerge"><option value="">Velg pilot …</option>${pilots.filter((x) => x.id !== p.id).sort((a, b) => a.name.localeCompare(b.name, 'nb')).map((x) => `<option value="${esc(x.id)}">${esc(x.name)} (${num(x.n)} turer)</option>`).join('')}</select></label>
        <button class="btn sm" id="pmergebtn">Slå sammen</button></p><p class="muted">Turene til piloten du velger, flyttes hit, og senere hentinger fra den kontoen havner også her.</p>
        ${Store.me?.owner && IN_APP ? `<p class="muted">Turene gis til en bruker på Flyloggs egen adresse. ${ownOnly(location.hash, 'Åpne der', 'small')}</p>` : Store.me?.owner ? `<p><label>Gi turene til brukeren <select id="plink"><option value="">Ingen</option></select></label></p>
        <p class="muted">Når piloten har fått tilgang under Innstillinger › Brukere, kan du gi turene du har hentet, til den brukeren, også før første innlogging.
          Det er en kopi: du beholder dine. Turene importeres i loggen til piloten første gang piloten åpner Flylogg, med spor, vinge og startsted, men uten kommentarer.</p>` : ''}</div></section>` : ''}`;
  // Er klubbpiloten koblet til en bruker som viser statistikken sin for deg, er det samme person: fanen «I Flylogg»
  if (p) Promise.all([Store.members.pilots().then((r) => r.pilots).catch(() => []), Store.ext.sync().catch(() => null)]).then(([users, sync]) => {
    const u = users.find((x) => extPilotOf(x.id, [p], sync, x.me));
    if (u && !stale() && !$('.pilottabs')) view.insertAdjacentHTML('afterbegin', pilotTabs(u.id, p.id, 'kilde', EXT_NAME));
  });
  // Startsteder, år og vinger, sortert på kolonnen du klikker på. Lange lister viser de første og en knapp for resten.
  const gval = (k) => ({ k: ([key]) => key, days: ([, x]) => x.dates.size, last: ([, x]) => x.last || '', first: ([, x]) => x.first || '' }[k] || (([, x]) => x[k] || 0));
  function sortTable(id, cols, rows, st, row, { limit = Infinity, foot = '' } = {}) {
    const draw = () => {
      const cmp = byVal(gval(st.sort), st.dir), list = [...rows].sort((a, b) => cmp(a, b) || String(a[0]).localeCompare(String(b[0]), 'nb'));
      const shown = st.all ? list : list.slice(0, limit);
      $(id).innerHTML = !list.length ? '<p class="hn-empty">Ingen turer.</p>' : `<div class="hscroll"><table class="tbl small"><thead><tr>${sortHead(cols, st, 'ts')}</tr></thead><tbody>
        ${shown.map(row).join('')}${foot}</tbody></table></div>${list.length > shown.length ? `<p class="pad2"><button class="btn sm" data-tall>Vis alle ${num(list.length)}</button></p>` : ''}`;
      $$(`${id} [data-ts]`).forEach((b) => b.onclick = () => { const focus = keepFocus($(id)); sortClick(st, b.dataset.ts, ['k']); draw(); focus(); });
      const all = $(`${id} [data-tall]`); if (all) all.onclick = () => { st.all = true; draw(); };
    };
    draw();
  }
  sortTable('#psites', [['k', 'Startsted'], ['starts', 'Starter', 'r'], ['sec', 'Timer', 'r'], ['maxKm', 'Maks km', 'r'], ['last', 'Siste']], sites, { sort: 'starts', dir: -1 },
    ([k, x]) => `<tr><td>${esc(k)}</td><td class="r">${num(x.starts)}</td><td class="r">${hours(x.sec)}</td><td class="r">${x.maxKm ? num(x.maxKm, 1) : ''}</td><td class="nowrap">${extDate(x.last)}</td></tr>`, { limit: 10 });
  sortTable('#pyears', [['k', 'År'], ['n', 'Turer', 'r'], ['days', 'Dager', 'r'], ['sec', 'Timer', 'r'], ['km', 'Km', 'r'], ['maxSec', 'Lengste', 'r']],
    years.filter((y) => byYear.has(y)).map((y) => [y, byYear.get(y)]), { sort: 'k', dir: -1 },
    ([y, x]) => `<tr class="${y === year ? 'mine' : ''}"><td><a href="${esc(to(y, cls))}">${esc(y)}</a></td><td class="r">${num(x.n)}</td><td class="r">${num(x.dates.size)}</td><td class="r">${hours(x.sec)}</td><td class="r">${x.km ? num(x.km, 0) : ''}</td><td class="r">${x.maxSec ? fmtDur(x.maxSec) : ''}</td></tr>`,
    { foot: sum(TC, 'Alle år', year ? to('', cls) : '') });
  const tripDate = (d, trip) => (trip ? `<a href="#/tur/x-${esc(trip)}">${extDate(d)}</a>` : extDate(d));
  if (wings.length) sortTable('#pwings', [['k', 'Vinge'], ['n', 'Turer', 'r'], ['sec', 'Timer', 'r'], ['first', 'Første'], ['last', 'Siste']], wings, { sort: 'sec', dir: -1 },
    ([k, x]) => `<tr><td>${wingLink(esc(k), wingOf.get(k), { pilot: pid })}</td><td class="r">${num(x.n)}</td><td class="r">${hours(x.sec)}</td><td class="nowrap">${tripDate(x.first, x.firstTrip)}</td><td class="nowrap">${tripDate(x.last, x.lastTrip)}</td></tr>`, { limit: 8 });
  // Turene i utvalget, sortert på kolonnen du klikker på. De første 100 vises, og flere kan hentes fram.
  // Samme oppsett som Turer i menyen (flightTable i overview.js): dato og klokkeslett, gren, flysted, vinge, tid, starter
  // og km, og hele raden går til turen. Det som bare gjelder egne turer (synlighet, redigering, hull), er ikke med.
  const FCOLS = [['date', 'Dato'], ['cls', '<span class="sr">Gren</span>'], ['takeoff', 'Flysted'], ['glider', 'Vinge'], ['sec', 'Tid', 'r'], ['starts', 'Starter', 'r'], ['km', 'XC', 'r'], ['tg', 'Samtidig', 'r']];
  // «Samtidig»: andre piloter i lufta på samme sted samtidig, med samme regel og ett kall for hele lista som i Turer
  // (airTogether). Tabellen vises først, og tallene fylles inn når svaret kommer.
  let together = null;
  const tgOf = (f) => (together && together.get(f.tripId)) || [];
  const fval = { date: (f) => `${f.date || ''} ${f.time || ''}`, cls: (f) => EXT_CLS[f.cls] || f.cls || '', takeoff: (f) => f.takeoff || '', glider: (f) => f.glider || '',
    starts: (f) => f.starts || 1, sec: (f) => f.durationSec || 0, km: (f) => f.distanceKm || 0, tg: (f) => tgOf(f).length };
  const fs = { sort: 'date', dir: -1, shown: 100 };
  function renderTrips() {
    const cmp = byVal(fval[fs.sort], fs.dir);
    const rows = [...l].sort((a, b) => cmp(a, b) || fval.date(b).localeCompare(fval.date(a)));
    const mh = mHide(fs.sort);
    const siteCell = (f) => { const h = extStartHref(f.startId), t = esc(startLabel(f.takeoff) || '–'); return h ? `<a class="inlink" href="${esc(h)}">${t}</a>` : t; };
    $('#ptrips').innerHTML = !rows.length ? '<p class="hn-empty">Ingen turer i utvalget.</p>' : `<div class="hscroll"><table class="tbl rows"><thead><tr>${sortHead(FCOLS, fs, 'fs')}<th>Spor</th></tr></thead><tbody>
      ${rows.slice(0, fs.shown).map((f) => `<tr data-href="#/tur/x-${esc(f.tripId)}"><td data-go class="fdate"><a href="#/tur/x-${esc(f.tripId)}"><span class="nowrap">${extDate(f.date)}</span>${f.time ? ` <span class="muted nowrap">${esc(f.time)}</span>` : ''}</a>${f.dateFrom === 'spor' ? ` <span class="muted" title="Datoen mangler hos ${EXT_NAME} (${esc(f.flDate)}) og er hentet fra sporet">*</span>` : ''}${photoIcon(f)}</td>
        <td>${f.cls ? catBadge(f.cls) : ''}</td>
        <td data-m="a">${siteCell(f)}</td>
        <td class="fwing${f.glider ? '' : ' m-hide'}" title="${esc(f.glider || '')}">${wingLink(esc(f.glider || '–'), wingOf.get(f.glider), { pilot: pid })}</td>
        <td class="r" data-m="b">${fmtDur(f.durationSec)}</td><td class="r${mh('starts')}" data-l="Starter">${num(f.starts || 1)}</td>
        <td class="r" data-l="XC">${f.distanceKm ? num(f.distanceKm, 1) + ' km' : '–'}</td>
        <td class="r" data-u="samtidig">${together ? togetherCell(tgOf(f)) : '<span class="muted">…</span>'}</td>
        <td data-m="end">${f.trackSaved ? '<span class="badge src">spor</span>' : f.hasTrack ? '<span class="muted">spor mangler</span>' : '<span class="muted">uten spor</span>'} <a class="small" href="${esc(f.url)}" target="_blank" rel="noopener" aria-label="Turen hos ${EXT_NAME}">↗</a></td></tr>`).join('')}
      </tbody></table></div>${rows.length > fs.shown ? `<p class="pad2"><button class="btn sm" id="pmore">Vis ${num(Math.min(200, rows.length - fs.shown))} til</button> <span class="muted small">${num(fs.shown)} av ${num(rows.length)} vises</span></p>` : ''}`;
    $$('#ptrips [data-fs]').forEach((b) => b.onclick = () => { const focus = keepFocus($('#ptrips')); sortClick(fs, b.dataset.fs, ['cls', 'takeoff', 'glider']); renderTrips(); focus(); });
    const more = $('#pmore'); if (more) more.onclick = () => { fs.shown += 200; renderTrips(); };
  }
  renderTrips();
  const asFlight = (f) => ({ id: f.tripId, date: f.date, start: f.time ? new Date(`${f.date}T${f.time}:00`).getTime() : null, duration: f.durationSec || 0,
    extRef: { startId: f.startId || null, tripId: f.tripId } });
  airTogether(l.filter((f) => f.date && f.time).map(asFlight)).then((tg) => { if (stale()) return; together = tg; renderTrips(); }, () => { if (stale()) return; together = new Map(); renderTrips(); });
  $('#pyr').onchange = (e) => { location.hash = to(years.find((y) => y === e.target.value) || '', cls); };
  if ($('#pkl')) $('#pkl').onchange = (e) => { location.hash = to(year, classes.find((c) => c === e.target.value) || ''); };
  if (!p || Store.me?.extRead) return; // den som bare leser, har ingen knapper for kontoene
  if ($('#plink')) {
    // Brukerne som har logget inn. Tilgang gis i Konto, og personen finnes her først etter første innlogging.
    Store.members.users().then(({ users }) => {
      const sel = $('#plink'); if (!sel) return;
      const list = users.filter((u) => !u.me).map((u) => ({ id: u.id, name: u.name || u.id })).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
      sel.insertAdjacentHTML('beforeend', list.map((u) => `<option value="${esc(u.id)}" ${u.id === p.linkedUser ? 'selected' : ''}>${esc(u.name)}</option>`).join(''));
      if (p.linkedUser && !list.some((u) => u.id === p.linkedUser)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(p.linkedUser)}" selected>Bruker som er fjernet</option>`);
    }).catch(() => {});
    $('#plink').onchange = async (e) => {
      const sel = e.target, u = sel.value, label = sel.options[sel.selectedIndex].textContent;
      sel.disabled = true;
      try { await Store.ext.link(p.id, u || null); p.linkedUser = u || null; toast(u ? `${label} kan nå importere turene til ${p.name}` : `Turene til ${p.name} er ikke lenger gitt til noen`); }
      catch (err) { sel.value = p.linkedUser || ''; toast('Kunne ikke lagre: ' + err.message); }
      finally { sel.disabled = false; }
    };
  }
  $('#prefetch').onclick = async () => { await Store.ext.refetch(p.id); toast(`Hele turlista til ${p.name} hentes på nytt neste gang du kjører bokmerket`); };
  $('#pmergebtn').onclick = async () => {
    const o = pilots.find((x) => x.id === $('#pmerge').value); if (!o) return;
    if (!confirm(`Slå sammen ${o.name} (${o.n} turer) med ${p.name}?`)) return;
    await Store.ext.merge(o.id, p.id); toast(`${o.name} er slått sammen med ${p.name}`); route();
  };
  $$('[data-unmerge]').forEach((b) => b.onclick = async () => {
    if (!confirm('Skille ut kontoen igjen? Turene flyttes tilbake neste gang du kjører bokmerket.')) return;
    await Store.ext.unmerge(b.dataset.unmerge); toast('Skilt ut. Kjør bokmerket for å hente turene på nytt.'); route();
  });
}

// Landene der bokmerket henter lista over klubbene (ett oppslag per land og kjøring). Norge er standard. Pilotene
// hentes bare for klubbene som er valgt, så et land her gir ingen henting av turer før du velger klubber der.
const flClubCountries = () => { const l = Store.LS.get('prefs', {}).flClubCountries; return Array.isArray(l) && l.length ? l.map(String).filter((x) => /^\d{1,5}$/.test(x)) : ['160']; };
// Klubbene hos kilden under Innstillinger: valgte først, med søk og land. Et valg lagres med en gang.
function renderFlClubs(clubs) {
  const box = $('#flclubs'), info = $('#flclubn');
  if (!box || !info) return;
  const picked = clubs.filter((c) => c.harvest);
  const lands = flClubCountries(), inList = [...new Set(clubs.map((c) => String(c.countryId || '')))].filter(Boolean);
  const landOpts = [...new Set([...lands, ...inList])].map((id) => [id, flCountry(id)]).sort((a, b) => a[1].localeCompare(b[1], 'nb'));
  const landSel = $('#flcland')?.value ?? '';
  info.textContent = !clubs.length ? `Kjør bokmerket én gang, så kommer lista over klubbene på ${EXT_NAME} her.`
    : `${picked.length ? `${picked.length} ${picked.length === 1 ? 'klubb' : 'klubber'} valgt: ${picked.map((c) => c.short).join(', ')}.` : 'Ingen klubber valgt.'} Lista kommer fra ${EXT_NAME} og oppdateres når du kjører bokmerket.`;
  const countryPick = `<details class="small" id="flcountries"><summary>Klubblista hentes fra: ${esc(lands.map(flCountry).join(', '))}</summary>
      <p class="muted">Bokmerket henter lista over klubbene i landene som er krysset av, med ett oppslag per land. Turene hentes bare for klubbene du velger i lista under.</p>
      <div class="chips">${Object.entries(FL_COUNTRY).sort((a, b) => a[1].localeCompare(b[1], 'nb')).map(([id, n]) => `<label class="chk"><input type="checkbox" data-flland="${esc(id)}" ${lands.includes(id) ? 'checked' : ''}> ${esc(n)}</label>`).join(' ')}</div></details>`;
  if (!clubs.length) { box.innerHTML = countryPick; bindCountries(); return; }
  const q = ($('#flclubq')?.value || '').trim().toLowerCase();
  const shown = (c) => (!q || String(c.name || '').toLowerCase().includes(q)) && (!landSel || String(c.countryId) === landSel);
  box.innerHTML = `${countryPick}<p class="row-actions"><input type="search" id="flclubq" placeholder="Finn klubb" aria-label="Finn klubb" value="${esc(q)}">
      ${landOpts.length > 1 ? `<select id="flcland" aria-label="Land"><option value="">Alle land</option>${landOpts.map(([id, n]) => `<option value="${esc(id)}" ${id === landSel ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}
      <button class="btn sm" id="flcall" title="Velger alle klubbene som vises i lista">Velg alle</button>
      <button class="btn sm" id="flcnone" title="Fjerner valget på alle klubbene som vises i lista">Fjern alle</button></p>
    <div class="scroll"><table class="tbl small"><thead><tr><th>Hent</th><th>Klubb</th><th>Land</th><th>Kortnavn</th><th class="r" title="Piloter i klubben på ${EXT_NAME}">Piloter</th><th class="r" title="Piloter som er hentet hit">Hentet</th><th>Sist hentet</th></tr></thead><tbody>
    ${clubs.map((c) => `<tr data-name="${esc(String(c.name || '').toLowerCase())}" data-land="${esc(String(c.countryId || ''))}"${shown(c) ? '' : ' hidden'}>
      <td><input type="checkbox" data-flc="${esc(c.id)}" ${c.harvest ? 'checked' : ''} aria-label="Hent ${esc(c.name || c.id)}"></td>
      <td>${esc(c.name || c.id)}</td><td>${esc(flCountry(c.countryId))}</td><td><span class="badge" title="${c.reg ? `Fra ${esc(REG_CLUBS)}` : 'Laget av navnet'}">${esc(c.short)}</span></td>
      <td class="r">${c.members ?? ''}</td><td class="r">${c.pilots ? num(c.pilots) : ''}</td><td class="nowrap">${c.lastRun ? fmtDate(new Date(c.lastRun).toISOString().slice(0, 10)) : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
  // Søket og landet snevrer inn lista, og «Velg alle» gjelder bare klubbene som vises
  const filter = () => { const v = $('#flclubq').value.trim().toLowerCase(), l = $('#flcland')?.value || ''; $$('#flclubs tr[data-name]').forEach((tr) => { tr.hidden = (!!v && !tr.dataset.name.includes(v)) || (!!l && tr.dataset.land !== l); }); };
  $('#flclubq').oninput = filter;
  if ($('#flcland')) $('#flcland').onchange = filter;
  bindCountries();
  // «Velg alle» og «Fjern alle» gjelder klubbene som vises, så søket kan snevre inn utvalget
  const bulk = async (on) => {
    const ids = $$('#flclubs tr[data-name]').filter((tr) => !tr.hidden).map((tr) => tr.querySelector('[data-flc]').dataset.flc)
      .filter((id) => !!clubs.find((x) => x.id === id)?.harvest !== on);
    if (!ids.length) { toast(on ? 'Alle klubbene i lista er allerede valgt' : 'Ingen av klubbene i lista er valgt'); return; }
    const n = `${ids.length} ${ids.length === 1 ? 'klubb' : 'klubber'}`;
    if (on && !confirm(`Velge ${n} til? Første gang hentes hele historikken til hver pilot, så det tar lang tid med mange klubber.`)) return;
    if (!on && !confirm(`Fjerne valget på ${n}? Det som er hentet, blir liggende.`)) return;
    try {
      renderFlClubs(await Store.ext.setClubs(ids, on));
      toast(on ? `${n} hentes neste gang du kjører bokmerket` : `${n} hentes ikke lenger. Det som er hentet, blir liggende.`);
    } catch (e) { toast(e.message); }
  };
  $('#flcall').onclick = () => bulk(true);
  $('#flcnone').onclick = () => bulk(false);
  // Landene for klubblista lagres i innstillingene dine. Minst ett land.
  function bindCountries() {
    $$('[data-flland]').forEach((el) => el.onchange = async () => {
      const on = $$('[data-flland]').filter((x) => x.checked).map((x) => x.dataset.flland);
      if (!on.length) { el.checked = true; toast('Velg minst ett land'); return; }
      try {
        await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), flClubCountries: on });
        toast(`Klubblista hentes fra ${on.map(flCountry).join(', ')} neste gang du kjører bokmerket`);
        const open = $('#flcountries')?.open; renderFlClubs(clubs); if ($('#flcountries')) $('#flcountries').open = !!open;
      } catch (e) { el.checked = !el.checked; toast(e.message); }
    });
  }
  $$('[data-flc]').forEach((el) => el.onchange = async () => {
    const c = clubs.find((x) => x.id === el.dataset.flc);
    try {
      renderFlClubs(await Store.ext.setClub(el.dataset.flc, el.checked));
      toast(el.checked ? `${c.name} hentes neste gang du kjører bokmerket` : `${c.name} hentes ikke lenger. Det som er hentet, blir liggende.`);
    } catch (e) { el.checked = !el.checked; toast(e.message); }
  });
}

// Forslag til startstedsregisteret fra andre brukere. Bare eieren ser dem, og godtar eller avviser alt fra én bruker om gangen.
async function flSuggestions() {
  const el = $('#flsug');
  if (!el) return;
  let r;
  try { r = await Store.flSites.suggestions(20); } catch { return; }
  if (!$('#flsug')) return;
  if (!r.total) { el.innerHTML = ''; return; }
  const kind = { site: 'Nytt startsted', nocoord: 'Uten koordinater', details: 'Detaljer', estimate: 'Posisjon fra spor' };
  const who = new Map(r.users.map((u) => [u.id, u.name || u.id]));
  const pos = (d) => (Number.isFinite(d?.lat) && Number.isFinite(d?.lon) ? ` (${d.lat.toFixed(4)}, ${d.lon.toFixed(4)})` : '');
  el.innerHTML = `<div class="alert"><p><strong>${num(r.total)} forslag til startstedsregisteret</strong> fra andre brukere venter. De er ikke i registeret, API-et eller MCP før du godtar dem.</p>
    <ul class="small">${r.users.map((u, i) => `<li>${esc(u.name || u.id)}: ${num(u.n)} forslag
      ${IN_APP ? '' : `<button class="btn sm" data-sug="accept" data-i="${i}">Godta alle</button> <button class="btn sm" data-sug="reject" data-i="${i}">Avvis alle</button>`}</li>`).join('')}</ul>
    ${IN_APP ? `<p class="small">Forslagene godtas eller avvises på Flyloggs egen adresse. ${ownOnly(location.hash, 'Åpne der', 'small')}</p>` : ''}
    <details><summary class="small">De siste ${num(r.suggestions.length)}</summary><ul class="small">${r.suggestions.map((x) => `<li>${esc(kind[x.kind] || x.kind)} ${esc(x.startId || x.key)}:
      ${esc(x.data?.name || x.current || '')}${pos(x.data)}${x.data?.descr ? ` – ${esc(String(x.data.descr).slice(0, 120))}` : ''}${x.data?.record ? ` – rekord: ${esc(x.data.record)}` : ''}${x.data?.link ? ` – lenke: ${esc(x.data.link)}` : ''}
      <span class="muted">fra ${esc(who.get(x.by) || x.by)}</span></li>`).join('')}</ul></details></div>`;
  $$('#flsug [data-sug]').forEach((b) => { b.onclick = async () => {
    const u = r.users[+b.dataset.i];
    $$('#flsug [data-sug]').forEach((y) => { y.disabled = true; });
    try {
      let n = 0, x;
      do { x = await Store.flSites.decide(b.dataset.sug, u.id); n += x.done; } while (x.left);
      toast(b.dataset.sug === 'accept' ? `${num(n)} forslag lagt inn i registeret` : `${num(n)} forslag avvist`);
    } catch (e) { toast(e.message); }
    flSuggestions();
  }; });
}

async function pageSource() {
  // Bokmerket laster koden fra flyloggen hver gang (beslutning 0009). Reserven har hele koden i lenken.
  const bm = { host: window.Src.get('ext.host') || '', name: window.Src.label('ext', ''), page: window.Src.get('ext.page') || '' };
  // Bokmerket henter alltid koden fra Flyloggs egen adresse (OWN), også under den samlede siden
  const code = window.HN_BOOKMARK(OWN, false, bm), full = window.HN_BOOKMARK(OWN, true, bm);
  view.innerHTML = `
    <header class="page-head"><h1><a class="crumb" href="#/innstillinger">Innstillinger i Flylogg</a> › ${EXT_NAME}</h1></header>
    <section class="card">
      <h2>Hent turene dine</h2>
      <ol class="steps">
        <li>Dra knappen under til bokmerkelinja i nettleseren (én gang).</li>
        <li>Gå til ${linkTo(window.Src.get('ext.home'), EXT_NAME)} og logg inn.</li>
        <li>Trykk på bokmerket. Det åpner flyloggen i et nytt vindu og sender turene hit.${IN_APP ? ` Bokmerket åpner Flylogg på ${esc(OWN.replace(/^https:\/\//, ''))}, og turene havner i den samme flyloggen.` : ''}</li>
      </ol>
      <p><a class="btn primary" id="flbm">Hent fra ${EXT_NAME}</a></p>
      ${code !== full ? `<p class="muted small">Bokmerket henter siste versjon fra flyloggen hver gang du bruker det, så du må bare dra det én gang.
        Får du en melding om at det ikke kunne lastes, kan du dra <a id="flbmfull">bokmerket med all koden</a> til bokmerkelinja i stedet.
        Det må dras på nytt når bokmerket endres.</p>` : ''}
      <p><label>Flystedsdatabase <select id="fldb">${[['', 'Ikke hent'], ['mine', 'Landene jeg har fløyet i'], ['all', 'Alle land (tar lang tid)']].map(([k, v]) => `<option value="${k}" ${k === (Store.LS.get('prefs', {}).flDb ?? 'mine') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <span class="muted small" id="fldbn"></span></p>
      <div id="flsug"></div>
      <p class="muted small">Bokmerket henter også detaljene fra hver startstedsside (region, startretninger, lenke, foto og høydeforskjellen som er skrevet inn der), for alle startstedene i databasen. Første gang tar det flere timer; stopper det, fortsetter neste kjøring der det slapp.</p>
      ${Store.me?.extRead ? `<h3>Klubbenes turer</h3>
      <p class="muted small">Klubbturene hentes av eieren av Flylogg. Du kan se dem, men ikke endre eller slette dem. Bokmerket henter bare dine egne turer.</p>
      <p><a class="small" href="#/klubbpiloter">Se klubbpilotene →</a></p>` : `<h3>Klubbenes turer</h3>
      <p class="muted small" id="flclubn">Henter klubbene …</p>
      <div id="flclubs"></div>
      <p><a class="small" href="#/klubbpiloter">Se klubbpilotene →</a></p>
      <h3>Analyse av klubbsporene</h3>
      <p class="muted small">Sporene analyseres her i nettleseren, slik som dine egne turer: avgang, landing, høyde, termikk, XC-poeng og vind.
        Resultatet lagres, så det kan brukes i statistikk og kart uten at sporene hentes på nytt. Det skjer av seg selv på serveren, noen spor hvert minutt,
        og her i nettleseren etter hver henting. Knappen analyserer her i tillegg, så det går fortere, så lenge siden står åpen.</p>
      <p><span class="muted small" id="xsn">Teller …</span> <button class="btn" id="xsgo" hidden>Analyser sporene</button></p>
      <p class="muted small">Klubbenes turer er alle de offentlige turene til pilotene i klubbene du velger på ${EXT_NAME}, med pilot, vinge, startsted og spor.
        Første gang hentes hele historikken til hver pilot (alle sider, alle år og land). Senere hentes bare nye turer fra klubbens turliste,
        og hele historikken til nye piloter. Bare de avhukede klubbene får pilotene og turlistene sine hentet, så huk av alle for å få alle pilotene.
        Sporene hentes for alle turene som er lagret, også fra klubber du har fjernet valget på, høyst 20 000 per kjøring, klubbpilotene og de nyeste først.
        Kommentarene tas ikke med. Bare du og de som har fått «Klubbturene i Flylogg» i Konto, ser dem, og de er aldri med i det åpne API-et.
        Første gang tar det lang tid med mange klubber. Lukker du vinduet, fortsetter bokmerket der det slapp neste gang.</p>`}
      <p class="muted small">Bokmerket kjører på ${EXT_NAME} i din egen økt, også for private turer, og flyloggen ser aldri innloggingen din.
        Det laster ned eksporten med alle turene, og henter bare de startstedene og sporene (KML) som mangler her.
        ${EXT_NAME} har ikke noe API ennå, så dette er en midlertidig løsning. Vinge, klasse og startsted fra ${EXT_NAME} er fasit.</p>
    </section>
    <div id="flold"></div><div id="flown"></div><div id="flres"></div>`;
  $('#flbm').setAttribute('href', code);
  if ($('#flbmfull')) $('#flbmfull').setAttribute('href', full);
  if (!Store.me?.extRead) Store.ext.clubs().then(renderFlClubs).catch(() => renderFlClubs([]));
  const xsLeft = pageToken();
  const xsCount = () => ExtStats.count().then((c) => {
    if (xsLeft() || !$('#xsn')) return;
    $('#xsn').textContent = c.tracks ? `${num(c.done)} av ${num(c.tracks)} spor er analysert.` : 'Ingen klubbspor er hentet ennå.';
    $('#xsgo').hidden = !c.tracks || c.done >= c.tracks || ExtStats.running;
  }).catch(() => { if (!xsLeft() && $('#xsn')) { $('#xsn').textContent = 'Fikk ikke telt sporene.'; $('#xsgo').hidden = ExtStats.running; } });
  const xsRun = () => {
    if ($('#xsgo')) $('#xsgo').hidden = true;
    return ExtStats.run({ stop: xsLeft, onProgress: (n) => { if (!xsLeft() && $('#xsn')) $('#xsn').textContent = `Analyserer … ${num(n)} spor så langt.`; } })
      .then(xsCount).catch((e) => { if ($('#xsn')) $('#xsn').textContent = 'Analysen stoppet: ' + e.message; });
  };
  if ($('#xsgo')) { $('#xsgo').onclick = xsRun; xsCount(); }
  $('#fldb').onchange = (e) => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flDb: e.target.value }); };
  Store.flSites.stats().then((st) => { if ($('#fldbn')) $('#fldbn').textContent = st.total ? `${num(st.total)} startsteder fra ${st.countries.length} land i databasen nå.` : 'Databasen er tom.'; })
    .catch(() => { if ($('#fldbn')) $('#fldbn').textContent = 'Fikk ikke telt startstedene i databasen nå. Prøv igjen senere.'; });
  if (Store.me?.owner) flSuggestions();
  else if ($('#flsug')) $('#flsug').innerHTML = '<p class="muted small">Startsteder og detaljer du henter som mangler i databasen, sendes som forslag til eieren av siden, som legger dem inn.</p>';
  $$('#flbm, #flbmfull').forEach((a) => { a.onclick = (e) => { e.preventDefault(); toast(`Dra lenken til bokmerkelinja, og trykk på bokmerket på ${EXT_NAME}.`); }; });

  // Egne turer (gjennomgangen) i #flown, framdriften og klubbene i #flres, så framdriften ikke skriver over gjennomgangen
  const res = $('#flres'), own = $('#flown'), siteInfo = new Map(), kml = new Map(), fails = [];
  let list = [], plan = null;
  const show = (t) => { res.innerHTML = `<section class="card"><p class="muted">${t}</p>${flRunning() ? '<p class="muted small">La dette vinduet stå på denne siden til hentingen er ferdig. Andre sider åpnes i en ny fane så lenge.</p>' : ''}</section>`; };
  if (!window.opener) { sharedFromOthers(); return; }
  let total = 0, dbSaved = 0, clubQ = Promise.resolve(), clubP = new Set(), clubActive = 0, clubWait = [], tracksPace = pacer(), clubN = 0, clubTracks = 0, clubSaved = 0, clubFail = 0, clubOn = false, bmV = 0, photoQ = Promise.resolve(), photoSaved = 0, photoFail = 0, photoN = 0;
  let clubSites = new Map(), sitesOk = 0, sitesNo = 0, detailsSaved = 0, detailsLeft = 0;
  const clubsDone = [], clubsPrev = [];
  // Gjennomgangen av egne turer er vist (bokmerket sier fra når egne turer er hentet, før klubbene)
  let ownShown = false;
  // Versjonen av meldingene fra bokmerket. Et eldre bokmerke virker, men henter tregere og må dras på nytt.
  const BM_V = 7;
  // Klubbens turliste for i fjor: hver gang i januar–mars (turer fra i fjor logges sent), ellers når den er eldre enn en uke
  // Eldre år av klubbenes turlister hentes på nytt én gang, så turene får startsteder som bare er tekst hos kilden (de ble
  // hoppet over før). Nyeste først, OLD_PER_RUN år per klubb per kjøring, til og med OLD_FROM.
  const OLD_FROM = 1980, OLD_PER_RUN = 15;
  const oldYears = (x) => {
    const done = new Set(x.yearsDone || []), out = [];
    for (let y = new Date().getFullYear() - 1; y >= OLD_FROM && out.length < OLD_PER_RUN; y--) if (!done.has(y)) out.push(y);
    return out;
  };
  const needPrev = (x) => new Date().getMonth() < 3 || !x.prevRun || Date.now() - x.prevRun > 7 * 864e5;
  show(`Venter på turene fra ${EXT_NAME} …`);
  const onMsg = async (e) => {
    if (e.origin !== FL || e.source !== window.opener || !e.data || typeof e.data.type !== 'string') return;
    const d = e.data;
    if (plan || d.type === 'flylogg-list') appState.flRunAt = Date.now();
    if (d.type === 'flylogg-hello') { if (!plan) window.opener.postMessage({ type: 'flylogg-ready' }, FL); return; }
    if (d.type === 'flylogg-list' && Array.isArray(d.flights)) {
      // Bokmerket venter på svaret. Mens flyloggen jobber, sier den fra hvert 5. sekund, og en feil sendes tilbake.
      const beat = setInterval(() => window.opener?.postMessage({ type: 'flylogg-busy' }, FL), 5000);
      try {
      list = d.flights.filter((x) => x && /^\d+$/.test(String(x.tripId)));
      show(`Sammenligner ${num(list.length)} turer fra ${EXT_NAME} med turene her …`);
      if (Array.isArray(d.wings)) applyOwnedWings(d.wings);
      plan = await planFl(list);
      show('Finner klubbene og startstedene som skal hentes …');
      const dbMode = Store.LS.get('prefs', {}).flDb ?? 'mine';
      const countries = dbMode === 'all' ? ['all'] : dbMode === 'mine' ? [...new Set(['160', ...list.map((x) => String(x.countryId || '')).filter((x) => /^\d+$/.test(x))])] : [];
      let skipCountries = [], dbCountries = [];
      try { dbCountries = (await Store.flSites.stats()).countries.filter((c) => c.n > 0).map((c) => String(c.country_id)); skipCountries = dbCountries; } catch { /* henter alt */ }
      // Detaljer fra startstedssidene (region, retninger, lenke, foto …) for alle startstedene i databasen som mangler dem.
      // Lagres underveis, så stopper hentingen, fortsetter neste kjøring der den slapp.
      let details = [];
      if (dbMode && dbCountries.length) {
        try { const r = await Store.flSites.missingDetails(dbCountries); details = r.sites; detailsLeft = r.left - r.sites.length; } catch { /* hoppes over */ }
      }
      // Klubbene: lista over klubbene i landene du har valgt (Norge som standard) hentes hver gang (til valget over),
      // pilotene bare for de valgte klubbene.
      // Et bokmerke fra før det kunne hente flere klubber (uten v), får ingen klubber, bare beskjed om å legge det inn på nytt.
      let club = null;
      try {
        let c = await Store.ext.sync();
        if (/^\d+$/.test(String(d.user || '')) && (!c || c.selfId !== String(d.user))) c = await Store.ext.setSync({ selfId: String(d.user) });
        const picked = (c?.clubs || []).filter((x) => x.harvest);
        bmV = +d.v || 0;
        if (d.v >= 2) {
          club = { clubs: picked.map((x) => ({ clubId: x.id, countryId: x.countryId, name: x.name, prevYear: needPrev(x), older: oldYears(x) })), countries: [...new Set([...flClubCountries(), ...picked.map((x) => String(x.countryId))])],
            donePilots: c?.donePilots || [], starts: picked.length ? await startsToScan(list) : [] };
        } else if (picked.length) {
          $('#flold').innerHTML = `<div class="alert">Bokmerket ditt er fra før det kunne hente flere klubber, så klubbene hoppes over denne gangen. Dra knappen «Hent fra ${EXT_NAME}» til bokmerkelinja på nytt, og bruk det nye bokmerket neste gang.</div>`;
        }
        if (d.v === 2 && picked.length) {
          $('#flold').innerHTML = `<div class="alert">Bokmerket ditt slår ikke opp startstedene til klubbene. Dra knappen «Hent fra ${EXT_NAME}» til bokmerkelinja på nytt, og bruk det nye bokmerket neste gang.</div>`;
        } else if (d.v >= 3 && d.v < BM_V) {
          $('#flold').innerHTML = `<div class="alert">Bokmerket ditt er en eldre versjon, som henter tregere. Dra knappen «Hent fra ${EXT_NAME}» til bokmerkelinja på nytt, slett det gamle, og bruk det nye neste gang.${code !== full ? ' Det nye henter alltid siste versjon, så da slipper du å dra det på nytt senere.' : ''}</div>`;
        }
      } catch { /* ingen klubber */ }
      clubOn = !!(club && (club.clubs.length || club.starts.length));
      window.opener.postMessage({ type: 'flylogg-want', tracks: plan.tracks, sites: plan.sitesNeeded, countries, skipCountries, club, details }, FL);
      show(`${list.length} turer på ${EXT_NAME}. ${plan.matched} finnes her. Henter ${plan.sitesNeeded.length} startsteder og ${plan.tracks.length} spor …`);
      } catch (err) {
        appState.flRunAt = 0;
        const msg = `Flyloggen stoppet før hentingen: ${err?.message || err}`;
        res.innerHTML = `<div class="alert">${esc(msg)}</div>`;
        window.opener?.postMessage({ type: 'flylogg-error', message: msg }, FL);
      } finally { clearInterval(beat); }
    } else if (d.type === 'flylogg-start') { total = (+d.sites || 0) + (+d.tracks || 0); }
    // Egne turer er hentet. De vises med en gang, så nye turer ikke venter på klubbene, som kan ta timer.
    else if (d.type === 'flylogg-own-done' && plan && !ownShown) { ownShown = true; await review(true); }
    else if (d.type === 'flylogg-site' && d.site && /^\d+$/.test(String(d.site.startId))) siteInfo.set(String(d.site.startId), d.site);
    else if (d.type === 'flylogg-track' && /^\d+$/.test(String(d.tripId)) && typeof d.kml === 'string' && d.kml.length < 15e6) {
      kml.set(String(d.tripId), d.kml);
      show(`Henter fra ${EXT_NAME} … ${siteInfo.size + kml.size + fails.length} av ${total}`);
    } else if (d.type === 'flylogg-sitedb' && Array.isArray(d.sites)) {
      let saved = 0;
      for (let i = 0; i < d.sites.length; i += 500) { const r = await Store.flSites.save(d.sites.slice(i, i + 500)); saved += (r.saved || 0) + (r.suggested || 0); }
      dbSaved += saved;
      show(`Flystedsdatabasen: land ${+d.index || 0} av ${+d.of || 0}, ${num(dbSaved)} startsteder ${Store.me?.owner ? 'lagret' : 'sendt som forslag'} …`);
    } else if (d.type === 'flylogg-sitedetails' && Array.isArray(d.sites)) {
      try { const r = await Store.flSites.saveDetails(d.sites.slice(0, 200)); detailsSaved += (r.saved || 0) + (r.suggested || 0); } catch (e) { fails.push(`startstedsdetaljer: ${esc(e.message)}`); }
      show(`Detaljer om startstedene: ${num(detailsSaved)} ${Store.me?.owner ? 'lagret' : 'sendt som forslag'}${detailsLeft > 0 ? `, ${num(detailsLeft)} gjenstår til neste kjøring` : ''} …`);
    } else if (d.type === 'flylogg-club-page' && /^\w{1,20}$/.test(String(d.id)) && typeof d.html === 'string' && d.html.length < 6e6) {
      // Bokmerket henter siden, serveren tolker den. Svaret styrer neste side.
      let r = {};
      try { r = await Store.ext.page({ kind: d.kind, uid: d.uid, club: d.club, html: d.html, startId: d.startId, countryId: d.countryId, dates: d.dates, offset: d.offset, year: d.year }); } catch (e) { fails.push(`klubbside: ${esc(e.message)}`); }
      clubN += r.saved || 0;
      window.opener.postMessage({ type: 'flylogg-club-ok', id: d.id, ...r }, FL);
      if (d.kind === 'clubs') Store.ext.clubs().then(renderFlClubs).catch(() => {});
      show(`Klubbenes turer: ${num(clubN)} nye eller endrede …`);
    } else if (d.type === 'flylogg-club-done' && /^\d+$/.test(String(d.club))) {
      clubsDone.push(String(d.club));
      if (d.prevYear === true) clubsPrev.push(String(d.club));
      // Årene som er hentet på nytt, lagres med en gang, så de ikke hentes igjen om kjøringen stopper senere
      const yrs = (Array.isArray(d.years) ? d.years : []).map(Number).filter(Number.isInteger);
      if (yrs.length) { const p = Store.ext.syncYears({ [String(d.club)]: yrs }).catch(() => {}); clubP.add(p); p.finally(() => clubP.delete(p)); }
    } else if (d.type === 'flylogg-club-listed') {
      await clubQ;
      const miss = (await Store.ext.missingTracks()).trips;
      clubTracks = miss.length;
      // Bildene på turene som ikke er hentet ennå, nyeste først (src/extphotos.js). Bokmerket henter dem etter sporene.
      const photos = await Store.ext.missingPhotos().catch(() => []);
      // Og bildene på startstedene, som bare eieren henter (src/flphotos.js)
      const sitePhotos = await Store.flSites.missingPhotos().catch(() => []);
      photoN = photos.length + sitePhotos.length;
      // Startstedene klubbturene bruker, men som mangler i flystedsdatabasen. Bare det nye bokmerket (v3) slår dem opp.
      const sites = bmV >= 3 ? await Store.ext.missingSites().catch(() => []) : [];
      clubSites = new Map(sites.map((s) => [s.startId, s]));
      window.opener.postMessage({ type: 'flylogg-club-want', tracks: miss, photos, sitePhotos, sites: sites.map((s) => ({ startId: s.startId, countryId: s.countryId })) }, FL);
      show(`Klubbenes turer: ${num(clubN)} nye eller endrede. Slår opp ${num(sites.length)} startsteder og henter ${num(miss.length)} spor …`);
    } else if (d.type === 'flylogg-club-site' && d.site && clubSites.has(String(d.site.startId))) {
      const s = clubSites.get(String(d.site.startId));
      const put = () => Store.ext.putSite({ startId: s.startId, countryId: s.countryId, name: s.name, lat: d.site.lat, lon: d.site.lon, ele: d.site.ele, description: d.site.description });
      clubQ = clubQ.then(() => put().catch(() => new Promise((r) => setTimeout(r, 5000)).then(put)).then((r) => { if (r.coords) sitesOk++; else sitesNo++; }).catch(() => {}));
      if ((sitesOk + sitesNo) % 10 === 0) show(`Startstedene til klubbene: ${num(sitesOk + sitesNo)} av ${num(clubSites.size)} slått opp${sitesNo ? `, ${num(sitesNo)} uten koordinater` : ''} …`);
    } else if (d.type === 'flylogg-club-track' && /^\d+$/.test(String(d.tripId)) && typeof d.kml === 'string' && d.kml.length < 15e6) {
      // Opptil fire spor lagres om gangen, og bare ett med lengre pauser når databasen er overbelastet (public/js/app/pace.js).
      // Det som ikke lagres, hentes ved neste kjøring. Bokmerket får kvittering for hvert spor, og venter når det ligger
      // for langt foran. Er innloggingen utløpt, stoppes hentingen med beskjed om det.
      const put = () => Store.ext.putTrack(String(d.tripId), d.kml);
      const p = (async () => {
        while (clubActive >= tracksPace.limit) await new Promise((r) => clubWait.push(r));
        clubActive++;
        try { await tracksPace.run(put); clubSaved++; }
        catch (e) {
          clubFail++;
          if (e.status === 401) window.opener?.postMessage({ type: 'flylogg-error', message: 'Innloggingen i flyloggen er utløpt. Last flyloggen på nytt, logg inn og kjør bokmerket igjen.' }, FL);
        } finally { clubActive--; for (let i = clubActive; i < tracksPace.limit && clubWait.length; i++) clubWait.shift()(); }
        window.opener?.postMessage({ type: 'flylogg-club-saved', n: clubSaved + clubFail }, FL);
      })();
      clubP.add(p); p.finally(() => clubP.delete(p));
      if (clubSaved % 10 === 0) show(`Klubbenes spor: ${num(clubSaved)} av ${num(clubTracks)} lagret${clubFail ? `, ${num(clubFail)} feilet` : ''} …`);
    } else if (d.type === 'flylogg-club-photo' && (/^\d{1,9}$/.test(String(d.tripId)) || /^\d{1,9}$/.test(String(d.startId)))) {
      // Ett bilde om gangen: siden gjør det mindre og lagrer to størrelser (js/app/photos.js). Bokmerket får kvittering
      // for hvert bilde, og venter når det ligger for langt foran.
      const buf = d.buf instanceof ArrayBuffer && d.buf.byteLength <= 25e6 ? d.buf : null;
      const p = photoQ = photoQ.then(() => (d.startId != null ? savePhoto(String(d.startId), buf, true) : savePhoto(String(d.tripId), buf))).then(() => { photoSaved++; }, () => { photoFail++; })
        .then(() => { window.opener?.postMessage({ type: 'flylogg-photo-saved', n: photoSaved + photoFail }, FL); });
      clubP.add(p); p.finally(() => clubP.delete(p));
      if ((photoSaved + photoFail) % 10 === 0) show(`Bilder på turene og startstedene: ${num(photoSaved)} av ${num(photoN)} lagret${photoFail ? `, ${num(photoFail)} feilet` : ''} …`);
    } else if (d.type === 'flylogg-club-track') {
      // Et spor som ikke kan lagres (f.eks. for stort), telles som feilet, så bokmerket ikke venter på kvittering for det
      clubFail++;
      window.opener?.postMessage({ type: 'flylogg-club-saved', n: clubSaved + clubFail }, FL);
    } else if (d.type === 'flylogg-fail') fails.push(`${esc(String(d.id))}: ${esc(String(d.message || ''))}`);
    else if (d.type === 'flylogg-error') { appState.flRunAt = 0; res.innerHTML = `<div class="alert">${esc(String(d.message || 'Ukjent feil'))}</div>`; }
    else if (d.type === 'flylogg-done' && plan) { appState.flRunAt = 0; window.removeEventListener('message', onMsg); await clubQ; await Promise.allSettled([...clubP]); if (clubOn) await Store.ext.syncDone(clubsDone, clubsPrev).catch(() => {}); if (clubOn) await estimateSites((t) => show(t)); Store.ext.clubs().then(renderFlClubs).catch(() => {});
      if (!ownShown) { ownShown = true; await review(true); }
      const clubMsg = `Klubbenes turer: ${num(clubN)} nye eller endrede turer og ${num(clubSaved)} spor lagret${clubFail ? `. ${num(clubFail)} spor ble ikke lagret og hentes neste gang du kjører bokmerket` : ''}${photoSaved ? `. ${num(photoSaved)} bilder lagret` : ''}`;
      if (clubOn) show(clubMsg); else res.innerHTML = '';
      if (clubOn && clubSaved) xsRun(); if (clubOn) toast(clubMsg); }
  };
  window.addEventListener('message', onMsg);
  cleanup.push(() => window.removeEventListener('message', onMsg));
  window.opener.postMessage({ type: 'flylogg-ready' }, FL);

  // Turer fra kilden som en annen bruker har hentet og gitt deg (en kopi). De går gjennom samme kobling og
  // gjennomgang som turene fra bokmerket, med spor og startsteder fra flyloggen i stedet for fra kilden.
  async function sharedFromOthers() {
    let shares = [];
    try { shares = await Store.ext.shared(); } catch { return; }
    if (!shares.length || !$('#flold')) return;
    $('#flold').innerHTML = `<section class="card"><h2>Turer gitt til deg</h2>
      ${shares.map((x, i) => `<p>${esc(x.fromName)} har hentet ${num(x.flights.length)} turer for ${esc(x.pilot)} fra ${EXT_NAME} (${num(x.flights.filter((f) => f.hasTrack).length)} med spor).
        <button class="btn sm primary" data-share="${i}">Se over og importer</button></p>`).join('')}
      <p class="muted small">Bare de offentlige turene på ${EXT_NAME}, uten kommentarer. Turer som finnes her fra før, kobles som med bokmerket. Du velger selv hva som lagres.
        Med bokmerket får du også private turer og vingelista din.</p></section>`;
    const first = appState.autoShared && shares.findIndex((x) => shareKey(x) === appState.autoShared);
    $$('#flold [data-share]').forEach((b) => b.onclick = async () => {
      const x = shares[+b.dataset.share], auto = appState.autoShared === shareKey(x);
      appState.autoShared = null;
      $$('#flold [data-share]').forEach((y) => { y.disabled = true; });
      try {
        list = x.flights.filter((f) => /^\d+$/.test(String(f.tripId))).map((f) => ({ tripId: String(f.tripId), date: `${f.date || ''} ${f.time || ''}`.trim(), durationSec: f.durationSec || 0,
          starts: f.starts || 1, glider: f.glider || '', cls: f.cls, tandem: !!f.multiplace, takeoff: f.takeoff || '', startId: f.startId || null, countryId: f.countryId || null, hasTrack: !!f.hasTrack }));
        show(`Sammenligner ${num(list.length)} turer med turene her …`);
        plan = await planFl(list);
        siteInfo.clear(); kml.clear();
        const ids = plan.sitesNeeded.map((y) => y.startId);
        for (let i = 0; i < ids.length; i += 200) {
          for (const st of (await Store.flSites.byStart(ids.slice(i, i + 200))).sites) {
            if (!siteInfo.has(st.startId)) siteInfo.set(st.startId, { startId: st.startId, countryId: st.countryId, lat: st.lat, lon: st.lon, description: st.descr || '' });
          }
        }
        for (let i = 0; i < plan.tracks.length; i += 20) {
          show(`Henter spor … ${num(i)} av ${num(plan.tracks.length)}`);
          for (const [id, t] of await Store.ext.sharedTracks(x.from, plan.tracks.slice(i, i + 20))) kml.set(id, t);
        }
        await review();
        res.innerHTML = '';
        if (auto) {
          // Første gang: lagres uten gjennomgang. Knappen over kan brukes igjen, og turer som finnes, kobles bare.
          // Merket om at turene er importert, lagres først når serveren har tatt imot turene.
          // En ny bruker velger først hvem som skal se turene, før noe lagres
          await firstVisChoice(res);
          if ($('#flman')) await $('#flman').onclick();
          if ($('#flimp')) { appState.autoSave = true; appState.sharePending = shareKey(x); $('#flimp').onclick(); } else { await markShared(shareKey(x)); toast('Turene er importert'); }
        }
      } catch (err) { res.innerHTML = `<div class="alert">Importen stoppet: ${esc(err?.message || String(err))}</div>`; }
      finally { $$('#flold [data-share]').forEach((y) => { y.disabled = false; }); }
    });
    if (first != null && first >= 0) $(`#flold [data-share="${first}"]`).click();
  }

  // Startsteder der du fløy med spor: bokmerket henter startstedssiden for året og lagrer de andre pilotene som fløy
  // der samme dag (også utenfor klubben). En dato sjekkes på nytt til 14 dager etter turen, fordi andre logger senere.
  async function startsToScan(items) {
    let scans = [];
    try { scans = (await Store.ext.startScans()).scans || []; } catch { /* sjekker alt */ }
    const at = new Map(scans.map((x) => [x.key, x.at])), by = new Map();
    for (const x of items) {
      const date = String(x.date || '').slice(0, 10), sid = String(x.startId || ''), cid = String(x.countryId || '');
      if (!x.hasTrack || !/^\d+$/.test(sid) || !/^\d+$/.test(cid) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '1990') continue;
      const done = at.get(`${sid}:${date}`);
      if (done && done > Date.parse(date) + 14 * 864e5) continue;
      const k = `${sid}:${date.slice(0, 4)}`;
      if (!by.has(k)) by.set(k, { startId: sid, countryId: cid, year: date.slice(0, 4), dates: [] });
      if (!by.get(k).dates.includes(date)) by.get(k).dates.push(date);
    }
    return [...by.values()];
  }

  // Kobler turlisten til turene her: lagret kobling, starttid innen 15 min, eller samme dag og lik flytid.
  // Vinge og klasse fra kilden er fasit for turene som finnes her.
  async function planFl(items) {
    const own = (await Store.allFlights()).filter((f) => isMine(f));
    const byTrip = new Map(own.filter((f) => f.extRef?.tripId).map((f) => [String(f.extRef.tripId), f]));
    const used = new Set(), keys = new Set(), smap = flSiteMap();
    const p = { tracks: [], fill: new Map(), manual: [], newTrack: [], twice: [], badDate: [], matched: 0, linked: 0, sitesNeeded: [] };
    const needSite = new Map(), save = [];
    for (const x of items) {
      const date = flDate(x.date), t = flTime(x.date), dur = +x.durationSec || 0;
      const key = `${x.date}|${dur}|${x.starts}`;
      if (/\d:\d{2}$/.test(x.date || '') && keys.has(key)) { p.twice.push(x); continue; } // ført to ganger der
      keys.add(key);
      if (x.startId && !(x.startId in smap) && x.countryId) needSite.set(String(x.startId), { startId: String(x.startId), countryId: String(x.countryId) });
      let f = byTrip.get(String(x.tripId)) || null;
      if (!f && date) f = own.find((o) => !used.has(o.id) && ((o.start && t && Math.abs(o.start - t) < 15 * 60000) || (o.date === date && o.duration != null && dur && Math.abs(o.duration - dur) <= 90)));
      if (f) {
        used.add(f.id); p.matched++;
        const w = ensureWing(x.glider, flCat(x), date || f.date), cat = flCat(x);
        if (String(f.extRef?.tripId) !== String(x.tripId) || (w && f.wingId !== w.id) || f.category !== cat) {
          f.extRef = { tripId: x.tripId, url: flUrl(x.tripId), startId: x.startId || null };
          if (w) { f.wingId = w.id; f.wingFrom = 'ext'; }
          f.category = cat;
          save.push(f); p.linked++;
        }
        if (!f.track && x.hasTrack) { p.tracks.push(String(x.tripId)); p.fill.set(String(x.tripId), f.id); }
      } else if (x.hasTrack) { p.tracks.push(String(x.tripId)); p.newTrack.push(x); }
      else if (date) p.manual.push(x);
      else p.badDate.push(x);
    }
    // Seks om gangen: første gang kobles hundrevis av turer, og én og én tok flere minutter
    await Promise.all(Array.from({ length: 6 }, async () => { while (save.length) await Store.putFlight(save.pop()); }));
    p.sitesNeeded = [...needSite.values()];
    return p;
  }

  // Startsteder fra kilden gir bare et utgangspunkt: koordinater, beskrivelse og lenke.
  // Flysteder her (registeret, gjennomgått) går foran, så appen. Høyden hentes fra koordinatene, ikke fra kilden.
  async function saveFlSites() {
    const prefs = Store.LS.get('prefs', {}), smap = { ...(prefs.extSites || {}) }, own = Store.LS.get('sites', []);
    const names = new Map(list.filter((x) => x.startId).map((x) => [String(x.startId), x.takeoff]));
    // Startsteder uten koordinater hos kilden spørres ikke etter igjen
    for (const s of siteInfo.values()) if ((s.lat == null || s.lon == null) && !smap[s.startId]) smap[s.startId] = '';
    const todo = [...siteInfo.values()].filter((s) => s.lat != null && s.lon != null);
    let created = 0, linkedSites = 0, fromPg = 0;
    const rest = [];
    for (const s of todo) { const near = nearest(LAUNCHES, s, 400); if (near) { smap[s.startId] = near.site; linkedSites++; } else rest.push(s); }
    let pg = [];
    try { pg = await SiteLookup.appSites(rest.map((s) => ({ lat: +s.lat, lon: +s.lon })), 400); } catch { pg = []; }
    let eles = [];
    try { eles = await SiteLookup.elevation(rest.map((s) => ({ lat: +s.lat, lon: +s.lon }))); } catch { eles = []; }
    rest.forEach((s, i) => {
      const p = pg[i];
      const site = {
        site: 'egen-' + Store.uid(), siteName: p?.name || names.get(s.startId) || `startsted ${s.startId}`, kind: 'launch', name: 'Start', main: true,
        lat: +(+(p?.lat ?? s.lat)).toFixed(5), lon: +(+(p?.lon ?? s.lon)).toFixed(5), ele: eles[i] ?? p?.ele ?? null, wind: p?.wind || null, appId: p?.appId || null,
        description: s.description || '', url: flStartUrl(s.startId), custom: true,
        source: p ? APP_NAME : EXT_NAME, sourceType: p ? 'app' : 'ext', extStartId: s.startId, createdAt: Date.now(),
      };
      if (p) fromPg++;
      own.push(site); LAUNCHES.push(site); smap[s.startId] = site.site; created++;
    });
    Store.LS.set('sites', own); Store.LS.set('prefs', { ...prefs, extSites: smap });
    loadSites();
    // Turer uten startsted får det når startstedet blir kjent, også fra en tur med spor fra samme startsted hos kilden
    let filled = 0;
    const flights = await Store.allFlights();
    const votes = new Map();
    flights.filter((f) => isMine(f) && f.siteId && f.extRef?.startId).forEach((f) => {
      const v = votes.get(f.extRef.startId) || new Map(); v.set(f.siteId, (v.get(f.siteId) || 0) + 1); votes.set(f.extRef.startId, v);
    });
    for (const [sid, v] of votes) if (!smap[sid]) smap[sid] = [...v].sort((a, b) => b[1] - a[1])[0][0];
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extSites: smap });
    const fill = [];
    for (const f of flights) {
      const sid = f.extRef?.startId && smap[f.extRef.startId];
      if (isMine(f) && !f.siteId && sid) { f.siteId = sid; f.launchName = siteMain(sid)?.name || f.launchName; fill.push(f); filled++; }
    }
    await Promise.all(Array.from({ length: 6 }, async () => { while (fill.length) await Store.putFlight(fill.pop()); }));
    return { created, linkedSites, fromPg, filled, smap };
  }

  // auto: turene fra bokmerket lagres med en gang, uten gjennomgang og uten å bytte side, så hentingen fra klubbene går videre.
  // Turene som er gitt deg av andre (sharedFromOthers), vises med knappene.
  async function review(auto = false) {
    own.innerHTML = '<section class="card"><p class="muted">Kobler startsteder …</p></section>';
    const st = await saveFlSites();
    const byId = new Map(list.map((x) => [String(x.tripId), x]));
    const trackRows = plan.tracks.filter((id) => kml.has(id) && /<coordinates>|<gx:coord>/.test(kml.get(id))).map((id) => ({ x: byId.get(id), fill: plan.fill.get(id) || null }));
    const fillN = trackRows.filter((r) => r.fill).length;
    const siteOf = (x) => (x.startId && st.smap[x.startId]) || '';
    own.innerHTML = `
      <div class="kpis">
        ${kpi(`Turer på ${EXT_NAME}`, num(list.length), `${plan.twice.length ? `${plan.twice.length} ført to ganger der` : ''}`)}
        ${kpi('Finnes her fra før', num(plan.matched), `${plan.linked} oppdatert med vinge, klasse og kobling`)}
        ${kpi('Med spor', num(trackRows.length), `${trackRows.length - fillN} nye · ${fillN} spor til turer her`)}
        ${kpi('Uten spor', num(plan.manual.length), 'lagres som manuelle turer')}
      </div>
      <section class="card">
        ${auto ? `<p id="flauto">${trackRows.length || plan.manual.length ? `Lagrer ${num(trackRows.length + plan.manual.length)} nye turer …` : 'Alle turene finnes her fra før.'}</p>` : `<p>${trackRows.length ? `<button class="btn primary" id="flimp">Importer ${trackRows.length} med spor</button> ` : ''}${plan.manual.length ? `<button class="btn" id="flman">Lagre ${plan.manual.length} uten spor</button>` : ''}${!trackRows.length && !plan.manual.length ? 'Alle turene finnes her fra før.' : ''}</p>`}
        <p class="muted small">Startsteder: ${st.linkedSites} koblet til flysteder her, ${st.created} nye (${st.fromPg} fra ${APP_NAME}, ${st.created - st.fromPg} fra ${EXT_NAME}).${st.filled ? ` ${st.filled} turer uten startsted fikk det.` : ''}
          ${auto ? `Nye turer lagres med en gang, med vinge, klasse, startsted og notat fra ${EXT_NAME}. Du kan endre dem under Turer.` : `Turer med spor går gjennom importen, der du ser over før lagring. Turer uten spor får dato, flytid, antall starter, klasse, startsted, vinge og notat fra ${EXT_NAME}.`}</p>
      </section>
      ${plan.manual.length ? `<details class="hn-fold"><summary>${plan.manual.length} turer uten spor</summary><div class="hscroll"><table class="tbl small"><thead><tr><th>Dato</th><th>Startsted</th><th>Vinge</th><th>Klasse</th><th class="r">Tid</th><th class="r">Starter</th></tr></thead><tbody>
        ${plan.manual.map((x) => `<tr><td class="nowrap">${esc(x.date || '')}</td><td>${esc(x.takeoff || '–')}</td><td>${esc(x.glider || '–')}</td><td>${esc(flCat(x))}</td><td class="r">${fmtDur(x.durationSec)}</td><td class="r">${x.starts}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
      ${plan.badDate.length ? `<details class="hn-fold"><summary>${plan.badDate.length} turer har ugyldig dato på ${EXT_NAME}</summary><p class="muted small">Rett datoen der og hent på nytt: ${plan.badDate.map((x) => `<a href="${flUrl(esc(String(x.tripId)))}" target="_blank" rel="noopener">${esc(String(x.date || 'uten dato'))}</a>`).join(' · ')}</p></details>` : ''}
      ${fails.length ? `<details class="hn-fold"><summary>${fails.length} kunne ikke hentes</summary><p class="muted small">${fails.join('<br>')}</p></details>` : ''}`;
    if ($('#flimp')) $('#flimp').onclick = () => {
      appState.pendingImport = trackRows.map(fileOf);
      location.hash = '#/logg';
    };
    if ($('#flman')) $('#flman').onclick = async () => {
      const btn = $('#flman'); btn.disabled = true;
      const k = await saveManual((i) => { btn.textContent = `Lagrer ${i} av ${plan.manual.length} …`; });
      toast(`${k} turer uten spor er lagret`); btn.textContent = 'Lagret';
    };
    if (auto && (trackRows.length || plan.manual.length)) {
      const out = $('#flauto'), say = (t) => { if (out) out.textContent = t; };
      let k = 0, r = { saved: 0, dupes: 0, failed: [] };
      // En ny bruker velger først hvem som skal se turene, før noe lagres. Kortet står over resultatet for egne turer,
      // fordi #flres skrives over av hentingen fra klubbene mens det venter.
      await firstVisChoice(own);
      try {
        if (plan.manual.length) k = await saveManual((i) => say(`Lagrer turer uten spor … ${i} av ${plan.manual.length}`));
        if (trackRows.length) r = await saveTracks(trackRows.map(fileOf), (i) => say(`Lagrer turer med spor … ${i} av ${trackRows.length}`));
      } catch (e) { r.failed.push(e.message); }
      const msg = `${nOf(r.saved + k, 'ny tur', 'nye turer')} lagret (${num(r.saved)} med spor, ${num(k)} uten)${r.dupes ? `, ${num(r.dupes)} fantes fra før` : ''}`;
      say(msg + (r.failed.length ? `. ${num(r.failed.length)} kunne ikke lagres og prøves igjen neste gang: ${r.failed.slice(0, 5).join(' · ')}` : '.'));
      toast(msg);
    }
    // KML-fila for en tur fra kilden, med det kilden vet om turen (EXT), som importen bruker
    function fileOf({ x, fill }) {
      const site = String(x.takeoff || '').replace(/[\\/:*?"<>|]/g, '').slice(0, 60);
      const name = `${(x.date || '').replace(' ', '_').replace(':', '-')} - ${site}${x.glider ? ` (${String(x.glider).replace(/[\\/:*?"<>|()]/g, '')})` : ''}.kml`;
      const file = new File([kml.get(String(x.tripId))], name); file.relPath = 'ext/' + x.tripId + '/' + name;
      EXT.set(file.relPath, { fill, notes: flNotes(x), glider: x.glider || null, cat: flCat(x), siteId: siteOf(x) || null, extRef: { tripId: x.tripId, url: flUrl(x.tripId), startId: x.startId || null } });
      return file;
    }
    // Turene uten spor som manuelle turer, seks om gangen. Gir antallet.
    async function saveManual(onProgress) {
      let k = 0; const todo = [...plan.manual];
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (todo.length) {
          const x = todo.pop(), date = flDate(x.date), cat = flCat(x), wing = ensureWing(x.glider, cat, date);
          const sid = siteOf(x) || (flSite(x.takeoff) || {}).site || '';
          await Store.putFlight({
            id: Store.uid(), date, start: flTime(x.date), category: cat, wingId: wing ? wing.id : '', gliderInFile: x.glider || null,
            siteId: sid, launchName: sid ? siteMain(sid).name : (x.takeoff || 'Ukjent startsted'), landingName: 'Ukjent',
            duration: +x.durationSec || 0, starts: x.starts || 1, track: null, stats: null, notes: flNotes(x), wind: '', rating: 0, visibility: defaultVis(),
            extRef: { tripId: x.tripId, url: flUrl(x.tripId), startId: x.startId || null }, createdAt: Date.now(),
          }).catch((e) => { if (!e.duplicate) throw e; }); // lagret fra før, for eksempel fra en annen fane
          onProgress(++k);
        }
      }));
      await Store.flush();
      return k;
    }
  }
  // Lagrer turer med spor fra kilden uten gjennomgangen på Logg tur, med de samme reglene: en tur som finnes (samme spor
  // eller starttid), hoppes over, og et spor til en tur uten spor (fra kilden eller ført for hånd) legges til den.
  async function saveTracks(files, onProgress) {
    const existing = await Store.allFlights(), attached = new Set(), failed = [];
    let saved = 0, dupes = 0, i = 0;
    for (const file of files) {
      onProgress(++i);
      try {
        const text = await file.text();
        const c = await buildCandidate(file.name, text, false, { ...fileHints(file.relPath), relPath: file.relPath });
        const dupe = existing.find((f) => f.track && isMine(f) && (f.track.hash === c.f.track.hash || (f.start && c.f.start && Math.abs(f.start - c.f.start) < 120000)));
        if (dupe) { dupes++; continue; }
        const fill = EXT.get(file.relPath)?.fill, fillTo = fill ? existing.find((f) => f.id === fill && !f.track) : null;
        const manual = fillTo ? null : manualMatch(existing, c.f, attached);
        if (fillTo) c.replaces = fillTo;
        else if (manual) { attached.add(manual.id); c.replaces = manual; c.attach = manual; }
        await saveCandidate(c);
        existing.push(c.f); saved++;
      } catch (e) { if (e.duplicate) dupes++; else failed.push(`${file.name}: ${e.message}`); }
    }
    await Store.flush();
    return { saved, dupes, failed };
  }
}
// Startsted ut fra navnet, når kilden ikke ga koordinater
function flSite(name) {
  const n = String(name || '').toLowerCase();
  return LAUNCHES.filter((s) => s.main && s.siteName && n.includes(s.siteName.toLowerCase())).sort((a, b) => b.siteName.length - a.siteName.length)[0] || null;
}

export { flStartUrl, noTags, flSiteMap, extDate, flCountry, EXT_CLS, sortHead, sortClick, byVal, saveWingList, pageWings, pageClubPilots, pageSource };
