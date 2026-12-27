# 0007: Valgfritt design «Fjord» ved siden av standarddesignet

- **Status:** Erstattet av [0035](0035-felles-utseende-fra-konto.md)

## Bakgrunn
Det var ønske om å kunne se Flylogg i et annet, strammere uttrykk uten å miste dagens design: himmelblått og
marineblått, Inter Tight i overskrifter og tall, IBM Plex Mono i små etiketter, tynne linjer og nesten firkantede
hjørner.

## Beslutning
- Flylogg har to design: «Flylogg» (standard) og «Fjord». Begge har lyst og mørkt tema.
- Valget lagres i nettleseren (`localStorage`, nøkkelen `flylogg.design`), som temaet. Ingenting lagres på serveren.
  `public/js/theme.js` setter `data-design` på `<html>` før siden tegnes, så den ikke blinker.
- Velgeren står i sidemenyen og nederst på forsiden og personvernsiden.
- Fjord-designet ligger i `public/design-fjord.css`, med alle regler under `:root[data-design="fjord"]`. Oppsettet og
  HTML-en er de samme i begge designene: stilarket bytter fargevariablene og overstyrer skrift, etiketter, hjørner og
  linjer.
- Skriften IBM Plex Mono kommer fra npm (`@fontsource/ibm-plex-mono`) og kopieres av `scripts/vendor.mjs`, som de andre
  skriftene ([0003](0003-streng-csp-og-egne-biblioteker.md)).

## Konsekvenser
- Nye komponenter må se riktige ut i begge designene og begge temaene. Det er enklest når de bruker variablene
  (`--surface`, `--rule`, `--primary` …) i stedet for faste farger.
- Noen farger i skriptene (markører i kart og 3D) er faste og følger ikke designet.

## Alternativer som ble vurdert
- **Bytte helt til det nye designet:** forkastet foreløpig, fordi dagens design fortsatt er ønsket som standard.
- **Eget oppsett med toppmeny i stedet for sidemeny:** forkastet, fordi appen trenger sidemenyen og det ville gitt to
  sett HTML å holde ved like.
