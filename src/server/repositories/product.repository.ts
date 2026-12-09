import type {
  ProductBarcodeRecord,
  ProductListItem,
  ProductUnitConversionRecord,
  StockHealthStatus,
} from '../../shared/types/catalog';
import {
  calculateProfitMargin,
  generateInternalEan13,
  roundQty,
} from '../../shared/utils/inventoryMath';
import type {
  CreateProductInput,
  ProductBarcodeInput,
  ProductUnitConversionInput,
  UpdateProductInput,
} from '../../shared/validation/catalog.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuthServiceError } from '../services/auth.service';
import { CategoryRepository } from './category.repository';
import { SequenceRepository } from './sequence.repository';
import { UnitRepository } from './unit.repository';

interface ProductRow {
  id: number;
  sku: string;
  name_ar: string;
  description_ar: string | null;
  category_id: number | null;
  category_name_ar: string | null;
  brand: string | null;
  manufacturer: string | null;
  base_unit_id: number;
  base_unit_name_ar: string;
  base_unit_symbol_ar: string;
  base_unit_allows_decimal: number;
  cost_price_iqd: number;
  weighted_avg_cost_iqd: number;
  sale_price_iqd: number;
  wholesale_price_iqd: number | null;
  tax_rate_bps: number;
  is_weighted: number;
  track_inventory: number;
  track_expiry: number;
  current_stock_qty: number;
  min_stock_qty: number;
  max_stock_qty: number | null;
  reorder_qty: number | null;
  image_path: string | null;
  primary_barcode: string | null;
  barcodes_count: number;
  is_active: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface BarcodeRow {
  id: number;
  product_id: number;
  barcode: string;
  unit_id: number | null;
  unit_name_ar: string | null;
  unit_symbol_ar: string | null;
  conversion_factor: number;
  label_ar: string | null;
  is_primary: number;
  is_internal: number;
  created_at: string;
}

interface ConversionRow {
  id: number;
  product_id: number;
  unit_id: number;
  unit_code: string;
  unit_name_ar: string;
  unit_symbol_ar: string;
  allows_decimal: number;
  factor_to_base: number;
  sale_price_iqd: number | null;
  wholesale_price_iqd: number | null;
  is_default_sale: number;
}

export interface ProductListFilters {
  search?: string;
  categoryId?: number;
  includeSubcategories?: boolean;
  status?: 'active' | 'archived' | 'all';
  stockStatus?: 'all' | 'low' | 'out' | 'overstock';
  productType?: 'all' | 'weighted' | 'unit';
  trackExpiry?: boolean;
}

export function deriveStockStatus(
  trackInventory: boolean,
  currentQty: number,
  minQty: number,
  maxQty: number | null
): StockHealthStatus {
  if (!trackInventory) return 'untracked';
  if (currentQty <= 0) return 'out';
  if (currentQty <= minQty) return 'low';
  if (maxQty !== null && maxQty > 0 && currentQty > maxQty) return 'overstock';
  return 'ok';
}

export class ProductRepository {
  private readonly sequenceRepo: SequenceRepository;
  private readonly categoryRepo: CategoryRepository;
  private readonly unitRepo: UnitRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.sequenceRepo = new SequenceRepository(db);
    this.categoryRepo = new CategoryRepository(db);
    this.unitRepo = new UnitRepository(db);
  }

  private mapProductRow(row: ProductRow): ProductListItem {
    const costPriceIqd = Number(row.cost_price_iqd);
    const weightedAvgCostIqd =
      Number(row.weighted_avg_cost_iqd) > 0 ? Number(row.weighted_avg_cost_iqd) : costPriceIqd;
    const salePriceIqd = Number(row.sale_price_iqd);
    const currentStockQty = roundQty(Number(row.current_stock_qty));
    const minStockQty = roundQty(Number(row.min_stock_qty));
    const maxStockQty = row.max_stock_qty === null ? null : roundQty(Number(row.max_stock_qty));
    const trackInventory = Number(row.track_inventory) === 1;
    const margin = calculateProfitMargin(costPriceIqd, salePriceIqd);

    return {
      id: Number(row.id),
      sku: row.sku,
      nameAr: row.name_ar,
      descriptionAr: row.description_ar,
      categoryId: row.category_id === null ? null : Number(row.category_id),
      categoryNameAr: row.category_name_ar,
      brand: row.brand,
      manufacturer: row.manufacturer,
      baseUnitId: Number(row.base_unit_id),
      baseUnitNameAr: row.base_unit_name_ar,
      baseUnitSymbolAr: row.base_unit_symbol_ar,
      baseUnitAllowsDecimal: Number(row.base_unit_allows_decimal) === 1,
      costPriceIqd,
      weightedAvgCostIqd,
      salePriceIqd,
      wholesalePriceIqd: row.wholesale_price_iqd === null ? null : Number(row.wholesale_price_iqd),
      taxRateBps: Number(row.tax_rate_bps),
      profitIqd: margin.profitIqd,
      profitMarginPercent: margin.marginPercent,
      isWeighted: Number(row.is_weighted) === 1,
      trackInventory,
      trackExpiry: Number(row.track_expiry) === 1,
      currentStockQty,
      minStockQty,
      maxStockQty,
      reorderQty: row.reorder_qty === null ? null : roundQty(Number(row.reorder_qty)),
      stockValueIqd: Math.round(Math.max(0, currentStockQty) * weightedAvgCostIqd),
      stockStatus: deriveStockStatus(trackInventory, currentStockQty, minStockQty, maxStockQty),
      imageUrl: row.image_path ? `/api/media/products/${row.image_path}` : null,
      primaryBarcode: row.primary_barcode,
      barcodesCount: Number(row.barcodes_count ?? 0),
      isActive: Number(row.is_active) === 1,
      archivedAt: row.archived_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private baseSelectSql(): string {
    return `
      SELECT p.id, p.sku, p.name_ar, p.description_ar, p.category_id,
             c.name_ar AS category_name_ar, p.brand, p.manufacturer,
             p.base_unit_id, u.name_ar AS base_unit_name_ar,
             u.symbol_ar AS base_unit_symbol_ar, u.allows_decimal AS base_unit_allows_decimal,
             p.cost_price_iqd, p.weighted_avg_cost_iqd, p.sale_price_iqd,
             p.wholesale_price_iqd, p.tax_rate_bps, p.is_weighted,
             p.track_inventory, p.track_expiry, p.current_stock_qty,
             p.min_stock_qty, p.max_stock_qty, p.reorder_qty, p.image_path,
             p.is_active, p.archived_at, p.created_at, p.updated_at,
             (SELECT pb.barcode FROM product_barcodes pb WHERE pb.product_id = p.id ORDER BY pb.is_primary DESC, pb.id ASC LIMIT 1) AS primary_barcode,
             (SELECT COUNT(*) FROM product_barcodes pb2 WHERE pb2.product_id = p.id) AS barcodes_count
      FROM products p
      INNER JOIN units u ON u.id = p.base_unit_id
      LEFT JOIN categories c ON c.id = p.category_id
    `;
  }

  public list(filters?: ProductListFilters): ProductListItem[] {
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    const status = filters?.status ?? 'active';
    if (status === 'active') {
      conditions.push('p.is_active = 1');
    } else if (status === 'archived') {
      conditions.push('p.is_active = 0');
    }

    if (filters?.categoryId) {
      const ids =
        filters.includeSubcategories !== false
          ? this.categoryRepo.getDescendantIds(filters.categoryId)
          : [filters.categoryId];
      const placeholders = ids.map(() => '?').join(', ');
      conditions.push(`p.category_id IN (${placeholders})`);
      params.push(...ids);
    }

    if (filters?.productType === 'weighted') {
      conditions.push('p.is_weighted = 1');
    } else if (filters?.productType === 'unit') {
      conditions.push('p.is_weighted = 0');
    }

    if (filters?.trackExpiry) {
      conditions.push('p.track_expiry = 1');
    }

    if (filters?.stockStatus === 'out') {
      conditions.push('p.track_inventory = 1 AND p.current_stock_qty <= 0');
    } else if (filters?.stockStatus === 'low') {
      conditions.push('p.track_inventory = 1 AND p.current_stock_qty > 0 AND p.current_stock_qty <= p.min_stock_qty');
    } else if (filters?.stockStatus === 'overstock') {
      conditions.push('p.track_inventory = 1 AND p.max_stock_qty IS NOT NULL AND p.max_stock_qty > 0 AND p.current_stock_qty > p.max_stock_qty');
    }

    if (filters?.search?.trim()) {
      const like = `%${filters.search.trim()}%`;
      conditions.push(`(
        p.name_ar LIKE ?
        OR p.sku LIKE ?
        OR COALESCE(p.brand, '') LIKE ?
        OR COALESCE(p.manufacturer, '') LIKE ?
        OR EXISTS (
          SELECT 1 FROM product_barcodes pbs
          WHERE pbs.product_id = p.id AND pbs.barcode LIKE ?
        )
      )`);
      params.push(like, like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db.all<ProductRow>(
      `${this.baseSelectSql()} ${whereClause} ORDER BY p.id DESC;`,
      params
    );

    return rows.map((row) => this.mapProductRow(row));
  }

  public findById(id: number): ProductListItem | null {
    const row = this.db.get<ProductRow>(`${this.baseSelectSql()} WHERE p.id = ? LIMIT 1;`, [id]);
    return row ? this.mapProductRow(row) : null;
  }

  public findByBarcode(barcode: string): ProductListItem | null {
    const cleaned = barcode.trim();
    if (!cleaned) return null;
    const row = this.db.get<ProductRow>(
      `${this.baseSelectSql()}
       INNER JOIN product_barcodes pb_match ON pb_match.product_id = p.id
       WHERE LOWER(pb_match.barcode) = LOWER(?)
       LIMIT 1;`,
      [cleaned]
    );
    return row ? this.mapProductRow(row) : null;
  }

  public getRawImageFilename(productId: number): string | null {
    const row = this.db.get<{ image_path: string | null }>(
      'SELECT image_path FROM products WHERE id = ? LIMIT 1;',
      [productId]
    );
    return row?.image_path ?? null;
  }

  public getBarcodes(productId: number): ProductBarcodeRecord[] {
    const rows = this.db.all<BarcodeRow>(
      `SELECT pb.id, pb.product_id, pb.barcode, pb.unit_id,
              u.name_ar AS unit_name_ar, u.symbol_ar AS unit_symbol_ar,
              pb.conversion_factor, pb.label_ar, pb.is_primary, pb.is_internal, pb.created_at
       FROM product_barcodes pb
       LEFT JOIN units u ON u.id = pb.unit_id
       WHERE pb.product_id = ?
       ORDER BY pb.is_primary DESC, pb.id ASC;`,
      [productId]
    );

    return rows.map((row) => ({
      id: Number(row.id),
      productId: Number(row.product_id),
      barcode: row.barcode,
      unitId: row.unit_id === null ? null : Number(row.unit_id),
      unitNameAr: row.unit_name_ar,
      unitSymbolAr: row.unit_symbol_ar,
      conversionFactor: Number(row.conversion_factor),
      labelAr: row.label_ar,
      isPrimary: Number(row.is_primary) === 1,
      isInternal: Number(row.is_internal) === 1,
      createdAt: row.created_at,
    }));
  }

  public getUnitConversions(productId: number): ProductUnitConversionRecord[] {
    const rows = this.db.all<ConversionRow>(
      `SELECT c.id, c.product_id, c.unit_id, u.code AS unit_code,
              u.name_ar AS unit_name_ar, u.symbol_ar AS unit_symbol_ar,
              u.allows_decimal, c.factor_to_base, c.sale_price_iqd,
              c.wholesale_price_iqd, c.is_default_sale
       FROM product_unit_conversions c
       INNER JOIN units u ON u.id = c.unit_id
       WHERE c.product_id = ?
       ORDER BY c.factor_to_base ASC, c.id ASC;`,
      [productId]
    );

    return rows.map((row) => ({
      id: Number(row.id),
      productId: Number(row.product_id),
      unitId: Number(row.unit_id),
      unitCode: row.unit_code,
      unitNameAr: row.unit_name_ar,
      unitSymbolAr: row.unit_symbol_ar,
      allowsDecimal: Number(row.allows_decimal) === 1,
      factorToBase: roundQty(Number(row.factor_to_base)),
      salePriceIqd: row.sale_price_iqd === null ? null : Number(row.sale_price_iqd),
      wholesalePriceIqd: row.wholesale_price_iqd === null ? null : Number(row.wholesale_price_iqd),
      isDefaultSale: Number(row.is_default_sale) === 1,
    }));
  }

  public generateUniqueInternalBarcode(): string {
    return this.db.transaction(() => {
      for (let attempt = 0; attempt < 25; attempt += 1) {
        const seq = this.sequenceRepo.next('internal_barcode', '200', 9);
        const candidate = generateInternalEan13(seq.number);
        const collision = this.db.get<{ id: number }>(
          'SELECT id FROM product_barcodes WHERE LOWER(barcode) = LOWER(?) LIMIT 1;',
          [candidate]
        );
        if (!collision) {
          return candidate;
        }
      }
      throw new Error('تعذر توليد باركود داخلي فريد.');
    });
  }

  private assertBarcodesUnique(
    barcodes: ProductBarcodeInput[],
    excludeProductId: number | null
  ): void {
    const seen = new Set<string>();
    for (const item of barcodes) {
      const normalized = item.barcode.trim().toLowerCase();
      if (seen.has(normalized)) {
        throw new AuthServiceError(
          `الباركود "${item.barcode.trim()}" مكرر ضمن قائمة باركودات المنتج.`,
          409,
          'DUPLICATE_BARCODE_IN_LIST'
        );
      }
      seen.add(normalized);

      const existing = excludeProductId
        ? this.db.get<{ product_name: string }>(
            `SELECT p.name_ar AS product_name
             FROM product_barcodes pb
             INNER JOIN products p ON p.id = pb.product_id
             WHERE LOWER(pb.barcode) = LOWER(?) AND pb.product_id != ?
             LIMIT 1;`,
            [item.barcode.trim(), excludeProductId]
          )
        : this.db.get<{ product_name: string }>(
            `SELECT p.name_ar AS product_name
             FROM product_barcodes pb
             INNER JOIN products p ON p.id = pb.product_id
             WHERE LOWER(pb.barcode) = LOWER(?)
             LIMIT 1;`,
            [item.barcode.trim()]
          );

      if (existing) {
        throw new AuthServiceError(
          `الباركود "${item.barcode.trim()}" مسجل مسبقاً للمنتج "${existing.product_name}".`,
          409,
          'DUPLICATE_BARCODE'
        );
      }
    }
  }

  private replaceBarcodes(
    productId: number,
    barcodes: ProductBarcodeInput[],
    baseUnitId: number,
    userId: number
  ): void {
    this.assertBarcodesUnique(barcodes, productId);
    this.db.run('DELETE FROM product_barcodes WHERE product_id = ?;', [productId]);

    const now = new Date().toISOString();
    let hasPrimary = barcodes.some((b) => b.isPrimary);

    barcodes.forEach((b, index) => {
      const isPrimary = b.isPrimary || (!hasPrimary && index === 0);
      if (isPrimary) hasPrimary = true;
      this.db.run(
        `INSERT INTO product_barcodes (
          product_id, barcode, unit_id, conversion_factor, label_ar,
          is_primary, is_internal, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          productId,
          b.barcode.trim(),
          b.unitId ?? baseUnitId,
          b.conversionFactor ?? 1.0,
          b.labelAr?.trim() || null,
          isPrimary ? 1 : 0,
          b.isInternal ? 1 : 0,
          userId,
          now,
          now,
        ]
      );
    });
  }

  private replaceUnitConversions(
    productId: number,
    baseUnitId: number,
    conversions: ProductUnitConversionInput[]
  ): void {
    const seen = new Set<number>();
    for (const conv of conversions) {
      if (conv.unitId === baseUnitId) {
        throw new AuthServiceError(
          'لا حاجة لإضافة تحويل للوحدة الأساسية نفسها.',
          400,
          'BASE_UNIT_CONVERSION_REDUNDANT'
        );
      }
      if (seen.has(conv.unitId)) {
        throw new AuthServiceError(
          'تم تكرار نفس وحدة القياس في جدول التحويلات.',
          400,
          'DUPLICATE_UNIT_CONVERSION'
        );
      }
      if (!this.unitRepo.findById(conv.unitId)) {
        throw new AuthServiceError('وحدة القياس المختارة غير موجودة.', 404, 'UNIT_NOT_FOUND');
      }
      seen.add(conv.unitId);
    }

    this.db.run('DELETE FROM product_unit_conversions WHERE product_id = ?;', [productId]);
    const now = new Date().toISOString();

    for (const conv of conversions) {
      this.db.run(
        `INSERT INTO product_unit_conversions (
          product_id, unit_id, factor_to_base, sale_price_iqd, wholesale_price_iqd,
          is_default_sale, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          productId,
          conv.unitId,
          roundQty(conv.factorToBase),
          conv.salePriceIqd ?? null,
          conv.wholesalePriceIqd ?? null,
          conv.isDefaultSale ? 1 : 0,
          now,
          now,
        ]
      );
    }
  }

  public create(input: CreateProductInput, userId: number): ProductListItem {
    return this.db.transaction(() => {
      const baseUnit = this.unitRepo.findById(input.baseUnitId);
      if (!baseUnit) {
        throw new AuthServiceError('وحدة القياس الأساسية غير موجودة.', 404, 'UNIT_NOT_FOUND');
      }

      if (input.categoryId) {
        const cat = this.categoryRepo.findById(input.categoryId);
        if (!cat) {
          throw new AuthServiceError('التصنيف المحدد غير موجود.', 404, 'CATEGORY_NOT_FOUND');
        }
      }

      if (
        input.maxStockQty !== null &&
        input.maxStockQty !== undefined &&
        input.minStockQty !== undefined &&
        input.maxStockQty < input.minStockQty
      ) {
        throw new AuthServiceError(
          'الحد الأقصى للمخزون يجب أن يكون أكبر من أو يساوي الحد الأدنى.',
          400,
          'INVALID_STOCK_BOUNDS'
        );
      }

      let sku = input.sku?.trim() || '';
      if (!sku) {
        sku = this.sequenceRepo.next('product_sku', 'PRD', 5).formatted;
      } else {
        const dupSku = this.db.get<{ id: number }>(
          'SELECT id FROM products WHERE LOWER(sku) = LOWER(?) LIMIT 1;',
          [sku]
        );
        if (dupSku) {
          throw new AuthServiceError(
            `رمز المنتج "${sku}" مستخدم مسبقاً لمنتج آخر.`,
            409,
            'DUPLICATE_SKU'
          );
        }
      }

      const barcodes = input.barcodes ?? [];
      if (barcodes.length > 0) {
        this.assertBarcodesUnique(barcodes, null);
      }

      const now = new Date().toISOString();
      const isWeighted = input.isWeighted ?? baseUnit.allowsDecimal;
      const initialCost = Math.trunc(input.costPriceIqd);

      const res = this.db.run(
        `INSERT INTO products (
          sku, name_ar, description_ar, category_id, brand, manufacturer,
          base_unit_id, cost_price_iqd, weighted_avg_cost_iqd, sale_price_iqd,
          wholesale_price_iqd, tax_rate_bps, is_weighted, track_inventory, track_expiry,
          current_stock_qty, min_stock_qty, max_stock_qty, reorder_qty,
          is_active, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          sku,
          input.nameAr.trim(),
          input.descriptionAr?.trim() || null,
          input.categoryId ?? null,
          input.brand?.trim() || null,
          input.manufacturer?.trim() || null,
          input.baseUnitId,
          initialCost,
          initialCost,
          Math.trunc(input.salePriceIqd),
          input.wholesalePriceIqd !== null && input.wholesalePriceIqd !== undefined
            ? Math.trunc(input.wholesalePriceIqd)
            : null,
          input.taxRateBps ?? 0,
          isWeighted ? 1 : 0,
          input.trackInventory !== false ? 1 : 0,
          input.trackExpiry ? 1 : 0,
          roundQty(input.minStockQty ?? 0),
          input.maxStockQty !== null && input.maxStockQty !== undefined
            ? roundQty(input.maxStockQty)
            : null,
          input.reorderQty !== null && input.reorderQty !== undefined
            ? roundQty(input.reorderQty)
            : null,
          input.isActive !== false ? 1 : 0,
          userId,
          userId,
          now,
          now,
        ]
      );

      const productId = Number(res.lastInsertRowid);

      if (barcodes.length > 0) {
        this.replaceBarcodes(productId, barcodes, input.baseUnitId, userId);
      }

      if (input.unitConversions && input.unitConversions.length > 0) {
        this.replaceUnitConversions(productId, input.baseUnitId, input.unitConversions);
      }

      return this.findById(productId)!;
    });
  }

  public update(id: number, input: UpdateProductInput, userId: number): ProductListItem {
    return this.db.transaction(() => {
      const existing = this.findById(id);
      if (!existing) {
        throw new AuthServiceError('المنتج غير موجود.', 404, 'PRODUCT_NOT_FOUND');
      }

      const baseUnit = this.unitRepo.findById(input.baseUnitId);
      if (!baseUnit) {
        throw new AuthServiceError('وحدة القياس الأساسية غير موجودة.', 404, 'UNIT_NOT_FOUND');
      }

      if (input.categoryId) {
        const cat = this.categoryRepo.findById(input.categoryId);
        if (!cat) {
          throw new AuthServiceError('التصنيف المحدد غير موجود.', 404, 'CATEGORY_NOT_FOUND');
        }
      }

      if (
        input.maxStockQty !== null &&
        input.maxStockQty !== undefined &&
        input.minStockQty !== undefined &&
        input.maxStockQty < input.minStockQty
      ) {
        throw new AuthServiceError(
          'الحد الأقصى للمخزون يجب أن يكون أكبر من أو يساوي الحد الأدنى.',
          400,
          'INVALID_STOCK_BOUNDS'
        );
      }

      const sku = input.sku?.trim() || existing.sku;
      const dupSku = this.db.get<{ id: number }>(
        'SELECT id FROM products WHERE LOWER(sku) = LOWER(?) AND id != ? LIMIT 1;',
        [sku, id]
      );
      if (dupSku) {
        throw new AuthServiceError(
          `رمز المنتج "${sku}" مستخدم مسبقاً لمنتج آخر.`,
          409,
          'DUPLICATE_SKU'
        );
      }

      const now = new Date().toISOString();
      const nextActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0;
      const archivedAt = nextActive === 0 ? existing.archivedAt ?? now : null;

      // Note: NEVER modifies current_stock_qty or historical sales costs!
      // Only updates weighted_avg_cost_iqd when current stock is zero.
      const nextWeightedCost =
        existing.currentStockQty <= 0 ? Math.trunc(input.costPriceIqd) : existing.weightedAvgCostIqd;

      this.db.run(
        `UPDATE products
         SET sku = ?, name_ar = ?, description_ar = ?, category_id = ?,
             brand = ?, manufacturer = ?, base_unit_id = ?,
             cost_price_iqd = ?, weighted_avg_cost_iqd = ?,
             sale_price_iqd = ?, wholesale_price_iqd = ?, tax_rate_bps = ?,
             is_weighted = ?, track_inventory = ?, track_expiry = ?,
             min_stock_qty = ?, max_stock_qty = ?, reorder_qty = ?,
             is_active = ?, archived_at = ?, updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [
          sku,
          input.nameAr.trim(),
          input.descriptionAr?.trim() || null,
          input.categoryId ?? null,
          input.brand?.trim() || null,
          input.manufacturer?.trim() || null,
          input.baseUnitId,
          Math.trunc(input.costPriceIqd),
          nextWeightedCost,
          Math.trunc(input.salePriceIqd),
          input.wholesalePriceIqd !== null && input.wholesalePriceIqd !== undefined
            ? Math.trunc(input.wholesalePriceIqd)
            : null,
          input.taxRateBps ?? existing.taxRateBps,
          (input.isWeighted ?? existing.isWeighted) ? 1 : 0,
          (input.trackInventory ?? existing.trackInventory) ? 1 : 0,
          (input.trackExpiry ?? existing.trackExpiry) ? 1 : 0,
          roundQty(input.minStockQty ?? existing.minStockQty),
          input.maxStockQty !== null && input.maxStockQty !== undefined
            ? roundQty(input.maxStockQty)
            : null,
          input.reorderQty !== null && input.reorderQty !== undefined
            ? roundQty(input.reorderQty)
            : null,
          nextActive,
          archivedAt,
          userId,
          now,
          id,
        ]
      );

      if (input.barcodes !== undefined) {
        this.replaceBarcodes(id, input.barcodes, input.baseUnitId, userId);
      }

      if (input.unitConversions !== undefined) {
        this.replaceUnitConversions(id, input.baseUnitId, input.unitConversions);
      }

      return this.findById(id)!;
    });
  }

  public setArchived(id: number, archived: boolean, userId: number): ProductListItem {
    const existing = this.findById(id);
    if (!existing) {
      throw new AuthServiceError('المنتج غير موجود.', 404, 'PRODUCT_NOT_FOUND');
    }
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE products
       SET is_active = ?, archived_at = ?, updated_by = ?, updated_at = ?
       WHERE id = ?;`,
      [archived ? 0 : 1, archived ? now : null, userId, now, id]
    );
    return this.findById(id)!;
  }

  public setImagePath(id: number, imageFilename: string | null, userId: number): ProductListItem {
    const now = new Date().toISOString();
    this.db.run(
      'UPDATE products SET image_path = ?, updated_by = ?, updated_at = ? WHERE id = ?;',
      [imageFilename, userId, now, id]
    );
    return this.findById(id)!;
  }

  public addBarcode(
    productId: number,
    input: ProductBarcodeInput,
    userId: number
  ): ProductBarcodeRecord[] {
    return this.db.transaction(() => {
      const product = this.findById(productId);
      if (!product) {
        throw new AuthServiceError('المنتج غير موجود.', 404, 'PRODUCT_NOT_FOUND');
      }
      this.assertBarcodesUnique([input], null);

      const now = new Date().toISOString();
      if (input.isPrimary) {
        this.db.run('UPDATE product_barcodes SET is_primary = 0 WHERE product_id = ?;', [productId]);
      }

      const existingCount = this.getBarcodes(productId).length;
      const isPrimary = input.isPrimary || existingCount === 0;

      this.db.run(
        `INSERT INTO product_barcodes (
          product_id, barcode, unit_id, conversion_factor, label_ar,
          is_primary, is_internal, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          productId,
          input.barcode.trim(),
          input.unitId ?? product.baseUnitId,
          input.conversionFactor ?? 1.0,
          input.labelAr?.trim() || null,
          isPrimary ? 1 : 0,
          input.isInternal ? 1 : 0,
          userId,
          now,
          now,
        ]
      );

      return this.getBarcodes(productId);
    });
  }

  public removeBarcode(productId: number, barcodeId: number): ProductBarcodeRecord[] {
    return this.db.transaction(() => {
      this.db.run('DELETE FROM product_barcodes WHERE id = ? AND product_id = ?;', [
        barcodeId,
        productId,
      ]);
      const remaining = this.getBarcodes(productId);
      if (remaining.length > 0 && !remaining.some((b) => b.isPrimary)) {
        this.db.run('UPDATE product_barcodes SET is_primary = 1 WHERE id = ?;', [remaining[0].id]);
      }
      return this.getBarcodes(productId);
    });
  }
}
