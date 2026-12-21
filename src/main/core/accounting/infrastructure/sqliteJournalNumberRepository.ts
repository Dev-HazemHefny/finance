import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { JournalNumberRepository } from '../application/journalNumberService';

export class SqliteJournalNumberRepository implements JournalNumberRepository {
  private readonly startDate;
  private readonly increment;
  private readonly existing;

  constructor(db: Database.Database) {
    this.startDate = db.prepare<[string], string>('SELECT start_date FROM fiscal_years WHERE id = ?').pluck();
    this.increment = db.prepare<[string, string, string, string, string], { last_number: bigint }>(`
      INSERT INTO journal_entry_sequences (id, prefix, fiscal_year_id, last_number, created_at, updated_at)
      VALUES (?, ?, ?, 1, ?, ?)
      ON CONFLICT(prefix, fiscal_year_id) DO UPDATE SET
        last_number = last_number + 1, updated_at = excluded.updated_at
      WHERE last_number < 9223372036854775807
      RETURNING last_number
    `).safeIntegers();
    this.existing = db.prepare('SELECT 1 FROM journal_entries WHERE entry_number = ?');
  }

  yearStartDate(id: string): string | undefined {
    return this.startDate.get(id);
  }

  nextSequence(prefix: string, yearId: string, timestamp: string): bigint | undefined {
    return this.increment.get(crypto.randomUUID(), prefix, yearId, timestamp, timestamp)?.last_number;
  }

  inUse(number: string): boolean {
    return Boolean(this.existing.get(number));
  }
}
