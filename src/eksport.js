// «Last ned alt ditt» i Konto: Flylogg leverer sine egne data, og Konto-siden samler dem med de andre delene i én ZIP i
// nettleseren (kontrakten «eksport» i hofstadnet/app, docs/produkt.md). Svaret er en liste over filer: små filer står
// i svaret (turene som JSON og CSV, utstyr, egne startsteder, innstillinger og profil), og sporene og profilbildet hentes
// ett og ett fra en egen adresse, så Workeren aldri har alle sporene i minnet samtidig.
//
// Bare brukerens egne data er med: egne turer (ikke andres, heller ikke de som er delt med klubben), egne innstillinger
// og egen profil. Ingen tokener, økter, e-post eller koblingsnøkler. Koblinger til appen og kilden står bare som ID-er
// på turene, som i eksporten under Innstillinger i Flylogg.

import { trackKey } from './trackkey.js';

const HEADERS = { 'Cache-Control': 'private, no-store' };
// Innstillingene som er brukerens egne (KV_KEYS i worker.js) og profilen
const KV = ['wings', 'sites', 'prefs', 'gear', 'siteRegions', 'tasks', 'profile'];
export const MAX_FILES = 20000;

const parse = (v) => { try { return JSON.parse(v); } catch { return null; } };
const list = (v) => (Array.isArray(v) ? v : Array.isArray(v?.list) ? v.list : []);
const csvCell = (v) => { const t = v == null ? '' : String(v); return /[",;\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
// Filnavn som virker i alle systemer: ingen skråstrek, kolon og lignende, og ikke for lange
const safe = (s) => String(s || '').replace(/[\u0000-\u001f\\/:*?"<>|]/g, '_').replace(/\.{2,}/g, '_').replace(/^\./, '_').slice(0, 100);

/** Turene som tabell (semikolon, UTF-8 med BOM, åpnes rett i Excel). Samme kolonner som eksporten i Flylogg. */
export function flightsCsv(flights, wings = [], sites = []) {
  const wingName = (id) => (wings.find((w) => w.id === id) || {}).name || '';
  const siteName = (id) => (sites.find((s) => s.site === id) || {}).name || '';
  const cols = [['dato', (f) => f.date], ['start', (f) => (f.start ? new Date(f.start).toISOString() : '')], ['gren', (f) => f.category],
    ['vinge', (f) => wingName(f.wingId) || f.gliderInFile || ''], ['startsted', (f) => (f.siteId && siteName(f.siteId)) || f.launchName || ''],
    ['landing', (f) => f.landingName], ['flytid_s', (f) => f.duration], ['starter', (f) => f.starts || 1], ['maks_hoyde_m', (f) => f.stats?.maxAlt],
    ['strekning_km', (f) => (f.stats?.trackLength != null ? (f.stats.trackLength / 1000).toFixed(2) : '')], ['xc_km', (f) => f.stats?.score?.km?.toFixed?.(2) ?? ''],
    ['glidetall_luft', (f) => f.stats?.glide?.air ?? ''], ['synlighet', (f) => f.visibility], ['spor', (f) => (f.track ? 'ja' : 'nei')],
    ['kilde_id', (f) => f.extRef?.tripId || ''], ['app_id', (f) => f.appRef?.id || ''], ['notater', (f) => f.notes || '']];
  return '\uFEFF' + [cols.map(([h]) => h).join(';'), ...flights.map((f) => cols.map(([, g]) => csvCell(g(f))).join(';'))].join('\r\n');
}

const README = [
  'Flylogg: turene dine, sporene, utstyret, egne startsteder og innstillingene.',
  '',
  'flylogg.json  Alt Flylogg har om deg (JSON): turene med alle feltene, vingene og utstyret, egne startsteder, innstillinger og profilen.',
  '              Hver tur har trackFile med navnet på sporfila under spor/, eller null.',
  'turer.csv     Turene som tabell (semikolon, UTF-8). Åpnes i Excel, Numbers og LibreOffice.',
  'spor/         Sporfilene slik du lastet dem opp (IGC, GPX eller KML). De kan leses av de fleste flyloggene og XContest.',
  'profilbilde   Profilbildet, hvis du har et.',
  '',
  'Andres turer er ikke med, heller ikke turer som andre har delt med klubben. Koblinger til andre tjenester står bare som ID-er.',
].join('\r\n');

/** Lista over filene til Konto. me er brukeren i Flylogg. */
export async function exportManifest(env, me, now = Date.now()) {
  const kvRows = (await env.DB.prepare(`SELECT key, value FROM kv WHERE user_id = ?1 AND key IN (${KV.map((_, i) => `?${i + 2}`).join(',')})`).bind(me.id, ...KV).all()).results;
  const kv = {};
  for (const r of kvRows) { const v = parse(r.value); if (v != null) kv[r.key] = v; }
  const { results } = await env.DB.prepare('SELECT id, date, visibility, data FROM flights WHERE owner = ?1 ORDER BY date, id').bind(me.id).all();
  const flights = [], files = [], used = new Set();
  for (const r of results) {
    const f = parse(r.data);
    if (!f) continue;
    delete f.own; delete f.sharedBy; delete f.rev;
    let trackFile = null;
    if (f.track && files.length < MAX_FILES) {
      const ext = (/\.(igc|gpx|kml)$/i.exec(f.track.file || '') || [])[0] || (f.track.format ? '.' + String(f.track.format).toLowerCase().replace(/[^a-z]/g, '') : '');
      const base = safe(String(f.track.file || r.id).replace(/\.(igc|gpx|kml)$/i, ''));
      let name = `spor/${safe(r.date || 'uten-dato')}_${base}${ext}`;
      if (used.has(name.toLowerCase())) name = `spor/${safe(r.date || 'uten-dato')}_${base}_${r.id}${ext}`;
      used.add(name.toLowerCase());
      files.push({ path: name, href: `api/produkt/v1/eksport/spor/${encodeURIComponent(r.id)}` });
      trackFile = name;
    }
    flights.push({ ...f, id: r.id, date: r.date, visibility: r.visibility, trackFile });
  }
  const profile = kv.profile || {};
  if (profile.avatar) files.push({ path: 'profilbilde.jpg', href: 'api/produkt/v1/eksport/profilbilde' });
  const data = {
    format: 'flylogg-eksport', version: 1, exported: new Date(now).toISOString(),
    user: { id: me.id, name: me.name || null, fullName: me.full_name || me.fullName || null, club: me.club || null },
    flights, wings: list(kv.wings), sites: list(kv.sites), gear: kv.gear ?? null, prefs: kv.prefs ?? null,
    siteRegions: kv.siteRegions ?? null, tasks: kv.tasks ?? null, profile: { ...profile, avatar: profile.avatar ? 'profilbilde.jpg' : null },
  };
  return {
    v: 1, part: 'flylogg', name: 'Flylogg', readme: README,
    files: [
      { path: 'flylogg.json', json: data },
      { path: 'turer.csv', text: flightsCsv(flights, data.wings, data.sites) },
      ...files,
    ],
  };
}

/** /produkt/v1/eksport og filene under. null når stien ikke hører hit. */
export async function exportRoutes(path, m, env, me, h) {
  if (!/^\/produkt\/v1\/eksport(\/|$)/.test(path)) return null;
  if (m !== 'GET') return h.err(405, 'Bare lesing');
  if (!me) return h.json({ v: 1, part: 'flylogg', name: 'Flylogg', files: [] }, 200, HEADERS);
  if (path === '/produkt/v1/eksport') return h.json(await exportManifest(env, me), 200, HEADERS);
  const file = (obj, name) => new Response(obj.body, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"`, 'X-Content-Type-Options': 'nosniff', ...HEADERS } });
  if (path === '/produkt/v1/eksport/profilbilde') {
    const obj = await env.TRACKS.get('img/u/' + me.id);
    return obj ? file(obj, 'profilbilde.jpg') : h.err(404, 'Fant ikke');
  }
  const r = /^\/produkt\/v1\/eksport\/spor\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (!r) return h.err(404, 'Fant ikke');
  // Bare egne turer. Samme svar for «finnes ikke» og «ikke din»
  const row = await env.DB.prepare("SELECT owner, json_extract(data, '$.track.v') AS tv FROM flights WHERE id = ?1").bind(r[1]).first();
  if (!row || row.owner !== me.id) return h.err(404, 'Fant ikke sporet');
  const obj = await env.TRACKS.get(trackKey(r[1], row.tv));
  if (!obj || (obj.customMetadata?.owner && obj.customMetadata.owner !== me.id)) return h.err(404, 'Fant ikke sporet');
  return file(obj, safe(r[1]));
}
