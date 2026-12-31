// Oppfølgingen av utstyret under Utstyr (#/utstyr, public/js/app/gearplan.js): påminnelser når en vinge skal sjekkes
// eller reserven pakkes om, loggen over sjekker og vedlikehold, og varselet på Oversikt. Oppdiktede vinger og turer.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const watch = (page) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  return problems;
};
async function login(page) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await page.waitForFunction(() => window.Store);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => Store.login('gjest', 'Test'))]);
  await page.waitForFunction(() => window.Store?.me);
}

test('en vinge med forfalt sjekk får påminnelse, og en sjekk i loggen flytter fristen', async ({ page }) => {
  const problems = watch(page);
  await login(page);
  await page.evaluate(async () => {
    await Store.LS.save('wings', [...Store.wings(), { id: 'w-utstyr1', name: 'Prøvevinge Sjekk', category: 'PG', cls: '', aliases: [], active: true, ownership: 'egen',
      since: '2022-03-01', lastCheck: '2023-03-01', checkMonths: 24, checkHours: 50 }]);
    await Store.putFlight({ id: 'utstyr-tur1', date: '2024-05-01', start: Date.parse('2024-05-01T10:00:00Z'), category: 'PG', duration: 7200, starts: 3, wingId: 'w-utstyr1', visibility: 'privat', createdAt: 1 });
  });
  await page.evaluate(() => { location.hash = '#/oversikt'; });
  await expect(page.locator('.alert', { hasText: 'Sjekk av Prøvevinge Sjekk' })).toBeVisible();

  await page.evaluate(() => { location.hash = '#/utstyr'; });
  await expect(page.locator('#rem li.due-forfalt', { hasText: 'Sjekk av Prøvevinge Sjekk' })).toBeVisible();
  const row = page.locator('.gear-tbl tr', { hasText: 'Prøvevinge Sjekk' });
  await expect(row.locator('td.due-forfalt')).toContainText('2,0 av 50 t · 3 starter siden sist');

  await row.locator('[data-wlog]').click();
  await expect(page.locator('#lhist')).toContainText('Registrert før loggen fantes');
  await page.fill('#lf input[name="by"]', 'Prøveverksted');
  await page.fill('#lf input[name="note"]', 'Porøsitet og liner målt');
  await page.click('#lf button[value="ok"]');
  await expect(page.locator('#lhist tbody tr')).toHaveCount(2);
  // Trimming står i loggen, men flytter ikke fristen
  await page.selectOption('#lf select[name="kind"]', 'trim');
  await page.fill('#lf input[name="date"]', '2024-06-01');
  await page.click('#lf button[value="ok"]');
  await expect(page.locator('#lhist tbody tr')).toHaveCount(3);
  await page.click('#lf button[value="cancel"]');

  await expect(page.locator('#rem')).toHaveCount(0);
  const w = await page.evaluate(() => Store.wings().find((x) => x.id === 'w-utstyr1'));
  const today = new Date().toISOString().slice(0, 10);
  expect(w.lastCheck).toBe(today);
  expect(w.log.map((e) => e.kind)).toEqual(['sjekk', 'trim', 'sjekk']);
  expect(w.log[0]).toMatchObject({ by: 'Prøveverksted', note: 'Porøsitet og liner målt' });
  await expect(row.locator('td').nth(6)).toContainText('0,0 av 50 t · 0 starter siden sist');
  await expect(row).toContainText('3 linjer i loggen');
  expect(problems).toEqual([]);
});

test('reserven får påminnelse om ompakking, og ompakkingen logges', async ({ page }) => {
  const problems = watch(page);
  await login(page);
  await page.evaluate(() => { location.hash = '#/utstyr'; });
  await page.click('#gadd');
  await page.selectOption('#gf select[name="type"]', 'reserve');
  await page.fill('#gf input[name="gname"]', 'Prøvereserve 100');
  await page.fill('#gf input[name="packed"]', '2024-01-01');
  await page.fill('#gf input[name="serial"]', 'PR-0001');
  await page.fill('#gf input[name="docs"]', 'https://example.invalid/handbok.pdf');
  await page.click('#gf button[value="ok"]');
  const row = page.locator('.gear-tbl tr', { hasText: 'Prøvereserve 100' });
  await expect(row.locator('td.due-forfalt')).toContainText('1. juli 2024 – forfalt');
  await expect(row.locator('a[href="https://example.invalid/handbok.pdf"]')).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.locator('#rem li', { hasText: 'Ompakking av Prøvereserve 100' })).toBeVisible();

  await row.locator('[data-glog]').click();
  await expect(page.locator('#lf select[name="kind"]')).toHaveValue('ompakking');
  await page.click('#lf button[value="ok"]');
  await page.click('#lf button[value="cancel"]');
  await expect(row.locator('td.due-forfalt')).toHaveCount(0);
  await expect(page.locator('#rem')).toHaveCount(0);
  const g = await page.evaluate(() => Store.LS.get('gear', []).find((x) => x.name === 'Prøvereserve 100'));
  expect(g.log.map((e) => e.kind)).toEqual(['ompakking', 'ompakking']);
  expect(g.serial).toBe('PR-0001');

  // En lenke som ikke er https, lagres ikke
  await row.locator('[data-gedit]').click();
  await page.fill('#gf input[name="docs"]', 'javascript:alert(1)');
  await page.locator('#gf input[name="docs"]').evaluate((el) => el.removeAttribute('pattern'));
  await page.locator('#gf input[name="docs"]').evaluate((el) => { el.type = 'text'; });
  await page.click('#gf button[value="ok"]');
  expect(await page.evaluate(() => Store.LS.get('gear', []).find((x) => x.name === 'Prøvereserve 100').docs)).toBe('');
  expect(problems).toEqual([]);
});
