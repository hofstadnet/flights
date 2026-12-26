// Lesing av sporfiler (public/js/parsers.js): IGC med og uten baro, over midnatt, Latin-1, KML (gx:Track, GpsDump med
// FsInfo og med tid bare i beskrivelsen, XC Tracer), GPX og ødelagte filer. Alle spor, navn og steder er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';

globalThis.window = globalThis;
globalThis.DOMParser = DOMParser;
await import('../../public/js/parsers.js');
const { Parsers } = globalThis;

// B-linje: tid, posisjon (grader og minutter med tre desimaler), gyldig fix, trykkhøyde og GPS-høyde
const b = (hms, lat, lon, baro, gps, fix = 'A') => {
  const dm = (v, w) => { const a = Math.abs(v), d = Math.floor(a), m = Math.round((a - d) * 60000); return String(d).padStart(w, '0') + String(m).padStart(5, '0'); };
  return `B${hms}${dm(lat, 2)}${lat < 0 ? 'S' : 'N'}${dm(lon, 3)}${lon < 0 ? 'W' : 'E'}${fix}${String(baro).padStart(5, '0')}${String(gps).padStart(5, '0')}`;
};
const igc = (lines) => ['AXXX001', 'HFDTEDATE:150725,01', 'HFPLTPILOTINCHARGE:Test Pilot', 'HFGTYGLIDERTYPE:Testvinge 3', 'HFGIDGLIDERID:T-1', 'HFFTYFRTYPE:Test_Logger', 'HFRFWFIRMWAREVERSION:1.2', ...lines].join('\r\n');

test('IGC: hoder, posisjon, baro og GPS-høyde, og tid fra datoen i hodet', () => {
  const t = Parsers.parse('tur.igc', igc([b('100000', 60.5, 10.25, 1010, 1020), b('100001', 60.5001, 10.2501, 1011, 1021), 'GABCDEF']));
  assert.equal(t.format, 'IGC');
  assert.deepEqual(t.meta, { pilot: 'Test Pilot', glider: 'Testvinge 3', gliderId: 'T-1', device: 'Test Logger', firmware: '1.2', date: '2025-07-15', signed: true });
  assert.equal(t.points.length, 2);
  const [p] = t.points;
  assert.equal(p.t, Date.parse('2025-07-15T10:00:00Z'));
  assert.ok(Math.abs(p.lat - 60.5) < 1e-5 && Math.abs(p.lon - 10.25) < 1e-5);
  assert.deepEqual([p.baro, p.gps], [1010, 1020]);
});

test('IGC: uten baro gir null, sør og vest gir negative grader, og ugyldige fix før første gyldige hoppes over', () => {
  const t = Parsers.parse('TUR.IGC', igc([b('100000', -33.5, -70.5, 0, 900, 'V'), b('100001', -33.5, -70.5, 0, 900), b('100002', -33.5, -70.5, 0, 0, 'V')]));
  assert.equal(t.points.length, 2, 'den første (V) er borte, den siste (V) er med');
  assert.equal(t.points[0].baro, null);
  assert.equal(t.points[1].gps, null, 'høyde 0 er ukjent høyde');
  assert.ok(t.points[0].lat < 0 && t.points[0].lon < 0);
  assert.equal(t.meta.signed, false);
});

test('IGC: et spor over midnatt UTC fortsetter neste dag, og uten dato er tida ukjent', () => {
  const t = Parsers.parse('natt.igc', igc([b('235959', 60, 10, 0, 500), b('000001', 60, 10, 0, 500)]));
  assert.equal(t.points[1].t - t.points[0].t, 2000);
  const u = Parsers.parse('udatert.igc', ['AXXX', b('120000', 60, 10, 0, 500)].join('\n'));
  assert.deepEqual([u.points[0].t, u.meta.date], [null, null]);
});

test('Latin-1: bytene som ikke er UTF-8 leses som Latin-1 og skrives tilbake likt', () => {
  const bytes = new Uint8Array(Buffer.from('HFPLTPILOT:Test Æøå\r\n', 'latin1'));
  const d = Parsers.decode(bytes);
  assert.deepEqual([d.enc, d.text], ['latin1', 'HFPLTPILOT:Test Æøå\r\n']);
  assert.deepEqual([...Parsers.encode(d.text, d.enc)], [...bytes]);
  const u = Parsers.decode(new TextEncoder().encode('Æøå'));
  assert.deepEqual([u.enc, u.text], ['utf-8', 'Æøå']);
  assert.equal(Parsers.parseIGC(d.text).meta.pilot, 'Test Æøå');
});

test('KML: gx:Track med tid per punkt', () => {
  const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>Testtur</name><Placemark><gx:Track>
    <when>2025-07-15T10:00:00Z</when><when>2025-07-15T10:00:05Z</when><gx:coord>10.1 60.1 900</gx:coord><gx:coord>10.2 60.2 950</gx:coord></gx:Track></Placemark></Document></kml>`;
  const t = Parsers.parse('a.kml', kml);
  assert.equal(t.format, 'KML');
  assert.deepEqual(t.points.map((p) => [p.t, p.lat, p.lon, p.gps]), [[Date.parse('2025-07-15T10:00:00Z'), 60.1, 10.1, 900], [Date.parse('2025-07-15T10:00:05Z'), 60.2, 10.2, 950]]);
  assert.equal(t.meta.date, '2025-07-15');
});

// GpsDump og kilden: en «Tracklog» med koordinater, og ekte tid og trykkhøyde i FsInfo. XC-linja (5 punkter) er ikke sporet.
const gpsdump = (fsinfo, desc = '') => `<kml xmlns="http://earth.google.com/kml/2.0"><Document><description>${desc}</description>
  <Placemark><name>Trekant</name><LineString><coordinates>${Array.from({ length: 30 }, (_, i) => `11.${i},61.0,0`).join(' ')}</coordinates></LineString></Placemark>
  <Placemark><name>Tracklog</name>${fsinfo}<LineString><coordinates>10.0,60.0,1000 10.001,60.001,1005 10.002,60.002,1010</coordinates></LineString></Placemark></Document></kml>`;

test('KML fra GpsDump: «Tracklog» er sporet, og FsInfo gir ekte tid og trykkhøyde', () => {
  const fs = '<Metadata><FsInfo time_of_first_point="2025-07-15T10:00:00Z"><SecondsFromTimeOfFirstPoint>0 2 4</SecondsFromTimeOfFirstPoint><PressureAltitude>990 995 1000</PressureAltitude></FsInfo></Metadata>';
  const t = Parsers.parse('dump.kml', gpsdump(fs));
  assert.equal(t.points.length, 3);
  assert.deepEqual(t.points.map((p) => [p.t - Date.parse('2025-07-15T10:00:00Z'), p.baro, p.gps]), [[0, 990, 1000], [2000, 995, 1005], [4000, 1000, 1010]]);
  assert.equal(t.meta.device, 'GpsDump');
  assert.notEqual(t.meta.approxTime, true);
});

test('KML fra GpsDump uten FsInfo: tida fordeles jevnt mellom start og slutt i beskrivelsen og merkes omtrentlig', () => {
  const t = Parsers.parse('dump.kml', gpsdump('', 'Date 2025-07-15 Start/finish 10:00:00 - 10:00:10'));
  assert.deepEqual(t.points.map((p) => p.t - Date.parse('2025-07-15T10:00:00Z')), [0, 5000, 10000]);
  assert.equal(t.meta.approxTime, true);
  assert.equal(t.meta.date, '2025-07-15');
});

test('KML fra XC Tracer: dato, starttid, pilot og vinge i navnet', () => {
  const kml = '<kml><Document><name>2025-07-15T10:00:00Z Test Pilot, Testvinge, </name><Placemark><LineString><coordinates>10,60,900 10.1,60.1,950</coordinates></LineString></Placemark></Document></kml>';
  const t = Parsers.parse('xct.kml', kml);
  assert.deepEqual([t.meta.date, t.meta.startTime, t.meta.pilot, t.meta.glider], ['2025-07-15', Date.parse('2025-07-15T10:00:00Z'), 'Test Pilot', 'Testvinge']);
  assert.deepEqual([t.points.length, t.points[0].t], [2, null]);
});

test('GPX: trkpt med høyde og tid, rtept når det ikke er spor, og dato fra første punkt', () => {
  const gpx = `<gpx creator="Testlogger"><trk><name>Testtur</name><trkseg>
    <trkpt lat="60.1" lon="10.1"><ele>900</ele><time>2025-07-15T10:00:00Z</time></trkpt><trkpt lat="60.2" lon="10.2"><ele>950</ele><time>2025-07-15T10:00:01Z</time></trkpt></trkseg></trk></gpx>`;
  const t = Parsers.parse('a.gpx', gpx);
  assert.deepEqual(t.points.map((p) => [p.lat, p.lon, p.gps]), [[60.1, 10.1, 900], [60.2, 10.2, 950]]);
  assert.deepEqual([t.meta.device, t.meta.name, t.meta.date], ['Testlogger', 'Testtur', '2025-07-15']);
  const r = Parsers.parse('r.gpx', '<gpx><rte><rtept lat="1" lon="2"/></rte></gpx>');
  assert.deepEqual(r.points.map((p) => [p.lat, p.lon, p.t, p.gps]), [[1, 2, null, null]]);
});

test('ødelagte filer: ukjent filtype gir feil, og tull gir ingen punkter i stedet for å krasje', () => {
  assert.throws(() => Parsers.parse('tur.txt', 'B'), /Ukjent filtype/);
  assert.equal(Parsers.parse('tull.igc', 'B12\nBxx\n\0\0').points.length, 0);
  assert.equal(Parsers.parse('tull.gpx', '<gpx><trk></trk></gpx>').points.length, 0);
  assert.equal(Parsers.parse('tull.kml', '<kml></kml>').points.length, 0);
});

// Sporfiler som deles fra en annen app uten filendelse, kjennes igjen på innholdet (beslutning 0019)
const enc = (s) => new TextEncoder().encode(s);
test('sniff kjenner igjen IGC, GPX, KML og ZIP', () => {
  assert.equal(Parsers.sniff(enc('AXCT0001\r\nHFDTE150725\r\nB1000006000000N01000000EA0100001000\r\n')), 'igc');
  assert.equal(Parsers.sniff(enc('\uFEFFAXSX123 vario\nHFPLTPILOT:Prøve\nB1000006000000N01000000EA0100001000\n')), 'igc');
  assert.equal(Parsers.sniff(enc('<?xml version="1.0"?>\n<gpx version="1.1"><trk></trk></gpx>')), 'gpx');
  assert.equal(Parsers.sniff(enc('<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"></kml>')), 'kml');
  assert.equal(Parsers.sniff(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0])), 'zip');
});

test('sniff gir null for annet innhold', () => {
  for (const s of ['', 'Hei', 'A tekst uten spor', '<html><body></body></html>', '%PDF-1.4', 'dato;sted\n2020-01-01;X']) assert.equal(Parsers.sniff(enc(s)), null, s);
});
