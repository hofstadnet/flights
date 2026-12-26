# 0013: Startstedsregisteret skrives bare av eieren, og andre sender forslag

- **Status:** Vedtatt

## Bakgrunn
Startstedsregisteret (`fl_sites`, `fl_nocoord` og detaljene fra startstedssidene) er felles for alle brukere. Det leses
i appen, i `/api/v1/sites` (som startstedsregisteret til klubben bruker) og i MCP-verktøyet `search_sites`. Gjennomgangen i desember
2026 viste at alle innloggede kunne legge inn nye startsteder, detaljer som manglet, og overskrive eller slette
startsteder uten koordinater. Falske navn, personopplysninger i fritekst og lenker til falske sider gikk da rett ut i
API-et og til AI-assistenter som leser MCP-svarene.

## Beslutning
- Bare eieren av siden skriver i registeret. Hver rad i `fl_sites` får `updated_by` (hvem som skrev den, eller hvem
  forslaget kom fra).
- Det andre brukere henter med bokmerket, og som mangler i registeret, lagres som forslag i `fl_suggestions`: ett per
  startsted, type og bruker, høyst 20 000 ventende per bruker. Typene er nytt startsted med koordinater, uten koordinater,
  detaljer fra startstedssiden og posisjon anslått fra sporene.
- Eieren ser forslagene under Innstillinger › kilden og godtar eller avviser alt fra én bruker om gangen
  (`GET/POST /api/flsites/suggestions`). Et godtatt forslag endrer aldri det som står i registeret fra før.
- Detaljene har en hviteliste: bare de kjente feltene på startstedssiden, bilder bare fra kilden med `start_id`, og
  lenker bare som vanlige http(s)-adresser uten brukernavn eller port. Detaljene tolkes på nytt ved lesing, så
  hvitelisten gjelder også rader som er lagret før.
- `/api/v1/sites` og `search_sites` sier at tekstene er skrevet av tredjepart (`source` og `note`). I MCP står merknaden
  først, som egen tekst.

## Konsekvenser
- Registeret kan ikke forgiftes av andre innloggede. Det de henter, går ikke tapt, men venter på eieren.
- Brukeren som sendte forslag, ser sine egne posisjoner på klubbkartet før eieren har godtatt dem, men ikke i
  navneforslagene.
- Eieren må se over forslagene av og til. Forslag som registeret allerede har, fjernes når lista åpnes.
- Formen på `/api/v1/sites` er den samme, med to nye felt øverst. Felt som ikke står i hvitelisten, er ikke lenger med i
  `fields`.

## Alternativer som ble vurdert
- **Bare avvise skriving fra andre:** enklest, men startsteder fra klubbene til andre brukere ville gått tapt.
- **Godkjenne hvert forslag for seg:** mer kontroll, men tusenvis av forslag fra én henting blir for mye å gå gjennom.
  Per bruker holder, siden det er brukeren eieren må stole på.
- **Hviteliste for lenkenes domener:** lenkene går til klubbsider og andre steder det ikke finnes en liste over, så det
  ville fjernet de fleste ekte lenkene.
