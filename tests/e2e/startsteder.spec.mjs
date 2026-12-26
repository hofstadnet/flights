// Startstedsregisteret skrives bare av eieren. Det en annen bruker sender inn, blir forslag som eieren godtar
// eller avviser under Innstillinger › kilden. Oppdiktede startsteder.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

const login = async (page, user) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store && Store.me);
};

test('forslag fra en annen bruker står ikke i registeret før eieren godtar dem', async ({ browser }) => {
  const guestCtx = await browser.newContext(), ownerCtx = await browser.newContext();
  const guest = await guestCtx.newPage(), owner = await ownerCtx.newPage();
  await login(guest, 'gjest');
  const r = await guest.evaluate(() => Store.flSites.save([{ startId: '790001', countryId: '160', name: 'Forslagstoppen', lat: 61.21, lon: 10.41 }]));
  expect([r.saved, r.suggested]).toEqual([0, 1]);
  await guest.goto('/#/kilde');
  await expect(guest.locator('#flsug')).toContainText('sendes som forslag');

  await login(owner, 'kristoffer');
  expect((await owner.evaluate(() => Store.flSites.byStart(['790001']))).sites).toEqual([]);
  await owner.goto('/#/kilde');
  const card = owner.locator('#flsug');
  // Andre tester kan ha lagt igjen forslag fra andre brukere, så bare forslagene fra gjesten telles
  const mine = card.locator('li', { has: owner.locator('[data-sug]') }).filter({ hasText: 'Gjest' });
  await expect(mine).toContainText(': 1 forslag');
  await card.locator('summary').click();
  await expect(card).toContainText('Forslagstoppen');
  await mine.locator('button', { hasText: 'Godta alle' }).click();
  await expect(owner.locator('#toast')).toContainText('1 forslag lagt inn');
  await expect(mine).toHaveCount(0);
  expect((await owner.evaluate(() => Store.flSites.byStart(['790001']))).sites.map((s) => s.name)).toEqual(['Forslagstoppen']);
  await guestCtx.close(); await ownerCtx.close();
});

// Under «Alle» på Flysteder vises hele registeret, ikke bare stedene brukeren har fløyet fra (meldt i drift)
test('«Alle» på Flysteder viser startstedene fra registeret', async ({ page }) => {
  await login(page, 'kristoffer');
  await page.evaluate(() => Store.flSites.save([{ startId: '790101', countryId: '160', name: 'Registertoppen', lat: 62.4101, lon: 9.1201 }]));
  await page.goto('/#/flysteder');
  await expect(page.locator('#sf [data-sf="alle"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#sq').fill('Registertoppen');
  await expect(page.locator('#srows')).toContainText('Registertoppen');
  await expect(page.locator('#srows')).toContainText('Fra Turkilden');
  await page.locator('#sf [data-sf="mine"]').click();
  await expect(page.locator('#srows')).not.toContainText('Registertoppen');
});
