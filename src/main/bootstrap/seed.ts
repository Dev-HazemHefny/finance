import crypto from 'crypto';
import type Database from 'better-sqlite3';

const DEFAULT_PERMISSIONS = [
  ['accounts.view', 'accounts', 'View chart of accounts'],
  ['accounts.create', 'accounts', 'Create accounts'],
  ['accounts.update', 'accounts', 'Update accounts'],
  ['accounts.delete', 'accounts', 'Delete unused accounts'],
  ['accounts.deactivate', 'accounts', 'Deactivate accounts'],
  ['accounts.reactivate', 'accounts', 'Reactivate accounts'],
  ['fiscal_years.view', 'fiscal_years', 'View fiscal years'],
  ['fiscal_years.create', 'fiscal_years', 'Create fiscal years'],
  ['fiscal_years.update', 'fiscal_years', 'Update fiscal years'],
  ['periods.view', 'periods', 'View accounting periods'],
  ['periods.create', 'periods', 'Generate accounting periods'],
  ['periods.update', 'periods', 'Update accounting periods'],
  ['periods.lock', 'periods', 'Lock accounting periods'],
  ['periods.unlock', 'periods', 'Unlock accounting periods'],
  ['periods.close', 'periods', 'Close accounting periods'],
  ['periods.reopen', 'periods', 'Reopen accounting periods'],
  ['journal_entries.view', 'journal_entries', 'View journal entries'],
  ['journal_entries.create', 'journal_entries', 'Create journal entries'],
  ['journal_entries.update', 'journal_entries', 'Update journal entries'],
  ['journal_entries.delete', 'journal_entries', 'Delete draft journal entries'],
  ['journal_entries.approve', 'journal_entries', 'Approve journal entries'],
  ['journal_entries.return_for_editing', 'journal_entries', 'Return approved entries for editing'],
  ['journal_entries.post', 'journal_entries', 'Post journal entries'],
  ['journal_entries.reverse', 'journal_entries', 'Reverse journal entries'],
  ['accounting.integrity.view', 'accounting', 'View accounting integrity checks'],
  ['accounting.settings.manage', 'accounting', 'Manage accounting settings'],
  ['audit_logs.view', 'audit', 'View audit history'],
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

const ROLE_PERMISSION_DEFAULTS: Readonly<Record<string, readonly string[]>> = {
  Administrator: DEFAULT_PERMISSIONS.map(([code]) => code),
  Accountant: [
    'accounts.view', 'accounts.create', 'accounts.update', 'accounts.deactivate',
    'fiscal_years.view', 'periods.view',
    'journal_entries.view', 'journal_entries.create', 'journal_entries.update', 'journal_entries.delete',
  ],
  'Financial Manager': [
    'accounts.view', 'accounts.create', 'accounts.update', 'accounts.delete', 'accounts.deactivate', 'accounts.reactivate',
    'fiscal_years.view', 'fiscal_years.create', 'fiscal_years.update',
    'periods.view', 'periods.create', 'periods.update', 'periods.lock', 'periods.unlock',
    'periods.close', 'periods.reopen',
    'journal_entries.view', 'journal_entries.create', 'journal_entries.update', 'journal_entries.delete',
    'journal_entries.approve', 'journal_entries.return_for_editing', 'journal_entries.post', 'journal_entries.reverse',
    'accounting.integrity.view', 'accounting.settings.manage', 'audit_logs.view',
  ],
  Auditor: [
    'accounts.view', 'fiscal_years.view', 'periods.view', 'journal_entries.view',
    'accounting.integrity.view', 'audit_logs.view',
  ],
  'Read-Only User': ['accounts.view', 'fiscal_years.view', 'periods.view', 'journal_entries.view'],
};

const ACCOUNT_TEMPLATE = [
  ['1000', 'الأصول', 'Assets', null, 'assets', 'assets', 'debit', 0, 10],
  ['1100', 'الأصول المتداولة', 'Current Assets', '1000', 'assets', 'current_assets', 'debit', 0, 20],
  ['1110', 'النقدية', 'Cash', '1100', 'assets', 'cash', 'debit', 1, 30],
  ['1120', 'البنوك', 'Banks', '1100', 'assets', 'cash', 'debit', 1, 40],
  ['1130', 'العملاء', 'Accounts Receivable', '1100', 'assets', 'accounts_receivable', 'debit', 1, 50],
  ['1140', 'المخزون', 'Inventory', '1100', 'assets', 'inventory', 'debit', 1, 60],
  ['1150', 'المصاريف المدفوعة مقدماً', 'Prepaid Expenses', '1100', 'assets', 'prepaid_expenses', 'debit', 1, 70],
  ['1200', 'الأصول غير المتداولة', 'Non-Current Assets', '1000', 'assets', 'non_current_assets', 'debit', 0, 80],
  ['1210', 'الأصول الثابتة', 'Fixed Assets', '1200', 'assets', 'fixed_assets', 'debit', 1, 90],
  ['1220', 'مجمع الإهلاك', 'Accumulated Depreciation', '1200', 'assets', 'contra_assets', 'credit', 1, 100],
  ['2000', 'الخصوم', 'Liabilities', null, 'liabilities', 'liabilities', 'credit', 0, 110],
  ['2100', 'الخصوم المتداولة', 'Current Liabilities', '2000', 'liabilities', 'current_liabilities', 'credit', 0, 120],
  ['2110', 'الدائنون', 'Accounts Payable', '2100', 'liabilities', 'accounts_payable', 'credit', 1, 130],
  ['2120', 'المصاريف المستحقة', 'Accrued Expenses', '2100', 'liabilities', 'accrued_liabilities', 'credit', 1, 140],
  ['2130', 'الإيرادات المؤجلة', 'Deferred Revenue', '2100', 'liabilities', 'deferred_revenue', 'credit', 1, 150],
  ['2200', 'الخصوم غير المتداولة', 'Non-Current Liabilities', '2000', 'liabilities', 'non_current_liabilities', 'credit', 0, 160],
  ['2210', 'قروض طويلة الأجل', 'Long-Term Loans', '2200', 'liabilities', 'loans', 'credit', 1, 170],
  ['3000', 'حقوق الملكية', 'Equity', null, 'equity', 'equity', 'credit', 0, 180],
  ['3100', 'رأس المال', 'Capital', '3000', 'equity', 'capital', 'credit', 1, 190],
  ['3200', 'الأرباح المحتجزة', 'Retained Earnings', '3000', 'equity', 'retained_earnings', 'credit', 1, 200],
  ['4000', 'الإيرادات', 'Revenue', null, 'revenue', 'revenue', 'credit', 0, 210],
  ['4100', 'إيرادات المبيعات', 'Sales Revenue', '4000', 'revenue', 'operating_revenue', 'credit', 1, 220],
  ['4200', 'إيرادات الخدمات', 'Service Revenue', '4000', 'revenue', 'operating_revenue', 'credit', 1, 230],
  ['4300', 'إيرادات أخرى', 'Other Income', '4000', 'revenue', 'other_income', 'credit', 1, 240],
  ['5000', 'المصروفات', 'Expenses', null, 'expenses', 'expenses', 'debit', 0, 250],
  ['5100', 'تكلفة البضاعة المباعة', 'Cost of Goods Sold', '5000', 'expenses', 'cost_of_goods_sold', 'debit', 1, 260],
  ['5200', 'المصاريف التشغيلية', 'Operating Expenses', '5000', 'expenses', 'operating_expenses', 'debit', 0, 270],
  ['5210', 'الرواتب', 'Salaries', '5200', 'expenses', 'operating_expenses', 'debit', 1, 280],
  ['5220', 'الإيجار', 'Rent', '5200', 'expenses', 'operating_expenses', 'debit', 1, 290],
  ['5230', 'المرافق', 'Utilities', '5200', 'expenses', 'operating_expenses', 'debit', 1, 300],
  ['5240', 'المصاريف الإدارية', 'Administrative Expenses', '5200', 'expenses', 'operating_expenses', 'debit', 1, 310],
  ['5250', 'الإهلاك', 'Depreciation', '5200', 'expenses', 'operating_expenses', 'debit', 1, 320],
  ['5300', 'مصاريف أخرى', 'Other Expenses', '5000', 'expenses', 'other_expenses', 'debit', 1, 330],
  ['5400', 'مصروف ضريبة الدخل', 'Income Tax Expense', '5000', 'expenses', 'tax_expenses', 'debit', 1, 340],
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

  for (const [roleName, permissionCodes] of Object.entries(ROLE_PERMISSION_DEFAULTS)) {
    const role = db.prepare<[string], { id: string }>('SELECT id FROM roles WHERE name = ?').get(roleName);
    if (!role) continue;
    const assign = db.prepare(
      'INSERT OR IGNORE INTO role_permissions (role_id, permission_id, created_at) ' +
      'SELECT ?, id, ? FROM permissions WHERE code = ?',
    );
    for (const code of permissionCodes) assign.run(role.id, now, code);
  }

  const hasAccountingTables = db.prepare(
    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'account_templates')",
  ).pluck().get() === 1;
  if (hasAccountingTables) {
    const insertTemplate = db.prepare(
      'INSERT INTO account_templates (' +
      'id, code, name_ar, name_en, parent_code, account_type, subtype, normal_balance, is_posting, sort_order, created_at, updated_at' +
      ') VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO NOTHING',
    );
    for (const [code, nameAr, nameEn, parentCode, accountType, subtype, normalBalance, isPosting, sortOrder] of ACCOUNT_TEMPLATE) {
      insertTemplate.run(crypto.randomUUID(), code, nameAr, nameEn, parentCode, accountType, subtype, normalBalance, isPosting, sortOrder, now, now);
    }
    db.prepare(`
      UPDATE account_templates SET control_account_category = 'accounts_receivable'
      WHERE code = '1130'
    `).run();
    db.prepare(`
      UPDATE account_templates SET control_account_category = 'accounts_payable'
      WHERE code = '2110'
    `).run();

    const insertSetting = db.prepare(
      'INSERT INTO accounting_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING',
    );
    insertSetting.run('journal.approval_required', 'false', now);
    insertSetting.run('journal.segregation_of_duties', 'true', now);
    insertSetting.run('journal.number_format', 'JV-{year}-{sequence:6}', now);
    insertSetting.run('accounting.base_currency', 'EGP', now);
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
