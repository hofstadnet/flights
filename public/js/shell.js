// Det felles toppfeltet og menyen fra fellespakken i Konto (hofstadnet/account, public/shell/v1/), lastet fra siden selv
// som konto/shell/v1/shell.js over bindingen (src/konto.js). Samme mønster som Status og Været.
//
// - Menypunktene er de samme som api/produkt/v1/meny (src/produkt.js) gir den innloggede. Uten innlogging eller tilgang
//   gir den ingen punkter, og da står Flyloggs egen sidemeny og menylinja nederst som før.
// - Svarer ikke Konto, får siden tomme filer (og en mountShell som ikke gjør noe), og den gamle menyen står igjen.
// - Med det felles toppfeltet står det som var i sidemenyen og ikke er i menyen (Søk, Konkurranser, Innstillinger,
//   Personvern og Logg ut), i bunnteksten (#app-foot).
// - Driftsprikken er Flyloggs egen helsesjekk (api/v1/health): ok eller noe som ikke virker.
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

async function start() {
  if (!document.querySelector('[data-hn-top]')) return;
  const menu = await getJson(at('api/produkt/v1/meny'));
  const items = Array.isArray(menu?.items) ? menu.items : [];
  if (!items.length) return;
  let mod;
  try { mod = await import(at('konto/shell/v1/shell.js')); } catch { return; }
  if (typeof mod.mountShell !== 'function') return;
  try { await mod.mountShell({ part: 'flylogg', items, health, root: at('./') }); } catch { /* sjekkes under */ }
  // Den tomme reserven fra src/konto.js gjør ingenting: da står den gamle menyen igjen
  if (!document.body.classList.contains('hn-shell')) return;
  document.querySelector('#app-foot')?.removeAttribute('hidden');
  window.dispatchEvent(new CustomEvent('hnshell'));
}

start();
