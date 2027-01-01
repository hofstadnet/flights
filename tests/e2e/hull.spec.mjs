// Hull i loggen (Turer › Hull i loggen, js/gaps.js): turer uten vinge, startsted, klokkeslett eller spor, og datoen mot
// starttida. Forslag godtas ett og ett eller for flere valgte, det som ikke er feil merkes som greit, og ingenting endres
// av seg selv. Alle data er oppdiktede, og alt utenfor den lokale serveren svarer 404.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

let page, problems = [];
const own = () => page.evaluate(async () => Object.fromEntries((await Store.allFlights()).filter((f) => f.own !== false).map((f) => [f.id, f])));
async function go(hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction(() => document.querySelector('#view h1'), null, { timeout: 15_000 });
}

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage();
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/api/app/**', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('gjest', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(async () => {
    for (const f of await Store.allFlights()) if (f.own !== false) await Store.deleteFlight(f.id);
    Store.saveWings([{ id: 'w-hull', name: 'Hullvinge 2', category: 'PG', cls: 'B', aliases: ['Hullvinge 2'], since: '2020-01-01', lastCheck: null, checkMonths: 24, active: true, ownership: 'egen', ownershipSet: true }]);
    Store.LS.set('sites', [{ site: 'hullheia', siteName: 'Hullheia', name: 'Hullheia', lat: 63.1, lon: 8.1, ele: 600, source: 'eget', custom: true, kind: 'launch', main: true }]);
    await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), visibility: 'privat' });
    const base = { category: 'PG', landingName: 'Hovedlanding', starts: 1, track: null, stats: null, notes: 'x', wind: 'rolig', rating: 3, visibility: 'privat', createdAt: Date.now() };
    const t = (d, hm) => CsvLog.osloTime(d, hm);
    // Komplett tur ført for hånd: uten spor og klokkeslett, og det er ikke hull. Gir forslagene for den neste samme dag.
    await Store.putFlight({ ...base, id: 'hel', date: '2024-05-01', start: null, starts: 6, wingId: 'w-hull', siteId: 'hullheia', launchName: 'Hullheia', duration: 1800, rating: 0, notes: '', wind: '' });
    // Samme dag uten vinge og sted: forslag fra turen over
    await Store.putFlight({ ...base, id: 'uten', date: '2024-05-01', start: t('2024-05-01', '14:00'), wingId: '', siteId: '', launchName: 'Ukjent startsted', duration: 1200 });
    // Uten flytid, en med datoen dagen før starttida (00:30 norsk tid), og en på 14 timer
    await Store.putFlight({ ...base, id: 'nulltid', date: '2024-05-02', start: null, wingId: 'w-hull', siteId: 'hullheia', launchName: 'Hullheia', duration: 0 });
    await Store.putFlight({ ...base, id: 'dato', date: '2024-06-01', start: t('2024-06-02', '00:30'), wingId: 'w-hull', siteId: 'hullheia', launchName: 'Hullheia', duration: 900 });
    await Store.putFlight({ ...base, id: 'lang', date: '2024-07-01', start: null, wingId: 'w-hull', siteId: 'hullheia', launchName: 'Hullheia', duration: 14 * 3600 });
    await Store.flush();
  });
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('oversikten teller hullene og lenker til utvalget under Turer, uten å mase om spor, klokkeslett eller notater', async () => {
  await go('#/oversikt/2024');
  const line = page.locator('.gaptodo');
  await expect(line).toContainText('4 turer i 2024 har hull i loggen (vinge 1, startsted 1, tall som ikke stemmer 3)');
  await expect(page.locator('.logtodo')).toHaveCount(0);
  await line.getByRole('link', { name: 'Rett hullene' }).click();
  await page.waitForFunction(() => location.hash.startsWith('#/turer'));
  await expect(page.locator('#fl')).toHaveValue('hull');
  await expect(page.locator('tr[data-gid]')).toHaveCount(4);
  await expect(page.locator('tr[data-gid="hel"]')).toHaveCount(0);
  // Ingenting er endret bare av å vise lista
  const fs = await own();
  expect(fs.uten.wingId).toBe('');
  expect(fs.dato.date).toBe('2024-06-01');
});

test('et forslag godtas for én tur, og datoen settes fra starttida', async () => {
  const row = page.locator('tr[data-gid="dato"]');
  await expect(row).toContainText('Datoen er 1.6.2024, men starttida er 2.6.2024');
  await row.locator('[data-gfix="dato:dato"]').click();
  await expect.poll(async () => (await own()).dato.date).toBe('2024-06-02');
  await expect(row).toHaveCount(0);
});

test('flere valgte får forslagene, og flytid føres rett i lista', async () => {
  await page.locator('[data-gsel="uten"]').check();
  await expect(page.locator('#gseln')).toHaveText('1 tur valgt');
  await page.locator('button[data-gb="fix"]').click();
  await expect.poll(async () => { const f = (await own()).uten; return [f.wingId, f.siteId, f.launchName]; }).toEqual(['w-hull', 'hullheia', 'Hullheia']);
  await expect(page.locator('tr[data-gid="uten"]')).toHaveCount(0);
  const row = page.locator('tr[data-gid="nulltid"]');
  await row.locator('[data-gdur="nulltid"]').fill('0:20');
  await row.locator('[data-gset="nulltid:flytid"]').click();
  await expect.poll(async () => (await own()).nulltid.duration).toBe(1200);
});

test('«Trenger ikke fylles ut» gjelder hele turen, og kan vises og angres', async () => {
  const row = page.locator('tr[data-gid="lang"]');
  await expect(row.getByRole('button', { name: 'Trenger ikke fylles ut' })).toHaveCount(1);
  await row.locator('[data-gok="lang"]').click();
  await expect(page.locator('.gaps')).toHaveCount(0);
  await expect(page.locator('#list .hn-empty')).toContainText('Ingen hull i loggen');
  expect((await own()).lang.gapsOk).toEqual(['flytid']);
  await page.locator('#gshow').check();
  await page.locator('tr[data-gid="lang"] [data-gundo="lang"]').click();
  await expect.poll(async () => (await own()).lang.gapsOk).toEqual([]);
  await go('#/oversikt/2024');
  await expect(page.locator('.gaptodo')).toContainText('1 tur i 2024 har hull i loggen (tall som ikke stemmer 1)');
});
