// Retningene det kan startes i, per startsted, til Flyvær i Været (FlightsAccess.launchSectors). Retningene kommer fra
// teksten om startstedene som Flylogg alt har lagret (site_texts, src/sitetext.js), så ingenting hentes på nytt.
// Svaret har bare stedet, hovedstarten og sektorene: ingen tekst, ingen turer og ingenting om piloter.

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const QUALITY = { p: 2, m: 1, n: 0 };

/**
 * Sektorene for ett sted ut fra startene: hver retning er 45° rundt midten, beste kvalitet av startene som har den.
 * p (god) gir «good», m (mulig) «marginal», n og starter som ikke er egnet tas ikke med. Naboretninger med samme
 * kvalitet slås sammen. Gir [{ from, to, quality }] i grader, eller [] når ingen start er egnet.
 */
export function sectorsOf(launches) {
  const best = new Array(8).fill(0);
  for (const l of Array.isArray(launches) ? launches : []) {
    if (!l || l.ok === false || !Array.isArray(l.dirs)) continue;
    const q = typeof l.q === 'string' && l.q.length === l.dirs.length ? l.q : null;
    l.dirs.forEach((d, i) => {
      const k = DIRS.indexOf(d);
      if (k < 0) return;
      const v = q ? (QUALITY[q[i]] ?? 0) : 2;
      best[k] = Math.max(best[k], v);
    });
  }
  if (!best.some(Boolean)) return [];
  // Start der kvaliteten skifter, så en sektor ikke deles over nord
  let s = best.findIndex((v, i) => v !== best[(i + 7) % 8]);
  if (s < 0) return [{ from: 0, to: 359, quality: best[0] === 2 ? 'good' : 'marginal' }];
  const out = [];
  for (let n = 0; n < 8;) {
    const k = (s + n) % 8, v = best[k];
    let len = 1;
    while (n + len < 8 && best[(s + n + len) % 8] === v) len++;
    if (v) out.push({ from: (k * 45 - 22.5 + 360) % 360, to: ((k + len - 1) * 45 + 22.5) % 360, quality: v === 2 ? 'good' : 'marginal' });
    n += len;
  }
  return out;
}

/** Hovedstarten per sted fra registeret (samme valg som launchesNear i src/sitewx.js). */
function mainLaunches(sites) {
  const main = new Map();
  for (const x of Array.isArray(sites) ? sites : []) {
    if (x?.kind !== 'launch' || !ID.test(String(x.site)) || num(x.lat) == null || num(x.lon) == null) continue;
    if (!main.has(x.site) || (x.main && !main.get(x.site).main)) main.set(x.site, x);
  }
  return main;
}

/** Startstedene med sektorer: [{ id, name, lat, lon, elevation_m, sectors }]. */
export async function launchSectors(db, sites) {
  const main = mainLaunches(sites);
  if (!main.size) return [];
  const { results } = await db.prepare('SELECT site, data FROM site_texts WHERE data IS NOT NULL').all();
  const out = [];
  for (const r of results || []) {
    const x = main.get(r.site);
    if (!x) continue;
    let d = null;
    try { d = JSON.parse(r.data); } catch { continue; }
    const sectors = sectorsOf(d?.points?.launches?.length ? d.points.launches : d?.start?.launches);
    if (!sectors.length) continue;
    out.push({ id: String(r.site), name: String(x.siteName || x.name || r.site).slice(0, 80), lat: x.lat, lon: x.lon, elevation_m: num(x.ele), sectors });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}
