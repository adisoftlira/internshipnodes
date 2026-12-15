export function calendarDateParts(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const instant = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31 || Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== `${match[1]}-${match[2]}-${match[3]}`) return null;
  return { year, month, day };
}

export function formatCalendarDate(value, locale = 'en-UG', dateStyle = 'medium') {
  const parts = calendarDateParts(value);
  if (!parts) return '';
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  date.setUTCHours(0, 0, 0, 0);
  return new Intl.DateTimeFormat(locale, { dateStyle, timeZone: 'UTC' }).format(date);
}

export function calendarMonthKey(value) {
  const parts = calendarDateParts(value);
  return parts ? `${parts.year}-${String(parts.month).padStart(2, '0')}` : '';
}

export function calendarDayOfMonth(value) {
  return calendarDateParts(value)?.day ?? null;
}

export function calendarDaysUntil(value, now = new Date()) {
  const target = calendarDateParts(value);
  if (!target || !(now instanceof Date) || Number.isNaN(now.getTime())) return null;
  const utcDay = ({ year, month, day }) => {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  };
  const today = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  return Math.round((utcDay(target) - utcDay(today)) / 86400000);
}
