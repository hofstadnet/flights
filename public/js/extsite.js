// Startretning, vind, flytid og termikk fra klubbsporene på flystedsiden (GET /api/ext/track-stats/site, src/extstats.js).
// Tallene kommer fra analysen av sporene (js/extstats.js), for startstedene hos kilden som er koblet til flystedet.
// Egen fil, så den kan testes uten resten av appen (tests/unit/extsite.test.mjs). Bare tall og posisjoner, ingen navn.
(function (root) {
  'use strict';
  const { esc, num, fmtDur } = root.Format;
  const DIRS = ['N', 'NNØ', 'NØ', 'ØNØ', 'Ø', 'ØSØ', 'SØ', 'SSØ', 'S', 'SSV', 'SV', 'VSV', 'V', 'VNV', 'NV', 'NNV'];
  const rad = (d) => ((d - 90) * Math.PI) / 180;

  /** Retningen som flest har, med andelen, eller null. */
  function top(counts) {
    const n = counts.reduce((a, b) => a + b, 0);
    if (!n) return null;
    const i = counts.indexOf(Math.max(...counts));
    return { dir: DIRS[i], share: counts[i] / n, n };
  }

  /** Rose i 16 sektorer som SVG. Lengden er kvadratroten av andelen, så arealet følger antallet. */
  function rose(counts, label) {
    const max = Math.max(...counts), n = counts.reduce((a, b) => a + b, 0), R = 60, c = 70;
    const t = top(counts);
    const desc = t ? `${label}: flest fra ${t.dir} (${num(t.share * 100)} % av ${num(n)})` : `${label}: ingen data`;
    const wedges = !max ? '' : counts.map((k, i) => {
      if (!k) return '';
      const r = R * Math.sqrt(k / max), a0 = rad(i * 22.5 - 10), a1 = rad(i * 22.5 + 10);
      const p = (a) => `${(c + r * Math.cos(a)).toFixed(1)} ${(c + r * Math.sin(a)).toFixed(1)}`;
      return `<path d="M${c} ${c} L${p(a0)} A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${p(a1)} Z" fill="currentColor" fill-opacity="0.75"></path>`;
    }).join('');
    const ring = [0.5, 1].map((f) => `<circle cx="${c}" cy="${c}" r="${R * f}" fill="none" stroke="currentColor" stroke-opacity="0.2"></circle>`).join('');
    const marks = [['N', c, 8], ['Ø', 136, c + 4], ['S', c, 138], ['V', 4, c + 4]].map(([s, x, y]) => `<text x="${x}" y="${y}" font-size="10" text-anchor="${s === 'Ø' ? 'end' : s === 'V' ? 'start' : 'middle'}" fill="currentColor">${s}</text>`).join('');
    return `<figure class="rose"><svg viewBox="0 0 140 140" width="140" height="140" role="img" aria-label="${esc(desc)}"><title>${esc(desc)}</title>${ring}${wedges}${marks}</svg>
      <figcaption class="muted small">${esc(label)}${t ? `: mest ${esc(t.dir)}` : ''}</figcaption></figure>`;
  }

  /** Avstand i meter og retning fra a til b ([lat, lon]). */
  function from(a, b) {
    const y = (b[0] - a[0]) * 111320, x = (b[1] - a[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180);
    const deg = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
    return { m: Math.hypot(x, y), dir: DIRS[Math.round(deg / 22.5) % 16] };
  }

  /** Kortet for svaret fra serveren, eller '' når ingen spor er analysert. */
  function html(s) {
    if (!s || !s.n) return '';
    const t = top(s.dirs || []);
    const th = (s.th || []).slice(0, 8);
    const rows = th.map((x, i) => {
      const d = s.to ? from(s.to, [x.lat, x.lon]) : null;
      return `<tr><td class="r"><span class="xs-n">${i + 1}</span></td><td>${d ? `${num(d.m >= 1000 ? d.m / 1000 : d.m, d.m >= 1000 ? 1 : 0)} ${d.m >= 1000 ? 'km' : 'm'} ${esc(d.dir)}` : '–'}</td>
        <td class="r">${num(x.n)}</td><td class="r">${num(x.climb, 1)} m/s</td><td class="r">${x.top != null ? num(x.top) + ' m' : '–'}</td></tr>`;
    }).join('');
    // Tallene på én linje, rosene ved siden av hverandre, og termikkstedene i en smal tabell ved siden av et kart med de
    // samme numrene (kartet lages av siden, js/app/search.js)
    return `<section class="card" id="xsite"><h2>Fra klubbsporene <span class="muted">(${num(s.n)} spor)</span></h2>
      <div class="xs-facts">
        <div><span class="kpi-l">Flytid, median</span><strong>${fmtDur(s.sec)}</strong><span class="muted small">${s.maxSec ? 'lengste ' + fmtDur(s.maxSec) : ''}</span></div>
        <div><span class="kpi-l">Startretning</span><strong>${t ? esc(t.dir) : '–'}</strong><span class="muted small">${t ? `${num(t.share * 100)} % av ${num(t.n)} starter` : ''}</span></div>
        <div><span class="kpi-l">Termikksteder</span><strong>${num((s.th || []).length)}</strong><span class="muted small">med minst to turer</span></div>
      </div>
      <div class="xs-grid${rows ? '' : ' xs-one'}">
        <div class="xs-left"><div class="xs-roses">${rose(s.dirs || [], 'Startretning')}${rose(s.wind || [], 'Vind i lufta')}</div>
        ${rows ? `<table class="tbl small xs-tbl"><caption class="muted small">De vanligste termikkstedene, fra avgangen</caption>
          <thead><tr><th class="r">#</th><th>Hvor</th><th class="r">Turer</th><th class="r">Stig</th><th class="r">Topp</th></tr></thead><tbody>${rows}</tbody></table>` : ''}</div>
        ${rows ? '<div class="xs-mapbox"><div id="xsmap" class="xs-map" role="img" aria-label="Termikkstedene på kart, med samme numre som tabellen"></div></div>' : ''}
      </div>
      <p class="muted small">Regnet ut fra de analyserte sporene til klubbpilotene fra startstedene hos kilden som hører til flystedet${s.limit ? `, de siste ${num(s.limit)}` : ''}.
        Startretningen er kursen like etter avgang, og vinden er anslått fra avdriften i termikken.</p></section>`;
  }

  /**
   * Henter tallene og setter inn kortet etter `after`. map: et kart der termikkstedene vises med numrene fra tabellen.
   * alive(): om siden fortsatt er åpen. Gir tallene tilbake (eller null), så siden kan bruke dem andre steder.
   */
  async function show(after, startIds, { map = null, alive = () => true, year = '' } = {}) {
    if (!after || !startIds.length) return null;
    let s;
    try { s = await root.Store.ext.siteTrackStats(startIds.slice(0, 20), year); } catch { return null; }
    const out = html(s);
    if (!out || !alive()) return null;
    after.insertAdjacentHTML('afterend', out);
    if (typeof map === 'function') map = map();
    if (map && root.L) {
      (s.th || []).slice(0, 8).forEach((x, i) => {
        root.L.circleMarker([x.lat, x.lon], { radius: 5 + Math.min(8, x.n / 2), color: '#B3541E', weight: 1.5, fillColor: '#F2A23A', fillOpacity: 0.7 })
          .bindTooltip(String(i + 1), { permanent: true, direction: 'center', className: 'xs-maplabel' })
          .bindPopup(`Termikk ${i + 1}: ${num(x.n)} turer, ${num(x.climb, 1)} m/s${x.top != null ? ', topp ' + num(x.top) + ' m' : ''}`).addTo(map);
      });
      if (s.to) root.L.circleMarker([s.to[0], s.to[1]], { radius: 7, color: '#12354A', weight: 2, fillColor: '#C8F238', fillOpacity: 1 }).bindTooltip('Avgang').addTo(map);
      const pts = (s.th || []).slice(0, 8).map((x) => [x.lat, x.lon]).concat(s.to ? [[s.to[0], s.to[1]]] : []);
      if (pts.length) { map.xsBounds = root.L.latLngBounds(pts); map.fitBounds(map.xsBounds, { padding: [30, 30], maxZoom: 14 }); }
    }
    return s;
  }

  root.ExtSite = { html, rose, top, from, show };
})(typeof window !== 'undefined' ? window : globalThis);
