// Lar enhetstestene importere src/worker.js i Node: «cloudflare:workers» finnes bare i Workers, så den pekes til en
// liten erstatning (tests/support/cloudflare-workers.mjs).
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') return { url: ${JSON.stringify(new URL('./cloudflare-workers.mjs', import.meta.url).href)}, shortCircuit: true };
    return next(specifier, context);
  }
`));
