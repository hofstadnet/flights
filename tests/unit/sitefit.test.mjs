// «Kan det passe nå?» på flystedsiden (public/js/sitefit.js), med oppdiktede timer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/format.js';
import '../../public/js/sitefit.js';

const { html, summary, history, historyText, span, dayName } = globalThis.SiteFit;
const NOW = Date.UTC(2026, 6, 1, 4); // 06 norsk tid
const hour = (h, state, extra = {}) => ({ valid: new Date(Date.UTC(2026, 6, 1, h)).toISOString().replace('.000Z', 'Z'), state, share: state === 'yes' ? 1 : state === 'maybe' ? 0.5 : 0,
  models: 2, wind_ms: 3, gust_ms: 6, dir_deg: 225, why: state === 'yes' ? null : 'gust', ...extra });
const LIM = { WIND_MAX: 6, GUST_MAX: 8, GUST_HARD: 10, RAIN_MM: 0.2, BASE_MARGIN: 200 };
const fit = (hours, verdict) => ({ limits: LIM, hours, verdict: { windows: [], reason: null, from: null, to: null, ...verdict } });
const dirs = (o) => { const a = new Array(16).fill(0); for (const [i, n] of Object.entries(o)) a[i] = n; return a; };

test('dagene og tidsrommet i norsk tid', () => {
  assert.equal(dayName(NOW + 3600e3, NOW), 'i dag');
  assert.equal(dayName(NOW + 864e5, NOW), 'i morgen');
  assert.equal(span({ from: '2026-07-02T09:00:00Z', to: '2026-07-02T13:00:00Z' }, NOW), 'i morgen 11–15');
});

test('kan passe: tidsrom og vind, aldri «trygt»', () => {
  const f = fit([hour(9, 'yes'), hour(10, 'yes', { wind_ms: 4, gust_ms: 7 }), hour(11, 'yes'), hour(12, 'no')], { state: 'yes', from: '2026-07-01T08:00:00Z', to: '2026-07-01T11:00:00Z' });
  const s = summary(f, NOW);
  assert.equal(s.title, 'Kan passe i dag 10–13');
  assert.equal(s.text, 'Vind fra SV 3–4 m/s, kast opp til 7.');
  const out = html(f, { now: NOW });
  assert.doesNotMatch(out, /trygt/i);
  assert.match(out, /ikke et klarsignal/);
  assert.doesNotMatch(out, /style=/);
  assert.equal((out.match(/class="st-fit-h /g) || []).length, 4);
});

test('kan være vanskelig og passer trolig ikke: med grunnen', () => {
  const m = summary(fit([hour(10, 'maybe'), hour(11, 'maybe')], { state: 'maybe', reason: 'gust', from: '2026-07-01T09:00:00Z', to: '2026-07-01T11:00:00Z' }), NOW);
  assert.equal(m.title, 'Kan være vanskelig i dag 11–13');
  assert.match(m.text, /Mest fordi kraftige kast\.$/);
  const n = summary(fit([hour(10, 'no', { why: 'dir' })], { state: 'no', reason: 'dir' }), NOW);
  assert.equal(n.title, 'Passer trolig ikke de neste to døgnene');
  assert.equal(n.text, 'Mest fordi vinden kommer fra en retning det ikke startes i her.');
  assert.equal(summary(fit([], { state: 'no', reason: 'dark' }), NOW).text, 'Ingen timer med dagslys de neste to døgnene.');
});

test('startene i klubbsporene mot retningen i varselet, bare med nok starter', () => {
  // SV er sektor 10; naboene 9 og 11 teller med
  const h = history(dirs({ 9: 5, 10: 20, 11: 5, 2: 70 }), 225);
  assert.deepEqual(h, { n: 100, share: 0.3, dir: 'SV' });
  assert.equal(historyText(h), '30 % av 100 starter i klubbsporene gikk mot SV, som vinden i varselet.');
  assert.match(historyText(history(dirs({ 2: 99, 10: 1 }), 225)), /^Få starter her i den retningen: 1 %/);
  assert.equal(history(dirs({ 10: 5 }), 225), null, 'for få');
  assert.equal(history(null, 225), null);
  const out = html(fit([hour(9, 'yes'), hour(10, 'yes'), hour(11, 'yes')], { state: 'yes', from: '2026-07-01T08:00:00Z', to: '2026-07-01T11:00:00Z' }), { dirs: dirs({ 10: 30 }), now: NOW });
  assert.match(out, /100 % av 30 starter/);
});

test('tekst fra svaret escapes', () => {
  const out = html(fit([hour(10, 'no', { why: '<img src=x>' })], { state: 'no', reason: '<script>' }), { now: NOW });
  assert.ok(!out.toLowerCase().includes("<script") && !out.toLowerCase().includes("<img"), "ingen HTML fra svaret");
});

test('treffsikkerheten til nå står som én setning, og før noe er målt sier den at det måles', () => {
  const { trackText } = globalThis.SiteFit;
  assert.match(trackText(null), /sammenlignes etter hvert/);
  const z = { days: 0, measured: 0, windy: 0, flown: 0 };
  const tr = { windy_ms: 8, gusty_ms: 12, leads: { 0: { yes: z, maybe: z, no: z }, 1: { yes: { days: 20, measured: 12, windy: 1, flown: 6 }, maybe: { ...z, days: 5, flown: 1 }, no: { ...z, days: 9, flown: 1 } } } };
  assert.equal(trackText(tr), 'Til nå, for alle flystedene: kvelden før sa det «kan passe» 20 dager, og 1 av 12 med måling hadde målt vind over 8 m/s eller kast over 12 m/s. Av 8 dager det ble fløyet, fikk 1 «passer trolig ikke».');
});

test('egne startsteder: retningene fra appen først, ellers fra klubbsporene, ellers ingen', () => {
  const { ownSectors, ownText } = globalThis.SiteFit;
  assert.deepEqual(ownSectors({ N: 1, SW: 2, E: 0 }, null), { sectors: [{ from: 338, to: 23 }, { from: 203, to: 248 }], source: 'app' });
  const dirs = Array(16).fill(0); dirs[10] = 30; dirs[11] = 2; dirs[0] = 8;
  assert.deepEqual(ownSectors({}, dirs), { sectors: [{ from: 349, to: 11 }, { from: 214, to: 236 }], source: 'tracks', n: 40 });
  assert.equal(ownSectors(null, Array(16).fill(1)), null, 'under 20 starter');
  assert.equal(ownSectors(null, null), null);
  assert.equal(ownText({ near_km: 3.2 }, 'tracks'), 'Eget startsted: varselet er for et punkt 3,2 km unna, og retningene er startene i klubbsporene.');
  const out = globalThis.SiteFit.html({ ...JSON.parse(JSON.stringify(globalThis.__fitSample || {})), hours: [], verdict: { state: 'no', reason: 'dir', windows: [] }, limits: {}, near_km: 3.2 }, { own: 'app' });
  assert.match(out, /punkt 3,2 km unna, og retningene er retningene som fulgte med stedet/);
});
