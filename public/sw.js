// Service worker for Flylogg. To oppgaver:
// 1. «Del til» fra andre apper (beslutning 0019): tar imot filene som deles til Flylogg (share_target i
//    manifest.webmanifest), legger dem i nettleserens IndexedDB og sender videre til Logg tur, der den vanlige importen
//    leser dem (takeShared i js/app/overview.js).
// 2. Uten nett (beslutning 0045): siden og filene den laster, lagres når de hentes, så Flylogg åpner uten dekning. Nettet
//    spørres alltid først, så en ny versjon brukes straks. API-et (/api/) går aldri hit: turlista uten nett er kopien i
//    js/store.js, som ryddes ved utlogging. Bare vanlige svar fra egen opprinnelse lagres, aldri en videresending.
//
// Grensene under hindrer at en app fyller lagringen. Filene ligger bare til importen har lest dem, og høyst ett døgn.
'use strict';

const DB = 'flylogg-delt', STORE = 'filer', KEY = 'siste';
// Mappen siden står i: / på egen adresse, eller stien på en samlet side (docs/grunnsti.md). Alle adresser regnes herfra.
const BASE = new URL('./', self.registration?.scope || self.location.href).pathname;
const MAX_FILES = 500, MAX_BYTES = 300 * 1024 * 1024;

// Mellomlageret for siden. Bare egne (PREFIX) ryddes, fordi flere deler deler opphav på den samlede siden.
const PREFIX = 'flylogg-skall-';
const SHELL = `${PREFIX}v1`;
const TIMEOUT_MS = 6000;
// Filene under v/<sum>/ endres aldri (scripts/dist.mjs). De eldste kastes når det er flere enn dette.
const MAX_ENTRIES = 400;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  // Der nettleseren støtter det, går API-et og innloggingen utenom denne fila, så de ikke venter på den
  if (e.addRoutes) {
    e.waitUntil(e.addRoutes([
      { condition: { urlPattern: `${BASE}del`, requestMethod: 'post' }, source: 'fetch-event' },
      { condition: { urlPattern: `${BASE}api/*` }, source: 'network' },
      { condition: { urlPattern: '/cdn-cgi/*' }, source: 'network' },
    ]).catch(() => {}));
  }
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

// Svar serveren har sagt ikke skal lagres (no-store eller private), lagres heller ikke her
const storable = (r) => r && r.ok && r.type === 'basic' && !r.redirected && !/\b(?:no-store|private)\b/i.test(r.headers.get('Cache-Control') || '');

async function trim(c) {
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) await c.delete(k);
}

// Nettet først. Svarer det ikke innen TIMEOUT_MS, eller ikke i det hele tatt, brukes siste lagrede kopi. Filer under v/
// har summen i adressen og hentes bare én gang.
async function shell(req) {
  const url = new URL(req.url);
  const page = req.mode === 'navigate';
  const key = page && (url.pathname === BASE || url.pathname === `${BASE}index.html`) ? BASE : url.pathname;
  const c = await caches.open(SHELL);
  if (url.pathname.startsWith(`${BASE}v/`)) {
    const hit = await c.match(key);
    if (hit) return hit;
  }
  try {
    const r = await fetch(req, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (storable(r)) { await c.put(key, r.clone()); trim(c).catch(() => {}); }
    return r;
  } catch (err) {
    const hit = (await c.match(key)) || (page ? await c.match(BASE) : null);
    if (hit) return hit;
    throw err;
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function keep(files) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ at: Date.now(), files }, KEY);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// En deling fra en annen app kommer fra nettleseren selv, uten en side bak. Et skjema på en annen nettside som poster
// hit, har den siden som referrer, og avvises uten at noe lagres. (Sec-Fetch-Site settes etter service workeren og kan
// ikke leses her.) En side som skjuler referrer, slipper gjennom, så Logg tur ber brukeren se over filene før lagring.
function foreign(req) {
  if (!req.referrer || req.referrer === 'about:client') return false;
  try { return new URL(req.referrer).origin !== self.location.origin; } catch { return true; }
}

async function receive(req) {
  if (foreign(req)) return Response.redirect(`${BASE}#/logg/delt-avvist`, 303);
  let to = `${BASE}#/logg/delt`;
  try {
    const form = await req.formData();
    const files = [];
    let bytes = 0;
    for (const f of form.getAll('filer')) {
      if (!(f instanceof File) || !f.size) continue;
      if (files.length >= MAX_FILES || bytes + f.size > MAX_BYTES) { to = `${BASE}#/logg/delt-mange`; break; }
      bytes += f.size; files.push(f);
    }
    await keep(files);
  } catch { to = `${BASE}#/logg/delt-feil`; }
  return Response.redirect(to, 303);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  if (req.method === 'POST' && url.pathname === `${BASE}del`) { e.respondWith(receive(req)); return; }
  // Bare egne filer, uten spørrestreng (?egen, ?fl= og lignende går rett til nettet), aldri API-et
  if (req.method !== 'GET' || url.search || url.pathname.startsWith(`${BASE}api/`) || url.pathname.startsWith('/cdn-cgi/')) return;
  e.respondWith(shell(req));
});
