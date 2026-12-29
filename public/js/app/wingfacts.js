// Flylogg: kortet «Om vingen» på modellsiden i vingeregisteret (#/vinger/<id>, pageWing i js/app/source.js).
// Fakta fra /wings/info/<id> (src/wingspecs.js): lenke til produsentens side, størrelser med vektområde, vingevekt,
// klasse per størrelse, celler, sideforhold og lenker til testene. Bare det som er lest hos produsenten eller hos
// testorganet vises; det som mangler, står tomt.
import './ready.js';
import { esc } from './base.js';

const dec = (v, max = 2) => (v == null || !Number.isFinite(v) ? '' : v.toLocaleString('nb-NO', { maximumFractionDigits: max }));
const out = (url, text, title = '') => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"${title ? ` title="${esc(title)}"` : ''}>${esc(text)} ↗</a>`;
const day = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
const cls = (s) => [s.en ? (/^[A-D]$/.test(s.en) ? 'EN-' + s.en : s.en) : '', s.ltf ? 'LTF ' + s.ltf : ''].filter(Boolean).join(' / ');
// Ett tall for hele modellen når alle størrelsene har samme verdi, ellers fra–til
function span(vals, max = 2) {
  const v = vals.filter((x) => x != null);
  if (!v.length) return '';
  const lo = Math.min(...v), hi = Math.max(...v);
  return lo === hi ? dec(lo, max) : `${dec(lo, max)}–${dec(hi, max)}`;
}

function testCell(s) {
  return s.tests.map((t) => {
    if (t.kind === 'rating') return out(t.url, t.by || 'Vurdering', 'Vurderingen av hvordan størrelsen oppfører seg i ekstremflyging');
    const label = [t.by, t.no].filter(Boolean).join(' ');
    const when = t.date ? ` <span class="muted small">${day(t.date)}</span>` : '';
    return (t.url ? out(t.url, t.by || t.no || 'Testen', `Testen${t.by ? ' hos ' + t.by : ''}${t.no ? ', ' + t.no : ''}`) : esc(label)) + when;
  }).join('<br>') || '<span class="muted">–</span>';
}

/** Kortet som HTML. Tomt når vi ikke vet noe om modellen utover registeret. */
export function wingFactsHtml(info) {
  if (!info) return '';
  const sz = info.sizes || [];
  const has = (k) => sz.some((s) => (k === 'tests' ? s.tests.length : s[k] != null));
  const link = info.link ? out(info.link.url, info.link.kind === 'pdf' ? 'Produsentens håndbok (PDF)' : `${info.model} hos ${info.brand}`, 'Åpner produsentens side i en ny fane') : '';
  if (!link && !sz.length) {
    return `<section class="card" id="wfacts"><div class="card-head"><h2>Om vingen</h2></div><p class="muted small pad">Vi har ikke lest fakta om denne modellen hos produsenten ennå.</p></section>`;
  }
  const facts = [
    info.cells ? ['Celler', String(info.cells)] : null,
    has('ar') ? ['Sideforhold (flatt)', span(sz.map((s) => s.ar))] : null,
    has('area') ? ['Flatt areal', span(sz.map((s) => s.area), 1) + ' m²'] : null,
    has('kg') ? ['Vingevekt', span(sz.map((s) => s.kg)) + ' kg'] : null,
    info.year ? ['År', String(info.year)] : null,
    info.first && !info.year ? ['Første test', String(info.first)] : null,
  ].filter(Boolean);
  const cols = [
    ['size', 'Størrelse', (s) => `<b>${esc(s.size)}</b>`],
    ['w', 'Vektområde', (s) => (s.w ? `${s.w[0]}–${s.w[1]} kg` : '')],
    ['kg', 'Vingevekt', (s) => (s.kg != null ? dec(s.kg) + ' kg' : '')],
    ['area', 'Flatt areal', (s) => (s.area != null ? dec(s.area, 1) + ' m²' : '')],
    ['en', 'Klasse', (s) => esc(cls(s))],
    ['tests', 'Test', testCell],
  ].filter(([k]) => k === 'size' || has(k) || (k === 'en' && has('ltf')));
  const table = sz.length ? `<div class="hscroll"><table class="tbl"><thead><tr>${cols.map(([, h]) => `<th>${h}</th>`).join('')}</tr></thead><tbody>
    ${sz.map((s) => `<tr>${cols.map(([, h, f]) => `<td data-l="${h}">${f(s) || '<span class="muted">–</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
  return `<section class="card flush" id="wfacts"><div class="card-head pad"><h2>Om vingen</h2><span class="sp"></span>${link ? `<span class="small">${link}</span>` : ''}</div>
    ${facts.length ? `<div class="chips pad">${facts.map(([k, v]) => `<span class="badge" title="${esc(k)}">${esc(k)}: ${esc(v)}</span>`).join(' ')}</div>` : ''}
    ${table}
    <p class="muted small pad">Tallene er lest hos produsenten${info.read ? ` ${day(info.read)}` : ''}, og testene lenker til testorganet. Tomme felt er ikke oppgitt der.${info.checked ? '' : ' Klassen i registeret er ikke kontrollert ennå.'}</p></section>`;
}

/** Henter fakta og fyller plassholderen #wfacts. stale(): siden er byttet i mellomtiden. */
export async function fillWingFacts(id, stale = () => false) {
  const el = document.getElementById('wfacts');
  if (!el) return;
  const info = await Store.wingInfo(id).catch(() => null);
  if (stale() || !el.isConnected) return;
  const html = wingFactsHtml(info);
  if (!html) { el.remove(); return; }
  el.outerHTML = html;
}
