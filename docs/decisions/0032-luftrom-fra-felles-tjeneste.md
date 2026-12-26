# 0032: Luftrommet kommer fra den felles luftromstjenesten

- **Status:** Vedtatt

## Bakgrunn
Flyloggen hadde tre kilder for luftrom: en fil nær klubbens flysteder, en fil for Norge tolket fra AIP (til oppgavene og
taket over et punkt) og appkoblingen utenfor klubbens region. De ga ulike soner og grenser på ulike kart, og Været
trengte det samme. Eieren ville ha én felles tjeneste, ikke flere av samme slag.

## Beslutning
Luftrommet kommer bare fra den felles luftromstjenesten (hofstadnet/airspace) over service binding `AIRSPACE`, med
kontrakten i `contracts/rpc/AirspaceApi.json`. Jobben «airspace», kopien i R2 og luftrommet fra appkoblingen er tatt
bort. Svarer ikke tjenesten, viser siden det siste svaret med tidspunktet, eller at luftrommet mangler, aldri at det ikke
finnes noe.

## Konsekvenser
Alle kartene, 3D og oppgavene viser de samme sonene, med samme kreditering og merknaden om at AIP og NOTAM gjelder.
Flyloggen kan ikke publiseres før tjenesten finnes, fordi bindingen krever den. Nedre grenser over bakken (GND) som ikke
er null, regnes som meter over havet i taket langs oppgaven, som før.

## Alternativer som ble vurdert
Å beholde hentingen i Flyloggen og la Været spørre Flyloggen: da ligger luftrom i turtjenesten, og flere sider blir
avhengige av den. Å bygge det samme inn i begge: dobbelt vedlikehold og fare for ulikt luftrom.
