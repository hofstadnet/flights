// Flylogg under en sti, slik den samlede siden viser den (/flylogg/ på app.hofstad.net, docs/grunnsti.md). Her står en
// oppdiktet vert (https://app.test) foran den lokale Workeren og sender /flylogg/… videre uten stien, som skallet gjør.
// Valg som bare virker på Flyloggs egen adresse (tokener, administrasjon, koblingen til appen), lenker dit med ↗, og
// bokmerket henter koden derfra. Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());
// Forespørsler som er på vei når testen slutter, skal ikke feile neste test
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const APP = 'https://app.test';
const OWN = 'https://flights.hofstad.net';

async function underApp(page, baseURL, user) {
  // Innloggingen gjøres på den lokale adressen, og informasjonskapselen kopieres til den oppdiktede verten
  await page.route((url) => !['localhost', 'app.test'].includes(url.hostname), (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  if (user) {
    await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
    await page.waitForFunction(() => window.Store?.me);
    const cookies = await page.context().cookies(baseURL);
    await page.context().addCookies(cookies.map(({ name, value }) => ({ name, value, url: APP })));
  }
  await page.route(`${APP}/**`, async (route) => {
    const u = new URL(route.request().url());
    if (!u.pathname.startsWith('/flylogg/')) return route.fulfill({ status: 404, body: '' });
    const r = await route.fetch({ url: baseURL + u.pathname.slice('/flylogg'.length) + u.search, maxRedirects: 0 });
    return route.fulfill({ response: r });
  });
  // Under app er det åpne API-et og administrasjonen stoppet (som i skallet)
  await page.route(/\/flylogg\/api\/(v1|mcp|admin|tokens)(\/|$|\?)/, (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Ikke her"}' }));
}

test('under app: forsiden lenker til Været og Status på samme side', async ({ page, baseURL }) => {
  await underApp(page, baseURL, null);
  await page.goto(APP + '/flylogg/');
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('.pub-sites a', { hasText: 'Været' })).toHaveAttribute('href', '../vaeret/');
  await expect(page.locator('.pub-sites a', { hasText: 'Status' })).toHaveAttribute('href', '../status/');
  await expect(page.locator('[data-app-hide]')).toBeHidden();
});

test('under app: tokener, administrasjon og bokmerket går til Flyloggs egen adresse', async ({ page, baseURL }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await underApp(page, baseURL, 'kristoffer');
  await page.goto(APP + '/flylogg/#/innstillinger');
  await expect(page.locator('#view h1')).toHaveText('Innstillinger');
  // API og MCP: ingen «Henter …» som aldri blir ferdig, men en lenke dit tokenene lages
  await expect(page.locator('#tknew')).toHaveCount(0);
  await expect(page.locator('#view a', { hasText: 'Åpne API og MCP' })).toHaveAttribute('href', OWN + '/?egen#/innstillinger');
  await expect(page.locator('#view a', { hasText: 'Åpne brukere' })).toHaveAttribute('href', OWN + '/?egen#/brukere');
  await expect(page.locator('#view a', { hasText: 'Åpne status' })).toHaveAttribute('href', OWN + '/?egen#/status');
  // Går man rett til administrasjonen, sier siden hvor den finnes, i stedet for en feil
  await page.evaluate(() => { location.hash = '#/brukere'; });
  await expect(page.locator('#view')).toContainText('finnes bare på Flyloggs egen adresse');
  await expect(page.locator('#view a', { hasText: 'Åpne der' })).toHaveAttribute('href', OWN + '/?egen#/brukere');
  // Bokmerket henter koden fra Flyloggs egen adresse, ikke fra app.test (der finnes den ikke)
  await page.evaluate(() => { location.hash = '#/kilde'; });
  const href = decodeURIComponent(await page.locator('#flbm').getAttribute('href'));
  expect(href).toContain(JSON.stringify(OWN));
  expect(href).not.toContain('app.test');
  expect(problems).toEqual([]);
});

test('på egen adresse: tokenene og administrasjonen er som før', async ({ page }) => {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.evaluate(() => { location.hash = '#/innstillinger'; });
  await expect(page.locator('#tknew')).toBeVisible();
  await expect(page.locator('#tklist')).not.toContainText('Henter');
  await expect(page.locator('#view a', { hasText: 'Åpne brukere' })).toHaveAttribute('href', '#/brukere');
  await expect(page.locator('.pub-sites a', { hasText: 'Været' })).toHaveAttribute('href', 'https://wx.hofstad.net/');
});
