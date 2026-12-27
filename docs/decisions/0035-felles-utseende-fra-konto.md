# 0035: Toppfelt, meny, farger og skrift fra fellespakken i Konto

- **Status:** Vedtatt

## Bakgrunn
Flylogg, Været og Status skal se ut og virke som ett produkt på app.hofstad.net (beslutning 0003 i hofstadnet/app),
og eieren ville ha samme bakgrunn, ikoner og meny på alle delene. Flylogg hadde egne farger, sin egen sidemeny og et
valgfritt design «Fjord» ([0007](0007-valgfritt-design-fjord.md)).

## Beslutning
- Flylogg laster fellespakken v1 fra Konto (`konto/shell/v1/tokens.css`, `badges.css`, `shell.css` og `shell.js`)
  over bindingen (`src/konto.js`), som Status og Været. Fargene, skriftene (Inter og Inter Tight) og bakgrunnen kommer
  derfra.
- `public/js/shell.js` henter menyen fra `api/produkt/v1/meny` og kaller `mountShell({ part: 'flylogg' })`. Da skjules
  Flyloggs egen sidemeny og menylinja nederst, og det som ikke er i menyen (Søk, Konkurranser, Innstillinger,
  Personvern og Logg ut), står i bunnteksten.
- Reserve: svarer ikke Konto, får siden tomme filer og en `mountShell` som ikke gjør noe. Da står sidemenyen og
  fargene i `styles.css` igjen. Fargene der står i `:where()`, så fellespakken alltid vinner når den er lastet.
- «Fjord» er tatt bort, og det gamle valget i nettleseren (`flylogg.design`) ryddes. Erstatter 0007.
- Flylogg beholder grunnstørrelsen 14 px på teksten, fordi tabellene er tette.

## Konsekvenser
- Endringer i farger, toppfelt og meny gjøres i hofstadnet/account og gjelder alle delene samtidig. Navnene på
  variablene er de samme, så stilene i Flylogg trenger ikke endres.
- Bokmerket og stedssiden er ikke endret.
- Menyen har høyst 8 punkter, så noen sider ligger i bunnteksten.

## Alternativer som ble vurdert
- Beholde Flyloggs egen sidemeny med de felles fargene: da ville Flylogg fortsatt se annerledes ut enn de andre delene.
- Beholde «Fjord» ved siden av: to design ville måttet følge fellespakken hver for seg.
