# 0018: Hver tur lagres én gang, og serveren setter grenser for tallene

- **Status:** Vedtatt

## Bakgrunn
Gjennomgangen i desember 2026 fant at duplikatsjekken bare var i nettleseren, så to faner eller en import mens bokmerket
kjørte kunne gi samme tur to ganger. Tallene på en egen tur (varighet, XC-distanse og -poeng) kom fra nettleseren og ble
bare sjekket for type, så en bruker kunne sende inn 9999 km og komme øverst på pilotlista. Målet er en database med
turer man kan stole på.

## Beslutning
- Unike nøkler per eier på `flights`: `track_hash` (sporets hash fra nettleseren), `fl_trip` (turen hos kilden) og
  `pg_id` (turen i appen). En ny tur med en nøkkel som finnes, lagres ikke (409 med `duplicate`). En tur som finnes,
  kan alltid lagres, men får nøkkelen bare hvis ingen annen tur har den. Doble turer fra før beholdes som de er.
- Serveren leser punktene i sporet selv (`src/trackcheck.js`, uten XML-tolker) og lagrer et sammendrag i metadataene i
  R2. Tall utenfor faste grenser eller grensene fra sporet lagres som null og navnes i `capped`. Turen lagres alltid.
- Selve analysen (termikk, XC-poeng) regnes fortsatt i nettleseren. Serveren sjekker bare at tallene kan stemme.

## Konsekvenser
- Pilotlista og statistikken for andre kan ikke blåses opp med oppdiktede tall fra en tur med spor. Uten spor gjelder
  bare de faste grensene, og varigheten kan fortsatt være opptil 24 timer per tur.
- Sporets hash er 32 bit (FNV over hvert sjuende tegn). To ulike spor med samme hash hos samme eier gir en avvist tur.
  Det var allerede slik i nettleseren, og sjansen er om lag 1 av 10 000 for 1000 turer.
- Lagring av en tur leser `head` på sporet i R2. Spor fra før sammendraget fantes, leses helt når turen lagres.

## Alternativer som ble vurdert
- Regne hele analysen på serveren: gir fasit, men krever at `analysis.js` og `parsers.js` blir felles moduler og en
  XML-tolker i Workeren. Tas sammen med analysen av klubbspor (gjennomgangen, punkt 11).
- Avvise turer med tall utenfor grensene: tryggere mot juks, men en feil i grensene ville stoppet en import. Null og
  `capped` gir samme vern for andre uten at turen går tapt.
- Egen tabell `flight_links(flight_id, source, ext_id)`: mer generell, men to kolonner dekker kildene som finnes nå.
