# Beslutningsnotater

Valg som binder flyloggen for lengre tid. Nye notater får neste nummer og følger [malen](template.md).

| Nr. | Beslutning | Status |
|---|---|---|
| [0001](0001-egen-worker-pa-flights-hofstad-net.md) | Egen Worker og eget repo på flights.hofstad.net | Vedtatt |
| [0002](0002-cloudflare-access.md) | Cloudflare Access foran hele siden | Vedtatt, endret av [0006](0006-apen-forside-og-personvern.md) og [0008](0008-tilgang-gis-i-appen.md) |
| [0003](0003-streng-csp-og-egne-biblioteker.md) | Streng CSP, Trusted Types og biblioteker fra egen opprinnelse | Vedtatt |
| [0004](0004-data-om-klubbpiloter.md) | Data om klubbpiloter uten egne brukere | Vedtatt |
| [0005](0005-flere-brukere-med-tilgangsliste.md) | Flere brukere med tilgangsliste | Erstattet av [0037](0037-konto-avgjor-tilgangen.md) |
| [0006](0006-apen-forside-og-personvern.md) | Åpen forside og personvernside, Access foran API-et | Vedtatt, personvernsiden erstattet av [0029](0029-personvern-pa-hofstad-net.md) |
| [0007](0007-valgfritt-design-fjord.md) | Valgfritt design «Fjord» ved siden av standarddesignet | Erstattet av 0035 |
| [0008](0008-tilgang-gis-i-appen.md) | Tilgang gis i appen, og Workeren avgjør hvem som slipper inn | Erstattet av [0037](0037-konto-avgjor-tilgangen.md) |
| [0009](0009-bokmerket-laster-koden.md) | Bokmerket for kilden laster koden fra flyloggen | Vedtatt |
| [0010](0010-konkurranser-fra-uoffisielle-kilder.md) | Konkurranser hentes fra kilder uten offisielt API | Vedtatt |
| [0011](0011-sikkerhetskopi.md) | Sikkerhetskopi i egen bøtte | Vedtatt |
| [0012](0012-innholdets-sum-i-adressen.md) | Skript og stilark har summen av innholdet i adressen | Vedtatt |
| [0013](0013-startstedsregisteret-skrives-av-eieren.md) | Startstedsregisteret skrives bare av eieren, og andre sender forslag | Vedtatt |
| [0014](0014-klubbdata-i-egen-database.md) | Klubbdata i egen database, med egne kolonner og lagret analyse | Vedtatt |
| [0015](0015-publisering-etter-testene.md) | Publiseringen venter på bygget og nettlesertestene | Vedtatt, endret 24.12.2026 (kø før sammenslåing, rollback) |
| [0016](0016-malinger-og-logger.md) | Egne målinger, med navn fra OpenTelemetry og mål for tjenesten | Vedtatt |
| [0017](0017-grenser-for-api-et.md) | Grenser per token for API-et | Vedtatt |
| [0018](0018-en-tur-en-gang-og-tall-med-grenser.md) | Hver tur lagres én gang, og serveren setter grenser for tallene | Vedtatt |
| [0019](0019-app-pa-telefonen-og-del-til.md) | Flylogg som app på telefonen, med «del til» gjennom en service worker | Vedtatt |
| [0020](0020-migreringer-og-kolonner-fra-data.md) | Versjonerte migreringer, og feltene i klubbturene som kolonner regnet ut fra data | Vedtatt |
| [0021](0021-modellvaer-til-turene.md) | Modellvær til turene fra et værarkiv, per rute og dag | Vedtatt |
| [0023](0023-vaervarsel-og-det-som-var-varslet.md) | Værvarsel per rute og dag, og det som var varslet | Vedtatt |
| [0024](0024-oppgaver-i-xctrack-formatet.md) | Oppgaver for lokal flying i XCTracks format, laget og scoret i Flylogg | Vedtatt |
| [0025](0025-modellvaer-fra-vaertjenesten.md) | Modellværet kommer fra værtjenesten | Vedtatt |
| [0026](0026-malt-skybase-fra-stasjonene.md) | Målt skybase og temperaturfall fra værstasjonene | Vedtatt |
| [0027](0027-analyse-av-klubbspor-paa-serveren.md) | Analysen av klubbsporene går også på serveren | Vedtatt |
| [0028](0028-felles-innlogging-pa-tvers.md) | Felles innlogging på tvers av sidene med et hint | Vedtatt |
| [0029](0029-personvern-pa-hofstad-net.md) | Personvernet står på den felles personvernsiden på hofstad.net | Vedtatt, siden flyttet til appen 1.1.2027 |
| [0030](0030-flydager-til-vaertjenesten.md) | Tall per startsted og dag fra klubbturene går til værtjenesten | Vedtatt |
| [0031](0031-kildene-star-utenfor-repoet.md) | Navnene og adressene på kildene står utenfor repoet | Vedtatt |
| [0032](0032-luftrom-fra-felles-tjeneste.md) | Luftrommet kommer fra den felles luftromstjenesten | Vedtatt |
| [0033](0033-vingeregister.md) | Eget vingeregister, og vingeteksten kobles når den leses | Vedtatt |
| [0034](0034-tekst-fra-startstedsregisteret.md) | Teksten om flystedene leses fra startstedsregisteret | Vedtatt |
| [0035](0035-felles-utseende-fra-konto.md) | Toppfelt, meny, farger og skrift fra fellespakken i Konto | Vedtatt |
| [0036](0036-ett-sted-per-fjell.md) | Ett startsted per fjell, med startene under og stedsnavnet som navn | Vedtatt |
| [0037](0037-konto-avgjor-tilgangen.md) | Konto avgjør tilgangen, og administrasjonen brukes bare på egen adresse | Vedtatt |
| [0038](0038-vingeformer-i-repoet.md) | Formen og fargene til vingene i 3D ligger i repoet | Vedtatt |
| [0039](0039-vingefakta-og-testlenker.md) | Fakta om vingene og lenker til testene ligger i repoet | Vedtatt |
| [0040](0040-nytt-utstyr-og-produsentregister.md) | Ukentlig sjekk av nytt utstyr fra testlista og et produsentregister | Vedtatt |
| [0041](0041-klubbturene-for-vip.md) | Klubbturene kan leses med en rettighet fra Konto (VIP) | Vedtatt |
| [0042](0042-sporsmal-om-turene.md) | Spørsmål om turene tolkes av en språkmodell, svaret kommer fra databasen | Vedtatt |
| [0043](0043-omregning-av-egne-turer-pa-serveren.md) | Egne turer regnes om på serveren når analysen endres | Vedtatt |
| [0044](0044-spor-i-versjoner.md) | Nye spor lagres som versjoner, og turen peker på den gjeldende | Vedtatt |
| [0045](0045-egne-turer-uten-nett.md) | Egne turer kan leses uten nett | Vedtatt |
| [0046](0046-ruter-og-sporsmal-for-vip.md) | Ruter på tvers av alle turer, og spørsmål for VIP og Admin | Vedtatt |
| [0047](0047-rask-publisering.md) | Rask publisering, med hele settet nettlesertester etter publiseringen | Vedtatt |
| [0048](0048-egen-tekst-for-startstedene.md) | Egen tekst for startstedene, skrevet om maskinelt og kontrollert mot originalen | Vedtatt |
| [0049](0049-bilder-pa-klubbturene.md) | Bildene på klubbturene og startstedene lagres hos oss, i to størrelser | Vedtatt |
| [0050](0050-vingedokumenter-som-lenker.md) | Lineplan og håndbøker til vingene som lenker til produsenten, ikke kopier | Vedtatt |
| [0051](0051-produsentsider-og-logoer.md) | Egne sider for produsentene, med logoen deres | Vedtatt |
| [0052](0052-hvem-flyr-hva.md) | Hvem flyr hva: vingene per klubb, fylke, landsdel og land | Vedtatt |
