const MINUTES_PER_DAY = 24 * 60;

export const SHIFT_KINDS = Object.freeze({
  work: 'Travail',
  rest: 'Repos',
  leave: 'Congé',
  rtt: 'RTT',
  sick: 'Maladie',
  holiday: 'Férié',
});

export function toLocalDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDateKey(key) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key ?? '');
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return toLocalDateKey(date) === key ? date : null;
}

export function addDays(date, amount) {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + amount);
  return result;
}

export function getMonday(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

export function getWeekDates(date) {
  const monday = getMonday(date);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

export function formatDuration(minutes) {
  const safeMinutes = Math.max(0, Math.trunc(Number(minutes) || 0));
  return `${String(Math.floor(safeMinutes / 60)).padStart(2, '0')}h${String(safeMinutes % 60).padStart(2, '0')}`;
}

export function parseTime(time) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '')) return null;
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function calculateShiftMinutes({ startAt, endAt, breakMinutes = 0 }) {
  const start = parseTime(startAt);
  const end = parseTime(endAt);
  if (start === null || end === null || start === end) return 0;
  let duration = end - start;
  if (duration < 0) duration += MINUTES_PER_DAY;
  const pause = Math.max(0, Math.trunc(Number(breakMinutes) || 0));
  return Math.max(0, duration - Math.min(pause, duration));
}

export function sumShiftMinutes(shifts) {
  return shifts.reduce((sum, shift) => {
    if ((shift.kind ?? 'work') !== 'work') return sum;
    return sum + calculateShiftMinutes(shift);
  }, 0);
}

export function monthGrid(date) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: offset }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function shiftMonth(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

export function shiftWeek(date, amount) {
  return addDays(getMonday(date), amount * 7);
}

export function normalizeJob(job) {
  const name = String(job?.name ?? '').trim();
  const employer = String(job?.employer ?? '').trim();
  const weeklyHours = Number(job?.weeklyHours ?? 0);
  if (!name) return { valid: false, error: 'Indiquez le nom du métier ou de l’emploi.' };
  if (!Number.isFinite(weeklyHours) || weeklyHours < 0 || weeklyHours > 168) {
    return { valid: false, error: 'Le nombre d’heures hebdomadaire doit être compris entre 0 et 168.' };
  }
  const startDate = job?.startDate ? parseDateKey(job.startDate) : null;
  const endDate = job?.endDate ? parseDateKey(job.endDate) : null;
  if (job?.startDate && !startDate) return { valid: false, error: 'La date de début est invalide.' };
  if (job?.endDate && !endDate) return { valid: false, error: 'La date de fin est invalide.' };
  if (startDate && endDate && endDate < startDate) return { valid: false, error: 'La date de fin doit être postérieure à la date de début.' };
  return {
    valid: true,
    value: {
      name,
      employer,
      weeklyMinutes: Math.round(weeklyHours * 60),
      startDate: job?.startDate || null,
      endDate: job?.endDate || null,
      active: job?.active !== false,
    },
  };
}

export function normalizeShift(shift) {
  const date = parseDateKey(shift?.date);
  const kind = SHIFT_KINDS[shift?.kind] ? shift.kind : 'work';
  const note = String(shift?.note ?? '').trim().slice(0, 500);
  if (!date) return { valid: false, error: 'La date sélectionnée est invalide.' };
  if (kind === 'work') {
    const start = parseTime(shift?.startAt);
    const end = parseTime(shift?.endAt);
    if (start === null || end === null) return { valid: false, error: 'Indiquez une heure de début et une heure de fin valides.' };
    if (start === end) return { valid: false, error: 'L’heure de début et de fin ne peuvent pas être identiques.' };
    const breakMinutes = Number(shift?.breakMinutes ?? 0);
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 720) {
      return { valid: false, error: 'La pause doit être comprise entre 0 et 720 minutes.' };
    }
    if (calculateShiftMinutes({ ...shift, breakMinutes }) <= 0) {
      return { valid: false, error: 'La pause est supérieure ou égale à la durée du créneau.' };
    }
    return { valid: true, value: { ...shift, date: shift.date, kind, note, breakMinutes, status: 'planned' } };
  }
  return { valid: true, value: { ...shift, date: shift.date, kind, note, startAt: null, endAt: null, breakMinutes: 0, status: 'planned' } };
}

// Gregorian computus; returns the local date of Easter Sunday.
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

export function frenchPublicHolidays(year) {
  const easter = easterSunday(year);
  const fixed = [
    [`${year}-01-01`, 'Jour de l’an'], [`${year}-05-01`, 'Fête du Travail'],
    [`${year}-05-08`, 'Victoire 1945'], [`${year}-07-14`, 'Fête nationale'],
    [`${year}-08-15`, 'Assomption'], [`${year}-11-01`, 'Toussaint'],
    [`${year}-11-11`, 'Armistice'], [`${year}-12-25`, 'Noël'],
  ];
  const movable = [
    [addDays(easter, 1), 'Lundi de Pâques'],
    [addDays(easter, 39), 'Ascension'],
    [addDays(easter, 50), 'Lundi de Pentecôte'],
  ].map(([date, name]) => [toLocalDateKey(date), name]);
  return new Map([...fixed, ...movable]);
}

export function getIsoWeekKey(date) {
  const thursday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  thursday.setDate(thursday.getDate() + 3 - ((thursday.getDay() + 6) % 7));
  const firstThursday = new Date(thursday.getFullYear(), 0, 4);
  firstThursday.setDate(firstThursday.getDate() + 3 - ((firstThursday.getDay() + 6) % 7));
  const week = 1 + Math.round((thursday - firstThursday) / 604800000);
  return `${thursday.getFullYear()}-W${String(week).padStart(2, '0')}`;
}
