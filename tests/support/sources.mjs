// Oppdiktet oppsett for kildene (se src/sources.js og docs/kilder.md), brukt av enhetstestene og nettlesertestene.
// Alle adresser er på example.invalid, så ingen kall går ut. Ingen ekte tjenester står her.
const X = 'example.invalid';
export const SOURCES = {
  tiles: {
    topo: { url: `https://topo.${X}/{z}/{y}/{x}.png`, attr: '© Topokart', max: 18, box: [[57.5, 4], [71.5, 31.5]], label: 'Topokart' },
    base: { url: `https://verden.${X}/{z}/{x}/{y}.png`, attr: '© Verdenskart', label: 'Verdenskart' },
    sat: { url: `https://foto.${X}/{z}/{y}/{x}`, attr: '© Flyfoto', max: 19, label: 'Flyfoto' },
    shade: { url: `https://relieff.${X}/{z}/{y}/{x}`, attr: '© Relieff', max: 16, label: 'Terreng' },
    elev: { url: `https://hoyde.${X}/{z}/{x}/{y}.png` },
  },
  links: { map: `https://kart.${X}/?lat={lat}&lon={lon}&z={z}`, wingtest: { label: 'Testorganet', report: `https://tester.${X}/rapport?id={id}`, rating: `https://tester.${X}/vurdering/{id}`, ratingLabel: 'Vurderingen' } },
  geo: {
    pois: { url: `https://poi.${X}/sok`, label: 'Kartdata', link: `https://kart.${X}/{type}/{id}` },
    names: { url: `https://navn.${X}/punkt?lat={lat}&lon={lon}&r={r}&n={n}&side={page}`, label: 'Stedsnavn', box: [[57.8, 4.3], [71.3, 31.3]] },
    muni: { url: `https://kommune.${X}/punkt?lat={lat}&lon={lon}`, box: [[57.8, 4.3], [71.3, 31.3]], country: 'Norge' },
    reverse: { url: `https://sted.${X}/reverse?lat={lat}&lon={lon}&zoom={zoom}`, label: 'Stedsoppslag', gap: 0 },
    search: { url: `https://sted.${X}/search?q={q}`, label: 'Stedssøk' },
    heights: { url: `https://hoydedata.${X}/punkt?punkter={pts}` },
    elevation: { url: `https://terreng.${X}/hoyde?lat={lats}&lon={lons}`, label: 'Terrengmodell' },
  },
  wx: {
    hist: { url: `https://modell.${X}/historisk?lat={lat}&lon={lon}&dag={date}&felt={vars}`, label: 'Modellarkiv' },
    forecast: { label: 'Testvarsel' },
    reanalysis: { label: 'Testreanalyse' },
  },
  credits: [{ text: 'Testkilde', url: `https://kreditt.${X}/` }],
  ext: {
    label: 'Turkilden', origin: `https://kilde.${X}`, home: `https://kilde.${X}/`, host: `kilde.${X}`, page: '/side',
    links: { trip: `https://kilde.${X}/side?tur={id}`, start: `https://kilde.${X}/side?l=1&a=22&country_id={country}&start_id={id}`, pilot: `https://kilde.${X}/side?pilot={id}` },
  },
  app: { label: 'Testappen', extPlatform: 'turkilde' },
  register: { label: 'Testregisteret', short: 'TR', sites: [] },
  clubs: { label: 'Testforbundet' },
  server: {
    app: { base: `https://app.${X}` },
    ownerClub: 'testklubb',
    market: {
      label: 'Testlista',
      lists: [{ kind: 'glider', url: `https://liste.${X}/vinger` }, { kind: 'harness', url: `https://liste.${X}/seler` }],
      format: { row: '<li class="rad">', name: '<b>([^<]*)</b>', maker: '<i>([^<]*)</i>', test: '<s>([^<(]*)', date: '\\((\\d\\d\\.\\d\\d\\.\\d{4})\\)', strip: '^(Vinge|Sele) ' },
    },
    competitions: { paged: { base: `https://konk-a.${X}`, label: 'Kilde A' }, embedded: { base: `https://konk-b.${X}`, label: 'Kilde B', var: 'TESTDATA' } },
    clubs: {
      list: [
        { id: 101, name: 'Prøvedal Hang- og Paragliderklubb', city: 'Prøvedal', lat: 61.1, lon: 10.1, web: `https://provedal.${X}`, training: true },
        { id: 102, name: 'Testby Hang og Paragliderklubb', city: 'Testby', lat: 62.2, lon: 9.2, web: null, training: false },
        { id: 103, name: 'Fjellbygd Paragliderklubb', city: 'Fjellbygd', lat: 63.3, lon: 8.3, web: null, training: true },
      ],
      short: { 101: 'PHPK' },
    },
  },
};
export const SOURCES_JSON = JSON.stringify(SOURCES);
