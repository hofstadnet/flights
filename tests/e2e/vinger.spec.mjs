// Vingeregisteret: vingene klubbpilotene flyr, pilotene på én vinge, retting av en tekst som ikke kunne kobles, og valg
// av modell fra registeret for en egen vinge under Utstyr. Oppdiktede piloter og turer.
import { test, expect } from '@playwright/test';
import { resetData, setKv } from './reset.mjs';
import { track, kml } from './fixtures.mjs';

test.beforeAll(() => resetData());

const watch = (page) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  return problems;
};
async function login(page, user) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate((u) => Store.login(u, 'Test'), user)]);
  await page.waitForFunction(() => window.Store?.me);
}
const trip = (id, pilot, date, glider, sec, km) => ({ tripId: id, pilotExtId: pilot, date, time: '12:00', durationSec: sec, distanceKm: km, takeoff: 'Prøvehammeren', startId: 9974001, cls: 'PG', starts: 1, glider });

test('vingesiden viser hvem som flyr en modell, uansett skrivemåte', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  // To oppdiktede klubber, så pilotlista på vingen kan filtreres på klubb
  const catalogue = "<table><tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=9974'>Prøveklubb Fire</a></td><td bgcolor='white'>1</td></tr>"
    + "<tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=9975'>Prøveklubb Fem</a></td><td bgcolor='white'>1</td></tr></table>";
  await page.evaluate((html) => Store.ext.page({ kind: 'clubs', countryId: '160', html }), catalogue);
  await page.evaluate((t) => Store.ext.import([{ extId: 97401, name: 'Prøvepilot Alfa', flClub: 9974 }, { extId: 97402, name: 'Prøvepilot Beta', flClub: 9975 }], t), [
    trip(9740001, 97401, '2025-05-10', 'Ozone Zeolite 2 MS', 3600, 42), trip(9740002, 97401, '2025-06-10', 'zeolite2', 5400, 61),
    trip(9740003, 97402, '2025-06-11', 'ozon zeolite 2 (rød)', 1800, 12), trip(9740004, 97402, '2025-06-12', 'Prøvevinge uten navn', 600, 0),
    trip(9740005, 97402, '2025-06-13', 'Skolevinge', 300, 0),
  ]);
  await page.evaluate(() => { location.hash = '#/vinger'; });
  const row = page.locator('#wl tr[data-href="#/vinger/ozone.zeolite-2"]');
  await expect(row).toBeVisible();
  await expect(row.locator('td[data-l="Piloter"]')).toHaveText('2');
  await expect(row.locator('td[data-l="Turer"]')).toHaveText('3');
  await expect(row.locator('td[data-l="Klasse"]')).toHaveText('EN-D');
  await page.fill('#wq', 'zeol');
  await expect(page.locator('#wl tbody tr')).toHaveCount(1);
  await row.locator('a.rowlink').click();
  await expect(page.locator('#view h1')).toContainText('Vinger › Ozone › Zeolite 2');
  await expect(page.locator('#wpilots tbody tr').first()).toContainText('Prøvepilot Alfa');
  await expect(page.locator('#wpilots tbody tr').first().locator('td[data-l="Lengste"]')).toHaveText('61 km');
  await expect(page.locator('#wpilots tbody tr').first().locator('td[data-l="Størrelse"]')).toHaveText('MS');
  // Begge skrivemåtene hos Alfa er samme vinge: sum km, lengste tur med lenke, og første og siste tur for begge
  const alfa = page.locator('#wpilots tr', { hasText: 'Prøvepilot Alfa' });
  await expect(alfa.locator('td[data-l="Km"]')).toHaveText('103');
  await expect(alfa.locator('td[data-l="Lengste"] a')).toHaveAttribute('href', '#/tur/x-9740002');
  await expect(alfa.locator('td[data-l="Første"]')).toContainText('2025');
  // Turene lenker til turen, ikke til pilotsiden, og tilbake går til vingen
  await expect(alfa.locator('td[data-l="Første"] a')).toHaveAttribute('href', '#/tur/x-9740001');
  await expect(alfa.locator('td[data-l="Siste"] a')).toHaveAttribute('href', '#/tur/x-9740002');
  const wingHash = await page.evaluate(() => location.hash);
  await alfa.locator('td[data-l="Lengste"] a').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/tur/x-9740002');
  await page.goBack();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(wingHash);
  await alfa.locator('td[data-l="Km"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(wingHash);
  await expect(alfa.locator('td[data-l="Første"]')).not.toHaveText(await alfa.locator('td[data-l="Siste"]').innerText());
  // Tallene for vingen samlet
  const kpiOf = (label) => page.locator('#view .kpi').filter({ has: page.locator('.kpi-l', { hasText: new RegExp(`^${label}$`) }) });
  await expect(kpiOf('Distanse')).toContainText('115 km');
  await expect(kpiOf('Piloter')).toContainText('2 klubber');
  await expect(kpiOf('Lengste tur').locator('a[href="#/tur/x-9740002"]')).toHaveText('61 km');
  await expect(kpiOf('Lengste tur').locator('a[href="#/klubbpiloter/fl-97401"]')).toHaveCount(1);
  // Turer og timer per år for vingen (alle turene er fra 2025)
  await expect(page.locator('.wyears h2')).toHaveText(['Turer per år', 'Timer per år']);
  await expect(page.locator('.wyears svg').first()).toBeVisible();
  // Sortering på pilot og klubb, og filter på klubb
  await page.locator('#wpilots [data-ws="name"]').click();
  await expect(page.locator('#wpilots tbody tr').first()).toContainText('Prøvepilot Alfa');
  await page.locator('#wpilots [data-ws="name"]').click();
  await expect(page.locator('#wpilots tbody tr').first()).toContainText('Prøvepilot Beta');
  await page.locator('#wclub').selectOption('9974');
  await expect(page.locator('#wpilots tbody tr')).toHaveCount(1);
  await expect(page.locator('#wpilots tbody tr').first()).toContainText('Prøvepilot Alfa');
  await expect(page.locator('#wpilots tbody tr').first().locator('td[data-l="Klubb"] a')).toHaveAttribute('href', '#/klubb?klubb=9974');

  // Pilotsiden: begge skrivemåtene er én rad, med første og siste tur som lenker
  await page.evaluate(() => { location.hash = '#/klubbpiloter/fl-97401'; });
  const pw = page.locator('#pwings tbody tr');
  await expect(pw).toHaveCount(1);
  await expect(page.locator('#pwings thead th')).toHaveText([/^Vinge/, /^Turer/, /^Timer/, /^Første/, /^Siste/]);
  await expect(pw.first().locator('a[href="#/tur/x-9740001"]')).toHaveCount(1);
  await expect(pw.first().locator('a[href="#/tur/x-9740002"]')).toHaveCount(1);

  // Eieren kobler teksten som ikke fantes i registeret
  await page.evaluate(() => { location.hash = '#/vinger'; });
  await page.locator('[data-fold="wunk"] summary').click();
  const unk = page.locator('[data-fold="wunk"] tr', { hasText: 'prøvevinge uten navn' });
  await expect(unk).toBeVisible();
  // «Skolevinge» sier ikke hvilken vinge det er: den står i linja over tabellen, ikke som mangler i registeret
  await expect(page.locator('[data-fold="wunk"] tr', { hasText: 'skolevinge' })).toHaveCount(0);
  await expect(page.locator('[data-fold="wunk"]')).toContainText('«skolevinge»');
  await expect.poll(() => page.locator('#wmodels option').count()).toBeGreaterThan(900);
  await unk.locator('input').fill('Gin Bolero 6');
  await unk.locator('input').dispatchEvent('change');
  await expect(page.locator('#toast')).toContainText('Koblet');
  await page.reload();
  await expect(page.locator('#wl tr[data-href="#/vinger/gin.bolero-6"]')).toBeVisible();
  expect(problems).toEqual([]);
});

test('en egen vinge velges fra registeret, og vinger med kjent navn kobles av seg selv', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  await page.evaluate(async () => {
    await Store.saveWings([...Store.wings(), { id: 'w-prove1', name: 'Advance Iota 2', category: 'PG', cls: '', aliases: [], active: true, ownership: 'egen' }]);
    // To oppdiktede turer med vingen: første og siste tur står under Utstyr med lenke
    for (const [id, date] of [['vinge-forste', '2024-04-02'], ['vinge-siste', '2025-08-09']]) {
      await Store.putFlight({ id, date, start: new Date(`${date}T12:00:00`).getTime(), category: 'PG', duration: 1200, starts: 1, wingId: 'w-prove1', visibility: 'privat', createdAt: 1 });
    }
  });
  await page.evaluate(() => { location.hash = '#/utstyr'; });
  const iota = page.locator('#view tr', { hasText: 'Advance Iota 2' });
  await expect(iota.locator('a[href="#/vinger/advance.iota-2"]')).toBeVisible();
  await expect(iota.locator('a[href="#/tur/vinge-forste"]')).toHaveCount(1);
  await expect(iota.locator('a[href="#/tur/vinge-siste"]')).toHaveCount(1);
  await page.click('#add');
  await expect.poll(() => page.locator('#wmodels option').count()).toBeGreaterThan(900);
  await page.fill('input[name="wmodel"]', 'Nova Flux');
  await page.locator('input[name="wmodel"]').dispatchEvent('change');
  await expect(page.locator('input[name="wname"]')).toHaveValue('Nova Flux');
  await expect(page.locator('input[name="cls"]')).toHaveValue('EN-B');
  await page.click('#wf button[value="ok"]');
  await expect.poll(() => page.evaluate(() => Store.wings().find((w) => w.name === 'Nova Flux')?.model)).toBe('nova.flux');
  expect(problems).toEqual([]);
});

test('vingen kan åpnes der den står: turlista og vingene på pilotsiden og turen', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  await page.evaluate((t) => Store.ext.import([{ extId: 97411, name: 'Prøvepilot Gamma' }], t), [
    trip(9741001, 97411, '2025-07-01', 'Ozone Zeolite 2 MS', 3600, 30), trip(9741002, 97411, '2025-07-02', 'Ukjent prøveduk', 600, 0)]);
  await page.evaluate(() => { location.hash = '#/klubbpiloter/fl-97411'; });
  const known = page.locator('#ptrips a.inlink', { hasText: 'Ozone Zeolite 2 MS' });
  await expect(known).toHaveAttribute('href', /^#\/vinger\/[a-z0-9.-]+\?pilot=fl-97411$/);
  await expect(page.locator('#pwings a.inlink', { hasText: 'Ozone Zeolite 2 MS' })).toHaveCount(1);
  // En tekst som ikke finnes i registeret, står uten lenke
  await expect(page.locator('#ptrips a.inlink', { hasText: 'Ukjent prøveduk' })).toHaveCount(0);
  await known.click();
  await expect(page.locator('#view h1')).toContainText('Zeolite');
  // Turen fra kilden
  await page.evaluate(() => { location.hash = '#/tur/x-9741001'; });
  await expect(page.locator('#xwing a')).toHaveAttribute('href', /^#\/vinger\//);
  expect(problems).toEqual([]);
});

test('modellsiden viser vingen i 3D i pilotens farger, og fargevalgene kan byttes', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  await page.evaluate((t) => Store.ext.import([{ extId: 97421, name: 'Prøvepilot Delta' }], t), [trip(9742001, 97421, '2025-08-01', 'Ozone Zeolite 2 ML', 3600, 30)]);
  await page.evaluate(() => Store.setWingColor('fl-97421', 'ozone.zeolite-2', 'HIK-H'));
  await page.evaluate(() => { location.hash = '#/klubbpiloter/fl-97421'; });
  await page.locator('#pwings a.inlink', { hasText: 'Ozone Zeolite 2 ML' }).click();
  await expect(page.locator('#wprev')).toBeVisible();
  await expect(page.locator('#wprev canvas')).toHaveCount(1);
  await expect(page.locator('#wprev-who')).toContainText('Prøvepilot Delta');
  await expect(page.locator('#wprev-who')).toContainText('ML');
  const pressed = page.locator('#wprev-cols button[aria-pressed="true"]');
  await expect(pressed).toHaveText('HIK-H');
  await page.locator('#wprev-cols button', { hasText: 'WRK-W' }).click();
  await expect(pressed).toHaveText('WRK-W');
  // Uten pilot: produsentens standard
  await page.evaluate(() => { location.hash = '#/vinger/ozone.zeolite-2'; });
  await expect(page.locator('#wprev-cols button[aria-pressed="true"]')).toHaveText('HRK-W');
  await expect(page.locator('#wprev canvas')).toHaveCount(1);
  expect(problems).toEqual([]);
});

test('eieren ser nytt utstyr på markedet og kan skjule et funn', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  // Etter innloggingen, så Workeren har laget tabellene
  setKv('market:watch', { runs: { at: '2026-12-28T06:00:00.000Z', lists: '2026-12-21', makers: '2026-12-21' }, items: {
    'list:glider:oppdiktet alfa 3': { kind: 'glider', maker: 'Oppdiktet AS', model: 'Oppdiktet Alfa 3', via: 'list', test: 'TEST-1', date: '2026-12-10', state: 'new', first: '2026-12-28', seen: '2026-12-28' },
    'maker:ozone:harness:provesele': { kind: 'harness', maker: 'Ozone', model: 'Prøvesele', via: 'maker', url: 'https://example.invalid/sele', state: 'new', first: '2026-12-28', seen: '2026-12-28' },
    'maker:ozone:glider:zeolite-2': { kind: 'glider', maker: 'Ozone', model: 'Zeolite 2', via: 'maker', state: 'known', id: 'ozone.zeolite-2', first: '2026-12-21', seen: '2026-12-28' },
  } });
  await page.evaluate((t) => Store.ext.import([{ extId: 97431, name: 'Prøvepilot Eta' }], t), [trip(9743001, 97431, '2025-08-02', 'Ozone Zeolite 2 MS', 3600, 20)]);
  await page.evaluate(() => { location.hash = '#/vinger'; });
  const card = page.locator('[data-fold="wmarket"]');
  await expect(card.locator(':scope > summary')).toContainText('2 nye funn');
  await card.locator(':scope > summary').click();
  await expect(card.locator('tbody tr').first()).toContainText('Oppdiktet Alfa 3');
  await expect(card).toContainText('Testlista');
  await expect(card).not.toContainText('Zeolite 2', { useInnerText: true });
  await card.locator('tr', { hasText: 'Prøvesele' }).locator('[data-mseen]').click();
  await expect(card.locator(':scope > summary')).toContainText('1 nytt funn');
  await expect(card.locator('details summary', { hasText: 'Skjulte (1)' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('figuren i 3D kan velges for klubbpiloten og for seg selv', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  await page.evaluate((t) => Store.ext.import([{ extId: 97431, name: 'Prøvepilot Echo' }], t), [trip(9743001, 97431, '2025-08-02', 'Ozone Zeolite 2 ML', 3600, 30)]);
  await page.evaluate(() => { location.hash = '#/vinger/ozone.zeolite-2'; });
  const sel = page.locator('#wpilots [data-f3="fl-97431"] select');
  await expect(sel).toHaveValue('');
  await sel.selectOption('f');
  await expect(page.locator('.toast').last()).toContainText('Figuren er lagret');
  await expect.poll(() => page.evaluate(() => Store.wingFigures())).toEqual({ 'fl-97431': 'f' });
  const shape = await page.evaluate(() => Store.wingShapes([{ text: 'Ozone Zeolite 2 ML', pilot: 'fl-97431' }]).then((x) => x[0]));
  expect(shape.figure).toBe('f');
  // Uten valg: forslag ut fra fornavnet, «Nøytral» med vilje går foran
  expect(await page.evaluate(() => Store.wingShapes([{ text: 'Ozone Zeolite 2 ML', pilot: 'fl-1', name: 'Ola Prøve' }]).then((x) => x[0].figure))).toBe('m');
  await sel.selectOption('n');
  await expect.poll(() => page.evaluate(() => Store.wingShapes([{ text: 'Ozone Zeolite 2 ML', pilot: 'fl-97431', name: 'Kari Prøve' }]).then((x) => x[0].figure))).toBe('');
  // Egen figur under Utstyr
  await page.evaluate(() => { location.hash = '#/utstyr'; });
  await page.locator('#fig3d').selectOption('m');
  await expect.poll(() => page.evaluate(() => Store.LS.get('prefs', {}).figure3d)).toBe('m');
  expect(problems).toEqual([]);
});

test('rekordene per vinge: høyest og raskest fra sporene, og bytte mellom alle, én klubb og mine vinger', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  const catalogue = "<table><tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=9976'>Prøveklubb Seks</a></td><td bgcolor='white'>1</td></tr>"
    + "<tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=9977'>Prøveklubb Sju</a></td><td bgcolor='white'>1</td></tr></table>";
  await page.evaluate((html) => Store.ext.page({ kind: 'clubs', countryId: '160', html }), catalogue);
  const t = (id, pilot, glider, sec, km) => ({ ...trip(id, pilot, '2025-07-01', glider, sec, km), hasTrack: true });
  await page.evaluate(async ({ trips, k }) => {
    await Store.ext.import([{ extId: 97601, name: 'Prøvepilot Gamma', flClub: 9976 }, { extId: 97602, name: 'Prøvepilot Delta', flClub: 9977 }], trips);
    for (const x of trips) await Store.ext.putTrack(String(x.tripId), k);
    const ga = [...Array(8).fill([36, 120, 1.1]), ...Array(4).fill([46, 90, 1.6])];
    const s = (maxAlt, xc, dur, more = {}) => ({ dur, maxAlt, speed: 15, climb: 4, nTh: 6, xc: { km: xc }, ga, ...more });
    // Høy versjon, så analysen av det oppdiktede sporet ikke skriver over tallene
    await Store.ext.putStats(99, [
      { id: '9760001', s: s(2100, 50, 5400) }, // Gamma: 33,3 km/t
      { id: '9760002', s: s(9900, 20, 3600) }, // feil i sporet: høyden teller ikke
      { id: '9760003', s: s(2600, 30, 3600) }, // Delta: høyest, 30 km/t
      { id: '9760004', s: s(1500, 80, 3600, { speed: 45 }) }, // bil eller fly: hverken høyde eller fart
      ...['9760005', '9760006', '9760007'].map((id, i) => ({ id, s: s(1200 + i * 50, 12 + i, 2400 + i * 300) })),
    ]);
  }, { trips: [t(9760001, 97601, 'Gin Bonanza 3', 5400, 50), t(9760002, 97601, 'Gin Bonanza 3', 3600, 20), t(9760003, 97602, 'Gin Bonanza 3', 3600, 30), t(9760004, 97602, 'Gin Bonanza 3', 3600, 80),
    { ...t(9760005, 97601, 'Gin Bonanza 3', 2400, 12), date: '2025-07-02' }, { ...t(9760006, 97601, 'Gin Bonanza 3', 2700, 13), date: '2025-07-03' },
    { ...t(9760007, 97601, 'Gin Bonanza 3', 3000, 14), date: '2025-07-04' }],
    k: kml(track({ minutes: 5, seed: 7 })) });
  await page.evaluate(() => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), wingList: { scope: '' } }); location.hash = '#/vinger'; });
  const row = page.locator('#wl tr[data-href="#/vinger/gin.bonanza-3"]');
  await expect(row.locator('td[data-l="Høyest"]')).toHaveText(/^2\s?600 moh$/);
  await expect(row.locator('td[data-l="Høyest"] a')).toHaveAttribute('href', '#/tur/x-9760003');
  await expect(row.locator('td[data-l="Raskest"] a')).toHaveAttribute('href', '#/tur/x-9760001');
  // Rekordflisene har vingen og piloten
  const rec = (label) => page.locator('#wrec .rec').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) });
  await expect(rec('Høyest')).toContainText('Prøvepilot Delta');
  await expect(rec('Raskest snitt')).toContainText('Prøvepilot Gamma');
  // Sortering på Høyest
  await page.locator('#wl [data-wls="alt"]').click();
  await expect(page.locator('#wl thead [aria-sort]')).toContainText('Høyest');
  // Bare klubben til Gamma: høyest blir Gammas tur
  await page.locator('#wscope').selectOption('9976');
  await expect(page.locator('#wl tr[data-href="#/vinger/gin.bonanza-3"]').locator('td[data-l="Høyest"] a')).toHaveAttribute('href', '#/tur/x-9760001');
  await expect(page.locator('#wl tr[data-href="#/vinger/gin.bonanza-3"]').locator('td[data-l="Piloter"]')).toHaveText('1');
  // Pilotlista på vingen har høyest og raskest
  await page.locator('#wl tr[data-href="#/vinger/gin.bonanza-3"]').locator('a.rowlink').click();
  await expect(page.locator('#wpilots tr', { hasText: 'Prøvepilot Delta' }).locator('td[data-l="Høyest"] a')).toHaveAttribute('href', '#/tur/x-9760003');
  // Fart gjennom lufta (anslag) fra glidene i sporene: seks brukbare spor med tolv glid hver
  const speed = page.locator('#view .wspeed');
  await expect(speed).toContainText('anslag');
  await expect(speed).toContainText('ca. 36 km/t');
  await expect(speed).toContainText('6 turer');
  await expect(speed.locator('svg.bars')).toBeVisible();
  // Mine vinger: tomt uten egne turer, men siden virker
  await page.evaluate(() => { location.hash = '#/vinger'; });
  await page.locator('#wscope').selectOption('mine');
  await expect(page.locator('#view h3.wrec-h')).toContainText('dine egne turer');
  await page.locator('#wscope').selectOption('');
  await expect(page.locator('#view h3.wrec-h')).toContainText('alle klubbpilotene');
  expect(problems).toEqual([]);
});

test('vingene sorteres på produsent, modell og klasse, med statistikk per produsent og land, og første og siste tur lenker til turen', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  const t = (id, pilot, date, glider, countryId) => ({ ...trip(id, pilot, date, glider, 3600, 20), countryId });
  await page.evaluate((trips) => Store.ext.import([{ extId: 97701, name: 'Prøvepilot Iota' }, { extId: 97702, name: 'Prøvepilot Kappa' }], trips), [
    t(9770001, 97701, '2024-03-01', 'Nova Mentor 7', '160'), t(9770002, 97701, '2025-04-01', 'Nova Mentor 7', '204'), t(9770003, 97702, '2025-05-01', 'Nova Mentor 7', '204'),
    t(9770004, 97702, '2025-06-01', 'Advance Sigma 11', '160'), t(9770005, 97701, '2025-07-01', 'Advance Alpha 7', '160')]);
  await page.evaluate(() => { Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), wingList: { scope: '', kind: 'PG' } }); location.hash = '#/vinger'; });
  const mentor = page.locator('#wl tr[data-href="#/vinger/nova.mentor-7"]');
  await expect(mentor.locator('td[data-l="Produsent"]')).toHaveText('Nova');
  await expect(mentor.locator('td[data-l="Modell"]')).toHaveText('Mentor 7');
  await expect(mentor.locator('td[data-l="Mest i"]')).toHaveText('Sveits');
  await expect(mentor.locator('td[data-l="Første"] a')).toHaveAttribute('href', '#/tur/x-9770001');
  await expect(mentor.locator('td[data-l="Siste"] a')).toHaveAttribute('href', '#/tur/x-9770003');
  // Sortering på produsent (stigende først) og modell
  await page.locator('#wl [data-wls="brand"]').click();
  await expect(page.locator('#wl thead [aria-sort]')).toContainText('Produsent');
  await expect(page.locator('#wl tbody tr td[data-l="Produsent"]').first()).toHaveText('Advance');
  await page.locator('#wl [data-wls="model"]').click();
  await expect(page.locator('#wl tbody tr td[data-l="Modell"]').first()).toHaveText('Alpha 7');
  await page.locator('#wl [data-wls="cls"]').click();
  await expect(page.locator('#wl thead [aria-sort]')).toContainText('Klasse');
  // Statistikk per produsent (de andre testene i fila har andre produsenter)
  const nova = page.locator('#wstat tr', { hasText: 'Nova' });
  await expect(nova.locator('td[data-l="Turer"]')).toHaveText('3');
  await expect(nova.locator('td[data-l="Andel"]')).toHaveText(/\d %$/);
  await expect(nova.locator('td[data-l="Andel"] meter')).toHaveCount(1);
  await expect(nova.locator('td[data-l="Mest flydd"] a')).toHaveAttribute('href', '#/vinger/nova.mentor-7');
  // Advance: Sigma 11 og Alpha 7 fra klubbpilotene, og den egne Iota 2 fra testen over (egne turer telles med)
  await expect(page.locator('#wstat tr', { hasText: 'Advance' }).locator('td[data-l="Vinger"]')).toHaveText('3');
  // Per land
  await page.locator('#wstatby button[data-v="land"]').click();
  await expect(page.locator('#wstatby button[data-v="land"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#wstat tr', { hasText: 'Norge' }).locator('td[data-l="Turer"]')).toHaveText('3');
  await expect(page.locator('#wstat tr', { hasText: 'Sveits' }).locator('td[data-l="Mest flydd"]')).toContainText('Nova Mentor 7');
  await page.locator('#wstatby button[data-v="cls"]').click();
  await expect(page.locator('#wstat thead')).toContainText('Klasse');
  // Gren-kolonnen bare når alle grenene vises
  await expect(page.locator('#wl thead')).not.toContainText('Gren');
  await page.locator('#wk').selectOption('alle');
  await expect(page.locator('#wl thead')).toContainText('Gren');
  // Siden for én vinge: landene, og første og siste tur med lenke til turen og piloten
  await mentor.locator('a.rowlink').click();
  const lands = page.locator('#view .wlands');
  await expect(lands).toContainText('mest i Sveits');
  await expect(lands.locator('tr', { hasText: 'Sveits' }).locator('td[data-l="Piloter"]')).toHaveText('2');
  const kpiOf = (label) => page.locator('#view .kpi').filter({ has: page.locator('.kpi-l', { hasText: new RegExp(`^${label}$`) }) });
  await expect(kpiOf('Første tur').locator('a[href="#/tur/x-9770001"]')).toHaveCount(1);
  await expect(kpiOf('Første tur').locator('a[href="#/klubbpiloter/fl-97701"]')).toHaveCount(1);
  await expect(kpiOf('Siste tur').locator('a[href="#/tur/x-9770003"]')).toHaveCount(1);
  await expect(kpiOf('Turer').locator('a[href="#/tur/x-9770001"]')).toHaveCount(1);
  expect(problems).toEqual([]);
});

test('egne turer med vingen står i pilotlista på modellsiden, også uten klubbpilot hos kilden', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  await page.evaluate(async () => {
    await Store.saveWings([...Store.wings(), { id: 'w-prove-bantam', name: 'Nova Bantam', model: 'nova.bantam', modelSet: true, category: 'PG', cls: '', aliases: [], active: true, ownership: 'egen' }]);
    for (const [id, date, duration] of [['bantam-forste', '2024-04-02', 600], ['bantam-siste', '2025-08-09', 900]]) {
      await Store.putFlight({ id, date, start: new Date(`${date}T12:00:00`).getTime(), category: 'PG', duration, starts: 1, wingId: 'w-prove-bantam', visibility: 'privat', createdAt: 1 });
    }
  });
  await page.evaluate(() => { location.hash = '#/vinger/nova.bantam?vinge=w-prove-bantam'; });
  const me = page.locator('#wpilots tr', { has: page.locator('.badge', { hasText: 'deg' }) });
  await expect(me).toHaveCount(1);
  await expect(me.locator('a.rowlink')).toHaveAttribute('href', '#/turer/vinge/w-prove-bantam');
  await expect(me.locator('td[data-l="Turer"]')).toHaveText('2');
  await expect(me.locator('td[data-l="Første"] a')).toHaveAttribute('href', '#/tur/bantam-forste');
  await expect(me.locator('td[data-l="Siste"] a')).toHaveAttribute('href', '#/tur/bantam-siste');
  // Tallene øverst tar med de egne turene
  await expect(page.locator('#view .kpis .kpi', { has: page.locator('.kpi-l', { hasText: /^Turer$/ }) }).locator('.kpi-v')).toHaveText('2');
  expect(problems).toEqual([]);
});

test('modellsiden viser lineplan og dokumenter hos produsenten, og spenn og linelengde per størrelse', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  await page.evaluate(() => { location.hash = '#/vinger/nova.factor'; });
  const docs = page.locator('#wdocs');
  await expect(docs).toContainText('Lineplan og dokumenter');
  await expect(docs.locator('li').first()).toContainText('Lineplan');
  const lines = docs.locator('li').first().locator('a');
  await expect(lines.first()).toHaveAttribute('href', /^https:\/\/www\.nova\.eu\//);
  await expect(lines.first()).toHaveAttribute('target', '_blank');
  await expect(docs).toContainText('Håndbok');
  await expect(docs).toContainText('Testrapport');
  await expect(page.locator('#wfacts th', { hasText: 'Linelengde' })).toBeVisible();
  await expect(page.locator('#wfacts td[data-l="Projisert spenn"]').first()).toContainText('9,04 m');
  // Uten egne lenker: produsentens nedlastingsside
  await page.evaluate(() => { location.hash = '#/vinger/ozone.rush-4'; });
  await expect(page.locator('#wdocs')).toContainText('Nedlastinger hos Ozone');
  await expect(page.locator('#wdocs a')).toHaveAttribute('href', /^https:\/\/media\.flyozone\.com\//);
  expect(problems).toEqual([]);
});

test('egne turer telles med på modellen i oversikten over vingene', async ({ page }) => {
  const problems = watch(page);
  await login(page, 'eier');
  await page.evaluate(async () => {
    await Store.saveWings([...Store.wings(), { id: 'w-prove-ibex', name: 'Nova Ibex 2', model: 'nova.ibex-2', modelSet: true, category: 'PG', cls: '', aliases: [], active: true, ownership: 'egen' }]);
    for (const [id, date] of [['ibex-en', '2024-05-02'], ['ibex-to', '2024-06-09'], ['ibex-tre', '2024-07-09']]) {
      await Store.putFlight({ id, date, start: new Date(`${date}T12:00:00`).getTime(), category: 'PG', duration: 1200, starts: 1, wingId: 'w-prove-ibex', visibility: 'privat', createdAt: 1 });
    }
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), wingList: { scope: '', kind: 'alle' } });
    location.hash = '#/vinger';
  });
  // Modellen bare du flyr, står i lista med én pilot og turene dine, og første tur lenker til din tur
  const row = page.locator('#wl tr[data-href="#/vinger/nova.ibex-2"]');
  await expect(row.locator('td[data-l="Piloter"]')).toHaveText('1');
  await expect(row.locator('td[data-l="Turer"]')).toHaveText('3');
  await expect(row.locator('td[data-l="Første"] a')).toHaveAttribute('href', '#/tur/ibex-en');
  // Og modellsiden viser de samme tallene
  await row.locator('a.rowlink').click();
  await expect(page.locator('#view .kpis .kpi', { has: page.locator('.kpi-l', { hasText: /^Piloter$/ }) }).locator('.kpi-v')).toHaveText('1');
  expect(problems).toEqual([]);
});
