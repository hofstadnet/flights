# 0008: Tilgang gis i appen

- **Status:** Vedtatt. Endrer [0005](0005-flere-brukere-med-tilgangsliste.md) og
  [0002](0002-cloudflare-access.md). Erstattet av [0037](0037-konto-avgjor-tilgangen.md): tilgang gis i Konto, og
  tilgangene i appen (`access_invites`) brukes ikke lenger.

## Bakgrunn
Tilgangslisten i [0005](0005-flere-brukere-med-tilgangsliste.md) var en GitHub-secret (`ALLOWED_USERS`) som måtte
ligge likt i tre miljøer. For å gi én person tilgang måtte eieren kjøre `scripts/users.mjs` fra egen maskin, lime inn
hele lista på nytt og godkjenne en kjøring av Infrastructure. Det var ønske om å kunne gi tilgang rett i appen.

## Beslutning
- Eieren gir og fjerner tilgang under Innstillinger › Brukere: e-postadressen til Google-kontoen, navn og eventuelt
  klubb. Personen kan logge inn med en gang.
- Adressen lagres ikke. Tabellen `access_invites` i D1 har bare SHA-256 av adressen, navnet, klubben og en forkortet
  adresse (`o…@example.com`) så eieren kjenner igjen raden.
- Cloudflare Access slipper inn alle som logger inn med Google, og står fortsatt bare foran `/api/`
  ([0006](0006-apen-forside-og-personvern.md)). Workeren er den eneste som avgjør om en innlogget adresse er en bruker
  (`src/access.js`): eieren (`OWNER_EMAIL`), en adresse i `ALLOWED_USERS` eller en adresse i `access_invites`. Andre
  får 403, og forsiden sier at kontoen ikke har tilgang.
- `ALLOWED_USERS` finnes fortsatt, men bare i miljøet `production` for Workeren. `scripts/users.mjs` setter den der og
  starter Deploy. OpenTofu trenger verken `ALLOWED_USERS` eller `OWNER_EMAIL` lenger.
- Knappen «Flytt til appen» kopierer alle på lista inn i `access_invites`, siden bare Workeren kan lese lista. Etterpå
  kan secreten fjernes. Så lenge en adresse står begge steder, gjelder lista, og appen sier fra om det.

## Konsekvenser
- Én kontroll i stedet for to: en feil i Workerens sjekk slipper inn alle med Google-konto, ikke bare dem på lista i
  Access. Sjekken har enhetstester for eier, liste, invitasjon og fjernet tilgang, og alle API-ruter må avvise
  forespørsler uten bruker.
- Alle med Google-konto kommer forbi innloggingen hos Cloudflare, så de teller med i Access sine brukere og
  innloggingslogger, men ser ingen data.
- Google-appen er publisert, så nye adresser trenger ikke stå som testbrukere hos Google.

## Alternativer som ble vurdert
- **Beholde lista i GitHub og bare vise en veiledning i appen:** tryggest, men løser ikke ønsket.
- **Oppdatere Access-policyen fra Workeren via Cloudflare-API-et:** ville gitt Workeren et token som kan endre Access,
  og endringer utenfor `infra/` ([AGENTS.md](../../AGENTS.md)). Forkastet.
