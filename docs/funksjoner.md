# Funksjoner

Hva flyloggen gjør, og hvor koden ligger: opplasting av IGC, KML, GPX og ZIP, analyse, XC-poeng, 3D, barogram,
statistikk, utstyr, klubb og dagsvisning. Turene lagres i en Cloudflare Worker med D1 og R2.

På flights.hofstad.net logger Cloudflare Access inn ([beslutning 0002](decisions/0002-cloudflare-access.md)), og
Access står foran `/api/`. Forsiden og personvernsiden er åpne ([0006](decisions/0006-apen-forside-og-personvern.md)).
Lokalt (`npm run dev`, http://localhost:4341/) finnes testbrukere med falsk innlogging. Tilgangen håndheves på
serveren i begge tilfeller. Lokalt ligger dataene i `.state` og overlever omstart.

## Lagring og tilgang

| Hva | Hvor |
|---|---|
| Brukere, økter, turer (metadata og statistikk), vinger, egne flysteder | D1 (`src/worker.js` lager tabellene selv) |
| Sporfiler (IGC, GPX, KML) | R2, nøkkel `t/<tur-id>`, med eieren i metadata. Bytene lagres slik de ble lastet opp: UTF-8, eller Latin-1 (merket `enc: latin1`) for instrumenter som skriver det, så «Last ned spor» gir originalfilen og signaturen i en IGC stemmer |
| Tema (lyst, mørkt, som systemet) og design (Flylogg eller Fjord) | localStorage i nettleseren |
| Tidsvinduene for klubbpiloter (`extAir`) | localStorage, slettes ved utlogging, når innloggingen er borte og når en annen bruker logger inn (`flylogg.localOwner` husker hvem dataene hører til) |

Synlighet per tur: **privat** (bare eieren), **klubb** (medlemmer av samme klubb) eller **offentlig** (alle innloggede).
Standard for nye turer er offentlig (alle innloggede, og bare de eieren har gitt tilgang, kan logge inn), og kan endres på Turer-siden, der også mange turer kan endres samtidig.

Serveren:

- avgjør synlighet i SQL-spørringen, så turer man ikke har tilgang til, aldri sendes til nettleseren
- svarer 404 både for «finnes ikke» og «ikke din» på turer og spor
- lar bare eieren endre og slette turer og spor
- sender aldri notater, vinge-id, hendelser eller vurdering til andre enn eieren. Vingenavnet og sporfilen slik den
  ble lastet opp (med navn og vinge fra fila og posisjoner før avgang og etter landing), får alle som kan se turen.
  Det står i teksten på Turer-siden og på personvernsiden.
- sletter sporet i R2 før turen i D1. Feiler R2, står begge igjen, og et nytt forsøk fullfører. Et spor som er blitt
  liggende uten tur (etter et avbrudd før denne rekkefølgen), slettes ved et nytt forsøk når sporet er merket med
  samme eier
- svarer `Cache-Control: no-store` på andres profilbilder, så nettleseren ikke gjenbruker et bilde etter at
  delingen er slått av. Ditt eget bilde og klubblogoen huskes i fem minutter
- bruker i drift Cloudflare Access sin cookie (`CF_Authorization`, HttpOnly, SameSite=Lax, 24 timer, se
  `infra/main.tf`). Lokalt brukes en egen økt-cookie med HttpOnly og SameSite=Strict, der bare SHA-256 av
  øktnøkkelen lagres. Begge steder kreves hodet `X-Flylogg: 1` og samme opphav på alle endringer (CSRF)
- logger ingenting fra forespørselen

Lokalt viser forsiden testbrukere i stedet for Google: eieren (klubben), klubbmedlem og gjest utenfor klubben. Det
finnes ingen eksempeldata: importer egne spor for å teste.

## Forside og personvern

Forsiden og personvernsiden er åpne for alle ([beslutning 0006](decisions/0006-apen-forside-og-personvern.md)):

- `/` er `public/index.html`. Uten innlogging viser den hva Flylogg er, og en boks for innlogging. Med innlogging
  vises appen.
- «Logg inn med Google» går til `/api/login`. Access står foran `/api/` og logger inn med Google, og Workeren sender
  tilbake til `/`. Siden man var på (`#/…`), huskes i `sessionStorage` og åpnes etter innloggingen.
- Logger brukeren ut, eller er innloggingen borte (svar 401 eller videresending fra Access), lastes siden på nytt og
  viser forsiden. Svar som kommer etterpå, gis ikke videre (`leaving` i `store.js`), så det ikke dukker opp
  feilmeldinger mens siden lastes.
- `/personvern` er `public/personvern.html`: hva som lagres, hvem som ser det, hvilke tjenester siden bruker, og
  sletting. Den lenkes fra forsiden, fra sidemenyen i appen og fra Innstillinger › Konto. Endres det som lagres eller hvilke tjenester siden
  bruker, oppdateres personvernsiden i samme pull request.

## pgpilot.app

Siden «pgpilot» kobler flyloggen til pgpilot.app (https://pgpilot.app/docs/api.md). API-et der kan bare lese.
Henting av turene krever abonnementet Support pgpilot. Uten det svarer pgpilot 403, og flyloggen viser forklaringen derfra.

- Uten kobling: startsteder i nærheten (navn, høyde, vindretninger) brukes først når ukjente startsteder slås opp, og
  luftrom for områder utenfor klubbens region (flysteder.hpgt.com brukes innenfor 60 km fra klubbens flysteder).
- Med kobling (OAuth 2 med PKCE, dynamisk registrert klient, scopes `flights:read world:read`): turene hentes og kobles
  til turene i loggen på starttid. Tallene fra pgpilot vises på turen («Samme tur hos pgpilot»), og turer som bare
  finnes hos pgpilot, kan lastes ned som IGC og importeres.
- Bare flyturer hentes: aktivitet «fly», eller importert til pgpilot fra flightlog.org, med paraglider, speedvinge eller
  hangglider. Gåturer, bilturer og ukjent aktivitet tas ikke med. Turer uten dato hos pgpilot (1970) og turer pgpilot
  har to ganger, vises, men er ikke valgt.
- Vario-fila vinner: finnes turen fra før, hoppes kopien fra pgpilot over. Kom turen inn fra pgpilot (ofte appens egen
  sporing uten ekstern vario), erstatter en senere importert vario-fil sporet. Turens id, synlighet, notater og
  koblingen til pgpilot beholdes.
- Tokenet lagres kryptert (AES-GCM, nøkkel `TOKEN_KEY` i `.dev.vars`) i D1 og sendes aldri til nettleseren.
  «Koble fra» trekker det tilbake hos pgpilot. Tilbakekallet fra pgpilot finner brukeren via `state` (tilfeldig, 30
  minutter, brukes én gang), fordi den lokale økt-cookien med SameSite=Strict ikke følger med fra et annet nettsted.
- Koblingen må fullføres i nettleseren som startet den: `/api/pgpilot/connect` legger `state` i en cookie
  (`flylogg_pgp`, HttpOnly, SameSite=Lax, bare for `/api/pgpilot/callback`, 30 minutter), og callback krever at den
  er lik `state` i svaret. Er noen logget inn, må det også være brukeren som startet. Ellers kunne en annen bruker
  sende sin egen startlenke og få pgpilot-kontoen til mottakeren koblet til seg (ASVS V10.1.2).

## flightlog.org

flightlog.org har ikke noe API ennå, så flyloggen henter turene med et bokmerke til de får det. pgpilot og
flightlog.org ligger under «Innstillinger» (tannhjulet ved navnet), ikke i hovedmenyen.

- Bokmerket kjører på flightlog.org i pilotens egen, innloggede økt (også private turer). Flyloggen lagrer aldri
  innloggingen. Det åpner flyloggen i et nytt vindu og sender data med `postMessage`. Flyloggen godtar bare meldinger
  fra `https://flightlog.org` og fra vinduet som åpnet den.
- Bokmerket på bokmerkelinja er en liten laster ([beslutning 0009](decisions/0009-bokmerket-laster-koden.md)): den
  åpner flyloggen i et nytt vindu med en gang (mens trykket gjelder, ellers kan nettleseren stoppe vinduet) og laster
  koden fra `/js/flightlog-bookmarklet.js` hver gang. Det må derfor bare dras én gang. Lokalt (http) og som reserve
  («bokmerket med all koden») ligger hele koden i lenken, og da må det dras på nytt etter en endring. Bokmerket sender
  versjonen sin (`v`, nå 7), og et eldre bokmerke virker, men siden ber deg bytte det.
- Høyst tre forespørsler mot flightlog.org går samtidig, uansett hvor mange deler av hentingen som går parallelt.
  Eksporten og vingelista hentes samtidig. Bokmerket prøver igjen etter 3, 10 og 30 s når flightlog.org svarer 5xx eller
  429, eller nettverket feiler.
- Bokmerket stopper med en melding i stedet for å vente for alltid: når vinduet med flyloggen er lukket eller koblet fra
  (f.eks. etter en innlogging som går via en annen side), når flyloggen har meldt en feil, og når en side ikke er
  besvart på 3 minutter. Det kan ikke startes to ganger i samme fane.
- Bokmerket venter på svarene fra flyloggen (sammenligningen av turlista, lista over spor og kvitteringene for lagrede
  spor) med meldinger, ikke med tidtakere. Derfor går hentingen like fort når fanen ligger i bakgrunnen, der nettleseren
  kan vente opptil et minutt før en tidtaker går av. Tidtakerne er bare en reserve, så et lukket vindu og en flylogg som
  har stoppet, også blir oppdaget. Før versjon 7 gikk hentingen av spor ned til rundt 12 i minuttet i bakgrunnen.
- Bokmerket laster ned eksporten med alle turene. Den har alle turene tilbake til første tur
  på ett kall, med vinge, klasse (PG/SPG), tandem, startsted-ID, notater og om turen har spor. Turene sendes til
  flyloggen, som kobler dem til turene her (lagret kobling, starttid innen 15 min, eller samme dag og lik flytid) og
  svarer med de sporene og startstedene den mangler. Bare de hentes. Turene som kobles, lagres seks om gangen.
- Vinge og klasse fra flightlog.org er fasit, også for turer som finnes her fra før. En vinge som mangler under
  Utstyr, opprettes som inaktiv, med første tur som «i bruk fra», og som lånt hvis den ikke står i vingelista din der.
- Turer med spor hentes som KML og går gjennom vanlig import. Har en tur her ikke spor, men flightlog.org har det, legges sporet til turen.
- Turer uten spor kan lagres som manuelle turer med dato, flytid, antall starter, klasse, startsted, vinge og notat.
  Turer med ugyldig dato på flightlog.org (f.eks. «2024-01-00») listes for retting der.
- Startsteder: fra flightlog.org brukes bare koordinater, beskrivelse og lenke. Et flysted her (flysteder.hpgt.com)
  innen 400 m går foran, så et startsted fra pgpilot. Først når ingen finnes, opprettes et eget. Høyden regnes ut fra
  koordinatene (Copernicus DEM via Open-Meteo), ikke tatt fra flightlog.org. Turer får startstedet når det blir kjent.
- Vario-fila vinner også her: et spor fra flightlog.org erstattes av en vario-fil av samme tur som importeres senere.

### Turer gitt til en ny bruker

Når en klubbpilot får egen bruker, kan eieren av siden gi pilotens turer til brukeren uten at piloten må kjøre bokmerket
(Klubbpiloter › piloten › Kontoer › «Gi turene til brukeren»). Det setter `linked_user` på piloten
(`PUT /api/ext/pilots/:id/link`, bare eieren av siden). Brukeren kan ha logget inn, eller bare ha fått tilgang i appen:
da lagres `inv:` og sjekksummen av adressen, som blir til brukeren ved første innlogging (`user_emails`).

- Det er en kopi. Eierens klubbpiloter, turer og spor blir liggende, også om brukeren slettes senere.
- Brukeren ser turene under Innstillinger › flightlog.org («Turer gitt til deg», `GET /api/ext/shared`) og sporene med
  `GET /api/ext/shared/tracks`. Begge gir bare turene til piloter som er knyttet til den innloggede brukeren.
- Første gang brukeren åpner Flylogg etter at turene er gitt, importeres de av seg selv (`checkShared` i `app.js`):
  samme kobling som bokmerket, så turer som finnes fra før, kobles, turer uten spor lagres som manuelle, og turer med spor
  går gjennom importen og lagres uten gjennomgang. Startstedene hentes fra flystedsdatabasen. At det er gjort, huskes i
  `prefs.sharedDone`. Knappen «Se over og importer» under Innstillinger › flightlog.org kan brukes igjen senere.
- Bare de offentlige turene, uten kommentarer, private turer og vingeliste. Bokmerket kan fylle inn resten senere.
- «Ingen» i samme valg tar det tilbake. Turer brukeren allerede har importert, er brukerens egne.

## Glidetall

Utstyr › «Sammenlign glidetall» sammenligner vingene over år og på samme startsted. Analysen regner ut tre mål per tur
med spor:

- **Gjennom lufta:** glid på minst 300 m og 30 s, samlet som sum distanse delt på sum høydetap, med vinden trukket
  fra. Vinden er den som er målt i termikken på samme tur, så målet finnes bare for turer med termikk. Best egnet til
  å sammenligne vinger.
- **Over bakken:** de samme glidene uten vindkorreksjon. Medvind gir høyere tall.
- **Start til landing:** rett linje fra start til landing delt på høydeforskjellen, bare for turer uten løft
  (topp til bunn). Avhenger av hvor du lander.

Vinger kan merkes som miniwing eller single skin under Utstyr. De vises bare når vingetypen er valgt, så de ikke
blandes med vanlige vinger. Tall utenfor 1–20 regnes som feil og holdes utenfor. Siden viser median og de midterste 50 % per vinge, alle turene
over tid farget etter vinge, og en tabell over startsteder der minst to vinger har minst to turer. Vekt, trim,
speedbar og luftmasse påvirker også tallene, så små forskjeller sier lite.

## Ukjente startsteder ved import

Starter en tur mer enn 1,5 km fra startstedene på flysteder.hpgt.com og fra brukerens egne startsteder, lages et nytt
eget startsted. Starter innen 1,2 km fra hverandre blir ett sted. Navn, høyde og lenke hentes fra den første kilden som
har et startsted i nærheten:

1. Flystedsdatabasen fra flightlog.org, innen 500 m. Den er felles for alle brukere, så nye brukere får navnene derfra
   uten å hente noe selv. Startstedet får lenke til flightlog.org og `flightlogStartId`.
2. pgpilot, innen 800 m. Vindretningene fra pgpilot tas med også når navnet kommer fra flightlog.org.
3. OpenStreetMap, så filnavnet, så stedsnavn fra Kartverket eller Nominatim, og til slutt koordinatene.

Navnet kan rettes i gjennomgangen før lagring.

## Bygg opp startsteder

Flysteder › «Bygg opp startsteder» finner startsteder du bruker som mangler på flysteder.hpgt.com. Analysen lagrer
startpunkt, startretning (de første ~20 s) og landingspunkt per tur med spor. Starter som ikke ligger innen 400 m fra
et startsted på flysteder.hpgt.com, grupperes innen 300 m. Hvert forslag får posisjon (median av startpunktene),
startretninger (minst hver femte start), høyde fra terrengmodellen, vanligste landing og høydeforskjell, og navn fra
det egne startstedet eller pgpilot.

- «Last ned GeoJSON» gir de valgte forslagene med samme felter som flysteder.hpgt.com, merket `reviewed: false` og
  `source: flylogg`, så de kan gjennomgås før de legges inn der.
- «Bruk posisjonen fra sporene» flytter egne startsteder (fra flightlog.org, OpenStreetMap o.l.) til der du starter.
- Turer uten spor og uten koordinater kan plasseres på kart (søk med Nominatim). Alle turene fra samme startsted
  på flightlog.org får det. Det samme skjer når du velger startsted på én slik tur under Rediger.
- Siden viser også turer som starter over 1,5 km fra flystedet de er koblet til.

- «Plasser på kart» for turer uten startsted har kartlag (topokart, flyfoto, terreng med relieff, OpenStreetMap),
  fullskjerm, og et felt for koordinater i desimalgrader eller grader, minutter og sekunder.
- Søket der leter først i flystedsdatabasen fra flightlog.org (`/api/flsites?q=`), og et treff gir navn og posisjon.
  Finnes startstedet fra før (samme oppføring, eller et startsted innen 300 m), får turene det i stedet for et nytt. Slik
  slås en dobbeltoppføring på flightlog.org sammen med det riktige startstedet.

## Eksport

Innstillinger › «Eksporter dataene dine»: ZIP med `flylogg.json` (turer med alle felter, vinger, egne startsteder,
noen innstillinger), `turer.csv` og sporfilene slik de ble lastet opp. Kvitteringen teller sporene som faktisk kom med.
Kunne et spor ikke hentes, står det i kvitteringen og i `LESMEG.txt` i arkivet. Profil og øvrig utstyr er ikke med. Eller bare `turer.csv` (semikolon, UTF-8 med BOM,
åpnes rett i Excel). Koblinger til pgpilot og flightlog.org tas med som ID-er, aldri tokener.

## API og MCP

`src/publicapi.js`. Personlige tokener lages og trekkes tilbake under Innstillinger.

- Tokenene (`fll_…`) kan bare lese. Bare SHA-256 lagres, og tokenet vises én gang. Utløp 30 dager, 90 dager, 1 år
  eller aldri; høyst 20 per bruker. «Sist brukt» oppdateres høyst én gang i minuttet.
- `/api/v1` og `/api/mcp` godtar bare `Authorization: Bearer`, aldri økt-cookien, så CSRF-sjekken trengs ikke der og
  CORS er åpen (`*`). Tilgangen er den samme som i appen. Andres turer kommer uten notater, vinge-id og koblinger.
- REST: `GET /api/v1/me`, `/v1/flights` (`from`, `to`, `limit`, `offset`, `all=1`), `/v1/flights/{id}`,
  `/v1/flights/{id}/track`, `/v1/wings`, `/v1/takeoffs`, `/v1/stats?year=`, `/v1/sites` (startstedsregisteret fra
  flightlog.org: `start=` ID-er, `q=` navn, `lat`/`lon`/`km`, eller `country=` med `limit`/`offset`). Registeret er
  offentlige data og felles for alle; antall turer fra klubbpilotene er aldri med. Med detaljene fra startstedssiden:
  `region`, `dropM` (skrevet inn for hånd), `directions`, `link`, `photos`, `record` og `fields` (alle feltene som tekst).
- MCP: JSON-RPC over HTTP uten økter (`initialize`, `ping`, `tools/list`, `tools/call`; varsler gir 202).
  Verktøy: `list_flights`, `get_flight`, `get_stats`, `list_wings`, `search_sites`, `get_track`.
- Ikke ennå: grenser for antall kall, og OAuth (slik at en MCP-klient kan kobles til uten å lime inn token).

## Flystedsdatabase fra flightlog.org

Bokmerket for flightlog.org kan også hente alle startstedene i de landene du har fløyet i (og Norge), eller i alle land.
Velg under Innstillinger › flightlog.org. For hvert land hentes KML-eksporten bak «view all starts in google earth»
(én forespørsel per land): navn, koordinater, høyde og beskrivelse.
Ett land om gangen. Deretter leser bokmerket startstedssiden for alle startstedene i databasen som ennå ikke har
detaljer, to om gangen: region, høydeforskjell (slik den er skrevet inn), startretninger, lenke
til mer info, foto og rekord, og alle feltene som tekst (`fl_sites.details`). Startretningene leses fra vindrosebildet på siden (bitmaske, N = 128 … NW = 1). Brødsmulestien med
navnet til den innloggede og navnet på den som endret startstedet sist, lagres ikke. Detaljene tolkes på nytt ved lesing, så
eldre rader rettes uten ny henting. Detaljene lagres i bunker på 50, så en avbrutt henting fortsetter der den slapp neste gang.

- Startstedets ID hos flightlog.org står i den siste lenken i beskrivelsen. Beskrivelsen kan også lenke til andre
  startsteder.
- Navn og beskrivelser er kodet to ganger (UTF-8 lest som Latin-1). Bokmerket retter det.
- Startstedene lagres i tabellen `fl_sites`, felles for alle brukere, fordi de er offentlige på flightlog.org
  (`src/flsites.js`). De vises ikke i det åpne API-et.
- Brukes til navneforslag og lenke i «Bygg opp startsteder» (innen 400 m). flysteder.hpgt.com og egne startsteder går
  foran.
- Bokmerket laster koden fra flyloggen hver gang, så endringer gjelder med en gang (se flightlog.org over).
- Mens flyloggen sammenligner turlista, sender den `flylogg-busy` hvert 5. sekund, og bokmerket (v4) venter så lenge.
  Stopper flyloggen med en feil, sendes feilen til bokmerket (`flylogg-error`) og vises i begge vinduene.
- For 90 av 109 land er KML-eksporten tom, uansett «last days». Da søker bokmerket i startstedene med bokstavene
  a, e, i, o, u og y (`form=find_start`), som gir alle startstedene i landet, og henter siden til hvert startsted for å
  få koordinatene (to om gangen).
- Land som allerede finnes i databasen, hoppes over (`skipCountries`).
- Én rad per startsted hos flightlog.org (nøkkelen er `s` + startstedets ID), uansett hvor mange piloter og turer som
  bruker det. Turene peker på startstedet med `startId` og `countryId`.
- Startstedene klubbturene bruker, men som mangler i databasen (`GET /api/ext/missing-sites`), slår bokmerket (v3)
  opp én og én før klubbenes spor, to om gangen. Svaret lagres med `PUT /api/ext/sites/:id`: med koordinater i
  `fl_sites`, uten koordinater i `fl_nocoord`. Ingen av dem spørres etter igjen.
- Startsteder uten koordinater får posisjon fra første punkt i de lagrede sporene derfra: medianen, uten spor som
  starter mer enn 1,5 km unna (spor startet i lufta). Første punkt lagres i turen (`data.p0`) når sporet lagres.
  Eldre spor leses fra R2 av `POST /api/ext/sites/estimate`, høyst 150 per kall. Det kalles etter hver kjøring av
  bokmerket og fra knappen «Regn ut fra sporene». Anslaget står i `fl_nocoord` (`lat`, `lon`, `n` spor), og «I lufta
  samtidig» bruker det når flystedsdatabasen mangler posisjon.
- Startsteder uten koordinater vises under Klubbpiloter › Avvik, med antall turer, piloter, spor og posisjonen fra
  sporene. Varselet gjelder bare de som heller ikke har spor. Får startstedet koordinater på flightlog.org, går de foran.

## Klubbpiloter fra flightlog.org

Bokmerket kan også hente alle de offentlige turene til pilotene i klubbene du velger på flightlog.org, for piloter
som ikke har konto i flyloggen. Velg klubbene under Innstillinger › flightlog.org. Formålet er statistikk (hvor og når
på året det flys), og navn på pilotene når du sammenligner turer du selv var med på.

- Lista over klubbene i landet hentes hver gang bokmerket kjøres, og lagres i `ext_clubs`: navn, antall piloter, om
  klubben skal hentes (`harvest`) og når den sist ble hentet. Valget lagres med en gang du krysser av, og tabellen har
  «Velg alle» og «Fjern alle» (for klubbene som vises etter søket, `PUT /api/ext/sync/clubs`)
  og søk. Første gang er lista tom til bokmerket har kjørt én gang.
- Klubbene knyttes til NLF-lista ut fra navnet (`nlfMatch` i `src/club.js`): samme navn, ellers samme første ord (stedet)
  når det bare er én slik klubb i hver liste. Kortnavnet (HPGT, BHPGK …) kommer fra NLF-lista, ellers lages det av navnet.
- Hver pilot hører til klubben sin hos flightlog (`fl_club`). Pilotene som var hentet før det gikk an å velge flere
  klubber, ble knyttet til den klubben som var valgt da (én gang, mens `ext_clubs` var tom).
- To klubber hentes om gangen, og to piloter om gangen i hver klubb. En pilot som er med i flere klubber, hentes én gang.
  Feiler en klubb eller en pilot, fortsetter bokmerket med de andre. Et bokmerke fra før det kunne hente flere klubber,
  henter ingen klubber, og siden ber deg legge det inn på nytt.
- Første kjøring med mange klubber tar lang tid: hele historikken til hver pilot, og alle sporene. Lukkes vinduet,
  fortsetter neste kjøring der den slapp.
- Første gang: klubbens piloter, og hele turlista til hver pilot.
- Senere: bare piloter som ikke er hentet før (`full_at`), får hele historikken. Nye turer for de andre kommer fra
  klubbens turliste for i år. Fjorårets turliste hentes hver gang i januar–mars, når turer fra i fjor fortsatt logges,
  ellers når den er eldre enn en uke (`prev_run` i `ext_clubs`). Bokmerket sier fra med `prevYear` når den er hentet.
- Turer og piloter som ikke er endret, skrives ikke på nytt (`WHERE` i `ON CONFLICT … DO UPDATE`), og første punkt i
  sporet (`data.p0`) beholdes når en tur endres. Hver side svarer med antall nye eller endrede turer, og det er tallet
  bokmerket og siden viser.
- Bokmerket henter sidene i nettleseren og sender dem til flyloggen. Serveren tolker dem (`src/extsync.js`, uten
  DOMParser) og lagrer turene. HTML-en lagres ikke. Svaret (antall rader) avgjør om neste side skal hentes.
- Per tur lagres: pilot (navn og flightlog-ID), dato, klokkeslett, startsted (navn og ID), land, vinge, klasse,
  ikonet for klassen (ukjente blir «Annet»), starter, varighet, distanse, åpen distanse og om turen har spor. Kommentarene lagres ikke.
  Dine egne turer hoppes over (flightlog-ID-en din kommer fra bokmerket). Noen gamle turer har dato `0000-00-00` eller
  `2000-00-00` og vises som «ukjent dato» eller bare året.
- Sporene hentes som KML for turer som har spor og ikke er lagret fra før, tre om gangen. Bokmerket ligger høyst 12 spor
  foran det flyloggen har lagret, og kvitteringen for hvert lagret spor vekker det med en gang. De nyeste turene hentes
  først, høyst 20 000 spor per kjøring (`GET /api/ext/missing-tracks`). Resten hentes ved neste kjøring. Har flightlog
  likevel ikke noe spor, merkes turen (`track_saved = -1`) og hentes ikke igjen.
- Alt er knyttet til en pilot: `ext_pilots` (id `fl-<user_id>`, navn, klubb, `fl_club`, skjult, `full_at`, `linked_user`) →
  `ext_flights` (id `fl-<trip_id>`, `pilot_id`, data som JSON) → spor i R2 under `x/<eier>/<trip_id>`. Flightlog-ID-en din
  og tidspunktet for siste kjøring ligger i `ext_sync`, klubbene i `ext_clubs`. `linked_user` er satt av til den dagen
  piloten lager konto, slik at turene kan flyttes over.
- Bare den som hentet dataene, ser dem (`owner`). Rutene under `/api/ext/` krever innlogget økt, aldri API-token, og er
  ikke med i det åpne API-et eller MCP. Svarene caches ikke (`no-store`), unntatt sporene, som bare nettleseren kan
  holde på i en time (`private, max-age=3600`).
- Siden Klubb › Klubbpiloter viser pilotene (klubb, turer, spor, timer, første og siste tur), hver pilots turer, og
  startstedene måned for måned. Pilotlista har tall per pilot for et valgt år og en valgt klasse: turer, flydager,
  timer, samlet distanse, lengste tur, lengste distanse, startsteder og spor (`GET /api/ext/pilots?stats=1&year=&cls=`,
  som også gir årene med turer). Med et år eller en klasse vises bare piloter med turer i utvalget. Lista sorteres med
  knappene i overskriftene, og år, klasse og sortering huskes (`clubStats` i `prefs`). Den viser én klubb om gangen: valget øverst (`?klubb=` i adressen) huskes, og første
  gang vises klubben din, ut fra NLF-lista. Klubb-siden kan vise klubbpilotene i stedet for de delte turene (se under).
  Kortnavnet til klubben står også ved navnet i «I lufta samtidig», i dagsvisningen og på turer fra flightlog. En pilot kan skjules (ikke med i statistikk og sammenligning) eller slettes med alle
  turer og spor. En slettet pilot står igjen bare som ID i `ext_blocked`, slik at senere hentinger hopper over piloten.
- Hver pilot har en oversikt som forsiden (`#/klubbpiloter/<id>`, med år `#/klubbpiloter/<id>/<år>` og klasse
  `?klasse=SPG`): nøkkeltall, rekorder (lengste tur, lengste distanse, første og siste tur), flytimer per år eller per
  måned, startsteder, tall per år, vinger, klasser og land, og turene. Startsteder, tall per år, vinger og turer
  sorteres med knappene i overskriftene (klikk igjen for å snu). Lange lister viser de første 10 startstedene og 8
  vingene, med en knapp for resten, og summen for alle år står alltid nederst. Piloter utenfor
  klubbene (`scope = 'start'`) får også en side, men uten sammenslåing og ny henting. Lenken fra pilotlista tar med året
  og klassen som er valgt der.
- Under Piloter kan eieren søke blant klubbpilotene og åpne en pilot direkte, uten å gå via Klubb. Lista hentes først
  når du skriver.
- Har samme person flere flightlog-kontoer, slås de sammen fra pilotens side («Samme person som»). Turene flyttes, og
  den andre kontoen får `merged_into`, slik at senere hentinger havner på samme pilot. «Skill ut» opphever det, og
  turene flyttes tilbake ved neste kjøring av bokmerket. Sletter du piloten, slettes og sperres begge kontoene.
- Noen turer mangler dato hos flightlog (`0000-00-00`, eller bare året som `2006-00-00`). De fleste er samleføringer
  for et helt år uten spor. Har turen spor, hentes dato og klokkeslett (norsk tid) fra sporet når det lagres, så turen
  kommer med på kartet og i «I lufta samtidig». Året må stemme hvis flightlog har det. Datoen fra flightlog tas vare
  på (`flDate`), og turen merkes med `*` i pilotens turliste.
- Klubbpiloter › Avvik mot flightlog viser det som mangler eller er usikkert: spor som ikke er lagret ennå, spor som
  flightlog leverte tomme (kan settes til nytt forsøk), turer uten fullstendig dato, datoer hentet fra sporet, ukjent
  klasse, piloter uten hele turlista og piloter uten turer. Neste kjøring av bokmerket henter det som mangler. På hver
  pilots side kan hele turlista settes til å hentes på nytt. Nye klasseikoner rettes i turer som allerede er lagret,
  ut fra ikonet som er tatt vare på.
- En klubbpilots tur åpnes i samme turvisning som dine egne (`#/tur/x-<trip_id>`): 3D, kart, grafer, debrief og «I lufta
  samtidig» med dine og andre klubbpiloters turer samme dag. Datoen i pilotens turliste og på avvikssiden lenker dit.
  Turen kan ikke endres, og høydekilden kan ikke byttes.
- Turer og Nylige turer har kolonnen «Samtidig»: antall andre piloter i lufta samtidig. Navnene vises når du holder
  musa over tallet. Tallet regnes ut fra starttid og flytid (uten å laste sporene), og bare piloter som startet innen
  25 km teller, eller fra samme startsted hos flightlog når posisjonen mangler. Skjulte klubbpiloter teller ikke. En
  delt tur hoppes over når en klubbpilot med samme fornavn er i lufta samtidig, så samme person ikke telles to ganger.
  `GET /api/ext/times` gir tidene i kompakt form.
- Turtabellen sorteres ved å klikke på overskriftene (klikk igjen for å snu). Valget huskes. «Bare med andre i lufta»
  viser bare turene der noen andre var i lufta, og søket finner også navnene på dem.
- På dine egne turer vises klubbpiloter med lagret spor samme dag i «I lufta samtidig», i 3D, på kartet og i grafen,
  med navn.
- Samme tur logget to ganger av samme pilot (avgang og landing innen ett minutt) vises én gang.
- Høyst 8 piloter slås på automatisk (fra samme startsted, de som var nær deg lengst først). Resten står i lista og
  kan slås på, så 3D og kartet holder seg raske på dager med mange piloter.
- Turen vises før de andre sporene er analysert («Ser etter piloter i lufta samtidig …»). Når de er klare, tegnes
  siden på nytt med dem, men ikke mens avspillingen går. Svaret huskes i side-økten for de siste 20 turene.
- Bare klubbturer som kan ha vært i lufta samtidig med din, hentes: klokkeslett og flytid fra flightlog.org, med 30
  minutter slingringsmonn. Klokkeslettet er lokal tid uten tidssone, så forskyvningen til UTC leses av sporene som
  hentes først (de som passer med nettleserens tidssone). Turer uten klokkeslett hentes alltid. Resten av dagen
  finnes i dagsvisningen.
- Klubbsporene hentes 20 og 20 (`GET /api/ext/tracks?ids=…`, tekst som Cloudflare komprimerer), og de andres spor får
  en lettere analyse (`pointsOnly`: høyde, fart, stig, avgang og landing). Dagsvisningen henter også klubbsporene
  samlet.
- Piloter utenfor klubbene: for dine egne turer med spor tas også de andre turene fra samme startsted samme dag med,
  uansett klubb. Klubben deres lagres når den står på siden. Disse pilotene (`scope = 'start'`) er med i «I lufta samtidig», i 3D og i «Samtidig», men ikke i
  klubbsidene eller klubbstatistikken. `ext_start_scans` husker hva som er sjekket. `GET /api/ext/flights` gir bare
  klubbpiloter, `all=1` gir alle.
- Det finnes ingen sletting av kontoen i appen. Fjernes tilgangen til en bruker, ligger klubbpilotene, turene,
  sporene og innstillingen igjen til eieren sletter dem ([beslutning 0005](decisions/0005-flere-brukere-med-tilgangsliste.md)).
- Ingen bakgrunnsjobb på serveren. Automatisk henting krever et API eller tillatelse fra flightlog.org.

## I lufta samtidig

- En annen tur teller bare når sporet viser en avgang: minst ett minutt i lufta, og enten 30 m høydeforskjell eller
  300 m fra startpunktet. Spor uten avgang (f.eks. en app som er startet på bakken) vises ikke.
- Spor som er startet lenge før avgang, kuttes ved avgangen, som finnes på farten (over 3,5 m/s i 30 sekunder).
- Tellingen i turlista bygger på klokkeslett og flytid fra flightlog.org. Når et klubbspor er åpnet én gang, husker
  nettleseren tidsvinduet fra sporet (`extAir` i localStorage), og tellingen bruker det i stedet.
- Piloter som verken tok av innen 1,5 km fra din avgang eller var innen 30 km fra deg mens du fløy, tas ikke med i
  lista. De fløy et annet sted i landet samme dag. Dine egne turer samme dag står alltid.
- «Bare samme startsted» (på som standard) skjuler piloter som tok av mer enn 1,5 km fra din avgang. Bryteren vises
  bare når noen tok av fra et annet sted.
- Hvem som er valgt automatisk: på en lokal tur (under 5 km fra start) alle som var i lufta samtidig. På en distansetur
  bare de som fløy samme vei (minst 40 % så langt som deg, retning innen ca. 45°), eller som var innen 3 km fra deg
  minst en firedel av tiden. De andre står i lista og kan slås på. Lista viser «samme vei», «nær deg X % av tiden»
  og «annet startsted».

## 3D

- Lista til høyre i 3D er klikkbar: et klikk på navnet følger piloten. Turen som vises, står øverst («Meg»), så et klikk
  der følger deg igjen. Har en person flere turer samme dag, står turene
  under navnet, og et klikk på en tur følger den og hopper til avgangen.
- På mobil (under 600 px) er tallboksen og lista kompakte: én linje per pilot, lange navn kortes av, avstanden er
  skjult, og lista ruller hvis den blir høyere enn 40 % av kartet.
- Gardinen og termikksøylene følger piloten som følges. For andre piloter regnes de ut første gang de følges.
- Når du begynner å følge en pilot, rykker kameraet inn til 1,5 km fra piloten, i samme vinkel. Zoomer du selv
  etterpå, beholdes det. Avspillingen går som standard i 20× på turen og 60× i dagsvisningen. Står terrenget mellom kameraet og piloten
  som følges, løftes kameraet til det ser fri linje. Avspillingen på en tur slutter når den siste av de viste
  pilotene har landet: lander du først, står du på landingen mens klokka går videre for de andre. Høydegrafen nederst
  går da også forbi landingen (markert med en stiplet strek), så du kan dra videre i sporene til de andre.
- «Følg» har bare pilotene som vises. Har en pilot flere turer, står avgangen bak navnet.
- Pilotlista viser høyde over bakken for hver pilot i lufta («AGL», above ground level), regnet fra terrenget i 3D-kartet.
  Mangler en høydeflis, er høyden der ukjent: tallboksen viser «–», pilotlista ingen AGL, bakken i høydegrafen får et
  hull, og 3D-kartet sier hvor mange høydefliser som mangler. Før ble en manglende flis lest som −32 768 moh.
- **Sving.** Når kameraet følger en pilot under avspilling, går det sakte rundt piloten (én runde på 2,5 minutter) og
  litt opp og ned. Drar eller zoomer du selv, venter svingen i 6 sekunder. Valget «Sving» slår det av.
- **Fullskjerm og musehjul.** På iPad og iPhone fyller fullskjerm vinduet i stedet for å bruke nettleserens fullskjerm,
  som lukkes av et lite drag nedover. I fullskjerm er grafen nederst lavere og forklaringen skjult. Musehjulet over et
  kart eller 3D ruller siden. Med Ctrl (⌘ på Mac) eller i fullskjerm zoomer det. At Ctrl er holdt inne, følges også fra
  tastene, så kartet zoomer og siden står stille selv om musa eller et musprogram sender hjulet uten Ctrl. Ctrl+pluss og
  Ctrl+minus med pekeren over kartet zoomer ikke siden.
- **Fullskjerm uten menyer.** I fullskjerm skjuler «Skjul menyene» menylinja, grafen og forklaringen. Da vises bare
  kartet, med en liten avspiller nederst: spill av, spol, klokkeslett, fart, ☰ for menyene og ✕ for å lukke. Mens turen
  spilles av, tones avspilleren og pilotlista ut etter 3 sekunder uten bevegelse. Mellomrom spiller av og pauser, og
  piltastene spoler (Shift for lengre hopp). På smale skjermer er dette standard, og valget huskes. Med menyene
  synlige går menylinja i én rad som kan rulles sidelengs.
- **Meny på smal skjerm** (1000 px og smalere): hovedvalgene ruller sidelengs og tones ut mot høyre. Innstillinger
  og Logg ut står alltid ytterst til høyre. Tema, design og personvern ligger under Innstillinger › Konto.
- **Tabeller på mobil.** Turlista viser dato, flysted, tid og XC på smale skjermer. Vinge, starter, maks høyde, kilde
  og synlighet skjules. Brede tabeller kan rulles sidelengs i kortet.

- Sporet og gardinen er farget i tydelige trinn for stig: grønn, gul, oransje, rød og lilla fra 0,8 til 5 m/s.
  Synk er blå. Fargeforklaringen står nede til venstre. Sporet kan også farges etter høyde.
- Termikk med minst 50 m høydegevinst vises som en søyle fra der sirklingen startet til toppen, farget etter
  snittstig. De største får en liten etikett med m/s og meter, med fast størrelse på skjermen. Etikettene viker for pilotnavn, og høyst 6 vises samtidig (3 på mobil).
- Piloten vises som en skyggelagt paraglider (celler med vingeprofil, liner og pilot i sele). Den peker i
  flyretningen, legger seg i sving, tipper nesa ned i synk og opp i stig, og piloten svinger litt i selen. Den er liten
  og har samme størrelse på skjermen uansett zoom, men aldri mindre enn en ekte vinge (12 m). Andre piloter i
  sammenligningen får sin farge.
- Navnelappene er små, mørke piller med fargeprikk og kort navn («Ola N.»), alltid 18 px høye på skjermen.
  Overlapper to lapper, vises den nærmeste (eller den du følger). «Navn» i verktøylinja skjuler dem. Når du følger
  en annen pilot, blir sporet hans tydeligere og de andre tones ned.
- Visningen følger vindushøyden (72 vh, 420–900 px). Terrenget går minst 8 km utenfor flyturene (fra avgang til landing), og 30 % av
  utstrekningen for lange turer, med opptil 48 høydefliser.
- Flyfotoet fordeles som et kvadtre: hver høydeflis deles i mindre ruter der sporene går, og hver rute får et bilde
  med sitt eget zoomnivå. Ruta som gir mest skarphet per bildeflis, ut fra avstanden til sporene, blir skarpere først,
  til 400 bildefliser er brukt (250 på mobil og maskiner med lite minne). Avstanden regnes til selve sporene, ikke til
  et rektangel rundt turen, så hele sporet får samme skarphet, også lange turer. Først vises ett grovt bilde per
  høydeflis, så kommer de skarpe rutene inn, nærmest sporet først. En rute som ikke er lastet ennå, viser et forstørret
  bilde fra ruta over, så det aldri blir svarte hull.
- Rundt kameraet hentes skarpere ruter (opptil zoomnivå 17) for det som synes på skjermen, høyst 240 (120 på mobil).
  De oppdateres når kameraet flytter seg, også når du følger en pilot, og ruter som ikke trengs lenger, frigjøres.
- Terrenget går mellom ±85° og ikke over datolinja. Får utsnittet ikke plass i 48 høydefliser på zoomnivå 6 (f.eks. et
  spor med et punkt langt utenfor), sier 3D at området er for stort, i stedet for å bygge et kart som ikke virker.
- «Steder» viser stedsnavn fra Kartverket i 3D (bare Norge): byer og tettsteder først, så fjell og topper, vann, fjorder
  og bygder. Navnene er lysegrå med en myk, mørk skygge i stedet for en skarp kant, 20 px høye på avstand og opptil
  29 px nær, og de tones ut med avstanden. Høyst 30 navn vises samtidig, og navn som overlapper hverandre eller pilotene, skjules. Kartverket får bare
  midtpunktene for området som vises, ikke sporet.
- Fjell og topper får høyden etter navnet. Den hentes fra Kartverkets høydemodell der navnet står og på det høyeste
  punktet i terrenget like ved (innen 300 m), og den høyeste av dem brukes. Svarer ikke Kartverket, brukes terrenget i
  kartet. Kartverket får bare punktene ved toppene, ikke sporet.

## Oversikt, turer og statistikk

Statistikken har ingen egen side. Den er fordelt på tre sider, så hver side er kort og ingenting vises to steder.
Gamle lenker (`#/statistikk/<år>`) sendes til oversikten.

- **Oversikt** (`#/oversikt/<år>` eller `#/oversikt/alle`) viser ett år om gangen, som standard året med den siste
  turen: nøkkeltall (turer, flytid, XC og XContest-poeng for de 6 beste, siste 90 dager), rekorder, fordeling, siste
  tur med snitt, og sesongen med de 6 beste turene. «Alle år» viser i stedet en tabell over sesongene.
- Rekorder: lengste tur, lengste XC, høyest, sterkeste stig, glidetall, Leonardo-poeng, arbeidsstigning, lengst fra
  start, største trekant, høyest over start, mest samlet stigning og lengst gått opp. Første rad vises, resten under
  «Vis alle rekorder».
- Snitt: XC per tur med spor, turer per aktiv måned og hike & fly. For alle år også turer og timer per år.
- Fordeling: stablede søyler per måned i året, eller per år. Viser tid, antall eller XC km, delt på gren eller
  vinge. Grafen har samme stil som de andre søylediagrammene: fast høyde, så tekst og søyler ikke skaleres med
  bredden, og PG (eller vingen med mest) i hovedfargen.
- **Turer** har bryteren Turer / Per gren / Per vinge / Per flysted / Per år. Sammendraget gjelder turene som filtrene
  viser, og et klikk på en rad filtrerer lista på den gruppen. `#/turer/aar/<år>` viser turene i ett år. Valget av
  synlighet er foldet inn under «Hvem ser turene?».
- **Utvikling** har grafene over tid (arbeidsstigning, glidetall, XC og tid i termikk) og termikktallene, se under.
- Hike & fly: settes på turen under Rediger (automatisk, ja eller nei). Automatisk regnes en tur som hike & fly når
  sporet viser minst 100 m stigning til fots over 300 m før start. Instrumentene logger som regel fra start, så dette
  slår sjelden til.

## Flysteder og dagsvisning

- Flysteder er gruppert etter land og fylke, med søk og valg av land. Land, fylke og kommune slås opp fra koordinatene
  én gang per sted (Kartverkets kommuneinfo i Norge, ellers OpenStreetMap, høyst én forespørsel i sekundet) og lagres
  under nøkkelen `siteRegions`.
- Hvert startsted har en egen side (`#/flysted/<id>`) med kart over start og landinger, tall og alle turer derfra: dine
  og de som er delt med deg. Startstedet er en lenke på turen, i turlista og i flystedslista.
- «Hvem» på Flysteder (bare når du har hentet klubbpiloter): Meg, Alle klubbpiloter, én klubb eller én pilot. Adressen
  er `#/flysteder?klubb=<id>`, `?pilot=fl-<id>` eller `?alle=1`. Tallene kommer fra `GET /api/ext/site-stats` (starter,
  eventuelt bare for ett år med `?year=`,
  piloter, timer og siste tur per startsted hos flightlog, uten skjulte piloter, unntatt når én pilot er valgt).
  Et startsted innen 400 m fra et kjent flysted telles der. Ellers vises det som eget sted merket «flightlog», med
  posisjonen fra flystedsdatabasen eller fra sporene. Startsteder uten posisjon står under tabellen.
- Klubbpiloter har søk i pilotlista (også navnene på sammenslåtte kontoer) og en lenke til flystedene på kartet.
  Pilotsiden viser de mest brukte startstedene til piloten og lenker til kartet.
- «Startsteder gjennom året» kan vises per måned eller per år (de siste 15 årene med turer). «År og land» viser starter
  per land og år, og piloter og timer per år. Landnavnene (`FL_COUNTRY`) er kontrollert mot posisjonen til
  startstedene i flystedsdatabasen. Andre land vises som «Land <id>».
- Dagsvisningen åpner den siste dagen med spor. «Kalender» viser en måned der dagene med turer er uthevet (egne
  turer sterkt, bare klubbturer svakere), og « » hopper til forrige eller neste måned med turer. ← → går mellom dager
  med turer, også dager med bare klubbspor. Den viser også klubbpiloter
  fra flightlog.org med lagret spor samme dag, fra alle startsteder, bare for den som har hentet dem.
- Utvalg i dagsvisningen: område, klubb, pilot og flysted. Et område er turer som tok av innen 40 km fra hverandre,
  og heter etter flystedet med flest turer der. Som standard vises området der du fløy, ellers det med flest turer.
  «Alle områder» viser alle stedene. Utvalget står i adressen (`?omr=`, `?klubb=`, `?pilot=`), og klubb og pilot
  følger med når du går til neste eller forrige dag.
- Ligger områdene mer enn 300 km fra hverandre (f.eks. i forskjellige land), viser 3D bare områdene innen 150 km fra
  ett av dem: der piloten du følger tok av, ellers ditt eget eller det med flest turer. Det står over 3D-kartet.
  Følger du en pilot et annet sted, bygges 3D der. Kartet viser alle, og zoomer til området når du følger en pilot.
- Et klikk på en pilot som ikke er i lufta nå, hopper til avgangen og følger piloten.
- Topokartet i 2D (turen, dagsvisningen, klubben og flystedene) er Kartverket i Norge og OpenStreetMap ellers. Fliser
  langt fra Norge hentes bare fra OpenStreetMap. Kartverkets fliser er gjennomsiktige utenfor Norge, så der en flis har
  hull (Sverige, Finland, havet eller resten av verden når man zoomer ut), legges OpenStreetMap under. Inne i Norge
  hentes hver flis bare fra Kartverket. Flyfoto (Esri) dekker hele verden.
- I mørkt tema blir topokartet og OpenStreetMap mørke (fargene snus med et CSS-filter på lag med klassen
  `topo-tiles`): mørk bakgrunn, lys tekst, mørkt vann og skog. Flyfoto og relieff beholder fargene og dempes bare litt.
- Tabellrader settes alltid inn som hele tabeller: DOMPurify fjerner `<tr>` som står alene.

## Konkurranser

- `#/konkurranser` viser kommende paraglidingkonkurranser i hele verden, XC og hike & fly, i liste og på kart, med
  utvalg på region (Norden, Europa, utenfor Europa eller ett land), type, FAI-kategori og kilde, og søk.
- Workeren henter dem hver 6. time (cron i `wrangler.jsonc`, `src/competitions.js`) fra CIVL (JSON-svaret til
  søkesiden, grenene `paragliding-xc` og `paragliding-hike-fly`) og Airtribune (listen som ligger i `window.ATDATA` på `/events/next`). Kildene har
  ingen offisielle API-er ([beslutning 0010](decisions/0010-konkurranser-fra-uoffisielle-kilder.md)).
- Acro, presisjon, speedflying, hang og «konkurranser» som varer over 45 dager (ligaer, medlemskap) tas ikke med.
  Konkurranser i grenen hike & fly hos CIVL, og navn med hike, bivouac o.l., merkes som hike & fly. Landnavnene vises
  på norsk ut fra ISO-koden.
- Samme konkurranse hos begge kildene (samme startdato, samme land og et felles ord i navn eller sted) vises én gang,
  med lenker til begge og opplysningene fra CIVL først, men posisjonen fra Airtribune (CIVL har av og til et sted med
  samme navn i et annet land).
- En kilde som feiler eller kommer tom, rører ikke det som er lagret. Etter tre tomme kjøringer på rad sier siden fra
  at hentingen må rettes. Kommende konkurranser som forsvinner fra en kilde (avlyst eller flyttet), slettes, og
  konkurranser slettes 30 dager etter at de er ferdige.
- «Ny» er det som er kommet til siden forrige besøk (`compSeen` i `prefs`). Det som kom med den første hentingen fra
  en kilde, merkes ikke.
- Eieren kan legge inn konkurranser for hånd med «Legg inn konkurranse» (navn, datoer, sted, land, type, kategori,
  lenke og eventuelt posisjon), og endre og slette dem med «Endre». Det er for konkurranser som ikke står hos kildene,
  som Norgescup-runder og arrangementer på Ekstremsportveko. De lagres med kilden `manual`
  (`POST /api/competitions/manual`, `PUT` og `DELETE /api/competitions/manual/<id>`), hentingen rører dem ikke, og de
  slås sammen med samme konkurranse når den dukker opp hos en kilde.
- Eieren kan hente på nytt med «Hent nå» (`POST /api/competitions/refresh`, høyst hvert 10. minutt). Lokalt legger
  `POST /api/competitions/dev` inn oppdiktede konkurranser til nettlesertestene.

## Utvikling

Siden «Utvikling» oppsummerer egne turer med spor over en periode (siste 12 måneder, i år, i fjor eller alle år) og gir
råd ut fra mønstre i sporene (`js/coach.js`). Den sammenligner med perioden før av samme lengde, og viser grafer over
tid og samlet høydegevinst, tid i termikk og glid for turene i perioden.

- Grunnlaget er tallene som lagres per tur: termikk, stig, svingretning, hvor ofte du gikk ut av termikken mens det fortsatt steg,
  beste minutt, høyeste punkt over start, andel sirkling, glidetall gjennom lufta og distanse.
- Reglene: ut av termikken for tidlig, ensidig svingretning eller svakere side, svak sentrering (snittet i termikkene
  mot beste minutt), lav høyde over start, glidet (se under), mye sirkling og lite distanse,
  mest glid ned, lang pause i sesongen og lenge siden sist. Hver regel krever et minste antall turer eller sirklinger i termikk.
  Tall i mellomsjiktet gir mildere råd, og det som går bra (begge svingretninger, høy termikk, XC) vises også.
- Glidet sammenlignes med dine egne beste glid på samme vinge: medianen mot de 20 % beste, når vingen har minst 8 turer
  med spor i perioden. Har den færre, brukes produsentens glidetall, eller et typisk tall for klassen (EN-A 7,5, EN-B 8,5,
  EN-C 9,5, EN-D 10,5, CCC 11), merket som anslag. Produsentene oppgir sjelden glidetall lenger.
- Speedflying regnes ikke med i termikkrådene. Rådene er tommelfingerregler, ikke en vurdering fra en instruktør.

## Utstyr og profil

- Utstyrssiden er tabeller: egne vinger (i bruk først, så pensjonerte) med periode, turer, timer, XC, glidetall og neste
  sjekk, og under dem en egen tabell med andre vinger (lånt, demo o.l.). Hver vinge endres i en dialog («Endre»), der eierskapet
  kan byttes. Navnet på en vinge åpner Turer filtrert på vingen (`#/turer/vinge/<id>`).
- Vinger er dine eller andres (lånt, demo o.l.). Bare dine vinger har «i bruk fra–til», sjekk og varsel. Andre vinger kan
  velges på turer, og viser bare turene de er brukt på.
- Bokmerket leser vingelista din på flightlog.org («Edit my wings») med periodene. Vingene der blir egne, med perioden
  derfra, også når navnet er litt lengre enn det på turene (en størrelse bak, for eksempel). Alle andre vinger blir «andre
  vinger». Lista huskes, så vinger fra senere importer merkes likt. Eierskap du har satt
  selv, endres ikke.
- I «Logg tur» (uten spor) er vingene delt i dine og andre, og «Annen vinge (lånt, demo o.l.)» legger inn en ny
  vinge som ikke havner blant dine egne.
- Glidetallet fra produsenten kan legges inn, men trengs ikke: Utvikling sammenligner med dine egne beste glid.
- «Annet utstyr»: reserve, sele, instrumenter, hjelm, radio. Reserven skal pakkes om hvert halvår, annet sjekkes hvert
  andre år, eller etter intervallet du velger.
- Innstillinger › Pilotprofil: profilbilde, sertifikatene som på flightlog.org (IPPI-nivå for paraglider, speedflying og hang, og ja/nei for stiv hang, paramotor, motorhang, seilfly og ballong), og «om meg». Profilen lagres
  på serveren og vises under Klubb › Medlemmer hvis piloten krysser av for det, og for alle hvis statistikken også er
  synlig for alle. Bildet beskjæres og skaleres ned til
  256 × 256 i nettleseren, og serveren godtar bare JPEG, PNG og WebP under 256 KB (sjekket på innholdet).
- Klubb: klubben har navn, kortnavn og logo, som den som driver siden endrer på klubbsiden. Logoen kan også ha en egen
  versjon for mørkt tema (`PUT /api/club/logo/dark`, lagret som `img/club-dark/<klubb>` i R2). Uten den lager nettleseren en
  (`public/js/logodark.js`): hvit bakgrunn som henger sammen med kanten, blir gjennomsiktig, og mørk, grå skrift og mørke
  ringer som ligger mot bakgrunnen, blir lyse. Mørke detaljer inne i fargede flater beholdes. Logoer uten hvit eller
  gjennomsiktig bakgrunn vises som før på en lys flate i mørkt tema. Kortnavnet står under navnet
  i menyen. Klubbmedlemskapet styrer hvem som ser turer med synligheten «Klubben», så det krever godkjenning: brukeren
  ber om å bli med på klubbsiden, og eieren godkjenner under Innstillinger › Brukere (`src/members.js`). Der setter
  eieren også klubben til hver bruker og oppretter nye klubber. Brukeren kan gå ut av klubben selv. En klubb i
  tilgangslisten (`adresse=Navn|klubb`) settes ved innlogging og vinner over valget i appen.
- Tilgang: eieren gir og fjerner tilgang under Innstillinger › Brukere med e-postadressen til Google-kontoen, navn og
  eventuelt klubb. Adressen lagres bare som SHA-256, med en forkortet adresse til visning (`access_invites`). Workeren
  avviser innloggede adresser uten tilgang med 403, og forsiden sier fra ([beslutning 0008](decisions/0008-tilgang-gis-i-appen.md)).
  «Fjern tilgang» sletter også API-tokenene til brukeren, så tilgangen stenges i REST og MCP samtidig. En adresse som
  også står i `ALLOWED_USERS`, har fortsatt tilgang derfra.
  «Gå ut av klubben» tømmer klubben både på brukeren og i tilgangen fra appen, så utmeldingen gjelder også etter neste
  innlogging. En klubb som står i `ALLOWED_USERS`, settes likevel ved hver innlogging.
  «Flytt til appen» kopierer adressene i `ALLOWED_USERS` inn som tilganger i appen, så lista kan fjernes. Eierens klubb står i
  `OWNER_CLUB` i `wrangler.jsonc`.
- Klubber fra NLF: `src/nlf-clubs.js` har HPS-klubbene i Norges Luftsportforbund (navn, sted, posisjon, nettside og om
  klubben har opplæring), fra den offentlige klubboversikten på klubber.nlf.no. Kontaktpersoner og e-post er ikke med.
  Ved innmelding kan brukeren velge en av dem. Klubben opprettes i flyloggen første gang noen ber om å bli med, med id
  og kortnavn fra `NLF_SHORT` i samme fil (Harstad → HPGT) eller laget av navnet (Bergen Hang- og Paraglidingklubb →
  BHPK), og eieren godkjenner som før. En klubb som
  allerede finnes med samme navn, kobles til NLF-oppføringen. Klubbsiden viser sted, opplæring og lenke til nettsiden.
  Lista oppdateres for hånd: kopier den nye oversikten inn i fila og endre `NLF_UPDATED`. Siden henter ingenting fra NLF.
- Piloter: hver pilot velger hvem som ser statistikken (turer, timer, XC, lengste tur, år og startsteder): bare meg
  (standard), klubben, eller alle som har tilgang til siden. Siden «Piloter» viser pilotene som viser statistikken for
  deg, uavhengig av klubb. Statistikken teller alle turene, også private, men selve turene følger synligheten på hver
  tur.
  Lisensnummer og fødselsdato lagres ikke.
- Klubbsiden viser de lengste delte turene siste 7 dager. Er det ingen, vises de siste 30 dager, 90 dager eller året.
- Kartet på klubbsiden viser startstedene som ble brukt det året (oransje, større jo flere turer) og de andre kjente
  flystedene (grå, fra HPGT og dine egne), med lenke til flystedet. Kartet kan vises i fullskjerm. Er det ikke flyttet,
  tilpasses det startstedene på nytt når størrelsen endres, så de fyller skjermen.
- Har du hentet klubbpiloter fra flightlog.org, kan klubbsiden vise dem i stedet for de delte turene («Delte turer» /
  «Klubbpiloter» øverst, valget huskes som `clubSrc` i `prefs`). Da vises klubben din (eller klubben som er valgt, som
  på Klubbpiloter) for ett år: nøkkeltall, de lengste turene, turer per måned, startstedene på kartet, topplister
  (timer, turer, lengste distanse, lengste tur, samlet distanse og startsteder) og de siste turene, med lenker til
  turene og pilotene. Turene derfra har ikke XC-poeng eller høyde, så de listene er ikke med. Tallene kommer fra
  `GET /api/ext/pilots?stats=1&year=`, `GET /api/ext/flights?club=&from=&to=` og `GET /api/ext/site-stats?club=&year=`,
  som bare gir eierens egne data. Andre brukere ser bare de delte turene.

## Filer

| Fil | Innhold |
|---|---|
| `src/worker.js`, `wrangler.jsonc` | API (`/api/…`): innlogging, turer, spor, innstillinger, tilgangsregler. |
| `js/flightlog-bookmarklet.js` | Bokmerket for flightlog.org (kjører på flightlog.org, sender turene med postMessage). |
| `src/flsites.js` | Flystedsdatabase fra flightlog.org: lagring og oppslag på posisjon eller ID. |
| `src/ext.js` | Klubbpiloter fra flightlog.org: piloter, turer og spor, bare for eieren. |
| `src/members.js` | Klubbmedlemskap med forespørsel og godkjenning, brukeroversikt for eieren og pilotstatistikk. |
| `src/nlf-clubs.js` | HPS-klubbene i NLF (offentlige opplysninger), brukt ved innmelding. |
| `src/extsync.js` | Klubbpiloter: tolking av sidene fra flightlog.org og innstillingen for klubben. |
| `src/publicapi.js` | Åpent API: personlige tokener, REST under `/api/v1` og MCP under `/api/mcp`. Bare lesing. |
| `src/pgpilot.js` | Kobling til pgpilot.app: OAuth, krypterte tokener, turer, IGC, startsteder og luftrom. |
| `index.html`, `personvern.html` | Forsiden med innloggingen og appen, og personvernsiden. Begge er åpne uten innlogging. |
| `js/store.js` | Klient mot API-et. Turene hentes én gang og holdes i minnet. |
| `js/parsers.js` | IGC (B-poster, H-header, G-signatur), GPX (trkpt) og KML (gx:Track eller LineString, også GpsDump). ZIP via fflate. |
| `js/analysis.js` | Start/landing, høyder (filtrerer GPS-hopp og ødelagt baro), stig, fart, termikk, glid og XC-poeng. |
| `js/view3d.js` | three.js: terreng, flyfoto eller topokart, spor med gardin, andre piloter, luftrom som volumer, følg pilot. |
| `js/charts.js` | Barogram med bakkeprofil, termikkbånd og stigstripe. Søylediagram. |
| `js/sitelookup.js` | Ukjente startsteder (etter flystedsdatabasen): pgpilot, OpenStreetMap (Overpass), stedsnavn fra Kartverket eller Nominatim. Terrenghøyde fra Open-Meteo. |
| `js/coach.js` | Råd fra sporene over en periode (siden «Utvikling»). |
| `js/app.js` | Sider, import, statistikk, klubb, dagsvisning, flysteder med termikkart. |
| `sites.js` | Startsteder og landinger fra flysteder.hpgt.com/flysteder.geojson (CC BY 4.0). |
| `/api/airspace` | Luftrom fra flysteder.hpgt.com (openAIP, CC BY-NC 4.0), hentet av Workeren fordi fila mangler CORS. Dekker området rundt klubbens flysteder. Bare veiledende. |

XC-poengene er omtrentlige. En ekte løsning bør bruke `igc-xc-score` med regelsett for XContest, Leonardo og FFVL.
