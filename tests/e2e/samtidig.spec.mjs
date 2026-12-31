// To faner (eller fanen og bokmerket) som lagrer samtidig: ingen endring skal gå tapt i det stille. Serveren svarer 409
// når noe er lagret et annet sted siden, og nettleseren slår endringene sammen (merge3 i public/js/store.js).
// Den «andre fanen» er et direkte kall til API-et med versjonen den så. Bare oppdiktede data.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';
import { track, igc } from './fixtures.mjs';

// Hver fil begynner med en tom database, så den ikke avhenger av de andre filene eller av et tidligere forsøk
test.beforeAll(() => resetData());

const login = async (page) => { await page.goto('/'); await page.click('[data-user="gjest"]'); await expect(page.locator('#app')).toBeVisible(); };

test('en tur som er endret i en annen fane, beholder begge endringene', async ({ page }) => {
  await login(page);
  const r = await page.evaluate(async () => {
    const id = 'samtidig-' + Store.uid();
    await Store.putFlight({ id, date: '2025-06-01', visibility: 'privat', category: 'PG', duration: 900, starts: 1, notes: 'start' });
    const f = await Store.getFlight(id);
    // Den andre fanen endrer vinden, med versjonen den så
    const other = await fetch('/api/flights/' + id, { credentials: 'same-origin' }).then((x) => x.json());
    const put = (rev, body) => fetch('/api/flights/' + id, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Flylogg': '1', 'X-Versjon': String(rev) }, body: JSON.stringify(body) });
    const { own, rev, ...data } = other;
    const ok = (await put(rev, { ...data, wind: 'Nord 3 m/s' })).status;
    // Samme gamle versjon en gang til gir 409
    const stale = (await put(rev, { ...data, wind: 'Sør' })).status;
    // Denne fanen endrer notatet fra sin gamle versjon
    f.notes = 'endret her';
    await Store.putFlight(f);
    const saved = await fetch('/api/flights/' + id, { credentials: 'same-origin' }).then((x) => x.json());
    return { ok, stale, notes: saved.notes, wind: saved.wind, local: f.wind };
  });
  expect(r).toEqual({ ok: 200, stale: 409, notes: 'endret her', wind: 'Nord 3 m/s', local: 'Nord 3 m/s' });
});

test('utstyr lagt til i to faner samtidig blir begge stående', async ({ page }) => {
  await login(page);
  const r = await page.evaluate(async () => {
    const before = Store.LS.get('gear', []);
    const me = await fetch('/api/me', { credentials: 'same-origin' }).then((x) => x.json());
    // Den andre fanen legger til en skjerm med versjonen den så
    const other = [...before, { id: 'g-annen', type: 'reserve', name: 'Oppdiktet skjerm' }];
    const ok = (await fetch('/api/kv/gear', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Flylogg': '1', 'X-Versjon': String(me.kvRev?.gear ?? 0) }, body: JSON.stringify(other) })).status;
    // Denne fanen legger til en sele fra sin gamle versjon
    await Store.LS.save('gear', [...before, { id: 'g-her', type: 'harness', name: 'Oppdiktet sele' }]);
    const after = (await fetch('/api/me', { credentials: 'same-origin' }).then((x) => x.json())).kv.gear.map((g) => g.id);
    const local = Store.LS.get('gear', []).map((g) => g.id);
    // Rydd opp
    await Store.LS.save('gear', before);
    return { ok, server: ['g-annen', 'g-her'].every((id) => after.includes(id)), local: ['g-annen', 'g-her'].every((id) => local.includes(id)) };
  });
  expect(r).toEqual({ ok: 200, server: true, local: true });
});

test('svarer databasen 503 på en lagring, prøves det igjen', async ({ page }) => {
  await login(page);
  let n = 0;
  await page.route('**/api/kv/prefs', (route) => (n++ === 0 ? route.fulfill({ status: 503, json: { error: 'Opptatt' } }) : route.continue()));
  const ok = await page.evaluate(async () => { const p = Store.LS.get('prefs', {}); await Store.LS.save('prefs', { ...p, samtidigTest: 1 }); return (await fetch('/api/me', { credentials: 'same-origin' }).then((x) => x.json())).kv.prefs.samtidigTest; });
  expect([ok, n]).toEqual([1, 2]);
});

test('samme fil lagret i to faner blir én tur, og den andre fanen sier at den fantes fra før', async ({ page, context }) => {
  await login(page);
  const other = await context.newPage();
  await other.goto('/#/logg'); await expect(other.locator('#app')).toBeVisible();
  const file = { name: '2025-07-16-dobbel.igc', mimeType: 'application/octet-stream', buffer: Buffer.from(igc(track({ t0: Date.parse('2025-07-16T10:00:00Z'), seed: 7 }))) };
  // Begge fanene har fila i gjennomgangen før noen av dem har lagret
  await page.goto('/#/logg'); await page.setInputFiles('#files', file); await expect(page.locator('#saveAll')).toBeVisible();
  await other.setInputFiles('#files', file); await expect(other.locator('#saveAll')).toBeVisible();
  await other.locator('#saveAll').click();
  await other.waitForFunction(() => location.hash.startsWith('#/tur/'));
  await page.locator('#saveAll').click();
  await expect(page.locator('#toast')).toContainText('1 fantes fra før');
  await expect(page).toHaveURL(/#\/turer$/);
  const r = await page.evaluate(async () => {
    const j = await fetch('/api/flights', { credentials: 'same-origin' }).then((x) => x.json());
    return j.flights.filter((f) => f.own && f.date === '2025-07-16').length;
  });
  expect(r).toBe(1);
});

test('en tur som er slettet i en annen fane, lages ikke på nytt når denne fanen lagrer et gammelt utkast', async ({ page }) => {
  await login(page);
  const r = await page.evaluate(async () => {
    const id = 'slettet-' + Store.uid();
    await Store.putFlight({ id, date: '2025-06-02', visibility: 'privat', category: 'PG', duration: 900, starts: 1, notes: 'før' });
    const f = await Store.getFlight(id);
    // Den andre fanen sletter turen
    const del = (await fetch('/api/flights/' + id, { method: 'DELETE', credentials: 'same-origin', headers: { 'X-Flylogg': '1' } })).status;
    f.notes = 'utkast her';
    let err = null;
    try { await Store.putFlight(f); } catch (e) { err = { deleted: !!e.deleted, message: e.message }; }
    const after = (await fetch('/api/flights/' + id, { credentials: 'same-origin' })).status;
    return { del, err, after, local: !!(await Store.getFlight(id)) };
  });
  expect(r).toEqual({ del: 200, err: { deleted: true, message: 'Turen er slettet et annet sted, så endringene er ikke lagret' }, after: 404, local: false });
});

test('loggboka på en tur som er slettet et annet sted, sier det og kan lagres som en ny tur uten spor', async ({ page }) => {
  await login(page);
  const id = await page.evaluate(async () => {
    const i = 'slettet-' + Store.uid();
    await Store.putFlight({ id: i, date: '2025-06-03', start: CsvLog.osloTime('2025-06-03', '12:00'), visibility: 'privat', category: 'PG', duration: 1200, starts: 1, siteId: '', launchName: 'Prøvebakken',
      landingName: 'Hovedlanding', track: null, stats: null, notes: '', wind: '', rating: 0, createdAt: Date.now() });
    return i;
  });
  await page.evaluate((i) => { location.hash = '#/tur/' + i; }, id);
  const form = page.locator('#lb');
  await expect(form).toBeVisible();
  await page.evaluate((i) => fetch('/api/flights/' + i, { method: 'DELETE', credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }), id);
  await form.locator('[name="notes"]').fill('Skrevet før jeg så at turen var slettet');
  await form.locator('button.primary').click();
  await expect(page.locator('#lbmsg')).toContainText('Turen er slettet et annet sted');
  expect(await page.evaluate((i) => fetch('/api/flights/' + i, { credentials: 'same-origin' }).then((x) => x.status), id)).toBe(404);
  await page.locator('#lbnew').click();
  await page.waitForFunction((i) => location.hash.startsWith('#/tur/') && location.hash !== '#/tur/' + i, id);
  const copy = await page.evaluate(async () => Store.getFlight(location.hash.slice(6)));
  expect(copy).toMatchObject({ notes: 'Skrevet før jeg så at turen var slettet', date: '2025-06-03', duration: 1200, track: null });
});

test('feiler lagringen av loggboka, viser turen fortsatt det serveren har, og utkastet står i skjemaet', async ({ page }) => {
  await login(page);
  const id = await page.evaluate(async () => {
    const i = 'feilet-' + Store.uid();
    await Store.putFlight({ id: i, date: '2025-06-04', start: CsvLog.osloTime('2025-06-04', '12:00'), visibility: 'offentlig', category: 'PG', duration: 1200, starts: 1, siteId: '', launchName: 'Prøvebakken',
      landingName: 'Hovedlanding', track: null, stats: null, notes: 'før', wind: '', rating: 0, createdAt: Date.now() });
    return i;
  });
  await page.evaluate((i) => { location.hash = '#/tur/' + i; }, id);
  const form = page.locator('#lb');
  await expect(form).toBeVisible();
  await page.route('**/api/flights/' + id, (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 500, json: { error: 'Oppdiktet feil' } }) : route.continue()));
  await form.locator('[name="visibility"]').selectOption('privat');
  await form.locator('[name="notes"]').fill('ikke lagret');
  await form.locator('button.primary').click();
  await expect(page.locator('#lbmsg')).toContainText('Ble ikke lagret');
  // Utkastet står i skjemaet, men turen i lista er den serveren har
  await expect(form.locator('[name="visibility"]')).toHaveValue('privat');
  expect(await page.evaluate(async (i) => { const f = await Store.getFlight(i); return [f.visibility, f.notes]; }, id)).toEqual(['offentlig', 'før']);
  await page.unroute('**/api/flights/' + id);
  // Åpnes turen på nytt, vises siste bekreftede versjon
  await page.evaluate(() => { location.hash = '#/turer'; });
  await page.evaluate((i) => { location.hash = '#/tur/' + i; }, id);
  await expect(page.locator('#lb [name="visibility"]')).toHaveValue('offentlig');
  // Et nytt forsøk lagrer utkastet
  await page.locator('#lb [name="visibility"]').selectOption('privat');
  await page.locator('#lb button.primary').click();
  await expect.poll(() => page.evaluate((i) => fetch('/api/flights/' + i, { credentials: 'same-origin' }).then((x) => x.json()).then((f) => f.visibility), id)).toBe('privat');
});
