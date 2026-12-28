// Retningene per startsted til Flyvær i Været (src/launchsectors.js). Oppdiktede steder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { sectorsOf, launchSectors } from '../../src/launchsectors.js';

test('naboretninger slås sammen, og kvaliteten følger startene', () => {
  assert.deepEqual(sectorsOf([{ dirs: ['S', 'SE', 'E'], ok: true, q: 'ppp' }, { dirs: ['NW'], ok: true, q: 'm' }]), [
    { from: 67.5, to: 202.5, quality: 'good' },
    { from: 292.5, to: 337.5, quality: 'marginal' },
  ]);
});

test('en sektor over nord deles ikke', () => {
  assert.deepEqual(sectorsOf([{ dirs: ['NW', 'N', 'NE'], ok: true, q: 'ppp' }]), [{ from: 292.5, to: 67.5, quality: 'good' }]);
});

test('starter som ikke er egnet, og retninger merket n, tas ikke med', () => {
  assert.deepEqual(sectorsOf([{ dirs: ['W', 'SW'], ok: false, q: 'nn' }]), []);
  assert.deepEqual(sectorsOf([{ dirs: ['W', 'SW'], ok: true, q: 'pn' }]), [{ from: 247.5, to: 292.5, quality: 'good' }]);
  assert.deepEqual(sectorsOf([{ dirs: ['W'], ok: true, q: null }]), [{ from: 247.5, to: 292.5, quality: 'good' }]);
  assert.deepEqual(sectorsOf(null), []);
});

test('alle retninger gir hele sirkelen', () => {
  assert.deepEqual(sectorsOf([{ dirs: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], ok: true, q: 'pppppppp' }]), [{ from: 0, to: 359, quality: 'good' }]);
});

test('bare steder med hovedstart i registeret og egnede starter kommer med', async () => {
  const sql = new DatabaseSync(':memory:');
  sql.exec('CREATE TABLE site_texts (site TEXT PRIMARY KEY, data TEXT)');
  const ins = sql.prepare('INSERT INTO site_texts VALUES (?, ?)');
  ins.run('provelia', JSON.stringify({ points: { launches: [{ dirs: ['N'], ok: true, q: 'p', lat: 61.1, lon: 10.6 }] } }));
  ins.run('ukjent', JSON.stringify({ points: { launches: [{ dirs: ['N'], ok: true, q: 'p' }] } }));
  ins.run('ikkeegnet', JSON.stringify({ points: { launches: [{ dirs: ['N'], ok: false, q: 'n' }] } }));
  const db = { prepare: (q) => ({ all: async () => ({ results: sql.prepare(q).all() }) }) };
  const sites = [
    { kind: 'launch', site: 'provelia', siteName: 'Prøvelia', lat: 61.1235, lon: 10.6543, ele: 800, main: true },
    { kind: 'launch', site: 'ikkeegnet', name: 'Ikke egnet', lat: 61.2, lon: 10.7 },
    { kind: 'landing', site: 'ukjent', lat: 61.3, lon: 10.8 },
  ];
  assert.deepEqual(await launchSectors(db, sites), [
    { id: 'provelia', name: 'Prøvelia', lat: 61.1235, lon: 10.6543, elevation_m: 800, sectors: [{ from: 337.5, to: 22.5, quality: 'good' }] },
  ]);
});
