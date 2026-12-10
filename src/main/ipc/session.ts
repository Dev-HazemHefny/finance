import { UserStatus } from '@shared/enums';
import { getDatabase } from '../core/database/connection';
import { ForbiddenError, UnauthorizedError } from '../core/errors/AppError';

let sessionUserId: string | undefined;

export function setSession(userId: string): void {
  sessionUserId = userId;
}

export function clearSession(): void {
  sessionUserId = undefined;
}

export function requireSession(permission?: string) {
  const db = getDatabase();
  const user = sessionUserId && db.prepare<[string], {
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
