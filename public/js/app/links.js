// Flylogg: navnene på kildene og lenkene til Været, Konto og kart.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';
import { esc } from './base.js';

// Lenke til et punkt i et kart utenfor siden (links.map), eller null
// Navnet på kilden for turer og startsteder, slik det vises i siden (ext.label i oppsettet). HTML-escapet.
const EXT_NAME = esc(window.Src.label('ext', 'kilden'));
// Navnet på appen i appkoblingen (app.label i oppsettet), som over
const APP_NAME = esc(window.Src.label('app', 'appen'));
// Under den samlede siden (app.hofstad.net/flylogg/) stoppes det åpne API-et, MCP, tokenene og administrasjonen
// (docs/grunnsti.md). Valg som bare virker på Flyloggs egen adresse, lenker dit med ↗. Lenkene til Været går til
// /vaeret/ der, ellers til wx.hofstad.net.
const IN_APP = /^\/flylogg\//.test(location.pathname);
const OWN = IN_APP ? 'https://flights.hofstad.net' : location.origin;
const WX_BASE = IN_APP ? '/vaeret/' : 'https://wx.hofstad.net/';
const WX_TGT = IN_APP ? '' : ' target="_blank" rel="noopener"';
const wxStationHref = (s) => (s && (s.no || s.id) ? WX_BASE + '#/stasjon/' + encodeURIComponent(s.no || s.id) : '');
const wxStationLink = (s, html) => { const h = wxStationHref(s); return h ? `<a class="inlink" href="${esc(h)}"${WX_TGT}>${html}</a>` : html; };
// ?egen: egen adresse sender ikke videre til den samlede siden (src/redirect.js)
const ownOnly = (hash, text, cls = 'btn') => `<a class="${cls}" href="${esc(OWN + '/?egen' + hash)}" target="_blank" rel="noopener">${text} ↗</a>`;
// Konto › Admin og Konto › Tokener (konto/admin, konto/tokener). Den samlede siden stopper dem, så der går lenken til
// Konto på Flyloggs egen adresse.
const kontoLink = (page, text, cls = 'btn') => (IN_APP ? `<a class="${cls}" href="${esc(OWN + '/konto/' + page)}" target="_blank" rel="noopener">${text} ↗</a>` : `<a class="${cls}" href="konto/${esc(page)}">${text}</a>`);
// Lenkene til Været og Status i HTML-en går til de andre delene på samme side under app.hofstad.net
if (IN_APP) {
  document.querySelectorAll('[data-app-href]').forEach((a) => { a.setAttribute('href', a.dataset.appHref); a.querySelector('.ext-mark')?.remove(); });
  document.querySelectorAll('[data-app-hide]').forEach((x) => { x.hidden = true; });
}
// Navnet på startstedsregisteret til klubben (register.label i oppsettet), som over
const REG_NAME = esc(window.Src.label('register', 'startstedsregisteret'));
// Klubbregisteret (clubs.label og clubs.link i oppsettet)
const REG_CLUBS = window.Src.label('clubs', 'klubbregisteret');
const REG_CLUBS_URL = window.Src.get('clubs.link') || '';
// Fargen på merket for kilden til et eget startsted
const srcClass = (x) => (x.sourceType === 'map' || x.sourceType === 'app' ? x.sourceType : x.source === 'filnavn' ? 'file' : 'name');
const mapLink = (lat, lon, z = 15) => window.Src.url('links.map', { lat: (+lat).toFixed(5), lon: (+lon).toFixed(5), z });
// Lenke som åpnes i ny fane, eller bare teksten når adressen mangler. text er HTML (allerede escapet).
const linkTo = (u, text) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${text}</a>` : text);
// Kildene og krediteringene fra oppsettet (credits: [{ text, url }]), vist der dataene brukes
const creditsHtml = () => {
  const list = window.Src.get('credits');
  return Array.isArray(list) && list.length ? `<p class="muted small credits">Kilder: ${list.map((c) => linkTo(c.url, esc(c.text))).join(' · ')}</p>` : '';
};

export { EXT_NAME, APP_NAME, IN_APP, OWN, WX_BASE, WX_TGT, wxStationHref, wxStationLink, ownOnly, kontoLink, REG_NAME, REG_CLUBS, REG_CLUBS_URL, srcClass, mapLink, linkTo, creditsHtml };
