# 0042: Spørsmål om turene tolkes av en språkmodell, svaret kommer fra databasen

- **Status:** Vedtatt

## Bakgrunn
Eieren vil kunne spørre om turene i vanlig tekst, som «lengste tur med speedvinge» eller «alle turene fra ett sted til
et annet, med sporene på kartet» (29.12.2026). Erfaringen fra «Dagen forklart» i Været er at en språkmodell som tolker
rå tall selv, tar feil ofte, mens den skriver godt når koden alt har funnet og vurdert tallene.

## Beslutning
1. **Modellen velger, databasen svarer.** Modellen får bare faste, lesende oppslag med parametere (`find_place`,
   `find_flights`, `flight_stats`, `src/ask.js`), aldri SQL, og ser bare turene den som spør ellers ser i Flylogg.
2. **Svaret er koden sitt.** Tabellen, lenkene, kartet og hva som er brukt kommer fra oppslagene. Teksten fra modellen
   vises bare når alle tallene i den står i oppslagene, og er merket som skrevet av KI.
3. **Lite ut.** Modellen får dato, sted, landing, vinge, gren og tall. Aldri notater, e-post eller navn på andre
   piloter (P1, P2 …). Spørsmålene lagres og logges ikke, bare antall og tokens per måned.
4. **Prøve for eieren**, med den minste modellen først (Haiku 5.5, lett å bytte til Sonnet 5.6 i `app_kv` `ask`),
   tak per måned (standard 300 spørsmål) og egen nøkkel (`ASK_KEY`), adskilt fra nøkkelen i Været.
5. **«Fra A til B» er innom B**, ut fra sporet (innen 1 km), og svaret sier det. Sporene vises på Kart-siden som finnes
   (`#/kart?t=…`), ikke i et nytt kart.

## Konsekvenser
- Det modellen ikke har et oppslag for, kan den ikke svare på. Nye spørsmål krever nye oppslag i koden. Oppslagene gir
  `{ id, kind, rows }`, så Været og Kunnskap kan få egne oppslag senere uten å endre visningen.
- Spørsmålet og treffene sendes til en ekstern KI-tjeneste. Det står på personvernsiden.
- Kostnaden følges i `ask_usage` og vises under hvert svar.
- «Innom» sjekkes bare på egne spor, høyst 80 per spørsmål.
- Høyst fire oppslag per runde (`MAX_TOOLS`) og fem runder per spørsmål. Forbruket (`/api/ask/usage`) ser bare eieren.
- Spør eieren om alle turene, kan treffene også ha turer andre har delt og klubbturene, uten navn (P1, P2 …). Det
  står på personvernsiden. Slippes spørsmålene til flere (`audience: all`), trengs et tak per person i tillegg til
  taket per måned.

## Alternativer som ble vurdert
- **Fri SQL fra modellen:** kraftig, men vanskelig å holde innenfor tilgangen og lett å få feil tall.
- **All data til modellen:** dyrere, og flere opplysninger ut enn nødvendig.
- **Eget kart for svaret:** to kart å holde ved like. Kart-siden fikk heller et filter på turene.
