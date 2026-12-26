# 0033: Eget vingeregister, og vingeteksten kobles når den leses

- **Status:** Vedtatt

## Bakgrunn
Eieren vil kunne se alle piloter som flyr en bestemt vinge (for eksempel Zeolite 2), og velge vinge fra en liste som i
andre flylogger. Vingen på klubbturene er fritekst fra kilden. Den er fylt ut på de fleste turene, men skrevet på
tusenvis av måter: med og uten merke, med størrelse, farge, sele eller to vinger i samme felt. Det finnes ikke noe
åpent register over vinger som kan lastes ned.

## Beslutning
- Flylogg har sitt eget register i `src/wingdata.js`: produsent, modell og klasse, satt sammen fra produsentenes
  modellnavn. Klassen er den vanligste for modellen. Piloter kan stole på den, så bare klasser som er kontrollert mot
  produsentens side eller sertifikatet, vises som sikre (`CHECKED`, med hvor og når). Resten vises som ikke kontrollert
  og fylles ikke inn på egne vinger. De mest fløyne og de nyeste modellene kontrolleres først. Nyere modeller legges inn selv om ingen turer har dem ennå. Klasse vi ikke har
  kontrollert, står tom.
- Turene skrives ikke om. Summene per pilot får turene per vingetekst (`sums.g`), og teksten kobles til en modell når
  den leses (`matchGlider`). En bedre regel eller en ny modell gjelder da med en gang, uten skriving til databasen.
- Er koblingen usikker, står teksten som ukjent. Eieren kan rette en tekst (app_kv «wings:fix»).
- Størrelsen er ikke en del av modellen, men vises for seg.
- Egne vinger får modellen som `model` på vingen, valgt av brukeren eller koblet når navnet bare kan bety én modell.

## Konsekvenser
- Vingesiden følger samme innsyn som Klubbpiloter, og ingen nye opplysninger om pilotene lagres: bare en opptelling av
  det som alt står på turene.
- Første gang telles vingene for alle pilotene i bolker fra cron (høyst 2000 piloter per kjøring), så siden kan vise
  «telles opp ennå» en stund.
- Registeret må holdes ved like når nye vinger kommer. Tekster som ikke kobles, står på vingesiden, og er en liste
  over hva som mangler.

## Alternativer som ble vurdert
- **Hente et register fra en database på nett:** de vi fant, er bare søkesider, og vilkårene for å bruke dataene er
  ikke avklart.
- **Skrive modellen inn på hver tur:** hundretusener av skrivinger, og må gjøres på nytt for hver forbedring.
- **Kolonne med indeks på normalisert tekst:** krever en indeks over alle turene og løser ikke koblingen, som må gjøres
  i kode uansett.
