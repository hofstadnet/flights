// Steder med startene under (GET /api/places, src/places.js): kommunen ved navnet, navnet hos kilden per start og
// turer per retning på stedssiden, og eierens liste over forslag (#/stedsnavn). Egen fil, så den kan testes uten
// resten av appen (tests/unit/places-view.test.mjs). All tekst går gjennom esc().
(function (root) {
  'use strict';
  const { esc, num } = root.Format;
  const NO = { N: 'N', NE: 'NØ', E: 'Ø', SE: 'SØ', S: 'S', SW: 'SV', W: 'V', NW: 'NV' };
  const ORDER = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const dirs = (l) => (l || []).map((d) => NO[d] || d).join(', ');

  /** Kommunen dempet ved navnet, med fylket når to steder har samme navn og kommune (dup). '' uten kommune. */
  function area(p, { dup = false } = {}) {
    if (!p || !p.municipality) return '';
    return ` <span class="muted place-area">· ${esc(p.municipality)}${dup && p.county ? ', ' + esc(p.county) : ''}</span>`;
  }
  /** Navnet på en start: merkelappen, ellers retningene fra vindrosen, ellers navnet hos kilden. */
  const startName = (s) => s.label || (s.dirs?.length && s.dirs.length <= 3 ? dirs(s.dirs) : '') || s.sourceName || `Start ${s.startId}`;

  /** Kortet «Hos kilden»: navnet, ID-en og lenken for hver start. ext: navnet på kilden (allerede escapet). */
  function sourceCard(p, ext) {
    if (!p || !p.starts?.length) return '';
    const rows = p.starts.map((s) => `<tr><td>${esc(startName(s))}${s.cat ? ` <span class="badge">${esc(s.cat)}</span>` : ''}</td>
      <td>${esc(s.sourceName || '–')}</td><td class="r">${esc(s.startId)}</td>
      <td>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">Åpne ↗</a>` : ''}</td></tr>`).join('');
    const al = (p.aliases || []).length ? `<p class="muted small">Også kalt: ${p.aliases.map(esc).join(', ')}</p>` : '';
    return `<section class="card flush" id="placesrc"><div class="card-head pad"><h2>Hos ${ext}</h2><span class="sp"></span>
      <span class="muted small">${num(p.starts.length)} ${p.starts.length === 1 ? 'start' : 'starter'}</span></div>
      <div class="hscroll"><table class="tbl small rows"><thead><tr><th>Start</th><th>Navn hos ${ext}</th><th class="r">ID</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="pad">${al}</div></section>`;
  }

  /**
   * Kortet «Turer per retning» fra GET /api/places/directions: én linje per start med retningen fra vindrosen, eller
   * fordelingen fra sporene, og turene uten retning. Den mest brukte starten er merket.
   */
  function dirCard(d, p) {
    if (!d || !d.total) return '';
    const by = new Map((p?.starts || []).map((s) => [s.startId, s]));
    const lines = [];
    for (const r of d.rows) {
      const s = by.get(r.startId) || { startId: r.startId, label: r.label };
      const top = d.top === r.startId ? ' <span class="badge new">mest brukt</span>' : '';
      if (r.byId) lines.push({ n: r.total, html: `<tr><td>${esc(startName(s))}${top}</td><td>${esc(dirs(r.byId.dirs))}</td><td class="muted">fra vindrosen</td><td class="r">${num(r.total)}</td></tr>` });
      else {
        const t = ORDER.filter((k) => r.byTrack?.[k]).sort((a, b) => r.byTrack[b] - r.byTrack[a]);
        t.forEach((k, i) => lines.push({ n: r.byTrack[k], html: `<tr><td>${esc(startName(s))}${i === 0 ? top : ''}</td><td>${esc(NO[k])}</td><td class="muted">fra sporene</td><td class="r">${num(r.byTrack[k])}</td></tr>` }));
      }
    }
    const share = d.total ? Math.round((d.unknown / d.total) * 100) : 0;
    return `<section class="card flush" id="placedirs"><div class="card-head pad"><h2>Turer per retning</h2><span class="sp"></span><span class="muted small">${num(d.total)} klubbturer</span></div>
      <div class="hscroll"><table class="tbl small rows"><thead><tr><th>Start</th><th>Retning</th><th>Hvordan</th><th class="r">Turer</th></tr></thead><tbody>
      ${lines.sort((a, b) => b.n - a.n).map((x) => x.html).join('')}
      ${d.unknown ? `<tr><td colspan="3" class="muted">Uten retning (starten har mange retninger og turen mangler analysert spor)</td><td class="r">${num(d.unknown)}</td></tr>` : ''}
      </tbody></table></div><p class="muted small pad">Retningen kommer fra vindrosen når starten har høyst tre retninger, ellers fra kursen like etter avgang i sporet${share ? `. ${num(share)} % er uten retning ennå` : ''}.</p></section>`;
  }

  /** Eierens liste: forslag med navn, klubb og startene som kan krysses av, og stedene som er lagret. */
  function manage(sug, saved, ext) {
    const row = (g, i) => `<section class="card" data-i="${i}"><div class="card-head"><h2>${esc(g.name)}${g.register ? ' <span class="badge">registeret</span>' : ''}</h2><span class="sp"></span>
        <span class="muted small">${num(g.flights)} turer · ${num(g.starts.length)} ${g.starts.length === 1 ? 'start' : 'starter'}${g.spanKm ? ` · ${num(g.spanKm, 1)} km mellom` : ''}</span></div>
      <div class="grid2"><label>Navn<input name="name" value="${esc(g.name)}" maxlength="80" required></label>
        <label>Klubb<input name="club" value="${esc(g.club || '')}" maxlength="60" placeholder="Valgfritt"></label></div>
      <div class="hscroll"><table class="tbl small"><thead><tr><th>Med</th><th>Navn hos ${ext}</th><th>Start</th><th>Kategori</th><th class="r">Turer</th></tr></thead><tbody>
      ${g.starts.map((s, k) => `<tr><td><input type="checkbox" name="on" data-k="${k}" ${s.flags?.includes('duplikat') ? '' : 'checked'} aria-label="Ta med ${esc(s.sourceName)}"></td>
        <td>${esc(s.sourceName)} <span class="muted small">${esc(s.startId)}</span>${s.flags?.length ? ` <span class="badge muted">${esc(s.flags.join(', '))}</span>` : ''}</td>
        <td><input name="label" data-k="${k}" value="${esc(s.label || '')}" maxlength="40" size="10" aria-label="Start"></td>
        <td><input name="cat" data-k="${k}" value="${esc(s.cat || '')}" maxlength="20" size="6" aria-label="Kategori"></td><td class="r">${num(s.flights)}</td></tr>`).join('')}
      </tbody></table></div>
      ${g.aliases?.length ? `<p class="muted small">Alias: ${g.aliases.map(esc).join(', ')}</p>` : ''}
      <div class="actions"><button class="btn primary" data-ok="${i}">Godkjenn</button><a class="btn" href="#/flysted/${g.register ? esc(encodeURIComponent(g.id)) : 'fl-' + esc(g.starts[0].startId)}">Se stedet</a></div></section>`;
    const done = saved.length ? `<section class="card flush"><div class="card-head pad"><h2>Godkjente steder</h2><span class="sp"></span><span class="muted small">${num(saved.length)}</span></div>
      <div class="hscroll"><table class="tbl small rows"><thead><tr><th>Sted</th><th>Kommune</th><th>Starter</th><th></th></tr></thead><tbody>
      ${saved.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.municipality || '–')}</td><td>${p.starts.map((s) => esc(startName(s))).join(', ')}</td>
        <td class="r"><button class="btn sm" data-del="${esc(p.id)}">Fjern</button></td></tr>`).join('')}</tbody></table></div></section>` : '';
    return `${sug.length ? `<div id="sugs">${sug.map(row).join('')}</div>` : '<section class="card"><p>Ingen forslag igjen. Alle startstedene med mange turer hører til et sted.</p></section>'}${done}`;
  }

  /** Stedet slik eieren har fylt det ut i forslaget (li): { id, name, club, aliases, starts }. */
  function readForm(li, g) {
    const v = (sel) => li.querySelector(sel)?.value ?? '';
    const starts = g.starts.map((s, k) => ({ on: li.querySelector(`input[name="on"][data-k="${k}"]`)?.checked, startId: s.startId,
      label: v(`input[name="label"][data-k="${k}"]`).trim() || null, cat: v(`input[name="cat"][data-k="${k}"]`).trim() || null }))
      .filter((s) => s.on).map(({ on, ...s }) => s);
    return { id: g.id, name: v('input[name="name"]').trim(), club: v('input[name="club"]').trim() || null, aliases: g.aliases || [], starts };
  }

  root.Places = { area, startName, sourceCard, dirCard, manage, readForm };
})(typeof window !== 'undefined' ? window : globalThis);
