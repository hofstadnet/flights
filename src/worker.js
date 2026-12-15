// Flylogg: API med lagring i D1 (turer, brukere, innstillinger) og R2 (sporfiler).
// På flights.hofstad.net logger Cloudflare Access inn, og Workeren sjekker JWT-en fra Access (src/access.js).
// Lokalt (wrangler dev med DEV_LOGIN=1) finnes testbrukere med falsk innlogging. Tilgang og synlighet håndheves
// her på serveren, ikke i nettleseren.
//
// Synlighet per tur:
//   privat    – bare eieren
//   klubb     – eieren og medlemmer av samme klubb
//   offentlig – alle innloggede
// Andre enn eieren får aldri notater, vinge-id eller private felt, og kan ikke endre eller slette.

import { pgSchema, pgpilotRoutes } from './pgpilot.js';
import { apiSchema, publicRoutes, tokenRoutes } from './publicapi.js';
import { flSchema, flRoutes } from './flsites.js';
import { extSchema, extRoutes } from './ext.js';
import { syncSchema, syncRoutes } from './extsync.js';
import { accessEmail, accessUser, isDev } from './access.js';
import { clubSchema, clubRoutes, ensureClub } from './club.js';
import { membersSchema, memberRoutes } from './members.js';
import { compSchema, compRoutes, refreshCompetitions } from './competitions.js';
import { latin1Encode, readTrack } from './tracktext.js';

const USERS = {
  kristoffer: { name: 'Kristoffer', fullName: 'Kristoffer D. Hofstad', club: 'hpgt', owner: true },
  klubbvenn: { name: 'Klubbvenn', fullName: 'Klubbvenn (testbruker)', club: 'hpgt', owner: false },
  gjest: { name: 'Gjest', fullName: 'Gjest (testbruker, ikke i klubben)', club: null, owner: false },
};
const VIS = ['privat', 'klubb', 'offentlig'];
const KV_KEYS = ['wings', 'sites', 'prefs', 'gear', 'profile', 'siteRegions'];
const COOKIE = 'flylogg_sid';
const SESSION_DAYS = 30;
const MAX_FLIGHT = 256 * 1024, MAX_TRACK = 15 * 1024 * 1024, MAX_KV = 1024 * 1024;

let schemaReady = null;
function schema(db) {
  if (!schemaReady) schemaReady = db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, full_name TEXT, club TEXT, provider TEXT, created_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS flights (id TEXT PRIMARY KEY, owner TEXT NOT NULL, date TEXT, visibility TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER)'),
    db.prepare('CREATE INDEX IF NOT EXISTS flights_owner ON flights (owner)'),
    db.prepare('CREATE INDEX IF NOT EXISTS flights_vis ON flights (visibility)'),
    db.prepare('CREATE TABLE IF NOT EXISTS kv (user_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT, PRIMARY KEY (user_id, key))'),
    // Kobler en innlogging til en bruker uten å lagre e-postadressen: email_hash er SHA-256 av adressen (src/access.js).
    db.prepare('CREATE TABLE IF NOT EXISTS user_emails (email_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER)'),
    // Rester fra eksempeldataene i prototypen
    db.prepare("DELETE FROM kv WHERE key IN ('seeded', 'seededDay', 'seededMine', 'seededClub')"),
  ]).then(() => lastSeenSchema(db)).then(() => pgSchema(db)).then(() => apiSchema(db)).then(() => flSchema(db)).then(() => extSchema(db)).then(() => syncSchema(db)).then(() => clubSchema(db)).then(() => membersSchema(db)).then(() => compSchema(db)).catch((e) => { schemaReady = null; throw e; });
  return schemaReady;
}

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});
const err = (status, message) => json({ error: message }, status);

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function token() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function cookie(req, name) {
  const m = (req.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : null;
}
function setCookie(url, value, maxAge) {
  // Secure på https. Lokalt (http://localhost) godtar nettleseren ikke alltid Secure, så den utelates der.
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

// Sist aktiv: ett tidspunkt per bruker som skrives over, ingen logg. Det oppdateres høyst én gang i timen, så det ikke
// blir en skriving per forespørsel. Bare eieren ser det (Innstillinger › Brukere).
const LAST_SEEN_MS = 3600e3;
async function lastSeenSchema(db) {
  try { await db.prepare('ALTER TABLE users ADD COLUMN last_seen INTEGER').run(); } catch { /* finnes */ }
}
async function touchLastSeen(env, row) {
  const t = Date.now();
  if (row.last_seen && t - row.last_seen < LAST_SEEN_MS) return;
  try { await env.DB.prepare('UPDATE users SET last_seen = ?2 WHERE id = ?1').bind(row.id, t).run(); } catch { /* bare pynt */ }
}

async function currentUser(req, env, url) {
  const row = await sessionUser(req, env, url);
  if (row) await touchLastSeen(env, row);
  return row;
}
async function sessionUser(req, env, url) {
  if (!isDev(env, url)) return accessUser(req, env);
  const t = cookie(req, COOKIE);
  if (!t || t.length > 100) return null;
  const row = await env.DB.prepare('SELECT u.*, c.short AS club_short FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN clubs c ON c.id = u.club WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(await sha256(t), Date.now()).first();
  return row || null;
}
const publicUser = (u, dev, owner) => ({ id: u.id, name: u.name, fullName: u.full_name, club: u.club, clubShort: u.club_short || null, owner: !!owner, provider: u.provider });

// Kan brukeren se turen? Samme regel som i SQL-spørringen under.
const canSee = (me, row, ownerClub) => row.owner === me.id || row.visibility === 'offentlig' || (row.visibility === 'klubb' && !!me.club && ownerClub === me.club);

async function readBody(req, max) {
  const len = +(req.headers.get('Content-Length') || 0);
  if (len > max) throw Object.assign(new Error('For stor'), { status: 413 });
  const text = await req.text();
  if (text.length > max) throw Object.assign(new Error('For stor'), { status: 413 });
  try { return JSON.parse(text); } catch { throw Object.assign(new Error('Ugyldig JSON'), { status: 400 }); }
}

// Det andre får se av en tur som ikke er deres.
function sanitize(f, owner, wingName) {
  const out = { ...f };
  delete out.notes; delete out.wingId; delete out.incident; delete out.rating; delete out.altSource; delete out.baroOffset;
  out.notes = '';
  out.gliderInFile = f.gliderInFile || wingName || '';
  out.pilot = f.pilot && f.pilot.me === false ? { name: f.pilot.name, me: false } : { name: owner.full_name, me: false };
  out.sharedBy = owner.name;
  out.own = false;
  return out;
}

async function listFlights(me, env) {
  const { results } = await env.DB.prepare(
    `SELECT f.id, f.owner, f.visibility, f.data, u.name AS owner_name, u.full_name AS owner_full, u.club AS owner_club
       FROM flights f JOIN users u ON u.id = f.owner
      WHERE f.owner = ?1 OR f.visibility = 'offentlig' OR (f.visibility = 'klubb' AND ?2 IS NOT NULL AND u.club = ?2)`,
  ).bind(me.id, me.club).all();
  const others = [...new Set(results.filter((r) => r.owner !== me.id).map((r) => r.owner))];
  // Vingenavn og egne flysteder hos de andre eierne, så turene deres kan vises med navn
  const wingsOf = {}, sitesOf = {};
  if (others.length) {
    const q = `SELECT user_id, key, value FROM kv WHERE key IN ('wings','sites') AND user_id IN (${others.map(() => '?').join(',')})`;
    const { results: kv } = await env.DB.prepare(q).bind(...others).all();
    for (const r of kv) { try { (r.key === 'wings' ? wingsOf : sitesOf)[r.user_id] = JSON.parse(r.value); } catch { /* hopp over */ } }
  }
  const sites = new Map();
  const flights = results.map((r) => {
    const f = JSON.parse(r.data);
    if (r.owner === me.id) return { ...f, own: true };
    const wing = (wingsOf[r.owner] || []).find((w) => w.id === f.wingId);
    if (f.siteId && String(f.siteId).startsWith('egen-')) {
      for (const s of sitesOf[r.owner] || []) if (s.site === f.siteId) sites.set(s.site + '|' + (s.name || ''), { ...s, sharedBy: r.owner_name });
    }
    return sanitize(f, { name: r.owner_name, full_name: r.owner_full }, wing && wing.name);
  });
  return { flights, sites: [...sites.values()] };
}

function validFlight(f, id) {
  if (!f || typeof f !== 'object' || f.id !== id) return 'id i adressen og i turen er ulike';
  if (!VIS.includes(f.visibility)) return 'ugyldig synlighet';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date || '')) return 'ugyldig dato';
  return null;
}

async function api(req, env, url) {
  await schema(env.DB);
  const path = url.pathname.replace(/^\/api/, '');
  const m = req.method;

  // Åpent API (/api/v1, /api/mcp): bare Bearer-token, aldri cookie, så CSRF-sjekken under gjelder ikke
  const h = { json, err, readBody, sha256, token };
  const pub = await publicRoutes(path, req, env, url, h);
  if (pub) return pub;

  // Endringer krever eget hode og samme opphav: andre nettsider kan ikke sende dem (CSRF)
  if (m !== 'GET' && m !== 'HEAD') {
    if (req.headers.get('X-Flylogg') !== '1') return err(403, 'Mangler X-Flylogg-hode');
    const origin = req.headers.get('Origin');
    if (origin && origin !== url.origin) return err(403, 'Feil opphav');
  }

  // Innloggingen fra forsiden: Access står foran /api/ og har logget inn med Google før forespørselen kommer hit.
  // Workeren sender bare tilbake til forsiden, som da finner økten. Lokalt går den rett tilbake.
  if (path === '/login' && m === 'GET') return new Response(null, { status: 302, headers: { Location: '/', 'Cache-Control': 'no-store' } });

  const dev = isDev(env, url);
  if (path === '/login' && m === 'POST') {
    if (!dev) return err(404, 'Ukjent adresse');
    const b = await readBody(req, 1024);
    const def = USERS[b.user];
    if (!def) return err(400, 'Ukjent testbruker');
    await env.DB.prepare('INSERT INTO users (id, name, full_name, club, provider, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO UPDATE SET provider = ?5, club = ?4, name = ?2, full_name = ?3')
      .bind(b.user, def.name, def.fullName, def.club, String(b.provider || 'Test').slice(0, 20), Date.now()).run();
    const t = token();
    await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(t), b.user, Date.now() + SESSION_DAYS * 864e5).run();
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()).run();
    if (def.club) await ensureClub(env.DB, def.club);
    const u = await env.DB.prepare('SELECT u.*, c.short AS club_short FROM users u LEFT JOIN clubs c ON c.id = u.club WHERE u.id = ?').bind(b.user).first();
    return json({ user: publicUser(u, dev, def.owner) }, 200, { 'Set-Cookie': setCookie(url, t, SESSION_DAYS * 86400) });
  }

  const me = await currentUser(req, env, url);
  // Access slipper inn alle som logger inn med Google (beslutning 0008). En gyldig innlogging uten tilgang får 403, så
  // forsiden kan si det i stedet for å be om innlogging på nytt.
  if (!me && !dev && await accessEmail(req, env)) return err(403, 'Kontoen har ikke tilgang til Flylogg');
  if (path === '/logout' && m === 'POST') {
    if (!dev) return err(404, 'Ukjent adresse');
    const t = cookie(req, COOKIE);
    if (t) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(t)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': setCookie(url, '', 0) });
  }
  const tr = await tokenRoutes(path, m, req, env, me, h);
  if (tr) return tr;
  const flr = await flRoutes(path, m, req, env, url, me, h);
  if (flr) return flr;
  const syr = await syncRoutes(path, m, req, env, me, h);
  if (syr) return syr;
  // Eieren av siden (og eksempelbrukeren lokalt) kan endre klubbens navn og logo, og gi en klubbpilots turer til en bruker
  const isOwner = !!me && (me.id === env.OWNER_ID || (dev && !!(USERS[me.id] || {}).owner));
  const exr = await extRoutes(path, m, req, env, url, me, h, isOwner);
  if (exr) return exr;
  const pgr = await pgpilotRoutes(path, m, req, env, url, me, { json, err });
  if (pgr) return pgr;
  if (!me) return err(401, 'Ikke logget inn');

  const isAdmin = !!me.club && isOwner;
  const clr = await clubRoutes(path, m, req, env, me, isAdmin, { json, err, readBody });
  if (clr) return clr;
  const mbr = await memberRoutes(path, m, req, env, me, isOwner, { json, err, readBody });
  if (mbr) return mbr;
  const cpr = await compRoutes(path, m, req, env, me, isOwner, dev, { json, err, readBody });
  if (cpr) return cpr;

  if (path === '/me' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT key, value FROM kv WHERE user_id = ?').bind(me.id).all();
    const kv = {}; for (const r of results) { try { kv[r.key] = JSON.parse(r.value); } catch { /* hopp over */ } }
    return json({ user: publicUser(me, dev, me.id === env.OWNER_ID || (dev && !!(USERS[me.id] || {}).owner)), kv });
  }

  if (path === '/flights' && m === 'GET') return json(await listFlights(me, env));

  // Luftrom fra flysteder.hpgt.com (hentet fra openAIP én gang i måneden). Fila har ikke CORS, så Workeren henter den.
  if (path === '/airspace' && m === 'GET') {
    const r = await fetch('https://flysteder.hpgt.com/assets/airspace.geojson', { cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!r.ok) return err(502, 'Fikk ikke hentet luftrommet');
    return new Response(r.body, { headers: { 'Content-Type': 'application/geo+json; charset=utf-8', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  }

  let r = path.match(/^\/flights\/([A-Za-z0-9_-]{1,64})$/);
  if (r) {
    const id = r[1];
    const row = await env.DB.prepare('SELECT f.owner, f.visibility, f.data, u.club AS owner_club FROM flights f JOIN users u ON u.id = f.owner WHERE f.id = ?').bind(id).first();
    if (m === 'PUT') {
      if (row && row.owner !== me.id) return err(403, 'Turen tilhører en annen bruker');
      const f = await readBody(req, MAX_FLIGHT);
      const bad = validFlight(f, id); if (bad) return err(400, bad);
      delete f.own; delete f.sharedBy;
      await env.DB.prepare('INSERT INTO flights (id, owner, date, visibility, data, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO UPDATE SET date = ?3, visibility = ?4, data = ?5, updated_at = ?6')
        .bind(id, me.id, f.date, f.visibility, JSON.stringify(f), Date.now()).run();
      return json({ ok: true });
    }
    if (m === 'DELETE') {
      // Sporet slettes før turen. Feiler R2, står begge igjen og et nytt forsøk fullfører (ASVS V2.3.3). Uten tur
      // ryddes et spor som er blitt liggende etter et avbrutt forsøk, men bare når sporet er merket med samme eier.
      if (!row) {
        const head = await env.TRACKS.head('t/' + id);
        if (head && head.customMetadata?.owner === me.id) await env.TRACKS.delete('t/' + id);
        return json({ ok: true });
      }
      if (row.owner !== me.id) return err(403, 'Turen tilhører en annen bruker');
      await env.TRACKS.delete('t/' + id);
      await env.DB.prepare('DELETE FROM flights WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    if (m === 'GET') {
      // Samme svar for «finnes ikke» og «ikke din»: ingen lekkasje av hvilke id-er som finnes
      if (!row || !canSee(me, row, row.owner_club)) return err(404, 'Fant ikke turen');
      return json(row.owner === me.id ? { ...JSON.parse(row.data), own: true } : sanitize(JSON.parse(row.data), await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(row.owner).first(), null));
    }
  }

  r = path.match(/^\/tracks\/([A-Za-z0-9_-]{1,64})$/);
  if (r) {
    const id = r[1], key = 't/' + id;
    if (m === 'GET') {
      const row = await env.DB.prepare('SELECT f.owner, f.visibility, u.club AS owner_club FROM flights f JOIN users u ON u.id = f.owner WHERE f.id = ?').bind(id).first();
      if (!row || !canSee(me, row, row.owner_club)) return err(404, 'Fant ikke sporet');
      const obj = await env.TRACKS.get(key);
      if (!obj) return err(404, 'Fant ikke sporet');
      return json({ id, name: obj.customMetadata?.name || id, ...(await readTrack(obj)) });
    }
    if (m === 'PUT') {
      const row = await env.DB.prepare('SELECT owner FROM flights WHERE id = ?').bind(id).first();
      if (row && row.owner !== me.id) return err(403, 'Turen tilhører en annen bruker');
      const head = await env.TRACKS.head(key);
      if (head && head.customMetadata?.owner !== me.id) return err(403, 'Sporet tilhører en annen bruker');
      const b = await readBody(req, MAX_TRACK);
      if (b.id !== id || typeof b.text !== 'string') return err(400, 'Ugyldig spor');
      // Latin-1-filer lagres byte for byte, så nedlastingen blir lik originalen (src/tracktext.js)
      const latin1 = b.enc === 'latin1' ? latin1Encode(b.text) : null;
      if (b.enc === 'latin1' && !latin1) return err(400, 'Ugyldig spor');
      const meta = { owner: me.id, name: String(b.name || '').slice(0, 200), ...(latin1 ? { enc: 'latin1' } : {}) };
      await env.TRACKS.put(key, latin1 || b.text, { httpMetadata: { contentType: `text/plain; charset=${latin1 ? 'iso-8859-1' : 'utf-8'}` }, customMetadata: meta });
      return json({ ok: true });
    }
  }

  r = path.match(/^\/kv\/([A-Za-z]{1,30})$/);
  if (r && m === 'PUT') {
    if (!KV_KEYS.includes(r[1])) return err(400, 'Ukjent nøkkel');
    const v = await readBody(req, MAX_KV);
    await env.DB.prepare('INSERT INTO kv (user_id, key, value) VALUES (?1, ?2, ?3) ON CONFLICT(user_id, key) DO UPDATE SET value = ?3')
      .bind(me.id, r[1], JSON.stringify(v)).run();
    return json({ ok: true });
  }

  return err(404, 'Ukjent adresse');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await api(req, env, url); } catch (e) {
      if (e.status) return err(e.status, e.message);
      console.error('Feil i API', e && e.message); // ingen innhold fra forespørselen i loggen
      return err(500, 'Noe gikk galt');
    }
  },
  // Cron (wrangler.jsonc): henter kommende konkurranser (src/competitions.js)
  async scheduled(event, env, ctx) {
    ctx.waitUntil(schema(env.DB).then(() => refreshCompetitions(env.DB)).catch((e) => console.error('Konkurranser: kjøringen feilet', e && e.message)));
  },
};
