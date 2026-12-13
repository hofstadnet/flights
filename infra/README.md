# Infrastruktur (OpenTofu)

Cloudflare-ressursene til flyloggen som kode: D1-databasen, R2-bøtta, Google-innlogging og Access-appene.
Workeren, domenet `flights.hofstad.net` (custom domain) og hemmelighetene til Workeren publiseres av
[deploy.yml](../.github/workflows/deploy.yml).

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
  429 i 10 sekunder. Nye stier i det åpne API-et må legges til der.
- **Lesing og skriving er skilt.** `plan` kjører i miljøet `tofu-plan` med tokens som bare kan lese. `apply` kjører
  i miljøet `cloudflare` etter godkjenning.

## Flyt

[infra.yml](../.github/workflows/infra.yml): `check` (fmt og validate) på alle endringer, `plan` på `main`, `apply`
etter godkjenning og `drift` hver mandag. `plan` og `apply` kjører bare når repovariabelen `TOFU_ENABLED` er `true`.

Etter første apply skal to verdier inn i `wrangler.jsonc` i en pull request:

- `tofu output d1_database_id` → `database_id`
- `tofu output access_aud` → `ACCESS_AUD`

Loggen fra apply-jobben viser begge under «Outputs».

## Utenfor koden (gjøres én gang)

Nøkler lages manuelt, fordi koden ikke skal kunne lage sine egne nøkler.

1. **Google-klienten:** Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID, type
   *Web application*. Authorized redirect URI: `https://yellow-sun-72e5.cloudflareaccess.com/cdn-cgi/access/callback`.
   Id og hemmelighet legges i begge miljøene som `GOOGLE_CLIENT_ID` og `GOOGLE_CLIENT_SECRET`.
   Under Google Auth Platform → Branding: appnavn «Flylogg», e-post for brukerstøtte, hjemmeside
   `https://flights.hofstad.net/`, personvernerklæring `https://flights.hofstad.net/personvern` og de autoriserte
   domenene `hofstad.net` og `cloudflareaccess.com`. Ikke last opp logo: da må appen verifiseres av Google. Publiser
   appen under Audience → Publish app, så trenger ikke nye brukere å stå som testbrukere. Hjemmesiden og
   personvernsiden er åpne uten innlogging ([beslutning 0006](../docs/decisions/0006-apen-forside-og-personvern.md)).
2. **Cloudflare-tokens for OpenTofu** (Manage Account → Account API Tokens → Create Token), *Entire Account*,
   utløp 1 år, ingen IP-filter (GitHub Actions har skiftende adresser):
   - `flights-tofu`: *Access* (apps og policyer), *Access: Identity Providers*, *D1* og *Workers R2 Storage*, alle
     Edit.
   - `flights-tofu-read`: de samme fire, men Read.
3. **Cloudflare-token for publisering:** `flights-deploy`: *Entire Account*: *Workers* (Editor) og *D1* (Edit).
   *Specific domains → hofstad.net*: *Workers Routes* og *DNS* (Edit).
4. **R2-nøkler for state** (R2 → Manage API tokens → Create Account API token), begge bare for bøtta
   `hofstadnet-tofu`: `flights-tofu-state` (Object Read & Write) og `flights-tofu-state-read` (Object Read only).
   Bruk *Access Key ID* (32 tegn) og *Secret Access Key* (64 tegn), ikke *Token value*.
5. **GitHub-miljøene**, alle med bare `main` som tillatt gren:

   | Miljø | Secrets |
   |---|---|
   | `tofu-plan` | `CLOUDFLARE_API_TOKEN_READ`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (lesing), `TOFU_STATE_PASSPHRASE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
   | `cloudflare` (krever godkjenning) | `CLOUDFLARE_API_TOKEN`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (skriving), `TOFU_STATE_PASSPHRASE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
   | `production` | `CLOUDFLARE_DEPLOY_TOKEN`, `OWNER_EMAIL`, `OWNER_ID`, `OWNER_NAME`, `TOKEN_KEY`, `ALLOWED_USERS` (valgfri) |

   `TOKEN_KEY` er nøkkelen som krypterer pgpilot-tokenet i D1: 32 tilfeldige byte i base64url, f.eks. fra `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
6. **Repovariabelen** `TOFU_ENABLED=true` når nøklene er på plass.

## Nye brukere

Eieren gir tilgang i appen under Innstillinger › Brukere › Tilgang: e-postadressen til Google-kontoen, navn og
eventuelt klubb ([beslutning 0008](../docs/decisions/0008-tilgang-gis-i-appen.md)). Access slipper inn alle som
logger inn med Google, og Workeren avviser adresser som ikke har fått tilgang.

1. Så lenge Google-appen står i Testing: legg adressen inn som testbruker (Google Auth Platform → Audience → Test
   users). Etter at appen er publisert, trengs ikke dette.
2. Gi tilgang i appen. Personen kan logge inn med en gang.

Tilgang fjernes med «Fjern tilgang» på samme side. Dataene til brukeren ligger igjen i D1 og R2 til de slettes for hånd.

Adresser som skal stå fast utenom appen, kan ligge i secreten `ALLOWED_USERS` i miljøet `production`
([beslutning 0005](../docs/decisions/0005-flere-brukere-med-tilgangsliste.md)), skilt med semikolon, med navnet etter
`=` og klubben etter `|`: `ola@example.com=Ola Nordmann|klubba`. Kjør `node scripts/users.mjs` og lim inn hele lista;
skriptet setter secreten uten å skrive ut adressene og starter Deploy.

For å samle alt i appen: klikk **Flytt til appen** under Tilgang. Workeren kopierer da alle på lista inn som tilganger i
appen. Fjern deretter secreten `ALLOWED_USERS` fra miljøet `production` og kjør Deploy, så blir lista tom i Workeren.
