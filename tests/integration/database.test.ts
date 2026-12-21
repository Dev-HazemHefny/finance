/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { seedFoundation } from '../../src/main/bootstrap/seed';
import { closeDatabase, openDatabase } from '../../src/main/core/database/connection';
import { runMigrations } from '../../src/main/core/database/migrationRunner';

jest.mock('electron', () => ({ app: { getPath: jest.fn() } }));

const root = path.resolve(__dirname, '../../migrations');
let directory: string;
let filename: string;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'accounting-db-'));
  filename = path.join(directory, 'db', 'accounting.sqlite');
});

afterEach(() => {
  closeDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
});

it('enforces durable WAL, foreign keys, and timeout on the production connection', () => {
  const db = openDatabase(filename);
  expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
  expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
  expect(db.pragma('synchronous', { simple: true })).toBe(2);
  runMigrations(db, root);
  expect(() => db.prepare('INSERT INTO user_roles VALUES (?, ?, ?)').run('missing', 'missing', 'today'))
    .toThrow(/FOREIGN KEY/);
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('applies pending migrations in order and seeds without replacing existing data', () => {
  let db = openDatabase(filename);
  const priorRelease = path.join(directory, 'previous');
  fs.mkdirSync(priorRelease);
  fs.copyFileSync(path.join(root, '0001__initial_schema.sql'), path.join(priorRelease, '0001__initial_schema.sql'));
  expect(runMigrations(db, priorRelease)).toEqual(['0001__initial_schema.sql']);
  seedFoundation(db);
  const original = db.prepare('SELECT id FROM companies').pluck().get();
  db.prepare('UPDATE companies SET name_en = ?').run('Existing company');
  db.exec(`
    INSERT INTO accounts (id, code, name_ar, name_en, account_type, normal_balance, created_at, updated_at)
    VALUES ('cash', '100', 'Cash', 'Cash', 'assets', 'debit', '2026-01-01', '2026-01-01');
    INSERT INTO users (id, username, password_hash, salt, created_at, updated_at)
    VALUES ('author', 'fixture', 'fixture', 'fixture', '2026-01-01', '2026-01-01');
    INSERT INTO fiscal_years (id, name, start_date, end_date, created_at, updated_at)
    VALUES ('year', '2026', '2026-01-01', '2026-12-31', '2026-01-01', '2026-01-01');
    INSERT INTO fiscal_periods (id, fiscal_year_id, name, start_date, end_date, created_at, updated_at)
    VALUES ('period', 'year', 'January', '2026-01-01', '2026-01-31', '2026-01-01', '2026-01-01');
    INSERT INTO journal_entries (id, entry_number, entry_date, posting_date, fiscal_year_id,
      fiscal_period_id, entry_type, created_by_id, created_at)
    VALUES ('entry', 'JV-1', '2026-01-01', '2026-01-01', 'year', 'period', 'manual', 'author', '2026-01-01');
  `);
  const insertLine = db.prepare(`
    INSERT INTO journal_entry_lines (id, journal_entry_id, line_number, account_id, debit_amount, credit_amount, created_at)
    VALUES (?, 'entry', ?, 'cash', ?, ?, '2026-01-01')
  `);
  insertLine.run('line-1', 1, 350, 0);
  insertLine.run('line-2', 2, 0, 350);
  expect(() => insertLine.run('line-3', 3, 350, 350)).toThrow(/CHECK constraint failed/);
  db.prepare('UPDATE settings SET value = ? WHERE key = ?').run('dark', 'app.theme');
  closeDatabase();

  db = openDatabase(filename);
  expect(runMigrations(db, root)).toEqual([
    '0002__authorization_indexes.sql',
    '0003__accounting_engine_hardening.sql',
    '0004__posting_invariants.sql',
    '0005__fiscal_calendar_protections.sql',
    '0006__chart_of_accounts_integrity.sql',
    '0007__historical_reference_retention.sql',
  ]);
  expect(runMigrations(db, root)).toEqual([]);
  seedFoundation(db);
  expect(db.prepare('SELECT id, name_en FROM companies').all()).toEqual([{ id: original, name_en: 'Existing company' }]);
  expect(db.prepare("SELECT value FROM settings WHERE key = 'app.theme'").pluck().get()).toBe('dark');
  expect(db.prepare('SELECT debit_amount, credit_amount FROM journal_entry_lines ORDER BY line_number').all())
    .toEqual([{ debit_amount: 350, credit_amount: 0 }, { debit_amount: 0, credit_amount: 350 }]);
  expect(db.prepare('SELECT COUNT(*) FROM roles').pluck().get()).toBe(5);
  expect(db.prepare('SELECT COUNT(*) FROM permissions').pluck().get()).toBeGreaterThan(10);
  expect(db.prepare(`
    SELECT COUNT(*) FROM role_permissions rp
    JOIN roles r ON r.id = rp.role_id
    WHERE r.name = 'Administrator'
  `).pluck().get()).toBe(db.prepare('SELECT COUNT(*) FROM permissions').pluck().get());
  expect(db.prepare('SELECT filename FROM schema_migrations ORDER BY filename').pluck().all()).toEqual([
    '0001__initial_schema.sql', '0002__authorization_indexes.sql', '0003__accounting_engine_hardening.sql',
    '0004__posting_invariants.sql',
    '0005__fiscal_calendar_protections.sql',
    '0006__chart_of_accounts_integrity.sql',
    '0007__historical_reference_retention.sql',
  ]);
  expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  expect(() => runMigrations(db, priorRelease)).toThrow('migration history');
});

it('rolls back failed migrations and refuses empty migration directories', () => {
  const db = openDatabase(filename);
  const resources = path.join(directory, 'migrations');
  fs.mkdirSync(resources);
  expect(() => runMigrations(db, resources)).toThrow('missing SQLite migration files');
  fs.copyFileSync(path.join(root, '0001__initial_schema.sql'), path.join(resources, '0001__initial_schema.sql'));
  fs.writeFileSync(path.join(resources, '0002__fail.sql'), 'CREATE TABLE pending (id INTEGER); INSERT INTO missing VALUES (1);');
  expect(() => runMigrations(db, resources)).toThrow('no such table');
  expect(db.prepare("SELECT name FROM sqlite_master WHERE name IN ('pending', 'schema_migrations', 'users')").all()).toEqual([]);
});

function migrateThrough(version: number) {
  const staged = path.join(directory, 'staged');
  fs.mkdirSync(staged);
  for (const entry of fs.readdirSync(root).filter((name) => Number(name.slice(0, 4)) <= version)) {
    fs.copyFileSync(path.join(root, entry), path.join(staged, entry));
  }
  const db = openDatabase(filename);
  runMigrations(db, staged);
  return db;
}

function insertHistoricalFixture(db: ReturnType<typeof openDatabase>, entryDate = '2024-02-29', withSubsidiaries = false) {
  db.exec(`
    INSERT INTO users (id, username, password_hash, salt, created_at, updated_at)
    VALUES ('creator', 'creator', 'fixture', 'fixture', '2024-02-29', '2024-02-29'),
           ('fiscal-actor', 'fiscal-actor', 'fixture', 'fixture', '2024-02-29', '2024-02-29');
    INSERT INTO fiscal_years (id, name, start_date, end_date, created_by_id, created_at, updated_at)
    VALUES ('retention-year', '2024', '2024-01-01', '2024-12-31', 'fiscal-actor', '2024-01-01', '2024-01-01');
    INSERT INTO fiscal_periods (id, fiscal_year_id, name, sequence, start_date, end_date, created_at, updated_at)
    VALUES ('retention-period', 'retention-year', 'February', 1, '2024-02-01', '2024-02-29', '2024-01-01', '2024-01-01');
    INSERT INTO accounts (id, code, name_en, name_ar, account_type, subtype, normal_balance, is_posting, created_at, updated_at)
    VALUES ('retention-account', '0998', 'Cash', 'Cash', 'assets', 'cash', 'debit', 1, '2024-01-01', '2024-01-01');
  `);
  db.prepare(`
    INSERT INTO journal_entries (id, entry_number, entry_date, posting_date, effective_date, fiscal_year_id,
      fiscal_period_id, entry_type, created_by_id, created_at, updated_at, total_debit, total_credit)
    VALUES ('retention-journal', 'RET-1', ?, '2024-02-29', '2024-02-29', 'retention-year', 'retention-period',
      'general', 'creator', '2024-02-29', '2024-02-29', 900000000000007, 900000000000007)
  `).run(entryDate);
  db.exec(`
    INSERT INTO journal_entry_lines
      (id, journal_entry_id, line_number, account_id, debit_amount, credit_amount, created_at)
    VALUES ('retention-debit', 'retention-journal', 1, 'retention-account', 900000000000007, 0, '2024-02-29'),
           ('retention-credit', 'retention-journal', 2, 'retention-account', 0, 900000000000007, '2024-02-29');
  `);
  if (withSubsidiaries) db.exec(`
    INSERT INTO accounts (id, code, name_en, name_ar, account_type, subtype, normal_balance, is_posting,
      is_control_account, control_account_category, created_at, updated_at)
    VALUES ('legacy-ar', '0996', 'Receivables', 'Receivables', 'assets', 'accounts_receivable', 'debit', 1,
             1, 'accounts_receivable', '2024-01-01', '2024-01-01'),
           ('legacy-ap', '0997', 'Payables', 'Payables', 'liabilities', 'accounts_payable', 'credit', 1,
             1, 'accounts_payable', '2024-01-01', '2024-01-01');
    INSERT INTO customers (id, code, name, receivable_control_account_id, created_at, updated_at)
    VALUES ('legacy-customer', 'C-1', 'Customer', 'legacy-ar', '2024-01-01', '2024-01-01');
    INSERT INTO suppliers (id, code, name, payable_control_account_id, created_at, updated_at)
    VALUES ('legacy-supplier', 'S-1', 'Supplier', 'legacy-ap', '2024-01-01', '2024-01-01');
    UPDATE journal_entry_lines SET account_id = 'legacy-ar', customer_id = 'legacy-customer' WHERE id = 'retention-debit';
    UPDATE journal_entry_lines SET account_id = 'legacy-ap', supplier_id = 'legacy-supplier' WHERE id = 'retention-credit';
  `);
  db.exec(`
    UPDATE journal_entries SET status = 'posted', posted_at = '2024-03-01T00:00:00Z', posted_by_id = 'creator'
    WHERE id = 'retention-journal';
    INSERT INTO audit_logs (id, user_id, action, module, entity_type, entity_id, timestamp, result, created_at)
    VALUES ('retention-audit', 'creator', 'journal_post', 'journal_entries', 'journal_entry',
      'retention-journal', '2024-03-01', 'success', '2024-03-01');
  `);
}

it.each([3, 4, 5, 6])('preserves exact financial and authorization records when upgrading from migration %i', (version) => {
  let db = migrateThrough(version);
  seedFoundation(db);
  insertHistoricalFixture(db);
  db.exec(`
    DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE name = 'Administrator')
      AND permission_id = (SELECT id FROM permissions WHERE code = 'accounts.view');
    UPDATE settings SET value = 'dark' WHERE key = 'app.theme';
  `);
  function snapshot() {
    return ['journal_entries', 'journal_entry_lines', 'audit_logs', 'fiscal_years', 'fiscal_periods',
      'users', 'roles', 'role_permissions', 'settings', 'accounting_settings']
      .map((table) => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').safeIntegers().all());
  }
  const before = snapshot();
  closeDatabase();
  db = openDatabase(filename);
  expect(runMigrations(db, root)).toHaveLength(7 - version);
  seedFoundation(db);
  expect(snapshot()).toEqual(before);
  expect(runMigrations(db, root)).toEqual([]);
  expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  expect(db.pragma('foreign_key_check')).toEqual([]);
  expect(() => db.prepare("DELETE FROM users WHERE id = 'fiscal-actor'").run()).toThrow(/must be retained/);
  db.prepare("UPDATE users SET status = 'inactive' WHERE id IN ('fiscal-actor', 'creator')").run();
  expect(db.prepare('SELECT created_by_id FROM fiscal_years').pluck().get()).toBe('fiscal-actor');
  expect(db.prepare('SELECT posted_by_id FROM journal_entries').pluck().get()).toBe('creator');
  expect(() => db.prepare("UPDATE audit_logs SET result = 'failure' WHERE id = 'retention-audit'").run()).toThrow(/append.only/i);
  expect(() => db.prepare("DELETE FROM audit_logs WHERE id = 'retention-audit'").run()).toThrow(/append.only/i);
});

it('retains valid historical subsidiary references and allows deactivation', () => {
  const db = migrateThrough(3);
  insertHistoricalFixture(db, '2024-02-29', true);
  runMigrations(db, root);
  expect(() => db.prepare("UPDATE customers SET receivable_control_account_id = 'retention-account'").run())
    .toThrow(/assignments must be retained/);
  expect(() => db.prepare("UPDATE suppliers SET payable_control_account_id = 'retention-account'").run())
    .toThrow(/assignments must be retained/);
  expect(() => db.prepare("DELETE FROM customers WHERE id = 'legacy-customer'").run()).toThrow(/immutable/i);
  expect(() => db.prepare("DELETE FROM suppliers WHERE id = 'legacy-supplier'").run()).toThrow(/immutable/i);
  db.exec("UPDATE customers SET is_active = 0; UPDATE suppliers SET is_active = 0;");
  expect(db.prepare("SELECT customer_id, account_id FROM journal_entry_lines WHERE id = 'retention-debit'").get())
    .toEqual({ customer_id: 'legacy-customer', account_id: 'legacy-ar' });
  expect(db.prepare("SELECT supplier_id, account_id FROM journal_entry_lines WHERE id = 'retention-credit'").get())
    .toEqual({ supplier_id: 'legacy-supplier', account_id: 'legacy-ap' });
});

it('rolls back the upgrade for an invalid legacy financial date and preserves the diagnostic row', () => {
  const db = migrateThrough(3);
  insertHistoricalFixture(db, '2024-02-30');
  expect(() => runMigrations(db, root)).toThrow(/financial_history_requires_review/);
  expect(db.prepare('SELECT entry_date, status, total_debit FROM journal_entries').get()).toEqual({
    entry_date: '2024-02-30', status: 'posted', total_debit: 900000000000007,
  });
  expect(db.prepare('SELECT COUNT(*) FROM schema_migrations').pluck().get()).toBe(3);
  expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'journal_entries_validate_calendar_insert'").get()).toBeUndefined();
});

it('validates draft calendar assignment at the SQLite boundary without affecting posted history', () => {
  const db = openDatabase(filename);
  runMigrations(db, root);
  insertHistoricalFixture(db);
  const create = db.prepare(`
    INSERT INTO journal_entries (id, entry_number, entry_date, posting_date, effective_date, fiscal_year_id,
      fiscal_period_id, entry_type, created_by_id, created_at, updated_at)
    VALUES ('new-draft', 'DRAFT-1', ?, ?, ?, 'retention-year', 'retention-period',
      'general', 'creator', '2024-02-29', '2024-02-29')
  `);
  expect(() => create.run('2024-02-30', '2024-02-29', '2024-02-29')).toThrow(/Journal dates/);
  expect(() => create.run('2024-02-29', '2024-02-30', '2024-02-29')).toThrow(/Journal dates/);
  expect(() => create.run('2024-02-29', '2024-03-01', '2024-03-01')).toThrow(/Journal dates/);
  expect(() => create.run('2024-02-29', '2024-02-29', '2024-02-29')).not.toThrow();
  expect(() => db.prepare("UPDATE journal_entries SET effective_date = '2024-03-01' WHERE id = 'new-draft'").run())
    .toThrow(/Journal dates/);
  expect(() => db.prepare("UPDATE journal_entries SET total_debit = 0 WHERE id = 'retention-journal'").run()).toThrow(/immutable/i);
});

it('recovers the committed ledger and rolls back a terminated writer and a failed commit', () => {
  let db = openDatabase(filename);
  runMigrations(db, root);
  insertHistoricalFixture(db);
  closeDatabase();
  const child = spawnSync(process.execPath, ['-e', `
    const Database = require('better-sqlite3');
    const db = new Database(process.argv[1]);
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL');
    db.pragma('foreign_keys = ON');
    db.pragma('cache_size = 4');
    db.exec('BEGIN IMMEDIATE');
    const insert = db.prepare(
      "INSERT INTO settings (id, key, value, type, updated_at) VALUES (?, ?, ?, 'string', 'today')"
    );
    for (let i = 0; i < 100; i++) insert.run('interrupted-' + i, 'interrupted-' + i, 'x'.repeat(4096));
    process.kill(process.pid, 'SIGKILL');
  `, filename], { cwd: path.resolve(__dirname, '../..'), timeout: 10000 });
  expect(child.error).toBeUndefined();
  expect(child.stderr.toString()).toBe('');
  expect(child.signal === 'SIGKILL' || (process.platform === 'win32' && child.status === 1)).toBe(true);
  db = openDatabase(filename);
  expect(db.prepare("SELECT COUNT(*) FROM settings WHERE key LIKE 'interrupted-%'").pluck().get()).toBe(0);
  expect(db.prepare('SELECT total_debit FROM journal_entries').safeIntegers().pluck().get()).toBe(900000000000007n);

  const commit = db.transaction(() => {
    db.pragma('defer_foreign_keys = ON');
    db.prepare("INSERT INTO user_roles (user_id, role_id, created_at) VALUES ('missing-user', 'missing-role', 'today')").run();
  });
  expect(() => commit.immediate()).toThrow(/FOREIGN KEY/);
  expect(db.inTransaction).toBe(false);
  expect(db.prepare('SELECT COUNT(*) FROM user_roles').pluck().get()).toBe(0);
  expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('checks legacy chart metadata before migration and derives levels from valid links', () => {
  const db = openDatabase(filename);
  const prior = path.join(directory, 'before-chart-migration');
  fs.mkdirSync(prior);
  for (const entry of fs.readdirSync(root).filter((name) => /^000[1-5]__/.test(name))) {
    fs.copyFileSync(path.join(root, entry), path.join(prior, entry));
  }
  runMigrations(db, prior);
  db.exec(`
    INSERT INTO account_report_groups (id, code, name_ar, name_en, statement_type, section, created_at, updated_at)
    VALUES ('legacy-group', 'LEGACY', 'تصنيف', 'Legacy group', 'income_statement', 'revenue', 'today', 'today');
    INSERT INTO accounts (id, code, name_ar, name_en, account_type, normal_balance, is_posting, created_at, updated_at)
    VALUES ('legacy-root', '0001', 'أصل', 'Custom root', 'assets', 'debit', 0, 'today', 'today');
    INSERT INTO accounts (id, code, name_ar, name_en, parent_id, account_type, subtype, normal_balance, report_group_id, level, created_at, updated_at)
    VALUES ('legacy-child', '0002', 'أصل مقابل', 'Custom contra asset', 'legacy-root', 'assets', 'contra_assets', 'credit', 'legacy-group', 42, 'today', 'today');
    INSERT INTO accounts (id, code, name_ar, name_en, account_type, subtype, normal_balance, created_at, updated_at)
    VALUES ('legacy-cash', '0003', 'نقدية', 'Custom cash', 'assets', 'cash', 'debit', 'today', 'today');
    INSERT INTO users (id, username, password_hash, salt, created_at, updated_at)
    VALUES ('legacy-author', 'author', 'hash', 'salt', 'today', 'today');
    INSERT INTO fiscal_years (id, name, start_date, end_date, created_at, updated_at)
    VALUES ('legacy-year', '2026', '2026-01-01', '2026-12-31', 'today', 'today');
    INSERT INTO fiscal_periods (id, fiscal_year_id, name, sequence, start_date, end_date, created_at, updated_at)
    VALUES ('legacy-period', 'legacy-year', 'Jan', 1, '2026-01-01', '2026-01-31', 'today', 'today');
    INSERT INTO journal_entries (id, entry_number, entry_date, posting_date, effective_date, fiscal_year_id, fiscal_period_id,
      entry_type, created_by_id, created_at, updated_at, total_debit, total_credit)
    VALUES ('legacy-journal', 'JV-001', '2026-01-02', '2026-01-02', '2026-01-02', 'legacy-year', 'legacy-period',
      'general', 'legacy-author', 'today', 'today', 123456, 123456);
    INSERT INTO journal_entry_lines (id, journal_entry_id, line_number, account_id, debit_amount, credit_amount, created_at)
    VALUES ('line-a', 'legacy-journal', 1, 'legacy-cash', 123456, 0, 'today'),
           ('line-b', 'legacy-journal', 2, 'legacy-child', 0, 123456, 'today');
    UPDATE journal_entries SET status = 'posted' WHERE id = 'legacy-journal';
  `);
  expect(() => runMigrations(db, root)).toThrow(/chart_requires_accounting_review/);
  expect(db.prepare("SELECT level FROM accounts WHERE id = 'legacy-child'").pluck().get()).toBe(42);
  expect(db.prepare('SELECT COUNT(*) FROM schema_migrations').pluck().get()).toBe(5);
  db.prepare("UPDATE account_report_groups SET statement_type = 'balance_sheet', section = 'assets' WHERE id = 'legacy-group'").run();
  expect(runMigrations(db, root)).toEqual(['0006__chart_of_accounts_integrity.sql', '0007__historical_reference_retention.sql']);
  expect(db.prepare("SELECT code, parent_id, name_en, subtype, normal_balance, report_group_id, level FROM accounts WHERE id = 'legacy-child'").get())
    .toEqual({ code: '0002', parent_id: 'legacy-root', name_en: 'Custom contra asset', subtype: 'contra_assets',
      normal_balance: 'credit', report_group_id: 'legacy-group', level: 1 });
  expect(db.prepare(`
    SELECT l.account_id, l.debit_amount, l.credit_amount, j.status
    FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id ORDER BY l.line_number
  `).all()).toEqual([
    { account_id: 'legacy-cash', debit_amount: 123456, credit_amount: 0, status: 'posted' },
    { account_id: 'legacy-child', debit_amount: 0, credit_amount: 123456, status: 'posted' },
  ]);
  expect(() => db.prepare("UPDATE accounts SET report_group_id = 'chart-revenue' WHERE id = 'legacy-child'").run()).toThrow(/report group/i);
  expect(() => db.prepare("UPDATE account_report_groups SET section = 'revenue' WHERE id = 'legacy-group'").run()).toThrow(/classification cannot change/i);
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('rolls back seed writes together on failure', () => {
  const db = openDatabase(filename);
  runMigrations(db, root);
  db.exec("CREATE TRIGGER block_seed BEFORE INSERT ON companies BEGIN SELECT RAISE(ABORT, 'blocked'); END;");
  expect(() => seedFoundation(db)).toThrow('blocked');
  expect(db.prepare('SELECT COUNT(*) FROM roles').pluck().get()).toBe(0);
  expect(db.prepare('SELECT COUNT(*) FROM settings').pluck().get()).toBe(0);
});

it('enforces accounting invariants at the SQL layer', () => {
  const db = openDatabase(filename);
  runMigrations(db, root);
  seedFoundation(db);
  const timestamp = '2026-01-01T00:00:00.000Z';
  db.exec(`
    INSERT INTO users (id, username, password_hash, salt, created_at, updated_at)
    VALUES ('author', 'author', 'hash', 'salt', '${timestamp}', '${timestamp}');
    INSERT INTO accounts (
      id, code, name_ar, name_en, account_type, subtype, normal_balance,
      is_posting, created_at, updated_at
    ) VALUES (
      'summary', '1000', 'الأصول', 'Assets', 'assets', 'current_assets',
      'debit', 0, '${timestamp}', '${timestamp}'
    );
    INSERT INTO accounts (
      id, code, name_ar, name_en, parent_id, account_type, subtype,
      normal_balance, is_posting, created_at, updated_at
    ) VALUES (
      'cash', '1110', 'النقدية', 'Cash', 'summary', 'assets', 'cash',
      'debit', 1, '${timestamp}', '${timestamp}'
    );
    INSERT INTO accounts (
      id, code, name_ar, name_en, parent_id, account_type, subtype,
      normal_balance, is_posting, created_at, updated_at
    ) VALUES (
      'summary-two', '1100', 'الأصول المتداولة', 'Current Assets', 'summary',
      'assets', 'current_assets', 'debit', 0, '${timestamp}', '${timestamp}'
    );
    INSERT INTO fiscal_years (
      id, name, start_date, end_date, created_at, updated_at
    ) VALUES (
      'year', 'FY 2026', '2026-01-01', '2026-12-31', '${timestamp}', '${timestamp}'
    );
    INSERT INTO fiscal_periods (
      id, fiscal_year_id, name, sequence, start_date, end_date, created_at, updated_at
    ) VALUES (
      'period', 'year', 'January', 1, '2026-01-01', '2026-01-31', '${timestamp}', '${timestamp}'
    );
  `);

  expect(() => db.prepare(`
    INSERT INTO fiscal_years (id, name, start_date, end_date, created_at, updated_at)
    VALUES ('overlap', 'FY overlap', '2026-06-01', '2027-05-31', ?, ?)
  `).run(timestamp, timestamp)).toThrow(/overlap/i);
  expect(() => db.prepare(`
    INSERT INTO fiscal_periods (
      id, fiscal_year_id, name, sequence, start_date, end_date, created_at, updated_at
    ) VALUES ('overlap-period', 'year', 'Overlap', 2, '2026-01-15', '2026-02-15', ?, ?)
  `).run(timestamp, timestamp)).toThrow(/overlap/i);
  expect(() => db.prepare('UPDATE accounts SET parent_id = ? WHERE id = ?').run('summary-two', 'summary'))
    .toThrow(/circular/i);
  expect(() => db.prepare('UPDATE accounts SET is_posting = 1 WHERE id = ?').run('summary'))
    .toThrow(/children/i);

  db.prepare(`
    INSERT INTO journal_entries (
      id, entry_number, entry_date, posting_date, effective_date, fiscal_year_id,
      fiscal_period_id, entry_type, status, created_by_id, created_at,
      total_debit, total_credit, updated_at
    ) VALUES (
      'draft', 'DRAFT-1', '2026-01-01', '2026-01-01', '2026-01-01',
      'year', 'period', 'general', 'draft', 'author', ?, 100, 50, ?
    )
  `).run(timestamp, timestamp);
  const insertLine = db.prepare(`
    INSERT INTO journal_entry_lines (
      id, journal_entry_id, line_number, account_id, debit_amount, credit_amount, created_at
    ) VALUES (?, 'draft', ?, 'cash', ?, ?, ?)
  `);
  insertLine.run('draft-line-1', 1, 100, 0, timestamp);
  insertLine.run('draft-line-2', 2, 0, 100, timestamp);
  expect(() => insertLine.run('duplicate-line', 1, 100, 0, timestamp)).toThrow(/UNIQUE/i);

  db.prepare(`
    UPDATE journal_entries SET total_debit = 100, total_credit = 100
    WHERE id = 'draft'
  `).run();
  db.prepare("UPDATE journal_entries SET status = 'posted' WHERE id = 'draft'").run();
  expect(() => db.prepare('UPDATE journal_entries SET description = ? WHERE id = ?').run('tampered', 'draft'))
    .toThrow(/immutable/i);
  expect(() => db.prepare('UPDATE journal_entry_lines SET debit_amount = debit_amount + 1 WHERE id = ?').run('draft-line-1'))
    .toThrow(/immutable/i);
  expect(() => db.prepare('UPDATE accounts SET is_posting = 0 WHERE id = ?').run('cash'))
    .toThrow(/financial history/i);
  expect(() => db.prepare('INSERT INTO journal_entries (id, entry_number, entry_date, posting_date, effective_date, fiscal_year_id, fiscal_period_id, entry_type, status, created_by_id, created_at, total_debit, total_credit, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'direct-posted', 'JV-direct', '2026-01-01', '2026-01-01', '2026-01-01',
    'year', 'period', 'general', 'posted', 'author', timestamp, 100, 100, timestamp,
  )).toThrow(/posting workflow/i);
  db.prepare(`
    INSERT INTO audit_logs (
      id, user_id, action, module, entity_type, entity_id, timestamp, result, created_at
    ) VALUES ('audit', 'author', 'test', 'test', 'test', 'test', ?, 'success', ?)
  `).run(timestamp, timestamp);
  expect(() => db.prepare('UPDATE audit_logs SET action = ? WHERE id = ?').run('tampered', 'audit'))
    .toThrow(/append-only/i);
});


it('validates new fiscal calendar dates in SQLite while leaving legacy rows intact during upgrade', () => {
  const db = openDatabase(filename);
  const v4 = path.join(directory, 'v4');
  fs.mkdirSync(v4);
  for (const migration of fs.readdirSync(root).filter((file) => /^000[1-4]__/.test(file))) {
    fs.copyFileSync(path.join(root, migration), path.join(v4, migration));
  }
  runMigrations(db, v4);
  const writeYear = db.prepare(`
    INSERT INTO fiscal_years (id, name, start_date, end_date, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'now', 'now')
  `);
  writeYear.run('legacy', 'Legacy', '2020-02-30', '2020-06-01');
  runMigrations(db, root);
  expect(db.prepare("SELECT start_date FROM fiscal_years WHERE id = 'legacy'").pluck().get()).toBe('2020-02-30');
  expect(() => writeYear.run('invalid', 'Invalid', '2026-02-29', '2026-04-01')).toThrow(/calendar dates/i);
  writeYear.run('leap', 'Leap', '2024-02-29', '2024-04-01');
  const writePeriod = db.prepare(`
    INSERT INTO fiscal_periods (id, fiscal_year_id, name, start_date, end_date, created_at, updated_at)
    VALUES ('period', 'leap', 'Custom', ?, ?, 'now', 'now')
  `);
  expect(() => writePeriod.run('2024-02-30', '2024-03-05')).toThrow(/calendar dates/i);
  writePeriod.run('2024-02-29', '2024-03-05');
  expect(() => db.prepare("UPDATE fiscal_periods SET end_date = '2024-02-31' WHERE id = 'period'").run()).toThrow(/calendar dates/i);
  expect(() => db.prepare("UPDATE fiscal_years SET start_date = '2024-02-30' WHERE id = 'leap'").run()).toThrow(/calendar dates/i);
});

it('seeds explicit period deletion grants without restoring revoked permissions or changing custom grants', () => {
  const db = openDatabase(filename);
  runMigrations(db, root);
  seedFoundation(db);
  db.exec(`
    DELETE FROM permissions WHERE code = 'periods.delete';
    DELETE FROM role_permissions
      WHERE role_id = (SELECT id FROM roles WHERE name = 'Financial Manager')
        AND permission_id = (SELECT id FROM permissions WHERE code = 'periods.update');
    INSERT INTO role_permissions SELECT r.id, p.id, 'today' FROM roles r, permissions p
      WHERE r.name = 'Auditor' AND p.code = 'periods.create';
  `);
  seedFoundation(db);
  const roles = db.prepare<[string], string>(`
    SELECT r.name FROM roles r JOIN role_permissions rp ON rp.role_id = r.id
    JOIN permissions p ON p.id = rp.permission_id WHERE p.code = ? ORDER BY r.name
  `).pluck();
  expect(roles.all('periods.delete')).toEqual(['Administrator', 'Financial Manager']);
  expect(roles.all('periods.update')).toEqual(['Administrator']);
  expect(roles.all('periods.create')).toContain('Auditor');
  db.exec(`
    DELETE FROM role_permissions
    WHERE role_id = (SELECT id FROM roles WHERE name = 'Financial Manager')
      AND permission_id = (SELECT id FROM permissions WHERE code = 'periods.delete')
  `);
  seedFoundation(db);
  expect(roles.all('periods.delete')).toEqual(['Administrator']);
});
