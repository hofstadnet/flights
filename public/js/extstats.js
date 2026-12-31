// Analyse av klubbsporene i nettleseren (beslutning 0014). Sporene hentes 20 om gangen, analyseres med den samme koden
// som egne turer (parsers.js og analysis.js), og et kort sammendrag lagres på serveren med versjon (src/extstats.js).
// Når analysen eller sammendraget endres, økes V, og alle sporene analyseres på nytt neste gang.
// Bare tall og posisjoner lagres: avgang, landing, høyder, stig, termikk, XC-poeng og vind. Ingen navn eller fritekst.
(function () {
  'use strict';
  // 2: farten gjennom lufta per glid (ga), til anslaget av trimfart og fart med speed per vinge
  // 3: lengden på hver type rute i xc.all (fri, flat trekant, FAI-trekant, firkant), til rekordene per startsted
  const V = 3, BATCH = 20, TODO = 60;
  const fix = (x, d = 0) => (Number.isFinite(x) ? +(+x).toFixed(d) : null);
  const pos = (p) => (p ? [fix(p.lat, 5), fix(p.lon, 5), fix(p.alt)] : null);

  /** Sammendraget av én analyse. */
  function summary(an) {
    const P = an.points || [], i0 = an.takeoffIdx ?? 0, a = P[i0];
    const b = a && P.slice(i0).find((q) => q.t - a.t >= 20000 && Analysis.dist(a, q) > 40);
    const best = an.score?.best;
    const th = an.thermals || [];
    return {
      dur: fix(an.duration),
      to: a ? [...pos(a), b ? fix((Analysis.bearing(a, b) + 360) % 360) : null] : null,
      ld: pos(an.landing),
      maxAlt: fix(an.maxAlt), above: fix(an.maxAboveTakeoff), gain: fix(an.altGain),
      climb: fix(an.maxClimb, 1), sink: fix(an.maxSink, 1), speed: fix(an.maxSpeed, 1),
      km: an.trackLength != null ? fix(an.trackLength / 1000, 2) : null, maxDist: fix(an.maxDistFromTakeoff),
      nTh: th.length, avgClimb: fix(an.avgThermalClimb, 2),
      // Termikk med minst 30 m vinning: [lat, lon, snitt m/s, vinning m, topp m]
      th: th.filter((t) => t.gain >= 30).slice(0, 60).map((t) => [fix(t.lat, 5), fix(t.lon, 5), fix(t.avg, 2), fix(t.gain), fix(t.endAlt)]),
      xc: best ? { type: best.type, km: fix(best.km, 2), p: fix(best.points, 1), leo: fix(an.score.rules?.leonardo?.best?.points, 1),
        all: Object.fromEntries([...(an.score.all || []), ...(an.score.quad ? [an.score.quad] : [])].map((x) => [x.key, fix(x.km, 2)])) } : null,
      wind: an.wind ? { from: fix(an.wind.from), speed: fix(an.wind.speed, 1) } : null,
      time: !!an.hasTime,
      // Glid med fart gjennom lufta: [km/t, sekunder, synk m/s], høyst 60, bare når vinden er målt i termikken
      ga: (an.airGlides || []).slice(0, 60).map((g) => [fix(g.v * 3.6, 1), fix(g.sec), fix(g.sink, 2)]),
    };
  }

  const pause = () => new Promise((r) => { setTimeout(r, 0); });
  let running = null;
  /**
   * Analyserer sporene som mangler analyse med denne versjonen. onProgress(antall) etter hver lagring.
   * stop() sann: stopper etter sporet som er i gang (for eksempel når siden forlates).
   */
  function run({ onProgress, stop = () => false } = {}) {
    if (running) return running;
    running = (async () => {
      let n = 0;
      while (!stop()) {
        const { trips } = await Store.ext.statsTodo(V, TODO);
        if (!trips.length) break;
        const out = [];
        for (let i = 0; i < trips.length && !stop(); i += BATCH) {
          const ids = trips.slice(i, i + BATCH), got = await Store.ext.tracks(ids);
          for (const id of ids) {
            let s = null;
            try { const kml = got.get(id); if (kml) s = summary(Analysis.analyze(Parsers.parse(id + '.kml', kml))); } catch { /* ødelagt spor */ }
            // Et spor som ikke kan analyseres, merkes, så det ikke prøves igjen før neste versjon
            out.push({ id, s: s || { none: 1 } });
            await pause();
          }
        }
        if (!out.length) break;
        const r = await Store.ext.putStats(V, out);
        n += out.length;
        onProgress?.(n);
        if (!r.saved) break; // ingenting ble lagret: ikke gå i ring
      }
      return n;
    })().finally(() => { running = null; });
    return running;
  }

  window.ExtStats = { V, run, summary, count: () => Store.ext.statsCount(V), get running() { return !!running; } };
})();
