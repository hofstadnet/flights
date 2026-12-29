# 0038: Formen og fargene til vingene i 3D ligger i repoet

- **Status:** Vedtatt

## Bakgrunn
Eieren vil se vingen piloten faktisk fløy i 3D-avspillingen, med riktig form og farge, og et register over vingene med
mål og fargevalg. Produsentenes 3D-modeller, bilder og logoer kan ikke brukes.

## Beslutning
- Registeret over formene ligger i `src/wingshapes.js` ved siden av vingeregisteret (`src/wingdata.js`), ikke i D1. Det
  er produsentenes egne tall og fargevalg, ikke data om brukerne, og endringer testes og ses i en pull request.
- Hver modell har kilden (produsentens side eller manual og datoen), cellene, målene per størrelse og fargevalgene.
  Mål produsenten ikke oppgir, står som `null` og regnes ut i 3D-visningen. Vi gjetter ikke på tall.
- Mønsteret er vår egen forenklede tegning etter produsentens fargebilder (striper, felt og flekker i et koordinatsystem
  langs spennet og korden), aldri bildene selv.
- Fargen velges i rekkefølgen: pilotens eget valg, fargevalget som står i vingeteksten, produsentens første fargevalg.
  Pilotens valg ligger på vingen under Utstyr. Fargen for klubbpilotene setter eieren (app_kv «wings:colors»), og bare
  eieren ser den.

## Konsekvenser
- Nye modeller legges inn i `src/wingshapes.js` med kilde. Det som mangler, får standardformen for klassen, og
  sporfargen når ingen farge er kjent.
- Personvernsiden sier at eieren kan sette fargen på klubbpilotenes vinger.
