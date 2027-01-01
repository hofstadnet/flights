// Sammenlign turer på samme rute (#/sammenlign, «Velg turer»): dine egne turer og klubbturer som fløy samme vei, også fra
// et annet startsted, kan velges, og turer i en annen retning er ikke med. Alle piloter, steder og spor er oppdiktede.
import { test, expect } from '@playwright/test';
import { track, igc, kml, START } from './fixtures.mjs';
import { resetData } from './reset.mjs';

let page, problems = [];
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage();
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/logg'; });
  const nordøst = [{ climbTo: 1800, glideKm: 4, bearing: 45 }], sørvest = [{ climbTo: 1800, glideKm: 4, bearing: 225 }];
  // To turer mot nordøst (den andre fra et sted 1,5 km unna), én mot sørvest, og en kort mot nordøst som landet
  // tidligere, på hver sin dag
  const file = (d, legs, offset, seed, minutes = 40) => ({ name: `rute-${d}.igc`, mimeType: 'application/octet-stream',
    buffer: Buffer.from(igc(track({ minutes, legs, offset, seed, t0: Date.UTC(2025, 5, d, 11) }))) });
  await page.setInputFiles('#files', [file(3, nordøst, [0, 0], 61), file(10, nordøst, [-1500, 0], 62), file(17, sørvest, [0, 0], 63), file(20, nordøst, [0, 0], 65, 20)]);
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash === '#/turer');
  // En klubbpilot på samme rute fra et oppdiktet startsted 1 km unna, og en som fløy samme retning langs en rygg 3 km lenger
  // nordvest (linjen fra analysen ligner, sporet gjør det ikke), begge med analysert spor
  const ext = kml(track({ minutes: 40, legs: nordøst, offset: [-300, -1000], seed: 64, t0: Date.UTC(2025, 5, 24, 12) }));
  const side = kml(track({ minutes: 40, legs: nordøst, offset: [2100, -2100], seed: 66, t0: Date.UTC(2025, 5, 25, 12) }));
  await page.evaluate(async ({ k, k2, s }) => {
    const m = (lat, n, e) => ({ lat: lat.lat + n / 111320, lon: lat.lon + e / (111320 * Math.cos((lat.lat * Math.PI) / 180)) });
    await Store.flSites.save([{ startId: '795001', countryId: '160', name: 'Ruteprøve', ...m(s, -300, -1000) }, { startId: '795002', countryId: '160', name: 'Sideprøve', ...m(s, 2100, -2100) }]);
    await Store.ext.import([{ extId: '7501', name: 'Test Rutepilot', flClub: 9905 }, { extId: '7502', name: 'Test Sidepilot', flClub: 9905 }],
      [{ tripId: '8501', pilotExtId: '7501', date: '2025-06-24', time: '12:00', durationSec: 2400, starts: 1, glider: 'Testvinge 3', cls: 'PG', takeoff: 'Ruteprøve', startId: '795001', hasTrack: true },
        { tripId: '8502', pilotExtId: '7502', date: '2025-06-25', time: '12:00', durationSec: 2400, starts: 1, glider: 'Testvinge 3', cls: 'PG', takeoff: 'Sideprøve', startId: '795002', hasTrack: true }]);
    await Store.ext.putTrack('8501', k);
    await Store.ext.putTrack('8502', k2);
    await Store.ext.putStats(ExtStats.V, [{ id: '8501', s: ExtStats.summary(Analysis.analyze(Parsers.parse('8501.kml', k))) }, { id: '8502', s: ExtStats.summary(Analysis.analyze(Parsers.parse('8502.kml', k2))) }]);
  }, { k: ext, k2: side, s: START });
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('samme rute viser dine turer og klubbpiloten som fløy samme vei, ikke turen i motsatt retning', async () => {
  const id = await page.evaluate(async () => (await Store.allFlights()).find((f) => f.date === '2025-06-03').id);
  await page.evaluate((i) => { location.hash = '#/sammenlign?t=' + encodeURIComponent(i) + '&sted='; }, id);
  // Turen og de to andre egne fyller sammenligningen. Ruta finnes når «Velg turer» åpnes.
  await expect(page.locator('.cmptbl tbody tr')).toHaveCount(3, { timeout: 60_000 });
  await page.locator('#cmpchoose summary').click();
  const route = page.locator('#cmproute');
  await expect(route.locator('[data-xpick="8501"]')).toHaveCount(1, { timeout: 60_000 });
  await expect(route).toContainText('Test Rutepilot');
  await expect(route).toContainText('10. juni');
  await expect(route).not.toContainText('17. juni');
  await expect(route).not.toContainText('Test Sidepilot');
  // Sidepiloten er med i det grove utvalget fra linjene i analysen, og faller ut først når sporene sammenlignes
  const rough = await page.evaluate(async (i) => (await Store.ext.routeFlights(Routes.encode(Routes.base(Routes.line((await Store.allFlights()).find((f) => f.id === i).stats)).pts))).flights.map((x) => x.trip), id);
  expect(rough).toContain('8502');
  await expect(route).toContainText('avvik');
  await expect(route.locator('label', { hasText: '20. juni' })).toContainText('landet tidligere');
});

test('klubbpiloten velges og sammenlignes i samme graf og tabell', async () => {
  await page.locator('#cmproute [data-xpick="8501"]').check();
  await page.locator('#cmpgo').click();
  await expect(page.locator('.cmptbl tbody tr', { hasText: 'Test Rutepilot' })).toHaveCount(1, { timeout: 60_000 });
  expect(decodeURIComponent(await page.evaluate(() => location.hash))).toContain('x=8501');
  await expect(page.locator('#live b').first()).toHaveText('0:00:00');
  // Ruta er der fortsatt når «Velg turer» åpnes igjen etter at sporene er lest
  await page.locator('#cmpchoose summary').click();
  await expect(page.locator('#cmproute [data-xpick="8501"]')).toBeChecked();
});

test('tursiden foreslår turene som fløy samme vei, og ett trykk sammenligner med de likeste', async () => {
  const id = await page.evaluate(async () => (await Store.allFlights()).find((f) => f.date === '2025-06-03').id);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.evaluate((i) => { location.hash = '#/tur/' + encodeURIComponent(i); }, id);
  const card = page.locator('#simroute');
  await expect(card.locator('.simtbl tr')).toHaveCount(3, { timeout: 60_000 });
  await expect(card).toContainText('Test Rutepilot');
  await expect(card).toContainText('10. juni');
  await expect(card).toContainText('landet tidligere');
  await expect(card).not.toContainText('17. juni');
  await expect(card).not.toContainText('Test Sidepilot');
  await expect(card.locator('.simtbl tr', { hasText: '10. juni' })).toContainText('Meg · ');
  await card.locator('#simtop').click();
  await expect(page.locator('.cmptbl tbody tr')).toHaveCount(4, { timeout: 60_000 });
  const hash = decodeURIComponent(await page.evaluate(() => location.hash));
  expect(hash).toContain('t=' + id + ',');
  expect(hash).toContain('x=8501');
});

test('«Sammenlign» på tursiden tar med de to likeste på samme vei, ikke de nyeste fra samme sted', async () => {
  const id = await page.evaluate(async () => (await Store.allFlights()).find((f) => f.date === '2025-06-03').id);
  await page.evaluate((i) => { location.hash = '#/tur/' + encodeURIComponent(i); }, id);
  await page.locator('#cmpbtn').click();
  await expect(page.locator('.cmptbl tbody tr')).toHaveCount(3, { timeout: 60_000 });
  // Den nyeste herfra (20. juni, kort) og turen motsatt vei (17. juni) er ikke blant de to likeste
  await expect(page.locator('.cmptbl')).not.toContainText('17. juni');
  await expect(page.locator('.cmptbl')).not.toContainText('20. juni');
  expect(decodeURIComponent(await page.evaluate(() => location.hash))).toContain('sted=');
});
