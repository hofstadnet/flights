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
   Under Google Auth Platform → Branding: appnavn «Flylogg», e-post for brukerstøtte, hjemmeside
   `https://flights.hofstad.net/`, personvernerklæring `https://hofstad.net/personvern/` (den gamle `https://flights.hofstad.net/personvern` sendes dit) og de autoriserte
   domenene `hofstad.net` og `cloudflareaccess.com`. Ikke last opp logo: da må appen verifiseres av Google. Publiser
   appen under Audience → Publish app, så trenger ikke nye brukere å stå som testbrukere. Hjemmesiden og
   personvernsiden er åpne uten innlogging ([beslutning 0006](../docs/decisions/0006-apen-forside-og-personvern.md)).
2. **Cloudflare-tokens for OpenTofu** (Manage Account → Account API Tokens → Create Token), *Entire Account*,
   utløp 1 år, ingen IP-filter (GitHub Actions har skiftende adresser):
   - `flights-tofu`: *Access* (apps og policyer), *Access: Identity Providers*, *D1* og *Workers R2 Storage*, alle
     Edit.
   - `flights-tofu-read`: de samme fire, men Read.
3. **Cloudflare-token for publisering:** `flights-deploy` (Manage Account → Account API Tokens → Create Token → Custom
   token), utløp 6 måneder, ingen IP-filter:
   - *Account → Workers: Editor*. Kan publisere, endre hemmeligheter og rulle tilbake Workerne på kontoen, men ikke lage
     eller slette dem, og når ikke D1, R2 eller andre tjenester. Ikke *Admin*.
   - *Zone → Workers Routes: Edit* for *Specific zone → hofstad.net*, fordi `wrangler deploy` setter domenet
     `flights.hofstad.net` hver gang.
   - Ikke *D1* og ikke *DNS*: publiseringen leser og skriver aldri i databasen, og domenet lager DNS-oppføringen selv.
     Editor bare for Workeren `flights` går ikke ennå, fordi Cloudflare ikke støtter det for custom domain.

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
   | `production` | `CLOUDFLARE_DEPLOY_TOKEN`, `OWNER_EMAIL`, `OWNER_ID`, `OWNER_NAME`, `TOKEN_KEY`, `ALLOWED_USERS` (valgfri) |

   `TOKEN_KEY` er nøkkelen som krypterer tokenet for appkoblingen i D1: 32 tilfeldige byte i base64url, f.eks. fra `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
6. **Repovariabelen** `TOFU_ENABLED=true` når nøklene er på plass.

## Nye brukere

Eieren gir tilgang i appen under Innstillinger › Brukere › Tilgang: e-postadressen til Google-kontoen, navn og
eventuelt klubb ([beslutning 0008](../docs/decisions/0008-tilgang-gis-i-appen.md)). Access slipper inn alle som
logger inn med Google, og Workeren avviser adresser som ikke har fått tilgang.

Google-appen er publisert, så nye brukere trenger ikke legges inn som testbrukere hos Google. Personen kan logge inn
med en gang.

Tilgang fjernes med «Fjern tilgang» på samme side. Dataene til brukeren ligger igjen i D1 og R2 til de slettes for hånd.

Adresser som skal stå fast utenom appen, kan ligge i secreten `ALLOWED_USERS` i miljøet `production`
([beslutning 0005](../docs/decisions/0005-flere-brukere-med-tilgangsliste.md)), skilt med semikolon, med navnet etter
`=` og klubben etter `|`: `ola@example.com=Ola Nordmann|klubba`. Kjør `node scripts/users.mjs` og lim inn hele lista;
skriptet setter secreten uten å skrive ut adressene og starter Build på `main`, som publiserer når testene har bestått.

For å samle alt i appen: klikk **Flytt til appen** under Tilgang. Workeren kopierer da alle på lista inn som tilganger i
appen. Fjern deretter secreten `ALLOWED_USERS` fra miljøet `production` og kjør Build på `main` (Actions → Build → Run workflow), så blir lista tom i Workeren.
