// Sammenlign egne turer (#/sammenlign): tre turer fra samme sted på ulike dager i samme graf, kart og 3D, med tiden
// regnet fra avgangen og nøkkeltallene side om side. Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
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
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/logg'; });
  // Tre turer fra samme sted, på tre dager og med ulik lengde og klokkeslett
  const file = (d, h, minutes, seed) => ({ name: `sammenlign-${d}.igc`, mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ minutes, seed, t0: Date.UTC(2025, 5, d, h) }))) });
  await page.setInputFiles('#files', [file(3, 9, 20, 51), file(10, 12, 35, 52), file(17, 14, 15, 53)]);
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash === '#/turer');
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('fra turen åpnes sammenligningen med turen og de andre herfra, og tiden regnes fra avgang', async () => {
  const id = await page.evaluate(async () => (await Store.allFlights()).find((f) => f.date === '2025-06-10').id);
  await page.evaluate((i) => { location.hash = '#/tur/' + i; }, id);
  await page.locator('#cmpbtn').click();
  // Bare turen som fulgte sporet (3. juni, kortere samme vei) kommer med, ikke den nyeste herfra som gikk en annen vei
  await expect(page.locator('.cmptbl tbody tr')).toHaveCount(2, { timeout: 60_000 });
  expect(decodeURIComponent(await page.evaluate(() => location.hash))).toContain('t=' + id + ',');
  await expect(page.locator('.cmptbl')).toContainText('3. juni');
  await expect(page.locator('.cmptbl')).not.toContainText('17. juni');
  // Din tur er merket «Meg» i tabellen, og klokka står bare én gang
  await expect(page.locator('.cmptbl tbody tr').first()).toContainText('Meg · 10. juni');
  expect(await page.locator('.cmptbl tbody tr').first().innerText()).not.toMatch(/kl\. .*kl\. /);
  // Alle tre valgt for hånd
  const ids = await page.evaluate(async () => (await Store.allFlights()).sort((a, b) => (a.date < b.date ? 1 : -1)).map((f) => f.id));
  await page.evaluate((t) => { location.hash = '#/sammenlign?t=' + t.join(',') + '&sted='; }, [id, ...ids.filter((x) => x !== id)]);
  await expect(page.locator('.cmptbl tbody tr')).toHaveCount(3, { timeout: 60_000 });
  // Turen fra 10. juni er lengst, og flytiden dens er uthevet som best
  await expect(page.locator('.cmptbl tbody tr', { hasText: '10. juni' }).locator('.cmp-best').first()).toBeVisible();
  await expect(page.locator('#live')).toContainText('etter avgang');
  await expect(page.locator('#live b').first()).toHaveText('0:00:00');
  // Én tur slås av i tabellen: to igjen i lufta
  await page.locator('[data-d="2"]').uncheck();
  await expect(page.locator('#live')).toContainText('av 2');
});

test('velgeren bytter turer, og «Sammenlign valgte» krever minst to', async () => {
  await page.locator('#cmpchoose summary').click();
  // Dine turer herfra (turene på samme vei står i en egen liste under)
  const picks = page.locator('#cmpchoose > .cmp-list [data-pick]');
  await expect(picks).toHaveCount(3);
  await picks.nth(0).uncheck();
  await expect(page.locator('#cmpgo')).toBeEnabled();
  await picks.nth(1).uncheck();
  await expect(page.locator('#cmpgo')).toBeDisabled();
  await picks.nth(0).check();
  await page.locator('#cmpgo').click();
  await expect(page.locator('.cmptbl tbody tr')).toHaveCount(2, { timeout: 60_000 });
});

test('fra flystedet finnes sammenligningen av dine turer derfra', async () => {
  const site = await page.evaluate(async () => (await Store.allFlights()).find((f) => f.date === '2025-06-10').siteId);
  test.skip(!site, 'turene fikk ikke noe flysted');
  await page.evaluate((s) => { location.hash = '#/flysted/' + encodeURIComponent(s) + '?fane=stat'; }, site);
  await page.locator('#sttabs [data-tab="stat"]').click();
  await page.locator('#stcmp').click();
  await expect(page.locator('.cmptbl tbody tr')).toHaveCount(3, { timeout: 60_000 });
  await expect(page.locator('#baro')).toBeVisible();
});

test('på mobil går ikke siden utenfor skjermen', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.cmptbl tbody tr').first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 800 });
});
