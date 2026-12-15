# flights

Flyloggen på [flights.hofstad.net](https://flights.hofstad.net): loggbok for paragliding og speedflying med
import av IGC, KML, GPX og ZIP, analyse, XC-poeng, 3D, barogram, statistikk, utstyr, kommende konkurranser og klubbenes turer fra
flightlog.org. Siden heter «Flylogg» og er bare for eieren og pilotene eieren har gitt tilgang. Forsiden og
[personvernsiden](https://flights.hofstad.net/personvern) er åpne for alle.

## Oppsett

| Del | Hva |
|---|---|
| `public/` | Siden: HTML, CSS og JavaScript uten byggesteg. Bibliotekene kopieres til `public/vendor/` ved bygging. |
| `src/` | Workeren: API under `/api/`, innlogging med Cloudflare Access, D1 og R2. |
| `infra/` | Cloudflare som kode (OpenTofu): D1, R2, Google-innlogging og Access. |
| `scripts/` | Kopiering av biblioteker, CSP-sjekk og oppdatering av tilgangslisten (`users.mjs`). |
| `tests/unit/` | Enhetstester for innloggingen og loggreglene. |
| `docs/` | [Funksjoner](docs/funksjoner.md) og [beslutningsnotater](docs/decisions/README.md). |

## Kommandoer

| Kommando | Hva |
|---|---|
| `npm ci` | Installerer avhengighetene |
| `npm run dev` | Bygger og starter lokalt på http://localhost:4341/ med testbrukere (krever `DEV_LOGIN=1` i `.dev.vars`) |
| `npm run build` | Kopierer bibliotekene og skriftene til `public/vendor/` |
| `npm run check` | CSP-sjekken: ingen innebygd kode eller ressurser fra andre opprinnelser |
| `npm run test:unit` | Enhetstestene |
| `npm run test:e2e` | Nettlesertestene (Playwright) mot en egen lokal Worker på port 4350, med oppdiktede piloter og spor i [tests/e2e/](tests/e2e/). Kjører i CI på main, ikke på pull requests |

`.dev.vars` lokalt (ligger aldri i git):

```
TOKEN_KEY=<32 tilfeldige byte i base64url>
DEV_LOGIN=1
```

## Publisering

- **Workeren:** [deploy.yml](.github/workflows/deploy.yml) publiserer etter merge til `main`, i miljøet `production`.
- **Cloudflare-ressursene:** [infra.yml](.github/workflows/infra.yml) med plan, godkjenning og apply. Se
  [infra/README.md](infra/README.md), også for nøklene som lages én gang.

## Sikkerhet

- Cloudflare Access foran innloggingen og API-et (`/api/`), bare innlogging med Google, og Workeren sjekker JWT-en på
  hver forespørsel ([0002](docs/decisions/0002-cloudflare-access.md)). Forsiden, personvernsiden og de statiske
  filene er åpne og har ingen brukerdata ([0006](docs/decisions/0006-apen-forside-og-personvern.md)).
- Streng CSP med Trusted Types, og alle biblioteker fra egen opprinnelse
  ([0003](docs/decisions/0003-streng-csp-og-egne-biblioteker.md)).
- Data om klubbpiloter bare for brukeren som har hentet dem ([0004](docs/decisions/0004-data-om-klubbpiloter.md)).
- Ingen åpen registrering: bare eieren og adressene eieren har gitt tilgang i appen (eller i secreten `ALLOWED_USERS`)
  slipper inn ([0005](docs/decisions/0005-flere-brukere-med-tilgangsliste.md), [0008](docs/decisions/0008-tilgang-gis-i-appen.md)).
- Logger uten IP, nettleserinfo og innhold fra forespørselen. Se [SECURITY.md](SECURITY.md).
