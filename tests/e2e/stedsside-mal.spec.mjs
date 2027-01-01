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

async function open(page, site, text, now, extra = {}) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(/\/api\/sitetext\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(text ? { text } : { text: null }) }));
  await page.route(/\/api\/sitewx\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(now) }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(([id, x]) => {
    Store.LS.set('sites', [...Store.LS.get('sites', []), { site: id, siteName: id, lat: 61.52, lon: 10.61, ele: 300, kind: 'launch', main: true, ...x }]);
  }, [site, extra]);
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

test('bildene i flere størrelser: småbildene og fullskjerm henter størrelsen som passer', async ({ page }) => {
  const set = (n) => [400, 800, 1600, 2400].map((w) => ({ src: `api/sitetext/img/b${n}-${w}-a.webp`, w }));
  const photos = [1, 2, 3].map((n) => ({ src: `api/sitetext/img/b${n}-800-a.webp`, big: `api/sitetext/img/b${n}-1600-a.webp`, set: set(n), caption: 'Bilde ' + n, alt: 'Bilde ' + n }));
  await page.route(/\/api\/sitetext\/img\//, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }));
  await open(page, 'bildeheia', { ...thin, photos, photosTotal: 3 }, { stations: [], cameras: [] });
  const first = page.locator('#stphotos .st-photos img').first();
  await expect(first).toHaveAttribute('srcset', /b1-400-a\.webp 400w, .*b1-2400-a\.webp 2400w/);
  await expect(first).toHaveAttribute('sizes', /100vw/);
  await page.locator('#stphotos a.st-zoom').first().click();
  await expect(page.locator('#st-lb img')).toHaveAttribute('srcset', /b1-2400-a\.webp 2400w/);
  await expect(page.locator('#st-lb img')).toHaveAttribute('sizes', '96vw');
});

// Bildene brukerne hos kilden har lagt på startstedet (src/flphotos.js): etter registerets, med kreditering, og også når
// registeret ikke har noen tekst om stedet. Oppdiktede start-id-er og bilder.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function srcPhotos(page, have) {
  await page.route(/\/api\/flsites\/photos\?ids=/, (r) => {
    const ids = new URL(r.request().url()).searchParams.get('ids').split(',');
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ photos: ids.filter((i) => have.includes(i)).map((startId) => ({ startId, w: 1600, h: 1200 })) }) });
  });
  await page.route(/\/api\/flsites\/photos\/\d+/, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route(/\/api\/sitetext\/img\//, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
}

test('bildet av startstedet fra kilden står etter registerets bilder, i to størrelser og med kreditering', async ({ page }) => {
  await srcPhotos(page, ['99031']);
  const photos = [{ src: 'api/sitetext/img/r1-800-a.webp', big: 'api/sitetext/img/r1-1600-a.webp', set: [{ src: 'api/sitetext/img/r1-800-a.webp', w: 800 }], caption: 'Fra registeret', alt: 'Fra registeret' }];
  await open(page, 'kildebildeheia', { ...thin, photos, photosTotal: 1, startIds: ['99031', '99032'] }, { stations: [], cameras: [] });
  await expect(page.locator('#stphotos h2')).toContainText('2');
  await expect(page.locator('#stphotos figcaption')).toHaveText(['Fra registeret', /^Fra brukerne hos /]);
  const img = page.locator('#stphotos .st-photos img').nth(1);
  await expect(img).toHaveAttribute('src', 'api/flsites/photos/99031.s');
  await expect(img).toHaveAttribute('srcset', 'api/flsites/photos/99031.s 480w, api/flsites/photos/99031 1600w');
  await page.locator('#stphotos a.st-zoom').nth(1).click();
  await expect(page.locator('#st-lb img')).toHaveAttribute('srcset', /99031 1600w/);
});

test('uten tekst i registeret vises bildet fra kilden likevel', async ({ page }) => {
  await srcPhotos(page, ['99041']);
  await open(page, 'bareheia', null, { stations: [], cameras: [] }, { extStartId: '99041' });
  await expect(page.locator('#stphotos .st-photos img')).toHaveCount(1);
  await expect(page.locator('#stphotos figcaption')).toHaveText(/^Fra brukerne hos /);
});

test('peker man på en landing eller parkeringen i lista, lyser merket opp på kartet', async ({ page }) => {
  const text = { ...thin, landing: { text: ['Stor myr.'], glide: null }, access: { ...thin.access, facts: [{ label: 'Parkering', text: 'Ved veien.' }] },
    points: { launches: [{ lat: 61.52, lon: 10.61, own: true, dirs: ['S'], cats: [], ok: true, q: 'p', text: null }], landings: [{ lat: 61.51, lon: 10.62, name: 'Myra', main: true }], parking: [{ lat: 61.505, lon: 10.625, name: 'P' }], route: [] } };
  await open(page, 'merkeheia', text, { stations: [], cameras: [] });
  const lit = () => page.evaluate(() => [...document.querySelectorAll('#stmap path')].filter((p) => p.getAttribute('stroke') === '#F28B3D').length);
  const land = page.locator('#ststart li.st-hot[data-l="0"]');
  await expect(land).toBeVisible();
  expect(await lit()).toBe(0);
  await land.hover();
  expect(await lit()).toBe(1);
  await page.mouse.move(5, 5);
  expect(await lit()).toBe(0);
  await page.locator('#staccess [data-p].st-hot').hover();
  expect(await lit()).toBe(1);
  await page.mouse.move(5, 5);
  await page.locator('#ststart li.st-hot[data-s="0"]').hover();
  expect(await lit()).toBe(1);
});

test('viktige meldinger i beskrivelsen fra startstedsdatabasen (stengt landing, restriksjon, nivå) står øverst og under «Før du starter»', async ({ page }) => {
  await page.route(/\/flsites\?start=/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sites: [{ startId: '9901', countryId: '', url: 'https://start.example.invalid/9901',
    descr: 'VIKTIG MELDING: grunneieren har sagt opp avtalen om landing på jordet.\n\nTAKE OFF\n\nFin start mot sør.\n\nCliff launch - PP3 is required\n\nLANDING: The landing area is currently closed!\n\nLanding: use the main field.\n\nParkering ved veien.', details: {} }] }) }));
  await open(page, 'stengtheia', { ...thin, start: { text: [], launches: [] }, startIds: ['9901'] }, { stations: [], cameras: [] });
  const imp = page.locator('#stfl .st-fl-imp li');
  await expect(imp).toHaveText(['⚠ VIKTIG MELDING: grunneieren har sagt opp avtalen om landing på jordet.', '⚠ Cliff launch - PP3 is required', '⚠ LANDING: The landing area is currently closed!']);
  await expect(page.locator('#sthaz .st-fl-warn li')).toHaveCount(3);
  await expect(page.locator('#sthazbox')).not.toHaveClass(/st-hazbox-none/);
  await expect(page.locator('#ststart')).toContainText('Landingen er ikke beskrevet ennå');
});

test('egen tekst skrevet om fra startstedsdatabasen: viktig øverst, stengt landing, datoene og fanen «Kilde» for Admin', async ({ page }) => {
  const own = { ...thin, lead: 'Klippestart over en oppdiktet dal.', hazards: [{ title: 'Viktig', text: 'Landingen på jordet er stengt.', notice: true }], hero: { area: null, chips: ['315 moh', 'PP3'], img: null },
    start: { text: ['Kort og bratt start.'], launches: [] }, landing: { text: [], glide: null, closed: true }, startIds: ['9901'], own: 'fl', created: '02.01.2010', updated: '12.06.2026' };
  await page.route(/\/api\/sitetext\/fl\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: own, startId: '9901', writtenAt: Date.UTC(2027, 0, 1), checkedAt: null, changed: false }) }));
  await page.route(/\/api\/sitetext\/fl\/source\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ startId: '9901',
    versions: [{ seenAt: Date.UTC(2027, 0, 1), srcUpdated: '2026-06-12 08:00:00', descr: 'Landingen er stengt.\nKort og bratt start.' }, { seenAt: Date.UTC(2026, 0, 1), srcUpdated: '2025-01-01', descr: 'Landing på jordet.\nKort og bratt start.' }],
    text: { ok: true, issues: [], writtenAt: Date.UTC(2027, 0, 1), versionAt: Date.UTC(2027, 0, 1), model: 'modell', checkedAt: null } }) }));
  await page.route(/\/api\/sitetext\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: null }) }));
  await open(page, 'klippestua', null, { stations: [], cameras: [] }, { extStartId: '9901' });
  await expect(page.locator('#stfl .st-fl-imp li')).toHaveText(['⚠ Landingen på jordet er stengt.']);
  await expect(page.locator('#stsub .st-chips li')).toHaveText(['315 moh', 'PP3']);
  await expect(page.locator('#ststart .st-closed')).toContainText('Landingen er stengt ifølge beskrivelsen');
  await expect(page.locator('#stmeta')).toContainText('Opprettet 02.01.2010 · Sist oppdatert 12.06.2026. Teksten er skrevet maskinelt');
  await page.locator('#stsrctab').click();
  await expect(page.locator('#st-src')).toContainText('godkjent av kontrollen mot originalen. Ikke kvalitetssjekket.');
  await expect(page.locator('#st-src .st-src-add').first()).toHaveText('+ Landingen er stengt.');
  await expect(page.locator('#st-src .st-src-del').first()).toHaveText('− Landing på jordet.');
  await expect(page.locator('#stcheck')).toHaveText('Merk som kvalitetssjekket');
});
