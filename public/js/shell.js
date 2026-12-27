// Det felles toppfeltet og menyen fra fellespakken i Konto (hofstadnet/account, public/shell/v1/), lastet fra siden selv
// som konto/shell/v1/shell.js over bindingen (src/konto.js). Samme mønster som Status og Været.
//
// - Menypunktene er de samme som api/produkt/v1/meny (src/produkt.js) gir den innloggede, i de samme gruppene som
//   Flyloggs egen sidemeny. Svarer menyen ikke, står Flyloggs egen sidemeny og menylinja nederst som før.
// - Forsiden (#login, uten innlogging eller tilgang) får bare toppfeltet. Da svarer ikke menyen (Access står foran
//   api/), så toppfeltet legges inn først når siden har vist forsiden, og aldri når den viser appen.
// - Svarer ikke Konto, får siden tomme filer (og en mountShell som ikke gjør noe), og det gamle står igjen.
// - Med det felles toppfeltet står det som var nederst i sidemenyen og ikke er i menyen (Innstillinger, Personvern og
//   Logg ut), i bunnteksten (#app-foot).
// - Driftsprikken er Flyloggs egen helsesjekk (api/v1/health): ok eller noe som ikke virker. Under den samlede siden
//   (/flylogg/ på app.hofstad.net) stoppes api/v1/, så der vises ingen prikk.
// Adressene regnes fra siden (document.baseURI), fordi denne fila ligger under v/<sum>/ i bygget (scripts/dist.mjs).

const at = (p) => new URL(p, document.baseURI).href;

async function getJson(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 1500);
  try {
    const r = await fetch(url, { credentials: 'same-origin', redirect: 'manual', signal: ctl.signal, headers: { Accept: 'application/json' } });
    return r.ok ? await r.json() : null;
  } catch { return null; } finally { clearTimeout(t); }
}

async function health() {
  const r = await getJson(at('api/v1/health'));
  return r == null ? undefined : r.ok ? 'ok' : 'degraded';
}

// Venter til siden har valgt mellom forsiden og appen (app.js). Gir true for forsiden.
function showsFront() {
  const front = document.querySelector('#login'), app = document.querySelector('#app');
  if (!front || !app) return Promise.resolve(false);
  const now = () => (!front.hidden ? true : !app.hidden ? false : null);
  if (now() !== null) return Promise.resolve(now());
  return new Promise((done) => {
    const obs = new MutationObserver(() => { const v = now(); if (v !== null) { obs.disconnect(); done(v); } });
    obs.observe(front, { attributes: true, attributeFilter: ['hidden'] });
    obs.observe(app, { attributes: true, attributeFilter: ['hidden'] });
  });
}

async function mount(items) {
  let mod;
  try { mod = await import(at('konto/shell/v1/shell.js')); } catch { return false; }
  if (typeof mod.mountShell !== 'function') return false;
  const inApp = /^\/flylogg\//.test(location.pathname);
  try { await mod.mountShell({ part: 'flylogg', items, ...(inApp ? {} : { health }), root: at('./') }); } catch { /* sjekkes under */ }
  // Den tomme reserven fra src/konto.js gjør ingenting: da står det gamle igjen
  return document.body.classList.contains('hn-shell');
}

async function start() {
  if (!document.querySelector('[data-hn-top]')) return;
  const menu = await getJson(at('api/produkt/v1/meny'));
  const items = Array.isArray(menu?.items) ? menu.items : [];
  if (!items.length) {
    // Forsiden har ingen sidemeny, så toppfeltet skal vises også på PC
    if (await showsFront() && await mount([])) document.body.classList.remove('hn-has-side');
    return;
  }
  if (!(await mount(items))) return;
  document.querySelector('#app-foot')?.removeAttribute('hidden');
  window.dispatchEvent(new CustomEvent('hnshell'));
}

start();
