// Flylogg: én tur: kart, 3D, graf, vær, andre i lufta og loggboka.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { appState } from './state.js';
import { $, $$, CATS, NARROW, esc, fmtClock, fmtClockS, fmtDate, fmtDur, km, kpi, nOf, num, toast, view } from './base.js';
import { SITE_IDS, siteMain, siteName, startLabel } from './sites.js';
import { matchGliders, wing3d, wingById, wingLink, wings, wings3d } from './wings.js';
import { AS_NOTE, VIZ_OPTS_BTN, airspaceFor, airspaceLayer, bboxOf, climbLegend, fullscreenButton, keepInView, standardLayers, thermalMarker } from './layers.js';
import { EXT_NAME, wxStationLink } from './links.js';
import { CAPPED, summarize } from './import.js';
import { cleanup, keepFocus, pageToken, route } from './router.js';
import { VIS_TEXT, catBadge, dayHrefOf, flightTitle, hikeBadge, isMine, isOwner, nameLink, press, visBadge } from './common.js';
import { realFlight, rememberAirMany } from './overview.js';
import { extStartHref } from './club.js';
import { ownOf, siteLink } from './takeoffs.js';
import { taskCard, tasksList } from './tasks.js';
import { pgCompareCard } from './pgapp.js';
import { EXT_CLS, extDate } from './source.js';
import { download } from './settings.js';
import { filmButton } from './film.js';
import { addShare, canvasImage, mapShot, shot3d } from './snapshare.js';
import { TRIP, RULE, lineOfAnalysis, routeCandidates, who, logFacts, extFacts } from './routecmp.js';

// ---------- Én tur ----------
const PHASE_LABEL = { termikk: 'Termikk', soaring: 'Soaring', glid: 'Glid', 'forsøk': 'Sirkling uten løft' };
const PHASE_ICON = { termikk: '⟳', soaring: '〰', glid: '↘', 'forsøk': '○' };
const compass = (d) => ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'][Math.round(d / 45) % 8];
// Vinden piloten oppgir på turen: retning (grader den blåser fra) og styrke som tall, så de kan telles og
// sammenlignes, og fritekst i tillegg. Turer fra før har bare friteksten.
const windFields = (f) => `<label>Vind fra<select name="windFrom"><option value="">–</option>${[0, 45, 90, 135, 180, 225, 270, 315]
    .map((g) => `<option value="${g}" ${f.windFrom === g ? 'selected' : ''}>${compass(g)}</option>`).join('')}</select></label>
  <label>Vindstyrke (m/s)<input name="windMs" type="number" inputmode="decimal" min="0" max="40" step="0.5" value="${f.windMs ?? ''}"></label>
  <label>Vind, merknad<input name="wind" value="${esc(f.wind || '')}" placeholder="f.eks. byig, økende"></label>`;
const readWind = (d) => {
  const from = d.windFrom === '' || d.windFrom == null ? null : +d.windFrom, ms = d.windMs === '' || d.windMs == null ? null : +String(d.windMs).replace(',', '.');
  return { windFrom: Number.isInteger(from) && from >= 0 && from < 360 ? from : null, windMs: Number.isFinite(ms) && ms >= 0 && ms <= 40 ? ms : null };
};
const signed = (v, d = 0) => (v > 0 ? '+' : '') + num(v, d);
// En klubbpilots tur fra kilden (#/tur/x-<trip_id>), gjort om til samme form som en tur i loggen. Bare for eieren.
async function extFlight(tripId) {
  const x = ((await Store.ext.flights({ trip: tripId, hidden: '1', all: '1' })).flights || [])[0];
  if (!x) return {};
  const f = { id: 'x-' + tripId, extId: x.id, ext: true, own: false, pilot: { name: x.pilot, me: false, club: x.club }, pilotId: x.pilotId, sharedBy: x.pilot, url: x.url,
    date: x.date, start: null, duration: x.durationSec, starts: x.starts, category: x.cls, cls: x.cls, launchName: x.takeoff || '', landingName: '',
    gliderInFile: x.glider, visibility: 'privat', flDate: x.flDate, dateFrom: x.dateFrom, distanceKm: x.distanceKm, hasTrack: x.hasTrack,
    tripId, photo: !!x.photo && !x.photoNone, photoSaved: x.photoSaved || null,
    track: x.trackSaved ? { format: 'KML', device: `${EXT_NAME}` } : null };
  let tr = null;
  if (f.track) { const kml = await Store.ext.track(tripId); if (kml) tr = { name: tripId + '.kml', text: kml }; else f.track = null; }
  return { f, tr };
}
// Bildet piloten har lagt på turen hos kilden (src/extphotos.js). Lagret: det lille bildet, som åpnes stort. Ikke hentet
// ennå: en linje om det, med lenke til turen hos kilden.
function extPhoto(f) {
  if (!f.photo || !/^\d{1,9}$/.test(String(f.tripId))) return '';
  const p = f.photoSaved, src = 'api/ext/photos/' + f.tripId;
  if (!p) return `<p class="muted small">${esc(f.pilot.name)} har lagt et bilde på turen. Det hentes neste gang klubbturene hentes fra ${EXT_NAME}.</p>`;
  const w = +p.w || 0, h = +p.h || 0, sw = w && h ? Math.min(480, w) : 0, sh = sw ? Math.round(h * sw / w) : 0;
  return `<figure class="trip-photo" data-gallery="tur"><a class="st-zoom" href="${esc(src)}" data-cap="${esc('Bilde: ' + f.pilot.name)}"><img src="${esc(src + '.s')}" alt="Bilde fra turen" loading="lazy" decoding="async"${sw ? ` width="${sw}" height="${sh}"` : ''}></a>
    <figcaption class="muted small">Bilde: ${esc(f.pilot.name)}, fra turen på <a href="${esc(f.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a>. Trykk for stort bilde.</figcaption></figure>`;
}
function extInfoCard(f) {
  return `<section class="card"><h2>Fra ${EXT_NAME}</h2>${extPhoto(f)}<dl class="facts">
    <dt>Pilot</dt><dd><a href="#/klubbpiloter/${esc(f.pilotId)}">${esc(f.pilot.name)}</a>${f.pilot.club ? ` <span class="badge">${esc(f.pilot.club)}</span>` : ''}</dd>
    <dt>Klasse</dt><dd>${esc(EXT_CLS[f.cls] || f.cls)}</dd><dt>Vinge</dt><dd id="xwing">${esc(f.gliderInFile || '–')}</dd>
    <dt>Startsted</dt><dd>${f.launchName ? nameLink(extStartHref(f.startId), esc(startLabel(f.launchName))) : '<span class="muted">Startsted ikke oppgitt</span>'}</dd><dt>Starter</dt><dd>${f.starts}</dd><dt>Flytid hos ${EXT_NAME}</dt><dd>${fmtDur(f.duration)}${f.starts > 1 ? ` <span class="muted">samlet for ${f.starts} starter${f.hasTrack ? '' : ', ført uten spor'}</span>` : ''}</dd>
    ${f.distanceKm ? `<dt>Distanse hos ${EXT_NAME}</dt><dd>${num(f.distanceKm, 1)} km</dd>` : ''}
    ${f.dateFrom === 'spor' ? `<dt>Dato</dt><dd>Hentet fra sporet. ${EXT_NAME} har ${esc(f.flDate)}.</dd>` : ''}
    <dt>Spor</dt><dd>${f.track ? 'lagret' : f.hasTrack ? 'ikke hentet ennå' : 'ingen'}</dd></dl>
    <p class="muted small">${Store.me?.extRead ? 'Klubbpilotenes turer er hentet av eieren, og du kan bare se dem.' : 'Klubbpilotenes turer er bare synlige for deg og de som har fått klubbturene i Konto.'} Kommentarer fra ${EXT_NAME} lagres ikke.</p>
    <a class="btn sm" href="${esc(f.url)}" target="_blank" rel="noopener">Åpne på ${EXT_NAME} ↗</a></section>`;
}

async function pageFlight(id) {
  const stale = pageToken();
  let f, tr = null;
  if (/^x-\d{1,9}$/.test(id || '')) ({ f, tr } = await extFlight(id.slice(2)));
  else f = await Store.getFlight(id);
  if (stale()) return;
  if (!f) {
    view.innerHTML = '<header class="page-head"><h1>Fant ikke turen</h1></header><section class="card"><p>Turen er slettet, eller den er ikke delt med deg.</p><a class="btn primary" href="#/turer">Til turene dine</a></section>';
    return;
  }
  const wing = wingById(f.wingId);
  const head = `
    <header class="page-head flight-head">
      <div><div class="crumbs">${f.ext ? `<a href="#/klubbpiloter">Piloter</a> › <a href="#/klubbpiloter/${esc(f.pilotId)}">${esc(f.pilot.name)}</a> /` : `<a href="${esc(appState.flightsState?.hash || '#/turer')}">Turer</a> /`}</div>
        <h1>${catBadge(f.category)}${hikeBadge(f)} ${f.siteId ? siteLink(f.siteId) : f.ext ? nameLink(extStartHref(f.startId), flightTitle(f)) : flightTitle(f)}${f.landingName ? ` <span class="arrow">→</span> <span class="land">${esc(f.landingName)}</span>` : ''}</h1>
        <div class="muted">${f.ext ? `<b>${esc(f.pilot.name)}</b> · ${nameLink(dayHrefOf(f), extDate(f.date))}` : nameLink(dayHrefOf(f), fmtDate(f.date))}${f.start ? ' · ' + fmtClock(f.start) : ''} · ${esc(wing ? wing.name : f.gliderInFile || 'Ukjent vinge')}
          ${f.track ? ` · ${esc(f.track.device || f.track.format)}${f.track.signed ? ' · signert IGC' : ''}` : ''} · ${visBadge(f)}${f.own === false && !f.ext ? ` · delt av ${esc(f.sharedBy)}` : ''}</div>
        ${Array.isArray(f.capped) && isOwner(f) ? `<div class="muted">Serveren lagret ikke ${esc(f.capped.map((k) => CAPPED[k] || k).join(', '))}, fordi tallet ikke kan stemme med sporet eller er over grensen. De andre ser turen uten dem.</div>` : ''}</div>
      <div class="actions">${f.ext ? `<a class="btn" href="${esc(f.url)}" target="_blank" rel="noopener">${EXT_NAME} ↗</a>` : ''}${isOwner(f) ? '<button class="btn" id="editbtn">Rediger</button>' : ''}${f.track && isMine(f) && !f.ext ? `<a class="btn" id="cmpbtn" href="${esc('#/sammenlign?t=' + encodeURIComponent(f.id))}" title="Turen i samme kart og graf som de to likeste turene på samme vei">Sammenlign</a>` : ''}${f.track && isOwner(f) ? '<button class="btn" id="dl">Last ned spor</button>' : ''}${isOwner(f) ? '<button class="btn" id="del">Slett</button>' : ''}</div>
    </header>`;
  if (!f.track) {
    view.innerHTML = head + `<section class="kpis">${kpi('Flytid', fmtDur(f.duration), '')}${kpi('Starter', f.starts || 1, '')}${kpi('Gren', f.ext ? EXT_CLS[f.cls] || f.cls : CATS[f.category], '')}</section>` + (f.ext ? extInfoCard(f) : logbookCard(f) + nextIncomplete(f));
    bindCommon(f); return;
  }
  load3D().catch(() => {}); // hentes mens turen analyseres. Feiler det, sier build3d fra.
  // Analysen huskes i side-økten (nøkkelen endres når turen endres), så turen åpnes raskere neste gang
  const anKey = [f.id, f.updatedAt || '', f.altSource || '', f.baroOffset || 0].join(':');
  let cached = anCache.get(anKey);
  if (!cached) {
    if (!tr) tr = await Store.getTrack(f.id);
    if (stale()) return;
    // Turen finnes, men sporet er borte (slettet et annet sted, eller et avbrutt opplasting): si det i stedet for å feile
    if (!tr) {
      view.innerHTML = head + `<section class="card"><div class="alert">Sporet til turen finnes ikke lenger. Det kan være slettet i en annen fane eller på en annen enhet. Tallene og loggboka under er det som var lagret.</div></section><section class="kpis">${kpi('Flytid', fmtDur(f.duration), '')}${kpi('Starter', f.starts || 1, '')}</section>` + (isOwner(f) ? logbookCard(f) : '');
      bindCommon(f); return;
    }
    const tk = Parsers.parse(tr.name, tr.text);
    cached = { tr, track: tk, an: Analysis.analyze(tk, { altSource: f.altSource, baroOffset: f.baroOffset }) };
    anCache.set(anKey, cached);
    if (anCache.size > 8) anCache.delete(anCache.keys().next().value);
  }
  const { track, an } = cached; tr = cached.tr;
  const s = an.score, xc = s.rules.xcontest, leo = s.rules.leonardo;
  const A = an.takeoffIdx;
  if (f.ext && an.hasTime) f.start = an.takeoff.t;
  // Piloter i lufta samtidig: turen vises med en gang, og siden tegnes på nytt når de andre sporene er analysert
  // (ikke mens avspillingen går). Svaret huskes, så neste besøk tar dem med fra start.
  const compKey = anKey + ':' + f.date;
  let comps = compsCache.get(compKey);
  const compsPending = !comps;
  if (compsPending) {
    comps = [];
    const myRoute = location.hash;
    companions(f, an).then((c) => {
      compsCache.set(compKey, c);
      if (compsCache.size > 8) compsCache.delete(compsCache.keys().next().value);
      if (location.hash !== myRoute) return;
      if (!c.length || $('#play')?.textContent !== '▶') { $('#compwait')?.remove(); return; }
      const y = window.scrollY, vy = view.scrollTop, focus = keepFocus();
      route().then(() => { window.scrollTo(0, y); view.scrollTop = vy; focus(); });
    }).catch((e) => { console.error(e); $('#compwait')?.remove(); });
  }
  // Bare piloter fra samme startsted vises, med mindre du slår av filteret
  const otherStart = comps.some((c) => !c.sameStart);
  let onlySame = otherStart && comps.some((c) => c.sameStart);
  if (onlySame) comps.forEach((c) => { if (!c.sameStart) c.on = false; });
  const shownComps = () => comps.filter((c) => !onlySame || c.sameStart);
  const totalSec = an.duration || 1;
  const phaseBar = an.phases.map((p) => `<span class="pb ph-${p.type === 'forsøk' ? 'att' : p.type}" style="width:${(p.duration / totalSec) * 100}%" data-t="${A + p.s}" title="${PHASE_LABEL[p.type]} ${fmtClock(p.startT)}, ${fmtDur(p.duration)}"></span>`).join('');
  const phaseSum = (t) => an.phases.filter((p) => p.type === t);
  const sumSec = (l) => l.reduce((x, p) => x + p.duration, 0);

  // På smal skjerm kommer 3D og kartet rett under overskriften, så tallene og pilotlista
  const narrow = matchMedia(NARROW).matches;
  const compsHtml = comps.length ? `<section class="card companions"><div class="card-head flushhead"><h2>I lufta samtidig</h2><span class="sp"></span>
        ${otherStart ? `<label class="chk" title="Skjul piloter som tok av fra et annet startsted"><input type="checkbox" id="samestart" ${onlySame ? 'checked' : ''}> Bare samme startsted</label>` : ''}
        <label class="chk"><input type="checkbox" id="allc" ${shownComps().every((c) => c.on) ? 'checked' : ''}> Velg alle</label></div>
      <div class="comp-list" id="complist">${comps.map((c, i) => `<label class="comp" style="--c:${c.color}" ${onlySame && !c.sameStart ? 'hidden' : ''}><input type="checkbox" data-c="${i}" ${c.on ? 'checked' : ''}><span class="sw"></span>
        <span><b>${esc(c.name)}</b>${c.club ? ` <span class="muted small">${esc(c.club)}</span>` : ''}<br><span class="muted small">${esc(c.f.gliderInFile || (wingById(c.f.wingId) || {}).name || '')} · ${fmtClock(c.points[0].t)}–${fmtClock(c.points[c.points.length - 1].t)}${c.overlap ? ` · nærmest ${km(c.minDist)}` : ' · ikke i lufta samtidig'}${c.overlap && c.isXC && c.sameWay ? ' · samme vei' : ''}${c.overlap && c.isXC && c.share >= 0.25 ? ` · nær deg ${num(c.share * 100)} % av tiden` : ''}${c.sameStart ? '' : ' · annet startsted'}</span></span>
        ${c.f.ext ? `<a class="small" href="#/tur/x-${esc(c.f.id.slice(3))}">Åpne</a> <a class="small" href="${esc(c.f.url)}" target="_blank" rel="noopener">↗</a>` : `<a class="small" href="#/tur/${c.f.id}">Åpne</a>`}</label>`).join('')}</div>
      <p class="compmore" hidden><button type="button" class="btn sm" id="compall" aria-expanded="false" aria-controls="complist"></button></p>
      ${comps.some((c) => c.capped) ? `<p class="muted small">Mange i lufta: de ${AUTO_MAX} som var nærmest deg, er slått på. Kryss av for flere.</p>` : ''}
      <p class="muted small">Turer samme dag som er delt med klubben eller offentlig, og piloter fra ${EXT_NAME}, i klubben eller på samme startsted (bare synlig for deg). Avspillingen følger klokka, så alle flyttes samtidig i 3D, på kartet og i grafen.
        <a href="#/dag/${f.date}${f.siteId ? '/' + f.siteId : ''}">Vis hele dagen fra første start til siste landing →</a>${Store.me?.admin ? ` <a href="#/debrief/${f.date}${f.siteId ? '/' + f.siteId : ''}">Debrief for gruppa →</a>` : ''}</p></section>` : compsPending ? '<section class="card" id="compwait"><p class="muted small">Ser etter piloter i lufta samtidig …</p></section>' : '';
  // Turen mot de andre i lufta samtidig (js/peers.js): de som vises i lista, uten dine egne andre turer
  const peerRows = an.hasTime ? Peers.compare(Peers.stats(an.points.slice(an.takeoffIdx, an.landingIdx + 1)), shownComps().filter((c) => !c.person).map((c) => Peers.stats(c.points))) : [];
  const peerVal = (k, v) => (k === 'sec' ? fmtDur(v) : k === 'maxDist' ? km(v) : num(v) + ' m');
  const peersHtml = peerRows.length ? `<section class="card peers"><h2>Mot de andre i lufta</h2>
      <dl class="facts">${peerRows.map((r) => `<dt>${r.label}</dt><dd><b>${peerVal(r.key, r.value)}</b> · nr. ${r.rank} av ${r.n} <span class="muted small">median ${peerVal(r.key, r.median)}, best ${peerVal(r.key, r.best)}</span></dd>`).join('')}</dl>
      <p class="muted small">Pilotene i lista over${onlySame ? ' fra samme startsted' : ''}, regnet fra sporene fra avgang til landing. Over start er høyeste punkt minus høyden der hver pilot tok av.</p></section>` : '';
  // Turer som fløy samme vei (js/app/routecmp.js): fylles inn når de er funnet, med ett trykk til Sammenlign turer
  const simHtml = f.track && an.hasTime && lineOfAnalysis(an) ? `<section class="card simroute" id="simroute"><h2>Samme vei</h2>
      <p class="muted small" id="simst" role="status">Finner turer som fløy samme vei …</p></section>` : '';
  const vizHtml = `
    <section class="card flush viz">
      <div class="viz-tabs"><button class="tab active" data-v="3d" aria-pressed="true">3D</button><button class="tab" data-v="map" aria-pressed="false">Kart</button>
        <span class="sp"></span>${VIZ_OPTS_BTN}<div class="viz-opts" id="vizopts">
        <select id="follow" title="Kameraet og kartet følger valgt pilot under avspilling"><option value="">Fritt kamera</option><option value="main">Følg ${esc(isMine(f) ? 'meg' : f.pilot?.name || 'piloten')}</option>${followOpts(comps)}</select>
        <label class="chk" title="Når kameraet følger en pilot, går det sakte rundt piloten under avspilling"><input type="checkbox" id="orbit3" checked> Sving</label>
        <label class="chk"><input type="checkbox" id="curt" checked> Gardin</label>
        <label class="chk"><input type="checkbox" id="therm3" checked> Termikk</label>
        ${comps.length ? '<label class="chk" title="Navnelapper på de andre pilotene i 3D"><input type="checkbox" id="names3" checked> Navn</label>' : ''}
        <label class="chk" title="Stedsnavn i 3D (der tjenesten for stedsnavn dekker)"><input type="checkbox" id="places3" checked> Steder</label>
        <select id="col3" title="Farge på sporet"><option value="vario">Farge: stig/synk</option><option value="alt">Farge: høyde</option></select>
        <label class="chk" title="${esc(AS_NOTE)}"><input type="checkbox" id="asp"> Luftrom</label>
        <select id="exag" title="Overdriv høyden"><option value="1">Høyde 1×</option><option value="1.5">1,5×</option><option value="2">2×</option></select>
        <select id="tex" aria-label="Kartlag i 3D"><option value="sat">Flyfoto</option><option value="topo">Kart</option></select>
        <button class="btn sm" id="reset3d">Nullstill</button></div></div>
      <div class="viz-body"><div id="v3d" class="v3d"></div><div id="map" class="map" hidden></div>
        <div class="live-stack"><div class="live" id="live"></div><div class="live-others" id="liveo"></div></div></div>
      <div class="player">
        <div class="player-ctl"><button class="btn sm" id="play" aria-label="Spill av eller pause">▶</button>
          <select id="spd" aria-label="Fart på avspillingen"><option value="10">10×</option><option value="20" selected>20×</option><option value="60">60×</option><option value="150">150×</option><option value="400">400×</option></select></div>
        <canvas id="baro" class="baro"></canvas>
      </div>
      <div class="legend">
        <span><i class="ph-termikk"></i>Termikk ${fmtDur(sumSec(phaseSum('termikk')))}</span><span><i class="ph-soaring"></i>Soaring ${fmtDur(sumSec(phaseSum('soaring')))}</span>
        <span><i class="ph-glid"></i>Glid ${fmtDur(sumSec(phaseSum('glid')))}</span><span><i class="ph-att"></i>Sirkling uten løft ${fmtDur(sumSec(an.attempts))}</span>
        <span><i class="ground"></i>Bakken</span>${an.hasBaro ? `<span><i class="alt2"></i>${an.altSource === 'baro' ? 'GPS' : 'Baro'}-høyde</span>` : ''}
      </div>
    </section>`;
  view.innerHTML = head + logTop(f) + (narrow ? vizHtml : '') + `
    <section class="kpis six">
      ${kpi('Flytid', fmtDur(an.duration), an.hasTime ? `${fmtClock(an.takeoff.t)}–${fmtClock(an.landing.t)}` : 'ingen tid i fila')}
      ${kpi(xc.best.type, num(xc.best.km, 1) + ' km', `XContest ${num(xc.best.points, 2)} p · Leonardo ${num(leo.best.points, 2)} p`)}
      ${kpi('Maks høyde', num(an.maxAlt) + ' moh', `+${num(an.maxAboveTakeoff)} m over start`)}
      ${kpi('Arbeidsstigning', an.avgThermalClimb != null ? num(an.avgThermalClimb, 1) + ' m/s' : '–', `${an.thermals.length} ${an.thermals.length === 1 ? 'gang' : 'ganger'} i termikk · ${num(an.thermalShare * 100)} % av tiden`)}
      ${kpi('Glidetall', an.avgGlideRatio ? num(an.avgGlideRatio, 1) + ' : 1' : '–', `median · ${num(an.glideKm, 0)} km glid`)}
      ${kpi('Vind (estimert)', an.wind ? `${num(an.wind.speed, 1)} m/s` : '–', an.wind ? `fra ${compass(an.wind.from)} (${num(an.wind.from)}°), beregnet fra ${nOf(an.wind.n, 'sirkling', 'sirklinger')}` : 'trenger sirkling')}
    </section>
    ${narrow ? compsHtml + peersHtml + simHtml : compsHtml + peersHtml + simHtml + vizHtml}

    <section class="card flush">
      <div class="card-head"><h2>Grafer</h2><span class="sp"></span>
        <label class="chk">Stig snittet over <select id="vwin"><option value="vario">10 s</option><option value="vario30">30 s</option><option value="vario60" selected>60 s</option></select></label></div>
      <canvas id="graphs" class="graphs"></canvas>
    </section>

    <div class="grid2">
      <section class="card"><h2>Debrief</h2>
        ${an.insights.length ? an.insights.map((x) => `<div class="insight ${x.tone}" data-t="${A + x.refs[0]}">
          <div class="ins-title">${esc(x.title)}</div><div class="ins-text">${esc(x.text)}</div>
          <div class="ins-stat">${esc(x.stat)}</div><button class="link small">Vis ${x.refs.length > 1 ? 'første av ' + x.refs.length : ''} i grafen</button></div>`).join('') : '<p class="muted">For lite sirkling til å si noe.</p>'}
        <div id="airexit"></div>
        <p class="muted small">Termikk: sirkling i minst 40 sekunder, med minst én hel sving på 30 sekunder, og høyere ut enn inn. Soaring: rett fram uten å tape høyde. Glid: rett fram med høydetap.</p>
      </section>
      <section class="card"><h2>Distanse og poeng</h2>
        <dl class="facts">
          <dt>Rett linje start–landing</dt><dd>${km(an.straight)}</dd>
          <dt>Maks avstand fra start</dt><dd>${km(an.maxDistFromTakeoff)}</dd>
          <dt>Fri distanse (3 vendepunkter)</dt><dd><b>${km(xc.rows[0].km * 1000, 2)}</b></dd>
          <dt>Sporlengde</dt><dd>${km(an.trackLength)} · snitt ${an.avgSpeed ? num(an.avgSpeed * 3.6) + ' km/t' : '–'}</dd>
        </dl>
        <table class="tbl small scoretbl"><thead><tr><th>Type</th><th class="r">Distanse</th><th class="r">XContest</th><th class="r">Leonardo</th></tr></thead><tbody>
          ${xc.rows.map((x, i) => { const l = leo.rows[i]; return `<tr><td>${x.type}${x.closing != null ? `<div class="muted small">lukket innen ${num(x.closing, 2)} km</div>` : ''}</td><td class="r">${num(x.km, 2)} km</td>
            <td class="r ${x === xc.best ? 'best' : ''}">${num(x.points, 2)} <span class="muted">×${num(x.factor, 1)}</span></td><td class="r ${l === leo.best ? 'best' : ''}">${num(l.points, 2)} <span class="muted">×${num(l.factor, 2)}</span></td></tr>`; }).join('')}
        </tbody></table>
        <p class="muted small">Poengene er regnet ut her etter reglene til XContest og Leonardo, og kan avvike litt fra det du får når du laster opp turen der.</p>
      </section>
    </div>

    <div class="grid2">
      <section class="card flush"><div class="card-head"><h2>Tidslinje</h2><span class="sp"></span><span class="muted small">termikk ${an.thermals.length} · glid ${an.glides.length} · soaring ${phaseSum('soaring').length}</span></div>
        <div class="phasebar">${phaseBar}</div>
        <div class="scroll tall"><ol class="timeline">${an.phases.map((p) => phaseRow(p, A)).join('')}</ol></div>
      </section>
      <section class="card"><h2>Vind og vær</h2>
        ${an.wind ? `<p>Estimert fra hvordan sirklene drev: <b>${num(an.wind.speed, 1)} m/s fra ${compass(an.wind.from)}</b> (${num(an.wind.speed * 3.6)} km/t, ${num(an.wind.from)}°).</p>` : ''}
        <div class="scroll"><table class="tbl small"><thead><tr><th>Termikk</th><th>Tid</th><th class="r">Høyde</th><th class="r">Vind</th><th>Fra</th></tr></thead><tbody>
          ${an.thermals.filter((t) => t.wind).map((t) => `<tr data-t="${A + t.s}"><td>nr. ${t.no}</td><td>${fmtClock(t.startT)}</td><td class="r">${num((t.startAlt + t.endAlt) / 2)} m</td><td class="r">${num(t.wind.speed, 1)} m/s</td><td><span class="arrow-dir" style="transform:rotate(${t.wind.from + 180}deg)">↑</span> ${compass(t.wind.from)}</td></tr>`).join('')}
        </tbody></table></div>
        <div id="wxtrip" class="wxday"></div>
        <div id="wxday" class="wxday"></div>
        <div id="wx"><button class="btn sm" id="wxbtn">Hent modellvarsel for turen</button>
          <p class="muted small">Henter timesvind fra værmodellen ved startstedet for dagen, i flere høyder, så du kan sammenligne med det du målte.</p></div>
      </section>
    </div>

    <div class="grid2">
      <section class="card"><h2>Høyde og stig</h2>
        <dl class="facts">
          <dt>Maks høyde GPS</dt><dd>${num(an.altSources.gps)} moh</dd>
          ${an.hasBaro ? `<dt>Maks høyde baro (standardatmosfære)</dt><dd>${num(an.altSources.baroISA)} moh</dd>` : ''}
          ${an.altSources.baroCal != null && f.baroOffset ? `<dt>Maks høyde baro, kalibrert</dt><dd>${num(an.altSources.baroCal)} moh <span class="muted">(${signed(f.baroOffset)} m mot startstedets ${num(an.takeoff.alt)} moh)</span></dd>` : ''}
          <dt>Bruk høyde fra</dt><dd><select id="alts" aria-label="Bruk høyde fra"><option value="gps" ${an.altSource === 'gps' ? 'selected' : ''}>GPS</option>${an.hasBaro ? `<option value="baro" ${an.altSource === 'baro' ? 'selected' : ''}>Baro${f.baroOffset ? ' (kalibrert)' : ''}</option>` : ''}</select></dd>
          <dt>Lavest / høydegevinst</dt><dd>${num(an.minAlt)} moh / ${num(an.altGain)} m</dd>
          <dt>Maks stig / synk, 10 s</dt><dd>${num(an.maxClimb, 1)} / ${num(an.maxSink, 1)} m/s</dd>
          <dt>Maks stig / synk, 60 s</dt><dd>${num(an.maxClimb60, 1)} / ${num(an.maxSink60, 1)} m/s</dd>
          <dt>Toppfart over bakken</dt><dd>${num(an.maxSpeed * 3.6)} km/t</dd>
          <dt>Sirkling</dt><dd>${num(an.circlingShare * 100)} % av tiden, ${an.leftShare != null ? num(an.leftShare * 100) + ' % venstre' : ''}</dd>
          <dt>Startsted</dt><dd>${!f.siteId ? '–' : siteMain(f.siteId) ? `<a href="#/flysted/${encodeURIComponent(f.siteId)}?fane=info">${esc(siteName(f.siteId))}</a>` : esc(siteName(f.siteId))}</dd>
          <dt>Landing</dt><dd>${num(an.landing.lat, 5)}, ${num(an.landing.lon, 5)} <button class="link" id="geo">Finn stedsnavn</button></dd>
        </dl>
        <p class="muted small">Tjenestene viser ulik makshøyde fordi de bruker ulik kilde: ${EXT_NAME} bruker GPS (${num(an.altSources.gps)} m), andre bruker baro eller korrigerer den.</p>
      </section>
      ${f.ext ? extInfoCard(f) : ''}
    </div>
    ${pgCompareCard(f, an)}
    ${!f.ext && isOwner(f) && isMine(f) && tasksList().length ? '<div id="taskres"></div>' : ''}
    ${f.ext || isOwner(f) ? '' : logbookCard(f)}`;
  bindCommon(f, tr);
  taskCard(f, an).catch((e) => console.warn('Oppgaver', e.message));
  if (simHtml) similarCard(f, an, anKey).catch((e) => { console.warn('Samme vei', e.message); const st = $('#simst'); if (st) st.textContent = 'Turene på samme vei kunne ikke hentes nå.'; });

  // Synkronisert avspilling: 3D, kart, grafer og direkteverdier
  let cur = A, v3d = null, map = null, mapMarker = null, mapOthers = {}, playing = false, raf = 0;
  const pageAc = new AbortController(); // stopper nedlasting av kartfliser når siden forlates
  const otherAlt = an.altSource === 'baro' ? (p) => p.gps : (p) => (p.baro != null ? p.baro + (f.baroOffset || 0) : null);
  // Avspillingen slutter når den siste av de viste pilotene har landet, ikke når hovedturen lander
  let late = null;
  const endT = () => comps.reduce((m, c) => c.on && c.points.length ? Math.max(m, c.points[c.points.length - 1].t) : m, an.points[an.landingIdx].t);
  const baroDefs = () => [
    { label: 'Høyde', height: 1, unit: 'm', phases: true, ground: true, series: [{ get: (p) => p.alt, color: '#12354A', width: 1.6 },
      // De andre pilotene tegnes etter klokka, så sporene deres fortsetter etter at hovedturen har landet
      ...comps.filter((c) => c.on).map((c) => ({ at: (t) => (atTime(c.points, t) || {}).alt, color: c.color, width: 1.1 })),
      ...(an.hasBaro && !comps.some((c) => c.on) ? [{ get: otherAlt, color: '#73AABD', width: 1, dash: [3, 3] }] : [])] },
  ];
  // tl: klokka når man drar forbi landingen, mens andre viste piloter fortsatt er i lufta
  const baro = Charts.panels($('#baro'), an, baroDefs(), { onHover: (i, tl) => setIdx(i, tl), tEnd: () => endT() });
  const graphDefs = (vk) => [
    { label: 'Stig (m/s)', height: 1, zero: true, series: [{ get: (p) => p[vk], color: '#B4380B', width: 1.2 }] },
    { label: 'Fart over bakken og nettoforflytning, snitt 60 s (km/t)', height: 1, minZero: true, series: [{ get: (p) => p.speed60 != null ? p.speed60 * 3.6 : null, color: '#12354A' }, { get: (p) => p.drift60 != null ? p.drift60 * 3.6 : null, color: '#F28B3D' }] },
    { label: 'Avstand fra start (km)', height: 0.8, minZero: true, series: [{ get: (p) => Analysis.dist(an.takeoff, p) / 1000, color: '#204F6D', width: 1.6 }] },
  ];
  const graphs = Charts.panels($('#graphs'), an, graphDefs('vario60'), { onHover: (i) => setIdx(i) });
  $('#vwin').onchange = (e) => graphs.setDefs(graphDefs(e.target.value));

  // Turen som vises, øverst i lista ved 3D-kartet, så et klikk følger den igjen. Egne turer samme dag havner under samme navn.
  const mainC = { f: { id: 'main' }, person: isMine(f) ? 'Meg' : null, name: isMine(f) ? 'Meg' : f.pilot?.name || 'Piloten', color: '#12354A',
    points: an.points.slice(A, an.landingIdx + 1) };
  // tl: klokka etter at hovedturen har landet, mens andre viste piloter fortsatt er i lufta. Hovedturen står da på landingen.
  function setIdx(i, tl) {
    cur = i; late = tl ?? null;
    const p = an.points[i], T = late ?? p.t;
    const g = v3d ? v3d.setIndex(i, T) : null;
    baro.setCursor(i, late); graphs.setCursor(i);
    if (mapMarker) mapMarker.setLatLng([p.lat, p.lon]);
    const fw = $('#follow').value;
    if (map && fw) { const q = fw === 'main' ? p : atTime((comps.find((c) => c.f.id === fw) || {}).points || [], T); if (q) keepInView(map, [q.lat, q.lon]); }
    const on = comps.filter((c) => c.on);
    const mainInfo = `<span>${num(p.alt)} m</span>${aglSpan(v3d, p)}<span>${p.vario != null ? signed(p.vario, 1) + ' m/s' : ''}</span>${kmh(p)}`;
    $('#liveo').innerHTML = liveOthersHtml([...(on.length ? [{ c: mainC, q: p, info: mainInfo }] : []), ...on.map((c) => {
      const q = atTime(c.points, T);
      if (mapOthers[c.f.id]) { if (q) mapOthers[c.f.id].setLatLng([q.lat, q.lon]).setStyle({ opacity: 1, fillOpacity: 1 }); else mapOthers[c.f.id].setStyle({ opacity: 0, fillOpacity: 0 }); }
      return { c, q, info: q ? `<span>${num(q.alt)} m</span>${aglSpan(v3d, q)}<span class="${q.alt >= p.alt ? 'up' : 'dn'} far">${signed(q.alt - p.alt)} m</span><span>${q.vario != null ? signed(q.vario, 1) + ' m/s' : ''}</span>${kmh(q)}<span class="far">${km(Analysis.dist(p, q))} unna</span>` : `<span class="muted">${groundState(c.points, T)}</span>` };
    })], fw, T);
    const ph = late == null ? an.phases.find((x) => A + x.s <= i && i <= A + x.e) : null;
    $('#live').innerHTML = `<div><b>${an.hasTime ? fmtClockS(T) : '–'}</b><span>${late != null ? 'landet' : ph ? PHASE_LABEL[ph.type].toLowerCase() : 'klokke'}</span></div>
      <div><b>${num(p.alt)} m</b><span>høyde</span></div>
      ${g ? (g.agl != null ? `<div><b>${num(g.agl)} m</b><span>over bakken</span></div>` : '<div title="Terrengdata mangler for dette punktet"><b>–</b><span>over bakken</span></div>') : ''}
      <div><b style="color:${p.vario > 0 ? '#ff7a59' : '#8ec5ff'}">${p.vario != null ? signed(p.vario, 1) : '–'}</b><span>m/s</span></div>
      <div><b>${p.speed != null ? num(p.speed * 3.6) : '–'}</b><span>km/t</span></div>
      <div><b>${km(Analysis.dist(an.takeoff, p))}</b><span>fra start</span></div>`;
  }
  let buildAc = null;
  async function build3d() {
    // Et nytt bygg stopper det forrige, så bare ett 3D-kart lever
    buildAc?.abort();
    const ac = buildAc = new AbortController();
    pageAc.signal.addEventListener('abort', () => ac.abort(), { once: true });
    if (v3d) { v3d.dispose(); v3d = null; }
    // Luftrommet hentes først. Er siden forlatt imens, finnes ikke bryterne lenger.
    const [airspace, ok] = await Promise.all([airspaceFor(bboxOf(an.points)), ready3d(ac.signal, build3d)]);
    if (ac.signal.aborted || !ok) return;
    const on3 = comps.filter((c) => c.on);
    const [mw, ...ow] = await wings3d([{ wing: wing3d(f), fallback: null }, ...on3.map((c) => ({ wing: wing3d(c.f), fallback: { c: [c.color, '#12354A'], u: '#ffffff' } }))]);
    if (ac.signal.aborted) return;
    const v = await View3D.create($('#v3d'), an, { signal: ac.signal, lite: LITE3D, texture: $('#tex').value, airspace, airspaceOn: $('#asp').checked, wing: mw && { shape: mw.shape, color: mw.color || undefined }, others: on3.map((c, i) => ({ id: c.f.id, name: c.name, color: c.color, points: c.points, wing: ow[i] })) });
    // Siden er forlatt, eller et nytt bygg er startet, mens 3D ble bygget
    if (ac.signal.aborted || !v) { v?.dispose(); return; }
    v3d = v;
    v3d.setFollow($('#follow').value); v3d.setOrbit?.($('#orbit3').checked); if ($('#names3')) v3d.setLabels($('#names3').checked); v3d.setPlaces($('#places3').checked);
    v3d.setExaggeration(+$('#exag').value); v3d.setCurtain($('#curt').checked); v3d.setThermals($('#therm3').checked); v3d.setColorMode($('#col3').value);
    setIdx(cur, late);
    const step = Math.max(1, Math.floor((an.landingIdx - A) / 600));
    const ground = [];
    for (let i = A; i <= an.landingIdx; i += step) ground.push([i, v3d.groundAt(an.points[i].lat, an.points[i].lon)]);
    baro.setGround(ground);
  }
  build3d();
  cleanup.push(() => { pageAc.abort(); playing = false; cancelAnimationFrame(raf); v3d && v3d.dispose(); map && map.remove(); });
  setIdx(cur);

  $('#exag').onchange = (e) => v3d && v3d.setExaggeration(+e.target.value);
  $('#curt').onchange = (e) => v3d && v3d.setCurtain(e.target.checked);
  $('#therm3').onchange = (e) => v3d && v3d.setThermals(e.target.checked);
  $('#col3').onchange = (e) => v3d && v3d.setColorMode(e.target.value);
  $('#follow').onchange = (e) => { v3d && v3d.setFollow(e.target.value); setIdx(cur); };
  $('#orbit3').onchange = (e) => v3d && v3d.setOrbit(e.target.checked);
  $('#asp').onchange = (e) => v3d && v3d.setAirspace(e.target.checked);
  if ($('#names3')) $('#names3').onchange = (e) => v3d && v3d.setLabels(e.target.checked);
  $('#places3').onchange = (e) => v3d && v3d.setPlaces(e.target.checked);
  {
    const t0 = () => an.points[A].t, span = () => Math.max(1, endT() - t0()), now = () => late ?? an.points[cur].t;
    const hud = {
      pos: () => (now() - t0()) / span(),
      label: () => `${fmtClock(now())} · ${fmtDur(Math.max(0, (now() - t0()) / 1000))}`,
      seek: (fr) => {
        const T = t0() + fr * span(), landT = an.points[an.landingIdx].t;
        if (T > landT) return setIdx(an.landingIdx, T);
        let lo = A, hi = an.landingIdx;
        while (lo < hi) { const m = (lo + hi) >> 1; if (an.points[m].t < T) lo = m + 1; else hi = m; }
        setIdx(lo);
      },
    };
    $('.viz .viz-tabs').append(fullscreenButton($('.viz'), () => map && setTimeout(() => map.invalidateSize()), hud));
    // Film av avspillingen (js/app/film.js): hovedturen og de andre som vises i 3D, ikke flere
    const trackOf = (id) => (id === 'main' ? mainC : comps.find((c) => c.on && c.f.id === id))?.points || null;
    const seekT = (T) => {
      const landT = an.points[an.landingIdx].t;
      if (T > landT || T < t0()) return setIdx(T > landT ? an.landingIdx : A, T);
      setIdx(Math.max(A, firstIdxAt(an.points, T)));
    };
    $('.viz .viz-tabs').append(filmButton($('.viz'), {
      v3d: () => v3d,
      pilots: () => [{ id: 'main', name: isMine(f) ? Store.me?.name || mainC.name : mainC.name }, ...comps.filter((c) => c.on).map((c) => ({ id: c.f.id, name: c.name }))],
      current: () => $('#follow').value,
      follow: (id) => { const s = $('#follow'); s.value = id; s.onchange({ target: s }); },
      range: (id) => { const p = trackOf(id); return p && p.length ? [p[0].t, p[p.length - 1].t] : null; },
      seek: seekT,
      at: (id, T) => atTime(trackOf(id) || [], T),
      clock: (T) => fmtClockS(T),
      title: () => [fmtDate(f.date), f.siteId ? siteName(f.siteId) : startLabel(f.launchName)].filter(Boolean).join(' · '),
      names: () => $('#names3')?.checked ?? true,
      others: comps.some((c) => c.on),
      pause: () => { if (playing) $('#play').click(); },
      restore: () => { if (v3d && $('#names3')) v3d.setLabels($('#names3').checked); setIdx(cur, late); },
    }));
    // Del som bilde (js/app/snapshare.js): bare egne turer. 3D slik det står nå med høydeprofilen under, og grafene.
    if (isMine(f) && !f.ext) {
      const title = () => [fmtDate(f.date), f.siteId ? siteName(f.siteId) : startLabel(f.launchName)].filter(Boolean).join(' · ');
      const sub = () => [an.hasTime ? `${fmtClock(an.takeoff.t)}–${fmtClock(an.landing.t)}` : '', fmtDur(an.duration), `${num(xc.best.km, 1)} km`, `maks ${num(an.maxAlt)} moh`].filter(Boolean).join(' · ');
      const S = window.Src;
      // Samme knapp for 3D og kartet: bildet er det som vises. På kartet hentes flisene på nytt (mapShot).
      addShare({ btnHost: $('.viz .viz-tabs'), host: $('.viz'), label: 'Del bilde', what: 'tur', make: async (m) => {
        if (map && !$('#map').hidden) {
          const { canvas, credit } = await mapShot(m, map);
          return m.pngBlob(m.framed(canvas, { title: title(), sub: sub(), credit, scale: 2 }));
        }
        if (!v3d || $('#v3d').hidden) throw new Error('bytt til 3D eller Kart for å lage bilde');
        if (playing) $('#play').click();
        const credit = [S?.attr('tiles.' + ($('#tex')?.value || 'sat')), S?.attr('tiles.elev'), $('#places3')?.checked ? S?.attr('geo.names') : ''].filter(Boolean).join(' · ');
        const cv = await shot3d(v3d, $('#v3d'), $('#names3')?.checked ?? true);
        return canvasImage(m, cv, { title: title(), sub: sub(), credit, below: $('#baro') });
      } });
      const gh = $('#graphs')?.closest('.card')?.querySelector('.card-head');
      if (gh) addShare({ btnHost: gh, host: gh.parentElement, label: 'Del', cls: 'link small snapbtn', what: 'grafer',
        make: (m) => canvasImage(m, $('#graphs'), { title: `Grafer · ${title()}`, sub: sub() }) });
    }
  }
  $('#liveo').addEventListener('click', (e) => {
    const d = e.target.closest('[data-follow]'); if (!d) return; const s = $('#follow');
    if (d.dataset.jump) { s.value = d.dataset.follow; s.onchange({ target: s }); const t = +d.dataset.jump; if (t < an.points[A].t || t > endT()) toast('Turen er utenfor tiden på denne turen'); else if (t > an.points[an.landingIdx].t) setIdx(an.landingIdx, t); else setIdx(firstIdxAt(an.points, t)); return; }
    s.value = s.value === d.dataset.follow ? '' : d.dataset.follow; s.onchange({ target: s });
  });
  $('#tex').onchange = build3d;
  $('#reset3d').onclick = () => v3d && v3d.resetView();
  $('#alts').onchange = async (e) => {
    if (f.ext) { toast('Høydekilden kan bare endres på dine egne turer'); e.target.value = an.altSource; return; }
    f.altSource = e.target.value; f.stats = summarize(Analysis.analyze(track, { altSource: f.altSource, baroOffset: f.baroOffset }));
    await Store.putFlight(f); route();
  };
  view.querySelectorAll('[data-t]').forEach((r) => r.addEventListener('click', () => {
    setIdx(+r.dataset.t);
    $('.viz').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  $$('.viz-tabs [data-v]').forEach((b) => b.onclick = () => {
    press($$('.viz-tabs [data-v]'), (x) => x === b, 'active');
    $('#v3d').hidden = b.dataset.v !== '3d'; $('#map').hidden = b.dataset.v !== 'map';
    if (b.dataset.v === 'map' && !map) { ({ map, mapMarker, mapOthers } = buildMap($('#map'), an, comps.filter((c) => c.on))); setIdx(cur); }
    if (map) map.invalidateSize();
  });
  $('#play').onclick = () => {
    playing = !playing; $('#play').textContent = playing ? '❚❚' : '▶';
    let last = performance.now();
    const tick = (now) => {
      if (!playing) return;
      const spd = +($('#spd') || {}).value; if (!spd) { playing = false; return; }
      const dt = (now - last) * spd; last = now;
      const end = endT(), landT = an.points[an.landingIdx].t;
      let i = cur; const target = (late ?? an.points[cur].t) + dt;
      while (i < an.landingIdx && an.points[i].t < target) i++;
      // Etter landingen går klokka videre så lenge en av de viste pilotene er i lufta
      if (i >= an.landingIdx && target > landT && end > landT) setIdx(an.landingIdx, Math.min(target, end)); else setIdx(i);
      if (i >= an.landingIdx && target >= end) { playing = false; $('#play').textContent = '▶'; return; }
      raf = requestAnimationFrame(tick);
    };
    if (cur >= an.landingIdx && (late ?? an.points[cur].t) >= endT()) { cur = A; late = null; }
    if (playing) raf = requestAnimationFrame(tick);
  };
  $('#geo').onclick = async () => {
    try {
      const nm = (await SiteLookup.placeNames(an.landing, 1500, 3))[0];
      $('#geo').outerHTML = nm ? `<b>${esc(nm.name)}</b> <span class="muted">(${esc(nm.kind)}, ${num(nm.distance)} m unna)</span>` : 'Fant ikke stedsnavn';
    } catch { toast('Kunne ikke hente stedsnavn'); }
  };
  $('#wxbtn').onclick = () => loadWeather(an, f);
  showTripWx(an);
  showWxDay(an, f);
  showCeilingExits(an);
  const refreshComps = () => {
    // «Følg» har bare pilotene som vises. Er den som ble fulgt, tatt bort, følger kameraet hovedturen.
    const fs = $('#follow'), fv = fs.value;
    const mainOpt = fs.querySelector('[value="main"]').outerHTML;
    fs.innerHTML = '<option value="">Fritt kamera</option>' + mainOpt + followOpts(comps);
    fs.value = !fv || fv === 'main' || comps.some((c) => c.on && c.f.id === fv) ? fv : 'main';
    baro.setDefs(baroDefs());
    if (map) { map.remove(); map = null; mapOthers = {}; if (!$('#map').hidden) { ({ map, mapMarker, mapOthers } = buildMap($('#map'), an, comps.filter((c) => c.on))); } }
    build3d(); setIdx(cur);
  };
  $$('[data-c]').forEach((el) => el.onchange = () => { comps[+el.dataset.c].on = el.checked; $('#allc').checked = shownComps().every((c) => c.on); refreshComps(); });
  const allc = $('#allc'); if (allc) allc.onchange = () => { comps.forEach((c, i) => { if (onlySame && !c.sameStart) return; c.on = allc.checked; $(`[data-c="${i}"]`).checked = allc.checked; }); refreshComps(); };
  const ss = $('#samestart');
  // Bare de første i lista vises til «Vis alle (n)». De andre er like fullt med i 3D og på kartet når de er krysset av.
  const fewComps = () => {
    const list = $('#complist'), btn = $('#compall'); if (!list) return;
    const l = [...list.children].filter((x) => !x.hidden), all = btn.getAttribute('aria-expanded') === 'true';
    l.forEach((x, i) => x.classList.toggle('more', i >= COMPS_SHOWN && !all));
    btn.parentElement.hidden = l.length <= COMPS_SHOWN;
    btn.textContent = all ? 'Vis færre' : `Vis alle (${l.length})`;
  };
  if ($('#compall')) $('#compall').onclick = (e) => { e.target.setAttribute('aria-expanded', String(e.target.getAttribute('aria-expanded') !== 'true')); fewComps(); };
  fewComps();
  if (ss) ss.onchange = () => {
    onlySame = ss.checked;
    comps.forEach((c, i) => {
      const el = $(`[data-c="${i}"]`); el.closest('.comp').hidden = onlySame && !c.sameStart;
      if (onlySame && !c.sameStart && c.on) { c.on = false; el.checked = false; }
    });
    fewComps();
    $('#allc').checked = shownComps().every((c) => c.on); refreshComps();
  };
}

// 3D-koden hentes først når den trengs (js/load3d.js). Svarer true når den er klar, og false når siden er forlatt eller
// koden ikke kom. Da står det en melding i rammen, med en knapp som prøver igjen (retry), og resten av siden virker.
async function ready3d(signal, retry) {
  const box = $('#v3d');
  box.querySelectorAll('.v3d-status').forEach((e) => e.remove());
  if (window.View3D) return true;
  const st = document.createElement('div');
  st.className = 'v3d-status'; st.setAttribute('role', 'status'); st.textContent = 'Henter 3D …';
  box.append(st);
  signal.addEventListener('abort', () => st.remove(), { once: true });
  try { await load3D(); st.remove(); return !signal.aborted; } catch {
    if (signal.aborted) return false;
    const b = document.createElement('button');
    b.className = 'btn sm'; b.type = 'button'; b.textContent = 'Prøv igjen'; b.onclick = () => retry();
    st.replaceChildren('Fikk ikke hentet 3D-visningen. Sjekk nettforbindelsen, eller bruk kartet. ', b);
    return false;
  }
}

// Lista til høyre i 3D: én rad per person. Har personen flere turer samme dag, står turene under navnet, og et klikk
// på en tur følger den og hopper til avgangen. Et klikk på navnet følger turen som er i lufta (eller den første).
// Høyde over bakken for en pilot i lufta, fra terrenget i 3D-kartet. Tom før kartet er bygget.
const aglSpan = (v3d, q) => {
  const g = v3d ? v3d.groundAt(q.lat, q.lon) : null;
  return g != null && Number.isFinite(g) ? `<span class="agl" title="Høyde over bakken (above ground level)">${num(Math.max(0, q.alt - g))} m AGL</span>` : '';
};
// Fart over bakken i pilotlista, som i tallboksen. Tom når sporet mangler tid.
const kmh = (q) => (q.speed != null && Number.isFinite(q.speed) ? `<span class="kmh">${num(q.speed * 3.6)} km/t</span>` : '');
// Valgene i «Følg»: bare pilotene som vises. Har en pilot flere turer, står avgangen bak navnet.
function followOpts(comps) {
  const on = comps.filter((c) => c.on), n = {};
  on.forEach((c) => { n[c.name] = (n[c.name] || 0) + 1; });
  return on.map((c) => `<option value="${c.f.id}">Følg ${esc(c.name)}${n[c.name] > 1 ? ' · ' + fmtClock(c.points[0].t) : ''}</option>`).join('');
}
// En pilot uten punkt ved klokka: før sporets første punkt har piloten ikke startet ennå, etter det siste har piloten
// landet. Sporene er kuttet ved avgang og landing, så tidene er pilotens egne.
function groundState(points, t) {
  const a = points[0]?.t, b = points[points.length - 1]?.t;
  if (a != null && t < a) return (a - t <= 15 * 60e3 ? 'gjør seg klar · ' : '') + `starter ${fmtClock(a)}`;
  if (b != null && t > b) return `landet ${fmtClock(b)}`;
  return 'på bakken';
}
function liveOthersHtml(items, fw, t) {
  const groups = new Map();
  for (const it of items) { const k = it.c.person || it.c.name; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  return [...groups.entries()].map(([name, l]) => {
    l.sort((a, b) => a.c.points[0].t - b.c.points[0].t);
    const act = l.find((x) => x.q) || l.find((x) => x.c.f.id === fw) || l[0], c = act.c;
    const head = `<div class="lo${l.some((x) => x.c.f.id === fw) ? ' following' : ''}" data-follow="${c.f.id}" title="Klikk for å følge" style="--c:${c.color}"><span class="sw"></span><b>${esc(name)}</b>${act.info}</div>`;
    if (l.length < 2) return head;
    return `<div class="lo-grp">${head}${l.map((x, i) => {
      const a = x.c.points[0].t, b = x.c.points[x.c.points.length - 1].t;
      return `<div class="lo-trip${x.c.f.id === fw ? ' on' : ''}${x.q ? ' air' : ''}" data-follow="${x.c.f.id}" data-jump="${a}" title="Følg turen og hopp til avgangen" style="--c:${x.c.color}">Tur ${i + 1} · ${fmtClock(a)}–${fmtClock(b)}${x.q ? ' · i lufta' : ''}</div>`;
    }).join('')}</div>`;
  }).join('');
}
const firstIdxAt = (points, t) => { let lo = 0, hi = points.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (points[m].t < t) lo = m + 1; else hi = m; } return lo; };

// Andre turer samme dag (andre piloter, eller dine egne andre turer), med punkter klare for avspilling.
const COMP_COLORS = ['#E4572E', '#7B2CBF', '#00A6A6', '#D4A017', '#2E86AB', '#C2185B'];
// Hvem som skal vises automatisk i «I lufta samtidig»:
//  - samme startsted: tok av innen 1,5 km fra din avgang
//  - på en lokal tur (under 5 km fra start) vises alle fra samme startsted som var i lufta samtidig
//  - på en distansetur vises de som fløy samme vei (minst 40 % så langt, retning innen ca. 45°),
//    eller som var innen 3 km fra deg minst en firedel av tiden. Lokale turer og gagglen som dro
//    en annen vei, ligger i lista, men er ikke valgt.
function compScorer(an) {
  const t0 = an.takeoff;
  const far = (pts) => { let best = { d: 0, p: pts[0] }; for (let i = 0; i < pts.length; i += 10) { const d = Analysis.dist(t0, pts[i]); if (d > best.d) best = { d, p: pts[i] }; } return best; };
  const vec = (p) => [(p.lon - t0.lon) * Math.cos((t0.lat * Math.PI) / 180), p.lat - t0.lat];
  const mine = far(an.points.slice(an.takeoffIdx, an.landingIdx + 1)), myV = vec(mine.p);
  const isXC = mine.d >= 5000;
  return (points) => {
    const overlap = points[0].t <= an.landing.t && points[points.length - 1].t >= an.takeoff.t;
    let minDist = Infinity, near = 0, n = 0;
    for (let i = an.takeoffIdx; i <= an.landingIdx; i += 30) {
      n++;
      const q = atTime(points, an.points[i].t); if (!q) continue;
      const d = Analysis.dist(an.points[i], q);
      minDist = Math.min(minDist, d); if (d < 3000) near++;
    }
    const sameStart = Analysis.dist(t0, points[0]) < 1500;
    const theirs = far(points), v = vec(theirs.p);
    const cos = (myV[0] * v[0] + myV[1] * v[1]) / (Math.hypot(...myV) * Math.hypot(...v) || 1);
    const sameWay = isXC && theirs.d >= 0.4 * mine.d && cos > 0.7;
    const share = n ? near / n : 0;
    const auto = overlap && minDist < 30000 && (isXC ? sameWay || share >= 0.25 : true);
    return { overlap, minDist, sameStart, sameWay, share, auto, isXC };
  };
}
// Punktene i lufta for et spor, analysert én gang per side-økt. Sporene hentes parallelt (mapPool).
const airCache = new Map();
const anCache = new Map();
const compsCache = new Map();
// Et punkt tar rundt 130 byte. De eldste sporene går ut når det er over 400 spor eller 600 000 punkter (ca. 80 MB).
const airN = new Map();
const trimAirCache = () => {
  let n = 0;
  for (const k of airN.keys()) if (airCache.has(k)) n += airN.get(k); else airN.delete(k);
  for (const k of airCache.keys()) {
    if (airCache.size <= 400 && n <= 600000) break;
    airCache.delete(k); n -= airN.get(k) || 0; airN.delete(k);
  }
};
const airDone = (key, pts) => { if (airCache.has(key)) { airN.set(key, pts ? pts.length : 0); trimAirCache(); } return pts; };
// De andre sporene trenger bare høyde, fart og stig (pointsOnly), ikke hele analysen
const airOf = (name, text, opts) => {
  const a2 = Analysis.analyze(Parsers.parse(name, text), { ...opts, pointsOnly: true });
  return a2.hasTime ? a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1) : null;
};
function airPoints(key, load, opts) {
  if (!airCache.has(key)) {
    airCache.set(key, load().then((t) => (t ? airOf(t.name, t.text, opts) : null)).then((pts) => airDone(key, pts)).catch(() => { airCache.delete(key); return null; }));
    trimAirCache();
  }
  return airCache.get(key);
}
// Lar nettleseren tegne og svare mellom sporene når mange analyseres etter hverandre (høyst ~30 ms om gangen)
let lastBreath = 0;
const breathe = () => (performance.now() - lastBreath < 30 ? null : new Promise((r) => setTimeout(() => { lastBreath = performance.now(); r(); }, 0)));
// Klubbspor fra kilden: 20 i hver forespørsel, tre forespørsler om gangen, og hvert spor analysert én gang per side-økt
const EXT_BATCH = 20;
function extAirPoints(tripIds) {
  const todo = [...new Set(tripIds)].filter((id) => !airCache.has('x:' + id));
  const done = new Map();
  for (const id of todo) airCache.set('x:' + id, new Promise((r) => done.set(id, r)));
  const wanted = tripIds.map((id) => airCache.get('x:' + id));
  trimAirCache();
  const batches = [];
  for (let i = 0; i < todo.length; i += EXT_BATCH) batches.push(todo.slice(i, i + EXT_BATCH));
  mapPool(batches, 3, async (ids) => {
    let got = null;
    try { got = await Store.ext.tracks(ids); } catch { /* nettverksfeil: prøves igjen neste gang */ }
    for (const id of ids) {
      if (!got) { airCache.delete('x:' + id); done.get(id)(null); continue; }
      const kml = got.get(id);
      let pts = null;
      if (kml) try { pts = airOf(id + '.kml', kml, {}); } catch { /* ødelagt spor */ }
      done.get(id)(airDone('x:' + id, pts));
      await breathe();
    }
  });
  return Promise.all(wanted);
}
// Kilden oppgir klokkeslettet i lokal tid uten sone. Forskyvningen til UTC leses av sporene som er hentet:
// avgangen i sporet minus klokkeslettet lest som UTC, rundet til nærmeste kvarter (median, så enkeltturer ikke styrer).
const flClock = (x) => (/^\d\d:\d\d$/.test(x.time || '') ? Date.parse(`${x.date}T${x.time}:00Z`) : null);
function flOffset(list, pts) {
  const d = list.map((x) => { const p = pts.get(x.tripId), t = flClock(x); return p && t != null ? p[0].t - t : null; }).filter((v) => v != null).sort((a, b) => a - b);
  return d.length ? Math.round(d[d.length >> 1] / 900000) * 900000 : null;
}
async function mapPool(list, n, fn) {
  const res = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; res[k] = await fn(list[k], k); } }));
  return res;
}

async function companions(f, an) {
  const score = compScorer(an);
  const same = (await Store.allFlights()).filter((x) => x.id !== f.id && x.track && x.date === f.date)
    .sort((a, b) => (a.start || 0) - (b.start || 0));
  const out = [];
  const extP = (isMine(f) || f.ext) ? Store.ext.flights({ date: f.date, all: '1' }).then((r) => r.flights.filter((x) => x.trackSaved)).catch(() => []) : Promise.resolve([]);
  const ownPts = await mapPool(same, 8, (o) => airPoints('o:' + o.id + ':' + (o.updatedAt || '') + ':' + (o.baroOffset || 0) + (o.altSource || ''),
    () => Store.getTrack(o.id), { altSource: o.altSource, baroOffset: o.baroOffset }));
  for (const [k, o] of same.entries()) {
    const points = ownPts[k];
    if (!points || !realFlight(points)) continue;
    const sc = score(points);
    out.push({ f: o, person: isMine(o) ? 'Meg' : null, name: isMine(o) ? (f.ext ? 'Meg' : `Meg (tur kl. ${o.start ? fmtClock(o.start) : '?'})`) : o.pilot?.name || 'Ukjent pilot', color: COMP_COLORS[out.length % COMP_COLORS.length], points, ...sc, on: sc.auto });
  }
  // Klubbpiloter fra kilden samme dag (bare mine turer, bare synlige piloter med lagret spor)
  if (isMine(f) || f.ext) {
    const ext = (await extP).filter((x) => !(x.id === f.extId || same.some((o) => String(o.extRef?.tripId) === x.tripId)));
    // Bare turer som kan ha vært i lufta samtidig, etter klokkeslettet og varigheten hos kilden (med 30 minutter
    // slingringsmonn). Først hentes turene som passer med nettleserens tidssone. Sporene deres gir den riktige forskyvningen,
    // og de andre turene sjekkes med den. Uten tid i sporene hentes alle, som før.
    const pts = new Map();
    const fetchPts = async (list) => { const r = await extAirPoints(list.map((x) => x.tripId)); list.forEach((x, i) => pts.set(x.tripId, r[i])); };
    const timed = an.hasTime && an.takeoff.t != null;
    const near = (x, off) => {
      const t = flClock(x); if (t == null) return true;
      const a = t + off, b = a + (x.durationSec || 3 * 3600) * 1000;
      return b >= an.takeoff.t - COMP_MARGIN && a <= an.landing.t + COMP_MARGIN;
    };
    // Klokkeslettene hos kilden er norsk tid: UTC minus norsk tid den dagen (−2 t om sommeren), uansett hvilken tidssone
    // nettleseren står i
    const first = timed ? ext.filter((x) => near(x, window.Format.zonedTime(f.date, '12:00') - Date.parse(`${f.date}T12:00:00Z`))) : ext;
    await fetchPts(first);
    const off = timed ? flOffset(first, pts) : null;
    await fetchPts(ext.filter((x) => !pts.has(x.tripId) && (off == null || near(x, off))));
    const air = {};
    for (const x of ext) {
      const points = pts.get(x.tripId);
      if (!points) continue;
      const real = realFlight(points);
      air[x.tripId] = real ? [points[0].t, points[points.length - 1].t] : 0;
      if (!real) continue;
      const sc = score(points);
      out.push({ f: { id: x.id, gliderInFile: x.glider, pilot: { name: x.pilot }, pilotId: x.pilotId, ext: true, url: x.url }, name: x.pilot, club: x.club, color: COMP_COLORS[out.length % COMP_COLORS.length], points, ...sc, on: sc.auto });
    }
    rememberAirMany(air);
  }
  // Piloter som verken tok av fra samme startsted eller var innen 30 km fra deg mens du fløy, tas ikke med.
  // De fløy et annet sted i landet samme dag. Dine egne turer samme dag står alltid.
  for (let i = out.length - 1; i >= 0; i--) {
    const c = out[i];
    if (!c.person && !c.sameStart && !(c.overlap && c.minDist < 30000)) out.splice(i, 1);
  }
  // Samme tur logget to ganger (samme pilot, avgang og landing innen ett minutt) vises bare én gang
  for (let i = out.length - 1; i >= 0; i--) {
    const c = out[i], t0 = c.points[0].t, t1 = c.points[c.points.length - 1].t;
    if (out.some((d, j) => j < i && d.name === c.name && Math.abs(d.points[0].t - t0) < 60000 && Math.abs(d.points[d.points.length - 1].t - t1) < 60000)) out.splice(i, 1);
  }
  // Samme spor under et annet navn: en venns fil i loggen og den samme turen hos kilden («Ola Nordmann» og «Ola D. Nordmann»),
  // eller hovedturen selv i den andre kilden. Vises bare én gang, og aldri som en annen pilot på sin egen tur.
  const uniq = Peers.uniqueFlights(out, (c) => c.points, an.points.slice(an.takeoffIdx, an.landingIdx + 1));
  out.splice(0, out.length, ...uniq);
  // Høyst AUTO_MAX velges automatisk (de som var nærmest deg lengst, deretter nærmest), så 3D og kartet holder seg
  // raske på dager med mange piloter. De andre står i lista og kan slås på.
  const auto = out.filter((c) => c.on).sort((a, b) => (b.sameStart ? 1 : 0) - (a.sameStart ? 1 : 0) || (b.share || 0) - (a.share || 0) || a.minDist - b.minDist);
  auto.slice(AUTO_MAX).forEach((c) => { c.on = false; c.capped = true; });
  // De som vises, står først, så de er blant de få som er synlige i lista
  out.sort((a, b) => b.on - a.on);
  out.forEach((c, i) => { c.color = COMP_COLORS[i % COMP_COLORS.length]; });
  return out;
}
const AUTO_MAX = 8;
const COMPS_SHOWN = 5;
const COMP_MARGIN = 30 * 60000;
// Lett 3D (grovt kart, lav oppløsning) for maskiner uten skjermkort. Slås på med localStorage «lite3d» = 1, brukes av nettlesertestene.
const LITE3D = (() => { try { return localStorage.getItem('lite3d') === '1'; } catch { return false; } })();
function atTime(points, t) {
  if (t == null || t < points[0].t || t > points[points.length - 1].t) return null;
  let lo = 0, hi = points.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (points[m].t < t) lo = m + 1; else hi = m; }
  return points[lo];
}

function phaseRow(p, A) {
  const t = p.thermal;
  let det = '';
  if (p.type === 'termikk') det = `<span><em>økning</em> ${signed(p.delta)} m</span><span><em>stig</em> ${num(t.avg, 1)} m/s</span><span><em>beste 30 s</em> ${num(t.best30, 1)}</span><span><em>svinger</em> ${num(t.turns, 0)} ${t.dir === 'V' ? '↺' : '↻'}</span><span><em>radius</em> ${num(t.radius || 0)} m</span>`;
  else if (p.type === 'forsøk') det = `<span><em>tapt</em> ${num(-p.delta)} m</span><span><em>svinger</em> ${num(t.turns, 0)} ${t.dir === 'V' ? '↺' : '↻'}</span>`;
  else if (p.type === 'glid') det = `<span><em>dist</em> ${km(p.dist)}</span><span><em>glid</em> ${p.ratio ? num(p.ratio, 1) + ':1' : '–'}</span><span><em>tapt</em> ${num(-p.delta)} m</span><span><em>fart</em> ${num(p.speed * 3.6)} km/t</span>`;
  else det = `<span><em>dist</em> ${km(p.dist)}</span><span><em>${p.delta >= 0 ? 'vunnet' : 'tapt'}</em> ${num(Math.abs(p.delta))} m</span><span><em>fart</em> ${num(p.speed * 3.6)} km/t</span>`;
  return `<li class="ph ph-${p.type === 'forsøk' ? 'att' : p.type}" data-t="${A + p.s}"><span class="ph-time">${fmtClock(p.startT)}</span>
    <div><div class="ph-title"><span class="ph-ico">${PHASE_ICON[p.type]}</span> ${PHASE_LABEL[p.type]}${t && p.type === 'termikk' ? ' ' + t.no : ''}<span class="ph-dur">${fmtDur(p.duration)}</span></div>
    <div class="ph-det">${det}</div></div></li>`;
}

// Lagret modellvær ved avgang (reanalysen via Workeren, src/weather.js): det samme som klubbturene får, så turene kan
// sammenlignes. Finnes det ikke ennå, settes dagen i kø, og det kommer innen en time.
async function showWxDay(an, f) {
  const box = $('#wxday');
  if (!box || !an.takeoff || !Number.isFinite(an.takeoff.lat)) return;
  let r;
  const h0 = an.takeoff.t ? +fmtClock(an.takeoff.t).slice(0, 2) : 12;
  try { r = await Store.wx(an.takeoff.lat, an.takeoff.lon, f.date, h0); } catch { return; }
  if (!box.isConnected) return;
  if (!r.day) { box.innerHTML = `<p class="muted small">${r.later ? 'Modellværet ved avgang kommer omtrent en uke etter turen.' : r.limited ? 'Modellværet ved avgang er ikke hentet ennå. Prøv igjen i morgen.' : 'Modellværet ved avgang hentes og vises her innen en time.'}</p>`; return; }
  const x = r.at;
  const wind = (sp, dir) => (sp == null ? '–' : `${num(sp, 1)} m/s fra ${compass(dir)} (${num(dir)}°)`);
  box.innerHTML = `<h3 class="small">Værmodellen ved avgang, kl. ${String(x.hour).padStart(2, '0')}</h3>
    <dl class="kv small">
      <dt>Vind 10 m</dt><dd>${wind(x.w, x.d)}${x.g != null ? `, kast ${num(x.g, 1)} m/s` : ''}</dd>
      <dt>Vind 100 m</dt><dd>${wind(x.w1, x.d1)}</dd>
      <dt>Temperatur</dt><dd>${num(x.t, 1)}° (duggpunkt ${num(x.td, 1)}°)</dd>
      <dt>Skybase, anslått</dt><dd>${x.base != null ? `ca. ${num(x.base)} m over bakken i modellen` : '–'}</dd>
      <dt>Lavt skydekke</dt><dd>${num(x.c)} %</dd>
      <dt>Solinnstråling</dt><dd>${num(x.r)} W/m²</dd>
      <dt>Nedbør</dt><dd>${num(x.p, 1)} mm</dd>
    </dl>
    <p class="muted small">Reanalysen ${esc(window.Src.label('wx.reanalysis', ''))} for ruta på 0,1° rundt avgangen (modellen har terrenget i ${num(r.day.e)} moh). Tallene lagres, så turene kan sammenlignes med samme modell.</p>
    <div id="fcday"></div><div id="stday"></div>`;
  showFcDay(an, f, h0);
  showStDay(an);
}

// Målt før og under turen (src/tripwx.js, timeverdiene fra værtjenesten): vinden ved de nærmeste stasjonene fra tre
// timer før avgang til timen etter landing, med en kort oppsummering for den nærmeste. Uten målinger vises ingenting.
async function showTripWx(an) {
  const to = an.takeoff, ld = an.landing;
  if (!to?.t || !ld?.t || to.t < Date.UTC(2016, 3, 1) || !Number.isFinite(to.lat) || !window.TripWx) return;
  let r;
  try { r = await Store.tripWx(to.lat, to.lon, to.t, ld.t, to.alt); } catch { return; }
  const box = $('#wxtrip');
  if (!box || !box.isConnected || !r?.stations?.length) return;
  box.innerHTML = tripWxHtml(r.stations, to.t, ld.t);
}

const WHEN_LABEL = { avgang: 'avgang', landing: 'landing' };
function tripWxHtml(stations, takeoff, landing) {
  const ms = (x) => (x == null ? '–' : num(x, 1));
  const arrow = (d) => (d == null ? '' : `<svg class="tw-dir" viewBox="-6 -6 12 12" aria-hidden="true"><path d="M0 -5 L3.5 4 L0 2 L-3.5 4 Z" transform="rotate(${Math.round(d + 180)})"/></svg>`);
  const sumText = (st) => {
    const s = TripWx.summary(st, takeoff, landing);
    if (!s) return '';
    const w = (h) => `${num(h.w, 1)} m/s${h.d != null ? ' fra ' + TripWx.compass(h.d) : ''}`;
    const parts = [`Ved avgang: <b>${w(s.at)}</b>${s.at.g != null ? `, kast ${num(s.at.g, 1)} m/s` : ''}.`];
    if (s.before) {
      const hrs = Math.round((takeoff - s.before.ms) / 3600e3);
      parts.push(`${hrs > 1 ? `${hrs} timer` : 'En time'} før: ${w(s.before)}.`);
      const tr = s.trend === 'økte' ? 'Vinden økte' : s.trend === 'avtok' ? 'Vinden avtok' : 'Vinden holdt seg jevn';
      parts.push(`${tr}${s.turned ? ` og dreide fra ${s.turned[0]} til ${s.turned[1]}` : ''} fram mot avgang.`);
    }
    if (s.maxW != null) parts.push(`Under turen: inntil ${num(s.maxW, 1)} m/s${s.maxG != null ? `, kast inntil ${num(s.maxG, 1)} m/s` : ''}.`);
    if (s.spread != null) parts.push(`Kastene var ${num(s.spread, 1)} m/s over middelvinden ved avgang.`);
    return `<p class="small tw-sum">${parts.join(' ')}</p>`;
  };
  const table = (st) => `<div class="scroll"><table class="tbl small tw-tbl"><thead><tr><th>Kl.</th><th class="r">Vind</th><th class="r">Kast</th><th>Fra</th><th class="r">Temp.</th></tr></thead><tbody>
    ${TripWx.rows(st, takeoff, landing).map((h) => `<tr class="tw-${h.when === 'før' || h.when === 'etter' ? 'out' : 'fly'}"><td>${esc(fmtClock(h.ms))}${WHEN_LABEL[h.when] ? ` <span class="tw-tag">${WHEN_LABEL[h.when]}</span>` : ''}</td>
      <td class="r">${ms(h.w)}</td><td class="r">${ms(h.g)}</td><td>${arrow(h.d)} ${h.d == null ? '–' : TripWx.compass(h.d)}</td><td class="r">${h.temp == null ? '–' : num(h.temp, 1) + '°'}</td></tr>`).join('')}
  </tbody></table></div>`;
  const head = (st) => `${wxStationLink(st, esc(st.name))} <span class="muted">(${num(st.masl)} moh, ${num(st.km, 0)} km unna${st.level ? ', på høyde med startstedet' : ''})</span>`;
  const credits = [...new Map(stations.filter((s) => s.credit).map((s) => [s.credit, s])).values()]
    .map((s) => (s.credit_url ? `<a href="${esc(s.credit_url)}" target="_blank" rel="noopener">${esc(s.credit)}</a>` : esc(s.credit))).join(', ');
  return `<h3 class="small">Målt før og under turen</h3>
    ${sumText(stations[0])}
    ${stations.map((st, i) => `<details class="tw-st"${i === 0 ? ' open' : ''}><summary>${head(st)}</summary>${table(st)}</details>`).join('')}
    <p class="muted small">Timeverdier fra værstasjonene, hentet og lagret av værtjenesten: middelvind og høyeste kast i timen, fra tre timer før avgang til timen etter landing. Stasjonene står ikke alltid der du startet, så vinden på startstedet kan ha vært en annen.${credits ? ` Data: ${credits}.` : ''}</p>`;
}

// Målt ved værstasjonene rundt avgangen (src/stations.js, fra værtjenesten): skybasen fra duggpunktet i dalen og
// temperaturfallet mellom en lav og en høy stasjon, ved toppen av den høyeste termikken (ellers en time etter avgang).
async function showStDay(an) {
  if (!an.takeoff?.t || an.takeoff.t < Date.UTC(2016, 3, 1)) return;
  const top = (an.thermals || []).filter((t) => Number.isFinite(t.endAlt) && t.startT).sort((a, b) => b.endAlt - a.endAlt)[0];
  const at = top ? top.startT + (top.duration || 0) * 1000 : Math.min(an.takeoff.t + 3600e3, an.landing?.t || Infinity);
  let r;
  try { r = await Store.stations(an.takeoff.lat, an.takeoff.lon, at); } catch { return; }
  const box = $('#stday');
  if (!box || !box.isConnected || r.none) return;
  const st = (x) => `${wxStationLink(x, esc(x.name))} (${num(x.masl)} moh, ${num(x.km, 0)} km unna)`;
  const diff = r.base_m != null && Number.isFinite(an.maxAlt) ? ` (${an.maxAlt >= r.base_m ? num(an.maxAlt - r.base_m) + ' m over' : num(r.base_m - an.maxAlt) + ' m under'} skybasen)` : '';
  box.innerHTML = `<h3 class="small">Målt ved værstasjonene, kl. ${esc(fmtClock(at))}</h3>
    <dl class="kv small">
      ${r.base_m != null ? `<dt>Skybase, målt</dt><dd>ca. ${num(r.base_m)} moh${r.base_station ? `, fra duggpunktet på ${st(r.base_station)}` : ''}</dd>
      <dt>Fløyet</dt><dd>høyest ${num(an.maxAlt)} moh${diff}</dd>` : ''}
      ${r.lapse_c_per_km != null && r.low && r.high ? `<dt>Temperaturfall</dt><dd>${num(r.lapse_c_per_km, 1)} °C per km${r.air ? ` (${esc(r.air)})` : ''}, mellom ${st(r.low)} og ${st(r.high)}</dd>` : ''}
    </dl>
    <p class="muted small">Målinger fra værstasjonene, hentet av værtjenesten. Skybasen er regnet fra forskjellen mellom temperatur og duggpunkt i dalen (125 m per grad), og er et tak, ikke et løfte. I prøven mot turene fra Kråbøl traff den beste høyde innen 300 m på litt over halvparten av dagene, litt oftere enn varselet. Temperaturfallet mellom to stasjoner sa lite om hvor høyt det gikk.</p>`;
}

// Gikk piloten ut av termikken like under taket i kontrollert luftrom? Da er luftrommet en mulig forklaring, ikke
// termikken. Bare utganger mens det fortsatt steg (innsikten «early» i js/analysis.js) regnes med.
async function showCeilingExits(an) {
  const early = new Set((an.insights.find((x) => x.key === 'early') || { refs: [] }).refs);
  const ths = an.thermals.filter((t) => early.has(t.s));
  if (!ths.length || !window.Airspace) return;
  let j;
  const b = bboxOf(ths); // [sør, vest, nord, øst]; API-et vil ha vest, sør, øst, nord
  try { j = await Store.airspace([b[1] - 0.05, b[0] - 0.05, b[3] + 0.05, b[2] + 0.05]); } catch { return; }
  const box = $('#airexit');
  if (!box || !box.isConnected) return;
  const hits = Airspace.exitsAtCeiling(j.zones || [], ths);
  if (!hits.length) return;
  const names = [...new Set(hits.map((x) => `${x.name} (fra ${num(x.ceiling)} moh)`))].join(', ');
  box.innerHTML = `<div class="insight"><div class="ins-title">Luftrommet kan forklare ${hits.length === ths.length ? 'utgangene' : `${hits.length} av ${ths.length} utganger`}</div>
    <div class="ins-text">Du gikk ut mens det fortsatt steg, like under taket i kontrollert luftrom: ${esc(names)}. Termikken kan ha gått høyere. Med klarering kan taket være et annet.</div>
    <div class="ins-stat">Toppen av termikken: ${hits.map((x) => num(x.t.endAlt) + ' moh').join(', ')}</div></div>`;
}

// Det som var varslet for dagen (src/forecast.js), mot det som ble fløyet. Finnes bare for dager der varselet ble
// lagret på forhånd: rutene der det flys mest (hver kveld), og steder noen har sett varselet for.
async function showFcDay(an, f, h0) {
  let r;
  try { r = await Store.forecast(an.takeoff.lat, an.takeoff.lon, f.date, h0); } catch { return; }
  const box = $('#fcday');
  if (!box || !box.isConnected || !r.day || !r.past) return;
  const x = r.hour, s = r.sum || {};
  const tops = (an.thermals || []).map((t) => t.endAlt).filter(Number.isFinite);
  const thTop = tops.length ? Math.max(...tops) : null;
  const when = r.lead === 1 ? 'kvelden før' : r.lead === 0 ? 'samme dag' : `${r.lead} døgn før`;
  const diff = (a, b) => (a == null || b == null ? '' : ` (${a >= b ? num(a - b) + ' m over' : num(b - a) + ' m under'} varselet)`);
  box.innerHTML = `<h3 class="small">Varslet ${when}, kl. ${String(x.hour).padStart(2, '0')}</h3>
    <dl class="kv small">
      <dt>Termikktopp, anslått</dt><dd>${x.top != null ? `ca. ${num(x.top)} moh${x.cu ? ' (skybasen)' : ''}` : '–'}, høyest kl. 11–17: ${s.top != null ? num(s.top) + ' moh' : '–'}</dd>
      <dt>Fløyet</dt><dd>høyest ${num(an.maxAlt)} moh${diff(an.maxAlt, s.top)}${thTop != null ? `, øverste termikktopp ${num(thTop)} moh` : ''}</dd>
      <dt>Vind 10 m</dt><dd>${x.w == null ? '–' : `${num(x.w, 1)} m/s fra ${compass(x.d)}`}${x.g != null ? `, kast ${num(x.g, 1)} m/s` : ''}</dd>
      <dt>Vind 850 hPa</dt><dd>${x.w850 == null ? '–' : `${num(x.w850, 1)} m/s fra ${compass(x.d850)}`}</dd>
      <dt>Grenselag, CAPE</dt><dd>${x.blh != null ? num(x.blh) + ' m over bakken' : '–'}, ${num(x.cape)} J/kg</dd>
    </dl>
    <p class="muted small">Varselet fra ${esc(window.Src.label('wx.forecast', 'værmodellene'))} slik det var lagret ${when}. Termikktoppen er regnet som i en sounding fra temperaturen ved bakken, og er aldri over skybasen. Grenselaget i modellene ligger ofte langt over det som flys.</p>`;
}

// Modellvind for dagen ved startstedet (historisk varsel, wx.hist i oppsettet for kildene), i flere trykkflater.
async function loadWeather(an, f) {
  const box = $('#wx');
  box.innerHTML = '<p class="muted">Henter …</p>';
  const levels = [['10m', 'Bakken (10 m)'], ['925hPa', '≈ 800 m'], ['850hPa', '≈ 1500 m'], ['700hPa', '≈ 3000 m']];
  const vars = levels.flatMap(([l]) => [`wind_speed_${l}`, `wind_direction_${l}`]).concat(['cloud_cover_low', 'temperature_2m']);
  const u = window.Src.url('wx.hist', { lat: an.takeoff.lat.toFixed(3), lon: an.takeoff.lon.toFixed(3), date: f.date, vars: vars.join(',') });
  if (!u) { box.innerHTML = '<p class="muted">Modellvinden er ikke satt opp.</p>'; return; }
  try {
    const j = await (await fetch(u)).json();
    if (!j.hourly) throw new Error(j.reason || 'ingen data');
    const h0 = +fmtClock(an.takeoff.t).slice(0, 2), h1 = +fmtClock(an.landing.t).slice(0, 2);
    const hrs = j.hourly.time.map((t, i) => [t, i]).filter(([t]) => { const h = +t.slice(11, 13); return h >= h0 - 1 && h <= h1 + 1; });
    const cell = (l, i) => { const sp = j.hourly[`wind_speed_${l}`][i], dr = j.hourly[`wind_direction_${l}`][i];
      return sp == null ? '<td>–</td>' : `<td class="wxc" style="background:${windBg(sp)}"><span class="arrow-dir" style="transform:rotate(${dr + 180}deg)">↑</span> ${num(sp, 1)}</td>`; };
    box.innerHTML = `<div class="scroll"><table class="tbl small wx"><thead><tr><th>Høyde</th>${hrs.map(([t]) => `<th class="r">${t.slice(11, 13)}</th>`).join('')}</tr></thead><tbody>
      ${[...levels].reverse().map(([l, name]) => `<tr><td>${name}</td>${hrs.map(([, i]) => cell(l, i)).join('')}</tr>`).join('')}
      <tr><td>Lavt skydekke</td>${hrs.map(([, i]) => `<td class="r">${num(j.hourly.cloud_cover_low[i])} %</td>`).join('')}</tr>
      <tr><td>Temperatur</td>${hrs.map(([, i]) => `<td class="r">${num(j.hourly.temperature_2m[i])}°</td>`).join('')}</tr>
    </tbody></table></div><p class="muted small">m/s, pila viser hvor vinden blåser. Kilde: ${esc(window.Src.label('wx.hist', 'historisk modellvarsel'))}, historisk modellvarsel for stedet.</p>`;
  } catch (e) { box.innerHTML = `<p class="muted">Fikk ikke hentet varselet (${esc(e.message)}).</p>`; }
}
const windBg = (ms) => ms < 4 ? '#E6F4D7' : ms < 7 ? '#FFF1B8' : ms < 10 ? '#FDD9B5' : '#F6B3A8';


function buildMap(el, an, others = []) {
  el.hidden = false;
  const map = L.map(el, { zoomControl: true });
  const pts = an.points.slice(an.takeoffIdx, an.landingIdx + 1);
  map.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lon])), { padding: [20, 20] });
  // Del sporet i biter med samme farge
  let seg = [], col = null;
  const layer = L.layerGroup().addTo(map);
  L.polyline(pts.map((p) => [p.lat, p.lon]), { color: '#12354A', weight: 6, opacity: 0.85 }).addTo(layer);
  pts.forEach((p, i) => {
    const c = Charts.varioColor(p.vario);
    seg.push([p.lat, p.lon]);
    if ((c !== col && seg.length > 1) || i === pts.length - 1) {
      L.polyline(seg, { color: col || c, weight: 3, opacity: 1 }).addTo(layer);
      seg = [[p.lat, p.lon]];
    }
    col = c;
  });
  const thermals = L.layerGroup().addTo(map);
  [...an.thermals].sort((a, b) => a.avg - b.avg).forEach((t) => thermalMarker({ ...t, top: t.endAlt }).addTo(thermals));
  const legend = climbLegend().addTo(map);
  map.on('overlayremove', (e) => { if (e.layer === thermals) legend.remove(); });
  map.on('overlayadd', (e) => { if (e.layer === thermals) legend.addTo(map); });
  const best = an.score.best;
  const xc = L.layerGroup().addTo(map);
  L.polyline(best.path.map((p) => [p.lat, p.lon]), { color: '#12354A', weight: 2, dashArray: '6 6' }).addTo(xc);
  best.path.forEach((p, i) => L.circleMarker([p.lat, p.lon], { radius: 5, color: '#12354A', fillColor: '#fff', fillOpacity: 1, weight: 2 }).bindTooltip(i === 0 ? 'Start' : i === best.path.length - 1 ? 'Mål' : 'Vendepunkt ' + i).addTo(xc));
  L.marker([an.takeoff.lat, an.takeoff.lon], { title: 'Start' }).addTo(map);
  const asLayer = L.layerGroup();
  airspaceFor(bboxOf(an.points)).then((fs) => airspaceLayer(fs).addTo(asLayer));
  const mapOthers = {};
  const og = L.layerGroup().addTo(map);
  others.forEach((c) => {
    L.polyline(c.points.filter((_, i) => i % 3 === 0).map((p) => [p.lat, p.lon]), { color: c.color, weight: 2.5, opacity: 0.85 }).bindTooltip(esc(c.name)).addTo(og);
    mapOthers[c.f.id] = L.circleMarker([c.points[0].lat, c.points[0].lon], { radius: 6, color: '#fff', fillColor: c.color, fillOpacity: 1, weight: 2 }).bindTooltip(esc(c.name), { permanent: true, direction: 'right', className: 'maplbl' }).addTo(og);
  });
  standardLayers(map, { airspace: false, overlays: { Termikk: thermals, [best.type]: xc, Spor: layer, ...(others.length ? { 'Andre piloter': og } : {}), Luftrom: asLayer } });
  const mapMarker = L.circleMarker([pts[0].lat, pts[0].lon], { radius: 7, color: '#12354A', fillColor: '#C8F238', fillOpacity: 1, weight: 2 }).addTo(map);
  return { map, mapMarker, mapOthers };
}

const durText = (sec) => `${Math.floor((sec || 0) / 3600)}:${String(Math.round(((sec || 0) % 3600) / 60)).padStart(2, '0')}`;
const parseDur = (v) => { const m = String(v).trim().match(/^(\d{1,2})(?::(\d{1,2}))?$/); return m ? (+m[1] * 60 + +(m[2] || 0)) * 60 : null; };
const timeText = (t) => (t ? new Date(t).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' }) : '');

// Loggboka øverst på en tur med spor: vinge, startsted, synlighet, vurdering og notat rett under tittelen. «Endre»
// folder ut skjemaet der, så det ikke ligger nederst på en lang side. Bare for eieren. Turer uten spor har skjemaet
// rett under tallene allerede.
let savedFlight = null; // turen som nettopp ble lagret, så siden kan si det etter at den er tegnet på nytt
function logTop(f) {
  if (f.ext || !isOwner(f)) return '';
  const wing = wingById(f.wingId), saved = savedFlight === f.id, ask = appState.askHow === f.id;
  savedFlight = null; appState.askHow = null;
  const notes = String(f.notes || '').trim(), lesson = String(f.lesson || '').trim();
  return `<details class="logtop" id="logtop"${ask ? ' open' : ''}><summary class="card logsum"><span class="sr">Loggbok</span>
      <span><b>Vinge</b>${wingLink(esc(wing ? wing.name : f.gliderInFile || 'Ikke valgt'), wing?.model, { vinge: wing?.id })}</span>
      <span><b>Startsted</b>${esc(f.siteId ? siteName(f.siteId) : startLabel(f.launchName) || 'Ukjent')}</span>
      <span><b>Synlighet</b>${visBadge(f)}</span>
      ${+f.rating ? `<span><b>Vurdering</b>${'★'.repeat(+f.rating)}</span>` : ''}${f.incident ? `<span><b>Hendelse</b>${esc(f.incident)}</span>` : ''}
      <span class="ls-notes"><b>Notat</b>${notes ? esc(notes.length > 160 ? notes.slice(0, 160) + '…' : notes) : '<i class="muted">Ingen notat ennå</i>'}</span>
      ${lesson ? `<span class="ls-notes"><b>Lærte</b>${esc(lesson.length > 160 ? lesson.slice(0, 160) + '…' : lesson)}</span>` : ''}
      <span class="ls-edit">${saved ? '<span class="saved" role="status">✓ Lagret</span>' : ''}<span class="btn sm">✎ Endre loggboka</span></span>
    </summary>${logbookCard(f, ask)}</details>${nextIncomplete(f)}`;
}
// Kom brukeren fra Turer med et loggbok-filter: lenke til neste tur i den lista
function nextIncomplete(f) {
  const ids = appState.flightsState?.ids, k = ids ? ids.indexOf(f.id) : -1;
  if (k < 0 || k >= ids.length - 1) return '';
  return `<p class="lognext"><a href="#/tur/${esc(ids[k + 1])}">Neste tur som mangler noe i loggboka →</a> <span class="muted small">${k + 1} av ${ids.length}</span></p>`;
}
function logbookCard(f, ask = false) {
  if (!isOwner(f)) {
    return `<section class="card"><h2>Loggbok</h2><p class="muted">Turen er delt av ${esc(f.sharedBy || f.pilot?.name || 'en annen pilot')} (${esc(VIS_TEXT[f.visibility] || f.visibility)}). Bare den som lastet den opp, kan endre eller slette den.</p>
      ${f.notes ? `<p>${esc(f.notes)}</p>` : ''}</section>`;
  }
  const manual = !f.track;
  const opt = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const sites = [['', 'Annet / ukjent'], ...SITE_IDS.map((id) => [id, siteName(id)])];
  const wl = [['', '–'], ...wings().filter((w) => w.active || w.id === f.wingId || ownOf(w) !== 'egen').map((w) => [w.id, `${w.name} (${w.category})`])];
  return `<section class="card"><div class="card-head"><h2>${ask ? 'Hvordan var turen?' : 'Loggbok'}</h2><span class="sp"></span>
      <span class="muted small">${ask ? 'Turen er lagret. Før vind, vurdering, notat og hva du lærte mens du husker det.' : ''}${f.updatedAt ? 'Sist endret ' + fmtDate(new Date(f.updatedAt).toISOString().slice(0, 10)) + ' ' + timeText(f.updatedAt) : ''}</span></div>
    <form class="fgrid" id="lb">
      <h3 class="wide fsec">Turen</h3>
      ${manual ? `
        <label>Dato<input type="date" name="date" required value="${esc(f.date)}"></label>
        <label>Starttid <span class="muted">(valgfri)</span><input type="time" name="startTime" value="${timeText(f.start)}"></label>
        <label>Flytid (t:mm)<input name="dur" required pattern="\\d{1,2}(:\\d{1,2})?" value="${durText(f.duration)}" title="F.eks. 1:25 eller 0:08"></label>
        <label>Antall starter<input type="number" name="starts" min="1" max="99" required value="${f.starts || 1}"></label>`
      : `<div class="wide ro">
          <span><b>Dato</b>${fmtDate(f.date)}</span><span><b>I lufta</b>${timeText(f.start)}–${f.start ? timeText(f.start + f.duration * 1000) : ''}</span>
          <span><b>Flytid</b>${fmtDur(f.duration)}</span><span><b>Starter</b>1</span>
          <span class="muted small">Dato, tid og flytid kommer fra sporet og kan ikke endres. Er sporet feil, slett turen og last opp på nytt, eller legg den inn manuelt.</span></div>`}
      <label>Gren<select name="category">${opt(Object.entries(CATS), f.category)}</select></label>
      <label>Hike &amp; fly<select name="hike">${opt([['', f.stats?.hike ? `Automatisk (${f.stats.hike.gain} m opp til fots)` : 'Automatisk fra sporet'], ['ja', 'Ja, gikk opp'], ['nei', 'Nei']], f.hike || '')}</select></label>
      <label>Vinge<select name="wingId">${opt(wl, f.wingId || '')}</select></label>
      <label>Startsted<select name="siteId">${opt(sites, f.siteId || '')}</select></label>
      <label>Landing<input name="landingName" value="${esc(f.landingName || '')}" placeholder="Hovedlanding"></label>
      <h3 class="wide fsec">Logg</h3>
      ${windFields(f)}
      <label>Vurdering<select name="rating">${[0, 1, 2, 3, 4, 5].map((r) => `<option value="${r}" ${r === +f.rating ? 'selected' : ''}>${r ? '★'.repeat(r) : '–'}</option>`).join('')}</select></label>
      <label>Synlighet<select name="visibility">${opt([['privat', 'Bare meg'], ['klubb', 'Klubben'], ['offentlig', 'Alle i Flylogg']], f.visibility)}</select></label>
      <label>Hendelse<select name="incident">${opt([['', 'Ingen'], ['Klapp', 'Klapp'], ['Reserve', 'Reserve'], ['Hard landing', 'Hard landing'], ['Annet', 'Annet']], f.incident || '')}</select></label>
      <label class="wide">Notat<textarea name="notes" rows="3">${esc(f.notes || '')}</textarea></label>
      <label class="wide">Lærte og gjør annerledes <span class="muted">(valgfritt, bare du ser det)</span><textarea name="lesson" rows="2" maxlength="2000" placeholder="Hva gikk bra, hva vil du øve på neste gang …">${esc(f.lesson || '')}</textarea></label>
      <div class="wide"><button class="btn primary">Lagre endringer</button> <span class="muted small" id="lbmsg" role="status"></span></div>
    </form></section>`;
}
// ---------- Samme vei: forslag til turer å sammenligne med ----------
// Turene på samme rute eller samme vei som turen (dine egne, de andre har delt med deg og klubbturene for den som ser
// dem), de likeste først. Svaret huskes for turen, så siden kan tegnes på nytt uten å spørre igjen.
const SIM_SHOW = 6, SIM_TOP = 3, simCache = new Map();
async function similarCard(f, an, key) {
  let r = simCache.get(key);
  if (!r) {
    const all = (await Store.allFlights()).filter((x) => x.track && !x.ext);
    r = await routeCandidates(lineOfAnalysis(an), f, all, an.points.slice(an.takeoffIdx, an.landingIdx + 1));
    simCache.set(key, r);
    if (simCache.size > 8) simCache.delete(simCache.keys().next().value);
  }
  const box = $('#simroute');
  if (!box || !r) return;
  // Turen selv står først i sammenligningen: i t= når den er i Flylogg, ellers i x=
  const self = f.ext ? { x: [String(f.id).slice(2)], t: [] } : { t: [f.id], x: [] };
  const href = (items) => '#/sammenlign?' + new URLSearchParams([['t', [...self.t, ...items.filter((i) => i.f).map((i) => i.f.id)].join(',')],
    ['x', [...self.x, ...items.filter((i) => i.x).map((i) => String(i.x.trip))].join(',')], ['sted', '']].filter(([k, v]) => v || k === 'sted'));
  const list = [...r.log, ...r.ext.filter((i) => TRIP.test(String(i.x.trip)))].sort((a, b) => a.hit.score - b.hit.score);
  if (!list.length) {
    box.innerHTML = `<h2>Samme vei</h2><p class="muted">${esc(r.none || 'Ingen andre turer med spor fulgte samme vei som denne.')}</p>${r.w ? `<p class="muted small">${RULE(r.w)}</p>` : ''}`;
    return;
  }
  const row = (i) => `<tr><td data-m="a"><b>${i.f ? esc(who(i.f)) : esc((i.x.pilot || 'Klubbpilot') + ' · ')}</b>${fmtDate(i.f ? i.f.date : i.x.date)}
      <div class="muted small">${i.f ? logFacts(i.f, i.hit, f.siteId) : extFacts(i.x, i.hit)}</div></td>
    <td data-m="end" class="r nowrap"><a class="btn sm" href="${esc(href([i]))}">Sammenlign</a></td></tr>`;
  box.innerHTML = `<div class="card-head flushhead"><h2>Samme vei</h2><span class="sp"></span>
      <a class="btn sm primary" id="simtop" href="${esc(href(list.slice(0, SIM_TOP)))}">Sammenlign med de ${Math.min(SIM_TOP, list.length)} likeste</a></div>
    <table class="tbl rows simtbl"><tbody>${list.slice(0, SIM_SHOW).map(row).join('')}</tbody></table>
    ${list.length > SIM_SHOW ? `<p class="muted small">${SIM_SHOW} av ${list.length}. Alle står under «Velg turer» i Sammenlign.</p>` : ''}
    <p class="muted small">${RULE(r.w)}</p>`;
}

function bindCommon(f, tr) {
  // Vingen fra kilden lenker til modellen i vingeregisteret når teksten kan kobles
  if (f.ext && f.gliderInFile) matchGliders([f.gliderInFile]).then((m) => { const el = $('#xwing'), id = m.get(f.gliderInFile); if (el && id) el.innerHTML = wingLink(esc(f.gliderInFile), id, { pilot: f.pilotId }); });
  const lb = $('#lb');
  if (lb) lb.onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    if (!f.track) {
      const sec = parseDur(d.dur);
      if (sec == null) { $('#lbmsg').textContent = 'Skriv flytid som t:mm, f.eks. 1:25.'; return; }
      // Starttiden vises og føres i norsk tid, uansett hvilken tidssone nettleseren står i. Uendret dato og klokkeslett
      // beholder tidspunktet som det var (også sekundene). Sammenlignes før datoen på turen endres.
      const sameTime = f.start && d.date === f.date && d.startTime === timeText(f.start);
      f.date = d.date; f.duration = sec; f.starts = Math.max(1, +d.starts || 1);
      f.start = sameTime ? f.start : d.startTime ? CsvLog.osloTime(d.date, d.startTime) : null;
    }
    const before = { siteId: f.siteId };
    ['category', 'wingId', 'siteId', 'wind', 'visibility', 'incident', 'notes', 'hike'].forEach((k) => { f[k] = d[k]; });
    f.lesson = String(d.lesson || '').slice(0, 2000);
    Object.assign(f, readWind(d));
    f.landingName = d.landingName || 'Hovedlanding';
    f.launchName = f.siteId && siteMain(f.siteId) ? siteMain(f.siteId).name : (f.launchName || 'Annet');
    f.rating = +d.rating; f.updatedAt = Date.now();
    const hadSite = !!before.siteId;
    try { await Store.putFlight(f); } catch (err) {
      if (!err.deleted) { $('#lbmsg').textContent = 'Ble ikke lagret: ' + err.message; return; }
      // Slettet i en annen fane eller på en annen enhet: utkastet står i skjemaet, og piloten velger selv om det skal bli en ny tur
      const m = $('#lbmsg');
      m.textContent = `Turen er slettet et annet sted${f.track ? ', også sporet' : ''}, så endringene er ikke lagret. `;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.id = 'lbnew';
      b.textContent = f.track ? 'Lagre loggboka som en ny tur uten spor' : 'Lagre som en ny tur';
      b.onclick = async () => {
        const { own, rev, sharedBy, capped, ...rest } = f;
        const copy = { ...rest, id: Store.uid(), track: null, stats: f.track ? null : f.stats, createdAt: Date.now(), updatedAt: Date.now() };
        try { await Store.putFlight(copy); toast('Lagret som en ny tur'); location.hash = '#/tur/' + copy.id; } catch (e2) { m.textContent = 'Ble ikke lagret: ' + e2.message; }
      };
      m.append(b);
      return;
    }
    // Startsted valgt på en tur fra kilden: gjelder alle turene uten startsted fra samme startsted der
    const fsid = f.extRef?.startId;
    if (!hadSite && f.siteId && fsid) {
      const prefs = Store.LS.get('prefs', {});
      Store.LS.set('prefs', { ...prefs, extSites: { ...(prefs.extSites || {}), [fsid]: f.siteId } });
      const same = (await Store.allFlights()).filter((o) => o.id !== f.id && isMine(o) && !o.siteId && String(o.extRef?.startId) === String(fsid));
      for (const o of same) { o.siteId = f.siteId; o.launchName = f.launchName; await Store.putFlight(o); }
      toast(same.length ? `Lagret. ${same.length} andre turer fra samme startsted på ${EXT_NAME} fikk det også.` : 'Endringene er lagret');
    } else toast('Endringene er lagret');
    savedFlight = f.id;
    route(); // tegn siden på nytt med de nye tallene
  };
  const del = $('#del');
  // Turer fra kilden: det eieren har hentet derfra (klubbturene), slettes ikke med turen i loggen din
  const delAsk = f.extRef?.tripId && !Store.me?.owner ? 'Slette turen fra loggen din? Har eieren hentet turen fra kilden, ligger den kopien fortsatt i klubbturene.' : 'Slette turen?';
  if (del) del.onclick = async () => {
    if (!confirm(delAsk)) return;
    try { await Store.deleteFlight(f.id); location.hash = '#/turer'; } catch (e) {
      toast(e.status === 409 ? 'Turen er endret et annet sted. Last siden på nytt og se over turen før du sletter.' : 'Turen ble ikke slettet: ' + e.message);
    }
  };
  const dl = $('#dl'); if (dl) dl.onclick = () => download(tr.name, Parsers.encode(tr.text, tr.enc), 'application/octet-stream');
  const eb = $('#editbtn'), top = $('#logtop');
  if (eb && lb) eb.onclick = () => { if (top) top.open = true; lb.scrollIntoView({ behavior: 'smooth', block: 'center' }); lb.querySelector('input, select').focus({ preventScroll: true }); };
}

export { extFlight, compass, windFields, readWind, signed, pageFlight, ready3d, aglSpan, kmh, groundState, liveOthersHtml, firstIdxAt, COMP_COLORS, breathe, EXT_BATCH, mapPool, LITE3D, atTime, parseDur };
