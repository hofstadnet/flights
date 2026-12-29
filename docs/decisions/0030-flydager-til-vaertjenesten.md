# 0030: Tall per startsted og dag fra klubbturene går til værtjenesten

- **Status:** Vedtatt

## Bakgrunn
Eieren vil ha en tjeneste som kjenner igjen mønsteret i været på gode flydager i de nye varslene, og som sier fra om
dager det kan klaffe på de lokale startstedene. Værlogikken ligger i værtjenesten (wx), men fasiten, altså hvilke
dager det gikk bra, finnes bare i klubbturene i Flylogg. Regelen har vært at data om klubbpiloter bare er for eieren.
Eieren sa ja til denne dataflyten 25.12.2026.

## Beslutning
- Én gang i døgnet sender Flylogg et sammendrag per startsted og dag til værtjenesten over service binding
  (`WxApi.importFlyDays`, i `src/klaff.js`). For hver dag sendes antall piloter, lengste tur i km og høyeste
  termikktopp fra sporanalysen. For startstedet sendes navn, posisjon og høyde fra registeret.
- Navn, pilot-id, tur-id, tider og spor sendes ikke.
- Sammendraget sendes aldri i `/api/v1` eller `/api/mcp`. I værtjenesten ser bare eieren det (beslutning 0014 der).
- Først gjaldt det bare Kråbøl (`KLAFF_SITES`). Fra 28.12.2026, etter at prøven på Kråbøl var klar (960 dager, seks
  sesonger), også Sollifjellet, Bjerkvik og fire av de mest brukte startstedene. Flere legges til noen få om gangen.
- Fra 29.12.2026 sendes også bare antall piloter per flysted og dag de siste 30 dagene, for alle flystedene med
  startsted hos kilden (`WxApi.importFitDays`, `fitDaysJob` i `src/klaff.js`). Det er fasiten for hvor ofte «Kan det
  passe nå?» treffer (beslutning 0020 i wx). Det som vises på kortet, er summen for alle stedene, aldri ett sted eller
  én dag.

## Konsekvenser
- Værtjenesten kan lære av klubbturene og sjekke poengene sine mot det som ble fløyet dagen etter.
- Et startsted med få piloter kan i prinsippet vise hvem som fløy en bestemt dag, for den som vet hvem som pleier å
  fly der. Derfor er svaret i værtjenesten bare for eieren.
- Personvernsiden på hofstad.net nevner sammendraget.

## Alternativer som ble vurdert
- Å lære modellen i Flylogg med været fra værtjenesten. Det ville lagt værlogikk i Flylogg igjen, som eieren ville
  skille ut.
- Å la være å bruke klubbturene. Da har tjenesten ingen fasit å lære av.
