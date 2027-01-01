# 0052: Hvem flyr hva: vingene per klubb, fylke, landsdel og land

- **Status:** Vedtatt

## Bakgrunn
Eieren vil se hvilke vinger klubbene flyr mest av, og det samme per region og land. Klubben piloten hører til er noe
annet enn stedet turen er fløyet, så de to må holdes fra hverandre.

## Beslutning
- Siden `#/vinger/hvem` viser de mest flydde modellene eller produsentene per klubb, fylke, landsdel og land, med en
  sammenligning (andelen av turene i hver gruppe) og alle vingene i én gruppe. Modellsiden og produsentsiden har
  kortene Klubbene og Fylkene, og klubbsiden for klubbpilotene lenker hit med klubben valgt.
- **Klubb** er klubben piloten hører til (`fl_club`). **Fylke, landsdel og land** er der turen startet, fra
  stedsnivåene til startstedet i flystedsdatabasen (`fl_sites`, fra posisjonen).
- Timesjobben teller turene per startsted for hver vingetekst til piloten (`sums.gs`: vingetekst → { startsted-id:
  turer }), i samme gjennomgang som landene (`sums.gc`). Piloter med vingetall fra før, får bare startstedene talt opp
  (`fillGliderSites`, høyst 1 000 piloter per kjøring, med pauser og brems). Fylket slås opp når siden leses, så et
  startsted som får stedsnivåene senere, telles med uten ny opptelling.
- `GET /api/ext/wings?more=1` legger klubbene (de 15 største, med turer per år), årene og fylkene, landsdelene og
  landene (de 15 største av hver) til hver modell. Samme innsyn som Klubb › Vinger: eieren og rettigheten
  `clubflights`, aldri `/api/v1` eller `/api/mcp`.

## Konsekvenser
- Årsvalget gjelder klubbene. Fylke, landsdel og land er talt for alle år, fordi turene per startsted ikke er delt på år
  (det ville gjort summene per pilot mange ganger større).
- Hver modell har med de 15 største klubbene og fylkene, så små grupper kan mangle for de mest utbredte vingene.
- Piloter per produsent er talt per modell: en pilot med to modeller fra samme produsent telles to ganger.

## Alternativer som ble vurdert
- Fylke og land per tur i summene: forkastet, fordi et startsted kan få fylket senere, og da måtte alle pilotene
  telles opp på nytt.
- Egen tabell med summer per klubb og modell: ikke nødvendig ennå, fordi summene per pilot alt har tallene og siden
  bare legger dem sammen.
