// Lagring på serveren (src/worker.js): turer i D1, sporfiler i R2, vinger og egne flysteder per bruker.
// Turene hentes én gang og holdes i minnet. Endringer sendes til serveren, som sjekker eier og synlighet.
(function () {
  'use strict';
  // Tilfeldige id-er som ikke kan gjettes (14 tegn, om lag 72 bit), så ingen kan legge noe på en id før turen finnes
  const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(14)), (b) => (b % 36).toString(36)).join('');
  const SERVER_KEYS = ['wings', 'sites', 'prefs', 'gear', 'siteRegions', 'tasks'];

  let me = null, denied = false, failed = false, failedKonto = false, kv = {}, flights = null, sharedSites = [];
  // Versjonen og verdien slik serveren sist hadde dem, per innstilling og per egen tur. Lagrer en annen fane eller
  // bokmerket i mellomtiden, svarer serveren 409, og endringene slås sammen med merge3 i stedet for å skrive over.
  let kvRev = {}, kvBase = {};
  const flightBase = new Map();
  const pending = new Set();
  // Satt når siden lastes på nytt fordi brukeren logger ut eller innloggingen er borte. Svar som kommer etterpå, gis
  // ikke videre, så det ikke dukker opp feilmeldinger mens siden lastes.
  let leaving = false;
  const never = () => new Promise(() => {});

  // Det som lagres om brukeren i nettleseren (ikke tema, design og fullskjermvalget). Ryddes ved utlogging, når
  // innloggingen er borte og når en annen bruker logger inn i samme nettleser (ASVS V14.3.1).
  const USER_LOCAL = ['extAir'];
  const LOCAL_OWNER = 'flylogg.localOwner';
  // Filer delt fra en annen app (sw.js, beslutning 0019) som ikke er lest inn ennå. Slettes ved utlogging og når en annen
  // bruker logger inn. En deling før første innlogging får stå, så den kan leses inn etter innloggingen.
  const dropShared = () => { try { indexedDB.deleteDatabase('flylogg-delt'); } catch { /* lagring av */ } };
  // Oversikten over lagrene som er om brukeren, for den felles utloggingen på app.hofstad.net og i Konto
  // (shell/v1/local.js i hofstadnet/account): «Logg ut» der rydder det som står her, før Access logger ut.
  const REGISTRY = 'hn.lokalt.flylogg';
  const register = () => { try { localStorage.setItem(REGISTRY, JSON.stringify({ ls: [...USER_LOCAL.map((k) => 'flylogg.' + k), LOCAL_OWNER], caches: [COPY], idb: ['flylogg-delt'] })); } catch { /* lagring av */ } };
  function clearLocal() {
    // En kopi som venter på å skrives (refreshCopy), skal ikke lage mellomlageret på nytt etter utloggingen
    clearTimeout(copyTimer); copyMeta = null;
    try { USER_LOCAL.forEach((k) => localStorage.removeItem('flylogg.' + k)); localStorage.removeItem(LOCAL_OWNER); localStorage.removeItem(REGISTRY); } catch { /* lagring av */ }
    return dropCopy();
  }
  // Kopi av turlista i nettleseren, så den bare hentes på nytt når noe er endret. Serveren spørres alltid først
  // (?have=<versjon>), så en gammel kopi vises aldri. Uten lagring i nettleseren hentes turene som vanlig.
  const COPY = 'flylogg-turer', COPY_KEY = '/turer';
  const dropCopy = async () => { try { await caches.delete(COPY); } catch { /* lagring av */ } };
  const readCopy = async () => { try { return (await (await caches.open(COPY)).match(COPY_KEY)) || null; } catch { return null; } };
  // Uten nett (beslutning 0045): hvem som var innlogget og innstillingene deres, i samme mellomlager som turlista, så de
  // ryddes sammen med den. Bare feltene siden trenger for å vise egne turer. Ingen e-post, ingen nøkler.
  const ME_KEY = '/meg';
  const OFFLINE_MAX_MS = 30 * 86400e3;
  const saveMe = async (user, settings) => {
    const u = { id: user.id, name: user.name, fullName: user.fullName, club: user.club, clubShort: user.clubShort, owner: user.owner, admin: user.admin, provider: user.provider };
    try { await (await caches.open(COPY)).put(ME_KEY, new Response(JSON.stringify({ at: Date.now(), user: u, kv: settings }))); } catch { /* lagring av */ }
  };
  async function readOffline() {
    try {
      const owner = localStorage.getItem(LOCAL_OWNER);
      const c = await caches.open(COPY);
      const m = await c.match(ME_KEY), f = await c.match(COPY_KEY);
      const j = m && await m.json();
      // Bare den som sist var innlogget i nettleseren, og høyst 30 dager gammelt
      if (!j || !owner || j.user?.id !== owner || !(Date.now() - j.at < OFFLINE_MAX_MS)) return null;
      const list = f ? await f.json() : { flights: [], sites: [] };
      return { at: j.at, user: { ...j.user, extRead: false, ask: false }, kv: j.kv || {}, list };
    } catch { return null; }
  }
  // Nettfeil, ikke svar fra serveren: fetch avviser uten status, eller tiden gikk ut
  const netFail = (e) => e && e.status === undefined && (e instanceof TypeError || e.name === 'TimeoutError' || e.name === 'AbortError');
  let offline = null;
  // Etter en lagring eller sletting skrives kopien på nytt med det som er i minnet, med versjonen den ble hentet med.
  // Serveren har da en nyere versjon, så neste henting på nett gir hele lista og ikke denne kopien.
  // Resten av svaret (versjonen og det serveren bruker for å sende bare endringer) følger med uendret.
  let copyMeta = null, copyTimer = 0;
  function refreshCopy() {
    if (offline || leaving || !flights || !copyMeta || !me) return;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (leaving || !copyMeta || !me) return;
      saveCopy({ ...copyMeta, flights: [...flights.values()], sites: sharedSites }); saveMe(me, kv);
    }, 300);
  }
  const saveCopy = async (j) => { try { await (await caches.open(COPY)).put(COPY_KEY, new Response(JSON.stringify(j), { headers: { 'X-Versjon': j.v, 'X-Mx': String(j.mx || '') } })); } catch { /* lagring av */ } };
  const knownHere = () => { try { return !!localStorage.getItem(LOCAL_OWNER); } catch { return false; } };
  function claimLocal(id) {
    try {
      const before = localStorage.getItem(LOCAL_OWNER);
      if (before !== id) { clearLocal(); if (before) dropShared(); localStorage.setItem(LOCAL_OWNER, id); }
      register();
    } catch { /* lagring av */ }
  }

  // opts.timeout: avbryt etter så mange ms. opts.noReload: kast en feil i stedet for å laste siden på nytt når
  // innloggingen er utløpt, slik at en lang henting kan si fra i stedet for å forsvinne.
  // Sporings-ID (W3C traceparent) for hvert kall: tilfeldig, følger handlingen og ikke personen, og lagres ikke. Ved feil
  // viser meldingen de 8 første tegnene som feilkode, som kan slås opp i Avansert på statussiden.
  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
  const traceparent = () => `00-${hex(16)}-${hex(8)}-01`;
  async function call(method, path, body, opts = {}, n = 0) {
    // Uten nett vises bare det som er lagret. Ingenting lagres på gjetning for å sendes senere.
    if (offline && method !== 'GET') throw Object.assign(new Error('Uten nett: endringen kan ikke lagres nå. Prøv igjen når du har nett.'), { status: 0, offline: true });
    const tp = traceparent();
    const r = await fetch('api' + path, {
      method, credentials: 'same-origin', redirect: 'manual',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), 'X-Flylogg': '1', traceparent: tp, ...(opts.headers || {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: opts.timeout ? AbortSignal.timeout(opts.timeout) : undefined,
    });
    // 503: databasen er opptatt. Oppslag og lagringer som kan gjentas (PUT og DELETE) prøves to ganger til, etter 2 og 5
    // sekunder. Ble en lagring likevel utført, gir neste forsøk 409, og sammenslåingen gir samme verdi.
    if (r.status === 503 && (method === 'GET' || method === 'PUT' || method === 'DELETE' || opts.retry) && n < 2) { await new Promise((ok) => { setTimeout(ok, n ? 5000 : 2000); }); return call(method, path, body, opts, n + 1); }
    // Cloudflare Access sender en videresending til innloggingen når økten er utløpt. Da lastes siden på nytt, og
    // forsiden ber om ny innlogging.
    if ((r.type === 'opaqueredirect' || r.status === 401) && opts.noReload) throw Object.assign(new Error('Innloggingen er utløpt'), { status: 401 });
    if ((r.type === 'opaqueredirect' || r.status === 401) && (me || leaving)) {
      if (!leaving) { leaving = true; me = null; location.reload(); }
      return never();
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = r.status >= 500 ? (/^[0-9a-f]{8}$/.test(j.code || '') ? j.code : tp.slice(3, 11)) : null;
      // retryAfter: sekundene serveren ber om, når databasen er overbelastet (bokmerket venter så lenge)
      throw Object.assign(new Error((j.error || 'Serveren svarte ' + r.status) + (code ? ` (feilkode ${code})` : '')), { status: r.status, body: j, code, retryAfter: Number(r.headers.get('Retry-After')) || 0 });
    }
    return j;
  }

  // Tre-veis sammenslåing: base er verdien begge endret fra, mine er endringene her, theirs er det serveren har nå.
  // Det bare én side endret, vinner. Endret begge samme verdi, vinner den her. Lister med id (vinger, startsteder,
  // utstyr) slås sammen per id, og objekter per nøkkel. undefined betyr at verdien er borte.
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const byId = (l) => Array.isArray(l) && l.every((x) => isObj(x) && x.id != null);
  function merge3(base, mine, theirs) {
    if (same(mine, base)) return theirs;
    if (same(theirs, base) || same(mine, theirs)) return mine;
    if (isObj(mine) && isObj(theirs)) {
      const b = isObj(base) ? base : {}, out = {};
      for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine), ...Object.keys(b)])) { const v = merge3(b[k], mine[k], theirs[k]); if (v !== undefined) out[k] = v; }
      return out;
    }
    if (byId(mine) && byId(theirs) && (base === undefined || base === null || byId(base))) {
      const map = (l) => new Map((l || []).map((x) => [String(x.id), x])), b = map(base), m = map(mine), t = map(theirs);
      const out = [];
      for (const id of new Set([...t.keys(), ...m.keys()])) { const v = merge3(b.get(id), m.get(id), t.get(id)); if (v !== undefined) out.push(v); }
      return out;
    }
    return mine;
  }
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

  // Innstillingene lagres én om gangen per nøkkel, med versjonen de ble endret fra
  const kvChain = {};
  function saveKv(k) {
    const p = (kvChain[k] || Promise.resolve()).catch(() => {}).then(async () => {
      for (let n = 0; ; n++) {
        const v = kv[k];
        try {
          const j = await call('PUT', '/kv/' + k, v, { headers: { 'X-Versjon': String(kvRev[k] ?? 0) } });
          kvRev[k] = j.rev; kvBase[k] = clone(v); refreshCopy(); return;
        } catch (e) {
          if (e.status !== 409 || n >= 3) throw e;
          kv[k] = merge3(kvBase[k], kv[k], e.body?.value ?? undefined) ?? kv[k];
          kvBase[k] = clone(e.body?.value ?? undefined); kvRev[k] = e.body?.rev ?? 0;
        }
      }
    });
    kvChain[k] = p;
    return p;
  }
  // Bilder (profilbilde, klubblogo) sendes som de er, ikke som JSON
  async function upload(path, blob) {
    const r = await fetch('api' + path, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': blob.type, 'X-Flylogg': '1' }, body: blob });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Serveren svarte ' + r.status);
    return j;
  }
  // Lagring i bakgrunnen (innstillinger): feil vises, men stopper ikke siden
  function bg(p) {
    pending.add(p);
    p.catch((e) => { const t = document.getElementById('toast'); if (t) { t.textContent = 'Kunne ikke lagre: ' + e.message; t.hidden = false; } })
      .finally(() => pending.delete(p));
    return p;
  }

  const unconfirmed = {};
  const LS = {
    get(k, d) {
      if (k === 'session') return me ? { name: me.name, fullName: me.fullName, provider: me.provider } : d;
      if (SERVER_KEYS.includes(k)) return kv[k] ?? d;
      try { return JSON.parse(localStorage.getItem('flylogg.' + k)) ?? d; } catch { return d; }
    },
    set(k, v) {
      if (SERVER_KEYS.includes(k)) { kv[k] = v; bg(saveKv(k)); return; }
      localStorage.setItem('flylogg.' + k, JSON.stringify(v));
    },
    // Som set, men verdien gjelder først når serveren har bekreftet den. Brukes for valg der en feil ikke må
    // gjelde videre i det stille, som synligheten for nye turer.
    // Mens serveren ikke har svart, er verdien ikke bekreftet (unconfirmed).
    async save(k, v) {
      if (!SERVER_KEYS.includes(k)) { LS.set(k, v); return; }
      const before = kv[k];
      kv[k] = v; unconfirmed[k] = (unconfirmed[k] || 0) + 1;
      try { await saveKv(k); } catch (e) { if (same(kv[k], v)) kv[k] = before; throw e; } finally { unconfirmed[k]--; }
    },
    confirmed: (k) => !unconfirmed[k],
  };

  // Svar som er dyre for databasen (alle klubbturene), huskes i fem minutter i denne fanen
  const memo = new Map();
  function cached(key, fn) {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.t < 300000) return hit.p;
    const p = fn(); memo.set(key, { t: Date.now(), p }); p.catch(() => memo.delete(key));
    return p;
  }
  const forget = () => memo.clear();

  const merge = (old, d) => window.FlightCopy.merge(old, d); // js/flightcopy.js
  async function load() {
    const copy = await readCopy(), have = copy?.headers.get('X-Versjon'), mx = copy?.headers.get('X-Mx');
    let j = await call('GET', '/flights' + (have ? '?' + new URLSearchParams({ have, ...(mx ? { since: mx } : {}) }) : ''));
    if (j.same) j = await copy.json().catch(() => call('GET', '/flights'));
    else if (j.delta) { j = merge(await copy.json().catch(() => ({})), j) || await call('GET', '/flights'); saveCopy(j); }
    else saveCopy(j);
    { const { flights: _f, sites: _s, same: _x, ...meta } = j; copyMeta = meta.v ? meta : null; }
    flights = new Map(j.flights.map((f) => [f.id, f]));
    flightBase.clear();
    for (const f of j.flights) if (f.own) flightBase.set(f.id, clone(f));
    sharedSites = j.sites || [];
  }

  // Kjøres før app.js: hvem er logget inn, og innstillingene deres. Uten innlogging svarer Access med en
  // videresending (status 0 med redirect: 'manual'), og lokalt svarer Workeren 401. Da vises forsiden.
  const ready = (async () => {
    // 403: innlogget med Google, men kontoen har ikke tilgang (beslutning 0008). Forsiden sier det.
    // Har noen vært innlogget i nettleseren før, hentes turene samtidig, i stedet for etter at /me har svart.
    const early = knownHere() ? load() : null;
    early?.catch(() => {}); // feilen behandles under
    try { const j = await call('GET', '/me', undefined, { timeout: 15000 }); me = j.user; window.HnSso?.signedIn(); kv = j.kv || {}; kvRev = j.kvRev || {}; kvBase = clone(kv); claimLocal(me.id); await (early || load()); saveMe(me, kv); } catch (e) {
      // Uten nett: siste lagrede turliste for den som sist var innlogget her, bare til lesing (beslutning 0045)
      const snap = netFail(e) ? await readOffline() : null;
      if (snap) {
        offline = { at: snap.at };
        me = snap.user; kv = snap.kv; kvBase = clone(kv);
        flights = new Map((snap.list.flights || []).map((f) => [f.id, f]));
        flightBase.clear();
        sharedSites = snap.list.sites || [];
        return;
      }
      // 401, 403 og videresending til innloggingen: ingen gyldig innlogging, så det lokale om brukeren ryddes
      if (e.status === 401 || e.status === 403 || e.status === 0) clearLocal();
      // Alt annet er feil på serveren eller nettet. Er brukeren alt kjent, viser siden selv feilen (route i js/app/router.js).
      // Felles innlogging (js/sso.js): uten tilgang her prøver ikke siden automatisk igjen
      if (e.status === 403) { denied = true; window.HnSso?.denied(); } else if (e.status !== 401 && e.status !== 0) { failed = !me; failedKonto = !!e.body?.konto; console.error(e); }
    }
  })();

  window.Store = {
    uid, LS, ready,
    get me() { return me; },
    get denied() { return denied; },
    get failed() { return failed; },
    // Konto svarte ikke da tilgangen skulle sjekkes (503 med konto: true fra src/access.js)
    get failedKonto() { return failedKonto; },
    // { at }: viser lagrede turer uten nett, hentet fra serveren sist ved `at` (ms). null når siden er på nett.
    get offline() { return offline; },
    get sharedSites() { return sharedSites; },
    async login(user, provider) { await call('POST', '/login', { user, provider }); location.reload(); },
    local: ['localhost', '127.0.0.1'].includes(location.hostname),
    // Den felles utloggingen (shell/v1/local.js) rydder det som er meldt fra om. Her bare det som må skje først.
    prepareLogout() { leaving = true; dropShared(); window.HnSso?.clear(); },
    async logout() {
      leaving = true; dropShared(); await clearLocal();
      // Hintet om innlogging gjelder alle sidene på domenet (js/sso.js), og fjernes før Access logger ut overalt
      window.HnSso?.clear();
      if (!this.local) { location.href = '/cdn-cgi/access/logout'; return; }
      await call('POST', '/logout'); location.reload();
    },
    async allFlights() { if (!flights) await load(); return [...flights.values()]; },
    async getFlight(id) { if (!flights) await load(); return flights.get(id); },
    async putFlight(f) {
      if (f.own === false) throw new Error('Turen tilhører en annen bruker');
      const strip = (x) => { if (!x) return undefined; const { own, sharedBy, rev, ...d } = x; return d; };
      let data = strip(f), base = flightBase.get(f.id), ver = base ? base.rev : (f.rev ?? 0);
      // Sidene endrer turen i lista (f) før den lagres. Feiler lagringen, står lista igjen med den siste versjonen serveren
      // har bekreftet, så turen ikke ser lagret ut (privat i nettleseren, delt på serveren). Endringene står igjen i f.
      try { await save(); } catch (e) {
        const ok = base || flightBase.get(f.id);
        if (!e.deleted && ok && flights && flights.get(f.id) === f) flights.set(f.id, { ...clone(ok), own: true });
        throw e;
      }
      async function save() {
        for (let n = 0; ; n++) {
          try {
            const j = await call('PUT', '/flights/' + encodeURIComponent(f.id), data, { headers: { 'X-Versjon': String(ver ?? 0) } });
            // Tall som ikke kan stemme med sporet, er satt til null av serveren (src/trackcheck.js)
            if (j.capped) { data = { ...data, capped: j.capped, stats: j.stats, duration: j.duration, starts: j.starts }; Object.assign(f, { capped: j.capped, stats: j.stats, duration: j.duration, starts: j.starts }); }
            else if (f.capped) { delete f.capped; delete data.capped; }
            flightBase.set(f.id, clone({ ...data, rev: j.rev }));
            f.rev = j.rev;
            break;
          } catch (e) {
            // Samme spor eller samme tur hos kilden eller i appkoblingen er lagret fra før: turen lagres ikke på nytt
            if (e.status === 409 && e.body && 'duplicate' in e.body) throw Object.assign(new Error('Turen finnes fra før'), { status: 409, duplicate: e.body.duplicate || true });
            // Lagret et annet sted i mellomtiden (en annen fane eller bokmerket): endringene her legges oppå
            if (e.status !== 409 || n >= 3) throw e;
            // Hvordan turen er nå. Bare et 404 betyr at den er borte: en nettfeil gir feilen videre, så ingenting lagres på gjetning.
            let cur = e.body?.current;
            if (!cur) {
              try { cur = await call('GET', '/flights/' + encodeURIComponent(f.id)); } catch (g) { if (g.status !== 404) throw e; cur = null; }
            }
            // Slettet et annet sted (en annen fane eller enhet): turen lages ikke på nytt i det stille, og sporet er borte.
            // Endringene står igjen i f, så siden kan tilby å lagre dem som en ny tur.
            if (!cur && (base || (f.rev ?? 0) > 0)) {
              flights && flights.delete(f.id); flightBase.delete(f.id);
              throw Object.assign(new Error('Turen er slettet et annet sted, så endringene er ikke lagret'), { status: 410, deleted: true });
            }
            data = merge3(strip(base), data, strip(cur)) ?? data;
            base = cur ? clone(cur) : undefined; ver = cur ? cur.rev : 0;
            for (const k of Object.keys(f)) if (!['own', 'sharedBy', 'rev'].includes(k) && !(k in data)) delete f[k];
            Object.assign(f, data);
          }
        }
        f.own = true; flights && flights.set(f.id, f);
        refreshCopy();
      }
    },
    // Vingeregisteret: alle modellene, og koblingen for vingenavn (names)
    wingModels: (names = []) => (names.length ? call('GET', '/wings/models?' + new URLSearchParams(names.map((n) => ['name', n]))) : cached('wingModels', () => call('GET', '/wings/models'))),
    // Formen og fargene til vingene i 3D (items: [{ text, pick, pilot }]), og fargen eieren setter på en klubbpilots vinge
    wingShapes: (items) => call('POST', '/wings/shapes', { items }).then((x) => x.shapes),
    wingColors: (model) => call('GET', '/wings/colors?' + new URLSearchParams({ model })).then((x) => x.colors),
    // Produsentene i vingeregisteret, og siden for én produsent med modellene og generasjonene (src/makerinfo.js)
    wingMakers: () => cached('wingMakers', () => call('GET', '/wings/makers').then((x) => x.makers)),
    wingMaker: (slug) => cached('wingMaker:' + slug, () => call('GET', '/wings/makers/' + encodeURIComponent(slug))),
    // Fakta om én modell: produsentens side, størrelser, vekt, klasse og testene (src/wingspecs.js)
    wingInfo: (id) => call('GET', '/wings/info/' + encodeURIComponent(id)).then((x) => x.info),
    // Nytt utstyr på markedet (bare eieren): lista, og skjul/vis igjen
    wingMarket: () => call('GET', '/wings/market'),
    wingMarketSeen: (key, seen = true) => call('POST', '/wings/market/seen', { key, seen }),
    setWingColor: (pilot, model, pick) => call('PUT', '/wings/colors', { pilot, model, pick }),
    wingFigures: () => call('GET', '/wings/figures').then((x) => x.figures),
    setWingFigure: (pilot, figure) => call('PUT', '/wings/figures', { pilot, figure }),
    // Personlige API-tokener (bare lesing)
    // Andre piloters turer fra kilden, bare for den som hentet dem
    ext: {
      // q: { stats: 1, year, cls } gir flere tall per pilot, for et år og en klasse
      pilots: (club, q = {}) => call('GET', '/ext/pilots?' + new URLSearchParams({ ...(club ? { club } : {}), ...q })), setHidden: (id, hidden) => (forget(), call('PUT', '/ext/pilots/' + id, { hidden })), remove: (id) => (forget(), call('DELETE', '/ext/pilots/' + id)), merge: (id, into) => (forget(), call('POST', '/ext/pilots/' + id + '/merge', { into })), unmerge: (id) => (forget(), call('POST', '/ext/pilots/' + id + '/unmerge', {})), refetch: (id) => call('POST', '/ext/pilots/' + id + '/refetch', {}), issues: () => call('GET', '/ext/issues'), days: () => cached('days', () => call('GET', '/ext/days')), times: (flights) => { const body = { flights }; return cached('times:' + JSON.stringify(flights), () => call('POST', '/ext/times', body, { retry: true })); }, retryEmpty: (trips) => call('POST', '/ext/issues/retry-empty', { trips }),
      // Gi en klubbpilots turer til brukeren til piloten (kopi), og turene andre har gitt meg
      link: (id, user) => (forget(), call('PUT', '/ext/pilots/' + id + '/link', { user })), shared: () => call('GET', '/ext/shared').then((x) => x.shares),
      import: (pilots, flights) => call('POST', '/ext/import', { pilots, flights }), missingTracks: () => call('GET', '/ext/missing-tracks'),
      missingSites: () => call('GET', '/ext/missing-sites').then((x) => x.sites), putSite: (s) => call('PUT', '/ext/sites/' + encodeURIComponent(s.startId), s),
      estimateSites: () => (forget(), call('POST', '/ext/sites/estimate', {})),
      clubStats: (q = {}) => call('GET', '/ext/club-stats?' + new URLSearchParams(q)),
      // Vingene klubbpilotene flyr (vingeregisteret), pilotene på én vinge, og retting av koblingen for en tekst
      wings: (club) => call('GET', '/ext/wings' + (club ? '?club=' + encodeURIComponent(club) : '')), wing: (id) => call('GET', '/ext/wings/' + encodeURIComponent(id)),
      // Også klubbene, årene og fylkene per modell (Hvem flyr hva, produsentsidene)
      wingsMore: () => call('GET', '/ext/wings?more=1'),
      fixWing: (text, id) => call('PUT', '/ext/wings-fix', { text, id }),
      siteStats: (q = {}) => call('GET', '/ext/site-stats?' + new URLSearchParams(q)).then((x) => x.sites),
      // Det samme uten turene som alt er i Flylogg (exclude: tur-ID-ene hos kilden), til Kart
      siteStatsSkip: (year, exclude) => call('POST', '/ext/site-stats', { year: year || null, exclude }).then((x) => x.sites),
      // Bildene på turene (src/extphotos.js): turene med bilde som ikke er hentet, og lagring av en størrelse.
      // q: { w, h } for det store bildet, { none: 1 } når kilden ikke hadde noe bilde likevel
      missingPhotos: () => call('GET', '/ext/missing-photos').then((x) => x.trips || []),
      putPhoto: (tripId, blob, small, q = {}) => upload('/ext/photos/' + tripId + (small ? '.s' : '') + '?' + new URLSearchParams(q), blob),
      noPhoto: (tripId) => call('PUT', '/ext/photos/' + tripId + '?none=1', {}),
      flights: (q = {}) => call('GET', '/ext/flights?' + new URLSearchParams(q)), putTrack: (tripId, kml) => call('PUT', '/ext/tracks/' + tripId, { kml }, { timeout: 60000, noReload: true }),
      sync: () => call('GET', '/ext/sync').then((x) => x.sync), setSync: (b) => call('PUT', '/ext/sync', b).then((x) => x.sync),
      page: (b) => call('POST', '/ext/sync/page', b), startScans: () => call('GET', '/ext/sync/starts'), syncDone: (clubs = [], prevYear = []) => call('POST', '/ext/sync/done', { clubs, prevYear }), syncYears: (years) => call('POST', '/ext/sync/done', { years }),
      // Klubbene hos kilden: alle kjente, med kortnavn og antall hentede piloter. setClub velger om en klubb hentes.
      clubs: () => call('GET', '/ext/clubs').then((x) => x.clubs), setClub: (id, harvest) => (forget(), call('PUT', '/ext/sync/clubs/' + encodeURIComponent(id), { harvest }).then((x) => x.clubs)),
      setClubs: (ids, harvest) => (forget(), call('PUT', '/ext/sync/clubs', { ids, harvest }).then((x) => x.clubs)),
      // Sporene til turer andre har gitt meg (høyst 20 om gangen): Map(tur-id → KML)
      async sharedTracks(from, tripIds) {
        const out = new Map();
        if (!tripIds.length) return out;
        const r = await fetch('api/ext/shared/tracks?' + new URLSearchParams({ from, ids: tripIds.join(',') }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } });
        if (!r.ok) throw new Error('Sporene kunne ikke hentes (' + r.status + ')');
        for (const part of (await r.text()).split('\0')) { const nl = part.indexOf('\n'); if (nl > 0) out.set(part.slice(0, nl), part.slice(nl + 1)); }
        return out;
      },
      async track(tripId) { const r = await fetch('api/ext/tracks/' + tripId, { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); return r.ok ? r.text() : null; },
      // Analysen av klubbsporene (public/js/extstats.js)
      statsTodo: (v, limit) => call('GET', `/ext/track-stats/todo?v=${v}&limit=${limit}`), statsCount: (v) => call('GET', `/ext/track-stats/count?v=${v}`),
      putStats: (v, stats) => call('PUT', '/ext/track-stats', { v, stats }),
      devStats: (from, to) => call('GET', '/ext/track-stats/flights?' + new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) })),
      best: (club = '') => call('GET', '/ext/track-stats/best' + (/^\d{1,6}$/.test(club) ? '?club=' + club : '')),
      siteRecords: (startIds, year = '') => call('GET', '/ext/track-stats/records?start=' + startIds.join(',') + (/^\d{4}$/.test(year) ? '&ar=' + year : '')),
      // Klubbturer på samme rute eller samme vei, de likeste først: r er ruta fra analysen og c strekningen i sporet (Routes.encode
      // i js/routes.js), e lengst fra start i meter. Serveren kontrollerer de likeste mot sporene sine.
      routeFlights: (r, c, e) => call('GET', '/ext/track-stats/route?' + new URLSearchParams({ r, ...(c ? { c, e: String(e) } : {}) })),
      siteTrackStats: (startIds, year = '') => call('GET', '/ext/track-stats/site?start=' + startIds.join(',') + (/^\d{4}$/.test(year) ? '&ar=' + year : '')),
      // Mange spor i samme forespørsel (høyst 20): Map(tur-id → KML). Spor som mangler, er ikke med.
      async tracks(tripIds) {
        const out = new Map();
        if (!tripIds.length) return out;
        const r = await fetch('api/ext/tracks?ids=' + tripIds.join(','), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } });
        if (!r.ok) throw new Error('Klubbsporene kunne ikke hentes (' + r.status + ')');
        const want = new Set(tripIds.map(String));
        for (const part of (await r.text()).split('\0')) {
          const nl = part.indexOf('\n'), id = part.slice(0, nl);
          if (nl > 0 && want.has(id)) out.set(id, part.slice(nl + 1));
        }
        return out;
      },
    },
    // «Spør om turene» (src/ask.js): ett spørsmål, svaret med treffene fra databasen
    ask: (q, prev = []) => call('POST', '/ask', { q, prev }),
    // Startretningene per sted i registeret (GET /sitetext/sectors): [{ id, sectors: [{ from, to, quality }] }]
    siteSectors: () => call('GET', '/sitetext/sectors'),
    // Sammendraget av teksten per sted (retninger, kategorier, nivå, farer, gangrute) til filtrene på Flysteder
    siteSummaries: () => call('GET', '/sitetext/list'),
    // «Kan det passe nå?» for mange flysteder fra varselet Været har lagret (GET /sitewx/now): { sites: { id: { now, state, from, to } } }
    sitesNow: (ids) => call('GET', '/sitewx/now?sites=' + ids.map(encodeURIComponent).join(',')),
    flSites: { save: (sites) => call('POST', '/flsites', { sites }), near: (lat, lon, km = 2) => call('GET', `/flsites?lat=${lat}&lon=${lon}&km=${km}`),
      byStart: (ids) => call('GET', '/flsites?start=' + ids.join(',')), search: (q) => call('GET', '/flsites?q=' + encodeURIComponent(q)), all: () => call('GET', '/flsites?all=1'), box: (b, z) => call('GET', `/flsites?bbox=${b.map((v) => v.toFixed(3)).join(',')}&z=${z}`), stats: () => call('GET', '/flsites/stats'),
      missingDetails: (countries, limit = 20000) => call('GET', `/flsites/details?countries=${countries.join(',')}&limit=${limit}`), saveDetails: (sites) => call('POST', '/flsites/details', { sites }),
      suggestions: (limit = 20) => call('GET', '/flsites/suggestions?limit=' + limit),
      // Bildene på startstedene (src/flphotos.js): de som mangler, de som er lagret, og lagring av en størrelse
      missingPhotos: () => call('GET', '/flsites/missing-photos').then((x) => x.sites || []), photos: (ids) => call('GET', '/flsites/photos?ids=' + ids.join(',')).then((x) => x.photos || []),
      putPhoto: (id, blob, small, q = {}) => upload('/flsites/photos/' + id + (small ? '.s' : '') + '?' + new URLSearchParams(q), blob), noPhoto: (id) => call('PUT', '/flsites/photos/' + id + '?none=1', {}), decide: (action, by) => call('POST', '/flsites/suggestions', { action, all: true, by }) },
    // Steder med startene under (src/places.js): alle innloggede leser, eieren lager, endrer og ser turer per retning
    places: { byStart: (ids) => call('GET', '/places?start=' + ids.join(',')), byId: (id) => call('GET', '/places?id=' + encodeURIComponent(id)), all: () => call('GET', '/places'),
      suggestions: (min = 20) => call('GET', '/places/suggestions?min=' + min), save: (p) => call('POST', '/places', p), remove: (id) => call('POST', '/places/delete', { id }),
      directions: (id) => call('GET', '/places/directions?id=' + encodeURIComponent(id)), names: () => call('GET', '/places/names') },
    profile: { get: () => call('GET', '/profile'), save: (p) => call('PUT', '/profile', p), avatar: (blob) => upload('/profile/avatar', blob), removeAvatar: () => call('DELETE', '/profile/avatar') },
    club: {
      get: () => call('GET', '/club'), save: (b) => call('PUT', '/club', b), logo: (blob) => upload('/club/logo', blob), removeLogo: () => call('DELETE', '/club/logo'),
      logoDark: (blob) => upload('/club/logo/dark', blob), removeLogoDark: () => call('DELETE', '/club/logo/dark'),
    },
    members: {
      clubs: () => call('GET', '/clubs'), createClub: (b) => call('POST', '/clubs', b),
      request: (club) => call('POST', '/club/request', { club }), requestReg: (reg) => call('POST', '/club/request', { reg }), cancel: () => call('DELETE', '/club/request'), leave: () => call('POST', '/club/leave', {}),
      status: () => call('GET', '/admin/status'), measure: () => call('POST', '/admin/status', {}, { timeout: 60000 }), audit: (before) => call('GET', '/admin/audit' + (before ? '?before=' + before : '')),
      users: () => call('GET', '/admin/users'), setClub: (id, club) => call('PUT', '/admin/users/' + encodeURIComponent(id), { club }),
      removeUser: (id) => call('DELETE', '/admin/users/' + encodeURIComponent(id)),
      reject: (id) => call('DELETE', '/admin/users/' + encodeURIComponent(id) + '/request'),
      pilots: () => call('GET', '/pilots'), pilot: (id) => call('GET', '/pilots/' + encodeURIComponent(id)),
    },
    // Kommende konkurranser fra kildene i oppsettet (src/competitions.js)
    comps: { list: () => call('GET', '/competitions'), refresh: () => call('POST', '/competitions/refresh', {}),
      // Konkurranser som eieren legger inn for hånd. Id-en (manual:…) har bare trygge tegn og sendes som den er.
      add: (c) => call('POST', '/competitions/manual', c), update: (id, c) => call('PUT', '/competitions/manual/' + id, c), remove: (id) => call('DELETE', '/competitions/manual/' + id) },
    tokens: { list: () => call('GET', '/tokens'), revoke: (id) => call('DELETE', '/tokens/' + encodeURIComponent(id)) },
    // X-Versjon: versjonen siden viste. Er turen endret et annet sted siden, slettes den ikke (409 med turen slik den er nå).
    async deleteFlight(id) {
      const rev = flightBase.get(id)?.rev;
      await call('DELETE', '/flights/' + encodeURIComponent(id), undefined, rev != null ? { headers: { 'X-Versjon': String(rev) } } : {});
      flights && flights.delete(id); flightBase.delete(id); refreshCopy();
    },
    async getTrack(id) { try { return await call('GET', '/tracks/' + encodeURIComponent(id)); } catch (e) { if (e.status === 404) return null; throw e; } },
    putTrack: (t) => call('PUT', '/tracks/' + encodeURIComponent(t.id), t),
    // Modellværet for ruta og dagen (src/weather.js): { day, at } (at: timen som er spurt etter) eller { day: null, queued | later }
    // Luftromssonene i et område (src/airspace.js): [vest, sør, øst, nord] i grader
    airspace: (b) => call('GET', '/airspace/zones?bbox=' + b.map((x) => (+x).toFixed(3)).join(',')),
    // Værvarsel for en dag på et sted (src/forecast.js), til forslagene på Oppgaver
    forecast: (lat, lon, date) => call('GET', '/forecast?' + new URLSearchParams({ lat: (+lat).toFixed(2), lon: (+lon).toFixed(2), date })),
    wx: (lat, lon, date, hour) => call('GET', '/wx?' + new URLSearchParams({ lat: (+lat).toFixed(2), lon: (+lon).toFixed(2), date, hour })),
    forecast: (lat, lon, date, hour) => call('GET', '/forecast?' + new URLSearchParams({ lat: (+lat).toFixed(2), lon: (+lon).toFixed(2), date, hour })),
    // Målt temperaturfall og skybase fra værstasjonene rundt et punkt (src/stations.js); at er et tidspunkt i ms, eller nå
    stations: (lat, lon, at) => call('GET', '/stations?' + new URLSearchParams({ lat: (+lat).toFixed(3), lon: (+lon).toFixed(3), ...(at ? { at: new Date(at).toISOString() } : {}) })),
    // Målt ved værstasjonene fra tre timer før avgang til timen etter landing (src/tripwx.js); from og to i ms, ele i moh
    tripWx: (lat, lon, from, to, ele) => call('GET', '/tripwx?' + new URLSearchParams({ lat: (+lat).toFixed(3), lon: (+lon).toFixed(3), from: new Date(from).toISOString(), to: new Date(to).toISOString(), ...(Number.isFinite(ele) ? { ele: String(Math.round(ele)) } : {}) })),
    wings: () => kv.wings || [],
    saveWings: (w) => LS.set('wings', w),
    async flush() { await Promise.allSettled([...pending]); },
  };
})();
