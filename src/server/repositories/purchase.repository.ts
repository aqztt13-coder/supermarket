import {
  PURCHASE_DISPLAY_STATUS_LABELS_AR,
  PURCHASE_PAYMENT_METHOD_LABELS_AR,
  PURCHASE_RETURN_SETTLEMENT_LABELS_AR,
  SUPPLIER_PAYMENT_METHOD_LABELS_AR,
  type ProductPurchasePriceHistoryItem,
  type PurchaseDisplayStatus,
  type PurchaseInvoiceDetailRecord,
  type PurchaseInvoiceItemRecord,
  type PurchaseInvoiceListItem,
  type PurchaseLifecycleStatus,
  type PurchasePaymentMethod,
  type PurchasePaymentStatus,
  type PurchaseReturnItemRecord,
  type PurchaseReturnRecord,
  type PurchaseReturnSettlementType,
  type PurchaseSummaryReport,
  type SupplierPaymentMethod,
  type SupplierPaymentRecord,
} from '../../shared/types/purchasing';
import type { UserProfile } from '../../shared/types/domain';
import { convertToBaseQuantity, roundQty } from '../../shared/utils/inventoryMath';
import {
  calculatePurchaseInvoiceTotals,
  calculateReturnableBaseQty,
  deriveDisplayStatus,
  derivePaymentStatus,
} from '../../shared/utils/purchaseMath';
import type {
  CancelPurchaseInvoiceInput,
  ConfirmPurchaseInvoiceInput,
  CreatePurchaseReturnInput,
  CreateSupplierPaymentInput,
  SavePurchaseInvoiceInput,
} from '../../shared/validation/purchasing.schema';
import type { DatabaseAdapter, SqlParam } from '../database/types';
import { AuthServiceError } from '../services/auth.service';
import { InventoryRepository } from './inventory.repository';
import { ProductRepository } from './product.repository';
import { SequenceRepository } from './sequence.repository';
import { SupplierRepository } from './supplier.repository';

interface PurchaseInvoiceRow {
  id: number;
  invoice_number: string;
  supplier_invoice_number: string | null;
  supplier_id: number;
  supplier_name_ar: string;
  supplier_code: string;
  supplier_phone?: string | null;
  supplier_address?: string | null;
  supplier_company_name?: string | null;
  invoice_date: string;
  status: PurchaseLifecycleStatus;
  payment_status: PurchasePaymentStatus;
  subtotal_iqd: number;
  line_discount_total_iqd: number;
  discount_iqd: number;
  tax_rate_bps: number;
  tax_iqd: number;
  additional_costs_iqd: number;
  total_iqd: number;
  paid_iqd: number;
  balance_due_iqd: number;
  payment_method: PurchasePaymentMethod;
  notes: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason_ar: string | null;
  actor_name: string | null;
  items_count: number;
  returned_total_iqd: number;
  created_at: string;
  updated_at: string;
}

interface PurchaseItemRow {
  id: number;
  purchase_invoice_id: number;
  product_id: number;
  product_sku: string;
  product_name_ar: string;
  unit_id: number;
  unit_name_ar: string;
  unit_symbol_ar: string;
  base_unit_symbol_ar: string;
  conversion_factor: number;
  quantity: number;
  base_quantity: number;
  returned_base_qty: number;
  unit_cost_iqd: number;
  effective_unit_cost_iqd: number;
  discount_iqd: number;
  tax_iqd: number;
  line_total_iqd: number;
  batch_id: number | null;
  batch_number: string | null;
  expiry_date: string | null;
}

interface SupplierPaymentRow {
  id: number;
  payment_number: string;
  supplier_id: number;
  supplier_name_ar: string;
  supplier_code: string;
  purchase_invoice_id: number | null;
  purchase_invoice_number: string | null;
  amount_iqd: number;
  payment_date: string;
  payment_method: SupplierPaymentMethod;
  reference_number: string | null;
  notes: string | null;
  status: 'posted' | 'reversed';
  actor_name: string | null;
  created_at: string;
}

interface PurchaseReturnRow {
  id: number;
  return_number: string;
  purchase_invoice_id: number;
  purchase_invoice_number: string;
  supplier_id: number;
  supplier_name_ar: string;
  return_date: string;
  settlement_type: PurchaseReturnSettlementType;
  total_iqd: number;
  reason_ar: string;
  notes: string | null;
  status: 'posted' | 'void';
  actor_name: string | null;
  created_at: string;
}

interface PurchaseReturnItemRow {
  id: number;
  purchase_return_id: number;
  purchase_item_id: number;
  product_id: number;
  product_sku: string;
  product_name_ar: string;
  batch_id: number | null;
  batch_number: string | null;
  unit_id: number | null;
  unit_symbol_ar: string | null;
  base_unit_symbol_ar: string;
  conversion_factor: number;
  entered_quantity: number;
  base_quantity: number;
  unit_cost_iqd: number;
  line_total_iqd: number;
}

export interface PurchaseInvoiceFilters {
  search?: string;
  supplierId?: number;
  status?: PurchaseDisplayStatus | 'all';
  fromDate?: string;
  toDate?: string;
}

export interface SupplierPaymentFilters {
  supplierId?: number;
  purchaseInvoiceId?: number;
  search?: string;
  fromDate?: string;
  toDate?: string;
}

export interface PurchaseReturnFilters {
  supplierId?: number;
  purchaseInvoiceId?: number;
  search?: string;
  fromDate?: string;
  toDate?: string;
}

export class PurchaseRepository {
  private readonly sequenceRepo: SequenceRepository;
  private readonly productRepo: ProductRepository;
  private readonly inventoryRepo: InventoryRepository;
  private readonly supplierRepo: SupplierRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.sequenceRepo = new SequenceRepository(db);
    this.productRepo = new ProductRepository(db);
    this.inventoryRepo = new InventoryRepository(db);
    this.supplierRepo = new SupplierRepository(db);
  }

  private mapInvoiceRow(row: PurchaseInvoiceRow): PurchaseInvoiceListItem {
    const displayStatus = deriveDisplayStatus(row.status, row.payment_status);
    return {
      id: Number(row.id),
      invoiceNumber: row.invoice_number,
      supplierInvoiceNumber: row.supplier_invoice_number,
      supplierId: Number(row.supplier_id),
      supplierNameAr: row.supplier_name_ar,
      supplierCode: row.supplier_code,
      invoiceDate: row.invoice_date,
      lifecycleStatus: row.status,
      paymentStatus: row.payment_status,
      displayStatus,
      displayStatusLabelAr: PURCHASE_DISPLAY_STATUS_LABELS_AR[displayStatus],
      itemsCount: Number(row.items_count ?? 0),
      subtotalIqd: Number(row.subtotal_iqd),
      lineDiscountTotalIqd: Number(row.line_discount_total_iqd ?? 0),
      discountIqd: Number(row.discount_iqd),
      taxRateBps: Number(row.tax_rate_bps ?? 0),
      taxIqd: Number(row.tax_iqd),
      additionalCostsIqd: Number(row.additional_costs_iqd ?? 0),
      totalIqd: Number(row.total_iqd),
      paidIqd: Number(row.paid_iqd),
      returnedTotalIqd: Number(row.returned_total_iqd ?? 0),
      balanceDueIqd: Number(row.balance_due_iqd),
      paymentMethod: row.payment_method,
      paymentMethodLabelAr:
        PURCHASE_PAYMENT_METHOD_LABELS_AR[row.payment_method] ?? row.payment_method,
      notes: row.notes,
      confirmedAt: row.confirmed_at,
      cancelledAt: row.cancelled_at,
      cancellationReasonAr: row.cancellation_reason_ar,
      actorName: row.actor_name ?? 'النظام',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapPaymentRow(row: SupplierPaymentRow): SupplierPaymentRecord {
    return {
      id: Number(row.id),
      paymentNumber: row.payment_number,
      supplierId: Number(row.supplier_id),
      supplierNameAr: row.supplier_name_ar,
      supplierCode: row.supplier_code,
      purchaseInvoiceId:
        row.purchase_invoice_id === null ? null : Number(row.purchase_invoice_id),
      purchaseInvoiceNumber: row.purchase_invoice_number,
      amountIqd: Number(row.amount_iqd),
      paymentDate: row.payment_date,
      paymentMethod: row.payment_method,
      paymentMethodLabelAr:
        SUPPLIER_PAYMENT_METHOD_LABELS_AR[row.payment_method] ?? row.payment_method,
      referenceNumber: row.reference_number,
      notes: row.notes,
      status: row.status,
      actorName: row.actor_name ?? 'النظام',
      createdAt: row.created_at,
    };
  }

  private resolveItemUnit(productId: number, requestedUnitId?: number | null): {
    unitId: number;
    factorToBase: number;
  } {
    const product = this.productRepo.findById(productId);
    if (!product) {
      throw new AuthServiceError('أحد المنتجات المحددة غير موجود.', 404, 'PRODUCT_NOT_FOUND');
    }
    if (!requestedUnitId || requestedUnitId === product.baseUnitId) {
      return { unitId: product.baseUnitId, factorToBase: 1 };
    }
    const conv = this.db.get<{ factor_to_base: number }>(
      `SELECT factor_to_base FROM product_unit_conversions
       WHERE product_id = ? AND unit_id = ? LIMIT 1;`,
      [productId, requestedUnitId]
    );
    if (!conv) {
      throw new AuthServiceError(
        `وحدة القياس المختارة غير مهيأة للمنتج "${product.nameAr}".`,
        400,
        'UNIT_CONVERSION_NOT_CONFIGURED'
      );
    }
    return { unitId: requestedUnitId, factorToBase: roundQty(Number(conv.factor_to_base)) };
  }

  private assertNoDuplicateSupplierRef(
    supplierId: number,
    supplierInvoiceNumber?: string | null,
    excludeInvoiceId?: number
  ): void {
    const cleaned = supplierInvoiceNumber?.trim();
    if (!cleaned) return;
    const dup = this.db.get<{ id: number; invoice_number: string }>(
      `SELECT id, invoice_number FROM purchase_invoices
       WHERE supplier_id = ?
         AND supplier_invoice_number = ?
         AND status != 'void'
         ${excludeInvoiceId ? 'AND id != ?' : ''}
       LIMIT 1;`,
      excludeInvoiceId ? [supplierId, cleaned, excludeInvoiceId] : [supplierId, cleaned]
    );
    if (dup) {
      throw new AuthServiceError(
        `رقم فاتورة المورد "${cleaned}" مسجل مسبقاً لهذا المورد في الفاتورة (${dup.invoice_number}).`,
        409,
        'DUPLICATE_SUPPLIER_INVOICE'
      );
    }
  }

  private invoiceBaseSelectSql(): string {
    return `
      SELECT
        pi.*,
        s.name_ar AS supplier_name_ar,
        s.code AS supplier_code,
        s.phone AS supplier_phone,
        s.address AS supplier_address,
        s.company_name AS supplier_company_name,
        u.full_name AS actor_name,
        (SELECT COUNT(*) FROM purchase_items pii WHERE pii.purchase_invoice_id = pi.id) AS items_count,
        COALESCE((
          SELECT SUM(pr.total_iqd) FROM purchase_returns pr
          WHERE pr.purchase_invoice_id = pi.id AND pr.status = 'posted'
        ), 0) AS returned_total_iqd
      FROM purchase_invoices pi
      INNER JOIN suppliers s ON s.id = pi.supplier_id
      LEFT JOIN users u ON u.id = pi.created_by
    `;
  }

  public listInvoices(filters: PurchaseInvoiceFilters = {}): PurchaseInvoiceListItem[] {
    const clauses: string[] = [];
    const params: SqlParam[] = [];

    if (filters.supplierId) {
      clauses.push('pi.supplier_id = ?');
      params.push(filters.supplierId);
    }

    if (filters.status && filters.status !== 'all') {
      if (filters.status === 'draft') {
        clauses.push("pi.status = 'draft'");
      } else if (filters.status === 'cancelled') {
        clauses.push("pi.status = 'void'");
      } else if (filters.status === 'confirmed') {
        clauses.push("pi.status = 'posted' AND pi.payment_status = 'unpaid'");
      } else if (filters.status === 'partially_paid') {
        clauses.push("pi.status = 'posted' AND pi.payment_status = 'partially_paid'");
      } else if (filters.status === 'paid') {
        clauses.push("pi.status = 'posted' AND pi.payment_status = 'paid'");
      }
    }

    if (filters.fromDate?.trim()) {
      clauses.push('pi.invoice_date >= ?');
      params.push(filters.fromDate.trim());
    }

    if (filters.toDate?.trim()) {
      clauses.push('pi.invoice_date <= ?');
      params.push(filters.toDate.trim());
    }

    if (filters.search?.trim()) {
      const pattern = `%${filters.search.trim()}%`;
      clauses.push(
        `(pi.invoice_number LIKE ? OR COALESCE(pi.supplier_invoice_number, '') LIKE ? OR s.name_ar LIKE ? OR s.code LIKE ?)`
      );
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.all<PurchaseInvoiceRow>(
      `${this.invoiceBaseSelectSql()} ${whereSql} ORDER BY pi.invoice_date DESC, pi.id DESC LIMIT 200;`,
      params
    );
    return rows.map((r) => this.mapInvoiceRow(r));
  }

  public getInvoiceDetail(id: number): PurchaseInvoiceDetailRecord | null {
    const row = this.db.get<PurchaseInvoiceRow>(
      `${this.invoiceBaseSelectSql()} WHERE pi.id = ? LIMIT 1;`,
      [id]
    );
    if (!row) return null;

    const itemRows = this.db.all<PurchaseItemRow>(
      `SELECT
        pii.id, pii.purchase_invoice_id, pii.product_id,
        p.sku AS product_sku, p.name_ar AS product_name_ar,
        COALESCE(pii.unit_id, p.base_unit_id) AS unit_id,
        COALESCE(u.name_ar, bu.name_ar) AS unit_name_ar,
        COALESCE(u.symbol_ar, bu.symbol_ar) AS unit_symbol_ar,
        bu.symbol_ar AS base_unit_symbol_ar,
        pii.conversion_factor, pii.quantity,
        CASE WHEN pii.base_quantity > 0 THEN pii.base_quantity ELSE pii.quantity * pii.conversion_factor END AS base_quantity,
        pii.returned_base_qty, pii.unit_cost_iqd,
        CASE WHEN pii.effective_unit_cost_iqd > 0 THEN pii.effective_unit_cost_iqd ELSE pii.unit_cost_iqd END AS effective_unit_cost_iqd,
        pii.discount_iqd, pii.tax_iqd, pii.line_total_iqd,
        pii.batch_id, pii.batch_number, pii.expiry_date
       FROM purchase_items pii
       INNER JOIN products p ON p.id = pii.product_id
       INNER JOIN units bu ON bu.id = p.base_unit_id
       LEFT JOIN units u ON u.id = pii.unit_id
       WHERE pii.purchase_invoice_id = ?
       ORDER BY pii.id ASC;`,
      [id]
    );

    const items: PurchaseInvoiceItemRecord[] = itemRows.map((item) => {
      const baseQty = roundQty(Number(item.base_quantity));
      const returnedBase = roundQty(Number(item.returned_base_qty));
      return {
        id: Number(item.id),
        purchaseInvoiceId: Number(item.purchase_invoice_id),
        productId: Number(item.product_id),
        productSku: item.product_sku,
        productNameAr: item.product_name_ar,
        unitId: Number(item.unit_id),
        unitNameAr: item.unit_name_ar,
        unitSymbolAr: item.unit_symbol_ar,
        baseUnitSymbolAr: item.base_unit_symbol_ar,
        conversionFactor: roundQty(Number(item.conversion_factor)),
        quantity: roundQty(Number(item.quantity)),
        baseQuantity: baseQty,
        returnedBaseQty: returnedBase,
        returnableBaseQty: calculateReturnableBaseQty(baseQty, returnedBase),
        unitCostIqd: Number(item.unit_cost_iqd),
        effectiveUnitCostIqd: Number(item.effective_unit_cost_iqd),
        discountIqd: Number(item.discount_iqd),
        taxIqd: Number(item.tax_iqd),
        lineTotalIqd: Number(item.line_total_iqd),
        batchId: item.batch_id === null ? null : Number(item.batch_id),
        batchNumber: item.batch_number,
        expiryDate: item.expiry_date,
      };
    });

    const payments = this.listPayments({ purchaseInvoiceId: id });
    const returns = this.listReturns({ purchaseInvoiceId: id });

    return {
      ...this.mapInvoiceRow(row),
      supplierPhone: row.supplier_phone ?? null,
      supplierAddress: row.supplier_address ?? null,
      supplierCompanyName: row.supplier_company_name ?? null,
      items,
      payments,
      returns,
    };
  }

  public createInvoice(
    input: SavePurchaseInvoiceInput,
    actor: UserProfile
  ): PurchaseInvoiceDetailRecord {
    return this.db.transaction(() => {
      const supplier = this.supplierRepo.findById(input.supplierId);
      if (!supplier) {
        throw new AuthServiceError('المورد المحدد غير موجود.', 404, 'SUPPLIER_NOT_FOUND');
      }
      if (!supplier.isActive || supplier.archivedAt) {
        throw new AuthServiceError(
          'لا يمكن إنشاء فاتورة لمورد مؤرشف. يرجى استعادة المورد أولاً.',
          400,
          'SUPPLIER_ARCHIVED'
        );
      }

      this.assertNoDuplicateSupplierRef(input.supplierId, input.supplierInvoiceNumber);

      const resolvedLines = input.items.map((item) => {
        const unitInfo = this.resolveItemUnit(item.productId, item.unitId);
        return {
          raw: item,
          unitId: unitInfo.unitId,
          factorToBase: unitInfo.factorToBase,
        };
      });

      const computed = calculatePurchaseInvoiceTotals({
        lines: resolvedLines.map((l) => ({
          quantity: l.raw.quantity,
          factorToBase: l.factorToBase,
          unitCostIqd: l.raw.unitCostIqd,
          discountIqd: l.raw.discountIqd ?? 0,
        })),
        invoiceDiscountIqd: input.discountIqd ?? 0,
        taxRateBps: input.taxRateBps ?? 0,
        additionalCostsIqd: input.additionalCostsIqd ?? 0,
      });

      const invoiceNumber = this.sequenceRepo.next('purchase_invoice', 'PUR', 6).formatted;
      const now = new Date().toISOString();

      const headerRes = this.db.run(
        `INSERT INTO purchase_invoices (
          invoice_number, supplier_invoice_number, supplier_id, invoice_date,
          status, payment_status, subtotal_iqd, line_discount_total_iqd, discount_iqd,
          tax_rate_bps, tax_iqd, additional_costs_iqd, total_iqd, paid_iqd, balance_due_iqd,
          payment_method, notes, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'draft', 'unpaid', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?);`,
        [
          invoiceNumber,
          input.supplierInvoiceNumber?.trim() || null,
          input.supplierId,
          input.invoiceDate,
          computed.grossSubtotalIqd,
          computed.lineDiscountTotalIqd,
          computed.invoiceDiscountIqd,
          computed.taxRateBps,
          computed.taxIqd,
          computed.additionalCostsIqd,
          computed.grandTotalIqd,
          computed.grandTotalIqd,
          input.paymentMethod ?? 'credit',
          input.notes?.trim() || null,
          actor.id,
          actor.id,
          now,
          now,
        ]
      );

      const invoiceId = Number(headerRes.lastInsertRowid);

      resolvedLines.forEach((line, idx) => {
        const calcLine = computed.lines[idx];
        this.db.run(
          `INSERT INTO purchase_items (
            purchase_invoice_id, product_id, unit_id, conversion_factor,
            quantity, base_quantity, returned_base_qty, unit_cost_iqd,
            effective_unit_cost_iqd, discount_iqd, tax_iqd, line_total_iqd,
            batch_number, expiry_date, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            invoiceId,
            line.raw.productId,
            line.unitId,
            calcLine.factorToBase,
            calcLine.quantity,
            calcLine.baseQuantity,
            line.raw.unitCostIqd,
            calcLine.effectiveUnitCostIqd,
            calcLine.discountIqd,
            calcLine.allocatedTaxIqd,
            calcLine.netBeforeInvoiceAdjustmentsIqd,
            line.raw.batchNumber?.trim() || null,
            line.raw.expiryDate || null,
            now,
            now,
          ]
        );
      });

      if (input.confirmImmediately) {
        return this.confirmInvoice(
          invoiceId,
          {
            initialPaidIqd: input.initialPaidIqd ?? 0,
            paymentMethod: input.paymentMethod,
            paymentReferenceNumber: input.paymentReferenceNumber,
          },
          actor
        );
      }

      return this.getInvoiceDetail(invoiceId)!;
    });
  }

  public updateDraftInvoice(
    id: number,
    input: SavePurchaseInvoiceInput,
    actor: UserProfile
  ): PurchaseInvoiceDetailRecord {
    return this.db.transaction(() => {
      const existing = this.getInvoiceDetail(id);
      if (!existing) {
        throw new AuthServiceError('فاتورة المشتريات غير موجودة.', 404, 'INVOICE_NOT_FOUND');
      }
      if (existing.lifecycleStatus !== 'draft') {
        throw new AuthServiceError(
          'لا يمكن تعديل فاتورة مشتريات مؤكدة أو ملغاة. يمكن فقط تعديل المسودات.',
          409,
          'INVOICE_NOT_DRAFT'
        );
      }

      const supplier = this.supplierRepo.findById(input.supplierId);
      if (!supplier) {
        throw new AuthServiceError('المورد المحدد غير موجود.', 404, 'SUPPLIER_NOT_FOUND');
      }

      this.assertNoDuplicateSupplierRef(input.supplierId, input.supplierInvoiceNumber, id);

      const resolvedLines = input.items.map((item) => {
        const unitInfo = this.resolveItemUnit(item.productId, item.unitId);
        return {
          raw: item,
          unitId: unitInfo.unitId,
          factorToBase: unitInfo.factorToBase,
        };
      });

      const computed = calculatePurchaseInvoiceTotals({
        lines: resolvedLines.map((l) => ({
          quantity: l.raw.quantity,
          factorToBase: l.factorToBase,
          unitCostIqd: l.raw.unitCostIqd,
          discountIqd: l.raw.discountIqd ?? 0,
        })),
        invoiceDiscountIqd: input.discountIqd ?? 0,
        taxRateBps: input.taxRateBps ?? 0,
        additionalCostsIqd: input.additionalCostsIqd ?? 0,
      });

      const now = new Date().toISOString();

      this.db.run(
        `UPDATE purchase_invoices
         SET supplier_invoice_number = ?,
             supplier_id = ?,
             invoice_date = ?,
             subtotal_iqd = ?,
             line_discount_total_iqd = ?,
             discount_iqd = ?,
             tax_rate_bps = ?,
             tax_iqd = ?,
             additional_costs_iqd = ?,
             total_iqd = ?,
             balance_due_iqd = ?,
             payment_method = ?,
             notes = ?,
             updated_by = ?,
             updated_at = ?
         WHERE id = ?;`,
        [
          input.supplierInvoiceNumber?.trim() || null,
          input.supplierId,
          input.invoiceDate,
          computed.grossSubtotalIqd,
          computed.lineDiscountTotalIqd,
          computed.invoiceDiscountIqd,
          computed.taxRateBps,
          computed.taxIqd,
          computed.additionalCostsIqd,
          computed.grandTotalIqd,
          computed.grandTotalIqd,
          input.paymentMethod ?? 'credit',
          input.notes?.trim() || null,
          actor.id,
          now,
          id,
        ]
      );

      this.db.run('DELETE FROM purchase_items WHERE purchase_invoice_id = ?;', [id]);

      resolvedLines.forEach((line, idx) => {
        const calcLine = computed.lines[idx];
        this.db.run(
          `INSERT INTO purchase_items (
            purchase_invoice_id, product_id, unit_id, conversion_factor,
            quantity, base_quantity, returned_base_qty, unit_cost_iqd,
            effective_unit_cost_iqd, discount_iqd, tax_iqd, line_total_iqd,
            batch_number, expiry_date, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            id,
            line.raw.productId,
            line.unitId,
            calcLine.factorToBase,
            calcLine.quantity,
            calcLine.baseQuantity,
            line.raw.unitCostIqd,
            calcLine.effectiveUnitCostIqd,
            calcLine.discountIqd,
            calcLine.allocatedTaxIqd,
            calcLine.netBeforeInvoiceAdjustmentsIqd,
            line.raw.batchNumber?.trim() || null,
            line.raw.expiryDate || null,
            now,
            now,
          ]
        );
      });

      if (input.confirmImmediately) {
        return this.confirmInvoice(
          id,
          {
            initialPaidIqd: input.initialPaidIqd ?? 0,
            paymentMethod: input.paymentMethod,
            paymentReferenceNumber: input.paymentReferenceNumber,
          },
          actor
        );
      }

      return this.getInvoiceDetail(id)!;
    });
  }

  public deleteDraftInvoice(id: number): void {
    this.db.transaction(() => {
      const existing = this.getInvoiceDetail(id);
      if (!existing) {
        throw new AuthServiceError('فاتورة المشتريات غير موجودة.', 404, 'INVOICE_NOT_FOUND');
      }
      if (existing.lifecycleStatus !== 'draft') {
        throw new AuthServiceError(
          'يُمنع حذف الفواتير المؤكدة أو الملغاة نهائياً للحفاظ على سلامة السجل المحاسبي. استخدم خيار الإلغاء والعكس.',
          409,
          'CANNOT_DELETE_CONFIRMED_INVOICE'
        );
      }
      this.db.run('DELETE FROM purchase_invoices WHERE id = ?;', [id]);
    });
  }

  /**
   * Atomically confirms a purchase invoice:
   * - Increases product inventory & updates weighted average cost
   * - Creates inventory batches & stock movements
   * - Posts supplier payable credit ledger entry (NOT operating expense)
   * - Optionally posts initial payment & payment voucher
   */
  public confirmInvoice(
    id: number,
    input: ConfirmPurchaseInvoiceInput,
    actor: UserProfile
  ): PurchaseInvoiceDetailRecord {
    return this.db.transaction(() => {
      const invoice = this.getInvoiceDetail(id);
      if (!invoice) {
        throw new AuthServiceError('فاتورة المشتريات غير موجودة.', 404, 'INVOICE_NOT_FOUND');
      }
      if (invoice.lifecycleStatus === 'posted') {
        throw new AuthServiceError(
          'تم تأكيد هذه الفاتورة مسبقاً ولا يمكن ترحيلها مرة أخرى.',
          409,
          'INVOICE_ALREADY_CONFIRMED'
        );
      }
      if (invoice.lifecycleStatus === 'void') {
        throw new AuthServiceError('لا يمكن تأكيد فاتورة ملغاة.', 409, 'INVOICE_CANCELLED');
      }
      if (invoice.items.length === 0) {
        throw new AuthServiceError('لا يمكن تأكيد فاتورة خالية من الأصناف.', 400, 'EMPTY_INVOICE');
      }

      this.assertNoDuplicateSupplierRef(invoice.supplierId, invoice.supplierInvoiceNumber, id);

      const initialPaid = Math.max(0, Math.trunc(input.initialPaidIqd ?? 0));
      if (initialPaid > invoice.totalIqd) {
        throw new AuthServiceError(
          'المبلغ المدفوع لا يمكن أن يتجاوز الإجمالي النهائي للفاتورة.',
          400,
          'PAYMENT_EXCEEDS_TOTAL'
        );
      }

      const now = new Date().toISOString();

      // 1. Inventory & batch inflows for each line item
      for (const item of invoice.items) {
        const inflow = this.inventoryRepo.applyPurchaseInflow(
          {
            productId: item.productId,
            purchaseInvoiceId: invoice.id,
            purchaseItemId: item.id,
            unitId: item.unitId,
            conversionFactor: item.conversionFactor,
            enteredQuantity: item.quantity,
            baseQuantity: item.baseQuantity,
            effectiveBaseUnitCostIqd: item.effectiveUnitCostIqd,
            purchaseDate: invoice.invoiceDate,
            batchNumber: item.batchNumber,
            expiryDate: item.expiryDate,
            reasonAr: `تأكيد فاتورة مشتريات ${invoice.invoiceNumber}`,
            notes: invoice.supplierInvoiceNumber
              ? `مرجع المورد: ${invoice.supplierInvoiceNumber}`
              : null,
          },
          actor
        );

        const batchRow = this.db.get<{ batch_number: string }>(
          'SELECT batch_number FROM product_batches WHERE id = ? LIMIT 1;',
          [inflow.batchId]
        );

        this.db.run(
          `UPDATE purchase_items
           SET batch_id = ?, batch_number = COALESCE(batch_number, ?), updated_at = ?
           WHERE id = ?;`,
          [inflow.batchId, batchRow?.batch_number ?? null, now, item.id]
        );
      }

      // 2. Post Accounts Payable credit to supplier ledger (never recorded as operating expense!)
      this.supplierRepo.postLedgerEntry({
        supplierId: invoice.supplierId,
        entryDate: invoice.invoiceDate,
        entryType: 'purchase_invoice',
        referenceNumber: invoice.invoiceNumber,
        referenceType: 'purchase_invoice',
        referenceId: invoice.id,
        creditIqd: invoice.totalIqd,
        debitIqd: 0,
        descriptionAr: `فاتورة مشتريات رقم ${invoice.invoiceNumber}${
          invoice.supplierInvoiceNumber ? ` (مرجع: ${invoice.supplierInvoiceNumber})` : ''
        }`,
        actorId: actor.id,
      });

      const effectiveMethod: PurchasePaymentMethod = input.paymentMethod ?? invoice.paymentMethod;
      const { paymentStatus, balanceDueIqd } = derivePaymentStatus(invoice.totalIqd, initialPaid, 0);

      // 3. Mark invoice confirmed BEFORE recording initial payment so FK and status checks pass
      this.db.run(
        `UPDATE purchase_invoices
         SET status = 'posted',
             payment_status = ?,
             paid_iqd = ?,
             balance_due_iqd = ?,
             payment_method = ?,
             confirmed_at = ?,
             confirmed_by = ?,
             updated_by = ?,
             updated_at = ?
         WHERE id = ?;`,
        [
          paymentStatus,
          initialPaid,
          balanceDueIqd,
          effectiveMethod,
          now,
          actor.id,
          actor.id,
          now,
          invoice.id,
        ]
      );

      // 4. Record initial supplier payment voucher if paid > 0
      if (initialPaid > 0) {
        const voucherMethod: SupplierPaymentMethod =
          effectiveMethod === 'credit' ? 'cash' : effectiveMethod;
        const paymentNumber = this.sequenceRepo.next('supplier_payment', 'SPY', 6).formatted;

        const payInsert = this.db.run(
          `INSERT INTO supplier_payments (
            payment_number, supplier_id, purchase_invoice_id, amount_iqd,
            payment_date, payment_method, reference_number, notes, status,
            idempotency_key, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?);`,
          [
            paymentNumber,
            invoice.supplierId,
            invoice.id,
            initialPaid,
            invoice.invoiceDate,
            voucherMethod,
            input.paymentReferenceNumber?.trim() || null,
            input.paymentNotes?.trim() || `دفعة عند تأكيد الفاتورة ${invoice.invoiceNumber}`,
            `confirm-inv-${invoice.id}`,
            actor.id,
            now,
            now,
          ]
        );

        this.supplierRepo.postLedgerEntry({
          supplierId: invoice.supplierId,
          entryDate: invoice.invoiceDate,
          entryType: 'supplier_payment',
          referenceNumber: paymentNumber,
          referenceType: 'supplier_payment',
          referenceId: Number(payInsert.lastInsertRowid),
          creditIqd: 0,
          debitIqd: initialPaid,
          descriptionAr: `سند دفع ${paymentNumber} على الفاتورة ${invoice.invoiceNumber}`,
          actorId: actor.id,
        });
      }

      return this.getInvoiceDetail(invoice.id)!;
    });
  }

  /**
   * Cancels and reverses a purchase invoice without permanently deleting it.
   * For confirmed invoices, atomically reverses stock inflows, posted payments, and supplier payable.
   */
  public cancelInvoice(
    id: number,
    input: CancelPurchaseInvoiceInput,
    actor: UserProfile
  ): PurchaseInvoiceDetailRecord {
    return this.db.transaction(() => {
      const invoice = this.getInvoiceDetail(id);
      if (!invoice) {
        throw new AuthServiceError('فاتورة المشتريات غير موجودة.', 404, 'INVOICE_NOT_FOUND');
      }
      if (invoice.lifecycleStatus === 'void') {
        throw new AuthServiceError('هذه الفاتورة ملغاة بالفعل.', 409, 'INVOICE_ALREADY_CANCELLED');
      }

      const now = new Date().toISOString();

      if (invoice.lifecycleStatus === 'draft') {
        this.db.run(
          `UPDATE purchase_invoices
           SET status = 'void', cancelled_at = ?, cancelled_by = ?,
               cancellation_reason_ar = ?, updated_by = ?, updated_at = ?
           WHERE id = ?;`,
          [now, actor.id, input.reasonAr.trim(), actor.id, now, id]
        );
        return this.getInvoiceDetail(id)!;
      }

      if (invoice.returns.some((r) => r.status === 'posted')) {
        throw new AuthServiceError(
          'لا يمكن إلغاء فاتورة تحتوي على مرتجعات مشتريات مرحلة. استخدم مرتجع المشتريات للكميات المتبقية.',
          409,
          'INVOICE_HAS_RETURNS'
        );
      }

      // 1. Reverse inventory inflows (rolls back entire transaction if stock was already consumed)
      for (const item of invoice.items) {
        const targetBatch = item.batchId
          ? this.db.get<{ remaining_qty: number }>(
              'SELECT remaining_qty FROM product_batches WHERE id = ? LIMIT 1;',
              [item.batchId]
            )
          : null;
        const useDirectBatch =
          item.batchId !== null &&
          targetBatch != null &&
          roundQty(Number(targetBatch.remaining_qty)) >= item.baseQuantity;

        this.inventoryRepo.applyStockMutation(
          {
            productId: item.productId,
            movementType: 'outflow',
            quantity: item.quantity,
            unitId: item.unitId,
            batchId: useDirectBatch ? item.batchId : null,
            reasonAr: `إلغاء وعكس فاتورة مشتريات ${invoice.invoiceNumber}`,
            notes: input.reasonAr.trim(),
            allowNegativeOverride: false,
          },
          actor,
          { referenceType: 'purchase_cancellation', referenceId: invoice.id }
        );
      }

      // 2. Reverse any posted supplier payments linked to this invoice
      for (const pay of invoice.payments) {
        if (pay.status !== 'posted') continue;
        this.db.run(
          `UPDATE supplier_payments
           SET status = 'reversed', reversed_at = ?, reversed_by = ?, updated_at = ?
           WHERE id = ?;`,
          [now, actor.id, now, pay.id]
        );
        this.supplierRepo.postLedgerEntry({
          supplierId: invoice.supplierId,
          entryDate: invoice.invoiceDate,
          entryType: 'payment_reversal',
          referenceNumber: pay.paymentNumber,
          referenceType: 'supplier_payment',
          referenceId: pay.id,
          creditIqd: pay.amountIqd,
          debitIqd: 0,
          descriptionAr: `عكس سند الدفع ${pay.paymentNumber} نتيجة إلغاء الفاتورة ${invoice.invoiceNumber}`,
          actorId: actor.id,
        });
      }

      // 3. Reverse the invoice payable on supplier ledger
      this.supplierRepo.postLedgerEntry({
        supplierId: invoice.supplierId,
        entryDate: invoice.invoiceDate,
        entryType: 'purchase_cancellation',
        referenceNumber: invoice.invoiceNumber,
        referenceType: 'purchase_invoice',
        referenceId: invoice.id,
        creditIqd: 0,
        debitIqd: invoice.totalIqd,
        descriptionAr: `إلغاء وعكس فاتورة مشتريات ${invoice.invoiceNumber}: ${input.reasonAr.trim()}`,
        actorId: actor.id,
      });

      this.db.run(
        `UPDATE purchase_invoices
         SET status = 'void',
             payment_status = 'unpaid',
             paid_iqd = 0,
             balance_due_iqd = 0,
             cancelled_at = ?,
             cancelled_by = ?,
             cancellation_reason_ar = ?,
             updated_by = ?,
             updated_at = ?
         WHERE id = ?;`,
        [now, actor.id, input.reasonAr.trim(), actor.id, now, id]
      );

      return this.getInvoiceDetail(id)!;
    });
  }

  /**
   * Creates a purchase return linked to a confirmed invoice, reducing inventory,
   * validating returnable quantities, updating invoice dues, and adjusting supplier balance.
   */
  public createPurchaseReturn(
    input: CreatePurchaseReturnInput,
    actor: UserProfile
  ): PurchaseReturnRecord {
    return this.db.transaction(() => {
      const invoice = this.getInvoiceDetail(input.purchaseInvoiceId);
      if (!invoice) {
        throw new AuthServiceError('فاتورة المشتريات الأصلية غير موجودة.', 404, 'INVOICE_NOT_FOUND');
      }
      if (invoice.lifecycleStatus !== 'posted') {
        throw new AuthServiceError(
          'يمكن إنشاء مرتجع مشتريات للفواتير المؤكدة فقط.',
          409,
          'INVOICE_NOT_CONFIRMED'
        );
      }

      const itemById = new Map(invoice.items.map((item) => [item.id, item]));
      const seenItemIds = new Set<number>();

      let returnTotalIqd = 0;
      const preparedItems: Array<{
        invoiceItem: PurchaseInvoiceItemRecord;
        enteredQty: number;
        baseQty: number;
        lineTotalIqd: number;
      }> = [];

      for (const reqItem of input.items) {
        if (seenItemIds.has(reqItem.purchaseItemId)) {
          throw new AuthServiceError(
            'لا يمكن تكرار نفس البند أكثر من مرة في مستند المرتجع الواحد.',
            400,
            'DUPLICATE_RETURN_ITEM'
          );
        }
        seenItemIds.add(reqItem.purchaseItemId);

        const invoiceItem = itemById.get(reqItem.purchaseItemId);
        if (!invoiceItem) {
          throw new AuthServiceError(
            'أحد البنود المحددة لا ينتمي إلى فاتورة المشتريات الأصلية.',
            400,
            'RETURN_ITEM_MISMATCH'
          );
        }

        const enteredQty = roundQty(reqItem.quantity);
        const baseQty = convertToBaseQuantity(enteredQty, invoiceItem.conversionFactor);
        if (baseQty <= 0 || baseQty > invoiceItem.returnableBaseQty + 1e-6) {
          throw new AuthServiceError(
            `الكمية المطلوب إرجاعها للصنف "${invoiceItem.productNameAr}" تتجاوز الكمية القابلة للإرجاع.`,
            400,
            'RETURN_QTY_EXCEEDS_AVAILABLE'
          );
        }

        const lineTotalIqd = Math.max(0, Math.round(baseQty * invoiceItem.effectiveUnitCostIqd));
        returnTotalIqd += lineTotalIqd;
        preparedItems.push({ invoiceItem, enteredQty, baseQty, lineTotalIqd });
      }

      if (returnTotalIqd <= 0) {
        throw new AuthServiceError('إجمالي قيمة المرتجع يجب أن يكون أكبر من صفر.', 400, 'INVALID_RETURN_TOTAL');
      }

      const returnNumber = this.sequenceRepo.next('purchase_return', 'PRT', 6).formatted;
      const now = new Date().toISOString();

      const headerRes = this.db.run(
        `INSERT INTO purchase_returns (
          return_number, purchase_invoice_id, supplier_id, return_date,
          settlement_type, total_iqd, reason_ar, notes, status,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?);`,
        [
          returnNumber,
          invoice.id,
          invoice.supplierId,
          input.returnDate,
          input.settlementType,
          returnTotalIqd,
          input.reasonAr.trim(),
          input.notes?.trim() || null,
          actor.id,
          now,
          now,
        ]
      );
      const returnId = Number(headerRes.lastInsertRowid);

      for (const line of preparedItems) {
        const targetBatch = line.invoiceItem.batchId
          ? this.db.get<{ remaining_qty: number }>(
              'SELECT remaining_qty FROM product_batches WHERE id = ? LIMIT 1;',
              [line.invoiceItem.batchId]
            )
          : null;
        const useDirectBatch =
          line.invoiceItem.batchId !== null &&
          targetBatch != null &&
          roundQty(Number(targetBatch.remaining_qty)) >= line.baseQty;

        // Deduct from inventory (strict negative stock prevention)
        this.inventoryRepo.applyStockMutation(
          {
            productId: line.invoiceItem.productId,
            movementType: 'outflow',
            quantity: line.enteredQty,
            unitId: line.invoiceItem.unitId,
            batchId: useDirectBatch ? line.invoiceItem.batchId : null,
            reasonAr: `مرتجع مشتريات ${returnNumber} (${invoice.invoiceNumber})`,
            notes: input.reasonAr.trim(),
            allowNegativeOverride: false,
          },
          actor,
          { referenceType: 'purchase_return', referenceId: returnId }
        );

        const nextReturnedBase = roundQty(line.invoiceItem.returnedBaseQty + line.baseQty);
        this.db.run(
          'UPDATE purchase_items SET returned_base_qty = ?, updated_at = ? WHERE id = ?;',
          [nextReturnedBase, now, line.invoiceItem.id]
        );

        this.db.run(
          `INSERT INTO purchase_return_items (
            purchase_return_id, purchase_item_id, product_id, batch_id, unit_id,
            conversion_factor, entered_quantity, base_quantity, unit_cost_iqd, line_total_iqd, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            returnId,
            line.invoiceItem.id,
            line.invoiceItem.productId,
            line.invoiceItem.batchId,
            line.invoiceItem.unitId,
            line.invoiceItem.conversionFactor,
            line.enteredQty,
            line.baseQty,
            line.invoiceItem.effectiveUnitCostIqd,
            line.lineTotalIqd,
            now,
          ]
        );
      }

      // Post supplier balance reversal for return
      this.supplierRepo.postLedgerEntry({
        supplierId: invoice.supplierId,
        entryDate: input.returnDate,
        entryType: 'purchase_return',
        referenceNumber: returnNumber,
        referenceType: 'purchase_return',
        referenceId: returnId,
        creditIqd: 0,
        debitIqd: returnTotalIqd,
        descriptionAr: `مرتجع مشتريات ${returnNumber} للفاتورة ${invoice.invoiceNumber}: ${input.reasonAr.trim()}`,
        actorId: actor.id,
      });

      // If supplier refunded cash/transfer immediately, balance that credit on the supplier ledger
      if (input.settlementType === 'cash_refund' || input.settlementType === 'transfer_refund') {
        const refundMethodAr =
          input.settlementType === 'cash_refund' ? 'استرداد نقدي' : 'استرداد بتحويل مصرفي';
        this.supplierRepo.postLedgerEntry({
          supplierId: invoice.supplierId,
          entryDate: input.returnDate,
          entryType: 'payment_reversal',
          referenceNumber: returnNumber,
          referenceType: 'purchase_return',
          referenceId: returnId,
          creditIqd: returnTotalIqd,
          debitIqd: 0,
          descriptionAr: `${refundMethodAr} من المورد مقابل المرتجع ${returnNumber}`,
          actorId: actor.id,
        });
      }

      // Recompute invoice remaining due & payment status
      const nextReturnedTotal = invoice.returnedTotalIqd + returnTotalIqd;
      const { paymentStatus, balanceDueIqd } = derivePaymentStatus(
        invoice.totalIqd,
        invoice.paidIqd,
        nextReturnedTotal
      );

      this.db.run(
        `UPDATE purchase_invoices
         SET payment_status = ?, balance_due_iqd = ?, updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [paymentStatus, balanceDueIqd, actor.id, now, invoice.id]
      );

      return this.getReturnById(returnId)!;
    });
  }

  public listReturns(filters: PurchaseReturnFilters = {}): PurchaseReturnRecord[] {
    const clauses: string[] = [];
    const params: SqlParam[] = [];

    if (filters.supplierId) {
      clauses.push('pr.supplier_id = ?');
      params.push(filters.supplierId);
    }
    if (filters.purchaseInvoiceId) {
      clauses.push('pr.purchase_invoice_id = ?');
      params.push(filters.purchaseInvoiceId);
    }
    if (filters.fromDate?.trim()) {
      clauses.push('pr.return_date >= ?');
      params.push(filters.fromDate.trim());
    }
    if (filters.toDate?.trim()) {
      clauses.push('pr.return_date <= ?');
      params.push(filters.toDate.trim());
    }
    if (filters.search?.trim()) {
      const pattern = `%${filters.search.trim()}%`;
      clauses.push(
        '(pr.return_number LIKE ? OR pi.invoice_number LIKE ? OR s.name_ar LIKE ? OR pr.reason_ar LIKE ?)'
      );
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.all<PurchaseReturnRow>(
      `SELECT
        pr.*,
        pi.invoice_number AS purchase_invoice_number,
        s.name_ar AS supplier_name_ar,
        u.full_name AS actor_name
       FROM purchase_returns pr
       INNER JOIN purchase_invoices pi ON pi.id = pr.purchase_invoice_id
       INNER JOIN suppliers s ON s.id = pr.supplier_id
       LEFT JOIN users u ON u.id = pr.created_by
       ${whereSql}
       ORDER BY pr.return_date DESC, pr.id DESC
       LIMIT 150;`,
      params
    );

    return rows.map((row) => ({
      id: Number(row.id),
      returnNumber: row.return_number,
      purchaseInvoiceId: Number(row.purchase_invoice_id),
      purchaseInvoiceNumber: row.purchase_invoice_number,
      supplierId: Number(row.supplier_id),
      supplierNameAr: row.supplier_name_ar,
      returnDate: row.return_date,
      settlementType: row.settlement_type,
      settlementLabelAr:
        PURCHASE_RETURN_SETTLEMENT_LABELS_AR[row.settlement_type] ?? row.settlement_type,
      totalIqd: Number(row.total_iqd),
      reasonAr: row.reason_ar,
      notes: row.notes,
      status: row.status,
      actorName: row.actor_name ?? 'النظام',
      createdAt: row.created_at,
      items: this.getReturnItems(Number(row.id)),
    }));
  }

  public getReturnById(id: number): PurchaseReturnRecord | null {
    const list = this.db.all<PurchaseReturnRow>(
      `SELECT
        pr.*,
        pi.invoice_number AS purchase_invoice_number,
        s.name_ar AS supplier_name_ar,
        u.full_name AS actor_name
       FROM purchase_returns pr
       INNER JOIN purchase_invoices pi ON pi.id = pr.purchase_invoice_id
       INNER JOIN suppliers s ON s.id = pr.supplier_id
       LEFT JOIN users u ON u.id = pr.created_by
       WHERE pr.id = ? LIMIT 1;`,
      [id]
    );
    const row = list[0];
    if (!row) return null;
    return {
      id: Number(row.id),
      returnNumber: row.return_number,
      purchaseInvoiceId: Number(row.purchase_invoice_id),
      purchaseInvoiceNumber: row.purchase_invoice_number,
      supplierId: Number(row.supplier_id),
      supplierNameAr: row.supplier_name_ar,
      returnDate: row.return_date,
      settlementType: row.settlement_type,
      settlementLabelAr:
        PURCHASE_RETURN_SETTLEMENT_LABELS_AR[row.settlement_type] ?? row.settlement_type,
      totalIqd: Number(row.total_iqd),
      reasonAr: row.reason_ar,
      notes: row.notes,
      status: row.status,
      actorName: row.actor_name ?? 'النظام',
      createdAt: row.created_at,
      items: this.getReturnItems(Number(row.id)),
    };
  }

  private getReturnItems(returnId: number): PurchaseReturnItemRecord[] {
    const rows = this.db.all<PurchaseReturnItemRow>(
      `SELECT
        pri.*,
        p.sku AS product_sku,
        p.name_ar AS product_name_ar,
        pb.batch_number,
        u.symbol_ar AS unit_symbol_ar,
        bu.symbol_ar AS base_unit_symbol_ar
       FROM purchase_return_items pri
       INNER JOIN products p ON p.id = pri.product_id
       INNER JOIN units bu ON bu.id = p.base_unit_id
       LEFT JOIN units u ON u.id = pri.unit_id
       LEFT JOIN product_batches pb ON pb.id = pri.batch_id
       WHERE pri.purchase_return_id = ?
       ORDER BY pri.id ASC;`,
      [returnId]
    );
    return rows.map((r) => ({
      id: Number(r.id),
      purchaseReturnId: Number(r.purchase_return_id),
      purchaseItemId: Number(r.purchase_item_id),
      productId: Number(r.product_id),
      productSku: r.product_sku,
      productNameAr: r.product_name_ar,
      batchId: r.batch_id === null ? null : Number(r.batch_id),
      batchNumber: r.batch_number,
      unitId: r.unit_id === null ? null : Number(r.unit_id),
      unitSymbolAr: r.unit_symbol_ar ?? r.base_unit_symbol_ar,
      baseUnitSymbolAr: r.base_unit_symbol_ar,
      conversionFactor: roundQty(Number(r.conversion_factor)),
      enteredQuantity: roundQty(Number(r.entered_quantity)),
      baseQuantity: roundQty(Number(r.base_quantity)),
      unitCostIqd: Number(r.unit_cost_iqd),
      lineTotalIqd: Number(r.line_total_iqd),
    }));
  }

  /**
   * Records a full or partial supplier payment, optionally linked to a specific confirmed invoice,
   * updating invoice payment status and posting a traceable debit entry to supplier ledger.
   */
  public recordPayment(
    input: CreateSupplierPaymentInput,
    actor: UserProfile
  ): SupplierPaymentRecord {
    return this.db.transaction(() => {
      const supplier = this.supplierRepo.findById(input.supplierId);
      if (!supplier) {
        throw new AuthServiceError('المورد غير موجود.', 404, 'SUPPLIER_NOT_FOUND');
      }

      const idempotencyKey = input.idempotencyKey?.trim() || null;
      if (idempotencyKey) {
        const dup = this.db.get<{ id: number }>(
          'SELECT id FROM supplier_payments WHERE idempotency_key = ? LIMIT 1;',
          [idempotencyKey]
        );
        if (dup) {
          throw new AuthServiceError(
            'تم تسجيل هذه الدفعة مسبقاً، تم منع الترحيل المالي المكرر.',
            409,
            'DUPLICATE_PAYMENT_POSTING'
          );
        }
      }

      let linkedInvoiceNumber: string | null = null;
      const now = new Date().toISOString();

      if (input.purchaseInvoiceId) {
        const invoice = this.getInvoiceDetail(input.purchaseInvoiceId);
        if (!invoice) {
          throw new AuthServiceError('فاتورة المشتريات غير موجودة.', 404, 'INVOICE_NOT_FOUND');
        }
        if (invoice.supplierId !== input.supplierId) {
          throw new AuthServiceError(
            'فاتورة المشتريات المحددة لا تتبع لهذا المورد.',
            400,
            'INVOICE_SUPPLIER_MISMATCH'
          );
        }
        if (invoice.lifecycleStatus !== 'posted') {
          throw new AuthServiceError(
            'لا يمكن تسجيل دفعة إلا على فاتورة مشتريات مؤكدة.',
            409,
            'INVOICE_NOT_CONFIRMED'
          );
        }
        if (input.amountIqd > invoice.balanceDueIqd) {
          throw new AuthServiceError(
            'مبلغ الدفعة يتجاوز الرصيد المتبقي على الفاتورة المحددة.',
            400,
            'PAYMENT_EXCEEDS_INVOICE_BALANCE'
          );
        }

        linkedInvoiceNumber = invoice.invoiceNumber;
        const nextPaid = invoice.paidIqd + input.amountIqd;
        const { paymentStatus, balanceDueIqd } = derivePaymentStatus(
          invoice.totalIqd,
          nextPaid,
          invoice.returnedTotalIqd
        );

        this.db.run(
          `UPDATE purchase_invoices
           SET paid_iqd = ?, balance_due_iqd = ?, payment_status = ?, updated_by = ?, updated_at = ?
           WHERE id = ?;`,
          [nextPaid, balanceDueIqd, paymentStatus, actor.id, now, invoice.id]
        );
      }

      const paymentNumber = this.sequenceRepo.next('supplier_payment', 'SPY', 6).formatted;

      const inserted = this.db.run(
        `INSERT INTO supplier_payments (
          payment_number, supplier_id, purchase_invoice_id, amount_iqd,
          payment_date, payment_method, reference_number, notes, status,
          idempotency_key, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?);`,
        [
          paymentNumber,
          input.supplierId,
          input.purchaseInvoiceId ?? null,
          input.amountIqd,
          input.paymentDate,
          input.paymentMethod,
          input.referenceNumber?.trim() || null,
          input.notes?.trim() || null,
          idempotencyKey,
          actor.id,
          now,
          now,
        ]
      );

      const paymentId = Number(inserted.lastInsertRowid);

      this.supplierRepo.postLedgerEntry({
        supplierId: input.supplierId,
        entryDate: input.paymentDate,
        entryType: 'supplier_payment',
        referenceNumber: paymentNumber,
        referenceType: 'supplier_payment',
        referenceId: paymentId,
        creditIqd: 0,
        debitIqd: input.amountIqd,
        descriptionAr: linkedInvoiceNumber
          ? `سند دفع ${paymentNumber} على الفاتورة ${linkedInvoiceNumber}`
          : `سند دفع ${paymentNumber} على حساب المورد`,
        actorId: actor.id,
      });

      return this.getPaymentById(paymentId)!;
    });
  }

  public listPayments(filters: SupplierPaymentFilters = {}): SupplierPaymentRecord[] {
    const clauses: string[] = [];
    const params: SqlParam[] = [];

    if (filters.supplierId) {
      clauses.push('sp.supplier_id = ?');
      params.push(filters.supplierId);
    }
    if (filters.purchaseInvoiceId) {
      clauses.push('sp.purchase_invoice_id = ?');
      params.push(filters.purchaseInvoiceId);
    }
    if (filters.fromDate?.trim()) {
      clauses.push('sp.payment_date >= ?');
      params.push(filters.fromDate.trim());
    }
    if (filters.toDate?.trim()) {
      clauses.push('sp.payment_date <= ?');
      params.push(filters.toDate.trim());
    }
    if (filters.search?.trim()) {
      const pattern = `%${filters.search.trim()}%`;
      clauses.push(
        `(sp.payment_number LIKE ? OR COALESCE(sp.reference_number, '') LIKE ? OR s.name_ar LIKE ? OR COALESCE(pi.invoice_number, '') LIKE ?)`
      );
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.all<SupplierPaymentRow>(
      `SELECT
        sp.*,
        s.name_ar AS supplier_name_ar,
        s.code AS supplier_code,
        pi.invoice_number AS purchase_invoice_number,
        u.full_name AS actor_name
       FROM supplier_payments sp
       INNER JOIN suppliers s ON s.id = sp.supplier_id
       LEFT JOIN purchase_invoices pi ON pi.id = sp.purchase_invoice_id
       LEFT JOIN users u ON u.id = sp.created_by
       ${whereSql}
       ORDER BY sp.payment_date DESC, sp.id DESC
       LIMIT 200;`,
      params
    );
    return rows.map((r) => this.mapPaymentRow(r));
  }

  public getPaymentById(id: number): SupplierPaymentRecord | null {
    const row = this.db.get<SupplierPaymentRow>(
      `SELECT
        sp.*,
        s.name_ar AS supplier_name_ar,
        s.code AS supplier_code,
        pi.invoice_number AS purchase_invoice_number,
        u.full_name AS actor_name
       FROM supplier_payments sp
       INNER JOIN suppliers s ON s.id = sp.supplier_id
       LEFT JOIN purchase_invoices pi ON pi.id = sp.purchase_invoice_id
       LEFT JOIN users u ON u.id = sp.created_by
       WHERE sp.id = ? LIMIT 1;`,
      [id]
    );
    return row ? this.mapPaymentRow(row) : null;
  }

  public getPurchaseSummaryReport(options?: {
    fromDate?: string;
    toDate?: string;
    supplierId?: number;
  }): PurchaseSummaryReport {
    const fromDate = options?.fromDate?.trim() || null;
    const toDate = options?.toDate?.trim() || null;
    const supplierId = options?.supplierId;

    const invClauses: string[] = [];
    const invParams: SqlParam[] = [];
    if (fromDate) {
      invClauses.push('invoice_date >= ?');
      invParams.push(fromDate);
    }
    if (toDate) {
      invClauses.push('invoice_date <= ?');
      invParams.push(toDate);
    }
    if (supplierId) {
      invClauses.push('supplier_id = ?');
      invParams.push(supplierId);
    }
    const invWhere = invClauses.length > 0 ? `WHERE ${invClauses.join(' AND ')}` : '';

    const countsRow = this.db.get<{
      confirmed_cnt: number;
      draft_cnt: number;
      cancelled_cnt: number;
      total_purchased: number;
      total_paid: number;
      total_outstanding: number;
    }>(
      `SELECT
        COALESCE(SUM(CASE WHEN status = 'posted' THEN 1 ELSE 0 END), 0) AS confirmed_cnt,
        COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS draft_cnt,
        COALESCE(SUM(CASE WHEN status = 'void' THEN 1 ELSE 0 END), 0) AS cancelled_cnt,
        COALESCE(SUM(CASE WHEN status = 'posted' THEN total_iqd ELSE 0 END), 0) AS total_purchased,
        COALESCE(SUM(CASE WHEN status = 'posted' THEN paid_iqd ELSE 0 END), 0) AS total_paid,
        COALESCE(SUM(CASE WHEN status = 'posted' THEN balance_due_iqd ELSE 0 END), 0) AS total_outstanding
       FROM purchase_invoices ${invWhere};`,
      invParams
    );

    const retClauses: string[] = ["status = 'posted'"];
    const retParams: SqlParam[] = [];
    if (fromDate) {
      retClauses.push('return_date >= ?');
      retParams.push(fromDate);
    }
    if (toDate) {
      retClauses.push('return_date <= ?');
      retParams.push(toDate);
    }
    if (supplierId) {
      retClauses.push('supplier_id = ?');
      retParams.push(supplierId);
    }
    const retRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(total_iqd), 0) AS total FROM purchase_returns WHERE ${retClauses.join(' AND ')};`,
      retParams
    );

    const payClauses: string[] = ["status = 'posted'"];
    const payParams: SqlParam[] = [];
    if (fromDate) {
      payClauses.push('payment_date >= ?');
      payParams.push(fromDate);
    }
    if (toDate) {
      payClauses.push('payment_date <= ?');
      payParams.push(toDate);
    }
    if (supplierId) {
      payClauses.push('supplier_id = ?');
      payParams.push(supplierId);
    }
    const payRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(amount_iqd), 0) AS total FROM supplier_payments WHERE ${payClauses.join(' AND ')};`,
      payParams
    );

    const supBalRow = this.db.get<{ total: number }>(
      supplierId
        ? 'SELECT COALESCE(SUM(current_balance_iqd), 0) AS total FROM suppliers WHERE id = ?;'
        : 'SELECT COALESCE(SUM(current_balance_iqd), 0) AS total FROM suppliers;',
      supplierId ? [supplierId] : []
    );

    const bySupplierRows = this.db.all<{
      supplier_id: number;
      supplier_code: string;
      supplier_name_ar: string;
      current_balance_iqd: number;
      invoices_count: number;
      total_purchases_iqd: number;
      total_returns_iqd: number;
      total_payments_iqd: number;
    }>(
      `SELECT
        s.id AS supplier_id,
        s.code AS supplier_code,
        s.name_ar AS supplier_name_ar,
        s.current_balance_iqd,
        COALESCE((
          SELECT COUNT(*) FROM purchase_invoices pi
          WHERE pi.supplier_id = s.id AND pi.status = 'posted'
            ${fromDate ? 'AND pi.invoice_date >= ?' : ''}
            ${toDate ? 'AND pi.invoice_date <= ?' : ''}
        ), 0) AS invoices_count,
        COALESCE((
          SELECT SUM(pi.total_iqd) FROM purchase_invoices pi
          WHERE pi.supplier_id = s.id AND pi.status = 'posted'
            ${fromDate ? 'AND pi.invoice_date >= ?' : ''}
            ${toDate ? 'AND pi.invoice_date <= ?' : ''}
        ), 0) AS total_purchases_iqd,
        COALESCE((
          SELECT SUM(pr.total_iqd) FROM purchase_returns pr
          WHERE pr.supplier_id = s.id AND pr.status = 'posted'
            ${fromDate ? 'AND pr.return_date >= ?' : ''}
            ${toDate ? 'AND pr.return_date <= ?' : ''}
        ), 0) AS total_returns_iqd,
        COALESCE((
          SELECT SUM(sp.amount_iqd) FROM supplier_payments sp
          WHERE sp.supplier_id = s.id AND sp.status = 'posted'
            ${fromDate ? 'AND sp.payment_date >= ?' : ''}
            ${toDate ? 'AND sp.payment_date <= ?' : ''}
        ), 0) AS total_payments_iqd
       FROM suppliers s
       ${supplierId ? 'WHERE s.id = ?' : ''}
       ORDER BY total_purchases_iqd DESC, s.current_balance_iqd DESC;`,
      [
        ...(fromDate ? [fromDate] : []),
        ...(toDate ? [toDate] : []),
        ...(fromDate ? [fromDate] : []),
        ...(toDate ? [toDate] : []),
        ...(fromDate ? [fromDate] : []),
        ...(toDate ? [toDate] : []),
        ...(fromDate ? [fromDate] : []),
        ...(toDate ? [toDate] : []),
        ...(supplierId ? [supplierId] : []),
      ]
    );

    const byDateClauses: string[] = ["status = 'posted'"];
    const byDateParams: SqlParam[] = [];
    if (fromDate) {
      byDateClauses.push('invoice_date >= ?');
      byDateParams.push(fromDate);
    }
    if (toDate) {
      byDateClauses.push('invoice_date <= ?');
      byDateParams.push(toDate);
    }
    if (supplierId) {
      byDateClauses.push('supplier_id = ?');
      byDateParams.push(supplierId);
    }

    const byDateRows = this.db.all<{
      date_iso: string;
      invoices_count: number;
      total_iqd: number;
      paid_iqd: number;
    }>(
      `SELECT
        invoice_date AS date_iso,
        COUNT(*) AS invoices_count,
        COALESCE(SUM(total_iqd), 0) AS total_iqd,
        COALESCE(SUM(paid_iqd), 0) AS paid_iqd
       FROM purchase_invoices
       WHERE ${byDateClauses.join(' AND ')}
       GROUP BY invoice_date
       ORDER BY invoice_date ASC
       LIMIT 60;`,
      byDateParams
    );

    return {
      fromDate,
      toDate,
      confirmedInvoicesCount: Number(countsRow?.confirmed_cnt ?? 0),
      draftInvoicesCount: Number(countsRow?.draft_cnt ?? 0),
      cancelledInvoicesCount: Number(countsRow?.cancelled_cnt ?? 0),
      totalPurchasedIqd: Number(countsRow?.total_purchased ?? 0),
      totalPaidIqd: Number(countsRow?.total_paid ?? 0),
      totalOutstandingInvoicesIqd: Number(countsRow?.total_outstanding ?? 0),
      totalSupplierBalanceIqd: Number(supBalRow?.total ?? 0),
      totalReturnsIqd: Number(retRow?.total ?? 0),
      totalPaymentsRecordedIqd: Number(payRow?.total ?? 0),
      bySupplier: bySupplierRows.map((r) => ({
        supplierId: Number(r.supplier_id),
        supplierCode: r.supplier_code,
        supplierNameAr: r.supplier_name_ar,
        invoicesCount: Number(r.invoices_count),
        totalPurchasesIqd: Number(r.total_purchases_iqd),
        totalReturnsIqd: Number(r.total_returns_iqd),
        totalPaymentsIqd: Number(r.total_payments_iqd),
        currentBalanceIqd: Number(r.current_balance_iqd),
      })),
      byDate: byDateRows.map((r) => ({
        dateIso: r.date_iso,
        invoicesCount: Number(r.invoices_count),
        totalIqd: Number(r.total_iqd),
        paidIqd: Number(r.paid_iqd),
      })),
    };
  }

  public getProductPurchasePriceHistory(options?: {
    productId?: number;
    supplierId?: number;
    search?: string;
    limit?: number;
  }): ProductPurchasePriceHistoryItem[] {
    const clauses: string[] = ["pi.status = 'posted'"];
    const params: SqlParam[] = [];

    if (options?.productId) {
      clauses.push('pii.product_id = ?');
      params.push(options.productId);
    }
    if (options?.supplierId) {
      clauses.push('pi.supplier_id = ?');
      params.push(options.supplierId);
    }
    if (options?.search?.trim()) {
      const pattern = `%${options.search.trim()}%`;
      clauses.push('(p.name_ar LIKE ? OR p.sku LIKE ? OR s.name_ar LIKE ? OR pi.invoice_number LIKE ?)');
      params.push(pattern, pattern, pattern, pattern);
    }

    const safeLimit = Math.max(1, Math.min(300, Math.trunc(options?.limit ?? 100)));
    params.push(safeLimit);

    const rows = this.db.all<{
      purchase_item_id: number;
      purchase_invoice_id: number;
      invoice_number: string;
      invoice_date: string;
      supplier_id: number;
      supplier_name_ar: string;
      product_id: number;
      product_sku: string;
      product_name_ar: string;
      unit_symbol_ar: string | null;
      base_unit_symbol_ar: string;
      quantity: number;
      base_quantity: number;
      unit_cost_iqd: number;
      effective_unit_cost_iqd: number;
      line_total_iqd: number;
      batch_number: string | null;
      expiry_date: string | null;
    }>(
      `SELECT
        pii.id AS purchase_item_id,
        pi.id AS purchase_invoice_id,
        pi.invoice_number,
        pi.invoice_date,
        pi.supplier_id,
        s.name_ar AS supplier_name_ar,
        pii.product_id,
        p.sku AS product_sku,
        p.name_ar AS product_name_ar,
        u.symbol_ar AS unit_symbol_ar,
        bu.symbol_ar AS base_unit_symbol_ar,
        pii.quantity,
        CASE WHEN pii.base_quantity > 0 THEN pii.base_quantity ELSE pii.quantity * pii.conversion_factor END AS base_quantity,
        pii.unit_cost_iqd,
        CASE WHEN pii.effective_unit_cost_iqd > 0 THEN pii.effective_unit_cost_iqd ELSE pii.unit_cost_iqd END AS effective_unit_cost_iqd,
        pii.line_total_iqd,
        pii.batch_number,
        pii.expiry_date
       FROM purchase_items pii
       INNER JOIN purchase_invoices pi ON pi.id = pii.purchase_invoice_id
       INNER JOIN suppliers s ON s.id = pi.supplier_id
       INNER JOIN products p ON p.id = pii.product_id
       INNER JOIN units bu ON bu.id = p.base_unit_id
       LEFT JOIN units u ON u.id = pii.unit_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY pi.invoice_date DESC, pii.id DESC
       LIMIT ?;`,
      params
    );

    return rows.map((r) => ({
      purchaseItemId: Number(r.purchase_item_id),
      purchaseInvoiceId: Number(r.purchase_invoice_id),
      invoiceNumber: r.invoice_number,
      invoiceDate: r.invoice_date,
      supplierId: Number(r.supplier_id),
      supplierNameAr: r.supplier_name_ar,
      productId: Number(r.product_id),
      productSku: r.product_sku,
      productNameAr: r.product_name_ar,
      unitSymbolAr: r.unit_symbol_ar ?? r.base_unit_symbol_ar,
      baseUnitSymbolAr: r.base_unit_symbol_ar,
      quantity: roundQty(Number(r.quantity)),
      baseQuantity: roundQty(Number(r.base_quantity)),
      unitCostIqd: Number(r.unit_cost_iqd),
      effectiveUnitCostIqd: Number(r.effective_unit_cost_iqd),
      lineTotalIqd: Number(r.line_total_iqd),
      batchNumber: r.batch_number,
      expiryDate: r.expiry_date,
    }));
  }
}
