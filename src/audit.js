// Revisjonslogg for eieren: hvem som gjorde hva og når, for handlinger som endrer tilgang, sletter noe eller deler data.
//
// Loggen har brukeren, handlingen og et kort navn på det den gjaldt, aldri IP, nettleserinfo eller innhold. Den skrives
// etter at handlingen er utført, og radene slettes etter ett år (prune, fra cron). Bare eieren kan lese den.
const KEEP_MS = 365 * 864e5;

// Handlingene som logges. Vanlig bruk (lagre en tur, hente turer, innstillinger) er ikke med.
const ACTIONS = [
  ['POST', /^\/admin\/access$/, 'access.grant'], ['DELETE', /^\/admin\/access\/[0-9a-f]{64}$/, 'access.revoke'], ['POST', /^\/admin\/access\/import$/, 'access.import'],
  ['PUT', /^\/admin\/users\/[^/]+$/, 'user.club'], ['DELETE', /^\/admin\/users\/[^/]+$/, 'user.delete'], ['DELETE', /^\/admin\/users\/[^/]+\/request$/, 'user.reject'],
  ['POST', /^\/tokens$/, 'token.create'], ['DELETE', /^\/tokens\/[^/]+$/, 'token.delete'],
  ['DELETE', /^\/flights\/[^/]+$/, 'flight.delete'], ['POST', /^\/app\/disconnect$/, 'link.delete'],
  ['DELETE', /^\/ext\/pilots\/[^/]+$/, 'pilot.delete'], ['PUT', /^\/ext\/pilots\/[^/]+\/link$/, 'pilot.share'],
  ['PUT', /^\/club$/, 'club.edit'], ['PUT', /^\/club\/logo(\/dark)?$/, 'club.logo'], ['DELETE', /^\/club\/logo(\/dark)?$/, 'club.logo'],
  ['POST', /^\/clubs$/, 'club.create'], ['POST', /^\/club\/leave$/, 'club.leave'],
];
export const actionOf = (method, path) => ACTIONS.find(([m, re]) => m === method && re.test(path))?.[2] || null;

export function auditSchema(db) {
  return db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, user_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT)'),
    db.prepare('CREATE INDEX IF NOT EXISTS audit_at ON audit (at)'),
  ]);
}

// Brukeren bak forespørselen, og hva handlingen gjaldt, fra ruten som utfører den
const seen = new WeakMap();
export const actor = (req, user) => { seen.set(req, { user: user.id, target: null }); };
export const note = (req, target) => { const x = seen.get(req); if (x) x.target = String(target || '').slice(0, 120) || null; };

/** Skriver en utført handling i loggen. Handlingen er alt utført, så en feil her stopper ikke svaret. */
export async function audit(req, env, path, status, now = Date.now()) {
  const x = seen.get(req), action = x && status < 300 ? actionOf(req.method, path) : null;
  if (!action) return;
  try { await env.DB.prepare('INSERT INTO audit (at, user_id, action, target) VALUES (?1, ?2, ?3, ?4)').bind(now, x.user, action, x.target).run(); } catch { console.error('Revisjonsloggen ble ikke skrevet', action); }
}

export const prune = (db, now = Date.now()) => db.prepare('DELETE FROM audit WHERE at < ?').bind(now - KEEP_MS).run();

export async function auditRoutes(path, m, env, url, isOwner, h) {
  if (path !== '/admin/audit' || m !== 'GET') return null;
  if (!isOwner) return h.err(403, 'Bare eieren av siden');
  const before = /^\d{1,15}$/.test(url.searchParams.get('before') || '') ? +url.searchParams.get('before') : Number.MAX_SAFE_INTEGER;
  const { results } = await env.DB.prepare(`SELECT a.id, a.at, a.action, a.target, COALESCE(u.full_name, u.name) AS who FROM audit a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.id < ? ORDER BY a.id DESC LIMIT 101`).bind(before).all();
  return h.json({ rows: results.slice(0, 100), more: results.length > 100 });
}
