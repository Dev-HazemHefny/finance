/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
