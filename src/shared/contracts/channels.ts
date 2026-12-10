/**
 * IPC channel names.
 * Single source of truth for all Renderer <-> Main process communication channels.
 * The preload exposes only these channels through the context bridge.
 */

export const IPC_CHANNELS = {
  // Auth
  AUTH_LOGIN: 'auth:login',
  AUTH_LOGOUT: 'auth:logout',
  AUTH_ME: 'auth:me',
  AUTH_CHANGE_PASSWORD: 'auth:change-password',
  AUTH_STATUS: 'auth:status',
  AUTH_SETUP: 'auth:setup',

  // Users
  USERS_LIST: 'users:list',
  USERS_GET: 'users:get',
  USERS_CREATE: 'users:create',
  USERS_UPDATE: 'users:update',
  USERS_DELETE: 'users:delete',

  // Roles & Permissions
  ROLES_LIST: 'roles:list',
  PERMISSIONS_LIST: 'permissions:list',

  // Chart of Accounts
  ACCOUNTS_LIST: 'accounts:list',
  ACCOUNTS_GET: 'accounts:get',
  ACCOUNTS_TREE: 'accounts:tree',
  ACCOUNTS_CREATE: 'accounts:create',
  ACCOUNTS_UPDATE: 'accounts:update',
  ACCOUNTS_DEACTIVATE: 'accounts:deactivate',

  // Fiscal Years & Periods
  FISCAL_YEARS_LIST: 'fiscal-years:list',
  FISCAL_YEARS_GET: 'fiscal-years:get',
  FISCAL_YEARS_CREATE: 'fiscal-years:create',
  FISCAL_YEARS_CLOSE: 'fiscal-years:close',
  FISCAL_PERIODS_LIST: 'fiscal-periods:list',
  FISCAL_PERIODS_OPEN: 'fiscal-periods:open',
  FISCAL_PERIODS_LOCK: 'fiscal-periods:lock',
  FISCAL_PERIODS_CLOSE: 'fiscal-periods:close',
  FISCAL_PERIODS_REOPEN: 'fiscal-periods:reopen',

  // Journal Entries
  JOURNAL_ENTRIES_LIST: 'journal-entries:list',
  JOURNAL_ENTRIES_GET: 'journal-entries:get',
  JOURNAL_ENTRIES_CREATE_DRAFT: 'journal-entries:create-draft',
  JOURNAL_ENTRIES_UPDATE_DRAFT: 'journal-entries:update-draft',
  JOURNAL_ENTRIES_DELETE_DRAFT: 'journal-entries:delete-draft',
  JOURNAL_ENTRIES_DUPLICATE: 'journal-entries:duplicate',
  JOURNAL_ENTRIES_VALIDATE: 'journal-entries:validate',
  JOURNAL_ENTRIES_APPROVE: 'journal-entries:approve',
  JOURNAL_ENTRIES_POST: 'journal-entries:post',
  JOURNAL_ENTRIES_REVERSE: 'journal-entries:reverse',

  // General Ledger
  GENERAL_LEDGER: 'general-ledger:query',

  // Trial Balance
  TRIAL_BALANCE: 'trial-balance:query',

  // Customers
  CUSTOMERS_LIST: 'customers:list',
  CUSTOMERS_GET: 'customers:get',
  CUSTOMERS_CREATE: 'customers:create',
  CUSTOMERS_UPDATE: 'customers:update',
  CUSTOMERS_STATEMENT: 'customers:statement',

  // Suppliers
  SUPPLIERS_LIST: 'suppliers:list',
  SUPPLIERS_GET: 'suppliers:get',
  SUPPLIERS_CREATE: 'suppliers:create',
  SUPPLIERS_UPDATE: 'suppliers:update',

  // Cash & Banks
  CASHBOXES_LIST: 'cashboxes:list',
  BANK_ACCOUNTS_LIST: 'bank-accounts:list',

  // Financial Reports
  INCOME_STATEMENT: 'reports:income-statement',
  BALANCE_SHEET: 'reports:balance-sheet',
  DASHBOARD: 'reports:dashboard',

  // Settings
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  SETTINGS_LIST: 'settings:list',

  // Backup / Restore
  BACKUP_CREATE: 'backup:create',
  BACKUP_LIST: 'backup:list',
  BACKUP_RESTORE: 'backup:restore',
  BACKUP_VERIFY: 'backup:verify',

  // Audit Logs
  AUDIT_LOGS_LIST: 'audit-logs:list',

  // Application
  APP_INFO: 'app:info',
  APP_QUIT: 'app:quit',
  APP_RESTART: 'app:restart',
  APP_PREFERENCES: 'app:preferences',
  APP_LOCALE: 'app:locale',
  APP_THEME: 'app:theme',

  // Database health
  DB_INTEGRITY: 'db:integrity',
} as const;

export type ChannelName = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export default IPC_CHANNELS;

export const FOUNDATION_CHANNELS = [
  IPC_CHANNELS.AUTH_STATUS, IPC_CHANNELS.AUTH_SETUP, IPC_CHANNELS.AUTH_LOGIN,
  IPC_CHANNELS.AUTH_LOGOUT, IPC_CHANNELS.AUTH_ME, IPC_CHANNELS.AUTH_CHANGE_PASSWORD,
  IPC_CHANNELS.USERS_LIST, IPC_CHANNELS.USERS_CREATE, IPC_CHANNELS.ROLES_LIST,
  IPC_CHANNELS.PERMISSIONS_LIST, IPC_CHANNELS.SETTINGS_GET, IPC_CHANNELS.SETTINGS_LIST,
  IPC_CHANNELS.SETTINGS_SET, IPC_CHANNELS.APP_PREFERENCES, IPC_CHANNELS.APP_LOCALE,
  IPC_CHANNELS.APP_THEME, IPC_CHANNELS.APP_INFO, IPC_CHANNELS.DB_INTEGRITY,
] as const satisfies readonly ChannelName[];

export type FoundationChannel = (typeof FOUNDATION_CHANNELS)[number];
