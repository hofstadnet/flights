// Grafer over tid (høyde, stig, fart, avstand) med felles markør, og enkle søylediagram.
(function () {
  'use strict';
  const C = (v) => (window.Theme ? Theme.css(v) : '') || '#8596A2';
  const PHASE_COLORS = { termikk: '#F28B3D', soaring: '#7BB33A', glid: '#73AABD', 'forsøk': '#B9C3C2' };

  // Stig og synk i tydelige trinn, så løftet skiller seg ut: synk blå, null lys grå, stig grønn → gul → oransje → rød → lilla.
  // Samme skala på kartet og i 3D. Ligger her, så kartet kan tegnes uten 3D-koden.
  const VARIO_STOPS = [[-3, '#1d4fd8'], [-1.5, '#5b8def'], [-0.5, '#c9d6e8'], [0.3, '#e9ecef'], [0.8, '#57c26a'], [1.5, '#f2d024'], [2.5, '#f28a1d'], [3.5, '#e0321c'], [5, '#a3179e']];
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  function varioColor(v) {
    if (v == null) return '#cccccc';
    if (v <= VARIO_STOPS[0][0]) return VARIO_STOPS[0][1];
    for (let i = 1; i < VARIO_STOPS.length; i++) {
      const [v1, c1] = VARIO_STOPS[i], [v0, c0] = VARIO_STOPS[i - 1];
      if (v > v1) continue;
      const a = rgb(c0), b = rgb(c1), k = (v - v0) / (v1 - v0);
      return '#' + a.map((x, j) => Math.round(x + (b[j] - x) * k).toString(16).padStart(2, '0')).join('');
    }
    return VARIO_STOPS[VARIO_STOPS.length - 1][1];
  }

  /**
   * Tegner ett eller flere paneler over hverandre i samme lerret.
   * panel: { key, label, height, series: [{ get(p,i) | at(t), color, width, fill, dash }], zero, unit, phases, ground, minZero }
   * En serie med at(t) tegnes etter klokka fra start til tEnd(), også etter at turen har landet.
   * tEnd(): klokka aksen skal gå til, når andre piloter er i lufta etter landingen. onHover(i, t) får da t etter landingen.
   * fmtT(ms): teksten under tidsaksen. Standard er klokka; sammenligningen av turer viser tid siden avgang.
   */
  function panels(canvas, an, defs, { onHover, tEnd, fmtT } = {}) {
    const pts = an.points, a = an.takeoffIdx, b = an.landingIdx;
    const ctx = canvas.getContext('2d');
    const pad = { l: 50, r: 12 };
    let cursor = a, cursorT = null, ground = null;
    const t0 = an.hasTime ? pts[a].t : a, t1 = an.hasTime ? pts[b].t : b;
    const tMax = () => (an.hasTime && tEnd ? Math.max(t1, tEnd() || t1) : t1);
    let T1 = tMax();
    const xT = (t, w) => pad.l + (t - t0) / (T1 - t0) * (w - pad.l - pad.r);
    const xOf = (i, w) => xT(an.hasTime ? pts[i].t : i, w);

    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.font = '11px Inter, system-ui, sans-serif';
      T1 = tMax();
      const step = Math.max(1, Math.floor((b - a) / (w * 1.5)));
      const nT = Math.max(2, Math.round(w * 1.5)), tAt = (k) => t0 + (k / (nT - 1)) * (T1 - t0);
      const totalH = defs.reduce((s, d) => s + d.height, 0);
      const scale = (h - 22) / totalH;
      let y0 = 0;
      for (const d of defs) {
        const ph = d.height * scale;
        const top = y0 + (d.phases ? 14 : 8), bot = y0 + ph - 4;
        // Skala
        let lo = Infinity, hi = -Infinity;
        const take = (v) => { if (v != null && Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } };
        for (const s of d.series) {
          if (s.at) { if (an.hasTime) for (let k = 0; k < nT; k += 4) take(s.at(tAt(k))); } else for (let i = a; i <= b; i += step) take(s.get(pts[i], i));
        }
        if (d.ground && ground) ground.forEach(([, g]) => { if (g != null && Number.isFinite(g)) lo = Math.min(lo, g); });
        if (d.minZero) lo = Math.min(0, lo);
        if (d.zero) { const m = Math.max(Math.abs(lo), Math.abs(hi), 1); lo = -m; hi = m; }
        if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
        const niceStep = nice((hi - lo) / 3);
        lo = Math.floor(lo / niceStep) * niceStep; hi = Math.ceil(hi / niceStep) * niceStep;
        if (hi === lo) hi = lo + niceStep;
        const yOf = (v) => bot - (v - lo) / (hi - lo) * (bot - top);
        // Rutenett
        ctx.strokeStyle = C('--chart-grid'); ctx.fillStyle = C('--chart-text'); ctx.lineWidth = 1;
        for (let v = lo; v <= hi + 1e-9; v += niceStep) {
          const y = yOf(v); ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
          ctx.fillText(fmtTick(v) + (d.unit ? ' ' + d.unit : ''), 2, y + 4);
        }
        if (d.zero) { ctx.strokeStyle = '#9DB2C6'; ctx.beginPath(); ctx.moveTo(pad.l, yOf(0)); ctx.lineTo(w - pad.r, yOf(0)); ctx.stroke(); }
        ctx.fillStyle = C('--chart-label'); ctx.font = '600 11px Inter, system-ui, sans-serif';
        ctx.fillText(d.label, pad.l + 4, y0 + (d.phases ? 24 : 18) + (d.phases ? 0 : 0));
        ctx.font = '11px Inter, system-ui, sans-serif';
        // Faser som stripe øverst
        if (d.phases) for (const p of an.phases) {
          ctx.fillStyle = PHASE_COLORS[p.type];
          const x0 = xOf(a + p.s, w), x1 = xOf(a + p.e, w);
          ctx.fillRect(x0, y0 + 2, Math.max(1, x1 - x0), 8);
        }
        // Bakke
        if (d.ground && ground) {
          // Der terrengdata mangler, blir det et hull i bakken i stedet for en bunn langt under null
          ctx.fillStyle = 'rgba(76,118,24,0.22)';
          let run = [];
          const flush = () => {
            if (run.length > 1) {
              ctx.beginPath(); ctx.moveTo(xOf(run[0][0], w), bot);
              run.forEach(([i, g]) => ctx.lineTo(xOf(i, w), yOf(Math.max(lo, g))));
              ctx.lineTo(xOf(run[run.length - 1][0], w), bot); ctx.closePath(); ctx.fill();
            }
            run = [];
          };
          ground.forEach(([i, g]) => { if (g != null && Number.isFinite(g)) run.push([i, g]); else flush(); });
          flush();
        }
        // Serier
        for (const s of d.series) {
          ctx.beginPath();
          let started = false;
          if (s.at) {
            if (an.hasTime) for (let k = 0; k < nT; k++) {
              const t = tAt(k), v = s.at(t); if (v == null || !Number.isFinite(v)) { started = false; continue; }
              if (!started) { ctx.moveTo(xT(t, w), yOf(v)); started = true; } else ctx.lineTo(xT(t, w), yOf(v));
            }
            ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.3; ctx.setLineDash(s.dash || []); ctx.stroke(); ctx.setLineDash([]);
            continue;
          }
          for (let i = a; i <= b; i += step) {
            const v = s.get(pts[i], i); if (v == null || !Number.isFinite(v)) continue;
            const x = xOf(i, w), y = yOf(v);
            if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
          }
          if (s.fill) { ctx.lineTo(xOf(b, w), yOf(Math.max(lo, 0))); ctx.lineTo(xOf(a, w), yOf(Math.max(lo, 0))); ctx.closePath(); ctx.fillStyle = s.fill; ctx.fill(); }
          else { ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.3; ctx.setLineDash(s.dash || []); ctx.stroke(); ctx.setLineDash([]); }
        }
        // Markørverdi
        const cx = xOf(cursor, w);
        const v = cursorT == null && d.series[0].get ? d.series[0].get(pts[cursor], cursor) : null;
        if (v != null && Number.isFinite(v)) { ctx.fillStyle = '#F28B3D'; ctx.beginPath(); ctx.arc(cx, yOf(v), 3.5, 0, 7); ctx.fill(); }
        y0 += ph;
      }
      // Tidsakse og markør
      if (an.hasTime) {
        const spanS = (T1 - t0) / 1000;
        const stepT = timeStep(spanS, w - pad.l - pad.r);
        ctx.fillStyle = C('--chart-text'); ctx.strokeStyle = C('--chart-grid');
        for (let s = Math.ceil(t0 / 1000 / stepT) * stepT; s * 1000 <= T1; s += stepT) {
          const x = xT(s * 1000, w);
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h - 18); ctx.stroke();
          ctx.fillText((fmtT || App.fmtClock)(s * 1000), Math.min(x - 14, w - 30), h - 5);
        }
      }
      // Landingen markeres når aksen går forbi den
      if (T1 > t1) { const xl = xOf(b, w); ctx.strokeStyle = C('--chart-text'); ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(xl, 0); ctx.lineTo(xl, h - 18); ctx.stroke(); ctx.setLineDash([]); }
      const cx = cursorT != null ? xT(cursorT, w) : xOf(cursor, w);
      ctx.strokeStyle = '#F28B3D'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, h - 18); ctx.stroke();
    }

    // Gir [indeks, klokke]. Klokka er bare med når man peker forbi landingen.
    function idxFromX(x) {
      const w = canvas.clientWidth;
      const r = Math.max(0, Math.min(1, (x - pad.l) / (w - pad.l - pad.r)));
      if (!an.hasTime) return [Math.round(a + r * (b - a))];
      const t = t0 + r * (tMax() - t0);
      if (t > t1) return [b, t];
      let lo = a, hi = b;
      while (lo < hi) { const m = (lo + hi) >> 1; if (pts[m].t < t) lo = m + 1; else hi = m; }
      return [lo];
    }
    let dragging = false;
    canvas.addEventListener('pointerdown', (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); onHover && onHover(...idxFromX(e.offsetX)); });
    canvas.addEventListener('pointermove', (e) => { if (dragging) onHover && onHover(...idxFromX(e.offsetX)); });
    canvas.addEventListener('pointerup', () => { dragging = false; });
    new ResizeObserver(draw).observe(canvas);
    draw();
    return {
      setCursor(i, t) { cursor = i; cursorT = t ?? null; draw(); },
      setGround(g) { ground = g; draw(); },
      redraw: draw,
      setDefs(d) { defs = d; draw(); },
    };
  }
  // Avstanden mellom klokkeslettene på tidsaksen, i sekunder: så tett som det er plass til, minst 44 px per klokkeslett,
  // så de ikke går i hverandre på telefon
  const TIME_STEPS = [120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600];
  function timeStep(spanS, width) {
    const least = Math.max(spanS > 7200 ? 1800 : spanS > 1800 ? 600 : 120, (44 * spanS) / Math.max(1, width));
    return TIME_STEPS.find((s) => s >= least) || TIME_STEPS[TIME_STEPS.length - 1];
  }
  function nice(x) {
    const p = 10 ** Math.floor(Math.log10(x || 1)); const m = x / p;
    return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
  }
  const fmtTick = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('nb-NO', { maximumFractionDigits: 1 }) + 'k' : v.toLocaleString('nb-NO', { maximumFractionDigits: 1 }));

  // Søylediagram som SVG-streng: data = [{label, value, title}]
  function bars(data, { unit = '', height = 160, color = '#204F6D', decimals, name = '' } = {}) {
    const max = Math.max(1, ...data.map((d) => d.value));
    // Søylene blir aldri bredere enn 12 % av grafen, så én eller to søyler ikke fyller hele flaten
    const bw = 100 / data.length, w = Math.min(bw * 0.7, 12);
    const rects = data.map((d, i) => {
      const hh = (d.value / max) * (height - 44);
      return `<g><title>${d.title || d.label}: ${App.num(d.value, 1)} ${unit}</title>
        <rect x="${i * bw + (bw - w) / 2}%" y="${height - 20 - hh}" width="${w}%" height="${hh}" rx="2" fill="${color}"></rect>
        <text x="${i * bw + bw / 2}%" y="${height - 5}" text-anchor="middle">${d.label}</text>
        ${d.value ? `<text x="${i * bw + bw / 2}%" y="${height - 24 - hh}" text-anchor="middle" class="v">${App.num(d.value, decimals ?? (d.value < 10 ? 1 : 0))}</text>` : ''}</g>`;
    }).join('');
    // Skjermlesere får tallene som tekst, fordi de ikke leser det som står inne i et bilde
    const text = `${name ? name + '. ' : ''}${data.filter((d) => d.value).map((d) => `${d.title || d.label}: ${App.num(d.value, decimals ?? 1)} ${unit}`).join(', ') || 'Ingen tall'}`;
    return `<svg class="bars" width="100%" height="${height}" role="img" aria-label="${App.esc(text)}">${rects}</svg>`;
  }

  /**
   * Utvikling over tid: én serie, én måling per dag. points = [{ day: '2026-12-24', v }], eldst først, v null der det mangler.
   * bars: søyler fra null (antall per dag). Ellers en linje, der aksen følger verdiene (størrelse). fmt gir teksten til en verdi.
   * Verdien står over grafen: siste dag, eller den dagen man peker på eller velger med piltastene.
   */
  function trend(el, points, { bars: asBars = false, fmt = String, name = '' } = {}) {
    const l = points.filter((p) => p.v != null), H = 200, top = 12, bot = H - 24, right = 8;
    if (!l.length) { el.innerHTML = '<p class="muted">Ingen målinger i perioden ennå.</p>'; return; }
    const at = (d) => Date.parse(d + 'T00:00:00Z') / 864e5, dm = (d) => `${+d.slice(8)}.${+d.slice(5, 7)}.`;
    el.innerHTML = '<p class="trend-v"><b></b> <span class="muted small"></span></p><div class="trend-p" tabindex="0" role="img"></div>';
    const out = el.querySelector('.trend-v b'), when = el.querySelector('.trend-v span'), plot = el.querySelector('.trend-p');
    plot.setAttribute('aria-label', `${name}: ${fmt(l[0].v)} ${dm(l[0].day)}, ${fmt(l[l.length - 1].v)} ${dm(l[l.length - 1].day)} Piltastene velger dag.`);
    let sel = null, xs = [];
    const hi0 = Math.max(...l.map((p) => p.v)), lo0 = asBars ? 0 : Math.min(...l.map((p) => p.v));
    const step = nice((hi0 - lo0 || Math.abs(hi0) * 0.02 || 1) / 3), lo = Math.max(0, Math.floor(lo0 / step) * step), hi = Math.max(lo + step, Math.ceil(hi0 / step) * step);
    const y = (v) => bot - (v - lo) / (hi - lo) * (bot - top);
    const d0 = at(l[0].day), span = Math.max(1, at(l[l.length - 1].day) - d0);
    function draw() {
      const w = plot.clientWidth; if (!w) return;
      const ticks = []; for (let v = lo; v <= hi + step / 1e6; v += step) ticks.push(v);
      const left = Math.max(...ticks.map((v) => fmt(v).length)) * 6.6 + 10, slot = (w - left - right) / (span + 1);
      const x = (p) => left + (at(p.day) - d0 + 0.5) * slot, cur = sel ?? l.length - 1;
      xs = l.map(x);
      const grid = ticks.map((v) => `<line class="g" x1="${left}" x2="${w - right}" y1="${y(v)}" y2="${y(v)}"></line><text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('');
      // Datoene med så stor avstand at de ikke går i hverandre
      const each = Math.ceil(46 / slot), days = [];
      for (let i = span; i >= 0; i -= each) days.push(`<text x="${Math.min(w - 16, left + (i + 0.5) * slot)}" y="${H - 6}" text-anchor="middle">${dm(new Date((d0 + i) * 864e5).toISOString().slice(0, 10))}</text>`);
      const bw = Math.max(1, Math.min(24, slot - 2));
      const marks = asBars ? l.map((p, i) => (p.v ? `<rect class="${i === sel ? 'on' : ''}" x="${xs[i] - bw / 2}" y="${y(p.v)}" width="${bw}" height="${Math.max(1, bot - y(p.v))}" rx="${Math.min(3, bw / 3)}"></rect>` : '')).join('')
        : `${sel == null ? '' : `<line class="c" x1="${xs[cur]}" x2="${xs[cur]}" y1="${top}" y2="${bot}"></line>`}<polyline points="${l.map((p, i) => `${xs[i]},${y(p.v)}`).join(' ')}"></polyline><circle cx="${xs[cur]}" cy="${y(l[cur].v)}" r="4"></circle>`;
      plot.innerHTML = `<svg class="daygraph" width="${w}" height="${H}" aria-hidden="true">${grid}${days.join('')}${marks}</svg>`;
      out.textContent = fmt(l[cur].v); when.textContent = new Date(l[cur].day + 'T12:00:00Z').toLocaleDateString('nb-NO', { weekday: 'short', day: 'numeric', month: 'long' });
    }
    const pick = (i) => { if (i !== sel) { sel = i; draw(); } };
    plot.onpointermove = (e) => { const px = e.clientX - plot.getBoundingClientRect().left; pick(xs.reduce((b, v, i) => (Math.abs(v - px) < Math.abs(xs[b] - px) ? i : b), 0)); };
    plot.onpointerleave = plot.onblur = () => pick(null);
    plot.onkeydown = (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); pick(Math.min(l.length - 1, Math.max(0, (sel ?? l.length - 1) + d))); };
    new ResizeObserver(draw).observe(plot);
    draw();
  }

  window.Charts = { panels, bars, trend, timeStep, PHASE_COLORS, VARIO_STOPS, varioColor };
})();
