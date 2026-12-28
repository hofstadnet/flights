// Gjennomgang for gruppa: hele dagen for alle som fløy sammen, steg for steg (start, hver felles termikk, glid til neste
// og landing), med hvem som kom først, hvilken vei bobla svingte, hvem som svingte motsatt, hvem som steg best og hvorfor,
// og ett til tre råd per pilot. Alt regnes ut i nettleseren fra sporene brukeren allerede ser i dagsvisningen, og lagres
// ikke. Bare for Admin foreløpig (docs/funksjoner.md). Egen fil, så den kan testes uten resten av appen
// (tests/unit/groupdebrief.test.mjs).
//
// Inn: piloter { id, name, points: [{ t (ms), lat, lon, alt }], thermals } der thermals er termikken fra Analysis (s og e
// er indekser i points). Sporene viser ikke vikeplikt, hva piloten så eller hvorfor noen valgte som de gjorde, så rådene
// er forslag til praten, ikke en fasit. Er sporet for grovt (sjeldne punkter), sier gjennomgangen fra i stedet for å gjette.
(function (root) {
  'use strict';

  const R = 6371000, rad = Math.PI / 180;
  const dist = (a, b) => {
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  };
  const bearing = (a, b) => {
    const y = Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad);
    const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad);
    return Math.atan2(y, x) / rad;
  };
  const wrap = (d) => ((d + 540) % 360) - 180;
  const median = (l) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const idxAt = (pts, t) => { let lo = 0, hi = pts.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[mid].t < t) lo = mid + 1; else hi = mid; } return lo; };
  // Posisjonen ved tiden t (nærmeste punkt), eller null utenfor sporet
  const at = (pts, t) => {
    if (!pts.length || t < pts[0].t || t > pts[pts.length - 1].t) return null;
    const i = idxAt(pts, t);
    return i > 0 && t - pts[i - 1].t < pts[i].t - t ? pts[i - 1] : pts[i];
  };

  // Grenser. Sporene til de andre har ofte et punkt hvert 5. sekund. En sving tar 20–30 s, så med mer enn 8 s mellom
  // punktene kan svingretningen ikke avgjøres sikkert, og med mer enn 12 s ikke i det hele tatt.
  const DT_OK = 8, DT_MAX = 12;
  const NEAR_H = 350;        // samme boble, nær nok til at retningen betyr noe (m vannrett)
  const NEAR_V = 150;        // ... og høydeforskjell. Med mer imellom betyr retningen mindre.
  const LINK_D = 500;        // to termikker er samme boble når pilotene var innen 500 m (median) mens begge sirklet
  const LINK_OVERLAP = 20e3; // ... i minst 20 s samtidig
  const STEP = 4e3;          // tidssteg i sammenligningen

  const DIR = { 1: 'høyre', '-1': 'venstre' };
  const clock = (t, tz) => new Date(t).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) });
  const n1 = (v) => (v == null ? '–' : (Math.round(v * 10) / 10).toLocaleString('nb-NO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const n0 = (v) => (v == null ? '–' : Math.round(v).toLocaleString('nb-NO'));
  const secs = (s) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
  const list = (names) => (names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' og ' + names[names.length - 1]);

  // Svingretning per punkt: summen av retningsendringene ±15 s (±20 s for grove spor). Over 300° er en sving: 1 høyre,
  // -1 venstre, 0 rett fram.
  function prep(p) {
    const pts = p.points, n = pts.length;
    const dts = []; for (let i = 1; i < n; i++) dts.push((pts[i].t - pts[i - 1].t) / 1000);
    const dt = median(dts) || 0;
    const pre = new Float64Array(n + 1);
    let last = null;
    for (let i = 1; i < n; i++) {
      const moved = dist(pts[i - 1], pts[i]) > 0.5;
      const h = moved ? bearing(pts[i - 1], pts[i]) : last;
      pre[i + 1] = pre[i] + (last != null && h != null ? wrap(h - last) : 0);
      if (h != null) last = h;
    }
    const half = dt > DT_OK ? 20e3 : 15e3;
    const sign = new Int8Array(n);
    for (let i = 0; i < n; i++) {
      const a = idxAt(pts, pts[i].t - half), b = idxAt(pts, pts[i].t + half);
      const turn = pre[b + 1] - pre[a];
      sign[i] = Math.abs(turn) > 300 ? Math.sign(turn) : 0;
    }
    const thermals = (p.thermals || []).filter((t) => pts[t.s] && pts[t.e]).map((t) => ({ ...t, t0: pts[t.s].t, t1: pts[t.e].t }));
    return { ...p, dt, dirOk: dt <= DT_OK, dirMaybe: dt > DT_OK && dt <= DT_MAX, sign, pre, thermals, takeoff: pts[0], landing: pts[n - 1] };
  }
  const signAt = (p, t) => { if (t < p.points[0].t || t > p.landing.t) return 0; return p.sign[idxAt(p.points, t)]; };

  // Sentrene i sirklene (én per hele sving) mellom t0 og t1, med tid og radius
  function centers(p, t0, t1) {
    const pts = p.points, out = [];
    let s = idxAt(pts, t0), acc = 0;
    const e = idxAt(pts, t1);
    for (let i = s + 1; i <= e; i++) {
      acc += p.pre[i + 1] - p.pre[i];
      if (Math.abs(acc) >= 360) {
        let lat = 0, lon = 0, t = 0;
        for (let j = s; j <= i; j++) { lat += pts[j].lat; lon += pts[j].lon; t += pts[j].t; }
        const k = i - s + 1, c = { lat: lat / k, lon: lon / k, t: t / k };
        let r = 0; for (let j = s; j <= i; j++) r += dist(c, pts[j]);
        c.r = r / k; c.sec = (pts[i].t - pts[s].t) / 1000;
        out.push(c); acc = 0; s = i + 1;
      }
    }
    return out;
  }

  // Felles termikk: termikker hos to eller flere piloter som var i samme boble samtidig. Koblet i par (union-find), så tre
  // som kom etter hverandre, blir én boble.
  function findClusters(ps) {
    const ev = [];
    ps.forEach((p, pi) => p.thermals.forEach((t) => ev.push({ pi, t })));
    const parent = ev.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < ev.length; i++) for (let j = i + 1; j < ev.length; j++) {
      const a = ev[i], b = ev[j];
      if (a.pi === b.pi) continue;
      const o0 = Math.max(a.t.t0, b.t.t0), o1 = Math.min(a.t.t1, b.t.t1);
      if (o1 - o0 < LINK_OVERLAP || dist(a.t, b.t) > 3000) continue;
      const ds = [];
      for (let t = o0; t <= o1; t += 5000) { const p = at(ps[a.pi].points, t), q = at(ps[b.pi].points, t); if (p && q) ds.push(dist(p, q)); }
      if (ds.length && median(ds) < LINK_D) parent[find(i)] = find(j);
    }
    const groups = new Map();
    ev.forEach((e, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(e); });
    return [...groups.values()].filter((g) => new Set(g.map((e) => e.pi)).size >= 2);
  }

  // Alt om én felles termikk
  function describe(ps, evs, zones, airspace) {
    const by = new Map();
    for (const e of evs) { if (!by.has(e.pi)) by.set(e.pi, []); by.get(e.pi).push(e.t); }
    const members = [...by.entries()].map(([pi, ts]) => {
      const p = ps[pi], enter = Math.min(...ts.map((t) => t.t0)), leave = Math.max(...ts.map((t) => t.t1));
      const a = at(p.points, enter), b = at(p.points, leave);
      const inSec = ts.reduce((s, t) => s + (t.t1 - t.t0) / 1000, 0), gain = ts.reduce((s, t) => s + (t.gain || 0), 0);
      let r = 0, l = 0;
      for (let i = idxAt(p.points, enter), e = idxAt(p.points, leave); i <= e; i++) { if (p.sign[i] > 0) r++; else if (p.sign[i] < 0) l++; }
      const cs = centers(p, enter, leave);
      const sec = (leave - enter) / 1000;
      return {
        pi, id: p.id, name: p.name, p, enter, leave, enterAlt: a.alt, leaveAlt: b.alt, gain, avg: inSec ? gain / inSec : 0, sec,
        dir: r + l ? (r >= l ? 1 : -1) : 0, switched: Math.min(r, l) >= 0.25 * (r + l) && Math.min(r, l) * p.dt >= 40,
        radius: median(cs.map((c) => c.r)), turnSec: median(cs.map((c) => c.sec)), cs,
        top: Math.max(...p.points.slice(idxAt(p.points, enter), idxAt(p.points, leave) + 1).map((q) => q.alt)),
        lastTh: ts.reduce((x, t) => (t.t1 > x.t1 ? t : x), ts[0]),
      };
    }).sort((a, b) => a.enter - b.enter);
    const t0 = members[0].enter, t1 = Math.max(...members.map((m) => m.leave));
    const first = members[0], second = members[1];
    const tol = Math.max(20, 2 * Math.max(first.p.dt, second.p.dt)) * 1000;
    const firstSure = second.enter - first.enter > tol;

    // Per tidssteg: hvem som sirklet, hvilken vei, og hvem som var nær nok til at retningen betyr noe
    const conf = new Map(), far = new Map();
    members.forEach((m) => conf.set(m.pi, { sec: 0, maj: 0, maxOpp: 0, with: new Map(), firstT: null, minD: Infinity, dv: [] }));
    const majority = [];
    for (let t = t0; t <= t1; t += STEP) {
      const act = members.filter((m) => t >= m.enter && t <= m.leave && m.p.dirOk).map((m) => ({ m, q: at(m.p.points, t), s: signAt(m.p, t) })).filter((x) => x.q && x.s);
      if (act.length >= 3) {
        const r = act.filter((x) => x.s > 0).length, l = act.length - r;
        majority.push({ t, s: r > l ? 1 : l > r ? -1 : 0 });
      }
      for (const x of act) {
        // same/opp: alle nær deg. eSame/eOpp: bare de som var i bobla før deg. Den som kom inn sist, burde fulgt retningen
        // til flertallet av dem som var der, så du får advarselen bare når de fleste av dem svingte motsatt.
        let same = 0, opp = 0, eSame = 0;
        const eOpp = [];
        for (const y of act) {
          if (y === x) continue;
          const dh = dist(x.q, y.q), dv = Math.abs(x.q.alt - y.q.alt);
          if (dh > NEAR_H) continue;
          if (dv > NEAR_V) { if (x.s !== y.s && x.m.pi < y.m.pi) { const k = x.m.name + '|' + y.m.name; far.set(k, (far.get(k) || 0) + STEP / 1000); } continue; }
          const earlier = y.m.enter < x.m.enter;
          if (x.s === y.s) { same++; if (earlier) eSame++; continue; }
          opp++;
          if (earlier) eOpp.push({ y, dh, dv });
        }
        const c = conf.get(x.m.pi);
        if (eOpp.length && eOpp.length > eSame) {
          c.sec += STEP / 1000; if (c.firstT == null) c.firstT = t;
          for (const { y, dh, dv } of eOpp) { c.with.set(y.m.name, (c.with.get(y.m.name) || 0) + STEP / 1000); c.minD = Math.min(c.minD, dh); c.dv.push(dv); }
        }
        // maxOpp: hvor mange i hele bobla som svingte motsatt av deg da (ikke bare de nærmeste)
        const oppAll = act.filter((y) => y !== x && y.s !== x.s).length;
        if (eOpp.length && opp >= 2 && opp > same) { c.maj += STEP / 1000; c.maxOpp = Math.max(c.maxOpp, oppAll); if (c.majT == null) c.majT = t; c.minD = Math.min(c.minD, ...eOpp.map((e) => e.dh)); }
      }
    }
    // Flertallet byttet retning: minst 60 s hver vei
    const runs = [];
    for (const m of majority) { const r = runs[runs.length - 1]; if (r && r.s === m.s) r.t1 = m.t; else runs.push({ s: m.s, t0: m.t, t1: m.t }); }
    const long = runs.filter((r) => r.s && r.t1 - r.t0 >= 60e3);
    let switchAt = null;
    for (let i = 1; i < long.length; i++) if (long[i].s !== long[i - 1].s) { switchAt = { t: long[i].t0, from: long[i - 1].s, to: long[i].s }; break; }
    // Bobla svingte slik den første svingte da nummer to kom inn
    const fs = signAt(first.p, second.enter) || first.dir;
    const majDir = (() => { let r = 0, l = 0; majority.forEach((m) => { if (m.s > 0) r++; else if (m.s < 0) l++; }); return r + l ? (r >= l ? 1 : -1) : fs; })();

    // Hvem steg best (minst 60 s i termikken), og hvordan de andre lå an samtidig
    const ranked = members.filter((m) => m.sec >= 60).sort((a, b) => b.avg - a.avg);
    const best = ranked[0] || null;
    const rateIn = (m, a, b) => { const p = at(m.p.points, a), q = at(m.p.points, b); return p && q && b > a ? (q.alt - p.alt) / ((b - a) / 1000) : null; };
    for (const m of members) {
      if (!best || m === best) continue;
      // Bare når dere var i samme høyde (innen 300 m i snitt): lenger fra hverandre stiger termikken ulikt, og den heller
      // med vinden, så sammenligningen sier lite
      const a = Math.max(m.enter, best.enter), b = Math.min(m.leave, best.leave);
      const dvs = []; for (let t = a; t <= b; t += 10e3) { const p = at(m.p.points, t), q = at(best.p.points, t); if (p && q) dvs.push(Math.abs(p.alt - q.alt)); }
      m.vsBestDv = median(dvs);
      if (b - a < 60e3 || m.vsBestDv == null || m.vsBestDv > 2 * NEAR_V) continue;
      m.vsBest = { mine: rateIn(m, a, b), theirs: rateIn(best, a, b), sec: (b - a) / 1000 };
      // Avstand fra sirkelen din til sirkelen der den beste steg, på samme tid (høyst 45 s fra hverandre)
      const ds = m.cs.map((c) => { const o = best.cs.reduce((x, d) => (Math.abs(d.t - c.t) < Math.abs((x?.t ?? Infinity) - c.t) ? d : x), null); return o && Math.abs(o.t - c.t) < 45e3 ? dist(c, o) : null; }).filter((d) => d != null);
      m.coreD = ds.length >= 2 ? median(ds) : null;
    }
    // Gikk ut mens andre fortsatt steg: de som ble igjen, steg minst 100 m og 0,8 m/s etter at du gikk
    for (const m of members) {
      let miss = null;
      for (const o of members) {
        if (o === m || o.leave < m.leave + 60e3) continue;
        const q = at(o.p.points, m.leave); if (!q) continue;
        // Den som ble igjen, må ha kommet minst 100 m over der du gikk ut, og fortsatt stiget godt etter at du gikk
        const g = o.leaveAlt - m.leaveAlt, s = (o.leave - m.leave) / 1000, rate = (o.leaveAlt - q.alt) / s;
        if (g >= 100 && rate >= 0.8 && (!miss || g > miss.gain)) miss = { name: o.name, gain: g, rate, sec: s };
      }
      m.missed = miss;
      if (miss && zones && airspace) m.ceiling = airspace.exitsAtCeiling(zones, [{ lat: at(m.p.points, m.leave).lat, lon: at(m.p.points, m.leave).lon, endAlt: m.leaveAlt }])[0] || null;
    }
    const lat = members.reduce((s, m) => s + m.lastTh.lat, 0) / members.length, lon = members.reduce((s, m) => s + m.lastTh.lon, 0) / members.length;
    return {
      t0, t1, lat, lon, lo: Math.min(...members.map((m) => m.enterAlt)), hi: Math.max(...members.map((m) => m.top)),
      members, first, firstSure, dir: fs, majDir, switchAt, best, conf, far,
      coarse: members.filter((m) => !m.p.dirOk),
    };
  }

  // Ett til tre råd per pilot: først det som gjelder sikkerheten (retningen), så stigningen og utgangen, så noe som gikk bra
  function adviceFor(ps, clusters, tz) {
    const out = new Map(ps.map((p) => [p.id, []]));
    const add = (m, x) => out.get(m.id).push(x);
    clusters.forEach((c, ci) => {
      const when = clock(c.t0, tz);
      for (const m of c.members) {
        const k = c.conf.get(m.pi), others = c.members.length - 1;
        const spot = (t) => ({ cluster: ci, t, id: m.id });
        if (k.maj >= 12) {
          const n = k.maxOpp;
          add(m, { prio: 1, tone: 'warn', title: `Svingte mot ${DIR[-c.majDir] || 'motsatt vei'} mens ${n} andre svingte mot ${DIR[c.majDir]}`,
            text: `I termikken kl. ${when} svingte du motsatt vei av flertallet i ${secs(k.maj)}, så nær som ${n0(k.minD === Infinity ? null : k.minD)} m. Regelen er å følge retningen til dem som allerede er i bobla.`, ...spot(k.majT) });
        } else if (k.sec >= 12) {
          const names = [...k.with.entries()].sort((a, b) => b[1] - a[1]).map(([nm]) => nm);
          add(m, { prio: 2, tone: 'warn', title: `Svingte motsatt av ${list(names.slice(0, 2))}, som var i bobla først`,
            text: `Kl. ${clock(k.firstT, tz)} i ${secs(k.sec)}, så nær som ${n0(k.minD)} m og ${n0(median(k.dv))} m høydeforskjell. Følg retningen til den som var der først.`, ...spot(k.firstT) });
        }
        if (m === c.first && c.firstSure && others) {
          const opp = c.members.filter((o) => o !== m && c.conf.get(o.pi).with.has(m.name));
          if (opp.length) add(m, { prio: 3, tone: 'info', title: `Du var først i termikken kl. ${when}, og ${list(opp.map((o) => o.name))} valgte motsatt vei`,
            text: 'Retningen din var riktig å følge. Det kan være verdt å ta opp hvordan dere så hverandre.', ...spot(m.enter) });
        }
        const vb = m.vsBest;
        if (vb && vb.mine != null && vb.theirs != null && vb.theirs - vb.mine >= 0.4 && vb.mine < 0.8 * vb.theirs) {
          const b = c.best;
          let why = `Se i 3D hva ${b.name} gjorde annerledes.`, title = `${b.name} steg ${n1(vb.theirs - vb.mine)} m/s bedre i samme termikk`;
          if (m.radius && b.radius && m.radius - b.radius >= 15) { title = 'Prøv tettere sving'; why = `Du svingte med radius rundt ${n0(m.radius)} m, ${b.name} rundt ${n0(b.radius)} m og steg ${n1(vb.theirs)} m/s mot dine ${n1(vb.mine)} m/s samtidig.`; }
          else if (m.coreD != null && m.coreD >= 80) { title = 'Flytt sirkelen mot kjernen'; why = `Sirkelen din lå i snitt ${n0(m.coreD)} m fra der ${b.name} steg ${n1(vb.theirs)} m/s samtidig. Du steg ${n1(vb.mine)} m/s.`; }
          else why = `I de samme ${secs(vb.sec)} steg ${b.name} ${n1(vb.theirs)} m/s og du ${n1(vb.mine)} m/s, med omtrent samme sving og plass. ${why}`;
          add(m, { prio: 4, tone: 'warn', title, text: why, ...spot(Math.max(m.enter, b.enter)) });
        }
        if (m.missed) {
          const air = m.ceiling ? ` Du var like under ${m.ceiling.name} (fra ${n0(m.ceiling.ceiling)} moh), så luftrommet kan være grunnen.` : '';
          add(m, { prio: 5, tone: 'warn', title: 'Gikk ut mens det fortsatt steg', text: `Kl. ${clock(m.leave, tz)} gikk du ut på ${n0(m.leaveAlt)} m. ${m.missed.name} ble igjen, steg ${n1(m.missed.rate)} m/s og kom ${n0(m.missed.gain)} m høyere enn der du gikk ut. Noen ganger er det riktig å gå videre, så dette viser bare hva det kan ha kostet.${air}`, ...spot(m.leave) });
        }
        if (m === c.best && others) add(m, { prio: 7, tone: 'good', title: `Steg best i termikken kl. ${when}`, text: `${n1(m.avg)} m/s${m.radius ? `, radius rundt ${n0(m.radius)} m` : ''}. Bra å vise de andre i 3D.`, ...spot(m.enter) });
      }
    });
    // Fant flest termikker først
    for (const p of ps) {
      const firsts = clusters.filter((c) => c.firstSure && c.first.id === p.id);
      if (firsts.length) out.get(p.id).push({ prio: 6, tone: 'good', title: `Fant ${firsts.length === 1 ? 'en felles termikk' : firsts.length + ' av de felles termikkene'} først`, text: 'De andre kom til termikken etter deg.', cluster: clusters.indexOf(firsts[0]), t: firsts[0].t0, id: p.id });
    }
    // Høyst to ting å jobbe med og én ting som gikk bra, per pilot. Like råd fra flere termikker slås sammen.
    for (const [id, l] of out) {
      const seen = new Set(), uniq = [];
      for (const x of l.sort((a, b) => a.prio - b.prio || a.t - b.t)) { const k = x.prio + (x.prio > 2 ? x.title : ''); if (seen.has(k)) { uniq.find((u) => u.prio === x.prio && (x.prio <= 2 || u.title === x.title)).more = true; continue; } seen.add(k); uniq.push(x); }
      const bad = uniq.filter((x) => x.tone !== 'good').slice(0, 2), good = uniq.filter((x) => x.tone === 'good').slice(0, 3 - bad.length >= 1 ? 1 : 0);
      out.set(id, [...bad, ...good].slice(0, 3));
    }
    return out;
  }

  /**
   * Hele gjennomgangen. opts: { zones, airspace (Airspace fra js/airspace.js), tz (tidssone for klokkeslett) }.
   * Gir { pilots, clusters, steps, advice: Map(id → råd) }. Hvert steg har t (hopp dit), t1, lat, lon og alt (vis der),
   * title, lines (tekst) og kind: start, termikk, glid eller landing.
   */
  function build(pilots, opts = {}) {
    const tz = opts.tz;
    const ps = pilots.filter((p) => p.points && p.points.length > 10).map(prep);
    if (ps.length < 2) return { pilots: ps, clusters: [], steps: [], advice: new Map() };
    const clusters = findClusters(ps).map((evs) => describe(ps, evs, opts.zones, opts.airspace)).sort((a, b) => a.t0 - b.t0);
    const steps = [];
    // Start
    const tos = [...ps].sort((a, b) => a.takeoff.t - b.takeoff.t);
    steps.push({ kind: 'start', t: tos[0].takeoff.t, t1: tos[tos.length - 1].takeoff.t, lat: tos[0].takeoff.lat, lon: tos[0].takeoff.lon, alt: tos[0].takeoff.alt,
      title: `Start: ${ps.length} piloter, ${clock(tos[0].takeoff.t, tz)}–${clock(tos[tos.length - 1].takeoff.t, tz)}`,
      lines: [`Rekkefølge: ${tos.map((p) => `${p.name} ${clock(p.takeoff.t, tz)}`).join(', ')}.`] });
    clusters.forEach((c, ci) => {
      // Glid fra forrige felles termikk til denne, for dem som var i begge
      const prev = clusters[ci - 1];
      if (prev) {
        const both = c.members.map((m) => ({ m, o: prev.members.find((x) => x.id === m.id) })).filter((x) => x.o && x.m.enter - x.o.leave >= 60e3);
        if (both.length >= 2) {
          const rows = both.map(({ m, o }) => {
            const a = at(m.p.points, o.leave), b = at(m.p.points, m.enter), loss = a.alt - b.alt, d = dist(a, b);
            return { name: m.name, left: o.leave, sec: (m.enter - o.leave) / 1000, loss, ratio: loss > 10 ? d / loss : null, d };
          }).sort((x, y) => x.left - y.left);
          const fast = rows.reduce((x, r) => (r.sec < x.sec ? r : x), rows[0]);
          steps.push({ kind: 'glid', t: rows[0].left, t1: c.t0, lat: (prev.lat + c.lat) / 2, lon: (prev.lon + c.lon) / 2, alt: (prev.hi + c.lo) / 2,
            title: `Glid til neste termikk, ${n1(median(rows.map((r) => r.d)) / 1000)} km`,
            lines: [`${rows.map((r) => `${r.name} gikk ${clock(r.left, tz)}, brukte ${secs(r.sec)}${r.ratio ? `, glidetall ${n0(r.ratio)}` : ''}${r.loss > 0 ? `, tapte ${n0(r.loss)} m` : ''}`).join('. ')}.`,
              rows.length >= 2 ? `${fast.name} var raskest fram.` : ''].filter(Boolean) });
        }
      }
      const m0 = c.first, lines = [];
      const names = c.members.map((m) => m.name);
      lines.push(c.firstSure ? `${m0.name} kom først kl. ${clock(m0.enter, tz)} og svingte mot ${DIR[c.dir] || '?'}. ${list(c.members.slice(1).map((m) => `${m.name} ${secs((m.enter - m0.enter) / 1000)} etter`))}.`
        : `${list(c.members.filter((m) => m.enter - m0.enter <= Math.max(20, 2 * m.p.dt) * 1000).map((m) => m.name))} kom omtrent samtidig, så det kan ikke sies hvem som var først. Bobla svingte mest mot ${DIR[c.majDir] || '?'}.`);
      const opp = c.members.filter((m) => c.conf.get(m.pi).sec >= 12);
      for (const m of opp) {
        const k = c.conf.get(m.pi);
        lines.push(k.maj >= 12 ? `⚠ ${m.name} svingte mot ${DIR[-c.majDir]} mens ${k.maxOpp} andre svingte mot ${DIR[c.majDir]}, i ${secs(k.maj)}, så nær som ${n0(k.minD)} m.`
          : `⚠ ${m.name} svingte motsatt av ${list([...k.with.keys()])} i ${secs(k.sec)} fra kl. ${clock(k.firstT, tz)}, så nær som ${n0(k.minD)} m.`);
      }
      for (const [k, s] of c.far) if (s >= 20) lines.push(`${k.split('|').join(' og ')} svingte hver sin vei, men med over ${NEAR_V} m høydeforskjell, så det betyr mindre.`);
      if (c.switchAt) lines.push(`Flertallet byttet fra ${DIR[c.switchAt.from]} til ${DIR[c.switchAt.to]} kl. ${clock(c.switchAt.t, tz)}.`);
      c.members.filter((m) => m.switched && m.p.dirOk).forEach((m) => lines.push(`${m.name} byttet retning underveis.`));
      if (c.best) lines.push(`${c.best.name} steg best: ${n1(c.best.avg)} m/s${c.best.radius ? `, radius rundt ${n0(c.best.radius)} m` : ''}${c.best.turnSec ? `, ${n0(c.best.turnSec)} s per sving` : ''}.`);
      if (c.coarse.length) lines.push(`${list(c.coarse.map((m) => m.name))} har et punkt bare hvert ${n0(Math.max(...c.coarse.map((m) => m.p.dt)))}. sekund, så svingretningen ${c.coarse.length === 1 ? 'deres' : 'til dem'} kan ikke avgjøres${c.coarse.some((m) => m.p.dirMaybe) ? ' sikkert' : ''}.`);
      steps.push({ kind: 'termikk', cluster: ci, t: c.t0, t1: c.t1, lat: c.lat, lon: c.lon, alt: (c.lo + c.hi) / 2, lo: c.lo, hi: c.hi,
        title: `Felles termikk ${ci + 1}: ${clock(c.t0, tz)}, ${c.members.length} piloter, ${n0(c.lo)}–${n0(c.hi)} m`, warn: opp.length > 0,
        names, lines, rows: c.members.map((m) => ({ id: m.id, name: m.name, enter: m.enter, leave: m.leave, enterAlt: m.enterAlt, top: m.top, avg: m.avg,
          dir: m.p.dirOk ? DIR[m.dir] || '–' : m.p.dirMaybe ? `${DIR[m.dir] || '–'}?` : '?', radius: m.radius, opposite: c.conf.get(m.pi).sec >= 12 })) });
    });
    // Landing
    const lds = [...ps].sort((a, b) => a.landing.t - b.landing.t), lastL = lds[lds.length - 1];
    steps.push({ kind: 'landing', t: lds[0].landing.t, t1: lastL.landing.t, lat: lastL.landing.lat, lon: lastL.landing.lon, alt: lastL.landing.alt,
      title: `Landing: ${clock(lds[0].landing.t, tz)}–${clock(lastL.landing.t, tz)}`,
      lines: [`${lds.map((p) => `${p.name} ${clock(p.landing.t, tz)} (${secs((p.landing.t - p.takeoff.t) / 1000)})`).join(', ')}.`] });
    const advice = adviceFor(ps, clusters, tz);
    return { pilots: ps, clusters, steps, advice };
  }

  // Steget som gjelder ved tiden t under avspilling: termikken man er i, ellers det siste steget som har begynt
  function stepAt(steps, t) {
    let k = -1;
    for (let i = 0; i < steps.length; i++) if (steps[i].t <= t) k = i;
    const inside = steps.findIndex((s) => s.kind === 'termikk' && t >= s.t && t <= s.t1);
    return inside >= 0 ? inside : k;
  }

  root.GroupDebrief = { build, stepAt, prep, centers, DT_OK, DT_MAX, NEAR_H, NEAR_V };
})(typeof window !== 'undefined' ? window : globalThis);
