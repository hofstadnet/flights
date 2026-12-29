// Flylogg: tilstand som flere deler av appen endrer. En modul kan ikke skrive til en variabel i en annen modul, så
// disse ligger samlet her og leses og skrives som appState.navn. Tilstand som bare én del endrer, ligger i den delen.
export const appState = {
  // En side med noe som ikke er lagret, setter denne til en funksjon som gir spørsmålet, eller '' når alt er lagret (router.js)
  leaveGuard: null,
  // Siste melding fra bokmerket hos kilden. Mens det henter, åpnes andre sider i en ny fane (router.js, source.js).
  flRunAt: 0,
  // Adressen siden står på nå, så en navigering som angres, kan settes tilbake. Settes i router.js.
  hashNow: '',
  // Søk, utvalg og plassering i Turer mens du er inne på en tur. Bare i minnet, tømmes av route() (flights.js)
  flightsState: null,
  // Nummeret på tegningen av turlista. drawing++ stopper påfyllingen av den forrige (flights.js)
  drawing: 0,
  // Turen som nettopp ble importert alene: loggboka står åpen med «Hvordan var turen?» (flight.js, log.js)
  askHow: null,
  // Turer som er gitt til piloten eller hentet fra appen, og som venter på Logg tur (pgapp.js, log.js, source.js).
  // autoSave lagrer turene med spor når importen har analysert dem, og sharePending er turene som venter på at sporene
  // er lagret før de merkes som importert.
  pendingImport: null,
  autoShared: null,
  autoSave: false,
  sharePending: null,
};
