# Infrastruktur (OpenTofu)

Cloudflare-ressursene til flyloggen som kode: D1-databasene (`flights` og `flights-ext` for klubbdataene), R2-bøttene (sporfiler og sikkerhetskopi, med lås og opprydding), Google-innlogging og Access-appene.
Workeren, domenet `flights.hofstad.net` (custom domain) og hemmelighetene til Workeren publiseres av
jobben `deploy` i [ci.yml](../.github/workflows/ci.yml), etter at bygget og nettlesertestene har bestått.

```
infra/
  versions.tf        provider, backend (R2) og kryptering
  main.tf            ressursene
  variables.tf       variablene
  terraform.tfvars   verdiene (ingen hemmeligheter)
  outputs.tf         id-ene som skal inn i wrangler.jsonc
```

## Valg

- **Samme oppsett som hofstad.net:** OpenTofu, provideren låst i `versions.tf`, state kryptert i R2-bøtta
  `hofstadnet-tofu` (nøkkelen `flights/terraform.tfstate`). Se `infra/README.md` i hofstadnet-web for bakgrunnen.
- **Ingen hemmeligheter eller e-postadresser i repoet.** E-postadressen som slipper inn, Google-klienten og
  passfrasen kommer fra GitHub-miljøene som `TF_VAR_...`.
- **Rate limiting ligger i hofstadnet-web.** Gratisplanen gir én regel for hele sonen hofstad.net, og den eies av
  `infra/` i hofstadnet-web. Den dekker `/api/mcp` og alt under `/api/v1/` her: 20 kall per 10 sekunder per IP, deretter
  429 i 10 sekunder. Nye stier i det åpne API-et må legges til der. Workeren har i tillegg egne grenser per token
  ([beslutning 0017](../docs/decisions/0017-grenser-for-api-et.md)).
- **Lesing og skriving er skilt.** `plan` kjører i miljøet `tofu-plan` med tokens som bare kan lese. `apply` kjører
  i miljøet `cloudflare` etter godkjenning.

## Flyt

[infra.yml](../.github/workflows/infra.yml): `check` (fmt og validate) på alle endringer, `plan` på `main`, `apply`
etter godkjenning og `drift` hver mandag. `plan` og `apply` kjører bare når repovariabelen `TOFU_ENABLED` er `true`.

Etter første apply skal verdiene inn i `wrangler.jsonc` i en pull request:

- `tofu output d1_database_id` → `database_id`
- `tofu output d1_ext_database_id` → `database_id` for `EXT_DB`
- `tofu output access_aud` → `ACCESS_AUD`. Skal flere Access-apper slippe inn (for eksempel en samlet side på en annen
  adresse), skrives mottakerne etter hverandre med komma. Det samme gjelder i Været og Status.

Loggen fra apply-jobben viser begge under «Outputs».

## Utenfor koden (gjøres én gang)

Nøkler lages manuelt, fordi koden ikke skal kunne lage sine egne nøkler.

1. **Google-klienten:** Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID, type
   *Web application*. Authorized redirect URI: `https://yellow-sun-72e5.cloudflareaccess.com/cdn-cgi/access/callback`.
   Id og hemmelighet legges i begge miljøene som `GOOGLE_CLIENT_ID` og `GOOGLE_CLIENT_SECRET`.
   Under Google Auth Platform → Branding (verifisert 1.1.2027): appnavn «Hofstad.NET» og logoen til Hofstad.NET
   (120 × 120 px, fra `public/icon-512.png` i hofstadnet-web), e-post for brukerstøtte, hjemmeside
   `https://app.hofstad.net/`, personvernerklæring `https://app.hofstad.net/personvern/` og de autoriserte domenene
   `hofstad.net` og `cloudflareaccess.com`. Endres logo, navn eller adressene, må Google verifisere på nytt. Publiser
   appen under Audience → Publish app, så trenger ikke nye brukere å stå som testbrukere. Hjemmesiden og
   personvernsiden er åpne uten innlogging ([beslutning 0006](../docs/decisions/0006-apen-forside-og-personvern.md)).
2. **Cloudflare-tokens for OpenTofu** (Manage Account → Account API Tokens → Create Token), *Entire Account*,
   utløp 1 år, ingen IP-filter (GitHub Actions har skiftende adresser):
   - `flights-tofu`: *Access* (apps og policyer) Edit, og *Access: Identity Providers*, *D1* og *Workers R2 Storage*
     Read. Fornyeren (hofstadnet/token-rotator) lager det med rettighetene i `tokens.json` der. Endringer i innloggingen
     (Google-IdP), databasene og bøttene (livssyklus, lås) gjøres fra PC-en med et kortlivet token.
   - `flights-tofu-read`: de samme fire, men Read.
3. **Cloudflare-token for publisering:** `flights-deploy` lages og fornyes av fornyeren (hofstadnet/token-rotator), med
   rettighetene i `tokens.json` der: *Individual Workers Editor* bare for Workeren `flights`. Kan publisere, endre
   hemmeligheter og rulle tilbake `flights`, men ikke andre Workers, D1, R2 eller DNS. Publiseringen oppdaterer ikke
   domenet `flights.hofstad.net` (custom domain), som er satt opp fra før: rettighetene til domener gjelder hele kontoen.
   Nytt eller endret domene: `npx wrangler deploy` fra PC-en med et token som har *Account → Workers Scripts: Edit* og
   *Zone → Workers Routes: Edit*, og som slettes etterpå. `flights-tofu` har bare *D1* Read, så en ny database lages
   også fra PC-en.

   Jobben `token` i Build åpner en issue 30 dager før tokenet utløper. Byttet står i
   [docs/drift.md](../docs/drift.md#bytte-publiseringstokenet).
4. **R2-nøkler for state** (R2 → Manage API tokens → Create Account API token), begge bare for bøtta
   `hofstadnet-tofu`: `flights-tofu-state` (Object Read & Write) og `flights-tofu-state-read` (Object Read only).
   Bruk *Access Key ID* (32 tegn) og *Secret Access Key* (64 tegn), ikke *Token value*.
5. **GitHub-miljøene**, alle med bare `main` som tillatt gren:

   | Miljø | Secrets |
   |---|---|
   | `tofu-plan` | `CLOUDFLARE_API_TOKEN_READ`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (lesing), `TOFU_STATE_PASSPHRASE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
   | `cloudflare` (krever godkjenning) | `CLOUDFLARE_API_TOKEN`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (skriving), `TOFU_STATE_PASSPHRASE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
   | `production` | `CLOUDFLARE_DEPLOY_TOKEN`, `OWNER_EMAIL`, `OWNER_ID`, `OWNER_NAME`, `TOKEN_KEY`, `ASK_KEY` (valgfri) |

   `ASK_KEY` er API-nøkkelen til «Spør om turene» (`src/ask.js`, beslutning 0042), en egen nøkkel for Flylogg. Uten den er
   spørsmålene av. Legges inn med `gh secret set ASK_KEY --repo hofstadnet/flights --env production`, og utløpet føres i Status.

   `TOKEN_KEY` er nøkkelen som krypterer tokenet for appkoblingen i D1: 32 tilfeldige byte i base64url, f.eks. fra `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
6. **Repovariabelen** `TOFU_ENABLED=true` når nøklene er på plass.

## Nye brukere

Eieren gir tilgang i Konto › Admin (`konto/admin`, den felles kontoen i hofstadnet/account,
[beslutning 0037](../docs/decisions/0037-konto-avgjor-tilgangen.md)). Access slipper inn alle som logger inn med
Google, og Workeren avviser adresser Konto ikke har sagt ja til. Svarer ikke Konto, slipper bare eieren inn.

Google-appen er publisert, så nye brukere trenger ikke legges inn som testbrukere hos Google. Personen kan logge inn
med en gang.

Tilgang fjernes i Konto › Admin. Dataene til brukeren ligger igjen i D1 og R2 til eieren sletter brukeren under
Innstillinger › Brukere eller rydder for hånd.

Secreten `ALLOWED_USERS` og `scripts/users.mjs` er fjernet. Står secreten fortsatt i miljøet `production` eller i
Workeren, leses den ikke og kan slettes.
