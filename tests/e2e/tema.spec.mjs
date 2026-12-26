// Mørk visning er standard, valget huskes, og valget fra en annen side på domenet (hn_visning) går foran.
// Lenkene til de andre sidene står i menyene. Ingen innlogging trengs.
import { test, expect } from '@playwright/test';

test('mørk visning uten valg, og et eget valg beholdes', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // Den som valgte lyst før, beholder det
  await page.evaluate(() => localStorage.setItem('flylogg.theme', JSON.stringify('light')));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('valget deles med de andre sidene gjennom hn_visning', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => Theme.set('light'));
  const c = (await context.cookies()).find((x) => x.name === 'hn_visning');
  expect(c?.value).toBe('light');
  expect(c.sameSite).toBe('Lax');
  // En annen side setter mørkt: det går foran det som er lagret her
  await context.addCookies([{ name: 'hn_visning', value: 'dark', url: page.url() }]);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // Ukjente verdier ses bort fra
  await context.addCookies([{ name: 'hn_visning', value: 'lilla', url: page.url() }]);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('forsiden lenker til Været, Status og Hofstad.NET', async ({ page }) => {
  await page.goto('/');
  const sites = page.locator('.pub-sites a');
  await expect(sites).toHaveText(['Været', 'Status', 'Hofstad.NET']);
  await expect(sites.first()).toHaveAttribute('href', 'https://wx.hofstad.net/');
});
