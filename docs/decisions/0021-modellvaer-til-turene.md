# 0021: Modellvær til turene fra et værarkiv, per rute og dag

- **Status:** Vedtatt

## Bakgrunn
Målet er mest mulig data om turer som er fløyet. Været lagres ikke i dag: «Hent modellvarsel» på tursiden viser en
tabell, men legger ingenting på turen, og «Vind» er fritekst (gjennomgangen i desember 2026, funn D5 og R3, oppgave 16).
Uten vær kan ingen svare på «når går det på dette startstedet?», som er det klubben helst vil lære av turene. Over
760 000 klubbturer og de egne turene har dato og startsted, men ikke vær.

## Beslutning
1. **Kilden er et åpent arkiv med en global reanalyse** (0,1° der den finnes, ellers 0,25°). Samme modell for alle år fra 1940, så turer fra 2008 og 2026 kan sammenlignes. Varslene med høyere
   oppløsning og trykkflater finnes bare fra 2022 og brukes fortsatt bare til visningen «Hent modellvarsel».
2. **Lagres per rute på 0,1° og dag** i hoveddatabasen (`wx_days`), ikke per tur. Egne turer og klubbturer fra samme
   rute og dag deler raden, og tallene for en tur leses av timen den startet. Raden har timene 6 til 21 (lokal tid) for
   ti variabler: vind i 10 og 100 m med retning, vindkast, temperatur, duggpunkt (skybasen anslås fra dem), lavt
   skydekke, solinnstråling og nedbør. Ti variabler og høyst 14 dager per kall gjør at hvert kall teller som ett.
3. **Workeren henter, i en fast jobb hver time** (`src/weather.js`): nye turer legges i køen `wx_need` etter rowid, og
   høyst 150 kall gjøres per kjøring (3600 i døgnet, under den gratis kvoten på 10 000). Bare ruta og datoen sendes,
   aldri hvem som fløy. Åpner noen en tur som mangler vær, settes dagen først i køen.
4. **Vinden piloten oppgir** blir tall: retning (grader den blåser fra) og styrke i m/s på turen (`windFrom`,
   `windMs`), med friteksten som merknad.

## Konsekvenser
- Alle turer med posisjon får vær uten at noen må gjøre noe, også de gamle. Startposisjonen er startstedet i registeret
  for klubbturer (ellers første punkt i sporet), og avgangen i sporet for egne turer.
- Arkivet er omtrent fem dager etter, så en ny tur får vær etter en knapp uke.
- Den gratis tjenesten er for ikke-kommersiell bruk, som Flylogg er. Blir det kommersielt, trengs en betalt nøkkel.
- Med 0,1° eller 0,25° er været for ruta, ikke for toppen der man starter. Vind i lia og termikk
  ser ikke modellen, men retning og styrke i stor skala er gode nok til å sortere turer.
- Størrelsen er rundt 600 byte per rute og dag. 150 000 ruter og dager blir rundt 90 MB, godt under grensen på 500 MB
  når de gamle klubbtabellene er slettet fra hoveddatabasen. Været kan hentes på nytt og er ikke med i sikkerhetskopien.
- På gratisplanen hos Cloudflare (50 kall per kjøring) må `calls` i jobben ned til rundt 40. Første gjennomgang tar
  da lenger tid, men ingenting annet endres.

## Alternativer som ble vurdert
- **Hente i nettleseren når turen åpnes** (som «Hent modellvarsel»): gir vær bare på turer noen ser på, og aldri på
  klubbturene.
- **Lagre et sammendrag på hver tur:** enklere å lese, men 760 000 rader i stedet for én per rute og dag, og egne
  turer måtte skrives om av serveren samtidig med nettleseren.
- **Nasjonale målinger eller det nasjonale modellarkivet:** bedre oppløsning i Norge, men modellarkivet finnes bare fra 2016, og turer utenfor
  Norden ville fått en annen modell.
- **Varslene fra 2022 med trykkflater (850 hPa, grenselag, CAPE):** bedre for termikk, men ikke for årene før, og de
  ville gjort tall fra ulike år vanskelige å sammenligne. Kan legges til som egne felt senere.

## Endret 24.12.2026 (kveld)
- API-et svarer bare for en rute og dag der brukeren kan se en tur, og setter bare slike dager i køen.
- Den faste jobben går også gjennom alle turene på nytt, tidligst en gang i døgnet, så turer som får posisjon, dato
  eller analyse av sporet senere, får vær. Avgangen i analysen av klubbsporet går foran startstedet i registeret, og
  egne turer uten spor bruker startstedet hos kilden.
