// Legger til en kolonne hvis den mangler. Andre feil (som en overbelastet database) sendes videre, så skjemaet ikke
// merkes som ferdig før alt er på plass (src/worker.js).
export async function addColumn(db, table, column) {
  try { await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column}`).run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
}

// Et heltall fra en spørrestreng eller et verktøykall, innenfor grensene. Desimaltall rundes ned, og alt annet gir standardverdien.
export function int(v, d, lo, hi) {
  const n = Math.floor(Number(v));
  return Number.isSafeInteger(n) ? Math.min(hi, Math.max(lo, n)) : d;
}

// Genererte kolonner (GENERATED ALWAYS AS … VIRTUAL) regnes ut av databasen og kan ikke settes inn. SELECT * tar dem med,
// så kopier (sikkerhetskopien, flyttingen) må hoppe over dem.
export async function generated(db, table) {
  const { results } = await db.prepare(`SELECT name FROM pragma_table_xinfo(?) WHERE hidden IN (2, 3)`).bind(table).all();
  return new Set(results.map((c) => c.name));
}
