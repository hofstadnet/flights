// Personlige milepæler på Oversikt: timer, turer, starter, XC-distanse, startsteder og en sesong med turer hver måned.
// Regnes ut i nettleseren fra egne turer, og lagres ikke. Egen fil, så den kan testes uten resten av appen
// (tests/unit/milestones.test.mjs).
(function (root) {
  'use strict';

  // Tersklene for hver type. Rekkefølgen er den milepælene vises i når flere nås samme dag.
  const STEPS = {
    hours: [10, 25, 50, 100, 250, 500, 1000],
    flights: [1, 10, 50, 100, 250, 500, 1000],
    starts: [100, 500, 1000],
    xc: [10, 25, 50, 100, 200],
    sites: [5, 10, 25, 50, 100],
  };
  const TITLE = {
    hours: (n) => `${n} timer i lufta`,
    flights: (n) => (n === 1 ? 'Første tur i loggen' : `${n} turer`),
    starts: (n) => `${n} starter`,
    xc: (n) => `Første tur over ${n} km`,
    sites: (n) => `${n} startsteder`,
  };
  const UNIT = { hours: 't', flights: 'turer', starts: 'starter', xc: 'km', sites: 'startsteder' };

  const xcKm = (f) => (f.stats && f.stats.score && Number.isFinite(f.stats.score.km) ? f.stats.score.km : 0);
  // Datoer uten dag eller måned (fra kilden) sorteres først i året eller måneden
  const byDate = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.start || 0) - (b.start || 0);

  /**
   * Milepælene for turene: `done` (nådd, med datoen og turen som tok den over), og `next` (den neste for hver type,
   * med hvor langt det er igjen). Bare turer med gyldig dato teller.
   */
  function milestones(flights) {
    const list = (flights || []).filter((f) => f && /^\d{4}-\d{2}-\d{2}/.test(f.date || '')).sort(byDate);
    const have = { hours: 0, flights: 0, starts: 0, xc: 0, sites: 0 };
    const at = { hours: 0, flights: 0, starts: 0, xc: 0, sites: 0 }; // indeksen i STEPS for neste terskel
    const sites = new Set(), done = [];
    const months = new Map(); // år → måneder med turer
    let fullYear = null;
    const check = (kind, f) => {
      while (at[kind] < STEPS[kind].length && have[kind] >= STEPS[kind][at[kind]]) {
        const n = STEPS[kind][at[kind]];
        done.push({ id: `${kind}-${n}`, kind, n, title: TITLE[kind](n), date: f.date, flight: f.id });
        at[kind]++;
      }
    };
    for (const f of list) {
      have.flights++;
      have.hours += (Number(f.duration) || 0) / 3600;
      have.starts += Math.max(1, Number(f.starts) || 1);
      have.xc = Math.max(have.xc, xcKm(f));
      if (f.siteId) sites.add(f.siteId);
      have.sites = sites.size;
      for (const k of Object.keys(STEPS)) check(k, f);
      const y = f.date.slice(0, 4), m = f.date.slice(5, 7);
      if (m !== '00') {
        if (!months.has(y)) months.set(y, new Set());
        months.get(y).add(m);
        if (!fullYear && months.get(y).size === 12) {
          fullYear = y;
          done.push({ id: 'year-' + y, kind: 'year', n: 12, title: `Turer hver måned i ${y}`, date: f.date, flight: f.id });
        }
      }
    }
    const next = Object.keys(STEPS).filter((k) => at[k] < STEPS[k].length).map((k) => {
      const n = STEPS[k][at[k]], v = k === 'hours' ? Math.floor(have[k] * 10) / 10 : have[k];
      return { id: `${k}-${n}`, kind: k, n, title: TITLE[k](n), have: v, need: n, unit: UNIT[k], share: Math.min(1, v / n) };
    }).sort((a, b) => b.share - a.share);
    return { done, next };
  }

  root.Milestones = { milestones, STEPS };
})(typeof window !== 'undefined' ? window : globalThis);
