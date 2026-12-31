# 0019: Flylogg som app på telefonen, med «del til» gjennom en service worker

- **Status:** Vedtatt

## Bakgrunn
Klubbmedlemmene flyr med XCTrack, Flyskyhy, SeeYou Navigator og lignende på telefonen. For å få en tur inn i Flylogg
måtte de finne IGC-fila i filsystemet og laste den opp i nettleseren. Andre flylogger tar imot turen rett fra flyappen
etter landing. Gjennomgangen i desember 2026 (UX, funn I1) pekte på dette som det som gir flest nye turer fra mobil.

En nettside kan stå i delingsmenyen på Android når den er installert som app (Web App Manifest med `share_target`).
Filene som deles, kommer som en POST med skjemadata, og den kan bare tas imot av en service worker i nettleseren. Siden
hadde `worker-src 'none'` i CSP.

## Beslutning
- `public/manifest.webmanifest` gjør Flylogg installerbar (navn, ikoner, `display: standalone`) og har en
  `share_target` som tar imot `.igc`, `.gpx`, `.kml` og `.zip`. Også de generelle typene `application/octet-stream` og
  `text/plain` står der, fordi flyappene ofte deler IGC-filer med dem.
- `public/sw.js` er én fast fil med én oppgave: ta imot POST `/del`, legge filene i IndexedDB i nettleseren og sende
  videre til `#/logg/delt`. Der henter Logg tur filene ut, sletter dem og sender dem gjennom den vanlige importen og
  gjennomgangen. Filer uten filendelse kjennes igjen på innholdet (`Parsers.sniff`). Ingenting lagres på serveren før
  brukeren trykker Lagre, som ved vanlig opplasting.
- Service workeren mellomlagrer ingen sider, henter ingenting fra nettet, laster ingen annen kode og sender ingen
  varsler. (Endret med beslutning 0045: den lagrer nå siden for bruk uten nett, men aldri API-et.) `scripts/check-csp.mjs` stopper bygget hvis den gjør det. Der nettleseren støtter det, går alle andre
  forespørsler utenom den (`addRoutes`).
- CSP får `worker-src 'self'`. Trusted Types-policyen godtar bare adressen `/sw.js` som worker, i tillegg til
  3D-filene.
- Grenser: høyst 500 filer og 300 MB per deling. Filer som ikke er hentet, kastes etter et døgn (ved neste besøk), ved
  utlogging og når en annen bruker logger inn i samme nettleser.
- En deling fra en annen app har ingen side bak seg. Et skjema på en annen nettside som poster til `/del`, har den siden
  som referrer, og avvises uten at noe lagres. En side som skjuler referrer, slipper gjennom, så Logg tur sier at filene
  er delt fra en annen app og ber brukeren se over turene. Ingenting lagres uten at brukeren trykker Lagre.
- Kommer en POST `/del` til Workeren (service workeren er ikke installert ennå), leses ikke innholdet. Siden sier at
  delingen ikke kom fram, og hva brukeren kan gjøre.
- Logg tur foreslår å legge Flylogg på hjemskjermen på telefon og nettbrett, med knapp der Chrome tilbyr det.

## Konsekvenser
- På Android kan en tur deles rett fra flyappen til Flylogg. iPhone og iPad støtter ikke `share_target` (desember
  2026). Der kan Flylogg legges på hjemskjermen, men filer må fortsatt lastes opp fra Filer.
- Delingen virker uten innlogging i øyeblikket: filene ligger i nettleseren til brukeren har logget inn og åpner Logg tur.
- En service worker blir værende i nettleseren til den erstattes. En feil i `sw.js` rettes ved å publisere en ny
  versjon; nettleseren ser etter en ny ved hvert besøk (`Cache-Control: no-cache`). Trengs den bort, kan `sw.js`
  byttes med en som avregistrerer seg selv.
- Testene i nettleseren kjører med service workere av (`playwright.config.mjs`), unntatt `tests/e2e/del-til.spec.mjs`.
- Push-varsler, frakoblet bruk og bakgrunnsopplasting er ikke med. De krever en ny vurdering og et nytt notat.

## Alternativer som ble vurdert
- **Egen app i butikkene:** mer arbeid og kostnad, og to kodebaser. Forkastet.
- **Bare installerbar side uten service worker:** gir ikonet på hjemskjermen, men ikke «del til», som var målet.
- **Service worker som også mellomlagrer siden for frakoblet bruk:** gir mer å vedlikeholde og en risiko for at gamle
  versjoner blir liggende. Utsatt til det trengs.
- **Ta imot delingen i Workeren og lagre filene på serveren:** krever innlogging i forespørselen og lagrer filer
  brukeren ikke har sett over. Forkastet.
