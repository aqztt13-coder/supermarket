import type { ManagedUserRecord, PermissionItem, RoleRecord } from '../../shared/types/security';
import { isAccountLocked } from '../../shared/utils/securityPolicy';
import type { DatabaseAdapter, SqlParam } from '../database/types';

interface ManagedUserRow {
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role_id: number;
  role_code: string;
  role_name_ar: string;
  is_active: number;
  failed_login_attempts: number;
  locked_until: string | null;
  must_change_password: number;
  last_login_at: string | null;
  password_changed_at: string | null;
  active_sessions_count: number;
  created_at: string;
  updated_at: string;
}

interface RoleRow {
  id: number;
  code: string;
  name_ar: string;
  description_ar: string | null;
  is_system: number;
  users_count: number;
  created_at: string;
  updated_at: string;
}

interface PermissionRow {
  id: number;
  code: string;
  module_code: string;
  name_ar: string;
  description_ar: string | null;
}

export class UserRoleRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  private mapManagedUser(row: ManagedUserRow): ManagedUserRecord {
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
      isLocked: isAccountLocked(row.locked_until),
      lockedUntil: row.locked_until,
      failedLoginAttempts: Number(row.failed_login_attempts ?? 0),
      mustChangePassword: Number(row.must_change_password ?? 0) === 1,
      lastLoginAt: row.last_login_at,
      passwordChangedAt: row.password_changed_at,
      activeSessionsCount: Number(row.active_sessions_count ?? 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  public listUsers(filters?: {
    search?: string;
    roleId?: number;
    status?: 'all' | 'active' | 'inactive' | 'locked';
  }): ManagedUserRecord[] {
    const now = new Date().toISOString();
    const conditions: string[] = [];
    const params: SqlParam[] = [now];

    if (filters?.search && filters.search.trim()) {
      const like = `%${filters.search.trim()}%`;
      conditions.push(
        '(LOWER(u.username) LIKE LOWER(?) OR LOWER(u.full_name) LIKE LOWER(?) OR LOWER(COALESCE(u.phone, \'\')) LIKE LOWER(?) OR LOWER(COALESCE(u.email, \'\')) LIKE LOWER(?))'
      );
      params.push(like, like, like, like);
    }

    if (filters?.roleId && Number.isInteger(filters.roleId) && filters.roleId > 0) {
      conditions.push('u.role_id = ?');
      params.push(filters.roleId);
    }

    if (filters?.status === 'active') {
      conditions.push('u.is_active = 1');
    } else if (filters?.status === 'inactive') {
      conditions.push('u.is_active = 0');
    } else if (filters?.status === 'locked') {
      conditions.push('u.locked_until IS NOT NULL AND u.locked_until > ?');
      params.push(now);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db.all<ManagedUserRow>(
      `SELECT u.id, u.username, u.full_name, u.email, u.phone,
              u.role_id, r.code AS role_code, r.name_ar AS role_name_ar,
              u.is_active, u.failed_login_attempts, u.locked_until,
              u.must_change_password, u.last_login_at, u.password_changed_at,
              u.created_at, u.updated_at,
              (
                SELECT COUNT(*)
                FROM user_sessions s
                WHERE s.user_id = u.id
                  AND s.revoked_at IS NULL
                  AND s.expires_at > ?
              ) AS active_sessions_count
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       ${whereClause}
       ORDER BY u.is_active DESC, u.id ASC;`,
      params
    );

    return rows.map((row) => this.mapManagedUser(row));
  }

  public getManagedUserById(userId: number): ManagedUserRecord | null {
    const now = new Date().toISOString();
    const row = this.db.get<ManagedUserRow>(
      `SELECT u.id, u.username, u.full_name, u.email, u.phone,
              u.role_id, r.code AS role_code, r.name_ar AS role_name_ar,
              u.is_active, u.failed_login_attempts, u.locked_until,
              u.must_change_password, u.last_login_at, u.password_changed_at,
              u.created_at, u.updated_at,
              (
                SELECT COUNT(*)
                FROM user_sessions s
                WHERE s.user_id = u.id
                  AND s.revoked_at IS NULL
                  AND s.expires_at > ?
              ) AS active_sessions_count
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?
       LIMIT 1;`,
      [now, userId]
    );
    return row ? this.mapManagedUser(row) : null;
  }

  public countActiveAdmins(): number {
    const row = this.db.get<{ total: number }>(
      `SELECT COUNT(*) AS total
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       WHERE r.code = 'admin' AND u.is_active = 1;`
    );
    return Number(row?.total ?? 0);
  }

  public usernameExists(username: string, excludeUserId?: number): boolean {
    const row = excludeUserId
      ? this.db.get<{ id: number }>(
          'SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id <> ? LIMIT 1;',
          [username.trim(), excludeUserId]
        )
      : this.db.get<{ id: number }>(
          'SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1;',
          [username.trim()]
        );
    return Boolean(row);
  }

  public emailExists(email: string, excludeUserId?: number): boolean {
    const row = excludeUserId
      ? this.db.get<{ id: number }>(
          'SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ? LIMIT 1;',
          [email.trim(), excludeUserId]
        )
      : this.db.get<{ id: number }>(
          'SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1;',
          [email.trim()]
        );
    return Boolean(row);
  }

  public createUser(params: {
    username: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    roleId: number;
    passwordHash: string;
    isActive: boolean;
    mustChangePassword: boolean;
    createdBy: number;
  }): ManagedUserRecord {
    const now = new Date().toISOString();
    const res = this.db.run(
      `INSERT INTO users (
         username, full_name, email, phone, password_hash, role_id,
         is_active, must_change_password, password_changed_at,
         created_by, updated_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        params.username.trim(),
        params.fullName.trim(),
        params.email,
        params.phone,
        params.passwordHash,
        params.roleId,
        params.isActive ? 1 : 0,
        params.mustChangePassword ? 1 : 0,
        now,
        params.createdBy,
        params.createdBy,
        now,
        now,
      ]
    );

    const created = this.getManagedUserById(Number(res.lastInsertRowid));
    if (!created) {
      throw new Error('USER_CREATION_FAILED');
    }
    return created;
  }

  public updateUser(
    userId: number,
    params: {
      fullName: string;
      email: string | null;
      phone: string | null;
      roleId: number;
      updatedBy: number;
    }
  ): ManagedUserRecord {
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE users
       SET full_name = ?, email = ?, phone = ?, role_id = ?, updated_by = ?, updated_at = ?
       WHERE id = ?;`,
      [
        params.fullName.trim(),
        params.email,
        params.phone,
        params.roleId,
        params.updatedBy,
        now,
        userId,
      ]
    );
    const updated = this.getManagedUserById(userId);
    if (!updated) {
      throw new Error('USER_NOT_FOUND');
    }
    return updated;
  }

  public setUserActive(userId: number, isActive: boolean, updatedBy: number): ManagedUserRecord {
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE users
       SET is_active = ?, updated_by = ?, updated_at = ?
       WHERE id = ?;`,
      [isActive ? 1 : 0, updatedBy, now, userId]
    );
    const updated = this.getManagedUserById(userId);
    if (!updated) {
      throw new Error('USER_NOT_FOUND');
    }
    return updated;
  }

  public unlockUserAccount(userId: number, updatedBy: number): ManagedUserRecord {
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE users
       SET failed_login_attempts = 0, locked_until = NULL, updated_by = ?, updated_at = ?
       WHERE id = ?;`,
      [updatedBy, now, userId]
    );
    const updated = this.getManagedUserById(userId);
    if (!updated) {
      throw new Error('USER_NOT_FOUND');
    }
    return updated;
  }

  // ==================== ROLES & PERMISSIONS ====================

  public listPermissions(): PermissionItem[] {
    const rows = this.db.all<PermissionRow>(
      `SELECT id, code, module_code, name_ar, description_ar
       FROM permissions
       ORDER BY id ASC;`
    );
    return rows.map((row) => ({
      id: Number(row.id),
      code: row.code,
      moduleCode: row.module_code,
      nameAr: row.name_ar,
      descriptionAr: row.description_ar,
    }));
  }

  public getRolePermissionCodes(roleId: number): string[] {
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

  private mapRoleRow(row: RoleRow): RoleRecord {
    return {
      id: Number(row.id),
      code: row.code,
      nameAr: row.name_ar,
      descriptionAr: row.description_ar,
      isSystem: Number(row.is_system) === 1,
      usersCount: Number(row.users_count ?? 0),
      permissions: this.getRolePermissionCodes(Number(row.id)),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  public listRoles(): RoleRecord[] {
    const rows = this.db.all<RoleRow>(
      `SELECT r.id, r.code, r.name_ar, r.description_ar, r.is_system,
              r.created_at, r.updated_at,
              (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) AS users_count
       FROM roles r
       ORDER BY r.is_system DESC, r.id ASC;`
    );
    return rows.map((row) => this.mapRoleRow(row));
  }

  public getRoleById(roleId: number): RoleRecord | null {
    const row = this.db.get<RoleRow>(
      `SELECT r.id, r.code, r.name_ar, r.description_ar, r.is_system,
              r.created_at, r.updated_at,
              (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) AS users_count
       FROM roles r
       WHERE r.id = ?
       LIMIT 1;`,
      [roleId]
    );
    return row ? this.mapRoleRow(row) : null;
  }

  public roleNameExists(nameAr: string, excludeRoleId?: number): boolean {
    const row = excludeRoleId
      ? this.db.get<{ id: number }>(
          'SELECT id FROM roles WHERE LOWER(name_ar) = LOWER(?) AND id <> ? LIMIT 1;',
          [nameAr.trim(), excludeRoleId]
        )
      : this.db.get<{ id: number }>(
          'SELECT id FROM roles WHERE LOWER(name_ar) = LOWER(?) LIMIT 1;',
          [nameAr.trim()]
        );
    return Boolean(row);
  }

  public createRole(params: {
    code: string;
    nameAr: string;
    descriptionAr: string | null;
    permissionCodes: string[];
  }): RoleRecord {
    return this.db.transaction(() => {
      const now = new Date().toISOString();
      const inserted = this.db.run(
        `INSERT INTO roles (code, name_ar, description_ar, is_system, created_at, updated_at)
         VALUES (?, ?, ?, 0, ?, ?);`,
        [params.code, params.nameAr.trim(), params.descriptionAr, now, now]
      );
      const roleId = Number(inserted.lastInsertRowid);
      this.replaceRolePermissions(roleId, params.permissionCodes);
      const created = this.getRoleById(roleId);
      if (!created) {
        throw new Error('ROLE_CREATION_FAILED');
      }
      return created;
    });
  }

  public updateRole(
    roleId: number,
    params: {
      nameAr: string;
      descriptionAr: string | null;
      permissionCodes: string[];
    }
  ): RoleRecord {
    return this.db.transaction(() => {
      const now = new Date().toISOString();
      this.db.run(
        `UPDATE roles
         SET name_ar = ?, description_ar = ?, updated_at = ?
         WHERE id = ?;`,
        [params.nameAr.trim(), params.descriptionAr, now, roleId]
      );
      this.replaceRolePermissions(roleId, params.permissionCodes);
      const updated = this.getRoleById(roleId);
      if (!updated) {
        throw new Error('ROLE_NOT_FOUND');
      }
      return updated;
    });
  }

  public deleteRole(roleId: number): void {
    this.db.run('DELETE FROM roles WHERE id = ?;', [roleId]);
  }

  private replaceRolePermissions(roleId: number, permissionCodes: string[]): void {
    this.db.run('DELETE FROM role_permissions WHERE role_id = ?;', [roleId]);
    const uniqueCodes = Array.from(new Set(permissionCodes));
    for (const code of uniqueCodes) {
      const perm = this.db.get<{ id: number }>(
        'SELECT id FROM permissions WHERE code = ? LIMIT 1;',
        [code]
      );
      if (perm) {
        this.db.run(
          'INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?);',
          [roleId, perm.id]
        );
      }
    }
  }
}
