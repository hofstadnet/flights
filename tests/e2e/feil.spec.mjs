// Når serveren ikke svarer: siden sier fra i stedet for å la forrige side stå eller vise innloggingen.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

const login = async (page) => { await page.goto('/'); await page.click('[data-user="eier"]'); await expect(page.locator('#app')).toBeVisible(); };

test('feiler en side, vises en melding med nytt forsøk, og fanen har navnet på siden', async ({ page }) => {
  await login(page);
  await expect(page).toHaveTitle(/ – Flylogg$/);
  // Sporings-ID-en: feilkoden fra svaret vises, så den kan slås opp på statussiden
  let sent = null;
  await page.route('**/api/pilots', (r) => { sent = r.request().headers().traceparent; r.fulfill({ status: 500, json: { error: 'Noe gikk galt', code: 'abcdef12' } }); });
  await page.goto('/#/piloter');
  await expect(page.locator('#view h1')).toHaveText('Siden kunne ikke vises');
  await expect(page.locator('#view [role=alert]')).toContainText('feilkode abcdef12');
  expect(sent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  await page.unroute('**/api/pilots');
  await page.click('#retry');
  await expect(page.locator('#view h1')).toContainText('Piloter');
  await expect(page).toHaveTitle(/^Piloter.* – Flylogg$/);
  await page.goto('/#/finnes-ikke');
  await expect(page.locator('#view h1')).toHaveText('Fant ikke siden');
});

test('svarer ikke serveren ved oppstart, sier forsiden det', async ({ page }) => {
  await page.route('**/api/me', (r) => r.fulfill({ status: 500, json: { error: 'Noe gikk galt' } }));
  await page.goto('/');
  await expect(page.locator('#login-failed')).toBeVisible();
  await page.unroute('**/api/me');
  await page.click('#login-retry');
  await expect(page.locator('#login-failed')).toBeHidden();
});

test('mens serveren lar vente på seg, sier siden at den henter', async ({ page }) => {
  let answer;
  const wait = new Promise((r) => { answer = r; });
  await page.route('**/api/me', async (r) => { await wait; await r.continue(); });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#boot')).toBeVisible();
  await expect(page.locator('#boot')).toHaveText('Henter Flylogg …');
  answer();
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('#boot')).toBeHidden();
});

test('tomme sider sier hva du kan gjøre, og utvalget kan nullstilles', async ({ page }) => {
  await login(page);
  await page.goto('/#/tur/finnes-ikke');
  await expect(page.locator('#view h1')).toHaveText('Fant ikke turen');
  await page.getByRole('link', { name: 'Til turene dine' }).click();
  await expect(page.locator('#list')).toContainText('Du har ingen turer i loggen ennå.');
  await expect(page.locator('#list').getByRole('link', { name: 'Logg tur' })).toHaveAttribute('href', '#/logg');
  await page.goto('/#/utvikling');
  await expect(page.locator('#view')).toContainText('når du har turer med spor i loggen');
  // En tur fra lenge siden: utvalget og perioden treffer ikke, men veien videre står der
  await page.evaluate(() => Store.putFlight({ id: 'gammel1', date: '2019-05-06', duration: 600, visibility: 'privat', launchName: 'Prøvestart', category: 'PG', track: null, notes: '' }));
  await page.goto('/#/turer');
  await page.locator('#q').fill('finnes ikke');
  await page.getByRole('button', { name: 'Nullstill utvalget' }).click();
  await expect(page.locator('#q')).toHaveValue('');
  await expect(page.locator('#list tr[data-href]')).toHaveCount(1);
  await page.goto('/#/utvikling');
  await expect(page.locator('#view')).toContainText('Ingen turer i perioden «Siste 12 måneder»');
  await page.getByRole('link', { name: 'Vis alle år' }).click();
  await expect(page.locator('#devp')).toHaveValue('all');
  await expect(page.locator('#view')).toContainText('Basert på 1 tur');
  await page.evaluate(() => Store.deleteFlight('gammel1'));
});

test('klokkeslettene på tidsaksen har plass ved siden av hverandre', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Charts);
  const tight = await page.evaluate(() => [120, 190, 280, 600, 1000].flatMap((w) => [900, 5400, 9000, 21600, 36000].map((s) => [w, s, (Charts.timeStep(s, w) / s) * w])).filter(([, , px]) => px < 44));
  expect(tight).toEqual([]);
  // På bred skjerm er aksen som før: hvert 10. minutt på en tur på halvannen time
  expect(await page.evaluate(() => Charts.timeStep(5400, 900))).toBe(600);
});

test('et kart som forlates mens det zoomer, gir ingen feil', async ({ page }) => {
  await login(page);
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  const zoomed = await page.evaluate(async () => {
    const el = document.body.appendChild(document.createElement('div'));
    el.className = 'mapbox';
    el.style.width = '400px'; el.style.height = '300px';
    const map = L.map(el).setView([61, 10], 8);
    map.setZoom(9);
    await new Promise((r) => { map._animatingZoom ? r() : map.once('zoomanim', r); });
    // Som ved fullskjerm: størrelsen endres, og siden forlates før kartet rekker å tilpasse seg
    el.style.width = '200px';
    setTimeout(() => map.invalidateSize());
    const animating = map._animatingZoom;
    map.remove();
    await new Promise((r) => setTimeout(r, 400)); // Leaflet avslutter zoomen etter 250 ms
    el.remove();
    return animating;
  });
  expect(zoomed, 'kartet zoomet da det ble fjernet').toBe(true);
  expect(problems).toEqual([]);
});

test('en klubbpilots tur som er registrert to ganger, vises og telles én gang, og kopien står under Avvik', async ({ page }) => {
  await login(page);
  await page.evaluate(async () => {
    const f = { pilotExtId: 97501, date: '2025-06-01', time: '11:23', durationSec: 16380, distanceKm: 75.8, takeoff: 'Prøveheia', startId: 9971001, cls: 'PG', starts: 1, hasTrack: true };
    await Store.ext.import([{ extId: 97501, name: 'Prøvepilot Dobbel' }], [{ ...f, tripId: 9750001, glider: 'Prøvevinge P 23' }, { ...f, tripId: 9750002, glider: 'PRØVEVINGE P' }, { ...f, tripId: 9750003, date: '2025-06-02' }]);
    await Store.ext.pilots('');
  });
  await page.goto('/#/klubbpiloter/fl-97501/2025');
  await expect(page.locator('#ptrips tbody tr')).toHaveCount(2);
  await expect(page.locator('#ptrips a[href="#/tur/x-9750002"]')).toHaveCount(0);
  await page.goto('/#/klubbpiloter/avvik');
  const card = page.locator('section', { has: page.locator('h2', { hasText: 'Registrert flere ganger' }) });
  await expect(card.locator('tr', { hasText: 'Prøvepilot Dobbel' })).toHaveCount(1);
  await expect(card.locator('tr', { hasText: 'Prøvepilot Dobbel' }).locator('a[href="#/tur/x-9750001"]')).toBeVisible();
});

test('turlista hentes på nytt bare når noe er endret, og kopien slettes ved utlogging', async ({ page }) => {
  await login(page);
  const copy = () => page.evaluate(() => caches.has('flylogg-turer'));
  await expect.poll(copy).toBe(true);
  // Laster siden på nytt, og gir svaret på turlista
  const reload = async () => {
    const res = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/flights');
    await page.reload(); await page.waitForFunction(() => window.Store?.me);
    return (await res).json();
  };
  expect((await reload()).same).toBe(true);
  const id = await page.evaluate(async () => {
    const f = { id: 'kopitest1', date: '2020-02-03', duration: 600, visibility: 'privat', launchName: 'Prøvested', category: 'PG', track: null, notes: '' };
    await Store.putFlight(f); return f.id;
  });
  // Endret: hele lista sendes, og den nye turen er med. Neste gang er kopien ny.
  expect((await reload()).flights.some((f) => f.id === id)).toBe(true);
  expect((await reload()).same).toBe(true);
  expect(await page.evaluate(async (i) => (await Store.getFlight(i))?.launchName, id)).toBe('Prøvested');
  await page.evaluate((i) => Store.deleteFlight(i), id);
  await reload();
  expect(await page.evaluate((i) => Store.getFlight(i), id)).toBeUndefined();
  await Promise.all([page.waitForEvent('load'), page.locator('#logout').click()]);
  await expect(page.locator('#login')).toBeVisible();
  expect(await copy()).toBe(false);
});

// Turer tegnes i sider på 100 (growRows): neste side kommer når «Vis 100 til» nærmer seg skjermen
test('en lang turliste fylles på til alle turene er med, i riktig rekkefølge og én gang hver', async ({ page }) => {
  await login(page);
  await page.evaluate(async () => {
    for (let i = 0; i < 400; i += 40) await Promise.all(Array.from({ length: 40 }, (_, k) => Store.putFlight({ id: 'lang' + (i + k), date: '2019-05-06', duration: 60 * (i + k + 1), visibility: 'privat',
      launchName: 'Langlista', category: 'PG', track: null, notes: '' })));
  });
  await page.goto('/#/turer');
  await page.locator('#q').fill('langlista');
  const rows = page.locator('#list tr[data-href]'), ids = () => rows.evaluateAll((l) => l.map((r) => +r.dataset.href.replace(/\D+/, '')));
  // Ruller ned til knappen under lista til alle sidene er med
  const all = async () => { for (let i = 0; i < 6 && await page.locator('.listmore').count(); i++) { await page.locator('.listmore').scrollIntoViewIfNeeded().catch(() => {}); await page.waitForTimeout(100); } };
  await expect(rows).toHaveCount(100);
  await expect(page.locator('.listmore')).toContainText('100 av 400');
  await all();
  await expect(rows).toHaveCount(400);
  await expect(page.locator('.listmore')).toHaveCount(0);
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('#list [data-sk="dur"]').click();
  // Sorteringen gjelder hele lista, også turene som ikke er tegnet ennå
  await expect.poll(ids).toEqual(Array.from({ length: 100 }, (_, i) => 399 - i));
  await all();
  await expect.poll(ids).toEqual(Array.from({ length: 400 }, (_, i) => 399 - i));
  // Et nytt søk mens lista fylles på, gir bare treffene
  await page.evaluate(() => { const q = document.querySelector('#q'); q.value = ''; q.dispatchEvent(new Event('input')); q.value = 'finnes ikke'; q.dispatchEvent(new Event('input')); });
  await expect(page.locator('#list')).toContainText('Ingen turer passer med utvalget.');
  await page.waitForTimeout(300);
  await expect(rows).toHaveCount(0);
  await page.evaluate(async () => { const l = (await Store.allFlights()).filter((f) => f.id.startsWith('lang')); while (l.length) await Promise.all(l.splice(0, 40).map((f) => Store.deleteFlight(f.id))); });
});

test('Klubbpiloter med mange piloter: alle er med, og søk og avkrysning virker også langt nede', async ({ page }) => {
  await login(page);
  const n = 220, day = new Date().getFullYear() - 1 + '-06-15';
  await page.evaluate(async ({ n, day }) => {
    const id = (i) => String(880001 + i);
    await Store.ext.import(Array.from({ length: n }, (_, i) => ({ extId: id(i), name: 'Mangepilot ' + String(i).padStart(3, '0') })),
      Array.from({ length: n }, (_, i) => ({ tripId: id(i), pilotExtId: id(i), date: day, durationSec: 60 * (i + 1), starts: 2, distanceKm: 1, cls: 'PG', takeoff: 'Mangestart', startId: '88001', countryId: '160', hasTrack: false })));
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubStats: { cls: 'PG' } });
  }, { n, day });
  await page.goto('/#/klubbpiloter?klubb=');
  const mine = page.locator('#ptbl tr[data-pname^="mangepilot"]');
  await expect(mine).toHaveCount(n);
  const row = page.locator('.heat').first().locator('tr', { hasText: 'Mangestart' }).locator('td');
  await expect(row.nth(6)).toHaveText(String(2 * n)); // juni
  await expect(row.nth(14)).toHaveText(String(n)); // piloter
  await page.locator('#ptbl [data-ps="sec"]').click();
  await expect(mine).toHaveCount(n);
  // Kortest tid, altså langt nede: skjules piloten, er den ikke lenger med i statistikken
  await page.locator('#psq').fill('mangepilot 000');
  await expect(page.locator('#ptbl tr[data-pname]:visible')).toHaveCount(1);
  await page.locator('#ptbl [data-ph="fl-880001"]').click();
  await expect(row.nth(14)).toHaveText(String(n - 1));
  // Én pilot hentes for seg, med navnet
  await page.goto('/#/klubbpiloter/fl-880220');
  await expect(page.locator('#view h1')).toContainText('Mangepilot 219');
  await page.evaluate(async (n) => { for (let i = 0; i < n; i += 20) await Promise.all(Array.from({ length: Math.min(20, n - i) }, (_, k) => Store.ext.remove('fl-' + (880001 + i + k)))); }, n);
});

test('et flysted som ikke finnes i lista, stopper ikke sidene, og spesialtegn i id-en vises som tekst', async ({ browser, page }) => {
  const siteId = 'egen-"><b data-prove="1">x</b>', id = 'spesialtegn1';
  const other = await browser.newContext({ serviceWorkers: 'block' });
  const p2 = await other.newPage();
  await p2.goto('/');
  await p2.click('[data-user="klubbvenn"]');
  await expect(p2.locator('#app')).toBeVisible();
  const text = igc(track({ minutes: 10, seed: 7, t0: Date.UTC(2025, 6, 2, 10) }));
  const statuses = await p2.evaluate(async ([siteId, id, text]) => {
    const put = async (path, body) => (await fetch(path + id, { method: 'PUT', headers: { 'X-Flylogg': '1' }, body: JSON.stringify(body) })).status;
    return [await put('/api/tracks/', { id, name: 'a.igc', text }),
      await put('/api/flights/', { id, date: '2025-07-02', start: Date.UTC(2025, 6, 2, 10), duration: 600, starts: 1, category: 'PG', visibility: 'offentlig', siteId, track: { file: 'a.igc', format: 'IGC', points: 600 } })];
  }, [siteId, id, text]);
  expect(statuses).toEqual([200, 200]);
  await other.close();
  await page.goto('/');
  await page.click('[data-user="gjest"]');
  await expect(page.locator('#app')).toBeVisible();
  for (const [hash, sel] of [['#/dag/2025-07-02', '#dsite'], ['#/klubb', '#fsite']]) {
    await page.goto('/' + hash);
    await expect(page.locator(sel + ' option')).toHaveCount(2);
    expect(await page.locator(sel + ' option').nth(1).getAttribute('value'), hash).toBe(siteId);
    await expect(page.locator('[data-prove]'), hash).toHaveCount(0);
  }
  await page.goto('/#/tur/' + id);
  await expect(page.locator('dd', { hasText: siteId })).toBeVisible();
  await expect(page.locator('[data-prove]')).toHaveCount(0);
});
