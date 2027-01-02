// «Nå» på stedssiden: stasjonene og bare kameraene som hører til stedet (GET /api/sitewx?site=…), ising merket i stedet
// for vind, og den felles bildevisningen med blaing (piltaster, knapper og sveip). Oppdiktet sted, stasjoner og bilder.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

// Et lite PNG-bilde (1 × 1 piksel)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const ago = (min) => new Date(Date.now() - min * 60e3).toISOString();

async function open(page, asked) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(/\/api\/sitewx\?/, (r) => {
    asked.push(new URL(r.request().url()).searchParams);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      stations: [
        { id: 'p1', no: 1, name: 'Nåtoppen (A)', km: 0.1, masl: 600, time: ago(4), on: true, wind_ms: 4.2, gust_ms: 6.1, dir_deg: 225, temp_c: -3, quality: [], credit: null,
          sectors: [{ from: 180, to: 250, q: 'good' }, { from: 250, to: 280, q: 'marginal' }], tone: 'ok', fit: 'Rett inn', flag: null },
        { id: 'p2', no: 2, name: 'Nåtoppen (B)', km: 0.1, masl: 600, time: ago(4), on: true, wind_ms: 0, gust_ms: 0, dir_deg: null, temp_c: -3, quality: ['icing'], credit: null },
        { id: 'd1', no: 3, name: 'Dalen', km: 2.4, masl: 40, time: ago(9), on: false, wind_ms: 2, gust_ms: 3, dir_deg: 200, temp_c: -1, quality: [], credit: 'Åpen kilde' },
      ],
      cameras: [
        { id: 'k1', name: 'Toppen mot nord', image: 'api/sitewx/cam/k1', view: null, on: true, linked: false },
        { id: 'k2', name: 'Toppen mot sør', image: 'api/sitewx/cam/k2', view: null, on: true, linked: false },
        { id: 'v1', name: 'Veien mot byen', image: 'api/sitewx/cam/v1', view: 'Ser mot Nåtoppen fra sør', on: false, linked: true },
      ] }) });
  });
  await page.route(/\/api\/sitewx\/cam\//, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('eier', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
  await page.evaluate(() => {
    Store.LS.set('sites', [...Store.LS.get('sites', []), { site: 'naatoppen', siteName: 'Nåtoppen', lat: 61.41, lon: 10.52, ele: 600, kind: 'launch', main: true }]);
  });
  await page.goto('/#/flysted/naatoppen?fane=info');
}

test('stedets egne målinger og kameraer, isingen merket og kameraet som er koblet for hånd med hva det viser', async ({ page }) => {
  const asked = [];
  await open(page, asked);
  const card = page.locator('#stnow .st-now');
  await expect(card).toBeVisible();
  expect(asked[0].get('site')).toBe('naatoppen');
  expect(asked[0].get('ele')).toBe('600');
  await expect(card.locator('.st-now-group').first()).toHaveText('På starten');
  const rows = card.locator('.st-now-list').first().locator('li');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('4,2');
  // Den isede måleren viser grunnen, ikke 0 m/s som om det var stille
  await expect(rows.nth(1).locator('.st-now-warn')).toHaveText('⚠ Mulig ising');
  await expect(rows.nth(1)).not.toContainText('m/s');
  await expect(card.locator('.st-now-cams figure')).toHaveCount(3);
  await expect(card.locator('.st-now-cams figure').nth(2)).toContainText('Ser mot Nåtoppen fra sør');
  await expect(card.locator('.st-now-cams figure').nth(0)).toContainText('På starten');
});

// Ringen og fargene som på stasjonskortet i Været og «Favoritter nå» på I dag: sektorene og tonen fra Været
test('stasjonsradene: ringen med stasjonens sektorer, grønn pil når vinden står rett inn, og samme linje som på I dag', async ({ page }) => {
  await open(page, []);
  const first = page.locator('#stnow .st-now-list').first().locator('li').first();
  await expect(first).toHaveClass(/tone-ok/);
  const dial = first.locator('svg.st-dial');
  await expect(dial).toHaveClass(/tone-ok/);
  await expect(dial.locator('path.sector')).toHaveCount(2);
  await expect(dial.locator('path.sector.marginal')).toHaveCount(1);
  await expect(first.locator('.st-now-line')).toHaveText('Fra SV · Rett inn · −3,0 °C · 4 min siden');
  await expect(first.locator('.st-now-w')).toContainText('4,2kast 6,1 m/s');
  // Eldre svar uten sektorer fra Været: startretningene til stedet, og ingen farge
  const dal = page.locator('#stnow .st-now-list').nth(1).locator('li').first();
  await expect(dal.locator('svg.st-dial[data-site]')).toHaveCount(1);
  await expect(dal).not.toHaveClass(/tone-/);
});

test('bildevisningen: stort bilde, bla med piltaster, knapper og sveip, og lukk', async ({ page }) => {
  await open(page, []);
  await page.locator('#stnow .st-now-cams a.st-zoom').first().click();
  const lb = page.locator('#st-lb');
  await expect(lb).toBeVisible();
  await expect(lb.locator('.st-lb-n')).toHaveText('1 / 3');
  // Bildet fyller vinduet, også når filen er liten
  const full = await lb.locator('img').boundingBox(), vp = page.viewportSize();
  expect(full.width).toBeGreaterThan(vp.width * 0.9);
  expect(full.height).toBeGreaterThan(vp.height * 0.8);
  await expect(lb.locator('.st-lb-cap')).toHaveText('Toppen mot nord · På starten');
  await page.keyboard.press('ArrowRight');
  await expect(lb.locator('.st-lb-n')).toHaveText('2 / 3');
  await lb.locator('.st-lb-next').click();
  await expect(lb.locator('.st-lb-cap')).toHaveText('Veien mot byen · Ser mot Nåtoppen fra sør');
  await page.keyboard.press('ArrowRight');
  await expect(lb.locator('.st-lb-n')).toHaveText('1 / 3');
  await lb.locator('.st-lb-prev').click();
  await expect(lb.locator('.st-lb-n')).toHaveText('3 / 3');
  // Sveip mot venstre går til neste bilde og lukker ikke
  const box = await lb.locator('img').boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2 + 100, y); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 - 100, y, { steps: 5 }); await page.mouse.up();
  await expect(lb).toBeVisible();
  await expect(lb.locator('.st-lb-n')).toHaveText('1 / 3');
  await page.keyboard.press('Escape');
  await expect(lb).toBeHidden();
});
