import { db } from './database.js';
import { downloadBlob } from './report-export.js';

export const BACKUP_TABLES = Object.freeze([
  'jobs', 'shifts', 'clockEvents', 'leaveBalances', 'preferences',
  'weekTemplates', 'workSessions', 'timeEdits',
]);
const MAX_BACKUP_BYTES = 30 * 1024 * 1024;
const textEncoder = new TextEncoder();
function isRecord(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function toHex(bytes) { return Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join(''); }
async function sha256(data) {
  if (!globalThis.crypto?.subtle) throw new Error('Une connexion sécurisée (HTTPS ou localhost) est nécessaire pour les sauvegardes.');
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(data))));
}

export async function makeBackup(database = db) {
  const tables = await database.transaction('r', ...BACKUP_TABLES.map((name) => database.table(name)), async () => {
    const pairs = await Promise.all(BACKUP_TABLES.map(async (name) => [name, await database.table(name).toArray()]));
    return Object.fromEntries(pairs);
  });
  const payload = { product: 'mon-planning', format: 1, createdAt: new Date().toISOString(), tables };
  const data = JSON.stringify(payload);
  const digest = await sha256(data);
  return JSON.stringify({ payload, sha256: digest });
}

export async function parseBackup(text) {
  if (typeof text !== 'string' || textEncoder.encode(text).length > MAX_BACKUP_BYTES) throw new Error('Sauvegarde trop volumineuse (30 Mo maximum).');
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('Le fichier de sauvegarde n’est pas un JSON valide.'); }
  if (!isRecord(parsed) || !isRecord(parsed.payload) || parsed.payload.product !== 'mon-planning' || parsed.payload.format !== 1) {
    throw new Error('Format de sauvegarde Mon Planning non reconnu.');
  }
  if (!/^[\da-f]{64}$/.test(parsed.sha256 ?? '')) throw new Error('Empreinte de sauvegarde manquante.');
  if (await sha256(JSON.stringify(parsed.payload)) !== parsed.sha256) throw new Error('Sauvegarde altérée : empreinte de sécurité incorrecte.');
  const tables = parsed.payload.tables;
  if (!isRecord(tables) || Object.keys(tables).some((key) => !BACKUP_TABLES.includes(key))) throw new Error('Tables de sauvegarde inconnues.');
  for (const name of BACKUP_TABLES) {
    const rows = tables[name];
    if (!Array.isArray(rows) || rows.length > 200000 || rows.some((row) => !isRecord(row))) throw new Error(`Table ${name} invalide.`);
  }
  const keyTables = ['jobs', 'shifts', 'clockEvents', 'leaveBalances', 'weekTemplates', 'workSessions', 'timeEdits'];
  for (const name of keyTables) {
    const ids = new Set();
    for (const row of tables[name]) {
      if (!Number.isSafeInteger(row.id) || row.id <= 0 || ids.has(row.id)) throw new Error(`Identifiant incorrect dans ${name}.`);
      ids.add(row.id);
    }
  }
  for (const row of tables.preferences) {
    if (typeof row.key !== 'string' || !row.key || row.key.length > 256) throw new Error('Préférence invalide.');
  }
  return parsed.payload;
}

export async function restoreBackup(payload, database = db) {
  const tables = BACKUP_TABLES.map((name) => database.table(name));
  // Single IndexedDB transaction: if any write fails, all pre-existing data is retained.
  await database.transaction('rw', ...tables, async () => {
    for (const table of tables) await table.clear();
    for (const name of BACKUP_TABLES) {
      const entries = payload.tables[name];
      if (entries.length) await database.table(name).bulkAdd(entries);
    }
  });
}

export function downloadBackup(data, prefix = 'Mon-Planning-Sauvegarde') {
  const date = new Date().toISOString().slice(0, 10);
  downloadBlob(new Blob([data], { type: 'application/json;charset=utf-8' }), `${prefix}-${date}.json`);
}

export async function importBackupFile(file, database = db) {
  if (!file || file.size > MAX_BACKUP_BYTES) throw new Error('Choisissez un fichier de sauvegarde valide de moins de 30 Mo.');
  const data = await file.text();
  return parseBackup(data);
}
