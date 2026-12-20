import { db } from './database.js';
import { activeSession, correctedBreakOverrides, overlappingEntry, validateManualRecord } from './clock-logic.js';
import { clockEnd, clockPause, clockResume, newClockSession } from './clock-transitions.js';

const nowIso = () => new Date().toISOString();

async function getActive() {
  const open = await db.workSessions.where('status').anyOf('working', 'paused').toArray();
  return activeSession(open);
}

async function requireJob(jobId) {
  if (jobId == null) return;
  const job = await db.jobs.get(jobId);
  if (!job || !job.active) throw new Error('Cet emploi n’est plus actif. Choisissez un autre emploi.');
}

export async function beginClock(jobId) {
  return db.transaction('rw', db.workSessions, db.jobs, async () => {
    if (await getActive()) throw new Error('Un pointage est déjà ouvert.');
    await requireJob(jobId);
    const at = nowIso();
    return db.workSessions.add(newClockSession(jobId, at));
  });
}

export async function beginPause(paid = false) {
  return db.transaction('rw', db.workSessions, async () => {
    const entry = await getActive();
    const updated = clockPause(entry, nowIso(), paid);
    await db.workSessions.put(updated);
  });
}

export async function finishPause() {
  return db.transaction('rw', db.workSessions, async () => {
    const entry = await getActive();
    const updated = clockResume(entry, nowIso());
    await db.workSessions.put(updated);
  });
}

export async function endClock() {
  return db.transaction('rw', db.workSessions, async () => {
    const entry = await getActive();
    const updated = clockEnd(entry, nowIso());
    await db.workSessions.put(updated);
  });
}

export async function saveManualClock(raw, id = null) {
  const normalized = validateManualRecord(raw);
  if (!normalized.valid) throw new Error(normalized.error);
  return db.transaction('rw', db.workSessions, db.timeEdits, db.jobs, async () => {
    if (normalized.value.jobId != null && !await db.jobs.get(normalized.value.jobId)) {
      throw new Error('Cet emploi n’existe plus.');
    }
    const existing = await db.workSessions.toArray();
    if (overlappingEntry(existing, normalized.value.startedAt, normalized.value.endedAt, normalized.value.jobId, id)) {
      throw new Error('Ce créneau chevauche déjà des heures réelles pour le même emploi. Corrigez le pointage existant.');
    }
    const at = nowIso();
    if (id == null) {
      return db.workSessions.add({ ...normalized.value, status: 'closed', source: 'manual', pauses: [], createdAt: at, updatedAt: at });
    }
    const previous = await db.workSessions.get(id);
    if (!previous || previous.status !== 'closed' || previous.voidedAt) throw new Error('Ce pointage n’est plus modifiable.');
    // Keep second-precise timestamps for an untouched pause category.
    const overrides = correctedBreakOverrides(previous, normalized.value);
    const updated = { ...previous, ...normalized.value, ...overrides, updatedAt: at };
    const same = previous.startedAt === updated.startedAt && previous.endedAt === updated.endedAt &&
      previous.jobId === updated.jobId && previous.breakOverrideMinutes === updated.breakOverrideMinutes &&
      (previous.paidBreakOverrideMinutes ?? 0) === (updated.paidBreakOverrideMinutes ?? 0) && previous.note === updated.note;
    if (same) return id;
    await db.workSessions.put(updated);
    await db.timeEdits.add({ entryId: id, changedAt: at, action: 'edit', reason: String(raw?.reason ?? '').trim().slice(0, 300), before: previous, after: updated });
    return id;
  });
}

export async function voidClockEntry(id) {
  return db.transaction('rw', db.workSessions, db.timeEdits, async () => {
    const previous = await db.workSessions.get(id);
    if (!previous || previous.status !== 'closed' || previous.voidedAt) throw new Error('Ce pointage ne peut pas être annulé.');
    const at = nowIso();
    const updated = { ...previous, voidedAt: at, updatedAt: at };
    await db.workSessions.put(updated);
    await db.timeEdits.add({ entryId: id, changedAt: at, action: 'void', reason: 'Annulation demandée par l’utilisateur', before: previous, after: updated });
  });
}
