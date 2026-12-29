// Tempoet for lagringer som kan vente (sporene fra bokmerket): opptil `max` om gangen. Er databasen overbelastet (503)
// eller svarer ikke serveren, går tempoet ned til én om gangen, med lengre og lengre pauser (minst det serveren ber om i
// Retry-After, høyst `maxWait` ms), og det går opp igjen ett steg for hver `up` lagrede på rad. Brukes av
// public/js/app/source.js, testet i tests/unit/pace.test.mjs.
export function pacer({ max = 4, tries = 6, up = 20, first = 5000, maxWait = 60e3, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }) } = {}) {
  let limit = max, streak = 0;
  return {
    get limit() { return limit; },
    /** Kjører fn til den lykkes. 401 og andre feil fra klienten (4xx) prøves ikke igjen. */
    async run(fn) {
      for (let i = 0; ; i++) {
        try {
          const r = await fn();
          if (++streak >= up && limit < max) { limit++; streak = 0; }
          return r;
        } catch (e) {
          if ((e.status >= 400 && e.status < 500) || i + 1 >= tries) throw e;
          limit = 1; streak = 0;
          await wait(Math.min(maxWait, Math.max((e.retryAfter || 0) * 1000, first * 2 ** i)));
        }
      }
    },
  };
}
