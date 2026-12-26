// Fanene på Oversikt og Klubb: gamle lenker virker, menyen markerer hovedsiden, og kort som er foldet sammen, huskes.
// Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

const watch = (page) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  return problems;
};
async function login(page, user) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store?.me);
  await expect(page.locator('#view h1').first()).toBeVisible();
}
const open = (page, h) => page.evaluate((x) => { location.hash = x; }, h);
const hash = (page) => page.evaluate(() => location.hash);
const tabs = (page) => page.locator('#view .pagetabs a');
const tabAt = (page) => page.locator('#view .pagetabs [aria-current="page"]');
const navAt = (page) => page.locator('.side nav a[aria-current]');

test('Oversikt og Utvikling er faner, og gamle lenker til Utvikling virker', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'kristoffer');
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, '#/oversikt');
  await expect(tabs(page)).toHaveText(['Oversikt', 'Utvikling']);
  await expect(tabAt(page)).toHaveText('Oversikt');
  await expect(page.locator('.side nav [data-nav="utvikling"], .side nav [data-nav="piloter"]')).toHaveCount(0);
  await tabs(page).filter({ hasText: 'Utvikling' }).click();
  await expect(page.locator('#view h1')).toHaveText('Utvikling');
  await expect(page.locator('#view h1')).toBeFocused();
  expect(await hash(page)).toBe('#/utvikling');
  await expect(tabAt(page)).toHaveText('Utvikling');
  await expect(navAt(page)).toHaveText('Oversikt');
  // Lenker med periode, også når siden åpnes rett på adressen
  await page.goto('/#/utvikling/all');
  await page.reload();
  await expect(page.locator('#devp')).toHaveValue('all');
  await expect(navAt(page)).toHaveText('Oversikt');
  expect(problems).toEqual([]);
});

test('Klubb og Piloter er faner for eieren, Piloter har klubbpilotene, og dyplenkene virker', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'kristoffer');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => Store.ext.import([{ extId: 97301, name: 'Prøvepilot Epsilon' }],
    [{ tripId: 9730001, pilotExtId: 97301, date: '2025-05-10', time: '12:00', durationSec: 1800, distanceKm: 4, takeoff: 'Prøvehammeren', startId: 9973001, cls: 'PG', starts: 1 }]));
  await open(page, '#/klubb');
  for (const [text, at] of [['Klubb', '#/klubb'], ['Piloter', '#/klubbpiloter'], ['Vinger', '#/vinger']]) {
    await tabs(page).getByText(text, { exact: true }).click();
    await expect(tabs(page)).toHaveText(['Klubb', 'Piloter', 'Vinger']);
    await expect(tabAt(page)).toHaveText(text);
    await expect(navAt(page)).toHaveText('Klubb');
    expect(await hash(page)).toBe(at);
  }
  // En pilot, en klubbpilot med år og klasse, avvikene og et valg av klubb i adressen
  const me = await page.evaluate(() => Store.me.id);
  await open(page, '#/piloter/' + me);
  await expect(page.locator('#view .crumbs a[href="#/piloter"]')).toBeVisible();
  await expect(navAt(page)).toHaveText('Klubb');
  await open(page, '#/klubbpiloter/fl-97301/2025?klasse=PG');
  await expect(page.locator('#view h1')).toContainText('Prøvepilot Epsilon');
  await expect(page.locator('#pyr')).toHaveValue('2025');
  await expect(navAt(page)).toHaveText('Klubb');
  await open(page, '#/klubbpiloter/avvik');
  await expect(page.locator('#view h1')).toContainText('Avvik');
  await open(page, '#/klubbpiloter?klubb=');
  await expect(page.locator('#ptbl')).toContainText('Prøvepilot Epsilon');
  await expect(tabAt(page)).toHaveText('Piloter');
  // Den gamle adressen for brukerne går til samme side
  await open(page, '#/oversikt');
  await open(page, '#/piloter');
  await expect.poll(() => hash(page)).toBe('#/klubbpiloter');
  expect(problems).toEqual([]);
});

test('andre brukere ser brukerne under Piloter, og fanene får plass på smal skjerm', async ({ page }) => {
  const problems = watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'klubbvenn');
  let clubs = []; // klubbene brukeren selv har hentet piloter fra
  await page.route('**/api/ext/clubs', (r) => r.fulfill({ json: { clubs } }));
  await open(page, '#/klubb');
  await expect(tabs(page)).toHaveText(['Klubb', 'Piloter']);
  await expect(page.locator('#view a[href="#/klubbpiloter"]')).toHaveCount(0);
  // «Mer» bygges av sidemenyen: uten sidene som er blitt faner, og markert når du er på en av dem
  await page.locator('#tabmore').click();
  await expect(page.locator('#moremenu a[data-nav]')).toHaveText(['Utstyr', 'Oppgaver', 'Søk', 'Klubb', 'Konkurranser', 'Flysteder', 'Innstillinger']);
  await page.keyboard.press('Escape');
  await tabs(page).filter({ hasText: 'Piloter' }).click();
  await expect(page.locator('#view h1')).toHaveText('Piloter');
  await expect(tabs(page)).toHaveText(['Klubb', 'Piloter']);
  await expect(page.locator('#tabmore')).toHaveClass(/active/);
  await expect(page.locator('#moremenu [aria-current]')).toHaveText('Klubb');
  await open(page, '#/utvikling');
  await expect(page.locator('#view h1')).toHaveText('Utvikling');
  await expect(page.locator('#tabbar > a[aria-current]')).toHaveText('Oversikt');
  await expect(page.locator('#tabmore')).not.toHaveClass(/active/);
  // En som selv har hentet klubbpiloter, får dem og brukerne på samme side
  clubs = [{ id: '9973', name: 'Prøveklubb Tre', short: 'PT', pilots: 1, harvest: true }];
  await open(page, '#/piloter');
  await expect.poll(() => hash(page)).toBe('#/klubbpiloter');
  await expect(tabs(page)).toHaveText(['Klubb', 'Piloter', 'Vinger']);
  await page.unroute('**/api/ext/clubs');
  // Eieren har alle tre fanene, på én rad, i begge designene
  await login(page, 'kristoffer');
  await open(page, '#/klubbpiloter');
  await expect(tabs(page)).toHaveCount(3);
  for (const design of ['flylogg', 'fjord']) {
    await page.evaluate((d) => { document.documentElement.dataset.design = d; }, design);
    const box = await tabs(page).evaluateAll((l) => l.map((a) => { const r = a.getBoundingClientRect(); return { top: Math.round(r.top), right: r.right, h: r.height }; }));
    expect(new Set(box.map((b) => b.top)).size, design).toBe(1);
    expect(Math.max(...box.map((b) => b.right)), design).toBeLessThanOrEqual(390);
    expect(Math.min(...box.map((b) => b.h)), design).toBeGreaterThanOrEqual(24);
  }
  expect(problems).toEqual([]);
});

test('snitt og sesong på Oversikt er foldet sammen, og siden husker hva som er åpnet', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'kristoffer');
  await page.evaluate(() => { const { folds, ...rest } = Store.LS.get('prefs', {}); return Store.LS.save('prefs', rest); });
  // Uten turer viser Oversikt velkomsten i stedet for kortene, så legg inn én oppdiktet tur
  await page.evaluate(() => Store.putFlight({ id: 'faner-1', date: `${new Date().getFullYear()}-05-10`, start: null, category: 'PG', duration: 1800, starts: 1,
    launchName: 'Prøvestart', landingName: 'Prøvelanding', visibility: 'privat', createdAt: 1 }));
  await page.goto('/#/oversikt');
  await page.reload();
  const fold = (k) => page.locator(`#view [data-fold="${k}"]`), isOpen = (k) => fold(k).evaluate((d) => d.open);
  // Siden lagrer også valgene for grafen i prefs når den tegnes, så vent på lagringen med riktig innhold
  const stored = (on) => page.waitForResponse((r) => r.url().includes('/kv/prefs') && r.request().method() === 'PUT' && r.request().postData().includes(`"sesong":${on}`));
  await expect(page.locator('#view .kpi').first()).toBeVisible();
  await expect(page.locator('#dist')).toBeVisible();
  await expect(fold('snitt').locator('.avg6')).toBeHidden();
  expect([await isOpen('snitt'), await isOpen('sesong')]).toEqual([false, false]);
  const saved = stored(true);
  await fold('sesong').locator('summary').click();
  await saved;
  await page.reload();
  await expect(fold('sesong')).toBeVisible();
  expect([await isOpen('snitt'), await isOpen('sesong')]).toEqual([false, true]);
  // Valget gjelder også for alle år
  await open(page, '#/oversikt/alle');
  await expect(fold('sesong').locator('h2')).toHaveText('Sesongene');
  expect(await isOpen('sesong')).toBe(true);
  const closed = stored(false);
  await fold('sesong').locator('summary').click();
  await closed;
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).folds.sesong)).toBe(false);
  expect(problems).toEqual([]);
});
