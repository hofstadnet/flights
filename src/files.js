import { legacyFile, pageWithCsp, sourcesFile } from './sources.js';

// Skript og stilark ligger under /v/<sum av innholdet>/ og kan være i nettleseren i et år (scripts/dist.mjs, public/_headers).
// Cloudflare leverer dem uten å spørre Workeren. Hit kommer bare adresser som ikke finnes: en fane som ble åpnet før siste
// publisering, eller et besøk midt i en. De får filen slik den er nå, fra den vanlige adressen, som ikke mellomlagres.
//
// POST /del er «del til» fra en annen app (beslutning 0019). Service workeren i nettleseren tar imot filene og når aldri
// hit. Kommer forespørselen likevel (service workeren er ikke installert ennå), leses ikke innholdet: siden får vite at
// delingen ikke kom fram.
//
// / og /sources.json: siden med Content-Security-Policy fra oppsettet for kildene, og selve oppsettet (src/sources.js).
export async function staticFile(req, env, url) {
  if (url.pathname === '/sources.json') return sourcesFile(env);
  if (url.pathname === '/' || url.pathname === '/index.html') return pageWithCsp(req, env);
  if (url.pathname === '/del') return new Response(null, { status: 303, headers: { Location: './#/logg/delt-tom', 'Cache-Control': 'no-store' } });
  const m = /^\/v\/[0-9a-f]{12}(\/[\w./-]+\.(?:js|css|png|woff2))$/.exec(url.pathname);
  if (m) {
    const plain = new URL(url); plain.pathname = m[1];
    const res = await env.ASSETS.fetch(new Request(plain, req));
    if (res.status !== 404) return res;
  }
  const old = !url.pathname.startsWith('/v/') && (await legacyFile(req, env, url));
  if (old) return old;
  const res = await env.ASSETS.fetch(req);
  if (!url.pathname.startsWith('/v/') || res.status === 200 || res.status === 304) return res;
  // Hodene for /v/ gjelder også en 404, og den skal aldri bli liggende
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-store');
  return out;
}
