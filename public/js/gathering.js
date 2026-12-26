// Samlinger: debrief for flere dager og piloter, for eksempel en camp eller en tur med klubben. En samling er et navn og
// noen dager, lagret i innstillingene til brukeren (prefs.gatherings), så bare brukeren selv ser den. Tallene regnes ut i
// nettleseren fra sporene brukeren allerede kan se, og lagres ikke. Egen fil, så den kan testes uten resten av appen
// (tests/unit/gathering.test.mjs).
(function (root) {
  'use strict';

  const MAX_DAYS = 31, MAX_NAME = 80, MAX_NOTES = 4000, MAX_GATHERINGS = 100;
  const ISO = /^\d{4}-\d\d-\d\d$/;
  const dayNo = (d) => Date.parse(d + 'T00:00:00Z') / 864e5;
  const isDay = (d) => typeof d === 'string' && ISO.test(d) && Number.isFinite(dayNo(d)) && new Date(dayNo(d) * 864e5).toISOString().slice(0, 10) === d;

  // En samling slik den lagres, eller null når den ikke kan brukes. Datoene byttes om når de står feil vei.
  function clean(g) {
    if (!g || typeof g !== 'object') return null;
    const id = String(g.id || '');
    const name = String(g.name || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
    let from = g.from, to = g.to || g.from;
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !name || !isDay(from) || !isDay(to)) return null;
    if (to < from) [from, to] = [to, from];
    if (dayNo(to) - dayNo(from) + 1 > MAX_DAYS) return null;
    const notes = String(g.notes || '').slice(0, MAX_NOTES);
    return { id, name, from, to, ...(notes.trim() ? { notes } : {}), ...(Number.isFinite(+g.createdAt) ? { createdAt: +g.createdAt } : {}) };
  }
  // Samlingene i innstillingene, nyeste først
  const list = (prefs) => (Array.isArray(prefs?.gatherings) ? prefs.gatherings : []).map(clean).filter(Boolean)
    .sort((a, b) => (b.from.localeCompare(a.from)) || a.name.localeCompare(b.name, 'nb'));
  const days = (g) => dayNo(g.to) - dayNo(g.from) + 1;
  // Dagene i samlingen som har turer (av dagene i kalenderen)
  const daysWith = (g, all) => all.filter((d) => d >= g.from && d <= g.to);

  const dist = (a, b) => {
    const R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  };
  const median = (l) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  // Turene i samlingen er sammendrag: { id, date, name, me, club, lat, lon (avgangen), sec, xcKm, maxAlt, glide,
  //   thermals: [{ lat, lon, avg, gain, duration, top }] }.
  // Områder: turer som tok av innen 40 km fra hverandre, som i dagsvisningen, men over alle dagene. Største først.
  function areas(flights, km = 40) {
    const out = [];
    for (const x of [...flights].sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0) || a.date.localeCompare(b.date))) {
      let a = out.find((o) => dist(o.at, x) < km * 1000);
      if (!a) { a = { id: `${x.lat.toFixed(2)}_${x.lon.toFixed(2)}`, at: { lat: x.lat, lon: x.lon }, list: [] }; out.push(a); }
      a.list.push(x);
    }
    return out.sort((a, b) => b.list.length - a.list.length);
  }

  // Samme tur logget to ganger av samme pilot (avgang og landing innen ett minutt, t0 og t1 i ms) telles én gang, som i
  // dagsvisningen
  const pilotKey = (x) => (x.me ? '\u0000me' : String(x.name || '').trim().toLowerCase());
  function dedupe(flights) {
    const out = [];
    for (const x of flights) {
      if (x.t0 != null && out.some((o) => pilotKey(o) === pilotKey(x) && o.t0 != null && Math.abs(o.t0 - x.t0) <= 60000 && Math.abs(o.t1 - x.t1) <= 60000)) continue;
      out.push(x);
    }
    return out;
  }

  // Sum for en gruppe turer: flytid, lengste XC, høyest, arbeidsstigning (høydegevinst i termikk delt på tiden i termikk),
  // andel av tiden i termikk, glidetall (medianen av turene) og beste termikk (høyest snitt med minst 150 m gevinst)
  function sum(l) {
    const th = l.flatMap((x) => x.thermals || []);
    const thSec = th.reduce((s, t) => s + (t.duration || 0), 0), sec = l.reduce((s, x) => s + (x.sec || 0), 0);
    const best = th.filter((t) => t.gain >= 150).reduce((b, t) => (!b || t.avg > b.avg ? t : b), null);
    return {
      flights: l.length, sec, xcKm: Math.max(0, ...l.map((x) => x.xcKm || 0)), maxAlt: Math.max(0, ...l.map((x) => x.maxAlt || 0)),
      climb: thSec ? th.reduce((s, t) => s + t.gain, 0) / thSec : null, thermalShare: sec && th.length ? thSec / sec : null,
      glide: median(l.map((x) => x.glide).filter((g) => g > 0)), best: best ? best.avg : null, thermals: th.length,
    };
  }
  // Én rad per pilot. Samme navn er samme pilot, uansett om turen er din, delt med deg eller hentet fra klubben.
  function pilots(flights) {
    const by = new Map();
    for (const x of flights) {
      const k = pilotKey(x);
      if (!by.has(k)) by.set(k, { name: x.name, me: !!x.me, club: x.club || '', list: [] });
      const p = by.get(k); p.list.push(x); if (!p.club && x.club) p.club = x.club;
    }
    return [...by.values()].map((p) => ({ name: p.name, me: p.me, club: p.club, days: new Set(p.list.map((x) => x.date)).size, ...sum(p.list) }))
      .sort((a, b) => b.sec - a.sec || a.name.localeCompare(b.name, 'nb'));
  }
  // Én rad per dag, med antall piloter
  function perDay(flights) {
    const by = new Map();
    for (const x of flights) { if (!by.has(x.date)) by.set(x.date, []); by.get(x.date).push(x); }
    return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, l]) => ({ date, pilots: new Set(l.map(pilotKey)).size, ...sum(l) }));
  }
  // All termikken, med hvem og når, til kartet
  const thermals = (flights) => flights.flatMap((x) => (x.thermals || []).map((t) => ({ ...t, name: x.name, me: !!x.me, date: x.date, id: x.id })));

  root.Gathering = { clean, list, days, daysWith, dedupe, areas, pilots, perDay, sum, thermals, MAX_DAYS, MAX_NAME, MAX_NOTES, MAX_GATHERINGS };
})(typeof window !== 'undefined' ? window : globalThis);
