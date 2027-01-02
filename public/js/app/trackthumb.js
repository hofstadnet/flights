// Flylogg: sporet forenklet til et lite kart og en høydeprofil.
// Del av appen (js/app.js), som modul. Brukes av turkortene (js/app/tripcards.js). Forhåndsvisningen (js/app/preview.js)
// har sin egen kopi av hentingen med samme forenkling; den kan ta denne i bruk senere.
// Sporet hentes først når noe skal vises, forenkles til rundt 400 punkter og huskes for de siste turene i side-økten.
import './ready.js';
import { num } from './base.js';

const NS = 'http://www.w3.org/2000/svg';
const MAX_PTS = 400, KEEP = 200;
const pointsCache = new Map(); // id → [{ lat, lon, alt }] eller null (uten spor)

/** Punktene for turen, eller null uten spor. tr er sporet når det alt er hentet (klubbturer). */
async function loadPoints(f, tr) {
  if (pointsCache.has(f.id)) return pointsCache.get(f.id);
  let pts = null;
  if (f.track) {
    if (!tr) tr = await Store.getTrack(f.id);
    if (tr) {
      const all = Parsers.parse(tr.name, tr.text).points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      const step = Math.max(1, Math.ceil(all.length / MAX_PTS));
      pts = all.filter((_, i) => i % step === 0 || i === all.length - 1).map((p) => ({ lat: p.lat, lon: p.lon, alt: p.gps ?? p.baro }));
      if (pts.length < 2) pts = null;
    }
  }
  pointsCache.set(f.id, pts);
  if (pointsCache.size > KEEP) pointsCache.delete(pointsCache.keys().next().value);
  return pts;
}
const cachedPoints = (id) => (pointsCache.has(id) ? pointsCache.get(id) : undefined);

/** Høydeprofilen som SVG, laget med DOM (ingen HTML fra tekst, ingen style-attributter). null med for få høyder. */
function profileSvg(pts, { w = 276, h = 44, cls = 'tprev-svg', stretch = false } = {}) {
  const alts = pts.map((p) => p.alt).filter(Number.isFinite);
  if (alts.length < 2) return null;
  const lo = Math.min(...alts), hi = Math.max(...alts), span = Math.max(50, hi - lo);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('class', cls); svg.setAttribute('role', 'img');
  if (stretch) svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-label', `Høydeprofil, fra ${num(lo)} til ${num(hi)} moh`);
  const xy = alts.map((a, i) => `${((i / (alts.length - 1)) * w).toFixed(1)},${(h - 2 - ((a - lo) / span) * (h - 6)).toFixed(1)}`);
  const area = document.createElementNS(NS, 'polygon'); area.setAttribute('points', `0,${h} ${xy.join(' ')} ${w},${h}`); area.setAttribute('class', 'a');
  const line = document.createElementNS(NS, 'polyline'); line.setAttribute('points', xy.join(' ')); line.setAttribute('class', 'l');
  svg.append(area, line);
  return svg;
}

/** Sporet på kartet: linja, start grønn og landing rød. layer er en L.layerGroup som tømmes først. */
function drawTrack(map, layer, pts, pad = 14) {
  layer.clearLayers();
  const ll = pts.map((p) => [p.lat, p.lon]);
  L.polyline(ll, { color: '#F28B3D', weight: 3, opacity: 0.95, interactive: false }).addTo(layer);
  L.circleMarker(ll[0], { radius: 4, color: '#12354A', weight: 1.5, fillColor: '#4cc38a', fillOpacity: 1, interactive: false }).addTo(layer);
  L.circleMarker(ll[ll.length - 1], { radius: 4, color: '#12354A', weight: 1.5, fillColor: '#e8364f', fillOpacity: 1, interactive: false }).addTo(layer);
  map.invalidateSize(false);
  map.fitBounds(L.latLngBounds(ll), { padding: [pad, pad], maxZoom: 15, animate: false });
}

/** Et kart uten knapper og uten å kunne dras, til forhåndsvisning. */
const STILL_MAP = { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, attributionControl: true, zoomSnap: 0.25, fadeAnimation: false, zoomAnimation: false };

export { loadPoints, cachedPoints, profileSvg, drawTrack, STILL_MAP };
