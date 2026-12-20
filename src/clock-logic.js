// Clock calculations deliberately use instants, not the browser timer's tick count.
// This keeps overnight shifts, daylight-saving changes and app restarts correct.
import { parseDateKey, toLocalDateKey } from './logic.js';

const MINUTE_MS = 60_000;

export function instantMs(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseLocalDateTime(value) {
  const match = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(value ?? '');
  if (!match || !parseDateKey(match[1])) return null;
  const [year, month, day] = match[1].split('-').map(Number);
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const date = new Date(year, month - 1, day, hour, minute);
  // Reject impossible times in DST spring transitions instead of silently shifting them.
  if (date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day || date.getHours() !== hour || date.getMinutes() !== minute) return null;
  return date.toISOString();
}

export function toLocalDateTime(iso) {
  const value = instantMs(iso);
  if (value === null) return '';
  const date = new Date(value);
  return `${toLocalDateKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function validateManualRecord(raw) {
  const start = parseLocalDateTime(raw?.startLocal);
  const end = parseLocalDateTime(raw?.endLocal);
  if (!start || !end) return { valid: false, error: 'Saisissez des dates et heures valides.' };
  const durationMs = Date.parse(end) - Date.parse(start);
  if (durationMs <= 0) return { valid: false, error: 'Le départ doit être après l’arrivée. Pour la nuit, choisissez le lendemain.' };
  if (durationMs > 366 * 86_400_000) return { valid: false, error: 'Cette période dépasse un an. Vérifiez les dates.' };
  const unpaid = Number(raw?.breakMinutes ?? 0);
  const paid = Number(raw?.paidBreakMinutes ?? 0);
  if (!Number.isInteger(unpaid) || unpaid < 0 || unpaid * MINUTE_MS > durationMs) {
    return { valid: false, error: 'La pause non rémunérée ne peut pas dépasser la durée du créneau.' };
  }
  if (!Number.isInteger(paid) || paid < 0 || (unpaid + paid) * MINUTE_MS > durationMs) {
    return { valid: false, error: 'Le total des pauses rémunérées et non rémunérées ne peut pas dépasser le créneau.' };
  }
  const jobId = raw?.jobId === '' || raw?.jobId == null ? null : Number(raw.jobId);
  if (jobId !== null && (!Number.isSafeInteger(jobId) || jobId <= 0)) {
    return { valid: false, error: 'Cet emploi est invalide.' };
  }
  return {
    valid: true,
    value: {
      startedAt: start, endedAt: end, jobId,
      breakOverrideMinutes: unpaid,
      paidBreakOverrideMinutes: paid,
      note: String(raw?.note ?? '').trim().slice(0, 500),
    },
  };
}

function boundedInterval(start, end, lower, upper) {
  return Math.max(0, Math.min(end, upper) - Math.max(start, lower));
}

export function sessionGrossMs(entry, now = new Date()) {
  const start = instantMs(entry?.startedAt);
  const end = entry?.endedAt ? instantMs(entry.endedAt) : now.getTime();
  if (start === null || end === null) return 0;
  return Math.max(0, end - start);
}

// A corrected/manual unpaid break has a duration but no exact timestamp; it is
// split proportionally between calendar days. Clocked breaks use exact instants.
export function workedMsInRange(entry, from, until, now = new Date()) {
  if (!entry || entry.voidedAt) return 0;
  const start = instantMs(entry.startedAt);
  const end = entry.endedAt ? instantMs(entry.endedAt) : now.getTime();
  const low = from instanceof Date ? from.getTime() : Number(from);
  const high = until instanceof Date ? until.getTime() : Number(until);
  if (start === null || end === null || !Number.isFinite(low) || !Number.isFinite(high) || high <= low || end <= start) return 0;
  const gross = end - start;
  const overlap = boundedInterval(start, end, low, high);
  if (!overlap) return 0;
  if (entry.breakOverrideMinutes != null) {
    const unpaid = Math.min(gross, Math.max(0, Number(entry.breakOverrideMinutes) || 0) * MINUTE_MS);
    return Math.max(0, overlap * (1 - unpaid / gross));
  }
  const unpaidMs = (entry.pauses ?? []).reduce((total, pause) => {
    if (pause.paid) return total;
    const pauseStart = instantMs(pause.startedAt);
    const pauseEnd = pause.endedAt ? instantMs(pause.endedAt) : end;
    if (pauseStart === null || pauseEnd === null || pauseEnd <= pauseStart) return total;
    return total + boundedInterval(Math.max(start, pauseStart), Math.min(end, pauseEnd), low, high);
  }, 0);
  return Math.max(0, overlap - Math.min(overlap, unpaidMs));
}

export function workedMs(entry, now = new Date()) {
  const start = instantMs(entry?.startedAt);
  const end = entry?.endedAt ? instantMs(entry.endedAt) : now.getTime();
  if (start === null || end === null) return 0;
  return workedMsInRange(entry, start, end, now);
}

export function totalWorkedMs(entries, from, until, now = new Date()) {
  return (entries ?? []).reduce((sum, entry) => sum + workedMsInRange(entry, from, until, now), 0);
}

export function localDayBounds(key) {
  const date = parseDateKey(key);
  if (!date) return null;
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return [date, next];
}

export function periodWorkedMs(entries, startKey, endKey, now = new Date()) {
  const first = localDayBounds(startKey);
  const last = localDayBounds(endKey);
  if (!first || !last) return 0;
  return totalWorkedMs(entries, first[0], last[1], now);
}

export function displayWorkedDuration(ms) {
  const total = Math.floor(Math.max(0, ms) / 1_000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function displayMinutes(ms) {
  return Math.floor(Math.max(0, ms) / MINUTE_MS);
}

export function allocateDisplayMinutes(dailyMilliseconds, totalMinutes = null) {
  const milliseconds = (dailyMilliseconds ?? []).map((value) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : 0;
  });
  const displayed = milliseconds.map((ms) => Math.floor(ms / MINUTE_MS));
  const expected = totalMinutes == null
    ? Math.floor(milliseconds.reduce((total, ms) => total + ms, 0) / MINUTE_MS)
    : Math.max(0, Math.trunc(totalMinutes));
  let remainder = expected - displayed.reduce((total, minutes) => total + minutes, 0);
  // When fractions are tied, give the additional minute to the earliest day.
  const order = milliseconds.map((ms, index) => ({ index, fraction: ms % MINUTE_MS }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  if (remainder > 0) {
    for (const { index } of order) {
      if (remainder <= 0) break;
      displayed[index] += 1;
      remainder -= 1;
    }
  } else if (remainder < 0) {
    for (const { index } of [...order].reverse()) {
      if (remainder >= 0) break;
      if (!displayed[index]) continue;
      displayed[index] -= 1;
      remainder += 1;
    }
  }
  return displayed;
}

// Version 0.3.2: round at the SESSION boundary, not the week boundary.
// A night shift may contain fractional minutes on two civil days. Allocating
// independently for each session prevents a minute from being assigned to an
// unrelated pointage (e.g. the live stopwatch on Sunday).
export function sessionMinutesByLocalDay(entries, dateKeys, now = new Date()) {
  const keys = Array.isArray(dateKeys) ? dateKeys : [];
  const totals = new Map(keys.filter((key) => parseDateKey(key)).map((key) => [key, 0]));
  const nowMs = now.getTime();
  for (const entry of entries ?? []) {
    if (!entry || entry.voidedAt) continue;
    const start = instantMs(entry.startedAt);
    const end = entry.endedAt ? instantMs(entry.endedAt) : nowMs;
    if (start === null || end === null || end <= start) continue;

    const fullMinutes = displayMinutes(workedMsInRange(entry, start, end, now));
    if (!fullMinutes) continue;

    // Start at local midnight and advance by civil days, not fixed 24h windows.
    // This also respects daylight saving changes (23h/25h days).
    let cursor = new Date(start);
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
    const parts = [];
    while (cursor.getTime() < end) {
      const next = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
      if (next.getTime() <= cursor.getTime()) break; // Defensive guard.
      const milliseconds = workedMsInRange(entry, cursor, next, now);
      parts.push({ key: toLocalDateKey(cursor), milliseconds });
      cursor = next;
    }

    const perDay = allocateDisplayMinutes(parts.map((part) => part.milliseconds), fullMinutes);
    for (let index = 0; index < parts.length; index += 1) {
      const key = parts[index].key;
      if (totals.has(key)) totals.set(key, totals.get(key) + perDay[index]);
    }
  }
  return keys.map((key) => totals.get(key) ?? 0);
}

// The same rounding policy is used for daily, weekly and monthly summaries.
export function periodDisplayMinutes(entries, startKey, endKey, now = new Date()) {
  const first = parseDateKey(startKey);
  const last = parseDateKey(endKey);
  if (!first || !last || first > last) return 0;
  const keys = [];
  for (let day = first; day <= last; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
    keys.push(toLocalDateKey(day));
  }
  return sessionMinutesByLocalDay(entries, keys, now).reduce((sum, minutes) => sum + minutes, 0);
}

export function displaySignedMinutes(minutes) {
  const sign = minutes < 0 ? '−' : minutes > 0 ? '+' : '';
  const whole = Math.abs(Math.trunc(minutes));
  return `${sign}${String(Math.floor(whole / 60)).padStart(2, '0')}h${String(whole % 60).padStart(2, '0')}`;
}

export function unpaidBreakMinutes(entry, now = new Date()) {
  if (entry.breakOverrideMinutes != null) return Number(entry.breakOverrideMinutes) || 0;
  const end = entry.endedAt ? instantMs(entry.endedAt) : now.getTime();
  const result = (entry.pauses ?? []).reduce((sum, pause) => {
    if (pause.paid) return sum;
    const start = instantMs(pause.startedAt);
    const finish = pause.endedAt ? instantMs(pause.endedAt) : end;
    return sum + (start !== null && finish !== null ? Math.max(0, finish - start) : 0);
  }, 0);
  return Math.round(result / MINUTE_MS);
}

export function paidBreakMinutes(entry, now = new Date()) {
  if (entry?.paidBreakOverrideMinutes != null) return Number(entry.paidBreakOverrideMinutes) || 0;
  const end = entry?.endedAt ? instantMs(entry.endedAt) : now.getTime();
  const result = (entry?.pauses ?? []).reduce((sum, pause) => {
    if (!pause.paid) return sum;
    const start = instantMs(pause.startedAt);
    const finish = pause.endedAt ? instantMs(pause.endedAt) : end;
    return sum + (start !== null && finish !== null ? Math.max(0, finish - start) : 0);
  }, 0);
  return Math.round(result / MINUTE_MS);
}

// Preserve timestamp-precise pauses during edits that only change the note or job.
// A changed pause or time range gets a separate minute override per category.
export function correctedBreakOverrides(previous, normalized) {
  const sameBounds = previous.startedAt === normalized.startedAt && previous.endedAt === normalized.endedAt;
  let breakOverrideMinutes = normalized.breakOverrideMinutes;
  let paidBreakOverrideMinutes = normalized.paidBreakOverrideMinutes;
  if (sameBounds && previous.breakOverrideMinutes == null && breakOverrideMinutes === unpaidBreakMinutes(previous)) {
    breakOverrideMinutes = null;
  }
  if (sameBounds && previous.paidBreakOverrideMinutes == null && paidBreakOverrideMinutes === paidBreakMinutes(previous)) {
    paidBreakOverrideMinutes = null;
  }
  return { breakOverrideMinutes, paidBreakOverrideMinutes };
}

export function overlappingEntry(entries, startIso, endIso, jobId, excludedId = null, now = new Date()) {
  const start = instantMs(startIso);
  const end = instantMs(endIso);
  if (start === null || end === null || end <= start) return null;
  return (entries ?? []).find((entry) => {
    if (entry.voidedAt || entry.id === excludedId || (entry.jobId ?? null) !== (jobId ?? null)) return false;
    const otherStart = instantMs(entry.startedAt);
    const otherEnd = entry.endedAt == null ? now.getTime() : instantMs(entry.endedAt);
    return otherStart !== null && otherEnd !== null && otherStart < end && otherEnd > start;
  }) ?? null;
}

export function activeSession(entries) {
  return (entries ?? []).find((entry) => !entry.voidedAt && entry.endedAt == null && (entry.status === 'working' || entry.status === 'paused')) ?? null;
}
