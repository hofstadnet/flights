// Nettlesertester mot en lokal Worker (wrangler dev) med testinnlogging og oppdiktede data.
// Kjør: npm run build && npm run test:e2e
import { defineConfig, devices } from '@playwright/test';
import { SOURCES_JSON } from './tests/support/sources.mjs';

const PORT = 4350;
// Filene i delen «3d» (se projects under)
const HEAVY = ['**/app.spec.mjs'];

export default defineConfig({
  testDir: 'tests/e2e',
  // To deler som CI kjører i hver sin jobb samtidig (ci.yml), med hver sin Worker og database. «3d» er filen med de tunge
  // 3D-testene, som alene tar omtrent like lang tid som alle de andre. «resten» er alt annet, så en ny testfil alltid
  // havner i en av delene. Lokalt kjører `npm run test:e2e` begge etter hverandre, som før.
  projects: [
    { name: '3d', testMatch: HEAVY },
    { name: 'resten', testIgnore: HEAVY },
  ],
  timeout: 300_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  // Hver testfil tømmer databasen først (tests/e2e/reset.mjs), så et nytt forsøk begynner med de samme dataene.
  // Tester som bare består på et nytt forsøk, står som «flaky» i rapporten.
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Spor bare fra det første nye forsøket i CI, så ikke hver test tar opp et. Lokalt fra hver test som feiler.
    trace: process.env.CI ? 'on-first-retry' : 'retain-on-failure',
    // Et klikk på noe som er borte, feiler etter 30 sekunder i stedet for å vente til testen går ut på tid
    actionTimeout: 30_000,
    ...devices['Desktop Chrome'],
    // Lite vindu: 3D tegnes i programvare i CI, og hver piksel koster
    viewport: { width: 1000, height: 700 },
    // Service workeren (public/sw.js) er av, så page.route ser alle forespørslene. Testene av delingen og bruk uten nett
    // (del-til.spec.mjs, uten-nett.spec.mjs) slår den på i sin egen kontekst.
    serviceWorkers: 'block',
    // WebGL uten skjermkort, så 3D-kartet kan tegnes i CI
    // PW_CHROMIUM: en annen Chromium enn den Playwright har lastet ned (lokalt eller i en sky-økt)
    launchOptions: { ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: {
    // Egen database i .state-e2e, som tømmes før hver kjøring. DEV_LOGIN slår på testbrukerne, bare på localhost.
    // SOURCES er det oppdiktede oppsettet for kildene (tests/support/sources.mjs).
    // TOKEN_KEY er en nøkkel som bare finnes her, for appkoblingen. ASK_KEY slår på «Spør om turene», og svarene fra
    // modellen lages i testene (spor.spec.mjs), så ingen kall går ut. Ingen ekte hemmeligheter eller adresser.
    command: `node -e "require('fs').rmSync('.state-e2e',{recursive:true,force:true})" && npx wrangler dev --persist-to .state-e2e --port ${PORT} --var DEV_LOGIN:1 --var TOKEN_KEY:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA --var ASK_KEY:bare-i-testene --var 'SOURCES:${SOURCES_JSON}'`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
});
