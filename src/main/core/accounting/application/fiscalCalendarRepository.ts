import type { CalendarNameAndDates, DateRange, FiscalPeriod, FiscalYear } from '@shared/types';

export interface FiscalYearRow extends CalendarNameAndDates {
  id: string;
  status: FiscalYear['status'];
  createdById: string | null;
  closedById: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FiscalPeriodRow extends CalendarNameAndDates {
  id: string;
  fiscalYearId: string;
  sequence: number;
  status: FiscalPeriod['status'];
  lockedById: string | null;
  lockedAt: string | null;
  lockReason: string | null;
  closedById: string | null;
  closedAt: string | null;
  reopenedById: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PeriodWithHistory = FiscalPeriodRow & { hasJournals: number; hasPostedHistory: number };

export interface FiscalCalendarRepository {
  getYear(id: string): FiscalYearRow | undefined;
  listYears(): FiscalYearRow[];
  yearNameExists(name: string, exceptId: string): boolean;
  yearOverlaps(range: DateRange, exceptId: string): boolean;
  createYear(id: string, input: CalendarNameAndDates, actor: string, timestamp: string): void;
  yearHasJournals(id: string): boolean;
  yearHasPeriodsOutside(id: string, range: DateRange): boolean;
  updateYear(id: string, input: CalendarNameAndDates, timestamp: string): void;
  renameYear(id: string, name: string, timestamp: string): void;
  getPeriod(id: string): FiscalPeriodRow | undefined;
  listPeriods(yearId?: string): FiscalPeriodRow[];
  periodsWithHistory(yearId: string): PeriodWithHistory[];
  periodOverlaps(yearId: string, range: DateRange, exceptId: string): boolean;
  periodNames(yearId: string, exceptId: string): string[];
  createPeriod(id: string, yearId: string, input: CalendarNameAndDates, timestamp: string): void;
  periodHasJournals(id: string): boolean;
  periodHasPostedHistory(id: string): boolean;
  periodHasJournalsOutside(id: string, range: DateRange): boolean;
  updatePeriod(id: string, input: CalendarNameAndDates, timestamp: string): void;
  deletePeriod(id: string): void;
  yearHasPeriods(id: string): boolean;
  setPeriodStatus(id: string, target: `${FiscalPeriod['status']}`, actor: string, timestamp: string, reason?: string): void;
  findPeriodsByDate(date: string): FiscalPeriodRow[];
}
