// Luftrom over et punkt og langs en oppgave: laveste tak i kontrollert luftrom (TMA, CTA og CTR), med navnet på sonen.
// Felles for nettleseren (oppgavene, js/app.js) og Workeren (src/airspace.js), uten DOM. Sonene kommer fra den felles
// luftromstjenesten (src/airspace.js gjør dem om), og kan være ufullstendige: siden sier alltid at AIP og NOTAM gjelder.
// En sone er { name, cls, lo, hi, poly: [[lon, lat], …] }, med lo og hi i meter over havet.
(function (root) {
  'use strict';
  // Kontrollert luftrom gir taket. Restriksjons- og fareområder og luftsportsområder vises, men er aktive bare til tider.
  const CONTROLLED = ['C', 'D'];
  const OTHER = { R: 'restriksjonsområde', Q: 'fareområde', Luftsport: 'luftsportsområde', G: 'TIA/TIZ' };

  // Strålemetoden: et punkt er inne når en stråle mot øst krysser kanten et oddetall ganger
  function inside(poly, lat, lon) {
    let inn = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inn = !inn;
    }
    return inn;
  }
  const bbox = (poly) => poly.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);

  // Sonene over et punkt, laveste nedre grense først
  function zonesAt(zones, lat, lon) {
    return zones.filter((z) => { const b = z.bb || (z.bb = bbox(z.poly)); return lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3] && inside(z.poly, lat, lon); })
      .sort((a, b) => a.lo - b.lo);
  }
  // Laveste tak i kontrollert luftrom over punktet: { ceiling (moh), name, cls } eller null når det ikke er noe
  function ceilingAt(zones, lat, lon) {
    const z = zonesAt(zones, lat, lon).find((x) => CONTROLLED.includes(x.cls));
    return z ? { ceiling: z.lo, name: z.name, cls: z.cls } : null;
  }
  // Termikker som sluttet like under taket i kontrollert luftrom (fra margin meter under til 50 meter over), med sonen.
  // Taket kapper ikke termikken: det er bare en mulig forklaring på at piloten gikk ut mens det fortsatt steg.
  function exitsAtCeiling(zones, thermals, margin = 150) {
    return thermals.map((t) => {
      const c = Number.isFinite(t.lat) && Number.isFinite(t.lon) && Number.isFinite(t.endAlt) ? ceilingAt(zones, t.lat, t.lon) : null;
      return c && t.endAlt >= c.ceiling - margin && t.endAlt <= c.ceiling + 50 ? { t, ...c } : null;
    }).filter(Boolean);
  }
  // Langs en rute (punkter med lat og lon): laveste tak, og de andre sonene ruta går gjennom. Punktene fylles ut så
  // det er høyst step meter mellom dem.
  function alongRoute(zones, pts, step = 300) {
    const R = 6371008.8, rad = Math.PI / 180;
    const d = (a, b) => 2 * R * Math.asin(Math.min(1, Math.sqrt(Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2)));
    const all = [];
    pts.forEach((p, i) => {
      if (!i) { all.push(p); return; }
      const q = pts[i - 1], n = Math.max(1, Math.ceil(d(q, p) / step));
      for (let k = 1; k <= n; k++) all.push({ lat: q.lat + ((p.lat - q.lat) * k) / n, lon: q.lon + ((p.lon - q.lon) * k) / n });
    });
    let low = null;
    const other = new Map();
    for (const p of all) {
      for (const z of zonesAt(zones, p.lat, p.lon)) {
        if (CONTROLLED.includes(z.cls)) { if (!low || z.lo < low.ceiling) low = { ceiling: z.lo, name: z.name, cls: z.cls }; } else if (OTHER[z.cls]) other.set(z.name, { name: z.name, cls: z.cls, kind: OTHER[z.cls], lo: z.lo, hi: z.hi });
      }
    }
    return { ceiling: low, other: [...other.values()] };
  }

  root.Airspace = { CONTROLLED, OTHER, inside, zonesAt, ceilingAt, exitsAtCeiling, alongRoute };
})(typeof window !== 'undefined' ? window : globalThis);
