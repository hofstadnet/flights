---
name: flerperspektiv-vurdering
description: Vurder en ny oppgave, feil eller idé for flights fra flere perspektiver (data, UX, sikkerhet, personvern, arkitektur, leveranse og en motstemme), la dem utfordre hverandre fram til én anbefaling, og gjennomfør uten å involvere eieren.
---

# Flerperspektiv-vurdering av oppgaver i flights

Bruk denne når en ny oppgave kommer inn for flights.hofstad.net: en feil, en funksjon, en idé, et funn eller en
oppgave fra en gjennomgang. Målet er at hver endring er vurdert fra alle sider før den bygges, og at
perspektivene blir enige seg imellom, så eieren slipper å avgjøre faglige detaljer.

Metoden er felles for alle repoene og står i
[task-review.md](https://github.com/hofstadnet/guidelines/blob/main/task-review.md) i hofstadnet/guidelines (les den
først): avklaring, nivå, perspektivene, runden der de utfordrer hverandre, svarene «gjør nå», «gjør senere», «gjør
ikke» og «eieren velger», prioritet P1 til P4 og malen. Her står det som er spesielt for flights.

## Målene, i denne rekkefølgen

Når perspektivene er uenige, avgjør rekkefølgen:

1. **Ingen sårbarheter og ingen tapte data.** Brukerdata, klubbdata og spor skal ikke lekke, forfalskes eller gå tapt.
2. **Mest mulig og best mulig data om turer som er fløyet.** Flere turer, flere spor, riktige startsteder, vinger,
   vær og avledede tall som kan regnes om.
3. **God brukeropplevelse**, særlig for klubbmedlemmer på mobil og for eieren i Chrome på Windows.
4. **Lav drift og lav kostnad.** Gratis eller billige Cloudflare-tjenester, lite vedlikehold.

Et forslag som gir mer data, men svekker 1, endres til det ikke gjør det. Det forkastes ikke uten et alternativ.

## Slik gjør du det

1. **Les grunnlaget:** `AGENTS.md`, beslutningsnotatene i `docs/decisions/` som berører oppgaven, delen av
   `docs/funksjoner.md` som gjelder, og koden som skal endres. Les prosjektminnet hvis det finnes.
2. **Kontroller påstanden** i koden eller lokalt med oppdiktede data, og se etter samme oppgave i åpne issues, pull
   requests og «Avgjørelser som allerede er tatt» under. En sårbarhet som ikke er rettet, går i et utkast til security
   advisory, aldri i en issue, en pull request eller et branch-navn: repoet er offentlig.
3. **Vurder** med sjekklistene under. Liten oppgave: noen linjer. Vanlig: alle perspektivene. Følsom (`.github/`,
   `infra/`, `src/access.js`, `public/_headers`, `public/js/security.js`, `wrangler.jsonc`, datamodell, sletting eller
   hvem som ser hva): i tillegg en uavhengig gjennomgang med `/code-review` før merge.
4. **La perspektivene utfordre hverandre**, også motstemmen. Avgjør hvert punkt etter målene over. Skriv avgjørelsen,
   hvorfor, og hva som ville endret den, i én setning hver.
5. **Lag planen:** hva som bygges, i hvilken rekkefølge, tester, dokumenter, beslutningsnotat, tilbakerulling, og hva
   som er utenfor.
6. **Gjennomfør** etter `AGENTS.md`: gren, PR med grønne sjekker, dokumentasjon i samme PR.
7. **Spør eieren bare** om kostnad (betalt plan, nye tjenester som koster), noe som ikke kan angres (sletting av data
   i drift, endring i Access-policy), eller noe som endrer hvem som ser hva. Alt annet avgjøres her.
8. **Kontroller i drift** at problemet er borte (Status i appen og driftsvarselet), ikke bare at sjekkene er grønne.
9. **Rapporter** kort: hva som ble gjort, avgjørelsene der perspektivene var uenige, og lenke til PR-en. En avgjørelse
   som vil komme opp igjen, legges til under.

## Perspektivene og sjekklistene

### Data og datakvalitet
- Gir endringen flere turer, spor, startsteder, vinger eller vær i databasen, eller gjør den dataene riktigere?
- Tas originalen vare på, så alt avledet kan regnes om? Har avledede tall en versjon (`STATS_VERSION`-mønsteret)?
- Kan det lage doble turer, feil startstedsnavn (aldri filnavn som navn) eller tall som ikke kan stoles på?
- Kobles turer på tvers av kildene med én felles, testet regel?
- Har turen fortsatt én unik nøkkel per eier (beslutning 0018), og er nye felt med i kvalitetsflaggene der det passer?

### UX og funksjon
- Virker det på mobil (smal skjerm, tabeller som blir rader) og med tastatur? Kjør axe-core på siden som endres.
- Tom tilstand og første bruk: forstår en ny pilot hva som skal gjøres?
- Færrest mulig steg for å få turer inn. Ingen plassholdertekst eller «demo»-språk i det brukerne ser.
- Norsk bokmål, samme ord for samme ting, og feilmeldinger som sier hva brukeren kan gjøre.

### Sikkerhet (OWASP Top 10 og API Security Top 10)
- Tilgang: sjekkes innlogging og eierskap på serveren for hver ny rute? Synlighet avgjøres i SQL, andres turer gir 404.
- Ingen masseskriving: nye felt valideres med type og lengde, og bare felt i `SHARED` deles med andre.
- SQL bare med `bind`. HTML bare gjennom `esc()` og DOMPurify. Ingen nye `innerHTML` med rå data.
- Ingen nye eksterne kilder uten oppføring i `public/_headers`.
- Fellesdata (startstedsregisteret) skrives bare av eieren, eller via forslag som godtas. Tekst fra andre merkes som
  tredjepart i MCP-svar.
- Grenser på størrelse, antall og tid for alt brukeren kan sende inn. Logger uten IP, nettleserinfo og innhold.
- Ingen hemmeligheter, e-postadresser, ekte navn eller ekte spor i kode, tester eller commit-meldinger.

### Personvern og tredjeparter
- Er klubbdata fortsatt bare for eieren (beslutning 0004), og aldri i `/api/v1` eller `/api/mcp`? Pilotene har ikke
  selv valgt å være der, så flere mottakere krever at piloten har sagt ja eller har egen bruker.
- Trengs opplysningen for målet? Hentes bare det som trengs, og kan piloten slettes og sperres også for det nye?
- Kan samlede tall uten navn gi det samme? Med få piloter på et startsted kan også samlede tall peke på én person.
- Et spor viser hvor noen bor, lander og er. Er posisjoner før avgang og etter landing nødvendige?
- Tillater kilden bruken, og er hentingen rolig? Workeren henter aldri klubbturer selv.
- Personvernsiden oppdateres i samme PR når det som lagres, hvem som ser det, eller tjenestene endres.

### Arkitektur og drift
- Hvor mye leser og skriver det i D1 per kall? Tunge spørringer mot `ext_*` skal ikke stenge for innlogging og lagring.
  Bruk indekser og egne kolonner, ikke `json_extract` over hele tabellen.
- Skjemaendringer: små, bakoverkompatible, og ikke tunge indekser i første forespørsel etter publisering.
- Samtidig lagring: kan en endring gå tapt (siste vinner)? Prøves det igjen ved 503?
- Tidsavbrudd på alle utgående `fetch`. Er ny data med i sikkerhetskopien (beslutning 0011)?
- Logikk som trengs både i nettleseren og i Workeren, legges i felles moduler, ikke kopieres.
- Enhetstester for ny logikk, og en e2e-test med oppdiktede data for feil som er funnet i drift.

### Leveranse (DevSecOps og GitOps)
- Endringer i Cloudflare bare i `infra/` eller `wrangler.jsonc`. Actions låst til SHA, minimale `permissions`.
- Nye npm-pakker bare når det trengs, med eksakt versjon, kopiert av `scripts/vendor.mjs`.
- `npm run test:unit`, `npm run build && npm run check`, og e2e lokalt ved større endringer i `public/` eller `src/`.
- Beslutningsnotat når valget binder siden for lengre tid.
- Rører endringen andre repoer? Nye stier i det åpne API-et trenger fartsgrensen i `infra/` i hofstadnet-web. Nye
  hemmeligheter, miljøer og påkrevde sjekker står i `github.json` i hofstadnet/operations, og utløpsdatoer
  under Avansert › Avhengigheter på statussiden.

### Motstemmen
- Hva skjer hvis ingenting gjøres? Hvor mange merker det av de få som bruker siden?
- Finnes det i appen fra før, bare gjemt? Da er oppgaven å gjøre det synlig.
- Gir mer data svar på noe noen spør om, eller bare flere rader? Hva slags spørsmål skal dataene svare på?
- Går stabilitet foran akkurat nå, fordi feilbudsjettet er brukt opp (beslutning 0016)?

## Avgjørelser som allerede er tatt

Bruk disse som standard, så de ikke diskuteres på nytt:

- Nye turer er offentlige (alle innloggede) som standard. Valget skal vises tydelig ved import.
- Analyse av klubbspor gjøres først i nettleseren (Web Worker mens bokmerket henter) og lagres med versjon. Koden gjøres
  felles, så Workeren kan ta over senere.
- Ingen krav om eierens godkjenning av PR-er. I stedet uavhengig `/code-review` på følsomme stier, og e2e som stopper.
  Claude kan merge sin egen PR når sjekkene er grønne.
- Passord til kilden lagres aldri på serveren. Bokmerket blir, og hentingen flyttes ikke til Workeren uten et API eller
  tillatelse fra kilden (0004).
- Klubbdata ligger i egen database (0014), og feltene det spørres etter, er kolonner regnet ut fra originalen (0020).
- Et felles startstedsregister på tvers av kildene er utsatt til hentingen er ferdig: stor endring, risiko for feil
  koblinger og lite ny data imens.
- Flylogg er en app på telefonen med «del til» (0019). Service workeren tar bare imot filer og mellomlagrer ikke API-svar.
- Eierens navn og redaktørnavn tas ikke med i rådata fra kilden.

## Kjente funn og oppgaver

Gjennomgangene ligger utenfor repoet, i prosjektmappa og i dokumentet «Gjennomgang av Flylogg desember 2026» hos eieren.
Sjekk om en ny oppgave overlapper en oppgave der, og ta den med eller vis til den. Finnes de ikke i økten, holder det å
sjekke issues, pull requests og beslutningsnotatene.
