// Oppsettet for tjenestene siden henter fra (kartfliser, stedsnavn, høyde, vær, kildene for turer og startsteder), fra
// /sources.json. Adressene, navnene og krediteringene står ikke i koden, bare i oppsettet hos Workeren (src/sources.js,
// docs/kilder.md). Mangler en del, gir oppslagene null, og siden viser det uten den delen.
(function () {
  'use strict';
  let cfg = {};
  const ready = fetch('/sources.json', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : {}))
    .then((j) => { cfg = j && typeof j === 'object' ? j : {}; })
    .catch(() => { /* uten nett: siden virker uten kildene */ });

  const get = (path) => String(path).split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), cfg);
  // Fyller inn {navn} i en mal. Tall og tekst settes inn som de er, så den som kaller, koder dem.
  const fill = (tpl, vars = {}) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

  window.Src = {
    ready,
    get,
    /** Adressen fra malen på stien (f.eks. «geo.names»), eller null når den mangler. */
    url(path, vars) { const t = get(path + '.url') ?? (typeof get(path) === 'string' ? get(path) : null); return t ? fill(t, vars) : null; },
    /** Navnet på kilden som vises i siden, eller reserven. */
    label(path, fallback = 'kilden') { return get(path + '.label') || fallback; },
    /** Krediteringen for kartet eller oppslaget, eller tom tekst. */
    attr(path) { return get(path + '.attr') || ''; },
    has(path) { return get(path) != null; },
    fill,
  };
})();
