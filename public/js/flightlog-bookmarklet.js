// Bokmerke for flightlog.org (til de har et API). Kjører på flightlog.org i pilotens egen, innloggede økt.
// 1. Laster ned eksporten «Export all flights to excel» (alle turene i én xlsx) og leser den.
// 2. Sender turlisten til flyloggen, som svarer med hvilke spor og startsteder den mangler.
// 3. Henter bare de startstedsidene og KML-sporene, og sender dem med postMessage.
// Flyloggen lagrer aldri innloggingen til flightlog.org. Koden må være selvstendig: den blir lagt i en javascript:-lenke.
window.FLIGHTLOG_BOOKMARKLET = function (dest) {
  if (!/(^|\.)flightlog\.org$/.test(location.hostname)) { alert('Åpne flightlog.org, logg inn, og trykk på bokmerket der.'); return; }
  var own = document.querySelector('a[href*="a=30"][href*="user_id="]');
  var m = own && own.getAttribute('href').match(/user_id=(\d+)/);
  if (!m) { alert('Fant ikke brukeren din. Logg inn på flightlog.org først.'); return; }
  var uid = m[1], origin = new URL(dest).origin;
  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:99999;right:16px;bottom:16px;max-width:340px;padding:12px 14px;background:#0f2a2e;color:#fff;font:13px/1.4 Arial,sans-serif;border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.3)';
  document.body.appendChild(box);
  var say = function (t) { box.textContent = 'Flylogg: ' + t; };
  // Unik adresse: et flyloggvindu som står åpent fra før, lastes på nytt i stedet for å bare bytte side
  var w = window.open(dest + '/?fl=' + Date.now() + '#/flightlog', 'flylogg');
  if (!w) { say('Nettleseren stoppet vinduet. Tillat sprettoppvinduer for flightlog.org og prøv igjen.'); return; }
  say('Venter på flyloggen … Er du ikke logget inn der, logg inn i vinduet som åpnet seg.');
  var hello = setInterval(function () { if (started) clearInterval(hello); else try { w.postMessage({ type: 'flylogg-hello' }, origin); } catch (e) { /* vinduet laster */ } }, 2000);
  // Prøver på nytt ved serverfeil (5xx) og nettverksfeil: etter 3, 10 og 30 sekunder
  var get = async function (u, bin) {
    for (var k = 0; ; k++) {
      var r = null;
      try { r = await fetch(u, { credentials: 'include' }); } catch (e) { if (k >= 3) throw e; }
      if (r && r.ok) return bin ? r.arrayBuffer() : r.text();
      if (r && r.status < 500) throw new Error('flightlog svarte ' + r.status);
      if (k >= 3) throw new Error('flightlog svarte ' + (r ? r.status : 'ikke'));
      if (typeof say === 'function') say('flightlog.org svarte ' + (r ? r.status : 'ikke') + ', prøver igjen om ' + [3, 10, 30][k] + ' s …');
      await new Promise(function (res) { setTimeout(res, [3000, 10000, 30000][k]); });
    }
  };
  var doc = function (t) { return new DOMParser().parseFromString(t, 'text/html'); };
  var send = function (msg) { w.postMessage(msg, origin); };
  var started = false, want = null, clubWant = null, busyAt = 0, appErr = null, acked = 0, ackAt = 0;
  window.addEventListener('message', function (e) {
    if (e.origin !== origin || e.source !== w || !e.data) return;
    if (e.data.type === 'flylogg-want' && Array.isArray(e.data.tracks)) { want = e.data; return; }
    if (e.data.type === 'flylogg-busy') { busyAt = Date.now(); return; }
    if (e.data.type === 'flylogg-club-saved') { acked = Math.max(acked, +e.data.n || 0); ackAt = Date.now(); return; }
    if (e.data.type === 'flylogg-error') { appErr = String(e.data.message || 'Ukjent feil'); return; }
    if (e.data.type === 'flylogg-club-want' && Array.isArray(e.data.tracks)) { clubWant = e.data; return; }
    if (e.data.type !== 'flylogg-ready' || started) return;
    started = true; run().catch(function (err) { say('Feil: ' + err.message); send({ type: 'flylogg-error', message: String(err.message) }); });
  });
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
    var recs = await readXlsx(await get('/fl.html?l=1&user_id=' + uid + '&a=214', true));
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
    var owned = null;
    try {
      owned = [];
      // Navnet kan stå som valgt verdi i en nedtrekksliste eller i et tekstfelt. Skjulte felt har bare ID-er.
      var cell = function (td) {
        if (!td) return '';
        var sel = td.querySelector('select'), opt = sel && sel.options[sel.selectedIndex];
        if (opt && opt.value) return opt.textContent.trim();
        var i = td.querySelector('input:not([type=hidden])');
        return (i ? i.value : td.textContent).trim();
      };
      doc(await get('/fl.html?l=1&user_id=' + uid + '&a=95')).querySelectorAll('tr').forEach(function (tr) {
        var c = tr.children, name = cell(c[0]), from = cell(c[1]), to = cell(c[2]);
        if (c.length >= 3 && name && !/^\d+$/.test(name) && /^\d{4}(-\d\d){0,2}$/.test(from)) owned.push({ name: name.slice(0, 120), from: from, to: /^\d{4}(-\d\d){0,2}$/.test(to) ? to : '' });
      });
    } catch (err) { owned = null; }
    send({ type: 'flylogg-list', flights: list, user: uid, wings: owned, v: 5 });
    say('Flyloggen sammenligner ' + list.length + ' turer …');
    // Venter så lenge flyloggen sier at den jobber (hvert 5. sekund), ellers høyst 2 minutter
    busyAt = Date.now();
    while (!want && !appErr && Date.now() - busyAt < 120000) await new Promise(function (r) { setTimeout(r, 100); });
    if (appErr) throw new Error(appErr);
    if (!want) throw new Error('Flyloggen svarte ikke. Se vinduet med flyloggen.');
    // Startsteder flyloggen ikke kjenner: koordinater, høyde, høydeforskjell, region og beskrivelse
    var sites = (want.sites || []).filter(function (s) { return /^\d+$/.test(String(s.startId)) && /^\d+$/.test(String(s.countryId)); });
    var tracks = (want.tracks || []).map(String).filter(function (x) { return /^\d+$/.test(x); });
    send({ type: 'flylogg-start', sites: sites.length, tracks: tracks.length });
    var n = 0;
    async function site(s) {
      var d = doc(await get('/fl.html?l=1&a=22&country_id=' + s.countryId + '&start_id=' + s.startId)), f = {};
      d.querySelectorAll('tr').forEach(function (tr) {
        if (tr.cells.length !== 2) return;
        var key = tr.cells[0].textContent.trim();
        if (key && key.length < 40 && !(key in f)) f[key] = tr.cells[1].textContent.replace(/\s+/g, ' ').trim();
      });
      var g = d.querySelector('a[href*="earth.google.com/web/search/"]'), ll = g && g.getAttribute('href').match(/search\/(-?[\d.]+),(-?[\d.]+)/);
      var alt = (f['Altitude'] || '').match(/(\d+)\s*meters asl/), drop = (f['Altitude'] || '').match(/Top to bottom\s*(\d+)/);
      return { startId: s.startId, lat: ll ? +ll[1] : null, lon: ll ? +ll[2] : null, ele: alt ? +alt[1] : null, drop: drop ? +drop[1] : null,
        region: f['region'] || null, description: (f['Description'] || '').slice(0, 2000), record: f['Siterecord'] || null };
    }
    async function pool(items, fn, label) {
      var i = 0;
      await Promise.all([0, 1, 2, 3].map(async function () {
        while (i < items.length) {
          var it = items[i++];
          try { send(await fn(it)); } catch (err) { send({ type: 'flylogg-fail', what: label, id: String(it.startId || it), message: String(err.message) }); }
          n++; say('Henter ' + label + ' … ' + n + ' av ' + (sites.length + tracks.length));
        }
      }));
    }
    await pool(sites, async function (s) { return { type: 'flylogg-site', site: await site(s) }; }, 'startsteder og spor');
    await pool(tracks, async function (id) { return { type: 'flylogg-track', tripId: id, kml: await get('/fl.html?rqtid=19&trip_id=' + id) }; }, 'startsteder og spor');
    // Flystedsdatabase: alle startsteder i de valgte landene, fra KML-eksporten (én forespørsel per land, én om gangen)
    var countries = (want.countries || []).map(String).filter(function (x) { return x === 'all' || /^\d+$/.test(x); });
    if (countries.indexOf('all') >= 0) {
      var cd = doc(await get('/fl.html?l=1&a=2')), seen = {};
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
        var r = await fetch('/fl.html?l=1&a=21&country_id=' + cid, { method: 'POST', credentials: 'include', body: new URLSearchParams({ form: 'find_start', start: letters[li] }) });
        if (!r.ok) throw new Error('flightlog svarte ' + r.status);
        doc(await r.text()).querySelectorAll('a[href*="start_id="]').forEach(function (a) {
          var m = a.getAttribute('href').match(/country_id=(\d+).*start_id=(\d+)/);
          if (m && m[1] === cid && !found[m[2]]) { found[m[2]] = 1; names[m[2]] = a.textContent.trim(); }
        });
      }
      var ids = Object.keys(found), out = [], i = 0, done = 0;
      await Promise.all([0, 1].map(async function () {
        while (i < ids.length) {
          var id = ids[i++];
          try {
            var st = await site({ startId: id, countryId: cid });
            if (st.lat != null && st.lon != null) out.push({ startId: id, countryId: cid, name: names[id], lat: st.lat, lon: st.lon, ele: st.ele, descr: (st.description || '').slice(0, 3000) });
          } catch (e) { /* hopp over ett startsted */ }
          done++; say(label + ': ' + done + ' av ' + ids.length + ' startsteder');
        }
      }));
      return out;
    }
    for (var c = 0; c < countries.length; c++) {
      say('Henter flystedsdatabasen … land ' + (c + 1) + ' av ' + countries.length + ' (kan ta et minutt per land)');
      try {
        var x = new DOMParser().parseFromString(await get('/fl.html?l=1&a=21&country_id=' + countries[c] + '&gm=2'), 'application/xml'), out = [];
        x.querySelectorAll('Placemark').forEach(function (pm) {
          var co = (pm.querySelector('Point coordinates') || {}).textContent, raw = (pm.querySelector('description') || {}).textContent || '';
          if (!co) return;
          var p = co.trim().split(','), ids = raw.match(/start_id=(\d+)/g), id = ids ? ids[ids.length - 1].match(/(\d+)/) : null; // siste lenke er stedets egen
          var txt = fix(raw.replace(/<a [^>]*>[\s\S]*?<\/a>/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/&amp;#(\d+);|&#(\d+);/g, function (m0, a1, a2) { return String.fromCharCode(+(a1 || a2)); }).replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
          out.push({ startId: id ? id[1] : null, countryId: countries[c], name: fix((pm.querySelector('name') || {}).textContent || '').trim(), lon: +p[0], lat: +p[1], ele: p[2] ? Math.round(+p[2]) : null, descr: txt.slice(0, 3000) });
        });
        if (!out.length) out = await bySearch(countries[c], 'Land ' + (c + 1) + ' av ' + countries.length);
        send({ type: 'flylogg-sitedb', countryId: countries[c], sites: out, index: c + 1, of: countries.length });
      } catch (err) { send({ type: 'flylogg-fail', what: 'land', id: countries[c], message: String(err.message) }); }
    }
    // Klubbene (offentlige sider). Flyloggen tolker og lagrer sidene på serveren og svarer med antall rader.
    // Først lista over klubbene i landet (til valget i flyloggen), så hver valgt klubb: første gang hver pilots egen
    // turliste, alle sider (all historikk). Senere klubbens turliste i år og i fjor. En klubb som feiler, stopper ikke de andre.
    var cw = want.club;
    if (cw) {
      var ok = function (x) { return /^\d+$/.test(String(x)); };
      var ask = function (msg) {
        return new Promise(function (res) {
          var id = Math.random().toString(36).slice(2);
          var on = function (e) {
            if (e.origin !== origin || e.source !== w || !e.data || e.data.type !== 'flylogg-club-ok' || e.data.id !== id) return;
            window.removeEventListener('message', on); res(e.data);
          };
          window.addEventListener('message', on);
          send(Object.assign({ type: 'flylogg-club-page', id: id }, msg));
        });
      };
      var cq = '/fl.html?l=1', total = 0;
      var cats = (cw.countries || []).map(String).filter(ok);
      for (var cc = 0; cc < cats.length; cc++) {
        say('Henter lista over klubbene …');
        try { await ask({ kind: 'clubs', countryId: cats[cc], html: await get(cq + '&a=25&country_id=' + cats[cc]) }); }
        catch (err) { send({ type: 'flylogg-fail', what: 'klubbliste', id: cats[cc], message: String(err.message) }); }
      }
      var clubs = (cw.clubs || []).filter(function (c) { return c && ok(c.clubId) && ok(c.countryId); }), done = (cw.donePilots || []).map(String);
      for (var cn = 0; cn < clubs.length; cn++) {
        var c0 = clubs[cn], tag = 'Klubb ' + (cn + 1) + ' av ' + clubs.length + (c0.name ? ' (' + c0.name + ')' : '') + ': ';
        try {
          say(tag + 'henter pilotene …');
          var cl = await ask({ kind: 'club', club: c0.clubId, html: await get(cq + '&a=26&club_id=' + c0.clubId + '&country_id=' + c0.countryId) });
          var need = (cl.pilots || []).map(String).filter(function (u) { return ok(u) && done.indexOf(u) < 0; });
          for (var pi = 0; pi < need.length; pi++) {
            for (var off = 0; off < 100000; off += 1000) {
              say(tag + 'alle turene til pilot ' + (pi + 1) + ' av ' + need.length + (off ? ' (side ' + (off / 1000 + 1) + ')' : '') + ' … ' + total + ' turer så langt');
              var pr = await ask({ kind: 'pilot', uid: need[pi], html: await get(cq + '&a=28&user_id=' + need[pi] + (off ? '&offset=' + off : '')) });
              total += pr.saved || 0;
              if (!(pr.rows >= 1000)) break; // en side har høyst 1000 turer
            }
            done.push(need[pi]);
          }
          var yy = new Date().getFullYear();
          for (var y = yy; y >= yy - 1; y--) {
            for (var off2 = 0; off2 < 100000; off2 += 1000) {
              say(tag + 'nye turer fra klubbens turliste ' + y + ' … ' + total + ' turer så langt');
              var lr = await ask({ kind: 'list', club: c0.clubId, html: await get(cq + '&country_id=' + c0.countryId + '&club_id=' + c0.clubId + '&a=43&year=' + y + (off2 ? '&offset=' + off2 : '')) });
              total += lr.saved || 0;
              if (!(lr.rows >= 1000)) break;
            }
          }
          send({ type: 'flylogg-club-done', club: c0.clubId });
        } catch (err) { send({ type: 'flylogg-fail', what: 'klubb', id: c0.clubId, message: String(err.message) }); }
      }
      // Andre piloter (også utenfor klubbene) på startstedene der du fløy med spor: startstedssiden for året, bare de dagene
      var starts = (cw.starts || []).filter(function (s) { return ok(s.startId) && ok(s.countryId) && /^\d{4}$/.test(String(s.year)); });
      for (var si = 0; si < starts.length; si++) {
        var s0 = starts[si];
        try {
          for (var off3 = 0; off3 < 100000; off3 += 1000) {
            say('Henter andre piloter på startstedene dine ' + (si + 1) + ' av ' + starts.length + ' … ' + total + ' turer så langt');
            var sr = await ask({ kind: 'start', startId: String(s0.startId), countryId: String(s0.countryId), dates: s0.dates,
              html: await get(cq + '&a=42&country_id=' + s0.countryId + '&start_id=' + s0.startId + '&year=' + s0.year + (off3 ? '&offset=' + off3 : '')) });
            total += sr.saved || 0;
            if (!(sr.rows >= 1000)) break;
          }
        } catch (err) { send({ type: 'flylogg-fail', what: 'startsted', id: String(s0.startId), message: String(err.message) }); }
      }
      if (clubs.length || starts.length) {
        send({ type: 'flylogg-club-listed', total: total });
        for (var k2 = 0; k2 < 3000 && !clubWant; k2++) await new Promise(function (r) { setTimeout(r, 100); });
        // Startstedene klubbturene bruker, som flyloggen ikke har: ett og ett, to om gangen
        var cs = clubWant && Array.isArray(clubWant.sites) ? clubWant.sites.filter(function (s) { return s && ok(s.startId) && ok(s.countryId); }) : [], csi = 0, csd = 0;
        await Promise.all([0, 1].map(async function () {
          while (csi < cs.length) {
            var s1 = cs[csi++];
            try { send({ type: 'flylogg-club-site', site: await site(s1) }); }
            catch (err) { send({ type: 'flylogg-fail', what: 'startsted', id: String(s1.startId), message: String(err.message) }); }
            csd++; say('Slår opp startstedene til klubbene … ' + csd + ' av ' + cs.length);
          }
        }));
        // Flyloggen kvitterer for hvert spor som er lagret. Bokmerket ligger høyst 8 spor foran, og stopper hvis
        // flyloggen ikke har lagret noe på 2 minutter, i stedet for å telle videre uten at noe blir lagret.
        var ct = clubWant ? clubWant.tracks.map(String).filter(ok) : [], ci = 0, cdone = 0, sent = 0;
        ackAt = Date.now();
        await Promise.all([0, 1].map(async function () {
          while (ci < ct.length) {
            while (sent - acked >= 8) {
              if (appErr) throw new Error(appErr);
              if (Date.now() - ackAt > 120000) throw new Error('Flyloggen lagrer ikke sporene. Se vinduet med flyloggen, og kjør bokmerket på nytt.');
              await new Promise(function (r) { setTimeout(r, 200); });
            }
            if (appErr) throw new Error(appErr);
            var tid = ct[ci++], kml = null;
            try { kml = await get('/fl.html?rqtid=19&trip_id=' + tid); }
            catch (err) { send({ type: 'flylogg-fail', what: 'klubbspor', id: tid, message: String(err.message) }); }
            if (kml !== null) { sent++; send({ type: 'flylogg-club-track', tripId: tid, kml: kml }); }
            cdone++; say('Henter spor fra klubbene … ' + cdone + ' av ' + ct.length + ' (' + acked + ' lagret)');
          }
        }));
      }
    }
    send({ type: 'flylogg-done' });
    say('Ferdig. Se over resultatet i flyloggen. Du kan lukke denne meldingen.');
    box.onclick = function () { box.remove(); };
  }
};
