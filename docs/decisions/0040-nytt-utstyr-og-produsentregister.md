# 0040: Ukentlig sjekk av nytt utstyr fra testlista og et produsentregister

- **Status:** Vedtatt

## Bakgrunn
Eieren vil se når nye vinger, seler og nødskjermer kommer på markedet, så vingeregisteret kan holdes oppdatert. Lista
over godkjent utstyr hos et testorgan viser hva som blir sertifisert, og produsentene viser modellene sine på egne
sider. Ingen av dem har et åpent API. Vilkårene hos ett testorgan forbyr dyplenker og automatisk lesing, så det leses
ikke. For lista som brukes, fant vi ingen vilkår, og robotreglene stopper den ikke.

## Beslutning
- Produsentregisteret ligger i `src/makers.js`: navnet som i vingeregisteret, forsiden og sidene der modellene står,
  med mønsteret for lenkene til modellene. Produsenter kan nevnes i repoet
  ([beslutning 0031](0031-kildene-star-utenfor-repoet.md)).
- Testlista står i oppsettet for kildene (`server.market`), ikke i repoet, som andre kilder uten åpent API.
- Workeren leser sidene én gang i uka (`src/market.js`), bare den første siden per type i testlista og én side per
  produsent og type. Robotreglene sjekkes før hver produsentside, og en produsent som stenger for roboter, leses ikke.
- Bare navn, produsent, testnummer, dato og lenken til modellsiden tas vare på (app_kv «market:watch»). Ingen bilder,
  tekst eller tekniske data hentes på denne måten.
- Funnene vises bare for eieren, under Klubb › Vinger. Ingenting legges inn i vingeregisteret av seg selv: eieren
  avgjør, og modellene legges inn i `src/wingdata.js` og `src/wingspecs.js` med kilde som før.
- Første gang en kilde leses, regnes seler, nødskjermer og blandede sider som kjent fra før. Vinger som mangler i
  registeret, vises alltid.

## Konsekvenser
- Nye produsenter legges inn i `src/makers.js` etter at sidene og robotreglene er sjekket for hånd.
- Endrer en side oppbyggingen, gir den ingen funn, og jobben `market` melder feil på Status når den ikke kan leses.
- Personvernsiden sier at serveren leser disse sidene uten noe om brukerne.
