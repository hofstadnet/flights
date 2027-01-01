# Arkitektur

Hvordan flyloggen er satt sammen, og hvorfor. Hva siden gjør, står i [funksjoner.md](funksjoner.md), hva du gjør når noe
er galt i [drift.md](drift.md), og sikkerheten i [SECURITY.md](../SECURITY.md).

## Oversikt

| Område | Valg | Hvorfor |
|---|---|---|
| Side | HTML, CSS og JavaScript uten rammeverk, i `public/` | Skrives slik det kjøres. Bygget kopierer bare biblioteker og setter summen av innholdet i adressene ([0012](decisions/0012-innholdets-sum-i-adressen.md)). |
| Server | Én Cloudflare Worker for `/api/`, i `src/` | Ingen egen server å drifte ([0001](decisions/0001-egen-worker-pa-flights-hofstad-net.md)). |
| Innlogging | Cloudflare Access med Google | Ingen passord i flyloggen. Workeren sjekker likevel hver forespørsel selv ([0002](decisions/0002-cloudflare-access.md)). Felles med værsiden og statussiden ([0028](decisions/0028-felles-innlogging-pa-tvers.md)). |
| Data | To D1-databaser | Tunge spørringer mot klubbdataene stenger ikke for innlogging og egne turer ([0014](decisions/0014-klubbdata-i-egen-database.md)). |
| Filer | R2, private bøtter | Store filer hører ikke hjemme i databasen, og ingen av bøttene har offentlig adresse. |
| Analyse av spor | I nettleseren | Den tunge utregningen koster ikke CPU på serveren. Serveren setter grenser for tallene ([0018](decisions/0018-en-tur-en-gang-og-tall-med-grenser.md)). |
| Infrastruktur | OpenTofu i `infra/`, Workeren i `wrangler.jsonc` | Alt i Cloudflare er kode, med plan og godkjenning. |

## Dataflyt

```mermaid
flowchart LR
  user["Pilot / nettleser"]
  client["Skript og KI-verktøy<br/>med eget token"]
  subgraph cloudflare["Cloudflare"]
    static["Statiske filer<br/>dist/, åpne for alle"]
    access["Access<br/>innlogging med Google"]
    worker["Worker<br/>/api/"]
    db[("D1 flights<br/>brukere, egne turer, startsteder, vær")]
    ext[("D1 flights-ext<br/>klubbturer og analyse")]
    tracks[("R2 flights-tracks<br/>spor og bilder")]
    backup[("R2 flights-backup<br/>låst i 30 dager")]
  end
  user -->|"HTML, CSS, JS"| static
  user -->|"/api/"| access --> worker
  client -->|"/api/v1 og /api/mcp, bare lesing"| worker
  worker --> db & ext & tracks
  worker -->|"hver 6. time"| backup
```

Sidene og skriptene er åpne og har ingen brukerdata. Alt om turer og piloter kommer fra `/api/`, bak Access. Bare det åpne
API-et (`/api/v1` og `/api/mcp`) går utenom Access, og krever et personlig token i stedet. Unntaket er
`/api/v1/health`, som bare sier om de faste jobbene går.

```mermaid
flowchart LR
  browser["Nettleseren"]
  worker["Workeren"]
  source["Kilden<br/>(en annen flylogg)"]
  maps["Kart, stedsnavn, varsel og høyde"]
  app["Flyappen"]
  archive["Værarkiv"]
  comps["Konkurransekalendere"]
  browser -->|"bokmerke i pilotens egen økt"| source
  browser -->|"kartfliser og oppslag"| maps
  browser -->|"turer og spor"| worker
  worker -->|"egne turer (OAuth) og startsteder"| app
  worker -->|"luftrom (AirspaceApi)"| airspace["Luftromstjenesten"]
  worker -->|"rute og dag, aldri hvem"| archive
  worker -->|"hver 6. time"| comps
```

Workeren henter aldri turer fra kilden selv. Det gjør et bokmerke i nettleseren til piloten
([0009](decisions/0009-bokmerket-laster-koden.md)). Hvilke tjenester nettleseren kan nå, står i oppsettet for kildene, og
Workeren lager `connect-src` og `img-src` for siden fra det ([kilder.md](kilder.md)).

## Fra endring til drift

```mermaid
flowchart LR
  pr["Pull request"] --> checks["Bygg, enhetstester, utvalg av nettlesertester,<br/>CodeQL og kontroll av avhengigheter"]
  checks -->|"grønne sjekker"| main["main"]
  main -->|"ci.yml"| deploy["Publisering av Workeren"]
  deploy --> smoke["Røyktest"]
  smoke -->|"feil"| rollback["Tilbake til forrige versjon"]
  deploy --> after["Hele settet nettlesertester"]
  after -->|"feil"| rollback
  main -->|"endringer i infra/"| plan["OpenTofu plan"]
  plan -->|"godkjenning"| apply["OpenTofu apply"]
```

Til vanlig publiseres en endring etter bygget, enhetstestene, sikkerhetssjekkene og et lite utvalg nettlesertester, og
hele settet kjøres rett etter publiseringen. Feiler det, settes Workeren tilbake. Endringer i database, innlogging,
tilganger, sletting og byggeoppsettet får hele settet før publisering, og repovariabelen `E2E_BEFORE_DEPLOY` gjør det
samme for alle ([beslutning 0047](decisions/0047-rask-publisering.md), [docs/drift.md](drift.md#rask-publisering)).

Hele settet kjører i to jobber samtidig, med hver sin lokale Worker og database: `3d` er `tests/e2e/app.spec.mjs`
med de tunge 3D-testene, og `resten` er alle de andre filene (`projects` i `playwright.config.mjs`). Hver del tar
omtrent ti minutter, mot rundt tjue for alt i én jobb. Den påkrevde sjekken `e2e` venter på begge. Blir én del mye
lengre enn den andre, flyttes filer mellom dem der.

Publiseringen er beskrevet i [beslutning 0015](decisions/0015-publisering-etter-testene.md), og infrastrukturen i
[infra/README.md](../infra/README.md).

## Workeren

`src/worker.js` tar imot alle kall, sjekker innloggingen og sender dem videre til modulene:

| Del | Filer i `src/` |
|---|---|
| Innlogging, klubber og medlemmer | `access.js`, `appguard.js` (administrasjon bare på egen adresse), `club.js`, `members.js` |
| Egne turer og spor | `worker.js`, `trackcheck.js`, `tracktext.js`, `r2text.js` |
| Klubbturer fra kilden | `extsync.js`, `ext.js`, `extstats.js`, `clubstats.js`, `quality.js` |
| Startsteder | `flsites.js` |
| Åpent API og MCP | `publicapi.js` |
| Meny, kort og søk til den samlede siden ([grunnsti.md](grunnsti.md#den-samlede-siden)) | `produkt.js` |
| Koblinger ut | `sources.js` (oppsettet for kildene, [kilder.md](kilder.md)), `outbound.js`, `applink.js`, `weather.js`, `forecast.js`, `klaff.js`, `stations.js`, `competitions.js` |
| Databasene | `db.js`, `extdb.js`, `migrate.js` |
| Drift | `status.js`, `log.js`, `audit.js`, `backup.js` |

Skjemaet lages av Workeren selv når koden er endret. Steg som skal kjøres én gang, er migreringer
([0020](decisions/0020-migreringer-og-kolonner-fra-data.md)).

## Faste jobber

Tidene står i `triggers` i `wrangler.jsonc`, og rekkefølgen i `scheduled` i `src/worker.js`. Jobbene går én om gangen, så de
ikke belaster databasen samtidig, og utfallet vises på Status. Siste kjøring ligger i `app_kv` under `job:<id>`, med
jobbens korte svar i `info` når den ikke gjorde noe (for eksempel «allerede sendt i dag» eller «venter: …»).

| Når | Hva |
|---|---|
| Hvert minutt | Nye tunge migreringer. Ellers analyseres noen klubbspor (`trackstats.js`), til alle er analysert. Ved siden av regnes egne turer om når analysen er endret (`ownstats.js`). |
| Hver time | Summer og klasser for klubbpilotene, pakking av gamle spor, sporene til slettede turer som ikke ble ryddet (`flightdelete.js`), og vær til turene. Kl. 20 også varselet for i morgen (`forecast.js`). Én gang i døgnet også tall per startsted og dag til «dager som kan klaffe» i værtjenesten (`klaff.js`) |
| Hver 6. time | Posisjon på startsteder, konkurranser, måling av størrelsen, opprydding i revisjonsloggen, spor uten tur (`orphans`, `flightdelete.js`) og sikkerhetskopi. Én gang i uka også nytt utstyr i testlista og hos produsentene (`market.js`) |

Sletting av en egen tur (`flightdelete.js`): turen slettes i D1 sammen med et merke `trash:<id>` i `app_kv`, deretter
sporene i R2, til slutt merket. Feiler et steg, er turen enten urørt eller borte for alle, og et nytt forsøk eller jobben
«trash» fullfører. En tur blir aldri stående uten spor. Spor som ble lastet opp til en import som aldri ble lagret,
slettes av jobben «orphans» når de er over to døgn gamle, merket med en eier og uten tur eller slettemerke med samme id.

## Lagring

| Sted | Innhold | Sikkerhetskopi |
|---|---|---|
| D1 `flights` | Brukere, tilganger, egne turer, innstillinger, startsteder, vær, lagrede varsler, målinger og revisjonslogg | Brukertabellene hver dag, startstedene hver uke. Resten regnes ut eller hentes på nytt, eller er bevisst utelatt. Varslene (`wx_fc`) er ikke med ennå. |
| D1 `flights-ext` | Klubbpiloter, klubbturer og analysen av sporene | Full kopi hver uke |
| R2 `flights-tracks` | Spor (`t/<id>` fra før, `t/<id>/<versjon>` for nye, se [0044](decisions/0044-spor-i-versjoner.md), og `x/`), bilder (`img/`), bildene på klubbturene (`xp/`) og startstedene (`sp/`, [0048](decisions/0048-bilder-pa-klubbturene.md)) og rådata fra kilden (`raw/`) | Speiles til `flights-backup`. Slettede filer blir liggende i 30 dager. |
| R2 `flights-backup` | Kopiene over | Ingen. Ligger på samme konto ([0011](decisions/0011-sikkerhetskopi.md)). |

Gjenoppretting står i [funksjoner.md](funksjoner.md#sikkerhetskopi).

## Beslutninger

Valg som binder flyloggen for lengre tid, står som notater i [decisions/](decisions/README.md).
