// API-tokener: grensene står under tokenene, og bruken i dag vises per token (beslutning 0017).
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

test('et nytt token viser grensene, og kall med det telles', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-user="kristoffer"]');
  await expect(page.locator('#app')).toBeVisible();
  await page.goto('/#/innstillinger');
  await expect(page.locator('#tklimits')).toContainText('120 ganger i minuttet');
  await page.fill('#tkname', 'Testklient');
  await page.click('#tknew');
  const token = await page.locator('#tkval').inputValue();
  expect(token).toMatch(/^fll_/);
  for (let i = 0; i < 2; i++) expect((await page.request.get('/api/v1/me', { headers: { Authorization: 'Bearer ' + token } })).status()).toBe(200);
  await page.reload();
  await expect(page.locator('#tklist tr', { hasText: 'Testklient' })).toContainText('2 kall i dag');
});
