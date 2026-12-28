// Formen og fargene til vingene i 3D-avspillingen, per modell i vingeregisteret (src/wingdata.js).
//
// Målene er fra produsentens side for modellen (lenken står i src), lest av for hånd eller med et skript. Mangler et mål,
// regnes det ut i 3D-visningen (se gliderModel i public/js/view3d.js); vi gjetter ikke på tall som ikke er oppgitt.
// Mønsteret er vår egen forenklede tegning etter produsentens fargebilder, uten logoer og uten produsentens bilder.
//
// Per modell:
//   cells   antall celler
//   sizes   størrelse → [flatt areal m², flat spenn m, projisert spenn m, rotkorde m, linelengde m, minste korde m]
//           (null der produsenten ikke oppgir tallet)
//   def     størrelsen som brukes når teksten ikke har noen
//   src     produsentens side for målene, og når den ble lest
//   colors  produsentens fargevalg. Det første er standardfargen, som brukes når pilotens farge er ukjent.
//           { n: navn, c: [hovedfarge oppå, aksentfarge 1, aksentfarge 2 …], u: undersiden (standard: c[0]) }
//   pattern mønsteret oppå hovedfargen, i rekkefølge (det siste som treffer, gjelder). Koordinatene er [a, v]:
//           a = 0 midt på vingen og 1 ytterst på tuppen (speilet på begge sider), v = 0 framkant og 1 bakkant.
//           { t: 'seg', z, w, p: [[a, v], …] }   strek gjennom punktene, w = halv bredde i meter
//           { t: 'box', z, a: [a0, a1], v: [v0, v1] }
//           { t: 'poly', z, p: [[a, v], …] }   mangekant
//           z: hvilken farge i c (0 hovedfarge, 1 første aksent …) eller 'u' (undersidens farge)
//           s: 't' oppsiden (standard), 'b' undersiden, 'tb' begge
//   design  navnet på mønsteret, når flere modeller deler det (PATTERNS)
//
// Nye modeller: legg dem inn her, med kilde. Tester: tests/unit/wingshapes.test.mjs.
import { matchGlider, modelById } from './wings.js';

// Mønstre som flere modeller deler
export const PATTERNS = {
  // Ozone Zeolite 2: en Y midt på med stammen fram til framkanten, to striper fra bakkanten ved en tredjedel av spennet
  // som deler seg framover, og en stripe langs framkanten ytterst mot tuppen
  zeolite: [
    { t: 'seg', z: 1, w: 0.15, p: [[0.035, 0], [0.035, 0.15], [0.19, 0.41]] },
    { t: 'seg', z: 1, w: 0.15, p: [[0.52, 1], [0.52, 0.74], [0.41, 0.46]] },
    { t: 'seg', z: 1, w: 0.15, p: [[0.6, 1], [0.6, 0.77], [0.69, 0.4]] },
    { t: 'seg', z: 1, w: 0.15, p: [[0.84, 0.12], [0.985, 0.07]] },
  ],
  // Nova Bantam: hovedfargen midt i korden, lys for- og bakkant, et bånd på tvers nær tuppene
  bands: [
    { t: 'box', z: 'u', a: [0, 1], v: [0, 0.2], s: 'tb' },
    { t: 'box', z: 'u', a: [0, 1], v: [0.8, 1], s: 'tb' },
    { t: 'box', z: 0, a: [0, 1], v: [0.2, 0.8], s: 'b' },
    { t: 'box', z: 1, a: [0.6, 0.69], v: [0, 1], s: 'tb' },
  ],
  // Phi Maestro 2 og 3: tre flagg fra framkanten på hver side, bredest innerst, med buet nedre kant
  flags: [
    { t: 'poly', z: 1, p: [[0.5, 0], [0.59, 0], [0.59, 0.16], [0.56, 0.24], [0.5, 0.3]] },
    { t: 'poly', z: 1, p: [[0.66, 0], [0.74, 0], [0.74, 0.16], [0.71, 0.24], [0.66, 0.3]] },
    { t: 'poly', z: 1, p: [[0.81, 0], [0.88, 0], [0.88, 0.16], [0.85, 0.24], [0.81, 0.3]] },
  ],
};

const OZ = 'https://flyozone.com/paragliders/products/gliders/';
// Ozone sine farger (colorZone på modellsidene). Fargevalget heter etter sonene: hovedfarge, aksent, logo (svart), underside.
const OZC = { R: '#FE0006', U: '#FFCB00', Y: '#FFFD36', H: '#C6F42B', I: '#008AB5', W: '#FFFFFF', K: '#000000', B: '#1900D2',
  O: '#FF9204', L: '#0697DE', C: '#178722', X: '#08A3B2', M: '#6B232E', P: '#9502D0', A: '#506D85', G: '#73866F', E: '#068DFF', D: '#5A5A5A', T: '#EB33DD', S: '#FFFFFF' };
const ozc = (code) => { const [top, under] = code.split('-'); return { n: code, c: [OZC[top[0]], OZC[top[1]]], u: OZC[under || top[0]] }; };

export const SHAPES = {
  'ozone.zeolite-2': {
    cells: 71, def: 'MS', design: 'zeolite', src: OZ + 'zeolite-2 (28.12.2026)',
    sizes: { XS: [18.9, 11.3, 8.9, 2.09], S: [20.4, 11.8, 9.3, 2.17], MS: [22, 12.2, 9.6, 2.26], ML: [23.5, 12.6, 9.9, 2.33] },
    colors: [ozc('HRK-W'), ozc('WRK-W'), ozc('HIK-H')],
  },
  'nova.bantam': {
    cells: 33, def: '14', design: 'bands', src: 'https://www.nova.eu/en/gliders/bantam (28.12.2026)',
    sizes: { 10: [12, 7.3, 5.8, 2.0, 3.55, 0.9], 12: [14, 7.9, 6.3, 2.2, 3.95, 1.0], 14: [16.6, 8.5, 6.9, 2.34, 4.49, 1.1] },
    colors: [{ n: 'Petrol', c: ['#0E6E70', '#B4DD1C'], u: '#F2F4F4' }],
  },
  'nova.bantam-2': {
    cells: 33, def: '14', design: 'bands', src: 'https://www.nova.eu/en/gliders/bantam-2 (28.12.2026)',
    sizes: { 12: [14.4, 8.0, 6.4, 2.2, 4.3, 0.5], 14: [16.2, 8.6, 7.0, 2.4, 4.5, 0.5] },
    colors: [{ n: 'Petrol', c: ['#0E6E70', '#B4DD1C'], u: '#F2F4F4' }],
  },
  'phi.maestro-3-light': {
    cells: 76, def: '21', design: 'flags', src: 'https://phi-air.com/project/maestro-3-light/ (28.12.2026)',
    sizes: { 17: [19.51, 10.5, 8.38, 2.32, 6.44, 0.48], 18: [20.57, 10.78, 8.6, 2.4, 6.61, 0.54], 19: [21.75, 11.08, 8.77, 2.45, 6.56, 0.51],
      21: [24.12, 11.67, 9.24, 2.58, 6.91, 0.53], 22: [25.29, 11.95, 9.46, 2.65, 7.08, 0.55], 23: [26.4, 12.21, 9.67, 2.7, 7.23, 0.56],
      24: [27.94, 12.56, 9.95, 2.78, 7.44, 0.58], 25: [29.53, 12.91, 10.22, 2.86, 7.64, 0.59] },
    colors: [
      { n: 'petrol/orange', c: ['#1494DC', '#FF6A00'], u: '#FF6A00' },
      { n: 'orange/petrol', c: ['#FF6A00', '#1494DC'], u: '#1494DC' },
      { n: 'lilak/petrol', c: ['#C716A8', '#FFFFFF'], u: '#1494DC' },
      { n: 'white/lilak', c: ['#F4F4F4', '#C716A8'], u: '#C716A8' },
    ],
  },
  'phi.maestro-2': {
    cells: 76, def: '21', design: 'flags', src: 'https://phi-air.com/project/maestro/ (Maestro 2, 28.12.2026)',
    sizes: { 19: [21.86, 11.02, 8.81, 2.47, 6.55, 0.56], 21: [24.15, 11.59, 9.26, 2.6, 6.89, 0.59], 22: [25.35, 11.87, 9.49, 2.66, 7.06, 0.6],
      23: [26.45, 12.12, 9.69, 2.72, 7.21, 0.62], 25: [28.72, 12.63, 10.1, 2.83, 7.51, 0.64] },
    colors: [
      { n: 'blue/orange', c: ['#0B3A9C', '#FF6A00'] },
      { n: 'orange/black', c: ['#FF6A00', '#111111'] },
      { n: 'purple/white', c: ['#7E1FA0', '#FFFFFF'] },
      { n: 'bordeaux/royal', c: ['#6E2A3A', '#1C9BE0'] },
    ],
  },
};

// Vinger uten mål: en vanlig form for klassen (sideforhold og celler som er typiske for klassen), tydelig som standard.
// [flatt areal, flat spenn, projisert spenn], celler
const CLASS_SHAPE = {
  A: [[25, 11.2, 9.0], 38], B: [[25, 11.6, 9.2], 50], C: [[23, 12.0, 9.5], 62], D: [[22, 12.2, 9.6], 70],
  CCC: [[21, 12.4, 9.7], 90], T: [[40, 15.0, 12.0], 50], S: [[11, 6.6, 5.4], 26], M: [[16, 8.4, 6.8], 33], X: [[18, 9.3, 7.5], 46],
  P: [[25, 11.0, 9.0], 46],
};
const DEFAULT = [[24, 11.6, 9.2], 45];
const NEUTRAL = { n: 'Standard', c: ['#B8C4CC', '#56656F'], u: '#DDE3E7' };

const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9.]+/g, '');

/**
 * Formen og fargene for en vingetekst («Swing Mirage 2 RS 9.5 (Flash)»). Gir
 * { id, name, size, known, dims, cells, minChord, pattern, colors, color } der color er fargevalget som brukes:
 * pilotens eget (pick), et fargevalg som er nevnt i teksten, eller produsentens standard. known: målene er fra produsenten.
 * fix: rettede koblinger (som matchGlider), model: valgt modell (id i registeret), pick: navnet på et fargevalg eller egne farger { c, u }.
 */
export function shapeFor(text, { fix = null, pick = null, model: mid = null } = {}) {
  const g = matchGlider(text, fix);
  // Valgt modell fra Utstyr går foran koblingen av teksten. Størrelsen leses fortsatt av teksten.
  const m = mid && modelById(mid) ? { id: mid, size: g.id === mid ? g.size : g.size || null } : g;
  const model = m.id ? modelById(m.id) : null;
  const s = m.id ? SHAPES[m.id] : null;
  const name = model ? `${model.brand} ${model.model}` : '';
  if (!s) {
    const [dims, cells] = (model && CLASS_SHAPE[model.cls]) || DEFAULT;
    return { id: m.id || null, name, size: m.size || null, known: false, dims, cells, minChord: null, pattern: [], colors: [NEUTRAL], color: own(pick) || NEUTRAL, colorSrc: own(pick) ? 'egen' : 'ingen' };
  }
  const keys = Object.keys(s.sizes);
  const size = keys.find((k) => norm(k) === norm(m.size)) || s.def;
  const d = s.sizes[size] || [];
  const raw = String(text || '').toLowerCase();
  const named = s.colors.find((c) => raw.includes(c.n.toLowerCase()));
  const picked = typeof pick === 'string' ? s.colors.find((c) => c.n.toLowerCase() === pick.toLowerCase()) : own(pick);
  return {
    id: m.id, name, size, known: true, dims: [d[0], d[1], d[2] ?? null, d[3] ?? null, d[4] ?? null], cells: s.cells, minChord: d[5] ?? null,
    pattern: s.pattern || PATTERNS[s.design] || [], colors: s.colors, color: picked || named || s.colors[0], src: s.src,
    colorSrc: picked ? 'egen' : named ? 'navn' : 'standard',
  };
}
// Egne farger fra piloten: { c: [#rrggbb …], u } med gyldige farger
function own(p) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.c)) return null;
  const ok = (x) => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
  const c = p.c.filter(ok).slice(0, 4);
  return c.length ? { n: 'Egne farger', c, ...(ok(p.u) ? { u: p.u } : {}) } : null;
}

/** Et fargevalg fra piloten eller eieren: navnet på et av produsentens fargevalg, eller egne farger { c, u }. null = ugyldig. */
export function cleanPick(p) {
  if (typeof p === 'string') { const t = p.replace(/\s+/g, ' ').trim().slice(0, 60); return t || null; }
  const o = own(p);
  return o ? { c: o.c, ...(o.u ? { u: o.u } : {}) } : null;
}
// Nøkkelen for fargen på en klubbpilots vinge: piloten og vingeteksten (små bokstaver, uten ekstra mellomrom)
export const colorKey = (pilot, text) => pilot + '|' + String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
/** Fargene eieren har satt for klubbpilotenes vinger (app_kv «wings:colors» i hoveddatabasen). */
export async function wingColors(main) {
  const r = await main.prepare("SELECT value FROM app_kv WHERE key = 'wings:colors'").first().catch(() => null);
  try { return r ? JSON.parse(r.value) : {}; } catch { return {}; }
}
