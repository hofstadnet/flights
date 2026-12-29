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
    // Skallet setter X-HN-App på alt det sender videre (src/index.js i hofstadnet/app)
    const r = await route.fetch({ url: baseURL + u.pathname.slice('/flylogg'.length) + u.search, maxRedirects: 0, headers: { ...route.request().headers(), 'x-hn-app': '1' } });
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
  await expect(page.locator('#view h1')).toHaveText('Innstillinger i Flylogg');
  // API og MCP: ingen «Henter …» som aldri blir ferdig, men en lenke til Konto › Tokener på egen adresse
  await expect(page.locator('#tknew')).toHaveCount(0);
  await expect(page.locator('#tklist')).toHaveCount(0);
  await expect(page.locator('#view a', { hasText: 'Åpne Konto › Tokener' })).toHaveAttribute('href', OWN + '/konto/tokener');
  // Brukere og Status står under Admin i Konto, ikke her (én inngang til administrasjonen)
  await expect(page.locator('#view a', { hasText: 'Åpne brukere' })).toHaveCount(0);
  await expect(page.locator('#view a', { hasText: 'Åpne status' })).toHaveCount(0);
  await expect(page.locator('#view a', { hasText: 'Last ned alt ditt i Konto' })).toHaveAttribute('href', 'konto/#alt-ditt');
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
  await expect(page.locator('#view a', { hasText: 'Åpne Konto › Tokener' })).toHaveAttribute('href', 'konto/tokener');
  await expect(page.locator('#tklist')).not.toContainText('Henter');
  await expect(page.locator('#view a', { hasText: 'Åpne brukere' })).toHaveCount(0);
  await expect(page.locator('.pub-sites a', { hasText: 'Været' })).toHaveAttribute('href', 'https://wx.hofstad.net/');
});

test('under app: eierens administrasjon lenker til egen adresse, og serveren stopper den', async ({ page, baseURL }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await underApp(page, baseURL, 'kristoffer');
  await page.goto(APP + '/flylogg/#/klubb');
  await expect(page.locator('#view a', { hasText: 'Endre klubben' })).toHaveAttribute('href', OWN + '/?egen#/klubb');
  await expect(page.locator('#cform')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/konkurranser'; });
  await expect(page.locator('#view a', { hasText: 'Legg inn eller hent' })).toHaveAttribute('href', OWN + '/?egen#/konkurranser');
  await expect(page.locator('#cadd')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/stedsnavn'; });
  await expect(page.locator('#view')).toContainText('finnes bare på Flyloggs egen adresse');
  // Serveren stopper endringen selv om noen sender den likevel, men egne innstillinger lagres. Kallene går rett til den
  // lokale Workeren med hodet fra skallet, siden den oppdiktede verten ikke står i APP_ORIGINS.
  const put = (path, data) => page.request.put(baseURL + '/api/' + path, { data, headers: { 'X-Flylogg': '1', Origin: baseURL, 'X-HN-App': '1' } });
  const club = await put('club', { name: 'Ny', short: 'NY' }), prefs = await put('kv/prefs', { fraApp: true });
  const r = { club: club.status(), error: (await club.json()).error, prefs: prefs.status() };
  expect(r).toEqual({ club: 403, error: 'Brukes på flights.hofstad.net', prefs: 200 });
  expect(problems).toEqual([]);
});

// Feil i drift 28.12.2026: fargen eieren har valgt for en klubbpilots vinge ble ikke brukt i 3D under app, fordi
// POST /wings/shapes (bare lesing) ble behandlet som en endring fra en vanlig bruker.
test('under app: eieren ser fargen valgt for en klubbpilots vinge i 3D', async ({ page, baseURL }) => {
  await underApp(page, baseURL, 'kristoffer');
  const h = { 'X-Flylogg': '1', Origin: baseURL };
  const set = await page.request.put(baseURL + '/api/wings/colors', { data: { pilot: 'fl-9740099', model: 'phi.maestro-3-light', pick: 'white/lilak' }, headers: h });
  expect(set.status()).toBe(200);
  const r = await page.request.post(baseURL + '/api/wings/shapes', { data: { items: [{ text: 'Phi Maestro 3 Light 21', pilot: 'fl-9740099' }] }, headers: { ...h, 'X-HN-App': '1' } });
  expect(r.status()).toBe(200);
  const s = (await r.json()).shapes[0];
  expect([s.color.n, s.colorSrc]).toEqual(['white/lilak', 'egen']);
});

test('under app: en ny bruker får bare opplastingen på Oversikt, resten står i Kom i gang på I dag', async ({ page, baseURL }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await underApp(page, baseURL, 'gjest');
  // Uten egne turer, som en ny bruker
  await page.goto(APP + '/flylogg/#/oversikt');
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(async () => { for (const f of await Store.allFlights()) if (f.own !== false) await Store.deleteFlight(f.id); await Store.flush(); });
  await page.reload();
  const w = page.locator('.welcome');
  await expect(w).toContainText('Last opp turene dine');
  await expect(w.locator('.steps')).toHaveCount(0);
  await expect(page.locator('#wvis')).toHaveCount(0);
  await expect(w.locator('a', { hasText: 'Kom i gang på I dag' })).toHaveAttribute('href', '../');
  expect(problems).toEqual([]);
});
