# 0035: Toppfelt, meny, farger og skrift fra fellespakken i Konto

- **Status:** Vedtatt

## Bakgrunn
Flylogg, Været og Status skal se ut og virke som ett produkt på app.hofstad.net (beslutning 0003 i hofstadnet/app),
og eieren ville ha samme bakgrunn, ikoner og meny på alle delene. Flylogg hadde egne farger, sin egen sidemeny og et
valgfritt design «Fjord» ([0007](0007-valgfritt-design-fjord.md)). Et første forsøk (#44) ble tatt tilbake (#46),
fordi siden mistet preget sitt. Nå har fellespakken fått Flyloggs verdier, sidemeny og forside (commit 81ef921 er
forbildet), og overgangen er sammenlignet med bilder før den ble lagt ut.

## Beslutning
- Flylogg laster fellespakken v1 fra Konto (`konto/shell/v1/tokens.css`, `badges.css`, `shell.css` og `shell.js`)
  over bindingen (`src/konto.js`), som Status og Været. Fargene, skriftene (Inter og Inter Tight) og bakgrunnen kommer
  derfra.
- `public/js/shell.js` henter menyen fra `api/produkt/v1/meny` og kaller `mountShell({ part: 'flylogg' })`. Da skjules
  Flyloggs egen sidemeny og menylinja nederst. Menyen har de samme punktene, gruppene (Meg, Fellesskap) og ikonene
  som sidemenyen, og Innstillinger. Temavalget, kortet med deg og Logg ut står nederst i menyen fra pakken. Logg ut
  der rydder det lokale som før. Personvern står i bunnteksten.
- Forsiden uten innlogging får det felles toppfeltet (uten meny) og klassene `hn-pub`, `hn-hero`, `hn-login`,
  `hn-feature` og `hn-foot` fra pakken. Flyloggs egne stiler for forsiden står i `:where()` som reserve.
- Reserve: svarer ikke Konto, får siden tomme filer og en `mountShell` som ikke gjør noe. Da står sidemenyen og
  fargene i `styles.css` igjen. Fargene der står i `:where()`, så fellespakken alltid vinner når den er lastet.
- «Fjord» er tatt bort, og det gamle valget i nettleseren (`flylogg.design`) ryddes. Erstatter 0007.
- Flylogg beholder grunnstørrelsen 14 px på teksten, fordi tabellene er tette, og sperringen −0,02em på `h1`.

## Konsekvenser
- Endringer i farger, toppfelt og meny gjøres i hofstadnet/account og gjelder alle delene samtidig. Navnene på
  variablene er de samme, så stilene i Flylogg trenger ikke endres.
- Bokmerket og stedssiden er ikke endret.
- Menyen har høyst 12 punkter. Flylogg bruker 11.

## Alternativer som ble vurdert
- Beholde Flyloggs egen sidemeny med de felles fargene: da ville Flylogg fortsatt se annerledes ut enn de andre delene.
- Beholde «Fjord» ved siden av: to design ville måttet følge fellespakken hver for seg.
