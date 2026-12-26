// Feil i loggen som JSON med faste felt, så de kan telles og filtreres. Navnene følger OpenTelemetry (beslutning 0016).
// Aldri IP, nettleserinfo, adressen som ble brukt eller innhold: http.route er bare delen av API-et (areaOf i src/status.js).
export function logError(message, fields = {}) {
  console.error({ message, severity_text: 'ERROR', 'service.name': 'flights', ...fields });
}
