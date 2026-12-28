// API-tokener: nye lages i Konto › Tokener (beslutning 0037). Innstillinger lenker dit, og Flylogg lager ingen nye.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

test('nye tokener lages i Konto, og API-et her lager ingen', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-user="kristoffer"]');
  await expect(page.locator('#app')).toBeVisible();
  await page.goto('/#/innstillinger');
  await expect(page.locator('#view a', { hasText: 'Åpne Konto › Tokener' })).toHaveAttribute('href', 'konto/tokener');
  await expect(page.locator('#tknew')).toHaveCount(0);
  // Ingen gamle tokener: lista vises ikke
  await expect(page.locator('#tklist')).toBeHidden();
  const r = await page.evaluate(async () => {
    const res = await fetch('api/tokens', { method: 'POST', headers: { 'X-Flylogg': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Testklient', days: 30 }) });
    return { status: res.status, body: await res.json() };
  });
  expect(r.status).toBe(410);
  expect(r.body.error).toContain('konto/tokener');
});
