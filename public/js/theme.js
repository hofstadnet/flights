// Tema: lyst, mørkt eller som systemet. Lastes i <head>, så siden ikke blinker hvit.
(function () {
  'use strict';
  const KEY = 'flylogg.theme';
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const pref = () => { try { return JSON.parse(localStorage.getItem(KEY)) || 'auto'; } catch { return 'auto'; } };
  const resolve = (p) => (p === 'auto' ? (mq.matches ? 'dark' : 'light') : p);
  function apply(p) {
    const t = resolve(p);
    const changed = document.documentElement.dataset.theme !== t;
    document.documentElement.dataset.theme = t;
    document.querySelectorAll('.theme [data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === p)));
    if (changed) window.dispatchEvent(new CustomEvent('themechange', { detail: t }));
  }
  apply(pref());
  mq.addEventListener('change', () => apply(pref()));
  window.Theme = {
    set(p) { localStorage.setItem(KEY, JSON.stringify(p)); apply(p); },
    pref, apply: () => apply(pref()),
    css: (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
  };
})();
