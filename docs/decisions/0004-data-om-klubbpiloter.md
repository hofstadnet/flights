# 0004: Data om klubbpiloter uten egne brukere

- **Status:** Vedtatt

## Bakgrunn
Eieren vil se turene til de andre pilotene i klubben (Harstad Hang og Paragliderklubb) i flyloggen sin, også når
de ikke har egen bruker: hvem som var i lufta samtidig, spor på kartet og statistikk for klubben. Dataene hentes
fra klubbsidene på flightlog.org.

## Beslutning
- Dataene hentes med et bokmerke i nettleseren til eieren, mens eieren er logget inn på flightlog.org. Workeren
  henter aldri noe fra flightlog.org selv, og omgår ingen tilgangskontroll der.
- Dataene lagres under eieren (`ext_pilots`, `ext_flights`, `ext_sync`, `ext_blocked` og `x/<eier>/` i R2) og
  vises bare for eieren. De finnes aldri i det åpne API-et eller MCP.
- Kommentarer, lisensnummer og fødselsdato lagres ikke.
- En pilot kan slettes. Da blokkeres piloten, så senere hentinger hopper over den.
- En pilot kan kobles til en bruker senere (`linked_user`), hvis piloten får egen bruker.
- Tillegg desember 2026: piloter utenfor klubben hentes bare fra startstedet og datoen til en av eierens egne turer med
  spor, altså piloter eieren var i lufta sammen med. De får `scope = 'start'`, lagres og vises på samme måte (bare for
  eieren), og er ikke med i klubbsidene eller klubbstatistikken. Hele turlista deres hentes aldri.
- Tillegg desember 2026: eieren kan velge flere klubber. Hver pilot knyttes til klubben sin (`fl_club`, `ext_clubs`).
  De samme reglene gjelder: dataene vises bare for eieren, er aldri i API-et eller MCP, kommentarer lagres ikke, og en
  pilot kan slettes og sperres.

- Tillegg desember 2026: eieren av siden kan gi en klubbpilots turer til piloten, når piloten har fått egen bruker
  (`linked_user`). Brukeren ser bare turene til piloter som er knyttet til brukeren, og de importeres i brukerens logg ved første innlogging.
  Det er en kopi: eierens data endres ikke. Andre brukere ser fortsatt ingenting, og dataene er fortsatt aldri i API-et
  eller MCP.

## Konsekvenser
- Klubbpiloter vises uten å ha bruker, men bare for eieren.
- Eieren er ansvarlig for å bruke dataene i tråd med vilkårene på flightlog.org og personvernet til pilotene.
- Automatisk henting krever et API eller tillatelse fra flightlog.org.

## Alternativer som ble vurdert
- **Henting på serveren:** flightlog.org sender andre enn nettlesere videre, og det ville omgått tilgangskontrollen.
- **Vise dataene for hele klubben:** krever samtykke og egne brukere.
