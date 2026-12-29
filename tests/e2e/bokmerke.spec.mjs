// Bokmerket for kilden mot en oppdiktet kilde: Playwright svarer på alle forespørslene dit, med sider i
// samme form som kilden. Sjekker at hele hentingen går gjennom (egne turer, klubber, piloter, startsteder og spor), at
// høyst tre forespørsler mot kilden går samtidig, at hver pilot hentes én gang, at neste kjøring bare henter det
// som er nytt, at hentingen ikke venter på tidtakere (som i en fane i bakgrunnen), at vinduet med flyloggen ikke bytter
// side midt i hentingen, og at bokmerket på bokmerkelinja laster koden fra flyloggen. Alle piloter, klubber, steder og spor er oppdiktede.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { track, kml } from './fixtures.mjs';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

const YY = new Date().getFullYear();
const ME = '7001'; // brukeren hos kilden
const DAY = `${YY - 1}-06-15`; // turen min med spor, og andre piloter samme dag
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Eksporten «Export all flights to excel»: en xlsx med én rad per tur
const OWN = [
  { id: '60001', tripdate: DAY, triptime: '12:00:00', duration_minutes: '60', cnt: '1', userbrandmodel_name: 'Testvinge 2', class: 'PG', start_id: '5001', country_id: '160',
    start_name: 'Testheia', description: 'Oppdiktet tur', private: '', url: '', maxaltitude: '1500', distance_km: '5.2', track_stats: '1', multiplace: 'n' },
  { id: '60002', tripdate: `${YY - 1}-06-16`, triptime: '00:00:00', duration_minutes: '15', cnt: '2', userbrandmodel_name: 'Testvinge 2', class: 'PG', start_id: '5001', country_id: '160',
    start_name: 'Testheia', description: '', private: '', url: '', maxaltitude: '', distance_km: '0', track_stats: '', multiplace: 'n' },
];
function xlsx(rows) {
  const cols = Object.keys(rows[0]), col = (i) => String.fromCharCode(65 + i);
  const line = (vals, r) => `<row r="${r}">${vals.map((v, i) => `<c r="${col(i)}${r}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join('')}</row>`;
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${
    [cols, ...rows.map((r) => cols.map((k) => r[k]))].map((v, i) => line(v, i + 1)).join('')}</sheetData></worksheet>`;
  return Buffer.from(zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'xl/worksheets/sheet1.xml': strToU8(xml) }));
}

// To klubber. Testpilot En er med i begge, og jeg (ME) er med i den første.
const CLUBS = { 901: ['Testdal Paragliderklubb', [[ME, 'Meg Selv'], ['9101', 'Testpilot En'], ['9102', 'Testpilot To'], ['9103', 'Testpilot Tre'], ['9104', 'Testpilot Fire'], ['9105', 'Testpilot Fem']]],
  902: ['Prøvefjell Hangklubb', [['9101', 'Testpilot En'], ['9201', 'Testpilot Seks']]] };
const CATALOGUE = `<html><head><title>Turkilde - Pilots/Clubs - Norway</title></head><body><table>
  ${Object.entries(CLUBS).map(([id, [name, p]]) => `<tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=${id}'>${name}</a></td><td bgcolor='white'>${p.length}</td></tr>`).join('')}
  </table></body></html>`;
const clubPage = (id) => `<html><head><title>Turkilde - Pilots/Clubs - Norway - ${CLUBS[id][0]}</title></head><body><table>
  ${CLUBS[id][1].map(([u, n]) => `<tr><td><a href='?l=1&a=28&user_id=${u}'>${n}</a></td></tr>`).join('')}</table></body></html>`;

// Turlistene. Ikonet k9r betyr spor. Startstedrader står foran turene fra det startstedet.
const icon = (track) => `${track ? '<img src="yi.html?h7=k9r">' : ''}<img src="yi.html?h7=e3u">`;
const startRow = (sid, name) => `<tr><td colspan="6"><a href="?l=1&a=47&country_id=160">Norway</a> - <a href="?l=1&a=22&country_id=160&start_id=${sid}">${name}</a></td></tr>`;
const listRow = ([uid, trip, track], club = '') => `<tr><td>12:00<br></td><td><a href="?l=1&a=34&user_id=${uid}&trip_id=${trip}">${icon(track)}</a></td>
  <td><a href="?l=1&a=28&user_id=${uid}">Pilot ${uid}</a>${club}<br>Testvinge 3</td><td>01:10</td><td>5.0 km</td><td>kommentar</td></tr>`;
const list = (title, days) => `<html><head><title>${title}</title></head><body><table>${days.map(([date, start, rows, club]) =>
  `<tr><td colspan="6"><b>${date}</b></td></tr>${start ? startRow(...start) : ''}${rows.map((r) => listRow(r, club)).join('')}`).join('')}</table></body></html>`;
const LISTS = {
  [`901:${YY}`]: [[`${YY}-01-01`, ['5002', 'Testtoppen'], [['9101', '82001', true], ['9102', '82002', false]]]],
  [`901:${YY - 1}`]: [[DAY, ['5001', 'Testheia'], [['9103', '83001', true]]]],
  [`902:${YY}`]: [[`${YY}-01-01`, ['5002', 'Testtoppen'], [['9201', '82101', true]]]],
  [`902:${YY - 1}`]: [],
};
// Pilotens egen turliste: én tur med spor for hver pilot
const pilotPage = (uid, i) => `<html><body><table><tr><td><a href="?l=1&a=34&user_id=${uid}&trip_id=${81000 + i}">${icon(true)}</a></td>
  <td>${YY - 2}-08-0${(i % 9) + 1} 12:00 <a href="?l=1&a=47&country_id=160">Norway</a> : <a href="?l=1&a=22&country_id=160&start_id=5002">Testtoppen</a></td>
  <td>Testvinge 3</td><td>01:10</td><td>5.0 km</td><td>4.0 km</td><td>kommentar</td></tr></table></body></html>`;
const PILOTS = ['9101', '9102', '9103', '9104', '9105', '9201'];
// Startstedssiden for Testheia: en pilot fra en annen klubb samme dag som meg, og turen min (hoppes over)
const START_PAGE = list('Turkilde - Takeoffs - Norway - Testheia - Flights', [[DAY, null,
  [['9301', '84001', true], ['9103', '83001', true], [ME, '60001', true]], ' - <a href="?l=1&a=43&country_id=160&club_id=950">Annen testklubb</a>']]);
const SITES = { 5001: ['Testheia', 61.2, 10.4], 5002: ['Testtoppen', 61.25, 10.5] };
const sitePage = (sid) => `<html><body><table><tr><td>Altitude</td><td>900 meters asl. Top to bottom 600</td></tr>
  <tr><td>Description</td><td>Oppdiktet startsted</td></tr></table>
  <a href="https://earth.google.com/web/search/${SITES[sid][1]},${SITES[sid][2]}">Google Earth</a></body></html>`;
const WINGS = `<html><body><table><tr><td><input value="Testvinge 2"></td><td><input value="2024-01-01"></td><td><input value=""></td></tr></table></body></html>`;
const TRACKS = new Set(['82001', '83001', '82101', '84001', ...PILOTS.map((_, i) => String(81000 + i))]);

let ctx, app, fl, problems = [], hits = [], active = 0, peak = 0, loaderFails = false, loaderHits = 0;
// Holder igjen forespørslene holdIf velger (først klubbsporene, ikke sporet mitt) til testen slipper dem, så hentingen
// står midt i
const CLUB_TRACKS = (q) => q.get('rqtid') === '19' && !OWN.some((r) => r.id === q.get('trip_id'));
let hold = null, holdIf = CLUB_TRACKS;

const BM = readFileSync(new URL('../../public/js/bokmerke.js', import.meta.url), 'utf8');

// Den oppdiktede kilden. Hvert svar tar litt tid, så samtidige forespørsler kan telles.
async function fakeSource(route) {
  const req = route.request(), u = new URL(req.url()), q = u.searchParams, a = q.get('a');
  const html = (body) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
  if (req.resourceType() !== 'fetch') {
    // Eget ikon, så nettleseren ikke spør den ekte kilden etter favicon.ico (det går utenom route)
    return html(`<html><head><link rel="icon" href="data:,"></head><body><p>Oppdiktet kilde.example.invalid</p><a href="?l=1&a=30&user_id=${ME}">Min side</a></body></html>`);
  }
  hits.push(u.search);
  if (hold && holdIf(q)) await hold;
  active++; peak = Math.max(peak, active);
  await new Promise((r) => setTimeout(r, 120));
  active--;
  if (q.get('rqtid') === '19') {
    const id = q.get('trip_id');
    // Mine spor: hver tur sin dag, så de ikke er samme tur
    const mine = OWN.find((r) => r.id === id && r.track_stats);
    if (mine) return route.fulfill({ status: 200, contentType: 'application/vnd.google-earth.kml+xml', body: kml(track({ minutes: 20, seed: +id, t0: Date.parse(mine.tripdate + 'T10:00:00Z') })) });
    if (TRACKS.has(id)) return route.fulfill({ status: 200, contentType: 'application/vnd.google-earth.kml+xml', body: kml(track({ minutes: 5, seed: +id })) });
    return route.fulfill({ status: 404, body: '' });
  }
  if (a === '214' && q.get('user_id') === ME) return route.fulfill({ status: 200, contentType: 'application/vnd.ms-excel', body: xlsx(OWN) });
  if (a === '95') return html(WINGS);
  if (a === '22' && SITES[q.get('start_id')]) return html(sitePage(q.get('start_id')));
  if (a === '25') return html(CATALOGUE);
  if (a === '26' && CLUBS[q.get('club_id')]) return html(clubPage(q.get('club_id')));
  if (a === '28' && PILOTS.includes(q.get('user_id'))) return html(pilotPage(q.get('user_id'), PILOTS.indexOf(q.get('user_id'))));
  if (a === '43' && CLUBS[q.get('club_id')]) return html(list(`Turkilde - ${CLUBS[q.get('club_id')][0]}`, LISTS[`${q.get('club_id')}:${q.get('year')}`] || []));
  if (a === '42' && q.get('start_id') === '5001') return html(START_PAGE);
  return route.fulfill({ status: 404, body: '' });
}

// Kjører bokmerket på den oppdiktede kilden (i fanen page) og venter til det er ferdig. Gir vinduet med flyloggen.
async function run(href, page = fl, timeout = 120_000) {
  hits = []; peak = 0;
  await page.goto('https://kilde.example.invalid/side?l=1&a=1');
  await page.evaluate((h) => { const a = document.createElement('a'); a.id = 'flylogg-bm'; a.href = h; a.textContent = 'Flylogg'; document.body.append(a); }, href);
  const [popup] = await Promise.all([ctx.waitForEvent('page'), page.click('#flylogg-bm')]);
  watch(popup);
  await expect(page.locator('body')).toContainText(/Flylogg: (Ferdig|Feil)/, { timeout });
  expect(await page.evaluate(() => document.body.innerText)).toContain('Flylogg: Ferdig');
  await expect(popup.locator('#flown')).toContainText('Turer på Turkilden', { timeout: 60_000 });
  return popup;
}
function watch(p) {
  p.on('pageerror', (e) => problems.push(`pageerror (${new URL(p.url()).host}): ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  p.on('dialog', (d) => { problems.push('dialog: ' + d.message()); d.dismiss().catch(() => {}); });
}
const count = (re) => hits.filter((h) => re.test(h)).length;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext();
  // Bokmerket lastet fra flyloggen i produksjon er den lokale fila. Alt annet utenfor den lokale serveren svarer 404.
  await ctx.route((url) => url.hostname !== 'localhost', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'kilde.example.invalid') return fakeSource(route);
    if (u.hostname === 'flights.hofstad.net' && u.pathname === '/js/bokmerke.js') {
      loaderHits++;
      return loaderFails ? route.fulfill({ status: 503, body: '' }) : route.fulfill({ status: 200, contentType: 'text/javascript', body: BM });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  app = await ctx.newPage();
  watch(app);
  await app.goto('/');
  await app.waitForFunction(() => window.Store);
  await Promise.all([app.waitForEvent('load'), app.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await app.waitForFunction(() => window.Store && Store.me);
  // Klubbene er kjent og valgt fra før, og flystedsdatabasen hentes ikke
  await app.evaluate(async (catalogue) => {
    await Store.ext.page({ kind: 'clubs', countryId: '160', html: catalogue });
    await Store.ext.setClubs(['901', '902'], true);
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flDb: '' });
    await Store.flush();
  }, CATALOGUE);
  fl = await ctx.newPage();
  watch(fl);
});
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(() => { problems = []; });

test('bokmerket henter turer, klubber, startsteder og spor, med høyst tre forespørsler om gangen', async () => {
  await app.goto('/#/kilde');
  const href = await app.locator('#flbm').getAttribute('href');
  expect(href).toMatch(/^javascript:/);
  // Lokalt (http) ligger hele koden i lenken, og det er ingen reservelenke
  await expect(app.locator('#flbmfull')).toHaveCount(0);
  const popup = await run(href);

  // Første gang spør siden hvem som skal se turene, før noe lagres av seg selv
  await expect(popup.locator('.visask.first')).toContainText('Hvem skal se turene?');
  await expect(popup.locator('#flauto')).toContainText('Lagrer 2 nye turer');
  await popup.locator('.visask.first [data-vis="offentlig"]').click();

  // Egne turer: én med spor og én uten, lagret av seg selv uten gjennomgang
  await expect(popup.locator('#flauto')).toContainText('2 nye turer lagret (1 med spor, 1 uten)');
  await expect(popup.locator('#flimp')).toHaveCount(0);
  const mine = await popup.evaluate(async () => (await Store.allFlights()).filter((f) => f.extRef).map((f) => ({ trip: f.extRef.tripId, track: !!f.track, glider: f.gliderInFile })).sort((a, b) => a.trip.localeCompare(b.trip)));
  expect(mine).toEqual([{ trip: '60001', track: true, glider: 'Testvinge 2' }, { trip: '60002', track: false, glider: 'Testvinge 2' }]);

  // Hver pilot hentes én gang, også den som er med i begge klubbene, og min egen turliste hentes aldri
  for (const u of PILOTS) expect(count(new RegExp(`a=28&user_id=${u}(&|$)`)), `pilot ${u}`).toBe(1);
  expect(count(new RegExp(`user_id=${ME}&a=28|a=28&user_id=${ME}`))).toBe(0);
  // Første gang: turlistene for i år og i fjor for begge klubbene, de 14 årene før det (hentes på nytt én gang, så startsteder
  // som bare er tekst kommer med), og startstedssiden for dagen min
  await expect.poll(() => count(/a=43&year=/), { timeout: 60_000 }).toBe(2 * 16);
  expect(count(new RegExp(`a=43&year=${YY - 15}(&|$)`))).toBe(2);
  expect(count(/a=42&/)).toBe(1);
  // Alle sporene til klubbene og piloten på startstedet, og sporet mitt
  expect(count(/rqtid=19/)).toBe(TRACKS.size + 1);
  expect(peak, 'samtidige forespørsler mot kilde.example.invalid').toBeLessThanOrEqual(3);
  expect(peak).toBeGreaterThanOrEqual(2);

  // Klubbturene lagres mens kortet om synlighet venter, så meldingen om dem kan komme før meldingen om egne turer.
  // Derfor ventes det på selve turene her, ikke på meldingen.
  await expect.poll(() => popup.evaluate(async () => (await Store.ext.flights({ all: '1' })).flights.length), { timeout: 60_000 }).toBe(TRACKS.size + 1);
  const st = await popup.evaluate(async () => {
    const s = await Store.ext.sync();
    return { clubs: s.clubs.filter((c) => c.harvest).map((c) => ({ id: c.id, last: !!c.lastRun, prev: !!c.prevRun })),
      flights: (await Store.ext.flights({ all: '1' })).flights.length, missing: (await Store.ext.missingTracks()).trips.length };
  });
  expect(st.clubs.sort((x, y) => x.id.localeCompare(y.id))).toEqual([{ id: '901', last: true, prev: true }, { id: '902', last: true, prev: true }]);
  expect(st.flights).toBe(TRACKS.size + 1); // også turen uten spor i klubbens liste
  expect(st.missing).toBe(0);
  expect(problems).toEqual([]);
  await popup.close();
});

test('neste kjøring henter bare det som er nytt, og skriver ingenting på nytt', async () => {
  await app.goto('/#/kilde');
  const popup = await run(await app.locator('#flbm').getAttribute('href'));
  expect(count(/a=28&/)).toBe(0);
  expect(count(/a=42&/)).toBe(0);
  expect(count(/rqtid=19/)).toBe(0); // sporet mitt ble lagret forrige gang
  await expect(popup.locator('#flauto')).toContainText('Alle turene finnes her fra før');
  // Fjorårets turliste hentes hver gang i januar–mars, ellers når den er eldre enn en uke
  expect(count(new RegExp(`a=43&year=${YY}(&|$)`))).toBe(2);
  expect(count(new RegExp(`a=43&year=${YY - 1}(&|$)`))).toBe(new Date().getMonth() < 3 ? 2 : 0);
  // og de neste 15 eldre årene, mens årene som er hentet på nytt alt, ikke hentes igjen
  expect(count(new RegExp(`a=43&year=${YY - 2}(&|$)`))).toBe(0);
  expect(count(new RegExp(`a=43&year=${YY - 16}(&|$)`))).toBe(2);
  expect(count(new RegExp(`a=43&year=${YY - 30}(&|$)`))).toBe(2);
  expect(count(/a=43&year=/)).toBe(2 * 16 + (new Date().getMonth() < 3 ? 2 : 0));
  await expect(popup.locator('#toast')).toContainText('0 nye eller endrede turer og 0 spor lagret');
  expect(problems).toEqual([]);
  await popup.close();
});

// Feil fra drift: brukeren gikk til en annen side i vinduet med flyloggen mens bokmerket hentet. Da sluttet siden å ta
// imot sporene, og bokmerket stoppet med «Flyloggen lagrer ikke sporene».
test('vinduet med flyloggen blir på siden mens hentingen pågår, og andre sider åpnes i en ny fane', async () => {
  await app.goto('/#/kilde');
  const href = await app.locator('#flbm').getAttribute('href');
  // Klubbenes turlister holdes igjen (alle sporene er hentet fra før)
  let release;
  hold = new Promise((r) => { release = r; }); holdIf = (q) => q.get('a') === '43';
  hits = []; peak = 0;
  await fl.goto('https://kilde.example.invalid/side?l=1&a=1');
  await fl.evaluate((h) => { const a = document.createElement('a'); a.id = 'flylogg-bm'; a.href = h; a.textContent = 'Flylogg'; document.body.append(a); }, href);
  const [popup] = await Promise.all([ctx.waitForEvent('page'), fl.click('#flylogg-bm')]);
  watch(popup);
  await expect.poll(() => count(/a=43&/), { timeout: 60_000 }).toBeGreaterThan(0);
  await expect(popup.locator('#flres')).toContainText('La dette vinduet stå på denne siden');

  const [other] = await Promise.all([ctx.waitForEvent('page'), popup.evaluate(() => { location.hash = '#/turer'; })]);
  await expect.poll(() => other.url()).toMatch(/#\/turer$/);
  await other.close();
  await expect(popup).toHaveURL(/#\/kilde$/);

  release(); hold = null; holdIf = CLUB_TRACKS;
  await expect(fl.locator('body')).toContainText(/Flylogg: (Ferdig|Feil)/, { timeout: 120_000 });
  expect(await fl.evaluate(() => document.body.innerText)).toContain('Flylogg: Ferdig');
  await expect(popup.locator('#flown')).toContainText('Turer på Turkilden', { timeout: 60_000 });
  // Når hentingen er ferdig, bytter lenkene side som vanlig
  await popup.evaluate(() => { location.hash = '#/turer'; });
  await expect(popup).toHaveURL(/#\/turer$/);
  expect(problems).toEqual([]);
  await popup.close();
});

test('hentingen venter ikke på tidtakere, så den går like fort med fanen i bakgrunnen', async () => {
  // 30 nye turer med spor i klubbens turliste for i år: flere enn de 12 sporene bokmerket kan ligge foran flyloggen
  const ids = Array.from({ length: 30 }, (_, i) => String(85001 + i));
  ids.forEach((id) => TRACKS.add(id));
  LISTS[`901:${YY}`].push([`${YY}-01-01`, ['5002', 'Testtoppen'], ids.map((id) => ['9102', id, true])]);
  const fetched = () => count(/rqtid=19&trip_id=85\d{3}(&|$)/);
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  // Flyloggen lagrer sporene tregere enn bokmerket henter dem, så bokmerket må vente på kvitteringene flere ganger.
  // Det første sporet lagres først når bokmerket har sluttet å hente (ingenting nytt på et halvt sekund).
  let first = null;
  const settled = async () => {
    for (let last = -1, t0 = Date.now(); fetched() !== last && Date.now() - t0 < 10_000;) { last = fetched(); await pause(500); }
    return fetched();
  };
  const tracksApi = /\/api\/ext\/tracks\/\d+$/;
  const slow = async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    await (first ??= settled());
    await pause(300);
    return route.continue();
  };
  await ctx.route(tracksApi, slow);
  // En fane i bakgrunnen: der kan nettleseren vente opptil et minutt med tidtakere. Her venter alle 30 sekunder.
  const bg = await ctx.newPage();
  watch(bg);
  await bg.addInitScript(() => {
    const st = window.setTimeout, si = window.setInterval;
    window.setTimeout = (fn, ms, ...a) => st(fn, ms > 0 ? 30_000 : ms, ...a);
    window.setInterval = (fn, ms, ...a) => si(fn, ms > 0 ? 30_000 : ms, ...a);
  });
  await app.goto('/#/kilde');
  // Ferdig før noen tidtaker har gått av: ventingen våkner av meldingene fra flyloggen
  const popup = await run(await app.locator('#flbm').getAttribute('href'), bg, 25_000);
  expect(fetched()).toBe(30);
  // Før det første sporet var lagret, lå bokmerket 12 spor foran (pluss de som var på vei), og ventet
  const ahead = await first;
  expect(ahead).toBeGreaterThanOrEqual(12);
  expect(ahead).toBeLessThanOrEqual(15);
  await expect(popup.locator('#toast')).toContainText('30 nye eller endrede turer og 30 spor lagret');
  expect(problems).toEqual([]);
  await ctx.unroute(tracksApi, slow);
  await popup.close();
  await bg.close();
});

// Feil fra drift: nye egne turer kom først når alle klubbsporene var hentet, som kan ta timer, og måtte importeres for
// hånd. Nå lagres de med en gang, mens klubbene fortsatt hentes.
test('en ny egen tur lagres av seg selv mens klubbene fortsatt hentes', async () => {
  OWN.push({ ...OWN[0], id: '60003', tripdate: `${YY - 1}-06-20`, triptime: '13:30:00', description: 'Ny oppdiktet tur' });
  await app.goto('/#/kilde');
  const href = await app.locator('#flbm').getAttribute('href');
  // Klubbenes turlister holdes igjen, så hentingen fra klubbene står midt i
  let release;
  hold = new Promise((r) => { release = r; }); holdIf = (q) => q.get('a') === '43';
  hits = []; peak = 0;
  await fl.goto('https://kilde.example.invalid/side?l=1&a=1');
  await fl.evaluate((h) => { const a = document.createElement('a'); a.id = 'flylogg-bm'; a.href = h; a.textContent = 'Flylogg'; document.body.append(a); }, href);
  const [popup] = await Promise.all([ctx.waitForEvent('page'), fl.click('#flylogg-bm')]);
  watch(popup);
  await expect.poll(() => count(/a=43&/), { timeout: 60_000 }).toBeGreaterThan(0);
  await expect(popup.locator('#flauto')).toContainText('1 ny tur lagret (1 med spor, 0 uten)', { timeout: 60_000 });
  const n = () => popup.evaluate(async () => (await Store.allFlights()).filter((f) => f.extRef?.tripId === '60003' && f.track).length);
  expect(await n()).toBe(1);
  release(); hold = null; holdIf = CLUB_TRACKS;
  await expect(fl.locator('body')).toContainText(/Flylogg: (Ferdig|Feil)/, { timeout: 120_000 });
  expect(await fl.evaluate(() => document.body.innerText)).toContain('Flylogg: Ferdig');
  // Ikke lagret to ganger
  expect(await n()).toBe(1);
  expect(problems).toEqual([]);
  await popup.close();
});

// Feil funnet i en gjennomgang: et spor som bokmerket la til en tur ført uten spor, ga turen standarden for nye turer, så
// en tur med «Bare meg» ble synlig for alle i Flylogg.
test('et spor som bokmerket legger til en tur uten spor, endrer ikke hvem som ser turen', async () => {
  const date = `${YY - 1}-07-10`;
  await app.goto('/#/kilde');
  await app.evaluate(async (d) => {
    await Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), visibility: 'offentlig' });
    await Store.putFlight({ id: 'bm-privat', date: d, start: Date.parse(d + 'T10:05:00Z'), category: 'PG', wingId: '', siteId: '', launchName: 'Prøvebakken',
      landingName: 'Hovedlanding', duration: 1200, starts: 1, track: null, stats: null, notes: 'Mitt notat', lesson: 'Lærte noe', wind: '', rating: 0, visibility: 'privat', createdAt: Date.now() });
    await Store.flush();
  }, date);
  OWN.push({ ...OWN[0], id: '60004', tripdate: date, triptime: '12:00:00', description: '' });
  const href = await app.locator('#flbm').getAttribute('href');
  hits = []; peak = 0;
  await fl.goto('https://kilde.example.invalid/side?l=1&a=1');
  await fl.evaluate((h) => { const a = document.createElement('a'); a.id = 'flylogg-bm'; a.href = h; a.textContent = 'Flylogg'; document.body.append(a); }, href);
  const [popup] = await Promise.all([ctx.waitForEvent('page'), fl.click('#flylogg-bm')]);
  watch(popup);
  await expect(popup.locator('#flauto')).toContainText('1 med spor', { timeout: 60_000 });
  const f = await popup.evaluate(() => Store.getFlight('bm-privat'));
  expect(f.track).toBeTruthy();
  expect([f.visibility, f.notes, f.lesson]).toEqual(['privat', 'Mitt notat', 'Lærte noe']);
  await expect(fl.locator('body')).toContainText(/Flylogg: (Ferdig|Feil)/, { timeout: 120_000 });
  expect(problems).toEqual([]);
  await popup.close();
});

test('bokmerket på bokmerkelinja laster koden fra flyloggen, og sier fra når det ikke går', async () => {
  // I produksjon (https) er lenken en liten laster. Vinduet stoppes her, så det er bare lastingen som testes.
  const href = await app.evaluate(() => window.HN_BOOKMARK('https://flights.hofstad.net'));
  expect(href.length).toBeLessThan(2000);
  expect(href).not.toContain('readXlsx');
  await fl.goto('https://kilde.example.invalid/side?l=1&a=1');
  await fl.evaluate((h) => {
    window.open = (u, n) => { window.opened = [u, n]; return null; };
    const a = document.createElement('a'); a.id = 'flylogg-bm'; a.href = h; a.textContent = 'Flylogg'; document.body.append(a);
  }, href);
  loaderHits = 0;
  await fl.click('#flylogg-bm');
  // Vinduet åpnes med en gang (mens trykket gjelder), og koden lastes etterpå
  await expect(fl.locator('body')).toContainText('Nettleseren stoppet vinduet');
  const [u, n] = await fl.evaluate(() => window.opened);
  expect(u).toMatch(/^https:\/\/flights\.hofstad\.net\/\?fl=\d+#\/kilde$/);
  expect(n).toBe('flylogg');
  expect(loaderHits).toBe(1);

  // Kan ikke koden lastes, kommer en melding som viser til bokmerket med all koden
  loaderFails = true;
  fl.removeAllListeners('dialog');
  const msg = new Promise((res) => fl.once('dialog', (d) => { res(d.message()); d.dismiss().catch(() => {}); }));
  await fl.click('#flylogg-bm');
  expect(await msg).toContain('bokmerket med all koden');
  loaderFails = false;
  expect(problems.filter((p) => !p.startsWith('dialog'))).toEqual([]);
});
