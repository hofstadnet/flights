// Film av avspillingen i 3D: valgene, opptaket i nettleseren og nedlastingen. Lengden er satt ned til 2 sekunder i
// testen, så opptaket ikke tar et minutt. Alle data er oppdiktede, og kartflisene svarer 404.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

let page, problems = [], flightHash;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage({ acceptDownloads: true });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/logg'; });
  await page.setInputFiles('#files', { name: 'film.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ minutes: 20, seed: 43, t0: Date.UTC(2025, 7, 3, 10) }))) });
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
  flightHash = await page.evaluate(() => location.hash);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('turen lastes ned som film fra 3D, og 3D er som før etterpå', async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('#v3d canvas')).toHaveCount(1, { timeout: 30000 });
  await page.locator('.filmbtn').click();
  const dlg = page.locator('dialog.film-dlg');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#film-who option')).toHaveCount(1);
  await expect(dlg.locator('#film-fmt')).toHaveValue('wide');
  // Ingen andre i lufta: bare valget om navn
  await expect(dlg.locator('#film-others')).toHaveCount(0);
  await dlg.locator('#film-len').evaluate((s) => { const o = document.createElement('option'); o.value = '2'; o.textContent = '2 s'; s.append(o); s.value = '2'; });
  await dlg.locator('#film-fmt').selectOption('small');
  const dl = page.waitForEvent('download', { timeout: 60000 });
  await dlg.locator('button[value="go"]').click();
  await expect(page.locator('.film-veil')).toBeVisible();
  await expect(page.locator('#v3d.capturing')).toHaveCount(1);
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/^flylogg-.+\.(mp4|webm)$/);
  const size = (await (await d.createReadStream()).toArray()).reduce((a, b) => a + b.length, 0);
  expect(size).toBeGreaterThan(1000);
  await expect(page.locator('.film-veil')).toHaveCount(0);
  await expect(page.locator('#v3d.capturing')).toHaveCount(0);
  // Lerretet har rammens størrelse igjen
  const w = await page.locator('#v3d canvas').evaluate((c) => [c.clientWidth, c.parentElement.clientWidth]);
  expect(Math.abs(w[0] - w[1])).toBeLessThan(2);
});

test('avbryt stopper opptaket uten nedlasting', async () => {
  await page.locator('.filmbtn').click();
  const dlg = page.locator('dialog.film-dlg');
  await dlg.locator('button[value="go"]').click();
  await expect(page.locator('.film-veil')).toBeVisible();
  let downloaded = false; page.once('download', () => { downloaded = true; });
  await page.locator('.film-veil button', { hasText: 'Avbryt' }).click();
  await expect(page.locator('.film-veil')).toHaveCount(0);
  await expect(page.locator('#v3d.capturing')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(downloaded).toBe(false);
});

test('dagsvisningen har også film, med pilotene på dagen', async () => {
  await page.evaluate(() => { location.hash = '#/dag/2025-08-03'; });
  await expect(page.locator('#v3d canvas')).toHaveCount(1, { timeout: 30000 });
  await page.locator('.filmbtn').click();
  const dlg = page.locator('dialog.film-dlg');
  await expect(dlg.locator('#film-who option')).toHaveCount(1);
  await dlg.locator('button[value=""]').click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('.film-veil')).toHaveCount(0);
});

// Funnet i testen før produksjon: vinduet ble stående over neste side når piloten gikk tilbake (også tilbake-gesten på
// Android), og «Lag film» der filmet en tur som ikke var på skjermen lenger
test('vinduet for film lukkes når piloten går tilbake', async () => {
  await page.evaluate((h) => { location.hash = h; }, flightHash);
  await expect(page.locator('#v3d canvas')).toHaveCount(1, { timeout: 30000 });
  await page.locator('.filmbtn').click();
  await expect(page.locator('dialog.film-dlg')).toBeVisible();
  await page.goBack();
  await expect(page.locator('dialog.film-dlg')).toHaveCount(0);
  await expect(page.locator('.film-veil')).toHaveCount(0);
});
