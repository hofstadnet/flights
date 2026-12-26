// Klubblogo for mørkt tema, laget i nettleseren når klubben ikke har lastet opp en egen.
// Mange logoer er mørk skrift og mørke ringer på hvit bakgrunn. Da gjøres to ting med pikslene:
// 1. Den hvite bakgrunnen som henger sammen med kanten av bildet, blir gjennomsiktig (med myke kanter).
// 2. Mørk, gråaktig «blekk» som ligger rett mot bakgrunnen (skrift, ringer, omriss), blir lys.
//    Mørke detaljer inne i fargede flater (f.eks. en glider i en blå himmel) beholdes, de står fortsatt mot farge.
// darken endrer RGBA-dataene på stedet. Den gir false og lar dataene være når bildet ikke har bakgrunn å ta bort.
(function (root) {
  'use strict';
  const WHITE = 232; // laveste kanal for at en piksel regnes som hvit bakgrunn
  const BG_GRAY = 10; // bakgrunnen må være nesten helt nøytral, så lyse fargeoverganger i logoen ikke regnes med
  const GRAY = 70; // største forskjell mellom kanalene for nøytrale farger (hvit og svart blekk)
  const INK = 120; // høyeste lysstyrke for mørkt blekk
  const EDGE_PX = 3; // hvor langt inn fra bakgrunnen kantene mykes opp

  function darken(d, w, h) {
    const n = w * h;
    const BG = 1, EDGE = 2, INKED = 4;
    const mark = new Uint8Array(n);
    const lum = (i) => 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const spread = (i) => Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    const isBg = (i) => d[i * 4 + 3] < 24 || (Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) >= WHITE && spread(i) <= BG_GRAY);
    const isInk = (i) => d[i * 4 + 3] >= 24 && lum(i) <= INK && spread(i) <= GRAY;
    const nb = (i, fn) => {
      const x = i % w, y = (i - x) / w;
      if (x > 0) fn(i - 1); if (x < w - 1) fn(i + 1); if (y > 0) fn(i - w); if (y < h - 1) fn(i + w);
    };

    // 1. Bakgrunnen: fyll fra kanten gjennom hvite eller gjennomsiktige piksler
    const stack = [];
    const push = (i) => { if (!mark[i] && isBg(i)) { mark[i] = BG; stack.push(i); } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (stack.length) nb(stack.pop(), push);
    let bgN = 0;
    for (let i = 0; i < n; i++) if (mark[i] === BG) bgN++;
    // Ingen bakgrunn å ta bort (helt fylt bilde eller farget bakgrunn): da lar vi logoen være.
    if (!bgN || bgN === n) return false;

    for (let i = 0; i < n; i++) if (mark[i] === BG) d[i * 4 + 3] = 0;
    // Myke kanter: pikslene nær bakgrunnen (inntil EDGE_PX piksler unna) er blandet med hvitt. Det hvite tas ut som
    // gjennomsiktighet («farge til alfa»), så kanter og lyse fargeoverganger glir over i bakgrunnen i stedet for å bli takkete.
    // Mørke piksler er nesten upåvirket, siden minst én kanal er langt fra hvit.
    let ring = [];
    for (let i = 0; i < n; i++) if (mark[i] === BG) ring.push(i);
    for (let step = 0; step < EDGE_PX; step++) {
      const next = [];
      for (const i of ring) nb(i, (j) => { if (!mark[j]) { mark[j] = EDGE; next.push(j); } });
      for (const i of next) {
        const p = i * 4, a0 = d[p + 3] / 255;
        const a = Math.max(255 - d[p], 255 - d[p + 1], 255 - d[p + 2]) / 255;
        if (a <= 0) { d[p + 3] = 0; continue; }
        for (let k = 0; k < 3; k++) d[p + k] = Math.round(255 - (255 - d[p + k]) / a);
        d[p + 3] = Math.round(a * a0 * 255);
      }
      ring = next;
    }

    // 2. Blekket: fyll fra bakgrunnen gjennom mørke, nøytrale piksler, og gjør dem lyse
    const inkPush = (i) => { if (!(mark[i] & (BG | INKED)) && isInk(i)) { mark[i] |= INKED; stack.push(i); } };
    for (let i = 0; i < n; i++) if (mark[i] === BG) nb(i, inkPush);
    while (stack.length) nb(stack.pop(), inkPush);
    for (let i = 0; i < n; i++) {
      if (!(mark[i] & INKED)) continue;
      const p = i * 4;
      for (let k = 0; k < 3; k++) d[p + k] = 255 - Math.round(d[p + k] * 0.85);
    }
    // Overgangen fra blekket inn mot fargede flater: halvmørke piksler blandes mot lyst, så det ikke blir en svart strek
    for (let i = 0; i < n; i++) {
      if (mark[i] || d[i * 4 + 3] < 24 || lum(i) > INK + 40) continue;
      let near = false;
      nb(i, (j) => { if (mark[j] & INKED) near = true; });
      if (!near) continue;
      const p = i * 4;
      for (let k = 0; k < 3; k++) d[p + k] = Math.round((d[p + k] + 235) / 2);
    }
    return true;
  }

  root.LogoDark = { darken };
})(typeof window !== 'undefined' ? window : globalThis);
