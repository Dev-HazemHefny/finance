/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountingService } from '../../src/main/core/accounting/accountingService';
import { closeDatabase, openDatabase } from '../../src/main/core/database/connection';
import { runMigrations } from '../../src/main/core/database/migrationRunner';
import { seedFoundation } from '../../src/main/bootstrap/seed';
import { clearSession, setSession } from '../../src/main/ipc/session';

jest.mock('electron', () => ({ app: { getPath: jest.fn() } }));

let directory: string;
let db: ReturnType<typeof openDatabase>;
let accounting: AccountingService;

function accountId(code: string): string {
  const id = db.prepare<[string], string>('SELECT id FROM accounts WHERE code = ?').pluck().get(code);
  if (!id) throw new Error(`Missing account ${code}`);
  return id;
}

function journal(
  entryDate: string,
  effectiveDate: string,
  fiscalYearId: string,
  periodId: string,
  lines: Array<{ accountCode: string; debit: number; credit: number }>,
) {
  return accounting.createJournalDraft({
    entryDate,
    accountingEffectiveDate: effectiveDate,
    fiscalYearId,
    fiscalPeriodId: periodId,
    entryType: 'general',
    lines: lines.map((line, index) => ({
      lineNumber: index + 1,
      accountId: accountId(line.accountCode),
      debitAmount: line.debit,
      creditAmount: line.credit,
    })),
  });
}

function balance(code: string): number {
  return db.prepare<[string], number>(`
    SELECT COALESCE(SUM(debit_amount - credit_amount), 0)
    FROM journal_entry_lines l
    JOIN journal_entries j ON j.id = l.journal_entry_id
    JOIN accounts a ON a.id = l.account_id
    WHERE j.status = 'posted' AND a.code = ?
  `).pluck().get(code) ?? 0;
}

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'accounting-engine-'));
  db = openDatabase(path.join(directory, 'accounting.sqlite'));
  runMigrations(db, path.resolve(__dirname, '../../migrations'));
  seedFoundation(db);
  const timestamp = '2026-01-01T00:00:00.000Z';
  db.prepare(`
    INSERT INTO users (id, username, password_hash, salt, status, created_at, updated_at)
    VALUES ('admin', 'admin', 'hash', 'salt', 'active', ?, ?)
  `).run(timestamp, timestamp);
  db.prepare(`
    INSERT INTO user_roles (user_id, role_id, created_at)
    SELECT 'admin', id, ? FROM roles WHERE name = 'Administrator'
  `).run(timestamp);
  setSession('admin');
  accounting = new AccountingService(db);
});

afterEach(() => {
  clearSession();
  closeDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
});

it('posts balanced journals and reverses one entry without changing financial history', () => {
  expect(accounting.initializeAccountTemplate()).toEqual({ created: 34 });
  expect(accounting.initializeAccountTemplate()).toEqual({ created: 0 });
  const fiscalYear = accounting.createFiscalYear({
    name: 'FY 2026',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
  });
  const periods = accounting.generateFiscalPeriods(fiscalYear.id);
  const period = periods[0];
  if (!period) throw new Error('Missing fiscal period');

  const unbalanced = journal('2026-01-01', '2026-01-01', fiscalYear.id, period.id, [
    { accountCode: '1110', debit: 10000000, credit: 0 },
    { accountCode: '3100', debit: 0, credit: 9000000 },
  ]);
  expect(() => accounting.postJournalEntry({ id: unbalanced.id })).toThrow(/not balanced/i);

  const completed = accounting.updateJournalDraft(unbalanced.id, {
    entryDate: '2026-01-01',
    accountingEffectiveDate: '2026-01-01',
    fiscalYearId: fiscalYear.id,
    fiscalPeriodId: period.id,
    entryType: 'general',
    lines: [
      { lineNumber: 1, accountId: accountId('1110'), debitAmount: 10000000, creditAmount: 0 },
      { lineNumber: 2, accountId: accountId('3100'), debitAmount: 0, creditAmount: 10000000 },
    ],
  });
  accounting.postJournalEntry({ id: completed.id, expectedVersion: completed.version });

  const entries = [
    journal('2026-01-02', '2026-01-02', fiscalYear.id, period.id, [
      { accountCode: '1110', debit: 1000000, credit: 0 },
      { accountCode: '4100', debit: 0, credit: 1000000 },
    ]),
    journal('2026-01-03', '2026-01-03', fiscalYear.id, period.id, [
      { accountCode: '5220', debit: 200000, credit: 0 },
      { accountCode: '1110', debit: 0, credit: 200000 },
    ]),
    journal('2026-01-04', '2026-01-04', fiscalYear.id, period.id, [
      { accountCode: '5230', debit: 100000, credit: 0 },
      { accountCode: '2120', debit: 0, credit: 100000 },
    ]),
  ];
  for (const entry of entries) accounting.postJournalEntry({ id: entry.id });

  expect(balance('1110')).toBe(10800000);
  expect(balance('2120')).toBe(-100000);
  expect(balance('3100')).toBe(-10000000);
  expect(balance('4100')).toBe(-1000000);
  expect(balance('5220')).toBe(200000);
  expect(balance('5230')).toBe(100000);

  const balances = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN net > 0 THEN net ELSE 0 END), 0) AS debit,
      COALESCE(SUM(CASE WHEN net < 0 THEN -net ELSE 0 END), 0) AS credit
    FROM (
      SELECT l.account_id, SUM(l.debit_amount - l.credit_amount) AS net
      FROM journal_entry_lines l
      JOIN journal_entries j ON j.id = l.journal_entry_id
      WHERE j.status = 'posted'
      GROUP BY l.account_id
    )
  `).get() as { debit: number; credit: number };
  expect(balances).toEqual({ debit: 11100000, credit: 11100000 });

  const rentEntry = entries[1];
  if (!rentEntry) throw new Error('Missing rent entry');
  const original = accounting.getJournalEntry(rentEntry.id);
  const originalSnapshot = db.prepare<[string], { entryNumber: string; totalDebit: number; totalCredit: number }>(`
    SELECT entry_number AS entryNumber, total_debit AS totalDebit, total_credit AS totalCredit
    FROM journal_entries WHERE id = ?
  `).get(original.id);
  if (!originalSnapshot) throw new Error('Missing original journal snapshot');
  const reversal = accounting.reverseJournalEntry({
    id: original.id,
    effectiveDate: '2026-01-05',
    reason: 'Correct rent payment posting',
  });
  expect(reversal.reversalOfId).toBe(original.id);
  expect(db.prepare<[string], { entryNumber: string; totalDebit: number; totalCredit: number }>(`
    SELECT entry_number AS entryNumber, total_debit AS totalDebit, total_credit AS totalCredit
    FROM journal_entries WHERE id = ?
  `).get(original.id)).toEqual(originalSnapshot);
  expect(db.prepare<[string], number>('SELECT COUNT(*) FROM journal_entries WHERE reversal_of_id = ?').pluck().get(original.id)).toBe(1);
  expect(() => accounting.reverseJournalEntry({
    id: original.id,
    effectiveDate: '2026-01-05',
    reason: 'Duplicate reversal attempt',
  })).toThrow(/already been reversed/i);

  expect(balance('1110')).toBe(11000000);
  expect(balance('5220')).toBe(0);
  expect(balance('5230')).toBe(100000);
  expect(accounting.integrityCheck()).toEqual([]);

  expect(() => db.prepare('UPDATE journal_entries SET description = ? WHERE id = ?').run('tampered', original.id))
    .toThrow(/immutable/i);
  expect(() => db.prepare('UPDATE journal_entry_lines SET debit_amount = debit_amount + 1 WHERE journal_entry_id = ?').run(original.id))
    .toThrow(/immutable/i);

  accounting.updatePeriodStatus({ id: period.id, reason: 'Month-end lock' }, 'locked');
  const lockedEntry = journal('2026-01-06', '2026-01-06', fiscalYear.id, period.id, [
    { accountCode: '1110', debit: 1, credit: 0 },
    { accountCode: '4100', debit: 0, credit: 1 },
  ]);
  expect(() => accounting.postJournalEntry({ id: lockedEntry.id })).toThrow(/locked|closed/i);
});

it('enforces approval segregation and idempotent posting', () => {
  accounting.initializeAccountTemplate();
  const fiscalYear = accounting.createFiscalYear({
    name: 'FY 2026',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
  });
  const period = accounting.generateFiscalPeriods(fiscalYear.id)[0];
  if (!period) throw new Error('Missing fiscal period');
  const timestamp = '2026-01-01T00:00:00.000Z';
  db.prepare(`
    INSERT INTO users (id, username, password_hash, salt, status, created_at, updated_at)
    VALUES ('manager', 'manager', 'hash', 'salt', 'active', ?, ?)
  `).run(timestamp, timestamp);
  db.prepare(`
    INSERT INTO user_roles (user_id, role_id, created_at)
    SELECT 'manager', id, ? FROM roles WHERE name = 'Financial Manager'
  `).run(timestamp);
  db.prepare(`
    INSERT INTO users (id, username, password_hash, salt, status, created_at, updated_at)
    VALUES ('poster', 'poster', 'hash', 'salt', 'active', ?, ?)
  `).run(timestamp, timestamp);
  db.prepare(`
    INSERT INTO user_roles (user_id, role_id, created_at)
    SELECT 'poster', id, ? FROM roles WHERE name = 'Financial Manager'
  `).run(timestamp);
  accounting.updateAccountingSetting('journal.approval_required', 'true');

  const draft = journal('2026-01-01', '2026-01-01', fiscalYear.id, period.id, [
    { accountCode: '1110', debit: 100, credit: 0 },
    { accountCode: '3100', debit: 0, credit: 100 },
  ]);
  expect(() => accounting.approveJournalEntry(draft.id)).toThrow(/cannot approve/i);

  setSession('manager');
  const approved = accounting.approveJournalEntry(draft.id);
  setSession('poster');
  const posted = accounting.postJournalEntry({
    id: draft.id,
    expectedVersion: approved.version,
    idempotencyKey: 'approval-post-1',
  });
  expect(accounting.postJournalEntry({
    id: draft.id,
    idempotencyKey: 'approval-post-1',
  })).toEqual(posted);
  const second = journal('2026-01-02', '2026-01-02', fiscalYear.id, period.id, [
    { accountCode: '1110', debit: 100, credit: 0 },
    { accountCode: '4100', debit: 0, credit: 100 },
  ]);
  expect(() => accounting.postJournalEntry({
    id: second.id,
    idempotencyKey: 'approval-post-1',
  })).toThrow(/conflicts/i);
});
