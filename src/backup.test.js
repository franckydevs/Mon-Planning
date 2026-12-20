import { describe, it, expect } from 'vitest';
import { BACKUP_TABLES, parseBackup } from './backup.js';

const emptyTables = () => Object.fromEntries(BACKUP_TABLES.map((name) => [name, []]));
const sign = async (payload) => {
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return JSON.stringify({ payload, sha256: [...hash].map((n) => n.toString(16).padStart(2, '0')).join('') });
};
const payload = () => ({ product: 'mon-planning', format: 1, createdAt: '2026-12-20T12:00:00.000Z', tables: emptyTables() });
const rejects = async (promise) => { let failed = false; try { await promise; } catch { failed = true; } return failed; };

describe('restauration et intégrité des sauvegardes', () => {
  it('accepte une sauvegarde signée vide', async () => expect((await parseBackup(await sign(payload()))).product).toBe('mon-planning'));
  it('accepte emplois, pointages et préférences signés', async () => {
    const data = payload();
    data.tables.jobs.push({ id: 1, name: 'TEST' });
    data.tables.workSessions.push({ id: 1, jobId: 1 });
    data.tables.preferences.push({ key: 'salary:job:1', value: { hourlyGross: 12 } });
    expect((await parseBackup(await sign(data))).tables.workSessions.length).toBe(1);
  });
  it('refuse une signature falsifiée', async () => {
    const backup = JSON.parse(await sign(payload()));
    backup.sha256 = 'a'.repeat(64);
    expect(await rejects(parseBackup(JSON.stringify(backup)))).toBe(true);
  });
  it('refuse un produit étranger', async () => {
    const data = payload(); data.product = 'autre-app';
    expect(await rejects(parseBackup(await sign(data)))).toBe(true);
  });
  it('refuse une table inconnue', async () => {
    const data = payload(); data.tables.passwords = [];
    expect(await rejects(parseBackup(await sign(data)))).toBe(true);
  });
  it('refuse une table manquante', async () => {
    const data = payload(); delete data.tables.jobs;
    expect(await rejects(parseBackup(await sign(data)))).toBe(true);
  });
  it('refuse les identifiants en double', async () => {
    const data = payload(); data.tables.jobs.push({ id: 1 }, { id: 1 });
    expect(await rejects(parseBackup(await sign(data)))).toBe(true);
  });
  it('refuse les préférences sans clé', async () => {
    const data = payload(); data.tables.preferences.push({ key: null });
    expect(await rejects(parseBackup(await sign(data)))).toBe(true);
  });
});

// Integration-style checks with an in-memory transactional database. They
// exercise all-table replacement without touching any real browser profile.
function mockDatabase(startingRows = {}, failOnTable = '') {
  let records = Object.fromEntries(BACKUP_TABLES.map((name) => [name, structuredClone(startingRows[name] ?? [])]));
  return {
    records: () => structuredClone(records),
    table(name) {
      return {
        async clear() { records[name] = []; },
        async bulkAdd(rows) {
          if (name === failOnTable) throw new Error('Écriture de test impossible.');
          records[name].push(...structuredClone(rows));
        },
      };
    },
    async transaction(_mode, ...args) {
      const task = args.pop();
      const snapshot = structuredClone(records);
      try { return await task(); }
      catch (error) { records = snapshot; throw error; }
    },
  };
}

describe('restauration transactionnelle et sélection de fichiers', () => {
  it('lit un fichier JSON choisi avec un navigateur', async () => {
    const source = payload();
    source.tables.jobs.push({ id: 8, name: 'Vendeuse TEST', weeklyMinutes: 2100 });
    const content = await sign(source);
    const { importBackupFile } = await import('./backup.js');
    const imported = await importBackupFile({ size: content.length, text: async () => content });
    expect(imported.tables.jobs[0].weeklyMinutes).toBe(2100);
  });
  it('ne restaure rien si la signature est invalide', async () => {
    const { importBackupFile } = await import('./backup.js');
    const text = JSON.stringify({ payload: payload(), sha256: '0'.repeat(64) });
    expect(await rejects(importBackupFile({ size: text.length, text: async () => text }))).toBe(true);
  });
  it('remplace les huit tables atomiquement', async () => {
    const { restoreBackup } = await import('./backup.js');
    const original = emptyTables();
    original.jobs = [{ id: 1, name: 'Avant' }];
    original.preferences = [{ key: 'theme', value: 'dark' }];
    const database = mockDatabase(original);
    const incoming = payload();
    incoming.tables.jobs.push({ id: 5, name: 'Après', weeklyMinutes: 2100 });
    incoming.tables.workSessions.push({ id: 6, jobId: 5, startedAt: '2026-12-14T08:00:00Z' });
    incoming.tables.preferences.push({ key: 'theme', value: 'light' });
    await restoreBackup(incoming, database);
    expect(database.records().jobs).toEqual(incoming.tables.jobs);
    expect(database.records().workSessions).toEqual(incoming.tables.workSessions);
    expect(database.records().preferences).toEqual(incoming.tables.preferences);
  });
  it('annule toute la transaction si une table échoue', async () => {
    const { restoreBackup } = await import('./backup.js');
    const original = emptyTables();
    original.jobs = [{ id: 1, name: 'À préserver' }];
    original.preferences = [{ key: 'financeEnabled', value: true }];
    const database = mockDatabase(original, 'workSessions');
    const incoming = payload();
    incoming.tables.jobs.push({ id: 2, name: 'Importé' });
    incoming.tables.workSessions.push({ id: 3, jobId: 2 });
    expect(await rejects(restoreBackup(incoming, database))).toBe(true);
    expect(database.records()).toEqual(original);
  });
});
