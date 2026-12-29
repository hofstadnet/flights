// Samme flytur i loggen (en venns fil, importert for hånd) og hos kilden under et annet navn skal bare vises én gang i
// «I lufta samtidig» og i dagsvisningen, og aldri som en annen pilot på sin egen tur. Funnet i drift 28.12.2026.
// Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';
import { track, igc, kml, START } from './fixtures.mjs';

test.beforeAll(() => resetData());
test.describe.configure({ mode: 'serial' });

const DATE = '2025-08-03', T0 = Date.UTC(2025, 7, 3, 10, 0, 0);
const legs = [{ climbTo: 2000, glideKm: 5, bearing: 45 }];
const mine = track({ t0: T0, minutes: 90, legs, seed: 11 });
const friend = track({ t0: T0 + 60000, minutes: 80, legs, seed: 12, offset: [200, 100] });
// Flyr i samme gaggle: tar av og lander nesten samtidig med vennen, men er ikke samme tur
const gaggle = track({ t0: T0 + 80000, minutes: 80, legs, seed: 13, offset: [350, 250] });
let page, problems = [];

const ext = (tripId, extId, pts) => ({ tripId, pilotExtId: extId, date: DATE, time: new Date(pts[0].t + 2 * 3600000).toISOString().slice(11, 16),
  durationSec: Math.round((pts.at(-1).t - pts[0].t) / 1000), starts: 1, distanceKm: 10, glider: 'Testvinge 2', cls: 'PG', takeoff: 'Teststart', hasTrack: true });

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('lite3d', '1'));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  // Kilden har vennen med mellomnavn og gaggle-piloten
  await page.evaluate(async ({ flights, tracks }) => {
    await Store.ext.import([{ extId: '830001', name: 'Prøve D. Venn', club: 'Testklubb' }, { extId: '830002', name: 'Prøve Gaggle', club: 'Testklubb' }], flights);
    for (const [id, k] of Object.entries(tracks)) await Store.ext.putTrack(id, k);
  }, { flights: [ext('930001', '830001', friend), ext('930002', '830002', gaggle)], tracks: { 930001: kml(friend), 930002: kml(gaggle) } });
  // Loggen har min tur og vennens fil uten mellomnavnet
  await page.evaluate(() => { location.hash = '#/logg'; });
  await page.setInputFiles('#files', [
    { name: '2025-08-03-meg.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(mine)) },
    { name: '2025-08-03-venn.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(friend, { pilot: 'Prøve Venn' })) },
  ]);
  await page.locator('#saveAll').click();
  // Flere filer lagres og fører til turlista
  await expect.poll(() => page.evaluate(() => Store.allFlights().then((l) => l.filter((f) => f.date === '2025-08-03').length)), { timeout: 60_000 }).toBe(2);
});
test.afterAll(() => page.close());
test.beforeEach(() => { problems = []; });

const names = async () => {
  await page.waitForFunction(() => !document.querySelector('.comp') || document.getElementById('compwait'), null, { timeout: 30_000, polling: 100 }).catch(() => {});
  await page.waitForFunction(() => document.querySelector('.comp') && !document.getElementById('compwait'), null, { timeout: 120_000, polling: 500 });
  return page.evaluate(() => [...document.querySelectorAll('.comp b')].map((b) => b.textContent));
};
const idOf = async (me) => { const l = await page.evaluate(() => Store.allFlights().then((x) => x.map((f) => ({ date: f.date, id: f.id, me: f.pilot?.me, name: f.pilot?.name })))); const f = l.find((x) => x.date === '2025-08-03' && (x.name === 'Prøve Venn') !== me); if (!f) throw new Error(JSON.stringify(l)); return f.id; };

test('min tur: vennen står én gang selv om turen finnes både i loggen og hos kilden', async () => {
  await page.evaluate((id) => { location.hash = '#/tur/' + id; }, await idOf(true));
  const l = await names();
  expect(l.filter((n) => /Venn/.test(n)), 'vennen').toHaveLength(1);
  expect(l).toContain('Prøve Gaggle');
  expect(problems).toEqual([]);
});

test('vennens tur hos kilden: vennen står ikke som en annen pilot på sin egen tur', async () => {
  await page.evaluate(() => { location.hash = '#/turer'; });
  await page.evaluate(() => { location.hash = '#/tur/x-930001'; });
  const l = await names();
  expect(l.filter((n) => /Venn/.test(n))).toEqual([]);
  expect(l).toContain('Prøve Gaggle');
  expect(problems).toEqual([]);
});

test('dagsvisningen tegner vennen én gang', async () => {
  await page.evaluate(() => { location.hash = '#/dag/2025-08-03'; });
  await page.waitForFunction(() => /Prøve Venn/.test(document.getElementById('view').textContent) && /Gaggle/.test(document.getElementById('view').textContent), null, { timeout: 120_000, polling: 500 });
  const txt = await page.evaluate(() => document.getElementById('view').innerText);
  // Hver pilot står like mange ganger (forklaringen, tabellen, pilotlista): vennen én gang, ikke to under ulike navn
  const count = (re) => (txt.match(re) || []).length;
  expect(count(/Prøve D\. Venn/g)).toBe(0);
  expect(count(/Prøve Venn/g)).toBe(count(/Prøve Gaggle/g));
  expect(problems).toEqual([]);
});
