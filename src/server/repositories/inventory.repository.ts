import {
  MOVEMENT_TYPE_LABELS_AR,
  type CategoryValuationItem,
  type InventoryAlertsResponse,
  type InventoryOverviewResponse,
  type ProductBatchRecord,
  type StockCountDetailRecord,
  type StockCountItemRecord,
  type StockCountRecord,
  type StockMovementRecord,
  type StockMovementType,
} from '../../shared/types/catalog';
import type { UserProfile } from '../../shared/types/domain';
import { DEFAULT_TIMEZONE } from '../../shared/utils/formatters';
import {
  allocateBatchesFEFO,
  calculateWeightedAverageCost,
  classifyExpiryStatus,
  convertToBaseQuantity,
  roundQty,
} from '../../shared/utils/inventoryMath';
import type {
  ApproveStockCountInput,
  CreateStockCountInput,
  StockMovementInput,
  UpdateStockCountItemsInput,
} from '../../shared/validation/catalog.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuthServiceError } from '../services/auth.service';
import { AuditRepository } from './audit.repository';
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

interface BatchRow {
  id: number;
  product_id: number;
  product_name_ar: string;
  product_sku: string;
  base_unit_symbol_ar: string;
  batch_number: string | null;
  purchase_date: string;
  expiry_date: string | null;
  unit_cost_iqd: number;
  initial_qty: number;
  remaining_qty: number;
  status: 'active' | 'depleted' | 'expired' | 'damaged';
  notes: string | null;
  created_at: string;
}

interface MovementRow {
  id: number;
  product_id: number;
  product_name_ar: string;
  product_sku: string;
  base_unit_symbol_ar: string;
  batch_id: number | null;
  batch_number: string | null;
  movement_type: StockMovementType;
  unit_id: number | null;
  unit_symbol_ar: string | null;
  conversion_factor: number;
  entered_quantity: number;
  quantity_delta: number;
  quantity_after: number;
  unit_cost_iqd: number;
  total_cost_iqd: number;
  admin_override: number;
  reason_ar: string | null;
  notes: string | null;
  actor_name: string | null;
  created_at: string;
}

interface StockCountRow {
  id: number;
  count_number: string;
  count_date: string;
  category_id: number | null;
  category_name_ar: string | null;
  status: 'draft' | 'completed' | 'cancelled';
  notes: string | null;
  created_by_name: string | null;
  approved_by_name: string | null;
  items_count: number;
  variance_items_count: number;
  total_variance_value_iqd: number;
  created_at: string;
  completed_at: string | null;
}

interface StockCountItemRow {
  id: number;
  product_id: number;
  product_sku: string;
  product_name_ar: string;
  base_unit_symbol_ar: string;
  is_weighted: number;
  system_qty: number;
  counted_qty: number;
  variance_qty: number;
  unit_cost_iqd: number;
  variance_value_iqd: number;
  notes: string | null;
}

const INFLOW_TYPES = new Set<StockMovementType>(['opening', 'purchase', 'inflow', 'adjustment_in', 'return']);
const OUTFLOW_TYPES = new Set<StockMovementType>(['sale', 'outflow', 'adjustment_out', 'damaged', 'expired']);

export class InventoryRepository {
  private readonly productRepo: ProductRepository;
  private readonly sequenceRepo: SequenceRepository;
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.productRepo = new ProductRepository(db);
    this.sequenceRepo = new SequenceRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  public getExpiryAlertDays(): number {
    const row = this.db.get<{ expiry_alert_days: number }>(
      'SELECT expiry_alert_days FROM store_settings WHERE id = 1 LIMIT 1;'
    );
    return Number(row?.expiry_alert_days ?? 30);
  }

  private mapBatchRow(row: BatchRow, refDateIso: string, warningDays: number): ProductBatchRecord {
    const remainingQty = roundQty(Number(row.remaining_qty));
    const unitCostIqd = Number(row.unit_cost_iqd);
    const expiryInfo = classifyExpiryStatus(row.expiry_date, refDateIso, warningDays);

    return {
      id: Number(row.id),
      productId: Number(row.product_id),
      productNameAr: row.product_name_ar,
      productSku: row.product_sku,
      baseUnitSymbolAr: row.base_unit_symbol_ar,
      batchNumber: row.batch_number || `BCH-${row.id}`,
      purchaseDate: row.purchase_date,
      expiryDate: row.expiry_date,
      unitCostIqd,
      initialQty: roundQty(Number(row.initial_qty)),
      remainingQty,
      remainingValueIqd: Math.round(Math.max(0, remainingQty) * unitCostIqd),
      status: row.status,
      expiryStatus: expiryInfo.status,
      daysRemaining: expiryInfo.daysRemaining,
      notes: row.notes,
      createdAt: row.created_at,
    };
  }

  private mapMovementRow(row: MovementRow): StockMovementRecord {
    return {
      id: Number(row.id),
      productId: Number(row.product_id),
      productNameAr: row.product_name_ar,
      productSku: row.product_sku,
      baseUnitSymbolAr: row.base_unit_symbol_ar,
      batchId: row.batch_id === null ? null : Number(row.batch_id),
      batchNumber: row.batch_number,
      movementType: row.movement_type,
      movementLabelAr: MOVEMENT_TYPE_LABELS_AR[row.movement_type] ?? row.movement_type,
      unitId: row.unit_id === null ? null : Number(row.unit_id),
      unitSymbolAr: row.unit_symbol_ar ?? row.base_unit_symbol_ar,
      conversionFactor: roundQty(Number(row.conversion_factor)),
      enteredQuantity: roundQty(Number(row.entered_quantity)),
      quantityDelta: roundQty(Number(row.quantity_delta)),
      quantityAfter: roundQty(Number(row.quantity_after)),
      unitCostIqd: Number(row.unit_cost_iqd),
      totalCostIqd: Number(row.total_cost_iqd),
      adminOverride: Number(row.admin_override) === 1,
      reasonAr: row.reason_ar,
      notes: row.notes,
      actorName: row.actor_name ?? 'النظام',
      createdAt: row.created_at,
    };
  }

  private resolveConversionFactor(productId: number, baseUnitId: number, unitId?: number | null): {
    effectiveUnitId: number;
    factorToBase: number;
  } {
    if (!unitId || unitId === baseUnitId) {
      return { effectiveUnitId: baseUnitId, factorToBase: 1 };
    }
    const conv = this.db.get<{ factor_to_base: number }>(
      `SELECT factor_to_base FROM product_unit_conversions
       WHERE product_id = ? AND unit_id = ? LIMIT 1;`,
      [productId, unitId]
    );
    if (!conv) {
      throw new AuthServiceError(
        'وحدة القياس المختارة غير مرتبطة بتحويل لهذا المنتج.',
        400,
        'UNIT_CONVERSION_NOT_CONFIGURED'
      );
    }
    return {
      effectiveUnitId: unitId,
      factorToBase: roundQty(Number(conv.factor_to_base)),
    };
  }

  /**
   * Transactional inflow specifically for confirming purchase invoice items.
   * Updates stock, weighted average cost, latest purchase cost (without touching historical sales),
   * creates a purchase-linked batch, and records a 'purchase' stock movement.
   */
  public applyPurchaseInflow(
    input: {
      productId: number;
      purchaseInvoiceId: number;
      purchaseItemId: number;
      unitId: number;
      conversionFactor: number;
      enteredQuantity: number;
      baseQuantity: number;
      effectiveBaseUnitCostIqd: number;
      purchaseDate: string;
      batchNumber?: string | null;
      expiryDate?: string | null;
      reasonAr?: string | null;
      notes?: string | null;
    },
    actor: UserProfile
  ): { batchId: number; movementId: number } {
    return this.db.transaction(() => {
      const product = this.productRepo.findById(input.productId);
      if (!product) {
        throw new AuthServiceError('المنتج غير موجود.', 404, 'PRODUCT_NOT_FOUND');
      }

      const baseQty = roundQty(input.baseQuantity);
      if (baseQty <= 0) {
        throw new AuthServiceError('الكمية المحسوبة يجب أن تكون أكبر من صفر.', 400, 'INVALID_QUANTITY');
      }

      const now = new Date().toISOString();
      const baseUnitCost = Math.max(0, Math.trunc(input.effectiveBaseUnitCostIqd));
      const nextQty = roundQty(product.currentStockQty + baseQty);
      const nextWeightedAvg = calculateWeightedAverageCost(
        product.currentStockQty,
        product.weightedAvgCostIqd,
        baseQty,
        baseUnitCost
      );

      const batchNum =
        input.batchNumber?.trim() || this.sequenceRepo.next('product_batch', 'BCH', 5).formatted;

      const batchInsert = this.db.run(
        `INSERT INTO product_batches (
          product_id, purchase_item_id, batch_number, purchase_date, expiry_date,
          unit_cost_iqd, initial_qty, remaining_qty, status, notes,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?);`,
        [
          product.id,
          input.purchaseItemId,
          batchNum,
          input.purchaseDate || todayBaghdadIso(),
          input.expiryDate || null,
          baseUnitCost,
          baseQty,
          baseQty,
          input.notes?.trim() || null,
          actor.id,
          now,
          now,
        ]
      );
      const batchId = Number(batchInsert.lastInsertRowid);

      // Update product stock, weighted average cost, and latest purchase cost
      // (historical sales_items.unit_cost_iqd and prior movements remain completely untouched)
      this.db.run(
        `UPDATE products
         SET current_stock_qty = ?,
             weighted_avg_cost_iqd = ?,
             cost_price_iqd = ?,
             updated_by = ?,
             updated_at = ?
         WHERE id = ?;`,
        [nextQty, nextWeightedAvg, baseUnitCost, actor.id, now, product.id]
      );

      const totalCost = Math.round(baseQty * baseUnitCost);
      const movInsert = this.db.run(
        `INSERT INTO stock_movements (
          product_id, batch_id, movement_type, unit_id, conversion_factor,
          entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
          total_cost_iqd, admin_override, reference_type, reference_id,
          reason_ar, notes, created_by, created_at, updated_at
        ) VALUES (?, ?, 'purchase', ?, ?, ?, ?, ?, ?, ?, 0, 'purchase_invoice', ?, ?, ?, ?, ?, ?);`,
        [
          product.id,
          batchId,
          input.unitId,
          roundQty(input.conversionFactor),
          roundQty(input.enteredQuantity),
          baseQty,
          nextQty,
          baseUnitCost,
          totalCost,
          input.purchaseInvoiceId,
          input.reasonAr?.trim() || 'تأكيد فاتورة مشتريات',
          input.notes?.trim() || null,
          actor.id,
          now,
          now,
        ]
      );

      return {
        batchId,
        movementId: Number(movInsert.lastInsertRowid),
      };
    });
  }

  /**
   * Authoritative FEFO stock outflow for confirming POS/Sales invoice lines.
   * Allocates across active batches by earliest expiry date first, records exact COGS
   * per allocated batch, prevents negative stock by default, and returns deterministic
   * batch allocations for future cancellation or return reversals.
   */
  public applySaleOutflowFEFO(
    input: {
      productId: number;
      salesInvoiceId: number;
      invoiceNumber: string;
      unitId: number;
      conversionFactor: number;
      enteredQuantity: number;
      baseQuantity: number;
      allowNegativeOverride?: boolean;
    },
    actor: UserProfile
  ): {
    totalCostIqd: number;
    effectiveBaseUnitCostIqd: number;
    primaryBatchId: number | null;
    allocations: Array<{
      batchId: number | null;
      batchNumber: string | null;
      baseQty: number;
      unitCostIqd: number;
    }>;
  } {
    return this.db.transaction(() => {
      const product = this.productRepo.findById(input.productId);
      if (!product) {
        throw new AuthServiceError('المنتج غير موجود.', 404, 'PRODUCT_NOT_FOUND');
      }

      const baseQty = roundQty(input.baseQuantity);
      if (baseQty <= 0) {
        throw new AuthServiceError('الكمية المباعة يجب أن تكون أكبر من صفر.', 400, 'INVALID_QUANTITY');
      }

      const factor = Math.max(0.000001, roundQty(input.conversionFactor));
      const fallbackCost = Math.max(0, Math.trunc(product.weightedAvgCostIqd));

      if (!product.trackInventory) {
        const totalCostIqd = Math.round(baseQty * fallbackCost);
        return {
          totalCostIqd,
          effectiveBaseUnitCostIqd: fallbackCost,
          primaryBatchId: null,
          allocations: [],
        };
      }

      const nextTotalQty = roundQty(product.currentStockQty - baseQty);
      let usedAdminOverride = false;

      if (nextTotalQty < 0) {
        if (!input.allowNegativeOverride) {
          throw new AuthServiceError(
            `الرصيد المتوفر للمنتج "${product.nameAr}" غير كافٍ (المتوفر: ${product.currentStockQty} ${product.baseUnitSymbolAr}، المطلوب: ${baseQty} ${product.baseUnitSymbolAr}).`,
            409,
            'INSUFFICIENT_STOCK'
          );
        }
        if (actor.roleCode !== 'admin') {
          throw new AuthServiceError(
            'التجاوز إلى رصيد سالب أثناء البيع متاح حصراً لمدير النظام.',
            403,
            'ADMIN_OVERRIDE_REQUIRED'
          );
        }
        usedAdminOverride = true;
      }

      const now = new Date().toISOString();
      const candidateRows = this.db.all<{
        id: number;
        batch_number: string | null;
        purchase_date: string;
        expiry_date: string | null;
        remaining_qty: number;
        unit_cost_iqd: number;
      }>(
        `SELECT id, batch_number, purchase_date, expiry_date, remaining_qty, unit_cost_iqd
         FROM product_batches
         WHERE product_id = ? AND remaining_qty > 0 AND status = 'active'
         ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END ASC,
                  expiry_date ASC, purchase_date ASC, id ASC;`,
        [product.id]
      );

      const fefo = allocateBatchesFEFO(
        candidateRows.map((b) => ({
          id: Number(b.id),
          batchNumber: b.batch_number,
          purchaseDate: b.purchase_date,
          expiryDate: b.expiry_date,
          remainingQty: roundQty(Number(b.remaining_qty)),
          unitCostIqd: Number(b.unit_cost_iqd),
        })),
        baseQty
      );

      let runningQty = product.currentStockQty;
      let totalCostIqd = 0;
      let primaryBatchId: number | null = null;
      const allocations: Array<{
        batchId: number | null;
        batchNumber: string | null;
        baseQty: number;
        unitCostIqd: number;
      }> = [];

      for (const alloc of fefo.allocations) {
        if (primaryBatchId === null) {
          primaryBatchId = alloc.batchId;
        }
        const nextStatus = alloc.remainingAfter <= 0 ? 'depleted' : 'active';
        this.db.run(
          'UPDATE product_batches SET remaining_qty = ?, status = ?, updated_at = ? WHERE id = ?;',
          [alloc.remainingAfter, nextStatus, now, alloc.batchId]
        );

        runningQty = roundQty(runningQty - alloc.allocatedQty);
        const unitCost = Math.max(0, Math.trunc(alloc.unitCostIqd));
        const partCost = Math.round(alloc.allocatedQty * unitCost);
        totalCostIqd += partCost;

        const enteredPart = roundQty(alloc.allocatedQty / factor);
        this.db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, movement_type, unit_id, conversion_factor,
            entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
            total_cost_iqd, admin_override, reference_type, reference_id,
            reason_ar, notes, created_by, created_at, updated_at
          ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, 'sales_invoice', ?, ?, ?, ?, ?, ?);`,
          [
            product.id,
            alloc.batchId,
            input.unitId,
            factor,
            enteredPart,
            -alloc.allocatedQty,
            runningQty,
            unitCost,
            partCost,
            usedAdminOverride ? 1 : 0,
            input.salesInvoiceId,
            `بيع عبر فاتورة ${input.invoiceNumber}`,
            null,
            actor.id,
            now,
            now,
          ]
        );

        allocations.push({
          batchId: alloc.batchId,
          batchNumber: alloc.batchNumber,
          baseQty: alloc.allocatedQty,
          unitCostIqd: unitCost,
        });
      }

      if (fefo.shortfallQty > 0) {
        runningQty = roundQty(runningQty - fefo.shortfallQty);
        const partCost = Math.round(fefo.shortfallQty * fallbackCost);
        totalCostIqd += partCost;
        const enteredPart = roundQty(fefo.shortfallQty / factor);

        this.db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, movement_type, unit_id, conversion_factor,
            entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
            total_cost_iqd, admin_override, reference_type, reference_id,
            reason_ar, notes, created_by, created_at, updated_at
          ) VALUES (?, NULL, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, 'sales_invoice', ?, ?, ?, ?, ?, ?);`,
          [
            product.id,
            input.unitId,
            factor,
            enteredPart,
            -fefo.shortfallQty,
            runningQty,
            fallbackCost,
            partCost,
            usedAdminOverride ? 1 : 0,
            input.salesInvoiceId,
            `بيع عبر فاتورة ${input.invoiceNumber}`,
            null,
            actor.id,
            now,
            now,
          ]
        );

        allocations.push({
          batchId: null,
          batchNumber: null,
          baseQty: fefo.shortfallQty,
          unitCostIqd: fallbackCost,
        });
      }

      this.db.run(
        'UPDATE products SET current_stock_qty = ?, updated_by = ?, updated_at = ? WHERE id = ?;',
        [nextTotalQty, actor.id, now, product.id]
      );

      if (usedAdminOverride) {
        this.auditRepo.record({
          userId: actor.id,
          actorName: actor.fullName,
          actionCode: 'pos.negative_stock_override',
          actionLabelAr: 'تجاوز مخزون سالب في نقطة البيع',
          entityType: 'products',
          entityId: String(product.id),
          summaryAr: `تم السماح بالبيع السالب للمنتج "${product.nameAr}" في الفاتورة ${input.invoiceNumber} ليصبح الرصيد ${nextTotalQty} ${product.baseUnitSymbolAr}`,
        });
      }

      const effectiveBaseUnitCostIqd = Math.max(0, Math.round(totalCostIqd / baseQty));
      return {
        totalCostIqd,
        effectiveBaseUnitCostIqd,
        primaryBatchId,
        allocations,
      };
    });
  }

  /**
   * Restores inventory for either a resalable sales return or a cancelled/reversed sales invoice.
   * Restores exact batch quantities when batch allocations exist, preserving historical unit cost.
   */
  public applySaleReversalInflow(
    input: {
      productId: number;
      unitId: number | null;
      conversionFactor: number;
      enteredQuantity: number;
      baseQuantity: number;
      unitCostIqd: number;
      referenceType: 'sales_return' | 'sales_invoice_void';
      referenceId: number;
      reasonAr: string;
      notes?: string | null;
      allocations?: Array<{
        batchId: number | null;
        batchNumber: string | null;
        baseQty: number;
        unitCostIqd: number;
      }>;
    },
    actor: UserProfile
  ): void {
    this.db.transaction(() => {
      const product = this.productRepo.findById(input.productId);
      if (!product || !product.trackInventory) {
        return;
      }

      const baseQty = roundQty(input.baseQuantity);
      if (baseQty <= 0) return;

      const factor = Math.max(0.000001, roundQty(input.conversionFactor));
      const effectiveUnitId = input.unitId ?? product.baseUnitId;
      const now = new Date().toISOString();
      let runningQty = product.currentStockQty;
      let remainingToRestore = baseQty;

      // Restore proportionally into original batches in reverse order if batch allocations are supplied
      const allocs = input.allocations ?? [];
      for (const alloc of allocs) {
        if (remainingToRestore <= 1e-6) break;
        if (!alloc.batchId) continue;

        const batchRow = this.db.get<{ id: number; remaining_qty: number; unit_cost_iqd: number }>(
          'SELECT id, remaining_qty, unit_cost_iqd FROM product_batches WHERE id = ? AND product_id = ? LIMIT 1;',
          [alloc.batchId, product.id]
        );
        if (!batchRow) continue;

        const restorePart = roundQty(Math.min(remainingToRestore, alloc.baseQty));
        if (restorePart <= 0) continue;

        const nextBatchQty = roundQty(Number(batchRow.remaining_qty) + restorePart);
        this.db.run(
          `UPDATE product_batches
           SET remaining_qty = ?, status = 'active', updated_at = ?
           WHERE id = ?;`,
          [nextBatchQty, now, batchRow.id]
        );

        runningQty = roundQty(runningQty + restorePart);
        remainingToRestore = roundQty(remainingToRestore - restorePart);
        const costPerBase = Math.max(0, Math.trunc(alloc.unitCostIqd || input.unitCostIqd));

        this.db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, movement_type, unit_id, conversion_factor,
            entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
            total_cost_iqd, admin_override, reference_type, reference_id,
            reason_ar, notes, created_by, created_at, updated_at
          ) VALUES (?, ?, 'return', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?);`,
          [
            product.id,
            batchRow.id,
            effectiveUnitId,
            factor,
            roundQty(restorePart / factor),
            restorePart,
            runningQty,
            costPerBase,
            Math.round(restorePart * costPerBase),
            input.referenceType,
            input.referenceId,
            input.reasonAr,
            input.notes?.trim() || null,
            actor.id,
            now,
            now,
          ]
        );
      }

      // Restore any remaining quantity not mapped to an existing batch
      if (remainingToRestore > 1e-6) {
        let batchId: number | null = null;
        if (product.trackExpiry) {
          const batchNum = this.sequenceRepo.next('product_batch', 'BCH', 5).formatted;
          const bRes = this.db.run(
            `INSERT INTO product_batches (
              product_id, batch_number, purchase_date, expiry_date,
              unit_cost_iqd, initial_qty, remaining_qty, status, notes,
              created_by, created_at, updated_at
            ) VALUES (?, ?, ?, NULL, ?, ?, ?, 'active', ?, ?, ?, ?);`,
            [
              product.id,
              batchNum,
              todayBaghdadIso(),
              Math.max(0, Math.trunc(input.unitCostIqd)),
              remainingToRestore,
              remainingToRestore,
              input.reasonAr,
              actor.id,
              now,
              now,
            ]
          );
          batchId = Number(bRes.lastInsertRowid);
        }

        runningQty = roundQty(runningQty + remainingToRestore);
        const unitCost = Math.max(0, Math.trunc(input.unitCostIqd));
        this.db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, movement_type, unit_id, conversion_factor,
            entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
            total_cost_iqd, admin_override, reference_type, reference_id,
            reason_ar, notes, created_by, created_at, updated_at
          ) VALUES (?, ?, 'return', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?);`,
          [
            product.id,
            batchId,
            effectiveUnitId,
            factor,
            roundQty(remainingToRestore / factor),
            remainingToRestore,
            runningQty,
            unitCost,
            Math.round(remainingToRestore * unitCost),
            input.referenceType,
            input.referenceId,
            input.reasonAr,
            input.notes?.trim() || null,
            actor.id,
            now,
            now,
          ]
        );
      }

      this.db.run(
        'UPDATE products SET current_stock_qty = ?, updated_by = ?, updated_at = ? WHERE id = ?;',
        [runningQty, actor.id, now, product.id]
      );
    });
  }

  /**
   * Records a damaged sales return in stock_movements for full traceability
   * WITHOUT increasing sellable product stock or batch remaining quantities.
   */
  public recordDamagedSalesReturn(
    input: {
      productId: number;
      salesReturnId: number;
      unitId: number | null;
      conversionFactor: number;
      enteredQuantity: number;
      baseQuantity: number;
      unitCostIqd: number;
      reasonAr: string;
      notes?: string | null;
    },
    actor: UserProfile
  ): void {
    this.db.transaction(() => {
      const product = this.productRepo.findById(input.productId);
      if (!product) return;

      const now = new Date().toISOString();
      const unitCost = Math.max(0, Math.trunc(input.unitCostIqd));
      const baseQty = roundQty(input.baseQuantity);

      this.db.run(
        `INSERT INTO stock_movements (
          product_id, batch_id, movement_type, unit_id, conversion_factor,
          entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
          total_cost_iqd, admin_override, reference_type, reference_id,
          reason_ar, notes, created_by, created_at, updated_at
        ) VALUES (?, NULL, 'damaged', ?, ?, ?, 0, ?, ?, ?, 0, 'sales_return_damaged', ?, ?, ?, ?, ?, ?);`,
        [
          product.id,
          input.unitId ?? product.baseUnitId,
          Math.max(0.000001, roundQty(input.conversionFactor)),
          roundQty(input.enteredQuantity),
          product.currentStockQty,
          unitCost,
          Math.round(baseQty * unitCost),
          input.salesReturnId,
          input.reasonAr,
          input.notes?.trim() || 'مرتجع مبيعات تالف — لم يُضف للمخزون القابل للبيع',
          actor.id,
          now,
          now,
        ]
      );
    });
  }

  /**
   * Authoritative transactional stock mutation engine.
   * - Never modifies stock silently: always inserts stock_movements rows.
   * - Prevents negative stock by default unless admin explicitly overrides (with audit log).
   * - Uses weighted average cost on inflows without altering historical sales costs.
   * - Allocates outflows using FEFO (First Expired, First Out) or explicit batch targeting.
   */
  public applyStockMutation(
    input: StockMovementInput,
    actor: UserProfile,
    options?: { referenceType?: string; referenceId?: number }
  ): StockMovementRecord[] {
    return this.db.transaction(() => {
      const product = this.productRepo.findById(input.productId);
      if (!product) {
        throw new AuthServiceError('المنتج غير موجود.', 404, 'PRODUCT_NOT_FOUND');
      }

      const { effectiveUnitId, factorToBase } = this.resolveConversionFactor(
        product.id,
        product.baseUnitId,
        input.unitId
      );

      const enteredQty = roundQty(input.quantity);
      const baseQty = convertToBaseQuantity(enteredQty, factorToBase);
      if (baseQty <= 0) {
        throw new AuthServiceError('الكمية المحسوبة يجب أن تكون أكبر من صفر.', 400, 'INVALID_QUANTITY');
      }

      const now = new Date().toISOString();
      const todayIso = todayBaghdadIso();
      const isInflow = INFLOW_TYPES.has(input.movementType);
      const isOutflow = OUTFLOW_TYPES.has(input.movementType);

      if (!isInflow && !isOutflow) {
        throw new AuthServiceError('نوع الحركة المخزنية غير مدعوم.', 400, 'INVALID_MOVEMENT_TYPE');
      }

      const createdMovementIds: number[] = [];

      if (isInflow) {
        const enteredUnitCost =
          input.unitCostIqd !== undefined ? Math.trunc(input.unitCostIqd) : Math.round(product.costPriceIqd * factorToBase);
        const baseUnitCost = Math.max(0, Math.round(enteredUnitCost / factorToBase));

        const nextQty = roundQty(product.currentStockQty + baseQty);
        const nextWeightedAvg = calculateWeightedAverageCost(
          product.currentStockQty,
          product.weightedAvgCostIqd,
          baseQty,
          baseUnitCost
        );

        let batchId: number | null = null;
        const shouldCreateBatch =
          product.trackExpiry ||
          Boolean(input.batchNumber?.trim()) ||
          Boolean(input.expiryDate) ||
          input.movementType === 'opening' ||
          input.movementType === 'inflow';

        if (shouldCreateBatch) {
          const batchNum =
            input.batchNumber?.trim() ||
            this.sequenceRepo.next('product_batch', 'BCH', 5).formatted;
          const purchaseDate = input.purchaseDate || todayIso;

          const batchInsert = this.db.run(
            `INSERT INTO product_batches (
              product_id, batch_number, purchase_date, expiry_date,
              unit_cost_iqd, initial_qty, remaining_qty, status, notes,
              created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?);`,
            [
              product.id,
              batchNum,
              purchaseDate,
              input.expiryDate || null,
              baseUnitCost,
              baseQty,
              baseQty,
              input.notes?.trim() || null,
              actor.id,
              now,
              now,
            ]
          );
          batchId = Number(batchInsert.lastInsertRowid);
        }

        // Update product balance & weighted average cost (never modifies historical sales costs!)
        const nextLatestCost =
          input.unitCostIqd !== undefined ? baseUnitCost : product.costPriceIqd;

        this.db.run(
          `UPDATE products
           SET current_stock_qty = ?,
               weighted_avg_cost_iqd = ?,
               cost_price_iqd = ?,
               updated_by = ?,
               updated_at = ?
           WHERE id = ?;`,
          [nextQty, nextWeightedAvg, nextLatestCost, actor.id, now, product.id]
        );

        const totalCostIqd = Math.round(baseQty * baseUnitCost);
        const movRes = this.db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, movement_type, unit_id, conversion_factor,
            entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
            total_cost_iqd, admin_override, reference_type, reference_id,
            reason_ar, notes, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?);`,
          [
            product.id,
            batchId,
            input.movementType,
            effectiveUnitId,
            factorToBase,
            enteredQty,
            baseQty,
            nextQty,
            baseUnitCost,
            totalCostIqd,
            options?.referenceType ?? 'manual',
            options?.referenceId ?? null,
            input.reasonAr?.trim() || MOVEMENT_TYPE_LABELS_AR[input.movementType],
            input.notes?.trim() || null,
            actor.id,
            now,
            now,
          ]
        );
        createdMovementIds.push(Number(movRes.lastInsertRowid));
      } else {
        // Outflow path with negative-stock guard + FEFO batch allocation
        const nextTotalQty = roundQty(product.currentStockQty - baseQty);
        let usedAdminOverride = false;

        if (nextTotalQty < 0) {
          if (!input.allowNegativeOverride) {
            throw new AuthServiceError(
              `الكمية المطلوبة (${baseQty} ${product.baseUnitSymbolAr}) تتجاوز الرصيد المتوفر (${product.currentStockQty} ${product.baseUnitSymbolAr}). لا يُسمح بالمخزون السالب افتراضياً.`,
              409,
              'NEGATIVE_STOCK_NOT_ALLOWED'
            );
          }
          if (actor.roleCode !== 'admin') {
            throw new AuthServiceError(
              'التجاوز إلى رصيد سالب متاح حصراً لمدير النظام.',
              403,
              'ADMIN_OVERRIDE_REQUIRED'
            );
          }
          usedAdminOverride = true;
        }

        let runningQty = product.currentStockQty;

        if (input.batchId) {
          // Explicit batch outflow (e.g., expired or damaged batch disposal)
          const targetBatch = this.db.get<{
            id: number;
            product_id: number;
            remaining_qty: number;
            unit_cost_iqd: number;
            batch_number: string | null;
          }>(
            `SELECT id, product_id, remaining_qty, unit_cost_iqd, batch_number
             FROM product_batches
             WHERE id = ? AND product_id = ? LIMIT 1;`,
            [input.batchId, product.id]
          );

          if (!targetBatch) {
            throw new AuthServiceError('الدفعة المحددة غير موجودة لهذا المنتج.', 404, 'BATCH_NOT_FOUND');
          }

          const batchRemaining = roundQty(Number(targetBatch.remaining_qty));
          if (baseQty > batchRemaining && !usedAdminOverride) {
            throw new AuthServiceError(
              `الكمية المطلوبة (${baseQty}) تتجاوز المتبقي في الدفعة (${batchRemaining}).`,
              409,
              'BATCH_INSUFFICIENT_QTY'
            );
          }

          const newBatchRemaining = roundQty(Math.max(0, batchRemaining - baseQty));
          const newBatchStatus =
            newBatchRemaining <= 0
              ? input.movementType === 'expired'
                ? 'expired'
                : input.movementType === 'damaged'
                  ? 'damaged'
                  : 'depleted'
              : 'active';

          this.db.run(
            `UPDATE product_batches
             SET remaining_qty = ?, status = ?, updated_at = ?
             WHERE id = ?;`,
            [newBatchRemaining, newBatchStatus, now, targetBatch.id]
          );

          runningQty = roundQty(runningQty - baseQty);
          const unitCost = Number(targetBatch.unit_cost_iqd) || product.weightedAvgCostIqd;
          const movRes = this.db.run(
            `INSERT INTO stock_movements (
              product_id, batch_id, movement_type, unit_id, conversion_factor,
              entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
              total_cost_iqd, admin_override, reference_type, reference_id,
              reason_ar, notes, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
            [
              product.id,
              targetBatch.id,
              input.movementType,
              effectiveUnitId,
              factorToBase,
              enteredQty,
              -baseQty,
              runningQty,
              unitCost,
              Math.round(baseQty * unitCost),
              usedAdminOverride ? 1 : 0,
              options?.referenceType ?? 'manual',
              options?.referenceId ?? null,
              input.reasonAr?.trim() || MOVEMENT_TYPE_LABELS_AR[input.movementType],
              input.notes?.trim() || null,
              actor.id,
              now,
              now,
            ]
          );
          createdMovementIds.push(Number(movRes.lastInsertRowid));
        } else {
          // Automatic FEFO allocation across active batches
          const candidateRows = this.db.all<{
            id: number;
            batch_number: string | null;
            purchase_date: string;
            expiry_date: string | null;
            remaining_qty: number;
            unit_cost_iqd: number;
          }>(
            `SELECT id, batch_number, purchase_date, expiry_date, remaining_qty, unit_cost_iqd
             FROM product_batches
             WHERE product_id = ? AND remaining_qty > 0 AND status = 'active'
             ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END ASC,
                      expiry_date ASC, purchase_date ASC, id ASC;`,
            [product.id]
          );

          const fefo = allocateBatchesFEFO(
            candidateRows.map((b) => ({
              id: Number(b.id),
              batchNumber: b.batch_number,
              purchaseDate: b.purchase_date,
              expiryDate: b.expiry_date,
              remainingQty: roundQty(Number(b.remaining_qty)),
              unitCostIqd: Number(b.unit_cost_iqd),
            })),
            baseQty
          );

          for (const alloc of fefo.allocations) {
            const nextStatus =
              alloc.remainingAfter <= 0
                ? input.movementType === 'expired'
                  ? 'expired'
                  : input.movementType === 'damaged'
                    ? 'damaged'
                    : 'depleted'
                : 'active';

            this.db.run(
              'UPDATE product_batches SET remaining_qty = ?, status = ?, updated_at = ? WHERE id = ?;',
              [alloc.remainingAfter, nextStatus, now, alloc.batchId]
            );

            runningQty = roundQty(runningQty - alloc.allocatedQty);
            const enteredPart = roundQty(alloc.allocatedQty / factorToBase);
            const movRes = this.db.run(
              `INSERT INTO stock_movements (
                product_id, batch_id, movement_type, unit_id, conversion_factor,
                entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
                total_cost_iqd, admin_override, reference_type, reference_id,
                reason_ar, notes, created_by, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
              [
                product.id,
                alloc.batchId,
                input.movementType,
                effectiveUnitId,
                factorToBase,
                enteredPart,
                -alloc.allocatedQty,
                runningQty,
                alloc.unitCostIqd,
                Math.round(alloc.allocatedQty * alloc.unitCostIqd),
                usedAdminOverride ? 1 : 0,
                options?.referenceType ?? 'manual',
                options?.referenceId ?? null,
                input.reasonAr?.trim() || MOVEMENT_TYPE_LABELS_AR[input.movementType],
                input.notes?.trim() || null,
                actor.id,
                now,
                now,
              ]
            );
            createdMovementIds.push(Number(movRes.lastInsertRowid));
          }

          // Remaining unbatched outflow (for products without batches or admin negative override)
          if (fefo.shortfallQty > 0) {
            runningQty = roundQty(runningQty - fefo.shortfallQty);
            const enteredPart = roundQty(fefo.shortfallQty / factorToBase);
            const unitCost = product.weightedAvgCostIqd;
            const movRes = this.db.run(
              `INSERT INTO stock_movements (
                product_id, batch_id, movement_type, unit_id, conversion_factor,
                entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
                total_cost_iqd, admin_override, reference_type, reference_id,
                reason_ar, notes, created_by, created_at, updated_at
              ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
              [
                product.id,
                input.movementType,
                effectiveUnitId,
                factorToBase,
                enteredPart,
                -fefo.shortfallQty,
                runningQty,
                unitCost,
                Math.round(fefo.shortfallQty * unitCost),
                usedAdminOverride ? 1 : 0,
                options?.referenceType ?? 'manual',
                options?.referenceId ?? null,
                input.reasonAr?.trim() || MOVEMENT_TYPE_LABELS_AR[input.movementType],
                input.notes?.trim() || null,
                actor.id,
                now,
                now,
              ]
            );
            createdMovementIds.push(Number(movRes.lastInsertRowid));
          }
        }

        this.db.run(
          'UPDATE products SET current_stock_qty = ?, updated_by = ?, updated_at = ? WHERE id = ?;',
          [nextTotalQty, actor.id, now, product.id]
        );

        if (usedAdminOverride) {
          this.auditRepo.record({
            userId: actor.id,
            actorName: actor.fullName,
            actionCode: 'inventory.negative_stock_override',
            actionLabelAr: 'تجاوز مخزون سالب',
            entityType: 'products',
            entityId: String(product.id),
            summaryAr: `سمح مدير النظام بتجاوز الرصيد السالب للمنتج "${product.nameAr}" ليصبح الرصيد ${nextTotalQty} ${product.baseUnitSymbolAr}`,
          });
        }
      }

      const placeholders = createdMovementIds.map(() => '?').join(', ');
      const rows = this.db.all<MovementRow>(
        `${this.movementSelectSql()} WHERE m.id IN (${placeholders}) ORDER BY m.id ASC;`,
        createdMovementIds
      );
      return rows.map((r) => this.mapMovementRow(r));
    });
  }

  private batchSelectSql(): string {
    return `
      SELECT b.id, b.product_id, p.name_ar AS product_name_ar, p.sku AS product_sku,
             u.symbol_ar AS base_unit_symbol_ar, b.batch_number, b.purchase_date,
             b.expiry_date, b.unit_cost_iqd, b.initial_qty, b.remaining_qty,
             b.status, b.notes, b.created_at
      FROM product_batches b
      INNER JOIN products p ON p.id = b.product_id
      INNER JOIN units u ON u.id = p.base_unit_id
    `;
  }

  private movementSelectSql(): string {
    return `
      SELECT m.id, m.product_id, p.name_ar AS product_name_ar, p.sku AS product_sku,
             bu.symbol_ar AS base_unit_symbol_ar, m.batch_id, b.batch_number,
             m.movement_type, m.unit_id, mu.symbol_ar AS unit_symbol_ar,
             m.conversion_factor, m.entered_quantity, m.quantity_delta,
             m.quantity_after, m.unit_cost_iqd, m.total_cost_iqd,
             m.admin_override, m.reason_ar, m.notes,
             usr.full_name AS actor_name, m.created_at
      FROM stock_movements m
      INNER JOIN products p ON p.id = m.product_id
      INNER JOIN units bu ON bu.id = p.base_unit_id
      LEFT JOIN units mu ON mu.id = m.unit_id
      LEFT JOIN product_batches b ON b.id = m.batch_id
      LEFT JOIN users usr ON usr.id = m.created_by
    `;
  }

  public listBatches(options?: {
    productId?: number;
    filter?: 'all' | 'active' | 'expiring_soon' | 'expired' | 'depleted';
    search?: string;
  }): ProductBatchRecord[] {
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (options?.productId) {
      conditions.push('b.product_id = ?');
      params.push(options.productId);
    }

    if (options?.search?.trim()) {
      const like = `%${options.search.trim()}%`;
      conditions.push('(p.name_ar LIKE ? OR p.sku LIKE ? OR COALESCE(b.batch_number, \'\') LIKE ?)');
      params.push(like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db.all<BatchRow>(
      `${this.batchSelectSql()} ${whereClause}
       ORDER BY CASE WHEN b.remaining_qty > 0 THEN 0 ELSE 1 END ASC,
                CASE WHEN b.expiry_date IS NULL THEN 1 ELSE 0 END ASC,
                b.expiry_date ASC, b.id DESC;`,
      params
    );

    const refDate = todayBaghdadIso();
    const warningDays = this.getExpiryAlertDays();
    const mapped = rows.map((row) => this.mapBatchRow(row, refDate, warningDays));

    const filter = options?.filter ?? 'all';
    if (filter === 'active') {
      return mapped.filter((b) => b.remainingQty > 0 && b.status === 'active');
    }
    if (filter === 'expired') {
      return mapped.filter((b) => b.remainingQty > 0 && b.expiryStatus === 'expired');
    }
    if (filter === 'expiring_soon') {
      return mapped.filter((b) => b.remainingQty > 0 && b.expiryStatus === 'expiring_soon');
    }
    if (filter === 'depleted') {
      return mapped.filter((b) => b.remainingQty <= 0 || b.status !== 'active');
    }
    return mapped;
  }

  public listMovements(options?: {
    productId?: number;
    movementType?: StockMovementType | 'all';
    search?: string;
    limit?: number;
  }): StockMovementRecord[] {
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (options?.productId) {
      conditions.push('m.product_id = ?');
      params.push(options.productId);
    }

    if (options?.movementType && options.movementType !== 'all') {
      conditions.push('m.movement_type = ?');
      params.push(options.movementType);
    }

    if (options?.search?.trim()) {
      const like = `%${options.search.trim()}%`;
      conditions.push(
        '(p.name_ar LIKE ? OR p.sku LIKE ? OR COALESCE(b.batch_number, \'\') LIKE ? OR COALESCE(m.reason_ar, \'\') LIKE ? OR COALESCE(m.notes, \'\') LIKE ?)'
      );
      params.push(like, like, like, like, like);
    }

    const limit = Math.max(1, Math.min(200, Math.trunc(options?.limit ?? 100)));
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db.all<MovementRow>(
      `${this.movementSelectSql()} ${whereClause} ORDER BY m.id DESC LIMIT ?;`,
      [...params, limit]
    );

    return rows.map((r) => this.mapMovementRow(r));
  }

  public getAlerts(): InventoryAlertsResponse {
    const expiryAlertDays = this.getExpiryAlertDays();
    const allActiveBatches = this.listBatches({ filter: 'active' });
    const expiredBatches = allActiveBatches.filter((b) => b.expiryStatus === 'expired');
    const expiringSoonBatches = allActiveBatches.filter((b) => b.expiryStatus === 'expiring_soon');

    const activeProducts = this.productRepo.list({ status: 'active' });
    const lowStockProducts = activeProducts.filter(
      (p) => p.trackInventory && (p.stockStatus === 'low' || p.stockStatus === 'out')
    );
    const overstockProducts = activeProducts.filter(
      (p) => p.trackInventory && p.stockStatus === 'overstock'
    );

    return {
      expiryAlertDays,
      expiredBatches,
      expiringSoonBatches,
      lowStockProducts,
      overstockProducts,
    };
  }

  public getOverview(): InventoryOverviewResponse {
    const activeProducts = this.productRepo.list({ status: 'active' });
    const alerts = this.getAlerts();

    let trackedProductsCount = 0;
    let totalStockUnits = 0;
    let totalCostValuationIqd = 0;
    let totalRetailValuationIqd = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let overstockCount = 0;

    const categoryMap = new Map<string, CategoryValuationItem>();

    for (const p of activeProducts) {
      if (p.trackInventory) {
        trackedProductsCount += 1;
        const positiveQty = Math.max(0, p.currentStockQty);
        totalStockUnits = roundQty(totalStockUnits + positiveQty);
        const costVal = Math.round(positiveQty * p.weightedAvgCostIqd);
        const retailVal = Math.round(positiveQty * p.salePriceIqd);
        totalCostValuationIqd += costVal;
        totalRetailValuationIqd += retailVal;

        if (p.stockStatus === 'out') outOfStockCount += 1;
        else if (p.stockStatus === 'low') lowStockCount += 1;
        else if (p.stockStatus === 'overstock') overstockCount += 1;

        const key = p.categoryId ? String(p.categoryId) : 'uncategorized';
        const existing = categoryMap.get(key) ?? {
          categoryId: p.categoryId,
          categoryNameAr: p.categoryNameAr ?? 'غير مصنف',
          productsCount: 0,
          totalUnits: 0,
          costValuationIqd: 0,
          retailValuationIqd: 0,
        };
        existing.productsCount += 1;
        existing.totalUnits = roundQty(existing.totalUnits + positiveQty);
        existing.costValuationIqd += costVal;
        existing.retailValuationIqd += retailVal;
        categoryMap.set(key, existing);
      }
    }

    const valuationByCategory = Array.from(categoryMap.values()).sort(
      (a, b) => b.costValuationIqd - a.costValuationIqd
    );

    return {
      totalActiveProducts: activeProducts.length,
      trackedProductsCount,
      totalStockUnits,
      totalCostValuationIqd,
      totalRetailValuationIqd,
      estimatedProfitPotentialIqd: Math.max(0, totalRetailValuationIqd - totalCostValuationIqd),
      lowStockCount,
      outOfStockCount,
      overstockCount,
      expiredBatchesCount: alerts.expiredBatches.length,
      expiringSoonBatchesCount: alerts.expiringSoonBatches.length,
      expiryAlertDays: alerts.expiryAlertDays,
      valuationByCategory,
      lowStockProducts: alerts.lowStockProducts.slice(0, 10),
    };
  }

  // ============================================================================
  // Inventory Counting (stock_counts + stock_count_items)
  // ============================================================================
  private mapStockCountRow(row: StockCountRow): StockCountRecord {
    return {
      id: Number(row.id),
      countNumber: row.count_number,
      countDate: row.count_date,
      categoryId: row.category_id === null ? null : Number(row.category_id),
      categoryNameAr: row.category_name_ar,
      status: row.status,
      notes: row.notes,
      createdByName: row.created_by_name ?? 'النظام',
      approvedByName: row.approved_by_name,
      itemsCount: Number(row.items_count ?? 0),
      varianceItemsCount: Number(row.variance_items_count ?? 0),
      totalVarianceValueIqd: Number(row.total_variance_value_iqd ?? 0),
      createdAt: row.created_at,
      completedAt: row.completed_at,
    };
  }

  private stockCountSelectSql(): string {
    return `
      SELECT sc.id, sc.count_number, sc.count_date, sc.category_id,
             c.name_ar AS category_name_ar, sc.status, sc.notes,
             u1.full_name AS created_by_name, u2.full_name AS approved_by_name,
             sc.created_at, sc.completed_at,
             (SELECT COUNT(*) FROM stock_count_items sci WHERE sci.stock_count_id = sc.id) AS items_count,
             (SELECT COUNT(*) FROM stock_count_items sci2 WHERE sci2.stock_count_id = sc.id AND ABS(sci2.variance_qty) > 0.000001) AS variance_items_count,
             (SELECT COALESCE(SUM(sci3.variance_value_iqd), 0) FROM stock_count_items sci3 WHERE sci3.stock_count_id = sc.id) AS total_variance_value_iqd
      FROM stock_counts sc
      LEFT JOIN categories c ON c.id = sc.category_id
      LEFT JOIN users u1 ON u1.id = sc.created_by
      LEFT JOIN users u2 ON u2.id = sc.approved_by
    `;
  }

  public listStockCounts(): StockCountRecord[] {
    const rows = this.db.all<StockCountRow>(
      `${this.stockCountSelectSql()} ORDER BY sc.id DESC LIMIT 50;`
    );
    return rows.map((r) => this.mapStockCountRow(r));
  }

  public getStockCountDetail(countId: number): StockCountDetailRecord | null {
    const head = this.db.get<StockCountRow>(
      `${this.stockCountSelectSql()} WHERE sc.id = ? LIMIT 1;`,
      [countId]
    );
    if (!head) return null;

    const itemRows = this.db.all<StockCountItemRow>(
      `SELECT sci.id, sci.product_id, p.sku AS product_sku, p.name_ar AS product_name_ar,
              u.symbol_ar AS base_unit_symbol_ar, p.is_weighted,
              sci.system_qty, sci.counted_qty, sci.variance_qty,
              sci.unit_cost_iqd, sci.variance_value_iqd, sci.notes
       FROM stock_count_items sci
       INNER JOIN products p ON p.id = sci.product_id
       INNER JOIN units u ON u.id = p.base_unit_id
       WHERE sci.stock_count_id = ?
       ORDER BY p.name_ar ASC;`,
      [countId]
    );

    const items: StockCountItemRecord[] = itemRows.map((row) => ({
      id: Number(row.id),
      productId: Number(row.product_id),
      productSku: row.product_sku,
      productNameAr: row.product_name_ar,
      baseUnitSymbolAr: row.base_unit_symbol_ar,
      isWeighted: Number(row.is_weighted) === 1,
      systemQty: roundQty(Number(row.system_qty)),
      countedQty: roundQty(Number(row.counted_qty)),
      varianceQty: roundQty(Number(row.variance_qty)),
      unitCostIqd: Number(row.unit_cost_iqd),
      varianceValueIqd: Number(row.variance_value_iqd),
      notes: row.notes,
    }));

    return {
      ...this.mapStockCountRow(head),
      items,
    };
  }

  public createStockCount(input: CreateStockCountInput, actor: UserProfile): StockCountDetailRecord {
    return this.db.transaction(() => {
      const products = this.productRepo
        .list({
          status: 'active',
          categoryId: input.categoryId ?? undefined,
          includeSubcategories: true,
        })
        .filter((p) => p.trackInventory);

      if (products.length === 0) {
        throw new AuthServiceError(
          'لا توجد منتجات خاضعة لتتبع المخزون ضمن النطاق المحدد لبدء الجرد.',
          400,
          'NO_TRACKED_PRODUCTS'
        );
      }

      const seq = this.sequenceRepo.next('stock_count', 'STK', 5);
      const now = new Date().toISOString();
      const countDate = todayBaghdadIso();

      const inserted = this.db.run(
        `INSERT INTO stock_counts (count_number, count_date, category_id, status, notes, created_by, created_at, updated_at)
         VALUES (?, ?, ?, 'draft', ?, ?, ?, ?);`,
        [
          seq.formatted,
          countDate,
          input.categoryId ?? null,
          input.notes?.trim() || null,
          actor.id,
          now,
          now,
        ]
      );
      const countId = Number(inserted.lastInsertRowid);

      for (const product of products) {
        this.db.run(
          `INSERT INTO stock_count_items (
            stock_count_id, product_id, system_qty, counted_qty, variance_qty,
            unit_cost_iqd, variance_value_iqd, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 0, ?, 0, ?, ?);`,
          [
            countId,
            product.id,
            product.currentStockQty,
            product.currentStockQty,
            product.weightedAvgCostIqd,
            now,
            now,
          ]
        );
      }

      return this.getStockCountDetail(countId)!;
    });
  }

  public updateStockCountItems(
    countId: number,
    input: UpdateStockCountItemsInput
  ): StockCountDetailRecord {
    return this.db.transaction(() => {
      const detail = this.getStockCountDetail(countId);
      if (!detail) {
        throw new AuthServiceError('جلسة الجرد غير موجودة.', 404, 'STOCK_COUNT_NOT_FOUND');
      }
      if (detail.status !== 'draft') {
        throw new AuthServiceError('لا يمكن تعديل جرد معتمد أو ملغى.', 409, 'STOCK_COUNT_LOCKED');
      }

      const now = new Date().toISOString();
      for (const entry of input.items) {
        const existingItem = detail.items.find((i) => i.productId === entry.productId);
        if (!existingItem) continue;
        const counted = roundQty(entry.countedQty);
        const variance = roundQty(counted - existingItem.systemQty);
        const varianceValue = Math.round(variance * existingItem.unitCostIqd);

        this.db.run(
          `UPDATE stock_count_items
           SET counted_qty = ?, variance_qty = ?, variance_value_iqd = ?, notes = ?, updated_at = ?
           WHERE stock_count_id = ? AND product_id = ?;`,
          [
            counted,
            variance,
            varianceValue,
            entry.notes?.trim() || null,
            now,
            countId,
            entry.productId,
          ]
        );
      }

      this.db.run('UPDATE stock_counts SET updated_at = ? WHERE id = ?;', [now, countId]);
      return this.getStockCountDetail(countId)!;
    });
  }

  public approveStockCount(
    countId: number,
    input: ApproveStockCountInput,
    actor: UserProfile
  ): StockCountDetailRecord {
    return this.db.transaction(() => {
      const detail = this.getStockCountDetail(countId);
      if (!detail) {
        throw new AuthServiceError('جلسة الجرد غير موجودة.', 404, 'STOCK_COUNT_NOT_FOUND');
      }
      if (detail.status !== 'draft') {
        throw new AuthServiceError('تم اعتماد أو إلغاء جلسة الجرد هذه مسبقاً.', 409, 'STOCK_COUNT_LOCKED');
      }

      const now = new Date().toISOString();

      for (const item of detail.items) {
        // Re-check live system quantity at approval time for database consistency
        const liveProduct = this.productRepo.findById(item.productId);
        if (!liveProduct) continue;

        const variance = roundQty(item.countedQty - liveProduct.currentStockQty);
        const varianceValue = Math.round(variance * liveProduct.weightedAvgCostIqd);

        this.db.run(
          `UPDATE stock_count_items
           SET system_qty = ?, variance_qty = ?, unit_cost_iqd = ?, variance_value_iqd = ?, updated_at = ?
           WHERE id = ?;`,
          [
            liveProduct.currentStockQty,
            variance,
            liveProduct.weightedAvgCostIqd,
            varianceValue,
            now,
            item.id,
          ]
        );

        if (Math.abs(variance) <= 1e-9) {
          continue;
        }

        // Apply variance via official stock_movements (never silent!)
        if (variance > 0) {
          const nextQty = roundQty(liveProduct.currentStockQty + variance);
          this.db.run(
            'UPDATE products SET current_stock_qty = ?, updated_by = ?, updated_at = ? WHERE id = ?;',
            [nextQty, actor.id, now, liveProduct.id]
          );
          this.db.run(
            `INSERT INTO stock_movements (
              product_id, batch_id, movement_type, unit_id, conversion_factor,
              entered_quantity, quantity_delta, quantity_after, unit_cost_iqd,
              total_cost_iqd, admin_override, reference_type, reference_id,
              reason_ar, notes, created_by, created_at, updated_at
            ) VALUES (?, NULL, 'count_variance', ?, 1.0, ?, ?, ?, ?, ?, 0, 'stock_count', ?, ?, ?, ?, ?, ?);`,
            [
              liveProduct.id,
              liveProduct.baseUnitId,
              variance,
              variance,
              nextQty,
              liveProduct.weightedAvgCostIqd,
              Math.round(variance * liveProduct.weightedAvgCostIqd),
              countId,
              `تسوية جرد (${detail.countNumber}) - فائض`,
              item.notes || input.notes || null,
              actor.id,
              now,
              now,
            ]
          );
        } else {
          // Decrease variance using FEFO allocation through authoritative engine
          const absLoss = roundQty(Math.abs(variance));
          this.applyStockMutation(
            {
              productId: liveProduct.id,
              movementType: 'adjustment_out',
              quantity: absLoss,
              reasonAr: `تسوية جرد (${detail.countNumber}) - عجز`,
              notes: item.notes || input.notes || null,
              allowNegativeOverride: input.allowNegativeOverride,
            },
            actor,
            { referenceType: 'stock_count', referenceId: countId }
          );
          // Mark movement type cleanly as count_variance for the just-created stock_count lines
          this.db.run(
            `UPDATE stock_movements
             SET movement_type = 'count_variance'
             WHERE reference_type = 'stock_count' AND reference_id = ? AND product_id = ?;`,
            [countId, liveProduct.id]
          );
        }
      }

      this.db.run(
        `UPDATE stock_counts
         SET status = 'completed', approved_by = ?, completed_at = ?, notes = COALESCE(?, notes), updated_at = ?
         WHERE id = ?;`,
        [actor.id, now, input.notes?.trim() || null, now, countId]
      );

      return this.getStockCountDetail(countId)!;
    });
  }
}
