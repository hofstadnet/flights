# 0010: Konkurranser hentes fra kilder uten offisielt API

- **Status:** Vedtatt

## Bakgrunn
Piloter i klubben vil vite om kommende konkurranser (XC og hike & fly) i hele verden. En pilot har et eget skript som
sjekker kildene og sender varsler. Siden skal vise det samme for alle med tilgang. Ingen av de aktuelle kildene har et
offisielt API: den ene kilden svarer med JSON til sin egen søkeside, og den andre legger listen som JSON i HTML-en.

## Beslutning
Workeren henter fra de to kildene med en cron hver 6. time, lagrer konkurransene i D1 og viser dem under
«Konkurranser». Hentingen er rolig (få forespørsler per kjøring, eget User-Agent med adressen til personvernsiden), og
bare offentlige opplysninger om konkurransene lagres. Nettleseren henter ingenting fra kildene, så CSP-en er uendret.

## Konsekvenser
- Endrer en kilde siden sin, kommer den tom tilbake. Da står de forrige dataene, og siden sier fra etter tre tomme
  kjøringer. Tolkingen i `src/competitions.js` må da rettes, med enhetstestene i `tests/unit/competitions.test.mjs`.
- Ber en kilde oss om å slutte, fjernes den fra `GETTERS` i `src/competitions.js`.
- Varsler (push, e-post eller kalenderfeed) er ikke med ennå.

## Alternativer som ble vurdert
- Den offisielle kalenderen: har bare sanksjonerte konkurranser, som også står hos den første kilden.
- XContest: har ligaer, men ingen konkurransekalender.
- Å hente fra nettleseren: krever åpninger i CSP-en, og kildene har ikke CORS.
