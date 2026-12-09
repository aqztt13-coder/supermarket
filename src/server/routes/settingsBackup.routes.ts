import { Router, type RequestHandler } from 'express';
import {
  commitImportSchema,
  createBackupSchema,
  createUnitSchema,
  exportEntityEnum,
  importEntityEnum,
  inspectUploadedBackupSchema,
  parseImportFileSchema,
  previewImportSchema,
  restoreBackupSchema,
  updateBackupScheduleSchema,
  updateDocumentSequenceSchema,
  updateUnitSchema,
  uploadStoreLogoSchema,
} from '../../shared/validation/settingsBackup.schema';
import type { PortabilityFileFormat } from '../../shared/types/settingsBackup';
import {
  requireAnyPermission,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { AuthServiceError } from '../services/auth.service';
import type { BackupService } from '../services/backup.service';
import type { PortabilityService } from '../services/portability.service';
import type { StoreService } from '../services/store.service';

function parsePositiveId(raw: string, labelAr: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AuthServiceError(`معرّف ${labelAr} غير صالح.`, 400, 'INVALID_ID');
  }
  return num;
}

export function createSettingsBackupRouter(
  storeService: StoreService,
  backupService: BackupService,
  portabilityService: PortabilityService,
  schemaVersion: number,
  authGuard: RequestHandler
): Router {
  const router = Router();

  // Serve store logo locally (UUID-validated & path-confined)
  router.get('/media/store/:filename', (req, res) => {
    const resolved = storeService.resolveStoreLogo(req.params.filename ?? '');
    if (!resolved) {
      res.status(404).json({ error: 'ملف شعار المتجر غير موجود.', code: 'NOT_FOUND' });
      return;
    }
    res.setHeader('Content-Type', resolved.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(resolved.fullPath);
  });

  // Store Logo Upload / Delete
  router.post(
    '/store/logo',
    authGuard,
    requirePermission('settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = uploadStoreLogoSchema.parse(req.body);
        res.json(storeService.uploadStoreLogo(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/store/logo',
    authGuard,
    requirePermission('settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json(storeService.removeStoreLogo(req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  // Storage & Data Protection Information
  router.get(
    '/store/storage-info',
    authGuard,
    requireAnyPermission('settings.manage', 'backup.manage', 'backup.restore'),
    (_req, res, next) => {
      try {
        res.json(storeService.getStorageProtectionInfo(schemaVersion));
      } catch (err) {
        next(err);
      }
    }
  );

  // Document Sequences
  router.get(
    '/store/sequences',
    authGuard,
    requirePermission('settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json({ items: storeService.listSequences(req.authUser!) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/store/sequences/:docType',
    authGuard,
    requirePermission('settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = updateDocumentSequenceSchema.parse(req.body);
        res.json(storeService.updateSequence(req.params.docType, parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  // Product Units Management
  router.get(
    '/store/units',
    authGuard,
    requirePermission('settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json({ items: storeService.listUnits(req.authUser!) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/store/units',
    authGuard,
    requirePermission('settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createUnitSchema.parse(req.body);
        res.status(201).json(storeService.createUnit(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/store/units/:id',
    authGuard,
    requirePermission('settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'وحدة القياس');
        const parsed = updateUnitSchema.parse(req.body);
        res.json(storeService.updateUnit(id, parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Backup & Restore Routes
  // =========================================================================
  router.get(
    '/backups/overview',
    authGuard,
    requireAnyPermission('backup.manage', 'backup.restore'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json(backupService.getOverview(req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/backups/schedule',
    authGuard,
    requirePermission('backup.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = updateBackupScheduleSchema.parse(req.body);
        res.json(backupService.updateSchedule(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/backups',
    authGuard,
    requirePermission('backup.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createBackupSchema.parse(req.body ?? {});
        const created = backupService.createBackup(
          { triggerType: 'manual', notesAr: parsed.notesAr ?? null },
          req.authUser!
        );
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/backups/:id/verify',
    authGuard,
    requireAnyPermission('backup.manage', 'backup.restore'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'النسخة الاحتياطية');
        res.json(backupService.verifyBackupRecord(id, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/backups/:id/download',
    authGuard,
    requireAnyPermission('backup.manage', 'backup.restore'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'النسخة الاحتياطية');
        const resolved = backupService.resolveDownloadableBackup(id, req.authUser!);
        res.setHeader('Content-Type', 'application/x-sqlite3');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${encodeURIComponent(resolved.filename)}"`
        );
        res.sendFile(resolved.fullPath);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/backups/:id',
    authGuard,
    requirePermission('backup.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'النسخة الاحتياطية');
        backupService.deleteBackup(id, req.authUser!);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/backups/inspect-upload',
    authGuard,
    requireAnyPermission('backup.manage', 'backup.restore'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = inspectUploadedBackupSchema.parse(req.body);
        res.json(backupService.inspectUploadedBackup(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/backups/restore',
    authGuard,
    requirePermission('backup.restore'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = restoreBackupSchema.parse(req.body);
        res.json(backupService.restoreBackup(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Data Portability Routes (Import / Export Excel & CSV)
  // =========================================================================
  router.get(
    '/portability/templates/:entity',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const entity = importEntityEnum.parse(req.params.entity);
        const format: PortabilityFileFormat = req.query.format === 'csv' ? 'csv' : 'xlsx';
        const result = await portabilityService.generateImportTemplate(
          entity,
          format,
          req.authUser!
        );
        res.setHeader('Content-Type', result.contentType);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${encodeURIComponent(result.filename)}"`
        );
        res.send(result.buffer);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/portability/import/parse',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = parseImportFileSchema.parse(req.body);
        res.json(await portabilityService.parseImportFile(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/portability/import/preview',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = previewImportSchema.parse(req.body);
        res.json(await portabilityService.previewImport(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/portability/import/commit',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = commitImportSchema.parse(req.body);
        res.json(await portabilityService.commitImport(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/portability/import/history',
    authGuard,
    requirePermission('backup.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json({ items: portabilityService.listImportHistory(req.authUser!) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/portability/export/:entity',
    authGuard,
    requirePermission('reports.export'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const entity = exportEntityEnum.parse(req.params.entity);
        const format: PortabilityFileFormat = req.query.format === 'csv' ? 'csv' : 'xlsx';
        const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;

        const result = await portabilityService.exportDataset(
          entity,
          format,
          { fromDate, toDate },
          req.authUser!
        );
        res.setHeader('Content-Type', result.contentType);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${encodeURIComponent(result.filename)}"`
        );
        res.send(result.buffer);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
