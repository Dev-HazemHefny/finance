import type { JournalEntry, JournalEntryDraftInput, JournalEntryLine } from '@shared/types';

export interface JournalRecord {
  id: string;
  entryNumber: string;
  entryDate: string;
  effectiveDate: string;
  fiscalYearId: string;
  fiscalPeriodId: string;
  entryType: JournalEntry['entryType'];
  referenceNumber: string | null;
  description: string | null;
  status: JournalEntry['status'];
  source: JournalEntry['source'];
  sourceReference: string | null;
  sourceDocumentKey: string | null;
  createdById: string;
  createdAt: string;
  approvedById: string | null;
  approvedAt: string | null;
  postedById: string | null;
  postedAt: string | null;
  reversalOfId: string | null;
  totalDebit: number;
  totalCredit: number;
  version: number;
  currency: JournalEntry['currency'];
  updatedAt: string;
}

export type NewJournal = Pick<JournalRecord,
  'id' | 'entryNumber' | 'entryDate' | 'effectiveDate' | 'fiscalYearId' | 'fiscalPeriodId'
  | 'referenceNumber' | 'description' | 'source' | 'sourceReference' | 'createdById'
  | 'createdAt' | 'reversalOfId' | 'totalDebit' | 'totalCredit' | 'currency'> & {
    entryType: `${JournalEntry['entryType']}`;
  };

export type DraftChanges = Pick<NewJournal,
  'id' | 'entryDate' | 'effectiveDate' | 'fiscalYearId' | 'fiscalPeriodId'
  | 'entryType' | 'referenceNumber' | 'description' | 'totalDebit' | 'totalCredit'> & { updatedAt: string };

export interface JournalReplay {
  operation: string;
  entityId: string;
  requestJson: string | null;
  responseJson: string;
}

export interface JournalRepository {
  get(id: string): JournalRecord;
  exists(id: string): boolean;
  lines(id: string): JournalEntryLine[];
  create(record: NewJournal): void;
  update(record: DraftChanges): void;
  delete(id: string): void;
  createLines(id: string, lines: JournalEntryDraftInput['lines']): void;
  replaceLines(id: string, lines: JournalEntryDraftInput['lines'], previous: JournalEntryLine[]): void;
  approve(id: string, actor: string, timestamp: string): void;
  returnForEditing(id: string, timestamp: string): void;
  markPosted(id: string, entryNumber: string, sourceKey: string | null, actor: string, timestamp: string): void;
  hasPostedSource(sourceKey: string, exceptId: string): boolean;
  hasReversal(id: string): boolean;
  findReplay(key: string): JournalReplay | undefined;
  saveReplay(key: string, record: JournalReplay, timestamp: string): void;
}
