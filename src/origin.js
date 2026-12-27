// Hvilke opphav som får sende endringer med innloggingen (CSRF-sjekken i worker.js). Tjenestens eget opphav, og den
// samlede siden (APP_ORIGINS i wrangler.jsonc, hofstadnet/app beslutning 0002), der Flylogg vises under /flylogg/ over
// service binding. Andre nettsider kan ikke sette Origin selv.
export function allowedOrigin(origin, url, env = {}) {
  if (!origin) return true;
  if (origin === url.origin) return true;
  return String(env.APP_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(origin);
}
