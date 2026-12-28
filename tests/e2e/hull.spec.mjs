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
    // Komplett tur: vinge, sted, klokkeslett. Gir forslagene for de andre samme dag.
    await Store.putFlight({ ...base, id: 'hel', date: '2024-05-01', start: t('2024-05-01', '12:00'), wingId: 'w-hull', siteId: 'hullheia', launchName: 'Hullheia', duration: 1800, gapsOk: ['spor'] });
    // Samme dag uten vinge og sted: forslag fra turen over
    await Store.putFlight({ ...base, id: 'uten', date: '2024-05-01', start: t('2024-05-01', '14:00'), wingId: '', siteId: '', launchName: 'Ukjent startsted', duration: 1200 });
    // Uten klokkeslett, og en med datoen dagen før starttida (00:30 norsk tid)
    await Store.putFlight({ ...base, id: 'utentid', date: '2024-05-01', start: null, wingId: 'w-hull', siteId: 'hullheia', launchName: 'Hullheia', duration: 900 });
    await Store.putFlight({ ...base, id: 'dato', date: '2024-06-01', start: t('2024-06-02', '00:30'), wingId: 'w-hull', siteId: 'hullheia', launchName: 'Hullheia', duration: 900 });
    await Store.flush();
  });
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('oversikten teller hullene og lenker til utvalget under Turer', async () => {
  await go('#/oversikt/2024');
  const line = page.locator('.gaptodo');
  await expect(line).toContainText('3 turer i 2024 har hull i loggen (spor 3, vinge 1, startsted 1, klokkeslett 1, tall som ikke stemmer 1)');
  await line.getByRole('link', { name: 'Rett hullene' }).click();
  await page.waitForFunction(() => location.hash.startsWith('#/turer'));
  await expect(page.locator('#fl')).toHaveValue('hull');
  await expect(page.locator('#gk [data-gk="spor"] span')).toHaveText('3'); // «hel» er merket greit for spor
  await expect(page.locator('tr[data-gid]')).toHaveCount(3);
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
  await expect(row.locator('[data-gfix]')).toHaveCount(0);
});

test('flere valgte får forslagene, og klokkeslett føres rett i lista', async () => {
  await page.locator('#gk [data-gk="alle"]').click();
  await page.locator('[data-gsel="uten"]').check();
  await expect(page.locator('#gseln')).toHaveText('1 tur valgt');
  await page.locator('button[data-gb="fix"]').click();
  await expect.poll(async () => { const f = (await own()).uten; return [f.wingId, f.siteId, f.launchName]; }).toEqual(['w-hull', 'hullheia', 'Hullheia']);
  await expect(page.locator('tr[data-gid="uten"]')).not.toContainText('Mangler vinge');
  const row = page.locator('tr[data-gid="utentid"]');
  await row.locator('[data-gtime="utentid"]').fill('11:15');
  await row.locator('[data-gset="utentid:klokkeslett"]').click();
  await expect.poll(async () => (await own()).utentid.start).toBe(await page.evaluate(() => CsvLog.osloTime('2024-05-01', '11:15')));
});

test('uten spor merkes som greit for alle valgte, og kan vises og angres', async () => {
  await page.locator('#gk [data-gk="spor"]').click();
  await page.locator('#gall').check();
  await page.locator('button[data-gb="ok"]').click();
  await expect(page.locator('.gaps')).toHaveCount(0);
  await expect(page.locator('#list .empty')).toContainText('Ingen hull i loggen');
  const fs = await own();
  expect(Object.values(fs).every((f) => (f.gapsOk || []).includes('spor'))).toBe(true);
  await page.locator('#gshow').check();
  await page.locator('tr[data-gid="uten"] [data-gundo="uten:spor"]').click();
  await expect.poll(async () => (await own()).uten.gapsOk).toEqual([]);
  // Oversikten teller bare det som fortsatt er åpent
  await go('#/oversikt/2024');
  await expect(page.locator('.gaptodo')).toContainText('1 tur i 2024 har hull i loggen (spor 1)');
});
