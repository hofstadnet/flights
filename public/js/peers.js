// Turen din mot de andre som var i lufta samtidig: flytid, høyest, høyde over start og lengst fra start, med plassering
// og median. Regnes ut i nettleseren fra sporene som allerede er hentet til «I lufta samtidig», og lagres ikke. Egen fil,
// så den kan testes uten resten av appen (tests/unit/peers.test.mjs).
(function (root) {
  'use strict';

  const R = 6371000, rad = Math.PI / 180;
  const dist = (a, b) => {
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  };
  // Tallene for ett spor fra avgang til landing (punkter med t i ms, lat, lon og alt)
  function stats(points) {
    if (!points || points.length < 2) return null;
    const p0 = points[0];
    let maxAlt = -Infinity, maxDist = 0;
    for (const p of points) { if (p.alt > maxAlt) maxAlt = p.alt; const d = dist(p0, p); if (d > maxDist) maxDist = d; }
    return { sec: (points[points.length - 1].t - p0.t) / 1000, maxAlt, aboveStart: maxAlt - p0.alt, maxDist };
  }
  const median = (l) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const KEYS = [['sec', 'Flytid'], ['maxAlt', 'Høyest'], ['aboveStart', 'Over start'], ['maxDist', 'Lengst fra start']];
  // Plassering (1 er best, høyest tall vinner), antall og median blant alle, deg medregnet. Trenger minst to andre.
  function compare(mine, others) {
    const list = (others || []).filter(Boolean);
    if (!mine || list.length < 2) return [];
    return KEYS.map(([key, label]) => {
      const all = [mine[key], ...list.map((o) => o[key])].filter(Number.isFinite);
      return { key, label, value: mine[key], rank: 1 + list.filter((o) => o[key] > mine[key]).length, n: all.length, median: median(all), best: Math.max(...all) };
    });
  }

  root.Peers = { stats, compare };
})(typeof window !== 'undefined' ? window : globalThis);
