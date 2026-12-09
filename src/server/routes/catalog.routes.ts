import { Router, type RequestHandler } from 'express';
import {
  createCategorySchema,
  createProductSchema,
  productBarcodeInputSchema,
  updateCategorySchema,
  updateProductSchema,
  uploadProductImageSchema,
} from '../../shared/validation/catalog.schema';
import type { ProductDetailRecord, ProductListItem } from '../../shared/types/catalog';
import {
  requireAnyPermission,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { hasPermission } from '../security/permissions';
import { AuthServiceError } from '../services/auth.service';
import type { CatalogService } from '../services/catalog.service';

function redactProductListItem(item: ProductListItem, canViewCost: boolean): ProductListItem {
  if (canViewCost) return item;
  return {
    ...item,
    costPriceIqd: 0,
    weightedAvgCostIqd: 0,
    profitIqd: 0,
    profitMarginPercent: 0,
    stockValueIqd: 0,
  };
}

function redactProductDetail(detail: ProductDetailRecord, canViewCost: boolean): ProductDetailRecord {
  if (canViewCost) return detail;
  return {
    ...detail,
    costPriceIqd: 0,
    weightedAvgCostIqd: 0,
    profitIqd: 0,
    profitMarginPercent: 0,
    stockValueIqd: 0,
    batches: detail.batches.map((b) => ({ ...b, unitCostIqd: 0, remainingValueIqd: 0 })),
    recentMovements: detail.recentMovements.map((m) => ({ ...m, unitCostIqd: 0 })),
  };
}

function parsePositiveId(raw: string, labelAr: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AuthServiceError(`معرّف ${labelAr} غير صالح.`, 400, 'INVALID_ID');
  }
  return num;
}

export function createCatalogRouter(
  catalogService: CatalogService,
  authGuard: RequestHandler
): Router {
  const router = Router();

  // Serve locally stored product images (strict UUID filename & path confinement)
  router.get('/media/products/:filename', (req, res) => {
    const resolved = catalogService.resolveProductImageFile(String(req.params.filename || ''));
    if (!resolved) {
      res.status(404).json({ error: 'الصورة المطلوبة غير موجودة.', code: 'IMAGE_NOT_FOUND' });
      return;
    }
    res.setHeader('Content-Type', resolved.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(resolved.fullPath);
  });

  // Units
  router.get('/units', authGuard, (_req, res, next) => {
    try {
      res.json({ items: catalogService.listUnits() });
    } catch (err) {
      next(err);
    }
  });

  // Categories
  router.get(
    '/categories',
    authGuard,
    requireAnyPermission('categories.view', 'products.view', 'pos.operate'),
    (req, res, next) => {
      try {
        const statusParam = typeof req.query.status === 'string' ? req.query.status : 'all';
        const status =
          statusParam === 'active' || statusParam === 'archived' ? statusParam : 'all';
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        res.json({ items: catalogService.listCategories({ status, search }) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/categories',
    authGuard,
    requirePermission('categories.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createCategorySchema.parse(req.body);
        const created = catalogService.createCategory(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/categories/:id',
    authGuard,
    requirePermission('categories.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'التصنيف');
        const parsed = updateCategorySchema.parse(req.body);
        const updated = catalogService.updateCategory(id, parsed, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/categories/:id/archive',
    authGuard,
    requirePermission('categories.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'التصنيف');
        const archived = req.body?.archived !== false;
        const updated = catalogService.setCategoryArchived(id, archived, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  // Products
  router.get(
    '/products',
    authGuard,
    requirePermission('products.view'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        const categoryIdRaw = typeof req.query.categoryId === 'string' ? Number(req.query.categoryId) : NaN;
        const categoryId = Number.isInteger(categoryIdRaw) && categoryIdRaw > 0 ? categoryIdRaw : undefined;

        const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'active';
        const status =
          statusRaw === 'active' || statusRaw === 'archived' || statusRaw === 'all'
            ? statusRaw
            : 'active';

        const stockRaw = typeof req.query.stockStatus === 'string' ? req.query.stockStatus : 'all';
        const stockStatus =
          stockRaw === 'low' || stockRaw === 'out' || stockRaw === 'overstock' ? stockRaw : 'all';

        const typeRaw = typeof req.query.productType === 'string' ? req.query.productType : 'all';
        const productType =
          typeRaw === 'weighted' || typeRaw === 'unit' ? typeRaw : 'all';

        const trackExpiry = req.query.trackExpiry === 'true';
        const canViewCost = hasPermission(req.authUser!, 'products.view_cost');

        const items = catalogService
          .listProducts({
            search,
            categoryId,
            includeSubcategories: req.query.includeSubcategories !== 'false',
            status,
            stockStatus,
            productType,
            trackExpiry: trackExpiry || undefined,
          })
          .map((item) => redactProductListItem(item, canViewCost));

        res.json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/products/barcodes/generate',
    authGuard,
    requireAnyPermission('products.create', 'products.edit'),
    (_req, res, next) => {
      try {
        res.json({ barcode: catalogService.generateInternalBarcode() });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/products/barcode/:code',
    authGuard,
    requirePermission('products.view'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const found = catalogService.findProductByBarcode(String(req.params.code || ''));
        if (!found) {
          res.status(404).json({ error: 'لم يتم العثور على منتج بهذا الباركود.', code: 'BARCODE_NOT_FOUND' });
          return;
        }
        const canViewCost = hasPermission(req.authUser!, 'products.view_cost');
        res.json(redactProductDetail(found, canViewCost));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/products/:id',
    authGuard,
    requirePermission('products.view'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المنتج');
        const detail = catalogService.getProductDetail(id);
        const canViewCost = hasPermission(req.authUser!, 'products.view_cost');
        res.json(redactProductDetail(detail, canViewCost));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/products',
    authGuard,
    requirePermission('products.create'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createProductSchema.parse(req.body);
        const created = catalogService.createProduct(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/products/:id',
    authGuard,
    requirePermission('products.edit'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المنتج');
        const parsed = updateProductSchema.parse(req.body);
        const updated = catalogService.updateProduct(id, parsed, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/products/:id/archive',
    authGuard,
    requirePermission('products.archive'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المنتج');
        const archived = req.body?.archived !== false;
        const updated = catalogService.setProductArchived(id, archived, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/products/:id/barcodes',
    authGuard,
    requirePermission('products.edit'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المنتج');
        const parsed = productBarcodeInputSchema.parse(req.body);
        const barcodes = catalogService.addProductBarcode(id, parsed, req.authUser!);
        res.status(201).json({ items: barcodes });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/products/:id/barcodes/:barcodeId',
    authGuard,
    requirePermission('products.edit'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المنتج');
        const barcodeId = parsePositiveId(req.params.barcodeId, 'الباركود');
        const barcodes = catalogService.removeProductBarcode(id, barcodeId, req.authUser!);
        res.json({ items: barcodes });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/products/:id/image',
    authGuard,
    requirePermission('products.edit'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المنتج');
        const parsed = uploadProductImageSchema.parse(req.body);
        const updated = catalogService.uploadProductImage(id, parsed, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/products/:id/image',
    authGuard,
    requirePermission('products.edit'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id, 'المنتج');
        const updated = catalogService.removeProductImage(id, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
