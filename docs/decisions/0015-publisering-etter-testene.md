# 0015: Publiseringen venter på bygget og nettlesertestene

- **Status:** Vedtatt, endret 24.12.2026 (se «Endring»)

## Bakgrunn
Publiseringen var en egen arbeidsflyt (`deploy.yml`) som startet ved hver push til `main`, samtidig med testene. Den
ventet ikke på nettlesertestene, så commits med røde tester gikk rett i produksjon. Nettlesertestene ble hoppet over på
pull requests, og den påkrevde sjekken `e2e` var dermed alltid grønn der. Bygget og testene kjørte i samme jobb som fikk
deploy-tokenet og hemmelighetene, og hemmelighetene ble satt etter at den nye versjonen var tatt i bruk.

## Beslutning
- Publiseringen er jobben `deploy` i `ci.yml`, med `needs: [changes, build, e2e]`. Den kjører bare fra `main`, i
  miljøet `production`, og bare når noe annet enn `docs/`, `infra/` eller `.md`-filer er endret.
- `build` lager `dist/` og den pakkede Workeren (`wrangler deploy --dry-run --outdir`) og laster dem opp. `deploy`
  publiserer nøyaktig det med `wrangler deploy --no-bundle` og kjører verken bygget eller testene selv.
- Hemmelighetene sendes med i samme publisering (`--secrets-file /dev/stdin`), så ny kode aldri kjører med gamle
  hemmeligheter. De går fortsatt på stdin og skrives aldri til disk.
- Nettlesertestene kjører på pull requests som endrer `public/`, `src/`, `tests/e2e/`, `scripts/` eller byggeoppsettet.
  Andre pull requests hopper over jobben, og den påkrevde sjekken regnes som bestått.
- Hver testfil tømmer test-databasen først (`tests/e2e/reset.mjs`), og CI gir hver test to nye forsøk. Et nytt forsøk
  begynner da med de samme dataene som det første.
- En røyktest etter publiseringen sjekker at forsiden og personvernsiden svarer.

## Konsekvenser
- En pull request som endrer siden, tar 15–25 minutter lenger før den kan merges.
- Fra merge til publisering går det like lang tid, fordi nettlesertestene kjører først på `main` også.
- `node scripts/users.mjs` og «Run workflow» starter hele `Build` på `main`, ikke bare publiseringen.
- Tester som bare består på et nytt forsøk, vises som «flaky» i rapporten (artefakten `playwright-report`). De skal
  rettes, ikke venne seg til.

## Endring 24.12.2026: kø før sammenslåing, røyktest med rollback og pause
Flere tråder åpner pull requests samtidig, og kravet om at grenen er oppdatert med `main` ga mange nye kjøringer.
- Pull requests går gjennom køen (merge queue, bare squash), og `ci.yml`, `security.yml` og `code-scanning.yml` kjører
  også på `merge_group`. Kravet om oppdatert gren er av. Køen tester det sammenslåtte treet.
- På `main` kjøres nettlesertestene ikke på nytt når køen har testet samme tre, så fra merge til publisering går det
  bare tiden bygget tar.
- `changes` sammenligner med siste vellykkede publisering i miljøet `production`, ikke med forrige commit. En kjøring
  som hoppes over (`concurrency`) eller feiler, blir da med i neste publisering.
- Røyktesten sjekker også `/api/v1/health` og at `/api/v1/me` svarer 401, og går tilbake til versjonen fra før ved feil.
- `rollback.yml` går tilbake uten lokal wrangler, og repovariabelen `DEPLOY_PAUSED` stopper publiseringen.

## Alternativer som ble vurdert
- `workflow_run` etter Build: én fil til, og jobben må passe på å bare sjekke ut riktig commit. Forkastet.
- Merge queue med nettlesertestene der: bra med flere som merger samtidig, men unødvendig med én eier. Valgt
  24.12.2026, da flere tråder begynte å merge samtidig.
- `wrangler versions upload` + `versions secret bulk` + `versions deploy`: tre steg som kan stoppe halvveis, og cron og
  domenet følger ikke med `versions upload`. `--secrets-file` gir det samme i ett steg.
