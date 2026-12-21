import {
  assertApprovalActor, assertPostableJournal, assertPostingApproval, assertReversibleJournal,
  validateJournalLines, validateStoredJournal,
} from '../../src/main/core/accounting/domain/journalPolicy';
import { JournalEntryStatus, JournalEntryType, EntrySource } from '../../src/shared/enums';

const account = { isPosting: true, isActive: true, isControlAccount: false, hasChildren: false };
const allowIncomplete = { allowIncomplete: true, historical: false };
const lines = [
  { accountId: 'cash', lineNumber: 1, debitAmount: 1_000_000_000_000_000, creditAmount: 0 },
  { accountId: 'capital', lineNumber: 2, debitAmount: 0, creditAmount: 1_000_000_000_000_000 },
];

it('validates exact journal lines and current posting eligibility without a database', () => {
  expect(validateJournalLines(lines, () => account, allowIncomplete))
    .toEqual({ debit: 1_000_000_000_000_000n, credit: 1_000_000_000_000_000n });
  expect(validateJournalLines([], () => account, allowIncomplete)).toEqual({ debit: 0n, credit: 0n });
  expect(() => validateJournalLines(lines, () => ({ ...account, isActive: false }), allowIncomplete)).toThrow(/active/);
  expect(() => validateJournalLines(lines, () => ({ ...account, hasChildren: true }), allowIncomplete)).toThrow(/posting account/);
  expect(() => validateJournalLines(lines, () => ({ ...account, isControlAccount: true }), allowIncomplete)).toThrow(/subsidiary/);
  expect(() => validateJournalLines(lines, () => ({ ...account, isActive: false }), { ...allowIncomplete, historical: true })).not.toThrow();
  expect(() => validateJournalLines([lines[0], lines[0]], () => account, allowIncomplete)).toThrow(/duplicate/i);
  const unbalanced = [{ ...lines[0] }, { ...lines[1], creditAmount: 1 }];
  expect(validateStoredJournal({
    status: JournalEntryStatus.DRAFT, reversalOfId: null, totalDebit: 1_000_000_000_000_000, totalCredit: 1,
  }, unbalanced, () => account)).toMatchObject({ valid: false, difference: 999_999_999_999_999 });
});

it('protects journal versions, approval actors and reversal dates independently of persistence', () => {
  const draft = {
    status: JournalEntryStatus.DRAFT, reversalOfId: null, createdById: 'creator',
    approvedById: null, approvedAt: null, version: 5,
    source: EntrySource.MANUAL, entryType: JournalEntryType.GENERAL, entryDate: '2026-01-31',
  };
  expect(() => assertPostableJournal(draft, 5)).not.toThrow();
  expect(() => assertPostableJournal(draft, 4)).toThrow(/changed/i);
  expect(() => assertApprovalActor(draft, 'creator', true)).toThrow(/creator/);
  expect(() => assertApprovalActor({ ...draft, reversalOfId: 'original' }, 'creator', false)).toThrow(/creator/);
  expect(() => assertPostingApproval(draft, 'poster', true, true)).toThrow(/approval is required/i);
  const approved = { ...draft, status: JournalEntryStatus.APPROVED, approvedById: 'approver', approvedAt: '2026-01-31' };
  expect(() => assertPostingApproval(approved, 'approver', true, true)).toThrow(/approver/);
  expect(() => assertPostingApproval(approved, 'poster', true, true)).not.toThrow();
  const original = { status: JournalEntryStatus.POSTED, effectiveDate: '2026-01-31' };
  expect(() => assertReversibleJournal(original, '2026-01-30')).toThrow(/precede/);
  expect(() => assertReversibleJournal(original, '2026-02-01')).not.toThrow();
});
