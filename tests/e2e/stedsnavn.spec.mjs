// Ett sted per fjell (src/places.js, public/js/places.js): eieren samler to starter hos kilden til ett sted, og
// begge start-ID-ene viser stedet med stedsnavnet og navnet hos kilden per start. Andre kan ikke lage steder.
// Oppdiktede startsteder.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const login = async (page, user) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store && Store.me);
};

test('to starter blir ett sted med stedsnavnet, og navnet hos kilden står per start', async ({ browser }) => {
  const ownerCtx = await browser.newContext(), guestCtx = await browser.newContext();
  const owner = await ownerCtx.newPage(), guest = await guestCtx.newPage();
  await login(owner, 'kristoffer');
  await owner.evaluate(() => Store.flSites.save([
    { startId: '790201', countryId: '160', name: 'Testbygd, Stedsknausen Øst-start', lat: 62.5101, lon: 9.2201 },
    { startId: '790202', countryId: '160', name: 'Testbygd - Stedsknausen PPG', lat: 62.5151, lon: 9.2301 },
  ]));
  const saved = await owner.evaluate(() => Store.places.save({ id: 'p790201', name: 'Stedsknausen', club: null, aliases: [],
    starts: [{ startId: '790201', label: 'Øst', cat: null }, { startId: '790202', label: null, cat: 'PPG' }] }));
  expect(saved.place.starts.map((s) => s.sourceName)).toEqual(['Testbygd, Stedsknausen Øst-start', 'Testbygd - Stedsknausen PPG']);

  // Begge start-ID-ene viser stedet
  for (const id of ['790201', '790202']) {
    await owner.goto('/#/flysted/fl-' + id);
    await expect(owner.locator('#view h1')).toHaveText('Stedsknausen');
    await expect(owner.locator('#placesrc')).toContainText('Testbygd - Stedsknausen PPG');
    await expect(owner.locator('#placesrc')).toContainText('Øst');
    await expect(owner.locator('#placesrc')).toContainText('PPG');
  }
  await owner.goto('/#/stedsnavn');
  await expect(owner.locator('#view h1')).toContainText('Stedsnavn');
  await expect(owner.getByRole('cell', { name: 'Stedsknausen', exact: true })).toBeVisible();

  // En annen bruker ser stedet, men kan ikke lage eller endre steder
  await login(guest, 'gjest');
  expect((await guest.evaluate(() => Store.places.byStart(['790202']))).places.map((p) => p.name)).toEqual(['Stedsknausen']);
  const denied = await guest.evaluate(() => Store.places.save({ id: 'p790202', name: 'Annet', starts: [{ startId: '790202' }] }).then(() => 'lagret', (e) => e.message));
  expect(denied).not.toBe('lagret');
  await ownerCtx.close(); await guestCtx.close();
});
