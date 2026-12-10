/**
 * Password hashing using Node.js crypto.scrypt.
 * Never stores plaintext passwords. Uses a random 16-byte salt per password.
 */

import crypto from 'crypto';

const SALT_LENGTH = 16;
const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 65536, maxmem: 128 * 1024 * 1024 };

export interface HashResult {
  hash: string;
  salt: string;
}

/**
 * Hash a plaintext password with scrypt.
 * Returns the separately stored hex-encoded salt and hash.
 */
export function hashPassword(password: string): HashResult {
  if (!password || password.length < 8) {
    throw new Error('Password must be at least 8 characters long');
  }
  const salt = crypto.randomBytes(SALT_LENGTH).toString('hex');
  const derived = crypto.scryptSync(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return { hash: derived.toString('hex'), salt };
}

/**
 * Verify a plaintext password against a stored `salt:hash`.
 */
export function verifyPassword(password: string, hash: string, salt: string): boolean {
  if (!hash || !salt) {
    return false;
  }
  try {
    const derived = crypto.scryptSync(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
    const stored = Buffer.from(hash, 'hex');
    return stored.length === derived.length && crypto.timingSafeEqual(stored, derived);
  } catch {
    return false;
  }
}

export default { hashPassword, verifyPassword };
