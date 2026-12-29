// Flylogg: del som bilde. Kopier bilde (PNG til utklippstavlen, uten å lagre det), Del … (telefonens delemeny) og
// Last ned, med tittel, tid og kreditering i bildet. Selve tegningen og knappene kommer fra fellespakken i Konto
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

/** «Del» på hvert kort med en graf (SVG) på egne sider: kortet som bilde, med tittelen og tiden det ble laget. */
export function addCardShares(root, { title = 'Flylogg', what = 'statistikk' } = {}) {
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
          return m.pngBlob(m.framed(cv, { title, sub: `Laget ${fixedTime()}`, scale: 2 }));
        } finally { panel.hidden = was; }
      },
    });
  }
}

/** Et lerret (grafene på turen) som bilde. */
export async function canvasImage(m, canvas, { title, sub = '', credit = '', below = null }) {
  const W = canvas.width;
  const extra = below ? Math.round((below.height * W) / below.width) : 0;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = canvas.height + extra;
  const g = cv.getContext('2d');
  g.drawImage(canvas, 0, 0);
  if (below) g.drawImage(below, 0, canvas.height, W, extra);
  return m.pngBlob(m.framed(cv, { title, sub, credit, scale: Math.max(1, Math.round(W / 700)) }));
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
