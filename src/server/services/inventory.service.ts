import {
  MOVEMENT_TYPE_LABELS_AR,
  type InventoryAlertsResponse,
  type InventoryOverviewResponse,
  type ProductBatchRecord,
  type StockCountDetailRecord,
  type StockCountRecord,
  type StockMovementRecord,
  type StockMovementType,
} from '../../shared/types/catalog';
import type { UserProfile } from '../../shared/types/domain';
import type {
  ApproveStockCountInput,
  CreateStockCountInput,
  StockMovementInput,
  UpdateStockCountItemsInput,
} from '../../shared/validation/catalog.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { InventoryRepository } from '../repositories/inventory.repository';
import { assertPermission } from '../security/permissions';

export class InventoryService {
  private readonly inventoryRepo: InventoryRepository;
  private readonly auditRepo: AuditRepository;

  constructor(db: DatabaseAdapter) {
    this.inventoryRepo = new InventoryRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  public getOverview(): InventoryOverviewResponse {
    return this.inventoryRepo.getOverview();
  }

  public getAlerts(): InventoryAlertsResponse {
    return this.inventoryRepo.getAlerts();
  }

  public listBatches(options?: {
    productId?: number;
    filter?: 'all' | 'active' | 'expiring_soon' | 'expired' | 'depleted';
    search?: string;
  }): ProductBatchRecord[] {
    return this.inventoryRepo.listBatches(options);
  }

  public listMovements(options?: {
    productId?: number;
    movementType?: StockMovementType | 'all';
    search?: string;
    limit?: number;
  }): StockMovementRecord[] {
    return this.inventoryRepo.listMovements(options);
  }

  public recordStockMovement(
    input: StockMovementInput,
    actor: UserProfile
  ): StockMovementRecord[] {
    assertPermission(actor, 'inventory.adjust', 'ليست لديك صلاحية تعديل أو تسوية المخزون.');
    const movements = this.inventoryRepo.applyStockMutation(input, actor);
    const first = movements[0];
    if (first) {
      this.auditRepo.record({
        userId: actor.id,
        actorName: actor.fullName,
        actionCode: `inventory.${input.movementType}`,
        actionLabelAr: MOVEMENT_TYPE_LABELS_AR[input.movementType],
        moduleCode: 'inventory',
        entityType: 'products',
        entityId: String(input.productId),
        summaryAr: `${MOVEMENT_TYPE_LABELS_AR[input.movementType]} للمنتج "${first.productNameAr}" بكمية ${input.quantity} ${first.unitSymbolAr ?? ''}`,
        before: {
          quantityBefore: Number((first.quantityAfter - first.quantityDelta).toFixed(4)),
        },
        after: {
          movementType: input.movementType,
          quantityDelta: first.quantityDelta,
          quantityAfter: first.quantityAfter,
          reasonAr: input.reasonAr ?? null,
        },
      });
    }
    return movements;
  }

  public listStockCounts(): StockCountRecord[] {
    return this.inventoryRepo.listStockCounts();
  }

  public getStockCountDetail(id: number): StockCountDetailRecord | null {
    return this.inventoryRepo.getStockCountDetail(id);
  }

  public createStockCount(input: CreateStockCountInput, actor: UserProfile): StockCountDetailRecord {
    assertPermission(actor, 'inventory.adjust', 'ليست لديك صلاحية إنشاء جلسات الجرد المخزني.');
    const created = this.inventoryRepo.createStockCount(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'inventory.count_create',
      actionLabelAr: 'بدء جرد مخزني',
      moduleCode: 'inventory',
      entityType: 'stock_counts',
      entityId: String(created.id),
      summaryAr: `تم إنشاء جلسة جرد مخزني جديدة (${created.countNumber}) لعدد ${created.itemsCount} صنف`,
      after: { countNumber: created.countNumber, itemsCount: created.itemsCount },
    });
    return created;
  }

  public updateStockCountItems(
    id: number,
    input: UpdateStockCountItemsInput
  ): StockCountDetailRecord {
    return this.inventoryRepo.updateStockCountItems(id, input);
  }

  public approveStockCount(
    id: number,
    input: ApproveStockCountInput,
    actor: UserProfile
  ): StockCountDetailRecord {
    assertPermission(actor, 'inventory.adjust', 'ليست لديك صلاحية اعتماد وتسوية الجرد المخزني.');
    const approved = this.inventoryRepo.approveStockCount(id, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'inventory.count_approve',
      actionLabelAr: 'اعتماد جرد مخزني',
      moduleCode: 'inventory',
      entityType: 'stock_counts',
      entityId: String(approved.id),
      summaryAr: `تم اعتماد جلسة الجرد (${approved.countNumber}) وتسوية ${approved.varianceItemsCount} صنف بفارق`,
      after: {
        countNumber: approved.countNumber,
        varianceItemsCount: approved.varianceItemsCount,
      },
    });
    return approved;
  }
}
