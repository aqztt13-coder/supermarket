import crypto from 'node:crypto';

const KEY_LENGTH = 64;
const PBKDF2_ITERATIONS = 310_000;
const PBKDF2_DIGEST = 'sha512';
const LEGACY_SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 16384,
  r: 8,
  p: 1,
};

/**
 * Hashes a plaintext password using PBKDF2-HMAC-SHA512 (310,000 iterations) with a unique 16-byte random salt.
 * Never stores plaintext passwords and requires zero native C++ bindings for offline Windows Electron packaging.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, KEY_LENGTH, PBKDF2_DIGEST);
  return `pbkdf2_sha512$${PBKDF2_ITERATIONS}$${salt}$${derived.toString('hex')}`;
}

/**
 * Constant-time password verification supporting both PBKDF2-SHA512 and legacy scrypt hashes.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash) {
    return false;
  }

  const parts = storedHash.split('$');

  if (parts.length === 4 && parts[0] === 'pbkdf2_sha512') {
    const iterations = Number.parseInt(parts[1] ?? '', 10);
    const salt = parts[2];
    const hexHash = parts[3];
    if (!Number.isInteger(iterations) || iterations < 10_000 || !salt || !hexHash) {
      return false;
    }
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.pbkdf2Sync(password, salt, iterations, expected.length, PBKDF2_DIGEST);
    if (expected.length !== actual.length) {
      return false;
    }
    return crypto.timingSafeEqual(expected, actual);
  }

  if (parts.length === 3 && parts[0] === 'scrypt') {
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) {
      return false;
    }
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length, LEGACY_SCRYPT_OPTIONS);
    if (expected.length !== actual.length) {
      return false;
    }
    return crypto.timingSafeEqual(expected, actual);
  }

  return false;
}

/**
 * Returns true if a stored hash uses a legacy algorithm/lower work factor and should be re-hashed on next login.
 */
export function needsPasswordRehash(storedHash: string): boolean {
  return !storedHash.startsWith(`pbkdf2_sha512$${PBKDF2_ITERATIONS}$`);
}

/**
 * Generates an offline administrator recovery key formatted as MP-XXXX-XXXX-XXXX-XXXX (80 bits entropy).
 */
export function generateAdminRecoveryKey(): {
  plainKey: string;
  keyHash: string;
  keyHint: string;
} {
  const raw = crypto.randomBytes(10).toString('hex').toUpperCase();
  const plainKey = `MP-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}`;
  const normalized = normalizeRecoveryKey(plainKey);
  const keyHash = hashPassword(normalized);
  const keyHint = `MP-****-****-****-${raw.slice(16, 20)}`;
  return { plainKey, keyHash, keyHint };
}

export function normalizeRecoveryKey(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '');
}

export function verifyAdminRecoveryKey(inputKey: string, storedHash: string): boolean {
  const normalized = normalizeRecoveryKey(inputKey);
  if (!normalized || normalized.length < 8) {
    return false;
  }
  return verifyPassword(normalized, storedHash);
}
