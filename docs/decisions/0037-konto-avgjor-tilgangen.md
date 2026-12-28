# 0037: Konto avgjør tilgangen, og administrasjonen brukes bare på egen adresse

- **Status:** Vedtatt

## Bakgrunn
Flylogg hadde tre steder som kunne gi tilgang: secreten `ALLOWED_USERS` ([0005](0005-flere-brukere-med-tilgangsliste.md)),
tilgangene eieren ga i appen (`access_invites`, [0008](0008-tilgang-gis-i-appen.md)) og den felles kontoen
(hofstadnet/account, binding `ACCOUNT`). Været spurte Flylogg om tilgang over bindingen (`hasWeatherAccess`), og Flylogg
laget egne tokener (`fll_…`) ved siden av tokenene fra Konto (`hn_…`). Tre lister og to slags tokener gjør det
vanskelig å vite hvem som slipper inn, og det er Konto som skal avgjøre for alle sidene.

Den samlede siden app.hofstad.net sender forespørslene hit over service binding. Skallet stopper `/api/admin/` og
`/api/tokens` (beslutning 0002 i hofstadnet/app), men eierens andre endringer av det som gjelder alle (klubben,
registeret, stedene, konkurransene, vingeregisteret) gikk fortsatt gjennom der.

## Beslutning
- Bare eieren (`OWNER_EMAIL`) og de Konto sier ja til for «flylogg», slipper inn (`src/access.js`). Feil, `ok: false`
  eller ingen svar fra Konto slipper bare eieren inn. `ALLOWED_USERS`, `scripts/users.mjs` og adressene
  `/api/admin/access*` er fjernet. Tabellen `access_invites` står igjen uten at noe leser eller skriver den, og kan
  fjernes med en migrering senere.
- Tilgang gis og tas i Konto › Admin (`konto/admin`). Brukere-siden lenker dit.
- Nye tokener lages i Konto › Tokener (`konto/tokener`). `POST /api/tokens` svarer 410. De gamle `fll_`-tokenene kan
  ses og trekkes tilbake, virker bare for eieren og bare med utløp, og går ut av seg selv.
- `FlightsAccess.hasWeatherAccess` er fjernet. Været spør Konto.
- Forespørsler med `X-HN-App` (fra den samlede siden) får ikke gjøre eierens administrasjon (`src/appguard.js`):
  rutene i `ADMIN_WRITES` gir 403 «Brukes på flights.hofstad.net», og andre endringer derfra behandles som fra en vanlig
  bruker. Pilotens egne endringer virker som før.

## Konsekvenser
- Én liste over hvem som har tilgang, i Konto. Flylogg vet bare hvem som har logget inn (`user_emails`).
- Eieren kan slette alle brukere utenom seg selv på Brukere-siden. Har personen fortsatt tilgang i Konto, får den en
  ny, tom bruker neste gang, så tilgangen må tas i Konto først.
- Ingen kan få tilgang uten Konto. Er bindingen nede, kommer bare eieren inn.
- Under app.hofstad.net lenker eierens administrasjon til flights.hofstad.net med ↗.

## Alternativer som ble vurdert
- Beholde de gamle listene til de var tomme: de er tomme i drift, og hver liste er et sted til å gi tilgang ved en feil.
- Spørre Konto om hver bruker på Brukere-siden: Konto slår opp på adresse, og Flylogg har bare sjekksummen.
- Stoppe administrasjonen per rute i skallet: skallet skal være tynt og ikke kjenne rutene i Flylogg.
