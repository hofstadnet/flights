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

// Så mange av dine egne og delte turer som ligner mest etter analysen, kontrolleres mot sporene sine (ett oppslag hver)
const LOG_CHECK = 12;

/** Punktene i sporet til en tur i Flylogg ({ lat, lon }), eller null når sporet ikke kan leses. */
async function trackOf(id) {
  try { const t = await Store.getTrack(id); return t ? Parsers.parse(t.name, t.text).points : null; } catch { return null; }
}

/**
 * Turene på samme rute eller samme vei som turen base: { log: [{ f, hit }], ext: [{ x, hit }], w, none } , de likeste
 * først. line er ruta fra analysen (til det første, grove utvalget), points er sporet til turen. log er turer i Flylogg
 * med spor (all), ext er klubbturene for den som ser dem. Alle er kontrollert mot de ekte sporene (Routes.check), så
 * turer som gikk langs en annen rygg, ikke kommer med. Klubbturene som alt er i Flylogg (samme tur hos kilden, eller
 * samme dag med avgang og landing på samme sted), og turen selv, er ikke med. none: grunnen når ingen kunne finnes.
 */
async function routeCandidates(line, base, all, points) {
  const b = Routes.base(line), bp = Routes.prep(Routes.trim(points || [], base.stats));
  if (!b) return null;
  if (!bp) return { log: [], ext: [], w: 0, none: 'Sporet til turen kunne ikke leses, så ingen andre turer kan sammenlignes med det.' };
  const rough = [];
  for (const f of all) {
    if (f.id === base.id) continue;
    const hit = Routes.similar(b, Routes.line(f.stats));
    if (hit) rough.push({ f, hit });
  }
  rough.sort((x, y) => x.hit.score - y.hit.score);
  const [tracks, extR] = await Promise.all([
    Promise.all(rough.slice(0, LOG_CHECK).map(({ f }) => trackOf(f.id))),
    Store.ext.routeFlights(Routes.encode(b.pts), Routes.encode(bp.pts, Routes.MAX_POINTS), Math.round(bp.ext)).catch(() => ({ flights: [] })),
  ]);
  const log = [];
  rough.slice(0, LOG_CHECK).forEach(({ f }, i) => { const hit = tracks[i] && Routes.check(bp, tracks[i], f.stats); if (hit) log.push({ f, hit }); });
  log.sort((x, y) => x.hit.score - y.hit.score);
  let ext = extR.flights || [];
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
  return { log, ext, w: bp.w, local: bp.local };
}

const who = (f) => (isMine(f) ? 'Meg' : f.pilot?.name || 'Ukjent pilot') + ' · ';
const facts = (dur, kmv, extra = '') => `${dur ? fmtDur(dur) : ''}${kmv ? ' · ' + num(kmv, 1) + ' km' : ''}${extra}`;
/** Teksten etter turen: hvor lang, startstedet når det er et annet, om den gikk hele veien, og avviket. */
const routeNote = (hit) => ` · ${hit.late ? 'startet lenger ute, ' : ''}${KIND[hit.kind] || KIND.same}${hit.kind !== 'same' && hit.reach < 1 ? ` (${num(hit.reach * 100)} % av ruta)` : ''} · avvik ${kmOf(hit.d)}`;
const logFacts = (f, hit, baseSite) => facts(f.duration, flightKm(f), (f.siteId && f.siteId !== baseSite ? ' · ' + esc(siteName(f.siteId)) : '') + routeNote(hit));
const extFacts = (x, hit) => facts(x.dur, x.km, (x.takeoff ? ' · ' + esc(startLabel(x.takeoff) || x.takeoff) : '') + routeNote(hit));
const RULE = (w) => `Sporene er sammenlignet: utenom sirklingen ved start og landing må turen ligge innen ${kmOf(w)} fra sporet ditt (en tidel av hvor langt turen gikk, mellom 700 m og 1,5 km) på minst 85 % av strekningen, i samme retning. Den kan ha landet tidligere (etter minst 30 % av ruta og 3 km), fløyet lenger eller startet lenger ute. Turer motsatt vei eller langs en annen rygg er ikke med, og startstedet kan være et annet. Avviket er snittet langs strekningen.`;

export { TRIP, kmOf, lineOfAnalysis, routeCandidates, trackOf, who, facts, logFacts, extFacts, RULE, fmtDate };
