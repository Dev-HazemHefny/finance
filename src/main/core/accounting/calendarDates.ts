import type { DateRange } from '@shared/types';
import { ValidationError } from '../errors/AppError';

const DAY_MS = 86_400_000;

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

function isoDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function isIsoDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(dayNumber(date)) && isoDay(dayNumber(date)) === date;
}

export function validateRange(range: DateRange): void {
  if (!isIsoDate(range.startDate) || !isIsoDate(range.endDate)) {
    throw new ValidationError('Start and end dates must be valid YYYY-MM-DD dates.');
  }
  if (range.startDate > range.endDate) throw new ValidationError('Start date must not follow end date.');
}

export function calendarName(value: string): string {
  const name = value.trim();
  if (!name) throw new ValidationError('A name is required.');
  return name;
}

export function fiscalPeriodNameKey(value: string): string {
  return value.trim().normalize('NFC').toLowerCase();
}

export function inclusiveDays(range: DateRange): number {
  return dayNumber(range.endDate) - dayNumber(range.startDate) + 1;
}

export function monthlyRanges(year: DateRange): Array<DateRange & { name: string }> {
  const ranges = [];
  const end = dayNumber(year.endDate);
  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
  for (let cursor = dayNumber(year.startDate); cursor <= end;) {
    const month = new Date(cursor * DAY_MS);
    const name = monthName.format(month) + ' ' + isoDay(cursor).slice(0, 4);
    const next = month.setUTCMonth(month.getUTCMonth() + 1, 1) / DAY_MS;
    ranges.push({ name, startDate: isoDay(cursor), endDate: isoDay(Math.min(end, next - 1)) });
    cursor = next;
  }
  return ranges;
}

export function calculateCoverage(year: DateRange, orderedPeriods: readonly DateRange[]) {
  const missingRanges: DateRange[] = [];
  const end = dayNumber(year.endDate);
  let cursor = dayNumber(year.startDate);
  for (const period of orderedPeriods) {
    const start = dayNumber(period.startDate);
    if (start > cursor) missingRanges.push({ startDate: isoDay(cursor), endDate: isoDay(start - 1) });
    cursor = Math.max(cursor, dayNumber(period.endDate) + 1);
  }
  if (cursor <= end) missingRanges.push({ startDate: isoDay(cursor), endDate: year.endDate });
  const totalDays = inclusiveDays(year);
  const uncoveredDays = missingRanges.reduce((sum, gap) => sum + inclusiveDays(gap), 0);
  const coveredDays = totalDays - uncoveredDays;
  return { totalDays, coveredDays, uncoveredDays, coveragePercentage: coveredDays / totalDays * 100, missingRanges };
}
