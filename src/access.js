// Innlogging med Cloudflare Access.
//
// Access står foran hele flights.hofstad.net (se infra/). Bare de som slipper gjennom policyen, når Workeren.
// Workeren stoler likevel ikke bare på at Access står foran: hver forespørsel må ha en gyldig JWT fra Access i
// hodet Cf-Access-Jwt-Assertion. Signaturen sjekkes mot de offentlige nøklene til teamet, og utsteder (iss),
// mottaker (aud, Access-appen) og utløp (exp) sjekkes.
//
// E-postadressen i JWT-en kobles til en bruker med hemmelighetene OWNER_EMAIL og OWNER_ID (wrangler secret).
// Ingen e-postadresser står i koden eller i repoet.

const CERT_TTL_MS = 60 * 60 * 1000;
let certCache = { at: 0, team: '', keys: new Map() };

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function keysFor(team, kid) {
  const now = Date.now();
  if (certCache.team !== team || now - certCache.at > CERT_TTL_MS || (kid && !certCache.keys.has(kid))) {
    const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
    if (!r.ok) throw new Error('Fikk ikke hentet nøklene til Access');
    const { keys } = await r.json();
    const map = new Map();
    for (const jwk of keys || []) {
      if (jwk.kty !== 'RSA') continue;
      map.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    }
    certCache = { at: now, team, keys: map };
  }
  return certCache.keys;
}

/** Sjekker JWT-en fra Access. Gir e-postadressen, eller null hvis den mangler eller er ugyldig. */
export async function accessEmail(req, env) {
  const team = env.ACCESS_TEAM_DOMAIN, aud = env.ACCESS_AUD;
  if (!team || !aud) return null;
  const jwt = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt || jwt.length > 8192) return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try { header = decodeJson(parts[0]); payload = decodeJson(parts[1]); } catch { return null; }
  if (header.alg !== 'RS256' || !header.kid) return null;
  const key = (await keysFor(team, header.kid)).get(header.kid);
  if (!key) return null;
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) return null;
  const now = Math.floor(Date.now() / 1000);
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (payload.iss !== `https://${team}` || !auds.includes(aud)) return null;
  if (typeof payload.exp !== 'number' || payload.exp < now) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > now + 60) return null;
  return typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
}

/** Brukeren som hører til innloggingen, eller null. Oppretter brukerraden første gang. */
export async function accessUser(req, env) {
  const email = await accessEmail(req, env);
  if (!email || !env.OWNER_EMAIL || !env.OWNER_ID) return null;
  if (email !== String(env.OWNER_EMAIL).toLowerCase()) return null;
  const id = env.OWNER_ID;
  let row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!row) {
    await env.DB.prepare('INSERT INTO users (id, name, full_name, club, provider, created_at) VALUES (?1, ?2, ?2, NULL, ?3, ?4)')
      .bind(id, env.OWNER_NAME || id, 'Google', Date.now()).run();
    row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  }
  return { ...row, provider: 'Google' };
}

/** Lokal utvikling: testbrukerne og den falske innloggingen finnes bare på localhost med DEV_LOGIN=1. */
export const isDev = (env, url) => env.DEV_LOGIN === '1' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
