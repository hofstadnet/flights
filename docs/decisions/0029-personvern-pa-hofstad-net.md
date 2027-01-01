# 0029: Personvernet står på den felles personvernsiden på hofstad.net

- **Status:** Vedtatt. Erstatter personvernsiden i [0006](0006-apen-forside-og-personvern.md). Forsiden er fortsatt
  åpen. Endret 1.1.2027: siden er flyttet fra hofstad.net til appen, https://app.hofstad.net/personvern/ (beslutning
  0005 i hofstadnet/app), og teksten står i `src/personvern-tekst.js` der. hofstad.net har bare bloggen.

## Bakgrunn
Flylogg, Været, Status og hofstad.net deler domene, innlogging (Cloudflare Access og hintet fra
[0028](0028-felles-innlogging-pa-tvers.md)) og drift. Flylogg hadde sin egen personvernside, mens Været og Status
ikke hadde noen. Det felles sto bare her, og de som bruker flere av sidene, måtte lese flere steder.

## Beslutning
- Personvernet for Flylogg står i avsnittet Flylogg på den felles personvernsiden på hofstad.net
  (https://hofstad.net/personvern/#flylogg), med et felles avsnitt for innloggingen, informasjonskapselen og
  underleverandørene. Teksten ligger i hofstadnet-web (beslutning 0013 der).
- `public/personvern.html` er fjernet. `/personvern` og `/personvern.html` sendes videre dit med 301
  (`public/_redirects`), fordi adressen er registrert hos innloggingen og står i User-Agent for konkurransene.
- Forsiden, sidemenyen og Innstillinger › Konto lenker rett dit.

## Konsekvenser
- Endres det som lagres, eller tjenestene siden bruker, trengs en pull request i hofstadnet-web samtidig, på norsk og
  engelsk. AGENTS.md sier det.
- Siden har ingen egen personvernside å holde i samme design, og ingen test av den. Testene sjekker lenkene og
  videresendingen.

## Alternativer som ble vurdert
**Beholde siden her og lenke fra den felles siden:** to steder å lese og vedlikeholde, og det felles måtte stått flere
steder.
