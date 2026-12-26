# 0011: Sikkerhetskopi i egen bøtte

- **Status:** Vedtatt. Endret desember 2026: klubbdataene er med, kopiene av databasen er låst, og en kryptert kopi
  ligger utenfor Cloudflare.

## Bakgrunn
Turene, innstillingene og sporfilene til brukerne kan ikke hentes på nytt noe sted. D1 kan stilles tilbake noen uker
(Time Travel), men R2 har ingen historikk: et slettet eller overskrevet spor er borte.

Først ble klubbdataene (turer og spor hentet inn fra andre flylogger) holdt utenfor, fordi de «kan hentes på nytt».
Det holder ikke lenger. Kilden har ikke noe API, hentingen går gjennom eierens nettleser og har tatt uker, og i desember
2026 var det rundt 760 000 turer og 74 000 spor. Å hente alt igjen er i praksis ikke mulig, og det er nå det mest
verdifulle datasettet på siden (gjennomgangen i desember 2026, funn R1 og DevSecOps nr. 7).

## Beslutning
Workeren kopierer hver sjette time til en egen R2-bøtte, `flights-backup` (`src/backup.js`):

- **Brukertabellene** (brukere, tilganger, klubber, innstillinger, turer, forespørsler om klubb): én fil per dag, med
  skjemaet, i `db/`.
- **Klubbdataene** (`ext_*` og startstedene i `fl_sites` og `fl_nocoord`, og forslagene i `fl_suggestions`): én full kopi per uke i `ext/<dag>/`, med
  hver tabell i deler på 25 000 rader som NDJSON i gzip. Kopien fordeles på flere kjøringer, og `manifest.json` skrives
  når den er hel. Summer som regnes ut på nytt (`ext_pilot_sites`), er ikke med.
- **Filene**: sporfilene og bildene til brukerne (`t/`, `img/`) og klubbsporene (`x/`). Workeren går gjennom kilden og
  kopien i takt, 1000 nøkler om gangen, og fortsetter der den slapp. Brukernes egne filer går først. En fil som er
  slettet på siden, slettes fra kopien etter 30 dager.
- **Lås og opprydding i R2** (`infra/main.tf`): `db/` og `ext/` er låst i 30 dager, så verken en feil i koden eller et
  lekket token kan slette dem. R2 sletter dagsfilene etter 31 dager og ukekopiene etter 35. Workeren rydder det samme,
  i tilfelle regelen mangler, men lar den siste hele kopien stå.
- **Grenser per kjøring**: høyst 3000 kall mot R2 for filene og 400 000 rader av klubbdataene, så hele cron-kjøringen
  holder seg godt under 10 000 kall. Resten tas neste gang. Bare den enkelte spørringen prøves på nytt når D1 er
  opptatt, ikke hele kopien.
- **Feil**: dagskopien, filene og klubbdataene feiler hver for seg, så en feil i én del ikke stopper de andre. Jobben
  vises som feilet på Status når en del stopper, og når det ikke finnes noen hel kopi av klubbdataene fra de siste to
  ukene.

Koblinger til andre tjenester, API-nøkler, økter, målinger og revisjonsloggen er ikke med. Konkurransene kan hentes på
nytt og er heller ikke med.

## Konsekvenser
- Data som slettes på siden, ligger i kopien i høyst fem uker. Det står på personvernsiden. Det gjelder også turer fra
  klubbpiloter som er sperret eller fjernet.
- Kopien av klubbdataene tar anslagsvis 50 MB per uke komprimert, og sporene like mye som i `flights-tracks` (7,6 GB i
  desember 2026). Lagringen koster noen få kroner i måneden utover det som er gratis i R2.
- Den første kopien av klubbsporene tar rundt to uker med grensen over. Nye spor kommer med ved neste gjennomgang.
- Kopien av en tabell er ikke et øyeblikksbilde: den tas over noen timer. Hver rad som fantes hele tiden, er med, og en
  rad som endres underveis, kan komme med to ganger. Gjenopprettingen (`INSERT OR REPLACE`) tar den siste.
- Filene er ikke låst, fordi kopien speiler kilden og et endret spor må kunne skrives på nytt. En feil i Workeren kan
  derfor slette kopier av filer. Merkene i `gone/` gjør at det tar 30 dager, og Status viser hvor mange som er merket.
- Stopper kopieringen i mer enn fem uker, sletter R2 også de siste kopiene av databasen. Dataene finnes da fortsatt i
  D1, og Status har vist feilen hele tiden. Det er valgt for at det som slettes på siden, ikke skal bli liggende.
- Kopien ligger på samme Cloudflare-konto. Den hjelper mot feil i koden og feilslettinger, ikke mot tap av kontoen. Derfor
  kopieres den hver natt, kryptert, til en bøtte hos en annen leverandør (desember 2026, hofstadnet/operations
  beslutning 0003 og `docs/offsite.md`). Der ligger det som slettes på siden, i høyst ti uker.
- Gjenoppretting er beskrevet i `docs/funksjoner.md`. `scripts/restore.mjs` lager SQL av alle tre slags kopier.
- Jobben trenger Workers Paid (CPU-tid til gzip og mange kall per kjøring). Formatene er vanlige filer (JSON og NDJSON
  i gzip, filene byte for byte), så jobben kan flyttes, for eksempel til en planlagt GitHub Action med R2-nøkler, hvis
  siden går tilbake til gratisplanen.

## Alternativer som ble vurdert
- **Kopi i samme bøtte:** enklere, men rammes av de samme feilene.
- **`wrangler d1 export` hele databasen:** én fil med alt, men må kjøres utenfor Workeren med et token som kan lese hele
  databasen, og låser D1 mens den går.
- **Full dump av klubbdataene hver dag:** leser 760 000 rader hver dag i en database som allerede er presset. En gang i
  uken er nok for data som vokser jevnt og ikke endres mye.
- **Lås også på filene:** ville hindret at kopien følger kilden når et spor endres eller en pilot fjernes.
- **Kopi hos en annen leverandør:** tåler tap av kontoen, men krever nye nøkler og enda et sted med persondata. Valgt i
  tillegg i desember 2026, kryptert og utenfor Workeren (hofstadnet/operations beslutning 0003).
