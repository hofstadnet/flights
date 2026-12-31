// Nøkkeltallene som lagres på en egen tur (stats), regnet ut av analysen i public/js/analysis.js.
// Egen fil, så den kan testes uten resten av appen (tests/unit/summary.test.mjs). Endres det som regnes ut, økes
// STATS_VERSION, og turene regnes om når statistikken åpnes (ensureStats i js/app/import.js).
(function () {
  'use strict';
  const { Analysis } = window;

  function summarize(an) {
    return {
      trackLength: an.trackLength, straight: an.straight, maxDist: an.maxDistFromTakeoff,
      maxAlt: an.maxAlt, takeoffAlt: an.takeoff.alt, maxAboveTakeoff: an.maxAboveTakeoff, altGain: an.altGain,
      maxClimb: an.maxClimb, maxSink: an.maxSink, maxSpeed: an.maxSpeed, avgSpeed: an.avgSpeed,
      thermals: an.thermals.length, circlingShare: an.circlingShare, avgThermalClimb: an.avgThermalClimb, avgGlideRatio: an.avgGlideRatio,
      score: an.score ? { type: an.score.best.type, key: an.score.best.key, km: an.score.best.km, points: an.score.best.points, leonardo: an.score.rules.leonardo.best.points, kms: kmsOf(an.score) } : null,
      workingClimb: an.avgThermalClimb, glideRatio: an.avgGlideRatio,
      v: STATS_VERSION,
      thermalSec: an.thermals.reduce((x, t) => x + t.duration, 0), thermalGain: an.thermals.reduce((x, t) => x + t.gain, 0),
      glideKm: an.glideKm, maxClimb60: an.maxClimb60,
      glide: an.glideStats ? Object.fromEntries(Object.entries(an.glideStats).map(([k, v]) => [k, v == null ? null : +(+v).toFixed(2)])) : null,
      sled: an.sled ? { d: Math.round(an.sled.d), drop: Math.round(an.sled.drop), ratio: +an.sled.ratio.toFixed(2) } : null,
      landingAlt: an.landing.alt,
      // Gåturen før start (hvis sporet er slått på før start): stigning, strekning og tid
      hike: (() => {
        const P = an.points, i0 = an.takeoffIdx ?? 0;
        if (i0 < 10) return null;
        const pre = P.slice(0, i0 + 1).filter((q) => Number.isFinite(q.alt));
        if (pre.length < 10) return null;
        let gain = 0, d = 0, lo = pre[0].alt;
        for (let i = 1; i < pre.length; i++) { d += Analysis.dist(pre[i - 1], pre[i]); lo = Math.min(lo, pre[i].alt); }
        gain = pre[pre.length - 1].alt - lo;
        return { gain: Math.round(gain), d: Math.round(d), sec: Math.round((pre[pre.length - 1].t - pre[0].t) / 1000) };
      })(),
      // Startpunkt med retning (de første ~20 s etter start) og landingspunkt, til å bygge opp flysteder
      to: (() => {
        const P = an.points, i0 = an.takeoffIdx ?? 0, a = P[i0];
        if (!a) return null;
        const b = P.slice(i0).find((q) => q.t - a.t >= 20000 && Analysis.dist(a, q) > 40);
        return [+a.lat.toFixed(5), +a.lon.toFixed(5), Math.round(a.alt), b ? Math.round((Analysis.bearing(a, b) + 360) % 360) : null];
      })(),
      ld: an.landing ? [+an.landing.lat.toFixed(5), +an.landing.lon.toFixed(5), Math.round(an.landing.alt)] : null,
      left: an.left, right: an.right, wind: an.wind,
      bestThermal: an.bestThermal ? { avg: an.bestThermal.avg, gain: an.bestThermal.gain } : null,
      th: an.thermals.filter((t) => t.gain >= 30).map((t) => [+t.lat.toFixed(5), +t.lon.toFixed(5), +t.avg.toFixed(2), Math.round(t.gain), Math.round(t.endAlt)]),
      earlyExits: (an.insights.find((x) => x.key === 'early') || { refs: [] }).refs.length,
    };
  }
  // Lengden på hver type rute (fri, flat trekant, FAI-trekant, firkant) i km, til rekordene per startsted
  function kmsOf(sc) {
    const out = {};
    for (const x of sc.all || []) out[x.key] = +x.km.toFixed(2);
    if (sc.quad) out.quad = +sc.quad.km.toFixed(2);
    return out;
  }
  const STATS_VERSION = 11; // 11: lengden på hver type rute (score.kms) med firkant // 10: gåturen før start (hike & fly) // 9: start- og landingspunkt med startretning // 8: 8: glidetall over bakken, gjennom lufta og start til landing // 7: termikkene lagres for termikkartet // 3: filter mot høydehopp i GPS, 4–5: ødelagt baro

  window.Summary = { summarize, STATS_VERSION };
})();
