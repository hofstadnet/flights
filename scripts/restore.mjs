// Lager SQL av sikkerhetskopien (src/backup.js, beslutning 0011). Skriver bare til skjermen, og rører ikke databasen.
// Framgangsmåten står i docs/funksjoner.md.
//   node scripts/restore.mjs <dag>.json.gz [tabell …] > gjenopprett.sql     brukertabellene fra én dag
//   node scripts/restore.mjs manifest.json > skjema.sql                      tabellene i en kopi av klubbdataene
//   node scripts/restore.mjs manifest.json --keys [tabell …]                 delene som skal lastes ned
//   node scripts/restore.mjs manifest.json --plan                            tabellene, databasen hver skal til, og antall rader
//   node scripts/restore.mjs <tabell>/<nnnn>.ndjson.gz [--manifest manifest.json] > del.sql
//                                                                            én del av klubbdataene, kontrollert mot manifestet
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

/** Navn på tabeller og kolonner kommer fra fila, og tas bare med når de er vanlige navn. */
const name = (s) => { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(s)) throw new Error(`Ugyldig navn i kopien: ${JSON.stringify(s).slice(0, 40)}`); return s; };
const lit = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
const insert = (t, r) => `INSERT OR REPLACE INTO ${name(t)} (${Object.keys(r).map(name).join(', ')}) VALUES (${Object.values(r).map(lit).join(', ')});`;
/** Tabellen lages bare hvis den mangler. Skjemaet er det databasen hadde da kopien ble tatt. */
const create = (sql) => (/^CREATE TABLE /i.test(sql) ? sql.replace(/^CREATE TABLE /i, 'CREATE TABLE IF NOT EXISTS ') + ';' : '');
/** Indeksene lages etter radene, og bare hvis de mangler. */
const index = (sql) => (/^CREATE (UNIQUE )?INDEX /i.test(sql) && !/IF NOT EXISTS/i.test(sql) ? sql.replace(/^CREATE (UNIQUE )?INDEX /i, (m) => m + 'IF NOT EXISTS ') + ';' : /IF NOT EXISTS/i.test(sql) ? sql + ';' : '');
const onTables = (indexes, tables) => (indexes || []).filter((sql) => tables.some((t) => new RegExp(`\\bON\\s+"?${t}"?\\s*\\(`, 'i').test(sql))).map(index).filter(Boolean);

/** INSERT OR REPLACE per rad: rader som finnes, settes tilbake, og rader som er kommet til siden, står. */
export function toSql({ tables, schema = {}, indexes = [] }, only = []) {
  const picked = Object.entries(tables).filter(([t]) => !only.length || only.includes(t));
  return [...picked.map(([t]) => create(schema[t] || '')).filter(Boolean), ...picked.flatMap(([t, rows]) => rows.map((r) => insert(t, r))),
    ...onTables(indexes, picked.map(([t]) => t))].join('\n') + '\n';
}

/** Én del av klubbdataene: NDJSON, én rad per linje. */
export function partToSql(table, text) {
  return text.split('\n').filter(Boolean).map((l) => insert(table, JSON.parse(l))).join('\n') + '\n';
}

// Indeksene står i skjemaet sammen med tabellene. De er tomme når tabellene lages, så det koster lite å lage dem først.
export function manifestSql({ tables, indexes = [] }, only = []) {
  const picked = Object.entries(tables).filter(([t]) => !only.length || only.includes(t));
  return [...picked.map(([, x]) => create(x.sql)), ...onTables(indexes, picked.map(([t]) => t))].join('\n') + '\n';
}
/** Hvilken database hver tabell i kopien av klubbdataene skal tilbake til, fra feltet db i manifestet (DB: flights,
 *  EXT_DB: flights-ext), med antall rader å sammenligne med. Også places og place_starts, som hører til flights. */
export const DATABASES = { DB: 'flights', EXT_DB: 'flights-ext' };
export const manifestPlan = ({ tables }) => Object.entries(tables).map(([t, x]) => {
  const db = DATABASES[x.db || (t.startsWith('ext_') ? 'EXT_DB' : 'DB')];
  if (!db) throw new Error(`Ukjent database for ${t} i manifestet`);
  return { table: name(t), db, rows: Number.isInteger(x.rows) ? x.rows : null };
});
/** Kontrollerer en nedlastet del mot manifestet: delen må stå der, og har manifestet sha-256 (fra 28.12.2026), må den
 *  stemme. Delen finnes etter de to siste leddene i navnet (<tabell>/<nnnn>.ndjson.gz). Kaster en feil ellers. */
export function checkPart({ tables }, path, buf) {
  const tail = path.replaceAll('\\', '/').split('/').slice(-2).join('/');
  const p = Object.values(tables).flatMap((x) => x.parts).find((x) => x.key.endsWith('/' + tail));
  if (!p) throw new Error(`Delen ${tail} står ikke i manifestet`);
  if (p.sha256 && createHash('sha256').update(buf).digest('hex') !== p.sha256) throw new Error(`Delen ${tail} stemmer ikke med manifestet (sha-256)`);
  return !!p.sha256;
}
export const manifestKeys = ({ tables }, only = []) => Object.entries(tables).filter(([t]) => !only.length || only.includes(t)).flatMap(([, x]) => x.parts.map((p) => p.key));

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [file, ...args] = process.argv.slice(2), mi = args.indexOf('--manifest'), manifest = mi >= 0 ? args[mi + 1] : null;
  const rest = mi >= 0 ? args.filter((_, i) => i !== mi && i !== mi + 1) : args;
  const keys = rest.includes('--keys'), only = rest.filter((x) => x !== '--keys' && x !== '--plan');
  if (!file) { console.error('Bruk: node scripts/restore.mjs <dag>.json.gz | manifest.json [--keys] | <tabell>/<nnnn>.ndjson.gz [tabell …]'); process.exit(1); }
  if (file.endsWith('.ndjson.gz')) {
    const buf = readFileSync(file);
    if (manifest) {
      try { checkPart(JSON.parse(readFileSync(manifest, 'utf8')), file, buf); } catch (e) { console.error(e.message); process.exit(1); }
    } else console.error('Uten --manifest kontrolleres ikke delen mot kopien.');
    process.stdout.write(partToSql(basename(dirname(file)), gunzipSync(buf).toString('utf8')));
  }
  else if (file.endsWith('.json.gz')) {
    const day = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
    if (!day.schema) console.error('Kopien mangler skjemaet: tabellene må finnes i databasen fra før.');
    process.stdout.write(toSql(day, only));
  }
  else {
    const m = JSON.parse(readFileSync(file, 'utf8'));
    if (rest.includes('--plan')) process.stdout.write(manifestPlan(m).map((x) => `${x.table} ${x.db} ${x.rows ?? ''}`.trim()).join('\n') + '\n');
    else process.stdout.write(keys ? manifestKeys(m, only).join('\n') + '\n' : manifestSql(m, only));
  }
}
