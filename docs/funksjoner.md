# Funksjoner

Hva flyloggen gjør, og hvor koden ligger: opplasting av IGC, KML, GPX og ZIP, analyse, XC-poeng, 3D, barogram,
statistikk, utstyr, klubb og dagsvisning. Turene lagres i en Cloudflare Worker med D1 og R2.

På flights.hofstad.net logger Cloudflare Access inn ([beslutning 0002](decisions/0002-cloudflare-access.md)), og
Access står foran `/api/`. Forsiden og personvernsiden er åpne ([0006](decisions/0006-apen-forside-og-personvern.md)).
Lokalt (`npm run dev`, http://localhost:4341/) finnes testbrukere med falsk innlogging. Tilgangen håndheves på
serveren i begge tilfeller. Lokalt ligger dataene i `.state` og overlever omstart.

Hvem som slipper inn, avgjøres i den felles kontoen (`hofstadnet/account`, binding `ACCOUNT`): eieren og de Konto
sier ja til for «flylogg» ([beslutning 0037](decisions/0037-konto-avgjor-tilgangen.md)). Værtjenesten (`hofstadnet/wx`)
spør Konto selv. Over service binding (`FlightsAccess` i `src/worker.js`) får den bare startstedene ved en stasjon og
området til klubben, ingen tilgangssjekk.

## Lagring og tilgang

| Hva | Hvor |
|---|---|
| Brukere, økter, turer (metadata og statistikk), vinger, egne flysteder | D1 (`src/worker.js` lager tabellene selv) |
| Sporfiler (IGC, GPX, KML) | R2, nøkkel `t/<tur-id>`, med eieren i metadata. Bytene lagres slik de ble lastet opp: UTF-8, eller Latin-1 (merket `enc: latin1`) for instrumenter som skriver det, så «Last ned spor» gir originalfilen og signaturen i en IGC stemmer |
| Tema (lyst, mørkt, som systemet; mørkt er standard). Farger, skrift, toppfelt og meny fra fellespakken i Konto (beslutning 0035) | localStorage i nettleseren. Temaet også i informasjonskapselen `hn_visning` på hele domenet, så Været, Status og hofstad.net viser det samme (beslutning 0014 i hofstadnet-web). Bakgrunnen er lik som i Været og Status, med den samme svake gløden øverst i mørk visning |
| Kopi av turlista (`GET /api/flights`), så den bare hentes på nytt når noe er endret. Serveren spørres alltid først (`?have=<merke>`) og svarer `same` når kopien er lik. Merket (`flightsMark` i `src/worker.js`) regnes av antall og versjoner for turene brukeren ser, navnene til de andre eierne og versjonen av vingene og stedene deres, uten å lese turene, så en uendret liste koster én liten spørring. Merket har to deler (`m2:<andre>.<turer>`): er bare turene endret, sender nettleseren også når kopien er fra (`since`), og får bare turene endret siden da, med id og versjon for alle turene den ser (`revs`). Mangler kopien en tur eller har en annen versjon, hentes hele lista. Startsteder fra andre piloter står bare så lenge en delt tur fra samme pilot peker på dem (`js/flightcopy.js`). Uten nett vises kopien bare til lesing (beslutning 0045), med hvem som var innlogget og innstillingene deres (`/meg`: id, navn, klubb, nivå og innstillingene, ikke e-post). Slettes ved utlogging, utløpt innlogging og bytte av bruker | Cache Storage i nettleseren (`flylogg-turer`) |
| Selve siden og filene den laster (HTML, skript, stilark, ikoner), så Flylogg åpner uten nett. Ingenting om brukeren, aldri API-et | Cache Storage i nettleseren (`flylogg-skall-v1`), skrevet av `sw.js` |
| Tidsvinduene for klubbpiloter (`extAir`) | localStorage, slettes ved utlogging, når innloggingen er borte og når en annen bruker logger inn (`flylogg.localOwner` husker hvem dataene hører til) |
| Oversikten over lagrene over (`hn.lokalt.flylogg`: nøklene, `flylogg-turer` og `flylogg-delt`), så «Logg ut» i Konto og på forsiden av app.hofstad.net rydder dem også før Access logger ut (`shell/v1/local.js` i hofstadnet/account) | localStorage, skrevet når Flylogg ser hvem som er innlogget |

Synlighet per tur: **privat** (bare eieren), **klubb** (medlemmer av samme klubb) eller **offentlig** (alle innloggede).
Standard for nye turer er offentlig (alle innloggede, og bare de eieren har gitt tilgang, kan logge inn), og kan endres på Turer-siden, der også mange turer kan endres samtidig.

Serveren:

- avgjør synlighet i SQL-spørringen, så turer man ikke har tilgang til, aldri sendes til nettleseren
- svarer 404 både for «finnes ikke» og «ikke din» på turer og spor
- lar bare eieren endre og slette turer og spor
- godtar en ny tur bare når sporet på samme id er lastet opp av samme bruker, og viser ikke et spor som er merket med
  en annen eier enn turen. Id-ene lages med `crypto.getRandomValues` i `Store.uid`, så de kan ikke gjettes
- lagrer profilen bare gjennom `/api/profile`, med reglene der, aldri gjennom `/api/kv`
- gir hver egen tur og hver innstilling en versjon (`rev`, i turlista og i `kvRev` fra `/api/me`). Nettleseren sender
  versjonen den endret fra i hodet `X-Versjon`. Er det lagret noe annet siden (en annen fane eller bokmerket), svarer
  serveren 409 med det som er lagret nå, og `merge3` i `store.js` slår sammen: det bare én side endret, vinner, lister
  med id (vinger, startsteder, utstyr) slås sammen per id, og ved samme felt vinner endringen i fanen. Uten hodet vinner
  den siste. PUT og DELETE prøves to ganger til når databasen svarer 503. Er turen slettet et annet sted (serveren svarer
  404 på turen, eller lagringen kommer etter en sletting som skjedde mens den pågikk: en tur som fantes, bare
  oppdateres med `UPDATE`, aldri settes inn på nytt), lages den ikke på nytt: lagringen feiler med `deleted`, og loggboka sier at turen og sporet er slettet
  og tilbyr «Lagre som en ny tur» (uten spor) med det som står i skjemaet. En nettfeil under sjekken gir feilen videre,
  og ingenting lagres. Mangler sporet til en tur som finnes, viser turen det i stedet for å feile
- lagrer hver tur bare én gang per eier: samme spor (`track.hash`), samme tur hos kilden (`extRef.tripId`) eller
  samme tur i appen (`appRef.id`) har en unik nøkkel i egne kolonner på `flights` (`track_hash`, `fl_trip`,
  `pg_id`). En ny tur som treffer en av dem, gir 409 med `duplicate` (id-en som finnes), og importen teller den som
  «fantes fra før» og rydder bort sporet som ble sendt først. Turer som var doble fra før, beholder nøkkelen på den
  eldste, og alle kan fortsatt endres. Turer uten spor og ekstern id sjekkes bare i nettleseren
- sjekker tallene på turen (`src/trackcheck.js`): når et spor lastes opp, leser serveren punktene selv og lagrer et
  sammendrag (antall punkter, tid og lengde) i metadataene i R2. Når turen lagres, gjelder faste grenser (høyst 24
  timer, 1000 starter, 1000 km XC, 10 000 m høyde) og grenser fra sporet (XC-distansen høyst to ganger sporlengden,
  sporlengde og avstand fra start høyst sporlengden, XC-poengene høyst faktoren ganger distansen). Et tall utenfor
  lagres ikke (null), navnet står i `capped`, og eieren ser det på tursiden. Turen lagres alltid. Varigheten sjekkes
  bare mot 24 timer, fordi eieren kan rette den selv
- regner om tallene på egne turer med spor når analysen endres (`STATS_VERSION` i `public/js/summary.js`): den faste
  jobben «ownstats» hvert minutt (`src/ownstats.js`, beslutning 0043) tar høyst 30 turer eller 12 s om gangen, med den
  samme koden som nettleseren bruker ved import, og sjekker tallene som over. Turen lagres bare hvis den ikke er endret
  imens, og får ny versjon, så nettleserne henter den på nytt. Nettleseren regner ikke om selv og venter ikke: sidene
  viser de gamle tallene til de nye er lagret. Status viser jobben som «Omregning av egne turer»
- sender bare feltene i lista `SHARED` (`src/worker.js`) til andre enn eieren. Et nytt felt på turen deles ikke av seg selv.
- sender aldri notater, «lærte», vinge-id, hendelser eller vurdering til andre enn eieren. Vingenavnet får alle som kan se
  turen. Sporet får de som et nytt spor med bare tid, posisjon og høyde (også før avgang og etter landing), laget av
  `shareTrack` i `src/tracktext.js` når det hentes, både i appen, API-et og MCP. Hoder, navn, filnavn og signatur er
  ikke med. Eieren får alltid originalfilen.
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

Forsiden er åpen for alle ([beslutning 0006](decisions/0006-apen-forside-og-personvern.md)):

- `/` er `public/index.html`. Uten innlogging viser den hva Flylogg er, og en boks for innlogging. Med innlogging
  vises appen.
- «Logg inn med Google» går til `/api/login`. Access står foran `/api/` og logger inn med Google, og Workeren sender
  tilbake til `/`. Siden man var på (`#/…`), huskes i `sessionStorage` og åpnes etter innloggingen.
- Logger brukeren ut, eller er innloggingen borte (svar 401 eller videresending fra Access), lastes siden på nytt og
  viser forsiden. Svar som kommer etterpå, gis ikke videre (`leaving` i `store.js`), så det ikke dukker opp
  feilmeldinger mens siden lastes.
- Personvernet står i avsnittet Flylogg på personvernsiden til appen, https://app.hofstad.net/personvern/#flylogg
  ([beslutning 0029](decisions/0029-personvern-pa-hofstad-net.md)): hva som lagres, hvem som ser det, hvilke tjenester
  siden bruker, og sletting. Den lenkes fra forsiden, fra sidemenyen i appen og fra Innstillinger › Turene dine, og
  `/personvern` sendes dit (`public/_redirects`). Endres det som lagres eller hvilke tjenester siden bruker, lages en
  pull request i hofstadnet/app samtidig (`src/personvern-tekst.js`).

## Appkoblingen

Siden «App» kobler flyloggen til en flyapp med eget API (adressen er `server.app.base` i oppsettet, se [kilder.md](kilder.md)). API-et der kan bare lese.
Henting av turene krever et abonnement i appen. Uten det svarer appen 403, og flyloggen viser forklaringen derfra.

- Uten kobling: startsteder i nærheten (navn, høyde, vindretninger) brukes først når ukjente startsteder slås opp.
  Luftrommet kommer fra den felles luftromstjenesten, ikke fra appen.
- Med kobling (OAuth 2 med PKCE, dynamisk registrert klient, scopes `flights:read world:read`): turene hentes og kobles
  til turene i loggen på starttid. Tallene fra appen vises på turen («Samme tur i appen»), og turer som bare
  finnes i appen, kan lastes ned som IGC og importeres.
- Bare flyturer hentes: aktivitet «fly», eller importert til appen fra kilden, med paraglider, speedvinge eller
  hangglider. Gåturer, bilturer og ukjent aktivitet tas ikke med. Turer uten dato i appen (1970) og turer appen
  har to ganger, vises, men er ikke valgt.
- Vario-fila vinner: finnes turen fra før, hoppes kopien fra appen over. Kom turen inn fra appen (ofte appens egen
  sporing uten ekstern vario), erstatter en senere importert vario-fil sporet. Turens id, synlighet, notater og
  koblingen til appen beholdes.
- Tokenet lagres kryptert (AES-GCM, nøkkel `TOKEN_KEY` i `.dev.vars`) i D1 og sendes aldri til nettleseren.
  «Koble fra» trekker det tilbake i appen. Tilbakekallet fra appen finner brukeren via `state` (tilfeldig, 30
  minutter, brukes én gang), fordi den lokale økt-cookien med SameSite=Strict ikke følger med fra et annet nettsted.
- Koblingen må fullføres i nettleseren som startet den: `/api/app/connect` legger `state` i en cookie
  (`flylogg_app`, HttpOnly, SameSite=Lax, bare for `/api/app/callback`, 30 minutter), og callback krever at den
  er lik `state` i svaret. Er noen logget inn, må det også være brukeren som startet. Ellers kunne en annen bruker
  sende sin egen startlenke og få app-kontoen til mottakeren koblet til seg (ASVS V10.1.2).

## Kilden

«Kilden» er den andre flyloggen turene hentes fra. Den har ikke noe API ennå, så flyloggen henter
turene med et bokmerke til de får det. Appen og kilden ligger under «Innstillinger» (tannhjulet ved navnet), ikke i hovedmenyen. Siden heter «Innstillinger i Flylogg» og har bare det som hører til Flylogg; kontoen, visningen og tokenene for alle sidene står i Innstillinger i Konto (`konto/`), og brukere og tilgang i Admin der. Brukere og klubber (`#/brukere`) nås fra Admin i Konto, og Status for Flylogg (`#/status`) fra kortet for Flylogg i Status › Avansert, som er den ene inngangen til driften; ingen av dem står under Innstillinger, og hele arkivet med spor lastes ned med «Last ned alt ditt» i Konto.

- Bokmerket kjører hos kilden i pilotens egen, innloggede økt (også private turer). Flyloggen lagrer aldri
  innloggingen. Det åpner flyloggen i et nytt vindu og sender data med `postMessage`. Flyloggen godtar bare meldinger
  fra kilden og fra vinduet som åpnet den.
- Bokmerket på bokmerkelinja er en liten laster ([beslutning 0009](decisions/0009-bokmerket-laster-koden.md)): den
  åpner flyloggen i et nytt vindu med en gang (mens trykket gjelder, ellers kan nettleseren stoppe vinduet) og laster
  koden fra flyloggen hver gang. Det må derfor bare dras én gang. Lokalt (http) og som reserve
  («bokmerket med all koden») ligger hele koden i lenken, og da må det dras på nytt etter en endring. Bokmerket sender
  versjonen sin (`v`, nå 7), og et eldre bokmerke virker, men siden ber deg bytte det.
- Høyst tre forespørsler mot kilden går samtidig, uansett hvor mange deler av hentingen som går parallelt.
  Eksporten og vingelista hentes samtidig. Bokmerket prøver igjen etter 3, 10 og 30 s når kilden svarer 5xx eller
  429, eller nettverket feiler.
- Vinduet med flyloggen blir stående på siden mens hentingen pågår. Andre sider åpnes i en ny fane, og nettleseren
  spør før vinduet lukkes eller lastes på nytt. Etter 5 minutter uten noe fra bokmerket virker lenkene som vanlig.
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
- Vinge og klasse fra kilden er fasit, også for turer som finnes her fra før. En vinge som mangler under
  Utstyr, opprettes som inaktiv, med første tur som «i bruk fra», og som lånt hvis den ikke står i vingelista din der.
- En ny bruker (ingen egne turer og ingen valgt synlighet) får «Hvem skal se turene?» én gang før noe lagres. Valget
  blir standarden for nye turer. Turer som er lagret fra før, endres ikke.
- Dine egne nye turer lagres av seg selv, uten gjennomgang, så snart sporene og startstedene deres er hentet og før
  klubbene (`flylogg-own-done`). Du trenger bare å trykke på bokmerket. Turer med spor går gjennom den samme analysen
  som importen på Logg tur, men uten å bytte side, så hentingen fra klubbene går videre. En tur som finnes her (samme spor
  eller starttid innen 2 minutter), hoppes over. Har en tur her ikke spor, men kilden har det, legges sporet til turen,
  og en tur du har ført for hånd samme dag og tid, får sporet. Et bokmerke med all koden fra før dette lagrer egne turer
  først når alt er hentet. Turer gitt til deg av andre (under) vises med knappene «Importer» og «Lagre».
- Turer uten spor lagres som manuelle turer med dato (norsk tid), starttid (valgfri), flytid, antall starter,
  klasse, startsted, vinge og notat. Et startsted som ikke finnes, skrives inn under «＋ Nytt startsted …» og lagres som
  navn uten posisjon. «Lagre og legg inn en til» lagrer og lar dato, gren, sted, vinge og synlighet stå til neste tur.
  Turer med ugyldig dato hos kilden (f.eks. «2024-01-00») listes for retting der.
- Startsteder: fra kilden brukes bare koordinater, beskrivelse og lenke. Et flysted i startstedsregisteret til klubben
  innen 400 m går foran, så et startsted fra appen. Først når ingen finnes, opprettes et eget. Høyden regnes ut fra
  koordinatene (terrengmodellen i oppsettet, `geo.elevation`), ikke tatt fra kilden. Turer får startstedet når det blir kjent.
- Vario-fila vinner også her: et spor fra kilden erstattes av en vario-fil av samme tur som importeres senere.

### Klubbturene for VIP

Med rettigheten `clubflights` i Konto (VIP og Admin som utgangspunkt, [beslutning 0041](decisions/0041-klubbturene-for-vip.md))
ser personen eierens klubbturer under Klubb, Vinger, Kart, flystedene, turene og i søket, men kan ikke endre dem
(`src/extview.js`). `/api/me` har `extRead: true`, og appen skjuler da Vis-krysset, Slett, Kontoer, «Hent turlista på
nytt», Avvik og hentingen av klubbene. Skjulte piloter og piloter som er knyttet til en bruker, vises ikke. Alt annet
under `/api/ext/` enn lesingen gir 403. Testbrukeren `vip` lokalt har rettigheten.

### Turer gitt til en ny bruker

Når en klubbpilot får egen bruker, kan eieren av siden gi pilotens turer til brukeren uten at piloten må kjøre bokmerket
(Klubbpiloter › piloten › Kontoer › «Gi turene til brukeren»). Det setter `linked_user` på piloten
(`PUT /api/ext/pilots/:id/link`, bare eieren av siden). Brukeren kan ha logget inn, eller bare ha fått tilgang i appen:
da lagres `inv:` og sjekksummen av adressen, som blir til brukeren ved første innlogging (`user_emails`).

- Det er en kopi. Eierens klubbpiloter, turer og spor blir liggende, også om brukeren slettes senere.
- Brukeren ser turene under Innstillinger › bokmerket («Turer gitt til deg», `GET /api/ext/shared`) og sporene med
  `GET /api/ext/shared/tracks`. Begge gir bare turene til piloter som er knyttet til den innloggede brukeren.
- Første gang brukeren åpner Flylogg etter at turene er gitt, importeres de av seg selv (`checkShared` i `js/app/pgapp.js`):
  samme kobling som bokmerket, så turer som finnes fra før, kobles, turer uten spor lagres som manuelle, og turer med spor
  går gjennom importen og lagres uten gjennomgang. En ny bruker (ingen egne turer og ingen valgt synlighet) får først
  «Hvem skal se turene?» én gang, og valget gjelder alle turene, også de uten spor. Startstedene hentes fra flystedsdatabasen. At det er gjort, huskes i
  `prefs.sharedDone`. Knappen «Se over og importer» under Innstillinger › bokmerket kan brukes igjen senere.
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

### Vingeregisteret

Flylogg har et eget register over vinger på markedet (`src/wingdata.js`): produsent, modell og klasse (EN-A til EN-D,
CCC, tandem, speed, mini, akro og paramotor), også nyere modeller som ennå ikke finnes i turene. Klassen er den
vanligste for modellen. Bare klasser som er kontrollert mot produsentens side, står som sikre (`CHECKED` i samme fil,
med hvor og når). De andre vises med spørsmålstegn og forklaring, og fylles ikke inn på egne vinger. Står klassen tom,
er den ukjent. Nye modeller legges inn i fila, med test i `tests/unit/wings.test.mjs`
([beslutning 0033](decisions/0033-vingeregister.md)).

- **Egne vinger:** under Utstyr › Ny vinge eller Endre velges modellen fra registeret, og navn, gren og kontrollert
  klasse fylles inn. Er klassen ikke kontrollert, står den bare som hint. Finnes ikke vingen, skrives navnet inn som før. Vinger uten modell kobles av seg selv når navnet bare kan bety
  én modell (`model` på vingen i kv «wings»). Velger du bort modellen, kobles den ikke igjen (`modelSet`).
- **Klubbpilotene:** vingen på turene hos kilden er fritekst, skrevet på mange måter («Ozone Zeolite 2 MS», «zeolite2»).
  Teksten lagres som den er. Summene per pilot har turer, timer, lengste tur, siste og første dato, sum km, lengste
  flytid, id-en til den lengste, første og siste turen og turer og timer per år per vingetekst (`sums.g`, `sums.gv` = 4; eldre summer fylles i bolker fra
  timesjobben, `fillGliders`),
  og teksten kobles til en modell når siden leses (`matchGlider` i `src/wings.js`). Størrelsen holdes for seg. Teksten
  står som ukjent når den har to vinger, en generasjon eller utgave som ikke er i registeret (Zeolite GT er ikke
  Zeolite), eller et modellnavn som finnes hos flere produsenter uten at merket står der. Tekster som ikke sier hvilken
  vinge det er («skolevinge», «tandem», «ukjent», én bokstav), og tekster med bare produsenten (og størrelse eller
  farge), får egne grupper (`why` = `generell` og `merke`) og teller ikke som mangler i registeret. På Klubb › Vinger står
  de samlet i én linje over lista over tekster som ikke er koblet, og lista viser de 100 med flest turer. Hangglidere har
  klassen H (gren HG); tallet etter modellen er der størrelsen (Litespeed 4), ikke en generasjon. Vanlige skrivefeil
  («teqila», «alpna», «russsssh») rettes i `WORDS` i `src/wings.js`, og Icaro og Icaro 2000 deler ordet «icaro».
- **Klubb › Vinger** (`#/vinger`) viser modellene med produsent, modell, klasse, gren (når alle grenene vises), antall
  piloter, turer, timer, lengste tur, høyeste punkt, raskeste snittfart, landet med flest turer og første og siste tur
  (med lenke til turen og piloten), med søk, gren og sortering på hver kolonne. Kortet **Statistikk** under lista fordeler
  vingene i lista på produsent, klasse, gren eller land: vinger, turer, timer, andel av turene og vingen det flys mest
  med i hver gruppe. Det regnes ut i nettleseren fra lista. Landet er landet startstedet ligger i hos kilden. Turene per
  land står i summene per pilot (`sums.gc`: vingetekst → { land-id: turer }), skrevet av `fillGliders` sammen med
  `sums.g`. Piloter med vingetall fra før landene var med, får bare landene talt opp i timesjobben
  (`fillGliderCountries`, høyst 1 000 piloter, samme pauser og brems), så vingetallene ikke regnes ut på nytt. Modellsiden
  har kortet **Land** (turer og piloter per land) og tallene Første tur og Siste tur med lenke til turen og piloten. Øverst står rekordene (flest turer, timer og piloter,
  lengste, høyeste og raskeste tur med vingen og piloten). Valget «Hvem» bytter mellom alle klubbpilotene, én klubb
  (`GET /api/ext/wings?club=`) og Mine vinger (egne vinger under Utstyr, regnet ut i nettleseren). Høyest og raskest
  kommer bare fra spor som ser ut som en flytur (`TRACK_OK`, `ALT_SQL` og `FAST_SQL` i `src/quality.js`, samme grenser
  for egne turer): ikke over 35 m/s bakkefart eller 15 m/s stig, minst fem minutter og høyst 8 000 moh. Raskest er
  snittfarten over XC-distansen på turer over 10 km og en halvtime med minst tre termikkbobler, høyst 60 km/t. Turer uten
  spor teller i turer og timer. Tallene står i summene per pilot (`sums.g`, versjon 6), så siden regner ikke når den åpnes.
  Vingene telles opp av `fillGliders` i timesjobben (høyst 400 piloter, venter tre ganger spørretiden mellom bolkene), ikke
  hver gang summene til en pilot regnes ut på nytt (da står de gamle til de er talt opp, `gv` 0). Vingesiden teller opp
  bare nye piloter (tomme vinger), høyst 20, når den åpnes. Piloter med gamle tall venter på timesjobben: 30.12.2026 tok
  20 slike 52 s på siden. Opptellingen går gjennom turene til piloten én gang (29.12.2026: delspørringene per
  vingetekst overbelastet klubbdatabasen). Glidefarten slår opp turene til piloten først og analysene etterpå, ikke alle
  analysene til eieren (`tests/unit/plans.test.mjs`). Timesjobben stopper når databasen er overbelastet (`src/brake.js`).
  Modellsiden har kortet **Fart gjennom lufta** (anslag): fordelingen av farten på rette glid mellom termikkene (farten
  over bakken med vinden fra termikken trukket fra, `airGlides` i `public/js/analysis.js`, `ga` i analysen av klubbsporene,
  versjon 2), anslått trimfart (toppen i fordelingen), midt 50 % og andelen av glidetiden som trolig er med speed (mer enn
  8 km/t over trimfarten, `airSpeedSummary` i `src/wings.js`), også per størrelse. Det vises fra fem turer og 30 glid, med
  hvor mange turer, glid og piloter det bygger på. Vekt og seletøy er ikke kjent. Prøvd 29.12.2026 på 15 spor hver for
  to modeller: tydelig topp ved trimfarten og en hale med raskere glid.
  Hver vinge (`#/vinger/<id>`) viser tallene for vingen samlet (piloter og klubber, turer og første tur, flytid og
  lengste flytid, km totalt, lengste tur med lenke til turen og piloten, turer og timer per år) og pilotene som flyr den: klubb, turer, timer,
  km, lengste tur, første og siste tur og størrelse. Lista kan sorteres på hver kolonne og filtreres på klubb. Turene
  (lengste, første og siste) lenker til selve turen, og bare pilotnavnet til pilotsiden; klubben lenker til klubben. Alle skrivemåtene av samme modell telles sammen. Tallene kommer fra summene, så siden regner ikke
  ut noe når den åpnes (eierens valg 29.12.2026). Samme innsyn som Klubbpiloter: bare for den som hentet dataene, uten
  skjulte piloter (`GET /api/ext/wings`, `GET /api/ext/wings/<id>`). Har du selv turer med en egen vinge under Utstyr som er
  koblet til modellen, står du i pilotlista merket «deg» og med i tallene øverst og per år, også når du ikke er
  klubbpilot hos kilden. Raden regnes ut i nettleseren fra dine egne turer (`ownModelRow` i `js/app/source.js`),
  og navnet lenker til turene dine med vingen. I oversikten (`#/vinger`, alle klubbpilotene) telles du på samme måte som
  én pilot til på modellen (`addOwnToModels`), også på modeller bare du flyr. Valget av én klubb viser bare klubben.
  Under kortet «Om vingen» står vingen i 3D (`View3D.wingPreview`) med produsentens fargevalg som knapper. Kommer man fra en pilot
  (`?pilot=`) eller en egen vinge (`?vinge=`), vises den i fargen og størrelsen til den. Vingen svinger sakte (står stille
  ved redusert bevegelse), kan dras rundt og tegnes bare mens den er på skjermen. 3D-koden hentes først der.
- **Om vingen:** modellsiden har et kort med lenke til produsentens side for modellen, celler, sideforhold, areal og
  vingevekt, og en tabell per størrelse med vektområde, vingevekt, klasse og testen (lenke til rapporten i testlista,
  ellers testorgan og nummer hos Air Turquoise eller EAPR, uten lenke) og vurderingen av størrelsen der den finnes.
  Navnet og lenkemalene for testlista står i oppsettet (`links.wingtest`, [docs/kilder.md](kilder.md)). Tallene er lest hos
  produsenten og står i `src/wingspecs.js`; det som mangler der, står tomt. Celler og mål fra 3D-registeret
  (`src/wingshapes.js`) brukes i stedet for å lagres to ganger (`GET /api/wings/info/<id>`,
  [beslutning 0039](decisions/0039-vingefakta-og-testlenker.md)). Tabellen har også flat og projisert spenn og
  linelengde per størrelse når 3D-registeret har dem.
- **Lineplan og dokumenter:** nederst i «Om vingen» står lenker til produsentens lineplan, håndbok, korte innføring,
  servicehefte, produktark og testrapportene produsenten legger ut, med størrelse og språk der filnavnet sier det
  (Ozone: mappen med håndbøker, lineplan og vedlikehold per modell). Lenkene står i `src/wingdocs.js` ([beslutning 0050](decisions/0050-vingedokumenter-som-lenker.md)), funnet på
  produsentens modellside i `src/wingspecs.js` der robotreglene tillater det, og bare på produsentens eget domene.
  Filene kopieres aldri til oss. Modeller uten egne lenker får produsentens nedlastingsside (`MAKER_DOCS`) når den
  finnes, og uten egen lineplan står det at den som regel er bakerst i håndboka.
  [beslutning 0039](decisions/0039-vingefakta-og-testlenker.md)).
- **Hvem flyr hva:** `#/vinger/hvem` viser de mest flydde modellene eller produsentene per klubb, fylke, landsdel eller
  land, med gren og år (året gjelder klubbene). Sammenligningen har de største vingene som rader og de største gruppene
  som kolonner, med andelen av turene i hver gruppe. Lista over gruppene har de tre mest flydde, og et klikk på en gruppe
  viser alle vingene der (turer, andel, piloter og timer for klubbene). Klubben er klubben piloten hører til, fylket,
  landsdelen og landet er der turen startet. Modellsiden og produsentsiden har kortene **Klubbene** og **Fylkene**, og
  klubbsiden for klubbpilotene har knappen Vingene. Turene per startsted står i summene per pilot (`sums.gs`), og
  `fillGliderSites` teller dem opp i timesjobben for piloter fra før. Tallene kommer fra `GET /api/ext/wings?more=1`
  ([beslutning 0052](decisions/0052-hvem-flyr-hva.md)).
- **Produsentene:** `#/vinger/produsenter` viser alle produsentene i vingeregisteret med logo, hjemland, antall modeller,
  modeller i bruk, turer, andel og modellen det flys mest med, med valget Norge, Norden eller Verden (turene er fra de
  norske klubbene, så Verden er hvor norske klubbpiloter har fløyet). Hver produsent (`#/vinger/produsent/<slug>`) har
  logoen, hjemlandet og lenke til produsentens side, tallene i området (turer, modeller i bruk, mest flydd, lengste og
  siste tur), landene turene er fløyet i, alle modellene (klasse, år, generasjon, piloter, turer, timer, siste tur og
  lenke til produsentens side), generasjonene av hver modell, og seler og nødskjermer fra sjekken av markedet, med
  egne vinger og eget utstyr fra produsenten under Utstyr. Modellsiden har en linje med produsenten og generasjonene
  (forrige og neste), smulestien går via produsenten, og produsenten i lista og statistikken lenker til produsentsiden.
  Profilen og logoene står i `src/makerinfo.js` og `public/img/makers/`; tallene regnes i nettleseren fra
  klubbvingene (`js/app/makers.js`, `GET /api/wings/makers`, `GET /api/wings/makers/<slug>`,
  [beslutning 0051](decisions/0051-produsentsider-og-logoer.md)).
- **Nytt på markedet:** eieren ser et kort med vinger som mangler i vingeregisteret, og seler og nødskjermer som er
  kommet til siden første sjekk. Én gang i uka leser Workeren den første siden av testlista over godkjent utstyr
  (oppsettet `server.market`, [docs/kilder.md](kilder.md)) og modellsidene til produsentene i produsentregisteret
  (`src/makers.js`), bare der robotreglene tillater det (`src/market.js`, jobben `market`). Bare navn, produsent,
  testnummer, dato og lenken tas vare på (app_kv «market:watch»). Skjul tar et funn ut av lista. Ingenting legges inn i
  registeret av seg selv (`GET /api/wings/market`, `POST /api/wings/market/seen`,
  [beslutning 0040](decisions/0040-nytt-utstyr-og-produsentregister.md)).
- **Retting:** tekstene som ikke kunne kobles, står nederst. Eieren av siden kan koble en tekst til riktig modell eller
  merke den som «ikke en vinge» (`PUT /api/ext/wings-fix`, lagret i app_kv «wings:fix»). Rettingen gjelder alle turene
  med teksten med en gang.
  Koblingen av de over 20 000 vingetekstene huskes i Workeren mellom oppslagene (`wingMatches` i `src/ext.js`), og
  glemmes når rettingene endres.
- `GET /api/wings/models` gir registeret til valget under Utstyr, og koblingen for navn (`?name=`, høyst 50).

Vinger kan merkes som miniwing eller single skin under Utstyr. De vises bare når vingetypen er valgt, så de ikke
blandes med vanlige vinger. Tall utenfor 1–20 regnes som feil og holdes utenfor. Siden viser median og de midterste 50 % per vinge, alle turene
over tid farget etter vinge, og en tabell over startsteder der minst to vinger har minst to turer. Vekt, trim,
speedbar og luftmasse påvirker også tallene, så små forskjeller sier lite.

## Ukjente startsteder ved import

Starter en tur mer enn 1,5 km fra startstedene i startstedsregisteret og fra brukerens egne startsteder, lages et nytt
eget startsted. Starter innen 1,2 km fra hverandre blir ett sted. Navn, høyde og lenke hentes fra den første kilden som
har et startsted i nærheten:

1. Flystedsdatabasen fra kilden, innen 500 m. Den er felles for alle brukere, så nye brukere får navnene derfra
   uten å hente noe selv. Startstedet får lenke til kilden og ID-en til startstedet der.
2. appen, innen 800 m. Vindretningene fra appen tas med også når navnet kommer fra kilden.
3. kartdataene (`geo.pois`), så filnavnet, så stedsnavn (`geo.names`, ellers `geo.reverse`), og til slutt koordinatene.

Filnavnet brukes bare når det har et ord som ligner et stedsnavn. Dato, klokkeslett, løpenummer, instrumentkoder
(«XCT-ABC-01») og ord som «test», «track» og «flight» regnes ikke som steder, så «2025-05-20-test2.igc» gir
stedsnavnet eller koordinatene i stedet. Egne startsteder fra eldre importer som fortsatt heter som et slikt filnavn, får
et nytt navn når siden åpnes, og turene derfra får det samme navnet. Det gjelder også egne startsteder som har
koordinatene som navn («Startsted 61,700, 8,900»). Navnet tas fra et kjent startsted innen 400 m, så fra et startsted
i appen, og så fra nærmeste stedsnavn. Uten treff blir koordinatene stående, og stedet prøves igjen høyst én
gang i uka. Navn du har gitt selv, røres ikke.

Navnet kan rettes i gjennomgangen før lagring.

## Gjennomgangen ved import

- **Hvem skal se turene?** står øverst, med Bare meg, Klubben og Alle i Flylogg (verdien `offentlig`: alle som kan logge inn,
  ikke åpent på nettet). Valget gjelder alle turene i importen, og hver tur kan endres i lista. Alle i Flylogg er
  forhåndsvalgt. Ved første import (ingen egne turer fra før), og når ingen standard er bekreftet ennå, blir valget også
  standarden for nye turer, og kortet sier at andre ser vingen og sporet, også før avgang og etter landing. Valget lagres
  på serveren før turene: feiler det, lagres ingen turer, og «Lagre» prøver igjen. «Lagre» tar ett trykk om gangen, og
  et valg som serveren ikke har bekreftet ennå, regnes ikke som valgt (`Store.LS.confirmed`). Uten bekreftet standard lagrer heller
  ikke bokmerket og kilden av seg selv før valget er tatt.
- **Turer for andre piloter** (et annet pilotnavn i fila, som en tandempassasjer eller en venns spor) starter som Bare
  meg, fordi den andre piloten ikke har sagt ja til å dele sporet. Valget øverst gjelder egne turer, og turen for den
  andre piloten endres på raden.
- **Turer som får et nytt spor** beholder synligheten de har. Raden og valget øverst viser det som blir lagret
  (`savedVis` i `public/js/app/import.js`): et trykk på valget øverst, eller et valg på raden, gjelder også disse turene,
  mens bokmerket og kilden aldri endrer den. Sporet lagres som en ny versjon, og turen bytter til den først når turen
  er lagret ([0044](decisions/0044-spor-i-versjoner.md)). Feiler lagringen, har turen det gamle sporet og de gamle tallene.
- **Klubben** vises ikke som valg for den som ikke er i en klubb, fordi ingen andre da ville sett turen. Står en tur alt
  som Klubben, vises valget med forklaringen «du er ikke i en klubb, så ingen andre ser den».
- **Datoen** er dagen i norsk tid da turen startet, ikke datoen i UTC fra fila: en tur som starter 00:30 om sommeren
  (22:30 UTC), står på riktig dag.
- **Vinger i filene**: et vingenavn fra selve fila eller mappenavnet blir en ny egen vinge under Utstyr når turene
  lagres («Opprett som ny vinge» er forhåndsvalgt), i bruk fra første tur, med navnet som navn i sporfiler. Velg en
  vinge du har fra før hvis det er samme vinge. Navn i parentes i filnavnet er ofte en sele eller et instrument, og står
  som «Ikke en vinge» til du velger noe annet.
- Når filene er valgt, skjules slippsonen («Velg andre filer» tar den fram igjen), og siden ruller til gjennomgangen, så
  den ikke havner under skjermkanten på mobil. «Lagre» står fast nederst i skjermen mens man ruller.
- **Det korte kortet:** én til tre egne turer uten noe som må avklares (vingenavn som ikke er koblet, første import eller
  filer som ikke kunne leses) får et kort kort med dato, tid, startsted, vinge og synlighet, og «Lagre turen». «Se alle
  detaljer» gir hele gjennomgangen. Én tur åpnes etter lagring med loggboka framme under overskriften «Hvordan var turen?».
- **Spor til en tur uten spor:** finnes en egen tur uten spor samme dag, med én start og starttid innen en halvtime (eller
  uten starttid, men omtrent samme flytid, og som eneste slike tur den dagen), legges sporet til den turen i stedet for å
  bli en ny tur. Notat, «Lærte», vurdering, vind, vinge og gren fra turen beholdes. Synligheten på raden er turens, og
  det som står der når du lagrer, gjelder (velger du Bare meg, gjelder det også sporet). Valget «Lagre som en ny tur» står
  på raden. Bokmerket, som lagrer uten gjennomgangen, beholder alltid synligheten turen hadde: bare et valg piloten gjør
  på raden, endrer den. Navnet fra regnearket (`csvSite`) følger med, så en ny import av samme regneark kjenner igjen
  turen også etter at den har fått spor.
- På smal skjerm (under 700 px) blir tabellene i gjennomgangen kort, én tur per kort med navnet på feltet over valget.
  På PC har tabellen sju kolonner, så den får plass på 1366 px.
- «Hvor finner jeg filene?» under opplastingen forklarer hvor sporene ligger i apper, instrumenter, klokker og
  tjenester man har lastet opp til før.

## Appen på telefonen og «del til»

Flylogg kan legges på hjemskjermen som app (`manifest.webmanifest`, [beslutning 0019](decisions/0019-app-pa-telefonen-og-del-til.md)).
Logg tur foreslår det på telefon og nettbrett, med knappen «Installer Flylogg» der Chrome tilbyr det, og en forklaring
for iPhone.

- På Android står Flylogg da i delingsmenyen. Del IGC-, GPX-, KML- eller ZIP-filer fra XCTrack, Flyskyhy, SeeYou
  Navigator eller filbehandleren, så åpnes Logg tur med filene i den vanlige gjennomgangen. Turene lagres først når du
  trykker Lagre.
- Service workeren (`sw.js`) tar imot delingen og legger filene i nettleseren til Logg tur henter dem. Filer uten
  filendelse kjennes igjen på innholdet. Høyst 500 filer og 300 MB per deling. Filer som ikke er hentet, kastes etter et
  døgn, ved utlogging og når en annen bruker logger inn. Et skjema på en annen nettside kan ikke sende filer hit.
- Kom delingen ikke fram (Flylogg er ikke åpnet på telefonen siden installasjonen), sier Logg tur fra.
- iPhone og iPad støtter ikke deling av filer til nettsider. Der lastes filene opp fra Filer.

### Uten nett
Uten dekning åpner Flylogg likevel, med egne turer slik de var sist de ble hentet (beslutning 0045). En stripe øverst
sier når det var, og at spor, kart, klubben og lagring trenger nett. Ingenting kan lagres før nettet er tilbake, og
«Prøv igjen» laster siden på nytt. Det gjelder bare den som sist var innlogget i nettleseren, og bare de siste 30
dagene. Logg ut sletter kopien. Service workeren lagrer selve siden og filene den laster, aldri API-et.

## Gamle logger fra regneark (CSV)

Under Logg tur › «Uten spor (manuell)» kan en hel logg fra et regneark, en papirlogg som er skrevet inn eller en eksport
fra en annen flylogg leses inn på én gang (`js/csvlog.js`). Hver rad blir en tur uten spor, eller en økt med flere starter.

- Kolonnene kjennes igjen på overskriften, på norsk og engelsk: dato, starttid, startsted, gren, vinge, starter, flytid
  (eller timer), landing, vind og notat. Bare dato må være med. Uten overskrift leses kolonnene i rekkefølgen i malen,
  som kan lastes ned. Skilletegnet (semikolon, komma, tab) og tegnsettet (UTF-8 eller Windows) finnes av seg selv.
- Datoer som 2021-05-17, 17.05.2021 og 17/5/21. Flytid som minutter (45), timer og minutter (1:25) eller «1t 25m».
  Starttid regnes i norsk tid, også natta da klokka stilles: et klokkeslett som ikke finnes (02:30 om våren), blir
  03:30 sommertid, og et som finnes to ganger (02:30 om høsten), blir det første (`Format.zonedTime` i `js/format.js`).
- Gjennomgangen viser antall turer, starter og flytid, rader med feil (med linjenummer og grunn), og lar deg koble
  startstedene i fila til kjente startsteder og vingene til utstyret ditt. Vinger som ikke finnes, opprettes som standard.
  Synlighet velges for hele importen.
- Rader med samme dato, startsted, flytid og antall starter som en tur uten spor i loggen, eller som en rad over, står som
  «Finnes fra før» og lagres ikke. Stedsnavnet fra fila lagres på turen (`csvSite`), og en tur på stedet raden er koblet
  til, teller også, så samme fil to ganger gir ingen doble turer, også når «Gammelbakken» er koblet til et annet sted.
  Endres koblingen, vurderes radene med navnet på nytt. En rad med én start og starttid
  innen en halvtime fra en tur med spor samme dag står som «Finnes fra før, med spor». Flytida fra raden lagres også
  (`csvMin`), så når en tur fra regnearket senere får et spor, er bare raden med samme flytid «Finnes fra før». En annen
  tur samme dag fra samme sted lagres. Har turen ingen `csvMin` (lagret før den fantes), må sporets flytid være omtrent
  den samme (innen 10 min eller en firedel). Ellers lagres raden med merknaden «annen flytid», så piloten kan ta den bort.
- Grenser: 5 MB og 5000 rader per fil. Notater kortes til 2000 tegn, navn til 100.

## Ny bruker

Oversikten viser en velkomst i stedet for nuller til første tur er lagret: last opp turene (med «Hvor finner jeg
filene?»), bli med i klubben, og velg hvem som ser nye turer. Inne i den samlede siden (app.hofstad.net/flylogg/) står
klubben og synligheten i «Kom i gang» på I dag (`steps` i kortene), så Oversikt viser bare opplastingen og en lenke dit.

## Bygg opp startsteder

Flysteder › «Bygg opp startsteder» finner startsteder du bruker som mangler i startstedsregisteret. Analysen lagrer
startpunkt, startretning (de første ~20 s) og landingspunkt per tur med spor. Starter som ikke ligger innen 400 m fra
et startsted i startstedsregisteret, grupperes innen 300 m. Hvert forslag får posisjon (median av startpunktene),
startretninger (minst hver femte start), høyde fra terrengmodellen, vanligste landing og høydeforskjell, og navn fra
det egne startstedet eller appen.

- «Last ned GeoJSON» gir de valgte forslagene med samme felter som startstedsregisteret, merket `reviewed: false` og
  `source: flylogg`, så de kan gjennomgås før de legges inn der.
- «Bruk posisjonen fra sporene» flytter egne startsteder (fra kilden, kartdataene o.l.) til der du starter.
- Turer uten spor og uten koordinater kan plasseres på kart (stedssøket, `geo.search`). Alle turene fra samme startsted
  hos kilden får det. Det samme skjer når du velger startsted på én slik tur under Rediger.
- Siden viser også turer som starter over 1,5 km fra flystedet de er koblet til.

- «Plasser på kart» for turer uten startsted har kartlag (topokart, flyfoto, terreng med relieff, verdenskartet),
  fullskjerm, og et felt for koordinater i desimalgrader eller grader, minutter og sekunder.
- Søket der leter først i flystedsdatabasen fra kilden (`/api/flsites?q=`), og et treff gir navn og posisjon.
  Finnes startstedet fra før (samme oppføring, eller et startsted innen 300 m), får turene det i stedet for et nytt. Slik
  slås en dobbeltoppføring hos kilden sammen med det riktige startstedet.

## Eksport

Innstillinger › «Eksporter turene»: bare `turer.csv` (semikolon, UTF-8 med BOM, åpnes rett i Excel), og en lenke til
«Last ned alt ditt» i Konto for hele arkivet med spor. Flylogg har ikke lenger sin egen ZIP, så det finnes én eksport av
det samme (29.12.2026). Koblinger til appen og kilden tas med som ID-er, aldri tokener.

«Last ned alt ditt» i Konto samler Flylogg med de andre delene i én ZIP (`src/eksport.js`, kontrakten `eksport` i
`contracts/produkt/v1.json`). `GET /api/produkt/v1/eksport` gir lista over filene: `flylogg.json` (egne turer med alle
felter, vinger, utstyr, egne startsteder, innstillinger, oppgaver og profil), `turer.csv` og ett `href` per spor
(`/api/produkt/v1/eksport/spor/<id>`, fila slik den ble lastet opp) og for profilbildet. Konto henter sporene ett og
ett, så Workeren aldri har alle i minnet. Bare egne turer er med, aldri andres eller turer som er delt med klubben, og
ingen tokener, økter eller e-post. Uten tilgang er lista tom.

## API og MCP

`src/publicapi.js`. Personlige tokener lages og trekkes tilbake i Konto › Innstillinger (`konto/`, tokenene), og Innstillinger
lenker dit ([beslutning 0037](decisions/0037-konto-avgjor-tilgangen.md)).

- De gamle tokenene fra Flylogg (`fll_…`) lages ikke lenger: `POST /api/tokens` svarer 410 og viser til Konto. De som
  finnes, står under Innstillinger og kan trekkes tilbake (`GET` og `DELETE /api/tokens`) til de går ut av seg selv.
  De virker bare for eieren, og et token uten utløp godtas ikke. De kan bare lese, og bare SHA-256 lagres. «Sist brukt»
  og antall kall i dag (`calls`, `calls_day`) oppdateres ved hvert kall.
- Tokener fra den felles kontoen (`hn_…`, lages under Konto) godtas også. Konto sjekker dem for Flylogg med `api` eller
  `mcp` (`ACCOUNT.checkToken`) og gir SHA-256 av adressen, så Flylogg finner brukeren (eieren er `OWNER_ID`, de andre i
  `user_emails`). De gir det samme som brukerens egne tokener. Ukjent bruker gir 401, og svarer ikke Konto, gis 503.
  Dagskvoten telles i `konto_token_calls` med tokenets id hos Konto.
- Grenser per token ([beslutning 0017](decisions/0017-grenser-for-api-et.md)): 120 kall i minuttet (bindingen `API_LIMIT`
  i `wrangler.jsonc`, telt per Cloudflare-sted, før databasen) og 5000 i døgnet (UTC, telt i `api_tokens`). Hvert kall i en
  MCP-batch teller som ett, og en batch har høyst 20 kall og 2 `get_track`. Over grensen kommer 429 med `Retry-After`
  (60 sekunder, eller til midnatt UTC for dagskvoten). Innstillinger viser grensene og bruken i dag per token. I tillegg
  grenser en regel i sonen hofstad.net per IP (se `infra/README.md`). Hele startstedsregisteret til klubben er
  rundt sju kall med `country=` og `limit=1000`.
- Unntaket er `GET /api/v1/health`, som er åpen og bare sier om de faste jobbene går (se Status over).
- `/api/v1` og `/api/mcp` godtar bare `Authorization: Bearer`, aldri økt-cookien, så CSRF-sjekken trengs ikke der og
  CORS er åpen (`*`). Tilgangen er den samme som i appen. Andres turer kommer uten notater, vinge-id og koblinger.
- REST: `GET /api/v1/me`, `/v1/flights` (`from`, `to`, `limit`, `offset`, `all=1`), `/v1/flights/{id}`,
  `/v1/flights/{id}/track`, `/v1/wings`, `/v1/takeoffs`, `/v1/stats?year=`, `/v1/sites` (startstedsregisteret fra
  kilden: `start=` ID-er, `q=` navn, `lat`/`lon`/`km`, eller `country=` med `limit`/`offset`). Registeret er
  offentlige data og felles for alle; antall turer fra klubbpilotene er aldri med. Med detaljene fra startstedssiden:
  `region`, `dropM` (skrevet inn for hånd), `directions`, `link`, `photos`, `record` og `fields` (de kjente feltene som tekst).
  `displayName` er vårt navn på starten (se Steder og stedsnavn), og `name` navnet hos kilden. Svaret har `source` og `note`, som sier at tekstene er skrevet av tredjepart. I MCP står merknaden først, som egen tekst.
- MCP: JSON-RPC over HTTP uten økter (`initialize`, `ping`, `tools/list`, `tools/call`; varsler gir 202).
  Verktøy: `list_flights`, `get_flight`, `get_stats`, `list_wings`, `search_sites`, `get_track`.
- Ikke ennå: OAuth (slik at en MCP-klient kan kobles til uten å lime inn token).

## Spør om turene

`src/ask.js`, `public/js/app/ask.js`, [beslutning 0042](decisions/0042-sporsmal-om-turene.md) og
[0046](decisions/0046-ruter-og-sporsmal-for-vip.md). Egen side `#/spor` («Spør om turene» i menyen under Fellesskap, og
en lenke fra Søk) for eieren og dem som har rettigheten `ask` i Konto (VIP og Admin som utgangspunkt). Piloten spør i
vanlig tekst, f.eks. «lengste tur med speedvinge» eller «alle turer fra A mot C via B».

- En språkmodell tolker spørsmålet og velger mellom faste, lesende oppslag (`find_place`, `find_flights`, `flight_stats`)
  med parametere, aldri SQL. Den avslutter med `answer` (tekst, hvilket oppslag som skal vises, og om kartet er ønsket).
  Høyst fem runder per spørsmål.
- Svaret er koden sitt: tabellen med turene, lenkene (`#/tur/…`), kartet og hva som er brukt (filtre og sortering)
  kommer fra oppslagene. Teksten fra modellen vises bare når alle tallene i den står i oppslagene (`checkText`), ellers
  står det «Fant N turer. Se tabellen.». Et tall med enhet (km, m, m/s, min, timer) må stå i et felt med samme enhet,
  så flytid ikke kan godtas som distanse. Tall med enhet i filtrene og merknadene («innen 1 km») godtas også. Teksten
  er merket som skrevet av KI.
- Sortering på sporets lengde bruker lengden (`trackKm`), og tabellen viser da «Spor km» ved siden av «XC km».
- «Lengste» er XC-distanse om ikke annet er sagt, og svaret sier hva som er brukt.
- Steder: egne steder, startstedene i registeret hos kilden, og fjell, topper og andre steder fra stedsnavnregisteret
  (`NAMES_URL`, bare navnet sendes), nærmest startstedet i spørsmålet eller pilotens mest brukte startsted først, og
  høyst 150 km unna. Adresser, bygninger og veier er ikke med.
  Står stedet som startsted i registeret, brukes det. Registeret gir bare treff der et ord i navnet begynner med søket. Startsteder for paramotor (PPG) er bare med når det spørres om det.
- Ruter: `via` er steder i rekkefølge, `toward` er målet. Ruta må ha vært innom via-stedene i den rekkefølgen, og med
  mål kommet nærmere enn 70 % av avstanden fra siste via-sted til målet. Turen har «nådd fram» når ruta var innen 1 km
  av målet, og tabellen viser ellers hvor mange km som var igjen, og om turen landet der. Egne spor leses (høyst 80 per
  spørsmål, innen 1 km). Ellers brukes linjen fra avgangen gjennom termikkene til landingen fra analysen som alt er
  lagret (egne turer og klubbsporene i `ext_track_stats`), med punkter hver 250 m og grensen 1,5 km. Svaret sier
  hvor mange som er sjekket langs linjen, og hvor mange uten spor eller analyse som ikke er med. Turer som ikke kan ha
  nådd via-stedene (lengste avstand fra start), hoppes over.
- Turene er de samme som piloten ellers ser: egne (standard), eller med «alle» også delte turer og klubbturene for
  eieren og dem med `clubflights` (alle klubbene og pilotene eieren har, uten skjulte). Med startsted leses bare
  klubbturene derfra (`json_each` først, så indeksen brukes), uten startsted bare de 20 000 nyeste, og svaret sier det.
  Modellen får dato, sted, landing, vinge, gren og tall, aldri notater eller navn på andre piloter (de heter P1, P2 …,
  og navnene settes inn av koden etterpå).
- Kartet i svaret (bare på det siste svaret) viser rutene til høyst 60 turer, grønne når de nådde fram, oransje ellers,
  og stedene fra spørsmålet (start hvit, via gul, mål rød). Trykk på en rute åpner turen. «Vis egne spor på Kart» åpner
  Kart med bare egne turer fra svaret (`#/kart?t=<id>,…`, høyst 60).
- Oppfølging: nettleseren sender de tre siste spørsmålene og svarene med (`prev`), og de står som sammenheng i samme
  melding til modellen. Samtalen holdes bare på siden, og «Ny samtale» tømmer den.
- Oppsett i `app_kv` `ask` (valgfritt, JSON): `models` (første brukes, standard `claude-haiku-5-5`, så
  `claude-sonnet-5-6`), `effort` (standard `low`), `max_month` (tak for alle i måneden, standard 1000), `max_user` (tak
  per person i måneden, standard 60, ikke for eieren), `audience` (`off`, `owner`, `right` standard, `all`) og
  `nok_per_usd` (for anslaget, standard 11). Nøkkelen er hemmeligheten `ASK_KEY`. Uten den er siden borte.
- Forbruket per måned i `ask_usage` (spørsmål reservert, ferdige, feilet, tokens og USD), `GET /api/ask/usage`, og antall
  spørsmål per person og måned i `ask_user` (intern id og et tall). Under hvert svar står modellen, tokens og et
  anslag i øre. Selve spørsmålene lagres og logges ikke.
- Startsteder fra stedslista i appen som ikke står blant pilotens egne steder, finnes med navnet fra turene. Posisjonen
  anslås fra avgangen på turene med spor, så turene uten spor derfra også telles når det spørres om et sted i registeret.
- Et sted i registeret gir det nærmeste egne startstedet (og egne steder innen 0,5 km av det), ikke nabofjellet 1,3 km
  unna. Startsteder for paramotor i nærheten tas bare med når det spørres om et slikt sted. Skrivefeil med enkel i stedet
  for dobbel bokstav («solifjellet») finner stedet.
- Verdier som må være feil i dataene (over 650 km XC, 20 m/s stig, 9000 moh og lignende) holdes utenfor sorteringen, og
  oppslaget sier hvor mange. Summene har også total: antall grupper og summen over alle.
- Summene kan også deles per pilot («hvem har flest turer»). Modellen ser bare meg, P1, P2 …, og siden viser navnene.
- Summene har også snitt flytid per tur (`avg_min`) og antall turer uten spor (`without_track`), så modellen ikke regner
  selv. Når bare de 20 000 nyeste klubbturene er med, sier merknaden at tallet er for lavt («minst»).
- Plassholdere i teksten fra modellen (`{P}`, en P-kode som ikke finnes) stopper teksten. Blir teksten stoppet uten at
  noe er slått opp (spørsmål om annet enn turene), står det at siden bare svarer om turene.
- Prøve uten siden: legg `{ "questions": [tekst | { "id", "q", "prev" }], "models": [...] }` i `app_kv` `ask_trial`.
  Jobben `ask` (hvert femte minutt, bare med nøkkelen) stiller hvert spørsmål med hver modell, som eieren, så mange som
  rekker på 70 s, og legger resten tilbake til neste kjøring. Svarene legges til i `ask_trial_result` (høyst 400).
  Prøvene telles på egen rad i `ask_usage` (`prove-ÅÅÅÅ-MM`), ikke i taket til brukerne, og stopper når de har kostet
  `trial_usd` i oppsettet (standard 10 dollar) den måneden.

## Flystedsdatabase fra kilden

Bokmerket for kilden kan også hente alle startstedene i de landene du har fløyet i (og Norge), eller i alle land.
Velg under Innstillinger › bokmerket. For hvert land hentes KML-eksporten bak «view all starts in google earth»
(én forespørsel per land): navn, koordinater, høyde og beskrivelse.
Ett land om gangen. Deretter leser bokmerket startstedssiden for alle startstedene i databasen som ennå ikke har
detaljer, to om gangen: region, høydeforskjell (slik den er skrevet inn), startretninger, lenke
til mer info, foto og rekord, og alle feltene som tekst (`fl_sites.details`). Startretningene leses fra vindrosebildet på siden (bitmaske, N = 128 … NW = 1). Brødsmulestien med
navnet til den innloggede og navnet på den som endret startstedet sist, lagres ikke. Detaljene tolkes på nytt ved lesing, så
eldre rader rettes uten ny henting. Detaljene lagres i bunker på 50, så en avbrutt henting fortsetter der den slapp neste gang.

- Startstedets ID hos kilden står i den siste lenken i beskrivelsen. Beskrivelsen kan også lenke til andre
  startsteder.
- Navn og beskrivelser er kodet to ganger (UTF-8 lest som Latin-1). Bokmerket retter det.
- Startstedene lagres i tabellen `fl_sites`, felles for alle brukere, fordi de er offentlige hos kilden
  (`src/flsites.js`). De er med i det åpne API-et (`/v1/sites`) og i MCP (`search_sites`), merket som tekst fra tredjepart.
- Bare eieren skriver i registeret ([beslutning 0013](decisions/0013-startstedsregisteret-skrives-av-eieren.md)). Henter en
  annen bruker startsteder, detaljer eller posisjoner fra sporene som mangler, lagres de som forslag i `fl_suggestions`
  (svaret har `suggested`), høyst 20 000 ventende per bruker. Eieren ser dem under Innstillinger › kilden og godtar
  eller avviser alt fra én bruker (`GET/POST /api/flsites/suggestions`, `action` = `accept` eller `reject`, med `all` og
  `by`, eller `items`). Et godtatt forslag endrer ikke det som står der fra før. `fl_sites.updated_by` er hvem raden kom fra.
- Detaljene har en hviteliste: bare de kjente feltene på startstedssiden, bilder bare fra kilden med `start_id`, og lenker
  bare som vanlige http(s)-adresser uten brukernavn eller port. Den gjelder også rader lagret før, siden detaljene tolkes ved lesing.
- Brukes til navneforslag og lenke i «Bygg opp startsteder» (innen 400 m). Startstedsregisteret og egne startsteder går
  foran.
- «Alle» på Flysteder viser hele registeret (`GET /api/flsites?all=1`, bare navn, posisjon og høyde), unntatt
  startsteder innen 400 m av et flysted fra startstedsregisteret eller et eget startsted. Lista hentes én gang mens appen er
  åpen. Tabellen viser høyst 400 rader (søk eller velg land for resten), kartet viser alle.
- Bokmerket laster koden fra flyloggen hver gang, så endringer gjelder med en gang (se kilden over).
- Mens flyloggen sammenligner turlista, sender den `flylogg-busy` hvert 5. sekund, og bokmerket (v4) venter så lenge.
  Stopper flyloggen med en feil, sendes feilen til bokmerket (`flylogg-error`) og vises i begge vinduene.
- For 90 av 109 land er KML-eksporten tom, uansett «last days». Da søker bokmerket i startstedene med bokstavene
  a, e, i, o, u og y (`form=find_start`), som gir alle startstedene i landet, og henter siden til hvert startsted for å
  få koordinatene (to om gangen).
- Land som allerede finnes i databasen, hoppes over (`skipCountries`).
- Én rad per startsted hos kilden (nøkkelen er `s` + startstedets ID), uansett hvor mange piloter og turer som
  bruker det. Turene peker på startstedet med `startId` og `countryId`.
- Startstedene klubbturene bruker, men som mangler i databasen (`GET /api/ext/missing-sites`), slår bokmerket (v3)
  opp én og én før klubbenes spor, to om gangen. Svaret lagres med `PUT /api/ext/sites/:id`: med koordinater i
  `fl_sites`, uten koordinater i `fl_nocoord`. Ingen av dem spørres etter igjen.
- Startsteder uten koordinater får posisjon fra første punkt i de lagrede sporene derfra: medianen, uten spor som
  starter mer enn 1,5 km unna (spor startet i lufta). Første punkt lagres i turen (`data.p0`) når sporet lagres.
  Eldre spor leses fra R2 av `POST /api/ext/sites/estimate`, høyst 150 per kall. Det kalles etter hver kjøring av
  bokmerket og fra knappen «Regn ut fra sporene», og den faste jobben «sites» gjør det samme for eieren hver sjette
  time. Startstedene tas 200 om gangen, så hver spørring er kort. Anslaget står i `fl_nocoord` (`lat`, `lon`, `n` spor), og «I lufta
  samtidig» bruker det når flystedsdatabasen mangler posisjon.
- Startsteder uten koordinater vises under Klubbpiloter › Avvik, med antall turer, piloter, spor og posisjonen fra
  sporene. Varselet gjelder bare de som heller ikke har spor. Får startstedet koordinater hos kilden, går de foran.

## Steder og stedsnavn

Ett startsted per fjell, med startene under ([beslutning 0036](decisions/0036-ett-sted-per-fjell.md), `src/places.js`,
`public/js/places.js`).

- Et sted har ett navn, stedsnavnet, uten kommune, klubb, kategori, retning eller høyde. Klubb og alias er egne felt.
  Startene under stedet er startstedene hos kilden (start-ID), hver med merkelapp (for eksempel «Øst» eller «Nedre») og
  kategori. Turene peker fortsatt på start-ID-en, så import, statistikk og gamle lenker virker som før.
- Eieren går gjennom forslagene under Flysteder › Stedsnavn (`#/stedsnavn`). Forslagene er stedene i registeret, og
  startstedene i Norge med minst 20 klubbturer, gruppert med startstedene rundt som har samme kjerneord i navnet innen
  3 km. Navnet er renset med faste regler og kan rettes før stedet godkjennes. Starter merket som duplikat er ikke
  krysset av. En start hører bare til ett sted.
- Stedssiden viser kommunen dempet ved navnet, og kortet «Hos kilden» med navnet, ID-en og lenken for hver start.
  En start-ID som hører til et sted i registeret, sendes til stedet. Andre steder vises på siden for den første
  starten, med turene fra alle startene.
- Eieren ser «Turer per retning» under Statistikk: retningen fra vindrosen når starten har høyst tre retninger, ellers
  fra kursen like etter avgang i de analyserte sporene. Den mest brukte er merket, og turene uten retning telles for seg.
- Land, landsdel, fylke, kommune og sted kommer fra værtjenesten (`WX.placeOf`, jobben «places», 20 steder per time),
  og slås opp på nytt når stedet flyttes. Søket finner stedene på navn, alias og navnet hos kilden.
- Alle startene hos kilden får vårt navn uten godkjenning der regelen er sikker (`src/startnames.js`, jobben
  «startnames»): det som tas bort, er kjent som område (kommune, sted, fylke eller region fra posisjonen, land, eller et
  område som står først i minst tre navn med starter mer enn 6 km fra hverandre), retning, kategori, høyde, klubb eller
  merke. Ellers tas bare land sist, høyde og anførselstegn bort, og navnet kan godkjennes i «Stedsnavn». Godkjente steder
  går foran. Navnet brukes i lister, kort, «I dag», søket og det Været får over bindingen, og navnet hos kilden står på
  stedssiden («Hos kilden: …») og kan fortsatt søkes på. Stedsnivåene slås opp for startene i Norden, 150 i timen,
  Norge først. Utenfor Norden, og når oppslaget ikke svarer to ganger med et døgn imellom, brukes regionen hos kilden. `GET /api/places/names` gir navnene for nettleseren (mellomlagres 6 timer).
- API: `GET /api/places` (`?start=` eller `?id=`) for innloggede, `GET /api/places/suggestions`, `POST /api/places`,
  `POST /api/places/delete` og `GET /api/places/directions?id=` bare for eieren. Tabellene `places` og `place_starts`
  ligger i hoveddatabasen og er med i sikkerhetskopien.

## Klubbpiloter fra kilden

Bokmerket kan også hente alle de offentlige turene til pilotene i klubbene du velger hos kilden, for piloter
som ikke har konto i flyloggen. Velg klubbene under Innstillinger › bokmerket. Formålet er statistikk (hvor og når
på året det flys), og navn på pilotene når du sammenligner turer du selv var med på.

- Lista over klubbene hentes hver gang bokmerket kjøres, for landene som er krysset av over tabellen (Norge som
  standard, `flClubCountries` i innstillingene, ett oppslag per land). Klubber i flere land står i samme tabell med
  landet, og kan snevres inn på land. Et land i lista gir ingen henting av turer før du velger klubber der. Lista lagres
  i `ext_clubs`: navn, antall piloter, om
  klubben skal hentes (`harvest`) og når den sist ble hentet. Valget lagres med en gang du krysser av, og tabellen har
  «Velg alle» og «Fjern alle» (for klubbene som vises etter søket, `PUT /api/ext/sync/clubs`)
  og søk. Første gang er lista tom til bokmerket har kjørt én gang.
- Klubbene knyttes til klubbregisteret ut fra navnet (`regMatch` i `src/club.js`): samme navn, ellers samme første ord (stedet)
  når det bare er én slik klubb i hver liste. Kortnavnet kommer fra klubbregisteret, ellers lages det av navnet.
- En pilot kan høre til flere klubber, også i flere land. Hver klubb piloten er sett i (medlemslista eller klubbens
  turliste), lagres i `ext_pilot_clubs`, for kontoen hos kilden, så sammenslåing ikke må flytte noe. Klubben piloten
  ble hentet fra først, står også på piloten (`fl_club`) og byttes ikke når piloten dukker opp i en annen klubb.
  Piloten vises i hver klubb, men telles én gang når alle klubbene vises. Pilotlista viser alle klubbene. Piloter som
  bare er sett på et startsted, blir ikke medlem av klubben derfra. Klubbene fra før kom med i migreringen
  `2026-12-26-piloter-i-flere-klubber`, de andre klubbene til en pilot kommer med neste kjøring av bokmerket.
- Pilotene som var hentet før det gikk an å velge flere klubber, ble knyttet til den klubben som var valgt da (én gang,
  mens `ext_clubs` var tom).
- To klubber hentes om gangen, og to piloter om gangen i hver klubb. En pilot som er med i flere klubber, hentes én gang.
  Feiler en klubb eller en pilot, fortsetter bokmerket med de andre. Et bokmerke fra før det kunne hente flere klubber,
  henter ingen klubber, og siden ber deg legge det inn på nytt.
- Første kjøring med mange klubber tar lang tid: hele historikken til hver pilot, og alle sporene. Lukkes vinduet,
  fortsetter neste kjøring der den slapp.
- Første gang: klubbens piloter, og hele turlista til hver pilot.
- Senere: bare piloter som ikke er hentet før (`full_at`), får hele historikken. Nye turer for de andre kommer fra
  klubbens turliste for i år. Fjorårets turliste hentes hver gang i januar–mars, når turer fra i fjor fortsatt logges,
  ellers når den er eldre enn en uke (`prev_run` i `ext_clubs`). Bokmerket sier fra med `prevYear` når den er hentet.
- Eldre år av klubbenes turlister hentes på nytt én gang, 15 år per klubb per kjøring, nyeste først og tilbake til 1980.
  Før desember 2026 ble startsteder som bare er tekst hos kilden (vanlig i utlandet), hoppet over, og mange turer
  manglet startsted. Årene som er hentet, lagres i `years_done` i `ext_clubs` så snart klubben er ferdig, så en kjøring
  som stopper, ikke henter dem igjen. Etter tre–fire kjøringer er alle årene hentet.
- Turer og piloter som ikke er endret, skrives ikke på nytt (`WHERE` i `ON CONFLICT … DO UPDATE`), og første punkt i
  sporet (`data.p0`) beholdes når en tur endres. Hver side svarer med antall nye eller endrede turer, og det er tallet
  bokmerket og siden viser.
- Bokmerket henter sidene i nettleseren og sender dem til flyloggen. Serveren tolker dem (`src/extsync.js`, uten
  DOMParser) og lagrer turene. Svaret (antall rader) avgjør om neste side skal hentes.
- Rådataene fra kilden: radene som tolkes, lagres komprimert i R2, én fil per side som skrives over ved neste henting
  (`raw/<eier>/pilot/<pilot>/<offset>`, `raw/<eier>/list/<klubb>/<år>/<offset>`, `raw/<eier>/start/<startsted>/<år>/<offset>`).
  Da kan tolkingen rettes og kjøres på nytt uten ny henting: `parsePilotPage` og `parseClubList` leser filene som de
  leser sidene. Bare cellene som tolkes tas med: ikke kommentarene, ikke sidetoppen med navnet til den som er logget inn
  hos kilden, ikke dine egne turer og ikke sperrede piloter (heller ikke deres egen turliste). På startstedssiden bare
  dagene som lagres. Slettes en pilot, settes piloten først i kø, så slettes pilotens egne sider, og den faste jobben
  «raw» fjerner piloten fra klubb- og startstedssidene (høyst 300 kall mot R2 per kjøring). Køen er tabellene
  `raw_scrub` (eier og pilot) og `raw_scrub_pos` (framdrift og en teller), så en sletting mens jobben går, ikke blir
  borte. Slettes en bruker, slettes rådataene (`raw/<bruker>/`) og klubbsporene (`x/<bruker>/`) også. Filene er med i
  sikkerhetskopien.
- Per tur lagres: pilot (navn og kilde-ID), dato, klokkeslett, startsted (navn og ID), land, vinge, klasse,
  ikonet for klassen (T er PG tandem, P er paramotor med og uten tandem, stive hangglidere er HG2, ukjente blir «Annet»), om turen har bilde, starter, varighet, distanse, åpen distanse og om turen har spor. Kommentarene lagres ikke.
  Dine egne turer hoppes over (kilde-ID-en din kommer fra bokmerket). Noen gamle turer har dato `0000-00-00` eller
  `2000-00-00` og vises som «ukjent dato» eller bare året.
- Bilder ([beslutning 0049](decisions/0049-bilder-pa-klubbturene.md), `src/extphotos.js`): turer der piloten har lagt et
  bilde hos kilden, har bildeikonet i turlistene der, og får `photo: true` og en rad i `ext_photos` (0 = ikke hentet,
  1 = lagret, -1 = ikke noe bilde likevel). Turlistene i Flylogg viser et lite bildeikon uten tekst (`photoIcon` i
  `js/app/common.js`). Etter sporene henter bokmerket bildene som mangler, to om gangen og høyst 400 per kjøring,
  nyeste først (`GET /api/ext/missing-photos`). Siden tegner hvert bilde på nytt i to størrelser, høyst 1600 og 480 px
  (`js/app/photos.js`), og sender dem til `PUT /api/ext/photos/<tur>` og `…/<tur>.s`, der de vaskes for metadata og
  lagres i R2 (`xp/<eier>/<tur>` og `.s`). Tursiden viser det lille bildet, som åpnes stort i den felles bildevisningen,
  med navnet på piloten og lenke til turen hos kilden. Bildene har samme tilgang som sporet, og slettes med piloten og
  brukeren. Turer som ble hentet før bildene kom med, merkes av den faste jobben «photos» fra rådataene (250 sider per
  kjøring, framdrift i `app_kv` «photos:raw»). Filene er med i sikkerhetskopien.
- Bilder på startstedene (samme beslutning, `src/flphotos.js`): detaljene fra startstedssiden hos kilden har adressen
  til ett bilde per sted (`fl_sites.details.photos`, med `start_id` og et tidsstempel). Etter bildene på turene henter
  bokmerket stedsbildene som mangler eller er byttet (`GET /api/flsites/missing-photos`, bare eieren, høyst 400 per
  kjøring), og siden lagrer to størrelser med `PUT /api/flsites/photos/<start>` og `…/<start>.s` (R2 `sp/`, tabellen
  `fl_photos` med adressen bildet kom fra). Stedssiden viser dem under Bilder etter registerets bilder, også når
  registeret ikke har tekst om stedet, med «Fra brukerne hos …» (`GET /api/flsites/photos?ids=`). Alle innloggede ser
  dem, som beskrivelsen av stedet.
- Sporene hentes som KML for turer som har spor og ikke er lagret fra før, tre om gangen. Bokmerket ligger høyst 12 spor
  foran det flyloggen har lagret, og kvitteringen for hvert lagret spor vekker det med en gang. Klubbpilotene kommer
  først og piloter utenfor klubbene etterpå, nyeste først i hver gruppe, høyst 20 000 spor per kjøring (`GET /api/ext/missing-tracks`). Resten hentes ved neste kjøring. Har kilden
  likevel ikke noe spor, merkes turen (`track_saved = -1`) og hentes ikke igjen.
- Alt er knyttet til en pilot: `ext_pilots` (id `fl-<user_id>`, navn, klubb, `fl_club`, skjult, `full_at`, `linked_user`) →
  `ext_flights` (id `fl-<trip_id>`, `pilot_id`, data som JSON, og kolonnene `start_id`, `country_id`, `takeoff`, `cls`,
  `sec`, `km` og `starts` som regnes ut fra data, beslutning 0020) → spor i R2 under `x/<eier>/<trip_id>`, komprimert med gzip og merket `enc: gzip` (`src/r2text.js`). Eldre spor uten
  merket leses som før, og den faste jobben «gzip» gjør dem om, høyst 200 i timen. Kilde-ID-en din
  og tidspunktet for siste kjøring ligger i `ext_sync`, klubbene i `ext_clubs`. `linked_user` er satt av til den dagen
  piloten lager konto, slik at turene kan flyttes over.
- Sporene analyseres i nettleseren med den samme koden som egne turer (`public/js/extstats.js`, beslutning 0014):
  avgang med retning, landing, flytid, høyder, stig og synk, termikk med posisjon, XC-poeng og vind. Bare tallene
  lagres, i `ext_track_stats` med versjon (`GET /api/ext/track-stats/todo?v=`, `GET /api/ext/track-stats/count?v=`,
  `PUT /api/ext/track-stats`, høyst 100 om gangen). Analysen går av seg selv på serveren, i den faste jobben «trackstats»
  hvert minutt (`src/trackstats.js`, beslutning 0027): først sporene fra Kråbøl, Sollifjellet og Bjerkvik, så fra den nyeste
  datoen og bakover, med samme kode og versjon som i nettleseren. Den går også i nettleseren når bokmerket er ferdig, og kan
  startes under Innstillinger › kilden. Klubb viser framdriften så lenge noen spor mangler. Når analysen endres, økes versjonen og alle sporene regnes om. Et nytt spor
  sletter den gamle analysen, og en eldre versjon skriver aldri over en nyere.
- Analysene brukes til: flytid der kilden mangler den (`SEC_SQL` i `src/quality.js`, i summene, turlistene og
  flystedene, og `durationFrom: 'spor'` i `GET /api/ext/flights`), kvalitetsflagg når kilden og sporet er uenige, avgangen
  som posisjon for været og for startsteder uten koordinater (`/api/ext/sites/estimate`, før første punkt i sporet), og
  rekordene per startsted (`/api/ext/track-stats/records`, se Flysteder), og
  startretning, vind, flytid og termikk per startsted (`GET /api/ext/track-stats/site?start=<id,…>&ar=<år>`, høyst 20 startsteder
  og de siste 2000 sporene, `ar` valgfritt, uten skjulte piloter og kopier). Flystedsiden viser kortet «Fra klubbsporene»
  (`js/extsite.js`) på fanen Statistikk for startstedene hos kilden som er koblet til flystedet: tallene på én linje,
  rosene for startretning og vind side om side, og termikkstedene i en smal tabell ved siden av et eget kart med de
  samme numrene. På Info står startretningsrosen også under «Start og landing» («Slik starter pilotene»), ved siden av
  retningene i registeret. En ny
  analyse gjør at summene til piloten regnes ut på nytt.
- Skjemaet lages av funksjonene i `SCHEMAS` (`src/worker.js`) og `extSchema`, som kjøres på nytt når koden endres. Steg som
  skal kjøres én gang, eller er tunge (indekser på alle klubbturene), er versjonerte migreringer i `src/migrate.js`,
  notert i tabellen `migrations` i hver database. Den faste jobben «migrate» kjører de tunge, innen et minutt etter
  publiseringen (beslutning 0020).
- Klubbdataene (`ext_*`) ligger i en egen database, `EXT_DB` (beslutning 0014, `src/extdb.js`). Den faste jobben «move»
  flytter dem dit én gang: tilstanden står i `app_kv` «ext:db» (ingen, `moving`, `ext` eller `failed`). Under flyttingen
  leses alt fra `DB`, og alt som endrer klubbdata, svarer 503 med en forklaring. Når antallet rader stemmer i alle
  tabellene, går alt til `EXT_DB`. Startstedsregisteret, brukerne og tilgangene blir i `DB`, så oppslag som trenger
  begge, gjøres i to steg. Lokalt og i testene kjører ikke jobben, og klubbdataene blir i `DB`. Angre før de gamle
  tabellene er slettet: slett «ext:db» i `app_kv`, og tøm tabellene i `EXT_DB` før et nytt forsøk.
- Bare den som hentet dataene, ser dem (`owner`). Rutene under `/api/ext/` krever innlogget økt, aldri API-token, og er
  ikke med i det åpne API-et eller MCP. Svarene caches ikke (`no-store`), unntatt sporene, som bare nettleseren kan
  holde på i en time (`private, max-age=3600`).
- Siden Klubb › Klubbpiloter viser pilotene (klubb, turer, spor, timer, første og siste tur), hver pilots turer, og
  startstedene måned for måned. Pilotlista har tall per pilot for et valgt år og en valgt klasse: turer, flydager,
  timer, samlet distanse, lengste tur, lengste distanse, startsteder og spor (`GET /api/ext/pilots?stats=1&year=&cls=`,
  som også gir årene med turer). Med et år eller en klasse vises bare piloter med turer i utvalget. Lista sorteres med
  knappene i overskriftene, og år, klasse og sortering huskes (`clubStats` i `prefs`). Den viser én klubb om gangen: valget øverst (`?klubb=` i adressen) huskes, og første
  gang vises klubben din, ut fra klubbregisteret. Klubb-siden kan vise klubbpilotene i stedet for de delte turene (se under).
  Kortnavnet til klubben står også ved navnet i «I lufta samtidig», i dagsvisningen og på turer fra kilden. En pilot kan skjules (ikke med i statistikk og sammenligning) eller slettes med alle
  turer og spor. En slettet pilot står igjen bare som ID i `ext_blocked`, slik at senere hentinger hopper over piloten.
- Hver pilot har en oversikt som forsiden (`#/klubbpiloter/<id>`, med år `#/klubbpiloter/<id>/<år>` og klasse
  `?klasse=SPG`): klubbene piloten er medlem av, med lenke til klubbsiden (`#/klubb?klubb=<id>` velger klubben), nøkkeltall, rekorder (lengste tur, lengste distanse, første og siste tur), flytimer per år eller per
  måned, startsteder, tall per år, vinger, klasser og land, og turene. Startsteder, tall per år, vinger og turer
  sorteres med knappene i overskriftene (klikk igjen for å snu). Lange lister viser de første 10 startstedene og 8
  vingene, med en knapp for resten, og summen for alle år står alltid nederst. Piloter utenfor
  klubbene (`scope = 'start'`) får også en side, men uten sammenslåing og ny henting. Lenken fra pilotlista tar med året
  og klassen som er valgt der.
- Under Klubb › Piloter kan eieren søke blant klubbpilotene og åpne en pilot direkte. Lista hentes først når du
  skriver.
- Har samme person flere kilde-kontoer, slås de sammen fra pilotens side («Samme person som»). Turene flyttes, og
  den andre kontoen får `merged_into`, slik at senere hentinger havner på samme pilot. «Skill ut» opphever det, og
  turene flyttes tilbake ved neste kjøring av bokmerket. Sletter du piloten, slettes og sperres begge kontoene.
- Noen turer mangler dato hos kilden (`0000-00-00`, eller bare året som `2006-00-00`). De fleste er samleføringer
  for et helt år uten spor. Har turen spor, hentes dato og klokkeslett (norsk tid) fra sporet når det lagres, så turen
  kommer med på kartet og i «I lufta samtidig». Året må stemme hvis kilden har det. Datoen fra kilden tas vare
  på (`flDate`), og turen merkes med `*` i pilotens turliste.
- Samme tur kan være registrert flere ganger hos kilden. Er pilot, dato, klokkeslett, varighet, distanse og startsted like,
  og begge har spor, får kopien `copy_of` og er ikke med i lister, tall, dagsvisning eller «I lufta samtidig». Turen med
  lagret spor beholdes, ellers den eldste. Ingenting slettes, og kopiene står under Klubbpiloter › Avvik. Like turer uten
  spor kan være flere korte turer ført for hånd, og telles alle.
- En tur kan også være lastet opp på nytt hos kilden med litt andre tall (distansen regnet ut på nytt, et annet
  klokkeslett eller vingenavn). Har to turer til samme pilot samme dag nøyaktig samme analyse av sporet (flytid på
  sekundet, avgang og landing med posisjon og høyde), er den ene en kopi på samme måte. Merkingen følger analysen: endres
  den, regnes det ut på nytt. Samme tur fra to instrumenter (ulike punkter) merkes ikke.
- Samme flytur kan også ligge både i loggen (en venns fil, importert for hånd) og hos kilden, ofte under ulike navn
  («Ola Nordmann» og «Ola D. Nordmann»). I «I lufta samtidig», i dagsvisningen og i debriefen vises den bare én gang:
  to spor er samme tur når de overlapper minst halve den korteste turen og ligger innen 100 m av hverandre i minst
  90 % av tiden (`Peers.sameTrack` i `public/js/peers.js`). Turen i loggen beholdes, og hovedturen vises aldri som en
  annen pilot på sin egen side. Ingenting endres i databasen.
- Klubbpiloter › Avvik viser det som mangler eller er usikkert: spor som ikke er lagret ennå, spor som
  kilden leverte tomme (kan settes til nytt forsøk), turer uten fullstendig dato, datoer hentet fra sporet, ukjent
  klasse, piloter uten hele turlista og piloter uten turer. Neste kjøring av bokmerket henter det som mangler. På hver
  pilots side kan hele turlista settes til å hentes på nytt. Får et ikon en annen klasse i `src/extsync.js`,
  rettes turene som allerede er lagret, ut fra ikonet som er tatt vare på, ved neste planlagte kjøring.
- Kvalitetsflagg per klubbtur (`src/quality.js`): kolonnen `quality` på `ext_flights` er en VIRTUAL generert kolonne
  med én bit per merke (har spor, spor lagret, kilden hadde ikke spor, dato fra sporet, ukjent dato, uten klokkeslett,
  kopi, ukjent klasse, uten startsted, uten flytid). Den regnes ut fra turen hver gang, så den følger med når turen
  endres. `GET /api/ext/flights` gir `quality` og `flags`. Antallet turer med hvert merke telles per pilot sammen med
  summene (`sums.q` og `sums.qn`, også kopiene), og Avvik viser tabellen «Datakvalitet» for alle turene. Piloter med
  summer fra før telles av den faste jobben «sums», høyst 2000 per kjøring. Nye merker legges sist, så bitene står fast.
  Tre merker sammenligner med analysen av sporet og kan derfor ikke være i kolonnen (`TRACK_FLAGS`, talt i `sums.qt`):
  flytid hentet fra sporet, flytiden i sporet er mer enn 10 minutter og en firedel annerledes enn hos kilden (bare turer
  med én start), og sporet kunne ikke leses.
- En klubbpilots tur åpnes i samme turvisning som dine egne (`#/tur/x-<trip_id>`): 3D, kart, grafer, debrief og «I lufta
  samtidig» med dine og andre klubbpiloters turer samme dag. Datoen i pilotens turliste og på avvikssiden lenker dit.
  Turen kan ikke endres, og høydekilden kan ikke byttes.
- Turer og Nylige turer har kolonnen «Samtidig»: antall andre piloter i lufta samtidig. Navnene vises når du holder
  musa over tallet. Tallet regnes ut fra starttid og flytid (uten å laste sporene), og bare piloter som startet innen
  25 km teller, eller fra samme startsted hos kilden når posisjonen mangler. Skjulte klubbpiloter teller ikke. En
  delt tur hoppes over når en klubbpilot med samme fornavn er i lufta samtidig, så samme person ikke telles to ganger.
  Appen sender dagen og stedet for hver tur (`POST /api/ext/times`), og serveren svarer bare med klubbturene i nærheten
  de dagene, i kompakt form.
- Turtabellen sorteres ved å klikke på overskriftene (klikk igjen for å snu). Valget huskes. «Bare med andre i lufta»
  viser bare turene der noen andre var i lufta, og søket finner også navnene på dem.
- På dine egne turer vises klubbpiloter med lagret spor samme dag i «I lufta samtidig», i 3D, på kartet og i grafen,
  med navn.
- Samme tur logget to ganger av samme pilot (avgang og landing innen ett minutt) vises én gang.
- Høyst 8 piloter slås på automatisk (fra samme startsted, de som var nær deg lengst først). Resten står i lista og
  kan slås på, så 3D og kartet holder seg raske på dager med mange piloter.
- Turen vises før de andre sporene er analysert («Ser etter piloter i lufta samtidig …»). Når de er klare, tegnes
  siden på nytt med dem, men ikke mens avspillingen går. Svaret huskes i side-økten for de siste 20 turene.
- Bare klubbturer som kan ha vært i lufta samtidig med din, hentes: klokkeslett og flytid fra kilden, med 30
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
- «Sist aktiv» under Innstillinger › Brukere er kolonnen `users.last_seen`: ett tidspunkt som skrives over når
  brukeren gjør en forespørsel til API-et, høyst én gang i timen. Det er ingen logg over innlogginger.
- Status (`#/status`, bare for eieren, lenket fra Status › Avansert, som samler driften for alle delene; siden lenker tilbake øverst): `metrics_daily` har én måling per dag av størrelsen på databasen og sporlageret,
  turer, spor, piloter og brukere, tatt av cron (`src/status.js`). `metrics_api` har antall kall, feil og svartider per dag
  og del av API-et i 90 dager, uten bruker, IP eller adresse. Svartidene skrives noen sekunder etter kallet, så de siste
  kan mangle når Workeren stoppes.
- Grafen «Utvikling» viser én måling om gangen (størrelse, klubbturer, spor, kall, feil, trege kall eller svartid) for 14,
  30 eller 90 dager. Valget ligger i `prefs.statusChart`. «Vis tallene» gir de samme tallene som tabell.
- Mål for tjenesten (`slo` i `src/status.js`), siste 28 dager: 99,5 % av kallene uten feil på serveren, og 99 % på under 2
  sekunder. Siden og hentingen av klubbdata måles hver for seg, fordi hentingen er nesten alle kallene og ville skjult feil
  på sidene. Feilbudsjettet er hvor mye som kan gå galt før målet er brutt
  ([beslutning 0016](decisions/0016-malinger-og-logger.md)).
- Feil i Workeren logges som JSON med feltnavn fra OpenTelemetry (`src/log.js`), med delen av API-et, aldri adressen.
- Appen sender en ny, tilfeldig W3C `traceparent` på hvert kall (`public/js/store.js`). Ved 500 og 503 logger Workeren
  `trace_id` (`src/trace.js`) og svarer med `code`, som appen viser som «feilkode» i feilmeldingen. Koden slås opp under
  Avansert på statussiden. ID-en følger handlingen, ikke personen, og lagres ikke.
- Faste jobber på samme side: når summer, klasser, konkurranser, måling, rydding og sikkerhetskopi sist gikk (`runJob` i
  `src/status.js`, siste utfall i `app_kv` under `job:<id>`). Feilet eller forsinket jobb varsles øverst på siden.
  Hver jobb har en frist (4 minutter, sikkerhetskopien 12 og flyttingen 10). En jobb over fristen noteres som feilet, og
  de neste jobbene kjøres. En lås i `app_kv` (`lock:<id>`) hindrer at samme jobb går to ganger samtidig. En jobb som
  ikke kjørte fordi den allerede går eller venter (`SKIP`), noteres ikke, så en feil står til neste ekte forsøk.
- Driftsvarsel: [driftsvarsel.yml](../.github/workflows/driftsvarsel.yml) sjekker hver tredje time forsiden, at
  `/api/v1/me` uten token gir 401, og den åpne helsesjekken `GET /api/v1/health`, som bare gir tilstanden til hver jobb
  (`ok`, `failed`, `late`, `never`) og om det er uvanlig mange feil (`burning`: minst 2 % og minst 10 av kallene i dag og
  i går, og en feil de siste seks timene), uten tider, feilmeldinger eller tall. Feiler noe, åpnes én issue, og GitHub
  varsler eieren. Den lukkes av seg selv når alt er i orden igjen. Hva du gjør da, står i [drift.md](drift.md).
- Revisjonslogg på samme side: `audit` har tid, bruker, handling og et kort navn på det handlingen gjaldt, for
  brukere, API-tokener, slettinger og endringer i klubben (lista står i `src/audit.js`). Ingen IP og ikke noe innhold.
  Slettede klubbpiloter står med id, ikke navn. Radene slettes etter ett år. Innlogginger logges av Cloudflare Access.
- Brukeren kan ikke slette kontoen selv. Eieren kan slette brukeren under Innstillinger › Brukere: innlogging,
  innstillinger, koblinger, API-tokener og profilbilde. Tilgangen tas først i Konto, ellers får personen en ny, tom
  bruker neste gang den logger inn. En bruker med egne eller hentede turer kan
  ikke slettes der, så turer aldri forsvinner ved et uhell ([beslutning 0005](decisions/0005-flere-brukere-med-tilgangsliste.md)).
- Ingen bakgrunnsjobb på serveren. Automatisk henting krever et API eller tillatelse fra kilden.

## I lufta samtidig

- Lista viser de fem første, med dem som er slått på, øverst. «Vis alle (n)» åpner resten. «Velg alle» slår alle på i
  3D, på kartet og i grafen, også dem som ikke vises i lista.
- En annen tur teller bare når sporet viser en avgang: minst ett minutt i lufta, og enten 30 m høydeforskjell eller
  300 m fra startpunktet. Spor uten avgang (f.eks. en app som er startet på bakken) vises ikke.
- Spor som er startet lenge før avgang, kuttes ved avgangen, som finnes på farten (over 3,5 m/s i 30 sekunder).
- Tellingen i turlista bygger på klokkeslett og flytid fra kilden. Når et klubbspor er åpnet én gang, husker
  nettleseren tidsvinduet fra sporet (`extAir` i localStorage), og tellingen bruker det i stedet.
- Piloter som verken tok av innen 1,5 km fra din avgang eller var innen 30 km fra deg mens du fløy, tas ikke med i
  lista. De fløy et annet sted i landet samme dag. Dine egne turer samme dag står alltid.
- «Bare samme startsted» (på som standard) skjuler piloter som tok av mer enn 1,5 km fra din avgang. Bryteren vises
  bare når noen tok av fra et annet sted.
- Hvem som er valgt automatisk: på en lokal tur (under 5 km fra start) alle som var i lufta samtidig. På en distansetur
  bare de som fløy samme vei (minst 40 % så langt som deg, retning innen ca. 45°), eller som var innen 3 km fra deg
  minst en firedel av tiden. De andre står i lista og kan slås på. Lista viser «samme vei», «nær deg X % av tiden»
  og «annet startsted».

## Sammenlign turer

- `#/sammenlign?t=<id>,<id>…&x=<tur hos kilden>,…&sted=<flysted>`: to til seks turer med spor i samme 3D, kart og
  høydegraf. `t` er turer i Flylogg (dine egne og de andre har delt med deg), `x` er klubbturer fra kilden. Tiden regnes
  fra avgangen på hver tur (0:00 er avgang), så turene starter samtidig i avspillingen, og tidsaksen og tallboksen viser
  tid etter avgang i stedet for klokka.
- Nøkkeltallene står side om side: flytid, XC, høyest, over start, lengst fra start, beste stig over 60 s og vind (den du
  logget, og værmodellen ved avgang med skybase, samme oppslag som på tursiden). Det beste i hver kolonne er uthevet.
  Er det samme vinge på alle, står den over tabellen i stedet for i en kolonne.
- Åpnes fra «Sammenlign» på tursiden (turen og de to likeste på samme vei; uten noen på samme vei de nyeste herfra),
  kortet «Samme vei» på tursiden, og «Sammenlign mine» under Alle turer herfra på flystedet (de tre nyeste). «Velg turer»
  bytter turer, og flystedvalget viser stedene der du har minst to turer med spor.
- Navnet på hver tur står i kartet, grafen og tabellen: «Meg · dato» på dine egne, ellers piloten. Klokka står bare
  én gang, i navnet når flere turer er samme dag, ellers ved siden av.
- **Samme vei.** Kortet «Samme vei» på tursiden (alle turer med spor, også klubbturer) og «Velg turer» viser turene som
  fløy samme vei som turen: dine egne, de andre har delt med deg, og klubbturene for den som ser dem (eieren, og
  `clubflights` fra Konto, `src/extview.js`). Ett trykk sammenligner med én av dem, eller med de tre likeste. Reglene
  står i `public/js/routes.js`, samme kode i nettleseren og på serveren. Det går i to steg:
  - *Grovt utvalg* fra analysen som alt er lagret på turen: linjen fra avgang gjennom termikkene til landing (`to`, `th`
    og `ld`), jevnet ut til 24 punkter (`similar`). Samme rute er Fréchet-avstanden innen en firedel av hvor langt turen
    gikk (minst 1,5 km). Samme vei er en korridor på halvparten av den korteste (minst 2 km) i minst 3 km. Utvalget
    er raust med vilje: en tur uten termikk er bare en rett linje fra start til landing, så en tur langs en annen rygg
    et par km unna ser lik ut her.
  - *Kontroll mot sporene* (`check`): de likeste fra utvalget (12 av dine og delte, 30 klubbturer) sammenlignes med de
    ekte sporene. Sporet kuttes til avgang og landing fra analysen (`trim`, tar bort bilturen), og sirklingen i området
    rundt start og landing (15 % av hvor langt turen gikk, 0,8 til 2 km) tas bort (`course`). Resten må ligge innen en
    korridor på en tidel av hvor langt turen gikk (0,7 til 1,5 km) på minst 85 % av strekningen, i samme retning.
    Begge veier innenfor er samme rute. Bare den andre innenfor turen er «landet tidligere» (minst 30 % av ruta og
    3 km), bare turen innenfor den andre er «fløy lenger». Lokale turer (under 3 km fra start) er like når begge holdt
    seg i området og start og landing er innen korridoren. Avviket som vises, er snittet langs strekningen.
  - Bare turene som besto kontrollen, vises. Finnes ingen, står det, med regelen, i stedet for turer som ikke passer.
  - Turer uten spor eller uten analyse er ikke med. Samme tur i Flylogg og hos kilden (samme dag, avgang innen 300 m og
    klokka innen et kvarter) vises én gang.
- Klubbturene på samme vei: `GET /api/ext/track-stats/route?r=<rute>&c=<strekning>&e=<meter>` finner startstedene
  innen korridoren langs de første 60 % av ruta i flystedsdatabasen (høyst 20, de nærmeste avgangen først), leser høyst
  3 000 av de nyeste turene derfra med indeksen på startsted (bare turer som gikk minst 3 km fra start, eller for en
  lokal tur, landet innen grensen), tar det grove utvalget, henter sporene til de 30 likeste fra R2 og gir de som
  fulgte strekningen i `c` (sporet til turen, 64 punkter fra `Routes.prep`, med lengst fra start i `e`). Uten `c` gis
  det grove utvalget. Ruta og strekningen kommer bare i spørrestrengen, som aldri logges. Ingenting lagres.
- Kart, 3D og graf er dagsvisningen (`pageDay` med `mode.compare` i `public/js/app/day.js`), så valgene der virker likt.

## 3D

- **Vingen i 3D.** Hver pilot vises med formen og fargene til vingen sin: flatt areal, spenn, korde og celler for
  modellen og størrelsen, og et forenklet mønster i produsentens fargevalg. Registeret ligger i `src/wingshapes.js`
  (mål og fargevalg fra produsentens sider, med kilde), og `POST /api/wings/shapes` gir formen for vingene på turen.
  Modellen og størrelsen leses av vingeteksten (størrelsen kan også velges under Utstyr, Størrelse i 3D), og et fargevalg som står i teksten («Mirage 2 RS 9.5 (Flash)») brukes.
  Ellers gjelder pilotens valg under Utstyr (Farge i 3D: et av produsentens fargevalg eller egne farger), og så
  produsentens første fargevalg. Eieren velger fargen for klubbpilotene på Klubb › Vinger › modellen (app_kv
  «wings:colors», nøkkel pilot og modell, bare for eieren). Ukjente modeller får en standardform for klassen og
  sporfargen. Hele vingen er én mesh med tekstur (4 tegnekall per pilot), og andre piloter får en mindre tekstur.
  Bilder av modellene: `node` med `View3D.gliderModel` i en nettleser, se `tests/unit/wingshapes.test.mjs` for
  kontrollen av dataene.
- **Hangglidere i 3D.** Vinger i klassen H (hangglider i vingeregisteret) tegnes som et deltaseil med pilen bakover,
  styrebøyle under kjølen og piloten liggende i poden med hodet framover (`hangModel` i `public/js/view3d.js`). Seilet
  har farge 1 og et bånd i farge 2 langs framkanten.
- **Piloten i 3D.** Piloten henger i ett av fire seletøy: pod (liggende i et oppblåst skall med hale bak ryggen og lang
  nese), åpent seletøy (sete og rygg, beina henger), lett seletøy (tynn rygg og lårstykker, som til mini- og
  speedvinger) og tandem (to piloter med spredestag). Piloten velger under Utstyr (Seletøy i 3D), ellers gjelder
  `harnessFor` i `src/wingshapes.js`: tandem for tandemvinger, lett for speed, mini og vinger på høyst 18 m² flatt,
  åpent for EN A, ellers pod. Piloten er bygd av myke deler med menneskelige mål (hals, skuldre, albuer, hansker i
  bremsene, knær, støvler), og duken i seletøyet buer seg rundt rygg og sete. Hodet har hjelm i vingens aksentfarge,
  ansikt og visir. I sving ser hodet inn i svingen, kroppen lener seg innover og den indre bremsen trekkes ned. Nær
  kameraet vises en detaljert modell med egne armer og hode (THREE.LOD), lenger unna og for andre piloter en enkel
  modell der armene er slått sammen med kroppen, så andre piloter fortsatt er 4 tegnekall.
  Figuren kan være nøytral (standard), kvinne (smalere skuldre, litt bredere hofter, hestehale under hjelmen) eller
  mann (bredere skuldre). Brukeren velger sin under Utstyr (prefs `figure3d`), og eieren velger for klubbpilotene på
  Klubb › Vinger › modellen (app_kv «pilots:figure3d», `GET/PUT /api/wings/figures`, bare eieren). Valget er «Etter
  navnet» (standard), kvinne, mann eller nøytral med vilje. Etter navnet slår Workeren opp fornavnet i en lokal liste
  over vanlige norske fornavn (`src/firstnames.js`, `figureFromName`): navn som nesten bare brukes om én av dem, gir
  den figuren, andre og ukjente gir nøytral. Ingenting om navnet lagres, og det sendes ikke til andre tjenester.
- På smal skjerm (1000 px og smalere), og i fullskjerm når linja ikke får plass (iPad, med «Skjul menyene» og
  «Lukk»), ligger valgene for 3D og kartet (kamera, sving, gardin, termikk, steder, farge, luftrom, høyde, kartlag og
  nullstill) bak «⚙ Visning», så menylinja aldri må dras sidelengs. Åpnet legger valgene seg på linjer under. Ellers står
  valgene i linja som før, på flere linjer om nødvendig. Gjelder tursiden og Dagsvisning.
- Hver pilot i lufta står i pilotlista med høyde, høyde over bakken, stig og fart (km/t), også min egen rad.
- Tallboksen og pilotlista står i én kolonne øverst til høyre, så lista alltid begynner under boksen, også i fullskjerm
  uten menyer. En lang liste ruller i stedet for å gå ned i avspilleren. En pilot som ikke er i lufta ved klokka, står
  med «starter 12:14» (med «gjør seg klar» det siste kvarteret før start) eller «landet 12:51», ut fra pilotens eget spor.
- Koden til 3D (ca. 200 kB) hentes først når en tur eller Dagsvisning åpnes, mens sporene analyseres. På Turer, et
  flysted og Klubbpiloter hentes den på forhånd når nettleseren er ledig, unntatt når brukeren sparer data. Kommer den
  ikke, står det en melding med «Prøv igjen» i rammen, og resten av siden og kartet virker.
- Dagsvisningen henter kalenderen, sporene og klubbturene etter hverandre. Mens den gjør det, står «Henter dagen …»
  (eller «Henter debriefen …»), så siden ikke er tom på tregt nett.
- Når siden forlates, frigis hele 3D-kartet. Analysene som huskes, er begrenset: 8 turer, og 400 spor eller 600 000
  punkter (ca. 80 MB) fra andre piloter.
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
- **Fullskjerm på alle kartene.** Kartene på stedssiden, flystedslista, klubben, termikken, oppgavene, konkurransene og
  forslagene har en knapp under zoomknappene (fire hjørner, lik den i Været, `mapFullscreen` i `public/js/app/layers.js`).
  Turkartet har tekstknappen i raden med 3D og Kart.
- **Fullskjerm og musehjul.** På iPad og iPhone fyller fullskjerm vinduet i stedet for å bruke nettleserens fullskjerm,
  som lukkes av et lite drag nedover. I fullskjerm er grafen nederst lavere og forklaringen skjult. Musehjulet over et
  kart eller 3D ruller siden. Med Ctrl (⌘ på Mac) eller i fullskjerm zoomer det. At Ctrl er holdt inne, følges også fra
  tastene, så kartet zoomer og siden står stille selv om musa eller et musprogram sender hjulet uten Ctrl. Ctrl+pluss og
  Ctrl+minus med pekeren over kartet zoomer ikke siden.
- **Fullskjerm uten menyer.** I fullskjerm skjuler «Skjul menyene» menylinja, grafen og forklaringen. Da vises bare
  kartet, med en liten avspiller nederst: spill av, spol, klokkeslett, fart, ☰ for menyene og ✕ for å lukke. Mens turen
  spilles av, tones avspilleren og pilotlista ut etter 3 sekunder uten bevegelse. Mellomrom spiller av og pauser, og
  piltastene spoler (Shift for lengre hopp). På smale skjermer er dette standard, og valget huskes. Med menyene
  synlige går menylinja i én rad, med valgene bak «Visning» når de ikke får plass. Kartet går helt ned til kanten
  i fullskjerm uten menyer på iPhone og iPad.
- **Turen som film.** «🎬 Film» ved 3D på turen, dagsvisningen, debriefen og Sammenlign turer lager en film av
  avspillingen (`public/js/app/film.js`). Man velger hvem kameraet følger (turen og de andre som vises i 3D, ikke
  flere), lengden (30 s til 5 min, fra avgang til landing), formatet (liggende 1920 × 1080, stående 1080 × 1920 for
  mobil, eller 1280 × 720), om de andre i lufta skal være med (`setSolo` i `view3d.js`) og om navnene skal vises. Bildet
  tegnes i filmens størrelse uansett skjerm (`startCapture`), med dato og sted øverst, pilot, klokke, høyde og stig
  nederst til venstre, og krediteringen for kartlaget, terrenget og stedsnavnene fra oppsettet for kildene nederst til
  høyre (uten navnet på siden). Filmen lages i nettleseren med `MediaRecorder` mens turen spilles av, så den tar like lang tid som den er lang,
  og ingenting sendes til serveren. MP4 (H.264) der nettleseren kan, ellers WebM. På telefon og nettbrett kan filmen
  deles rett til en app. Skjules fanen, står opptaket stille til den vises igjen.
  Vinduet med valgene lukkes når siden byttes (også med Tilbake), så det ikke blir stående over neste side.
- **Del som bilde.** «Del bilde» ved 3D og Kart på egne turer lager et bilde av det som vises: 3D slik det står nå, med
  høydeprofilen under, eller kartet med sporet, termikken og merkene (uten knapper, lagvalg og navnelapper), med
  dato, sted, flytid, distanse og krediteringen for kartlaget og terrenget lite oppå bildet (ingen adresse og ingen felt over
  eller under). Grafene og kortene får bare tiden bildet ble laget i en smal linje under, siden kortet har sin egen tittel. Kartflisene fra kilden kan ikke leses av
  lerretet, så når kartet deles, hentes flisene i utsnittet på nytt fra egen opprinnelse (`GET /api/basemap/<lag>/<z>/<x>/<y>`,
  `src/basemap.js`, bare lagene `tiles.topo`, `tiles.base` og `tiles.sat` i oppsettet og bare for innloggede). Navnelappene på de andre i lufta er tatt bort
  fra bildet. «Del» ved Grafer gjør det samme med grafene, og kortene med grafer på oversikten, Utvikling og Glidetall har
  «Del» for hele kortet. Valgene er Kopier bilde (PNG på utklippstavlen, uten å lagre det), Del … (delemenyen på
  telefonen) og Last ned. Tegningen og knappene kommer fra fellespakken i Konto (`konto/shell/v1/share.js`, felles med
  Været og Status) gjennom `public/js/app/snapshare.js`; svarer ikke Konto, vises ingen knapper. Bare egne turer og egne
  sider, aldri turer fra klubben eller kilden. Bildet lages i nettleseren, og ingenting sendes til serveren.
- **Meny på smal skjerm** (1000 px og smalere): en fast linje nederst har Oversikt, Turer, Logg tur, Dag og «Mer», som
  åpner resten av sidene. Linja skjules når et kart eller 3D fyller skjermen. Øverst står Innstillinger og Logg ut
  alltid ytterst til høyre. Tema, design og personvern ligger under Innstillinger › Konto.
- **Lenker til de andre sidene:** under «Hofstad.NET» i sidemenyen, sist i «Mer» på smal skjerm, og nederst på
  forsiden: Været, Status og hofstad.net. De andre sidene lenker hit fra sine menyer.
- **Søk** (`#/sok?q=`, i menyen og som forstørrelsesglass øverst på mobil): piloter og flysteder på ett sted.
  Brukerne som viser statistikken sin for deg, flystedene du kjenner, og når du har hentet klubbpiloter, også dem og
  startstedene hos kilden (`#/flysted/fl-<id>`). Listene hentes første gang du skriver, og søket skjer i nettleseren,
  uten forskjell på store og små bokstaver og aksenter, og ø, æ og å kan skrives o, ae og a.
- **Faner mellom sider som hører sammen.** Øverst på Oversikt står fanene Oversikt, Utvikling og Rekorder, og øverst på Klubb
  står Klubb og Piloter. Eieren og den som selv har hentet klubbpiloter, får brukerne av Flylogg («I Flylogg») og
  klubbpilotene på samme side (`#/klubbpiloter`, og `#/piloter` sendes dit). Andre får brukerne (`#/piloter`).
  Er en bruker og en klubbpilot samme person, lenker profilen i Flylogg og pilotsiden for klubbpiloten til hverandre.
  Koblingen er sikker, aldri ut fra navnet: eieren har gitt klubbpilotens turer til brukeren (`linked_user`), eller det
  er din egen konto hos kilden (`self_id` i oppsettet for hentingen).
  Hver fane er en lenke til en egen side (`pageTabs` i `js/app/common.js`), så gamle lenker (`#/utvikling/<periode>`,
  `#/piloter/<id>`, `#/klubbpiloter/<id>`) virker som før. Menyen har bare hovedsidene, og markerer Oversikt eller
  Klubb på alle fanene og undersidene.
- **Tursiden på smal skjerm** har 3D og kartet rett under overskriften, før tallene og pilotlista.
- **Tabeller på mobil** (600 px og smalere). Turlista, pilotene i Dagsvisning, Piloter, Klubbpiloter, turene til en
  klubbpilot og Flysteder vises som rader på to linjer, uten å rulle sidelengs. I turlista står flysted og tid i lufta
  først, og dato, gren, vinge, XC og hvor mange andre som var i lufta samtidig, under. Et trykk hvor som helst på raden
  åpner den (flystedet åpnes fra tursiden), men avkrysning, knapper og lenker ut av siden virker for seg.
  Overskriftene som sorterer, er knapper over lista. Kolonner som er skjult på mobil, f.eks. maks høyde, vises når
  lista er sortert på dem.
  «Bli med i en klubb» på Klubb har knappen på egen linje under klubbnavnet.
  Det er den samme tabellen som på bred skjerm: klassen `rows` og attributtene `data-m`, `data-l`, `data-u` og
  `data-go` på cellene styrer plasseringen (forklart ved `flightTable` i `js/app/overview.js`). Andre brede tabeller rulles
  sidelengs i kortet. I tabellene per måned og år, og i «Per»-visningene av turene, står første kolonne fast.

- Sporet og gardinen er farget i tydelige trinn for stig: grønn, gul, oransje, rød og lilla fra 0,8 til 5 m/s.
  Synk er blå. Fargeforklaringen står nede til venstre. Sporet kan også farges etter høyde.
- Gardinen har samme farger som sporet, men mørkere, og blekner fra sporet ned mot bakken (`CURTAIN` i
  `js/view3d.js`). Da skjuler den ikke de andre pilotene når mange flyr samtidig. Den ser lik ut overalt der
  3D-kartet brukes.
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
- «Steder» viser stedsnavn (`geo.names`) i 3D (bare innenfor området til tjenesten): byer og tettsteder først, så fjell og topper, vann, fjorder
  og bygder. Navnene er lysegrå med en myk, mørk skygge i stedet for en skarp kant, 20 px høye på avstand og opptil
  29 px nær, og de tones ut med avstanden. Høyst 30 navn vises samtidig, og navn som overlapper hverandre eller pilotene, skjules. Tjenesten får bare
  midtpunktene for området som vises, ikke sporet.
- Fjell og topper får høyden etter navnet. Den hentes fra høydemodellen (`geo.heights`) der navnet står og på det høyeste
  punktet i terrenget like ved (innen 300 m), og den høyeste av dem brukes. Svarer den ikke, brukes terrenget i
  kartet. Tjenesten får bare punktene ved toppene, ikke sporet.

## Oversikt, turer og statistikk

Statistikken har ingen egen side. Den er fordelt på Oversikt, Turer og Utvikling (en fane på Oversikt), så hver side er kort og ingenting vises to steder.
Gamle lenker (`#/statistikk/<år>`) sendes til oversikten.

Like valg er like på alle sidene (samme regler i Været og Status, oversikten i
[docs/like-funksjoner.md i account](https://github.com/hofstadnet/account/blob/main/docs/like-funksjoner.md)):

- **Tomme lister** er én setning i `.hn-empty` fra fellespakken, midtstilt, eventuelt med en knapp under, som i Status.
- **Hvor lenge siden** er «nå nettopp», «for 12 min siden», «for 5 t siden» og så datoen (`Format.ago` i `js/format.js`,
  samme tilfeller som `public/ago.js` i Status).
- **Hvem sine turer** er alltid knappene Alle, Klubb, Mine i den rekkefølgen (`scopeSeg` i `js/app/common.js`), i adressen
  som `?vis=`. Klubb vises for eieren og den med `clubflights`. Standard er Alle på sider om steder, kart og rekorder, og
  Mine på sider om egen logg (Utvikling).
- **Periode** som knapper er korte («14 d», «30 d»), i en liste hele ord («Siste 30 dager», «Alle år»). Valget står i
  adressen eller i `prefs`, så det er det samme når du kommer tilbake (også periode og sortering i lista over delte turer
  på Klubb, `prefs.clubList`).
- **Brødsmuler** over overskriften har › mellom leddene.
- **Vind** står i m/s overalt (også vinden anslått fra sirklene og modellvinden time for time), fart over bakken i km/t.
- Kartlaget heter «Kart» og «Flyfoto» både i 2D og 3D.
- **Ny fane og forhåndsvisning** (`js/app/preview.js`): rader i tabellene som åpner noe (`tr[data-href]`), åpner i ny
  fane med Ctrl/⌘-klikk, Shift-klikk og midtklikk, og i samme fane med vanlig klikk. Det samme gjelder turene på kartene
  (Kart, Debrief, Spør om turene, termikken på flystedene). Lenkene i radene er vanlige lenker, så høyreklikk › «Åpne i ny fane» og et
  langt trykk på telefonen virker. Med mus kommer et kort når du holder over en tur i en tredjedels sekund: kartet
  med sporet (start grønn, landing rød), høydeprofilen, flytid, distanse, maks høyde og termikker, og knappene «Åpne» og
  «Ny fane». Sporet hentes først når kortet vises, forenkles til rundt 400 punkter og huskes for de 40 siste turene i
  side-økten. Kortet lukkes med Esc, når musa går bort, ved rulling og ved ny side. Kortet kommer bare for musa, også på en PC med berøringsskjerm, og aldri ved trykk med fingeren.

- **Milepæler** på Oversikt (`js/milestones.js`): de tre siste som er nådd, med dato og lenke til turen som tok deg over,
  og de tre nærmeste med framdrift. Typene er timer (10 til 1000), turer (1 til 1000), starter (100, 500, 1000), første tur
  over 10, 25, 50, 100 og 200 km XC, antall startsteder (5 til 100) og turer i hver måned av ett år. De regnes ut i
  nettleseren fra alle dine turer, og lagres ikke.
- **Klubbens timemål:** eieren kan sette et mål for flytimer i året under «Endre klubben» (`goalHours` i `PUT /api/club`,
  et helt tall fra 1 til 100 000, tomt for ingen mål). Klubb viser da hvor langt klubben er kommet i år, under Flytid.

- **Loggboka øverst på turen:** på en tur med spor står vinge, startsted, synlighet, vurdering, hendelse og notat rett
  under tittelen. Starttida på en tur uten spor føres i norsk tid, uansett tidssonen i nettleseren, og blir stående til
  sekundet når bare noe annet endres. «✎ Endre loggboka» (eller Rediger) folder ut skjemaet der, og etter lagring står «✓ Lagret» i
  sammendraget. Turer uten spor har skjemaet rett under tallene. På andres turer står hvem som delte turen, nederst som før.
  Feiler lagringen, står endringene igjen i skjemaet, men turen i lista er den serveren har bekreftet (`putFlight` i
  `public/js/store.js`): åpnes turen på nytt, vises siste lagrede versjon, ikke en synlighet som ikke ble lagret.
- **Lærte og gjør annerledes:** et eget felt i loggboka (`lesson`, høyst 2000 tegn) for det du lærte på turen og vil
  øve på. Det vises i sammendraget øverst, og som notatet aldri for andre (ikke i `SHARED`). Det er ikke med i «Mangler
  noe i loggboka».
- **Mot de andre i lufta** (`js/peers.js`): på en tur med andre i lufta samtidig står flytid, høyest, høyde over start og
  lengst fra start med plassering, median og beste blant pilotene i lista (minst to andre, uten dine egne andre turer).
  Det regnes fra sporene som alt er hentet til «I lufta samtidig», og lagres ikke.
- **Fylle ut loggboka:** vind (retning, styrke eller merknad), notat og vurdering er frivillig og telles aldri som
  mangel. Turer har utvalget «Mangler noe i loggboka» (eller én av delene: vinge, vind, notat, vurdering) for den som
  vil fylle ut, og `#/turer/loggbok/<år>` viser det, med «Neste tur som mangler noe i loggboka» på turen. Oversikt og
  turen sier ikke at noe mangler.
- **Hull i loggen** (`js/gaps.js`): utvalget «Hull i loggen» under Turer (`#/turer/hull/<år>`) viser bare det som gjør
  tellingen feil: egne turer uten vinge (eller med en vingetekst som ikke er koblet til en vinge under Utstyr) eller
  startsted, spor uten klokkeslett, og tall som ikke henger sammen: datoen mot starttida i norsk tid, dato fram i tid,
  flytid som mangler eller er over 12 timer, og tall serveren ikke lagret (`capped`). Turer uten spor er ikke hull: de
  teller i antall turer, starter og flytid, og turene med spor er grunnlaget for analysene (snitt, Utvikling og glidetall
  regnes bare av turer med spor). En tur ført for hånd er komplett med bare dagen, uten klokkeslett. Lista kan deles på
  gruppe. Forslagene (vinge fra navnet i fila eller nærmeste tur med samme gren innen to måneder, startsted fra starten i
  sporet, samme navn eller stedet samme dag, dato fra starttida) endrer ingenting før piloten godtar dem, én og én eller
  for de valgte turene. Vinge og startsted kan settes på flere valgte turer om gangen (bare der det mangler), og flytid
  på turer uten spor føres rett i lista. Er det som står igjen ikke en feil, tar «Trenger ikke fylles ut» (én knapp per
  tur, eller for de valgte) turen ut av lista (`gapsOk` på turen, en liste med nøkler, bare for eieren og ikke i
  `SHARED`). Det kan vises og angres. Oversikt har en linje med antallet og lenken «Rett hullene» bare når det er noe å
  rette.
- **Turlista huskes** mens du er inne på en tur, og på dagen eller flystedet derfra: søk, utvalg og plassering er som før
  når du kommer tilbake. Det ligger bare i minnet, og er borte når du går til en annen side, laster siden på nytt eller
  logger ut.
- **Logg tur** spør før du forlater siden med et utfylt skjema eller en import som ikke er lagret. Å bytte tema rører
  ikke det du har fylt ut.
- **Tastatur og skjermleser.** Etter en navigering står fokus på overskriften, eller på raden du kom fra når du går
  tilbake til turlista. Turradene har en lenke på datoen, og kolonnene sorteres med knapper i overskriftene.
  Tabeller som kan rulles, men ikke har noe å trykke på, kan få fokus, og søylediagrammene har tallene som tekst.
- **Tomme sider** sier hva du kan gjøre: en tom logg lenker til Logg tur, et utvalg uten treff kan nullstilles, og
  Utvikling uten turer i perioden lenker til alle år. Tar det mer enn et sekund å hente innloggingen, står
  «Henter Flylogg …» til siden er klar.
- **Tidsaksen** i grafene har så mange klokkeslett som det er plass til (`timeStep` i `js/charts.js`), også på telefon.
- **Oversikt** (`#/oversikt/<år>` eller `#/oversikt/alle`) viser ett år om gangen, som standard året med den siste
  turen: nøkkeltall (turer, flytid, XC og XContest-poeng for de 6 beste, siste 90 dager), rekorder, fordeling, siste
  tur, snitt, og sesongen med de 6 beste turene. «Alle år» viser i stedet en tabell over sesongene. Snitt og sesong er
  foldet sammen til du åpner dem, og valget huskes (`folds` i `prefs`).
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
  Valget «Mine / Klubb / Alle» ved siden av perioden (`#/utvikling/<periode>?vis=klubb|alle`, standard Mine) viser
  arbeidsstigning og XC over tid, turer, flytid, snittstig og lengste XC for klubbturene med analysert spor
  (`GET /api/ext/track-stats/flights?from=&to=`, høyst de 5 000 nyeste, uten skjulte piloter og kopier, bare tall)
  eller for alle turene du kan se, med dine tall ved siden av. Rådene, glidetallet og tid i termikk gjelder bare dine.
  «Klubb» vises for eieren, den som har klubbturene i Konto, og den som har hentet klubbpiloter selv.
- Oversikt viser dine turer, med en linje under tallene som går videre til det samme for klubben (samme år) og
  Utvikling for alle. Under rekordene lenker den som ser klubbturene, videre til Rekorder og til klubbturene på Turer.
- **Rekorder** (`#/rekorder`, fane på Oversikt, `public/js/app/records.js`): de beste turene i hver kategori og klasse
  på tvers av alle startstedene, med samme kort og kategorier som «Rekorder herfra» på flystedsiden (flytid, fri
  distanse, trekanter, firkant, høyde), og som der bare turer med analysert spor og kjent dato. Valget Alle / Klubb / Mine (`?vis=klubb|mine`, standard Alle) og klubben
  (`?klubb=<id>`) står i adressen. Turene i Flylogg regnes ut i nettleseren. Klubbturene kommer fra
  `GET /api/ext/track-stats/best`, som leser de ferdige rekordene per pilot (`sums.r`, versjon `R_VERSION`) og gir de
  fem beste pilotene per kategori, hver med sin beste tur, uten skjulte piloter, piloter utenfor klubbene og, for den som
  bare leser, piloter koblet til en bruker. Rekordene per pilot regnes ut av `fillRecords` i timesjobben (høyst 1 000
  piloter per kjøring, i rolig tempo, én gjennomgang av turene til piloten i indeksen), ikke hvert minutt: når summene
  til en pilot regnes ut på nytt, står de gamle rekordene til timesjobben har tatt dem (`rv` 0), og siden sier hvor mange
  piloter som ikke er regnet ut ennå. Siden spør aldri om turene selv (over 700 000).
- **Turer** har valget Alle / Klubb / Mine (`#/turer?vis=klubb|alle&ar=<år>`, standard Mine, `public/js/app/clubtrips.js`).
  Mine er loggboka som før. Klubb viser klubbturene i ett år, de nyeste først, med lenker til turen og piloten, og Alle de
  samme sammen med turene i Flylogg du kan se. Klubbturene hentes med datoindeksen (`GET /api/ext/flights?from=&to=`),
  høyst de 5 000 nyeste i året. «Klubb» vises for eieren, den som har klubbturene i Konto, og den som har hentet
  klubbpiloter selv.
- **Kort eller tabell** på Turer › Mine (`js/app/tripcards.js`), som Stasjoner i Været: valget står ved «Turer / Per …»,
  huskes i `prefs.flightView` (følger personen mellom enheter) og er tabell til du velger kort. Hvert kort er en vanlig
  lenke til turen (Ctrl/⌘-klikk og midtklikk åpner i ny fane), med lite kart med sporet (start grønn, landing rød),
  høydeprofilen, flytid, distanse og maks høyde, synlighet og andre i lufta samtidig. Turer ført for hånd får en like
  høy flate med flytiden og antall starter, merket «Ført for hånd», så de ikke ser ut som om noe mangler. Kortene tegnes
  i sider som radene (`growRows`). Sporet hentes og kartet lages først når kortet er nær skjermen, høyst tre om gangen,
  og kartet fjernes igjen når kortet er langt utenfor (sporet huskes for 200 turer), så lista aldri har mer enn noen
  titalls kart. Sorteringen velges i en liste over kortene og er den samme som kolonnen i tabellen (`prefs.flightSort`).
  Forhåndsvisningen med musa kommer ikke over kortene (`data-noprev`), siden de viser kartet selv.
- Hike & fly: settes på turen under Rediger (automatisk, ja eller nei). Automatisk regnes en tur som hike & fly når
  sporet viser minst 100 m stigning til fots over 300 m før start. Instrumentene logger som regel fra start, så dette
  slår sjelden til.

## Samlinger

En samling er debriefen for flere dager med flere piloter: en camp, en tur med klubben eller en helg i bakken
(`#/samlinger`, og «Samlinger» i Dagsvisning, som foreslår dagen du står på).

- En samling er et navn, en første og en siste dag (høyst 31 dager) og et notat fra debriefen (høyst 4000 tegn). Den
  lagres i innstillingene til brukeren (`prefs.gatherings`), så bare den som lagde den, ser den. Den deles ikke.
- Siden viser bare turer brukeren allerede kan se: egne turer, turer andre har delt, og klubbpilotene brukeren selv har
  hentet. Klubbpilotene følger dermed beslutning 0004: bare den som hentet dem, ser dem, også i en samling.
- Sporene hentes som i dagsvisningen, én dag om gangen, med den lette analysen pluss termikken (`circling` i
  `Analysis.analyze`). Bare et sammendrag per tur tas vare på, og ingenting av det lagres.
- Pilotene: dager, turer, flytid, lengste XC, høyest, arbeidsstigning (høydegevinst i termikk delt på tiden i termikk),
  beste termikk (høyest snitt med minst 150 m gevinst), andel av tiden i termikk og glidetall (medianen av turene).
  Samme navn regnes som samme pilot, og samme tur logget to ganger telles én gang.
- Dagene: piloter, turer, flytid, lengste XC og arbeidsstigning, med lenke til dagsvisningen for 3D og avspilling.
- Termikken fra alle turene står på ett kart, farget etter snittstig. Et klikk åpner turen.
- Område: som i dagsvisningen er det turer som tok av innen 40 km fra hverandre, her over alle dagene (`?omr=`).
  Standard er området der du fløy, ellers det med flest turer.

## Debrief for gruppa

Debrief er bare for Admin: eieren eller den som har nivået Admin i Konto. Den er ikke et eget menypunkt, men en fane på
dagen i Dagsvisning («Dagen» og «Debrief», `#/dag/<dato>` og `#/debrief/<dato>`), og lista over dager der flere fløy
sammen heter «Felles dager» under Utvalg i Dagsvisning (`#/debrief`). Slik er det én inngang til dagene (29.12.2026).
Serveren setter `admin` i `/api/v1/me`, og fanen og lista vises ikke for andre. Debriefen bruker
bare spor Admin allerede kan se, og spør ikke pilotene om lov (eierens valg 28.12.2026). Skal den åpnes for flere, må
det vurderes på nytt mot beslutning 0004.

- Felles dager viser dager der minst to piloter fløy fra samme sted, nyeste først, med sted og antall piloter. Den har valg av
  år (`?aar=`) og søk på sted (`?q=`). Samlinger ligger nederst på samme side, så det er én inngang.
- En dag (`#/debrief/<dato>[/<område>]`) er dagsvisningen med kart, 3D og avspilling, pluss en gjennomgang steg for
  steg: start, hver felles termikk, glid mellom dem og landing. Et klikk på et steg flytter avspillingen til tiden,
  kartet og 3D til stedet, og markerer termikken som en søyle i 3D. Under avspillingen markeres steget man er ved.
  Turen lenker hit («Debrief for gruppa»), og dagen har fanen «Debrief».
- Felles termikk: termikkene til ulike piloter som overlapper minst 20 s med median avstand under 500 m
  (`js/groupdebrief.js`). For hver: hvem som kom først, retningen bobla svingte (den første pilotens retning), hvem
  som svingte motsatt av flertallet av dem som var der før (nærmere enn 350 m og 150 m i høyden), om flertallet byttet
  retning, stig, radius og hvem som steg best.
- Råd: høyst tre per pilot, formulert som forslag, med knapp som viser øyeblikket i 3D. Svingte mot flertallet,
  svingte motsatt av den som var der først, steg dårligere enn den beste (tettere sving eller nærmere kjernen, bare
  når de var innen 300 m i høyden), gikk ut mens det fortsatt steg (en annen ble igjen og kom minst 100 m høyere), og
  hva som gikk bra. Gikk piloten ut like under et luftrom, nevnes luftrommet som mulig grunn.
- Sporene avgjør hvor sikkert det er: med mer enn 8 s mellom punktene sies det at svingretningen er usikker, over 12 s
  sammenlignes ikke retning, og kom to piloter inn nesten samtidig, sies det at det ikke kan avgjøres hvem som var
  først. Stor høydeforskjell i samme boble gir en merknad i stedet for et råd. Debriefen kan ikke se vikeplikt, hva
  piloten så, eller hvorfor noen valgte som de gjorde.
- Ingenting lagres: alt regnes ut i nettleseren fra sporene.

## Kart

- «Kart» i menyen (`#/kart`, under Fellesskap) viser startstedene og turene i ett kart, med fullskjerm. Flysteder er
  fortsatt lista over steder med tall; Kart er for å se hvor det flys og finne et sted eller en tur på kartet. De to har
  fanene «Flysteder» og «Kart» øverst, så de er ett sted med to visninger (29.12.2026).
- Startstedene fra startstedsdatabasen hentes bare for utsnittet (`GET /api/flsites?bbox=sør,vest,nord,øst&z=zoom`,
  `sitesInBox` i `src/flsites.js`). Er det over 400 i utsnittet, slår Workeren dem sammen i ruter på ca. 56 skjermpunkter
  med antall; trykk på en rute zoomer inn. Navnet er vårt (godkjent sted, ellers navnet fra `startnames`) med kommunen.
  Startsteder innen 400 m av et kjent flysted vises bare som det kjente stedet. Trykk på en start (eller tallet med
  turene der) viser et lite kort med navnet, tallene og «Åpne startstedet»; dobbeltklikk åpner stedssiden med en gang.
  Er flere steder slått sammen i tallet, lister kortet hvert sted som lenke, og «Zoom inn» zoomer til turene. På
  berøringsskjerm er treffområdet rundt startstedene større.
- Startretningen vises som en liten vifte rundt startstedet når kartet er zoomet inn (zoom 9 eller mer), med fast
  lengde på skjermen og pekende mot der vinden kommer fra, som på stedssiden. Grønn er god, gul mulig. For flystedene i
  registeret kommer retningene fra teksten om stedet (`GET /api/sitetext/sectors`, `launchSectors` i
  `src/launchsectors.js`, samme som Flyvær i Været får), for de andre fra startstedsdatabasen (`dirs` i svaret over).
  Steder uten kjent retning får ingen vifte.
- Turene er de du kan se («Mine», eller «Alle»: også de andre har delt med klubben eller alle), samlet per
  startsted med antall. For eieren er «Alle» standard og tar også med de hentede klubbturene, som antall per
  startsted (`POST /api/ext/site-stats` med året og tur-ID-ene hos kilden for turene som alt er i Flylogg, så ingen tur
  telles to ganger), uten spor. Klubbturene legges på det kjente flystedet innen 400 m. Trykk på et sted viser
  fordelingen (dine, delte, klubbturer) under kartet og i kortet. En tur som er lastet opp i Flylogg uten tur-ID-en fra kilden, kan
  fortsatt telles to ganger. Under kartet står hva tallet teller (dine eller dine og delte turer, og året). Grupper som ville
  ligget oppå hverandre, slås sammen. Valg: år, og område («Klubbens område»
  rundt startstedet med flest turer de siste tre årene, «Alle turene» eller «Hele Norge»). Valgene står i adressen
  (`?vis=mine&ar=2026&omrade=norge`, bare det som avviker fra standard).
- Med `?t=<id>,…` (fra «Spør om turene», høyst 60) viser Kart bare de turene, med sporene uansett zoom, og valgene er
  låst til «Vis alle turer» tas.
- Sporene er av til «Spor» over kartet (eller laget i kartvalgene) slås på, så kartet ikke henter spor ved hvert flytt;
  valget står i adressen (`?spor=1`). Da vises de når høyst 40 turer er i utsnittet og kartet er zoomet inn (zoom 10
  eller mer). De hentes én gang per tur, forenklet til høyst 300 punkter og holdt i minnet. Trykk på et spor åpner turen. Termikk (fra turene i utvalget)
  og luftrom er lag som kan slås på.

## Flysteder og dagsvisning

- Flysteder er gruppert etter land og fylke, med søk og valg av land. Land, fylke og kommune slås opp fra koordinatene
  én gang per sted (`geo.muni` innenfor området, ellers `geo.reverse`, høyst én forespørsel i sekundet) og lagres
  under nøkkelen `siteRegions`.
- Hvert startsted har en egen side (`#/flysted/<id>`) med kart over start og landinger, tall og alle turer derfra: dine
  og de som er delt med deg. Startstedet er en lenke på turen, i turlista og i flystedslista.
- Stedssiden har to faner: «Info» og «Statistikk». Fra Flysteder og søket åpnes Info (`#/flysted/<id>?fane=info`),
  fra turer, klubb og piloter Statistikk (tall, turer per år og per måned, og turene herfra).
- Øverst på Statistikk, på samme linje som fanene, står ett felles valg som styrer alt på fanen: «Alle / Klubb / Mine»
  og år («Alle år» eller ett år). Tallene, turer per måned, kortet «Fra klubbsporene» (henter sporene for året på nytt)
  og turlista følger valget; «Turer per år» viser alle år (høyst de siste 15) for valget av hvem. «Klubb» vises bare
  når det finnes klubbturer, og kortet med klubbsporene er skjult under «Mine». Valget står i adressen
  (`?fane=statistikk&vis=mine&ar=2025`). Info viser alltid alle turer og alle år.
- «Rekorder herfra» under tallene på Statistikk (`public/js/siterecords.js`): de beste turene herfra i hver kategori,
  per klasse (Paraglider, Tandem, Speed, Hang, Paramotor …, paraglider først), for alle piloter. Bare turer med spor og
  kjent dato er med: turer uten spor er bare for antall turer og flytid (ført for hånd hos kilden, ofte summen av en dag).
  Kategoriene: lengste flytid (bare turer med én start), fri distanse (den lengste av ruten fra sporet og distansen hos
  kilden, den siste bare med én start), flat trekant, FAI-trekant, firkant, høyeste,
  høyest over start og mest høydevinning. Hver boks har den beste med lenke til turen og piloten, og «Topp 5». Følger
  valget av hvem og år. Turene i Flylogg regnes ut fra analysen (`stats.score.kms`, `STATS_VERSION` 11), og klubbturene
  kommer fra `GET /api/ext/track-stats/records?start=<id,…>&ar=<år>` (`src/extstats.js`): de fem beste per klasse og
  kategori for alle klubbturene herfra med spor, ikke bare de 5 000 nyeste i lista. Svaret har `basis` (turer og piloter
  rekordene bygger på, vist under overskriften) og `older`: klubbspor som ikke er analysert med versjon 3 ennå. For dem
  brukes den beste typen fra den gamle analysen, og kortet sier at firkanten og noen trekanter mangler til de er regnet om.
  `waiting` er turene herfra som har spor hos kilden, men ikke er hentet og analysert ennå (`n`), med den lengste per
  klasse etter distansen hos kilden (`best`, bare turer med én start og kjent dato). Er den lengre enn rekorden i fri
  distanse, står det øverst i kortet at rekordene kan mangle turer, med lenke til turen. Ellers står antallet som en
  merknad under. 1.1.2027 gjaldt det 2 266 av 5 053 startsteder, fordi om lag 132 000 klubbspor ikke var hentet.
  Svaret lagres et kvarter i `app_kv` i hoveddatabasen (`rec:<eier>:<o|v>:<steder>:<år>`). Er klubbdatabasen opptatt
  (bokmerket henter), sendes det sist lagrede med `stale`, og kortet sier fra hvilket tidspunkt rekordene er. Feiler det
  helt, står en advarsel øverst i kortet om at bare turene i Flylogg er med, med «Prøv igjen», og siden prøver selv én
  gang til etter et halvt minutt.
- Tallene øverst på Statistikk: turer, flytid, piloter og siste tur. Lengste tur og distanse står bare i rekordene.
- Firkanten (`quadOf` i `public/js/analysis.js`): lukket rute med fire vendepunkter, lukket som trekantene (høyst 20 %
  åpen), hver side minst 15 % av omkretsen og hvert hjørne et ekte hjørne (omvei minst 5 %). Den teller bare når den er
  lengre enn den beste flate trekanten. Ikke med i poengreglene (XContest og Leonardo har den ikke).
- «Samtidig» i «Alle turer herfra»: hvor mange andre som var i lufta herfra samme dag med overlappende tid fra start til
  landing, med lenke til dagen. Turer uten klokkeslett telles ikke.
- Filtrene på Flysteder, som på flystedssiden: vindretning (flere kan velges), kategori (PG, SPG, PPG, hang, vinsj) og
  nivå («PP3 og lavere»), med «Nullstill filtre». Under navnet i lista står hovedretningene (sterke) og de mulige
  (dempet), nivået, gangtiden og antall farer. Sammendraget kommer fra `GET /api/sitetext/list` (`siteSummaryOf` i
  `src/sitetext.js`, bare retninger, kategorier, nivå, antall farer og gangruten). Egne steder har retningene fra appen de
  kom fra. Steder uten opplysningen er borte mens filteret er på, og det står over lista.
- «Bare steder som kan passe nå» på Flysteder: svaret fra Været for stedene i registeret (`GET /api/sitewx/now?sites=`,
  RPC `WxApi.takeoffsNow`, høyst 100), samme regel som «Kan det passe nå?» på stedssiden, men bare fra varselet Været har
  lagret (høyst seks timer gammelt), så lista aldri henter varsler. Hentes første gang filteret slås på, og merket
  («Kan passe nå», «Usikkert nå», «Passer ikke nå», «Ikke flytid nå») står da under navnet. Steder uten lagret varsel er
  borte mens filteret er på.
- Info for flysteder fra startstedsregisteret (`register`) er bygd i den rekkefølgen en pilot trenger:
  1. Toppen: oversiktsbildet bak navnet (når registeret har et), området, nøkkelfaktaene (høyde, høydeforskjell til
     landing, kategorier, sesong) og en vindrose for hele stedet (grønn best, gul mulig). Fanene Info og Statistikk
     står som en bryter til venstre, og på samme linje, etter en delestrek, lenker som hopper til delene på Info (de
     ruller sidelengs på mobil og er borte under Statistikk). Raden følger med når man ruller, og delen man står i er
     markert.
  2. Ingressen, så to kolonner på PC (én kolonne på mobil, i rekkefølgen under). Til venstre «Vinden nå – kan det
     passe?» (værstasjonene og webkameraene ved stedet og varselet), så «Start og landing»: et stort kart med
     forklaring under (startene S1, S2 … med vindretningene som sektorer, grønn best, gul mulig, grå ikke egnet;
     landingene L1 …, parkeringene P og gangrutene i hver sin farge; merker som ville ligget oppå hverandre, flyttes ut
     i en ring med en strek tilbake), hver start med en liten vindrose, kategoriene, når sola står på starten i dag
     (`js/sun.js`) og teksten, startene per vindretning, glidet til landing og landingene.
     På brede skjermer (fra 1200 px) står kartet til høyre for start, landing og adkomsten og blir stående mens man
     ruller. Peker man på en start, en landing eller parkeringen i lista (eller går dit med tastaturet), blir merket
     stort og oransje på kartet, og for en start blir retningene tydelige og de andre dempet; et trykk (også på mobil)
     viser stedet på kartet. Stasjonene under «Vinden nå» ser ut som «Favoritter nå» på I dag:
     en skive med stedets startretninger og pila, navnet med retning, temperatur og alder, og vind og kast til høyre.
  3. Til høyre (på mobil rett etter «Vinden nå»): «Før du starter» med hele teksten for hver fare og luftrommet over
     starten som en tegning sett fra siden, så Bilder og «Flyaktivitet» (antall turer herfra, piloter, siste tur og de
     siste dagene med turer, med lenke til Statistikk).
  4. «Adkomst»: parkeringen, gangrutene (G, G1 …) med navn, lengde, høydemeter, gangtid, høydeprofil (dra langs den,
     eller bruk piltastene, for avstand, høyde og stigning der, med et merke på samme sted på kartet; bratte biter over
     25 % i rødt) og GPX til nedlasting, faktaene om veien opp og veibeskrivelse til hver parkering.
  5. Alle bildene fra registeret (høyst 8), og datoene for beskrivelsen.
  6. «Lenker»: lenkene fra beskrivelsen (vær, mer om stedet) i gruppene derfra, bare https og aldri til registeret selv
     eller startstedet hos kilden (`links` i `src/sitetext.js`). Så «Meld fra om endring», som åpner den felles
     «Meld fra» i menyen med stedets navn fylt inn (`openReport(me, { text, kind })` fra fellespakken i Konto).
  Veibeskrivelsen til parkeringen er én knapp under Adkomst: Apple Kart på iPhone og iPad, ellers Google Maps.
  «Flyaktivitet» viser antall turer herfra, piloter og siste tur, de tre siste dagene med turer og én knapp til
  Statistikk.
  Samme mal for alle steder. Mangler noe, sier delen det («Ingen farer er beskrevet for dette stedet ennå. Det betyr
  ikke at stedet er trygt …», «Landingen er ikke beskrevet ennå», «Ikke beskrevet ennå» i adkomsten), og siden finner
  aldri på farer, regler eller landing. Tekst som bare sier at beskrivelsen mangler, vises ikke som innhold.
  Siden lenker ikke til registeret og nevner det ikke (eieren har laget begge). Teksten redigeres bare i registeret. Workeren leser sidene (`src/sitetext.js`, beslutning 0034): høyst 20 sider i timen og hver side én gang i
  døgnet, lagret i tabellen `site_texts`. Har en side ikke stedsdataene eller ingressen, er oppbygningen endret: den
  siste gode teksten blir stående, og jobben `sitetext` feiler på Status. `GET /api/sitetext?site=<id>` gir teksten, og
  `GET /api/sitetext/img/<fil>.webp` bildene og `GET /api/sitetext/gpx?site=<id>&n=<nr>` GPX-filene, gjennom Workeren
  fordi siden bare viser bilder fra egen opprinnelse og ikke lenker ut til registeret. Bildene vaskes for metadata
  (fotograf, rettigheter, kamera, miniatyrbilde) med `src/metaclean.js`, og GPX-filene lages på nytt med bare punktene,
  høyden og navnet på ruta (`routeGPX` i `src/tracktext.js`): ingen tider, forfattere, enheter eller kommentarer.
  Vær, luftrom og turer tas ikke fra registeret, de kommer fra Været, luftromstjenesten og Flylogg.
  Starter som ikke er egnet (bare de lista i registeret merker slik), står grå og har ikke merke på kartet. Merker som
  ville ligget oppå hverandre på kartet, flyttes ut i en ring med en strek tilbake til punktet.
- «Nå» øverst på Info: værstasjonene innen 15 km med en måling fra de siste tre timene (vind, kast, retning,
  temperatur og alder, lenke til stasjonen i Været) og webkameraene som hører til stedet. Været velger (RPC
  `takeoffNow` og `cameraImage`, `src/sitewx.js`): kameraene som er koblet for hånd til flystedet i Været (tabellen
  `camera_takeoffs`, med hva kameraet viser, f.eks. «Ser mot …»), så kameraene ved stasjonene på selve starten.
  Aldri et kamera bare fordi det er innen en viss avstand. Hvem som ser på (eier, eller rettighetene og unntakene fra
  Konto, `whoOf`) går med, så private stasjoner og kameraene deres vises for dem som ser dem i Været, og ikke for
  andre. Eiernavn og kreditering for private stasjoner kommer ikke med. Har målingen et kvalitetsflagg fra Været
  (ising, fastfrosset måler), står grunnen i stedet for vinden. `GET /api/sitewx?lat=&lon=&site=&ele=` gir
  `{ stations, cameras }` (uten `site`: stasjonene rundt punktet, og bare kameraer ved stasjoner innen 500 m), og
  `GET /api/sitewx/cam/<id>` bildet gjennom Workeren. Flylogg lagrer ingenting av det. På mobil vises to stasjoner.
  Stasjonene står i to grupper: «På starten» (innen 500 m og 150 m i høyde, startens egne målinger) og «I nærheten»
  (med avstand og høyde).
  Hver stasjon har samme rad som «Favoritter nå» på I dag og samme ring som stasjonskortet i Været: Været regner
  sektorene til stasjonen, fargen (`tone`), hvordan retningen passer (`fit`, «Rett inn») og grunnen når målingen er
  usikker (`flag`), og Flylogg tegner bare (`ringOf` i `src/sitewx.js`, `dialSvg` i `js/app/search.js`). Uten
  sektorer fra Været brukes startretningene til stedet. På den samlede siden åpner et trykk på stasjonen vinduet fra
  Været (`/vaeret/overlay.js`, som på I dag), og peking med mus viser oversikten.
- Bildene på stedssiden (stedsbildene og kamerabildene) åpnes i ett felles vindu. Man blar i bildene i samme gruppe
  med sveip på mobil, piltastene eller knappene på PC, med «2 / 5» under bildet. Bildet fyller vinduet. Stedsbildene og toppbildet
  har alle størrelsene fra registeret (400–2400 px, `set` i `src/sitetext.js`) i `srcset`, så nettleseren henter den
  som passer: små på siden og på mobil, store i fullskjerm. Flylogg lagrer ingen egne kopier. Trykk på bildet, ✕ eller Esc lukker.
- «Kan det passe nå?» under «Nå» på Info: varselet de neste to døgnene mot startretningene, time for time i dagslys
  mellom 10 og 18. Været vurderer med samme regel som Flyvær (RPC `takeoffFit`, beslutning 0020 i wx), og bare id-en
  til stedet sendes dit (`GET /api/sitewx/fit?site=<id>`, `src/sitewx.js`, som bare slipper gjennom kjente koder og
  tall). Siden viser «Kan passe», «Kan være vanskelig» eller «Passer trolig ikke» med tidsrom, vind og grunnen, en
  timestripe og hvordan regelen vurderer (`public/js/sitefit.js`). Har brukeren klubbsporene for stedet (minst 20 starter),
  står det hvor stor andel av startene som gikk mot retningen i varselet; startretningen sendes aldri til Været. Aldri
  «trygt»: vind i høyden, byger, turbulens og ising er ikke med, og det står på kortet. Egne startsteder får kortet
  når de har retninger: fra appen stedet kom fra, ellers fra klubbsporene (minst 20 starter, sektorer med minst 10 % av
  startene). Da sendes posisjonen (rundet til ca. 10 m), høyden og retningene til Været (RPC `positionFit`), som bruker
  varselet fra nærmeste punkt innen 10 km og ikke lagrer posisjonen. Kortet sier hvor langt unna punktet er og hvor
  retningene kommer fra. Mangler retningene, sier kortet det.
  Under «Slik vurderes det» står hvor ofte svaret kvelden før har truffet til nå, summert for alle flystedene: dager med
  «kan passe» og hvor mange av dem som hadde målt sterk vind, og hvor mange flydager som fikk «passer trolig ikke».
  Fasiten er antall piloter per flysted og dag, sendt én gang i døgnet (`fitDaysJob`, beslutning 0030).
- Veien andre veien: Været viser startstedet øverst på stasjonssiden med lenke til Info på stedssiden. Regelen er felles:
  en stasjon hører til et startsted når hovedstarten ligger innen 500 m i luftlinje og høyden skiller høyst 150 m (når
  begge er kjent). Været spør over bindingen (RPC `FlightsAccess.launchesNear(lat, lon, km, ele)`, `src/sitewx.js`) og
  får bare id, navn, posisjon og høyde fra registeret, høyst tre, nærmest først.
- Flyvær i Været starter i området til klubben din: Været spør `FlightsAccess.clubArea(email)` (`src/clubarea.js`) og får
  kortnavnet på klubben og hovedstarten i registeret som klubbens turer oftest er fløyet fra (bare turer delt med klubben
  eller alle, minst tre), eller null. Ingen turer, tall eller andre piloter går ut, og Været lagrer det ikke.
- Flyvær i Været bruker retningene fra startstedene: Været spør `FlightsAccess.launchSectors()` (`src/launchsectors.js`)
  og får sektorene per startsted ut fra startene i teksten om stedet (god eller mulig, 45° per retning; «ikke egnet»
  tas ikke med). En værstasjon på starten (innen 500 m og 150 m høyde) uten egne sektorer får sektorene til stedet.
  Ingen tekst, turer eller piloter går ut.
- Har registeret lite tekst om stedet (ingen farer og ingen tekst om starten), eller ikke noe om det i det hele tatt,
  vises beskrivelsen og stedsrekorden fra startstedsdatabasen (`GET /api/flsites?start=`) under «Beskrivelse», merket
  med at brukerne hos kilden har skrevet den. Startstedene finnes fra lenkene på siden i registeret, koblingen under
  klubbpiloter og eget flysted. Siden for et startsted som ikke er koblet (`#/flysted/fl-<id>`), viser den også.
- Avsnitt i den beskrivelsen som gjelder sikkerhet (stengt landing, oppsagt avtale, restriksjonsområder, krav til nivå)
  løftes fram i «Viktig fra beskrivelsen» øverst i kortet og under «Før du starter». Bare avsnitt som står i teksten,
  høyst fem, aldri noe siden finner på (`flWarnings` i `public/js/app/search.js`).
- Egen tekst for startstedene uten tekst i registeret ([beslutning 0048](decisions/0048-egen-tekst-for-startstedene.md),
  `src/fltext.js`): beskrivelsen skrives om maskinelt til samme felt som registeret og kontrolleres mot originalen (tall,
  stengt landing, nivåkrav, luftrom, ingen telefonnumre eller lenker). Bare det som er spesielt for stedet tas med, ikke
  den felles radiofrekvensen eller utløpte midlertidige opplysninger (de føres i `dropped`, som ikke vises). Svaret rettes til riktig form før kontrollen (tekst der det skal være liste), og kontrollen stopper også den felles radiofrekvensen og tekst som ikke er på norsk. Nivåkrav og
  høyde står som merker øverst. `GET /api/sitetext/fl?start=` gir den godkjente teksten. Nederst står «Opprettet» og
  «Sist oppdatert» fra kilden, og «Kvalitetssjekket» når Admin har merket den, ellers at teksten er skrevet maskinelt.
- Fanen «Kilde» (bare Admin, `?fane=kilde`): originalen uendret, de tidligere versjonene med hva som er endret, om den
  egne teksten er godkjent, og knappen «Merk som kvalitetssjekket» (`GET /api/sitetext/fl/source`,
  `POST /api/sitetext/fl/check`). Versjonene lagres i `fl_text_versions` bare når originalen faktisk endres.
- Jobben `fltext` (hver time): nye versjoner, så en prøve hvis den er bestilt (`app_kv 'fltext_trial'` { keys, models } →
  `fl_text_trial`, høyst 2 dollar i måneden), ellers noen omskrivinger innenfor taket (`app_kv 'fltext'` { on, model,
  per_run, max_month_usd, countries }, av som standard). Forbruket i `fltext_usage` og til Status (`fltext`).
  Nøkkelen er `FLTEXT_KEY`, ellers `ASK_KEY`.
- Har du hentet klubbpiloter, teller Statistikk på flystedet også klubbturene: turene fra startstedene hos kilden som er
  koblet til flystedet, fra alle piloter (`GET /api/ext/flights?start=`, høyst 20 startsteder), er med i tallene, i
  turer per måned og under «Alle» i «Alle turer herfra», nyeste først, med lenke til turen og piloten. «Mine» viser bare
  dine, og «Klubb» bare klubbturene. En klubbtur som også er en tur i Flylogg (samme tur-ID hos kilden), telles én gang. Lista viser 100 om gangen.
  Høyst de 5 000 nyeste klubbturene hentes. Blir lista kortet ned (`limited` i svaret), sier merknaden over statistikken
  at eldre klubbturer ikke er med i tallene. Et startsted hos kilden som ikke er koblet til et flysted, har sin egen side
  (`#/flysted/fl-<start-id>`) med de samme turene. Tallene øverst der (turer, piloter, flytid og lengste tur) gjelder
  alle turene herfra (`?totals=1`, regnet ut i databasen), og lista heter «De 5 000 nyeste turene herfra» når den er
  kortet ned. Er det koblet, går den adressen til flystedet.
- «Hvem» på Flysteder (bare når du har hentet klubbpiloter): Meg, Alle klubbpiloter, én klubb eller én pilot. Adressen
  er `#/flysteder?klubb=<id>`, `?pilot=fl-<id>` eller `?alle=1`. Tallene kommer fra `GET /api/ext/site-stats` (starter,
  eventuelt bare for ett år med `?year=`,
  piloter, timer og siste tur per startsted hos kilden, uten skjulte piloter, unntatt når én pilot er valgt).
  Summene er lagret per pilot (`ext_pilots.sums` og `ext_pilot_sites`), så sidene ikke leser alle turene hver gang. Når
  turer eller spor endres, får pilotene det gjelder, `stale = 1`, og de gamle summene vises til de er regnet ut på nytt.
  Et oppslag (Piloter, Vinger, Klubb, Flysteder) bruker høyst 1,5 s på slike piloter, og den faste jobben «trackstats» tar resten hvert minutt (høyst 20 s),
  så sidene ikke venter mens bokmerket lagrer tusenvis av spor. Pilotsiden (`?id=`) regner bare ut den ene piloten.
  Piloter uten summer (nye, eller slått sammen) regnes alltid ut før svaret. Bare radene i
  `ext_pilot_sites` der et tall er endret, skrives, så analysen av sporene ikke skriver alle startstedene på nytt. Utvalg på år eller
  klasse telles opp direkte. Mange piloter regnes ut i små bolker
  (høyst 25 piloter og 3000 turer) med pauser, fordi databasen avviser oppslag når den får
  for mye arbeid på kort tid. Da svarer API-et 503, og appen prøver oppslaget to ganger til.
  Et startsted innen 400 m fra et kjent flysted telles der. Ellers vises det som eget sted merket med kilden, med
  posisjonen fra flystedsdatabasen eller fra sporene. Startsteder uten posisjon står under tabellen.
- Statistikken øverst på Klubbpiloter (startsteder per måned og år, år og land) regnes ut av serveren
  (`GET /api/ext/club-stats`, `src/clubstats.js`) fra turene talt opp per pilot, startsted, klasse og måned
  (`ext_pilots.months`). De regnes ut sammen med summene, så alle turene er med uansett hvor mange klubben har.
- Klubbpiloter har søk i pilotlista (også navnene på sammenslåtte kontoer) og en lenke til flystedene på kartet.
  Pilotsiden viser de mest brukte startstedene til piloten og lenker til kartet.
- Er klubbpiloten samme person som en bruker i Flylogg (koblet av eieren, eller din egen konto hos kilden), er det én
  pilotside med fanene «I Flylogg» (`#/piloter/<bruker>`) og «Alle turene» (`#/klubbpiloter/fl-<id>`), i stedet for to
  sider med en knapp mellom (29.12.2026). Fanene vises bare når koblingen finnes og du kan se begge.
- Turene på pilotsiden for en klubbpilot har samme oppsett som Turer i menyen: dato og klokkeslett, gren som merke,
  flysted med lenke, vinge, tid, starter, km og «Samtidig», og hele raden går til turen. Synlighet, redigering og hull er
  bare for egne turer og står ikke der (eierens valg 29.12.2026). «Samtidig» er antall andre piloter i lufta på samme sted
  samtidig, med samme regel og samme ene kall (`/ext/times`) for hele lista som i Turer (`airTogether` i
  `public/js/app/overview.js`). Tabellen vises først, og tallene fylles inn når svaret kommer.
- Pilotsiden er bygd likt for brukere og klubbpiloter: tallene øverst (turer, flytid, distanse, lengste tur), så Per år
  og Startsteder, så flytimer og vinger, og turene nederst.
- Vingen kan åpnes der den står (Turer, turen, pilotsiden, Utstyr): navnet lenker til modellen i vingeregisteret
  (`#/vinger/<id>`, Klubb › Vinger), som startsteder og piloter. Vingene på pilotsiden og under Utstyr viser første og
  siste tur med lenke, og skrivemåter av samme modell står som én rad. Egne vinger har modellen fra Utstyr; vingeteksten fra
  kilden kobles på serveren (`GET /api/wings/models?name=`, høyst 50 om gangen, `matchGliders` i `js/app/wings.js`).
  En tekst som ikke kan kobles, står uten lenke. Lenken har med piloten eller den egne vingen, så modellsiden viser vingen i fargene til den.
- «Startsteder gjennom året» kan vises per måned eller per år (de siste 15 årene med turer). «År og land» viser starter
  per land og år, og piloter og timer per år. Landnavnene (`FL_COUNTRY`) er kontrollert mot posisjonen til
  startstedene i flystedsdatabasen (alle land med navngitte startsteder der, desember 2026). Andre land vises som
  «Land <id>», og turer uten både startsted og land som «Ukjent land».
- Øverst i Dagsvisning står forrige dag, Kalender og neste dag på én linje (på mobil «Forrige» og «Neste»). Flysted,
  område, klubb, pilot, dato og Samlinger står under «Utvalg», som er åpent på PC og lukket på mobil, med antall valg
  som er i bruk.
- Dagsvisningen åpner den siste dagen med spor. «Kalender» viser en måned der dagene med turer er uthevet (egne
  turer sterkt, bare klubbturer svakere), og « » hopper til forrige eller neste måned med turer. ← → går mellom dager
  med turer, også dager med bare klubbspor. Den viser også klubbpiloter
  fra kilden med lagret spor samme dag, fra alle startsteder, bare for den som har hentet dem.
- I lista over pilotene i Dagsvisning går navnet til piloten og startstedet til flystedet (`#/flysted/<id>`). En
  klubbtur som ikke er nær et flysted i Flylogg, går til startstedet hos kilden (`#/flysted/fl-<id>`). Det samme
  gjelder startstedet på en klubbtur.
- Flere steder lenker videre: datoen på turen går til dagen i Dagsvisning, startstedene fra registeret i lista og på
  kartet under Flysteder går til flystedet i Flylogg (`#/flysted/fl-<id>?fane=info`), og «Mest brukte startsteder» på
  pilotprofilen går til flystedet. Værstasjonene under «Målt ved værstasjonene» på turen og i dagsforslaget går til
  stasjonen i Været.
- Filtrene på Turer står i adressen (`#/turer?fy=2026&fs=…`), og fanen på flystedet (`?fane=info` eller
  `?fane=statistikk`), så de kan deles og står igjen når siden lastes på nytt. Det etter `#` sendes aldri til serveren.
- En pilot som ikke viser statistikken sin for deg, gir en forklaring med vei til turene. Svarer ikke serveren, kan det
  prøves igjen.
- Utvalg i dagsvisningen: område, klubb, pilot og flysted. Et område er turer som tok av innen 40 km fra hverandre,
  og heter etter flystedet med flest turer der. Som standard vises området der du fløy, ellers det med flest turer.
  «Alle områder» viser alle stedene. Utvalget står i adressen (`?omr=`, `?klubb=`, `?pilot=`), og klubb og pilot
  følger med når du går til neste eller forrige dag.
- Ligger områdene mer enn 300 km fra hverandre (f.eks. i forskjellige land), viser 3D bare områdene innen 150 km fra
  ett av dem: der piloten du følger tok av, ellers ditt eget eller det med flest turer. Det står over 3D-kartet.
  Følger du en pilot et annet sted, bygges 3D der. Kartet viser alle, og zoomer til området når du følger en pilot.
- Et klikk på en pilot som ikke er i lufta nå, hopper til avgangen og følger piloten.
- Topokartet i 2D (turen, dagsvisningen, klubben og flystedene) er `tiles.topo` innenfor området i oppsettet og `tiles.base` ellers. Fliser
  langt fra området hentes bare fra `tiles.base`. Topofliser er gjennomsiktige utenfor området, så der en flis har
  hull (Sverige, Finland, havet eller resten av verden når man zoomer ut), legges `tiles.base` under. Inne i området
  hentes hver flis bare fra `tiles.topo`. Flyfoto (`tiles.sat`) dekker hele verden.
- Alle kartene har samme oppsett som kartet i Været (`standardLayers` i `public/js/app/layers.js`): én knapp «Lag»
  (samme ikon som «Lag og filtre» i Været) som åpner et panel med Bakgrunn (Kart eller Flyfoto), Vis (kartets egne lag)
  og Luftrom (hentet for utsnittet når det slås på), som knapper av og på. På smal skjerm kommer panelet opp nedenfra.
  Trykk på kartet, krysset eller Esc lukker det. Alle kartene har fullskjerm.
  Velg av startsted (Startsteder) har i tillegg relieff og verdenskart.
- I mørkt tema blir topokartet og verdenskartet mørke (fargene snus med et CSS-filter på lag med klassen
  `topo-tiles`): mørk bakgrunn, lys tekst, mørkt vann og skog. Flyfoto og relieff beholder fargene og dempes bare litt.
  Krediteringen nederst får «farger snudd i mørk visning» så lenge et slikt lag vises (lisensen krever at endringer
  nevnes). Været bruker det samme filteret.
- Tabellrader settes alltid inn som hele tabeller: DOMPurify fjerner `<tr>` som står alene.
- Trusted Types sender all HTML gjennom DOMPurify (`public/js/security.js`), som også fjerner `action` og `formaction`: skjemaene i malene sendes alltid med JavaScript, så et skjema i tekst som slapp gjennom, kan ikke sende noe.

## Vær og vind på turene

- Modellvær fra værarkivet (reanalysen, beslutning 0021) hentes og lagres av værtjenesten (hofstadnet/wx, binding
  `WX`, beslutning 0025) per rute på 0,1° og dag, med timene 6 til 21 lokal tid: vind i 10 og 100 m med retning, vindkast, temperatur, duggpunkt, lavt
  skydekke, solinnstråling og nedbør. Egne turer og klubbturer på samme rute og dag deler raden.
- Den faste jobben «weather» (hver time) går gjennom nye turer etter rowid (markørene `wx:own` og `wx:ext` i `app_kv`)
  og legger dagene i køen hos værtjenesten (`queueModelDays`). En tur som endres, beholder rowid, så jobben går også gjennom alle
  turene på nytt, 20 000 om gangen (`wx:own:s` og `wx:ext:s`), og begynner forfra tidligst et døgn etter forrige runde.
  Da får også turer som får posisjon, dato eller analyse av sporet senere, vær. Posisjonen for egne turer er avgangen i
  sporet (`stats.to`), startstedet hos kilden (`extRef.startId`, så turer uten spor også får vær), ellers landingen.
  For klubbturer er det avgangen i analysen av sporet (`ext_track_stats`), startstedet i registeret (`fl_sites`,
  `fl_nocoord`), ellers første punkt i sporet. Værtjenesten henter køen én gang i timen. Arkivet er omtrent fem dager
  etter, så dager nyere enn seks dager venter.
- Dagene som ble hentet her før (`wx_days`) og køen (`wx_need`), flyttes til værtjenesten av den samme jobben, 10 000
  dager per kjøring (markøren `wx:moved`). Til flyttingen er ferdig, viser API-et også dagene som ennå ligger her.
  Tabellene slettes i en senere endring.
- Tursiden viser «Værmodellen ved avgang» i kortet «Vind og vær» (`GET /api/wx?lat=&lon=&date=&hour=`): vind i 10 og 100 m,
  kast, temperatur, anslått skybase (125 m per grad mellom temperatur og duggpunkt), lavt skydekke, sol og nedbør for
  timen turen startet. API-et svarer bare når brukeren kan se en tur den dagen nær ruta (egne, delt med alle eller med
  klubben, avgangen innen 0,15° eller landingen innen 1,5°), ellers 404, så det ikke røper hvor andre har fløyet.
  Mangler dagen, settes den først i køen, høyst 200 nye dager per
  bruker i døgnet (`wx:new` i `app_kv`, som begynner på nytt hver dag). «Hent modellvarsel» viser fortsatt varselet med
  trykkflater for hele turen, men lagrer ingenting.
- Vinden du oppgir på turen, er tall: «Vind fra» (åtte retninger, lagret i grader i `windFrom`) og «Vindstyrke» i m/s
  (`windMs`, 0 til 40), med «Vind, merknad» som fritekst (`wind`). Serveren godtar bare hele grader under 360.

### Værvarsel og det som var varslet

Beslutning 0023. Koden er i `src/forecast.js`.

- `GET /api/forecast?lat=&lon=&date=&hour=` (innlogget) gir varselet for ruta på 0,1° og dagen, fra i dag til seks døgn
  fram: timene 6 til 21 (lokal tid) med vind og kast i 10 m, temperatur, duggpunkt, skydekke, lavt skydekke og nedbør fra
  bakkemodellen (`server.forecast.surface`, høydemodellen der den mangler), og vind i 850 og 700 hPa, grenselag, CAPE, løftet indeks og
  frysegrense fra høydemodellen (`server.forecast.upper`). `hours` er timene med lesbare navn (`wind10`, `dir10`, `gust`, `wind850`, `dir850`, `base` og
  `top` i moh, `precip`, `lowCloud` …), `hour` tallene for én time, og `sum` det høyeste kl. 11–17. Andre moduler bruker
  `forecastFor(env, lat, lon, date)`.
- Termikktoppen (`top`, moh) regnes ut som i en sounding: luft fra bakken i modellen stiger tørradiabatisk til den ikke er
  varmere enn temperaturen i trykkflatene (1000 til 600 hPa), og aldri over skybasen (125 m per grad, `cu` når skybasen
  er taket). Grenselaget vises, men er ikke termikktoppen: på Sollifjellet lå det rundt 1 000 m over det som ble fløyet.
- Varselet lagres i `wx_fc` per rute, dag og ledetid (`lead`: døgn før dagen, i lokal tid), og brukes på nytt i tre timer.
  Høyst 100 nye kall per bruker i døgnet (`fc:new` i `app_kv`).
- Den faste jobben «forecast» (hver time, gjør noe fra kl. 20 lokal tid til midnatt, til den har lyktes) lagrer varselet
  for i morgen for de 25 rutene med flest dager med modellvær i værtjenesten (`busyCells`) de siste tre årene (`fc:day`
  i `app_kv`), så det som var varslet kvelden før finnes for dagene det flys. Svarer ikke værtjenesten, eller mangler
  den `busyCells`, brukes `wx_days` i hoveddatabasen.
- Dager som kan klaffe (beslutning 0030): én gang i døgnet sender jobben «klaff» et sammendrag per startsted og dag
  fra klubbturene til værtjenesten (`WxApi.importFlyDays`): antall piloter, lengste tur og høyeste termikktopp, uten
  navn eller id. Værtjenesten lærer av det hvordan varselet så ut på gode dager, og viser poeng for de neste dagene
  til eieren. Stedene står i `KLAFF_SITES` i `src/klaff.js`: Kråbøl, Sollifjellet, Bjerkvik og fire av de mest brukte. Mangler metoden hos værtjenesten, venter jobben.
- Tursiden viser «Varslet kvelden før» under «Værmodellen ved avgang» når varselet for dagen er lagret: anslått
  termikktopp, vind, kast, vind i 850 hPa, grenselag og CAPE, mot høyeste punkt og øverste termikktopp på turen.

## Målt skybase og temperaturfall

Beslutning 0026. Koden er i `src/stations.js`.

- `GET /api/stations?lat=&lon=[&at=]` (innloggede) spør værtjenesten over bindingen (RPC `lapse`) om målingene rundt
  punktet ved tidspunktet, og gir svaret videre med bare feltene i skjemaet: skybasen (`base_m`, moh, fra duggpunktet på
  en offisiell stasjon i dalen, `base_station`), og temperaturfallet (`lapse_c_per_km`, `air`) mellom en lav og en høy
  stasjon (`low`, `high`). Ingen målinger gir `{ none: true }`, og uten værtjenesten `{ none: true, down: true }`.
- Tursiden viser «Målt ved værstasjonene» under varselet, ved toppen av den høyeste termikken: målt skybase mot høyeste
  punkt, og temperaturfallet med stasjonene det er målt mellom.
- Forslagene for i dag på `#/oppgaver` viser «Målt nå ved stasjonene» under forslagene, som kontroll av varselet.
- Prøven mot Kråbøl 2024–2026 (58 dager): målt skybase traff beste høyde innen 300 m på 30–33 dager, varselet på 21.
  Temperaturfallet sa lite. Detaljene står i beslutningsnotatet.

## Været før og under turen

Koden er i `src/tripwx.js` (serveren) og `public/js/tripwx.js` (radene og oppsummeringen).

- `GET /api/tripwx?lat=&lon=&from=&to=[&ele=]` (innloggede) spør værtjenesten over bindingen (RPC `stationsNear` og
  `hours`) om timeverdiene ved stasjonene innen 20 km fra avgangen, fra timen tre timer før avgang (`from`) til timen
  etter landing (`to`, høyst 12 timer etter `from`). Bare posisjon, tidsrom og høyden på startstedet sendes, aldri hvem
  som spør eller hvilken tur det er. Svaret har høyst tre stasjoner med målinger, nærmest først, og en stasjon på høyde
  med startstedet (innen 300 m, `level`) når en slik har målinger. Uten værtjenesten `{ stations: [], down: true }`.
- Tursiden viser «Målt før og under turen» øverst under «Vind og vær»: en kort oppsummering for den nærmeste
  stasjonen (vind og kast ved avgang, timene før, om vinden økte, avtok eller dreide, høyeste vind og kast under turen),
  og en tabell per stasjon med middelvind, kast, retning og temperatur time for time. Timene i lufta er uthevet.
- Turer uten spor eller klokkeslett spør ikke, og uten målinger vises ingenting: det er ingen beskjed om at noe mangler.
- Varselet som forelå (`Varslet kvelden før`), modellværet og målt skybase står under, som før.

## Oppgaver for lokal flying

- `#/oppgaver` (under «Meg» i menyen) har oppgaver som i en konkurranse: avgang, start (SSS), vendepunkter og mål,
  hver med en sylinder. Rollene følger av rekkefølgen: første punkt er avgangen (kan slås av), neste er start, siste er
  mål, og resten er vendepunkter. Målet er også slutten på tidtakingen (ESS), med mindre «Tiden stopper ved nest siste
  punkt» er krysset av: da er nest siste punkt ESS og mål en egen sylinder etterpå, som i konkurranser. Logikken ligger
  i `public/js/tasks.js`, uten DOM.
- Punktene heter som i konkurranser og flyappene: TAKEOFF, SSS, TP1, TP2 …, ESS og GOAL (`Tasks.labels`). Et punkt uten
  eget navn får kortnavnet, også i fila og QR-koden, så det følger rollen når punktene flyttes. Navn som Flylogg laget
  før («Punkt 3») og kortnavn lest inn fra en fil regnes som uten navn. Siden forklarer kortnavnene under tabellen.
- Siden er laget for mobil og PC på samme måte: navn, startåpning og frist øverst, resten under «Flere valg», og så
  kartet. Et trykk på kartet setter inn et punkt der det gjør veien kortest (mellom to punkter når det ligger mellom
  dem, ellers som nytt mål). Kjente start- og landingssteder innen 40 km (prikkene) kan også trykkes på. Merkene kan dras
  for å flytte punktet, og et trykk på et merke (eller kortnavnet i tabellen) åpner et panel under kartet med navn,
  radius med ett trykk (100 m til 5 km, eller et tall fra 50 m til 50 km), flytt før/etter og slett. Punkter på samme
  sted (TAKEOFF og SSS) får merkene under hverandre. Endringer lagres av seg selv etter et øyeblikk, så snart oppgaven
  har start og mål; uten det spør siden før den forlates. Siden
  viser den optimerte lengden fra kanten av startsylinderen til kanten av målet, som i XCTrack, og for hvert punkt
  etappen og summen langs den veien, og beregnet klokkeslett ut fra startåpning og en valgt fart (standard 20 km/t).
  Punktene har nummeret sitt på kartet. På skjermer fra 1400 px står kartet til venstre og punktene til høyre; på
  mobil skjules etappe, sum og klokkeslett, og linja over tabellen viser lengden og tiden.
- En oppgave kan leses inn fra en `.xctsk`-fil (XCTrack versjon 1 og 2, også teksten fra en QR-kode med `XCTSK:` eller
  `XCTSKZ:`). Punkter før start ut over avgangen tas ikke med.
- «Vis QR-kode» viser oppgaven som QR-kode i XCTracks format versjon 2 (`XCTSK:` og JSON, koordinatene med Googles
  polyline-koding), tegnet på et lerret med biblioteket `qrcode-generator`. «Last ned .xctsk» gir fila i versjon 1.
  Startåpning og frist er norsk tid den dagen fila lages, skrevet som UTC. Starten kan settes til «ut av» eller «inn i»
  sylinderen; automatisk er den «ut av» når avgangen ligger inne i den, ellers «inn i». ESS får typen ESS i fila og
  `t: 3` i QR-koden. Målet er alltid en sylinder. Retning og ESS leses også inn fra filer og QR-koder.
- Scoring (`Tasks.score`, versjon i `SCORE_VERSION`): hver kryssing av kanten på startsylinderen er en mulig start, og
  sporet følges vendepunkt for vendepunkt (et linjestykke som går gjennom sylinderen teller, så glisne spor ikke mister
  punkter). Tiden går fra start til ESS, og farten regnes over fartsetappen (den optimerte veien fra start til ESS,
  regnet for seg), men forsøket er bare i mål når også målet er tatt. Det beste forsøket gjelder: i mål på kortest tid,
  ellers flest punkter og lengst distanse. Distansen er den
  optimerte veien minus det som står igjen fra det beste punktet mot neste vendepunkt. Høyde og frister sjekkes ikke.
- Tursiden viser kortet «Oppgaver» for egne turer med spor når en oppgave starter innen 5 km fra avgangen, med
  resultatet og beste tid fra før. Resultatet lagres på oppgaven. «Finn forsøk i turene mine» på oppgaven scorer de
  siste 100 egne turene med spor som tok av innen 5 km.
- Oppgavene lagres under nøkkelen `tasks` i `kv` (høyst 200 oppgaver, 25 punkter og 200 forsøk per oppgave), og bare
  eieren ser dem. Serveren godtar bare kjente felt med type og lengde (`src/tasks.js`), og de er ikke med i `/api/v1`
  eller `/api/mcp`. De er med i sikkerhetskopien sammen med resten av `kv`.
- «Forslag for dagen» (`Tasks.suggest`) gir tre oppgaver, enkel, middels og vanskelig, for et av startstedene dine i
  dag, i morgen eller overmorgen, ut fra værvarselet (`GET /api/forecast`, timene 9 til 19) og turene dine derfra
  ([beslutning 0024](decisions/0024-oppgaver-i-xctrack-formatet.md)):
  - En time er flybar med høyst 6 m/s ved bakken, kast høyst 9 m/s og høyst 5 m/s over middelvinden, høyst 10 m/s i
    850 hPa, under 0,2 mm nedbør, under 75 % lavt skydekke og skybase minst 300 m over start (`Tasks.WX`). Den lengste
    sammenhengende tiden er vinduet, og det må være minst to timer. Ellers kommer ingen forslag, bare grunnene.
  - Middels krever tre timer og skybase 500 m over start. Vanskelig krever fire timer, 800 m, kast høyst 7 m/s og høyst
    7 m/s i høyden.
  - Lengden kommer fra XC-distansen på turene dine fra stedet (60 % av medianen for enkel, medianen for middels, 90-persentilen
    eller 1,5 ganger medianen for vanskelig), justert etter skybasen og lengden på vinduet. Med færre enn tre turer
    brukes 6 og 15 km.
  - Enkel er ut og tilbake mot vinden, middels og vanskelig er trekanter med første ben mot vinden. Nesten vindstille:
    mot stedet med mest termikk i turene. Vendepunktene flyttes til termikk fra turene, eller kjente steder, når de
    ligger nær nok. Målet er landingen til startstedet når den er innen 5 km, ellers tilbake til start.
  - Grenseverdiene er forsiktige og står i koden. Teksten sier at forslagene ikke er en vurdering av om det er trygt.
- Luftrom: kommer fra den felles luftromstjenesten (hofstadnet/airspace, Workeren `hofstadnet-airspace`) over service
  binding `AIRSPACE` ([beslutning 0032](decisions/0032-luftrom-fra-felles-tjeneste.md)). Den henter luftrommet for
  Norge, Sverige og Finland én gang i døgnet og kontrollerer det mot en annen kilde. Er kildene uenige om nedre grense,
  gjelder den laveste. Soner som bare finnes i den andre kilden, vises prikket og merket «ubekreftet, sjekk AIP», også i
  oppgavesjekken, med krediteringen for den kilden (`controlCredit`). Flyloggen henter ikke luftrom selv.
  Oppgavesjekken henter luftrommet i ruter på 1° × 2° som dekker alle punktene, og sjekker hvert linjestykke mot kantene
  til sonene. «Ingen TMA eller CTR» står bare når alle rutene er hentet og tjenesten sier at dekningen er full
  (`coverage`); ellers står det at dekningen er ufullstendig, og hvorfor. Tak over bakken skrives som over bakken.
  `GET /api/airspace/zones?bbox=vest,sør,øst,nord` (høyst 8°) gir sonene i et område, og `?lat=&lon=` taket over et punkt,
  til oppgavene og termikken. `GET /api/airspace?bbox=…` gir sonene som GeoJSON til kartene og 3D (bare soner som
  starter under 6000 m). Svarene har kreditering (`credit`), merknaden om at AIP og NOTAM gjelder (`notice`) og når
  luftrommet ble hentet (`at`). Svarer ikke tjenesten, gir Workeren det siste svaret for samme område (Cache API, høyst
  14 dager) med `stale: true`, og ellers `missing: true`, så siden sier at luftrommet mangler. Soner der kildene er
  uenige om klasse eller nedre grense, er merket (`check`), og siden ber om å sjekke AIP. Geometrien er felles for
  nettleseren og Workeren (`public/js/airspace.js`: `ceilingAt`, `zonesAt`, `exitsAtCeiling`, `alongRoute`).
  Høydene vises med meter i tillegg til fot og FL (rundet til 10, «ca.» for FL).
- Tårn og AFIS (`#/tarn`, lenke fra Flysteder): hvem man ringer før man flyr i en kontrollsone (CTR) eller
  informasjonssone (TIZ). Numrene kommer fra den samme tjenesten, som leser dem fra AIP ved hver utgave og kobler hver
  enhet til sonene den har ansvaret for (RPC `units` og `contacts`). `GET /api/airspace/units?country=NO` gir hele lista
  med omrisset til sonene. Lista er alfabetisk og viser ikke flystedene (søket finner likevel tårnet ved et flysted). Lista vises som kort, tabell eller kart (valget `Kort | Tabell | Kart` huskes i `prefs.towerView`). Kort
  og tabell har de samme feltene i samme rekkefølge: telefon og luftrom (sone, klasse og høyder). Mangler et
  felt, står det. Kartet tegner sonene til hver enhet (trykk gir nummeret) og sonene uten nummer stiplet, med navn, klasse og
  høyder på hver sone når kartet er zoomet inn. Søket over lista
  filtrerer på tårn, type, ICAO, sone og flysted i alle tre visningene, og viser hvor mange som passer. «Kontaktark (PDF)»
  skriver ut en enkel tabell med AIP-utgaven og datoen (`#twsheet`, bare på utskriften), og «Til kontakter (vCard)» laster
  ned en kontaktfil med ett kort per enhet og utgaven i notatet. Begge tar med det søket viser. Soner uten enhet i AIP står for seg, med at nummeret mangler.
  På stedssiden sier kortet «Ring før du flyr» først hvem du ringer (ligger starten i en sone, eller hvor langt det er
  til den nærmeste), så sonene innen 10 km med tårnet og numrene som `tel:`-lenker (`GET /api/airspace/contacts?lat=&lon=&km=`),
  og et lite kart med starten og grensene til sonene (navn, klasse og høyder på hver). I luftromslaget på alle kartene
  gir trykk på en CTR, TIZ, TIA eller ATZ tårnet og numrene for sonen (`zoneContactHtml`, hentet først ved trykket). Kilde og utgave står under. Numre som ikke står i AIP (for eksempel et nummer
  klubben har fått oppgitt), legges i luftromstjenestens oppsett og vises etter AIP-numrene med merkelappen, aldri i
  stedet. Flylogg har ingen egen liste over numre
  (`public/js/app/towers.js`).
- NOTAM: fra den samme tjenesten (RPC `notams`), `GET /api/notams?bbox=…` (høyst 8°). Oppgavesiden viser NOTAM rundt
  oppgaven med når de sist ble oppdatert, i en liste som åpnes, og merknaden og lenken til offisielle NOTAM fra
  tjenesten. Mangler de (`missing`), er de ikke slått på (`available: false`) eller gamle (`stale`), står det, aldri at
  det ikke finnes noen. Lista gjelder neste 48 timer som standard (valg: nå, i dag, i morgen, 7 dager, alle tider, huskes
  i `flights.notamWhen`), NOTAM som gjelder nå, er merket «Aktiv nå», og resten står under «Utenfor tidsrommet».
  Flyloggen lagrer ikke NOTAM.
- Debriefen på tursiden: når du gikk ut av termikken mens det fortsatt steg (innsikten «early»), sjekkes det om
  toppen av termikken lå fra 150 m under til 50 m over taket i kontrollert luftrom der (`exitsAtCeiling`). Da står det at
  luftrommet kan forklare utgangen, med sonen og taket. Termikken kappes ikke ved grensen, og klarering kan gi et annet tak.
- Oppgaven og hvert dagsforslag viser laveste tak i kontrollert luftrom (klasse C og D: TMA, CTA og CTR) langs den
  optimerte ruta, i moh og over start, og restriksjons-, fare- og luftsportsområder ruta går gjennom, som kan være
  aktive. Kartet på oppgaven tegner kontrollert luftrom med heltrukken kant og de andre stiplet. Teksten sier hvor
  luftrommet kommer fra og når det ble hentet, at det kan være ufullstendig, og at AIP og NOTAM gjelder. Kartene viser
  krediteringen i hjørnet når laget Luftrom er på, og kartet over flysteder henter luftrommet for området som vises.

## Konkurranser

- `#/konkurranser` viser kommende paraglidingkonkurranser i hele verden, XC og hike & fly, i liste og på kart, med
  utvalg på region (Norden, Europa, utenfor Europa eller ett land), type, FAI-kategori og kilde, og søk.
- Workeren henter dem hver 6. time (cron i `wrangler.jsonc`, `src/competitions.js`) fra to kilder i oppsettet (`server.competitions`): `paged` (JSON-svaret til
  søkesiden, grenene `paragliding-xc` og `paragliding-hike-fly`) og `embedded` (listen som ligger i en variabel på siden). Kildene har
  ingen offisielle API-er ([beslutning 0010](decisions/0010-konkurranser-fra-uoffisielle-kilder.md)).
- Acro, presisjon, speedflying, hang og «konkurranser» som varer over 45 dager (ligaer, medlemskap) tas ikke med.
  Konkurranser i grenen hike & fly hos `paged`, og navn med hike, bivouac o.l., merkes som hike & fly. Landnavnene vises
  på norsk ut fra ISO-koden.
- Samme konkurranse hos begge kildene (samme startdato, samme land og et felles ord i navn eller sted) vises én gang,
  med lenker til begge og opplysningene fra `paged` først, men posisjonen fra `embedded` (`paged` har av og til et sted med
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

Siden «Utvikling» (fane på Oversikt) oppsummerer egne turer med spor over en periode (siste 12 måneder, i år, i fjor eller alle år) og gir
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
- «Vingenavn som ikke er koblet» står øverst når turer har et vingenavn fra sporfila, men ingen vinge (eldre importer,
  eller valgt bort i gjennomgangen). «Koble» oppretter vingen eller legger navnet til en vinge du har, og setter vingen
  på turene.
- Vinger er dine eller andres (lånt, demo o.l.). Bare dine vinger har «i bruk fra–til», sjekk, logg og påminnelser. Andre vinger kan
  velges på turer, og viser bare turene de er brukt på.
- Bokmerket leser vingelista din hos kilden («Edit my wings») med periodene. Vingene der blir egne, med perioden
  derfra, også når navnet er litt lengre enn det på turene (en størrelse bak, for eksempel). Alle andre vinger blir «andre
  vinger». Lista huskes, så vinger fra senere importer merkes likt. Eierskap du har satt
  selv, endres ikke.
- I «Logg tur» (uten spor) er vingene delt i dine og andre, og «Annen vinge (lånt, demo o.l.)» legger inn en ny
  vinge som ikke havner blant dine egne.
- Glidetallet fra produsenten kan legges inn, men trengs ikke: Utvikling sammenligner med dine egne beste glid.
- «Annet utstyr»: reserve, sele, instrumenter, hjelm, radio. Reserven skal pakkes om hvert halvår, annet sjekkes hvert
  andre år, eller etter intervallet du velger. Utstyret kan endres («Endre»), og har serienummer og en lenke til håndbok
  eller dokumenter (bare `https://`, åpnes uten `Referer`).
- Oppfølging (`public/js/app/gearplan.js`, testene i `tests/unit/gearplan.test.mjs` og `tests/e2e/utstyr.spec.mjs`):
  - Egne vinger i bruk har frist etter dato (`checkMonths`, standard 24) og eventuelt flytimer (`checkHours`), det som
    kommer først. «Neste sjekk» viser datoen, og flytid og starter siden siste sjekk (fra turene med vingen).
  - «Logg» på en vinge og «Logg sjekk» / «Logg ompakking» på annet utstyr åpner loggen: dato, hva (sjekk, ompakking for
    reserven, trimming, reparasjon, annet), utført av og notat. Sjekk og ompakking flytter fristen (`lastCheck` /
    `packed` blir datoen for den nyeste), resten står bare i loggen. Loggen ligger på vingen og utstyret (`log`, nyeste
    først, høyst 200 linjer) i de samme listene som før (kv `wings` og `gear`), og kommer med i «Last ned alt». En sjekk
    registrert før loggen fantes, vises som en linje uten detaljer og skrives inn i loggen ved neste endring.
  - Påminnelser: det som er forfalt, eller som forfaller innen 30 dager eller 10 flytimer, står øverst på Utstyr og som
    varsel på Oversikt, forfalte først. De samme påminnelsene gis til Varsler i Konto (`api/produkt/v1/varsler`,
    [grunnsti.md](grunnsti.md)).
- Innstillinger › Pilotprofil: profilbilde, sertifikatene som hos kilden (IPPI-nivå for paraglider, speedflying og hang, og ja/nei for stiv hang, paramotor, motorhang, seilfly og ballong), og «om meg». Profilen lagres
  på serveren og vises under Klubb › Medlemmer hvis piloten krysser av for det, og for alle hvis statistikken også er
  synlig for alle. Bildet beskjæres og skaleres ned til
  256 × 256 i nettleseren, og serveren godtar bare JPEG, PNG og WebP under 256 KB (sjekket på innholdet). Serveren
  vasker også bildet og klubblogoen for metadata før de lagres (posisjon, kamera, tidspunkt, navn, kommentarer;
  `src/metaclean.js`, samme kode som i Konto og Været, [beslutning 0010 i account](https://github.com/hofstadnet/account/blob/main/docs/decisions/0010-bilder-uten-metadata.md)).
- Klubb: klubben har navn, kortnavn og logo, som den som driver siden endrer på klubbsiden. Logoen kan også ha en egen
  versjon for mørkt tema (`PUT /api/club/logo/dark`, lagret som `img/club-dark/<klubb>` i R2). Uten den lager nettleseren en
  (`public/js/logodark.js`): hvit bakgrunn som henger sammen med kanten, blir gjennomsiktig, og mørk, grå skrift og mørke
  ringer som ligger mot bakgrunnen, blir lyse. Mørke detaljer inne i fargede flater beholdes. Logoer uten hvit eller
  gjennomsiktig bakgrunn vises som før på en lys flate i mørkt tema. Kortnavnet står under navnet
  i menyen. Klubbmedlemskapet styrer hvem som ser turer med synligheten «Klubben», så det krever godkjenning: brukeren
  ber om å bli med på klubbsiden, og eieren godkjenner under Innstillinger › Brukere (`src/members.js`). Der setter
  eieren også klubben til hver bruker og oppretter nye klubber. Brukeren kan gå ut av klubben selv.
- Tilgang: gis og tas i Konto › Admin (`konto/admin`), og Brukere-siden lenker dit
  ([beslutning 0037](decisions/0037-konto-avgjor-tilgangen.md)). Workeren avviser innloggede adresser uten tilgang med
  403, og forsiden sier fra. Første gang en person logger inn, får den en tilfeldig bruker-id, og bare SHA-256 av
  adressen lagres (`user_emails`). Tabellen `access_invites` fra tilgangene i appen ([0008](decisions/0008-tilgang-gis-i-appen.md))
  brukes ikke lenger og kan fjernes med en migrering. Eierens klubb står i `server.ownerClub` i oppsettet for kildene
  (lokalt og i testene `OWNER_CLUB`).
- Klubbregisteret: `server.clubs` i oppsettet for kildene ([kilder.md](kilder.md)) har de offentlige opplysningene om
  klubbene (navn, sted, posisjon, nettside og om klubben har opplæring) og kortnavnene klubbene bruker. Kontaktpersoner
  og e-post er ikke med. Ved innmelding kan brukeren velge en av dem. Klubben opprettes i flyloggen første gang noen ber
  om å bli med, med id og kortnavn fra registeret eller laget av navnet (Bergen Hang- og Paraglidingklubb → BHPK), og
  eieren godkjenner som før. En klubb som allerede finnes med samme navn, kobles til oppføringen (`clubs.reg_id`).
  Klubbsiden viser sted, opplæring og lenke til nettsiden. Lista oppdateres for hånd i oppsettet. Siden henter ingenting
  fra registeret. Uten oppsett er registeret tomt, og klubbene får kortnavn fra navnet.
- Piloter: hver pilot velger hvem som ser statistikken (turer, timer, XC, lengste tur, år og startsteder): bare meg
  (standard), klubben, eller alle som har tilgang til siden. Siden «Piloter» (fane på Klubb) viser pilotene som viser statistikken for
  deg, uavhengig av klubb. Statistikken teller alle turene, også private, men selve turene følger synligheten på hver
  tur.
  Lisensnummer og fødselsdato lagres ikke.
- Klubbsiden viser de lengste delte turene siste 7 dager. Er det ingen, vises de siste 30 dager, 90 dager eller året.
- Kartet på klubbsiden viser startstedene som ble brukt det året (oransje, større jo flere turer) og de andre kjente
  flystedene (grå, fra startstedsregisteret og dine egne), med lenke til flystedet. Kartet kan vises i fullskjerm. Er det ikke flyttet,
  tilpasses det startstedene på nytt når størrelsen endres, så de fyller skjermen.
- Har du hentet klubbpiloter fra kilden, viser klubbsiden dem som standard i stedet for de delte turene («Delte turer» /
  «Klubbpiloter» øverst, valget huskes som `clubSrc` i `prefs`). Da vises klubben din (eller klubben som er valgt, som
  på Klubbpiloter) for ett år eller «Alle år» (`#/klubb/alle`, med «Turer per år» over turer per måned; blir lista
  kortet ned til de 20 000 nyeste turene, kommer tallene øverst og topplista fra summene per pilot): nøkkeltall, de lengste turene, turer per måned, startstedene på kartet, topplister
  (timer, turer, lengste distanse, lengste tur, samlet distanse og startsteder), med lenker til turene og pilotene.
  Rett under nøkkeltallene står «Siste turer»: en tabell uten kart med de nyeste turene i klubben først (dato og
  klokkeslett, pilot, startsted, klasse, km og tid), 20 om gangen med «Vis flere», og når klubben sist ble hentet med
  bokmerket (`lastRun` fra `GET /api/ext/clubs`). Turene er de samme som resten av siden bruker, så ingenting nytt hentes.
  Tida er samlet når en føring har flere starter («3 t 30 min / 10 starter», også på turen), og en tur uten startsted
  sier «Startsted ikke oppgitt». Startsteder som bare er tekst i klubblista hos kilden (uten lenke til registeret der,
  vanlig i utlandet), får navnet uten startsted-ID (`plainStart` i `src/extsync.js`), og raden tas med i rådataene.
- Pilotsiden for en bruker (`#/piloter/<bruker>`) har «Turer per år» og et årsvalg (`?ar=<år>`, standard alle år) som
  styrer tallene øverst og markerer året i tabellen per år. Startstedene gjelder alle år.
- Navn i listene lenker videre: en pilot til pilotsiden (`#/piloter/<bruker>`, eller `#/klubbpiloter/fl-<id>` for en
  klubbpilot), og et startsted til flystedet (`#/flysted/<id>`). Det gjelder klubbsiden (turtabellene, topplistene,
  medlemmene og startstedene under kartet) og dagsvisningen. Et startsted hos kilden lenker bare når det er koblet til
  et flysted (`prefs.extSites`). Delte turer har med `pilot.id` (brukeren som eier turen) for lenken; pilotsiden
  sjekker selv hvem som får se den. Turer eieren har logget for en annen pilot, har ingen id. Turene derfra har ikke XC-poeng eller høyde, så de listene er ikke med. Tallene kommer fra
  `GET /api/ext/pilots?stats=1&year=`, `GET /api/ext/flights?club=&from=&to=` og `GET /api/ext/site-stats?club=&year=`,
  som bare gir eierens egne data. Andre brukere ser bare de delte turene. Bokmerket henter ikke dine egne turer, så i
  din egen klubb legges de til fra loggen din, også de private, med XC-distansen fra sporet. En tur som finnes begge
  steder, telles én gang.

## Filer

| Fil | Innhold |
|---|---|
| `src/worker.js`, `wrangler.jsonc` | API (`/api/…`): innlogging, turer, spor, innstillinger, tilgangsregler. |
| `js/*-bookmarklet.js` | Bokmerket for kilden (kjører hos kilden, sender turene med postMessage). |
| `src/flsites.js` | Flystedsdatabase fra kilden: lagring og oppslag på posisjon eller ID. |
| `src/ext.js` | Klubbpiloter fra kilden: piloter, turer og spor, bare for eieren. |
| `src/status.js`, `src/audit.js` | Statussiden for eieren, og målene bak driftsvarselet: størrelse, vekst, svartider og feil, og revisjonsloggen. |
| `src/backup.js` | Sikkerhetskopi av brukerne, innstillingene, turene, klubbdataene og sporfilene til en egen bøtte. |
| `src/members.js` | Klubbmedlemskap med forespørsel og godkjenning, brukeroversikt for eieren og pilotstatistikk. |
| `src/appguard.js` | Eierens administrasjon bare på egen adresse: endringer fra den samlede siden (`X-HN-App`) i `ADMIN_WRITES` gir 403 ([grunnsti.md](grunnsti.md)). |
| `src/body.js` | Leser kroppen i forespørsler med en hard grense på antall byte. JSON-kroppen er alltid et objekt eller en liste. |
| `src/outbound.js` | Kall til andre tjenester med en tidsgrense: 15 sekunder, 5 for nøklene til innloggingen og 60 for turlister og spor fra appen. Går den ut, svarer API-et 504. En ukjent nøkkel-id i innloggingen henter nøklene høyst én gang i minuttet (`src/access.js`). |
| `src/extsync.js` | Klubbpiloter: tolking av sidene fra kilden, rådataene fra sidene og innstillingen for klubben. |
| `src/weather.js` | Modellvær til turene fra værtjenesten: dagene til køen der, flyttingen og `GET /api/wx` (beslutning 0021 og 0025). |
| `src/forecast.js` | Værvarsel per rute og dag fra i dag til seks døgn fram, termikktopp fra soundingen, det som var varslet, og jobben «forecast» (beslutning 0023). |
| `src/stations.js` | Målt skybase og temperaturfall fra værstasjonene, fra værtjenesten (`GET /api/stations`, beslutning 0026). |
| `src/tripwx.js` | Vinden ved værstasjonene før og under en tur, timeverdiene fra værtjenesten (`GET /api/tripwx`). |
| `src/trackstats.js` | Analysen av klubbsporene på serveren, den faste jobben «trackstats» hvert minutt (beslutning 0027). |
| `src/ownstats.js` | Omregningen av egne turer når analysen endres, den faste jobben «ownstats» hvert minutt (beslutning 0043). |
| `src/browserglobals.js` | Lar Workeren bruke analysekoden fra `public/js/` (window og XML med xmldom). |
| `src/publicapi.js` | Åpent API: personlige tokener, REST under `/api/v1` og MCP under `/api/mcp`. Bare lesing. |
| `src/applink.js` | Appkoblingen: OAuth, krypterte tokener, turer, IGC og startsteder. |
| `index.html` | Forsiden med innloggingen og appen. Åpen uten innlogging. |
| `_redirects` | Sender `/personvern` videre til personvernsiden til appen på app.hofstad.net. |
| `js/store.js` | Klient mot API-et. Turene hentes én gang og holdes i minnet. |
| `js/parsers.js` | IGC (B-poster, H-header, G-signatur), GPX (trkpt) og KML (gx:Track eller LineString, også GpsDump). ZIP via fflate. |
| `js/analysis.js` | Start/landing, høyder (filtrerer GPS-hopp og ødelagt baro), stig, fart, termikk, glid og XC-poeng. |
| `js/summary.js` | Nøkkeltallene som lagres på en egen tur (`stats`), med `STATS_VERSION`. Testet i `tests/unit/summary.test.mjs` med fasitturer for XC-poengene. |
| `js/load3d.js` | Henter three.js og `view3d.js` når 3D først trengs, med nytt forsøk hvis det feiler. |
| `js/view3d.js` | three.js: terreng, flyfoto eller topokart, spor med gardin, andre piloter, luftrom som volumer, følg pilot. |
| `js/charts.js` | Barogram med bakkeprofil, termikkbånd og stigstripe. Søylediagram. |
| `js/sitelookup.js` | Ukjente startsteder (etter startstedsregisteret): appen, kartdataene (`geo.pois`), stedsnavn (`geo.names`, `geo.reverse`). Terrenghøyde (`geo.elevation`). |
| `js/coach.js` | Råd fra sporene over en periode (siden «Utvikling»). |
| `js/format.js` | Formatering av tall, tider, datoer og forbokstaver, og `esc()` for tekst i HTML. Testet i `tests/unit/format.test.mjs`. |
| `js/ui.js` | Små hjelpere for siden: `$`, `$$`, `toast()` og `kpi()`. Lastes etter `format.js` og før `app.js`. |
| `js/milestones.js` | Milepælene på Oversikt. Testet i `tests/unit/milestones.test.mjs`. |
| `js/gaps.js` | Hull i egen logg og forslagene til retting (Turer › Hull i loggen). Testet i `tests/unit/gaps.test.mjs`. |
| `js/peers.js` | Turen mot de andre i lufta samtidig. Testet i `tests/unit/peers.test.mjs`. |
| `js/groupdebrief.js` | Debrief for gruppa: felles termikk, svingretning, hvem som kom først og råd per pilot. Testet i `tests/unit/groupdebrief.test.mjs`. |
| `js/gathering.js` | Samlingene: rydding, områder og summene per pilot og dag. Testet i `tests/unit/gathering.test.mjs`. |
| `js/extsite.js` | Kortet «Fra klubbsporene» på flystedsiden: startretning og vind som roser, flytid og termikksteder. Testet i `tests/unit/extsite.test.mjs`. |
| `js/app.js` | Starter appen: en modul som importerer delene i `js/app/`, logger inn og viser første side. Se «Koden i nettleseren» under. |
| `/api/airspace` | Luftrommet i et område (`?bbox=`) som GeoJSON, fra den felles luftromstjenesten. Bare veiledende. |

XC-poengene er omtrentlige. En ekte løsning bør bruke `igc-xc-score` med regelsett for XContest, Leonardo og FFVL.

### Koden i nettleseren

Sidene, importen og hjelperne til dem er ES-moduler i `public/js/app/`, lastet av `js/app.js` (`<script type="module">`
i `index.html`). Bibliotekene og logikken uten DOM (`format.js`, `analysis.js`, `store.js` og de andre i `js/`) er
vanlige skript som lastes før, og brukes fra `window` som før. Hver del importerer det den trenger fra de andre, og
eksporterer det andre bruker, i bunnen av fila.

| Fil | Innhold |
|---|---|
| `ready.js` | Venter på `Store.ready` og `Src.ready`. Importeres først av alle delene, så ingen kjører før innloggingen og oppsettet for kildene er klare. |
| `state.js` | Tilstand som flere deler endrer (`appState.leaveGuard`, `appState.pendingImport` o.l.). En modul kan ikke skrive til en variabel i en annen. |
| `base.js` | `$`, `toast`, `esc` og de andre hjelperne fra `ui.js` og `format.js`, `view` og faste lister (grener, vingetyper). |
| `links.js` | Navnene på kildene fra oppsettet, `IN_APP` og lenkene til Været, Konto og kart. |
| `sites.js`, `wings.js` | Startstedene (registeret og egne) og vingene (eierskap, kobling av vingetekst, 3D). |
| `layers.js` | Termikkfarger, fullskjerm, luftrom og kartlagene. |
| `film.js` | Film av avspillingen i 3D til nedlasting. |
| `snapshare.js` | Del som bilde: 3D, turkartet (`mapShot`), grafene og kortene med grafer, med fellespakkens `share.js`. |
| `router.js` | Ruting, menyen og vakten mot å forlate et halvferdig skjema. |
| `common.js` | Felles byggesteiner for sidene: faner, merker, synlighet og lenker, og `growRows` for lange lister (se under). |
| `import.js` | Import av sporfiler og lagring av nye turer (`saveCandidate`). |
| `overview.js` | Oversikt, appen på telefonen (deling til Flylogg) og turtabellen (`flightTable`). |
| `flights.js`, `log.js`, `flight.js` | Turer og Hull i loggen, Logg tur, og siden for én tur. |
| `day.js`, `debrief.js` | Dagsvisningen og Sammenlign turer, samlinger og debrief. |
| `routecmp.js` | Turer på samme rute eller samme vei (`js/routes.js`), til Sammenlign turer og kortet «Samme vei» på tursiden. |
| `club.js`, `source.js`, `wingfacts.js`, `market.js` | Klubben, medlemskap og piloter, og det som kommer fra kilden: klubbpiloter, vingeregisteret og flystedene der. Kortet «Om vingen» på modellsiden og «Nytt på markedet». |
| `stats.js`, `takeoffs.js` | Statistikk, Utvikling og Glidetall, og startstedene fra sporene og Utstyr. |
| `tasks.js`, `comps.js`, `map.js`, `search.js` | Oppgaver, konkurranser og flystedslista, Kart, og Søk med sidene for flysteder. |
| `towers.js` | Tårn og AFIS (`#/tarn`) og kortet «Ring før du flyr» på stedssiden. |
| `pgapp.js`, `settings.js` | Appkoblingen og turer som gis til piloten, og eksport og Innstillinger. |
| `preview.js` | Rader og kart som åpner i ny fane med Ctrl/⌘-klikk og midtklikk (`go`), og kortet med forhåndsvisning av en tur. |
| `tripcards.js`, `trackthumb.js` | Turer som kort (valget «Kort / Tabell» på Turer › Mine), og sporet forenklet til lite kart og høydeprofil. |

Lange lister tegnes i sider på 100 rader (`growRows` i `common.js`): Turer (Mine) og Turer med Klubb og Alle. Neste
side legges til når knappen «Vis 100 til» under tabellen kommer nær skjermen, eller når den trykkes, og den viser hvor
mange av turene som står i lista. Radene som ikke er tegnet, finnes ikke i siden, så søk, utvalg, sum, CSV og endring av
synlighet gjelder hele utvalget (de lages fra dataene). Tilbake fra en tur tegnes like mange rader som før, og siden
rulles til samme sted. Søkefeltet venter til du slutter å skrive (200 ms). Med 3 000 egne turer på mobil (4x tregere
prosessor) var siden opptatt i 12 s og hadde 60 000 elementer da alle radene ble tegnet; med sider er den i ro etter
1,6 s med 2 400 elementer. Pilotlista på klubbsiden tegner fortsatt alle radene (`drawRest` i `flights.js`), fordi søket
der skjuler rader i siden, og den har hundrevis, ikke tusenvis.

Delene importerer hverandre i ring. Det går fordi koden på toppnivå bare lager funksjoner og faste verdier: det som
kjøres straks en modul lastes, bruker bare egne verdier og `base.js` og `links.js`, som ikke importerer andre deler.
Ny kode på toppnivå som bruker en annen del, må vente til den er kalt. I bygget får `js/app.js` og hele `js/app/` én sum
av innholdet til sammen (`scripts/appsum.mjs`), fordi en ring av importer ikke kan få hver sin sum.

## Sikkerhetskopi

Hver sjette time kopierer Workeren (`src/backup.js`) det som ikke kan hentes på nytt, eller bare med uker med arbeid,
til bøtta `flights-backup` ([beslutning 0011](decisions/0011-sikkerhetskopi.md)):

- `db/<dag>.json.gz`: brukere, tilganger, klubber, innstillinger, turer og forespørsler om klubb, med skjemaet. Én fil
  per dag, låst i 30 dager og slettet av R2 etter 31
- `ext/<dag>/`: klubbdataene (`ext_*`, `fl_sites`, `fl_nocoord`, `fl_suggestions`), én hel kopi per uke. Hver tabell
  ligger i deler (`<tabell>/0000.ndjson.gz`, 25 000 rader hver), og `manifest.json` med skjemaet, indeksene og delene
  skrives når kopien er hel.
  Låst i 30 dager og slettet av R2 etter 35
- `t/…`, `img/…` og `x/…`: sporfilene og bildene til brukerne og klubbsporene. Slettede filer blir liggende i 30 dager
  til, merket i `gone/`
- `state/backup.json`: hvor langt kopien er kommet. Arbeidet fordeles på flere kjøringer:
  klubbdataene først, og så filene til det har gått seks minutter. Endres listen over tabeller
  (`EXT_TABLES`) mens kopien av klubbdataene er i gang, begynner den på nytt. En fil som ikke kunne kopieres, står i
  `retry` med grunnen og prøves først i neste kjøring. Jobben vises som feilet bare når samme fil feiler to ganger på rad

Status viser når den siste hele kopien av klubbdataene ble tatt, og om det er filer igjen å kopiere. Har en dagskopi
under halvparten så mange turer som forrige dag, eller en kopi av klubbdataene under halvparten så mange klubbturer som
forrige uke, lagres den, men jobben vises som feilet, så en tom eller feil database oppdages.

Gjenoppretting gjøres for hånd, med en innlogget `wrangler`. Skriptet lager bare SQL og rører ikke databasen. Tabeller
som mangler, lages fra skjemaet i kopien, så det virker også i en tom database (se punkt 3). Klubbdataene (`ext_*`) ligger i databasen
`flights-ext` når de er flyttet dit ([beslutning 0014](decisions/0014-klubbdata-i-egen-database.md)). Ukekopien har også
tabeller som hører til `flights`: startstedene (`fl_*`) og stedene (`places`, `place_starts`). Hvilken database hver tabell
skal til, står i manifestet (feltet `db`), og `node scripts/restore.mjs manifest.json --plan` skriver det ut med antall
rader. Bruk alltid planen, ikke navnet på tabellen. Dagsfilen har også oppsettet i `app_kv` (kildene og merket for
flyttingen), men ikke tilstanden til jobbene og låsene.

1. **Databasen, siste tid:** `npx wrangler d1 time-travel info flights --timestamp <tid>` viser et punkt, og
   `npx wrangler d1 time-travel restore flights --timestamp <tid>` stiller hele databasen tilbake dit. Alt som er
   lagret etterpå, forsvinner. Klubbdataene stilles tilbake for seg, med `flights-ext`.

   Er tidspunktet før klubbdataene ble flyttet, må merket for flyttingen legges inn igjen med en gang. Ellers kopierer
   den faste jobben de gamle klubbdataene over de nye etter 16 minutter:
   ```bash
   npx wrangler d1 execute flights --remote --command "INSERT OR REPLACE INTO app_kv (key, value) VALUES ('ext:db', '{\"mode\":\"ext\"}')"
   ```
2. **Enkelte brukertabeller:** hent en dagsfil og lag SQL av den. Rader som finnes, settes tilbake, og nyere rader står.
   ```bash
   npx wrangler r2 object get flights-backup/db/<dag>.json.gz --file kopi.json.gz --remote
   node scripts/restore.mjs kopi.json.gz flights kv > gjenopprett.sql
   npx wrangler d1 execute flights --remote --file gjenopprett.sql
   npx wrangler d1 execute flights --remote --command "DELETE FROM app_kv WHERE key = 'schema'"
   ```
   Den siste linja gjør at Workeren kjører skjemaet på nytt neste gang den starter, senest ved neste publisering. Da
   fylles kolonner som er kommet til etter kopien, for eksempel nøklene mot doble turer. Er en tur slettet og importert på
   nytt etter kopien, erstatter den gamle den nye: nøklene tillater bare én.
3. **En tom database** (hele `flights` er borte): legg først inn merket for flyttingen, ellers leser siden klubbdata fra de
   tomme tabellene i `flights`. Legg så inn dagsfilen uten tabellnavn etter filnavnet, og til slutt alle tabellene i
   ukekopien som planen sier skal til `flights` (startstedene og stedene), som i punkt 4. Workeren lager resten av
   tabellene og indeksene selv.
   ```bash
   npx wrangler d1 execute flights --remote --command "CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT); INSERT OR REPLACE INTO app_kv (key, value) VALUES ('ext:db', '{\"mode\":\"ext\"}')"
   ```
   Dagsfilen fra 24.12.2026 har ikke skjemaet. Åpne siden én gang først, så Workeren lager tabellene.
4. **Klubbdataene, startstedene og stedene:** hent manifestet, lag tabellen, og legg inn delene én om gangen. Mappa må
   hete som tabellen. Ta én tabell om gangen, i databasen planen (`--plan`) sier. Skjemaet tar med indeksene til tabellen, så
   spørringene som krever en bestemt indeks, virker med en gang. En tom `flights-ext` mangler tabellen `migrations`, og
   Workeren kjører da skjemaet og migreringene på nytt av seg selv neste gang den starter.
   ```bash
   npx wrangler r2 object get flights-backup/ext/<dag>/manifest.json --file manifest.json --remote
   node scripts/restore.mjs manifest.json --plan    # tabell, database og antall rader
   node scripts/restore.mjs manifest.json --plan | while read -r T DB N; do
     node scripts/restore.mjs manifest.json $T > skjema.sql && npx wrangler d1 execute $DB --remote --file skjema.sql
     for k in $(node scripts/restore.mjs manifest.json --keys $T); do
       f="kopi/${k#ext/*/}"; mkdir -p "$(dirname "$f")"
       npx wrangler r2 object get "flights-backup/$k" --file "$f" --remote
       node scripts/restore.mjs "$f" --manifest manifest.json > del.sql && npx wrangler d1 execute $DB --remote --file del.sql
     done
   done
   ```
   Med `--manifest` stopper skriptet en del som ikke står i manifestet, eller som ikke stemmer med sjekksummen der
   (sha-256, i kopiene fra 28.12.2026). Sammenlign antallet i hver tabell med planen (`SELECT COUNT(*) FROM <tabell>`), og åpne en kjent tur i appen: den skal
   ha riktig sted, start og spor.
5. **En sporfil:** last den ned fra `flights-backup/t/<tur-id>` og importer den på nytt i appen. Lagres den rett i
   `flights-tracks`, må metadataene `owner` og `name` følge med.
6. **Mange spor:** kopier direkte mellom bøttene med S3-API-et til R2, for eksempel med `rclone copy
   r2:flights-backup/x r2:flights-tracks/x`. Kopien skjer i R2, og metadataene følger med. Lag et R2-token som bare har
   tilgang til de to bøttene, og slett det etterpå.

Slett `kopi.json.gz`, `kopi/`, `manifest.json` og SQL-filene etterpå. De inneholder persondata og skal aldri inn i repoet.

**Sist prøvd 25.12.2026:** dagsfilen ble lagt inn i en midlertidig, tom database i samme region, med skjemaet og indeksene
fra kopien (punkt 3). Alle radene kom likt tilbake, og det tok noen sekunder. Alle sporfilene og bildene til brukerne var
like originalene. Den første hele kopien av klubbdataene (punkt 4) ble lagt inn på samme måte, med alle tabellene i én
database: 759 244 klubbturer og de andre tabellene. Antallet stemte med manifestet, alle klubbturene var like kopien, og
alle indeksene kom med. Radene ble lagt inn i bolker gjennom API-et, noe som tok rundt to minutter. Med kommandoene over
tar det lengre tid. Sporfilene til klubbturene (`x/`) er ikke prøvd. Databasene ble slettet etterpå.

**Prøvd igjen 28.12.2026:** dagsfilen fra 28.12. (853 turer, hver rad lik, alle sporene i kopien) og ukekopien fra
25.12. (759 244 klubbturer, alle kolonnene og de 10 indeksene like kopien, startstedene funnet, 60 av 60 stikkprøver av
`x/` i kopien) i tomme databaser. Dagsfilen tok 20 sekunder, klubbdataene rundt 17 minutter i bolker gjennom API-et.
Kopien fra 25.12. hadde ingen sjekksum per del, og nå har den det. Prøv på nytt når
formatet på kopien eller tabellene endres mye.
