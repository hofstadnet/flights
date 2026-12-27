// Overgangen til den samlede siden (docs/flytting.md og beslutning 0002 i hofstadnet/app). Når APP_REDIRECT er satt
// (navnet på delen, «flylogg»), sender flights.hofstad.net siden videre til app.hofstad.net/flylogg/ med samme
// spørring. Ruten etter # følger med av seg selv. Å ta bort APP_REDIRECT i wrangler.jsonc og publisere setter alt tilbake.
//
// Bare siden selv (/ og /index.html) sendes videre. API-et (også det åpne API-et, MCP, innloggingen og koblingen til
// appen), filene og bokmerket (js/bokmerke.js) blir. Forespørsler fra den samlede siden (overskriften X-HN-App over
// bindingen), ?egen (det som bare brukes her: tokener, administrasjon og koblingen til appen) og ?fl= (vinduet
// bokmerket åpner på egen adresse, som snakker med kilden med postMessage) sendes aldri videre.
// /sw.js svarer med en service worker som tømmer egne mellomlagre og avregistrerer seg.

export const APP_HEADER = 'X-HN-App';

/** Adressen på den samlede siden, eller null når overgangen ikke er slått på. */
export function appBase(env) {
  const part = String(env.APP_REDIRECT || '').trim();
  const origin = String(env.APP_ORIGINS || '').split(',')[0].trim();
  if (!/^[a-z][a-z0-9-]{0,30}$/.test(part) || !/^https:\/\/[a-z0-9.-]+$/.test(origin)) return null;
  return `${origin}/${part}`;
}

/** 302 til den samlede siden, en service worker som rydder, eller null når forespørselen behandles som før. */
export function appRedirect(req, env) {
  const base = appBase(env);
  if (!base || req.headers.get(APP_HEADER)) return null;
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  const url = new URL(req.url);
  // Lokalt (npm run dev og nettlesertestene) er alt som før
  if (url.searchParams.has('egen') || url.searchParams.has('fl') || url.hostname === 'localhost' || url.hostname === '127.0.0.1') return null;
  if (url.pathname === '/sw.js') return new Response(KILL_SW, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (url.pathname !== '/' && url.pathname !== '/index.html') return null;
  return new Response(null, { status: 302, headers: { Location: `${base}/${url.search}`, 'Cache-Control': 'no-store' } });
}

export const KILL_SW = `// Flylogg har flyttet til den samlede siden. Denne service workeren tømmer sine egne mellomlagre og avregistrerer seg.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.includes('flylogg')) await caches.delete(k);
  await self.registration.unregister();
})()));
`;
