// Flylogg: vingene: eierskap, kobling av vingetekst og 3D.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { isMine } from './common.js';

// ---------- Vinger ----------
const wings = () => Store.wings();
const wingById = (id) => wings().find((w) => w.id === id);
// Vingen kan åpnes overalt der den står: lenke til modellen i vingeregisteret (Klubb › Vinger, #/vinger/<id>), som
// startsteder og piloter. html er alt escapet. Uten modell står bare teksten. q gir hvem sin vinge det er, så modellsiden
// viser den i pilotens farger: { pilot } for en klubbpilot, { vinge } for en egen vinge under Utstyr.
const esc0 = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wingModelHref = (id, q) => {
  if (!id) return '';
  const p = new URLSearchParams(Object.entries(q || {}).filter(([, v]) => v));
  const qs = p.toString();
  return '#/vinger/' + encodeURIComponent(id) + (qs ? '?' + qs : '');
};
const wingLink = (html, id, q) => (id ? `<a class="inlink" href="${esc0(wingModelHref(id, q))}" title="Vingen i vingeregisteret">${html}</a>` : html);
// Vingetekster (fritekst fra kilden eller fila) koblet til modellen i registeret på serveren, høyst 50 om gangen.
// Svarene huskes mens siden er åpen. Gir et Map fra tekst til modell-id (eller null).
const glideMatch = new Map();
async function matchGliders(names) {
  const want = [...new Set(names.filter((n) => n && !glideMatch.has(n)))].slice(0, 200);
  for (let i = 0; i < want.length; i += 50) {
    const part = want.slice(i, i + 50);
    try {
      const r = await Store.wingModels(part);
      for (const x of r.match || []) glideMatch.set(x.name, x.id || null);
    } catch { /* uten lenker */ }
  }
  return new Map(names.map((n) => [n, glideMatch.get(n) || null]));
}
// Vingen i 3D: teksten gir målene (View3D.wingShape), fargene fra egen vinge under Utstyr når de er valgt
// Vingen til 3D-avspillingen: teksten, pilotens eget fargevalg (egne vinger) og klubbpiloten (fargen eieren har satt)
const wing3d = (f) => {
  // name: bare for forslaget til figur ut fra fornavnet (src/firstnames.js), når ingen figur er valgt
  if (f.ext) return { text: f.gliderInFile || '', pilot: f.pilotId || null, name: f.pilot?.name || '' };
  const mine = isMine(f), w = mine ? wingById(f.wingId) : null;
  return { text: (w && w.name) || f.gliderInFile || '', model: (w && w.model) || null, pick: (w && w.colors3d) || null, size: (w && w.size3d) || null, harness: harness3d(w),
    figure: mine ? figure3d() : '', name: mine ? myName() : f.pilot?.name || '' };
};
// Seletøyet i 3D for en egen vinge: valget under Utstyr, ellers lett seletøy på miniwing (resten etter klassen)
const harness3d = (w) => (w && (w.harness3d || (w.type === 'mini' ? 'light' : null))) || null;
// Figuren i 3D for brukeren selv (Utstyr): '' nøytral, 'f' kvinne, 'm' mann
const figure3d = () => Store.LS.get('prefs', {}).figure3d || '';
const myName = () => { const s = Store.LS.get('session', {}); return s.fullName || s.name || ''; };
// Henter formene for vingene og gir { shape, color } til View3D. Ukjente modeller uten egen farge får sporfargen (fallback).
async function wings3d(list) {
  const shapes = await Store.wingShapes(list.map((x) => x.wing)).catch(() => null);
  return list.map((x, i) => {
    const s = shapes && shapes[i];
    if (!s) return null;
    const color = s.colorSrc === 'ingen' ? x.fallback : s.color;
    return { shape: s, color };
  });
}
function matchWing(name) {
  if (!name) return null;
  const n = name.toLowerCase().replace(/\s+/g, ' ').trim();
  return wings().find((w) => [w.name, ...(w.aliases || [])].some((a) => a && n.includes(a.toLowerCase()))) || null;
}

// Vingelista fra kilden («Edit my wings»): vingene der er egne, med periode. Vinger som bare finnes på turene,
// er andres (lånt, demo o.l.). Eierskap brukeren har satt selv, røres ikke.
const normWing = (n) => String(n || '').replace(/\s+/g, ' ').trim().toLowerCase();
// Lista huskes i innstillingene, så nye vinger fra senere importer også blir riktig merket
let flOwned = (Store.LS.get('prefs', {}).flOwnedWings || null);
const wingDate = (v, end) => !v ? '' : v.length === 4 ? v + (end ? '-12-31' : '-01-01') : v.length === 7 ? v + (end ? '-28' : '-01') : v;
function applyOwnedWings(rows) {
  const clean = rows.filter((r) => r && typeof r.name === 'string' && r.name.trim() && !/^\d+$/.test(r.name.trim())).slice(0, 200); // bare tall er en ID, ikke et navn
  if (!clean.length) return; // tom liste: ikke merk alle vingene som lånt
  flOwned = clean.map((r) => normWing(r.name));
  const pr = Store.LS.get('prefs', {}); pr.flOwnedWings = flOwned; Store.LS.set('prefs', pr);
  const ownedIds = new Set();
  for (const r of clean) {
    const from = wingDate(String(r.from || ''), false), to = wingDate(String(r.to || ''), true);
    const n = normWing(r.name);
    // Samme navn først, ellers en vinge der navnet fra kilden inneholder et kjent navn (Nova Mentor 2 XS → Nova Mentor 2)
    let w0 = wings().find((w) => [w.name, ...(w.aliases || [])].some((a) => normWing(a) === n)) || ensureWing(r.name, null, from || null);
    if (!w0) continue;
    const ws = wings(), w = ws.find((x) => x.id === w0.id);
    ownedIds.add(w.id);
    if (!(w.aliases || []).some((a) => normWing(a) === n)) w.aliases = [...(w.aliases || []), r.name.replace(/\s+/g, ' ').trim()];
    if (!w.ownershipSet) w.ownership = 'egen';
    if (from) { w.since = from; w.until = to || null; w.active = !to; if (!w.lastCheck) w.lastCheck = from; }
    Store.saveWings(ws);
  }
  const ws = wings();
  let changed = false;
  for (const w of ws) {
    if (ownedIds.has(w.id) || w.ownershipSet) continue;
    const o = 'annen';
    if (w.ownership !== o || w.active) { w.ownership = o; w.active = false; changed = true; }
  }
  if (changed) Store.saveWings(ws);
}

// Vingenavn fra kilden er fasit. Finnes vingen ikke under Utstyr, opprettes den (tidligste dato blir «i bruk fra»).
const SPG_RE = /mirage|speed|blade|nano|session|hook|kestrel|fazer|mitril|r-?zero|\bflash\b/i;
function ensureWing(name, cat, date) {
  if (date && !/^(19[89]|20)\d\d-/.test(date)) date = null;
  name = String(name || '').replace(/\s+/g, ' ').trim();
  if (!name || /^(ukjent|unknown|-)$/i.test(name)) return null;
  const ws = wings();
  let w = matchWing(name);
  if (w) {
    if (w.from === 'ext' && date && (!w.since || date < w.since)) { const x = ws.find((y) => y.id === w.id); x.since = date; Store.saveWings(ws); }
    return w;
  }
  w = { id: 'w-' + Store.uid(), name, category: cat === 'SPG' || SPG_RE.test(name) ? 'SPG' : 'PG', cls: '', aliases: [name], since: date || null, lastCheck: date || null, checkMonths: 24, active: false, from: 'ext' };
  if (flOwned && !flOwned.includes(normWing(name))) w.ownership = 'annen';
  ws.push(w); Store.saveWings(ws);
  return w;
}

// Ny egen vinge fra et vingenavn i sporfilene: gren etter flertallet av turene, i bruk fra den første turen.
// g: { name, names, list } der list er kandidater ({ f }) eller turer.
function wingFromFiles(g) {
  const fs = g.list.map((x) => x.f || x), cats = fs.map((f) => f.category);
  const first = fs.map((f) => f.date).filter((d) => /^(19[89]|20)\d\d-\d\d-\d\d$/.test(d)).sort()[0] || null;
  const w = { id: 'w-' + Store.uid(), name: g.name, category: cats.filter((x) => x === 'SPG').length > cats.length / 2 ? 'SPG' : 'PG', cls: '',
    aliases: [...g.names], since: first, lastCheck: first, checkMonths: 24, active: true };
  const ws = wings(); ws.push(w); Store.saveWings(ws);
  return w;
}

export { figure3d, myName, harness3d, wingLink, wingModelHref, matchGliders, wings, wingById, wing3d, wings3d, matchWing, normWing, applyOwnedWings, SPG_RE, ensureWing, wingFromFiles };
