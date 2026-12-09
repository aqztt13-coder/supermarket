import type { UserProfile } from '../../shared/types/domain';
import type {
  ExpenseCategoryRecord,
  ExpensePaymentMethod,
  ExpenseRecord,
} from '../../shared/types/finance';
import { formatIQD } from '../../shared/utils/formatters';
import type {
  CreateExpenseCategoryInput,
  CreateExpenseInput,
  UpdateExpenseCategoryInput,
  VoidExpenseInput,
} from '../../shared/validation/finance.schema';
import type { DataPaths } from '../config/paths';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { ExpenseRepository } from '../repositories/expense.repository';
import { assertPermission } from '../security/permissions';
import { LocalMediaService } from './media.service';

export class ExpenseService {
  private readonly repo: ExpenseRepository;
  private readonly auditRepo: AuditRepository;
  private readonly mediaService: LocalMediaService;

  constructor(db: DatabaseAdapter, paths: DataPaths) {
    this.repo = new ExpenseRepository(db);
    this.auditRepo = new AuditRepository(db);
    this.mediaService = new LocalMediaService(paths);
  }

  public listCategories(includeInactive = false): ExpenseCategoryRecord[] {
    return this.repo.listCategories(includeInactive);
  }

  public createCategory(
    input: CreateExpenseCategoryInput,
    actor: UserProfile
  ): ExpenseCategoryRecord {
    assertPermission(actor, 'expenses.categories', 'ليست لديك صلاحية إدارة تصنيفات المصروفات.');
    const created = this.repo.createCategory(input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'expenses.category_create',
      actionLabelAr: 'إضافة تصنيف مصروفات مخصص',
      moduleCode: 'expenses',
      entityType: 'expense_categories',
      entityId: String(created.id),
      summaryAr: `تم إنشاء تصنيف المصروفات "${created.nameAr}"`,
      after: { nameAr: created.nameAr },
    });
    return created;
  }

  public updateCategory(
    id: number,
    input: UpdateExpenseCategoryInput,
    actor: UserProfile
  ): ExpenseCategoryRecord {
    assertPermission(actor, 'expenses.categories', 'ليست لديك صلاحية تعديل تصنيفات المصروفات.');
    const updated = this.repo.updateCategory(id, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'expenses.category_update',
      actionLabelAr: 'تعديل تصنيف مصروفات',
      moduleCode: 'expenses',
      entityType: 'expense_categories',
      entityId: String(updated.id),
      summaryAr: `تم تحديث تصنيف المصروفات "${updated.nameAr}"`,
      after: { nameAr: updated.nameAr, isActive: updated.isActive },
    });
    return updated;
  }

  public listExpenses(filters?: {
    search?: string;
    categoryId?: number;
    paymentMethod?: 'all' | ExpensePaymentMethod;
    status?: 'all' | 'posted' | 'void';
    fromDate?: string;
    toDate?: string;
    limit?: number;
  }): ExpenseRecord[] {
    return this.repo.listExpenses(filters);
  }

  public createExpense(input: CreateExpenseInput, actor: UserProfile): ExpenseRecord {
    assertPermission(
      actor,
      ['expenses.create', 'expenses.manage'],
      'ليست لديك صلاحية إضافة المصروفات.'
    );
    let savedAttachment: { filename: string; originalName: string; mimeType: string } | null = null;
    if (input.attachment) {
      savedAttachment = this.mediaService.saveExpenseAttachment({
        mimeType: input.attachment.mimeType,
        dataBase64: input.attachment.dataBase64,
        originalName: input.attachment.originalName,
      });
    }

    try {
      const created = this.repo.createExpense(input, actor, savedAttachment);
      this.auditRepo.record({
        userId: actor.id,
        actorName: actor.fullName,
        actionCode: 'expenses.create',
        actionLabelAr: 'تسجيل مصروف تشغيلي',
        moduleCode: 'expenses',
        entityType: 'expenses',
        entityId: String(created.id),
        summaryAr: `تم تسجيل المصروف ${created.expenseNumber} (${created.categoryNameAr}) بمبلغ ${formatIQD(created.amountIqd)} — ${created.paymentMethodLabelAr}`,
        after: {
          expenseNumber: created.expenseNumber,
          categoryNameAr: created.categoryNameAr,
          amountIqd: created.amountIqd,
          paymentMethod: created.paymentMethod,
        },
      });
      return created;
    } catch (err) {
      if (savedAttachment) {
        this.mediaService.deleteExpenseAttachment(savedAttachment.filename);
      }
      throw err;
    }
  }

  public voidExpense(id: number, input: VoidExpenseInput, actor: UserProfile): ExpenseRecord {
    assertPermission(
      actor,
      ['expenses.void', 'expenses.manage'],
      'ليست لديك صلاحية إلغاء المصروفات.'
    );
    const voided = this.repo.voidExpense(id, input, actor);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'expenses.void',
      actionLabelAr: 'إلغاء مصروف تشغيلي',
      moduleCode: 'expenses',
      entityType: 'expenses',
      entityId: String(voided.id),
      summaryAr: `تم إلغاء المصروف ${voided.expenseNumber} بمبلغ ${formatIQD(voided.amountIqd)} — السبب: ${input.reasonAr}`,
      before: { status: 'posted', amountIqd: voided.amountIqd },
      after: { status: 'void', reasonAr: input.reasonAr },
    });
    return voided;
  }

  public resolveAttachmentFile(filename: string): { fullPath: string; contentType: string } | null {
    return this.mediaService.resolveExpenseAttachmentFile(filename);
  }
}
