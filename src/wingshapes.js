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
import { figureFromName } from './firstnames.js';

// Mønstre som flere modeller deler
export const PATTERNS = {
  // Ozone Zeolite 2: en Y midt på med stammen bak til bakkanten, to striper fra framkanten ved en tredjedel av spennet
  // som deler seg bakover, og en stripe langs bakkanten ytterst mot tuppen. Snudd 29.12. etter Ozones bilde ovenfra
  // og eierens flybilde: i Ozones 3/4-bilder er den indre kanten av buen framkanten.
  zeolite: [
    { t: 'seg', z: 1, w: 0.15, p: [[0.035, 1], [0.035, 0.85], [0.19, 0.59]] },
    { t: 'seg', z: 1, w: 0.15, p: [[0.52, 0], [0.52, 0.26], [0.41, 0.54]] },
    { t: 'seg', z: 1, w: 0.15, p: [[0.6, 0], [0.6, 0.23], [0.69, 0.6]] },
    { t: 'seg', z: 1, w: 0.15, p: [[0.84, 0.88], [0.985, 0.93]] },
  ],
  // Ozone 2022– (Rush 6, Buzz Z7, Zeno 2, Photon): hovedfarge med en kort bit i farge 2 og 3 ved bakkanten nær
  // midten, et bredt bånd i farge 2 midt i korden ut til omtrent halve spennet og en tynn stripe foran det, og et
  // trappet bånd i farge 3 bak midt i korden ytterst mot tuppen. Speilet. Etter Ozones fargetegninger og flybilder.
  ozswoosh: [
    { t: 'box', z: 2, a: [0.03, 0.09], v: [0.72, 1.01] },
    { t: 'poly', z: 1, p: [[0.1, 1.01], [0.1, 0.5], [0.42, 0.46], [0.46, 0.62], [0.2, 0.66], [0.17, 1.01]] },
    { t: 'seg', z: 1, w: 0.1, p: [[0.16, 0.36], [0.4, 0.33], [0.62, 0.38]] },
    { t: 'poly', z: 2, p: [[0.55, 0.48], [0.7, 0.44], [0.72, 0.52], [0.84, 0.5], [0.86, 0.6], [0.96, 0.6], [1.01, 0.62], [1.01, 0.95], [0.9, 0.92], [0.88, 0.82], [0.75, 0.82], [0.73, 0.74], [0.57, 0.74]] },
  ],
  // Ozone Alpina 4: én hovedfarge med et bølget bånd langs spennet (farge 2), med en spiss mot bakkanten midt på og en
  // mot framkanten på hver halvdel, og en smal stripe (farge 3) langs baksiden av båndet. Speilet. Etter Ozones
  // tegning på modellsiden.
  alpina4: [
    { t: 'poly', z: 1, p: [[-0.01, 0.88], [0.03, 0.75], [0.08, 0.6], [0.2, 0.52], [0.36, 0.48], [0.46, 0.44], [0.52, 0.34], [0.55, 0.2], [0.58, 0.34], [0.66, 0.44], [0.8, 0.48], [1.01, 0.5], [1.01, 0.3], [0.8, 0.28], [0.66, 0.24], [0.58, 0.14], [0.55, 0], [0.52, 0.14], [0.46, 0.24], [0.36, 0.28], [0.2, 0.32], [0.08, 0.4], [0.03, 0.55], [-0.01, 0.68]] },
    { t: 'seg', z: 2, w: 0.06, p: [[-0.01, 0.88], [0.03, 0.75], [0.08, 0.6], [0.2, 0.52], [0.36, 0.48], [0.46, 0.44], [0.52, 0.34], [0.55, 0.2], [0.58, 0.34], [0.66, 0.44], [0.8, 0.48], [1.01, 0.5]] },
  ],
  // Ozone 2012–2021 (Buzz Z3–Z6, Delta, Rush, Swift, Alpina 2–3, Geo, Mojo, Element): A (sone 1) dekker framkanten og B
  // (sone 4) bakkanten, likt på begge halvdeler. B er bredest midt på (med et hakk) og smalner mot
  // tuppene. En bred stripe (sone 2) ligger foran grensen og en tynn linje (sone 3) i den. Kontrollert mot flybilder.
  ozsplit: [
    { t: 'poly', z: 3, p: [[-0.01, 1.01], [-0.01, 0.48], [0.04, 0.52], [0.08, 0.62], [0.14, 0.58], [0.25, 0.64], [0.4, 0.68], [0.55, 0.74], [0.7, 0.8], [0.85, 0.85], [1.01, 0.88], [1.01, 1.01]] },
    { t: 'seg', z: 1, w: 0.22, p: [[-0.01, 0.41], [0.04, 0.45], [0.08, 0.55], [0.14, 0.51], [0.25, 0.57], [0.4, 0.61], [0.55, 0.67], [0.7, 0.73], [0.85, 0.78], [1.01, 0.81]] },
    { t: 'seg', z: 2, w: 0.04, p: [[-0.01, 0.48], [0.04, 0.52], [0.08, 0.62], [0.14, 0.58], [0.25, 0.64], [0.4, 0.68], [0.55, 0.74], [0.7, 0.8], [0.85, 0.85], [1.01, 0.88]] },
  ],
  // Ozone Mantra M6: sone 4 langs bakkanten, smal midt på og bredere mot tuppene, så en tynn lys linje (sone 3), et
  // svart felt (sone 2) med bølget forkant og spisser framover, og sone 1 resten (framkanten). Speilet. Etter fargebildene fra Ozone.
  mantra6: [
    { t: 'poly', z: 3, p: [[-0.01, 1.01], [-0.01, 0.8], [0.2, 0.78], [0.4, 0.73], [0.55, 0.67], [0.65, 0.61], [0.75, 0.54], [0.85, 0.47], [1.01, 0.4], [1.01, 1.01]] },
    { t: 'poly', z: 1, p: [[-0.01, 0.775], [0.2, 0.755], [0.4, 0.705], [0.55, 0.645], [0.65, 0.585], [0.75, 0.515], [0.85, 0.445], [1.01, 0.375], [1.01, 0.31], [0.83, 0.4], [0.79, 0.35], [0.75, 0.45], [0.62, 0.54], [0.58, 0.48], [0.55, 0.58], [0.38, 0.64], [0.34, 0.56], [0.3, 0.66], [0.2, 0.69], [-0.01, 0.71]] },
    { t: 'seg', z: 2, w: 0.025, p: [[-0.01, 0.79], [0.2, 0.77], [0.4, 0.72], [0.55, 0.66], [0.65, 0.6], [0.75, 0.53], [0.85, 0.46], [1.01, 0.39]] },
  ],
  // Nova 2008–2014 (Mentor 1–2, Ion 2, Factor 2): hovedfargen med et bånd langs bakkanten i aksentfargen, takket foran
  novate: [
    { t: 'poly', z: 1, p: [[0, 0.8], [0.12, 0.76], [0.2, 0.82], [0.32, 0.74], [0.42, 0.8], [0.55, 0.7], [0.65, 0.77], [0.78, 0.66], [0.88, 0.72], [1.01, 0.6], [1.01, 1.01], [0, 1.01]] },
  ],
  // Nova Factor 2: et bånd i farge 2 langs framkanten, smalt midt på og bredere ut mot tuppene med to takker bakover,
  // og en smal stripe i farge 3 langs grensen. Likt på begge halvdeler. Etter fargetegningen fra Nova.
  factor2: [
    { t: 'poly', z: 1, p: [[-0.01, -0.01], [-0.01, 0.08], [0.3, 0.09], [0.55, 0.12], [0.66, 0.15], [0.7, 0.32], [0.72, 0.2], [0.78, 0.4], [0.8, 0.26], [0.88, 0.24], [0.96, 0.16], [1.01, 0.1], [1.01, -0.01]], s: 'tb' },
    { t: 'seg', z: 2, w: 0.05, p: [[-0.01, 0.11], [0.3, 0.12], [0.55, 0.15], [0.66, 0.18], [0.7, 0.35], [0.72, 0.23], [0.78, 0.43], [0.8, 0.29], [0.88, 0.27], [0.96, 0.19], [1.01, 0.13]] },
  ],
  // Nova 2008 (Factor): som novate, med en stripe i farge 3 langs den takkede grensen
  novateline: [
    { t: 'poly', z: 1, p: [[0, 0.8], [0.12, 0.76], [0.2, 0.82], [0.32, 0.74], [0.42, 0.8], [0.55, 0.7], [0.65, 0.77], [0.78, 0.66], [0.88, 0.72], [1.01, 0.6], [1.01, 1.01], [0, 1.01]] },
    { t: 'seg', z: 2, w: 0.05, p: [[0, 0.79], [0.12, 0.75], [0.2, 0.81], [0.32, 0.73], [0.42, 0.79], [0.55, 0.69], [0.65, 0.76], [0.78, 0.65], [0.88, 0.71], [1.01, 0.59]] },
  ],
  // Swing Spitfire 2: hovedfargen over det meste, et bånd i farge 2 langs framkanten som går bakover mot tuppen, en
  // tynn kant i farge 3 helt foran og et lyn i farge 3 nær tuppen. Etter fargetegningen fra Swing (Sun, Surf).
  spitbolt: [
    { t: 'poly', z: 1, p: [[-0.01, -0.01], [1.01, -0.01], [1.01, 0.75], [0.8, 0.5], [0.4, 0.32], [-0.01, 0.28]] },
    { t: 'box', z: 2, a: [-0.01, 1.01], v: [-0.01, 0.06] },
    { t: 'poly', z: 2, p: [[0.55, 0.42], [0.82, 0.5], [0.7, 0.55], [0.92, 0.72], [0.66, 0.6], [0.74, 0.56]] },
  ],
  // Advance Sigma 8: hvit framkant (farge 2) som blir bredere mot tuppen og ender i en pil bakover, med en tynn linje i
  // farge 3 langs grensen og resten i hovedfargen. Etter flybilder.
  sigma8: [
    { t: 'poly', z: 1, p: [[-0.01, -0.01], [1.01, -0.01], [1.01, 0.5], [0.86, 0.46], [0.9, 0.62], [0.74, 0.44], [0.4, 0.36], [-0.01, 0.34]] },
    { t: 'seg', z: 2, w: 0.025, p: [[-0.01, 0.35], [0.4, 0.37], [0.74, 0.45], [0.9, 0.63]] },
  ],
  // U-Turn Infinity 4: framkanten i farge 2 med flammer bakover mot hovedfargen, og en mørk kant i farge 3 langs
  // flammene. Etter fargetegningen fra U-Turn (Color 01–03).
  uturnflame: [
    { t: 'poly', z: 1, p: [[-0.01, -0.01], [1.01, -0.01], [1.01, 0.5], [0.9, 0.36], [0.86, 0.48], [0.74, 0.3], [0.68, 0.42], [0.55, 0.26], [0.48, 0.36], [0.35, 0.22], [0.28, 0.32], [0.15, 0.2], [0.08, 0.28], [-0.01, 0.18]] },
    { t: 'seg', z: 2, w: 0.03, p: [[-0.01, 0.19], [0.08, 0.29], [0.15, 0.21], [0.28, 0.33], [0.35, 0.23], [0.48, 0.37], [0.55, 0.27], [0.68, 0.43], [0.74, 0.31], [0.86, 0.49], [0.9, 0.37], [1.01, 0.51]] },
  ],
  // Niviuk Artik 3: hvit framkant (farge 2) som blir bredere mot tuppene, en stripe i farge 3 langs grensen og
  // hovedfargen bak. Etter flybilde i omtalen.
  artik3: [
    { t: 'poly', z: 1, p: [[-0.01, -0.01], [1.01, -0.01], [1.01, 0.8], [0.7, 0.58], [0.35, 0.48], [-0.01, 0.45]] },
    { t: 'seg', z: 2, w: 0.035, p: [[-0.01, 0.46], [0.35, 0.49], [0.7, 0.59], [1.01, 0.81]] },
  ],
  // Gradient Bright 4: hovedfargen over nesten alt, et smalt bånd i farge 2 helt foran og en tynn stripe i farge 3
  // bak båndet. Etter flybilder.
  gradband: [
    { t: 'box', z: 1, a: [-0.01, 1.01], v: [-0.01, 0.12] },
    { t: 'box', z: 2, a: [-0.01, 1.01], v: [0.12, 0.15] },
  ],
  // Nova 2015–2022 (Ion 5, Mentor 5, Mentor 7 Light): hovedfargen foran, et jevnt bånd i farge 2 langs bakkanten og en
  // tynn linje i farge 3 mellom dem. Etter bildene på Novas arkivsider.
  novateband: [
    { t: 'box', z: 1, a: [-0.01, 1.01], v: [0.74, 1.01] },
    { t: 'box', z: 2, a: [-0.01, 1.01], v: [0.7, 0.75] },
  ],
  // Advance Epsilon DLS: hovedfargen over midten, aksentfargen ut mot begge tuppene med skrå grense, og en lys bit
  // langs framkanten midt på. Etter fargesiden i produktpresentasjonen fra Advance.
  advdls: [
    { t: 'poly', z: 1, p: [[0.62, -0.01], [1.01, -0.01], [1.01, 1.01], [0.5, 1.01]] },
    { t: 'box', z: 2, a: [-0.01, 0.18], v: [-0.01, 0.05] },
  ],
  // Vril One: hvit V midt på framkanten med spissen mot bakkanten, et bånd i farge 2 utenfor V-en, og to vinkelstriper
  // (farge 1 og 2) fra framkanten midt på hver halvdel ut mot bakkanten ved tuppen. Hvit bakkant. Etter fargetegningen
  // fra Vril.
  vrilv: [
    { t: 'poly', z: 3, p: [[-0.01, 0.66], [0.5, 0.7], [1.01, 0.9], [1.01, 1.01], [-0.01, 1.01]] },
    { t: 'seg', z: 2, w: 0.08, p: [[0.56, -0.01], [0.62, 0.42], [1.01, 0.68]] },
    { t: 'seg', z: 1, w: 0.08, p: [[0.42, -0.01], [0.48, 0.55], [1.01, 0.84]] },
    { t: 'poly', z: 1, p: [[0.2, -0.01], [0.33, -0.01], [0.1, 1.01], [0.03, 1.01]] },
    { t: 'poly', z: 0, p: [[0.1, -0.01], [0.2, -0.01], [0.03, 1.01], [-0.01, 1.01]] },
    { t: 'poly', z: 3, p: [[-0.01, -0.01], [0.1, -0.01], [-0.01, 0.95]] },
  ],
  // Apco Force SP: framkanten i farge 1, smal midt på og bredere mot tuppene, et bånd i farge 2 bak den med et takket
  // hakk nær midten, og en tynn linje i farge 3 mot resten av vingen. Etter fargesidene fra Apco.
  apcoforce: [
    { t: 'poly', z: 2, p: [[-0.01, -0.01], [-0.01, 0.42], [0.12, 0.4], [0.16, 0.62], [0.22, 0.42], [0.5, 0.55], [0.8, 0.7], [1.01, 0.82], [1.01, -0.01]] },
    { t: 'seg', z: 3, w: 0.03, p: [[-0.01, 0.43], [0.12, 0.41], [0.16, 0.63], [0.22, 0.43], [0.5, 0.56], [0.8, 0.71], [1.01, 0.83]] },
    { t: 'poly', z: 1, p: [[-0.01, -0.01], [-0.01, 0.18], [0.5, 0.3], [1.01, 0.55], [1.01, -0.01]] },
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
  // Advance 2012–2022 (Alpha, Epsilon, Sigma, Iota, Xi): usymmetrisk, med aksentfargen bare på den ene tuppen (ikke
  // speilet) og framkanten i den tredje fargen. Kontrollert mot fargesidene i produktpresentasjonene fra Advance.
  advtips: [
    { t: 'poly', sg: 1, z: 1, p: [[-1.01, -0.01], [-0.48, -0.01], [-0.36, 1.01], [-1.01, 1.01]] },
    { t: 'box', z: 2, a: [0, 1.01], v: [-0.01, 0.08] },
  ],
  // Advance Alpha 5: et bredt bånd på skrå fra framkanten ved den ene tuppen til bakkanten ved den andre (ikke speilet)
  diag: [{ t: 'seg', sg: 1, z: 1, w: 0.7, p: [[-0.85, 0], [0.85, 1]] }],
  // En stripe langs framkanten, med en tynn linje bak (UP Summit 3)
  lestripe: [{ t: 'box', z: 1, a: [0, 1], v: [0.04, 0.12] }, { t: 'box', z: 2, a: [0, 1], v: [0.12, 0.15] }],
  // Bakre halvdel i aksentfargen (UP Kantega XC), eller fremre del (UP Trango X-Race)
  rearhalf: [{ t: 'box', z: 1, a: [0, 1], v: [0.5, 1.01] }],
  fronthalf: [{ t: 'box', z: 1, a: [0, 1], v: [-0.01, 0.4] }, { t: 'box', z: 2, a: [0, 1], v: [0.4, 0.43] }],
  // Independence Pioneer: bånd langs framkanten (farge 2), med en farget stripe og en mørk linje bak båndet
  pioneer: [
    { t: 'poly', z: 1, p: [[0, -0.01], [0, 0.35], [0.5, 0.33], [1.01, 0.25], [1.01, -0.01]] },
    { t: 'seg', z: 2, w: 0.1, p: [[0, 0.37], [0.5, 0.35], [1.01, 0.27]] },
    { t: 'seg', z: 3, w: 0.04, p: [[0, 0.395], [0.5, 0.375], [1.01, 0.295]] },
  ],
  // Swing Mistral 4: fremre halvdel i hovedfargen, bakre halvdel i farge 2, med en hvit stripe og en mørk linje mellom
  mistral4: [
    { t: 'box', z: 1, a: [-0.01, 1.01], v: [0.5, 1.01] },
    { t: 'box', z: 2, a: [-0.01, 1.01], v: [0.44, 0.475] },
    { t: 'box', z: 3, a: [-0.01, 1.01], v: [0.475, 0.5] },
  ],
  // Lys framkant med sagtenner bakover (Swing Mistral 7)
  lesaw: [
    { t: 'poly', z: 1, p: [[0, -0.01], [0, 0.42], [0.1, 0.32], [0.2, 0.42], [0.3, 0.32], [0.4, 0.42], [0.5, 0.32], [0.6, 0.42], [0.7, 0.32], [0.8, 0.42], [0.9, 0.32], [1.01, 0.42], [1.01, -0.01]] },
    { t: 'seg', z: 2, w: 0.05, p: [[0, 0.45], [0.1, 0.35], [0.2, 0.45], [0.3, 0.35], [0.4, 0.45], [0.5, 0.35], [0.6, 0.45], [0.7, 0.35], [0.8, 0.45], [0.9, 0.35], [1.01, 0.45]] },
  ],
  // Swing Mirage 2 RS: fargen 2 langs hele framkanten, den ene tuppen i farge 2 med en skrå stripe i farge 3, den andre
  // tuppen i farge 3. Ikke speilet (sg). Kontrollert mot produktbildene og bilder fra eieren (Flash, Nightshade).
  mirage2: [
    { t: 'poly', sg: 1, z: 1, p: [[-1.01, -0.01], [-1.01, 0.16], [1.01, 0.16], [1.01, -0.01]] },
    { t: 'poly', sg: 1, z: 1, p: [[0.6, -0.01], [0.5, 1.01], [1.01, 1.01], [1.01, -0.01]] },
    { t: 'seg', sg: 1, z: 2, w: 0.25, p: [[0.55, 1.02], [0.85, 0.12]] },
    { t: 'poly', sg: 1, z: 2, p: [[-1.01, 0.1], [-0.68, 0.1], [-0.55, 1.01], [-1.01, 1.01]] },
  ],
  // Gin Explorer: et rødt bånd langs framkanten over det meste av spennet, som slutter på skrå før tuppen. Etter
  // fargesiden i infopakken fra Gin.
  tipdiag: [{ t: 'poly', z: 1, p: [[0, -0.01], [0, 0.28], [0.55, 0.3], [0.78, 0.55], [0.86, 0.55], [0.7, -0.01]] }],
  // BGD (Adam, Epic, Cure): korte blokker i flere farger på tvers av cellene, og en hvit stripe på skrå over hele
  // spennet, fra framkanten ved den ene tuppen mot bakkanten ved den andre (ikke speilet). Etter bildene hos BGD.
  blocks: [
    { t: 'box', z: 1, a: [0.08, 0.2], v: [0, 0.45] }, { t: 'box', z: 2, a: [0.2, 0.3], v: [0.55, 1.01] },
    { t: 'box', z: 1, a: [0.36, 0.5], v: [0.5, 1.01] }, { t: 'box', z: 2, a: [0.44, 0.56], v: [0, 0.4] },
    { t: 'box', z: 1, a: [0.64, 0.76], v: [0, 0.5] }, { t: 'box', z: 2, a: [0.72, 0.86], v: [0.55, 1.01] },
    { t: 'box', z: 1, a: [0.88, 1.01], v: [0.3, 0.8] },
    { t: 'seg', sg: 1, z: 'u', w: 0.07, p: [[-1.01, 0.72], [0, 0.42], [1.01, 0.08]] },
  ],
  // BGD Magic: flammer inn fra bakkanten i aksentfargen
  flames: [
    { t: 'poly', z: 1, p: [[0.05, 1.01], [0.15, 0.5], [0.25, 1.01]] }, { t: 'poly', z: 1, p: [[0.3, 1.01], [0.42, 0.45], [0.52, 1.01]] },
    { t: 'poly', z: 1, p: [[0.57, 1.01], [0.68, 0.5], [0.78, 1.01]] }, { t: 'poly', z: 1, p: [[0.82, 1.01], [0.92, 0.55], [1.01, 1.01]] },
  ],
  // Skywalk Spice 2: lys framkant midt på, mørk flekk ved framkanten mot tuppene, og en mørk og en lys stripe langs
  // spennet på den ytre halvdelen (produsentens bilder)
  spice: [
    { t: 'poly', z: 1, p: [[0, -0.01], [0, 0.24], [0.4, 0.22], [0.55, 0.1], [0.62, -0.01]] },
    { t: 'poly', z: 2, p: [[0.55, -0.01], [0.5, 0.22], [0.62, 0.3], [1.01, 0.35], [1.01, -0.01]] },
    { t: 'seg', z: 2, w: 0.1, p: [[0.35, 0.3], [0.6, 0.42], [1.01, 0.48]] },
    { t: 'seg', z: 3, w: 0.1, p: [[0.42, 0.42], [0.62, 0.58], [1.01, 0.64]] },
  ],
  // Nova Bantam: hvit framkant og bakkant og et bredt petrolfelt midt i korden over hele spennet. Det hvite foran blir
  // bredere ut mot tuppene og det hvite bak smalere, så petrolfeltet ligger på skrå. Et limebånd går på tvers over hele
  // korden et stykke fra hver tupp, bredere innover der petrolen er, oppe og under. Undersiden er petrol. Etter produktbildet hos Nova: framkanten er den
  // indre kanten av buen der.
  bands: [
    { t: 'poly', z: 1, p: [[-0.01, 0.21], [0.5, 0.23], [1.01, 0.28], [1.01, 0.83], [0.5, 0.78], [-0.01, 0.74]] },
    { t: 'box', z: 2, a: [0.72, 0.83], v: [-0.01, 1.01], s: 'tb' },
    { t: 'box', z: 2, a: [0.67, 0.73], v: [0.26, 0.8], s: 'tb' },
  ],
  // Phi Sola UL: hvit, med ett smalt skrått felt på hver halvdel fra framkanten ut mot bakkanten nær tuppen, delt i tre
  // farger. Speilet. Etter fargetegningen fra Phi.
  solaul: [
    { t: 'poly', z: 1, p: [[0.45, 0.03], [0.68, 0.2], [0.56, 0.25]] },
    { t: 'poly', z: 2, p: [[0.56, 0.25], [0.68, 0.2], [0.73, 0.39]] },
    { t: 'poly', z: 3, p: [[0.56, 0.25], [0.73, 0.39], [0.83, 0.75]] },
  ],
  // Phi Allegro X-Alps / Allegro light: tre skrå, knekte felt på hver halvdel bak framkanten, størst innerst. Speilet.
  // Etter fargetegningen fra Phi.
  phiknee: [
    { t: 'poly', z: 1, p: [[0.51, 0.12], [0.66, 0.12], [0.62, 0.3], [0.58, 0.56], [0.49, 0.56]] },
    { t: 'poly', z: 1, p: [[0.67, 0.16], [0.8, 0.16], [0.77, 0.34], [0.74, 0.56], [0.66, 0.56]] },
    { t: 'poly', z: 1, p: [[0.83, 0.22], [0.93, 0.22], [0.89, 0.42], [0.87, 0.64], [0.81, 0.64]] },
  ],
  // Nova Sector: hovedfargen på oversiden, et bånd (farge 2) langs hele framkanten med en smal hvit stripe bak, og små
  // tupper i farge 3. Undersiden er hvit med en smal stripe i båndfargen langs spennet. Speilet. Etter bildene fra Nova.
  sector: [
    { t: 'box', z: 1, a: [0, 1.01], v: [-0.01, 0.12] },
    { t: 'box', z: 'u', a: [0, 1.01], v: [0.12, 0.155] },
    { t: 'box', z: 2, a: [0.965, 1.01], v: [-0.01, 1.01], s: 'tb' },
    { t: 'box', z: 1, a: [0, 0.965], v: [0.16, 0.2], s: 'b' },
  ],
  // AirDesign Rise 4 og Volt 4: fargen dekker framkanten, hvit bakkant midt på som smalner mot tuppene,
  // med en tynn aksentlinje langs grensen og langs framkanten
  adsweep: [
    { t: 'poly', z: 2, p: [[-0.01, 0.52], [0.52, 0.52], [0.6, 0.58], [0.68, 0.8], [0.76, 1.01], [-0.01, 1.01]] },
    { t: 'seg', z: 1, w: 0.05, p: [[-0.01, 0.52], [0.52, 0.52], [0.6, 0.58], [0.68, 0.8], [0.76, 1.01]] },
    { t: 'box', z: 1, a: [-0.01, 1.01], v: [-0.01, 0.04] },
  ],
  // AirDesign Rise 3: farge 2 fra framkanten bak til en kurve, midt på til halve korden og nesten til bakkanten mot
  // tuppene, med en linje langs kurven og en smal stripe bak den mot tuppene. Smal stripe langs framkanten.
  rise3: [
    { t: 'poly', z: 1, p: [[-0.01, -0.01], [1.01, -0.01], [1.01, 0.88], [0.8, 0.87], [0.64, 0.84], [0.54, 0.74], [0.46, 0.56], [0.38, 0.5], [-0.01, 0.5]] },
    { t: 'seg', z: 3, w: 0.07, p: [[0.46, 0.6], [0.54, 0.8], [0.64, 0.9], [0.8, 0.93], [1.01, 0.94]] },
    { t: 'seg', z: 2, w: 0.04, p: [[-0.01, 0.5], [0.38, 0.5], [0.46, 0.56], [0.54, 0.74], [0.64, 0.84], [0.8, 0.87], [1.01, 0.88]] },
    { t: 'box', z: 4, a: [-0.01, 1.01], v: [-0.01, 0.04] },
  ],
  // AirDesign Rise 5 og Volt 5: bredt bånd langs framkanten og en smal stripe bak det
  adleband: [
    { t: 'box', z: 1, a: [-0.01, 1.01], v: [-0.01, 0.17] },
    { t: 'box', z: 2, a: [-0.01, 1.01], v: [0.17, 0.22] },
  ],
  // AirDesign UFO (enkel duk): hvit, med et skrått limebånd fra bakkanten nær midten ut mot framkanten ved tuppene,
  // og en lilla linje langs bandet
  ufo: [
    { t: 'seg', z: 1, w: 0.22, p: [[0.25, 1.01], [0.55, 0.6], [0.8, 0.25], [1.01, 0.05]] },
    { t: 'seg', z: 2, w: 0.06, p: [[0.33, 1.01], [0.62, 0.62], [0.86, 0.3], [1.01, 0.15]] },
  ],
  // AirDesign Vivo 2: farge 2 dekker framkanten og ligger dypt i korden på midten, grensen går brått fram mot framkanten
  // utenfor midten, og nær tuppene kommer fargen bakover igjen som en kile helt til bakkanten. Hvit stripe langs
  // grensen, og en smal linje i farge 2 langs bakkanten. Speilet.
  vivo2: [
    { t: 'poly', z: 1, p: [[-0.01, -0.01], [1.01, -0.01], [1.01, 1.01], [0.95, 1.01], [0.87, 0.45], [0.8, 0.12], [0.7, 0.08], [0.6, 0.16], [0.53, 0.42], [0.46, 0.52], [-0.01, 0.52]] },
    { t: 'seg', z: 2, w: 0.06, p: [[-0.01, 0.52], [0.46, 0.52], [0.53, 0.42], [0.6, 0.16], [0.7, 0.08], [0.8, 0.12], [0.87, 0.45], [0.95, 1.01]] },
    { t: 'box', z: 1, a: [-0.01, 1.01], v: [0.965, 1.01] },
  ],
  // Phi Maestro 2 og 3: tre flagg fra framkanten på hver side, bredest innerst, med buet nedre kant
  // Maestro 3 Light: som flags, og en strek i aksentfargen langs bakre del av undersiden
  flags3: [
    { t: 'poly', z: 1, p: [[0.5, 0], [0.59, 0], [0.59, 0.16], [0.56, 0.24], [0.5, 0.3]] },
    { t: 'poly', z: 1, p: [[0.66, 0], [0.74, 0], [0.74, 0.16], [0.71, 0.24], [0.66, 0.3]] },
    { t: 'poly', z: 1, p: [[0.81, 0], [0.88, 0], [0.88, 0.16], [0.85, 0.24], [0.81, 0.3]] },
    { t: 'box', s: 'b', z: 1, a: [-0.01, 1.01], v: [0.86, 0.92] },
  ],
  flags: [
    { t: 'poly', z: 1, p: [[0.5, 0], [0.59, 0], [0.59, 0.16], [0.56, 0.24], [0.5, 0.3]] },
    { t: 'poly', z: 1, p: [[0.66, 0], [0.74, 0], [0.74, 0.16], [0.71, 0.24], [0.66, 0.3]] },
    { t: 'poly', z: 1, p: [[0.81, 0], [0.88, 0], [0.88, 0.16], [0.85, 0.24], [0.81, 0.3]] },  ],
};

const OZ = 'https://flyozone.com/paragliders/products/gliders/';
// Ozone sine farger (colorZone på modellsidene). Fargevalget heter etter sonene: hovedfarge, aksent, logo (svart), underside.
const OZC = { R: '#FE0006', U: '#FFCB00', Y: '#FFFD36', H: '#C6F42B', I: '#008AB5', W: '#FFFFFF', K: '#000000', B: '#1900D2',
  O: '#FF9204', L: '#0697DE', C: '#178722', X: '#08A3B2', M: '#6B232E', P: '#9502D0', A: '#506D85', G: '#73866F', E: '#068DFF', D: '#5A5A5A', T: '#EB33DD', S: '#FFFFFF' };
const ozc = (code) => { const [top, under] = code.split('-'); return { n: code, c: [OZC[top[0]], OZC[top[1]]], u: OZC[under || top[0]] }; };

export const SHAPES = {
  'ozone.mantra-m6': {
    cells: 66, def: 'MS', design: 'mantra6', src: OZ + 'mantra-m6 (mål; fargene fra fargebildene fra Ozone, 29.12.2026)',
    sizes: { S: [22, 12.35, 9.7, 2.25], MS: [23.3, 12.69, 9.97, 2.32], ML: [24.6, 13.04, 10.25, 2.38], L: [26, 13.43, 10.55, 2.45] },
    colors: [
      { n: 'WKWP', c: ['#FFFFFF', '#000000', '#FFFFFF', '#9501D0'], u: '#FFFFFF' },
      { n: 'WKWH', c: ['#FFFFFF', '#000000', '#FFFFFF', '#C6F42B'], u: '#FFFFFF' },
      { n: 'WKWO', c: ['#FFFFFF', '#000000', '#FFFFFF', '#FF9304'], u: '#FFFFFF' },
      { n: 'RYRO', c: ['#FE0006', '#FFFD36', '#FE0006', '#FF9304'], u: '#FE0006' },
    ],
  },
  'ozone.zeolite-2': {
    cells: 71, def: 'MS', design: 'zeolite', src: OZ + 'zeolite-2 (28.12.2026)',
    sizes: { XS: [18.9, 11.3, 8.9, 2.09], S: [20.4, 11.8, 9.3, 2.17], MS: [22, 12.2, 9.6, 2.26], ML: [23.5, 12.6, 9.9, 2.33] },
    colors: [ozc('HRK-W'), ozc('WRK-W'), ozc('HIK-H')],
  },
  'vril.one': {
    cells: 25, def: '14', design: 'vrilv', src: 'https://vril-wings.com/vrilone/ (01.01.2027)',
    sizes: { '12': [12, 8.12, 6.35, 1.81, null, 0.36], '14': [14, 8.77, 6.86, 1.95, null, 0.39], '16': [16, 9.38, 7.34, 2.09, null, 0.42] },
    colors: [
      { n: 'BlueV', c: ['#1A0DA8', '#2E7C96', '#F4F4F4', '#F4F4F4'], u: '#1A0DA8' },
      { n: 'RedV', c: ['#D81212', '#E8E62A', '#F08A12', '#F4F4F4'], u: '#D81212' },
    ],
  },
  'apco.force-sp': {
    cells: 52, def: 'M', design: 'apcoforce', src: 'https://www.apcoaviation.com/ (arkivsiden for Force SP på den gamle nettsiden til Apco, tekniske data og fargevalg, 01.01.2027)',
    sizes: { S: [25.48, 11.88, 9.91, 2.56, null, 0.43], M: [27, 12.48, 10.41, 2.56, null, 0.43], L: [28.52, 13.08, 10.91, 2.56, null, 0.43] },
    colors: [
      { n: 'Batman', c: ['#C4C4C4', '#F2E31C', '#111111', '#D6201C'], u: '#C4C4C4' },
      { n: 'Patriot', c: ['#1C1F8A', '#D9191C', '#F4F4F4', '#D9191C'], u: '#1C1F8A' },
      { n: 'Emerald', c: ['#3E9E2A', '#111111', '#F4F4F4', '#111111'], u: '#1E5A1E' },
      { n: 'Flame', c: ['#E01B1B', '#111111', '#F2E31C', '#111111'], u: '#E01B1B' },
    ],
  },
  'nova.bantam': {
    cells: 33, def: '14', design: 'bands', src: 'https://www.nova.eu/en/gliders/bantam (28.12.2026)',
    sizes: { 10: [12, 7.3, 5.8, 2.0, 3.55, 0.9], 12: [14, 7.9, 6.3, 2.2, 3.95, 1.0], 14: [16.6, 8.5, 6.9, 2.34, 4.49, 1.1] },
    colors: [{ n: 'Petrol', c: ['#F6F7F7', '#0E6E70', '#B4DD1C'], u: '#0E6E70' }],
  },
  'nova.bantam-2': {
    cells: 33, def: '14', design: 'bands', src: 'https://www.nova.eu/en/gliders/bantam-2 (28.12.2026)',
    sizes: { 12: [14.4, 8.0, 6.4, 2.2, 4.3, 0.5], 14: [16.2, 8.6, 7.0, 2.4, 4.5, 0.5] },
    colors: [{ n: 'Petrol', c: ['#F6F7F7', '#0E6E70', '#B4DD1C'], u: '#0E6E70' }],
  },
  'phi.maestro-3-light': {
    cells: 76, def: '21', design: 'flags3', src: 'https://phi-air.com/project/maestro-3-light/ (28.12.2026)',
    sizes: { 17: [19.51, 10.5, 8.38, 2.32, 6.44, 0.48], 18: [20.57, 10.78, 8.6, 2.4, 6.61, 0.54], 19: [21.75, 11.08, 8.77, 2.45, 6.56, 0.51],
      21: [24.12, 11.67, 9.24, 2.58, 6.91, 0.53], 22: [25.29, 11.95, 9.46, 2.65, 7.08, 0.55], 23: [26.4, 12.21, 9.67, 2.7, 7.23, 0.56],
      24: [27.94, 12.56, 9.95, 2.78, 7.44, 0.58], 25: [29.53, 12.91, 10.22, 2.86, 7.64, 0.59] },
    colors: [
      { n: 'petrol/orange', c: ['#1494DC', '#FF6A00'], u: '#FF6A00' },
      { n: 'orange/petrol', c: ['#FF6A00', '#1494DC'], u: '#1494DC' },
      { n: 'lilak/petrol', c: ['#C716A8', '#FFFFFF'], u: '#1494DC' },
      { n: 'white/lilak', c: ['#F4F4F4', '#C716A8'], u: '#F4F4F4' },
    ],
  },
  'phi.sola-ul': {
    cells: 36, def: '16', design: 'solaul', src: 'https://phi-air.com/project/sola_ul/ (mål; fargene fra fargetegningen fra Phi, 29.12.2026)',
    sizes: { 12: [12, 7.51, 6.01, 1.99, 4.59, 0.49], 14: [14.03, 8.12, 6.49, 2.15, 4.96, 0.53], 16: [16, 8.68, 6.94, 2.29, 5.3, 0.56], 19: [19.03, 9.46, 7.56, 2.5, 5.78, 0.61] },
    colors: [
      { n: 'nr. 1', c: ['#FFFFFF', '#C8102E', '#FF6A00', '#FFD200'], u: '#FFFFFF' },
      { n: 'nr. 2', c: ['#FFFFFF', '#121820', '#1499D8', '#C5E46A'], u: '#FFFFFF' },
    ],
  },
  'phi.allegro-xalps': {
    cells: 72, def: '21', design: 'phiknee', src: 'https://phi-air.com/project/allegro_x-alps/ (heter nå Allegro light, samme side og mål; fargene fra fargetegningen for X-Alps, 29.12.2026)',
    sizes: { 17: [20.4, 11.09, 8.81, 2.29, 6.78, 0.51], 19: [22.11, 11.55, 9.14, 2.39, 6.96, 0.53], 20: [23.85, 12, 9.49, 2.48, 7.23, 0.55],
      21: [25.02, 12.29, 9.73, 2.54, 7.4, 0.56], 22: [26.23, 12.58, 9.96, 2.6, 7.58, 0.58], 24: [28.62, 13.14, 10.4, 2.72, 7.92, 0.6] },
    colors: [
      { n: 'white/blue', c: ['#FFFFFF', '#0B3FA0'], u: '#FFFFFF' },
      { n: 'orange/black', c: ['#FF6A00', '#111111'], u: '#FF6A00' },
      { n: 'purple/lime', c: ['#841C9C', '#C3E36A'], u: '#841C9C' },
      { n: 'lime/black', c: ['#C3E36A', '#111111'], u: '#C3E36A' },
    ],
  },
  'nova.sector': {
    cells: 67, def: 'M', design: 'sector', src: 'https://www.nova.eu/en/gliders/sector/ (mål; fargene fra bildene fra Nova, 29.12.2026)',
    sizes: { XS: [22.69, 11.59, 9.19, 2.41, 6.72, 0.38], S: [25.03, 12.17, 9.65, 2.53, 7.06, 0.4], M: [27.39, 12.73, 10.09, 2.65, 7.39, 0.42],
      L: [29.75, 13.27, 10.52, 2.76, 7.7, 0.44] },
    colors: [
      { n: 'grønn', c: ['#8CC21E', '#C9970E', '#FF7A2A'], u: '#F6F6F6' },
      { n: 'oransje', c: ['#F07A1E', '#5B1E6E', '#F5D21C'], u: '#F6F6F6' },
      { n: 'lilla', c: ['#6E1E66', '#C5E01C', '#3CC6C6'], u: '#F6F6F6' },
      { n: 'rød', c: ['#D81E3C', '#D9A314', '#B6DC1E'], u: '#F6F6F6' },
    ],
  },
  'airdesign.vivo': {
    cells: 49, def: 'M', design: 'vivo2', src: 'https://flybubble.com/products/airdesign-vivo (mål fra AirDesign, 29.12.2026)',
    sizes: { XXS: [19.34, 10.29, 8.1], XS: [21.97, 10.97, 8.63], S: [24.51, 11.58, 9.12], M: [26.63, 12.07, 9.5], L: [29.18, 12.64, 9.95] },
    colors: [
      { n: 'Vampire', c: ['#C8102E', '#1E1E1E', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Lime', c: ['#B8D43C', '#0A5C99', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Lilack', c: ['#B0127E', '#B8D43C', '#F4F4F4'], u: '#F4F4F4' },
    ],
  },
  'airdesign.rise-3': {
    cells: 53, def: 'M', design: 'rise3', src: 'https://ad-gliders.com (fargetegningen Petrol, Orange og Apple; målene er anslått fra Rise 4, som har samme plattform og nesten samme sideforhold, 29.12.2026)',
    sizes: { XS: [21.34, 11.24, 9.03], S: [23.83, 11.88, 9.54], M: [25.91, 12.39, 9.95], L: [28.08, 12.89, 10.35] },
    colors: [
      { n: 'Petrol', c: ['#1E6E9A', '#C4DA3C', '#1A1A1A', '#F4F4F4', '#1E6E9A'], u: '#F4F4F4' },
      { n: 'Orange', c: ['#F5892A', '#F4F4F4', '#B4309C', '#F4F4F4', '#B4309C'], u: '#F4F4F4' },
      { n: 'Apple', c: ['#E8242C', '#C4DA3C', '#8A969A', '#F4F4F4', '#E8242C'], u: '#C4DA3C' },
    ],
  },
  'airdesign.rise-4': {
    cells: 53, def: 'M', design: 'adsweep', src: 'https://flybubble.com/airdesign-rise-4 (mål og fargetegningen Ocean, Orange og Lilack, 29.12.2026)',
    sizes: { XXS: [18.77, 10.54, 8.47], XS: [21.34, 11.24, 9.03], S: [23.83, 11.88, 9.54], M: [25.91, 12.39, 9.95], L: [28.08, 12.89, 10.35] },
    colors: [
      { n: 'Ocean', c: ['#0A6EB4', '#F29A1E', '#F4F4F4'], u: '#0A6EB4' },
      { n: 'Orange', c: ['#F59A1E', '#E4242B', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Lilack', c: ['#C8128C', '#B8D43C', '#F4F4F4'], u: '#F4F4F4' },
    ],
  },
  'airdesign.rise-5': {
    cells: 53, def: 'M', design: 'adleband', src: 'https://flybubble.com/airdesign-rise-5 (mål og flybilder, 29.12.2026)',
    sizes: { XXS: [18.8, 10.49, 8.41], XS: [21.37, 11.18, 8.97], S: [23.85, 11.81, 9.47], M: [25.93, 12.32, 9.88], L: [28.09, 12.82, 10.28], XL: [30.09, 13.26, 10.63] },
    colors: [
      { n: 'Orange', c: ['#F5A623', '#E4242B', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Lilac', c: ['#E0168C', '#F2D21C', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Ocean', c: ['#1E78C8', '#F29A1E', '#F4F4F4'], u: '#F4F4F4' },
    ],
  },
  'airdesign.volt-4': {
    cells: 57, def: 'M', design: 'adsweep', src: 'https://flybubble.com/airdesign-volt-4 (mål og fargetegningen Sky og Lime, 29.12.2026)',
    sizes: { XXS: [20.05, 11.42, 9.31], XS: [21.5, 11.82, 9.64], S: [22.94, 12.21, 9.96], M: [24.68, 12.67, 10.33], ML: [26.42, 13.11, 10.68], L: [28.16, 13.53, 11.03] },
    colors: [
      { n: 'Sky', c: ['#1E9AD6', '#E0168C', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Lime', c: ['#B8D43C', '#1E9AD6', '#F4F4F4'], u: '#F4F4F4' },
    ],
  },
  'airdesign.volt-5': {
    cells: 57, def: 'M', design: 'adleband', src: 'https://flybubble.com/airdesign-volt-5 (mål og flybilder, 29.12.2026)',
    sizes: { XXS: [19.97, 11.35, 9.22], XS: [21.41, 11.75, 9.55], S: [22.85, 12.14, 9.86], M: [24.59, 12.59, 10.23], ML: [26.33, 13.03, 10.59], L: [28.07, 13.56, 10.93] },
    colors: [
      { n: 'Cherry', c: ['#F4F4F4', '#E0168C', '#C8E01C'], u: '#F4F4F4' },
      { n: 'Jay', c: ['#F4F4F4', '#1E5FA8', '#C8E01C'], u: '#F4F4F4' },
    ],
  },
  'airdesign.soar': {
    cells: 53, def: 'M', design: 'adsweep', src: 'https://flybubble.com/airdesign-soar (mål og fargetegningen Cloud og Sky i AirDesigns brosjyre, 29.12.2026)',
    sizes: { XXS: [18.77, 10.54, 8.47], XS: [21.34, 11.24, 9.03], S: [23.83, 11.88, 9.54], M: [25.91, 12.39, 9.95], L: [28.08, 12.89, 10.35] },
    colors: [
      { n: 'Sky', c: ['#1E78C8', '#E4242B', '#F4F4F4'], u: '#1E78C8' },
      { n: 'Cloud', c: ['#F4F4F4', '#A8CC1C', '#F4F4F4'], u: '#1E2A6E' },
    ],
  },
  'airdesign.vita': {
    cells: 43, def: 'M', design: 'adleband', src: 'https://ad-gliders.com (mål og fargevalgene Jungle, Fire og Ocean i AirDesigns brosjyre, 29.12.2026)',
    sizes: { XS: [23, 11.1, 8.68], S: [25.79, 11.76, 9.2], M: [28.2, 12.31, 9.63], L: [30.42, 12.78, 10] },
    colors: [
      { n: 'Jungle', c: ['#F4F4F4', '#3C9A3C', '#E4242B'], u: '#F4F4F4' },
      { n: 'Fire', c: ['#F4F4F4', '#F2C81C', '#E4242B'], u: '#F4F4F4' },
      { n: 'Ocean', c: ['#F4F4F4', '#1E78C8', '#E4242B'], u: '#F4F4F4' },
    ],
  },
  'airdesign.ufo': {
    cells: 35, def: '16', design: 'ufo', src: 'https://ad-gliders.com (mål og standardfargen i AirDesigns brosjyre, 29.12.2026)',
    sizes: { 14: [14.5, 7.86, 6.08], 16: [15.99, 8.25, 6.38] },
    colors: [{ n: 'Standard', c: ['#F4F4F4', '#B4D21E', '#6A2C9A'], u: '#F4F4F4' }],
  },
  'airdesign.ufo-2': {
    cells: 27, def: '16', design: 'ufo', src: 'https://flybubble.com/airdesign-ufo-2 (mål, 29.12.2026)',
    sizes: { 13: [13, 8.04, 6.35], 14: [14.58, 8.51, 6.72], 16: [16.06, 8.94, 7.06], 18: [17.74, 9.39, 7.41], 20: [19.44, 9.83, 7.76] },
    colors: [
      { n: 'Yoda Green', c: ['#F4F4F4', '#8CC21E', '#2A2A2A'], u: '#F4F4F4' },
      { n: 'R2-D Blue', c: ['#F4F4F4', '#1E78C8', '#2A2A2A'], u: '#F4F4F4' },
      { n: 'Flash Red', c: ['#F4F4F4', '#E4242B', '#2A2A2A'], u: '#F4F4F4' },
    ],
  },
  'airdesign.vivo-2': {
    cells: 49, def: 'M', design: 'vivo2', src: 'https://flybubble.com/airdesign-vivo-2 (mål fra AirDesign, fargetegningene Apple, Kiwi og Tropic, 29.12.2026)',
    sizes: { XXS: [19.33, 10.2, 8.1], XS: [21.94, 10.87, 8.63], S: [24.47, 11.48, 9.11], M: [26.72, 11.99, 9.52], L: [28.66, 12.42, 9.86], XL: [30.63, 12.84, 10.19] },
    colors: [
      { n: 'Kiwi', c: ['#0A5C99', '#B8D43C', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Tropic', c: ['#F0862C', '#E0168C', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Apple', c: ['#B8D43C', '#E3242B', '#F4F4F4'], u: '#F4F4F4' },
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
    cells: 63, def: 'M', design: 'factor2', src: 'https://www.nova.eu/en/gliders/previous-gliders/factor-2 (28.12.2026; fargene fra Novas fargetegning, 29.12.2026)',
    sizes: { XS: [21.83, 11.47, 8.78, 2.38, 6.64, 0.6], S: [24.3, 12.1, 9.27, 2.52, 7.01, 0.64], M: [26.36, 12.61, 9.65, 2.62, 7.3, 0.66], L: [28.79, 13.17, 10.09, 2.74, 7.63, 0.69] },
    colors: [
      { n: 'orange flux', c: ['#EC6A24', '#A6DCE9', '#FFFFFF'], u: '#F6BFA0' },
      { n: 'red banana', c: ['#E3302E', '#F3D63A', '#1E2C78'], u: '#F09C9C' },
      { n: 'green fizz', c: ['#8CBF3C', '#EE6E24', '#FFFFFF'], u: '#D2E6B2' },
      { n: 'blue wind', c: ['#1F3A8C', '#FFFFFF', '#E3302E'], u: '#A9B1D9' },
    ],
  },

  // Advance, UP, BGD, Swing, Independence og Gin: mål fra produsentens sider, manualer og produktark (lenken i src),
  // farger lest av produsentens fargebilder. colors: [] betyr at produsenten ikke viser fargene der.
  'up.kantega-2': {
    cells: 53, def: 'M', src: 'https://www.up-paragliders.com/service/discontinued-models (Kantega2Handb_E_1.1.pdf p.11, \'UP Kantega 2 info.pdf\') (28.12.2026)',
    sizes: { XS: [23.99, 11.17, 8.95, null, null, null], S: [26.23, 11.68, 9.36, null, null, null], M: [28.45, 12.16, 9.75, null, null, null], L: [30.82, 12.66, 10.14, null, null, null], XL: [33.93, 13.28, 10.64, null, null, null] },
    colors: [
      { n: 'red/white', c: ['#D72B15', '#1A1A1A'], u: '#F0EFEC' },
    ],
  },
  'up.summit-3': {
    cells: 61, def: 'M', design: 'lestripe', src: 'https://www.up-paragliders.com/service/discontinued-models (Summit3Handb_E_01.pdf p.11, \'UP Summit 3 info.pdf\') (28.12.2026)',
    sizes: { XS: [23.34, 11.33, 9.08, null, null, null], S: [25.09, 11.75, 9.41, null, null, null], SM: [26.68, 12.11, 9.7, null, null, null], M: [28.15, 12.44, 9.97, null, null, null], L: [30.62, 12.98, 10.4, null, null, null] },
    colors: [
      { n: 'blue/orange', c: ['#7297DD', '#CD733E', '#FFFFFF'], u: '#E7E9EA' },
    ],
  },
  'up.summit-2': {
    cells: 61, def: 'M', src: 'https://www.up-paragliders.com/service/discontinued-models (Summit2Handb_E.pdf, Technical Data) (28.12.2026)',
    sizes: { XS: [22.6, 11, 8.9, null, 6.27, null], S: [24.6, 11.5, 9.3, null, 6.54, null], M: [27, 12, 9.7, null, 6.85, null], L: [29.5, 12.6, 10.2, null, 7.16, null] },
    colors: [],
  },
  'up.kantega': {
    cells: 53, def: 'M', src: 'https://www.up-paragliders.com/service/discontinued-models (KantegaHandb_E.pdf, Technical Data) (28.12.2026)',
    sizes: { XS: [23.5, 11, 8.9, null, 6.14, null], S: [25.8, 11.5, 9.3, null, 6.42, null], M: [28.3, 12.1, 9.8, null, 6.72, null], L: [30.7, 12.6, 10.2, null, 7.01, null], XL: [33.3, 13.1, 10.6, null, 7.29, null] },
    colors: [],
  },
  'up.makalu-2': {
    cells: 42, def: 'M', src: 'https://www.up-paragliders.com/service/discontinued-models (Makalu2_Handb_E.pdf, Technical Data) (28.12.2026)',
    sizes: { XS: [23.8, 10.9, 8.8, null, 6.14, null], S: [26, 11.4, 9.2, null, 6.43, null], M: [28.5, 11.9, 9.6, null, 6.73, null], L: [31, 12.4, 10, null, 7.02, null], XL: [33.6, 12.9, 10.4, null, 7.3, null] },
    colors: [],
  },
  'advance.alpha-6': {
    cells: 39, def: '26', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=77 (20161215_produktpraes_ALPHA6_EN_web.pdf, 20170221_Handbuch_ALPHA6_EN.pdf) (28.12.2026)',
    sizes: { '22': [22.1, 10.3, 8.2, 2.65, 6.61, null], '24': [24, 10.8, 8.6, 2.77, 6.88, null], '26': [26.1, 11.2, 8.9, 2.88, 7.18, null], '28': [28.5, 11.7, 9.3, 3.01, 7.5, null], '31': [31.9, 12.4, 9.9, 3.19, 7.91, null] },
    colors: [
      { n: 'lime', c: ['#CED62B', '#018599', '#FFFFFF'], u: '#CED62B' },
      { n: 'azur', c: ['#2E9BD6', '#F07F01', '#FFFFFF'], u: '#2E9BD6' },
      { n: 'bordeaux', c: ['#882D36', '#D3D930', '#FFFFFF'], u: '#882D36' },
      { n: 'yellow', c: ['#F4E115', '#A2464E', '#FFFFFF'], u: '#F4E115' },
    ],
  },
  'advance.epsilon-8': {
    cells: 45, def: '25', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=83 (20161215_PPR_EPSILON8_EN.pdf, 20170223_Handbuch_EPSILON8_EN.pdf) (28.12.2026)',
    sizes: { '23': [22.5, 10.75, 8.25, 2.6, 6.7, null], '25': [24.95, 11.35, 8.7, 2.75, 7.06, null], '27': [27.05, 11.8, 9.05, 2.85, 7.36, null], '29': [29.05, 12.25, 9.35, 2.95, 7.63, null] },
    colors: [
      { n: 'aubergine', c: ['#82337E', '#C6E131', '#FFFFFF'], u: '#82337E' },
      { n: 'lime', c: ['#B9D82F', '#019FE2', '#FFFFFF'], u: '#B9D82F' },
      { n: 'orange', c: ['#FE7B01', '#FFFFFF', '#027A8B'], u: '#FE7B01' },
      { n: 'pacific', c: ['#008397', '#FE1F2A', '#FFFFFF'], u: '#008397' },
    ],
  },
  'advance.epsilon-9': {
    cells: 47, def: '26', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=102 (181213_PPR_EPS9_EN.pdf, 190311_Handbuch_EPS9_EN.pdf) (28.12.2026)',
    sizes: { '22': [22.1, 10.73, 8.26, 2.59, 6.59, null], '24': [23.9, 11.15, 8.59, 2.69, 6.84, null], '26': [25.9, 11.61, 8.94, 2.8, 7.13, null], '28': [27.8, 12.03, 9.26, 2.9, 7.4, null], '30': [29.8, 12.45, 9.59, 3, 7.66, null] },
    colors: [
      { n: 'royal', c: ['#0864A7', '#E8DD02', '#FFFFFF'], u: '#0864A7' },
      { n: 'spectra', c: ['#088E73', '#E62B2D', '#FFFFFF'], u: '#088E73' },
      { n: 'aubergine', c: ['#6A3C68', '#029679', '#FFFFFF'], u: '#6A3C68' },
      { n: 'acid', c: ['#D9CF0F', '#040404', '#FFFFFF'], u: '#D9CF0F' },
    ],
  },
  'advance.epsilon-7': {
    cells: 45, def: '26', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=67 (20130307_produktpraes_eps7_EN.pdf, Betriebshandbuch_EPSILON_7_EN.pdf) (28.12.2026)',
    sizes: { '23': [23, 10.88, 8.32, 2.63, 6.77, 0.59], '26': [26, 11.57, 8.85, 2.8, 7.2, 0.63], '28': [28, 12.01, 9.19, 2.91, 7.47, 0.65], '30': [30, 12.43, 9.51, 3.01, 7.73, 0.68] },
    colors: [
      { n: 'white', c: ['#FFFFFF', '#EE8827', '#0299D4'], u: '#FFFFFF' },
      { n: 'azur', c: ['#0096D2', '#FFFFFF', '#AD9E00'], u: '#FFFFFF' },
      { n: 'gold', c: ['#FAC300', '#FFFFFF', '#750D68'], u: '#FFFFFF' },
      { n: 'aubergine', c: ['#740D67', '#0097D3', '#FFFFFF'], u: '#FFFFFF' },
      { n: 'red', c: ['#D9002D', '#EE8827', '#BCC0C2'], u: '#FFFFFF' },
    ],
  },
  'advance.sigma-8': {
    cells: 61, def: '25', src: 'https://www.advance.swiss/en/services/downloads?p=60 (UserManual_SIGMA_8_EN.pdf, Technical details) (28.12.2026)',
    sizes: { '23': [22.5, 11.63, 9.03, 2.414, 7.07, 0.543], '25': [25, 12.25, 9.49, 2.544, 7.45, 0.573], '27': [27, 12.75, 9.9, 2.644, 7.74, 0.595], '29': [29, 13.21, 10.26, 2.74, 8.02, 0.617] },
    design: 'sigma8',
    colors: [{ n: 'Blue', c: ['#1F86D6', '#F4F4F4', '#E8D21C'], u: '#1F86D6' }, { n: 'Yellow', c: ['#E8D81E', '#F4F4F4', '#1F86D6'], u: '#E8D81E' }],
  },
  'advance.iota': {
    cells: 59, def: '26', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=76 (Productpresentation_IOTA.pdf, 20161215_Handbuch_IOTA_EN.pdf) (28.12.2026)',
    sizes: { '23': [23, 11.35, 8.65, 2.49, 7.07, null], '26': [26, 11.95, 9.15, 2.64, 7.49, null], '28': [28, 12.45, 9.45, 2.746, 7.79, null], '30': [30, 12.85, 9.75, 2.838, 8.05, null] },
    colors: [
      { n: 'lime', c: ['#BEDC3D', '#8D408A', '#FFFFFF'], u: '#BEDC3D' },
      { n: 'pacific', c: ['#018A9C', '#FF8702', '#FFFFFF'], u: '#018A9C' },
      { n: 'bordeaux', c: ['#993C47', '#FABD12', '#FFFFFF'], u: '#993C47' },
      { n: 'gold', c: ['#F5B912', '#FFFFFF', '#029EDF'], u: '#F5B912' },
      { n: 'bronze', c: ['#D18A57', '#C4E13D', '#FFFFFF'], u: '#D18A57' },
    ],
  },
  'advance.omega-8': {
    cells: 73, def: '25', src: 'https://www.advance.swiss/en/services/downloads?p=59 (Manual_OMEGA8_EN.pdf, Technical details) (28.12.2026)',
    sizes: { '23': [22.5, 12.32, 9.55, 2.28, 7.539, 0.4], '25': [24.5, 12.86, 9.96, 2.38, 7.867, 0.42], '27': [26.5, 13.38, 10.36, 2.47, 8.183, 0.43], '29': [28.5, 13.87, 10.57, 2.56, 8.485, 0.45] },
    colors: [],
  },
  'advance.alpha-5': {
    cells: 39, def: '26', design: 'diag', src: 'https://www.advance.swiss/en/services/downloads?p=63 (UserManual_ALPHA_5_EN_v2.pdf, Produkteinfo_EN.pdf) (28.12.2026)',
    sizes: { '23': [23.75, 10.75, 8.75, 2.76, 6.815, 0.62], '26': [25.97, 11.24, 8.96, 2.88, 7.13, 0.65], '28': [28.48, 11.77, 9.38, 3.02, 7.46, 0.68], '31': [31.81, 12.44, 9.92, 3.19, 7.887, 0.72] },
    colors: [
      { n: 'aubergine', c: ['#601060', '#FBBF16', '#FFFFFF'], u: '#601060' },
      { n: 'azur', c: ['#2890CC', '#B9772A', '#FFFFFF'], u: '#2890CC' },
      { n: 'orange', c: ['#E38B36', '#6A136A', '#FFFFFF'], u: '#E38B36' },
      { n: 'palm', c: ['#928B00', '#B3B5B7', '#FFFFFF'], u: '#928B00' },
      { n: 'yellow', c: ['#EED80C', '#FFFFFF', '#AF7127'], u: '#EED80C' },
    ],
  },
  'advance.alpha-7': {
    cells: 38, def: '26', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=109 (201010_PPR_ALPHA7-EN.pdf, 201108_Manual_ALPHA7_EN.pdf) (28.12.2026)',
    sizes: { '22': [22.1, 10.4, 8.4, 2.66, 6.48, null], '24': [24, 10.8, 8.7, 2.77, 6.68, null], '26': [26.1, 11.3, 9, 2.89, 7, null], '28': [28.5, 11.8, 9.4, 3.02, 7.32, null], '31': [31.9, 12.5, 9.9, 3.19, 7.63, null] },
    colors: [
      { n: 'royal', c: ['#0161A4', '#FFFFFF', '#D6CC05'], u: '#0161A4' },
      { n: 'spectra', c: ['#048C71', '#E6DA01', '#FFFFFF'], u: '#048C71' },
      { n: 'fire', c: ['#E43B08', '#037077', '#FFFFFF'], u: '#E43B08' },
      { n: 'grey', c: ['#999FA2', '#F13E07', '#088B71'], u: '#999FA2' },
      { n: 'sangria', c: ['#C8015C', '#FFFFFF', '#663863'], u: '#C8015C' },
    ],
  },
  'advance.sigma-9': {
    cells: 59, def: '25', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=73 (20140513_produktpraes_sigma9_EN_SCREEN.pdf, 20161216_HB_SIGMA_9_EN_Screen.pdf) (28.12.2026)',
    sizes: { '23': [22.5, 11.5, 8.8, 2.453, 7.105, null], '25': [25, 12.1, 9.3, 2.588, 7.488, null], '27': [27, 12.6, 9.6, 2.686, 7.775, null], '29': [29, 13, 9.9, 2.784, 8.059, null] },
    colors: [
      { n: 'orange', c: ['#FA7902', '#8D3989', '#FFFFFF'], u: '#FA7902' },
      { n: 'azur', c: ['#019BDD', '#FFFFFF', '#F2DD07'], u: '#019BDD' },
      { n: 'palm', c: ['#B7B418', '#FFFFFF', '#8D3989'], u: '#B7B418' },
      { n: 'bronze', c: ['#D18346', '#02A3E2', '#FFFFFF'], u: '#D18346' },
    ],
  },
  'advance.sigma-10': {
    cells: 66, def: '25', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=90 (20170426_PPR_S10_EN.pdf, 170519_HB_SIGMA10_EN.pdf) (28.12.2026)',
    sizes: { '21': [21, 11.4, 9.1, 2.3, 6.96, null], '23': [22.9, 11.9, 9.5, 2.43, 7.25, null], '25': [24.5, 12.3, 9.8, 2.48, 7.5, null], '27': [26.4, 12.8, 10.2, 2.58, 7.78, null], '29': [28.4, 13.25, 10.6, 2.67, 8.05, null] },
    colors: [
      { n: 'Spectra', c: ['#01AB88', '#FFFFFF', '#79018D'], u: '#01AB88' },
      { n: 'Red', c: ['#E10000', '#FFFFFF', '#01A986'], u: '#E10000' },
      { n: 'Pacific', c: ['#008DA1', '#D3E61B', '#FFFFFF'], u: '#008DA1' },
      { n: 'Grey', c: ['#BBBDBD', '#F89000', '#FFFFFF'], u: '#BBBDBD' },
    ],
  },
  'advance.iota-2': {
    cells: 59, def: '25', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=95 (Producpresentation_IOTA2.pdf, 180504_Handbuch_IOTA2_EN.pdf) (28.12.2026)',
    sizes: { '21': [21.8, 11.1, 8.9, 2.42, 6.85, null], '23': [23.7, 11.5, 9.3, 2.53, 7.15, null], '25': [25.7, 12, 9.7, 2.63, 7.45, null], '27': [27.7, 12.5, 10, 2.73, 7.73, null], '29': [29.7, 12.9, 10.4, 2.83, 8, null] },
    colors: [
      { n: 'Lime', c: ['#D0E600', '#FE8E01', '#FFFFFF'], u: '#D0E600' },
      { n: 'Spectra', c: ['#01AB87', '#D9EE01', '#FFFFFF'], u: '#01AB87' },
      { n: 'Red', c: ['#E10000', '#FFFFFF', '#900000'], u: '#E10000' },
      { n: 'Blue', c: ['#00A5E0', '#900000', '#FFFFFF'], u: '#00A5E0' },
    ],
  },
  'advance.xi': {
    cells: 57, def: '25', design: 'advtips', src: 'https://www.advance.swiss/en/services/downloads?p=100 (180713_XI_PPR_EN.pdf, 180808_Handbuch_XI_EN.pdf) (28.12.2026)',
    sizes: { '21': [21.8, 11.1, 8.9, 2.43, 6.84, null], '23': [23.7, 11.5, 9.3, 2.53, 7.15, null], '25': [25.7, 12, 9.7, 2.63, 7.41, null], '27': [27.7, 12.5, 10, 2.73, 7.73, null], '29': [29.7, 12.9, 10.4, 2.83, 7.95, null] },
    colors: [
      { n: 'white', c: ['#FFFFFF', '#F53741', '#2DA384'], u: '#FFFFFF' },
      { n: 'acid', c: ['#E2D906', '#1496DE', '#FFFFFF'], u: '#E2D906' },
    ],
  },
  'advance.epsilon-6': {
    cells: 51, def: '26', src: 'https://www.advance.swiss/en/services/downloads?p=54 (epsilon_6_manual.pdf, Technical details) (28.12.2026)',
    sizes: { '23': [23.1, 11.01, 8.73, 2.63, 6.719, 0.53], '26': [26.04, 11.69, 9.27, 2.79, 7.133, 0.56], '28': [28.1, 12.15, 9.63, 2.9, 7.41, 0.58], '31': [30.61, 12.68, 10.05, 3.02, 7.734, 0.6] },
    colors: [],
  },
  'advance.sigma-7': {
    cells: 61, def: '26', src: 'https://www.advance.swiss/en/services/downloads?p=49 (SIGMA7_Manual.pdf, Technical details) (28.12.2026)',
    sizes: { '23': [23.1, 11.42, 9.05, 2.53, 7.402, 0.51], '26': [26.04, 12.13, 9.62, 2.69, 7.862, 0.54], '28': [28.16, 12.61, 9.99, 2.79, 8.173, 0.56], '31': [30.61, 13.15, 10.42, 2.91, 8.521, 0.58] },
    colors: [],
  },
  'up.kantega-xc': {
    cells: 54, def: 'M', design: 'rearhalf', src: 'https://www.up-paragliders.com/service/discontinued-models (UP_Kantega_XC_2010-2012.pdf, KantegaXC_manual_E.pdf) (28.12.2026)',
    sizes: { XS: [23.5, 11.47, 8.925, null, null, null], S: [26.37, 12.151, 9.455, null, null, null], M: [28.9, 12.72, 9.898, null, null, null], L: [31.14, 13.203, 10.274, null, null, null] },
    colors: [
      { n: 'green', c: ['#43B852', '#FFFFFF', '#262725'], u: '#43B852' },
      { n: 'red', c: ['#96191E', '#FFFFFF', '#2E3032'], u: '#96191E' },
      { n: 'orange', c: ['#F58939', '#FFFFFF', '#C9CACB'], u: '#F58939' },
    ],
  },
  'up.trango-xrace': {
    cells: 68, def: 'M', design: 'fronthalf', src: 'https://www.up-paragliders.com/service/discontinued-models (Trango_X_Race_Handb_E-V1.1.pdf; colours from up-paragliders-en-products-paragliders-trangoxrace.pdf, a saved copy of the manufacturer\'s product page) (28.12.2026)',
    sizes: { S: [21.7, 12.3, 9.8, null, null, null], SM: [23.1, 12.7, 10.2, null, null, null], M: [25.1, 13.2, 10.6, null, null, null], L: [27.1, 13.7, 11, null, null, null] },
    colors: [
      { n: 'redblack/white', c: ['#FFFFFF', '#E63C39', '#262725'], u: '#E63C39' },
      { n: 'sky/lime', c: ['#C8D422', '#3BBBE8', '#C7781E'], u: '#3BBBE8' },
      { n: 'red/white', c: ['#FFFFFF', '#D0030B', '#A0BC12'], u: '#A0BC12' },
    ],
  },
  'bgd.adam': {
    cells: 34, def: 'M', design: 'blocks', src: 'https://www.flybgd.com/en/paragliders/adam--paraglider-2021-903-0.html (28.12.2026)',
    sizes: { S: [22.1, 10, 7.7, 2.8, 6.3, null], M: [25, 10.6, 8.2, 3, 6.7, null], ML: [27.6, 11.1, 8.6, 3.1, 7, null], L: [30.2, 11.7, 9.1, 3.3, 7.8, null] },
    colors: [
      { n: 'Ruby', c: ['#E411E5', '#E51235', '#800BD0'], u: '#EDEDED' },
      { n: 'Agate', c: ['#0D0FCF', '#067B72', '#8C20CF'], u: '#F5F3F2' },
      { n: 'Topaz', c: ['#E18A1B', '#F7F748', '#C33005'], u: '#EDEDED' },
    ],
  },
  'swing.spitfire-2': {
    cells: 21, def: '11', src: 'https://www.swing.de/tl_files/content/produkte/gleitschirme/spitfire/spitfire%202/Downloads/SWING%20SPITFIRE%202%20-%20Betriebsanweisung%20Englisch%20V1_0%2030_10-2015.pdf (manual on swing.de, Technical Data p.12, 28.12.2026)',
    design: 'spitbolt',
    sizes: { Comp: [8, 5.03, 4.5, null, null, null], '8.5': [8.5, 5.18, 4.21, null, null, null], '9.5': [9.5, 5.48, 4.52, null, null, null], '11': [11, 5.9, 4.86, null, null, null], '13': [13, 6.42, 5.43, null, null, null], '15': [15, 6.89, 5.83, null, null, null], Twin: [18, 7.54, 6.39, null, null, null] },
    colors: [{ n: 'Sun', c: ['#E3221E', '#2528B2', '#F2CE1E'], u: '#E3221E' }, { n: 'Surf', c: ['#2528B2', '#F4F4F4', '#E3221E'], u: '#2528B2' }],
  },
  'swing.mirage-2-rs': {
    cells: 27, def: '11', design: 'mirage2', src: 'https://www.swing.de/produkte/mirage-2-rs/?lang=en (28.12.2026)',
    sizes: { '8.5': [7.8, 5.4, 4.5, null, null, null], '9.5': [8.8, 5.8, 4.8, null, null, null], '11': [10.5, 6.3, 5.2, null, null, null], '13': [12.5, 6.9, 5.7, null, null, null], '15': [15, 7.6, 6.3, null, null, null], 'Twin 17': [17, 8, 6.6, null, null, null] },
    colors: [
      { n: 'Nightshade', c: ['#244351', '#E8461E', '#F1EEEC'], u: '#ECEAE6' },
      { n: 'Flash', c: ['#8CC63F', '#1E9AD6', '#C8285A'], u: '#EEF4D8' },
      { n: 'Berry', c: ['#A6284A', '#799D34', '#1E3732'], u: '#ECEAE6' },
      { n: 'PRO-Design', c: ['#007DB8', '#395463', '#F1EEEC'], u: '#EEECE7' },
    ],
  },
  'swing.mirage-rs': {
    cells: 27, def: '11', src: 'https://www.swing.de/tl_files/content/produkte/gleitschirme/mirage-2/content/MIRAGE%20RS%20-%20BA%20-%20EN%20-%20V1.0%20-%2002.12.2016.pdf (manual on swing.de, Technical Data p.6, 28.12.2026)',
    sizes: { PRO: [8, 5.38, 4.42, null, null, null], '8.5': [8.5, 5.55, 4.57, null, null, null], '9.5': [9.5, 5.76, 4.82, null, null, null], '11': [11, 6.31, 5.17, null, null, null], '13': [13, 6.86, 5.63, null, null, null] },
    colors: [],
  },
  'independence.pioneer': {
    cells: 46, def: 'M', design: 'pioneer', src: 'https://www.independence.aero/gleitschirme/vorgaengermodelle/pioneer/ (28.12.2026)',
    sizes: { XS: [23, 10.84, null, null, null, null], S: [25, 11.29, null, null, null, null], M: [27, 11.74, null, null, null, null], L: [29, 12.16, null, null, null, null], XL: [31, 12.57, null, null, null, null] },
    colors: [
      { n: 'Gold', c: ['#FFC90D', '#0313A7', '#EC1E22', '#1A1A1A'], u: '#FFC90D' },
      { n: 'Lime', c: ['#B5E51D', '#0E24FF', '#FBFFFF', '#1A1A1A'], u: '#B5E51D' },
      { n: 'Red', c: ['#ED1B24', '#B5E51D', '#FCCC0A', '#1A1A1A'], u: '#ED1B24' },
    ],
  },
  'bgd.epic': {
    cells: 42, def: 'M', design: 'blocks', src: 'https://www.flybgd.com/en/paragliders/epic--paraglider-2021-920-0.html (28.12.2026)',
    sizes: { XS: [21, 10.2, 8, 2.6, 6.7, null], S: [23, 10.7, 8.4, 2.7, 7, null], M: [25, 11.2, 8.8, 2.8, 7.3, null], ML: [26.8, 11.6, 9.07, 2.9, 7.5, null], L: [28.9, 12, 9.4, 3, 7.8, null] },
    colors: [
      { n: 'Spring', c: ['#8FF628', '#0FB88C', '#1860A0'], u: '#E1E1E1' },
      { n: 'Summer', c: ['#DFCD22', '#EA7300', '#D00600'], u: '#E0E0E0' },
      { n: 'Winter', c: ['#02BCE0', '#EA00EA', '#8B1030'], u: '#E0E0E0' },
    ],
  },
  'bgd.magic': {
    cells: 40, def: 'M', design: 'flames', src: 'https://www.flybgd.com/en/paragliders/magic--paraglider-2021-867-0.html (28.12.2026)',
    sizes: { XS: [21, 10.1, 7.9, 2.6, 6.2, null], S: [23, 10.5, 8.27, 2.7, 6.5, null], M: [25, 10.9, 8.6, 2.8, 6.8, null], ML: [27, 11.4, 8.9, 2.9, 7, null], L: [29, 11.8, 9.3, 3.1, 7.3, null] },
    colors: [
      { n: 'Virgo', c: ['#2C67CC', '#E22235', '#C8DC54'], u: '#2776C8' },
      { n: 'Gemini', c: ['#83CF0C', '#161EB1', '#2ECD0F'], u: '#7AC504' },
      { n: 'Leo', c: ['#EB4617', '#E7D93F', '#D1920E'], u: '#C6AA01' },
    ],
  },
  'bgd.base': {
    cells: 46, def: 'M', design: 'blocks', src: 'https://www.flybgd.com/en/paragliders/base--paraglider-2021-1185-0.html (28.12.2026)',
    sizes: { S: [22.6, 11.2, 8.7, 2.5, 7.1, null], M: [25, 11.8, 9.2, 2.6, 7.2, null], ML: [26.3, 12.1, 9.4, 2.7, 7.4, null], L: [27.6, 12.4, 9.6, 2.7, 7.8, null] },
    colors: [
      { n: 'glacier', c: ['#58C0DE', '#A21980', '#395AA5'], u: '#DCDDDC' },
      { n: 'lagoon', c: ['#42B323', '#1F1F20', '#20479B'], u: '#E1E2E1' },
      { n: 'sunset', c: ['#D95217', '#8E2018', '#CFAA4E'], u: '#DDDDDD' },
    ],
  },
  'bgd.cure': {
    cells: 60, def: 'M', design: 'blocks', src: 'https://www.flybgd.com/en/paragliders/cure--paraglider-2021-1023-0.html (28.12.2026)',
    sizes: { S: [21.2, 12, 9.3, 2.2, 7.1, null], M: [23, 12.5, 9.7, 2.3, 7.6, null], ML: [24.9, 13, 10, 2.4, 7.9, null], L: [26.9, 13.5, 10.4, 2.5, 8.2, null] },
    colors: [
      { n: 'Alkaline', c: ['#B800EB', '#3345F2', '#A5134B'], u: '#CCCCCC' },
      { n: 'Enzyme', c: ['#00818E', '#57C20F', '#30202B'], u: '#CCCCCC' },
      { n: 'Halogen', c: ['#F10100', '#EAEA20', '#D56917'], u: '#CCCCCC' },
    ],
  },
  'gin.atlas': {
    cells: 47, def: 'M', src: 'https://static.gingliders.com/paragliders/discontinued/atlas/Atlas_Manual_EN.pdf (manual linked from gingliders.com/en/paragliders/discontinued/, 28.12.2026)',
    sizes: { XS: [23.09, 10.96, 8.76, null, null, null], S: [25.14, 11.43, 9.14, null, null, null], M: [27.28, 11.91, 9.52, null, null, null], L: [29.51, 12.38, 9.9, null, null, null], XL: [31.82, 12.87, 10.28, null, null, null] },
    colors: [],
  },
  'gin.explorer': {
    cells: null, def: null, design: 'tipdiag', src: 'https://static.gingliders.com/paragliders/discontinued/explorer/explorer-infopack.pdf and pg-explorer-manual-en.pdf (linked from gingliders.com/en/paragliders/discontinued/, 28.12.2026)',
    sizes: {  },
    colors: [
      { n: 'Orange', c: ['#E56007', '#C60C11', '#F2F3F4'], u: '#F4B082' },
      { n: 'Blue', c: ['#006DB2', '#C60B10', '#F2F3F4'], u: '#A3C1DD' },
    ],
  },
  'gin.oasis': {
    cells: 57, def: 'M', src: 'https://static.gingliders.com/paragliders/discontinued/oasis/pg-oasis-manual-en.pdf (manual linked from gingliders.com/en/paragliders/discontinued/, Technical data p.16, 28.12.2026)',
    sizes: { XS: [23.24, 10.81, 9.34, 2.65, 7.05, 0.53], S: [24.76, 11.15, 9.64, 2.74, 7.27, 0.54], M: [26.87, 11.62, 10.04, 2.85, 7.58, 0.57], L: [29.06, 12.08, 10.44, 2.96, 7.88, 0.59] },
    colors: [],
  },
  'independence.pioneer-3': {
    cells: 40, def: 'M', src: 'https://www.independence.aero/gleitschirme/vorgaengermodelle/pioneer3/ (28.12.2026)',
    sizes: { XXS: [22, 10.08, null, null, null, null], XS: [23.5, 10.5, null, null, null, null], S: [25.5, 10.94, null, null, null, null], M: [27.5, 11.36, null, null, null, null], L: [29.5, 11.77, null, null, null, null] },
    colors: [
      { n: 'Harlekin', c: ['#F1EF03', '#097DF1', '#F40769'], u: '#F1EF03' },
    ],
  },
  'swing.mistral-4': {
    cells: 51, def: '26', design: 'mistral4', src: 'https://www.swing.de/tl_files/content/produkte/gleitschirme/mistral/mistral-4/downloads/mistral4_pros-english.pdf (Swing brochure on swing.de, 28.12.2026)',
    sizes: { '22': [25.4, 11.7, 9.3, null, null, null], '24': [26.9, 12, 9.5, null, null, null], '26': [28.9, 12.5, 9.82, null, null, null], '28': [30.4, 12.8, 10.1, null, null, null], '30': [32.5, 13.2, 10.4, null, null, null] },
    colors: [
      { n: 'white / red', c: ['#F0F0EE', '#FD0505', '#F0F0EE', '#111111'], u: '#FD0505' },
      { n: 'black / red', c: ['#080100', '#F90303', '#FEFEFE', '#3A3A3A'], u: '#F90303' },
      { n: 'black / orange', c: ['#000307', '#FF6B00', '#FEFEFE', '#3A3A3A'], u: '#FF6B00' },
      { n: 'blue / yellow', c: ['#0001F5', '#FFFD01', '#FFFFFD', '#3A3A3A'], u: '#FFFD01' },
      { n: 'blue / turquoise', c: ['#000BFB', '#00FEFA', '#FFFFFF', '#3A3A3A'], u: '#00FEFA' },
      { n: 'blue / orange', c: ['#0400FC', '#FB7001', '#FFFFFF', '#3A3A3A'], u: '#FB7001' },
      { n: 'red / orange', c: ['#FD0006', '#F86C00', '#FFFFFF', '#3A3A3A'], u: '#F86C00' },
      { n: 'orange / yellow', c: ['#FB7501', '#FCFF02', '#FFFFFF', '#3A3A3A'], u: '#FCFF02' },
    ],
  },
  'swing.mistral-7': {
    cells: 52, def: 'M', design: 'lesaw', src: 'https://www.swing.de/tl_files/content/produkte/gleitschirme/mistral/mistral-7/downloads/MISTRAL%207%20-%20Flyer%20-%20A5%20-%20DE+EN.pdf (Swing flyer on swing.de; measurements also in the EN manual, 28.12.2026)',
    sizes: { XS: [21.4, 10.85, 8.8, null, null, null], S: [23.2, 11.3, 9.2, null, null, null], M: [25, 11.73, 9.4, null, null, null], L: [27, 12.19, 9.9, null, null, null], XL: [29, 12.63, 10.3, null, null, null] },
    colors: [
      { n: 'flame', c: ['#FA3F48', '#B5BAB9', '#6F6F6F'], u: '#CDCDCD' },
      { n: 'nature', c: ['#DBF36D', '#BFB8BA', '#093E4E'], u: '#CFCFCF' },
      { n: 'ocean', c: ['#4197A2', '#BCBCB1', '#430A99'], u: '#CFCFD1' },
      { n: 'sunset', c: ['#FFA351', '#ACB6B4', '#8F0709'], u: '#D2CECF' },
    ],
  },
  'uturn.vision': {
    cells: 61, def: 'M', src: 'https://u-turn.de/en/produkt/vision/ (technical data image td-vision.png, 28.12.2026)',
    sizes: { XS: [22.97, 11.74, 9.45, 2.39, 7.1, 0.686], S: [24.97, 12.24, 9.85, 2.492, 7.4, 0.716], M: [26.97, 12.72, 10.24, 2.59, 7.69, 0.744], L: [28.97, 13.18, 10.61, 2.684, 7.97, 0.771] },
    colors: [],
  },

  // Skywalk: mål fra produsentens side om Spice 2 (2021), fargene fra produsentens bilder
  'skywalk.spice-2': {
    cells: 70, def: 'S', design: 'spice', src: 'https://skywalk.info/2021/04/15/spice-sneak-peek/ (28.12.2026)',
    sizes: { XXS: [22, 11.9, 9.3, 2.313, null, 0.503], XS: [23.43, 12.3, 9.6, 2.387, null, 0.519], S: [24.9, 12.7, 9.9, 2.461, null, 0.535], M: [26.93, 13.2, 10.3, 2.559, null, 0.556] },
    colors: [
      { n: 'red', c: ['#F0201C', '#FFFFFF', '#1E4A66', '#D9D9D9'], u: '#E6E6E6' },
      { n: 'white', c: ['#F2F2F2', '#A8DCC8', '#1E4A66', '#8CC8B0'], u: '#E6E6E6' },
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
    cells: 66, def: 'MS', design: 'alpina4', src: OZ + 'alpina-4 (28.12.2026; mønsteret etter fargetegningen, 29.12.2026)',
    sizes: { XS: [19.3, 10.81, 8.52, 2.25], S: [21.7, 11.46, 9.04, 2.38], MS: [23.1, 11.83, 9.33, 2.46], ML: [24.4, 12.16, 9.59, 2.53], L: [25.7, 12.47, 9.84, 2.6] },
    colors: [
      { n: 'YOPY', c: ['#FFFD36', '#FF9304', '#9502D0'], u: '#FFFD36' },
      { n: 'HALH', c: ['#C6F42B', '#506D85', '#0697DE'], u: '#C6F42B' },
      { n: 'WLPW', c: ['#FFFFFF', '#0697DE', '#9502D0'], u: '#F4F4F4' },
      { n: 'RPYR', c: ['#FE0006', '#9502D0', '#FFFD36'], u: '#FE0006' },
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
  },  'ozone.photon': {
    cells: 71, def: 'MS', design: 'ozswoosh', src: OZ + 'photon (31.12.2026)',
    sizes: { XS: [19.1, 11.1, 8.7, 2.17], S: [20.7, 11.6, 9, 2.25], MS: [22.3, 12, 9.4, 2.34], ML: [23.9, 12.5, 9.7, 2.43], L: [25.5, 12.9, 10.1, 2.5], XL: [27.3, 13.3, 10.4, 2.59] },
    colors: [
      { n: 'RAI-R', c: ['#FE0006', '#506D85', '#008AB5'], u: '#FE0006' },
      { n: 'UIA-U', c: ['#FFCB00', '#008AB5', '#506D85'], u: '#FFCB00' },
    ],
  },
  'ozone.zeno-2': {
    cells: 78, def: 'MS', design: 'ozswoosh', src: OZ + 'zeno-2 (31.12.2026)',
    sizes: { XS: [19.4, 11.6, 9.1, 2.1], S: [21, 12, 9.5, 2.19], MS: [22.5, 12.5, 9.8, 2.26], ML: [24.1, 12.9, 10.2, 2.3], L: [26.5, 13.5, 10.7, 2.46] },
    colors: [
      { n: 'LOU-L', c: ['#0697DE', '#FF9304', '#FFCB00'], u: '#0697DE' },
      { n: 'RUY-R', c: ['#FE0006', '#FFCB00', '#FFFD36'], u: '#FE0006' },
      { n: 'YAI-Y', c: ['#FFFD36', '#506D85', '#008AB5'], u: '#FFFD36' },
    ],
  },
  'ozone.buzz-z7': {
    cells: 48, def: 'MS', design: 'ozswoosh', src: OZ + 'buzz-z7 (31.12.2026)',
    sizes: { XS: [22.1, 10.67, 8.21, 2.61], S: [24.1, 11.14, 8.58, 2.73], MS: [25.7, 11.5, 8.85, 2.82], ML: [27.3, 11.85, 9.12, 2.91], L: [29, 12.21, 9.4, 2.99], XL: [31.2, 12.68, 9.76, 3.11] },
    colors: [
      { n: 'HIB-H', c: ['#C6F42B', '#008AB5', '#1900D2'], u: '#C6F42B' },
      { n: 'IOU-I', c: ['#008AB5', '#FF9304', '#FFCB00'], u: '#008AB5' },
      { n: 'IOU-W', c: ['#008AB5', '#FF9304', '#FFCB00'], u: '#FFFFFF' },
      { n: 'YPA-Y', c: ['#FFFD36', '#9501D0', '#506D85'], u: '#FFFD36' },
    ],
  },
  'ozone.rush-6': {
    cells: 62, def: 'MS', design: 'ozswoosh', src: OZ + 'rush-6 (31.12.2026)',
    sizes: { XS: [20.05, 10.69, 8.43, 2.36], S: [22.54, 11.34, 8.94, 2.51], MS: [24.04, 11.71, 9.23, 2.59], ML: [25.38, 12.03, 9.49, 2.66], L: [26.7, 12.34, 9.73, 2.73], XL: [28.67, 12.79, 10.09, 2.83] },
    colors: [
      { n: 'HALC', c: ['#C6F42B', '#506D85', '#0697DE'], u: '#178722' },
      { n: 'HIB-H', c: ['#C6F42B', '#008AB5', '#1900D2'], u: '#C6F42B' },
      { n: 'IHK-I', c: ['#008AB5', '#C6F42B', '#000000'], u: '#008AB5' },
      { n: 'LWGB', c: ['#0697DE', '#FFFFFF', '#73866F'], u: '#1900D2' },
      { n: 'OAWU', c: ['#FF9304', '#506D85', '#FFFFFF'], u: '#FFCB00' },
      { n: 'RUA-R', c: ['#FE0006', '#FFCB00', '#506D85'], u: '#FE0006' },
      { n: 'RYGA', c: ['#FE0006', '#FFFD36', '#73866F'], u: '#506D85' },
    ],
  },
  'ozone.mantra-m7': {
    cells: 78, def: 'MS', design: 'ozsplit', src: OZ + 'mantra-m7 (31.12.2026)',
    sizes: { XS: [19.3, 11.2, 8.8, 2.2], S: [20.9, 11.6, 9.1, 2.28], MS: [22.6, 12.1, 9.5, 2.35], ML: [24.2, 12.5, 9.8, 2.44], L: [25.7, 12.9, 10.1, 2.51], XL: [27.6, 13.35, 10.5, 2.6] },
    colors: [
      { n: 'CWKH', c: ['#178722', '#FFFFFF', '#000000', '#C6F42B'], u: '#F4F4F4' },
      { n: 'GWKI', c: ['#73866F', '#FFFFFF', '#000000', '#008AB5'], u: '#F4F4F4' },
      { n: 'PWKB', c: ['#9501D0', '#FFFFFF', '#000000', '#1900D2'], u: '#F4F4F4' },
      { n: 'RWOY', c: ['#FE0006', '#FFFFFF', '#FF9304', '#FFFD36'], u: '#F4F4F4' },
    ],
  },
  'ozone.atom-3': {
    cells: 31, def: 'M', design: 'ozsplit', src: OZ + 'atom-3 (31.12.2026)',
    sizes: { XXS: [20, 9.25, 7.25, 2.82], XS: [22, 9.7, 7.6, 2.95], S: [24.1, 10.13, 7.94, 3.09], M: [26.1, 10.54, 8.26, 3.21], L: [29.5, 11.21, 8.79, 3.42] },
    colors: [
      { n: 'HWC', c: ['#C6F42B', '#FFFFFF', '#FFFFFF', '#178722'], u: '#F4F4F4' },
      { n: 'LWP', c: ['#0697DE', '#FFFFFF', '#FFFFFF', '#9501D0'], u: '#F4F4F4' },
      { n: 'RYO', c: ['#FE0006', '#FFFD36', '#FFFD36', '#FF9304'], u: '#F4F4F4' },
      { n: 'YWR', c: ['#FFFD36', '#FFFFFF', '#FFFFFF', '#FE0006'], u: '#F4F4F4' },
    ],
  },
  'ozone.magnum-2': {
    cells: 52, def: '41', design: 'ozsplit', src: OZ + 'magnum-2 (31.12.2026)',
    sizes: { '41': [41, 14.67, 11.55, 3.5], '38': [38, 14.12, 11.12, 3.4] },
    colors: [
      { n: 'AWAO', c: ['#506D85', '#FFFFFF', '#506D85', '#FF9304'], u: '#F4F4F4' },
      { n: 'KWKH', c: ['#000000', '#FFFFFF', '#000000', '#C6F42B'], u: '#F4F4F4' },
      { n: 'RYOC', c: ['#FE0006', '#FFFD36', '#FF9304', '#178722'], u: '#F4F4F4' },
      { n: 'RYRO', c: ['#FE0006', '#FFFD36', '#FE0006', '#FF9304'], u: '#F4F4F4' },
    ],
  },
  'ozone.zeno': {
    cells: 78, def: 'MS', design: 'ozsplit', src: OZ + 'zeno (31.12.2026)',
    sizes: { S: [21, 12, 9.6, 2.19], MS: [22.5, 12.5, 9.9, 2.26], ML: [24.1, 12.9, 10.3, 2.3], L: [26.5, 13.5, 10.8, 2.45] },
    colors: [
      { n: 'AW', c: ['#506D85', '#FFFFFF', '#506D85', '#FFFFFF'], u: '#F4F4F4' },
      { n: 'HP', c: ['#C6F42B', '#FFFFFF', '#C6F42B', '#9501D0'], u: '#F4F4F4' },
      { n: 'IR', c: ['#008AB5', '#FFFFFF', '#008AB5', '#FE0006'], u: '#F4F4F4' },
      { n: 'RO', c: ['#FE0006', '#FFFFFF', '#FE0006', '#FF9304'], u: '#F4F4F4' },
    ],
  },
  'ozone.enzo-3': {
    cells: 101, def: 'M', design: 'ozsplit', src: OZ + 'enzo-3 (31.12.2026)',
    sizes: { XXS: [19.1, 12, 9.4, 2], XS: [20.3, 12.4, 9.7, 2.05], S: [22, 12.9, 10.1, 2.14], M: [23.7, 13.4, 10.5, 2.22], L: [25.7, 13.9, 10.9, 2.31], XL: [26.7, 14.2, 11.1, 2.36] },
    colors: [
      { n: 'Orange', c: ['#FF9304', '#F4F4F4', '#FF9304', '#F4F4F4'], u: '#F4F4F4' },
    ],
  },
  'ozone.geo-4': {
    cells: 45, def: 'MS', src: OZ + 'geo-4 (31.12.2026)',
    sizes: { XS: [22.2, 10.69, 8.47, 2.63], S: [24.1, 11.14, 8.82, 2.74], MS: [25.8, 11.52, 9.13, 2.83], ML: [27.3, 11.85, 9.39, 2.92], L: [29.3, 12.28, 9.73, 3.02] },
    colors: [],
  },
  'ozone.delta': {
    cells: 58, def: 'M', src: OZ + 'delta (31.12.2026)',
    sizes: { XS: [21.9, 11.33, 9.12, 2.44], S: [24, 11.86, 9.54, 2.55], M: [26, 12.33, 9.93, 2.66], L: [28.3, 12.86, 10.35, 2.77], XL: [31.1, 13.5, 10.87, 2.91] },
    colors: [],
  },
  'ozone.element': {
    cells: 35, def: 'M', src: OZ + 'element (31.12.2026)',
    sizes: { XXS: [19.05, 9.29, 7.62, 2.54], XS: [22.89, 10.2, 8.8, 2.79], S: [25, 10.6, 9.3, 2.91], M: [27.5, 11.1, 9.6, 3.06], L: [30.2, 11.7, 10, 3.2] },
    colors: [],
  },
  'ozone.vibe': {
    cells: 44, def: 'MS', src: OZ + 'vibe (31.12.2026)',
    sizes: { XS: [22.3, 10.59, 8.33, 2.62], S: [24.17, 11.02, 8.67, 2.72], MS: [25.84, 11.4, 8.97, 2.82], ML: [27.7, 11.8, 9.28, 2.92], L: [29.56, 12.19, 9.59, 3.01], XL: [31.9, 12.66, 9.96, 3.13] },
    colors: [],
  },
  'ozone.enzo': {
    cells: 82, def: 'M', src: OZ + 'enzo (31.12.2026)',
    sizes: { S: [22, 12.9, 10.1, 2.14], M: [23.7, 13.4, 10.5, 2.22], L: [25.7, 13.9, 10.9, 2.31] },
    colors: [],
  },



  // Kartlagt 31.12.2026 (vingekartlegging): mål fra produsentens side, uten mønster. Fargene står bare der produsenten
  // oppgir dem i tekst; ellers er vingen ensfarget til fargene er lagt inn.
  'nova.factor': {
    cells: 61, def: '21', design: 'novateline', src: 'https://www.nova.eu/en/gliders/previous-gliders/factor (31.12.2026)',
    sizes: { 19: [22.6, 11.64, 9.04, 2.44, 6.67, 0.63], 21: [25.03, 12.24, 9.51, 2.55, 7.02, 0.66], 23: [27.39, 12.81, 9.95, 2.68, 7.34, 0.69], 25: [29.75, 13.35, 10.37, 2.8, 7.65, 0.72] },
    colors: [
      { n: 'Blue', c: ['#1E4FC8', '#F4F4F4', '#F2C21B'], u: '#F4F4F4' },
    ],
  },
  'nova.mentor-5': {
    cells: 59, def: 'S', design: 'novateband', src: 'https://www.nova.eu/en/gliders/previous-gliders/mentor-5 (31.12.2026)',
    sizes: { XS: [24.16, 11.42, 8.87, 2.61, 6.76, 0.47], S: [26.49, 11.96, 9.29, 2.73, 7.08, 0.49], M: [28.88, 12.48, 9.7, 2.85, 7.39, 0.51], L: [31.24, 12.99, 10.09, 2.97, 7.69, 0.53] },
    colors: [
      { n: 'Lime', c: ['#A8CF2A', '#F4F4F4', '#11808A'], u: '#F4F4F4' },
    ],
  },
  'nova.ion-5': {
    def: 'S', design: 'novateband', src: 'https://www.nova.eu/en/gliders/previous-gliders/ion-5 (31.12.2026)',
    sizes: { XS: [24.31, 11.2, 8.5, 2.7, 6.57, 0.5], S: [26.69, 11.74, 8.9, 2.82, 6.87, 0.52], M: [29.12, 12.26, 9.29, 2.95, 7.17, 0.54], L: [31.44, 12.74, 9.66, 3.05, 7.46, 0.56] },
    colors: [
      { n: 'Steel', c: ['#3C5560', '#BDE6DE', '#F0715A'], u: '#BDE6DE' },
    ],
  },
  'nova.mentor-7-light': {
    cells: 66, def: 'S', design: 'novateband', src: 'https://www.nova.eu/en/gliders/mentor-7-light (31.12.2026)',
    sizes: { XXS: [21.12, 10.78, 8.65, 2.47, 6.47, null], XS: [23.36, 11.34, 9.1, 2.6, 6.81, null], S: [25.69, 11.89, 9.54, 2.72, 7.14, null], M: [27.99, 12.41, 9.96, 2.84, 7.45, null], L: [30.33, 12.92, 10.37, 2.96, 7.76, null] },
    colors: [
      { n: 'Lime', c: ['#C2E234', '#F4F4F4', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Red', c: ['#E2173A', '#F4F4F4', '#F4F4F4'], u: '#F4F4F4' },
      { n: 'Blue', c: ['#1F6BD8', '#F4F4F4', '#F4F4F4'], u: '#F4F4F4' },
    ],
  },
  'sky.atis-2': {
    cells: 53, def: 'M', src: 'https://sky-cz.com/en/atis-2-(2006-2010) (31.12.2026)',
    sizes: { S: [23.11, 10.86, 9.1, null, null, null], M: [25, 11.29, 9.47, null, null, null], L: [26.65, 11.66, 9.77, null, null, null], XL: [28.83, 12.12, 10.16, null, null, null] },
    colors: [],
  },
  'swing.mirage-rs-plus': {
    cells: 27, def: '11', src: 'https://www.swing.de/produkte/mirage-rs-plus/?lang=en (31.12.2026)',
    sizes: { 11: [11, 6.31, 5.18, null, null, null], 13: [13, 6.86, 5.63, null, null, null], '8.5': [8.5, 5.55, 4.57, null, null, null], '9.5': [9.5, 5.86, 4.82, null, null, null], '15.5': [15.5, 7.49, 6.12, null, null, null], '17.5': [17.5, 8, 6.6, null, null, null] },
    colors: [],
  },
  'advance.sigma-11': {
    cells: 65, def: '24', src: 'https://app.advance.ch/upload/product/documents/20210310_Handbuch_SIGMA11_EN.pdf (31.12.2026)',
    sizes: { 20: [20.4, 11.12, 8.87, 2.3, null, null], 22: [22, 11.56, 9.17, 2.39, null, null], 24: [23.6, 11.97, 9.49, 2.47, null, null], 26: [25.5, 12.45, 9.87, 2.57, null, null], 28: [27.4, 12.9, 10.23, 2.66, null, null] },
    colors: [],
  },
  'advance.pi-3': {
    cells: 38, def: '21', src: 'https://app.advance.ch/upload/product/documents/210222%20Handbuch%20PI3_EN.pdf (31.12.2026)',
    sizes: { 16: [16, 8.5, 7, null, null, null], 19: [19, 9.3, 7.6, null, null, null], 21: [21, 9.8, 8, null, null, null], 23: [23, 10.2, 8.4, null, null, null], 25: [25, 10.7, 8.7, null, null, null], 27: [27, 11.1, 9.1, null, null, null] },
    colors: [],
  },
  'advance.omega-xalps-2': {
    cells: 69, def: '23', src: 'https://app.advance.ch/upload/product/documents/171107_HB_OXA2_EN.pdf (31.12.2026)',
    sizes: { 22: [22, 12.45, 9.94, 2.22, null, 0.45], 23: [23, 12.73, 10.16, 2.27, null, 0.46], 24: [24.55, 13.15, 10.5, 2.34, null, 0.47] },
    colors: [],
  },
  'advance.omega-xalps-3': {
    cells: 63, def: '23', src: 'https://app.advance.ch/upload/product/documents/190703_Handbuch_OMEGA-XALPS3_Enduser_EN.pdf (31.12.2026)',
    sizes: { 22: [21.8, 12.31, 9.91, 2.22, null, 0.36], 23: [22.8, 12.59, 10.135, 2.27, null, 0.37], 24: [24.4, 13.03, 10.48, 2.35, null, 0.385] },
    colors: [],
  },
  'advance.epsilon-dls': {
    cells: 47, def: '26', design: 'advdls', src: 'https://app.advance.ch/upload/product/documents/221115%20PPR%20EPSILON%20DLS_EN.pdf (31.12.2026)',
    sizes: { 22: [22, 10.63, 8.23, 2.59, null, null], 24: [23.7, 11.05, 8.56, 2.7, null, null], 26: [25.7, 11.5, 8.91, 2.81, null, null], 28: [27.6, 11.92, 9.23, 2.91, null, null], 30: [29.6, 12.34, 9.56, 3.01, null, null] },
    colors: [
      { n: 'Spectra', c: ['#17A396', '#EE7420', '#F4F4F4'], u: '#E6E6E6' },
      { n: 'Royal', c: ['#2066AE', '#D8186B', '#F4F4F4'], u: '#E6E6E6' },
      { n: 'Gold', c: ['#EDB327', '#17A396', '#F4F4F4'], u: '#E6E6E6' },
      { n: 'Fire', c: ['#E8471E', '#146B6E', '#F4F4F4'], u: '#E6E6E6' },
    ],
  },
  // U-Turn: bare mønster og farger (mål står i vingefaktaene). Etter flybilder i omtaler.
  'uturn.blacklight': {
    design: 'novateline', src: 'https://xcmag.com/news/in-issue-144-paraglider-review-blacklight-en-b/ (01.01.2027)',
    colors: [{ n: 'Lime', c: ['#D6EA2C', '#1C1C1E', '#1C1C1E'], u: '#D6EA2C' }],
  },
  'uturn.blacklight-2': {
    design: 'novateline', src: 'https://xcmag.com/news/u-turn-release-the-en-b-blacklight-2/ (01.01.2027)',
    colors: [{ n: 'Blue', c: ['#1E73C8', '#B6E02E', '#142848'], u: '#1E73C8' }],
  },
  'uturn.infinity-4': {
    cells: 44, def: 'M', design: 'uturnflame', src: 'https://xcmag.com/news/u-turns-new-low-end-en-b-paraglider-the-infinity-4/ (tekniske data og fargetegning fra U-Turn, 01.01.2027)',
    sizes: { XS: [22.457, 10.817, 8.496, 2.526, null, 0.79], S: [24.454, 11.287, 8.865, 2.636, null, 0.823], SM: [26.45, 11.739, 9.22, 2.742, null, 0.863], M: [28.446, 12.174, 9.562, 2.843, null, 0.895], L: [30.941, 12.696, 9.972, 2.965, null, 0.931] },
    colors: [{ n: 'Color 01', c: ['#E3231B', '#F2E01E', '#1A1A1A'], u: '#E3231B' }, { n: 'Color 02', c: ['#1FB0E0', '#22B84A', '#1A1A1A'], u: '#E8E8E8' }, { n: 'Color 03', c: ['#E6E6E6', '#F08A1E', '#1A1A1A'], u: '#E6E6E6' }],
  },
  'niviuk.artik-3': {
    design: 'artik3', src: 'https://xcmag.com/news/niviuk-artik-3-new-en-c-paraglider/ (01.01.2027)',
    colors: [{ n: 'Red', c: ['#7A1C24', '#F4F4F4', '#E8782A'], u: '#7A1C24' }],
  },
  'gradient.bright-4': {
    design: 'gradband', src: 'https://xcmag.com/news/bright4-gradients-new-school-paraglider/ (01.01.2027)',
    colors: [{ n: 'Blue', c: ['#F2F4F6', '#1E4FC8', '#F2F4F6'], u: '#F2F4F6' }, { n: 'Yellow', c: ['#F4D21E', '#E3262A', '#F4F4F4'], u: '#F4D21E' }],
  },
  // Ozone, eldre modeller uten fargesoner på modellsidene: mønster og farger etter flybilder og fargetegninger i omtaler.
  'ozone.swift-6': {
    design: 'ozswoosh', src: 'https://xcmag.com/news/gear-news/ozone-swiftsix-released-lightweight-high-b/ (fargetegning fra Ozone, 01.01.2027)',
    colors: [
      { n: 'HTA-H', c: ['#C6F42B', '#EB33DD', '#506D85'], u: '#C6F42B' },
      { n: 'LOY-L', c: ['#0697DE', '#FF9204', '#FFFD36'], u: '#0697DE' },
      { n: 'WAP-W', c: ['#FFFFFF', '#506D85', '#9502D0'], u: '#FFFFFF' },
      { n: 'UKA-U', c: ['#FFCB00', '#000000', '#506D85'], u: '#FFCB00' },
    ],
  },
  'ozone.mantra-m4': {
    design: 'ozsplit', src: 'https://xcmag.com/news/ozone-mantra-m4-serial-class-paraglider/ (01.01.2027)',
    colors: [{ n: 'Yellow', c: ['#FFFFFF', '#FE0006', '#FE0006', '#E8D81E'], u: '#F4F4F4' }],
  },
  'ozone.magnum': {
    design: 'ozsplit', src: 'https://xcmag.com/news/38-m-magnum/ (01.01.2027)',
    colors: [{ n: 'Red', c: ['#FFFFFF', '#1A1A1A', '#1A1A1A', '#FE0006'], u: '#F4F4F4' }],
  },
  'ozone.rapido': {
    design: 'ozsplit', src: 'https://xcmag.com/news/gear-news/ozone-rapido-speed-wing/ (01.01.2027)',
    colors: [{ n: 'Blue', c: ['#0697DE', '#000000', '#000000', '#C6F42B'], u: '#0697DE' }],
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
 * fix: rettede koblinger (som matchGlider), model: valgt modell (id i registeret), pick: navnet på et fargevalg eller egne farger { c, u },
 * size: valgt størrelse (går foran størrelsen i teksten). sizes: størrelsene modellen har i registeret.
 */
// Seletøyet piloten vises i: valget fra Utstyr, ellers etter klassen og størrelsen. Tandem får to piloter, mini- og
// speedvinger (klassen, eller høyst 18 m² flatt) et lett åpent seletøy, skole- og EN A-vinger et vanlig åpent, resten pod.
export const HARNESSES = ['pod', 'open', 'light', 'tandem'];
export function harnessFor(cls, pick = null, area = null) {
  if (HARNESSES.includes(pick)) return pick;
  if (cls === 'T') return 'tandem';
  if (cls === 'S' || cls === 'M' || (area && area <= 18)) return 'light';
  return cls === 'A' ? 'open' : 'pod';
}
// Figuren i 3D: '' nøytral, 'f' kvinne, 'm' mann. Bare et valg av figur, ikke opplysninger om personen. Valget lagres
// som 'f', 'm' eller 'n' (nøytral med vilje); uten valg foreslås figuren ut fra fornavnet (figureFor).
export const FIGURES = ['', 'f', 'm'];
export const cleanFigure = (x) => (FIGURES.includes(x) ? x : '');
export const cleanFigureChoice = (x) => (['f', 'm', 'n'].includes(x) ? x : '');
export const figureFor = (choice, name) => (choice === 'n' ? '' : cleanFigure(choice) || figureFromName(name));
/** Figurene eieren har valgt for klubbpilotene (app_kv «pilots:figure3d»: { pilot: 'f' | 'm' }). */
export async function pilotFigures(main) {
  const r = await main.prepare("SELECT value FROM app_kv WHERE key = 'pilots:figure3d'").first().catch(() => null);
  try { return r ? JSON.parse(r.value) : {}; } catch { return {}; }
}
export function shapeFor(text, { fix = null, pick = null, model: mid = null, size: pickSize = null, harness = null, figure = '' } = {}) {
  const g0 = matchGlider(text, fix), g = pickSize ? { ...g0, size: String(pickSize) } : g0;
  // Valgt modell fra Utstyr går foran koblingen av teksten. Størrelsen leses fortsatt av teksten.
  const m = mid && modelById(mid) ? { id: mid, size: g.size || null } : g;
  const model = m.id ? modelById(m.id) : null;
  const s = m.id ? SHAPES[m.id] : null;
  const name = model ? `${model.brand} ${model.model}` : '';
  if (!s) {
    const [dims, cells] = (model && CLASS_SHAPE[model.cls]) || DEFAULT;
    return { id: m.id || null, name, cls: model?.cls || '', harness: harnessFor(model?.cls, harness, dims[0]), figure: cleanFigure(figure), size: m.size || null, known: false, dims, cells, minChord: null, pattern: [], colors: [NEUTRAL], color: own(pick) || NEUTRAL, colorSrc: own(pick) ? 'egen' : 'ingen' };
  }
  const keys = Object.keys(s.sizes || {});
  const size = keys.find((k) => norm(k) === norm(m.size)) || s.def;
  // Uten mål fra produsenten (bare fargene er kjent) brukes standardformen for klassen
  const d = (s.sizes || {})[size] || [...((model && CLASS_SHAPE[model.cls]) || DEFAULT)[0]];
  const raw = String(text || '').toLowerCase();
  const named = (s.colors || []).find((c) => raw.includes(c.n.toLowerCase()));
  const picked = typeof pick === 'string' ? (s.colors || []).find((c) => c.n.toLowerCase() === pick.toLowerCase()) : own(pick);
  return {
    id: m.id, name, cls: model?.cls || '', harness: harnessFor(model?.cls, harness, d[0]), figure: cleanFigure(figure), size: keys.length ? size : m.size || null, sizes: keys, known: !!(s.sizes || {})[size], dims: [d[0], d[1], d[2] ?? null, d[3] ?? null, d[4] ?? null], cells: s.cells || ((model && CLASS_SHAPE[model.cls]) || DEFAULT)[1], minChord: d[5] ?? null,
    pattern: s.pattern || PATTERNS[s.design] || [], colors: s.colors?.length ? s.colors : [NEUTRAL], color: picked || named || s.colors?.[0] || NEUTRAL, src: s.src,
    colorSrc: picked ? 'egen' : named ? 'navn' : s.colors?.length ? 'standard' : 'ingen',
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
// Nøkkelen for fargen på en klubbpilots vinge: piloten og modellen (id i vingeregisteret)
export const colorKey = (pilot, model) => pilot + '|' + model;
/** Fargene eieren har satt for klubbpilotenes vinger (app_kv «wings:colors» i hoveddatabasen). */
export async function wingColors(main) {
  const r = await main.prepare("SELECT value FROM app_kv WHERE key = 'wings:colors'").first().catch(() => null);
  try { return r ? JSON.parse(r.value) : {}; } catch { return {}; }
}
