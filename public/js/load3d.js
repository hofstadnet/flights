// Henter koden til 3D-visningen (three.js og view3d.js) først når den trengs, så de andre sidene slipper den.
// Filene og rekkefølgen står i js/security.js, som bare slipper gjennom akkurat disse adressene (Trusted Types).
(function () {
  'use strict';
  const files = Safe.scripts3d, done = new Set();
  let job = null;
  const hint = (rel) => {
    for (const href of files) {
      if (done.has(href)) continue;
      const l = document.createElement('link');
      l.rel = rel; if (rel === 'preload') l.as = 'script'; l.href = href;
      l.onload = l.onerror = () => l.remove();
      document.head.append(l);
    }
  };
  const run = (src) => new Promise((res, rej) => {
    const s = document.createElement('script');
    s.onload = () => { s.remove(); done.add(src); res(); };
    s.onerror = () => { s.remove(); rej(new Error('Fikk ikke hentet ' + src)); };
    s.src = src;
    document.head.append(s);
  });
  // Filene hentes samtidig (preload), men kjøres én om gangen i rekkefølge. Koden lastes bare én gang: flere kall deler
  // samme henting. Feiler en fil, avvises løftet, og neste kall fortsetter fra den.
  window.load3D = () => {
    job = job || (async () => {
      hint('preload');
      for (const f of files) if (!done.has(f)) await run(f);
    })().catch((e) => { job = null; throw e; });
    return job;
  };
  // Henter filene på forhånd når nettleseren ikke har annet å gjøre, uten å kjøre dem. Ikke når brukeren sparer data.
  let hinted = false;
  window.prefetch3D = () => {
    if (hinted || job || navigator.connection?.saveData) return;
    hinted = true;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 2000));
    idle(() => { if (!job) hint('prefetch'); });
  };
})();
