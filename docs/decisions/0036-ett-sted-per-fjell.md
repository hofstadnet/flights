# 0036: Ett startsted per fjell, med startene under og stedsnavnet som navn

- **Status:** Vedtatt

## Bakgrunn
Navnene på startstedene hos kilden følger ingen felles standard. De fleste har kommunen eller øya foran
(«Kommune, Sted»), mange har retning, kategori, høyde eller klubb i navnet, og samme fjell finnes ofte under flere
start-ID-er, én per retning. Eieren ønsket ett sted per fjell, også på store fjell der startene ligger langt fra
hverandre, men fortsatt å se hvilken retning som er brukt mest.

## Beslutning
- Et sted (`places`) har ett navn, stedsnavnet, og egne felt for klubb og alias. Under stedet ligger startene
  (`place_starts`): én per start-ID hos kilden, med merkelapp (retning eller del av fjellet) og kategori.
- Turene peker fortsatt på start-ID-en. Stedene er et lag oppå, så import, statistikk og gamle lenker
  (`#/flysted/fl-<id>`) virker som før. Navnet hos kilden vises per start på stedssiden.
- Land, landsdel, fylke, kommune og sted kommer fra værtjenesten (`WX.placeOf`), med samme oppslag som stasjonene.
  Flylogg har ikke et eget oppslag. Kommunen står dempet ved navnet, og fylket i tillegg når navn og kommune er like.
- Forslagene regnes ut (stedene i registeret, og startstedene med minst 20 klubbturer med startene rundt som har samme
  kjerneord innen 3 km). Bare eieren godkjenner et sted, fordi en feil sammenslåing gir feil tall.
- Retningen per tur kommer fra vindrosen når starten har høyst tre retninger, ellers fra kursen ved avgang i sporet.
  Turer per retning er bare for eieren, fordi de bygger på klubbturene (beslutning 0004).
- Stedene i registeret beholder id-en sin. Andre steder får id-en `p<start-ID>`.

## Konsekvenser
- Navnene og koblingene ligger i D1, ikke i repoet. Koden er nøytral og kjenner ingen stedsnavn.
- Startstedene uten godkjent sted får vårt navn der regelen er sikker (endret 28.12.2026, se under). Ellers vises
  navnet fra kilden med det åpenbare tatt bort.
- Tidligere sto det at et felles startstedsregister skulle vente til hentingen var ferdig. Eieren valgte å ta det nå,
  med godkjenning per sted, så feil koblinger kan rettes eller fjernes.

## Endring 28.12.2026: navnene uten godkjenning der regelen er sikker
Eieren syntes navnene i lister og kort var «litt off» og ville ha våre egne navn overalt, med navnet hos kilden som
kobling. Regelen (`src/startnames.js`) brukes nå uten godkjenning når alt den tar bort er kjent: område fra posisjonen
(kommune, sted, fylke, region), land, et område som står først i mange navn med starter langt fra hverandre, retning,
kategori, høyde, klubb eller merke. Usikre navn får bare det åpenbare fjernet og venter på godkjenning, og det gjør
sammenslåing av starter også. Stedsnivåene settes for alle startene: fra værtjenesten i Norden, ellers regionen hos
kilden. Oppslaget i værtjenesten dekker bare Norge, Sverige og Finland, så kommune utenfor Norden mangler foreløpig.

## Alternativer som ble vurdert
- Skrive om alle navnene automatisk: en prøve med faste regler bommet på flere store steder, der kommunen ikke ble
  kjent igjen. Derfor brukes regelen bare der alt som tas bort er kjent, og resten venter på godkjenning.
- Ett sted per start-ID med retningen i navnet: gir mange steder per fjell og delte tall, som eieren ikke ønsket.
