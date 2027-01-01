// Produsentene i Klubb › Vinger: oversikten, siden for én produsent med logo, modeller og generasjoner, og lenkene
// mellom produsenten, modellene og generasjonene. Oppdiktede piloter og turer.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const watch = (page) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  return problems;
};
async function login(page, user) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store?.me);
}
const trip = (id, pilot, date, glider, sec, km) => ({ tripId: id, pilotExtId: pilot, date, time: '12:00', durationSec: sec, distanceKm: km, takeoff: 'Prøvehammeren', startId: 9976001, cls: 'PG', starts: 1, glider });

test('produsenten har egen side med logo, modellene og generasjonene, og lenker begge veier', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  await page.evaluate((t) => Store.ext.import([{ extId: 97601, name: 'Prøvepilot Gamma', flClub: 9976 }, { extId: 97602, name: 'Prøvepilot Delta', flClub: 9976 }], t), [
    trip(9760001, 97601, '2025-05-10', 'Ozone Rush 5', 3600, 30), trip(9760002, 97601, '2025-06-10', 'Ozone Rush 6', 5400, 55),
    trip(9760003, 97602, '2025-06-11', 'Nova Ion 7', 1800, 12),
  ]);
  // Oversikten: fra vingelista til produsentene
  await page.evaluate(() => { location.hash = '#/vinger'; });
  await expect(page.locator('#wl tr[data-href="#/vinger/ozone.rush-6"] td[data-l="Produsent"] a')).toHaveAttribute('href', '#/vinger/produsent/ozone');
  await page.locator('a[href="#/vinger/produsenter"]').click();
  const oz = page.locator('#ml tr[data-href="#/vinger/produsent/ozone"]');
  await expect(oz).toBeVisible();
  await expect(oz.locator('td[data-l="Land"]')).toHaveText('Frankrike');
  await expect(oz.locator('td[data-l="Turer"]')).toHaveText('2');
  await expect(oz.locator('td[data-l="I bruk"]')).toHaveText('2');
  await expect(oz.locator('.mlogo img')).toHaveAttribute('src', 'img/makers/ozone.png');
  // Logoen er lastet fra egen opprinnelse
  await expect.poll(() => oz.locator('.mlogo img').evaluate((i) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  // Produsenter uten logo står med navnet
  await page.fill('#mq', 'seedwings');
  await expect(page.locator('#ml tbody tr')).toHaveCount(2);
  await expect(page.locator('#ml .mlogo-text')).toHaveText('Seedwings');
  // Andre navn på samme produsent finnes i søket
  await page.fill('#mq', 'charly');
  await expect(page.locator('#ml tbody tr')).toHaveCount(1);
  await expect(page.locator('#ml tbody tr').first()).toContainText('Finsterwalder');
  await page.fill('#mq', '');
  await oz.locator('a.rowlink').click();
  // Siden for produsenten
  await expect(page.locator('#view h1')).toContainText('Vinger › Produsenter › Ozone');
  await expect(page.locator('.mhead')).toContainText('Frankrike');
  await expect(page.locator('#mkpi')).toContainText('Rush 6');
  const rush6 = page.locator('#mmodels tr[data-href="#/vinger/ozone.rush-6"]');
  await expect(rush6.locator('td[data-l="Turer"]')).toHaveText('1');
  await expect(rush6.locator('td[data-l="Generasjon"]')).toContainText('Rush');
  const fam = page.locator('#mfam .mfam', { hasText: 'Rush' }).first();
  await expect(fam.locator('a.chip[href="#/vinger/ozone.rush-5"]')).toBeVisible();
  // Norge/Norden/Verden huskes
  await page.locator('[data-mreg] button[data-v="norge"]').click();
  await expect(page.locator('[data-mreg] button[data-v="norge"]')).toHaveAttribute('aria-pressed', 'true');
  // Fra produsenten til modellen, og modellsiden har produsenten og generasjonene med forrige og neste
  await page.locator('[data-mreg] button[data-v="verden"]').click();
  await rush6.locator('a.rowlink').click();
  await expect(page.locator('#view h1')).toContainText('Vinger › Ozone › Rush 6');
  await expect(page.locator('#wmaker a.mname')).toHaveAttribute('href', '#/vinger/produsent/ozone');
  await expect(page.locator('#wmaker .chip.on')).toHaveText('Rush 6');
  await page.locator('#wmaker a', { hasText: '‹ Rush 5' }).click();
  await expect(page.locator('#view h1')).toContainText('Rush 5');
  await expect(page.locator('#wmaker a', { hasText: 'Rush 6 ›' })).toBeVisible();
  await page.locator('#view h1 a.crumb', { hasText: 'Ozone' }).click();
  await expect(page.locator('#view h1')).toContainText('Produsenter › Ozone');
  expect(problems).toEqual([]);
});
