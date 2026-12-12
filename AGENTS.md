# AGENTS.md

Instruksjoner for kodeagenter og andre som jobber i repoet. Beskrivelsen står i [README.md](README.md).

## Kommandoer

| Kommando | Når |
|---|---|
| `npm ci` | Etter kloning og etter endringer i `package-lock.json` |
| `npm run test:unit` | Etter endringer i `src/` eller `scripts/` |
| `npm run build && npm run check` | Etter endringer i `public/`, før hver pull request |
| `npm run build && npm run test:e2e` | Nettlesertestene. Etter endringer i `public/` eller `src/`. Første gang: `npx playwright install chromium` |
| `npm run dev` | For å teste lokalt på http://localhost:4341/ |

## Regler

- Følg de felles retningslinjene i https://github.com/hofstadnet/guidelines.
- Alle endringer går via pull request med grønne sjekker. Ikke push til `main`.
- Endringer i Cloudflare gjøres i `infra/` eller `wrangler.jsonc`, aldri i dashbordet.
- Ingen hemmeligheter, tokens, e-postadresser eller persondata i repoet: ikke i kode, tester, eksempler eller
  commit-meldinger. Lokale data (`.state/`, `testdata/`, eksporter) holdes utenfor git.
- Content-Security-Policy tillater ikke innebygd kode eller style-attributter, og Trusted Types sender all HTML
  gjennom DOMPurify (`public/js/security.js`). Nye eksterne tjenester må legges inn i `public/_headers`.
- Skript, stilark og skrifter lastes bare fra egen opprinnelse. Nye biblioteker legges til som npm-pakker og
  kopieres av `scripts/vendor.mjs`.
- Workeren sjekker innloggingen fra Access selv (`src/access.js`). Testbrukerne finnes bare lokalt.
- Logger fra Workeren har aldri IP, nettleserinfo, spørrestrenger eller innhold fra forespørselen.
- Data om klubbpiloter er bare for eieren, og aldri i `/api/v1` eller `/api/mcp`. Workeren henter aldri noe fra
  flightlog.org.
- Arbeidsflyter: actions låst til SHA med versjonen i en kommentar, minst mulig `permissions`, og tokenene bare i
  miljøene.
- Valg som binder siden for lengre tid, får et beslutningsnotat i [docs/decisions/](docs/decisions/README.md).
- Oppdater dokumentasjonen i samme pull request som endringen.
- Feil som oppdages i drift, får en nettlesertest i `tests/e2e/` med oppdiktede data, så de ikke kommer tilbake. Aldri
  ekte piloter, steder eller spor i testdataene.
