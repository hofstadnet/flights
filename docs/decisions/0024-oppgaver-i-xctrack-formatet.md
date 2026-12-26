# 0024: Oppgaver for lokal flying i XCTracks format, laget og scoret i Flylogg

- **Status:** Vedtatt

## Bakgrunn
De fleste turene er lokale, og uten et mål flyr en ofte «i blinde». En oppgave med start, vendepunkter og mål, som i en
konkurranse, gir noe å fly etter og er trening til konkurranser. Pilotene navigerer allerede med XCTrack, Flyskyhy eller
SeeYou Navigator på telefonen, og XCTracks oppgaveformat (`.xctsk` og QR-koder med `XCTSK:`) er blitt det vanlige i
konkurranser. Ingen av verktøyene som lager oppgaver, kjenner stedene og turene i Flylogg, og ingen scorer egne turer mot
tidligere forsøk på samme oppgave.

## Beslutning
Flylogg lager oppgavene og scorer turene, men navigerer ikke i lufta. Oppgaven sendes til appen i lufta med QR-kode
(versjon 2) eller fil (versjon 1) i XCTracks format, og kan leses inn fra det samme formatet. Oppgavene lagres per
bruker i `kv` under `tasks`, med strenge regler for hvert felt på serveren (`src/tasks.js`), og bare eieren ser dem.
Scoringen gjøres i nettleseren fra sporet (`public/js/tasks.js`), med versjon på resultatet, så den kan regnes om.
QR-koden tegnes med npm-pakken `qrcode-generator`, kopiert av `scripts/vendor.mjs`.

Forslag til oppgaver for en dag (enkel, middels og vanskelig) lages i nettleseren fra værvarselet (`GET /api/forecast`)
og egne turer fra stedet: lengdene fra XC-distansene der, vendepunktene på termikk fra turene, og første etappe mot
vinden. Vanskelighetsgraden tar hensyn til sikkerhet: ingen forslag når vinden eller kastene er for sterke, og ingen
vanskelig oppgave med mye vind i høyden. Grenselagshøyden i modellen brukes ikke som termikktopp, fordi den følger
høyden som faktisk ble fløyet bare svakt. Skybasen fra temperatur og duggpunkt brukes som tak.


Luftrommet hentes av serveren fra en åpen luftromskilde, som er laget for paraglidere i Norge og oppdateres etter
AIRAC-syklusene. Oppgavene viser laveste tak i kontrollert luftrom langs ruta, fordi TMA-er ofte er grensen for hvor
høyt en kan stige lokalt. Dataene er tolket «uten ansvar», så siden sier alltid at AIP og NOTAM må sjekkes.

## Konsekvenser
- Oppgavene virker i XCTrack og andre apper som leser formatet, uten noe nytt hos dem.
- Endrer XCTrack formatet, må `public/js/tasks.js` følge med. Formatet har vært stabilt siden 2019, og fila tar imot begge
  versjonene og den komprimerte QR-koden.
- Scoringen er en forenkling av konkurransereglene: målet er alltid en sylinder, og høyde og frister sjekkes ikke.
- Oppgavene deles ikke med andre ennå. Deling i klubben (felles oppgaver og resultatliste) krever en ny beslutning om
  hvem som ser hva.

## Alternativer som ble vurdert
- **Bare lenke til eksterne verktøy:** ingen av dem bruker stedene og turene i Flylogg, og ingen scorer egne forsøk.
- **Egen navigasjon i nettleseren under flyturen:** appene på telefonen gjør det bedre, med vario, luftrom og lyd.
- **Egen tabell i D1:** oppgavene er få og små per bruker, og `kv` har allerede versjon, sammenslåing ved samtidig
  lagring og sikkerhetskopi.
