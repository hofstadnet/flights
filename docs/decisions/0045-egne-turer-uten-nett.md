# 0045: Egne turer kan leses uten nett

- **Status:** Vedtatt

## Bakgrunn
Flylogg brukes mye på telefonen ute, der dekningen er dårlig: på startstedet, i bilen og på fjellet. Uten nett åpnet
siden ikke i det hele tatt. Gjennomgangen i desember 2026 (forslaget om begrenset frakoblet visning) foreslo at egne
turer, favorittsteder og noe læringsinnhold skal kunne leses uten nett, at tidspunktet for siste henting alltid vises,
og at det private slettes ved utlogging.

Nettleseren hadde allerede en kopi av turlista i mellomlageret `flylogg-turer`, men den ble bare brukt når serveren
svarte at den var lik. Service workeren (beslutning 0019) tok bare imot «del til».

## Beslutning
- **Siden åpner uten nett.** `public/sw.js` lagrer siden og filene den laster når de hentes, i mellomlageret
  `flylogg-skall-v1`. Nettet spørres alltid først (6 sekunder), så en ny versjon brukes straks. Filene under `v/<sum>/`
  endres aldri og hentes bare én gang. Høyst 400 filer, de eldste kastes. API-et (`api/`), innloggingen (`/cdn-cgi/`)
  og adresser med spørrestreng går aldri gjennom mellomlageret. `scripts/check-csp.mjs` stopper en service worker som
  laster annen kode, sender varsler eller ikke slipper API-et rett til nettet.
- **Egne turer uten nett, bare til lesing.** Svarer ikke `/api/me` fordi nettet er borte (ikke et svar fra serveren),
  viser `js/store.js` turlista og innstillingene fra sist, for den som sist var innlogget i nettleseren, og høyst 30
  dager gamle. Hvem som var innlogget, lagres som `/meg` i samme mellomlager som turlista: id, navn, klubb og nivå, ikke
  e-post. Kopien skrives på nytt etter hver lagring, med versjonen den ble hentet med, så serveren sender det nye når
  nettet er tilbake.
- **Det står alltid hvor gammelt det er.** En stripe øverst sier «Uten nett. Viser turene dine slik de var <dato> kl.
  <tid>», og at spor, kart, klubben og lagring trenger nett. Når nettet er tilbake, kan siden lastes på nytt med ett
  trykk. Den lastes ikke på nytt av seg selv, så et halvferdig skjema ikke forsvinner.
- **Ingenting lagres uten nett.** Alt som ville endret noe på serveren, gir feilen «Uten nett» i stedet for å legges i
  kø. En kø ville kunne skrive over endringer gjort på en annen enhet i mellomtiden.
- **Utlogging sletter det.** `flylogg-turer` er meldt til den felles utloggingen (`hn.lokalt.flylogg`) som før, og
  slettes også når innloggingen er borte og når en annen bruker logger inn. Mellomlageret for siden har ingenting om
  brukeren og blir stående.

## Konsekvenser
- På telefonen kan piloten se loggboka, statistikken og egne turer uten dekning, også fra hjemskjermen.
- Spor (R2), kart, klubbdata og Været trenger fortsatt nett. Sidene som trenger dem, viser feilen de alltid har gjort.
- En delt PC der noen lukker nettleseren uten å logge ut, beholder turlista i opptil 30 dager. Det gjaldt kopien også
  før. Logg ut sletter den.
- Service workeren må nå holdes korrekt for hele siden. En feil i `sw.js` kan gi en gammel side til nettet svarer, men
  fordi nettet alltid spørres først, rettes det ved neste publisering.

## Alternativer som ble vurdert
- **Kø for endringer uten nett:** forkastet i første omgang. Turer logges sjelden uten nett, og en kø trenger egen
  håndtering av konflikter.
- **IndexedDB for turene:** forkastet. Kopien i mellomlageret fantes allerede og ryddes alt ved utlogging.
- **Lagre sporene til de siste turene:** venter. Sporfilene kan være store, og første versjon holdes liten.
