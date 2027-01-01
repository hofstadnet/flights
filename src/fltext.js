// Egen tekst for startstedene i startstedsdatabasen (fl_sites), i samme form som de lokale stedene i registeret, så
// stedssiden ser lik ut overalt: kort ingress, viktige meldinger, farer, start, landing og adkomst. En språkmodell skriver
// teksten om fra beskrivelsen der, og koden kontrollerer den mot originalen før den vises: ingen tall som ikke står i
// originalen, ingen sikkerhetsopplysning (stengt landing, krav til nivå, restriksjonsområder) som faller bort, ingen
// telefonnumre eller lenker. Består den ikke, vises originalen som før.
//
// Originalen lagres uendret i fl_text_versions, én rad hver gang teksten hos kilden faktisk endres, med når vi så den og
// kildens egen dato. Admin ser versjonene i fanen «Kilde» på stedssiden. Endres originalen, skrives teksten om på nytt.
//
// Oppsettet i app_kv 'fltext' (JSON, valgfritt): { on, model, per_run, max_month_usd, countries }. Av til det er slått
// på. Prøve: app_kv 'fltext_trial' { keys: [start_id], models } → tabellen fl_text_trial, uten å vise noe på sidene.
// Forbruket i fltext_usage per måned (prøvene på egen rad prove-ÅÅÅÅ-MM). Nøkkelen: FLTEXT_KEY, ellers ASK_KEY.
import { fetchOut } from './outbound.js';
import { API_URL, PRICES } from './ask.js';

export const DEFAULTS = { on: false, model: 'claude-haiku-5-5', per_run: 20, max_month_usd: 5, countries: ['NO', 'SE', 'FI'] };
const MODELS = Object.keys(PRICES), MIN_LEN = 40, RUN_MS = 90e3, MAX_IN = 6000;
const monthOf = (now) => new Date(now).toISOString().slice(0, 7);
const keyOf = (env) => env.FLTEXT_KEY || env.ASK_KEY || null;

export function flTextSchema(db) {
  return db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fl_text_versions (start_id TEXT NOT NULL, seen_at INTEGER NOT NULL, descr TEXT NOT NULL,
      src_updated TEXT, PRIMARY KEY (start_id, seen_at))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fl_texts (start_id TEXT PRIMARY KEY, version_at INTEGER NOT NULL, data TEXT, ok INTEGER NOT NULL DEFAULT 0,
      issues TEXT, model TEXT, written_at INTEGER NOT NULL, checked_at INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fl_text_trial (start_id TEXT NOT NULL, model TEXT NOT NULL, data TEXT, ok INTEGER NOT NULL DEFAULT 0,
      issues TEXT, in_tok INTEGER, out_tok INTEGER, usd REAL, at INTEGER NOT NULL, PRIMARY KEY (start_id, model))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fltext_usage (month TEXT PRIMARY KEY, done INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
      in_tok INTEGER NOT NULL DEFAULT 0, out_tok INTEGER NOT NULL DEFAULT 0, usd REAL NOT NULL DEFAULT 0)`),
  ]);
}

export async function flTextConf(db) {
  const r = await db.prepare("SELECT value FROM app_kv WHERE key = 'fltext'").first().catch(() => null);
  let c = {}; try { c = r ? JSON.parse(r.value) : {}; } catch { /* standard */ }
  return {
    on: c.on === true,
    model: MODELS.includes(c.model) ? c.model : DEFAULTS.model,
    per_run: Math.min(Math.max(+c.per_run || DEFAULTS.per_run, 1), 100),
    max_month_usd: Math.min(Math.max(+c.max_month_usd || DEFAULTS.max_month_usd, 0), 50),
    countries: Array.isArray(c.countries) ? c.countries.filter((x) => /^[A-Z]{2}$/.test(x)) : DEFAULTS.countries,
  };
}

// ---------- Fakta fra originalen, uten modell ----------
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/** Startretningene fra vindrosebildet i detaljene (w= er en bitmaske, N = 128 … NW = 1). */
export function dirsOf(details) {
  const d = typeof details === 'string' ? (() => { try { return JSON.parse(details); } catch { return {}; } })() : details || {};
  if (Array.isArray(d.directions) && d.directions.length) return d.directions.filter((x) => DIRS.includes(x));
  for (const p of d.photos || []) {
    const m = /[?&]rqtid=17&w=(\d{1,3})\b/.exec(String(p));
    if (m) { const w = +m[1]; return DIRS.filter((_, i) => w & (128 >> i)); }
  }
  return [];
}
const fieldsOf = (details) => { try { return (typeof details === 'string' ? JSON.parse(details) : details)?.fields || {}; } catch { return {}; } };
export const srcUpdatedOf = (details) => String(fieldsOf(details).Updated || '').slice(0, 20) || null;
/** «2024-06-23 19:59:13» → «23.06.2024», som datoene i registeret. */
export const dayOf = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${m[3]}.${m[2]}.${m[1]}` : null; };

// ---------- Kontrollen mot originalen ----------
// Hele tall, så «11.06.2026» og «11. juni 2026» gir de samme (11, 06 → 6, 2026). Ledende nuller telles ikke.
const nums = (s) => new Set((String(s).match(/\d+/g) || []).map((n) => String(+n)));
// Sikkerhetsopplysninger som må være med hvis originalen har dem: hver regel er [i originalen, må stå i teksten]
const SAFETY = [
  [/\b(stengt|closed|stängd|suljettu|sagt opp|cancel+ed|oppsagt|forbud|forbudt|prohibited|förbjud\w*|ikke lov|not allowed)\b/i, /stengt|ikke lov|forbud|sagt opp|oppsagt|ikke tillatt/i, 'stengt eller forbudt'],
];
const TOKENS = [/\b(?:PP|SP|SPG|HPS)\s?-?\d\b/gi, /\bR[- ]?\d{2,4}\b/g, /\b(?:TMA|CTR|TIZ|NOTAM|ATZ|RMZ|TMZ)\b/g];
const tok = (s) => s.toUpperCase().replace(/[\s-]/g, '');
const PHONE = /(?:\+\d{2}\s?)?\b\d{2}\s?\d{2}\s?\d{2}\s?\d{2}\b|\b\d{3}\s?\d{2}\s?\d{3}\b/;
// Modellen svarer av og til med tekst der det skal være en liste, eller omvendt. Rettes før kontrollen, så den ser alt.
const arr = (x) => (Array.isArray(x) ? x : typeof x === 'string' && x.trim() ? [x] : []).map((y) => (typeof y === 'string' ? y : '')).filter((y) => y.trim());
const str = (x) => (typeof x === 'string' ? x : Array.isArray(x) ? x.filter((y) => typeof y === 'string').join(' ') : '').replace(/^[\s"'\[\]]+$/, '');
/** Svaret i riktig form: listene som lister og tekstene som tekst. */
export function normalize(o) {
  if (!o || typeof o !== 'object') return null;
  return { lead: str(o.lead), notice: arr(o.notice), level: str(o.level), landing_closed: o.landing_closed === true,
    hazards: (Array.isArray(o.hazards) ? o.hazards : []).filter((h) => h && typeof h === 'object').map((h) => ({ title: str(h.title), text: str(h.text) })),
    start: arr(o.start), landing: arr(o.landing), parking: str(o.parking), way_up: str(o.way_up), time: str(o.time), rules: arr(o.rules), dropped: arr(o.dropped) };
}
// Vanlige småord på svensk, finsk og engelsk som nesten aldri står i norsk tekst
const FOREIGN = /\b(och|inte|är|finns|från|mycket|också|että|the|and|with|should)\b/gi;
// Den felles radiofrekvensen for hele landet er ikke noe spesielt for stedet
const COMMON_RADIO = /154[.,]175/;
/** Alle tekstene i svaret, til kontrollen. */
const allText = (o) => [...(Array.isArray(o.dropped) ? o.dropped : []), o.lead, ...(o.notice || []), o.level, ...(o.hazards || []).flatMap((h) => [h.title, h.text]), ...(o.start || []), ...(o.landing || []),
  o.parking, o.way_up, o.time, ...(o.rules || [])].filter((x) => typeof x === 'string').join('\n');

/** Problemene med en omskrevet tekst mot originalen. Tom liste: den kan vises. */
export function checkFlText(o, src) {
  const issues = [];
  o = normalize(o);
  if (!o) return ['ikke et svar'];
  const text = allText(o), shown = allText({ ...o, dropped: [] });
  if (!text.trim()) return ['tom'];
  const have = nums(src), extra = [...nums(text)].filter((n) => !have.has(n) && !/^[0-8]$/.test(n));
  if (extra.length) issues.push('tall som ikke står i originalen: ' + extra.slice(0, 5).join(', '));
  for (const [inSrc, inOut, name] of SAFETY) if (inSrc.test(src) && !inOut.test(text)) issues.push('mangler: ' + name);
  const out = new Set(TOKENS.flatMap((re) => (text.match(re) || []).map(tok)));
  const miss = [...new Set(TOKENS.flatMap((re) => (src.match(re) || []).map(tok)))].filter((t) => !out.has(t));
  if (miss.length) issues.push('mangler: ' + miss.slice(0, 5).join(', '));
  if (PHONE.test(shown)) issues.push('telefonnummer');
  if (/https?:\/\/|www\./i.test(shown)) issues.push('lenke');
  if (COMMON_RADIO.test(shown)) issues.push('den felles radiofrekvensen');
  if ((shown.match(FOREIGN) || []).length >= 3) issues.push('ikke på norsk');
  if (text.length > 4000) issues.push('for lang');
  return issues;
}

// ---------- Fra svaret til samme form som teksten i registeret ----------
const s = (x, max = 600) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (x, n = 6, max = 600) => (Array.isArray(x) ? x.map((y) => s(y, max)).filter(Boolean).slice(0, n) : []);
/** Teksten til stedssiden (samme felt som site_texts.data), med startretningene og posisjonen fra databasen. */
export function toSiteText(o, row) {
  o = normalize(o) || {};
  const dirs = dirsOf(row.details);
  const hazards = [
    ...list(o.notice, 3).map((t) => ({ title: 'Viktig', text: t, notice: true })),
    ...(Array.isArray(o.hazards) ? o.hazards : []).map((h) => ({ title: s(h?.title, 80), text: s(h?.text) })).filter((h) => h.title || h.text).slice(0, 8),
    ...list(o.rules, 4).map((t) => ({ title: 'Regler', text: t })),
  ];
  const launch = { dirs, cats: [], text: '', ok: true, q: dirs.map(() => 'p') };
  // Nivåkravet og høyden står som merker øverst, som i registeret (hero.chips), ikke i teksten
  const chips = [row.ele != null ? Math.round(row.ele) + ' moh' : null, s(o.level, 40) || null].filter(Boolean);
  return {
    name: row.name || null, lead: s(o.lead, 400) || null, hazards, hero: { area: null, chips, img: null },
    start: { text: list(o.start), launches: dirs.length ? [launch] : [] },
    landing: { text: list(o.landing), glide: null, closed: o.landing_closed === true },
    access: { stats: [], facts: [['Parkering', o.parking], ['Veien opp', o.way_up], ['Tid', o.time]].map(([label, t]) => ({ label, text: s(t, 400) })).filter((f) => f.text) },
    points: { launches: row.lat != null && dirs.length ? [{ lat: row.lat, lon: row.lon, own: false, ...launch }] : [], landings: [], parking: [], route: [] },
    routes: [], photos: [], photosTotal: 0, links: [], startIds: [String(row.start_id)], own: 'fl',
    created: dayOf(fieldsOf(row.details).created), updated: dayOf(fieldsOf(row.details).Updated),
  };
}

// ---------- Modellen ----------
export const PROMPT = `Du skriver om beskrivelsen av et startsted for paraglider, speed og hang til en kort, fast form for stedssiden i en flylogg. Originalen er skrevet av brukere, ofte på norsk, svensk, finsk eller engelsk, og kan være rotete.

Regler:
- Bare det som står i originalen. Aldri gjett, aldri fyll inn. Mangler noe, la feltet være tomt ("" eller []).
- Skriv alltid på norsk bokmål, også når originalen er på svensk, finsk eller engelsk. Kort og saklig, i hele setninger. Ingen overskrifter, lister med tegn eller store bokstaver for trykk.
- Bare det som er spesielt for dette stedet. Ta ut det som gjelder likt for alle som flyr i landet: den felles radiofrekvensen, generelle råd om flyging, vikeregler og trafikkregler, «sjekk NOTAM» uten noe om stedet. En frekvens som avviker (tårn, lokal avtale) er spesiell og tas med.
- Høyde, høydeforskjell, startretninger og nivåkrav har egne felt på siden. Nivåkravet skrives bare i level (f.eks. «PP3/SP3»), og høyder og retninger gjentas ikke i teksten.
- Midlertidige opplysninger som er utløpt før i dag (datoen står i meldingen), tas ut av teksten og føres i dropped med kort grunn. Stående restriksjonsområder beholdes.
- Alt annet som gjelder sikkerhet skal med: stengt landing eller start, avtaler med grunneier som er sagt opp, forbud, krav til nivå (PP3, SP3 …), luftrom og restriksjonsområder (skriv navnene som i originalen, f.eks. R138, TMA), NOTAM, kraftlinjer, turbulens, dyr og folk. Det viktigste og det som gjelder nå (f.eks. stengt landing) står i notice.
- Tall, høyder, datoer og navn på luftrom skrives nøyaktig som i originalen.
- Ikke ta med telefonnumre, e-post, lenker eller navn på privatpersoner, heller ikke den som skrev teksten. Skriv heller «kontakt grunneieren», «meld fra til tårnet» eller «se NOTAM».
- Skill mellom stående restriksjonsområder (f.eks. «R138 Lommedalen») og midlertidige områder med start- og sluttdato. Bare de midlertidige som er utløpt, tas ut.
- notice, start, landing, rules og dropped er lister med setninger. lead, level, parking, way_up og time er tekst.
- Er originalen utdatert eller motstridende, ta med begge deler som står, og si at det er uklart.
Svar bare med verktøyet site_text.`;

export const TOOL = {
  name: 'site_text', description: 'Teksten til stedssiden',
  input_schema: {
    type: 'object', additionalProperties: false,
    required: ['lead', 'notice', 'level', 'hazards', 'start', 'landing', 'landing_closed', 'parking', 'way_up', 'time', 'rules', 'dropped'],
    properties: {
      lead: { type: 'string', description: 'Én til to setninger om hva slags sted det er' },
      notice: { type: 'array', items: { type: 'string' }, description: 'Høyst tre viktige meldinger som gjelder nå, f.eks. stengt landing' },
      level: { type: 'string', description: 'Krav til nivå eller bevis, f.eks. «PP3/SP3». Tom hvis ikke nevnt' },
      hazards: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'text'], properties: { title: { type: 'string' }, text: { type: 'string' } } }, description: 'Farer og luftrom, hver med kort tittel' },
      start: { type: 'array', items: { type: 'string' }, description: 'Om starten: underlag, retning, vind, teknikk' },
      landing: { type: 'array', items: { type: 'string' }, description: 'Om landingen: hvor, hva man må passe på' },
      landing_closed: { type: 'boolean', description: 'Sant hvis originalen sier at landingen er stengt eller ikke kan brukes' },
      parking: { type: 'string' }, way_up: { type: 'string' }, time: { type: 'string' },
      rules: { type: 'array', items: { type: 'string' }, description: 'Lokale regler for stedet, f.eks. hensyn til grunneier, hester eller parkering' },
      dropped: { type: 'array', items: { type: 'string' }, description: 'Sikkerhetsopplysninger som er tatt ut fordi de er utløpt, med navn og dato som i originalen. Vises ikke på siden' },
    },
  },
};

async function callModel(env, model, src, name, fetcher) {
  const body = { model, max_tokens: 2000, system: [{ type: 'text', text: PROMPT, cache_control: { type: 'ephemeral' } }], tools: [TOOL],
    // Noen modeller godtar ikke et tvunget verktøy, så valget er auto, og prompten ber om verktøyet
    tool_choice: { type: 'auto' }, messages: [{ role: 'user', content: `I dag: ${new Date().toISOString().slice(0, 10)}\nStartsted: ${name || 'ukjent'}\n\nOriginalen:\n${src.slice(0, MAX_IN)}` }] };
  const r = await fetcher(API_URL, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': keyOf(env) } });
  // Feilmeldingen fra API-et (type og melding, aldri nøkkelen) tas vare på i prøven, så en feil kan rettes
  if (!r.ok) { let why = ''; try { const e = (await r.json()).error || {}; why = `${e.type || ''} ${String(e.message || '').slice(0, 200)}`.trim(); } catch { /* uten tekst */ } throw Object.assign(new Error(`svar ${r.status} ${why}`.trim()), { status: r.status }); }
  const j = await r.json();
  const u = j.usage || {}, inTok = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  const p = PRICES[model];
  const usd = ((u.input_tokens || 0) * p[0] + (u.cache_creation_input_tokens || 0) * p[0] * 1.25 + (u.cache_read_input_tokens || 0) * p[0] * 0.1 + (u.output_tokens || 0) * p[1]) / 1e6;
  return { input: (j.content || []).find((c) => c.type === 'tool_use')?.input || null, in: inTok, out: u.output_tokens || 0, usd };
}
const defaultFetch = (url, init) => fetchOut(url, init, { ms: 60000 });

async function spend(db, month, ok, r) {
  await db.prepare('INSERT OR IGNORE INTO fltext_usage (month) VALUES (?)').bind(month).run();
  await db.prepare(`UPDATE fltext_usage SET ${ok ? 'done = done + 1' : 'failed = failed + 1'}, in_tok = in_tok + ?2, out_tok = out_tok + ?3, usd = usd + ?4 WHERE month = ?1`)
    .bind(month, r.in || 0, r.out || 0, r.usd || 0).run();
}
const spent = async (db, month) => (await db.prepare('SELECT usd FROM fltext_usage WHERE month = ?').bind(month).first().catch(() => null))?.usd || 0;

/** Nye versjoner av originalene: én rad når teksten hos kilden er ny eller endret. Uten modell. */
export async function recordVersions(db, now = Date.now(), limit = 500) {
  const { results } = await db.prepare(`SELECT s.start_id, s.descr, s.details FROM fl_sites s WHERE s.start_id IS NOT NULL AND length(trim(s.descr)) >= ?1
    AND NOT EXISTS (SELECT 1 FROM fl_text_versions v WHERE v.start_id = s.start_id AND v.seen_at = (SELECT max(seen_at) FROM fl_text_versions w WHERE w.start_id = s.start_id) AND v.descr = s.descr)
    LIMIT ${limit}`).bind(MIN_LEN).all();
  if (results.length) await db.batch(results.map((r, i) => db.prepare('INSERT OR IGNORE INTO fl_text_versions (start_id, seen_at, descr, src_updated) VALUES (?1, ?2, ?3, ?4)')
    .bind(r.start_id, now + i, r.descr, srcUpdatedOf(r.details))));
  return results.length;
}

/** Skriver om én original. Gir { ok, issues, data, in, out, usd }. */
export async function rewrite(env, row, model, fetcher = defaultFetch) {
  const r = await callModel(env, model, row.descr, row.name, fetcher);
  const issues = checkFlText(r.input, row.descr);
  return { ...r, ok: !issues.length, issues, data: r.input ? toSiteText(r.input, row) : null };
}

/** Den faste jobben: versjonene, så prøven hvis en er bestilt, ellers noen omskrivinger innenfor taket. */
export async function flTextJob(env, { fetcher = defaultFetch, clock = Date.now } = {}) {
  const db = env.DB, now = clock();
  const added = await recordVersions(db, now);
  if (!keyOf(env)) return `${added} nye versjoner, ingen nøkkel`;
  const start = clock(), month = monthOf(now);
  // Prøven: hvert startsted med hver modell, til fl_text_trial. Stopper på 2 dollar per måned.
  const tr = await db.prepare("SELECT value FROM app_kv WHERE key = 'fltext_trial'").first().catch(() => null);
  if (tr) {
    let t = {}; try { t = JSON.parse(tr.value); } catch { /* ugyldig */ }
    const models = (Array.isArray(t.models) ? t.models : [DEFAULTS.model]).filter((m) => MODELS.includes(m));
    const queue = (Array.isArray(t.keys) ? t.keys : []).map(String).filter((x) => /^\d{1,9}$/.test(x)).flatMap((k) => models.map((m) => [k, m]));
    let n = 0;
    while (queue.length && clock() - start < RUN_MS && (await spent(db, 'prove-' + month)) < 2) {
      const [k, m] = queue.shift();
      const row = await db.prepare('SELECT start_id, name, lat, lon, ele, descr, details FROM fl_sites WHERE start_id = ?').bind(k).first();
      if (!row?.descr) continue;
      try {
        const r = await rewrite(env, row, m, fetcher); n++;
        await spend(db, 'prove-' + month, r.ok, r);
        await db.prepare(`INSERT INTO fl_text_trial (start_id, model, data, ok, issues, in_tok, out_tok, usd, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
          ON CONFLICT(start_id, model) DO UPDATE SET data = ?3, ok = ?4, issues = ?5, in_tok = ?6, out_tok = ?7, usd = ?8, at = ?9`)
          .bind(k, m, JSON.stringify({ text: r.data, raw: r.input }), r.ok ? 1 : 0, JSON.stringify(r.issues), r.in, r.out, r.usd, clock()).run();
      } catch (e) {
        await spend(db, 'prove-' + month, false, {});
        await db.prepare(`INSERT INTO fl_text_trial (start_id, model, ok, issues, at) VALUES (?1, ?2, 0, ?3, ?4)
          ON CONFLICT(start_id, model) DO UPDATE SET data = NULL, ok = 0, issues = ?3, at = ?4`).bind(k, m, JSON.stringify([String(e.message).slice(0, 300)]), clock()).run();
        if (e.status === 429 || e.status === 401) break;
      }
    }
    if (queue.length) await db.prepare("UPDATE app_kv SET value = ?1 WHERE key = 'fltext_trial'").bind(JSON.stringify({ models, keys: [...new Set(queue.map((x) => x[0]))] })).run();
    else await db.prepare("DELETE FROM app_kv WHERE key = 'fltext_trial'").run();
    return `${added} nye versjoner, prøve: ${n} skrevet, ${queue.length} igjen`;
  }
  const conf = await flTextConf(db);
  if (!conf.on) return `${added} nye versjoner, omskriving av`;
  const cs = conf.countries.length ? conf.countries : ['NO'];
  // Nye og endrede: siste versjon er nyere enn den som ble skrevet om
  const { results } = await db.prepare(`SELECT s.start_id, s.name, s.lat, s.lon, s.ele, s.descr, s.details, v.seen_at FROM fl_sites s
    JOIN fl_text_versions v ON v.start_id = s.start_id AND v.seen_at = (SELECT max(seen_at) FROM fl_text_versions w WHERE w.start_id = s.start_id)
    LEFT JOIN fl_texts t ON t.start_id = s.start_id
    WHERE s.country IN (${cs.map(() => '?').join(',')}) AND (t.start_id IS NULL OR t.version_at < v.seen_at)
    ORDER BY (t.start_id IS NULL), length(s.descr) DESC LIMIT ${conf.per_run}`).bind(...cs).all();
  let n = 0, ok = 0;
  for (const row of results) {
    if (clock() - start > RUN_MS || (await spent(db, month)) >= conf.max_month_usd) break;
    try {
      const r = await rewrite(env, row, conf.model, fetcher); n++; if (r.ok) ok++;
      await spend(db, month, r.ok, r);
      await db.prepare(`INSERT INTO fl_texts (start_id, version_at, data, ok, issues, model, written_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        ON CONFLICT(start_id) DO UPDATE SET version_at = ?2, data = ?3, ok = ?4, issues = ?5, model = ?6, written_at = ?7, checked_at = NULL`)
        .bind(row.start_id, row.seen_at, r.data ? JSON.stringify(r.data) : null, r.ok ? 1 : 0, JSON.stringify(r.issues), conf.model, clock()).run();
    } catch (e) { await spend(db, month, false, {}); if (e.status === 429 || e.status === 401) break; }
  }
  return `${added} nye versjoner, ${n} skrevet om (${ok} godkjent)`;
}

/** Forbruket til Status (detail.ai), som aiUsage i src/ask.js. */
export async function flTextAiUsage(db, now = Date.now()) {
  const m = monthOf(now), d = new Date(now), prev = monthOf(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  const conf = await flTextConf(db);
  const { results } = await db.prepare('SELECT month, done, failed, in_tok, out_tok FROM fltext_usage WHERE month IN (?1, ?2, ?3, ?4)')
    .bind(m, prev, 'prove-' + m, 'prove-' + prev).all().catch(() => ({ results: [] }));
  const by = {};
  for (const r of results) { const k = r.month.replace('prove-', ''); const x = by[k] ||= { id: 'fltext', month: k, model: conf.model, calls: 0, failed: 0, in_tok: 0, out_tok: 0, tokens: 0, cap: null }; x.calls += r.done || 0; x.failed += r.failed || 0; x.in_tok += r.in_tok || 0; x.out_tok += r.out_tok || 0; }
  return Object.values(by);
}

/**
 * Rutene: teksten for startstedene (alle innloggede) og originalene med historikken (bare Admin).
 * GET /sitetext/fl?start=1,2 → { text, startId, writtenAt, checkedAt, changed } for den første med godkjent tekst.
 * GET /sitetext/fl/source?start=1 → { versions: [{ seenAt, srcUpdated, descr }], text: { ok, issues, writtenAt, model } }
 */
export async function flTextRoutes(path, m, env, url, admin, { json, err }) {
  // Kvalitetssjekket: Admin har lest teksten mot originalen. Faller bort når teksten skrives om.
  if (path === '/sitetext/fl/check' && m === 'POST') {
    if (!admin) return err(403, 'Bare for Admin');
    const id = String(url.searchParams.get('start') || '');
    if (!/^\d{1,9}$/.test(id)) return err(400, 'Mangler start');
    const at = url.searchParams.get('off') === '1' ? null : Date.now();
    const r = await env.DB.prepare('UPDATE fl_texts SET checked_at = ?1 WHERE start_id = ?2 AND ok = 1').bind(at, id).run();
    return r.meta?.changes ? json({ checkedAt: at }) : err(404, 'Ingen godkjent tekst');
  }
  if (m !== 'GET' || (path !== '/sitetext/fl' && path !== '/sitetext/fl/source')) return null;
  const ids = String(url.searchParams.get('start') || '').split(',').filter((x) => /^\d{1,9}$/.test(x)).slice(0, 10);
  if (!ids.length) return err(400, 'Mangler start');
  if (path === '/sitetext/fl') {
    const { results } = await env.DB.prepare(`SELECT t.start_id, t.data, t.written_at, t.version_at, t.checked_at, (SELECT max(seen_at) FROM fl_text_versions v WHERE v.start_id = t.start_id) AS latest
      FROM fl_texts t WHERE t.ok = 1 AND t.data IS NOT NULL AND t.start_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all().catch(() => ({ results: [] }));
    const r = ids.map((id) => results.find((x) => x.start_id === id)).find(Boolean);
    if (!r) return json({ text: null }, 200, { 'Cache-Control': 'private, max-age=300' });
    return json({ text: JSON.parse(r.data), startId: r.start_id, writtenAt: r.written_at, checkedAt: r.checked_at || null, changed: (r.latest || 0) > r.version_at }, 200, { 'Cache-Control': 'private, max-age=300' });
  }
  if (!admin) return err(403, 'Bare for Admin');
  const id = ids[0];
  const [{ results: versions }, t] = await Promise.all([
    env.DB.prepare('SELECT seen_at, src_updated, descr FROM fl_text_versions WHERE start_id = ? ORDER BY seen_at DESC LIMIT 20').bind(id).all().catch(() => ({ results: [] })),
    env.DB.prepare('SELECT ok, issues, written_at, version_at, model, checked_at FROM fl_texts WHERE start_id = ?').bind(id).first().catch(() => null)]);
  return json({ startId: id, versions: versions.map((v) => ({ seenAt: v.seen_at, srcUpdated: v.src_updated, descr: v.descr })),
    text: t ? { ok: !!t.ok, issues: JSON.parse(t.issues || '[]'), writtenAt: t.written_at, versionAt: t.version_at, model: t.model, checkedAt: t.checked_at || null } : null }, 200, { 'Cache-Control': 'private, no-store' });
}
