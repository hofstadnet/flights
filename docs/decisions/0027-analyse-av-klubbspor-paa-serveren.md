# 0027: Analysen av klubbsporene går også på serveren

- **Status:** Vedtatt. Endrer punktet om analysen i beslutning 0014.

## Bakgrunn
Beslutning 0014 la analysen av klubbsporene (avgang, høyde, termikk, XC-poeng) i nettleseren, for at den ikke skulle
koste CPU på serveren. Den går bare når eieren har siden åpen. I desember 2026 var ingen av de 87 757 lagrede
klubbsporene analysert, og Kristoffer ville slippe å ha nettleseren åpen. Sammenligningen med været (beslutning 0023
og 0026) trenger termikktoppene fra sporene. Siden har nå Workers Paid.

## Beslutning
1. **En fast jobb, «trackstats», analyserer noen spor hvert minutt** (`src/trackstats.js`), i cron-kallet som går hvert
   minutt, når flyttingen og migreringene er ferdige. Ingen kø (Queues): cron holder, og jobben tåler avbrudd.
2. **Samme kode og versjon som i nettleseren:** Workeren importerer `public/js/parsers.js`, `analysis.js` og
   `extstats.js`, og leser KML med xmldom i stedet for `DOMParser` (`src/browserglobals.js`). Lagringen er den samme
   (`saveStats` i `src/extstats.js`), så det spiller ingen rolle hvem som regner ut en analyse.
3. **Rekkefølge:** først sporene fra Kråbøl, Sollifjellet og Bjerkvik, så alle andre fra den nyeste datoen og bakover.
   Markøren i `app_kv` gjør at den fortsetter der den slapp. Når alle er gått gjennom, tar den en ny runde én gang i
   døgnet for det som er kommet til.
4. **60 spor i minuttet**, etter en første time med 20 (`xs:last` i `app_kv`: antall, veggklokke og byte lest).
5. Analysen i nettleseren blir som før, som en raskere vei når siden står åpen. Klubbsiden viser bare framdriften.

## Konsekvenser
- Målt i drift 25. desember: 20 spor per kjøring brukte om lag 1,1 s CPU (55 ms per spor) og 6 s veggklokke, og leste
  om lag 36 kB per spor. Alle 87 757 er da om lag 80 minutter CPU, godt innenfor de 30 millioner CPU-millisekundene i
  måneden som Workers Paid har med.
- Ett R2-kall og én rad i `ext_track_stats` per spor: under 100 000 av hver, langt under det som er med i planen.
- Med 60 i minuttet tar det om lag ett døgn. Mens en tung migrering kjører, venter jobben.
- Jobben skriver noen få rader i minuttet til klubbdatabasen, ikke til hoveddatabasen eller værtjenesten.
