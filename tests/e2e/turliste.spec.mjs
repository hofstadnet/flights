// Lange turlister i Turer: radene tegnes i sider på 100 (growRows i js/app/common.js), neste side kommer når du ruller
// ned, søket gjelder hele lista, og du kommer tilbake til samme rad fra en tur. Med flere tusen turer ble alle radene
// tegnet, og mobilen var opptatt i mange sekunder.
// Alle data er oppdiktede, og alt utenfor den lokale serveren svarer 404.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

const N = 230;
let page, problems = [];
const rows = () => page.locator('#list tbody tr');

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  // Turer uten spor, én per dag bakover fra 1. oktober 2025. Den eldste har et stedsnavn ingen andre har.
  await page.evaluate(async (n) => {
    const list = Array.from({ length: n }, (_, i) => {
      const date = new Date(Date.parse('2025-10-01') - i * 864e5).toISOString().slice(0, 10);
      return { id: 'lang-' + i, date, duration: 1200 + i, starts: 1, category: 'PG', visibility: 'privat', launchName: i === n - 1 ? 'Sjeldenbakken' : 'Prøvetoppen', createdAt: Date.now() };
    });
    await Promise.all(Array.from({ length: 6 }, async () => { while (list.length) await Store.putFlight(list.pop()); }));
    await Store.flush();
  }, N);
});
test.afterAll(async () => { await page?.close(); });

test('Turer viser de første 100 og henter neste side når du ruller ned', async () => {
  await page.goto('/#/turer');
  await expect(rows()).toHaveCount(100);
  await expect(page.locator('#sum')).toContainText(`${N} turer`);
  await expect(page.locator('.listmore')).toContainText(`100 av ${N}`);
  await page.locator('.listmore').scrollIntoViewIfNeeded();
  await expect(rows()).toHaveCount(200);
  await page.locator('.listmore').scrollIntoViewIfNeeded();
  await expect(rows()).toHaveCount(N);
  await expect(page.locator('.listmore')).toHaveCount(0);
});

test('Tilbake fra en tur står lista med like mange rader og samme rad på skjermen', async () => {
  const link = rows().nth(150).locator('a').first();
  await link.scrollIntoViewIfNeeded();
  const href = await link.getAttribute('href'), top = await link.evaluate((e) => Math.round(e.getBoundingClientRect().top));
  await link.click();
  await page.waitForURL(/#\/tur\//);
  await page.goBack();
  await expect(rows()).toHaveCount(N);
  await expect.poll(() => page.locator(`#list a[href="${href}"]`).first().evaluate((e) => Math.round(e.getBoundingClientRect().top))).toBe(top);
});

test('Søket gjelder hele lista, også turene som ikke er tegnet ennå', async () => {
  await page.goto('/#/oversikt');
  await page.goto('/#/turer');
  await expect(rows()).toHaveCount(100);
  await page.fill('#q', 'sjelden');
  await expect(rows()).toHaveCount(1);
  await expect(page.locator('#sum')).toContainText('1 tur');
  await expect(page.locator('.listmore')).toHaveCount(0);
  await page.fill('#q', '');
  await expect(rows()).toHaveCount(100);
  // «Vis 100 til» virker også uten å rulle
  await page.locator('.listmore button').click();
  await expect.poll(() => rows().count()).toBeGreaterThanOrEqual(200);
  expect(problems).toEqual([]);
});
