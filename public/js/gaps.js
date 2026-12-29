// Hull i egen logg (Turer › Hull i loggen, #/turer/hull): det som gjør tellingen feil, altså turer uten vinge eller
// startsted, spor uten klokkeslett, og tall som ikke henger sammen (dato mot starttid, dato fram i tid, urimelig flytid, tall serveren ikke lagret).
// Turene endres aldri av seg selv: hvert hull kan ha et forslag (patch) som piloten godtar, og det som ikke er en feil,
// merkes som greit (gapsOk på turen, bare eieren ser det). Egen fil, så den kan testes uten resten av appen
// (tests/unit/gaps.test.mjs).
(function (root) {
  'use strict';

  // Gruppene i utvalget, i den rekkefølgen de vises. Hvert hull har sin egen nøkkel, så «greit» gjelder bare det.
  const GROUPS = { vinge: 'Vinge', startsted: 'Startsted', klokkeslett: 'Klokkeslett', tall: 'Tall som ikke stemmer' };
  const KEYS = { spor: 'spor', vinge: 'vinge', startsted: 'startsted', klokkeslett: 'klokkeslett', dato: 'tall', framtid: 'tall', flytid: 'tall', grenser: 'tall' };
  const MAX_SEC = 12 * 3600; // en tur over 12 timer er nesten alltid et spor som sto på etter landing, eller en skrivefeil
  const NEAR_DAYS = 60; // vingen fra en annen tur foreslås bare når den turen er innen to måneder
  const DAY = 864e5;

  const dayMs = (d) => Date.parse(d + 'T12:00:00Z');
  const fmt = (d) => { const [y, m, dd] = String(d).split('-'); return `${+dd}.${+m}.${y}`; };

  /**
   * Hullene på en egen tur: [{ key, group, text, fix?: { label, patch } }]. ctx gir oppslagene fra appen:
   * osloDate(ms), today ('YYYY-MM-DD'), knownSite(id), siteAt({lat, lon}) og siteByName(navn) → { id, name } | null,
   * wingByText(tekst) → { id, name } | null, wingName(id), og others: de andre egne turene (for vinge og sted samme dag).
   */
  function find(f, ctx) {
    const out = [];
    const add = (key, text, fix) => out.push({ key, group: KEYS[key], text, ...(fix ? { fix } : {}) });
    // Manglende spor er ikke et hull: turer uten spor teller i antall turer og flytid, og turene med spor er grunnlaget
    // for analysene. Sporet kan lastes opp på selve turen.

    if (!f.wingId) {
      let w = f.gliderInFile ? ctx.wingByText(f.gliderInFile) : null, why = w ? (w.name.toLowerCase() === f.gliderInFile.trim().toLowerCase() ? 'samme navn' : `fra «${f.gliderInFile}» i fila`) : '';
      if (!w) {
        // Vingen fra den nærmeste egne turen i tid med samme gren
        let best = null, bd = Infinity;
        for (const o of ctx.others || []) {
          if (o.id === f.id || !o.wingId || (o.category || 'PG') !== (f.category || 'PG') || !ctx.wingName(o.wingId)) continue;
          const d = Math.abs(dayMs(o.date) - dayMs(f.date));
          if (d < bd) { bd = d; best = o; }
        }
        if (best && bd <= NEAR_DAYS * DAY) { w = { id: best.wingId, name: ctx.wingName(best.wingId) }; why = bd ? `som du fløy ${fmt(best.date)}` : 'som du fløy samme dag'; }
      }
      add('vinge', f.gliderInFile ? `Vingen «${f.gliderInFile}» er ikke koblet til en vinge under Utstyr.` : 'Mangler vinge.', w ? { label: `${w.name} (${why})`, patch: { wingId: w.id } } : null);
    }

    if (!f.siteId) {
      const to = f.stats && Array.isArray(f.stats.to) ? { lat: f.stats.to[0], lon: f.stats.to[1] } : null;
      let s = to ? ctx.siteAt(to) : null, why = s ? 'nærmest starten i sporet' : '';
      const nm = String(f.launchName || '').trim();
      if (!s && nm && !/^(ukjent|annet)/i.test(nm)) { s = ctx.siteByName(nm); why = s ? `samme navn som «${nm}»` : ''; }
      if (!s) {
        const same = (ctx.others || []).filter((o) => o.id !== f.id && o.date === f.date && o.siteId && ctx.knownSite(o.siteId));
        const ids = [...new Set(same.map((o) => o.siteId))];
        if (ids.length === 1) { s = { id: ids[0], name: ctx.knownSite(ids[0]).name }; why = 'der du fløy samme dag'; }
      }
      add('startsted', 'Mangler startsted.', s ? { label: `${s.name} (${why})`, patch: { siteId: s.id, launchName: s.name } } : null);
    }

    // En tur ført for hånd er komplett med bare dagen (ofte flere starter i én føring), så klokkeslettet mangler bare når
    // turen har spor uten tid.
    if (!f.start) { if (f.track) add('klokkeslett', 'Sporet har ikke klokkeslett for starten. Åpne turen for å føre det.'); }
    else {
      const d = ctx.osloDate(f.start);
      if (d !== f.date) add('dato', `Datoen er ${fmt(f.date)}, men starttida er ${fmt(d)} i norsk tid.`, { label: `Sett datoen til ${fmt(d)}`, patch: { date: d } });
    }
    if (f.date > ctx.today) add('framtid', `Datoen ${fmt(f.date)} er fram i tid.`);
    if (!(f.duration > 0)) add('flytid', 'Mangler flytid.');
    else if (f.duration > MAX_SEC) add('flytid', `Flytida er ${Math.floor(f.duration / 3600)} timer${(f.starts || 1) > 1 ? ` for ${f.starts} starter` : ''}. Det er uvanlig lenge.`);
    if (Array.isArray(f.capped) && f.capped.length) add('grenser', 'Noen tall på turen kan ikke stemme og ble ikke lagret. Åpne turen for å se dem.');
    return out;
  }

  /** Hullene som ikke er merket som greit. */
  const open = (f, ctx) => { const ok = new Set(Array.isArray(f.gapsOk) ? f.gapsOk : []); return find(f, ctx).filter((g) => !ok.has(g.key)); };
  /** gapsOk etter at nøklene er merket som greit (eller tatt bort med undo). Bare kjente nøkler, sortert. */
  function markOk(f, keys, undo = false) {
    const s = new Set((Array.isArray(f.gapsOk) ? f.gapsOk : []).filter((k) => k in KEYS));
    for (const k of keys) if (k in KEYS) { if (undo) s.delete(k); else s.add(k); }
    return [...s].sort();
  }
  /** Antallet turer med åpne hull i hver gruppe, og i alt: { total, vinge: n, … }. */
  function count(list, ctx) {
    const out = { total: 0, ...Object.fromEntries(Object.keys(GROUPS).map((g) => [g, 0])) };
    for (const f of list) {
      const gs = new Set(open(f, ctx).map((g) => g.group));
      if (gs.size) out.total++;
      gs.forEach((g) => { out[g]++; });
    }
    return out;
  }

  root.Gaps = { GROUPS, KEYS, MAX_SEC, find, open, markOk, count };
})(typeof window !== 'undefined' ? window : globalThis);
