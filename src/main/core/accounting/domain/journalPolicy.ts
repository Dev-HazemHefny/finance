import type { JournalEntry, JournalEntryDraftInput } from '@shared/types';
import { MAX_ACCOUNTING_LINE_AMOUNT } from '@shared/types/money';
import { AccountingError, ValidationError } from '../../errors/AppError';
import { isIsoDate } from '../calendarDates';

type DraftLine = JournalEntryDraftInput['lines'][number];
type JournalStatus = JournalEntry['status'];

export interface PostingAccount {
  isPosting: boolean;
  isActive: boolean;
  isControlAccount: boolean;
  hasChildren: boolean;
}

interface ApprovalFacts {
  status: JournalStatus;
  createdById: string;
  approvedById: string | null;
  approvedAt: string | null;
  reversalOfId: string | null;
}

export function assertIsoDate(value: string, label: string): void {
  if (!isIsoDate(value)) throw new ValidationError(`${label} must be a valid YYYY-MM-DD date.`);
}

export function assertManualEntryType(type: JournalEntryDraftInput['entryType']): void {
  if (type !== 'general' && type !== 'adjustment') {
    throw new AccountingError('This entry type requires a dedicated accounting workflow.');
  }
}

export function validateJournalLines(
  lines: readonly DraftLine[],
  resolveAccount: (id: string) => PostingAccount,
  options: { allowIncomplete: boolean; historical: boolean },
): { debit: bigint; credit: bigint } {
  if (!options.allowIncomplete && lines.length < 2) throw new ValidationError('A journal entry requires at least two lines.');
  const lineNumbers = new Set<number>();
  let debit = 0n;
  let credit = 0n;
  for (const line of lines) {
    if (lineNumbers.has(line.lineNumber)) throw new ValidationError(`Duplicate journal line number ${line.lineNumber}.`);
    lineNumbers.add(line.lineNumber);
    if (!Number.isInteger(line.lineNumber) || line.lineNumber < 1) {
      throw new ValidationError('Journal line numbers must be positive integers.');
    }
    if (!Number.isSafeInteger(line.debitAmount) || !Number.isSafeInteger(line.creditAmount)
      || !((line.debitAmount > 0 && line.creditAmount === 0) || (line.debitAmount === 0 && line.creditAmount > 0))) {
      throw new ValidationError('Each journal line must have exactly one positive debit or credit amount.');
    }
    if (line.debitAmount > MAX_ACCOUNTING_LINE_AMOUNT || line.creditAmount > MAX_ACCOUNTING_LINE_AMOUNT) {
      throw new ValidationError('Journal line amount exceeds the supported maximum.');
    }
    const account = resolveAccount(line.accountId);
    if (!account.isPosting || account.hasChildren || (!options.historical && !account.isActive)) {
      throw new AccountingError('Every journal line must use an active posting account.');
    }
    if (account.isControlAccount) {
      if (!options.historical) throw new AccountingError('Control accounts require a supported subsidiary ledger workflow.');
    } else if (line.customerId || line.supplierId) {
      throw new AccountingError('Customer or supplier references are only valid for control accounts.');
    }
    debit += BigInt(line.debitAmount);
    credit += BigInt(line.creditAmount);
    if (debit > BigInt(Number.MAX_SAFE_INTEGER) || credit > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new AccountingError('Journal total exceeds the supported safe integer range.');
    }
  }
  return { debit, credit };
}

export function validateStoredJournal(
  entry: Pick<JournalEntry, 'totalDebit' | 'totalCredit' | 'status'> & { reversalOfId: string | null },
  lines: readonly DraftLine[],
  resolveAccount: (id: string) => PostingAccount,
): { valid: boolean; errors: string[]; difference: number } {
  const errors: string[] = [];
  if (lines.length < 2) errors.push('A journal entry requires at least two lines.');
  try {
    const historical = entry.reversalOfId !== null || entry.status === 'posted' || entry.status === 'reversed';
    const totals = validateJournalLines(lines, resolveAccount, { historical, allowIncomplete: false });
    if (totals.debit !== totals.credit) errors.push('Total debit must equal total credit.');
    if (totals.debit <= 0n) errors.push('Journal totals must be greater than zero.');
    if (Number(totals.debit) !== entry.totalDebit) errors.push('Header debit total does not match journal lines.');
    if (Number(totals.credit) !== entry.totalCredit) errors.push('Header credit total does not match journal lines.');
    return { valid: errors.length === 0, errors, difference: Number(totals.debit - totals.credit) };
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'Journal entry validation failed.');
    return { valid: false, errors, difference: 0 };
  }
}

export function assertExpectedVersion(version: number, expectedVersion?: number): void {
  if (expectedVersion !== undefined && expectedVersion !== version) {
    throw new AccountingError('Journal entry changed since it was loaded.');
  }
}

export function assertPostableJournal(
  entry: Pick<JournalEntry, 'status' | 'version' | 'source' | 'entryType' | 'entryDate'> & { reversalOfId: string | null },
  expectedVersion?: number,
): void {
  if (entry.status !== 'draft' && entry.status !== 'approved') {
    throw new AccountingError('Only draft or approved entries can be posted.');
  }
  assertExpectedVersion(entry.version, expectedVersion);
  if (!entry.reversalOfId) {
    assertManualEntryType(entry.entryType);
    if (entry.source !== 'manual') throw new AccountingError('This entry requires a dedicated posting workflow.');
  }
  assertIsoDate(entry.entryDate, 'Entry date');
}

export function assertApprovalActor(entry: ApprovalFacts, actorId: string, segregated: boolean): void {
  if ((entry.reversalOfId || segregated) && entry.createdById === actorId) {
    throw new AccountingError('The journal creator cannot approve their own entry.');
  }
}

export function assertPostingApproval(
  entry: ApprovalFacts, actorId: string, approvalRequired: boolean, segregated: boolean,
): void {
  if (!approvalRequired) return;
  if (entry.status !== 'approved' || !entry.approvedById || !entry.approvedAt
    || ((segregated || entry.reversalOfId !== null) && entry.approvedById === entry.createdById)) {
    throw new AccountingError('Journal approval is required before posting.');
  }
  if (segregated && entry.approvedById === actorId) {
    throw new AccountingError('The approver cannot post their own journal entry.');
  }
}

export function assertReversibleJournal(entry: { status: JournalStatus; effectiveDate: string }, date: string): void {
  if (entry.status !== 'posted') throw new AccountingError('Only posted entries can be reversed.');
  if (date < entry.effectiveDate) {
    throw new AccountingError('Reversal effective date cannot precede the original effective date.');
  }
}
