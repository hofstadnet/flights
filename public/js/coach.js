// Råd fra sporene over en periode (siden «Utvikling»). Bygger på tallene som lagres per tur (stats fra analysis.js):
// termikker, stig, svingretning, termikker som ble forlatt mens det fortsatt steg, glidetall og distanse.
// Reglene er enkle tommelfingerregler. De sier hva sporene viser, ikke hva en instruktør ville sagt.
(function (root) {
  'use strict';
  const fmt = (v, d = 1) => (v == null || !Number.isFinite(v) ? '–' : v.toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (v) => fmt(v * 100, 0) + ' %';
  const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
  const sum = (a, fn) => a.reduce((s, x) => s + (fn(x) || 0), 0);
  const DAY = 864e5;
  const THERMAL_CATS = ['PG', 'HG', 'TANDEM'];

  /** Tall for en liste med turer. ld(f) gir produsentens glidetall for vingen på turen, eller null. */
  function summarize(list, ld = () => null) {
    const tracked = list.filter((f) => f.stats && f.stats.v != null);
    const th = tracked.filter((f) => THERMAL_CATS.includes(f.category || 'PG') && f.stats.thermals > 0);
    const side = (k) => {
      const l = th.map((f) => f.stats[k]).filter((x) => x && x.n > 0);
      const n = sum(l, (x) => x.n);
      return { n, avg: n ? sum(l, (x) => x.avg * x.n) / n : null };
    };
    const thermalSec = sum(th, (f) => f.stats.thermalSec), thermalGain = sum(th, (f) => f.stats.thermalGain);
    const air = tracked.map((f) => f.stats.glide?.air).filter((v) => v > 1 && v < 20);
    const airPct = tracked.map((f) => { const l = ld(f), a = f.stats.glide?.air; return l && a > 1 && a < 20 ? a / l : null; }).filter((v) => v != null);
    const dur = sum(tracked, (f) => f.duration);
    const days = [...new Set(list.map((f) => f.date))].sort();
    let gap = 0, gapFrom = null;
    for (let i = 1; i < days.length; i++) {
      const m = +days[i].slice(5, 7);
      const d = (Date.parse(days[i]) - Date.parse(days[i - 1])) / DAY;
      if (m >= 4 && m <= 9 && d > gap) { gap = d; gapFrom = days[i - 1]; }
    }
    return {
      flights: list.length, tracked: tracked.length, thermalFlights: th.length, days: days.length, last: days[days.length - 1] || null,
      sec: sum(list, (f) => f.duration),
      thermals: sum(th, (f) => f.stats.thermals), earlyExits: sum(th, (f) => f.stats.earlyExits),
      climb: thermalSec > 0 ? thermalGain / thermalSec : null,
      peak60: median(th.map((f) => f.stats.maxClimb60)),
      left: side('left'), right: side('right'),
      circling: dur > 0 ? sum(tracked, (f) => (f.stats.circlingShare || 0) * (f.duration || 0)) / dur : null,
      aboveTakeoff: median(th.map((f) => f.stats.maxAboveTakeoff)),
      glideAir: median(air), glidePct: airPct.length >= 5 ? median(airPct) : null, glideN: airPct.length,
      xcKm: sum(list, (f) => f.stats?.score?.km), bestKm: Math.max(0, ...list.map((f) => f.stats?.score?.km || 0)),
      xcFlights: list.filter((f) => (f.stats?.score?.km || 0) >= 10).length,
      noLift: tracked.filter((f) => !(f.stats.thermals > 0) && (f.stats.maxAboveTakeoff || 0) < 30).length,
      seasonGap: gap, seasonGapFrom: gapFrom,
    };
  }

  /** Funnene for en periode, sterkest først. Hvert funn har tone (good, warn, info), tittel, hva sporene viser og et råd. */
  function findings(s, list, now = Date.now()) {
    const out = [];
    const th = list.filter((f) => f.stats && THERMAL_CATS.includes(f.category || 'PG') && f.stats.thermals > 0);
    const top = (fn, n = 3) => [...list].filter((f) => fn(f) > 0).sort((a, b) => fn(b) - fn(a)).slice(0, n).map((f) => f.id);

    if (s.thermals >= 20) {
      const r = s.earlyExits / s.thermals;
      if (r >= 0.2) out.push({ tone: 'warn', w: r, title: 'Du forlater termikker mens det fortsatt stiger',
        text: `I ${s.earlyExits} av ${s.thermals} termikker (${pct(r)}) steg det fortsatt minst 80 % av det beste i termikken da du gikk ut.`,
        tip: 'Bli et par svinger til når variometeret fortsatt piper jevnt, særlig lavt og tidlig på turen. Gå videre når stigen faller tydelig, eller når du har nådd en høyde du har bestemt deg for.',
        refs: top((f) => f.stats?.earlyExits) });
      else if (r <= 0.08) out.push({ tone: 'good', w: 0.1, title: 'Du utnytter termikkene', text: `Bare ${pct(r)} av ${s.thermals} termikker forlot du mens det fortsatt steg godt.`, tip: '' });
      else out.push({ tone: 'info', w: r, title: 'Noen termikker forlates mens det fortsatt stiger',
        text: `${s.earlyExits} av ${s.thermals} termikker (${pct(r)}) forlot du mens det steg minst 80 % av det beste i termikken.`,
        tip: 'Se på eksempelturene: var det riktig å gå videre, eller kunne du tatt et par svinger til? Lavt over terrenget lønner det seg nesten alltid å bli.',
        refs: top((f) => f.stats?.earlyExits) });
    }

    const nSide = s.left.n + s.right.n;
    if (nSide >= 15) {
      const main = s.left.n >= s.right.n ? 'venstre' : 'høyre', share = Math.max(s.left.n, s.right.n) / nSide;
      const weak = s.left.avg != null && s.right.avg != null && Math.min(s.left.n, s.right.n) >= 5 ? (s.left.avg < s.right.avg ? 'venstre' : 'høyre') : null;
      const diff = weak ? Math.abs(s.left.avg - s.right.avg) : 0;
      if (share >= 0.75) out.push({ tone: 'info', w: share - 0.5, title: `Du svinger nesten bare ${main}`,
        text: `${pct(share)} av ${nSide} termikker sirklet du ${main}.${weak && diff >= 0.2 ? ` Til ${weak} stiger du ${fmt(diff)} m/s dårligere.` : ''}`,
        tip: 'Øv bevisst på den andre retningen i rolige termikker. Da sentrerer du lettere når termikken krever det, og når andre allerede sirkler den veien.' });
      else if (!weak || diff < 0.15) out.push({ tone: 'good', w: 0.1, title: 'Du sirkler like godt begge veier',
        text: `Venstre ${s.left.n} termikker (${fmt(s.left.avg)} m/s), høyre ${s.right.n} (${fmt(s.right.avg)} m/s).`, tip: '' });
      if (share < 0.75 && weak && diff >= 0.3) out.push({ tone: 'warn', w: diff, title: `Du stiger dårligere når du svinger ${weak}`,
        text: `Venstre ${fmt(s.left.avg)} m/s (${s.left.n} termikker), høyre ${fmt(s.right.avg)} m/s (${s.right.n}).`,
        tip: `Se etter forskjellen i bank og fart: mange holder slakkere sirkler til den siden de liker minst. Prøv litt mer vekt og brems til ${weak}.` });
    }

    if (s.thermalFlights >= 5 && s.climb != null && s.peak60 != null && s.peak60 > 0.8) {
      const r = s.climb / s.peak60;
      if (r < 0.5) out.push({ tone: 'warn', w: 0.5 - r + 0.2, title: 'Du finner gode kjerner, men holder dem ikke',
        text: `Beste minutt på turene gir median ${fmt(s.peak60)} m/s, men snittet i termikkene er ${fmt(s.climb)} m/s (${pct(r)}).`,
        tip: 'Når stigen øker i en del av sirkelen, flat ut 2–3 sekunder dit og stram inn igjen. Prøv brattere sirkler i smale termikker.' });
      else if (r >= 0.65) out.push({ tone: 'good', w: 0.1, title: 'Du sentrerer godt', text: `Snittet i termikkene er ${pct(r)} av det beste minuttet (${fmt(s.climb)} av ${fmt(s.peak60)} m/s).`, tip: '' });
      else out.push({ tone: 'info', w: 0.65 - r, title: 'Sentreringen kan bli bedre',
        text: `Snittet i termikkene er ${fmt(s.climb)} m/s, ${pct(r)} av det beste minuttet på turene (median ${fmt(s.peak60)} m/s).`,
        tip: 'Kjenn etter hvor i sirkelen det løfter mest, og flytt sirkelen dit: flat ut et par sekunder mot det sterkeste, og stram inn igjen.' });
    }

    if (s.thermalFlights >= 5 && s.aboveTakeoff != null && s.aboveTakeoff < 300) out.push({ tone: 'info', w: 0.3, title: 'Du kommer sjelden høyt over start',
      text: `På turene med termikk er median høyeste punkt ${fmt(s.aboveTakeoff, 0)} m over start.`,
      tip: 'Ta termikkene helt opp til de dør, eller til skybasen, før du går videre. Høyde gir valg, og gjør det tryggere å fly fra fjellet.' });

    if (s.glidePct == null && s.glideN < 5 && s.tracked >= 10) out.push({ tone: 'info', w: 0.05, title: 'Legg inn glidetallet til vingen',
      text: 'Glidet ditt gjennom lufta kan sammenlignes med det produsenten oppgir, men vingen mangler glidetallet.',
      tip: 'Legg det inn under Utstyr › Endre, så får du råd om glidet også.' });
    if (s.glidePct != null) {
      if (s.glidePct < 0.85) out.push({ tone: 'warn', w: 0.85 - s.glidePct + 0.2, title: 'Du glir dårligere enn vingen kan',
        text: `Glidetallet gjennom lufta er ${pct(s.glidePct)} av det produsenten oppgir (median over ${s.glideN} turer).`,
        tip: 'Fly roligere mellom termikkene: lite styring, speedbar i motvind og synk, og linjer langs fjellrygger og under skyer.' });
      else if (s.glidePct >= 0.95) out.push({ tone: 'good', w: 0.1, title: 'Du får ut glidet i vingen', text: `Glidetallet gjennom lufta er ${pct(s.glidePct)} av det produsenten oppgir.`, tip: '' });
    }

    if (s.thermalFlights >= 10 && s.circling != null && s.circling >= 0.35 && s.bestKm < 15) out.push({ tone: 'info', w: 0.35, title: 'Du sirkler mye, men flyr lite distanse',
      text: `${pct(s.circling)} av flytiden går til sirkling, og lengste tur er ${fmt(s.bestKm)} km.`,
      tip: 'Sett deg et lite mål, et fjell eller en dal 5 km unna, på en dag med høy skybase, og fly dit med en landingsplass innen glidedistanse hele veien.' });

    if (s.tracked >= 10 && s.noLift / s.tracked >= 0.6) out.push({ tone: 'info', w: 0.25, title: 'De fleste turene er glid ned',
      text: `${s.noLift} av ${s.tracked} turer med spor har ingen termikk og kom ikke over starthøyden.`,
      tip: 'Fly midt på dagen på dager med sol og svak vind, og bruk de første minuttene langs terrenget til å lete etter løft før du går ut mot landing.' });

    if (s.seasonGap >= 30) out.push({ tone: 'info', w: 0.15, title: 'Lang pause midt i sesongen',
      text: `${fmt(s.seasonGap, 0)} dager uten turer fra ${s.seasonGapFrom}.`,
      tip: 'Korte turer ofte holder deg skarp. Bakketrening med vingen og topplandinger teller også.' });
    if (s.last && (now - Date.parse(s.last)) / DAY > 60) out.push({ tone: 'info', w: 0.12, title: 'Lenge siden sist',
      text: `Siste tur var ${fmt((now - Date.parse(s.last)) / DAY, 0)} dager siden.`,
      tip: 'Start rolig neste gang: en kjent start, rolige forhold og litt bakketrening først.' });

    if (s.xcFlights >= 5) out.push({ tone: 'good', w: 0.1, title: `${s.xcFlights} turer over 10 km`, text: `Lengste tur er ${fmt(s.bestKm)} km, og ${fmt(s.xcKm, 0)} km totalt.`, tip: '' });
    if (s.thermalFlights >= 5 && s.aboveTakeoff != null && s.aboveTakeoff >= 600) out.push({ tone: 'good', w: 0.1, title: 'Du tar termikkene høyt', text: `Median høyeste punkt er ${fmt(s.aboveTakeoff, 0)} m over start på turene med termikk.`, tip: '' });
    return out.sort((a, b) => (a.tone === 'good') - (b.tone === 'good') || b.w - a.w);
  }

  /** Rapport for en periode, med forrige periode av samme lengde til sammenligning. */
  function report(all, { from, to, ld, now = Date.now() } = {}) {
    const inP = (f, a, b) => (!a || f.date >= a) && (!b || f.date <= b);
    const list = all.filter((f) => inP(f, from, to));
    let prev = null;
    if (from && to) {
      const len = Date.parse(to) - Date.parse(from) + DAY;
      const pTo = new Date(Date.parse(from) - DAY).toISOString().slice(0, 10), pFrom = new Date(Date.parse(from) - len).toISOString().slice(0, 10);
      prev = summarize(all.filter((f) => inP(f, pFrom, pTo)), ld);
      prev.from = pFrom; prev.to = pTo;
    }
    const s = summarize(list, ld);
    return { s, prev, findings: findings(s, list, now) };
  }

  root.Coach = { summarize, findings, report, fmt };
})(typeof window !== 'undefined' ? window : globalThis);
