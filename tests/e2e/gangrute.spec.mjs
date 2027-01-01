// Gangrutene på stedssiden: hele ruten på kartet (ikke kuttet), alle rutene, lengde, høydemeter og GPX gjennom
// Workeren, og ingen lenker ut til registeret. Feil fra drift: ruten stoppet halvveis, og rute nr. 2 manglet.
// Oppdiktet sted og oppdiktede ruter.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const line = (n, lat0, lon0) => Array.from({ length: n }, (_, i) => [+(lat0 + i * 0.0001).toFixed(5), +(lon0 - i * 0.0001).toFixed(5)]);
const text = {
  name: 'Rutetoppen', lead: 'Et oppdiktet sted.', start: { text: [], launches: [] },
  access: { stats: [], facts: [{ label: 'Gangvei', text: 'Følg stien.' }] }, photos: [], photosTotal: 0,
  hero: { area: 'Prøvekommune', chips: ['610 moh', '400 m ned', 'PG'], img: 'api/sitetext/img/ruteto-1200-a.webp' },
  hazards: [{ title: 'Kabel', text: 'Strømkabel over dalen.' }],
  landing: { text: ['Jordet ved veien.'], glide: '2 km, 400 m ned' },
  points: { launches: [{ lat: 61.33, lon: 10.47, own: true, dirs: ['S'], cats: [], ok: true, q: 'p', text: null }], landings: [], parking: [{ lat: 61.3, lon: 10.5, name: 'P' }], route: line(300, 61.3, 10.5) },
  routes: [
    { name: 'fra veien', km: 3.01, up: 409, walkMin: 45, gpx: 'api/sitetext/gpx?site=rutetoppen&n=0', line: line(300, 61.3, 10.5), prof: [[0, 200], [1500, 380], [3000, 610]] },
    { name: 'fra hytta', km: 2.7, up: 420, walkMin: 50, gpx: 'api/sitetext/gpx?site=rutetoppen&n=1', line: line(120, 61.31, 10.49), prof: [[0, 180], [2700, 600]] },
  ],
};

test('gangrutene står hele på kartet og i lista, med GPX fra Workeren og uten lenke til registeret', async ({ page }) => {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  const dirs = [0, 0, 0, 0, 1, 6, 3, 0, 2, 0, 0, 0, 0, 0, 0, 0];
  await page.route(/\/api\/ext\/track-stats\/site/, (r) => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ n: 12, sec: 600, maxSec: 3600, dirs, wind: dirs, to: [61.33, 10.47, 610], th: [{ lat: 61.332, lon: 10.468, n: 3, climb: 1.2, top: 900 }, { lat: 61.329, lon: 10.475, n: 2, climb: 0.8, top: 800 }] }) }));
  await page.route(/\/api\/sitetext\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text, url: 'https://reg.example.invalid/rutetoppen/', fetchedAt: 1 }) }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => {
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extSites: { 870555: 'rutetoppen' } });
    Store.LS.set('sites', [...Store.LS.get('sites', []), { site: 'rutetoppen', siteName: 'Rutetoppen', lat: 61.33, lon: 10.47, ele: 610, kind: 'launch', main: true, url: 'https://reg.example.invalid/rutetoppen/' }]);
  });
  await page.goto('/#/flysted/rutetoppen?fane=info');
  const rows = page.locator('#staccess .st-route');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Gangrute fra veien');
  await expect(rows.first()).toContainText('3,0 km');
  await expect(rows.first()).toContainText('409 m');
  await expect(rows.first()).toContainText('ca. 45 min');
  await expect(rows.first().locator('svg.st-prof')).toHaveCount(1);
  // Når sola står på starten i dag: en sørvendt start på 61° får sol hele året
  await expect(page.locator('#ststart .st-sun').first()).toHaveText(/☀ Sol på starten i dag \d{2}:\d{2}–\d{2}:\d{2}, mest rett på ca\. \d{2}:\d{2}/);
  // Dra langs høydeprofilen: avstand, høyde og stigning, og et merke på samme sted på kartet. Piltastene virker også.
  const prof = rows.first().locator('svg.st-prof'), read = rows.first().locator('.st-prof-read');
  await prof.scrollIntoViewIfNeeded();
  const box = await prof.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(read).toContainText(/1,5\d km · 38\d moh · 1\d % opp/);
  await expect(page.locator('#stmap .st-prof-mk')).toHaveCount(1);
  await page.mouse.move(box.x - 50, box.y - 50);
  await expect(read).toHaveText('');
  await expect(page.locator('#stmap .st-prof-mk')).toHaveCount(0);
  await prof.focus();
  await page.keyboard.press('End');
  await expect(read).toContainText('3,00 km · 610 moh');
  await expect(prof).toHaveAttribute('aria-valuenow', '3000');
  await page.keyboard.press('Escape');
  await expect(read).toHaveText('');
  await expect(rows.nth(1).locator('a[download]')).toHaveAttribute('href', 'api/sitetext/gpx?site=rutetoppen&n=1');
  // Hver rute er to linjer på kartet (kant og farge), og den lengste er hel: 300 punkter
  const paths = await page.evaluate(() => [...document.querySelectorAll('#stmap path.leaflet-interactive')].map((p) => p.getAttribute('stroke')));
  expect(paths.filter((c) => c === '#FF8A3D')).toHaveLength(1);
  expect(paths.filter((c) => c === '#3DD6FF')).toHaveLength(1);
  // Ingen lenker eller navn på registeret
  await expect(page.locator('a[href*="reg.example.invalid"]')).toHaveCount(0);
  await expect(page.locator('#view')).not.toContainText('Testregisteret');
  await expect(page.locator('#stdesc')).toHaveCount(0);
  // Siden i rekkefølgen en pilot trenger: toppen med nøkkelfakta, farene med hele teksten, kartet med forklaring,
  // start og landing, og adkomsten med veibeskrivelse til parkeringen
  await expect(page.locator('#sthead.st-hero img.st-hero-img')).toHaveAttribute('src', 'api/sitetext/img/ruteto-1200-a.webp');
  await expect(page.locator('#stsub .st-chips li')).toHaveText(['610 moh', '400 m ned', 'PG']);
  await expect(page.locator('#strose svg.st-bigrose')).toHaveCount(1);
  await expect(page.locator('#sthaz')).toContainText('Strømkabel over dalen.');
  await expect(page.locator('#stlegend')).toContainText('Gangrute 2');
  await expect(page.locator('#ststart')).toContainText('2 km, 400 m ned');
  await expect(page.locator('#staccess .st-drive a')).toHaveAttribute('href', /destination=61\.3,10\.5$/);
  await expect(page.locator('#stnew')).toHaveCount(0);
  // Peker man på en start i lista, blir retningene dens tydelige på kartet
  const hot = page.locator('#ststart .st-dirs li.st-hot').first();
  await expect(hot).toBeVisible();
  const widths = () => page.evaluate(() => [...document.querySelectorAll('#stmap path.leaflet-interactive, #stmap svg path')].map((p) => p.getAttribute('stroke-width')).filter((w) => w === '3').length);
  expect(await widths()).toBe(0);
  await hot.hover();
  expect(await widths()).toBeGreaterThan(0);
  await page.mouse.move(5, 5);
  expect(await widths()).toBe(0);
  await expect(page.locator('#stjump [data-jump]')).toHaveText(['Nå', 'Før du starter', 'Start og landing', 'Adkomst', 'Flyaktivitet']);
  // Samme mal som flystedssiden: vinden nå, start og landing (kartet først) og adkomsten i hovedkolonnen, og
  // «Før du starter» med luftrommet i kolonnen til høyre på PC
  const order = await page.evaluate(() => ['stnowbox', 'stmapcard', 'ststart', 'staccess'].map((id) => document.getElementById(id).getBoundingClientRect().top));
  expect(order[0]).toBeLessThan(order[1]);
  expect(order[1]).toBeLessThan(order[2]);
  expect(order[2]).toBeLessThan(order[3]);
  const [main, rail] = await page.evaluate(() => ['stland', 'sthazbox'].map((id) => document.getElementById(id).getBoundingClientRect().left));
  expect(rail).toBeGreaterThan(main);
  await expect(page.locator('#sthazbox h2')).toHaveText('!Før du starter');
  // Startretningen fra klubbsporene står under «Start og landing», og kortet med rosene, tabellen og kartet over
  // termikkstedene på Statistikk
  await expect(page.locator('#stflown')).toContainText('Mest mot ØSØ, 50 % av 12 starter');
  await expect(page.locator('#st-stat #xsite')).toContainText('Fra klubbsporene (12 spor)');
  await expect(page.locator('#xsite .xs-tbl .xs-n')).toHaveText(['1', '2']);
  await expect(page.locator('#st-info #xsite')).toHaveCount(0);
  // Et trykk på navnet viser ruten på kartet
  await rows.nth(1).locator('.st-rbtn').click();
  await expect(page.locator('#stmap')).toBeInViewport();
  // Statistikk: kartet over termikkstedene har merker med numrene fra tabellen, og hoppene er borte
  await page.locator('#stflowngo').click();
  await expect(page.locator('#xsmap .xs-maplabel')).toHaveText(['1', '2']);
  await expect(page.locator('#stjump')).toBeHidden();
});

test('Flysteder kan filtreres på vindretning, kategori og nivå, med retningene og nivået i lista', async ({ page }) => {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(/\/api\/sitetext\/list/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sites: {
    sorheia: { dirs: { S: 'p', SW: 'm' }, cats: ['PG'], level: 'PP2', area: null, hazards: 1, walk: { min: 30, km: 1.2, up: 200 } },
    nordheia: { dirs: { N: 'p' }, cats: ['PG', 'SPG'], level: 'PP4', area: null, hazards: 0, walk: null },
  } }) }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => {
    Store.LS.set('sites', [...Store.LS.get('sites', []),
      { site: 'sorheia', siteName: 'Sørheia', lat: 61.4, lon: 10.6, ele: 500, kind: 'launch', main: true },
      { site: 'nordheia', siteName: 'Nordheia', lat: 61.45, lon: 10.65, ele: 700, kind: 'launch', main: true }]);
  });
  await page.route(/\/api\/sitewx\/now/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sites: {
    sorheia: { now: 'yes', state: 'yes', from: null, to: null }, nordheia: { now: 'dark', state: 'no', from: null, to: null } } }) }));
  await page.goto('/#/flysteder');
  const row = (n) => page.locator('#srows tbody tr', { hasText: n });
  await expect(row('Sørheia').locator('.site-facts')).toContainText('PP2');
  await expect(row('Sørheia').locator('.site-facts')).toContainText('30 min gange');
  await expect(row('Sørheia').locator('.site-dirs b')).toHaveText(['S']);
  await page.locator('#sdir [data-dir="N"]').click();
  await expect(row('Nordheia')).toHaveCount(1);
  await expect(row('Sørheia')).toHaveCount(0);
  await expect(page.locator('#sfilnote')).toContainText('1 flysted passer');
  await page.locator('#sdir [data-dir="SW"]').click();
  await expect(row('Sørheia')).toHaveCount(1);
  await page.locator('#slvl').selectOption('PP3');
  await expect(row('Nordheia')).toHaveCount(0);
  await expect(row('Sørheia')).toHaveCount(1);
  await page.locator('#sreset').click();
  await page.locator('#scat').selectOption('SPG');
  await expect(row('Nordheia')).toHaveCount(1);
  await expect(row('Sørheia')).toHaveCount(0);
  await page.locator('#sreset').click();
  await expect(row('Sørheia')).toHaveCount(1);
  await expect(page.locator('#sfilnote')).toBeHidden();
  // «Bare steder som kan passe nå»: svaret fra Været for stedene i registeret, med merket i lista
  await page.locator('#snow').check();
  await expect(row('Nordheia')).toHaveCount(0);
  await expect(row('Sørheia').locator('.fit-chip')).toHaveText('Kan passe nå');
  await page.locator('#sreset').click();
  await expect(row('Nordheia').locator('.fit-chip')).toHaveText('Ikke flytid nå');
  await expect(page.locator('#snow')).not.toBeChecked();
});
