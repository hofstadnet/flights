# flights

Flyloggen på [flights.hofstad.net](https://flights.hofstad.net): loggbok for paragliding og speedflying med
import av IGC, KML, GPX og ZIP, analyse, XC-poeng, 3D, barogram, statistikk, utstyr, kommende konkurranser og klubbenes turer fra
en annen flylogg. Siden heter «Flylogg» og er bare for eieren og pilotene eieren har gitt tilgang. Forsiden er åpen
for alle, og personvernet står på den [personvernsiden til appen](https://app.hofstad.net/personvern/#flylogg).

## Oppsett

| Del | Hva |
|---|---|
| `public/` | Siden: HTML, CSS og JavaScript, skrevet slik det kjøres. Bygget kopierer bibliotekene til `public/vendor/` og lager `dist/`, som publiseres ([beslutning 0012](docs/decisions/0012-innholdets-sum-i-adressen.md)). |
| `src/` | Workeren: API under `/api/`, innlogging med Cloudflare Access, D1 og R2. |
| `infra/` | Cloudflare som kode (OpenTofu): D1, R2, Google-innlogging og Access. |
| `scripts/` | Kopiering av biblioteker, CSP-sjekk og gjenoppretting fra sikkerhetskopien (`restore.mjs`). |
| `tests/unit/` | Enhetstester for innloggingen og loggreglene. |
| `docs/` | [Arkitektur](docs/architecture.md), [funksjoner](docs/funksjoner.md), [kildene](docs/kilder.md), [drift](docs/drift.md), [under en sti](docs/grunnsti.md) og [beslutningsnotater](docs/decisions/README.md). |

## Kommandoer

| Kommando | Hva |
|---|---|
| `npm ci` | Installerer avhengighetene |
| `npm run dev` | Starter lokalt fra `public/` på http://localhost:4341/ med testbrukere (krever `DEV_LOGIN=1` i `.dev.vars`) |
| `npm run build` | Kopierer bibliotekene og skriftene til `public/vendor/`, og lager `dist/` med summen av innholdet i adressene |
| `npm run check` | CSP-sjekken (ingen innebygd kode eller ressurser fra andre opprinnelser), numrene på beslutningsnotatene og utløpet av `security.txt` |
| `npm run test:unit` | Enhetstestene |
| `npm run test:load` | Lasttesten for utregningene i klubbdatabasen (tests/load/) |
| `npm run test:e2e` | Nettlesertestene (Playwright) mot en egen lokal Worker på port 4350, med oppdiktede piloter og spor i [tests/e2e/](tests/e2e/). Kjører i CI på main og på pull requests som endrer siden, Workeren, testene eller bygget, i to deler samtidig (`--project=3d` og `--project=resten`) |

`.dev.vars` lokalt (ligger aldri i git):

```
TOKEN_KEY=<32 tilfeldige byte i base64url>
DEV_LOGIN=1
```

For å prøve Flylogg som en ekte bruker med nivå fra Konto (alle tjenestene lokalt, uten testbrukerne): ta bort
`DEV_LOGIN` og sett `DEV_USER=<adresse på example.invalid>` og `OWNER_EMAIL`. Uten JWT på localhost går `DEV_USER` da
gjennom eieren eller Konto som en vanlig innlogging (`accessUser` i `src/access.js`), som i Været og Status.

## Publisering

- **Workeren:** jobben `deploy` i [ci.yml](.github/workflows/ci.yml) publiserer etter merge til `main`, i miljøet
  `production`, når bygget, enhetstestene og et utvalg nettlesertester har bestått. Hele settet kjøres rett etter, og
  Workeren settes tilbake hvis det feiler. Endringer i database, innlogging, tilganger og sletting får hele settet før
  publisering ([beslutning 0015](docs/decisions/0015-publisering-etter-testene.md),
  [0047](docs/decisions/0047-rask-publisering.md), [docs/drift.md](docs/drift.md#rask-publisering)).
- **Cloudflare-ressursene:** [infra.yml](.github/workflows/infra.yml) med plan, godkjenning og apply. Se
  [infra/README.md](infra/README.md), også for nøklene som lages én gang.

## Sikkerhet

- Cloudflare Access foran innloggingen og API-et (`/api/`), bare innlogging med Google, og Workeren sjekker JWT-en på
  hver forespørsel ([0002](docs/decisions/0002-cloudflare-access.md)). Forsiden, personvernsiden og de statiske
  filene er åpne og har ingen brukerdata ([0006](docs/decisions/0006-apen-forside-og-personvern.md)).
- Streng CSP med Trusted Types, og alle biblioteker fra egen opprinnelse
  ([0003](docs/decisions/0003-streng-csp-og-egne-biblioteker.md)).
- Data om klubbpiloter bare for brukeren som har hentet dem ([0004](docs/decisions/0004-data-om-klubbpiloter.md)), og eierens
  for dem som har `clubflights` i Konto, bare lesing ([0041](docs/decisions/0041-klubbturene-for-vip.md)).
- Ingen åpen registrering: bare eieren og de som har Flylogg i den felles kontoen
  ([hofstadnet/account](https://github.com/hofstadnet/account), binding `ACCOUNT`, `src/konto.js`) slipper inn. Konto
  vises under `/konto/`, og nivåmerket ved navnet i sidemenyen kommer derfra (`konto/shell/chip.js`, delt med Været og
  Status, utenom summene i `dist/`). Et ja huskes høyst 60 s, og svarer ikke Konto, slipper bare eieren inn. De andre får 503 med
  `konto: true`, og siden sier «Får ikke sjekket tilgangen hos Konto akkurat nå» med Prøv igjen, i stedet for å se
  utlogget ut. `/konto/` gir da en enkel side om at Konto ikke svarer. Tilgang og
  nye tokener gis bare i Konto (Konto › Admin og Konto › Tokener). De gamle listene (`ALLOWED_USERS`, tilgangene i
  appen) er fjernet ([0037](docs/decisions/0037-konto-avgjor-tilgangen.md)).
- Administrasjonen (klubben, registeret, stedene, konkurransene, brukerne) brukes bare på flights.hofstad.net. Fra den
  samlede siden app.hofstad.net (`X-HN-App`) gir den 403 (`src/appguard.js`, [docs/grunnsti.md](docs/grunnsti.md)).
- Logger uten IP, nettleserinfo og innhold fra forespørselen. Se [SECURITY.md](SECURITY.md).

## Lisens

Koden er lisensiert under MIT, se [LICENSE](LICENSE). Det gjelder siden, Workeren, infrastrukturkoden, skriptene, testene,
arbeidsflytene og dokumentasjonen.

Dette er ikke omfattet av MIT-lisensen:

- Navnet Flylogg og ikonene i `public/icons/`. Alle rettigheter er forbeholdt.

Bibliotekene og skriftene hentes fra npm ved bygg og har sine egne lisenser.
