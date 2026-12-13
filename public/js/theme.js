// Tema: lyst, mørkt eller som systemet. Lastes i <head>, så siden ikke blinker hvit.
// Design: «Flylogg» (standard) eller «Fjord» (public/design-fjord.css). Settes som data-design på <html>.
(function () {
  'use strict';
  const KEY = 'flylogg.theme';
  const DESIGN_KEY = 'flylogg.design';
  const DESIGNS = ['flylogg', 'fjord'];
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } };
  const pref = () => read(KEY, 'auto');
  const design = () => { const d = read(DESIGN_KEY, 'flylogg'); return DESIGNS.includes(d) ? d : 'flylogg'; };
  const resolve = (p) => (p === 'auto' ? (mq.matches ? 'dark' : 'light') : p);
  const mark = (sel, attr, value) => document.querySelectorAll(sel).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === value)));
  function apply(p) {
    const t = resolve(p), d = design();
    const root = document.documentElement;
    const changed = root.dataset.theme !== t || root.dataset.design !== d;
    root.dataset.theme = t;
    root.dataset.design = d;
    mark('.theme [data-theme-set]', 'themeSet', p);
    mark('[data-design-set]', 'designSet', d);
    // Grafer og 3D leser fargene når de tegnes, så de tegnes på nytt også når designet byttes
    if (changed) window.dispatchEvent(new CustomEvent('themechange', { detail: t }));
  }
  apply(pref());
  mq.addEventListener('change', () => apply(pref()));
  // Designvelgerne finnes både på de åpne sidene og i appen, så klikkene fanges her
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-design-set]');
    if (b) window.Theme.setDesign(b.dataset.designSet);
  });
  document.addEventListener('DOMContentLoaded', () => apply(pref()));
  window.Theme = {
    set(p) { localStorage.setItem(KEY, JSON.stringify(p)); apply(p); },
    setDesign(d) { if (!DESIGNS.includes(d)) return; localStorage.setItem(DESIGN_KEY, JSON.stringify(d)); apply(pref()); },
    pref, design, apply: () => apply(pref()),
    css: (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
  };
})();
