# 0048: Egen tekst for startstedene, skrevet om maskinelt og kontrollert mot originalen

- **Status:** Vedtatt

## Bakgrunn
Stedssiden bruker samme mal for alle steder. Stedene i registeret har tekst i fast form (farer, start, landing,
adkomst). De andre har bare beskrivelsen fra startstedsdatabasen, skrevet av brukerne der: lang, ofte rotete, på flere
språk, med mye som gjelder alle steder (den felles radiofrekvensen, vikeregler) og midlertidige opplysninger som er
utløpt. Eieren vil at all slik tekst vaskes maskinelt, så den bare har det som er nødvendig for stedet, og at
originalen tas vare på med historikken til kryssjekking (1.1.2027).

## Beslutning
- En språkmodell skriver beskrivelsen om til samme felt som registeret (`src/fltext.js`). Nivåkrav og høyde blir merker
  øverst, retningene kommer fra databasen, ikke fra modellen.
- Koden kontrollerer hver tekst mot originalen før den vises: ingen tall som ikke står der, ingen stengt landing, nivåkrav
  eller luftrom (PP3, R138, TMA …) som faller bort uten grunn, ingen telefonnumre eller lenker. Består den ikke, vises
  originalen som før.
- Originalen lagres uendret i `fl_text_versions`, én rad hver gang den endres. Admin ser versjonene og hva som er endret
  i fanen «Kilde». Endres originalen, skrives teksten om på nytt, og «Kvalitetssjekket» faller bort.
- «Kvalitetssjekket» settes bare av et menneske (Admin), aldri av jobben. Uten det sier siden at teksten er skrevet
  maskinelt og ikke kontrollert.
- Av til eieren har sett en prøve med pris. Tak per måned i dollar (`app_kv 'fltext'`), forbruket i Status.

## Konsekvenser
- Samme form og lengde på alle stedssidene, og sikkerhetsopplysningene står øverst.
- En maskinell tekst kan fortsatt utelate noe som ikke fanges av kontrollen. Derfor står det på siden at den ikke er
  kontrollert, og originalen er ett trykk unna for Admin.
- Bare offentlige beskrivelser av startsteder sendes til modellen, aldri noe om brukerne.
