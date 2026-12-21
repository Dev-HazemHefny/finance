import type Database from 'better-sqlite3';
import type { CalendarNameAndDates, DateRange, FiscalPeriod } from '@shared/types';
import type { FiscalCalendarRepository, FiscalPeriodRow, FiscalYearRow, PeriodWithHistory } from '../application/fiscalCalendarRepository';

const YEAR_COLUMNS = `id, name, start_date AS startDate, end_date AS endDate, status,
  created_by_id AS createdById, closed_by_id AS closedById, closed_at AS closedAt,
  created_at AS createdAt, updated_at AS updatedAt`;

const PERIOD_COLUMNS = `id, fiscal_year_id AS fiscalYearId, name, sequence,
  start_date AS startDate, end_date AS endDate, status, locked_by_id AS lockedById,
  locked_at AS lockedAt, lock_reason AS lockReason, closed_by_id AS closedById,
  closed_at AS closedAt, reopened_by_id AS reopenedById, reopened_at AS reopenedAt,
  reopen_reason AS reopenReason, created_at AS createdAt, updated_at AS updatedAt`;

export class SqliteFiscalCalendarRepository implements FiscalCalendarRepository {
  constructor(private readonly db: Database.Database) {}

  getYear(id: string): FiscalYearRow | undefined {
    return this.db.prepare<[string], FiscalYearRow>(`SELECT ${YEAR_COLUMNS} FROM fiscal_years WHERE id = ?`).get(id);
  }

  listYears(): FiscalYearRow[] {
    return this.db.prepare<[], FiscalYearRow>(`SELECT ${YEAR_COLUMNS} FROM fiscal_years ORDER BY start_date DESC, id`).all();
  }

  yearNameExists(name: string, exceptId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM fiscal_years WHERE name = ? AND id <> ?').get(name, exceptId));
  }

  yearOverlaps(range: DateRange, exceptId: string): boolean {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM fiscal_years WHERE start_date <= ? AND end_date >= ? AND id <> ? LIMIT 1
    `).get(range.endDate, range.startDate, exceptId));
  }

  createYear(id: string, input: CalendarNameAndDates, actor: string, timestamp: string): void {
    this.db.prepare(`
      INSERT INTO fiscal_years (id, name, start_date, end_date, created_by_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.name, input.startDate, input.endDate, actor, timestamp, timestamp);
  }

  yearHasJournals(id: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM journal_entries WHERE fiscal_year_id = ? LIMIT 1').get(id));
  }

  yearHasPeriodsOutside(id: string, range: DateRange): boolean {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM fiscal_periods WHERE fiscal_year_id = ? AND (start_date < ? OR end_date > ?) LIMIT 1
    `).get(id, range.startDate, range.endDate));
  }

  updateYear(id: string, input: CalendarNameAndDates, timestamp: string): void {
    this.db.prepare('UPDATE fiscal_years SET name = ?, start_date = ?, end_date = ?, updated_at = ? WHERE id = ?')
      .run(input.name, input.startDate, input.endDate, timestamp, id);
  }

  renameYear(id: string, name: string, timestamp: string): void {
    this.db.prepare('UPDATE fiscal_years SET name = ?, updated_at = ? WHERE id = ?').run(name, timestamp, id);
  }

  getPeriod(id: string): FiscalPeriodRow | undefined {
    return this.db.prepare<[string], FiscalPeriodRow>(`SELECT ${PERIOD_COLUMNS} FROM fiscal_periods WHERE id = ?`).get(id);
  }

  listPeriods(yearId?: string): FiscalPeriodRow[] {
    const order = 'ORDER BY start_date, end_date, id';
    return yearId === undefined
      ? this.db.prepare<[], FiscalPeriodRow>(`SELECT ${PERIOD_COLUMNS} FROM fiscal_periods ${order}`).all()
      : this.db.prepare<[string], FiscalPeriodRow>(
        `SELECT ${PERIOD_COLUMNS} FROM fiscal_periods WHERE fiscal_year_id = ? ${order}`,
      ).all(yearId);
  }

  periodsWithHistory(yearId: string): PeriodWithHistory[] {
    return this.db.prepare<[string], PeriodWithHistory>(`
      SELECT ${PERIOD_COLUMNS},
        EXISTS (SELECT 1 FROM journal_entries WHERE fiscal_period_id = p.id) AS hasJournals,
        EXISTS (SELECT 1 FROM journal_entries WHERE fiscal_period_id = p.id AND status IN ('posted', 'reversed')) AS hasPostedHistory
      FROM fiscal_periods p WHERE fiscal_year_id = ? ORDER BY start_date, end_date, id
    `).all(yearId);
  }

  periodOverlaps(yearId: string, range: DateRange, exceptId: string): boolean {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM fiscal_periods WHERE fiscal_year_id = ? AND id <> ?
        AND start_date <= ? AND end_date >= ? LIMIT 1
    `).get(yearId, exceptId, range.endDate, range.startDate));
  }

  periodNames(yearId: string, exceptId: string): string[] {
    return this.db.prepare<[string, string], string>(
      'SELECT name FROM fiscal_periods WHERE fiscal_year_id = ? AND id <> ?',
    ).pluck().all(yearId, exceptId);
  }

  createPeriod(id: string, yearId: string, input: CalendarNameAndDates, timestamp: string): void {
    this.db.prepare(`
      INSERT INTO fiscal_periods (id, fiscal_year_id, name, start_date, end_date, sequence, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sequence), 0) + 1 FROM fiscal_periods WHERE fiscal_year_id = ?), ?, ?)
    `).run(id, yearId, input.name, input.startDate, input.endDate, yearId, timestamp, timestamp);
  }

  periodHasJournals(id: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM journal_entries WHERE fiscal_period_id = ? LIMIT 1').get(id));
  }

  periodHasPostedHistory(id: string): boolean {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM journal_entries WHERE fiscal_period_id = ? AND status IN ('posted', 'reversed') LIMIT 1
    `).get(id));
  }

  periodHasJournalsOutside(id: string, range: DateRange): boolean {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM journal_entries WHERE fiscal_period_id = ? AND effective_date NOT BETWEEN ? AND ? LIMIT 1
    `).get(id, range.startDate, range.endDate));
  }

  updatePeriod(id: string, input: CalendarNameAndDates, timestamp: string): void {
    this.db.prepare('UPDATE fiscal_periods SET name = ?, start_date = ?, end_date = ?, updated_at = ? WHERE id = ?')
      .run(input.name, input.startDate, input.endDate, timestamp, id);
  }

  deletePeriod(id: string): void {
    this.db.prepare('DELETE FROM fiscal_periods WHERE id = ?').run(id);
  }

  yearHasPeriods(id: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM fiscal_periods WHERE fiscal_year_id = ? LIMIT 1').get(id));
  }

  setPeriodStatus(id: string, target: `${FiscalPeriod['status']}`, actor: string, timestamp: string, reason?: string): void {
    if (target === 'locked') {
      this.db.prepare(`
        UPDATE fiscal_periods SET status = 'locked', locked_by_id = ?, locked_at = ?, lock_reason = ?, updated_at = ? WHERE id = ?
      `).run(actor, timestamp, reason, timestamp, id);
    } else if (target === 'closed') {
      this.db.prepare(`
        UPDATE fiscal_periods SET status = 'closed', closed_by_id = ?, closed_at = ?, updated_at = ? WHERE id = ?
      `).run(actor, timestamp, timestamp, id);
    } else {
      this.db.prepare(`
        UPDATE fiscal_periods SET status = 'open', reopened_by_id = ?, reopened_at = ?, reopen_reason = ?, updated_at = ? WHERE id = ?
      `).run(actor, timestamp, reason, timestamp, id);
    }
  }

  findPeriodsByDate(date: string): FiscalPeriodRow[] {
    return this.db.prepare<[string], FiscalPeriodRow>(`
      SELECT ${PERIOD_COLUMNS} FROM fiscal_periods WHERE ? BETWEEN start_date AND end_date LIMIT 2
    `).all(date);
  }
}
