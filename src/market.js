// Nytt utstyr på markedet (beslutning 0040): én gang i uka ser Workeren etter vinger, seler og nødskjermer som er
// kommet til i testlista og hos produsentene i produsentregisteret (src/makers.js). Vinger som mangler i
// vingeregisteret, og nye seler og nødskjermer, havner i en liste som bare eieren ser (Klubb › Vinger). Ingenting
// legges inn i registeret av seg selv.
//
// - Testlista står i oppsettet for kildene (`server.market`, docs/kilder.md), ikke i repoet. Bare den første siden
//   per type leses, og bare navn, produsent, testnummer og dato tas vare på.
// - Produsentsidene leses bare når robotreglene tillater det, og bare lenkene til modellene tas vare på.
// - Første gang en side leses, regnes alt som ikke er en vinge som mangler i registeret, som kjent fra før, så lista
//   bare viser det som er nytt etter det.
// - Tilstanden ligger i app_kv «market:watch»: { runs: { at }, items: { nøkkel: funn } }.
import { matchGlider, modelById } from './wings.js';
import { MAKERS, robotsAllows, modelLinks } from './makers.js';
import { fetchOut } from './outbound.js';
import { loadSources, pick } from './sources.js';

const UA = 'flights.hofstad.net vingeregister (+https://flights.hofstad.net/personvern)';
const KEY = 'market:watch';
const WEEK = 7 * 864e5;
const MAX_ITEMS = 3000;
export const KINDS = { glider: 'Vinge', harness: 'Sele', reserve: 'Nødskjerm', mixed: 'Produkt' };

const SIZE = /\s+(?:\d{2,3}(?:[.,]\d)?\+?|X{0,3}S|SM|MS|M|ML|L|X{1,3}L)$/i;
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Navnet uten størrelsen på slutten («Chili 6 75» → «Chili 6»). */
export function baseName(name) {
  // Bare én størrelse tas bort, så «Boomerang 12 S» blir «Boomerang 12»
  const s = String(name || '').replace(/\s+/g, ' ').trim();
  return s.includes(' ') ? s.replace(SIZE, '').trim() : s;
}
/** Et pent navn fra lenken («mito-3-rs» → «Mito 3 RS»). */
export function slugName(slug) {
  return String(slug).split(/[-_]+/).filter(Boolean).map((w) => (/^(rs|gt|ul|x|p|xc|nt|r)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
}
/** Vingen i registeret for et navn, bare når merket i registeret står i navnet (så «Elevate Pulse» ikke blir UPs Pulse). */
export function knownGlider(text) {
  const r = matchGlider(text);
  if (!r.id) return null;
  const m = modelById(r.id);
  return m && ` ${norm(text)} `.includes(` ${norm(m.brand)} `) ? m.id : null;
}

/**
 * Radene i testlista, etter formatet i oppsettet: { row, name, maker, test, date } er regulære uttrykk med verdien i
 * gruppe 1 (row deler siden i rader), og strip fjerner typen foran navnet. Gir [{ name, maker, test, date }].
 */
export function parseList(html, fmt) {
  const out = [];
  if (!fmt || !fmt.row || !fmt.name) return out;
  const get = (re, s) => { if (!re) return null; const m = s.match(new RegExp(re, 's')); return m ? decode(m[1]).replace(/\s+/g, ' ').trim() : null; };
  for (const part of String(html || '').split(new RegExp(fmt.row)).slice(1)) {
    let name = get(fmt.name, part);
    if (!name) continue;
    if (fmt.strip) name = name.replace(new RegExp(fmt.strip, 'i'), '').trim();
    const d = get(fmt.date, part);
    out.push({ name, maker: get(fmt.maker, part), test: get(fmt.test, part), date: d ? isoDate(d) : null });
  }
  return out;
}
function decode(s) {
  // Én gang over teksten, så «&amp;lt;» blir «&lt;» og ikke «<»
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', szlig: 'ß', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü' };
  return String(s).replace(/<[^>]*>/g, ' ').replace(/&(#\d{1,5}|[a-zA-Z]{2,6});/g, (m, k) => (k[0] === '#' ? String.fromCharCode(+k.slice(1)) : named[k] ?? m));
}
function isoDate(s) {
  const m = String(s).match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const i = String(s).match(/\d{4}-\d\d-\d\d/);
  return i ? i[0] : null;
}

/** Leser tilstanden fra app_kv. */
export async function loadWatch(db) {
  const r = await db.prepare('SELECT value FROM app_kv WHERE key = ?1').bind(KEY).first().catch(() => null);
  try { const v = JSON.parse(r?.value || '{}'); return { runs: v.runs || {}, items: v.items || {} }; } catch { return { runs: {}, items: {} }; }
}
async function saveWatch(db, w) {
  const keys = Object.keys(w.items);
  if (keys.length > MAX_ITEMS) {
    // De eldste som er kjent fra før eller skjult, går først
    keys.sort((a, b) => ((w.items[a].state === 'new') - (w.items[b].state === 'new')) || String(w.items[a].first).localeCompare(String(w.items[b].first)));
    for (const k of keys.slice(0, keys.length - MAX_ITEMS)) delete w.items[k];
  }
  await db.prepare('INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(KEY, JSON.stringify(w)).run();
}

/**
 * Legger funnene inn i tilstanden. found: [{ key, kind, maker, model, via, url?, test?, date? }]. first: første gang
 * kilden leses. Vinger som finnes i registeret, er «known»; første gang er resten «baseline», unntatt vinger som
 * mangler i registeret, som alltid er «new». Funn som er skjult, forblir skjult.
 */
export function merge(w, found, { first, today }) {
  let added = 0;
  for (const f of found) {
    const known = f.kind === 'glider' || f.kind === 'mixed' ? knownGlider(`${f.maker || ''} ${f.model}`) : null;
    const old = w.items[f.key];
    if (old) {
      old.seen = today;
      if (f.date && (!old.date || f.date > old.date)) { old.date = f.date; old.test = f.test || old.test; }
      if (known && old.state === 'new') { old.state = 'known'; old.id = known; }
      continue;
    }
    const state = known ? 'known' : f.kind === 'glider' ? 'new' : first ? 'baseline' : 'new';
    w.items[f.key] = { kind: f.kind, maker: f.maker || null, model: f.model, via: f.via, ...(f.url ? { url: f.url } : {}), ...(f.test ? { test: f.test } : {}), ...(f.date ? { date: f.date } : {}), ...(known ? { id: known } : {}), state, first: today, seen: today };
    if (state === 'new') added++;
  }
  return added;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Leser testlista (oppsettet `server.market`): [{ key, kind, maker, model, via, test, date }] per modell. */
export async function readLists(cfg, fetcher = fetchOut, pause = 1000) {
  const out = [];
  for (const l of (cfg && cfg.lists) || []) {
    if (!l.url || !KINDS[l.kind]) continue;
    const r = await fetcher(l.url, { headers: { 'User-Agent': UA, Accept: 'text/html' } }, { ms: 20e3 }).catch(() => null);
    if (!r || !r.ok) { out.failed = (out.failed || 0) + 1; continue; }
    const byModel = new Map();
    for (const row of parseList(await r.text(), cfg.format)) {
      const model = baseName(row.name), k = `list:${l.kind}:${norm(model)}`;
      const x = byModel.get(k);
      if (!x || (row.date && (!x.date || row.date > x.date))) byModel.set(k, { key: k, kind: l.kind, maker: row.maker, model, via: 'list', test: row.test, date: row.date });
    }
    out.push(...byModel.values());
    if (pause) await wait(pause);
  }
  return out;
}

/** Leser modellsidene hos produsentene som tillater roboter. Gir { found, read, blocked, failed }. */
export async function readMakers(makers = MAKERS, fetcher = fetchOut, pause = 1000) {
  const found = [], res = { read: 0, blocked: [], failed: 0 }, robots = new Map();
  for (const mk of makers) {
    if (mk.robots === false) { res.blocked.push(mk.name); continue; }
    const pages = new Map();
    for (const p of mk.pages || []) {
      const u = new URL(p.url);
      if (!robots.has(u.origin)) {
        const r = await fetcher(u.origin + '/robots.txt', { headers: { 'User-Agent': UA } }, { ms: 10e3 }).catch(() => null);
        robots.set(u.origin, r && r.ok && !/html/i.test(r.headers.get('content-type') || '') ? await r.text() : '');
      }
      if (!robotsAllows(robots.get(u.origin), u.pathname)) { if (!res.blocked.includes(mk.name)) res.blocked.push(mk.name); continue; }
      if (!pages.has(p.url)) {
        const r = await fetcher(p.url, { headers: { 'User-Agent': UA, Accept: 'text/html' } }, { ms: 20e3 }).catch(() => null);
        pages.set(p.url, r && r.ok ? await r.text() : null);
        if (pause) await wait(pause);
      }
      const html = pages.get(p.url);
      if (html == null) { res.failed++; continue; }
      res.read++;
      for (const l of modelLinks(html, p, mk.skip)) found.push({ key: `maker:${norm(mk.name)}:${p.kind}:${l.slug}`, kind: p.kind, maker: mk.name, model: slugName(l.slug), via: 'maker', url: l.url });
    }
  }
  return { found, ...res };
}

/**
 * Jobben, fra cron hver 6. time: gjør noe bare når det er gått en uke siden sist. Første gang per kilde regnes det som
 * finnes, som kjent (se merge).
 */
export async function marketJob(env, { now = Date.now(), fetcher = fetchOut, pause = 1000, force = false, makers = MAKERS } = {}) {
  const w = await loadWatch(env.DB);
  if (!force && w.runs.at && now - Date.parse(w.runs.at) < WEEK) return 'venter til neste uke';
  const today = new Date(now).toISOString().slice(0, 10);
  const cfg = pick(await loadSources(env), 'server.market');
  const lists = await readLists(cfg, fetcher, pause);
  const mk = await readMakers(makers, fetcher, pause);
  const a = merge(w, lists, { first: !w.runs.lists, today });
  const b = merge(w, mk.found, { first: !w.runs.makers, today });
  w.runs = { at: new Date(now).toISOString(), lists: w.runs.lists || (lists.length ? today : null), makers: w.runs.makers || (mk.read ? today : null) };
  await saveWatch(env.DB, w);
  return `${a + b} nye (testlista ${lists.length} modeller, ${mk.read} sider hos produsentene${mk.blocked.length ? `, ${mk.blocked.length} stenger for roboter` : ''}${mk.failed + (lists.failed || 0) ? `, ${mk.failed + (lists.failed || 0)} feil` : ''})`;
}

/** Lista til eieren: de nye først, så de skjulte. label er navnet på testlista fra oppsettet. */
export function marketView(w, label = null) {
  const items = Object.entries(w.items).filter(([, x]) => x.state === 'new' || x.state === 'seen')
    .map(([key, x]) => ({ key, kind: x.kind, maker: x.maker, model: x.model, via: x.via, url: x.url || null, test: x.test || null, date: x.date || null, first: x.first, state: x.state }))
    .sort((a, b) => (a.state === 'new' ? 0 : 1) - (b.state === 'new' ? 0 : 1) || String(b.first).localeCompare(String(a.first)) || String(b.date || '').localeCompare(String(a.date || '')));
  return { at: w.runs.at || null, label, items, kinds: KINDS };
}

/** /api/wings/market (GET, bare eieren) og /api/wings/market/seen (POST { key, seen }, bare eieren). */
export async function marketRoutes(path, m, req, env, isOwner, { json, err, readBody }) {
  if (path === '/wings/market' && m === 'GET') {
    if (!isOwner) return err(403, 'Bare eieren ser nytt utstyr på markedet');
    const cfg = pick(await loadSources(env), 'server.market');
    return json(marketView(await loadWatch(env.DB), (cfg && cfg.label) || null), 200, { 'Cache-Control': 'private, no-store' });
  }
  if (path === '/wings/market/seen' && m === 'POST') {
    if (!isOwner) return err(403, 'Bare eieren kan skjule funn');
    const b = await readBody(req, 2000);
    const key = typeof b.key === 'string' ? b.key.slice(0, 200) : '';
    const w = await loadWatch(env.DB);
    if (!Object.hasOwn(w.items, key)) return err(404, 'Ukjent funn');
    w.items[key].state = b.seen === false ? 'new' : 'seen';
    await saveWatch(env.DB, w);
    return json({ ok: true });
  }
  return null;
}
