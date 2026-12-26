// Navigasjon på smal skjerm, tastatur og skjermleser, turlista som huskes, og skjemaet på Logg tur som ikke forsvinner.
// Alle data er oppdiktede.
import { test, expect } from '@playwright/test';
import { scenario, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

let page, problems = [];
const hash = () => page.evaluate(() => location.hash);
const focused = () => page.evaluate(() => { const a = document.activeElement; return a.id || a.getAttribute('href') || a.tagName; });
const go = async (h, title) => {
  await page.evaluate((x) => { location.hash = x; }, h);
  await expect(page.locator('#view h1').first()).toContainText(title);
};

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('klubbvenn', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(async () => {
    for (let i = 0; i < 60; i++) {
      await Store.putFlight({ id: 'mobil-' + i, date: `20${i % 2 ? 24 : 25}-0${1 + (i % 6)}-${10 + (i % 18)}`, start: null, category: i % 3 ? 'PG' : 'SPG', duration: 600 + i * 60, starts: 1,
        launchName: 'Prøvestart ' + i, landingName: 'Prøvelanding', visibility: 'privat', notes: i % 4 ? '' : 'prøvenotat', createdAt: 1 });
    }
  });
});
test.beforeEach(() => { problems = []; });
test.afterEach(() => expect(problems, 'feil i konsollen').toEqual([]));
test.afterAll(async () => { await page.close(); });

test('smal skjerm: menylinja nederst går til alle sidene, og dekker verken innhold eller fullskjerm', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await go('#/oversikt', 'Hei');
  const bar = page.locator('#tabbar'), more = page.locator('#tabmore');
  await expect(bar).toBeVisible();
  await expect(page.locator('.side nav')).toBeHidden();
  await expect(bar.locator(':scope > a')).toHaveText(['Oversikt', 'Turer', 'Logg tur', 'Dag']);
  await expect(bar.locator(':scope > [aria-current="page"]')).toHaveText('Oversikt');
  for (const [text, key] of [['Turer', 'turer'], ['Dag', 'dag'], ['Logg tur', 'logg']]) {
    await bar.getByRole('link', { name: text, exact: true }).click();
    await expect.poll(hash).toMatch(new RegExp('^#/' + key));
    await expect(bar.locator(`:scope > [aria-current="page"]`)).toHaveText(text);
  }
  // «Mer» har resten av sidene fra sidemenyen, og Innstillinger
  const rest = await page.evaluate(() => {
    const keys = (s) => [...document.querySelectorAll(s)].map((a) => a.dataset.nav);
    const tabs = keys('#tabbar > a');
    const sites = (s) => [...document.querySelectorAll(s)].map((a) => a.href);
    return { menu: keys('#moremenu a[data-nav]'), want: [...keys('.side nav a[data-nav]').filter((k) => !tabs.includes(k)), 'innstillinger'],
      sites: sites('#moremenu a.ext'), wantSites: sites('.side nav a.ext') };
  });
  expect(rest.menu).toEqual(rest.want);
  // Lenkene til de andre sidene på domenet og Konto kommer sist
  expect(rest.sites).toEqual(rest.wantSites);
  expect(rest.sites).toHaveLength(4);
  expect(rest.sites.some((h) => h.endsWith('/konto/'))).toBe(true);
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#moremenu')).toBeHidden();
  expect(await focused()).toBe('tabmore');
  await more.click();
  await page.locator('#moremenu').getByRole('link', { name: 'Utstyr' }).click();
  await expect(page.locator('#view h1')).toHaveText('Utstyr');
  await expect(page.locator('#moremenu')).toBeHidden();
  await expect(more).toHaveClass(/active/);
  // Linja øverst er lav også på korte sider, og siste innhold kan rulles fram over menylinja
  expect((await page.locator('.side').boundingBox()).height).toBeLessThan(70);
  await go('#/turer', 'Turer');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const last = await page.locator('#list tr[data-href]').last().boundingBox();
  expect(last.y + last.height).toBeLessThanOrEqual((await bar.boundingBox()).y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'siden går ikke utenfor skjermen').toBeLessThanOrEqual(0);
  // Et kort som fyller vinduet, har ingen menylinjer over seg
  await page.evaluate(() => document.body.classList.add('has-pseudo-fs'));
  await expect(bar).toBeHidden();
  await page.evaluate(() => document.body.classList.remove('has-pseudo-fs'));
  // Bred skjerm: sidemenyen som før
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(bar).toBeHidden();
  await expect(page.locator('.side nav a[aria-current="page"]')).toHaveText('Turer');
});

test('turlista er som før når du kommer tilbake fra en tur', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await go('#/oversikt', 'Hei');
  await go('#/turer', 'Turer');
  await page.locator('#q').fill('prøvestart');
  await page.locator('#fy').selectOption('2025');
  await page.locator('#list [data-sk="dur"]').click();
  await expect(page.locator('#list th[aria-sort="descending"]')).toContainText('Tid');
  const link = page.locator('#list td a.rowlink').nth(20), href = await link.getAttribute('href');
  await link.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 200));
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(200);
  await page.evaluate((h) => { document.querySelector(`#list a[href="${h}"]`).click(); }, href);
  await expect(page.locator('#view h1')).toContainText('Prøvestart');
  await page.goBack();
  await expect(page.locator('#q')).toHaveValue('prøvestart');
  await expect(page.locator('#fy')).toHaveValue('2025');
  await expect(page.locator('#list tr[data-href]')).toHaveCount(30);
  await expect(page.locator('#list th[aria-sort="descending"]')).toContainText('Tid');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
  await expect.poll(focused).toBe(href);
  // Etter et temabytte også
  await page.evaluate(() => Theme.set('dark'));
  await expect(page.locator('#fy')).toHaveValue('2025');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
  await page.evaluate(() => Theme.set('light'));
  // Ingenting ligger i nettleserens lagring, og fra en annen side er utvalget tomt
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('prøvestart');
  await go('#/oversikt', 'Hei');
  await go('#/turer', 'Turer');
  await expect(page.locator('#q')).toHaveValue('');
  await expect(page.locator('#fy')).toHaveValue('');
});

test('Logg tur: et halvferdig skjema tåler temabytte, og siden spør før det forsvinner', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await go('#/logg', 'Logg tur');
  await page.locator('[data-tab="man"]').click();
  await expect(page.locator('[data-tab="man"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#manual [name="notes"]').fill('Halvferdig notat');
  await page.locator('.theme [data-theme-set="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#manual [name="notes"]')).toHaveValue('Halvferdig notat');
  await page.locator('.theme [data-theme-set="light"]').click();
  // Nei: siden og skjemaet står
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); return d.dismiss(); });
  await page.locator('.side [data-nav="turer"]').click();
  await expect.poll(() => asked).toContain('ikke lagret');
  await expect.poll(hash).toBe('#/logg');
  await expect(page.locator('#manual [name="notes"]')).toHaveValue('Halvferdig notat');
  // Ja: videre
  page.once('dialog', (d) => d.accept());
  await page.locator('.side [data-nav="turer"]').click();
  await expect(page.locator('#view h1')).toHaveText('Turer');
  // Et urørt skjema, og et som er lagret, gir ingen spørsmål
  const dialogs = [], note = (d) => { dialogs.push(d.message()); return d.dismiss(); };
  page.on('dialog', note);
  await go('#/logg', 'Logg tur');
  await go('#/utstyr', 'Utstyr');
  await go('#/logg', 'Logg tur');
  await page.locator('[data-tab="man"]').click();
  await page.locator('#manual [name="notes"]').fill('Ferdig notat');
  await page.locator('#manual button[value="ferdig"]').click();
  await expect(page.locator('#view h1')).toHaveText('Turer');
  await expect(page.locator('#toast')).toHaveText('Turen er lagret');
  expect(dialogs).toEqual([]);
  page.off('dialog', note);
});

test('Logg tur: en import som ikke er lagret, tåler temabytte, og siden spør før den forsvinner', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await go('#/logg', 'Logg tur');
  await page.setInputFiles('#files', { name: '2025-07-15-test.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(scenario().mine)) });
  await expect(page.locator('#saveAll')).toBeVisible();
  await page.locator('[data-k="visibility"]').first().selectOption('klubb');
  await page.locator('.theme [data-theme-set="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('[data-k="visibility"]').first()).toHaveValue('klubb');
  await page.locator('.theme [data-theme-set="light"]').click();
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); return d.dismiss(); });
  await page.locator('.side [data-nav="utstyr"]').click();
  await expect.poll(() => asked).toContain('Importen er ikke lagret');
  await expect(page.locator('#saveAll')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.locator('.side [data-nav="utstyr"]').click();
  await expect(page.locator('#view h1')).toHaveText('Utstyr');
});

test('tastatur og skjermleser: fokus, lenker, sortering og navn på feltene', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Ikke noe fokus ved første innlasting, men på overskriften etter en navigering
  await page.evaluate(() => { location.hash = '#/oversikt'; });
  await page.reload();
  await expect(page.locator('#view h1')).toBeVisible();
  expect(await focused()).toBe('BODY');
  await page.locator('.side [data-nav="turer"]').press('Enter');
  await expect(page.locator('#view h1')).toBeFocused();
  // Sortering med tastatur, og knappen beholder fokus
  const km = page.locator('#list [data-sk="km"]');
  await km.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#list th[aria-sort]')).toContainText('XC');
  await expect(km).toBeFocused();
  // Raden åpnes med lenken i den
  await page.locator('#list td a.rowlink').first().press('Enter');
  await expect.poll(hash).toMatch(/^#\/tur\//);
  await expect(page.locator('#toast')).toHaveAttribute('role', 'status');
  // Alle felt og knapper som vises, har et navn, og valgte knapper i en gruppe har aria-pressed
  for (const [h, title] of [['#/turer', 'Turer'], ['#/oversikt', 'Hei'], ['#/logg', 'Logg tur'], ['#/klubb', ''], ['#/utvikling', 'Utvikling'], ['#/glid', ''], ['#/flysteder', 'Flysteder'], ['#/konkurranser', 'Konkurranser'], ['#/innstillinger', 'Innstillinger'], ['#/dag/2025-01-10', '']]) {
    await go(h, title);
    await page.waitForTimeout(500);
    const bad = await page.evaluate(() => {
      const named = (e) => e.getAttribute('aria-label') || e.title || e.textContent.trim() && e.tagName === 'BUTTON' || [...(e.labels || [])].some((l) => [...l.childNodes].some((n) => n !== e && n.textContent.trim()));
      return [
        ...[...document.querySelectorAll('#app :is(input, select, textarea, button)')].filter((e) => e.offsetParent && !named(e)).map((e) => 'uten navn: ' + (e.id || e.name || e.outerHTML.slice(0, 80))),
        ...[...document.querySelectorAll('#view :is(.seg, .tabs) button')].filter((b) => !b.hasAttribute('aria-pressed')).map((b) => 'uten aria-pressed: ' + b.textContent),
      ];
    });
    expect(bad, h).toEqual([]);
  }
});
