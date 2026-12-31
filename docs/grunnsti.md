# Under en sti

Flylogg kan også stå under en sti på en annen adresse, for eksempel `/flylogg/` på den samlede siden app.hofstad.net, i
tillegg til på egen adresse. Den samlede siden sender da `/flylogg/…` videre hit uten stien,
så Workeren ser de samme adressene som før. For at siden skal virke begge steder:

- **Relative adresser i `public/`.** Egne filer og API-et skrives uten skråstrek først: `js/app.js`, `api/flights`,
  `api/img/…`. Siden er én HTML-side med ruter i `#`, så det gir samme adresse som før på egen adresse.
  `tests/unit/basepath.test.mjs` stopper adresser fra roten.
- **Bygget:** `scripts/dist.mjs` skriver `v/<sum>/…` relativt i HTML-en og i lista over 3D-filene, og adressene i
  stilarkene under `v/<sum>/` peker tilbake med `../`. `scripts/check-csp.mjs` sjekker det.
- **Manifestet** har relative `id`, `start_url`, `scope`, ikoner og mål for «del til». På egen adresse blir de de samme
  som før, så appen som er lagt på hjemskjermen, er den samme.
- **Service workeren** for «del til» og bruk uten nett registreres som `sw.js`, så omfanget blir mappen siden står i,
  og den regner adressene ut fra omfanget. Den rydder bare egne mellomlagre (`flylogg-skall-`), fordi delene deler
  opphav på den samlede siden.
- **Videresendinger fra Workeren** er relative (`../` fra `/api/login`, `./#/logg/delt-tom` fra `/del`).
- **Unntak:** `/cdn-cgi/access/…` hører til innloggingen på verten og står fra roten. Bokmerket henter koden fra
  Flyloggs egen adresse. Koblingen til appen (`/api/app/connect`) sender tilbake til egen adresse, så den gjøres der.
- **Valg som bare virker på egen adresse:** under `/flylogg/` (`IN_APP` i `public/js/app/links.js`) lenker tokenene (Konto ›
  Tokener), Brukere, Status, Stedsnavn, koblingen til appen og «Gi turene til brukeren» til flights.hofstad.net med ↗, i
  stedet for å feile. Bokmerket lages med Flyloggs egen adresse, driftsprikken i toppfeltet vises ikke (api/v1/health er stoppet), og
  lenkene til Været og Status på forsiden går til `../vaeret/` og `../status/` (`data-app-href`). Stasjonene på turen og
  i dagsforslaget lenker til Været (`/vaeret/#/stasjon/<id>` under app, ellers wx.hofstad.net).
  `tests/e2e/grunnsti.spec.mjs` prøver dette bak en oppdiktet vert.
- **Overgangen fra flights.hofstad.net:** med `APP_REDIRECT` i `wrangler.jsonc` sender Workeren siden (`/` og
  `/index.html`) videre til `app.hofstad.net/flylogg/` med samme spørring (`src/redirect.js`). API-et, det åpne API-et,
  MCP, filene og `js/bokmerke.js` blir. `?egen` (lenkene ↗ til egen adresse), `?fl=` (bokmerket, som fortsatt går til egen adresse) og forespørsler fra
  den samlede siden (`X-HN-App`) sendes aldri videre,
  og lokalt er alt som før. `/sw.js` på egen adresse gir en service worker som rydder og avregistrerer seg, så «del
  til» må legges inn på nytt fra app.hofstad.net/flylogg/. Ta bort `APP_REDIRECT` og publiser for å gå tilbake.
- **Lagring i nettleseren:** nøklene begynner med `flylogg.`, og mellomlageret og IndexedDB har `flylogg` i navnet, så de
  ikke kolliderer med de andre sidene. Unntaket er `lite3d`, som får prefiks før en samlet side tas i bruk. Det som er lagret på egen adresse, følger ikke med til en annen adresse.
- **Endringer fra den samlede siden:** CSRF-sjekken godtar også opphavene i `APP_ORIGINS` (`wrangler.jsonc`,
  `src/origin.js`), så lagring virker under `/flylogg/` på app.hofstad.net (beslutning 0002 i hofstadnet/app). Det åpne
  API-et, MCP, `/api/admin/` og `/api/tokens` stoppes av den samlede siden og brukes bare her.
- **Administrasjonen bare her:** skallet setter `X-HN-App: 1` på alt det sender videre, og nettleseren kan ikke ta det
  bort. Workeren stopper da eierens endringer av det som gjelder alle, med 403 «Brukes på flights.hofstad.net»
  (`ADMIN_WRITES` i `src/appguard.js`, [beslutning 0037](decisions/0037-konto-avgjor-tilgangen.md)):

  | Stoppet fra den samlede siden (bare eieren) | Virker som før (pilotens egne data) |
  |---|---|
  | `POST /clubs`, `PUT /club`, `PUT`/`DELETE /club/logo(/dark)` | Turer og spor (`/flights`, `/tracks`) |
  | Alle endringer under `/admin/` (brukere, forespørsler, målingene) | Innstillinger, vinger, utstyr, oppgaver (`/kv/…`) |
  | `POST /flsites`, `/flsites/details`, `/flsites/suggestions` | Profil og profilbilde (`/profile`) |
  | `POST /places`, `/places/delete` | Be om å bli med i, eller gå ut av, en klubb (`/club/request`, `/club/leave`) |
  | `PUT /ext/sites/<id>`, `PUT /ext/wings-fix`, `PUT /ext/pilots/<id>/link` | Egne klubbdata (`/ext/sync…`, `/ext/import`, `/ext/pilots/<id>`, `/ext/times`, `/ext/tracks`, `/ext/track-stats`) |
  | `POST /competitions/refresh`, `/competitions/manual…` | Appkoblingen (`/app/…`) |

  Andre endringer fra den samlede siden gjøres som av en vanlig bruker, så en eierrute som mangler i lista, gir 403
  eller et forslag, aldri en endring. `POST /ext/sites/estimate` anslår da posisjonene uten å skrive dem i registeret.
  I siden lenker eierens valg under `/flylogg/` til egen adresse med ↗ (`ownOnly`): Endre klubben, konkurransene,
  forslagene til registeret, vingetekstene og Stedsnavn (side bare på egen adresse). Konto › Admin og Konto › Tokener
  lenker til `flights.hofstad.net/konto/…` (`kontoLink`).

## Den samlede siden

Skallet på app.hofstad.net henter meny, kort til «I dag», treff i søket og varsler fra hver del, etter kontrakten i
hofstadnet/app (`docs/produkt.md`, beslutning 0003). Flylogg svarer i `src/produkt.js`, og svarene følger skjemaet i
`contracts/produkt/v1.json` (`tests/unit/produkt.test.mjs`):

| Adresse | Svar |
|---|---|
| `api/produkt/v1/meny` | Som sidemenyen: Meg (Oversikt, Logg tur som pluss-knappen, Turer, Utstyr, Oppgaver, Innstillinger i Flylogg) og Fellesskap (Søk, Dagsvisning, Klubb, Konkurranser, Flysteder), med ikon og gruppe |
| `api/produkt/v1/kort` | Mine siste turer, Fløyet i dag (antall piloter og lengste tur per startsted, uten navn) og Oppgaver. `steps` til «Kom i gang»: hvem ser turene (ferdig når valget for nye turer er lagret, standarden er uendret), første tur og klubben (bare når det finnes klubber; ferdig som medlem eller med forespørsel) |
| `api/produkt/v1/sok?q=` | Flysteder (egne og fra startstedsregisteret, `#/flysted/fl-<id>`), piloter og turer, høyst 8 treff |
| `api/produkt/v1/varsler` | Påminnelsene om utstyret til Varsler i Konto (kategori `utstyr`): egne vinger som skal sjekkes og reserven og annet utstyr som skal pakkes om eller sjekkes, forfalt eller innen 30 dager / 10 flytimer, med samme regler som Utstyr (`public/js/app/gearplan.js`), høyst 20 |

- Bare innlogget med tilgang (Access og økten, aldri token). Uten tilgang er svarene tomme, ikke feil.
- Det samme brukeren ser i Flylogg: turene etter synligheten på hver tur, pilotene etter valget for statistikken, og
  klubbpilotene bare for den som har hentet dem. Klubbkortet viser ingen navn.
- Adressene er sidene i Flylogg etter `#` (`#/turer`), relative til `/flylogg/`. Radene i Mine siste turer lenker til
  hver tur (`#/tur/<id>`).
- `Cache-Control: private, max-age=60`. Søketeksten logges aldri.
- Menyen har ikoner (`icon`) og grupper (`group`) fra fellespakken, og den samme menyen brukes i det felles toppfeltet på flights.hofstad.net
  (`public/js/shell.js`, [beslutning 0035](decisions/0035-felles-utseende-fra-konto.md)).
