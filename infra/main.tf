# Cloudflare-ressursene til flyloggen. Workeren og domenet (custom domain) publiseres av jobben deploy i ci.yml.

# Turer, brukere, klubbpiloter og startsteder
resource "cloudflare_d1_database" "flights" {
  account_id            = var.account_id
  name                  = "flights"
  primary_location_hint = var.d1_location
  read_replication = {
    mode = "disabled"
  }
}

# Klubbdataene: turer og analyse av spor hentet fra andre flylogger (beslutning 0014). Egen database, så tunge spørringer
# mot dem ikke stenger for innlogging og lagring av egne turer, og hver database holder seg under 500 MB.
resource "cloudflare_d1_database" "flights_ext" {
  account_id            = var.account_id
  name                  = "flights-ext"
  primary_location_hint = var.d1_location
  read_replication = {
    mode = "disabled"
  }
}

# Sporfiler (IGC, KML). Privat bøtte uten offentlig adresse. Bare Workeren leser og skriver.
resource "cloudflare_r2_bucket" "tracks" {
  account_id = var.account_id
  name       = "flights-tracks"
  location   = var.r2_location
}

# Sikkerhetskopien av brukerdataene, klubbdataene og sporfilene (beslutning 0011, src/backup.js). Egen bøtte, så en feil
# i den første ikke rammer kopien.
resource "cloudflare_r2_bucket" "backup" {
  account_id = var.account_id
  name       = "flights-backup"
  location   = var.r2_location
}

# Databasekopiene kan verken slettes eller overskrives de første 30 dagene, heller ikke av Workeren. En feil i koden eller
# et lekket token kan dermed ikke ta kopiene samtidig med databasen. Filene (t/, img/, x/) er ikke låst: de speiler
# kilden, og et spor som endres, må kunne skrives på nytt.
resource "cloudflare_r2_bucket_lock" "backup" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.backup.name
  rules = [
    {
      id        = "db-30-dager"
      enabled   = true
      prefix    = "db/"
      condition = { type = "Age", max_age_seconds = 30 * 86400 }
    },
    {
      id        = "ext-30-dager"
      enabled   = true
      prefix    = "ext/"
      condition = { type = "Age", max_age_seconds = 30 * 86400 }
    },
  ]
}

# R2 sletter de gamle databasekopiene, så det ikke avhenger av koden: dagsfilene etter 31 dager og klubbdataene (én kopi
# per uke) etter 35. Det som slettes på siden, er dermed ute av kopien etter høyst fem uker (personvernsiden).
resource "cloudflare_r2_bucket_lifecycle" "backup" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.backup.name
  rules = [
    {
      id                                 = "Default Multipart Abort Rule"
      enabled                            = true
      conditions                         = { prefix = "" }
      abort_multipart_uploads_transition = { condition = { type = "Age", max_age = 7 * 86400 } }
    },
    {
      id                        = "db-31-dager"
      enabled                   = true
      conditions                = { prefix = "db/" }
      delete_objects_transition = { condition = { type = "Age", max_age = 31 * 86400 } }
    },
    {
      id                        = "ext-35-dager"
      enabled                   = true
      conditions                = { prefix = "ext/" }
      delete_objects_transition = { condition = { type = "Age", max_age = 35 * 86400 } }
    },
  ]
}

# Innlogging med Google. Klienten lages i Google Cloud Console (se infra/README.md).
resource "cloudflare_zero_trust_access_identity_provider" "google" {
  account_id = var.account_id
  name       = "Google"
  type       = "google"
  config = {
    client_id     = var.google_client_id
    client_secret = var.google_client_secret
  }
}

# Alle som logger inn med Google, slipper gjennom Access til /api/. Workeren avgjør hvem som har tilgang: eieren,
# tilgangslisten (ALLOWED_USERS) og tilgangene eieren gir i appen (src/access.js, beslutning 0008). Andre får 403.
resource "cloudflare_zero_trust_access_policy" "owner" {
  account_id       = var.account_id
  name             = "flights: innlogging med Google"
  decision         = "allow"
  session_duration = var.session_duration
  include = [{
    login_method = { id = cloudflare_zero_trust_access_identity_provider.google.id }
  }]
}

# Det åpne API-et og MCP har egne tokens (fll_) og må nås av programmer uten innlogging i nettleseren.
resource "cloudflare_zero_trust_access_policy" "api_bypass" {
  account_id = var.account_id
  name       = "flights: API med token"
  decision   = "bypass"
  include = [{
    everyone = {}
  }]
}

# Innloggingen og API-et under /api/. Forsiden, personvernsiden og de statiske filene er åpne (beslutning 0006).
# Forsiden starter innloggingen med /api/login. Access sender rett videre til Google og godtar ingen andre innlogginger.
resource "cloudflare_zero_trust_access_application" "site" {
  account_id                 = var.account_id
  name                       = "flights"
  type                       = "self_hosted"
  domain                     = "${var.hostname}/api"
  destinations               = [{ type = "public", uri = "${var.hostname}/api" }]
  allowed_idps               = [cloudflare_zero_trust_access_identity_provider.google.id]
  auto_redirect_to_identity  = true
  app_launcher_visible       = false
  session_duration           = var.session_duration
  http_only_cookie_attribute = true
  same_site_cookie_attribute = "lax"
  enable_binding_cookie      = false
  policies = [{
    id         = cloudflare_zero_trust_access_policy.owner.id
    precedence = 1
  }]
}

# /api/v1/ og /api/mcp slipper forbi. Den mer spesifikke stien vinner over /api. Workeren krever Bearer-token der
# (src/publicapi.js).
resource "cloudflare_zero_trust_access_application" "api" {
  account_id = var.account_id
  name       = "flights: API"
  type       = "self_hosted"
  domain     = "${var.hostname}/api/v1"
  destinations = [
    { type = "public", uri = "${var.hostname}/api/v1" },
    { type = "public", uri = "${var.hostname}/api/mcp" },
  ]
  app_launcher_visible = false
  policies = [{
    id         = cloudflare_zero_trust_access_policy.api_bypass.id
    precedence = 1
  }]
}
