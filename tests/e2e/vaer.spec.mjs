// Vær og vind på turene (beslutning 0021): vinden piloten oppgir lagres som tall, og modellværet settes i kø når en
// dag mangler. Værarkivet kalles bare av den faste jobben, så testen går ikke ut på nettet. Bare oppdiktede data.
import { test, expect } from '@playwright/test';
import { resetData } from './reset.mjs';

test.beforeAll(() => resetData());

const login = async (page) => { await page.goto('/'); await page.click('[data-user="gjest"]'); await expect(page.locator('#app')).toBeVisible(); };

test('vinden på turen lagres som retning og styrke, med merknad i tillegg', async ({ page }) => {
  await login(page);
  const id = await page.evaluate(async () => {
    const id = 'vind-' + Store.uid();
    await Store.putFlight({ id, date: '2025-06-01', visibility: 'privat', category: 'PG', duration: 900, starts: 1, notes: '', wind: 'gammel tekst' });
    return id;
  });
  await page.goto('/#/tur/' + id);
  const form = page.locator('#lb');
  await expect(form.locator('[name="windFrom"]')).toBeVisible();
  await expect(form.locator('[name="wind"]')).toHaveValue('gammel tekst');
  await form.locator('[name="windFrom"]').selectOption({ label: 'SV' });
  await form.locator('[name="windMs"]').fill('4.5');
  await form.locator('[name="wind"]').fill('byig');
  await form.locator('button.primary').click();
  await expect.poll(async () => page.evaluate(async (fid) => {
    const f = await fetch('/api/flights/' + fid, { credentials: 'same-origin' }).then((x) => x.json());
    return [f.windFrom, f.windMs, f.wind];
  }, id)).toEqual([225, 4.5, 'byig']);
  // Serveren godtar ikke retninger som ikke er grader
  const status = await page.evaluate(async (fid) => {
    const f = await fetch('/api/flights/' + fid, { credentials: 'same-origin' }).then((x) => x.json());
    const { own, rev, ...data } = f;
    return (await fetch('/api/flights/' + fid, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Flylogg': '1', 'X-Versjon': String(rev) },
      body: JSON.stringify({ ...data, windFrom: 400 }) })).status;
  }, id);
  expect(status).toBe(400);
});

// Lokalt kjører ikke værtjenesten, så en dag som mangler, svarer «senere». Køen hos værtjenesten testes i
// tests/unit/weather.test.mjs.
test('modellværet: uten værtjenesten venter dagene, men bare for turer brukeren ser', async ({ page }) => {
  await login(page);
  const r = await page.evaluate(async () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const date of ['2025-06-01', today]) {
      await Store.putFlight({ id: 'wx-' + date, date, visibility: 'privat', category: 'PG', duration: 900, starts: 1, notes: '', stats: { to: [61.21, 10.42, 900, 270] } });
    }
    const old = await Store.wx(61.2, 10.4, '2025-06-01', 14);
    const recent = await Store.wx(61.2, 10.4, today, 14);
    const bad = (await fetch('/api/wx?lat=x&lon=1&date=2025-06-01', { credentials: 'same-origin' })).status;
    const none = (await fetch('/api/wx?lat=61.2&lon=10.4&date=2025-06-02', { credentials: 'same-origin' })).status; // ingen tur den dagen
    const far = (await fetch('/api/wx?lat=69.6&lon=18.9&date=2025-06-01', { credentials: 'same-origin' })).status; // turen er et annet sted
    return { old, recent: { day: recent.day, later: recent.later }, bad, none, far };
  });
  expect(r.old).toEqual({ cell: '61.2,10.4', date: '2025-06-01', day: null, later: true });
  expect(r.recent).toEqual({ day: null, later: true });
  expect(r.bad).toBe(400);
  expect(r.none).toBe(404);
  expect(r.far).toBe(404);
});

test('værvarselet: en dag som har vært uten lagret varsel gir day: null uten kall ut, og feil posisjon gir 400', async ({ page }) => {
  await login(page);
  const r = await page.evaluate(async () => {
    const past = await Store.forecast(61.2, 10.4, '2025-06-01', 14);
    const far = await Store.forecast(61.2, 10.4, '2099-06-01', 14);
    const bad = (await fetch('/api/forecast?lat=x&lon=1&date=2025-06-01', { credentials: 'same-origin' })).status;
    return { past, far: { day: far.day, later: far.later }, bad };
  });
  expect(r.past).toEqual({ cell: '61.2,10.4', date: '2025-06-01', lead: r.past.lead, day: null, hours: [] });
  expect(r.past.lead).toBeLessThan(0);
  expect(r.far).toEqual({ day: null, later: true });
  expect(r.bad).toBe(400);
});

test('målingene fra stasjonene: uten værtjenesten er svaret tomt, og feil posisjon eller tid gir 400', async ({ page }) => {
  await login(page);
  const r = await page.evaluate(async () => {
    const now = await Store.stations(61.2, 10.4);
    const past = await Store.stations(61.2, 10.4, Date.UTC(2025, 5, 1, 12));
    const get = async (q) => (await fetch('/api/stations?' + q, { credentials: 'same-origin' })).status;
    return { now, past, bad: await get('lat=x&lon=1'), future: await get('lat=61&lon=10&at=2099-01-01T00:00:00Z') };
  });
  expect(r.now).toEqual({ none: true, down: true });
  expect(r.past).toEqual({ none: true, down: true });
  expect(r.bad).toBe(400);
  expect(r.future).toBe(400);
});
