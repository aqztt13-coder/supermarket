import type { UserProfile } from '../../shared/types/domain';
import {
  SALE_PAYMENT_METHOD_LABELS_AR,
  SALE_PAYMENT_STATUS_LABELS_AR,
  SALE_REFUND_METHOD_LABELS_AR,
  SALE_RETURN_CONDITION_LABELS_AR,
  SALE_STATUS_LABELS_AR,
  type PosBarcodeLookupResponse,
  type PosBootstrapResponse,
  type PosProductCard,
  type PosUnitOption,
  type SaleBatchAllocationRecord,
  type SaleInvoiceDetail,
  type SaleInvoiceItemRecord,
  type SaleInvoiceStatus,
  type SaleInvoiceSummary,
  type SalePaymentMethod,
  type SalePaymentRecord,
  type SalePaymentStatus,
  type SaleRefundMethod,
  type SaleReturnCondition,
  type SaleReturnStatus,
  type SalesAnalyticsReport,
  type SalesReturnItemRecord,
  type SalesReturnRecord,
} from '../../shared/types/sales';
import { DEFAULT_TIMEZONE } from '../../shared/utils/formatters';
import { convertToBaseQuantity, roundQty } from '../../shared/utils/inventoryMath';
import {
  calculatePaymentSettlement,
  calculateSaleReturnLineRefund,
  calculateSaleReturnableBaseQty,
  calculateSalesInvoiceTotals,
} from '../../shared/utils/salesMath';
import type {
  CancelSaleInput,
  CompleteSaleInput,
  CreateSalesReturnInput,
  SaleLineInput,
  SaveDraftSaleInput,
} from '../../shared/validation/sales.schema';
import type { DatabaseAdapter, SqlParam } from '../database/types';
import { AuthServiceError } from '../services/auth.service';
import { CustomerRepository } from './customer.repository';
import { InventoryRepository } from './inventory.repository';
import { ProductRepository } from './product.repository';
import { SequenceRepository } from './sequence.repository';

function todayBaghdadIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function daysAgoBaghdadIso(days: number): string {
  const target = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

interface PosProductRow {
  id: number;
  sku: string;
  name_ar: string;
  category_id: number | null;
  category_name_ar: string | null;
  primary_barcode: string | null;
  image_path: string | null;
  base_unit_id: number;
  base_unit_name_ar: string;
  base_unit_symbol_ar: string;
  allows_decimal: number;
  is_weighted: number;
  track_inventory: number;
  current_stock_qty: number;
  min_stock_qty: number;
  sale_price_iqd: number;
  wholesale_price_iqd: number | null;
  weighted_avg_cost_iqd: number;
  sold_count: number;
}

interface SaleInvoiceRow {
  id: number;
  invoice_number: string;
  customer_id: number | null;
  customer_name_live: string | null;
  customer_name_snapshot: string | null;
  invoice_date: string;
  status: SaleInvoiceStatus;
  is_held: number;
  hold_label: string | null;
  payment_status: SalePaymentStatus;
  subtotal_iqd: number;
  line_discount_total_iqd: number;
  discount_iqd: number;
  tax_rate_bps: number;
  tax_iqd: number;
  total_iqd: number;
  paid_iqd: number;
  tendered_iqd: number;
  change_iqd: number;
  balance_due_iqd: number;
  total_cost_iqd: number;
  items_count: number;
  payment_methods_csv: string | null;
  created_by: number | null;
  cashier_name_live: string | null;
  cashier_name_snapshot: string | null;
  notes: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason_ar: string | null;
  created_at: string;
}

interface SaleItemRow {
  id: number;
  product_id: number;
  product_name_live: string;
  product_name_snapshot: string | null;
  product_sku_live: string;
  product_sku_snapshot: string | null;
  barcode_snapshot: string | null;
  unit_id: number | null;
  unit_symbol_live: string | null;
  unit_symbol_snapshot: string | null;
  conversion_factor: number;
  quantity: number;
  base_quantity: number;
  returned_base_qty: number;
  unit_price_iqd: number;
  unit_cost_iqd: number;
  total_cost_iqd: number;
  discount_iqd: number;
  tax_iqd: number;
  line_total_iqd: number;
  is_weighted: number;
  allows_decimal: number;
  allocations_json: string | null;
}

interface SalePaymentRow {
  id: number;
  payment_method: SalePaymentMethod;
  amount_iqd: number;
  reference_number: string | null;
  status: 'posted' | 'reversed';
  notes: string | null;
  paid_at: string;
}

interface SaleReturnRow {
  id: number;
  return_number: string;
  sales_invoice_id: number;
  sales_invoice_number: string;
  customer_id: number | null;
  customer_name_live: string | null;
  customer_name_snapshot: string | null;
  return_date: string;
  refund_method: SaleRefundMethod;
  status: SaleReturnStatus;
  refund_total_iqd: number;
  total_cost_iqd: number;
  reason: string | null;
  notes: string | null;
  cashier_name_live: string | null;
  items_count: number;
  resalable_items_count: number;
  damaged_items_count: number;
  created_at: string;
}

interface SaleReturnItemRow {
  id: number;
  sales_item_id: number | null;
  product_id: number;
  product_name_live: string;
  product_name_snapshot: string | null;
  barcode_snapshot: string | null;
  unit_id: number | null;
  unit_symbol_live: string | null;
  unit_symbol_snapshot: string | null;
  conversion_factor: number;
  quantity: number;
  base_quantity: number;
  unit_price_iqd: number;
  unit_cost_iqd: number;
  total_cost_iqd: number;
  line_total_iqd: number;
  restock_flag: number;
  item_condition: SaleReturnCondition;
}

export interface ListSalesInvoicesFilters {
  search?: string;
  status?: 'all' | 'draft' | 'held' | 'completed' | 'void' | 'returned';
  paymentStatus?: 'all' | SalePaymentStatus;
  cashierId?: number;
  customerId?: number;
  fromDate?: string;
  toDate?: string;
  limit?: number;
}

export interface ListSalesReturnsFilters {
  search?: string;
  fromDate?: string;
  toDate?: string;
  refundMethod?: 'all' | SaleRefundMethod;
  limit?: number;
}

export class SalesRepository {
  private readonly productRepo: ProductRepository;
  private readonly inventoryRepo: InventoryRepository;
  private readonly customerRepo: CustomerRepository;
  private readonly sequenceRepo: SequenceRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.productRepo = new ProductRepository(db);
    this.inventoryRepo = new InventoryRepository(db);
    this.customerRepo = new CustomerRepository(db);
    this.sequenceRepo = new SequenceRepository(db);
  }

  private peekNextInvoiceNumber(): string {
    const row = this.db.get<{ prefix: string; current_number: number; padding_length: number }>(
      `SELECT prefix, current_number, padding_length
       FROM document_sequences
       WHERE doc_type = 'sales_invoice' LIMIT 1;`
    );
    const prefix = row?.prefix ?? 'SAL';
    const nextNum = Number(row?.current_number ?? 0) + 1;
    const pad = Number(row?.padding_length ?? 6);
    return `${prefix}-${String(nextNum).padStart(pad, '0')}`;
  }

  private getDefaultTaxRateBps(): number {
    const row = this.db.get<{ default_tax_rate_bps: number }>(
      'SELECT default_tax_rate_bps FROM store_settings WHERE id = 1 LIMIT 1;'
    );
    return Number(row?.default_tax_rate_bps ?? 0);
  }

  private getOpenCashSessionId(actorId: number): number | null {
    const own = this.db.get<{ id: number }>(
      `SELECT id FROM cash_sessions WHERE status = 'open' AND opened_by = ? ORDER BY id DESC LIMIT 1;`,
      [actorId]
    );
    if (own) return Number(own.id);
    const anyOpen = this.db.get<{ id: number }>(
      `SELECT id FROM cash_sessions WHERE status = 'open' ORDER BY id DESC LIMIT 1;`
    );
    return anyOpen ? Number(anyOpen.id) : null;
  }

  private buildUnitOptionsMap(productIds: number[], rowsById: Map<number, PosProductRow>): Map<number, PosUnitOption[]> {
    const map = new Map<number, PosUnitOption[]>();
    for (const pid of productIds) {
      const p = rowsById.get(pid);
      if (!p) continue;
      map.set(pid, [
        {
          unitId: Number(p.base_unit_id),
          unitNameAr: p.base_unit_name_ar,
          unitSymbolAr: p.base_unit_symbol_ar,
          factorToBase: 1,
          salePriceIqd: Number(p.sale_price_iqd),
          allowsDecimal: Number(p.allows_decimal) === 1 || Number(p.is_weighted) === 1,
          isBase: true,
        },
      ]);
    }

    if (productIds.length === 0) return map;
    const placeholders = productIds.map(() => '?').join(', ');
    const convRows = this.db.all<{
      product_id: number;
      unit_id: number;
      unit_name_ar: string;
      unit_symbol_ar: string;
      allows_decimal: number;
      factor_to_base: number;
      sale_price_iqd: number | null;
    }>(
      `SELECT c.product_id, c.unit_id, u.name_ar AS unit_name_ar, u.symbol_ar AS unit_symbol_ar,
              u.allows_decimal, c.factor_to_base, c.sale_price_iqd
       FROM product_unit_conversions c
       INNER JOIN units u ON u.id = c.unit_id
       WHERE c.product_id IN (${placeholders})
       ORDER BY c.factor_to_base ASC, c.id ASC;`,
      productIds
    );

    for (const c of convRows) {
      const pid = Number(c.product_id);
      const base = rowsById.get(pid);
      if (!base) continue;
      const list = map.get(pid) ?? [];
      const factor = roundQty(Number(c.factor_to_base));
      const computedPrice =
        c.sale_price_iqd !== null
          ? Number(c.sale_price_iqd)
          : Math.round(Number(base.sale_price_iqd) * factor);
      list.push({
        unitId: Number(c.unit_id),
        unitNameAr: c.unit_name_ar,
        unitSymbolAr: c.unit_symbol_ar,
        factorToBase: factor,
        salePriceIqd: computedPrice,
        allowsDecimal: Number(c.allows_decimal) === 1,
        isBase: false,
      });
      map.set(pid, list);
    }

    return map;
  }

  private mapPosProducts(rows: PosProductRow[]): PosProductCard[] {
    const ids = rows.map((r) => Number(r.id));
    const rowMap = new Map(rows.map((r) => [Number(r.id), r]));
    const unitOptionsMap = this.buildUnitOptionsMap(ids, rowMap);

    return rows.map((row) => ({
      id: Number(row.id),
      sku: row.sku,
      nameAr: row.name_ar,
      categoryId: row.category_id === null ? null : Number(row.category_id),
      categoryNameAr: row.category_name_ar,
      primaryBarcode: row.primary_barcode,
      imageUrl: row.image_path ? `/api/media/products/${row.image_path}` : null,
      baseUnitId: Number(row.base_unit_id),
      baseUnitNameAr: row.base_unit_name_ar,
      baseUnitSymbolAr: row.base_unit_symbol_ar,
      isWeighted: Number(row.is_weighted) === 1,
      allowsDecimal: Number(row.allows_decimal) === 1 || Number(row.is_weighted) === 1,
      trackInventory: Number(row.track_inventory) === 1,
      currentStockQty: roundQty(Number(row.current_stock_qty)),
      minStockQty: roundQty(Number(row.min_stock_qty)),
      salePriceIqd: Number(row.sale_price_iqd),
      wholesalePriceIqd: row.wholesale_price_iqd === null ? null : Number(row.wholesale_price_iqd),
      weightedAvgCostIqd: Number(row.weighted_avg_cost_iqd),
      soldCount: roundQty(Number(row.sold_count ?? 0)),
      unitOptions: unitOptionsMap.get(Number(row.id)) ?? [],
    }));
  }

  private posProductSelectSql(): string {
    return `
      SELECT p.id, p.sku, p.name_ar, p.category_id, c.name_ar AS category_name_ar,
             (SELECT pb.barcode FROM product_barcodes pb WHERE pb.product_id = p.id ORDER BY pb.is_primary DESC, pb.id ASC LIMIT 1) AS primary_barcode,
             p.image_path, p.base_unit_id, u.name_ar AS base_unit_name_ar,
             u.symbol_ar AS base_unit_symbol_ar, u.allows_decimal, p.is_weighted,
             p.track_inventory, p.current_stock_qty, p.min_stock_qty,
             p.sale_price_iqd, p.wholesale_price_iqd, p.weighted_avg_cost_iqd,
             COALESCE((
               SELECT SUM(si.quantity)
               FROM sales_items si
               INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
               WHERE si.product_id = p.id AND inv.status IN ('completed', 'returned')
             ), 0) AS sold_count
      FROM products p
      INNER JOIN units u ON u.id = p.base_unit_id
      LEFT JOIN categories c ON c.id = p.category_id
    `;
  }

  public listPosProducts(options?: {
    search?: string;
    categoryId?: number;
    frequentOnly?: boolean;
    limit?: number;
  }): PosProductCard[] {
    const conditions: string[] = ['p.is_active = 1'];
    const params: SqlParam[] = [];

    if (options?.categoryId) {
      conditions.push('p.category_id = ?');
      params.push(options.categoryId);
    }

    if (options?.search?.trim()) {
      const like = `%${options.search.trim()}%`;
      conditions.push(`(
        p.name_ar LIKE ?
        OR p.sku LIKE ?
        OR COALESCE(p.brand, '') LIKE ?
        OR EXISTS (
          SELECT 1 FROM product_barcodes pb2
          WHERE pb2.product_id = p.id AND pb2.barcode LIKE ?
        )
      )`);
      params.push(like, like, like, like);
    }

    const limit = Math.max(1, Math.min(120, Math.trunc(options?.limit ?? 60)));
    const orderBy = options?.frequentOnly
      ? 'ORDER BY sold_count DESC, p.current_stock_qty DESC, p.name_ar ASC'
      : 'ORDER BY sold_count DESC, p.name_ar ASC';

    const rows = this.db.all<PosProductRow>(
      `${this.posProductSelectSql()} WHERE ${conditions.join(' AND ')} ${orderBy} LIMIT ?;`,
      [...params, limit]
    );
    return this.mapPosProducts(rows);
  }

  public scanBarcode(rawBarcode: string): PosBarcodeLookupResponse {
    const cleaned = rawBarcode.trim();
    if (!cleaned) {
      return {
        found: false,
        barcode: '',
        product: null,
        matchedUnitId: null,
        matchedUnitSymbolAr: null,
        matchedConversionFactor: 1,
        matchedUnitPriceIqd: 0,
        messageAr: 'يرجى مسح أو إدخال الباركود أولاً.',
      };
    }

    const match = this.db.get<{
      product_id: number;
      barcode: string;
      unit_id: number | null;
      conversion_factor: number;
      is_active: number;
    }>(
      `SELECT pb.product_id, pb.barcode, pb.unit_id, pb.conversion_factor, p.is_active
       FROM product_barcodes pb
       INNER JOIN products p ON p.id = pb.product_id
       WHERE LOWER(pb.barcode) = LOWER(?)
       LIMIT 1;`,
      [cleaned]
    );

    if (!match) {
      // Fallback: check exact SKU match so cashier can also scan internal SKUs
      const skuMatch = this.db.get<{ id: number; is_active: number }>(
        'SELECT id, is_active FROM products WHERE LOWER(sku) = LOWER(?) LIMIT 1;',
        [cleaned]
      );
      if (!skuMatch) {
        return {
          found: false,
          barcode: cleaned,
          product: null,
          matchedUnitId: null,
          matchedUnitSymbolAr: null,
          matchedConversionFactor: 1,
          matchedUnitPriceIqd: 0,
          messageAr: `الباركود "${cleaned}" غير مسجل في النظام.`,
        };
      }
      if (Number(skuMatch.is_active) !== 1) {
        return {
          found: false,
          barcode: cleaned,
          product: null,
          matchedUnitId: null,
          matchedUnitSymbolAr: null,
          matchedConversionFactor: 1,
          matchedUnitPriceIqd: 0,
          messageAr: 'هذا المنتج مؤرشف وغير متاح حالياً في نقطة البيع.',
        };
      }
      const rows = this.db.all<PosProductRow>(
        `${this.posProductSelectSql()} WHERE p.id = ? LIMIT 1;`,
        [skuMatch.id]
      );
      const product = this.mapPosProducts(rows)[0] ?? null;
      if (!product) {
        return {
          found: false,
          barcode: cleaned,
          product: null,
          matchedUnitId: null,
          matchedUnitSymbolAr: null,
          matchedConversionFactor: 1,
          matchedUnitPriceIqd: 0,
          messageAr: `الباركود "${cleaned}" غير مسجل في النظام.`,
        };
      }
      return {
        found: true,
        barcode: cleaned,
        product,
        matchedUnitId: product.baseUnitId,
        matchedUnitSymbolAr: product.baseUnitSymbolAr,
        matchedConversionFactor: 1,
        matchedUnitPriceIqd: product.salePriceIqd,
      };
    }

    if (Number(match.is_active) !== 1) {
      return {
        found: false,
        barcode: cleaned,
        product: null,
        matchedUnitId: null,
        matchedUnitSymbolAr: null,
        matchedConversionFactor: 1,
        matchedUnitPriceIqd: 0,
        messageAr: 'هذا المنتج مؤرشف وغير متاح حالياً في نقطة البيع.',
      };
    }

    const rows = this.db.all<PosProductRow>(
      `${this.posProductSelectSql()} WHERE p.id = ? LIMIT 1;`,
      [match.product_id]
    );
    const product = this.mapPosProducts(rows)[0] ?? null;
    if (!product) {
      return {
        found: false,
        barcode: cleaned,
        product: null,
        matchedUnitId: null,
        matchedUnitSymbolAr: null,
        matchedConversionFactor: 1,
        matchedUnitPriceIqd: 0,
        messageAr: `الباركود "${cleaned}" غير مسجل في النظام.`,
      };
    }

    const targetUnitId = match.unit_id ? Number(match.unit_id) : product.baseUnitId;
    const unitOpt =
      product.unitOptions.find((u) => u.unitId === targetUnitId) ?? product.unitOptions[0];
    const factor =
      match.conversion_factor && Number(match.conversion_factor) > 0 && targetUnitId !== product.baseUnitId
        ? roundQty(Number(match.conversion_factor))
        : unitOpt?.factorToBase ?? 1;
    const matchedPrice =
      unitOpt && Math.abs(unitOpt.factorToBase - factor) < 1e-6
        ? unitOpt.salePriceIqd
        : Math.round(product.salePriceIqd * factor);

    return {
      found: true,
      barcode: match.barcode,
      product,
      matchedUnitId: unitOpt?.unitId ?? product.baseUnitId,
      matchedUnitSymbolAr: unitOpt?.unitSymbolAr ?? product.baseUnitSymbolAr,
      matchedConversionFactor: factor,
      matchedUnitPriceIqd: matchedPrice,
    };
  }

  public getPosBootstrap(actor: UserProfile): PosBootstrapResponse {
    const categories = this.db.all<{ id: number; name_ar: string; products_count: number }>(
      `SELECT c.id, c.name_ar,
              (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS products_count
       FROM categories c
       WHERE c.is_active = 1
       ORDER BY products_count DESC, c.name_ar ASC;`
    );

    const frequentProducts = this.listPosProducts({ frequentOnly: true, limit: 16 });
    const products = this.listPosProducts({ limit: 80 });
    const customers = this.customerRepo.list({ activeOnly: true });

    const counts = this.db.get<{ held_count: number; draft_count: number }>(
      `SELECT
         SUM(CASE WHEN status = 'draft' AND is_held = 1 THEN 1 ELSE 0 END) AS held_count,
         SUM(CASE WHEN status = 'draft' AND is_held = 0 THEN 1 ELSE 0 END) AS draft_count
       FROM sales_invoices;`
    );

    const canApplyDiscount =
      actor.roleCode === 'admin' ||
      actor.roleCode === 'manager' ||
      actor.permissions.includes('pos.discount');
    const canVoidSale =
      actor.roleCode === 'admin' ||
      actor.roleCode === 'manager' ||
      actor.permissions.includes('sales.void');

    return {
      nextInvoicePreview: this.peekNextInvoiceNumber(),
      defaultTaxRateBps: this.getDefaultTaxRateBps(),
      canApplyDiscount,
      canVoidSale,
      categories: categories.map((c) => ({
        id: Number(c.id),
        nameAr: c.name_ar,
        productsCount: Number(c.products_count ?? 0),
      })),
      frequentProducts,
      products,
      customers,
      heldCount: Number(counts?.held_count ?? 0),
      draftCount: Number(counts?.draft_count ?? 0),
    };
  }

  private resolveLineMetadata(line: SaleLineInput) {
    const product = this.productRepo.findById(line.productId);
    if (!product) {
      throw new AuthServiceError('أحد المنتجات المحددة غير موجود.', 404, 'PRODUCT_NOT_FOUND');
    }
    if (!product.isActive) {
      throw new AuthServiceError(
        `المنتج "${product.nameAr}" مؤرشف ولا يمكن بيعه.`,
        409,
        'PRODUCT_ARCHIVED'
      );
    }

    let unitId = product.baseUnitId;
    let unitSymbolAr = product.baseUnitSymbolAr;
    let factorToBase = 1;
    let allowsDecimal = product.baseUnitAllowsDecimal || product.isWeighted;

    if (line.unitId && line.unitId !== product.baseUnitId) {
      const conv = this.db.get<{
        unit_id: number;
        symbol_ar: string;
        allows_decimal: number;
        factor_to_base: number;
      }>(
        `SELECT c.unit_id, u.symbol_ar, u.allows_decimal, c.factor_to_base
         FROM product_unit_conversions c
         INNER JOIN units u ON u.id = c.unit_id
         WHERE c.product_id = ? AND c.unit_id = ?
         LIMIT 1;`,
        [product.id, line.unitId]
      );
      if (!conv) {
        throw new AuthServiceError(
          `وحدة القياس المختارة غير مرتبطة بالمنتج "${product.nameAr}".`,
          400,
          'UNIT_CONVERSION_NOT_FOUND'
        );
      }
      unitId = Number(conv.unit_id);
      unitSymbolAr = conv.symbol_ar;
      factorToBase = roundQty(Number(conv.factor_to_base));
      allowsDecimal = Number(conv.allows_decimal) === 1;
    }

    const quantity = roundQty(line.quantity);
    if (!allowsDecimal && Math.abs(quantity - Math.trunc(quantity)) > 1e-6) {
      throw new AuthServiceError(
        `المنتج "${product.nameAr}" بوحدة "${unitSymbolAr}" يقبل كميات صحيحة فقط.`,
        400,
        'DECIMAL_NOT_ALLOWED_FOR_UNIT'
      );
    }

    const baseQuantity = convertToBaseQuantity(quantity, factorToBase);
    return {
      product,
      unitId,
      unitSymbolAr,
      factorToBase,
      quantity,
      baseQuantity,
      barcodeSnapshot: line.barcodeSnapshot?.trim() || product.primaryBarcode || null,
    };
  }

  private assertDiscountAuthorization(
    input: { invoiceDiscountIqd?: number; items: Array<{ discountIqd?: number }> },
    actor: UserProfile
  ): void {
    const hasAnyDiscount =
      (input.invoiceDiscountIqd ?? 0) > 0 ||
      input.items.some((item) => (item.discountIqd ?? 0) > 0);
    if (!hasAnyDiscount) return;

    const authorized =
      actor.roleCode === 'admin' ||
      actor.roleCode === 'manager' ||
      actor.permissions.includes('pos.discount');
    if (!authorized) {
      throw new AuthServiceError(
        'ليس لديك صلاحية منح خصومات على فواتير المبيعات.',
        403,
        'DISCOUNT_NOT_AUTHORIZED'
      );
    }
  }

  private invoiceSelectSql(): string {
    return `
      SELECT inv.id, inv.invoice_number, inv.customer_id,
             c.name_ar AS customer_name_live, inv.customer_name_snapshot,
             inv.invoice_date, inv.status, inv.is_held, inv.hold_label,
             inv.payment_status, inv.subtotal_iqd, inv.line_discount_total_iqd,
             inv.discount_iqd, inv.tax_rate_bps, inv.tax_iqd, inv.total_iqd,
             inv.paid_iqd, inv.tendered_iqd, inv.change_iqd, inv.balance_due_iqd,
             inv.total_cost_iqd, inv.created_by,
             u.full_name AS cashier_name_live, inv.cashier_name_snapshot,
             inv.notes, inv.completed_at, inv.cancelled_at, inv.cancellation_reason_ar,
             inv.created_at,
             (SELECT COUNT(*) FROM sales_items si WHERE si.sales_invoice_id = inv.id) AS items_count,
             (SELECT GROUP_CONCAT(DISTINCT sp.payment_method)
              FROM sales_payments sp
              WHERE sp.sales_invoice_id = inv.id AND sp.status = 'posted') AS payment_methods_csv
      FROM sales_invoices inv
      LEFT JOIN customers c ON c.id = inv.customer_id
      LEFT JOIN users u ON u.id = inv.created_by
    `;
  }

  private mapInvoiceSummary(row: SaleInvoiceRow): SaleInvoiceSummary {
    const methods = (row.payment_methods_csv ?? '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean) as SalePaymentMethod[];
    const paymentMethodsSummaryAr =
      methods.length > 0
        ? methods.map((m) => SALE_PAYMENT_METHOD_LABELS_AR[m] ?? m).join(' + ')
        : row.status === 'draft'
          ? 'غير مسددة'
          : '—';

    const status = row.status;
    const isHeld = Number(row.is_held) === 1;
    const statusLabelAr =
      status === 'draft' && isHeld ? 'معلقة' : SALE_STATUS_LABELS_AR[status] ?? status;

    const totalIqd = Number(row.total_iqd);
    const totalCostIqd = Number(row.total_cost_iqd);

    return {
      id: Number(row.id),
      invoiceNumber: row.invoice_number,
      customerId: row.customer_id === null ? null : Number(row.customer_id),
      customerNameAr: row.customer_name_snapshot || row.customer_name_live || 'عميل نقدي',
      invoiceDate: row.invoice_date,
      status,
      statusLabelAr,
      isHeld,
      holdLabel: row.hold_label,
      paymentStatus: row.payment_status,
      paymentStatusLabelAr: SALE_PAYMENT_STATUS_LABELS_AR[row.payment_status] ?? row.payment_status,
      subtotalIqd: Number(row.subtotal_iqd),
      lineDiscountTotalIqd: Number(row.line_discount_total_iqd),
      discountIqd: Number(row.discount_iqd),
      taxRateBps: Number(row.tax_rate_bps),
      taxIqd: Number(row.tax_iqd),
      totalIqd,
      paidIqd: Number(row.paid_iqd),
      tenderedIqd: Number(row.tendered_iqd),
      changeIqd: Number(row.change_iqd),
      balanceDueIqd: Number(row.balance_due_iqd),
      totalCostIqd,
      grossProfitIqd: totalIqd - totalCostIqd,
      itemsCount: Number(row.items_count ?? 0),
      paymentMethodsSummaryAr,
      cashierId: row.created_by === null ? null : Number(row.created_by),
      cashierNameAr: row.cashier_name_snapshot || row.cashier_name_live || 'النظام',
      notes: row.notes,
      completedAt: row.completed_at,
      cancelledAt: row.cancelled_at,
      cancellationReasonAr: row.cancellation_reason_ar,
      createdAt: row.created_at,
    };
  }

  public listInvoices(filters?: ListSalesInvoicesFilters): SaleInvoiceSummary[] {
    const conditions: string[] = [];
    const params: SqlParam[] = [];

    if (filters?.status && filters.status !== 'all') {
      if (filters.status === 'held') {
        conditions.push(`inv.status = 'draft' AND inv.is_held = 1`);
      } else if (filters.status === 'draft') {
        conditions.push(`inv.status = 'draft' AND inv.is_held = 0`);
      } else {
        conditions.push('inv.status = ?');
        params.push(filters.status);
      }
    }

    if (filters?.paymentStatus && filters.paymentStatus !== 'all') {
      conditions.push('inv.payment_status = ?');
      params.push(filters.paymentStatus);
    }

    if (filters?.cashierId) {
      conditions.push('inv.created_by = ?');
      params.push(filters.cashierId);
    }

    if (filters?.customerId) {
      conditions.push('inv.customer_id = ?');
      params.push(filters.customerId);
    }

    if (filters?.fromDate) {
      conditions.push('substr(inv.invoice_date, 1, 10) >= ?');
      params.push(filters.fromDate.slice(0, 10));
    }

    if (filters?.toDate) {
      conditions.push('substr(inv.invoice_date, 1, 10) <= ?');
      params.push(filters.toDate.slice(0, 10));
    }

    if (filters?.search?.trim()) {
      const like = `%${filters.search.trim()}%`;
      conditions.push(`(
        inv.invoice_number LIKE ?
        OR COALESCE(inv.customer_name_snapshot, c.name_ar, '') LIKE ?
        OR COALESCE(inv.cashier_name_snapshot, u.full_name, '') LIKE ?
        OR COALESCE(inv.hold_label, '') LIKE ?
        OR COALESCE(inv.notes, '') LIKE ?
      )`);
      params.push(like, like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(200, Math.trunc(filters?.limit ?? 100)));

    const rows = this.db.all<SaleInvoiceRow>(
      `${this.invoiceSelectSql()} ${whereClause} ORDER BY inv.id DESC LIMIT ?;`,
      [...params, limit]
    );
    return rows.map((row) => this.mapInvoiceSummary(row));
  }

  public listHeldAndDraftInvoices(): SaleInvoiceSummary[] {
    const rows = this.db.all<SaleInvoiceRow>(
      `${this.invoiceSelectSql()} WHERE inv.status = 'draft' ORDER BY inv.is_held DESC, inv.updated_at DESC, inv.id DESC LIMIT 60;`
    );
    return rows.map((row) => this.mapInvoiceSummary(row));
  }

  public getInvoiceDetail(id: number, actor?: UserProfile): SaleInvoiceDetail | null {
    const head = this.db.get<SaleInvoiceRow>(
      `${this.invoiceSelectSql()} WHERE inv.id = ? LIMIT 1;`,
      [id]
    );
    if (!head) return null;

    const itemRows = this.db.all<SaleItemRow>(
      `SELECT si.id, si.product_id, p.name_ar AS product_name_live, si.product_name_snapshot,
              p.sku AS product_sku_live, si.product_sku_snapshot, si.barcode_snapshot,
              si.unit_id, COALESCE(u.symbol_ar, bu.symbol_ar) AS unit_symbol_live,
              si.unit_symbol_snapshot, si.conversion_factor, si.quantity,
              si.base_quantity, si.returned_base_qty, si.unit_price_iqd,
              si.unit_cost_iqd, si.total_cost_iqd, si.discount_iqd, si.tax_iqd,
              si.line_total_iqd, p.is_weighted, COALESCE(u.allows_decimal, bu.allows_decimal) AS allows_decimal,
              si.allocations_json
       FROM sales_items si
       INNER JOIN products p ON p.id = si.product_id
       INNER JOIN units bu ON bu.id = p.base_unit_id
       LEFT JOIN units u ON u.id = si.unit_id
       WHERE si.sales_invoice_id = ?
       ORDER BY si.id ASC;`,
      [id]
    );

    const items: SaleInvoiceItemRecord[] = itemRows.map((r) => {
      const baseQty = roundQty(Number(r.base_quantity) || Number(r.quantity) * Number(r.conversion_factor));
      const returnedBaseQty = roundQty(Number(r.returned_base_qty ?? 0));
      let allocations: SaleBatchAllocationRecord[] = [];
      if (r.allocations_json) {
        try {
          allocations = JSON.parse(r.allocations_json) as SaleBatchAllocationRecord[];
        } catch {
          allocations = [];
        }
      }

      return {
        id: Number(r.id),
        productId: Number(r.product_id),
        productNameAr: r.product_name_snapshot || r.product_name_live,
        productSku: r.product_sku_snapshot || r.product_sku_live,
        barcodeSnapshot: r.barcode_snapshot,
        unitId: r.unit_id === null ? null : Number(r.unit_id),
        unitSymbolAr: r.unit_symbol_snapshot || r.unit_symbol_live || 'قطعة',
        conversionFactor: roundQty(Number(r.conversion_factor || 1)),
        quantity: roundQty(Number(r.quantity)),
        baseQuantity: baseQty,
        returnedBaseQty,
        returnableBaseQty: calculateSaleReturnableBaseQty(baseQty, returnedBaseQty),
        unitPriceIqd: Number(r.unit_price_iqd),
        unitCostIqd: Number(r.unit_cost_iqd),
        totalCostIqd: Number(r.total_cost_iqd),
        discountIqd: Number(r.discount_iqd),
        taxIqd: Number(r.tax_iqd),
        lineTotalIqd: Number(r.line_total_iqd),
        isWeighted: Number(r.is_weighted) === 1,
        allowsDecimal: Number(r.allows_decimal) === 1 || Number(r.is_weighted) === 1,
        allocations,
      };
    });

    const paymentRows = this.db.all<SalePaymentRow>(
      `SELECT id, payment_method, amount_iqd, reference_number, status, notes, paid_at
       FROM sales_payments
       WHERE sales_invoice_id = ?
       ORDER BY id ASC;`,
      [id]
    );

    const payments: SalePaymentRecord[] = paymentRows.map((p) => ({
      id: Number(p.id),
      paymentMethod: p.payment_method,
      paymentMethodLabelAr: SALE_PAYMENT_METHOD_LABELS_AR[p.payment_method] ?? p.payment_method,
      amountIqd: Number(p.amount_iqd),
      referenceNumber: p.reference_number,
      status: p.status,
      notes: p.notes,
      paidAt: p.paid_at,
    }));

    const returns = this.listReturnsByInvoiceId(id);
    const hasReturns = returns.some((ret) => ret.status === 'completed');
    const summary = this.mapInvoiceSummary(head);

    const canReturn =
      summary.status === 'completed' && items.some((item) => item.returnableBaseQty > 1e-6);
    const hasVoidPermission =
      !actor ||
      actor.roleCode === 'admin' ||
      actor.roleCode === 'manager' ||
      actor.permissions.includes('sales.void');
    const canCancel = summary.status === 'completed' && !hasReturns && hasVoidPermission;

    return {
      ...summary,
      items,
      payments,
      returns,
      hasReturns,
      canReturn,
      canCancel,
    };
  }

  public saveDraftOrHold(input: SaveDraftSaleInput, actor: UserProfile): SaleInvoiceDetail {
    return this.db.transaction(() => {
      this.assertDiscountAuthorization(input, actor);

      const customer = input.customerId ? this.customerRepo.findById(input.customerId) : null;
      if (input.customerId && !customer) {
        throw new AuthServiceError('العميل المحدد غير موجود.', 404, 'CUSTOMER_NOT_FOUND');
      }

      const resolvedLines = input.items.map((line) => ({
        input: line,
        meta: this.resolveLineMetadata(line),
      }));

      const totals = calculateSalesInvoiceTotals({
        lines: resolvedLines.map((l) => ({
          quantity: l.meta.quantity,
          unitPriceIqd: l.input.unitPriceIqd,
          discountIqd: l.input.discountIqd,
        })),
        invoiceDiscountIqd: input.invoiceDiscountIqd,
        taxRateBps: input.taxRateBps,
      });

      const seq = input.isHeld
        ? this.sequenceRepo.next('sales_hold', 'HLD', 5)
        : this.sequenceRepo.next('sales_draft', 'DRF', 5);
      const now = new Date().toISOString();
      const invoiceDate = todayBaghdadIso();

      const invRes = this.db.run(
        `INSERT INTO sales_invoices (
          invoice_number, customer_id, invoice_date, status, is_held, hold_label,
          payment_status, subtotal_iqd, line_discount_total_iqd, discount_iqd,
          tax_rate_bps, tax_iqd, total_iqd, paid_iqd, tendered_iqd, change_iqd,
          balance_due_iqd, total_cost_iqd, cashier_name_snapshot, customer_name_snapshot,
          notes, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, 'draft', ?, ?, 'unpaid', ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?);`,
        [
          seq.formatted,
          customer?.id ?? null,
          invoiceDate,
          input.isHeld ? 1 : 0,
          input.holdLabel?.trim() || null,
          totals.subtotalIqd,
          totals.lineDiscountTotalIqd,
          totals.invoiceDiscountIqd,
          totals.taxRateBps,
          totals.taxIqd,
          totals.grandTotalIqd,
          totals.grandTotalIqd,
          actor.fullName,
          customer?.nameAr ?? 'عميل نقدي',
          input.notes?.trim() || null,
          actor.id,
          actor.id,
          now,
          now,
        ]
      );

      const invoiceId = Number(invRes.lastInsertRowid);
      resolvedLines.forEach((entry, idx) => {
        const calcLine = totals.lines[idx];
        this.db.run(
          `INSERT INTO sales_items (
            sales_invoice_id, product_id, batch_id, quantity, unit_price_iqd,
            unit_cost_iqd, total_cost_iqd, discount_iqd, tax_iqd, line_total_iqd,
            product_name_snapshot, product_sku_snapshot, barcode_snapshot,
            unit_id, unit_symbol_snapshot, conversion_factor, base_quantity,
            returned_base_qty, created_at, updated_at
          ) VALUES (?, ?, NULL, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?);`,
          [
            invoiceId,
            entry.meta.product.id,
            entry.meta.quantity,
            Math.trunc(entry.input.unitPriceIqd),
            entry.meta.product.weightedAvgCostIqd,
            calcLine.discountIqd,
            calcLine.taxIqd,
            calcLine.lineTotalIqd,
            entry.meta.product.nameAr,
            entry.meta.product.sku,
            entry.meta.barcodeSnapshot,
            entry.meta.unitId,
            entry.meta.unitSymbolAr,
            entry.meta.factorToBase,
            entry.meta.baseQuantity,
            now,
            now,
          ]
        );
      });

      return this.getInvoiceDetail(invoiceId, actor)!;
    });
  }

  public updateDraftOrHold(
    invoiceId: number,
    input: SaveDraftSaleInput,
    actor: UserProfile
  ): SaleInvoiceDetail {
    return this.db.transaction(() => {
      const existing = this.getInvoiceDetail(invoiceId, actor);
      if (!existing) {
        throw new AuthServiceError('الفاتورة غير موجودة.', 404, 'INVOICE_NOT_FOUND');
      }
      if (existing.status !== 'draft') {
        throw new AuthServiceError(
          'لا يمكن تعديل فاتورة مكتملة أو ملغاة.',
          409,
          'INVOICE_NOT_EDITABLE'
        );
      }

      this.assertDiscountAuthorization(input, actor);

      const customer = input.customerId ? this.customerRepo.findById(input.customerId) : null;
      if (input.customerId && !customer) {
        throw new AuthServiceError('العميل المحدد غير موجود.', 404, 'CUSTOMER_NOT_FOUND');
      }

      const resolvedLines = input.items.map((line) => ({
        input: line,
        meta: this.resolveLineMetadata(line),
      }));

      const totals = calculateSalesInvoiceTotals({
        lines: resolvedLines.map((l) => ({
          quantity: l.meta.quantity,
          unitPriceIqd: l.input.unitPriceIqd,
          discountIqd: l.input.discountIqd,
        })),
        invoiceDiscountIqd: input.invoiceDiscountIqd,
        taxRateBps: input.taxRateBps,
      });

      const now = new Date().toISOString();
      this.db.run(
        `UPDATE sales_invoices
         SET customer_id = ?, is_held = ?, hold_label = ?,
             subtotal_iqd = ?, line_discount_total_iqd = ?, discount_iqd = ?,
             tax_rate_bps = ?, tax_iqd = ?, total_iqd = ?, balance_due_iqd = ?,
             customer_name_snapshot = ?, notes = ?, updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [
          customer?.id ?? null,
          input.isHeld ? 1 : 0,
          input.holdLabel?.trim() || null,
          totals.subtotalIqd,
          totals.lineDiscountTotalIqd,
          totals.invoiceDiscountIqd,
          totals.taxRateBps,
          totals.taxIqd,
          totals.grandTotalIqd,
          totals.grandTotalIqd,
          customer?.nameAr ?? 'عميل نقدي',
          input.notes?.trim() || null,
          actor.id,
          now,
          invoiceId,
        ]
      );

      this.db.run('DELETE FROM sales_items WHERE sales_invoice_id = ?;', [invoiceId]);
      resolvedLines.forEach((entry, idx) => {
        const calcLine = totals.lines[idx];
        this.db.run(
          `INSERT INTO sales_items (
            sales_invoice_id, product_id, batch_id, quantity, unit_price_iqd,
            unit_cost_iqd, total_cost_iqd, discount_iqd, tax_iqd, line_total_iqd,
            product_name_snapshot, product_sku_snapshot, barcode_snapshot,
            unit_id, unit_symbol_snapshot, conversion_factor, base_quantity,
            returned_base_qty, created_at, updated_at
          ) VALUES (?, ?, NULL, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?);`,
          [
            invoiceId,
            entry.meta.product.id,
            entry.meta.quantity,
            Math.trunc(entry.input.unitPriceIqd),
            entry.meta.product.weightedAvgCostIqd,
            calcLine.discountIqd,
            calcLine.taxIqd,
            calcLine.lineTotalIqd,
            entry.meta.product.nameAr,
            entry.meta.product.sku,
            entry.meta.barcodeSnapshot,
            entry.meta.unitId,
            entry.meta.unitSymbolAr,
            entry.meta.factorToBase,
            entry.meta.baseQuantity,
            now,
            now,
          ]
        );
      });

      return this.getInvoiceDetail(invoiceId, actor)!;
    });
  }

  public deleteDraftOrHold(invoiceId: number): { deletedInvoiceNumber: string } {
    return this.db.transaction(() => {
      const existing = this.db.get<{ id: number; status: SaleInvoiceStatus; invoice_number: string }>(
        'SELECT id, status, invoice_number FROM sales_invoices WHERE id = ? LIMIT 1;',
        [invoiceId]
      );
      if (!existing) {
        throw new AuthServiceError('الفاتورة غير موجودة.', 404, 'INVOICE_NOT_FOUND');
      }
      if (existing.status !== 'draft') {
        throw new AuthServiceError(
          'لا يمكن حذف فاتورة مكتملة أو ملغاة. استخدم إجراء الإلغاء المحكوم بدلاً من الحذف.',
          409,
          'CANNOT_DELETE_COMPLETED_INVOICE'
        );
      }

      this.db.run('DELETE FROM sales_invoices WHERE id = ?;', [invoiceId]);
      return { deletedInvoiceNumber: existing.invoice_number };
    });
  }

  /**
   * Authoritative atomic checkout engine.
   * Executes inside ONE SQLite transaction:
   * 1. Idempotency check (prevents duplicate sales on double-click / print failure).
   * 2. Discount authorization & customer credit limit check.
   * 3. Payment settlement calculation (never marks paid when balance > 0).
   * 4. Sequential SAL-000001 numbering.
   * 5. FEFO stock deduction & exact actual COGS calculation per line.
   * 6. Immutable historical snapshots on sales_items & sales_invoices.
   * 7. Split payment recording & optional cash session movement.
   * 8. Customer receivable ledger update for credit sales.
   */
  public completeSale(
    input: CompleteSaleInput,
    actor: UserProfile
  ): { invoice: SaleInvoiceDetail; deduplicated: boolean } {
    return this.db.transaction(() => {
      // 1. Idempotency guard: if this checkout key was already finalized, return the exact existing invoice
      const cleanIdempotencyKey = input.idempotencyKey?.trim() || null;
      if (cleanIdempotencyKey) {
        const existingByKey = this.db.get<{ id: number }>(
          'SELECT id FROM sales_invoices WHERE idempotency_key = ? LIMIT 1;',
          [cleanIdempotencyKey]
        );
        if (existingByKey) {
          return {
            invoice: this.getInvoiceDetail(Number(existingByKey.id), actor)!,
            deduplicated: true,
          };
        }
      }

      // 2. Validate discount permission
      this.assertDiscountAuthorization(input, actor);

      // 3. Validate draft if finalizing a draft/held invoice
      if (input.draftInvoiceId) {
        const draftRow = this.db.get<{ id: number; status: SaleInvoiceStatus }>(
          'SELECT id, status FROM sales_invoices WHERE id = ? LIMIT 1;',
          [input.draftInvoiceId]
        );
        if (!draftRow) {
          throw new AuthServiceError('المسودة المحددة غير موجودة.', 404, 'DRAFT_NOT_FOUND');
        }
        if (draftRow.status !== 'draft') {
          throw new AuthServiceError(
            'هذه الفاتورة تم إتمامها أو إلغاؤها مسبقاً.',
            409,
            'DRAFT_ALREADY_FINALIZED'
          );
        }
      }

      // 4. Validate customer if selected
      const customer = input.customerId ? this.customerRepo.findById(input.customerId) : null;
      if (input.customerId && !customer) {
        throw new AuthServiceError('العميل المحدد غير موجود.', 404, 'CUSTOMER_NOT_FOUND');
      }

      // 5. Resolve all lines & compute invoice totals
      const resolvedLines = input.items.map((line) => ({
        input: line,
        meta: this.resolveLineMetadata(line),
      }));

      const totals = calculateSalesInvoiceTotals({
        lines: resolvedLines.map((l) => ({
          quantity: l.meta.quantity,
          unitPriceIqd: l.input.unitPriceIqd,
          discountIqd: l.input.discountIqd,
        })),
        invoiceDiscountIqd: input.invoiceDiscountIqd,
        taxRateBps: input.taxRateBps,
      });

      // 6. Validate split payments & settlement rules
      const settlement = calculatePaymentSettlement({
        grandTotalIqd: totals.grandTotalIqd,
        payments: input.payments.map((p) => ({
          paymentMethod: p.paymentMethod,
          amountIqd: p.amountIqd,
        })),
      });

      if (settlement.electronicTenderedIqd > totals.grandTotalIqd) {
        throw new AuthServiceError(
          'مبلغ البطاقة أو الدفع الإلكتروني لا يمكن أن يتجاوز إجمالي الفاتورة.',
          400,
          'ELECTRONIC_OVERPAYMENT_NOT_ALLOWED'
        );
      }

      if (settlement.balanceDueIqd > 0) {
        if (!customer) {
          throw new AuthServiceError(
            'المبلغ المستلم أقل من إجمالي الفاتورة. يرجى استكمال الدفع أو اختيار عميل مسجل لتسجيل المتبقي على حسابه.',
            400,
            'CUSTOMER_REQUIRED_FOR_CREDIT'
          );
        }
        if (
          customer.creditLimitIqd > 0 &&
          customer.currentBalanceIqd + settlement.balanceDueIqd > customer.creditLimitIqd
        ) {
          throw new AuthServiceError(
            `تجاوز العميل "${customer.nameAr}" الحد الائتماني المسموح (${customer.creditLimitIqd.toLocaleString('en-US')} د.ع). الرصيد الحالي: ${customer.currentBalanceIqd.toLocaleString('en-US')} د.ع، والمتبقي الجديد: ${settlement.balanceDueIqd.toLocaleString('en-US')} د.ع.`,
            409,
            'CUSTOMER_CREDIT_LIMIT_EXCEEDED'
          );
        }
      }

      // 7. Assign official sequential sales invoice number
      const seq = this.sequenceRepo.next('sales_invoice', 'SAL', 6);
      const invoiceNumber = seq.formatted;
      const now = new Date().toISOString();
      const invoiceDate = input.invoiceDate?.slice(0, 10) || todayBaghdadIso();
      const openCashSessionId = this.getOpenCashSessionId(actor.id);

      let invoiceId: number;
      if (input.draftInvoiceId) {
        invoiceId = input.draftInvoiceId;
        this.db.run(
          `UPDATE sales_invoices
           SET invoice_number = ?, customer_id = ?, cash_session_id = ?, invoice_date = ?,
               status = 'completed', is_held = 0, hold_label = NULL, payment_status = ?,
               subtotal_iqd = ?, line_discount_total_iqd = ?, discount_iqd = ?,
               tax_rate_bps = ?, tax_iqd = ?, total_iqd = ?, paid_iqd = ?,
               tendered_iqd = ?, change_iqd = ?, balance_due_iqd = ?,
               cashier_name_snapshot = ?, customer_name_snapshot = ?,
               idempotency_key = ?, notes = ?, completed_at = ?,
               updated_by = ?, updated_at = ?
           WHERE id = ?;`,
          [
            invoiceNumber,
            customer?.id ?? null,
            openCashSessionId,
            invoiceDate,
            settlement.paymentStatus,
            totals.subtotalIqd,
            totals.lineDiscountTotalIqd,
            totals.invoiceDiscountIqd,
            totals.taxRateBps,
            totals.taxIqd,
            totals.grandTotalIqd,
            settlement.appliedPaidIqd,
            settlement.tenderedIqd,
            settlement.changeIqd,
            settlement.balanceDueIqd,
            actor.fullName,
            customer?.nameAr ?? 'عميل نقدي',
            cleanIdempotencyKey,
            input.notes?.trim() || null,
            now,
            actor.id,
            now,
            invoiceId,
          ]
        );
        this.db.run('DELETE FROM sales_items WHERE sales_invoice_id = ?;', [invoiceId]);
      } else {
        const invRes = this.db.run(
          `INSERT INTO sales_invoices (
            invoice_number, customer_id, cash_session_id, invoice_date, status,
            is_held, hold_label, payment_status, subtotal_iqd, line_discount_total_iqd,
            discount_iqd, tax_rate_bps, tax_iqd, total_iqd, paid_iqd, tendered_iqd,
            change_iqd, balance_due_iqd, total_cost_iqd, cashier_name_snapshot,
            customer_name_snapshot, idempotency_key, notes, completed_at,
            created_by, updated_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'completed', 0, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            invoiceNumber,
            customer?.id ?? null,
            openCashSessionId,
            invoiceDate,
            settlement.paymentStatus,
            totals.subtotalIqd,
            totals.lineDiscountTotalIqd,
            totals.invoiceDiscountIqd,
            totals.taxRateBps,
            totals.taxIqd,
            totals.grandTotalIqd,
            settlement.appliedPaidIqd,
            settlement.tenderedIqd,
            settlement.changeIqd,
            settlement.balanceDueIqd,
            actor.fullName,
            customer?.nameAr ?? 'عميل نقدي',
            cleanIdempotencyKey,
            input.notes?.trim() || null,
            now,
            actor.id,
            actor.id,
            now,
            now,
          ]
        );
        invoiceId = Number(invRes.lastInsertRowid);
      }

      // 8. Deduct stock via FEFO and save immutable sales_items snapshots
      let totalCostIqd = 0;
      resolvedLines.forEach((entry, idx) => {
        const calcLine = totals.lines[idx];
        const fefoResult = this.inventoryRepo.applySaleOutflowFEFO(
          {
            productId: entry.meta.product.id,
            salesInvoiceId: invoiceId,
            invoiceNumber,
            unitId: entry.meta.unitId,
            conversionFactor: entry.meta.factorToBase,
            enteredQuantity: entry.meta.quantity,
            baseQuantity: entry.meta.baseQuantity,
            allowNegativeOverride: input.allowNegativeOverride,
          },
          actor
        );

        totalCostIqd += fefoResult.totalCostIqd;
        this.db.run(
          `INSERT INTO sales_items (
            sales_invoice_id, product_id, batch_id, quantity, unit_price_iqd,
            unit_cost_iqd, total_cost_iqd, discount_iqd, tax_iqd, line_total_iqd,
            product_name_snapshot, product_sku_snapshot, barcode_snapshot,
            unit_id, unit_symbol_snapshot, conversion_factor, base_quantity,
            returned_base_qty, allocations_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?);`,
          [
            invoiceId,
            entry.meta.product.id,
            fefoResult.primaryBatchId,
            entry.meta.quantity,
            Math.trunc(entry.input.unitPriceIqd),
            fefoResult.effectiveBaseUnitCostIqd,
            fefoResult.totalCostIqd,
            calcLine.discountIqd,
            calcLine.taxIqd,
            calcLine.lineTotalIqd,
            entry.meta.product.nameAr,
            entry.meta.product.sku,
            entry.meta.barcodeSnapshot,
            entry.meta.unitId,
            entry.meta.unitSymbolAr,
            entry.meta.factorToBase,
            entry.meta.baseQuantity,
            JSON.stringify(fefoResult.allocations),
            now,
            now,
          ]
        );
      });

      this.db.run('UPDATE sales_invoices SET total_cost_iqd = ? WHERE id = ?;', [
        totalCostIqd,
        invoiceId,
      ]);

      // 9. Record applied payment rows cleanly (net of cash change given back)
      let remainingCashToApply = Math.max(0, settlement.cashTenderedIqd - settlement.changeIqd);
      let recordedCreditIqd = 0;

      for (const p of input.payments) {
        const rawAmount = Math.max(0, Math.trunc(p.amountIqd));
        if (rawAmount === 0) continue;

        let appliedAmount = rawAmount;
        if (p.paymentMethod === 'cash') {
          appliedAmount = Math.min(rawAmount, remainingCashToApply);
          remainingCashToApply = Math.max(0, remainingCashToApply - appliedAmount);
          if (appliedAmount === 0) continue;
        } else if (p.paymentMethod === 'credit') {
          const remainingCreditNeeded = Math.max(0, settlement.balanceDueIqd - recordedCreditIqd);
          appliedAmount = Math.min(rawAmount, remainingCreditNeeded);
          recordedCreditIqd += appliedAmount;
          if (appliedAmount === 0) continue;
        }

        this.db.run(
          `INSERT INTO sales_payments (
            sales_invoice_id, cash_session_id, payment_method, amount_iqd,
            reference_number, status, notes, paid_at, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?);`,
          [
            invoiceId,
            openCashSessionId,
            p.paymentMethod,
            appliedAmount,
            p.referenceNumber?.trim() || null,
            p.notes?.trim() || null,
            now,
            actor.id,
            now,
            now,
          ]
        );
      }

      // If balance remains due beyond explicit credit line, record it as credit so payment breakdown reconciles 100%
      const implicitCredit = Math.max(0, settlement.balanceDueIqd - recordedCreditIqd);
      if (implicitCredit > 0) {
        this.db.run(
          `INSERT INTO sales_payments (
            sales_invoice_id, cash_session_id, payment_method, amount_iqd,
            reference_number, status, notes, paid_at, created_by, created_at, updated_at
          ) VALUES (?, ?, 'credit', ?, NULL, 'posted', 'رصيد متبقٍ مسجل على حساب العميل', ?, ?, ?, ?);`,
          [invoiceId, openCashSessionId, implicitCredit, now, actor.id, now, now]
        );
      }

      // 10. Record net cash received into open cash session if one is active
      const netCashApplied = Math.max(0, settlement.cashTenderedIqd - settlement.changeIqd);
      if (openCashSessionId && netCashApplied > 0) {
        this.db.run(
          `INSERT INTO cash_movements (
            cash_session_id, movement_type, amount_iqd, reference_type, reference_id,
            notes, created_by, created_at, updated_at
          ) VALUES (?, 'sale', ?, 'sales_invoice', ?, ?, ?, ?, ?);`,
          [
            openCashSessionId,
            netCashApplied,
            invoiceId,
            `تحصيل نقدي لفاتورة ${invoiceNumber}`,
            actor.id,
            now,
            now,
          ]
        );
        this.db.run(
          `UPDATE cash_sessions
           SET expected_closing_iqd = expected_closing_iqd + ?, updated_at = ?
           WHERE id = ?;`,
          [netCashApplied, now, openCashSessionId]
        );
      }

      // 11. Update customer account balance & ledger when invoice has credit / remaining balance
      if (settlement.balanceDueIqd > 0 && customer) {
        this.customerRepo.postLedgerEntry(
          {
            customerId: customer.id,
            entryDate: invoiceDate,
            entryType: 'credit_sale',
            referenceType: 'sales_invoice',
            referenceId: invoiceId,
            referenceNumber: invoiceNumber,
            debitIqd: settlement.balanceDueIqd,
            creditIqd: 0,
            notes: `فاتورة مبيعات آجلة رقم ${invoiceNumber}`,
          },
          actor
        );
      }

      return {
        invoice: this.getInvoiceDetail(invoiceId, actor)!,
        deduplicated: false,
      };
    });
  }

  /**
   * Controlled cancellation / reversal of a completed sales invoice.
   * Runs inside ONE SQLite transaction:
   * - Requires void authorization (admin/manager/sales.void).
   * - Blocks cancellation if any returns exist on the invoice.
   * - Restores stock & batches from saved FEFO allocations.
   * - Marks all payments reversed.
   * - Reverses customer receivable balance & open cash session movement.
   */
  public cancelInvoice(
    invoiceId: number,
    input: CancelSaleInput,
    actor: UserProfile
  ): SaleInvoiceDetail {
    return this.db.transaction(() => {
      const authorized =
        actor.roleCode === 'admin' ||
        actor.roleCode === 'manager' ||
        actor.permissions.includes('sales.void');
      if (!authorized) {
        throw new AuthServiceError(
          'إلغاء وعكس الفواتير المكتملة متاح حصراً لمدير النظام أو مدير المتجر.',
          403,
          'VOID_NOT_AUTHORIZED'
        );
      }

      const detail = this.getInvoiceDetail(invoiceId, actor);
      if (!detail) {
        throw new AuthServiceError('الفاتورة غير موجودة.', 404, 'INVOICE_NOT_FOUND');
      }
      if (detail.status !== 'completed') {
        throw new AuthServiceError(
          'يمكن إلغاء الفواتير المكتملة فقط.',
          409,
          'INVOICE_CANNOT_BE_CANCELLED'
        );
      }
      if (detail.hasReturns) {
        throw new AuthServiceError(
          'لا يمكن إلغاء فاتورة تحتوي على مرتجعات مسجلة مسبقاً.',
          409,
          'INVOICE_HAS_RETURNS'
        );
      }

      const now = new Date().toISOString();
      const todayIso = todayBaghdadIso();

      // 1. Reverse stock & exact FEFO batches
      for (const item of detail.items) {
        this.inventoryRepo.applySaleReversalInflow(
          {
            productId: item.productId,
            unitId: item.unitId,
            conversionFactor: item.conversionFactor,
            enteredQuantity: item.quantity,
            baseQuantity: item.baseQuantity,
            unitCostIqd: item.unitCostIqd,
            referenceType: 'sales_invoice_void',
            referenceId: detail.id,
            reasonAr: `إلغاء وعكس فاتورة ${detail.invoiceNumber}`,
            notes: input.reasonAr.trim(),
            allocations: item.allocations,
          },
          actor
        );
      }

      // 2. Mark all sales_payments reversed
      this.db.run(
        `UPDATE sales_payments
         SET status = 'reversed', updated_at = ?
         WHERE sales_invoice_id = ? AND status = 'posted';`,
        [now, detail.id]
      );

      // 3. Reverse cash session movement if invoice had cash collected in an open session
      const rawSession = this.db.get<{ cash_session_id: number | null }>(
        'SELECT cash_session_id FROM sales_invoices WHERE id = ? LIMIT 1;',
        [detail.id]
      );
      if (rawSession?.cash_session_id) {
        const cashPaid = detail.payments
          .filter((p) => p.paymentMethod === 'cash' && p.status === 'posted')
          .reduce((sum, p) => sum + p.amountIqd, 0);
        if (cashPaid > 0) {
          const openCheck = this.db.get<{ status: string }>(
            'SELECT status FROM cash_sessions WHERE id = ? LIMIT 1;',
            [rawSession.cash_session_id]
          );
          if (openCheck?.status === 'open') {
            this.db.run(
              `INSERT INTO cash_movements (
                cash_session_id, movement_type, amount_iqd, reference_type, reference_id,
                notes, created_by, created_at, updated_at
              ) VALUES (?, 'refund', ?, 'sales_invoice_void', ?, ?, ?, ?, ?);`,
              [
                rawSession.cash_session_id,
                cashPaid,
                detail.id,
                `عكس تحصيل نقدي لإلغاء فاتورة ${detail.invoiceNumber}`,
                actor.id,
                now,
                now,
              ]
            );
            this.db.run(
              `UPDATE cash_sessions
               SET expected_closing_iqd = expected_closing_iqd - ?, updated_at = ?
               WHERE id = ?;`,
              [cashPaid, now, rawSession.cash_session_id]
            );
          }
        }
      }

      // 4. Reverse customer credit balance if any
      if (detail.customerId && detail.balanceDueIqd > 0) {
        this.customerRepo.postLedgerEntry(
          {
            customerId: detail.customerId,
            entryDate: todayIso,
            entryType: 'sale_void_reversal',
            referenceType: 'sales_invoice_void',
            referenceId: detail.id,
            referenceNumber: detail.invoiceNumber,
            debitIqd: 0,
            creditIqd: detail.balanceDueIqd,
            notes: `عكس رصيد آجل لإلغاء فاتورة ${detail.invoiceNumber}: ${input.reasonAr.trim()}`,
          },
          actor
        );
      }

      // 5. Mark invoice as void (preserving full historical snapshot)
      this.db.run(
        `UPDATE sales_invoices
         SET status = 'void', cancelled_at = ?, cancelled_by = ?,
             cancellation_reason_ar = ?, updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [now, actor.id, input.reasonAr.trim(), actor.id, now, detail.id]
      );

      return this.getInvoiceDetail(detail.id, actor)!;
    });
  }

  // ============================================================================
  // Sales Returns
  // ============================================================================
  private returnSelectSql(): string {
    return `
      SELECT sr.id, sr.return_number, sr.sales_invoice_id, inv.invoice_number AS sales_invoice_number,
             sr.customer_id, c.name_ar AS customer_name_live, inv.customer_name_snapshot,
             sr.return_date, sr.refund_method, sr.status, sr.refund_total_iqd, sr.total_cost_iqd,
             sr.reason, sr.notes, u.full_name AS cashier_name_live, sr.created_at,
             (SELECT COUNT(*) FROM sales_return_items sri WHERE sri.sales_return_id = sr.id) AS items_count,
             (SELECT COUNT(*) FROM sales_return_items sri2 WHERE sri2.sales_return_id = sr.id AND sri2.item_condition = 'resalable') AS resalable_items_count,
             (SELECT COUNT(*) FROM sales_return_items sri3 WHERE sri3.sales_return_id = sr.id AND sri3.item_condition = 'damaged') AS damaged_items_count
      FROM sales_returns sr
      INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
      LEFT JOIN customers c ON c.id = sr.customer_id
      LEFT JOIN users u ON u.id = sr.created_by
    `;
  }

  private getReturnItems(returnId: number): SalesReturnItemRecord[] {
    const rows = this.db.all<SaleReturnItemRow>(
      `SELECT sri.id, sri.sales_item_id, sri.product_id, p.name_ar AS product_name_live,
              sri.product_name_snapshot, sri.barcode_snapshot, sri.unit_id,
              COALESCE(u.symbol_ar, bu.symbol_ar) AS unit_symbol_live, sri.unit_symbol_snapshot,
              sri.conversion_factor, sri.quantity, sri.base_quantity, sri.unit_price_iqd,
              sri.unit_cost_iqd, sri.total_cost_iqd, sri.line_total_iqd,
              sri.restock_flag, sri.item_condition
       FROM sales_return_items sri
       INNER JOIN products p ON p.id = sri.product_id
       INNER JOIN units bu ON bu.id = p.base_unit_id
       LEFT JOIN units u ON u.id = sri.unit_id
       WHERE sri.sales_return_id = ?
       ORDER BY sri.id ASC;`,
      [returnId]
    );

    return rows.map((r) => ({
      id: Number(r.id),
      salesItemId: r.sales_item_id === null ? null : Number(r.sales_item_id),
      productId: Number(r.product_id),
      productNameAr: r.product_name_snapshot || r.product_name_live,
      barcodeSnapshot: r.barcode_snapshot,
      unitId: r.unit_id === null ? null : Number(r.unit_id),
      unitSymbolAr: r.unit_symbol_snapshot || r.unit_symbol_live || 'قطعة',
      conversionFactor: roundQty(Number(r.conversion_factor || 1)),
      quantity: roundQty(Number(r.quantity)),
      baseQuantity: roundQty(Number(r.base_quantity || r.quantity)),
      unitPriceIqd: Number(r.unit_price_iqd),
      unitCostIqd: Number(r.unit_cost_iqd),
      totalCostIqd: Number(r.total_cost_iqd),
      lineTotalIqd: Number(r.line_total_iqd),
      restockFlag: Number(r.restock_flag) === 1,
      itemCondition: r.item_condition,
      itemConditionLabelAr: SALE_RETURN_CONDITION_LABELS_AR[r.item_condition] ?? r.item_condition,
    }));
  }

  private mapReturnRow(row: SaleReturnRow): SalesReturnRecord {
    return {
      id: Number(row.id),
      returnNumber: row.return_number,
      salesInvoiceId: Number(row.sales_invoice_id),
      salesInvoiceNumber: row.sales_invoice_number,
      customerId: row.customer_id === null ? null : Number(row.customer_id),
      customerNameAr: row.customer_name_live || row.customer_name_snapshot || 'عميل نقدي',
      returnDate: row.return_date,
      refundMethod: row.refund_method,
      refundMethodLabelAr: SALE_REFUND_METHOD_LABELS_AR[row.refund_method] ?? row.refund_method,
      status: row.status,
      refundTotalIqd: Number(row.refund_total_iqd),
      totalCostIqd: Number(row.total_cost_iqd),
      reason: row.reason,
      notes: row.notes,
      cashierNameAr: row.cashier_name_live ?? 'النظام',
      itemsCount: Number(row.items_count ?? 0),
      resalableItemsCount: Number(row.resalable_items_count ?? 0),
      damagedItemsCount: Number(row.damaged_items_count ?? 0),
      createdAt: row.created_at,
      items: this.getReturnItems(Number(row.id)),
    };
  }

  public listReturnsByInvoiceId(salesInvoiceId: number): SalesReturnRecord[] {
    const rows = this.db.all<SaleReturnRow>(
      `${this.returnSelectSql()} WHERE sr.sales_invoice_id = ? ORDER BY sr.id DESC;`,
      [salesInvoiceId]
    );
    return rows.map((row) => this.mapReturnRow(row));
  }

  public listReturns(filters?: ListSalesReturnsFilters): SalesReturnRecord[] {
    const conditions: string[] = [];
    const params: SqlParam[] = [];

    if (filters?.fromDate) {
      conditions.push('substr(sr.return_date, 1, 10) >= ?');
      params.push(filters.fromDate.slice(0, 10));
    }
    if (filters?.toDate) {
      conditions.push('substr(sr.return_date, 1, 10) <= ?');
      params.push(filters.toDate.slice(0, 10));
    }
    if (filters?.refundMethod && filters.refundMethod !== 'all') {
      conditions.push('sr.refund_method = ?');
      params.push(filters.refundMethod);
    }
    if (filters?.search?.trim()) {
      const like = `%${filters.search.trim()}%`;
      conditions.push(`(
        sr.return_number LIKE ?
        OR inv.invoice_number LIKE ?
        OR COALESCE(c.name_ar, inv.customer_name_snapshot, '') LIKE ?
        OR COALESCE(sr.reason, '') LIKE ?
      )`);
      params.push(like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(200, Math.trunc(filters?.limit ?? 100)));

    const rows = this.db.all<SaleReturnRow>(
      `${this.returnSelectSql()} ${whereClause} ORDER BY sr.id DESC LIMIT ?;`,
      [...params, limit]
    );
    return rows.map((row) => this.mapReturnRow(row));
  }

  public getReturnById(id: number): SalesReturnRecord | null {
    const row = this.db.get<SaleReturnRow>(
      `${this.returnSelectSql()} WHERE sr.id = ? LIMIT 1;`,
      [id]
    );
    return row ? this.mapReturnRow(row) : null;
  }

  public createSalesReturn(
    input: CreateSalesReturnInput,
    actor: UserProfile
  ): SalesReturnRecord {
    return this.db.transaction(() => {
      const invoice = this.getInvoiceDetail(input.salesInvoiceId, actor);
      if (!invoice) {
        throw new AuthServiceError('فاتورة المبيعات الأصلية غير موجودة.', 404, 'INVOICE_NOT_FOUND');
      }
      if (invoice.status !== 'completed') {
        throw new AuthServiceError(
          'يمكن إنشاء مرتجع مبيعات للفواتير المكتملة فقط.',
          409,
          'INVOICE_NOT_RETURNABLE'
        );
      }

      if (input.refundMethod === 'customer_credit' && !invoice.customerId) {
        throw new AuthServiceError(
          'لا يمكن إضافة المرتجع لرصيد العميل لأن الفاتورة الأصلية لعميل نقدي غير مسجل.',
          400,
          'CUSTOMER_REQUIRED_FOR_CREDIT_REFUND'
        );
      }

      // Guard against duplicate salesItemId entries in the same request
      const seenItemIds = new Set<number>();
      for (const reqItem of input.items) {
        if (seenItemIds.has(reqItem.salesItemId)) {
          throw new AuthServiceError(
            'تم تكرار نفس الصنف أكثر من مرة في طلب المرتجع.',
            400,
            'DUPLICATE_RETURN_ITEM'
          );
        }
        seenItemIds.add(reqItem.salesItemId);
      }

      const itemsById = new Map(invoice.items.map((it) => [it.id, it]));
      const validatedLines = input.items.map((reqItem) => {
        const orig = itemsById.get(reqItem.salesItemId);
        if (!orig) {
          throw new AuthServiceError(
            'أحد البنود المحددة غير موجود في فاتورة المبيعات الأصلية.',
            400,
            'SALES_ITEM_NOT_FOUND'
          );
        }

        const returnQty = roundQty(reqItem.quantity);
        if (!orig.allowsDecimal && Math.abs(returnQty - Math.trunc(returnQty)) > 1e-6) {
          throw new AuthServiceError(
            `الصنف "${orig.productNameAr}" بوحدة "${orig.unitSymbolAr}" يقبل كميات صحيحة فقط.`,
            400,
            'DECIMAL_NOT_ALLOWED_FOR_UNIT'
          );
        }

        const returnBaseQty = convertToBaseQuantity(returnQty, orig.conversionFactor);
        const maxReturnableBase = calculateSaleReturnableBaseQty(
          orig.baseQuantity,
          orig.returnedBaseQty
        );

        if (returnBaseQty > maxReturnableBase + 1e-6) {
          const maxReturnableEntered = roundQty(maxReturnableBase / orig.conversionFactor);
          throw new AuthServiceError(
            `الكمية المرتجعة للمنتج "${orig.productNameAr}" (${returnQty} ${orig.unitSymbolAr}) تتجاوز الكمية القابلة للإرجاع (${maxReturnableEntered} ${orig.unitSymbolAr}).`,
            409,
            'RETURN_QUANTITY_EXCEEDS_SOLD'
          );
        }

        const lineRefundIqd = calculateSaleReturnLineRefund({
          returnQty,
          originalQty: orig.quantity,
          originalLineNetTotalIqd: orig.lineTotalIqd,
        });
        const lineCostIqd =
          orig.baseQuantity > 0
            ? Math.round((orig.totalCostIqd * returnBaseQty) / orig.baseQuantity)
            : Math.round(returnBaseQty * orig.unitCostIqd);

        return {
          orig,
          returnQty,
          returnBaseQty,
          itemCondition: reqItem.itemCondition,
          restockFlag: reqItem.itemCondition === 'resalable',
          lineRefundIqd,
          lineCostIqd,
        };
      });

      const seq = this.sequenceRepo.next('sales_return', 'RET', 6);
      const returnNumber = seq.formatted;
      const now = new Date().toISOString();
      const returnDate = input.returnDate?.slice(0, 10) || todayBaghdadIso();
      const openCashSessionId = this.getOpenCashSessionId(actor.id);

      const refundTotalIqd = validatedLines.reduce((sum, l) => sum + l.lineRefundIqd, 0);
      const totalCostIqd = validatedLines.reduce((sum, l) => sum + l.lineCostIqd, 0);

      const retRes = this.db.run(
        `INSERT INTO sales_returns (
          return_number, sales_invoice_id, customer_id, cash_session_id,
          return_date, refund_method, status, refund_total_iqd, total_cost_iqd,
          reason, notes, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          returnNumber,
          invoice.id,
          invoice.customerId,
          openCashSessionId,
          returnDate,
          input.refundMethod,
          refundTotalIqd,
          totalCostIqd,
          input.reason.trim(),
          input.notes?.trim() || null,
          actor.id,
          actor.id,
          now,
          now,
        ]
      );
      const returnId = Number(retRes.lastInsertRowid);

      for (const line of validatedLines) {
        // 1. Inventory impact based on condition (resalable vs damaged)
        if (line.restockFlag) {
          this.inventoryRepo.applySaleReversalInflow(
            {
              productId: line.orig.productId,
              unitId: line.orig.unitId,
              conversionFactor: line.orig.conversionFactor,
              enteredQuantity: line.returnQty,
              baseQuantity: line.returnBaseQty,
              unitCostIqd: line.orig.unitCostIqd,
              referenceType: 'sales_return',
              referenceId: returnId,
              reasonAr: `مرتجع مبيعات (${returnNumber}) — قابل لإعادة البيع`,
              notes: input.reason.trim(),
              allocations: line.orig.allocations,
            },
            actor
          );
        } else {
          this.inventoryRepo.recordDamagedSalesReturn(
            {
              productId: line.orig.productId,
              salesReturnId: returnId,
              unitId: line.orig.unitId,
              conversionFactor: line.orig.conversionFactor,
              enteredQuantity: line.returnQty,
              baseQuantity: line.returnBaseQty,
              unitCostIqd: line.orig.unitCostIqd,
              reasonAr: `مرتجع مبيعات تالف (${returnNumber})`,
              notes: input.reason.trim(),
            },
            actor
          );
        }

        // 2. Insert sales_return_items preserving original price & cost snapshots
        this.db.run(
          `INSERT INTO sales_return_items (
            sales_return_id, sales_item_id, product_id, quantity, unit_price_iqd,
            line_total_iqd, restock_flag, unit_id, unit_symbol_snapshot,
            conversion_factor, base_quantity, unit_cost_iqd, total_cost_iqd,
            item_condition, product_name_snapshot, barcode_snapshot,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            returnId,
            line.orig.id,
            line.orig.productId,
            line.returnQty,
            line.orig.unitPriceIqd,
            line.lineRefundIqd,
            line.restockFlag ? 1 : 0,
            line.orig.unitId,
            line.orig.unitSymbolAr,
            line.orig.conversionFactor,
            line.returnBaseQty,
            line.orig.unitCostIqd,
            line.lineCostIqd,
            line.itemCondition,
            line.orig.productNameAr,
            line.orig.barcodeSnapshot,
            now,
            now,
          ]
        );

        // 3. Increment returned_base_qty on original sales_items row
        const nextReturnedBase = roundQty(line.orig.returnedBaseQty + line.returnBaseQty);
        this.db.run(
          'UPDATE sales_items SET returned_base_qty = ?, updated_at = ? WHERE id = ?;',
          [nextReturnedBase, now, line.orig.id]
        );
      }

      // 4. Financial reversal: customer credit OR open cash session cash refund
      if (input.refundMethod === 'customer_credit' && invoice.customerId && refundTotalIqd > 0) {
        this.customerRepo.postLedgerEntry(
          {
            customerId: invoice.customerId,
            entryDate: returnDate,
            entryType: 'return_credit',
            referenceType: 'sales_return',
            referenceId: returnId,
            referenceNumber: returnNumber,
            debitIqd: 0,
            creditIqd: refundTotalIqd,
            notes: `مرتجع مبيعات رقم ${returnNumber} للفاتورة ${invoice.invoiceNumber}`,
          },
          actor
        );
      } else if (input.refundMethod === 'cash' && openCashSessionId && refundTotalIqd > 0) {
        this.db.run(
          `INSERT INTO cash_movements (
            cash_session_id, movement_type, amount_iqd, reference_type, reference_id,
            notes, created_by, created_at, updated_at
          ) VALUES (?, 'refund', ?, 'sales_return', ?, ?, ?, ?, ?);`,
          [
            openCashSessionId,
            refundTotalIqd,
            returnId,
            `استرداد نقدي لمرتجع مبيعات ${returnNumber}`,
            actor.id,
            now,
            now,
          ]
        );
        this.db.run(
          `UPDATE cash_sessions
           SET expected_closing_iqd = expected_closing_iqd - ?, updated_at = ?
           WHERE id = ?;`,
          [refundTotalIqd, now, openCashSessionId]
        );
      }

      // 5. Check if every line on the original invoice has been fully returned
      const remainingRow = this.db.get<{ remaining_count: number }>(
        `SELECT COUNT(*) AS remaining_count
         FROM sales_items
         WHERE sales_invoice_id = ? AND (base_quantity - returned_base_qty) > 0.00001;`,
        [invoice.id]
      );
      if (Number(remainingRow?.remaining_count ?? 1) === 0) {
        this.db.run(
          `UPDATE sales_invoices SET status = 'returned', updated_by = ?, updated_at = ? WHERE id = ?;`,
          [actor.id, now, invoice.id]
        );
      }

      return this.getReturnById(returnId)!;
    });
  }

  // ============================================================================
  // Sales Analytics & Reporting Integration
  // ============================================================================
  public getSalesAnalyticsReport(options?: {
    fromDate?: string;
    toDate?: string;
    cashierId?: number;
    categoryId?: number;
  }): SalesAnalyticsReport {
    const toDate = options?.toDate?.slice(0, 10) || todayBaghdadIso();
    const fromDate = options?.fromDate?.slice(0, 10) || daysAgoBaghdadIso(29);

    const invConditions: string[] = [
      `inv.status IN ('completed', 'returned')`,
      'substr(inv.invoice_date, 1, 10) >= ?',
      'substr(inv.invoice_date, 1, 10) <= ?',
    ];
    const invParams: SqlParam[] = [fromDate, toDate];

    if (options?.cashierId) {
      invConditions.push('inv.created_by = ?');
      invParams.push(options.cashierId);
    }

    const invWhere = invConditions.join(' AND ');

    const voidRow = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM sales_invoices inv
       WHERE inv.status = 'void'
         AND substr(inv.invoice_date, 1, 10) >= ?
         AND substr(inv.invoice_date, 1, 10) <= ?
         ${options?.cashierId ? 'AND inv.created_by = ?' : ''};`,
      options?.cashierId ? [fromDate, toDate, options.cashierId] : [fromDate, toDate]
    );

    const invAgg = this.db.get<{
      invoices_count: number;
      gross_sales_iqd: number;
      line_discounts_iqd: number;
      invoice_discounts_iqd: number;
      total_tax_iqd: number;
      total_cogs_iqd: number;
    }>(
      `SELECT COUNT(*) AS invoices_count,
              COALESCE(SUM(inv.total_iqd), 0) AS gross_sales_iqd,
              COALESCE(SUM(inv.line_discount_total_iqd), 0) AS line_discounts_iqd,
              COALESCE(SUM(inv.discount_iqd), 0) AS invoice_discounts_iqd,
              COALESCE(SUM(inv.tax_iqd), 0) AS total_tax_iqd,
              COALESCE(SUM(inv.total_cost_iqd), 0) AS total_cogs_iqd
       FROM sales_invoices inv
       WHERE ${invWhere};`,
      invParams
    );

    const retConditions: string[] = [
      `sr.status = 'completed'`,
      'substr(sr.return_date, 1, 10) >= ?',
      'substr(sr.return_date, 1, 10) <= ?',
    ];
    const retParams: SqlParam[] = [fromDate, toDate];
    if (options?.cashierId) {
      retConditions.push('sr.created_by = ?');
      retParams.push(options.cashierId);
    }
    const retWhere = retConditions.join(' AND ');

    const retAgg = this.db.get<{
      returns_count: number;
      returns_total_iqd: number;
      returns_cost_iqd: number;
      resalable_value_iqd: number;
      damaged_value_iqd: number;
    }>(
      `SELECT COUNT(DISTINCT sr.id) AS returns_count,
              COALESCE(SUM(sri.line_total_iqd), 0) AS returns_total_iqd,
              COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.total_cost_iqd ELSE 0 END), 0) AS returns_cost_iqd,
              COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.line_total_iqd ELSE 0 END), 0) AS resalable_value_iqd,
              COALESCE(SUM(CASE WHEN sri.item_condition = 'damaged' THEN sri.line_total_iqd ELSE 0 END), 0) AS damaged_value_iqd
       FROM sales_returns sr
       LEFT JOIN sales_return_items sri ON sri.sales_return_id = sr.id
       WHERE ${retWhere};`,
      retParams
    );

    // By Date
    const dateSalesRows = this.db.all<{
      date: string;
      invoices_count: number;
      gross_sales_iqd: number;
      discounts_iqd: number;
      cogs_iqd: number;
    }>(
      `SELECT substr(inv.invoice_date, 1, 10) AS date,
              COUNT(*) AS invoices_count,
              COALESCE(SUM(inv.total_iqd), 0) AS gross_sales_iqd,
              COALESCE(SUM(inv.line_discount_total_iqd + inv.discount_iqd), 0) AS discounts_iqd,
              COALESCE(SUM(inv.total_cost_iqd), 0) AS cogs_iqd
       FROM sales_invoices inv
       WHERE ${invWhere}
       GROUP BY substr(inv.invoice_date, 1, 10)
       ORDER BY date ASC;`,
      invParams
    );

    const dateReturnRows = this.db.all<{
      date: string;
      returns_iqd: number;
      restocked_cogs_iqd: number;
    }>(
      `SELECT substr(sr.return_date, 1, 10) AS date,
              COALESCE(SUM(sri.line_total_iqd), 0) AS returns_iqd,
              COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.total_cost_iqd ELSE 0 END), 0) AS restocked_cogs_iqd
       FROM sales_returns sr
       LEFT JOIN sales_return_items sri ON sri.sales_return_id = sr.id
       WHERE ${retWhere}
       GROUP BY substr(sr.return_date, 1, 10);`,
      retParams
    );
    const returnsByDateMap = new Map(dateReturnRows.map((r) => [r.date, r]));
    const allDates = new Set<string>([
      ...dateSalesRows.map((r) => r.date),
      ...dateReturnRows.map((r) => r.date),
    ]);
    const salesByDateMap = new Map(dateSalesRows.map((r) => [r.date, r]));

    const byDate = Array.from(allDates)
      .sort()
      .map((date) => {
        const s = salesByDateMap.get(date);
        const r = returnsByDateMap.get(date);
        const gross = Number(s?.gross_sales_iqd ?? 0);
        const ret = Number(r?.returns_iqd ?? 0);
        const netSales = gross - ret;
        const cogs = Math.max(0, Number(s?.cogs_iqd ?? 0) - Number(r?.restocked_cogs_iqd ?? 0));
        return {
          date,
          invoicesCount: Number(s?.invoices_count ?? 0),
          grossSalesIqd: gross,
          discountsIqd: Number(s?.discounts_iqd ?? 0),
          returnsIqd: ret,
          netSalesIqd: netSales,
          cogsIqd: cogs,
          grossProfitIqd: netSales - cogs,
        };
      });

    // By Cashier
    const cashierRows = this.db.all<{
      cashier_id: number | null;
      cashier_name: string;
      invoices_count: number;
      gross_sales_iqd: number;
      discounts_iqd: number;
      cogs_iqd: number;
    }>(
      `SELECT inv.created_by AS cashier_id,
              COALESCE(inv.cashier_name_snapshot, u.full_name, 'النظام') AS cashier_name,
              COUNT(*) AS invoices_count,
              COALESCE(SUM(inv.total_iqd), 0) AS gross_sales_iqd,
              COALESCE(SUM(inv.line_discount_total_iqd + inv.discount_iqd), 0) AS discounts_iqd,
              COALESCE(SUM(inv.total_cost_iqd), 0) AS cogs_iqd
       FROM sales_invoices inv
       LEFT JOIN users u ON u.id = inv.created_by
       WHERE ${invWhere}
       GROUP BY inv.created_by, cashier_name
       ORDER BY gross_sales_iqd DESC;`,
      invParams
    );

    const cashierReturns = this.db.all<{
      cashier_id: number | null;
      returns_iqd: number;
      restocked_cogs_iqd: number;
    }>(
      `SELECT sr.created_by AS cashier_id,
              COALESCE(SUM(sri.line_total_iqd), 0) AS returns_iqd,
              COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.total_cost_iqd ELSE 0 END), 0) AS restocked_cogs_iqd
       FROM sales_returns sr
       LEFT JOIN sales_return_items sri ON sri.sales_return_id = sr.id
       WHERE ${retWhere}
       GROUP BY sr.created_by;`,
      retParams
    );
    const cashierRetMap = new Map(cashierReturns.map((r) => [r.cashier_id ?? -1, r]));

    const byCashier = cashierRows.map((c) => {
      const ret = cashierRetMap.get(c.cashier_id ?? -1);
      const gross = Number(c.gross_sales_iqd);
      const retAmt = Number(ret?.returns_iqd ?? 0);
      const netSales = gross - retAmt;
      const netCogs = Math.max(0, Number(c.cogs_iqd) - Number(ret?.restocked_cogs_iqd ?? 0));
      return {
        cashierId: c.cashier_id === null ? null : Number(c.cashier_id),
        cashierNameAr: c.cashier_name,
        invoicesCount: Number(c.invoices_count),
        grossSalesIqd: gross,
        discountsIqd: Number(c.discounts_iqd),
        returnsIqd: retAmt,
        netSalesIqd: netSales,
        grossProfitIqd: netSales - netCogs,
      };
    });

    // By Product (filterable by category)
    const prodConditions = [...invConditions];
    const prodParams = [...invParams];
    if (options?.categoryId) {
      prodConditions.push('p.category_id = ?');
      prodParams.push(options.categoryId);
    }

    const productRows = this.db.all<{
      product_id: number;
      product_sku: string;
      product_name_ar: string;
      category_name_ar: string;
      unit_symbol_ar: string;
      sold_base_qty: number;
      returned_base_qty: number;
      gross_revenue_iqd: number;
      discounts_iqd: number;
      cogs_iqd: number;
    }>(
      `SELECT si.product_id,
              p.sku AS product_sku,
              COALESCE(p.name_ar, si.product_name_snapshot) AS product_name_ar,
              COALESCE(cat.name_ar, 'غير مصنف') AS category_name_ar,
              bu.symbol_ar AS unit_symbol_ar,
              COALESCE(SUM(si.base_quantity), 0) AS sold_base_qty,
              COALESCE(SUM(si.returned_base_qty), 0) AS returned_base_qty,
              COALESCE(SUM(si.line_total_iqd), 0) AS gross_revenue_iqd,
              COALESCE(SUM(si.discount_iqd), 0) AS discounts_iqd,
              COALESCE(SUM(si.total_cost_iqd), 0) AS cogs_iqd
       FROM sales_items si
       INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
       INNER JOIN products p ON p.id = si.product_id
       INNER JOIN units bu ON bu.id = p.base_unit_id
       LEFT JOIN categories cat ON cat.id = p.category_id
       WHERE ${prodConditions.join(' AND ')}
       GROUP BY si.product_id, p.sku, product_name_ar, category_name_ar, bu.symbol_ar
       ORDER BY gross_revenue_iqd DESC
       LIMIT 50;`,
      prodParams
    );

    const byProduct = productRows.map((p) => {
      const soldBase = roundQty(Number(p.sold_base_qty));
      const retBase = roundQty(Number(p.returned_base_qty));
      const netBase = Math.max(0, roundQty(soldBase - retBase));
      const grossRev = Number(p.gross_revenue_iqd);
      const netRatio = soldBase > 0 ? netBase / soldBase : 1;
      const netRev = Math.round(grossRev * netRatio);
      const netCogs = Math.round(Number(p.cogs_iqd) * netRatio);
      return {
        productId: Number(p.product_id),
        productSku: p.product_sku,
        productNameAr: p.product_name_ar,
        categoryNameAr: p.category_name_ar,
        unitSymbolAr: p.unit_symbol_ar,
        soldBaseQty: soldBase,
        returnedBaseQty: retBase,
        netBaseQty: netBase,
        grossRevenueIqd: grossRev,
        discountsIqd: Number(p.discounts_iqd),
        netRevenueIqd: netRev,
        cogsIqd: netCogs,
        grossProfitIqd: netRev - netCogs,
      };
    });

    // By Category
    const categoryRows = this.db.all<{
      category_id: number | null;
      category_name_ar: string;
      items_sold_count: number;
      net_revenue_iqd: number;
      cogs_iqd: number;
    }>(
      `SELECT p.category_id,
              COALESCE(cat.name_ar, 'غير مصنف') AS category_name_ar,
              COUNT(si.id) AS items_sold_count,
              COALESCE(SUM(si.line_total_iqd), 0) AS net_revenue_iqd,
              COALESCE(SUM(si.total_cost_iqd), 0) AS cogs_iqd
       FROM sales_items si
       INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
       INNER JOIN products p ON p.id = si.product_id
       LEFT JOIN categories cat ON cat.id = p.category_id
       WHERE ${prodConditions.join(' AND ')}
       GROUP BY p.category_id, category_name_ar
       ORDER BY net_revenue_iqd DESC;`,
      prodParams
    );

    const byCategory = categoryRows.map((c) => {
      const rev = Number(c.net_revenue_iqd);
      const cogs = Number(c.cogs_iqd);
      return {
        categoryId: c.category_id === null ? null : Number(c.category_id),
        categoryNameAr: c.category_name_ar,
        itemsSoldCount: Number(c.items_sold_count),
        netRevenueIqd: rev,
        cogsIqd: cogs,
        grossProfitIqd: rev - cogs,
      };
    });

    // By Payment Method
    const paymentRows = this.db.all<{
      payment_method: SalePaymentMethod;
      tx_count: number;
      total_amount_iqd: number;
    }>(
      `SELECT sp.payment_method,
              COUNT(*) AS tx_count,
              COALESCE(SUM(sp.amount_iqd), 0) AS total_amount_iqd
       FROM sales_payments sp
       INNER JOIN sales_invoices inv ON inv.id = sp.sales_invoice_id
       WHERE sp.status = 'posted' AND ${invWhere}
       GROUP BY sp.payment_method
       ORDER BY total_amount_iqd DESC;`,
      invParams
    );

    const byPaymentMethod = paymentRows.map((p) => ({
      paymentMethod: p.payment_method,
      paymentMethodLabelAr: SALE_PAYMENT_METHOD_LABELS_AR[p.payment_method] ?? p.payment_method,
      transactionsCount: Number(p.tx_count),
      totalAmountIqd: Number(p.total_amount_iqd),
    }));

    const cashiers = this.db
      .all<{ id: number; full_name: string }>(
        'SELECT id, full_name FROM users WHERE is_active = 1 ORDER BY full_name ASC;'
      )
      .map((u) => ({ id: Number(u.id), fullName: u.full_name }));

    const completedCount = Number(invAgg?.invoices_count ?? 0);
    const grossSalesIqd = Number(invAgg?.gross_sales_iqd ?? 0);
    const lineDiscountsIqd = Number(invAgg?.line_discounts_iqd ?? 0);
    const invoiceDiscountsIqd = Number(invAgg?.invoice_discounts_iqd ?? 0);
    const totalTaxIqd = Number(invAgg?.total_tax_iqd ?? 0);
    const totalCogsIqd = Number(invAgg?.total_cogs_iqd ?? 0);
    const returnsCount = Number(retAgg?.returns_count ?? 0);
    const returnsTotalIqd = Number(retAgg?.returns_total_iqd ?? 0);
    const resalableReturnValueIqd = Number(retAgg?.resalable_value_iqd ?? 0);
    const damagedReturnValueIqd = Number(retAgg?.damaged_value_iqd ?? 0);
    const netSalesIqd = grossSalesIqd - returnsTotalIqd;
    const netCogsIqd = Math.max(0, totalCogsIqd - Number(retAgg?.returns_cost_iqd ?? 0));
    const grossProfitIqd = netSalesIqd - netCogsIqd;

    return {
      fromDate,
      toDate,
      summary: {
        completedInvoicesCount: completedCount,
        voidInvoicesCount: Number(voidRow?.cnt ?? 0),
        grossSalesIqd,
        lineDiscountsIqd,
        invoiceDiscountsIqd,
        totalDiscountsIqd: lineDiscountsIqd + invoiceDiscountsIqd,
        totalTaxIqd,
        returnsCount,
        returnsTotalIqd,
        resalableReturnValueIqd,
        damagedReturnValueIqd,
        netSalesIqd,
        totalCogsIqd,
        netCogsIqd,
        grossProfitIqd,
        averageBasketIqd: completedCount > 0 ? Math.round(grossSalesIqd / completedCount) : 0,
      },
      byDate,
      byCashier,
      byProduct,
      byCategory,
      byPaymentMethod,
      cashiers,
    };
  }
}
