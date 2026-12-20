// Reuse the version-3 preferences store for the optional modules. This avoids
// upgrading IndexedDB and keeps an immediate code rollback to 0.3.2 possible.
import { db } from './database.js';

const SALARY_PREFIX = 'salary:job:';
const LEAVE_PREFIX = 'ledger:entry:';
const COUNTER_KEY = 'ledger:next-id';

export const salarySettings = {
  async toArray() {
    const records = await db.preferences.where('key').startsWith(SALARY_PREFIX).toArray();
    return records.map((item) => item.value);
  },
  async put(item) {
    return db.preferences.put({ key: SALARY_PREFIX + item.jobKey, value: item });
  },
};

export const leaveEntries = {
  async toArray() {
    const records = await db.preferences.where('key').startsWith(LEAVE_PREFIX).toArray();
    return records.map((item) => item.value);
  },
  async get(id) {
    return (await db.preferences.get(LEAVE_PREFIX + id))?.value ?? null;
  },
  async add(item) {
    return db.transaction('rw', db.preferences, async () => {
      const current = Number((await db.preferences.get(COUNTER_KEY))?.value || 1);
      if (!Number.isSafeInteger(current) || current <= 0) throw new Error('Compteur local de mouvements invalide.');
      const entry = { ...item, id: current };
      await db.preferences.put({ key: LEAVE_PREFIX + current, value: entry });
      await db.preferences.put({ key: COUNTER_KEY, value: current + 1 });
      return current;
    });
  },
  async update(id, change) {
    return db.transaction('rw', db.preferences, async () => {
      const key = LEAVE_PREFIX + id;
      const row = await db.preferences.get(key);
      if (!row) throw new Error('Mouvement introuvable.');
      await db.preferences.put({ key, value: { ...row.value, ...change } });
    });
  },
};
