// Uten nett (beslutning 0045): Flylogg åpner uten dekning og viser egne turer slik de sist ble hentet, med tidspunktet,
// og ingenting kan lagres. Ved utlogging og når en annen bruker logger inn, er kopien borte.
// Alle data er oppdiktede, og alt utenfor den lokale serveren svarer 404.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

let ctx, page, problems = [];

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  ctx = await browser.newContext({ serviceWorkers: 'allow' });
  page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  // Uten nett feiler hentingene som siden prøver (kart, menyen), og det er ventet
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|Failed to fetch|NetworkError|fetch/i.test(m.text())) problems.push('console: ' + m.text()); });
  await ctx.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => Store.putFlight({ id: 'utennett1', date: '2024-08-10', duration: 1800, visibility: 'privat', launchName: 'Lagret start', category: 'PG', track: null, notes: '' }));
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await ctx.close(); });

test('turlista åpner uten nett, med tidspunktet den ble hentet, og kan ikke endres', async () => {
  // Service workeren styrer siden, og siden og turlista er hentet én gang med den
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto('/#/turer');
  await page.waitForFunction(() => window.Store?.me && navigator.serviceWorker.controller);
  await expect(page.locator('#view')).toContainText('Lagret start');
  await expect(page.locator('.offline-bar')).toHaveCount(0);
  // Kopien skrives like etter lagringen (js/store.js)
  await expect.poll(() => page.evaluate(async () => (await (await (await caches.open('flylogg-turer')).match('/turer'))?.text()) || '')).toContain('Lagret start');

  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.Store?.offline);
  await expect(page.locator('.offline-bar')).toContainText(/Uten nett\. Viser turene dine slik de var \d+\. \w+ kl\. \d\d:\d\d/);
  await expect(page.locator('#login')).toBeHidden();
  await expect(page.locator('#view')).toContainText('Lagret start');
  // Lagring sier fra i stedet for å late som
  const err = await page.evaluate(async () => { const f = await Store.getFlight('utennett1'); try { await Store.putFlight({ ...f, notes: 'endret' }); return null; } catch (e) { return e.message; } });
  expect(err).toMatch(/Uten nett/);

  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.offline-bar')).toContainText('Nettet er tilbake');
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
  await expect(page.locator('.offline-bar')).toHaveCount(0);
});

test('utlogging sletter kopien, så siden uten nett viser forsiden', async () => {
  const before = await page.evaluate(async () => (await (await caches.open('flylogg-turer')).keys()).length);
  expect(before).toBeGreaterThan(0);
  // Den felles utloggingen (fellespakken) leser lista over lagre som er om personen
  const reg = await page.evaluate(() => JSON.parse(localStorage.getItem('hn.lokalt.flylogg')));
  expect(reg.caches).toContain('flylogg-turer');
  // En lagring rett før utloggingen: kopien som venter på å skrives, skal ikke lage mellomlageret på nytt
  await page.evaluate(async () => { const f = await Store.getFlight('utennett1'); await Store.putFlight({ ...f, notes: 'rett før' }); Store.logout(); });
  await page.waitForFunction(() => window.Store && !window.Store.me && !document.querySelector('#login').hidden);
  await page.waitForTimeout(800); // lengre enn ventetiden i refreshCopy (300 ms)
  expect(await page.evaluate(() => caches.has('flylogg-turer'))).toBe(false);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.Store);
  await expect(page.locator('#app')).toBeHidden();
  expect(await page.evaluate(() => Store.offline)).toBeNull();
  await ctx.setOffline(false);
});
