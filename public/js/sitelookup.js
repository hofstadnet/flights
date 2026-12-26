// Oppslag av startsteder og stedsnavn for steder som ikke finnes i startstedsregisteret.
// Rekkefølge: steder merket for fri flyging i kartdataene (geo.pois), så navnet i filnavnet, så nærmeste stedsnavn
// (geo.names innenfor området til tjenesten, ellers geo.reverse). Adressene, områdene og navnene på tjenestene står i
// oppsettet for kildene (js/sources.js, docs/kilder.md), ikke her. Mangler en tjeneste i oppsettet, hoppes den over.
(function () {
  'use strict';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const R = 6371000, rad = Math.PI / 180;
  const dist = (a, b) => { const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad), y = (b.lat - a.lat) * rad; return Math.sqrt(x * x + y * y) * R; };
  const Src = () => window.Src;
  const f5 = (v) => (+v).toFixed(5);
  // Er punktet innenfor området til tjenesten (box: [[sør, vest], [nord, øst]])? Uten område gjelder den overalt.
  const inBox = (path, p) => {
    const b = Src().get(path + '.box');
    return !Array.isArray(b) || (p.lat > b[0][0] && p.lat < b[1][0] && p.lon > b[0][1] && p.lon < b[1][1]);
  };

  // Navn med latinske bokstaver foretrekkes (norsk, så engelsk). Beskrivelser brukes ikke som navn.
  const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u;
  function pickName(t) {
    const list = [t['name:nb'], t['name:no'], t.name, t['name:en'], t.int_name, t['name:latin']].filter(Boolean);
    return list.find((n) => LATIN.test(n)) || list[0] || null;
  }

  // Steder for fri flyging i kartdataene, ett samlet kall for alle punktene. Svar: en liste med treff (eller null) i
  // samme rekkefølge.
  async function pois(points, radius = 2500) {
    if (!points.length) return [];
    const api = Src().url('geo.pois');
    if (!api) return points.map(() => null);
    const parts = points.map((p) => `nwr(around:${radius},${f5(p.lat)},${f5(p.lon)})["free_flying:site"~"takeoff|launch|yes"];` +
      `nwr(around:${radius},${f5(p.lat)},${f5(p.lon)})["sport"="free_flying"];`).join('');
    const q = `[out:json][timeout:40];(${parts});out center tags;`;
    let json = null;
    // To forsøk, tidsgrense 25 s per forsøk. Et svar med feil i stedet for treff (for eksempel at serveren har stengt
    // ute adressen) gir ikke noe nytt forsøk.
    let refused = false;
    for (let attempt = 0; attempt < 2 && !json && !refused; attempt++) {
      if (attempt) await sleep(2000);
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 25000);
      try {
        const r = await fetch(api, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
        if (r.ok) { const j = await r.json(); if (Array.isArray(j.elements)) json = j; else refused = true; }
      } catch { /* prøv igjen */ } finally { clearTimeout(tm); }
    }
    const label = Src().label('geo.pois', 'kartdataene');
    if (!json) throw new Error(label + ' svarte ikke');
    const els = json.elements.map((e) => ({
      lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, tags: e.tags || {},
      url: Src().url('geo.pois.link', { type: e.type, id: e.id }),
    })).filter((e) => e.lat != null && pickName(e.tags));
    // Startsteder foretrekkes framfor landinger
    const score = (e) => (/landing/.test(e.tags['free_flying:site'] || '') ? 1 : 0);
    return points.map((p) => {
      const hits = els.map((e) => ({ ...e, d: dist(p, e) })).filter((e) => e.d <= radius).sort((a, b) => score(a) - score(b) || a.d - b.d);
      const h = hits[0];
      return h ? { name: pickName(h.tags), ele: h.tags.ele ? +h.tags.ele : null, lat: h.lat, lon: h.lon, url: h.url, distance: h.d, source: label, kind: 'map' } : null;
    });
  }

  const TERRAIN = /fjell|topp|ås|haug|hei|tind|egg|rygg|nut|kollen|berg|høgd|vidde|li$/i;

  // Stedsnavn nær punktet fra geo.names (bare innenfor området til tjenesten): [{ name, kind, distance, lat, lon }].
  async function placeNames(p, radius = 1500, n = 15) {
    const u = inBox('geo.names', p) && Src().url('geo.names', { lat: f5(p.lat), lon: f5(p.lon), r: radius, n, page: 1 });
    if (!u) return [];
    const j = await (await fetch(u)).json();
    return (j.navn || []).filter((x) => x.stedsnavn && x.stedsnavn[0]).map((x) => ({
      name: x.stedsnavn[0].skrivemåte, kind: x.navneobjekttype || '', distance: x.meterFraPunkt,
      lat: x.representasjonspunkt?.nord, lon: x.representasjonspunkt?.øst,
    }));
  }

  // geo.reverse og geo.search har en grense på ett kall i sekundet (gap i oppsettet, i ms)
  let lastReverse = 0;
  async function politely(u) {
    const wait = (Src().get('geo.reverse.gap') ?? 1100) - (Date.now() - lastReverse); if (wait > 0) await sleep(wait);
    lastReverse = Date.now();
    return (await fetch(u)).json();
  }

  // Nærmeste stedsnavn. Navn på fjell og topper foretrekkes.
  async function placeName(p) {
    try {
      const list = await placeNames(p).catch(() => []);
      const best = list.find((x) => TERRAIN.test(x.kind) || TERRAIN.test(x.name)) || list[0];
      if (best) return { name: best.name, kind: best.kind, distance: best.distance, source: Src().label('geo.names', 'stedsnavn') };
      const u = Src().url('geo.reverse', { lat: f5(p.lat), lon: f5(p.lon), zoom: 14 });
      if (!u) return null;
      const j = await politely(u);
      const a = j.address || {};
      const name = (j.namedetails && pickName(j.namedetails)) || j.name || a.peak || a.hamlet || a.village || a.town || a.city || a.municipality;
      if (name) return { name, kind: j.type, country: a.country_code, source: Src().label('geo.reverse', 'stedsnavn') };
    } catch { /* ingen nettverk: bruk koordinater */ }
    return null;
  }

  // Land, fylke og kommune for et punkt: geo.muni innenfor området, ellers geo.reverse. Null når ingen svarer.
  async function region(p) {
    const mu = inBox('geo.muni', p) && Src().url('geo.muni', { lat: f5(p.lat), lon: f5(p.lon) });
    if (mu) {
      const k = await fetch(mu);
      if (k.ok) { const j = await k.json(); if (j.fylkesnavn) return { country: Src().get('geo.muni.country') || '', county: j.fylkesnavn, muni: j.kommunenavn || '' }; }
    }
    const u = Src().url('geo.reverse', { lat: f5(p.lat), lon: f5(p.lon), zoom: 10 });
    if (!u) return null;
    const a = (await politely(u)).address || {};
    return a.country ? { country: a.country, county: a.state || a.county || a.region || '', muni: a.municipality || a.city || a.town || a.village || a.county || '' } : null;
  }

  // Søk etter et sted med navn (geo.search): { lat, lon } eller null
  async function search(q) {
    const u = Src().url('geo.search', { q: encodeURIComponent(q) });
    if (!u) return null;
    const r = await politely(u);
    return r && r[0] ? { lat: +r[0].lat, lon: +r[0].lon } : null;
  }

  // Startsteder i nærheten fra appkoblingen, med vindretninger (åpne data, via Workeren). Fire oppslag om gangen.
  async function appSites(points, radius = 800) {
    const out = new Array(points.length).fill(null); let i = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (i < points.length) {
        const k = i++, p = points[k];
        try {
          const r = await fetch(`/api/app/takeoffs?lat=${p.lat.toFixed(5)}&lon=${p.lon.toFixed(5)}`, { credentials: 'same-origin' });
          if (!r.ok) continue;
          const s = (await r.json()).sites.filter((x) => dist(p, x) <= radius).sort((a, b) => dist(p, a) - dist(p, b))[0];
          if (s) out[k] = { name: s.name, ele: s.ele, lat: s.lat, lon: s.lon, wind: s.wind, distance: dist(p, s), source: Src().label('app', 'appen'), kind: 'app', appId: s.id };
        } catch { /* neste kilde tar over */ }
      }
    }));
    return out;
  }
  // Terrenghøyde fra koordinatene (geo.elevation), 100 punkter per kall. Null der oppslaget feiler.
  async function elevation(points) {
    const out = new Array(points.length).fill(null);
    for (let i = 0; i < points.length; i += 100) {
      const part = points.slice(i, i + 100);
      const u = Src().url('geo.elevation', { lats: part.map((p) => f5(p.lat)).join(','), lons: part.map((p) => f5(p.lon)).join(',') });
      if (!u) break;
      try {
        const r = await fetch(u);
        if (!r.ok) continue;
        (await r.json()).elevation.forEach((e, k) => { out[i + k] = Number.isFinite(e) ? Math.round(e) : null; });
      } catch { /* høyden står tom */ }
    }
    return out;
  }

  window.SiteLookup = { pois, appSites, placeName, placeNames, region, search, dist, elevation };
})();
