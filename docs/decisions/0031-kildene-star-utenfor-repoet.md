# 0031: Navnene og adressene på kildene står utenfor repoet

- **Status:** Vedtatt

## Bakgrunn
Repoet er offentlig. Eieren bestemte 26.12.2026 at det som ligger i GitHub, skal være nøytralt overfor kildene siden
henter fra: ingen navn eller adresser i kode, filnavn, tester, dokumentasjon, commits, grennavn eller pull requests.
Det gjelder alle kildene, også de åpne. Kildehenvisningen skal vises i selve tjenesten.

## Beslutning
- Koden kjenner bare nøytrale nøkler (`tiles.topo`, `geo.names`, `ext`, `app`, `server.forecast` …). Adressene, navnene,
  krediteringene og listene (startstedsregisteret, klubbregisteret) står i oppsettet i D1 (`app_kv`, nøkkelen `sources`),
  lokalt i variabelen `SOURCES` ([docs/kilder.md](../kilder.md)).
- Nettleseren får oppsettet uten `server` fra `/sources.json` og viser navnene og krediteringene derfra.
- Content-Security-Policy for siden lages av Workeren fra adressene i oppsettet. `public/_headers` har ingen tjenester
  utenfor siden.
- Kilden for klubbturene heter `ext` og appkoblingen `app` i koden, i lagrede data (`extRef`, `appRef`) og i
  adressene (`/api/app/`, `#/kilde`). Bokmerket heter `js/bokmerke.js`, og den gamle adressen virker fortsatt fra
  `server.legacy.bookmark`, så bokmerker som allerede er dratt til bokmerkelinja, ikke må lages på nytt.
- Arbeidsflyten Kilder stopper ordene i hemmeligheten `SOURCE_TERMS`. Ordlista står ikke i repoet.
- Historikken i git skrives ikke om her. Det avgjøres for alle repoene samlet.

## Endring 26.12.2026
Eieren har snevret inn regelen: bare kildene siden henter fra uten åpent API (turkilden, konkurransesidene,
klubbregisteret og lignende) skal holdes ute av repoet. Åpne API-er, produsenter og leverandører kan nevnes, og siden
kan lenke til kildene. Resten står ved lag: koden er nøytral, oppsettet ligger i D1, og ordlista i `SOURCE_TERMS` har
bare kildene som skal holdes ute.

## Konsekvenser
- Uten oppsettet virker siden uten kart, oppslag og henting. Et nytt miljø trenger oppsettet før det er komplett.
- Oppsettet må tas vare på utenfor repoet. Det ligger i hoveddatabasen (med D1 sin tidsreise i 30 dager), og en kopi
  holdes utenfor GitHub. Det er ikke med i sikkerhetskopien, fordi `app_kv` også har nøkler for innloggingen.
- Testene bruker et oppdiktet oppsett (`tests/support/sources.mjs`) med adresser på `example.invalid`.
- Tolkningen av svarene (felter, stier og formater) står fortsatt i koden, uten navnet på tjenesten.

## Alternativer som ble vurdert
- Hemmeligheter i Workeren: tungt for lister og maler, og må settes på nytt ved hver endring.
- Navnene i en fil som ikke sjekkes inn: virker ikke i CI og ved publisering fra GitHub.
