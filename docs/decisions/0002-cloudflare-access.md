# 0002: Cloudflare Access foran hele siden

- **Status:** Vedtatt. Utvidet av [0005](0005-flere-brukere-med-tilgangsliste.md): flere brukere fra en tilgangsliste. Endret av
  [0008](0008-tilgang-gis-i-appen.md): Access slipper inn alle med Google-konto, og Workeren avgjør hvem som er bruker.
  Endret av [0006](0006-apen-forside-og-personvern.md): Access står foran `/api/`, og forsiden, personvernsiden og de
  statiske filene er åpne.

## Bakgrunn
Flyloggen har turene til eieren og turer, spor og navn på rundt hundre andre piloter fra klubbens sider på
en annen flylogg. Ingen av dem skal kunne leses av andre enn eieren. Siden trenger innlogging, og den skal være
vanskelig å angripe for roboter.

## Beslutning
- Cloudflare Access står foran hele `flights.hofstad.net`. Policyen slipper bare inn én e-postadresse, som ligger i
  GitHub-miljøet og ikke i repoet.
- Innlogging bare med Google, uten engangskode på e-post. Totrinnsbekreftelsen i Google-kontoen er det andre trinnet.
- Workeren stoler ikke bare på at Access står foran: den sjekker JWT-en fra Access (signatur, utsteder, mottaker og
  utløp) på hver forespørsel til API-et ([src/access.js](../../src/access.js)).
- `/api/v1/` og `/api/mcp` slipper forbi Access, fordi de brukes av programmer med egne tokens (`fll_`). De gir
  bare lesing av egne turer, aldri data om klubbpilotene.
- Ingen Turnstile og ingen Bot Fight Mode. Access stopper alt før Workeren, og Bot Fight Mode kan stoppe
  MCP-klienter.
- Den falske innloggingen og testbrukerne fra prototypen finnes bare lokalt (`DEV_LOGIN=1` og localhost).

## Konsekvenser
- Uten innlogging i Google når ingen siden, statiske filer heller ikke.
- Nye brukere krever en endring i Access-policyen og i koblingen e-post → bruker. Det er løst med tilgangslisten i
  [0005](0005-flere-brukere-med-tilgangsliste.md).
- Google-klienten for innloggingen lages i Google Cloud Console, og id og hemmelighet legges i GitHub-miljøet.
- Utløper økten i Access, laster siden seg på nytt, og Access logger inn igjen.

## Alternativer som ble vurdert
- **Egen innlogging i appen (passord, passnøkler):** mer kode å sikre, og siden ville vært åpen for roboter.
- **Engangskode på e-post i Access:** et ekstra angrepspunkt, og e-posten har ofte svakere vern enn Google-kontoen.
- **Turnstile:** trengs ikke når ingen når siden uten innlogging.
