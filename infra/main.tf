# Cloudflare-ressursene til flyloggen. Workeren og domenet (custom domain) publiseres av wrangler i deploy.yml.

# Turer, brukere, klubbpiloter og startsteder
resource "cloudflare_d1_database" "flights" {
  account_id            = var.account_id
  name                  = "flights"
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

# Bare eieren slipper inn.
resource "cloudflare_zero_trust_access_policy" "owner" {
  account_id       = var.account_id
  name             = "flights: eieren"
  decision         = "allow"
  session_duration = var.session_duration
  include = [{
    email = { email = var.owner_email }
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

# Hele siden. Access sender rett videre til Google og godtar ingen andre innlogginger.
resource "cloudflare_zero_trust_access_application" "site" {
  account_id                 = var.account_id
  name                       = "flights"
  type                       = "self_hosted"
  domain                     = var.hostname
  destinations               = [{ type = "public", uri = var.hostname }]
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

# /api/v1/ og /api/mcp slipper forbi. Workeren krever Bearer-token der (src/publicapi.js).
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
