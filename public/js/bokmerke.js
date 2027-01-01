// Bokmerke for kilden (til de har et API). Kjører hos kilden i pilotens egen, innloggede økt.
// 1. Laster ned eksporten «Export all flights to excel» (alle turene i én xlsx) og leser den.
// 2. Sender turlisten til flyloggen, som svarer med hvilke spor og startsteder den mangler.
// 3. Henter bare de startstedsidene og KML-sporene, og sender dem med postMessage. Så sier det fra (flylogg-own-done), og
//    flyloggen viser de nye turene dine med en gang.
// 4. Klubbene og startstedene der du har fløyet: sidene sendes til flyloggen, som tolker og lagrer dem.
// 5. Etter klubbsporene: bildene pilotene har lagt på turene og startstedene, som flyloggen gjør mindre og lagrer (src/extphotos.js).
// Høyst tre forespørsler mot kilden går samtidig, så hentingen går raskere uten å belaste kilden mer enn en
// person som blar. Svarer kilden med en feil, venter bokmerket og prøver igjen.
// Bokmerket venter på svarene fra flyloggen med meldinger, ikke med tidtakere, så hentingen går like fort når fanen
// ligger i bakgrunnen (der kan nettleseren vente opptil et minutt før en tidtaker går av).
// Flyloggen lagrer aldri innloggingen til kilden. Koden må være selvstendig: den blir lagt i en javascript:-lenke,
// eller lastet fra flyloggen av bokmerket som dras til bokmerkelinja (HN_BOOKMARK nederst).
// opened: vinduet med flyloggen, når bokmerket har åpnet det selv (null hvis nettleseren stoppet det)
// cfg: { host, name, page } for kilden, fra oppsettet for kildene i flyloggen (ext.host, ext.label og ext.page). Navnet og adressen står
// ikke her. Uten host sjekkes bare at siden har en innlogget bruker.
window.HN_BOOKMARKLET = function (dest, opened, cfg) {
  cfg = cfg || {};
  var name = cfg.name || 'kilden';
  // Siden hos kilden som svarer på spørringene (ext.page i oppsettet)
  var P = cfg.page || '/';
  var stop = function (t) { if (opened) opened.close(); alert(t); };
  var here = function () { var h = location.hostname; return !cfg.host || h === cfg.host || h.slice(-cfg.host.length - 1) === '.' + cfg.host; };
  if (!here()) { stop('Åpne ' + name + ', logg inn, og trykk på bokmerket der.'); return; }
  if (window.FLYLOGG_RUN) { alert('Flylogg: hentingen kjører allerede i denne fanen. Last siden på nytt hvis du vil starte på nytt.'); return; }
  var own = document.querySelector('a[href*="a=30"][href*="user_id="]');
  var m = own && own.getAttribute('href').match(/user_id=(\d+)/);
  if (!m) { stop('Fant ikke brukeren din. Logg inn på ' + name + ' først.'); return; }
  var uid = m[1], origin = new URL(dest).origin;
  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:99999;right:16px;bottom:16px;max-width:340px;padding:12px 14px;background:#0f2a2e;color:#fff;font:13px/1.4 Arial,sans-serif;border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.3)';
  document.body.appendChild(box);
  var say = function (t) { box.textContent = 'Flylogg: ' + t; };
  // Unik adresse: et flyloggvindu som står åpent fra før, lastes på nytt i stedet for å bare bytte side
  var w = opened !== undefined ? opened : window.open(dest + '/?fl=' + Date.now() + '#/kilde', 'flylogg');
  if (!w) { say('Nettleseren stoppet vinduet. Tillat sprettoppvinduer for ' + name + ' og prøv igjen.'); return; }
  window.FLYLOGG_RUN = true;
  say('Venter på flyloggen … Er du ikke logget inn der, logg inn i vinduet som åpnet seg.');
  // Kontakten med vinduet kan bli borte: lukket, eller innom en innloggingsside som kobler det fra (w.closed blir true)
  var lost = 'Mistet kontakten med vinduet med flyloggen. Trykk på bokmerket igjen, så fortsetter det der det slapp.';
  var ping = function () {
    if (started) { clearInterval(hello); return; }
    if (w.closed) { clearInterval(hello); window.FLYLOGG_RUN = false; say(lost); return; }
    try { w.postMessage({ type: 'flylogg-hello' }, origin); } catch (e) { /* vinduet laster */ }
  };
  var hello = setInterval(ping, 2000);
  setTimeout(ping, 0); // flyloggen kan ha lastet før bokmerket (koden lastes etter at vinduet er åpnet)
  var sleep = function (ms) { return new Promise(function (res) { setTimeout(res, ms); }); };
  // Venter til flyloggen sender noe, eller høyst ms. Meldinger kommer fram med en gang også i en fane i bakgrunnen.
  // Tidtakeren er bare en reserve, så en lukket fane eller en flylogg som har stoppet, også blir oppdaget.
  var bell = null, ring = null;
  var nap = function (ms) {
    if (!bell) bell = new Promise(function (res) { ring = res; });
    return Promise.race([bell, sleep(ms)]);
  };
  // Høyst tre forespørsler mot kilden om gangen, uansett hvor mange deler av hentingen som går samtidig
  var free = 3, queue = [];
  var slot = function () { return new Promise(function (res) { if (free > 0) { free--; res(); } else queue.push(res); }); };
  var unslot = function () { var next = queue.shift(); if (next) next(); else free++; };
  // Prøver på nytt ved serverfeil (5xx), «for mange forespørsler» (429) og nettverksfeil: etter 3, 10 og 30 sekunder
  var get = async function (u, bin, init) {
    for (var k = 0; ; k++) {
      var r = null, body = null, failed = null;
      await slot();
      try {
        r = await fetch(u, Object.assign({ credentials: 'include' }, init || {}));
        if (r.ok) body = bin ? await r.arrayBuffer() : await r.text();
      } catch (e) { failed = e; r = null; } finally { unslot(); }
      if (r && r.ok) return body;
      if (r && r.status < 500 && r.status !== 429) throw new Error(name + ' svarte ' + r.status);
      if (k >= 3) throw failed || new Error(name + ' svarte ' + (r ? r.status : 'ikke'));
      say(name + ' svarte ' + (r ? r.status : 'ikke') + ', prøver igjen om ' + [3, 10, 30][k] + ' s …');
      await sleep([3000, 10000, 30000][k]);
    }
  };
  var doc = function (t) { return new DOMParser().parseFromString(t, 'text/html'); };
  var send = function (msg) { w.postMessage(msg, origin); };
  var started = false, want = null, clubWant = null, busyAt = 0, appErr = null, acked = 0, ackAt = 0, packed = 0;
  // En feil som gjelder hele hentingen (flyloggen har meldt en feil, svarer ikke, eller vinduet er borte): alle delene stopper
  var stopped = null;
  var alive = function () {
    if (!stopped && appErr) stopped = new Error(appErr);
    if (!stopped && w.closed) stopped = new Error(lost);
    return !stopped;
  };
  var check = function () { if (!alive()) throw stopped; };
  window.addEventListener('message', function (e) {
    if (e.origin !== origin || e.source !== w || !e.data) return;
    // Det som venter, ser etter på nytt når denne meldingen er lest
    if (bell) { bell = null; ring(); }
    if (e.data.type === 'flylogg-want' && Array.isArray(e.data.tracks)) { want = e.data; return; }
    if (e.data.type === 'flylogg-busy') { busyAt = Date.now(); return; }
    if (e.data.type === 'flylogg-club-saved') { acked = Math.max(acked, +e.data.n || 0); ackAt = Date.now(); return; }
    if (e.data.type === 'flylogg-photo-saved') { packed = Math.max(packed, +e.data.n || 0); ackAt = Date.now(); return; }
    // Vises med en gang, også om en forespørsel mot kilden står og venter. Hentingen stopper når den er ferdig.
    if (e.data.type === 'flylogg-error') { appErr = String(e.data.message || 'Ukjent feil'); say(appErr); return; }
    if (e.data.type === 'flylogg-club-want' && Array.isArray(e.data.tracks)) { clubWant = e.data; return; }
    if (e.data.type !== 'flylogg-ready' || started) return;
    started = true;
    run().catch(function (err) { say('Feil: ' + err.message); send({ type: 'flylogg-error', message: String(err.message) }); })
      .then(function () { window.FLYLOGG_RUN = false; box.onclick = function () { box.remove(); }; });
  });
  // Kjører fn for hver ting, høyst n samtidig, til alt er gjort eller hentingen er stoppet. Feiler én, gjør de andre ferdig
  // det de holder på med, og så kastes den første feilen videre.
  var each = async function (items, n, fn) {
    var i = 0, first = null;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async function () {
      while (i < items.length && !first && alive()) {
        try { await fn(items[i++]); } catch (e) { first = first || e; }
      }
    }));
    if (first) throw first;
  };
  // Sender en side til flyloggen og venter på svaret. Er kontakten borte, har flyloggen meldt en feil eller ikke svart på
  // 3 minutter (f.eks. utløpt innlogging), stopper hele hentingen i stedet for å vente for alltid.
  var ask = function (msg) {
    return new Promise(function (res, rej) {
      var id = Math.random().toString(36).slice(2), t0 = Date.now();
      var on = function (e) {
        if (e.origin !== origin || e.source !== w || !e.data || e.data.type !== 'flylogg-club-ok' || e.data.id !== id) return;
        end(null, e.data);
      };
      var tick = setInterval(function () {
        if (!alive()) end(stopped);
        else if (Date.now() - t0 > 180000) end(new Error('Flyloggen har ikke svart på 3 minutter. Se vinduet med flyloggen, og trykk på bokmerket igjen.'));
      }, 1000);
      var end = function (err, data) {
        clearInterval(tick); window.removeEventListener('message', on);
        if (err) { stopped = stopped || err; rej(err); } else res(data);
      };
      window.addEventListener('message', on);
      send(Object.assign({ type: 'flylogg-club-page', id: id }, msg));
    });
  };
  // Leser første regneark i en xlsx (zip med deflate)
  async function readXlsx(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf), i = 0, xml = null;
    while (i < u8.length - 30 && dv.getUint32(i, true) === 0x04034b50) {
      var method = dv.getUint16(i + 8, true), size = dv.getUint32(i + 18, true), nl = dv.getUint16(i + 26, true), xl = dv.getUint16(i + 28, true);
      var name = new TextDecoder().decode(u8.slice(i + 30, i + 30 + nl)), data = u8.slice(i + 30 + nl + xl, i + 30 + nl + xl + size);
      if (/sheet1\.xml$/.test(name)) xml = method === 0 ? new TextDecoder().decode(data) : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      i += 30 + nl + xl + size;
    }
    if (!xml) throw new Error('Fant ikke turene i eksporten');
    var d = new DOMParser().parseFromString(xml, 'application/xml'), rows = [];
    [].forEach.call(d.getElementsByTagNameNS('*', 'row'), function (r) {
      var o = {};
      [].forEach.call(r.getElementsByTagNameNS('*', 'c'), function (c) { o[c.getAttribute('r').replace(/\d+$/, '')] = c.textContent; });
      rows.push(o);
    });
    var head = rows.shift() || {};
    return rows.map(function (r) { var o = {}; Object.keys(head).forEach(function (k) { o[head[k]] = r[k] || ''; }); return o; });
  }
  async function run() {
    say('Laster ned turene dine (eksporten) …');
    // Vingesiden hentes samtidig med eksporten
    var wingsPage = get(P + '?l=1&user_id=' + uid + '&a=95').catch(function () { return null; });
    var recs = await readXlsx(await get(P + '?l=1&user_id=' + uid + '&a=214', true));
    var list = recs.filter(function (r) { return /^\d+$/.test(r.id); }).map(function (r) {
      var time = r.triptime && r.triptime !== '00:00:00' ? ' ' + r.triptime.slice(0, 5) : '';
      return {
        // Ugyldige datoer («2024-01-00») blir 0001-01-01 i eksporten; år, måned og dag står hver for seg
        tripId: r.id, date: (/^0001/.test(r.tripdate) && r.trip_year ? r.trip_year + '-' + ('0' + r.trip_month).slice(-2) + '-' + ('0' + r.trip_day).slice(-2) : r.tripdate) + time, durationSec: Math.round(parseFloat(r.duration_minutes || '0') * 60), starts: +r.cnt || 1,
        glider: r.userbrandmodel_name || r.brandmodel || null, cls: r.class || 'PG', tandem: r.multiplace === 'y',
        startId: r.start_id || null, countryId: r.country_id || null, takeoff: r.start_name || r.start || null,
        description: r.description || '', privateNote: r.private || '', url: r.url || null, maxAlt: +r.maxaltitude || null,
        distanceKm: parseFloat(r.distance_km) || 0, hasTrack: !!r.track_stats,
      };
    });
    // Vingene du eier, med periode, fra «Edit my wings». Vinger på turene som ikke står her, er andres (lånt, demo o.l.).
    var owned = null, wingsHtml = await wingsPage;
    if (wingsHtml !== null) try {
      owned = [];
      // Navnet kan stå som valgt verdi i en nedtrekksliste eller i et tekstfelt. Skjulte felt har bare ID-er.
      var cell = function (td) {
        if (!td) return '';
        var sel = td.querySelector('select'), opt = sel && sel.options[sel.selectedIndex];
        if (opt && opt.value) return opt.textContent.trim();
        var i = td.querySelector('input:not([type=hidden])');
        return (i ? i.value : td.textContent).trim();
      };
      doc(wingsHtml).querySelectorAll('tr').forEach(function (tr) {
        var c = tr.children, name = cell(c[0]), from = cell(c[1]), to = cell(c[2]);
        if (c.length >= 3 && name && !/^\d+$/.test(name) && /^\d{4}(-\d\d){0,2}$/.test(from)) owned.push({ name: name.slice(0, 120), from: from, to: /^\d{4}(-\d\d){0,2}$/.test(to) ? to : '' });
      });
    } catch (err) { owned = null; }
    send({ type: 'flylogg-list', flights: list, user: uid, wings: owned, v: 7 });
    say('Flyloggen sammenligner ' + list.length + ' turer …');
    // Venter så lenge flyloggen sier at den jobber (hvert 5. sekund), ellers høyst 2 minutter
    busyAt = Date.now();
    while (!want && alive() && Date.now() - busyAt < 120000) await nap(1000);
    check();
    if (!want) throw new Error('Flyloggen svarte ikke. Se vinduet med flyloggen.');
    // Startsteder flyloggen ikke kjenner: koordinater, høyde, høydeforskjell, region og beskrivelse
    var sites = (want.sites || []).filter(function (s) { return /^\d+$/.test(String(s.startId)) && /^\d+$/.test(String(s.countryId)); });
    var tracks = (want.tracks || []).map(String).filter(function (x) { return /^\d+$/.test(x); });
    send({ type: 'flylogg-start', sites: sites.length, tracks: tracks.length });
    var n = 0;
    async function site(s) {
      var d = doc(await get(P + '?l=1&a=22&country_id=' + s.countryId + '&start_id=' + s.startId)), f = {};
      var links = [], photos = [];
      d.querySelectorAll('tr').forEach(function (tr) {
        if (tr.cells.length !== 2) return;
        var key = tr.cells[0].textContent.trim();
        if (!key || key.length >= 40 || key in f) return;
        // Avkryssede retninger o.l. står som avkrysningsbokser: teksten etter hver avkrysset boks tas med
        var cell = tr.cells[1], ticked = [];
        cell.querySelectorAll('input[type=checkbox]').forEach(function (cb) { if (cb.checked && cb.previousSibling) ticked.push(cb.previousSibling.textContent.trim()); });
        f[key] = ticked.length ? ticked.join(' ') : cell.textContent.replace(/\s+/g, ' ').trim();
        cell.querySelectorAll('a[href]').forEach(function (a) { if (/^https?:/.test(a.href) && a.hostname !== location.hostname) links.push({ key: key, href: a.href }); });
        cell.querySelectorAll('img[src]').forEach(function (im) { if (!/\.gif(\?|$)/i.test(im.src)) photos.push(im.src); });
      });
      var g = d.querySelector('a[href*="earth.google.com/web/search/"]'), ll = g && g.getAttribute('href').match(/search\/(-?[\d.]+),(-?[\d.]+)/);
      var alt = (f['Altitude'] || '').match(/(\d+)\s*meters asl/), drop = (f['Altitude'] || '').match(/Top to bottom\s*(\d+)/);
      return { startId: s.startId, lat: ll ? +ll[1] : null, lon: ll ? +ll[2] : null, ele: alt ? +alt[1] : null, drop: drop ? +drop[1] : null,
        region: f['region'] || null, description: (f['Description'] || '').slice(0, 2000), record: f['Siterecord'] || null, fields: f, links: links, photos: photos };
    }
    async function pool(items, fn) {
      await each(items, 3, async function (it) {
        try { send(await fn(it)); } catch (err) { send({ type: 'flylogg-fail', what: 'startsteder og spor', id: String(it.startId || it), message: String(err.message) }); }
        n++; say('Henter startsteder og spor … ' + n + ' av ' + (sites.length + tracks.length));
      });
    }
    await pool(sites, async function (s) { return { type: 'flylogg-site', site: await site(s) }; });
    await pool(tracks, async function (id) { return { type: 'flylogg-track', tripId: id, kml: await get(P + '?rqtid=19&trip_id=' + id) }; });
    check();
    // Dine egne turer er hentet: flyloggen viser dem med en gang, så de kan importeres uten å vente på klubbene
    send({ type: 'flylogg-own-done' });
    // Flystedsdatabase: alle startsteder i de valgte landene, fra KML-eksporten (én forespørsel per land, én om gangen)
    var countries = (want.countries || []).map(String).filter(function (x) { return x === 'all' || /^\d+$/.test(x); });
    if (countries.indexOf('all') >= 0) {
      var cd = doc(await get(P + '?l=1&a=2')), seen = {};
      countries = [];
      cd.querySelectorAll('a[href*="a=21"][href*="country_id="]').forEach(function (a) { var m = a.getAttribute('href').match(/country_id=(\d+)/); if (m && !seen[m[1]]) { seen[m[1]] = 1; countries.push(m[1]); } });
    }
    // Land som allerede er i flystedsdatabasen, hoppes over
    var skip = {}; (want.skipCountries || []).forEach(function (x) { skip[String(x)] = 1; });
    countries = countries.filter(function (x) { return !skip[x]; });
    var fix = function (t) { try { return decodeURIComponent(escape(t)); } catch (e) { return t; } };
    // Reserve når KML-eksporten er tom (den tar ikke med alle land): søk på vokaler i landet gir alle startstedene,
    // og hver startstedsside gir koordinater, høyde og beskrivelse. To om gangen.
    async function bySearch(cid, label) {
      var found = {}, names = {};
      var letters = ['a', 'e', 'i', 'o', 'u', 'y'];
      for (var li = 0; li < letters.length; li++) {
        doc(await get(P + '?l=1&a=21&country_id=' + cid, false, { method: 'POST', body: new URLSearchParams({ form: 'find_start', start: letters[li] }) })).querySelectorAll('a[href*="start_id="]').forEach(function (a) {
          var m = a.getAttribute('href').match(/country_id=(\d+).*start_id=(\d+)/);
          if (m && m[1] === cid && !found[m[2]]) { found[m[2]] = 1; names[m[2]] = a.textContent.trim(); }
        });
      }
      var ids = Object.keys(found), out = [], done = 0;
      await each(ids, 2, async function (id) {
        try {
          var st = await site({ startId: id, countryId: cid });
          if (st.lat != null && st.lon != null) out.push({ startId: id, countryId: cid, name: names[id], lat: st.lat, lon: st.lon, ele: st.ele, descr: (st.description || '').slice(0, 3000) });
        } catch (e) { /* hopp over ett startsted */ }
        done++; say(label + ': ' + done + ' av ' + ids.length + ' startsteder');
      });
      return out;
    }
    for (var c = 0; c < countries.length; c++) {
      check();
      say('Henter flystedsdatabasen … land ' + (c + 1) + ' av ' + countries.length + ' (kan ta et minutt per land)');
      try {
        var x = new DOMParser().parseFromString(await get(P + '?l=1&a=21&country_id=' + countries[c] + '&gm=2'), 'application/xml'), out = [];
        x.querySelectorAll('Placemark').forEach(function (pm) {
          var co = (pm.querySelector('Point coordinates') || {}).textContent, raw = (pm.querySelector('description') || {}).textContent || '';
          if (!co) return;
          var p = co.trim().split(','), ids = raw.match(/start_id=(\d+)/g), id = ids ? ids[ids.length - 1].match(/(\d+)/) : null; // siste lenke er stedets egen
          var txt = fix(raw.replace(/<a [^>]*>[\s\S]*?<\/a>/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/&amp;#(\d+);|&#(\d+);/g, function (m0, a1, a2) { return String.fromCharCode(+(a1 || a2)); }).replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
          out.push({ startId: id ? id[1] : null, countryId: countries[c], name: fix((pm.querySelector('name') || {}).textContent || '').trim(), lon: +p[0], lat: +p[1], ele: p[2] ? Math.round(+p[2]) : null, descr: txt.slice(0, 3000) });
        });
        if (!out.length) out = await bySearch(countries[c], 'Land ' + (c + 1) + ' av ' + countries.length);
        check();
        send({ type: 'flylogg-sitedb', countryId: countries[c], sites: out, index: c + 1, of: countries.length });
      } catch (err) { if (stopped) throw stopped; send({ type: 'flylogg-fail', what: 'land', id: countries[c], message: String(err.message) }); }
    }
    // Detaljer fra startstedssiden (region, høydeforskjell, retninger, lenke, foto og rekord) for startstedene flyloggen ber
    // om (alle som mangler). Ikke med i KML-eksporten, så én side per startsted, to om gangen, sendt i bunker på 50.
    var det = (want.details || []).filter(function (s) { return /^\d+$/.test(String(s.startId)) && /^\d+$/.test(String(s.countryId)); });
    if (det.length) {
      var dn = 0, buf = [];
      await each(det, 2, async function (s) {
        try { var st = await site(s); buf.push({ startId: String(s.startId), fields: st.fields, links: st.links, photos: st.photos }); }
        catch (err) { if (stopped) throw stopped; send({ type: 'flylogg-fail', what: 'startstedsdetaljer', id: String(s.startId), message: String(err.message) }); }
        dn++; say('Henter detaljer om startstedene … ' + dn + ' av ' + det.length);
        if (buf.length >= 50) { send({ type: 'flylogg-sitedetails', sites: buf }); buf = []; }
      });
      if (buf.length) send({ type: 'flylogg-sitedetails', sites: buf });
    }
    // Klubbene (offentlige sider). Flyloggen tolker og lagrer sidene på serveren og svarer med antall rader og hvor mange
    // turer som var nye eller endret. Først lista over klubbene i landet (til valget i flyloggen), så de valgte klubbene,
    // to om gangen: pilotene, hele turlista til hver pilot som ikke er hentet før (to om gangen, alle sider), og klubbens
    // turliste for i år, og for i fjor når flyloggen ber om det (prevYear). En klubb eller pilot som feiler, stopper ikke de andre.
    var cw = want.club;
    if (cw) {
      var ok = function (x) { return /^\d+$/.test(String(x)); };
      var cq = P + '?l=1', total = 0;
      var cats = (cw.countries || []).map(String).filter(ok);
      for (var cc = 0; cc < cats.length; cc++) {
        check();
        say('Henter lista over klubbene …');
        try { await ask({ kind: 'clubs', countryId: cats[cc], html: await get(cq + '&a=25&country_id=' + cats[cc]) }); }
        catch (err) { if (stopped) throw stopped; send({ type: 'flylogg-fail', what: 'klubbliste', id: cats[cc], message: String(err.message) }); }
      }
      // Alle sidene i en turliste. En side har høyst 1000 turer, så neste side hentes bare når denne var full.
      var pages = async function (url, msg) {
        for (var off = 0; off < 100000; off += 1000) {
          var r = await ask(Object.assign({ html: await get(url + (off ? '&offset=' + off : '')), offset: off }, msg));
          total += r.saved || 0;
          if (!(r.rows >= 1000)) return;
        }
      };
      var clubs = (cw.clubs || []).filter(function (c) { return c && ok(c.clubId) && ok(c.countryId); });
      // Piloter som har hele turlista fra før, eller som allerede er tatt av en annen klubb i denne kjøringen
      var taken = {};
      (cw.donePilots || []).forEach(function (u) { taken[String(u)] = 1; });
      var cs0 = { clubs: 0, pilots: 0, pilotsDone: 0 }, yy = new Date().getFullYear();
      var progress = function () {
        say('Klubbene: ' + cs0.clubs + ' av ' + clubs.length + ' ferdige' + (cs0.pilots ? ', hele turlista til ' + cs0.pilotsDone + ' av ' + cs0.pilots + ' piloter' : '') + ' … ' + total + ' nye eller endrede turer');
      };
      progress();
      await each(clubs, 2, async function (c0) {
        try {
          var cl = await ask({ kind: 'club', club: c0.clubId, html: await get(cq + '&a=26&club_id=' + c0.clubId + '&country_id=' + c0.countryId) });
          var need = (cl.pilots || []).map(String).filter(function (u) { return ok(u) && !taken[u]; });
          need.forEach(function (u) { taken[u] = 1; });
          cs0.pilots += need.length; progress();
          await each(need, 2, async function (u) {
            try { await pages(cq + '&a=28&user_id=' + u, { kind: 'pilot', uid: u }); }
            catch (err) { if (!stopped) send({ type: 'flylogg-fail', what: 'pilot', id: u, message: String(err.message) }); }
            cs0.pilotsDone++; progress();
          });
          var years = c0.prevYear === false ? [yy] : [yy, yy - 1];
          // Eldre år som skal hentes på nytt (se oldYears i Flylogg)
          (Array.isArray(c0.older) ? c0.older : []).forEach(function (y) { y = +y; if (y >= 1970 && y < yy && years.indexOf(y) < 0) years.push(y); });
          var got = [];
          await each(years, 2, async function (y) {
            try { await pages(cq + '&country_id=' + c0.countryId + '&club_id=' + c0.clubId + '&a=43&year=' + y, { kind: 'list', club: c0.clubId, year: y }); got.push(y); }
            // Et eldre år som feiler, stopper ikke klubben. Det hentes neste gang.
            catch (err) { if (stopped || y >= yy - 1) throw err; send({ type: 'flylogg-fail', what: 'klubbliste', id: c0.clubId + ' ' + y, message: String(err.message) }); }
          });
          if (!stopped) send({ type: 'flylogg-club-done', club: c0.clubId, prevYear: years.indexOf(yy - 1) >= 0, years: got });
        } catch (err) { if (!stopped) send({ type: 'flylogg-fail', what: 'klubb', id: c0.clubId, message: String(err.message) }); }
        cs0.clubs++; progress();
      });
      check();
      // Andre piloter (også utenfor klubbene) på startstedene der du fløy med spor: startstedssiden for året, bare de dagene
      var starts = (cw.starts || []).filter(function (s) { return ok(s.startId) && ok(s.countryId) && /^\d{4}$/.test(String(s.year)); }), sd = 0;
      await each(starts, 2, async function (s0) {
        try { await pages(cq + '&a=42&country_id=' + s0.countryId + '&start_id=' + s0.startId + '&year=' + s0.year, { kind: 'start', startId: String(s0.startId), countryId: String(s0.countryId), year: String(s0.year), dates: s0.dates }); }
        catch (err) { if (!stopped) send({ type: 'flylogg-fail', what: 'startsted', id: String(s0.startId), message: String(err.message) }); }
        sd++; say('Andre piloter på startstedene dine: ' + sd + ' av ' + starts.length + ' … ' + total + ' nye eller endrede turer');
      });
      check();
      if (clubs.length || starts.length) {
        send({ type: 'flylogg-club-listed', total: total });
        var t2 = Date.now();
        while (!clubWant && alive() && Date.now() - t2 < 300000) await nap(1000);
        check();
        // Startstedene klubbturene bruker, som flyloggen ikke har: ett og ett, to om gangen
        var cs = clubWant && Array.isArray(clubWant.sites) ? clubWant.sites.filter(function (s) { return s && ok(s.startId) && ok(s.countryId); }) : [], csd = 0;
        await each(cs, 2, async function (s1) {
          try { send({ type: 'flylogg-club-site', site: await site(s1) }); }
          catch (err) { send({ type: 'flylogg-fail', what: 'startsted', id: String(s1.startId), message: String(err.message) }); }
          csd++; say('Slår opp startstedene til klubbene … ' + csd + ' av ' + cs.length);
        });
        check();
        // Flyloggen kvitterer for hvert spor som er lagret, og kvitteringen vekker bokmerket. Bokmerket ligger høyst 12
        // spor foran, og stopper hvis flyloggen ikke har lagret noe på 2 minutter, i stedet for å telle videre uten at noe
        // blir lagret.
        var ct = clubWant ? clubWant.tracks.map(String).filter(ok) : [], cdone = 0, sent = 0;
        ackAt = Date.now();
        await each(ct, 3, async function (tid) {
          while (sent - acked >= 12) {
            check();
            if (Date.now() - ackAt > 120000) { stopped = new Error('Flyloggen lagrer ikke sporene. Se vinduet med flyloggen, og trykk på bokmerket igjen.'); throw stopped; }
            await nap(1000);
          }
          check();
          var kml = null;
          try { kml = await get(P + '?rqtid=19&trip_id=' + tid); }
          catch (err) { send({ type: 'flylogg-fail', what: 'klubbspor', id: tid, message: String(err.message) }); }
          if (kml !== null) { sent++; send({ type: 'flylogg-club-track', tripId: tid, kml: kml }); }
          cdone++; say('Henter spor fra klubbene … ' + cdone + ' av ' + ct.length + ' (' + acked + ' lagret)');
        });
        // Bildene piloten har lagt på turene (ett per tur), nyeste først. To om gangen, og høyst 4 foran det flyloggen
        // har lagret, så et tregt svar fra kilden eller en treg lagring ikke hoper seg opp.
        // Så bildene på startstedene (ett per sted), som bare eieren får liste over.
        var cp = (clubWant && Array.isArray(clubWant.photos) ? clubWant.photos.map(String).filter(ok).map(function (x) { return ['trip_id', x]; }) : [])
          .concat(clubWant && Array.isArray(clubWant.sitePhotos) ? clubWant.sitePhotos.map(String).filter(ok).map(function (x) { return ['start_id', x]; }) : []), pdone = 0, psent = 0;
        ackAt = Date.now();
        await each(cp, 2, async function (item) {
          var tid = item[1];
          while (psent - packed >= 4) {
            check();
            if (Date.now() - ackAt > 120000) { stopped = new Error('Flyloggen lagrer ikke bildene. Se vinduet med flyloggen, og trykk på bokmerket igjen.'); throw stopped; }
            await nap(1000);
          }
          check();
          var buf = null;
          try { buf = await get(P + '?rqtid=3&' + item[0] + '=' + tid, true); }
          catch (err) { send({ type: 'flylogg-fail', what: 'bilde', id: tid, message: String(err.message) }); }
          if (buf !== null) { psent++; w.postMessage(item[0] === 'start_id' ? { type: 'flylogg-club-photo', startId: tid, buf: buf } : { type: 'flylogg-club-photo', tripId: tid, buf: buf }, origin, [buf]); }
          pdone++; say('Henter bildene på turene og startstedene … ' + pdone + ' av ' + cp.length + ' (' + packed + ' lagret)');
        });
      }
    }
    check();
    send({ type: 'flylogg-done' });
    say('Ferdig. Se over resultatet i flyloggen. Trykk på denne meldingen for å lukke den.');
  }
};

// Lenken som dras til bokmerkelinja. Over https laster den koden over fra flyloggen hver gang den brukes, så bokmerket
// alltid er siste versjon og aldri må dras på nytt (beslutning 0009). Lokalt (http) stopper nettleseren et skript fra http
// på en https-side, så der, og som reserve (full), ligger hele koden i lenken.
// cfg: { host, name, page } for kilden (se HN_BOOKMARKLET), som legges inn i lenken.
window.HN_BOOKMARK = function (dest, full, cfg) {
  var loader = function (d, c) {
    c = c || {};
    // Om siden er kilden, sjekker HN_BOOKMARKLET, som lukker vinduet igjen hvis ikke
    if (window.FLYLOGG_RUN) { alert('Flylogg: hentingen kjører allerede i denne fanen. Last siden på nytt hvis du vil starte på nytt.'); return; }
    // Vinduet åpnes med en gang, mens trykket på bokmerket gjelder. Åpnes det først når koden er lastet, kan nettleseren stoppe det.
    var w = window.open(d + '/?fl=' + Date.now() + '#/kilde', 'flylogg');
    var fail = function () {
      if (w) w.close();
      alert('Flylogg: fikk ikke lastet bokmerket fra ' + d + '. Prøv igjen, eller bruk «bokmerket med all koden» under Innstillinger › ' + (c.name || 'kilden') + ' i flyloggen.');
    };
    try {
      var s = document.createElement('script');
      s.src = d + '/js/bokmerke.js?t=' + Date.now();
      s.onload = function () { s.remove(); window.HN_BOOKMARKLET(d, w || null, c); };
      s.onerror = function () { s.remove(); fail(); };
      (document.head || document.documentElement).appendChild(s);
    } catch (e) { fail(); }
  };
  var c = JSON.stringify({ host: (cfg && cfg.host) || '', name: (cfg && cfg.name) || '', page: (cfg && cfg.page) || '' });
  var call = full || !/^https:/.test(dest) ? '(' + window.HN_BOOKMARKLET.toString() + ')(' + JSON.stringify(dest) + ', undefined, ' + c + ')'
    : '(' + loader.toString() + ')(' + JSON.stringify(dest) + ', ' + c + ')';
  return 'javascript:' + encodeURIComponent(call);
};
