// Import og loggbok på mobil: sporet legges til en tur som er ført uten spor, det korte kortet for én tur, «Hvordan var
// turen?», gjennomgangen som kort på smal skjerm, det manuelle skjemaet og turene som mangler noe i loggboka.
// Alle data er oppdiktede (fixtures.mjs), og alt utenfor den lokale serveren svarer 404.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

const ALONE = { lat: 62.7, lon: 7.1, alt: 700 }; // langt fra startstedene i de andre testene
const PHONE = { width: 390, height: 844 };
let page, problems = [];
const own = () => page.evaluate(async () => (await Store.allFlights()).filter((f) => f.own !== false));
const file = (name, opts) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ start: ALONE, minutes: 30, ...opts }))) });
async function go(hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction(() => document.querySelector('#view h1'), null, { timeout: 15_000 });
}
// Ingenting på siden går utenfor skjermen i bredden
const noSideScroll = async (sel) => {
  const bad = await page.evaluate((s) => {
    const out = [];
    for (const t of document.querySelectorAll(s)) for (let e = t; e && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1) out.push(`${e.tagName}.${e.className}: ${e.scrollWidth} > ${e.clientWidth}`);
    if (document.documentElement.scrollWidth > innerWidth) out.push('siden');
    return out;
  }, sel);
  expect(bad, `${sel} går utenfor`).toEqual([]);
};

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
  // En vinge som heter det samme som i filene, og en tur ført for hånd 14. juni kl. 12:10 med notat og vind
  await page.evaluate(async () => {
    for (const f of await Store.allFlights()) if (f.own !== false) await Store.deleteFlight(f.id);
    Store.saveWings([{ id: 'w-test', name: 'Testvinge 1', category: 'PG', cls: 'B', aliases: ['Testvinge 1'], since: '2024-01-01', lastCheck: null, checkMonths: 24, active: true, ownership: 'egen', ownershipSet: true }]);
    Store.LS.set('sites', []);
    // Piloten har valgt hvem som ser nye turer (ellers stopper importen ved valget, se valg.spec.mjs)
    await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), visibility: 'offentlig' });
    await Store.putFlight({ id: 'manuell-1', date: '2025-06-14', start: CsvLog.osloTime('2025-06-14', '12:10'), category: 'PG', wingId: 'w-test', siteId: '', launchName: 'Prøvebakken',
      landingName: 'Hovedlanding', duration: 1800, starts: 1, track: null, stats: null, notes: 'Ført for hånd', wind: 'jevn', windFrom: 270, windMs: 3, rating: 4, visibility: 'privat', createdAt: Date.now() });
    await Store.flush();
  });
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('et spor fra samme dag og tid legges til turen som er ført uten spor, og turen åpnes med «Hvordan var turen?»', async () => {
  await page.setViewportSize(PHONE);
  await go('#/logg');
  // Avgang 12:01 norsk tid, ni minutter før turen som er ført
  await page.setInputFiles('#files', file('2025-06-14-kveld.igc', { seed: 51, t0: Date.UTC(2025, 5, 14, 10, 0) }));
  const q = page.locator('.quick');
  await expect(q).toContainText('Turen er klar til lagring');
  await expect(q).toContainText('Legges til turen du førte uten spor');
  await expect(page.locator('.attachsel')).toHaveValue('1');
  // Slippsonen er borte, og kortet og «Lagre» er på skjermen uten at man må rulle
  await expect(page.locator('#drop')).toBeHidden();
  await expect(q).toBeInViewport();
  await expect(page.locator('#saveAll')).toBeInViewport();
  await expect(page.locator('#saveAll')).toHaveText('Lagre turen');
  await noSideScroll('.quick');
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash === '#/tur/manuell-1');
  await expect(page.locator('#logtop')).toHaveAttribute('open', '');
  await expect(page.locator('#logtop h2')).toHaveText('Hvordan var turen?');
  const fs = await own();
  expect(fs).toHaveLength(1);
  expect(fs[0]).toMatchObject({ id: 'manuell-1', notes: 'Ført for hånd', rating: 4, windFrom: 270, windMs: 3, wind: 'jevn', visibility: 'privat', wingId: 'w-test' });
  expect(fs[0].track?.format).toBe('IGC');
  // Hva piloten lærte, føres i loggboka og vises i sammendraget
  await page.fill('#lb [name="lesson"]', 'Gikk for tidlig ut av termikken');
  await page.locator('#lb button.primary').click();
  await page.waitForFunction(async () => (await Store.getFlight('manuell-1'))?.lesson === 'Gikk for tidlig ut av termikken');
  await expect(page.locator('#logtop summary')).toContainText('Gikk for tidlig ut av termikken');
  // Poengene forklares for brukerne, ikke for utviklere
  await expect(page.locator('#view')).not.toContainText('igc-xc-score');
});

test('«Lagre som en ny tur» lar turen uten spor stå, og gjennomgangen blir kort på mobil', async () => {
  await page.evaluate(async () => {
    await Store.putFlight({ id: 'manuell-2', date: '2025-06-15', start: null, category: 'PG', wingId: 'w-test', siteId: '', launchName: 'Prøvebakken', landingName: 'Hovedlanding',
      duration: 1900, starts: 1, track: null, stats: null, notes: '', wind: '', rating: 0, visibility: 'privat', createdAt: Date.now() });
    await Store.flush();
  });
  await go('#/logg');
  await page.setInputFiles('#files', file('2025-06-15.igc', { seed: 52, t0: Date.UTC(2025, 5, 15, 9, 0) }));
  // Uten starttid holder det at flytida er omtrent den samme
  await expect(page.locator('.quick')).toContainText('Legges til turen du førte uten spor');
  await page.locator('#detail').click();
  await expect(page.locator('.tbl.review')).toBeVisible();
  await noSideScroll('#review');
  // Hver tur er et kort med navnet på feltet over valget
  const label = await page.locator('.tbl.review td[data-l="Vinge"]').first().evaluate((td) => getComputedStyle(td, '::before').content);
  expect(label).toContain('Vinge');
  await page.locator('.tbl.review .attachsel').selectOption('0');
  await expect(page.locator('.tbl.review')).toContainText('Lagres som en ny tur');
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/') && location.hash !== '#/tur/manuell-2');
  const fs = (await own()).filter((f) => f.date === '2025-06-15');
  expect(fs).toHaveLength(2);
  expect(fs.filter((f) => f.track)).toHaveLength(1);
});

test('det manuelle skjemaet: nytt startsted, starttid og «Lagre og legg inn en til»', async () => {
  await go('#/logg');
  await page.locator('[data-tab="man"]').click();
  const m = page.locator('#manual');
  await m.locator('[name="date"]').fill('2025-06-20');
  await m.locator('[name="startTime"]').fill('17:45');
  await m.locator('[name="siteId"]').selectOption('__ny');
  await m.locator('[name="newSite"]').fill('Prøvetoppen');
  await m.locator('[name="minutes"]').fill('12');
  await m.locator('[name="notes"]').fill('Første');
  await m.locator('button[value="igjen"]').click();
  await expect(page.locator('#toast')).toContainText('Fyll inn den neste');
  expect(await page.evaluate(() => location.hash)).toBe('#/logg');
  await expect(m.locator('[name="notes"]')).toHaveValue('');
  await expect(m.locator('[name="date"]')).toHaveValue('2025-06-20');
  await expect(m.locator('[name="newSite"]')).toHaveValue('Prøvetoppen');
  await m.locator('[name="minutes"]').fill('8');
  await m.locator('button[value="ferdig"]').click();
  await expect(page.locator('#view h1')).toHaveText('Turer');
  const fs = (await own()).filter((f) => f.date === '2025-06-20').sort((a, b) => a.duration - b.duration);
  expect(fs.map((f) => [f.launchName, f.siteId, f.duration])).toEqual([['Prøvetoppen', '', 480], ['Prøvetoppen', '', 720]]);
  // 17:45 norsk sommertid er 15:45 UTC
  expect(new Date(fs[1].start).toISOString()).toBe('2025-06-20T15:45:00.000Z');
});

test('turer som mangler noe i loggboka: linja på Oversikt, utvalget på Turer og «Neste» på turen', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await go('#/oversikt/2025');
  const todo = page.locator('.logtodo');
  await expect(todo).toContainText('i 2025 mangler vinge, vind, notat eller vurdering');
  await todo.locator('a').click();
  await page.waitForFunction(() => location.hash.split('?')[0] === '#/turer/loggbok/2025');
  await expect(page.locator('#fl')).toHaveValue('noe');
  // Turen med alt utfylt er ikke med, de fire andre er det
  await expect(page.locator('#list tbody tr')).toHaveCount(4);
  await page.locator('#list tbody tr').first().locator('a').first().click();
  await expect(page.locator('#view .ls-miss')).toContainText('Mangler');
  await expect(page.locator('.lognext a')).toContainText('Neste tur som mangler noe');
  await page.locator('.lognext a').click();
  await expect(page.locator('.lognext .muted')).toContainText('2 av 4');
});
