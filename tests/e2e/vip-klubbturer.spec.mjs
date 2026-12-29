// Med rettigheten «clubflights» fra Konto (testbrukeren vip) ses eierens klubbturer, men ingenting kan endres eller
// slettes, og skjulte piloter vises ikke. Basic (klubbvenn) ser dem ikke. Oppdiktede piloter, turer og spor.
import { test, expect } from '@playwright/test';
import { track, kml } from './fixtures.mjs';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const login = async (page, user) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store && Store.me);
};

test('VIP leser klubbturene uten knapper for å endre, og Basic ser dem ikke', async ({ browser }) => {
  const ownerCtx = await browser.newContext(), vipCtx = await browser.newContext(), basicCtx = await browser.newContext();
  const owner = await ownerCtx.newPage(), vip = await vipCtx.newPage(), basic = await basicCtx.newPage();
  await login(owner, 'kristoffer');
  await owner.evaluate(async (k) => {
    await Store.ext.import([{ extId: '7401', name: 'Test Synlig', flClub: 9904 }, { extId: '7402', name: 'Test Skjult', flClub: 9904 }], [
      { tripId: '8401', pilotExtId: '7401', date: '2025-07-15', time: '10:00', durationSec: 300, starts: 1, glider: 'Testvinge 2', cls: 'PG', takeoff: 'Testtopp', hasTrack: true },
      { tripId: '8402', pilotExtId: '7402', date: '2025-07-15', time: '11:00', durationSec: 600, starts: 1, glider: 'Testvinge 2', cls: 'PG', takeoff: 'Testtopp', hasTrack: false },
    ]);
    await Store.ext.putTrack('8401', k);
    await Store.ext.setHidden('fl-7402', true);
  }, kml(track({ minutes: 5, seed: 4 })));

  await login(vip, 'vip');
  expect(await vip.evaluate(() => Store.me.extRead)).toBe(true);
  await vip.goto('/#/klubbpiloter');
  await expect(vip.locator('#ptbl')).toContainText('Test Synlig');
  await expect(vip.locator('#ptbl')).not.toContainText('Test Skjult');
  await expect(vip.locator('[data-pdel]')).toHaveCount(0);
  await expect(vip.locator('[data-ph]')).toHaveCount(0);
  await expect(vip.locator('a[href="#/klubbpiloter/avvik"]')).toHaveCount(0);
  await vip.goto('/#/klubbpiloter/fl-7401');
  await expect(vip.getByRole('heading', { name: 'Test Synlig' })).toBeVisible();
  await expect(vip.locator('#prefetch')).toHaveCount(0);
  await expect(vip.locator('#pmerge')).toHaveCount(0);
  // Sporet kan leses, men ingenting kan endres på serveren
  expect(await vip.evaluate(() => Store.ext.track('8401').then((x) => !!x))).toBe(true);
  expect(await vip.evaluate(() => Store.ext.remove('fl-7401').then(() => 'ok', (e) => e.message))).not.toBe('ok');
  expect(await owner.evaluate(async () => (await Store.ext.flights({ pilot: 'fl-7401' })).flights.length)).toBe(1);

  await login(basic, 'klubbvenn');
  expect(await basic.evaluate(() => Store.me.extRead)).toBe(false);
  expect(await basic.evaluate(async () => (await Store.ext.pilots('')).pilots.length)).toBe(0);
});
