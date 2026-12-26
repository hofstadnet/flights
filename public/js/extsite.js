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
      return `<tr><td class="r">${i + 1}</td><td>${d ? `${num(d.m >= 1000 ? d.m / 1000 : d.m, d.m >= 1000 ? 1 : 0)} ${d.m >= 1000 ? 'km' : 'm'} ${esc(d.dir)}` : '–'}</td>
        <td class="r">${num(x.n)}</td><td class="r">${num(x.climb, 1)} m/s</td><td class="r">${x.top != null ? num(x.top) + ' m' : '–'}</td></tr>`;
    }).join('');
    return `<section class="card" id="xsite"><h2>Fra klubbsporene <span class="muted">(${num(s.n)} spor)</span></h2>
      <div class="kpis">
        <div class="kpi"><div class="kpi-l">Flytid, median</div><div class="kpi-v">${fmtDur(s.sec)}</div><div class="kpi-s">${s.maxSec ? 'lengste ' + fmtDur(s.maxSec) : ''}</div></div>
        <div class="kpi"><div class="kpi-l">Startretning</div><div class="kpi-v">${t ? esc(t.dir) : '–'}</div><div class="kpi-s">${t ? `${num(t.share * 100)} % av ${num(t.n)} starter` : ''}</div></div>
        <div class="kpi"><div class="kpi-l">Termikksteder</div><div class="kpi-v">${num((s.th || []).length)}</div><div class="kpi-s">med minst to turer</div></div>
      </div>
      <div class="grid2">${rose(s.dirs || [], 'Startretning')}${rose(s.wind || [], 'Vind i lufta')}</div>
      ${rows ? `<div class="hscroll"><table class="tbl small"><caption class="muted small">De vanligste termikkstedene, fra avgangen</caption>
        <thead><tr><th class="r">#</th><th>Hvor</th><th class="r">Turer</th><th class="r">Stig</th><th class="r">Topp</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
      <p class="muted small">Regnet ut fra de analyserte sporene til klubbpilotene fra startstedene hos kilden som hører til flystedet${s.limit ? `, de siste ${num(s.limit)}` : ''}.
        Startretningen er kursen like etter avgang, og vinden er anslått fra avdriften i termikken.</p></section>`;
  }

  /**
   * Henter tallene og setter inn kortet etter `after`. map: kartet på siden, der termikkstedene vises. alive(): om
   * siden fortsatt er åpen.
   */
  async function show(after, startIds, { map = null, alive = () => true } = {}) {
    if (!after || !startIds.length) return;
    let s;
    try { s = await root.Store.ext.siteTrackStats(startIds.slice(0, 20)); } catch { return; }
    const out = html(s);
    if (!out || !alive()) return;
    after.insertAdjacentHTML('afterend', out);
    if (map && root.L) {
      for (const x of s.th || []) {
        root.L.circleMarker([x.lat, x.lon], { radius: 4 + Math.min(8, x.n), color: '#B3541E', weight: 1.5, fillColor: '#F2A23A', fillOpacity: 0.6 })
          .bindTooltip(`Termikk: ${num(x.n)} turer, ${num(x.climb, 1)} m/s`).addTo(map);
      }
    }
  }

  root.ExtSite = { html, rose, top, from, show };
})(typeof window !== 'undefined' ? window : globalThis);
