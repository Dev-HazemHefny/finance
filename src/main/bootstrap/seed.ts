import crypto from 'crypto';
import type Database from 'better-sqlite3';

const DEFAULT_PERMISSIONS = [
  ['accounts.view', 'accounts', 'View chart of accounts'],
  ['accounts.create', 'accounts', 'Create accounts'],
  ['accounts.update', 'accounts', 'Update accounts'],
  ['journal_entries.view', 'journal_entries', 'View journal entries'],
  ['journal_entries.create', 'journal_entries', 'Create journal entries'],
  ['journal_entries.update', 'journal_entries', 'Update journal entries'],
  ['journal_entries.approve', 'journal_entries', 'Approve journal entries'],
  ['journal_entries.post', 'journal_entries', 'Post journal entries'],
  ['journal_entries.reverse', 'journal_entries', 'Reverse journal entries'],
  ['customers.manage', 'customers', 'Manage customers'],
  ['suppliers.manage', 'suppliers', 'Manage suppliers'],
  ['reports.view', 'reports', 'View financial reports'],
  ['reports.export', 'reports', 'Export financial reports'],
  ['periods.close', 'periods', 'Close periods and fiscal years'],
  ['periods.reopen', 'periods', 'Reopen periods'],
  ['users.manage', 'users', 'Manage users'],
  ['users.view', 'users', 'View users'],
  ['settings.manage', 'settings', 'Manage application settings'],
  ['backup.create', 'backup', 'Create backups'],
  ['backup.restore', 'backup', 'Restore backups'],
] as const;

const DEFAULT_ROLES = [
  ['Administrator', 'Full system administration', 1],
  ['Accountant', 'Accounting operations', 0],
  ['Financial Manager', 'Financial approval and reporting', 0],
  ['Auditor', 'Read-only audit access', 0],
  ['Read-Only User', 'View-only application access', 0],
] as const;

export function seedFoundation(db: Database.Database): void {
  db.transaction(() => seedDefaults(db)).immediate();
}

function seedDefaults(db: Database.Database): void {
  const now = new Date().toISOString();

  const insertPermission = db.prepare(
    'INSERT INTO permissions (id, code, description, module, created_at) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(code) DO NOTHING',
  );
  for (const [code, module, description] of DEFAULT_PERMISSIONS) {
    insertPermission.run(crypto.randomUUID(), code, description, module, now);
  }

  const insertRole = db.prepare(
    'INSERT INTO roles (id, name, description, is_system, created_at, updated_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(name) DO NOTHING',
  );
  for (const [name, description, isSystem] of DEFAULT_ROLES) {
    insertRole.run(crypto.randomUUID(), name, description, isSystem, now, now);
  }

  const administrator = db
    .prepare('SELECT id FROM roles WHERE name = ?')
    .get('Administrator') as { id: string } | undefined;
  if (administrator) {
    const findPermission = db.prepare<[string], { id: string }>('SELECT id FROM permissions WHERE code = ?');
    const assign = db.prepare(
      'INSERT OR IGNORE INTO role_permissions (role_id, permission_id, created_at) VALUES (?, ?, ?)',
    );
    for (const [code] of DEFAULT_PERMISSIONS) {
      const permission = findPermission.get(code);
      if (!permission) throw new Error('Missing foundation permission');
      assign.run(administrator.id, permission.id, now);
    }
  }

  db.prepare(
    'INSERT INTO settings (id, key, value, type, updated_at) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(key) DO NOTHING',
  ).run(crypto.randomUUID(), 'app.locale', 'en', 'string', now);
  db.prepare(
    'INSERT INTO settings (id, key, value, type, updated_at) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(key) DO NOTHING',
  ).run(crypto.randomUUID(), 'app.theme', 'light', 'string', now);

  const companyCount = db.prepare('SELECT COUNT(*) AS count FROM companies').get() as { count: number };
  if (companyCount.count === 0) {
    db.prepare(
      `INSERT INTO companies (
        id, name_ar, name_en, base_currency, date_format, number_format,
        fiscal_year_start_month, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      crypto.randomUUID(),
      'شركة محاسبية',
      'Accounting Company',
      'EGP',
      'YYYY-MM-DD',
      'en-EG',
      1,
      now,
      now,
    );
  }
}
