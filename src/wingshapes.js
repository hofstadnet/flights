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
  // Ozone 2012–2021 (Buzz Z3–Z6, Delta, Rush, Swift, Alpina, Geo, Mojo, Element): vingen er delt i to farger. A dekker
  // den ene halvdelen og framkanten på den andre. Grensen går fra bakkanten midt på, på skrå ut mot tuppen, som en
  // fjellkam med en stripe (sone 2) og en tynn linje (sone 3) langs. Ikke speilet (sg).
  ozsplit: [
    { t: 'poly', sg: 1, z: 3, p: [[-0.05, 1.01], [0.0, 0.74], [0.07, 0.78], [0.16, 0.55], [0.24, 0.6], [0.38, 0.42], [0.47, 0.45], [0.64, 0.3], [0.79, 0.27], [1.01, 0.15], [1.01, 1.01]] },
    { t: 'seg', sg: 1, z: 1, w: 0.22, p: [[-0.08, 0.96], [-0.03, 0.7], [0.06, 0.73], [0.14, 0.5], [0.24, 0.55], [0.37, 0.37], [0.47, 0.4], [0.63, 0.25], [0.79, 0.22], [1.01, 0.1]] },
    { t: 'seg', sg: 1, z: 2, w: 0.04, p: [[-0.05, 1.01], [0.0, 0.74], [0.07, 0.78], [0.16, 0.55], [0.24, 0.6], [0.38, 0.42], [0.47, 0.45], [0.64, 0.3], [0.79, 0.27], [1.01, 0.15]] },
  ],
  // Nova 2008–2014 (Mentor 1–2, Ion 2, Factor 2): hovedfargen med et bånd langs bakkanten i aksentfargen, takket foran
  novate: [
    { t: 'poly', z: 1, p: [[0, 0.8], [0.12, 0.76], [0.2, 0.82], [0.32, 0.74], [0.42, 0.8], [0.55, 0.7], [0.65, 0.77], [0.78, 0.66], [0.88, 0.72], [1.01, 0.6], [1.01, 1.01], [0, 1.01]] },
  ],
  // Nova Mentor 3 og Ion 3: aksentfargen ut mot tuppene med en takket grense (lyn), og en lys stripe langs den
  novatips: [
    { t: 'poly', z: 1, p: [[0.5, -0.01], [0.42, 0.35], [0.55, 0.42], [0.47, 0.75], [0.6, 1.01], [1.01, 1.01], [1.01, -0.01]] },
    { t: 'seg', z: 2, w: 0.12, p: [[0.48, 0], [0.4, 0.35], [0.53, 0.42], [0.45, 0.75], [0.58, 1]] },
  ],
  // Nova Mentor 4 og Ion 4: et lyst bånd på skrå fra framkanten midt på ut mot bakkanten ved tuppen, med en aksentlinje
  novaband: [
    { t: 'seg', z: 1, w: 0.22, p: [[0.12, 0], [0.45, 0.45], [0.95, 1]] },
    { t: 'seg', z: 2, w: 0.07, p: [[0.2, 0], [0.52, 0.42], [1.01, 0.95]] },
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
  // Nova (tidligere modeller): mål fra produsentens tekniske data, farge og mønster fra produsentens bilde av modellen
  'nova.mentor': {
    cells: 53, def: 'M', design: 'novate', src: 'https://www.nova.eu/en/gliders/previous-gliders/mentor (28.12.2026)',
    sizes: { XXS: [21.68, 10.86, 8.61, 2.49, 6.62, 0.62], XS: [24, 11.42, 9.06, 2.6, 6.97, 0.65], S: [26.33, 11.96, 9.48, 2.72, 7.3, 0.68], M: [28.65, 12.48, 9.89, 2.84, 7.61, 0.71], L: [30.96, 12.97, 10.28, 2.95, 7.91, 0.74] },
    colors: [
      { n: 'Rød', c: ['#C81E2A', '#7E0F1C'], u: '#F4F4F4' },
    ],
  },
  'nova.mentor-2': {
    cells: 51, def: 'M', design: 'novate', src: 'https://www.nova.eu/en/gliders/previous-gliders/mentor-2 (28.12.2026)',
    sizes: { XXS: [21.68, 10.86, 8.46, 2.49, 6.27, 0.62], XS: [24, 11.42, 8.9, 2.6, 6.6, 0.65], S: [26.33, 11.96, 9.32, 2.72, 6.91, 0.68], M: [28.65, 12.48, 9.72, 2.84, 7.21, 0.71], L: [30.96, 12.97, 10.11, 2.95, 7.49, 0.74] },
    colors: [
      { n: 'Gul/oransje', c: ['#F5B800', '#F05A14'], u: '#F4F4F4' },
    ],
  },
  'nova.mentor-3': {
    cells: 51, def: 'M', design: 'novatips', src: 'https://www.nova.eu/en/gliders/previous-gliders/mentor-3 (28.12.2026)',
    sizes: { XXS: [21.68, 10.86, 8.46, 2.49, null, 0.62], XS: [24, 11.42, 8.9, 2.6, null, 0.65], S: [26.33, 11.96, 9.32, 2.72, null, 0.68], M: [28.65, 12.48, 9.72, 2.84, null, 0.71], L: [30.96, 12.97, 10.11, 2.95, null, 0.74] },
    colors: [
      { n: 'Rosa/blå', c: ['#E8336B', '#123E7A', '#FFFFFF'], u: '#F4F4F4' },
    ],
  },
  'nova.mentor-4': {
    cells: 55, def: 'M', design: 'novaband', src: 'https://www.nova.eu/en/gliders/previous-gliders/mentor-4 (28.12.2026)',
    sizes: { XS: [23.78, 11.36, 8.97, 2.59, 6.56, 0.63], S: [26.09, 11.89, 9.4, 2.71, 6.87, 0.66], M: [28.39, 12.41, 9.8, 2.83, 7.17, 0.69], L: [30.68, 12.9, 10.19, 2.94, 7.45, 0.72] },
    colors: [
      { n: 'Gull/oransje', c: ['#E0A21C', '#FFFFFF', '#F06A14'], u: '#F4F4F4' },
    ],
  },
  'nova.ion-2': {
    cells: 45, def: 'M', design: 'novate', src: 'https://www.nova.eu/en/gliders/previous-gliders/ion-2 (28.12.2026)',
    sizes: { XXS: [22.67, 10.77, 8.23, 2.63, 6.3, 0.65], XS: [25.05, 11.33, 8.65, 2.76, 6.62, 0.68], S: [27.28, 11.82, 9.06, 2.88, 6.91, 0.71], M: [29.6, 12.31, 9.4, 3, 7.2, 0.74], L: [32.02, 12.8, 9.78, 3.12, 7.49, 0.77] },
    colors: [
      { n: 'Gul/oransje', c: ['#F2C200', '#F0641E'], u: '#F4F4F4' },
    ],
  },
  'nova.ion-3': {
    cells: 49, def: 'M', design: 'novatips', src: 'https://www.nova.eu/en/gliders/previous-gliders/ion-3 (28.12.2026)',
    sizes: { XXS: [22.1, 10.61, 8.17, 2.56, 6.22, 0.74], XS: [24.59, 11.19, 8.62, 2.7, 6.56, 0.78], S: [26.99, 11.73, 8.99, 2.83, 6.89, 0.82], M: [29.44, 12.25, 9.39, 2.95, 7.18, 0.86], L: [32.06, 12.78, 9.8, 3.08, 7.49, 0.89] },
    colors: [
      { n: 'Blå/lime', c: ['#1F3FD0', '#9CD12A', '#FFFFFF'], u: '#F4F4F4' },
    ],
  },
  'nova.ion-4': {
    cells: null, def: 'M', design: 'novaband', src: 'https://www.nova.eu/en/gliders/previous-gliders/ion-4 (28.12.2026)',
    sizes: { XS: [24.31, 11.21, 8.44, 2.7, 6.57, 0.63], S: [26.69, 11.72, 8.82, 2.83, 6.87, 0.66], M: [29.12, 12.24, 9.22, 2.95, 7.17, 0.68], L: [31.71, 12.78, 9.62, 3.08, 7.49, 0.71] },
    colors: [
      { n: 'Petrol/gul', c: ['#139A9A', '#FFFFFF', '#F2D40C'], u: '#F4F4F4' },
    ],
  },
  'nova.factor-2': {
    cells: 63, def: 'M', design: 'novate', src: 'https://www.nova.eu/en/gliders/previous-gliders/factor-2 (28.12.2026)',
    sizes: { XS: [21.83, 11.47, 8.78, 2.38, 6.64, 0.6], S: [24.3, 12.1, 9.27, 2.52, 7.01, 0.64], M: [26.36, 12.61, 9.65, 2.62, 7.3, 0.66], L: [28.79, 13.17, 10.09, 2.74, 7.63, 0.69] },
    colors: [
      { n: 'Oransje', c: ['#F25A1E', '#B8350E'], u: '#F4F4F4' },
    ],
  },

  // Ozone 2012–2021: delt i to farger (fargebildene på modellsidene). Fargekoden er sonene A, stripe, linje, B.
  'ozone.buzz-z3': {
    cells: 45, def: 'MS', design: 'ozsplit', src: OZ + 'buzz-z3 (28.12.2026)',
    sizes: { XS: [22.2, 10.69, 8.47, 2.63], S: [24.1, 11.14, 8.82, 2.74], MS: [25.8, 11.52, 9.13, 2.83], ML: [27.3, 11.85, 9.39, 2.92], L: [29.3, 12.28, 9.73, 3.02], XL: [31.8, 12.79, 10.13, 3.15] },
    colors: [
      { n: 'OWWM', c: ['#FF9204', '#FFFFFF', '#FFFFFF', '#6B232E'], u: '#F4F4F4' },
      { n: 'LWWA', c: ['#0697DE', '#FFFFFF', '#FFFFFF', '#506D85'], u: '#F4F4F4' },
      { n: 'AWWR', c: ['#506D85', '#FFFFFF', '#FFFFFF', '#FE0006'], u: '#F4F4F4' },
    ],
  },
  'ozone.buzz-z4': {
    cells: 45, def: 'MS', design: 'ozsplit', src: OZ + 'buzz-z4 (28.12.2026)',
    sizes: { XS: [22.2, 10.69, 8.47, 2.63], S: [24.1, 11.14, 8.82, 2.74], MS: [25.8, 11.52, 9.13, 2.83], ML: [27.3, 11.85, 9.39, 2.92], L: [29.3, 12.28, 9.73, 3.02], XL: [31.8, 12.79, 10.13, 3.15] },
    colors: [
      { n: 'CWWH', c: ['#178722', '#FFFFFF', '#FFFFFF', '#C6F42B'], u: '#F4F4F4' },
      { n: 'HWWA', c: ['#C6F42B', '#FFFFFF', '#FFFFFF', '#506D85'], u: '#F4F4F4' },
      { n: 'RWWM', c: ['#FE0006', '#FFFFFF', '#FFFFFF', '#6B232E'], u: '#F4F4F4' },
      { n: 'MWWU', c: ['#6B232E', '#FFFFFF', '#FFFFFF', '#FFCB00'], u: '#F4F4F4' },
    ],
  },
  'ozone.buzz-z5': {
    cells: 48, def: 'MS', design: 'ozsplit', src: OZ + 'buzz-z5 (28.12.2026)',
    sizes: { XS: [22.2, 10.69, 8.23, 2.63], S: [24.1, 11.14, 8.57, 2.74], MS: [25.8, 11.52, 8.87, 2.84], ML: [27.3, 11.85, 9.12, 2.92], L: [29, 12.22, 9.4, 3.01], XL: [31.3, 12.71, 9.78, 3.13] },
    colors: [
      { n: 'BWKH', c: ['#1900D2', '#FFFFFF', '#000000', '#C6F42B'], u: '#F4F4F4' },
      { n: 'HWHC', c: ['#C6F42B', '#FFFFFF', '#C6F42B', '#178722'], u: '#F4F4F4' },
      { n: 'PWLB', c: ['#9501D0', '#FFFFFF', '#0697DE', '#1900D2'], u: '#F4F4F4' },
      { n: 'RYWO', c: ['#FE0006', '#FFFD36', '#FFFFFF', '#FF9304'], u: '#F4F4F4' },
    ],
  },
  'ozone.buzz-z6': {
    cells: 48, def: 'MS', design: 'ozsplit', src: OZ + 'buzz-z6 (28.12.2026)',
    sizes: { XS: [22.2, 10.69, 8.23, 2.63], S: [24.1, 11.14, 8.57, 2.74], MS: [25.8, 11.52, 8.87, 2.84], ML: [27.3, 11.85, 9.12, 2.92], L: [29, 12.22, 9.4, 3.01], XL: [31.3, 12.71, 9.78, 3.13] },
    colors: [
      { n: 'IGWH', c: ['#008AB5', '#73866F', '#FFFFFF', '#C6F42B'], u: '#F4F4F4' },
      { n: 'AGWI', c: ['#506D85', '#73866F', '#FFFFFF', '#008AB5'], u: '#F4F4F4' },
      { n: 'TGWP', c: ['#EB349D', '#73866F', '#FFFFFF', '#9501D0'], u: '#F4F4F4' },
      { n: 'RYWO', c: ['#FE0006', '#FFFD36', '#FFFFFF', '#FF9304'], u: '#F4F4F4' },
    ],
  },
  'ozone.delta-2': {
    cells: 62, def: 'MS', design: 'ozsplit', src: OZ + 'delta-2 (28.12.2026)',
    sizes: { XS: [21.1, 11.3, 8.9, 2.35], S: [23.1, 11.8, 9.3, 2.45], MS: [24.4, 12.1, 9.5, 2.52], ML: [25.7, 12.5, 9.8, 2.59], L: [27.3, 12.8, 10.1, 2.67], XL: [30, 13.5, 10.6, 2.8] },
    colors: [
      { n: 'KWWL', c: ['#000000', '#FFFFFF', '#FFFFFF', '#0697DE'], u: '#F4F4F4' },
      { n: 'KWWH', c: ['#000000', '#FFFFFF', '#FFFFFF', '#C6F42B'], u: '#F4F4F4' },
      { n: 'AWWO', c: ['#506D85', '#FFFFFF', '#FFFFFF', '#FF9204'], u: '#F4F4F4' },
      { n: 'RYYO', c: ['#FE0006', '#FFFD36', '#FFFD36', '#FF9204'], u: '#F4F4F4' },
    ],
  },
  'ozone.delta-3': {
    cells: 66, def: 'MS', design: 'ozsplit', src: OZ + 'delta-3 (28.12.2026)',
    sizes: { XS: [20, 10.97, 8.67, 2.3], S: [21.9, 11.46, 9.06, 2.41], MS: [23.1, 11.78, 9.31, 2.48], ML: [24.4, 12.11, 9.56, 2.54], L: [25.9, 12.47, 9.85, 2.62], XL: [28.5, 13.08, 10.33, 2.75] },
    colors: [
      { n: 'BHBL', c: ['#1900D2', '#C6F42B', '#1900D2', '#0697DE'], u: '#F4F4F4' },
      { n: 'HKHP', c: ['#C6F42B', '#000000', '#C6F42B', '#9501D0'], u: '#F4F4F4' },
      { n: 'WKWG', c: ['#FFFFFF', '#000000', '#FFFFFF', '#73866F'], u: '#F4F4F4' },
      { n: 'CYCH', c: ['#178722', '#FFFD36', '#178722', '#C6F42B'], u: '#F4F4F4' },
      { n: 'YRYR', c: ['#FFFD36', '#FE0006', '#FFFD36', '#FE0006'], u: '#F4F4F4' },
    ],
  },
  'ozone.delta-4': {
    cells: 66, def: 'MS', design: 'ozsplit', src: OZ + 'delta-4 (28.12.2026)',
    sizes: { XS: [19.3, 10.81, 8.52, 2.25], S: [21.7, 11.46, 9.04, 2.38], MS: [23.1, 11.83, 9.33, 2.46], ML: [24.4, 12.16, 9.59, 2.53], L: [25.7, 12.47, 9.84, 2.6], XL: [27.6, 12.92, 10.19, 2.69] },
    colors: [
      { n: 'AKWT', c: ['#506D85', '#000000', '#FFFFFF', '#EB349D'], u: '#F4F4F4' },
      { n: 'HGWC', c: ['#C6F42B', '#73866F', '#FFFFFF', '#178722'], u: '#F4F4F4' },
      { n: 'OKYA', c: ['#FF9304', '#000000', '#FFFD36', '#506D85'], u: '#F4F4F4' },
      { n: 'AGYR', c: ['#506D85', '#73866F', '#FFFD36', '#FE0006'], u: '#F4F4F4' },
    ],
  },
  'ozone.rush-3': {
    cells: null, def: null, design: 'ozsplit', src: OZ + 'rush-3 (28.12.2026)',
    sizes: {  },
    colors: [
      { n: 'AWWM', c: ['#506D85', '#FFFFFF', '#FFFFFF', '#6B232E'], u: '#F4F4F4' },
      { n: 'AWWL', c: ['#506D85', '#FFFFFF', '#FFFFFF', '#0697DE'], u: '#F4F4F4' },
      { n: 'AWWR', c: ['#506D85', '#FFFFFF', '#FFFFFF', '#FE0006'], u: '#F4F4F4' },
      { n: 'AWWY', c: ['#506D85', '#FFFFFF', '#FFFFFF', '#FFFD36'], u: '#F4F4F4' },
    ],
  },
  'ozone.rush-4': {
    cells: 57, def: 'MS', design: 'ozsplit', src: OZ + 'rush-4 (28.12.2026)',
    sizes: { XS: [21.4, 10.09, 8.55, 2.47], S: [23.8, 11.51, 9.02, 2.61], MS: [25.1, 11.82, 9.27, 2.68], ML: [26.5, 12.13, 9.51, 2.75], L: [28.1, 12.48, 9.78, 2.83], XL: [30.8, 13.08, 10.25, 2.97] },
    colors: [
      { n: 'LKKH', c: ['#0697DE', '#000000', '#000000', '#C6F42B'], u: '#F4F4F4' },
      { n: 'PKKL', c: ['#9502D0', '#000000', '#000000', '#0697DE'], u: '#F4F4F4' },
      { n: 'CKKH', c: ['#178722', '#000000', '#000000', '#C6F42B'], u: '#F4F4F4' },
      { n: 'OKKP', c: ['#FF9204', '#000000', '#000000', '#9502D0'], u: '#F4F4F4' },
      { n: 'RYYO', c: ['#FE0006', '#FFFD36', '#FFFD36', '#FF9204'], u: '#F4F4F4' },
    ],
  },
  'ozone.rush-5': {
    cells: 57, def: 'MS', design: 'ozsplit', src: OZ + 'rush-5 (28.12.2026)',
    sizes: { XS: [21.41, 10.9, 8.55, 2.47], S: [23.86, 11.51, 9.02, 2.61], MS: [25.16, 11.81, 9.27, 2.68], ML: [26.5, 12.13, 9.51, 2.75], L: [28.06, 12.48, 9.78, 2.83], XL: [30.81, 13.08, 10.25, 2.97] },
    colors: [
      { n: 'HGKL', c: ['#C6F42B', '#73866F', '#000000', '#0697DE'], u: '#F4F4F4' },
      { n: 'PWKT', c: ['#9501D0', '#FFFFFF', '#000000', '#EB349D'], u: '#F4F4F4' },
      { n: 'UYAI', c: ['#FFCB00', '#FFFD36', '#506D85', '#008AB5'], u: '#F4F4F4' },
      { n: 'MYKR', c: ['#6B232E', '#FFFD36', '#000000', '#FE0006'], u: '#F4F4F4' },
      { n: 'RWKY', c: ['#FE0006', '#FFFFFF', '#000000', '#FFFD36'], u: '#F4F4F4' },
    ],
  },
  'ozone.swift': {
    cells: null, def: null, design: 'ozsplit', src: OZ + 'swift (28.12.2026)',
    sizes: {  },
    colors: [
      { n: 'OWRW', c: ['#FF9204', '#FFFFFF', '#FE0006', '#FFFFFF'], u: '#F4F4F4' },
      { n: 'WWMO', c: ['#FFFFFF', '#FFFFFF', '#6B232E', '#FF9204'], u: '#F4F4F4' },
      { n: 'MWWL', c: ['#6B232E', '#FFFFFF', '#FFFFFF', '#0697DE'], u: '#F4F4F4' },
    ],
  },
  'ozone.swift-4': {
    cells: 57, def: 'MS', design: 'ozsplit', src: OZ + 'swift-4 (28.12.2026)',
    sizes: { XS: [21.4, 10.9, 8.55, 2.47], S: [23.8, 11.51, 9.02, 2.61], MS: [25.1, 11.82, 9.27, 2.68], ML: [26.5, 12.13, 9.51, 2.75], L: [28.1, 12.48, 9.78, 2.83] },
    colors: [
      { n: 'HWHL', c: ['#C6F42B', '#FFFFFF', '#C6F42B', '#0697DE'], u: '#F4F4F4' },
      { n: 'RWRO', c: ['#FE0006', '#FFFFFF', '#FE0006', '#FF9304'], u: '#F4F4F4' },
      { n: 'LWLP', c: ['#0697DE', '#FFFFFF', '#0697DE', '#9501D0'], u: '#F4F4F4' },
      { n: 'MWMR', c: ['#6B232E', '#FFFFFF', '#6B232E', '#FE0006'], u: '#F4F4F4' },
      { n: 'BWBL', c: ['#1900D2', '#FFFFFF', '#1900D2', '#0697DE'], u: '#F4F4F4' },
    ],
  },
  'ozone.swift-5': {
    cells: 57, def: 'MS', design: 'ozsplit', src: OZ + 'swift-5 (28.12.2026)',
    sizes: { XS: [21.41, 10.9, 8.55, 2.47], S: [23.86, 11.51, 9.02, 2.61], MS: [25.16, 11.81, 9.27, 2.68], ML: [26.5, 12.13, 9.51, 2.75], L: [28.06, 12.48, 9.78, 2.83] },
    colors: [
      { n: 'LOWR', c: ['#0697DE', '#FF9304', '#FFFFFF', '#FE0006'], u: '#F4F4F4' },
      { n: 'LOWW', c: ['#0697DE', '#FF9304', '#FFFFFF', '#FFFFFF'], u: '#F4F4F4' },
      { n: 'YOWP', c: ['#FFFD36', '#FF9304', '#FFFFFF', '#9501D0'], u: '#F4F4F4' },
      { n: 'LOWP', c: ['#0697DE', '#FF9304', '#FFFFFF', '#9501D0'], u: '#F4F4F4' },
      { n: 'RYRO', c: ['#FE0006', '#FFFD36', '#FE0006', '#FF9304'], u: '#F4F4F4' },
      { n: 'POWY', c: ['#9501D0', '#FF9304', '#FFFFFF', '#FFFD36'], u: '#F4F4F4' },
    ],
  },
  'ozone.alpina-2': {
    cells: 62, def: 'MS', design: 'ozsplit', src: OZ + 'alpina-2 (28.12.2026)',
    sizes: { XS: [21.1, 11.3, 8.9, 2.35], S: [23.1, 11.8, 9.3, 2.45], MS: [24.4, 12.1, 9.5, 2.52], ML: [25.7, 12.5, 9.8, 2.59], L: [27.3, 12.8, 10.1, 2.67] },
    colors: [
      { n: 'AWWH', c: ['#506D85', '#FFFFFF', '#FFFFFF', '#C6F42B'], u: '#F4F4F4' },
      { n: 'AWWO', c: ['#506D85', '#FFFFFF', '#FFFFFF', '#FF9204'], u: '#F4F4F4' },
      { n: 'AWWR', c: ['#506D85', '#FFFFFF', '#FFFFFF', '#FE0006'], u: '#F4F4F4' },
      { n: 'OWWH', c: ['#FF9204', '#FFFFFF', '#FFFFFF', '#C6F42B'], u: '#F4F4F4' },
      { n: 'RHHO', c: ['#FE0006', '#C6F42B', '#C6F42B', '#FF9204'], u: '#F4F4F4' },
    ],
  },
  'ozone.alpina-3': {
    cells: 66, def: 'MS', design: 'ozsplit', src: OZ + 'alpina-3 (28.12.2026)',
    sizes: { XS: [20, 10.97, 8.67, 2.3], S: [21.9, 11.46, 9.06, 2.41], MS: [23.1, 11.78, 9.31, 2.48], ML: [24.4, 12.11, 9.56, 2.54], L: [25.9, 12.47, 9.85, 2.62] },
    colors: [
      { n: 'WAKL', c: ['#FFFFFF', '#506D85', '#000000', '#0697DE'], u: '#F4F4F4' },
      { n: 'CHKY', c: ['#178722', '#C6F42B', '#000000', '#FFFD36'], u: '#F4F4F4' },
      { n: 'TWPR', c: ['#EB349D', '#FFFFFF', '#9501D0', '#FE0006'], u: '#F4F4F4' },
      { n: 'LHAP', c: ['#0697DE', '#C6F42B', '#506D85', '#9501D0'], u: '#F4F4F4' },
      { n: 'RYMO', c: ['#FE0006', '#FFFD36', '#6B232E', '#FF9304'], u: '#F4F4F4' },
    ],
  },
  'ozone.alpina-4': {
    cells: 66, def: 'MS', design: 'ozsplit', src: OZ + 'alpina-4 (28.12.2026)',
    sizes: { XS: [19.3, 10.81, 8.52, 2.25], S: [21.7, 11.46, 9.04, 2.38], MS: [23.1, 11.83, 9.33, 2.46], ML: [24.4, 12.16, 9.59, 2.53], L: [25.7, 12.47, 9.84, 2.6] },
    colors: [
      { n: 'RPYR', c: ['#FE0006', '#9502D0', '#FFFD36', '#FE0006'], u: '#F4F4F4' },
      { n: 'WLPW', c: ['#FFFFFF', '#0697DE', '#9502D0', '#FFFFFF'], u: '#F4F4F4' },
      { n: 'YOPY', c: ['#FFFD36', '#FF9304', '#9502D0', '#FFFD36'], u: '#F4F4F4' },
      { n: 'HALH', c: ['#C6F42B', '#506D85', '#0697DE', '#C6F42B'], u: '#F4F4F4' },
    ],
  },
  'ozone.geo-5': {
    cells: 48, def: 'MS', design: 'ozsplit', src: OZ + 'geo-5 (28.12.2026)',
    sizes: { XS: [22.2, 10.69, 8.23, 2.63], S: [24.1, 11.14, 8.57, 2.74], MS: [25.8, 11.52, 8.87, 2.84], ML: [27.3, 11.85, 9.12, 2.92], L: [29, 12.22, 9.4, 3.01] },
    colors: [
      { n: 'MHMR', c: ['#6B232E', '#C6F42B', '#6B232E', '#FE0006'], u: '#F4F4F4' },
      { n: 'LHLP', c: ['#0697DE', '#C6F42B', '#0697DE', '#9501D0'], u: '#F4F4F4' },
      { n: 'CHCY', c: ['#178722', '#C6F42B', '#178722', '#FFFD36'], u: '#F4F4F4' },
      { n: 'BHBL', c: ['#1900D2', '#C6F42B', '#1900D2', '#0697DE'], u: '#F4F4F4' },
      { n: 'OHMR', c: ['#FF9304', '#C6F42B', '#6B232E', '#FE0006'], u: '#F4F4F4' },
    ],
  },
  'ozone.geo-6': {
    cells: 48, def: 'MS', design: 'ozsplit', src: OZ + 'geo-6 (28.12.2026)',
    sizes: { XS: [22.2, 10.69, 8.23, 2.63], S: [24.1, 11.14, 8.57, 2.74], MS: [25.8, 11.52, 8.87, 2.84], ML: [27.3, 11.85, 9.12, 2.92], L: [29, 12.22, 9.4, 3.01] },
    colors: [
      { n: 'LRYR', c: ['#0697DE', '#FE0006', '#FFFD36', '#FE0006'], u: '#F4F4F4' },
      { n: 'ALWL', c: ['#506D85', '#0697DE', '#FFFFFF', '#0697DE'], u: '#F4F4F4' },
      { n: 'PWLY', c: ['#9501D0', '#FFFFFF', '#0697DE', '#FFFD36'], u: '#F4F4F4' },
      { n: 'HLWL', c: ['#C6F42B', '#0697DE', '#FFFFFF', '#0697DE'], u: '#F4F4F4' },
      { n: 'OROR', c: ['#FF9304', '#FE0006', '#FF9304', '#FE0006'], u: '#F4F4F4' },
      { n: 'AUAH', c: ['#506D85', '#FFCB00', '#506D85', '#C6F42B'], u: '#F4F4F4' },
    ],
  },
  'ozone.mojo-5': {
    cells: 40, def: 'M', design: 'ozsplit', src: OZ + 'mojo-5 (28.12.2026)',
    sizes: { XS: [22, 10.39, 8.05, 2.72], S: [23.9, 10.83, 8.39, 2.83], M: [26, 11.29, 8.75, 2.95], L: [28.3, 11.77, 9.12, 3.08], XL: [30.7, 12.27, 9.51, 3.21] },
    colors: [
      { n: 'CWH', c: ['#178722', '#FFFFFF', '#FFFFFF', '#C6F42B'], u: '#F4F4F4' },
      { n: 'PWL', c: ['#9501D0', '#FFFFFF', '#FFFFFF', '#0697DE'], u: '#F4F4F4' },
      { n: 'MWR', c: ['#6B232E', '#FFFFFF', '#FFFFFF', '#FE0006'], u: '#F4F4F4' },
      { n: 'HWL', c: ['#C6F42B', '#FFFFFF', '#FFFFFF', '#0697DE'], u: '#F4F4F4' },
      { n: 'RYO', c: ['#FE0006', '#FFFD36', '#FFFD36', '#FF9304'], u: '#F4F4F4' },
    ],
  },
  'ozone.element-2': {
    cells: 35, def: 'M', design: 'ozsplit', src: OZ + 'element-2 (28.12.2026)',
    sizes: { XXS: [19.05, 9.29, 7.62, 2.54], XS: [22.89, 10.2, 8.8, 2.79], S: [25, 10.6, 9.3, 2.91], M: [27.5, 11.1, 9.6, 3.06], L: [30.2, 11.7, 10, 3.2] },
    colors: [
      { n: 'BWWG', c: ['#1900D2', '#FFFFFF', '#FFFFFF', '#73866F'], u: '#F4F4F4' },
      { n: 'OWWY', c: ['#FF9204', '#FFFFFF', '#FFFFFF', '#FFFD36'], u: '#F4F4F4' },
      { n: 'MWWO', c: ['#6B232E', '#FFFFFF', '#FFFFFF', '#FF9204'], u: '#F4F4F4' },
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
  const keys = Object.keys(s.sizes || {});
  const size = keys.find((k) => norm(k) === norm(m.size)) || s.def;
  // Uten mål fra produsenten (bare fargene er kjent) brukes standardformen for klassen
  const d = (s.sizes || {})[size] || [...((model && CLASS_SHAPE[model.cls]) || DEFAULT)[0]];
  const raw = String(text || '').toLowerCase();
  const named = s.colors.find((c) => raw.includes(c.n.toLowerCase()));
  const picked = typeof pick === 'string' ? s.colors.find((c) => c.n.toLowerCase() === pick.toLowerCase()) : own(pick);
  return {
    id: m.id, name, size: keys.length ? size : m.size || null, known: !!(s.sizes || {})[size], dims: [d[0], d[1], d[2] ?? null, d[3] ?? null, d[4] ?? null], cells: s.cells || ((model && CLASS_SHAPE[model.cls]) || DEFAULT)[1], minChord: d[5] ?? null,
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
