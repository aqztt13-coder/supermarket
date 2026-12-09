export interface PasswordPolicyResult {
  valid: boolean;
  errors: string[];
  strength: 'weak' | 'fair' | 'strong';
  score: number;
}

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password1',
  'password123',
  'admin123',
  'admin1234',
  'qwerty12',
  'qwerty123',
  '00000000',
  '11111111',
  'abcd1234',
  'marketpro',
]);

/**
 * Evaluates a plaintext password against MARKET PRO password security rules.
 * Pure function suitable for both server validation and client strength feedback.
 */
export function evaluatePasswordPolicy(password: string): PasswordPolicyResult {
  const errors: string[] = [];

  if (!password || password.length < 8) {
    errors.push('كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.');
  }
  if (password.length > 128) {
    errors.push('كلمة المرور يجب ألا تتجاوز 128 حرفاً.');
  }
  if (password.trim().length === 0) {
    errors.push('كلمة المرور لا يمكن أن تتكون من مسافات فقط.');
  }

  const hasLetter = /[A-Za-z\u0600-\u06FF]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasUpperAndLower = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const hasSymbol = /[^A-Za-z0-9\u0600-\u06FF\s]/.test(password);

  if (!hasLetter) {
    errors.push('يجب أن تحتوي كلمة المرور على حرف واحد على الأقل.');
  }
  if (!hasDigit) {
    errors.push('يجب أن تحتوي كلمة المرور على رقم واحد على الأقل.');
  }
  if (COMMON_WEAK_PASSWORDS.has(password.trim().toLowerCase())) {
    errors.push('كلمة المرور شائعة جداً وغير آمنة. يرجى اختيار كلمة مرور أقوى.');
  }

  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (hasLetter && hasDigit) score += 1;
  if (hasUpperAndLower || hasSymbol) score += 1;

  const strength: 'weak' | 'fair' | 'strong' =
    errors.length > 0 || score <= 1 ? 'weak' : score >= 3 ? 'strong' : 'fair';

  return {
    valid: errors.length === 0,
    errors,
    strength,
    score,
  };
}

const SENSITIVE_KEY_RE =
  /(password|passwd|pwd|secret|token|hash|recoverykey|recovery_key|credential|apikey|api_key|authorization)/i;

/**
 * Recursively strips/redacts secret fields before persisting audit metadata or before/after snapshots.
 * Guarantees plaintext passwords, hashes, and tokens are never stored in audit_logs.
 */
export function sanitizeAuditValue<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditValue(item, depth + 1)) as unknown as T;
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        output[key] = '[محمي]';
      } else {
        output[key] = sanitizeAuditValue(entry, depth + 1);
      }
    }
    return output as T;
  }
  return value;
}

/**
 * Infers an Arabic-friendly module code for audit entries from action_code or entity_type.
 */
export function inferAuditModuleCode(actionCode: string, entityType: string): string {
  const prefix = actionCode.split('.')[0]?.toLowerCase() ?? '';
  if (prefix === 'auth' || entityType === 'user_sessions' || entityType === 'admin_recovery_keys') {
    return 'auth';
  }
  if (prefix === 'user' || prefix === 'users' || entityType === 'users') return 'employees';
  if (prefix === 'role' || prefix === 'roles' || entityType === 'roles' || entityType === 'role_permissions') {
    return 'roles';
  }
  if (prefix === 'product' || prefix === 'products' || prefix === 'category' || prefix === 'categories') {
    return 'products';
  }
  if (prefix === 'inventory' || prefix === 'stock' || entityType === 'stock_movements' || entityType === 'stock_counts') {
    return 'inventory';
  }
  if (prefix === 'purchase' || prefix === 'purchases' || prefix === 'supplier' || prefix === 'suppliers') {
    return 'purchases';
  }
  if (prefix === 'sale' || prefix === 'sales' || prefix === 'pos' || prefix === 'return' || prefix === 'returns') {
    return 'sales';
  }
  if (prefix === 'customer' || prefix === 'customers' || entityType === 'customers' || entityType === 'customer_receipts') {
    return 'customers';
  }
  if (prefix === 'cash' || entityType === 'cash_sessions' || entityType === 'cash_movements') {
    return 'cash_register';
  }
  if (prefix === 'expense' || prefix === 'expenses' || entityType === 'expenses') {
    return 'expenses';
  }
  if (prefix === 'report' || prefix === 'reports') return 'reports';
  if (prefix === 'store' || prefix === 'settings' || entityType === 'store_settings') {
    return 'settings';
  }
  if (prefix === 'backup' || entityType === 'backups') return 'backup';
  return 'system';
}

/**
 * Checks whether a user profile has at least one of the requested granular permissions.
 * System Administrators (roleCode === 'admin') always have full access.
 */
export function hasAnyPermission(
  user: { roleCode: string; permissions: string[] } | null | undefined,
  ...permissionCodes: Array<string | readonly string[] | undefined>
): boolean {
  if (!user) return false;
  if (user.roleCode === 'admin') return true;
  const flattened: string[] = [];
  for (const entry of permissionCodes) {
    if (!entry) continue;
    if (Array.isArray(entry)) {
      for (const code of entry) {
        if (code) flattened.push(code);
      }
    } else if (typeof entry === 'string') {
      flattened.push(entry);
    }
  }
  if (flattened.length === 0) return true;
  return flattened.some((code) => user.permissions.includes(code));
}

export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const ACCOUNT_LOCKOUT_MINUTES = 15;

export function isAccountLocked(lockedUntilIso: string | null | undefined, nowMs = Date.now()): boolean {
  if (!lockedUntilIso) return false;
  const parsed = Date.parse(lockedUntilIso);
  return Number.isFinite(parsed) && parsed > nowMs;
}
