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
- **Service workeren** for «del til» registreres som `sw.js`, så omfanget blir mappen siden står i, og den regner
  adressene ut fra omfanget.
- **Videresendinger fra Workeren** er relative (`../` fra `/api/login`, `./#/logg/delt-tom` fra `/del`).
- **Unntak:** `/cdn-cgi/access/…` hører til innloggingen på verten og står fra roten. Bokmerket lages med adressen
  siden står på (`SITE_BASE` i `public/js/app.js`), så det henter koden og åpner vinduet under `/flylogg/` når det er
  laget der. Koblingen til appen (`/api/app/connect`), tokenene og administrasjonen brukes på egen adresse. Under en sti
  viser de sidene en lenke dit (`ownSiteNote`).
- **Overgangen fra flights.hofstad.net:** med `APP_REDIRECT` i `wrangler.jsonc` sender Workeren siden (`/` og
  `/index.html`) videre til `app.hofstad.net/flylogg/` med samme spørring (`src/redirect.js`). API-et, det åpne API-et,
  MCP, filene og `js/bokmerke.js` blir. `?egen` og forespørsler fra den samlede siden (`X-HN-App`) sendes aldri videre,
  og lokalt er alt som før. `/sw.js` på egen adresse gir en service worker som rydder og avregistrerer seg, så «del
  til» må legges inn på nytt fra app.hofstad.net/flylogg/. Ta bort `APP_REDIRECT` og publiser for å gå tilbake.
- **Lagring i nettleseren:** nøklene begynner med `flylogg.`, og mellomlageret og IndexedDB har `flylogg` i navnet, så de
  ikke kolliderer med de andre sidene. Unntaket er `lite3d`, som får prefiks før en samlet side tas i bruk. Det som er lagret på egen adresse, følger ikke med til en annen adresse.
- **Endringer fra den samlede siden:** CSRF-sjekken godtar også opphavene i `APP_ORIGINS` (`wrangler.jsonc`,
  `src/origin.js`), så lagring virker under `/flylogg/` på app.hofstad.net (beslutning 0002 i hofstadnet/app). Det åpne
  API-et, MCP, administrasjon og tokener stoppes av den samlede siden og brukes bare her.

## Den samlede siden

Skallet på app.hofstad.net henter meny, kort til «I dag» og treff i søket fra hver del, etter kontrakten i
hofstadnet/app (`docs/produkt.md`, beslutning 0003). Flylogg svarer i `src/produkt.js`, og svarene følger skjemaet i
`contracts/produkt/v1.json` (`tests/unit/produkt.test.mjs`):

| Adresse | Svar |
|---|---|
| `api/produkt/v1/meny` | Som sidemenyen: Meg (Oversikt, Logg tur som pluss-knappen, Turer, Utstyr, Oppgaver, Innstillinger) og Fellesskap (Søk, Dagsvisning, Klubb, Konkurranser, Flysteder), med ikon og gruppe |
| `api/produkt/v1/kort` | Mine siste turer, Klubben i dag (antall piloter og lengste tur per startsted, uten navn) og Oppgaver |
| `api/produkt/v1/sok?q=` | Flysteder, piloter og turer, høyst 8 treff |

- Bare innlogget med tilgang (Access og økten, aldri token). Uten tilgang er svarene tomme, ikke feil.
- Det samme brukeren ser i Flylogg: turene etter synligheten på hver tur, pilotene etter valget for statistikken, og
  klubbpilotene bare for den som har hentet dem. Klubbkortet viser ingen navn.
- Adressene er sidene i Flylogg etter `#` (`#/turer`), relative til `/flylogg/`. Radene i Mine siste turer lenker til
  hver tur (`#/tur/<id>`).
- `Cache-Control: private, max-age=60`. Søketeksten logges aldri.
- Menyen har ikoner (`icon`) og grupper (`group`) fra fellespakken, og den samme menyen brukes i det felles toppfeltet på flights.hofstad.net
  (`public/js/shell.js`, [beslutning 0035](decisions/0035-felles-utseende-fra-konto.md)).
