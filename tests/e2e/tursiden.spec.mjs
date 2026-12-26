// Tursiden på smal og bred skjerm: valgene for 3D og kartet. Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

let page, problems = [], flightHash;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage();
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/logg'; });
  await page.setInputFiles('#files', { name: 'tursiden.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ minutes: 20, seed: 41, t0: Date.UTC(2025, 7, 2, 10) }))) });
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
  flightHash = await page.evaluate(() => location.hash);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('på mobil ligger valgene for 3D bak «Visning», på PC står de i linja', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  const btn = page.locator('.vizoptbtn');
  await expect(btn).toBeVisible();
  await expect(page.locator('#tex')).toBeHidden();
  await expect(page.locator('.viz .fsbtn')).toBeVisible();
  // 3D, Kart, Visning og Fullskjerm står på én linje
  const tops = await page.$$eval('.viz-tabs > .tab, .viz-tabs > .vizoptbtn, .viz-tabs > .fsbtn', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }));
  expect(tops).toHaveLength(4);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(6);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#tex')).toBeVisible();
  await page.selectOption('#tex', 'topo');
  await btn.click();
  await expect(page.locator('#tex')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(btn).toBeHidden();
  await expect(page.locator('#tex')).toBeVisible();
  await expect(page.locator('#tex')).toHaveValue('topo');
});

test('loggboka står øverst på turen, og «Endre» folder ut skjemaet der', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate((h) => { location.hash = '#/turer'; setTimeout(() => { location.hash = h; }); }, flightHash);
  const top = page.locator('#logtop');
  await expect(top).toBeVisible();
  await expect(top.locator('summary')).toContainText('Ingen notat ennå');
  // Over 3D-kartet
  const [ty, vy] = await Promise.all([top.boundingBox(), page.locator('.viz').boundingBox()]).then((b) => b.map((x) => x.y));
  expect(ty).toBeLessThan(vy);
  await expect(page.locator('#lb')).toBeHidden();
  await page.locator('#editbtn').click();
  await expect(page.locator('#lb textarea[name="notes"]')).toBeVisible();
  await page.fill('#lb textarea[name="notes"]', 'Prøvenotat fra toppen');
  await page.locator('#lb button.primary').click();
  await expect(page.locator('#logtop .saved')).toHaveText('✓ Lagret');
  await expect(page.locator('#logtop summary')).toContainText('Prøvenotat fra toppen');
  expect(await page.locator('#lb').count(), 'skjemaet finnes bare én gang').toBe(1);
  await page.setViewportSize({ width: 1000, height: 700 });
});
