// Kobling til pgpilot.app (https://pgpilot.app/docs/api.md).
//
// Åpne data (ingen innlogging hos pgpilot): startsteder i nærheten og luftrom for et område.
// Egne turer: OAuth 2 med PKCE. Flyloggen registrerer seg selv som klient (dynamisk registrering).
// Tokenet lagres kryptert (AES-GCM, nøkkel i TOKEN_KEY) i D1 og sendes aldri til nettleseren.
// API-et hos pgpilot kan bare lese. Tokenet varer i 90 dager.

const BASE = 'https://pgpilot.app';
const SCOPE = 'flights:read world:read';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function pgSchema(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS oauth_states (state TEXT PRIMARY KEY, user_id TEXT NOT NULL, verifier TEXT NOT NULL, redirect_uri TEXT NOT NULL, expires_at INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS links (user_id TEXT NOT NULL, provider TEXT NOT NULL, token TEXT NOT NULL, refresh TEXT, expires_at INTEGER, scope TEXT, remote_name TEXT, created_at INTEGER, PRIMARY KEY (user_id, provider))'),
  ]);
}

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const rand = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));

// Koblingen må fullføres i samme nettleser som startet den (ASVS V10.1.2). Ellers kan noen sende sin egen
// startlenke til en annen pilot og få pgpilot-kontoen til den piloten koblet til sin egen bruker. State legges i en
// kortlivet cookie som bare sendes til callback, og må være lik state i svaret fra pgpilot.
const BIND = 'flylogg_pgp';
const bindCookie = (url, value, maxAge) => `${BIND}=${value}; Path=/api/pgpilot/callback; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}`;
const cookieOf = (req, name) => {
  for (const part of (req.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
};

async function aesKey(env) {
  if (!env.TOKEN_KEY) throw Object.assign(new Error('TOKEN_KEY mangler (.dev.vars lokalt, secret i drift)'), { status: 500 });
  return crypto.subtle.importKey('raw', unb64u(env.TOKEN_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, text) {
  if (!text) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), new TextEncoder().encode(text));
  return b64u(iv) + '.' + b64u(ct);
}
async function open(env, sealed) {
  if (!sealed) return null;
  const [iv, ct] = sealed.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, await aesKey(env), unb64u(ct)));
}

// Én klient per adresse flyloggen kjører på (redirect_uri må stemme nøyaktig)
async function client(env, redirectUri) {
  const key = 'pgpilot_client:' + redirectUri;
  const row = await env.DB.prepare('SELECT value FROM app_kv WHERE key = ?').bind(key).first();
  if (row) return JSON.parse(row.value);
  const r = await fetch(BASE + '/oauth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Flylogg (lokal prototype)', redirect_uris: [redirectUri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: SCOPE }),
  });
  if (!r.ok) throw Object.assign(new Error('pgpilot godtok ikke registreringen (' + r.status + ')'), { status: 502 });
  const c = await r.json();
  await env.DB.prepare('INSERT OR REPLACE INTO app_kv (key, value) VALUES (?, ?)').bind(key, JSON.stringify({ client_id: c.client_id })).run();
  return { client_id: c.client_id };
}

async function tokenCall(env, body) {
  const r = await fetch(BASE + '/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Object.assign(new Error('pgpilot ga ikke token' + (j.error ? ` (${j.error})` : '')), { status: 502 });
  return j;
}
async function saveToken(env, userId, j, name) {
  await env.DB.prepare(`INSERT INTO links (user_id, provider, token, refresh, expires_at, scope, remote_name, created_at) VALUES (?1, 'pgpilot', ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT(user_id, provider) DO UPDATE SET token = ?2, refresh = ?3, expires_at = ?4, scope = ?5, remote_name = COALESCE(?6, remote_name)`)
    .bind(userId, await seal(env, j.access_token), await seal(env, j.refresh_token), j.expires_in ? Date.now() + j.expires_in * 1000 : Date.now() + 90 * 864e5, j.scope || SCOPE, name || null, Date.now()).run();
}

// Kall mot pgpilot med brukerens token. Fornyer én gang ved 401 hvis vi har et fornyelsestoken.
async function pg(env, me, path, redirectUri) {
  const row = await env.DB.prepare("SELECT * FROM links WHERE user_id = ? AND provider = 'pgpilot'").bind(me.id).first();
  if (!row) throw Object.assign(new Error('Ikke koblet til pgpilot'), { status: 409 });
  let r = await fetch(BASE + path, { headers: { Authorization: 'Bearer ' + await open(env, row.token), Accept: '*/*' } });
  if (r.status === 401 && row.refresh) {
    const c = await client(env, redirectUri);
    try { const j = await tokenCall(env, { grant_type: 'refresh_token', refresh_token: await open(env, row.refresh), client_id: c.client_id }); await saveToken(env, me.id, j); r = await fetch(BASE + path, { headers: { Authorization: 'Bearer ' + j.access_token } }); } catch { /* faller til feilen under */ }
  }
  if (r.status === 401) {
    await env.DB.prepare("DELETE FROM links WHERE user_id = ? AND provider = 'pgpilot'").bind(me.id).run();
    throw Object.assign(new Error('Koblingen til pgpilot er utløpt eller trukket tilbake. Koble til på nytt.'), { status: 409 });
  }
  if (r.status === 429) throw Object.assign(new Error('pgpilot ber oss vente litt. Prøv igjen om et minutt.'), { status: 429 });
  // 403: pgpilot krever abonnementet Support pgpilot for API-et. Forklaringen fra pgpilot (detail) vises til brukeren.
  if (r.status === 403) {
    let detail = '';
    try { detail = String((await r.json()).detail || '').replace(/\s+/g, ' ').trim().slice(0, 400); } catch { /* ingen forklaring */ }
    throw Object.assign(new Error(detail || 'pgpilot krever abonnementet Support pgpilot for å hente turene. Det fås i pgpilot-appen (Meny › Support pgpilot).'), { status: 403 });
  }
  if (!r.ok) throw Object.assign(new Error('pgpilot svarte ' + r.status), { status: 502 });
  return r;
}

const FIELDS = ['id', 'start_time', 'end_time', 'duration_sec', 'takeoff_site_name', 'country_code', 'glider_type', 'equipment_kind', 'launch_lat', 'launch_lng', 'launch_alt',
  'max_altitude', 'max_altitude_gain', 'total_distance', 'max_speed', 'max_climb', 'max_sink', 'xc_distance_m', 'xc_score', 'xc_type', 'activity_type', 'source_platform', 'track_point_count', 'is_public'];
const pick = (o) => Object.fromEntries(FIELDS.map((k) => [k, o[k] ?? null]));
const num = (v, lo, hi) => { const n = +v; return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

// Returnerer en Response, eller null hvis adressen ikke er vår
export async function pgpilotRoutes(path, m, req, env, url, me, h) {
  if (!path.startsWith('/pgpilot/')) return null;
  const sub = path.slice('/pgpilot'.length);
  const redirectUri = url.origin + '/api/pgpilot/callback';

  // Tilbake fra pgpilot. Økt-cookien (SameSite=Strict) følger ikke med fra et annet nettsted,
  // så brukeren finnes via state, som er tilfeldig, knyttet til brukeren som startet, gyldig i 30 minutter og brukes én gang.
  if (sub === '/callback' && m === 'GET') {
    // Cookien fra starten slettes uansett utfall
    const back = (q) => new Response(null, { status: 302, headers: { Location: new URL('/#/pgpilot?' + q, url.origin).href, 'Set-Cookie': bindCookie(url, '', 0), 'Cache-Control': 'no-store' } });
    const state = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '';
    if (url.searchParams.get('error')) return back('feil=' + encodeURIComponent(url.searchParams.get('error').slice(0, 40)));
    const st = state.length < 100 ? await env.DB.prepare('SELECT * FROM oauth_states WHERE state = ?').bind(state).first() : null;
    if (st) await env.DB.prepare('DELETE FROM oauth_states WHERE state = ?').bind(state).run();
    if (!st) return back('feil=ukjent-forespørsel');
    if (st.expires_at < Date.now()) return back('feil=utløpt');
    // Startet i en annen nettleser, eller av en annen bruker enn den som er logget inn her
    if (cookieOf(req, BIND) !== state || (me && me.id !== st.user_id)) return back('feil=annen-nettleser');
    if (!code || code.length > 8000) return back('feil=mangler-kode');
    const c = await client(env, st.redirect_uri);
    const j = await tokenCall(env, { grant_type: 'authorization_code', code, redirect_uri: st.redirect_uri, client_id: c.client_id, code_verifier: st.verifier });
    let name = null;
    try { const r = await fetch(BASE + '/api/v1/me', { headers: { Authorization: 'Bearer ' + j.access_token } }); if (r.ok) name = (await r.json()).display_name || null; } catch { /* navnet er bare pynt */ }
    await saveToken(env, st.user_id, j, name);
    return back('ok=1');
  }

  if (!me) return h.err(401, 'Ikke logget inn');

  if (sub === '/connect' && m === 'GET') {
    const c = await client(env, redirectUri);
    const verifier = rand(48), state = rand(24);
    const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    await env.DB.prepare('DELETE FROM oauth_states WHERE expires_at < ?').bind(Date.now()).run();
    await env.DB.prepare('INSERT INTO oauth_states (state, user_id, verifier, redirect_uri, expires_at) VALUES (?, ?, ?, ?, ?)').bind(state, me.id, verifier, redirectUri, Date.now() + 1800000).run();
    const q = new URLSearchParams({ response_type: 'code', client_id: c.client_id, redirect_uri: redirectUri, scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256' });
    return new Response(null, { status: 302, headers: { Location: BASE + '/oauth/authorize?' + q, 'Set-Cookie': bindCookie(url, state, 1800), 'Cache-Control': 'no-store' } });
  }

  if (sub === '/status' && m === 'GET') {
    const row = await env.DB.prepare("SELECT expires_at, scope, remote_name, created_at FROM links WHERE user_id = ? AND provider = 'pgpilot'").bind(me.id).first();
    return h.json(row ? { connected: true, expiresAt: row.expires_at, scope: row.scope, name: row.remote_name, since: row.created_at } : { connected: false });
  }

  if (sub === '/disconnect' && m === 'POST') {
    const row = await env.DB.prepare("SELECT token FROM links WHERE user_id = ? AND provider = 'pgpilot'").bind(me.id).first();
    if (row) {
      try { const c = await client(env, redirectUri); await fetch(BASE + '/oauth/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: await open(env, row.token), client_id: c.client_id }) }); } catch { /* slettes uansett */ }
      await env.DB.prepare("DELETE FROM links WHERE user_id = ? AND provider = 'pgpilot'").bind(me.id).run();
    }
    return h.json({ ok: true });
  }

  if (sub === '/flights' && m === 'GET') {
    const all = [];
    for (let offset = 0; offset < 10000; offset += 500) {
      const j = await (await pg(env, me, `/api/v1/flights?activity=fly&limit=500&offset=${offset}`, redirectUri)).json();
      const list = j.flights || [];
      all.push(...list.map(pick));
      if (list.length < 500) break;
    }
    return h.json({ flights: all });
  }

  let r = sub.match(/^\/igc\/([0-9a-f-]{36})$/i);
  if (r && m === 'GET' && UUID.test(r[1])) {
    const res = await pg(env, me, `/api/flights/${r[1]}/igc`, redirectUri);
    // Bytene sendes videre uendret. Nettleseren finner tegnsettet selv (Parsers.decode).
    return new Response(await res.arrayBuffer(), { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  }

  // Åpne data: krever innlogging i flyloggen, men ikke kobling til pgpilot
  if (sub === '/takeoffs' && m === 'GET') {
    const lat = num(url.searchParams.get('lat'), -90, 90), lon = num(url.searchParams.get('lon'), -180, 180);
    if (lat == null || lon == null) return h.err(400, 'Ugyldig posisjon');
    const res = await fetch(`${BASE}/api/takeoffs/nearby?lat=${lat.toFixed(5)}&lng=${lon.toFixed(5)}`, { cf: { cacheTtl: 86400 } });
    if (!res.ok) return h.err(502, 'pgpilot svarte ' + res.status);
    const j = await res.json();
    return h.json({ sites: (j.sites || []).slice(0, 10).map((s) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lng, ele: s.altitude, distance: s.distance_m, country: s.country_code, wind: s.wind_directions || null })) });
  }
  if (sub === '/airspaces' && m === 'GET') {
    const b = (url.searchParams.get('b') || '').split(',').map(Number);
    if (b.length !== 4 || b.some((v) => !Number.isFinite(v)) || b[0] >= b[2] || b[1] >= b[3] || b[2] - b[0] > 6 || b[3] - b[1] > 4) return h.err(400, 'Ugyldig område');
    const q = b.map((v) => v.toFixed(3)).join(',');
    let res = await fetch(`${BASE}/api/airspaces?bounds=${q}`, { cf: { cacheTtl: 86400 } });
    // Kald hurtigbuffer hos pgpilot: prøv én gang til etter en liten pause
    if (res.ok && res.headers.get('X-Cold-Blocks')) { await new Promise((x) => setTimeout(x, 1500)); res = await fetch(`${BASE}/api/airspaces?bounds=${q}`); }
    if (!res.ok) return h.err(502, 'pgpilot svarte ' + res.status);
    return new Response(res.body, { headers: { 'Content-Type': 'application/geo+json; charset=utf-8', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  }

  return h.err(404, 'Ukjent adresse');
}
