// Oppdiktede turer og piloter til nettlesertestene. Ingen ekte navn, steder eller spor.
// Sporene lages av en enkel modell: sirkling i termikk (stig), deretter glid i en retning (synk).

export const DATE = '2025-07-15';
const T0 = Date.UTC(2025, 6, 15, 10, 0, 0); // avgang kl. 10:00 UTC
export const START = { lat: 61.2, lon: 10.4, alt: 900 }; // et sted i fjellet, ikke et ekte startsted

const M_LAT = 111320;
const mLon = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);

/**
 * Lager punkter for en tur.
 * legs: [{ climbTo, glideKm, bearing }] gjentas til tiden er brukt opp.
 * Gir [{ t, lat, lon, alt }] med ett punkt per sekund.
 */
export function track({ start = START, t0 = T0, minutes = 120, legs = [{ climbTo: 2000, glideKm: 5, bearing: 45 }], ground = 60, seed = 1, offset = [0, 0] } = {}) {
  let rnd = seed;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const pts = [];
  let lat = start.lat + offset[0] / M_LAT, lon = start.lon + offset[1] / mLon(start.lat), alt = start.alt;
  // Ett minutt på bakken før avgang
  for (let i = 0; i < ground; i++) pts.push({ t: t0 + i * 1000, lat, lon, alt });
  const end = t0 + ground * 1000 + minutes * 60000;
  let tMs = t0 + ground * 1000, k = 0;
  while (tMs < end) {
    const leg = legs[k++ % legs.length];
    // Termikk: sirkler med radius 40 m, 30 s per runde, 2 m/s
    const cx = lat, cy = lon, r = 40, phase = rand() * 6.28;
    for (let s = 0; alt < leg.climbTo && tMs < end; s++) {
      const a = phase + (s / 30) * 2 * Math.PI;
      lat = cx + (r * Math.cos(a)) / M_LAT; lon = cy + (r * Math.sin(a)) / mLon(cx);
      alt += 1.6 + rand() * 0.8; tMs += 1000;
      pts.push({ t: tMs, lat, lon, alt });
    }
    // Glid: 10 m/s fram, 1,2 m/s synk
    const steps = Math.round((leg.glideKm * 1000) / 10), b = (leg.bearing * Math.PI) / 180;
    for (let s = 0; s < steps && tMs < end && alt > 200; s++) {
      lat += (10 * Math.cos(b)) / M_LAT; lon += (10 * Math.sin(b)) / mLon(lat);
      alt -= 1.0 + rand() * 0.4; tMs += 1000;
      pts.push({ t: tMs, lat, lon, alt });
    }
  }
  // Landing: rett ned til 150 moh, så ett minutt på bakken
  while (alt > 150) { alt -= 2; tMs += 1000; pts.push({ t: tMs, lat, lon, alt }); }
  for (let i = 0; i < 60; i++) { tMs += 1000; pts.push({ t: tMs, lat, lon, alt }); }
  return pts;
}

const pad = (n, w) => String(Math.round(n)).padStart(w, '0');
function igcLat(v) { const d = Math.floor(Math.abs(v)); return pad(d, 2) + pad((Math.abs(v) - d) * 60000, 5) + (v < 0 ? 'S' : 'N'); }
function igcLon(v) { const d = Math.floor(Math.abs(v)); return pad(d, 3) + pad((Math.abs(v) - d) * 60000, 5) + (v < 0 ? 'W' : 'E'); }

// Uten pilotnavn i fila regnes turen som din egen (et annet navn gjør den til en annen pilots tur).
export function igc(pts, { pilot = '', glider = 'Testvinge 1' } = {}) {
  const d = new Date(pts[0].t);
  const ddmmyy = pad(d.getUTCDate(), 2) + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCFullYear() % 100, 2);
  const lines = ['AXXX001 Testlogger', `HFDTEDATE:${ddmmyy},01`, `HFPLTPILOTINCHARGE:${pilot}`, `HFGTYGLIDERTYPE:${glider}`, 'HFFTYFRTYPE:Testlogger'];
  for (const p of pts) {
    const t = new Date(p.t);
    lines.push('B' + pad(t.getUTCHours(), 2) + pad(t.getUTCMinutes(), 2) + pad(t.getUTCSeconds(), 2) + igcLat(p.lat) + igcLon(p.lon) + 'A' + pad(p.alt, 5) + pad(p.alt, 5));
  }
  return lines.join('\r\n') + '\r\n';
}

// KML med gx:Track (tid per punkt), som sporene til de andre pilotene. Hvert femte punkt holder.
export function kml(pts) {
  const s = pts.filter((_, i) => i % 5 === 0);
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><Placemark><name>Tracklog</name><gx:Track>
${s.map((p) => `<when>${new Date(p.t).toISOString()}</when>`).join('\n')}
${s.map((p) => `<gx:coord>${p.lon.toFixed(6)} ${p.lat.toFixed(6)} ${Math.round(p.alt)}</gx:coord>`).join('\n')}
</gx:Track></Placemark></Document></kml>`;
}

/**
 * Den egne turen og 27 turer fra andre piloter samme dag:
 * - 7 som flyr samme vei som deg (XC mot nordøst)
 * - 18 som flyr lokalt rundt startstedet
 * - 1 som tar av 20 km unna (annet startsted)
 * - 1 pilot som har logget samme tur to ganger (to tur-id-er, samme tider)
 */
export function scenario() {
  const legs = [{ climbTo: 2000, glideKm: 5, bearing: 45 }];
  const mine = track({ minutes: 150, legs, seed: 7 });
  const pilots = [], flights = [], tracks = {};
  let trip = 900000;
  const add = (no, pts, { same = true } = {}) => {
    const extId = String(800000 + no), tripId = String(trip++);
    if (!pilots.some((p) => p.extId === extId)) pilots.push({ extId, name: `Testpilot ${no}`, club: 'Testklubb' });
    // flightlog.org oppgir klokkeslettet i lokal tid uten sone (sommertid i Norge, UTC+2)
    const t = new Date(pts[0].t + 2 * 3600000);
    flights.push({ tripId, pilotExtId: extId, date: DATE, time: t.toISOString().slice(11, 16), durationSec: Math.round((pts.at(-1).t - pts[0].t) / 1000),
      starts: 1, distanceKm: 10, glider: 'Testvinge 2', cls: 'PG', takeoff: same ? 'Teststart' : 'Annen teststart', hasTrack: true });
    tracks[tripId] = kml(pts);
    return tripId;
  };
  // Pilot 1 lander 25 minutter etter turen min, så avspillingen må gå videre etter landingen
  for (let i = 1; i <= 7; i++) add(i, track({ minutes: i === 1 ? 175 : 140, legs, seed: 100 + i, offset: [i * 60, -i * 40], t0: T0 + i * 60000 }));
  for (let i = 8; i <= 25; i++) add(i, track({ minutes: 50, legs: [{ climbTo: 1500, glideKm: 0.6, bearing: (i * 47) % 360 }], seed: 200 + i, offset: [i * 30, i * 25], t0: T0 + i * 30000 }));
  add(26, track({ minutes: 90, legs, seed: 300, offset: [20000, 0] }), { same: false });
  // Samme tur logget to ganger
  const dup = track({ minutes: 100, legs, seed: 400, offset: [-80, 50], t0: T0 + 120000 });
  add(27, dup); add(27, dup);
  // Fløy fem timer etter din avgang: skal verken hentes eller vises på tursiden, bare i dagsvisningen
  add(28, track({ minutes: 40, legs, seed: 500, t0: T0 + 5 * 3600000 }));
  return { mine, pilots, flights, tracks };
}

// En dag med turer to steder langt fra hverandre: tre piloter ved START og to midt i Atlanterhavet (oppdiktet sted)
// fem timer senere. Ett 3D-kart kan ikke dekke begge, så dagsvisningen viser ett område om gangen.
export const FAR_DATE = '2025-07-20';
export const FAR_START = { lat: -10, lon: -20, alt: 900 };
export function farDay() {
  const t0 = Date.UTC(2025, 6, 20, 10, 0, 0);
  const pilots = [], flights = [], tracks = {};
  const add = (no, start, t, takeoff) => {
    const extId = String(810000 + no), tripId = String(910000 + no);
    const pts = track({ start, t0: t, minutes: 40, seed: 600 + no });
    pilots.push({ extId, name: `Testpilot ${no}`, club: 'Testklubb' });
    flights.push({ tripId, pilotExtId: extId, date: FAR_DATE, time: new Date(t).toISOString().slice(11, 16), durationSec: Math.round((pts.at(-1).t - pts[0].t) / 1000),
      starts: 1, distanceKm: 5, glider: 'Testvinge 2', cls: 'PG', takeoff, hasTrack: true });
    tracks[tripId] = kml(pts);
  };
  for (let i = 0; i < 3; i++) add(31 + i, START, t0 + i * 60000, 'Teststart');
  for (let i = 0; i < 2; i++) add(34 + i, FAR_START, t0 + 5 * 3600000 + i * 60000, 'Fjern teststart');
  return { pilots, flights, tracks };
}
