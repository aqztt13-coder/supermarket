import { Router, type RequestHandler } from 'express';
import type { StockMovementType } from '../../shared/types/catalog';
import {
  approveStockCountSchema,
  createStockCountSchema,
  stockMovementInputSchema,
  updateStockCountItemsSchema,
} from '../../shared/validation/catalog.schema';
import {
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { AuthServiceError } from '../services/auth.service';
import type { InventoryService } from '../services/inventory.service';

function parsePositiveId(raw: string, labelAr: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AuthServiceError(`معرّف ${labelAr} غير صالح.`, 400, 'INVALID_ID');
  }
  return num;
}

export function createInventoryRouter(
  inventoryService: InventoryService,
  authGuard: RequestHandler
): Router {
  const router = Router();
  const invGuard = requirePermission('inventory.view');
  const invAdjustGuard = requirePermission('inventory.adjust');

  router.get('/inventory/overview', authGuard, invGuard, (_req, res, next) => {
    try {
      res.json(inventoryService.getOverview());
    } catch (err) {
      next(err);
    }
  });

  router.get('/inventory/alerts', authGuard, invGuard, (_req, res, next) => {
    try {
      res.json(inventoryService.getAlerts());
    } catch (err) {
      next(err);
    }
  });

  router.get('/inventory/batches', authGuard, invGuard, (req, res, next) => {
    try {
      const productIdRaw =
        typeof req.query.productId === 'string' ? Number(req.query.productId) : NaN;
      const productId =
        Number.isInteger(productIdRaw) && productIdRaw > 0 ? productIdRaw : undefined;
      const filterRaw = typeof req.query.filter === 'string' ? req.query.filter : 'all';
      const filter =
        filterRaw === 'active' ||
        filterRaw === 'expiring_soon' ||
        filterRaw === 'expired' ||
        filterRaw === 'depleted'
          ? filterRaw
          : 'all';
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      res.json({ items: inventoryService.listBatches({ productId, filter, search }) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/inventory/movements', authGuard, invGuard, (req, res, next) => {
    try {
      const productIdRaw =
        typeof req.query.productId === 'string' ? Number(req.query.productId) : NaN;
      const productId =
        Number.isInteger(productIdRaw) && productIdRaw > 0 ? productIdRaw : undefined;
      const movementType =
        typeof req.query.movementType === 'string'
          ? (req.query.movementType as StockMovementType | 'all')
          : 'all';
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
      const limit = Number.isFinite(limitRaw) ? limitRaw : 100;
      res.json({
        items: inventoryService.listMovements({ productId, movementType, search, limit }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/inventory/movements',
    authGuard,
    invAdjustGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = stockMovementInputSchema.parse(req.body);
        const movements = inventoryService.recordStockMovement(parsed, req.authUser!);
        res.status(201).json({ items: movements });
      } catch (err) {
        next(err);
      }
    }
  );

  // Stock Counting
  router.get('/inventory/counts', authGuard, invGuard, (_req, res, next) => {
    try {
      res.json({ items: inventoryService.listStockCounts() });
    } catch (err) {
      next(err);
    }
  });

  router.get('/inventory/counts/:id', authGuard, invGuard, (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id, 'الجرد');
      const detail = inventoryService.getStockCountDetail(id);
      if (!detail) {
        res.status(404).json({ error: 'جلسة الجرد غير موجودة.', code: 'STOCK_COUNT_NOT_FOUND' });
        return;
      }
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/inventory/counts',
    authGuard,
    invAdjustGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createStockCountSchema.parse(req.body);
        const created = inventoryService.createStockCount(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/inventory/counts/:id/items',
    authGuard,
    invAdjustGuard,
    (req, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'الجرد');
        const parsed = updateStockCountItemsSchema.parse(req.body);
        const updated = inventoryService.updateStockCountItems(id, parsed);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/inventory/counts/:id/approve',
    authGuard,
    invAdjustGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'الجرد');
        const parsed = approveStockCountSchema.parse(req.body ?? {});
        const approved = inventoryService.approveStockCount(id, parsed, req.authUser!);
        res.json(approved);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
