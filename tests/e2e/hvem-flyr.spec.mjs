// Hvem flyr hva (#/vinger/hvem): de mest flydde vingene og produsentene per klubb, med sammenligning, år og gren, og
// kortet med klubbene på modellsiden og produsentsiden. Oppdiktede klubber, piloter og turer.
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
const trip = (id, pilot, date, glider) => ({ tripId: id, pilotExtId: pilot, date, time: '12:00', durationSec: 3600, distanceKm: 20, takeoff: 'Prøvehammeren', startId: 9977001, cls: 'PG', starts: 1, glider });

test('hvem flyr hva: klubbene sammenlignes, og modellsiden og produsentsiden viser klubbene', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  await page.evaluate((t) => Store.ext.import([{ extId: 97701, name: 'Prøvepilot Epsilon', flClub: 9977 }, { extId: 97702, name: 'Prøvepilot Zeta', flClub: 9977 },
    { extId: 97703, name: 'Prøvepilot Eta', flClub: 9978 }], t), [
    trip(9770001, 97701, '2025-05-10', 'Ozone Rush 6'), trip(9770002, 97701, '2025-06-10', 'Ozone Rush 6'), trip(9770003, 97702, '2025-06-11', 'Nova Ion 7'),
    trip(9770004, 97703, '2024-06-11', 'Nova Ion 7'), trip(9770005, 97703, '2025-07-11', 'Nova Ion 7'), trip(9770006, 97703, '2025-07-12', 'Nova Ion 7'),
  ]);
  // Fra vingelista til Hvem flyr hva
  await page.evaluate(() => { location.hash = '#/vinger'; });
  await page.locator('a[href="#/vinger/hvem"]').click();
  await expect(page.locator('#view h1')).toContainText('Vinger › Hvem flyr hva');
  await expect(page.locator('[data-wlevel] button[data-v="klubb"]')).toHaveAttribute('aria-pressed', 'true');
  // Sammenligningen: modellene som rader, klubbene som kolonner, andelen av klubbens turer
  const ion = page.locator('#wcmp tbody tr', { has: page.locator('a[href="#/vinger/nova.ion-7"]') });
  await expect(ion.locator('td.r')).toHaveText('4');
  await expect(page.locator('#wcmp thead [data-wg]')).toHaveCount(2);
  // Klubben med flest turer står først og har de mest flydde
  const first = page.locator('#wgroups tbody tr').first();
  await expect(first.locator('td[data-l="Turer"]')).toHaveText('3');
  // Én klubb: alle vingene der med piloter og timer
  await page.locator('#wgroups tbody tr').nth(1).locator('[data-wg]').click();
  await expect(page.locator('#wfocus')).toBeVisible();
  const rush = page.locator('#wfocus tbody tr', { has: page.locator('a[href="#/vinger/ozone.rush-6"]') });
  await expect(rush.locator('td[data-l="Turer"]')).toHaveText('2');
  await expect(rush.locator('td[data-l="Piloter"]')).toHaveText('1');
  await expect(rush.locator('td[data-l="Andel"]')).toContainText('66,7');
  // Produsentene og ett år
  await page.locator('[data-wwhat] button[data-v="produsent"]').click();
  await expect(page.locator('#wcmp a[href="#/vinger/produsent/nova"]')).toBeVisible();
  await page.selectOption('#wyear', '2024');
  await expect(page.locator('#wgroups tbody tr')).toHaveCount(1);
  await expect(page.locator('#wgroups tbody tr td[data-l="Turer"]')).toHaveText('1');
  // Fylke, landsdel og land er der turen startet, for alle år: uten stedsnivåer på startstedet ennå er lista tom
  await page.locator('[data-wlevel] button[data-v="fylke"]').click();
  await expect(page.locator('#wyear')).toBeDisabled();
  await expect(page.locator('#wgroups')).toContainText('Ingen turer ennå');
  await page.locator('[data-wlevel] button[data-v="klubb"]').click();
  await page.selectOption('#wyear', '');
  // Valgene huskes
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
  await expect(page.locator('[data-wwhat] button[data-v="produsent"]')).toHaveAttribute('aria-pressed', 'true');
  // Modellsiden: klubbene som flyr vingen, med lenke til sammenligningen
  await page.evaluate(() => { location.hash = '#/vinger/nova.ion-7'; });
  const card = page.locator('.wwhere section', { hasText: 'Klubbene' });
  await expect(card.locator('tbody tr')).toHaveCount(2);
  await expect(card.locator('tbody tr').first().locator('td[data-l="Turer"]')).toHaveText('3');
  await expect(card.locator('tbody tr').first().locator('td[data-l="Piloter"]')).toHaveText('1');
  // Produsentsiden: klubbene summert over modellene
  await page.evaluate(() => { location.hash = '#/vinger/produsent/nova'; });
  await expect(page.locator('.wwhere section', { hasText: 'Klubbene' }).locator('tbody tr')).toHaveCount(2);
  // Fra klubben i kortet til sammenligningen med klubben valgt
  await page.locator('.wwhere section', { hasText: 'Klubbene' }).locator('tbody tr a').first().click();
  await expect(page.locator('#wfocus')).toBeVisible();
  expect(problems).toEqual([]);
});
