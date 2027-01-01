// Spør om turene (#/spor): egen side i menyen for dem som kan spørre, svaret med tabellen og kartet fra databasen, rutene
// som nådde fram og ikke, og oppfølgingsspørsmål med de forrige spørsmålene. Svaret fra serveren lages her (ingen modell
// spørres), med oppdiktede steder og turer.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const ANSWER = {
  text: 'Fant 2 turer fra Oppdiktet start innom Oppdiktet knaus mot Oppdiktet topp. 1 nådde fram, den andre kom 2,3 km fra.',
  checked: true, model: 'claude-haiku-5-5', rounds: 3, tokens: { in: 9000, out: 400 }, usd: 0.0011, nok: 0.0121, map: null, mapAsked: true,
  result: {
    kind: 'flights', used: ['dine, delte og klubbturene', 'fra Oppdiktet start'], sort: 'nærmest målet', total: 2, reached: 1,
    marks: [{ name: 'Oppdiktet start', at: [60.5, 10], kind: 'start' }, { name: 'Oppdiktet knaus', at: [60.52, 10.05], kind: 'via' }, { name: 'Oppdiktet topp', at: [60.55, 10.1], kind: 'goal' }],
    lines: [{ id: 'x-101', own: false, reached: true, pts: [[60.5, 10], [60.52, 10.05], [60.549, 10.099]] }, { id: 'x-102', own: false, reached: false, pts: [[60.5, 10], [60.52, 10.05], [60.535, 10.07]] }],
    rows: [
      { id: 'x-101', href: '#/tur/x-101', date: '2026-06-10', pilot: 'Oppdiktet Klubbpilot', takeoff: 'Oppdiktet start', wing: 'Oppdiktet Vinge', duration: '1 t', km: 9.5, alt: 1400, track: true, goalKm: 0, reached: true, landed: false },
      { id: 'x-102', href: '#/tur/x-102', date: '2026-06-11', pilot: 'Oppdiktet Klubbpilot', takeoff: 'Oppdiktet start', wing: 'Oppdiktet Vinge', duration: '1 t', km: 9.5, alt: 1400, track: true, goalKm: 2.3, reached: false, landed: false },
    ],
  },
};

test('egen side i menyen, svaret med kart og nådd fram, og oppfølging med de forrige spørsmålene', async ({ page }) => {
  const problems = [], bodies = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.route('**/api/ask', async (route) => { bodies.push(route.request().postDataJSON()); await route.fulfill({ json: ANSWER }); });
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await expect(page.locator('.side [data-nav="spor"]')).toHaveCount(1);
  expect(await page.evaluate(() => fetch('api/produkt/v1/meny').then((r) => r.json()).then((j) => j.items.some((x) => x.id === 'spor')))).toBe(true);
  await page.evaluate(() => { location.hash = '#/spor'; });
  await expect(page.locator('#view h1')).toContainText('Spør om turene');
  await page.fill('#askq', 'Alle turer fra Oppdiktet start mot Oppdiktet topp via Oppdiktet knaus');
  await page.locator('#askgo').click();
  await expect(page.locator('.ask-text')).toContainText('1 nådde fram');
  await expect(page.locator('#asklog tbody tr')).toHaveCount(2);
  await expect(page.locator('#asklog tbody tr').first()).toContainText('Nådde fram');
  await expect(page.locator('#asklog tbody tr').nth(1)).toContainText('2,3 km igjen');
  await expect(page.locator('#asklog th', { hasText: 'Pilot' })).toHaveCount(1);
  await expect(page.locator('#askmap path.leaflet-interactive')).toHaveCount(5); // to ruter og tre steder
  await expect(page.locator('#askmap .ask-mark')).toHaveCount(3);
  expect(bodies[0].prev).toEqual([]);
  // Oppfølging: det forrige spørsmålet og svaret går med, og kartet står bare på det siste svaret
  await page.fill('#askq', 'Hvem av dem var raskest?');
  await page.locator('#askgo').click();
  await expect(page.locator('.ask-turn')).toHaveCount(2);
  await expect(page.locator('#askmap')).toHaveCount(1);
  expect(bodies[1].prev).toEqual([{ q: 'Alle turer fra Oppdiktet start mot Oppdiktet topp via Oppdiktet knaus', a: ANSWER.text }]);
  await page.locator('#asknew').click();
  await expect(page.locator('.ask-turn')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('VIP med rettigheten får siden i menyen', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('vip', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await expect(page.locator('.side [data-nav="spor"]')).toHaveCount(1);
});

test('uten rettigheten står ikke Spør om turene i menyen, og serveren sier nei', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await expect(page.locator('.side [data-nav="sok"]')).toHaveCount(1);
  await expect(page.locator('.side [data-nav="spor"]')).toHaveCount(0);
  expect(await page.evaluate(() => fetch('api/produkt/v1/meny').then((r) => r.json()).then((j) => j.items.some((x) => x.id === 'spor')))).toBe(false);
  const status = await page.evaluate(() => fetch('api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: 'Hvor mange turer?' }) }).then((r) => r.status));
  expect(status).toBe(403);
});
