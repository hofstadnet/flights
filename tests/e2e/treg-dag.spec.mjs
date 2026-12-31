// Funnet i testen før produksjon (31.12.2026): på tregt nett var dagsvisningen en tom side i mange sekunder, fordi den
// henter kalenderen, sporene og klubbturene etter hverandre før noe vises. Nå står det «Henter dagen …» imens.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

test('dagsvisningen sier at den henter mens nettet er tregt', async ({ page }) => {
  await page.goto('/'); await page.click('[data-user="kristoffer"]'); await expect(page.locator('#app')).toBeVisible();
  let answer; const wait = new Promise((r) => { answer = r; });
  await page.route('**/api/ext/days', async (r) => { await wait; await r.continue(); });
  await page.goto('/#/dag/2025-07-15');
  await expect(page.locator('#view [role=status]')).toHaveText('Henter dagen …');
  answer();
  await expect(page.locator('#view h1')).toContainText('2025');
  await expect(page.locator('#view')).not.toContainText('Henter dagen …');
});
