// Kopierer dataene fra den lokale prototypen til D1 og R2 i Cloudflare. Kjøres av scripts/migrate-data.mjs med
// wrangler dev: SRC og SRC_R2 er de lokale dataene (en kopi av .state), DST og DST_R2 er de ekte ressursene
// (remote bindings). Skriptet er laget for å kunne kjøres på nytt: rader og spor som finnes fra før, erstattes
// eller hoppes over.
//
// Flyttes: eierens turer, innstillinger og klubbpiloter, og flystedsdatabasen.
// Flyttes ikke: testbrukerne, økter, pgpilot-koblingen og -klientene (laget for localhost) og API-tokenene.

const OWNER_TABLES = {
  users: 'id',
  flights: 'owner',
  kv: 'user_id',
  ext_pilots: 'owner',
  ext_flights: 'owner',
  ext_sync: 'owner',
  ext_blocked: 'owner',
};
const ALL_TABLES = ['fl_sites'];
const TABLES = [...Object.keys(OWNER_TABLES), ...ALL_TABLES];
const BATCH = 50;

const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

async function schema(env) {
  const { results } = await env.SRC.prepare(
    `SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND tbl_name IN (${TABLES.map(() => '?').join(',')})`,
  ).bind(...TABLES).all();
  const stmts = results
    .sort((a, b) => (a.type === 'table' ? 0 : 1) - (b.type === 'table' ? 0 : 1))
    .map((r) => r.sql.replace(/^CREATE (TABLE|INDEX) /i, 'CREATE $1 IF NOT EXISTS '));
  for (const s of stmts) await env.DST.prepare(s).run();
  return stmts.length;
}

async function copyTable(env, table, owner, offset) {
  const col = OWNER_TABLES[table];
  const where = col ? `WHERE ${col} = ?` : '';
  const q = env.SRC.prepare(`SELECT * FROM ${table} ${where} ORDER BY rowid LIMIT ${BATCH} OFFSET ?`);
  const { results } = await (col ? q.bind(owner, offset) : q.bind(offset)).all();
  if (!results.length) return { done: true, n: 0 };
  const cols = Object.keys(results[0]);
  const ins = `INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
  await env.DST.batch(results.map((r) => env.DST.prepare(ins).bind(...cols.map((c) => r[c]))));
  return { done: results.length < BATCH, n: results.length };
}

async function count(db, table, owner) {
  const col = OWNER_TABLES[table];
  const q = db.prepare(`SELECT count(*) AS n FROM ${table} ${col ? `WHERE ${col} = ?` : ''}`);
  return (await (col ? q.bind(owner) : q).first()).n;
}

// Spor: t/<tur-id> for eierens turer og x/<eier>/... for klubbpilotene.
async function copyTracks(env, owner, prefix, cursor) {
  const l = await env.SRC_R2.list({ prefix, cursor: cursor || undefined, limit: 50, include: ['customMetadata', 'httpMetadata'] });
  let copied = 0, skipped = 0;
  await Promise.all(l.objects.map(async (o) => {
    if (prefix === 't/' && o.customMetadata?.owner !== owner) { skipped++; return; }
    if (await env.DST_R2.head(o.key)) { skipped++; return; }
    const obj = await env.SRC_R2.get(o.key);
    if (!obj) { skipped++; return; }
    await env.DST_R2.put(o.key, await obj.arrayBuffer(), { httpMetadata: o.httpMetadata, customMetadata: o.customMetadata });
    copied++;
  }));
  return { copied, skipped, cursor: l.truncated ? l.cursor : null };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const owner = env.OWNER_ID;
    if (!owner) return json({ error: 'OWNER_ID mangler' }, 400);
    try {
      if (url.pathname === '/schema') return json({ statements: await schema(env) });
      if (url.pathname === '/tables') return json({ tables: TABLES });
      if (url.pathname === '/table') {
        const t = url.searchParams.get('name');
        if (!TABLES.includes(t)) return json({ error: 'ukjent tabell' }, 400);
        return json(await copyTable(env, t, owner, +url.searchParams.get('offset') || 0));
      }
      if (url.pathname === '/count') {
        const t = url.searchParams.get('name');
        if (!TABLES.includes(t)) return json({ error: 'ukjent tabell' }, 400);
        return json({ src: await count(env.SRC, t, owner), dst: await count(env.DST, t, owner) });
      }
      if (url.pathname === '/tracks') {
        const prefix = url.searchParams.get('prefix');
        if (prefix !== 't/' && prefix !== `x/${owner}/`) return json({ error: 'ukjent prefiks' }, 400);
        return json(await copyTracks(env, owner, prefix, url.searchParams.get('cursor')));
      }
      return json({ error: 'ukjent adresse' }, 404);
    } catch (e) {
      return json({ error: String(e && e.message) }, 500);
    }
  },
};
