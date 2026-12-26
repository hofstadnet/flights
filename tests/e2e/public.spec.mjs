// Forsiden uten innlogging, lenkene til den felles personvernsiden, og veien inn og tilbake (beslutning 0006).
// Lokalt viser forsiden testbrukerne i stedet for Google. Lenken til Google finnes likevel, og testes her.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

// Alt som ikke går til den lokale serveren, svarer 404, så testene er uavhengige av nett.
async function offline(p) {
  await p.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }));
}
// Feil i konsollen og ukjente unntak. 401 fra /api/me uten innlogging er ventet og telles ikke.
function watch(p) {
  const problems = [];
  p.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  return problems;
}

test('forsiden vises uten innlogging, med innlogging og lenke til personvern', async ({ page }) => {
  const problems = watch(page);
  await offline(page);
  await page.goto('/#/statistikk');
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('#app')).toBeHidden();
  await expect(page.locator('#login h1')).toHaveText('Flyloggen for paragliding og speedflying');
  await expect(page.locator('.pub-feature h2')).toHaveCount(4);
  // Innloggingen starter bak Access. Lokalt vises testbrukerne i stedet.
  await expect(page.locator('#login-google')).toHaveAttribute('href', 'api/login');
  await expect(page.locator('#login-dev')).toBeVisible();
  await expect(page.locator('.pub-nav a[aria-current="page"]')).toHaveText('Forside');

  // Personvernet står på den felles personvernsiden på hofstad.net, og den gamle adressen sendes dit
  const privacy = 'https://hofstad.net/personvern/#flylogg';
  await expect(page.locator('.pub-nav a', { hasText: 'Personvern' })).toHaveAttribute('href', privacy);
  await expect(page.locator('.pub-foot a', { hasText: 'Personvern' })).toHaveAttribute('href', privacy);
  for (const path of ['/personvern', '/personvern.html']) {
    const r = await page.request.get(path, { maxRedirects: 0 });
    expect(r.status()).toBe(301);
    expect(r.headers().location).toBe(privacy);
  }
  expect(problems).toEqual([]);
});

test('/api/login sender tilbake til forsiden, relativt så det virker under en sti', async ({ request }) => {
  const r = await request.get('/api/login', { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  expect(r.headers().location).toBe('../');
  expect(r.headers()['cache-control']).toBe('no-store');
});

test('etter innloggingen åpnes siden man var på, og sidemenyen lenker til personvern', async ({ page }) => {
  const problems = watch(page);
  await offline(page);
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  // Slik lenken til Google husker siden før Access tar over
  await page.evaluate(() => sessionStorage.setItem('flylogg.next', '#/utstyr'));
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('gjest', 'Test'))]);
  await page.waitForFunction(() => location.hash === '#/utstyr');
  await expect(page.locator('#app')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('flylogg.next'))).toBeNull();
  const link = page.locator('.side-foot a');
  await expect(link).toHaveAttribute('href', 'https://hofstad.net/personvern/#flylogg');
  await expect(link).toHaveAttribute('target', '_blank');
  expect(problems).toEqual([]);
});

test('designet kan byttes til Fjord og tilbake, og valget huskes på tvers av sidene', async ({ page }) => {
  const problems = watch(page);
  await offline(page);
  // Fargene under gjelder lys visning (mørk er standard)
  await page.addInitScript(() => localStorage.setItem('flylogg.theme', JSON.stringify('light')));
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-design', 'flylogg');
  await expect(page.locator('.pub-foot [data-design-set="flylogg"]')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('.pub-foot [data-design-set="fjord"]').click();
  await expect(html).toHaveAttribute('data-design', 'fjord');
  await expect(page.locator('.pub-foot [data-design-set="fjord"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.pub-hero')).toHaveCSS('background-color', 'rgb(11, 35, 64)');
  await expect(page.locator('.pub-feature').first()).toHaveCSS('border-top-left-radius', '4px');

  // Valget huskes når siden lastes på nytt
  await page.reload();
  await expect(html).toHaveAttribute('data-design', 'fjord');
  await expect(page.locator('.pub-foot [data-design-set="fjord"]')).toHaveAttribute('aria-pressed', 'true');

  // Inne i appen: velgeren i sidemenyen bytter tilbake
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('gjest', 'Test'))]);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('.side')).toHaveCSS('background-color', 'rgb(11, 35, 64)');
  // Velgeren i sidemenyen vises på brede skjermer. På smale ligger den under Innstillinger › Konto.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.side-design [data-design-set="flylogg"]').click();
  await expect(html).toHaveAttribute('data-design', 'flylogg');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('flylogg.design')))).toBe('flylogg');
  // Et ukjent design i lagringen gir standarddesignet
  await page.evaluate(() => localStorage.setItem('flylogg.design', JSON.stringify('ukjent')));
  await page.reload();
  await expect(html).toHaveAttribute('data-design', 'flylogg');
  expect(problems).toEqual([]);
});

test('Innstillinger og Logg ut vises på alle bredder, og utloggingen rydder det lokale om brukeren', async ({ page }) => {
  // Før: kontoen og utloggingen var skjult på skjermer opp til 1000 px (ASVS V7.4.4), og tidene for andre piloter
  // (extAir) ble liggende i nettleseren etter utlogging (ASVS V14.3.1)
  const problems = watch(page);
  await offline(page);
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('gjest', 'Test'))]);
  await expect(page.locator('#app')).toBeVisible();
  for (const design of ['flylogg', 'fjord']) {
    await page.evaluate((d) => Theme.setDesign(d), design);
    for (const width of [320, 390, 768, 1000, 1001, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      for (const sel of ['#logout', '.me .setlink']) {
        await expect(page.locator(sel), `${sel} ved ${width} px i ${design}`).toBeVisible();
        const box = await page.locator(sel).boundingBox();
        expect(box.x + box.width, `${sel} innenfor skjermen ved ${width} px`).toBeLessThanOrEqual(width);
        expect(Math.min(box.width, box.height), `trykkflaten til ${sel}`).toBeGreaterThanOrEqual(32);
      }
      const side = await page.locator('.side').evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
      expect(side.scroll, `menylinja går ikke utenfor ved ${width} px`).toBeLessThanOrEqual(side.client);
    }
  }
  await expect(page.locator('#logout')).toHaveAccessibleName('Logg ut');

  // Tema, design og Logg ut finnes også under Innstillinger, som er veien til dem på smal skjerm
  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator('.me .setlink').click();
  await expect(page.locator('#setlogout')).toBeVisible();
  await page.locator('[data-theme-pick="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('[data-theme-pick="dark"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#view [data-design-set="flylogg"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-design', 'flylogg');
  await expect(page.locator('#view [data-design-set="flylogg"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-theme-pick="auto"]').click();

  // En annen bruker i samme nettleser ser ikke tidene den forrige lagret
  await page.evaluate(() => Store.LS.set('extAir', { demo: [1000, 2000] }));
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await expect(page.locator('#app')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('flylogg.extAir'))).toBeNull();

  // Utlogging sletter dem, mens tema og design blir liggende
  await page.evaluate(() => Store.LS.set('extAir', { demo: [1000, 2000] }));
  await Promise.all([page.waitForEvent('load'), page.locator('#logout').click()]);
  await expect(page.locator('#login')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('flylogg.extAir'), JSON.parse(localStorage.getItem('flylogg.design'))])).toEqual([null, 'flylogg']);
  expect((await page.request.get('/api/me')).status()).toBe(401);
  expect(problems).toEqual([]);
});

// Felles innlogging (public/js/sso.js): hintet fra en annen side på domenet gir én tur innom /api/login. Lokalt gir den
// ingen økt, så forsiden vises etter ett forsøk, hintet fjernes, og det blir ingen løkke. Innlogging setter hintet,
// og utlogging fjerner det.
test('hintet om innlogging gir ett forsøk og ingen løkke, og følger inn- og utlogging', async ({ page, context }) => {
  const problems = watch(page);
  await offline(page);
  let logins = 0;
  // Testbrukerne logger inn med POST /api/login, så bare GET (veien gjennom Access) telles
  page.on('request', (r) => { if (r.method() === 'GET' && new URL(r.url()).pathname === '/api/login') logins++; });
  await context.addCookies([{ name: 'hn_innlogget', value: '1', domain: 'localhost', path: '/' }]);
  await page.goto('/#/statistikk');
  await expect(page.locator('#login')).toBeVisible();
  expect(logins).toBe(1);
  expect((await context.cookies()).find((c) => c.name === 'hn_innlogget')).toBeUndefined();
  // Hash-adressen man kom til, huskes til etter innloggingen
  expect(await page.evaluate(() => sessionStorage.getItem('flylogg.next'))).toBe('#/statistikk');
  await page.reload();
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('#login-dev')).toBeVisible();
  expect(logins).toBe(1);

  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('kristoffer', 'Test'))]);
  await expect(page.locator('#app')).toBeVisible();
  expect((await context.cookies()).find((c) => c.name === 'hn_innlogget')?.value).toBe('1');
  await Promise.all([page.waitForEvent('load'), page.locator('#logout').click()]);
  await expect(page.locator('#login')).toBeVisible();
  expect((await context.cookies()).find((c) => c.name === 'hn_innlogget')).toBeUndefined();
  expect(logins).toBe(1);
  expect(problems).toEqual([]);
});

// I drift ble flyfotoet i 3D grovere på deler av sporet: høydeflisene langs sporet fikk ulik skarphet, og noen fliser
// nær sporet ble grove. Kvadtreet skal gi samme skarphet langs hele sporet, innenfor budsjettet. Fordelingen er ren
// regning og testes her uten å tegne 3D, som er for tregt uten skjermkort.
test('3D: flyfotoet blir like skarpt langs hele sporet, også på lange turer', async ({ page }) => {
  await offline(page);
  await page.goto('/');
  await page.waitForFunction(() => window.load3D);
  await page.evaluate(() => load3D()); // 3D-koden hentes ellers først når den trengs
  const plan = (o) => page.evaluate(({ nx, ny, budget }) => {
    const ORIGIN = 20037508.342789244, z = 11, x0 = 1100, y0 = 560, x1 = x0 + nx - 1, y1 = y0 + ny - 1;
    const merc = (x, y, zz) => { const s = (2 * ORIGIN) / 2 ** zz; return [-ORIGIN + x * s, ORIGIN - y * s]; };
    const rect = (zl, x, y) => { const [ax, ay] = merc(x, y, zl), [bx, by] = merc(x + 1, y + 1, zl); return [ax, bx, -ay, -by]; };
    const res = (iz) => 156543.03 / 2 ** iz;
    // Et oppdiktet spor på skrå over hele området, fra hjørne til hjørne
    const [ax, ay] = merc(x0, y0, z), [bx, by] = merc(x1 + 1, y1 + 1, z), samples = [];
    for (let i = 0; i <= 2000; i++) { const t = 0.02 + (0.96 * i) / 2000; samples.push([ax + (bx - ax) * t, -(ay + (by - ay) * (0.1 + 0.8 * t)), 1]); }
    const p = View3D.planImagery({ z, x0, y0, x1, y1, zlMax: z + 4, rect, res, samples, budget, texLog: 4, izMax: 17 });
    const inside = (s, r) => s[0] >= r[0] && s[0] <= r[1] && s[1] >= r[2] && s[1] <= r[3];
    const zs = samples.map((s) => Math.max(...p.leaves.filter((l) => inside(s, l.r)).map((l) => l.iz)));
    return {
      used: p.used, tiles: p.leaves.reduce((a, l) => a + 4 ** (l.iz - l.zl), 0),
      cells: p.leaves.reduce((a, l) => a + 4 ** (z + 4 - l.zl), 0), allCells: nx * ny * 4 ** 4,
      min: Math.min(...zs), max: Math.max(...zs), sharpest: Math.max(...p.leaves.map((l) => l.iz)),
    };
  }, o);
  // Et lite område (48 km spor) og et stort (175 km spor), med budsjettet for PC og for mobil
  for (const o of [{ nx: 2, ny: 2, budget: 400, min: 15 }, { nx: 8, ny: 6, budget: 400, min: 13 }, { nx: 8, ny: 6, budget: 250, min: 12 }]) {
    const r = await plan(o);
    expect(r.used, 'innenfor budsjettet').toBeLessThanOrEqual(o.budget);
    expect(r.tiles, 'regnskapet stemmer med rutene').toBe(r.used);
    expect(r.cells, 'rutene dekker hele området uten hull eller overlapp').toBe(r.allCells);
    expect(r.max - r.min, 'samme skarphet langs sporet, høyst ett zoomnivå forskjell').toBeLessThanOrEqual(1);
    expect(r.max, 'ingen rute er skarpere enn sporet').toBe(r.sharpest);
    expect(r.min, 'sporet får mye skarpere bilder enn høydeflisene (zoom 11)').toBeGreaterThanOrEqual(o.min);
  }
});

test('forsiden henter ikke 3D-koden, og bare filene til 3D godtas som skriptadresse', async ({ page }) => {
  const problems = watch(page), got = [];
  page.on('request', (r) => { if (/\/vendor\/three\/|\/js\/view3d\.js/.test(r.url())) got.push(r.url()); });
  await offline(page);
  await page.goto('/');
  await expect(page.locator('#login')).toBeVisible();
  await page.waitForTimeout(2500); // også når siden har fått tid til å hente noe på forhånd
  expect(got).toEqual([]);
  expect(problems).toEqual([]);
  // Trusted Types: alle andre adresser stoppes, også andre filer fra egen opprinnelse og varianter av de tillatte
  const view3d = await page.evaluate(() => Safe.scripts3d.at(-1));
  expect(view3d).toMatch(/^v\/[0-9a-f]{12}\/js\/view3d\.js$/);
  const accepted = await page.evaluate((v) => [v, '/js/view3d.js', '/js/app.js', v + '?x', '//example.com/js/view3d.js', 'https://example.com/a.js', 'data:text/javascript,1']
    .filter((u) => { try { document.createElement('script').src = u; return true; } catch { return false; } }), view3d);
  expect(accepted).toEqual([view3d]);
});

test('skriftene kan ligge lenge i nettleseren, men stilarket som peker på dem, sjekkes hver gang', async ({ request }) => {
  const css = await request.get('/vendor/fonts/fonts.css');
  expect(css.headers()['cache-control']).toBe('no-cache');
  const urls = [...(await css.text()).matchAll(/url\(\.\/([^)]+)\)/g)].map((m) => m[1]);
  expect(urls.length).toBeGreaterThan(0);
  for (const u of urls) expect(u).toMatch(/\.woff2\?v=[0-9a-f]{10}$/);
  expect((await request.get('/vendor/fonts/' + urls[0])).headers()['cache-control']).toBe('public, max-age=31536000, immutable');
});

test('et nytt besøk henter ingen skript eller stilark på nytt, og en gammel adresse gir filen slik den er nå', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('#login')).toBeVisible();
  await page.goto('about:blank');
  await page.goto('/');
  await expect(page.locator('#login')).toBeVisible();
  // transferSize er 0 når nettleseren brukte sin egen kopi uten å spørre serveren
  const files = await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\.(js|css)$/.test(r.name)).map((r) => [new URL(r.name).pathname, r.transferSize]));
  expect(files.length).toBeGreaterThan(15);
  // Nivåmerket i menyen (konto/shell/) kommer fra den felles kontoen med kort hurtiglager, ikke fra v/<sum>/
  expect(files.filter(([p, n]) => !p.startsWith('/konto/shell/') && (n > 0 || !p.startsWith('/v/')))).toEqual([]);
  const app = files.find(([p]) => p.endsWith('/js/app.js'))[0], now = await request.get(app), old = await request.get('/v/000000000000/js/app.js'), none = await request.get('/v/000000000000/js/finnes-ikke.js');
  expect(now.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  expect([old.status(), old.headers()['cache-control'], (await old.text()) === (await now.text())]).toEqual([200, 'no-cache', true]);
  expect(old.headers()['content-security-policy']).toContain("default-src 'none'");
  expect([none.status(), none.headers()['cache-control']]).toEqual([404, 'no-store']);
  expect((await request.get('/')).headers()['cache-control']).toBe('no-cache');
});
