import crypto from 'node:crypto';
import type { AuthSessionResponse, AuthStatusResponse, UserProfile } from '../../shared/types/domain';
import type {
  ActiveSessionRecord,
  AdminRecoveryKeyStatus,
  GeneratedRecoveryKeyResponse,
} from '../../shared/types/security';
import {
  ACCOUNT_LOCKOUT_MINUTES,
  MAX_FAILED_LOGIN_ATTEMPTS,
  isAccountLocked,
} from '../../shared/utils/securityPolicy';
import type { InitialAdminSetupInput, LoginInput } from '../../shared/validation/auth.schema';
import type {
  AdminRecoveryInput,
  ChangeOwnPasswordInput,
} from '../../shared/validation/security.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { AuthRepository } from '../repositories/auth.repository';
import { StoreRepository } from '../repositories/store.repository';
import {
  generateAdminRecoveryKey,
  hashPassword,
  needsPasswordRehash,
  normalizeRecoveryKey,
  verifyAdminRecoveryKey,
  verifyPassword,
} from '../security/password';
import { assertAdmin } from '../security/permissions';
import {
  computeSessionExpiryIso,
  generateSessionToken,
  hashSessionToken,
} from '../security/session';

export class AuthServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
  }
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export class AuthService {
  private readonly authRepo: AuthRepository;
  private readonly storeRepo: StoreRepository;
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.authRepo = new AuthRepository(db);
    this.storeRepo = new StoreRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  public getAuthStatus(): AuthStatusResponse {
    const userCount = this.authRepo.countUsers();
    const store = this.storeRepo.getSettings();
    const integrity = this.db.checkIntegrity();

    return {
      needsInitialSetup: userCount === 0,
      storeName: store.storeName,
      databaseReady: integrity.ok,
      driverName: this.db.driverName,
    };
  }

  public setupInitialAdmin(input: InitialAdminSetupInput): AuthSessionResponse {
    if (this.authRepo.countUsers() > 0) {
      throw new AuthServiceError(
        'تم إعداد حساب مدير النظام مسبقاً. يرجى تسجيل الدخول.',
        409,
        'ALREADY_INITIALIZED'
      );
    }

    const passwordHash = hashPassword(input.password);
    const recovery = generateAdminRecoveryKey();
    let user: UserProfile;

    try {
      user = this.authRepo.createInitialAdmin({
        username: input.username,
        fullName: input.fullName,
        phone: input.phone ? input.phone : null,
        passwordHash,
        storeName: input.storeName,
        recoveryKeyHash: recovery.keyHash,
        recoveryKeyHint: recovery.keyHint,
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'ADMIN_ALREADY_INITIALIZED') {
        throw new AuthServiceError(
          'تم إعداد حساب مدير النظام مسبقاً. يرجى تسجيل الدخول.',
          409,
          'ALREADY_INITIALIZED'
        );
      }
      throw error;
    }

    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = computeSessionExpiryIso();

    this.authRepo.createSession(user.id, tokenHash, expiresAt);

    this.auditRepo.record({
      userId: user.id,
      actorName: user.fullName,
      actionCode: 'auth.initial_setup',
      actionLabelAr: 'تهيئة النظام',
      moduleCode: 'auth',
      entityType: 'users',
      entityId: String(user.id),
      summaryAr: `تم إنشاء حساب مدير النظام الأول (${user.username}) وتسمية المتجر "${input.storeName}" وتوليد مفتاح الاستعادة`,
      after: {
        username: user.username,
        roleCode: user.roleCode,
        storeName: input.storeName,
        recoveryKeyHint: recovery.keyHint,
      },
    });

    const store = this.storeRepo.getSettings();
    return { token, expiresAt, user, store, recoveryKey: recovery.plainKey };
  }

  public login(input: LoginInput): AuthSessionResponse {
    if (this.authRepo.countUsers() === 0) {
      throw new AuthServiceError(
        'لم يتم إعداد حساب مدير النظام بعد. يرجى إكمال الإعداد الأولي.',
        409,
        'NEEDS_SETUP'
      );
    }

    const found = this.authRepo.findUserByUsername(input.username);
    if (!found) {
      this.auditRepo.record({
        userId: null,
        actorName: input.username.trim() || 'مجهول',
        actionCode: 'auth.login_failed',
        actionLabelAr: 'محاولة دخول فاشلة',
        moduleCode: 'auth',
        entityType: 'user_sessions',
        entityId: null,
        summaryAr: `محاولة تسجيل دخول فاشلة لاسم مستخدم غير معروف (${input.username.trim()})`,
        metadata: { reason: 'unknown_username' },
      });
      throw new AuthServiceError(
        'اسم المستخدم أو كلمة المرور غير صحيحة.',
        401,
        'INVALID_CREDENTIALS'
      );
    }

    if (!found.profile.isActive) {
      this.auditRepo.record({
        userId: found.profile.id,
        actorName: found.profile.fullName,
        actionCode: 'auth.login_blocked_disabled',
        actionLabelAr: 'رفض دخول لحساب معطل',
        moduleCode: 'auth',
        entityType: 'users',
        entityId: String(found.profile.id),
        summaryAr: `تم رفض تسجيل دخول الحساب المعطل (${found.profile.username})`,
      });
      throw new AuthServiceError(
        'تم تعطيل هذا الحساب. يرجى مراجعة مدير النظام.',
        403,
        'ACCOUNT_DISABLED'
      );
    }

    if (isAccountLocked(found.lockedUntil)) {
      const remainingMinutes = Math.max(
        1,
        Math.ceil((Date.parse(found.lockedUntil!) - Date.now()) / 60000)
      );
      this.auditRepo.record({
        userId: found.profile.id,
        actorName: found.profile.fullName,
        actionCode: 'auth.login_blocked_locked',
        actionLabelAr: 'رفض دخول لحساب مقفل مؤقتاً',
        moduleCode: 'auth',
        entityType: 'users',
        entityId: String(found.profile.id),
        summaryAr: `تم رفض محاولة دخول للحساب المقفل مؤقتاً (${found.profile.username})`,
      });
      throw new AuthServiceError(
        `تم قفل الحساب مؤقتاً بسبب تكرار محاولات الدخول الخاطئة. يرجى الانتظار ${remainingMinutes} دقيقة أو التواصل مع مدير النظام.`,
        423,
        'ACCOUNT_LOCKED'
      );
    }

    if (!verifyPassword(input.password, found.passwordHash)) {
      const attemptInfo = this.authRepo.recordFailedLoginAttempt(
        found.profile.id,
        MAX_FAILED_LOGIN_ATTEMPTS,
        ACCOUNT_LOCKOUT_MINUTES
      );
      const justLocked = Boolean(attemptInfo.lockedUntil);
      this.auditRepo.record({
        userId: found.profile.id,
        actorName: found.profile.fullName,
        actionCode: justLocked ? 'auth.account_locked' : 'auth.login_failed',
        actionLabelAr: justLocked ? 'قفل حساب مؤقتاً' : 'محاولة دخول فاشلة',
        moduleCode: 'auth',
        entityType: 'users',
        entityId: String(found.profile.id),
        summaryAr: justLocked
          ? `تم قفل الحساب (${found.profile.username}) مؤقتاً لمدة ${ACCOUNT_LOCKOUT_MINUTES} دقيقة بعد ${attemptInfo.failedAttempts} محاولات فاشلة`
          : `فشل التحقق من كلمة المرور للمستخدم (${found.profile.username}) — المحاولة ${attemptInfo.failedAttempts} من ${MAX_FAILED_LOGIN_ATTEMPTS}`,
        metadata: {
          failedAttempts: attemptInfo.failedAttempts,
          lockedUntil: attemptInfo.lockedUntil,
        },
      });

      if (justLocked) {
        throw new AuthServiceError(
          `تم قفل الحساب مؤقتاً لمدة ${ACCOUNT_LOCKOUT_MINUTES} دقيقة بعد تجاوز عدد المحاولات المسموح بها.`,
          423,
          'ACCOUNT_LOCKED'
        );
      }

      const remaining = Math.max(1, MAX_FAILED_LOGIN_ATTEMPTS - attemptInfo.failedAttempts);
      throw new AuthServiceError(
        `اسم المستخدم أو كلمة المرور غير صحيحة. المحاولات المتبقية قبل القفل المؤقت: ${remaining}.`,
        401,
        'INVALID_CREDENTIALS'
      );
    }

    // Upgrade legacy hashes transparently on valid sign-in
    if (needsPasswordRehash(found.passwordHash)) {
      this.authRepo.updatePasswordHash(found.profile.id, hashPassword(input.password), {
        mustChangePassword: found.profile.mustChangePassword,
        clearLockout: true,
      });
    }

    this.authRepo.touchLastLogin(found.profile.id);
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = computeSessionExpiryIso();

    this.authRepo.createSession(found.profile.id, tokenHash, expiresAt);

    this.auditRepo.record({
      userId: found.profile.id,
      actorName: found.profile.fullName,
      actionCode: 'auth.login',
      actionLabelAr: 'تسجيل دخول',
      moduleCode: 'auth',
      entityType: 'user_sessions',
      entityId: String(found.profile.id),
      summaryAr: `تسجيل دخول المستخدم ${found.profile.fullName} (${found.profile.roleNameAr})`,
    });

    const refreshedUser = this.authRepo.findUserById(found.profile.id) ?? found.profile;
    const store = this.storeRepo.getSettings();
    return { token, expiresAt, user: refreshedUser, store };
  }

  public resolveSession(rawToken: string): UserProfile | null {
    if (!rawToken || rawToken.length < 32) {
      return null;
    }
    const tokenHash = hashSessionToken(rawToken);
    return this.authRepo.findActiveSessionUser(tokenHash);
  }

  public logout(rawToken: string, user: UserProfile): void {
    const tokenHash = hashSessionToken(rawToken);
    this.authRepo.revokeSession(tokenHash);
    this.auditRepo.record({
      userId: user.id,
      actorName: user.fullName,
      actionCode: 'auth.logout',
      actionLabelAr: 'تسجيل خروج',
      moduleCode: 'auth',
      entityType: 'user_sessions',
      entityId: String(user.id),
      summaryAr: `تسجيل خروج المستخدم ${user.fullName}`,
    });
  }

  public changeOwnPassword(
    actor: UserProfile,
    currentRawToken: string,
    input: ChangeOwnPasswordInput
  ): { ok: true; revokedOtherSessions: number } {
    const withSecret = this.authRepo.findUserWithSecretById(actor.id);
    if (!withSecret || !withSecret.profile.isActive) {
      throw new AuthServiceError('الحساب غير متاح.', 404, 'USER_NOT_FOUND');
    }

    if (!verifyPassword(input.currentPassword, withSecret.passwordHash)) {
      throw new AuthServiceError('كلمة المرور الحالية غير صحيحة.', 400, 'INVALID_CURRENT_PASSWORD');
    }

    if (verifyPassword(input.newPassword, withSecret.passwordHash)) {
      throw new AuthServiceError(
        'كلمة المرور الجديدة يجب أن تختلف عن كلمة المرور الحالية.',
        400,
        'PASSWORD_UNCHANGED'
      );
    }

    const newHash = hashPassword(input.newPassword);
    const currentTokenHash = hashSessionToken(currentRawToken);
    let revokedCount = 0;

    this.db.transaction(() => {
      this.authRepo.updatePasswordHash(actor.id, newHash, {
        mustChangePassword: false,
        clearLockout: true,
        updatedBy: actor.id,
      });
      revokedCount = this.authRepo.revokeAllUserSessions(actor.id, currentTokenHash);
    });

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'auth.password_changed',
      actionLabelAr: 'تغيير كلمة المرور',
      moduleCode: 'auth',
      entityType: 'users',
      entityId: String(actor.id),
      summaryAr: `قام المستخدم ${actor.fullName} بتغيير كلمة المرور الخاصة به وإلغاء ${revokedCount} جلسة أخرى`,
      metadata: { revokedOtherSessions: revokedCount },
    });

    return { ok: true, revokedOtherSessions: revokedCount };
  }

  public listMySessions(actor: UserProfile, currentRawToken: string): ActiveSessionRecord[] {
    return this.authRepo.listActiveSessions({
      userId: actor.id,
      currentTokenHash: hashSessionToken(currentRawToken),
    });
  }

  public revokeMySession(actor: UserProfile, sessionId: number): { ok: true } {
    const revoked = this.authRepo.revokeSessionById(sessionId, actor.id);
    if (!revoked) {
      throw new AuthServiceError('الجلسة غير موجودة أو منتهية مسبقاً.', 404, 'SESSION_NOT_FOUND');
    }
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'auth.session_revoked',
      actionLabelAr: 'إنهاء جلسة عمل',
      moduleCode: 'auth',
      entityType: 'user_sessions',
      entityId: String(sessionId),
      summaryAr: `قام المستخدم ${actor.fullName} بإنهاء جلسة العمل رقم ${sessionId}`,
    });
    return { ok: true };
  }

  public revokeMyOtherSessions(
    actor: UserProfile,
    currentRawToken: string
  ): { ok: true; revokedCount: number } {
    const revokedCount = this.authRepo.revokeAllUserSessions(
      actor.id,
      hashSessionToken(currentRawToken)
    );
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'auth.sessions_revoked_others',
      actionLabelAr: 'إنهاء الجلسات الأخرى',
      moduleCode: 'auth',
      entityType: 'user_sessions',
      entityId: String(actor.id),
      summaryAr: `أنهى المستخدم ${actor.fullName} جميع الجلسات الأخرى النشطة (${revokedCount})`,
      metadata: { revokedCount },
    });
    return { ok: true, revokedCount };
  }

  public getRecoveryKeyStatus(actor: UserProfile): AdminRecoveryKeyStatus {
    assertAdmin(actor, 'عرض حالة مفتاح الاستعادة مقتصر على مدير النظام فقط.');
    const envKey = (process.env.MARKET_PRO_RECOVERY_KEY ?? '').trim();
    return this.authRepo.getRecoveryKeyStatus(envKey.length >= 8);
  }

  public rotateAdminRecoveryKey(
    actor: UserProfile,
    currentPassword: string
  ): GeneratedRecoveryKeyResponse {
    assertAdmin(actor, 'توليد مفتاح استعادة المدير مقتصر على مدير النظام فقط.');

    const withSecret = this.authRepo.findUserWithSecretById(actor.id);
    if (!withSecret || !verifyPassword(currentPassword, withSecret.passwordHash)) {
      throw new AuthServiceError(
        'كلمة مرور مدير النظام غير صحيحة. لا يمكن توليد مفتاح استعادة جديد.',
        401,
        'INVALID_ADMIN_PASSWORD'
      );
    }

    const generated = generateAdminRecoveryKey();
    const { createdAt } = this.authRepo.saveAdminRecoveryKey({
      keyHash: generated.keyHash,
      keyHint: generated.keyHint,
      createdBy: actor.id,
    });

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'auth.recovery_key_rotated',
      actionLabelAr: 'توليد مفتاح استعادة مدير جديد',
      moduleCode: 'auth',
      entityType: 'admin_recovery_keys',
      entityId: String(actor.id),
      summaryAr: `تم توليد مفتاح استعادة جديد لمدير النظام (${generated.keyHint}) وإلغاء المفتاح السابق`,
      after: { keyHint: generated.keyHint },
    });

    return {
      recoveryKey: generated.plainKey,
      keyHint: generated.keyHint,
      createdAt,
    };
  }

  /**
   * Offline Administrator Account Recovery Procedure.
   * Verifies either the hashed DB recovery key or optional server-side MARKET_PRO_RECOVERY_KEY env override,
   * resets the admin password, unlocks any lockout, revokes all prior sessions, and rotates the single-use key.
   */
  public recoverAdminAccount(input: AdminRecoveryInput): {
    ok: true;
    username: string;
    newRecoveryKey: string;
    newRecoveryKeyHint: string;
  } {
    const target = this.authRepo.findUserByUsername(input.username);
    if (!target || target.profile.roleCode !== 'admin' || !target.profile.isActive) {
      this.auditRepo.record({
        userId: target?.profile.id ?? null,
        actorName: input.username.trim() || 'مجهول',
        actionCode: 'auth.admin_recovery_failed',
        actionLabelAr: 'فشل استعادة حساب المدير',
        moduleCode: 'auth',
        entityType: 'admin_recovery_keys',
        entityId: target ? String(target.profile.id) : null,
        summaryAr: `محاولة استعادة حساب مدير فاشلة للمستخدم (${input.username.trim()})`,
      });
      throw new AuthServiceError(
        'بيانات الاستعادة غير صحيحة أو أن الحساب ليس مدير نظام نشط.',
        401,
        'INVALID_RECOVERY_CREDENTIALS'
      );
    }

    const envOverride = (process.env.MARKET_PRO_RECOVERY_KEY ?? '').trim();
    const matchedEnv =
      envOverride.length >= 8 &&
      timingSafeCompareStrings(
        normalizeRecoveryKey(input.recoveryKey),
        normalizeRecoveryKey(envOverride)
      );

    const activeDbKey = this.authRepo.getActiveAdminRecoveryKey();
    const matchedDb = Boolean(
      activeDbKey && verifyAdminRecoveryKey(input.recoveryKey, activeDbKey.key_hash)
    );

    if (!matchedEnv && !matchedDb) {
      this.auditRepo.record({
        userId: target.profile.id,
        actorName: target.profile.fullName,
        actionCode: 'auth.admin_recovery_failed',
        actionLabelAr: 'فشل استعادة حساب المدير',
        moduleCode: 'auth',
        entityType: 'admin_recovery_keys',
        entityId: String(target.profile.id),
        summaryAr: `مفتاح استعادة غير صحيح لحساب المدير (${target.profile.username})`,
      });
      throw new AuthServiceError(
        'مفتاح الاستعادة غير صحيح. يرجى التحقق من المفتاح المحفوظ.',
        401,
        'INVALID_RECOVERY_KEY'
      );
    }

    const newHash = hashPassword(input.newPassword);
    const nextRecovery = generateAdminRecoveryKey();

    this.db.transaction(() => {
      this.authRepo.updatePasswordHash(target.profile.id, newHash, {
        mustChangePassword: false,
        clearLockout: true,
        updatedBy: target.profile.id,
      });
      this.authRepo.revokeAllUserSessions(target.profile.id);
      if (activeDbKey && matchedDb) {
        this.authRepo.markRecoveryKeyUsed(activeDbKey.id);
      }
      this.authRepo.saveAdminRecoveryKey({
        keyHash: nextRecovery.keyHash,
        keyHint: nextRecovery.keyHint,
        createdBy: target.profile.id,
      });
    });

    this.auditRepo.record({
      userId: target.profile.id,
      actorName: target.profile.fullName,
      actionCode: 'auth.admin_recovery',
      actionLabelAr: 'استعادة حساب مدير النظام',
      moduleCode: 'auth',
      entityType: 'users',
      entityId: String(target.profile.id),
      summaryAr: `تمت استعادة حساب مدير النظام (${target.profile.username}) وإعادة تعيين كلمة المرور وإلغاء جميع الجلسات السابقة`,
      after: {
        recoveryMethod: matchedEnv ? 'env_override' : 'offline_recovery_key',
        newRecoveryKeyHint: nextRecovery.keyHint,
      },
    });

    return {
      ok: true,
      username: target.profile.username,
      newRecoveryKey: nextRecovery.plainKey,
      newRecoveryKeyHint: nextRecovery.keyHint,
    };
  }
}
