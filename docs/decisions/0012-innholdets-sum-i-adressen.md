# 0012: Skript og stilark har summen av innholdet i adressen

- **Status:** Vedtatt

## Bakgrunn
Nettleseren spurte serveren om hvert skript og stilark ved hvert besøk, også når ingenting var endret. Det var 28
forespørsler før siden kunne vises, og merkes best på mobilnett.

## Beslutning
- `npm run build` lager `dist/` fra `public/` (`scripts/dist.mjs`), og det er `dist/` som publiseres. Skript og stilark ligger
  der også under `/v/<sum av innholdet>/`, og HTML-filene peker dit. De filene kan ligge i nettleseren i et år.
- HTML-filene og de vanlige adressene sjekkes mot serveren hver gang, som før. En ny versjon er derfor i bruk ved neste besøk.
- Finnes ikke en adresse under `/v/` lenger, svarer Workeren med filen slik den er nå (`src/files.js`). En 404 mellomlagres
  aldri.
- `npm run check` stopper bygget når en adresse ikke stemmer med innholdet.

## Konsekvenser
- Et gjentatt besøk uten endringer henter bare HTML-filen. Målt lokalt med 100 ms rundtur gikk tiden til siden vises, fra
  omtrent 0,9 til 0,4 sekunder.
- Koden skrives fortsatt i `public/` og er lik i produksjon, uten pakking. Lokalt bruker `npm run dev` `public/` direkte.
- Lista over 3D-filer i `public/js/security.js` skrives om av bygget. Endres formen på den, stopper bygget.

## Alternativer som ble vurdert
- **Summen etter spørsmålstegn (`app.js?v=…`):** Serveren ser ikke på den, så midt i en publisering kunne gammelt innhold blitt
  liggende i et år under ny adresse.
- **Service worker:** Mer å vedlikeholde, og en feil i den kan gi en gammel side lenge. CSP har `worker-src 'none'`.
- **Pakking til én fil:** Ny avhengighet, og én endret linje ville gitt hele koden på nytt.
