import type { NextFunction, Request, Response } from 'express';
import type { UserProfile } from '../../shared/types/domain';
import { hasAnyPermission } from '../../shared/utils/securityPolicy';
import type { AuthService } from '../services/auth.service';

export interface AuthenticatedRequest extends Request {
  authUser?: UserProfile;
  authToken?: string;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function requireAuth(authService: AuthService) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: 'جلسة العمل غير موجودة أو منتهية. يرجى تسجيل الدخول.',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    const user = authService.resolveSession(token);
    if (!user) {
      res.status(401).json({
        error: 'انتهت صلاحية جلسة العمل. يرجى إعادة تسجيل الدخول.',
        code: 'SESSION_EXPIRED',
      });
      return;
    }

    req.authUser = user;
    req.authToken = token;
    next();
  };
}

export function requirePermission(permissionCode: string) {
  return requireAnyPermission(permissionCode);
}

export function requireAnyPermission(...permissionCodes: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.', code: 'UNAUTHORIZED' });
      return;
    }
    if (!hasAnyPermission(user, permissionCodes)) {
      res.status(403).json({
        error: 'ليست لديك الصلاحية الكافية لتنفيذ هذا الإجراء.',
        code: 'FORBIDDEN',
      });
      return;
    }
    next();
  };
}

