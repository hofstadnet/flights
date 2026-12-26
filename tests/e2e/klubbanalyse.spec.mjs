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
