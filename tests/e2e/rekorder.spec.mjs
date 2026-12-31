// Klubbturene utenfor Klubb: rekordsiden på tvers av startstedene (#/rekorder, fane på Oversikt) og Turer med valget
// Alle / Klubb / Mine. Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());
test.describe.configure({ mode: 'serial' });

let page, problems = [];
// Rekordene per pilot regnes ut av timesjobben, så svaret fra serveren er oppdiktet her (formen fra src/extstats.js)
const BEST = { pending: 2, club: null, clubs: [{ id: '9975', name: 'Prøveklubben', short: 'Prøve', pilots: 3 }, { id: '9976', name: 'Testklubben', short: 'Test', pilots: 1 }],
  records: [
    { k: 'free', cls: 'PG', val: 187.4, trip: '9750011', date: '2025-05-12', pilotId: 'fl-1', pilot: 'Prøvepilot Alfa' },
    { k: 'free', cls: 'PG', val: 92.1, trip: '9750012', date: '2025-05-13', pilotId: 'fl-2', pilot: 'Prøvepilot Beta' },
    { k: 'sec', cls: 'PG', val: 25200, trip: '9750013', date: '2025-05-14', pilotId: 'fl-2', pilot: 'Prøvepilot Beta' },
    { k: 'alt', cls: 'HG', val: 3120, trip: '9750015', date: '2025-05-16', pilotId: 'fl-3', pilot: 'Prøvepilot Gamma' },
  ] };

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('lite3d', '1'));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/api/ext/track-stats/best*', (route) => route.fulfill({ json: BEST }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(async () => {
    await Store.ext.page({ kind: 'clubs', countryId: '160', html: "<table><tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=9975'>Prøveklubben</a></td><td bgcolor='white'>3</td></tr></table>" });
    const pilots = [1, 2, 3].map((i) => ({ extId: 97500 + i, name: 'Prøvepilot ' + ['Alfa', 'Beta', 'Gamma'][i - 1], flClub: 9975 }));
    const trips = Array.from({ length: 12 }, (_, i) => ({ tripId: 9760001 + i, pilotExtId: 97501 + (i % 3), date: `2025-0${4 + Math.floor(i / 4)}-${String(10 + (i % 4)).padStart(2, '0')}`,
      time: `1${i % 6}:15`, durationSec: 600 + i * 300, distanceKm: i * 3.1, takeoff: 'Prøveheia', startId: 9976001, cls: 'PG', starts: 1 }));
    await Store.ext.import(pilots, trips);
  });
});
test.afterAll(async () => { await page.close(); });

test('rekordsiden er en fane på Oversikt og viser klubbrekordene med pilot og tur, og bare dine under Mine', async () => {
  await page.evaluate(() => { location.hash = '#/oversikt'; });
  await page.locator('.pagetabs a[href="#/rekorder"]').click();
  await expect(page.locator('#view h1')).toHaveText('Rekorder');
  const card = page.locator('#rrec');
  await expect(card.locator('h2')).toHaveText('Rekorder');
  await expect(card.locator('[data-rec="free"] .srec-v')).toContainText('187,4 km');
  await expect(card.locator('[data-rec="free"] .srec-v a[href="#/tur/x-9750011"]')).toHaveCount(1);
  await expect(card.locator('[data-rec="free"] .kpi-s a[href="#/klubbpiloter/fl-1"]')).toContainText('Prøvepilot Alfa');
  await expect(page.locator('#rnote')).toContainText('2 klubbpiloter er ikke regnet ut ennå');
  // Klassene: paraglider først, hang i egen fane
  await card.locator('[data-rc="HG"]').click();
  await expect(card.locator('[data-rec="alt"] .srec-v')).toContainText('3');
  // Klubbvalget og Alle / Klubb / Mine står i adressen
  await expect(page.locator('#rclub')).toBeVisible();
  await page.locator('#rclub').selectOption('9975');
  await expect(page).toHaveURL(/#\/rekorder\?klubb=9975$/);
  await page.locator('#rvis [data-vis="klubb"]').click();
  await expect(page).toHaveURL(/#\/rekorder\?vis=klubb&klubb=9975$/);
  await expect(page.locator('#rvis [data-vis="klubb"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#rvis [data-vis="mine"]').click();
  await expect(page).toHaveURL(/#\/rekorder\?vis=mine$/);
  await expect(page.locator('#rrec')).not.toContainText('Prøvepilot Alfa');
  await expect(page.locator('#rnote')).toHaveText('Bare dine turer i Flylogg.');
});

test('rekordkortet har «Prøv igjen» når klubbrekordene ikke kan hentes', async () => {
  let fail = true;
  await page.route('**/api/ext/track-stats/best*', (route) => (fail ? route.fulfill({ status: 500, json: { error: 'Prøvefeil' } }) : route.fulfill({ json: BEST })));
  await page.evaluate(() => { location.hash = '#/rekorder?vis=klubb'; });
  await expect(page.locator('#rrec')).toContainText('Klubbturene kunne ikke hentes nå');
  fail = false;
  await page.locator('#rrec [data-rretry]').click();
  await expect(page.locator('#rrec [data-rec="free"] .srec-v')).toContainText('187,4 km');
  await page.unroute('**/api/ext/track-stats/best*');
  await page.route('**/api/ext/track-stats/best*', (route) => route.fulfill({ json: BEST }));
});

test('Turer: Mine er loggboka, Klubb og Alle viser klubbturene for året med lenker til turen og piloten', async () => {
  await page.evaluate(() => { location.hash = '#/turer'; });
  await expect(page.locator('#tvis [data-vis=""]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#list')).toBeAttached();
  await page.locator('#tvis [data-vis="klubb"]').click();
  await expect(page).toHaveURL(/#\/turer\?vis=klubb$/);
  await page.locator('#tyear').selectOption('2025');
  await expect(page).toHaveURL(/#\/turer\?vis=klubb&ar=2025$/);
  const rows = page.locator('#tlist tbody tr');
  await expect(rows).toHaveCount(12);
  // Nyeste først: 2025-06-13 (nr. 12)
  await expect(rows.first().locator('a[href="#/tur/x-9760012"]')).toHaveCount(1);
  await expect(rows.first().locator('a[href^="#/klubbpiloter/fl-"]')).toContainText('Prøvepilot');
  await page.locator('#tvis [data-vis="alle"]').click();
  await expect(page).toHaveURL(/#\/turer\?vis=alle&ar=2025$/);
  await expect(rows).toHaveCount(12); // ingen egne turer i 2025 her
  await page.locator('#tvis [data-vis=""]').click();
  await expect(page).toHaveURL(/#\/turer$/);
  await expect(page.locator('#list')).toBeAttached();
  expect(problems).toEqual([]);
});
