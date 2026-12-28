# 0005: Flere brukere med tilgangsliste

- **Status:** Vedtatt. Utvider [0002](0002-cloudflare-access.md), som bare slapp inn eieren. Endret av
  [0008](0008-tilgang-gis-i-appen.md): tilgang gis i appen, og Access slipper inn alle med Google-konto. Erstattet av
  [0037](0037-konto-avgjor-tilgangen.md): tilgangslisten og `scripts/users.mjs` er fjernet, og Konto avgjør.

## Bakgrunn
Flere piloter vil føre flyloggen sin på siden. Koden var allerede bygget for flere brukere: turer, innstillinger,
spor, tokens, appkoblingen og klubbpilotene er knyttet til en bruker-id, og hver tur har synlighet (privat,
klubb eller offentlig). Det som stoppet andre, var innloggingen: Access-policyen og Workeren slapp bare inn eieren.

## Beslutning
- Siden er fortsatt lukket. Bare eieren og adressene på en tilgangsliste slipper inn. Det er ingen åpen registrering.
- Tilgangslisten er secreten `ALLOWED_USERS` i GitHub-miljøene `tofu-plan`, `cloudflare` og `production`: adresser
  skilt med semikolon, hver med navn etter `=` og klubb etter `|` om ønsket
  (`ola@example.com=Ola Nordmann|klubba; kari@example.com`). Uten klubb er brukeren ikke klubbmedlem.
  Adressene står aldri i repoet.
- Den samme listen brukes to steder: Access-policyen (`infra/main.tf`) og Workeren (`src/access.js`), som sjekker
  listen selv i tillegg til JWT-en. Fjernes en adresse, stoppes den begge steder ved neste apply og publisering.
- Eieren beholder `OWNER_ID`. Andre får en tilfeldig bruker-id ved første innlogging. Koblingen fra innlogging til
  bruker lagres som SHA-256 av e-postadressen (`user_emails`), ikke som selve adressen.
- Navnet fra listen vises i flyloggen. Uten navn brukes delen før @.
- Dataene om klubbpiloter følger [0004](0004-data-om-klubbpiloter.md): de lagres og vises bare for brukeren som har
  hentet dem.

## Konsekvenser
- En ny bruker krever tre ting fra eieren: adressen i `ALLOWED_USERS`, adressen som testbruker i Google Cloud
  (så lenge Google-appen står i Testing), og en kjøring av infra og publisering.
- Turer merket **offentlig** blir synlige for alle innloggede brukere, og **klubb** for brukere i samme klubb. Alle
  turene til eieren var private da dette ble innført.
- Data til en bruker som fjernes fra listen, ligger igjen i D1 og R2 til den slettes for hånd.
- Google-appen tillater opptil 100 testbrukere. Flere krever at appen publiseres.

## Alternativer som ble vurdert
- **Åpen registrering med Google:** hvem som helst med en Google-konto kunne fått bruker. Unødvendig for noen få
  kjente piloter, og det gir mer å passe på (misbruk, lagring, sletting).
- **Access-grupper i Zero Trust:** listen ville ligget i dashbordet eller i en egen ressurs, mens Workeren likevel
  måtte kjenne adressene. Én secret brukt begge steder er enklere.
- **E-postadressen som bruker-id:** enkelt, men adressen ville stått i URL-er, i API-svar og i R2-nøkler.

## Tillegg desember 2026: klubb i tilgangslisten

Klubbmedlemskap gir tilgang til andres turer med synligheten «Klubben». Det settes derfor av eieren i tilgangslisten
(`|klubb` etter navnet), og ikke av brukeren selv. Brukeren følger lista ved hver innlogging: fjernes klubben, mister
brukeren tilgangen til klubbturene. Eierens klubb står i `OWNER_CLUB`.


## Tillegg desember 2026: klubb i appen, med godkjenning

Brukeren kan be om å bli med i en klubb på klubbsiden, og eieren godkjenner under Innstillinger › Brukere. Eieren kan
også sette klubben direkte. Godkjenningen trengs fordi medlemskap gir tilgang til klubbturer. En klubb i tilgangslisten
settes fortsatt ved innlogging, men uten klubb i lista beholdes valget fra appen. Tilgangslisten oppdateres med
`scripts/users.mjs`.

Statistikk er ikke knyttet til klubb: hver pilot velger om den er synlig for bare seg, klubben eller alle med tilgang.
