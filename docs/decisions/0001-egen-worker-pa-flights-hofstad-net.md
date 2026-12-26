# 0001: Egen Worker og eget repo på flights.hofstad.net

- **Status:** Vedtatt

## Bakgrunn
Flyloggen startet som en lokal prototype inne i hofstad.net-repoet (`prototyper/flylogg`, gitignorert). Den har
egen database, egne sporfiler, innlogging og persondata om andre piloter, og passer ikke inn i en statisk side.

## Beslutning
- Eget repo, `hofstadnet/flights`, med egen Worker, D1-database (`flights`) og R2-bøtte (`flights-tracks`).
- Adressen er `flights.hofstad.net`. Repo, mappe og ressurser har engelske navn. Siden heter «Flylogg» i menyen
  inntil videre.
- Bare ett miljø, produksjon. Pull requests testes lokalt og i CI mot `wrangler dev`. Et testmiljø settes opp
  senere hvis det trengs.
- Workers Paid (5 USD i måneden) for Workers og D1. R2 betales etter bruk utover gratiskvoten. Sonen hofstad.net
  er på gratisplanen.
- De samme reglene som hofstad.net: Cloudflare som kode i `infra/` (OpenTofu), logger uten IP og nettleserinfo,
  ingen hemmeligheter i repoet, actions låst til SHA og pull request med grønne sjekker.

## Konsekvenser
- Flyloggen kan endres og publiseres uten å røre hofstad.net.
- Workers Paid gir 30 s CPU per forespørsel og 10 GB per D1-database. Tunge utregninger (analyse av spor) skjer
  likevel i nettleseren, så kostnaden holdes nede og Workeren aldri henter klubbturer selv.
- Uten testmiljø må endringer testes godt lokalt før de flettes.
- Det er bare én regel for hastighetsbegrensning på gratisplanen for sonen, og den brukes av hofstad.net-sonen. Det åpne
  API-et (`/api/v1`, `/api/mcp`) har tokens, men ingen egen hastighetsbegrensning ennå.

## Alternativer som ble vurdert
- **Inne i hofstad.net-repoet:** blander en statisk side med en app med database og innlogging.
- **Domenet til klubben:** passer hvis klubben tar flyloggen i bruk. Samme Worker kan senere også svare på et navn der.
- **Testmiljø fra start:** ikke nødvendig med én bruker.
