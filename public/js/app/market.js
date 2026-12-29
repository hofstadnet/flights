// Flylogg: «Nytt på markedet» på Klubb › Vinger (pageWings i js/app/source.js), bare for eieren. Vinger som mangler i
// vingeregisteret, og nye seler og nødskjermer, fra den ukentlige sjekken av testlista og produsentsidene
// (src/market.js, /wings/market). Skjul tar et funn ut av lista; det kan hentes fram igjen under «Skjulte».
import './ready.js';
import { $, $$, esc, num, toast } from './base.js';
import { foldCard } from './common.js';

const day = (d) => (/^\d{4}-\d{2}-\d{2}/.test(d || '') ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');

/** HTML for kortet, eller tomt når sjekken ikke har gått ennå og ingenting er funnet. canHide: knappene vises. */
export function marketHtml(d, canHide) {
  if (!d || (!d.at && !d.items.length)) return '';
  const fresh = d.items.filter((x) => x.state === 'new'), hidden = d.items.filter((x) => x.state === 'seen');
  const via = (x) => (x.via === 'maker' ? (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Produsenten ↗</a>` : 'Produsenten') : esc(d.label || 'Testlista'));
  const rows = (list, seen) => list.map((x) => `<tr><td data-l="Type">${esc(d.kinds[x.kind] || x.kind)}</td>
    <td data-l="Modell"><b>${esc(x.model)}</b>${x.maker ? `<div class="muted small">${esc(x.maker)}</div>` : ''}</td>
    <td data-l="Funnet i">${via(x)}${x.test ? `<div class="muted small">${esc(x.test)}</div>` : ''}</td>
    <td class="nowrap" data-l="Dato">${day(x.date) || `<span class="muted">${day(x.first)}</span>`}</td>
    ${canHide ? `<td><button class="btn sm" data-mseen="${esc(x.key)}" data-to="${seen ? 'new' : 'seen'}">${seen ? 'Vis igjen' : 'Skjul'}</button></td>` : ''}</tr>`).join('');
  const table = (list, seen) => `<div class="hscroll"><table class="tbl"><thead><tr><th>Type</th><th>Modell</th><th>Funnet i</th><th>Dato</th>${canHide ? '<th></th>' : ''}</tr></thead><tbody>${rows(list, seen)}</tbody></table></div>`;
  const body = `${fresh.length ? table(fresh, false) : '<p class="muted pad">Ingenting nytt siden sist.</p>'}
    ${hidden.length ? `<details class="pad"><summary class="muted small">Skjulte (${num(hidden.length)})</summary>${table(hidden, true)}</details>` : ''}
    <p class="muted small pad">Sjekkes én gang i uka${d.at ? `, sist ${day(d.at)}` : ''}: vinger som mangler i vingeregisteret, og seler og nødskjermer som er kommet til siden første sjekk. Fra testlista og fra produsentene som tillater roboter. Ingenting legges inn i registeret av seg selv. Bare synlig for deg.</p>`;
  return foldCard('wmarket', 'Nytt på markedet', fresh.length ? `${num(fresh.length)} ${fresh.length === 1 ? 'nytt funn' : 'nye funn'}` : 'ingenting nytt', body);
}

/** Fyller plassholderen #wmarket. stale(): siden er byttet. */
export async function fillMarket(stale, canHide) {
  const d = await Store.wingMarket().catch(() => null);
  const el = $('#wmarket');
  if (stale() || !el) return;
  const html = marketHtml(d, canHide);
  if (!html) { el.remove(); return; }
  el.innerHTML = html;
  const fold = $('[data-fold]', el);
  fold.addEventListener('toggle', () => {
    const prefs = Store.LS.get('prefs', {});
    if (!!prefs.folds?.wmarket !== fold.open) Store.LS.set('prefs', { ...prefs, folds: { ...prefs.folds, wmarket: fold.open } });
  });
  $$('[data-mseen]', el).forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await Store.wingMarketSeen(b.dataset.mseen, b.dataset.to === 'seen'); if (!stale()) fillMarket(stale, canHide); } catch (e) { b.disabled = false; toast('Kunne ikke lagre: ' + e.message); }
  });
}
