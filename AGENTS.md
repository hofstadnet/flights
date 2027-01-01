# AGENTS.md

Instruksjoner for kodeagenter og andre som jobber i repoet. Beskrivelsen står i [README.md](README.md).

## Kommandoer

| Kommando | Når |
|---|---|
| `npm ci` | Etter kloning og etter endringer i `package-lock.json` |
| `npm run test:unit` | Etter endringer i `src/` eller `scripts/` |
| `npm run test:load` | Etter endringer i utregningene for klubbdataene (`src/ext.js`, `src/quality.js` m.fl.): like mye oppdiktet data som i drift, tar 5–8 min. CI kjører den på pull requests som endrer dem |
| `npm run build && npm run check` | Etter endringer i `public/`, før hver pull request |
| `npm run build && npm run test:e2e` | Nettlesertestene. Etter endringer i `public/` eller `src/`. CI kjører et utvalg på pull requesten og hele settet etter publiseringen, med tilbakerulling ved feil. Endringer i database, innlogging, tilganger, sletting og bygget får hele settet før publisering ([beslutning 0047](docs/decisions/0047-rask-publisering.md)). Første gang: `npx playwright install chromium` |
| `npm run dev` | For å teste lokalt på http://localhost:4341/ |

## Regler

- Følg de felles retningslinjene i https://github.com/hofstadnet/guidelines.
- Nye oppgaver vurderes fra flere perspektiver før de bygges, med skillen
  [flerperspektiv-vurdering](.claude/skills/flerperspektiv-vurdering/SKILL.md).
- Testing, levering og kontroll i drift følger skillen [test-og-levering](.claude/skills/test-og-levering/SKILL.md),
  med fallgruvene vi har gått i. Legg nye fallgruver inn der i samme pull request.
- Alle endringer går via pull request med grønne sjekker. Ikke push til `main`.
- Endringer i Cloudflare gjøres i `infra/` eller `wrangler.jsonc`, aldri i dashbordet.
- Ingen hemmeligheter, tokens, e-postadresser eller persondata i repoet: ikke i kode, tester, eksempler eller
  commit-meldinger. Lokale data (`.state/`, `testdata/`, eksporter) holdes utenfor git.
- Ingen navn eller adresser på kildene siden henter fra uten åpent API (turkilden, konkurransesidene,
  klubbregisteret og lignende) i noe som ligger i GitHub: kode, filnavn, tester, dokumentasjon, commits, grennavn og pull
  requests. Åpne API-er, produsenter og leverandører kan nevnes. Koden er nøytral uansett og bruker nøklene fra oppsettet
  for kildene ([docs/kilder.md](docs/kilder.md), [beslutning 0031](docs/decisions/0031-kildene-star-utenfor-repoet.md)).
- Commit-meldinger og PR-titler (de blir commit-meldinger ved sammenslåing) nevner ikke eksterne tjenester ved navn,
  og beskriver ikke sårbarheter eller annen sensitiv informasjon. Skriv hva som er endret, ikke hvordan det kunne
  misbrukes.
- Content-Security-Policy tillater ikke innebygd kode eller style-attributter, og Trusted Types sender all HTML
  gjennom DOMPurify (`public/js/security.js`). Nye eksterne tjenester legges i oppsettet for kildene, og Workeren lager CSP-en for siden fra det
  (`src/sources.js`). `public/_headers` har ingen tjenester utenfor siden.
- Skript, stilark og skrifter lastes bare fra egen opprinnelse. Nye biblioteker legges til som npm-pakker og
  kopieres av `scripts/vendor.mjs`.
- Workeren sjekker innloggingen fra Access selv (`src/access.js`). Testbrukerne finnes bare lokalt.
- Access står bare foran `/api/`. Alt i `public/` er åpent for alle uten innlogging, så brukerdata kommer bare fra
  API-et ([beslutning 0006](docs/decisions/0006-apen-forside-og-personvern.md)).
- Personvernet for Flylogg står i avsnittet Flylogg på den felles personvernsiden
  (https://hofstad.net/personvern/#flylogg, `src/i18n/nb.ts` og `src/i18n/en.ts` i hofstadnet-web,
  [beslutning 0029](docs/decisions/0029-personvern-pa-hofstad-net.md)). Endres det som lagres, eller tjenestene siden
  bruker, lages en pull request der samtidig.
- Logger fra Workeren har aldri IP, nettleserinfo, spørrestrenger eller innhold fra forespørselen.
- Data om klubbpiloter er bare for eieren, og for dem som har rettigheten `clubflights` i Konto, som bare leser
  (`src/extview.js`, [beslutning 0041](docs/decisions/0041-klubbturene-for-vip.md)). Aldri i `/api/v1` eller `/api/mcp`. Workeren henter aldri
  klubbturer selv. Eneste unntak: tall per startsted og dag (antall piloter, lengste tur, høyeste termikktopp, uten
  navn eller id) til værtjenesten over bindingen (`src/klaff.js`, [beslutning 0030](docs/decisions/0030-flydager-til-vaertjenesten.md)).
- Arbeidsflyter: actions låst til SHA med versjonen i en kommentar, minst mulig `permissions`, og tokenene bare i
  miljøene.
- Nye tabeller og kolonner legges i skjemafunksjonene (`addColumn`). Steg som skal kjøres én gang eller leser hele
  tabeller (nye indekser på klubbturene), legges sist i `src/migrate.js` og endres aldri etter at de er kjørt i drift.
  Nye klubbtabeller føres opp i `EXT_TABLES` i både `src/extdb.js` (flyttingen) og `src/backup.js` (sikkerhetskopien).
- Faste jobber mot klubbdatabasen står over mens bremsen er på (`braking` i `src/worker.js`, `src/brake.js`), og
  omregninger som kan vente, venter `pace()` mellom bolkene. Nye omregninger tas med i lasttesten (`tests/load/`) og
  testen av planene (`tests/unit/plans.test.mjs`).
- Valg som binder siden for lengre tid, får et beslutningsnotat i [docs/decisions/](docs/decisions/README.md). Ta
  nummeret rett før pull requesten lages (høyeste på `main` + 1), fordi flere kan skrive notater samtidig.
  `npm run check` stopper to notater med samme nummer, også i køen.
- Pull requests slås sammen gjennom køen (merge queue), bare med squash. Slå på auto-merge, så legges PR-en i køen når
  sjekkene er grønne. Grenen trenger ikke være oppdatert med `main`: køen tester den sammen med det som ligger foran.
- Oppdater dokumentasjonen i samme pull request som endringen.
- Feil som oppdages i drift, får en nettlesertest i `tests/e2e/` med oppdiktede data, så de ikke kommer tilbake. Aldri
  ekte piloter, steder eller spor i testdataene.
