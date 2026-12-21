/**
 * Application error hierarchy.
 * Standardized error types used across use cases and IPC handlers.
 */

export enum ErrorCode {
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  NOT_FOUND = 'NOT_FOUND',
  UNAUTHORIZED = 'UNAUTHORIZED',
  FORBIDDEN = 'FORBIDDEN',
  ALREADY_EXISTS = 'ALREADY_EXISTS',
  ACCOUNTING_ERROR = 'ACCOUNTING_ERROR',
  UNBALANCED_ENTRY = 'UNBALANCED_ENTRY',
  PERIOD_LOCKED = 'PERIOD_LOCKED',
  PERIOD_CLOSED = 'PERIOD_CLOSED',
  DUPLICATE_POSTING = 'DUPLICATE_POSTING',
  SCAN_IN_PROGRESS = 'SCAN_IN_PROGRESS',
  SCAN_CANCELLED = 'SCAN_CANCELLED',
  DATABASE_ERROR = 'DATABASE_ERROR',
  BACKUP_ERROR = 'BACKUP_ERROR',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly isOperational: boolean;

  constructor(message: string, code: ErrorCode = ErrorCode.INTERNAL_ERROR, statusCode = 500) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, ErrorCode.VALIDATION_ERROR, 400);
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string) {
    super(`${resource} not found`, ErrorCode.NOT_FOUND, 404);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super(message, ErrorCode.UNAUTHORIZED, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden') {
    super(message, ErrorCode.FORBIDDEN, 403);
  }
}

export class AlreadyExistsError extends AppError {
  constructor(resource: string) {
    super(`${resource} already exists`, ErrorCode.ALREADY_EXISTS, 409);
  }
}

export class AccountingError extends AppError {
  constructor(message: string) {
    super(message, ErrorCode.ACCOUNTING_ERROR, 400);
  }
}

export class UnbalancedEntryError extends AppError {
  constructor(difference: number) {
    super(`Journal entry is not balanced. Debit-credit difference: ${difference} minor units`, ErrorCode.UNBALANCED_ENTRY, 400);
  }
}

export class PeriodLockedError extends AppError {
  constructor(period: string) {
    super(`Accounting period "${period}" is locked or closed. Posting is prohibited.`, ErrorCode.PERIOD_LOCKED, 400);
  }
}

export class DuplicatePostingError extends AppError {
  constructor(message = 'Duplicate posting detected. Entry has already been posted.') {
    super(message, ErrorCode.DUPLICATE_POSTING, 409);
  }
}

export class DatabaseError extends AppError {
  readonly cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(`Database error: ${message}`, ErrorCode.DATABASE_ERROR, 500);
    this.cause = cause;
  }
}

export class BackupError extends AppError {
  constructor(message: string) {
    super(message, ErrorCode.BACKUP_ERROR, 500);
  }
}

export default {
  AppError,
  ErrorCode,
  ValidationError,
  NotFoundError,
  UnauthorizedError,
  ForbiddenError,
  AlreadyExistsError,
  AccountingError,
  UnbalancedEntryError,
  PeriodLockedError,
  DuplicatePostingError,
  DatabaseError,
  BackupError,
};
