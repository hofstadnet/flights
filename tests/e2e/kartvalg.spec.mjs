// Samme kartoppsett på alle kartene i Flylogg som i Været (standardLayers i public/js/app/layers.js): én knapp «Lag»
// som åpner et panel med Bakgrunn (Kart eller Flyfoto), kartets egne lag og Luftrom, og fullskjerm. På smal skjerm
// kommer panelet opp nedenfra. Kartet for en oppgave sjekkes i oppgaver.spec.mjs, som har en oppgave. Oppdiktede data,
// ingen nettverk utenfor siden.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

test.describe.configure({ mode: 'serial' });
let ctx, page, problems = [];
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
});
test.afterAll(async () => { await ctx.close(); });

const chips = async (m) => (await m.locator('.lp-chip').allTextContents()).map((x) => x.trim().replace(/^✓/, ''));

for (const [hash, map] of [['#/kart', '#kmap'], ['#/flysteder', '#smap'], ['#/konkurranser', '#compmap'], ['#/klubb', '#cmap'], ['#/startsteder', '#tmap']]) {
  test(`kartet har «Lag» med Kart og Flyfoto, luftrom og fullskjerm: ${hash}`, async () => {
    problems = [];
    await page.evaluate((h) => { location.hash = h; }, hash);
    const m = page.locator(map);
    await expect(m).toBeVisible();
    await expect(m.locator('.leaflet-control-layers')).toHaveCount(0);
    const btn = m.locator('.lp-btn');
    await expect(btn).toHaveText('Lag');
    await expect(m.locator('.lp-box')).toBeHidden();
    await btn.click();
    await expect(m.locator('.lp-box')).toBeVisible();
    expect(await chips(m)).toEqual(expect.arrayContaining(['Topokart', 'Flyfoto', 'Luftrom']));
    await expect(m.locator('.lp-chip', { hasText: 'Topokart' })).toHaveAttribute('aria-pressed', 'true');
    await m.locator('.lp-close').click();
    await expect(m.locator('.lp-box')).toBeHidden();
    await expect(m.locator('.fsicon')).toHaveCount(1);
    expect(problems).toEqual([]);
  });
}

test('bakgrunnen byttes til Flyfoto, luftrommet slås av og på, og panelet kommer nedenfra på mobil', async () => {
  problems = [];
  await page.evaluate(() => { location.hash = '#/kart'; });
  const m = page.locator('#kmap');
  await m.locator('.lp-btn').click();
  await m.locator('.lp-chip', { hasText: 'Flyfoto' }).click();
  await expect(m.locator('.lp-chip', { hasText: 'Flyfoto' })).toHaveAttribute('aria-pressed', 'true');
  await expect(m.locator('.lp-chip', { hasText: 'Topokart' })).toHaveAttribute('aria-pressed', 'false');
  await expect(m.locator('.topo-tiles')).toHaveCount(0);
  const as = m.locator('.lp-chip', { hasText: 'Luftrom' });
  await expect(as).toHaveAttribute('aria-pressed', 'false');
  await as.click();
  await expect(as).toHaveAttribute('aria-pressed', 'true');
  await as.click();
  await expect(as).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 390, height: 800 });
  const box = await m.locator('.lp-box').boundingBox(), mb = await m.boundingBox();
  expect(Math.abs(box.y + box.height - (mb.y + mb.height))).toBeLessThan(2);
  expect(Math.abs(box.width - mb.width)).toBeLessThan(2);
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(problems).toEqual([]);
});
