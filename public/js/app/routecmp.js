// Flylogg: turer på samme rute eller samme vei som en tur (js/routes.js), til Sammenlign turer og kortet på tursiden.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import { fmtClock, fmtDate, fmtDur, num, esc } from './base.js';
import { flightKm, isMine } from './common.js';
import { siteName, startLabel } from './sites.js';

const TRIP = /^\d{1,9}$/;
const kmOf = (m) => (m < 1000 ? num(Math.round(m / 10) * 10) + ' m' : num(m / 1000, 1) + ' km');
const KIND = { same: 'samme rute', shorter: 'landet tidligere', longer: 'fløy lenger' };

/** Ruta til turen som vises, fra analysen av sporet (samme form som stats: avgang, termikk med minst 30 m, landing). */
function lineOfAnalysis(an) {
  if (!an || !an.takeoff || !an.landing) return null;
  return Routes.line({ to: [an.takeoff.lat, an.takeoff.lon], th: (an.thermals || []).filter((t) => t.gain >= 30).map((t) => [t.lat, t.lon]), ld: [an.landing.lat, an.landing.lon] });
}

/**
 * Turene på samme rute eller samme vei som line (ruta til turen base): { log: [{ f, hit }], ext: [{ x, hit }] }, de
 * likeste først. log er turer i Flylogg med spor (all), ext er klubbturene for den som ser dem. Klubbturene som alt er
 * i Flylogg (samme tur hos kilden, eller samme dag med avgang og landing på samme sted), og turen selv, er ikke med.
 */
async function routeCandidates(line, base, all) {
  const b = Routes.base(line);
  if (!b) return null;
  const log = [];
  for (const f of all) {
    if (f.id === base.id) continue;
    const hit = Routes.similar(b, Routes.line(f.stats));
    if (hit) log.push({ f, hit });
  }
  log.sort((x, y) => x.hit.score - y.hit.score);
  let ext = [];
  try { ext = (await Store.ext.routeFlights(Routes.encode(b.pts))).flights || []; } catch { /* ingen klubbturer */ }
  const refs = new Set([...all, base].map((f) => String(f.extRef?.tripId || '')).filter(Boolean));
  if (base.ext && TRIP.test(String(base.id).slice(2))) refs.add(String(base.id).slice(2));
  const near = (p, q, m) => Array.isArray(p) && Array.isArray(q) && Routes.dist({ lat: p[0], lon: p[1] }, { lat: q[0], lon: q[1] }) <= m;
  const baseTo = [b.pts[0].lat, b.pts[0].lon], baseLd = [b.pts[b.pts.length - 1].lat, b.pts[b.pts.length - 1].lon];
  // Samme tur: samme dag og avgang innen 300 m, og klokka innen et kvarter når begge har den (ellers landing innen 500 m).
  // Landingen kan være ulik, fordi sporet hos kilden kan være kuttet.
  const mins = (hm) => (/^\d{1,2}:\d{2}/.test(hm || '') ? +hm.slice(0, hm.indexOf(':')) * 60 + +hm.slice(hm.indexOf(':') + 1, hm.indexOf(':') + 3) : null);
  const sameTrip = (f, to, ld, x) => {
    if (f.date !== x.date || !near(to, x.to, 300)) return false;
    const a = f.start ? mins(fmtClock(f.start)) : null, c = mins(x.time);
    return a != null && c != null ? Math.abs(a - c) <= 15 : near(ld, x.ld, 500);
  };
  const sameAs = (x) => sameTrip(base, baseTo, baseLd, x) || log.some(({ f }) => sameTrip(f, f.stats?.to, f.stats?.ld, x));
  ext = ext.filter((x) => TRIP.test(String(x.trip)) && !refs.has(String(x.trip)) && !sameAs(x))
    .map((x) => ({ x, hit: { kind: x.kind || 'same', late: !!x.late, d: x.d, reach: x.reach ?? 1, score: x.score ?? 0 } }));
  return { log, ext, lim: b.lim };
}

const who = (f) => (isMine(f) ? '' : (f.pilot?.name || 'Ukjent pilot') + ' · ');
const facts = (dur, kmv, extra = '') => `${dur ? fmtDur(dur) : ''}${kmv ? ' · ' + num(kmv, 1) + ' km' : ''}${extra}`;
/** Teksten etter turen: hvor lang, startstedet når det er et annet, om den gikk hele veien, og avviket. */
const routeNote = (hit) => ` · ${hit.late ? 'startet lenger ute, ' : ''}${KIND[hit.kind] || KIND.same}${hit.kind !== 'same' && hit.reach < 1 ? ` (${num(hit.reach * 100)} % av ruta)` : ''} · avvik ${kmOf(hit.d)}`;
const logFacts = (f, hit, baseSite) => facts(f.duration, flightKm(f), (f.siteId && f.siteId !== baseSite ? ' · ' + esc(siteName(f.siteId)) : '') + routeNote(hit));
const extFacts = (x, hit) => facts(x.dur, x.km, (x.takeoff ? ' · ' + esc(startLabel(x.takeoff) || x.takeoff) : '') + routeNote(hit));
const RULE = (lim) => `Samme rute: avgang, termikkene og landing følger hverandre innen ${kmOf(lim)} (en firedel av hvor langt turen gikk, og minst ${kmOf(Routes.MIN_M)}). Samme vei: turene følger hverandre i samme retning innen en korridor på halvparten av lengden (minst 2 km) i minst 3 km, også når den ene landet tidligere, fløy lenger eller startet lenger ute. Turer motsatt vei er ikke med, og startstedet kan være et annet.`;

export { TRIP, kmOf, lineOfAnalysis, routeCandidates, who, facts, logFacts, extFacts, RULE, fmtDate };
