// Flylogg: del som bilde. Kopier bilde (PNG til utklippstavlen, uten å lagre det), Del … (telefonens delemeny) og
// Last ned, med tittel, tid og kreditering lite oppå bildet eller i en smal linje under (ingen adresse). Selve tegningen og knappene kommer fra fellespakken i Konto
// (konto/shell/v1/share.js, hofstadnet/account), så Været, Status og Kunnskap deler den samme koden. Svarer ikke Konto
// (lokalt, i testene eller ved feil), er modulen tom, og knappene vises ikke.
// Bildet lages i nettleseren. Ingenting sendes til serveren før brukeren selv deler det.
// Bare egne data: knappene legges på egne turer og egne sider (statistikk, utvikling, glidetall), aldri på turer fra
// klubben eller kilden. I 3D tas navnelappene på de andre i lufta bort fra bildet.
import './ready.js';

let mod = null;
/** Fellespakkens share.js, eller null når den ikke finnes. */
export function shareModule() {
  mod ??= import(new URL('konto/shell/v1/share.js', document.baseURI).href)
    .then((m) => (typeof m.sharePanel === 'function' && typeof m.framed === 'function' ? m : null))
    .catch(() => null);
  return mod;
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fixedTime = (d = new Date()) => d.toLocaleString('nb-NO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', ' kl.');

/**
 * Knappen og panelet under den. host får panelet (sist), btnHost knappen. make(share) gir PNG-en som Blob.
 * Knappen legges først inn når fellespakken har svart, så den aldri står uten å virke.
 */
export async function addShare({ btnHost, host, label = 'Del bilde', what, make, cls = 'btn sm snapbtn' }) {
  const m = await shareModule();
  if (!m || !btnHost?.isConnected) return null;
  const b = el('button', cls, label);
  b.type = 'button';
  b.setAttribute('aria-expanded', 'false');
  const panel = el('div', 'snap-inline snap-panel');
  panel.hidden = true;
  panel.append(el('p', 'snap-status'), el('div', 'snap-acts'),
    el('p', 'muted small', 'Kopier legger bildet på utklippstavlen uten å lagre det, så du kan lime det inn i en chat.'));
  panel.querySelector('.snap-status').setAttribute('role', 'status');
  btnHost.append(b);
  host.append(panel);
  b.addEventListener('click', () => {
    const show = panel.hidden;
    panel.hidden = !show;
    b.setAttribute('aria-expanded', String(show));
    if (show) m.sharePanel(panel, { prefix: 'flylogg', what, title: 'Flylogg', make: () => make(m) }).run('png');
  });
  return b;
}

// Under tegningen skjules knappene og valgene i kortet, så bildet bare har innholdet
async function painted(m, node, scale = 2) {
  const r = node.getBoundingClientRect();
  const cv = document.createElement('canvas');
  cv.width = Math.round(r.width * scale); cv.height = Math.round(r.height * scale);
  const g = cv.getContext('2d');
  g.scale(scale, scale);
  document.body.classList.add('snapping');
  try {
    const fonts = await m.fontFaces();
    await m.paintNode(g, node, { x: r.left, y: r.top }, { fonts });
  } finally { document.body.classList.remove('snapping'); }
  return cv;
}

/** «Del» på hvert kort med en graf (SVG) på egne sider: kortet som bilde (med sin egen tittel), og tiden det ble laget i en smal linje under. */
export function addCardShares(root, { what = 'statistikk' } = {}) {
  for (const card of root.querySelectorAll('section.card')) {
    if (!card.querySelector('svg:not(.icon)') || card.querySelector('.snapbtn')) continue;
    const head = card.querySelector('.card-head') || card.querySelector('h2');
    if (!head) continue;
    addShare({
      btnHost: head, host: card, label: 'Del', cls: 'link small snapbtn', what,
      make: async (m) => {
        const panel = card.querySelector('.snap-panel');
        const was = panel.hidden;
        panel.hidden = true; // panelet selv er ikke med i bildet
        try {
          const cv = await painted(m, card);
          return m.pngBlob(m.framed(cv, { sub: `Laget ${fixedTime()}`, scale: 2, over: false }));
        } finally { panel.hidden = was; }
      },
    });
  }
}

/**
 * Leaflet-kartet som bilde, slik det står nå: bakgrunnskartet, sporet og merkene, uten knapper, lagvalg og navnelapper.
 * Flisene fra kartkilden kan ikke leses av lerretet, så de i utsnittet hentes på nytt fra egen opprinnelse
 * (GET api/basemap/<lag>/<z>/<x>/<y>, src/basemap.js), med samme filter som på skjermen (mørk visning). Tegningene
 * (SVG eller lerret) og merkene er fra egen opprinnelse og tegnes som de står.
 */
export async function mapShot(m, map, { scale = 2 } = {}) {
  const el = map.getContainer(), box = el.getBoundingClientRect(), o = { x: box.left, y: box.top };
  const cv = document.createElement('canvas');
  cv.width = Math.round(box.width * scale); cv.height = Math.round(box.height * scale);
  const g = cv.getContext('2d');
  g.scale(scale, scale);
  g.fillStyle = getComputedStyle(el).backgroundColor || '#DDE3E8';
  g.fillRect(0, 0, box.width, box.height);
  const inView = (r) => r.width && r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom;
  const tileImg = async (k, c) => {
    const r = await fetch(new URL(`api/basemap/${k}/${c.z}/${c.x}/${c.y}`, document.baseURI), { credentials: 'same-origin' });
    if (!r.ok) return null;
    return createImageBitmap(await r.blob());
  };
  const grids = [];
  map.eachLayer((l) => { if (l instanceof L.GridLayer && l.options.snap && l._tiles) grids.push(l); });
  let missing = 0;
  for (const l of grids) {
    const filter = getComputedStyle(l.getContainer()).filter;
    const jobs = Object.values(l._tiles).filter((t) => t.current && t.coords.z === l._tileZoom && inView(t.el.getBoundingClientRect())).map(async (t) => {
      const c = l._wrapCoords ? l._wrapCoords(t.coords) : t.coords;
      // Topokartet har verdenskartet under der det har hull (TopoLayer i layers.js): samme lag i bildet
      const keys = l.options.snap !== 'topo' ? [l.options.snap]
        : [t.el.querySelector('img:not([crossorigin])') ? 'base' : null, t.el.querySelector('img[crossorigin]') ? 'topo' : null].filter(Boolean);
      const imgs = await Promise.all(keys.map((k) => tileImg(k, c).catch(() => null)));
      if (imgs.some((x) => !x)) missing++;
      return { r: t.el.getBoundingClientRect(), imgs };
    });
    for (const { r, imgs } of await Promise.all(jobs)) {
      g.save();
      if (filter && filter !== 'none' && 'filter' in g) g.filter = filter;
      for (const im of imgs) if (im) g.drawImage(im, r.left - o.x, r.top - o.y, r.width, r.height);
      g.restore();
    }
  }
  const fonts = await m.fontFaces();
  for (const n of el.querySelector('.leaflet-overlay-pane')?.children || []) {
    if (n instanceof SVGSVGElement) await m.paintNode(g, n, o, { fonts });
    else if (n instanceof HTMLCanvasElement) { const r = n.getBoundingClientRect(); if (inView(r)) g.drawImage(n, r.left - o.x, r.top - o.y, r.width, r.height); }
  }
  for (const n of el.querySelector('.leaflet-marker-pane')?.children || []) {
    const r = n.getBoundingClientRect();
    if (!inView(r)) continue;
    if (n instanceof HTMLImageElement) { try { g.drawImage(n, r.left - o.x, r.top - o.y, r.width, r.height); } catch { /* hopper over */ } } else await m.paintNode(g, n, o, { fonts });
  }
  const credit = [...new Set(grids.filter((l) => map.hasLayer(l)).map((l) => l.getAttribution?.()).filter(Boolean))].join(' · ');
  return { canvas: cv, credit, missing };
}

/**
 * Et lerret som bilde. Med below (3D med høydeprofilen under) står tittel og kreditering oppå 3D-bildet og profilen
 * under. Uten below (grafene) står teksten i en smal linje under, så den ikke dekker tallene.
 */
export async function canvasImage(m, canvas, { title, sub = '', credit = '', below = null }) {
  const W = canvas.width, scale = Math.max(1, Math.round(W / 700));
  if (!below) return m.pngBlob(m.framed(canvas, { title, sub, credit, scale, over: false }));
  const top = m.framed(canvas, { title, sub, credit, scale });
  const extra = Math.round((below.height * W) / below.width);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = top.height + extra;
  const g = cv.getContext('2d');
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || '#fff';
  g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(top, 0, 0);
  g.drawImage(below, 0, top.height, W, extra);
  return m.pngBlob(cv);
}

/**
 * 3D-bildet slik det står nå, i dobbel oppløsning, uten navnelappene på de andre. v er 3D-kartet (view3d.js), labels
 * om navnene vises på skjermen (settes tilbake etterpå).
 */
export function shot3d(v, container, labels) {
  const w = container.clientWidth, h = container.clientHeight, scale = 2;
  return new Promise((ok, fail) => {
    const out = document.createElement('canvas');
    out.width = w * scale; out.height = h * scale;
    let done = false;
    const end = (e) => {
      if (done) return;
      done = true; clearTimeout(t);
      setTimeout(() => { v.stopCapture(); v.setLabels?.(labels); });
      if (e) fail(e); else ok(out);
    };
    const t = setTimeout(() => end(new Error('3D-bildet ble ikke tegnet')), 8000);
    v.setLabels?.(false);
    v.startCapture({ width: out.width, height: out.height, scale, onFrame: (gl) => {
      try { out.getContext('2d').drawImage(gl, 0, 0, out.width, out.height); end(); } catch (e) { end(e); }
    } });
  });
}
