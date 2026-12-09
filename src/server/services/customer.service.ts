import type { UserProfile } from '../../shared/types/domain';
import type {
  CustomerDetailRecord,
  CustomerListRecord,
  CustomerReceiptMethod,
  CustomerReceiptRecord,
  CustomerStatementResponse,
} from '../../shared/types/finance';
import { formatIQD } from '../../shared/utils/formatters';
import type {
  CreateCustomerInput,
  CreateCustomerReceiptInput,
  UpdateCustomerInput,
} from '../../shared/validation/finance.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { CustomerRepository } from '../repositories/customer.repository';
import { assertPermission } from '../security/permissions';

export class CustomerService {
  private readonly repo: CustomerRepository;
  private readonly auditRepo: AuditRepository;

  constructor(db: DatabaseAdapter) {
    this.repo = new CustomerRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  public listCustomers(filters?: {
    search?: string;
    status?: 'active' | 'archived' | 'all';
    onlyWithBalance?: boolean;
  }): CustomerListRecord[] {
    return this.repo.listDetailed(filters);
  }

  public getCustomerDetail(id: number): CustomerDetailRecord | null {
    return this.repo.getDetail(id);
  }

  public createCustomer(input: CreateCustomerInput, actor: UserProfile): CustomerListRecord {
    assertPermission(actor, 'customers.manage', 'ليست لديك صلاحية تسجيل عملاء جدد.');
    const created = this.repo.createFull(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'customer.create',
      actionLabelAr: 'تسجيل عميل جديد',
      moduleCode: 'customers',
      entityType: 'customers',
      entityId: String(created.id),
      summaryAr: `تم تسجيل العميل "${created.nameAr}" (${created.code}) بحد ائتماني ${formatIQD(created.creditLimitIqd)} ورصيد افتتاحي ${formatIQD(created.openingBalanceIqd)}`,
      after: {
        nameAr: created.nameAr,
        creditLimitIqd: created.creditLimitIqd,
        openingBalanceIqd: created.openingBalanceIqd,
      },
    });
    return created;
  }

  public updateCustomer(
    id: number,
    input: UpdateCustomerInput,
    actor: UserProfile
  ): CustomerListRecord {
    assertPermission(actor, 'customers.manage', 'ليست لديك صلاحية تعديل بيانات العملاء.');
    const before = this.repo.getDetail(id);
    const updated = this.repo.update(id, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'customer.update',
      actionLabelAr: 'تحديث بيانات عميل',
      moduleCode: 'customers',
      entityType: 'customers',
      entityId: String(updated.id),
      summaryAr: `تم تحديث بيانات العميل "${updated.nameAr}" (${updated.code})`,
      before: before
        ? { nameAr: before.nameAr, phone: before.phone, creditLimitIqd: before.creditLimitIqd }
        : null,
      after: {
        nameAr: updated.nameAr,
        phone: updated.phone,
        creditLimitIqd: updated.creditLimitIqd,
      },
    });
    return updated;
  }

  public setCustomerArchived(
    id: number,
    archived: boolean,
    actor: UserProfile
  ): CustomerListRecord {
    assertPermission(actor, 'customers.manage', 'ليست لديك صلاحية أرشفة أو استعادة العملاء.');
    const updated = this.repo.setArchived(id, archived, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: archived ? 'customer.archive' : 'customer.restore',
      actionLabelAr: archived ? 'أرشفة عميل' : 'استعادة عميل مؤرشف',
      moduleCode: 'customers',
      entityType: 'customers',
      entityId: String(updated.id),
      summaryAr: `${archived ? 'تم أرشفة' : 'تم استعادة'} العميل "${updated.nameAr}" (${updated.code})`,
      before: { isActive: archived },
      after: { isActive: !archived },
    });
    return updated;
  }

  public getStatement(
    customerId: number,
    options?: { fromDate?: string; toDate?: string }
  ): CustomerStatementResponse {
    return this.repo.getStatement(customerId, options);
  }

  public listReceipts(filters?: {
    customerId?: number;
    paymentMethod?: 'all' | CustomerReceiptMethod;
    fromDate?: string;
    toDate?: string;
    limit?: number;
  }): CustomerReceiptRecord[] {
    return this.repo.listReceipts(filters);
  }

  public getReceiptById(receiptId: number): CustomerReceiptRecord | null {
    return this.repo.getReceiptById(receiptId);
  }

  public recordReceipt(
    input: CreateCustomerReceiptInput,
    actor: UserProfile
  ): { receipt: CustomerReceiptRecord; deduplicated: boolean } {
    assertPermission(actor, 'customers.payment', 'ليست لديك صلاحية استلام دفعات العملاء.');
    const result = this.repo.recordReceipt(input, actor);
    if (!result.deduplicated) {
      this.auditRepo.record({
        userId: actor.id,
        actorName: actor.fullName,
        actionCode: 'customer.receipt_create',
        actionLabelAr: 'تسجيل سند قبض من عميل',
        moduleCode: 'customers',
        entityType: 'customer_receipts',
        entityId: String(result.receipt.id),
        summaryAr: `تم تسجيل سند القبض ${result.receipt.receiptNumber} من العميل "${result.receipt.customerNameAr}" بمبلغ ${formatIQD(result.receipt.amountIqd)} (${result.receipt.paymentMethodLabelAr})`,
        after: {
          receiptNumber: result.receipt.receiptNumber,
          amountIqd: result.receipt.amountIqd,
          paymentMethod: result.receipt.paymentMethod,
        },
      });
    }
    return result;
  }
}
