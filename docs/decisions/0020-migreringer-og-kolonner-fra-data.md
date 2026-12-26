# 0020: Versjonerte migreringer, og feltene i klubbturene som kolonner regnet ut fra data

- **Status:** Vedtatt

## Bakgrunn
Spørringene mot klubbturene (`ext_flights`, over 750 000 rader) leste startsted, tid, distanse, klasse og antall starter
med `json_extract` på `data`, over 40 steder. Det er vanskelig å lese, og en indeks må ha nøyaktig samme uttrykk som
spørringen for å bli brukt. Gjennomgangen i desember 2026 foreslo egne kolonner og versjonerte migreringer.

Skjemaet ble til nå laget av funksjoner som kjøres på nytt hver gang koden deres endres (sjekksummen i app_kv «schema»).
Det passer for tabeller og kolonner, som kan lages på nytt uten å gjøre noe. Det passer ikke for steg som skal kjøres én
gang, eller som er så tunge at ingen forespørsel bør vente på dem, som en ny indeks på alle klubbturene.

## Beslutning
- **Kolonner regnet ut fra data:** `ext_flights` får kolonnene `start_id`, `country_id`, `takeoff`, `cls`, `sec`, `km`
  og `starts` som `GENERATED ALWAYS AS (…) VIRTUAL` (`FLIGHT_COLUMNS` i `src/ext.js`). De lagres ikke, men regnes ut når
  de leses, og kan ha indekser. `data` er fortsatt originalen fra kilden, og ingen rader skrives om.
- **Versjonerte migreringer** i `src/migrate.js`: én liste for hver database (`MAIN` og `EXT`), kjørt i rekkefølge og
  notert i tabellen `migrations`. Tunge steg (`heavy`) kjøres bare av den faste jobben «migrate», som går hvert minutt
  når noe gjenstår, og hver time. Lette steg kjøres sammen med skjemaet.
- Skjemaet beholdes for tabeller og kolonner. Nye kolonner legges til der, med `addColumn`, som før.
- Sikkerhetskopien og flyttingen tar ikke med kolonnene som regnes ut (`generated` i `src/db.js`). Databasen regner dem ut
  på nytt etter en gjenoppretting.

## Konsekvenser
- Spørringene bruker kolonnene (`f.start_id`, `f.sec`), og indeksene på dem brukes uten å gjenta uttrykket.
- Det første steget lager `ext_flights_site (owner, start_id, date)` og sletter den gamle indeksen på uttrykket. Til det
  er kjørt, er oppslag på startsted tregere. Den faste jobben tar det innen et minutt etter publiseringen.
- Et steg som er kjørt i drift, endres aldri. Retting gjøres med et nytt steg. Alle steg må tåle å kjøres på nytt.
- Feltene som ikke er kolonner (ikon, dato fra kilden, første punkt), leses fortsatt fra `data`.
- En kolonne som skal lagres (STORED) eller fylles ut fra noe annet enn `data`, må fylles av et tungt steg og holdes
  oppdatert ved hver skriving. Det er ikke gjort her.

## Alternativer som ble vurdert
- **Vanlige kolonner som fylles ved lagring:** raskere å lese, men alle 750 000 radene måtte skrives om, og kolonnene
  kunne komme ut av takt med `data`. Forkastet så lenge lesingen er rask nok med indekser.
- **Migreringsverktøyet i wrangler (`d1 migrations`):** krever at migreringene kjøres fra arbeidsflyten med et token som
  kan skrive i databasen, og passer dårlig med to databaser og flyttingen. Forkastet.
- **Bare skjemaet med sjekksum, som før:** tunge indekser ville blitt laget i første forespørsel etter publisering.
