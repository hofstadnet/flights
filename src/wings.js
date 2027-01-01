// Vingeregisteret (src/wingdata.js) og koblingen fra fritekst til en modell i registeret.
// Vingen på klubbturene er fritekst fra kilden («Ozone Zeolite 2 MS», «zeolite2», «Ozon Rush4 (rød)»). Teksten lagres
// som den er, og kobles til en modell når den leses (matchGlider), så koblingen kan bli bedre uten at turene skrives om.
// Størrelsen holdes for seg. Er koblingen usikker (to vinger i feltet, modellen finnes ikke, ulike merker med samme
// modellnavn), blir teksten stående som ukjent. Eieren av siden kan rette koblingen for en tekst (overrides).
import { REGISTER, CHECKED } from './wingdata.js';

export const CLASSES = { A: 'EN-A', B: 'EN-B', C: 'EN-C', D: 'EN-D', CCC: 'CCC', T: 'Tandem', S: 'Speed', M: 'Mini', X: 'Akro', P: 'Paramotor', H: 'Hangglider', '?': '' };
const KIND = { T: 'TANDEM', S: 'SPG', P: 'PPG', H: 'HG' };

// Ord etter modellnavnet som gjør det til en annen modell (Zeolite GT er ikke Zeolite). Finnes ikke den lengre modellen
// i registeret, er teksten ukjent.
const VARIANTS = new Set(['gt', 'light', 'rs', 'xalps', 'dls', 'uls', 'plus', 'race', 'sport', 'evo', 'p', 'r', 'pro', 'te', 'ez', 'hq', 'bi', 'x', 'air', 'one', 'pwr']);
// Faste feilskrivinger som gjelder mange modeller
const WORDS = { ultralight: 'ultralite', rushsix: 'rush 6', swiftsix: 'swift 6', russsssh: 'rush', rusch: 'rush', alpna: 'alpina', teqila: 'tequila', tequilla: 'tequila', syntheis: 'synthesis', tatto: 'tattoo', pioner: 'pioneer', artic: 'artik', articr: 'artik', nivuk: 'niviuk', niviuc: 'niviuk', skaywalke: 'skywalk', buss: 'buzz', lightening: 'lightning', appollo: 'apollo', effekt: 'effect', mantram: 'mantra', wintek: 'windtech', wils: 'wills', sonta: 'sonata', moxi: 'moxie', chilli: 'chili', infinty: 'infinity', infinti: 'infinity' };
const SIZE = /^(xxs|xs|s|ms|sm|m|ml|l|xl|xxl)$/;
const ROMAN = { ii: '2', ll: '2', iii: '3', lll: '3', iv: '4', six: '6', five: '5', four: '4', three: '3', two: '2' };
// Vanlige ord som bare er en modell når merket står i teksten
const COMMON = new Set(['skin', 'escape', 'line', 'space', 'sport', 'magic', 'wave', 'lift', 'step', 'green', 'blue', 'red', 'black', 'prime', 'fun', 'kiss', 'live', 'control', 'mountain', 'eagle', 'choice', 'spirit', 'leaf', 'base', 'atlas', 'zero', 'grid', 'twin', 'duo', 'action', 'link', 'speed']);
// Tekster som ikke sier hvilken vinge det er: skolevinge, lånt vinge, tandem, ukjent. De står som egen gruppe ('generell'),
// ikke som mangler i registeret. Tekst med bare produsenten (og størrelse eller farge) er 'merke'.
const GENERIC = /^((skole|skule|kurs|elev|school|student|klubb|club|leie|lane|laane|lant|laant)( ?(vinge|vinga|skjerm|sjerm|wing|glider|paraglider))?|tandem( ?(vinge|skjerm|sjerm|wing))?|tandemvinge|tandemskjerm|tandemsjerm|unknown|ukjent|vet ikke|annen|other|diverse|div|nn|na|n a|[a-z0-9])$/;
const FILLER = new Set(['paraglider', 'paragliders', 'glider', 'wing', 'vinge', 'skjerm', 'gliders', 'paragliding', 'rod', 'rød', 'bla', 'blå', 'gronn', 'grønn', 'gul', 'svart', 'hvit', 'orange', 'oransje', 'red', 'blue', 'green', 'yellow', 'black', 'white', 'og', 'and', 'med']);
const KEYCAP = /([0-9])\uFE0F?\u20E3/g;

/** Teksten som ord: små bokstaver, uten tegn, farger i parentes, klasse og årstall. Samme regler for registeret og turene. */
export function tokens(text) {
  let s = String(text || '').slice(0, 200).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(KEYCAP, '$1').replace(/²/g, '2').replace(/³/g, '3').replace(/[’`´]/g, "'");
  const bare = s.replace(/\([^)]*\)|\[[^\]]*\]|"[^"]*"|«[^»]*»/g, ' '); // farger, kallenavn og merknader
  s = (/[a-z0-9]/.test(bare) ? bare : s)
    .replace(/\b(en|dhv|ltf|lft|afnor)[\s-]*(1-2|2-3|[1-3]|[abcd]\+?)(?![a-z0-9])/g, ' ') // klassen
    .replace(/\b(19[89]\d|20[0-4]\d)\b/g, ' ') // årstall
    .replace(/\b(\d{1,2})\.(\d{2})\b/g, '$1 $2') // sigma 6.28 → sigma 6 28
    .replace(/(\d),(\d)/g, '$1.$2') // 16,5 → 16.5
    .replace(/\+/g, ' plus ')
    .replace(/\b([a-z]{1,4})['-]([a-z]{2,5})(?![a-z])/g, '$1$2') // x-alps, z-one, rapi-dos, join't, men ikke up-summit
    .replace(/([a-z])['-]([a-z])/g, '$1 $2') // buzz-z, up-summit
    .replace(/([a-z])-(\d)/g, '$1$2') // z-5, cumeo-2
    .replace(/\.(?!\d)|(?<!\d)\./g, ' ')
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .replace(/\b([a-z]{2,})(\d+)\b/g, '$1 $2') // rush4 → rush 4, pi3 → pi 3, men z4 og m7 står
    .replace(/\b(\d+)([a-z]{1,2})\b/g, (m, d, l) => (/^(m|kvm|sqm)$/.test(l) ? m : `${d} ${l}`)); // 5p → 5 p
  const t = s.split(' ').filter(Boolean).flatMap((w) => (WORDS[w] || w).split(' ')).map((w, i) => (i > 0 && ROMAN[w] ? ROMAN[w] : w));
  // «ion light 3» → «ion 3 light»
  for (let i = 1; i + 1 < t.length; i++) if ((t[i] === 'light' || t[i] === 'lite') && !/\d/.test(t[i - 1]) && /^\d$/.test(t[i + 1])) [t[i], t[i + 1]] = [t[i + 1], t[i]];
  return t.map((w) => (w === 'lite' ? 'light' : w));
}

const slug = (s) => tokens(s).join('-').replace(/\./g, '_');

function expand(name) {
  const r = name.match(/^(.*?)(\d+)-(\d+)$/);
  if (!r) return [name];
  const out = [];
  for (let i = +r[2]; i <= +r[3] && out.length < 20; i++) out.push(r[1] + i);
  return out;
}

/** Modellene med kontrollert klasse (CHECKED i src/wingdata.js): Set med id-er. */
export function parseChecked(text = CHECKED) {
  const ids = new Set();
  for (const line of text.trim().split('\n')) {
    const r = line.match(/^(.+?) \(.*?\): (.+)$/);
    if (r) for (const m of r[2].split(',').map((x) => x.trim()).filter(Boolean)) ids.add(slug(r[1]) + '.' + slug(m));
  }
  return ids;
}

/** Registeret som liste: { id, brand, model, cls, kind, checked }. checked: klassen er kontrollert mot produsenten. */
export function parseRegister(text = REGISTER, checkedText = CHECKED) {
  const checked = parseChecked(checkedText);
  const brands = [], models = [], seen = new Set();
  for (const block of text.trim().split(/\n\s*\n/)) {
    const [head, ...lines] = block.trim().split('\n');
    const [name, alias = ''] = head.split('=');
    const brand = { name: name.trim(), aliases: alias.split(',').map((x) => x.trim()).filter(Boolean) };
    brands.push(brand);
    for (const line of lines) {
      const i = line.indexOf(':'), cls = line.slice(0, i).trim();
      for (const item of line.slice(i + 1).split(',').map((x) => x.trim()).filter(Boolean)) {
        const [first, ...alt] = item.split('/').map((x) => x.trim()).filter(Boolean);
        for (const m of expand(first)) {
          const id = slug(brand.name) + '.' + slug(m);
          if (seen.has(id)) continue; // første forekomst gjelder
          seen.add(id);
          models.push({ id, brand: brand.name, model: m, cls: cls === '?' ? '' : cls, kind: KIND[cls] || 'PG', checked: checked.has(id), ...(alt.length ? { aliases: alt } : {}) });
        }
      }
    }
  }
  return { brands, models };
}

let cache = null;
function index() {
  if (cache) return cache;
  const { brands, models } = parseRegister();
  const brandKeys = [];
  for (const b of brands) for (const n of [b.name, ...b.aliases]) brandKeys.push({ brand: b.name, t: tokens(n) });
  brandKeys.sort((a, b) => b.t.length - a.t.length);
  const byKey = new Map();
  for (const m of models) {
    for (const n of [m.model, ...(m.aliases || [])]) {
      const k = tokens(n).join(' ');
      if (!byKey.has(k)) byKey.set(k, []);
      if (!byKey.get(k).includes(m)) byKey.get(k).push(m);
    }
  }
  const keys = [...byKey.keys()].map((k) => k.split(' ')).sort((a, b) => b.length - a.length || b.join(' ').length - a.join(' ').length);
  cache = { brands, models, brandKeys, byKey, keys, byId: new Map(models.map((m) => [m.id, m])) };
  return cache;
}

export const models = () => index().models;
export const modelById = (id) => index().byId.get(id) || null;

const at = (t, k, i) => k.every((w, j) => t[i + j] === w);

/**
 * Modellen i registeret for en vingetekst. Gir { id, size } eller { id: null, why }, der why er 'tom', 'ukjent', 'generell'
 * (skolevinge, tandem, ukjent o.l.), 'merke' (bare produsenten) eller
 * 'flere' (flere vinger i feltet). overrides: rettede koblinger, tekst (små bokstaver, trimmet) → id eller '' (ikke en vinge).
 */
export function matchGlider(text, overrides = null) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!raw) return { id: null, why: 'tom' };
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, raw)) {
    const id = overrides[raw];
    return id && modelById(id) ? { id, size: sizeOf(tokens(raw), -1), fixed: true } : { id: null, why: 'ukjent', fixed: true };
  }
  const { brandKeys, byKey, keys } = index();
  const t = tokens(raw), used = new Array(t.length).fill(false);
  const present = new Set(), brandAt = new Map();
  let brandsSeen = 0;
  for (const b of brandKeys) {
    for (let i = 0; i + b.t.length <= t.length; i++) {
      if (!at(t, b.t, i)) continue;
      // Samme ord kan være navnet på flere produsenter (Icaro og Icaro 2000): da gjelder det alle
      if (used.slice(i, i + b.t.length).some(Boolean)) { if (brandAt.get(i) === b.t.join(' ')) present.add(b.brand); continue; }
      present.add(b.brand); brandsSeen++; brandAt.set(i, b.t.join(' '));
      for (let j = 0; j < b.t.length; j++) used[i + j] = true;
    }
  }
  const hits = [];
  for (const k of keys) {
    for (let i = 0; i + k.length <= t.length; i++) {
      if (used.slice(i, i + k.length).some(Boolean) || !at(t, k, i)) continue;
      const next = used[i + k.length] ? null : t[i + k.length];
      const cands = byKey.get(k.join(' '));
      // Et tall etter navnet er en annen generasjon (Rush 4 er ikke Rush), et ord som GT en annen utgave. Speedvinger har
      // små størrelser (Mirage RS 11), så der er bare tall til og med 6 en generasjon. «Arcus 1» er Arcus.
      const gen = cands.every((c) => c.cls === 'H') ? 0 : cands.every((c) => c.cls === 'S') ? 6 : 12; // hangglidere: tallet er størrelsen (Litespeed 4)
      if (next != null && next !== '1' && ((/^\d{1,2}$/.test(next) && +next <= gen) || VARIANTS.has(next))) continue;
      let m = cands.filter((c) => present.has(c.brand));
      // Uten merke i teksten: bare et modellnavn som finnes hos én produsent, og som er tydelig nok (har et tall eller er langt)
      if (!m.length && cands.length === 1 && (k.length > 1 || /\d/.test(k[0]) || ((k[0].length >= 6 || (k[0].length >= 4 && cands[0].cls)) && !COMMON.has(k[0])))) m = cands;
      if (m.length !== 1) continue;
      hits.push({ m: m[0], i, end: i + k.length });
      for (let j = 0; j < k.length; j++) used[i + j] = true;
    }
  }
  hits.sort((a, b) => a.i - b.i);
  let ids = [...new Set(hits.map((h) => h.m.id))];
  if (ids.length > 1) {
    // Flere treff: modeller uten merket i teksten er oftest selen eller fargen (X-Alps, Chili). Står merket bare én gang,
    // gjelder det første treffet (Aspen 2 Freestyle). Ellers er det to vinger.
    const own = hits.filter((h) => present.has(h.m.brand));
    if (own.length) ids = [...new Set(own.map((h) => h.m.id))];
    if (ids.length > 1 && own.length && brandsSeen === 1) ids = [own[0].m.id];
  }
  if (!ids.length) {
    if (GENERIC.test(t.join(' '))) return { id: null, why: 'generell' };
    if (present.size && t.every((w, i) => used[i] || SIZE.test(w) || /^\d/.test(w) || FILLER.has(w))) return { id: null, why: 'merke' };
    return { id: null, why: 'ukjent' };
  }
  if (ids.length > 1) return { id: null, why: 'flere' };
  const h = hits.find((x) => x.m.id === ids[0]);
  return { id: ids[0], size: sizeOf(t, h.end) };
}

// Størrelsen: ordet rett etter modellen (S, ML, 23), eller et tall med kvm/m2 et sted i teksten
function sizeOf(t, end) {
  const n = end >= 0 ? t[end] : null;
  if (n === '1') return sizeOf(t.slice(0, end).concat(t.slice(end + 1)), end);
  if (n && SIZE.test(n)) return n.toUpperCase();
  if (n && /^\d{1,2}(\.\d)?$/.test(n) && +n >= 6 && +n <= 50) return n;
  for (const w of t) {
    const r = w.match(/^(\d{1,2}(?:\.\d)?)(m|m2|kvm|sqm)$/);
    if (r && +r[1] >= 6 && +r[1] <= 50) return r[1];
  }
  if (end < 0) { const s = t.find((w) => SIZE.test(w)); if (s) return s.toUpperCase(); }
  return null;
}

/** Visningsnavnet: «Ozone Zeolite 2». */
export const modelName = (m) => (m ? `${m.brand} ${m.model}` : '');

// Glid mer enn så mange km/t over trimfarten regnes som trolig med speed
export const SPEED_OVER = 8;
/**
 * Anslaget av trimfart og fart med speed for en vinge, fra farten gjennom lufta per glid (hist: { km/t i partall:
 * sekunder }, fra sporene). Sporene sier ikke når speeden er brukt, så trimfarten er toppen i fordelingen (glattet over
 * tre søyler, den laveste ved likhet), og glidetiden mer enn SPEED_OVER km/t over den er «trolig med speed». Gir også
 * kvartilene, så spredningen kan vises. flights og glides er hvor mange turer og glid tallene bygger på.
 */
export function airSpeedSummary(hist, flights = 0, glides = 0) {
  const m = new Map(Object.entries(hist || {}).map(([k, v]) => [Math.round(+k), Math.max(0, +v || 0)]).filter(([k, v]) => k > 0 && k < 200 && v > 0));
  const bins = [...m].sort((a, b) => a[0] - b[0]);
  const sec = bins.reduce((x, [, v]) => x + v, 0);
  const base = { flights, glides, sec, hist: Object.fromEntries(bins) };
  if (!sec) return { ...base, trim: null, p25: null, p50: null, p75: null, speedShare: null, speedAvg: null };
  const at = (k) => m.get(k) || 0;
  let trim = null, best = -1;
  for (const [k] of bins) { const v = at(k - 2) + 2 * at(k) + at(k + 2); if (v > best) { best = v; trim = k; } }
  const pct = (p) => { let c = 0; for (const [k, v] of bins) { c += v; if (c >= p * sec) return k; } return bins[bins.length - 1][0]; };
  const fast = bins.filter(([k]) => k >= trim + SPEED_OVER), fsec = fast.reduce((x, [, v]) => x + v, 0);
  return { ...base, trim, p25: pct(0.25), p50: pct(0.5), p75: pct(0.75), speedShare: Math.round((fsec / sec) * 100),
    speedAvg: fsec ? Math.round(fast.reduce((x, [k, v]) => x + k * v, 0) / fsec) : null };
}
