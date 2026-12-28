// Pilotens valg skal stå seg gjennom import, redigering og ny innlasting: hvem som ser turen, «Lærte», standarden for
// deling når lagringen av den feiler, turer for andre piloter, dato og starttid i norsk tid, og regneark som lastes inn
// to ganger. Alle data er oppdiktede (fixtures.mjs), og alt utenfor den lokale serveren svarer 404.
import { test, expect } from '@playwright/test';
import { track, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

const ALONE = { lat: 63.1, lon: 8.3, alt: 650 }; // langt fra startstedene i de andre testene
let page, problems = [];
const own = (p = page) => p.evaluate(async () => (await Store.allFlights()).filter((f) => f.own !== false));
const file = (name, opts, meta) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ start: ALONE, minutes: 30, ...opts }), meta)) });
const watch = (p) => {
  p.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ikke lagret|HTTP 500/.test(m.text())) problems.push('console: ' + m.text()); });
};
async function login(p, user) {
  await p.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await p.route('**/api/app/**', (route) => route.fulfill({ status: 404, body: '' }));
  await p.goto('/');
  await p.waitForFunction(() => window.Store);
  await Promise.all([p.waitForEvent('load'), p.evaluate((u) => Store.login(u, 'Test'), user)]);
  await p.waitForFunction(() => window.Store?.me);
}
async function go(hash, p = page) {
  await p.evaluate(() => { location.hash = '#/turer'; });
  await p.evaluate((h) => { location.hash = h; }, hash);
  await p.waitForFunction(() => document.querySelector('#view h1'), null, { timeout: 15_000 });
}
const clearOwn = () => page.evaluate(async () => { for (const f of await Store.allFlights()) if (f.own !== false) await Store.deleteFlight(f.id); await Store.flush(); });

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage();
  watch(page);
  await login(page, 'gjest');
  await page.evaluate(async () => { Store.saveWings([{ id: 'w-v', name: 'Testvinge 1', category: 'PG', cls: 'B', aliases: ['Testvinge 1'], since: '2024-01-01', checkMonths: 24, active: true, ownership: 'egen', ownershipSet: true }]); await Store.flush(); });
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('feiler lagringen av standarden ved første import, lagres ingen turer, og neste forsøk spør på nytt', async () => {
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).visibility)).toBeFalsy();
  await page.route('**/api/kv/prefs', (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"testfeil"}' }) : route.fallback()));
  await go('#/logg');
  await page.setInputFiles('#files', file('2025-05-01.igc', { seed: 71, t0: Date.UTC(2025, 4, 1, 10, 0) }));
  await expect(page.locator('.visask.first')).toContainText('Valget blir også standarden');
  await page.locator('#review [data-vis="privat"]').click();
  await page.locator('#saveAll').click();
  await expect(page.locator('#toast')).toContainText('så ingen turer er lagret');
  expect(await own()).toHaveLength(0);
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).visibility)).toBeFalsy();
  // Serveren svarer igjen: samme knapp lagrer både valget og turen
  await page.unroute('**/api/kv/prefs');
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
  const fs = await own();
  expect(fs.map((f) => f.visibility)).toEqual(['privat']);
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).visibility)).toBe('privat');
});

test('to raske trykk på Lagre mens valget lagres, gir ett forsøk, og ingen turer når valget avvises', async () => {
  await page.evaluate(async () => { const p = { ...Store.LS.get('prefs', {}) }; delete p.visibility; await Store.LS.save('prefs', p); });
  const n0 = (await own()).length;
  let puts = 0;
  await page.route('**/api/kv/prefs', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    puts++; await new Promise((r) => setTimeout(r, 400));
    return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"testfeil"}' });
  });
  await go('#/logg');
  await page.setInputFiles('#files', file('2025-05-03.igc', { seed: 73, t0: Date.UTC(2025, 4, 3, 10, 0) }));
  await expect(page.locator('.visask.first')).toBeVisible();
  await page.locator('#review [data-vis="offentlig"]').click();
  await page.evaluate(() => { const b = document.getElementById('saveAll'); b.click(); b.click(); });
  await expect(page.locator('#toast')).toContainText('så ingen turer er lagret');
  await page.waitForTimeout(600);
  expect(puts).toBe(1);
  expect(await own()).toHaveLength(n0);
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).visibility)).toBeFalsy();
  await page.unroute('**/api/kv/prefs');
  await page.evaluate(async () => { await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), visibility: 'privat' }); });
});

test('med turer, men uten bekreftet standard, stopper importen ved valget i stedet for å dele av seg selv', async () => {
  await page.evaluate(async () => { const p = { ...Store.LS.get('prefs', {}) }; delete p.visibility; await Store.LS.save('prefs', p); });
  await go('#/logg');
  await page.setInputFiles('#files', file('2025-05-02.igc', { seed: 72, t0: Date.UTC(2025, 4, 2, 10, 0) }));
  // Ikke det korte kortet: valget av hvem som skal se turene, står øverst og blir standarden
  await expect(page.locator('.visask.first')).toContainText('Valget blir også standarden');
  await expect(page.locator('.quick')).toHaveCount(0);
  // Gjesten er ikke i en klubb: «Klubben» ville ikke gitt noen andre, og vises ikke
  await expect(page.locator('#review [data-vis="klubb"]')).toHaveCount(0);
  await page.locator('#review [data-vis="offentlig"]').click();
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).visibility)).toBe('offentlig');
  expect((await own()).find((f) => f.date === '2025-05-02').visibility).toBe('offentlig');
});

test('turer for andre piloter starter som «Bare meg», egne turer får valget for importen', async () => {
  await clearOwn();
  await page.evaluate(() => Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), visibility: 'offentlig' }));
  await go('#/logg');
  await page.setInputFiles('#files', [
    file('2025-05-03-egen.igc', { seed: 73, t0: Date.UTC(2025, 4, 3, 10, 0) }),
    file('2025-05-03-passasjer.igc', { seed: 74, t0: Date.UTC(2025, 4, 3, 13, 0) }, { pilot: 'Oppdiktet Passasjer' }),
  ]);
  await expect(page.locator('.visask')).toContainText('Turer for andre piloter står som Bare meg');
  // «Alle i Flylogg» er valgt for egne turer, selv om turen for den andre piloten står som Bare meg
  await expect(page.locator('#review [data-vis="offentlig"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash === '#/turer');
  const fs = await own();
  expect(fs.map((f) => [f.pilot?.name || null, f.visibility]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([[null, 'offentlig'], ['Oppdiktet Passasjer', 'privat']]);
});

test('et spor som legges til en tur uten spor, får synligheten som står på raden, og «Lærte» blir stående', async () => {
  await clearOwn();
  await page.evaluate(async () => {
    const base = { category: 'PG', wingId: 'w-v', siteId: '', launchName: 'Prøvebakken', landingName: 'Hovedlanding', duration: 1800, starts: 1, track: null, stats: null, wind: '', rating: 3, createdAt: Date.now() };
    await Store.putFlight({ ...base, id: 'v-delt', date: '2025-05-10', start: CsvLog.osloTime('2025-05-10', '12:00'), notes: 'Notat før sporet', lesson: 'Lærte før sporet', visibility: 'offentlig' });
    await Store.putFlight({ ...base, id: 'v-privat', date: '2025-05-11', start: CsvLog.osloTime('2025-05-11', '12:00'), notes: '', lesson: 'Øve på landing', visibility: 'privat' });
    await Store.flush();
  });
  // Turen var delt med alle. Piloten velger «Bare meg» på raden: det gjelder også sporet.
  await go('#/logg');
  await page.setInputFiles('#files', file('2025-05-10.igc', { seed: 75, t0: Date.UTC(2025, 4, 10, 9, 59) }));
  await expect(page.locator('.attachsel')).toHaveValue('1');
  const vis = page.locator('#review select[data-k="visibility"]');
  await expect(vis).toHaveValue('offentlig');
  await vis.selectOption('privat');
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash === '#/tur/v-delt');
  // Andre veien: en privat tur som piloten deler med alle i importen
  await go('#/logg');
  await page.setInputFiles('#files', file('2025-05-11.igc', { seed: 76, t0: Date.UTC(2025, 4, 11, 9, 59) }));
  await expect(vis).toHaveValue('privat');
  await vis.selectOption('offentlig');
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash === '#/tur/v-privat');
  // Lastet på nytt fra serveren, ikke bare i minnet
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
  const fs = Object.fromEntries((await own()).map((f) => [f.id, f]));
  expect(fs['v-delt']).toMatchObject({ visibility: 'privat', notes: 'Notat før sporet', lesson: 'Lærte før sporet' });
  expect(fs['v-privat']).toMatchObject({ visibility: 'offentlig', lesson: 'Øve på landing' });
  expect(fs['v-delt'].track?.format).toBe('IGC');
});

test('datoen er dagen i norsk tid: en tur 00:30 om sommeren og en nyttårstur får neste dag', async () => {
  await clearOwn();
  await go('#/logg');
  // Avgang 22:31 UTC 20. juni (00:31 norsk sommertid 21. juni) og 23:31 UTC nyttårsaften (00:31 1. januar)
  await page.setInputFiles('#files', [
    file('midnattssol.igc', { seed: 77, t0: Date.UTC(2025, 5, 20, 22, 30) }),
    file('nyttar.igc', { seed: 78, t0: Date.UTC(2025, 11, 31, 23, 30) }),
  ]);
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash === '#/turer');
  expect((await own()).map((f) => f.date).sort()).toEqual(['2025-06-21', '2026-01-01']);
});

test('starttida på en tur uten spor føres i norsk tid, også når nettleseren står i en annen tidssone', async ({ browser }) => {
  for (const timezoneId of ['UTC', 'America/New_York']) {
    const ctx = await browser.newContext({ timezoneId, serviceWorkers: 'block' });
    const p = await ctx.newPage();
    watch(p);
    await login(p, 'gjest');
    const id = 'v-tid-' + timezoneId.replace(/\W/g, '');
    await p.evaluate(async (i) => {
      await Store.putFlight({ id: i, date: '2025-06-20', start: CsvLog.osloTime('2025-06-20', '17:45') + 12000, category: 'PG', wingId: 'w-v', siteId: '', launchName: 'Prøvebakken',
        landingName: 'Hovedlanding', duration: 900, starts: 1, track: null, stats: null, notes: '', wind: '', rating: 0, visibility: 'privat', createdAt: Date.now() });
      await Store.flush();
    }, id);
    await go('#/tur/' + id, p);
    const form = p.locator('#lb');
    await expect(form.locator('[name="startTime"]')).toHaveValue('17:45');
    // Bare notatet endres: tidspunktet er det samme som før, med sekundene
    await form.locator('[name="notes"]').fill('Bare et notat');
    await form.locator('button.primary').click();
    // Venter på serveren, ikke bare på turen i nettleseren: den endres før lagringen er ferdig
    const saved = (k, v) => p.waitForFunction(async ([i, key, want]) => {
      const r = await fetch('api/flights/' + i, { headers: { 'X-Flylogg': '1' } }), f = r.ok ? await r.json() : {};
      return (key === 'start' ? new Date(f.start).toISOString() : f[key]) === want;
    }, [id, k, v]);
    await saved('notes', 'Bare et notat');
    expect(await p.evaluate(async (i) => new Date((await Store.getFlight(i)).start).toISOString(), id)).toBe('2025-06-20T15:45:12.000Z');
    // Nytt klokkeslett er norsk tid
    await p.locator('#lb [name="startTime"]').fill('18:05');
    await p.locator('#lb button.primary').click();
    await saved('start', '2025-06-20T16:05:00.000Z');
    // Bare ny dato, over overgangen til vintertid: samme klokkeslett i norsk tid den nye dagen
    await go('#/tur/' + id, p);
    await expect(p.locator('#lb [name="startTime"]')).toHaveValue('18:05');
    await p.locator('#lb [name="date"]').fill('2025-01-20');
    await p.locator('#lb button.primary').click();
    await saved('date', '2025-01-20');
    expect(await p.evaluate(async (i) => new Date((await Store.getFlight(i)).start).toISOString(), id)).toBe('2025-01-20T17:05:00.000Z');
    await ctx.close();
  }
});

test('samme regneark to ganger gir ingen doble turer, også når stedsnavnet er koblet til et annet sted', async () => {
  await clearOwn();
  const CSV = '\uFEFFDato;Startsted;Starter;Flytid\r\n15.06.2019;Gammelbakken;1;0:40\r\n16.06.2019;Gammelbakken;1;0:50\r\n';
  const csv = { name: 'logg.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) };
  const open = async () => { await go('#/logg'); await page.locator('[data-tab="man"]').click(); await page.setInputFiles('#csvfile', csv); };
  await open();
  const map = page.locator('[data-csvsite="0"]');
  const to = await map.locator('option').nth(1).getAttribute('value');
  await map.selectOption(to);
  await expect(page.locator('#csvsave')).toHaveText('Lagre 2 turer');
  await page.locator('#csvsave').click();
  await page.waitForFunction(() => location.hash === '#/turer');
  const first = await own();
  expect(first.map((f) => [f.siteId, f.csvSite])).toEqual([[to, 'Gammelbakken'], [to, 'Gammelbakken']]);
  // Samme fil igjen: begge radene finnes fra før, med og uten koblingen
  await open();
  await expect(page.locator('#csvreview .csvrows')).toContainText('Finnes fra før');
  await expect(page.locator('#csvsave')).toHaveText('Lagre 0 turer');
  await page.locator('[data-csvsite="0"]').selectOption(to);
  await expect(page.locator('#csvsave')).toHaveText('Lagre 0 turer');
  expect(await own()).toHaveLength(2);
});

test('HTML som slipper gjennom, kan ikke sende et skjema noe sted', async () => {
  const r = await page.evaluate(() => {
    const d = document.createElement('div');
    d.innerHTML = '<form action="https://example.invalid/x"><input name="a"><button formaction="https://example.invalid/y">Send</button></form><a href="#/turer" target="_blank">t</a>';
    return { action: d.querySelector('form')?.hasAttribute('action'), formaction: d.querySelector('button')?.hasAttribute('formaction'), rel: d.querySelector('a')?.getAttribute('rel') };
  });
  expect(r).toEqual({ action: false, formaction: false, rel: 'noopener noreferrer' });
});
