// Lesing av sporfiler: IGC, KML og GPX. Alle gir samme form:
// { points: [{t (ms epoch | null), lat, lon, gps (m|null), baro (m|null)}], meta: {...}, format }
(function () {
  'use strict';

  function parseIGC(text) {
    const lines = text.split(/\r?\n/);
    const meta = { pilot: null, glider: null, gliderId: null, device: null, firmware: null, date: null, signed: false };
    const points = [];
    let dayOffset = 0;
    let lastSec = -1;
    let baseDate = null;
    for (const line of lines) {
      const rec = line[0];
      if (rec === 'H') {
        const m = line.match(/^H[FOP]DTE(?:DATE:)?(\d{2})(\d{2})(\d{2})/);
        if (m) {
          const yy = +m[3];
          baseDate = Date.UTC(yy < 80 ? 2000 + yy : 1900 + yy, +m[2] - 1, +m[1]);
          meta.date = new Date(baseDate).toISOString().slice(0, 10);
        }
        const val = line.includes(':') ? line.slice(line.indexOf(':') + 1).trim() : '';
        if (/^H[FOP]PLT/.test(line)) meta.pilot = val || null;
        if (/^H[FOP]GTY/.test(line)) meta.glider = val || null;
        if (/^H[FOP]GID/.test(line)) meta.gliderId = val || null;
        if (/^H[FOP]FTY/.test(line)) meta.device = val.replace(/_/g, ' ') || null;
        if (/^H[FOP]RFW/.test(line)) meta.firmware = val || null;
      } else if (rec === 'G') {
        meta.signed = true;
      } else if (rec === 'B' && line.length >= 35) {
        const hh = +line.slice(1, 3), mi = +line.slice(3, 5), ss = +line.slice(5, 7);
        const sec = hh * 3600 + mi * 60 + ss;
        if (sec < lastSec - 3600) dayOffset += 86400; // passerte midnatt UTC
        lastSec = sec;
        const latDeg = +line.slice(7, 9), latMin = +line.slice(9, 14) / 1000;
        let lat = latDeg + latMin / 60;
        if (line[14] === 'S') lat = -lat;
        const lonDeg = +line.slice(15, 18), lonMin = +line.slice(18, 23) / 1000;
        let lon = lonDeg + lonMin / 60;
        if (line[23] === 'W') lon = -lon;
        const valid = line[24] === 'A';
        const baro = +line.slice(25, 30);
        const gps = +line.slice(30, 35);
        if (!valid && points.length === 0) continue;
        points.push({
          t: baseDate != null ? baseDate + (sec + dayOffset) * 1000 : null,
          lat, lon,
          gps: gps || null,
          baro: baro || null,
        });
      }
    }
    return { points, meta, format: 'IGC' };
  }

  function parseXML(text) {
    return window.Safe ? window.Safe.parseXML(text) : new DOMParser().parseFromString(text, 'application/xml');
  }

  function parseGPX(text) {
    const doc = parseXML(text);
    const pts = [...doc.getElementsByTagName('trkpt')];
    const src = pts.length ? pts : [...doc.getElementsByTagName('rtept')];
    const points = src.map((p) => {
      const ele = p.getElementsByTagName('ele')[0];
      const time = p.getElementsByTagName('time')[0];
      return {
        t: time ? Date.parse(time.textContent) : null,
        lat: +p.getAttribute('lat'),
        lon: +p.getAttribute('lon'),
        gps: ele ? +ele.textContent : null,
        baro: null,
      };
    });
    const creator = doc.documentElement.getAttribute('creator');
    const name = doc.getElementsByTagName('name')[0];
    const date = points[0] && points[0].t ? new Date(points[0].t).toISOString().slice(0, 10) : null;
    return { points, meta: { device: creator, name: name ? name.textContent : null, date }, format: 'GPX' };
  }

  function parseKML(text) {
    const doc = parseXML(text);
    const points = [];
    // gx:Track har tid; LineString har bare koordinater.
    const tracks = doc.getElementsByTagNameNS('*', 'Track');
    if (tracks.length) {
      for (const tr of tracks) {
        const whens = [...tr.getElementsByTagNameNS('*', 'when')];
        const coords = [...tr.getElementsByTagNameNS('*', 'coord')];
        coords.forEach((c, i) => {
          const [lon, lat, alt] = c.textContent.trim().split(/\s+/).map(Number);
          points.push({ t: whens[i] ? Date.parse(whens[i].textContent) : null, lat, lon, gps: alt ?? null, baro: null });
        });
      }
    } else {
      // GpsDump legger også inn XC-linjer (5 punkter, trekanter). Bruk «Tracklog», ellers den lengste linja.
      const lists = [...doc.getElementsByTagName('coordinates')];
      const tl = [...doc.getElementsByTagName('Placemark')].find((pm) => /^\s*tracklog\s*$/i.test((pm.getElementsByTagName('name')[0] || {}).textContent || ''));
      const pick = tl ? tl.getElementsByTagName('coordinates')[0] : lists.sort((a, b) => b.textContent.length - a.textContent.length)[0];
      if (pick) {
        for (const tok of pick.textContent.trim().split(/\s+/)) {
          const [lon, lat, alt] = tok.split(',').map(Number);
          if (Number.isFinite(lat) && Number.isFinite(lon)) points.push({ t: null, lat, lon, gps: Number.isFinite(alt) ? alt : null, baro: null });
        }
      }
      // GpsDump (også KML fra kilden) lagrer ekte tid og trykkhøyde i <FsInfo> under «Tracklog»
      const fs = tl && tl.getElementsByTagName('FsInfo')[0];
      const t0s = fs && fs.getAttribute('time_of_first_point');
      const secs = fs && (fs.getElementsByTagName('SecondsFromTimeOfFirstPoint')[0] || {}).textContent;
      const pres = fs && (fs.getElementsByTagName('PressureAltitude')[0] || {}).textContent;
      if (t0s && secs) {
        const base = Date.parse(t0s + (/[zZ]|[+-]\d\d:?\d\d$/.test(t0s) ? '' : 'Z'));
        const ss = secs.trim().split(/\s+/).map(Number), pa = pres ? pres.trim().split(/\s+/).map(Number) : [];
        if (Number.isFinite(base) && ss.length === points.length) {
          points.forEach((q, i) => { q.t = base + ss[i] * 1000; if (pa.length === points.length && Number.isFinite(pa[i])) q.baro = pa[i]; });
          points.exactTime = true;
        }
      }
      // Ellers: GpsDump skriver dato og start/slutt i beskrivelsen. Fordel tida jevnt over punktene (omtrentlig).
      const desc = (doc.getElementsByTagName('description')[0] || {}).textContent || '';
      const dm = desc.match(/Date\s+(\d{4}-\d{2}-\d{2})/), sm = desc.match(/Start\/finish\s+(\d{2}:\d{2}:\d{2})\s*-\s*(\d{2}:\d{2}:\d{2})/);
      if (!points.exactTime && dm && sm && points.length > 1) {
        const t0 = Date.parse(dm[1] + 'T' + sm[1] + 'Z'); let t1 = Date.parse(dm[1] + 'T' + sm[2] + 'Z'); if (t1 < t0) t1 += 864e5;
        points.forEach((q, i) => { q.t = Math.round(t0 + ((t1 - t0) * i) / (points.length - 1)); });
        points.approxTime = true;
      }
    }
    const nameEl = doc.getElementsByTagName('name')[0];
    const name = nameEl ? nameEl.textContent : '';
    const meta = { name, date: null, glider: null, pilot: null };
    // XC Tracer skriver «2026-05-16T11:05:05Z Pilot, Vinge, » i navnet.
    const m = name.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})Z\s*([^,]*),\s*([^,]*)/);
    if (m) {
      meta.date = m[1];
      meta.startTime = Date.parse(m[1] + 'T' + m[2] + 'Z');
      meta.pilot = m[3].trim() || null;
      meta.glider = m[4].trim() || null;
    }
    if (!meta.date && points[0] && points[0].t) meta.date = new Date(points[0].t).toISOString().slice(0, 10);
    if (points.approxTime) { meta.approxTime = true; meta.device = 'GpsDump'; }
    if (points.exactTime) meta.device = 'GpsDump';
    return { points, meta, format: 'KML' };
  }

  // Bytene i en sporfil som tekst. UTF-8 hvis bytene er gyldig UTF-8, ellers Latin-1 (ett tegn per byte), som noen
  // instrumenter skriver. Tegnsettet følger sporet til serveren, så nedlastingen blir lik originalen (src/tracktext.js).
  function decode(bytes) {
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), enc: 'utf-8' }; } catch { /* ikke UTF-8 */ }
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return { text, enc: 'latin1' };
  }
  // Motsatt vei, til nedlasting og eksport
  function encode(text, enc) {
    if (enc !== 'latin1') return new TextEncoder().encode(text);
    const b = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) b[i] = text.charCodeAt(i);
    return b;
  }

  async function readFile(file) {
    const name = file.name.toLowerCase();
    const buf = new Uint8Array(await file.arrayBuffer());
    if (name.endsWith('.zip')) {
      const entries = fflate.unzipSync(buf);
      const out = [];
      for (const [path, data] of Object.entries(entries)) {
        if (/\.(igc|kml|gpx)$/i.test(path) && !path.startsWith('__MACOSX')) {
          const base = path.split('/').pop();
          out.push({ name: base, ...decode(data), fromZip: file.name });
        }
      }
      return out;
    }
    return [{ name: file.name, ...decode(buf) }];
  }

  // Hva slags sporfil innholdet er, ut fra de første bytene. Filer som deles fra en annen app på telefonen, kan komme
  // uten filendelse (beslutning 0019). Gir 'zip', 'igc', 'gpx', 'kml' eller null.
  function sniff(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'zip';
    const bom = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
    const head = new TextDecoder('latin1').decode(b.subarray(bom, 4096)).trimStart();
    if (/^A[A-Z0-9]{3}/.test(head) && /(^|\n)(HFDTE|B\d{6})/.test(head)) return 'igc';
    if (/^<(\?xml|gpx|kml)\b/i.test(head)) return /<gpx\b/i.test(head) ? 'gpx' : /<kml\b/i.test(head) ? 'kml' : null;
    return null;
  }

  function parse(name, text) {
    const ext = name.toLowerCase().split('.').pop();
    if (ext === 'igc') return parseIGC(text);
    if (ext === 'gpx') return parseGPX(text);
    if (ext === 'kml') return parseKML(text);
    throw new Error('Ukjent filtype: ' + ext);
  }

  window.Parsers = { parse, sniff, readFile, decode, encode, parseIGC, parseGPX, parseKML };
})();
