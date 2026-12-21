/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerIpcHandlers } from '../../src/main/ipc/ipcManager';
import { clearSession, requireSession, WindowSession, windowSession } from '../../src/main/ipc/session';
import { AccountingService } from '../../src/main/core/accounting/accountingService';
import { closeDatabase, getDatabase, openDatabase } from '../../src/main/core/database/connection';
import { runMigrations } from '../../src/main/core/database/migrationRunner';
import { seedFoundation } from '../../src/main/bootstrap/seed';
import { FOUNDATION_CHANNELS } from '../../src/shared/contracts/channels';

const mockHandle = jest.fn<undefined, [string, (event: unknown, payload?: unknown) => unknown]>();
jest.mock('electron', () => ({
  ipcMain: { handle: (...args: Parameters<typeof mockHandle>) => mockHandle(...args) },
  app: { getVersion: () => '1.0.0', getPath: () => 'isolated-profile' },
}));
jest.mock('../../src/main/bootstrap/app', () => ({
  isTrustedSender: (event: { frame: string }) => event.frame === 'main-frame',
}));

const setup = {
  username: 'admin', password: ' test password ', companyNameAr: 'Test AR', companyNameEn: 'Test EN',
};
let directory: string;

function request(channel: string, payload?: unknown, frame = 'main-frame', owner = 1) {
  const registration = mockHandle.mock.calls.find(([name]) => name === channel);
  if (!registration) throw new Error('Unregistered test channel: ' + channel);
  return registration[1]({ frame, sender: { id: owner } }, payload);
}

beforeEach(() => {
  mockHandle.mockClear();
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'accounting-auth-'));
  const db = openDatabase(path.join(directory, 'accounting.sqlite'));
  runMigrations(db, path.resolve(__dirname, '../../migrations'));
  seedFoundation(db);
  const accounting = new AccountingService(db, requireSession);
  registerIpcHandlers(accounting, { start: () => accounting.integrityCheck(), cancel: () => false });
});

afterEach(() => {
  clearSession();
  closeDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
});

it('registers exactly the preload allowlist and rejects untrusted or unauthenticated calls', () => {
  expect(mockHandle.mock.calls.map(([name]) => name).sort()).toEqual([...FOUNDATION_CHANNELS].sort());
  expect(request('auth:status', undefined, 'other-frame')).toMatchObject({ ok: false, errorCode: 'FORBIDDEN' });
  expect(request('users:list')).toMatchObject({ ok: false, errorCode: 'UNAUTHORIZED' });
  expect(request('auth:status', {})).toMatchObject({ ok: false, errorCode: 'VALIDATION_ERROR' });
});

it('bounds idle activity to the owning window and never revives an expired session', () => {
  let now = 100;
  const session = new WindowSession(30, () => now);
  session.start('accountant', 1);
  now = 120;
  session.recordActivity(2);
  expect(session.userId(2)).toBeUndefined();
  session.clear(2);
  expect(session.userId(1)).toBe('accountant');
  session.recordActivity(1);
  now = 149;
  expect(session.userId(1)).toBe('accountant');
  now = 150;
  session.recordActivity(1);
  expect(session.userId(1)).toBeUndefined();
  session.start('accountant', 1);
  now = 149;
  expect(session.userId(1)).toBeUndefined();
});

it('rejects other owners and expired sessions through IPC without extending idle time on refresh', () => {
  expect(request('auth:setup', setup)).toMatchObject({ ok: true });
  expect(request('auth:me', undefined, 'main-frame', 2)).toMatchObject({ errorCode: 'UNAUTHORIZED' });
  expect(request('auth:logout', undefined, 'main-frame', 2)).toMatchObject({ ok: true });
  expect(request('auth:me')).toMatchObject({ ok: true });

  const loginTime = Date.now();
  const clock = jest.spyOn(Date, 'now');
  try {
    clock.mockReturnValue(loginTime);
    windowSession.start(requireSession().user.id, 1);
    clock.mockReturnValue(loginTime + 29 * 60 * 1000);
    expect(request('auth:me')).toMatchObject({ ok: true });
    clock.mockReturnValue(loginTime + 30 * 60 * 1000);
    expect(request('accounts:list', {})).toMatchObject({ errorCode: 'UNAUTHORIZED' });
    expect(windowSession.userId()).toBeUndefined();
    expect(request('auth:login', setup)).toMatchObject({ ok: true });
    expect(request('accounts:list', {})).toMatchObject({ ok: true });
  } finally {
    clock.mockRestore();
  }
});

it('validates journal queries and requires an independent audit permission for retained legacy events', () => {
  expect(request('journal-entries:audit', { id: 'deleted-draft' })).toMatchObject({ errorCode: 'UNAUTHORIZED' });
  request('auth:setup', setup);
  const db = getDatabase();
  const selectRole = db.prepare<[string], string>('SELECT id FROM roles WHERE name = ?').pluck();
  const readonly = { username: 'r3-reader', password: 'reader journal password', roleIds: [selectRole.get('Read-Only User')] };
  const auditor = { username: 'r3-auditor', password: 'auditor journal password', roleIds: [selectRole.get('Auditor')] };
  expect(request('users:create', readonly)).toMatchObject({ ok: true });
  expect(request('users:create', auditor)).toMatchObject({ ok: true });
  db.prepare(`
    INSERT INTO audit_logs (id, action, module, entity_type, entity_id, previous_values, timestamp, result, created_at)
    VALUES ('legacy-event', 'journal_delete', 'journal_entries', 'journal_entry', 'deleted-draft', ?, '2024-01-01', 'success', '2024-01-01')
  `).run('{"status":"draft"}');
  for (const query of [
    { sortBy: 'total_debit DESC' }, { sortDir: 'ASC' }, { page: '1' }, { pageSize: 101 },
    { fromDate: '2026-02-29' }, { effectiveFrom: '2026-02-01', effectiveTo: '2026-01-31' },
    { postedFrom: '2026-02-01T00:00:00.000+02:00', postedTo: '2026-01-31T21:59:59.999Z' },
    { minDebit: 2, maxDebit: 1 }, { minCredit: 1.005 }, { search: 'x'.repeat(201) }, { actorId: 'other' },
  ]) expect(request('journal-entries:list', query)).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('journal-entries:audit', { id: 'deleted-draft' }, 'other-frame')).toMatchObject({ errorCode: 'FORBIDDEN' });
  expect(request('journal-entries:audit', { id: 'deleted-draft', pageSize: 1000 })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  request('auth:logout');
  request('auth:login', readonly);
  expect(request('journal-entries:list', {})).toMatchObject({ ok: true });
  expect(request('journal-entries:audit', { id: 'deleted-draft' })).toMatchObject({ errorCode: 'FORBIDDEN' });
  request('auth:logout');
  request('auth:login', auditor);
  expect(request('journal-entries:get', { id: 'deleted-draft' })).toMatchObject({ errorCode: 'NOT_FOUND' });
  expect(request('journal-entries:audit', { id: 'deleted-draft' })).toMatchObject({
    ok: true, data: { total: 1, data: [{ id: 'legacy-event', previousValues: '{"status":"draft"}' }] },
  });
});

it('creates the first administrator atomically, stores a hash, and handles login and logout', () => {
  expect(request('auth:status')).toMatchObject({ ok: true, data: { configured: false } });
  expect(request('auth:setup', { ...setup, password: 'short' })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  const created = request('auth:setup', setup);
  expect(created).toMatchObject({ ok: true, data: { user: { username: 'admin', status: 'active' } } });
  expect(JSON.stringify(created)).not.toMatch(/password|salt|token/);
  expect(request('auth:setup', setup)).toMatchObject({ errorCode: 'ALREADY_EXISTS' });
  const db = getDatabase();
  expect(db.prepare('SELECT password_hash FROM users').pluck().get()).toMatch(/^[0-9a-f]{128}$/);
  expect(db.prepare('SELECT name_en FROM companies').pluck().get()).toBe('Test EN');
  expect(db.prepare('SELECT COUNT(*) FROM audit_logs').pluck().get()).toBe(1);
  expect(request('auth:me')).toMatchObject({ ok: true, data: { permissions: expect.arrayContaining(['users.manage']) } });
  expect(request('auth:logout')).toMatchObject({ ok: true });
  expect(request('auth:me')).toMatchObject({ errorCode: 'UNAUTHORIZED' });
  expect(request('auth:login', { username: 'admin', password: setup.password.trim() })).toMatchObject({ errorCode: 'UNAUTHORIZED' });
  expect(request('auth:login', setup)).toMatchObject({ ok: true });
  expect(request('auth:change-password', { oldPassword: setup.password, newPassword: 'new password' })).toMatchObject({ ok: true });
  expect(request('auth:me')).toMatchObject({ errorCode: 'UNAUTHORIZED' });
  request('auth:logout');
  expect(request('auth:login', setup)).toMatchObject({ errorCode: 'UNAUTHORIZED' });
  expect(request('auth:login', { username: 'admin', password: 'new password' })).toMatchObject({ ok: true });
});

it('unions live permissions from multiple roles, rejects writes and invalidates a disabled session', () => {
  request('auth:setup', setup);
  const db = getDatabase();
  const roles = db.prepare<[string], string>('SELECT id FROM roles WHERE name = ?').pluck();
  const first = roles.get('Accountant');
  const second = roles.get('Auditor');
  if (!first || !second) throw new Error('Missing role fixtures');
  const grant = db.prepare('INSERT INTO role_permissions SELECT ?, id, ? FROM permissions WHERE code = ?');
  grant.run(first, 'today', 'users.view');
  grant.run(second, 'today', 'reports.view');
  const member = { username: 'member', password: 'member password', roleIds: [first, second] };
  expect(request('users:create', member)).toMatchObject({ ok: true, data: { roleIds: [first, second] } });
  request('auth:logout');
  expect(request('auth:login', member)).toMatchObject({ ok: true });
  expect(request('auth:me')).toMatchObject({
    data: { permissions: expect.arrayContaining(['reports.view', 'users.view', 'accounts.view', 'journal_entries.view']) },
  });
  const list = request('users:list', {});
  expect(list).toMatchObject({ ok: true, data: { total: 2 } });
  expect(JSON.stringify(list)).not.toMatch(/password|salt/);
  expect(request('settings:set', { key: 'test', value: 'invalid' })).toMatchObject({ errorCode: 'FORBIDDEN' });
  expect(request('users:create', member)).toMatchObject({ errorCode: 'FORBIDDEN' });
  db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(first);
  expect(request('users:list', {})).toMatchObject({ errorCode: 'FORBIDDEN' });
  db.prepare("UPDATE users SET status = 'inactive' WHERE username = ?").run(member.username);
  expect(request('auth:me')).toMatchObject({ errorCode: 'UNAUTHORIZED' });
  expect(request('auth:login', member)).toMatchObject({ errorCode: 'UNAUTHORIZED' });
});

it('returns a sanitized envelope for unexpected database errors', () => {
  const logger = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    getDatabase().exec('DROP TABLE settings');
    expect(request('app:preferences')).toMatchObject({
      ok: false, errorCode: 'INTERNAL_ERROR', error: 'An internal error occurred.',
    });
    expect(logger).toHaveBeenCalled();
  } finally {
    logger.mockRestore();
  }
});

it('commits user role assignments with an append-only audit and rolls back both when audit fails', () => {
  expect(request('auth:setup', setup)).toMatchObject({ ok: true });
  const db = getDatabase();
  const role = db.prepare("SELECT id FROM roles WHERE name = 'Auditor'").pluck().get();
  const member = { username: 'assignment-auditor', password: 'user assignment password', roleIds: [role] };
  const logger = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    db.exec(`
      CREATE TEMP TRIGGER fail_assignment_audit BEFORE INSERT ON audit_logs
      WHEN NEW.action = 'user_role_assignment' BEGIN SELECT RAISE(ABORT, 'Fixture audit failure'); END
    `);
    expect(request('users:create', member)).toMatchObject({ errorCode: 'INTERNAL_ERROR' });
    expect(db.prepare('SELECT id FROM users WHERE username = ?').get(member.username)).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) FROM user_roles').pluck().get()).toBe(1);
    db.exec('DROP TRIGGER fail_assignment_audit');
  } finally {
    logger.mockRestore();
  }
  expect(request('users:create', member)).toMatchObject({ ok: true });
  const record = db.prepare(`
    SELECT actor.username AS actor, subject.username AS subject, a.new_values AS details, a.result
    FROM audit_logs a JOIN users actor ON actor.id = a.user_id
    JOIN users subject ON subject.id = a.entity_id WHERE a.action = 'user_role_assignment'
  `).get();
  expect(record).toEqual({
    actor: setup.username, subject: member.username,
    details: JSON.stringify({ username: member.username, roleIds: [role] }), result: 'success',
  });
});

it('rechecks live authorization before returning pending integrity findings', async () => {
  const db = getDatabase();
  let finish: (() => void) | undefined;
  mockHandle.mockClear();
  registerIpcHandlers(new AccountingService(db, requireSession), {
    start: () => new Promise((resolve) => { finish = () => resolve([]); }),
    cancel: () => false,
  });
  expect(request('auth:setup', setup)).toMatchObject({ ok: true });
  const response = request('accounting:integrity-check');
  expect(finish).toBeDefined();
  db.prepare(`
    DELETE FROM role_permissions
    WHERE permission_id = (SELECT id FROM permissions WHERE code = 'accounting.integrity.view')
  `).run();
  finish?.();
  await expect(response).resolves.toMatchObject({ ok: false, errorCode: 'FORBIDDEN' });
});

it('validates account lookup and write IPC and enforces live chart permissions', () => {
  expect(request('accounts:lookup', { context: 'general' })).toMatchObject({ errorCode: 'UNAUTHORIZED' });
  request('auth:setup', setup);
  const db = getDatabase();
  const input = { code: '0007', nameAr: 'أصول', nameEn: 'Assets', accountType: 'assets',
    subtype: 'current_assets', normalBalance: 'debit', isPosting: false };
  expect(request('accounts:create', { ...input, actorId: 'other' })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('accounts:create', { ...input, isPosting: 'false' })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('accounts:create', input)).toMatchObject({ ok: true });
  const id = db.prepare('SELECT id FROM accounts WHERE code = ?').pluck().get(input.code);
  expect(request('accounts:lookup', { context: 'general' }, 'other-frame')).toMatchObject({ errorCode: 'FORBIDDEN' });
  for (const patch of [{ page: 0 }, { pageSize: 101 }, { active: 'false' }, { sortBy: 'code DESC' },
    { context: 'subsidiary' }, { search: 'x'.repeat(129) }, { actorId: 'other' }]) {
    expect(request('accounts:lookup', { context: 'general', ...patch })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  }
  expect(request('accounts:update', { id, patch: { nameEn: 'Updated', actorId: 'other' } })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('accounts:lookup', { context: 'parent-account', search: '0007' })).toMatchObject({ ok: true, data: { total: 1 } });
  expect(db.prepare('SELECT u.username, a.action FROM audit_logs a JOIN users u ON u.id = a.user_id WHERE a.entity_id = ?')
    .get(id)).toEqual({ username: 'admin', action: 'account_create' });
  const role = db.prepare("SELECT id FROM roles WHERE name = 'Read-Only User'").pluck().get();
  const reader = { username: 'chart-readonly', password: 'reader chart password', roleIds: [role] };
  request('users:create', reader);
  request('auth:logout');
  request('auth:login', reader);
  expect(request('accounts:lookup', { context: 'general' })).toMatchObject({ ok: true });
  expect(request('accounts:create', input)).toMatchObject({ errorCode: 'FORBIDDEN' });
  expect(request('accounts:update', { id, patch: { nameEn: 'Denied' } })).toMatchObject({ errorCode: 'FORBIDDEN' });
  expect(request('accounts:delete', { id })).toMatchObject({ errorCode: 'FORBIDDEN' });
  db.prepare('DELETE FROM role_permissions WHERE role_id = ? AND permission_id = (SELECT id FROM permissions WHERE code = ?)')
    .run(role, 'accounts.view');
  seedFoundation(db);
  expect(request('accounts:lookup', { context: 'general' })).toMatchObject({ errorCode: 'FORBIDDEN' });
});


it('validates fiscal calendar IPC and resolves the audit actor from the authenticated session', () => {
  request('auth:setup', setup);
  const db = getDatabase();
  const yearInput = { name: '2026', startDate: '2026-01-01', endDate: '2026-12-31' };
  expect(request('fiscal-years:create', { ...yearInput, actorId: 'spoof' })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('fiscal-years:create', yearInput)).toMatchObject({ ok: true });
  const fiscalYearId = db.prepare('SELECT id FROM fiscal_years').pluck().get() as string;
  const input = { fiscalYearId, name: 'Early January', startDate: '2026-01-01', endDate: '2026-01-15' };
  expect(request('fiscal-periods:create', input, 'other-frame')).toMatchObject({ errorCode: 'FORBIDDEN' });
  expect(request('fiscal-periods:create', { ...input, actorId: 'spoof' })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('fiscal-periods:create', { ...input, endDate: '2026-02-29' })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('fiscal-periods:create', { ...input, endDate: ['2026-01-15'] })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('fiscal-periods:create', input)).toMatchObject({ ok: true, data: { name: input.name } });
  const id = db.prepare('SELECT id FROM fiscal_periods').pluck().get() as string;
  expect(request('fiscal-periods:update', { id, fiscalYearId })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('fiscal-periods:delete', { id, userId: 'spoof' })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  expect(request('fiscal-periods:coverage', { fiscalYearId })).toMatchObject({ ok: true, data: { coveredDays: 15 } });
  expect(db.prepare(`
    SELECT u.username, a.action, a.result FROM audit_logs a JOIN users u ON u.id = a.user_id WHERE a.entity_id = ?
  `).get(id)).toEqual({ username: setup.username, action: 'period_create', result: 'success' });

  const role = db.prepare("SELECT id FROM roles WHERE name = 'Read-Only User'").pluck().get();
  const reader = { username: 'reader', password: 'reader test password', roleIds: [role] };
  expect(request('users:create', reader)).toMatchObject({ ok: true });
  request('auth:logout');
  expect(request('fiscal-periods:delete', { id })).toMatchObject({ errorCode: 'UNAUTHORIZED' });
  expect(request('auth:login', { username: reader.username, password: reader.password })).toMatchObject({ ok: true });
  expect(request('fiscal-periods:coverage', { fiscalYearId })).toMatchObject({ ok: true });
  expect(request('fiscal-years:update', { id: fiscalYearId, name: 'Denied' })).toMatchObject({ errorCode: 'FORBIDDEN' });
  expect(request('fiscal-periods:create', input)).toMatchObject({ errorCode: 'FORBIDDEN' });
  expect(request('fiscal-periods:update', { id, name: 'Denied' })).toMatchObject({ errorCode: 'FORBIDDEN' });
  expect(request('fiscal-periods:delete', { id })).toMatchObject({ errorCode: 'FORBIDDEN' });
  expect(db.prepare('SELECT name FROM fiscal_periods WHERE id = ?').pluck().get(id)).toBe(input.name);
  expect(db.prepare('SELECT COUNT(*) FROM audit_logs WHERE entity_id = ?').pluck().get(id)).toBe(1);
});

it('enforces the complete registered IPC authorization matrix against valid operation fixtures', () => {
  const db = getDatabase();
  function success(channel: string, payload?: unknown) {
    const response = request(channel, payload) as { ok: boolean; data: Record<string, unknown> };
    expect(response.ok ? channel : { channel, response }).toBe(channel);
    return response.data;
  }
  const { user } = success('auth:setup', setup) as { user: { id: string } };
  const roleId = db.prepare<[string], string>('SELECT id FROM roles WHERE name = ?').pluck();
  const roles = ['Administrator', 'Accountant', 'Financial Manager', 'Auditor', 'Read-Only User'];
  const [admin, accountant, manager, auditor, reader] = roles;
  const password = 'test matrix password';
  const roleUsers = roles.map((role, index) => {
    const { id } = success('users:create', { username: 'matrix-' + index, password, roleIds: [roleId.get(role)] });
    return { role, id: id as string };
  });
  const combined = success('users:create', {
    username: 'matrix-combined', password, roleIds: [roleId.get(accountant), roleId.get(auditor)],
  }).id as string;

  const year = (year: number) => ({ name: String(year), startDate: year + '-01-01', endDate: year + '-12-31' });
  const fiscalYearId = success('fiscal-years:create', year(2026)).id;
  const emptyYear = success('fiscal-years:create', year(2027)).id;
  const period = (month: string) => ({
    fiscalYearId, name: 'Period ' + month, startDate: '2026-' + month + '-01', endDate: '2026-' + month + '-28',
  });
  const fiscalPeriodId = success('fiscal-periods:create', period('01')).id;
  const locked = { id: success('fiscal-periods:create', period('02')).id, reason: 'Matrix lock' };
  const closed = { id: success('fiscal-periods:create', period('03')).id, reason: 'Matrix close' };
  success('fiscal-periods:lock', locked);
  success('fiscal-periods:close', closed);
  const unreferencedPeriod = { id: success('fiscal-periods:create', period('04')).id };

  success('accounts:template-init');
  const accountId = db.prepare<[string], string>('SELECT id FROM accounts WHERE code = ?').pluck();
  const account = {
    code: 'MATRIX', nameAr: 'Matrix account', nameEn: 'Matrix account', accountType: 'assets',
    subtype: 'current_assets', normalBalance: 'debit', isPosting: false,
  };
  const unused = { id: success('accounts:create', { ...account, code: 'UNUSED' }).id };
  const inactive = { id: success('accounts:create', { ...account, code: 'INACTIVE' }).id };
  success('accounts:deactivate', inactive);
  success('settings:set', { key: 'matrix', value: 'original' });
  const entry = {
    entryDate: '2026-01-05', accountingEffectiveDate: '2026-01-05', fiscalYearId, fiscalPeriodId,
    entryType: 'general', description: 'Authorization fixture',
    lines: [
      { lineNumber: 1, accountId: accountId.get('1110'), debitAmount: 123 },
      { lineNumber: 2, accountId: accountId.get('3100'), creditAmount: 123 },
    ],
  };
  const draft = () => (success('journal-entries:create-draft', { entry }).entry as { id: string; version: number });
  const editable = draft();
  const approved = draft();
  const original = draft();
  const anotherAdmin = roleUsers[0].id;
  windowSession.start(anotherAdmin, 1);
  expect(request('journal-entries:approve', { id: approved.id })).toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  success('journal-entries:approve', { id: approved.id, expectedVersion: approved.version });
  success('journal-entries:approve', { id: original.id, expectedVersion: original.version });
  success('journal-entries:post', { id: original.id });

  const everybody = roles;
  const accountingWriters = [admin, accountant, manager];
  const financialWriters = [admin, manager];
  const auditReaders = [admin, manager, auditor];
  const administrative = [admin];
  type Operation = [channel: string, payload: unknown, permitted: string[]];
  const id = { id: editable.id };
  const operations: Operation[] = [
    ['auth:me', undefined, everybody],
    ['auth:change-password', { oldPassword: password, newPassword: 'matrix changed password' }, everybody],
    ['users:create', { username: 'valid-candidate', password, roleIds: [roleId.get(reader)] }, administrative],
    ['users:list', {}, administrative], ['roles:list', undefined, administrative],
    ['permissions:list', undefined, administrative],
    ['app:locale', { locale: 'ar' }, everybody], ['app:theme', { theme: 'dark' }, everybody],
    ['app:info', undefined, everybody], ['db:integrity', undefined, administrative],
    ['settings:get', { key: 'matrix' }, administrative], ['settings:list', undefined, administrative],
    ['settings:set', { key: 'matrix', value: 'updated' }, administrative],
    ['accounts:list', {}, everybody], ['accounts:get', unused, everybody], ['accounts:tree', {}, everybody],
    ['accounts:lookup', { context: 'general' }, everybody], ['accounts:report-groups', undefined, everybody],
    ['accounts:create', account, accountingWriters], ['accounts:template-init', undefined, accountingWriters],
    ['accounts:update', { ...unused, patch: { nameEn: 'Updated' } }, accountingWriters],
    ['accounts:delete', unused, financialWriters], ['accounts:deactivate', unused, accountingWriters],
    ['accounts:reactivate', inactive, financialWriters],
    ['fiscal-years:list', undefined, everybody], ['fiscal-years:get', { id: fiscalYearId }, everybody],
    ['fiscal-years:create', year(2028), financialWriters],
    ['fiscal-years:update', { id: fiscalYearId, name: 'Renamed year' }, financialWriters],
    ['fiscal-periods:list', { fiscalYearId }, everybody], ['fiscal-periods:coverage', { fiscalYearId }, everybody],
    ['fiscal-periods:create', period('05'), financialWriters],
    ['fiscal-periods:update', { ...unreferencedPeriod, name: 'Renamed period' }, financialWriters],
    ['fiscal-periods:delete', unreferencedPeriod, financialWriters],
    ['fiscal-periods:generate', { fiscalYearId: emptyYear }, financialWriters],
    ['fiscal-periods:open', locked, financialWriters], ['fiscal-periods:unlock', locked, financialWriters],
    ['fiscal-periods:lock', { ...unreferencedPeriod, reason: 'Lock' }, financialWriters],
    ['fiscal-periods:close', { ...unreferencedPeriod, reason: 'Close' }, financialWriters],
    ['fiscal-periods:reopen', closed, financialWriters],
    ['journal-entries:list', {}, everybody], ['journal-entries:get', id, everybody],
    ['journal-entries:options', undefined, everybody], ['journal-entries:validate', id, everybody],
    ['journal-entries:audit', id, auditReaders], ['audit-logs:list', {}, auditReaders],
    ['journal-entries:create-draft', { entry }, accountingWriters],
    ['journal-entries:update-draft', { ...id, expectedVersion: editable.version, entry }, accountingWriters],
    ['journal-entries:delete-draft', id, accountingWriters], ['journal-entries:duplicate', id, accountingWriters],
    ['journal-entries:approve', { ...id, expectedVersion: editable.version }, financialWriters],
    ['journal-entries:return-for-editing', { id: approved.id }, financialWriters],
    ['journal-entries:post', { id: approved.id }, financialWriters],
    ['journal-entries:reverse', { id: original.id, effectiveDate: '2026-01-06', reason: 'Correction' }, financialWriters],
    ['accounting:integrity-check', undefined, auditReaders],
    ['accounting:integrity-cancel', undefined, auditReaders],
    ['accounting:settings-list', undefined, financialWriters],
    ['accounting:settings-set', { key: 'journal.approval_required', value: 'true' }, financialWriters],
  ];
  const publicChannels = ['auth:status', 'auth:setup', 'auth:login', 'auth:logout', 'app:preferences'];
  expect([...operations.map(([channel]) => channel), ...publicChannels].sort()).toEqual([...FOUNDATION_CHANNELS].sort());
  const changes = db.prepare<[], number>('SELECT total_changes()').pluck();
  const clock = jest.spyOn(Date, 'now');
  const loginTime = Date.now();
  function verify(channel: string, payload: unknown, subject: string, expected?: string) {
    db.exec('SAVEPOINT matrix_operation');
    try {
      const before = changes.get();
      const response = request(channel, payload);
      expect({ subject, channel, ...(response as object) }).toMatchObject({
        subject, channel, ...(expected ? { ok: false, errorCode: expected } : { ok: true }),
      });
      if (expected) expect(changes.get()).toBe(before);
    } finally {
      db.exec('ROLLBACK TO matrix_operation; RELEASE matrix_operation');
    }
  }
  try {
    for (const [channel, payload, permitted] of operations) {
      for (const member of roleUsers) {
        windowSession.start(member.id, 1);
        verify(channel, payload, member.role, permitted.includes(member.role) ? undefined : 'FORBIDDEN');
      }
      windowSession.start(combined, 1);
      verify(channel, payload, 'Accountant + Auditor', permitted.includes(accountant) || permitted.includes(auditor) ? undefined : 'FORBIDDEN');
      clearSession();
      verify(channel, payload, 'Signed out', 'UNAUTHORIZED');
      windowSession.start('unknown-user', 1);
      verify(channel, payload, 'Unknown user', 'UNAUTHORIZED');
      db.prepare("UPDATE users SET status = 'inactive' WHERE id = ?").run(combined);
      windowSession.start(combined, 1);
      verify(channel, payload, 'Inactive user', 'UNAUTHORIZED');
      db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(combined);
      clock.mockReturnValue(loginTime);
      windowSession.start(anotherAdmin, 1);
      clock.mockReturnValue(loginTime + 30 * 60 * 1000);
      verify(channel, payload, 'Expired session', 'UNAUTHORIZED');
      clock.mockReset();
      clock.mockImplementation(() => loginTime);
    }
    db.exec('SAVEPOINT revoked_grants');
    try {
      db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId.get(admin));
      for (const [channel, payload, permitted] of operations) {
        if (permitted === everybody) continue;
        windowSession.start(anotherAdmin, 1);
        verify(channel, payload, 'Revoked Administrator', 'FORBIDDEN');
      }
    } finally {
      db.exec('ROLLBACK TO revoked_grants; RELEASE revoked_grants');
    }
  } finally {
    clock.mockRestore();
    windowSession.start(user.id, 1);
  }
});
