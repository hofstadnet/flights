// Flylogg: hjelpere for siden og formatering.
// Del av appen (js/app.js), som modul. Oversikten over delene står i docs/funksjoner.md, «Koden i nettleseren».
import './ready.js';

// ---------- Hjelpere for siden (js/ui.js) ----------
const { $, $$, toast, kpi } = window.UI;
const NARROW = '(max-width: 1000px)'; // samme grense som i styles.css
const view = $('#view');
const TZ = 'Europe/Oslo';
const CATS = { PG: 'Paraglider', SPG: 'Speedflying (SPG)', TANDEM: 'Tandem', HG: 'Hang' };
// Vingetype innen grenen: mini- og single skin-vinger glir annerledes og holdes for seg i sammenligninger
const WING_TYPES = { '': 'Vanlig vinge', mini: 'Miniwing', single: 'Single skin' };

// Leaflet avslutter en zoom og endrer størrelse litt etterpå, også når kartet er fjernet i mellomtiden, og feiler da
const mapRemove = L.Map.prototype.remove;
L.Map.include({ remove() { mapRemove.call(this); this._animatingZoom = false; this._loaded = false; return this; } });

// ---------- Formatering (js/format.js) ----------
const { esc, num, nOf, km, fmtDur, hours, fmtClock, fmtClockS, fmtDate, ago, MONTHS } = window.Format;

export { $, $$, toast, kpi, NARROW, view, TZ, CATS, WING_TYPES, esc, num, nOf, km, fmtDur, hours, fmtClock, fmtClockS, fmtDate, ago, MONTHS };
