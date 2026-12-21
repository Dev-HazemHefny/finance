import { UserStatus } from '@shared/enums';
import { getDatabase } from '../core/database/connection';
import { ForbiddenError, UnauthorizedError } from '../core/errors/AppError';

const defaultIdleMs = 30 * 60 * 1000;
const configuredIdleMs = Number(process.env.ACCOUNTING_SESSION_IDLE_MS);
const idleMs = Number.isSafeInteger(configuredIdleMs) && configuredIdleMs > 0
  ? configuredIdleMs : defaultIdleMs;

export class WindowSession {
  private active?: { userId: string; owner: number; lastActivity: number };

  constructor(private readonly timeout: number, private readonly now: () => number = Date.now) {}

  start(userId: string, owner: number): void {
    this.active = { userId, owner, lastActivity: this.now() };
  }

  clear(owner?: number): void {
    if (owner === undefined || this.active?.owner === owner) this.active = undefined;
  }

  userId(owner?: number): string | undefined {
    const active = this.active;
    if (!active || (owner !== undefined && active.owner !== owner)) return undefined;
    const elapsed = this.now() - active.lastActivity;
    if (elapsed < 0 || elapsed >= this.timeout) {
      this.clear();
      return undefined;
    }
    return active.userId;
  }

  recordActivity(owner: number): void {
    if (this.userId(owner) && this.active) this.active.lastActivity = this.now();
  }
}

export const windowSession = new WindowSession(idleMs, () => Date.now());

export function clearSession(owner?: number): void {
  windowSession.clear(owner);
}

export function requireSession(permission?: string, owner?: number) {
  const sessionUserId = windowSession.userId(owner);
  if (!sessionUserId) throw new UnauthorizedError('No authenticated session. Please log in.');
  const db = getDatabase();
  const user = db.prepare<[string], {
    id: string; username: string; email: string | null; fullName: string | null;
    status: UserStatus.ACTIVE; createdAt: string; updatedAt: string;
  }>(`
    SELECT id, username, email, full_name AS fullName, status, created_at AS createdAt, updated_at AS updatedAt
    FROM users WHERE id = ? AND status = 'active'
  `).get(sessionUserId);
  if (!user) {
    clearSession();
    throw new UnauthorizedError('No authenticated session. Please log in.');
  }

  const roleIds = db.prepare<[string], string>(
    'SELECT role_id FROM user_roles WHERE user_id = ? ORDER BY role_id',
  ).pluck().all(user.id);
  const permissions = db.prepare<[string], string>(`
    SELECT DISTINCT p.code FROM user_roles ur
    JOIN role_permissions rp ON rp.role_id = ur.role_id
    JOIN permissions p ON p.id = rp.permission_id
    WHERE ur.user_id = ? ORDER BY p.code
  `).pluck().all(user.id);
  if (permission && !permissions.includes(permission)) throw new ForbiddenError('Permission denied.');

  return {
    user: { ...user, email: user.email ?? undefined, fullName: user.fullName ?? undefined, roleIds },
    permissions,
  };
}
