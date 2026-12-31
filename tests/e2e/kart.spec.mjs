// Kart (#/kart): startstedene hentes for utsnittet og samles når kartet er zoomet ut, turene står per startsted, og
// sporene vises når de er slått på og få turer er i utsnittet. Trykk på et startsted gir et kort med «Åpne startstedet»,
// dobbeltklikk åpner det. Oppdiktede steder og turer.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { d1, resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const HOME = { lat: 66.31, lon: 14.11, alt: 700 }; // langt fra de andre testene, ikke et ekte startsted

test('kartet starter ved turene, viser sporene når de slås på, og samler startstedene når det zoomes ut', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  // Mange startsteder i et felt, og ett ved turene
  const sites = Array.from({ length: 450 }, (_, i) => ({ startId: String(791000 + i), countryId: '160', name: 'Kartfelt ' + i, lat: 64 + (i % 30) * 0.02, lon: 12 + Math.floor(i / 30) * 0.02 }));
  sites.push({ startId: '791999', countryId: '160', name: 'Kartnabben', lat: 66.33, lon: 14.15 });
  sites.push({ startId: '791998', countryId: '160', name: 'Kartknausen', lat: 66.29, lon: 14.05 });
  expect((await page.evaluate((s) => Store.flSites.save(s), sites)).saved).toBe(452);
  // Startretningen fra kilden for Kartnabben; Kartknausen har ingen og får ingen vifte
  d1(`UPDATE fl_sites SET details = '{"fields":{},"directions":["SW","W"]}' WHERE start_id = '791999'`);
  await page.evaluate(() => { location.hash = '#/logg'; });
  await page.setInputFiles('#files', [0, 1].map((i) => ({ name: `kart${i}.igc`, mimeType: 'application/octet-stream',
    buffer: Buffer.from(igc(track({ start: HOME, minutes: 30, seed: 300 + i, t0: Date.UTC(2025, 5, 10 + i, 10) }))) })));
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur'));

  // Klubbturer fra kilden ved Kartknausen: eieren ser dem i «Alle turer», i samme tall som turene i Flylogg
  await page.evaluate(() => Store.ext.import([{ extId: 79301, name: 'Kartpilot En', flClub: 9793 }, { extId: 79302, name: 'Kartpilot To', flClub: 9793 }],
    [1, 2, 3].map((i) => ({ tripId: 7930000 + i, pilotExtId: 79300 + (i % 2) + 1, date: '2025-06-0' + i, time: '12:00', durationSec: 1200, distanceKm: 2,
      takeoff: 'Kartknausen', startId: 791998, cls: 'PG', starts: 1 }))));
  await page.goto('/#/kart');
  await expect(page.locator('#view h1')).toHaveText('Kart');
  await expect(page.locator('.side [data-nav="kart"]')).toHaveAttribute('aria-current', 'page');
  // Klubbens område: rundt startstedet med flest turer, med de to turene. Sporene er av og hentes ikke før de slås på.
  const trackCalls = [];
  page.on('request', (r) => { if (/\/api\/tracks\//.test(r.url())) trackCalls.push(r.url()); });
  await expect(page.locator('#kmap .kfl')).toHaveCount(2);
  await expect(page.locator('#kmap .kfl', { hasText: '3' })).toHaveAttribute('title', /Kartknausen: 3 turer \(3 klubbturer\)/);
  await expect(page.locator('#kmap .kfl', { hasText: '2' })).toHaveAttribute('title', /2 turer/);
  await expect(page.locator('#ktrk')).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(400); // etter flyttet: ingen spor hentet
  await expect(page.locator('#kmap path.leaflet-interactive')).toHaveCount(0);
  expect(trackCalls).toEqual([]);
  await page.locator('#ktrk').click();
  await expect(page.locator('#ktrk')).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/#\/kart\?spor=1$/);
  await expect(page.locator('#kmap path.leaflet-interactive')).toHaveCount(2);
  expect(trackCalls.length).toBe(2);
  // Tallet sier hvilke turer det teller, og startretningen vises bare for stedet som har en
  await expect(page.locator('#kwhat')).toHaveText('(dine, delte og klubbturene, alle år)');
  await expect(page.locator('#kmap')).toHaveAttribute('data-retninger', '1');
  // Startstedet ved turene, med vårt navn i lista over steder i utsnittet
  const near = await page.evaluate(() => Store.flSites.box([66.2, 14, 66.4, 14.3], 11));
  expect(near.sites.map((x) => x.name)).toContain('Kartnabben');
  expect(near.sites.find((x) => x.name === 'Kartnabben').dirs).toEqual(['SW', 'W']);
  expect(near.sites.find((x) => x.name === 'Kartknausen').dirs).toBeUndefined();
  // Hele Norge: feltet er samlet i grupper med antall, og ingen spor
  await page.locator('#karea').selectOption('norge');
  await expect(page).toHaveURL(/#\/kart\?omrade=norge&spor=1$/);
  await expect(page.locator('#kmap .kcl').first()).toBeVisible();
  await expect(page.locator('#kmap path.leaflet-interactive')).toHaveCount(0);
  await expect(page.locator('#kmap')).toHaveAttribute('data-retninger', '0'); // zoomet ut: ingen vifter
  const counted = await page.$$eval('#kmap .kcl', (l) => l.reduce((s, x) => s + Number(x.textContent.replace(/\s/g, '')), 0));
  expect(counted).toBeGreaterThan(100);
  // Året med turene
  await page.locator('#kyear').selectOption('2025');
  await expect(page.locator('#kmap .kfl').first()).toBeVisible();
  await expect(page.locator('#kwhat')).toHaveText('(dine, delte og klubbturene, 2025)');
  await page.locator('#kvis [data-vis="mine"]').click();
  await expect(page.locator('#kwhat')).toHaveText('(dine turer, 2025)');
  expect(problems).toEqual([]);
});

test('trykk på et startsted gir kortet med «Åpne startstedet», og dobbeltklikk åpner det', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/kart'; });
  const knaus = page.locator('#kmap .kfl', { hasText: '3' });
  await knaus.click();
  const pop = page.locator('#kmap .kpop');
  await expect(pop.locator('b')).toHaveText('Kartknausen');
  await expect(pop.getByRole('link', { name: 'Åpne startstedet' })).toHaveAttribute('href', '#/flysted/fl-791998?fane=info');
  await pop.getByRole('button', { name: 'Zoom inn' }).click();
  await expect(pop).toHaveCount(0);
  await knaus.click();
  await pop.getByRole('link', { name: 'Åpne startstedet' }).click();
  await expect(page).toHaveURL(/#\/flysted\/fl-791998/);
  await page.goBack();
  await expect(page.locator('#view h1')).toHaveText('Kart');
  await page.locator('#kmap .kfl', { hasText: '3' }).dblclick();
  await expect(page).toHaveURL(/#\/flysted\/fl-791998/);
  expect(problems).toEqual([]);
});

test('Kart står i «Mer» på mobil', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.locator('#tabmore').click();
  await page.locator('#moremenu [data-nav="kart"]').click();
  await expect(page.locator('#view h1')).toHaveText('Kart');
  await expect(page.locator('#kmap')).toBeVisible();
  await ctx.close();
});

test('Flysteder og Kart er to faner på samme sted', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/flysteder'; });
  await expect(page.locator('.pagetabs .tab.active')).toHaveText('Flysteder');
  await page.locator('.pagetabs a', { hasText: 'Kart' }).click();
  await expect(page.locator('#view h1')).toHaveText('Kart');
  await expect(page.locator('.pagetabs .tab.active')).toHaveText('Kart');
  await page.locator('.pagetabs a', { hasText: 'Flysteder' }).click();
  await expect(page.locator('#view h1')).toHaveText('Flysteder');
  expect(problems).toEqual([]);
});
