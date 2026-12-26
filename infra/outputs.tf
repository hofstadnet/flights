# Verdiene som skal inn i wrangler.jsonc etter første apply. Ingen av dem er hemmelige.
output "d1_database_id" {
  value = cloudflare_d1_database.flights.id
}

output "d1_ext_database_id" {
  description = "Databasen for klubbdataene (beslutning 0014). Settes som database_id for EXT_DB i wrangler.jsonc."
  value       = cloudflare_d1_database.flights_ext.id
}

output "access_aud" {
  description = "Mottakeren (aud) i JWT-en fra Access. Settes som ACCESS_AUD i wrangler.jsonc."
  value       = cloudflare_zero_trust_access_application.site.aud
}
