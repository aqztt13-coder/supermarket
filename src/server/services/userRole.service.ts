import crypto from 'node:crypto';
import type { UserProfile } from '../../shared/types/domain';
import type {
  ActiveSessionRecord,
  AuditLogSearchFilters,
  AuditLogSearchResponse,
  ManagedUserRecord,
  PermissionItem,
  RoleRecord,
  UserActivityResponse,
} from '../../shared/types/security';
import type {
  CreateRoleInput,
  CreateUserInput,
  ResetUserPasswordInput,
  SetUserStatusInput,
  UpdateRoleInput,
  UpdateUserInput,
} from '../../shared/validation/security.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { AuthRepository } from '../repositories/auth.repository';
import { UserRoleRepository } from '../repositories/userRole.repository';
import { hashPassword, verifyPassword } from '../security/password';
import { assertPermission } from '../security/permissions';
import { hashSessionToken } from '../security/session';
import { AuthServiceError } from './auth.service';

export class UserRoleService {
  private readonly repo: UserRoleRepository;
  private readonly authRepo: AuthRepository;
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.repo = new UserRoleRepository(db);
    this.authRepo = new AuthRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  // ==================== USER MANAGEMENT ====================

  public listUsers(
    actor: UserProfile,
    filters?: { search?: string; roleId?: number; status?: 'all' | 'active' | 'inactive' | 'locked' }
  ): ManagedUserRecord[] {
    assertPermission(actor, 'users.manage', 'ليست لديك صلاحية عرض وإدارة المستخدمين.');
    return this.repo.listUsers(filters);
  }

  public getUserActivity(actor: UserProfile, userId: number): UserActivityResponse {
    assertPermission(actor, ['users.manage', 'audit.view'], 'ليست لديك صلاحية عرض نشاط المستخدم.');
    const user = this.repo.getManagedUserById(userId);
    if (!user) {
      throw new AuthServiceError('المستخدم غير موجود.', 404, 'USER_NOT_FOUND');
    }
    const activeSessions = this.authRepo.listActiveSessions({ userId });
    const recentLogs = this.auditRepo.getUserRecentActivity(userId, 40);
    return { user, activeSessions, recentLogs };
  }

  public createUser(actor: UserProfile, input: CreateUserInput): ManagedUserRecord {
    assertPermission(actor, 'users.manage', 'ليست لديك صلاحية إنشاء حسابات موظفين.');

    const role = this.repo.getRoleById(input.roleId);
    if (!role) {
      throw new AuthServiceError('الدور الوظيفي المحدد غير موجود.', 404, 'ROLE_NOT_FOUND');
    }

    if (role.code === 'admin' && actor.roleCode !== 'admin') {
      throw new AuthServiceError(
        'إنشاء حساب بدور مدير النظام مقتصر على مدير النظام فقط.',
        403,
        'ADMIN_PROTECTION_REQUIRED'
      );
    }

    if (this.repo.usernameExists(input.username)) {
      throw new AuthServiceError(
        `اسم المستخدم "${input.username}" مستخدم مسبقاً. يرجى اختيار اسم آخر.`,
        409,
        'USERNAME_EXISTS'
      );
    }

    if (input.email && this.repo.emailExists(input.email)) {
      throw new AuthServiceError(
        'البريد الإلكتروني مستخدم مسبقاً لحساب آخر.',
        409,
        'EMAIL_EXISTS'
      );
    }

    const passwordHash = hashPassword(input.password);
    const created = this.repo.createUser({
      username: input.username,
      fullName: input.fullName,
      email: input.email ?? null,
      phone: input.phone ?? null,
      roleId: input.roleId,
      passwordHash,
      isActive: input.isActive ?? true,
      mustChangePassword: input.mustChangePassword ?? false,
      createdBy: actor.id,
    });

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'users.created',
      actionLabelAr: 'إنشاء حساب موظف',
      moduleCode: 'employees',
      entityType: 'users',
      entityId: String(created.id),
      summaryAr: `تم إنشاء حساب الموظف "${created.fullName}" (${created.username}) بدور ${created.roleNameAr}`,
      after: {
        username: created.username,
        fullName: created.fullName,
        roleCode: created.roleCode,
        roleNameAr: created.roleNameAr,
        isActive: created.isActive,
      },
    });

    return created;
  }

  public updateUser(actor: UserProfile, userId: number, input: UpdateUserInput): ManagedUserRecord {
    assertPermission(actor, 'users.manage', 'ليست لديك صلاحية تعديل حسابات الموظفين.');

    const existing = this.repo.getManagedUserById(userId);
    if (!existing) {
      throw new AuthServiceError('المستخدم غير موجود.', 404, 'USER_NOT_FOUND');
    }

    const targetRole = this.repo.getRoleById(input.roleId);
    if (!targetRole) {
      throw new AuthServiceError('الدور الوظيفي المحدد غير موجود.', 404, 'ROLE_NOT_FOUND');
    }

    if ((existing.roleCode === 'admin' || targetRole.code === 'admin') && actor.roleCode !== 'admin') {
      throw new AuthServiceError(
        'تعديل حساب مدير النظام أو ترقية مستخدم إلى مدير النظام مقتصر على مدير النظام فقط.',
        403,
        'ADMIN_PROTECTION_REQUIRED'
      );
    }

    // Prevent accidental administrator lockout by demoting the last active admin
    if (existing.roleCode === 'admin' && existing.isActive && targetRole.code !== 'admin') {
      if (this.repo.countActiveAdmins() <= 1) {
        throw new AuthServiceError(
          'لا يمكن تغيير دور آخر مدير نظام نشط لتجنب فقدان صلاحية إدارة النظام.',
          409,
          'LAST_ADMIN_PROTECTED'
        );
      }
    }

    if (input.email && this.repo.emailExists(input.email, userId)) {
      throw new AuthServiceError(
        'البريد الإلكتروني مستخدم مسبقاً لحساب آخر.',
        409,
        'EMAIL_EXISTS'
      );
    }

    const updated = this.repo.updateUser(userId, {
      fullName: input.fullName,
      email: input.email ?? null,
      phone: input.phone ?? null,
      roleId: input.roleId,
      updatedBy: actor.id,
    });

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: existing.roleId !== updated.roleId ? 'users.role_changed' : 'users.updated',
      actionLabelAr: existing.roleId !== updated.roleId ? 'تغيير دور موظف' : 'تعديل بيانات موظف',
      moduleCode: 'employees',
      entityType: 'users',
      entityId: String(updated.id),
      summaryAr:
        existing.roleId !== updated.roleId
          ? `تم تغيير دور الموظف "${updated.fullName}" من (${existing.roleNameAr}) إلى (${updated.roleNameAr})`
          : `تم تحديث بيانات الموظف "${updated.fullName}" (${updated.username})`,
      before: {
        fullName: existing.fullName,
        email: existing.email,
        phone: existing.phone,
        roleCode: existing.roleCode,
        roleNameAr: existing.roleNameAr,
      },
      after: {
        fullName: updated.fullName,
        email: updated.email,
        phone: updated.phone,
        roleCode: updated.roleCode,
        roleNameAr: updated.roleNameAr,
      },
    });

    return updated;
  }

  public setUserStatus(
    actor: UserProfile,
    userId: number,
    input: SetUserStatusInput
  ): ManagedUserRecord {
    assertPermission(actor, 'users.manage', 'ليست لديك صلاحية تفعيل أو تعطيل حسابات الموظفين.');

    const existing = this.repo.getManagedUserById(userId);
    if (!existing) {
      throw new AuthServiceError('المستخدم غير موجود.', 404, 'USER_NOT_FOUND');
    }

    if (existing.roleCode === 'admin' && actor.roleCode !== 'admin') {
      throw new AuthServiceError(
        'لا يمكن تعديل حالة حساب مدير النظام إلا من قبل مدير النظام.',
        403,
        'ADMIN_PROTECTION_REQUIRED'
      );
    }

    if (!input.isActive) {
      if (existing.id === actor.id) {
        throw new AuthServiceError(
          'لا يمكنك تعطيل حسابك الشخصي أثناء تسجيل الدخول.',
          409,
          'CANNOT_DEACTIVATE_SELF'
        );
      }
      if (existing.roleCode === 'admin' && existing.isActive && this.repo.countActiveAdmins() <= 1) {
        throw new AuthServiceError(
          'لا يمكن تعطيل آخر مدير نظام نشط لتجنب الإغلاق غير المقصود للنظام.',
          409,
          'LAST_ADMIN_PROTECTED'
        );
      }
    }

    let revokedSessions = 0;
    const updated = this.db.transaction(() => {
      const next = this.repo.setUserActive(userId, input.isActive, actor.id);
      if (!input.isActive) {
        revokedSessions = this.authRepo.revokeAllUserSessions(userId);
      }
      return next;
    });

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: input.isActive ? 'users.activated' : 'users.deactivated',
      actionLabelAr: input.isActive ? 'تفعيل حساب موظف' : 'تعطيل حساب موظف',
      moduleCode: 'employees',
      entityType: 'users',
      entityId: String(updated.id),
      summaryAr: input.isActive
        ? `تم إعادة تفعيل حساب الموظف "${updated.fullName}" (${updated.username})`
        : `تم تعطيل حساب الموظف "${updated.fullName}" (${updated.username}) وإنهاء ${revokedSessions} جلسة نشطة`,
      before: { isActive: existing.isActive },
      after: { isActive: updated.isActive, revokedSessions, reasonAr: input.reasonAr ?? null },
    });

    return updated;
  }

  public unlockUser(actor: UserProfile, userId: number): ManagedUserRecord {
    assertPermission(actor, 'users.manage', 'ليست لديك صلاحية فك قفل حسابات الموظفين.');
    const existing = this.repo.getManagedUserById(userId);
    if (!existing) {
      throw new AuthServiceError('المستخدم غير موجود.', 404, 'USER_NOT_FOUND');
    }

    const updated = this.repo.unlockUserAccount(userId, actor.id);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'users.unlocked',
      actionLabelAr: 'فك قفل حساب موظف',
      moduleCode: 'employees',
      entityType: 'users',
      entityId: String(updated.id),
      summaryAr: `تم فك القفل المؤقت عن حساب الموظف "${updated.fullName}" (${updated.username})`,
      before: { failedLoginAttempts: existing.failedLoginAttempts, lockedUntil: existing.lockedUntil },
      after: { failedLoginAttempts: 0, lockedUntil: null },
    });
    return updated;
  }

  public resetUserPassword(
    actor: UserProfile,
    userId: number,
    input: ResetUserPasswordInput
  ): { ok: true; revokedSessions: number } {
    assertPermission(actor, 'users.manage', 'ليست لديك صلاحية إعادة تعيين كلمات مرور الموظفين.');

    const target = this.repo.getManagedUserById(userId);
    if (!target) {
      throw new AuthServiceError('المستخدم غير موجود.', 404, 'USER_NOT_FOUND');
    }

    // Protect administrator password resets
    if (target.roleCode === 'admin') {
      if (actor.roleCode !== 'admin') {
        throw new AuthServiceError(
          'إعادة تعيين كلمة مرور مدير النظام مقتصرة على مدير النظام فقط.',
          403,
          'ADMIN_PROTECTION_REQUIRED'
        );
      }
      if (!input.confirmAdminPassword) {
        throw new AuthServiceError(
          'يتطلب إعادة تعيين كلمة مرور مدير النظام تأكيد كلمة مرورك الحالية.',
          400,
          'ADMIN_PASSWORD_CONFIRMATION_REQUIRED'
        );
      }
      const actorSecret = this.authRepo.findUserWithSecretById(actor.id);
      if (!actorSecret || !verifyPassword(input.confirmAdminPassword, actorSecret.passwordHash)) {
        throw new AuthServiceError(
          'كلمة مرور التأكيد الحالية غير صحيحة.',
          401,
          'INVALID_ADMIN_PASSWORD'
        );
      }
    }

    const newHash = hashPassword(input.newPassword);
    let revokedSessions = 0;

    this.db.transaction(() => {
      this.authRepo.updatePasswordHash(userId, newHash, {
        mustChangePassword: input.mustChangePassword ?? false,
        clearLockout: true,
        updatedBy: actor.id,
      });
      revokedSessions = this.authRepo.revokeAllUserSessions(userId);
    });

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'users.password_reset',
      actionLabelAr: 'إعادة تعيين كلمة مرور',
      moduleCode: 'employees',
      entityType: 'users',
      entityId: String(target.id),
      summaryAr: `تمت إعادة تعيين كلمة مرور الموظف "${target.fullName}" (${target.username}) وإلغاء ${revokedSessions} جلسة نشطة`,
      metadata: {
        mustChangePassword: Boolean(input.mustChangePassword),
        revokedSessions,
      },
    });

    return { ok: true, revokedSessions };
  }

  public revokeUserSessions(actor: UserProfile, userId: number): { ok: true; revokedCount: number } {
    assertPermission(actor, 'users.manage', 'ليست لديك صلاحية إنهاء جلسات المستخدمين.');
    const target = this.repo.getManagedUserById(userId);
    if (!target) {
      throw new AuthServiceError('المستخدم غير موجود.', 404, 'USER_NOT_FOUND');
    }
    if (target.roleCode === 'admin' && actor.roleCode !== 'admin') {
      throw new AuthServiceError(
        'إنهاء جلسات مدير النظام مقتصر على مدير النظام فقط.',
        403,
        'ADMIN_PROTECTION_REQUIRED'
      );
    }

    const revokedCount = this.authRepo.revokeAllUserSessions(userId);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'users.sessions_revoked',
      actionLabelAr: 'إنهاء جلسات مستخدم',
      moduleCode: 'employees',
      entityType: 'user_sessions',
      entityId: String(target.id),
      summaryAr: `تم إنهاء جميع الجلسات النشطة للموظف "${target.fullName}" (${revokedCount} جلسة)`,
      metadata: { revokedCount },
    });
    return { ok: true, revokedCount };
  }

  public listAllActiveSessions(
    actor: UserProfile,
    currentRawToken: string
  ): ActiveSessionRecord[] {
    assertPermission(actor, 'users.manage', 'ليست لديك صلاحية عرض الجلسات النشطة.');
    return this.authRepo.listActiveSessions({
      currentTokenHash: hashSessionToken(currentRawToken),
    });
  }

  public revokeAnySession(actor: UserProfile, sessionId: number): { ok: true } {
    assertPermission(actor, 'users.manage', 'ليست لديك صلاحية إنهاء الجلسات.');
    const revoked = this.authRepo.revokeSessionById(sessionId);
    if (!revoked) {
      throw new AuthServiceError('الجلسة غير موجودة أو منتهية مسبقاً.', 404, 'SESSION_NOT_FOUND');
    }
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'auth.session_revoked_admin',
      actionLabelAr: 'إنهاء جلسة عمل إدارياً',
      moduleCode: 'auth',
      entityType: 'user_sessions',
      entityId: String(sessionId),
      summaryAr: `قام ${actor.fullName} بإنهاء جلسة العمل رقم ${sessionId}`,
    });
    return { ok: true };
  }

  // ==================== ROLES & PERMISSIONS ====================

  public listPermissions(actor: UserProfile): PermissionItem[] {
    assertPermission(actor, ['roles.manage', 'users.manage'], 'ليست لديك صلاحية عرض الصلاحيات.');
    return this.repo.listPermissions();
  }

  public listRoles(actor: UserProfile): RoleRecord[] {
    assertPermission(actor, ['roles.manage', 'users.manage'], 'ليست لديك صلاحية عرض الأدوار.');
    return this.repo.listRoles();
  }

  public createRole(actor: UserProfile, input: CreateRoleInput): RoleRecord {
    assertPermission(actor, 'roles.manage', 'ليست لديك صلاحية إنشاء أدوار وظيفية جديدة.');

    if (this.repo.roleNameExists(input.nameAr)) {
      throw new AuthServiceError(
        `يوجد دور وظيفي آخر بنفس الاسم "${input.nameAr}".`,
        409,
        'ROLE_NAME_EXISTS'
      );
    }

    const code = `custom_${crypto.randomBytes(4).toString('hex')}`;
    const validCodes = new Set(this.repo.listPermissions().map((p) => p.code));
    const filteredPerms = input.permissionCodes.filter((c) => validCodes.has(c));

    const created = this.repo.createRole({
      code,
      nameAr: input.nameAr,
      descriptionAr: input.descriptionAr ?? null,
      permissionCodes: filteredPerms,
    });

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'roles.created',
      actionLabelAr: 'إنشاء دور وظيفي مخصص',
      moduleCode: 'roles',
      entityType: 'roles',
      entityId: String(created.id),
      summaryAr: `تم إنشاء الدور المخصص "${created.nameAr}" بعدد ${created.permissions.length} صلاحية`,
      after: {
        nameAr: created.nameAr,
        descriptionAr: created.descriptionAr,
        permissionsCount: created.permissions.length,
        permissions: created.permissions,
      },
    });

    return created;
  }

  public updateRole(actor: UserProfile, roleId: number, input: UpdateRoleInput): RoleRecord {
    assertPermission(actor, 'roles.manage', 'ليست لديك صلاحية تعديل الأدوار ومصفوفة الصلاحيات.');

    const existing = this.repo.getRoleById(roleId);
    if (!existing) {
      throw new AuthServiceError('الدور الوظيفي غير موجود.', 404, 'ROLE_NOT_FOUND');
    }

    if (existing.code === 'admin') {
      throw new AuthServiceError(
        'دور مدير النظام يحتفظ بجميع الصلاحيات دائماً ولا يمكن تقليصه لضمان عدم فقدان التحكم بالنظام.',
        409,
        'ADMIN_ROLE_IMMUTABLE'
      );
    }

    if (this.repo.roleNameExists(input.nameAr, roleId)) {
      throw new AuthServiceError(
        `يوجد دور وظيفي آخر بنفس الاسم "${input.nameAr}".`,
        409,
        'ROLE_NAME_EXISTS'
      );
    }

    const validCodes = new Set(this.repo.listPermissions().map((p) => p.code));
    const filteredPerms = input.permissionCodes.filter((c) => validCodes.has(c));

    // Only an active admin can grant users.manage / roles.manage / backup.restore / settings.manage
    const privilegedPerms = ['users.manage', 'roles.manage', 'backup.restore', 'settings.manage'];
    if (actor.roleCode !== 'admin') {
      for (const perm of privilegedPerms) {
        if (filteredPerms.includes(perm) && !existing.permissions.includes(perm)) {
          throw new AuthServiceError(
            'منح الصلاحيات الإدارية الحساسة مقتصر على مدير النظام فقط.',
            403,
            'ADMIN_PROTECTION_REQUIRED'
          );
        }
      }
    }

    const updated = this.repo.updateRole(roleId, {
      nameAr: existing.isSystem ? existing.nameAr : input.nameAr,
      descriptionAr: input.descriptionAr ?? existing.descriptionAr,
      permissionCodes: filteredPerms,
    });

    const added = updated.permissions.filter((p) => !existing.permissions.includes(p));
    const removed = existing.permissions.filter((p) => !updated.permissions.includes(p));

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'roles.permissions_updated',
      actionLabelAr: 'تعديل صلاحيات دور وظيفي',
      moduleCode: 'roles',
      entityType: 'role_permissions',
      entityId: String(updated.id),
      summaryAr: `تم تحديث صلاحيات الدور "${updated.nameAr}" (إضافة ${added.length}، إزالة ${removed.length})`,
      before: {
        nameAr: existing.nameAr,
        permissionsCount: existing.permissions.length,
        removedPermissions: removed,
      },
      after: {
        nameAr: updated.nameAr,
        permissionsCount: updated.permissions.length,
        addedPermissions: added,
      },
    });

    return updated;
  }

  public deleteRole(actor: UserProfile, roleId: number): { ok: true } {
    assertPermission(actor, 'roles.manage', 'ليست لديك صلاحية حذف الأدوار الوظيفية.');

    const existing = this.repo.getRoleById(roleId);
    if (!existing) {
      throw new AuthServiceError('الدور الوظيفي غير موجود.', 404, 'ROLE_NOT_FOUND');
    }
    if (existing.isSystem) {
      throw new AuthServiceError(
        'لا يمكن حذف الأدوار الافتراضية الأساسية للنظام.',
        409,
        'SYSTEM_ROLE_PROTECTED'
      );
    }
    if (existing.usersCount > 0) {
      throw new AuthServiceError(
        `لا يمكن حذف الدور "${existing.nameAr}" لوجود ${existing.usersCount} مستخدم مرتبط به حالياً. انقل المستخدمين إلى دور آخر أولاً.`,
        409,
        'ROLE_IN_USE'
      );
    }

    this.repo.deleteRole(roleId);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'roles.deleted',
      actionLabelAr: 'حذف دور وظيفي مخصص',
      moduleCode: 'roles',
      entityType: 'roles',
      entityId: String(existing.id),
      summaryAr: `تم حذف الدور المخصص "${existing.nameAr}"`,
      before: { nameAr: existing.nameAr, permissions: existing.permissions },
    });

    return { ok: true };
  }

  // ==================== AUDIT LOG SEARCH ====================

  public searchAuditLogs(actor: UserProfile, filters: AuditLogSearchFilters): AuditLogSearchResponse {
    assertPermission(actor, 'audit.view', 'ليست لديك صلاحية عرض وبحث سجل التدقيق.');
    return this.auditRepo.search(filters);
  }
}
