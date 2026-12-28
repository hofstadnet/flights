// Eieren gir en klubbpilots turer fra kilden til brukeren til piloten, og turene havner i loggen til brukeren
// første gang brukeren åpner Flylogg. Oppdiktede piloter, turer og spor.
import { test, expect } from '@playwright/test';
import { track, kml } from './fixtures.mjs';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

const login = async (page, user) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store && Store.me);
};

test('eieren gir en klubbpilots turer til en bruker, og de hentes av seg selv hos brukeren', async ({ browser }) => {
  const guestCtx = await browser.newContext(), ownerCtx = await browser.newContext();
  const guest = await guestCtx.newPage(), owner = await ownerCtx.newPage();
  await login(guest, 'gjest'); // brukeren finnes etter første innlogging

  await login(owner, 'kristoffer');
  await owner.evaluate(async (k) => {
    await Store.ext.import([{ extId: '7001', name: 'Test Mottaker' }], [
      { tripId: '8001', pilotExtId: '7001', date: '2025-07-15', time: '10:00', durationSec: 300, starts: 1, glider: 'Testvinge 2', cls: 'PG', takeoff: 'Testtopp', hasTrack: true },
      { tripId: '8002', pilotExtId: '7001', date: '2025-07-16', time: '11:00', durationSec: 600, starts: 2, glider: 'Testvinge 2', cls: 'PG', takeoff: 'Testtopp', hasTrack: false },
    ]);
    await Store.ext.putTrack('8001', k);
  }, kml(track({ minutes: 5, seed: 3 })));
  await owner.goto('/#/klubbpiloter/fl-7001');
  const sel = owner.locator('#plink');
  await expect(sel.locator('option', { hasText: 'Gjest' })).toHaveCount(1);
  await sel.selectOption({ label: 'Gjest (testbruker, ikke i klubben)' });
  await expect(owner.locator('#toast')).toContainText('kan nå importere');

  // Brukeren åpner Flylogg igjen: før noe lagres, velger den nye brukeren én gang hvem som skal se turene.
  // Valget gjelder også turene uten spor, og resten lagres av seg selv.
  await guest.goto('/');
  const ask = guest.locator('.visask');
  await expect(ask).toContainText('Hvem skal se turene?', { timeout: 120_000 });
  await expect(ask).toContainText('Alle i Flylogg');
  await expect(ask).toContainText('før avgang og etter landing');
  expect(await guest.evaluate(async () => (await Store.allFlights()).length)).toBe(0);
  // Gjesten er ikke i en klubb, så «Klubben» vises ikke (ingen andre ville sett turene)
  await expect(ask.locator('[data-vis="klubb"]')).toHaveCount(0);
  await ask.locator('[data-vis="privat"]').click();
  await expect.poll(async () => guest.evaluate(async () => (await Store.allFlights()).filter((f) => f.extRef).map((f) => [f.extRef.tripId, !!f.track, f.visibility]).sort()),
    { timeout: 120_000 }).toEqual([['8001', true, 'privat'], ['8002', false, 'privat']]);
  expect(await guest.evaluate(() => Store.LS.get('prefs', {}).visibility)).toBe('privat');

  // Merket om at turene er importert, settes først når turene er lagret
  await expect.poll(() => guest.evaluate(() => Object.keys(Store.LS.get('prefs', {}).sharedDone || {}).length)).toBe(1);

  // Eieren beholder klubbpiloten og turene
  const mine = await owner.evaluate(async () => (await Store.ext.flights({ pilot: 'fl-7001', all: '1', hidden: '1' })).flights.length);
  expect(mine).toBe(2);
  // Neste gang skjer ingenting av seg selv
  await guest.reload();
  await guest.waitForFunction(() => window.Store && Store.me);
  expect(await guest.evaluate(async () => (await Store.allFlights()).filter((f) => f.extRef).length)).toBe(2);
  await guestCtx.close(); await ownerCtx.close();
});
