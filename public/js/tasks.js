// Oppgaver for lokal flying: vendepunkter med sylindre, som i konkurranser. Oppgaven lages på kartet i Flylogg, lastes
// inn i XCTrack (og andre apper som leser .xctsk) med QR-kode eller fil, og turen scores mot den etter landing.
// Egen fil uten DOM, så den kan testes alene (tests/unit/tasks.test.mjs). Formatet er XCTracks «Competition Interfaces»
// (https://xctrack.org/Competition_Interfaces.html): versjon 1 i filer, versjon 2 i QR-koder.
(function (root) {
  'use strict';
  const R = 6371008.8;
  const rad = (d) => (d * Math.PI) / 180;
  function dist(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  // Grensene, de samme som serveren sjekker (src/tasks.js)
  const LIMITS = { tasks: 200, points: 25, name: 60, attempts: 200, rMin: 50, rMax: 50000 };
  // Versjonen av scoringen. Endres regnene, scores forsøkene på nytt neste gang de vises.
  const SCORE_VERSION = 2;

  // Rollene følger av rekkefølgen, så oppgaven alltid er gyldig: første punkt er avgangen (når takeoff er på), neste er
  // start (SSS), siste er mål, og det imellom er vendepunkter. Målet er også slutten på tidtakingen (ESS), med mindre
  // task.ess er på: da slutter tidtakingen ved nest siste punkt, og mål er en egen sylinder etterpå (som i konkurranser).
  function roles(task) {
    const n = task.tps.length, off = task.takeoff === false ? 0 : 1, e = essIndex(task);
    return task.tps.map((_, i) => (i === n - 1 && i > off ? 'goal' : i === 0 && off ? 'takeoff' : i === off ? 'sss' : i === e && i < n - 1 ? 'ess' : 'tp'));
  }
  const ROLE_TEXT = { takeoff: 'Avgang', sss: 'Start på tidtakingen', tp: 'Vendepunkt', ess: 'Slutt på tidtakingen', goal: 'Mål' };
  // Kortnavnene fra konkurranser og flyappene: TAKEOFF, SSS, TP1, TP2 …, ESS og GOAL. Brukes som navn på punkter uten eget
  // navn, så de går igjen i tabellen, på kartet, i fila og i QR-koden.
  const ROLE_CODE = { takeoff: 'TAKEOFF', sss: 'SSS', ess: 'ESS', goal: 'GOAL' };
  function labels(task) {
    let k = 0;
    return roles(task).map((r) => (r === 'tp' ? 'TP' + ++k : ROLE_CODE[r]));
  }
  // Navn som Flylogg laget selv før («Punkt 3»), regnes som uten navn, så de får kortnavnet. Navn brukeren skrev, blir.
  const ownName = (p) => (p.name && !/^(Punkt \d+|TAKEOFF|SSS|ESS|GOAL|TP\d+)$/i.test(p.name.trim()) ? p.name : '');
  const nameOf = (task, i, lb = labels(task)) => ownName(task.tps[i]) || lb[i];
  const sssIndex = (task) => (task.takeoff === false ? 0 : 1);
  // Punktet der tidtakingen slutter: nest siste når task.ess er på og det er minst ett punkt mellom start og det, ellers mål
  const essIndex = (task) => {
    const n = task.tps.length;
    return task.ess && n - 2 > sssIndex(task) ? n - 2 : n - 1;
  };
  // En oppgave trenger start og mål: minst to punkter etter avgangen
  const complete = (task) => task.tps.length >= sssIndex(task) + 2;

  // Lokal projeksjon i meter rundt et punkt. God nok innen noen titalls km, og brukes bare til å finne den korteste
  // veien gjennom sylindrene. Lengdene regnes etterpå på kula.
  function projector(o) {
    const k = Math.cos(rad(o.lat)), m = (Math.PI / 180) * R;
    return {
      xy: (p) => ({ x: (p.lon - o.lon) * k * m, y: (p.lat - o.lat) * m }),
      ll: (q) => ({ lat: o.lat + q.y / m, lon: o.lon + q.x / (k * m) }),
    };
  }
  const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // Den korteste veien fra start til mål som berører hver sylinder (optimert distanse, som i XCTrack). Gir ett punkt per
  // vendepunkt fra start (SSS) til mål, og lengden i meter. Startpunktet ligger på kanten av startsylinderen.
  function optimize(task) {
    const s = sssIndex(task), tps = task.tps.slice(s);
    if (tps.length < 2) return { pts: tps.map((p) => ({ lat: p.lat, lon: p.lon })), m: 0, legs: [] };
    const pr = projector(tps[0]);
    const c = tps.map((p) => ({ ...pr.xy(p), r: p.r }));
    const on = (i, a) => ({ x: c[i].x + c[i].r * Math.cos(a), y: c[i].y + c[i].r * Math.sin(a) });
    const ang = c.map(() => 0), q = c.map((p) => ({ x: p.x, y: p.y }));
    const cost = (i, p) => (i > 0 ? d2(q[i - 1], p) : 0) + (i < c.length - 1 ? d2(p, q[i + 1]) : 0);
    for (let it = 0; it < 30; it++) {
      let moved = 0;
      for (let i = 0; i < c.length; i++) {
        let best = ang[i], bc = cost(i, on(i, best));
        for (let k = 0; k < 36; k++) { const a = (k / 36) * 2 * Math.PI, v = cost(i, on(i, a)); if (v < bc) { bc = v; best = a; } }
        // Finjuster rundt det beste av de 36 retningene
        let lo = best - Math.PI / 18, hi = best + Math.PI / 18;
        for (let k = 0; k < 30; k++) {
          const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
          if (cost(i, on(i, m1)) < cost(i, on(i, m2))) hi = m2; else lo = m1;
        }
        const a = (lo + hi) / 2, p = on(i, a);
        const np = cost(i, p) < bc ? p : on(i, best), na = cost(i, p) < bc ? a : best;
        moved += d2(np, q[i]); q[i] = np; ang[i] = na;
      }
      if (moved < 0.5) break;
    }
    const pts = q.map((p) => pr.ll(p));
    const legs = pts.slice(1).map((p, i) => dist(pts[i], p));
    return { pts, m: legs.reduce((x, y) => x + y, 0), legs };
  }

  // Lengden på fartsetappen: den korteste veien fra start til slutten på tidtakingen, regnet for seg, så den ikke
  // avhenger av hvor i ESS-sylinderen veien videre til mål går
  const essDist = (task) => (essIndex(task) === task.tps.length - 1 ? optimize(task).m : optimize({ ...task, tps: task.tps.slice(0, essIndex(task) + 1) }).m);

  // Minste avstand fra sentrum c til linjestykket a–b, i meter (lokal projeksjon rundt c)
  function segDist(c, a, b) {
    const pr = projector(c), A = pr.xy(a), B = pr.xy(b);
    const dx = B.x - A.x, dy = B.y - A.y, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, -(A.x * dx + A.y * dy) / L)) : 0;
    return Math.hypot(A.x + t * dx, A.y + t * dy);
  }

  // Scorer et spor mot oppgaven. points: punktene i sporet med t (ms), lat og lon, fra avgang til landing.
  // Hver gang sporet krysser kanten av startsylinderen, er det en mulig start. Hver start følges vendepunkt for
  // vendepunkt, og det beste forsøket gjelder: i mål på kortest tid, ellers lengst distanse.
  // Svar: { v, started, made, tagged, of, km, sec, kmh, startT, endT }. tagged teller vendepunktene etter start, med mål.
  function score(task, points) {
    const s = sssIndex(task), tps = task.tps, g = tps.length - 1, of = g - s, e = essIndex(task);
    const out = { v: SCORE_VERSION, started: false, made: false, tagged: 0, of, km: 0, sec: null, kmh: null, startT: null, endT: null };
    const P = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.t != null);
    if (!complete(task) || P.length < 2) return out;
    const opt = optimize(task);
    const total = opt.m, essM = essDist(task);
    // Det som står igjen fra et punkt når vendepunkt k er neste: fram til det optimerte punktet på k, og resten av veien
    const restFrom = []; let acc = 0;
    for (let k = g - s; k >= 0; k--) { restFrom[k] = acc; if (k > 0) acc += opt.legs[k - 1]; }
    const remaining = (p, k) => dist(p, opt.pts[k - s]) + restFrom[k - s];
    const sss = tps[s];
    const inside = (p, tp) => dist(p, tp) <= tp.r;
    const starts = [];
    for (let i = 1; i < P.length; i++) if (inside(P[i - 1], sss) !== inside(P[i], sss)) starts.push(i);
    let best = null;
    // Mange kryssinger (en pilot som soarer langs kanten): de siste 40 er nok
    for (const i0 of starts.slice(-40)) {
      let k = s + 1, endT = null, minRest = remaining(P[i0], k);
      for (let j = i0; j < P.length && k <= g; j++) {
        const tp = tps[k], hit = j > i0 ? segDist(tp, P[j - 1], P[j]) <= tp.r : inside(P[j], tp);
        if (hit) { if (k === e) endT = P[j].t; k++; if (k <= g) minRest = Math.min(minRest, remaining(P[j], k)); continue; }
        minRest = Math.min(minRest, remaining(P[j], k));
      }
      const made = k > g;
      const r = { v: SCORE_VERSION, started: true, made, tagged: k - s - 1, of, km: made ? total / 1000 : Math.max(0, total - minRest) / 1000, startT: P[i0].t, endT,
        sec: made ? Math.round((endT - P[i0].t) / 1000) : null, kmh: null };
      // Farten er over fartsetappen, fra start til slutten på tidtakingen
      if (made && r.sec > 0) r.kmh = (essM / 1000) / (r.sec / 3600);
      const better = !best || (r.made && (!best.made || r.sec < best.sec)) || (!r.made && !best.made && (r.tagged > best.tagged || (r.tagged === best.tagged && r.km > best.km)));
      if (better) best = r;
    }
    if (!best) return out;
    best.km = Math.round(best.km * 100) / 100;
    if (best.kmh != null) best.kmh = Math.round(best.kmh * 10) / 10;
    return best;
  }

  // ---------- XCTrack-formatet ----------
  const pad = (n) => String(n).padStart(2, '0');
  // «11:00» lokal tid i Norge den dagen → «10:00:00Z». Uten dag brukes i dag.
  function utcTime(hhmm, day, tz = 'Europe/Oslo') {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
    if (!m) return null;
    const d = day || new Date().toISOString().slice(0, 10);
    const guess = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), +m[1], +m[2]);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess).map((x) => [x.type, x.value]));
    const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    const t = new Date(guess - (asLocal - guess));
    return `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:00Z`;
  }
  // Retningen på starten: valgt i oppgaven (task.dir), ellers ut av sylinderen når avgangen ligger inne i den, ellers inn
  const startDir = (task) => {
    if (task.dir === 'exit' || task.dir === 'enter') return task.dir.toUpperCase();
    const s = sssIndex(task);
    return s > 0 && dist(task.tps[0], task.tps[s]) < task.tps[s].r ? 'EXIT' : 'ENTER';
  };
  const altOf = (p) => Math.round(Number.isFinite(p.alt) ? p.alt : 0);

  // Versjon 1, til fil (.xctsk)
  function toXctsk(task, day) {
    const rl = roles(task), lb = labels(task);
    const gate = utcTime(task.startOpen || '10:00', day), deadline = utcTime(task.deadline || '19:00', day);
    return {
      taskType: 'CLASSIC', version: 1, earthModel: 'WGS84',
      turnpoints: task.tps.map((p, i) => ({
        ...(rl[i] === 'takeoff' ? { type: 'TAKEOFF' } : rl[i] === 'sss' ? { type: 'SSS' } : rl[i] === 'ess' || (rl[i] === 'goal' && essIndex(task) === i) ? { type: 'ESS' } : {}),
        radius: Math.round(p.r), waypoint: { name: nameOf(task, i, lb), lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), altSmoothed: altOf(p) },
      })),
      takeoff: {},
      sss: { type: task.race ? 'RACE' : 'ELAPSED-TIME', direction: startDir(task), timeGates: [gate] },
      goal: { type: 'CYLINDER', deadline },
    };
  }

  // Googles polyline-koding av ett tall, slik XCTrack bruker den i QR-kodene
  function encNum(num) {
    let v = num < 0 ? ~(num << 1) : num << 1, s = '';
    while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>>= 5; }
    return s + String.fromCharCode(v + 63);
  }
  function decNums(str) {
    const out = []; let cur = 0, shift = 0;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i) - 63;
      cur |= (c & 0x1f) << shift; shift += 5;
      if (c < 0x20) { out.push(cur & 1 ? ~(cur >>> 1) : cur >>> 1); cur = 0; shift = 0; }
    }
    return out;
  }
  const encTp = (p) => encNum(Math.round(p.lon * 1e5)) + encNum(Math.round(p.lat * 1e5)) + encNum(altOf(p)) + encNum(Math.round(p.r));

  // Versjon 2, kort, til QR-koden: «XCTSK:» og JSON
  function toQr(task, day) {
    const v1 = toXctsk(task, day), rl = roles(task);
    const j = {
      taskType: 'CLASSIC', version: 2,
      t: task.tps.map((p, i) => ({ z: encTp(p), n: v1.turnpoints[i].waypoint.name, ...(rl[i] === 'sss' ? { t: 2 } : v1.turnpoints[i].type === 'ESS' ? { t: 3 } : {}) })),
      s: { g: v1.sss.timeGates, d: v1.sss.direction === 'EXIT' ? 2 : 1, t: task.race ? 1 : 2 },
      g: { t: 2, d: v1.goal.deadline }, e: 0,
    };
    return 'XCTSK:' + JSON.stringify(j);
  }

  // Leser en oppgave fra en .xctsk-fil (versjon 1 eller 2) eller teksten i en QR-kode (XCTSK: eller XCTSKZ:). inflate:
  // funksjon som pakker ut zlib (fflate.unzlibSync i nettleseren), bare for XCTSKZ. Gir { tps, takeoff, race } eller kaster.
  function parse(text, inflate) {
    let s = String(text || '').trim();
    if (s.length > 200000) throw new Error('Fila er for stor til å være en oppgave');
    if (s.startsWith('XCTSKZ:')) {
      if (!inflate) throw new Error('Komprimerte QR-koder kan ikke leses her');
      const bin = atob(s.slice(7).trim());
      s = new TextDecoder().decode(inflate(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
    } else if (s.startsWith('XCTSK:')) s = s.slice(6);
    let j;
    try { j = JSON.parse(s); } catch { throw new Error('Fila er ikke en oppgave fra XCTrack (.xctsk)'); }
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
    const name = (v) => String(v || '').slice(0, LIMITS.name);
    let tps, types;
    if (j && j.version === 2 && Array.isArray(j.t)) {
      tps = j.t.map((p) => { const [lon, lat, alt, r] = decNums(String(p.z || '')); return { name: name(p.n), lat: lat / 1e5, lon: lon / 1e5, alt, r }; });
      types = j.t.map((p) => (p.t === 2 ? 'SSS' : p.t === 3 ? 'ESS' : ''));
    } else if (j && Array.isArray(j.turnpoints)) {
      tps = j.turnpoints.map((p) => ({ name: name(p.waypoint?.name), lat: num(p.waypoint?.lat), lon: num(p.waypoint?.lon), alt: num(p.waypoint?.altSmoothed), r: num(p.radius) }));
      types = j.turnpoints.map((p) => p.type || '');
    } else throw new Error('Fila er ikke en oppgave fra XCTrack (.xctsk)');
    if (tps.length < 2 || tps.length > LIMITS.points) throw new Error(`En oppgave har 2 til ${LIMITS.points} punkter`);
    for (const p of tps) {
      if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) throw new Error('Et punkt i oppgaven mangler posisjon');
      p.r = Math.min(LIMITS.rMax, Math.max(LIMITS.rMin, Number.isFinite(p.r) ? Math.round(p.r) : 400));
      p.alt = Number.isFinite(p.alt) ? Math.round(p.alt) : null;
      p.name = p.name.replace(/[<>]/g, '');
    }
    // Flylogg har start rett etter avgangen. Punkter før start ut over avgangen tas ikke med.
    const sIdx = types.indexOf('SSS');
    const takeoff = sIdx > 0 || types[0] === 'TAKEOFF';
    if (sIdx > 1) tps.splice(1, sIdx - 1);
    const eIdx = types.lastIndexOf('ESS');
    const dir = j.sss?.direction || (j.s?.d === 2 ? 'EXIT' : j.s?.d === 1 ? 'ENTER' : '');
    return { tps, takeoff, race: (j.sss?.type || '') === 'RACE' || j.s?.t === 1, ess: eIdx >= 0 && eIdx === types.length - 2 && eIdx > sIdx, ...(dir === 'EXIT' || dir === 'ENTER' ? { dir: dir.toLowerCase() } : {}) };
  }

  // ---------- Forslag for dagen ----------
  // Grensene for vær som er greit for lokal flying med paraglider, i m/s og prosent. Med vilje forsiktige: forslagene er
  // ikke en vurdering av om det er trygt å fly, bare et sted å begynne.
  const WX = { wind: 6, gust: 9, gustSpread: 5, wind850: 10, precip: 0.2, lowCloud: 75, baseAgl: 300 };
  const HARD = { gust: 7, wind850: 7, hours: 4, baseAgl: 800 };
  const MID = { hours: 3, baseAgl: 500 };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const quant = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null; };
  // Punktet d meter fra p i retningen b (grader fra nord)
  function dest(p, b, d) {
    const br = rad(b), dr = d / R, la = rad(p.lat), lo = rad(p.lon);
    const la2 = Math.asin(Math.sin(la) * Math.cos(dr) + Math.cos(la) * Math.sin(dr) * Math.cos(br));
    const lo2 = lo + Math.atan2(Math.sin(br) * Math.sin(dr) * Math.cos(la), Math.cos(dr) - Math.sin(la) * Math.sin(la2));
    return { lat: (la2 * 180) / Math.PI, lon: (((lo2 * 180) / Math.PI + 540) % 360) - 180 };
  }
  // Hvorfor en time ikke er flybar, eller null
  function badHour(h, alt) {
    if (h.precip != null && h.precip >= WX.precip) return 'nedbør';
    if (h.lowCloud != null && h.lowCloud >= WX.lowCloud) return 'lavt skydekke';
    if (h.wind != null && h.wind > WX.wind) return 'for sterk vind ved bakken';
    if (h.gust != null && h.gust > WX.gust) return 'for sterke vindkast';
    if (h.gust != null && h.wind != null && h.gust - h.wind > WX.gustSpread) return 'byig vind';
    if (h.wind850 != null && h.wind850 > WX.wind850) return 'for sterk vind i høyden';
    if (h.base != null && alt != null && h.base - alt < WX.baseAgl) return 'for lav skybase';
    return null;
  }
  // Termikkene fra turene samlet i ruter på om lag 500 m, med flest først
  function hotspots(th) {
    const m = new Map();
    for (const [lat, lon, avg] of th || []) {
      const k = Math.round(lat * 200) + ':' + Math.round(lon * 100);
      const c = m.get(k) || { lat: 0, lon: 0, n: 0, avg: 0 };
      c.lat += lat; c.lon += lon; c.avg += avg || 0; c.n++; m.set(k, c);
    }
    return [...m.values()].map((c) => ({ lat: c.lat / c.n, lon: c.lon / c.n, n: c.n, avg: c.avg / c.n })).sort((a, b) => b.n - a.n);
  }

  // Tre forslag for en dag fra et startsted. input:
  //   site: { lat, lon, alt, name }, landing: { lat, lon, name } (valgfri), known: [{ lat, lon, name }] (kjente steder),
  //   hours: [{ hour, wind, dir, gust, wind850, dir850, base, precip, lowCloud }] (lokal tid, m/s, grader fra, moh),
  //   history: { kms: [XC-km per tur herfra], th: [[lat, lon, snittstig, ...], ...] }
  // Svar: { flyable, why, window: { from, to }, day, levels: [{ level, km, task, note }] }
  function suggest({ site, landing = null, known = [], hours = [], history = {} }) {
    const out = { flyable: false, why: [], window: null, day: null, levels: [] };
    const day = hours.filter((h) => h.hour >= 9 && h.hour <= 19).sort((a, b) => a.hour - b.hour);
    if (!day.length) { out.why.push('Varselet mangler for dagen'); return out; }
    // Lengste sammenhengende tid med flybart vær
    let best = null, cur = null;
    const why = new Map();
    for (const h of day) {
      const bad = badHour(h, site.alt);
      if (bad) { why.set(bad, (why.get(bad) || 0) + 1); cur = null; continue; }
      cur = cur && cur.to === h.hour - 1 ? { ...cur, to: h.hour, hs: [...cur.hs, h] } : { from: h.hour, to: h.hour, hs: [h] };
      if (!best || cur.hs.length > best.hs.length) best = cur;
    }
    if (!best || best.hs.length < 2) {
      out.why = [...why.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
      if (!out.why.length) out.why.push('for kort tid med flybart vær');
      return out;
    }
    const hs = best.hs, n = hs.length;
    const maxOf = (k) => Math.max(...hs.map((h) => h[k] ?? 0));
    const avgOf = (k) => { const v = hs.map((h) => h[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const base = avgOf('base'), baseAgl = base != null && site.alt != null ? base - site.alt : null;
    // Retningen vinden kommer fra, som snitt av vektorene (så 350° og 10° blir 0°)
    const vx = hs.reduce((a, h) => a + (h.wind || 0) * Math.sin(rad(h.dir || 0)), 0), vy = hs.reduce((a, h) => a + (h.wind || 0) * Math.cos(rad(h.dir || 0)), 0);
    const wind = avgOf('wind') || 0, dir = ((Math.atan2(vx, vy) * 180) / Math.PI + 360) % 360;
    out.flyable = true;
    out.window = { from: best.from, to: best.to + 1 };
    out.day = { wind: Math.round(wind * 10) / 10, dir: Math.round(dir), gust: Math.round(maxOf('gust') * 10) / 10, wind850: Math.round(maxOf('wind850') * 10) / 10, baseAgl: baseAgl == null ? null : Math.round(baseAgl), hours: n };
    // Lengdene fra turene herfra: median og 90-persentil av XC-distansen. Med få turer: faste lengder.
    const kms = (history.kms || []).filter((k) => k > 0.5);
    const p50 = kms.length >= 3 ? quant(kms, 0.5) : 6, p90 = kms.length >= 3 ? quant(kms, 0.9) : 15;
    const factor = clamp(((baseAgl ?? 1000) / 1200) * (n / 6), 0.6, 1.3);
    const plan = [{ level: 'enkel', km: clamp(0.6 * p50, 2, 8) }];
    const notes = {};
    if (n >= MID.hours && (baseAgl == null || baseAgl >= MID.baseAgl)) plan.push({ level: 'middels', km: clamp(p50 * factor, 4, 25) });
    else notes.middels = 'For kort dag eller for lav skybase til middels.';
    if (n >= HARD.hours && (baseAgl == null || baseAgl >= HARD.baseAgl) && maxOf('gust') <= HARD.gust && maxOf('wind850') <= HARD.wind850) plan.push({ level: 'vanskelig', km: clamp(Math.max(p90, 1.5 * p50) * factor, 8, 60) });
    else notes.vanskelig = maxOf('gust') > HARD.gust || maxOf('wind850') > HARD.wind850 ? 'Ingen vanskelig oppgave: for mye vind eller kast til å fly langt fra start.' : 'Ingen vanskelig oppgave: for kort dag eller for lav skybase.';
    // Første etappe mot vinden. Nesten vindstille: mot stedet med mest termikk i turene herfra.
    const spots = hotspots(history.th).filter((c) => dist(c, site) > 800 && dist(c, site) < 30000);
    const up = wind >= 2 ? dir : spots.length ? bearingTo(site, spots[0]) : 0;
    const goalPt = landing && dist(landing, site) < 5000 ? { name: landing.name || 'Landing', lat: landing.lat, lon: landing.lon, r: 400 } : { name: 'Tilbake til start', lat: site.lat, lon: site.lon, r: 400 };
    // Et punkt flyttes til en termikk fra turene eller et kjent sted når det ligger nær nok
    const used = new Set();
    function snap(p, leg) {
      const max = Math.max(1000, 0.25 * leg);
      const cands = [...spots.map((c) => ({ ...c, name: `Termikk (${c.n} ${c.n === 1 ? 'gang' : 'ganger'})`, pri: 0 })), ...known.map((k) => ({ ...k, pri: 1 }))]
        .filter((c) => c.lat != null && !used.has(c.lat + ':' + c.lon)).map((c) => ({ c, d: dist(c, p) })).filter((x) => x.d <= max)
        .sort((a, b) => a.c.pri - b.c.pri || a.d - b.d);
      const hit = cands[0]?.c;
      if (hit) used.add(hit.lat + ':' + hit.lon);
      return hit ? { name: String(hit.name || '').slice(0, LIMITS.name), lat: +hit.lat.toFixed(6), lon: +hit.lon.toFixed(6), r: 400 } : { name: '', lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), r: 400 };
    }
    for (const { level, km } of plan) {
      used.clear();
      const d = km * 1000;
      // Enkel: ut og tilbake mot vinden. Middels og vanskelig: trekant med første ben mot vinden.
      const ideal = level === 'enkel' ? [dest(site, up, d / 2)] : level === 'middels' ? [dest(site, up - 30, d / 3), dest(site, up + 30, d / 3)] : [dest(site, up - 40, d / 3), dest(site, up + 20, d / 3)];
      const tps = ideal.map((p) => snap(p, d / (ideal.length + 1)));
      const task = {
        name: `${site.name || 'Forslag'}: ${level}`.slice(0, LIMITS.name), takeoff: true, race: false,
        startOpen: `${String(best.from).padStart(2, '0')}:00`, deadline: `${String(Math.min(21, best.to + 1)).padStart(2, '0')}:00`,
        tps: [{ name: site.name || 'Avgang', lat: site.lat, lon: site.lon, ...(site.alt != null ? { alt: Math.round(site.alt) } : {}), r: 400 },
          { name: 'Start', lat: site.lat, lon: site.lon, ...(site.alt != null ? { alt: Math.round(site.alt) } : {}), r: level === 'enkel' ? 2000 : 1000 }, ...tps, goalPt],
      };
      out.levels.push({ level, km: Math.round(optimize(task).m / 100) / 10, task });
    }
    out.notes = notes;
    return out;
  }
  function bearingTo(a, b) {
    const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }

  root.Tasks = { LIMITS, SCORE_VERSION, ROLE_TEXT, roles, labels, ownName, nameOf, complete, sssIndex, essIndex, essDist, startDir, optimize, score, toXctsk, toQr, parse, utcTime, encNum, decNums, dist, suggest, badHour, WX };
})(typeof window !== 'undefined' ? window : globalThis);
