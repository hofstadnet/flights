# 0017: Grenser per token for API-et

- **Status:** Vedtatt

## Bakgrunn
`/api/v1` og `/api/mcp` står utenfor Access, og hvert kall med et token gir et oppslag i D1. Regelen i sonen hofstad.net
grenser per IP (20 kall per 10 sekunder), men ikke per token: ett token kan brukes fra mange adresser, og et MCP-kall kan
ha 20 kall i én forespørsel. Når D1 er opptatt, feiler siden for alle. Gjennomgangen i desember 2026 (F5 og F6) ba om
fartsgrense og kvote. Startstedsregisteret til klubben henter hele startstedsregisteret med et token, og det må fortsatt gå.

## Beslutning
- Fartsgrense per token med Workers-bindingen for rate limiting (`API_LIMIT`): 120 enheter i minuttet. Nøkkelen er
  SHA-256 av tokenet, og grensen sjekkes før databasen, så et token som sender for mye, ikke belaster D1.
- Dagskvote per token: 5000 enheter i døgnet (UTC), telt i `api_tokens` (`calls`, `calls_day`).
- Et vanlig kall er én enhet. Hvert kall i en MCP-batch er én, og en batch får høyst 2 spor.
- Over grensen: 429 med `Retry-After`. Grensene og bruken i dag står under Innstillinger.
- Regelen per IP i sonen blir stående som den første grensen.

## Konsekvenser
- Hvert kall skriver én rad i D1 (før høyst én gang i minuttet). Det er en liten skriving per kall, og fartsgrensen setter
  et tak på hvor mange det kan bli.
- Bindingen teller per Cloudflare-sted og er omtrentlig. Det holder for å stoppe misbruk, men er ikke en nøyaktig grense.
- Grensene må endres to steder: `PER_MINUTE` i `src/publicapi.js` og `simple.limit` i `wrangler.jsonc`.

## Alternativer som ble vurdert
- Bare regelen per IP: stopper ikke ett token fra mange adresser, og teller ikke kallene i en batch.
- Durable Object per token: nøyaktig, men mer kode og kostnad enn behovet.
- Kvote i KV: ingen KV-binding fra før, og KV er ikke laget for tellere som skrives ofte.
