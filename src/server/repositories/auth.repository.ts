import type { UserProfile } from '../../shared/types/domain';
import type { ActiveSessionRecord, AdminRecoveryKeyStatus } from '../../shared/types/security';
import type { DatabaseAdapter, SqlParam } from '../database/types';

interface UserRow {
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  password_hash: string;
  role_id: number;
  role_code: string;
  role_name_ar: string;
  is_active: number;
  must_change_password: number;
  failed_login_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
}

export interface UserWithSecret {
  profile: UserProfile;
  passwordHash: string;
  failedLoginAttempts: number;
  lockedUntil: string | null;
}

interface RecoveryKeyRow {
  id: number;
  key_hash: string;
  key_hint: string;
  is_active: number;
  used_at: string | null;
  created_at: string;
}

interface SessionRow {
  id: number;
  user_id: number;
  username: string;
  full_name: string;
  role_name_ar: string;
  token_hash: string;
  created_at: string;
  expires_at: string;
}

export class AuthRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  public countUsers(): number {
    const row = this.db.get<{ total: number }>('SELECT COUNT(*) AS total FROM users;');
    return Number(row?.total ?? 0);
  }

  public getPermissionsForRole(roleId: number): string[] {
    const rows = this.db.all<{ code: string }>(
      `SELECT p.code
       FROM permissions p
       INNER JOIN role_permissions rp ON rp.permission_id = p.id
       WHERE rp.role_id = ?
       ORDER BY p.code ASC;`,
      [roleId]
    );
    return rows.map((r) => r.code);
  }

  private mapUserRow(row: UserRow): UserProfile {
    return {
      id: Number(row.id),
      username: row.username,
      fullName: row.full_name,
      email: row.email,
      phone: row.phone,
      roleId: Number(row.role_id),
      roleCode: row.role_code,
      roleNameAr: row.role_name_ar,
      isActive: Number(row.is_active) === 1,
      mustChangePassword: Number(row.must_change_password ?? 0) === 1,
      lastLoginAt: row.last_login_at,
      createdAt: row.created_at,
      permissions: this.getPermissionsForRole(Number(row.role_id)),
    };
  }

  public findUserByUsername(username: string): UserWithSecret | null {
    const row = this.db.get<UserRow>(
      `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.password_hash,
              u.role_id, r.code AS role_code, r.name_ar AS role_name_ar,
              u.is_active, u.must_change_password, u.failed_login_attempts,
              u.locked_until, u.last_login_at, u.created_at
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       WHERE LOWER(u.username) = LOWER(?)
       LIMIT 1;`,
      [username.trim()]
    );

    if (!row) {
      return null;
    }

    return {
      profile: this.mapUserRow(row),
      passwordHash: row.password_hash,
      failedLoginAttempts: Number(row.failed_login_attempts ?? 0),
      lockedUntil: row.locked_until,
    };
  }

  public findUserWithSecretById(userId: number): UserWithSecret | null {
    const row = this.db.get<UserRow>(
      `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.password_hash,
              u.role_id, r.code AS role_code, r.name_ar AS role_name_ar,
              u.is_active, u.must_change_password, u.failed_login_attempts,
              u.locked_until, u.last_login_at, u.created_at
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?
       LIMIT 1;`,
      [userId]
    );

    if (!row) {
      return null;
    }

    return {
      profile: this.mapUserRow(row),
      passwordHash: row.password_hash,
      failedLoginAttempts: Number(row.failed_login_attempts ?? 0),
      lockedUntil: row.locked_until,
    };
  }

  public findUserById(userId: number): UserProfile | null {
    const found = this.findUserWithSecretById(userId);
    return found ? found.profile : null;
  }

  public createInitialAdmin(params: {
    username: string;
    fullName: string;
    phone: string | null;
    passwordHash: string;
    storeName: string;
    recoveryKeyHash: string;
    recoveryKeyHint: string;
  }): UserProfile {
    return this.db.transaction(() => {
      const existingCount = this.countUsers();
      if (existingCount > 0) {
        throw new Error('ADMIN_ALREADY_INITIALIZED');
      }

      const adminRole = this.db.get<{ id: number }>(
        'SELECT id FROM roles WHERE code = ? LIMIT 1;',
        ['admin']
      );
      if (!adminRole) {
        throw new Error('ADMIN_ROLE_MISSING');
      }

      const now = new Date().toISOString();
      const inserted = this.db.run(
        `INSERT INTO users (
           username, full_name, phone, password_hash, role_id, is_active,
           password_changed_at, last_login_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?);`,
        [
          params.username.trim(),
          params.fullName.trim(),
          params.phone || null,
          params.passwordHash,
          adminRole.id,
          now,
          now,
          now,
          now,
        ]
      );

      const newUserId = Number(inserted.lastInsertRowid);

      this.db.run(
        `UPDATE store_settings
         SET store_name = ?, updated_by = ?, updated_at = ?
         WHERE id = 1;`,
        [params.storeName.trim(), newUserId, now]
      );

      this.db.run(
        `INSERT INTO admin_recovery_keys (key_hash, key_hint, created_by, is_active, created_at)
         VALUES (?, ?, ?, 1, ?);`,
        [params.recoveryKeyHash, params.recoveryKeyHint, newUserId, now]
      );

      const user = this.findUserById(newUserId);
      if (!user) {
        throw new Error('USER_CREATION_FAILED');
      }
      return user;
    });
  }

  public touchLastLogin(userId: number): void {
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE users
       SET last_login_at = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
       WHERE id = ?;`,
      [now, now, userId]
    );
  }

  public recordFailedLoginAttempt(
    userId: number,
    maxAttempts: number,
    lockoutMinutes: number
  ): { failedAttempts: number; lockedUntil: string | null } {
    const row = this.db.get<{ failed_login_attempts: number }>(
      'SELECT failed_login_attempts FROM users WHERE id = ?;',
      [userId]
    );
    const nextAttempts = Number(row?.failed_login_attempts ?? 0) + 1;
    const now = new Date();
    const lockedUntil =
      nextAttempts >= maxAttempts
        ? new Date(now.getTime() + lockoutMinutes * 60 * 1000).toISOString()
        : null;

    this.db.run(
      `UPDATE users
       SET failed_login_attempts = ?, locked_until = ?, updated_at = ?
       WHERE id = ?;`,
      [nextAttempts, lockedUntil, now.toISOString(), userId]
    );

    return { failedAttempts: nextAttempts, lockedUntil };
  }

  public updatePasswordHash(
    userId: number,
    passwordHash: string,
    options?: { mustChangePassword?: boolean; clearLockout?: boolean; updatedBy?: number | null }
  ): void {
    const now = new Date().toISOString();
    const mustChange = options?.mustChangePassword ? 1 : 0;
    const clearLock = options?.clearLockout !== false;
    this.db.run(
      `UPDATE users
       SET password_hash = ?,
           password_changed_at = ?,
           must_change_password = ?,
           failed_login_attempts = CASE WHEN ? = 1 THEN 0 ELSE failed_login_attempts END,
           locked_until = CASE WHEN ? = 1 THEN NULL ELSE locked_until END,
           updated_by = COALESCE(?, updated_by),
           updated_at = ?
       WHERE id = ?;`,
      [
        passwordHash,
        now,
        mustChange,
        clearLock ? 1 : 0,
        clearLock ? 1 : 0,
        options?.updatedBy ?? null,
        now,
        userId,
      ]
    );
  }

  public createSession(userId: number, tokenHash: string, expiresAt: string): void {
    this.db.run(
      'INSERT INTO user_sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?);',
      [userId, tokenHash, expiresAt]
    );
  }

  public findActiveSessionUser(tokenHash: string): UserProfile | null {
    const now = new Date().toISOString();
    const session = this.db.get<{ user_id: number }>(
      `SELECT user_id
       FROM user_sessions
       WHERE token_hash = ?
         AND revoked_at IS NULL
         AND expires_at > ?
       LIMIT 1;`,
      [tokenHash, now]
    );
    if (!session) {
      return null;
    }
    const user = this.findUserById(Number(session.user_id));
    if (!user || !user.isActive) {
      return null;
    }
    return user;
  }

  public revokeSession(tokenHash: string): void {
    const now = new Date().toISOString();
    this.db.run(
      'UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL;',
      [now, tokenHash]
    );
  }

  public revokeSessionById(sessionId: number, restrictUserId?: number): boolean {
    const now = new Date().toISOString();
    const res = restrictUserId
      ? this.db.run(
          'UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL;',
          [now, sessionId, restrictUserId]
        )
      : this.db.run(
          'UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL;',
          [now, sessionId]
        );
    return res.changes > 0;
  }

  public revokeAllUserSessions(userId: number, exceptTokenHash?: string): number {
    const now = new Date().toISOString();
    const res = exceptTokenHash
      ? this.db.run(
          `UPDATE user_sessions
           SET revoked_at = ?
           WHERE user_id = ? AND revoked_at IS NULL AND token_hash <> ?;`,
          [now, userId, exceptTokenHash]
        )
      : this.db.run(
          `UPDATE user_sessions
           SET revoked_at = ?
           WHERE user_id = ? AND revoked_at IS NULL;`,
          [now, userId]
        );
    return res.changes;
  }

  public listActiveSessions(options?: {
    userId?: number;
    currentTokenHash?: string;
  }): ActiveSessionRecord[] {
    const now = new Date().toISOString();
    const conditions = ['s.revoked_at IS NULL', 's.expires_at > ?'];
    const params: SqlParam[] = [now];
    if (options?.userId) {
      conditions.push('s.user_id = ?');
      params.push(options.userId);
    }

    const rows = this.db.all<SessionRow>(
      `SELECT s.id, s.user_id, u.username, u.full_name, r.name_ar AS role_name_ar,
              s.token_hash, s.created_at, s.expires_at
       FROM user_sessions s
       INNER JOIN users u ON u.id = s.user_id
       INNER JOIN roles r ON r.id = u.role_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY s.id DESC
       LIMIT 100;`,
      params
    );

    return rows.map((row) => ({
      id: Number(row.id),
      userId: Number(row.user_id),
      username: row.username,
      fullName: row.full_name,
      roleNameAr: row.role_name_ar,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      isCurrent: Boolean(options?.currentTokenHash && row.token_hash === options.currentTokenHash),
    }));
  }

  public saveAdminRecoveryKey(params: {
    keyHash: string;
    keyHint: string;
    createdBy: number | null;
  }): { createdAt: string } {
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.run('UPDATE admin_recovery_keys SET is_active = 0 WHERE is_active = 1;');
      this.db.run(
        `INSERT INTO admin_recovery_keys (key_hash, key_hint, created_by, is_active, created_at)
         VALUES (?, ?, ?, 1, ?);`,
        [params.keyHash, params.keyHint, params.createdBy, now]
      );
    });
    return { createdAt: now };
  }

  public getActiveAdminRecoveryKey(): RecoveryKeyRow | null {
    return (
      this.db.get<RecoveryKeyRow>(
        `SELECT id, key_hash, key_hint, is_active, used_at, created_at
         FROM admin_recovery_keys
         WHERE is_active = 1
         ORDER BY id DESC
         LIMIT 1;`
      ) ?? null
    );
  }

  public markRecoveryKeyUsed(id: number): void {
    const now = new Date().toISOString();
    this.db.run('UPDATE admin_recovery_keys SET is_active = 0, used_at = ? WHERE id = ?;', [
      now,
      id,
    ]);
  }

  public getRecoveryKeyStatus(envOverrideConfigured: boolean): AdminRecoveryKeyStatus {
    const active = this.getActiveAdminRecoveryKey();
    const lastUsed = this.db.get<{ used_at: string | null }>(
      `SELECT used_at FROM admin_recovery_keys WHERE used_at IS NOT NULL ORDER BY id DESC LIMIT 1;`
    );
    return {
      configured: Boolean(active) || envOverrideConfigured,
      keyHint: active?.key_hint ?? null,
      createdAt: active?.created_at ?? null,
      lastUsedAt: lastUsed?.used_at ?? null,
      envOverrideConfigured,
    };
  }
}
