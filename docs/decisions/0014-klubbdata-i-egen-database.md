# 0014: Klubbdata i egen database, med egne kolonner og lagret analyse

- **Status:** Vedtatt. Gjennomføres i flere pull requests (se under). Analysen går også på serveren fra beslutning 0027.

## Bakgrunn
Klubbdataene (`ext_*`, `fl_sites`, `fl_nocoord`) og brukerdataene (innlogging, turer, innstillinger) ligger i samme
D1-database. I desember 2026 var databasen 428 MB, nesten bare klubbdata: 759 000 turer med 201 MB JSON, og 247 000 spor
som ennå ikke er hentet. D1 kjører én spørring om gangen per database. Tunge spørringer mot klubbturene (telling, avvik,
summer, indekser på `json_extract`) stenger derfor for innlogging og lagring, og i drift feilet om lag hver fjerde
lagring av innstillinger med 503 (gjennomgangen i desember 2026, funn D7 og D8).

Feltene det spørres mest etter (`startId`, `durationSec`, `distanceKm`, klasse, land) ligger i JSON, så hvert oppslag
må pakke ut JSON for hver rad, og nøkkelnavnene tar om lag 40 % av plassen. Klubbsporene analyseres heller aldri på
serveren: de 74 000 lagrede sporene gir ingen termikk, avgang, landing eller XC-poeng som kan søkes i.

Kontoen har Workers Paid for at hentingen ikke skal stoppe, men eieren vil kunne vurdere plattformen på nytt når alt er
hentet. Løsningen skal derfor ikke bindes unødig til betalt plan eller til Cloudflare.

## Beslutning
1. **Egen D1-database for klubbdataene** (`flights-ext`, binding `EXT_DB`), laget i `infra/`. Brukerdataene blir i
   `flights`. Hver database holder seg under 500 MB, grensen på gratisplanen, og kan kopieres og gjenopprettes for seg.
2. **Egne kolonner for feltene det spørres etter** i `ext_flights`: `start_id`, `country_id`, `duration_sec`,
   `distance_km`, `cls`, `starts`, `glider`, `takeoff`. Resten blir i `data`. Indeksene på `json_extract` fjernes.
   Kolonnene er vanlig SQL, så dataene kan flyttes til en annen database uten omskriving.
3. **Analysen av klubbsporene lagres med versjon** i en egen tabell `ext_track_stats` (tur, versjon, avgang, landing,
   maks høyde, høydevinning, termikk, XC-poeng og flytid fra sporet). Analysen kjøres i nettleseren, litt om gangen
   når bokmerket er ferdig eller når eieren starter den, med den samme koden som for egne turer
   (`analysis.js`, `parsers.js`). Som for egne turer gjøres den tunge utregningen i nettleseren (beslutning 0001). Når algoritmen endres, får den ny versjon, og eldre resultater regnes om på samme måte.
4. **Flyttingen gjøres i bakgrunnen**, i bolker fra den faste jobben, og leses fra den gamle tabellen til kopien er
   hel. Ingen nedetid, og ingen sletting før den nye er kontrollert.

`ext_track_stats` ble laget først, i dagens database, fordi analysen gir mest ny data. Tabellen flyttes med resten.

Rekkefølge: (a) ny database i `infra/` og skjema, (b) skriving til begge og flytting i bakgrunnen, (c) lesing fra den
nye og sletting av de gamle tabellene, (d) `ext_track_stats` og analysen i nettleseren.

**Endret 24.12.2026, punkt 4 og (b):** i stedet for å skrive til begge databasene mens kopien lages, stoppes endringer av
klubbdata mens den faste jobben «move» kopierer (hvert minutt, `src/extdb.js`). Lesing går som før. Å skrive til begge
krevde endringer i alle de rundt hundre oppslagene, og en kopi som ingen endrer, kan kontrolleres ved å telle radene.
Jobben venter 16 minutter før den kopierer, så faste jobber som var i gang, er ferdige. Selve kopien tar anslagsvis 10 til 20 minutter. Bokmerket og lagringer får 503 med en forklaring imens. Stemmer ikke antallet,
eller går det over to timer eller feiler fem ganger på rad, går alt tilbake til den gamle databasen, og jobben melder feil.
Kolonnene (punkt 2) og slettingen av de gamle tabellene kommer i egne endringer etter flyttingen.

Tillegg 25.12.2026: Kolonnene kom i beslutning 0020. De gamle tabellene i `flights` ble slettet av migreringen
`2026-12-25-slett-gamle-klubbtabeller` (`src/migrate.js`), etter at den første hele sikkerhetskopien av `flights-ext`
var kontrollert mot den (like mange rader i alle tabellene) og eieren hadde sagt ja. Etter dette finnes det ingen
gammel kopi å gå tilbake til: en feil i `flights-ext` rettes med time travel på den, eller fra sikkerhetskopien.
Skjemaet kan lage tomme tabeller med de samme navnene i `flights` igjen. De brukes ikke.

## Konsekvenser
- Innlogging og lagring av egne turer blir ikke lenger stoppet av tunge spørringer mot klubbdataene.
- Spørringene blir enklere og raskere, og databasen mindre.
- To databaser betyr to steder for skjema og sikkerhetskopi. `src/backup.js` må lese begge.
- Spørringer som kobler klubbdata og brukerdata (for eksempel «i lufta samtidig»), må gjøres i to steg i Workeren.
- Analysen i nettleseren koster ikke CPU på serveren, men går bare når eieren har siden åpen. Det tar tid før alle
  sporene er analysert første gang.

## Alternativer som ble vurdert
- **Beholde én database og bare legge til kolonner:** løser plassen, men ikke at klubbdataene stenger for innloggingen.
- **Analyse i Workeren med kø (Queues):** raskere og uavhengig av nettleseren, men binder løsningen til betalt plan og
  til Cloudflare. Kan vurderes på nytt, siden analysekoden blir den samme.
- **Durable Objects eller en annen database (Postgres):** mer å drifte, og ikke nødvendig ved dagens størrelse.
