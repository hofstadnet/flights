# 0028: Felles innlogging på tvers av sidene med et hint

- **Status:** Vedtatt

## Bakgrunn
Flylogg, værsiden (wx) og statussiden har samme Access-team og samme Google-innlogging. Access gir derfor en ny side en
økt uten å spørre Google igjen. Men Access står bare foran `/api/` (beslutning 0006), og forsiden kan ikke se om man er
innlogget på en annen side. Man måtte trykke «Logg inn» på hver side. Eieren vil logge inn én gang og være inne overalt.

## Beslutning
- Når en side får svar fra API-et som innlogget, setter den informasjonskapselen `hn_innlogget=1` på hele domenet
  (`public/js/sso.js`). Den har ingenting om personen og varer i ett døgn, omtrent som økten i Access, og fornyes hver gang en side ser at man er innlogget.
- Finner en side hintet og ingen økt, går den én gang til `/api/login`. Access sender rett tilbake med en økt, og
  siden er innlogget uten et trykk. Ett forsøk per fane (sessionStorage). Ga forsøket ingen økt, fjernes hintet.
- Uten hint, uten nett, uten tilgang på siden eller etter ett forsøk vises den vanlige forsiden.
- Hintet er aldri grunnlag for tilgang. Serveren ser bort fra det og sjekker tokenet fra Access som før
  (`src/access.js`).
- «Logg ut» fjerner hintet og går til utloggingen i Access, som tilbakekaller økten for alle appene i teamet.
- Samme fil (`sso.js`) og samme test ligger i flights, wx og status, og endres i alle tre.

## Konsekvenser
- Ett trykk og ingen Google-spørsmål på side nummer to. Utløpte økter fornyes også uten trykk så lenge den globale
  økten i Access varer.
- Informasjonskapselen sendes også til de andre adressene på domenet. Den står på personvernsiden.
- Den globale økten i Access (standard 24 timer) styrer hvor ofte Google spør. Den settes ikke her.
- Alle adresser på domenet kan sette hintet, også senere underdomener. Det verste et slikt hint kan gjøre, er én tur
  innom `/api/login` per fane: `/api/login` sender bare til faste adresser og gir ingen innlogging i andres navn.
- Med hint og utløpt økt hos Google blir forsiden én gang per fane en Google-innlogging. Derfor varer hintet bare et døgn.

## Alternativer som ble vurdert
- Access foran hele vertsnavnet: gir automatisk innlogging, men fjerner den åpne forsiden (0006).
- Én Access-app for alle sidene: gir ikke mer felles økt, og gjør tokenene gyldige på tvers.
- Bare lokalt minne per side: fjerner trykket ved senere besøk, men ikke på første besøk på hver side.
