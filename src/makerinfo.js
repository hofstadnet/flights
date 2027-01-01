// Produsentsidene i Flylogg (Klubb › Vinger › produsent, #/vinger/produsent/<slug>): hvem produsenten er, hjemlandet,
// logoen, og modellene deres i vingeregisteret (src/wingdata.js) ordnet i generasjoner (beslutning 0051).
//
// - Logoen er produsentens eget merke, hentet fra produsentens egen side eller brosjyre (ellers en logosamling eieren
//   har pekt på, kontrollert mot merket produsenten bruker) og lagret som PNG i public/img/makers/ (høyde høyst 96 px,
//   gjennomsiktig bakgrunn; små bilder forstørres ikke). Den brukes bare til å vise hvem produsenten er, aldri som
//   pynt eller reklame. bg sier om merket står på lys eller mørk flate (light/dark), så det synes i begge visningene.
//   Produsenter uten logo vises med navnet som tekst.
// - Hjemlandet er der produsenten har hovedkontoret sitt, kontrollert 1.1.2027 mot produsentens egen side (adressen i
//   kontakt eller impressum) eller andre kilder. Uten belegg står landet tomt.
// - Seler og nødskjermer kommer fra den ukentlige sjekken av produsentsidene og testlista (src/market.js): bare navn,
//   lenken til produsentens side og testdatoen, aldri navnet på testlista.
//
// Nye produsenter: legg dem inn i vingeregisteret først, så her. Tester: tests/unit/makerinfo.test.mjs.
import { models } from './wings.js';
import { MAKERS } from './makers.js';

// Per produsent (navnet som i vingeregisteret): country, site, logo (filnavn uten .png i public/img/makers/), bg,
// gone (finnes ikke lenger), note (kort tekst på produsentsiden, f.eks. at vingene er fra tidligere) og aka (andre
// navn på samme produsent, som søket også finner).
export const PROFILES = {
  Ozone: { country: 'Frankrike', site: 'https://flyozone.com/paragliders', logo: 'ozone', bg: 'light' },
  Advance: { country: 'Sveits', site: 'https://www.advance.ch/en', logo: 'advance', bg: 'light' },
  Nova: { country: 'Østerrike', site: 'https://www.nova.eu/en/', logo: 'nova', bg: 'light' },
  Gin: { country: 'Sør-Korea', site: 'https://www.gingliders.com/en/', logo: 'gin', bg: 'dark' },
  Niviuk: { country: 'Spania', site: 'https://niviuk.com/en', logo: 'niviuk', bg: 'light' },
  Skywalk: { country: 'Tyskland', site: 'https://skywalk.info/', logo: 'skywalk', bg: 'dark' },
  Gradient: { country: 'Tsjekkia', logo: 'gradient', bg: 'light' },
  UP: { country: 'Tyskland', site: 'https://www.up-paragliders.com/', logo: 'up', bg: 'light' },
  Swing: { country: 'Tyskland', site: 'https://www.swing.de/en/', logo: 'swing', bg: 'light' },
  BGD: { country: 'Frankrike', site: 'https://www.flybgd.com/', logo: 'bgd', bg: 'light' },
  'Mac Para': { country: 'Tsjekkia', site: 'https://www.macpara.com/', logo: 'mac-para', bg: 'light' },
  Sky: { country: 'Tsjekkia', site: 'https://sky-cz.com/', logo: 'sky', bg: 'light' },
  'U-Turn': { country: 'Tyskland', site: 'https://u-turn.de/', logo: 'u-turn', bg: 'dark' },
  Phi: { country: 'Østerrike', site: 'https://phi-air.com/', logo: 'phi', bg: 'light' },
  Supair: { country: 'Frankrike', site: 'https://supair.com/', logo: 'supair', bg: 'light' },
  Independence: { country: 'Tyskland', site: 'https://www.independence.aero/', logo: 'independence', bg: 'light' },
  Edel: { country: 'Sør-Korea', gone: true, logo: 'edel', bg: 'light' },
  Airwave: { country: 'Østerrike', gone: true, logo: 'airwave', bg: 'light' },
  Firebird: { country: 'Tyskland', gone: true, logo: 'firebird', bg: 'light' },
  Apco: { country: 'Israel', site: 'https://www.apcoaviation.com/', logo: 'apco', bg: 'light' },
  Sol: { country: 'Brasil', site: 'https://solparagliders.com.br/', logo: 'sol', bg: 'light' },
  Icaro: { country: 'Tyskland', site: 'https://icaro-paragliders.com/en/', logo: 'icaro', bg: 'dark' },
  Axis: { country: 'Tsjekkia', site: 'https://axispara.cz/', logo: 'axis', bg: 'light' },
  'Triple Seven': { country: 'Slovenia', site: 'https://777gliders.com/', logo: 'triple-seven', bg: 'dark' },
  Dudek: { country: 'Polen', site: 'https://dudek.eu/', logo: 'dudek', bg: 'light' },
  Aircross: { logo: 'aircross', bg: 'light' },
  'Little Cloud': { country: 'Frankrike', site: 'https://littlecloud.fr/', logo: 'little-cloud', bg: 'dark' },
  Flow: { country: 'Australia', site: 'https://www.flowparagliders.com.au/', logo: 'flow', bg: 'dark' },
  AirDesign: { country: 'Østerrike', site: 'https://ad-gliders.com/', logo: 'airdesign', bg: 'light' },
  Freex: { country: 'Tyskland', site: 'https://freex.de/', logo: 'freex', bg: 'light' },
  Aerodyne: { country: 'Frankrike', site: 'https://aerodyne.fr/', logo: 'aerodyne', bg: 'light' },
  Windtech: { country: 'Spania', site: 'https://www.windtech.es/', logo: 'windtech', bg: 'light' },
  Team5: { gone: true, logo: 'team5', bg: 'light' },
  'Pro-Design': { country: 'Østerrike', site: 'https://www.pro-design.at/', logo: 'pro-design', bg: 'light' },
  ITV: { country: 'Frankrike', site: 'https://www.itv-wings.com/', logo: 'itv', bg: 'dark' },
  Skyman: { country: 'Tyskland', site: 'https://www.skyman.aero/', logo: 'skyman', bg: 'dark' },
  Flare: { logo: 'flare', bg: 'light' },
  Davinci: { country: 'Sør-Korea', logo: 'davinci', bg: 'light' },
  Paramania: { country: 'Storbritannia', site: 'https://flyparamania.com/', logo: 'paramania', bg: 'light' },
  'Air G': { country: 'Østerrike', logo: 'airg', bg: 'light' },
  'Flight Design': { country: 'Tyskland', logo: 'flightdesign', bg: 'light', note: 'Lager småfly i dag. Vingene her er paraglidere og hangglidere fra tidligere.' },
  Pegas: { country: 'Tsjekkia', logo: 'pegas', bg: 'light' },
  'Flying Planet': { logo: 'flyingplanet', bg: 'light' },
  'Wills Wing': { country: 'USA', site: 'https://www.willswing.com/', logo: 'willswing', bg: 'light' },
  Moyes: { country: 'Australia', site: 'https://www.moyes.com.au/' },
  Aeros: { country: 'Ukraina', site: 'https://aeros.com.ua/', logo: 'aeros', bg: 'dark' },
  Icaro2000: { country: 'Italia', site: 'https://www.icaro2000.com/', logo: 'icaro2000', bg: 'light' },
  Airborne: { country: 'Australia', logo: 'airborne', bg: 'light' },
  Avian: { country: 'Storbritannia', site: 'https://www.avianonline.co.uk/', logo: 'avian', bg: 'light' },
  Bautek: { country: 'Tyskland', site: 'https://www.bautek.com/', logo: 'bautek', bg: 'light' },
  'La Mouette': { country: 'Frankrike', site: 'https://lamouette.com/', logo: 'lamouette', bg: 'light' },
  Finsterwalder: {
    country: 'Tyskland', site: 'https://www.finsterwalder-charly.de/', logo: 'finsterwalder', bg: 'light', aka: ['Charly', 'Finsterwalder & Charly'],
    note: 'Finsterwalder og Charly er samme firma, med felles side og utstyr under begge navnene.' },
  Atos: { country: 'Tyskland', site: 'https://www.air-atos.de/', logo: 'atos', bg: 'dark', note: 'Atos-vingene lages av A-I-R (Aeronautic Innovation).' },
  Vril: { site: 'https://vril-wings.com/', logo: 'vril', bg: 'light' },
  Seedwings: { logo: 'seedwings', bg: 'light',
    note: 'To firmaer har brukt navnet: Seedwings i USA (blant annet Sensor) og Seedwings Europe i Østerrike (blant annet Vertigo, Space og Funky). Logoen er Seedwings Europe.' },
  Perche: { logo: 'perche', bg: 'light' },
};

// Nordiske land hos kilden (FL_COUNTRY i public/js/app/source.js): Norge, Sverige, Danmark, Finland, Island, Svalbard,
// Færøyene og Grønland. Brukes av valget Norge/Norden/Verden på sidene.
export const NORDIC = ['160', '203', '57', '72', '98', '201', '70', '85'];

/**
 * Generasjonen i et modellnavn: { base, gen }. Tallet i navnet er generasjonen, og resten er familien, så «Rush 6»
 * er Rush nr. 6, «Ion 6 Light» er Ion Light nr. 6 og «Buzz Z7» er Buzz Z nr. 7. Navn uten tall er første generasjon.
 * Tall med punktum (R10.2) og tall over 30 (årstall, størrelser) er ikke generasjoner.
 */
export function generation(model) {
  const s = String(model || '').trim();
  const m = s.match(/^(.*?[A-Za-z])\s?(\d{1,2})(?![\d.])(\s+.+)?$/);
  if (!m || +m[2] > 30) return { base: s, gen: 1 };
  return { base: (m[1] + (m[3] || '')).replace(/\s+/g, ' ').trim(), gen: +m[2] };
}

let cache = null;
function index() {
  if (cache) return cache;
  const bySlug = new Map();
  for (const m of models()) {
    const slug = m.id.slice(0, m.id.indexOf('.'));
    const x = bySlug.get(slug) || { slug, name: m.brand, models: [] };
    x.models.push(m);
    bySlug.set(slug, x);
  }
  cache = bySlug;
  return cache;
}

/** Slug for produsenten med navnet (som i vingeregisteret), eller null. */
export function makerSlug(name) {
  const n = String(name || '').toLowerCase();
  for (const x of index().values()) if (x.name.toLowerCase() === n) return x.slug;
  return null;
}

const profile = (x) => {
  const p = PROFILES[x.name] || {};
  return { slug: x.slug, name: x.name, country: p.country || null, site: p.site || null, logo: p.logo ? `img/makers/${p.logo}.png` : null,
    bg: p.logo ? p.bg || 'light' : null, gone: !!p.gone, note: p.note || null, aka: p.aka || [] };
};

/** Alle produsentene med antall modeller: [{ slug, name, country, site, logo, bg, gone, note, aka, models }]. */
export function makerList() {
  return [...index().values()].map((x) => ({ ...profile(x), models: x.models.length }));
}

/**
 * Familiene (modeller med flere generasjoner) blant modellene: [{ base, ids }] med eldste først. info(id) gir
 * { year } når året er kjent. Samme generasjon i flere utgaver står i rekkefølgen i registeret.
 */
export function families(list, info = () => null) {
  const by = new Map();
  for (const m of list) {
    const g = generation(m.model);
    const f = by.get(g.base) || [];
    f.push({ id: m.id, gen: g.gen, year: (info(m.id) || {}).year || null });
    by.set(g.base, f);
  }
  return [...by].filter(([, f]) => f.length > 1)
    .map(([base, f]) => ({ base, ids: f.sort((a, b) => a.gen - b.gen || (a.year || 0) - (b.year || 0)).map((x) => x.id) }))
    .sort((a, b) => a.base.localeCompare(b.base, 'nb'));
}

/**
 * Produsentsiden: profilen, modellene med klasse, år og lenke, familiene med generasjoner, og seler og nødskjermer
 * fra sjekken av markedet. info(id) er wingInfo fra src/wingspecs.js (eller en enklere utgave i testene), watch er
 * tilstanden i app_kv «market:watch». null når produsenten ikke finnes.
 */
export function makerPage(slug, info = () => null, watch = null) {
  const x = index().get(String(slug || ''));
  if (!x) return null;
  const facts = new Map(x.models.map((m) => [m.id, info(m.id)]));
  const list = x.models.map((m) => {
    const f = facts.get(m.id) || {};
    return { id: m.id, model: m.model, cls: m.cls, kind: m.kind, checked: m.checked, year: f.year || f.first || null, link: f.link ? f.link.url : null };
  });
  const gear = [];
  const n = x.name.toLowerCase();
  for (const it of Object.values((watch && watch.items) || {})) {
    if (!it || (it.kind !== 'harness' && it.kind !== 'reserve') || String(it.maker || '').toLowerCase() !== n) continue;
    if (it.state === 'hidden') continue;
    gear.push({ kind: it.kind, model: String(it.model || '').slice(0, 80), url: it.via === 'maker' && /^https:\/\//.test(it.url || '') ? it.url : null, date: it.via === 'list' ? it.date || null : null });
  }
  // Samme modell fra både produsentsiden og testlista står én gang, med lenke og dato samlet
  const merged = new Map();
  for (const g of gear) {
    const k = g.kind + ':' + g.model.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const o = merged.get(k);
    if (!o) merged.set(k, { ...g });
    else { o.url = o.url || g.url; o.date = o.date && g.date ? (o.date > g.date ? o.date : g.date) : o.date || g.date; }
  }
  const crawl = MAKERS.find((m) => m.name === x.name);
  return {
    maker: { ...profile(x), robots: crawl ? crawl.robots !== false : null },
    models: list,
    families: families(x.models, (id) => facts.get(id)),
    gear: [...merged.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.model.localeCompare(b.model, 'nb')),
  };
}
