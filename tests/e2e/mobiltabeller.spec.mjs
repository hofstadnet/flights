// Tabeller som rader på to linjer på smal skjerm (.rows): ingen sidelengs rulling, sortering og trykk på hele raden.
// Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { DATE, scenario, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

const PHONE = { width: 390, height: 844 }, WIDE = { width: 1280, height: 800 };
const LONG = 'Prøvefjellet nordvest øvre startplate';
let page, problems = [];
const hash = () => page.evaluate(() => location.hash);
const go = async (h, sel) => {
  await page.evaluate((x) => { location.hash = x; }, h);
  await expect(page.locator(sel).first()).toBeVisible();
};
// Tabellen, kortet rundt den og siden får plass i bredden, og alt innhold i radene er innenfor skjermen
async function fits(sel) {
  const bad = await page.evaluate((s) => {
    const t = document.querySelector(s), out = [];
    for (let e = t; e && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1) out.push(`${e.tagName}.${e.className}: ${e.scrollWidth} > ${e.clientWidth}`);
    if (document.documentElement.scrollWidth > innerWidth) out.push('siden');
    for (const c of t.querySelectorAll('td, .sorthead')) { const b = c.getBoundingClientRect(); if (b.width && (b.left < -1 || b.right > innerWidth + 1)) out.push(c.textContent.trim().slice(0, 40)); }
    return out;
  }, sel);
  expect(bad, `${sel} går utenfor`).toEqual([]);
}
// Alt som kan trykkes på i tabellen, er minst 24 px. Lenken som dekker raden, måles som raden.
async function targets(sel) {
  const small = await page.evaluate((s) => [...document.querySelectorAll(`${s} :is(button, .cbx, a[target], tbody tr:has(> td[data-go]))`)].filter((e) => e.getClientRects().length)
    .map((e) => [e.textContent.trim().slice(0, 30), e.getBoundingClientRect()]).filter(([, b]) => b.width < 24 || b.height < 24).map(([t, b]) => `${t}: ${b.width}×${b.height}`), sel);
  expect(small, `små trykkflater i ${sel}`).toEqual([]);
}
// Et trykk der cella er. Lenken som dekker raden, ligger over, så Playwright skal ikke kreve at selve cella blir truffet.
const tapRow = (cell, position) => cell.click({ force: true, position });

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('lite3d', '1'));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  // Testfilene deler database. Egne turer fra de andre filene ville stått i lista, og en kopi kan ikke lagres på nytt.
  await page.evaluate(async () => { for (const f of await Store.allFlights()) if (f.own !== false) await Store.deleteFlight(f.id); });
  const S = scenario();
  // Noen piloter med spor samme dag som din egen tur, og en pilot med mange turer og lange navn
  const flights = S.flights.slice(0, 4), tracks = flights.map((f) => [f.tripId, S.tracks[f.tripId]]);
  const trips = Array.from({ length: 12 }, (_, i) => ({ tripId: 9810001 + i, pilotExtId: 98101, date: `2025-05-${10 + i}`, time: '12:30', durationSec: 600 + i * 900, distanceKm: i * 7.3,
    takeoff: i % 2 ? LONG : 'Prøveheia', startId: 9981001 + (i % 2), cls: i % 3 ? 'PG' : 'SPG', glider: 'Prøvevinge Ekstra Lang 3 XS', starts: 1 + (i % 3), hasTrack: i % 2 === 0 }));
  await page.evaluate(async (x) => {
    await Store.ext.import([...x.pilots, { extId: 98101, name: 'Prøvepilot Langnavnesen-Testmyren' }, { extId: 98102, name: 'Prøvepilot Kort' }],
      [...x.flights, ...x.trips, { tripId: 9820001, pilotExtId: 98102, date: '2024-04-01', time: '10:00', durationSec: 300, distanceKm: 1, takeoff: 'Prøveheia', cls: 'PG', starts: 1 }]);
    for (const [id, k] of x.tracks) await Store.ext.putTrack(id, k);
    Store.LS.set('sites', [{ site: 'proveheia', siteName: 'Prøveheia', lat: 61.2, lon: 10.4, ele: 900, source: 'eget', custom: true }, { site: 'provefjellet', siteName: x.LONG, lat: 61.4, lon: 10.8, ele: 1240, source: 'Kartdata', custom: true }]);
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubStats: {}, extClub: '', flightSort: undefined, flightGroup: 'tur' });
    for (let i = 0; i < 24; i++) {
      await Store.putFlight({ id: 'mobtab-' + i, date: `202${4 + (i % 2)}-0${1 + (i % 6)}-${10 + i % 18}`, start: null, category: ['PG', 'SPG', 'TANDEM'][i % 3], duration: 600 + i * 600, starts: 1 + (i % 2),
        siteId: i % 2 ? 'provefjellet' : 'proveheia', launchName: i % 2 ? x.LONG : 'Prøveheia', landingName: 'Prøvelanding', gliderInFile: i % 2 ? 'Prøvevinge Ekstra Lang 3 XS' : 'Prøvevinge',
        stats: i % 4 ? { score: { km: 5 + i * 3.1, points: 5 + i * 4, type: 'fri' }, maxAlt: 1200 + i * 40 } : null, visibility: 'privat', createdAt: 1 });
    }
    // Samme dag og startsted som den ene turen til piloten over, så «samtidig» har noe å vise
    await Store.putFlight({ id: 'mobtab-samtidig', date: '2025-05-12', start: new Date('2025-05-12T12:40:00').getTime(), category: 'PG', duration: 1500, starts: 1, siteId: 'proveheia', launchName: 'Prøveheia',
      landingName: 'Prøvelanding', extRef: { startId: '9981001', tripId: '9899999' }, visibility: 'privat', createdAt: 1 });
  }, { pilots: S.pilots, flights, tracks, trips, LONG });
  await page.setViewportSize(WIDE);
  await page.reload();
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => { location.hash = '#/logg'; });
  await page.setInputFiles('#files', { name: DATE + '-test.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(S.mine)) });
  await page.locator('#saveAll').click();
  await expect(page.locator('#toast')).toContainText(/lagret|importert/i);
});
test.beforeEach(async () => { problems = []; await page.setViewportSize(PHONE); });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('turlista: to linjer per rad, hele raden åpner turen, og sortering med knappene over lista', async () => {
  await go('#/turer', '#list tr[data-href]');
  await fits('#list .rows');
  await targets('#list .rows');
  // En tur viser at andre var i lufta samtidig, når det er regnet ut
  await expect(page.locator('#list td[data-u="samtidig"] .badge').first()).toBeVisible();
  await fits('#list .rows');
  const pos = (row) => row.evaluate((tr) => {
    const y = (s) => { const b = tr.querySelector(s).getBoundingClientRect(); return b.top + b.height / 2; };
    return { site: y('[data-m="a"]'), time: y('[data-m="b"]'), date: y('.rowlink'), dateH: tr.querySelector('.rowlink').getBoundingClientRect().height, badge: y('.badge') };
  });
  const row = page.locator('#list tr[data-href="#/tur/mobtab-22"]');
  const p = await pos(row);
  expect(Math.abs(p.site - p.time), 'flysted og tid på samme linje').toBeLessThan(4);
  expect(p.date, 'datoen på linja under').toBeGreaterThan(p.site + 8);
  expect(Math.abs(p.badge - p.date)).toBeLessThan(6);
  expect(p.dateH, 'datoen brekker ikke').toBeLessThan(24);
  // Sortering
  const dur = page.locator('#list [data-sk="dur"]');
  await dur.click();
  await expect(page.locator('#list th[aria-sort="descending"]')).toContainText('Tid');
  await expect(page.locator('#list tr[data-href]').first()).toHaveAttribute('data-href', '#/tur/mobtab-23');
  await expect(dur).toBeFocused();
  await dur.press('Enter');
  await expect(page.locator('#list th[aria-sort="ascending"]')).toContainText('Tid');
  await expect(page.locator('#list tr[data-href]').first()).toHaveAttribute('data-href', '#/tur/mobtab-0');
  await fits('#list .rows');
  // Et trykk på flystedet i raden åpner turen, ikke flystedet
  await tapRow(row.locator('td[data-m="a"]'), { x: 20, y: 10 });
  await expect.poll(hash).toBe('#/tur/mobtab-22');
  // Bred skjerm: en vanlig tabell med alle kolonnene (på smalere PC skjules Starter og Kilde, se testen under)
  await page.setViewportSize({ width: 1600, height: 900 });
  await go('#/turer', '#list tr[data-href]');
  expect(await page.locator('#list .rows').evaluate((t) => [t, t.tHead, t.rows[1], t.rows[1].cells[0]].map((e) => getComputedStyle(e).display))).toEqual(['table', 'table-header-group', 'table-row', 'table-cell']);
  await expect(page.locator('#list th:visible')).toHaveCount(11);
  // Kolonner som er skjult på mobil, vises når lista er sortert på dem
  await page.locator('#list [data-sk="alt"]').click();
  await page.setViewportSize(PHONE);
  await expect(page.locator('#list [data-sk="alt"]')).toBeVisible();
  await expect(page.locator('#list td[data-l="Maks"]').first()).toBeVisible();
  await expect(page.locator('#list [data-sk="starts"]')).toBeHidden();
  await fits('#list .rows');
  await page.locator('#list [data-sk="date"]').click();
});

// Nettbrett: datoen brytes ikke, synligheten er bare ikonet (teksten er der for skjermlesere), Starter og Kilde er
// skjult på det smaleste, og alle kolonnene får plass uten å bli klippet bort til høyre.
test('turlista på nettbrett: datoen på én linje, og alle kolonnene får plass', async () => {
  for (const size of [{ width: 1180, height: 820 }, { width: 820, height: 1180 }, { width: 1366, height: 1024 }, WIDE, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    await go('#/turer', '#list tr[data-href]');
    const m = await page.locator('#list tr[data-href="#/tur/mobtab-samtidig"]').evaluate((tr) => {
      const line = parseFloat(getComputedStyle(tr.querySelector('.fdate .nowrap')).lineHeight);
      // Antall linjer teksten i et element bruker
      const lines = (e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size; };
      return { line, date: lines(tr.querySelector('.fdate .nowrap')), cell: lines(tr.querySelector('.fdate .rowlink')), card: tr.closest('.card').clientWidth, row: tr.getBoundingClientRect().height, visText: tr.querySelector('.vis-t').getBoundingClientRect().width, visLabel: tr.querySelector('.badge.vis').textContent };
    });
    const at = `${size.width}×${size.height}`;
    expect(m.date, `datoen på én linje (${at})`).toBe(1);
    // Bredt kort: dato og klokkeslett på samme linje
    if (m.card >= 1000) expect(m.cell, `dato og klokkeslett på én linje (${at})`).toBe(1);
    expect(m.row, `raden høyst to linjer (${at})`).toBeLessThan(m.line * 2 + 40);
    if (m.card < 1200) expect(m.visText, `bare ikonet for synligheten (${at})`).toBeLessThanOrEqual(1);
    expect(m.visLabel).toContain('Bare meg');
    await page.screenshot({ path: `/tmp/shot-${size.width}.png` });
    await fits('#list .rows');
  }
});

test('Klubbpiloter og turene til en pilot: ingen sidelengs rulling, og sorteringen virker', async () => {
  await go('#/klubbpiloter?klubb=', '#ptbl .rows');
  await fits('#ptbl .rows');
  await targets('#ptbl .rows');
  const names = () => page.locator('#ptbl tr[data-pname] a[href^="#/klubbpiloter/"]').allInnerTexts();
  await page.locator('#ptbl [data-ps="maxKm"]').click();
  await expect(page.locator('#ptbl th[aria-sort="descending"]')).toContainText('Maks km');
  await expect.poll(async () => (await names())[0]).toBe('Prøvepilot Langnavnesen-Testmyren');
  await expect(page.locator('#ptbl td[data-l="Maks"]').first(), 'kolonnen det sorteres på, vises').toBeVisible();
  await expect(page.locator('#ptbl td[data-l="Lengste"]').first()).toBeHidden();
  await fits('#ptbl .rows');
  // Søket skjuler rader, og avkrysningen i raden åpner ikke piloten
  await page.locator('#psq').fill('langnavnesen');
  await expect(page.locator('#ptbl tr[data-pname]:visible')).toHaveCount(1);
  const row = page.locator('#ptbl tr[data-pname*="langnavnesen"]');
  for (const on of [false, true]) {
    await page.locator('#psq').fill('langnavnesen');
    await row.locator('.cbx').click();
    await expect(page.locator('#psq'), 'siden er tegnet på nytt').toHaveValue('');
    await expect(row.locator('input')).toBeChecked({ checked: on });
    expect(await hash()).toContain('#/klubbpiloter?');
  }
  // Hele raden åpner piloten
  await tapRow(row.locator('td[data-m="b"]'));
  await expect.poll(hash).toBe('#/klubbpiloter/fl-98101');
  await expect(page.locator('#ptrips .rows')).toBeVisible();
  await fits('#ptrips .rows');
  await targets('#ptrips .rows');
  await page.locator('#ptrips [data-fs="sec"]').click();
  await expect(page.locator('#ptrips th[aria-sort="descending"]')).toContainText('Tid');
  await expect(page.locator('#ptrips [data-fs="sec"]')).toBeFocused();
  await expect(page.locator('#ptrips tbody tr').first().locator('a').first()).toHaveAttribute('href', '#/tur/x-9810012');
});

test('Piloter, Flysteder og Dagsvisning: ingen sidelengs rulling', async () => {
  await go('#/piloter', '#plist .rows');
  await fits('#plist .rows');
  await targets('#plist .rows');
  await go('#/flysteder', '#srows .rows');
  await fits('#srows .rows');
  await targets('#srows .rows');
  // Knappen i raden virker for seg, og raden ellers åpner flystedet
  const row = page.locator('#srows tr', { hasText: LONG });
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); return d.dismiss(); });
  await row.locator('[data-ren]').click();
  await expect.poll(() => asked).toContain('Nytt navn på flystedet');
  await tapRow(row.locator('td[data-m="b"]'));
  await expect.poll(hash).toBe('#/flysted/provefjellet?fane=info');
  await go('#/dag/' + DATE, '.daytbl tbody tr');
  await fits('.daytbl');
  await targets('.daytbl');
  // «Vis alle» og avkrysningen per pilot kan nås, og endrer utvalget uten å åpne turen
  await page.locator('.daytbl tbody .cbx').first().click();
  await expect(page.locator('.daytbl tbody input').first()).not.toBeChecked();
  await page.locator('#dall').click();
  await expect.poll(hash).toMatch(/^#\/dag\//);
  // Startstedet i hver rad går til flystedet, som navnet går til piloten. Klubbturer uten flysted i Flylogg går til
  // startstedet hos kilden (flightSiteHref i js/app/club.js)
  const rows = await page.locator('.daytbl tbody tr').count();
  await expect(page.locator('.daytbl tbody tr a.inlink[href^="#/flysted/"]')).toHaveCount(rows);
  // Navnet på en klubbpilot går til siden til piloten, også når hele raden er en lenke til turen
  await page.locator('.daytbl tbody td[data-m="a"] a.inlink[href^="#/klubbpiloter/fl-"]').first().click();
  await expect.poll(hash).toMatch(/^#\/klubbpiloter\/fl-\d+$/);
  await expect(page.locator('#view .page-head .crumbs')).toContainText('Piloter');
});

test('månedstabellen på Klubbpiloter kan rulles, og første kolonne står fast', async () => {
  await go('#/klubbpiloter?klubb=', '.heat.stick');
  const r = await page.evaluate(() => {
    const box = document.querySelector('.heat.stick').closest('.hscroll'), cell = box.querySelector('tbody td');
    box.scrollLeft = 200;
    return { moved: box.scrollLeft, left: Math.round(cell.getBoundingClientRect().left - box.getBoundingClientRect().left) };
  });
  expect(r.moved).toBeGreaterThan(50);
  expect(r.left).toBe(0);
});
