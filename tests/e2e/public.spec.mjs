// Forsiden og personvernsiden uten innlogging, og veien inn og tilbake (beslutning 0006).
// Lokalt viser forsiden testbrukerne i stedet for Google. Lenken til Google finnes likevel, og testes her.
import { test, expect } from '@playwright/test';

// Alt som ikke går til den lokale serveren, svarer 404, så testene er uavhengige av nett.
async function offline(p) {
  await p.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
}
// Feil i konsollen og ukjente unntak. 401 fra /api/me uten innlogging er ventet og telles ikke.
function watch(p) {
  const problems = [];
  p.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  return problems;
}

test('forsiden vises uten innlogging, med innlogging og lenke til personvern', async ({ page }) => {
  const problems = watch(page);
  await offline(page);
  await page.goto('/#/statistikk');
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('#app')).toBeHidden();
  await expect(page.locator('#login h1')).toHaveText('Flyloggen for paragliding og speedflying');
  await expect(page.locator('.pub-feature h2')).toHaveCount(4);
  // Innloggingen starter bak Access. Lokalt vises testbrukerne i stedet.
  await expect(page.locator('#login-google')).toHaveAttribute('href', '/api/login');
  await expect(page.locator('#login-dev')).toBeVisible();
  await expect(page.locator('.pub-nav a[aria-current="page"]')).toHaveText('Forside');

  await page.locator('.pub-nav a', { hasText: 'Personvern' }).click();
  await expect(page).toHaveURL(/\/personvern$/);
  await expect(page.locator('h1')).toHaveText('Personvern i Flylogg');
  await expect(page.locator('.pub-nav a[aria-current="page"]')).toHaveText('Personvern');
  await expect(page.locator('.pub-text h2')).toHaveCount(10);

  await page.locator('.pub-nav a', { hasText: 'Forside' }).click();
  await expect(page.locator('#login')).toBeVisible();
  expect(problems).toEqual([]);
});

test('/api/login sender tilbake til forsiden', async ({ request }) => {
  const r = await request.get('/api/login', { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  expect(r.headers().location).toBe('/');
  expect(r.headers()['cache-control']).toBe('no-store');
});

test('etter innloggingen åpnes siden man var på, og sidemenyen lenker til personvern', async ({ page }) => {
  const problems = watch(page);
  await offline(page);
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  // Slik lenken til Google husker siden før Access tar over
  await page.evaluate(() => sessionStorage.setItem('flylogg.next', '#/utstyr'));
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('gjest', 'Test'))]);
  await page.waitForFunction(() => location.hash === '#/utstyr');
  await expect(page.locator('#app')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('flylogg.next'))).toBeNull();
  const link = page.locator('.side-foot a');
  await expect(link).toHaveAttribute('href', '/personvern');
  await expect(link).toHaveAttribute('target', '_blank');
  expect(problems).toEqual([]);
});
