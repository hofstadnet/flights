// Når sola står på starten: solas høyde og retning (forenklet NOAA-formel, et par minutters nøyaktighet) og når den
// skinner rett på en skråning som vender mot startretningen. Terrenget rundt er ikke med, så fjell som skygger, gjør
// at sola kommer senere og går tidligere enn tallene sier. Egen fil, så den kan testes alene (tests/unit/sun.test.mjs).
(function (root) {
  'use strict';
  const R = Math.PI / 180;
  const DIRS = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };

  /** Solas høyde over horisonten og retning (fra nord, med klokka) i grader, for tid t (ms) og posisjon. */
  function position(t, lat, lon) {
    const d = t / 864e5 + 2440587.5 - 2451545.0;
    const g = ((357.529 + 0.98560028 * d) % 360) * R, q = (280.459 + 0.98564736 * d) % 360;
    const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * R, e = (23.439 - 0.00000036 * d) * R;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
    const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
    const H = (gmst * 15 + lon) * R - ra, la = lat * R;
    const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H));
    const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H));
    return { el: el / R, az: ((az / R) % 360 + 360) % 360 };
  }

  /** Retningen skråningen vender mot, fra startretningene (snittet på sirkelen). null uten retninger. */
  function aspectOf(dirs) {
    const a = (dirs || []).map((x) => DIRS[x]).filter((x) => x != null);
    if (!a.length) return null;
    const x = a.reduce((s, v) => s + Math.cos(v * R), 0), y = a.reduce((s, v) => s + Math.sin(v * R), 0);
    if (Math.hypot(x, y) < 1e-6) return null; // motsatte retninger: ingen felles side
    return ((Math.atan2(y, x) / R) % 360 + 360) % 360;
  }

  /**
   * Sol på en skråning som vender mot `aspect` (grader) med helning `slope`, for døgnet fra `from` til `to` (ms).
   * Gir periodene med sol ([fra, til] i ms), tida da den står mest rett på, minutter i alt og om sola er over horisonten.
   */
  function onSlope(lat, lon, aspect, from, to, { slope = 25, step = 5 } = {}) {
    const s = slope * R, out = [];
    let cur = null, best = null, bestV = 0, up = false, min = 0;
    for (let t = from; t <= to; t += step * 6e4) {
      const p = position(t, lat, lon);
      if (p.el > 0) up = true;
      const ci = Math.sin(p.el * R) * Math.cos(s) + Math.cos(p.el * R) * Math.sin(s) * Math.cos((p.az - aspect) * R);
      const lit = p.el > 1 && ci > 0.05;
      if (lit) { min += step; if (!cur) cur = [t, t]; cur[1] = t; if (ci > bestV) { bestV = ci; best = t; } }
      else if (cur) { out.push(cur); cur = null; }
    }
    if (cur) out.push(cur);
    return { spans: out, best, minutes: min, up };
  }

  root.Sun = { position, aspectOf, onSlope, DIRS };
})(typeof window !== 'undefined' ? window : globalThis);
