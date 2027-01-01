// Debrief for gruppa (#/debrief, bare Admin): lista over dager der flere fløy sammen, og dagen steg for steg med kart og
// 3D. Fem oppdiktede piloter i samme boble, fire svinger mot høyre og én mot venstre. Ingen ekte piloter, steder eller spor.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';
import { track, kml } from './fixtures.mjs';

test.beforeAll(() => resetData());
test.describe.configure({ mode: 'serial' });

const DAY = '2025-08-02', T0 = Date.UTC(2025, 7, 2, 10, 0, 0);
const START = { lat: 62.05, lon: 9.05, alt: 900 }; // oppdiktet, langt fra startstedene i de andre testene
// Speilvendt øst–vest rundt starten: samme sted, men sirklene går mot venstre
const mirror = (pts) => pts.map((p) => ({ ...p, lon: 2 * START.lon - p.lon }));
function day() {
  const pilots = [], flights = [], tracks = {};
  for (let i = 1; i <= 5; i++) {
    const extId = String(820000 + i), tripId = String(920000 + i);
    let pts = track({ start: START, t0: T0 + i * 30000, minutes: 30, legs: [{ climbTo: 1900, glideKm: 3, bearing: 90 }], seed: 700 + i, offset: [i * 20, 0] });
    if (i === 5) pts = mirror(pts);
    pilots.push({ extId, name: `Prøvepilot ${i}`, club: 'Testklubb' });
    flights.push({ tripId, pilotExtId: extId, date: DAY, time: new Date(pts[0].t + 2 * 3600000).toISOString().slice(11, 16), durationSec: Math.round((pts.at(-1).t - pts[0].t) / 1000),
      starts: 1, distanceKm: 3, glider: 'Testvinge 2', cls: 'PG', takeoff: 'Prøvestart', hasTrack: true });
    tracks[tripId] = kml(pts);
  }
  return { pilots, flights, tracks };
}

let page, problems = [];
async function open(browser, user) {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.addInitScript(() => localStorage.setItem('lite3d', '1'));
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => (route.request().resourceType() === 'image' ? route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) }) : route.fulfill({ status: 404, body: '' })));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store && Store.me);
}

test('Admin: dagene der flere fløy sammen, og dagen steg for steg koblet til kart og 3D', async ({ browser }) => {
  await open(browser, 'kristoffer');
  await page.evaluate(async ({ pilots, flights, tracks }) => {
    await Store.ext.import(pilots, flights);
    for (const [id, k] of Object.entries(tracks)) await Store.ext.putTrack(id, k);
  }, day());
  await page.reload();
  await page.waitForFunction(() => window.Store && Store.me);
  // Ikke eget menypunkt: «Felles dager» under Utvalg i Dagsvisning, og Debrief som fane på dagen
  await expect(page.locator('.side [data-nav="debrief"]')).toHaveCount(0);
  await page.evaluate((d) => { location.hash = '#/dag/' + d; }, DAY);
  await expect(page.locator('.daytabs .tab', { hasText: 'Debrief' })).toHaveAttribute('href', new RegExp(`#/debrief/${DAY}`));
  await page.locator('#dfilt a', { hasText: 'Felles dager' }).click();
  await expect(page.locator('#view h1')).toHaveText('Felles dager');
  await expect(page.locator('.side [data-nav="dag"]')).toHaveAttribute('aria-current', 'true');
  await page.evaluate(() => { location.hash = '#/debrief?aar=2025'; });
  const row = page.locator('#dbrows tr', { hasText: 'Prøvestart' });
  await expect(row).toContainText('5 piloter');
  // Søket på sted
  await page.fill('#dbq', 'finnes ikke');
  await expect(page.locator('#dbnone')).toBeVisible();
  await page.fill('#dbq', 'prøve');
  await row.locator('a').first().click();
  await expect(page).toHaveURL(new RegExp(`#/debrief/${DAY}\\?sted=`));
  await expect(page.locator('.daytabs .tab.active')).toHaveText('Debrief');

  // Gjennomgangen: start, felles termikk, landing
  const steps = page.locator('#gdeb .gst');
  await expect(steps.first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#gdeb .gst.gst-start')).toContainText('Start: 5 piloter');
  const th = page.locator('#gdeb .gst.gst-termikk').first();
  await expect(th).toHaveClass(/warn/);
  await expect(th).toContainText('Prøvepilot 1 kom først');
  await expect(th).toContainText(/Prøvepilot 5 svingte mot venstre mens 4 andre svingte mot høyre/);
  await expect(th.locator('tr.opp')).toContainText('Prøvepilot 5');
  await expect(page.locator('#gdeb .gst.gst-landing')).toBeVisible();
  // Rådet til den som svingte motsatt vei
  const adv = page.locator('#gadv .gpil', { hasText: 'Prøvepilot 5' });
  await expect(adv.locator('.insight.warn').first()).toContainText('Svingte mot venstre');

  // Et steg flytter klokka til termikken, merker steget og står i linja under avspillingen
  await th.locator('.gst-h').click();
  await expect(th).toHaveClass(/\bon\b/);
  await expect(page.locator('#gcur')).toContainText('Felles termikk 1');
  const clock = await page.locator('#live b').first().textContent();
  expect(clock).toMatch(/^12:0[0-2]/); // første pilot inn i bobla rett etter avgang, kl. 12 norsk sommertid
  // Neste steg med knappen under avspillingen
  await page.click('#gnext');
  await expect(page.locator('#gdeb .gst.on')).not.toHaveClass(/gst-termikk.*warn/);
  // Rådet følger piloten fra øyeblikket det gjelder
  await adv.locator('[data-adv]').first().click();
  await expect(page.locator('#follow')).toHaveValue(/920005/);
  // Kartet har nummeret på den felles termikken, og et trykk går dit
  await page.locator('.viz-tabs [data-v="map"]').click();
  const mark = page.locator('#map .leaflet-tooltip.gmark', { hasText: /^2$/ });
  await expect(mark).toBeVisible();
  // Feil sett i gjennomgangen av appen: på smal mobil ble stegene og valget av år bredere enn skjermen
  await page.locator('.viz-tabs [data-v="3d"]').click();
  await th.locator('.gst-h').click();
  await expect(th.locator('table')).toBeVisible();
  await page.setViewportSize({ width: 360, height: 780 });
  const wider = () => page.evaluate(() => [...document.querySelectorAll('#gdeb .gst, #dby, #dbn')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length);
  await expect.poll(wider).toBe(0);
  await page.evaluate(() => { location.hash = '#/debrief?aar=2025'; });
  await expect(page.locator('#dby')).toBeVisible();
  await expect.poll(wider).toBe(0);
  expect(problems).toEqual([]);
  await page.close();
});

// Feil i drift: vingen til en klubbpilot fikk ikke fargen eieren hadde valgt i debriefen og dagsvisningen, fordi
// piloten ikke ble sendt med når formen på vingene ble hentet
test('debriefen viser klubbpilotens vinge i fargen eieren har valgt', async ({ browser }) => {
  await open(browser, 'kristoffer');
  const req = page.waitForRequest((r) => r.url().includes('/api/wings/shapes') && r.method() === 'POST', { timeout: 120_000 });
  await page.evaluate((d) => { location.hash = '#/debrief/' + d; }, DAY);
  const items = (await req).postDataJSON().items;
  expect(items.map((x) => x.pilot).sort()).toEqual(['fl-820001', 'fl-820002', 'fl-820003', 'fl-820004', 'fl-820005']);
  expect(problems).toEqual([]);
  await page.close();
});

test('et år uten felles dager (nytt år) lenker til året før', async ({ browser }) => {
  await open(browser, 'kristoffer');
  await page.evaluate(() => { location.hash = '#/debrief?aar=2026'; });
  await expect(page.locator('#dbnone')).toContainText('Ingen dager med minst to piloter fra samme sted i 2026');
  await page.locator('#dbnone a', { hasText: 'Se 2025' }).click();
  await expect(page.locator('#dbrows tr', { hasText: 'Prøvestart' })).toContainText('5 piloter');
  expect(problems).toEqual([]);
  await page.close();
});

test('andre enn Admin ser ikke Debrief', async ({ browser }) => {
  await open(browser, 'klubbvenn');
  await expect(page.locator('.side [data-nav="debrief"]')).toHaveCount(0);
  await page.evaluate((d) => { location.hash = '#/dag/' + d; }, DAY);
  await expect(page.locator('#view')).not.toContainText('Felles dager');
  await expect(page.locator('.daytabs')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/debrief'; });
  await expect(page.locator('#view')).toContainText('Debrief er bare for Admin');
  await page.evaluate((d) => { location.hash = '#/debrief/' + d; }, DAY);
  await expect(page.locator('#view')).toContainText('Debrief er bare for Admin');
  expect(problems).toEqual([]);
  await page.close();
});
