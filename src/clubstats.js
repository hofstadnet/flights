// Statistikken på Klubbpiloter: startstedene per måned og år, og starter per land og år.
//
// Turene leses ikke her. Hver pilot har turene sine talt opp på forhånd per startsted, klasse og måned (ext_pilots.months,
// regnet ut sammen med summene i src/ext.js):
//   { s: { <sted>: [navn, land-id] }, m: [[<sted>, klasse, «2025-06», starter, sekunder, lengste km], …] }

export const SITES = 30, YEARS = 15;

/**
 * cls: bare turene i klassen, eller null for alle. add tar én pilot om gangen (rad med id, hidden, sums og months), og
 * result gir tallene. total gjelder alle pilotene, også de skjulte. Resten gjelder de synlige pilotene og klassen.
 */
export function clubStats(cls = null) {
  const total = { n: 0, tracks: 0, saved: 0, sec: 0, first: null };
  const sites = new Map(), countries = new Map(), years = new Map();
  const add = (p) => {
    const t = JSON.parse(p.sums || '{}');
    total.n += t.n || 0; total.tracks += t.tracks || 0; total.saved += t.saved || 0; total.sec += t.sec || 0;
    if (t.first && (!total.first || t.first < total.first)) total.first = t.first;
    if (p.hidden) return;
    const { s = {}, m = [] } = JSON.parse(p.months || '{}');
    for (const [sid, c, ym, starts, sec, km] of m) {
      if (cls && c !== cls) continue;
      const name = s[sid]?.[0] || 'Ukjent', country = s[sid]?.[1] || '', year = /^\d{4}/.test(ym) && !ym.startsWith('0000') ? ym.slice(0, 4) : null, month = +ym.slice(5, 7);
      let x = sites.get(name);
      if (!x) sites.set(name, x = { name, n: 0, km: 0, m: new Array(12).fill(0), y: {}, pilots: new Set() });
      x.n += starts; x.km = Math.max(x.km, km || 0); x.pilots.add(p.id);
      if (month >= 1 && month <= 12) x.m[month - 1] += starts;
      if (!year) continue;
      x.y[year] = (x.y[year] || 0) + starts;
      if (!countries.has(country)) countries.set(country, {});
      const cy = countries.get(country); cy[year] = (cy[year] || 0) + starts;
      if (!years.has(year)) years.set(year, { n: 0, sec: 0, pilots: new Set() });
      const y = years.get(year); y.n += starts; y.sec += sec || 0; y.pilots.add(p.id);
    }
  };
  const result = () => {
    const ys = [...years.keys()].sort().slice(-YEARS), row = (o) => ys.map((y) => o[y] || 0);
    return {
      total, years: ys,
      sites: [...sites.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'nb')).slice(0, SITES).map((x) => ({ ...x, y: row(x.y), pilots: x.pilots.size })),
      countries: [...countries].map(([id, o]) => ({ id, y: row(o) })).filter((c) => c.y.some(Boolean)),
      perYear: ys.map((y) => { const t = years.get(y); return { n: t.n, sec: t.sec, pilots: t.pilots.size }; }),
    };
  };
  return { add, result };
}
