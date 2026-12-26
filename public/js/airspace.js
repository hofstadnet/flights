// Luftrom over et punkt og langs en oppgave: laveste tak i kontrollert luftrom (TMA, CTA og CTR), med navnet på sonen.
// Felles for nettleseren (oppgavene, js/app.js) og Workeren (src/airspace.js), uten DOM. Sonene kommer fra den felles
// luftromstjenesten (src/airspace.js gjør dem om), og kan være ufullstendige: siden sier alltid at AIP og NOTAM gjelder.
// En sone er { name, cls, lo, hi, loGnd?, poly: [[lon, lat], …] }, med lo og hi i meter over havet, eller over bakken
// når loGnd er satt.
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
  // Om linjestykket a–b ([lon, lat]) krysser eller berører linjestykket c–d
  function segHit(a, b, c, d) {
    const o = (p, q, r) => { const v = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return Math.abs(v) < 1e-15 ? 0 : v > 0 ? 1 : -1; };
    const on = (p, q, r) => Math.min(p[0], r[0]) <= q[0] && q[0] <= Math.max(p[0], r[0]) && Math.min(p[1], r[1]) <= q[1] && q[1] <= Math.max(p[1], r[1]);
    const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
    if (o1 !== o2 && o3 !== o4) return true;
    return (!o1 && on(a, c, b)) || (!o2 && on(a, d, b)) || (!o3 && on(c, a, d)) || (!o4 && on(c, b, d));
  }
  // Om linjestykket p–q (punkter med lat og lon) går gjennom sonen: et endepunkt er inne, eller det krysser kanten
  function segInZone(z, p, q) {
    const b = z.bb || (z.bb = bbox(z.poly));
    if (Math.max(p.lon, q.lon) < b[0] || Math.min(p.lon, q.lon) > b[2] || Math.max(p.lat, q.lat) < b[1] || Math.min(p.lat, q.lat) > b[3]) return false;
    if (inside(z.poly, p.lat, p.lon) || inside(z.poly, q.lat, q.lon)) return true;
    const a = [p.lon, p.lat], c = [q.lon, q.lat];
    for (let i = 0, j = z.poly.length - 1; i < z.poly.length; j = i++) if (segHit(a, c, z.poly[j], z.poly[i])) return true;
    return false;
  }
  // Langs en rute (punkter med lat og lon): laveste tak, og de andre sonene ruta går gjennom. Hvert linjestykke
  // sjekkes mot kantene til sonene, så også smale soner og hjørner som ruta så vidt krysser, kommer med. gnd: taket er
  // over bakken (loGnd), ikke over havet.
  function alongRoute(zones, pts) {
    const segs = pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(1).map((p, i) => [pts[i], p]);
    let low = null;
    const other = new Map();
    for (const z of zones) {
      if (!segs.some(([p, q]) => segInZone(z, p, q))) continue;
      if (CONTROLLED.includes(z.cls)) {
        if (!low || z.lo < low.ceiling) low = { ceiling: z.lo, name: z.name, cls: z.cls, gnd: !!z.loGnd };
      } else if (OTHER[z.cls]) other.set(z.name, { name: z.name, cls: z.cls, kind: OTHER[z.cls], lo: z.lo, hi: z.hi });
    }
    return { ceiling: low, other: [...other.values()] };
  }

  root.Airspace = { CONTROLLED, OTHER, inside, zonesAt, ceilingAt, exitsAtCeiling, alongRoute, segInZone };
})(typeof window !== 'undefined' ? window : globalThis);
