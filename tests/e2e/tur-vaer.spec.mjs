// Været før og under turen på tursiden (GET /api/tripwx, src/tripwx.js): timene fra værstasjonene rundt avgangen.
// Lokalt kjører ikke værtjenesten, så svaret er oppdiktet i testen. Bare oppdiktede stasjoner og spor.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const T0 = Date.UTC(2025, 7, 2, 10);
const at = (h) => new Date(Date.UTC(2025, 7, 2, h)).toISOString();
const hour = (h, w, g, d) => ({ t: at(h), w, g, d, temp: 12, td: 6, p: 0 });
const stations = [
  { id: 'prove-1', no: 7, name: 'Prøvedalen', km: 2.4, masl: 120, credit: 'Testkilden', credit_url: 'https://example.invalid/kilde', level: false,
    hours: [hour(7, 1.6, 3, 170), hour(8, 2.2, 4, 190), hour(9, 3, 5, 210), hour(10, 4.1, 8.5, 230), hour(11, 4.4, 7, 235)] },
  { id: 'prove-2', no: 8, name: 'Prøvetoppen', km: 6, masl: 980, credit: 'Testkilden', credit_url: 'https://example.invalid/kilde', level: true,
    hours: [hour(9, 6, 9, 240), hour(10, 7, 11, 245)] },
];

async function upload(page, name, seed, t0 = T0) {
  await page.evaluate(() => { location.hash = '#/logg'; });
  await page.setInputFiles('#files', { name, mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ minutes: 20, seed, t0 }))) });
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
}

test('tursiden viser vinden før og under turen fra de nærmeste stasjonene', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  const asked = [];
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(/\/api\/tripwx\?/, (r) => { asked.push(new URL(r.request().url()).searchParams); r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ from: at(7), to: at(11), stations }) }); });
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await upload(page, 'tur-vaer.igc', 43);
  const box = page.locator('#wxtrip');
  await expect(box.locator('h3')).toHaveText('Målt før og under turen');
  // Bare posisjon, tidsrom og høyden på startstedet sendes
  expect([...asked[0].keys()].sort()).toEqual(['ele', 'from', 'lat', 'lon', 'to']);
  expect(Date.parse(asked[0].get('from'))).toBeGreaterThanOrEqual(T0);
  await expect(box.locator('.tw-sum')).toContainText('Ved avgang: 4,1 m/s fra SV, kast 8,5 m/s.');
  await expect(box.locator('.tw-sum')).toContainText('3 timer før: 1,6 m/s fra S.');
  await expect(box.locator('.tw-sum')).toContainText('Vinden økte og dreide fra S til SV fram mot avgang.');
  await expect(box.locator('.tw-sum')).toContainText('Kastene var 4,4 m/s over middelvinden ved avgang.');
  // Den nærmeste er åpen, den på høyde med startstedet ligger under
  const det = box.locator('details.tw-st');
  await expect(det).toHaveCount(2);
  await expect(det.nth(0)).toHaveAttribute('open', '');
  await expect(det.nth(1).locator('summary')).toContainText('på høyde med startstedet');
  const rows = det.nth(0).locator('tbody tr');
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(3)).toHaveClass(/tw-fly/);
  await expect(rows.nth(3).locator('.tw-tag')).toHaveText('avgang');
  await expect(rows.nth(0)).toHaveClass(/tw-out/);
  await expect(box).toContainText('Data: Testkilden');
  expect(problems).toEqual([]);
});

test('uten målinger rundt turen vises ingenting, og en tur uten spor spør ikke', async ({ page }) => {
  let asked = 0;
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(/\/api\/tripwx\?/, (r) => { asked++; r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ from: at(7), to: at(11), stations: [] }) }); });
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await upload(page, 'tur-vaer-tom.igc', 44, T0 + 86400e3); // en annen dag, så den ikke er en kopi av turen over
  await expect.poll(() => asked).toBe(1);
  await expect(page.locator('#wxday')).toBeAttached();
  await expect(page.locator('#wxtrip')).toBeEmpty();
  // Ført for hånd, uten spor: ingen tom boks og ingen beskjed om at noe mangler
  const id = await page.evaluate(async () => {
    const id = 'hand-' + Store.uid();
    await Store.putFlight({ id, date: '2025-06-01', visibility: 'privat', category: 'PG', duration: 900, starts: 1, notes: '' });
    return id;
  });
  await page.goto('/#/tur/' + id);
  await expect(page.locator('.kpis')).toBeVisible();
  await expect(page.locator('#wxtrip')).toHaveCount(0);
  expect(asked).toBe(1);
});
