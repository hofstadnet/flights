// Oppslag av startsteder som ikke finnes i flysteder.hpgt.com.
// Rekkefølge: OpenStreetMap (startsteder merket free_flying), så navnet i filnavnet, så nærmeste stedsnavn
// (Kartverket i Norge, Nominatim ellers). I en ekte versjon går oppslagene via Workeren, med hurtigbuffer,
// og Paragliding Earth kan legges til der (den tillater ikke kall direkte fra nettleseren).
(function () {
  'use strict';
  // Overpass hos FOSSGIS i Tyskland. Uten svar brukes stedsnavnet (Kartverket eller Nominatim) i stedet.
  const OVERPASS = 'https://overpass-api.de/api/interpreter';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const R = 6371000, rad = Math.PI / 180;
  const dist = (a, b) => { const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad), y = (b.lat - a.lat) * rad; return Math.sqrt(x * x + y * y) * R; };

  // Navn med latinske bokstaver foretrekkes (norsk, så engelsk). Beskrivelser brukes ikke som navn.
  const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u;
  function pickName(t) {
    const list = [t['name:nb'], t['name:no'], t.name, t['name:en'], t.int_name, t['name:latin']].filter(Boolean);
    return list.find((n) => LATIN.test(n)) || list[0] || null;
  }

  // Ett samlet kall for alle punktene. Svar: en liste med treff (eller null) i samme rekkefølge.
  async function osm(points, radius = 2500) {
    if (!points.length) return [];
    const parts = points.map((p) => `nwr(around:${radius},${p.lat.toFixed(5)},${p.lon.toFixed(5)})["free_flying:site"~"takeoff|launch|yes"];` +
      `nwr(around:${radius},${p.lat.toFixed(5)},${p.lon.toFixed(5)})["sport"="free_flying"];`).join('');
    const q = `[out:json][timeout:40];(${parts});out center tags;`;
    let json = null;
    // To forsøk, tidsgrense 25 s per forsøk. Et svar med feil i stedet for treff (for eksempel at serveren har stengt
    // ute adressen) gir ikke noe nytt forsøk.
    let refused = false;
    for (let attempt = 0; attempt < 2 && !json && !refused; attempt++) {
      if (attempt) await sleep(2000);
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 25000);
      try {
        const r = await fetch(OVERPASS, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
        if (r.ok) { const j = await r.json(); if (Array.isArray(j.elements)) json = j; else refused = true; }
      } catch { /* prøv igjen */ } finally { clearTimeout(tm); }
    }
    if (!json) throw new Error('OpenStreetMap svarte ikke');
    const els = json.elements.map((e) => ({
      lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, tags: e.tags || {},
      url: `https://www.openstreetmap.org/${e.type}/${e.id}`,
    })).filter((e) => e.lat != null && pickName(e.tags));
    // Startsteder foretrekkes framfor landinger
    const score = (e) => (/landing/.test(e.tags['free_flying:site'] || '') ? 1 : 0);
    return points.map((p) => {
      const hits = els.map((e) => ({ ...e, d: dist(p, e) })).filter((e) => e.d <= radius).sort((a, b) => score(a) - score(b) || a.d - b.d);
      const h = hits[0];
      return h ? { name: pickName(h.tags), ele: h.tags.ele ? +h.tags.ele : null, lat: h.lat, lon: h.lon, url: h.url, distance: h.d, source: 'OpenStreetMap' } : null;
    });
  }

  const inNorway = (p) => p.lat > 57.8 && p.lat < 71.3 && p.lon > 4.3 && p.lon < 31.3;
  const TERRAIN = /fjell|topp|ås|haug|hei|tind|egg|rygg|nut|kollen|berg|høgd|vidde|li$/i;
  let lastNominatim = 0;

  // Nærmeste stedsnavn. Navn på fjell og topper foretrekkes.
  async function placeName(p) {
    try {
      if (inNorway(p)) {
        const u = `https://ws.geonorge.no/stedsnavn/v1/punkt?nord=${p.lat.toFixed(5)}&ost=${p.lon.toFixed(5)}&koordsys=4258&radius=1500&treffPerSide=15&utkoordsys=4258`;
        const j = await (await fetch(u)).json();
        const list = (j.navn || []).filter((n) => n.stedsnavn && n.stedsnavn[0]);
        const best = list.find((n) => TERRAIN.test(n.navneobjekttype || '') || TERRAIN.test(n.stedsnavn[0].skrivemåte)) || list[0];
        if (best) return { name: best.stedsnavn[0].skrivemåte, kind: best.navneobjekttype, distance: best.meterFraPunkt, source: 'Kartverket stedsnavn' };
      }
      // Nominatim: maks ett kall i sekundet
      const wait = 1100 - (Date.now() - lastNominatim); if (wait > 0) await sleep(wait);
      lastNominatim = Date.now();
      const u = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&namedetails=1&accept-language=nb,en&lat=${p.lat.toFixed(5)}&lon=${p.lon.toFixed(5)}`;
      const j = await (await fetch(u)).json();
      const a = j.address || {};
      const name = (j.namedetails && pickName(j.namedetails)) || j.name || a.peak || a.hamlet || a.village || a.town || a.city || a.municipality;
      if (name) return { name, kind: j.type, country: a.country_code, source: 'OpenStreetMap (Nominatim)' };
    } catch { /* ingen nettverk: bruk koordinater */ }
    return null;
  }

  // pgpilot.app: startsteder i nærheten, med vindretninger (åpne data, via Workeren). Fire oppslag om gangen.
  async function pgpilot(points, radius = 800) {
    const out = new Array(points.length).fill(null); let i = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (i < points.length) {
        const k = i++, p = points[k];
        try {
          const r = await fetch(`/api/pgpilot/takeoffs?lat=${p.lat.toFixed(5)}&lon=${p.lon.toFixed(5)}`, { credentials: 'same-origin' });
          if (!r.ok) continue;
          const s = (await r.json()).sites.filter((x) => dist(p, x) <= radius).sort((a, b) => dist(p, a) - dist(p, b))[0];
          if (s) out[k] = { name: s.name, ele: s.ele, lat: s.lat, lon: s.lon, wind: s.wind, distance: dist(p, s), source: 'pgpilot', pgpilotId: s.id };
        } catch { /* neste kilde tar over */ }
      }
    }));
    return out;
  }
  // Terrenghøyde fra koordinatene (Copernicus DEM via Open-Meteo), 100 punkter per kall. Null der oppslaget feiler.
  async function elevation(points) {
    const out = new Array(points.length).fill(null);
    for (let i = 0; i < points.length; i += 100) {
      const part = points.slice(i, i + 100);
      try {
        const q = `latitude=${part.map((p) => (+p.lat).toFixed(5)).join(',')}&longitude=${part.map((p) => (+p.lon).toFixed(5)).join(',')}`;
        const r = await fetch('https://api.open-meteo.com/v1/elevation?' + q);
        if (!r.ok) continue;
        (await r.json()).elevation.forEach((e, k) => { out[i + k] = Number.isFinite(e) ? Math.round(e) : null; });
      } catch { /* høyden står tom */ }
    }
    return out;
  }

  window.SiteLookup = { osm, pgpilot, placeName, dist, elevation };
})();
