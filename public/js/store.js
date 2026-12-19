// Lagring på serveren (src/worker.js): turer i D1, sporfiler i R2, vinger og egne flysteder per bruker.
// Turene hentes én gang og holdes i minnet. Endringer sendes til serveren, som sjekker eier og synlighet.
(function () {
  'use strict';
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const SERVER_KEYS = ['wings', 'sites', 'prefs', 'gear', 'profile', 'siteRegions'];

  let me = null, denied = false, kv = {}, flights = null, sharedSites = [];
  const pending = new Set();
  // Satt når siden lastes på nytt fordi brukeren logger ut eller innloggingen er borte. Svar som kommer etterpå, gis
  // ikke videre, så det ikke dukker opp feilmeldinger mens siden lastes.
  let leaving = false;
  const never = () => new Promise(() => {});

  // Det som lagres om brukeren i nettleseren (ikke tema, design og fullskjermvalget). Ryddes ved utlogging, når
  // innloggingen er borte og når en annen bruker logger inn i samme nettleser (ASVS V14.3.1).
  const USER_LOCAL = ['extAir'];
  const LOCAL_OWNER = 'flylogg.localOwner';
  function clearLocal() {
    try { USER_LOCAL.forEach((k) => localStorage.removeItem('flylogg.' + k)); localStorage.removeItem(LOCAL_OWNER); } catch { /* lagring av */ }
  }
  function claimLocal(id) {
    try { if (localStorage.getItem(LOCAL_OWNER) !== id) { clearLocal(); localStorage.setItem(LOCAL_OWNER, id); } } catch { /* lagring av */ }
  }

  // opts.timeout: avbryt etter så mange ms. opts.noReload: kast en feil i stedet for å laste siden på nytt når
  // innloggingen er utløpt, slik at en lang henting kan si fra i stedet for å forsvinne.
  async function call(method, path, body, opts = {}) {
    const r = await fetch('/api' + path, {
      method, credentials: 'same-origin', redirect: 'manual',
      headers: body !== undefined ? { 'Content-Type': 'application/json', 'X-Flylogg': '1' } : { 'X-Flylogg': '1' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: opts.timeout ? AbortSignal.timeout(opts.timeout) : undefined,
    });
    // Cloudflare Access sender en videresending til innloggingen når økten er utløpt. Da lastes siden på nytt, og
    // forsiden ber om ny innlogging.
    if ((r.type === 'opaqueredirect' || r.status === 401) && opts.noReload) throw Object.assign(new Error('Innloggingen er utløpt'), { status: 401 });
    if ((r.type === 'opaqueredirect' || r.status === 401) && (me || leaving)) {
      if (!leaving) { leaving = true; me = null; location.reload(); }
      return never();
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Serveren svarte ' + r.status), { status: r.status });
    return j;
  }
  // Bilder (profilbilde, klubblogo) sendes som de er, ikke som JSON
  async function upload(path, blob) {
    const r = await fetch('/api' + path, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': blob.type, 'X-Flylogg': '1' }, body: blob });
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

  const LS = {
    get(k, d) {
      if (k === 'session') return me ? { name: me.name, fullName: me.fullName, provider: me.provider } : d;
      if (SERVER_KEYS.includes(k)) return kv[k] ?? d;
      try { return JSON.parse(localStorage.getItem('flylogg.' + k)) ?? d; } catch { return d; }
    },
    set(k, v) {
      if (SERVER_KEYS.includes(k)) { kv[k] = v; bg(call('PUT', '/kv/' + k, v)); return; }
      localStorage.setItem('flylogg.' + k, JSON.stringify(v));
    },
    // Som set, men verdien gjelder først når serveren har bekreftet den. Brukes for valg der en feil ikke må
    // gjelde videre i det stille, som synligheten for nye turer.
    async save(k, v) {
      if (!SERVER_KEYS.includes(k)) { LS.set(k, v); return; }
      await call('PUT', '/kv/' + k, v);
      kv[k] = v;
    },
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

  async function load() {
    const j = await call('GET', '/flights');
    flights = new Map(j.flights.map((f) => [f.id, f]));
    sharedSites = j.sites || [];
  }

  // Kjøres før app.js: hvem er logget inn, og innstillingene deres. Uten innlogging svarer Access med en
  // videresending (status 0 med redirect: 'manual'), og lokalt svarer Workeren 401. Da vises forsiden.
  const ready = (async () => {
    // 403: innlogget med Google, men kontoen har ikke tilgang (beslutning 0008). Forsiden sier det.
    try { const j = await call('GET', '/me'); me = j.user; kv = j.kv || {}; claimLocal(me.id); await load(); } catch (e) {
      // 401, 403 og videresending til innloggingen: ingen gyldig innlogging, så det lokale om brukeren ryddes
      if (e.status === 401 || e.status === 403 || e.status === 0) clearLocal();
      if (e.status === 403) denied = true; else if (e.status !== 401 && e.status !== 0) console.error(e);
    }
  })();

  window.Store = {
    uid, LS, ready,
    get me() { return me; },
    get denied() { return denied; },
    get sharedSites() { return sharedSites; },
    async login(user, provider) { await call('POST', '/login', { user, provider }); location.reload(); },
    local: ['localhost', '127.0.0.1'].includes(location.hostname),
    async logout() {
      clearLocal(); leaving = true;
      if (!this.local) { location.href = '/cdn-cgi/access/logout'; return; }
      await call('POST', '/logout'); location.reload();
    },
    async allFlights() { if (!flights) await load(); return [...flights.values()]; },
    async getFlight(id) { if (!flights) await load(); return flights.get(id); },
    async putFlight(f) {
      if (f.own === false) throw new Error('Turen tilhører en annen bruker');
      const { own, sharedBy, ...data } = f;
      await call('PUT', '/flights/' + encodeURIComponent(f.id), data);
      f.own = true; flights && flights.set(f.id, f);
    },
    // Personlige API-tokener (bare lesing)
    // Andre piloters turer fra flightlog.org, bare for den som hentet dem
    ext: {
      // q: { stats: 1, year, cls } gir flere tall per pilot, for et år og en klasse
      pilots: (club, q = {}) => call('GET', '/ext/pilots?' + new URLSearchParams({ ...(club ? { club } : {}), ...q })), setHidden: (id, hidden) => (forget(), call('PUT', '/ext/pilots/' + id, { hidden })), remove: (id) => (forget(), call('DELETE', '/ext/pilots/' + id)), merge: (id, into) => (forget(), call('POST', '/ext/pilots/' + id + '/merge', { into })), unmerge: (id) => (forget(), call('POST', '/ext/pilots/' + id + '/unmerge', {})), refetch: (id) => call('POST', '/ext/pilots/' + id + '/refetch', {}), issues: () => call('GET', '/ext/issues'), days: () => cached('days', () => call('GET', '/ext/days')), times: (from, starts) => cached('times:' + from + ':' + (starts || []).join(','), () => call('GET', '/ext/times?from=' + encodeURIComponent(from || '') + '&starts=' + (starts || []).join(','))), retryEmpty: (trips) => call('POST', '/ext/issues/retry-empty', { trips }),
      // Gi en klubbpilots turer til brukeren til piloten (kopi), og turene andre har gitt meg
      link: (id, user) => (forget(), call('PUT', '/ext/pilots/' + id + '/link', { user })), shared: () => call('GET', '/ext/shared').then((x) => x.shares),
      import: (pilots, flights) => call('POST', '/ext/import', { pilots, flights }), missingTracks: () => call('GET', '/ext/missing-tracks'),
      missingSites: () => call('GET', '/ext/missing-sites').then((x) => x.sites), putSite: (s) => call('PUT', '/ext/sites/' + encodeURIComponent(s.startId), s),
      estimateSites: () => (forget(), call('POST', '/ext/sites/estimate', {})),
      siteStats: (q = {}) => call('GET', '/ext/site-stats?' + new URLSearchParams(q)).then((x) => x.sites),
      flights: (q = {}) => call('GET', '/ext/flights?' + new URLSearchParams(q)), putTrack: (tripId, kml) => call('PUT', '/ext/tracks/' + tripId, { kml }, { timeout: 60000, noReload: true }),
      sync: () => call('GET', '/ext/sync').then((x) => x.sync), setSync: (b) => call('PUT', '/ext/sync', b).then((x) => x.sync),
      page: (b) => call('POST', '/ext/sync/page', b), startScans: () => call('GET', '/ext/sync/starts'), syncDone: (clubs = [], prevYear = []) => call('POST', '/ext/sync/done', { clubs, prevYear }),
      // Klubbene hos flightlog: alle kjente, med kortnavn og antall hentede piloter. setClub velger om en klubb hentes.
      clubs: () => call('GET', '/ext/clubs').then((x) => x.clubs), setClub: (id, harvest) => (forget(), call('PUT', '/ext/sync/clubs/' + encodeURIComponent(id), { harvest }).then((x) => x.clubs)),
      setClubs: (ids, harvest) => (forget(), call('PUT', '/ext/sync/clubs', { ids, harvest }).then((x) => x.clubs)),
      // Sporene til turer andre har gitt meg (høyst 20 om gangen): Map(tur-id → KML)
      async sharedTracks(from, tripIds) {
        const out = new Map();
        if (!tripIds.length) return out;
        const r = await fetch('/api/ext/shared/tracks?' + new URLSearchParams({ from, ids: tripIds.join(',') }), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } });
        if (!r.ok) throw new Error('Sporene kunne ikke hentes (' + r.status + ')');
        for (const part of (await r.text()).split('\0')) { const nl = part.indexOf('\n'); if (nl > 0) out.set(part.slice(0, nl), part.slice(nl + 1)); }
        return out;
      },
      async track(tripId) { const r = await fetch('/api/ext/tracks/' + tripId, { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } }); return r.ok ? r.text() : null; },
      // Mange spor i samme forespørsel (høyst 20): Map(tur-id → KML). Spor som mangler, er ikke med.
      async tracks(tripIds) {
        const out = new Map();
        if (!tripIds.length) return out;
        const r = await fetch('/api/ext/tracks?ids=' + tripIds.join(','), { credentials: 'same-origin', headers: { 'X-Flylogg': '1' } });
        if (!r.ok) throw new Error('Klubbsporene kunne ikke hentes (' + r.status + ')');
        const want = new Set(tripIds.map(String));
        for (const part of (await r.text()).split('\0')) {
          const nl = part.indexOf('\n'), id = part.slice(0, nl);
          if (nl > 0 && want.has(id)) out.set(id, part.slice(nl + 1));
        }
        return out;
      },
    },
    flSites: { save: (sites) => call('POST', '/flsites', { sites }), near: (lat, lon, km = 2) => call('GET', `/flsites?lat=${lat}&lon=${lon}&km=${km}`),
      byStart: (ids) => call('GET', '/flsites?start=' + ids.join(',')), search: (q) => call('GET', '/flsites?q=' + encodeURIComponent(q)), stats: () => call('GET', '/flsites/stats'),
      missingDetails: (countries, limit = 20000) => call('GET', `/flsites/details?countries=${countries.join(',')}&limit=${limit}`), saveDetails: (sites) => call('POST', '/flsites/details', { sites }) },
    profile: { get: () => call('GET', '/profile'), save: (p) => call('PUT', '/profile', p), avatar: (blob) => upload('/profile/avatar', blob), removeAvatar: () => call('DELETE', '/profile/avatar') },
    club: {
      get: () => call('GET', '/club'), save: (b) => call('PUT', '/club', b), logo: (blob) => upload('/club/logo', blob), removeLogo: () => call('DELETE', '/club/logo'),
      logoDark: (blob) => upload('/club/logo/dark', blob), removeLogoDark: () => call('DELETE', '/club/logo/dark'),
    },
    members: {
      clubs: () => call('GET', '/clubs'), createClub: (b) => call('POST', '/clubs', b),
      request: (club) => call('POST', '/club/request', { club }), requestNlf: (nlf) => call('POST', '/club/request', { nlf }), cancel: () => call('DELETE', '/club/request'), leave: () => call('POST', '/club/leave', {}),
      users: () => call('GET', '/admin/users'), setClub: (id, club) => call('PUT', '/admin/users/' + encodeURIComponent(id), { club }),
      reject: (id) => call('DELETE', '/admin/users/' + encodeURIComponent(id) + '/request'),
      access: () => call('GET', '/admin/access'), grant: (b) => call('POST', '/admin/access', b),
      revoke: (id) => call('DELETE', '/admin/access/' + encodeURIComponent(id)), importList: () => call('POST', '/admin/access/import'),
      pilots: () => call('GET', '/pilots'), pilot: (id) => call('GET', '/pilots/' + encodeURIComponent(id)),
    },
    // Kommende konkurranser fra CIVL og Airtribune (src/competitions.js)
    comps: { list: () => call('GET', '/competitions'), refresh: () => call('POST', '/competitions/refresh', {}),
      // Konkurranser som eieren legger inn for hånd. Id-en (manual:…) har bare trygge tegn og sendes som den er.
      add: (c) => call('POST', '/competitions/manual', c), update: (id, c) => call('PUT', '/competitions/manual/' + id, c), remove: (id) => call('DELETE', '/competitions/manual/' + id) },
    tokens: { list: () => call('GET', '/tokens'), create: (name, days) => call('POST', '/tokens', { name, days }), revoke: (id) => call('DELETE', '/tokens/' + encodeURIComponent(id)) },
    async deleteFlight(id) { await call('DELETE', '/flights/' + encodeURIComponent(id)); flights && flights.delete(id); },
    async getTrack(id) { try { return await call('GET', '/tracks/' + encodeURIComponent(id)); } catch (e) { if (e.status === 404) return null; throw e; } },
    putTrack: (t) => call('PUT', '/tracks/' + encodeURIComponent(t.id), t),
    wings: () => kv.wings || [],
    saveWings: (w) => LS.set('wings', w),
    async flush() { await Promise.allSettled([...pending]); },
  };
})();
