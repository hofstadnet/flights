// Administrasjon bare på egen adresse (beslutning 0037, og beslutning 0002 i hofstadnet/app).
//
// Den samlede siden app.hofstad.net sender forespørslene videre hit over service binding med hodet X-HN-App, som
// nettleseren ikke kan ta bort der (src/index.js i hofstadnet/app). Skallet stopper allerede /api/admin/ og
// /api/tokens, men eierens andre endringer av det som gjelder alle (klubben, registeret, stedene, konkurransene,
// vingeregisteret og klubbpilotene) skal heller ikke virke derfra. De brukes bare på flights.hofstad.net.
//
// To lag:
// 1. ADMIN_WRITES under gir 403 med en tydelig melding når eieren prøver en av dem fra den samlede siden.
// 2. Alle andre endringer fra den samlede siden behandles som fra en vanlig bruker (ownerHere), så en rute som er
//    glemt i lista, faller tilbake til det en vanlig bruker får: 403 eller et forslag til eieren.
// Det en pilot endrer om seg selv (turer, spor, innstillinger, utstyr, profil, klubbforespørsler, egne klubbdata og
// appkoblingen), virker som før.

export const VIA_APP = 'X-HN-App';
export const APP_ADMIN_ERROR = 'Brukes på flights.hofstad.net';

const READ = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Endringer som bare eieren kan gjøre, og som gjelder alle: [metoder, sti]. Stien er uten /api. */
export const ADMIN_WRITES = [
  [['POST'], /^\/clubs$/], // ny klubb
  [['PUT'], /^\/club$/], // klubbens navn, kortnavn og mål
  [['PUT', 'DELETE'], /^\/club\/logo(\/dark)?$/], // klubbens logo
  [['PUT', 'DELETE', 'POST'], /^\/admin\//], // brukere, klubben til hver bruker, forespørsler, målingene (Status)
  [['POST'], /^\/flsites(\/details|\/suggestions)?$/], // startstedsregisteret og forslagene til det
  [['POST'], /^\/places(\/delete)?$/], // stedene med startene under
  [['PUT'], /^\/ext\/sites\/\d{1,9}$/], // startsteder fra kilden inn i registeret
  [['PUT'], /^\/ext\/wings-fix$/], // vingeregisteret
  [['POST'], /^\/wings\/market\/seen$/], // nytt utstyr på markedet: skjul et funn
  [['PUT'], /^\/ext\/pilots\/fl-\d{1,9}\/link$/], // gi en klubbpilots turer til en bruker
  [['POST'], /^\/competitions\/(refresh|manual)$/], // konkurransene
  [['PUT', 'DELETE'], /^\/competitions\/manual\/manual:[A-Za-z0-9_-]{1,40}$/],
];

/** Kommer forespørselen fra den samlede siden og endrer noe? */
export const appWrite = (req) => req.headers.has(VIA_APP) && !READ.has(req.method);

/** Er dette en endring bare eieren kan gjøre (ADMIN_WRITES)? path er uten /api. */
export const isAdminWrite = (m, path) => ADMIN_WRITES.some(([ms, re]) => ms.includes(m) && re.test(path));

/** Eieren gjelder bare som eier på egen adresse når forespørselen endrer noe. */
export const ownerHere = (req, isOwner) => !!isOwner && !appWrite(req);

/** 403 fra den samlede siden for eierens administrasjon, ellers null. */
export const adminViaApp = (req, path, isOwner) => (isOwner && appWrite(req) && isAdminWrite(req.method, path) ? APP_ADMIN_ERROR : null);
