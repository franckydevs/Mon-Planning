import { instantMs } from './clock-logic.js';

function assertTime(when, min = null, strict = false) {
  const at = instantMs(when);
  if (at === null || (min !== null && (strict ? at <= min : at < min))) {
    throw new Error('Horloge de l’appareil incohérente. Vérifiez la date et l’heure.');
  }
  return at;
}

export function newClockSession(jobId, when) {
  assertTime(when);
  return {
    jobId, startedAt: when, endedAt: null, status: 'working', source: 'clock',
    pauses: [], breakOverrideMinutes: null, note: '', createdAt: when, updatedAt: when,
  };
}

export function clockPause(entry, when, paid = false) {
  if (!entry || entry.status !== 'working' || entry.endedAt != null) throw new Error('Aucun travail en cours à mettre en pause.');
  assertTime(when, assertTime(entry.startedAt), true);
  const pauses = [...(entry.pauses ?? []), { startedAt: when, endedAt: null, paid: Boolean(paid) }];
  return { ...entry, pauses, status: 'paused', updatedAt: when };
}

export function clockResume(entry, when) {
  if (!entry || entry.status !== 'paused' || entry.endedAt != null) throw new Error('Aucune pause en cours.');
  const pauses = [...(entry.pauses ?? [])];
  const last = pauses[pauses.length - 1];
  if (!last || last.endedAt) throw new Error('La pause est incohérente.');
  assertTime(when, assertTime(last.startedAt));
  pauses[pauses.length - 1] = { ...last, endedAt: when };
  return { ...entry, pauses, status: 'working', updatedAt: when };
}

export function clockEnd(entry, when) {
  if (!entry || entry.endedAt != null || !['working', 'paused'].includes(entry.status)) {
    throw new Error('Aucun pointage en cours.');
  }
  assertTime(when, assertTime(entry.startedAt), true);
  let updated = entry;
  if (entry.status === 'paused') updated = clockResume(entry, when);
  return { ...updated, endedAt: when, status: 'closed', updatedAt: when };
}
