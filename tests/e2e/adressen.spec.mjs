// Det man velger på siden, står i adressen, så den kan deles og står igjen etter «last på nytt», og en pilot man ikke
// kan se, gir en forklaring i stedet for en død side. Funn fra brukertesten av den samlede siden. Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

async function login(page, user) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store?.me);
}

test('filtrene på Turer står i adressen og brukes når siden åpnes fra den', async ({ page }) => {
  await login(page, 'kristoffer');
  await page.evaluate(() => { location.hash = '#/turer'; });
  await expect(page.locator('#fc')).toBeVisible();
  await page.locator('#fc').selectOption('SPG');
  await page.locator('#q').fill('fjell');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/turer?q=fjell&fc=SPG');
  await page.reload();
  await expect(page.locator('#fc')).toHaveValue('SPG');
  await expect(page.locator('#q')).toHaveValue('fjell');
  // Tøm filtrene: adressen blir som før
  await page.locator('#fc').selectOption('');
  await page.locator('#q').fill('');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/turer');
});

test('fanen på flystedet står i adressen', async ({ page }) => {
  await login(page, 'kristoffer');
  await page.evaluate(() => {
    Store.LS.set('sites', [...Store.LS.get('sites', []), { site: 'adressetoppen', siteName: 'Adressetoppen', lat: 61.21, lon: 10.41, ele: 700, source: 'eget', custom: true, kind: 'launch', main: true }]);
  });
  await page.goto('/#/flysted/adressetoppen?fane=info');
  await expect(page.locator('#st-info')).toBeVisible();
  await page.locator('#sttabs [data-tab="stat"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/flysted/adressetoppen?fane=statistikk');
  await page.reload();
  await expect(page.locator('#st-stat')).toBeVisible();
  await expect(page.locator('#st-info')).toBeHidden();
});

test('en pilot man ikke kan se, gir en forklaring og vei videre', async ({ page }) => {
  await login(page, 'gjest');
  await page.evaluate(() => { location.hash = '#/piloter/finnes-ikke'; });
  await expect(page.locator('#view')).toContainText('viser ikke statistikken sin for deg');
  await expect(page.locator('#view a', { hasText: 'Til turene' })).toHaveAttribute('href', '#/turer');
  // Svarer ikke serveren, kan det prøves igjen
  await page.route('**/api/pilots/feil-hos-serveren', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Noe gikk galt"}' }));
  await page.evaluate(() => { location.hash = '#/piloter/feil-hos-serveren'; });
  await expect(page.locator('#view')).toContainText('Kunne ikke hente piloten nå');
  await expect(page.locator('#pretry')).toBeVisible();
});

test('svarer ikke startstedsdatabasen, sier Flysteder det og kan prøve igjen', async ({ page }) => {
  await login(page, 'kristoffer');
  let fail = true;
  await page.route(/\/api\/flsites\?all=1/, (route) => (fail ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Intern feil"}' }) : route.fallback()));
  await page.evaluate(() => { location.hash = '#/flysteder'; });
  await expect(page.locator('#sprog')).toContainText('kunne ikke hentes');
  await expect(page.locator('#sprog button')).toHaveText('Prøv igjen');
  fail = false;
  await page.locator('#sprog button').click();
  await expect(page.locator('#sprog')).toBeHidden();
});
