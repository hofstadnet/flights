// Flylogg: import av sporfiler og lagring av nye turer.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { fmtClock, fmtDate, fmtDur, num, view } from './base.js';
import { LANDINGS, LAUNCHES, loadSites, nearest, siteMain } from './sites.js';
import { ensureWing, matchWing } from './wings.js';
import { APP_NAME } from './links.js';
import { defaultVis, isMine, isOwner, osloDate } from './common.js';

// ---------- Import ----------
// Opplysninger fra nettjenester per fil (relPath): notater, vinge og startsted fra kilden
const EXT = new Map();
const fromWeb = (path) => /^(app|ext)\//.test(path || '');
function hashText(t) { let h = 2166136261; for (let i = 0; i < t.length; i += 7) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }

function analyzeTrack(track, siteEle) {
  const first = track.points.find((p) => p.baro != null);
  const opts = {};
  if (first && siteEle != null) { opts.altSource = 'baro'; opts.baroOffset = siteEle - first.baro; }
  return { an: Analysis.analyze(track, opts), opts };
}

// Pilotnavnet i fila avgjør om turen er min. Uten navn antas den å være min.
function isMeName(n) {
  if (!n) return true;
  const me = (Store.LS.get('session', {}).fullName || Store.LS.get('session', {}).name || '').toLowerCase();
  return !!me && n.toLowerCase().includes(me.split(' ')[0]);
}

// Hint fra filnavn og mappe. Mange piloter navngir filene selv: «2021-01-30_11-44 - Hinnstein (Supair Taska).igc»,
// og legger andres spor i egne mapper: «2021-05-24 - XC Heia/… - Ola (Vinge X).igc».
const JUNK = /^(nkn|nil|null|default|paraglider|glider|unknown|none|ukjent|-+)?$/i;
const clean = (v) => { const t = String(v ?? '').trim(); return t && !JUNK.test(t) ? t : null; };
const LEAD = /^(\d{4}-\d{2}-\d{2}[_-]\d{2}-\d{2}(-\d{2})?|\d{12}|\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2}-[A-Z]{3}-[A-Z0-9]+-\d{2})\s*(-\s*)?/;
// Et filnavn er bare et startstedsnavn når det har et ord som ligner et stedsnavn. Dato, klokkeslett, løpenummer,
// instrumentkoder («XCT-ABC-01») og ord som «test» og «track» er ikke steder.
const DATEISH = /(^|[\s_.-])(\d{4}[-_.]?\d{2}[-_.]?\d{2}|\d{1,2}[._-]\d{1,2}[._-]\d{2,4})(?=$|[\s_.T-])/g;
const NOT_PLACE = /^(test|track|tracklog|spor|flight|flytur|tur|log|logg|igc|gpx|kml|xct|xctrack|flyskyhy|seeyou|navigator|flymaster|syride|skytraxx|oudie|naviter|vario|gps|garmin|untitled|uten|navn|ny|new|copy|kopi|export|eksport|file|fil|pg|hg|spg|xc)$/i;
function placeHint(v) {
  const t = String(v ?? '').replace(/_+/g, ' ').replace(DATEISH, ' ').replace(/(^|\s)\d{1,2}[-_.:h]\d{2}([-_.:]\d{2})?(?=$|\s)/g, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s.:-]+|[\s.:-]+$/g, '').trim();
  const words = t.split(/[\s.-]+/).filter((w) => /^\p{L}{2,}$/u.test(w) && !NOT_PLACE.test(w) && !/^\p{Lu}{2,3}$/u.test(w));
  return words.length ? t : null;
}
// Eldre importer kunne gi egne startsteder navn etter filnavnet («2025-05-20-test2»), og steder uten treff i
// stedsnavnene fikk koordinatene som navn («Startsted 61,700, 8,900»). De får navnet til et kjent startsted innen 400 m,
// et startsted fra appen eller nærmeste stedsnavn, og turene derfra får det nye navnet. Steder med koordinater
// som navn prøves igjen høyst én gang i uka (named). Navn brukeren har gitt selv, røres ikke.
const COORD_NAME = /^Startsted -?\d+[.,]\d+, -?\d+[.,]\d+$/;
const RETRY_NAME = 7 * 864e5;
async function cleanFileSiteNames() {
  const own = Store.LS.get('sites', []), now0 = Date.now();
  // Bare steder som fortsatt heter det filnavnet ga (hint), eller koordinatene. Et navn brukeren har skrevet selv, er ulikt begge.
  const fromFile = (x) => x.source === 'filnavn' && x.siteName === x.hint && !placeHint(x.siteName);
  const fromCoords = (x) => x.source === 'koordinater' && COORD_NAME.test(x.siteName || '') && !(now0 - (x.named || 0) < RETRY_NAME);
  const bad = own.filter((x) => x.custom && (fromFile(x) || fromCoords(x))).slice(0, 30);
  if (!bad.length) return 0;
  const known = LAUNCHES.filter((l) => !l.custom && Number.isFinite(l.lat) && Number.isFinite(l.lon));
  const near = (x) => known.map((l) => [l, SiteLookup.dist(x, l)]).filter(([, d]) => d <= 400).sort((a, b) => a[1] - b[1])[0]?.[0];
  const renamed = new Map(), tried = new Set();
  for (const x of bad) {
    if (!Number.isFinite(x.lat)) continue;
    const k = near(x);
    const pg = k ? null : (await SiteLookup.appSites([x], 400))[0];
    const pn = k || pg ? null : await SiteLookup.placeName(x);
    const name = k ? k.siteName : pg ? pg.name : pn ? pn.name : null;
    if (name) renamed.set(x.site, { siteName: name, source: k ? 'nærmeste startsted' : pg ? APP_NAME : pn.source, sourceKind: pn?.kind || null });
    else if (fromFile(x)) renamed.set(x.site, { siteName: `Startsted ${num(x.lat, 3)}, ${num(x.lon, 3)}`, source: 'koordinater', named: now0 });
    else tried.add(x.site);
  }
  const now = Store.LS.get('sites', []); // les på nytt: listen kan ha endret seg imens
  for (const x of now) {
    if (renamed.has(x.site) && (fromFile(x) || (x.source === 'koordinater' && COORD_NAME.test(x.siteName || '')))) Object.assign(x, renamed.get(x.site));
    else if (tried.has(x.site)) x.named = now0;
  }
  Store.LS.set('sites', now); loadSites();
  // Turene får bare et nytt navn når stedet fikk et ekte navn, ikke bare koordinatene på nytt
  const real = new Set([...renamed].filter(([, v]) => v.source !== 'koordinater').map(([k]) => k));
  for (const f of (await Store.allFlights()).filter((f) => renamed.has(f.siteId))) { f.launchName = renamed.get(f.siteId).siteName; await Store.putFlight(f); }
  return real.size;
}
function fileHints(relPath) {
  const parts = String(relPath || '').split('/');
  const file = parts.pop();
  const stem = file.replace(/\.[^.]+$/, '');
  let gear = clean((stem.match(/\(([^)]+)\)\s*$/) || [])[1]);
  if (gear && /landing|tandem|test|øving|kurs/i.test(gear)) gear = null; // en merknad, ikke utstyr
  const rest = stem.replace(/\([^)]*\)\s*$/, '').trim().replace(/\s*-$/, '').replace(LEAD, '').trim();
  const segs = rest.split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean);
  const inSub = parts.length > 0;
  const top = parts[0] || '';
  const h = { gear, site: null, pilot: null, folderGear: null, lent: /lån/i.test(top), spg: /speed\s*fl|\bspg\b/i.test(stem) };
  // I undermapper er siste ledd pilotens navn (ett eller to ord med stor forbokstav)
  if (inSub && segs.length && /^\p{Lu}[\p{L}.]*( \p{Lu}[\p{L}.]*)?$/u.test(segs[segs.length - 1])) h.pilot = segs.pop();
  if (!inSub && segs.length) h.site = placeHint(segs.join(' - ').replace(/\s+(speed\s*fly\w*\s*)?\d*$/i, '').trim());
  // En mappe som heter som en vinge («Ozone Zeolite 2») sier hvilken vinge turen er fløyet med
  if (inSub && !/^\d/.test(top) && !h.lent) h.folderGear = top;
  return h;
}
const mergeHints = (list) => list.reduce((a, b) => {
  for (const k of Object.keys(b)) if (a[k] == null || a[k] === false) a[k] = b[k];
  return a;
}, {});
const shareName = (a, b) => { const t = (x) => String(x || '').toLowerCase().split(/[\s.]+/).filter((w) => w.length > 1); const A = t(a); return t(b).some((w) => A.includes(w)); };

// Turer for andre piloter (tandempassasjer, en venns spor) starter som «Bare meg»: piloten har ikke sagt ja til å dele
const ownTrip = (hints, pilotName) => !!(fromWeb(hints.relPath) || isMeName(pilotName));
async function buildCandidate(name, text, fromZip, hints = {}, parsed = null) {
  const track = parsed || Parsers.parse(name, text);
  if (track.points.length < 10) throw new Error('For få punkter i sporet');
  let { an } = analyzeTrack(track);
  const launch = nearest(LAUNCHES, an.takeoff, 1500);
  let opts = {};
  if (launch && launch.ele != null && an.hasBaro) ({ an, opts } = analyzeTrack(track, launch.ele));
  const landing = nearest(LANDINGS, an.landing, 800);
  // Vinge: fila først, så mappenavn, så parentes i filnavnet. «NKN», «Default» o.l. regnes som tomt.
  const extGlider = EXT.get(hints.relPath)?.glider || null;
  const glider = extGlider || clean(track.meta.glider) || hints.folderGear || hints.gear || null;
  const wing = extGlider ? ensureWing(extGlider, hints.spg ? 'SPG' : null, track.meta.date) : matchWing(glider);
  // Pilot: navnet i filnavnet vinner hvis det ikke ligner på navnet i fila (lånt instrument, «NIL» osv.)
  let pilotName = clean(track.meta.pilot);
  if (hints.pilot && (!pilotName || !shareName(pilotName, hints.pilot))) pilotName = hints.pilot;
  hints.ownAccount = fromWeb(hints.relPath);
  const ext = EXT.get(hints.relPath) || null;
  const start = an.takeoff.t || track.meta.startTime || null;
  let cat = wing ? wing.category : 'PG';
  if (hints.spg || (!wing && an.duration && an.duration < 900 && an.avgSpeed > 11)) cat = 'SPG';
  if (EXT.get(hints.relPath)?.cat) cat = EXT.get(hints.relPath).cat; // klassen fra kilden er fasit
  return {
    sel: true, name, relPath: hints.relPath || name, fromZip, format: track.format, text, meta: track.meta, an, opts, hints, glider,
    gliderFrom: extGlider || clean(track.meta.glider) ? 'fil' : hints.folderGear ? 'mappe' : hints.gear ? 'filnavn' : null,
    f: {
      id: Store.uid(),
      // Datoen er dagen i norsk tid da turen startet, ikke datoen i UTC fra fila (en tur 00:30 om sommeren er 22:30 UTC dagen før)
      date: start ? osloDate(start) : track.meta.date || osloDate(),
      start, category: cat, wingId: wing ? wing.id : '', gliderInFile: glider,
      pilot: { name: pilotName, me: hints.ownAccount || isMeName(pilotName), inFile: clean(track.meta.pilot) },
      siteId: launch ? launch.site : (ext?.siteId || ''), launchName: launch ? launch.name : ext?.siteId ? siteMain(ext.siteId).name : (hints.site || 'Ukjent startsted'),
      landingName: landing ? `${landing.siteName}: ${landing.name}` : (an.straight < 1500 ? 'Toplanding / nær start' : 'Utelanding'),
      landingSite: landing ? landing.site : null,
      landingPos: { lat: an.landing.lat, lon: an.landing.lon },
      duration: an.duration, starts: 1,
      track: { file: name, path: hints.relPath || null, format: track.format, device: track.meta.device || null, signed: !!track.meta.signed, hash: hashText(text), points: track.points.length, approxTime: !!track.meta.approxTime },
      altSource: opts.altSource || 'gps', baroOffset: opts.baroOffset || 0,
      stats: summarize(an),
      notes: ext?.notes || (hints.lent && !isMeName(pilotName) ? 'Fløyet med utlånt vinge.' : ''), rating: 0, wind: '', visibility: ownTrip(hints, pilotName) ? defaultVis() : 'privat', createdAt: Date.now(),
      ...(ext?.extRef ? { extRef: ext.extRef } : {}),
    },
  };
}

// Tall som serveren ikke lagret (capped, src/trackcheck.js)
const CAPPED = { duration: 'flytida', starts: 'antall starter', 'stats.score': 'XC-poengene', 'stats.trackLength': 'sporlengden', 'stats.straight': 'avstanden fra start til landing',
  'stats.maxDist': 'største avstand fra start', 'stats.glideKm': 'glidedistansen', 'stats.maxAlt': 'makshøyden', 'stats.takeoffAlt': 'starthøyden', 'stats.landingAlt': 'landingshøyden' };
// Nøkkeltallene som lagres på turen (public/js/summary.js)
const { summarize, STATS_VERSION } = window.Summary;
// Turer lagret med en eldre analyse regnes om når statistikken åpnes
async function ensureStats(list) {
  const todo = list.filter((f) => f.track && !(f.stats && f.stats.v === STATS_VERSION));
  let k = 0, t = 0;
  for (const f of todo) {
    if (todo.length > 10 && performance.now() - t > 150) { view.innerHTML = `<section class="card progress"><div class="prog-head"><b>Regner om turene med ny analyse</b><span class="muted">${k} av ${todo.length}</span></div><div class="pbar"><i style="width:${(k / todo.length) * 100}%"></i></div></section>`; await new Promise((r) => setTimeout(r)); t = performance.now(); }
    k++;
    const tr = await Store.getTrack(f.id); if (!tr) continue;
    try { f.stats = summarize(Analysis.analyze(Parsers.parse(tr.name, tr.text), { altSource: f.altSource, baroOffset: f.baroOffset })); await Store.putFlight(f); } catch (e) { console.error(e); }
  }
  return list;
}

// En egen tur uten spor som et nytt spor hører til: samme dag, én start, og starttid innen en halvtime. Uten
// starttid må flytida være omtrent den samme, og det må være den eneste slike turen den dagen. Turer som allerede
// har fått et spor i samme import (taken), hoppes over.
function manualMatch(existing, f, taken = new Set()) {
  if (!f.start) return null;
  const near = existing.filter((o) => !o.track && !o.ext && isOwner(o) && isMine(o) && o.date === f.date && (o.starts || 1) === 1 && !taken.has(o.id));
  const gap = (o) => Math.abs(o.start - f.start);
  const byTime = near.filter((o) => o.start && gap(o) <= 30 * 60000).sort((a, b) => gap(a) - gap(b));
  if (byTime.length) return byTime[0];
  const byDur = near.filter((o) => !o.start && o.duration && f.duration && Math.abs(o.duration - f.duration) <= Math.max(600, f.duration * 0.25));
  return byDur.length === 1 ? byDur[0] : null;
}
const attachNote = (o) => `Legges til turen du førte uten spor, ${fmtDate(o.date)}${o.start ? ' kl. ' + fmtClock(o.start) : ''} (${fmtDur(o.duration)})`;

// Synligheten turen lagres med. Samme regel i gjennomgangen og ved lagring, så det som vises, er det som lagres.
// En tur som får et nytt spor, beholder sin synlighet. Bare et valg piloten har gjort i gjennomgangen (visSet: på raden
// eller i fellesvalget øverst), endrer den, så en automatisk import (bokmerket) aldri gjør en tur synlig for flere enn før.
function savedVis(c) {
  if (!c.replaces) return c.f.visibility;
  return (c.visSet && c.f.visibility) || c.replaces.visibility || c.f.visibility;
}

async function saveCandidate(c) {
  // Vario-fil som erstatter et spor fra appen: behold turens id, synlighet, notater og koblingen til appen
  if (c.replaces) {
    const o = c.replaces;
    c.f = { ...c.f, id: o.id, visibility: savedVis(c), notes: o.notes || c.f.notes, lesson: o.lesson || c.f.lesson, rating: o.rating ?? c.f.rating, incident: o.incident ?? c.f.incident,
      wingId: c.f.wingId || o.wingId, appRef: o.appRef || c.f.appRef, extRef: o.extRef || c.f.extRef, replacedTrack: o.track ? { file: o.track.file, path: o.track.path } : null,
      wind: o.wind || c.f.wind, windFrom: o.windFrom ?? c.f.windFrom ?? null, windMs: o.windMs ?? c.f.windMs ?? null, hike: o.hike || c.f.hike, createdAt: o.createdAt || c.f.createdAt,
      ...(o.csvSite ? { csvSite: o.csvSite, ...(Number.isFinite(o.csvMin) ? { csvMin: o.csvMin } : {}) } : {}) };
    // Turen var ført for hånd: gren og vinge er pilotens valg. Startstedet fra sporet vinner, ellers det som var ført.
    if (c.replaces === c.attach) {
      Object.assign(c.f, { category: o.category || c.f.category, wingId: o.wingId || c.f.wingId, updatedAt: Date.now() });
      if (!c.f.siteId && o.siteId) Object.assign(c.f, { siteId: o.siteId, launchName: o.launchName });
    }
  }
  // Sporet lagres som en ny versjon ved siden av det turen har, og turen peker på den (track.v) først når turen er lagret.
  // Feiler lagringen av turen, har turen fortsatt sitt gamle spor og sine gamle tall (src/trackkey.js).
  const v = Store.uid();
  await Store.putTrack({ id: c.f.id, v, name: c.name, text: c.text, ...(c.enc === 'latin1' ? { enc: 'latin1' } : {}) });
  c.f = { ...c.f, track: { ...c.f.track, v } };
  try { await Store.putFlight(c.f); } catch (e) {
    // Turen fantes fra før (for eksempel lagret fra en annen fane): sporet som ble sendt først, ryddes bort
    if (e.duplicate && !c.replaces) await Store.deleteFlight(c.f.id).catch(() => {});
    throw e;
  }
}

export { EXT, fromWeb, clean, placeHint, cleanFileSiteNames, fileHints, mergeHints, buildCandidate, CAPPED, summarize, ensureStats, manualMatch, attachNote, savedVis, saveCandidate };
