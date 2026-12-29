// Det felles toppfeltet og menyen fra fellespakken i Konto (js/shell.js). Lokalt finnes ikke Konto, så pakken byttes ut
// med en liten oppdiktet mountShell som gjør det samme som den ekte: legger inn menyen og setter body.hn-shell.
// Reserven uten Konto prøves i public.spec.mjs. Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const FAKE = `export async function mountShell({ part, items }) {
  const top = document.querySelector('[data-hn-top]'), nav = document.querySelector('[data-hn-nav]');
  top.classList.add('hn-top'); top.textContent = 'Toppfelt ' + part;
  nav.classList.add('hn-nav');
  for (const i of items) { const a = document.createElement('a'); a.href = new URL(i.href, location.href).href; a.textContent = i.label; nav.append(a); }
  // Logg ut står i kortet nederst i den ekte menyen
  const out = document.createElement('a'); out.href = '/cdn-cgi/access/logout'; out.className = 'hn-me-b'; out.setAttribute('aria-label', 'Logg ut'); out.textContent = 'Ut'; nav.append(out);
  document.body.classList.add('hn-shell');
  return { me: null };
}`;

async function login(page, user) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/konto/shell/v1/shell.js', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store?.me);
}

test('med fellespakken: felles meny med alle punktene, sidemenyen skjult, og Personvern i bunnteksten', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, 'kristoffer');
  await expect(page.locator('body')).toHaveClass(/hn-shell/);
  await expect(page.locator('[data-hn-top]')).toHaveText('Toppfelt flylogg');
  await expect(page.locator('.hn-nav a:not(.hn-me-b)')).toHaveText(['Oversikt', 'Logg tur', 'Turer', 'Utstyr', 'Oppgaver', 'Søk', 'Dagsvisning', 'Debrief', 'Klubb', 'Konkurranser', 'Kart', 'Flysteder', 'Innstillinger i Flylogg']);
  await expect(page.locator('.shell > .side')).toBeHidden();
  await expect(page.locator('#tabbar')).toBeHidden();
  await expect(page.locator('#app-foot')).toBeVisible();
  await expect(page.locator('#app-foot a')).toHaveText(['Personvern']);
  // Hovedsiden markeres også på en underside, som i den gamle menyen
  await page.evaluate(() => { location.hash = '#/utvikling'; });
  await expect(page.locator('.hn-nav a[aria-current="page"]')).toHaveText('Oversikt');
  await page.locator('.hn-nav a', { hasText: 'Innstillinger' }).click();
  await expect(page.locator('#view h1')).toHaveText('Innstillinger i Flylogg');
  await expect(page.locator('[data-design-set]')).toHaveCount(0);
  // Temavalget og Logg ut står i den felles menyen, ikke en gang til i kortet (som så ustilt ut)
  await expect(page.locator('#view .acct-look')).toBeHidden();
  await expect(page.locator('#setlogout')).toBeHidden();
  await expect(page.locator('#setvis')).toBeVisible();
  // Logg ut i den felles menyen logger ut som før, og rydder det lokale
  await page.locator('.hn-nav a[aria-label="Logg ut"]').click();
  await expect(page.locator('#login')).toBeVisible();
  expect(problems).toEqual([]);
});

test('med fellespakken på mobil: ingen egen menylinje, og bunnteksten kommer ikke under bunnmenyen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await login(page, 'klubbvenn');
  await expect(page.locator('body')).toHaveClass(/hn-shell/);
  await expect(page.locator('#tabbar')).toBeHidden();
  await expect(page.locator('.shell > .side')).toBeHidden();
  const pad = await page.locator('#app-foot').evaluate((e) => parseFloat(getComputedStyle(e).paddingBottom));
  expect(pad).toBeGreaterThanOrEqual(20);
});

test('forsiden får det felles toppfeltet uten meny, og det gamle toppfeltet skjules', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/konto/shell/v1/shell.js', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/hn-shell/);
  await expect(page.locator('[data-hn-top]')).toHaveText('Toppfelt flylogg');
  await expect(page.locator('.pub-top')).toBeHidden();
  await expect(page.locator('#app')).toBeHidden();
  expect(await page.locator('.pub-main').evaluate((e) => parseFloat(getComputedStyle(e).marginLeft))).toBeGreaterThan(-1);
  const box = await page.locator('.pub-hero').boundingBox();
  expect(box.x).toBeLessThan(200);
  expect(problems).toEqual([]);
});

// Som den ekte guardLogout i shell/v1/local.js: fanger Logg ut før delen, spør hnLeaveChecks og rydder bare ved ja
const GUARD = FAKE.replace('document.body.classList.add', `document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href$="/cdn-cgi/access/logout"]');
    if (!a) return;
    e.preventDefault(); e.stopImmediatePropagation();
    for (const f of window.hnLeaveChecks || []) if (f() === false) return;
    window.__ryddet = (window.__ryddet || 0) + 1;
    localStorage.removeItem('flylogg.localOwner');
  }, true);
  document.body.classList.add`);

test('Logg ut i den felles menyen med et halvferdig skjema: nei lar alt stå, ja rydder', async ({ page }) => {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/konto/shell/v1/shell.js', (route) => route.fulfill({ contentType: 'text/javascript', body: GUARD }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.goto('/#/logg');
  await page.locator('[data-tab="man"]').click();
  await page.locator('#manual [name="notes"]').fill('Halvferdig notat');
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); return d.dismiss(); });
  await page.locator('.hn-nav a[aria-label="Logg ut"]').click();
  expect(asked).toContain('ikke lagret');
  expect(await page.evaluate(() => [window.__ryddet || 0, !!localStorage.getItem('flylogg.localOwner')])).toEqual([0, true]);
  await expect(page.locator('#manual [name="notes"]')).toHaveValue('Halvferdig notat');
  page.once('dialog', (d) => d.accept());
  await page.locator('.hn-nav a[aria-label="Logg ut"]').click();
  expect(await page.evaluate(() => [window.__ryddet || 0, !!localStorage.getItem('flylogg.localOwner')])).toEqual([1, false]);
});
