// Klubbmedlemskap og pilotstatistikk.
//
// Medlemskap: en bruker ber om å bli med i en klubb, og eieren av siden godkjenner. Eieren kan også sette eller fjerne
// klubben direkte, og opprette klubber. Medlemskap gir tilgang til turer med synligheten «Klubben», så brukeren kan ikke
// melde seg inn selv uten godkjenning.
//
// Statistikk: hver pilot velger hvem som ser statistikken (antall turer, timer, km, startsteder): bare meg, klubben eller
// alle som har tilgang til siden. Statistikken regnes av alle pilotens turer, også private, men selve turene følger
// synligheten på hver tur. Valget ligger i profilen (kv «profile», feltet statsVis).

import { CLUB_ID, ensureClub, regById, regByName, regClubs, regInfo, regShort, slugFor } from './club.js';
import { EMAIL, allowedUsers, emailHash, emailHint, listedUsers, usersWithAccess } from './access.js';
import { disconnect } from './applink.js';
import { note } from './audit.js';
import { extDb } from './extdb.js';
import { MOVING } from './ext.js';
import { forgetOwner } from './extsync.js';

export function membersSchema(db) {
  return db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS club_requests (user_id TEXT PRIMARY KEY, club_id TEXT NOT NULL, created_at INTEGER)'),
    // Tilganger eieren gir i appen (beslutning 0008). Adressen lagres ikke: email_hash er SHA-256 av den, og hint er en
    // forkortet adresse («o…@example.com») så eieren kjenner den igjen.
    db.prepare('CREATE TABLE IF NOT EXISTS access_invites (email_hash TEXT PRIMARY KEY, name TEXT NOT NULL, club TEXT, hint TEXT, created_at INTEGER)'),
  ]);
}

export const profileOf = (raw) => { try { const p = JSON.parse(raw || '{}'); return p && typeof p === 'object' ? p : {}; } catch { return {}; } };
export const STATS_VIS = ['privat', 'klubb', 'alle'];
export const canSeeStats = (me, u, vis) => u.id === me.id || vis === 'alle' || (vis === 'klubb' && !!me.club && u.club === me.club);

/** Tall for en pilot fra turene (data-JSON fra flights-tabellen). */
export function pilotStats(rows) {
  const years = new Map(), sites = new Map(), cats = new Map();
  let n = 0, sec = 0, km = 0, best = 0, last = null;
  for (const r of rows) {
    let f; try { f = JSON.parse(r.data); } catch { continue; }
    const k = f.stats?.score?.km || 0, d = +f.duration || 0, y = String(r.date || '').slice(0, 4);
    n++; sec += d; km += k;
    if (k > best) best = k;
    if (!last || r.date > last) last = r.date;
    const ys = years.get(y) || { year: y, n: 0, sec: 0, km: 0, best: 0 };
    ys.n++; ys.sec += d; ys.km += k; ys.best = Math.max(ys.best, k); years.set(y, ys);
    const site = String(f.launchName || '').slice(0, 80);
    if (site) {
      const x = sites.get(site) || { n: 0, siteId: null };
      x.n++;
      // Flystedet i Flylogg, så profilen kan lenke til det (samme id som i turene piloten viser)
      if (!x.siteId && typeof f.siteId === 'string' && /^[\w:-]{1,80}$/.test(f.siteId)) x.siteId = f.siteId;
      sites.set(site, x);
    }
    const c = String(f.category || 'PG').slice(0, 10); cats.set(c, (cats.get(c) || 0) + 1);
  }
  return {
    n, sec: Math.round(sec), km: Math.round(km * 10) / 10, best: Math.round(best * 10) / 10, last,
    years: [...years.values()].sort((a, b) => b.year.localeCompare(a.year)).map((y) => ({ ...y, km: Math.round(y.km * 10) / 10, best: Math.round(y.best * 10) / 10 })),
    sites: [...sites.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8).map(([name, x]) => ({ name, n: x.n, ...(x.siteId ? { siteId: x.siteId } : {}) })),
    cats: Object.fromEntries(cats),
  };
}

// Klubben i flyloggen for en klubb i registeret: den som er koblet eller har samme navn, ellers en ny
async function clubForReg(db, n) {
  const linked = await db.prepare('SELECT id FROM clubs WHERE reg_id = ?').bind(n.id).first();
  if (linked) return linked.id;
  const { results } = await db.prepare('SELECT id, name FROM clubs WHERE reg_id IS NULL').all();
  const same = results.find((c) => regByName(c.name)?.id === n.id);
  if (same) { await db.prepare('UPDATE clubs SET reg_id = ?2 WHERE id = ?1').bind(same.id, n.id).run(); return same.id; }
  const base = slugFor(n.name);
  for (let i = 1; i < 50; i++) {
    const id = i === 1 ? base : `${base.slice(0, 17)}-${i}`;
    const r = await db.prepare('INSERT OR IGNORE INTO clubs (id, name, short, reg_id, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(id, n.name, regShort(n), n.id, Date.now()).run();
    if (r.meta?.changes) return id;
  }
  throw new Error('Fant ingen ledig id for klubben');
}

export async function memberRoutes(path, m, req, env, me, isOwner, h) {
  const { json, err, readBody } = h;
  const db = env.DB;

  // Klubbene, og om du har bedt om å bli med i en
  // Klubbene i flyloggen, og klubbene i registeret som ikke er her ennå
  if (path === '/clubs' && m === 'GET') {
    const { results } = await db.prepare('SELECT c.id, c.name, c.short, c.logo, c.logo_dark, c.reg_id, c.updated_at, (SELECT COUNT(*) FROM users u WHERE u.club = c.id) AS members FROM clubs c ORDER BY c.name').all();
    const rq = await db.prepare('SELECT club_id, created_at FROM club_requests WHERE user_id = ?').bind(me.id).first();
    const clubs = results.map((c) => {
      const n = regById(c.reg_id) || regByName(c.name);
      return { id: c.id, name: c.name, short: c.short, logo: c.logo ? c.updated_at : null, logoDark: c.logo_dark ? c.updated_at : null, members: c.members, reg: regInfo(n) };
    });
    const taken = new Set(clubs.map((c) => c.reg?.id).filter(Boolean));
    return json({ clubs, reg: regClubs().filter((c) => !taken.has(c.id)).map((c) => ({ id: c.id, name: c.name, short: regShort(c), city: c.city, training: c.training })),
      mine: me.club || null, request: rq ? { club: rq.club_id, at: rq.created_at } : null, isOwner });
  }
  if (path === '/clubs' && m === 'POST') {
    if (!isOwner) return err(403, 'Bare eieren av siden kan opprette klubber');
    const b = await readBody(req, 2048);
    const id = String(b.id || '').trim().toLowerCase(), name = String(b.name || '').trim().slice(0, 80), short = String(b.short || '').trim().slice(0, 12);
    if (!CLUB_ID.test(id) || !name || !short) return err(400, 'Id (små bokstaver, tall og bindestrek), navn og kortnavn må fylles ut');
    const r = await db.prepare('INSERT OR IGNORE INTO clubs (id, name, short, updated_at) VALUES (?1, ?2, ?3, ?4)').bind(id, name, short, Date.now()).run();
    if (!r.meta?.changes) return err(409, 'Klubben finnes fra før');
    note(req, name);
    return json({ ok: true });
  }

  // Be om å bli med, trekke forespørselen, eller gå ut av klubben
  if (path === '/club/request' && m === 'POST') {
    const b = await readBody(req, 512);
    let club = String(b.club || '');
    if (me.club) return err(409, 'Du er allerede medlem av en klubb. Gå ut av den først.');
    // En klubb fra registeret opprettes i flyloggen første gang noen ber om å bli med
    if (b.reg != null) {
      const n = regById(b.reg);
      if (!n) return err(404, 'Ukjent klubb');
      club = await clubForReg(db, n);
    }
    if (!await db.prepare('SELECT 1 FROM clubs WHERE id = ?').bind(club).first()) return err(404, 'Ukjent klubb');
    await db.prepare('INSERT INTO club_requests (user_id, club_id, created_at) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET club_id = ?2, created_at = ?3')
      .bind(me.id, club, Date.now()).run();
    return json({ ok: true });
  }
  if (path === '/club/request' && m === 'DELETE') {
    await db.prepare('DELETE FROM club_requests WHERE user_id = ?').bind(me.id).run();
    return json({ ok: true });
  }
  if (path === '/club/leave' && m === 'POST') {
    // Klubben i en tilgang fra appen settes ved hver innlogging. Den må tømmes også, ellers er man med igjen neste gang.
    await db.batch([
      db.prepare('UPDATE users SET club = NULL WHERE id = ?').bind(me.id),
      db.prepare('UPDATE access_invites SET club = NULL WHERE email_hash IN (SELECT email_hash FROM user_emails WHERE user_id = ?)').bind(me.id),
    ]);
    return json({ ok: true });
  }

  // Eieren: brukerne, forespørslene og klubben til hver bruker
  if (path === '/admin/users' && m === 'GET') {
    if (!isOwner) return err(403, 'Bare eieren av siden');
    const { results } = await db.prepare(
      `SELECT u.id, u.full_name, u.name, u.club, u.created_at, u.last_seen, r.club_id AS request, r.created_at AS request_at FROM users u
        LEFT JOIN club_requests r ON r.user_id = u.id ORDER BY (r.club_id IS NULL), u.full_name`).all();
    const access = await usersWithAccess(env);
    return json({ users: results.map((u) => ({ canDelete: u.id !== me.id && !access.has(u.id), id: u.id, name: u.full_name || u.name, club: u.club, since: u.created_at, lastSeen: u.last_seen || null, request: u.request, requestAt: u.request_at, me: u.id === me.id })) });
  }
  const r = path.match(/^\/admin\/users\/([A-Za-z0-9_-]{1,40})$/);
  if (r && m === 'PUT') {
    if (!isOwner) return err(403, 'Bare eieren av siden');
    const b = await readBody(req, 512);
    const club = b.club ? String(b.club) : null;
    if (club && !await db.prepare('SELECT 1 FROM clubs WHERE id = ?').bind(club).first()) return err(404, 'Ukjent klubb');
    if (club) await ensureClub(db, club);
    const u = await db.prepare('UPDATE users SET club = ?2 WHERE id = ?1').bind(r[1], club).run();
    if (!u.meta?.changes) return err(404, 'Ukjent bruker');
    note(req, `${(await db.prepare('SELECT COALESCE(full_name, name) AS name FROM users WHERE id = ?').bind(r[1]).first()).name}: ${club || 'ingen klubb'}`);
    // Klubben i en tilgang fra appen settes ved hver innlogging, så den følger valget her
    await db.prepare('UPDATE access_invites SET club = ?2 WHERE email_hash IN (SELECT email_hash FROM user_emails WHERE user_id = ?1)').bind(r[1], club).run();
    await db.prepare('DELETE FROM club_requests WHERE user_id = ?').bind(r[1]).run();
    return json({ ok: true });
  }
  // Sletter en bruker som ikke lenger har tilgang: innlogging, innstillinger, koblinger og profilbilde. Turer slettes
  // aldri her, så en bruker med egne eller hentede turer må ryddes for hånd.
  if (r && m === 'DELETE') {
    if (!isOwner) return err(403, 'Bare eieren av siden');
    const id = r[1];
    if (id === me.id) return err(400, 'Du kan ikke slette deg selv');
    const user = await db.prepare('SELECT COALESCE(full_name, name) AS name FROM users WHERE id = ?').bind(id).first();
    if (!user) return err(404, 'Ukjent bruker');
    note(req, user.name);
    if ((await usersWithAccess(env)).has(id)) return err(409, 'Fjern tilgangen først');
    const ext = await extDb(env);
    if (ext.moving) return err(503, MOVING);
    const has = await db.prepare('SELECT EXISTS (SELECT 1 FROM flights WHERE owner = ?1) AS x').bind(id).first();
    const hasExt = await ext.db.prepare('SELECT EXISTS (SELECT 1 FROM ext_pilots WHERE owner = ?1) AS x').bind(id).first();
    if (has.x || hasExt.x) return err(409, 'Brukeren har turer og kan ikke slettes her');
    await disconnect(env, id, new URL(req.url).origin + '/api/app/callback');
    await env.TRACKS.delete('img/u/' + id);
    // Rådata fra kilden og klubbspor som er blitt liggende, og køen for å rense dem (src/extsync.js)
    await forgetOwner(env, id);
    // Spor som er blitt liggende uten tur etter en avbrutt lagring, er merket med eieren
    for (let cursor; ;) {
      const page = await env.TRACKS.list({ prefix: 't/', include: ['customMetadata'], cursor });
      const mine = page.objects.filter((o) => o.customMetadata?.owner === id).map((o) => o.key);
      if (mine.length) await env.TRACKS.delete(mine);
      if (!page.truncated) break;
      cursor = page.cursor;
    }
    // Klubbdataene kan ligge i en egen database (src/extdb.js): tilgangene til brukeren og de som finnes, slås opp først.
    // Klubbpiloter som var knyttet til brukeren, eller til en tilgang som ikke finnes lenger, mister koblingen.
    const mine = (await db.prepare(`SELECT 'inv:' || email_hash AS x FROM user_emails WHERE user_id = ?`).bind(id).all()).results.map((r) => r.x);
    const invites = (await db.prepare('SELECT email_hash AS x FROM access_invites').all()).results.map((r) => r.x);
    const xdel = (sql) => ext.db.prepare(sql).bind(id, JSON.stringify(mine), JSON.stringify(invites));
    await ext.db.batch([
      xdel(`UPDATE ext_pilots SET linked_user = NULL WHERE linked_user = ?1 OR linked_user IN (SELECT value FROM json_each(?2))
        OR (linked_user LIKE 'inv:%' AND substr(linked_user, 5) NOT IN (SELECT value FROM json_each(?3)))`),
      ...['ext_blocked', 'ext_sync', 'ext_start_scans', 'ext_clubs', 'ext_track_stats'].map((t) => ext.db.prepare(`DELETE FROM ${t} WHERE owner = ?1`).bind(id)),
    ]);
    const del = (sql) => db.prepare(sql).bind(id);
    await db.batch([
      ...['sessions', 'kv', 'oauth_states', 'links', 'api_tokens', 'avatars', 'club_requests', 'user_emails'].map((t) => del(`DELETE FROM ${t} WHERE user_id = ?1`)),
      del('DELETE FROM users WHERE id = ?1'),
    ]);
    return json({ ok: true });
  }
  const d = path.match(/^\/admin\/users\/([A-Za-z0-9_-]{1,40})\/request$/);
  if (d && m === 'DELETE') {
    if (!isOwner) return err(403, 'Bare eieren av siden');
    await db.prepare('DELETE FROM club_requests WHERE user_id = ?').bind(d[1]).run();
    return json({ ok: true });
  }

  // Eieren: hvem som har tilgang, og å gi eller ta tilgang (beslutning 0008). Lista i GitHub (ALLOWED_USERS) vises med
  // navn og forkortet adresse, men endres bare med scripts/users.mjs.
  if (path === '/admin/access' && m === 'GET') {
    if (!isOwner) return err(403, 'Bare eieren av siden');
    const { results } = await db.prepare(
      `SELECT i.email_hash, i.name, i.club, i.hint, i.created_at, e.user_id FROM access_invites i
        LEFT JOIN user_emails e ON e.email_hash = i.email_hash ORDER BY i.name`).all();
    // Adresser fra lista som også er flyttet inn i appen, vises bare én gang (som tilgang i appen)
    const moved = new Set(results.map((x) => x.email_hash)), onList = new Set();
    const listed = [];
    for (const [email, v] of listedUsers(env)) {
      const hash = await emailHash(email);
      if (moved.has(hash)) onList.add(hash);
      else listed.push({ name: v.name || email.split('@')[0], hint: emailHint(email), club: v.club });
    }
    return json({ invites: results.map((x) => ({ id: x.email_hash, name: x.name, club: x.club, hint: x.hint, since: x.created_at, used: !!x.user_id,
      onList: onList.has(x.email_hash) })), listed });
  }
  if (path === '/admin/access' && m === 'POST') {
    if (!isOwner) return err(403, 'Bare eieren av siden');
    const b = await readBody(req, 1024);
    const email = String(b.email || '').trim().toLowerCase(), name = String(b.name || '').trim().slice(0, 80);
    const club = b.club ? String(b.club) : null;
    if (!EMAIL.test(email) || email.length > 254) return err(400, 'Skriv en gyldig e-postadresse');
    if (!name) return err(400, 'Skriv navnet til personen');
    if (email === String(env.OWNER_EMAIL || '').toLowerCase() || allowedUsers(env).has(email)) return err(409, 'Adressen har allerede tilgang');
    if (club && !await db.prepare('SELECT 1 FROM clubs WHERE id = ?').bind(club).first()) return err(404, 'Ukjent klubb');
    const ins = await db.prepare('INSERT OR IGNORE INTO access_invites (email_hash, name, club, hint, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(await emailHash(email), name, club, emailHint(email), Date.now()).run();
    note(req, name);
    if (!ins.meta?.changes) return err(409, 'Adressen har allerede tilgang');
    return json({ ok: true });
  }
  // Flytter alle på lista i GitHub (ALLOWED_USERS) inn som tilganger i appen, så lista kan fjernes. Workeren har lista,
  // men ingen andre kan lese den igjen.
  if (path === '/admin/access/import' && m === 'POST') {
    if (!isOwner) return err(403, 'Bare eieren av siden');
    let moved = 0;
    for (const [email, v] of listedUsers(env)) {
      const ins = await db.prepare('INSERT OR IGNORE INTO access_invites (email_hash, name, club, hint, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
        .bind(await emailHash(email), v.name || email.split('@')[0], v.club, emailHint(email), Date.now()).run();
      moved += ins.meta?.changes || 0;
    }
    note(req, `${moved} adresser`);
    return json({ ok: true, moved });
  }
  const ar = path.match(/^\/admin\/access\/([0-9a-f]{64})$/);
  if (ar && m === 'DELETE') {
    if (!isOwner) return err(403, 'Bare eieren av siden');
    note(req, (await db.prepare('SELECT name FROM access_invites WHERE email_hash = ?').bind(ar[1]).first())?.name);
    // Tilgangen stenges også for API og MCP: tokenene til brukeren slettes sammen med tilgangen
    await db.batch([
      db.prepare('DELETE FROM api_tokens WHERE user_id IN (SELECT user_id FROM user_emails WHERE email_hash = ?)').bind(ar[1]),
      db.prepare('DELETE FROM access_invites WHERE email_hash = ?').bind(ar[1]),
    ]);
    return json({ ok: true });
  }

  // Pilotstatistikk: pilotene som viser statistikken for deg, med tall
  if (path === '/pilots' && m === 'GET') {
    const { results: users } = await db.prepare(
      `SELECT u.id, u.full_name, u.name, u.club, c.short AS club_short, k.value AS profile, a.updated_at AS avatar FROM users u
        LEFT JOIN clubs c ON c.id = u.club LEFT JOIN kv k ON k.user_id = u.id AND k.key = 'profile' LEFT JOIN avatars a ON a.user_id = u.id`).all();
    const visible = users.filter((u) => canSeeStats(me, u, profileOf(u.profile).statsVis || 'privat'));
    if (!visible.length) return json({ pilots: [] });
    const { results: rows } = await db.prepare(`SELECT id, owner, date, data FROM flights WHERE owner IN (${visible.map(() => '?').join(',')})`).bind(...visible.map((u) => u.id)).all();
    const by = new Map(visible.map((u) => [u.id, []]));
    for (const x of rows) by.get(x.owner)?.push(x);
    return json({ pilots: visible.map((u) => {
      const p = profileOf(u.profile), s = pilotStats(by.get(u.id));
      const show = u.id === me.id || (!!p.pub && ((!!me.club && me.club === u.club) || p.statsVis === 'alle'));
      return { id: u.id, name: u.full_name || u.name, me: u.id === me.id, club: u.club_short || null, statsVis: p.statsVis || 'privat',
        avatar: show ? u.avatar || null : null, n: s.n, sec: s.sec, km: s.km, best: s.best, last: s.last };
    }).sort((a, b) => b.sec - a.sec) });
  }
  const pr = path.match(/^\/pilots\/([A-Za-z0-9_-]{1,40})$/);
  if (pr && m === 'GET') {
    const u = await db.prepare(
      `SELECT u.id, u.full_name, u.name, u.club, c.short AS club_short, k.value AS profile, a.updated_at AS avatar FROM users u
        LEFT JOIN clubs c ON c.id = u.club LEFT JOIN kv k ON k.user_id = u.id AND k.key = 'profile' LEFT JOIN avatars a ON a.user_id = u.id WHERE u.id = ?`).bind(pr[1]).first();
    const p = profileOf(u?.profile);
    if (!u || !canSeeStats(me, u, p.statsVis || 'privat')) return err(404, 'Finnes ikke');
    const { results: rows } = await db.prepare('SELECT id, owner, date, data FROM flights WHERE owner = ?').bind(u.id).all();
    const show = u.id === me.id || (!!p.pub && ((!!me.club && me.club === u.club) || p.statsVis === 'alle'));
    return json({ pilot: { id: u.id, name: u.full_name || u.name, me: u.id === me.id, club: u.club_short || null, statsVis: p.statsVis || 'privat',
      avatar: show ? u.avatar || null : null, ratings: show ? p.ratings || {} : {}, bio: show ? p.bio || '' : '' }, stats: pilotStats(rows) });
  }
  return null;
}
