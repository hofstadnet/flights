// Gamle logger fra regneark (CSV) på Logg tur: tolking, kobling av vinger, rader med feil og doble turer.
// Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

let page, problems = [];
const own = () => page.evaluate(async () => (await Store.allFlights()).filter((f) => f.own !== false));
// Norsk Excel: semikolon, BOM og overskrift på norsk. Linje 4 har feil dato, linje 5 er lik linje 2.
const CSV = '\uFEFFDato;Startsted;Vinge;Starter;Flytid;Notat;Pilot-nr\r\n'
  + '15.06.2019;Prøvefjellet;Prøvevinge 2;2;1:25;Fin dag, "rolig";7\r\n'
  + '2019-06-16 14:05;Prøvefjellet;Prøvevinge 2;1;45;;7\r\n'
  + 'i fjor;Prøvefjellet;;1;10;;7\r\n'
  + '15.06.2019;Prøvefjellet;Prøvevinge 2;2;1:25;Fin dag, "rolig";7\r\n';
const file = { name: 'gammel-logg.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) };

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage();
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(async () => { Store.saveWings([]); await Store.flush(); });
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

async function openCsv() {
  await page.evaluate(() => { location.hash = '#/turer'; });
  await page.evaluate(() => { location.hash = '#/logg'; });
  await expect(page.locator('#view h1')).toHaveText('Logg tur');
  await page.locator('[data-tab="man"]').click();
  await expect(page.locator('.csvcard')).toContainText('Gamle logger fra regneark');
}

test('et regneark blir turer uten spor, med vinge, starter, flytid og notat', async () => {
  await openCsv();
  await page.setInputFiles('#csvfile', file);
  const box = page.locator('#csvreview');
  await expect(box).toContainText('Kolonner som ikke brukes: Pilot-nr');
  await expect(page.locator('#csvsave')).toHaveText('Lagre 2 turer');
  await expect(box.locator('.csvrows')).toContainText('Samme som en rad over');
  await box.locator('summary').click();
  await expect(box).toContainText('Linje 4: ukjent dato «i fjor»');
  await expect(box.locator('[data-csvwing="0"]')).toHaveValue('__new');
  await page.selectOption('#csvvis', 'privat');
  await page.locator('#csvsave').click();
  await page.waitForFunction(() => location.hash === '#/turer');

  const fs = (await own()).sort((a, b) => a.date.localeCompare(b.date));
  expect(fs.map((f) => [f.date, f.starts, f.duration, f.launchName, f.visibility, !!f.track])).toEqual([
    ['2019-06-15', 2, 85 * 60, 'Prøvefjellet', 'privat', false],
    ['2019-06-16', 1, 45 * 60, 'Prøvefjellet', 'privat', false],
  ]);
  expect(fs[0].notes).toBe('Fin dag, "rolig"');
  expect(fs[0].start).toBeNull();
  expect(new Date(fs[1].start).toISOString(), 'starttid i norsk sommertid').toBe('2019-06-16T12:05:00.000Z');
  const ws = await page.evaluate(() => Store.wings());
  expect(ws.map((w) => w.name)).toEqual(['Prøvevinge 2']);
  expect(fs.every((f) => f.wingId === ws[0].id)).toBe(true);
});

test('samme regneark en gang til gir ingen doble turer', async () => {
  await openCsv();
  await page.setInputFiles('#csvfile', file);
  await expect(page.locator('#csvsave')).toHaveText('Lagre 0 turer');
  await expect(page.locator('#csvsave')).toBeDisabled();
  await expect(page.locator('#csvreview .csvrows')).toContainText('Finnes fra før');
  // Vingen finnes nå og kobles av seg selv
  await expect(page.locator('[data-csvwing="0"] option:checked')).toHaveText('Prøvevinge 2');
});

test('malen kan lastes ned og leses inn igjen', async () => {
  await openCsv();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#csvtpl').click()]);
  expect(dl.suggestedFilename()).toBe('flylogg-mal.csv');
  const path = await dl.path();
  await page.setInputFiles('#csvfile', path);
  await expect(page.locator('#csvsave')).toHaveText('Lagre 2 turer');
  await page.locator('#csvclear').click();
  await expect(page.locator('#csvreview')).toBeEmpty();
});
