export type CalendarDateParts = { year: number; month: number; day: number };
export function calendarDateParts(value: unknown): CalendarDateParts | null;
export function formatCalendarDate(value: unknown, locale?: string, dateStyle?: 'full' | 'long' | 'medium' | 'short'): string;
export function calendarMonthKey(value: unknown): string;
export function calendarDayOfMonth(value: unknown): number | null;
export function calendarDaysUntil(value: unknown, now?: Date): number | null;
