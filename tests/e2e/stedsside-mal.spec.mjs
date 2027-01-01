// Stedssiden som én mal for alle steder, i rekkefølgen fra flystedssiden. Et sted med lite innhold skal si hva som
// mangler i stedet for å stå tomt eller finne på noe, og på mobil står delene i én kolonne i riktig rekkefølge.
// Oppdiktet sted og tekst.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const thin = {
  name: 'Tynnheia', lead: 'Et oppdiktet hang med lite beskrivelse.', hazards: [],
  start: { text: ['Beskrivelse av startområdet mangler.'], launches: [] }, landing: { text: ['Landingsbeskrivelse mangler.'], glide: null },
  access: { stats: [], facts: [{ label: 'Parkering', text: 'Ikke registrert ennå' }, { label: 'Veien opp', text: 'Ikke registrert ennå' }], gpx: null },
  points: { launches: [], landings: [], parking: [], route: [] }, routes: [], hero: { area: 'Prøvekommune', chips: ['300 moh', 'PG'], img: null },
  photos: [], photosTotal: 0, updated: '01.10.2026', reviewed: null, startIds: [],
};

async function open(page, site, text, now) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(/\/api\/sitetext\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(text ? { text } : { text: null }) }));
  await page.route(/\/api\/sitewx\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(now) }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate((id) => {
    Store.LS.set('sites', [...Store.LS.get('sites', []), { site: id, siteName: id, lat: 61.52, lon: 10.61, ele: 300, kind: 'launch', main: true }]);
  }, site);
  await page.goto(`/#/flysted/${site}?fane=info`);
}

test('lite innhold: hver del sier hva som mangler, og siden finner ikke på farer eller landing', async ({ page }) => {
  await open(page, 'tynnheia', thin, { stations: [], cameras: [] });
  await expect(page.locator('#stnow .st-empty')).toHaveText('Ingen målestasjon innen 15 km har målt de siste tre timene, og ingen webkamera hører til stedet.');
  await expect(page.locator('#sthaz .st-empty')).toContainText('Ingen farer er beskrevet for dette stedet ennå. Det betyr ikke at stedet er trygt');
  await expect(page.locator('#sthazbox')).toHaveClass(/st-hazbox-none/);
  await expect(page.locator('#ststart .st-empty')).toHaveText(['Beskrivelse av startområdet mangler.', 'Landingen er ikke beskrevet ennå. Se over landingen før du flyr.']);
  await expect(page.locator('#staccess .st-acc-f dd.st-empty')).toHaveText(['Ikke beskrevet ennå', 'Ikke beskrevet ennå']);
  await expect(page.locator('#stphotos')).toBeEmpty();
  await expect(page.locator('#stsum .st-empty')).toHaveText('Ingen turer herfra ennå.');
  await expect(page.locator('#view')).not.toContainText('Ikke registrert ennå');
});

test('uten beskrivelse i det hele tatt: farer og start og landing sier at de ikke er beskrevet', async ({ page }) => {
  await open(page, 'ukjentheia', null, { down: true });
  await expect(page.locator('#stnow .st-empty')).toHaveText('Været svarer ikke akkurat nå. Prøv igjen om litt.');
  await expect(page.locator('#sthaz .st-empty')).toContainText('Ingen farer er beskrevet for dette stedet.');
  await expect(page.locator('#ststart .st-empty')).toContainText('Start og landing er ikke beskrevet for dette stedet.');
});

test('mobil: én kolonne i rekkefølgen vinden nå, før du starter, start og landing, adkomst, flyaktivitet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, 'mobilheia', { ...thin, hazards: [{ title: 'Kabel', text: 'Strømkabel over dalen.' }] }, { stations: [], cameras: [] });
  await expect(page.locator('#sthaz')).toContainText('Strømkabel over dalen.');
  const tops = await page.evaluate(() => ['stnowbox', 'sthazbox', 'stland', 'staccess', 'stsum'].map((id) => document.getElementById(id).getBoundingClientRect().top));
  for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
  const lefts = await page.evaluate(() => ['stnowbox', 'sthazbox', 'stland'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('flyaktivitet: tre tall, de siste dagene som rader og én knapp videre til Statistikk', async ({ page }) => {
  await open(page, 'aktivheia', thin, { stations: [], cameras: [] });
  await page.evaluate(async () => {
    for (let i = 0; i < 4; i++) await Store.putFlight({ id: 'akt-' + i, date: `2026-06-${10 + (i % 3)}`, start: null, category: 'PG', duration: 900, starts: 1, siteId: 'aktivheia', launchName: 'aktivheia', visibility: 'privat', createdAt: 1 });
  });
  await page.reload();
  const card = page.locator('#stsum .st-act');
  await expect(card.locator('.st-act-k dd').first()).toHaveText('4');
  await expect(card.locator('.st-act-k dt')).toHaveText(['turer herfra', 'pilot', 'siste tur']);
  await expect(card.locator('.st-act-days li')).toHaveCount(3);
  await expect(card.locator('.st-act-days li').last()).toContainText('2 turer');
  await expect(card.locator('[data-go]')).toHaveCount(1);
  await card.locator('[data-go]').click();
  await expect(page.locator('#st-stat')).toBeVisible();
});

test('lenkene fra beskrivelsen i grupper, og «Meld fra om endring» på hvert sted', async ({ page }) => {
  const links = [{ title: 'Vær', items: [{ text: 'Værsiden', note: null, href: 'https://vaer.example.invalid/1' }] },
    { title: 'Mer om stedet', items: [{ text: 'Heisen', note: 'Åpningstider for heisen', href: 'https://heis.example.invalid/' }] }];
  await open(page, 'lenkeheia', { ...thin, links }, { stations: [], cameras: [] });
  const card = page.locator('#stlinks .st-links');
  await expect(card.locator('.st-now-group')).toHaveText(['Vær', 'Mer om stedet']);
  await expect(card.locator('a').nth(1)).toHaveAttribute('href', 'https://heis.example.invalid/');
  await expect(card.locator('a').nth(1)).toHaveAttribute('target', '_blank');
  await expect(card.locator('a small')).toHaveText('Åpningstider for heisen');
  await expect(page.locator('#stjump [data-jump="stlinks"]')).toHaveText('Lenker');
  await expect(page.locator('#streport #streportgo')).toHaveText('Meld fra om endring');
});
