# Under en sti

Flylogg kan også stå under en sti på en annen adresse, for eksempel `/flylogg/` på en samlet side, i tillegg til på
egen adresse. Det er forberedt, men ikke tatt i bruk. Den samlede siden sender da `/flylogg/…` videre hit uten stien,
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
- **Unntak:** `/cdn-cgi/access/…` hører til innloggingen på verten og står fra roten. Bokmerket henter koden fra
  Flyloggs egen adresse. Koblingen til appen (`/api/app/connect`) sender tilbake til egen adresse, så den gjøres der.
- **Lagring i nettleseren:** nøklene begynner med `flylogg.`, og mellomlageret og IndexedDB har `flylogg` i navnet, så de
  ikke kolliderer med de andre sidene. Unntaket er `lite3d`, som får prefiks før en samlet side tas i bruk. Det som er lagret på egen adresse, følger ikke med til en annen adresse.
- **Endringer fra den samlede siden:** CSRF-sjekken godtar også opphavene i `APP_ORIGINS` (`wrangler.jsonc`,
  `src/origin.js`), så lagring virker under `/flylogg/` på app.hofstad.net (beslutning 0002 i hofstadnet/app). Det åpne
  API-et, MCP, administrasjon og tokener stoppes av den samlede siden og brukes bare her.
