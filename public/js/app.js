// Flylogg: pålogging og oppstart.
// Starter appen. Sidene og hjelperne ligger i js/app/ som moduler (docs/funksjoner.md, «Koden i nettleseren»).
import './app/ready.js';
import { appState } from './app/state.js';
import { $, $$, esc, fmtClock, nOf, num, toast } from './app/base.js';
import { cleanFileSiteNames } from './app/import.js';
import { buildTabbar, flRunning, keepFocus, mayLeave, navigate, pageOf, route } from './app/router.js';
import { checkShared } from './app/pgapp.js';
import './app/preview.js';
import { setSidebarAvatar } from './app/settings.js';

// ---------- Pålogging ----------
// Uten innlogging vises forsiden. «Logg inn med Google» går til /api/login: Access står foran /api/ og logger inn,
// og Workeren sender tilbake hit. Siden man var på, huskes i sessionStorage så lenge. Testbrukerne finnes bare lokalt.
const NEXT = 'flylogg.next';
async function start() {
  const me = Store.me;
  // Innlogget på en annen side på domenet (js/sso.js): én tur innom /api/login, så er man inne her også, uten å
  // trykke. Uten hint, uten nett, uten tilgang eller etter ett forsøk vises forsiden som vanlig.
  const saveNext = () => { if (location.hash.startsWith('#/')) sessionStorage.setItem(NEXT, location.hash); };
  if (!me && !Store.denied && !Store.failed && window.HnSso?.tryAuto(saveNext)) return;
  if (!me) {
    $('#login').hidden = false; $('#app').hidden = true;
    $('#login-dev').hidden = !Store.local; $('#login-google').hidden = Store.local;
    $('#login-denied').hidden = !Store.denied;
    $('#login-failed').hidden = !Store.failed; if (Store.failedKonto) $('#login-failed-msg').textContent = 'Får ikke sjekket tilgangen hos Konto akkurat nå.'; $('#login-retry').onclick = () => location.reload();
    $('#login-google').onclick = saveNext;
    $$('#login [data-user]').forEach((b) => b.onclick = async () => {
      b.disabled = true;
      try { await Store.login(b.dataset.user, b.dataset.provider || 'Test'); } catch (e) { b.disabled = false; toast(e.message); }
    });
    return;
  }
  const next = sessionStorage.getItem(NEXT);
  if (next) {
    sessionStorage.removeItem(NEXT);
    if (next.startsWith('#/') && !location.hash.startsWith('#/')) history.replaceState(null, '', next);
  }
  $('#app').hidden = false;
  if (Store.offline) showOffline(Store.offline.at);
  // Debrief er bare for Admin (eieren eller Admin i Konto). Lenken tas bort før menylinja nederst kopierer menyen.
  if (!me.admin) $('.side [data-nav="debrief"]')?.remove();
  if (!me.ask) $('.side [data-nav="spor"]')?.remove(); // Spør om turene bare for dem som kan spørre (src/ask.js)
  $('#me-name').textContent = me.name;
  $('#me-sso').textContent = (me.club ? (me.clubShort || 'Klubben') + ' · ' : 'Ikke i klubben · ') + 'via ' + me.provider;
  setSidebarAvatar(null);
  Store.profile.get().then((p) => setSidebarAvatar(p.avatar), () => {});
  $('#logout').onclick = () => { if (mayLeave()) Store.logout(); };
  // Logg ut i den felles menyen (fellespakken, shell/v1/local.js) spør her først. Vil man bli fordi noe ikke er lagret,
  // slettes ingenting. Lytteren under er reserven når pakken ikke er lastet.
  (window.hnLeaveChecks ||= []).push(() => { if (!mayLeave()) return false; Store.prepareLogout(); return true; });
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('.hn-nav a[href$="/cdn-cgi/access/logout"]');
    if (!a) return;
    e.preventDefault();
    if (mayLeave()) Store.logout();
  });
  buildTabbar();
  $$('.theme [data-theme-set]').forEach((b) => b.onclick = () => Theme.set(b.dataset.themeSet));
  Theme.apply();
  // Grafer og 3D leser fargene når de tegnes. Logg tur og Innstillinger har ingen, og kan ha et halvferdig skjema.
  window.addEventListener('themechange', () => {
    if (/^(logg|innstillinger)$/.test(pageOf(location.hash))) return;
    const y = window.scrollY, focus = keepFocus();
    route().then(() => { window.scrollTo(0, y); focus(); });
  });
  window.addEventListener('hashchange', navigate);
  window.addEventListener('beforeunload', (e) => { if (flRunning() || (appState.leaveGuard && appState.leaveGuard())) e.preventDefault(); });
  route();
  checkShared();
  cleanFileSiteNames().then((n) => { if (n) { toast(`${nOf(n, 'startsted', 'startsteder')} hadde filnavnet som navn og har fått stedsnavn i stedet`); if (!/^(logg|innstillinger)$/.test(pageOf(location.hash))) route(); } }, (e) => console.warn('Startstedsnavn', e.message));
}

// Uten nett (beslutning 0045): stripen øverst sier hvor gamle turene er, og at ingenting kan lagres. Når nettet er
// tilbake, kan siden lastes på nytt med ett trykk. Den lastes ikke av seg selv, så et halvferdig skjema ikke forsvinner.
function showOffline(at) {
  const bar = document.createElement('div');
  bar.className = 'offline-bar alert';
  bar.setAttribute('role', 'status');
  const d = new Date(at);
  const when = d.toLocaleDateString('nb-NO', { day: 'numeric', month: 'long', timeZone: 'Europe/Oslo' }) + ' kl. ' + d.toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' });
  const text = document.createElement('span');
  text.textContent = `Uten nett. Viser turene dine slik de var ${when}. Spor, kart, klubben og lagring trenger nett.`;
  const again = document.createElement('button');
  again.type = 'button'; again.className = 'btn sm'; again.textContent = 'Prøv igjen';
  again.onclick = () => { if (mayLeave()) location.reload(); };
  bar.append(text, ' ', again);
  $('#view').before(bar);
  window.addEventListener('online', () => { text.textContent = 'Nettet er tilbake. Last siden på nytt for å hente det siste.'; again.textContent = 'Last på nytt'; });
}

window.App = { fmtClock, num, esc };
start();
