# 0034: Teksten om flystedene leses fra startstedsregisteret

- **Status:** Vedtatt, endret 29.12.2026 (gangrutene, ingen lenker til registeret)

## Bakgrunn
Stedssiden i Flylogg (`#/flysted/<id>`) hadde tall, kart og turer, men ingen tekst om selve stedet. Startstedsregisteret
til klubben (`register` i oppsettet for kildene) har ingress, farer, starter per retning, landing, adkomst og bilder for
hvert sted, skrevet og rettet der. Eieren ville ha det mest nødvendige derfra på stedssidene, ikke en kopi av hele
registeret, og registeret skal være som det er.

## Beslutning
- Registeret er eneste sted teksten skrives. Flylogg har en kopi av utvalget i tabellen `site_texts`.
- Workeren leser de offentlige sidene i registeret (`src/sitetext.js`), fordi registeret ikke har noe API. Adressene
  kommer fra `register.sites[].url` i oppsettet. Høyst 20 sider i timen, hver side én gang i døgnet.
- Med: ingress, «Før du starter», start per retning, landing, adkomst, punktene på kartet, gangrutene (linje,
  lengde, høydemeter, gangtid, høydeprofil og GPX), toppen (område, nøkkelfakta, oversiktsbilde), opptil åtte bilder og
  datoene. Fra 29.12.2026 lenker siden ikke til
  registeret og nevner det ikke, fordi eieren har laget begge. Ikke med: vær, luftrom og flyaktivitet, som Været, luftromstjenesten og Flylogg
  har mer av, og skjemaet for å melde fra.
- Kontroll: en side må ha stedsdataene (JSON) og ingressen. Mangler en av dem, beholdes den siste gode teksten, og
  jobben `sitetext` feiler så Status sier fra.
- Bildene går gjennom Workeren (`/api/sitetext/img/`), bare `.webp` under `/img/` hos registeret, fordi siden bare viser
  bilder fra egen opprinnelse. GPX-filene går samme vei (`/api/sitetext/gpx`), bare filer som står i den lagrede
  teksten og som er GPX.

## Konsekvenser
- En rettelse i registeret vises i Flylogg innen et døgn, uten noe arbeid her.
- Endres oppbygningen av sidene i registeret, må tolkingen i `src/sitetext.js` rettes. Til da står den forrige teksten.
- Bare offentlig tekst om stedene lagres, ingenting om brukerne, så personvernsiden endres ikke.

## Alternativer som ble vurdert
- En egen datafil fra registeret: ryddigere, men krever en endring der, som ikke var ønsket.
- Bare lenke til registeret, som før: ingen tekst på stedssiden.
- Kopiere teksten inn i Flylogg: to steder å rette, som bryter med at hver ting har ett hjem.
