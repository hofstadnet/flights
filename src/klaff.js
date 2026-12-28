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

const SQL = `SELECT f.date AS date, COUNT(DISTINCT f.pilot_id) AS pilots, MAX(f.km) AS km,
    MAX((SELECT MAX(json_extract(j.value, '$[4]')) FROM json_each(t.data, '$.th') j)) AS top_m
  FROM ext_flights f LEFT JOIN ext_track_stats t ON t.owner = f.owner AND t.id = f.id
  WHERE f.start_id = ?1 AND f.date >= ?2 AND f.date NOT LIKE '%-00%' AND f.copy_of IS NULL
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
