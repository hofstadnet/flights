// Været før og under turen (tursiden, src/tripwx.js): timeverdiene fra en værstasjon gjøres om til radene i tabellen
// og en kort oppsummering av vinden ved avgang, timene før og under turen. Egen fil, så den kan testes uten resten av
// appen (tests/unit/tripwx.test.mjs).
(function (root) {
  'use strict';

  const H = 3600e3;
  // Endringer mindre enn dette kalles jevn vind og samme retning
  const WIND_STEP = 1.5, DIR_STEP = 45, GUST_SPREAD = 4;
  const COMPASS = ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'];
  const compass = (d) => COMPASS[Math.round(((d % 360) + 360) % 360 / 45) % 8];
  const dirDiff = (a, b) => ((b - a + 540) % 360) - 180;

  /** Radene med når de er: «før», «avgang», «under», «landing» eller «etter» (timen er fra t til t + 1 time). */
  function rows(st, takeoff, landing) {
    return (st?.hours || []).map((h) => {
      const t = Date.parse(h.t), end = t + H;
      let when = 'under';
      if (end <= takeoff) when = 'før';
      else if (t <= takeoff && takeoff < end) when = 'avgang';
      else if (t > landing) when = 'etter';
      else if (t <= landing && landing < end) when = 'landing';
      return { ...h, ms: t, when };
    });
  }

  /**
   * Oppsummeringen for én stasjon: { at, before, maxW, maxG, trend: 'økte'|'avtok'|'jevn'|null, turned: [fra, til]|null,
   * spread }. at er timen ved avgang, before den tidligste timen (høyst tre timer før). null uten måling ved avgang.
   */
  function summary(st, takeoff, landing) {
    const rs = rows(st, takeoff, landing);
    const at = rs.find((r) => r.when === 'avgang' && r.w != null);
    if (!at) return null;
    const before = rs.find((r) => r.when === 'før' && r.w != null) || null;
    const during = rs.filter((r) => r.when === 'avgang' || r.when === 'under' || r.when === 'landing');
    const ws = during.map((r) => r.w).filter((x) => x != null), gs = during.map((r) => r.g).filter((x) => x != null);
    let trend = null, turned = null;
    if (before) {
      const dw = at.w - before.w;
      trend = dw >= WIND_STEP ? 'økte' : dw <= -WIND_STEP ? 'avtok' : 'jevn';
      // Retningen sier lite i nesten stille luft
      if (at.d != null && before.d != null && Math.max(at.w, before.w) >= 1.5 && Math.abs(dirDiff(before.d, at.d)) >= DIR_STEP && compass(before.d) !== compass(at.d)) turned = [compass(before.d), compass(at.d)];
    }
    return { at, before, maxW: ws.length ? Math.max(...ws) : null, maxG: gs.length ? Math.max(...gs) : null, trend, turned,
      spread: at.g != null && at.g - at.w >= GUST_SPREAD ? Math.round((at.g - at.w) * 10) / 10 : null };
  }

  root.TripWx = { rows, summary, compass, dirDiff };
})(typeof window !== 'undefined' ? window : globalThis);
