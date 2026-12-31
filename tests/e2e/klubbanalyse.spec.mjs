// Analysen av klubbsporene (beslutning 0014): sporene analyseres i nettleseren og lagres med versjon, så de ikke
// analyseres på nytt. Oppdiktede piloter, turer og spor, hentet av testbrukeren «klubbvenn».
import { test, expect } from '@playwright/test';
import { track, kml } from './fixtures.mjs';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

test('klubbsporene analyseres én gang, og resultatet har avgang, høyde og termikk', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store && Store.me);
  const pts = [1, 2, 3].map((i) => track({ minutes: 60, seed: 700 + i, legs: [{ climbTo: 1800, glideKm: 3, bearing: 90 }] }));
  const r = await page.evaluate(async (tracks) => {
    const flights = tracks.map((_, i) => ({ tripId: String(970001 + i), pilotExtId: '870001', date: '2025-06-1' + i, time: '12:00', durationSec: 3600, starts: 1, distanceKm: 3, cls: 'PG', takeoff: 'Teststart', startId: '870099', countryId: '160', hasTrack: true }));
    await Store.ext.import([{ extId: '870001', name: 'Analyse Testpilot', club: 'Testklubb' }], flights);
    for (let i = 0; i < tracks.length; i++) await Store.ext.putTrack(String(970001 + i), tracks[i]);
    const before = await ExtStats.count();
    const n = await ExtStats.run();
    const again = await ExtStats.run();
    const after = await ExtStats.count();
    return { before, n, again, after, todo: (await Store.ext.statsTodo(ExtStats.V, 10)).trips };
  }, pts.map((p) => kml(p)));
  expect(r.before.done).toBe(0);
  expect(r.n).toBeGreaterThanOrEqual(3);
  expect(r.again).toBe(0);
  expect(r.after.done).toBe(r.after.tracks);
  expect(r.todo).toEqual([]);
  // Sammendraget for ett spor, rett fra analysen
  const s = await page.evaluate(async (k) => ExtStats.summary(Analysis.analyze(Parsers.parse('t.kml', k))), kml(pts[0]));
  expect(s.to).toHaveLength(4);
  expect(s.maxAlt).toBeGreaterThan(1500);
  expect(s.nTh).toBeGreaterThan(0);
  expect(s.time).toBe(true);
  // Klubbsiden viser ikke merknaden når alt er analysert
  await page.goto('/#/klubb');
  await expect(page.locator('.page-head, .tabs').first()).toBeVisible();
  await expect(page.locator('#xsclub')).toHaveCount(0);
  // Siden for kilden viser hvor mange som er analysert
  await page.goto('/#/kilde');
  await expect(page.locator('#xsn')).toContainText('spor er analysert');
  // Startretning, flytid og termikk per startsted, og på flystedet startstedet er koblet til
  const site = await page.evaluate(() => Store.ext.siteTrackStats(['870099']));
  expect(site.n).toBe(3);
  expect(site.sec).toBeGreaterThan(3000);
  expect(site.dirs.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  expect(site.to).toHaveLength(3);
  await page.evaluate(() => {
    Store.LS.set('sites', [...Store.LS.get('sites', []), { site: 'analyseheia', siteName: 'Analyseheia', lat: 61.2, lon: 10.4, ele: 900, source: 'eget', custom: true }]);
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extSites: { ...(Store.LS.get('prefs', {}).extSites || {}), 870099: 'analyseheia' } });
  });
  await page.goto('/#/flysted/analyseheia');
  await expect(page.locator('#xsite')).toContainText('Fra klubbsporene (3 spor)');
  await expect(page.locator('#xsite svg[role="img"]').first()).toHaveAttribute('aria-label', /Startretning: flest fra/);
  // Klubbturene er med under «Alle» i statistikken: alle pilotene, nyeste først, med lenke til turen og piloten
  await page.locator('#sttabs [data-tab="stat"]').click();
  await expect(page.locator('#strows tbody tr')).toHaveCount(3);
  await expect(page.locator('#stkpis .kpi').first()).toContainText('3');
  await expect(page.locator('#stnote')).toContainText('3 klubbturer');
  await expect(page.locator('#strows tbody tr').first()).toContainText('12. juni 2025');
  await expect(page.locator('#strows a[href="#/klubbpiloter/fl-870001"]').first()).toHaveText('Analyse Testpilot');
  await expect(page.locator('#strows a[href="#/tur/x-970003"]')).toHaveCount(1);
  // Rekordene herfra for alle klubbturene: flytid, fri distanse og høyde fra sporene, med lenke til turen og piloten
  await expect(page.locator('#strec')).toContainText('Rekorder herfra');
  await expect(page.locator('#strec [data-rec="sec"]')).toContainText('Analyse Testpilot');
  await expect(page.locator('#strec [data-rec="free"] .srec-v a')).toHaveAttribute('href', /^#\/tur\/x-97000\d$/);
  await expect(page.locator('#strec [data-rec="alt"]')).toContainText('moh');
  await expect(page.locator('#strec')).not.toContainText('ikke regnet ut på nytt');
  // Valget øverst styrer hele Statistikk: «Mine» viser bare dine turer, og klubbsporene gjelder ikke dem
  await expect(page.locator('#stpick')).toBeVisible();
  await page.locator('#stf [data-vis="mine"]').click();
  await expect(page.locator('#strows tbody tr')).toHaveText(['Ingen turer herfra ennå.']);
  await expect(page.locator('#stkpis .kpi').first()).toContainText('0');
  await expect(page.locator('#xsite')).toBeHidden();
  expect(await page.evaluate(() => location.hash)).toContain('vis=mine');
  await page.locator('#stf [data-vis="klubb"]').click();
  await expect(page.locator('#strows tbody tr')).toHaveCount(3);
  await expect(page.locator('#xsite')).toBeVisible();
  await page.locator('#stf [data-vis=""]').click();
  await expect(page.locator('#strows tbody tr')).toHaveCount(3);
  expect(await page.evaluate(() => location.hash)).not.toContain('vis=');
  // Én søyle i «Turer per år» fyller ikke hele bredden
  const w = await page.locator('#styears svg rect').first().getAttribute('width');
  expect(parseFloat(w)).toBeLessThanOrEqual(12);
  // Året: turer per år for alle år, og et år valgt gir bare turene, tallene og sporene det året, også i adressen
  await expect(page.locator('#styears svg')).toHaveAttribute('aria-label', /Turer per år/);
  await expect(page.locator('#styr option')).toHaveText(['Alle år', '2025']);
  await page.locator('#styr').selectOption('2025');
  await expect(page.locator('#stmonthsh')).toHaveText('Turer per måned i 2025');
  await expect(page.locator('#strows tbody tr')).toHaveCount(3);
  await expect(page.locator('#xsite')).toContainText('Fra klubbsporene (3 spor)');
  expect(await page.evaluate(() => location.hash)).toContain('ar=2025');
  await page.goto('/#/flysted/analyseheia?fane=statistikk&ar=2024');
  await expect(page.locator('#styr')).toHaveValue('2024');
  await expect(page.locator('#strows tbody tr')).toHaveText(['Ingen turer herfra ennå.']);
  await expect(page.locator('#xsite')).toHaveCount(0);
  await page.locator('#styr').selectOption('');
  await expect(page.locator('#strows tbody tr')).toHaveCount(3);
  expect(await page.evaluate(() => location.hash)).not.toContain('ar=');
  // Utvikling for klubben: turene med spor fra klubbpilotene, med dine tall ved siden av. Mine er standard.
  await page.goto('/#/utvikling/all');
  await expect(page.locator('#devw [data-vis=""]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#devw [data-vis="alle"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/utvikling/all?vis=alle');
  await expect(page.locator('#devg .kpi').first()).toContainText('3');
  await page.goto('/#/utvikling/all?vis=klubb');
  await expect(page.locator('#devw [data-vis="klubb"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#devg .kpi').first()).toContainText('3');
  await expect(page.locator('#devg .trends')).toBeVisible();
  await page.locator('#devp').selectOption('12m');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/utvikling/12m?vis=klubb');
  // Adressen til startstedet hos kilden går til flystedet det er koblet til
  await page.evaluate(() => Store.LS.save('prefs', Store.LS.get('prefs', {})));
  await page.goto('/#/flysted/fl-870099');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/flysted/analyseheia');
  // Et startsted som ikke er koblet til et flysted, får sin egen side med turene derfra
  await page.evaluate(() => Store.ext.import([{ extId: '870002', name: 'Annen Testpilot', club: 'Testklubb' }],
    [{ tripId: '970020', pilotExtId: '870002', date: '2025-08-01', time: '13:00', durationSec: 1200, starts: 1, distanceKm: 2, cls: 'PG', takeoff: 'Ukoblet topp', startId: '870098', countryId: '160' }]));
  await page.goto('/#/flysted/fl-870098');
  await expect(page.locator('#view h1')).toHaveText('Ukoblet topp');
  await expect(page.locator('#xstrows tbody tr')).toHaveCount(1);
  await expect(page.locator('#xstrows a[href="#/klubbpiloter/fl-870002"]')).toHaveText('Annen Testpilot');
});

test('klubbsiden viser hvor mange klubbspor som mangler analyse, og forsvinner når de er analysert', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store && Store.me);
  const p = track({ minutes: 40, seed: 777, legs: [{ climbTo: 1500, glideKm: 2, bearing: 45 }] });
  await page.evaluate(async (k) => {
    await Store.ext.import([{ extId: '870001', name: 'Analyse Testpilot', club: 'Testklubb' }],
      [{ tripId: '970009', pilotExtId: '870001', date: '2025-07-01', time: '12:00', durationSec: 2400, starts: 1, distanceKm: 2, cls: 'PG', takeoff: 'Teststart', startId: '870099', countryId: '160', hasTrack: true }]);
    await Store.ext.putTrack('970009', k);
  }, kml(p));
  await page.goto('/#/klubb');
  await expect(page.locator('#xsclub')).toContainText('klubbspor er analysert');
  await expect(page.locator('#xsclub')).toContainText('av seg selv på serveren');
  await expect(page.locator('#xsclub button')).toHaveCount(0);
  // Analysen gjort (i drift av jobben på serveren, src/trackstats.js): merknaden forsvinner
  await page.evaluate(() => ExtStats.run());
  await page.goto('/#/oversikt');
  await page.goto('/#/klubb');
  await expect(page.locator('.tabs').first()).toBeVisible();
  await expect(page.locator('#xsclub')).toHaveCount(0);
});

test('turene herfra viser hvor mange som var i lufta samtidig', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store && Store.me);
  await page.evaluate(async () => {
    const f = (trip, pilot, time, sec) => ({ tripId: trip, pilotExtId: pilot, date: '2025-06-20', time, durationSec: sec, starts: 1, distanceKm: 2, cls: 'PG', takeoff: 'Samtidigstart', startId: '870199', countryId: '160', hasTrack: false });
    await Store.ext.import([{ extId: '870011', name: 'Samtidig Testpilot A', club: 'Testklubb' }, { extId: '870012', name: 'Samtidig Testpilot B', club: 'Testklubb' }, { extId: '870013', name: 'Samtidig Testpilot C', club: 'Testklubb' }],
      [f('970101', '870011', '12:00', 3600), f('970102', '870012', '12:30', 3600), f('970103', '870013', '15:00', 600)]);
    Store.LS.set('sites', [...Store.LS.get('sites', []), { site: 'samtidigheia', siteName: 'Samtidigheia', lat: 61.5, lon: 10.9, ele: 800, source: 'eget', custom: true }]);
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extSites: { ...(Store.LS.get('prefs', {}).extSites || {}), 870199: 'samtidigheia' } });
  });
  await page.goto('/#/flysted/samtidigheia?fane=statistikk');
  await expect(page.locator('#strows tbody tr')).toHaveCount(3);
  const row = (trip) => page.locator('#strows tbody tr', { has: page.locator(`a[href="#/tur/x-${trip}"]`) });
  await expect(row('970101').locator('td').last()).toHaveText('+1');
  await expect(row('970102').locator('td').last().locator('a')).toHaveAttribute('href', '#/dag/2025-06-20/samtidigheia');
  await expect(row('970103').locator('td').last()).toHaveText('');
  // Uten spor: ingen rekorder (turer uten spor er bare for antall turer og flytid)
  await expect(page.locator('#strec')).toBeHidden();
  await expect(page.locator('#stkpis .kpi', { hasText: 'Piloter' }).locator('.kpi-v')).toHaveText('3');
  // Feil fra drift: når klubbdatabasen er opptatt, sier kortet tydelig fra øverst at rekordene ikke gjelder alle, og kan prøve igjen
  await page.route('**/api/ext/track-stats/records*', (r) => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'Retry-After': '1' }, body: '{"error":"Databasen er opptatt"}' }));
  await page.reload();
  const warn = page.locator('#strec .srec-warn');
  await expect(warn).toContainText('ikke alle herfra', { timeout: 20000 });
  await expect(warn.locator('[data-rretry]')).toBeVisible();
});
