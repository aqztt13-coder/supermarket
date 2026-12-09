import { Router, type RequestHandler } from 'express';
import type { PurchaseDisplayStatus } from '../../shared/types/purchasing';
import {
  cancelPurchaseInvoiceSchema,
  confirmPurchaseInvoiceSchema,
  createPurchaseReturnSchema,
  createSupplierPaymentSchema,
  createSupplierSchema,
  savePurchaseInvoiceSchema,
  updateSupplierSchema,
} from '../../shared/validation/purchasing.schema';
import {
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { AuthServiceError } from '../services/auth.service';
import type { PurchaseService } from '../services/purchase.service';
import type { SupplierService } from '../services/supplier.service';

function parsePositiveId(raw: string, labelAr: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AuthServiceError(`معرّف ${labelAr} غير صالح.`, 400, 'INVALID_ID');
  }
  return num;
}

function parseOptionalPositiveInt(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : undefined;
}

function parseOptionalString(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

export function createPurchasingRouter(
  supplierService: SupplierService,
  purchaseService: PurchaseService,
  authGuard: RequestHandler
): Router {
  const router = Router();
  const suppliersGuard = requirePermission('suppliers.view');
  const suppliersManageGuard = requirePermission('suppliers.manage');
  const suppliersPaymentGuard = requirePermission('suppliers.payment');
  const purchasesGuard = requirePermission('purchases.view');
  const purchasesCreateGuard = requirePermission('purchases.create');
  const purchasesConfirmGuard = requirePermission('purchases.confirm');
  const purchasesCancelGuard = requirePermission('purchases.cancel');
  const purchasesReturnGuard = requirePermission('purchases.return');

  // ==================== SUPPLIERS ====================

  router.get('/suppliers', authGuard, suppliersGuard, (req, res, next) => {
    try {
      const search = parseOptionalString(req.query.search);
      const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'all';
      const status =
        statusRaw === 'active' || statusRaw === 'archived' ? statusRaw : 'all';
      const balanceRaw = typeof req.query.balance === 'string' ? req.query.balance : 'all';
      const balance =
        balanceRaw === 'owed' || balanceRaw === 'credit' || balanceRaw === 'settled'
          ? balanceRaw
          : 'all';

      res.json({
        items: supplierService.listSuppliers({ search, status, balance }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/suppliers',
    authGuard,
    suppliersManageGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createSupplierSchema.parse(req.body);
        const created = supplierService.createSupplier(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/suppliers/:id', authGuard, suppliersGuard, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id, 'المورد');
      const detail = supplierService.getSupplierDetail(id);
      if (!detail) {
        res.status(404).json({ error: 'المورد غير موجود.', code: 'SUPPLIER_NOT_FOUND' });
        return;
      }
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/suppliers/:id',
    authGuard,
    suppliersManageGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المورد');
        const parsed = updateSupplierSchema.parse(req.body);
        const updated = supplierService.updateSupplier(id, parsed, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/suppliers/:id/archive',
    authGuard,
    suppliersManageGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المورد');
        const archived = Boolean(req.body?.archived);
        const updated = supplierService.setSupplierArchived(id, archived, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/suppliers/:id/statement', authGuard, suppliersGuard, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id, 'المورد');
      const fromDate = parseOptionalString(req.query.fromDate);
      const toDate = parseOptionalString(req.query.toDate);
      res.json(supplierService.getSupplierStatement(id, { fromDate, toDate }));
    } catch (err) {
      next(err);
    }
  });

  // ==================== SUPPLIER PAYMENTS ====================

  router.get('/supplier-payments', authGuard, suppliersGuard, (req, res, next) => {
    try {
      const supplierId = parseOptionalPositiveInt(req.query.supplierId);
      const purchaseInvoiceId = parseOptionalPositiveInt(req.query.purchaseInvoiceId);
      const search = parseOptionalString(req.query.search);
      const fromDate = parseOptionalString(req.query.fromDate);
      const toDate = parseOptionalString(req.query.toDate);
      res.json({
        items: purchaseService.listPayments({
          supplierId,
          purchaseInvoiceId,
          search,
          fromDate,
          toDate,
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/supplier-payments/:id', authGuard, suppliersGuard, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id, 'سند الدفع');
      const payment = purchaseService.getPaymentById(id);
      if (!payment) {
        res.status(404).json({ error: 'سند الدفع غير موجود.', code: 'PAYMENT_NOT_FOUND' });
        return;
      }
      res.json(payment);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/supplier-payments',
    authGuard,
    suppliersPaymentGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createSupplierPaymentSchema.parse(req.body);
        const created = purchaseService.recordPayment(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  // ==================== PURCHASE INVOICES ====================

  router.get('/purchases/invoices', authGuard, purchasesGuard, (req, res, next) => {
    try {
      const search = parseOptionalString(req.query.search);
      const supplierId = parseOptionalPositiveInt(req.query.supplierId);
      const fromDate = parseOptionalString(req.query.fromDate);
      const toDate = parseOptionalString(req.query.toDate);
      const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'all';
      const validStatuses: Array<PurchaseDisplayStatus | 'all'> = [
        'all',
        'draft',
        'confirmed',
        'partially_paid',
        'paid',
        'cancelled',
      ];
      const status = validStatuses.includes(statusRaw as PurchaseDisplayStatus | 'all')
        ? (statusRaw as PurchaseDisplayStatus | 'all')
        : 'all';

      res.json({
        items: purchaseService.listInvoices({
          search,
          supplierId,
          status,
          fromDate,
          toDate,
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/purchases/invoices',
    authGuard,
    purchasesCreateGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = savePurchaseInvoiceSchema.parse(req.body);
        const created = purchaseService.createInvoice(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/purchases/invoices/:id', authGuard, purchasesGuard, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id, 'فاتورة المشتريات');
      const detail = purchaseService.getInvoiceDetail(id);
      if (!detail) {
        res
          .status(404)
          .json({ error: 'فاتورة المشتريات غير موجودة.', code: 'PURCHASE_INVOICE_NOT_FOUND' });
        return;
      }
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/purchases/invoices/:id',
    authGuard,
    purchasesCreateGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'فاتورة المشتريات');
        const parsed = savePurchaseInvoiceSchema.parse(req.body);
        const updated = purchaseService.updateDraftInvoice(id, parsed, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/purchases/invoices/:id',
    authGuard,
    purchasesCreateGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'فاتورة المشتريات');
        purchaseService.deleteDraftInvoice(id, req.authUser!);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/purchases/invoices/:id/confirm',
    authGuard,
    purchasesConfirmGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'فاتورة المشتريات');
        const parsed = confirmPurchaseInvoiceSchema.parse(req.body ?? {});
        const confirmed = purchaseService.confirmInvoice(id, parsed, req.authUser!);
        res.json(confirmed);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/purchases/invoices/:id/cancel',
    authGuard,
    purchasesCancelGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'فاتورة المشتريات');
        const parsed = cancelPurchaseInvoiceSchema.parse(req.body ?? {});
        const cancelled = purchaseService.cancelInvoice(id, parsed, req.authUser!);
        res.json(cancelled);
      } catch (err) {
        next(err);
      }
    }
  );

  // ==================== PURCHASE RETURNS ====================

  router.get('/purchases/returns', authGuard, purchasesGuard, (req, res, next) => {
    try {
      const supplierId = parseOptionalPositiveInt(req.query.supplierId);
      const purchaseInvoiceId = parseOptionalPositiveInt(req.query.purchaseInvoiceId);
      const search = parseOptionalString(req.query.search);
      const fromDate = parseOptionalString(req.query.fromDate);
      const toDate = parseOptionalString(req.query.toDate);
      res.json({
        items: purchaseService.listReturns({
          supplierId,
          purchaseInvoiceId,
          search,
          fromDate,
          toDate,
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/purchases/returns/:id', authGuard, purchasesGuard, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id, 'مرتجع المشتريات');
      const ret = purchaseService.getReturnById(id);
      if (!ret) {
        res
          .status(404)
          .json({ error: 'مرتجع المشتريات غير موجود.', code: 'PURCHASE_RETURN_NOT_FOUND' });
        return;
      }
      res.json(ret);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/purchases/returns',
    authGuard,
    purchasesReturnGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createPurchaseReturnSchema.parse(req.body);
        const created = purchaseService.createPurchaseReturn(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  // ==================== PURCHASE REPORTS ====================

  router.get('/purchases/reports/summary', authGuard, purchasesGuard, (req, res, next) => {
    try {
      const fromDate = parseOptionalString(req.query.fromDate);
      const toDate = parseOptionalString(req.query.toDate);
      const supplierId = parseOptionalPositiveInt(req.query.supplierId);
      res.json(purchaseService.getSummaryReport({ fromDate, toDate, supplierId }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/purchases/reports/price-history', authGuard, purchasesGuard, (req, res, next) => {
    try {
      const productId = parseOptionalPositiveInt(req.query.productId);
      const supplierId = parseOptionalPositiveInt(req.query.supplierId);
      const search = parseOptionalString(req.query.search);
      const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
      const limit = Number.isFinite(limitRaw) ? limitRaw : 100;
      res.json({
        items: purchaseService.getProductPriceHistory({
          productId,
          supplierId,
          search,
          limit,
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
