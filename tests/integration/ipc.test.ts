/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerIpcHandlers } from '../../src/main/ipc/ipcManager';
import { clearSession } from '../../src/main/ipc/session';
import { closeDatabase, getDatabase, openDatabase } from '../../src/main/core/database/connection';
import { runMigrations } from '../../src/main/core/database/migrationRunner';
import { seedFoundation } from '../../src/main/bootstrap/seed';
import { FOUNDATION_CHANNELS } from '../../src/shared/contracts/channels';

const mockHandle = jest.fn<undefined, [string, (event: unknown, payload?: unknown) => unknown]>();
jest.mock('electron', () => ({ ipcMain: { handle: (...args: Parameters<typeof mockHandle>) => mockHandle(...args) }, app: {} }));
jest.mock('../../src/main/bootstrap/app', () => ({
  isTrustedSender: (event: unknown) => event === 'main-frame',
}));

const setup = {
  username: 'admin', password: ' test password ', companyNameAr: 'Test AR', companyNameEn: 'Test EN',
};
let directory: string;

function request(channel: string, payload?: unknown, sender = 'main-frame') {
  const registration = mockHandle.mock.calls.find(([name]) => name === channel);
  if (!registration) throw new Error('Unregistered test channel: ' + channel);
  return registration[1](sender, payload);
}

beforeEach(() => {
  mockHandle.mockClear();
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'accounting-auth-'));
  const db = openDatabase(path.join(directory, 'accounting.sqlite'));
  runMigrations(db, path.resolve(__dirname, '../../migrations'));
  seedFoundation(db);
  registerIpcHandlers();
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
