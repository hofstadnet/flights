# 0041: Klubbturene kan leses med en rettighet fra Konto

- **Status:** Vedtatt

## Bakgrunn
Klubbturene som eieren har hentet fra kilden (beslutning 0004), har bare vært synlige for eieren. Eieren vil at de med
nivået VIP eller høyere i Konto også skal se dem, mens Basic og Premium ikke gjør det. Brukerne skal ikke kunne slette
det eieren har hentet, bare sine egne turer, og det som er hentet, skal bli liggende hos oss.

## Beslutning
- Ny rettighet i Konto: `clubflights` («Klubbturene i Flylogg»). VIP har den som utgangspunkt, og Admin har alle
  rettighetene. Nivåene endres i Konto › Admin › Nivåer, så eieren slår den av og på uten ny kode.
- Med rettigheten leser personen eierens klubbturer (`src/extview.js`): piloter, klubbstatistikk, vinger, kart,
  flysteder, turer og spor, og søk og kort på den samlede siden. Bare lesing: alt annet under `/api/ext/` gir 403,
  også bokmerket, sletting, skjuling, sammenslåing og avvik.
- Den som bare leser, ser ikke piloter eieren har skjult, og ikke piloter som er knyttet til en bruker i Flylogg
  (`linked_user`): de har egne turer her og bestemmer selv hvem som ser dem.
- Sletter en bruker en egen tur som kom fra kilden, slettes turen i loggen. Kopien eieren har hentet, blir liggende i
  klubbturene, og spørsmålet før slettingen sier det.
- Eierens tilgang og statistikk er som før. Klubbturene er fortsatt aldri i `/api/v1` eller `/api/mcp`.

## Konsekvenser
- Navn og spor til piloter uten konto hos oss vises for flere enn eieren. Eieren gir rettigheten først når det er
  avklart med kilden og pilotene, og en pilot som ber om det, slettes med «Slett» som før (piloten sperres).
- Har en person med rettigheten selv hentet klubbturer, ser personen eierens i stedet for sine egne.
- Personvernsiden (hofstadnet-web) sier hvem som ser klubbturene.

## Alternativer som ble vurdert
- **Bruke `private` (private stasjoner i Været):** samme nivå i dag, men da kan ikke stasjonene og klubbturene skilles.
- **En kopi per bruker:** mer lagring og flere steder å slette fra når en pilot ber om det.
