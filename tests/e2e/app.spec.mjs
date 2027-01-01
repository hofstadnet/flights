// Nettlesertester for kanttilfellene vi har truffet i drift: mange piloter i lufta, samme tur logget to ganger,
// annet startsted, lange turer, ufullstendige datoer og sider som forlates mens 3D-kartet bygges.
// Alle data er oppdiktede (fixtures.mjs). Kart- og høydefliser fra internett erstattes av ensfargede bilder.
import { test, expect } from '@playwright/test';
import { deflateSync, crc32 } from 'node:zlib';
import { DATE, FAR_DATE, scenario, farDay, igc } from './fixtures.mjs';
import { resetData } from './reset.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

// Ensfarget 256×256 PNG. Høydeflisene leser høyden fra fargen: rgb(131, 0, 0) gir 768 moh.
// Ensfarget PNG, eller med en funksjon (x, y) → [r, g, b] for hver piksel
function png(r, g, b) {
  const at = typeof r === 'function' ? r : () => [r, g, b];
  const raw = Buffer.concat(Array.from({ length: 256 }, (_, y) => {
    const row = Buffer.alloc(1 + 256 * 3);
    for (let x = 0; x < 256; x++) row.set(at(x, y), 1 + x * 3);
    return row;
  }));
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(256, 0); ihdr.writeUInt32BE(256, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const ELEV = png(131, 0, 0), IMG = png(90, 120, 80);

const S = scenario();
let page, problems = [];
const trackGets = []; // GET-forespørsler etter klubbspor, til testen av tursiden

// Alt som ikke går til den lokale serveren: bilder blir ensfargede fliser, resten svarer 404. Flisene kan leses av siden
// (CORS), slik topokartet kan.
// Da er testene uavhengige av nett, og siden må tåle at stedsnavn, luftrom o.l. mangler.
async function offline(p) {
  await p.route((url) => url.hostname !== 'localhost', (route) => {
    const u = route.request().url();
    if (route.request().resourceType() === 'image' || /\.png|tile\//.test(u)) return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: /hoyde\./.test(u) ? ELEV : IMG });
    return route.fulfill({ status: 404, body: '' });
  });
}

// Feil i konsollen og ukjente unntak samles, og hver test sjekker at det ikke kom noen.
function watch(p) {
  p.on('request', (r) => { if (r.method() === 'GET' && r.url().includes('/api/ext/tracks')) trackGets.push(r.url()); });
  p.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
}
async function noProblems() {
  const txt = await page.evaluate(() => document.getElementById('view').innerText);
  const odd = txt.match(/.{0,30}\b(NaN|undefined|Infinity)\b(?! [A-Z0-9]).{0,10}/);
  expect(odd ? odd[0] : null, 'rar tekst på siden').toBeNull();
  expect(problems, 'feil i konsollen').toEqual([]);
}
async function go(hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction(() => document.querySelector('#view') && !document.querySelector('#view').textContent.includes('Laster'), null, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(600);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  // Lett 3D: CI har ikke skjermkort, og fullt flyfoto tegnet i programvare låser siden i minutter
  await page.addInitScript(() => localStorage.setItem('lite3d', '1'));
  watch(page);
  await offline(page);
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  // Testinnlogging (bare lokalt). login() laster siden på nytt.
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store);
  // De andre pilotene og sporene deres, slik bokmerket lagrer dem
  await page.evaluate(async ({ pilots, flights, tracks }) => {
    await Store.ext.import(pilots, flights);
    for (const [id, k] of Object.entries(tracks)) await Store.ext.putTrack(id, k);
  }, { pilots: S.pilots, flights: S.flights, tracks: S.tracks });
  // Ved et nytt forsøk i CI ligger turene fra det første der fortsatt, og en kopi kan ikke lagres på nytt
  await page.evaluate(async () => { for (const f of await Store.allFlights()) if (f.own !== false) await Store.deleteFlight(f.id); });
  // En tur importert fra kilden uten dag i datoen
  await page.evaluate(() => Store.putFlight({ id: 'e2e-uten-dag', date: '2012-08-00', visibility: 'privat', category: 'PG', durationSec: 1800, source: 'ext' }));
  // Siden husker klubbdataene en stund, så last den på nytt etter at dataene er lagt inn
  await page.reload();
  await page.waitForFunction(() => window.Store);
});

test.beforeEach(() => { problems = []; });

test('importerer en lang tur fra en IGC-fil i Latin-1, og «Last ned spor» gir de samme bytene tilbake', async () => {
  // Noen instrumenter skriver Latin-1 (æøå i vingenavnet). Filen skal komme tilbake byte for byte, ellers stemmer ikke
  // signaturen i en signert IGC lenger.
  const original = Buffer.from(igc(S.mine, { glider: 'Testvinge Ø' }), 'latin1');
  await go('#/logg');
  await page.setInputFiles('#files', { name: '2025-07-15-test.igc', mimeType: 'application/octet-stream', buffer: original });
  await page.locator('#saveAll').click();
  await page.waitForFunction(() => location.hash.startsWith('#/tur/'));
  await expect(page.locator('#view h1')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#dl').click()]);
  const chunks = []; for await (const c of await dl.createReadStream()) chunks.push(c);
  expect(Buffer.concat(chunks).equals(original), 'samme bytene som ble lastet opp').toBe(true);
  await noProblems();
});

test('tursiden: 3D, mange piloter, dubletter og annet startsted', async () => {
  // Turen vises før de andre pilotene er analysert, og både 3D-kartet og pilotlista blir ferdige
  await page.waitForFunction(() => document.querySelector('#v3d canvas') && !document.getElementById('compwait'), null, { timeout: 180_000, polling: 1000 });
  const r = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.comp')].filter((c) => !c.hidden);
    const names = rows.map((c) => c.querySelector('b').textContent);
    return { names, checked: rows.filter((c) => c.querySelector('input').checked).length, note: document.getElementById('view').textContent.includes('de 8 som var nærmest deg') };
  });
  // Samme tur logget to ganger vises én gang
  expect(r.names.filter((n) => n.startsWith('Testpilot 27')).length).toBe(1);
  // Piloten som tok av et annet sted, er skjult av «Bare samme startsted»
  expect(r.names.some((n) => n.startsWith('Testpilot 26'))).toBe(false);
  expect(r.names.length).toBe(26); // pilot 1–25 og 27
  // Klubbsporene hentes samlet, og turen fem timer senere hentes ikke
  const far = S.flights.find((x) => x.pilotExtId === '800028').tripId;
  expect(trackGets.filter((u) => /\/api\/ext\/tracks\/\d/.test(u)), 'ett og ett spor').toEqual([]);
  expect(trackGets.length).toBeGreaterThan(0);
  expect(trackGets.some((u) => new URL(u).searchParams.get('ids').split(',').includes(far)), 'hentet turen fem timer senere').toBe(false);
  // Høyst 8 slås på automatisk, og det står hvorfor
  expect(r.checked).toBe(8);
  expect(r.note).toBe(true);
  // Turen mot de andre i lista: plassering blant 27 (pilotene i lista og deg)
  await expect(page.locator('.peers')).toContainText('Flytid');
  await expect(page.locator('.peers dd').first()).toContainText(/nr\. \d+ av 27/);
  await noProblems();
});

test('å forlate en tur mens 3D-kartet bygges, gir ingen feil', async () => {
  const id = await page.evaluate(() => location.hash.split('/')[2]);
  for (let i = 0; i < 3; i++) {
    await page.evaluate((h) => { location.hash = h; }, '#/oversikt');
    await page.waitForTimeout(200);
    await page.evaluate((h) => { location.hash = h; }, '#/tur/' + id);
    await page.waitForTimeout(300);
  }
  await page.waitForFunction(() => document.querySelector('#v3d canvas'), null, { timeout: 180_000, polling: 1000 });
  await page.waitForTimeout(3000);
  await noProblems();
});

// Kjøres før «alle pilotene», som slår alle av igjen til slutt: her er de 8 som ble valgt automatisk, på
test('på mobil er tallboksen og pilotlista i 3D kompakte', async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => document.getElementById('v3d').scrollIntoView({ block: 'center' }));
  await page.waitForFunction(() => document.querySelectorAll('#liveo .lo').length > 2, null, { timeout: 60_000, polling: 500 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => {
    const v = document.getElementById('v3d').getBoundingClientRect(), live = document.getElementById('live').getBoundingClientRect();
    const rows = [...document.querySelectorAll('#liveo .lo')].map((e) => e.getBoundingClientRect());
    return { live: live.height, row: Math.max(...rows.map((b) => b.height)), right: Math.max(...rows.map((b) => b.right)), vRight: v.right };
  });
  await page.screenshot({ path: 'test-results/mobil-3d.png' });
  expect(r.live, 'tallboksen er én linje').toBeLessThan(70);
  expect(r.row, 'hver pilot er én linje').toBeLessThan(26);
  expect(r.right, 'pilotlista går ikke utenfor kartet').toBeLessThanOrEqual(r.vRight + 1);
  await page.setViewportSize({ width: 1000, height: 700 });
  await noProblems();
});

test('3D tåler at alle pilotene slås på', async () => {
  await page.evaluate(() => { const a = document.getElementById('allc'); a.checked = true; a.dispatchEvent(new Event('change')); });
  await page.waitForFunction(() => document.querySelector('#v3d canvas') && !document.getElementById('v3d').textContent.includes('Henter terreng'), null, { timeout: 180_000, polling: 1000 });
  await page.evaluate(() => { const a = document.getElementById('allc'); a.checked = false; a.dispatchEvent(new Event('change')); });
  await page.waitForTimeout(2000);
  await noProblems();
});

test('to piloter slått på raskt etter hverandre gir bare ett 3D-kart', async () => {
  // Før: begge byggene ble ferdige, og det første 3D-kartet ble liggende i rammen og tegnet videre
  const built = () => page.waitForFunction(() => document.querySelector('#v3d canvas') && !document.querySelector('#v3d .v3d-status'), null, { timeout: 180_000, polling: 500 });
  await built();
  // whileLoading: den andre piloten slås på når det første bygget har begynt å hente terreng, ellers med en gang
  for (const whileLoading of [false, true]) {
    await page.evaluate(async (wait) => {
      const toggle = (name) => {
        const i = [...document.querySelectorAll('.comp')].find((x) => x.querySelector('b').textContent.trim() === name).querySelector('input');
        i.checked = !i.checked; i.dispatchEvent(new Event('change'));
      };
      const loading = new Promise((res) => {
        const mo = new MutationObserver(() => { if (document.querySelector('#v3d .v3d-status')) { mo.disconnect(); res(); } });
        mo.observe(document.getElementById('v3d'), { childList: true });
      });
      toggle('Testpilot 2');
      if (wait) await loading;
      toggle('Testpilot 3');
    }, whileLoading);
    await built();
    await page.waitForTimeout(1000);
    expect(await page.locator('#v3d canvas').count(), whileLoading ? 'mens terrenget hentes' : 'med en gang').toBe(1);
  }
  await noProblems();
});

test('avspillingen går til den siste viste piloten har landet', async () => {
  // Testpilot 1 lander etter turen min
  await page.evaluate(() => {
    const c = [...document.querySelectorAll('.comp')].find((x) => /^Testpilot 1$/.test(x.querySelector('b').textContent.trim()));
    document.querySelectorAll('.comp input').forEach((i) => { if (i.checked) { i.checked = false; i.dispatchEvent(new Event('change')); } });
    const i = c.querySelector('input'); i.checked = true; i.dispatchEvent(new Event('change'));
  });
  await page.waitForFunction(() => document.querySelector('#v3d canvas'), null, { timeout: 180_000, polling: 500 });
  await page.selectOption('#spd', '400');
  await page.locator('#play').click();
  await page.waitForFunction(() => document.getElementById('live').textContent.includes('landet'), null, { timeout: 90_000, polling: 200 });
  await page.waitForFunction(() => document.getElementById('play').textContent === '▶', null, { timeout: 90_000, polling: 500 });
  await noProblems();
});

test('høydegrafen kan dras forbi landingen mens en annen pilot er i lufta', async () => {
  // Fortsetter fra testen over: Testpilot 1 er valgt og lander etter turen min
  const box = await page.locator('#baro').boundingBox();
  await page.mouse.move(box.x + box.width - 14, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.up();
  const r = await page.evaluate(() => ({ live: document.getElementById('live').textContent, agl: document.querySelectorAll('#liveo .agl').length }));
  expect(r.live, 'klokka står etter landingen').toContain('landet');
  expect(r.agl, 'piloten i lufta har høyde over bakken').toBeGreaterThan(0);
  // «Følg» har bare pilotene som vises: fritt kamera, meg og Testpilot 1
  const follow = await page.evaluate(() => [...document.querySelectorAll('#follow option')].map((o) => o.textContent));
  expect(follow, 'bare de viste pilotene kan følges').toEqual(['Fritt kamera', expect.stringMatching(/^Følg /), 'Følg Testpilot 1']);
  await noProblems();
});

test('uten høydefliser viser 3D ingen høyde over bakken, og sier at terrengdata mangler', async () => {
  // Før: en manglende høydeflis ble lest som −32 768 moh., og tallboksen viste over 33 000 m over bakken
  const id = await page.evaluate(() => location.hash.split('/')[2]);
  await page.route(/hoyde\./, (route) => route.fulfill({ status: 404, body: '' }));
  // Ny side: ellers kan nettleseren bruke høydeflisene fra de forrige testene uten å spørre nettet (bilder som er lastet
  // i samme side, gjenbrukes til de blir ryddet bort), og da kommer ikke 404-svarene fram
  await page.reload();
  await page.waitForFunction(() => window.Store);
  await go('#/tur/' + id);
  // Siden kan bygge 3D på nytt når de andre pilotene er hentet, så tallboksen leses til den har svaret
  const read = () => page.evaluate(() => {
    const cell = [...document.querySelectorAll('#live > div')].find((d) => d.textContent.includes('over bakken'));
    return cell ? { agl: cell.querySelector('b').textContent, v3d: document.getElementById('v3d').textContent, others: document.querySelectorAll('#liveo .agl').length } : null;
  });
  // Høyde over bakken er ukjent, 3D sier at terrengdata mangler, og de andre pilotene får ingen høyde over bakken heller
  await expect.poll(read, { timeout: 180_000, intervals: [1000] }).toEqual({ agl: '–', v3d: expect.stringContaining('Terrengdata mangler'), others: 0 });
  await page.unroute(/hoyde\./);
  await noProblems();
});

test('fullskjerm uten menyer: liten avspiller med spoling, og menyene kan hentes fram igjen', async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator('.viz .fsbtn').click();
  // Smal skjerm: bare kartet er standard
  await page.waitForFunction(() => document.querySelector('.viz').classList.contains('bare'), null, { timeout: 10_000 });
  const r = await page.evaluate(() => {
    const hud = document.querySelector('.fs-hud').getBoundingClientRect(), body = document.querySelector('.viz-body').getBoundingClientRect();
    return { hud: hud.height, tabs: getComputedStyle(document.querySelector('.viz-tabs')).display, body: body.height, vh: window.innerHeight };
  });
  expect(r.tabs, 'menylinja er skjult').toBe('none');
  expect(r.hud, 'avspilleren er én linje').toBeLessThan(60);
  expect(r.body, 'kartet fyller nesten hele skjermen').toBeGreaterThan(r.vh * 0.9);
  // Spol til midten og videre med piltasten
  await page.locator('.fs-hud .hud-seek').fill('500');
  const t1 = await page.evaluate(() => document.querySelector('.fs-hud .hud-time')?.textContent || document.getElementById('live').textContent);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  const v = await page.evaluate(() => +document.querySelector('.fs-hud .hud-seek').value);
  expect(v, 'piltasten spoler fram').toBeGreaterThan(500);
  expect(t1).toBeTruthy();
  await page.screenshot({ path: 'test-results/mobil-fullskjerm.png' });
  // Menyene tilbake, og lukk fullskjermen
  await page.locator('.fs-hud .btn', { hasText: '☰' }).click();
  await page.waitForFunction(() => !document.querySelector('.viz').classList.contains('bare'));
  await page.locator('.viz .fsbtn').click();
  await page.waitForFunction(() => !document.querySelector('.viz').classList.contains('pseudo-fs') && !document.fullscreenElement);
  await page.setViewportSize({ width: 1000, height: 700 });
  await noProblems();
});

// Feil i drift (iPad, fullskjerm): pilotlista lå oppå tallboksen når menyene var skjult, og menylinja måtte dras
// sidelengs. Nå står lista alltid under boksen, og valgene går bak «Visning» når linja ikke får plass.
test('fullskjerm på iPad: pilotlista dekker ikke tallboksen, og menylinja får plass uten å dras', async () => {
  const overlap = () => page.evaluate(() => {
    const live = document.getElementById('live').getBoundingClientRect(), tabs = document.querySelector('.viz-tabs');
    const rows = [...document.querySelectorAll('#liveo .lo')].map((e) => e.getBoundingClientRect()).filter((b) => b.height > 0);
    return { rows: rows.length, hit: rows.some((b) => b.top < live.bottom - 1 && b.bottom > live.top && b.left < live.right && b.right > live.left),
      scroll: getComputedStyle(tabs).display === 'none' ? 0 : tabs.scrollWidth - tabs.clientWidth,
      // Feil i drift: farten manglet på min egen rad. Alle i lufta har fart, også jeg.
      noSpeed: [...document.querySelectorAll('#liveo .lo')].filter((e) => !e.querySelector('.muted') && !/\d km\/t/.test(e.textContent)).map((e) => e.querySelector('b').textContent),
      ground: [...document.querySelectorAll('#liveo .lo .muted')].map((e) => e.textContent).filter((x) => !/^(gjør seg klar · )?starter \d\d:\d\d$|^landet \d\d:\d\d$/.test(x)) };
  });
  for (const [width, height] of [[1180, 820], [1366, 1024], [820, 1180], [844, 390], [1000, 700]]) {
    await page.setViewportSize({ width, height });
    await page.locator('.viz .fsbtn').click();
    await page.waitForFunction(() => document.querySelector('.viz').classList.contains('pseudo-fs') || document.fullscreenElement);
    for (const bare of [false, true]) {
      await page.evaluate((b) => { const v = document.querySelector('.viz'); if (v.classList.contains('bare') !== b) v.querySelector('.barebtn').click(); }, bare);
      await page.waitForTimeout(400);
      const r = await overlap();
      expect(r.rows, `${width}×${height}: pilotlista vises`).toBeGreaterThan(1);
      expect(r.hit, `${width}×${height}${bare ? ' uten menyer' : ''}: pilotlista dekker ikke tallboksen`).toBe(false);
      expect(r.scroll, `${width}×${height}: menylinja må ikke dras sidelengs`).toBeLessThanOrEqual(1);
      expect(r.noSpeed, 'alle i lufta har fart i lista').toEqual([]);
      expect(r.ground, 'piloter som ikke er i lufta, står med når de starter eller landet').toEqual([]);
      await page.screenshot({ path: `test-results/fullskjerm-${width}x${height}${bare ? '-bare' : ''}.png` });
    }
    // Visning åpner valgene under linja, fortsatt uten sidelengs rulling
    if (await page.locator('.viz .vizoptbtn').isVisible()) {
      await page.evaluate(() => { const v = document.querySelector('.viz'); if (v.classList.contains('bare')) v.querySelector('.barebtn').click(); });
      await page.locator('.viz .vizoptbtn').click();
      await expect(page.locator('#vizopts #follow')).toBeVisible();
      expect((await overlap()).scroll, `${width}×${height}: åpne valg gir ingen sidelengs rulling`).toBeLessThanOrEqual(1);
      await page.locator('.viz .vizoptbtn').click();
    }
    await page.evaluate(() => document.querySelector('.viz .fsbtn').click());
    await page.waitForFunction(() => !document.querySelector('.viz').classList.contains('pseudo-fs') && !document.fullscreenElement);
    const r = await overlap();
    expect(r.hit, `${width}×${height} uten fullskjerm: pilotlista dekker ikke tallboksen`).toBe(false);
  }
  await page.evaluate(() => localStorage.removeItem('flylogg.fsBare'));
  await page.setViewportSize({ width: 1000, height: 700 });
  await noProblems();
});

test('musehjulet over 3D ruller siden, og zoomer bare med Ctrl', async () => {
  await page.evaluate(() => document.getElementById('v3d').scrollIntoView({ block: 'start' }));
  const b = await page.locator('#v3d').boundingBox();
  // Venstre del av 3D: pilotlista kan ligge over høyre halvdel, avhengig av hvor mange som er i lufta
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height / 2);
  const y0 = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 400);
  // Hintet vises i 1,2 s etter hendelsen, så det sjekkes først. Selve rullingen kan komme sent mens 3D bygges på en
  // travel maskin, så den ventes på i stedet for en fast pause.
  await expect(page.locator('.wheel-hint.on')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => scrollY), { message: 'siden rullet' }).toBeGreaterThan(y0);
  await noProblems();
});

test('kartfanen viser de andre pilotene', async () => {
  await page.evaluate(() => document.querySelector('.viz-tabs [data-v="map"]').click());
  await page.waitForFunction(() => document.querySelector('#map.leaflet-container') && document.querySelectorAll('#map path').length > 1, null, { timeout: 120_000, polling: 1000 });
  await page.waitForTimeout(1500);
  await noProblems();
});

test('Ctrl holdt inne over kartet zoomer kartet, ikke siden, også når hjulet kommer uten Ctrl', async () => {
  // Noen mus sender hjulet uten Ctrl selv om tasten holdes, eller gjør Ctrl+hjul om til Ctrl+minus
  await page.evaluate(() => document.getElementById('map').scrollIntoView({ block: 'center' }));
  const b = await page.locator('#map').boundingBox();
  // Venstre del av kartet: lista over pilotene i lufta kan ligge over midten, avhengig av hvor langt avspillingen har
  // kommet, og da traff hjulet lista i stedet for kartet
  const at = { x: b.x + b.width * 0.2, y: b.y + b.height / 2 };
  await page.mouse.move(at.x, at.y);
  const zoom = () => page.evaluate(() => document.querySelector('#map .leaflet-proxy')?.style.transform);
  const z0 = await zoom();
  await page.keyboard.down('Control');
  const r = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    const w = new WheelEvent('wheel', { deltaY: -300, clientX: x, clientY: y, bubbles: true, cancelable: true });
    el.dispatchEvent(w);
    const k = new KeyboardEvent('keydown', { key: '-', ctrlKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(k);
    return { wheel: w.defaultPrevented, key: k.defaultPrevented, hint: !!document.querySelector('#map .wheel-hint.on, .viz-body > .wheel-hint.on') };
  }, at);
  await page.keyboard.up('Control');
  expect(r.wheel, 'siden zoomer ikke').toBe(true);
  expect(r.key, 'Ctrl+minus zoomer ikke siden').toBe(true);
  expect(r.hint, 'ingen beskjed om å holde Ctrl').toBe(false);
  await expect.poll(zoom, { message: 'kartet zoomet' }).not.toBe(z0);
  // Zoomanimasjonen ferdig før neste test bytter side
  await page.waitForFunction(() => !document.querySelector('#map.leaflet-zoom-anim'));
  await page.waitForTimeout(500);
  await noProblems();
});

for (const [name, hash] of [
  ['oversikt', '#/oversikt'], ['turer', '#/turer'], ['oversikt for alle år', '#/oversikt/alle'], ['utvikling', '#/utvikling'], ['utstyr', '#/utstyr'],
  ['dagsvisning', '#/dag/' + DATE], ['piloter', '#/piloter'], ['klubb', '#/klubb'], ['flysteder', '#/flysteder'], ['innstillinger', '#/innstillinger'],
  ['konkurranser', '#/konkurranser'],
]) {
  test(`siden ${name} åpner uten feil`, async () => {
    await go(hash);
    await expect(page.locator('#view h1').first()).toBeVisible();
    await page.waitForTimeout(1500);
    await noProblems();
  });
}

test('statistikken er fordelt på oversikten, turlista og utviklingen', async () => {
  // Gamle lenker til statistikken går til oversikten for samme år
  await go('#/statistikk/2025');
  await page.waitForFunction(() => location.hash === '#/oversikt/2025');
  await expect(page.locator('#ovp')).toHaveValue('2025');
  await expect(page.locator('#recs .rec').first()).toBeVisible();
  await expect(page.locator('#dist svg')).toBeVisible();
  // Veien videre til det samme for klubben og alle, for samme år
  await expect(page.locator('#ovmore a[href="#/klubb/2025"]')).toBeVisible();
  await expect(page.locator('#ovmore a[href="#/utvikling/all?vis=alle"]')).toBeVisible();
  // Rekordene vises på én rad til de foldes ut
  const before = await page.locator('#recs').evaluate((e) => e.offsetHeight);
  await page.locator('#recall').click();
  expect(await page.locator('#recs').evaluate((e) => e.offsetHeight)).toBeGreaterThanOrEqual(before);
  // Turlista: sammendrag per år, og et klikk på året viser turene det året
  await go('#/turer');
  await page.locator('#grp button[data-v="aar"]').click();
  await expect(page.locator('#list tr[data-gv="2025"]')).toBeVisible();
  await page.locator('#list tr[data-gv="2025"]').click();
  await expect(page.locator('#fy')).toHaveValue('2025');
  await expect(page.locator('#list tr[data-href]').first()).toBeVisible();
  await page.evaluate(() => Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), flightGroup: 'tur' }));
  // Utviklingen har grafene over tid
  await go('#/utvikling/all');
  await expect(page.locator('.trends')).toBeVisible();
  await noProblems();
});

test('dagsvisningen tegner 3D med alle pilotene samme dag', async () => {
  await go('#/dag/' + DATE);
  await page.waitForFunction(() => document.querySelector('#v3d canvas'), null, { timeout: 180_000, polling: 1000 });
  await page.waitForTimeout(3000);
  await noProblems();
});

test('dagsvisningen kan vise én pilot, og utvalget står i adressen', async () => {
  const before = await page.locator('.daytbl tbody tr').count();
  await page.selectOption('#dpilot', 'Testpilot 1');
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll('.daytbl tbody tr td:nth-child(2) b')];
    return location.hash.includes('pilot=') && b.length > 0 && b.every((x) => x.textContent === 'Testpilot 1');
  }, null, { timeout: 120_000, polling: 500 });
  const names = await page.locator('.daytbl tbody tr td:nth-child(2) b').allTextContents();
  expect(names.length, 'færre turer enn før').toBeLessThan(before);
  expect(new Set(names), 'bare den valgte piloten').toEqual(new Set(['Testpilot 1']));
  await noProblems();
});

test('en samling over flere dager viser pilotene, dagene og termikken, og bare for den som lagde den', async () => {
  await go('#/samlinger?fra=' + DATE);
  await expect(page.locator('#gform [name="from"]')).toHaveValue(DATE);
  await page.fill('#gform [name="gname"]', 'Testcamp');
  await page.fill('#gform [name="to"]', '2025-07-17');
  await page.locator('#gform button.primary').click();
  await page.waitForFunction(() => location.hash.startsWith('#/samling/g-'));
  await page.waitForSelector('.gtbl tbody tr', { timeout: 180_000 });
  // Klubbpilotene fra kilden er med, og termikken fra sporene står på kartet
  await expect(page.locator('.gtbl tbody')).toContainText('Testpilot 1');
  expect(await page.locator('.gtbl tbody tr').count()).toBeGreaterThan(5);
  await expect(page.locator('#view')).toContainText(/\d+ termikker fra \d+ piloter/);
  await expect(page.locator('#gmap')).toBeVisible();
  // Notatet lagres i innstillingene, og samlingen står i lista
  await page.fill('#gnotes', 'Læringspunkt fra testen');
  await page.locator('#gsave').click();
  await page.waitForFunction(() => (Store.LS.get('prefs', {}).gatherings || []).some((g) => g.notes === 'Læringspunkt fra testen'));
  await go('#/samlinger');
  await expect(page.locator('#view')).toContainText('Testcamp');
  await noProblems();
  // Rydd bort, så de andre testene ser innstillingene som før
  await page.evaluate(() => Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), gatherings: [] }));
});

test('dagsvisningen med turer langt fra hverandre viser ett område om gangen i 3D', async () => {
  // Før: 3D prøvde å dekke flere verdensdeler med ett terrengkart og viste ingenting, et klikk på en pilot et annet
  // sted gjorde ingenting, og kartet var blankt utenfor Norge.
  await page.evaluate(async ({ pilots, flights, tracks }) => {
    await Store.ext.import(pilots, flights);
    for (const [id, k] of Object.entries(tracks)) await Store.ext.putTrack(id, k);
  }, farDay());
  await page.reload(); // siden husker klubbdataene en stund
  await page.waitForFunction(() => window.Store);
  await go(`#/dag/${FAR_DATE}?omr=alle`);
  const built = () => page.waitForFunction(() => document.querySelectorAll('#v3d canvas').length === 1 && !document.querySelector('#v3d .v3d-status'), null, { timeout: 180_000, polling: 500 });
  await built();
  // Området med flest turer først. Navnet kan være et eget startsted fra en tidligere test, så sjekk det andre stedet.
  const note = page.locator('#area3d');
  await expect(note).toContainText('3D viser bare området rundt');
  await expect(note).not.toContainText('Fjern teststart');
  // Piloten på det andre stedet flyr fem timer senere: klokka hopper til avgangen, og 3D bygges der
  await page.locator('#liveo [data-follow]', { hasText: 'Testpilot 35' }).first().click();
  await expect(note).toContainText('området rundt Fjern teststart');
  await built();
  await expect(page.locator('#liveo .lo.following')).toContainText('Testpilot 35');
  // Begge pilotene der er i lufta, de tre i Norge har landet
  await expect(page.locator('#live')).toContainText('2 av 5');
  // Kartet zoomer til piloten, og topokartet har fliser fra verdenskartet utenfor området til topokartet
  const hosts = () => page.evaluate(() => [...document.querySelectorAll('#map .leaflet-tile img, #map img.leaflet-tile')].map((i) => new URL(i.src).hostname));
  await page.locator('.viz-tabs [data-v="map"]').click();
  await expect.poll(hosts, { timeout: 20_000 }).toContain('verden.example.invalid');
  expect(await hosts()).not.toContain('topo.example.invalid');
  // Tilbake til en pilot i Norge: topokartet, og 3D bygges der igjen
  await page.locator('#liveo [data-follow]', { hasText: 'Testpilot 31' }).first().click();
  await expect(note).not.toContainText('Fjern teststart');
  await expect.poll(hosts, { timeout: 20_000 }).toContain('topo.example.invalid');
  await page.locator('.viz-tabs [data-v="3d"]').click();
  await built();
  await noProblems();
});

test('3D sier fra i stedet for å henge når området er for stort', async () => {
  const r = await page.evaluate(async () => {
    await load3D();
    const div = document.createElement('div');
    document.body.append(div);
    const points = [{ t: 0, lat: 60, lon: 10, alt: 1000 }, { t: 1000, lat: -40, lon: -70, alt: 1000 }];
    const v = await View3D.create(div, { points, takeoffIdx: 0, landingIdx: 1, thermals: [] }, { lite: true });
    const msg = div.textContent;
    div.remove();
    return { none: v === null, msg };
  });
  expect(r.none).toBe(true);
  expect(r.msg).toContain('for stort');
  await noProblems();
});

// Svarer først etter en pause, så siden kan forlates mens den venter
const slowly = (ms, body) => async (route) => { await new Promise((r) => setTimeout(r, ms)); await route.fulfill({ status: 200, contentType: 'application/json', body }).catch(() => {}); };

test('å forlate tursiden eller dagen mens luftrommet hentes, gir ingen feil', async () => {
  // 3D venter på luftrommet før det leser bryterne. Siden forlates i mellomtiden, og bryterne finnes da ikke lenger.
  await page.route('**/api/airspace?*', slowly(4000, '{"features":[]}'));
  await page.reload(); // tømmer mellomlageret for luftrom
  await page.waitForFunction(() => window.Store);
  const id = await page.evaluate(async () => (await Store.allFlights()).find((f) => f.track && f.own !== false)?.id);
  for (const h of ['#/tur/' + id, '#/dag/' + DATE]) {
    problems = [];
    await page.evaluate((x) => { location.hash = x; }, h);
    await page.waitForFunction(() => document.getElementById('v3d'), null, { timeout: 120_000, polling: 200 });
    await page.evaluate(() => { location.hash = '#/innstillinger'; });
    await page.waitForTimeout(5000);
    await noProblems();
  }
  await page.unroute('**/api/airspace?*');
});

// 3D-koden er stor og hentes først når den trengs (js/load3d.js)
const code3d = (u) => /\/vendor\/three\/|\/js\/view3d\.js/.test(u);
const myTrip = () => page.evaluate(async () => (await Store.allFlights()).find((f) => f.track && f.own !== false).id);

test('Oversikt henter ikke 3D-koden, og en tur henter den og viser 3D', async () => {
  const got = [], add = (r) => { if (code3d(r.url())) got.push(new URL(r.url()).pathname); };
  page.on('request', add);
  await page.evaluate(() => { location.hash = '#/oversikt'; });
  await page.reload();
  await expect(page.locator('#view h1')).toBeVisible();
  await page.waitForTimeout(2500); // også når siden har fått tid til å hente noe på forhånd
  expect(got).toEqual([]);
  expect(await page.evaluate(() => typeof window.THREE)).toBe('undefined');
  await go('#/tur/' + await myTrip());
  await page.waitForFunction(() => document.querySelector('#v3d canvas'), null, { timeout: 180_000, polling: 1000 });
  expect([...new Set(got)].length, 'alle filene til 3D').toBe(8);
  // Koden kjøres bare én gang, også når flere ber om den
  expect(await page.evaluate(async () => { const t = window.THREE; await Promise.all([load3D(), load3D()]); return window.THREE === t; })).toBe(true);
  page.off('request', add);
  await noProblems();
});

test('får siden ikke hentet 3D-koden, sier den fra, resten virker, og «Prøv igjen» henter den', async () => {
  const id = await myTrip();
  await page.evaluate(() => { location.hash = '#/oversikt'; });
  await page.reload();
  await page.waitForFunction(() => window.Store && document.querySelector('#view h1'));
  // Midt i rekka, så noen av filene alt er kjørt når det stopper
  await page.route('**/vendor/three/LineMaterial.js', (r) => r.abort());
  await go('#/tur/' + id);
  const msg = page.locator('#v3d .v3d-status');
  await expect(msg).toContainText('Fikk ikke hentet 3D-visningen');
  await expect(page.locator('#compwait')).toHaveCount(0, { timeout: 120_000 });
  await expect(msg).toHaveCount(1);
  // Kartet trenger ikke 3D-koden
  await page.locator('.viz-tabs [data-v="map"]').click();
  await expect(page.locator('#map .leaflet-overlay-pane path').first()).toBeAttached();
  await page.locator('.viz-tabs [data-v="3d"]').click();
  await page.unroute('**/vendor/three/LineMaterial.js');
  await msg.getByRole('button', { name: 'Prøv igjen' }).click();
  await page.waitForFunction(() => document.querySelector('#v3d canvas'), null, { timeout: 180_000, polling: 1000 });
  await expect(msg.getByRole('button')).toHaveCount(0);
  await noProblems();
});

test('å forlate turen mens 3D-koden hentes, tegner ingenting på neste side', async () => {
  const id = await myTrip();
  await page.evaluate(() => { location.hash = '#/oversikt'; });
  await page.reload();
  await page.waitForFunction(() => window.Store && document.querySelector('#view h1'));
  await page.route('**/js/view3d.js', async (r) => { await new Promise((x) => setTimeout(x, 4000)); await r.continue().catch(() => {}); });
  await go('#/tur/' + id);
  await expect(page.locator('#v3d .v3d-status')).toContainText('Henter 3D');
  await go('#/innstillinger');
  await page.waitForFunction(() => window.View3D, null, { timeout: 30_000 });
  await page.waitForTimeout(1000);
  await expect(page.locator('#view canvas')).toHaveCount(0);
  await expect(page.locator('.v3d-status')).toHaveCount(0);
  await page.unroute('**/js/view3d.js');
  await noProblems();
});

// I drift vokste minnet for hvert besøk: siden som var forlatt, ble holdt fast av lyttere og delte 3D-objekter
test('sidene slippes fra minnet når de forlates', async () => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const listeners = async () => {
    await page.waitForTimeout(1000);
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSEventListeners').value;
  };
  const id = await myTrip();
  for (const h of ['#/tur/' + id, '#/dag/' + DATE, '#/flysteder']) {
    const visit = async () => {
      await go(h);
      if (h !== '#/flysteder') await page.waitForFunction(() => document.querySelector('#v3d canvas') && !document.getElementById('compwait'), null, { timeout: 180_000, polling: 500 });
      await go('#/innstillinger');
    };
    await visit();
    const first = await listeners();
    await visit(); await visit();
    expect(await listeners() - first, `lyttere som ble igjen etter to besøk til på ${h}`).toBeLessThan(20);
  }
  await cdp.detach();
  await noProblems();
});

test('en side som forlates mens den laster, tegner ikke over den neste', async () => {
  // Sporet kommer først etter 3 s. Innstillinger åpnes før det og skal bli stående når tursiden er ferdig med å laste.
  await page.route('**/api/tracks/**', async (route) => { await new Promise((r) => setTimeout(r, 3000)); await route.continue().catch(() => {}); });
  await page.reload(); // tømmer mellomlageret for analysen
  await page.waitForFunction(() => window.Store);
  const id = await page.evaluate(async () => (await Store.allFlights()).find((f) => f.track && f.own !== false)?.id);
  // Alle overskriftene siden viser underveis, ikke bare den siste: Innstillinger kan selv bruke litt tid
  await page.evaluate(() => {
    const v = document.getElementById('view'); window.e2eSeen = new Set();
    new MutationObserver(() => { const h = v.querySelector('h1'); if (h) window.e2eSeen.add(h.textContent); }).observe(v, { childList: true, subtree: true });
  });
  await page.evaluate((x) => { location.hash = x; }, '#/tur/' + id);
  await page.waitForTimeout(500);
  await page.evaluate(() => { location.hash = '#/innstillinger'; });
  await page.waitForTimeout(8000);
  await expect(page.locator('#view h1').first()).toHaveText('Innstillinger i Flylogg');
  expect(await page.evaluate(() => [...window.e2eSeen].filter((t) => t !== 'Innstillinger i Flylogg')), 'tursiden tegnet over Innstillinger').toEqual([]);
  await noProblems();
  await page.unroute('**/api/tracks/**');
});

test('klubbene fra kilde.example.invalid: velg klubber og se pilotene i én klubb', async () => {
  // Oppdiktede sider i samme form som kilden: lista over klubbene og to klubber med piloter
  const catalogue = `<html><head><title>Turkilde - Pilots/Clubs - Norway</title></head><body><table>
    <tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=901'>Testdal Paragliderklubb</a></td><td bgcolor='white'>12</td></tr>
    <tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=902'>Prøvefjell Hangklubb</a></td><td bgcolor='white'>3</td></tr>
    </table></body></html>`;
  const club = (name, pilots) => `<html><head><title>Turkilde - Pilots/Clubs - Norway - ${name}</title></head><body><table>
    ${pilots.map(([u, n]) => `<tr><td><a href='?l=1&a=28&user_id=${u}'>${n}</a></td></tr>`).join('')}</table></body></html>`;
  await page.evaluate(async (x) => {
    await Store.ext.page({ kind: 'clubs', countryId: '160', html: x.catalogue });
    await Store.ext.page({ kind: 'club', club: '901', html: x.a });
    await Store.ext.page({ kind: 'club', club: '902', html: x.b });
  }, { catalogue, a: club('Testdal Paragliderklubb', [['9101', 'Testpilot En'], ['9102', 'Testpilot To']]), b: club('Prøvefjell Hangklubb', [['9201', 'Testpilot Tre']]) });

  // Innstillinger › bokmerket: klubbene i en tabell, og et valg lagres med en gang
  await go('#/kilde');
  await expect(page.locator('#flclubs tr[data-name]')).toHaveCount(2);
  await page.locator('[data-flc="901"]').click();
  await expect.poll(() => page.evaluate(async () => (await Store.ext.clubs()).filter((c) => c.harvest).map((c) => c.id))).toEqual(['901']);
  await expect(page.locator('#flclubn')).toContainText('1 klubb valgt');
  await page.locator('#flclubq').fill('prøve');
  await expect(page.locator('#flclubs tr[data-name]:visible')).toHaveCount(1);

  // «Velg alle» velger bare klubbene søket viser, og «Fjern alle» uten søk fjerner alle valgene
  const harvested = () => page.evaluate(async () => (await Store.ext.clubs()).filter((c) => c.harvest).map((c) => c.id).sort());
  page.once('dialog', (d) => d.accept());
  await page.locator('#flcall').click();
  await expect.poll(harvested).toEqual(['901', '902']);
  await expect(page.locator('#flclubq')).toHaveValue('prøve');
  await page.locator('#flclubq').fill('');
  page.once('dialog', (d) => d.accept());
  await page.locator('#flcnone').click();
  await expect.poll(harvested).toEqual([]);
  await expect(page.locator('#flclubn')).toContainText('Ingen klubber valgt');

  // Klubber i et annet land: Testpilot To er også med i en svensk klubb. Piloten står i begge klubbene, men telles én gang.
  await page.evaluate(async (x) => {
    await Store.ext.page({ kind: 'clubs', countryId: '203', html: x.catalogue });
    await Store.ext.page({ kind: 'club', club: '903', html: x.c });
  }, { catalogue: `<html><head><title>Turkilde - Pilots/Clubs - Sweden</title></head><body><table>
    <tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=203&a=26&club_id=903'>Provberget Skärmflygklubb</a></td><td bgcolor='white'>7</td></tr></table></body></html>`,
  c: club('Provberget Skärmflygklubb', [['9102', 'Testpilot To']]) });
  const counts = () => page.evaluate(async () => Object.fromEntries((await Store.ext.clubs()).map((c) => [c.id, c.pilots])));
  await expect.poll(counts).toEqual({ 901: 2, 902: 1, 903: 1 });
  await go('#/oversikt');
  await go('#/kilde');
  await expect(page.locator('#flclubs tr[data-name]')).toHaveCount(3);
  await expect(page.locator('#flclubs tr', { hasText: 'Provberget' })).toContainText('Sverige');
  await page.locator('#flcland').selectOption('203');
  await expect(page.locator('#flclubs tr[data-name]:visible')).toHaveCount(1);
  // Landene for klubblista: Norge som standard, og et land til lagres i innstillingene
  await expect(page.locator('#flcountries summary')).toHaveText('Klubblista hentes fra: Norge');
  await page.locator('#flcountries summary').click();
  await page.locator('[data-flland="203"]').check();
  await expect.poll(() => page.evaluate(() => Store.LS.get('prefs', {}).flClubCountries)).toEqual(['160', '203']);
  await go('#/klubbpiloter?klubb=903');
  await expect(page.locator('#view table.tbl a[href^="#/klubbpiloter/"]')).toHaveText(['Testpilot To']);
  await go('#/klubbpiloter?klubb=');
  await expect(page.locator('#view .kpi').first()).toContainText('Piloter3');
  await expect(page.locator('#view table.tbl tr', { hasText: 'Testpilot To' })).toContainText(', ');
  await page.evaluate(() => Store.LS.save('prefs', { ...Store.LS.get('prefs', {}), flClubCountries: ['160'] }));

  // Klubbpiloter: pilotene i én klubb, med kortnavnet, og valget av klubb øverst
  const short = await page.evaluate(async () => (await Store.ext.clubs()).find((c) => c.id === '901').short);
  await go('#/klubbpiloter?klubb=901');
  // Rekkefølgen følger antall turer, som er likt her, så navnene sammenlignes sortert
  await expect.poll(async () => (await page.locator('#view table.tbl a[href^="#/klubbpiloter/"]').allInnerTexts()).sort()).toEqual(['Testpilot En', 'Testpilot To']);
  await expect(page.locator('#view table.tbl tr', { hasText: 'Testpilot En' })).toContainText(short);
  await page.locator('#xclub').selectOption('902');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/klubbpiloter?klubb=902');
  await expect(page.locator('#view table.tbl a[href^="#/klubbpiloter/"]')).toHaveText(['Testpilot Tre']);

  // Søk i pilotlista, og flystedene til klubben på Flysteder
  await go('#/klubbpiloter?klubb=901');
  await page.locator('#psq').fill('to');
  await expect(page.locator('tr[data-pname]:visible')).toHaveCount(1);
  await expect(page.locator('tr[data-pname]:visible')).toContainText('Testpilot To');
  await page.locator('#cview [data-v="år"]').click();
  await expect(page.locator('#view h2', { hasText: 'Startsteder per år' })).toBeVisible();
  await go('#/flysteder?klubb=901');
  await expect(page.locator('#swho')).toBeVisible();
  await expect(page.locator('#swho')).toHaveValue('c:901');
  await expect(page.locator('#sf [data-sf="mine"]')).toHaveText('Der det er fløyet');
  await page.locator('#swho').selectOption('meg');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/flysteder');
  await noProblems();
  await page.evaluate(() => Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), extClub: '' }));
});

// Feltet heter ikke «name»: DOMPurify fjerner name="name" i skjemaer, og da kom navnet aldri med
test('klubbpiloter: tall for et år og en klasse, sortering og en oversikt per pilot', async () => {
  // Oppdiktede piloter med turer i to år og to klasser
  const pilots = [{ extId: 97101, name: 'Prøvepilot Alfa', flClub: 9971 }, { extId: 97102, name: 'Prøvepilot Beta', flClub: 9971 }];
  const tur = (tripId, pilotExtId, date, durationSec, distanceKm, takeoff, cls = 'PG', glider = 'Prøvevinge 1') => ({ tripId, pilotExtId, date, time: '12:00', durationSec, distanceKm, takeoff, cls, glider, starts: 1 });
  const flights = [
    tur(9710001, 97101, '2025-05-01', 3600, 12, 'Prøveheia'),
    tur(9710002, 97101, '2025-06-01', 1800, 4, 'Prøveheia'),
    tur(9710003, 97101, '2024-07-01', 600, 0, 'Prøvetoppen', 'SPG', 'Prøvevinge 2'),
    tur(9710004, 97102, '2024-08-01', 5400, 30, 'Prøvetoppen'),
  ];
  await page.evaluate(async (x) => { await Store.ext.import(x.pilots, x.flights); }, { pilots, flights });
  const prefs = () => page.evaluate(() => Store.LS.get('prefs', {}).clubStats || {});
  await page.evaluate(() => Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubStats: {} }));

  // Pilotlista for alle klubber, søkt ned til de to pilotene
  await go('#/klubbpiloter?klubb=');
  await page.locator('#psq').fill('prøvepilot');
  const rows = page.locator('#ptbl tr[data-pname]:visible');
  const names = () => rows.locator('a[href^="#/klubbpiloter/"]').allInnerTexts();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'Prøvepilot Alfa' })).toContainText('1,7'); // timer alle år

  // Et år: tallene gjelder bare det året, og piloter uten turer det året vises ikke
  await page.locator('#pyear').selectOption('2025');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Prøvepilot Alfa');
  await expect(rows.first()).toContainText('1,5');
  await expect(page.locator('#ptbl')).toContainText('uten turer i utvalget vises ikke');
  await expect(rows.first().locator('a[href^="#/klubbpiloter/"]')).toHaveAttribute('href', '#/klubbpiloter/fl-97101/2025');
  // En klasse for alle år
  await page.locator('#pyear').selectOption('');
  await page.locator('#pcls').selectOption('SPG');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Prøvepilot Alfa');
  await page.locator('#pcls').selectOption('alle');
  await expect(rows).toHaveCount(2);

  // Sortering på en kolonne, med tastaturet, og den huskes
  await expect.poll(names).toEqual(['Prøvepilot Alfa', 'Prøvepilot Beta']); // flest turer først
  const maxKm = page.locator('#ptbl [data-ps="maxKm"]');
  await maxKm.focus();
  await page.keyboard.press('Enter');
  await expect.poll(names).toEqual(['Prøvepilot Beta', 'Prøvepilot Alfa']);
  await expect(page.locator('#ptbl th[aria-sort="descending"]')).toContainText('Maks km');
  await page.locator('#ptbl [data-ps="maxKm"]').click();
  await expect.poll(names).toEqual(['Prøvepilot Alfa', 'Prøvepilot Beta']);
  expect(await prefs()).toMatchObject({ psort: 'maxKm', pdir: 1 });

  // Oversikten for én pilot, for alle år
  await rows.filter({ hasText: 'Prøvepilot Alfa' }).locator('a[href^="#/klubbpiloter/"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/klubbpiloter/fl-97101');
  await expect(page.locator('#view h1')).toContainText('Prøvepilot Alfa');
  await expect(page.locator('#view .kpi', { hasText: 'Turer' })).toContainText('3');
  await expect(page.locator('#view .rec', { hasText: 'Lengste tur' })).toContainText('1 t 0 min');
  await expect(page.locator('#view .rec', { hasText: 'Lengste distanse' })).toContainText('12,0 km');
  await expect(page.locator('#view h2', { hasText: 'Flytimer per år' })).toBeVisible();
  // Turene har samme oppsett som Turer i menyen: samme kolonner, gren som merke, og hele raden går til turen
  await expect(page.locator('#ptrips thead th')).toHaveText([/^Dato/, 'Gren', 'Flysted', 'Vinge', 'Tid', 'Starter', 'XC', 'Samtidig', 'Spor']);
  await expect(page.locator('#ptrips tbody tr').first()).toHaveAttribute('data-href', /^#\/tur\/x-\d+$/);
  await expect(page.locator('#ptrips tbody tr').first().locator('.badge[class*="cat-"]')).toHaveCount(1);
  // Turene sorteres på tid med en knapp i overskriften
  await page.locator('#ptrips [data-fs="sec"]').click();
  await expect(page.locator('#ptrips tbody tr').first()).toContainText('1 t 0 min');
  await page.locator('#ptrips [data-fs="sec"]').click();
  await expect(page.locator('#ptrips tbody tr').first()).toContainText('10 min');
  // Startsteder, år og vinger sorteres også på overskriftene, og summen for alle år står nederst
  const first = (id) => page.locator(`${id} tbody tr`).first();
  await expect(first('#psites')).toContainText('Prøveheia'); // flest starter først
  await page.locator('#psites [data-ts="starts"]').click();
  await expect(first('#psites')).toContainText('Prøvetoppen');
  await expect(page.locator('#psites th[aria-sort="ascending"]')).toContainText('Starter');
  await expect(first('#pyears')).toContainText('2025'); // nyeste år først
  await page.locator('#pyears [data-ts="k"]').click();
  await expect(first('#pyears')).toContainText('2024');
  await expect(page.locator('#pyears tbody tr').last()).toContainText('Alle år');
  await expect(first('#pwings')).toContainText('Prøvevinge 1'); // flest timer først
  await page.locator('#pwings [data-ts="k"]').click();
  await expect(first('#pwings')).toContainText('Prøvevinge 1');
  await page.locator('#pwings [data-ts="k"]').click();
  await expect(first('#pwings')).toContainText('Prøvevinge 2');

  // Et år velges i lista øverst og står i adressen
  await page.locator('#pyr').selectOption('2025');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/klubbpiloter/fl-97101/2025');
  await expect(page.locator('#view .kpi', { hasText: 'Turer' })).toContainText('2');
  await expect(page.locator('#view h2', { hasText: 'Flytimer per måned, 2025' })).toBeVisible();
  await expect(page.locator('#ptrips tbody tr')).toHaveCount(2);
  // Klassen: piloten har fløyet både PG og SPG
  await page.locator('#pkl').selectOption('SPG');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/klubbpiloter/fl-97101/2025?klasse=SPG');
  await expect(page.locator('#ptrips')).toContainText('Ingen turer i utvalget');
  // Per år-tabellen går til et annet år
  await page.locator('#view a[href="#/klubbpiloter/fl-97101/2024?klasse=SPG"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/klubbpiloter/fl-97101/2024?klasse=SPG');
  await expect(page.locator('#ptrips tbody tr')).toHaveCount(1);
  await expect(page.locator('#ptrips tbody tr').first()).toContainText('Prøvetoppen');
  await noProblems();

  // Piloter: for eieren er brukerne og klubbpilotene én side, med søk i klubbpilotene
  await go('#/piloter');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/klubbpiloter');
  await expect(page.locator('.pagetabs a')).toHaveText(['Klubb', 'Piloter', 'Vinger']);
  await expect(page.locator('#view h2', { hasText: 'I Flylogg' })).toBeVisible();
  await page.evaluate(() => Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubStats: {} }));
  await go('#/klubbpiloter?klubb=');
  await page.locator('#psq').fill('beta');
  const hit = page.locator('#ptbl a', { hasText: 'Prøvepilot Beta' });
  await expect(hit).toBeVisible();
  await hit.click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/klubbpiloter/fl-97102');
  // Din egen konto hos kilden kobler pilotsiden og profilen i Flylogg begge veier, ikke navnet
  await page.evaluate(async () => {
    await Store.ext.import([{ extId: 97109, name: 'Prøvepilot Selv', flClub: 9971 }], [{ tripId: 9710009, pilotExtId: 97109, date: '2025-05-02', time: '12:00', durationSec: 900, distanceKm: 1, takeoff: 'Prøveheia', cls: 'PG', glider: 'Prøvevinge 1', starts: 1 }]);
    await Store.ext.setSync({ selfId: '97109' });
  });
  await go('#/klubbpiloter/fl-97109');
  // Samme person er én pilotside med to faner, ikke to sider med en knapp mellom
  await expect(page.locator('.pilottabs .tab.active')).toContainText('Alle turene');
  await page.locator('.pilottabs a', { hasText: 'I Flylogg' }).click();
  await expect(page.locator('.pilottabs .tab.active')).toHaveText('I Flylogg');
  await expect(page.locator('.pilottabs a', { hasText: 'Alle turene' })).toHaveAttribute('href', '#/klubbpiloter/fl-97109');
  await go('#/klubbpiloter/fl-97101');
  await expect(page.locator('#view .kpi', { hasText: 'Flytid' })).toBeVisible();
  await expect(page.locator('.pilottabs')).toHaveCount(0);
  await page.evaluate((id) => Store.ext.remove(id), 'fl-97109');
  await go('#/klubbpiloter/fl-97102');
  await expect(page.locator('#view .kpi', { hasText: 'Flytid' })).toContainText('1,5');
  await noProblems();
  // Søk: klubbpilotene og brukerne på ett sted, også uten aksenter, med lenke til pilotsiden
  await go('#/sok');
  await page.locator('#sq').fill('provepilot be');
  await expect(page.locator('#sres a', { hasText: 'Prøvepilot Beta' })).toHaveAttribute('href', '#/klubbpiloter/fl-97102');
  await expect(page.locator('#sres a', { hasText: 'Prøvepilot Alfa' })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/sok?q=provepilot%20be');
  await noProblems();
  await page.evaluate(() => Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubStats: {} }));
});

test('status: eieren ser størrelse, svartider og revisjonslogg', async () => {
  await go('#/status');
  await page.locator('#stmeasure').click();
  await expect(page.locator('.kpis')).toContainText('Klubbturer');
  await page.evaluate(() => fetch('/api/admin/users/eier', { method: 'PUT', headers: { 'X-Flylogg': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ club: 'testklubb' }) }));
  await page.reload();
  await expect(page.locator('#staudit tr', { hasText: 'Eier' }).first()).toContainText('Endret klubb');
  await expect(page.locator('#stapi')).toContainText('admin/status');
  await expect(page.locator('#stjobs tr', { hasText: 'Sikkerhetskopi' })).toContainText('Ikke kjørt ennå');
  // Én graf der man velger hva den viser. Valget huskes.
  await expect(page.locator('#sttrend .trend-v b')).toContainText(/[MG]B/);
  await page.locator('#stmetric [data-v="n"]').click();
  await expect(page.locator('#sttrend svg rect')).not.toHaveCount(0);
  await page.locator('#stdays [data-v="90"]').click();
  await page.locator('#sttrend .trend-p').press('ArrowLeft');
  await expect(page.locator('#sttrend .trend-v b')).toHaveText(/^\d/);
  await expect(page.locator('#stslo')).toContainText('Siden: tilgjengelighet');
  await expect(page.locator('#stslo')).toContainText('Henting av klubbdata: svartid');
  await page.reload();
  await expect(page.locator('#stmetric [data-v="n"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#stdays [data-v="90"]')).toHaveAttribute('aria-pressed', 'true');
  // En feilet jobb varsles øverst
  await page.route('**/api/admin/status', async (r) => { const res = await r.fetch(), j = await res.json(); j.jobs.find((x) => x.id === 'backup').state = 'failed'; j.errors.site = 'burning'; await r.fulfill({ response: res, json: j }); });
  await page.reload();
  await expect(page.locator('#view .alert').first()).toContainText('Sikkerhetskopi: feilet');
  await expect(page.locator('#view .alert').last()).toContainText('Uvanlig mange feil: siden');
  await page.unroute('**/api/admin/status');
});

test('eieren sletter brukere under Innstillinger › Brukere, og tilgang gis i Konto', async () => {
  await go('#/brukere');
  // Sist aktiv: eieren har brukt siden nå, så tidspunktet står på raden
  await expect(page.locator('tr', { hasText: '(deg)' }).locator('[data-lastseen]')).not.toHaveText('–');
  await expect(page.locator('tr', { hasText: '(deg)' }).locator('[data-deluser]')).toHaveCount(0);
  // Tilgang gis i Konto › Admin, ikke her
  await expect(page.locator('#access a', { hasText: 'Åpne Konto › Admin' })).toHaveAttribute('href', 'konto/admin');
  await expect(page.locator('#grant')).toHaveCount(0);
  await expect(page.locator('#importlist')).toHaveCount(0);
  // En annen bruker kan slettes
  const other = await page.context().browser().newContext(), op = await other.newPage();
  await op.goto(new URL('/', page.url()).href);
  await Promise.all([op.waitForEvent('load'), op.evaluate(() => Store.login('gjest', 'Test'))]);
  await other.close();
  await page.reload();
  const guest = page.locator('tr', { has: page.locator('[data-deluser="gjest"]') });
  await expect(guest).toContainText('Gjest');
  page.once('dialog', (d) => d.accept());
  await guest.locator('[data-deluser]').click();
  await expect(guest).toHaveCount(0);
  await noProblems();
});

// Turene på pilotsiden viser hvor mange andre som var i lufta på samme sted samtidig, som i Turer
test('pilotsiden: antall piloter i lufta samtidig på hver tur', async () => {
  const pilots = [{ extId: 97601, name: 'Prøvepilot Epsilon', flClub: 9976 }, { extId: 97602, name: 'Prøvepilot Zeta', flClub: 9976 }, { extId: 97603, name: 'Prøvepilot Eta', flClub: 9976 }];
  const tur = (tripId, pilotExtId, date, time, durationSec) => ({ tripId, pilotExtId, date, time, durationSec, distanceKm: 2, takeoff: 'Prøvelia', startId: 9976001, cls: 'PG', starts: 1 });
  await page.evaluate(async (x) => { await Store.ext.import(x.pilots, x.flights); }, { pilots, flights: [
    tur(9760001, 97601, '2025-07-01', '12:00', 3600),
    tur(9760002, 97602, '2025-07-01', '12:30', 1800), // i lufta samtidig
    tur(9760003, 97603, '2025-07-01', '12:10', 600), // i lufta samtidig
    tur(9760004, 97603, '2025-07-01', '15:00', 600), // samme dag, men etter landing
    tur(9760005, 97601, '2025-07-02', '12:00', 600), // alene
  ] });
  await go('#/klubbpiloter/fl-97601');
  await expect(page.locator('#view h1')).toContainText('Prøvepilot Epsilon');
  const cell = (trip) => page.locator(`#ptrips tr[data-href="#/tur/x-${trip}"] td[data-u="samtidig"]`);
  await expect(cell(9760001).locator('.badge')).toHaveText('2');
  await expect(cell(9760001).locator('.badge')).toHaveAttribute('title', /Prøvepilot Zeta[\s\S]*Prøvepilot Eta|Prøvepilot Eta[\s\S]*Prøvepilot Zeta/);
  await expect(cell(9760005).locator('.badge')).toHaveCount(0);
  await expect(cell(9760005)).not.toContainText('…');
  // Kan sorteres som de andre kolonnene
  await page.locator('#ptrips [data-fs="tg"]').click();
  await expect(page.locator('#ptrips tbody tr').first()).toHaveAttribute('data-href', '#/tur/x-9760001');
});

// Klubb kan vise klubbpilotene fra kilden i stedet for de delte turene (bare for den som har hentet dem),
// og kartene blir mørke i mørkt tema
test('klubb: statistikk fra klubbpilotene, og mørke kart i mørkt tema', async () => {
  const pilots = [{ extId: 97201, name: 'Prøvepilot Gamma', flClub: 9972 }, { extId: 97202, name: 'Prøvepilot Delta', flClub: 9972 }];
  const tur = (tripId, pilotExtId, date, durationSec, distanceKm, takeoff, startId) => ({ tripId, pilotExtId, date, time: '13:00', durationSec, distanceKm, takeoff, startId, cls: 'PG', starts: 1 });
  const flights = [
    tur(9720001, 97201, '2025-04-10', 3600, 22, 'Prøvenuten', 9972001),
    tur(9720002, 97201, '2025-05-10', 1200, 3, 'Prøvenuten', 9972001),
    tur(9720003, 97202, '2025-05-11', 7200, 41, 'Prøveknausen', 9972002),
    tur(9720004, 97202, '2024-06-01', 900, 0, 'Prøveknausen', 9972002),
  ];
  const catalogue = "<table><tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=9972'>Prøveklubb To</a></td><td bgcolor='white'>2</td></tr></table>";
  const theme = await page.evaluate(async (x) => {
    await Store.ext.page({ kind: 'clubs', countryId: '160', html: x.catalogue });
    await Store.ext.import(x.pilots, x.flights);
    Store.LS.set('prefs', { ...Store.LS.get('prefs', {}), clubSrc: 'fl', extClub: '9972' });
    return Theme.pref();
  }, { pilots, flights, catalogue });

  const kpiOf = (label) => page.locator('#view .kpi').filter({ has: page.locator('.kpi-l', { hasText: new RegExp(`^${label}$`) }) });

  // Valget står øverst på Klubb, og klubbpilotene vises for året i adressen
  await go('#/klubb/2025');
  await page.locator('[data-csrc="x"]').click();
  await expect(page.locator('#view h1')).toContainText('Prøveklubb To');
  await expect(page.locator('[data-csrc="x"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(kpiOf('Turer')).toContainText('3');
  await expect(kpiOf('Piloter')).toContainText('2');
  await expect(kpiOf('Distanse')).toContainText('66 km');
  // Lengste tur først, med lenke til turen og til piloten
  const firstLong = page.locator('#xlong tbody tr').first();
  await expect(firstLong).toContainText('Prøvepilot Delta');
  await expect(firstLong.locator('a[href="#/tur/x-9720003"]')).toHaveCount(1);
  await expect(firstLong.locator('a[href="#/klubbpiloter/fl-97202/2025"]')).toHaveCount(1);
  await expect(page.locator('#xtops .top', { hasText: 'Flest timer' }).locator('li').first()).toContainText('Prøvepilot Delta');
  await expect(page.locator('#xtops .top', { hasText: 'Flest turer' }).locator('li').first()).toContainText('Prøvepilot Gamma');
  await expect(page.locator('#xtops .top', { hasText: 'Mest brukte startsteder' }).locator('li').first()).toContainText('Prøvenuten');
  // Et annet år
  await page.locator('#cyear').selectOption('2024');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/klubb/2024');
  await expect(kpiOf('Turer')).toContainText('1');
  await expect(page.locator('#xlong')).toHaveCount(0);

  // Mørkt tema: kartet snus, flyfoto ikke
  await expect(page.locator('#cmap .leaflet-layer.topo-tiles')).toHaveCount(1);
  await page.evaluate(() => Theme.set('dark'));
  const filter = () => page.evaluate(() => { const el = document.querySelector('#cmap .topo-tiles'); return el ? getComputedStyle(el).filter : ''; });
  await expect.poll(filter).toContain('invert');
  // Lisensen krever at endringen nevnes i krediteringen
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('#cmap .leaflet-control-attribution'), '::after').content)).toContain('farger snudd');
  await page.evaluate((t) => Theme.set(t), theme);

  // Tilbake til de delte turene, og valget huskes
  await page.locator('[data-csrc="fl"]').click();
  await expect(page.locator('#clist')).toHaveCount(1);
  expect(await page.evaluate(() => Store.LS.get('prefs', {}).clubSrc)).toBe('fl');
  await noProblems();
});

test('klubb: kartet kan vises i fullskjerm, og logoen har en egen versjon for mørkt tema, opplastet eller laget', async () => {
  const theme = await page.evaluate(() => Theme.pref());
  await go('#/klubb');
  // Kartet fyller skjermen i fullskjerm, og knappen lukker det igjen
  const box = page.locator('#cmapbox');
  const mapShare = () => page.evaluate(() => document.getElementById('cmap').getBoundingClientRect().height / innerHeight);
  await box.locator('.fsicon').click();
  await page.waitForFunction(() => { const b = document.getElementById('cmapbox'); return document.fullscreenElement === b || b.classList.contains('pseudo-fs'); });
  await expect.poll(mapShare).toBeGreaterThan(0.9);
  await box.locator('.fsicon').click();
  await page.waitForFunction(() => !document.fullscreenElement && !document.getElementById('cmapbox').classList.contains('pseudo-fs'));
  await expect.poll(mapShare).toBeLessThan(0.5);

  // Den vanlige logoen i lyst tema, logoen for mørkt tema i mørkt tema
  const light = page.locator('.club-id .club-logo.logo-light'), dark = page.locator('.club-id .club-logo.logo-dark');
  await page.evaluate(() => Theme.set('light'));
  await page.locator('#cedit').click();
  await page.locator('#clogo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png(20, 40, 60) });
  await expect(light).toBeVisible();
  await page.locator('#cedit').click();
  await page.locator('#clogodark').setInputFiles({ name: 'logo-mork.png', mimeType: 'image/png', buffer: png(230, 235, 240) });
  await expect(dark).toHaveCount(1);
  await expect(light).toBeVisible();
  await expect(dark).toBeHidden();
  await page.evaluate(() => Theme.set('dark'));
  await expect(dark).toBeVisible();
  await expect(light).toBeHidden();
  // Uten logo for mørkt tema vises den vanlige på en lys flate
  await page.locator('#cedit').click();
  await page.locator('#clogodarkdel').click();
  await expect(dark).toHaveCount(0);
  await expect(light).toBeVisible();
  expect(await light.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  // En logo med hvit bakgrunn og mørk ring får en laget versjon for mørkt tema: gjennomsiktig bakgrunn og lys ring
  await page.locator('#cedit').click();
  await page.locator('#clogo').setInputFiles({ name: 'ring.png', mimeType: 'image/png', buffer: png((x, y) => {
    const r = Math.hypot(x - 128, y - 128);
    return r < 60 ? [30, 140, 220] : r < 90 ? [25, 25, 25] : [255, 255, 255];
  }) });
  await expect(page.locator('.club-id .club-logo.logo-dark.auto')).toBeVisible();
  await expect(light).toBeHidden();
  const px = await page.locator('.club-id .club-logo.logo-dark.auto').evaluate(async (e) => {
    await e.decode();
    const c = document.createElement('canvas'); c.width = e.naturalWidth; c.height = e.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(e, 0, 0);
    const at = (f) => [...g.getImageData(Math.round(c.width * f), Math.round(c.height / 2), 1, 1).data];
    return { bg: at(0.02), ring: at(0.2), inside: at(0.5) };
  });
  expect(px.bg[3]).toBe(0);
  expect(Math.min(...px.ring.slice(0, 3))).toBeGreaterThan(200);
  expect(px.inside.slice(0, 3)).toEqual([30, 140, 220]);
  await page.evaluate(() => Theme.set('light'));
  await expect(light).toBeVisible();
  // Siden tegnes på nytt etter temabyttet. Vent til det er gjort, ellers kan skjemaet forsvinne mens testen bruker det.
  await page.evaluate(() => { document.querySelector('#view h1').dataset.old = '1'; Theme.set('dark'); });
  await expect(page.locator('#view h1:not([data-old])')).toBeVisible();
  await page.locator('#cedit').click();
  await page.locator('#clogodel').click();
  await expect(page.locator('.club-id .club-logo')).toHaveCount(0);
  await page.evaluate((t) => Theme.set(t), theme);
  await noProblems();
});

// Kartet tilpasset seg etter fullskjerm med et tidsavbrudd. Ble siden tegnet på nytt (temabytte, ny logo) før det kom,
// var kartet allerede fjernet, og Leaflet feilet med «_leaflet_pos». Testen gjør tidsavbruddene trege, så det skjer hver gang.
test('klubbkartet tåler at siden tegnes på nytt rett etter fullskjerm', async () => {
  const theme = await page.evaluate(() => Theme.pref());
  await go('#/klubb');
  const box = page.locator('#cmapbox');
  await box.locator('.fsicon').click();
  await page.waitForFunction(() => { const b = document.getElementById('cmapbox'); return document.fullscreenElement === b || b.classList.contains('pseudo-fs'); });
  // Tidsavbruddet som lukkingen setter, kommer etter 2 s. Siden tegnes på nytt før det.
  await page.evaluate(() => { const st = window.setTimeout; window.e2eSetTimeout = st; window.setTimeout = (f, ms, ...a) => st(f, Math.max(ms || 0, 2000), ...a); });
  await box.locator('.fsicon').click();
  await page.waitForFunction(() => !document.fullscreenElement && !document.getElementById('cmapbox').classList.contains('pseudo-fs'));
  await page.evaluate((t) => { window.setTimeout = window.e2eSetTimeout; document.querySelector('#view h1').dataset.old = '1'; Theme.set(t === 'dark' ? 'light' : 'dark'); }, theme);
  await expect(page.locator('#view h1:not([data-old])')).toBeVisible();
  await page.waitForTimeout(2500);
  await page.evaluate((t) => Theme.set(t), theme);
  await noProblems();
});

// Feltet het «name», og DOMPurify fjerner name="name" i skjemaer, så klubbnavnet kom aldri med når klubben ble lagret
test('klubbnavnet kan endres på klubbsiden', async () => {
  await go('#/klubb');
  await page.locator('#cedit').click();
  const input = page.locator('#cform input[name="clubname"]');
  const before = await input.inputValue();
  await input.fill('Testklubb Endret');
  await page.locator('#cform button[type="submit"], #cform button:not([type])').first().click();
  await expect.poll(() => page.evaluate(() => Store.club.get().then((c) => c.club.name)).catch(() => null)).toBe('Testklubb Endret');
  await expect(page.locator('#cform')).toBeHidden(); // siden er tegnet på nytt etter lagringen
  await page.locator('#cedit').click();
  await page.locator('#cform input[name="clubname"]').fill(before);
  await page.locator('#cform button[type="submit"], #cform button:not([type])').first().click();
  await expect.poll(() => page.evaluate(() => Store.club.get().then((c) => c.club.name)).catch(() => null)).toBe(before);
  await noProblems();
});

test('eksporten: turene som CSV her, hele arkivet i Konto', async () => {
  // Arkivet med spor lages bare av «Last ned alt ditt» i Konto, så det ikke finnes to eksporter av det samme
  await go('#/innstillinger');
  await expect(page.locator('#exzip')).toHaveCount(0);
  await expect(page.locator('#view a', { hasText: 'Last ned alt ditt i Konto' })).toHaveAttribute('href', 'konto/#alt-ditt');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#excsv').click()]);
  expect(dl.suggestedFilename()).toMatch(/^flylogg-turer-\d{4}-\d{2}-\d{2}\.csv$/);
  await noProblems();
});

test('konkurranser: samme konkurranse fra begge kildene blir én, utvalg, nye og varsel om en kilde som er tom', async () => {
  // Oppdiktede konkurranser lagt inn lokalt, siden Workeren ikke henter fra kildene i testene
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const old = Date.now() - 30 * 864e5;
  // Et besøk på siden er registrert når den forlates. Konkurransene legges inn etterpå, så de uten first_seen er nye.
  await go('#/konkurranser');
  await go('#/oversikt');
  await page.evaluate(async (b) => {
    const r = await fetch('/api/competitions/dev', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Flylogg': '1' }, body: JSON.stringify(b) });
    if (!r.ok) throw new Error('kunne ikke legge inn konkurransene');
  }, { emptyRuns: { embedded: 3 }, competitions: [
    { id: 'paged:fjell-open', source: 'paged', name: 'Fjell Open', start: day(20), end: day(25), place: 'Fjellby', country: 'ESP', country_name: 'Spain', lat: 42, lon: 1, category: 'cat2', kind: 'xc', url: 'https://konk-a.example.invalid/event/fjell-open', pilots: 90, first_seen: old, initial: 1 },
    { id: 'embedded:fjell-open', source: 'embedded', name: 'Fjell Open', start: day(20), end: day(25), place: 'Fjellby', country: 'ESP', kind: 'xc', url: 'https://konk-b.example.invalid/fjell-open', first_seen: old, initial: 1 },
    { id: 'paged:topp-hike', source: 'paged', name: 'Topp Hike & Fly', start: day(40), end: day(42), place: 'Toppdal', country: 'NOR', country_name: 'Norway', lat: 61.5, lon: 9, category: 'none', kind: 'hf', url: 'https://konk-a.example.invalid/event/topp-hike' },
    { id: 'paged:langt-borte', source: 'paged', name: 'Langt Borte Cup', start: day(60), end: day(66), place: 'Sletteby', country: 'BRA', country_name: 'Brazil', kind: 'xc', url: 'https://konk-a.example.invalid/event/langt-borte', first_seen: old },
    { id: 'paged:ferdig', source: 'paged', name: 'Ferdig Open', start: day(-10), end: day(-5), country: 'FRA', kind: 'xc', url: 'https://konk-a.example.invalid/event/ferdig' },
  ] });
  await go('#/konkurranser');
  const rows = page.locator('#clist tr[data-comp]');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('tr[data-comp="paged:fjell-open"] td').last()).toHaveText('Kilde A · Kilde B');
  await expect(page.locator('#view .insight.warn')).toContainText('Kilde B');
  await expect(page.locator('#csum')).toContainText('1 ny siden sist');
  await page.selectOption('#creg', 'norden');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('H&F');
  await page.selectOption('#creg', 'verden');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Brasil');
  await page.selectOption('#creg', '');
  await page.check('#cnew');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Ny');
  await page.uncheck('#cnew');
  await page.fill('#cq', 'fjell');
  await expect(rows).toHaveCount(1);
  await expect(page.locator('#compmap .leaflet-interactive')).toHaveCount(1);
  await noProblems();
});

test('konkurranser: eieren legger inn, endrer og sletter en konkurranse for hånd', async () => {
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await go('#/konkurranser');
  await page.fill('#cq', '');
  await page.selectOption('#creg', '');
  await page.click('#cadd');
  await expect(page.locator('#cformcard')).toBeVisible();
  await page.fill('#cform [name=cname]', 'Testcup runde 1');
  await page.fill('#cform [name=start]', day(100));
  await page.fill('#cform [name=end]', day(101));
  await page.fill('#cform [name=place]', 'Testdal');
  await page.selectOption('#cform [name=kind]', 'hf');
  await page.fill('#cform [name=url]', 'https://example.com/testcup');
  await page.fill('#cform [name=pos]', '61,5 9,1');
  await page.click('#cform button.primary');
  const row = page.locator('#clist tr[data-comp]', { hasText: 'Testcup runde 1' });
  await expect(row).toContainText('Norge');
  await expect(row).toContainText('Arrangør');
  await page.selectOption('#csrc', 'manual');
  await expect(page.locator('#clist tr[data-comp]')).toHaveCount(1);
  await row.locator('[data-cedit]').click();
  await expect(page.locator('#cform [name=cname]')).toHaveValue('Testcup runde 1');
  await page.fill('#cform [name=cname]', 'Testcup finale');
  await page.click('#cform button.primary');
  await expect(page.locator('#clist tr[data-comp]', { hasText: 'Testcup finale' })).toHaveCount(1);
  await page.locator('#clist [data-cedit]').first().click();
  page.once('dialog', (d) => d.accept());
  await page.click('#cdel');
  await expect(page.locator('#clist tr[data-comp]')).toHaveCount(0);
  await page.selectOption('#csrc', '');
  await noProblems();
});

// Bokmerket henter ikke eierens egne turer, så i egen klubb legges de til fra loggen
test('klubb: mine egne turer er med blant klubbpilotene i min klubb, og telles bare én gang', async () => {
  const own = await page.evaluate(async () => {
    // Klubben må ha et navn fra klubbregisteret for å kjennes igjen
    const { club } = await Store.club.get(), name = (await Store.members.clubs()).reg[0].name;
    window.clubBefore = { name: club.name, short: club.short };
    await Store.club.save({ name, short: club.short });
    await Store.ext.page({ kind: 'clubs', countryId: '160', html: `<table><tr><td bgcolor='white'><a href='https://kilde.example.invalid/side?l=1&country_id=160&a=26&club_id=9974'>${name}</a></td><td bgcolor='white'>1</td></tr></table>` });
    await Store.ext.import([{ extId: 97401, name: 'Prøvepilot Epsilon', flClub: 9974 }],
      [{ tripId: 9740001, pilotExtId: 97401, date: '2025-04-12', time: '13:00', durationSec: 60, distanceKm: 1, takeoff: 'Prøvetoppen', startId: 9974001, cls: 'PG', starts: 1 }]);
    window.prefsBefore = Store.LS.get('prefs', {});
    Store.LS.set('prefs', { ...window.prefsBefore, clubSrc: 'x', extClub: '9974' });
    const id = 'klubbtest-egen';
    await Store.putFlight({ id, date: '2025-04-13', duration: 7200, starts: 1, category: 'PG', visibility: 'privat', launchName: 'Prøvetoppen', createdAt: Date.now() });
    const mine = (await Store.allFlights()).filter((f) => f.own !== false && f.date.startsWith('2025'));
    return { n: mine.length, name: Store.LS.get('session').fullName, id };
  });
  expect(own.n).toBeGreaterThan(0);
  const kpiOf = (label) => page.locator('#view .kpi').filter({ has: page.locator('.kpi-l', { hasText: new RegExp(`^${label}$`) }) }).locator('.kpi-v');
  await go('#/klubb/2025');
  await expect(kpiOf('Turer')).toHaveText(String(own.n + 1));
  await expect(kpiOf('Piloter')).toHaveText('2');
  const me = page.locator('#xtops .top', { hasText: 'Flest timer' }).locator('li.mine');
  await expect(me).toContainText(own.name);
  await expect(me.locator('a')).toHaveAttribute('href', '#/turer');
  // Samme startsted slås sammen, og min egen tur lenker til turen i loggen
  await expect(page.locator('#xtops .top', { hasText: 'Mest brukte startsteder' }).locator('li', { hasText: 'Prøvetoppen' })).toContainText('2 turer');
  // Siste turer er en tabell med de nyeste først, og sier når klubbturene sist ble hentet
  await expect(page.locator(`#xrecentt a[href="#/tur/${own.id}"]`)).toHaveCount(1);
  await expect(page.locator('#xrecentt tbody tr').first()).toContainText(own.name);
  await expect(page.locator('#xrecentt tbody tr', { hasText: 'Prøvepilot Epsilon' }).locator('a[href="#/tur/x-9740001"]')).toHaveCount(1);
  await expect(page.locator('#xrecent .card-head')).toContainText(/hentet/);

  // Finnes en av turene også blant klubbturene, telles den én gang
  await page.evaluate(async (id) => {
    const f = (await Store.allFlights()).find((x) => x.id === id);
    await Store.putFlight({ ...f, extRef: { tripId: '9740001' } });
  }, own.id);
  await go('#/klubb/2024');
  await go('#/klubb/2025');
  await expect(kpiOf('Turer')).toHaveText(String(own.n));
  await page.evaluate(async (id) => {
    await Store.deleteFlight(id);
    Store.LS.set('prefs', window.prefsBefore);
    await Store.club.save(window.clubBefore);
  }, own.id);
  await noProblems();
});
