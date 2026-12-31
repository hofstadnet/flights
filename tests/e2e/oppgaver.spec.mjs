// Oppgaver for lokal flying: lese inn en oppgave, vise QR-koden, legge til et punkt på kartet og score turen.
// Alle data er oppdiktede: et tenkt startsted og et spor laget av fixtures.mjs.
import { test, expect } from '@playwright/test';
import { track, igc, START } from './fixtures.mjs';
import { resetData } from './reset.mjs';

let page, problems = [], flightHash;
test.describe.configure({ mode: 'serial' });
const east = (km) => START.lon + (km * 1000) / (111320 * Math.cos((START.lat * Math.PI) / 180));
// Avgang og start på startstedet, et vendepunkt 3 km øst og mål 6 km øst, i XCTracks filformat
const xctsk = {
  taskType: 'CLASSIC', version: 1, earthModel: 'WGS84',
  turnpoints: [
    { type: 'TAKEOFF', radius: 400, waypoint: { name: 'Avgang', lat: START.lat, lon: START.lon, altSmoothed: 900 } },
    { type: 'SSS', radius: 1000, waypoint: { name: 'Start', lat: START.lat, lon: START.lon, altSmoothed: 900 } },
    { radius: 400, waypoint: { name: 'Bua', lat: START.lat, lon: east(3), altSmoothed: 700 } },
    { type: 'ESS', radius: 400, waypoint: { name: 'Jordet', lat: START.lat, lon: east(6), altSmoothed: 300 } },
  ],
  sss: { type: 'ELAPSED-TIME', direction: 'EXIT', timeGates: ['09:00:00Z'] }, goal: { type: 'CYLINDER', deadline: '16:00:00Z' },
};

test.beforeAll(async ({ browser }) => {
  resetData();
  page = await browser.newPage();
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  // Oppdiktet luftrom: en TMA fra 1372 moh over hele området
  const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  await page.route('**/api/airspace/zones?*', (r) => r.fulfill({ json: { at: Date.UTC(2026, 11, 26), credit: { label: 'Prøvekilden', license: 'CC BY-NC 4.0' }, notice: 'Luftrommet kan være ufullstendig. AIP og NOTAM gjelder alltid.', coverage: 'full', zones: [{ name: 'Prøve TMA', cls: 'C', lo: 1372, hi: 2895, poly: sq(START.lon - 1, START.lat - 1, START.lon + 1, START.lat + 1) }] } }));
  // Oppdiktede NOTAM rundt oppgaven
  await page.route('**/api/notams?*', (r) => r.fulfill({ json: { missing: false, available: true, reason: null, updatedAt: '2026-12-26T18:00:00Z', stale: false,
    credit: { label: 'Offisielle NOTAM: Prøvekilden', href: 'https://notam.example.invalid/' }, notice: 'Prøvemerknad.', truncated: false,
    notams: [{ id: 'n1', number: 'A0001/26', loc: 'XXBB', fir: 'XXAA', starts: '2026-12-26T06:00:00Z', ends: null, estimated: false, schedule: null, lower: null, upper: null, text: 'OPPDIKTET <b>PRØVE</b>' },
      { id: 'n2', number: 'A0002/26', loc: 'XXBB', fir: 'XXAA', starts: new Date(Date.now() + 5 * 864e5).toISOString(), ends: new Date(Date.now() + 6 * 864e5).toISOString(), estimated: false, schedule: null, lower: null, upper: null, text: 'OPPDIKTET SENERE' }] } }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/logg'; });
  // Termikk til 1800 m og glid rett øst, så turen går gjennom vendepunktet og i mål
  const pts = track({ minutes: 30, seed: 7, t0: Date.UTC(2025, 6, 20, 10), legs: [{ climbTo: 1800, glideKm: 4, bearing: 90 }] });
  await page.setInputFiles('#files', { name: 'oppgave.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(pts)) });
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
  flightHash = await page.evaluate(() => location.hash);
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('en oppgave fra XCTrack leses inn, vises på kartet og gir QR-kode og fil', async () => {
  await page.evaluate(() => { location.hash = '#/oppgaver'; });
  await expect(page.getByText('Du har ingen oppgaver ennå')).toBeVisible();
  await page.setInputFiles('#timp', { name: 'Østover.xctsk', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(xctsk)) });
  await page.waitForFunction(() => /^#\/oppgaver\/[a-z0-9]+$/.test(location.hash));
  await expect(page.locator('#th')).toHaveText('Østover');
  // Samme lagvalg som de andre kartene: Kart eller Flyfoto, og oppgavens eget luftrom av og på
  expect((await page.locator('#taskmap .leaflet-control-layers label').allTextContents()).map((x) => x.trim())).toEqual(expect.arrayContaining(['Topokart', 'Flyfoto', 'Luftrom']));
  // Feil fra drift: et langt startstedsnavn gjorde at «Startsted» gikk inn under «Start» på bred skjerm
  await page.evaluate(() => { const o = document.createElement('option'); o.textContent = 'Et veldig langt navn på et oppdiktet startsted som ikke får plass'; document.querySelector('[name=tsite]').append(o); });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.locator('.tmore summary').click();
  const [site, start] = await page.evaluate(() => ['tsite', 'trace'].map((n) => document.querySelector(`[name=${n}]`).getBoundingClientRect().toJSON()));
  expect(site.right).toBeLessThanOrEqual(start.left);
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(page.locator('#tsum')).toContainText('Optimert lengde fra SSS til GOAL: 4,6 km');
  await expect(page.locator('#tpts tbody tr')).toHaveCount(4);
  // Punktene heter det samme som i konkurranser: navnet fra fila står i feltet, kortnavnet foran
  await expect(page.locator('#tpts tbody tr .tcode')).toHaveText(['TAKEOFF', 'SSS', 'TP1', 'GOAL']);
  await expect(page.locator('#tair')).toContainText('Laveste tak i kontrollert luftrom langs oppgaven: 1 372 moh (Prøve TMA), 472 m over start.');
  // Kilden, lisensen, når det ble hentet og at AIP og NOTAM gjelder, står ved teksten
  await expect(page.locator('#tair')).toContainText('Luftrom fra Prøvekilden, CC BY-NC 4.0 (hentet 26. des. 2026). Luftrommet kan være ufullstendig. AIP og NOTAM gjelder alltid.');
  await expect(page.locator('#tnotam .notam-list > summary')).toHaveText(/^1 NOTAM rundt oppgaven neste 48 timer \(oppdatert kl\. \d\d:\d\d\)$/);
  await page.locator('#tnotam .notam-list > summary').click();
  await expect(page.locator('#tnotam li').first()).toContainText('A0001/26 XXBB');
  await expect(page.locator('#tnotam .notam-now')).toHaveText('Aktiv nå');
  // Det som starter om fem dager, står under «Utenfor tidsrommet», til tidsrommet er 7 dager
  await expect(page.locator('#tnotam .notam-rest > summary')).toHaveText('Utenfor tidsrommet: 1 til');
  await page.locator('#tnotam select').selectOption('7d');
  await expect(page.locator('#tnotam .notam-list > summary')).toContainText('2 NOTAM rundt oppgaven neste 7 dager');
  await expect(page.locator('#tnotam .notam-rest')).toHaveCount(0);
  await page.locator('#tnotam select').selectOption('48h');
  await page.locator('#tnotam .notam-list > summary').click();
  await expect(page.locator('#tnotam .notam-text').first()).toHaveText('OPPDIKTET <b>PRØVE</b>');
  await expect(page.locator('#tnotam')).toContainText('Prøvemerknad.');
  await expect(page.locator('#tnotam a')).toHaveAttribute('href', 'https://notam.example.invalid/');
  await page.getByRole('button', { name: 'Vis QR-kode' }).click();
  await expect(page.locator('#tqrbox')).toBeVisible();
  expect(await page.locator('#tqrc').evaluate((c) => c.width)).toBeGreaterThan(100);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Last ned .xctsk' }).click()]);
  expect(dl.suggestedFilename()).toBe('Ostover.xctsk');
});

test('turen scores mot oppgaven, både fra oppgaven og på tursiden', async () => {
  await page.getByRole('button', { name: 'Finn forsøk i turene mine' }).click();
  await expect(page.locator('#tatt tbody tr')).toHaveCount(1);
  await expect(page.locator('#tatt tbody tr')).toContainText('I mål, beste tid');
  // Lagret på serveren: siden lastes på nytt og viser forsøket
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
  await expect(page.locator('#tatt tbody tr')).toContainText('I mål');
  await page.evaluate((h) => { location.hash = h; }, flightHash);
  await expect(page.locator('#taskres')).toContainText('Østover');
  await expect(page.locator('#taskres')).toContainText('I mål på');
  await page.evaluate(() => { location.hash = '#/oppgaver'; });
  await expect(page.locator('#view tbody tr')).toContainText('I mål på');
});

test('et klikk på kartet legger til et punkt, et punkt kan dras til et nytt sted, og alt lagres av seg selv', async () => {
  await page.locator('#view tbody a').first().click();
  await expect(page.locator('#tpts tbody tr')).toHaveCount(4);
  // Kartet midt på skjermen, så klikket ikke treffer menyen nederst
  await page.locator('#taskmap').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const box = await page.locator('#taskmap').boundingBox();
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.3);
  await expect(page.locator('#tpts tbody tr')).toHaveCount(5);
  await expect(page.locator('#tpts tbody tr .tcode')).toHaveText(['TAKEOFF', 'SSS', 'TP1', 'TP2', 'GOAL']);
  await expect(page.locator('#tstate')).toHaveText('Lagret');
  expect(await page.evaluate(() => Store.LS.get('tasks', [])[0].tps.length)).toBe(5);
  // Dra TP1 et stykke nordover på kartet
  const before = await page.evaluate(() => Store.LS.get('tasks', [])[0].tps[2].lat);
  const m = await page.locator('#taskmap .tnum span', { hasText: /^TP1$/ }).boundingBox();
  await page.mouse.move(m.x + m.width / 2, m.y + m.height / 2);
  await page.mouse.down();
  await page.mouse.move(m.x + m.width / 2, m.y - 40, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#tsel')).toBeVisible();
  await expect(page.locator('#tsel .tcode')).toHaveText('TP1');
  await expect(page.locator('#tstate')).toHaveText('Lagret');
  expect(await page.evaluate(() => Store.LS.get('tasks', [])[0].tps[2].lat)).toBeGreaterThan(before);
});

test('egen slutt på tidtakingen, retning på starten og beregnet tid per punkt, med kartet ved siden av på stor skjerm', async () => {
  await expect(page.locator('#taskmap .tnum')).toHaveCount(5);
  await page.locator('.tmore summary').click();
  await page.locator('[name=tess]').check();
  await expect(page.locator('#tpts tbody tr .tcode')).toHaveText(['TAKEOFF', 'SSS', 'TP1', 'ESS', 'GOAL']);
  await expect(page.locator('#tsum')).toContainText('tiden stopper ved ESS etter');
  await page.locator('[name=topen]').fill('12:00');
  await page.locator('[name=tspeed]').fill('30');
  await page.locator('[name=tspeed]').dispatchEvent('change');
  // Start kl. 12:00 på startsylinderen, og Bua 3 km øst minus radiusene i 30 km/t noen minutter etter
  await expect(page.locator('#tpts tbody tr').nth(1).locator('td').nth(5)).toHaveText('12:00');
  await expect(page.locator('#tpts tbody tr').nth(2).locator('td').nth(5)).toHaveText(/^12:0\d$/);
  await page.locator('[name=tdir]').selectOption('enter');
  await page.setViewportSize({ width: 1600, height: 900 });
  const [m, p] = await page.evaluate(() => ['#taskmap', '#tpts'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON()));
  expect(m.right).toBeLessThanOrEqual(p.left);
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(page.locator('#tstate')).toHaveText('Lagret');
  const saved = await page.evaluate(() => { const t = Store.LS.get('tasks', [])[0]; return { ess: t.ess, dir: t.dir, speed: t.speed, x: Tasks.toXctsk(t).turnpoints.map((p) => p.type || '') }; });
  expect(saved).toEqual({ ess: true, dir: 'enter', speed: 30, x: ['TAKEOFF', 'SSS', '', 'ESS', ''] });
});

// Oppdiktet varsel: vest 3 m/s hele dagen, eller storm
const forecast = (wind, gust) => ({ hours: Array.from({ length: 16 }, (_, i) => ({ hour: 6 + i, wind10: wind, dir10: 270, gust, wind850: wind, dir850: 270, base: 2400, precip: 0, lowCloud: 5 })) });

test('forslag for dagen: tre oppgaver på en god dag, ingen når det blåser for mye', async () => {
  let fc = forecast(3, 5);
  await page.route('**/api/forecast?*', (r) => r.fulfill({ json: fc }));
  await page.evaluate(() => { location.hash = '#/oppgaver'; });
  await page.getByRole('button', { name: 'Lag forslag' }).click();
  await expect(page.locator('#sgout')).toContainText('flybart fra kl. 9 til 20');
  await expect(page.locator('#sgout .sug b')).toHaveText(['Enkel', 'Middels', 'Vanskelig']);
  await expect(page.locator('#sgout [data-sugair]').first()).toContainText('Prøve TMA');
  fc = forecast(10, 16);
  await page.getByRole('button', { name: 'Lag forslag' }).click();
  await expect(page.locator('#sgout')).toContainText('Ingen forslag');
  await expect(page.locator('#sgout')).toContainText('for sterk vind ved bakken');
  fc = forecast(3, 5);
  await page.getByRole('button', { name: 'Lag forslag' }).click();
  await page.locator('#sgout [data-sug="1"]').click();
  await page.waitForFunction(() => /^#\/oppgaver\/[a-z0-9]+$/.test(location.hash));
  await expect(page.locator('#th')).toContainText('middels');
  await expect(page.locator('#tsum')).toContainText('Optimert lengde');
  await page.unroute('**/api/forecast?*');
});

test('forslag for dagen: uten varsel sier siden fra i stedet for å foreslå noe', async () => {
  await page.route('**/api/forecast?*', (r) => r.fulfill({ json: { day: null, hours: [] } }));
  await page.evaluate(() => { location.hash = '#/oppgaver'; });
  await page.getByRole('button', { name: 'Lag forslag' }).click();
  await expect(page.locator('#sgout')).toHaveText('Fant ikke noe varsel for dagen på dette stedet.');
  await page.unroute('**/api/forecast?*');
});

// Funn fra en uavhengig gjennomgang: en rute kunne krysse en smal sone mellom prøvepunktene uten treff, og siden kunne
// si «Ingen TMA eller CTR» når dekningen var ukjent.
test('en smal sone som ruta krysser, gir treff, og ukjent dekning gir aldri «ingen TMA eller CTR»', async () => {
  await page.evaluate(() => { location.hash = '#/oppgaver'; });
  await page.getByRole('link', { name: 'Østover' }).first().click();
  await page.waitForFunction(() => /^#\/oppgaver\/[a-z0-9]+$/.test(location.hash));
  const hash = await page.evaluate(() => location.hash);
  const strip = (x) => [[x, START.lat - 0.01], [x + 0.0004, START.lat - 0.01], [x + 0.0004, START.lat + 0.01], [x, START.lat + 0.01]];
  const answer = (json) => page.route('**/api/airspace/zones?*', (r) => r.fulfill({ json: { at: Date.UTC(2026, 11, 26), credit: { label: 'Prøvekilden' }, notice: 'AIP og NOTAM gjelder alltid.', ...json } }));
  await page.unroute('**/api/airspace/zones?*');
  await answer({ coverage: 'full', zones: [{ id: 's', name: 'Smal CTR', cls: 'C', lo: 1000, hi: 2000, poly: strip(east(4.5)) }] });
  await page.reload();
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect(page.locator('#tair')).toContainText('Laveste tak i kontrollert luftrom langs oppgaven: 1 000 moh (Smal CTR)');
  await expect(page.locator('#tair')).not.toContainText('ufullstendig (');
  await page.unroute('**/api/airspace/zones?*');
  await answer({ coverage: 'unknown', zones: [] });
  await page.reload();
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect(page.locator('#tair')).toContainText('Fant ingen TMA eller CTR over oppgaven. Dekningen er ufullstendig (ikke alt området er dekket)');
  await expect(page.locator('#tair')).not.toContainText('Ingen TMA eller CTR over oppgaven.');
  await page.unroute('**/api/airspace/zones?*');
  await answer({ coverage: 'full', zones: [] });
  await page.reload();
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect(page.locator('#tair')).toContainText('Ingen TMA eller CTR over oppgaven.');
});

// Feil fra drift: langt nord ble området for luftrommet over 3° bredt, så serveren svarte 400 og siden sa «Fikk ikke
// hentet luftrommet». Og sonene for oppgavene tok over adressen til luftrommet for kartene.
// Lokalt kjører ikke luftromstjenesten: da skal siden si at luftrommet mangler, aldri at det ikke finnes noe.
test('luftrommet hentes også for oppgaver langt nord, og kartene har fortsatt sin egen adresse', async () => {
  await page.unroute('**/api/airspace/zones?*');
  const north = { ...xctsk, turnpoints: xctsk.turnpoints.map((p, i) => ({ ...p, waypoint: { ...p.waypoint, lat: 69.5, lon: 18 + i * 0.03 } })) };
  await page.evaluate(() => { location.hash = '#/oppgaver'; });
  await page.setInputFiles('#timp', { name: 'Nord.xctsk', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(north)) });
  await page.waitForFunction(() => /^#\/oppgaver\/[a-z0-9]+$/.test(location.hash));
  await expect(page.locator('#tair')).toContainText('Luftrommet mangler: tjenesten svarer ikke.');
  const geo = await page.evaluate(async () => { const r = await fetch('/api/airspace?bbox=17,69,19,70'); return { status: r.status, body: await r.json() }; });
  expect(geo.status).toBe(200);
  expect(geo.body.zones).toBeUndefined();
  expect(geo.body.missing).toBe(true);
  expect(geo.body.features).toEqual([]);
});

test('på mobil: trykk på kartet for å lage oppgaven, trykk på et punkt for å endre radius, og endre starttiden', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const m = await ctx.newPage();
  m.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  await m.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await m.route('**/api/airspace/zones?*', (r) => r.fulfill({ json: { at: 1, zones: [] } }));
  await m.goto('/');
  await m.waitForFunction(() => window.Store);
  await Promise.all([m.waitForEvent('load'), m.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await m.waitForFunction(() => window.Store?.me);
  await m.evaluate(() => { location.hash = '#/oppgaver/ny'; });
  await m.locator('[name=tname]').fill('Mobiltest');
  await m.locator('#taskmap').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const box = await m.locator('#taskmap').boundingBox();
  // Avgang, start og mål med tre trykk
  for (const [x, y] of [[0.3, 0.6], [0.32, 0.55], [0.8, 0.3]]) await m.touchscreen.tap(box.x + box.width * x, box.y + box.height * y);
  await expect(m.locator('#tpts tbody tr .tcode')).toHaveText(['TAKEOFF', 'SSS', 'GOAL']);
  await expect(m.locator('#tstate')).toHaveText('Lagret');
  await m.waitForFunction(() => /^#\/oppgaver\/[a-z0-9]+$/.test(location.hash));
  // Trykk på GOAL på kartet og velg 2 km
  await m.locator('#tsel [aria-label=Lukk]').tap();
  await m.locator('#taskmap .tnum span', { hasText: /^GOAL$/ }).tap();
  await expect(m.locator('#tsel .tcode')).toHaveText('GOAL');
  await m.locator('#tsel').getByRole('button', { name: '2 km' }).tap();
  await expect(m.locator('#tsel').getByRole('button', { name: '2 km' })).toHaveAttribute('aria-pressed', 'true');
  // Starttiden ligger øverst og lagres med en gang
  await m.locator('[name=topen]').fill('12:30');
  await expect(m.locator('#tstate')).toHaveText('Lagret');
  await m.waitForFunction(() => { const t = Store.LS.get('tasks', []).find((x) => x.name === 'Mobiltest'); return t && t.startOpen === '12:30' && t.tps[2].r === 2000; });
  expect(await m.evaluate(() => [document.documentElement.scrollWidth, innerWidth])).toEqual([390, 390]);
  await m.screenshot({ path: test.info().outputPath('mobil.png') });
  await ctx.close();
});
