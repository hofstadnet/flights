# 0039: Fakta om vingene og lenker til testene ligger i repoet

- **Status:** Vedtatt

## Bakgrunn
Eieren vil bygge opp vingeregisteret med lenke til produsenten og litt overordnede data om hver modell (klasse,
celler, sideforhold, størrelser med vektområde og vingevekt), og lenke til testene. Mange vinger er testet hos andre
testorganer enn det som har den offentlige lista over godkjente vinger.

## Beslutning
- Fakta og lenker ligger i `src/wingspecs.js`, ved siden av vingeregisteret (`src/wingdata.js`) og formene i 3D
  (`src/wingshapes.js`, [beslutning 0038](0038-vingeformer-i-repoet.md)), ikke i D1. Det er offentlige tall om
  produktene, ikke data om brukerne.
- Tallene er lest hos produsenten: modellsiden, arkivet over tidligere modeller eller håndboka. Det som ikke står der,
  står tomt. Celler, areal og spenn som alt står i `wingshapes.js`, lagres ikke på nytt.
- Lenken til produsenten er åpnet og viser riktig modell. Modeller uten kontrollert side får ingen lenke.
- Testene er bare id, nummer og dato fra den offentlige lista over godkjente vinger: rapporten når testorganet bak
  lista har testet størrelsen selv, vurderingen av størrelsen der den finnes, og testorgan og nummer når testen er
  gjort hos Air Turquoise eller EAPR. Navnet på testorganet bak lista og lenkemalene står i oppsettet for kildene
  (`links.wingtest`), ikke i repoet, fordi siden også leser lista ([beslutning 0031](0031-kildene-star-utenfor-repoet.md)).
  Vilkårene hos Air Turquoise forbyr dyplenker og automatisk lesing av siden, så det lenkes ikke til rapportene der,
  og ingenting hentes fra den siden. Klasse, vekt og annet innhold fra testene kopieres ikke. Vilkårene for gjenbruk
  av dataene i lista er ikke avklart, så det hentes ikke mer derfra før de er det.
- Ingen bilder eller tekst fra produsentene eller testorganene. Sider som stenger for roboter, leses ikke med skript.

## Konsekvenser
- Modellsiden (`#/vinger/<id>`) viser kortet «Om vingen» fra `GET /api/wings/info/<id>`.
- Nye modeller og produsenter legges inn i `src/wingspecs.js` med kilde og dato, med test i
  `tests/unit/wingspecs.test.mjs`. Lenker som slutter å virke, fjernes i stedet for å gjettes.
