// Små hjelpere for siden, felles for js/app.js og filene som deles ut av den: oppslag i DOM, korte meldinger (toast) og
// nøkkeltall (kpi). Andre del av oppdelingen av app.js, etter js/format.js.
(function (root) {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  // Teksten i #toast settes like etter at elementet vises, så role="status" leses opp
  function toast(msg) {
    const t = $('#toast'); clearTimeout(toast.s); clearTimeout(toast.h);
    t.textContent = ''; t.hidden = false; toast.s = setTimeout(() => { t.textContent = msg; }, 30);
    toast.h = setTimeout(() => (t.hidden = true), 3500);
  }
  // Nøkkeltall: label, verdi og undertekst er ferdig HTML (escapet av den som kaller)
  const kpi = (label, value, sub) => `<div class="kpi"><div class="kpi-l">${label}</div><div class="kpi-v">${value}</div><div class="kpi-s">${sub || ''}</div></div>`;
  root.UI = { $, $$, toast, kpi };
})(typeof window !== 'undefined' ? window : globalThis);
