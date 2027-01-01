// 3D-visning med three.js: terreng fra høydefliser (høyden kodet i RGB), flyfoto eller topokart som tekstur,
// sporet som en farget linje med et «gardin»-bånd ned til bakken, og en markør for avspilling.
(function () {
  'use strict';
  // Største og minste verdi uten spredning (...): Math.max(...liste) sprenger stakken på lange lister.
  const maxOf = (a, f = (x) => x) => { let m = -Infinity; for (const x of a) { const v = f(x); if (v > m) m = v; } return m; };
  const minOf = (a, f = (x) => x) => { let m = Infinity; for (const x of a) { const v = f(x); if (v < m) m = v; } return m; };
  // Flisene fra oppsettet for kildene (js/sources.js): tiles.elev (høyde), tiles.sat og tiles.topo (tekstur)
  const tileUrl = (k) => (z, x, y) => window.Src.url('tiles.' + k, { z, x, y }) || 'data:,';
  const ELEV = tileUrl('elev');
  const IMG = { sat: tileUrl('sat'), topo: tileUrl('topo') };
  const ORIGIN = 20037508.342789244;
  // Avstanden fra kameraet til piloten du følger (meter), når følgingen starter
  const CHASE = 1500;
  const merc = (lat, lon) => {
    const x = (lon * ORIGIN) / 180;
    const y = (Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * ORIGIN) / Math.PI;
    return [x, y];
  };
  const tileOf = (lat, lon, z) => {
    const n = 2 ** z;
    const x = Math.floor(((lon + 180) / 360) * n);
    const r = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
    return [x, y];
  };
  const tileMerc = (x, y, z) => { const s = (2 * ORIGIN) / 2 ** z; return [-ORIGIN + x * s, ORIGIN - y * s]; };

  // Bildeflisene som lastes for én 3D-visning. cancel() stopper de som ikke er ferdige, så de ikke tar båndbredde
  // fra neste side når du går videre.
  function loader() {
    const pend = new Map();
    let dead = false;
    return {
      img(url) {
        if (dead) return Promise.resolve(null);
        return new Promise((res) => {
          const im = new Image();
          const done = (v) => { pend.delete(im); res(v); };
          im.crossOrigin = 'anonymous';
          im.onload = () => done(im);
          im.onerror = () => done(null);
          pend.set(im, done);
          im.src = url;
        });
      },
      cancel() {
        dead = true;
        for (const [im, done] of pend) { im.onload = im.onerror = null; im.src = ''; done(null); }
      },
      get dead() { return dead; },
    };
  }

  let maxTex = 0;
  const maxTextureSize = () => {
    if (!maxTex) { try { const gl = document.createElement('canvas').getContext('webgl'); maxTex = gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : 4096; gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { maxTex = 4096; } }
    return maxTex;
  };

  // Flisene x0–x1, y0–y1 i zoom z satt sammen til ett lerret. under(ctx, W, H) tegner først et grovere bilde av samme
  // område, så fliser som ikke kommer, ikke blir svarte. read: lerretet skal leses (høydedataene).
  async function mosaic(L, urlFn, z, x0, y0, x1, y1, { under, read } = {}) {
    const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d', read ? { willReadFrequently: true } : undefined);
    if (under) under(ctx, W, H);
    const jobs = [];
    let ok = 0;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      jobs.push(L.img(urlFn(z, x, y)).then((im) => { if (im) { ctx.drawImage(im, (x - x0) * 256, (y - y0) * 256); ok++; } }));
    }
    await Promise.all(jobs);
    return { canvas: cv, ok, total: jobs.length };
  }

  // Fargene for stig og synk er de samme som på kartet (js/charts.js)
  const { VARIO_STOPS } = Charts;
  const colorFor = (v) => new THREE.Color(Charts.varioColor(v));
  // Høyde: lav (grønn) → høy (rød)
  // Gardinen: samme farge som sporet, men mørkere, og den blekner mot bakken så den ikke skygger for andre spor.
  const CURTAIN = { dark: 0.6, top: 0.32, bottom: 0.04 };
  function curtainRGBA(col, out, j) {
    const r = col.r * CURTAIN.dark, g = col.g * CURTAIN.dark, b = col.b * CURTAIN.dark;
    out.set([r, g, b, CURTAIN.top, r, g, b, CURTAIN.bottom], j * 8);
  }
  function colorAlt(a, lo, hi) { return new THREE.Color().setHSL(0.33 - 0.33 * Math.max(0, Math.min(1, (a - lo) / Math.max(1, hi - lo))), 0.75, 0.5); }

  // Vingene: formen og fargene kommer fra vingeregisteret på serveren (src/wingshapes.js, /api/wings/shapes):
  // { dims: [flatt areal, flat spenn, projisert spenn, rotkorde, linelengde], cells, minChord, pattern } og fargevalget
  // { c: [hovedfarge, aksenter …], u: underside }. Uten form brukes en vanlig vinge.
  const WING_DEFAULT = { cells: 45, dims: [24, 11.6, 9.2], pattern: [] };
  // Avstand fra (x, y) til linjestykket (x0, y0)–(x1, y1)
  const segDist = (x, y, x0, y0, x1, y1) => {
    const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - x0 - t * dx, y - y0 - t * dy);
  };
  const inPoly = (x, y, p) => {
    let ins = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i], [xj, yj] = p[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  };
  // Fargen på ett punkt av vingen etter mønsteret. u: -1–1 langs spennet, v: 0 (framkant) – 1 (bakkant), up: oversiden.
  // half: halve flate spennet og croot: rotkorden i meter, så strekbredden w i mønsteret er i meter.
  function wingPaint(pattern, col, u, v, up, half, croot) {
    const a = Math.abs(u), c = col.c || [], pick = (z) => (z === 'u' ? col.u || c[0] : c[z] || c[0]);
    let out = up ? c[0] : col.u || c[0];
    for (const it of pattern || []) {
      const side = it.s || 't';
      if (!side.includes(up ? 't' : 'b')) continue;
      // sg: mønsteret er ikke speilet, og x går fra −1 (venstre tupp) til 1 (høyre tupp)
      const x = it.sg ? u : a;
      let hit = false;
      if (it.t === 'box') hit = x >= it.a[0] && x <= it.a[1] && v >= it.v[0] && v <= it.v[1];
      else if (it.t === 'poly') hit = inPoly(x, v, it.p);
      else if (it.t === 'seg') {
        for (let i = 0; i + 1 < it.p.length && !hit; i++) {
          const [p0, p1] = [it.p[i], it.p[i + 1]];
          hit = segDist(x * half, v * croot, p0[0] * half, p0[1] * croot, p1[0] * half, p1[1] * croot) < (it.w || 0.15);
        }
      }
      if (hit) out = pick(it.z);
    }
    return out || '#B8C4CC';
  }

  // Paraglider ut fra målene: kalotten er en bue der flat spenn er buelengden og projisert spenn er korden, med
  // vingeprofil, korde som avtar mot tuppene og celler som buler litt mellom ribbene. Hele kalotten er én mesh med
  // farger per hjørne, så mange piloter på iPad ikke gir mange tegnekall. Fremover er +z, spennvidden langs x, og
  // piloten står i origo. size: projisert spenn på en vanlig vinge (9,3 m), så vingene beholder størrelsen mot hverandre.
  // animate() gir pendelsving og litt bevegelse i vingen.
  // Piloten under vingen, i ett av fire seletøy (fram er +z, opp er +y, venstre er +x, mål i vingens størrelse):
  //  pod: liggende bakover i et oppblåst skall med avkuttet hale og lang nese
  //  open: sittende i vanlig seletøy der duken buer seg rundt rygg og sete, med beskytter under
  //  light: lett seletøy (som til mini- og speedvinger): tynn hvit rygg og et lårstykke rundt hvert lår
  //  tandem: to i åpent seletøy, passasjeren foran og litt lavere, med spredestag
  // Kroppen er myke deler (ellipsoider og avsmalnende lemmer med ledd) med menneskelige mål: hals, skuldre, albuer,
  // hansker i bremsene, knær og støvler. Alt utenom armene og hodet slås sammen til én geometri med farge per hjørne,
  // delt mellom pilotene. Nær kameraet vises en detaljert modell der armene og hodet beveger seg (brems og blikk i
  // svingen), på avstand en enkel med færre flater (THREE.LOD).
  const HARNESSES = ['pod', 'open', 'light', 'tandem'];
  const PILOT_GEO = new Map();
  let PILOT_MAT = null;
  // Skallet til poden: tverrsnitt langs z (z, midt y, halv bredde, halv høyde, øvre kant), lukket i halen og nesen.
  // Øvre kant kuttes i cockpiten, så overkroppen stikker opp.
  const POD = [
    [-0.105, 0.035, 0.03, 0.055, 0.09], [-0.1, 0.035, 0.042, 0.065, 0.1], [-0.07, 0.03, 0.046, 0.068, 0.095],
    [-0.035, 0.012, 0.046, 0.055, 0.03], [0.01, 0, 0.044, 0.045, 0.024], [0.06, -0.008, 0.038, 0.038, 0.03],
    [0.11, -0.014, 0.03, 0.03, 0.03], [0.16, -0.018, 0.021, 0.022, 0.03], [0.19, -0.02, 0.01, 0.012, 0.03],
  ];
  function podShell(seg) {
    const R = seg * 2, pos = [], col = [], idx = [];
    const BLACK = lin('#1A1D21'), BLUE = lin('#1F3550');
    for (const [z, yc, w, h, top] of POD) {
      const c = z < -0.04 || z > 0.17 ? BLACK : BLUE;
      for (let i = 0; i < R; i++) {
        const t = (i / R) * Math.PI * 2;
        pos.push(Math.sin(t) * w, Math.min(yc + Math.cos(t) * h, top), z); col.push(c.r, c.g, c.b);
      }
    }
    for (let k = 0; k < POD.length - 1; k++) for (let i = 0; i < R; i++) {
      const a = k * R + i, b = k * R + ((i + 1) % R), c = a + R, d = b + R;
      idx.push(a, c, b, b, c, d);
    }
    // Endene: et midtpunkt i halen og i nesen
    for (const [k, flip] of [[0, true], [POD.length - 1, false]]) {
      const [z, yc] = POD[k], m = pos.length / 3;
      pos.push(0, yc, z); col.push(BLACK.r, BLACK.g, BLACK.b);
      for (let i = 0; i < R; i++) { const a = k * R + i, b = k * R + ((i + 1) % R); idx.push(...(flip ? [m, a, b] : [m, b, a])); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  // Slår sammen deler [geometri, matrise, farge eller null (fargene i geometrien)] til én geometri med farge per hjørne
  // Fargene i hjørnene må være lineære, siden bildet ut er sRGB
  const lin = (c) => new THREE.Color(c).convertSRGBToLinear();
  function mergeParts(parts) {
    let n = 0;
    for (const [g] of parts) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    let o = 0;
    for (const [g, m, c] of parts) {
      nm.getNormalMatrix(m);
      const P = g.attributes.position, N = g.attributes.normal;
      for (let i = 0; i < P.count; i++, o++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m); pos.set([v.x, v.y, v.z], o * 3);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], o * 3);
        if (c) col.set([c.r, c.g, c.b], o * 3); else col.set([g.attributes.color.getX(i), g.attributes.color.getY(i), g.attributes.color.getZ(i)], o * 3);
      }
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  }
  // Byggeklosser for kroppen: delene er [geometri, matrise, farge]
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const UP = V3(0, 1, 0);
  const at = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V3(sx, sy, sz));
  const ni = (g) => (g.index ? g.toNonIndexed() : g);
  // Ellipsoide med halvaksene rx, ry, rz
  const blob = (parts, seg, color, [x, y, z], [rx, ry, rz], rot = [0, 0, 0]) =>
    parts.push([ni(new THREE.SphereGeometry(1, seg * 2, seg)), at(x, y, z, ...rot, rx, ry, rz), lin(color)]);
  // Avsmalnende lem fra a til b (radius r1 til r2) med et kuleledd i b
  function limb(parts, seg, color, a, b, r1, r2, joint = true) {
    const d = V3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
    const m = new THREE.Matrix4().compose(V3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, V3(1, 1, 1));
    parts.push([ni(new THREE.CylinderGeometry(r2, r1, len, seg * 2, 1, true)), m, lin(color)]);
    if (joint) parts.push([ni(new THREE.SphereGeometry(r2, seg * 2, seg)), at(...b), lin(color)]);
  }
  // Duk som buer seg: en flate langs banen pts ([y, z]) med bredden w, kantene løftet (dybde cup) som en bøtte
  function sheet(parts, seg, color, x0, pts, w, cup) {
    const nx = seg + 2, pos = [], idx = [];
    const curve = new THREE.CatmullRomCurve3(pts.map(([y, z]) => V3(0, y, z)));
    const ny = seg * 3;
    for (let j = 0; j <= ny; j++) {
      const p = curve.getPoint(j / ny), t = curve.getTangent(j / ny), nrm = V3(0, -t.z, t.y); // normalen innover
      for (let i = 0; i <= nx; i++) {
        const u = -1 + (2 * i) / nx, lift = cup * u * u;
        pos.push(x0 + u * w, p.y + nrm.y * lift, p.z + nrm.z * lift);
      }
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    parts.push([g.toNonIndexed(), new THREE.Matrix4(), lin(color)]);
  }
  // Hodet: hode med kinn, nese og hake i hudfarge, hjelm i pilotens farge over, mørkt visir foran og hakestropp
  function headGeometry(helmet, seg) {
    const parts = [], SKIN = '#D9AE8A';
    blob(parts, seg, SKIN, [0, -0.004, 0.002], [0.021, 0.026, 0.023]);
    blob(parts, seg, SKIN, [0, -0.016, 0.012], [0.013, 0.01, 0.012]);
    if (seg > 5) blob(parts, 4, '#C99A76', [0, -0.005, 0.024], [0.0035, 0.005, 0.004]);
    parts.push([ni(new THREE.SphereGeometry(0.028, seg * 2, seg, 0, Math.PI * 2, 0, 1.75)), at(0, 0.002, -0.002, -0.12, 0, 0, 1, 0.95, 1.08), lin(helmet)]);
    parts.push([ni(new THREE.SphereGeometry(0.0285, seg * 2, seg, Math.PI / 2 - 0.9, 1.8, 1.1, 0.5)), at(0, 0.002, -0.001, -0.12, 0, 0, 1, 0.95, 1.08), lin('#161B20')]);
    if (seg > 5) parts.push([ni(new THREE.TorusGeometry(0.019, 0.0018, 4, seg * 2, Math.PI)), at(0, -0.006, 0.004, 0, Math.PI / 2, Math.PI), lin('#1C2328')]);
    return mergeParts(parts);
  }
  // En arm fra skulderen til hansken i bremsen, bygd rundt skulderen (origo), så den kan dras ned i sving
  function armGeometry(side, seg) {
    const parts = [], s = side, JACKET = '#4E6476', GLOVE = '#1C2328';
    blob(parts, seg, JACKET, [0, 0, 0], [0.011, 0.01, 0.011]);
    limb(parts, seg, JACKET, [0, 0, 0], [s * 0.02, -0.016, 0.026], 0.0085, 0.007);
    limb(parts, seg, JACKET, [s * 0.02, -0.016, 0.026], [s * 0.012, 0.016, 0.034], 0.007, 0.0055, false);
    blob(parts, seg, GLOVE, [s * 0.012, 0.022, 0.035], [0.007, 0.009, 0.0075]);
    return mergeParts(parts);
  }
  // Kroppen og seletøyet uten armer og hode. Gir { geo, heads: [[x, y, z]], arms: [[side, x, y, z]] }
  // Figuren: '' nøytral, 'f' kvinne (smalere skuldre, litt bredere hofter, hestehale under hjelmen), 'm' mann (bredere
  // skuldre og bryst). Samme utstyr og ikke overdrevet. Valget gjelder bare figuren i 3D.
  const FIGURES = { '': { sh: 1, hip: 1, chest: 1, hair: false }, f: { sh: 0.86, hip: 1.1, chest: 0.94, hair: true }, m: { sh: 1.14, hip: 0.95, chest: 1.1, hair: false } };
  function pilotGeometry(kind, helmet, lite, figure = '') {
    const F = FIGURES[figure] || FIGURES[''];
    const key = kind + helmet + (lite ? 'l' : '') + figure;
    if (PILOT_GEO.has(key)) return PILOT_GEO.get(key);
    const seg = lite ? 4 : 8, parts = [], heads = [], arms = [];
    const JACKET = '#4E6476', LEGS = '#2B3640', BOOT = '#3B2F28', SEAT = '#3A4650', WHITE = '#EEF1F3', STRAP = '#1C2328';
    // Hestehale under hjelmen, bak i nakken og ned langs ryggen (tilt = hvor mye ryggen heller bakover)
    const hair = ([x, y, z], tilt) => {
      const c = Math.cos(tilt), sn = Math.sin(tilt), P = (dy, dz) => [x, y + dy * c - dz * sn, z + dy * sn + dz * c];
      blob(parts, seg, '#5A3B26', P(-0.012, -0.024), [0.01, 0.009, 0.008]);
      limb(parts, seg, '#5A3B26', P(-0.016, -0.028), P(-0.042, -0.034), 0.0065, 0.004);
    };
    // Sittende person med hofta i (0, y0, z0)
    const person = (z0, y0, harness) => {
      const T = (dy, dz) => [0, y0 + dy, z0 + dz];
      blob(parts, seg, LEGS, T(0.004, -0.004), [0.022 * F.hip, 0.016, 0.02]);
      blob(parts, seg, JACKET, T(0.03, -0.012), [0.022 * (F.hip + 1) / 2, 0.026, 0.017], [-0.25, 0, 0]);
      blob(parts, seg, JACKET, T(0.058, -0.022), [0.027 * F.sh, 0.022, 0.018 * F.chest], [-0.3, 0, 0]);
      limb(parts, seg, '#D9AE8A', T(0.075, -0.026), T(0.088, -0.028), 0.0075, 0.007, false);
      heads.push(T(0.104, -0.03));
      arms.push([1, 0.026 * F.sh, y0 + 0.07, z0 - 0.024], [-1, -0.026 * F.sh, y0 + 0.07, z0 - 0.024]);
      if (F.hair) hair(T(0.104, -0.03), -0.3);
      for (const x of [-0.012 * F.hip, 0.012 * F.hip]) {
        const hip = [x, y0, z0 + 0.004], knee = [x * 1.25, y0 + 0.006, z0 + 0.052], ankle = [x * 1.25, y0 - 0.04, z0 + 0.064];
        limb(parts, seg, LEGS, hip, knee, 0.012, 0.0095);
        limb(parts, seg, LEGS, knee, ankle, 0.009, 0.0065, false);
        blob(parts, seg, BOOT, [ankle[0], ankle[1] - 0.004, ankle[2] + 0.007], [0.0085, 0.008, 0.015], [0.2, 0, 0]);
      }
      if (harness === 'open') {
        // Duken går fra skulderhøyde ned bak ryggen, under setet og fram under lårene, med beskytter under
        sheet(parts, seg, SEAT, 0, [[0.075, -0.05], [0.04, -0.042], [0.005, -0.03], [-0.016, -0.005], [-0.016, 0.03], [-0.008, 0.058]].map(([y, z]) => [y0 + y, z0 + z]), 0.031, 0.012);
        blob(parts, seg, '#2E3740', T(-0.026, 0.005), [0.027, 0.012, 0.034]);
        for (const x of [-0.024, 0.024]) blob(parts, 4, STRAP, [x, y0 + 0.018, z0 + 0.006], [0.004, 0.006, 0.004]);
      } else {
        // Lett: smal hvit rygg og et hvitt lårstykke rundt hvert lår, stropper opp til karabinene
        sheet(parts, seg, WHITE, 0, [[0.07, -0.046], [0.035, -0.038], [0.004, -0.024], [-0.012, -0.004]].map(([y, z]) => [y0 + y, z0 + z]), 0.026, 0.008);
        for (const x of [-0.013, 0.013]) sheet(parts, seg, WHITE, x * 1.1, [[-0.006, -0.002], [-0.014, 0.018], [-0.01, 0.04]].map(([y, z]) => [y0 + y, z0 + z]), 0.013, 0.012);
        for (const x of [-0.024, 0.024]) limb(parts, 4, STRAP, [x, y0 + 0.02, z0 + 0.004], [x * 0.9, y0 + 0.068, z0 - 0.03], 0.0022, 0.0022, false);
      }
    };
    if (kind === 'pod') {
      // Liggende bakover i skallet: overkroppen og hodet over cockpitkanten, beina inne i nesen
      parts.push([ni(podShell(seg)), new THREE.Matrix4(), null]);
      parts.push([ni(new THREE.BoxGeometry(0.05, 0.007, 0.03)), at(0, 0.026, 0.045, -0.35), lin(STRAP)]);
      blob(parts, seg, JACKET, [0, 0.032, -0.03], [0.023 * (F.hip + 1) / 2, 0.03, 0.017], [-0.85, 0, 0]);
      blob(parts, seg, JACKET, [0, 0.055, -0.052], [0.027 * F.sh, 0.02, 0.018 * F.chest], [-0.9, 0, 0]);
      if (F.hair) hair([0, 0.094, -0.072], -0.9);
      limb(parts, seg, '#D9AE8A', [0, 0.068, -0.062], [0, 0.08, -0.068], 0.0075, 0.007, false);
      heads.push([0, 0.094, -0.072]);
      arms.push([1, 0.027 * F.sh, 0.065, -0.05], [-1, -0.027 * F.sh, 0.065, -0.05]);
    } else if (kind === 'tandem') {
      person(-0.04, 0.012, 'open');
      person(0.05, -0.03, 'open');
      limb(parts, 4, STRAP, [-0.055, 0.09, 0.005], [0.055, 0.09, 0.005], 0.0025, 0.0025, false);
    } else person(0, 0, kind === 'light' ? 'light' : 'open');
    const arm = { 1: armGeometry(1, seg), '-1': armGeometry(-1, seg) };
    // Den enkle modellen har armene i kroppen (færre tegnekall), den detaljerte har dem for seg, så de kan bremse
    if (lite) for (const [side, x, y, z] of arms.splice(0)) parts.push([arm[side].clone(), at(x, y, z), null]);
    const out = { geo: mergeParts(parts), heads, arms, head: headGeometry(helmet, seg), arm };
    PILOT_GEO.set(key, out);
    return out;
  }
  // Ett nivå av piloten: kroppen, hodene og armene som egne deler (animate beveger hodene og armene)
  function pilotLevel(size, kind, helmet, lite, ud, figure) {
    const { geo, heads, arms, head, arm } = pilotGeometry(kind, helmet, lite, figure);
    const g = new THREE.Group(), body = new THREE.Mesh(geo, PILOT_MAT);
    body.scale.setScalar(size); g.add(body);
    for (const [x, y, z] of heads) {
      const h = new THREE.Mesh(head, PILOT_MAT); h.scale.setScalar(size); h.position.set(x * size, y * size, z * size); g.add(h); ud.heads.push(h);
    }
    for (const [side, x, y, z] of arms) {
      const a = new THREE.Mesh(arm[side], PILOT_MAT); a.scale.setScalar(size); a.position.set(x * size, y * size, z * size); a.userData.side = side; g.add(a); ud.arms.push(a);
    }
    return g;
  }
  // Piloten med detaljert modell nært kameraet og enkel modell lenger unna. lite (andre piloter) gir bare den enkle.
  function pilotModel(size, kind, helmet, lite, figure = '') {
    if (!HARNESSES.includes(kind)) kind = 'pod';
    if (!PILOT_MAT) PILOT_MAT = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const ud = { heads: [], arms: [] }, g = new THREE.Group();
    const lod = new THREE.LOD();
    if (!FIGURES[figure]) figure = '';
    if (!lite) lod.addLevel(pilotLevel(size, kind, helmet, false, ud, figure), 0);
    lod.addLevel(pilotLevel(size, kind, helmet, true, ud, figure), lite ? 0 : size * 2.5);
    g.add(lod); g.userData = ud;
    return g;
  }

  // Hangglider: et deltaseil med pilen bakover, litt bue i seilet, styrebøyle (A-ramme) under kjølen og piloten
  // liggende i selen under. Farge 1 i seilet og farge 2 i et bånd langs framkanten.
  function hangModel(size, wing = {}, cache = new Map()) {
    const shape = wing.shape || WING_DEFAULT;
    const col = wing.color || { c: ['#B8C4CC', '#56656F'], u: '#DDE3E7' };
    const k = size / 9.3, lite = !!wing.lite;
    const b = 10, croot = 2.9, sweep = 2.2, hY = 1.9;
    const key = JSON.stringify(['hg', col, size, lite]);
    let geo = cache.get(key);
    if (!geo) {
      const N = lite ? 8 : 20, M = lite ? 4 : 8, pos = [], cols = [];
      const rgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h)), x = m ? parseInt(m[1], 16) : 0x999999; return [(x >> 16) / 255, ((x >> 8) & 255) / 255, (x & 255) / 255]; };
      const c0 = rgb((col.c || [])[0]), c1 = rgb((col.c || [])[1] || (col.c || [])[0]), cu = rgb(col.u || (col.c || [])[0]);
      const at = (u, v) => {
        const au = Math.abs(u), chord = croot * (1 - 0.78 * au), zLE = 0.9 * croot - sweep * au;
        return [u * (b / 2) * k, (hY + 0.35 * au + 0.12 * chord * Math.sin(Math.PI * v)) * k, (zLE - v * chord) * k];
      };
      for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
        const u0 = -1 + (2 * i) / N, u1 = -1 + (2 * (i + 1)) / N, v0 = j / M, v1 = (j + 1) / M;
        const A = at(u0, v0), B = at(u1, v0), C = at(u1, v1), D = at(u0, v1), c = v0 < 0.18 ? c1 : c0;
        // Oversiden og undersiden (litt under, i undersidefargen)
        pos.push(...A, ...B, ...C, ...A, ...C, ...D);
        for (let q = 0; q < 6; q++) cols.push(...c);
        const dn = (P) => [P[0], P[1] - 0.02 * k, P[2]];
        pos.push(...dn(A), ...dn(C), ...dn(B), ...dn(A), ...dn(D), ...dn(C));
        for (let q = 0; q < 6; q++) cols.push(...cu);
      }
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      cache.set(key, geo);
    }
    const g = new THREE.Group(), cells = new THREE.Group();
    cells.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    g.add(cells);
    // Kjølen, styrebøylen og selen
    const keelY = hY * k, barY = (hY - 1.6) * k, bz = 0.2 * k, lp = [];
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    lp.push(V(0, keelY, 0.9 * croot * k), V(0, keelY, (0.9 - 1) * croot * k));
    lp.push(V(0, keelY, bz), V(-0.75 * k, barY, bz + 0.15 * k), V(0, keelY, bz), V(0.75 * k, barY, bz + 0.15 * k), V(-0.75 * k, barY, bz + 0.15 * k), V(0.75 * k, barY, bz + 0.15 * k));
    lp.push(V(0, keelY, 0), V(0, barY + 0.15 * k, -0.1 * k));
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lp), new THREE.LineBasicMaterial({ color: '#444' })));
    const hang = new THREE.Group(); hang.position.y = keelY; g.add(hang);
    const pilot = pilotModel(size, 'pod', (col.c || [])[1] || '#12354A', lite, wing.figure || shape.figure || '');
    // Liggende i skallet med hodet framover, like over styrebøylen
    pilot.rotation.y = Math.PI; pilot.position.set(0, barY - keelY + 0.05 * k, 0.1 * k); hang.add(pilot);
    g.rotation.order = 'YZX';
    g.userData = { cells, hang, pilot, heads: pilot.userData.heads, arms: [], phase: Math.random() * 10, shape, hg: true };
    return g;
  }

  function gliderModel(size, wing = {}, cache = new Map()) {
    const shape = wing.shape || WING_DEFAULT;
    if (shape.cls === 'H') return hangModel(size, wing, cache);
    const col = wing.color || { c: ['#B8C4CC', '#56656F'], u: '#DDE3E7' };
    const [S, b, bp0, croot0, lines0] = shape.dims || WING_DEFAULT.dims;
    const bp = bp0 || b * 0.79;
    const k = size / 9.3;
    // Halve buevinkelen: sin(θ)/θ = projisert / flat spenn
    let th = 1;
    for (let i = 0; i < 30; i++) { const f = Math.sin(th) / th - bp / b, df = (th * Math.cos(th) - Math.sin(th)) / (th * th); th -= f / df; }
    const R = b / (2 * th);
    const L = lines0 || bp * 0.78;
    const tip = 0.22;
    const croot = croot0 || (S / b) / (tip + (1 - tip) * Math.PI / 4);
    const cmin = shape.minChord || croot * tip;
    // lite: de andre pilotene, som er små på skjermen: færre punkter i profilet og ingen bule mellom ribbene
    const lite = !!wing.lite;
    const key = JSON.stringify([shape.id, shape.size, shape.dims, shape.cells, size, lite]);
    let geo = cache.get(key);
    if (!geo) {
      const n = shape.cells, K = lite ? 10 : 16, pos = [], uvs = [];
      // Profilet: tykkelse fra NACA-formelen, 15 % av korden, mest på oversiden, tettere ved framkanten
      const vs = Array.from({ length: K + 1 }, (_, i) => (1 - Math.cos((Math.PI * i) / K)) / 4 + i / K / 2);
      const thick = (v) => 5 * 0.15 * (0.2969 * Math.sqrt(v) - 0.126 * v - 0.3516 * v * v + 0.2843 * v ** 3 - 0.1015 * v ** 4);
      const prof = [...vs.map((v) => [v, thick(v) * 1.5, true]), ...vs.slice(1, -1).reverse().map((v) => [v, -thick(v) * 0.5, false])];
      // Stasjoner langs spennet: ribbe, midt i cellen (bulen), ribbe ...
      const st = [];
      for (let j = 0; j < n; j++) st.push([-1 + (2 * j) / n, 1], ...(lite ? [] : [[-1 + (2 * j + 1) / n, 1.12]]));
      st.push([1, 1]);
      const at = (u, bulge, [v, y]) => {
        const c = cmin + (croot - cmin) * Math.pow(Math.max(0, 1 - u * u), 0.6);
        const zLE = 0.25 * c - 0.12 * croot * u ** 4;
        const r = R + y * c * (y > 0 ? bulge : 1), ph = u * th;
        return [Math.sin(ph) * r * k, (Math.cos(ph) * r + L - R) * k, (zLE - v * c) * k];
      };
      // Teksturen: øvre halvdel er oversiden, nedre halvdel undersiden, begge fra framkant til bakkant
      const uv = (u, v, up) => [(u + 1) / 2, up ? v / 2 : 0.5 + v / 2];
      for (let s2 = 0; s2 < st.length - 1; s2++) {
        const [u0, b0] = st[s2], [u1, b1] = st[s2 + 1];
        for (let q = 0; q < prof.length; q++) {
          const p0 = prof[q], p1 = prof[(q + 1) % prof.length], up = p0[2] && p1[2];
          const A = at(u0, b0, p0), B = at(u1, b1, p0), C = at(u1, b1, p1), D = at(u0, b0, p1);
          pos.push(...A, ...B, ...C, ...A, ...C, ...D);
          const a = uv(u0, p0[0], up), bq = uv(u1, p0[0], up), cq = uv(u1, p1[0], up), dq = uv(u0, p1[0], up);
          uvs.push(...a, ...bq, ...cq, ...a, ...cq, ...dq);
        }
      }
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.computeVertexNormals();
      cache.set(key, geo);
    }
    // Mønsteret males i en tekstur (512 × 256, halvparten for de andre pilotene), så stripene blir skarpe uten flere trekanter. Annenhver celle er litt mørkere.
    const tkey = JSON.stringify([shape.pattern, shape.cells, col, croot, lite]);
    let tex = cache.get(tkey);
    if (!tex) {
      const W = lite ? 256 : 512, H = lite ? 128 : 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const cx = cv.getContext('2d'), img = cx.createImageData(W, H), rgb = new Map();
      // Fargene er alltid #rrggbb (fra oppsettet eller pilotfargen)
      const rgbOf = (h) => { if (!rgb.has(h)) { const m = /^#?([0-9a-f]{6})$/i.exec(String(h)), x = m ? parseInt(m[1], 16) : 0x999999; rgb.set(h, [x >> 16, (x >> 8) & 255, x & 255]); } return rgb.get(h); };
      for (let y = 0; y < H; y++) {
        const up = y < H / 2, v = ((y % (H / 2)) + 0.5) / (H / 2);
        for (let x = 0; x < W; x++) {
          const u = ((x + 0.5) / W) * 2 - 1, f = Math.floor(((u + 1) / 2) * shape.cells) % 2 ? 0.93 : 1;
          const [r, g2, b2] = rgbOf(wingPaint(shape.pattern, col, u, v, up, b / 2, croot)), o = (y * W + x) * 4;
          img.data[o] = r * f; img.data[o + 1] = g2 * f; img.data[o + 2] = b2 * f; img.data[o + 3] = 255;
        }
      }
      cx.putImageData(img, 0, 0);
      tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
      cache.set(tkey, tex);
    }
    const g = new THREE.Group(), cells = new THREE.Group();
    cells.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide })));
    // Bulen og pusten skaleres om kalottens midtpunkt
    const mid = L * k; cells.position.y = mid; cells.children[0].position.y = -mid;
    g.add(cells);
    // Piloten henger i et ledd under vingen, så selen kan svinge som en pendel
    const pivotY = L * k * 0.9, hang = new THREE.Group();
    hang.position.y = pivotY; g.add(hang);
    const pilotY = -pivotY;
    const lp = [], top = new THREE.Vector3(0, pilotY + size * 0.06, 0);
    for (let j = 0; j <= shape.cells; j += Math.max(2, Math.round(shape.cells / 12))) {
      const u = -1 + (2 * j) / shape.cells, ph = u * th, c = cmin + (croot - cmin) * Math.pow(Math.max(0, 1 - u * u), 0.6);
      for (const v of [0.2, 0.65]) lp.push(top, new THREE.Vector3(Math.sin(ph) * R * k, (Math.cos(ph) * R - R + L) * k - pivotY, (0.25 * c - 0.12 * croot * u ** 4 - v * c) * k));
    }
    hang.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lp), new THREE.LineBasicMaterial({ color: '#555', transparent: true, opacity: 0.6 })));
    const pilot = pilotModel(size, wing.harness || shape.harness || 'pod', (col.c || [])[1] || '#12354A', lite, wing.figure || shape.figure || '');
    pilot.position.y = pilotY; hang.add(pilot);
    g.rotation.order = 'YZX';
    g.userData = { cells, hang, pilot, heads: pilot.userData.heads, arms: pilot.userData.arms, phase: Math.random() * 10, shape };
    return g;
  }
  // Liten bevegelse hele tida: pendelsving i selen og vingen som «puster». Svingen følger krengningen.
  function animate(model, t) {
    const u = model.userData; if (!u.hang) return;
    const ph = t + u.phase;
    u.hang.rotation.z = -model.rotation.z * 0.25 + 0.04 * Math.sin(ph * 1.7);
    u.hang.rotation.x = 0.035 * Math.sin(ph * 1.1);
    if (!u.hg) u.cells.scale.set(1 + 0.012 * Math.sin(ph * 2.3), 1 - 0.01 * Math.sin(ph * 2.3), 1);
    // Hodet ser inn i svingen og ser seg rolig rundt ellers
    // Hodet ser inn i svingen og rolig rundt ellers, kroppen lener seg innover, og den indre bremsen trekkes ned.
    // Glatt mot målet, så bevegelsene ikke rykker når krengningen endrer seg.
    const bank = model.rotation.z, e = 0.08;
    u.lean = (u.lean || 0) + (bank - (u.lean || 0)) * e;
    if (u.pilot) u.pilot.rotation.z = u.lean * 0.18;
    for (const h of u.heads || []) { h.rotation.y = -u.lean * 0.8 + 0.22 * Math.sin(ph * 0.37) * Math.sin(ph * 0.13); h.rotation.x = 0.08 * Math.sin(ph * 0.29); }
    for (const a of u.arms || []) {
      const inner = a.userData.side < 0 ? Math.max(0, u.lean) : Math.max(0, -u.lean);
      a.rotation.x = inner * 0.9 + 0.04 * Math.sin(ph * 0.9 + a.userData.side);
    }
  }
  // Retter modellen etter flyretningen, legger den i sving etter hvor raskt retningen endrer seg, og tipper nesa
  // ned i synk og opp i stig
  function orient(model, a, b, c) {
    if (!a || !b) return;
    const yaw = Math.atan2(b[0] - a[0], b[2] - a[2]);
    let bank = 0;
    if (c) { let d = Math.atan2(c[0] - b[0], c[2] - b[2]) - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); bank = Math.max(-0.7, Math.min(0.7, -d * 4)); }
    const hd = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const pitch = hd > 1 ? Math.max(-0.3, Math.min(0.3, -(b[1] - a[1]) / hd * 0.8)) : 0;
    model.rotation.y = yaw; model.rotation.z = bank; model.rotation.x = pitch;
  }
  const lerp = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

  // Flyfotoet som et kvadtre av ruter oppå terrenget (se create). Hver høydeflis (zoom z, x0–x1, y0–y1) begynner som én
  // rute med ett grovt bilde. Ruta der bildet er grovest i forhold til avstanden til sporene, får et skarpere bilde først,
  // og en rute med mer enn 4 × 4 bildefliser deles i fire (ned til zoom zlMax), så bare delene nær sporene blir skarpere.
  // Slik blir hele sporet like skarpt, også på lange turer, innenfor budget bildefliser. rect(zl, x, y) gir ruta som
  // [vest, øst, nord, sør] i lokale meter, res(iz) meter per bildepunkt i zoom iz, og samples er [x, z, vekt] langs
  // sporene (vekt 2: teller som dobbelt så langt unna). Bare regning, uten WebGL, så den kan testes for seg.
  const QUAD = [[0, 0], [1, 0], [0, 1], [1, 1]];
  function planImagery({ z, x0, y0, x1, y1, zlMax, rect, res, samples, budget, texLog, izMax }) {
    const trackDist = (r) => {
      let m = Infinity;
      for (const [px, pz, w] of samples) {
        const dx = Math.max(0, r[0] - px, px - r[1]), dz = Math.max(0, r[2] - pz, pz - r[3]), d = (dx * dx + dz * dz) * w * w;
        if (d < m) m = d;
      }
      return Math.sqrt(m);
    };
    const node = (zl, x, y, iz) => { const r = rect(zl, x, y); return { zl, x, y, iz, r, d: trackDist(r), key: `${zl}/${x}/${y}` }; };
    const chunks = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) chunks.push(node(z, x, y, z));
    // Godt nok: under 1 m på bakken per bildepunkt sett fra 1 km (kameraet følger piloten på 1,5 km)
    const leaves = [...chunks];
    let used = chunks.length;
    for (;;) {
      let bi = -1, be = 0.001;
      leaves.forEach((l, i) => { if (!l.done && l.iz < izMax) { const e = res(l.iz) / Math.hypot(1000, l.d); if (e > be) { be = e; bi = i; } } });
      if (bi < 0) break;
      const b = leaves[bi];
      if (b.iz - b.zl >= 2 && b.zl < zlMax) { leaves.splice(bi, 1, ...QUAD.map(([i, j]) => node(b.zl + 1, 2 * b.x + i, 2 * b.y + j, b.iz))); continue; }
      const extra = 3 * 4 ** (b.iz - b.zl);
      if (b.iz - b.zl >= texLog || used + extra > budget) { b.done = true; continue; }
      used += extra; b.iz++;
    }
    return { chunks, leaves, used };
  }

  async function create(container, an, opts = {}) {
    const L = loader();
    opts.signal?.addEventListener('abort', () => L.cancel());
    // En melding fra et tidligere 3D-kart i samme ramme (f.eks. «for stort område») fjernes
    container.querySelectorAll('.v3d-status').forEach((e) => e.remove());
    const status = document.createElement('div');
    status.className = 'v3d-status';
    status.textContent = 'Henter terreng …';
    container.appendChild(status);

    const pts = an.points.slice(an.takeoffIdx, an.landingIdx + 1);
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    const others = opts.others || [];
    // Utsnittet følger flyturene (avgang til landing), ikke det som er logget på bakken før og etter
    for (const p of [...pts, ...others.flatMap((o) => o.points)]) {
      minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
      minLon = Math.min(minLon, p.lon); maxLon = Math.max(maxLon, p.lon);
    }
    const lat0 = (minLat + maxLat) / 2;
    // Terreng rundt sporene: minst 8 km, og 30 % av utstrekningen for lange turer. Mer enn det gjør flyfotoet grovt,
    // fordi de samme bildeflisene må dekke et mye større område.
    const extM = Math.max((maxLat - minLat) * 111320, (maxLon - minLon) * 111320 * Math.cos((lat0 * Math.PI) / 180));
    const padM = Math.max(8000, extM * 0.3);
    const padLat = padM / 111320, padLon = padM / (111320 * Math.cos((lat0 * Math.PI) / 180));
    minLat -= padLat; maxLat += padLat; minLon -= padLon; maxLon += padLon;
    // Kartflisene finnes bare mellom ±85° (Web Mercator), og terrenget går ikke over datolinja
    minLat = Math.max(-85, minLat); maxLat = Math.min(85, maxLat); minLon = Math.max(-180, minLon); maxLon = Math.min(179.999, maxLon);

    // Den største zoomen der høydeflisene dekker utsnittet med høyst 48 fliser. Holder ikke zoom 6, er utsnittet for
    // stort for ett terrengkart (f.eks. turer i flere verdensdeler, eller et spor med et punkt langt utenfor).
    let z = 13, x0, y0, x1, y1;
    const fitsAt = (zz) => {
      [x0, y0] = tileOf(maxLat, minLon, zz);
      [x1, y1] = tileOf(minLat, maxLon, zz);
      return (x1 - x0 + 1) * (y1 - y0 + 1) <= 48;
    };
    while (z >= 6 && !fitsAt(z)) z--;
    if (z < 6) { status.textContent = 'Området er for stort for 3D. Bruk kartet.'; return null; }
    // Lokalt koordinatsystem i meter: x øst, y opp, z sør.
    const k = Math.cos((lat0 * Math.PI) / 180);
    const [mx0, my0] = tileMerc(x0, y0, z);
    const [mx1, my1] = tileMerc(x1 + 1, y1 + 1, z);
    const cx = (mx0 + mx1) / 2, cy = (my0 + my1) / 2;
    const toLocal = (lat, lon) => { const [x, y] = merc(lat, lon); return [(x - cx) * k, -(y - cy) * k]; };
    const Wm = (mx1 - mx0) * k, Hm = (my0 - my1) * k;
    // En flis (zoom zl, x, y) som rektangel i lokale meter: [vest, øst, nord, sør]
    const rectOf = (zl, x, y) => { const [ax, ay] = tileMerc(x, y, zl), [bx, by] = tileMerc(x + 1, y + 1, zl); return [(ax - cx) * k, (bx - cx) * k, -(ay - cy) * k, -(by - cy) * k]; };
    // Meter på bakken per bildepunkt i et bilde med zoom iz
    const res = (iz) => (156543.03 * k) / 2 ** iz;

    // Flyfotoet er et kvadtre av ruter oppå terrenget (planImagery). Andre piloters spor teller som dobbelt så langt
    // unna, så hovedturen blir skarpest. Rundt kameraet hentes i tillegg enda skarpere bilder når du ser på nært hold
    // (se detail nedenfor).
    const maxTex = Math.min(8192, maxTextureSize()), texLog = Math.max(0, Math.floor(Math.log2(maxTex / 256)));
    // lite: grovt kart og lav oppløsning, for maskiner uten skjermkort (nettlesertestene i CI)
    const lite = !!opts.lite;
    // Hver bildeflis tar ca. 0,3 MB grafikkminne. Små skjermer og maskiner med lite minne får færre.
    const small = Math.min(screen.width, screen.height) < 700 || (navigator.deviceMemory || 8) <= 4;
    const BUDGET = lite ? 0 : small ? 250 : 400, DETAIL = lite ? 0 : small ? 120 : 240, IZMAX = 17;
    // Terrenget er ett rutenett med S ruter per høydeflis (en toerpotens), så rutene i kvadtreet følger rutenettet
    const nx = x1 - x0 + 1, ny = y1 - y0 + 1;
    const S = 2 ** Math.max(4, Math.min(6, Math.round(Math.log2(256 / Math.max(nx, ny))))), zlMax = z + Math.log2(S);
    // Punkter langs sporene i lokale meter, med vekt for avstanden
    const samples = [];
    const sampleLine = (line, w, max) => { const st = Math.max(1, Math.ceil(line.length / max)); for (let i = 0; i < line.length; i += st) samples.push([...toLocal(line[i].lat, line[i].lon), w]); };
    if (!opts.hideMain) sampleLine(pts, 1, 2000);
    others.forEach((o) => sampleLine(o.points, opts.hideMain ? 1 : 2, Math.max(50, 2000 / others.length)));
    const { chunks, leaves } = planImagery({ z, x0, y0, x1, y1, zlMax, rect: rectOf, res, samples, budget: BUDGET, texLog, izMax: IZMAX });

    const kind = opts.texture || 'sat';
    const [elev, imgs] = await Promise.all([
      mosaic(L, ELEV, z, x0, y0, x1, y1, { read: true }),
      // Først ett grovt bilde per høydeflis, så kartet vises raskt. De skarpe bildene hentes etterpå (se refine).
      Promise.all(chunks.map((c) => mosaic(L, IMG[kind], z, c.x, c.y, c.x, c.y))),
    ]);
    if (L.dead) { status.remove(); return null; } // siden ble forlatt eller kartet bygges på nytt
    const img = imgs.reduce((a, m) => ({ ok: a.ok + m.ok, total: a.total + m.total }), { ok: 0, total: 0 });

    const ew = elev.canvas.width, eh = elev.canvas.height;
    const ed = elev.canvas.getContext('2d').getImageData(0, 0, ew, eh).data;
    const elevPx = (px, py) => {
      px = Math.max(0, Math.min(ew - 1, px | 0)); py = Math.max(0, Math.min(eh - 1, py | 0));
      const o = (py * ew + px) * 4;
      // En høydeflis som ikke kom, er gjennomsiktig i mosaikken. Da er høyden ukjent, ikke −32 768 m.
      if (ed[o + 3] === 0) return null;
      return ed[o] * 256 + ed[o + 1] + ed[o + 2] / 256 - 32768;
    };
    const groundAt = (x, zz) => elevPx(((x + Wm / 2) / Wm) * ew, ((zz + Hm / 2) / Hm) * eh);

    // Terrenget er ett felles rutenett. Høydeflisene og rutene i kvadtreet tar punktene herfra, så det blir ingen sømmer,
    // og en rute ligger nøyaktig oppå det som er under den.
    const NX = nx * S, NY = ny * S, gstep = (2 * ORIGIN) / 2 ** z / S, GP = new Float32Array((NX + 1) * (NY + 1) * 3);
    let hMax = 0;
    for (let gy = 0; gy <= NY; gy++) for (let gx = 0; gx <= NX; gx++) {
      const lx = (mx0 + gx * gstep - cx) * k, lz = -(my0 - gy * gstep - cy) * k, o = (gy * (NX + 1) + gx) * 3;
      GP[o] = lx; GP[o + 1] = Math.max(0, groundAt(lx, lz)); GP[o + 2] = lz;
      if (GP[o + 1] > hMax) hMax = GP[o + 1];
    }
    // Ruta for en flis i kvadtreet, med bildet strukket over hele ruta. Trekantene deles likt i alle rutene.
    const geoFor = (n, normals) => {
      const f = 2 ** (n.zl - z), s = S / f, gx0 = (n.x - x0 * f) * s, gy0 = (n.y - y0 * f) * s;
      const pos = new Float32Array((s + 1) * (s + 1) * 3), uv = new Float32Array((s + 1) * (s + 1) * 2), idx = [];
      for (let j = 0; j <= s; j++) for (let i = 0; i <= s; i++) {
        const v = j * (s + 1) + i, o = ((gy0 + j) * (NX + 1) + gx0 + i) * 3;
        pos[v * 3] = GP[o]; pos[v * 3 + 1] = GP[o + 1]; pos[v * 3 + 2] = GP[o + 2];
        uv[v * 2] = i / s; uv[v * 2 + 1] = 1 - j / s;
      }
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const a = j * (s + 1) + i, b = a + s + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
      if (normals) g.computeVertexNormals();
      return g;
    };

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(lite ? 0.5 : Math.min(2, window.devicePixelRatio));
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const sky = (window.Theme && Theme.css('--sky-3d')) || '#bcd3e0';
    scene.background = new THREE.Color(sky);
    scene.fog = new THREE.Fog(sky, Math.max(Wm, Hm) * 0.9, Math.max(Wm, Hm) * 2.2);
    const world = new THREE.Group();
    scene.add(world);

    renderer.outputEncoding = THREE.sRGBEncoding;
    const plain = new THREE.MeshLambertMaterial({ color: '#9fb59a' });
    const aniso = renderer.capabilities.getMaxAnisotropy();
    const matFor = (m, lift = 0) => {
      if (!m.ok) return plain;
      const tex = new THREE.CanvasTexture(m.canvas);
      tex.anisotropy = aniso; tex.encoding = THREE.sRGBEncoding;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      return new THREE.MeshBasicMaterial({ map: tex, ...(lift ? { polygonOffset: true, polygonOffsetUnits: -lift } : {}) });
    };
    const mats = imgs.map((m) => matFor(m));
    // Lys: gir terrenget uten flyfoto og gliderne skygge. Flyfotoet (MeshBasicMaterial) påvirkes ikke.
    scene.add(new THREE.HemisphereLight('#ffffff', '#445544', 0.85));
    const sun = new THREE.DirectionalLight('#ffffff', 0.75); sun.position.set(-1, 2, 1); scene.add(sun);
    const meshes = chunks.map((c, i) => { const m = new THREE.Mesh(geoFor(c, true), mats[i]); world.add(m); return m; });

    // Sporet
    const step = Math.max(1, Math.ceil(pts.length / 5000));
    const sel = [];
    for (let i = 0; i < pts.length; i += step) sel.push(i);
    if (sel[sel.length - 1] !== pts.length - 1) sel.push(pts.length - 1);
    const lp = new Float32Array(sel.length * 3), lc = new Float32Array(sel.length * 3);
    const cp = new Float32Array(sel.length * 6), cc = new Float32Array(sel.length * 8);
    const xyz = [];
    sel.forEach((i, j) => {
      const p = pts[i];
      const [x, zz] = toLocal(p.lat, p.lon);
      const g = groundAt(x, zz);
      xyz.push([x, p.alt, zz]);
      lp.set([x, p.alt, zz], j * 3);
      const col = colorFor(p.vario);
      lc.set([col.r, col.g, col.b], j * 3);
      cp.set([x, p.alt, zz, x, g == null ? p.alt : Math.min(g, p.alt), zz], j * 6);
      curtainRGBA(col, cc, j);
    });
    let lineMat = null, mainLine = null;
    const otherMats = [];
    if (THREE.Line2) {
      const lgeo = new THREE.LineGeometry();
      lgeo.setPositions(lp); lgeo.setColors(lc);
      lineMat = new THREE.LineMaterial({ linewidth: 3, vertexColors: true });
      mainLine = new THREE.Line2(lgeo, lineMat);
      mainLine.computeLineDistances();
      world.add(mainLine);
    } else {
      const lgeo = new THREE.BufferGeometry();
      lgeo.setAttribute('position', new THREE.BufferAttribute(lp, 3));
      lgeo.setAttribute('color', new THREE.BufferAttribute(lc, 3));
      mainLine = new THREE.Line(lgeo, new THREE.LineBasicMaterial({ vertexColors: true }));
      world.add(mainLine);
    }

    const cgeo = new THREE.BufferGeometry();
    cgeo.setAttribute('position', new THREE.BufferAttribute(cp, 3));
    cgeo.setAttribute('color', new THREE.BufferAttribute(cc, 4));
    const idx = [];
    for (let j = 0; j < sel.length - 1; j++) { const a = j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    cgeo.setIndex(idx);
    const curtain = new THREE.Mesh(cgeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    world.add(curtain);

    // Termikksøyler: fra der sirklingen startet til toppen, farget etter snittstig, med etikett for de store.
    // list: [{ lat, lon, lo, hi, avg, gain, radius }]
    // Lappene får fast størrelse på skjermen (som navnelappene) og viker for pilotnavn: se declutter()
    const thermLabels = [];
    function drawThermals(group, list) {
      const topTh = new Set([...list].sort((a, b) => b.gain - a.gain).slice(0, 8));
      list.forEach((t) => {
        const [x, zz] = toLocal(t.lat, t.lon), lo = t.lo, hi = t.hi, r = Math.max(40, Math.min(250, t.radius || 70));
        const col = colorFor(t.avg);
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.8, Math.max(10, hi - lo), 24, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
        cyl.position.set(x, (lo + hi) / 2, zz);
        const capG = new THREE.RingGeometry(r * 0.75, r, 24); capG.rotateX(-Math.PI / 2);
        const cap = new THREE.Mesh(capG, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, side: THREE.DoubleSide })); cap.position.set(x, hi, zz);
        group.add(cyl, cap);
        if (topTh.has(t)) {
          const text = `+${t.avg.toFixed(1).replace(".", ",")} m/s · ${Math.round(t.gain)} m`, font = '600 22px system-ui, sans-serif';
          const cv = document.createElement('canvas'), c2 = cv.getContext('2d'); c2.font = font;
          const w = Math.ceil(c2.measureText(text).width) + 36; cv.width = w; cv.height = 40;
          c2.fillStyle = 'rgba(18,53,74,0.82)'; c2.beginPath(); c2.roundRect(0, 4, w, 32, 8); c2.fill();
          c2.fillStyle = '#' + col.getHexString(); c2.fillRect(8, 11, 8, 18);
          c2.fillStyle = '#fff'; c2.font = font; c2.textBaseline = 'middle'; c2.fillText(text, 24, 21);
          const tex = new THREE.CanvasTexture(cv); tex.minFilter = THREE.LinearFilter;
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
          sp.center.set(0.5, -0.3); sp.position.set(x, hi, zz); sp.renderOrder = 9; sp.userData.aspect = w / 40;
          group.add(sp); thermLabels.push({ sp, group, gain: t.gain });
        }
      });
    }
    const thermList = (list, ps) => (list || []).filter((t) => t.gain >= 50 && ps[t.s] && ps[t.e])
      .map((t) => ({ lat: t.lat, lon: t.lon, lo: ps[t.s].alt, hi: ps[t.e].alt, avg: t.avg, gain: t.gain, radius: t.radius }));
    const thermGroup = new THREE.Group(); world.add(thermGroup);
    drawThermals(thermGroup, thermList(an.thermals, pts));
    const altLo = minOf(pts, (p) => p.alt), altHi = maxOf(pts, (p) => p.alt);
    function setColors(mode) {
      const cols = new Float32Array(sel.length * 3), cc2 = new Float32Array(sel.length * 8);
      sel.forEach((i, j) => {
        const p = pts[i], col = mode === 'alt' ? colorAlt(p.alt, altLo, altHi) : colorFor(p.vario);
        cols.set([col.r, col.g, col.b], j * 3); curtainRGBA(col, cc2, j);
      });
      if (THREE.Line2 && mainLine.geometry.setColors) mainLine.geometry.setColors(cols); else mainLine.geometry.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      curtain.geometry.setAttribute('color', new THREE.BufferAttribute(cc2, 4));
    }
    // Fargeforklaring
    const legend = document.createElement('div'); legend.className = 'v3d-legend';
    const legendFor = (mode) => {
      legend.textContent = '';
      const bar = document.createElement('div'); bar.className = 'v3d-legend-bar';
      bar.style.background = mode === 'alt' ? 'linear-gradient(90deg, hsl(119,75%,50%), hsl(60,75%,50%), hsl(0,75%,50%))'
        : `linear-gradient(90deg, ${VARIO_STOPS.map(([v, c]) => `${c} ${((v + 3) / 8) * 100}%`).join(', ')})`;
      const lab = document.createElement('div'); lab.className = 'v3d-legend-lab';
      (mode === 'alt' ? [`${Math.round(altLo)} m`, `${Math.round(altHi)} m`] : ['−3', '0', '+1,5', '+3', '+5 m/s']).forEach((x) => { const sp2 = document.createElement('span'); sp2.textContent = x; lab.appendChild(sp2); });
      legend.append(bar, lab);
    };
    legendFor('vario'); container.appendChild(legend);

    // Markør
    const span = Math.max(Wm, Hm);
    // Glideren lages i størrelse 1 og skaleres etter avstanden til kameraet (fast størrelse på skjermen)
    const gsize = 1;
    // Samme vinge med samme farger deler geometrien
    const wingCache = new Map();
    const marker = gliderModel(gsize, { shape: opts.wing?.shape, color: opts.wing?.color || { c: ['#C8F238', '#12354A'], u: '#E4F7A8' } }, wingCache);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), new THREE.MeshBasicMaterial({ color: '#12354A', transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    const stickGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const stick = new THREE.Line(stickGeo, new THREE.LineBasicMaterial({ color: '#12354A' }));
    world.add(marker, ring, stick);
    // Debrief: stedet som gjennomgås (setSpot), en lys søyle med høyde 1 som skaleres
    const spot = new THREE.Mesh(new THREE.CylinderGeometry(90, 90, 1, 32, 1, true), new THREE.MeshBasicMaterial({ color: '#C8F238', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
    spot.visible = false; world.add(spot);
    // Dagsvisning: ingen hovedtur, bare klokka styrer de andre sporene
    const hide = !!opts.hideMain;
    if (hide) mainLine.visible = curtain.visible = marker.visible = ring.visible = stick.visible = false;

    // Andre piloter: spor, markør, loddlinje og navnelapp.
    // Lappen er en liten, mørk pille med fargeprikk og kort navn («Ola N.»), tegnet i dobbel oppløsning. Den har
    // fast høyde på skjermen (se fitLabel), står over og til høyre for glideren, og skjules når den ville dekke en
    // lapp nærmere kameraet (se declutter).
    const shortName = (n) => {
      const t = String(n || '').split(',')[0].trim();
      if (/^Meg\b/.test(t)) return t;
      const w = t.split(/\s+/);
      const s2 = w.length > 1 ? `${w.slice(0, -1).join(' ')} ${w[w.length - 1][0]}.` : t;
      return s2.length > 18 ? s2.slice(0, 17) + '…' : s2;
    };
    const LABEL_H = 40;
    const label = (text, color) => {
      const cv = document.createElement('canvas'), c = cv.getContext('2d');
      const font = '600 22px system-ui, sans-serif';
      c.font = font;
      const w = Math.ceil(c.measureText(text).width) + 44;
      cv.width = w; cv.height = LABEL_H;
      c.font = font;
      c.fillStyle = 'rgba(15, 35, 48, 0.78)'; c.beginPath(); c.roundRect(0, 4, w, LABEL_H - 8, 16); c.fill();
      c.fillStyle = color; c.beginPath(); c.arc(18, LABEL_H / 2, 7, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.fillText(text, 32, LABEL_H / 2 + 1);
      const tex = new THREE.CanvasTexture(cv); tex.minFilter = THREE.LinearFilter;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      sp.center.set(-0.15, -0.6); sp.renderOrder = 10;
      sp.userData.aspect = w / LABEL_H;
      return sp;
    };
    const otherObjs = others.map((o) => {
      const st = Math.max(1, Math.ceil(o.points.length / 3000));
      const arr = [];
      for (let i = 0; i < o.points.length; i += st) { const p = o.points[i]; const [x, zz] = toLocal(p.lat, p.lon); arr.push(x, p.alt, zz); }
      let line;
      if (THREE.Line2) {
        const g = new THREE.LineGeometry(); g.setPositions(arr);
        const m = new THREE.LineMaterial({ color: o.color, linewidth: 1.6, transparent: true, opacity: 0.6 });
        line = new THREE.Line2(g, m); line.computeLineDistances(); otherMats.push(m);
      } else {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
        line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: o.color }));
      }
      const mk = gliderModel(0.8, { lite: true, shape: o.wing?.shape, color: o.wing?.color || { c: [o.color, '#12354A'], u: '#ffffff' } }, wingCache);
      const sg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const st2 = new THREE.Line(sg, new THREE.LineBasicMaterial({ color: o.color, transparent: true, opacity: 0.45 }));
      const lb = label(shortName(o.name), o.color);
      world.add(line, mk, st2, lb);
      return { o, mk, st: st2, lb, line };
    });
    // Luftrom: vegger og tak fra nedre til øvre grense, klippet til kartutsnittet. Toppen kuttes 1500 m over høyeste spor.
    const asGroup = new THREE.Group(); asGroup.visible = !!opts.airspaceOn; world.add(asGroup);
    const asList = [];
    if (opts.airspace && opts.airspace.length) {
      const fin = (p) => (Number.isFinite(p.alt) ? p.alt : -Infinity);
      const cap = Math.max(maxOf(pts, fin), ...others.map((o) => maxOf(o.points, fin)), 1000) + 1500;
      const clip = (poly) => {
        const X0 = -Wm / 2, X1 = Wm / 2, Z0 = -Hm / 2, Z1 = Hm / 2;
        const edges = [[(q) => q[0] >= X0, (a, b) => [X0, a[1] + (b[1] - a[1]) * (X0 - a[0]) / (b[0] - a[0])]],
          [(q) => q[0] <= X1, (a, b) => [X1, a[1] + (b[1] - a[1]) * (X1 - a[0]) / (b[0] - a[0])]],
          [(q) => q[1] >= Z0, (a, b) => [a[0] + (b[0] - a[0]) * (Z0 - a[1]) / (b[1] - a[1]), Z0]],
          [(q) => q[1] <= Z1, (a, b) => [a[0] + (b[0] - a[0]) * (Z1 - a[1]) / (b[1] - a[1]), Z1]]];
        let out = poly;
        for (const [inside, cut] of edges) {
          const inp = out; out = [];
          for (let i = 0; i < inp.length; i++) {
            const a = inp[(i + inp.length - 1) % inp.length], b = inp[i];
            if (inside(b)) { if (!inside(a)) out.push(cut(a, b)); out.push(b); } else if (inside(a)) out.push(cut(a, b));
          }
          if (!out.length) break;
        }
        return out;
      };
      for (const ft of opts.airspace) {
        const pr = ft.properties || {};
        // pr.lo / pr.hi: { m, gnd } – meter, og om de er over bakken (GND) i stedet for over havet
        const ring = clip(ft.geometry.coordinates[0].map(([lon, lat]) => toLocal(lat, lon)));
        if (ring.length < 3) continue;
        const gAvg = ring.reduce((a, [x, zz]) => a + Math.max(0, groundAt(x, zz)), 0) / ring.length;
        const at = (lim, x, zz) => Math.min(cap, lim.m + (lim.gnd ? Math.max(0, groundAt(x, zz)) : 0));
        const lo = Math.min(cap, pr.lo.m + (pr.lo.gnd ? gAvg : 0)), hi = Math.min(cap, pr.hi.m + (pr.hi.gnd ? gAvg : 0));
        if (lo >= cap || hi <= lo) continue;
        const col = new THREE.Color(pr.color || '#c04040');
        const wall = [];
        for (let i = 0; i < ring.length; i++) {
          const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
          const al = at(pr.lo, ax, az), bl = at(pr.lo, bx, bz), ah = at(pr.hi, ax, az), bh = at(pr.hi, bx, bz);
          wall.push(ax, al, az, bx, bl, bz, bx, bh, bz, ax, al, az, bx, bh, bz, ax, ah, az);
        }
        const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3));
        const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });
        const shape = new THREE.Shape(ring.map(([x, zz]) => new THREE.Vector2(x, zz)));
        const roof = new THREE.ShapeGeometry(shape); roof.rotateX(Math.PI / 2); roof.translate(0, hi, 0);
        const roofMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
        const outline = [];
        for (let i = 0; i < ring.length; i++) {
          const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
          outline.push(ax, at(pr.hi, ax, az), az, bx, at(pr.hi, bx, bz), bz); if (pr.lo.m > 0) outline.push(ax, at(pr.lo, ax, az), az, bx, at(pr.lo, bx, bz), bz);
        }
        const og = new THREE.BufferGeometry(); og.setAttribute('position', new THREE.Float32BufferAttribute(outline, 3));
        const grp = new THREE.Group();
        grp.add(new THREE.Mesh(wg, mat), new THREE.Mesh(roof, roofMat), new THREE.LineSegments(og, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.7 })));
        if (pr.lo.m > 0) { const fl = new THREE.ShapeGeometry(shape); fl.rotateX(Math.PI / 2); fl.translate(0, lo, 0); grp.add(new THREE.Mesh(fl, roofMat)); }
        asGroup.add(grp); asList.push({ name: pr.name, label: pr.label });
      }
    }
    function placeOthers(t) {
      for (const ob of otherObjs) {
        const pts2 = ob.o.points;
        const vis = t != null && t >= pts2[0].t && t <= pts2[pts2.length - 1].t;
        ob.mk.visible = ob.st.visible = ob.lb.visible = vis && (!soloId() || soloId() === ob.o.id);
        if (!vis) continue;
        let lo = 0, hi = pts2.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (pts2[m].t < t) lo = m + 1; else hi = m; }
        const p = pts2[lo];
        const [x, zz] = toLocal(p.lat, p.lon);
        ob.mk.position.set(x, p.alt, zz); ob.lb.position.set(x, p.alt, zz);
        const q1 = pts2[Math.min(pts2.length - 1, lo + 3)], q2 = pts2[Math.min(pts2.length - 1, lo + 6)];
        const loc = (q) => { const [a1, b1] = toLocal(q.lat, q.lon); return [a1, q.alt, b1]; };
        if (q1 !== p) orient(ob.mk, [x, p.alt, zz], loc(q1), q2 !== q1 ? loc(q2) : null);
        ob.st.geometry.setFromPoints([new THREE.Vector3(x, p.alt, zz), new THREE.Vector3(x, groundAt(x, zz) ?? p.alt, zz)]);
      }
    }

    // Kamera
    const camera = new THREE.PerspectiveCamera(50, 1, 20, span * 6);
    let sx = 0, sz = 0, sa = 0;
    if (hide) { xyz.length = 0; others.forEach((o) => o.points.forEach((p, i) => { if (i % 20 === 0) { const [x, zz] = toLocal(p.lat, p.lon); xyz.push([x, p.alt, zz]); } })); }
    xyz.forEach(([x, y, zz]) => { sx += x; sa += y; sz += zz; });
    const tgt = new THREE.Vector3(sx / xyz.length, sa / xyz.length, sz / xyz.length);
    camera.position.set(tgt.x - span * 0.25, tgt.y + span * 0.42, tgt.z + span * 0.4);
    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.target.copy(tgt);
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.enableDamping = true;

    let follow = false, chase = false, curJ = 0, alive = true, exag = 1, labelsOn = opts.labels !== false, placesOn = opts.places !== false;
    // solo: bare piloten som følges, vises (filmen uten de andre). cap: opptak av filmen i fast størrelse (startCapture).
    let solo = false, cap = null;
    const soloId = () => (solo && follow ? follow : null);
    const mainOn = () => !hide && (!soloId() || soloId() === 'main');
    // Størrelsen bildet tegnes i, i CSS-punkter: rammen, eller filmens størrelse under opptak
    const viewW = () => (cap ? cap.w : container.clientWidth), viewH = () => (cap ? cap.h : container.clientHeight);
    // Kamerasving: når kameraet følger en pilot under avspilling, går det sakte rundt piloten og litt opp og ned.
    // Drar eller zoomer du selv, venter svingen i 6 sekunder.
    let orbitOn = opts.orbit !== false, lastMove = 0, userUntil = 0, lastFrame = performance.now();
    const holdOrbit = () => { userUntil = performance.now() + 6000; };
    controls.addEventListener('start', holdOrbit); controls.addEventListener('end', holdOrbit);
    const sph = new THREE.Spherical();

    // Stedsnavn (geo.names, bare innenfor området til tjenesten): byer, fjell, vann og fjorder, så det er lettere å se hvor man er.
    // Lappene ligger på bakken og skjules når de overlapper (se declutter).
    const placeGroup = new THREE.Group(); world.add(placeGroup);
    const places = [];
    // sub: høyden på en topp, i mindre skrift etter navnet. Lys grå tekst med en myk, mørk skygge rundt i stedet for en
    // skarp kant, så navnene glir inn i terrenget. Tegnet i dobbel oppløsning på skjermer med høy oppløsning.
    const placeLabel = (text, pri, sub) => {
      const R = Math.min(2, window.devicePixelRatio || 1);
      const cv = document.createElement('canvas'), c = cv.getContext('2d');
      const font = `${pri <= 1 ? 700 : 600} ${pri <= 1 ? 24 : 21}px system-ui, sans-serif`, subFont = '600 17px system-ui, sans-serif';
      c.font = font; const tw = c.measureText(text).width;
      c.font = subFont; const sw = sub ? c.measureText(' ' + sub).width : 0;
      const w = Math.ceil(tw + sw) + 16, h = 44, x0 = (w - tw - sw) / 2;
      cv.width = Math.ceil(w * R); cv.height = h * R;
      c.scale(R, R);
      c.textBaseline = 'middle'; c.textAlign = 'left';
      // Skyggen tegnes to ganger, så den er tydelig nok på snø og lyse flyfoto. shadowBlur skaleres ikke med c.scale.
      const soft = (f, txt, x, y) => {
        c.font = f; c.shadowColor = 'rgba(6, 18, 28, 0.95)'; c.shadowBlur = 5 * R; c.fillStyle = 'rgba(6, 18, 28, 0.6)';
        c.fillText(txt, x, y); c.fillText(txt, x, y);
        c.shadowColor = 'transparent'; c.shadowBlur = 0;
      };
      soft(font, text, x0, 16);
      if (sub) soft(subFont, ' ' + sub, x0 + tw, 17);
      c.font = font; c.fillStyle = pri <= 2 ? '#e3e9ed' : '#cfe1ee'; c.fillText(text, x0, 16);
      if (sub) { c.font = subFont; c.fillStyle = '#ead7ad'; c.fillText(' ' + sub, x0 + tw, 17); }
      c.shadowColor = 'rgba(6, 18, 28, 0.8)'; c.shadowBlur = 4 * R; c.fillStyle = 'rgba(227, 233, 237, 0.95)';
      c.beginPath(); c.arc(w / 2, 36, 3.5, 0, Math.PI * 2); c.fill();
      const tex = new THREE.CanvasTexture(cv);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      sp.center.set(0.5, 0.1); sp.renderOrder = 9; sp.visible = false;
      sp.userData.aspect = w / h;
      return sp;
    };
    const PLACE_PRI = { By: 1, Tettsted: 1, Fjell: 2, Topp: 2, Fjellområde: 2, Fjord: 3, Innsjø: 3, Vann: 3, Bre: 3, Bygd: 4, Grend: 4, Bydel: 4, Dal: 4, Øy: 4, 'Halvøy i sjø': 4, Turisthytte: 4, Ås: 5 };
    (async () => {
      const midLat = (minLat + maxLat) / 2, hM = (maxLat - minLat) * 111320, wM = (maxLon - minLon) * 111320 * Math.cos((midLat * Math.PI) / 180);
      let step = 9000;
      while (Math.ceil(hM / step) * Math.ceil(wM / step) > 20) step *= 1.25;
      const ny = Math.ceil(hM / step), nx = Math.ceil(wM / step), urls = [];
      for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) {
        const la = minLat + ((i + 0.5) / ny) * (maxLat - minLat), lo = minLon + ((j + 0.5) / nx) * (maxLon - minLon);
        const u = window.Src.url('geo.names', { lat: la.toFixed(5), lon: lo.toFixed(5), r: 5000, n: 500, page: 1 });
        if (u) urls.push(u);
      }
      const seen = new Set(), found = [];
      await Promise.all(urls.map((u) => fetch(u).then((r) => (r.ok ? r.json() : null)).then((j) => {
        for (const n of (j && j.navn) || []) {
          const pri = PLACE_PRI[n.navneobjekttype], name = n.stedsnavn?.[0]?.['skrivemåte'], pt = n.representasjonspunkt;
          if (!pri || !name || !pt) continue;
          const lat = pt.nord, lon = pt['øst'];
          if (lat < minLat || lat > maxLat || lon < minLon || lon > maxLon) continue;
          const key = name + Math.round(lat * 50) + Math.round(lon * 25);
          if (!seen.has(key)) { seen.add(key); found.push({ name, lat, lon, pri, peak: n.navneobjekttype === 'Topp' || n.navneobjekttype === 'Fjell' }); }
        }
      }).catch(() => {})));
      if (!alive) return;
      const list = found.sort((a, b) => a.pri - b.pri).slice(0, 150);
      // Høyde på toppene: høydemodellen i geo.heights der navnet står og på det høyeste punktet i terrengmodellen like ved.
      // Det høyeste av de to brukes, og lappen flyttes dit. Uten svar brukes terrengmodellen i kartet.
      const peaks = list.filter((f) => f.peak).slice(0, 60), cosL = Math.cos((lat0 * Math.PI) / 180);
      for (const f of peaks) {
        let best = { lat: f.lat, lon: f.lon, g: -Infinity };
        for (let dy = -300; dy <= 300; dy += 30) for (let dx = -300; dx <= 300; dx += 30) {
          const la = f.lat + dy / 111320, lo = f.lon + dx / (111320 * cosL), [x, zz] = toLocal(la, lo), g = groundAt(x, zz);
          if (g != null && g > best.g) best = { lat: la, lon: lo, g };
        }
        f.top = best; f.h = best.g;
      }
      const pairs = peaks.flatMap((f) => [[f, f.lat, f.lon], [f, f.top.lat, f.top.lon]]);
      await Promise.all(Array.from({ length: Math.ceil(pairs.length / 50) }, (_, i) => pairs.slice(i * 50, i * 50 + 50)).map((chunk) => {
        const pts = JSON.stringify(chunk.map(([, la, lo]) => [+lo.toFixed(5), +la.toFixed(5)]));
        const u = window.Src.url('geo.heights', { pts: encodeURIComponent(pts) });
        if (!u) return null;
        return fetch(u)
          .then((r) => (r.ok ? r.json() : null)).then((j) => {
            (j?.punkter || []).forEach((p, k) => {
              const [f, la, lo] = chunk[k];
              if (p && Number.isFinite(p.z) && (f.dtm == null || p.z > f.dtm)) { f.dtm = p.z; f.lat = la; f.lon = lo; }
            });
          }).catch(() => {});
      }));
      if (!alive) return;
      list.forEach((f) => {
        if (f.peak && f.dtm == null && f.top) { f.lat = f.top.lat; f.lon = f.top.lon; }
        const hgt = f.peak ? f.dtm ?? f.h : null;
        const [x, zz] = toLocal(f.lat, f.lon), sp = placeLabel(f.name, f.pri, hgt != null && Number.isFinite(hgt) && hgt > 0 ? `${Math.round(hgt)} m` : '');
        sp.position.set(x, Math.max(0, groundAt(x, zz)) + 15, zz);
        placeGroup.add(sp); places.push({ sp, pri: f.pri });
      });
    })();
    // Sporet til piloten som følges, blir tydelig; de andre tones ned
    // Gardinen og termikksøylene følger piloten som følges. For andre piloter lages de første gang de følges.
    let curtainOn = true, thermOn = opts.thermals !== false, colorMode = 'vario';
    const decor = new Map();
    function decorFor(ob) {
      if (decor.has(ob.o.id)) return decor.get(ob.o.id);
      const ps = ob.o.points, st = Math.max(1, Math.ceil(ps.length / 3000)), sl = [];
      for (let i = 0; i < ps.length; i += st) sl.push(ps[i]);
      const pos = new Float32Array(sl.length * 6), idx2 = [];
      sl.forEach((p, j) => { const [x, zz] = toLocal(p.lat, p.lon); const g = groundAt(x, zz); pos.set([x, p.alt, zz, x, g == null ? p.alt : Math.min(g, p.alt), zz], j * 6); });
      for (let j = 0; j < sl.length - 1; j++) { const a = j * 2; idx2.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx2);
      const cur = new THREE.Mesh(g, curtain.material);
      const lo = minOf(sl, (p) => p.alt), hi = maxOf(sl, (p) => p.alt);
      const d = { cur, sl, lo, hi, th: new THREE.Group() };
      paintCurtain(d, colorMode);
      try {
        const a2 = Analysis.analyze({ points: ps });
        drawThermals(d.th, thermList(a2.thermals, a2.points.slice(a2.takeoffIdx, a2.landingIdx + 1)));
      } catch { /* sporet kan ikke analyseres: bare gardin */ }
      world.add(cur, d.th);
      decor.set(ob.o.id, d);
      return d;
    }
    function paintCurtain(d, mode) {
      const cc3 = new Float32Array(d.sl.length * 8);
      d.sl.forEach((p, j) => { const col = mode === 'alt' ? colorAlt(p.alt, d.lo, d.hi) : colorFor(p.vario); curtainRGBA(col, cc3, j); });
      d.cur.geometry.setAttribute('color', new THREE.BufferAttribute(cc3, 4));
    }
    function applyDecor() {
      const f = typeof follow === 'string' && follow !== 'main' ? follow : null;
      const ob = f && otherObjs.find((x) => x.o.id === f);
      if (ob && (curtainOn || thermOn)) decorFor(ob);
      curtain.visible = curtainOn && mainOn() && !ob;
      thermGroup.visible = thermOn && mainOn() && !ob;
      mainLine.visible = marker.visible = stick.visible = mainOn();
      for (const o2 of otherObjs) o2.line.visible = !soloId() || soloId() === o2.o.id;
      for (const [id, d] of decor) { const on = !!ob && id === f; d.cur.visible = on && curtainOn; d.th.visible = on && thermOn; }
    }
    applyDecor();
    function highlight() {
      applyDecor();
      const f = typeof follow === 'string' && follow !== 'main' ? follow : null;
      for (const ob of otherObjs) {
        const m = ob.line.material; if (!m) continue;
        const on = f === ob.o.id;
        m.opacity = !f ? 0.6 : on ? 1 : 0.3;
        if ('linewidth' in m) m.linewidth = on ? 3 : 1.6;
      }
    }
    // Følgekameraet: står terrenget mellom kameraet og piloten (eller under kameraet), løftes kameraet til det ser fri
    // linje med 40 m klaring. Vinkelen fra siden beholdes, og kameraet senkes aldri av seg selv.
    const CLEAR = 40;
    function clearTerrain() {
      const sy = world.scale.y, t = controls.target, c = camera.position;
      let need = -Infinity;
      for (let k = 1; k <= 10; k++) {
        const f = k / 10, x = t.x + (c.x - t.x) * f, zz = t.z + (c.z - t.z) * f;
        const g = groundAt(x, zz);
        if (!Number.isFinite(g)) continue;
        need = Math.max(need, t.y + ((g + CLEAR) * sy - t.y) / f);
      }
      if (c.y < need) c.y = need;
    }
    function placeMarker(i, tOthers) {
      // i er indeks i an.points. tOthers: klokka for de andre pilotene, når den er etter landingen til hovedturen
      const rel = Math.max(0, Math.min(pts.length - 1, i - an.takeoffIdx));
      const p = pts[rel];
      const [x, zz] = toLocal(p.lat, p.lon);
      marker.position.set(x, p.alt, zz);
      const g = groundAt(x, zz);
      ring.position.set(x, (g ?? 0) + 2, zz); ring.visible = mainOn() && g != null;
      const p1 = pts[Math.min(pts.length - 1, rel + 3)], p2 = pts[Math.min(pts.length - 1, rel + 6)];
      const loc = (q) => { const [a1, b1] = toLocal(q.lat, q.lon); return [a1, q.alt, b1]; };
      if (p1 !== p) orient(marker, [x, p.alt, zz], loc(p1), p2 !== p1 ? loc(p2) : null);
      stick.geometry.setFromPoints([new THREE.Vector3(x, p.alt, zz), new THREE.Vector3(x, g ?? p.alt, zz)]);
      curJ = rel;
      placeOthers(tOthers ?? p.t);
      // follow: false, 'main' (hovedsporet) eller id-en til en annen pilot. Kameraet flyttes med, vinkelen beholdes.
      const ob = typeof follow === 'string' && follow !== 'main' ? otherObjs.find((x) => x.o.id === follow) : null;
      const fo = ob ? (ob.mk.visible ? ob.mk : null) : (follow && !hide ? marker : null);
      if (fo) {
        const d = fo.position.clone().multiply(world.scale).sub(controls.target);
        controls.target.add(d); camera.position.add(d);
        // Når du begynner å følge noen, rykker kameraet inn til CHASE meter i samme vinkel. Zoomer du selv etterpå, beholdes det.
        lastMove = performance.now();
        if (chase) {
          chase = false;
          const off = camera.position.clone().sub(controls.target);
          if (off.length() > CHASE) camera.position.copy(controls.target).add(off.setLength(CHASE));
        }
        clearTerrain();
      }
      return { ground: g, agl: g == null ? null : p.alt - g };
    }
    placeMarker(an.takeoffIdx);

    // Under opptak tegnes bildet i filmens størrelse, og lerretet skaleres bare inn i rammen (CSS, .v3d.capturing)
    const sizeTo = (w, h, style = true) => {
      renderer.setSize(w, h, style); camera.aspect = w / h; camera.updateProjectionMatrix(); if (lineMat) lineMat.resolution.set(w, h); otherMats.forEach((m) => m.resolution.set(w, h));
    };
    const ratio = lite ? 0.5 : Math.min(2, window.devicePixelRatio);
    const ro = new ResizeObserver(() => { if (!cap) sizeTo(container.clientWidth, container.clientHeight); });
    ro.observe(container);
    const tmpV = new THREE.Vector3();
    // Fast størrelse på skjermen: skalen følger avstanden til kameraet, men aldri mindre enn en ekte vinge (~12 m)
    const fit = (o, k, flat) => { o.getWorldPosition(tmpV); const s2 = Math.max(12, camera.position.distanceTo(tmpV) * k); o.scale.set(s2, flat ? s2 : s2 / world.scale.y, s2); };
    // Navnelappen er 18 px høy på skjermen uansett avstand
    const fitLabel = (sp, px = 18) => {
      sp.getWorldPosition(tmpV);
      const h = camera.position.distanceTo(tmpV) * 2 * Math.tan((camera.fov * Math.PI) / 360) * (px / Math.max(1, viewH()));
      sp.scale.set(h * sp.userData.aspect, h / world.scale.y, 1);
    };
    // Lapper som overlapper på skjermen: den nærmeste (eller den som følges) vises, de andre skjules
    const scr = new THREE.Vector3();
    function declutter() {
      const W = viewW(), H = viewH(), boxes = [];
      const PH = 16, inView = (x, y, w, h) => x + w > 0 && x < W && y + h > 0 && y < H;
      const list = otherObjs.filter((ob) => ob.mk.visible).map((ob) => { ob.lb.getWorldPosition(tmpV); return { ob, d: camera.position.distanceTo(tmpV), p: tmpV.clone() }; })
        .sort((a, b) => (b.ob.o.id === follow) - (a.ob.o.id === follow) || a.d - b.d);
      for (const { ob, p } of list) {
        scr.copy(p).project(camera);
        const x = (scr.x + 1) / 2 * W + 0.15 * 18 * ob.lb.userData.aspect, y = (1 - scr.y) / 2 * H - 0.6 * 18 - 18, w = 18 * ob.lb.userData.aspect, h = 18;
        const free = labelsOn && scr.z < 1 && !boxes.some((q) => x < q.x + q.w && q.x < x + w && y < q.y + q.h && q.y < y + h);
        ob.lb.visible = free;
        if (free) boxes.push({ x, y, w, h });
      }
      // Termikklapper etter pilotene: største først, færre på smale skjermer
      const TH = 15, thMax = W < 600 ? 3 : 6;
      let thShown = 0;
      [...thermLabels].sort((a, b) => b.gain - a.gain).forEach((tl) => {
        if (!tl.group.visible) return;
        tl.sp.getWorldPosition(tmpV); scr.copy(tmpV).project(camera);
        const w = TH * tl.sp.userData.aspect, x = (scr.x + 1) / 2 * W - w / 2, y = (1 - scr.y) / 2 * H - 1.3 * TH;
        const free = thShown < thMax && scr.z < 1 && inView(x, y, w, TH) && !boxes.some((b) => x < b.x + b.w && b.x < x + w && y < b.y + b.h && b.y < y + TH);
        tl.sp.visible = free;
        if (free) { boxes.push({ x: x - 4, y: y - 2, w: w + 8, h: TH + 4 }); thShown++; }
      });
      // Stedsnavn etter pilotene: viktigste og nærmeste først, høyst 30 samtidig
      // Lappene er 20 px høye langt unna og vokser til 29 px når du zoomer inn (litt mindre på smale skjermer).
      // Navn langt unna er litt gjennomsiktige, så de nære skiller seg ut.
      const pl = places.map((q) => {
        q.sp.getWorldPosition(tmpV); const d = camera.position.distanceTo(tmpV), near = Math.max(0, Math.min(1, (12000 - d) / 10000));
        q.px = (20 + 9 * near) * (W < 600 ? 0.9 : 1);
        q.sp.material.opacity = 0.6 + 0.4 * near;
        return { q, d, p: tmpV.clone() };
      })
        .sort((a, b) => a.q.pri - b.q.pri || a.d - b.d);
      let shown = 0;
      for (const { q, p } of pl) {
        scr.copy(p).project(camera);
        const ph = q.px * 0.6; // teksten fyller den øverste delen av lappen, prikken under overlapper gjerne
        const w = q.px * q.sp.userData.aspect, x = (scr.x + 1) / 2 * W - w / 2, y = (1 - scr.y) / 2 * H - q.px;
        const free = placesOn && shown < 30 && scr.z < 1 && inView(x, y, w, ph) && !boxes.some((b) => x < b.x + b.w && b.x < x + w && y < b.y + b.h && b.y < y + ph);
        q.sp.visible = free;
        if (free) { boxes.push({ x: x - 4, y: y - 2, w: w + 8, h: ph + 4 }); shown++; }
      }
    }
    // Skarpere flyfoto: rutene i kvadtreet, nærmest sporene først, fire om gangen. Hver rute legges oppå når bildet er
    // klart, og når alle rutene i en høydeflis er på plass, skjules det grove bildet under.
    const ready = new Map(); // zl/x/y → lerretet til en rute som er hentet, så finere bilder kan starte fra det
    chunks.forEach((c, i) => { if (imgs[i].ok) ready.set(c.key, imgs[i].canvas); });
    const chunkOf = (n) => ((n.x >> (n.zl - z)) - x0) * ny + ((n.y >> (n.zl - z)) - y0);
    // Det beste bildet som finnes av ruta, skalert opp
    const underFor = (n) => (ctx, W, H) => {
      for (let l = n.zl; l >= z; l--) {
        const ax = n.x >> (n.zl - l), ay = n.y >> (n.zl - l), cv = ready.get(`${l}/${ax}/${ay}`);
        if (!cv) continue;
        const f = 2 ** (n.zl - l), sw = cv.width / f;
        ctx.drawImage(cv, (n.x - ax * f) * sw, (n.y - ay * f) * sw, sw, sw, 0, 0, W, H);
        return;
      }
    };
    const fetchLeaf = (n) => { const t = 2 ** (n.iz - n.zl); return mosaic(L, IMG[kind], n.iz, n.x * t, n.y * t, (n.x + 1) * t - 1, (n.y + 1) * t - 1, { under: underFor(n) }); };
    const layer = (n, m, order, lift) => { const mesh = new THREE.Mesh(geoFor(n, false), matFor(m, lift)); mesh.renderOrder = order; world.add(mesh); return mesh; };
    const drop = (mesh) => { world.remove(mesh); mesh.geometry.dispose(); mesh.material.map?.dispose(); mesh.material.dispose(); };
    (async () => {
      const queue = leaves.filter((n) => n.iz > z).sort((a, b) => a.d - b.d || b.iz - a.iz);
      const left = new Map(), failed = new Set();
      queue.forEach((n) => left.set(chunkOf(n), (left.get(chunkOf(n)) || 0) + 1));
      const work = async () => {
        for (let n = queue.shift(); n && alive; n = queue.shift()) {
          const m = await fetchLeaf(n);
          if (!alive) return;
          const i = chunkOf(n);
          if (m.ok) { layer(n, m, 1, 1); ready.set(n.key, m.canvas); } else failed.add(i);
          left.set(i, left.get(i) - 1);
          if (!left.get(i) && !failed.has(i)) {
            const base = meshes[i];
            base.visible = false;
            if (base.material !== plain) { base.material.map?.dispose(); base.material.dispose(); base.material = plain; }
          }
        }
      };
      await Promise.all([work(), work(), work(), work()]);
    })();

    // Detaljer rundt kameraet: ruter i synsfeltet som ses på nært hold, får bilder med omtrent ett bildepunkt per
    // skjermpunkt (1,2 mm per meter avstand), høyst DETAIL bildefliser til sammen. Ruter som ikke trengs lenger, blir
    // liggende til de nye er hentet, så bildet ikke blinker når kameraet flytter seg.
    const detail = new Map(); // zl/x/y/iz → { n, tiles, mesh, busy, stale }
    let detailQ = [], detailActive = 0, detailAt = 0;
    const camKey = new THREE.Matrix4(), frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), nodeBox = new THREE.Box3();
    function wantDetail() {
      const cam = camera.position, sy = world.scale.y, want = [];
      pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv);
      const visit = (zl, x, y, have) => {
        const r = rectOf(zl, x, y);
        nodeBox.min.set(r[0], -10, r[2]); nodeBox.max.set(r[1], (hMax + 10) * sy, r[3]);
        if (!frustum.intersectsBox(nodeBox)) return;
        const px = Math.max(r[0], Math.min(r[1], cam.x)), pz = Math.max(r[2], Math.min(r[3], cam.z));
        const d = Math.max(50, Math.hypot(px - cam.x, pz - cam.z, cam.y - Math.max(0, groundAt(px, pz) ?? 0) * sy));
        const iz = Math.min(IZMAX, zl + texLog, Math.ceil(Math.log2((156543.03 * k) / (0.0012 * d))));
        if (iz <= have) return;
        if (iz - zl > 2 && zl < zlMax) { QUAD.forEach(([i, j]) => visit(zl + 1, 2 * x + i, 2 * y + j, have)); return; }
        want.push({ zl, x, y, iz, e: res(have) / d, key: `${zl}/${x}/${y}/${iz}` });
      };
      leaves.forEach((n) => visit(n.zl, n.x, n.y, n.iz));
      // De grovest i forhold til avstanden først, innenfor budsjettet
      const keep = new Set();
      let tiles = 0;
      for (const w of want.sort((a, b) => b.e - a.e)) {
        const t = 4 ** (w.iz - w.zl);
        if (tiles + t > DETAIL) continue;
        tiles += t; keep.add(w.key);
        const it = detail.get(w.key);
        if (it) { it.stale = false; it.n.e = w.e; } else { const nw = { n: w, tiles: t, mesh: null, busy: true, stale: false }; detail.set(w.key, nw); detailQ.push(nw); }
      }
      for (const [key, it] of detail) {
        if (keep.has(key)) continue;
        if (it.mesh) it.stale = true; else { detail.delete(key); it.gone = true; }
      }
      // For mange gamle ruter igjen: de fjernes med en gang
      let total = 0;
      for (const it of detail.values()) total += it.tiles;
      for (const [key, it] of detail) { if (total <= DETAIL * 1.5) break; if (it.stale) { drop(it.mesh); detail.delete(key); total -= it.tiles; } }
      detailQ = detailQ.filter((it) => !it.gone).sort((a, b) => b.n.e - a.n.e);
      pumpDetail();
    }
    function pumpDetail() {
      while (alive && detailActive < 3 && detailQ.length) {
        const it = detailQ.shift();
        detailActive++;
        fetchLeaf(it.n).then((m) => {
          if (alive && !it.gone && m.ok) { it.mesh = layer(it.n, m, 2 + it.n.iz / 100, 2); it.busy = false; } else detail.delete(it.n.key);
        }).finally(() => {
          detailActive--;
          // Alt er hentet: rutene som ikke trengs lenger, fjernes
          if (!detailQ.length && !detailActive) for (const [key, it2] of detail) if (it2.stale) { drop(it2.mesh); detail.delete(key); }
          pumpDetail();
        });
      }
    }
    // Hvert 0,4 sekund, når kameraet har flyttet seg
    function updateDetail(now) {
      if (!DETAIL || now - detailAt < 400) return;
      detailAt = now;
      camera.updateMatrixWorld();
      if (camKey.equals(camera.matrixWorld) && camKey.elements[15] === 1 + world.scale.y) return;
      camKey.copy(camera.matrixWorld); camKey.elements[15] = 1 + world.scale.y;
      wantDetail();
    }

    (function loop() {
      if (!alive) return;
      const now = performance.now(), dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
      if (orbitOn && follow && now - lastMove < 700 && now > userUntil) {
        const off = camera.position.clone().sub(controls.target);
        sph.setFromVector3(off);
        sph.theta += dt * (2 * Math.PI / 150);
        const want = 1.0 + 0.22 * Math.sin((now / 1000) * 2 * Math.PI / 45);
        sph.phi += (want - sph.phi) * Math.min(1, dt * 0.4);
        off.setFromSpherical(sph); camera.position.copy(controls.target).add(off);
        clearTerrain();
      }
      controls.update();
      const t = now / 1000;
      fit(marker, 0.035); fit(ring, 0.03, true); animate(marker, t);
      otherObjs.forEach((ob) => { fit(ob.mk, 0.032); fitLabel(ob.lb); animate(ob.mk, t); });
      places.forEach((q) => { if (q.sp.visible || placesOn) fitLabel(q.sp, q.px || 22); });
      thermLabels.forEach((tl) => { if (tl.group.visible) fitLabel(tl.sp, 15); });
      declutter();
      updateDetail(now);
      renderer.render(scene, camera);
      // Opptaket kopierer bildet rett etter tegningen, mens det fortsatt er i lerretet
      if (cap?.onFrame) { try { cap.onFrame(renderer.domElement); } catch (e) { console.error(e); } }
      // Tar et bilde lang tid (svak maskin, ingen skjermkort), venter neste like lenge, så siden ellers ikke låser seg
      const cost = performance.now() - t * 1000;
      if (cost > 20) setTimeout(() => requestAnimationFrame(loop), Math.min(cost, 500));
      else requestAnimationFrame(loop);
    })();

    status.textContent = [
      img.ok < img.total ? `Kartfliser: ${img.ok}/${img.total} lastet` : '',
      elev.ok < elev.total ? `Terrengdata mangler for ${elev.total - elev.ok} av ${elev.total} høydefliser. Høyde over bakken vises ikke der.` : '',
    ].filter(Boolean).join(' · ');
    if (!status.textContent) status.remove();


    return {
      setIndex: placeMarker,
      groundAt: (lat, lon) => { const [x, zz] = toLocal(lat, lon); return groundAt(x, zz); },
      setFollow(v) { const was = follow; follow = v === true ? 'main' : v || false; if (follow && follow !== was) chase = true; highlight(); placeMarker(an.takeoffIdx + curJ); },
      setLabels(v) { labelsOn = !!v; },
      // Bare piloten som følges (true), eller alle (false)
      setSolo(v) { solo = !!v; applyDecor(); placeMarker(an.takeoffIdx + curJ); },
      // Opptak: bildet tegnes i width × height punkter (f.eks. 1920 × 1080), og onFrame(lerret) kalles etter hvert bilde.
      // Navnelappene får samme størrelse i forhold til bildet som på en skjerm med høyden height / scale.
      startCapture({ width, height, scale = 1.5, onFrame }) {
        cap = { w: width / scale, h: height / scale, onFrame };
        container.classList.add('capturing');
        renderer.setPixelRatio(scale); sizeTo(cap.w, cap.h, false);
        return renderer.domElement;
      },
      stopCapture() {
        if (!cap) return;
        cap = null; container.classList.remove('capturing');
        if (!alive) return;
        renderer.setPixelRatio(ratio); sizeTo(container.clientWidth, container.clientHeight);
      },
      // Filmen: kameraet nærmere piloten som følges og lavere på himmelen, så vingen og terrenget bak synes
      filmCamera(dist = 700) {
        const off = camera.position.clone().sub(controls.target);
        sph.setFromVector3(off); sph.radius = dist; sph.phi = 1.1;
        off.setFromSpherical(sph); camera.position.copy(controls.target).add(off);
        clearTerrain();
      },
      // Terrengdetaljer som ennå ikke er hentet rundt kameraet (opptaket venter litt på dem før start)
      get loading() { return detailActive + detailQ.length; },
      setOrbit(v) { orbitOn = !!v; },
      setPlaces(v) { placesOn = !!v; },
      setExaggeration(v) { exag = v; world.scale.set(1, v, 1); },
      setCurtain(v) { curtainOn = !!v; applyDecor(); },
      setThermals(v) { thermOn = !!v; applyDecor(); },
      setColorMode(m) { colorMode = m; setColors(m); for (const d of decor.values()) paintCurtain(d, m); legendFor(m); },
      setAirspace(v) { asGroup.visible = !!v; },
      // Debrief: flytt kameraet til et sted (samme vinkel, rundt 2 km unna) og vis stedet som en lys søyle fra lo til hi
      focusAt(lat, lon, alt) {
        const [x, zz] = toLocal(lat, lon);
        const to = new THREE.Vector3(x, alt, zz).multiply(world.scale);
        const off = camera.position.clone().sub(controls.target);
        off.setLength(Math.max(800, Math.min(2500, span * 0.15)));
        controls.target.copy(to); camera.position.copy(to).add(off);
        clearTerrain(); holdOrbit();
      },
      setSpot(s) {
        spot.visible = !!s;
        if (!s) return;
        const [x, zz] = toLocal(s.lat, s.lon), h = Math.max(30, (s.hi ?? s.alt + 50) - (s.lo ?? s.alt - 50));
        spot.scale.set(1, h, 1); spot.position.set(x, (s.lo ?? s.alt - 50) + h / 2, zz);
      },
      airspaces: asList,
      _debug: { camera, controls, marker, world },
      resetView() {
        controls.target.copy(tgt).multiply(world.scale);
        camera.position.set(tgt.x - span * 0.25, tgt.y * exag + span * 0.42, tgt.z + span * 0.4);
      },
      dispose() {
        if (!alive) return;
        if (cap) { cap = null; container.classList.remove('capturing'); }
        alive = false; L.cancel(); ro.disconnect(); controls.dispose();
        // Geometri, materialer og teksturer frigis hver for seg. three.js deler noen av dem mellom alle 3D-kartene
        // (f.eks. flaten under navnelappene) og holder ellers hele det gamle kartet i minnet gjennom dem.
        scene.traverse((o) => {
          o.geometry?.dispose();
          for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.dispose(); }
        });
        renderer.forceContextLoss(); renderer.dispose(); renderer.domElement.remove(); status.remove(); legend.remove();
      },
    };
  }

  // Vingen alene, til modellsiden i vingeregisteret: svinger sakte fram og tilbake (ikke ved redusert bevegelse), kan dras rundt
  // med finger eller mus, og tegnes bare mens den er på skjermen. set() bytter farger uten å lage vingen på nytt.
  function wingPreview(box, wing) {
    const W = () => Math.max(200, box.clientWidth || 320), H = () => Math.round(W() * 0.55);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setSize(W(), H());
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.setAttribute('aria-label', 'Vingen i 3D');
    renderer.domElement.className = 'wingprev-canvas';
    box.append(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#ffffff', '#445544', 0.85));
    const sun = new THREE.DirectionalLight('#ffffff', 0.75); sun.position.set(-1, 2, 1); scene.add(sun);
    const cam = new THREE.PerspectiveCamera(24, W() / H(), 0.1, 100);
    const cache = new Map();
    let model = null, yaw = 0.35, pitch = 0.32, drag = null, last = 0, raf = 0, seen = true, t0 = 0;
    let base = yaw;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const build = (w) => {
      if (model) { scene.remove(model); model.traverse((o) => { if (o.material) for (const m of [o.material].flat()) { m.map?.dispose(); m.dispose(); } }); }
      model = gliderModel(1, w, cache); scene.add(model);
    };
    const draw = () => {
      const r = 2.75, ty = 0.56;
      cam.position.set(Math.sin(yaw) * Math.cos(pitch) * r, ty + Math.sin(pitch) * r, Math.cos(yaw) * Math.cos(pitch) * r);
      cam.lookAt(0, ty, 0);
      renderer.render(scene, cam);
    };
    const tick = (t) => {
      raf = 0;
      if (!seen) return;
      if (!drag && !still) { t0 += Math.min(50, t - (last || t)); yaw = base + 0.55 * Math.sin(t0 * 0.0005); }
      last = t; draw();
      if (!still || drag) raf = requestAnimationFrame(tick);
    };
    const go = () => { if (!raf) raf = requestAnimationFrame(tick); };
    const cv = renderer.domElement;
    cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw, pitch }; cv.setPointerCapture(e.pointerId); go(); });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      yaw = drag.yaw - (e.clientX - drag.x) * 0.01;
      pitch = Math.max(-0.2, Math.min(1.45, drag.pitch + (e.clientY - drag.y) * 0.008));
      if (still) draw();
    });
    const up = () => { if (drag) base = yaw - 0.55 * Math.sin(t0 * 0.0005); drag = null; last = 0; go(); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    const io = new IntersectionObserver((es) => { seen = es.some((x) => x.isIntersecting); if (seen) go(); });
    io.observe(cv);
    const ro = new ResizeObserver(() => { renderer.setSize(W(), H()); cam.aspect = W() / H(); cam.updateProjectionMatrix(); draw(); });
    ro.observe(box);
    build(wing); draw(); go();
    return {
      set(color) { build({ ...wing, color }); wing = { ...wing, color }; draw(); },
      dispose() {
        cancelAnimationFrame(raf); io.disconnect(); ro.disconnect();
        scene.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.dispose(); } });
        renderer.forceContextLoss(); renderer.dispose(); cv.remove();
      },
    };
  }

  window.View3D = { create, planImagery, gliderModel, wingPreview, animate };
})();
