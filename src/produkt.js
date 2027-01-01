// Flylogg som del av den samlede siden på app.hofstad.net: meny, kort til «I dag» og treff i søket, etter kontrakten i
// hofstadnet/app (docs/produkt.md, beslutning 0003). Skjemaet for svarene står i contracts/produkt/v1.json.
//
// Svarene er bare tekst og tall, og skallet bygger elementene selv. Adressene (href) er relative til delens prefiks, og
// Flylogg bruker sidene i adressen etter # («#/turer»). Bare det brukeren ellers ser i Flylogg, er med: turene følger
// synligheten på hver tur, pilotene valget for statistikken, og klubbpilotene bare for den som har hentet dem.
// Søketeksten logges aldri.

import { loadSources, pick } from './sources.js';
import { canSeeStats, profileOf } from './members.js';
import { extDb } from './extdb.js';
import { extOf, viewSeen } from './extview.js';
import { displayNames } from './startnames.js';
import { reminders } from '../public/js/app/gearplan.js';
import { askAllowed, askConf } from './ask.js';

const HEADERS = { 'Cache-Control': 'private, max-age=60' };
const SEARCH_PAGE = 500;
export const LIMITS = { items: 14, cards: 3, rows: 5, hits: 8, qMin: 2, qMax: 80, steps: 5 };

// Samme punkter og grupper som Flyloggs egen sidemeny (public/index.html). icon: navnet på ikonet i fellespakken
// (konto/shell/v1/icons.js i hofstadnet/account). Et ikon pakken ikke har ennå, vises ikke. group: overskriften i menyen.
// tab: i bunnmenyen på mobil, som Flyloggs egen menylinje (Oversikt, Turer, Logg tur, Dag og Mer).
const MENU = [
  { id: 'oversikt', label: 'Oversikt', href: '#/oversikt', icon: 'oversikt', group: 'Meg', tab: true },
  { id: 'logg', label: 'Logg tur', href: '#/logg', primary: true, icon: 'pluss', group: 'Meg' },
  { id: 'turer', label: 'Turer', href: '#/turer', icon: 'liste', group: 'Meg', tab: true },
  { id: 'utstyr', label: 'Utstyr', href: '#/utstyr', icon: 'utstyr', group: 'Meg' },
  { id: 'oppgaver', label: 'Oppgaver', href: '#/oppgaver', icon: 'oppgaver', group: 'Meg' },
  { id: 'sok', label: 'Søk', href: '#/sok', icon: 'sok', group: 'Fellesskap' },
  { id: 'spor', label: 'Spør om turene', href: '#/spor', icon: 'sok', group: 'Fellesskap', ask: true },
  { id: 'dag', label: 'Dagsvisning', href: '#/dag', icon: 'dag', group: 'Fellesskap', tab: true },
  { id: 'klubb', label: 'Klubb', href: '#/klubb', icon: 'klubb', group: 'Fellesskap' },
  { id: 'konkurranser', label: 'Konkurranser', href: '#/konkurranser', icon: 'konkurranser', group: 'Fellesskap' },
  { id: 'kart', label: 'Kart', href: '#/kart', icon: 'kart', group: 'Fellesskap' },
  { id: 'flysteder', label: 'Flysteder', href: '#/flysteder', icon: 'sted', group: 'Fellesskap' },
  { id: 'innstillinger', label: 'Innstillinger i Flylogg', href: '#/innstillinger', icon: 'innstillinger', group: 'Meg' },
];

/** Tomme svar: brukeren har ikke tilgang til Flylogg. */
export const EMPTY = { meny: { v: 1, items: [] }, kort: { v: 1, cards: [] }, sok: { v: 1, hits: [] }, varsler: { v: 1, part: 'flylogg', items: [] } };

// Datoen i dag i Norge (turene har lokal dato)
export const osloDay = (now = Date.now()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(new Date(now));
// Uten forskjell på store og små bokstaver og aksenter, og ø/æ/å som o/ae/a, som søket i Flylogg (pageSearch i public/js/app/search.js)
export const norm = (t) => String(t || '').toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const text = (v, max = 80) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
const json = (v) => { try { return JSON.parse(v); } catch { return null; } };
const dm = (d) => { const [y, m, dd] = String(d || '').split('-'); return y && m && dd ? `${+dd}.${+m}.${y}` : ''; };
const dmShort = (d) => dm(d).replace(/\.\d{4}$/, '.');
const km = (v) => (v > 0 ? `${(Math.round(v * 10) / 10).toLocaleString('nb-NO')} km` : '');
function dur(sec) {
  const m = Math.round((+sec || 0) / 60);
  if (!m) return '';
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} t${m % 60 ? ' ' + (m % 60) + ' min' : ''}`;
}
const join = (...p) => p.filter(Boolean).join(' · ');
const nOf = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Flystedene: registeret i oppsettet for kildene og brukerens egne. Navnet på en tur kommer derfra, ellers fra turen.
async function sitesFor(env, me) {
  const reg = pick(await loadSources(env), 'register.sites');
  const own = json((await env.DB.prepare(`SELECT value FROM kv WHERE user_id = ?1 AND key = 'sites'`).bind(me.id).first())?.value);
  const map = new Map();
  for (const s of [...(Array.isArray(reg) ? reg : []), ...(Array.isArray(own) ? own : [])]) {
    if (!s || typeof s !== 'object' || s.kind === 'landing' || typeof s.site !== 'string' || !s.siteName) continue;
    const had = map.get(s.site);
    if (!had || (s.main && !had.main)) map.set(s.site, { id: s.site, name: text(s.siteName), ele: Number.isFinite(s.ele) ? Math.round(s.ele) : had?.ele ?? null, main: !!s.main });
  }
  return map;
}
const siteOf = (sites, f) => (f.siteId && sites.get(f.siteId)?.name) || text(f.launchName) || 'Ukjent startsted';

// Turene brukeren kan se, med samme regel som turlista (listFlights i worker.js). mine: bare egne. day: bare den dagen.
// limit/offset: nyeste først (dato, så starttid), sortert og avgrenset i databasen, så et lite svar ikke leser alle turene.
async function visibleFlights(env, me, { mine = false, day = null, club = false, limit = null, offset = 0 } = {}) {
  const where = mine ? 'f.owner = ?1'
    : `(f.owner = ?1 OR f.visibility = 'offentlig' OR (f.visibility = 'klubb' AND ?2 IS NOT NULL AND u.club = ?2))${club ? ' AND ?2 IS NOT NULL AND u.club = ?2' : ''}`;
  const { results } = await env.DB.prepare(`SELECT f.id, f.owner, f.date, f.data, u.full_name AS owner_full, u.name AS owner_name FROM flights f JOIN users u ON u.id = f.owner
    WHERE ${where} AND (?3 IS NULL OR f.date = ?3)${limit ? ` ORDER BY f.date DESC, json_extract(f.data, '$.start') DESC LIMIT ${Math.trunc(limit)} OFFSET ${Math.trunc(offset)}` : ''}`).bind(me.id, me.club || null, day).all();
  return results.map((r) => ({ ...r, f: json(r.data) || {} }));
}
const newest = (a, b) => String(b.date).localeCompare(String(a.date)) || (b.f.start || 0) - (a.f.start || 0);

// ---------- Kort ----------
async function myFlightsCard(env, me, sites, today) {
  const rows = (await visibleFlights(env, me, { mine: true, limit: LIMITS.rows })).sort(newest);
  if (!rows.length) return { id: 'mine-turer', title: 'Mine siste turer', priority: 30, kind: 'status', tone: 'calm', note: 'Ingen turer ennå. Logg den første.', href: '#/logg' };
  return {
    id: 'mine-turer', title: 'Mine siste turer', priority: rows[0].date === today ? 75 : 60, kind: 'list', href: '#/turer',
    rows: rows.slice(0, LIMITS.rows).map((r) => ({ label: siteOf(sites, r.f), value: join(r.date === today ? 'I dag' : dmShort(r.date), dur(r.f.duration), km(r.f.stats?.score?.km)), href: '#/tur/' + encodeURIComponent(r.id) })),
  };
}

// Fløyet i dag (id klubben-i-dag): turene fra medlemmene i klubben som brukeren kan se, og klubbturene brukeren selv har hentet. Bare antall
// piloter og lengste tur per startsted, ingen navn.
async function clubTodayCard(env, me, sites, today) {
  const by = new Map();
  const add = (site, pilot, dist) => {
    const x = by.get(site) || { site, pilots: new Set(), best: 0 };
    x.pilots.add(pilot); x.best = Math.max(x.best, +dist || 0); by.set(site, x);
  };
  if (me.club) for (const r of await visibleFlights(env, me, { day: today, club: true })) add(siteOf(sites, r.f), 'u:' + r.owner, r.f.stats?.score?.km);
  let hasExt = false;
  try {
    const { db } = await extDb(env);
    const xo = extOf(env, me);
    hasExt = !!await db.prepare('SELECT 1 FROM ext_pilots WHERE owner = ?1 AND scope IS NULL LIMIT 1').bind(xo.id).first();
    if (hasExt) {
      const { results } = await db.prepare(`SELECT f.pilot_id, f.takeoff, f.km, p.linked_user FROM ext_flights f JOIN ext_pilots p ON p.owner = f.owner AND p.id = f.pilot_id
        WHERE f.owner = ?1 AND f.date = ?2 AND f.copy_of IS NULL AND p.hidden = 0 AND p.scope IS NULL${viewSeen(xo)}`).bind(xo.id, today).all();
      for (const r of results) add(text(r.takeoff) || 'Ukjent startsted', r.linked_user ? 'u:' + r.linked_user : 'x:' + r.pilot_id, r.km);
    }
  } catch { /* uten klubbdata vises bare turene i Flylogg */ }
  if (!me.club && !hasExt) return null;
  // Navnene hos kilden blir våre navn (src/startnames.js), og startene med samme navn hos oss telles sammen
  try {
    const names = await displayNames(env.DB, [...by.keys()]);
    for (const [raw, x] of [...by]) {
      const d = names.get(raw);
      if (!d || d === raw) continue;
      by.delete(raw);
      const had = by.get(d);
      if (had) { x.pilots.forEach((p) => had.pilots.add(p)); had.best = Math.max(had.best, x.best); } else by.set(d, { ...x, site: d });
    }
  } catch { /* uten navnene vises navnene hos kilden */ }
  const list = [...by.values()].sort((a, b) => b.pilots.size - a.pilots.size || b.best - a.best);
  const pilots = new Set(list.flatMap((x) => [...x.pilots])).size;
  if (!list.length) return { id: 'klubben-i-dag', title: 'Fløyet i dag', priority: 20, kind: 'status', tone: 'calm', note: 'Ingen turer i klubben i dag ennå.', href: '#/klubb', icon: 'konto' };
  const card = {
    id: 'klubben-i-dag', title: 'Fløyet i dag', priority: pilots >= 3 ? 85 : 65, kind: 'list', href: '#/dag/' + today,
    rows: list.slice(0, LIMITS.rows).map((x) => ({ label: x.site, value: join(nOf(x.pilots.size, 'pilot', 'piloter'), x.best > 0 ? 'lengste ' + km(x.best) : ''), tone: 'ok' })),
  };
  // Mange i lufta: kortet kan bli toppfeltet i «I dag»
  if (pilots >= 3) Object.assign(card, { hero: true, action: { label: 'Se dagen', href: '#/dag/' + today } });
  return card;
}

// Oppgavene for lokal flying (kv «tasks», bare egne): de sist brukte, og beste forsøk på hver
async function tasksCard(env, me) {
  const tasks = json((await env.DB.prepare(`SELECT value FROM kv WHERE user_id = ?1 AND key = 'tasks'`).bind(me.id).first())?.value);
  if (!Array.isArray(tasks) || !tasks.length) return null;
  const last = (t) => Math.max(t.updated || t.created || 0, ...(t.attempts || []).map((a) => Date.parse(a.date) || 0));
  return {
    id: 'oppgaver', title: 'Oppgaver', priority: 40, kind: 'list', href: '#/oppgaver',
    rows: [...tasks].sort((a, b) => last(b) - last(a)).slice(0, LIMITS.rows).map((t) => {
      const at = t.attempts || [], made = at.find((a) => a.made), best = at.reduce((b, a) => (!b || a.tagged > b.tagged ? a : b), null);
      return made ? { label: text(t.name), value: 'Fullført', tone: 'ok' }
        : best ? { label: text(t.name), value: `${best.tagged} av ${best.of} punkter`, tone: 'warn' }
          : { label: text(t.name), value: 'Ikke prøvd', tone: 'calm' };
    }),
  };
}

// ---------- Kom i gang ----------
// Stegene for en ny pilot i «Kom i gang» på «I dag» (steps i kontrakten). Bygger bare på det Flylogg alt lagrer: valget
// for nye turer (kv «prefs».visibility, samme som velkomsten og Innstillinger i Flylogg), om det finnes en egen tur, og
// klubben eller en forespørsel om å bli med. Standarden «Alle i Flylogg» endres ikke: steget sier bare fra om valget.
// Hopp over lagres av skallet i Konto (api/konto/prefs/komigang), ikke her.
export async function steps(env, me) {
  const prefs = json((await env.DB.prepare(`SELECT value FROM kv WHERE user_id = ?1 AND key = 'prefs'`).bind(me.id).first())?.value) || {};
  const own = await env.DB.prepare('SELECT 1 FROM flights WHERE owner = ?1 LIMIT 1').bind(me.id).first();
  const out = [
    { id: 'synlighet', title: 'Velg hvem som ser turene dine', label: 'Velg synlighet', href: '#/innstillinger', done: !!prefs.visibility,
      note: 'Nye turer vises for alle som er logget inn i Flylogg til du velger noe annet. Notater vises aldri til andre.' },
    { id: 'forste-tur', title: 'Logg eller importer den første turen', label: 'Logg tur', href: '#/logg', done: !!own,
      note: 'Last opp spor fra appen eller instrumentet, eller før inn en tur uten spor.' },
  ];
  let clubs = null, asked = null;
  try {
    clubs = await env.DB.prepare('SELECT 1 FROM clubs LIMIT 1').first();
    asked = me.club ? null : await env.DB.prepare('SELECT 1 FROM club_requests WHERE user_id = ?1').bind(me.id).first();
  } catch { /* uten klubbtabellene: ikke noe klubbsteg */ }
  if (me.club || clubs) {
    out.push({ id: 'klubb', title: 'Bli med i klubben', label: asked ? 'Se klubben' : 'Be om å bli med', href: '#/klubb', done: !!me.club || !!asked,
      note: asked ? 'Forespørselen er sendt.' : 'Da ser du klubbens turer og topplister.' });
  }
  return out;
}

export async function cards(env, me, now = Date.now()) {
  const today = osloDay(now), sites = await sitesFor(env, me);
  const got = await Promise.allSettled([myFlightsCard(env, me, sites, today), clubTodayCard(env, me, sites, today), tasksCard(env, me), steps(env, me)]);
  const out = { v: 1, cards: got.slice(0, 3).filter((x) => x.status === 'fulfilled' && x.value).map((x) => x.value).slice(0, LIMITS.cards) };
  if (got[3].status === 'fulfilled') out.steps = got[3].value.slice(0, LIMITS.steps);
  return out;
}

// ---------- Søk ----------
const rank = (v) => (x) => [norm(x.label).startsWith(v) ? 0 : 1, -(x.n || 0), x.label];
const byRank = (v) => (a, b) => { const [x, y] = [rank(v)(a), rank(v)(b)]; return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2], 'nb'); };

export async function search(env, me, q) {
  const v = norm(String(q || '').trim().slice(0, LIMITS.qMax));
  if (v.length < LIMITS.qMin) return { v: 1, hits: [] };
  const sites = await sitesFor(env, me);
  const steder = [...sites.values()].filter((s) => norm(s.name).includes(v))
    .map((s) => ({ kind: 'sted', label: s.name, sub: join('Flysted', s.ele != null ? `${s.ele} moh` : ''), href: '#/flysted/' + encodeURIComponent(s.id) }));
  // Stedene med startene under (src/places.js): navnet, aliasene og navnene hos kilden treffer, og kommunen står ved
  // navnet. Startene som hører til et sted, vises ikke for seg selv etterpå.
  const placed = new Set();
  try {
    const words = String(q).trim().slice(0, LIMITS.qMax).split(/[\s,]+/).filter((w) => w.length >= LIMITS.qMin).slice(0, 4);
    if (words.length) {
      const hay = "(p.name || ' ' || COALESCE(p.aliases, '') || ' ' || COALESCE((SELECT group_concat(f.name, ' ') FROM place_starts s JOIN fl_sites f ON f.start_id = s.start_id WHERE s.place_id = p.id), ''))";
      const { results } = await env.DB.prepare(`SELECT p.id, p.name, p.municipality, (SELECT group_concat(start_id) FROM place_starts s WHERE s.place_id = p.id) AS starts
        FROM places p WHERE ${words.map((_, i) => `${hay} LIKE ?${i + 1}`).join(' AND ')} ORDER BY length(p.name) LIMIT 20`).bind(...words.map((w) => `%${w}%`)).all();
      const names = new Set(steder.map((x) => norm(x.label)));
      for (const r of results) {
        const ids = String(r.starts || '').split(',').filter((x) => /^\d{1,9}$/.test(x));
        if (!ids.length) continue;
        const reg = sites.get(r.id);
        if (reg) {
          const href = '#/flysted/' + encodeURIComponent(r.id), hit = steder.find((x) => x.href === href);
          if (hit) { if (r.municipality) hit.sub = join(hit.sub, text(r.municipality)); } else steder.push({ kind: 'sted', label: reg.name, sub: join('Flysted', text(r.municipality || '')), href });
          ids.forEach((x) => placed.add(x));
          continue;
        }
        ids.forEach((x) => placed.add(x));
        steder.push({ kind: 'sted', label: text(r.name), sub: join('Flysted', text(r.municipality || '')), href: '#/flysted/fl-' + ids[0] });
      }
    }
  } catch { /* uten stedene */ }
  // Startstedsregisteret (fl_sites), som søket i Flylogg (#/sok): hvert sted har egen side (#/flysted/fl-<startId>)
  try {
    const words = String(q).trim().slice(0, LIMITS.qMax).split(/[\s,]+/).filter((w) => w.length >= LIMITS.qMin).slice(0, 4);
    if (words.length) {
      const { results } = await env.DB.prepare(`SELECT start_id, COALESCE(disp, name) AS name, ele, COALESCE(municipality, locality, region) AS area FROM fl_sites WHERE ${words.map((_, i) => `(name LIKE ?${i + 1} OR disp LIKE ?${i + 1})`).join(' AND ')} ORDER BY length(name) LIMIT 20`)
        .bind(...words.map((w) => `%${w}%`)).all();
      const names = new Set(steder.map((x) => norm(x.label)));
      for (const r of results) {
        // Like navn i ulike kommuner er ulike steder («Storlitinden · Harstad»)
        const key = norm(r.name) + '|' + norm(r.area || '');
        if (!/^\d{1,9}$/.test(String(r.start_id)) || !r.name || names.has(norm(r.name)) || names.has(key) || placed.has(String(r.start_id))) continue;
        names.add(key);
        steder.push({ kind: 'sted', label: text(r.name), sub: join('Flysted', text(r.area || ''), Number.isFinite(r.ele) ? `${Math.round(r.ele)} moh` : ''), href: '#/flysted/fl-' + r.start_id });
      }
    }
  } catch { /* uten registeret */ }
  steder.sort(byRank(v));

  // Brukerne av Flylogg som viser statistikken sin for deg (samme regel som Piloter), og klubbpilotene du har hentet
  const { results: users } = await env.DB.prepare(`SELECT u.id, u.full_name, u.name, u.club, c.short AS club_short, k.value AS profile FROM users u
    LEFT JOIN clubs c ON c.id = u.club LEFT JOIN kv k ON k.user_id = u.id AND k.key = 'profile'`).all();
  const seen = users.filter((u) => canSeeStats(me, u, profileOf(u.profile).statsVis || 'privat'));
  const piloter = seen.filter((u) => norm(u.full_name || u.name).includes(v))
    .map((u) => ({ kind: 'pilot', label: text(u.full_name || u.name), sub: join('Pilot i Flylogg', text(u.club_short, 20)), href: '#/piloter/' + encodeURIComponent(u.id) }));
  try {
    const { db } = await extDb(env), linked = new Set(seen.map((u) => u.id));
    const xo = extOf(env, me);
    const { results } = await db.prepare(`SELECT id, name, linked_user FROM ext_pilots WHERE owner = ?1 AND hidden = 0 AND merged_into IS NULL AND scope IS NULL${viewSeen(xo, '')}`).bind(xo.id).all();
    for (const p of results) {
      if ((p.linked_user && linked.has(p.linked_user)) || !/^fl-\d{1,9}$/.test(p.id) || !norm(p.name).includes(v)) continue;
      piloter.push({ kind: 'pilot', label: text(p.name), sub: 'Klubbpilot', href: '#/klubbpiloter/' + p.id });
    }
  } catch { /* uten klubbdata */ }
  piloter.sort(byRank(v));

  // Turene du kan se, etter startsted, landing eller dato (24.12.2026 eller 2026-12-24), nyeste først
  // Nyeste først, 500 om gangen, til det er nok treff: et søk med noen få treff blant de siste turene leser ikke alt
  const found = [];
  for (let offset = 0; found.length < LIMITS.hits; offset += SEARCH_PAGE) {
    const page = await visibleFlights(env, me, { limit: SEARCH_PAGE, offset });
    found.push(...page.filter((r) => norm([siteOf(sites, r.f), r.f.landingName, r.date, dm(r.date)].join(' ')).includes(v)));
    if (page.length < SEARCH_PAGE) break;
  }
  const turer = found.sort(newest)
    .map((r) => {
      const own = r.owner === me.id, pilot = own ? '' : r.f.pilot && r.f.pilot.me === false ? text(r.f.pilot.name) : text(r.owner_full || r.owner_name);
      return { kind: 'tur', label: join(siteOf(sites, r.f), dm(r.date)), sub: join('Tur', dur(r.f.duration), km(r.f.stats?.score?.km), pilot), href: '#/tur/' + encodeURIComponent(r.id) };
    });

  // Høyst 8: først inntil tre steder og tre piloter, resten fylles med turer og så det som er igjen
  const hits = [...steder.slice(0, 3), ...piloter.slice(0, 3)];
  for (const x of [...turer, ...steder.slice(3), ...piloter.slice(3)]) { if (hits.length >= LIMITS.hits) break; hits.push(x); }
  return { v: 1, hits: hits.slice(0, LIMITS.hits) };
}

// Varsler i Konto (kontrakten «varsler»): påminnelsene om utstyret, med samme regler som Utstyr i nettleseren
// (public/js/app/gearplan.js). Bare egne vinger og eget utstyr, og flytiden fra egne turer etter den eldste sjekken.
async function alerts(env, me) {
  const { results } = await env.DB.prepare("SELECT key, value FROM kv WHERE user_id = ?1 AND key IN ('wings', 'gear')").bind(me.id).all();
  const kv = Object.fromEntries(results.map((r) => [r.key, json(r.value)]));
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const wings = list(kv.wings).filter((w) => w.active && (!w.ownership || w.ownership === 'egen') && /^\d{4}-\d{2}-\d{2}$/.test(w.lastCheck || ''));
  const byWing = new Map();
  if (wings.length) {
    const from = wings.map((w) => w.lastCheck).sort()[0];
    const { results: fl } = await env.DB.prepare(`SELECT date, json_extract(data, '$.wingId') AS wing, json_extract(data, '$.duration') AS duration, json_extract(data, '$.starts') AS starts
      FROM flights WHERE owner = ?1 AND date >= ?2`).bind(me.id, from).all();
    for (const f of fl) {
      if (!f.wing) continue;
      if (!byWing.has(f.wing)) byWing.set(f.wing, []);
      byWing.get(f.wing).push({ date: f.date, duration: +f.duration || 0, starts: +f.starts || 0 });
    }
  }
  const items = reminders(wings, list(kv.gear), (id) => byWing.get(id) || [], osloDay())
    .slice(0, 20).map((x) => ({ ...x, title: text(x.title), note: text(x.note, 160) }));
  return { v: 1, part: 'flylogg', items };
}

/** /api/produkt/v1/meny, kort, sok og varsler. me: innlogget bruker med tilgang, eller null. null for andre adresser. */
export async function produktRoutes(path, m, env, url, me, h) {
  const r = /^\/produkt\/v1\/(meny|kort|sok|varsler)$/.exec(path);
  if (!r) return null;
  if (m !== 'GET') return h.err(405, 'Bare lesing');
  if (!me) return h.json(EMPTY[r[1]], 200, HEADERS);
  // Punkter merket admin bare for Admin: eieren eller Admin i Konto (ingen nå; Debrief er en fane i Dagsvisning)
  // Spør om turene bare for dem som kan spørre (src/ask.js)
  if (r[1] === 'meny') {
    const ask = askAllowed(env, await askConf(env.DB), me.admin, me);
    return h.json({ v: 1, items: MENU.filter((x) => (!x.admin || me.admin) && (!x.ask || ask)).map(({ admin, ask: _a, ...x }) => x).slice(0, LIMITS.items) }, 200, HEADERS);
  }
  if (r[1] === 'kort') return h.json(await cards(env, me), 200, HEADERS);
  if (r[1] === 'varsler') return h.json(await alerts(env, me), 200, HEADERS);
  return h.json(await search(env, me, url.searchParams.get('q')), 200, HEADERS);
}
