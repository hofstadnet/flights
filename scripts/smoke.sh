#!/usr/bin/env bash
# Røyktest etter publisering (jobben deploy i .github/workflows/ci.yml og rollback.yml). Ingen hemmeligheter.
#   bash scripts/smoke.sh https://flights.hofstad.net
# Forsiden skal svare 200 (med ?egen, fordi forsiden ellers kan sendes videre til den samlede siden, APP_REDIRECT i
# wrangler.jsonc og src/redirect.js), /personvern 301 til den felles personvernsiden, helsesjekken 200 med JSON som har «jobs», og /api/v1/me 401 uten token.
# Hver sjekk prøves i opptil to minutter, fordi en ny versjon kan bruke litt tid på å nå ut.
set -uo pipefail
base="${1:?Adressen til siden}"
fail=0

# check <sti> <ventet status> [jq-filter som skal gi true]
check() {
  local path="$1" want="$2" filter="${3:-}" code body
  for _ in $(seq 1 12); do
    body=$(mktemp)
    code=$(curl -s -o "$body" -w '%{http_code}' --max-time 20 -H 'Cache-Control: no-cache' "$base$path") || code=000
    if [ "$code" = "$want" ] && { [ -z "$filter" ] || jq -e "$filter" "$body" >/dev/null 2>&1; }; then
      rm -f "$body"; echo "ok   $path ($code)"; return 0
    fi
    rm -f "$body"; sleep 10
  done
  echo "FEIL $path svarte $code (ventet $want${filter:+ med $filter})"
  fail=1
}

check '/?egen' 200
check /personvern 301
check /api/v1/health 200 '.jobs | type == "object"'
check /api/v1/me 401

# Den samlede siden (app.hofstad.net), der brukerne bruker Flylogg over bindingen. Bare når APP_SMOKE er satt (ci.yml og
# rollback.yml), så en lokal kjøring mot en annen adresse ikke treffer den. Feiler den, rulles Workeren tilbake som ellers.
if [ -n "${APP_SMOKE:-}" ]; then
  base="$APP_SMOKE"
  check /flylogg/ 200
  # Svaret lages av Workeren (ikke en statisk fil), så det viser at bindingen fra skallet virker. /api/ er bak innloggingen.
  check /flylogg/sources.json 200 'type == "object"'
fi
exit "$fail"
