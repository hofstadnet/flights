// Milepæler på Oversikt og klubbens timemål på Klubb. Alle data er oppdiktede, og alt utenfor den lokale serveren svarer 404.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

let page, problems = [];
async function go(hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction(() => document.querySelector('#view h1'), null, { timeout: 15_000 });
  await page.waitForTimeout(400);
}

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
  // Tolv turer på en time de siste tolv dagene, på fem oppdiktede startsteder uten posisjon. Alle i år, så timemålet
  // på Klubb (bare for inneværende år) vises også de første dagene i januar.
  await page.evaluate(async () => {
    const jan1 = Date.UTC(new Date().getUTCFullYear(), 0, 1);
    for (let i = 0; i < 12; i++) {
      const date = new Date(Math.max(jan1, Date.now() - (i + 1) * 864e5)).toISOString().slice(0, 10);
      await Store.putFlight({ id: 'e2e-mil-' + i, date, duration: 3600, starts: 1, category: 'PG', visibility: 'offentlig', launchName: 'Prøvetopp ' + (i % 5), siteId: 'egen-e2e-mil-' + (i % 5), createdAt: Date.now() });
    }
  });
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => {
  await page.evaluate(async () => {
    for (let i = 0; i < 12; i++) await Store.deleteFlight('e2e-mil-' + i).catch(() => {});
    const { club } = await Store.club.get();
    await Store.club.save({ name: club.name, short: club.short, goalHours: null });
  });
  await page.close();
});

test('Oversikt viser milepælene som er nådd, med lenke til turen, og de nærmeste med framdrift', async () => {
  await go('#/oversikt');
  const m = page.locator('.miles');
  await expect(m.locator('h2')).toHaveText('Milepæler');
  await expect(m.locator('.miles-done li').first()).toContainText('10 turer');
  await expect(m.locator('.miles-done')).toContainText('10 timer i lufta');
  await m.locator('.miles-done li a').first().click();
  await expect(page).toHaveURL(/#\/tur\/e2e-mil-/);
  await go('#/oversikt');
  const bars = page.locator('.miles-next progress');
  await expect(bars).toHaveCount(3);
  await expect(page.locator('.miles-next')).toContainText('5 av 10 startsteder');
});

test('eieren setter et timemål for klubben, og Klubb viser hvor langt klubben er kommet', async () => {
  await go('#/klubb');
  await page.locator('#cedit').click();
  await page.locator('#cform input[name="goal"]').fill('40');
  await page.locator('#cform button.primary').click();
  await expect.poll(() => page.evaluate(() => Store.club.get().then((c) => c.club.goalHours))).toBe(40);
  await go('#/klubb');
  const k = page.locator('.kpi', { hasText: 'Flytid' });
  await expect(k.locator('progress.goal')).toHaveAttribute('max', '40');
  await expect(k).toContainText('mål 40 t');
  // Et ugyldig mål avvises av serveren
  const status = await page.evaluate(() => Store.club.get().then(({ club }) => Store.club.save({ name: club.name, short: club.short, goalHours: 2.5 }).then(() => 200, (e) => e.status)));
  expect(status).toBe(400);
});
