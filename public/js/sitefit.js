// «Kan det passe nå?» på flystedsiden: varselet de neste to døgnene mot startretningene, fra Været (GET /api/sitewx/fit,
// src/sitewx.js). Været vurderer med samme regel som Flyvær; her lages bare teksten, timestripa og sammenligningen med
// hvordan pilotene har startet på stedet (startretningen fra klubbsporene, når brukeren ser dem).
// Egen fil, så den kan testes uten resten av appen (tests/unit/sitefit.test.mjs). Aldri «trygt»: et grunnlag for egen
// vurdering. Alt settes inn med esc(), og ingen style-attributter.
(function (root) {
  'use strict';
  const { esc, num } = root.Format;
  const TZ = 'Europe/Oslo';
  const DIRS8 = ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'];
  // Hvorfor en time ikke passer, i ord
  const WHY = {
    dir: 'vinden kommer fra en retning det ikke startes i her', wind: 'for mye vind', gust: 'kraftige kast', rain: 'nedbør',
    base: 'lav skybase', unknown: 'varselet mangler noe av det som trengs', dark: 'ingen timer med dagslys',
  };
  const STATE = { yes: 'Kan passe', maybe: 'Kan være vanskelig', no: 'Passer trolig ikke' };
  const MIN_STARTS = 20;

  const one = (v) => (v == null ? '' : (Math.round(v * 10) / 10).toLocaleString('nb-NO'));
  const dir8 = (d) => (Number.isFinite(d) ? DIRS8[Math.round((((d % 360) + 360) % 360) / 45) % 8] : '');
  const parts = (ms) => Object.fromEntries(new Intl.DateTimeFormat('nb-NO', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'long' })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const dateOf = (ms) => { const p = parts(ms); return `${p.year}-${p.month}-${p.day}`; };
  const hourOf = (ms) => +parts(ms).hour;

  /** «i dag», «i morgen» eller ukedagen for tidspunktet, sett fra now. */
  function dayName(ms, now = Date.now()) {
    const d = dateOf(ms);
    if (d === dateOf(now)) return 'i dag';
    if (d === dateOf(now + 864e5)) return 'i morgen';
    return parts(ms).weekday;
  }

  /** Tidsrommet som tekst: «i morgen 11–15». from er starten på første time, to slutten på siste. */
  function span(w, now = Date.now()) {
    const a = Date.parse(w.from), b = Date.parse(w.to);
    return `${dayName(a, now)} ${hourOf(a)}–${hourOf(b) || 24}`;
  }

  /** Timene i tidsrommet. */
  const inside = (hours, w) => hours.filter((h) => h.valid > w.from && h.valid <= w.to);

  /** Vind i tidsrommet: «vind fra SV 2–4 m/s, kast opp til 7». */
  function windText(hs) {
    const w = hs.map((h) => h.wind_ms).filter((x) => x != null), g = hs.map((h) => h.gust_ms).filter((x) => x != null);
    if (!w.length) return '';
    const d = hs.map((h) => h.dir_deg).filter(Number.isFinite);
    const lo = Math.min(...w), hi = Math.max(...w);
    const dd = d.length ? dir8(mean(d)) : '';
    return `vind${dd ? ' fra ' + dd : ''} ${one(lo)}${hi - lo >= 0.5 ? '–' + one(hi) : ''} m/s${g.length ? `, kast opp til ${one(Math.max(...g))}` : ''}`;
  }

  /** Vektorsnittet av retningene (grader). */
  function mean(list) {
    let x = 0, y = 0;
    for (const d of list) { x += Math.cos((d * Math.PI) / 180); y += Math.sin((d * Math.PI) / 180); }
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }

  /** Overskriften og setningen under: { state, title, text }. */
  function summary(fit, now = Date.now()) {
    const v = fit.verdict, hours = fit.hours || [];
    if (!hours.length) return { state: 'no', title: 'Ingen timer å vurdere', text: v.reason === 'dark' ? 'Ingen timer med dagslys de neste to døgnene.' : 'Varselet mangler for stedet nå.' };
    const why = v.reason ? `Mest fordi ${WHY[v.reason] || v.reason}.` : '';
    if (v.state === 'no') return { state: 'no', title: `${STATE.no} de neste to døgnene`, text: why };
    const w = v.from && v.to ? { from: v.from, to: v.to } : null;
    const wind = capital(windText(w ? inside(hours, w) : hours));
    const text = [wind && wind + '.', v.state === 'maybe' && why].filter(Boolean).join(' ');
    return { state: v.state, title: `${STATE[v.state]}${w ? ' ' + span(w, now) : ''}`, text };
  }
  const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

  /** Timestripa: én rute per time, gruppert per dag, med tilstanden som klasse og tallene i title. */
  function strip(hours, now = Date.now()) {
    const days = new Map();
    for (const h of hours) { const t = Date.parse(h.valid), k = dayName(t - 1, now); if (!days.has(k)) days.set(k, []); days.get(k).push(h); }
    return [...days].map(([day, hs]) => `<div class="st-fit-day"><span class="st-fit-dn">${esc(capital(day))}</span><ol class="st-fit-hours">${hs.map((h) => {
      const t = Date.parse(h.valid), from = (hourOf(t) + 23) % 24;
      const tip = `${from}–${hourOf(t) || 24}: ${STATE[h.state].toLowerCase()}${h.wind_ms != null ? `, ${one(h.wind_ms)} m/s` : ''}${h.gust_ms != null ? ` (kast ${one(h.gust_ms)})` : ''}${h.dir_deg != null ? ' fra ' + dir8(h.dir_deg) : ''}${h.state !== 'yes' && h.why ? ', ' + (WHY[h.why] || h.why) : ''}`;
      return `<li class="st-fit-h st-fit-${esc(h.state)}" title="${esc(tip)}"><span class="st-fit-hl">${from}</span><span class="sr">${esc(tip)}</span></li>`;
    }).join('')}</ol></div>`).join('');
  }

  /**
   * Hvordan pilotene har startet her, mot retningen i varselet: { n, share, dir } eller null når det er for få
   * starter. dirs: startretningen i 16 sektorer fra klubbsporene. Pilotene starter mot vinden, så startretningen
   * sammenlignes rett med retningen vinden kommer fra: sektoren og de to ved siden av (±34°).
   */
  function history(dirs, dirDeg) {
    if (!Array.isArray(dirs) || dirs.length !== 16 || !Number.isFinite(dirDeg)) return null;
    const n = dirs.reduce((a, b) => a + (Number(b) || 0), 0);
    if (n < MIN_STARTS) return null;
    const i = Math.round((((dirDeg % 360) + 360) % 360) / 22.5) % 16;
    const k = (dirs[(i + 15) % 16] || 0) + (dirs[i] || 0) + (dirs[(i + 1) % 16] || 0);
    return { n, share: k / n, dir: dir8(dirDeg) };
  }

  /** Linja om startene: «23 % av 234 starter i klubbsporene gikk mot SV, som vinden i varselet.» */
  function historyText(h) {
    if (!h) return '';
    const p = Math.round(h.share * 100);
    if (p < 5) return `Få starter her i den retningen: ${num(p)} % av ${num(h.n)} starter i klubbsporene gikk mot ${h.dir}.`;
    return `${num(p)} % av ${num(h.n)} starter i klubbsporene gikk mot ${h.dir}, som vinden i varselet.`;
  }

  /** Retningen i det beste tidsrommet, ellers i alle timene, eller null. */
  function mainDir(fit) {
    const v = fit.verdict, hs = v.from && v.to ? inside(fit.hours, v) : fit.hours;
    const d = hs.map((h) => h.dir_deg).filter(Number.isFinite);
    return d.length ? mean(d) : null;
  }

  const WIND8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const MIN_SHARE = 0.1;
  /**
   * Retningene for et eget startsted: fra appen stedet kom fra (wind: { N: 1, SW: 2, … }, 45° per retning), ellers fra
   * klubbsporene (dirs: starter i 16 sektorer, minst MIN_STARTS, sektorer med minst MIN_SHARE av startene). Gir
   * { sectors: [{ from, to }], source: 'app' | 'tracks' } eller null.
   */
  function ownSectors(wind, dirs) {
    const arc = (c, half) => ({ from: Math.round((c - half + 360) % 360), to: Math.round((c + half) % 360) });
    if (wind && typeof wind === 'object') {
      const sec = WIND8.map((k, i) => (Number(wind[k]) > 0 ? arc(i * 45, 22.5) : null)).filter(Boolean);
      if (sec.length) return { sectors: sec, source: 'app' };
    }
    if (Array.isArray(dirs) && dirs.length === 16) {
      const n = dirs.reduce((a, b) => a + (Number(b) || 0), 0);
      if (n >= MIN_STARTS) {
        const sec = dirs.map((x, i) => ((Number(x) || 0) / n >= MIN_SHARE ? arc(i * 22.5, 11.25) : null)).filter(Boolean);
        if (sec.length) return { sectors: sec, source: 'tracks', n };
      }
    }
    return null;
  }

  /** Linja om hvor varselet og retningene kommer fra for et eget startsted. */
  function ownText(fit, source) {
    const from = source === 'tracks' ? 'startene i klubbsporene' : source === 'app' ? 'retningene som fulgte med stedet' : 'stedet';
    return `Eget startsted: varselet er for et punkt ${one(fit.near_km)} km unna, og retningene er ${from}.`;
  }

  /** Hele kortet. dirs (valgfri): startretningen fra klubbsporene. wxHref: lenken til Flyvær. */
  function html(fit, { dirs = null, wxHref = '', wxTarget = '', now = Date.now(), own = null } = {}) {
    if (!fit) return '';
    const s = summary(fit, now), l = fit.limits || {};
    const h = historyText(history(dirs, mainDir(fit)));
    return `<section class="card st-fit st-fit-is-${esc(s.state)}" aria-labelledby="stfit-h"><div class="st-now-head"><h2 id="stfit-h">Kan det passe nå?</h2><span class="sp"></span>${wxHref ? `<a class="small" href="${esc(wxHref)}"${wxTarget}>Flyvær</a>` : ''}</div>
      <p class="st-fit-verdict"><span class="st-fit-dot" aria-hidden="true"></span><strong>${esc(s.title)}</strong></p>${s.text ? `<p class="st-fit-text">${esc(s.text)}</p>` : ''}
      ${fit.hours?.length ? `<div class="st-fit-strip" aria-label="Timene de neste to døgnene">${strip(fit.hours, now)}</div>
      <p class="st-fit-key small muted">${["yes", "maybe", "no"].map((k) => `<span class="st-fit-ki"><span class="st-fit-k st-fit-${k}"></span>${STATE[k]}</span>`).join("")}</p>` : ''}
      ${h ? `<p class="st-fit-hist">${esc(h)}</p>` : ''}
      ${fit.near_km != null ? `<p class="st-fit-own small muted">${esc(ownText(fit, own))}</p>` : ''}
      <details class="st-more small"><summary>Slik vurderes det</summary><p>Varselet fra flere værmodeller, time for time mellom 10 og 18 når sola står høyst 6° under horisonten (grensen for natt i lufttrafikkreglene), mot startretningene for stedet: vind fra en retning det startes i (mulig retning teller halvt${l.LIGHT_MS ? `, og svak vind til og med ${one(l.LIGHT_MS)} m/s fra en annen kant teller også halvt` : ''}), høyst ${one(l.WIND_MAX ?? 6)} m/s, kast høyst ${one(l.GUST_MAX ?? 8)} m/s (opp til ${one(l.GUST_HARD ?? 10)} teller halvt) og høyst ${one(l.GUST_SPREAD ?? 6)} over snittet, ikke nedbør og skybase minst ${num(l.BASE_MARGIN ?? 200)} m over starten. Samme regel som Flyvær i Været. Prøvd mot 674 gamle dager ved to startsteder med værstasjon: ingen av de 18 dagene det ble fløyet der, fikk «passer trolig ikke», og 4 av 110 dager som kunne passe, hadde målt vind over 8 m/s.</p>
      <p>${esc(trackText(fit.track))}</p>
      <p>Et grunnlag for egen vurdering, ikke et klarsignal. Vind i høyden, byger, turbulens og ising er ikke med.</p></details></section>`;
  }

  /** Hvor ofte svaret kvelden før har truffet til nå, for alle flystedene, som én setning. */
  function trackText(tr) {
    const l = tr?.leads?.['1'];
    const sum = (f) => (l ? ['yes', 'maybe', 'no'].reduce((a, k) => a + (l[k]?.[f] || 0), 0) : 0);
    if (!l || !sum('days')) return 'Svarene lagres kvelden før og samme morgen, og sammenlignes etter hvert med målt vind og dagene det ble fløyet.';
    const y = l.yes, flown = sum('flown');
    const parts = [`Til nå, for alle flystedene: kvelden før sa det «kan passe» ${y.days} ${y.days === 1 ? 'dag' : 'dager'}`];
    if (y.measured) parts.push(`og ${y.windy} av ${y.measured} med måling hadde målt vind over ${one(tr.windy_ms ?? 8)} m/s eller kast over ${one(tr.gusty_ms ?? 12)} m/s`);
    let s = parts.join(', ') + '.';
    if (flown) s += ` Av ${flown} ${flown === 1 ? 'dag' : 'dager'} det ble fløyet, fikk ${l.no.flown} «passer trolig ikke».`;
    return s;
  }

  root.SiteFit = { html, trackText, ownSectors, ownText, summary, strip, history, historyText, span, dayName, mainDir, WHY, STATE };
})(typeof window !== 'undefined' ? window : globalThis);
