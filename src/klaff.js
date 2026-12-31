// Sammendraget per startsted og dag fra klubbturene til værtjenesten, som fasit for «dager som kan klaffe»
// (beslutning 0030, og 0014 i wx). Eieren sa ja til det 25.12.2026.
//
// - Bare tall per startsted og dag: antall piloter, lengste tur (km) og høyeste termikktopp fra sporanalysen (moh.).
//   Ingen navn, pilot-id, tur-id, tider eller spor. Startstedet sendes med navn, posisjon og høyde fra registeret.
// - Sendes én gang i døgnet over service binding (WxApi.importFlyDays), aldri i /api/v1 eller /api/mcp.
// - Stedene i KLAFF_SITES (start_id hos kilden): Kråbøl først, så de lokale i nord og de mest brukte med termikk.
//   Hvert sted henter historikk i værtjenesten i omtrent to døgn, så de legges til noen få om gangen.

export const KLAFF_SITES = ['359', '235', '1687', '4', '32', '132', '3144'];
export const FROM = '2020-01-01';

// Eierne står med i vilkåret, så oppslaget går i indeksen (owner, start_id, date). Uten dem leste hvert sted alle de
// 770 000 klubbturene, sju steder etter hverandre hver time, og klubbdatabasen ble overbelastet like etter (31.12.2026).
const SQL = `SELECT f.date AS date, COUNT(DISTINCT f.pilot_id) AS pilots, MAX(f.km) AS km,
    MAX((SELECT MAX(json_extract(j.value, '$[4]')) FROM json_each(t.data, '$.th') j)) AS top_m
  FROM ext_flights f LEFT JOIN ext_track_stats t ON t.owner = f.owner AND t.id = f.id
  WHERE f.owner IN (SELECT owner FROM ext_sync) AND f.start_id = ?1 AND f.date >= ?2 AND f.date NOT LIKE '%-00%' AND f.copy_of IS NULL
  GROUP BY f.date ORDER BY f.date`;

/** Sammendraget for ett startsted, eller null når det mangler posisjon i registeret (fl_sites i hoveddatabasen). */
export async function siteSummary(db, ext, startId) {
  const s = await db.prepare('SELECT start_id, COALESCE(disp, name) AS name, lat, lon, ele FROM fl_sites WHERE start_id = ?1 AND lat IS NOT NULL AND lon IS NOT NULL LIMIT 1').bind(startId).first();
  if (!s) return null;
  const { results } = await ext.prepare(SQL).bind(startId, FROM).all();
  return {
    id: String(s.start_id), name: s.name || null, lat: s.lat, lon: s.lon, takeoff_m: Number.isFinite(s.ele) ? s.ele : null,
    days: results.map((r) => ({ date: r.date, pilots: r.pilots, km: r.km == null ? null : Math.round(r.km * 10) / 10, top_m: r.top_m == null ? null : Math.round(r.top_m) })),
  };
}

/** Den faste jobben: én gang i døgnet (UTC). Mangler metoden hos værtjenesten ennå, venter den uten å feile. */
export async function klaffJob(env, ext, { now = Date.now(), sites = KLAFF_SITES } = {}) {
  if (!env.WX || !ext) return 'værtjenesten mangler';
  const day = new Date(now).toISOString().slice(0, 10);
  const done = await env.DB.prepare("SELECT value FROM app_kv WHERE key = 'klaff:day'").first();
  if (done?.value === day) return 'allerede sendt i dag';
  const out = [];
  for (const id of sites) { const s = await siteSummary(env.DB, ext, id); if (s) out.push(s); }
  if (!out.length) return 'ingen steder med posisjon';
  let r;
  try { r = await env.WX.importFlyDays(out); } catch (e) {
    if (/does not implement|not implement/i.test(String(e?.message))) return 'venter på værtjenesten';
    throw e;
  }
  await env.DB.prepare("INSERT INTO app_kv (key, value) VALUES ('klaff:day', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(day).run();
  return `${r?.sites ?? out.length} steder og ${r?.days ?? 0} dager sendt`;
}

// ---------- Fasit for «Kan det passe nå?» (wx beslutning 0020) ----------
// Antall piloter per flysted og dag de siste FIT_DAYS dagene, for flystedene med startsted hos kilden (site_texts
// startIds). Bare tallet per sted og dag: ingen navn, pilot-id, tur-id, tider eller spor. Én gang i døgnet.

export const FIT_DAYS = 30;
const FIT_SQL = (n) => `SELECT f.date AS date, COUNT(DISTINCT f.pilot_id) AS pilots FROM ext_flights f
  WHERE f.owner IN (SELECT owner FROM ext_sync) AND f.start_id IN (${Array.from({ length: n }, (_, i) => '?' + (i + 2)).join(',')})
    AND f.date >= ?1 AND f.date NOT LIKE '%-00%' AND f.copy_of IS NULL
  GROUP BY f.date ORDER BY f.date`;

/** Dagene for flystedene: [{ takeoff, days: [{ date, pilots }] }]. Bruker indeksen på (owner, start_id, date). */
export async function fitDays(db, ext, { now = Date.now() } = {}) {
  const from = new Date(now - FIT_DAYS * 864e5).toISOString().slice(0, 10);
  const { results } = await db.prepare('SELECT site, data FROM site_texts WHERE data IS NOT NULL').all();
  const out = [];
  for (const r of results) {
    let ids = [];
    try { ids = (JSON.parse(r.data).startIds || []).map(String).filter((x) => /^\d{1,9}$/.test(x)).slice(0, 10); } catch { /* ugyldig */ }
    if (!ids.length || !/^[a-z0-9-]{1,64}$/.test(r.site)) continue;
    const { results: d } = await ext.prepare(FIT_SQL(ids.length)).bind(from, ...ids).all();
    out.push({ takeoff: r.site, days: d.map((x) => ({ date: x.date, pilots: x.pilots })) });
  }
  return out;
}

/** Den faste jobben: én gang i døgnet (UTC). Mangler metoden hos værtjenesten ennå, venter den uten å feile. */
export async function fitDaysJob(env, ext, { now = Date.now() } = {}) {
  if (!env.WX || !ext) return 'værtjenesten mangler';
  const day = new Date(now).toISOString().slice(0, 10);
  const done = await env.DB.prepare("SELECT value FROM app_kv WHERE key = 'fitdays:day'").first();
  if (done?.value === day) return 'allerede sendt i dag';
  const list = await fitDays(env.DB, ext, { now });
  if (!list.length) return 'ingen flysteder med startsted';
  let r;
  try { r = await env.WX.importFitDays(list); } catch (e) {
    if (/does not implement|not implement/i.test(String(e?.message))) return 'venter på værtjenesten';
    throw e;
  }
  await env.DB.prepare("INSERT INTO app_kv (key, value) VALUES ('fitdays:day', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(day).run();
  return `${r?.sites ?? list.length} steder og ${r?.days ?? 0} dager sendt`;
}
