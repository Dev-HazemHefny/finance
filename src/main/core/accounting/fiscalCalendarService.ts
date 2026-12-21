import crypto from 'node:crypto';
import type {
  CalendarNameAndDates, FiscalCalendarPeriod, FiscalPeriod, FiscalYear, FiscalYearCoverage,
} from '@shared/types';
import type { AccountingAuthorizer, AccountingTransactions, AccountingAudit } from './application/accountingPorts';
import type { FiscalCalendarRepository, FiscalPeriodRow, FiscalYearRow } from './application/fiscalCalendarRepository';
import { AccountingError, AlreadyExistsError, NotFoundError, PeriodLockedError, ValidationError } from '../errors/AppError';
import { calculateCoverage, calendarName, fiscalPeriodNameKey, inclusiveDays, isIsoDate, monthlyRanges, validateRange } from './calendarDates';

export interface PeriodActionInput {
  id: string;
  reason?: string;
}

function toFiscalYear(row: FiscalYearRow): FiscalYear {
  return {
    id: row.id,
    name: row.name,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status,
    ...(row.createdById ? { createdById: row.createdById } : {}),
    ...(row.closedById ? { closedById: row.closedById } : {}),
    ...(row.closedAt ? { closedAt: row.closedAt } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toFiscalPeriod(row: FiscalPeriodRow): FiscalPeriod {
  return {
    id: row.id,
    fiscalYearId: row.fiscalYearId,
    name: row.name,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}


export class FiscalCalendarService {
  constructor(
    private readonly repository: FiscalCalendarRepository,
    private readonly audit: AccountingAudit,
    private readonly transactions: AccountingTransactions,
    private readonly authorize: AccountingAuthorizer,
  ) {}

  private yearRow(id: string): FiscalYearRow {
    const row = this.repository.getYear(id);
    if (!row) throw new NotFoundError('Fiscal year');
    return row;
  }

  private openYear(id: string): FiscalYearRow {
    const year = this.yearRow(id);
    if (year.status !== 'open') throw new AccountingError('The fiscal year is closed.');
    return year;
  }

  private periodRow(id: string): FiscalPeriodRow {
    const row = this.repository.getPeriod(id);
    if (!row) throw new NotFoundError('Accounting period');
    return row;
  }

  private openPeriod(id: string): { period: FiscalPeriodRow; year: FiscalYearRow } {
    const period = this.periodRow(id);
    const year = this.openYear(period.fiscalYearId);
    if (period.status !== 'open') throw new AccountingError('Only open accounting periods can be edited or deleted.');
    return { period, year };
  }

  listFiscalYears(): FiscalYear[] {
    this.authorize('fiscal_years.view');
    return this.repository.listYears().map(toFiscalYear);
  }

  getFiscalYear(id: string): FiscalYear {
    this.authorize('fiscal_years.view');
    return toFiscalYear(this.yearRow(id));
  }

  private validateYear(input: CalendarNameAndDates, id = ''): void {
    validateRange(input);
    if (this.repository.yearNameExists(input.name, id)) {
      throw new AlreadyExistsError('Fiscal year name');
    }
    if (this.repository.yearOverlaps(input, id)) throw new AccountingError('Fiscal years cannot overlap.');
  }

  createFiscalYear(input: CalendarNameAndDates): FiscalYear {
    return this.transactions.write(() => {
      const { user } = this.authorize('fiscal_years.create');
      const values = { ...input, name: calendarName(input.name) };
      this.validateYear(values);
      const id = crypto.randomUUID();
      const timestamp = new Date().toISOString();
      this.repository.createYear(id, values, user.id, timestamp);
      const year = toFiscalYear(this.yearRow(id));
      this.audit(user.id, 'fiscal_year_create', 'fiscal_years', 'fiscal_year', id, undefined, year);
      return year;
    });
  }

  updateFiscalYear(id: string, patch: Partial<CalendarNameAndDates>): FiscalYear {
    return this.transactions.write(() => {
      const { user } = this.authorize('fiscal_years.update');
      const current = this.openYear(id);
      const next = {
        name: patch.name === undefined ? current.name : calendarName(patch.name),
        startDate: patch.startDate ?? current.startDate,
        endDate: patch.endDate ?? current.endDate,
      };
      this.validateYear(next, id);
      const timestamp = new Date().toISOString();
      if (next.startDate !== current.startDate || next.endDate !== current.endDate) {
        if (this.repository.yearHasJournals(id)) {
          throw new AccountingError('Fiscal year boundaries cannot be changed after journal entries exist.');
        }
        if (this.repository.yearHasPeriodsOutside(id, next)) {
          throw new AccountingError('Fiscal year boundaries would invalidate existing periods.');
        }
        this.repository.updateYear(id, next, timestamp);
      } else {
        if (next.name === current.name) return toFiscalYear(current);
        this.repository.renameYear(id, next.name, timestamp);
      }
      const updated = toFiscalYear(this.yearRow(id));
      this.audit(user.id, 'fiscal_year_update', 'fiscal_years', 'fiscal_year', id, toFiscalYear(current), updated);
      return updated;
    });
  }

  listFiscalPeriods(fiscalYearId?: string): FiscalPeriod[] {
    this.authorize('periods.view');
    return this.repository.listPeriods(fiscalYearId).map(toFiscalPeriod);
  }

  private deletionBlock(period: FiscalPeriodRow, hasJournals: boolean): FiscalCalendarPeriod['deletionBlock'] {
    if (hasJournals) return 'journals';
    if (period.lockedAt || period.closedAt || period.reopenedAt) return 'lifecycle';
    return undefined;
  }

  getCoverage(fiscalYearId: string): FiscalYearCoverage {
    this.authorize('fiscal_years.view');
    this.authorize('periods.view');
    return this.transactions.read((): FiscalYearCoverage => {
      const { startDate, endDate } = this.yearRow(fiscalYearId);
      const periods = this.repository.periodsWithHistory(fiscalYearId).map((period): FiscalCalendarPeriod => ({
        ...toFiscalPeriod(period),
        sequence: period.sequence,
        durationDays: inclusiveDays(period),
        hasPostedHistory: Boolean(period.hasPostedHistory),
        deletionBlock: this.deletionBlock(period, Boolean(period.hasJournals)),
      }));
      validateRange({ startDate, endDate });
      for (const period of periods) validateRange(period);
      const coverage = calculateCoverage({ startDate, endDate }, periods);
      return { startDate, endDate, periods, ...coverage, status: coverage.uncoveredDays ? 'INCOMPLETE' : 'COMPLETE' };
    });
  }

  private validatePeriod(year: FiscalYearRow, input: CalendarNameAndDates, current?: FiscalPeriodRow): void {
    validateRange(input);
    if (input.startDate < year.startDate || input.endDate > year.endDate) {
      throw new AccountingError('Accounting period is outside its fiscal year.');
    }
    if (this.repository.periodOverlaps(year.id, input, current?.id ?? '')) {
      throw new AccountingError('Accounting periods cannot overlap.');
    }
    if (input.name !== current?.name) {
      const names = this.repository.periodNames(year.id, current?.id ?? '');
      if (names.some((name) => fiscalPeriodNameKey(name) === fiscalPeriodNameKey(input.name))) {
        throw new AlreadyExistsError('Accounting period name in this fiscal year');
      }
    }
  }

  private insertPeriod(yearId: string, input: CalendarNameAndDates): FiscalPeriodRow {
    const timestamp = new Date().toISOString();
    const id = crypto.randomUUID();
    this.repository.createPeriod(id, yearId, input, timestamp);
    return this.periodRow(id);
  }

  createPeriod(fiscalYearId: string, input: CalendarNameAndDates): FiscalPeriod {
    return this.transactions.write(() => {
      const { user } = this.authorize('periods.create');
      const year = this.openYear(fiscalYearId);
      const values = { ...input, name: calendarName(input.name) };
      this.validatePeriod(year, values);
      const period = this.insertPeriod(year.id, values);
      this.audit(user.id, 'period_create', 'periods', 'fiscal_period', period.id, undefined, period);
      return toFiscalPeriod(period);
    });
  }

  updatePeriod(id: string, patch: Partial<CalendarNameAndDates>): FiscalPeriod {
    return this.transactions.write(() => {
      const { user } = this.authorize('periods.update');
      const { period, year } = this.openPeriod(id);
      const values = {
        name: patch.name === undefined ? period.name : calendarName(patch.name),
        startDate: patch.startDate ?? period.startDate,
        endDate: patch.endDate ?? period.endDate,
      };
      this.validatePeriod(year, values, period);
      if (values.startDate !== period.startDate || values.endDate !== period.endDate) {
        if (this.repository.periodHasPostedHistory(id)) throw new AccountingError('Accounting period boundaries cannot be changed after financial history is posted.');
        if (this.repository.periodHasJournalsOutside(id, values)) {
          throw new AccountingError('Accounting period boundaries would invalidate existing journal entries.');
        }
      } else if (values.name === period.name) {
        return toFiscalPeriod(period);
      }
      this.repository.updatePeriod(id, values, new Date().toISOString());
      const updated = this.periodRow(id);
      this.audit(user.id, 'period_update', 'periods', 'fiscal_period', id, period, updated);
      return toFiscalPeriod(updated);
    });
  }

  deletePeriod(id: string): { ok: true } {
    return this.transactions.write(() => {
      const { user } = this.authorize('periods.delete');
      const { period } = this.openPeriod(id);
      const hasJournals = this.repository.periodHasJournals(id);
      const block = this.deletionBlock(period, hasJournals);
      if (block === 'journals') throw new AccountingError('Accounting period is referenced by journal entries.');
      if (block === 'lifecycle') throw new AccountingError('Accounting period has protected lifecycle history.');
      this.repository.deletePeriod(id);
      this.audit(user.id, 'period_delete', 'periods', 'fiscal_period', id, period, undefined);
      return { ok: true } as const;
    });
  }

  generateFiscalPeriods(fiscalYearId: string): FiscalPeriod[] {
    return this.transactions.write(() => {
      const { user } = this.authorize('periods.create');
      const year = this.openYear(fiscalYearId);
      validateRange(year);
      if (this.repository.yearHasPeriods(fiscalYearId)) {
        throw new AccountingError('Monthly generation requires a fiscal year with no existing periods.');
      }
      const periods = monthlyRanges(year).map((range) => this.insertPeriod(year.id, range));
      this.audit(user.id, 'period_generate', 'periods', 'fiscal_year', year.id, undefined, { count: periods.length, periods });
      return periods.map(toFiscalPeriod);
    });
  }

  updatePeriodStatus(input: PeriodActionInput, target: 'open' | 'locked' | 'closed'): FiscalPeriod {
    return this.transactions.write(() => {
      if (target !== 'open' && !input.reason?.trim()) throw new ValidationError('A reason is required for this period action.');
      if (target === 'open' && !input.reason?.trim()) throw new ValidationError('A reopening reason is required.');
      const row = this.periodRow(input.id);
      const permission = target === 'open'
        ? (row.status === 'closed' ? 'periods.reopen' : 'periods.unlock')
        : target === 'locked' ? 'periods.lock' : 'periods.close';
      const { user } = this.authorize(permission);
      if (row.status === target) return toFiscalPeriod(row);
      if (row.status === 'closed' && target !== 'open') throw new AccountingError('Closed periods can only be reopened.');
      const timestamp = new Date().toISOString();
      this.repository.setPeriodStatus(input.id, target, user.id, timestamp, input.reason);
      const updated = this.periodRow(input.id);
      this.audit(user.id, `period_${target}`, 'periods', 'fiscal_period', input.id, row, updated, 'success', input.reason);
      return toFiscalPeriod(updated);
    });
  }

  resolvePeriod(effectiveDate: string): FiscalPeriodRow {
    if (!isIsoDate(effectiveDate)) throw new ValidationError('Accounting effective date must be a valid YYYY-MM-DD date.');
    const [period, ambiguous] = this.repository.findPeriodsByDate(effectiveDate);
    if (!period) throw new AccountingError('No accounting period covers the effective date.');
    if (ambiguous) throw new AccountingError('More than one accounting period covers the effective date.');
    return period;
  }

  resolveOpenPostingPeriod(effectiveDate: string): FiscalPeriodRow {
    const period = this.resolvePeriod(effectiveDate);
    const year = this.repository.getYear(period.fiscalYearId)?.status;
    if (period.status !== 'open' || year !== 'open') throw new PeriodLockedError(period.name);
    return period;
  }
}
