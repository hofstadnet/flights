// Bildene på klubbturene (beslutning 0049): bildeikonet i turlistene, bildet på tursiden i to størrelser, og stort ved
// trykk. Alle piloter, turer og bilder er oppdiktede (bildet tegnes i nettleseren).
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());
test.describe.configure({ mode: 'serial' });

let page, problems = [];

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('lite3d', '1'));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(async () => {
    await Store.ext.page({ kind: 'clubs', countryId: '160', html: "<table><tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=9976'>Bildeklubben</a></td><td bgcolor='white'>2</td></tr></table>" });
    const pilots = [{ extId: 97601, name: 'Prøvepilot Foto', flClub: 9976 }, { extId: 97602, name: 'Prøvepilot Uten', flClub: 9976 }];
    const trips = [
      { tripId: 9760001, pilotExtId: 97601, date: '2025-06-20', time: '12:00', durationSec: 1800, distanceKm: 4, takeoff: 'Bildeheia', startId: 9976001, cls: 'PG', starts: 1, photo: true },
      { tripId: 9760002, pilotExtId: 97602, date: '2025-06-19', time: '13:00', durationSec: 1200, distanceKm: 2, takeoff: 'Bildeheia', startId: 9976001, cls: 'PG', starts: 1 },
      { tripId: 9760003, pilotExtId: 97601, date: '2025-06-18', time: '14:00', durationSec: 900, distanceKm: 1, takeoff: 'Bildeheia', startId: 9976001, cls: 'PG', starts: 1, photo: true },
    ];
    await Store.ext.import(pilots, trips);
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: 'x', extClub: '9976' });
  });
});
test.afterAll(async () => {
  await page.evaluate(() => Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: 'fl', extClub: '' }));
  await page.close();
});

test('bokmerket får turene med bilde, og siden lagrer to mindre størrelser', async () => {
  expect(await page.evaluate(() => Store.ext.missingPhotos())).toEqual(['9760001', '9760003']);
  // Et stort «mobilbilde» tegnet i nettleseren, slik bokmerket sender det fra kilden
  const r = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 3200; c.height = 2400;
    const g = c.getContext('2d'); g.fillStyle = '#3a7bd5'; g.fillRect(0, 0, 3200, 2400); g.fillStyle = '#ffd34d'; g.fillRect(400, 300, 1200, 900);
    const buf = await (await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9))).arrayBuffer();
    const { photoSizes, savePhoto } = await import('./js/app/photos.js');
    const s = await photoSizes(buf);
    await savePhoto('9760001', buf);
    // Tekst fra kilden (f.eks. en feilside) er ikke noe bilde: turen merkes, så den ikke hentes igjen
    await savePhoto('9760003', new TextEncoder().encode('<html>').buffer);
    return { big: [s.big.w, s.big.h], small: [s.small.w, s.small.h], left: await Store.ext.missingPhotos() };
  });
  expect(r.big).toEqual([1600, 1200]);
  expect(r.small).toEqual([480, 360]);
  expect(r.left).toEqual([]);
});

test('turlistene har et bildeikon uten tekst på turene med bilde', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => { location.hash = '#/klubb/2025'; });
  const rows = page.locator('#xrecentt tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator('svg.photo-ic')).toHaveCount(1);
  await expect(rows.nth(0).locator('svg.photo-ic')).toHaveAttribute('aria-label', 'Har bilde');
  await expect(rows.nth(1).locator('svg.photo-ic')).toHaveCount(0);
  await expect(rows.nth(2).locator('svg.photo-ic')).toHaveCount(1); // merket hos kilden, selv om bildet ikke kom
  // Ikonet er ikke tekst i cellen
  expect(await rows.nth(0).locator('td').first().innerText()).not.toMatch(/bilde/i);
  // Pilotsiden har det samme
  await page.evaluate(() => { location.hash = '#/klubbpiloter/fl-97601'; });
  await expect(page.locator('#ptrips tbody tr').first().locator('svg.photo-ic')).toHaveCount(1);
});

test('tursiden viser det lille bildet, og stort ved trykk', async () => {
  await page.evaluate(() => { location.hash = '#/tur/x-9760001'; });
  const img = page.locator('figure.trip-photo img');
  await expect(img).toHaveCount(1);
  await expect(img).toHaveAttribute('width', '480');
  await expect.poll(() => img.evaluate((e) => e.complete && e.naturalWidth)).toBe(480);
  await expect(page.locator('figure.trip-photo figcaption')).toContainText('Prøvepilot Foto');
  await img.click();
  const lb = page.locator('dialog#st-lb');
  await expect(lb).toBeVisible();
  await expect.poll(() => lb.locator('img').evaluate((e) => e.complete && e.naturalWidth)).toBe(1600);
  await page.keyboard.press('Escape');
  // En tur med bildeikon, der bildet ikke kunne hentes: ingen tomme bilder
  await page.evaluate(() => { location.hash = '#/tur/x-9760003'; });
  await expect(page.locator('#view h1')).toContainText('Bildeheia');
  await expect(page.locator('#view .card', { hasText: 'Fra ' })).toHaveCount(1);
  await expect(page.locator('figure.trip-photo')).toHaveCount(0);
  await expect(page.locator('#view')).not.toContainText('har lagt et bilde');
  expect(problems).toEqual([]);
});
