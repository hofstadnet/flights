# 0046: Ruter på tvers av alle turer, og spørsmål for VIP og Admin

- **Status:** Vedtatt

## Bakgrunn
«Spør om turene» (beslutning 0042) var en prøve bare for eieren, på Søk, og «fra A til B» ble bare sjekket på egne spor.
Eieren vil søke på tvers av alle turene eieren har tilgang til, også klubbturene, med ruter som «fra et startsted mot et
fjell via et annet», og vil at funksjonen skal være lett å finne for VIP og høyere.

## Beslutning
- Ruter sjekkes mot linjen fra avgangen gjennom termikkene til landingen fra analysen som alt er lagret, også for
  klubbsporene (`ext_track_stats`). Ingen klubbspor leses for et spørsmål. Egne spor leses når de er få nok (høyst 80).
  «Mot» er ikke det samme som å lande der: svaret skiller mellom turene som nådde fram (innen 1 km) og hvor nær de andre
  kom.
- Fjell og steder som ikke er startsteder, slås opp i stedsnavnregisteret (åpent API). Bare navnet sendes.
- Tilgangen er en rettighet i Konto (`ask`), som VIP har som utgangspunkt og Admin får gjennom `*`. Klubbturene følger
  fortsatt `clubflights` (beslutning 0041). Taket er per måned for alle (standard 1000) og per person (standard 60, ikke
  eieren).
- Egen side `#/spor` i menyen, med kartet i svaret og oppfølgingsspørsmål (de tre siste spørsmålene og svarene sendes med
  fra nettleseren, ingenting lagres).

## Konsekvenser
- Linjen gjennom termikkene er grovere enn sporet: grensen er 1,5 km, og en glidning rett over et sted uten termikk der
  kan telle som innom. Svaret sier hvor mange turer som er sjekket slik.
- Klubbturer uten analyse av sporet kan ikke sjekkes, og svaret sier hvor mange det gjelder.
- Antall spørsmål per person og måned lagres (intern id og et tall). Personvernsiden er oppdatert.

## Alternativer som ble vurdert
- Lese klubbsporene for hvert spørsmål: hundrevis av spor per spørsmål, for tregt og for dyrt.
- Eget felt for ruter uten KI: mister friheten i spørsmålet, og stedene må fortsatt tolkes.
