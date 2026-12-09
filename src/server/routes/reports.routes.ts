import { Router, type Request, type RequestHandler } from 'express';
import type {
  ReportDatePreset,
  ReportFilterParams,
  SalesGranularity,
} from '../../shared/types/reports';
import {
  requireAnyPermission,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import type { AuditRepository } from '../repositories/audit.repository';
import { AuthServiceError } from '../services/auth.service';
import type { ReportsService } from '../services/reports.service';

const ALLOWED_PRESETS = new Set<ReportDatePreset>([
  'today',
  'yesterday',
  'this_week',
  'this_month',
  'prev_month',
  'this_year',
  'custom',
]);

const ALLOWED_GRANULARITIES = new Set<SalesGranularity>(['daily', 'weekly', 'monthly', 'yearly']);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseOptionalPositiveId(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const num = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new AuthServiceError('معرف الفلتر غير صالح.', 400, 'INVALID_FILTER_ID');
  }
  return num;
}

function parseReportFilters(req: Request): ReportFilterParams {
  const rawPreset = typeof req.query.preset === 'string' ? req.query.preset : undefined;
  const preset =
    rawPreset && ALLOWED_PRESETS.has(rawPreset as ReportDatePreset)
      ? (rawPreset as ReportDatePreset)
      : undefined;

  const rawFrom = typeof req.query.fromDate === 'string' ? req.query.fromDate.trim() : undefined;
  const rawTo = typeof req.query.toDate === 'string' ? req.query.toDate.trim() : undefined;
  const fromDate = rawFrom && ISO_DATE_RE.test(rawFrom) ? rawFrom : undefined;
  const toDate = rawTo && ISO_DATE_RE.test(rawTo) ? rawTo : undefined;

  const rawGran = typeof req.query.granularity === 'string' ? req.query.granularity : undefined;
  const granularity =
    rawGran && ALLOWED_GRANULARITIES.has(rawGran as SalesGranularity)
      ? (rawGran as SalesGranularity)
      : undefined;

  const paymentMethod =
    typeof req.query.paymentMethod === 'string' && req.query.paymentMethod.trim()
      ? req.query.paymentMethod.trim()
      : undefined;

  return {
    preset,
    fromDate,
    toDate,
    granularity,
    productId: parseOptionalPositiveId(req.query.productId),
    categoryId: parseOptionalPositiveId(req.query.categoryId),
    supplierId: parseOptionalPositiveId(req.query.supplierId),
    customerId: parseOptionalPositiveId(req.query.customerId),
    cashierId: parseOptionalPositiveId(req.query.cashierId),
    paymentMethod,
  };
}

export function createReportsRouter(
  reportsService: ReportsService,
  auditRepo: AuditRepository,
  authGuard: RequestHandler
): Router {
  const router = Router();

  router.get(
    '/reports/filters',
    authGuard,
    requirePermission('reports.view'),
    (_req, res, next) => {
      try {
        res.json(reportsService.getFilterOptions());
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/reports/sales', authGuard, requirePermission('reports.view'), (req, res, next) => {
    try {
      const filters = parseReportFilters(req);
      res.json(reportsService.getSalesAnalytics(filters));
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/reports/inventory',
    authGuard,
    requirePermission('reports.view'),
    (req, res, next) => {
      try {
        const filters = parseReportFilters(req);
        res.json(reportsService.getInventoryAnalytics(filters));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/reports/profit',
    authGuard,
    requirePermission('reports.view'),
    requireAnyPermission('profits.view', 'accounting.view'),
    (req, res, next) => {
      try {
        const filters = parseReportFilters(req);
        res.json(reportsService.getProfitReport(filters));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/reports/purchases',
    authGuard,
    requirePermission('reports.view'),
    (req, res, next) => {
      try {
        const filters = parseReportFilters(req);
        res.json(reportsService.getPurchaseReport(filters));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/reports/financial',
    authGuard,
    requirePermission('reports.view'),
    requireAnyPermission('accounting.view', 'profits.view'),
    (req, res, next) => {
      try {
        const filters = parseReportFilters(req);
        res.json(reportsService.getFinancialReport(filters));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/reports/export-log',
    authGuard,
    requirePermission('reports.export'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const reportType =
          typeof req.body?.reportType === 'string' ? req.body.reportType.trim().slice(0, 60) : 'report';
        const format =
          typeof req.body?.format === 'string' ? req.body.format.trim().slice(0, 20) : 'csv';
        const actor = req.authUser!;
        auditRepo.record({
          userId: actor.id,
          actorName: actor.fullName,
          actionCode: 'reports.export',
          actionLabelAr: 'تصدير تقرير',
          moduleCode: 'reports',
          entityType: 'reports',
          entityId: reportType,
          summaryAr: `قام ${actor.fullName} بتصدير التقرير (${reportType}) بصيغة ${format.toUpperCase()}`,
          after: { reportType, format },
        });
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
