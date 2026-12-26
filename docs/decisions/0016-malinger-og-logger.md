# 0016: Egne målinger, med navn fra OpenTelemetry og mål for tjenesten

- **Status:** Vedtatt

## Bakgrunn
Status-siden viser størrelse, svartider og feil fra egne tabeller. Spørsmålet var om målinger og logger bør følge åpne
standarder, og hva som bør bygges inn for å kunne drifte siden på en ryddig måte (SRE).

OpenTelemetry er standarden for målinger, logger og sporing. Cloudflare kan sende logger og sporing fra en Worker til en
mottaker i det formatet, men ikke målinger, verken sine egne eller våre (desember 2026). Sporingen tar med IP,
nettleserinfo og hele adressen, og er derfor av.

## Beslutning
- **Målingene** blir i egen database (`metrics_daily` og `metrics_api`), samlet per dag, uten bruker og adresse.
- **Loggene** er JSON med feltnavn fra OpenTelemetry (`src/log.js`): `event.name`, `http.route`,
  `http.response.status_code`, `error.type`. `http.route` er bare delen av API-et.
- **Mål for tjenesten** (SLO) for de siste 28 dagene vises på Status: 99,5 % av kallene uten feil på serveren, og 99 % på
  under 2 sekunder, med feilbudsjettet som er igjen. Er budsjettet brukt opp, går stabilitet foran nye funksjoner.
  Siden og hentingen av klubbdata har hvert sitt budsjett.
- **Varsling** er driftsvarselet som finnes fra før (helsesjekken og GitHub-issue). Det varsler også når budsjettet brukes
  opp minst fire ganger så fort som målet tåler.
- Ingenting sendes til en ekstern tjeneste.

## Konsekvenser
- Loggene kan telles og filtreres på del av API-et og type feil, og kan senere sendes videre uten ny kode: det er et valg i
  `wrangler.jsonc` og en mottaker.
- En mottaker er en ny tjeneste som får data. Den krever et nytt notat, oppdatert personvernside og eierens ja.
- Svartidene er et snitt og antall over 2 sekunder, ikke persentiler. Det holder for målene over.

## Alternativer som ble vurdert
- **Ekstern plattform for observabilitet** (Grafana Cloud, Honeycomb og lignende): gir søk og varsler, men er enda en tjeneste
  å drifte og en ny mottaker av data, for en side med få brukere.
- **OpenTelemetry-bibliotek i Workeren**: mer kode i hvert kall, og målingene måtte fortsatt hatt en mottaker.
- **Slå på sporing**: nyttig ved feilsøking, men tar med IP og hele adressen.
