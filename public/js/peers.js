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

  // Samme flytur i to spor: samme tur kan ligge både i loggen (en fil fra en venn, importert for hånd) og hos kilden for
  // klubbpilotene, under ulike navn («Ola Nordmann» og «Ola D. Nordmann»). Navnet kan derfor ikke avgjøre. To spor er samme
  // tur når de overlapper minst halve den korteste turen, og posisjonen er innen SAME_M i minst 90 % av tidspunktene.
  // To piloter i samme gaggle er sjelden så nær hverandre så lenge (i drift: 20–30 % av tiden innen 100 m).
  const SAME_M = 100, SAMPLES = 40;
  const at = (p, t) => {
    if (t < p[0].t || t > p[p.length - 1].t) return null;
    let lo = 0, hi = p.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (p[m].t < t) lo = m + 1; else hi = m; }
    return p[lo];
  };
  function sameTrack(a, b) {
    if (!a || !b || a.length < 2 || b.length < 2) return false;
    const t0 = Math.max(a[0].t, b[0].t), t1 = Math.min(a[a.length - 1].t, b[b.length - 1].t);
    const shortest = Math.min(a[a.length - 1].t - a[0].t, b[b.length - 1].t - b[0].t);
    if (!(t1 > t0) || t1 - t0 < shortest / 2) return false;
    let n = 0, near = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      const t = t0 + ((t1 - t0) * i) / SAMPLES, p = at(a, t), q = at(b, t);
      if (!p || !q) continue;
      n++; if (dist(p, q) <= SAME_M) near++;
    }
    return n > 0 && near / n >= 0.9;
  }
  // Fjerner turer som er samme flytur som en tur foran i lista (den første beholdes), og som hovedturen (main) når den er
  // gitt. pts(x) gir punktene i lufta for et element.
  function uniqueFlights(list, pts, main = null) {
    const kept = [];
    for (const x of list) {
      const p = pts(x);
      if (main && sameTrack(p, main)) continue;
      if (kept.some((k) => sameTrack(pts(k), p))) continue;
      kept.push(x);
    }
    return kept;
  }

  root.Peers = { stats, compare, sameTrack, uniqueFlights };
})(typeof window !== 'undefined' ? window : globalThis);
