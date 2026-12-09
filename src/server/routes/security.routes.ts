import { Router, type RequestHandler } from 'express';
import {
  adminRecoverySchema,
  changeOwnPasswordSchema,
  createRoleSchema,
  createUserSchema,
  resetUserPasswordSchema,
  rotateRecoveryKeySchema,
  setUserStatusSchema,
  updateRoleSchema,
  updateUserSchema,
} from '../../shared/validation/security.schema';
import {
  requireAnyPermission,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { AuthServiceError, type AuthService } from '../services/auth.service';
import type { UserRoleService } from '../services/userRole.service';

function parsePositiveId(raw: string, labelAr: string): number {
  const num = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new AuthServiceError(`معرّف ${labelAr} غير صالح.`, 400, 'INVALID_ID');
  }
  return num;
}

function parseOptionalPositiveInt(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const num = Number.parseInt(raw, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : undefined;
}

function parseOptionalString(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

export function createSecurityRouter(
  authService: AuthService,
  userRoleService: UserRoleService,
  authGuard: RequestHandler
): Router {
  const router = Router();

  // ============================================================================
  // 1. Account Security, Self-Service Password, Sessions & Admin Recovery
  // ============================================================================

  // Public offline admin recovery endpoint (no public registration; requires valid recovery key)
  router.post('/auth/recover-admin', (req, res, next) => {
    try {
      const parsed = adminRecoverySchema.parse(req.body);
      const result = authService.recoverAdminAccount(parsed);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/change-password', authGuard, (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = changeOwnPasswordSchema.parse(req.body);
      const result = authService.changeOwnPassword(req.authUser!, req.authToken!, parsed);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/sessions', authGuard, (req: AuthenticatedRequest, res, next) => {
    try {
      res.json({
        items: authService.listMySessions(req.authUser!, req.authToken!),
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/auth/sessions/:id', authGuard, (req: AuthenticatedRequest, res, next) => {
    try {
      const id = parsePositiveId(req.params.id, 'الجلسة');
      res.json(authService.revokeMySession(req.authUser!, id));
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/sessions/revoke-others', authGuard, (req: AuthenticatedRequest, res, next) => {
    try {
      res.json(authService.revokeMyOtherSessions(req.authUser!, req.authToken!));
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/recovery-key/status', authGuard, (req: AuthenticatedRequest, res, next) => {
    try {
      res.json(authService.getRecoveryKeyStatus(req.authUser!));
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/recovery-key/rotate', authGuard, (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = rotateRecoveryKeySchema.parse(req.body);
      res.json(authService.rotateAdminRecoveryKey(req.authUser!, parsed.currentPassword));
    } catch (err) {
      next(err);
    }
  });

  // ============================================================================
  // 2. Employee / User Management Routes
  // ============================================================================

  router.get(
    '/users',
    authGuard,
    requirePermission('users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const search = parseOptionalString(req.query.search);
        const roleId = parseOptionalPositiveInt(req.query.roleId);
        const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'all';
        const status =
          statusRaw === 'active' || statusRaw === 'inactive' || statusRaw === 'locked'
            ? statusRaw
            : 'all';
        res.json({
          items: userRoleService.listUsers(req.authUser!, { search, roleId, status }),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/users',
    authGuard,
    requirePermission('users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createUserSchema.parse(req.body);
        const created = userRoleService.createUser(req.authUser!, parsed);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/users/:id',
    authGuard,
    requirePermission('users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المستخدم');
        const parsed = updateUserSchema.parse(req.body);
        res.json(userRoleService.updateUser(req.authUser!, id, parsed));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/users/:id/status',
    authGuard,
    requirePermission('users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المستخدم');
        const parsed = setUserStatusSchema.parse(req.body);
        res.json(userRoleService.setUserStatus(req.authUser!, id, parsed));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/users/:id/unlock',
    authGuard,
    requirePermission('users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المستخدم');
        res.json(userRoleService.unlockUser(req.authUser!, id));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/users/:id/reset-password',
    authGuard,
    requirePermission('users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المستخدم');
        const parsed = resetUserPasswordSchema.parse(req.body);
        res.json(userRoleService.resetUserPassword(req.authUser!, id, parsed));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/users/:id/revoke-sessions',
    authGuard,
    requirePermission('users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المستخدم');
        res.json(userRoleService.revokeUserSessions(req.authUser!, id));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/users/:id/activity',
    authGuard,
    requireAnyPermission('users.manage', 'audit.view'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المستخدم');
        res.json(userRoleService.getUserActivity(req.authUser!, id));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/sessions',
    authGuard,
    requirePermission('users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json({
          items: userRoleService.listAllActiveSessions(req.authUser!, req.authToken!),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/sessions/:id',
    authGuard,
    requirePermission('users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'الجلسة');
        res.json(userRoleService.revokeAnySession(req.authUser!, id));
      } catch (err) {
        next(err);
      }
    }
  );

  // ============================================================================
  // 3. Roles & Granular Permissions Matrix Routes
  // ============================================================================

  router.get(
    '/permissions',
    authGuard,
    requireAnyPermission('roles.manage', 'users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json({ items: userRoleService.listPermissions(req.authUser!) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/roles',
    authGuard,
    requireAnyPermission('roles.manage', 'users.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json({ items: userRoleService.listRoles(req.authUser!) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/roles',
    authGuard,
    requirePermission('roles.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createRoleSchema.parse(req.body);
        const created = userRoleService.createRole(req.authUser!, parsed);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/roles/:id',
    authGuard,
    requirePermission('roles.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'الدور الوظيفي');
        const parsed = updateRoleSchema.parse(req.body);
        res.json(userRoleService.updateRole(req.authUser!, id, parsed));
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/roles/:id',
    authGuard,
    requirePermission('roles.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'الدور الوظيفي');
        res.json(userRoleService.deleteRole(req.authUser!, id));
      } catch (err) {
        next(err);
      }
    }
  );

  // ============================================================================
  // 4. Searchable Audit Log Explorer Routes
  // ============================================================================

  router.get(
    '/audit-logs',
    authGuard,
    requirePermission('audit.view'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = parseOptionalPositiveInt(req.query.userId);
        const moduleCode = parseOptionalString(req.query.moduleCode);
        const actionCode = parseOptionalString(req.query.actionCode);
        const entityId = parseOptionalString(req.query.entityId);
        const search = parseOptionalString(req.query.search);
        const fromDate = parseOptionalString(req.query.fromDate);
        const toDate = parseOptionalString(req.query.toDate);
        const limit = parseOptionalPositiveInt(req.query.limit);
        const offsetRaw =
          typeof req.query.offset === 'string' && req.query.offset.trim()
            ? Number.parseInt(req.query.offset, 10)
            : undefined;
        const offset =
          offsetRaw !== undefined && Number.isSafeInteger(offsetRaw) && offsetRaw >= 0
            ? offsetRaw
            : undefined;

        res.json(
          userRoleService.searchAuditLogs(req.authUser!, {
            userId,
            moduleCode,
            actionCode,
            entityId,
            search,
            fromDate,
            toDate,
            limit,
            offset,
          })
        );
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
