// Appen på telefonen (beslutning 0019): manifestet, service workeren og «del til» fra en annen app, som sender filene
// rett inn i importen. Delingen fra Android etterlignes med et skjema som poster til /del, slik nettleseren gjør.
// Alle data er oppdiktede (fixtures.mjs), og alt utenfor den lokale serveren svarer 404.
import { test, expect, devices } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

const ALONE = { lat: 64.1, lon: 12.3, alt: 800 }; // langt fra startstedene i de andre testene
let ctx, page, problems = [];

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  ctx = await browser.newContext({ serviceWorkers: 'allow' });
  page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await ctx.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await ctx.close(); });

test('manifestet gjør Flylogg installerbar og tar imot spor som deles', async () => {
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const m = await (await page.request.get(href)).json();
  // Adressene i manifestet er relative (docs/grunnsti.md), men gir de samme adressene som før på egen adresse
  const at = (u) => new URL(u, new URL(href, page.url())).href, root = new URL('/', page.url()).href;
  expect(m.display).toBe('standalone');
  expect([at(m.id), at(m.start_url), at(m.scope)]).toEqual([root, root + '#/oversikt', root]);
  expect(m.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const i of m.icons) expect((await page.request.get(at(i.src))).headers()['content-type']).toBe('image/png');
  expect(m.share_target).toMatchObject({ method: 'POST', enctype: 'multipart/form-data' });
  expect(at(m.share_target.action)).toBe(root + 'del');
  expect(m.share_target.params.files[0].accept).toEqual(expect.arrayContaining(['.igc', '.gpx', '.kml', '.zip']));
  // Service workeren er registrert og styrer siden
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => window.Store?.me && navigator.serviceWorker.controller);
});

test('filer som deles fra en annen app, havner i importen, også uten filendelse', async () => {
  await page.evaluate(() => {
    const f = document.createElement('form');
    f.method = 'post'; f.action = '/del'; f.enctype = 'multipart/form-data'; f.id = 'deltest';
    const i = document.createElement('input'); i.type = 'file'; i.name = 'filer'; i.multiple = true;
    f.append(i); document.body.append(f);
  });
  await page.setInputFiles('#deltest input', [
    // Slik deler noen apper: uten filendelse og med en generell type
    { name: 'XCTrack-flight', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ start: ALONE, minutes: 25, seed: 31, t0: Date.UTC(2025, 5, 3, 11) }))) },
    { name: 'kveldstur.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ start: ALONE, minutes: 15, seed: 32, t0: Date.UTC(2025, 5, 4, 17) }))) },
  ]);
  await Promise.all([page.waitForURL(/#\/logg$/), page.evaluate(() => document.getElementById('deltest').submit())]);
  await expect(page.locator('#view h1')).toHaveText('Logg tur');
  await expect(page.locator('#saveAll')).toHaveText('Lagre 2 turer');
  await expect(page.locator('.review')).toContainText('XCTrack-flight.igc');
  await expect(page.locator('#review .alert.shared')).toContainText('2 filer er delt til Flylogg fra en annen app');
  // Filene er tatt ut av nettleseren: en ny innlasting importerer dem ikke en gang til
  expect(await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('flylogg-delt', 1); r.onsuccess = () => { const g = r.result.transaction('filer').objectStore('filer').get('siste'); g.onsuccess = () => { res(g.result ?? null); r.result.close(); }; }; }))).toBeNull();
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash === '#/turer');
  expect(await page.evaluate(async () => (await Store.allFlights()).filter((f) => f.own !== false && f.date.startsWith('2025-06-0')).length)).toBe(2);
});

test('en annen nettside kan ikke sende filer inn i importen', async () => {
  // En oppdiktet fremmed side, uten Flyloggs CSP, med et skjema som poster til /del
  const other = await ctx.newPage();
  const to = new URL('/del', page.url()).href;
  await other.route('http://fremmed.test/**', (route) => route.fulfill({ contentType: 'text/html',
    body: `<!DOCTYPE html><form id="fremmed" method="post" action="${to}" enctype="multipart/form-data"><input type="file" name="filer"></form>` }));
  await other.goto('http://fremmed.test/');
  await other.setInputFiles('#fremmed input', { name: 'falsk.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ start: ALONE, minutes: 10, seed: 33 }))) });
  await Promise.all([other.waitForURL(/localhost.*#\/logg/), other.evaluate(() => document.getElementById('fremmed').submit())]);
  await expect(other.locator('#review .alert')).toContainText('En annen nettside prøvde å sende filer');
  await expect(other.locator('.review')).toHaveCount(0);
  await other.close();
});

test('en deling som ikke kom fram, sier hva brukeren kan gjøre', async () => {
  await page.goto('/#/logg/delt-tom');
  await expect(page.locator('#review .alert')).toContainText('Fant ingen filer fra delingen');
  expect(await page.evaluate(() => location.hash)).toBe('#/logg');
});

test('på telefonen foreslår Logg tur å legge Flylogg på hjemskjermen', async ({ browser }) => {
  const phone = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  await phone.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  const p = await phone.newPage();
  await p.goto('/');
  await p.waitForFunction(() => window.Store);
  await Promise.all([p.waitForEvent('load'), p.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await p.waitForFunction(() => window.Store?.me);
  await p.evaluate(() => { location.hash = '#/logg'; });
  const card = p.locator('.installapp');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Del turen rett fra flyappen');
  await expect(card).toContainText('Installer app');
  await phone.close();
});
