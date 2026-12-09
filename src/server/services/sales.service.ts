import type { UserProfile } from '../../shared/types/domain';
import type {
  CustomerSummaryRecord,
  PosBarcodeLookupResponse,
  PosBootstrapResponse,
  PosProductCard,
  SaleInvoiceDetail,
  SaleInvoiceSummary,
  SalesAnalyticsReport,
  SalesReturnRecord,
} from '../../shared/types/sales';
import { formatIQD } from '../../shared/utils/formatters';
import type {
  CancelSaleInput,
  CompleteSaleInput,
  CreateSalesReturnInput,
  QuickCustomerCreateInput,
  SaveDraftSaleInput,
} from '../../shared/validation/sales.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { CustomerRepository } from '../repositories/customer.repository';
import {
  SalesRepository,
  type ListSalesInvoicesFilters,
  type ListSalesReturnsFilters,
} from '../repositories/sales.repository';
import { assertPermission } from '../security/permissions';

export class SalesService {
  private readonly salesRepo: SalesRepository;
  private readonly customerRepo: CustomerRepository;
  private readonly auditRepo: AuditRepository;

  constructor(db: DatabaseAdapter) {
    this.salesRepo = new SalesRepository(db);
    this.customerRepo = new CustomerRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  public getPosBootstrap(actor: UserProfile): PosBootstrapResponse {
    return this.salesRepo.getPosBootstrap(actor);
  }

  public listPosProducts(options?: {
    search?: string;
    categoryId?: number;
    frequentOnly?: boolean;
    limit?: number;
  }): PosProductCard[] {
    return this.salesRepo.listPosProducts(options);
  }

  public scanBarcode(barcode: string): PosBarcodeLookupResponse {
    return this.salesRepo.scanBarcode(barcode);
  }

  public listCustomers(search?: string): CustomerSummaryRecord[] {
    return this.customerRepo.list({ search, activeOnly: true });
  }

  public quickCreateCustomer(
    input: QuickCustomerCreateInput,
    actor: UserProfile
  ): CustomerSummaryRecord {
    const customer = this.customerRepo.quickCreate(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'customer.quick_create',
      actionLabelAr: 'إضافة عميل جديد من نقطة البيع',
      entityType: 'customers',
      entityId: String(customer.id),
      summaryAr: `تم تسجيل العميل "${customer.nameAr}" برمز ${customer.code}`,
    });
    return customer;
  }

  public listHeldAndDraftInvoices(): SaleInvoiceSummary[] {
    return this.salesRepo.listHeldAndDraftInvoices();
  }

  public listInvoices(filters?: ListSalesInvoicesFilters): SaleInvoiceSummary[] {
    return this.salesRepo.listInvoices(filters);
  }

  public getInvoiceDetail(id: number, actor?: UserProfile): SaleInvoiceDetail | null {
    return this.salesRepo.getInvoiceDetail(id, actor);
  }

  private assertDiscountPermissionIfNeeded(
    input: { invoiceDiscountIqd?: number; items: Array<{ discountIqd?: number }> },
    actor: UserProfile
  ): void {
    const hasDiscount =
      (input.invoiceDiscountIqd ?? 0) > 0 ||
      input.items.some((item) => (item.discountIqd ?? 0) > 0);
    if (hasDiscount) {
      assertPermission(actor, 'pos.discount', 'ليست لديك صلاحية تطبيق خصومات على المبيعات.');
    }
  }

  public saveDraftOrHold(input: SaveDraftSaleInput, actor: UserProfile): SaleInvoiceDetail {
    assertPermission(actor, 'pos.operate', 'ليست لديك صلاحية تشغيل نقطة البيع.');
    this.assertDiscountPermissionIfNeeded(input, actor);
    const detail = this.salesRepo.saveDraftOrHold(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: input.isHeld ? 'pos.hold_invoice' : 'sales.save_draft',
      actionLabelAr: input.isHeld ? 'تعليق فاتورة بيع' : 'حفظ مسودة فاتورة بيع',
      moduleCode: 'sales',
      entityType: 'sales_invoices',
      entityId: String(detail.id),
      summaryAr: `${input.isHeld ? 'تم تعليق الفاتورة' : 'تم حفظ مسودة الفاتورة'} ${detail.invoiceNumber} بإجمالي ${formatIQD(detail.totalIqd)}`,
    });
    return detail;
  }

  public updateDraftOrHold(
    id: number,
    input: SaveDraftSaleInput,
    actor: UserProfile
  ): SaleInvoiceDetail {
    assertPermission(actor, 'pos.operate', 'ليست لديك صلاحية تشغيل نقطة البيع.');
    this.assertDiscountPermissionIfNeeded(input, actor);
    return this.salesRepo.updateDraftOrHold(id, input, actor);
  }

  public deleteDraftOrHold(id: number, actor: UserProfile): { ok: true } {
    assertPermission(actor, 'pos.operate', 'ليست لديك صلاحية حذف الفواتير المعلقة.');
    const res = this.salesRepo.deleteDraftOrHold(id);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'sales.delete_draft',
      actionLabelAr: 'حذف مسودة أو فاتورة معلقة',
      moduleCode: 'sales',
      entityType: 'sales_invoices',
      entityId: String(id),
      summaryAr: `تم حذف الفاتورة غير المكتملة ${res.deletedInvoiceNumber}`,
    });
    return { ok: true };
  }

  public completeSale(
    input: CompleteSaleInput,
    actor: UserProfile
  ): { invoice: SaleInvoiceDetail; deduplicated: boolean } {
    assertPermission(actor, 'pos.operate', 'ليست لديك صلاحية إتمام المبيعات في نقطة البيع.');
    this.assertDiscountPermissionIfNeeded(input, actor);
    const result = this.salesRepo.completeSale(input, actor);
    if (!result.deduplicated) {
      const totalDiscountIqd =
        result.invoice.lineDiscountTotalIqd + result.invoice.discountIqd;
      this.auditRepo.record({
        userId: actor.id,
        actorName: actor.fullName,
        actionCode: 'sales.complete',
        actionLabelAr: 'إتمام فاتورة مبيعات',
        moduleCode: 'sales',
        entityType: 'sales_invoices',
        entityId: String(result.invoice.id),
        summaryAr: `تم إتمام فاتورة المبيعات ${result.invoice.invoiceNumber} للعميل "${result.invoice.customerNameAr}" بإجمالي ${formatIQD(result.invoice.totalIqd)} (${result.invoice.paymentStatusLabelAr})`,
        after: {
          invoiceNumber: result.invoice.invoiceNumber,
          subtotalIqd: result.invoice.subtotalIqd,
          totalDiscountIqd,
          totalIqd: result.invoice.totalIqd,
          paidIqd: result.invoice.paidIqd,
        },
      });
      if (totalDiscountIqd > 0) {
        this.auditRepo.record({
          userId: actor.id,
          actorName: actor.fullName,
          actionCode: 'sales.discount_applied',
          actionLabelAr: 'تطبيق خصم على مبيعات',
          moduleCode: 'sales',
          entityType: 'sales_invoices',
          entityId: String(result.invoice.id),
          summaryAr: `تم تطبيق خصم بقيمة ${formatIQD(totalDiscountIqd)} على الفاتورة ${result.invoice.invoiceNumber}`,
          after: {
            invoiceNumber: result.invoice.invoiceNumber,
            totalDiscountIqd,
            finalTotalIqd: result.invoice.totalIqd,
          },
        });
      }
    }
    return result;
  }

  public cancelInvoice(
    id: number,
    input: CancelSaleInput,
    actor: UserProfile
  ): SaleInvoiceDetail {
    assertPermission(actor, 'sales.void', 'ليست لديك صلاحية إلغاء فواتير المبيعات.');
    const detail = this.salesRepo.cancelInvoice(id, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'sales.cancel_void',
      actionLabelAr: 'إلغاء وعكس فاتورة مبيعات',
      moduleCode: 'sales',
      entityType: 'sales_invoices',
      entityId: String(detail.id),
      summaryAr: `تم إلغاء وعكس الفاتورة ${detail.invoiceNumber} بإجمالي ${formatIQD(detail.totalIqd)} — السبب: ${input.reasonAr}`,
      before: { status: 'completed', totalIqd: detail.totalIqd },
      after: { status: 'void', reasonAr: input.reasonAr },
    });
    return detail;
  }

  public listReturns(filters?: ListSalesReturnsFilters): SalesReturnRecord[] {
    return this.salesRepo.listReturns(filters);
  }

  public getReturnById(id: number): SalesReturnRecord | null {
    return this.salesRepo.getReturnById(id);
  }

  public createSalesReturn(
    input: CreateSalesReturnInput,
    actor: UserProfile
  ): SalesReturnRecord {
    assertPermission(actor, 'returns.manage', 'ليست لديك صلاحية معالجة مرتجعات المبيعات.');
    const record = this.salesRepo.createSalesReturn(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'sales.return_create',
      actionLabelAr: 'إنشاء مرتجع مبيعات',
      moduleCode: 'sales',
      entityType: 'sales_returns',
      entityId: String(record.id),
      summaryAr: `تم تسجيل مرتجع المبيعات ${record.returnNumber} للفاتورة ${record.salesInvoiceNumber} بقيمة ${formatIQD(record.refundTotalIqd)} (${record.refundMethodLabelAr})`,
      after: {
        returnNumber: record.returnNumber,
        salesInvoiceNumber: record.salesInvoiceNumber,
        refundTotalIqd: record.refundTotalIqd,
        refundMethod: record.refundMethod,
      },
    });
    return record;
  }

  public getSalesAnalyticsReport(options?: {
    fromDate?: string;
    toDate?: string;
    cashierId?: number;
    categoryId?: number;
  }): SalesAnalyticsReport {
    return this.salesRepo.getSalesAnalyticsReport(options);
  }
}
