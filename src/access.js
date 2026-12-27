// Innlogging med Cloudflare Access.
//
// Access står foran /api/ på flights.hofstad.net (se infra/ og beslutning 0006), unntatt /api/v1 og /api/mcp, som har
// egne tokens. Forsiden, personvernsiden og de statiske filene er åpne og har ingen brukerdata. Bare de som slipper
// gjennom policyen, når API-et. Workeren stoler likevel ikke bare på at Access står foran: hver forespørsel må ha en
// gyldig JWT fra Access i
// hodet Cf-Access-Jwt-Assertion. Signaturen sjekkes mot de offentlige nøklene til teamet, og utsteder (iss),
// mottaker (aud, Access-appen) og utløp (exp) sjekkes.
//
// E-postadressen i JWT-en kobles til en bruker (beslutning 0005 og 0008):
// - Eieren: OWNER_EMAIL gir brukeren OWNER_ID.
// - Andre: bare adressene i ALLOWED_USERS og tilgangene eieren har gitt i appen (tabellen access_invites, lagret som
//   SHA-256 av adressen) slipper inn. De får en tilfeldig bruker-id første gang, og koblingen lagres som SHA-256 av
//   adressen i user_emails, ikke selve adressen.
// Access slipper inn alle som logger inn med Google (beslutning 0008), så det er her tilgangen avgjøres.
// Alle verdiene er hemmeligheter (wrangler secret). Ingen e-postadresser står i koden eller i repoet.

import { loadSources, pick as cfgAt } from './sources.js';
import { CLUB_ID, ensureClub } from './club.js';
import { fetchOut } from './outbound.js';

const CERT_TTL_MS = 60 * 60 * 1000;
let certCache = { at: 0, team: '', keys: new Map() };

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function keysFor(team, kid) {
  const now = Date.now();
  if (certCache.team !== team || now - certCache.at > CERT_TTL_MS || (kid && !certCache.keys.has(kid))) {
    const r = await fetchOut(`https://${team}/cdn-cgi/access/certs`, {}, { ms: 5000 });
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
  // ACCESS_AUD kan være flere mottakere skilt med komma, så samme tjeneste godtar innlogging fra flere Access-apper.
  const allowed = String(aud).split(',').map((x) => x.trim()).filter(Boolean);
  if (payload.iss !== `https://${team}` || !auds.some((x) => allowed.includes(x))) return null;
  if (typeof payload.exp !== 'number' || payload.exp < now) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > now + 60) return null;
  return typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
}

export const EMAIL = /^[^@\s=;]+@[^@\s=;]+\.[^@\s=;]+$/;

/**
 * Tilgangslisten fra ALLOWED_USERS: adresser skilt med semikolon eller linjeskift, hver med navn etter «=» og klubb
 * etter «|» om ønsket, f.eks. «ola@example.com=Ola Nordmann|klubba; kari@example.com». Gir et Map fra adresse (små
 * bokstaver) til { name, club }. Klubben er en kort id (små bokstaver, tall og bindestrek). Uten klubb er brukeren ikke
 * medlem, og ser ikke turer med synligheten «Klubben».
 */
export function allowedUsers(env) {
  const map = new Map();
  for (const part of String(env.ALLOWED_USERS || '').split(/[;\n]/)) {
    const i = part.indexOf('=');
    const email = (i < 0 ? part : part.slice(0, i)).trim().toLowerCase();
    if (!EMAIL.test(email)) continue;
    const [rawName, rawClub] = (i < 0 ? '' : part.slice(i + 1)).split('|');
    const name = (rawName || '').trim().slice(0, 80), club = (rawClub || '').trim().toLowerCase();
    map.set(email, { name: name || null, club: CLUB_ID.test(club) ? club : null });
  }
  return map;
}

/** SHA-256 av adressen (små bokstaver): det som lagres i stedet for selve adressen. */
export const emailHash = (email) => sha256(String(email).trim().toLowerCase());
/** En forkortet adresse som eieren kjenner igjen, uten å lagre hele: «o…@example.com». */
export const emailHint = (email) => { const [local, domain] = String(email).trim().toLowerCase().split('@'); return `${local.slice(0, 1)}…@${domain}`.slice(0, 80); };

const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('');
/** Lista i ALLOWED_USERS uten eieren, som har tilgang uansett. */
export const listedUsers = (env) => [...allowedUsers(env)].filter(([email]) => email !== String(env.OWNER_EMAIL || '').toLowerCase());

/** Brukerne som kan logge inn, utenom eieren: adressen står i ALLOWED_USERS eller har fått tilgang i appen. */
export async function usersWithAccess(env) {
  const listed = await Promise.all(listedUsers(env).map(([email]) => emailHash(email)));
  const { results } = await env.DB.prepare(`SELECT DISTINCT user_id FROM user_emails WHERE email_hash IN (SELECT email_hash FROM access_invites)
    OR email_hash IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(listed)).all();
  return new Set(results.map((x) => x.user_id));
}

/**
 * Har adressen tilgang til Flylogg? For værtjenesten, som spør over service binding (FlightsAccess i worker.js), så
 * det bare finnes én tilgangsliste. Endrer ingenting og oppretter ingen bruker. Gir bare ja eller nei.
 */
export async function emailHasAccess(env, email) {
  email = String(email || '').trim().toLowerCase();
  if (!email.includes('@')) return false;
  if (env.OWNER_EMAIL && email === String(env.OWNER_EMAIL).toLowerCase()) return true;
  if (allowedUsers(env).has(email)) return true;
  const inv = await env.DB.prepare('SELECT 1 AS ok FROM access_invites WHERE email_hash = ?').bind(await emailHash(email)).first();
  if (inv) return true;
  return !!(await kontoAccess(env, email));
}

// Den felles kontoen (hofstadnet/account) over service binding ACCOUNT. Gir svaret fra Konto når personen har tilgang
// til Flylogg, ellers null. Et ja huskes høyst 60 s, et nei ikke. Feil eller ok: false gir null: da slipper bare eieren
// og de gamle listene inn, aldri flere. De gamle listene (ALLOWED_USERS, access_invites) fjernes når alle er flyttet.
const KONTO_TTL_MS = 60 * 1000;
const kontoCache = new Map();
/** Bare for testene. */
export const clearKontoCache = () => kontoCache.clear();
export async function kontoAccess(env, email) {
  if (!env.ACCOUNT?.access) return null;
  email = String(email || '').trim().toLowerCase();
  const hit = kontoCache.get(email);
  if (hit && Date.now() - hit.at < KONTO_TTL_MS) return hit.r;
  let r;
  try { r = await env.ACCOUNT.access(email, 'flylogg'); } catch { return null; }
  if (!r?.ok || !r.allowed) { kontoCache.delete(email); return null; }
  if (kontoCache.size > 500) kontoCache.clear();
  kontoCache.set(email, { at: Date.now(), r });
  return r;
}

/** Har brukeren fortsatt tilgang? Brukes for tokener, som ikke går gjennom innloggingen. */
export const hasAccess = async (env, userId) => (!!env.OWNER_ID && userId === env.OWNER_ID) || (await usersWithAccess(env)).has(userId);

const newId = () => 'u' + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12);

const USER_SQL = 'SELECT u.*, c.short AS club_short FROM users u LEFT JOIN clubs c ON c.id = u.club WHERE u.id = ?';

// Oppretter brukeren første gang, og holder klubbmedlemskapet i takt med tilgangslisten (undefined: røres ikke).
async function ensureUser(env, id, name, club) {
  let row = await env.DB.prepare(USER_SQL).bind(id).first();
  if (!row) {
    await env.DB.prepare('INSERT OR IGNORE INTO users (id, name, full_name, club, provider, created_at) VALUES (?1, ?2, ?2, NULL, ?3, ?4)')
      .bind(id, name, 'Google', Date.now()).run();
    row = await env.DB.prepare(USER_SQL).bind(id).first();
  }
  if (row && club !== undefined && row.club !== club) {
    await ensureClub(env.DB, club);
    await env.DB.prepare('UPDATE users SET club = ?2 WHERE id = ?1').bind(id, club).run();
    row = await env.DB.prepare(USER_SQL).bind(id).first();
  }
  return row;
}

/** Brukeren som hører til innloggingen, eller null. Oppretter brukeren første gang. */
export async function accessUser(req, env) {
  const email = await accessEmail(req, env);
  if (!email) return null;

  if (env.OWNER_EMAIL && env.OWNER_ID && email === String(env.OWNER_EMAIL).toLowerCase()) {
    // Klubben til eieren: OWNER_CLUB lokalt og i testene, ellers server.ownerClub i oppsettet (src/sources.js)
    const oc = String(env.OWNER_CLUB || cfgAt(await loadSources(env), 'server.ownerClub') || '');
    const club = CLUB_ID.test(oc) ? oc : undefined;
    const row = await ensureUser(env, env.OWNER_ID, env.OWNER_NAME || env.OWNER_ID, club);
    return row && { ...row, provider: 'Google' };
  }

  // Tilgangslisten i GitHub, ellers en tilgang eieren har gitt i appen
  const hash = await sha256(email);
  let entry = allowedUsers(env).get(email);
  if (!entry) {
    const inv = await env.DB.prepare('SELECT name, club FROM access_invites WHERE email_hash = ?').bind(hash).first();
    if (inv) entry = { name: inv.name || null, club: CLUB_ID.test(String(inv.club || '')) ? inv.club : null };
  }
  // Ellers den felles kontoen. Klubben styres da i appen (undefined: røres ikke).
  if (!entry) {
    const k = await kontoAccess(env, email);
    if (k) entry = { name: typeof k.name === 'string' && k.name.trim() ? k.name.trim().slice(0, 80) : null, club: undefined };
  }
  if (!entry) return null;
  const { name, club } = entry;
  // INSERT OR IGNORE: kommer to forespørsler samtidig første gang, vinner den første, og begge bruker den id-en.
  await env.DB.prepare('INSERT OR IGNORE INTO user_emails (email_hash, user_id, created_at) VALUES (?1, ?2, ?3)')
    .bind(hash, newId(), Date.now()).run();
  const link = await env.DB.prepare('SELECT user_id FROM user_emails WHERE email_hash = ?').bind(hash).first();
  if (!link) return null;
  // Klubben i lista gjelder bare når den er oppgitt. Ellers styres medlemskapet i appen (Innstillinger › Brukere).
  let row = await ensureUser(env, link.user_id, name || email.split('@')[0], club || undefined);
  if (row && name && row.full_name !== name) {
    await env.DB.prepare('UPDATE users SET name = ?2, full_name = ?2 WHERE id = ?1').bind(row.id, name).run();
    row = { ...row, name, full_name: name };
  }
  return row && { ...row, provider: 'Google' };
}

/** Lokal utvikling: testbrukerne og den falske innloggingen finnes bare på localhost med DEV_LOGIN=1. */
export const isDev = (env, url) => env.DEV_LOGIN === '1' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
