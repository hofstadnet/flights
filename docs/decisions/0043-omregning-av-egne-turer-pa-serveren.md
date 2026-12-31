# 0043: Egne turer regnes om på serveren når analysen endres

- **Status:** Vedtatt. Endrer punktet om omregning i beslutning 0001 og 0014 for egne turer.

## Bakgrunn
Tallene på en egen tur (`stats`) regnes ut i nettleseren ved import, med en versjon (`STATS_VERSION`). Når analysen
ble endret, regnet nettleseren om alle turene med spor neste gang en side ble åpnet: den hentet hvert spor, analyserte
det og lagret turen, og viste «Regner om turene med ny analyse» til den var ferdig. Med 445 turer tok det lang tid, og
siden kunne ikke brukes imens. Det skjedde på hver enhet og i hver fane som åpnet siden først. Kristoffer ville at
analysen går i bakgrunnen på serveren. Klubbsporene analyseres alt på serveren (beslutning 0027).

## Beslutning
1. **En fast jobb, «ownstats», regner om egne turer** med eldre analyse hvert minutt (`src/ownstats.js`), høyst 30 turer
   eller 12 s om gangen, med den samme koden som nettleseren (`public/js/parsers.js`, `analysis.js`, `summary.js`).
2. **Nettleseren regner ikke om.** Sidene viser de gamle tallene til de nye er lagret. Nye turer får fortsatt tallene fra
   nettleseren ved import, sjekket av serveren som før (`src/trackcheck.js`).
3. **Ingen kø:** en markør i `app_kv` (`os:cursor`) gjør at den fortsetter der den slapp, og `os:done` gjør at den bare
   leser lista på nytt når versjonen endres, eller én gang i døgnet.
4. **Endringer fra piloten vinner:** turen lagres bare hvis den ikke er endret imens, og får ny versjon, så nettleserne
   henter den på nytt.

## Konsekvenser
- Én omregning per tur, ikke én per enhet. Ingen venting i nettleseren.
- Jobben bruker bare hoveddatabasen og R2, ikke klubbdatabasen, og går derfor også mens bremsen for klubbdatabasen er
  på (`src/brake.js`). Den står over mens en migrering i hoveddatabasen venter.
- Et spor med ett punkt i sekundet i tre timer tar under 0,1 s å analysere lokalt. 445 turer er om lag et kvarter med
  30 i minuttet, og noen sekunder CPU per minutt, godt innenfor Workers Paid.
- Rett etter en ny versjon kan tallene på noen turer være fra den gamle analysen i inntil et kvarter. Felt som er nye i
  versjonen (for eksempel `stats.score.kms`), mangler på dem så lenge.

## Alternativer som ble vurdert
- Regne om i nettleseren uten å stoppe siden (i bakgrunnen): fortsatt på hver enhet, og stopper når siden lukkes.
- Queues: mer oppsett, og cron holder for så få turer.
