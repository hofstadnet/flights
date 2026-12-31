// Oppfølgingen av utstyret (Utstyr, #/utstyr): når vingen skal sjekkes og reserven pakkes om, ut fra dato og flytimer,
// og loggen over sjekker og vedlikehold. Ingen avhengigheter, så samme regler brukes i nettleseren og av serveren
// (påminnelsene til varslene på app.hofstad.net), og testes i tests/unit/gearplan.test.mjs.
//
// Dataene ligger på vingen og utstyret i brukerens egne lister (kv «wings» og «gear»):
//   lastCheck / packed: datoen for siste sjekk eller ompakking (som før)
//   checkMonths / months: intervallet i måneder, checkHours: intervallet i flytimer (valgfritt, bare vinger)
//   log: [{ id, date, kind, by, note }], nyeste først. Typene i KINDS, bare de med resets flytter neste frist.

export const KINDS = {
  sjekk: { label: 'Sjekk', resets: true },
  ompakking: { label: 'Ompakking', resets: true },
  trim: { label: 'Trimming', resets: false },
  reparasjon: { label: 'Reparasjon', resets: false },
  annet: { label: 'Annet', resets: false },
};
// Typene som passer: ompakking bare for reserven
export const kindsFor = (isReserve) => Object.keys(KINDS).filter((k) => isReserve || k !== 'ompakking');
export const SOON_DAYS = 30, SOON_HOURS = 10, MAX_LOG = 200;
export const LIMITS = { by: 60, note: 300 };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Dataene kommer fra brukerens egne lister og er ikke kontrollert på serveren: en ugyldig dato eller et urimelig
// intervall gir null, så punktet hoppes over i stedet for at siden eller varslene feiler.
export const validDate = (d) => typeof d === 'string' && DATE.test(d) && !Number.isNaN(Date.parse(d + 'T12:00:00Z'));
const months = (m, def = 24) => (Number.isInteger(+m) && +m >= 1 && +m <= 120 ? +m : def);
export function addMonths(d, m) {
  if (!validDate(d)) return null;
  const x = new Date(d + 'T12:00:00Z');
  x.setUTCMonth(x.getUTCMonth() + months(m));
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
}
const days = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

/** Standard intervall i måneder: reserven hvert halvår, alt annet hvert andre år. */
export const defaultMonths = (type) => (type === 'reserve' ? 6 : 24);

/**
 * Loggen, nyeste først. En sjekk registrert før loggen fantes (bare lastCheck), vises som en linje uten detaljer.
 * dateKey: 'lastCheck' for vinger, 'packed' for annet utstyr.
 */
export function logOf(item, dateKey = 'lastCheck') {
  const log = Array.isArray(item?.log) ? item.log.filter((e) => e && validDate(e.date)) : [];
  const last = item?.[dateKey];
  if (validDate(last) && !log.some((e) => KINDS[e.kind]?.resets && e.date === last)) {
    log.push({ id: 'old', date: last, kind: dateKey === 'packed' && item.type === 'reserve' ? 'ompakking' : 'sjekk', by: '', note: '', old: true });
  }
  return log.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Legger en linje i loggen og flytter datoen for siste sjekk når typen gjør det. Endrer item og gir det tilbake.
 * Linjen som bare var lastCheck, skrives inn som en egen linje, så historikken ikke forsvinner.
 */
export function addLog(item, entry, dateKey = 'lastCheck', uid = () => Math.random().toString(36).slice(2, 10)) {
  if (!entry || !validDate(entry.date) || !KINDS[entry.kind]) throw new Error('Ugyldig dato eller type');
  const log = logOf(item, dateKey).map(({ old, ...e }) => (old ? { ...e, id: uid() } : e));
  log.push({ id: uid(), date: entry.date, kind: entry.kind, by: clip(entry.by, LIMITS.by), note: clip(entry.note, LIMITS.note) });
  log.sort((a, b) => b.date.localeCompare(a.date));
  item.log = log.slice(0, MAX_LOG);
  const lastReset = item.log.find((e) => KINDS[e.kind]?.resets);
  if (lastReset) item[dateKey] = lastReset.date;
  return item;
}

/** Fjerner en linje. Datoen for siste sjekk blir den nyeste sjekken som er igjen (eller står, når loggen er tom). */
export function removeLog(item, id, dateKey = 'lastCheck', uid = () => Math.random().toString(36).slice(2, 10)) {
  const log = logOf(item, dateKey).filter((e) => e.id !== id).map(({ old, ...e }) => (old ? { ...e, id: uid() } : e));
  item.log = log;
  const lastReset = log.find((e) => KINDS[e.kind]?.resets);
  item[dateKey] = lastReset ? lastReset.date : null;
  return item;
}

/** Flytid, turer og starter etter en dato (turene med vingen). */
export function usageSince(flights, since) {
  const l = (flights || []).filter((f) => !since || String(f.date || '') >= since);
  const n = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 0);
  return { n: l.length, starts: l.reduce((s, f) => s + (n(f.starts) || 1), 0), sec: l.reduce((s, f) => s + n(f.duration), 0) };
}

/**
 * Status for en egen vinge i bruk: { last, dueDate, dueHours, used, status, why } eller null når den ikke følges opp
 * (pensjonert, lånt, eller ingen sjekk registrert). status: 'forfalt', 'snart' eller 'ok'. why: hva som utløser.
 */
export function wingStatus(w, flights, today) {
  if (!w || !w.active || (w.ownership && w.ownership !== 'egen') || !validDate(w.lastCheck)) return null;
  const used = usageSince(flights, w.lastCheck);
  const dueDate = addMonths(w.lastCheck, w.checkMonths);
  if (!dueDate) return null;
  const dueHours = +w.checkHours > 0 && +w.checkHours <= 10000 ? +w.checkHours : null;
  const h = used.sec / 3600, left = days(today, dueDate);
  let status = 'ok', why = 'dato';
  if (left < 0) status = 'forfalt';
  else if (dueHours && h >= dueHours) { status = 'forfalt'; why = 'timer'; }
  else if (left <= SOON_DAYS) status = 'snart';
  else if (dueHours && h >= dueHours - SOON_HOURS) { status = 'snart'; why = 'timer'; }
  return { last: w.lastCheck, dueDate, dueHours, used, status, why };
}

/** Status for annet utstyr: { last, dueDate, status } eller null uten dato for siste sjekk/ompakking. */
export function gearStatus(x, today) {
  if (!x || !validDate(x.packed) || x.retired) return null;
  const dueDate = addMonths(x.packed, months(x.months, defaultMonths(x.type)));
  if (!dueDate) return null;
  const left = days(today, dueDate);
  return { last: x.packed, dueDate, status: left < 0 ? 'forfalt' : left <= SOON_DAYS ? 'snart' : 'ok', why: 'dato' };
}

const idPart = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'x';
const fmt = (d) => { const [y, m, dd] = String(d).split('-'); return `${+dd}.${+m}.${y}`; };
const hrs = (sec) => (Math.round(sec / 360) / 10).toLocaleString('nb-NO');

/**
 * Påminnelsene: vinger og utstyr som er forfalt eller snart skal sjekkes, forfalte først, så etter frist.
 * flightsOf(wingId) gir turene med vingen. Formen følger «varsler» i kontrakten for den samlede siden
 * (hofstadnet/app, contracts/produkt/v1.json): id, category, title, due, tone, note, href.
 */
export function reminders(wings, gear, flightsOf, today) {
  const out = [];
  for (const w of wings || []) {
    if (!w || typeof w !== 'object') continue;
    const s = wingStatus(w, flightsOf(w.id), today);
    if (!s || s.status === 'ok') continue;
    const name = clip(w.name, 50) || 'vingen';
    const timer = s.dueHours ? ` av ${s.dueHours}` : '';
    out.push({ id: `utstyr-${idPart(w.id)}-sjekk`, category: 'utstyr', title: `Sjekk av ${name}`, due: s.dueDate,
      tone: s.status === 'forfalt' ? 'bad' : 'warn',
      note: s.why === 'timer' ? `${hrs(s.used.sec)}${timer} flytimer siden sjekken ${fmt(s.last)}` : `${s.status === 'forfalt' ? 'Forfalt' : 'Frist'} ${fmt(s.dueDate)} · ${hrs(s.used.sec)} t siden sist`,
      href: '#/utstyr' });
  }
  for (const x of gear || []) {
    const s = gearStatus(x, today);
    if (!s || s.status === 'ok') continue;
    const what = x.type === 'reserve' ? 'Ompakking av' : 'Sjekk av';
    out.push({ id: `utstyr-${idPart(x.id)}-${x.type === 'reserve' ? 'pakk' : 'sjekk'}`, category: 'utstyr', title: `${what} ${clip(x.name, 50) || 'utstyret'}`, due: s.dueDate,
      tone: s.status === 'forfalt' ? 'bad' : 'warn', note: `${s.status === 'forfalt' ? 'Forfalt' : 'Frist'} ${fmt(s.dueDate)} · sist ${fmt(s.last)}`, href: '#/utstyr' });
  }
  return out.sort((a, b) => (a.tone === b.tone ? a.due.localeCompare(b.due) : a.tone === 'bad' ? -1 : 1));
}
