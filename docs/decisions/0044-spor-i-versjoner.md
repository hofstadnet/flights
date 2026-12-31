# 0044: Nye spor lagres som versjoner, og turen peker på den gjeldende

- **Status:** Vedtatt

## Bakgrunn
Når en tur fikk et nytt spor (en vario-fil som erstatter sporet fra appen, eller et spor til en tur ført for hånd),
skrev nettleseren sporet over `t/<id>` i R2 før turen ble lagret i D1. Feilet lagringen av turen (nettet, en lagring i en
annen fane, en feil i tallene), lå det nye sporet under de gamle tallene og den gamle synligheten. R2 og D1 kan ikke
endres i én transaksjon. Funnet F04 i Codex-vurderingen 30.12.2026 (forslag H08 i forrige vurdering).

## Beslutning
- Nettleseren laster opp nye spor som en egen versjon, `t/<id>/<v>`, der `v` er en tilfeldig id fra nettleseren
  (`saveCandidate` i `public/js/app/import.js`). En versjon endres aldri: samme `v` en gang til gir 409.
- Turen peker på versjonen med `track.v`. Først når turen er lagret i D1 med den nye `track.v`, er sporet byttet. Turen
  kan bare peke på en versjon som finnes og er lastet opp av eieren (ellers 400 eller 403).
- Etter byttet ryddes den forrige versjonen, og versjoner fra avbrutte importer som er eldre enn en time
  (`sweepTracks` i `src/trackkey.js`). En fersk versjon kan høre til en import i en annen fane, og får stå.
- Alt som leser sporet, finner nøkkelen fra turen (`trackKey`/`trackKeyOf`). Turer fra før har sporet i `t/<id>`, og
  det virker som før, også for sider som er lastet før endringen (uten `v`).
- Sletting av turen sletter alle versjonene.

## Konsekvenser
- En avbrutt import etterlater enten hele den gamle turen med det gamle sporet, eller hele den nye.
- En versjon som aldri ble tatt i bruk, ligger til neste bytte på samme tur, til turen slettes, eller til brukeren
  slettes (alle spor merket med eieren). Den er merket med eieren som før.
- Ny kode som leser spor fra R2, må bruke `trackKey`, ikke `'t/' + id`.
- Sikkerhetskopien tar `t/` med alle versjonene, som før.

## Alternativer som ble vurdert
- **Lagre turen først og sporet etterpå:** feil omvendt (nye tall på gammelt spor).
- **Flytte sporet fra et venteområde til `t/<id>` etter lagringen:** kopien kan feile etter at turen er lagret, så det
  samme problemet kommer tilbake, bare sjeldnere.
- **Sjekksummen av innholdet som versjon:** samme fil to ganger ville ha samme nøkkel, og en tilfeldig id er enklere å
  holde uforanderlig.
