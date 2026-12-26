// Serverens egen lesing av sporet og grensene for tallene på en tur (src/trackcheck.js). Oppdiktede spor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import { trackPoints, trackSummary, sumText, sumOf, capFlight } from '../../src/trackcheck.js';

globalThis.window = globalThis;
globalThis.DOMParser = DOMParser;
await import('../../public/js/parsers.js');
const { Parsers } = globalThis;

const b = (sec, lat, lon, fix = 'A') => {
  const hms = [sec / 3600, (sec / 60) % 60, sec % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join('');
  const dm = (v, w) => { const a = Math.abs(v), d = Math.floor(a); return String(d).padStart(w, '0') + String(Math.round((a - d) * 60000)).padStart(5, '0'); };
  return `B${hms}${dm(lat, 2)}N${dm(lon, 3)}E${fix}0100001000`;
};
// 10 km nordover på 1000 s (0,0899 grader), ett punkt i sekundet
const IGC = ['AXXX', 'HFDTEDATE:150725', ...Array.from({ length: 1001 }, (_, i) => b(36000 + i, 60 + (i * 10000) / 111195 / 1000, 10))].join('\r\n');

test('serveren leser de samme punktene som nettleseren i IGC, KML og GPX', () => {
  const kml = '<kml><Document><Placemark><name>Tracklog</name><Metadata><FsInfo time_of_first_point="2025-07-15T10:00:00Z"><SecondsFromTimeOfFirstPoint>0 5</SecondsFromTimeOfFirstPoint></FsInfo></Metadata><LineString><coordinates>10,60,900 10.1,60.1,950</coordinates></LineString></Placemark></Document></kml>';
  const gx = '<kml xmlns:gx="http://www.google.com/kml/ext/2.2"><Placemark><gx:Track><when>2025-07-15T10:00:00Z</when><when>2025-07-15T10:00:05Z</when><gx:coord>10.1 60.1 900</gx:coord><gx:coord>10.2 60.2 950</gx:coord></gx:Track></Placemark></kml>';
  const gpx = '<gpx><trk><trkseg><trkpt lat="60.1" lon="10.1"><time>2025-07-15T10:00:00Z</time></trkpt><trkpt lon="10.2" lat="60.2"/></trkseg></trk></gpx>';
  for (const [name, text] of [['a.igc', IGC], ['a.kml', kml], ['b.kml', gx], ['a.gpx', gpx]]) {
    const ours = trackPoints(name, text).map((p) => [p.t, +p.lat.toFixed(6), +p.lon.toFixed(6)]);
    const theirs = Parsers.parse(name, text).points.map((p) => [p.t, +p.lat.toFixed(6), +p.lon.toFixed(6)]);
    assert.deepEqual(ours, theirs, name);
  }
});

test('sammendraget: antall punkter, tid og lengde, og et GPS-hopp teller ikke', () => {
  const s = trackSummary('a.igc', IGC);
  assert.equal(s.n, 1001);
  assert.equal(s.sec, 1000);
  assert.ok(Math.abs(s.km - 10) < 0.05, 'km ' + s.km);
  const jump = IGC.replace(b(36500, 60 + 5 / 111.195, 10), b(36500, 61.5, 10));
  assert.ok(Math.abs(trackSummary('a.igc', jump).km - 10) < 0.1, 'hoppet til 61,5 grader telles ikke');
  assert.deepEqual(sumOf(sumText(s)), s);
  assert.deepEqual(sumOf(sumText({ n: 3, sec: null, km: 1.5 })), { n: 3, sec: null, km: 1.5 });
  assert.equal(sumOf('tull'), null);
  assert.deepEqual(trackSummary('a.kml', 'ikke et spor'), { n: 0, sec: null, km: 0 });
});

const ekte = () => ({ duration: 1000, starts: 1, stats: { trackLength: 10000, straight: 9990, maxDist: 9990, glideKm: 9, maxAlt: 1100, takeoffAlt: 1000, landingAlt: 900, score: { km: 9.99, points: 9.99, leonardo: 14.98 } } });

test('grenser: en ekte tur endres ikke, verken med eller uten spor', () => {
  for (const sum of [trackSummary('a.igc', IGC), null]) {
    const f = ekte();
    assert.deepEqual(capFlight(f, sum), []);
    assert.deepEqual(f, ekte());
  }
  const trekant = { stats: { trackLength: 10000, score: { km: 19.5, points: 27.3, leonardo: 39 } } };
  assert.deepEqual(capFlight(trekant, trackSummary('a.igc', IGC)), [], 'en trekant kan være nesten dobbelt så lang som sporet');
});

test('grenser: oppdiktede tall fjernes og navnes, og turen beholder resten', () => {
  const sum = trackSummary('a.igc', IGC);
  const f = { ...ekte(), duration: 360000, starts: 1.5, stats: { ...ekte().stats, trackLength: 50000, maxAlt: 99999, score: { km: 9999, points: 9999 } } };
  assert.deepEqual(capFlight(f, sum).sort(), ['duration', 'starts', 'stats.maxAlt', 'stats.score', 'stats.trackLength']);
  assert.deepEqual([f.duration, f.starts, f.stats.trackLength, f.stats.maxAlt, f.stats.score], [null, 1, null, null, null]);
  assert.equal(f.stats.takeoffAlt, 1000, 'resten står');
  // Uten spor gjelder de faste grensene
  const u = { stats: { score: { km: 1200 } } };
  assert.deepEqual(capFlight(u, null), ['stats.score']);
  // XC-poeng som ikke stemmer med distansen
  const p = { stats: { score: { km: 10, points: 20 } } };
  assert.deepEqual(capFlight(p, sum), ['stats.score']);
  const l = { stats: { score: { km: 10, points: 10, leonardo: 30 } } };
  assert.deepEqual(capFlight(l, sum), ['stats.score']);
});

test('spor uten sluttmerker leses like raskt som andre, og hele punkter er med', () => {
  const n = 4e6;
  for (const [name, tag] of [['a.gpx', '<trkpt lat="1" lon="1">'], ['a.kml', '<Placemark '], ['a.kml', '<Placemark>'], ['a.kml', '<coordinates>']]) {
    const text = tag.repeat(Math.ceil(n / tag.length)), t = performance.now();
    assert.deepEqual(trackPoints(name, text), [], tag);
    assert.ok(performance.now() - t < 3000, `${tag}: ${Math.round(performance.now() - t)} ms`);
  }
  const gpx = '<gpx><trkpt lat="60" lon="10"><ele>1</ele></trkpt><trkpt lat="61" lon="11"/><trkpt lat="62" lon="12">';
  assert.deepEqual(trackPoints('a.gpx', gpx).map((p) => p.lat), [60, 61]);
});
