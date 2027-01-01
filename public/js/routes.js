// Turer på samme rute og turer som gikk samme vei: to turer er på samme rute når linjen fra avgang gjennom termikkene til landing følger hverandre,
// målt med Fréchet-avstanden (den lengste avstanden mellom to punkter som går langs hver sin linje i samme retning, uten
// å gå bakover). Startstedet trenger ikke være det samme. Ruta bygges av analysen som alt er lagret på turen (to, th og
// ld i stats, js/summary.js, og i analysen av klubbsporene, js/extstats.js), så ingen spor må hentes for å finne dem.
// Samme vei (similar): turene følger hverandre i samme retning et godt stykke, også når den ene landet tidligere, fløy
// lenger eller startet lenger ute langs ruta. Turen motsatt vei er ikke med (den går bakover langs den andre).
// Brukes både i nettleseren (#/sammenlign) og på serveren (GET /api/ext/track-stats/route, src/extstats.js). Egen fil, så
// den kan testes uten resten av appen (tests/unit/routes.test.mjs).
(function (root) {
  'use strict';

  const R = 6371000, rad = Math.PI / 180;
  const dist = (a, b) => {
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  };
  // Punktene ruta jevnes ut til, langs linjen. Med 24 punkter er avstanden mellom dem 4 km på en tur på 100 km.
  const N = 24;
  // Grensen for samme rute: en firedel av hvor langt ruta går fra start, og minst 1,5 km (lokale turer)
  const MIN_M = 1500, SHARE = 0.25;
  // Ruter som går veldig ulikt langt (under halvparten), er ikke samme rute, selv om de begynner og slutter likt
  const LEN_RATIO = 0.5;
  // Høyst så mange punkter i en rute som sendes til serveren
  const MAX_POINTS = 64;

  const ok = (p) => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1]) && Math.abs(+p[0]) <= 90 && Math.abs(+p[1]) <= 180;
  const pt = (p) => ({ lat: +p[0], lon: +p[1] });

  /** Ruta fra analysen ({ to, th, ld }): avgang, termikkene i rekkefølge og landing. null uten avgang og landing. */
  function line(s) {
    if (!s || !ok(s.to) || !ok(s.ld)) return null;
    return [s.to, ...(Array.isArray(s.th) ? s.th.filter(ok) : []), s.ld].map(pt);
  }

  /** Ruta jevnet ut til n punkter med lik avstand langs linjen. */
  function resample(l, n = N) {
    if (!l || !l.length) return [];
    const cum = [0];
    for (let i = 1; i < l.length; i++) cum.push(cum[i - 1] + dist(l[i - 1], l[i]));
    const total = cum[cum.length - 1];
    if (!(total > 0)) return Array.from({ length: n }, () => ({ ...l[0] }));
    const out = [];
    let j = 0;
    for (let k = 0; k < n; k++) {
      const want = (total * k) / (n - 1);
      while (j < l.length - 2 && cum[j + 1] < want) j++;
      const seg = cum[j + 1] - cum[j], f = seg > 0 ? Math.min(1, Math.max(0, (want - cum[j]) / seg)) : 0;
      out.push({ lat: l[j].lat + (l[j + 1].lat - l[j].lat) * f, lon: l[j].lon + (l[j + 1].lon - l[j].lon) * f });
    }
    return out;
  }

  /** Lengst fra avgangen langs ruta, i meter. */
  const extent = (l) => (l && l.length ? Math.max(...l.map((p) => dist(l[0], p))) : 0);

  /** Diskret Fréchet-avstand mellom to utjevnede ruter, i meter. */
  function frechet(a, b) {
    const n = a.length, m = b.length;
    if (!n || !m) return Infinity;
    let prev = new Float64Array(m), cur = new Float64Array(m);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) {
        const d = dist(a[i], b[j]);
        if (i === 0 && j === 0) cur[j] = d;
        else if (i === 0) cur[j] = Math.max(cur[j - 1], d);
        else if (j === 0) cur[j] = Math.max(prev[j], d);
        else cur[j] = Math.max(Math.min(prev[j], prev[j - 1], cur[j - 1]), d);
      }
      [prev, cur] = [cur, prev];
    }
    return prev[m - 1];
  }

  /** Grensen i meter for ruter som skal regnes som samme som denne. */
  const limit = (l) => Math.max(MIN_M, SHARE * extent(l));

  /**
   * Ruta til turen det sammenlignes med, klar til å sjekke mange andre mot: { pts, ext, lim }.
   * l: en rute fra line(), eller punkter som alt er jevnet ut.
   */
  function base(l) {
    if (!l || l.length < 2) return null;
    const pts = l.length === N ? l : resample(l);
    const ext = extent(pts);
    return { pts, ext, lim: Math.max(MIN_M, SHARE * ext) };
  }

  /** Er l (en rute fra line()) samme rute som b (fra base())? { d: avstand i meter, score: 0–1, lavest er likest } eller null. */
  function match(b, l) {
    if (!b || !l || l.length < 2) return null;
    // Start og landing må være innen grensen, ellers kan ikke Fréchet-avstanden være det heller
    if (dist(b.pts[0], l[0]) > b.lim || dist(b.pts[b.pts.length - 1], l[l.length - 1]) > b.lim) return null;
    const pts = resample(l), ext = extent(pts), big = Math.max(ext, b.ext);
    if (big > 2 * MIN_M && Math.min(ext, b.ext) / big < LEN_RATIO) return null;
    const d = frechet(b.pts, pts);
    return d <= b.lim ? { d: Math.round(d), score: d / b.lim } : null;
  }

  // Samme vei: begge går minst 3 km fra start, og den ene følger den andre i samme retning innenfor en korridor på
  // halvparten av den korteste (minst 2 km), til den ene slutter. Starten kan være et annet sted langs den andre (høyst
  // 60 % ut), og de må følges minst 3 km og en femdel av ruta det sammenlignes med. Litt bakover går (sirkling i
  // termikk ved starten): høyst en femdel av korridoren, og minst 800 m.
  const PART_MIN_M = 3000, PART_REACH = 0.2, DENSE = 97, WIDE = 0.5, WIDE_MIN = 2000, JOIN = 0.6, END = DENSE - 2, BACK_M = 800;
  const pathLen = (l) => { let t = 0; for (let i = 1; i < l.length; i++) t += dist(l[i - 1], l[i]); return t; };

  /**
   * Følger punktene i a (i rekkefølge) linjen b i samme retning, innen lim meter, til b slutter? { d: største avvik,
   * from og to: hvor langs b (0–1) a kom inn og slapp, end: a nådde slutten av b } eller null. a kan komme inn et
   * stykke ut langs b, men ikke gå bakover langs den.
   */
  function follow(a, b, lim = Infinity) {
    const d = resample(b, DENSE), step = pathLen(d) / (DENSE - 1) || 1;
    const back = Math.ceil(Math.max(BACK_M, Number.isFinite(lim) ? lim / 5 : 0) / step);
    let maxD = 0, top = 0, from = 0, end = false;
    for (const [i, p] of a.entries()) {
      let bj = 0, bd = Infinity;
      for (let j = 0; j < d.length; j++) { const x = dist(p, d[j]); if (x < bd) { bd = x; bj = j; } }
      if (i === 0) { if (bj > JOIN * (DENSE - 1)) return null; from = top = bj; }
      if (bd > lim || bj < top - back) return null;
      top = Math.max(top, bj); maxD = Math.max(maxD, bd);
      if (top >= END) { end = true; break; }
    }
    return { d: maxD, from: from / (DENSE - 1), to: top / (DENSE - 1), end };
  }

  /**
   * Samme rute, eller samme vei: { kind: 'same' | 'shorter' | 'longer', late, d: avvik i meter, reach, score } eller
   * null. shorter: l landet tidligere enn b, langs ruta til b. longer: l fortsatte lenger enn b. late: l startet et
   * stykke ute langs ruta til b. reach: andelen av ruta til b som l fulgte. Lavest score er likest, og samme rute kommer
   * alltid foran samme vei. Turen motsatt vei er ikke med.
   */
  function similar(b, l) {
    const same = match(b, l);
    if (same) return { kind: 'same', late: false, d: same.d, reach: 1, score: same.score };
    if (!b || !l || l.length < 2) return null;
    const pts = resample(l), ext = extent(pts);
    if (Math.min(ext, b.ext) < PART_MIN_M) return null;
    const lim = Math.max(WIDE_MIN, WIDE * Math.min(ext, b.ext)), lb = pathLen(b.pts), ll = pathLen(pts);
    // l langs b (l startet ved eller etter b), ellers b langs l (l startet før b)
    const f1 = follow(pts, b.pts, lim), f2 = f1 ? null : follow(b.pts, pts, lim);
    let hit = null;
    if (f1) hit = { late: f1.from > 0.08, kind: f1.end ? 'longer' : 'shorter', part: (f1.to - f1.from) * lb, d: f1.d };
    else if (f2) hit = { late: false, kind: f2.end ? 'shorter' : 'longer', part: (f2.to - f2.from) * ll, d: f2.d };
    if (!hit || hit.part < Math.max(PART_MIN_M, PART_REACH * lb)) return null;
    const reach = Math.min(1, hit.part / lb);
    return { kind: hit.kind, late: hit.late, d: Math.round(hit.d), reach: +reach.toFixed(2), score: 1 + (1 - reach) + hit.d / lim / 2 };
  }

  /** Den korteste ruta (hvor langt fra start, i meter) som kan være samme rute eller samme vei som b, til filteret i databasen. */
  const minExtent = (b) => (b.ext < PART_MIN_M ? b.ext * LEN_RATIO : PART_MIN_M);
  /** Hvor langt fra ruta en tur kan starte og fortsatt være samme vei: korridoren rundt den. */
  const startRadius = (b) => Math.max(b.lim, b.ext < PART_MIN_M ? 0 : Math.max(WIDE_MIN, WIDE * b.ext));
  /** Punktene langs ruta der en tur på samme vei kan starte (de første 60 %). */
  const startPath = (b) => b.pts.slice(0, Math.max(1, Math.ceil(b.pts.length * JOIN)));

  /** Ruta som tekst til serveren: «lat,lon;lat,lon;…» med fire desimaler (omtrent 10 m). */
  const encode = (l) => resample(l).map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join(';');

  /** Teksten fra encode() tilbake til punkter, eller null når den ikke er gyldig. */
  function decode(s) {
    if (typeof s !== 'string' || s.length > MAX_POINTS * 24) return null;
    const parts = s.split(';');
    if (parts.length < 2 || parts.length > MAX_POINTS) return null;
    const out = [];
    for (const x of parts) {
      if (!/^-?\d{1,3}(\.\d{1,6})?,-?\d{1,3}(\.\d{1,6})?$/.test(x)) return null;
      const p = x.split(',');
      if (!ok(p)) return null;
      out.push(pt(p));
    }
    return out;
  }

  root.Routes = { N, MIN_M, PART_MIN_M, line, resample, extent, frechet, limit, base, match, similar, follow, minExtent, startRadius, startPath, encode, decode, dist };
})(typeof window !== 'undefined' ? window : globalThis);
