import { addDays, calculateShiftMinutes, parseDateKey, toLocalDateKey } from './logic.js';
import { sessionMinutesByLocalDay, paidBreakMinutes, unpaidBreakMinutes } from './clock-logic.js';

export const MAX_REPORT_DAYS = 732;

export function datesInRange(first, last) {
  const start = parseDateKey(first);
  const finish = parseDateKey(last);
  if (!start || !finish || start > finish) return [];
  const result = [];
  for (let cursor = start; cursor <= finish && result.length <= MAX_REPORT_DAYS; cursor = addDays(cursor, 1)) {
    result.push(toLocalDateKey(cursor));
  }
  return result.length > MAX_REPORT_DAYS ? [] : result;
}

export function selectJob(rows, filter = 'all') {
  if (filter === 'all') return rows;
  if (filter === 'none') return rows.filter((entry) => entry.jobId == null);
  return rows.filter((entry) => String(entry.jobId) === String(filter));
}

export function activeOnDate(job, date) {
  return (!job.startDate || job.startDate <= date) && (!job.endDate || job.endDate >= date);
}

export function contractMinutesForDates(jobs, dates, filter = 'all') {
  // Jobs are identified by id, whereas shifts and sessions carry jobId.
  const selected = filter === 'all' ? jobs : filter === 'none' ? [] : jobs.filter((job) => String(job.id) === String(filter));
  // Indicative civil-day prorating, not payroll or overtime computation.
  const minutes = selected.reduce((total, job) => {
    // normalizeJob stores weeklyMinutes, not weeklyHours. Keep the latter only
    // for compatibility with any older, manually imported job records.
    const weeklyMinutes = Number(job.weeklyMinutes ?? (job.weeklyHours == null ? 0 : Number(job.weeklyHours) * 60));
    if (!Number.isFinite(weeklyMinutes) || weeklyMinutes <= 0) return total;
    return total + dates.reduce((sum, date) => sum + (activeOnDate(job, date) ? weeklyMinutes / 7 : 0), 0);
  }, 0);
  return Math.round(minutes);
}

export function reportForRange({ shifts = [], sessions = [], jobs = [], first, last, jobFilter = 'all', now = new Date() }) {
  const dates = datesInRange(first, last);
  if (!dates.length) throw new Error('Choisissez une période valide de deux ans maximum.');
  const chosenShifts = selectJob(shifts, jobFilter).filter((shift) => shift.date >= first && shift.date <= last);
  const chosenSessions = selectJob(sessions, jobFilter);
  const realByDay = sessionMinutesByLocalDay(chosenSessions, dates, now);
  const planned = new Map();
  for (const shift of chosenShifts) {
    if (!planned.has(shift.date)) planned.set(shift.date, 0);
    if ((shift.kind ?? 'work') === 'work') planned.set(shift.date, planned.get(shift.date) + calculateShiftMinutes(shift));
  }
  const rows = dates.map((date, index) => {
    const scheduled = planned.get(date) ?? 0;
    const worked = realByDay[index] ?? 0;
    return { date, plannedMinutes: scheduled, actualMinutes: worked, diffMinutes: worked - scheduled };
  });
  const totals = rows.reduce((a, row) => ({
    plannedMinutes: a.plannedMinutes + row.plannedMinutes,
    actualMinutes: a.actualMinutes + row.actualMinutes,
  }), { plannedMinutes: 0, actualMinutes: 0 });
  const contractMinutes = contractMinutesForDates(jobs, dates, jobFilter);
  const startingSessions = chosenSessions.filter((session) => !session.voidedAt && typeof session.startedAt === 'string' &&
    toLocalDateKey(new Date(session.startedAt)) >= first && toLocalDateKey(new Date(session.startedAt)) <= last);
  const paidMinutes = startingSessions.reduce((sum, item) => sum + paidBreakMinutes(item, now), 0);
  const unpaidMinutes = startingSessions.reduce((sum, item) => sum + unpaidBreakMinutes(item, now), 0);
  return {
    first, last, jobFilter, rows, days: dates.length,
    plannedMinutes: totals.plannedMinutes, actualMinutes: totals.actualMinutes,
    diffMinutes: totals.actualMinutes - totals.plannedMinutes,
    contractMinutes, contractDiffMinutes: totals.actualMinutes - contractMinutes,
    paidBreakMinutes: paidMinutes, unpaidBreakMinutes: unpaidMinutes,
  };
}

export function monthlyTrends(report) {
  const map = new Map();
  for (const row of report.rows) {
    const month = row.date.slice(0, 7);
    const current = map.get(month) ?? { month, plannedMinutes: 0, actualMinutes: 0 };
    current.plannedMinutes += row.plannedMinutes;
    current.actualMinutes += row.actualMinutes;
    map.set(month, current);
  }
  return [...map.values()];
}

export function euro(value) {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(value);
}

export function grossForJob(actualMinutes, hourlyGross, extraGross = 0) {
  const minutes = Number(actualMinutes);
  const rate = Number(hourlyGross);
  const bonus = Number(extraGross);
  if (![minutes, rate, bonus].every(Number.isFinite) || minutes < 0 || rate < 0 || rate > 10000 || bonus < 0 || bonus > 1000000) {
    throw new Error('Valeurs de rémunération invalides.');
  }
  return Math.round((minutes / 60 * rate + bonus) * 100) / 100;
}

export const LEAVE_TYPES = Object.freeze({ leave: { title: 'Congés payés', unit: 'jours' }, rtt: { title: 'RTT', unit: 'jours' }, recovery: { title: 'Récupération', unit: 'heures' } });

export function leaveBalances(entries, jobFilter = 'all') {
  const result = { leave: 0, rtt: 0, recovery: 0 };
  for (const entry of selectJob(entries, jobFilter)) {
    if (entry.voidedAt || !Object.hasOwn(result, entry.category)) continue;
    const amount = Number(entry.delta);
    if (Number.isFinite(amount)) result[entry.category] += amount;
  }
  return Object.fromEntries(Object.entries(result).map(([key, value]) => [key, Math.round(value * 100) / 100]));
}

export function validateLeaveEntry(raw) {
  const category = String(raw?.category ?? '');
  const date = String(raw?.date ?? '');
  const delta = Number(raw?.delta);
  const jobId = raw?.jobId === '' || raw?.jobId == null ? null : Number(raw.jobId);
  if (!Object.hasOwn(LEAVE_TYPES, category)) throw new Error('Type de compteur invalide.');
  if (!parseDateKey(date)) throw new Error('Date invalide.');
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 10000 || Math.abs(Math.round(delta * 100) - delta * 100) > 1e-8) {
    throw new Error('Indiquez une quantité positive ou négative (deux décimales maximum).');
  }
  if (jobId != null && (!Number.isSafeInteger(jobId) || jobId <= 0)) throw new Error('Emploi invalide.');
  return { category, date, delta, jobId, note: String(raw?.note ?? '').trim().slice(0, 300) };
}
