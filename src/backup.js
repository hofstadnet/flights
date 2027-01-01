// Sikkerhetskopi til en egen R2-bøtte (beslutning 0011): det brukerne har lagt inn selv, og klubbdataene som det har tatt
// uker å hente inn.
//   db/<dag>.json.gz              brukertabellene under, én fil per dag
//   ext/<dag>/<tabell>/<nnnn>.ndjson.gz   klubbdataene, én rad per linje, i deler. Én full kopi per uke
//   ext/<dag>/manifest.json       skrives når kopien er hel: tabellene, skjemaet og delene (antall rader og sha-256)
//   t/…, img/…, x/…, raw/…        sporfilene, bildene, klubbsporene og rådataene fra kilden, byte for byte med metadata
//   gone/<nøkkel>                 merke for en fil som er slettet på siden. Etter 30 dager slettes den fra kopien også.
//   state/backup.json             hvor langt kopien har kommet, så arbeidet fordeles på flere kjøringer
// db/ og ext/ er låst i 30 dager i R2 og slettes av R2 etter 31 og 35 dager (infra/main.tf). Workeren sletter dem også,
// i tilfelle regelen mangler, men kan ikke slette dem før låsen går ut.
// Økter, API-nøkler, koblinger til andre tjenester, målinger og tall som regnes ut på nytt, er ikke med.
// Gjenoppretting: scripts/restore.mjs og docs/funksjoner.md.
import { overloaded, patient } from './ext.js';
import { extDb } from './extdb.js';
import { generated } from './db.js';

const DAY = 864e5, KEEP = 30 * DAY, WEEK = 7 * DAY, STALE = 14 * DAY;
export const KEEP_DB = 31 * DAY, KEEP_EXT = 35 * DAY;
// app_kv har oppsettet som bare står i databasen (kildene, beslutning 0031, og merket for flyttingen «ext:db»). Tilstanden
// til jobbene, låsene og merket for skjemaet er ikke med (KV_SKIP): de lages på nytt, og en gammel lås ville stoppet jobbene.
// access_invites er ikke med: tabellen brukes ikke lenger (beslutning 0037).
export const TABLES = ['users', 'user_emails', 'clubs', 'avatars', 'kv', 'flights', 'club_requests', 'app_kv'];
export const KV_SKIP = /^(job:|lock:|migrate:lock$|schema$)/;
const keep = (t, row) => t !== 'app_kv' || !KV_SKIP.test(String(row.key));
// ext_pilot_sites er summer som regnes ut på nytt, og er ikke med. ext_track_stats er analysen av sporene, som tar lang
// tid i nettleseren, og er med. Tabellene leses fra EXT_DB når de er flyttet dit (beslutning 0014), ellers fra DB. Startstedene (fl_*) er alltid i DB.
export const EXT_TABLES = ['ext_clubs', 'ext_sync', 'ext_blocked', 'ext_start_scans', 'ext_pilots', 'fl_sites', 'fl_nocoord', 'fl_suggestions', 'places', 'place_starts', 'ext_track_stats', 'ext_flights', 'ext_pilot_clubs', 'ext_photos', 'fl_photos'];
// Brukernes egne filer og rådataene først, så de ikke venter på klubbsporene: x/ er så stor at den bruker opp kjøringene
// i ukevis, og et prefiks etter x/ ble aldri kopiert (raw/ manglet i kopien 31.12.2026).
export const PREFIXES = ['t/', 'img/', 'raw/', 'x/', 'xp/', 'sp/'];
const STATE = 'state/backup.json', PAGE = 1000, PART = 25000, PARALLEL = 6;
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);

async function listAll(bucket, prefix) {
  const out = new Map();
  for (let cursor; ;) {
    const r = await bucket.list({ prefix, cursor });
    for (const o of r.objects) out.set(o.key, o);
    if (!r.truncated) return out;
    cursor = r.cursor;
  }
}

/** Gzip av tekst som skrives i biter, så hele tabellen aldri ligger i minnet som én streng. */
function gzipWriter() {
  const cs = new CompressionStream('gzip'), w = cs.writable.getWriter(), out = new Response(cs.readable).arrayBuffer(), enc = new TextEncoder();
  return { write: (text) => w.write(enc.encode(text)), done: async () => { await w.close(); return out; } };
}
const gzip = async (text) => { const z = gzipWriter(); await z.write(text); return z.done(); };
/** sha-256 av en del, i manifestet, så en del som er endret eller byttet, stopper gjenopprettingen (scripts/restore.mjs). */
const sha256 = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** CREATE TABLE for tabellene som finnes, så kopien kan legges inn i en tom database. */
async function schemaOf(db, tables) {
  const { results } = await patient(() => db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN (${tables.map(() => '?').join(', ')})`).bind(...tables).all());
  return Object.fromEntries(results.map((x) => [x.name, x.sql]));
}

/** CREATE INDEX for tabellene, så spørringene (også de med INDEXED BY) virker etter en gjenoppretting. */
async function indexesOf(db, tables) {
  const { results } = await patient(() => db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL AND tbl_name IN (${tables.map(() => '?').join(', ')}) ORDER BY name`).bind(...tables).all());
  return results.map((x) => x.sql);
}

/** Primærnøkkelen for tabeller uten rowid (WITHOUT ROWID), fra skjemaet. Andre tabeller leses etter rowid. */
export function keysOf(sql) {
  if (!/WITHOUT ROWID\s*$/i.test(sql || '')) return null;
  const m = /PRIMARY KEY\s*\(([^)]+)\)/i.exec(sql);
  if (!m) throw new Error('Fant ikke primærnøkkelen');
  return m[1].split(',').map((x) => x.trim());
}

// Hver spørring prøves på nytt når D1 er opptatt, ikke hele kopien, så grensene per kjøring holder.
// `after` er rowid (et tall), eller verdiene i primærnøkkelen (null før første side) når tabellen har `keys`.
const page = (db, t, after, limit, keys = null) => patient(() => (!keys
  ? db.prepare(`SELECT rowid AS _rowid, * FROM ${t} WHERE rowid > ?1 ORDER BY rowid LIMIT ?2`).bind(after, limit)
  : after == null
    ? db.prepare(`SELECT * FROM ${t} ORDER BY ${keys.join(', ')} LIMIT ?1`).bind(limit)
    : db.prepare(`SELECT * FROM ${t} WHERE (${keys.join(', ')}) > (${keys.map((_, i) => '?' + (i + 2)).join(', ')}) ORDER BY ${keys.join(', ')} LIMIT ?1`).bind(limit, ...after)).all());

/** Raden uten de genererte kolonnene, som databasen regner ut selv etter en gjenoppretting. */
function strip(row, gen) {
  if (!gen.size) return row;
  const out = {};
  for (const k in row) if (!gen.has(k)) out[k] = row[k];
  return out;
}

async function dump(db) {
  const schema = await schemaOf(db, TABLES), tables = {};
  for (const t of TABLES.filter((x) => schema[x])) {
    tables[t] = [];
    const gen = await patient(() => generated(db, t));
    for (let at = 0; ;) {
      const { results } = await page(db, t, at, 500);
      for (const { _rowid, ...row } of results) { if (keep(t, row)) tables[t].push(strip(row, gen)); at = _rowid; }
      if (results.length < 500) break;
    }
  }
  return { tables, schema, indexes: await indexesOf(db, TABLES) };
}

/** Én del av en tabell: høyst PART rader etter `after`, som NDJSON i gzip. Radene leses etter rowid, så nye og endrede
 *  rader (REPLACE gir ny rowid) kommer med senere i samme kopi i stedet for å bli borte. */
async function part(db, t, after, keys) {
  const z = gzipWriter(), gen = await patient(() => generated(db, t));
  let n = 0, last = after;
  while (n < PART) {
    const want = Math.min(PAGE, PART - n), { results } = await page(db, t, last, want, keys);
    if (results.length) await z.write(results.map(({ _rowid, ...row }) => { last = keys ? keys.map((k) => row[k]) : _rowid; return JSON.stringify(strip(row, gen)); }).join('\n') + '\n');
    n += results.length;
    if (results.length < want) break;
  }
  return { body: await z.done(), n, last };
}

/** Klubbdataene: én full kopi per uke, fordelt på flere kjøringer med høyst `rows` rader per kjøring. */
async function extStep(env, st, now, rows) {
  const to = env.BACKUP;
  let s = st.ext;
  // En kopi som ikke er blitt ferdig på en uke, startes på nytt, så den ikke blir eldre enn låsen. Det samme gjelder når
  // listen over tabeller er endret siden kopien startet: `at` er plassen i listen, og ville pekt på en annen tabell.
  const changed = s && !s.done && JSON.stringify(s.list) !== JSON.stringify(EXT_TABLES);
  if (!s || changed || (s.done ? now - s.done >= WEEK : now - s.started > WEEK)) {
    // Fra databasen klubbdataene ligger i nå (src/extdb.js). Under flyttingen er DB fortsatt den riktige.
    const moved = (await extDb(env)).db !== env.DB;
    const ext = moved ? await schemaOf(env.EXT_DB, EXT_TABLES) : {}, main = await schemaOf(env.DB, EXT_TABLES);
    const from = Object.fromEntries(EXT_TABLES.map((t) => [t, t.startsWith('ext_') && ext[t] ? 'EXT_DB' : 'DB']));
    const on = (d) => EXT_TABLES.filter((t) => from[t] === d);
    const indexes = [...await indexesOf(env.DB, on('DB')), ...(moved ? await indexesOf(env.EXT_DB, on('EXT_DB')) : [])];
    s = st.ext = { snap: dayOf(now), started: now, list: EXT_TABLES, at: 0, after: null, part: 0, tables: {}, schema: { ...main, ...ext }, indexes, from,
      last: s?.done ? s.snap : s?.last || null, rows: s?.rows || null };
  }
  let n = 0;
  while (!s.done && s.at < EXT_TABLES.length && n < rows) {
    const t = EXT_TABLES[s.at];
    if (!s.schema[t]) { Object.assign(s, { at: s.at + 1, after: null, part: 0 }); continue; }
    const keys = keysOf(s.schema[t]), db = env[s.from?.[t] || 'DB'];
    const key = `ext/${s.snap}/${t}/${String(s.part).padStart(4, '0')}.ndjson.gz`, old = await to.head(key);
    let got;
    if (old) got = { n: +old.customMetadata.rows, last: JSON.parse(old.customMetadata.last), sha256: old.customMetadata.sha256 }; // lagret før en kjøring stoppet
    else {
      got = await part(db, t, s.after ?? (keys ? null : 0), keys);
      if (got.n) {
        got.sha256 = await sha256(got.body);
        await to.put(key, got.body, { httpMetadata: { contentType: 'application/gzip' }, customMetadata: { rows: String(got.n), last: JSON.stringify(got.last), sha256: got.sha256 } });
      }
    }
    if (got.n) { (s.tables[t] ||= []).push({ key, rows: got.n, ...(got.sha256 ? { sha256: got.sha256 } : {}) }); Object.assign(s, { after: got.last, part: s.part + 1 }); n += got.n; }
    if (got.n < PART) Object.assign(s, { at: s.at + 1, after: null, part: 0 });
    await to.put(STATE, JSON.stringify(st));
  }
  if (!s.done && s.at >= EXT_TABLES.length) {
    const key = `ext/${s.snap}/manifest.json`;
    if (!await to.head(key)) {
      const tables = Object.fromEntries(EXT_TABLES.filter((t) => s.schema[t]).map((t) => [t, { sql: s.schema[t], db: s.from?.[t] || 'DB', rows: (s.tables[t] || []).reduce((a, x) => a + x.rows, 0), parts: s.tables[t] || [] }]));
      await to.put(key, JSON.stringify({ started: s.started, done: now, tables, indexes: s.indexes || [] }, null, 1), { httpMetadata: { contentType: 'application/json' } });
    }
    const rows = (s.tables.ext_flights || []).reduce((a, x) => a + x.rows, 0);
    Object.assign(s, { done: now, last: s.snap, tables: {}, schema: {}, indexes: [], prev: s.rows, rows });
    // En kopi med langt færre turer enn forrige, er et tegn på at noe er galt (en tom database, eller feil database)
    if (s.prev && rows < s.prev / 2) throw new Error(`Kopien av klubbdataene har ${rows} turer, mot ${s.prev} forrige gang`);
  }
  return { ext: s.last, extRows: n };
}

async function pool(items, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

/** Nøklene i `bucket` etter `after` til og med `end` (null: til slutten av prefikset). */
async function range(bucket, prefix, after, end, count) {
  const out = new Map();
  for (let from = after; ;) {
    const r = await bucket.list({ prefix, startAfter: from || undefined, limit: PAGE }); count();
    for (const o of r.objects) { if (end && o.key > end) return out; out.set(o.key, o); }
    if (!r.truncated || !r.objects.length) return out;
    from = r.objects[r.objects.length - 1].key;
  }
}

/** Filene: går gjennom kilden og kopien i takt, 1000 nøkler om gangen, og fortsetter der forrige kjøring slapp.
 *  Høyst `ops` kall mot R2 per kjøring, og ikke lenger enn til `over` sier stopp. Når et prefiks er gått gjennom, begynner det på nytt neste gang. */
async function filesStep(env, st, now, ops, over) {
  const from = env.TRACKS, to = env.BACKUP, gone = await listAll(to, 'gone/');
  const r = { copied: 0, left: 0, removed: 0, marked: 0, failed: 0, pending: false, retry: [] };
  let used = Math.ceil(gone.size / PAGE) + 1, late = false;
  const count = (n = 1) => { used += n; };
  st.files ||= {};
  // Filene som ikke kunne kopieres forrige gang, prøves først, så en kort feil i R2 ikke venter til neste gjennomgang
  // (for klubbsporene kan det ta dager). Feiler en fil to ganger på rad, telles den som feilet, og nøkkelen og grunnen
  // står i tilstanden i kopien (st.retry), aldri i loggene.
  const again = (st.retry || []).slice(0, RETRY_MAX);
  for (const { k, n = 1 } of again) {
    count(2);
    try { if (await copyOne(from, to, k)) r.copied++; } catch (e) { r.retry.push({ k, n: n + 1, why: why(e) }); r.failed++; }
  }
  for (const prefix of PREFIXES) {
    const f = st.files[prefix] ||= { after: '' };
    while (used + 10 < ops && !(late = over())) {
      const l = await from.list({ prefix, startAfter: f.after || undefined, limit: PAGE }); count();
      const src = new Map(l.objects.map((o) => [o.key, o])), end = l.truncated && l.objects.length ? l.objects[l.objects.length - 1].key : null;
      const dst = await range(to, prefix, f.after, end, count), keys = [...new Set([...src.keys(), ...dst.keys()])].sort();
      const todo = [];
      let done = f.after, stop = false;
      for (const k of keys) {
        const o = src.get(k), d = dst.get(k), mark = gone.get('gone/' + k);
        // Minst én nøkkel per side, så kopien alltid kommer videre
        if (k !== keys[0] && used + todo.length * 2 >= ops) { stop = true; r.left += keys.slice(keys.indexOf(k)).filter((x) => src.has(x) && !same(src.get(x), dst.get(x))).length; break; }
        if (o) {
          if (mark) { await to.delete('gone/' + k); count(); } // fila er tilbake
          if (!same(o, d)) todo.push(k);
        } else if (!mark) { await to.put('gone/' + k, ''); count(); r.marked++; }
        else if (now - new Date(mark.uploaded).getTime() > KEEP) { await to.delete([k, 'gone/' + k]); count(); r.removed++; }
        done = k;
      }
      // En fil som ikke kan kopieres, stopper ikke resten. Den føres i st.retry og prøves først neste kjøring.
      // Er tiden brukt, tas resten av siden neste gang (filene som er kopiert, hoppes over da).
      const first = todo[0];
      await pool(todo, async (k) => {
        if (k !== first && (late ||= over())) { r.left++; return; }
        try { if (await copyOne(from, to, k)) r.copied++; } catch (e) { r.retry.push({ k, why: why(e) }); }
      });
      count(todo.length * 2);
      if (late) { r.pending = true; return r; }
      if (stop) { f.after = done; r.pending = true; return r; }
      if (!end) { f.after = ''; f.pass = now; break; } // prefikset er gått gjennom
      f.after = end;
    }
    if (late || used + 10 >= ops) { r.pending = true; return r; }
  }
  return r;
}
const same = (o, d) => d && d.size === o.size && d.etag === o.etag;
const RETRY_MAX = 50;
/** Kopierer én fil. Usant når fila er borte fra kilden (slettet siden lista ble lest). */
async function copyOne(from, to, k) {
  const o = await from.get(k);
  if (!o) return false;
  await to.put(k, await o.arrayBuffer(), { httpMetadata: o.httpMetadata, customMetadata: o.customMetadata });
  return true;
}
// Grunnen, kort og uten innhold fra fila: feilnavnet og starten på meldingen fra R2
const why = (e) => `${e?.name || 'Error'}: ${String(e?.message || e).slice(0, 120)}`;

/** Fjerner filer under `prefix` som er eldre enn `age`. R2 gjør det samme etter regelen i infra/, og låsen hindrer at det
 *  skjer tidligere. Workeren lar `keep` (den siste hele kopien) stå, så det alltid finnes én selv om kopieringen har
 *  stoppet. */
async function prune(bucket, prefix, now, age, keep) {
  const old = [...(await listAll(bucket, prefix)).values()].filter((o) => new Date(o.uploaded).getTime() < now - age && !(keep && o.key.startsWith(keep))).map((o) => o.key);
  for (let i = 0; i < old.length; i += 500) await bucket.delete(old.slice(i, i + 500));
}

/** Tar kopien. Høyst `ops` kall mot R2 for filene og `rows` rader av klubbdataene per kjøring, så hele cron-kjøringen
 *  holder seg godt under 10 000 kall (Workers Paid). Resten tas neste gang. Delene feiler hver for seg, og feilen sier
 *  hvilken del det var. Uten bøtta skjer ingenting. */
// Alle jobbene i en cron-kjøring må være ferdige på 15 minutter, ellers stopper Cloudflare den. Klubbdataene tas derfor
// før filene, og kopieringen av filene stopper `budget` ms etter at kopien begynte.
const BUDGET = 6 * 60e3;
export async function backup(env, { now = Date.now(), ops = 3000, rows = 400000, budget = BUDGET, clock = Date.now } = {}) {
  const stop = clock() + budget;
  const to = env.BACKUP;
  if (!to) return null;
  const saved = await to.get(STATE), st = saved ? JSON.parse(await saved.text()) : {}, out = {}, errors = [];
  const step = async (what, fn) => {
    try { Object.assign(out, await fn()); } catch (e) { errors.push(`${what} stoppet${overloaded(e) ? ': databasen var opptatt' : `: ${String(e?.message || e).slice(0, 200)}`}`); }
  };
  try {
    await step('Dagskopien', async () => {
      const key = `db/${dayOf(now)}.json.gz`, newest = [...(await listAll(to, 'db/')).keys()].sort().pop();
      if (!await to.head(key)) {
        const d = await dump(env.DB), n = d.tables.flights?.length || 0;
        await to.put(key, await gzip(JSON.stringify({ at: now, ...d })), { httpMetadata: { contentType: 'application/gzip' } });
        // Kopien lagres uansett, men en kopi med langt færre turer enn forrige dag, vises som feilet på Status
        const before = st.dbFlights;
        st.dbFlights = n;
        if (before && n < before / 2) throw new Error(`Dagskopien har ${n} turer, mot ${before} forrige gang`);
      }
      await prune(to, 'db/', now, KEEP_DB, newest);
      await prune(to, 'ext/', now, KEEP_EXT, st.ext?.last ? `ext/${st.ext.last}/` : null);
    });
    await step('Kopien av klubbdataene', () => extStep(env, st, now, rows));
    await step('Kopien av filene', async () => {
      const f = await filesStep(env, st, now, ops, () => clock() >= stop);
      // Nøklene som skal prøves igjen, høyst RETRY_MAX. Første feil gir ingen feil på Status, bare når samme fil feiler igjen.
      const seen = new Set(); st.retry = f.retry.filter((x) => !seen.has(x.k) && seen.add(x.k)).slice(0, RETRY_MAX).map((x) => ({ k: x.k, n: x.n || 1, why: x.why }));
      if (!st.retry.length) delete st.retry;
      const { retry, ...rest } = f;
      return { ...rest, retrying: retry.length };
    });
  } finally {
    await to.put(STATE, JSON.stringify(st));
  }
  // Finnes det ingen hel kopi av klubbdataene fra de siste to ukene, vises jobben som feilet på Status.
  const last = st.ext?.last ? Date.parse(st.ext.last) : st.ext?.started;
  if (last && now - last > STALE) errors.push('Klubbdataene er ikke kopiert helt på to uker');
  if (out.failed) errors.push(`${out.failed} filer kunne ikke kopieres to ganger på rad (${(st.retry || []).find((x) => x.n > 1)?.why || 'ukjent grunn'}), og prøves igjen`);
  if (errors.length) throw new Error(errors.join('. '));
  return out;
}
