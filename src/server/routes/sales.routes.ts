import { Router, type RequestHandler } from 'express';
import type { SalePaymentStatus, SaleRefundMethod } from '../../shared/types/sales';
import {
  cancelSaleSchema,
  completeSaleSchema,
  createSalesReturnSchema,
  quickCustomerCreateSchema,
  saveDraftSaleSchema,
} from '../../shared/validation/sales.schema';
import {
  requireAnyPermission,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { AuthServiceError } from '../services/auth.service';
import type { SalesService } from '../services/sales.service';

function parsePositiveId(raw: string): number {
  const num = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new AuthServiceError('المعرف المطلوب غير صالح.', 400, 'INVALID_ID');
  }
  return num;
}

export function createSalesRouter(salesService: SalesService, authGuard: RequestHandler): Router {
  const router = Router();

  // ============================================================================
  // POS Bootstrap, Product Lookup, Barcode Scanning & Quick Customers
  // ============================================================================
  router.get(
    '/pos/bootstrap',
    authGuard,
    requirePermission('pos.operate'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json(salesService.getPosBootstrap(req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/pos/products',
    authGuard,
    requirePermission('pos.operate'),
    (req, res, next) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        const categoryId =
          typeof req.query.categoryId === 'string' && req.query.categoryId
            ? parsePositiveId(req.query.categoryId)
            : undefined;
        const frequentOnly = req.query.frequent === '1' || req.query.frequent === 'true';
        const limit =
          typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : undefined;
        res.json({
          items: salesService.listPosProducts({ search, categoryId, frequentOnly, limit }),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/pos/barcode/:code',
    authGuard,
    requirePermission('pos.operate'),
    (req, res, next) => {
      try {
        const code = typeof req.params.code === 'string' ? req.params.code : '';
        res.json(salesService.scanBarcode(code));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/pos/customers',
    authGuard,
    requirePermission('pos.operate'),
    (req, res, next) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        res.json({ items: salesService.listCustomers(search) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/pos/customers',
    authGuard,
    requirePermission('pos.operate'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = quickCustomerCreateSchema.parse(req.body);
        const created = salesService.quickCreateCustomer(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  // ============================================================================
  // Sales Invoices (Held/Drafts, Complete Sale, Archive, Details, Controlled Void)
  // ============================================================================
  router.get(
    '/sales/held',
    authGuard,
    requirePermission('pos.operate'),
    (_req, res, next) => {
      try {
        res.json({ items: salesService.listHeldAndDraftInvoices() });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/sales/invoices',
    authGuard,
    requirePermission('sales.view'),
    (req, res, next) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        const status =
          typeof req.query.status === 'string'
            ? (req.query.status as 'all' | 'draft' | 'held' | 'completed' | 'void' | 'returned')
            : 'all';
        const paymentStatus =
          typeof req.query.paymentStatus === 'string'
            ? (req.query.paymentStatus as 'all' | SalePaymentStatus)
            : 'all';
        const cashierId =
          typeof req.query.cashierId === 'string' && req.query.cashierId
            ? parsePositiveId(req.query.cashierId)
            : undefined;
        const customerId =
          typeof req.query.customerId === 'string' && req.query.customerId
            ? parsePositiveId(req.query.customerId)
            : undefined;
        const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
        const limit =
          typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : undefined;

        res.json({
          items: salesService.listInvoices({
            search,
            status,
            paymentStatus,
            cashierId,
            customerId,
            fromDate,
            toDate,
            limit,
          }),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/sales/invoices/:id',
    authGuard,
    requirePermission('sales.view'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const detail = salesService.getInvoiceDetail(id, req.authUser!);
        if (!detail) {
          throw new AuthServiceError('فاتورة المبيعات غير موجودة.', 404, 'INVOICE_NOT_FOUND');
        }
        res.json(detail);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/sales/invoices/draft',
    authGuard,
    requirePermission('pos.operate'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = saveDraftSaleSchema.parse(req.body);
        const detail = salesService.saveDraftOrHold(parsed, req.authUser!);
        res.status(201).json(detail);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/sales/invoices/:id/draft',
    authGuard,
    requirePermission('pos.operate'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const parsed = saveDraftSaleSchema.parse(req.body);
        const detail = salesService.updateDraftOrHold(id, parsed, req.authUser!);
        res.json(detail);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/sales/invoices/:id/draft',
    authGuard,
    requirePermission('pos.operate'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        res.json(salesService.deleteDraftOrHold(id, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/sales/invoices/complete',
    authGuard,
    requirePermission('pos.operate'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = completeSaleSchema.parse(req.body);
        const result = salesService.completeSale(parsed, req.authUser!);
        res.status(result.deduplicated ? 200 : 201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/sales/invoices/:id/cancel',
    authGuard,
    requirePermission('sales.void'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const parsed = cancelSaleSchema.parse(req.body);
        const detail = salesService.cancelInvoice(id, parsed, req.authUser!);
        res.json(detail);
      } catch (err) {
        next(err);
      }
    }
  );

  // ============================================================================
  // Sales Returns
  // ============================================================================
  router.get(
    '/sales/returns',
    authGuard,
    requireAnyPermission('returns.view', 'returns.manage'),
    (req, res, next) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
        const refundMethod =
          typeof req.query.refundMethod === 'string'
            ? (req.query.refundMethod as 'all' | SaleRefundMethod)
            : 'all';
        const limit =
          typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : undefined;
        res.json({
          items: salesService.listReturns({ search, fromDate, toDate, refundMethod, limit }),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/sales/returns/:id',
    authGuard,
    requireAnyPermission('returns.view', 'returns.manage'),
    (req, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const record = salesService.getReturnById(id);
        if (!record) {
          throw new AuthServiceError('سند مرتجع المبيعات غير موجود.', 404, 'RETURN_NOT_FOUND');
        }
        res.json(record);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/sales/returns',
    authGuard,
    requirePermission('returns.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createSalesReturnSchema.parse(req.body);
        const record = salesService.createSalesReturn(parsed, req.authUser!);
        res.status(201).json(record);
      } catch (err) {
        next(err);
      }
    }
  );

  // ============================================================================
  // Sales Analytics Reports
  // ============================================================================
  router.get(
    '/sales/reports/summary',
    authGuard,
    requirePermission('sales.view'),
    (req, res, next) => {
      try {
        const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
        const cashierId =
          typeof req.query.cashierId === 'string' && req.query.cashierId
            ? parsePositiveId(req.query.cashierId)
            : undefined;
        const categoryId =
          typeof req.query.categoryId === 'string' && req.query.categoryId
            ? parsePositiveId(req.query.categoryId)
            : undefined;

        res.json(
          salesService.getSalesAnalyticsReport({
            fromDate,
            toDate,
            cashierId,
            categoryId,
          })
        );
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
