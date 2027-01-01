# 0049: Bildene på klubbturene og startstedene lagres hos oss, i to størrelser

- **Status:** Vedtatt

## Bakgrunn
Noen piloter har lagt et bilde på turen hos kilden. Eieren vil se bildene i Flylogg, og at turene med bilde har et
bildeikon i listene. Kilden merker slike turer med et eget ikon i turlistene, og hver tur har ett bilde. Anslaget
1.1.2027 var rundt 28 000 bilder blant klubbturene, omtrent 6,5 GB som originaler.

## Beslutning
- Bildeikonet i turlistene hos kilden lagres som `photo: true` på turen (bare på turene som har det, så data for de
  andre turene er uendret). Turer som ble hentet før dette, merkes av den faste jobben «photos» fra rådataene i R2.
- Bokmerket henter bildet i eierens nettleser, som sporene, høyst 400 per kjøring, nyeste først. Workeren henter aldri
  noe fra kilden (beslutning 0004).
- Siden tegner bildet på nytt i to størrelser, høyst 1600 og 480 px, som JPEG. Det fjerner all metadata, og Workeren
  vasker bildet i tillegg (`src/metaclean.js`). Originalen lagres ikke. Tursiden lenker til turen hos kilden.
- Bildene ligger i R2 under `xp/<eier>/`, og én rad per bilde i `ext_photos` i klubbdatabasen. De har samme tilgang som
  turen: eieren og den som har klubbturene fra Konto, ikke skjulte piloter, og aldri i det åpne API-et eller MCP.
- Bildene slettes med piloten, og med brukeren som hentet dem.
- Bildet av startstedet hos kilden (ett per sted, rundt 2 300 steder) hentes på samme måte, etter bildene på turene og
  bare av eieren. Det lagres under `sp/` i R2 og i `fl_photos` med adressen det kom fra, så et byttet bilde hentes på
  nytt. Det hører til startstedsregisteret og ses av alle innloggede, som beskrivelsen, med «Fra brukerne hos …».

## Konsekvenser
- Omtrent 6 GB ekstra i R2 (rundt 1 krone i måneden, 2 med sikkerhetskopien), og noen få MB i databasen. Stedsbildene
  er en liten del av det (rundt 0,5 GB).
- Kilden er treg (3–20 sekunder per bilde i januar 2027), så alle bildene kommer først etter mange kjøringer av
  bokmerket. Ikonet vises med en gang.
- Et bilde som piloten bytter på en tur hos kilden, hentes ikke på nytt. Et byttet stedsbilde hentes på nytt.

## Alternativer som ble vurdert
- **Vise bildet rett fra kilden:** ingen lagring, men nettleseren til hver som ser turen, ville kontaktet kilden, og
  bildet forsvinner hvis det fjernes der.
- **Lagre originalen:** omtrent 50 % mer plass for bilder som sjelden vises større enn 1600 px.
