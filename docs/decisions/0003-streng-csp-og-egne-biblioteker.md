# 0003: Streng CSP, Trusted Types og biblioteker fra egen opprinnelse

- **Status:** Vedtatt

## Bakgrunn
Prototypen lastet Leaflet, three.js og fflate fra unpkg og skriftene fra Google Fonts, og satte inn HTML med
`innerHTML` rundt 60 steder. Med innlogging og persondata bak må et angrep via en CDN eller innsatt HTML (XSS)
ikke kunne lese eller sende dataene videre.

## Beslutning
- Alle biblioteker og skrifter er npm-pakker med låste versjoner. `scripts/vendor.mjs` kopierer dem til
  `public/vendor/` ved bygging. Ingen skript, stilark eller skrifter lastes fra andre opprinnelser.
- Content-Security-Policy i `public/_headers` som på hofstad.net: `script-src 'self'`, `style-src 'self'`,
  `default-src 'none'`, `frame-ancestors 'none'` og `require-trusted-types-for 'script'`.
- All HTML fra tekst går gjennom Trusted Types-policyen `default` i `public/js/security.js`, som renser med
  DOMPurify. Det gjelder også HTML fra Leaflet. Det beskytter selv om en `esc()` er glemt i en mal.
- Sporfiler (KML, GPX) leses som XML med `Safe.parseXML`, gjennom policyen `xml`. Den er lukket inne i `security.js`
  og brukes bare til `application/xml`, som aldri settes inn på siden. Uten den renset `default` XML-en som HTML,
  og sporene ble tomme.
- Skriptadresser fra tekst godtas ikke, med ett unntak: filene til 3D-visningen, som hentes først når de trengs
  (`public/js/load3d.js`). Lista med de nøyaktige adressene står i `security.js`, og `npm run check` sjekker at den bare
  har egne filer som finnes.
- style-attributter i malene blir `data-style` før rensingen og settes med CSSOM etterpå, med en liste over
  tillatte egenskaper. CSP-en kan da forby style-attributter.
- `connect-src` og `img-src` lister bare tjenestene siden faktisk bruker: kartfliser, stedsnavn, høyde og vær.
  Adressene står i oppsettet for kildene, og Workeren lager CSP-en for siden fra dem ([docs/kilder.md](../kilder.md)).
- Ingen Cross-Origin-Opener-Policy: bokmerket hos kilden åpner flyloggen i et nytt vindu og sender data med
  `postMessage`.

## Konsekvenser
- En kompromittert CDN kan ikke endre koden på siden.
- Nye eksterne tjenester må legges inn i CSP-en, ellers blir de stoppet. `npm run check` stopper bygget hvis noe
  lastes fra andre opprinnelser eller har innebygd kode.
- DOMPurify er en ny avhengighet som må holdes oppdatert (Dependabot).
- Malene bygger fortsatt HTML som tekst. Å skrive dem om til DOM-API er en mulig forbedring, men vernet ligger
  i policyen.

## Alternativer som ble vurdert
- **Skrive om alle stedene til DOM-API:** mye arbeid med stor risiko for feil, og gir ikke vern mot HTML fra Leaflet.
- **`style-src 'unsafe-inline'`:** enklere, men åpner for CSS-injeksjon.
- **Trusted Types-policy som slipper alt gjennom:** gir ikke noe vern.
