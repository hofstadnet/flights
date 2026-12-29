// Flylogg starter når Store vet hvem som er logget inn, og oppsettet for kildene er hentet (js/store.js, js/sources.js).
// Alle delene i js/app/ importerer denne først, så ingen av dem kjører før det er klart.
await Promise.all([window.Store.ready, window.Src.ready]);
