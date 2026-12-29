// «Kan det passe nå?» på stedssiden: vurderingen fra Været (GET /api/sitewx/fit) med timestripa, og startretningen fra
// klubbsporene mot retningen i varselet. Oppdiktet sted, oppdiktede timer og spor.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
function fitFor(state) {
  const t0 = Math.ceil(Date.now() / 3600e3) * 3600e3 + 3600e3;
  const hours = Array.from({ length: 6 }, (_, i) => ({ valid: iso(t0 + i * 3600e3), state: i < 4 ? state : 'no', share: state === 'yes' && i < 4 ? 1 : 0, models: 3,
    wind_ms: 3 + i * 0.3, gust_ms: 6, dir_deg: 225, why: state === 'yes' && i < 4 ? null : 'dir' }));
  const w = { from: iso(t0 - 3600e3), to: iso(t0 + 3 * 3600e3), state };
  return { generated: iso(Date.now()), issued: iso(Date.now()), limits: { WIND_MAX: 6, GUST_MAX: 8, GUST_HARD: 10, RAIN_MM: 0.2, BASE_MARGIN: 200 }, hours,
    verdict: state === 'no' ? { state, from: null, to: null, reason: 'dir', windows: [] } : { state, from: w.from, to: w.to, reason: null, windows: [w] } };
}

async function open(page, fit) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  const dirs = [0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 20, 6, 0, 0, 0, 10];
  await page.route(/\/api\/ext\/track-stats\/site/, (r) => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ n: 40, sec: 600, maxSec: 3600, dirs, wind: dirs, to: [61.33, 10.47, 610], th: [] }) }));
  await page.route(/\/api\/sitewx\/fit\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ fit }) }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => {
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extSites: { 870556: 'passetoppen' } });
    Store.LS.set('sites', [...Store.LS.get('sites', []), { site: 'passetoppen', siteName: 'Passetoppen', lat: 61.33, lon: 10.47, ele: 610, kind: 'launch', main: true }]);
  });
  await page.goto('/#/flysted/passetoppen?fane=info');
}

test('kan passe: tidsrommet, vinden, timestripa og startene i klubbsporene mot samme retning', async ({ page }) => {
  await open(page, fitFor('yes'));
  const card = page.locator('#stfit .st-fit');
  await expect(card).toHaveClass(/st-fit-is-yes/);
  await expect(card.locator('.st-fit-verdict')).toContainText(/^Kan passe (i dag|i morgen) \d+–\d+$/);
  await expect(card.locator('.st-fit-text')).toContainText('Vind fra SV');
  await expect(card.locator('.st-fit-h')).toHaveCount(6);
  await expect(card.locator('.st-fit-h.st-fit-yes')).toHaveCount(4);
  // SV og naboene: 4 + 20 + 6 av 40
  await expect(card.locator('.st-fit-hist')).toHaveText('75 % av 40 starter i klubbsporene gikk mot SV, som vinden i varselet.');
  await expect(card).toContainText('ikke et klarsignal');
  await expect(card).not.toContainText(/trygt/i);
});

test('passer trolig ikke: grunnen står, og uten svar fra Været står ingenting', async ({ page }) => {
  await open(page, fitFor('no'));
  const card = page.locator('#stfit .st-fit');
  await expect(card.locator('.st-fit-verdict')).toHaveText('Passer trolig ikke de neste to døgnene');
  await expect(card.locator('.st-fit-text')).toHaveText('Mest fordi vinden kommer fra en retning det ikke startes i her.');
  await page.unroute(/\/api\/sitewx\/fit\?/);
  await page.route(/\/api\/sitewx\/fit\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"down":true}' }));
  await page.goto('/#/flysted/passetoppen?fane=statistikk');
  await page.goto('/#/flysted/passetoppen?fane=info');
  await expect(page.locator('#stnow')).toBeAttached();
  await expect(page.locator('#stfit .st-fit')).toHaveCount(0);
});

async function openOwn(page, site, fit) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  const asked = [];
  await page.route(/\/api\/sitewx\/fit\?/, (r) => { asked.push(new URL(r.request().url()).searchParams.toString()); r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ fit }) }); });
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate((s) => Store.LS.set('sites', [...Store.LS.get('sites', []), s]), site);
  await page.goto(`/#/flysted/${site.site}?fane=info`);
  return asked;
}

test('eget startsted: retningene fra appen går til Været, og kortet sier hvor varselet er fra', async ({ page }) => {
  const site = { site: 'egen-prove', siteName: 'Prøvehaugen', lat: 61.4, lon: 10.2, ele: 640, kind: 'launch', main: true, custom: true, source: 'plassert', wind: { SW: 1 } };
  const asked = await openOwn(page, site, { ...fitFor('yes'), near_km: 4.3 });
  const card = page.locator('#stfit .st-fit');
  await expect(card).toHaveClass(/st-fit-is-yes/);
  await expect(card.locator('.st-fit-own')).toHaveText('Eget startsted: varselet er for et punkt 4,3 km unna, og retningene er retningene som fulgte med stedet.');
  expect(asked[0]).toBe('lat=61.4&lon=10.2&sec=203-248&ele=640');
});

test('eget startsted uten retninger: kortet sier hva som mangler og spør ikke Været', async ({ page }) => {
  const site = { site: 'egen-uten', siteName: 'Rettningsløs', lat: 61.5, lon: 10.3, ele: 500, kind: 'launch', main: true, custom: true, source: 'plassert' };
  const asked = await openOwn(page, site, null);
  await expect(page.locator('#stfit .st-fit-none')).toContainText('Mangler startretning');
  expect(asked).toEqual([]);
});
