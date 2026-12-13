# 0006: Åpen forside og personvernside, Access foran API-et

- **Status:** Vedtatt. Endrer [0002](0002-cloudflare-access.md): Access står foran `/api/`, ikke hele siden.

## Bakgrunn
Access stod foran hele `flights.hofstad.net`, så alle som åpnet siden, ble sendt rett til Google. Det fantes ingen
side som fortalte hva Flylogg er før innloggingen, og ingen personvernerklæring som kunne leses uten konto. Google
krever en hjemmeside og en personvernerklæring som er åpne, før innloggingsappen kan publiseres for andre enn
testbrukerne. Sidene skal ligge i Flylogg selv, så tjenesten har det den trenger hvis den flyttes.

## Beslutning
- Access står foran `/api/`, der innloggingen og alle data er, med samme policy og bare Google som før. `/api/v1/` og
  `/api/mcp` slipper fortsatt forbi med egne tokens, fordi den mer spesifikke stien vinner.
- Alt utenfor `/api/` er åpent: forsiden (`/`), personvernsiden (`/personvern`) og de statiske filene til appen.
  Ingen av dem har brukerdata, og koden ligger uansett i et offentlig repo.
- Forsiden er `index.html`. Uten innlogging viser den hva Flylogg er, og en boks for innlogging. «Logg inn med Google»
  går til `/api/login`: Access logger inn, og Workeren sender tilbake til forsiden. Med innlogging vises appen som før.
- Siden man var på, huskes i `sessionStorage` under innloggingen, så lenker til turer virker også for den som ikke er
  logget inn ennå.
- Workeren sjekker fortsatt JWT-en fra Access på hver forespørsel til API-et ([src/access.js](../../src/access.js)).

## Konsekvenser
- Google-appen kan publiseres med `https://flights.hofstad.net/` som hjemmeside og
  `https://flights.hofstad.net/personvern` som personvernerklæring ([infra/README.md](../../infra/README.md)).
- Utløper økten, vises forsiden, og man logger inn med ett klikk i stedet for at Access sender videre av seg selv.
- Roboter kan nå forsiden og de statiske filene. De har ingen data, og alt med data krever fortsatt innlogging.
- Alt som legges i `public/`, blir åpent for alle. Brukerdata skal bare komme fra `/api/`.
- Flere måter å logge inn på krever en ny innloggingsleverandør i Access. Med flere enn én viser Access sin egen side
  for valget. Engangskode på e-post er fortsatt valgt bort ([0002](0002-cloudflare-access.md)).

## Alternativer som ble vurdert
- **Sidene på hofstad.net:** ble prøvd, men Flylogg skal ha sidene selv og ikke blandes med hovedsiden.
- **Unntak i Access for noen få stier:** forsiden og appen er samme `index.html`, så et unntak for `/` ville åpnet de
  samme filene. Å flytte appen til en egen sti ville brutt lenkene til turene.
- **Innloggingssiden til Access med egen logo og tekst:** viser Cloudflare-domenet og har ikke plass til
  personvernerklæringen.
