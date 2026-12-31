// Kopien av turlista i nettleseren (js/store.js): endringene fra serveren (delta) lagt på kopien. Egen fil, så den kan
// testes uten resten av appen (tests/unit/flightcopy.test.mjs).
(function (root) {
  'use strict';
  // Endringene (delta) lagt på kopien: turene i revs, med den nye versjonen der den er endret. Null når kopien mangler en
  // tur eller har en annen versjon av den, så hele lista hentes (Codex F17).
  function merge(old, d) {
    const had = new Map((old.flights || []).map((f) => [f.id, f])), oldRev = new Map(old.revs || []), got = new Map(d.flights.map((f) => [f.id, f]));
    const flights = [];
    for (const [id, rev] of d.revs) {
      const f = got.get(id) || (oldRev.get(id) === rev ? had.get(id) : null);
      if (!f) return null;
      flights.push(f);
    }
    // Startstedene til andre piloter: bare de som en tur fra samme pilot fortsatt peker på, så et sted fra en tur som er
    // slettet eller ikke deles lenger, ikke blir stående i kopien
    const used = new Set(flights.filter((f) => !f.own && f.siteId).map((f) => f.siteId + '|' + f.sharedBy));
    const sites = new Map([...(old.sites || []), ...(d.sites || [])].filter((x) => used.has(x.site + '|' + x.sharedBy)).map((x) => [x.site + '|' + (x.name || ''), x]));
    return { v: d.v, mx: d.mx, flights, sites: [...sites.values()], revs: d.revs };
  }
  root.FlightCopy = { merge };
})(typeof window !== 'undefined' ? window : globalThis);
