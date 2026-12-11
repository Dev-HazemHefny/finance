import { ipcMain, app } from 'electron';
import crypto from 'node:crypto';
import { z, type ZodType } from 'zod';
import { UserStatus } from '@shared/enums';
import type { IPCResponseFor, LoginResponse } from '@shared/contracts/types';
import type { Role, Permission, AuditLog } from '@shared/types';
import { IPC_CHANNELS as channels, type FoundationChannel } from '@shared/contracts/channels';
import {
  validate, LoginRequestSchema, ListRequestSchema, SettingGetSchema, SettingSetSchema,
  LocaleSchema, ThemeSchema, FirstRunSetupSchema, ChangePasswordSchema, UserCreateSchema,
  AccountCreateSchema, AccountUpdateSchema, AccountDeactivateSchema, AccountListSchema,
  FiscalYearCreateSchema, FiscalYearUpdateSchema,
  FiscalPeriodGenerateSchema, FiscalPeriodActionSchema, JournalEntryCreateRequestSchema,
  JournalEntryDraftInputSchema, JournalEntryIdSchema, JournalEntryListSchema,
  JournalEntryPostSchema, JournalEntryReverseSchema,
  AccountingSettingSetSchema,
} from '@shared/contracts/schemas';
import { isTrustedSender } from '../bootstrap/app';
import { setSession, clearSession, requireSession } from './session';
import {
  AppError, ErrorCode, UnauthorizedError, ForbiddenError, NotFoundError, AlreadyExistsError, ValidationError,
} from '../core/errors/AppError';
import { getDatabase } from '../core/database/connection';
import { hashPassword, verifyPassword } from '../core/security/password';
import { AccountingService } from '../core/accounting/accountingService';

const noPayload = z.undefined();
const now = () => new Date().toISOString();

function register<C extends FoundationChannel, I, T>(
  channel: C,
  schema: ZodType<T, I>,
  access: 'public' | 'session' | `permission:${string}`,
  handler: (request: T) => IPCResponseFor<C>,
): void {
  ipcMain.handle(channel, (event, payload: unknown) => {
    try {
      if (!isTrustedSender(event)) throw new ForbiddenError('Untrusted application frame.');
      if (access !== 'public') {
        requireSession(access === 'session' ? undefined : access.slice('permission:'.length));
      }
      const input = validate(schema, payload);
      if (!input.ok) throw new ValidationError(input.error);
      return { ok: true, data: handler(input.value), timestamp: now() };
    } catch (error) {
      if (error instanceof AppError && error.statusCode < 500) {
        return { ok: false, error: error.message, errorCode: error.code, timestamp: now() };
      }
      console.error('[IPC] Internal error in %s (%s)', channel, error instanceof Error ? error.name : typeof error);
      return { ok: false, error: 'An internal error occurred.', errorCode: ErrorCode.INTERNAL_ERROR, timestamp: now() };
    }
  });
}

function isConfigured(): boolean {
  return getDatabase().prepare<[], number>('SELECT EXISTS(SELECT 1 FROM users)').pluck().get() === 1;
}

const publicUserColumns =
  'id, username, email, full_name AS fullName, status, created_at AS createdAt, updated_at AS updatedAt';

function createUser(req: z.output<typeof UserCreateSchema>) {
  const db = getDatabase();
  const id = crypto.randomUUID();
  const date = now();
  const { hash, salt } = hashPassword(req.password);
  const roleIds = [...new Set(req.roleIds)];
  return db.transaction(() => {
    if (db.prepare('SELECT 1 FROM users WHERE username = ? OR email = ?').get(req.username, req.email ?? null)) {
      throw new AlreadyExistsError('Username or email');
    }
    const hasRole = db.prepare('SELECT 1 FROM roles WHERE id = ?');
    if (roleIds.some((role) => !hasRole.get(role))) throw new ValidationError('Unknown role.');
    db.prepare(`
      INSERT INTO users (id, username, email, full_name, password_hash, salt, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(id, req.username, req.email ?? null, req.fullName ?? null, hash, salt, date, date);
    const assign = db.prepare('INSERT INTO user_roles (user_id, role_id, created_at) VALUES (?, ?, ?)');
    for (const role of roleIds) assign.run(id, role, date);
    return {
      id, username: req.username, email: req.email, fullName: req.fullName, status: UserStatus.ACTIVE,
      roleIds, createdAt: date, updatedAt: date,
    };
  }).immediate();
}

function readSetting(key: string): string | undefined {
  return getDatabase().prepare<[string], string>('SELECT value FROM settings WHERE key = ?').pluck().get(key);
}

function writeSetting(key: string, value: string): { ok: true } {
  getDatabase().prepare(`
    INSERT INTO settings (id, key, value, type, updated_at) VALUES (?, ?, ?, 'string', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(crypto.randomUUID(), key, value, now());
  return { ok: true };
}

export function registerIpcHandlers(): void {
  register(channels.AUTH_STATUS, noPayload, 'public', () => ({ configured: isConfigured() }));
  register(channels.AUTH_SETUP, FirstRunSetupSchema, 'public', (req) => {
    const db = getDatabase();
    const user = db.transaction(() => {
      if (isConfigured()) throw new AlreadyExistsError('First-run administrator setup');
      const role = db.prepare<[string], string>('SELECT id FROM roles WHERE name = ?').pluck().get('Administrator');
      if (!role) throw new NotFoundError('Administrator role');
      const user = createUser({ ...req, roleIds: [role] });
      const result = db.prepare(`
        UPDATE companies SET name_ar = ?, name_en = ?, updated_at = ?
        WHERE id = (SELECT id FROM companies ORDER BY created_at, id LIMIT 1)
      `).run(req.companyNameAr, req.companyNameEn, now());
      if (result.changes !== 1) throw new Error('Missing company profile');
      db.prepare(`
        INSERT INTO audit_logs (id, user_id, action, module, entity_type, entity_id, new_values, timestamp, result, created_at)
        VALUES (?, ?, 'setting_change', 'auth', 'user', ?, ?, ?, 'success', ?)
      `).run(crypto.randomUUID(), user.id, user.id, JSON.stringify({ username: req.username, role: 'Administrator' }), now(), now());
      return user;
    }).immediate();
    setSession(user.id);
    return { user };
  });

  register(channels.AUTH_LOGIN, LoginRequestSchema, 'public', (req) => {
    const row = getDatabase().prepare<[string], { id: string; hash: string; salt: string; status: string }>(
      'SELECT id, password_hash AS hash, salt, status FROM users WHERE username = ?',
    ).get(req.username);
    const passwordMatches = verifyPassword(req.password, row?.hash ?? '0'.repeat(128), row?.salt ?? '0'.repeat(32));
    if (!row || row.status !== 'active' || !passwordMatches) throw new UnauthorizedError('Invalid username or password');
    setSession(row.id);
    return { user: requireSession().user };
  });

  register(channels.AUTH_LOGOUT, noPayload, 'public', () => {
    clearSession();
    return { ok: true };
  });
  register(channels.AUTH_ME, noPayload, 'session', () => requireSession());
  register(channels.AUTH_CHANGE_PASSWORD, ChangePasswordSchema, 'session', (req) => {
    const { user } = requireSession();
    const db = getDatabase();
    const current = db.prepare<[string], { hash: string; salt: string }>(
      'SELECT password_hash AS hash, salt FROM users WHERE id = ?',
    ).get(user.id);
    if (!current || !verifyPassword(req.oldPassword, current.hash, current.salt)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }
    const { hash, salt } = hashPassword(req.newPassword);
    db.prepare('UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?').run(hash, salt, now(), user.id);
    return { ok: true };
  });

  register(channels.USERS_CREATE, UserCreateSchema, 'permission:users.manage', createUser);
  register(channels.USERS_LIST, ListRequestSchema, 'permission:users.view', ({ page, pageSize, search, sortDir }) => {
    const db = getDatabase();
    const pattern = '%' + (search ?? '') + '%';
    const total = db.prepare<[string], number>(
      'SELECT COUNT(*) FROM users WHERE username LIKE ?',
    ).pluck().get(pattern) ?? 0;
    const rows = db.prepare<[string, number, number], Omit<LoginResponse['user'], 'roleIds' | 'email' | 'fullName'> & { email: string | null; fullName: string | null }>(`
      SELECT ${publicUserColumns} FROM users WHERE username LIKE ?
      ORDER BY username ${sortDir === 'desc' ? 'DESC' : 'ASC'} LIMIT ? OFFSET ?
    `).all(pattern, pageSize, (page - 1) * pageSize);
    const roles = db.prepare<[string], string>('SELECT role_id FROM user_roles WHERE user_id = ? ORDER BY role_id').pluck();
    return { data: rows.map((row) => ({ ...row, roleIds: roles.all(row.id), email: row.email ?? undefined, fullName: row.fullName ?? undefined })), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  });
  register(channels.ROLES_LIST, noPayload, 'permission:users.view', () =>
    getDatabase().prepare<[], Omit<Role, 'isSystem'> & { isSystem: number }>('SELECT id, name, description, is_system AS isSystem, created_at AS createdAt, updated_at AS updatedAt FROM roles ORDER BY name').all().map((role) => ({ ...role, isSystem: role.isSystem === 1 })));
  register(channels.PERMISSIONS_LIST, noPayload, 'permission:users.view', () =>
    getDatabase().prepare<[], Permission>('SELECT id, code, module, description, created_at AS createdAt FROM permissions ORDER BY code').all());

  register(channels.APP_PREFERENCES, noPayload, 'public', () => ({
    locale: readSetting('app.locale') === 'ar' ? 'ar' : 'en',
    theme: readSetting('app.theme') === 'dark' ? 'dark' : 'light',
  }));
  register(channels.APP_LOCALE, LocaleSchema, 'session', ({ locale }) => writeSetting('app.locale', locale));
  register(channels.APP_THEME, ThemeSchema, 'session', ({ theme }) => writeSetting('app.theme', theme));
  register(channels.SETTINGS_GET, SettingGetSchema, 'permission:settings.manage', ({ key }) => {
    const value = readSetting(key);
    if (value === undefined) throw new NotFoundError('Setting');
    return { value };
  });
  register(channels.SETTINGS_LIST, noPayload, 'permission:settings.manage', () =>
    getDatabase().prepare<[], { key: string; value: string; type: string }>('SELECT key, value, type FROM settings ORDER BY key').all());
  register(channels.SETTINGS_SET, SettingSetSchema, 'permission:settings.manage', ({ key, value }) => {
    if (key === 'app.locale' || key === 'app.theme') throw new ValidationError('Use the locale or theme command.');
    return writeSetting(key, value);
  });

  register(channels.APP_INFO, noPayload, 'session', () => ({
    version: app.getVersion(), platform: process.platform, userDataPath: app.getPath('userData'),
  }));
  register(channels.DB_INTEGRITY, noPayload, 'permission:settings.manage', () => {
    const db = getDatabase();
    const integrity = db.pragma('integrity_check', { simple: true });
    const foreignKeys = db.pragma('foreign_keys', { simple: true });
    const violations = db.prepare('PRAGMA foreign_key_check').all().length;
    const journalMode = db.pragma('journal_mode', { simple: true });
    const busyTimeout = db.pragma('busy_timeout', { simple: true });
    return {
      ok: integrity === 'ok' && foreignKeys === 1 && violations === 0,
      details: `integrity_check=${integrity}; foreign_keys=${foreignKeys}; violations=${violations}; journal_mode=${journalMode}; busy_timeout=${busyTimeout}`,
    };
  });

  const accounting = () => new AccountingService(getDatabase());

  register(channels.ACCOUNTS_LIST, AccountListSchema, 'permission:accounts.view', (req) => accounting().listAccounts(req));
  register(channels.ACCOUNTS_GET, JournalEntryIdSchema, 'permission:accounts.view', ({ id }) => accounting().getAccount(id));
  register(channels.ACCOUNTS_TREE, noPayload, 'permission:accounts.view', () => ({ accounts: accounting().accountTree() }));
  register(channels.ACCOUNTS_CREATE, AccountCreateSchema, 'permission:accounts.create', (req) => accounting().createAccount(req));
  register(channels.ACCOUNTS_UPDATE, AccountUpdateSchema, 'permission:accounts.update', ({ id, patch }) => accounting().updateAccount(id, patch));
  register(channels.ACCOUNTS_DELETE, JournalEntryIdSchema, 'permission:accounts.delete', ({ id }) => {
    accounting().deleteAccount(id);
    return { ok: true };
  });
  register(channels.ACCOUNTS_DEACTIVATE, AccountDeactivateSchema, 'permission:accounts.deactivate', ({ id }) => {
    accounting().setAccountActive(id, false);
    return { ok: true };
  });
  register(channels.ACCOUNTS_REACTIVATE, AccountDeactivateSchema, 'permission:accounts.reactivate', ({ id }) => {
    accounting().setAccountActive(id, true);
    return { ok: true };
  });
  register(channels.ACCOUNTS_TEMPLATE_INIT, noPayload, 'permission:accounts.create', () => accounting().initializeAccountTemplate());

  register(channels.FISCAL_YEARS_LIST, noPayload, 'permission:fiscal_years.view', () => accounting().listFiscalYears());
  register(channels.FISCAL_YEARS_GET, JournalEntryIdSchema, 'permission:fiscal_years.view', ({ id }) => accounting().getFiscalYear(id));
  register(channels.FISCAL_YEARS_CREATE, FiscalYearCreateSchema, 'permission:fiscal_years.create', (req) => accounting().createFiscalYear(req));
  register(channels.FISCAL_YEARS_UPDATE, FiscalYearUpdateSchema, 'permission:fiscal_years.update', ({ id, ...patch }) => accounting().updateFiscalYear(id, patch));
  register(channels.FISCAL_PERIODS_LIST, z.object({ fiscalYearId: z.string().optional() }), 'permission:periods.view', ({ fiscalYearId }) => accounting().listFiscalPeriods(fiscalYearId));
  register(channels.FISCAL_PERIODS_GENERATE, FiscalPeriodGenerateSchema, 'permission:periods.create', ({ fiscalYearId }) => accounting().generateFiscalPeriods(fiscalYearId));
  register(channels.FISCAL_PERIODS_OPEN, FiscalPeriodActionSchema, 'permission:periods.unlock', (req) => accounting().updatePeriodStatus(req, 'open'));
  register(channels.FISCAL_PERIODS_LOCK, FiscalPeriodActionSchema, 'permission:periods.lock', (req) => accounting().updatePeriodStatus(req, 'locked'));
  register(channels.FISCAL_PERIODS_UNLOCK, FiscalPeriodActionSchema, 'permission:periods.unlock', (req) => accounting().updatePeriodStatus(req, 'open'));
  register(channels.FISCAL_PERIODS_CLOSE, FiscalPeriodActionSchema, 'permission:periods.close', (req) => accounting().updatePeriodStatus(req, 'closed'));
  register(channels.FISCAL_PERIODS_REOPEN, FiscalPeriodActionSchema, 'permission:periods.reopen', (req) => accounting().updatePeriodStatus(req, 'open'));

  register(channels.JOURNAL_ENTRIES_LIST, JournalEntryListSchema, 'permission:journal_entries.view', (req) => accounting().listJournalEntries(req));
  register(channels.JOURNAL_ENTRIES_GET, JournalEntryIdSchema, 'permission:journal_entries.view', ({ id }) => accounting().getJournalEntry(id));
  register(channels.JOURNAL_ENTRIES_CREATE_DRAFT, JournalEntryCreateRequestSchema, 'permission:journal_entries.create', ({ entry }) => ({ entry: accounting().createJournalDraft(entry) }));
  register(channels.JOURNAL_ENTRIES_UPDATE_DRAFT, JournalEntryIdSchema.extend({ expectedVersion: z.number().int().positive(), entry: JournalEntryDraftInputSchema }).strict(), 'permission:journal_entries.update', ({ id, entry, expectedVersion }) => ({ entry: accounting().updateJournalDraft(id, entry, expectedVersion) }));
  register(channels.JOURNAL_ENTRIES_DELETE_DRAFT, JournalEntryIdSchema, 'permission:journal_entries.delete', ({ id }) => {
    accounting().deleteJournalDraft(id);
    return { ok: true };
  });
  register(channels.JOURNAL_ENTRIES_DUPLICATE, JournalEntryIdSchema, 'permission:journal_entries.create', ({ id }) => ({ entry: accounting().duplicateJournalEntry(id) }));
  register(channels.JOURNAL_ENTRIES_VALIDATE, JournalEntryIdSchema, 'permission:journal_entries.view', ({ id }) => accounting().validateJournalEntry(id));
  register(channels.JOURNAL_ENTRIES_APPROVE, JournalEntryIdSchema, 'permission:journal_entries.approve', ({ id }) => ({ entry: accounting().approveJournalEntry(id) }));
  register(channels.JOURNAL_ENTRIES_RETURN_FOR_EDITING, JournalEntryIdSchema, 'permission:journal_entries.return_for_editing', ({ id }) => ({ entry: accounting().returnJournalForEditing(id) }));
  register(channels.JOURNAL_ENTRIES_POST, JournalEntryPostSchema, 'permission:journal_entries.post', (req) => {
    const entry = accounting().postJournalEntry(req);
    return { entry, postedAt: entry.postedAt ?? now() };
  });
  register(channels.JOURNAL_ENTRIES_REVERSE, JournalEntryReverseSchema, 'permission:journal_entries.reverse', (req) => {
    const service = accounting();
    const originalEntry = service.getJournalEntry(req.id);
    return { reversalEntry: service.reverseJournalEntry(req), originalEntry };
  });
  register(channels.ACCOUNTING_INTEGRITY_CHECK, noPayload, 'permission:accounting.integrity.view', () => accounting().integrityCheck());
  register(channels.ACCOUNTING_SETTINGS_LIST, noPayload, 'permission:accounting.settings.manage', () => accounting().listAccountingSettings());
  register(channels.ACCOUNTING_SETTINGS_SET, AccountingSettingSetSchema, 'permission:accounting.settings.manage', ({ key, value }) => accounting().updateAccountingSetting(key, value));

  register(channels.AUDIT_LOGS_LIST, ListRequestSchema, 'permission:audit_logs.view', ({ page, pageSize, search, sortDir }) => {
    const db = getDatabase();
    const pattern = `%${search ?? ''}%`;
    const total = db.prepare<[string, string, string], number>(
      'SELECT COUNT(*) FROM audit_logs WHERE action LIKE ? OR module LIKE ? OR entity_type LIKE ?',
    ).pluck().get(pattern, pattern, pattern) ?? 0;
    const rows = db.prepare<[string, string, string, number, number], AuditLog>(`
      SELECT id, user_id AS userId, action, module, entity_type AS entityType,
             entity_id AS entityId, previous_values AS previousValues,
             new_values AS newValues, timestamp, result, ip_address AS ipAddress,
             reason
      FROM audit_logs
      WHERE action LIKE ? OR module LIKE ? OR entity_type LIKE ?
      ORDER BY timestamp ${sortDir === 'desc' ? 'DESC' : 'ASC'} LIMIT ? OFFSET ?
    `).all(pattern, pattern, pattern, pageSize, (page - 1) * pageSize);
    return { data: rows, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  });
}
