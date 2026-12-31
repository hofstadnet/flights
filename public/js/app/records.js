// Flylogg: Rekorder på tvers av alle startstedene (#/rekorder), en fane på Oversikt.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
//
// Samme kort og kategorier som «Rekorder herfra» på flystedsiden (js/siterecords.js). Turene i Flylogg regnes ut her fra
// analysen av sporet, og klubbturene kommer ferdig fra serveren (GET /api/ext/track-stats/best, src/extstats.js) fra
// rekordene per pilot som timesjobben regner ut (sums.r, fillRecords i src/ext.js). Hver klubbpilot står med sin beste tur.
// Valget Alle / Klubb / Mine (?vis=, standard Alle) og klubben (?klubb=) står i adressen. Klubb vises bare for den som
// ser klubbturene (eieren og de med rettigheten i Konto).
import './ready.js';
import { $, $$, esc, fmtDate, num, view } from './base.js';
import { pageToken } from './router.js';
import { hasExtPilots, isMine, myFlights, pageTabs, pilotHrefOf, scopeSeg } from './common.js';
import { pilotName } from './club.js';
import { extDate } from './source.js';

const WHO = [['alle', 'Alle'], ['klubb', 'Klubb'], ['mine', 'Mine']];
const recHash = (vis, club) => {
  const q = new URLSearchParams();
  if (vis && vis !== 'alle') q.set('vis', vis);
  if (club && vis !== 'mine') q.set('klubb', club);
  return '#/rekorder' + (q.size ? '?' + q : '');
};

async function pageRecords() {
  const stale = pageToken();
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const canClub = !!Store.me?.owner || !!Store.me?.extRead;
  let vis = WHO.some(([k]) => k === q.get('vis')) ? q.get('vis') : 'alle';
  if (vis === 'klubb' && !canClub) vis = 'alle';
  const club = /^\d{1,6}$/.test(q.get('klubb') || '') ? q.get('klubb') : '';
  const all = await myFlights();
  if (stale()) return;
  let cls = '', best = null;
  view.innerHTML = `${pageTabs('oversikt', 'rekorder')}
    <header class="page-head"><h1>Rekorder</h1><span class="sp"></span>
      ${scopeSeg('rvis', vis === 'alle' ? '' : vis, { alle: '', klubb: 'klubb', mine: 'mine' }, { klubb: canClub })}
      <select id="rclub" aria-label="Klubb" hidden><option value="">Alle klubbene</option></select></header>
    <section class="card" id="rrec" aria-live="polite"></section>
    <p class="muted small" id="rnote"></p>`;
  $$('#rvis [data-vis]').forEach((b) => b.onclick = () => { location.hash = recHash(b.dataset.vis || 'alle', club); });
  const mine = all.filter(isMine);
  // Egne turer som også er hentet som klubbtur, står bare én gang (som tur i Flylogg)
  const known = new Set(all.map((f) => String(f.extRef?.tripId || '')).filter(Boolean));
  const draw = () => {
    const box = $('#rrec'); if (!box) return;
    const local = vis === 'mine' ? mine : vis === 'klubb' ? [] : all;
    const clubRecs = vis === 'mine' || !best ? [] : (best.records || []).filter((r) => !known.has(r.trip));
    const html = SiteRecords.card({ title: 'Rekorder', local, club: clubRecs, cls, loading: vis !== 'mine' && !best, failed: !!best?.failed && vis !== 'mine', failText: 'Klubbturene kunne ikke hentes nå, så rekordene under gjelder bare turene i Flylogg.',
      who: (f) => ({ name: pilotName(f), href: pilotHrefOf(f) }), dateOf: (f) => fmtDate(f.date), clubDate: extDate });
    box.innerHTML = html || '<p class="muted">Ingen turer med rekorder ennå.</p>';
    $$('#rrec [data-rc]').forEach((b) => b.onclick = () => { cls = b.dataset.rc; draw(); });
    const again = $('#rrec [data-rretry]'); if (again) again.onclick = () => { load(); draw(); };
    const pend = vis !== 'mine' && best?.pending > 0 ? `${num(best.pending)} klubbpiloter er ikke regnet ut ennå, så rekordene deres kommer i løpet av noen timer. ` : '';
    $('#rnote').textContent = pend + (vis === 'mine' ? 'Bare dine turer i Flylogg.'
      : vis === 'klubb' ? 'Klubbturene, med den beste turen til hver pilot.'
      : canClub ? 'Turene i Flylogg du kan se, og klubbturene med den beste turen til hver pilot.' : 'Turene i Flylogg du kan se.');
  };
  const load = () => {
    best = null;
    if (vis === 'mine') { draw(); return; }
    Store.ext.best(club).then((r) => {
      if (stale()) return;
      best = r;
      const sel = $('#rclub');
      if (sel && (r.clubs || []).length > 1) {
        sel.innerHTML = '<option value="">Alle klubbene</option>' + r.clubs.map((c) => `<option value="${esc(c.id)}" ${c.id === club ? 'selected' : ''}>${esc(c.short || c.name || 'Klubb')}</option>`).join('');
        sel.hidden = false; sel.onchange = () => { location.hash = recHash(vis, sel.value); };
      }
      draw();
    }).catch((e) => { if (!stale()) { best = { records: [], failed: canClub && !(e.status >= 400 && e.status < 500) }; draw(); } });
  };
  // Klubbknappen for den som har hentet klubbpiloter selv
  const kb = $('#rvis [data-vis="klubb"]');
  if (kb?.hidden) Store.ext.clubs().then((c) => { if (hasExtPilots(c)) kb.hidden = false; }).catch(() => {});
  load(); draw();
}

export { pageRecords };
