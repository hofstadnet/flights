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

import { allowedOrigin } from './origin.js';
import { isKontoPath, konto } from './konto.js';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { appRedirect } from './redirect.js';
import { staticFile } from './files.js';
import { traceFrom, traceFields, shortId } from './trace.js';
import { appSchema, appRoutes } from './applink.js';
import { apiSchema, publicRoutes, tokenRoutes } from './publicapi.js';
import { backup } from './backup.js';
import { flSchema, flRoutes } from './flsites.js';
import { flPhotoSchema, flPhotoRoutes } from './flphotos.js';
import { addColumn } from './db.js';
import { models, matchGlider, CLASSES } from './wings.js';
import { shapeFor, cleanPick, colorKey, wingColors, pilotFigures, cleanFigureChoice, figureFor } from './wingshapes.js';
import { wingInfo } from './wingspecs.js';
import { marketRoutes, marketJob, loadWatch } from './market.js';
import { makerList, makerPage } from './makerinfo.js';
import { askRoutes, askSchema, askConf, askAllowed, askTrialJob } from './ask.js';
import { migrate, pending, MAIN, EXT } from './migrate.js';
import { extSchema, extRoutes, markAllCopies, refreshAllSums, refreshStale, sitesJob, overloaded, patient, wingFixes } from './ext.js';
import { braked, noteOverload } from './brake.js';
import { syncSchema, syncRoutes, fixClasses, scrubRaw, rawSchema } from './extsync.js';
import { photoScanJob } from './extphotos.js';
import { accessEmail, accessUser, isDev } from './access.js';
import { clubSchema, clubRoutes, ensureClub, loadClubs } from './club.js';
import { membersSchema, memberRoutes } from './members.js';
import { statusSchema, statusRoutes, record, measure, runJob, areaOf, SKIP, sendStatus } from './status.js';
import { logError } from './log.js';
import { readBody } from './body.js';
import { auditSchema, auditRoutes, actor, audit, note, prune } from './audit.js';
import { compSchema, compRoutes, compSources, refreshCompetitions } from './competitions.js';
import { latin1Encode, readTrack, trackFor } from './tracktext.js';
import { compressOld } from './r2text.js';
import { wxSchema, wxRoute, weatherJob } from './weather.js';
import { fcSchema, forecastRoute, forecastJob } from './forecast.js';
import { klaffJob, fitDaysJob } from './klaff.js';
import { stationsRoute } from './stations.js';
import { tripWxRoute } from './tripwx.js';
import { trackStatsJob } from './trackstats.js';
import { ownStatsJob } from './ownstats.js';
import { extStatsRoutes } from './extstats.js';
import { extDb, extDbSchema, moveStep } from './extdb.js';
import { capFlight, sumOf, sumText, trackSummary } from './trackcheck.js';
import { validTasks } from './tasks.js';
import { airspaceRoute, airspaceGeo, notamsRoute, contactsRoute, unitsRoute } from './airspace.js';
import { siteTextSchema, siteTextRoutes, siteTextJob } from './sitetext.js';
import { flTextSchema, flTextRoutes, flTextJob } from './fltext.js';
import { placesSchema, placeRoutes, placesGeoJob } from './places.js';
import { siteWxRoutes, launchesNear, whoOf } from './sitewx.js';
import { startNamesJob } from './startnames.js';
import { loadSources, pick as cfgAt } from './sources.js';
import { basemapRoute } from './basemap.js';
import { clubArea } from './clubarea.js';
import { launchSectors } from './launchsectors.js';
import { trackKey, trackKeyOf, validV, sweepTracks } from './trackkey.js';
import { removeFlight, trashOwner, finishDelete, finishDeletes, sweepOrphans } from './flightdelete.js';
import { produktRoutes } from './produkt.js';
import { exportRoutes } from './eksport.js';
import { adminViaApp, ownerHere } from './appguard.js';
import { extUser, isExtViewer } from './extview.js';

const USERS = {
  eier: { name: 'Eier', fullName: 'Eier (testbruker)', club: 'testklubb', owner: true },
  klubbvenn: { name: 'Klubbvenn', fullName: 'Klubbvenn (testbruker)', club: 'testklubb', owner: false },
  gjest: { name: 'Gjest', fullName: 'Gjest (testbruker, ikke i klubben)', club: null, owner: false },
  // Som VIP i Konto: leser eierens klubbturer (src/extview.js)
  vip: { name: 'Vip', fullName: 'Vip (testbruker, leser klubbturene og kan spørre)', club: 'testklubb', owner: false, rights: ['clubflights', 'ask'] },
};
const DEV_OWNER = Object.keys(USERS).find((k) => USERS[k].owner);
const VIS = ['privat', 'klubb', 'offentlig'];
// Profilen har eget endepunkt med egne regler (/profile i src/club.js), og skrives ikke her.
const KV_KEYS = ['wings', 'sites', 'prefs', 'gear', 'siteRegions', 'tasks'];
const COOKIE = 'flylogg_sid';
const SESSION_DAYS = 30;
const MAX_FLIGHT = 256 * 1024, MAX_TRACK = 15 * 1024 * 1024, MAX_KV = 1024 * 1024;

// Tabellene og indeksene, i rekkefølge. Et nytt skjema legges til her.
const coreSchema = (db) => db.batch([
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
]);
const SCHEMAS = [coreSchema, lastSeenSchema, flightKeySchema, appSchema, apiSchema, flSchema, extSchema, syncSchema, clubSchema, membersSchema, compSchema, statusSchema, auditSchema, wxSchema, fcSchema, rawSchema, siteTextSchema, placesSchema, askSchema, flTextSchema, flPhotoSchema];

// Skjemaene er over 30 kall til databasen, så de kjøres bare når koden deres er endret siden sist (app_kv «schema»).
// Merket er en sjekksum av koden, så ingen versjon må oppdateres for hånd.
//
// Bare at skjemaet er klart, deles mellom forespørsler, aldri selve ventingen (et løfte): blir forespørselen som startet
// den avbrutt, ville alle senere forespørsler ventet på noe som aldri blir ferdig.
let schemaDone = false;
// ext: databasen for klubbdataene (EXT_DB), som får de samme tabellene for klubbdata (src/extdb.js)
// Databasen klubbdataene ligger i nå: EXT_DB etter flyttingen, ellers DB
const clubDb = async (db, ext) => (await extDb({ DB: db, EXT_DB: ext })).db;
/** Alle migreringene, også de tunge (den faste jobben «migrate»). */
// Låsen i app_kv «migrate:lock» gjelder i 10 minutter. Den fjernes bare når alt gikk bra, så et steg som feiler, prøves
// igjen etter 10 minutter, ikke hvert minutt, og feilen står på Status til da.
const MIGRATE_LOCK = 10 * 60e3;
async function migrateAll(env, now = Date.now()) {
  if ((await extDb(env)).moving) return SKIP;
  const got = await env.DB.prepare(`INSERT INTO app_kv (key, value) VALUES ('migrate:lock', ?1)
    ON CONFLICT(key) DO UPDATE SET value = ?1 WHERE CAST(value AS INTEGER) < ?2 RETURNING key`).bind(String(now), now - MIGRATE_LOCK).first();
  // I gang, eller feilet for under 10 minutter siden: ingenting noteres, så en feil står til neste forsøk (SKIP, src/status.js)
  if (!got) return SKIP;
  const main = await migrate(env.DB, MAIN, { heavy: true }), ext = await migrate(await clubDb(env.DB, env.EXT_DB), EXT, { heavy: true });
  await env.DB.prepare(`DELETE FROM app_kv WHERE key = 'migrate:lock'`).run();
  return { ran: [...main.ran, ...ext.ran], left: main.left + ext.left };
}
async function schema(db, ext) {
  if (schemaDone) return;
  const mark = await sha256([...SCHEMAS, extDbSchema, ...MAIN.map((x) => x.id), ...EXT.map((x) => x.id)].map(String).join('\n'));
  const done = await db.prepare(`SELECT value FROM app_kv WHERE key = 'schema'`).first().catch((e) => { if (/no such table/i.test(String(e && e.message))) return null; throw e; });
  // En database for klubbdataene som er gjenopprettet fra kopien, mangler tabellen for migreringene, og får skjemaet på nytt
  const fresh = ext && done?.value === mark && !await (await clubDb(db, ext)).prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'migrations'`).first();
  if (!done || done.value !== mark || fresh) {
    for (const f of SCHEMAS) await f(db);
    if (ext) await extDbSchema(ext);
    // De lette migreringene (src/migrate.js). De tunge kjøres av den faste jobben «migrate».
    await migrate(db, MAIN);
    await migrate(await clubDb(db, ext), EXT);
    await db.prepare(`INSERT INTO app_kv (key, value) VALUES ('schema', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1`).bind(mark).run();
  }
  schemaDone = true;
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
  await addColumn(db, 'users', 'last_seen INTEGER');
  // Versjonen av hver innstilling, så to faner som lagrer samtidig ikke skriver over hverandre i det stille (se PUT /kv)
  await addColumn(db, 'kv', 'rev INTEGER');
}
// Unike nøkler mot doble turer: samme spor (track.hash), samme tur hos kilden (extRef.tripId) eller samme tur
// i appkoblingen (appRef.id) kan bare finnes én gang per eier. Kolonnene fylles fra dataene ved lagring (keysOf). Turer som allerede er
// doble, beholder nøkkelen bare på den eldste, så de kan lagres som før og ikke stopper skjemaet.
const FLIGHT_KEYS = [['track_hash', '$.track.hash'], ['fl_trip', '$.extRef.tripId'], ['pg_id', '$.appRef.id']];
export async function flightKeySchema(db) {
  for (const [col, path] of FLIGHT_KEYS) {
    await addColumn(db, 'flights', col + ' TEXT');
    await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS flights_${col} ON flights (owner, ${col}) WHERE ${col} IS NOT NULL`).run();
    await db.prepare(`UPDATE flights SET ${col} = x.k FROM (
        SELECT id, owner, k, ROW_NUMBER() OVER (PARTITION BY owner, k ORDER BY COALESCE(json_extract(data, '$.createdAt'), updated_at, 0), id) AS n
          FROM (SELECT id, owner, data, updated_at, CAST(json_extract(data, '${path}') AS TEXT) AS k FROM flights) WHERE k IS NOT NULL AND k <> '') x
      WHERE flights.id = x.id AND x.n = 1 AND flights.${col} IS NULL
        AND NOT EXISTS (SELECT 1 FROM flights g WHERE g.owner = x.owner AND g.${col} = x.k)`).run();
  }
}
const keyText = (v) => (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) ? String(v).slice(0, 100) || null : null);
const keysOf = (f) => [keyText(f.track && f.track.hash), keyText(f.extRef && f.extRef.tripId), keyText(f.appRef && f.appRef.id)];

// Sammendraget av det lagrede sporet (src/trackcheck.js). Spor lagret før sammendraget fantes, leses og regnes ut her.
async function storedSummary(env, id, owner, key = 't/' + id) {
  const head = await env.TRACKS.head(key);
  if (!head || (head.customMetadata?.owner && head.customMetadata.owner !== owner)) return null;
  const s = sumOf(head.customMetadata?.sum);
  if (s) return s;
  const obj = await env.TRACKS.get(key);
  return obj ? trackSummary(obj.customMetadata?.name || '', (await readTrack(obj)).text) : null;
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
  return row ? { ...row, rights: (USERS[row.id] || {}).rights || [] } : null;
}
// admin: eieren, eller Admin i Konto (src/access.js). Styrer det som bare er for Admin, som Debrief.
const publicUser = (u, dev, owner) => ({ id: u.id, name: u.name, fullName: u.full_name, club: u.club, clubShort: u.club_short || null, owner: !!owner, admin: !!owner || u.admin === true, provider: u.provider });

// Kan brukeren se turen? Samme regel som i SQL-spørringen under.
const canSee = (me, row, ownerClub) => row.owner === me.id || row.visibility === 'offentlig' || (row.visibility === 'klubb' && !!me.club && ownerClub === me.club);

// Det andre får se av en tur som ikke er deres. Bare feltene her sendes, så et nytt felt på turen ikke deles av seg selv.
const SHARED = ['id', 'date', 'start', 'duration', 'starts', 'category', 'visibility', 'siteId', 'launchName', 'landingName', 'landingSite', 'landingPos', 'wind', 'windFrom', 'windMs', 'hike', 'stats'];
const SHARED_TRACK = ['format', 'signed', 'points', 'approxTime'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
function sanitize(f, owner, wingName) {
  const out = pick(f, SHARED);
  out.track = f.track ? pick(f.track, SHARED_TRACK) : null;
  // Tur- og startstedsnummeret hos kilden: samme tur skal ikke vises to ganger
  if (f.extRef) out.extRef = pick(f.extRef, ['tripId', 'startId']);
  out.notes = '';
  out.gliderInFile = f.gliderInFile || wingName || '';
  // id: brukeren som eier turen, så navnet kan lenke til pilotsiden (som selv sjekker hvem som får se den). Ikke for turer
  // eieren har logget for en annen pilot.
  out.pilot = f.pilot && f.pilot.me === false ? { name: f.pilot.name, me: false } : { id: owner.id, name: owner.full_name, me: false };
  out.sharedBy = owner.name;
  out.own = false;
  return out;
}

// Hvilke turer brukeren ser (samme regel i listFlights og flightsMark)
const VISIBLE = `f.owner = ?1 OR f.visibility = 'offentlig' OR (f.visibility = 'klubb' AND ?2 IS NOT NULL AND u.club = ?2)`;

// Endringsmerket for turlista: antall og versjoner (updated_at) for turene brukeren ser, navnene til de andre eierne og
// versjonen av vingene og flystedene deres, uten å lese selve turene. Alt som endrer svaret fra listFlights, endrer merket:
// en ny, endret eller slettet tur, endret deling (updated_at og antallet), en annen klubb (antallet), nytt navn, nye vinger
// eller steder. Kildekoden til listFlights og sanitize er med, så et nytt format etter publisering gir et nytt merke.
// Merket har to deler, «m2:<andre>.<turer>»: andre er koden og de andre eierne, turer er turene. Er bare turene endret,
// kan nettleseren få bare endringene (listChanges, Codex F17).
let codeMark = null;
async function flightsMark(me, env) {
  codeMark ??= await sha256(String(listFlights) + String(listChanges) + String(sanitize) + JSON.stringify([SHARED, SHARED_TRACK]));
  const [a, b] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(f.updated_at), 0) AS s, COALESCE(MAX(f.updated_at), 0) AS mx, COALESCE(SUM(LENGTH(f.id) * f.updated_at % 1000003), 0) AS x
      FROM flights f JOIN users u ON u.id = f.owner WHERE ${VISIBLE}`).bind(me.id, me.club).first(),
    env.DB.prepare(`SELECT COUNT(*) AS n, group_concat(o.id || '|' || COALESCE(o.name, '') || '|' || COALESCE(o.full_name, '') || '|' || COALESCE(o.r, 0), ',') AS who FROM
      (SELECT u2.id, u2.name, u2.full_name, (SELECT SUM(COALESCE(k.rev, 0) + LENGTH(k.value)) FROM kv k WHERE k.user_id = u2.id AND k.key IN ('wings', 'sites')) AS r
         FROM users u2 WHERE u2.id IN (SELECT DISTINCT f.owner FROM flights f JOIN users u ON u.id = f.owner WHERE (${VISIBLE}) AND f.owner <> ?1) ORDER BY u2.id) o`).bind(me.id, me.club).first(),
  ]);
  const others = (await sha256(JSON.stringify([codeMark, b, me.club ?? null]))).slice(0, 32);
  return { v: `m2:${others}.${(await sha256(JSON.stringify(a))).slice(0, 32)}`, others, mx: a.mx };
}

// Turer endret innen så lenge før det nettleseren sist så, sendes på nytt, så en lagring med litt skjev klokke ikke
// går tapt. Versjonene (revs) avgjør uansett om nettleseren har riktig versjon.
const SINCE_MARGIN = 10 * 60e3;
// Bare endringene siden `since` (ms): turene som er endret, og id og versjon for alle turene brukeren ser nå, så
// nettleseren fjerner turene som er borte eller ikke deles lenger, og henter hele lista hvis den mangler noe.
// Tilgangen sjekkes på samme måte som i listFlights.
async function listChanges(me, env, since) {
  const { flights, sites } = await listFlights(me, env, since - SINCE_MARGIN);
  const { results } = await env.DB.prepare(`SELECT f.id, COALESCE(f.updated_at, 0) AS r FROM flights f JOIN users u ON u.id = f.owner WHERE ${VISIBLE}`).bind(me.id, me.club).all();
  return { flights, sites, revs: results.map((x) => [x.id, x.r]) };
}

// after: bare turene endret etter dette tidspunktet (ms), for listChanges. Uten after alle.
async function listFlights(me, env, after = null) {
  const { results } = await env.DB.prepare(
    `SELECT f.id, f.owner, f.visibility, f.data, f.updated_at, u.name AS owner_name, u.full_name AS owner_full, u.club AS owner_club
       FROM flights f JOIN users u ON u.id = f.owner
      WHERE (${VISIBLE}) AND (?3 IS NULL OR COALESCE(f.updated_at, 0) > ?3)`,
  ).bind(me.id, me.club, after).all();
  const others = [...new Set(results.filter((r) => r.owner !== me.id).map((r) => r.owner))];
  // Vingenavn og egne flysteder hos de andre eierne, så turene deres kan vises med navn. Eierne sendes som én JSON-liste,
  // fordi D1 tillater høyst 100 parametere i en spørring, og det kan være flere eiere enn det
  const wingsOf = {}, sitesOf = {};
  if (others.length) {
    const q = `SELECT user_id, key, value FROM kv WHERE key IN ('wings','sites') AND user_id IN (SELECT value FROM json_each(?1))`;
    const { results: kv } = await env.DB.prepare(q).bind(JSON.stringify(others)).all();
    for (const r of kv) { try { (r.key === 'wings' ? wingsOf : sitesOf)[r.user_id] = listOf(JSON.parse(r.value)); } catch { /* hopp over */ } }
  }
  const sites = new Map();
  const flights = results.map((r) => {
    const f = JSON.parse(r.data);
    if (r.owner === me.id) return { ...f, own: true, rev: r.updated_at || 0 };
    const wing = (wingsOf[r.owner] || []).find((w) => w.id === f.wingId);
    if (f.siteId && String(f.siteId).startsWith('egen-')) {
      for (const s of sitesOf[r.owner] || []) if (s.site === f.siteId) sites.set(s.site + '|' + (s.name || ''), { ...s, sharedBy: r.owner_name });
    }
    return sanitize(f, { id: r.owner, name: r.owner_name, full_name: r.owner_full }, wing && wing.name);
  });
  return { flights, sites: [...sites.values()], revs: results.map((r) => [r.id, r.updated_at || 0]) };
}

const listOf = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const LISTS = ['wings', 'sites', 'gear'];
// Oppgavene for lokal flying har egne regler for hvert felt (src/tasks.js)
const validKv = (key, v) => (key === 'tasks' ? validTasks(v) : LISTS.includes(key) ? Array.isArray(v) && listOf(v).length === v.length : !!v && typeof v === 'object' && !Array.isArray(v));

const TEXTS = ['wingId', 'siteId', 'launchName', 'landingName', 'landingSite', 'gliderInFile', 'notes', 'lesson', 'incident', 'wind', 'hike', 'altSource', 'wingFrom', 'csvSite'];
const NUMBERS = ['start', 'duration', 'starts', 'rating', 'createdAt', 'updatedAt', 'baroOffset', 'windFrom', 'windMs', 'csvMin'];
const OBJECTS = ['stats', 'track', 'pilot', 'landingPos', 'extRef', 'appRef'];
function validFlight(f, id) {
  if (!f || typeof f !== 'object' || f.id !== id) return 'id i adressen og i turen er ulike';
  if (!VIS.includes(f.visibility)) return 'ugyldig synlighet';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date || '')) return 'ugyldig dato';
  if (f.category != null && !/^[A-Z0-9-]{1,12}$/.test(f.category)) return 'ugyldig gren';
  const bad = TEXTS.find((k) => f[k] != null && typeof f[k] !== 'string') || NUMBERS.find((k) => f[k] != null && typeof f[k] !== 'number')
    || OBJECTS.find((k) => f[k] != null && (typeof f[k] !== 'object' || Array.isArray(f[k])));
  if (bad) return 'ugyldig felt: ' + bad;
  if (/[<>]/.test(JSON.stringify([f.stats, f.landingPos]))) return 'ugyldig felt: stats'; // tall og korte koder, aldri HTML
  // Vinden pilotene oppgir: retningen den blåser fra i grader, og styrken i m/s
  if (f.windFrom != null && !(Number.isInteger(f.windFrom) && f.windFrom >= 0 && f.windFrom < 360)) return 'ugyldig felt: windFrom';
  if (f.windMs != null && !(f.windMs >= 0 && f.windMs <= 40)) return 'ugyldig felt: windMs';
  // Hull i loggen som eieren har merket som greit (public/js/gaps.js): korte nøkler, aldri delt med andre (ikke i SHARED)
  if (f.gapsOk != null && !(Array.isArray(f.gapsOk) && f.gapsOk.length <= 12 && f.gapsOk.every((k) => typeof k === 'string' && /^[a-z]{1,16}$/.test(k)))) return 'ugyldig felt: gapsOk';
  return null;
}

async function api(req, env, url) {
  const path = url.pathname.replace(/^\/api/, '');
  const m = req.method;

  // Innloggingen fra forsiden: Access står foran /api/ og har logget inn med Google før forespørselen kommer hit.
  // Workeren sender bare tilbake til forsiden, som da finner økten. Lokalt går den rett tilbake.
  // Først av alt, så innloggingen virker også når databasen er opptatt.
  // Relativ («../» fra /api/login er forsiden), så det virker også under en sti på en samlet side (docs/grunnsti.md).
  if (path === '/login' && m === 'GET') return new Response(null, { status: 302, headers: { Location: '../', 'Cache-Control': 'no-store' } });

  await schema(env.DB, env.EXT_DB);

  // Åpent API (/api/v1, /api/mcp): bare Bearer-token, aldri cookie, så CSRF-sjekken under gjelder ikke
  const h = { json, err, readBody, sha256, token };
  const pub = await publicRoutes(path, req, env, url, h);
  if (pub) return pub;

  // Endringer krever eget hode og samme opphav: andre nettsider kan ikke sende dem (CSRF)
  if (m !== 'GET' && m !== 'HEAD') {
    if (req.headers.get('X-Flylogg') !== '1') return err(403, 'Mangler X-Flylogg-hode');
    const origin = req.headers.get('Origin');
    if (!allowedOrigin(origin, url, env)) return err(403, 'Feil opphav');
  }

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
  // Eieren av klubbturene (src/extview.js). Lokalt uten OWNER_ID er det testbrukeren som er eier.
  const xenv = !env.OWNER_ID && dev ? { ...env, OWNER_ID: DEV_OWNER } : env;
  // Meny, kort og søk til den samlede siden (src/produkt.js). Uten tilgang er svarene tomme, ikke 403, så skallet hopper over delen.
  // Admin (eieren eller Admin i Konto) får også Debrief i menyen.
  const prr = await produktRoutes(path, m, xenv, url, me && { ...me, admin: me.id === env.OWNER_ID || (dev && !!(USERS[me.id] || {}).owner) || me.admin === true }, { json, err });
  if (prr) return prr;
  // «Last ned alt ditt» i Konto (src/eksport.js): bare egne data, og uten tilgang en tom liste
  const eksr = await exportRoutes(path, m, env, me, { json, err });
  if (eksr) return eksr;
  // Access slipper inn alle som logger inn med Google (beslutning 0008). En gyldig innlogging uten tilgang får 403, så
  // forsiden kan si det i stedet for å be om innlogging på nytt.
  if (!me && !dev && await accessEmail(req, env)) return err(403, 'Kontoen har ikke tilgang til Flylogg');
  if (path === '/logout' && m === 'POST') {
    if (!dev) return err(404, 'Ukjent adresse');
    const t = cookie(req, COOKIE);
    if (t) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(t)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': setCookie(url, '', 0) });
  }
  if (me) actor(req, me);
  const tr = await tokenRoutes(path, m, req, env, me, h);
  if (tr) return tr;
  const realOwner = !!me && (me.id === env.OWNER_ID || (dev && !!(USERS[me.id] || {}).owner));
  // Administrasjonen brukes bare på egen adresse, ikke fra den samlede siden (src/appguard.js)
  const viaApp = adminViaApp(req, path, realOwner);
  if (viaApp) return err(403, viaApp);
  const isOwner = ownerHere(req, realOwner);
  // Bildene på startstedene (src/flphotos.js): alle innloggede ser dem, eieren lagrer
  const flp = await flPhotoRoutes(path, m, req, env, url, me, h, isOwner);
  if (flp) return flp;
  const flr = await flRoutes(path, m, req, env, url, me, h, isOwner);
  if (flr) return flr;
  // Steder med startene under (src/places.js): navn og starter for alle innloggede, forslag, lagring og retninger for eieren
  const plr = await placeRoutes(path, m, req, env, url, me, h, isOwner, async () => { const x = await extDb(env); return x.moving ? null : x.db; });
  if (plr) return plr;
  // Klubbdataene: egen database når de er flyttet (src/extdb.js). Slås bare opp for disse rutene.
  const ext = me && path.startsWith('/ext/') ? await extDb(env) : undefined;
  // Den som har «clubflights» fra Konto, leser eierens klubbturer og kan ikke endre dem (src/extview.js)
  const xu = me && path.startsWith('/ext/') ? extUser(xenv, me, realOwner, m, path) : { me };
  if (xu.error) return err(403, xu.error);
  const xme = xu.me;
  const syr = await syncRoutes(path, m, req, env, xme, h, ext);
  if (syr) return syr;
  // Analysen av klubbsporene (src/extstats.js), bare for den som har hentet dem
  const xsr = xme ? await extStatsRoutes(path, m, req, env, url, xme, h, ext) : null;
  if (xsr) return xsr;
  // Eieren av siden (og eksempelbrukeren lokalt) kan endre klubbens navn og logo, og gi en klubbpilots turer til en bruker
  const exr = await extRoutes(path, m, req, env, url, xme, h, isOwner && !xme?.extViewer, ext);
  if (exr) return exr;
  const pgr = await appRoutes(path, m, req, env, url, me, { json, err });
  if (pgr) return pgr;
  if (!me) return err(401, 'Ikke logget inn');
  // Kartflisene på nytt fra egen opprinnelse, så «Del bilde» av et kart kan lese dem (src/basemap.js)
  const bmr = await basemapRoute(path, m, await loadSources(env), { err, limiter: env.TILE_LIMIT, who: me.id });
  if (bmr) return bmr;

  // «Spør om turene» (src/ask.js): et spørsmål tolkes av en språkmodell, svaret kommer fra databasen. Prøve, bare eieren.
  const ask = await askRoutes(path, m, req, env, me, realOwner, h, isExtViewer(xenv, me, realOwner));
  if (ask) return ask;

  const str = await statusRoutes(path, m, env, isOwner, { json, err }) || await auditRoutes(path, m, env, url, isOwner, { json, err });
  if (str) return str;

  const isAdmin = !!me.club && isOwner;
  const clr = await clubRoutes(path, m, req, env, me, isAdmin, { json, err, readBody });
  if (clr) return clr;
  const mbr = await memberRoutes(path, m, req, env, me, isOwner, { json, err, readBody });
  if (mbr) return mbr;
  const cpr = await compRoutes(path, m, req, env, me, isOwner, dev, { json, err, readBody });
  if (cpr) return cpr;

  // Modellvær for en rute og en dag (src/weather.js)
  if (path === '/wx' && m === 'GET') return wxRoute(env, url, { json, err }, me);
  // Luftrommet fra den felles luftromstjenesten (src/airspace.js), for alle innloggede: sonene i et område eller taket
  // over et punkt til oppgavene og termikken, og som GeoJSON til kartene
  if (path === '/airspace/zones' && m === 'GET') return airspaceRoute(env, url, { json, err });
  if (path === '/airspace' && m === 'GET') return airspaceGeo(env, url, { json, err });
  // Hvem man ringer før man flyr i en kontrollsone: tårnene og AFIS fra AIP (siden #/tarn og stedssidene)
  if (path === '/airspace/contacts' && m === 'GET') return contactsRoute(env, url, { json, err });
  if (path === '/airspace/units' && m === 'GET') return unitsRoute(env, url, { json, err });
  if (path === '/notams' && m === 'GET') return notamsRoute(env, url, { json, err });
  // Teksten om flystedene fra startstedsregisteret, og bildene derfra (src/sitetext.js)
  // Startretningene per sted i registeret, til Kart i Flylogg (src/launchsectors.js): bare id og sektorer
  if (path === '/sitetext/sectors' && m === 'GET') {
    const list = await launchSectors(env.DB, cfgAt(await loadSources(env), 'register.sites') || []);
    return json({ sites: list.map((x) => ({ id: x.id, sectors: x.sectors })) }, 200, { 'Cache-Control': 'private, max-age=3600' });
  }
  const stx = await siteTextRoutes(path, m, env, url, { json, err });
  if (stx) return stx;
  // Egen tekst for startstedene i startstedsdatabasen, og originalene med historikken for Admin (src/fltext.js)
  const flt = await flTextRoutes(path, m, env, url, isOwner || me.admin === true, { json, err });
  if (flt) return flt;
  // Været nå rundt et sted: de nærmeste stasjonene og webkameraene fra værtjenesten (src/sitewx.js)
  if (m === 'GET' && (path === '/sitewx' || path.startsWith('/sitewx/'))) { const r = await siteWxRoutes(env, path, url, { json, err }, Date.now(), whoOf(me, isOwner)); if (r) return r; }
  // Værvarsel for en rute og en dag, og det som var varslet for dager som har vært (src/forecast.js)
  if (path === '/forecast' && m === 'GET') return forecastRoute(env, url, { json, err }, me);
  // Målt temperaturfall og skybase fra værstasjonene rundt et punkt, fra værtjenesten (src/stations.js)
  if (path === '/stations' && m === 'GET') return stationsRoute(env, url, { json, err });
  // Målt ved de nærmeste værstasjonene før og under en tur, timeverdiene fra værtjenesten (src/tripwx.js)
  if (path === '/tripwx' && m === 'GET') return tripWxRoute(env, url, { json, err });
  // Vingeregisteret (src/wings.js) til valget av modell under Utstyr, og koblingen for vingenavnene (?name=, høyst 50)
  if (path === '/wings/models' && m === 'GET') {
    const names = url.searchParams.getAll('name').slice(0, 50).map((x) => String(x).slice(0, 120));
    const fix = names.length ? await wingFixes(env.DB) : null;
    return json({ models: models().map(({ id, brand, model, cls, kind, checked }) => ({ id, brand, model, cls, kind, checked })), classes: CLASSES,
      ...(names.length ? { match: names.map((n) => ({ name: n, ...matchGlider(n, fix) })) } : {}) }, 200, { 'Cache-Control': names.length ? 'private, no-store' : 'private, max-age=3600' });
  }

  // Produsentene i vingeregisteret (src/makerinfo.js): lista, og siden for én produsent med modellene, generasjonene og
  // seler og nødskjermer fra sjekken av markedet. Ingen data om piloter: tallene på sidene kommer fra /ext/wings.
  if (path === '/wings/makers' && m === 'GET') return json({ makers: makerList() }, 200, { 'Cache-Control': 'private, max-age=3600' });
  if (path.startsWith('/wings/makers/') && m === 'GET') {
    const slug = path.slice(14);
    const page = /^[a-z0-9_-]{1,40}$/.test(slug) ? makerPage(slug, (id) => wingInfo(id), await loadWatch(env.DB)) : null;
    return page ? json(page, 200, { 'Cache-Control': 'private, max-age=3600' }) : err(404, 'Ukjent produsent');
  }
  // Nytt utstyr på markedet fra testlista og produsentene (src/market.js), bare for eieren
  if (path.startsWith('/wings/market')) { const r = await marketRoutes(path, m, req, env, isOwner, { json, err, readBody }); if (r) return r; }
  // Fakta om én modell i vingeregisteret (src/wingspecs.js): produsentens side, størrelser, vekt, klasse og testene
  if (path.startsWith('/wings/info/') && m === 'GET') {
    let id = '';
    try { id = decodeURIComponent(path.slice(12)); } catch { /* ugyldig */ }
    const info = /^[a-z0-9._-]{1,80}$/.test(id) ? wingInfo(id, cfgAt(await loadSources(env), 'links.wingtest') || null) : null;
    return info ? json({ info }, 200, { 'Cache-Control': 'private, max-age=3600' }) : err(404, 'Ukjent vinge');
  }
  // Formen og fargene til vingene i 3D-avspillingen (src/wingshapes.js). items: [{ text, model?, pick?, pilot? }], høyst 60.
  // pick er pilotens eget fargevalg (fra Utstyr). pilot er en klubbpilot: da gjelder fargen eieren har satt for piloten
  // og modellen (app_kv «wings:colors», nøkkel «pilot|modell»), bare for eieren.
  if (path === '/wings/shapes' && m === 'POST') {
    const b = await readBody(req, 20000);
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60);
    const fix = await wingFixes(env.DB);
    // Bare lesing (POST fordi lista kan være lang): eieren ser fargene også fra den samlede siden, så realOwner.
    const club = realOwner && items.some((x) => x && x.pilot);
    const [colors, figures] = club ? await Promise.all([wingColors(env.DB), pilotFigures(env.DB)]) : [{}, {}];
    return json({ shapes: items.map((x) => {
      const text = String((x && x.text) || '').slice(0, 120), model = x && typeof x.model === 'string' ? x.model.slice(0, 80) : null;
      const id = model || matchGlider(text, fix).id;
      const set = x && typeof x.pilot === 'string' && id ? colors[colorKey(x.pilot, id)] : null;
      const size = x && typeof x.size === 'string' ? x.size.slice(0, 12) : null;
      // Figuren: valget (eierens for klubbpiloten, ellers pilotens eget), ellers forslag ut fra fornavnet
      const choice = x && typeof x.pilot === 'string' ? figures[x.pilot] : x && x.figure;
      const name = x && typeof x.name === 'string' ? x.name.slice(0, 80) : '';
      return shapeFor(text, { fix, pick: set || cleanPick(x && x.pick), model, size, harness: x && typeof x.harness === 'string' ? x.harness : null, figure: figureFor(choice, name) });
    }) }, 200, { 'Cache-Control': 'private, no-store' });
  }
  // Fargene eieren har satt for klubbpilotene med én modell (?model=): { pilot: fargevalg }
  if (path === '/wings/colors' && m === 'GET') {
    if (!isOwner) return err(403, 'Bare eieren kan se fargene på klubbpilotenes vinger');
    const model = String(url.searchParams.get('model') || '').slice(0, 80), all = await wingColors(env.DB), out = {};
    for (const [k, v] of Object.entries(all)) { const i = k.lastIndexOf('|'); if (k.slice(i + 1) === model) out[k.slice(0, i)] = v; }
    return json({ colors: out }, 200, { 'Cache-Control': 'private, no-store' });
  }
  // Fargen på en klubbpilots vinge i 3D (bare eieren): pick = navnet på et fargevalg eller { c, u }, null = fjern
  // Figuren i 3D for klubbpilotene (bare eieren): { pilot: 'f' | 'm' }. Bare et valg av figur, vises ikke andre steder.
  if (path === '/wings/figures' && m === 'GET') {
    if (!isOwner) return err(403, 'Bare eieren kan se figurene til klubbpilotene');
    return json({ figures: await pilotFigures(env.DB) }, 200, { 'Cache-Control': 'private, no-store' });
  }
  if (path === '/wings/figures' && m === 'PUT') {
    if (!isOwner) return err(403, 'Bare eieren kan velge figur for klubbpilotene');
    const b = await readBody(req, 500);
    const pilot = typeof b.pilot === 'string' && /^[\w.:-]{1,40}$/.test(b.pilot) ? b.pilot : '';
    if (!pilot) return err(400, 'Mangler pilot');
    const figure = cleanFigureChoice(b.figure), all = await pilotFigures(env.DB);
    if (figure) all[pilot] = figure; else delete all[pilot];
    if (Object.keys(all).length > 10000) return err(400, 'For mange figurer');
    await env.DB.prepare("INSERT INTO app_kv (key, value) VALUES ('pilots:figure3d', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(all)).run();
    return json({ ok: true });
  }
  if (path === '/wings/colors' && m === 'PUT') {
    if (!isOwner) return err(403, 'Bare eieren kan sette fargen på klubbpilotenes vinger');
    const b = await readBody(req, 2000);
    const pilot = typeof b.pilot === 'string' && /^[\w.:-]{1,40}$/.test(b.pilot) ? b.pilot : '';
    const model = typeof b.model === 'string' && /^[a-z0-9.-]{1,80}$/.test(b.model) ? b.model : '';
    if (!pilot || !model) return err(400, 'Mangler pilot eller modell');
    const pick = cleanPick(b.pick);
    const all = await wingColors(env.DB), k = colorKey(pilot, model);
    if (pick == null) delete all[k]; else all[k] = pick;
    if (Object.keys(all).length > 5000) return err(400, 'For mange farger');
    await env.DB.prepare("INSERT INTO app_kv (key, value) VALUES ('wings:colors', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(all)).run();
    return json({ ok: true });
  }

  if (path === '/me' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT key, value, rev FROM kv WHERE user_id = ?').bind(me.id).all();
    const kv = {}, kvRev = {}; for (const r of results) { try { kv[r.key] = JSON.parse(r.value); kvRev[r.key] = r.rev || 0; } catch { /* hopp over */ } }
    const own = me.id === env.OWNER_ID || (dev && !!(USERS[me.id] || {}).owner);
    // extRead: leser eierens klubbturer uten å kunne endre dem (src/extview.js), så appen skjuler knappene for det
    // ask: kan stille spørsmål om turene (src/ask.js)
    const ask = askAllowed(env, await askConf(env.DB), own, me);
    return json({ user: { ...publicUser(me, dev, own), extRead: isExtViewer(xenv, me, own), ask }, kv, kvRev });
  }

  // v er endringsmerket for lista (flightsMark). Har nettleseren alt den samme versjonen (?have=), leses ikke turene, og
  // svaret er bare { v, same }.
  // Har nettleseren en kopi med samme andre-del av merket og sier når den er fra (?since=, mx fra forrige svar), får den
  // bare endringene (delta: true), ellers hele lista (Codex F17).
  if (path === '/flights' && m === 'GET') {
    const { v, others, mx } = await flightsMark(me, env);
    const have = url.searchParams.get('have'), since = Number(url.searchParams.get('since'));
    if (have === v) return json({ v, mx, same: true });
    if (have?.startsWith(`m2:${others}.`) && Number.isSafeInteger(since) && since > 0) return json({ v, mx, delta: true, ...(await listChanges(me, env, since)) });
    return json({ v, mx, ...(await listFlights(me, env)) });
  }

  let r = path.match(/^\/flights\/([A-Za-z0-9_-]{1,64})$/);
  if (r) {
    const id = r[1];
    const row = await env.DB.prepare('SELECT f.owner, f.visibility, f.data, f.updated_at, u.club AS owner_club FROM flights f JOIN users u ON u.id = f.owner WHERE f.id = ?').bind(id).first();
    if (m === 'PUT') {
      if (row && row.owner !== me.id) return err(403, 'Turen tilhører en annen bruker');
      const f = await readBody(req, MAX_FLIGHT);
      const bad = validFlight(f, id); if (bad) return err(400, bad);
      // Sporet turen peker på (src/trackkey.js). En ny tur får bare et spor som brukeren selv har lastet opp (sporet sendes
      // før turen, se saveCandidate i public/js/app/import.js). En ny versjon må være lastet opp av brukeren før turen
      // peker på den, så turen aldri peker på et spor som ikke finnes.
      const key = trackKeyOf(id, f), prevKey = row ? trackKeyOf(id, row.data) : null;
      if (!row || key !== prevKey) {
        const head = await env.TRACKS.head(key);
        if (head && head.customMetadata?.owner !== me.id) return err(403, 'Sporet tilhører en annen bruker');
        if (!head && f.track?.v) return err(400, 'Sporet er ikke lastet opp');
      }
      delete f.own; delete f.sharedBy; delete f.rev;
      // X-Versjon: versjonen nettleseren endret fra (0 for en ny tur). Er turen lagret et annet sted siden, svarer serveren
      // 409 med turen slik den er nå, og nettleseren slår endringene sammen (putFlight i store.js). Uten hodet vinner
      // den siste, som før.
      const base = req.headers.get('X-Versjon'), cur = row ? row.updated_at || 0 : 0;
      if (base != null && String(cur) !== base) return json({ error: 'Turen er endret et annet sted', current: row ? { ...JSON.parse(row.data), own: true, rev: cur } : null }, 409);
      // Tallene sjekkes mot sporet og grensene (src/trackcheck.js). Turen lagres alltid, uten tallene som ikke kan stemme.
      const capped = capFlight(f, f.track && f.stats ? await storedSummary(env, id, me.id, key) : null);
      if (capped.length) f.capped = capped; else delete f.capped;
      // En ny tur med samme spor eller samme tur hos kilden eller i appkoblingen som en annen tur, lagres ikke (409 med id-en
      // til den som finnes). En tur som finnes, lagres alltid, men får nøkkelen bare hvis ingen annen tur har den.
      const keys = keysOf(f);
      const dupe = async () => (keys.some((k) => k != null) ? env.DB.prepare('SELECT id FROM flights WHERE owner = ?1 AND id <> ?2 AND (track_hash = ?3 OR fl_trip = ?4 OR pg_id = ?5) LIMIT 1')
        .bind(me.id, id, ...keys).first() : null);
      const dupeAnswer = (d) => json({ error: 'Turen finnes fra før', duplicate: d ? d.id : null }, 409);
      if (!row) { const d = await dupe(); if (d) return dupeAnswer(d); }
      const rev = Math.max(Date.now(), cur + 1);
      const keep = (n, col) => `CASE WHEN ?${n} IS NULL OR EXISTS (SELECT 1 FROM flights g WHERE g.owner = ?2 AND g.${col} = ?${n} AND g.id <> ?1) THEN NULL ELSE ?${n} END`;
      // Betingelsen i WHERE gjør at to lagringer som kommer samtidig, ikke begge vinner. En tur som fantes da den ble lest,
      // oppdateres bare (UPDATE), så en sletting som kommer imellom, aldri gjør at turen lages på nytt (svaret blir 409
      // uten tur, og nettleseren melder at den er slettet). Bare en tur som ikke fantes, kan settes inn.
      const set = `date = ?3, visibility = ?4, data = ?5, updated_at = ?6, track_hash = ${keep(8, 'track_hash')}, fl_trip = ${keep(9, 'fl_trip')}, pg_id = ${keep(10, 'pg_id')}`;
      const cond = '(?7 IS NULL OR COALESCE(flights.updated_at, 0) = ?7)';
      let res;
      try {
        res = await env.DB.prepare(row ? `UPDATE flights SET ${set} WHERE flights.id = ?1 AND flights.owner = ?2 AND ${cond}`
          : `INSERT INTO flights (id, owner, date, visibility, data, updated_at, track_hash, fl_trip, pg_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?8, ?9, ?10)
          ON CONFLICT(id) DO UPDATE SET ${set} WHERE flights.owner = ?2 AND ${cond}`)
          .bind(id, me.id, f.date, f.visibility, JSON.stringify(f), rev, base == null ? null : cur, ...keys).run();
      } catch (e) {
        // To nye turer med samme nøkkel samtidig: den unike indeksen stopper den siste
        if (/UNIQUE constraint failed: flights\.(owner|track_hash|fl_trip|pg_id)/i.test(String(e && e.message))) return dupeAnswer(await dupe());
        throw e;
      }
      if (!res.meta?.changes) return json({ error: 'Turen er endret et annet sted', current: null }, 409);
      // Turen peker på en ny versjon av sporet: den gamle og versjoner fra avbrutte importer ryddes. Feiler det, står de
      // igjen til neste gang turen får nytt spor eller slettes.
      if (f.track?.v && key !== prevKey) await sweepTracks(env.TRACKS, id, me.id, key, { prev: prevKey }).catch(() => {});
      return json({ ok: true, rev, ...(capped.length ? { capped, stats: f.stats ?? null, duration: f.duration ?? null, starts: f.starts ?? null } : {}) });
    }
    if (m === 'DELETE') {
      // Turen slettes først, sammen med et merke om at sporene skal ryddes, og så sporene (src/flightdelete.js, Codex F01).
      // Feiler R2, er turen likevel borte, og et nytt forsøk eller jobben «trash» rydder sporene. Turen blir aldri stående
      // uten spor. X-Versjon som ved lagring: er turen endret et annet sted, svarer serveren 409 med turen slik den er nå.
      if (!row) {
        // Et avbrutt forsøk: merket viser at turen var brukerens, og sporene ryddes. Uten merke ryddes bare spor merket
        // med samme eier.
        if (await trashOwner(env.DB, id) === me.id) await finishDelete(env, id, me.id);
        else await sweepTracks(env.TRACKS, id, me.id, null, { orphan: true });
        return json({ ok: true });
      }
      if (row.owner !== me.id) return err(403, 'Turen tilhører en annen bruker');
      const base = req.headers.get('X-Versjon'), cur = row.updated_at || 0;
      const changed = () => json({ error: 'Turen er endret et annet sted', current: { ...JSON.parse(row.data), own: true, rev: cur } }, 409);
      if (base != null && String(cur) !== base) return changed();
      if (!(await removeFlight(env.DB, id, me.id, base)).gone) {
        const now = await env.DB.prepare('SELECT data, updated_at FROM flights WHERE id = ? AND owner = ?').bind(id, me.id).first();
        return now ? json({ error: 'Turen er endret et annet sted', current: { ...JSON.parse(now.data), own: true, rev: now.updated_at || 0 } }, 409) : json({ ok: true });
      }
      note(req, JSON.parse(row.data).date);
      // Sporene ryddes etter at turen er borte. Feiler det, gjør jobben «trash» resten (merket står igjen).
      await finishDelete(env, id, me.id).catch(() => {});
      return json({ ok: true });
    }
    if (m === 'GET') {
      // Samme svar for «finnes ikke» og «ikke din»: ingen lekkasje av hvilke id-er som finnes
      if (!row || !canSee(me, row, row.owner_club)) return err(404, 'Fant ikke turen');
      return json(row.owner === me.id ? { ...JSON.parse(row.data), own: true, rev: row.updated_at || 0 } : sanitize(JSON.parse(row.data), await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(row.owner).first(), null));
    }
  }

  r = path.match(/^\/tracks\/([A-Za-z0-9_-]{1,64})$/);
  if (r) {
    const id = r[1];
    if (m === 'GET') {
      const row = await env.DB.prepare("SELECT f.owner, f.visibility, json_extract(f.data, '$.track.v') AS tv, u.club AS owner_club FROM flights f JOIN users u ON u.id = f.owner WHERE f.id = ?").bind(id).first();
      if (!row || !canSee(me, row, row.owner_club)) return err(404, 'Fant ikke sporet');
      const t = await trackFor(await env.TRACKS.get(trackKey(id, row.tv)), id, row.owner, me.id);
      return t ? json({ id, ...t }) : err(404, 'Fant ikke sporet');
    }
    if (m === 'PUT') {
      const row = await env.DB.prepare('SELECT owner FROM flights WHERE id = ?').bind(id).first();
      if (row && row.owner !== me.id) return err(403, 'Turen tilhører en annen bruker');
      // Et spor uten tur hører ikke til noen tur ennå, og kan erstattes. Hører turen til brukeren, kan sporet alltid erstattes.
      const b = await readBody(req, MAX_TRACK);
      if (b.id !== id || typeof b.text !== 'string') return err(400, 'Ugyldig spor');
      // v: en ny versjon (src/trackkey.js). Den lagres ved siden av sporet turen har, og en versjon endres aldri etterpå.
      // Uten v (sider lastet før versjonene) erstattes t/<id> som før.
      if (b.v != null && !validV(b.v)) return err(400, 'Ugyldig versjon');
      const vkey = trackKey(id, b.v);
      if (b.v != null && await env.TRACKS.head(vkey)) return err(409, 'Versjonen finnes fra før');
      // Latin-1-filer lagres byte for byte, så nedlastingen blir lik originalen (src/tracktext.js)
      const latin1 = b.enc === 'latin1' ? latin1Encode(b.text) : null;
      if (b.enc === 'latin1' && !latin1) return err(400, 'Ugyldig spor');
      // Sammendraget (antall punkter, tid og lengde) brukes til å sjekke tallene på turen (src/trackcheck.js)
      const meta = { owner: me.id, name: String(b.name || '').slice(0, 200), sum: sumText(trackSummary(b.name, b.text)), ...(latin1 ? { enc: 'latin1' } : {}) };
      await env.TRACKS.put(vkey, latin1 || b.text, { httpMetadata: { contentType: `text/plain; charset=${latin1 ? 'iso-8859-1' : 'utf-8'}` }, customMetadata: meta });
      return json({ ok: true });
    }
  }

  r = path.match(/^\/kv\/([A-Za-z]{1,30})$/);
  if (r && m === 'PUT') {
    if (!KV_KEYS.includes(r[1])) return err(400, 'Ukjent nøkkel');
    const v = await readBody(req, MAX_KV);
    if (!validKv(r[1], v)) return err(400, 'Ugyldig verdi');
    // Samme regel som for turene: X-Versjon er versjonen nettleseren endret fra, og 409 gir verdien slik den er nå
    const base = req.headers.get('X-Versjon');
    const row = await env.DB.prepare('SELECT value, rev FROM kv WHERE user_id = ? AND key = ?').bind(me.id, r[1]).first();
    const cur = row ? row.rev || 0 : 0;
    const conflict = () => json({ error: 'Endret et annet sted', value: row ? JSON.parse(row.value) : null, rev: cur }, 409);
    if (base != null && String(cur) !== base) return conflict();
    const rev = Math.max(Date.now(), cur + 1);
    const res = await env.DB.prepare('INSERT INTO kv (user_id, key, value, rev) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(user_id, key) DO UPDATE SET value = ?3, rev = ?4 WHERE ?5 IS NULL OR COALESCE(kv.rev, 0) = ?5')
      .bind(me.id, r[1], JSON.stringify(v), rev, base == null ? null : cur).run();
    if (!res.meta?.changes) return conflict();
    return json({ ok: true, rev });
  }

  return err(404, 'Ukjent adresse');
}

// Sekundene bokmerket venter før neste spor når databasen er overbelastet (public/js/app/source.js)
const RETRY_S = 15;
async function answer(req, env, url) {
  try { return await api(req, env, url); } catch (e) {
    // Konto svarer ikke da tilgangen skulle sjekkes (src/access.js): siden sier det i stedet for å vise seg som utlogget
    if (e.konto) return json({ error: e.message, konto: true }, 503, { 'Retry-After': '30' });
    if (e.status) return err(e.status, e.message);
    // Databasen er overbelastet: appen prøver igjen om litt (public/js/store.js)
    const route = '/api/' + (areaOf(url.pathname.slice(4)) || ''); // «ext/pilots», aldri id-er eller spørrestreng
    // Sporings-ID-en fra nettleseren (src/trace.js), så feilkoden på siden kan slås opp i loggene fra statussiden
    const trace = traceFrom(req.headers.get('traceparent'));
    const log = (message, name, status) => logError(message, { 'event.name': name, 'http.route': route, 'http.response.status_code': status, 'error.type': e?.name, 'exception.message': String(e?.message || '').slice(0, 200), ...traceFields(trace) });
    const withCode = (status, message, headers) => json({ error: message, trace_id: trace.trace_id, code: shortId(trace.trace_id) }, status, headers);
    // Bremsen (src/brake.js): de tunge jobbene står over en stund, så sidene og bokmerket får databasen
    if (overloaded(e)) { log('Databasen er opptatt', 'db.overloaded', 503); await noteOverload(env.DB); return withCode(503, 'Databasen er opptatt. Prøv igjen om litt.', { 'Retry-After': String(RETRY_S) }); }
    log('Feil i API', 'api.failed', 500); // ingen innhold fra forespørselen i loggen
    return withCode(500, 'Noe gikk galt');
  }
}

// Sant mens timesjobben «sums» går (låsen fra runJob i src/status.js, høyst 10 min gammel). En feil ved lesingen gir usant.
export const sumsRunning = async (db, now = Date.now()) => {
  const row = await db.prepare(`SELECT value FROM app_kv WHERE key = 'lock:sums'`).first().catch(() => null);
  return !!row && now - Number(row.value) < 10 * 60e3;
};
// En tung jobb mot klubbdatabasen (src/brake.js): står over når databasen nylig var overbelastet, og setter bremsen
// selv når den møter en overbelastet database
export const braking = (env, run) => async () => {
  const wait = await braked(env.DB); if (wait) return wait;
  try { return await run(); } catch (e) { if (overloaded(e)) await noteOverload(env.DB); throw e; }
};

const HOURLY = '47 * * * *'; // den andre i wrangler.jsonc går hver sjette time
const MINUTE = '* * * * *';
// Svar fra API-et er data, aldri sider: åpnes et av dem direkte i nettleseren, kjøres og hentes ingenting
const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; sandbox";
function asData(res) {
  const out = new Response(res.body, res);
  out.headers.set('Content-Security-Policy', API_CSP);
  if (!out.headers.has('X-Content-Type-Options')) out.headers.set('X-Content-Type-Options', 'nosniff');
  return out;
}

export default {
  async fetch(req, env, ctx) {
    // Overgangen til den samlede siden (src/redirect.js). Uten APP_REDIRECT gjør den ingenting.
    const moved = appRedirect(req, env);
    if (moved) return moved;
    const url = new URL(req.url);
    // Den felles kontoen (src/konto.js): /konto/ og /api/konto/
    if (isKontoPath(url.pathname)) return konto(req, env);
    if (!url.pathname.startsWith('/api/')) return staticFile(req, env, url);
    await loadClubs(env);
    const t = Date.now(), path = url.pathname.slice(4), res = asData(await answer(req, env, url));
    await audit(req, env, path, res.status);
    record(env, ctx, path, res.status, Date.now() - t, Date.now(), req.method);
    return res;
  },
  // Cron (wrangler.jsonc). Hver time: regner ut summene for klubbpiloter som er endret (src/ext.js), og retter klassen på
  // lagrede klubbturer når et ikon har fått en annen klasse (src/extsync.js), og fjerner slettede piloter fra rådataene fra kilden (scrubRaw). Begge er raske når det ikke er noe å gjøre.
  // Hver sjette time i tillegg: posisjon på startsteder uten koordinater (sitesJob i src/ext.js), kommende konkurranser (src/competitions.js), måling av størrelsen (src/status.js),
  // sletting av gamle rader i revisjonsloggen (src/audit.js) og sikkerhetskopi (src/backup.js). Utfallet vises på Status. Én om gangen, så de ikke belaster databasen samtidig.
  // Hvert minutt: flyttingen av klubbdataene til en egen database (src/extdb.js), til den er ferdig, og deretter nye
  // tunge migreringer (src/migrate.js). Ellers analyseres noen klubbspor (src/trackstats.js). Ved siden av regnes egne
  // turer om når analysen er endret (src/ownstats.js). Alle gjør ingenting når det
  // ikke er noe å gjøre.
  async scheduled(event, env, ctx) {
    await loadClubs(env);
    if (event.cron === MINUTE) {
      // Sammendraget til den felles statussiden hvert femte minutt, for seg selv, så en feil der ikke stopper noe annet
      if (new Date(event.scheduledTime).getUTCMinutes() % 5 === 4 && env.STATUS) ctx.waitUntil(runJob(env.DB, 'report', () => sendStatus(env), { deadline: 30e3 }).catch(() => {}));
      // En bestilt prøve av «Spør om turene» (app_kv 'ask_trial', src/ask.js), bare når nøkkelen finnes
      if (env.ASK_KEY && new Date(event.scheduledTime).getUTCMinutes() % 5 === 2) ctx.waitUntil(runJob(env.DB, 'ask', () => askTrialJob(env), { deadline: 120e3 }).catch(() => {}));
      // Egne turer med en eldre analyse regnes om (src/ownstats.js), noen hvert minutt, så nettleseren slipper. Bare
      // hoveddatabasen, så den går også mens bremsen for klubbdatabasen er på. Gjør ingenting når alt er regnet om.
      if (!(await pending(env.DB, MAIN))) ctx.waitUntil(runJob(env.DB, 'ownstats', () => ownStatsJob(env)).catch(() => {}));
      if (env.EXT_DB && (await extDb(env)).db !== env.EXT_DB) ctx.waitUntil(runJob(env.DB, 'move', async () => { await schema(env.DB, env.EXT_DB); return moveStep(env); }));
      // En ny tung migrering kjøres innen et minutt etter publiseringen, ikke først ved neste hele time
      else if (await pending(await clubDb(env.DB, env.EXT_DB), EXT) + await pending(env.DB, MAIN)) ctx.waitUntil(runJob(env.DB, 'migrate', async () => { await schema(env.DB, env.EXT_DB); return migrateAll(env); }));
      // Ellers: noen klubbspor analyseres (src/trackstats.js), til alle er analysert, og så summene til piloter som har
      // fått nye spor eller analyser (høyst 20 s, src/ext.js refreshStale), så sidene ikke regner dem ut selv
      // Begge står over mens bremsen er på (src/brake.js), og mens timesjobben for summene går: sammen overbelastet de
      // klubbdatabasen hver time 30.12.2026
      else ctx.waitUntil(runJob(env.DB, 'trackstats', braking(env, async () => {
        if (await sumsRunning(env.DB)) return 'venter på summene';
        const x = await extDb(env); if (x.moving) return 'venter på flyttingen';
        const r = await trackStatsJob(env, x.db); await refreshStale(x.db); return r;
      })));
      return;
    }
    // Jobbene for klubbdata venter til flyttingen er ferdig, så kopien blir lik
    // og står over mens bremsen er på (src/brake.js)
    const later = (run) => braking(env, async () => { const x = await extDb(env); return x.moving ? 'venter på flyttingen' : run(x.db); });
    const jobs = [['migrate', () => migrateAll(env)], ['copies', later((db) => markAllCopies(db, 500, env.DB))], ['sums', later((db) => refreshAllSums(db))], ['classes', later((db) => fixClasses(db, 500, env.DB))], ['photos', later((db) => photoScanJob(env, db, env.DB))], ['gzip', () => compressOld(env)], ['raw', () => scrubRaw(env)],
      // Slettinger av turer der sporene ikke ble ryddet (src/flightdelete.js)
      ['trash', () => finishDeletes(env)],
      ['weather', async () => { const x = await extDb(env); return weatherJob(env, { ext: x.moving ? null : x.db }); }],
      ['forecast', () => forecastJob(env)],
      // Sammendraget per startsted og dag til «dager som kan klaffe» i værtjenesten, én gang i døgnet (src/klaff.js)
      ['klaff', later((db) => klaffJob(env, db))],
      // Antall piloter per flysted og dag til «Kan det passe nå?» i værtjenesten, én gang i døgnet (src/klaff.js)
      ['fitdays', later((db) => fitDaysJob(env, db))],
      // Teksten om flystedene fra startstedsregisteret, noen sider per time, hver side én gang i døgnet (src/sitetext.js)
      ['sitetext', () => siteTextJob(env)],
      // Versjonene av beskrivelsene i startstedsdatabasen, og omskrivingen av dem til stedssiden (src/fltext.js)
      ['fltext', () => flTextJob(env)],
      // Land, fylke, kommune og sted for stedene, fra værtjenesten (src/places.js)
      ['places', () => placesGeoJob(env)],
      // Vårt navn og stedsnivåene for alle startene hos kilden (src/startnames.js)
      ['startnames', () => startNamesJob(env)]];
    if (event.cron !== HOURLY) jobs.push(['sites', later((db) => sitesJob(env, db))], ['competitions', async () => refreshCompetitions(env.DB, undefined, Date.now(), await compSources(env))], ['status', () => measure(env, { files: true })], ['audit', () => prune(env.DB)], ['backup', () => backup(env)],
      // Nytt utstyr i testlista og hos produsentene, én gang i uka (src/market.js)
      ['market', () => marketJob(env)],
      // Spor uten tur etter en import som ikke ble lagret (src/flightdelete.js)
      ['orphans', () => sweepOrphans(env)]);
    ctx.waitUntil((async () => {
      for (const [id, run] of jobs) await runJob(env.DB, id, async () => { await patient(() => schema(env.DB, env.EXT_DB)); return patient(run); });
    })());
  },
};

/**
 * RPC for værtjenesten (service binding med entrypoint «FlightsAccess»): startstedene ved en stasjon og området til
 * klubben. Tilgangen til Været avgjøres i Konto, ikke her. Ingen data om turer eller piloter går ut her.
 */
export class FlightsAccess extends WorkerEntrypoint {
  /** Startstedene ved en værstasjon, for lenken fra stasjonssiden i Været (src/sitewx.js). Bare fra registeret. */
  async launchesNear(lat, lon, km, ele) {
    const cfg = await loadSources(this.env);
    return launchesNear(cfgAt(cfg, 'register.sites') || [], lat, lon, km ?? undefined, ele ?? null);
  }
  /**
   * Retningene det kan startes i, per startsted (src/launchsectors.js), så Flyvær i Været kan regne på stasjonene som
   * står på starten: [{ id, name, lat, lon, elevation_m, sectors: [{ from, to, quality }] }]. Ingenting om piloter.
   */
  async launchSectors() {
    return launchSectors(this.env.DB, cfgAt(await loadSources(this.env), 'register.sites') || []);
  }
  /** Området til klubben personen er med i (src/clubarea.js), så Flyvær i Været kan starte der. */
  async clubArea(email) {
    return clubArea(this.env, email, cfgAt(await loadSources(this.env), 'register.sites') || []);
  }
}
