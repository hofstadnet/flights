// Sporfiler lagres som de opprinnelige bytene. De fleste er UTF-8 (eller ren ASCII), men noen instrumenter skriver
// Latin-1, for eksempel æøå i pilotnavnet. Slike filer merkes enc: 'latin1' og lagres byte for byte, så filen som
// lastes ned er lik den som ble lastet opp, og signaturen i en IGC-fil fortsatt stemmer.
// Latin-1 her betyr ett tegn per byte (U+0000–U+00FF), som går fram og tilbake uten tap.

import { elements } from './trackcheck.js';

export function latin1Decode(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return s;
}

// null hvis teksten har tegn som ikke finnes i Latin-1
export function latin1Encode(text) {
  const b = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > 0xff) return null;
    b[i] = c;
  }
  return b;
}

// Et lagret spor som tekst, med tegnsettet filen hadde
export async function readTrack(obj) {
  if (obj.customMetadata?.enc === 'latin1') return { text: latin1Decode(await obj.arrayBuffer()), enc: 'latin1' };
  return { text: await obj.text(), enc: 'utf-8' };
}

// Sporet slik andre enn eieren får det: et nytt spor med bare tid, posisjon og høyde fra punktene. Alt annet i fila
// (hoder, navn, kommentarer og signatur) er utelatt, og filnavnet er tur-id-en. Fila i R2 røres ikke. Skrevet som en
// liste over det som tas med, så noe nytt i et filformat ikke deles av seg selv. Punktene leses med de samme reglene
// som public/js/parsers.js, så kartet og tallene blir like. Gir null for filtyper flyloggen ikke kan lese.
const NUM = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;
// Et tall som tekst, eller '' når det ikke er et tall
const num = (s) => { const t = String(s ?? '').trim(); return t && t.length <= 40 && NUM.test(t) ? String(Number(t)) : ''; };
const time = (s) => { const t = String(s || '').trim(); return /^[\d:.+TZtz -]{1,40}$/.test(t) ? t : ''; };
const first = (s, re) => (s.match(re) || [])[1] || '';

// XML-kommentarer er ikke en del av sporet, og CDATA er vanlig tekst. En kommentar uten slutt tar med seg resten.
function plainXML(text) {
  let out = '', at = 0;
  for (const m of text.matchAll(/<!--|<!\[CDATA\[/g)) {
    if (m.index < at) continue;
    const cdata = m[0] !== '<!--', from = m.index + m[0].length, end = text.indexOf(cdata ? ']]>' : '-->', from);
    out += text.slice(at, m.index);
    if (end < 0) return out;
    if (cdata) out += text.slice(from, end).replace(/[<>]/g, ' ');
    at = end + 3;
  }
  return out + text.slice(at);
}

const igcAlt = (s) => { const n = Number(s); return !Number.isInteger(n) ? '00000' : n < 0 ? '-' + String(-n).padStart(4, '0') : String(n).padStart(5, '0'); };
function shareIGC(text) {
  const out = ['AXXX'];
  for (const m of text.matchAll(/^(?:(H[FOP]DTE(?:DATE:)?\d{6})|(B\d{13}[NS]\d{8}[EW])(.)(.{5})(.{5}))/gm)) {
    out.push(m[1] || m[2] + (m[3] === 'A' ? 'A' : 'V') + igcAlt(m[4]) + igcAlt(m[5]));
  }
  return [...out, ''].join('\r\n');
}

function shareGPX(text) {
  const out = [];
  for (const { attrs, inner } of elements(text, /<trkpt\b/.test(text) ? 'trkpt' : 'rtept')) {
    const lat = num(first(attrs, /\blat\s*=\s*["']([^"']+)/)), lon = num(first(attrs, /\blon\s*=\s*["']([^"']+)/));
    if (!lat || !lon) continue;
    const ele = num(first(inner, /<ele\b[^<>]*>([^<]*)</)), t = time(first(inner, /<time\b[^<>]*>([^<]*)</));
    out.push(`<trkpt lat="${lat}" lon="${lon}">${ele ? `<ele>${ele}</ele>` : ''}${t ? `<time>${t}</time>` : ''}</trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Flylogg" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>\n${out.join('\n')}\n</trkseg></trk></gpx>\n`;
}

// Lengde, bredde og høyde. '' når posisjonen ikke er gyldig, så et punkt aldri havner et annet sted enn i originalen.
const point = (s, split, join) => { const [lon, lat, alt] = s.trim().split(split).map(num); return lon && lat ? [lon, lat, ...(alt ? [alt] : [])].join(join) : ''; };
const kml = (body) => `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document>${body}</Document></kml>\n`;
function shareKML(text) {
  const tag = first(text, /<((?:[\w-]+:)?Track)\b/);
  if (tag) {
    return kml([...elements(text, tag)].map(({ inner }) => {
      // Innholdet i hvert element, også de tomme (<when/>), så tid nummer i hører til punkt nummer i
      const all = (re) => [...inner.matchAll(re)].map((m) => m[1] || '');
      const whens = all(/<(?:[\w-]+:)?when\b(?:[^<>]*\/>|[^<>]*>([^<]*))/g), coords = all(/<(?:[\w-]+:)?coord\b(?:[^<>]*\/>|[^<>]*>([^<]*))/g);
      const w = [], c = [];
      coords.forEach((x, i) => {
        const p = point(x, /\s+/, ' ');
        if (!p) return;
        c.push(`<gx:coord>${p}</gx:coord>`);
        if (i < whens.length) w.push(`<when>${time(whens[i])}</when>`);
      });
      return `<Placemark><gx:Track>\n${w.join('\n')}\n${c.join('\n')}\n</gx:Track></Placemark>`;
    }).join('\n'));
  }
  let mark = null;
  for (const { all } of elements(text, 'Placemark')) if (/<name\b[^<>]*>\s*tracklog\s*</i.test(all)) { mark = all; break; }
  let line = '';
  for (const { inner } of elements(mark || text, 'coordinates')) { if (mark) { line = inner; break; } if (inner.length > line.length) line = inner; }
  const coords = line.trim().split(/\s+/).map((tok) => point(tok, ',', ',')).filter(Boolean);
  // Tidene fra GpsDump: ett tall per punkt i FsInfo, ellers dato og start og slutt i beskrivelsen. «x» holder plassen
  // til en verdi som ikke er et tall, så resten fortsatt hører til riktig punkt.
  const fs = mark ? first(mark, /<FsInfo\b([^<>]*)>/) : '', t0 = time(first(fs, /\btime_of_first_point\s*=\s*["']([^"']*)/));
  const row = (name) => { const v = first(mark || '', new RegExp(`<${name}\\b[^<>]*>([^<]*)<`)).trim(); return v ? `<${name}>${v.split(/\s+/).map((x) => num(x) || 'x').join(' ')}</${name}>` : ''; };
  const info = t0 ? `<FsInfo time_of_first_point="${t0}">${row('SecondsFromTimeOfFirstPoint')}${row('PressureAltitude')}</FsInfo>` : '';
  const [d] = elements(text, 'description');
  const desc = d ? [/Date\s+\d{4}-\d{2}-\d{2}/, /Start\/finish\s+\d{2}:\d{2}:\d{2}\s*-\s*\d{2}:\d{2}:\d{2}/].map((re) => (d.inner.match(re) || [''])[0]).filter(Boolean).join(' ') : '';
  return kml(`${desc ? `<description>${desc}</description>` : ''}<Placemark><name>Tracklog</name>${info}<LineString><coordinates>${coords.join(' ')}</coordinates></LineString></Placemark>`);
}

const xmlText = (s) => String(s || '').replace(/[\u0000-\u001f<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] || ' ').trim().slice(0, 80);

/**
 * En gangrute som GPX med bare punktene og høyden: ingen tidspunkter, ingen forfatter, enhet, lenker, kommentarer eller
 * utvidelser fra fila. Navnet er vårt eget (navnet på ruta fra stedssiden). Gir null når fila ikke har punkter.
 */
export function routeGPX(text, name) {
  const xml = plainXML(String(text || '')), tag = /<trkpt\b/.test(xml) ? 'trkpt' : /<rtept\b/.test(xml) ? 'rtept' : 'wpt';
  const out = [];
  for (const { attrs, inner } of elements(xml, tag)) {
    const lat = num(first(attrs, /\blat\s*=\s*["']([^"']+)/)), lon = num(first(attrs, /\blon\s*=\s*["']([^"']+)/));
    if (!lat || !lon || Math.abs(+lat) > 90 || Math.abs(+lon) > 180) continue;
    const ele = num(first(inner, /<ele\b[^<>]*>([^<]*)</));
    out.push(`<trkpt lat="${lat}" lon="${lon}">${ele ? `<ele>${ele}</ele>` : ''}</trkpt>`);
  }
  if (out.length < 2) return null;
  const n = xmlText(name);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Flylogg" xmlns="http://www.topografix.com/GPX/1/1"><trk>${n ? `<name>${n}</name>` : ''}<trkseg>\n${out.join('\n')}\n</trkseg></trk></gpx>\n`;
}

export function shareTrack(id, name, text) {
  const ext = String(name || '').toLowerCase().split('.').pop();
  const make = { igc: shareIGC, gpx: shareGPX, kml: shareKML }[ext];
  return make ? { name: `${id}.${ext}`, text: make(ext === 'igc' ? text : plainXML(text)), enc: 'utf-8' } : null;
}

// Sporet til en tur, til brukeren me: originalen til eieren, ellers den delte utgaven. null når sporet ikke kan vises,
// også når det er merket med en annen eier enn turens.
export async function trackFor(obj, id, owner, me) {
  if (!obj || (obj.customMetadata?.owner && obj.customMetadata.owner !== owner)) return null;
  const name = obj.customMetadata?.name || id, t = await readTrack(obj);
  return owner === me ? { name, ...t } : shareTrack(id, name, t.text);
}
