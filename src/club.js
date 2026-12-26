// Klubb og pilotprofil: klubbens navn, kortnavn og logo, og profilbilde per bruker.
//
// Klubbmedlemskapet styrer hvem som ser turer med synligheten «Klubben», så det settes ikke av brukeren selv. Det kommer
// fra tilgangslisten (ALLOWED_USERS, «adresse=Navn|klubb») eller tilgangen gitt i appen (access_invites), og for
// eieren fra OWNER_CLUB (src/access.js).
// Profilen (sertifikater, «om meg», om den vises for klubben) ligger i kv under nøkkelen «profile».
// Bildene ligger i R2 under img/, høyst 256 KB, og bare JPEG, PNG og WebP godtas (sjekkes på innholdet, ikke på hodet).
// Klubben kan ha en egen logo for mørkt tema (img/club-dark/), ved siden av den vanlige (img/club/).

import { addColumn } from './db.js';
import { readBytes } from './body.js';
import { loadSources, pick as cfgAt } from './sources.js';

const MAX_IMG = 256 * 1024;
export const CLUB_ID = /^[a-z0-9-]{2,20}$/;

export async function clubSchema(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS clubs (id TEXT PRIMARY KEY, name TEXT, short TEXT, logo INTEGER DEFAULT 0, updated_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS avatars (user_id TEXT PRIMARY KEY, updated_at INTEGER)'),
  ]);
  // Klubbens id i klubbregisteret (server.clubs i oppsettet), når klubben finnes der
  await addColumn(db, 'clubs', 'reg_id INTEGER');
  await addColumn(db, 'clubs', 'logo_dark INTEGER DEFAULT 0');
  // Klubbens mål for flytimer i året (Klubb-siden viser hvor langt klubben er kommet). NULL: ikke satt.
  await addColumn(db, 'clubs', 'goal_hours INTEGER');
}

// Klubbregisteret: de offentlige opplysningene om klubbene (navn, sted, nettside, om klubben har opplæring) og
// kortnavnene klubbene selv bruker. Lista står i oppsettet (server.clubs i src/sources.js, se docs/kilder.md), ikke i
// repoet. loadClubs leser den inn for isolatet; uten oppsett er registeret tomt, og klubbene får kortnavn fra navnet.
let REG = { list: [], short: {} };
export function useClubs(c) {
  REG = { list: Array.isArray(c?.list) ? c.list : [], short: c?.short && typeof c.short === 'object' ? c.short : {} };
}
export async function loadClubs(env) { useClubs(cfgAt(await loadSources(env), 'server.clubs')); }
export const regClubs = () => REG.list;

// Klubben i registeret som har samme navn (store og små bokstaver, bindestreker og mellomrom teller ikke)
const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9æøå]+/g, '');
export const regById = (id) => REG.list.find((c) => c.id === +id) || null;
export const regByName = (name) => { const n = normName(name); return n ? REG.list.find((c) => normName(c.name) === n) || null : null; };
// Klubben i registeret for et klubbnavn fra en annen kilde: samme navn, ellers samme første ord (stedet) når bare én
// klubb i registeret og én i den andre lista (others) begynner med det (Testby Luftsportsklubb → Testby Luftsportklubb).
const firstWord = (s) => normName(String(s || '').trim().split(/[\s,&-]+/)[0]);
export function regMatch(name, others = []) {
  const exact = regByName(name);
  if (exact) return exact;
  const f = firstWord(name);
  if (f.length < 3 || others.filter((o) => firstWord(o) === f).length > 1) return null;
  const l = REG.list.filter((c) => firstWord(c.name) === f);
  return l.length === 1 ? l[0] : null;
}
export const regInfo = (c) => (c ? { id: c.id, short: regShort(c), city: c.city, web: c.web, training: c.training } : null);
/** Kortnavnet klubben bruker (fra registeret), ellers laget av navnet. */
export const regShort = (c) => REG.short[c.id] || shortFor(c.name);

/** Kortnavn fra klubbnavnet: forbokstavene, og K når siste ord ender på «klubb» (Bergen Hang- og Paraglidingklubb → BHPK). */
export function shortFor(name) {
  const words = String(name).split(/[\s,&-]+/).filter((w) => w && !/^(og|i|and)$/i.test(w));
  let s = words.map((w) => w[0]).join('');
  const last = words[words.length - 1] || '';
  if (/.klubb$/i.test(last)) s += 'K';
  return s.toUpperCase().slice(0, 6) || 'KLUBB';
}
/** Id fra klubbnavnet: små bokstaver uten æøå, høyst 20 tegn (Bergen Hang- og Paraglidingklubb → bergen-hang-og-paragl). */
export function slugFor(name) {
  const s = String(name).toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, 20).replace(/-+$/, '') || 'klubb';
}

// Klubben finnes så snart noen er medlem. Navnet kan endres av eieren av siden.
export async function ensureClub(db, id) {
  if (!id || !CLUB_ID.test(id)) return;
  await db.prepare('INSERT OR IGNORE INTO clubs (id, name, short, updated_at) VALUES (?1, ?2, ?2, ?3)').bind(id, id.toUpperCase(), Date.now()).run();
}

function imageType(buf) {
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

async function readImage(req) {
  const buf = await readBytes(req, MAX_IMG, 'Bildet er for stort (høyst 256 KB)');
  const type = imageType(buf);
  if (!type) throw Object.assign(new Error('Bare JPEG, PNG og WebP'), { status: 415 });
  return { buf, type };
}

// cache: false for bilder som bare noen får se (andres profilbilde). Da gjenbruker ikke nettleseren bildet etter at
// delingen er slått av (ASVS V14.3.2).
const imgResponse = (obj, cache = true) => new Response(obj.body, { headers: {
  'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
  'Cache-Control': cache ? 'private, max-age=300' : 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline',
} });

const profileOf = (raw) => { try { const p = JSON.parse(raw || '{}'); return p && typeof p === 'object' ? p : {}; } catch { return {}; } };
// Samme sertifikater som kilden: IPPI-nivåer for PG, SPG og HG, og ja/nei for de andre
export const RATINGS = { PG: /^(|PP[2-5])$/, SPG: /^(|SPG[2-5])$/, HG: /^(|SP[1-5])$/, HG2: /^(|HG2)$/, PPG: /^(|PPG)$/, PHG: /^(|PHG)$/, SEIL: /^(|Seilfly)$/, BALLONG: /^(|Ballong)$/ };

export async function clubRoutes(path, m, req, env, me, isAdmin, h) {
  const { json, err, readBody } = h;

  // Egen profil
  if (path === '/profile' && m === 'GET') {
    const row = await env.DB.prepare("SELECT value FROM kv WHERE user_id = ? AND key = 'profile'").bind(me.id).first();
    const av = await env.DB.prepare('SELECT updated_at FROM avatars WHERE user_id = ?').bind(me.id).first();
    const p = profileOf(row?.value);
    return json({ ratings: p.ratings || {}, bio: p.bio || '', pub: !!p.pub, statsVis: p.statsVis || 'privat', avatar: av ? av.updated_at : null });
  }
  if (path === '/profile' && m === 'PUT') {
    const b = await readBody(req, 4096);
    const ratings = {};
    for (const [k, re] of Object.entries(RATINGS)) { const v = String(b.ratings?.[k] || ''); if (!re.test(v)) return err(400, 'Ugyldig sertifikat'); if (v) ratings[k] = v; }
    const statsVis = ['privat', 'klubb', 'alle'].includes(b.statsVis) ? b.statsVis : 'privat';
    const p = { ratings, bio: String(b.bio || '').trim().slice(0, 300), pub: !!b.pub, statsVis };
    await env.DB.prepare("INSERT INTO kv (user_id, key, value) VALUES (?1, 'profile', ?2) ON CONFLICT(user_id, key) DO UPDATE SET value = ?2")
      .bind(me.id, JSON.stringify(p)).run();
    return json({ ok: true });
  }
  if (path === '/profile/avatar' && m === 'PUT') {
    const { buf, type } = await readImage(req);
    await env.TRACKS.put('img/u/' + me.id, buf, { httpMetadata: { contentType: type } });
    const now = Date.now();
    await env.DB.prepare('INSERT INTO avatars (user_id, updated_at) VALUES (?1, ?2) ON CONFLICT(user_id) DO UPDATE SET updated_at = ?2').bind(me.id, now).run();
    return json({ avatar: now });
  }
  if (path === '/profile/avatar' && m === 'DELETE') {
    await env.TRACKS.delete('img/u/' + me.id);
    await env.DB.prepare('DELETE FROM avatars WHERE user_id = ?').bind(me.id).run();
    return json({ ok: true });
  }

  // Profilbilde: ditt eget, eller en pilot som viser profilen, for klubben eller (med statistikk for alle) for alle
  let r = path.match(/^\/img\/u\/([A-Za-z0-9_-]{1,40})$/);
  if (r && m === 'GET') {
    if (r[1] !== me.id) {
      const u = await env.DB.prepare("SELECT u.club, k.value FROM users u LEFT JOIN kv k ON k.user_id = u.id AND k.key = 'profile' WHERE u.id = ?").bind(r[1]).first();
      const p = profileOf(u?.value);
      if (!u || !p.pub || !((!!me.club && u.club === me.club) || p.statsVis === 'alle')) return err(404, 'Finnes ikke');
    }
    const obj = await env.TRACKS.get('img/u/' + r[1]);
    return obj ? imgResponse(obj, r[1] === me.id) : err(404, 'Finnes ikke');
  }

  // Klubben: navn, kortnavn, logo og medlemmene som viser profilen
  if (path === '/club' && m === 'GET') {
    if (!me.club) return json({ club: null });
    await ensureClub(env.DB, me.club);
    const c = await env.DB.prepare('SELECT * FROM clubs WHERE id = ?').bind(me.club).first();
    const { results } = await env.DB.prepare(
      `SELECT u.id, u.name, u.full_name, k.value, a.updated_at AS avatar FROM users u
        LEFT JOIN kv k ON k.user_id = u.id AND k.key = 'profile' LEFT JOIN avatars a ON a.user_id = u.id
        WHERE u.club = ? ORDER BY u.full_name`).bind(me.club).all();
    const members = results.map((u) => {
      const p = profileOf(u.value), show = u.id === me.id || !!p.pub;
      return { id: u.id, name: u.full_name || u.name, me: u.id === me.id, pub: !!p.pub,
        ratings: show ? p.ratings || {} : {}, bio: show ? p.bio || '' : '', avatar: show ? u.avatar || null : null };
    });
    return json({ club: { id: c.id, name: c.name, short: c.short, logo: c.logo ? c.updated_at : null, logoDark: c.logo_dark ? c.updated_at : null,
      reg: regInfo(regById(c.reg_id) || regByName(c.name)), goalHours: c.goal_hours ?? null }, members, canEdit: isAdmin });
  }
  if (path === '/club' && m === 'PUT') {
    if (!me.club || !isAdmin) return err(403, 'Bare eieren av siden kan endre klubben');
    const b = await readBody(req, 2048);
    const name = String(b.name || '').trim().slice(0, 80), short = String(b.short || '').trim().slice(0, 12);
    if (!name || !short) return err(400, 'Navn og kortnavn må fylles ut');
    // Timemålet er valgfritt: et helt antall timer fra 1 til 100 000, eller tomt for ingen mål. Uten feltet endres det ikke.
    const goal = b.goalHours === undefined ? undefined : b.goalHours === null || b.goalHours === '' ? null : Number(b.goalHours);
    if (goal != null && !(Number.isInteger(goal) && goal >= 1 && goal <= 100000)) return err(400, 'Timemålet må være et helt tall fra 1 til 100 000');
    await ensureClub(env.DB, me.club);
    await env.DB.prepare(`UPDATE clubs SET name = ?2, short = ?3, updated_at = ?4${goal === undefined ? '' : ', goal_hours = ?5'} WHERE id = ?1`)
      .bind(...[me.club, name, short, Date.now(), ...(goal === undefined ? [] : [goal])]).run();
    return json({ ok: true });
  }
  // Den vanlige logoen (/club/logo) og logoen for mørkt tema (/club/logo/dark)
  r = path.match(/^\/club\/logo(\/dark)?$/);
  if (r && (m === 'PUT' || m === 'DELETE')) {
    if (!me.club || !isAdmin) return err(403, 'Bare eieren av siden kan endre klubben');
    await ensureClub(env.DB, me.club);
    const key = (r[1] ? 'img/club-dark/' : 'img/club/') + me.club;
    if (m === 'PUT') { const { buf, type } = await readImage(req); await env.TRACKS.put(key, buf, { httpMetadata: { contentType: type } }); }
    else await env.TRACKS.delete(key);
    await env.DB.prepare(r[1] ? 'UPDATE clubs SET logo_dark = ?2, updated_at = ?3 WHERE id = ?1' : 'UPDATE clubs SET logo = ?2, updated_at = ?3 WHERE id = ?1')
      .bind(me.club, m === 'PUT' ? 1 : 0, Date.now()).run();
    return json({ ok: true });
  }
  r = path.match(/^\/img\/club\/([a-z0-9-]{2,20})(\/dark)?$/);
  if (r && m === 'GET') {
    if (r[1] !== me.club) return err(404, 'Finnes ikke');
    const obj = await env.TRACKS.get((r[2] ? 'img/club-dark/' : 'img/club/') + r[1]);
    return obj ? imgResponse(obj) : err(404, 'Finnes ikke');
  }
  return null;
}
