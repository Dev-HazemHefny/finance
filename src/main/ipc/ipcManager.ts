/**
 * IPC handler manager.
 *
 * Registers all Renderer <-> Main process IPC handlers with:
 *   - Zod runtime request validation
 *   - Main-process authorization (permission checks)
 *   - Standardized IPC response envelopes
 *   - Uniform error handling (no internal details leaked to renderer)
 *
 * Only channels listed in IPC_CHANNELS are exposed through the preload
 * context bridge (explicit channel allowlist).
 */

import { ipcMain, IpcMainInvokeEvent, app } from 'electron';
import crypto from 'crypto';
import type { ZodType } from 'zod';
import { IPC_CHANNELS } from '@shared/contracts/channels';
import {
  validate,
  LoginRequestSchema,
  ListRequestSchema,
  SettingGetSchema,
  SettingSetSchema,
  LocaleSchema,
  ThemeSchema,
  FirstRunSetupSchema,
} from '@shared/contracts/schemas';
import { setSession, clearSession, requireSession } from './session';
import {
  AppError,
  ErrorCode,
  UnauthorizedError,
  NotFoundError,
  AlreadyExistsError,
} from '@main/core/errors/AppError';
import { getDatabase } from '@main/core/database/connection';
import { hashPassword, verifyPassword } from '@main/core/security/password';

export interface HandlerContext {
  session: ReturnType<typeof requireSession>;
  event: IpcMainInvokeEvent;
}

/** Standard success response. */
function okResponse<T>(data: T): { ok: true; data: T; timestamp: string } {
  return { ok: true, data, timestamp: new Date().toISOString() };
}

/** Standard error response. */
function errorResponse(errorCode: string, message: string, statusCode = 500): { ok: false; error: string; errorCode: string; timestamp: string } {
  return {
    ok: false,
    error: message,
    errorCode,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Wrap a handler with session authorization and permission checking.
 */
function withAuth<TReq, TRes>(
  requiredPermission: string | null,
  handler: (ctx: HandlerContext, req: TReq) => Promise<TRes> | TRes,
) {
  return async (event: IpcMainInvokeEvent, payload: TReq): Promise<unknown> => {
    let sessionCtx;
    try {
      sessionCtx = requireSession();
    } catch {
      return errorResponse(ErrorCode.UNAUTHORIZED, 'No authenticated session. Please log in.', 401);
    }

    if (requiredPermission) {
      const permissions = sessionCtx.permissions ?? [];
      if (!permissions.includes(requiredPermission)) {
        return errorResponse(
          ErrorCode.FORBIDDEN,
          `Missing permission: ${requiredPermission}`,
          403,
        );
      }
    }

    try {
      const data = await handler({ session: sessionCtx, event }, payload);
      return okResponse(data);
    } catch (error) {
      return handleError(error);
    }
  };
}

/**
 * Wrap a handler with Zod validation + auth.
 */
function withValidation<TReq, TRes>(
  schema: ZodType<TReq>,
  requiredPermission: string | null,
  handler: (ctx: HandlerContext, req: TReq) => Promise<TRes> | TRes,
) {
  return async (event: IpcMainInvokeEvent, payload: unknown): Promise<unknown> => {
    const result = validate(schema, payload);
    if (!result.ok) {
      return errorResponse(ErrorCode.VALIDATION_ERROR, result.error, 400);
    }
    let sessionCtx;
    try {
      sessionCtx = requireSession();
    } catch {
      return errorResponse(ErrorCode.UNAUTHORIZED, 'No authenticated session. Please log in.', 401);
    }

    if (requiredPermission) {
      const permissions = sessionCtx.permissions ?? [];
      if (!permissions.includes(requiredPermission)) {
        return errorResponse(ErrorCode.FORBIDDEN, `Missing permission: ${requiredPermission}`, 403);
      }
    }

    try {
      const data = await handler({ session: sessionCtx, event }, result.value as TReq);
      return okResponse(data);
    } catch (error) {
      return handleError(error);
    }
  };
}

function withPublicValidation<TReq, TRes>(
  schema: ZodType<TReq>,
  handler: (ctx: HandlerContext | undefined, req: TReq) => Promise<TRes> | TRes,
) {
  return async (_event: IpcMainInvokeEvent, payload: unknown): Promise<unknown> => {
    const result = validate(schema, payload);
    if (!result.ok) {
      return errorResponse(ErrorCode.VALIDATION_ERROR, result.error, 400);
    }
    try {
      const data = await handler(undefined, result.value);
      return okResponse(data);
    } catch (error) {
      return handleError(error);
    }
  };
}

function handleError(error: unknown): { ok: false; error: string; errorCode: string; timestamp: string } {
  if (error instanceof AppError) {
    return errorResponse(error.code, error.message, error.statusCode);
  }
  if (error instanceof Error) {
    // Do not leak stack traces or internal messages to the renderer.
    return errorResponse(ErrorCode.INTERNAL_ERROR, 'An internal error occurred.', 500);
  }
  return errorResponse(ErrorCode.INTERNAL_ERROR, 'An unknown error occurred.', 500);
}

/**
 * Register a handler on a channel. The channel name is cast because the
 * runtime ipcMain API uses strings; the type safety lives in the contracts.
 */
function registerHandler<TReq = unknown, TRes = unknown>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, payload: TReq) => Promise<TRes> | TRes,
): void {
  ipcMain.handle(channel, handler);
}

/* -------------------------------------------------------------------------- */
/* Placeholder handlers for not-yet-implemented modules                       */
/* -------------------------------------------------------------------------- */

function notImplemented(): never {
  throw new NotFoundError('This module is not yet implemented in Phase 1.');
}

const stubWithValidation = (schema: unknown, permission: string | null) =>
  withValidation(schema as ZodType<unknown>, permission, async () => notImplemented());

export function registerIpcHandlers(): void {
  /* ========================================================================
   * Auth (public / session)
   * ======================================================================== */

  registerHandler(
    IPC_CHANNELS.AUTH_STATUS,
    async () => {
      const db = getDatabase();
      const row = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
      return okResponse({ configured: row.count > 0 });
    },
  );

  registerHandler(
    IPC_CHANNELS.AUTH_SETUP,
    withPublicValidation(FirstRunSetupSchema, async (_ctx, req) => {
      const db = getDatabase();
      const count = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
      if (count.count > 0) {
        throw new AlreadyExistsError('First-run administrator setup');
      }

      const now = new Date().toISOString();
      const password = hashPassword(req.password);
      const userId = crypto.randomUUID();
      const administrator = db
        .prepare('SELECT id FROM roles WHERE name = ?')
        .get('Administrator') as { id: string } | undefined;
      if (!administrator) {
        throw new NotFoundError('Administrator role');
      }
      const setup = db.transaction(() => {
        db.prepare(
          `INSERT INTO users (
            id, username, email, full_name, password_hash, salt, status, created_at, updated_at
          ) VALUES (?, ?, NULL, ?, ?, ?, 'active', ?, ?)`,
        ).run(userId, req.username, req.fullName ?? null, password.hash, password.salt, now, now);

        db.prepare(
          'INSERT INTO user_roles (user_id, role_id, created_at) VALUES (?, ?, ?)',
        ).run(userId, administrator.id, now);

        db.prepare(
          `UPDATE companies SET name_ar = ?, name_en = ?, updated_at = ? WHERE id = (
            SELECT id FROM companies LIMIT 1
          )`,
        ).run(req.companyNameAr, req.companyNameEn, now);

        db.prepare(
          `INSERT INTO audit_logs (
            id, user_id, action, module, entity_type, entity_id, new_values, timestamp, result, created_at
          ) VALUES (?, ?, 'setting_change', 'auth', 'user', ?, ?, ?, 'success', ?)`,
        ).run(
          crypto.randomUUID(),
          userId,
          userId,
          JSON.stringify({ username: req.username, role: 'Administrator' }),
          now,
          now,
        );
      });
      setup();

      const permissions = db
        .prepare(
          `SELECT p.code
           FROM role_permissions rp
           JOIN permissions p ON p.id = rp.permission_id
           JOIN user_roles ur ON ur.role_id = rp.role_id
           WHERE ur.user_id = ?`,
        )
        .all(userId) as Array<{ code: string }>;

      setSession({
        userId,
        username: req.username,
        permissions: permissions.map((row) => row.code),
        roleIds: [administrator.id],
      });
      return {
        user: {
          id: userId,
          username: req.username,
          fullName: req.fullName,
          status: 'active' as const,
          roleIds: [administrator.id],
          createdAt: now,
          updatedAt: now,
        },
        token: crypto.randomUUID(),
      };
    }),
  );

  registerHandler(
    IPC_CHANNELS.AUTH_LOGIN,
    withPublicValidation(LoginRequestSchema, async (_ctx, req) => {
      const db = getDatabase();
      const row = db
        .prepare(
          `SELECT id, username, email, full_name, password_hash, salt, status
           FROM users WHERE username = ?`,
        )
        .get(req.username) as
        | {
            id: string;
            username: string;
            email: string | null;
            full_name: string | null;
            password_hash: string;
            salt: string;
            status: 'active' | 'inactive';
          }
        | undefined;

      if (!row || row.status !== 'active' || !verifyPassword(req.password, row.password_hash, row.salt)) {
        throw new UnauthorizedError('Invalid username or password');
      }

      const roleRows = db
        .prepare(
          `SELECT r.id
           FROM roles r JOIN user_roles ur ON ur.role_id = r.id
           WHERE ur.user_id = ?`,
        )
        .all(row.id) as Array<{ id: string }>;
      const permissionRows = db
        .prepare(
          `SELECT DISTINCT p.code
           FROM role_permissions rp
           JOIN permissions p ON p.id = rp.permission_id
           JOIN user_roles ur ON ur.role_id = rp.role_id
           WHERE ur.user_id = ?`,
        )
        .all(row.id) as Array<{ code: string }>;

      setSession({
        userId: row.id,
        username: row.username,
        permissions: permissionRows.map((permission) => permission.code),
        roleIds: roleRows.map((role) => role.id),
      });

      return {
        user: {
          id: row.id,
          username: row.username,
          email: row.email ?? undefined,
          fullName: row.full_name ?? undefined,
          status: row.status,
          roleIds: roleRows.map((role) => role.id),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        token: crypto.randomUUID(),
      };
    }),
  );

  registerHandler(
    IPC_CHANNELS.AUTH_LOGOUT,
    withAuth(null, async () => {
      clearSession();
      return { ok: true };
    }),
  );

  registerHandler(
    IPC_CHANNELS.AUTH_ME,
    withAuth(null, async (ctx) => ({
      user: { id: ctx.session.userId, username: ctx.session.username },
      permissions: ctx.session.permissions,
    })),
  );

  /* ========================================================================
   * Settings (locale/theme) - read requires no special permission
   * ======================================================================== */

  registerHandler(
    IPC_CHANNELS.SETTINGS_GET,
    withValidation(SettingGetSchema, null, async (_ctx, req) => {
      const db = getDatabase();
      const row = db
        .prepare('SELECT value FROM settings WHERE key = ?')
        .get(req.key) as { value: string } | undefined;
      if (!row) {
        throw new NotFoundError(`Setting "${req.key}"`);
      }
      return { value: row.value };
    }),
  );

  registerHandler(
    IPC_CHANNELS.SETTINGS_LIST,
    withAuth(null, async () => {
      const db = getDatabase();
      const rows = db
        .prepare('SELECT key, value, type FROM settings ORDER BY key')
        .all() as Array<{ key: string; value: string; type: string }>;
      return rows;
    }),
  );

  registerHandler(
    IPC_CHANNELS.SETTINGS_SET,
    withValidation(SettingSetSchema, 'settings.manage', async (_ctx, req) => {
      const db = getDatabase();
      const existing = db
        .prepare('SELECT key FROM settings WHERE key = ?')
        .get(req.key);
      if (existing) {
        db.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE key = ?').run(
          req.value,
          new Date().toISOString(),
          req.key,
        );
      } else {
        db.prepare(
          'INSERT INTO settings (id, key, value, type, updated_at) VALUES (?, ?, ?, ?, ?)',
        ).run(
          crypto.randomUUID(),
          req.key,
          req.value,
          'string',
          new Date().toISOString(),
        );
      }
      return { ok: true };
    }),
  );

  registerHandler(
    IPC_CHANNELS.APP_LOCALE,
    withValidation(LocaleSchema, null, async (_ctx, req) => {
      // Persist locale as a setting; applied by renderer.
      const db = getDatabase();
      db.prepare(
        'INSERT INTO settings (id, key, value, type, updated_at) VALUES (?, ?, ?, ?, ?) ' +
          'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      ).run(crypto.randomUUID(), 'app.locale', req.locale, 'string', new Date().toISOString());
      return { ok: true };
    }),
  );

  registerHandler(
    IPC_CHANNELS.APP_THEME,
    withValidation(ThemeSchema, null, async (_ctx, req) => {
      const db = getDatabase();
      db.prepare(
        'INSERT INTO settings (id, key, value, type, updated_at) VALUES (?, ?, ?, ?, ?) ' +
          'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      ).run(crypto.randomUUID(), 'app.theme', req.theme, 'string', new Date().toISOString());
      return { ok: true };
    }),
  );

  /* ========================================================================
   * App info / integrity
   * ======================================================================== */

  registerHandler(
    IPC_CHANNELS.APP_INFO,
    withAuth(null, async () => ({
      version: process.env.APP_VERSION || '1.0.0',
      platform: process.platform,
      userDataPath: app.getPath('userData'),
    })),
  );

  registerHandler(
    IPC_CHANNELS.DB_INTEGRITY,
    withAuth(null, async () => {
      const db = getDatabase();
      const integrity = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      const foreignKeys = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      const journalMode = db.prepare('PRAGMA journal_mode').get() as { journal_mode: string };
      return {
        ok: integrity.integrity_check === 'ok',
        details: `integrity_check=${integrity.integrity_check}; foreign_keys=${foreignKeys.foreign_keys}; journal_mode=${journalMode.journal_mode}`,
      };
    }),
  );

  /* ========================================================================
   * Not-yet-implemented modules (stubs return 404/not-implemented)
   * ======================================================================== */

  const stubbedChannels: [string, unknown, string | null][] = [
    [IPC_CHANNELS.USERS_LIST, ListRequestSchema, 'users.view'],
    [IPC_CHANNELS.USERS_CREATE, null, 'users.manage'],
    [IPC_CHANNELS.ROLES_LIST, null, 'users.view'],
    [IPC_CHANNELS.PERMISSIONS_LIST, null, 'users.view'],
    [IPC_CHANNELS.ACCOUNTS_LIST, ListRequestSchema, 'accounts.view'],
    [IPC_CHANNELS.ACCOUNTS_TREE, null, 'accounts.view'],
    [IPC_CHANNELS.JOURNAL_ENTRIES_LIST, ListRequestSchema, 'journal_entries.view'],
    [IPC_CHANNELS.GENERAL_LEDGER, null, 'reports.view'],
    [IPC_CHANNELS.TRIAL_BALANCE, null, 'reports.view'],
    [IPC_CHANNELS.CUSTOMERS_LIST, ListRequestSchema, 'customers.manage'],
    [IPC_CHANNELS.SUPPLIERS_LIST, ListRequestSchema, 'suppliers.manage'],
    [IPC_CHANNELS.BACKUP_CREATE, null, 'backup.create'],
    [IPC_CHANNELS.BACKUP_LIST, null, 'backup.create'],
    [IPC_CHANNELS.AUDIT_LOGS_LIST, ListRequestSchema, 'reports.view'],
  ];

  for (const [channel, schema, permission] of stubbedChannels) {
    registerHandler(channel, stubWithValidation(schema, permission));
  }
}

export default { registerIpcHandlers };
