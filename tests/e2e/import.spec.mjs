// Import for en ny bruker: velkomsten, synligheten, vingene fra filene og startstedsnavn som ikke er filnavn.
// Feil fra drift: filnavn som «2025-05-20-test2» ble startstedsnavn, og vingenavnet i fila ble ingen vinge.
// Alle data er oppdiktede (fixtures.mjs), og alt utenfor den lokale serveren svarer 404.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

let page, problems = [];
// Langt fra startstedene i de andre testene (de deles med alle brukerne), så turene får et nytt eget startsted
const ALONE = { lat: 63.4, lon: 8.2, alt: 900 };
const own = () => page.evaluate(async () => (await Store.allFlights()).filter((f) => f.own !== false));
async function go(hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction(() => document.querySelector('#view h1'), null, { timeout: 15_000 });
  await page.waitForTimeout(400);
}

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage();
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/api/app/**', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('gjest', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  // Start som en ny bruker: ingen turer, vinger, egne startsteder eller valgt synlighet
  await page.evaluate(async () => {
    for (const f of await Store.allFlights()) if (f.own !== false) await Store.deleteFlight(f.id);
    Store.saveWings([]); Store.LS.set('sites', []);
    const pr = Store.LS.get('prefs', {}); delete pr.visibility; Store.LS.set('prefs', pr);
    await Store.flush();
  });
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => {
  await page.evaluate(async () => { for (const f of await Store.allFlights()) if (f.own !== false) await Store.deleteFlight(f.id); Store.saveWings([]); Store.LS.set('sites', []); await Store.flush(); });
  await page.close();
});

test('en ny bruker får en velkomst med «Hvor finner jeg filene?» i stedet for nuller', async () => {
  await go('#/oversikt');
  const w = page.locator('.welcome');
  await expect(w).toContainText('Velkommen til Flylogg');
  await expect(w.locator('.steps > li')).toHaveCount(3);
  await expect(page.locator('#view .kpis')).toHaveCount(0);
  await w.locator('summary', { hasText: 'Hvor finner jeg filene?' }).click();
  await expect(w.locator('.wherefiles ul')).toBeVisible();
  await expect(page.locator('#wvis')).toHaveValue('offentlig');
});

test('en ny bruker uten klubb ser «Bli med» øverst på Klubb, og Oppgaver forklarer forslagene i stedet for et tomt valg', async () => {
  await go('#/klubb');
  await expect(page.locator('#view h1')).toHaveText('Alle i Flylogg');
  await expect(page.locator('#view .crumbs').first()).toContainText('ikke medlem ennå');
  // Innmeldingen står rett etter tallene, før lister og kart, ikke nederst på siden
  const order = await page.evaluate(() => [...document.querySelectorAll('#view .kpis, #view section.card > h2')]
    .map((e) => (e.matches('.kpis') ? 'tall' : e.textContent.trim().split(/\s+/).slice(0, 2).join(' '))).slice(0, 3));
  expect(order).toEqual(['tall', 'Bli med', 'Lengste turer']);

  await go('#/oppgaver');
  await expect(page.locator('#sgnone')).toContainText('når du har logget en tur');
  await expect(page.locator('#sgnone a')).toHaveAttribute('href', '#/logg');
  await expect(page.locator('#sggo')).toHaveCount(0);
});

test('importen spør hvem som ser turene, lager vingen fra fila og bruker ikke filnavnet som startsted', async () => {
  await go('#/logg');
  await expect(page.locator('.wherefiles')).toHaveCount(1);
  const files = ['2025-05-20-test2.igc', '2025-05-21 12-03.igc'].map((name, i) => ({
    name, mimeType: 'application/octet-stream',
    buffer: Buffer.from(igc(track({ start: ALONE, minutes: 20, seed: 10 + i, t0: Date.UTC(2025, 4, 20 + i, 10) }), { glider: 'Testvinge 9' })),
  }));
  await page.setInputFiles('#files', files);
  const ask = page.locator('.visask');
  await expect(ask).toContainText('Hvem skal se turene?');
  await expect(ask).toContainText('standarden for nye turer');
  await expect(ask.locator('[data-vis="offentlig"]')).toHaveAttribute('aria-pressed', 'true');
  await ask.locator('[data-vis="privat"]').click();
  await expect(page.locator('.visask [data-vis="privat"]')).toHaveAttribute('aria-pressed', 'true');
  // Vingenavnet fra fila blir en ny vinge som standard
  await expect(page.locator('[data-uw="0"]')).toHaveValue('__new');
  // Startstedet heter ikke som fila
  const sname = await page.locator('.sname').first().inputValue();
  expect(sname).not.toMatch(/2025|test/i);
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash === '#/turer');

  const fs = await own();
  expect(fs).toHaveLength(2);
  const ws = await page.evaluate(() => Store.wings());
  expect(ws.map((w) => w.name)).toEqual(['Testvinge 9']);
  for (const f of fs) {
    expect(f.wingId).toBe(ws[0].id);
    expect(f.visibility).toBe('privat');
    expect(f.launchName).not.toMatch(/2025|test/i);
  }
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).visibility), 'første import setter standarden').toBe('privat');
  await go('#/oversikt');
  await expect(page.locator('.welcome')).toHaveCount(0);
});

test('eldre startsteder med filnavn som navn får nytt navn, og løse vingenavn kan kobles under Utstyr', async () => {
  await page.evaluate(async () => {
    Store.LS.set('sites', [...Store.LS.get('sites', []),
      { site: 'egen-e2e-fil', siteName: '2025-05-20-test2', hint: '2025-05-20-test2', kind: 'launch', name: 'Start', main: true, lat: 61.2, lon: 10.4, custom: true, source: 'filnavn', cat: ['PG'], createdAt: 1 },
      { site: 'egen-e2e-ok', siteName: 'Prøvetoppen', hint: 'Prøvetoppen', kind: 'launch', name: 'Start', main: true, lat: 61.3, lon: 10.5, custom: true, source: 'filnavn', cat: ['PG'], createdAt: 1 },
      // Gitt nytt navn av brukeren, også om navnet ligner et filnavn
      { site: 'egen-e2e-eget', siteName: 'Tur 2', hint: '2025-05-21-test', kind: 'launch', name: 'Start', main: true, lat: 61.4, lon: 10.6, custom: true, source: 'filnavn', cat: ['PG'], createdAt: 1 },
      // Fikk koordinatene som navn før: prøves på nytt, og uten treff noteres forsøket, så det ikke gjentas hver gang
      { site: 'egen-e2e-koord', siteName: 'Startsted 61,500, 10,700', kind: 'launch', name: 'Start', main: true, lat: 61.5, lon: 10.7, custom: true, source: 'koordinater', cat: ['PG'], createdAt: 1 }]);
    await Store.putFlight({ id: 'e2e-filnavn', date: '2025-05-22', category: 'PG', duration: 900, starts: 1, siteId: 'egen-e2e-fil', launchName: '2025-05-20-test2', landingName: 'Prøvelanding', gliderInFile: 'Testvinge 7', wingId: '', visibility: 'privat', createdAt: 1 });
    await Store.flush();
  });
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
  await expect.poll(() => page.evaluate(() => Store.LS.get('sites', []).find((x) => x.site === 'egen-e2e-fil').siteName)).toBe('Startsted 61,200, 10,400');
  expect(await page.evaluate(() => Store.LS.get('sites', []).find((x) => x.site === 'egen-e2e-ok').siteName), 'et stedsnavn står').toBe('Prøvetoppen');
  expect(await page.evaluate(() => Store.LS.get('sites', []).find((x) => x.site === 'egen-e2e-eget').siteName), 'et navn brukeren har gitt, står').toBe('Tur 2');
  await expect.poll(() => page.evaluate(() => Store.LS.get('sites', []).find((x) => x.site === 'egen-e2e-koord').named || 0)).toBeGreaterThan(0);
  await expect.poll(async () => (await own()).find((f) => f.id === 'e2e-filnavn').launchName).toBe('Startsted 61,200, 10,400');

  await go('#/utstyr');
  const loose = page.locator('#loose');
  await expect(loose).toContainText('Testvinge 7');
  await loose.locator('[data-lwgo="0"]').click();
  await expect(page.locator('#loose')).toHaveCount(0);
  const f = (await own()).find((x) => x.id === 'e2e-filnavn');
  expect(await page.evaluate((id) => Store.wings().find((w) => w.id === id)?.name, f.wingId)).toBe('Testvinge 7');
});
