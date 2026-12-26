// Oppgavene for lokal flying (public/js/tasks.js) lagres per bruker under nøkkelen «tasks» i kv. Bare eieren leser og
// skriver dem, og de er aldri med i /api/v1 eller /api/mcp. Her sjekkes type og lengde på alt, så det ikke kan lagres
// noe annet enn en liste med oppgaver. Grensene er de samme som i nettleseren (Tasks.LIMITS).
export const LIMITS = { tasks: 200, points: 25, name: 60, attempts: 200, rMin: 50, rMax: 50000 };

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (v, max, req = false) => (v == null ? !req : typeof v === 'string' && v.length <= max && !/[<>]/.test(v));
const numIn = (v, lo, hi, req = true) => (v == null ? !req : typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi);
const id = (v) => typeof v === 'string' && /^[a-z0-9]{1,30}$/.test(v);
const clock = (v) => v == null || (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
const only = (o, keys) => Object.keys(o).every((k) => keys.includes(k));

const TP_KEYS = ['name', 'lat', 'lon', 'alt', 'r'];
function validTp(p) {
  return isObj(p) && only(p, TP_KEYS) && str(p.name, LIMITS.name) && numIn(p.lat, -90, 90) && numIn(p.lon, -180, 180)
    && numIn(p.alt, -500, 9000, false) && numIn(p.r, LIMITS.rMin, LIMITS.rMax);
}
// Et forsøk: turen (id), dagen og resultatet fra Tasks.score
const AT_KEYS = ['flight', 'date', 'v', 'started', 'made', 'tagged', 'of', 'km', 'sec', 'kmh', 'startT', 'endT'];
function validAttempt(a) {
  return isObj(a) && only(a, AT_KEYS) && id(a.flight) && typeof a.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.date)
    && numIn(a.v, 0, 1000) && typeof a.started === 'boolean' && typeof a.made === 'boolean'
    && numIn(a.tagged, 0, LIMITS.points) && numIn(a.of, 0, LIMITS.points) && numIn(a.km, 0, 2000)
    && numIn(a.sec, 0, 86400, false) && numIn(a.kmh, 0, 500, false) && numIn(a.startT, 0, 1e14, false) && numIn(a.endT, 0, 1e14, false);
}
const TASK_KEYS = ['id', 'name', 'site', 'created', 'updated', 'takeoff', 'race', 'ess', 'dir', 'speed', 'startOpen', 'deadline', 'tps', 'attempts'];
function validTask(t) {
  return isObj(t) && only(t, TASK_KEYS) && id(t.id) && str(t.name, LIMITS.name, true) && str(t.site, 80)
    && numIn(t.created, 0, 1e14) && numIn(t.updated, 0, 1e14, false)
    && (t.takeoff == null || typeof t.takeoff === 'boolean') && (t.race == null || typeof t.race === 'boolean')
    && (t.ess == null || typeof t.ess === 'boolean') && (t.dir == null || t.dir === 'exit' || t.dir === 'enter') && numIn(t.speed, 5, 80, false)
    && clock(t.startOpen) && clock(t.deadline)
    && Array.isArray(t.tps) && t.tps.length <= LIMITS.points && t.tps.every(validTp)
    && (t.attempts == null || (Array.isArray(t.attempts) && t.attempts.length <= LIMITS.attempts && t.attempts.every(validAttempt)));
}
export function validTasks(v) {
  return Array.isArray(v) && v.length <= LIMITS.tasks && v.every(validTask) && new Set(v.map((t) => t.id)).size === v.length;
}
