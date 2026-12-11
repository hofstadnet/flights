variable "account_id" {
  description = "Cloudflare-kontoen (HofstadNET)."
  type        = string
}

variable "hostname" {
  description = "Adressen siden svarer på."
  type        = string
}

variable "d1_location" {
  description = "Hvor D1-databasen lagres (weur = Vest-Europa)."
  type        = string
}

variable "r2_location" {
  description = "Hvor R2-bøtta lagres (WEUR = Vest-Europa)."
  type        = string
}

variable "session_duration" {
  description = "Hvor lenge en innlogging i Access varer."
  type        = string
}

variable "owner_email" {
  description = "E-postadressen som slipper inn. Fra GitHub-miljøet (TF_VAR_owner_email), aldri i repoet."
  type        = string
  sensitive   = true
}

variable "allowed_users" {
  description = "Andre som slipper inn: adresser skilt med ; eller linjeskift, med navn etter = om ønsket. Fra GitHub-miljøet (TF_VAR_allowed_users), aldri i repoet."
  type        = string
  sensitive   = true
  default     = ""
}

variable "google_client_id" {
  description = "OAuth-klienten i Google Cloud for innloggingen. Fra GitHub-miljøet."
  type        = string
  sensitive   = true
}

variable "google_client_secret" {
  description = "Hemmeligheten til OAuth-klienten i Google Cloud. Fra GitHub-miljøet."
  type        = string
  sensitive   = true
}

variable "state_passphrase" {
  description = "Passfrasen som krypterer state og planer. Fra GitHub-miljøet."
  type        = string
  sensitive   = true
}
