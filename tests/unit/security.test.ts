/** @jest-environment node */
import { hashPassword, verifyPassword } from '../../src/main/core/security/password';
import { ForbiddenError, ErrorCode, ValidationError } from '../../src/main/core/errors/AppError';
import { FirstRunSetupSchema, LoginRequestSchema, ThemeSchema, validate } from '../../src/shared/contracts/schemas';

it('hashes the exact password with independent random salts', () => {
  const password = ' unusual password ';
  const first = hashPassword(password);
  const second = hashPassword(password);
  expect(first.salt).toMatch(/^[0-9a-f]{32}$/);
  expect(first.hash).toMatch(/^[0-9a-f]{128}$/);
  expect(first.salt).not.toBe(second.salt);
  expect(first.hash).not.toBe(second.hash);
  expect(verifyPassword(password, first.hash, first.salt)).toBe(true);
  expect(verifyPassword(password.trim(), first.hash, first.salt)).toBe(false);
  expect(verifyPassword(password, 'bad', first.salt)).toBe(false);
});

it('normalizes usernames and preserves passwords through validation', () => {
  expect(validate(LoginRequestSchema, { username: ' admin ', password: ' pass ' })).toEqual({
    ok: true, value: { username: 'admin', password: ' pass ' },
  });
  expect(validate(FirstRunSetupSchema, { username: 'admin', password: 'short' }).ok).toBe(false);
  expect(validate(ThemeSchema, { theme: 'auto' }).ok).toBe(false);
});

it('provides stable error categories for IPC', () => {
  expect(new ForbiddenError()).toMatchObject({ code: ErrorCode.FORBIDDEN, statusCode: 403 });
  expect(new ValidationError('invalid')).toMatchObject({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400 });
});
