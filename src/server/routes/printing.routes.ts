import { Router, type RequestHandler } from 'express';
import {
  buildEscPosReceiptSchema,
  generateInternalBarcodeSchema,
  logHardwareEventSchema,
  recordPrintJobSchema,
  updatePrintingSettingsSchema,
  validateBarcodeSchema,
} from '../../shared/validation/printing.schema';
import {
  requireAnyPermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import type { PrintingService } from '../services/printing.service';

export function createPrintingRouter(
  printingService: PrintingService,
  authGuard: RequestHandler
): Router {
  const router = Router();

  // Printing & Hardware Settings
  router.get(
    '/printing/settings',
    authGuard,
    requireAnyPermission(
      'printing.manage',
      'pos.operate',
      'sales.view',
      'settings.manage',
      'products.view'
    ),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json(printingService.getSettings(req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/printing/settings',
    authGuard,
    requireAnyPermission('printing.manage', 'settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = updatePrintingSettingsSchema.parse(req.body);
        res.json(printingService.updateSettings(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  // Unique Internal Barcode Generation & Validation (never overwrites manufacturer barcodes)
  router.post(
    '/printing/barcodes/generate',
    authGuard,
    requireAnyPermission('printing.manage', 'products.edit', 'products.create'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = generateInternalBarcodeSchema.parse(req.body ?? {});
        res.status(201).json(printingService.generateInternalBarcode(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/printing/barcodes/validate',
    authGuard,
    requireAnyPermission('printing.manage', 'products.view', 'products.edit', 'products.create'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = validateBarcodeSchema.parse(req.body ?? {});
        res.json(
          printingService.validateBarcode(
            parsed.barcode,
            parsed.format,
            parsed.excludeProductId,
            req.authUser!
          )
        );
      } catch (err) {
        next(err);
      }
    }
  );

  // Invoice Print Count / Reprint Status
  router.get(
    '/printing/status/:referenceType/:referenceId',
    authGuard,
    requireAnyPermission('pos.operate', 'sales.view', 'printing.manage', 'returns.view', 'returns.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const referenceType = String(req.params.referenceType || 'sales_invoice');
        const referenceId = Number(req.params.referenceId);
        if (!Number.isInteger(referenceId) || referenceId <= 0) {
          res.status(400).json({ message: 'معرف المستند غير صالح.' });
          return;
        }
        res.json(
          printingService.getInvoicePrintCount(referenceType, referenceId, req.authUser!)
        );
      } catch (err) {
        next(err);
      }
    }
  );

  // ESC/POS Thermal Receipt Command Payload Builder
  router.post(
    '/printing/escpos/receipt',
    authGuard,
    requireAnyPermission('pos.operate', 'sales.view', 'printing.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = buildEscPosReceiptSchema.parse(req.body ?? {});
        res.json(printingService.buildReceiptEscPos(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  // Print Job Audit & Failure Tracking (never creates duplicate sales invoices)
  router.post(
    '/printing/jobs',
    authGuard,
    requireAnyPermission('pos.operate', 'sales.view', 'printing.manage', 'returns.manage', 'cash.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = recordPrintJobSchema.parse(req.body ?? {});
        res.status(201).json(printingService.recordPrintJob(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/printing/jobs',
    authGuard,
    requireAnyPermission('printing.manage', 'sales.view', 'audit.view'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const limit = req.query.limit ? Number(req.query.limit) : 40;
        res.json({ items: printingService.listPrintJobs(req.authUser!, limit) });
      } catch (err) {
        next(err);
      }
    }
  );

  // Hardware Error & Diagnostics Logging
  router.post(
    '/printing/hardware-logs',
    authGuard,
    requireAnyPermission('printing.manage', 'pos.operate', 'sales.view', 'cash.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = logHardwareEventSchema.parse(req.body ?? {});
        res.status(201).json(printingService.logHardwareEvent(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/printing/hardware-logs',
    authGuard,
    requireAnyPermission('printing.manage', 'audit.view', 'settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const limit = req.query.limit ? Number(req.query.limit) : 50;
        res.json({ items: printingService.listHardwareLogs(req.authUser!, limit) });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
