import type { UserProfile } from '../../shared/types/domain';
import {
  EXPENSE_PAYMENT_METHOD_LABELS_AR,
  type ExpenseCategoryRecord,
  type ExpensePaymentMethod,
  type ExpenseRecord,
} from '../../shared/types/finance';
import { DEFAULT_TIMEZONE } from '../../shared/utils/formatters';
import type {
  CreateExpenseCategoryInput,
  CreateExpenseInput,
  UpdateExpenseCategoryInput,
  VoidExpenseInput,
} from '../../shared/validation/finance.schema';
import type { DatabaseAdapter, SqlParam } from '../database/types';
import { AuthServiceError } from '../services/auth.service';
import { CashRegisterRepository } from './cashRegister.repository';
import { SequenceRepository } from './sequence.repository';

interface ExpenseCategoryRow {
  id: number;
  code: string | null;
  name_ar: string;
  description_ar: string | null;
  is_system: number;
  is_active: number;
  expenses_count: number;
  total_amount_iqd: number;
}

interface ExpenseRow {
  id: number;
  expense_number: string;
  category_id: number | null;
  category_name_ar: string;
  description_ar: string | null;
  amount_iqd: number;
  expense_date: string;
  cash_session_id: number | null;
  cash_session_number: string | null;
  payment_method: ExpensePaymentMethod;
  reference_number: string | null;
  notes: string | null;
  attachment_filename: string | null;
  attachment_original_name: string | null;
  attachment_mime_type: string | null;
  status: 'posted' | 'void';
  void_reason_ar: string | null;
  actor_name_snapshot: string | null;
  user_full_name: string | null;
  created_at: string;
}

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

export class ExpenseRepository {
  private readonly sequenceRepo: SequenceRepository;
  private readonly cashRegisterRepo: CashRegisterRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.sequenceRepo = new SequenceRepository(db);
    this.cashRegisterRepo = new CashRegisterRepository(db);
  }

  private mapCategoryRow(row: ExpenseCategoryRow): ExpenseCategoryRecord {
    return {
      id: Number(row.id),
      code: row.code,
      nameAr: row.name_ar,
      descriptionAr: row.description_ar,
      isSystem: Number(row.is_system) === 1,
      isActive: Number(row.is_active) === 1,
      expensesCount: Number(row.expenses_count ?? 0),
      totalAmountIqd: Number(row.total_amount_iqd ?? 0),
    };
  }

  private mapExpenseRow(row: ExpenseRow): ExpenseRecord {
    return {
      id: Number(row.id),
      expenseNumber: row.expense_number,
      categoryId: row.category_id !== null ? Number(row.category_id) : null,
      categoryNameAr: row.category_name_ar,
      descriptionAr: row.description_ar || row.notes || row.category_name_ar,
      amountIqd: Number(row.amount_iqd),
      expenseDate: row.expense_date,
      cashSessionId: row.cash_session_id !== null ? Number(row.cash_session_id) : null,
      cashSessionNumber: row.cash_session_number,
      paymentMethod: row.payment_method,
      paymentMethodLabelAr:
        EXPENSE_PAYMENT_METHOD_LABELS_AR[row.payment_method] ?? row.payment_method,
      referenceNumber: row.reference_number,
      notes: row.notes,
      attachmentUrl: row.attachment_filename
        ? `/api/expenses/attachments/${encodeURIComponent(row.attachment_filename)}`
        : null,
      attachmentOriginalName: row.attachment_original_name,
      attachmentMimeType: row.attachment_mime_type,
      status: row.status,
      voidReasonAr: row.void_reason_ar,
      actorNameAr: row.actor_name_snapshot || row.user_full_name || 'مستخدم النظام',
      createdAt: row.created_at,
    };
  }

  public listCategories(includeInactive = false): ExpenseCategoryRecord[] {
    const where = includeInactive ? '' : 'WHERE ec.is_active = 1';
    const rows = this.db.all<ExpenseCategoryRow>(
      `SELECT ec.id, ec.code, ec.name_ar, ec.description_ar, ec.is_system, ec.is_active,
              COALESCE((
                SELECT COUNT(*) FROM expenses e
                WHERE (e.category_id = ec.id OR (e.category_id IS NULL AND e.category_name_ar = ec.name_ar))
                  AND e.status = 'posted'
              ), 0) AS expenses_count,
              COALESCE((
                SELECT SUM(e.amount_iqd) FROM expenses e
                WHERE (e.category_id = ec.id OR (e.category_id IS NULL AND e.category_name_ar = ec.name_ar))
                  AND e.status = 'posted'
              ), 0) AS total_amount_iqd
       FROM expense_categories ec
       ${where}
       ORDER BY ec.is_system DESC, ec.id ASC;`
    );
    return rows.map((r) => this.mapCategoryRow(r));
  }

  public findCategoryById(id: number): ExpenseCategoryRecord | null {
    const row = this.db.get<ExpenseCategoryRow>(
      `SELECT ec.id, ec.code, ec.name_ar, ec.description_ar, ec.is_system, ec.is_active,
              COALESCE((
                SELECT COUNT(*) FROM expenses e WHERE e.category_id = ec.id AND e.status = 'posted'
              ), 0) AS expenses_count,
              COALESCE((
                SELECT SUM(e.amount_iqd) FROM expenses e WHERE e.category_id = ec.id AND e.status = 'posted'
              ), 0) AS total_amount_iqd
       FROM expense_categories ec
       WHERE ec.id = ? LIMIT 1;`,
      [id]
    );
    return row ? this.mapCategoryRow(row) : null;
  }

  public createCategory(
    input: CreateExpenseCategoryInput,
    actor: UserProfile
  ): ExpenseCategoryRecord {
    return this.db.transaction(() => {
      const dup = this.db.get<{ id: number }>(
        'SELECT id FROM expense_categories WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?)) LIMIT 1;',
        [input.nameAr]
      );
      if (dup) {
        throw new AuthServiceError(
          'يوجد تصنيف مصروفات بنفس الاسم مسبقاً.',
          409,
          'EXPENSE_CATEGORY_DUPLICATE'
        );
      }

      const now = new Date().toISOString();
      const res = this.db.run(
        `INSERT INTO expense_categories (
          code, name_ar, description_ar, is_system, is_active, created_by, updated_by, created_at, updated_at
        ) VALUES (NULL, ?, ?, 0, 1, ?, ?, ?, ?);`,
        [input.nameAr.trim(), input.descriptionAr ?? null, actor.id, actor.id, now, now]
      );
      return this.findCategoryById(Number(res.lastInsertRowid))!;
    });
  }

  public updateCategory(
    id: number,
    input: UpdateExpenseCategoryInput,
    actor: UserProfile
  ): ExpenseCategoryRecord {
    return this.db.transaction(() => {
      const existing = this.findCategoryById(id);
      if (!existing) {
        throw new AuthServiceError('تصنيف المصروف غير موجود.', 404, 'EXPENSE_CATEGORY_NOT_FOUND');
      }

      const dup = this.db.get<{ id: number }>(
        'SELECT id FROM expense_categories WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?)) AND id != ? LIMIT 1;',
        [input.nameAr, id]
      );
      if (dup) {
        throw new AuthServiceError(
          'يوجد تصنيف آخر بنفس الاسم.',
          409,
          'EXPENSE_CATEGORY_DUPLICATE'
        );
      }

      const nextActive =
        input.isActive !== undefined ? (existing.isSystem ? 1 : input.isActive ? 1 : 0) : existing.isActive ? 1 : 0;
      const now = new Date().toISOString();

      this.db.run(
        `UPDATE expense_categories
         SET name_ar = ?, description_ar = ?, is_active = ?, updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [input.nameAr.trim(), input.descriptionAr ?? null, nextActive, actor.id, now, id]
      );

      return this.findCategoryById(id)!;
    });
  }

  public getExpenseById(id: number): ExpenseRecord | null {
    const row = this.db.get<ExpenseRow>(
      `SELECT e.id, e.expense_number, e.category_id, e.category_name_ar, e.description_ar,
              e.amount_iqd, e.expense_date, e.cash_session_id,
              cs.session_number AS cash_session_number, e.payment_method,
              e.reference_number, e.notes, e.attachment_filename,
              e.attachment_original_name, e.attachment_mime_type,
              e.status, e.void_reason_ar, e.actor_name_snapshot,
              u.full_name AS user_full_name, e.created_at
       FROM expenses e
       LEFT JOIN cash_sessions cs ON cs.id = e.cash_session_id
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.id = ? LIMIT 1;`,
      [id]
    );
    return row ? this.mapExpenseRow(row) : null;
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
    const clauses: string[] = [];
    const params: SqlParam[] = [];

    if (filters?.status && filters.status !== 'all') {
      clauses.push('e.status = ?');
      params.push(filters.status);
    } else if (!filters?.status) {
      clauses.push("e.status = 'posted'");
    }

    if (filters?.categoryId) {
      clauses.push('e.category_id = ?');
      params.push(filters.categoryId);
    }
    if (filters?.paymentMethod && filters.paymentMethod !== 'all') {
      clauses.push('e.payment_method = ?');
      params.push(filters.paymentMethod);
    }
    if (filters?.fromDate) {
      clauses.push('e.expense_date >= ?');
      params.push(filters.fromDate);
    }
    if (filters?.toDate) {
      clauses.push('e.expense_date <= ?');
      params.push(filters.toDate);
    }
    if (filters?.search?.trim()) {
      const like = `%${filters.search.trim()}%`;
      clauses.push(
        '(e.expense_number LIKE ? OR e.category_name_ar LIKE ? OR COALESCE(e.description_ar, \'\') LIKE ? OR COALESCE(e.reference_number, \'\') LIKE ? OR COALESCE(e.notes, \'\') LIKE ?)'
      );
      params.push(like, like, like, like, like);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(300, Math.max(1, filters?.limit ?? 150));
    params.push(limit);

    const rows = this.db.all<ExpenseRow>(
      `SELECT e.id, e.expense_number, e.category_id, e.category_name_ar, e.description_ar,
              e.amount_iqd, e.expense_date, e.cash_session_id,
              cs.session_number AS cash_session_number, e.payment_method,
              e.reference_number, e.notes, e.attachment_filename,
              e.attachment_original_name, e.attachment_mime_type,
              e.status, e.void_reason_ar, e.actor_name_snapshot,
              u.full_name AS user_full_name, e.created_at
       FROM expenses e
       LEFT JOIN cash_sessions cs ON cs.id = e.cash_session_id
       LEFT JOIN users u ON u.id = e.created_by
       ${where}
       ORDER BY e.expense_date DESC, e.id DESC
       LIMIT ?;`,
      params
    );

    return rows.map((r) => this.mapExpenseRow(r));
  }

  /**
   * Records an operating expense inside ONE SQLite transaction.
   * Strictly separate from inventory purchases.
   * Deducts from active open cash session ONLY when paymentMethod === 'cash'.
   */
  public createExpense(
    input: CreateExpenseInput,
    actor: UserProfile,
    savedAttachment?: { filename: string; originalName: string; mimeType: string } | null
  ): ExpenseRecord {
    return this.db.transaction(() => {
      const category = this.findCategoryById(input.categoryId);
      if (!category || !category.isActive) {
        throw new AuthServiceError(
          'تصنيف المصروف المحدد غير موجود أو مؤرشف.',
          404,
          'EXPENSE_CATEGORY_NOT_FOUND'
        );
      }

      const amount = Math.max(0, Math.trunc(input.amountIqd));
      const expenseDate = input.expenseDate || todayBaghdadIso();
      const now = new Date().toISOString();
      const expenseNumber = this.sequenceRepo.next('expense', 'EXP', 6).formatted;

      const openCashSessionId =
        input.paymentMethod === 'cash'
          ? this.cashRegisterRepo.findActiveOpenSessionId(actor.id)
          : null;

      const res = this.db.run(
        `INSERT INTO expenses (
          expense_number, category_id, category_name_ar, description_ar,
          amount_iqd, expense_date, cash_session_id, payment_method,
          reference_number, notes, attachment_filename, attachment_original_name,
          attachment_mime_type, status, created_by, updated_by, actor_name_snapshot,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?);`,
        [
          expenseNumber,
          category.id,
          category.nameAr,
          input.descriptionAr.trim(),
          amount,
          expenseDate,
          openCashSessionId,
          input.paymentMethod,
          input.referenceNumber ?? null,
          input.notes ?? null,
          savedAttachment?.filename ?? null,
          savedAttachment?.originalName ?? null,
          savedAttachment?.mimeType ?? null,
          actor.id,
          actor.id,
          actor.fullName,
          now,
          now,
        ]
      );

      const expenseId = Number(res.lastInsertRowid);

      if (input.paymentMethod === 'cash' && openCashSessionId) {
        this.cashRegisterRepo.postMovementToOpenSession(
          {
            cashSessionId: openCashSessionId,
            movementType: 'expense',
            amountIqd: amount,
            referenceType: 'expense',
            referenceId: expenseId,
            referenceNumber: expenseNumber,
            notes: `مصروف تشغيلي (${category.nameAr}): ${input.descriptionAr.trim()}`,
          },
          actor
        );
      }

      return this.getExpenseById(expenseId)!;
    });
  }

  public voidExpense(id: number, input: VoidExpenseInput, actor: UserProfile): ExpenseRecord {
    return this.db.transaction(() => {
      const existing = this.getExpenseById(id);
      if (!existing) {
        throw new AuthServiceError('المصروف المحدد غير موجود.', 404, 'EXPENSE_NOT_FOUND');
      }
      if (existing.status === 'void') {
        throw new AuthServiceError('تم إلغاء هذا المصروف مسبقاً.', 409, 'EXPENSE_ALREADY_VOID');
      }

      const now = new Date().toISOString();
      this.db.run(
        `UPDATE expenses
         SET status = 'void', voided_at = ?, voided_by = ?, void_reason_ar = ?, updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [now, actor.id, input.reasonAr.trim(), actor.id, now, id]
      );

      // If this was a cash expense in a STILL-OPEN session, restore physical cash drawer
      if (existing.paymentMethod === 'cash' && existing.cashSessionId) {
        const sessionCheck = this.db.get<{ status: string }>(
          'SELECT status FROM cash_sessions WHERE id = ? LIMIT 1;',
          [existing.cashSessionId]
        );
        if (sessionCheck?.status === 'open') {
          this.cashRegisterRepo.postMovementToOpenSession(
            {
              cashSessionId: existing.cashSessionId,
              movementType: 'in',
              amountIqd: existing.amountIqd,
              referenceType: 'expense_void',
              referenceId: existing.id,
              referenceNumber: existing.expenseNumber,
              notes: `عكس إلغاء مصروف نقدي ${existing.expenseNumber} — ${input.reasonAr.trim()}`,
            },
            actor
          );
        }
      }

      return this.getExpenseById(id)!;
    });
  }
}
