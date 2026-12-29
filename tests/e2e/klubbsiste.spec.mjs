// Siste turer på klubbsiden: en tabell med de nyeste klubbturene først, flere rader med knappen, og plass på mobil.
// Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());
test.describe.configure({ mode: 'serial' });

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 800 };
let page, problems = [];

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('lite3d', '1'));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(async () => {
    await Store.ext.page({ kind: 'clubs', countryId: '160', html: "<table><tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=9975'>Prøveklubben</a></td><td bgcolor='white'>3</td></tr></table>" });
    const pilots = [1, 2, 3].map((i) => ({ extId: 97500 + i, name: 'Prøvepilot ' + ['Alfa', 'Beta', 'Gamma Langnavnesen-Testmyren'][i - 1], flClub: 9975 }));
    const trips = Array.from({ length: 27 }, (_, i) => ({ tripId: 9750001 + i, pilotExtId: 97501 + (i % 3), date: `2025-0${4 + Math.floor(i / 9)}-${String(10 + (i % 9)).padStart(2, '0')}`,
      time: `1${i % 6}:15`, durationSec: 600 + i * 300, distanceKm: i % 4 ? i * 2.1 : 0, takeoff: i % 2 ? 'Prøvefjellet nordvest øvre startplate' : 'Prøveheia', startId: 9975001 + (i % 2), cls: i % 5 ? 'PG' : 'HG', starts: 1 }));
    await Store.ext.import(pilots, trips);
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: 'x', extClub: '9975' });
  });
});
test.afterAll(async () => {
  await page.evaluate(() => Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: 'fl', extClub: '', extSites: {} }));
  await page.close();
});

test('siste turer: nyeste først, 20 om gangen, og lenker til turen og piloten', async () => {
  await page.setViewportSize(WIDE);
  await page.evaluate(() => { location.hash = '#/klubb/2025'; });
  const rows = page.locator('#xrecentt tbody tr');
  await expect(rows).toHaveCount(20);
  // Den nyeste turen er 2025-06-18 (nr. 27), og den lenker til turen og piloten
  await expect(rows.first().locator('a[href="#/tur/x-9750027"]')).toHaveCount(1);
  await expect(rows.first().locator('a[href^="#/klubbpiloter/fl-"]')).toContainText('Prøvepilot');
  const dates = await rows.locator('td:first-child a').allTextContents();
  expect(dates.length).toBe(20);
  await expect(page.locator('#xrecent .card-head')).toContainText('hentet');
  // Startstedet lenker til flystedet det er koblet til, ellers til siden for startstedet hos kilden
  await page.evaluate(() => {
    Store.LS.set('sites', [...Store.LS.get('sites', []).filter((x) => x.site !== 'proveheia-k'), { site: 'proveheia-k', siteName: 'Prøveheia', lat: 61.2, lon: 10.4, ele: 900, source: 'eget', custom: true }]);
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extSites: { 9975001: 'proveheia-k' } });
    location.hash = '#/klubb'; location.hash = '#/klubb/2025';
  });
  await expect(rows.first().locator('a[href="#/flysted/proveheia-k"]')).toHaveText('Prøveheia');
  await expect(rows.nth(1).locator('a[href^="#/flysted/fl-"]')).toHaveCount(1);
  await expect(page.locator('#xtops .top', { hasText: 'Mest brukte startsteder' }).locator('a[href="#/flysted/proveheia-k"]')).toHaveCount(1);
  await page.click('#xrecentm');
  await expect(rows).toHaveCount(27);
  await expect(page.locator('#xrecentm')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('siste turer: tabellen får plass på mobil, uten sidelengs rulling', async () => {
  await page.setViewportSize(PHONE);
  await page.evaluate(() => { location.hash = '#/klubb'; location.hash = '#/klubb/2025'; });
  await expect(page.locator('#xrecentt tbody tr')).toHaveCount(20);
  const bad = await page.evaluate(() => {
    const t = document.querySelector('#xrecentt'), out = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push('siden', ...[...document.querySelectorAll('#view *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map((e) => e.tagName + '.' + e.className + '#' + e.id + ' ' + Math.round(e.getBoundingClientRect().right)));
    for (const c of t.querySelectorAll('td')) { const b = c.getBoundingClientRect(); if (b.width && (b.left < -1 || b.right > innerWidth + 1)) out.push(c.textContent.trim().slice(0, 40)); }
    return out;
  });
  expect(bad).toEqual([]);
  if (process.env.SHOT_DIR) {
    await page.locator('#xrecent').screenshot({ path: process.env.SHOT_DIR + '/mobil.png' });
    await page.setViewportSize(WIDE);
    await page.locator('#xrecent').screenshot({ path: process.env.SHOT_DIR + '/pc.png' });
  }
  expect(problems).toEqual([]);
});

test('delte turer: pilot og startsted i lister og topplister lenker videre', async () => {
  await page.setViewportSize(WIDE);
  const me = await page.evaluate(async () => {
    await Store.putFlight({ id: 'klubbsiste-delt', date: '2025-06-20', duration: 3600, starts: 1, category: 'PG', visibility: 'klubb', siteId: 'proveheia-k', launchName: 'Prøveheia', createdAt: Date.now() });
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: 'fl' });
    location.hash = '#/klubb'; location.hash = '#/klubb/2025';
    return Store.me.id;
  });
  const href = '#/piloter/' + encodeURIComponent(me);
  await expect(page.locator(`#clist a[href="${href}"]`).first()).toBeVisible();
  await expect(page.locator('#clist a[href="#/flysted/proveheia-k"]').first()).toBeVisible();
  await expect(page.locator(`.tops a[href="${href}"]`).first()).toBeVisible();
  await page.evaluate(() => Store.deleteFlight('klubbsiste-delt'));
  expect(problems).toEqual([]);
});

test('profilen til en klubbpilot viser klubben, med lenke til klubbsiden', async () => {
  await page.setViewportSize(WIDE);
  await page.evaluate(() => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: 'fl', extClub: '' }); location.hash = '#/klubbpiloter/fl-97501'; });
  const link = page.locator('#view .pclubs a');
  await expect(link).toHaveText('Prøveklubben');
  await expect(link).toHaveAttribute('href', '#/klubb?klubb=9975');
  await link.click();
  await expect(page.locator('#view h1')).toHaveText('Prøveklubben');
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).clubSrc)).toBe('x');
  expect(problems).toEqual([]);
});

test('en tur uten startsted hos kilden og med flere starter sier det, i lista og på turen', async () => {
  await page.setViewportSize(WIDE);
  await page.evaluate(async () => {
    await Store.ext.import([{ extId: 97501, name: 'Prøvepilot Alfa', flClub: 9975 }],
      [{ tripId: 9750099, pilotExtId: 97501, date: '2025-06-30', time: '13:50', durationSec: 12600, distanceKm: 3, takeoff: null, startId: null, cls: 'PG', starts: 10 }]);
    location.hash = '#/klubb'; location.hash = '#/klubb/2025';
  });
  const first = page.locator('#xrecentt tbody tr').first();
  await expect(first.locator('a[href="#/tur/x-9750099"]')).toHaveCount(1);
  await expect(first).toContainText('Startsted ikke oppgitt');
  await expect(first).toContainText('3 t 30 min / 10 starter');
  await first.locator('a[href="#/tur/x-9750099"]').click();
  await expect(page.locator('#view .facts')).toContainText('Startsted ikke oppgitt');
  await expect(page.locator('#view .facts')).toContainText('samlet for 10 starter, ført uten spor');
  expect(problems).toEqual([]);
});

test('alle år: tallene fra summene, turer per år, og årsvalget i adressen', async () => {
  await page.setViewportSize(WIDE);
  await page.evaluate(() => Store.ext.import([{ extId: 97501, name: 'Prøvepilot Alfa', flClub: 9975 }],
    [{ tripId: 9750101, pilotExtId: 97501, date: '2023-07-02', time: '12:00', durationSec: 1200, distanceKm: 4, takeoff: 'Prøveheia', startId: 9975001, cls: 'PG', starts: 1 }]));
  await page.evaluate(() => { location.hash = '#/klubb'; location.hash = '#/klubb/alle'; });
  await expect(page.locator('#cyear')).toHaveValue('alle');
  await expect(page.locator('.kpis .kpi').first()).toContainText('alle år');
  const all = +(await page.locator('.kpis .kpi .kpi-v').first().textContent()).replace(/\D/g, '');
  await expect(page.locator('svg[aria-label^="Turer per år"]')).toHaveAttribute('aria-label', /2023: 1 turer.*2025: 2\d turer/);
  await expect(page.locator('#xtops').locator('..').locator('h2')).toContainText('alle år');
  await page.locator('#cyear').selectOption('2025');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/klubb/2025');
  await expect(page.locator('.kpis .kpi .kpi-v').first()).not.toHaveText(String(all));
  await expect(page.locator('svg[aria-label^="Turer per år"]')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('pilotsiden: turer per år og årsvalget styrer tallene, også i adressen', async () => {
  await page.setViewportSize(WIDE);
  const me = await page.evaluate(async () => {
    await Store.putFlight({ id: 'pilotaar-1', date: '2024-05-02', duration: 1800, starts: 1, category: 'PG', visibility: 'klubb', createdAt: Date.now() });
    await Store.putFlight({ id: 'pilotaar-2', date: '2025-05-02', duration: 3600, starts: 1, category: 'PG', visibility: 'klubb', createdAt: Date.now() });
    return Store.me.id;
  });
  await page.evaluate((h) => { location.hash = h; }, '#/piloter/' + encodeURIComponent(me));
  await expect(page.locator('#pychart svg')).toHaveAttribute('aria-label', /Turer per år.*2024: 1 turer.*2025: 1 turer/);
  await expect(page.locator('#pyear')).toHaveValue('');
  await page.locator('#pyear').selectOption('2024');
  await expect(page.locator('#pkpis .kpi').first()).toContainText('i 2024');
  await expect(page.locator('#pkpis .kpi-v').first()).toHaveText('1');
  expect(await page.evaluate(() => location.hash)).toContain('?ar=2024');
  await expect(page.locator('#pyears tr.mine')).toHaveAttribute('data-y', '2024');
  await page.evaluate(() => Promise.all([Store.deleteFlight('pilotaar-1'), Store.deleteFlight('pilotaar-2')]));
  expect(problems).toEqual([]);
});
