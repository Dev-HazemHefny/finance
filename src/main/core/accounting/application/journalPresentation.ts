import type { JournalEntry, JournalEntryLine } from '@shared/types';
import type { JournalRecord, JournalRepository } from './journalRepository';

export function toJournalEntry(row: JournalRecord, lines?: JournalEntryLine[]): JournalEntry {
  return {
    id: row.id,
    entryNumber: row.entryNumber,
    entryDate: row.entryDate,
    accountingEffectiveDate: row.effectiveDate,
    fiscalYearId: row.fiscalYearId,
    fiscalPeriodId: row.fiscalPeriodId,
    entryType: row.entryType,
    ...(row.referenceNumber ? { referenceNumber: row.referenceNumber } : {}),
    ...(row.description ? { description: row.description } : {}),
    status: row.status,
    source: row.source,
    ...(row.sourceReference ? { sourceReference: row.sourceReference } : {}),
    createdById: row.createdById,
    createdAt: row.createdAt,
    ...(row.approvedById ? { approvedById: row.approvedById } : {}),
    ...(row.approvedAt ? { approvedAt: row.approvedAt } : {}),
    ...(row.postedById ? { postedById: row.postedById } : {}),
    ...(row.postedAt ? { postedAt: row.postedAt } : {}),
    ...(row.reversalOfId ? { reversalOfId: row.reversalOfId } : {}),
    totalDebit: row.totalDebit,
    totalCredit: row.totalCredit,
    version: row.version,
    currency: row.currency,
    updatedAt: row.updatedAt,
    ...(lines ? { lines } : {}),
  };
}

export function journalSnapshot(repository: JournalRepository, row: JournalRecord, lines = repository.lines(row.id)) {
  return { schemaVersion: 1, header: row, lines };
}
