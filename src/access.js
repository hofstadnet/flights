// Innlogging med Cloudflare Access.
//
// Access står foran /api/ på flights.hofstad.net (se infra/ og beslutning 0006), unntatt /api/v1 og /api/mcp, som har
// egne tokens. Forsiden, personvernsiden og de statiske filene er åpne og har ingen brukerdata. Bare de som slipper
// gjennom policyen, når API-et. Workeren stoler likevel ikke bare på at Access står foran: hver forespørsel må ha en
// gyldig JWT fra Access i
// hodet Cf-Access-Jwt-Assertion. Signaturen sjekkes mot de offentlige nøklene til teamet, og utsteder (iss),
// mottaker (aud, Access-appen) og utløp (exp) sjekkes.
//
// E-postadressen i JWT-en kobles til en bruker (beslutning 0005, 0008 og 0037):
// - Eieren: OWNER_EMAIL gir brukeren OWNER_ID.
// - Andre: bare de den felles kontoen (Konto, service binding ACCOUNT) sier ja til for «flylogg», slipper inn. De får en
//   tilfeldig bruker-id første gang, og koblingen lagres som SHA-256 av adressen i user_emails, ikke selve adressen.
//   Svarer ikke Konto, eller svarer den med en feil, slipper bare eieren inn.
// Access slipper inn alle som logger inn med Google (beslutning 0008), så det er her og i Konto tilgangen avgjøres.
// Alle verdiene er hemmeligheter (wrangler secret). Ingen e-postadresser står i koden eller i repoet.

import { loadSources, pick as cfgAt } from './sources.js';
import { CLUB_ID, ensureClub } from './club.js';
import { fetchOut } from './outbound.js';

const CERT_TTL_MS = 60 * 60 * 1000;
// En ukjent nøkkel-id (kid) henter nøklene på nytt høyst én gang i minuttet, så JWT-er med oppdiktede id-er ikke gir
// en henting per forespørsel. Access bytter nøkler sjelden, og den nye nøkkelen er med i lista før den tas i bruk.
const CERT_RETRY_MS = 60 * 1000;
let certCache = { at: 0, team: '', keys: new Map() }, certTried = 0;
/** Bare for testene. */
export const clearCertCache = () => { certCache = { at: 0, team: '', keys: new Map() }; certTried = 0; };

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function keysFor(team, kid) {
  const now = Date.now();
  const stale = certCache.team !== team || now - certCache.at > CERT_TTL_MS;
  const unknown = !!kid && !certCache.keys.has(kid) && now - certTried > CERT_RETRY_MS;
  if (stale || unknown) {
    certTried = now;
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

/** SHA-256 av adressen (små bokstaver): det som lagres i stedet for selve adressen. */
export const emailHash = (email) => sha256(String(email).trim().toLowerCase());
/** En forkortet adresse som eieren kjenner igjen, uten å lagre hele: «o…@example.com». */
export const emailHint = (email) => { const [local, domain] = String(email).trim().toLowerCase().split('@'); return `${local.slice(0, 1)}…@${domain}`.slice(0, 80); };

const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('');
/** Er adressen eierens (OWNER_EMAIL)? */
export const isOwnerEmail = (env, email) => !!env.OWNER_EMAIL && String(email || '').trim().toLowerCase() === String(env.OWNER_EMAIL).toLowerCase();

// Den felles kontoen (hofstadnet/account) over service binding ACCOUNT. Gir svaret fra Konto når personen har tilgang
// til Flylogg, ellers null. Et ja huskes høyst 60 s, et nei ikke. Feil eller ok: false gir null: da slipper bare eieren
// inn, aldri flere. Konto er det eneste stedet tilgangen gis (beslutning 0037).
const KONTO_TTL_MS = 60 * 1000;
const kontoCache = new Map();
/** Bare for testene. */
export const clearKontoCache = () => kontoCache.clear();
// strict: svarer ikke Konto (feil i kallet, eller ok: false), kastes en feil med status 503 i stedet for null, så siden kan
// si «får ikke sjekket tilgangen» og ikke vise seg som utlogget. Et nei fra Konto gir fortsatt null.
export async function kontoAccess(env, email, { strict = false } = {}) {
  if (!env.ACCOUNT?.access) return null;
  email = String(email || '').trim().toLowerCase();
  const hit = kontoCache.get(email);
  if (hit && Date.now() - hit.at < KONTO_TTL_MS) return hit.r;
  let r;
  const down = () => { if (strict) throw Object.assign(new Error('Får ikke sjekket tilgangen akkurat nå. Prøv igjen om litt.'), { status: 503, konto: true }); return null; };
  try { r = await env.ACCOUNT.access(email, 'flylogg'); } catch { return down(); }
  if (!r?.ok) { kontoCache.delete(email); return down(); }
  if (!r.allowed) { kontoCache.delete(email); return null; }
  if (kontoCache.size > 500) kontoCache.clear();
  kontoCache.set(email, { at: Date.now(), r });
  return r;
}

/**
 * Har brukeren tilgang uten innloggingen? Brukes for de gamle fll_-tokenene, som ikke går gjennom Access eller Konto.
 * Bare eieren: tilgangen til andre avgjøres i Konto ved innloggingen, og tokener til dem gis der (hn_-tokener).
 */
export const hasAccess = async (env, userId) => !!env.OWNER_ID && userId === env.OWNER_ID;

const newId = () => 'u' + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12);

const USER_SQL = 'SELECT u.*, c.short AS club_short FROM users u LEFT JOIN clubs c ON c.id = u.club WHERE u.id = ?';

// Oppretter brukeren første gang. club: klubben til eieren fra oppsettet (undefined: røres ikke).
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
  let email = await accessEmail(req, env);
  // Bare lokalt (wrangler dev uten DEV_LOGIN): testbrukeren i DEV_USER (.dev.vars) går gjennom eieren eller Konto som en
  // ekte innlogging, så tilgangen og nivået kan prøves med alle tjenestene. Som i src/konto.js, wx og Status.
  if (!email && env.DEV_USER && localHost(req)) email = String(env.DEV_USER).trim().toLowerCase();
  if (!email) return null;

  if (env.OWNER_EMAIL && env.OWNER_ID && email === String(env.OWNER_EMAIL).toLowerCase()) {
    // Klubben til eieren: OWNER_CLUB lokalt og i testene, ellers server.ownerClub i oppsettet (src/sources.js)
    const oc = String(env.OWNER_CLUB || cfgAt(await loadSources(env), 'server.ownerClub') || '');
    const club = CLUB_ID.test(oc) ? oc : undefined;
    const row = await ensureUser(env, env.OWNER_ID, env.OWNER_NAME || env.OWNER_ID, club);
    return row && { ...row, provider: 'Google', admin: true };
  }

  // Ellers den felles kontoen. Klubben styres i appen (Innstillinger › Brukere), ikke her.
  const k = await kontoAccess(env, email, { strict: true });
  if (!k) return null;
  const hash = await sha256(email);
  const name = typeof k.name === 'string' && k.name.trim() ? k.name.trim().slice(0, 80) : null;
  // INSERT OR IGNORE: kommer to forespørsler samtidig første gang, vinner den første, og begge bruker den id-en.
  await env.DB.prepare('INSERT OR IGNORE INTO user_emails (email_hash, user_id, created_at) VALUES (?1, ?2, ?3)')
    .bind(hash, newId(), Date.now()).run();
  const link = await env.DB.prepare('SELECT user_id FROM user_emails WHERE email_hash = ?').bind(hash).first();
  if (!link) return null;
  let row = await ensureUser(env, link.user_id, name || email.split('@')[0], undefined);
  if (row && name && row.full_name !== name) {
    await env.DB.prepare('UPDATE users SET name = ?2, full_name = ?2 WHERE id = ?1').bind(row.id, name).run();
    row = { ...row, name, full_name: name };
  }
  // admin: rollen Admin i Konto. Gir bare det som er merket for Admin i Flylogg (Debrief), ikke eierens administrasjon.
  // rights: rettighetene fra Konto, f.eks. «clubflights» for å lese klubbturene (src/extview.js)
  return row && { ...row, provider: 'Google', admin: k.admin === true, rights: Array.isArray(k.rights) ? k.rights.filter((x) => typeof x === 'string').slice(0, 200) : [],
    // deny: unntakene per person fra Konto (f.eks. «station:<nummer>»), som Været bruker for stasjonene på stedssiden
    deny: Array.isArray(k.deny) ? k.deny.filter((x) => typeof x === 'string').slice(0, 200) : [] };
}

const localHost = (req) => ['localhost', '127.0.0.1'].includes(new URL(req.url).hostname);

/** Lokal utvikling: testbrukerne og den falske innloggingen finnes bare på localhost med DEV_LOGIN=1. */
export const isDev = (env, url) => env.DEV_LOGIN === '1' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
