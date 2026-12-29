// Flylogg: startstedene i registeret og egne startsteder.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';

// ---------- Flysteder (startstedsregisteret til klubben) ----------
// Startstedene og landingene i registeret (register.sites i oppsettet for kildene, js/sources.js). Navnet og
// lisensen vises fra oppsettet (register.label, credits).
const REGISTER = window.Src.get('register.sites') || [];
const LAUNCHES = [], LANDINGS = [], SITE_IDS = [];
// Egne flysteder (fra kartdataene, filnavn eller stedsnavn) ligger i localStorage. extra = forslag under import.
function loadSites(extra = []) {
  LAUNCHES.length = 0; LANDINGS.length = 0; SITE_IDS.length = 0;
  for (const x of [...REGISTER, ...Store.LS.get('sites', []), ...Store.sharedSites, ...extra]) (x.kind === 'landing' ? LANDINGS : LAUNCHES).push(x);
  SITE_IDS.push(...new Set(LAUNCHES.map((x) => x.site)));
}
loadSites();
const isCustomSite = (id) => !!(LAUNCHES.find((x) => x.site === id) || {}).custom;
const siteName = (id) => (LAUNCHES.find((s) => s.site === id) || {}).siteName || id || 'Ukjent';
const siteMain = (id) => LAUNCHES.find((s) => s.site === id && s.main) || LAUNCHES.find((s) => s.site === id);
// Våre navn på startene hos kilden (src/startnames.js): navnet hos kilden → [vårt navn, kommune eller område].
// Mellomlagres i 6 timer. Navnet hos kilden står fortsatt på stedssiden og brukes til søk og kobling.
let START_NAMES = Store.LS.get('startNames', null)?.names || {};
const startLabel = (n) => (n && START_NAMES[n]?.[0]) || n;
const startArea = (n) => (n && START_NAMES[n]?.[1]) || null;
(async () => {
  const c = Store.LS.get('startNames', null);
  if (c && Date.now() - c.at < 6 * 3600e3) return;
  try { const r = await Store.places.names(); START_NAMES = r.names || {}; Store.LS.set('startNames', { at: Date.now(), names: START_NAMES }); } catch { /* uten innlogging eller nett: navnene hos kilden */ }
})();
function nearest(list, p, maxM) {
  let best = null, bd = Infinity;
  for (const s of list) { const d = Analysis.dist(p, s); if (d < bd) { bd = d; best = s; } }
  return bd <= maxM ? { ...best, distance: bd } : null;
}

export { REGISTER, LAUNCHES, LANDINGS, SITE_IDS, loadSites, isCustomSite, siteName, siteMain, START_NAMES, startLabel, startArea, nearest };
