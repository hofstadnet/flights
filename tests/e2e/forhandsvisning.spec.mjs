// Turer i ny fane og forhåndsvisning av en tur når musa holdes over lenken (js/app/preview.js). Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

let page, problems = [], flightHash;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/logg'; });
  await page.setInputFiles('#files', { name: 'forhandsvisning.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ minutes: 30, seed: 7, t0: Date.UTC(2025, 6, 3, 11) }))) });
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
  flightHash = await page.evaluate(() => location.hash);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

const toTrips = async () => {
  await page.evaluate(() => { location.hash = '#/turer'; });
  await expect(page.locator(`#view tr[data-href="${flightHash}"]`)).toBeVisible();
};

test('musa over turen viser kort med kart, høydeprofil, nøkkeltall og «Ny fane»', async () => {
  await toTrips();
  const row = page.locator(`#view tr[data-href="${flightHash}"]`);
  await row.locator('td').nth(4).hover();
  const card = page.locator('.tprev');
  await expect(card).toBeVisible();
  await expect(card.locator('.tprev-kpis')).toContainText('Flytid');
  await expect(card.locator('.tprev-svg .l')).toHaveCount(1);
  await expect(card.locator('.tprev-map .leaflet-overlay-pane path')).not.toHaveCount(0);
  await expect(card.locator('.tprev-tab')).toHaveAttribute('href', flightHash);
  await expect(card.locator('.tprev-tab')).toHaveAttribute('target', '_blank');
  // Kortet ligger innenfor vinduet
  const b = await card.boundingBox();
  expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(1280);
  expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThanOrEqual(800);
  // Musa kan gå over i kortet uten at det forsvinner, og Esc lukker det
  await card.locator('.tprev-tab').hover();
  await page.waitForTimeout(400);
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
});

test('kortet forsvinner når musa går et annet sted', async () => {
  await toTrips();
  await page.locator(`#view tr[data-href="${flightHash}"] td`).nth(4).hover();
  await expect(page.locator('.tprev')).toBeVisible();
  await page.mouse.move(5, 790);
  await expect(page.locator('.tprev')).toBeHidden();
});

test('Ctrl-klikk og midtklikk på raden åpner turen i ny fane, vanlig klikk i samme', async () => {
  await toTrips();
  const cell = page.locator(`#view tr[data-href="${flightHash}"] td`).nth(4);
  for (const how of [{ modifiers: ['ControlOrMeta'] }, { button: 'middle' }]) {
    const [tab] = await Promise.all([page.context().waitForEvent('page'), cell.click(how)]);
    await tab.waitForLoadState('domcontentloaded');
    expect(new URL(tab.url()).hash).toBe(flightHash);
    await tab.close();
    expect(await page.evaluate(() => location.hash)).toBe('#/turer');
  }
  await cell.click();
  await page.waitForFunction((h) => location.hash === h, flightHash);
});

test('på berøringsskjerm kommer ikke kortet', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
  const p = await ctx.newPage();
  await p.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await p.goto('/#/turer');
  await expect(p.locator(`#view tr[data-href="${flightHash}"]`)).toBeVisible();
  await p.locator(`#view tr[data-href="${flightHash}"] td`).first().hover();
  await p.waitForTimeout(700);
  await expect(p.locator('.tprev')).toHaveCount(0);
  await ctx.close();
});
