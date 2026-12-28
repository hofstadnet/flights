// Fullskjerm for kartene på iPhone og iPad, der kortet fyller vinduet i stedet for ekte fullskjerm (pseudo-fs).
// Feilen på Konkurranser: inngangsanimasjonen på sidene (#view > *) ble stående med transform, og da ble kortet rundt
// kartet ramma for position: fixed. Kartet fylte bare kortet og ble klippet bort. Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
let ctx, page, problems = [];

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ userAgent: IPHONE, viewport: { width: 390, height: 700 }, hasTouch: true, serviceWorkers: 'block' });
  page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
});
test.afterAll(async () => { await ctx.close(); });

for (const [hash, map] of [['#/konkurranser', '#compmap'], ['#/flysteder', '#smap']]) {
  test(`fullskjerm på iPhone fyller hele vinduet: ${hash}`, async () => {
    problems = [];
    await page.evaluate((h) => { location.hash = h; }, hash);
    const btn = page.locator(`${map} .fsicon`);
    await expect(btn).toBeVisible();
    // Etter inngangsanimasjonen, som var det som stengte kartet inne
    await page.waitForTimeout(600);
    await btn.click();
    const box = page.locator('.pseudo-fs');
    await expect(box).toHaveCount(1);
    const r = await page.locator(map).boundingBox();
    expect(r.x).toBe(0);
    expect(r.width).toBe(390);
    expect(r.height).toBeGreaterThan(500);
    // Kartet er det øverste som vises midt i vinduet, ikke klippet bort av kortet
    expect(await page.evaluate((m) => document.elementFromPoint(195, 400)?.closest(m) != null, map)).toBe(true);
    await page.locator(`${map} .fsicon`).click();
    await expect(box).toHaveCount(0);
    expect(problems).toEqual([]);
  });
}
