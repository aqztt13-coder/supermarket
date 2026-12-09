import type { UserProfile } from '../../shared/types/domain';
import {
  CASH_MOVEMENT_TYPE_LABELS_AR,
  type CashMovementRecord,
  type CashMovementType,
  type CashRegisterOverviewResponse,
  type CashSessionDetail,
  type CashSessionSummary,
} from '../../shared/types/finance';
import { calculateCashReconciliation } from '../../shared/utils/financeMath';
import type {
  CloseCashSessionInput,
  CreateCashMovementInput,
  OpenCashSessionInput,
  ReopenCashSessionInput,
} from '../../shared/validation/finance.schema';
import type { DatabaseAdapter, SqlParam } from '../database/types';
import { AuthServiceError } from '../services/auth.service';
import { SequenceRepository } from './sequence.repository';

interface CashSessionRow {
  id: number;
  session_number: string;
  opened_by: number;
  opened_by_name: string | null;
  cashier_name_snapshot: string | null;
  closed_by: number | null;
  closed_by_name: string | null;
  reopened_by: number | null;
  reopened_by_name: string | null;
  status: 'open' | 'closed';
  opening_balance_iqd: number;
  expected_closing_iqd: number;
  actual_closing_iqd: number | null;
  variance_iqd: number | null;
  notes: string | null;
  closing_notes: string | null;
  opened_at: string;
  closed_at: string | null;
  reopened_at: string | null;
  reopen_reason: string | null;
  reopen_count: number;
}

interface CashMovementRow {
  id: number;
  cash_session_id: number;
  session_number: string;
  movement_type: CashMovementType;
  amount_iqd: number;
  reference_type: string | null;
  reference_id: number | null;
  reference_number: string | null;
  notes: string | null;
  actor_name_snapshot: string | null;
  user_full_name: string | null;
  created_at: string;
}

const INFLOW_TYPES = new Set<CashMovementType>(['sale', 'customer_receipt', 'in']);

export class CashRegisterRepository {
  private readonly sequenceRepo: SequenceRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.sequenceRepo = new SequenceRepository(db);
  }

  public canUserWithdraw(actor: UserProfile): boolean {
    return (
      actor.roleCode === 'admin' ||
      actor.roleCode === 'manager' ||
      actor.permissions.includes('cash.withdraw')
    );
  }

  public canUserReopen(actor: UserProfile): boolean {
    return (
      actor.roleCode === 'admin' ||
      actor.roleCode === 'manager' ||
      actor.permissions.includes('cash.reopen')
    );
  }

  public findActiveOpenSessionId(userId?: number): number | null {
    if (userId) {
      const own = this.db.get<{ id: number }>(
        `SELECT id FROM cash_sessions WHERE status = 'open' AND opened_by = ? ORDER BY id DESC LIMIT 1;`,
        [userId]
      );
      if (own) return Number(own.id);
    }
    const anyOpen = this.db.get<{ id: number }>(
      `SELECT id FROM cash_sessions WHERE status = 'open' ORDER BY id DESC LIMIT 1;`
    );
    return anyOpen ? Number(anyOpen.id) : null;
  }

  private computeSessionBreakdown(row: CashSessionRow) {
    const aggRows = this.db.all<{ movement_type: CashMovementType; total: number; cnt: number }>(
      `SELECT movement_type, COALESCE(SUM(amount_iqd), 0) AS total, COUNT(*) AS cnt
       FROM cash_movements
       WHERE cash_session_id = ?
       GROUP BY movement_type;`,
      [row.id]
    );

    const byType: Record<CashMovementType, number> = {
      sale: 0,
      customer_receipt: 0,
      in: 0,
      refund: 0,
      expense: 0,
      out: 0,
      supplier_payment: 0,
    };
    let movementsCount = 0;

    for (const agg of aggRows) {
      byType[agg.movement_type] = Number(agg.total ?? 0);
      movementsCount += Number(agg.cnt ?? 0);
    }

    const breakdown = calculateCashReconciliation({
      openingBalanceIqd: Number(row.opening_balance_iqd),
      cashSalesIqd: byType.sale,
      cashReceiptsIqd: byType.customer_receipt,
      cashDepositsIqd: byType.in,
      cashRefundsIqd: byType.refund,
      cashExpensesIqd: byType.expense,
      cashWithdrawalsIqd: byType.out,
      cashSupplierPaymentsIqd: byType.supplier_payment,
      actualClosingIqd:
        row.actual_closing_iqd !== null && row.actual_closing_iqd !== undefined
          ? Number(row.actual_closing_iqd)
          : null,
      status: row.status,
    });

    return { breakdown, movementsCount };
  }

  private mapSessionSummary(row: CashSessionRow): CashSessionSummary {
    const { breakdown, movementsCount } = this.computeSessionBreakdown(row);
    return {
      id: Number(row.id),
      sessionNumber: row.session_number,
      status: row.status,
      statusLabelAr: row.status === 'open' ? 'مفتوحة' : 'مغلقة',
      openedBy: Number(row.opened_by),
      openedByNameAr: row.cashier_name_snapshot || row.opened_by_name || 'مستخدم النظام',
      closedBy: row.closed_by !== null ? Number(row.closed_by) : null,
      closedByNameAr: row.closed_by_name,
      reopenedBy: row.reopened_by !== null ? Number(row.reopened_by) : null,
      reopenedByNameAr: row.reopened_by_name,
      openedAt: row.opened_at,
      closedAt: row.closed_at,
      reopenedAt: row.reopened_at,
      reopenReason: row.reopen_reason,
      reopenCount: Number(row.reopen_count ?? 0),
      notes: row.notes,
      closingNotes: row.closing_notes,
      movementsCount,
      breakdown,
    };
  }

  private getSessionRow(sessionId: number): CashSessionRow | null {
    return (
      this.db.get<CashSessionRow>(
        `SELECT cs.id, cs.session_number, cs.opened_by, uo.full_name AS opened_by_name,
                cs.cashier_name_snapshot, cs.closed_by, uc.full_name AS closed_by_name,
                cs.reopened_by, ur.full_name AS reopened_by_name,
                cs.status, cs.opening_balance_iqd, cs.expected_closing_iqd,
                cs.actual_closing_iqd, cs.variance_iqd, cs.notes, cs.closing_notes,
                cs.opened_at, cs.closed_at, cs.reopened_at, cs.reopen_reason, cs.reopen_count
         FROM cash_sessions cs
         LEFT JOIN users uo ON uo.id = cs.opened_by
         LEFT JOIN users uc ON uc.id = cs.closed_by
         LEFT JOIN users ur ON ur.id = cs.reopened_by
         WHERE cs.id = ? LIMIT 1;`,
        [sessionId]
      ) ?? null
    );
  }

  public listSessions(filters?: {
    status?: 'all' | 'open' | 'closed';
    fromDate?: string;
    toDate?: string;
    cashierId?: number;
    limit?: number;
  }): CashSessionSummary[] {
    const clauses: string[] = [];
    const params: SqlParam[] = [];

    if (filters?.status && filters.status !== 'all') {
      clauses.push('cs.status = ?');
      params.push(filters.status);
    }
    if (filters?.fromDate) {
      clauses.push('substr(cs.opened_at, 1, 10) >= ?');
      params.push(filters.fromDate);
    }
    if (filters?.toDate) {
      clauses.push('substr(cs.opened_at, 1, 10) <= ?');
      params.push(filters.toDate);
    }
    if (filters?.cashierId) {
      clauses.push('cs.opened_by = ?');
      params.push(filters.cashierId);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(200, Math.max(1, filters?.limit ?? 50));
    params.push(limit);

    const rows = this.db.all<CashSessionRow>(
      `SELECT cs.id, cs.session_number, cs.opened_by, uo.full_name AS opened_by_name,
              cs.cashier_name_snapshot, cs.closed_by, uc.full_name AS closed_by_name,
              cs.reopened_by, ur.full_name AS reopened_by_name,
              cs.status, cs.opening_balance_iqd, cs.expected_closing_iqd,
              cs.actual_closing_iqd, cs.variance_iqd, cs.notes, cs.closing_notes,
              cs.opened_at, cs.closed_at, cs.reopened_at, cs.reopen_reason, cs.reopen_count
       FROM cash_sessions cs
       LEFT JOIN users uo ON uo.id = cs.opened_by
       LEFT JOIN users uc ON uc.id = cs.closed_by
       LEFT JOIN users ur ON ur.id = cs.reopened_by
       ${where}
       ORDER BY cs.id DESC
       LIMIT ?;`,
      params
    );

    return rows.map((row) => this.mapSessionSummary(row));
  }

  public getSessionDetail(sessionId: number, actor?: UserProfile): CashSessionDetail | null {
    const row = this.getSessionRow(sessionId);
    if (!row) return null;

    const summary = this.mapSessionSummary(row);

    const movementRows = this.db.all<CashMovementRow>(
      `SELECT cm.id, cm.cash_session_id, cs.session_number, cm.movement_type, cm.amount_iqd,
              cm.reference_type, cm.reference_id, cm.reference_number, cm.notes,
              cm.actor_name_snapshot, u.full_name AS user_full_name, cm.created_at
       FROM cash_movements cm
       INNER JOIN cash_sessions cs ON cs.id = cm.cash_session_id
       LEFT JOIN users u ON u.id = cm.created_by
       WHERE cm.cash_session_id = ?
       ORDER BY cm.id DESC;`,
      [sessionId]
    );

    const movements: CashMovementRecord[] = movementRows.map((m) => ({
      id: Number(m.id),
      cashSessionId: Number(m.cash_session_id),
      sessionNumber: m.session_number,
      movementType: m.movement_type,
      movementTypeLabelAr: CASH_MOVEMENT_TYPE_LABELS_AR[m.movement_type] ?? m.movement_type,
      direction: INFLOW_TYPES.has(m.movement_type) ? 'in' : 'out',
      amountIqd: Number(m.amount_iqd),
      referenceType: m.reference_type,
      referenceId: m.reference_id !== null ? Number(m.reference_id) : null,
      referenceNumber: m.reference_number,
      notes: m.notes,
      actorNameAr: m.actor_name_snapshot || m.user_full_name || 'مستخدم النظام',
      createdAt: m.created_at,
    }));

    // Non-cash sales recorded under this session (explicitly excluded from physical drawer)
    const nonCashRows = this.db.all<{ payment_method: string; total: number }>(
      `SELECT sp.payment_method, COALESCE(SUM(sp.amount_iqd), 0) AS total
       FROM sales_payments sp
       INNER JOIN sales_invoices si ON si.id = sp.sales_invoice_id
       WHERE si.cash_session_id = ? AND si.status = 'completed' AND sp.status = 'posted'
         AND sp.payment_method != 'cash'
       GROUP BY sp.payment_method;`,
      [sessionId]
    );

    let cardIqd = 0;
    let walletIqd = 0;
    let transferIqd = 0;
    let creditIqd = 0;
    for (const nc of nonCashRows) {
      const val = Number(nc.total ?? 0);
      if (nc.payment_method === 'card') cardIqd += val;
      else if (nc.payment_method === 'wallet') walletIqd += val;
      else if (nc.payment_method === 'transfer') transferIqd += val;
      else if (nc.payment_method === 'credit') creditIqd += val;
    }

    // Also include unpaid balance_due_iqd on completed invoices linked to this session that wasn't explicitly a 'credit' row
    const extraCreditRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(balance_due_iqd), 0) AS total
       FROM sales_invoices
       WHERE cash_session_id = ? AND status = 'completed' AND balance_due_iqd > 0;`,
      [sessionId]
    );
    const actualCreditIqd = Math.max(creditIqd, Number(extraCreditRow?.total ?? 0));

    return {
      ...summary,
      movements,
      nonCashSalesSummary: {
        cardIqd,
        walletIqd,
        transferIqd,
        creditIqd: actualCreditIqd,
        totalNonCashIqd: cardIqd + walletIqd + transferIqd + actualCreditIqd,
      },
      canWithdraw: actor ? this.canUserWithdraw(actor) : false,
      canReopen: actor ? this.canUserReopen(actor) : false,
    };
  }

  public getOverview(actor: UserProfile): CashRegisterOverviewResponse {
    const openId = this.findActiveOpenSessionId(actor.id);
    const activeSession = openId ? this.getSessionDetail(openId, actor) : null;
    const recentSessions = this.listSessions({ limit: 40 });
    return {
      activeSession,
      recentSessions,
      canWithdraw: this.canUserWithdraw(actor),
      canReopen: this.canUserReopen(actor),
    };
  }

  public openSession(input: OpenCashSessionInput, actor: UserProfile): CashSessionDetail {
    return this.db.transaction(() => {
      const existingOpen = this.findActiveOpenSessionId();
      if (existingOpen) {
        throw new AuthServiceError(
          'توجد وردية صندوق مفتوحة حالياً. يرجى إغلاق الوردية الحالية قبل فتح وردية جديدة.',
          409,
          'CASH_SESSION_ALREADY_OPEN'
        );
      }

      const seq = this.sequenceRepo.next('cash_session', 'CSH', 5);
      const now = new Date().toISOString();
      const openingBalance = Math.max(0, Math.trunc(input.openingBalanceIqd));

      const res = this.db.run(
        `INSERT INTO cash_sessions (
          session_number, opened_by, cashier_name_snapshot, status,
          opening_balance_iqd, expected_closing_iqd, notes, opened_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?);`,
        [
          seq.formatted,
          actor.id,
          actor.fullName,
          openingBalance,
          openingBalance,
          input.notes ?? null,
          now,
          now,
          now,
        ]
      );

      return this.getSessionDetail(Number(res.lastInsertRowid), actor)!;
    });
  }

  /**
   * Internal helper used by CashRegister, Customers, and Expenses to record a cash movement
   * inside an already-active open session while strictly blocking writes to closed sessions.
   */
  public postMovementToOpenSession(
    input: {
      cashSessionId: number;
      movementType: CashMovementType;
      amountIqd: number;
      referenceType?: string | null;
      referenceId?: number | null;
      referenceNumber?: string | null;
      notes?: string | null;
    },
    actor: UserProfile
  ): { movementId: number; expectedClosingIqd: number } {
    return this.db.transaction(() => {
      const session = this.getSessionRow(input.cashSessionId);
      if (!session) {
        throw new AuthServiceError('وردية الصندوق المحددة غير موجودة.', 404, 'CASH_SESSION_NOT_FOUND');
      }
      if (session.status !== 'open') {
        throw new AuthServiceError(
          'لا يمكن تسجيل أو تعديل أي حركة نقدية في وردية صندوق مغلقة. يلزم إعادة الفتح المصرح بها أولاً.',
          409,
          'CASH_SESSION_CLOSED'
        );
      }

      const amount = Math.max(0, Math.trunc(input.amountIqd));
      if (amount <= 0) {
        throw new AuthServiceError('مبلغ الحركة النقدية يجب أن يكون أكبر من صفر.', 400, 'INVALID_AMOUNT');
      }

      const now = new Date().toISOString();
      const ins = this.db.run(
        `INSERT INTO cash_movements (
          cash_session_id, movement_type, amount_iqd, reference_type, reference_id,
          reference_number, notes, created_by, actor_name_snapshot, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          session.id,
          input.movementType,
          amount,
          input.referenceType ?? null,
          input.referenceId ?? null,
          input.referenceNumber ?? null,
          input.notes ?? null,
          actor.id,
          actor.fullName,
          now,
          now,
        ]
      );

      const { breakdown } = this.computeSessionBreakdown(session);
      this.db.run(
        `UPDATE cash_sessions
         SET expected_closing_iqd = ?, updated_at = ?
         WHERE id = ?;`,
        [breakdown.expectedClosingIqd, now, session.id]
      );

      return {
        movementId: Number(ins.lastInsertRowid),
        expectedClosingIqd: breakdown.expectedClosingIqd,
      };
    });
  }

  public recordManualMovement(
    sessionId: number,
    input: CreateCashMovementInput,
    actor: UserProfile
  ): CashSessionDetail {
    return this.db.transaction(() => {
      if (input.movementType === 'out' && !this.canUserWithdraw(actor)) {
        throw new AuthServiceError(
          'السحب النقدي أو التعديلات من الصندوق مقيدة بصلاحية مخوّلة (مدير النظام أو مدير المتجر).',
          403,
          'CASH_WITHDRAWAL_NOT_AUTHORIZED'
        );
      }

      this.postMovementToOpenSession(
        {
          cashSessionId: sessionId,
          movementType: input.movementType,
          amountIqd: input.amountIqd,
          referenceType: input.movementType === 'in' ? 'manual_deposit' : 'manual_withdrawal',
          referenceId: null,
          referenceNumber: input.referenceNumber ?? null,
          notes: input.notes,
        },
        actor
      );

      return this.getSessionDetail(sessionId, actor)!;
    });
  }

  public closeSession(
    sessionId: number,
    input: CloseCashSessionInput,
    actor: UserProfile
  ): CashSessionDetail {
    return this.db.transaction(() => {
      const session = this.getSessionRow(sessionId);
      if (!session) {
        throw new AuthServiceError('وردية الصندوق غير موجودة.', 404, 'CASH_SESSION_NOT_FOUND');
      }
      if (session.status !== 'open') {
        throw new AuthServiceError(
          'هذه الوردية مغلقة مسبقاً ولا يمكن إغلاقها مرة أخرى.',
          409,
          'CASH_SESSION_ALREADY_CLOSED'
        );
      }

      const { breakdown } = this.computeSessionBreakdown({
        ...session,
        status: 'closed',
        actual_closing_iqd: input.actualClosingIqd,
      });

      const now = new Date().toISOString();
      this.db.run(
        `UPDATE cash_sessions
         SET status = 'closed',
             closed_by = ?,
             closed_at = ?,
             expected_closing_iqd = ?,
             actual_closing_iqd = ?,
             variance_iqd = ?,
             closing_notes = ?,
             updated_at = ?
         WHERE id = ?;`,
        [
          actor.id,
          now,
          breakdown.expectedClosingIqd,
          breakdown.actualClosingIqd,
          breakdown.varianceIqd,
          input.closingNotes ?? null,
          now,
          session.id,
        ]
      );

      return this.getSessionDetail(session.id, actor)!;
    });
  }

  public reopenSession(
    sessionId: number,
    input: ReopenCashSessionInput,
    actor: UserProfile
  ): CashSessionDetail {
    return this.db.transaction(() => {
      if (!this.canUserReopen(actor)) {
        throw new AuthServiceError(
          'إعادة فتح ورديات الصندوق المغلقة متاحة حصراً للمخولين بصلاحية إعادة الفتح (مدير النظام أو مدير المتجر).',
          403,
          'CASH_REOPEN_NOT_AUTHORIZED'
        );
      }

      const session = this.getSessionRow(sessionId);
      if (!session) {
        throw new AuthServiceError('وردية الصندوق غير موجودة.', 404, 'CASH_SESSION_NOT_FOUND');
      }
      if (session.status === 'open') {
        throw new AuthServiceError('هذه الوردية مفتوحة بالفعل.', 409, 'CASH_SESSION_ALREADY_OPEN');
      }

      const otherOpen = this.findActiveOpenSessionId();
      if (otherOpen && otherOpen !== session.id) {
        throw new AuthServiceError(
          'لا يمكن إعادة فتح هذه الوردية لوجود وردية أخرى مفتوحة حالياً. يرجى إغلاق الوردية المفتوحة أولاً.',
          409,
          'ANOTHER_CASH_SESSION_OPEN'
        );
      }

      const { breakdown } = this.computeSessionBreakdown(session);
      const now = new Date().toISOString();

      this.db.run(
        `UPDATE cash_sessions
         SET status = 'open',
             closed_by = NULL,
             closed_at = NULL,
             expected_closing_iqd = ?,
             actual_closing_iqd = NULL,
             variance_iqd = NULL,
             reopened_at = ?,
             reopened_by = ?,
             reopen_reason = ?,
             reopen_count = COALESCE(reopen_count, 0) + 1,
             updated_at = ?
         WHERE id = ?;`,
        [breakdown.expectedClosingIqd, now, actor.id, input.reasonAr.trim(), now, session.id]
      );

      return this.getSessionDetail(session.id, actor)!;
    });
  }
}
