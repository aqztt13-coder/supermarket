import type { UserProfile } from '../../shared/types/domain';
import type {
  SupplierDetailRecord,
  SupplierListItem,
  SupplierStatementResponse,
} from '../../shared/types/purchasing';
import { formatIQD } from '../../shared/utils/formatters';
import type {
  CreateSupplierInput,
  UpdateSupplierInput,
} from '../../shared/validation/purchasing.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { PurchaseRepository } from '../repositories/purchase.repository';
import {
  SupplierRepository,
  type SupplierListFilters,
} from '../repositories/supplier.repository';
import { assertPermission } from '../security/permissions';

export class SupplierService {
  private readonly supplierRepo: SupplierRepository;
  private readonly purchaseRepo: PurchaseRepository;
  private readonly auditRepo: AuditRepository;

  constructor(db: DatabaseAdapter) {
    this.supplierRepo = new SupplierRepository(db);
    this.purchaseRepo = new PurchaseRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  public listSuppliers(filters: SupplierListFilters = {}): SupplierListItem[] {
    return this.supplierRepo.list(filters);
  }

  public getSupplierDetail(id: number): SupplierDetailRecord | null {
    const supplier = this.supplierRepo.findById(id);
    if (!supplier) {
      return null;
    }

    const recentInvoices = this.purchaseRepo.listInvoices({ supplierId: id });
    const recentPayments = this.purchaseRepo.listPayments({ supplierId: id });
    const recentReturns = this.purchaseRepo.listReturns({ supplierId: id });
    const ledger = this.supplierRepo.listLedger(id, 150);

    return {
      ...supplier,
      recentInvoices,
      recentPayments,
      recentReturns,
      ledger,
    };
  }

  public createSupplier(input: CreateSupplierInput, actor: UserProfile): SupplierListItem {
    assertPermission(actor, 'suppliers.manage', 'ليست لديك صلاحية إضافة أو تعديل الموردين.');
    const created = this.supplierRepo.create(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'supplier.create',
      actionLabelAr: 'إضافة مورد جديد',
      moduleCode: 'purchasing',
      entityType: 'suppliers',
      entityId: String(created.id),
      summaryAr: `تمت إضافة المورد "${created.nameAr}" (${created.code}) برصيد افتتاحي ${formatIQD(created.openingBalanceIqd)}`,
      after: { nameAr: created.nameAr, code: created.code, openingBalanceIqd: created.openingBalanceIqd },
    });
    return created;
  }

  public updateSupplier(
    id: number,
    input: UpdateSupplierInput,
    actor: UserProfile
  ): SupplierListItem {
    assertPermission(actor, 'suppliers.manage', 'ليست لديك صلاحية تعديل بيانات الموردين.');
    const before = this.supplierRepo.findById(id);
    const updated = this.supplierRepo.update(id, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'supplier.update',
      actionLabelAr: 'تعديل بيانات مورد',
      moduleCode: 'purchasing',
      entityType: 'suppliers',
      entityId: String(updated.id),
      summaryAr: `تم تحديث بيانات المورد "${updated.nameAr}" (${updated.code})`,
      before: before ? { nameAr: before.nameAr, phone: before.phone, address: before.address } : null,
      after: { nameAr: updated.nameAr, phone: updated.phone, address: updated.address },
    });
    return updated;
  }

  public setSupplierArchived(
    id: number,
    archived: boolean,
    actor: UserProfile
  ): SupplierListItem {
    assertPermission(actor, 'suppliers.manage', 'ليست لديك صلاحية أرشفة أو استعادة الموردين.');
    const updated = this.supplierRepo.setArchived(id, archived, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: archived ? 'supplier.archive' : 'supplier.restore',
      actionLabelAr: archived ? 'أرشفة مورد' : 'استعادة مورد',
      moduleCode: 'purchasing',
      entityType: 'suppliers',
      entityId: String(updated.id),
      summaryAr: archived
        ? `تمت أرشفة المورد "${updated.nameAr}" (${updated.code})`
        : `تمت استعادة المورد "${updated.nameAr}" (${updated.code})`,
      before: { isActive: archived },
      after: { isActive: !archived },
    });
    return updated;
  }

  public getSupplierStatement(
    supplierId: number,
    options?: { fromDate?: string; toDate?: string }
  ): SupplierStatementResponse {
    return this.supplierRepo.getStatement(supplierId, options);
  }
}
