// Kall til andre tjenester, med en tidsgrense. Uten den kan en treg tjeneste holde forespørselen åpen så lenge den vil.
// Hele svaret leses innenfor grensen. Med stream: true gjelder grensen bare til svaret begynner, for store filer som
// sendes rett videre: der er det nettet hos brukeren som avgjør hvor lang tid resten tar.
// Går tiden ut, kastes en feil med status 504, som API-et svarer med. Andre feil fra fetch går videre som de er.
export const TIMEOUT_MS = 15000;

export async function fetchOut(url, init = {}, { ms = TIMEOUT_MS, stream = false } = {}) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: stop.signal });
    if (stream || !res.body) return res;
    return new Response(await res.arrayBuffer(), { status: res.status, headers: res.headers });
  } catch (e) {
    if (stop.signal.aborted) throw Object.assign(new Error('Tjenesten vi henter fra, svarte ikke i tide. Prøv igjen om litt.'), { status: 504 });
    throw e;
  } finally { clearTimeout(timer); }
}
