/** @jest-environment node */
import fs from 'node:fs';
import Database from 'better-sqlite3';
import os from 'node:os';
import path from 'node:path';
import { AccountingService } from '../../src/main/core/accounting/accountingService';
import { closeDatabase, openDatabase } from '../../src/main/core/database/connection';
import { runMigrations } from '../../src/main/core/database/migrationRunner';
import { seedFoundation } from '../../src/main/bootstrap/seed';
import { clearSession, requireSession, setSession } from '../../src/main/ipc/session';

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

function auditYear() {
  accounting.initializeAccountTemplate();
  const year = accounting.createFiscalYear({ name: 'April to March', startDate: '2023-04-15', endDate: '2024-03-12' });
  const periods = accounting.generateFiscalPeriods(year.id);
  const january = periods.find((period) => period.startDate === '2024-01-01');
  const february = periods.find((period) => period.startDate === '2024-02-01');
  if (!january || !february) throw new Error('Expected January and February');
  return { year, january, february, periods };
}

it('independently reconciles scenarios A through G from persisted ledger rows', () => {
  const { year, january, february, periods } = auditYear();
  expect(periods[0]?.startDate).toBe('2023-04-15');
  expect(periods[periods.length - 1]?.endDate).toBe('2024-03-12');
  expect(february.endDate).toBe('2024-02-29');
  const create = (lines: [string, number, number][], post = true) => {
    const draft = journal('2023-12-31', '2024-01-31', year.id, january.id,
      lines.map(([accountCode, debit, credit]) => ({ accountCode, debit, credit })));
    return post ? accounting.postJournalEntry({ id: draft.id }) : draft;
  };
  const read = db.prepare<[string], { code: string; debit: bigint; credit: bigint }>(`
    SELECT a.code, l.debit_amount AS debit, l.credit_amount AS credit
    FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id
    JOIN accounts a ON a.id = l.account_id
    WHERE j.status = 'posted' AND j.effective_date <= ?
  `).safeIntegers();
  function ledger(through = '2024-02-29') {
    const byCode = new Map<string, bigint>();
    let debits = 0n;
    let credits = 0n;
    for (const row of read.iterate(through)) {
      byCode.set(row.code, (byCode.get(row.code) ?? 0n) + row.debit - row.credit);
      debits += row.debit;
      credits += row.credit;
    }
    const balances = [...byCode.values()];
    return {
      get: (code: string) => byCode.get(code) ?? 0n,
      debits, credits,
      debitBalances: balances.filter((n) => n > 0n).reduce((a, b) => a + b, 0n),
      creditBalances: -balances.filter((n) => n < 0n).reduce((a, b) => a + b, 0n),
    };
  }

  create([['1110', 10_000_000, 0], ['3100', 0, 10_000_000]]);
  create([['1110', 1_000_000, 0], ['4200', 0, 1_000_000]]);
  const rent = create([['5220', 200_000, 0], ['1110', 0, 200_000]]);
  create([['5230', 100_000, 0], ['2120', 0, 100_000]]);
  const before = ledger();
  expect([before.get('1110'), before.get('2120'), before.get('3100'), before.get('4200'), before.get('5220'), before.get('5230')])
    .toEqual([10_800_000n, -100_000n, -10_000_000n, -1_000_000n, 200_000n, 100_000n]);
  const profit = -before.get('4200') - before.get('5220') - before.get('5230');
  expect(profit).toBe(700_000n);
  expect(-before.get('3100') + profit).toBe(10_700_000n);
  expect(before.get('1110')).toBe(-before.get('2120') - before.get('3100') + profit);
  expect([before.debits, before.credits, before.debitBalances, before.creditBalances])
    .toEqual([11_300_000n, 11_300_000n, 11_100_000n, 11_100_000n]);

  const reversal = accounting.reverseJournalEntry({ id: rent.id, effectiveDate: '2024-02-29', reason: 'Rent refunded' });
  expect(accounting.getJournalEntry(rent.id)).toEqual(rent);
  expect(reversal).toMatchObject({ status: 'posted', reversalOfId: rent.id, fiscalPeriodId: february.id });
  expect(ledger('2024-02-28').get('1110')).toBe(10_800_000n);
  const after = ledger();
  expect([after.get('1110'), after.get('2120'), after.get('4200'), after.get('5220'), after.get('5230')])
    .toEqual([11_000_000n, -100_000n, -1_000_000n, 0n, 100_000n]);
  expect(-after.get('4200') - after.get('5230')).toBe(900_000n);
  expect(-after.get('3100') - after.get('4200') - after.get('5230')).toBe(10_900_000n);
  expect([after.debits, after.credits, after.debitBalances, after.creditBalances])
    .toEqual([11_500_000n, 11_500_000n, 11_100_000n, 11_100_000n]);

  const unbalanced = create([['1110', 50, 0], ['4200', 0, 23]], false);
  const balanced = create([['1110', 50, 0], ['4200', 0, 50]], false);
  expect(ledger().get('1110')).toBe(11_000_000n);
  expect(ledger().debits).toBe(11_500_000n);
  create([['1210', 1_500_000, 0], ['1110', 0, 500_000], ['2120', 0, 1_000_000]]);
  create([['5250', 150_000, 0], ['1220', 0, 150_000]]);
  const equipment = ledger();
  expect([equipment.get('1110'), equipment.get('2120'), equipment.get('1210'), equipment.get('1220')])
    .toEqual([10_500_000n, -1_100_000n, 1_500_000n, -150_000n]);
  expect(equipment.get('1210') + equipment.get('1220')).toBe(1_350_000n);
  expect(accounting.getAccount(accountId('1220'))).toMatchObject({ accountType: 'assets', normalBalance: 'credit' });

  accounting.updatePeriodStatus({ id: january.id, reason: 'January locked' }, 'locked');
  expect(() => accounting.postJournalEntry({ id: balanced.id })).toThrow(/locked|closed/i);
  accounting.updatePeriodStatus({ id: february.id, reason: 'February closed' }, 'closed');
  expect(() => accounting.reverseJournalEntry({ id: reversal.id, effectiveDate: '2024-02-29', reason: 'Closed month' }))
    .toThrow(/locked|closed/i);
  expect(accounting.getJournalEntry(unbalanced.id).status).toBe('draft');
  expect(ledger().debits).toBe(equipment.debits);
  expect(accounting.integrityCheck()).toEqual([]);
  expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('rolls back posting and reversal at database failure boundaries (H)', () => {
  const { year, january, february } = auditYear();
  const draft = journal('2024-01-31', '2024-01-31', year.id, january.id, [
    { accountCode: '1110', debit: 321, credit: 0 },
    { accountCode: '4200', debit: 0, credit: 321 },
  ]);
  const snapshot = () => ['journal_entries', 'journal_entry_lines', 'journal_entry_sequences', 'audit_logs', 'accounting_idempotency']
    .map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all());
  const before = snapshot();
  const faults = [
    'BEFORE INSERT ON journal_entry_sequences',
    "BEFORE UPDATE ON journal_entries WHEN NEW.status = 'posted'",
    "AFTER UPDATE ON journal_entries WHEN NEW.status = 'posted'",
    "BEFORE INSERT ON audit_logs WHEN NEW.action = 'journal_post'",
    'BEFORE INSERT ON accounting_idempotency',
  ];
  for (const fault of faults) {
    db.exec(`CREATE TEMP TRIGGER audit_failure ${fault} BEGIN SELECT RAISE(ABORT, 'audit rollback fixture'); END`);
    expect(() => accounting.postJournalEntry({ id: draft.id, idempotencyKey: 'rollback-post' })).toThrow('audit rollback fixture');
    expect(snapshot()).toEqual(before);
    db.exec('DROP TRIGGER audit_failure');
  }
  const posted = accounting.postJournalEntry({ id: draft.id, idempotencyKey: 'rollback-post' });
  const beforeReversal = snapshot();
  db.exec("CREATE TEMP TRIGGER audit_failure BEFORE INSERT ON audit_logs WHEN NEW.action = 'journal_reverse' BEGIN SELECT RAISE(ABORT, 'audit rollback fixture'); END");
  const input = { id: posted.id, effectiveDate: february.endDate, reason: 'Rollback test', idempotencyKey: 'rollback-reverse' };
  expect(() => accounting.reverseJournalEntry(input)).toThrow('audit rollback fixture');
  expect(snapshot()).toEqual(beforeReversal);
  db.exec('DROP TRIGGER audit_failure');
  const result = accounting.reverseJournalEntry(input);
  expect(accounting.reverseJournalEntry(input)).toEqual(result);
  expect(() => accounting.reverseJournalEntry({ ...input, reason: 'Different parameters' })).toThrow(/conflicts/i);
});

it('keeps approval-required reversals pending and preserves historical inactive accounts (J)', () => {
  const { year, january, february } = auditYear();
  const draft = journal('2024-01-31', '2024-01-31', year.id, january.id, [
    { accountCode: '1110', debit: 10050, credit: 0 },
    { accountCode: '4200', debit: 0, credit: 10050 },
  ]);
  const posted = accounting.postJournalEntry({ id: draft.id });
  accounting.setAccountActive(accountId('1110'), false);
  accounting.updateAccountingSetting('journal.approval_required', 'true');
  const reversal = accounting.reverseJournalEntry({ id: posted.id, effectiveDate: february.endDate, reason: 'Historical correction' });
  expect(reversal.status).toBe('draft');
  expect(reversal.postedAt).toBeUndefined();
  expect(reversal.approvedById).toBeUndefined();
  expect(() => accounting.approveJournalEntry(reversal.id)).toThrow(/cannot approve/i);
  expect(() => accounting.postJournalEntry({ id: reversal.id })).toThrow(/approval.*required/i);
  const user = db.prepare(`
    INSERT INTO users (id, username, password_hash, salt, created_at, updated_at)
    VALUES (?, ?, 'fixture', 'fixture', '2024-01-01', '2024-01-01')
  `);
  const assign = db.prepare('INSERT INTO user_roles (user_id, role_id, created_at) SELECT ?, id, ? FROM roles WHERE name = ?');
  for (const [id, role] of [['auditor', 'Auditor'], ['approver', 'Financial Manager']]) {
    user.run(id, id);
    assign.run(id, '2024-01-01', role);
  }
  setSession('auditor');
  expect(() => accounting.approveJournalEntry(reversal.id)).toThrow(/permission/i);
  setSession('approver');
  const approved = accounting.approveJournalEntry(reversal.id);
  expect(() => accounting.postJournalEntry({ id: reversal.id })).toThrow(/approver cannot post/i);
  setSession('admin');
  const corrected = accounting.postJournalEntry({ id: reversal.id, expectedVersion: approved.version });
  expect(corrected.lines?.map((line) => [line.accountId, line.debitAmount, line.creditAmount]))
    .toEqual(posted.lines?.map((line) => [line.accountId, line.creditAmount, line.debitAmount]));
  expect(accounting.integrityCheck()).toEqual([]);
});

it('keeps exact aggregate movements beyond the JavaScript safe integer range (I)', () => {
  const { year, january } = auditYear();
  const debit = 999_999_999_999_999;
  const credit = 999_999_999_999_999;
  for (let index = 0; index < 120; index += 1) {
    const draft = journal('2024-01-31', '2024-01-31', year.id, january.id, [
      { accountCode: '1110', debit, credit: 0 },
      { accountCode: '4200', debit: 0, credit },
    ]);
    accounting.postJournalEntry({ id: draft.id });
  }
  const aggregate = db.prepare('SELECT SUM(debit_amount) AS debit, SUM(credit_amount) AS credit FROM journal_entry_lines')
    .safeIntegers().get();
  expect(aggregate).toEqual({ debit: 119_999_999_999_999_880n, credit: 119_999_999_999_999_880n });
  expect(accounting.integrityCheck()).toEqual([]);
});

const benchmark = process.env.ACCOUNTING_AUDIT_BENCHMARK === '1' ? it : it.skip;

benchmark('measures a representative 1,000-account, 10,000-entry and 100,000-line workload', () => {
  const { year, january, february } = auditYear();
  const accountCount = db.prepare('SELECT COUNT(*) FROM accounts').pluck().get() as number;
  const start = performance.now();
  const insertAccount = db.prepare(`
    INSERT INTO accounts (id, code, name_ar, name_en, account_type, subtype, normal_balance,
      is_posting, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'assets', 'cash', 'debit', 1, 1, '2024-01-01', '2024-01-01')
  `);
  db.transaction(() => {
    for (let index = accountCount; index < 1000; index += 1) {
      const code = `TEST-${index}`;
      insertAccount.run(code, code, code, code);
    }
  }).immediate();
  const cash = accountId('1110');
  const capital = accountId('3100');
  const lines = Array.from({ length: 10 }, (_, index) => ({
    lineNumber: index + 1, accountId: index < 5 ? cash : capital,
    debitAmount: index < 5 ? 10050 : 0, creditAmount: index >= 5 ? 10050 : 0,
  }));
  const input = {
    entryDate: '2024-01-31', accountingEffectiveDate: '2024-01-31',
    fiscalYearId: year.id, fiscalPeriodId: january.id, entryType: 'general' as const, lines,
  };
  const posting: number[] = [];
  let original = '';
  for (let index = 0; index < 10_000; index += 1) {
    const draft = accounting.createJournalDraft({ ...input, description: `benchmark fixture ${index}` });
    const begin = performance.now();
    original = accounting.postJournalEntry({ id: draft.id }).id;
    posting.push(performance.now() - begin);
  }
  const generateMs = performance.now() - start;
  expect(db.prepare('SELECT COUNT(*) FROM accounts').pluck().get()).toBe(1000);
  expect(db.prepare('SELECT COUNT(*) FROM journal_entries').pluck().get()).toBe(10000);
  expect(db.prepare('SELECT COUNT(*) FROM journal_entry_lines').pluck().get()).toBe(100000);
  expect(db.prepare('SELECT SUM(debit_amount) AS debit, SUM(credit_amount) AS credit FROM journal_entry_lines').safeIntegers().get())
    .toEqual({ debit: 502_500_000n, credit: 502_500_000n });

  function median(samples: number[]): number {
    const ordered = samples.sort((a, b) => a - b);
    return Number(ordered[Math.floor(ordered.length / 2)]?.toFixed(2));
  }
  function measure(operation: () => unknown) {
    return median(Array.from({ length: 5 }, () => {
      const begin = performance.now();
      operation();
      return performance.now() - begin;
    }));
  }
  const result = {
    os: os.release(), cpu: os.cpus()[0]?.model, arch: os.arch(), cpus: os.cpus().length, node: process.version,
    sqlite: db.prepare('SELECT sqlite_version()').pluck().get(), generateMs: Math.round(generateMs),
    accountTreeMs: measure(() => accounting.accountTree()),
    listMs: measure(() => accounting.listJournalEntries({ page: 1, pageSize: 20 })),
    searchMs: measure(() => accounting.listJournalEntries({ search: 'fixture 9999', pageSize: 20 })),
    filterMs: measure(() => accounting.listJournalEntries({ status: 'posted', fromDate: '2024-01-01', toDate: '2024-01-31', pageSize: 20 })),
    page200Ms: measure(() => accounting.listJournalEntries({ page: 200, pageSize: 20 })),
    postMs: median(posting),
    integrityMs: measure(() => expect(accounting.integrityCheck()).toEqual([])),
    workingSetMiB: Math.round(process.memoryUsage.rss() / 1024 / 1024),
    listPlan: db.prepare('EXPLAIN QUERY PLAN SELECT id FROM journal_entries WHERE status = ? ORDER BY entry_date DESC, created_at DESC LIMIT 20 OFFSET 3980').all('posted'),
    searchPlan: db.prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM journal_entries WHERE description LIKE '%fixture 9999%'").all(),
  };
  const reverseStart = performance.now();
  accounting.reverseJournalEntry({ id: original, effectiveDate: february.endDate, reason: 'Benchmark correction' });
  console.info('PHASE_2_BENCHMARK', JSON.stringify({ ...result, reversalMs: Number((performance.now() - reverseStart).toFixed(2)) }));
}, 900_000);

it('preserves saved versions, numbers and live role customization', () => {
  const { year, january } = auditYear();
  const draft = journal('2024-01-31', '2024-01-31', year.id, january.id, [
    { accountCode: '1110', debit: 100, credit: 0 }, { accountCode: '4200', debit: 0, credit: 100 },
  ]);
  const payload = {
    entryDate: draft.entryDate, accountingEffectiveDate: draft.accountingEffectiveDate,
    fiscalYearId: year.id, fiscalPeriodId: january.id, entryType: 'general' as const, lines: [],
  };
  accounting.updateJournalDraft(draft.id, payload, draft.version);
  expect(() => accounting.updateJournalDraft(draft.id, payload, draft.version)).toThrow(/changed/i);

  expect(() => accounting.updateAccountingSetting('journal.number_format', 'JV-{sequence:6')).toThrow(/format/i);
  accounting.updateAccountingSetting('journal.number_format', 'Number-{sequence}');
  const post = () => accounting.postJournalEntry({ id: journal('2024-01-31', '2024-01-31', year.id, january.id, [
    { accountCode: '1110', debit: 100, credit: 0 }, { accountCode: '4200', debit: 0, credit: 100 },
  ]).id });
  expect(post().entryNumber).toBe('Number-1');
  accounting.updateAccountingSetting('journal.number_format', 'Number-{sequence:6}');
  expect(post().entryNumber).toBe('Number-000002');
  accounting.updateAccountingSetting('journal.number_format', '{sequence}');
  expect(post().entryNumber).toBe('1');
  const secondYear = accounting.createFiscalYear({ name: 'Second year', startDate: '2024-03-13', endDate: '2024-12-31' });
  const secondPeriod = accounting.generateFiscalPeriods(secondYear.id)[0];
  if (!secondPeriod) throw new Error('Expected a period in the second year');
  const nextYearDraft = journal('2024-03-13', '2024-03-13', secondYear.id, secondPeriod.id, [
    { accountCode: '1110', debit: 500, credit: 0 }, { accountCode: '4200', debit: 0, credit: 500 },
  ]);
  expect(accounting.postJournalEntry({ id: nextYearDraft.id }).entryNumber).toBe('2');
  expect(accounting.listJournalEntries({ status: 'posted' }).total).toBe(4);
  const sourcePayload = {
    ...payload, referenceNumber: 'Document 400',
    lines: [
      { lineNumber: 1, accountId: accountId('1110'), debitAmount: 100, creditAmount: 0 },
      { lineNumber: 2, accountId: accountId('4200'), debitAmount: 0, creditAmount: 100 },
    ],
  };
  const sourcePosted = accounting.createJournalDraft(sourcePayload);
  const duplicate = accounting.createJournalDraft(sourcePayload);
  accounting.postJournalEntry({ id: sourcePosted.id });
  expect(() => accounting.postJournalEntry({ id: duplicate.id })).toThrow(/already been posted/i);
  expect(accounting.getJournalEntry(duplicate.id).status).toBe('draft');
  db.prepare("UPDATE fiscal_years SET status = 'closed' WHERE id = ?").run(year.id);
  expect(() => accounting.postJournalEntry({ id: accounting.createJournalDraft({
    ...sourcePayload, referenceNumber: 'Document 401',
  }).id })).toThrow(/locked|closed/i);
  expect(accounting.listJournalEntries({ status: 'posted' }).total).toBe(5);
  expect(() => accounting.createJournalDraft({ ...payload, entryType: 'closing' })).toThrow(/dedicated/i);
  expect(() => journal('2024-01-31', '2024-01-31', year.id, january.id, [
    { accountCode: '1130', debit: 500, credit: 0 }, { accountCode: '4200', debit: 0, credit: 500 },
  ])).toThrow(/subsidiary ledger workflow/i);

  const permission = db.prepare("SELECT id FROM permissions WHERE code = 'journal_entries.post'").pluck().get();
  const role = db.prepare("SELECT id FROM roles WHERE name = 'Administrator'").pluck().get();
  db.prepare('DELETE FROM role_permissions WHERE role_id = ? AND permission_id = ?').run(role, permission);
  seedFoundation(db);
  expect(() => accounting.postJournalEntry({ id: draft.id })).toThrow(/permission/i);
});

it('recovers cleanly from an independent SQLite writer holding the posting lock', () => {
  const { year, january } = auditYear();
  const draft = journal('2024-01-31', '2024-01-31', year.id, january.id, [
    { accountCode: '1110', debit: 100, credit: 0 }, { accountCode: '4200', debit: 0, credit: 100 },
  ]);
  db.pragma('busy_timeout = 20');
  const other = new Database(db.name);
  try {
    other.exec('BEGIN IMMEDIATE');
    expect(() => accounting.postJournalEntry({ id: draft.id, idempotencyKey: 'contended' })).toThrow(/locked/i);
    expect(accounting.getJournalEntry(draft.id).status).toBe('draft');
    other.exec('ROLLBACK');
    expect(accounting.postJournalEntry({ id: draft.id, idempotencyKey: 'contended' }).status).toBe('posted');
    expect(db.prepare("SELECT COUNT(*) FROM audit_logs WHERE action = 'journal_post'").pluck().get()).toBe(1);
  } finally {
    other.close();
  }
});

it('checks the effective Phase 2 permission matrix for all five default roles', () => {
  const capabilities = [
    'accounts.view', 'accounts.create', 'accounts.update', 'accounts.delete', 'accounts.deactivate', 'accounts.reactivate',
    'fiscal_years.view', 'fiscal_years.create', 'fiscal_years.update',
    'periods.view', 'periods.create', 'periods.update', 'periods.lock', 'periods.unlock', 'periods.close', 'periods.reopen',
    'journal_entries.view', 'journal_entries.create', 'journal_entries.update', 'journal_entries.delete',
    'journal_entries.approve', 'journal_entries.return_for_editing', 'journal_entries.post', 'journal_entries.reverse',
    'accounting.integrity.view', 'accounting.settings.manage', 'audit_logs.view',
  ];
  const view = ['accounts.view', 'fiscal_years.view', 'periods.view', 'journal_entries.view'];
  const expected: Record<string, string[]> = {
    Administrator: capabilities,
    Accountant: [...view, 'accounts.create', 'accounts.update', 'accounts.deactivate',
      'journal_entries.create', 'journal_entries.update', 'journal_entries.delete'],
    'Financial Manager': capabilities,
    Auditor: [...view, 'accounting.integrity.view', 'audit_logs.view'],
    'Read-Only User': view,
  };
  const users = db.prepare(`
    INSERT INTO users (id, username, password_hash, salt, created_at, updated_at)
    VALUES (?, ?, 'fixture', 'fixture', '2024-01-01', '2024-01-01')
  `);
  const assign = db.prepare("INSERT INTO user_roles (user_id, role_id, created_at) SELECT ?, id, '2024-01-01' FROM roles WHERE name = ?");
  for (const [name, permissions] of Object.entries(expected)) {
    users.run(name, name);
    assign.run(name, name);
    setSession(name);
    const live = requireSession().permissions;
    expect(live.filter((permission) => capabilities.includes(permission)).sort()).toEqual([...permissions].sort());
  }
});

it('reports invalid legacy hierarchy metadata without repairing it', () => {
  accounting.initializeAccountTemplate();
  const id = accountId('1110');
  db.prepare('UPDATE accounts SET level = 12 WHERE id = ?').run(id);
  const before = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  expect(accounting.integrityCheck()).toEqual(expect.arrayContaining([
    expect.objectContaining({ check: 'account_level', severity: 'error', affectedEntity: id }),
  ]));
  expect(db.prepare('SELECT * FROM accounts WHERE id = ?').get(id)).toEqual(before);
});
