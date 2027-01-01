# Drift

Hva du gjør når driftsvarselet åpner en issue, eller siden er treg eller nede. Status i appen (`#/status`, bare for eieren)
viser målene, feilene per del av API-et og de faste jobbene.

## Først

1. Åpne Status. Kommer siden ikke opp, gå til «Siden er nede».
2. Ble noe publisert rett før det begynte? Se siste kjøring av Build på `main`. Gå da tilbake først
   ([Gå tilbake](#gå-tilbake-til-forrige-versjon)), og finn feilen etterpå.
3. Finn hendelsene i loggen til Workeren i Cloudflare. Filtrer på `event.name` og `http.route`.

## Varslene

Varselet kommer fra `driftsvarsel.yml`, som ser siden utenfra. Tidsplanen sier hver tredje time, men GitHub kjører planlagte
arbeidsflyter når det er ledig kapasitet, og det kan gå mange timer mellom. Kjør den for hånd (Actions → Driftsvarsel →
Run workflow) for svar med en gang, også etter at en feil er rettet.

Den felles statussiden (status.hofstad.net) leser også `/api/v1/health`. I tillegg sender Workeren et sammendrag dit hvert
femte minutt (`sendStatus` i `src/status.js`, kontrakten `hofstadnet-status/1`, beskrevet i wx: `docs/status.md`) over
service binding `STATUS`. Uten bindingen sendes ingenting. Sammendraget har bare tilstander og tall (jobbene, kall, feil,
mål, sikkerhetskopi og størrelse), aldri brukere, piloter eller turer. Feltet `detail` gir grafene, jobboversikten og den
samlede loggen i Avansert der: kall per dag og del, størrelse per dag, jobbene med kort feiltekst uten adresser, og
revisjonsloggen siste 30 dager med bare handlingen og om det var eieren (`owner`) eller en annen bruker (`user`).
`detail.backfill` gir prognosen for kostnaden det som gjenstår: klubbsporene som ikke er lagret ennå (`klubbspor`, R2),
med det som faktisk ble lagret mellom de to siste målingene (`per_day`, også 0) og snittet per fil, og sporanalysen
(`sporanalyse`, jobben `trackstats`): sporene med nyeste analyseversjon av alle lagrede, med fart bare mellom to målinger
med samme versjon. Jobbene som henter data, har `fetch: true` og et kort navn (`FETCH_JOBS` i `src/status.js`) til
«Henter nå» på statussiden. Navnene sier hva som hentes, aldri fra hvem. `detail.ai` er bruken av
språkmodellen i «Spør om turene» denne og forrige måned (kall, feilede, tokens inn og ut fra `ask_usage`, modellen og
taket), så Status kan vise KI-kostnaden. Aldri spørsmålene (`aiUsage` i `src/ask.js`). Sendingen er en egen jobb (`job:report`)
som ikke er med i `JOBS`, så en feil der aldri gjør helsesjekken rød eller stopper andre jobber.

Kallene til andre Workere har kontrakter i `contracts/`: `contracts/status/v1.json` (skjemaet for sammendraget, eies av
wx) og `contracts/rpc/` (metodene i `WxApi` hos wx, `StatusIngest` hos statussiden og `FlightsAccess`, som Flylogg eier).
`tests/unit/status.test.mjs` sjekker sammendraget mot skjemaet, og `tests/unit/rpc.test.mjs` stopper et kall til en
metode som ikke står i kontrakten og en metode i `FlightsAccess` som mangler der. Kopiene holdes like av den daglige
kontrollen i hofstadnet/operations (`contracts.json`). Endres en kontrakt hos eieren, oppdateres kopien her.

| Varsel | Betyr | Gjør dette |
|---|---|---|
| Forsiden svarte ikke 200 | Workeren eller filene er ikke tilgjengelige | «Siden er nede» |
| Forsiden svarte … etter videresendingen | `/` sendes videre til den samlede siden, og den svarer ikke 200 | Se om app.hofstad.net er oppe. Er den nede, ta bort `APP_REDIRECT` i `wrangler.jsonc` og publiser, så svarer Flylogg selv igjen. |
| `/api/v1/me` svarte ikke 401 | API-et svarer feil uten innlogging | Gå tilbake til forrige versjon med en gang. Finn så årsaken. |
| Uvanlig mange feil: siden | Minst 2 % av kallene du merker, feiler | Se kolonnen «Feil» på Status. `db.overloaded` i loggen betyr at databasen er opptatt, `api.failed` at koden feilet. |
| Uvanlig mange feil: henting av klubbdata | Bokmerket får feil når det lagrer | Stopp hentingen, vent noen minutter og start den igjen. Det som er lagret, hentes ikke på nytt. |
| Jobben «…»: failed | Siste kjøring feilet | Feilen står under «Faste jobber» på Status. Jobben prøver igjen av seg selv ved neste kjøring. |
| Jobben «…»: late | Jobben har ikke gått ferdig på lenge | Se om de andre jobbene går. Står alle, se etter feil i de faste kjøringene i Cloudflare. |
| Build: «Røyktesten feilet» | Den nye versjonen svarte feil, og Workeren er alt satt tilbake | [Pause publiseringen](#pause-publiseringen), rett feilen på `main`, og slå publiseringen på igjen. |
| Den ukentlige sjekken av infra/ feiler | `check` eller `plan` i Infrastructure feilet på mandagens kjøring | Se loggen. Feil om tilgang betyr som regel et utløpt token: lag nye som i [infra/README.md](../infra/README.md#utenfor-koden-gjøres-én-gang). |
| Prøv gjenopprettingen fra sikkerhetskopien | Påminnelse hvert kvartal | [Prøve gjenopprettingen](#prøve-gjenopprettingen) |

## Databasen er opptatt

Databasen kjører én spørring om gangen, så én tung spørring stopper alle andre.

- Stopp hentingen hvis den går, og se om feilene slutter.
- Finn den tunge spørringen: `npx wrangler d1 insights flights --time-period 1d --sort-by time` (og det
  samme for `flights-ext`). Se etter mange leste rader.
- Rett den med en indeks eller mindre bolker, og ta den med i testen av spørreplanene i `tests/unit/`.

Siden bremser selv (`src/brake.js`), så det meste skal gå over av seg selv:

- Når et oppslag eller en jobb møter en overbelastet database, står de tunge jobbene mot klubbdatabasen over i 15
  minutter: analysen av sporene og summene hvert minutt, og summer, kopier, klasser og sammendragene i timesjobben. Status
  viser dem som «venter: klubbdatabasen var overbelastet …». Tidspunktet ligger i `app_kv` `ext:brake` i `flights`.
- Omregningene som kan vente (gamle summer, måneder, kvalitet og vinger) venter tre ganger så lenge som hver bolk tok.
  I timesjobben `sums` starter de ingen ny bolk etter 200 s, så jobben holder fristen på fire minutter. Resten tas neste time.
  Sidene regner ikke ut gamle summer mens bremsen er på, de viser de gamle. Piloter uten summer regnes alltid ut.
- Analysen av sporene hvert minutt står over mens timesjobben `sums` går («venter på summene», `lock:sums` i `app_kv`).
  Sammen overbelastet de klubbdatabasen hver time 30.12.2026.
- Vingene per pilot telles i én setning der årene og fartsfordelingen samles med UNION ALL, ikke kobles på med LEFT JOIN:
  koblingen regnet dem ut på nytt for hver vingetekst, og 31.12.2026 tok én bolk 10 s. `tests/unit/plans.test.mjs` stopper
  slike koblinger, og de største pilotene i lasttesten har 90 vingetekster.
- Lesingene for noen startsteder (flystedsiden: lista, tallene og rekordene) tar startstedene først (`json_each … CROSS
  JOIN ext_flights`), så indeksen `ext_flights_site` brukes. Med `start_id IN (…)` valgte D1, som ikke har statistikk,
  datoindeksen og leste alle de 770 000 klubbturene for hvert kall. 31.12.2026 overbelastet det klubbdatabasen, og
  rekordene på flystedsiden feilet. `tests/unit/plans-read.test.mjs` stopper slike planer for leserutene til sidene.
- Rekordene per pilot til rekordsiden (`sums.r`) regnes ut av `fillRecords` i timesjobben `sums`, i rolig tempo og
  ikke mens bremsen er på. Rekordsiden leser bare pilotene (`ext_pilots`), aldri turene.
- Svaret 503 har `Retry-After: 15`. Bokmerket lagrer da bare ett spor om gangen, med lengre pauser (høyst ett minutt), og
  går opp til fire om gangen igjen når det går bra (`public/js/app/pace.js`). Hentingen kan derfor kjøres som vanlig.

Før en endring i utregningene for klubbdataene slås sammen, kjører CI lasttesten (`npm run test:load`, tests/load/):
summene og vingene regnes ut for like mye oppdiktet data som i drift (5 885 piloter, 760 000 turer), og ingen bolk kan
ta mer enn en femdel av en hel opptelling av alle turene. Testen av planene (`tests/unit/plans.test.mjs`) stopper
setninger som leser alle turene eller analysene til eieren for å finne én pilot sine.

## Siden er nede

- [Gå tilbake til forrige versjon](#gå-tilbake-til-forrige-versjon), og angre endringen med en pull request.
- Gå aldri tilbake til en versjon fra før klubbdataene ble flyttet til egen database (før 24.12.2026,
  [beslutning 0014](decisions/0014-klubbdata-i-egen-database.md)): den leser og skriver i de gamle tabellene, som er
  slettet (25.12.2026).
- Hver versjon publiseres med taggen `schema-<nivå>`, der nivået er antall steg i `src/migrate.js` med `breaks: true`
  (`SCHEMA_LEVEL`). Rollback, for hånd og etter en røyktest som feilet, tar bare i bruk en versjon med minst dagens
  nivå (`scripts/rollback-check.mjs`). Versjonene fra før taggen (til 28.12.2026) må være laget etter `LEGACY_FLOOR`
  (25.12.2026), og kan ikke tas i bruk når nivået blir høyere enn 1. Et nytt steg som sletter noe eldre kode bruker, får
  `breaks: true` (testen stopper et steg med DROP eller RENAME uten valg), så ingen dato må flyttes for hånd. Gjør slike
  endringer i to leveranser når det går: først kode som tåler begge, så steget som sletter.
- Har den nye versjonen alt slettet noe den forrige bruker, går ikke røyktesten tilbake. Da står den nye, Build blir rød,
  og feilen må rettes framover.
- En rollback endrer ikke databasen. Nye tabeller og kolonner blir liggende, og gammel kode bruker dem ikke.
- Svarer ikke Cloudflare i det hele tatt, se https://www.cloudflarestatus.com og vent.

## Gå tilbake til forrige versjon

Røyktesten etter hver publisering (`scripts/smoke.sh`) sjekker forsiden (`/?egen`, som aldri sendes videre til den samlede siden), at `/personvern` sendes videre til den felles personvernsiden, `/api/v1/health` og at
`/api/v1/me` svarer 401 uten token. Den sjekker også Flylogg der brukerne bruker den, på den samlede siden:
`app.hofstad.net/flylogg/` og `/flylogg/sources.json` (svar fra Workeren over bindingen, uten innlogging). Feiler den, går Workeren tilbake til versjonen fra før av seg selv, og Build blir rød.

For hånd, uten lokal wrangler:

1. Actions → Rollback → Run workflow på `main`. La versjonen stå tom for versjonen før den som kjører nå, eller lim inn en
   id fra «Versjonene» i loggen. Skriv hvorfor.
2. [Pause publiseringen](#pause-publiseringen), ellers erstatter neste merge til `main` versjonen igjen.
3. Rett feilen eller angre endringen med en pull request, og slå publiseringen på igjen.

Med lokal wrangler: `npx wrangler deployments list` og `npx wrangler rollback <versjon> --message "<hvorfor>"`.

## Rask publisering

Til vanlig går en endring i drift uten å vente på hele settet nettlesertester ([beslutning 0047](decisions/0047-rask-publisering.md)):

1. Pull requesten: bygg, enhetstester, CSP, sikkerhetssjekkene og jobben `rask` (de endrede testfilene, testfiler som
   heter som en endret fil, og `public` og `feil`). Et par minutter.
2. Køen: bygg og enhetstester på det sammenslåtte treet.
3. main: publisering og røyktest, og samtidig hele settet i jobben `etter`.
4. Feiler `etter`, setter jobben `tilbake` Workeren tilbake til versjonen fra før (hvis den fortsatt kjører, og
   skjemaet tillater det), og `melding` åpner issuen «Nettlesertestene feilet etter publisering» og skriver til pull
   requesten. Mens issuen er åpen, testes alle endringer fullt før publisering. Den lukkes av seg selv når hele settet
   har bestått på main. Rett feilen framover med en ny pull request.

Hele settet før publisering, som før, gjelder alltid når endringen rører det en tilbakerulling ikke retter: skjema og
sletting (`migrate`, `db`, `extdb`, `backup`, `flightdelete`, eller SQL som `DELETE FROM`, `ALTER TABLE`, `CREATE
TABLE`/`INDEX`, `addColumn`), innlogging og tilganger (`access`, `appguard`, `konto`, `members`, `applink`, `trackkey`,
`audit`, `eksport`), sikkerhetsoppsettet i nettleseren (`_headers`, `_redirects`, `sw.js`, `store.js`, `sso.js`,
`security.js`, import og innstillinger), og bygge- og testoppsettet. Lista står i jobben `changes` i `ci.yml`.

Slå av rask publisering (for eksempel når andre enn eieren bruker Flylogg): repovariabelen `E2E_BEFORE_DEPLOY` = `true`,
lagt inn i `github.json` i hofstadnet/operations. Da testes alt fullt på pull requesten og i køen før publisering.

## Pause publiseringen

Settings → Secrets and variables → Actions → Variables → New repository variable: `DEPLOY_PAUSED` = `true`. Da hopper
Build over `deploy`, men bygger og tester som vanlig. Slett variabelen for å slå publiseringen på igjen, og kjør
Actions → Build → Run workflow på `main`, eller vent på neste merge. Publiseringen sammenligner med det som sist ble
publisert, så alt som kom inn mens den sto på pause, kommer med.

## Bytte publiseringstokenet

Jobben `token` i Build åpner issuen «Publiseringstokenet må byttes» 30 dager før tokenet utløper, eller når det ikke har
utløp. Bytt det også med en gang hvis det kan ha lekket.

1. Cloudflare → Manage Account → Account API Tokens → Create Token → Custom token. Navn `flights-deploy`, rettighetene
   fra punkt 3 i [infra/README.md](../infra/README.md#utenfor-koden-gjøres-én-gang), utløp 6 måneder.
2. GitHub → Settings → Environments → `production` → `CLOUDFLARE_DEPLOY_TOKEN`: lim inn det nye tokenet.
3. Actions → Build → Run workflow på `main`. Når «Publiser» er grønn, virker tokenet, og issuen lukkes av seg selv.
4. Slett det gamle tokenet i Cloudflare. Feiler «Publiser» i stedet med en feil om tilgang til domenet, legg til
   *Zone → DNS: Edit* for hofstad.net på det nye tokenet og kjør Build igjen. Det gamle tokenet virker til det slettes,
   så legg det tilbake i miljøet hvis du står fast.

## Fornye security.txt

`npm run check` stopper bygget når `public/.well-known/security.txt` har under 30 dager igjen. Sett `Expires` til høyst ett
år fram i en pull request.

## Tokenene til OpenTofu utløper

`token-expiry.yml` åpner issuen «Forny Cloudflare-tokenene til OpenTofu» 30 dager før lesetokenet utløper, eller når det
ikke virker. Stegene står i issuen, og rettighetene i [infra/README.md](../infra/README.md#utenfor-koden-gjøres-én-gang).

## API-et svarer 429

Hvert token har en fartsgrense og en dagskvote ([beslutning 0017](decisions/0017-grenser-for-api-et.md)), og sonen
har en grense per IP. Får en ekte bruker 429 (for eksempel startstedsregisteret til klubben), se om den henter mer enn den trenger
(registeret er rundt sju kall). Grensene endres i `src/publicapi.js` (`PER_MINUTE`, `DAILY`) og `wrangler.jsonc`.

## Prøve gjenopprettingen

Påminnelser åpner en issue hvert kvartal. Prøven gjøres mot en lokal database i `.state/` (utenfor git), så ingenting i
drift endres. Filene fra kopien inneholder ekte data: slett dem etterpå, og legg dem aldri i repoet.

```bash
npx wrangler r2 object get flights-backup/db/<dag>.json.gz --file /tmp/kopi.json.gz --remote
node scripts/restore.mjs /tmp/kopi.json.gz > /tmp/gjenopprett.sql
npx wrangler d1 execute flights --local --persist-to .state --file /tmp/gjenopprett.sql
npx wrangler r2 object get flights-backup/ext/<dag>/manifest.json --file /tmp/manifest.json --remote
node scripts/restore.mjs /tmp/manifest.json ext_flights > /tmp/skjema.sql
npx wrangler d1 execute flights-ext --local --persist-to .state --file /tmp/skjema.sql
k=$(node scripts/restore.mjs /tmp/manifest.json --keys ext_flights | head -1)
mkdir -p /tmp/kopi/ext_flights && npx wrangler r2 object get "flights-backup/$k" --file /tmp/kopi/ext_flights/0000.ndjson.gz --remote
node scripts/restore.mjs /tmp/kopi/ext_flights/0000.ndjson.gz --manifest /tmp/manifest.json > /tmp/del.sql
npx wrangler d1 execute flights-ext --local --persist-to .state --file /tmp/del.sql
npx wrangler d1 execute flights --local --persist-to .state --command "SELECT COUNT(*) FROM flights"
node scripts/restore.mjs /tmp/manifest.json --plan | grep -E '^(places|place_starts) '
for T in places place_starts; do
  mkdir -p /tmp/kopi/$T && node scripts/restore.mjs /tmp/manifest.json $T > /tmp/skjema.sql
  npx wrangler d1 execute flights --local --persist-to .state --file /tmp/skjema.sql
  for k in $(node scripts/restore.mjs /tmp/manifest.json --keys $T); do
    npx wrangler r2 object get "flights-backup/$k" --file "/tmp/kopi/$T/$(basename "$k")" --remote
    node scripts/restore.mjs "/tmp/kopi/$T/$(basename "$k")" > /tmp/del.sql
    npx wrangler d1 execute flights --local --persist-to .state --file /tmp/del.sql
  done
done
npx wrangler d1 execute flights --local --persist-to .state --command "SELECT (SELECT COUNT(*) FROM places), (SELECT COUNT(*) FROM place_starts)"
rm -rf /tmp/kopi /tmp/kopi.json.gz /tmp/manifest.json /tmp/*.sql
```

Sammenlign antallet turer med Status i appen, og stedene og startene med tallene fra `--plan`. Det som ikke virket, rettes i [Sikkerhetskopi](funksjoner.md#sikkerhetskopi) eller
`scripts/restore.mjs` i en pull request, og så lukkes issuen.

## Data er borte eller feil

Ikke lagre mer før du vet hva som er galt. Framgangsmåten står under
[Sikkerhetskopi](funksjoner.md#sikkerhetskopi). Databasen kan også stilles tilbake til et tidspunkt,
men les advarselen der om tidspunkt før klubbdataene ble flyttet.

## Når feilbudsjettet er brukt opp

Stabilitet går foran nye funksjoner til målet er nådd igjen ([beslutning 0016](decisions/0016-malinger-og-logger.md)).

## Flytte repoet til et nytt repo

Skal repoet få ny historikk, flyttes det med `scripts/move-repo.mjs` i hofstadnet/operations (`docs/move-repo.md` der).
Arbeidsflyten Flytting ([flytting.yml](../.github/workflows/flytting.yml), koden i `scripts/flytting/`) brukes bare
da: skriptet starter den, og den krypterer hemmelighetene i hvert miljø med nøklene til det nye repoet, så ingen
verdier må skrives inn på nytt. Den krever godkjenning i miljøet `flytting`, og loggen viser bare navnene. Navnene i
den holdes like med miljøene i `github.json` i operations.

## Etterpå

Feil som oppdages i drift, får en test, så de ikke kommer tilbake. Målet er å finne årsaken, ikke hvem som gjorde feilen.
