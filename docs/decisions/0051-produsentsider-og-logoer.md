# 0051: Egne sider for produsentene, med logoen deres

- **Status:** Vedtatt

## Bakgrunn
Eieren vil at hver produsent får en side med utstyret sitt og logoen, og at vingedelen blir mer innholdsrik og lettere
å finne fram i: lenker mellom produsent, modell, tidligere og nyere generasjoner, piloter og turer. Produsenten skal
også knyttes til et land, og det skal gå an å se hva som flys hvor i Norge, Norden og verden.

## Beslutning
- Produsentsidene bygger på vingeregisteret (`src/wingdata.js`). Profilen (hjemland, side, logo) står i
  `src/makerinfo.js`. Generasjonene regnes ut av navnet: tallet er generasjonen, resten er familien.
- Logoene er produsentenes egne merker, hentet én gang for hånd fra produsentens egen side eller brosjyre (AirDesign fra
  logopakken deres, Gradient, Axis, Windtech, Air G, Davinci, Flight Design, Flare og Moyes fra eieren, Advance fra en
  logosamling eieren pekte på, Aircross, Edel, Airwave, Firebird, Team5, Pegas og Flying Planet fra en samleside for
  utstyr eieren pekte på, kontrollert mot merket) og lagret som PNG i `public/img/makers/` (høyde høyst 96 px,
  gjennomsiktig bakgrunn, vist på lys eller mørk flate). Små bilder forstørres ikke: de vises aldri større enn fila.
  De står bare for å vise hvem produsenten er, ved navnet. Produsenter som stenger for roboter, eller som vi ikke
  nådde, står med navnet som tekst. Siden henter aldri noe fra produsentene når den vises: CSP-en slipper bare inn
  bilder fra egen opprinnelse.
- Tallene per produsent (turer, land, modeller i bruk) regnes i nettleseren fra summene som timesjobben alt lager per
  modell (`GET /api/ext/wings`, land i `sums.gc`). Ingen nye summer eller jobber. Samme innsyn som Klubb › Vinger.
- Norden er Norge, Sverige, Danmark, Finland, Island, Svalbard, Færøyene og Grønland. Turene er fra pilotene i de
  norske klubbene, så Verden betyr hvor norske klubbpiloter har fløyet.
- Seler og nødskjermer kommer fra den ukentlige sjekken av markedet ([beslutning 0040](0040-nytt-utstyr-og-produsentregister.md)):
  bare navn, lenken til produsentens side og teståret, aldri navnet på testlista.

## Konsekvenser
- Logoene må skiftes for hånd når en produsent bytter merke. En ny produsent i vingeregisteret får side med en gang,
  med navnet som tekst til logoen er lagt inn.
- Land per modell er de 20 største landene, så tallene for Norge og Norden kan være litt lave for modeller som flys i
  svært mange land. Verden bruker alle turene.

## Alternativer som ble vurdert
- Lenke til logoen hos produsenten: forkastet, siden hver visning da ville sende besøket til produsenten, og CSP-en
  ikke tillater det.
- Logo som SVG: forkastet, fordi SVG kan ha skript. PNG er trygt å vise fra egen opprinnelse.
- Egne summer per produsent i timesjobben: ikke nødvendig, fordi summene per modell alt har land, og det er under 1 500
  modeller.
