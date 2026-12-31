// Samme kartoppsett på alle kartene i Flylogg (standardLayers i public/js/app/layers.js): bakgrunnen Kart eller Flyfoto i
// lagvalget, Luftrom der kartet viser et område, og fullskjerm. Før hadde bare noen av kartene flyfoto og luftrom.
// Kartet for en oppgave sjekkes i oppgaver.spec.mjs, som har en oppgave. Oppdiktede data, ingen nettverk utenfor siden.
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

for (const [hash, map, airspace] of [['#/kart', '#kmap', true], ['#/flysteder', '#smap', true], ['#/konkurranser', '#compmap', true],
  ['#/klubb', '#cmap', true], ['#/startsteder', '#tmap', true]]) {
  test(`kartet har Kart og Flyfoto, luftrom og fullskjerm: ${hash}`, async () => {
    problems = [];
    await page.evaluate((h) => { location.hash = h; }, hash);
    const m = page.locator(map);
    await expect(m).toBeVisible();
    const ctl = m.locator('.leaflet-control-layers');
    await expect(ctl).toHaveCount(1);
    // Lagvalget lukket eller åpent: navnene står i lista uansett
    const names = await ctl.locator('label').allTextContents();
    expect(names.map((x) => x.trim())).toEqual(expect.arrayContaining(['Topokart', 'Flyfoto', ...(airspace ? ['Luftrom'] : [])]));
    await expect(m.locator('.fsicon')).toHaveCount(1);
    expect(problems).toEqual([]);
  });
}
