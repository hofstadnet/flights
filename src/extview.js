// Klubbturene hentet fra kilden (ext_*) er lagret på eieren som hentet dem. Hvem ser dem?
//
// - Eieren av siden: alt, og kan endre (skjule, slette, slå sammen, hente på nytt).
// - Den som har rettigheten «clubflights» fra Konto (VIP og Admin som utgangspunkt): leser eierens klubbturer, men kan
//   ikke endre eller slette noe. Skjulte piloter og piloter som er knyttet til en bruker i Flylogg, vises ikke
//   (viewSeen i src/ext.js). Turene er fortsatt lagret hos oss: det er bare visningen som er borte.
// - Alle andre: bare det de selv har hentet (som før), og det eieren har gitt dem (/ext/shared).
//
// Tilgangen håndheves her på serveren. Det åpne API-et og MCP (/api/v1, /api/mcp) har aldri klubbturene.

export const CLUB_RIGHT = 'clubflights';

// Det den som bare leser, kan hente. Alt annet under /ext/ gir 403. POST-ene her bare leser (lange lister i kroppen).
const READ = [
  ['GET', /^\/ext\/clubs$/], ['GET', /^\/ext\/pilots$/], ['GET', /^\/ext\/wings(\/[^/]+)?$/], ['GET', /^\/ext\/club-stats$/],
  ['GET', /^\/ext\/days$/], ['GET', /^\/ext\/flights$/], ['GET', /^\/ext\/tracks(\/\d{1,9})?$/], ['GET', /^\/ext\/photos\/\d{1,9}(\.s)?$/], ['GET', /^\/ext\/track-stats\/(site|records|route|best)$/],
  ['GET', /^\/ext\/site-stats$/], ['POST', /^\/ext\/site-stats$/], ['POST', /^\/ext\/times$/],
];
// Det som alltid gjelder personen selv, også for den som leser eierens klubbturer
const OWN = /^\/ext\/shared(\/tracks)?$/;

export const READ_ONLY = 'Klubbturene kan bare leses';

/** Leser personen eierens klubbturer (og ikke egne)? me: brukeren med rights fra Konto. */
export const isExtViewer = (env, me, realOwner) => !!me && !realOwner && !!env.OWNER_ID && me.id !== env.OWNER_ID
  && Array.isArray(me.rights) && me.rights.includes(CLUB_RIGHT);

/**
 * Brukeren rutene for klubbturene skal se med. Eieren og andre: seg selv. Den som bare leser: eieren, merket extViewer.
 * Gir { me } eller { error } (403) for det den som bare leser ikke får gjøre.
 */
export function extUser(env, me, realOwner, method, path) {
  if (!me || !isExtViewer(env, me, realOwner) || OWN.test(path)) return { me };
  if (!READ.some(([m, re]) => m === method && re.test(path))) return { error: READ_ONLY };
  return { me: { ...me, id: env.OWNER_ID, extViewer: me.id } };
}

// Den som bare leser, ser ikke piloter eieren har skjult, og ikke piloter som er knyttet til en bruker i Flylogg: de har
// egne turer her og bestemmer selv hvem som ser dem. a: tabellnavnet foran kolonnene («p.» eller «»).
export const viewSeen = (me, a = 'p.') => (me && me.extViewer ? ` AND ${a}hidden = 0 AND ${a}linked_user IS NULL` : '');

/** Eieren av klubbturene personen ser, for oppslag utenfor /ext/ (kort og søk i src/produkt.js). */
export const extOf = (env, me) => (isExtViewer(env, me, false) ? { id: env.OWNER_ID, extViewer: me.id } : { id: me.id });
