// Nettlesertester mot en lokal Worker (wrangler dev) med testinnlogging og oppdiktede data.
// Kjør: npm run build && npm run test:e2e
import { defineConfig, devices } from '@playwright/test';

const PORT = 4350;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 300_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    // Lite vindu: 3D tegnes i programvare i CI, og hver piksel koster
    viewport: { width: 1000, height: 700 },
    // WebGL uten skjermkort, så 3D-kartet kan tegnes i CI
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: {
    // Egen database i .state-e2e, som tømmes før hver kjøring. DEV_LOGIN slår på testbrukerne, bare på localhost.
    // TOKEN_KEY er en nøkkel som bare finnes her, for pgpilot-koden. ALLOWED_USERS har én oppdiktet adresse, så flyttingen
    // av lista inn i appen kan testes. Ingen ekte hemmeligheter eller adresser.
    command: `node -e "require('fs').rmSync('.state-e2e',{recursive:true,force:true})" && npx wrangler dev --persist-to .state-e2e --port ${PORT} --var DEV_LOGIN:1 --var TOKEN_KEY:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA --var 'ALLOWED_USERS:liste@example.com=Testperson Liste'`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
});
