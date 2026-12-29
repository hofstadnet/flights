// Flylogg: film av avspillingen i 3D, til nedlasting. Del av appen (js/app.js), som modul.
// Filmen lages i nettleseren mens turen spilles av (MediaRecorder på et lerret), så serveren gjør ingenting og ingen
// spor sendes noe sted. Bildet tegnes i fast størrelse (1080p som standard) uansett hvor stor rammen er, med klokke,
// høyde og krediteringen for kartet og terrenget nederst. Bare turene som alt vises i 3D, kan være med.
import './ready.js';
import { toast } from './base.js';
import { cleanup } from './router.js';
import { download } from './settings.js';

const LENGTHS = [[30, '30 sekunder'], [60, '1 minutt'], [120, '2 minutter'], [300, '5 minutter']];
const FORMATS = {
  wide: { w: 1920, h: 1080, scale: 1.5, label: 'Liggende 16:9 (1920 × 1080)' },
  tall: { w: 1080, h: 1920, scale: 1.5, label: 'Stående for mobil 9:16 (1080 × 1920)' },
  small: { w: 1280, h: 720, scale: 1, label: 'Mindre fil (1280 × 720)' },
};
const FPS = 30;

// Formatet nettleseren kan lage: MP4 (H.264) der det går, så filmen spilles av overalt, ellers WebM
function videoType() {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return null;
  for (const t of ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    try { if (MediaRecorder.isTypeSupported(t)) return t; } catch { /* neste */ }
  }
  return null;
}
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const fileSafe = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[æÆ]/g, 'ae').replace(/[øØ]/g, 'o').replace(/[åÅ]/g, 'a')
  .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40);

// Teksten i bildet: tittel øverst, pilot, klokke, høyde og stig nederst til venstre, krediteringen nederst til høyre
function drawOverlay(c, W, H, o) {
  const u = Math.min(W, H) / 1080, pad = Math.round(36 * u);
  c.save();
  const g = c.createLinearGradient(0, H - 230 * u, 0, H);
  g.addColorStop(0, 'rgba(10,25,35,0)'); g.addColorStop(1, 'rgba(10,25,35,0.72)');
  c.fillStyle = g; c.fillRect(0, H - 230 * u, W, 230 * u);
  c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 8 * u;
  c.fillStyle = '#fff'; c.textBaseline = 'alphabetic';
  if (o.title) {
    c.font = `600 ${Math.round(30 * u)}px system-ui, sans-serif`; c.globalAlpha = 0.92;
    c.fillText(o.title, pad, pad + 30 * u);
  }
  c.globalAlpha = 1;
  let y = H - pad;
  if (o.info) { c.font = `600 ${Math.round(34 * u)}px system-ui, sans-serif`; c.fillText(o.info, pad, y); y -= 46 * u; }
  c.font = `700 ${Math.round(64 * u)}px system-ui, sans-serif`; c.fillText(o.clock, pad, y); y -= 76 * u;
  if (o.name) { c.font = `600 ${Math.round(36 * u)}px system-ui, sans-serif`; c.fillText(o.name, pad, y); }
  c.font = `500 ${Math.round(22 * u)}px system-ui, sans-serif`; c.textAlign = 'right'; c.globalAlpha = 0.85;
  o.credit.forEach((t, k) => c.fillText(t, W - pad, H - pad - (o.credit.length - 1 - k) * 30 * u));
  c.restore();
}

// Knappen «Film» ved 3D-kartet, og valgene for filmen.
// ctl: {
//   v3d(): 3D-kartet nå (eller null mens det bygges),
//   pilots(): [{ id, name }] som kan følges (de som vises nå),
//   current(): piloten som følges nå (id eller ''),
//   follow(id): følg piloten (kan bygge 3D på nytt), range(id): [fra, til] i ms, seek(T): vis klokka T,
//   at(id, T): punktet { alt, vario } eller null, clock(T): klokka som tekst, title(): dato og sted,
//   names(): om navnene vises nå, others: om det finnes andre i lufta, pause(): stopp avspillingen,
//   restore(): sett valgene på siden tilbake etter filmen. Krediteringen hentes fra valgene i section (#tex, #places3).
// }
function filmButton(section, ctl) {
  const b = el('button', 'btn sm filmbtn', '🎬 Film'); b.type = 'button';
  b.title = 'Last ned avspillingen i 3D som film';
  let job = null;
  cleanup.push(() => job?.abort());
  b.onclick = () => {
    if (job) return;
    const type = videoType();
    if (!type) { toast('Nettleseren kan ikke lage film. Prøv en nyere Chrome, Edge, Safari eller Firefox.'); return; }
    openDialog(section, ctl, type, (j) => { job = j; }, () => { job = null; });
  };
  return b;
}

function openDialog(section, ctl, type, onStart, onEnd) {
  const d = el('dialog', 'film-dlg'), f = el('form'); f.method = 'dialog';
  f.append(el('h2', null, 'Last ned som film'));
  const row = (label, input) => { const l = el('label', 'film-row'); l.append(el('span', null, label), input); return l; };
  const who = el('select'); who.id = 'film-who';
  const list = ctl.pilots();
  for (const p of list) { const o = el('option', null, p.name); o.value = p.id; who.append(o); }
  who.value = list.some((p) => p.id === ctl.current()) ? ctl.current() : list[0]?.id || '';
  const len = el('select'); len.id = 'film-len';
  for (const [v, t] of LENGTHS) { const o = el('option', null, t); o.value = v; len.append(o); }
  len.value = '60';
  const fmt = el('select'); fmt.id = 'film-fmt';
  for (const [k, v] of Object.entries(FORMATS)) { const o = el('option', null, v.label); o.value = k; fmt.append(o); }
  if (window.innerWidth < 700) fmt.value = 'tall';
  const chk = (id, text, on) => { const l = el('label', 'chk'), i = el('input'); i.type = 'checkbox'; i.id = id; i.checked = on; l.append(i, ' ' + text); return [l, i]; };
  const [othL, oth] = chk('film-others', 'De andre i lufta', true);
  const [namL, nam] = chk('film-names', 'Navn i filmen', !!ctl.names());
  f.append(row('Kameraet følger', who), row('Lengde', len), row('Format', fmt));
  const opts = el('div', 'film-opts'); if (ctl.others) opts.append(othL); opts.append(namL); f.append(opts);
  const span = el('p', 'muted small film-span'); f.append(span);
  const showSpan = () => {
    const [a, z] = ctl.range(who.value) || [0, 0], m = Math.max(0, (z - a) / 1000), sec = +len.value;
    span.textContent = m ? `Fra avgang til landing (${Math.round(m / 60)} min fløyet), ca. ${Math.max(1, Math.round(m / sec))} ganger fortere enn virkeligheten.` : '';
  };
  who.onchange = len.onchange = showSpan; showSpan();
  f.append(el('p', 'muted small', 'Filmen lages i nettleseren mens turen spilles av, og tar like lang tid som filmen er lang. La fanen være åpen imens. '
    + 'Krediteringen for kartet og terrenget står nederst i bildet. Del filmen bare med dem som har sagt ja til at turen deres vises.'));
  const go = el('button', 'btn primary', 'Lag film'); go.type = 'submit'; go.value = 'go';
  const no = el('button', 'btn', 'Avbryt'); no.type = 'submit'; no.value = '';
  const btns = el('div', 'film-btns'); btns.append(no, go); f.append(btns);
  d.append(f); document.body.append(d);
  d.addEventListener('close', () => {
    const ok = d.returnValue === 'go';
    const o = { id: who.value, sec: +len.value, fmt: FORMATS[fmt.value], others: !ctl.others || oth.checked, names: nam.checked };
    d.remove();
    if (!ok || !o.id) return;
    const ac = new AbortController(); onStart(ac);
    record(section, ctl, type, o, ac.signal).catch((e) => { console.error(e); toast('Filmen kunne ikke lages: ' + (e.message || e)); }).finally(onEnd);
  });
  d.showModal();
}

async function record(section, ctl, type, o, signal) {
  ctl.pause();
  // Rammen viser opptaket, men tar ikke imot trykk så lenge det går
  const veil = el('div', 'film-veil'), box = el('div', 'film-box'), msg = el('span', null, 'Gjør klar …'), stop = el('button', 'btn sm', 'Avbryt');
  const prog = el('progress', 'film-bar'); prog.max = 1000; prog.value = 0; stop.type = 'button';
  box.append(msg, prog, stop); veil.append(box);
  (section.querySelector('.viz-body') || section).append(veil);
  let cancelled = false;
  stop.onclick = () => { cancelled = true; };
  signal.addEventListener('abort', () => { cancelled = true; });
  let v = null, rec = null;
  try {
    ctl.follow(o.id);
    // Følges en pilot langt unna, bygges 3D på nytt for området rundt
    await sleep(60);
    for (let k = 0; !(v = ctl.v3d()) && k < 600 && !cancelled; k++) await sleep(100);
    if (cancelled) return;
    if (!v) throw new Error('3D-kartet ble ikke klart');
    const [t0, t1] = ctl.range(o.id);
    v.setSolo(!o.others); v.setLabels(o.names);
    const { w: W, h: H, scale } = o.fmt;
    const out = el('canvas'); out.width = W; out.height = H;
    const c = out.getContext('2d');
    // Krediteringen fra oppsettet for kildene: kartlaget i 3D, terrenget og stedsnavnene når de vises
    const tex = section.querySelector('#tex')?.value || 'sat', S = window.Src;
    const credit = [S?.attr('tiles.' + tex), S?.attr('tiles.elev'), section.querySelector('#places3')?.checked ? S?.attr('geo.names') : '']
      .filter(Boolean).map((x, k, all) => (k === all.length - 1 ? x + ' · Flylogg' : x));
    if (!credit.length) credit.push('Flylogg');
    const name = o.names ? (ctl.pilots().find((p) => p.id === o.id)?.name || '') : '';
    const title = ctl.title();
    let T = t0;
    const overlay = () => {
      const p = ctl.at(o.id, T);
      drawOverlay(c, W, H, { title, name, clock: ctl.clock(T), credit,
        info: p ? `${Math.round(p.alt).toLocaleString('nb-NO')} m${p.vario != null ? ` · ${p.vario > 0 ? '+' : ''}${p.vario.toFixed(1).replace('.', ',')} m/s` : ''}` : 'på bakken' });
    };
    v.startCapture({ width: W, height: H, scale, onFrame: (gl) => { c.drawImage(gl, 0, 0, W, H); overlay(); } });
    // Starten: kameraet på plass og de skarpe kartflisene rundt hentet (høyst 8 sekunder)
    ctl.seek(T); v.filmCamera?.();
    for (let k = 0; k < 80 && !cancelled && (k < 15 || v.loading); k++) { await sleep(100); ctl.seek(T); }
    if (cancelled) return;
    const chunks = [];
    rec = new MediaRecorder(out.captureStream(FPS), { mimeType: type, videoBitsPerSecond: W * H > 1.5e6 ? 12e6 : 6e6 });
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start(1000);
    // Klokka i filmen går med tiden i opptaket. Skjules fanen, står opptaket stille til den vises igjen.
    const total = o.sec * 1000, hold = 1500;
    let used = 0, last = performance.now(), hidden = false;
    const vis = () => { if (document.hidden && rec.state === 'recording') { rec.pause(); hidden = true; } else if (!document.hidden && rec.state === 'paused') { rec.resume(); last = performance.now(); hidden = false; } };
    document.addEventListener('visibilitychange', vis);
    try {
      while (!cancelled && used < total + hold) {
        await new Promise((r) => { requestAnimationFrame(r); });
        if (ctl.v3d() !== v) throw new Error('3D-kartet ble bygget på nytt underveis');
        const now = performance.now();
        if (!hidden) used += Math.min(250, now - last);
        last = now;
        T = t0 + (t1 - t0) * Math.min(1, used / total);
        ctl.seek(T);
        prog.value = Math.round(Math.min(1, used / (total + hold)) * 1000);
        msg.textContent = `Tar opp filmen: ${Math.round(Math.min(used, total) / 1000)} av ${o.sec} s`;
      }
    } finally { document.removeEventListener('visibilitychange', vis); }
    rec.stop(); await done;
    if (cancelled) return;
    const kind = type.startsWith('video/mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: kind === 'mp4' ? 'video/mp4' : 'video/webm' });
    const file = `flylogg-${fileSafe(title) || 'tur'}${o.names && name ? '-' + fileSafe(name) : ''}.${kind}`;
    const mb = (blob.size / 1e6).toFixed(1).replace('.', ',');
    // På mobilen kan filmen deles rett til en app. Ellers lastes den ned.
    const sf = typeof File === 'function' ? new File([blob], file, { type: blob.type }) : null;
    if (sf && navigator.canShare?.({ files: [sf] }) && matchMedia('(pointer: coarse)').matches) {
      msg.textContent = `Filmen er klar (${mb} MB).`;
      stop.remove(); prog.remove();
      const share = el('button', 'btn sm primary', 'Del eller lagre'), save = el('button', 'btn sm', 'Last ned'), close = el('button', 'btn sm', 'Lukk');
      share.type = save.type = close.type = 'button';
      box.append(share, save, close);
      await new Promise((r) => {
        share.onclick = () => navigator.share({ files: [sf] }).catch(() => {}).finally(r);
        save.onclick = () => { download(file, blob, blob.type); r(); };
        close.onclick = r;
        signal.addEventListener('abort', r);
      });
    } else {
      download(file, blob, blob.type);
      toast(`Filmen er lastet ned (${mb} MB)`);
    }
  } finally {
    if (rec && rec.state !== 'inactive') rec.stop();
    if (v && ctl.v3d() === v) { v.stopCapture(); v.setSolo(false); }
    veil.remove();
    ctl.restore();
  }
}

export { filmButton, videoType, drawOverlay };
