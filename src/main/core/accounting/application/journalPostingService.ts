import crypto from 'node:crypto';
import { EntrySource } from '@shared/enums';
import type { JournalEntry } from '@shared/types';
import { AccountingError, DuplicatePostingError, UnbalancedEntryError, ValidationError } from '../../errors/AppError';
import type { FiscalCalendarService } from '../fiscalCalendarService';
import { assertIsoDate, assertPostableJournal, assertPostingApproval, assertReversibleJournal,
  validateStoredJournal, type PostingAccount } from '../domain/journalPolicy';
import type { AccountingAudit, AccountingAuthorizer, AccountingTransactions } from './accountingPorts';
import type { AccountingSettingsService } from './accountingSettingsService';
import type { JournalNumberService } from './journalNumberService';
import type { JournalRecord, JournalRepository } from './journalRepository';
import { journalSnapshot, toJournalEntry } from './journalPresentation';

export interface JournalPostInput {
  id: string;
  expectedVersion?: number;
  idempotencyKey?: string;
}

export interface JournalReverseInput {
  id: string;
  effectiveDate: string;
  reason: string;
  idempotencyKey?: string;
}

const now = () => new Date().toISOString();

export class JournalPostingService {
  constructor(
    private readonly journalRepository: JournalRepository,
    private readonly calendar: Pick<FiscalCalendarService, 'resolveOpenPostingPeriod'>,
    private readonly settings: Pick<AccountingSettingsService, 'get'>,
    private readonly numbers: Pick<JournalNumberService, 'allocate'>,
    private readonly postingAccount: (id: string) => PostingAccount,
    private readonly transactions: AccountingTransactions,
    private readonly authorize: AccountingAuthorizer,
    private readonly audit: AccountingAudit,
  ) {}

  private replayJournalRequest(key: string | undefined, operation: string, entityId: string, request: string): JournalEntry | undefined {
    if (!key) return undefined;
    const existing = this.journalRepository.findReplay(key);
    if (!existing) return undefined;
    if (existing.operation !== operation || existing.entityId !== entityId
      || (existing.requestJson !== null && existing.requestJson !== request)) {
      throw new DuplicatePostingError('Idempotency key conflicts with another journal request.');
    }
    return JSON.parse(existing.responseJson) as JournalEntry;
  }

  private rememberJournalRequest(key: string | undefined, operation: string, entityId: string, request: string, result: JournalEntry): void {
    if (!key) return;
    this.journalRepository.saveReplay(key, { operation, entityId, requestJson: request, responseJson: JSON.stringify(result) }, now());
  }

  postJournalEntry(input: JournalPostInput): JournalEntry {
    return this.transactions.write(() => {
      const { user } = this.authorize('journal_entries.post');
      const request = '[]';
      const replay = this.replayJournalRequest(input.idempotencyKey, 'journal_post', input.id, request);
      if (replay) return replay;
      const current = this.journalRepository.get(input.id);
      const result = current.status === 'posted'
        ? toJournalEntry(current, this.journalRepository.lines(input.id))
        : this.postDraft(current, user.id, input.expectedVersion);
      this.rememberJournalRequest(input.idempotencyKey, 'journal_post', input.id, request, result);
      return result;
    });
  }

  private postDraft(current: JournalRecord, userId: string, expectedVersion?: number): JournalEntry {
    assertPostableJournal(current, expectedVersion);
    const approvalRequired = this.settings.get('journal.approval_required') === 'true';
    const segregated = this.settings.get('journal.segregation_of_duties') === 'true';
    assertPostingApproval(current, userId, approvalRequired, segregated);
    const validation = validateStoredJournal(current, this.journalRepository.lines(current.id), this.postingAccount);
    if (!validation.valid) {
      if (validation.difference !== 0) throw new UnbalancedEntryError(validation.difference);
      throw new AccountingError(validation.errors.join(' '));
    }
    const period = this.calendar.resolveOpenPostingPeriod(current.effectiveDate);
    if (period.id !== current.fiscalPeriodId || period.fiscalYearId !== current.fiscalYearId) {
      throw new AccountingError('Journal entry has an invalid fiscal period.');
    }
    const sourceKey = current.sourceDocumentKey ?? current.sourceReference;
    if (sourceKey && this.journalRepository.hasPostedSource(sourceKey, current.id)) {
      throw new DuplicatePostingError('Source document has already been posted.');
    }
    const entryNumber = this.numbers.allocate(current.fiscalYearId);
    const timestamp = now();
    this.journalRepository.markPosted(current.id, entryNumber, sourceKey, userId, timestamp);
    const after = journalSnapshot(this.journalRepository, this.journalRepository.get(current.id));
    this.audit(userId, 'journal_post', 'journal_entries', 'journal_entry', current.id, journalSnapshot(this.journalRepository, current, after.lines), after);
    return toJournalEntry(after.header, after.lines);
  }

  reverseJournalEntry(input: JournalReverseInput): JournalEntry {
    return this.transactions.write(() => {
      const { user } = this.authorize('journal_entries.reverse');
      const reason = input.reason.trim();
      if (!reason) throw new ValidationError('A reversal reason is required.');
      assertIsoDate(input.effectiveDate, 'Reversal effective date');
      const request = JSON.stringify([input.effectiveDate, reason]);
      const replay = this.replayJournalRequest(input.idempotencyKey, 'journal_reverse', input.id, request);
      if (replay) return replay;
      const original = this.journalRepository.get(input.id);
      assertReversibleJournal(original, input.effectiveDate);
      if (this.journalRepository.hasReversal(input.id)) {
        throw new DuplicatePostingError('This journal entry has already been reversed.');
      }
      const period = this.calendar.resolveOpenPostingPeriod(input.effectiveDate);
      const reversalId = crypto.randomUUID();
      const timestamp = now();
      this.journalRepository.create({
        id: reversalId, entryNumber: `DRAFT-${reversalId}`, entryDate: input.effectiveDate, effectiveDate: input.effectiveDate,
        fiscalYearId: period.fiscalYearId, fiscalPeriodId: period.id, entryType: 'reversal',
        referenceNumber: `REV-${original.entryNumber}`, description: `Reversal of ${original.entryNumber}: ${reason}`,
        source: EntrySource.SYSTEM, sourceReference: `reversal:${original.id}`, createdById: user.id, createdAt: timestamp,
        reversalOfId: original.id, totalDebit: original.totalCredit, totalCredit: original.totalDebit, currency: original.currency,
      });
      const originalLines = this.journalRepository.lines(input.id);
      const lines = originalLines.map((line) => ({
        ...line, debitAmount: line.creditAmount, creditAmount: line.debitAmount,
      }));
      this.journalRepository.createLines(reversalId, lines);
      const row = this.journalRepository.get(reversalId);
      const snapshot = journalSnapshot(this.journalRepository, row);
      this.audit(user.id, 'journal_reverse', 'journal_entries', 'journal_entry', reversalId, undefined, snapshot, 'success', reason);
      const originalSnapshot = journalSnapshot(this.journalRepository, original, originalLines);
      this.audit(user.id, 'journal_reversal_requested', 'journal_entries', 'journal_entry', original.id,
        originalSnapshot, { ...originalSnapshot, relatedJournalId: reversalId }, 'success', reason);
      const reversal = this.settings.get('journal.approval_required') === 'true'
        ? toJournalEntry(row, snapshot.lines)
        : this.postDraft(row, user.id);
      this.rememberJournalRequest(input.idempotencyKey, 'journal_reverse', input.id, request, reversal);
      return reversal;
    });
  }
}
