---
name: test-og-levering
description: Test, lever og kontroller en endring i flights fra start til drift, med fallgruvene vi har gått i (nettlesertester i skyøkter, testdata, tunge spørringer, merge-køen og kontrollen etterpå).
---

# Test og levering i flights

Bruk denne når en endring i flights er klar til å testes, og til den er kontrollert i drift. Den samler det vi har
lært av å levere mange pull requests i dette repoet. Vurderingen før arbeidet står i
[flerperspektiv-vurdering](../flerperspektiv-vurdering/SKILL.md), feilsøking og tilbakerulling i drift i
[docs/drift.md](../../../docs/drift.md), og de felles reglene i
[testing.md](https://github.com/hofstadnet/guidelines/blob/main/testing.md).

## 1. Før testene

- Start grenen fra siste `main`. Er en tidligere pull request fra samme gren slått sammen, er fjerngrenen slettet: start
  grenen på nytt fra `main` og push som vanlig.
- Ingen kildenavn, ekte piloter, steder, spor eller adresser i noe som skal i git, heller ikke i testdata eller
  commit-meldinger (`AGENTS.md`). Oppdiktede steder ligger langt fra ekte startsteder.

- Nye valg, lister og knapperader følger `docs/like-funksjoner.md` i account og bruker klossene i fellespakken
  (`.seg`, `.hn-crumbs`, `.hn-empty`, `scopeSeg` i `common.js` for Alle/Klubb/Mine). Valget står i adressen eller i
  prefs, og vind er i m/s.

## 2. Testene

| Hva | Slik |
|---|---|
| Enhetstester | `npm run test:unit`. Kjør bare filen som feilet mens du retter (`node --import ./tests/support/register.mjs --test tests/unit/<fil>`). |
| Nettlesertester | `npm run build` først: testene bruker det ferdige bygget, så uten nytt bygg tester de gammel kode. |
| I en skyøkt | `PW_CHROMIUM=/opt/pw-browsers/chromium npx playwright test --trace off`. Playwright i repoet ber om en annen nettleserversjon enn den som er installert. |
| Port opptatt | `pkill -f "wrangler dev"; pkill -f workerd` før kjøringen. En lokal stakk med andre tjenester må også stoppes, ellers binder testene seg til den. |
| Tid | Hele kjøringen tar rundt 9 minutter. Kjør i forgrunnen med en tidsgrense under 10 minutter, eller én del: `--project 3d` eller `--project resten`. |
| Lasttest | `npm run test:load` (5–8 min) når utregningene for klubbdataene endres. |

Fallgruver i testdataene:

- Egne startsteder deles med alle brukere. En test som lager et nytt startsted, må bruke en posisjon langt fra `START`
  i `tests/e2e/fixtures.mjs`.
- Serveren avviser en tur med samme spor eller samme id fra kilden for samme eier (409). To like turer i en test må ha
  forskjellige spor.
- 1–3 egne turer uten åpne spørsmål får det korte importkortet, ikke hele tabellen. Tester som trenger tabellen, bruker
  første import eller en ukjent vinge.
- Hver testfil tømmer databasen først. En test som bare består på andre forsøk, er ustabil og rettes. Vent på en
  tilstand på siden, aldri på tid.
- En fremmed side i en test er en falsk vert med `page.route`, fordi CSP-en stopper skjemaer til andre adresser.
- En tur med et ukjent startsted skal ikke knekke siden: bruk `siteMain(x)?.` i ny kode.
- Feil som ble funnet i drift, får en nettlesertest med oppdiktede data i samme pull request.

Fallgruver når hele Flylogg testes som piloten bruker den (målinger, mobil og PC, treg og nede tjeneste):

- Mål med én nettleser om gangen. Flere samtidig på samme maskin ga 3–5 ganger for høye tall.
- «Klar» er en bestemt ting på siden (`#list tbody tr`, `#v3d canvas`), ikke at teksten står stille: lister som tegnes i
  bolker og sider med lite tekst gir ellers tall som ikke stemmer.
- `page.goto` til samme adresse med bare ny hash bytter ikke side. Gå via en annen side, ellers blir vinduer og
  fullskjerm stående, og resten av stegene feiler.
- Test Tilbake mens et vindu (`dialog`) er åpent, og hver side med `/api/` gjort treg (+3 s) og nede (503): siden skal
  si at den henter eller hva som er galt, aldri være tom.
- Uten Konto koblet til (Flylogg alene i `wrangler dev`) mangler Del-knappene og menyen fra fellespakken. Det er ikke
  en feil; mål det «normale» med hele stakken koblet sammen.
- En tjeneste som ikke svarer, skal gi 502/503, ikke 500, og «får ikke sjekket» skal skilles fra «nei» (503 mot 403).
- Bredde-sjekker på dokumentet fanger ikke knapper som klippes inne i et kort: sjekk at knappene ligger innenfor kortet.
- Noe som bare skal skje med mus (kort ved hover o.l.), styres av `e.pointerType === 'mouse'`, ikke av
  `matchMedia('(hover: hover)')` eller `(pointer: fine)`: en PC med berøringsskjerm svarer nei på dem selv med mus. Test
  med `hasTouch: true` og bred skjerm (`forhandsvisning.spec.mjs`).

## 3. Spørringer mot databasene

De fleste driftsproblemene har kommet fra spørringer som leste mye mer enn ventet mot klubbdatabasen.

- Les spørreplanen: `tests/unit/plans.test.mjs` stopper planer som skanner hele tabeller. Nye spørringer mot klubbdata
  legges inn der.
- `LEFT JOIN` mot en korrelert gruppering regnes én gang per rad. Bruk `UNION ALL` og `GROUP BY`, eller `INDEXED BY` når
  planleggeren velger feil.
- Faste jobber står over mens bremsen er på, og omregninger venter med `pace()` (`AGENTS.md`). Nye omregninger tas med i
  lasttesten.
- Nye tabeller og kolonner med `addColumn`. Engangssteg sist i `src/migrate.js`, og de endres aldri etter at de har
  kjørt i drift.

## 4. Pull requesten

- Tittelen blir commit-meldingen: hva som er endret, på norsk, uten eksterne tjenester og uten detaljer om sårbarheter.
- Beslutningsnotat: ta nummeret rett før pull requesten lages (høyeste på `main` + 1). Parallelle økter tar ofte samme
  nummer, og `npm run check` stopper det.
- Oppdater `docs/funksjoner.md`, `README.md` og personvernsiden i hofstadnet/app (`src/personvern-tekst.js`) i samme omgang når det trengs.
- Slå på auto-merge. Køen tester grenen sammen med det som ligger foran, så grenen trenger ikke være oppdatert.
- Pull requesten kjører bare et utvalg nettlesertester (`rask`). Kjør testfilene for det du har endret lokalt først, og
  legg nye tester i en fil som heter som koden (`src/x.js` → `tests/e2e/x.spec.mjs`), så tas de med i utvalget.
- Følsomme stier (`AGENTS.md`, flerperspektiv-vurdering steg 3) får `/code-review` før sammenslåing.
- En rød sjekk rettes. Ingen tester hoppes over for å bli grønn.

## 5. Etter sammenslåing

Grønne sjekker er ikke nok. Kontroller i drift:

1. Publiseringen i `ci.yml` gikk grønt etter sammenslåingen, og jobbene `etter (3d)` og `etter (resten)` (hele settet
   nettlesertester, et kvarter etter). Feiler de, er Workeren satt tilbake og issuen «Nettlesertestene feilet etter
   publisering» åpen: rett feilen framover med en ny pull request ([docs/drift.md](../../../docs/drift.md#rask-publisering)).
2. Helsesjekken `/api/v1/health` og Status viser ingen feil på jobbene.
3. Siden er lastet helt på nytt før du vurderer den. Navigering med `#` beholder de gamle modulene og stilarket.
4. Siden virker både på egen adresse og under den samlede siden (`/flylogg/`), på mobil og på PC.
5. Etter en endring i spørringer eller jobber: se svartidene og feilene den neste timen ([docs/drift.md](../../../docs/drift.md#databasen-er-opptatt)).

## Det bare eieren gjør

Godkjenning av endringer i `infra/`, nye hemmeligheter og variabler i GitHub, og sletting av data i drift. Samle det
eieren må gjøre i én melding, med ferdige kommandoer.
