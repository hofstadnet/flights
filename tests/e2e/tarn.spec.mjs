// Tårn og AFIS (#/tarn) og «Ring før du flyr» på stedssiden: numrene fra luftromstjenesten (GET /api/airspace/units og
// /api/airspace/contacts), og en sone uten nummer sier at nummeret mangler. Oppdiktede enheter, numre, soner og sted.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const sq = (x, y, d) => [[x, y], [x + d, y], [x + d, y + d], [x, y + d]];
const SRC = { NO: { edition: '2026-11-26-AIRAC/html/index.html', at: Date.parse('2026-12-31T06:40:00Z'), units: 2 } };
const PROVE = { icao: 'XXPR', name: 'Prøveby', type: 'TWR', phones: [{ text: '+47 00 00 00 01', tel: '+4700000001' }], extra: [{ text: '+47 00 00 00 09', tel: '+4700000009', label: 'Oppgitt til klubben' }], via: 'aip' };
const UNITS = { at: 1, coverage: 'full', contactNotice: 'Numrene er fra AIP.', sources: SRC,
  units: [{ ...PROVE, zones: [{ name: 'PRØVEBY CTR', type: 'CTR', typeLabel: 'Kontrollsone', cls: 'D', lo: 0, hi: 762, loGnd: true, poly: sq(10.4, 61.3, 0.2) }] },
    { icao: 'XXAN', name: 'Annenby', type: 'AFIS', phones: [{ text: '+47 00 00 00 02', tel: '+4700000002' }], via: 'aip', zones: [] }],
  missingZones: [{ name: 'UTENNUMMER TIZ', type: 'TIZ', typeLabel: 'Trafikkinformasjonssone', cls: 'G', lo: 0, hi: 300, poly: sq(10.5, 61.2, 0.1) }] };
const CONTACTS = { at: 1, coverage: 'full', km: 10, contactNotice: 'Numrene er fra AIP.', sources: SRC,
  contacts: [{ zone: { name: 'PRØVEBY CTR', type: 'CTR', cls: 'D', lo: 0, hi: 762 }, inside: true, km: 0, country: 'NO', unit: PROVE },
    { zone: { name: 'UTENNUMMER TIZ', type: 'TIZ', cls: 'G', lo: 0, hi: 300 }, inside: false, km: 3.4, country: 'NO', unit: null }] };

const AS = { at: 1, credit: { label: 'Prøvekilde' }, features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...sq(10.4, 61.3, 0.2), [10.4, 61.3]]] },
  properties: { name: 'PRØVEBY CTR', type: 'CTR', typeLabel: 'Kontrollsone', class: 'D', lower: { value: 0, unit: 'FT', ref: 'GND' }, upper: { value: 2500, unit: 'FT', ref: 'MSL' } } }] };

async function open(page, hash) {
  await page.route((url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(/\/api\/airspace\/units/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(UNITS) }));
  await page.route(/\/api\/airspace\?bbox=/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(AS) }));
  await page.route(/\/api\/airspace\/contacts\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CONTACTS) }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => Store.LS.set('sites', [...Store.LS.get('sites', []).filter((s) => s.site !== 'tarntoppen'), { site: 'tarntoppen', siteName: 'Tårntoppen', lat: 61.4, lon: 10.5, ele: 610, kind: 'launch', main: true }]));
  await page.goto(hash);
}

test('tårnlista: like felt på kortene, nummer, og en sone uten nummer sier det', async ({ page }) => {
  await open(page, '/#/tarn');
  await expect(page.locator('#view h1')).toHaveText('Tårn og AFIS');
  // Én liste i alfabetisk rekkefølge: Annenby, Prøveby
  const first = page.locator('.tw-unit', { hasText: 'Prøveby' });
  await expect(first.locator('h3')).toHaveText('Prøveby tårn');
  await expect(first.locator('a.tw-call').first()).toHaveAttribute('href', 'tel:+4700000001');
  // Klubbens nummer står etter AIP-nummeret, merket
  await expect(first.locator('a.tw-extra')).toHaveAttribute('href', 'tel:+4700000009');
  await expect(first.locator('a.tw-extra')).toContainText('Oppgitt til klubben');
  await expect(page.locator('.tw-note')).toContainText('utgaven fra 2026-11-26');
  await expect(page.locator('.tw-miss')).toContainText('UTENNUMMER TIZ');
  // Søket skjuler det som ikke passer
  await page.fill('#twq', 'annenby');
  await expect(page.locator('.tw-unit:visible')).toHaveCount(1);
  await expect(page.locator('.tw-unit:visible h3')).toHaveText('Annenby AFIS');
  // Alle kortene har de samme feltene i samme rekkefølge, også enheten uten sone og flysted
  await page.fill('#twq', '');
  for (const c of await page.locator('.tw-unit').all()) await expect(c.locator('dt')).toHaveText(['Telefon', 'Luftrom']);
  await expect(page.locator('.tw-unit', { hasText: 'Annenby' }).locator('dd').nth(1)).toHaveText('Ingen sone koblet i AIP');
  // Søket finner fortsatt tårnet ved et flysted, selv om flystedene ikke står i lista
  await page.fill('#twq', 'tårntoppen');
  await expect(page.locator('.tw-unit:visible h3')).toHaveText('Prøveby tårn');
});

test('tårnlista: bytte til tabell, og valget huskes', async ({ page }) => {
  await open(page, '/#/tarn');
  await page.click('#twview button[data-v="tabell"]');
  await expect(page.locator('#twview button[data-v="tabell"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.tw-unit')).toHaveCount(0);
  const first = page.locator('.tw-table tbody tr[data-q]', { hasText: 'Prøveby' });
  await expect(first).toContainText('Prøveby tårn');
  await expect(first.locator('a.tw-call').first()).toHaveAttribute('href', 'tel:+4700000001');
  await expect(first.locator('a.tw-extra')).toContainText('Oppgitt til klubben');
  await expect(page.locator('.tw-table th')).toHaveText(['Enhet', 'Telefon', 'Luftrom']);
  await page.fill('#twq', 'annenby');
  await expect(page.locator('.tw-table tbody tr[data-q]:visible')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.tw-table tbody tr[data-q]')).toHaveCount(2);
});

test('tårnlista: kart med sonene, og søket styrer kart, kontaktark og kontaktfil', async ({ page }) => {
  await open(page, '/#/tarn');
  await page.click('#twview button[data-v="kart"]');
  // To soner: én med tårn, én uten nummer (enheten uten sone står ikke på kartet)
  await expect(page.locator('#twmap path.leaflet-interactive')).toHaveCount(2);
  await page.locator('#twmap path.leaflet-interactive').first().click({ force: true });
  await expect(page.locator('.tw-pop a.tw-call').first()).toHaveAttribute('href', 'tel:+4700000001');
  await page.fill('#twq', 'prøveby');
  await expect(page.locator('#twcount')).toHaveText('Viser 1 av 2');
  await expect(page.locator('#twmap path.leaflet-interactive')).toHaveCount(1);
  // Kontaktfilen har bare det søket viser, med AIP-utgaven i notatet og klubbens nummer merket
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#twvcf')]);
  expect(dl.suggestedFilename()).toBe('tarn-og-afis-proveby-2026-11-26.vcf');
  const vcf = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
  expect(vcf.match(/BEGIN:VCARD/g)).toHaveLength(1);
  expect(vcf).toContain('FN:Prøveby tårn');
  expect(vcf).toContain('TEL;TYPE=WORK,VOICE:+4700000001');
  expect(vcf).toContain('X-ABLabel:Oppgitt til klubben');
  expect(vcf).toContain('utgaven fra 2026-11-26');
  // Kontaktarket til utskrift følger søket og har utgaven
  await page.evaluate(() => { window.print = () => { window.__printed = true; }; });
  await page.click('#twprint');
  expect(await page.evaluate(() => window.__printed)).toBe(true);
  await expect(page.locator('#twsheet tbody tr')).toHaveCount(1);
  await expect(page.locator('#twsheet')).toContainText('utgaven fra 2026-11-26');
  await expect(page.locator('#twsheet')).toContainText('+47 00 00 00 09 (Oppgitt til klubben)');
});

test('stedssiden: «Ring før du flyr» med tårnet og en sone uten nummer', async ({ page }) => {
  await open(page, '/#/flysted/tarntoppen?fane=info');
  const card = page.locator('#sttwr .tw-site');
  await expect(card.locator('h2')).toHaveText('Ring før du flyr');
  const rows = card.locator('.tw-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('starten ligger i sonen');
  await expect(rows.nth(0).locator('a.tw-call').first()).toHaveAttribute('href', 'tel:+4700000001');
  await expect(rows.nth(0).locator('a.tw-extra')).toContainText('Oppgitt til klubben');
  await expect(rows.nth(1)).toContainText('Nummer mangler i AIP');
  await expect(card.locator('a[href="#/tarn"]')).toBeVisible();
  // Det viktigste først, og et kart med grensene: navn, klasse og høyder på sonen, trykk gir nummeret
  await expect(card.locator('.tw-lead')).toContainText('Starten ligger i PRØVEBY CTR');
  await expect(card.locator('.tw-lead')).toContainText('Ring Prøveby tårn før start');
  const label = card.locator('#sttwmap .tw-zlabel');
  await expect(label).toContainText('PRØVEBY CTR');
  await expect(label).toContainText('klasse D · bakken–760 m');
  await card.locator('#sttwmap path.leaflet-interactive').first().click({ force: true });
  await expect(card.locator('#sttwmap .tw-pop a.tw-call').first()).toHaveAttribute('href', 'tel:+4700000001');
});
