const MINUTES_PER_DAY = 24 * 60;

export function toLocalDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMonday(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekday = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - weekday);
  return monday;
}

export function getWeekDates(date) {
  const monday = getMonday(date);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + index);
    return day;
  });
}

export function formatDuration(minutes) {
  const safeMinutes = Math.max(0, Math.trunc(Number(minutes) || 0));
  const hours = Math.floor(safeMinutes / 60);
  const remainingMinutes = safeMinutes % 60;
  return `${String(hours).padStart(2, '0')}h${String(remainingMinutes).padStart(2, '0')}`;
}

export function calculateShiftMinutes({ startAt, endAt, breakMinutes = 0 }) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startAt ?? '')) return 0;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(endAt ?? '')) return 0;

  const toMinutes = (time) => {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
  };

  let duration = toMinutes(endAt) - toMinutes(startAt);
  if (duration < 0) duration += MINUTES_PER_DAY;
  if (duration === 0) return 0;
  const pause = Math.max(0, Math.trunc(Number(breakMinutes) || 0));
  return Math.max(0, duration - Math.min(pause, duration));
}

export function sumShiftMinutes(shifts) {
  return shifts.reduce((sum, shift) => sum + calculateShiftMinutes(shift), 0);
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
  const result = getMonday(date);
  result.setDate(result.getDate() + amount * 7);
  return result;
}
