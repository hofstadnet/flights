// Analyse av et spor: start/landing, nøkkeltall, faser (termikk, soaring, glid), vind, debrief og XC-poeng.
(function () {
  'use strict';
  // Største og minste verdi uten spredning (...): Math.max(...liste) sprenger stakken på lange lister.
  const maxOf = (a, f = (x) => x) => { let m = -Infinity; for (const x of a) { const v = f(x); if (v > m) m = v; } return m; };
  const minOf = (a, f = (x) => x) => { let m = Infinity; for (const x of a) { const v = f(x); if (v < m) m = v; } return m; };
  const R = 6371008.8;
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;

  function dist(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function bearing(a, b) {
    const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    return deg(Math.atan2(y, x));
  }
  const wrap = (d) => ((d + 540) % 360) - 180;
  const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  function idxAt(pts, t) {
    let lo = 0, hi = pts.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[mid].t < t) lo = mid + 1; else hi = mid; }
    return lo;
  }

  // Poengregler. XContest: fri 1,0, flat 1,2, FAI 1,4. Leonardo (OLC-lignende): fri 1,5, flat 1,75, FAI 2,0.
  const RULES = {
    xcontest: { name: 'XContest', free: 1.0, flat: 1.2, fai: 1.4 },
    leonardo: { name: 'Leonardo', free: 1.5, flat: 1.75, fai: 2.0 },
  };

  function analyze(track, opts = {}) {
    const raw = track.points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    const hasTime = raw.length > 1 && raw.every((p) => p.t != null);
    // Barometer som avviker over 1000 m fra GPS i snitt er ødelagt (feil sensor eller trykk), og blir ikke brukt
    const both = raw.filter((p) => p.baro != null && p.gps != null);
    const medDiff = both.length ? both.map((p) => p.baro - p.gps).sort((a, b) => a - b)[both.length >> 1] : 0;
    const hasBaro = raw.some((p) => p.baro != null) && Math.abs(medDiff) < 1000;
    const altSource = opts.altSource === 'baro' && hasBaro ? 'baro' : 'gps';
    const off = opts.baroOffset || 0;
    // Mangler GPS-høyde i et punkt: bruk forrige GPS-høyde (baro bare når den er til å stole på)
    let lastGps = raw.find((p) => p.gps != null)?.gps ?? null;
    const pts = raw.map((p) => {
      if (p.gps != null) lastGps = p.gps;
      const alt = altSource === 'baro' ? p.baro + off : (p.gps ?? lastGps ?? (hasBaro ? p.baro : 0) ?? 0);
      return { ...p, alt };
    });
    const n = pts.length;
    // Enkeltmålinger som hopper hundrevis av meter (GPS-feil) erstattes med medianen av naboene
    const alts = pts.map((p) => p.alt);
    for (let i = 0; i < n; i++) {
      const w = alts.slice(Math.max(0, i - 3), Math.min(n, i + 4)).sort((a, b) => a - b);
      const med = w[w.length >> 1];
      if (Math.abs(alts[i] - med) > 100) pts[i].alt = med;
    }
    if (n < 2) throw new Error('Sporet har for få punkter');

    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + dist(pts[i - 1], pts[i]);
    // Glattede verdier: sentrert vindu for fart og stig, bakoverskuende for 30/60 s (som kilden og paralogg)
    const span = (i, back, fwd) => hasTime ? [idxAt(pts, pts[i].t - back * 1000), idxAt(pts, pts[i].t + fwd * 1000)] : [Math.max(0, i - back), Math.min(n - 1, i + fwd)];
    const rate = (a, b, f) => { const dt = hasTime ? (pts[b].t - pts[a].t) / 1000 : 0; return dt > 0 ? f(a, b) / dt : null; };
    // pointsOnly: bare det sporene til de andre pilotene trenger (høyde, fart, stig, avgang og landing). Brukes når mange
    // spor skal analyseres samtidig, og hopper over snittene, retningen, fasene og debriefen.
    const only = !!opts.pointsOnly;
    for (let i = 0; i < n; i++) {
      const [a, b] = span(i, 5, 5);
      pts[i].speed = rate(a, b, (x, y) => cum[y] - cum[x]);
      pts[i].vario = rate(a, b, (x, y) => pts[y].alt - pts[x].alt);
      if (only) continue;
      const [a30, b30] = span(i, 15, 15);
      pts[i].vario30 = rate(a30, b30, (x, y) => pts[y].alt - pts[x].alt);
      const [a60] = span(i, 60, 0);
      pts[i].vario60 = rate(a60, i, (x, y) => pts[y].alt - pts[x].alt);
      pts[i].speed60 = rate(a60, i, (x, y) => cum[y] - cum[x]);
      pts[i].drift60 = rate(a60, i, (x, y) => dist(pts[x], pts[y]));
      pts[i].hdg = i ? bearing(pts[i - 1], pts[i]) : 0;
    }

    // Start og landing: første og siste gang farten holder seg over 3,5 m/s i 30 sekunder.
    let to = 0, ld = n - 1;
    if (hasTime) {
      const avg = (i, j) => { const dt = Math.abs(pts[j].t - pts[i].t) / 1000; return dt > 15 ? Math.abs(cum[j] - cum[i]) / dt : 0; };
      for (let i = 0; i < n; i++) if (avg(i, idxAt(pts, pts[i].t + 30000)) > 3.5) { to = i; break; }
      for (let i = n - 1; i > to; i--) if (avg(idxAt(pts, pts[i].t - 30000), i) > 3.5) { ld = i; break; }
    }
    const f = pts.slice(to, ld + 1);
    const fc = Array.from(cum.slice(to, ld + 1), (c) => c - cum[to]);
    const T0 = f[0], T1 = f[f.length - 1];
    const duration = hasTime ? (T1.t - T0.t) / 1000 : null;
    if (only) {
      return { hasTime, hasBaro, altSource, points: pts, takeoffIdx: to, landingIdx: ld, duration,
        takeoff: { lat: T0.lat, lon: T0.lon, alt: T0.alt, t: T0.t }, landing: { lat: T1.lat, lon: T1.lon, alt: T1.alt, t: T1.t } };
    }

    let maxAlt = -1e9, minAlt = 1e9, maxAltIdx = 0, gain = 0, last = null, maxDist = 0, maxDistIdx = 0;
    const peak = { v10: [0, 0], v60: [0, 0], speed: 0 };
    for (let i = 0; i < f.length; i++) {
      const p = f[i];
      if (p.alt > maxAlt) { maxAlt = p.alt; maxAltIdx = i; }
      if (p.alt < minAlt) minAlt = p.alt;
      if (p.vario != null) { peak.v10[0] = Math.max(peak.v10[0], p.vario); peak.v10[1] = Math.min(peak.v10[1], p.vario); }
      if (p.vario60 != null && (p.t - T0.t) > 60000) { peak.v60[0] = Math.max(peak.v60[0], p.vario60); peak.v60[1] = Math.min(peak.v60[1], p.vario60); }
      if (p.speed != null) peak.speed = Math.max(peak.speed, p.speed);
      const d = dist(T0, p); if (d > maxDist) { maxDist = d; maxDistIdx = i; }
      if (last == null) last = p.alt;
      else if (p.alt - last > 3) { gain += p.alt - last; last = p.alt; }
      else if (last - p.alt > 3) last = p.alt;
    }
    // Høyde etter kilde, for å forklare hvorfor tjenestene viser ulik makshøyde
    const altSources = {
      gps: maxOf(f, (p) => p.gps ?? -1e9),
      baroISA: hasBaro ? maxOf(f, (p) => p.baro ?? -1e9) : null,
      baroCal: hasBaro && opts.baroOffset != null ? maxOf(f, (p) => (p.baro ?? -1e9) + (opts.baroOffset || 0)) : null,
    };

    // circling: termikken også i den lette analysen (samlingene trenger den, men ikke XC-poengene)
    const circ = hasTime && (!opts.light || opts.circling) ? findCircling(f) : { thermals: [], attempts: [] };
    const thermals = circ.thermals, attempts = circ.attempts;
    const phases = hasTime ? buildPhases(f, fc, [...thermals, ...attempts].sort((a, b) => a.s - b.s)) : [];
    const glides = phases.filter((p) => p.type === 'glid');
    const thermalSec = thermals.reduce((s, t) => s + t.duration, 0);
    const circSec = thermalSec + attempts.reduce((s, t) => s + t.duration, 0);
    const side = (d) => { const l = thermals.filter((t) => t.dir === d); const sec = l.reduce((s, t) => s + t.duration, 0); return { n: l.length, avg: sec ? l.reduce((s, t) => s + t.gain, 0) / sec : null }; };
    const left = side('V'), right = side('H');
    const winds = thermals.filter((t) => t.wind);
    let wind = null;
    if (winds.length) {
      // Vektet vektorsnitt (vinden blåser FRA retningen)
      let vx = 0, vy = 0, w = 0;
      winds.forEach((t) => { const r = rad(t.wind.from); vx += Math.sin(r) * t.wind.speed * t.duration; vy += Math.cos(r) * t.wind.speed * t.duration; w += t.duration; });
      wind = { speed: Math.hypot(vx, vy) / w, from: (deg(Math.atan2(vx, vy)) + 360) % 360, n: winds.length };
    }

    // Glidetall til vingesammenligning. Over bakken påvirkes av vind; gjennom lufta trekker fra vinden målt i termikken.
    // Bare glid på minst 300 m og 30 s, og samlet (sum distanse / sum høydetap), så korte glid ikke teller for mye.
    const okGlides = glides.filter((g) => g.dist >= 300 && g.duration >= 30 && g.delta < -10);
    const loss = okGlides.reduce((x, g) => x - g.delta, 0);
    let air = null, airSpeed = null;
    const airGlides = [];
    if (wind && okGlides.length) {
      const wr = rad((wind.from + 180) % 360); // vinden blåser mot
      let ad = 0, at = 0;
      okGlides.forEach((g) => {
        const a = f[g.s], b = f[g.e], br = rad(bearing(a, b));
        const ex = Math.sin(br) * g.dist - Math.sin(wr) * wind.speed * g.duration, ny = Math.cos(br) * g.dist - Math.cos(wr) * wind.speed * g.duration;
        ad += Math.hypot(ex, ny); at += g.duration;
        // Farten gjennom lufta for hvert glid for seg, til anslaget av trimfart og fart med speed per vinge. Bare glid
        // på minst ett minutt og 500 m, der glidet går nokså rett (rett linje minst 85 % av sporet), og farten er rimelig.
        const v = g.duration ? Math.hypot(ex, ny) / g.duration : null;
        if (g.duration >= 60 && g.dist >= 500 && g.track > 0 && g.dist / g.track >= 0.85 && v >= 4 && v <= 25) airGlides.push({ v, sec: g.duration, sink: -g.delta / g.duration });
      });
      air = loss > 0 ? ad / loss : null; airSpeed = at ? ad / at : null;
    }
    const glideStats = okGlides.length ? {
      ground: loss > 0 ? okGlides.reduce((x, g) => x + g.dist, 0) / loss : null, air, n: okGlides.length,
      sec: okGlides.reduce((x, g) => x + g.duration, 0), loss,
      speed: okGlides.reduce((x, g) => x + g.dist, 0) / okGlides.reduce((x, g) => x + g.duration, 0), airSpeed,
      sink: loss / okGlides.reduce((x, g) => x + g.duration, 0),
    } : null;
    // Start til landing (rett linje), bare for turer uten løft av betydning: typisk «topp til bunn»
    const drop = T0.alt - T1.alt;
    const sled = maxAlt - T0.alt < 30 && thermals.length === 0 && drop > 30 ? { d: dist(T0, T1), drop, ratio: dist(T0, T1) / drop } : null;

    const res = {
      hasTime, hasBaro, altSource,
      points: pts, takeoffIdx: to, landingIdx: ld,
      takeoff: { lat: T0.lat, lon: T0.lon, alt: T0.alt, t: T0.t },
      landing: { lat: T1.lat, lon: T1.lon, alt: T1.alt, t: T1.t },
      duration,
      trackLength: fc[fc.length - 1],
      straight: dist(T0, T1),
      maxDistFromTakeoff: maxDist, maxDistPoint: f[maxDistIdx],
      maxAlt, minAlt, maxAltT: f[maxAltIdx].t, altSources,
      maxAboveTakeoff: maxAlt - T0.alt,
      altGain: gain,
      maxClimb: peak.v10[0], maxSink: peak.v10[1], maxClimb60: peak.v60[0], maxSink60: peak.v60[1],
      maxSpeed: peak.speed, avgSpeed: duration ? fc[fc.length - 1] / duration : null,
      thermals, attempts, phases, glides,
      circlingShare: duration ? circSec / duration : null,
      thermalShare: duration ? thermalSec / duration : null,
      leftShare: thermalSec ? thermals.filter((t) => t.dir === 'V').reduce((s, t) => s + t.duration, 0) / thermalSec : null,
      left, right,
      avgThermalClimb: thermalSec ? thermals.reduce((s, t) => s + t.gain, 0) / thermalSec : null,
      bestThermal: thermals.filter((t) => t.gain >= 150).reduce((b, t) => (!b || t.avg > b.avg ? t : b), null),
      avgGlideRatio: median(glides.filter((g) => g.ratio && g.dist > 1000).map((g) => g.ratio)),
      glideKm: glides.reduce((s, g) => s + g.dist, 0) / 1000,
      wind, glideStats, airGlides, sled,
      score: opts.light ? null : scoreXC(f),
    };
    res.insights = insights(res);
    return res;
  }

  // Sirkling: minst én hel sving (360°) i løpet av 30 s, minst 40 s sammenhengende, hull under 30 s slås sammen.
  // Med høydegevinst = termikk; uten = forsøk.
  function findCircling(f) {
    const n = f.length;
    const pre = new Float64Array(n + 1);
    for (let i = 1; i < n; i++) pre[i + 1] = pre[i] + wrap(f[i].hdg - f[i - 1].hdg);
    const circ = new Int8Array(n);
    for (let i = 0; i < n; i++) {
      const a = idxAt(f, f[i].t - 15000), b = idxAt(f, f[i].t + 15000);
      const turn = pre[b + 1] - pre[a];
      circ[i] = Math.abs(turn) > 360 ? Math.sign(turn) : 0;
    }
    const segs = [];
    let s = -1;
    for (let i = 0; i <= n; i++) {
      const on = i < n && circ[i] !== 0;
      if (on && s < 0) s = i;
      if (!on && s >= 0) {
        const lastSeg = segs[segs.length - 1];
        if (lastSeg && (f[s].t - f[lastSeg.e].t) / 1000 < 30) lastSeg.e = i - 1; else segs.push({ s, e: i - 1 });
        s = -1;
      }
    }
    const thermals = [], attempts = [];
    segs.filter((g) => (f[g.e].t - f[g.s].t) / 1000 >= 40).forEach((g) => {
      const t = describeCircle(f, g.s, g.e, pre);
      (t.gain > 0 ? thermals : attempts).push(t);
    });
    thermals.forEach((t, i) => (t.no = i + 1));
    return { thermals, attempts };
  }

  function describeCircle(f, s, e, pre) {
    const a = f[s], b = f[e];
    const duration = (b.t - a.t) / 1000;
    const turn = pre[e + 1] - pre[s];
    // Senter per hele sving: gir radius og vind (senteret driver med vinden)
    const centers = [];
    let acc = 0, start = s;
    for (let i = s + 1; i <= e; i++) {
      acc += pre[i + 1] - pre[i];
      if (Math.abs(acc) >= 360) {
        let lat = 0, lon = 0, t = 0;
        for (let j = start; j <= i; j++) { lat += f[j].lat; lon += f[j].lon; t += f[j].t; }
        const k = i - start + 1;
        const c = { lat: lat / k, lon: lon / k, t: t / k };
        let r = 0; for (let j = start; j <= i; j++) r += dist(c, f[j]);
        c.r = r / k;
        centers.push(c);
        acc = 0; start = i + 1;
      }
    }
    let wind = null;
    if (centers.length >= 2) {
      const c0 = centers[0], c1 = centers[centers.length - 1];
      const sp = dist(c0, c1) / ((c1.t - c0.t) / 1000);
      if (sp < 25) wind = { speed: sp, from: (bearing(c0, c1) + 180 + 360) % 360 };
    }
    // Beste 30 s og siste 30 s, for debrief
    let best30 = -Infinity;
    for (let i = s; i <= e; i++) {
      const j = idxAt(f, f[i].t + 30000); if (j > e) break;
      best30 = Math.max(best30, (f[j].alt - f[i].alt) / ((f[j].t - f[i].t) / 1000 || 1));
    }
    const k30 = idxAt(f, b.t - 30000);
    const final30 = (b.alt - f[k30].alt) / ((b.t - f[k30].t) / 1000 || 1);
    let lat = 0, lon = 0;
    for (let i = s; i <= e; i++) { lat += f[i].lat; lon += f[i].lon; }
    return {
      s, e, startT: a.t, duration, startAlt: a.alt, endAlt: b.alt, gain: b.alt - a.alt, avg: (b.alt - a.alt) / duration,
      dir: turn > 0 ? 'H' : 'V', turns: Math.abs(turn) / 360, radius: centers.length ? centers.reduce((x, c) => x + c.r, 0) / centers.length : null,
      best30: Number.isFinite(best30) ? best30 : null, final30, wind,
      lat: lat / (e - s + 1), lon: lon / (e - s + 1),
    };
  }

  // Strekninger uten sirkling deles i soaring (holder eller øker høyden) og glid (taper høyde).
  function buildPhases(f, fc, circles) {
    const phases = [];
    const add = (type, s, e, extra = {}) => {
      if (e <= s) return;
      const a = f[s], b = f[e], sec = (b.t - a.t) / 1000, d = dist(a, b), delta = b.alt - a.alt;
      phases.push({ type, s, e, startT: a.t, duration: sec, dist: d, track: fc[e] - fc[s], startAlt: a.alt, endAlt: b.alt, delta,
        ratio: type === 'glid' && delta < -10 ? d / -delta : null, speed: sec > 0 ? d / sec : null, ...extra });
    };
    const straight = (s, e) => {
      if (e - s < 5) return;
      // Klassifiser hvert punkt, slå sammen løp kortere enn 60 s med naboen
      const runs = [];
      for (let i = s; i <= e; i++) {
        const type = (f[i].vario30 ?? 0) >= -0.3 ? 'soaring' : 'glid';
        const r = runs[runs.length - 1];
        if (r && r.type === type) r.e = i; else runs.push({ type, s: i, e: i });
      }
      const merged = [];
      for (const r of runs) {
        const sec = (f[r.e].t - f[r.s].t) / 1000;
        const prev = merged[merged.length - 1];
        if (prev && (sec < 60 || prev.type === r.type)) prev.e = r.e; else merged.push({ ...r });
      }
      if (merged.length > 1 && (f[merged[0].e].t - f[merged[0].s].t) / 1000 < 60) { merged[1].s = merged[0].s; merged.shift(); }
      merged.forEach((r) => add(r.type, r.s, r.e));
    };
    let cur = 0;
    for (const c of circles) {
      straight(cur, c.s);
      add(c.gain > 0 ? 'termikk' : 'forsøk', c.s, c.e, { thermal: c });
      cur = c.e;
    }
    straight(cur, f.length - 1);
    return phases;
  }

  const ganger = (n) => `${n} ${n === 1 ? 'gang' : 'ganger'}`;
  function insights(a) {
    const out = [];
    if (!a.thermals.length) return out;
    const early = a.thermals.filter((t) => t.best30 != null && t.best30 >= 1 && t.final30 >= 0.8 * t.best30);
    if (early.length) {
      out.push({ key: 'early', tone: 'warn', title: `Gikk ut av termikken ${ganger(early.length)} mens det fortsatt steg godt`,
        text: 'De siste 30 sekundene før du gikk ut, steg du minst 80 % av det beste i termikken. Noen ganger er det riktig å gå videre, så dette viser bare hva det kan ha kostet.',
        stat: `Stig siste 30 s: ${fmt(early.reduce((s, t) => s + t.final30, 0) / early.length, 1)} m/s i snitt`, refs: early.map((t) => t.s) });
    }
    const { left, right } = a;
    if (left.n >= 2 && right.n >= 2 && Math.abs(left.avg - right.avg) >= 0.2) {
      const usual = left.n >= right.n ? 'venstre' : 'høyre';
      const worse = left.avg < right.avg ? 'venstre' : 'høyre';
      out.push({ tone: usual === worse ? 'warn' : 'good', title: usual === worse ? 'Du stiger dårligst i retningen du svinger mest' : 'Du stiger best i retningen du svinger mest',
        text: `Du sirklet mot ${usual} ${Math.max(left.n, right.n)} av ${ganger(left.n + right.n)}.`,
        stat: `Venstre ${fmt(left.avg, 1)} m/s · Høyre ${fmt(right.avg, 1)} m/s`, refs: a.thermals.filter((t) => t.dir === (worse === 'venstre' ? 'V' : 'H')).map((t) => t.s) });
    }
    const b = a.bestThermal;
    if (b) out.push({ tone: 'good', title: `Beste termikk: nr. ${b.no}`, text: `${fmt(b.turns, 0)} svinger, radius rundt ${fmt(b.radius || 0, 0)} m.`,
      stat: `+${fmt(b.gain, 0)} m · snitt ${fmt(b.avg, 1)} m/s · beste 30 s ${fmt(b.best30, 1)} m/s`, refs: [b.s] });
    if (a.attempts.length) out.push({ tone: 'info', title: `Sirklet ${ganger(a.attempts.length)} uten å vinne høyde`,
      text: 'Du sirklet i minst 40 sekunder, men kom ut lavere enn du gikk inn.', stat: `${fmt(a.attempts.reduce((s, t) => s + t.duration, 0) / 60, 0)} min totalt`, refs: a.attempts.map((t) => t.s) });
    return out;
  }
  const fmt = (v, d) => (v == null ? '–' : v.toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d }));

  // ----- XC-optimering -----
  function sample(f, max) {
    if (f.length <= max) return f.map((p, i) => ({ ...p, i }));
    const out = [];
    for (let k = 0; k < max; k++) { const i = Math.round((k * (f.length - 1)) / (max - 1)); out.push({ ...f[i], i }); }
    return out;
  }

  // Alle avstander mellom punktene i ett oppslag. Storsirkelavstand regnet fra korden mellom enhetsvektorer:
  // samme tall som dist(), men uten trigonometri per par (dette var det tregeste i hele analysen).
  function distMatrix(s) {
    const N = s.length, X = new Float64Array(N), Y = new Float64Array(N), Z = new Float64Array(N);
    s.forEach((p, i) => { const la = rad(p.lat), lo = rad(p.lon), c = Math.cos(la); X[i] = c * Math.cos(lo); Y[i] = c * Math.sin(lo); Z[i] = Math.sin(la); });
    const D = new Float64Array(N * N);
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      const dx = X[i] - X[j], dy = Y[i] - Y[j], dz = Z[i] - Z[j];
      D[i * N + j] = D[j * N + i] = 2 * R * Math.asin(Math.min(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / 2));
    }
    return D;
  }

  function scoreXC(f) {
    // Fri flyging: start, inntil 3 vendepunkter, mål (dynamisk programmering over 4 bein)
    const s = sample(f, 700);
    const N = s.length;
    const SD = distMatrix(s);
    let prev = new Float64Array(N);
    const back = [];
    for (let k = 1; k <= 4; k++) {
      const cur = new Float64Array(N), bk = new Int32Array(N);
      for (let j = 0; j < N; j++) {
        let best = -1, bi = 0;
        const row = j * N;
        for (let i = 0; i <= j; i++) { const v = prev[i] + SD[row + i]; if (v > best) { best = v; bi = i; } }
        cur[j] = best; bk[j] = bi;
      }
      back.push(bk); prev = cur;
    }
    let endJ = 0;
    for (let j = 0; j < N; j++) if (prev[j] > prev[endJ]) endJ = j;
    const path = [endJ];
    for (let k = 3; k >= 0; k--) path.unshift(back[k][path[0]]);
    const free = { key: 'free', type: 'Fri flyging', km: prev[endJ] / 1000, path: path.map((j) => s[j]) };

    // Trekanter: lukket når avstanden mellom et punkt før første og etter siste vendepunkt er <= 20 % av omkretsen
    const t = sample(f, 180);
    const M = t.length;
    const D = distMatrix(t);
    const C = new Float64Array(M * M).fill(Infinity);
    for (let a = 0; a < M; a++) for (let c = M - 1; c >= a; c--) {
      let v = D[a * M + c];
      if (a > 0) v = Math.min(v, C[(a - 1) * M + c]);
      if (c < M - 1) v = Math.min(v, C[a * M + c + 1]);
      C[a * M + c] = v;
    }
    let flat = null, fai = null;
    for (let a = 0; a < M; a++) for (let b = a + 1; b < M; b++) for (let c = b + 1; c < M; c++) {
      const l1 = D[a * M + b], l2 = D[b * M + c], l3 = D[c * M + a], per = l1 + l2 + l3;
      if (per < 1000) continue;
      const close = C[a * M + c];
      if (close > 0.2 * per) continue;
      const km = (per - close) / 1000;
      const tri = { km, perimeter: per / 1000, closing: close / 1000, path: [t[a], t[b], t[c], t[a]] };
      if (!flat || km > flat.km) flat = { key: 'flat', type: 'Flat trekant', ...tri };
      if (Math.min(l1, l2, l3) >= 0.28 * per && (!fai || km > fai.km)) fai = { key: 'fai', type: 'FAI-trekant', ...tri };
    }
    const all = [free, flat, fai].filter(Boolean);
    // Firkanten teller bare når den er lengre enn den beste trekanten: alle trekanter har en litt mindre firkant inni seg
    // (et hjørne skåret av ved starten), og den sier ikke noe nytt
    let quad = quadOf(f);
    if (quad && flat && quad.km <= flat.km) quad = null;
    const rules = {};
    for (const [rk, r] of Object.entries(RULES)) {
      const rows = all.map((x) => ({ ...x, factor: r[x.key], points: x.km * r[x.key] }));
      rules[rk] = { name: r.name, rows, best: rows.reduce((b, x) => (x.points > b.points ? x : b), rows[0]) };
    }
    const best = rules.xcontest.best;
    return { best, all: rules.xcontest.rows, rules, quad };
  }

  // Lukket firkant: start, fire vendepunkter og tilbake, lukket som trekantene (avstanden mellom et punkt før første og
  // etter siste vendepunkt er høyst 20 % av omkretsen). Hver side må være minst 15 % av omkretsen, og hvert hjørne et
  // ekte hjørne, så en trekant med et ekstra punkt på en side ikke teller som firkant. Ikke med i poengreglene (XContest og Leonardo har den ikke), bare
  // som egen rekord. Færre punkter enn trekantene, fordi fire løkker inni hverandre er tunge (72 punkter: ca. 1 mill. firere).
  function quadOf(f) {
    const t = sample(f, 72);
    const M = t.length;
    if (M < 4) return null;
    const D = distMatrix(t);
    const C = new Float64Array(M * M).fill(Infinity);
    for (let a = 0; a < M; a++) for (let c = M - 1; c >= a; c--) {
      let v = D[a * M + c];
      if (a > 0) v = Math.min(v, C[(a - 1) * M + c]);
      if (c < M - 1) v = Math.min(v, C[a * M + c + 1]);
      C[a * M + c] = v;
    }
    let best = null;
    for (let a = 0; a < M; a++) for (let b = a + 1; b < M; b++) {
      const l1 = D[a * M + b];
      for (let c = b + 1; c < M; c++) {
        const l2 = D[b * M + c];
        for (let d = c + 1; d < M; d++) {
          const l3 = D[c * M + d], l4 = D[d * M + a], per = l1 + l2 + l3 + l4;
          if (per < 1000) continue;
          const close = C[a * M + d];
          if (close > 0.2 * per || Math.min(l1, l2, l3, l4) < 0.15 * per) continue;
          // Hvert hjørne må være et hjørne: omveien om det er minst 5 % av omkretsen (et punkt midt på en side gir 0)
          const ac = D[a * M + c], bd = D[b * M + d];
          if (Math.min(l1 + l2 - ac, l2 + l3 - bd, l3 + l4 - ac, l4 + l1 - bd) < 0.05 * per) continue;
          const km = (per - close) / 1000;
          if (!best || km > best.km) best = { key: 'quad', type: 'Firkant', km, perimeter: per / 1000, closing: close / 1000, path: [t[a], t[b], t[c], t[d], t[a]] };
        }
      }
    }
    return best;
  }

  window.Analysis = { analyze, dist, bearing, RULES };
})();
