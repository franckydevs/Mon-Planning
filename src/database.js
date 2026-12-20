import Dexie from 'dexie';

export const DATABASE_NAME = 'MonPlanning';

export const db = new Dexie(DATABASE_NAME);

db.version(1).stores({
  jobs: '++id, name, active, startDate, endDate',
  shifts: '++id, jobId, date, status, [jobId+date]',
  clockEvents: '++id, shiftId, jobId, at, type',
  leaveBalances: '++id, jobId, year, category, [jobId+year]',
  preferences: '&key',
});

db.version(2).stores({
  jobs: '++id, name, active, startDate, endDate',
  shifts: '++id, jobId, date, status, [jobId+date]',
  clockEvents: '++id, shiftId, jobId, at, type',
  leaveBalances: '++id, jobId, year, category, [jobId+year]',
  preferences: '&key',
  weekTemplates: '++id, name, createdAt, jobId',
});

// Version 3 is additive: jobs, planned shifts, preferences and templates are untouched.
db.version(3).stores({
  jobs: '++id, name, active, startDate, endDate',
  shifts: '++id, jobId, date, status, [jobId+date]',
  clockEvents: '++id, shiftId, jobId, at, type',
  leaveBalances: '++id, jobId, year, category, [jobId+year]',
  preferences: '&key',
  weekTemplates: '++id, name, createdAt, jobId',
  workSessions: '++id, status, startedAt, endedAt, jobId, [jobId+startedAt]',
  timeEdits: '++id, entryId, changedAt',
});

export async function getPreference(key, fallback = null) {
  const entry = await db.preferences.get(key);
  return entry ? entry.value : fallback;
}

export async function setPreference(key, value) {
  await db.preferences.put({ key, value });
}
