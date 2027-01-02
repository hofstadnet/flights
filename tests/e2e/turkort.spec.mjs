// Turer som kort (Turer › Mine, «Kort / Tabell», js/app/tripcards.js). Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

let page, problems = [], flightHash;
const HAND = 'e2e-kort-hand';
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/logg'; });
  await page.setInputFiles('#files', { name: 'kort.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ minutes: 40, seed: 11, t0: Date.UTC(2025, 6, 4, 11) }))) });
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
  flightHash = await page.evaluate(() => location.hash);
  // En tur ført for hånd, uten spor: to starter og halvannen time
  await page.evaluate((id) => Store.putFlight({ id, date: '2025-05-10', duration: 5400, starts: 2, category: 'PG', visibility: 'privat', launchName: 'Prøvetoppen', createdAt: Date.now() }), HAND);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('«Kort» viser turene som kort med kart og høydeprofil, og turer uten spor med flytiden', async () => {
  await page.evaluate(() => { location.hash = '#/turer'; });
  await expect(page.locator(`#view tr[data-href="${flightHash}"]`)).toBeVisible();
  await page.locator('#fview button[data-fv="kort"]').click();
  await expect(page.locator('#fview button[data-fv="kort"]')).toHaveAttribute('aria-pressed', 'true');
  const trk = page.locator(`.fcard.trk:has(a[href="${flightHash}"])`);
  await expect(trk).toBeVisible();
  await expect(trk.locator('.fcard-map .leaflet-overlay-pane path')).not.toHaveCount(0);
  await expect(trk.locator('.fcard-svg .l')).toHaveCount(1);
  await expect(trk.locator('.fcard-kpis')).toContainText('Flytid');
  const hand = page.locator(`.fcard.hand:has(a[href="#/tur/${HAND}"])`);
  await expect(hand.locator('.fcard-plate b')).toHaveText('1 t 30 min');
  await expect(hand.locator('.fcard-plate span')).toHaveText('2 starter');
  await expect(hand.locator('.fcard-tag')).toHaveText('Ført for hånd');
  await expect(hand).not.toContainText(/mangler/i);
  // Kortene har ikke forhåndsvisningen over seg: de viser kartet selv
  const bb = await hand.locator('.fcard-plate').boundingBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await page.waitForTimeout(700);
  await expect(page.locator('.tprev:visible')).toHaveCount(0);
});

test('valget huskes, sorteringen virker, og et klikk på kortet åpner turen', async () => {
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/turer'; });
  await expect(page.locator('.fcard')).toHaveCount(2);
  await page.locator('#csort').selectOption('date:1');
  await expect(page.locator('.fcard').first()).toHaveClass(/hand/);
  await page.locator('#csort').selectOption('date:-1');
  await expect(page.locator('.fcard').first()).toHaveClass(/trk/);
  await page.locator('.fcard.hand').click();
  await page.waitForFunction((h) => location.hash === h, `#/tur/${HAND}`);
  // Tilbake i tabellen
  await page.evaluate(() => { location.hash = '#/turer'; });
  await page.locator('#fview button[data-fv="tabell"]').click();
  await expect(page.locator(`#view tr[data-href="${flightHash}"]`)).toBeVisible();
  await expect(page.locator('.fcard')).toHaveCount(0);
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).flightView)).toBe('tabell');
});
