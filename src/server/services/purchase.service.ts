import type { UserProfile } from '../../shared/types/domain';
import {
  PURCHASE_RETURN_SETTLEMENT_LABELS_AR,
  SUPPLIER_PAYMENT_METHOD_LABELS_AR,
  type ProductPurchasePriceHistoryItem,
  type PurchaseInvoiceDetailRecord,
  type PurchaseInvoiceListItem,
  type PurchaseReturnRecord,
  type PurchaseSummaryReport,
  type SupplierPaymentRecord,
} from '../../shared/types/purchasing';
import { formatIQD } from '../../shared/utils/formatters';
import type {
  CancelPurchaseInvoiceInput,
  ConfirmPurchaseInvoiceInput,
  CreatePurchaseReturnInput,
  CreateSupplierPaymentInput,
  SavePurchaseInvoiceInput,
} from '../../shared/validation/purchasing.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import {
  PurchaseRepository,
  type PurchaseInvoiceFilters,
  type PurchaseReturnFilters,
  type SupplierPaymentFilters,
} from '../repositories/purchase.repository';
import { assertPermission } from '../security/permissions';

export class PurchaseService {
  private readonly purchaseRepo: PurchaseRepository;
  private readonly auditRepo: AuditRepository;

  constructor(db: DatabaseAdapter) {
    this.purchaseRepo = new PurchaseRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  public listInvoices(filters: PurchaseInvoiceFilters = {}): PurchaseInvoiceListItem[] {
    return this.purchaseRepo.listInvoices(filters);
  }

  public getInvoiceDetail(id: number): PurchaseInvoiceDetailRecord | null {
    return this.purchaseRepo.getInvoiceDetail(id);
  }

  public createInvoice(
    input: SavePurchaseInvoiceInput,
    actor: UserProfile
  ): PurchaseInvoiceDetailRecord {
    assertPermission(actor, 'purchases.create', 'ليست لديك صلاحية إنشاء فواتير المشتريات.');
    if (input.confirmImmediately) {
      assertPermission(actor, 'purchases.confirm', 'ليست لديك صلاحية تأكيد فواتير المشتريات.');
    }
    const created = this.purchaseRepo.createInvoice(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode:
        created.lifecycleStatus === 'posted'
          ? 'purchase.invoice_create_confirm'
          : 'purchase.invoice_create_draft',
      actionLabelAr:
        created.lifecycleStatus === 'posted'
          ? 'إنشاء وتأكيد فاتورة مشتريات'
          : 'إنشاء مسودة فاتورة مشتريات',
      moduleCode: 'purchasing',
      entityType: 'purchase_invoices',
      entityId: String(created.id),
      summaryAr: `${
        created.lifecycleStatus === 'posted' ? 'تأكيد' : 'حفظ مسودة'
      } فاتورة المشتريات (${created.invoiceNumber}) للمورد "${created.supplierNameAr}" بقيمة ${formatIQD(created.totalIqd)}`,
      after: {
        invoiceNumber: created.invoiceNumber,
        lifecycleStatus: created.lifecycleStatus,
        totalIqd: created.totalIqd,
        paidIqd: created.paidIqd,
      },
    });
    return created;
  }

  public updateDraftInvoice(
    id: number,
    input: SavePurchaseInvoiceInput,
    actor: UserProfile
  ): PurchaseInvoiceDetailRecord {
    assertPermission(actor, 'purchases.create', 'ليست لديك صلاحية تعديل فواتير المشتريات.');
    if (input.confirmImmediately) {
      assertPermission(actor, 'purchases.confirm', 'ليست لديك صلاحية تأكيد فواتير المشتريات.');
    }
    const updated = this.purchaseRepo.updateDraftInvoice(id, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode:
        updated.lifecycleStatus === 'posted'
          ? 'purchase.invoice_update_confirm'
          : 'purchase.invoice_update_draft',
      actionLabelAr:
        updated.lifecycleStatus === 'posted'
          ? 'تعديل وتأكيد فاتورة مشتريات'
          : 'تعديل مسودة فاتورة مشتريات',
      moduleCode: 'purchasing',
      entityType: 'purchase_invoices',
      entityId: String(updated.id),
      summaryAr: `تحديث فاتورة المشتريات (${updated.invoiceNumber}) بقيمة ${formatIQD(updated.totalIqd)}`,
      after: {
        invoiceNumber: updated.invoiceNumber,
        lifecycleStatus: updated.lifecycleStatus,
        totalIqd: updated.totalIqd,
      },
    });
    return updated;
  }

  public deleteDraftInvoice(id: number, actor: UserProfile): void {
    assertPermission(actor, 'purchases.create', 'ليست لديك صلاحية حذف مسودات المشتريات.');
    const existing = this.purchaseRepo.getInvoiceDetail(id);
    this.purchaseRepo.deleteDraftInvoice(id);
    if (existing) {
      this.auditRepo.record({
        userId: actor.id,
        actorName: actor.fullName,
        actionCode: 'purchase.invoice_delete_draft',
        actionLabelAr: 'حذف مسودة فاتورة مشتريات',
        moduleCode: 'purchasing',
        entityType: 'purchase_invoices',
        entityId: String(id),
        summaryAr: `تم حذف مسودة فاتورة المشتريات (${existing.invoiceNumber})`,
        before: { invoiceNumber: existing.invoiceNumber, totalIqd: existing.totalIqd },
      });
    }
  }

  public confirmInvoice(
    id: number,
    input: ConfirmPurchaseInvoiceInput,
    actor: UserProfile
  ): PurchaseInvoiceDetailRecord {
    assertPermission(actor, 'purchases.confirm', 'ليست لديك صلاحية تأكيد فواتير المشتريات.');
    const confirmed = this.purchaseRepo.confirmInvoice(id, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'purchase.invoice_confirm',
      actionLabelAr: 'تأكيد فاتورة مشتريات',
      moduleCode: 'purchasing',
      entityType: 'purchase_invoices',
      entityId: String(confirmed.id),
      summaryAr: `تأكيد فاتورة المشتريات (${confirmed.invoiceNumber}) للمورد "${confirmed.supplierNameAr}" بقيمة ${formatIQD(confirmed.totalIqd)} ومدفوع ${formatIQD(confirmed.paidIqd)}`,
      before: { lifecycleStatus: 'draft' },
      after: {
        lifecycleStatus: confirmed.lifecycleStatus,
        totalIqd: confirmed.totalIqd,
        paidIqd: confirmed.paidIqd,
      },
    });
    return confirmed;
  }

  public cancelInvoice(
    id: number,
    input: CancelPurchaseInvoiceInput,
    actor: UserProfile
  ): PurchaseInvoiceDetailRecord {
    assertPermission(actor, 'purchases.cancel', 'ليست لديك صلاحية إلغاء فواتير المشتريات.');
    const cancelled = this.purchaseRepo.cancelInvoice(id, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'purchase.invoice_cancel',
      actionLabelAr: 'إلغاء وعكس فاتورة مشتريات',
      moduleCode: 'purchasing',
      entityType: 'purchase_invoices',
      entityId: String(cancelled.id),
      summaryAr: `إلغاء وعكس فاتورة المشتريات (${cancelled.invoiceNumber}) للمورد "${cancelled.supplierNameAr}" — السبب: ${input.reasonAr}`,
      before: { lifecycleStatus: 'posted', totalIqd: cancelled.totalIqd },
      after: { lifecycleStatus: 'cancelled', reasonAr: input.reasonAr },
    });
    return cancelled;
  }

  public listReturns(filters: PurchaseReturnFilters = {}): PurchaseReturnRecord[] {
    return this.purchaseRepo.listReturns(filters);
  }

  public getReturnById(id: number): PurchaseReturnRecord | null {
    return this.purchaseRepo.getReturnById(id);
  }

  public createPurchaseReturn(
    input: CreatePurchaseReturnInput,
    actor: UserProfile
  ): PurchaseReturnRecord {
    assertPermission(actor, 'purchases.return', 'ليست لديك صلاحية معالجة مرتجعات المشتريات.');
    const created = this.purchaseRepo.createPurchaseReturn(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'purchase.return_create',
      actionLabelAr: 'إنشاء مرتجع مشتريات',
      moduleCode: 'purchasing',
      entityType: 'purchase_returns',
      entityId: String(created.id),
      summaryAr: `مرتجع مشتريات (${created.returnNumber}) على الفاتورة (${created.purchaseInvoiceNumber}) بقيمة ${formatIQD(created.totalIqd)} — ${PURCHASE_RETURN_SETTLEMENT_LABELS_AR[created.settlementType]}`,
      after: {
        returnNumber: created.returnNumber,
        totalIqd: created.totalIqd,
        settlementType: created.settlementType,
      },
    });
    return created;
  }

  public listPayments(filters: SupplierPaymentFilters = {}): SupplierPaymentRecord[] {
    return this.purchaseRepo.listPayments(filters);
  }

  public getPaymentById(id: number): SupplierPaymentRecord | null {
    return this.purchaseRepo.getPaymentById(id);
  }

  public recordPayment(
    input: CreateSupplierPaymentInput,
    actor: UserProfile
  ): SupplierPaymentRecord {
    assertPermission(actor, 'suppliers.payment', 'ليست لديك صلاحية تسجيل دفعات للموردين.');
    const created = this.purchaseRepo.recordPayment(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'supplier.payment_record',
      actionLabelAr: 'تسجيل دفعة لمورد',
      moduleCode: 'purchasing',
      entityType: 'supplier_payments',
      entityId: String(created.id),
      summaryAr: `سند دفع (${created.paymentNumber}) للمورد "${created.supplierNameAr}" بمبلغ ${formatIQD(created.amountIqd)} (${SUPPLIER_PAYMENT_METHOD_LABELS_AR[created.paymentMethod]})`,
      after: {
        paymentNumber: created.paymentNumber,
        amountIqd: created.amountIqd,
        paymentMethod: created.paymentMethod,
      },
    });
    return created;
  }

  public getSummaryReport(options?: {
    fromDate?: string;
    toDate?: string;
    supplierId?: number;
  }): PurchaseSummaryReport {
    return this.purchaseRepo.getPurchaseSummaryReport(options);
  }

  public getProductPriceHistory(options?: {
    productId?: number;
    supplierId?: number;
    search?: string;
    limit?: number;
  }): ProductPurchasePriceHistoryItem[] {
    return this.purchaseRepo.getProductPurchasePriceHistory(options);
  }
}
