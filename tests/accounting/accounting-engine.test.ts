/** @jest-environment node */
import fs from 'node:fs';
import Database from 'better-sqlite3';
import os from 'node:os';
import path from 'node:path';
import { AccountingService } from '../../src/main/core/accounting/accountingService';
import type { AccountCreateInput } from '../../src/main/core/accounting/chartOfAccountsService';
import { closeDatabase, openDatabase } from '../../src/main/core/database/connection';
import { runMigrations } from '../../src/main/core/database/migrationRunner';
import { seedFoundation } from '../../src/main/bootstrap/seed';
import { clearSession, requireSession, windowSession } from '../../src/main/ipc/session';
import { hashPassword } from '../../src/main/core/security/password';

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
  windowSession.start('admin', 1);
  accounting = new AccountingService(db, requireSession);
});

afterEach(() => {
  clearSession();
  closeDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
});

function chartAccount(code: string, options: Partial<AccountCreateInput> = {}) {
  return accounting.createAccount({
    code, nameEn: `R2 account ${code}`, nameAr: `حساب ${code}`, accountType: 'assets',
    subtype: 'current_assets', normalBalance: 'debit', isPosting: true,
    isControlAccount: false, isActive: true, ...options,
  });
}

it('validates account classification and maintains a movable multi-level tree', () => {
  const root = chartAccount('0001', { isPosting: false });
  const second = chartAccount('0002', { isPosting: false });
  const group = chartAccount('0003', { isPosting: false, parentId: root.id });
  const subgroup = chartAccount('0004', { isPosting: false, parentId: group.id });
  const leaf = chartAccount('0005', { parentId: subgroup.id, reportGroupId: 'chart-assets' });
  expect(leaf).toMatchObject({ level: 3, code: '0005' });
  expect(accounting.getAccount(leaf.id).ancestors.map((item) => item.id)).toEqual([root.id, group.id, subgroup.id]);
  expect(() => chartAccount('0005')).toThrow(/exists/i);
  expect(() => chartAccount('10', { parentId: 'missing' })).toThrow(/not found/i);
  expect(() => chartAccount('10', { parentId: leaf.id })).toThrow(/posting account/i);
  expect(() => chartAccount('10', { parentId: root.id, accountType: 'expenses', subtype: 'tax_expenses' })).toThrow(/match its parent/i);
  expect(() => chartAccount('10', { reportGroupId: 'chart-revenue' })).toThrow(/report group/i);
  expect(() => chartAccount('10', { isControlAccount: true, controlAccountCategory: 'accounts_payable' })).toThrow(/control category/i);
  expect(() => chartAccount('10', { accountType: 'revenue', subtype: 'contra_revenue', normalBalance: 'credit' })).toThrow(/normal balance/i);
  expect(chartAccount('10', { accountType: 'revenue', subtype: 'contra_revenue' })).toMatchObject({ accountType: 'revenue', normalBalance: 'debit' });
  expect(chartAccount('11', { accountType: 'liabilities', subtype: 'accounts_payable', normalBalance: 'credit',
    isControlAccount: true, controlAccountCategory: 'accounts_payable' })).toMatchObject({ isControlAccount: true });
  expect(() => accounting.updateAccount(group.id, { parentId: group.id })).toThrow(/circular/i);
  expect(() => accounting.updateAccount(group.id, { parentId: subgroup.id })).toThrow(/circular/i);
  expect(() => accounting.updateAccount(group.id, { isPosting: true })).toThrow(/children/i);
  expect(() => accounting.updateAccount(root.id, { accountType: 'expenses', subtype: 'tax_expenses' })).toThrow(/child account type/i);
  expect(() => accounting.deleteAccount(group.id)).toThrow(/referenced/i);
  expect(() => db.prepare('DELETE FROM accounts WHERE id = ?').run(group.id)).toThrow(/referenced/i);
  expect(accounting.accounts.lookup({ context: 'parent-account', accountType: 'assets', excludeId: group.id }).data.map((item) => item.id))
    .toEqual([root.id, second.id]);
  expect(accounting.updateAccount(group.id, { parentId: null, nameEn: 'Edited group' })).toMatchObject({ level: 0, nameEn: 'Edited group' });
  expect(accounting.getAccount(leaf.id)).toMatchObject({ level: 2 });
  expect(accounting.updateAccount(group.id, { parentId: second.id })).toMatchObject({ level: 1 });
  expect(accounting.getAccount(leaf.id)).toMatchObject({ level: 3 });
  accounting.setAccountActive(second.id, false);
  expect(accounting.accounts.lookup({ context: 'manual-journal' }).data).toEqual(expect.arrayContaining([expect.objectContaining({ id: leaf.id })]));
  expect(() => chartAccount('12', { parentId: second.id })).toThrow(/active parent/i);
  expect(accounting.setAccountActive(second.id, true).isActive).toBe(true);
  accounting.deleteAccount(leaf.id);
  expect(() => accounting.getAccount(leaf.id)).toThrow(/not found/i);
  db.prepare(`
    INSERT INTO accounts (id, code, name_ar, name_en, account_type, normal_balance, is_active, created_at, updated_at)
    VALUES ('legacy', 'LEGACY', 'حساب قديم', 'Legacy', 'assets', 'debit', 0, 'today', 'today')
  `).run();
  expect(accounting.updateAccount('legacy', { nameEn: 'Legacy account' })).toMatchObject({ nameEn: 'Legacy account', isActive: false });
  expect(accounting.setAccountActive('legacy', true)).toMatchObject({ id: 'legacy', isActive: true });
  expect(accounting.getAccount('legacy').subtype).toBeUndefined();
});

it('initializes the template atomically and preserves edits to bound template accounts', () => {
  const conflict = chartAccount('2110');
  expect(() => accounting.initializeAccountTemplate()).toThrow(/conflicting account code 2110/i);
  expect(db.prepare('SELECT code FROM accounts').pluck().all()).toEqual(['2110']);
  expect(db.prepare('SELECT COUNT(*) FROM account_template_assignments').pluck().get()).toBe(0);
  accounting.deleteAccount(conflict.id);
  expect(accounting.initializeAccountTemplate().created).toBe(34);
  const cash = accountId('1110');
  accounting.updateAccount(cash, { code: '001110', nameEn: 'Operating cash' });
  expect(accounting.initializeAccountTemplate().created).toBe(0);
  expect(accounting.getAccount(cash)).toMatchObject({ code: '001110', nameEn: 'Operating cash' });
  expect(db.prepare("SELECT COUNT(*) FROM accounts WHERE code = '1110'").pluck().get()).toBe(0);
});

it('protects accounts referenced by counterparties, cashboxes and bank accounts from deletion', () => {
  accounting.initializeAccountTemplate();
  const fixtures = [
    { code: '1130', sql: "INSERT INTO customers (id, code, name, receivable_control_account_id, created_at, updated_at) VALUES ('customer', 'C', 'Fixture', ?, 'today', 'today')" },
    { code: '2110', sql: "INSERT INTO suppliers (id, code, name, payable_control_account_id, created_at, updated_at) VALUES ('supplier', 'S', 'Fixture', ?, 'today', 'today')" },
    { code: '1110', sql: "INSERT INTO cashboxes (id, name, account_id, created_at, updated_at) VALUES ('cashbox', 'Fixture', ?, 'today', 'today')" },
    { code: '1120', sql: "INSERT INTO bank_accounts (id, name, account_id, created_at, updated_at) VALUES ('bank', 'Fixture', ?, 'today', 'today')" },
  ];
  for (const { code, sql } of fixtures) {
    const account = accountId(code);
    db.prepare(sql).run(account);
    expect(() => accounting.deleteAccount(account)).toThrow(/referenced/i);
    expect(() => db.prepare('DELETE FROM accounts WHERE id = ?').run(account)).toThrow(/referenced/i);
    expect(accounting.getAccount(account).code).toBe(code);
  }
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('commits account mutations with authenticated audit events and rolls back on audit failure', () => {
  const account = chartAccount('AUDIT');
  db.exec(`CREATE TRIGGER reject_account_audit BEFORE INSERT ON audit_logs WHEN NEW.module = 'accounts'
    BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`);
  expect(() => chartAccount('ROLLBACK')).toThrow(/audit unavailable/i);
  expect(() => accounting.updateAccount(account.id, { code: 'ROLLBACK' })).toThrow(/audit unavailable/i);
  expect(() => accounting.setAccountActive(account.id, false)).toThrow(/audit unavailable/i);
  expect(() => accounting.deleteAccount(account.id)).toThrow(/audit unavailable/i);
  expect(() => accounting.initializeAccountTemplate()).toThrow(/audit unavailable/i);
  expect(accounting.listAccounts({}).data).toMatchObject([{ id: account.id, code: 'AUDIT', isActive: true }]);
  expect(db.prepare("SELECT user_id, action, result FROM audit_logs WHERE module = 'accounts'").all())
    .toEqual([{ user_id: 'admin', action: 'account_create', result: 'success' }]);
});

it('reconciles the R2 capital, equipment, revenue and depreciation scenario from persisted journal lines', () => {
  const cash = chartAccount('CASH', { subtype: 'cash' });
  const capital = chartAccount('CAP', { accountType: 'equity', subtype: 'capital', normalBalance: 'credit' });
  const revenue = chartAccount('REV', { nameEn: 'Service Revenue', accountType: 'revenue', subtype: 'operating_revenue', normalBalance: 'credit' });
  const equipment = chartAccount('EQUIP', { subtype: 'fixed_assets' });
  const accumulated = chartAccount('ACCUM', { subtype: 'contra_assets', normalBalance: 'credit' });
  const depreciation = chartAccount('DEP', { accountType: 'expenses', subtype: 'operating_expenses' });
  const year = accounting.createFiscalYear({ name: 'R2', startDate: '2026-01-01', endDate: '2026-12-31' });
  const [period] = accounting.generateFiscalPeriods(year.id);
  if (!period) throw new Error('Missing fiscal period');
  const pair = (debit: string, credit: string, amount: number) => journal('2026-01-12', '2026-01-12', year.id, period.id, [
    { accountCode: debit, debit: amount * 100, credit: 0 }, { accountCode: credit, debit: 0, credit: amount * 100 },
  ]);
  const entries = [pair(cash.code, capital.code, 100_000), pair(equipment.code, cash.code, 20_000),
    pair(cash.code, revenue.code, 10_000), pair(depreciation.code, accumulated.code, 2_000)];
  for (const entry of entries) accounting.postJournalEntry({ id: entry.id });
  const postedLines = () => db.prepare<[], { code: string; debit: number; credit: number }>(`
    SELECT a.code, l.debit_amount AS debit, l.credit_amount AS credit FROM journal_entry_lines l
    JOIN journal_entries j ON j.id = l.journal_entry_id JOIN accounts a ON a.id = l.account_id
    WHERE j.status = 'posted' ORDER BY j.entry_number, l.line_number
  `).all();
  const snapshot = postedLines();
  const net = (code: string) => balance(code) / 100;
  expect([net(cash.code), net(equipment.code), net(accumulated.code), net(capital.code), net(revenue.code), net(depreciation.code)])
    .toEqual([90_000, 20_000, -2_000, -100_000, -10_000, 2_000]);
  const netEquipment = net(equipment.code) + net(accumulated.code);
  const profit = -net(revenue.code) - net(depreciation.code);
  const assets = net(cash.code) + netEquipment;
  const liabilities = db.prepare(`SELECT COALESCE(SUM(l.credit_amount - l.debit_amount), 0)
    FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id
    JOIN accounts a ON a.id = l.account_id WHERE j.status = 'posted' AND a.account_type = 'liabilities'`).pluck().get() as number / 100;
  const equity = -net(capital.code) + profit;
  expect({ netEquipment, profit, assets, liabilities, equity }).toEqual({ netEquipment: 18_000, profit: 8_000, assets: 108_000, liabilities: 0, equity: 108_000 });
  expect(assets).toBe(liabilities + equity);
  expect(snapshot.reduce((total, item) => total + item.debit, 0)).toBe(13_200_000);
  expect(snapshot.reduce((total, item) => total + item.credit, 0)).toBe(13_200_000);
  expect(net(cash.code) + net(equipment.code) + net(depreciation.code)).toBe(112_000);
  expect(-net(capital.code) - net(revenue.code) - net(accumulated.code)).toBe(112_000);
  expect(() => accounting.deleteAccount(equipment.id)).toThrow(/referenced/i);
  expect(() => db.prepare('DELETE FROM accounts WHERE id = ?').run(equipment.id)).toThrow(/referenced/i);
  expect(() => chartAccount('child', { parentId: equipment.id })).toThrow(/history/i);
  expect(() => accounting.updateAccount(equipment.id, { subtype: 'inventory' })).toThrow(/history/i);
  expect(() => accounting.updateAccount(equipment.id, { isPosting: false })).toThrow(/history/i);
  const root = chartAccount('ASSET-GROUP', { isPosting: false });
  expect(() => accounting.updateAccount(equipment.id, { parentId: root.id })).toThrow(/history/i);
  expect(accounting.accounts.lookup({ context: 'parent-account', accountType: 'assets', excludeId: equipment.id }).total).toBe(0);
  const [,, serviceEntry] = entries;
  if (!serviceEntry) throw new Error('Missing service entry');
  const pending = pair(cash.code, revenue.code, 1);
  accounting.setAccountActive(revenue.id, false);
  expect(postedLines()).toEqual(snapshot);
  expect(() => accounting.postJournalEntry({ id: pending.id })).toThrow(/active posting account/i);
  expect(accounting.getJournalEntry(serviceEntry.id).lines).toContainEqual(expect.objectContaining({ accountId: revenue.id, accountName: 'Service Revenue' }));
  accounting.setAccountActive(revenue.id, true);
  expect(postedLines()).toEqual(snapshot);
  expect(accounting.postJournalEntry({ id: pending.id }).status).toBe('posted');
  accounting.updateAccount(revenue.id, { nameEn: 'Consulting Revenue' });
  expect(accounting.getJournalEntry(serviceEntry.id).lines)
    .toContainEqual(expect.objectContaining({ accountId: revenue.id, accountName: 'Consulting Revenue', creditAmount: 1_000_000 }));
});

it('queries a deterministic bilingual chart of over 1,000 accounts across table, tree and lookup pages', () => {
  accounting.initializeAccountTemplate();
  const root = chartAccount('R2-ROOT', { isPosting: false });
  const layer = chartAccount('R2-LAYER', { isPosting: false, parentId: root.id });
  const groups = db.transaction(() => Array.from({ length: 130 }, (_, index) => {
    const code = `X-${String(index).padStart(3, '0')}`;
    const summary = chartAccount(code, { isPosting: false, parentId: layer.id });
    for (let child = 0; child < 7; child++) {
      chartAccount(`${code}-${child}`, { parentId: summary.id, isActive: child !== 0,
        nameEn: `Office ${index} line ${child}`, nameAr: `أُصول ${index} فرع ${child}` });
    }
    return summary;
  }))();
  const parent = groups[129];
  if (!parent) throw new Error('Missing account group');
  const seen = new Set<string>();
  for (let page = 1; ; page++) {
    const response = accounting.listAccounts({ page, pageSize: 73 });
    for (const account of response.data) seen.add(account.id);
    if (page >= response.totalPages) {
      expect(response.total).toBe(1076);
      expect(seen.size).toBe(response.total);
      break;
    }
  }
  const children = (page: number) => accounting.accounts.treePage({ parentId: layer.id, page, pageSize: 100 });
  expect(children(1).data).toHaveLength(100);
  expect(children(2).data).toHaveLength(30);
  expect(children(2).data.map((item) => item.id)).toContain(parent.id);
  const firstPage = accounting.accounts.lookup({ context: 'manual-journal', pageSize: 100 });
  const english = accounting.accounts.lookup({ context: 'manual-journal', search: 'office 129 line 6' });
  const leaf = english.data[0];
  if (!leaf) throw new Error('Missing eligible account');
  expect(firstPage.data.map((item) => item.id)).not.toContain(leaf.id);
  expect(leaf.ancestors.map((item) => item.id)).toEqual([root.id, layer.id, parent.id]);
  expect(accounting.accounts.treePage({ search: 'اصول 129 فرع 6' }).data[0]?.id).toBe(leaf.id);
  expect(accounting.accounts.lookup({ context: 'manual-journal', search: 'X-129-6' }).data[0]?.id).toBe(leaf.id);
  expect(accounting.accounts.lookup({ context: 'parent-account', accountType: 'assets', search: 'X-129' }).data[0]?.id).toBe(parent.id);
  expect(accounting.accounts.lookup({ context: 'general', search: 'X-129', pageSize: 2 }).data.map((item) => item.code))
    .toEqual(['X-129', 'X-129-0']);
  expect(accounting.accounts.lookup({ context: 'manual-journal', search: 'X-129' }).data.map((item) => item.code))
    .toEqual(['X-129-1', 'X-129-2', 'X-129-3', 'X-129-4', 'X-129-5', 'X-129-6']);
  expect(accounting.accounts.lookup({ context: 'manual-journal', search: '1130' }).total).toBe(0);
  expect(accounting.listAccounts({ parentId: parent.id, active: false, posting: true }).total).toBe(1);
  const sorted = { parentId: parent.id, search: 'Office 129', active: true, sortBy: 'nameEn', sortDir: 'desc', pageSize: 3 } as const;
  expect(accounting.listAccounts(sorted).data.map((item) => item.code)).toEqual(['X-129-6', 'X-129-5', 'X-129-4']);
  expect(accounting.listAccounts({ ...sorted, page: 2 }).data.map((item) => item.code)).toEqual(['X-129-3', 'X-129-2', 'X-129-1']);
  expect(accounting.listAccounts({ accountType: 'assets', control: 'accounts_receivable' }).total).toBe(1);
  expect(accounting.getAccount(leaf.id).nameAr).toBe('أُصول 129 فرع 6');
  const variants = ['X-129-6', 'Office 12', 'اصول 12'];
  const samples = Array.from({ length: 45 }, (_, index) => {
    const begin = performance.now();
    const response = accounting.accounts.lookup({ context: 'manual-journal', search: variants[index % variants.length], pageSize: 15 });
    return { ms: performance.now() - begin, bytes: Buffer.byteLength(JSON.stringify(response)) };
  });
  const stats = (values: number[]) => {
    values.sort((a, b) => a - b);
    return { median: Number(values[Math.ceil(values.length * 0.5) - 1]?.toFixed(2)), p95: Number(values[Math.ceil(values.length * 0.95) - 1]?.toFixed(2)) };
  };
  console.info('R2_CHART_BENCHMARK', JSON.stringify({ accounts: seen.size, searches: samples.length, os: os.release(),
    arch: os.arch(), cpu: os.cpus()[0]?.model, node: process.version, sqlite: db.prepare('SELECT sqlite_version()').pluck().get(),
    ms: stats(samples.map((sample) => sample.ms)), responseJsonBytes: stats(samples.map((sample) => sample.bytes)) }));
  expect(Math.max(...samples.map((sample) => sample.bytes))).toBeLessThan(30_000);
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
  expect(() => accounting.approveJournalEntry(draft.id, draft.version)).toThrow(/cannot approve/i);
  const revised = accounting.updateJournalDraft(draft.id, {
    entryDate: draft.entryDate, accountingEffectiveDate: draft.accountingEffectiveDate,
    fiscalYearId: fiscalYear.id, fiscalPeriodId: period.id, entryType: 'general',
    description: 'Revised after the initial review', lines: draft.lines ?? [],
  }, draft.version);

  windowSession.start('manager', 1);
  expect(() => accounting.approveJournalEntry(draft.id, draft.version)).toThrow(/changed/i);
  expect(accounting.getJournalEntry(draft.id)).toEqual(revised);
  const approved = accounting.approveJournalEntry(draft.id, revised.version);
  windowSession.start('poster', 1);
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
  expect(() => accounting.approveJournalEntry(reversal.id, reversal.version)).toThrow(/cannot approve/i);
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
  windowSession.start('auditor', 1);
  expect(() => accounting.approveJournalEntry(reversal.id, reversal.version)).toThrow(/permission/i);
  windowSession.start('approver', 1);
  const approved = accounting.approveJournalEntry(reversal.id, reversal.version);
  expect(() => accounting.postJournalEntry({ id: reversal.id })).toThrow(/approver cannot post/i);
  windowSession.start('admin', 1);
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

it('detects independent corruption classes with exact diagnostics and leaves an isolated ledger unchanged', () => {
  const { year, january, february } = auditYear();
  const book = () => accounting.postJournalEntry({ id: journal('2024-01-30', '2024-01-30', year.id, january.id, [
    { accountCode: '1110', debit: 125, credit: 0 }, { accountCode: '3100', debit: 0, credit: 125 },
  ]).id });
  const original = book();
  const damaged = book();
  const duplicate = book();
  const reversal = accounting.reverseJournalEntry({ id: original.id, effectiveDate: february.startDate, reason: 'Fixture reversal' });
  expect(accounting.integrityCheck()).toEqual([]);

  // Remove safeguards only from this test's disposable database to construct legacy corruption.
  const triggers = db.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'trigger'").pluck().all();
  for (const trigger of triggers) db.exec('DROP TRIGGER "' + trigger.replace(/"/g, '""') + '"');
  db.pragma('foreign_keys = OFF');
  db.pragma('ignore_check_constraints = ON');
  db.exec('DROP INDEX idx_journal_entries_source_document; DROP INDEX idx_journal_entries_reversal;');
  db.prepare("UPDATE journal_entries SET source_document_key = 'fixture-duplicate' WHERE id IN (?, ?)").run(original.id, duplicate.id);
  db.prepare("UPDATE journal_entries SET effective_date = '2024-01-01' WHERE id = ?").run(reversal.id);
  db.prepare('UPDATE journal_entries SET reversal_of_id = ? WHERE id = ?').run(original.id, duplicate.id);
  db.prepare("UPDATE journal_entries SET posted_by_id = 'missing-poster', posted_at = NULL WHERE id = ?").run(damaged.id);
  db.prepare('UPDATE journal_entry_lines SET debit_amount = 9200000000000000000, credit_amount = 1 WHERE journal_entry_id = ?').run(damaged.id);
  db.prepare('UPDATE journal_entry_lines SET credit_amount = 0.5, account_id = ? WHERE journal_entry_id = ? AND line_number = 1')
    .run(accountId('1130'), reversal.id);
  db.prepare('UPDATE journal_entry_lines SET account_id = ? WHERE journal_entry_id = ? AND line_number = 1')
    .run(accountId('2000'), original.id);
  db.prepare("UPDATE journal_entries SET entry_date = '2024-02-30', fiscal_period_id = 'missing-period' WHERE id = ?").run(damaged.id);
  db.prepare('UPDATE accounts SET level = 90 WHERE id = ?').run(accountId('3100'));
  db.prepare('UPDATE accounts SET parent_id = ? WHERE id = ?').run(accountId('1200'), accountId('1100'));
  db.prepare('UPDATE accounts SET parent_id = ? WHERE id = ?').run(accountId('1100'), accountId('1200'));
  db.prepare("UPDATE accounts SET normal_balance = 'wrong' WHERE id = ?").run(accountId('1110'));
  db.prepare(`
    INSERT INTO journal_entry_lines (id, journal_entry_id, line_number, account_id, debit_amount, credit_amount, created_at)
    VALUES ('missing-header-line', 'missing-header', 1, ?, 10, 0, '2024-01-01')
  `).run(accountId('1110'));
  db.prepare(`
    INSERT INTO fiscal_years (id, name, start_date, end_date, created_at, updated_at)
    VALUES ('bad-year', 'Overlapping invalid year', '2023-02-30', '2024-02-01', '2024-01-01', '2024-01-01')
  `).run();
  db.prepare(`
    INSERT INTO fiscal_periods (id, fiscal_year_id, name, sequence, start_date, end_date, created_at, updated_at)
    VALUES ('bad-period', ?, 'Overlapping invalid period', 90, '2024-01-05', '2024-02-30', '2024-01-01', '2024-01-01')
  `).run(year.id);
  db.pragma('foreign_keys = ON');
  db.pragma('ignore_check_constraints = OFF');
  const writeCount = db.prepare('SELECT total_changes()').pluck();
  const before = writeCount.get();
  const findings = accounting.integrityCheck();
  expect([...new Set(findings.map((row) => row.check))]).toEqual([
    'account_classification', 'account_hierarchy', 'account_level', 'control_reference',
    'duplicate_reversal', 'duplicate_source', 'fiscal_year_calendar', 'fiscal_year_overlap', 'foreign_keys',
    'invalid_journal_line', 'invalid_reversal', 'journal_period', 'journal_status_metadata', 'orphan_line',
    'period_calendar', 'period_overlap', 'posted_aggregate_overflow', 'posted_balance', 'posted_minimum_lines',
    'summary_account_posting', 'unsafe_money',
  ]);
  expect(findings).toEqual(expect.arrayContaining([
    expect.objectContaining({ check: 'posted_aggregate_overflow', affectedEntity: damaged.id,
      details: expect.objectContaining({ debit: '18400000000000000000' }) }),
    expect.objectContaining({ check: 'journal_period', affectedEntity: damaged.id, entityType: 'journal_entry' }),
    expect.objectContaining({ check: 'orphan_line', affectedEntity: 'missing-header-line', entityType: 'journal_line' }),
    expect.objectContaining({ check: 'invalid_reversal', affectedEntity: reversal.id }),
  ]));
  expect(accounting.integrityCheck()).toEqual(findings);
  expect(writeCount.get()).toBe(before);
  expect(db.prepare('SELECT COUNT(*) FROM journal_entries').pluck().get()).toBe(4);
});

const journalBenchmark = process.env.ACCOUNTING_JOURNAL_QUERY_BENCHMARK === '1' ? it : it.skip;

journalBenchmark('measures bilingual journal and audit reads with a representative persisted fixture', () => {
  const { year, january, february } = auditYear();
  const size = 10_000;
  const amount = 10_050;
  const date = '2024-01-31';
  const timestamp = `${date}T12:00:00.000Z`;
  const cash = accountId('1110');
  const capital = accountId('3100');
  const accountCount = db.prepare<[], number>('SELECT COUNT(*) FROM accounts').pluck().get() ?? 0;
  const account = db.prepare(`
    INSERT INTO accounts (id, code, name_ar, name_en, account_type, subtype, normal_balance, is_posting, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'assets', 'cash', 'debit', 1, 1, ?, ?)
  `);
  const draft = db.prepare(`
    INSERT INTO journal_entries (id, entry_number, entry_date, posting_date, effective_date, fiscal_year_id, fiscal_period_id,
      entry_type, description, status, created_by_id, created_at, total_debit, total_credit, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'general', ?, 'draft', 'admin', ?, ?, ?, ?)
  `);
  const line = db.prepare(`
    INSERT INTO journal_entry_lines (id, journal_entry_id, line_number, account_id, debit_amount, credit_amount, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const post = db.prepare(`
    UPDATE journal_entries SET status = 'posted', posted_by_id = 'admin', posted_at = ?, version = 2 WHERE id = ?
  `);
  const audit = db.prepare(`
    INSERT INTO audit_logs (id, user_id, action, module, entity_type, entity_id, previous_values, new_values, timestamp, result, created_at)
    VALUES (?, 'admin', ?, 'journal_entries', 'journal_entry', ?, ?, ?, ?, 'success', ?)
  `);
  const started = performance.now();
  db.transaction(() => {
    for (let index = accountCount; index < 1_000; index += 1) {
      const id = `TEST-${index}`;
      account.run(id, id, id, id, timestamp, timestamp);
    }
    for (let index = 0; index < size; index += 1) {
      const id = `fixture-${index}`;
      const entryNumber = `JV-2024-${String(index + 1).padStart(6, '0')}`;
      const description = `benchmark fixture ${index}`;
      draft.run(id, entryNumber, date, date, date, year.id, january.id, description, timestamp, 5 * amount, 5 * amount, timestamp);
      const lines = Array.from({ length: 10 }, (_, offset) => {
        const debit = offset < 5;
        return { id: `${id}-${offset + 1}`, journalEntryId: id, lineNumber: offset + 1, accountId: debit ? cash : capital,
          debitAmount: debit ? amount : 0, creditAmount: debit ? 0 : amount, createdAt: timestamp };
      });
      for (const item of lines) line.run(item.id, id, item.lineNumber, item.accountId, item.debitAmount, item.creditAmount, timestamp);
      post.run(timestamp, id);
      const header = { id, entryNumber, description, entryDate: date, effectiveDate: date, fiscalYearId: year.id,
        fiscalPeriodId: january.id, totalDebit: 5 * amount, totalCredit: 5 * amount, createdById: 'admin', createdAt: timestamp };
      const before = JSON.stringify({ schemaVersion: 1, header: { ...header, status: 'draft', version: 1 }, lines });
      const after = JSON.stringify({ schemaVersion: 1, header: { ...header, status: 'posted', version: 2, postedAt: timestamp }, lines });
      audit.run(`${id}-create`, 'journal_create', id, null, before, timestamp, timestamp);
      audit.run(`${id}-post`, 'journal_post', id, before, after, timestamp, timestamp);
    }
  }).immediate();
  const fixtureMs = Math.round(performance.now() - started);
  expect(db.prepare('SELECT COUNT(*) FROM accounts').pluck().get()).toBe(1_000);
  expect(db.prepare('SELECT COUNT(*) FROM journal_entries').pluck().get()).toBe(size);
  expect(db.prepare('SELECT COUNT(*) FROM journal_entry_lines').pluck().get()).toBe(100_000);
  expect(db.prepare("SELECT COUNT(*) FROM audit_logs WHERE entity_type = 'journal_entry'").pluck().get()).toBe(20_000);
  expect(db.prepare('SELECT SUM(debit_amount) AS debit, SUM(credit_amount) AS credit FROM journal_entry_lines').safeIntegers().get())
    .toEqual({ debit: 502_500_000n, credit: 502_500_000n });
  const measure = (run: () => unknown) => {
    run();
    const samples = Array.from({ length: 15 }, () => {
      const started = performance.now();
      run();
      return performance.now() - started;
    }).sort((a, b) => a - b);
    return { median: Number(samples[7]?.toFixed(2)), p95: Number(samples[14]?.toFixed(2)) };
  };
  const metrics = {
    rareSearch: measure(() => expect(accounting.listJournalEntries({ search: 'fixture 9999', pageSize: 20 }).total).toBe(1)),
    englishAccount: measure(() => expect(accounting.listJournalEntries({ search: 'Capital', pageSize: 25 }).total).toBe(size)),
    arabicAccount: measure(() => expect(accounting.listJournalEntries({ search: 'راس المَال', pageSize: 25 }).total).toBe(size)),
    firstPage: measure(() => expect(accounting.listJournalEntries({ pageSize: 20 }).data).toHaveLength(20)),
    page200: measure(() => expect(accounting.listJournalEntries({ page: 200, pageSize: 20 }).page).toBe(200)),
    filter: measure(() => expect(accounting.listJournalEntries({ status: 'posted', fromDate: '2024-01-01', toDate: date, pageSize: 20 }).total).toBe(size)),
    audit: measure(() => expect(accounting.journals.auditHistory({ id: 'fixture-9999', pageSize: 25 }).total).toBe(2)),
    detail: measure(() => expect(accounting.getJournalDetails('fixture-9999').lines).toHaveLength(10)),
    integrity: measure(() => expect(accounting.integrityCheck()).toEqual([])),
  };
  console.info('R3_JOURNAL_QUERY_BENCHMARK', JSON.stringify({ fixtureMs, samples: 15, ...metrics }));
  const benchmarkProfile = process.env.ACCOUNTING_BENCHMARK_PROFILE;
  if (benchmarkProfile) {
    if (!path.isAbsolute(benchmarkProfile)) throw new Error('Benchmark profile must be absolute.');
    const { hash, salt } = hashPassword(' smoke test password ');
    db.prepare("UPDATE users SET username = 'smoke-admin', password_hash = ?, salt = ? WHERE id = 'admin'").run(hash, salt);
    db.prepare("UPDATE settings SET value = 'dark' WHERE key = 'app.theme'").run();
    fs.mkdirSync(path.join(benchmarkProfile, 'db'), { recursive: true });
    db.prepare('VACUUM INTO ?').run(path.join(benchmarkProfile, 'db', 'accounting.sqlite'));
  }
  accounting.updateAccountingSetting('journal.number_format', 'PERF-{year}-{sequence:6}');
  const postingDrafts = Array.from({ length: 16 }, () => journal(date, date, year.id, january.id, [
    { accountCode: '1110', debit: amount, credit: 0 }, { accountCode: '3100', debit: 0, credit: amount },
  ]).id);
  const reversalSources = [...postingDrafts];
  function nextId(ids: string[]): string {
    const id = ids.pop();
    if (!id) throw new Error('Posting benchmark exhausted its fixture journals.');
    return id;
  }
  const posting = measure(() => accounting.postJournalEntry({ id: nextId(postingDrafts) }));
  const reversal = measure(() => accounting.reverseJournalEntry({
    id: nextId(reversalSources),
    effectiveDate: february.startDate,
    reason: 'Benchmark reversal',
  }));
  console.info('R7_POSTING_REVERSAL_BENCHMARK', JSON.stringify({ posting, reversal }));
}, 120_000);

it('queries journal summaries across pages with normalized, literal search and exact combined filters', () => {
  accounting.initializeAccountTemplate();
  const year = accounting.createFiscalYear({ name: 'R3 fixture', startDate: '2026-01-01', endDate: '2026-12-31' });
  const period = accounting.calendar.createPeriod(year.id, {
    name: 'Custom window', startDate: '2026-01-05', endDate: '2026-02-09',
  });
  const unique = chartAccount('R3-IMP', { nameAr: 'أَمَانَات', nameEn: 'Independent Holding' });
  const base = {
    entryDate: '2026-01-04', accountingEffectiveDate: '2026-01-07',
    fiscalYearId: year.id, fiscalPeriodId: period.id, entryType: 'adjustment' as const,
  };
  const target = accounting.createJournalDraft({ ...base, referenceNumber: 'R3_100%',
    lines: [1, 2].map((lineNumber) => ({ lineNumber, accountId: unique.id,
      debitAmount: 900_000_000_000_001, creditAmount: 0, description: 'Distinct line narrative' })),
  });
  for (let index = 0; index < 26; index += 1) {
    accounting.createJournalDraft({ ...base, entryDate: '2026-01-08', description: `Regular draft ${index}`, lines: [] });
  }
  expect(accounting.listJournalEntries({ pageSize: 25 }).data.some(({ id }) => id === target.id)).toBe(false);
  for (const search of ['r3_100%', '%', '_', 'امانات', 'independent hold', 'R3-IMP', 'line narrative', target.entryNumber]) {
    const result = accounting.listJournalEntries({ search, pageSize: 25 });
    expect(result.total).toBe(1);
    expect(result.data[0]).toMatchObject({ id: target.id, totalDebit: 1_800_000_000_000_002, fiscalPeriodName: 'Custom window' });
    expect(result.data[0]).not.toHaveProperty('lines');
  }
  const filters = {
    accountId: unique.id, fiscalYearId: year.id, fiscalPeriodId: period.id, status: 'draft' as const,
    entryType: 'adjustment' as const, fromDate: '2026-01-04', toDate: '2026-01-05', effectiveFrom: '2026-01-07',
    minDebit: 1_800_000_000_000_002, maxDebit: 1_800_000_000_000_002, maxCredit: 0, createdById: 'admin',
  };
  expect(accounting.listJournalEntries(filters).total).toBe(1);
  expect(accounting.listJournalEntries({ ...filters, minDebit: undefined, maxDebit: 1_800_000_000_000_001 }).total).toBe(0);
  expect(accounting.listJournalEntries({ search: "' OR 1=1 --" }).total).toBe(0);
  expect(accounting.listJournalEntries({ sortBy: 'totalDebit', sortDir: 'desc' }).data[0]?.id).toBe(target.id);
  expect(accounting.listJournalEntries({ page: 100, pageSize: 25 })).toMatchObject({ page: 2, totalPages: 2, total: 27 });
  expect(accounting.listJournalEntries({ postedFrom: '2000-01-01', sortBy: 'postedAt' }).total).toBe(0);
});

it('filters inclusive posting timestamps and dates and sorts unposted journals last in either direction', () => {
  const { year, january } = auditYear();
  const create = () => journal('2024-01-31', '2024-01-31', year.id, january.id, [
    { accountCode: '1110', debit: 100, credit: 0 },
    { accountCode: '3100', debit: 0, credit: 100 },
  ]);
  const draft = create();
  const first = create();
  const second = create();
  const legacy = create();
  jest.useFakeTimers();
  try {
    jest.setSystemTime(new Date('2024-01-31T23:59:59.999Z'));
    windowSession.start('admin', 1);
    accounting.postJournalEntry({ id: first.id });
    jest.setSystemTime(new Date('2024-02-01T00:00:00.000Z'));
    accounting.postJournalEntry({ id: second.id });
  } finally {
    jest.useRealTimers();
    windowSession.start('admin', 1);
  }
  db.prepare(`
    UPDATE journal_entries SET status = 'posted', entry_number = 'LEGACY-1', posted_by_id = 'admin',
      posted_at = '2024-02-01 00:00:00.001' WHERE id = ?
  `).run(legacy.id);
  const ids = (query: Parameters<typeof accounting.listJournalEntries>[0]) =>
    accounting.listJournalEntries(query).data.map((entry) => entry.id);
  expect(ids({ postedFrom: '2024-01-31', postedTo: '2024-01-31' })).toEqual([first.id]);
  expect(ids({ postedFrom: '2024-02-01T01:59:59.999+02:00', postedTo: '2024-02-01T01:59:59.999+02:00' })).toEqual([first.id]);
  expect(ids({ postedFrom: '2024-02-01T00:00:00.000Z', postedTo: '2024-02-01', sortBy: 'postedAt' })).toEqual([legacy.id, second.id]);
  expect(ids({ sortBy: 'postedAt', sortDir: 'asc' })).toEqual([first.id, second.id, legacy.id, draft.id]);
  expect(ids({ sortBy: 'postedAt', sortDir: 'desc' })).toEqual([legacy.id, second.id, first.id, draft.id]);
});

it('reconciles the R3 scenario and retains exact, atomic journal audit snapshots after deletion and restart', () => {
  const { year, january, february } = auditYear();
  const opening = journal('2024-01-30', '2024-01-30', year.id, january.id, [
    { accountCode: '1110', debit: 10_000_000, credit: 0 }, { accountCode: '3100', debit: 0, credit: 10_000_000 },
  ]);
  accounting.postJournalEntry({ id: opening.id });
  const service = journal('2024-01-31', '2024-01-31', year.id, january.id, [
    { accountCode: '1110', debit: 800_000, credit: 0 }, { accountCode: '4200', debit: 0, credit: 800_000 },
  ]);
  if (!service.lines) throw new Error('Missing service draft lines');
  const edit = {
    entryDate: service.entryDate, accountingEffectiveDate: service.accountingEffectiveDate,
    fiscalYearId: year.id, fiscalPeriodId: january.id, entryType: 'general' as const, referenceNumber: 'R3 service',
    lines: service.lines.map((line) => ({ ...line,
      debitAmount: line.debitAmount ? 1_000_000 : 0, creditAmount: line.creditAmount ? 1_000_000 : 0,
    })),
  };
  const saved = accounting.updateJournalDraft(service.id, edit, service.version);
  expect(balance('1110')).toBe(10_000_000);
  expect(() => accounting.updateJournalDraft(service.id, edit, service.version)).toThrow(/changed/i);
  const update = accounting.journals.auditHistory({ id: service.id }).data[0];
  expect(update?.action).toBe('journal_update');
  for (const [raw, expected, version] of [[update?.previousValues, 800_000, 1], [update?.newValues, 1_000_000, 2]] as const) {
    expect(JSON.parse(raw ?? '')).toMatchObject({
      schemaVersion: 1, header: { version, totalDebit: expected, totalCredit: expected },
      lines: [{ id: service.lines[0]?.id, debitAmount: expected }, { id: service.lines[1]?.id, creditAmount: expected }],
    });
  }
  db.exec("CREATE TEMP TRIGGER refuse_r3_audit BEFORE INSERT ON audit_logs WHEN NEW.action = 'journal_update' BEGIN SELECT RAISE(ABORT, 'atomic snapshot fixture'); END");
  expect(() => accounting.updateJournalDraft(service.id, { ...edit, description: 'Rolled back' }, saved.version)).toThrow(/atomic snapshot fixture/);
  expect(accounting.getJournalEntry(service.id)).toEqual(saved);
  db.exec('DROP TRIGGER refuse_r3_audit');
  accounting.postJournalEntry({ id: service.id, expectedVersion: saved.version });
  const rent = accounting.postJournalEntry({ id: journal('2024-01-31', '2024-01-31', year.id, january.id, [
    { accountCode: '5220', debit: 200_000, credit: 0 }, { accountCode: '1110', debit: 0, credit: 200_000 },
  ]).id });
  const reconcile = (date: string) => db.prepare<[string], {
    code: string; debit: bigint; credit: bigint;
  }>(`
    SELECT a.code, SUM(l.debit_amount) AS debit, SUM(l.credit_amount) AS credit
    FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id
    JOIN accounts a ON a.id = l.account_id WHERE j.status = 'posted' AND j.effective_date <= ?
    GROUP BY a.code ORDER BY a.code
  `).safeIntegers().all(date);
  const before = [
    { code: '1110', debit: 11_000_000n, credit: 200_000n }, { code: '3100', debit: 0n, credit: 10_000_000n },
    { code: '4200', debit: 0n, credit: 1_000_000n }, { code: '5220', debit: 200_000n, credit: 0n },
  ];
  expect(reconcile('2024-02-29')).toEqual(before);
  const reversal = accounting.reverseJournalEntry({ id: rent.id, effectiveDate: february.endDate, reason: 'R3 rent correction' });
  expect(reconcile('2024-02-28')).toEqual(before);
  expect(reconcile('2024-02-29')).toEqual([
    { ...before[0], debit: 11_200_000n }, before[1], before[2], { ...before[3], credit: 200_000n },
  ]);
  expect(accounting.getJournalEntry(rent.id)).toEqual(rent);
  expect(accounting.getJournalDetails(rent.id)).toMatchObject({ reversalId: reversal.id, reversalStatus: 'posted' });
  expect(accounting.getJournalDetails(reversal.id)).toMatchObject({ reversalOfId: rent.id, originalNumber: rent.entryNumber, reversalReason: 'R3 rent correction' });
  expect(accounting.listJournalEntries({ reversalState: 'effective' }).total).toBe(2);
  expect(accounting.listJournalEntries({ status: 'posted', search: opening.entryNumber }).total).toBe(1);
  const duplicate = accounting.duplicateJournalEntry(service.id);
  expect(duplicate).toMatchObject({ status: 'draft' });
  expect(duplicate.sourceReference).toBeUndefined();
  expect(duplicate.lines?.[0]?.id).not.toBe(service.lines[0]?.id);
  accounting.deleteJournalDraft(duplicate.id);
  const dbFile = db.name;
  closeDatabase();
  db = openDatabase(dbFile);
  accounting = new AccountingService(db, requireSession);
  expect(() => accounting.getJournalEntry(duplicate.id)).toThrow(/not found/i);
  const audit = accounting.journals.auditHistory({ id: duplicate.id, pageSize: 2 });
  expect(audit).toMatchObject({ total: 3, totalPages: 2 });
  expect(audit.data.map((item) => item.action)).toEqual(['journal_delete', 'journal_duplicate']);
  expect(JSON.parse(audit.data[0]?.previousValues ?? '').lines).toHaveLength(2);
  expect(reconcile('2024-02-28')).toEqual(before);
});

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
    const samples = Array.from({ length: 15 }, () => {
      const begin = performance.now();
      operation();
      return performance.now() - begin;
    }).sort((a, b) => a - b);
    return { median: median(samples), p95: Number(samples[Math.ceil(samples.length * 0.95) - 1]?.toFixed(2)) };
  }
  const result = {
    os: os.release(), cpu: os.cpus()[0]?.model, arch: os.arch(), cpus: os.cpus().length, node: process.version,
    sqlite: db.prepare('SELECT sqlite_version()').pluck().get(), generateMs: Math.round(generateMs),
    accountTreeMs: measure(() => accounting.accountTree()),
    listMs: measure(() => accounting.listJournalEntries({ page: 1, pageSize: 20 })),
    searchMs: measure(() => accounting.listJournalEntries({ search: 'fixture 9999', pageSize: 20 })),
    accountSearchMs: measure(() => accounting.listJournalEntries({ search: 'capital', pageSize: 25 })),
    auditHistoryMs: measure(() => accounting.journals.auditHistory({ id: original, pageSize: 25 })),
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
    windowSession.start(name, 1);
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


function custom2026() {
  const year = accounting.createFiscalYear({ name: 'Custom 2026', startDate: '2026-01-01', endDate: '2026-12-31' });
  const create = (name: string, startDate: string, endDate: string) =>
    accounting.calendar.createPeriod(year.id, { name, startDate, endDate });
  return { year, create };
}

it('edits fiscal years under closed-year, overlap, journal and period boundary safeguards', () => {
  const { year, create } = custom2026();
  accounting.createFiscalYear({ name: '2027', startDate: '2027-01-01', endDate: '2027-12-31' });
  expect(accounting.updateFiscalYear(year.id, { name: 'Edited 2026', startDate: '2026-01-02' }))
    .toMatchObject({ name: 'Edited 2026', startDate: '2026-01-02', createdById: 'admin' });
  expect(() => accounting.updateFiscalYear(year.id, { endDate: '2027-01-01' })).toThrow(/overlap/i);
  expect(() => accounting.updateFiscalYear(year.id, { endDate: '2026-01-01' })).toThrow(/follow/i);
  expect(() => accounting.updateFiscalYear(year.id, { startDate: '2026-02-29' })).toThrow(/valid/i);
  expect(() => accounting.createFiscalYear({ name: 'Overlap', startDate: '2026-12-31', endDate: '2026-12-31' }))
    .toThrow(/overlap/i);
  const period = create('Early', '2026-01-02', '2026-01-10');
  expect(() => accounting.updateFiscalYear(year.id, { startDate: '2026-01-03' })).toThrow(/existing periods/i);
  journal('2026-01-04', '2026-01-04', year.id, period.id, []);
  expect(() => accounting.updateFiscalYear(year.id, { endDate: '2026-12-30' })).toThrow(/journal entries/i);
  expect(accounting.updateFiscalYear(year.id, { name: 'Display name only' }).name).toBe('Display name only');
  db.prepare("UPDATE fiscal_years SET status = 'closed' WHERE id = ?").run(year.id);
  expect(() => accounting.updateFiscalYear(year.id, { name: 'Closed' })).toThrow(/closed/i);
  expect(() => accounting.generateFiscalPeriods(year.id)).toThrow(/closed/i);
  expect(() => create('Later', '2026-02-01', '2026-02-05')).toThrow(/closed/i);
  expect(() => accounting.calendar.updatePeriod(period.id, { name: 'Closed' })).toThrow(/closed/i);
  expect(() => accounting.calendar.deletePeriod(period.id)).toThrow(/closed/i);
});

it('manages eligible custom periods, sorts chronologically and rejects ambiguous names and conflicts', () => {
  const { year, create } = custom2026();
  const later = create('  Later  ', '2026-03-12', '2026-03-12');
  const early = create('Early', '2026-01-04', '2026-03-11');
  expect(later.name).toBe('Later');
  expect(accounting.listFiscalPeriods(year.id).map(({ id }) => id)).toEqual([early.id, later.id]);
  expect(accounting.calendar.getCoverage(year.id)).toMatchObject({
    status: 'INCOMPLETE', totalDays: 365, uncoveredDays: 297,
    missingRanges: [
      { startDate: '2026-01-01', endDate: '2026-01-03' }, { startDate: '2026-03-13', endDate: '2026-12-31' },
    ],
  });
  expect(() => create('Boundary overlap', '2026-03-11', '2026-03-14')).toThrow(/overlap/i);
  expect(() => create('Outside', '2025-12-31', '2026-01-01')).toThrow(/outside/i);
  expect(() => create('Leap', '2026-02-29', '2026-02-29')).toThrow(/valid/i);
  expect(() => create(' later ', '2026-04-01', '2026-04-01')).toThrow(/name/i);
  expect(() => accounting.generateFiscalPeriods(year.id)).toThrow(/no existing periods/i);
  expect(() => accounting.calendar.updatePeriod(later.id, { startDate: '2026-03-11' })).toThrow(/overlap/i);
  expect(accounting.calendar.updatePeriod(later.id, { name: 'Renamed', endDate: '2026-03-13' }))
    .toMatchObject({ name: 'Renamed', endDate: '2026-03-13' });
  expect(accounting.calendar.deletePeriod(later.id)).toEqual({ ok: true });
  expect(accounting.listFiscalPeriods(year.id)).toEqual([early]);
  const leap = accounting.createFiscalYear({ name: 'Non-calendar leap year', startDate: '2023-12-15', endDate: '2024-03-03' });
  const generated = accounting.generateFiscalPeriods(leap.id);
  expect(generated.map((p) => [p.startDate, p.endDate])).toEqual([
    ['2023-12-15', '2023-12-31'], ['2024-01-01', '2024-01-31'], ['2024-02-01', '2024-02-29'], ['2024-03-01', '2024-03-03'],
  ]);
  expect(accounting.calendar.getCoverage(leap.id)).toMatchObject({ status: 'COMPLETE', coveredDays: 80, coveragePercentage: 100 });
  expect(() => accounting.generateFiscalPeriods(leap.id)).toThrow(/no existing periods/i);
});

it('preserves draft and approved journal assignments during period edits', () => {
  const { year, create } = custom2026();
  const period = create('Irregular', '2026-01-05', '2026-01-25');
  accounting.initializeAccountTemplate();
  accounting.updateAccountingSetting('journal.segregation_of_duties', 'false');
  const lines = [{ accountCode: '1110', debit: 100, credit: 0 }, { accountCode: '3100', debit: 0, credit: 100 }];
  const draft = journal('2026-01-10', '2026-01-10', year.id, period.id, lines);
  const approved = journal('2026-01-15', '2026-01-15', year.id, period.id, lines);
  expect(accounting.approveJournalEntry(approved.id, approved.version).status).toBe('approved');
  expect(() => accounting.calendar.updatePeriod(period.id, { startDate: '2026-01-11' })).toThrow(/journal entries/i);
  expect(() => accounting.calendar.updatePeriod(period.id, { endDate: '2026-01-14' })).toThrow(/journal entries/i);
  expect(() => accounting.calendar.deletePeriod(period.id)).toThrow(/referenced/i);
  accounting.calendar.updatePeriod(period.id, { startDate: '2026-01-08', endDate: '2026-01-20' });
  for (const entry of [draft, approved]) expect(accounting.getJournalEntry(entry.id).fiscalPeriodId).toBe(period.id);
});

it('posts the two 2026 boundary transactions and preserves their independent monetary totals and history', () => {
  const { year, create } = custom2026();
  const p1 = create('P1', '2026-01-01', '2026-01-15');
  const p2 = create('P2', '2026-01-16', '2026-02-28');
  const p3 = create('P3', '2026-03-01', '2026-06-30');
  expect(accounting.calendar.getCoverage(year.id).uncoveredDays).toBe(184);
  const p4 = create('P4', '2026-07-01', '2026-12-31');
  const coverage = accounting.calendar.getCoverage(year.id);
  expect(coverage).toMatchObject({ status: 'COMPLETE', totalDays: 365, coveredDays: 365, uncoveredDays: 0, coveragePercentage: 100, missingRanges: [] });
  expect(coverage.periods.map((p) => p.id)).toEqual([p1.id, p2.id, p3.id, p4.id]);

  accounting.initializeAccountTemplate();
  const movement = (creditAccount: string, amount: number) =>
    [{ accountCode: '1110', debit: amount, credit: 0 }, { accountCode: creditAccount, debit: 0, credit: amount }];
  const first = journal('2026-01-14', '2026-01-15', year.id, p1.id, movement('3100', 10_000_000));
  const second = journal('2026-01-17', '2026-01-16', year.id, p2.id, movement('4100', 1_000_000));
  const lockDraft = journal('2026-02-14', '2026-02-14', year.id, p2.id, movement('4100', 100));
  const firstPosted = accounting.postJournalEntry({ id: first.id });
  const secondPosted = accounting.postJournalEntry({ id: second.id });
  expect(firstPosted).toMatchObject({ fiscalPeriodId: p1.id, accountingEffectiveDate: '2026-01-15', postedAt: expect.stringMatching(/T.*Z$/) });
  expect(secondPosted).toMatchObject({ fiscalPeriodId: p2.id, accountingEffectiveDate: '2026-01-16', postedAt: expect.stringMatching(/T.*Z$/) });

  const movements = () => db.prepare(`
    SELECT SUM(l.debit_amount) AS debit, SUM(l.credit_amount) AS credit
    FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id WHERE j.status = 'posted'
  `).get();
  const journalHistory = () => db.prepare(`
    SELECT j.*, l.* FROM journal_entries j JOIN journal_entry_lines l ON l.journal_entry_id = j.id
    WHERE j.status = 'posted' ORDER BY j.id, l.line_number
  `).all();
  const before = journalHistory();
  expect(before).toHaveLength(4);
  expect(balance('1110')).toBe(11_000_000);
  expect(movements()).toEqual({ debit: 11_000_000, credit: 11_000_000 });
  expect(() => create('Overlap', '2026-01-15', '2026-01-16')).toThrow(/overlap/i);
  expect(() => accounting.calendar.updatePeriod(p1.id, { startDate: '2026-01-02' })).toThrow(/financial history/i);
  expect(() => db.prepare("UPDATE fiscal_periods SET start_date = '2026-01-02' WHERE id = ?").run(p1.id))
    .toThrow(/financial history/i);
  expect(accounting.calendar.updatePeriod(p1.id, { name: 'P1 renamed' }).name).toBe('P1 renamed');
  accounting.updatePeriodStatus({ id: p2.id, reason: 'Month lock' }, 'locked');
  expect(() => accounting.postJournalEntry({ id: lockDraft.id })).toThrow(/locked/i);
  expect(() => accounting.calendar.deletePeriod(p1.id)).toThrow(/referenced/i);
  expect(accounting.calendar.getCoverage(year.id)).toMatchObject({ status: 'COMPLETE', coveredDays: 365 });
  expect(journalHistory()).toEqual(before);
  expect(balance('1110')).toBe(11_000_000);
  expect(movements()).toEqual({ debit: 11_000_000, credit: 11_000_000 });
});

it('enforces period lifecycle, fiscal year closure, custom reversals and uncovered dates', () => {
  const { year, create } = custom2026();
  const first = create('First', '2026-01-02', '2026-01-14');
  const second = create('Second', '2026-01-16', '2026-02-14');
  const unused = create('Unused', '2026-03-01', '2026-03-05');
  accounting.initializeAccountTemplate();
  const lines = [{ accountCode: '1110', debit: 200, credit: 0 }, { accountCode: '3100', debit: 0, credit: 200 }];
  const original = accounting.postJournalEntry({ id: journal('2026-01-08', '2026-01-08', year.id, first.id, lines).id });
  const draft = journal('2026-02-14', '2026-02-14', year.id, second.id, lines);
  const reverse = (effectiveDate: string) => accounting.reverseJournalEntry({ id: original.id, effectiveDate, reason: 'Correction' });
  expect(() => reverse('2026-01-07')).toThrow(/precede/i);
  for (const date of ['2026-01-15', '2027-01-01']) {
    expect(() => reverse(date)).toThrow(/no accounting period/i);
    expect(() => journal(date, date, year.id, first.id, lines)).toThrow(/no accounting period/i);
  }
  expect(() => accounting.updatePeriodStatus({ id: second.id }, 'locked')).toThrow(/reason/i);
  accounting.updatePeriodStatus({ id: second.id, reason: 'Lock' }, 'locked');
  expect(() => accounting.calendar.updatePeriod(second.id, { name: 'New name' })).toThrow(/only open/i);
  expect(() => accounting.calendar.deletePeriod(second.id)).toThrow(/only open/i);
  expect(() => accounting.postJournalEntry({ id: draft.id })).toThrow(/posting is prohibited/i);
  expect(() => reverse('2026-01-20')).toThrow(/posting is prohibited/i);
  const revoke = (code: string) => db.prepare('DELETE FROM role_permissions WHERE permission_id = (SELECT id FROM permissions WHERE code = ?)').run(code);
  const grant = (code: string) => db.prepare(`
    INSERT INTO role_permissions SELECT r.id, p.id, 'today' FROM roles r, permissions p
    WHERE r.name = 'Administrator' AND p.code = ?
  `).run(code);
  revoke('periods.unlock');
  expect(() => accounting.updatePeriodStatus({ id: second.id, reason: 'Unlock' }, 'open')).toThrow(/permission/i);
  grant('periods.unlock');
  accounting.updatePeriodStatus({ id: second.id, reason: 'Unlock' }, 'open');
  const count = () => db.prepare('SELECT COUNT(*) FROM journal_entries').pluck().get();
  const beforeClose = count();
  accounting.updatePeriodStatus({ id: second.id, reason: 'Close' }, 'closed');
  expect(count()).toBe(beforeClose);
  expect(() => accounting.postJournalEntry({ id: draft.id })).toThrow(/posting is prohibited/i);
  expect(() => accounting.calendar.updatePeriod(second.id, { name: 'New name' })).toThrow(/only open/i);
  expect(() => accounting.calendar.deletePeriod(second.id)).toThrow(/only open/i);
  revoke('periods.reopen');
  expect(() => accounting.updatePeriodStatus({ id: second.id, reason: 'Reopen' }, 'open')).toThrow(/permission/i);
  grant('periods.reopen');
  accounting.updatePeriodStatus({ id: second.id, reason: 'Reopen' }, 'open');
  accounting.updatePeriodStatus({ id: unused.id, reason: 'Lock unused period' }, 'locked');
  accounting.updatePeriodStatus({ id: unused.id, reason: 'Unlock unused period' }, 'open');
  expect(() => accounting.calendar.deletePeriod(unused.id)).toThrow(/lifecycle history/i);
  db.prepare("UPDATE fiscal_years SET status = 'closed' WHERE id = ?").run(year.id);
  expect(() => accounting.postJournalEntry({ id: draft.id })).toThrow(/posting is prohibited/i);
  expect(() => reverse('2026-01-20')).toThrow(/posting is prohibited/i);
  db.prepare("UPDATE fiscal_years SET status = 'open' WHERE id = ?").run(year.id);
  expect(accounting.postJournalEntry({ id: draft.id }).fiscalPeriodId).toBe(second.id);
  expect(reverse('2026-01-20')).toMatchObject({
    status: 'posted', fiscalPeriodId: second.id, accountingEffectiveDate: '2026-01-20', reversalOfId: original.id,
  });
  expect(accounting.getJournalEntry(original.id)).toEqual(original);
  expect(db.prepare('SELECT reason FROM audit_logs WHERE entity_id = ? ORDER BY rowid').pluck().all(second.id))
    .toEqual([null, 'Lock', 'Unlock', 'Close', 'Reopen']);
});

it('records calendar actor and snapshots and rolls back every calendar write when auditing fails', () => {
  const { year, create } = custom2026();
  const period = create('Original', '2026-01-01', '2026-01-12');
  const audit = db.prepare<[string], { user_id: string; action: string; entity_id: string; previous_values: string | null; new_values: string | null; result: string; timestamp: string }>(
    'SELECT user_id, action, entity_id, previous_values, new_values, result, timestamp FROM audit_logs WHERE entity_id = ? ORDER BY rowid',
  );
  const baseline = audit.all(period.id);
  db.exec("CREATE TRIGGER reject_calendar_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END;");
  expect(() => create('New', '2026-01-13', '2026-01-31')).toThrow(/audit unavailable/i);
  expect(() => accounting.calendar.updatePeriod(period.id, { name: 'Changed' })).toThrow(/audit unavailable/i);
  expect(() => accounting.calendar.deletePeriod(period.id)).toThrow(/audit unavailable/i);
  expect(() => accounting.updateFiscalYear(year.id, { name: 'Changed year' })).toThrow(/audit unavailable/i);
  expect(() => accounting.updatePeriodStatus({ id: period.id, reason: 'Lock', }, 'locked')).toThrow(/audit unavailable/i);
  expect(accounting.getFiscalYear(year.id)).toEqual(year);
  expect(accounting.listFiscalPeriods(year.id)).toEqual([period]);
  expect(audit.all(period.id)).toEqual(baseline);
  db.exec('DROP TRIGGER reject_calendar_audit');
  accounting.calendar.updatePeriod(period.id, { name: 'Changed' });
  accounting.calendar.deletePeriod(period.id);
  const events = audit.all(period.id);
  expect(events.map((event) => event.action)).toEqual(['period_create', 'period_update', 'period_delete']);
  for (const event of events) expect(event).toMatchObject({
    user_id: 'admin', entity_id: period.id, result: 'success', timestamp: expect.stringMatching(/T.*Z$/),
  });
  expect(events[0]?.previous_values).toBeNull();
  expect(JSON.parse(events[1]?.previous_values ?? '')).toMatchObject({ name: 'Original' });
  expect(JSON.parse(events[1]?.new_values ?? '')).toMatchObject({ name: 'Changed' });
  expect(JSON.parse(events[2]?.previous_values ?? '')).toMatchObject({ name: 'Changed' });
  expect(events[2]?.new_values).toBeNull();
});
