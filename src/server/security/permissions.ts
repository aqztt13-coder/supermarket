import type { UserProfile } from '../../shared/types/domain';
import { hasAnyPermission } from '../../shared/utils/securityPolicy';
import { AuthServiceError } from '../services/auth.service';

export function hasPermission(
  actor: Pick<UserProfile, 'roleCode' | 'permissions'> | null | undefined,
  ...permissionCodes: string[]
): boolean {
  return hasAnyPermission(actor, ...permissionCodes);
}

/**
 * Backend service-layer authorization guard.
 * Enforces permissions directly inside business services so unauthorized operations are blocked
 * regardless of route wiring or frontend button visibility.
 */
export function assertPermission(
  actor: Pick<UserProfile, 'roleCode' | 'permissions'> | null | undefined,
  permissionCodes: string | string[],
  customMessageAr?: string
): void {
  if (!actor) {
    throw new AuthServiceError('يرجى تسجيل الدخول لتنفيذ هذه العملية.', 401, 'UNAUTHORIZED');
  }
  const codes = Array.isArray(permissionCodes) ? permissionCodes : [permissionCodes];
  if (!hasAnyPermission(actor, ...codes)) {
    throw new AuthServiceError(
      customMessageAr ?? 'ليست لديك الصلاحية الكافية لتنفيذ هذا الإجراء.',
      403,
      'FORBIDDEN'
    );
  }
}

export function assertAdmin(
  actor: Pick<UserProfile, 'roleCode'> | null | undefined,
  customMessageAr?: string
): void {
  if (!actor) {
    throw new AuthServiceError('يرجى تسجيل الدخول لتنفيذ هذه العملية.', 401, 'UNAUTHORIZED');
  }
  if (actor.roleCode !== 'admin') {
    throw new AuthServiceError(
      customMessageAr ?? 'هذا الإجراء مقتصر على مدير النظام فقط.',
      403,
      'ADMIN_REQUIRED'
    );
  }
}
