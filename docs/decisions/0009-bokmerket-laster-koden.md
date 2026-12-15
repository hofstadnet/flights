# 0009: Bokmerket for flightlog.org laster koden fra flyloggen

- **Status:** Vedtatt

## Bakgrunn
flightlog.org har ikke noe API, så turene hentes med et bokmerke som kjører på flightlog.org i pilotens egen økt
([0004](0004-data-om-klubbpiloter.md)). Til nå lå all koden i selve bokmerket (en `javascript:`-lenke). Hver
forbedring krevde at alle dro bokmerket til bokmerkelinja på nytt, og versjon 3, 4 og 5 kom i løpet av noen dager. Et
gammelt bokmerke hentet mindre eller tregere, uten at brukeren merket det.

## Beslutning
- Bokmerket på bokmerkelinja er en liten laster. På flightlog.org åpner den vinduet med flyloggen med en gang, mens
  trykket på bokmerket gjelder, og laster så `https://flights.hofstad.net/js/flightlog-bookmarklet.js` med et
  `<script>`-element. Koden kjører på flightlog.org i pilotens økt, som før.
- Fila serveres fra egen opprinnelse, som resten av koden, og endres bare via pull request med grønne sjekker og
  publisering fra `main`.
- Lokalt (http) og som reserve («bokmerket med all koden» under Innstillinger › flightlog.org) ligger hele koden i
  lenken.
- Bokmerket sender versjonen sin (`v`). Flyloggen ber brukeren bytte et eldre bokmerke.

## Konsekvenser
- Endringer i bokmerket gjelder for alle med en gang. Bokmerket må bare dras én gang.
- Den som kan endre det flights.hofstad.net serverer, kan kjøre kode på flightlog.org i økten til den som bruker
  bokmerket, hver gang det brukes. Med koden i lenken gjaldt det bare koden fra den dagen bokmerket ble dratt. Vernet er
  det samme som for resten av appen: endringer bare via pull request med sjekker, publisering bare fra `main`, og ingen
  skript fra andre. Koden gjør bare det som står i `docs/funksjoner.md`: leser sider og sender dem til flyloggen.
- Begynner flightlog.org å stoppe skript fra andre nettsteder (CSP), eller er flyloggen nede, gir lasteren en melding
  som viser til bokmerket med all koden.
- Vinduet åpnes før koden er lastet. Åpnes det først etterpå, kan nettleseren stoppe det som sprettoppvindu (særlig
  Safari).
- Fila må kunne lastes fra et annet nettsted: ingen `Cross-Origin-Resource-Policy: same-origin` på den (se
  `public/_headers`).

## Alternativer som ble vurdert
- **All koden i bokmerket, som før:** må dras på nytt etter hver endring. Beholdt som reserve.
- **Nettleserutvidelse eller brukerskript (f.eks. Tampermonkey):** kunne startet hentingen av seg selv når flightlog.org
  åpnes, men krever en utvidelse i hver nettleser. Automatisk henting krever dessuten et API eller tillatelse fra
  flightlog.org ([0004](0004-data-om-klubbpiloter.md)).
- **Henting på serveren:** utelukket av [0004](0004-data-om-klubbpiloter.md). Workeren henter aldri noe fra
  flightlog.org.
- **Sjekksum (SRI) i lasteren:** låser versjonen, og da er poenget borte.
