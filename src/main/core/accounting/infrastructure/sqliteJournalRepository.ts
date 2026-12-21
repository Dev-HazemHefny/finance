import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { JournalEntryDraftInput, JournalEntryLine } from '@shared/types';
import { NotFoundError, ValidationError } from '../../errors/AppError';
import type { DraftChanges, JournalRecord, JournalReplay, JournalRepository, NewJournal } from '../application/journalRepository';

interface JournalLineRow {
  id: string;
  journalEntryId: string;
  lineNumber: number;
  accountId: string;
  accountCode: string | null;
  accountName: string | null;
  description: string | null;
  debitAmount: number;
  creditAmount: number;
  customerId: string | null;
  supplierId: string | null;
  reference: string | null;
  createdAt: string;
}

function toJournalLine(row: JournalLineRow): JournalEntryLine {
  return {
    id: row.id, journalEntryId: row.journalEntryId, lineNumber: row.lineNumber, accountId: row.accountId,
    ...(row.accountCode ? { accountCode: row.accountCode } : {}),
    ...(row.accountName ? { accountName: row.accountName } : {}),
    ...(row.description ? { description: row.description } : {}),
    debitAmount: row.debitAmount, creditAmount: row.creditAmount,
    ...(row.customerId ? { customerId: row.customerId } : {}),
    ...(row.supplierId ? { supplierId: row.supplierId } : {}),
    ...(row.reference ? { reference: row.reference } : {}),
    createdAt: row.createdAt,
  };
}

export class SqliteJournalRepository implements JournalRepository {
  constructor(private readonly db: Database.Database) {}

  get(id: string): JournalRecord {
    const row = this.db.prepare<[string], JournalRecord>(`
      SELECT id, entry_number AS entryNumber, entry_date AS entryDate,
             effective_date AS effectiveDate, fiscal_year_id AS fiscalYearId,
             fiscal_period_id AS fiscalPeriodId, entry_type AS entryType,
             reference_number AS referenceNumber, description, status, source,
             source_reference AS sourceReference, source_document_key AS sourceDocumentKey,
             created_by_id AS createdById, created_at AS createdAt,
             approved_by_id AS approvedById, approved_at AS approvedAt,
             posted_by_id AS postedById, posted_at AS postedAt,
             reversal_of_id AS reversalOfId, total_debit AS totalDebit,
             total_credit AS totalCredit, version, currency, updated_at AS updatedAt
      FROM journal_entries WHERE id = ?
    `).get(id);
    if (!row) throw new NotFoundError('Journal entry');
    return row;
  }

  exists(id: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM journal_entries WHERE id = ?').get(id));
  }

  lines(id: string): JournalEntryLine[] {
    return this.db.prepare<[string], JournalLineRow>(`
      SELECT l.id, l.journal_entry_id AS journalEntryId, l.line_number AS lineNumber,
             l.account_id AS accountId, a.code AS accountCode, a.name_en AS accountName,
             l.description, l.debit_amount AS debitAmount, l.credit_amount AS creditAmount,
             l.customer_id AS customerId, l.supplier_id AS supplierId, l.reference, l.created_at AS createdAt
      FROM journal_entry_lines l LEFT JOIN accounts a ON a.id = l.account_id
      WHERE l.journal_entry_id = ? ORDER BY l.line_number
    `).all(id).map(toJournalLine);
  }

  create(record: NewJournal): void {
    this.db.prepare(`
      INSERT INTO journal_entries (
        id, entry_number, entry_date, posting_date, effective_date, fiscal_year_id, fiscal_period_id,
        entry_type, reference_number, description, status, source, source_reference, created_by_id,
        created_at, reversal_of_id, total_debit, total_credit, version, currency, updated_at
      ) VALUES (
        @id, @entryNumber, @entryDate, @effectiveDate, @effectiveDate, @fiscalYearId, @fiscalPeriodId,
        @entryType, @referenceNumber, @description, 'draft', @source, @sourceReference, @createdById,
        @createdAt, @reversalOfId, @totalDebit, @totalCredit, 1, @currency, @createdAt
      )
    `).run(record);
  }

  update(record: DraftChanges): void {
    this.db.prepare(`
      UPDATE journal_entries SET entry_date = @entryDate, posting_date = @effectiveDate,
        effective_date = @effectiveDate, fiscal_year_id = @fiscalYearId, fiscal_period_id = @fiscalPeriodId,
        entry_type = @entryType, reference_number = @referenceNumber, description = @description, status = 'draft',
        source_reference = @referenceNumber, source_document_key = NULL, approved_by_id = NULL, approved_at = NULL,
        total_debit = @totalDebit, total_credit = @totalCredit, version = version + 1, updated_at = @updatedAt
      WHERE id = @id
    `).run(record);
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM journal_entries WHERE id = ?').run(id);
  }

  createLines(id: string, lines: JournalEntryDraftInput['lines']): void {
    this.writeLines(id, lines);
  }

  replaceLines(id: string, lines: JournalEntryDraftInput['lines'], previous: JournalEntryLine[]): void {
    this.db.prepare('DELETE FROM journal_entry_lines WHERE journal_entry_id = ?').run(id);
    this.writeLines(id, lines, previous);
  }

  private writeLines(id: string, lines: JournalEntryDraftInput['lines'], previous?: JournalEntryLine[]): void {
    const insert = this.db.prepare(`
      INSERT INTO journal_entry_lines (
        id, journal_entry_id, line_number, account_id, description,
        debit_amount, credit_amount, customer_id, supplier_id, reference, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const timestamp = new Date().toISOString();
    const available = new Map(previous?.map((line) => [line.id, line]));
    for (const line of lines) {
      const persisted = line.id ? available.get(line.id) : undefined;
      if (line.id && previous && !persisted) throw new ValidationError('Journal line ID is unknown or duplicated.');
      if (persisted) available.delete(persisted.id);
      insert.run(
        persisted?.id ?? crypto.randomUUID(), id, line.lineNumber, line.accountId,
        line.description ?? null, line.debitAmount, line.creditAmount,
        line.customerId ?? null, line.supplierId ?? null, line.reference ?? null, persisted?.createdAt ?? timestamp,
      );
    }
  }

  approve(id: string, actor: string, timestamp: string): void {
    this.db.prepare(`
      UPDATE journal_entries SET status = 'approved', approved_by_id = ?, approved_at = ?,
        version = version + 1, updated_at = ? WHERE id = ?
    `).run(actor, timestamp, timestamp, id);
  }

  returnForEditing(id: string, timestamp: string): void {
    this.db.prepare(`
      UPDATE journal_entries SET status = 'draft', approved_by_id = NULL, approved_at = NULL,
        version = version + 1, updated_at = ? WHERE id = ?
    `).run(timestamp, id);
  }

  markPosted(id: string, entryNumber: string, sourceKey: string | null, actor: string, timestamp: string): void {
    this.db.prepare(`
      UPDATE journal_entries SET entry_number = ?, status = 'posted', source_document_key = ?,
        posted_by_id = ?, posted_at = ?, version = version + 1, updated_at = ?
      WHERE id = ?
    `).run(entryNumber, sourceKey, actor, timestamp, timestamp, id);
  }

  hasPostedSource(sourceKey: string, exceptId: string): boolean {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM journal_entries WHERE source_document_key = ? AND id <> ?
    `).get(sourceKey, exceptId));
  }

  hasReversal(id: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM journal_entries WHERE reversal_of_id = ?').get(id));
  }

  findReplay(key: string): JournalReplay | undefined {
    return this.db.prepare<[string], JournalReplay>(`
      SELECT operation, entity_id AS entityId, request_json AS requestJson, response_json AS responseJson
      FROM accounting_idempotency WHERE request_key = ?
    `).get(key);
  }

  saveReplay(key: string, record: JournalReplay, timestamp: string): void {
    this.db.prepare(`
      INSERT INTO accounting_idempotency (request_key, operation, entity_id, request_json, response_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(key, record.operation, record.entityId, record.requestJson, record.responseJson, timestamp);
  }
}
