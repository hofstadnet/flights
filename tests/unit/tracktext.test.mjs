// Sporet slik andre får det (shareTrack i src/tracktext.js): samme punkter som originalen, og ingenting annet fra fila.
// Alle spor, navn og steder er oppdiktede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import { shareTrack } from '../../src/tracktext.js';

globalThis.window = globalThis;
globalThis.DOMParser = DOMParser;
await import('../../public/js/parsers.js');
const { Parsers } = globalThis;

const SPOR = {
  'IGC med hoder, kommentarer og signatur': ['a.igc', ['AXYZ123HEMMELIG', 'HFDTEDATE:150725,01', 'HFPLTPILOTINCHARGE:Hemmelig Pilot', 'HFGTYGLIDERTYPE:Hemmelig 3', 'HFFTYFRTYPE:Hemmelig', 'I013638FXA',
    'B1000006030000N01015000EV0101001020009', 'B1000006030000N01015000EA0101001020009', 'B1000016030100N01015100EA-010001021009', 'EHEMMELIG', 'LXYZHEMMELIG', 'GHEMMELIG'].join('\r\n')],
  'IGC med kort datohode': ['a.IGC', 'AXYZ\nHPDTE150725\nB2359596030000S01015000WA0000000500\nB0000016030000S01015000WA0000000500\n'],
  GPX: ['a.gpx', `<?xml version="1.0"?><gpx creator="Hemmelig"><metadata><author><name>Hemmelig</name></author></metadata><trk><name>Hemmelig</name><desc>Hemmelig</desc><trkseg>
    <trkpt lat="60.5" lon="10.25"><ele>1020.5</ele><time>2025-07-15T10:00:00Z</time><extensions><id>Hemmelig</id></extensions></trkpt>
    <trkpt lon='-10.26' lat='-60.51'><time>2025-07-15T10:00:01.500Z</time></trkpt><trkpt lat="60.52" lon="10.27"/></trkseg></trk></gpx>`],
  'GPX med rute': ['a.gpx', '<gpx><rte><name>Hemmelig</name><rtept lat="60.5" lon="10.25"><ele>1</ele><name>Hemmelig</name></rtept></rte></gpx>'],
  'KML med gx:Track': ['a.kml', `<kml xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>Hemmelig</name><Placemark><gx:Track><when>2025-07-15T10:00:00Z</when><when>2025-07-15T10:00:01Z</when>
    <gx:coord>10.25 60.5 1000</gx:coord><gx:coord>10.26 60.51 1001</gx:coord><ExtendedData>Hemmelig</ExtendedData></gx:Track></Placemark></Document></kml>`],
  'KML fra GpsDump med FsInfo': ['a.kml', `<kml><Document><name>Hemmelig</name><Placemark><name>Hemmelig trekant</name><LineString><coordinates>1,1,1 2,2,2 3,3,3 4,4,4</coordinates></LineString></Placemark>
    <Placemark><name>Tracklog</name><Metadata><FsInfo pilot="Hemmelig" time_of_first_point="2025-07-15T10:00:00Z" instrument="Hemmelig"><SecondsFromTimeOfFirstPoint>0 5</SecondsFromTimeOfFirstPoint><PressureAltitude>990 991</PressureAltitude></FsInfo></Metadata>
    <LineString><coordinates>10.25,60.5,1000 10.26,60.51,1001</coordinates></LineString></Placemark></Document></kml>`],
  'KML fra GpsDump med tid i beskrivelsen': ['a.kml', `<kml><Document><description>Pilot Hemmelig
    Date 2025-07-15 Start/finish 10:00:00 - 10:00:10</description><Placemark><name>Tracklog</name><LineString><coordinates>10.25,60.5,1000 10.26,60.51,1001 10.27,60.52,1002</coordinates></LineString></Placemark></Document></kml>`],
  'IGC med blanke og ugyldige høyder': ['a.igc', 'HFDTE150725\r\nB1000006030000N01015000EA     01020\r\nB1000016030000N01015000EA 1010  990\r\nB1000026030000N01015000EAx1010-0012\r\n'],
  'GPX med kommentar og punktum sist i tallet': ['a.gpx', '<gpx><trkseg><!-- <trkpt lat="1" lon="2"></trkpt> Hemmelig --><trkpt lat="60." lon="10.5"><ele>100.</ele></trkpt><trkpt lat="61" lon="11"/></trkseg></gpx>'],
  'KML med tom tid': ['a.kml', '<kml xmlns:gx="http://www.google.com/kml/ext/2.2"><gx:Track><when/><when>2025-07-15T10:00:01Z</when><when>2025-07-15T10:00:02Z</when><gx:coord>10 60 1</gx:coord><gx:coord>10. 61. 2</gx:coord><gx:coord>10 62 3</gx:coord></gx:Track></kml>'],
  'KML med CDATA og ugyldige verdier': ['a.kml', `<kml><Document><Placemark><name><![CDATA[Tracklog]]></name><FsInfo time_of_first_point="2025-07-15T10:00:00Z"><SecondsFromTimeOfFirstPoint>0 5 9</SecondsFromTimeOfFirstPoint><PressureAltitude>1 NaN 3</PressureAltitude></FsInfo>
    <LineString><coordinates>10.,60.5,1000 11,abc,900 10.1,60.6,900 10.2,60.7,800</coordinates></LineString></Placemark></Document></kml>`],
  'KML med bare en linje': ['a.kml', '<kml><Document><name>2025-07-15T10:00:00Z Hemmelig, Hemmelig 3, </name><Placemark><LineString><coordinates>\n10.25,60.5 10.26,60.51,5\n</coordinates></LineString></Placemark></Document></kml>'],
};

for (const [hva, [name, text]] of Object.entries(SPOR)) {
  test(`delt spor: ${hva} gir de samme punktene, uten resten av fila`, () => {
    const d = shareTrack('tur1', name, text);
    const a = Parsers.parse(name, text).points, b = Parsers.parse(d.name, d.text).points;
    assert.ok(a.length > 0);
    assert.deepEqual([...b], [...a]);
    assert.deepEqual([b.exactTime, b.approxTime], [a.exactTime, a.approxTime]);
    assert.doesNotMatch(d.text, /hemmelig/i);
    assert.equal(d.name, 'tur1.' + name.toLowerCase().split('.').pop());
  });
}

test('delt spor: tekst i felt for tall og tid tas ikke med, og ukjente filtyper deles ikke', () => {
  const g = shareTrack('t', 'a.gpx', '<gpx><trkpt lat="60" lon="10"><ele>Hemmelig</ele><time>Hemmelig</time></trkpt><trkpt lat="Hemmelig" lon="10"/></gpx>');
  assert.match(g.text, /<trkpt lat="60" lon="10"><\/trkpt>/);
  assert.doesNotMatch(g.text, /Hemmelig/);
  assert.doesNotMatch(shareTrack('t', 'a.kml', '<kml><gx:Track><when>Hemmelig</when><gx:coord>10 60 Hemmelig</gx:coord></gx:Track></kml>').text, /Hemmelig/);
  assert.equal(shareTrack('t', 'a.txt', 'Hemmelig'), null);
  assert.equal(shareTrack('t', 'uten endelse', 'Hemmelig'), null);
});

test('delt spor: store og ødelagte filer leses i én gjennomgang', () => {
  const t0 = Date.now();
  for (const [name, bit] of [['a.kml', '<Placemark><coordinates>'], ['a.kml', '<gx:Track><when>'], ['a.gpx', '<trkpt lat="1" lon="1"><time>'], ['a.igc', 'B120000'], ['a.kml', '<description>Start/finish'], ['a.kml', '<!--'], ['a.gpx', '<![CDATA[']]) shareTrack('t', name, bit.repeat(100000));
  const digits = '1'.repeat(1e6) + 'x';
  shareTrack('t', 'a.kml', `<coordinates>${digits}</coordinates>`);
  shareTrack('t', 'a.gpx', `<trkpt lat="1" lon="1"><ele>${digits}</ele></trkpt>`);
  assert.ok(Date.now() - t0 < 5000);
});
