# Oppsettet for kildene

Flyloggen bruker andre tjenester til kart, stedsnavn, høyde, vær, luftrom, konkurranser, klubbregisteret, startstedsregisteret
og kilden for klubbturene. Kildene uten åpent API (turkilden, konkurransesidene, klubbregisteret og lignende) står aldri
i repoet: ikke i kode, tester, dokumentasjon, commits eller pull requests. Åpne API-er, produsenter og leverandører kan
nevnes ([beslutning 0031](decisions/0031-kildene-star-utenfor-repoet.md)). Koden kjenner bare nøytrale nøkler, og
adressene, navnene og krediteringene ligger i et oppsett utenfor repoet. Kildehenvisningen vises i selve siden.

## Hvor oppsettet ligger

| Hvor | Hva |
|---|---|
| D1, tabellen `app_kv`, nøkkelen `sources` | Oppsettet i drift, som JSON. Leses av `src/sources.js`, med hurtigbuffer på ett minutt. |
| Variabelen `SOURCES` | Lokalt (`.dev.vars`) og i testene. Går foran databasen. |
| `tests/support/sources.mjs` | Det oppdiktede oppsettet testene bruker, med adresser på `example.invalid`. |

Mangler oppsettet eller en del av det, virker siden uten den delen: ingen kart, ingen oppslag, ingen henting.

Slik endres oppsettet i drift (bare eieren, med en kopi av JSON-en som ikke sjekkes inn):

```sh
npx wrangler d1 execute flights --remote --command "INSERT INTO app_kv (key, value) VALUES ('sources', json('$(cat sources.json)')) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
```

## Hva nettleseren får

`/sources.json` gir hele oppsettet unntatt `server`. Siden laster det før den starter (`public/js/sources.js`,
`window.Src`). Content-Security-Policy for `/` og `/index.html` lages av Workeren fra de samme adressene
(`pageCsp` i `src/sources.js`), så bare opprinnelsene i oppsettet er tillatt. `public/_headers` har den samme CSP-en
uten noen tjenester utenfor siden, og `npm run check` stopper avvik.

## Nøklene

Adressene er maler der `{navn}` fylles inn. `box` er et område `[[sør, vest], [nord, øst]]` der tjenesten gjelder.
`label` er navnet som vises i siden, og `attr` er krediteringen på kartet.

| Nøkkel | Brukes til | Felter |
|---|---|---|
| `tiles.topo` | Detaljert kart for et område | `url` (`{z}` `{x}` `{y}`), `attr`, `max`, `box`, `label` |
| `tiles.base` | Kart for hele verden, under topo der den har hull | `url`, `attr`, `label` |
| `tiles.sat`, `tiles.shade` | Flyfoto og relieff | `url`, `attr`, `max`, `label` |
| `tiles.elev` | Høydefliser til 3D (fargekodet høyde) | `url` |
| `links.map` | Lenke til et punkt i et kart utenfor siden | mal med `{lat}` `{lon}` `{z}` |
| `links.wingtest` | Testene av vingene på modellsiden (`src/wingspecs.js`) | `label` (testorganet), `report` (rapporten, `{id}`), `rating` (vurderingen, `{id}`), `ratingLabel` |
| `geo.pois` | Startsteder merket i kartdataene | `url` (spørring med POST), `label`, `link` (`{type}` `{id}`) |
| `geo.names` | Stedsnavn nær et punkt | `url` (`{lat}` `{lon}` `{r}` `{n}` `{page}`), `label`, `box` |
| `geo.muni` | Fylke og kommune for et punkt | `url` (`{lat}` `{lon}`), `box`, `country` |
| `geo.reverse`, `geo.search` | Stedsnavn og søk utenfor området | `url` (`{lat}` `{lon}` `{zoom}`, `{q}`), `label`, `gap` (ms mellom kall) |
| `geo.heights` | Høyden på toppene i 3D | `url` (`{pts}`) |
| `geo.elevation` | Terrenghøyde for nye startsteder | `url` (`{lats}` `{lons}`), `label` |
| `wx.hist` | Modellvind for dagen på tursiden | `url` (`{lat}` `{lon}` `{date}` `{vars}`), `label` |
| `wx.forecast`, `wx.reanalysis` | Navnene på varselet og reanalysen | `label` |
| `credits` | Kildene som vises under kart og oppslag | liste med `{ text, url }` |
| `ext` | Kilden for klubbturene og startstedene | `label`, `origin`, `home`, `host`, `page`, `links.trip`, `links.start`, `links.pilot` (`{id}` `{country}`) |
| `app` | Appkoblingen | `label`, `extPlatform` (kildenavnet appen bruker for turer importert fra `ext`) |
| `register` | Startstedsregisteret til klubben | `label`, `short`, `sites` (startsteder og landinger). `url` på hvert sted er også siden Workeren leser teksten fra (`src/sitetext.js`) |
| `clubs` | Klubbregisteret | `label`, `link` |
| `server.forecast` | Værvarselet Workeren lagrer | `url`, `surface`, `upper` (modellene) |
| `server.app` | Appkoblingen | `base` |
| `server.competitions` | Konkurransekalenderne | `paged` (`base`, `label`), `embedded` (`base`, `label`, `var`) |
| `server.clubs` | Klubbregisteret | `list` (`id`, `name`, `city`, `lat`, `lon`, `web`, `training`), `short` (id → kortnavn) |
| `server.market` | Testlista over godkjent utstyr til den ukentlige sjekken av nytt utstyr (`src/market.js`) | `label`, `lists` (`{ kind, url }`, kind er `glider`, `harness` eller `reserve`), `format` (`row`, `name`, `maker`, `test`, `date`: regulære uttrykk med verdien i gruppe 1, `strip`: det som fjernes foran navnet) |
| `server.ownerClub` | Klubben til eieren | id i `clubs` |
| `server.legacy.bookmark` | Bokmerket som er dratt til bokmerkelinja før navnet ble endret | `path`, `global` |

## Sjekken i CI

Arbeidsflyten Kilder (`.github/workflows/sources.yml`) søker gjennom filene og commit-meldingene i pull requesten etter
ordene i hemmeligheten `SOURCE_TERMS` (ett ord per linje): kildene som skal holdes ute av repoet. Ordene står bare i
hemmeligheten. Mangler den, hoppes
sjekken over. Lokalt: `SOURCE_TERMS="$(cat ord.txt)" node scripts/check-sources.mjs`.
