// Tallene på en egen tur kommer fra nettleseren, som analyserer sporet (public/js/analysis.js og summary.js).
// Serveren stoler ikke blindt på dem: den leser punktene i sporet selv og setter grenser for tallene som andre ser
// og som summeres på pilotlista (varighet, XC-distanse og -poeng, sporlengde og høyde).
//
// Grensene er satt så en ekte tur aldri treffes:
//   - Faste grenser for alle turer (24 timer, 1000 km, 10 000 m).
//   - Med spor: XC-distansen er høyst to ganger lengden av sporet (fri flyging er aldri lengre enn sporet, og en
//     trekant er høyst dobbelt så lang som veien gjennom vendepunktene), og sporlengden og største avstand fra start er
//     høyst lengden av sporet.
// Et tall utenfor grensene lagres ikke (null), og navnet på det står i turens «capped», så eieren kan se det.
// Turen lagres alltid. Varigheten kan eieren rette selv (sporet kan være slått på etter start), så den sjekkes bare mot
// den faste grensen.

const R = 6371008.8, rad = (d) => (d * Math.PI) / 180;
function dist(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
const okPos = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0);

// Elementene med navnet tag, i rekkefølge: { attrs, inner, all }. Leser teksten én gang, så tiden vokser i takt med
// størrelsen også når fila mangler sluttmerker.
export function* elements(text, tag) {
  const open = new RegExp(`<${tag}\\b([^<>]*)>`, 'g'), end = `</${tag}>`;
  let m, closed = true;
  while ((m = open.exec(text))) {
    if (m[1].endsWith('/')) { yield { attrs: m[1].slice(0, -1), inner: '', all: m[0] }; continue; }
    if (!closed) continue;
    const i = text.indexOf(end, open.lastIndex);
    if (i < 0) { closed = false; continue; }
    const inner = text.slice(open.lastIndex, i);
    yield { attrs: m[1], inner, all: m[0] + inner + end };
    open.lastIndex = i + end.length;
  }
}

// Punktene i et IGC-, KML- eller GPX-spor: [{ t (ms eller null), lat, lon }]. Bare det som trengs for grensene, uten
// XML-tolker (finnes ikke i Workeren). Samme regler som public/js/parsers.js for hvilke punkter som er med.
export function trackPoints(name, text) {
  const ext = String(name || '').toLowerCase().split('.').pop(), out = [];
  if (typeof text !== 'string') return out;
  if (ext === 'igc' || (!/^(kml|gpx)$/.test(ext) && /^B\d{6}/m.test(text))) {
    let base = null, last = -1, day = 0;
    const dm = text.match(/^H[FOP]DTE(?:DATE:)?(\d{2})(\d{2})(\d{2})/m);
    if (dm) base = Date.UTC(+dm[3] < 80 ? 2000 + +dm[3] : 1900 + +dm[3], +dm[2] - 1, +dm[1]);
    for (const m of text.matchAll(/^B(\d{2})(\d{2})(\d{2})(\d{2})(\d{5})([NS])(\d{3})(\d{5})([EW])([AV])/gm)) {
      const sec = +m[1] * 3600 + +m[2] * 60 + +m[3];
      if (sec < last - 3600) day += 86400;
      last = sec;
      if (m[10] !== 'A' && !out.length) continue;
      const lat = (+m[4] + +m[5] / 60000) * (m[6] === 'S' ? -1 : 1), lon = (+m[7] + +m[8] / 60000) * (m[9] === 'W' ? -1 : 1);
      out.push({ t: base != null ? base + (sec + day) * 1000 : null, lat, lon });
    }
    return out;
  }
  if (ext === 'gpx') {
    const pts = /<trkpt\b/.test(text) ? 'trkpt' : 'rtept';
    for (const { attrs, inner } of elements(text, pts)) {
      const lat = +(attrs.match(/\blat\s*=\s*["']([^"']+)/) || [])[1], lon = +(attrs.match(/\blon\s*=\s*["']([^"']+)/) || [])[1];
      const tm = inner.match(/<time>([^<]+)<\/time>/);
      const t = tm ? Date.parse(tm[1].trim()) : NaN;
      out.push({ t: Number.isFinite(t) ? t : null, lat, lon });
    }
    return out;
  }
  // KML: gx:Track med tid, ellers «Tracklog» eller den lengste <coordinates>. Tid fra FsInfo (GpsDump og kilden).
  const coords = [...text.matchAll(/<(?:gx:)?coord>([^<]*)<\/(?:gx:)?coord>/g)];
  if (coords.length) {
    const whens = [...text.matchAll(/<when>([^<]*)<\/when>/g)];
    coords.forEach((c, i) => {
      const [lon, lat] = c[1].trim().split(/\s+/).map(Number), t = whens[i] ? Date.parse(whens[i][1].trim()) : NaN;
      out.push({ t: Number.isFinite(t) ? t : null, lat, lon });
    });
    return out;
  }
  const marks = [...elements(text, 'Placemark')].map((e) => e.all);
  const tl = marks.find((p) => /<name>\s*tracklog\s*<\/name>/i.test(p));
  const lists = [...elements(tl || text, 'coordinates')].map((e) => e.inner);
  const pick = tl ? lists[0] : lists.sort((a, b) => b.length - a.length)[0];
  if (!pick) return out;
  for (const tok of pick.trim().split(/\s+/)) {
    const [lon, lat] = tok.split(',').map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lon)) out.push({ t: null, lat, lon });
  }
  const t0 = tl && (tl.match(/time_of_first_point="([^"]+)"/) || [])[1];
  const secs = tl && (tl.match(/<SecondsFromTimeOfFirstPoint>([^<]*)</) || [])[1];
  if (t0 && secs) {
    const base = Date.parse(t0 + (/[zZ]|[+-]\d\d:?\d\d$/.test(t0) ? '' : 'Z')), ss = secs.trim().split(/\s+/).map(Number);
    if (Number.isFinite(base) && ss.length === out.length) out.forEach((q, i) => { q.t = base + ss[i] * 1000; });
  }
  return out;
}

// Sammendrag av sporet: antall punkter, sekunder fra første til siste tid (null uten tid) og lengden i km.
// Hopp over 50 km mellom to punkter er feil i GPS-en og telles ikke, så et ødelagt punkt ikke løfter grensen.
export function trackSummary(name, text) {
  const p = trackPoints(name, text).filter((q) => okPos(q.lat, q.lon));
  let m = 0;
  for (let i = 1; i < p.length; i++) { const d = dist(p[i - 1], p[i]); if (d < 50000) m += d; }
  let lo = Infinity, hi = -Infinity;
  for (const q of p) if (q.t != null && Number.isFinite(q.t)) { lo = Math.min(lo, q.t); hi = Math.max(hi, q.t); }
  return { n: p.length, sec: hi > lo ? Math.round((hi - lo) / 1000) : null, km: +(m / 1000).toFixed(3) };
}
// Sammendraget lagres som tekst i metadataene til sporet i R2: «n,sec,km», tom sec uten tid
export const sumText = (s) => `${s.n},${s.sec ?? ''},${s.km}`;
export function sumOf(meta) {
  const m = String(meta || '').match(/^(\d+),(\d*),(\d+(?:\.\d+)?)$/);
  return m ? { n: +m[1], sec: m[2] === '' ? null : +m[2], km: +m[3] } : null;
}

export const MAX_DURATION = 86400, MAX_STARTS = 1000, MAX_KM = 1000, MAX_ALT = 10000;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// Setter tall utenfor grensene til null (eller fjerner XC-poengene) og gir navnene på dem som ble endret.
// sum: sammendraget av sporet, eller null for turer uten spor (da gjelder bare de faste grensene).
export function capFlight(f, sum) {
  const capped = [];
  if (f.duration != null && !(num(f.duration) && f.duration >= 0 && f.duration <= MAX_DURATION)) { f.duration = null; capped.push('duration'); }
  if (f.starts != null && !(Number.isInteger(f.starts) && f.starts >= 0 && f.starts <= MAX_STARTS)) { f.starts = 1; capped.push('starts'); }
  const s = f.stats;
  if (s && typeof s === 'object') {
    const pathM = sum && sum.n > 1 ? sum.km * 1000 * 1.01 + 50 : Infinity; // litt slingringsmonn for avrunding
    const lim = { trackLength: Math.min(3e6, pathM), straight: Math.min(3e6, pathM), maxDist: Math.min(3e6, pathM), glideKm: Math.min(3000, pathM / 1000) };
    for (const [k, hi] of Object.entries(lim)) if (s[k] != null && !(num(s[k]) && s[k] >= 0 && s[k] <= hi)) { s[k] = null; capped.push('stats.' + k); }
    for (const k of ['maxAlt', 'takeoffAlt', 'landingAlt']) if (s[k] != null && !(num(s[k]) && Math.abs(s[k]) <= MAX_ALT)) { s[k] = null; capped.push('stats.' + k); }
    const sc = s.score;
    if (sc != null) {
      const maxKm = Math.min(MAX_KM, sum && sum.n > 1 ? 2 * sum.km * 1.01 + 0.05 : Infinity);
      const ok = typeof sc === 'object' && num(sc.km) && sc.km >= 0 && sc.km <= maxKm
        && (sc.points == null || (num(sc.points) && sc.points >= 0 && sc.points <= sc.km * 1.4 + 0.01))
        && (sc.leonardo == null || (num(sc.leonardo) && sc.leonardo >= 0 && sc.leonardo <= sc.km * 2 + 0.01));
      if (!ok) { s.score = null; capped.push('stats.score'); }
    }
  }
  return capped;
}
