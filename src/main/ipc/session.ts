/**
 * IPC session context.
 * Tracks the currently authenticated user for the lifetime of the application.
 * This is a single-user desktop application; one interactive session at a time.
 */

export interface SessionContext {
  userId: string;
  username: string;
  permissions: string[];
  roleIds: string[];
}

let session: SessionContext | null = null;

export function setSession(ctx: SessionContext): void {
  session = ctx;
}

export function getSession(): SessionContext | null {
  return session;
}

export function clearSession(): void {
  session = null;
}

export function requireSession(): SessionContext {
  if (!session) {
    const err = new Error('No authenticated session') as Error & { code?: string };
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  return session;
}

export default { setSession, getSession, clearSession, requireSession };
