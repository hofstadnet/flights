// Vern mot innsatt kode (XSS). Lastes rett etter DOMPurify og før all annen kode.
//
// Content-Security-Policy (public/_headers) krever Trusted Types: innerHTML, outerHTML, insertAdjacentHTML o.l.
// godtar ikke vanlig tekst. Policyen «default» under tar imot all HTML som settes inn på siden, også fra Leaflet,
// og renser den med DOMPurify: skript, hendelsesattributter (onclick o.l.), javascript:-adresser og andre farlige
// konstruksjoner fjernes, uansett om dataene kom fra brukeren, kilden eller et API.
// Skript fra tekst lages aldri. De eneste skriptadressene som godtas, er filene til 3D-visningen (SCRIPTS_3D), som hentes
// først når de trengs (js/load3d.js), og service workeren /sw.js for «del til» (beslutning 0019).
//
// CSP forbyr også style-attributter (style-src 'self'). style="…" gjøres om til data-style="…" før rensingen, og etter
// innsettingen setter koden under verdiene med CSSOM (element.style), som CSP tillater. Bare egenskapene i STYLE_OK
// slippes gjennom, og verdier med url(), expression, @import, kommentarer eller escape-tegn forkastes.
(function () {
  'use strict';
  const purify = window.DOMPurify;
  if (!purify || !purify.isSupported) throw new Error('DOMPurify mangler. Siden kan ikke vise HTML trygt.');

  const STYLE_OK = /^(--[a-z0-9-]{1,30}|background|background-color|color|width|height|left|top|transform|font-family)$/;
  const BAD_VALUE = /url\s*\(|expression|@import|\/\*|\\|javascript:|[<>{};]/i;

  function cleanStyle(text) {
    const out = [];
    for (const decl of String(text).split(';')) {
      const i = decl.indexOf(':');
      if (i < 0) continue;
      const prop = decl.slice(0, i).trim().toLowerCase();
      const value = decl.slice(i + 1).trim();
      if (!STYLE_OK.test(prop) || !value || value.length > 200 || BAD_VALUE.test(value)) continue;
      out.push(prop + ':' + value);
    }
    return out.join(';');
  }

  // style-attributter fjernes alltid. data-style (omgjort fra style før rensingen, se toData) får bare de
  // godkjente egenskapene.
  purify.addHook('uponSanitizeAttribute', (node, data) => {
    if (data.attrName === 'style') { data.keepAttr = false; return; }
    if (data.attrName !== 'data-style') return;
    const clean = cleanStyle(data.attrValue);
    if (clean) data.attrValue = clean; else data.keepAttr = false;
  });
  // Lenker som åpner nye vinduer får alltid noopener.
  purify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A' && node.getAttribute('target') === '_blank') node.setAttribute('rel', 'noopener noreferrer');
  });

  // Gjør style="…" om til data-style="…" før DOMPurify leser HTML-en. Ellers bryter selve lesingen CSP (style-src-attr)
  // og gir en feilmelding i konsollen. Tekst fra brukeren er alltid escapet (esc i js/format.js), så mønsteret kan bare
  // treffe attributter i malene.
  const toData = (html) => String(html).replace(/(\s)style(\s*=\s*["'])/gi, '$1data-style$2');

  // Skjemaene i malene sendes alltid med JavaScript (onsubmit), aldri til en adresse: action og formaction fjernes, så et
  // skjema i tekst som slapp gjennom, ikke kan sende noe. CSP-en har i tillegg form-action 'self', og API-et krever X-Flylogg.
  const CONFIG = { ADD_ATTR: ['target', 'data-style'], FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'base', 'meta', 'link'], FORBID_ATTR: ['action', 'formaction'] };

  // Filene til 3D-visningen, i rekkefølgen de må kjøres. Adressen må være nøyaktig lik en av disse.
  const SCRIPTS_3D = Object.freeze(['vendor/three/three.min.js', 'vendor/three/OrbitControls.js', 'vendor/three/LineSegmentsGeometry.js',
    'vendor/three/LineGeometry.js', 'vendor/three/LineMaterial.js', 'vendor/three/LineSegments2.js', 'vendor/three/Line2.js', 'js/view3d.js']);

  const SERVICE_WORKER = 'sw.js';

  if (window.trustedTypes && window.trustedTypes.createPolicy) {
    window.trustedTypes.createPolicy('default', {
      createHTML: (html) => purify.sanitize(toData(html), CONFIG),
      createScript: () => null,
      // og service workeren for «del til» (sw.js, beslutning 0019), som bare registreres fra denne faste adressen
      createScriptURL: (url) => (SCRIPTS_3D.includes(url) || url === SERVICE_WORKER ? url : null),
    });
  }

  function applyStyles(root) {
    const list = root.querySelectorAll ? root.querySelectorAll('[data-style]') : [];
    const all = root.hasAttribute && root.hasAttribute('data-style') ? [root, ...list] : list;
    for (const el of all) {
      const text = cleanStyle(el.getAttribute('data-style'));
      el.removeAttribute('data-style');
      for (const decl of text.split(';')) {
        const i = decl.indexOf(':');
        if (i > 0) el.style.setProperty(decl.slice(0, i), decl.slice(i + 1));
      }
    }
  }
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) applyStyles(n);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Sporfiler (KML, GPX) leses med DOMParser som XML. parseFromString er også et Trusted Types-sluk, så uten egen
  // policy ville «default» rense XML-en som HTML med DOMPurify og fjerne alle punktene. Policyen «xml» er lukket her
  // inne og brukes bare til application/xml: et XML-dokument fra DOMParser settes aldri inn på siden og kjører ingen
  // skript.
  const xmlPolicy = window.trustedTypes && window.trustedTypes.createPolicy ? window.trustedTypes.createPolicy('xml', { createHTML: (s) => s }) : null;
  const parseXML = (text) => new DOMParser().parseFromString(xmlPolicy ? xmlPolicy.createHTML(String(text)) : String(text), 'application/xml');

  // For kode som bygger HTML-tekst selv (f.eks. til Leaflet): samme rensing som policyen.
  window.Safe = { html: (s) => purify.sanitize(toData(String(s)), CONFIG), applyStyles, parseXML, scripts3d: SCRIPTS_3D };
})();
