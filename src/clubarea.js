// Området til klubben en person er med i, for Været (FlightsAccess.clubArea over service binding): Flyvær starter der.
// Flylogg vet klubben fra brukeren (users.club, satt når personen er med i en klubb), og området er hovedstarten i
// registeret som klubbens turer oftest er fløyet fra. Bare eieren og de Konto gir tilgang til Flylogg, får svar. Bare
// turer som er delt med klubben eller alle telles, og bare startsteder fra registeret kan bli svaret, så ingen egne
// steder eller turer går ut. Ingen tall, navn eller turer.
import { emailHash, isOwnerEmail, kontoAccess } from './access.js';

const MIN_FLIGHTS = 3;

/** { club, site, name, lat, lon } eller null. register: register.sites fra oppsettet for kildene. */
export async function clubArea(env, email, register) {
  email = String(email || '').trim().toLowerCase();
  if (!email.includes('@') || email.length > 200 || !(isOwnerEmail(env, email) || await kontoAccess(env, email))) return null;
  // Eieren er OWNER_ID (src/access.js) og står ikke i user_emails; de andre finnes på hashen av adressen
  const me = isOwnerEmail(env, email) && env.OWNER_ID
    ? await env.DB.prepare('SELECT u.club, c.short, c.name FROM users u LEFT JOIN clubs c ON c.id = u.club WHERE u.id = ?').bind(env.OWNER_ID).first()
    : await env.DB.prepare(`SELECT u.club, c.short, c.name FROM user_emails e JOIN users u ON u.id = e.user_id
    LEFT JOIN clubs c ON c.id = u.club WHERE e.email_hash = ?`).bind(await emailHash(email)).first();
  if (!me?.club) return null;
  const mains = new Map();
  for (const s of Array.isArray(register) ? register : []) {
    if (!s || s.kind === 'landing' || typeof s.site !== 'string' || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    if (!mains.has(s.site) || s.main) mains.set(s.site, s);
  }
  const { results } = await env.DB.prepare(`SELECT json_extract(f.data, '$.siteId') AS site, COUNT(*) AS n FROM flights f JOIN users u ON u.id = f.owner
    WHERE u.club = ?1 AND f.visibility IN ('klubb', 'offentlig') GROUP BY site ORDER BY n DESC LIMIT 50`).bind(me.club).all();
  const top = results.find((r) => r.n >= MIN_FLIGHTS && mains.has(r.site));
  if (!top) return null;
  const s = mains.get(top.site);
  return { club: String(me.short || me.name || '').slice(0, 40), site: s.site, name: String(s.siteName || s.site).slice(0, 80),
    lat: Math.round(s.lat * 1e4) / 1e4, lon: Math.round(s.lon * 1e4) / 1e4 };
}
