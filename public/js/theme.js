// Tema: lyst, mørkt eller som systemet. Lastes i <head>, så siden ikke blinker hvit.
// Mørkt er standard, som på de andre sidene på domenet. Den som har valgt selv, beholder valget.
// Valget deles med Været, Status og hofstad.net gjennom informasjonskapselen hn_visning (light, dark eller auto)
// på hele domenet. Den settes bare når man velger, og går foran det som er lagret lokalt, fordi den er det siste
// valget på en av sidene. Samme regel i flights (public/js/theme.js), wx og status (public/theme.js) og
// hofstadnet-web (public/theme.js og src/scripts/theme.js). Endres i alle.
// Design: «Flylogg» (standard) eller «Fjord» (public/design-fjord.css). Settes som data-design på <html>.
(function () {
  'use strict';
  const KEY = 'flylogg.theme';
  const DESIGN_KEY = 'flylogg.design';
  const DESIGNS = ['flylogg', 'fjord'];
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const PREFS = ['light', 'dark', 'auto'];
  const COOKIE = 'hn_visning';
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } };
  const shared = () => { const m = /(?:^|;\s*)hn_visning=(\w+)/.exec(document.cookie || ''); return m && PREFS.includes(m[1]) ? m[1] : null; };
  // Hele domenet: flights.hofstad.net gir hofstad.net. Lokalt (localhost, IP-adresser) bare verten selv.
  const domain = () => {
    const h = location.hostname || '';
    if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':')) return '';
    const parts = h.split('.');
    return parts.length >= 3 ? parts.slice(1).join('.') : h;
  };
  const share = (p) => {
    let c = `${COOKIE}=${p}; Path=/; Max-Age=31536000; SameSite=Lax`;
    if (location.protocol === 'https:') c += '; Secure';
    const d = domain();
    if (d) c += `; Domain=${d}`;
    document.cookie = c;
  };
  const pref = () => { const s = shared(); if (s) return s; const p = read(KEY, 'dark'); return PREFS.includes(p) ? p : 'dark'; };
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
  // Tilbake til en fane som var åpen: ta med et valg som er gjort på en annen side i mellomtiden
  window.addEventListener('pageshow', () => apply(pref()));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apply(pref()); });
  window.Theme = {
    set(p) {
      if (!PREFS.includes(p)) return;
      try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* gjelder til siden lukkes */ }
      share(p); apply(p);
    },
    setDesign(d) { if (!DESIGNS.includes(d)) return; localStorage.setItem(DESIGN_KEY, JSON.stringify(d)); apply(pref()); },
    pref, design, apply: () => apply(pref()),
    css: (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
  };
})();
