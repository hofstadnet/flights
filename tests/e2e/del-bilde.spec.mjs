// Del som bilde: knappene kommer fra fellespakken i Konto (konto/shell/v1/share.js). Her byttes den ut med en enkel
// modul som lager PNG-en og skriver størrelsen, så testen sjekker koblingen og at bildet lages. Fellespakken selv er
// testet i hofstadnet/account. Uten fellespakken (tom modul) vises ingen knapper. Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

const FAKE = `
export const fontFaces = async () => '';
export async function paintNode(g, node, o) { const r = node.getBoundingClientRect(); g.fillStyle = '#345'; g.fillRect(r.left - o.x, r.top - o.y, r.width, r.height); }
export function framed(c) { return c; }
export const pngBlob = (cv) => new Promise((ok, fail) => cv.toBlob((b) => (b ? ok(b) : fail(new Error('tomt'))), 'image/png'));
export function sharePanel(box, { make, prefix, what }) {
  return { async run() { const st = box.querySelector('.snap-status');
    try { const b = await make(); st.textContent = 'klar ' + prefix + '-' + what + ' ' + b.type + ' ' + b.size; } catch (e) { st.textContent = 'feil ' + e.message; } } };
}`;

let page, problems = [];
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage();
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/konto/shell/v1/share.js', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/logg'; });
  await page.setInputFiles('#files', { name: 'bilde.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ minutes: 20, seed: 44, t0: Date.UTC(2025, 7, 4, 10) }))) });
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('egen tur: 3D med høydeprofilen og grafene blir PNG, og 3D er som før etterpå', async () => {
  await expect(page.locator('#v3d canvas')).toHaveCount(1, { timeout: 30000 });
  await page.locator('.viz .snapbtn').click();
  const panel = page.locator('.viz > .snap-panel');
  await expect(panel.locator('.snap-status')).toHaveText(/^klar flylogg-tur image\/png \d{4,}/, { timeout: 15000 });
  await expect(page.locator('#v3d.capturing')).toHaveCount(0);
  const w = await page.locator('#v3d canvas').evaluate((c) => [c.clientWidth, c.parentElement.clientWidth]);
  expect(Math.abs(w[0] - w[1])).toBeLessThan(2);
  await expect(page.locator('.viz .snapbtn')).toHaveText('Del bilde');
  // Kart-fanen: samme knapp gir kartet som bilde, med flisene hentet på nytt fra egen opprinnelse (src/basemap.js)
  await page.locator('.viz-tabs .tab[data-v="map"]').click();
  await expect(page.locator('#map .leaflet-overlay-pane svg path').first()).toBeAttached();
  const tiles = [];
  page.on('request', (r) => { if (/\/api\/basemap\/(topo|base|sat)\/\d+\/\d+\/\d+$/.test(new URL(r.url()).pathname)) tiles.push(r.url()); });
  await page.locator('.viz .snapbtn').click();
  await page.locator('.viz .snapbtn').click();
  await expect(panel.locator('.snap-status')).toHaveText(/^klar flylogg-tur image\/png \d{4,}/, { timeout: 15000 });
  expect(tiles.length).toBeGreaterThan(0);
  expect(tiles.every((u) => new URL(u).origin === new URL(page.url()).origin)).toBe(true);
  await page.locator('.viz-tabs .tab[data-v="3d"]').click();
  const g = page.locator('#graphs').locator('xpath=ancestor::section[1]');
  await g.locator('.snapbtn').click();
  await expect(g.locator('.snap-status')).toHaveText(/^klar flylogg-grafer image\/png \d{4,}/);
});

test('oversikten: «Del» på kortet med grafen', async () => {
  await page.evaluate(() => { location.hash = '#/oversikt'; });
  const card = page.locator('#dist').locator('xpath=ancestor::section[1]');
  await expect(card.locator('#dist svg')).toBeVisible();
  await card.locator('.snapbtn').click();
  await expect(card.locator('.snap-status')).toHaveText(/^klar flylogg-oversikt image\/png \d{3,}/);
});

test('uten fellespakken vises ingen knapper', async () => {
  await page.unroute('**/konto/shell/v1/share.js');
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/oversikt'; });
  await expect(page.locator('#dist svg')).toBeVisible();
  // Samme modul som appen har lastet: når den har svart, er knappene lagt inn hvis de skulle det
  expect(await page.evaluate(async () => Object.keys(await import(new URL('konto/shell/v1/share.js', document.baseURI).href)))).not.toContain('sharePanel');
  await expect(page.locator('.snapbtn')).toHaveCount(0);
});
