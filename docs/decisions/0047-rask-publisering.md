# 0047: Rask publisering, med hele settet nettlesertester etter publiseringen

- **Status:** Vedtatt

## Bakgrunn
En endring brukte rundt en halvtime fra pull request til drift (målt 1.1.2027 på PR 199–216): 15–18 minutter med
nettlesertester på pull requesten, de samme testene i køen i 12–19 minutter, og 2 minutter publisering. Eieren er
eneste bruker av Flylogg, er midt i et utviklingsløp og vil ha endringene raskt i drift, uten å godkjenne noe selv.
Automatisk tilbakerulling finnes alt (røyktesten i `deploy`, beslutning 0015).

## Beslutning
- Til vanlig: bygg, enhetstester, CSP, sikkerhetssjekkene og et lite utvalg nettlesertester før publisering, og hele
  settet på main samtidig med og etter publiseringen. Feiler det, settes Workeren tilbake, og en issue og en kommentar
  på pull requesten sier fra. Mens issuen er åpen, testes alt fullt før publisering.
- Hele settet før publisering, som før, for endringer i database og skjema, sletting, innlogging og tilganger,
  sikkerhetsoppsettet i nettleseren og bygge- og testoppsettet, fordi tilbakerulling ikke retter data.
- Repovariabelen `E2E_BEFORE_DEPLOY` = `true` slår på full test for alt. Den settes når andre enn eieren bruker Flylogg.
- Kjøringene på main går side om side. Bare kjøringen for det nyeste på main publiserer, så en eldre versjon aldri
  legges over en nyere.

## Konsekvenser
- Fra pull request til drift går fra rundt 30 til rundt 5 minutter.
- En feil som bare hele settet fanger, kan være i drift i opptil et kvarter før den settes tilbake. Det er greit så
  lenge eieren er eneste bruker, og ikke greit når flere bruker siden: da slås variabelen på.
- Tilbakerullingen setter bare Workeren tilbake, aldri databasen. Derfor er de endringene unntatt.
- Sikkerhetssjekkene (CodeQL, avhengigheter, workflow-security) og røyktesten er uendret.

## Alternativer som ble vurdert
- Hele settet bare i køen: halverer tiden, men gir fortsatt et kvarter før drift.
- Flere deler av testene: hjelper lite når hele orgen har rundt 20 samtidige jobber og flere pull requests er i gang.
- Gjenbruke grønne resultater fra pull requesten i køen: treet i køen er nesten aldri likt, fordi flere slås sammen.
