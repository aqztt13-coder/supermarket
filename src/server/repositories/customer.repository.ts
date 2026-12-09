import type { UserProfile } from '../../shared/types/domain';
import {
  CUSTOMER_LEDGER_TYPE_LABELS_AR,
  CUSTOMER_RECEIPT_METHOD_LABELS_AR,
  type CustomerDetailRecord,
  type CustomerLedgerEntryRecord,
  type CustomerLedgerEntryType,
  type CustomerListRecord,
  type CustomerOutstandingInvoiceItem,
  type CustomerReceiptMethod,
  type CustomerReceiptRecord,
  type CustomerStatementResponse,
} from '../../shared/types/finance';
import type { CustomerSummaryRecord } from '../../shared/types/sales';
import { DEFAULT_TIMEZONE } from '../../shared/utils/formatters';
import type {
  CreateCustomerInput,
  CreateCustomerReceiptInput,
  UpdateCustomerInput,
} from '../../shared/validation/finance.schema';
import type { QuickCustomerCreateInput } from '../../shared/validation/sales.schema';
import type { DatabaseAdapter, SqlParam } from '../database/types';
import { AuthServiceError } from '../services/auth.service';
import { CashRegisterRepository } from './cashRegister.repository';
import { SequenceRepository } from './sequence.repository';

interface CustomerRow {
  id: number;
  code: string;
  name_ar: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  credit_limit_iqd: number;
  opening_balance_iqd: number;
  current_balance_iqd: number;
  is_active: number;
  created_at: string;
  total_sales_iqd?: number;
  total_payments_iqd?: number;
  outstanding_invoices_count?: number;
}

interface CustomerReceiptRow {
  id: number;
  receipt_number: string;
  customer_id: number;
  customer_code: string;
  customer_name_ar: string;
  sales_invoice_id: number | null;
  sales_invoice_number: string | null;
  cash_session_id: number | null;
  amount_iqd: number;
  receipt_date: string;
  payment_method: CustomerReceiptMethod;
  reference_number: string | null;
  notes: string | null;
  status: 'posted' | 'reversed';
  actor_name_snapshot: string | null;
  user_full_name: string | null;
  balance_after_iqd: number | null;
  created_at: string;
}

interface CustomerLedgerRow {
  id: number;
  customer_id: number;
  entry_date: string;
  entry_type: CustomerLedgerEntryType;
  reference_type: string | null;
  reference_id: number | null;
  reference_number: string | null;
  debit_iqd: number;
  credit_iqd: number;
  balance_after_iqd: number;
  notes: string | null;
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

export class CustomerRepository {
  private readonly sequenceRepo: SequenceRepository;
  private readonly cashRegisterRepo: CashRegisterRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.sequenceRepo = new SequenceRepository(db);
    this.cashRegisterRepo = new CashRegisterRepository(db);
  }

  private mapRow(row: CustomerRow): CustomerSummaryRecord {
    return {
      id: Number(row.id),
      code: row.code,
      nameAr: row.name_ar,
      phone: row.phone,
      address: row.address,
      notes: row.notes,
      creditLimitIqd: Number(row.credit_limit_iqd),
      openingBalanceIqd: Number(row.opening_balance_iqd),
      currentBalanceIqd: Number(row.current_balance_iqd),
      isActive: Number(row.is_active) === 1,
      createdAt: row.created_at,
    };
  }

  private mapDetailedRow(row: CustomerRow): CustomerListRecord {
    return {
      ...this.mapRow(row),
      totalSalesIqd: Number(row.total_sales_iqd ?? 0),
      totalPaymentsIqd: Number(row.total_payments_iqd ?? 0),
      outstandingInvoicesCount: Number(row.outstanding_invoices_count ?? 0),
    };
  }

  private mapReceiptRow(row: CustomerReceiptRow): CustomerReceiptRecord {
    return {
      id: Number(row.id),
      receiptNumber: row.receipt_number,
      customerId: Number(row.customer_id),
      customerCode: row.customer_code,
      customerNameAr: row.customer_name_ar,
      salesInvoiceId: row.sales_invoice_id !== null ? Number(row.sales_invoice_id) : null,
      salesInvoiceNumber: row.sales_invoice_number,
      cashSessionId: row.cash_session_id !== null ? Number(row.cash_session_id) : null,
      amountIqd: Number(row.amount_iqd),
      receiptDate: row.receipt_date,
      paymentMethod: row.payment_method,
      paymentMethodLabelAr:
        CUSTOMER_RECEIPT_METHOD_LABELS_AR[row.payment_method] ?? row.payment_method,
      referenceNumber: row.reference_number,
      notes: row.notes,
      status: row.status,
      actorNameAr: row.actor_name_snapshot || row.user_full_name || 'مستخدم النظام',
      customerBalanceAfterIqd:
        row.balance_after_iqd !== null && row.balance_after_iqd !== undefined
          ? Number(row.balance_after_iqd)
          : null,
      createdAt: row.created_at,
    };
  }

  private mapLedgerRow(row: CustomerLedgerRow): CustomerLedgerEntryRecord {
    return {
      id: Number(row.id),
      customerId: Number(row.customer_id),
      entryDate: row.entry_date,
      entryType: row.entry_type,
      entryTypeLabelAr: CUSTOMER_LEDGER_TYPE_LABELS_AR[row.entry_type] ?? row.entry_type,
      referenceType: row.reference_type,
      referenceId: row.reference_id !== null ? Number(row.reference_id) : null,
      referenceNumber: row.reference_number,
      debitIqd: Number(row.debit_iqd),
      creditIqd: Number(row.credit_iqd),
      balanceAfterIqd: Number(row.balance_after_iqd),
      notes: row.notes,
      actorNameAr: row.user_full_name || 'مستخدم النظام',
      createdAt: row.created_at,
    };
  }

  public list(options?: { search?: string; activeOnly?: boolean }): CustomerSummaryRecord[] {
    const conditions: string[] = [];
    const params: SqlParam[] = [];

    if (options?.activeOnly !== false) {
      conditions.push('is_active = 1');
    }

    if (options?.search?.trim()) {
      const like = `%${options.search.trim()}%`;
      conditions.push('(name_ar LIKE ? OR code LIKE ? OR COALESCE(phone, \'\') LIKE ?)');
      params.push(like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db.all<CustomerRow>(
      `SELECT id, code, name_ar, phone, address, notes, credit_limit_iqd,
              opening_balance_iqd, current_balance_iqd, is_active, created_at
       FROM customers
       ${whereClause}
       ORDER BY name_ar ASC, id DESC
       LIMIT 200;`,
      params
    );

    return rows.map((row) => this.mapRow(row));
  }

  public listDetailed(filters?: {
    search?: string;
    status?: 'active' | 'archived' | 'all';
    onlyWithBalance?: boolean;
  }): CustomerListRecord[] {
    const conditions: string[] = [];
    const params: SqlParam[] = [];

    if (filters?.status === 'archived') {
      conditions.push('c.is_active = 0');
    } else if (filters?.status !== 'all') {
      conditions.push('c.is_active = 1');
    }

    if (filters?.onlyWithBalance) {
      conditions.push('c.current_balance_iqd > 0');
    }

    if (filters?.search?.trim()) {
      const like = `%${filters.search.trim()}%`;
      conditions.push(
        '(c.name_ar LIKE ? OR c.code LIKE ? OR COALESCE(c.phone, \'\') LIKE ? OR COALESCE(c.address, \'\') LIKE ?)'
      );
      params.push(like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db.all<CustomerRow>(
      `SELECT c.id, c.code, c.name_ar, c.phone, c.address, c.notes, c.credit_limit_iqd,
              c.opening_balance_iqd, c.current_balance_iqd, c.is_active, c.created_at,
              COALESCE((
                SELECT SUM(si.total_iqd) FROM sales_invoices si
                WHERE si.customer_id = c.id AND si.status = 'completed'
              ), 0) AS total_sales_iqd,
              COALESCE((
                SELECT SUM(cr.amount_iqd) FROM customer_receipts cr
                WHERE cr.customer_id = c.id AND cr.status = 'posted'
              ), 0) AS total_payments_iqd,
              COALESCE((
                SELECT COUNT(*) FROM sales_invoices si
                WHERE si.customer_id = c.id AND si.status = 'completed' AND si.balance_due_iqd > 0
              ), 0) AS outstanding_invoices_count
       FROM customers c
       ${whereClause}
       ORDER BY c.current_balance_iqd DESC, c.name_ar ASC
       LIMIT 300;`,
      params
    );

    return rows.map((row) => this.mapDetailedRow(row));
  }

  public findById(id: number): CustomerSummaryRecord | null {
    const row = this.db.get<CustomerRow>(
      `SELECT id, code, name_ar, phone, address, notes, credit_limit_iqd,
              opening_balance_iqd, current_balance_iqd, is_active, created_at
       FROM customers
       WHERE id = ? LIMIT 1;`,
      [id]
    );
    return row ? this.mapRow(row) : null;
  }

  public findDetailedById(id: number): CustomerListRecord | null {
    const row = this.db.get<CustomerRow>(
      `SELECT c.id, c.code, c.name_ar, c.phone, c.address, c.notes, c.credit_limit_iqd,
              c.opening_balance_iqd, c.current_balance_iqd, c.is_active, c.created_at,
              COALESCE((
                SELECT SUM(si.total_iqd) FROM sales_invoices si
                WHERE si.customer_id = c.id AND si.status = 'completed'
              ), 0) AS total_sales_iqd,
              COALESCE((
                SELECT SUM(cr.amount_iqd) FROM customer_receipts cr
                WHERE cr.customer_id = c.id AND cr.status = 'posted'
              ), 0) AS total_payments_iqd,
              COALESCE((
                SELECT COUNT(*) FROM sales_invoices si
                WHERE si.customer_id = c.id AND si.status = 'completed' AND si.balance_due_iqd > 0
              ), 0) AS outstanding_invoices_count
       FROM customers c
       WHERE c.id = ? LIMIT 1;`,
      [id]
    );
    return row ? this.mapDetailedRow(row) : null;
  }

  public quickCreate(input: QuickCustomerCreateInput, actor: UserProfile): CustomerSummaryRecord {
    return this.createFull(
      {
        nameAr: input.nameAr,
        phone: input.phone ?? null,
        address: input.address ?? null,
        notes: input.notes ?? null,
        creditLimitIqd: input.creditLimitIqd ?? 0,
        openingBalanceIqd: 0,
      },
      actor
    );
  }

  public createFull(input: CreateCustomerInput, actor: UserProfile): CustomerListRecord {
    return this.db.transaction(() => {
      const seq = this.sequenceRepo.next('customer_code', 'CUS', 4);
      const now = new Date().toISOString();
      const openingBalance = Math.trunc(input.openingBalanceIqd ?? 0);

      const res = this.db.run(
        `INSERT INTO customers (
          code, name_ar, phone, address, notes, credit_limit_iqd,
          opening_balance_iqd, current_balance_iqd, is_active,
          created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?);`,
        [
          seq.formatted,
          input.nameAr.trim(),
          input.phone?.trim() || null,
          input.address?.trim() || null,
          input.notes?.trim() || null,
          Math.max(0, Math.trunc(input.creditLimitIqd ?? 0)),
          openingBalance,
          openingBalance,
          actor.id,
          actor.id,
          now,
          now,
        ]
      );

      const customerId = Number(res.lastInsertRowid);

      if (openingBalance !== 0) {
        this.db.run(
          `INSERT INTO customer_ledger_entries (
            customer_id, entry_date, entry_type, reference_type, reference_id,
            reference_number, debit_iqd, credit_iqd, balance_after_iqd,
            notes, created_by, created_at
          ) VALUES (?, ?, 'opening', 'customer', ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            customerId,
            todayBaghdadIso(),
            customerId,
            seq.formatted,
            openingBalance > 0 ? openingBalance : 0,
            openingBalance < 0 ? Math.abs(openingBalance) : 0,
            openingBalance,
            'رصيد افتتاحي عند تسجيل العميل',
            actor.id,
            now,
          ]
        );
      }

      return this.findDetailedById(customerId)!;
    });
  }

  public update(id: number, input: UpdateCustomerInput, actor: UserProfile): CustomerListRecord {
    return this.db.transaction(() => {
      const existing = this.findById(id);
      if (!existing) {
        throw new AuthServiceError('العميل غير موجود.', 404, 'CUSTOMER_NOT_FOUND');
      }

      const now = new Date().toISOString();
      this.db.run(
        `UPDATE customers
         SET name_ar = ?, phone = ?, address = ?, notes = ?, credit_limit_iqd = ?,
             updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [
          input.nameAr.trim(),
          input.phone?.trim() || null,
          input.address?.trim() || null,
          input.notes?.trim() || null,
          Math.max(0, Math.trunc(input.creditLimitIqd)),
          actor.id,
          now,
          id,
        ]
      );

      return this.findDetailedById(id)!;
    });
  }

  public setArchived(id: number, archived: boolean, actor: UserProfile): CustomerListRecord {
    return this.db.transaction(() => {
      const existing = this.findById(id);
      if (!existing) {
        throw new AuthServiceError('العميل غير موجود.', 404, 'CUSTOMER_NOT_FOUND');
      }
      if (archived && existing.currentBalanceIqd > 0) {
        throw new AuthServiceError(
          'لا يمكن أرشفة عميل لديه رصيد ذمم مدينة قائم. يرجى تسوية الرصيد أولاً.',
          409,
          'CUSTOMER_HAS_OUTSTANDING_BALANCE'
        );
      }

      const now = new Date().toISOString();
      this.db.run(
        `UPDATE customers
         SET is_active = ?, updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [archived ? 0 : 1, actor.id, now, id]
      );

      return this.findDetailedById(id)!;
    });
  }

  public getDetail(id: number): CustomerDetailRecord | null {
    const customer = this.findDetailedById(id);
    if (!customer) return null;

    const outstandingRows = this.db.all<{
      id: number;
      invoice_number: string;
      invoice_date: string;
      total_iqd: number;
      paid_iqd: number;
      balance_due_iqd: number;
      payment_status: 'unpaid' | 'partially_paid' | 'paid';
    }>(
      `SELECT id, invoice_number, invoice_date, total_iqd, paid_iqd, balance_due_iqd, payment_status
       FROM sales_invoices
       WHERE customer_id = ? AND status = 'completed' AND balance_due_iqd > 0
       ORDER BY invoice_date ASC, id ASC;`,
      [id]
    );

    const outstandingInvoices: CustomerOutstandingInvoiceItem[] = outstandingRows.map((r) => ({
      id: Number(r.id),
      invoiceNumber: r.invoice_number,
      invoiceDate: r.invoice_date,
      totalIqd: Number(r.total_iqd),
      paidIqd: Number(r.paid_iqd),
      balanceDueIqd: Number(r.balance_due_iqd),
      paymentStatus: r.payment_status,
    }));

    const recentSalesRows = this.db.all<{
      id: number;
      invoice_number: string;
      invoice_date: string;
      total_iqd: number;
      paid_iqd: number;
      balance_due_iqd: number;
      status: string;
      payment_status: string;
    }>(
      `SELECT id, invoice_number, invoice_date, total_iqd, paid_iqd, balance_due_iqd, status, payment_status
       FROM sales_invoices
       WHERE customer_id = ? AND status != 'draft'
       ORDER BY id DESC
       LIMIT 50;`,
      [id]
    );

    const recentReceipts = this.listReceipts({ customerId: id, limit: 50 });
    const ledger = this.listLedger(id, 150);

    return {
      ...customer,
      outstandingInvoices,
      recentSales: recentSalesRows.map((s) => ({
        id: Number(s.id),
        invoiceNumber: s.invoice_number,
        invoiceDate: s.invoice_date,
        totalIqd: Number(s.total_iqd),
        paidIqd: Number(s.paid_iqd),
        balanceDueIqd: Number(s.balance_due_iqd),
        status: s.status,
        paymentStatus: s.payment_status,
      })),
      recentReceipts,
      ledger,
    };
  }

  public listLedger(customerId: number, limit = 150): CustomerLedgerEntryRecord[] {
    const rows = this.db.all<CustomerLedgerRow>(
      `SELECT cl.id, cl.customer_id, cl.entry_date, cl.entry_type, cl.reference_type,
              cl.reference_id, cl.reference_number, cl.debit_iqd, cl.credit_iqd,
              cl.balance_after_iqd, cl.notes, u.full_name AS user_full_name, cl.created_at
       FROM customer_ledger_entries cl
       LEFT JOIN users u ON u.id = cl.created_by
       WHERE cl.customer_id = ?
       ORDER BY cl.id DESC
       LIMIT ?;`,
      [customerId, limit]
    );
    return rows.map((r) => this.mapLedgerRow(r));
  }

  public getStatement(
    customerId: number,
    options?: { fromDate?: string; toDate?: string }
  ): CustomerStatementResponse {
    const customer = this.findDetailedById(customerId);
    if (!customer) {
      throw new AuthServiceError('العميل غير موجود.', 404, 'CUSTOMER_NOT_FOUND');
    }

    const fromDate = options?.fromDate || null;
    const toDate = options?.toDate || null;

    let openingBalanceInRangeIqd = 0;
    if (fromDate) {
      const beforeRow = this.db.get<{ bal: number }>(
        `SELECT COALESCE(SUM(debit_iqd) - SUM(credit_iqd), 0) AS bal
         FROM customer_ledger_entries
         WHERE customer_id = ? AND entry_date < ?;`,
        [customerId, fromDate]
      );
      openingBalanceInRangeIqd = Number(beforeRow?.bal ?? 0);
    }

    const clauses = ['cl.customer_id = ?'];
    const params: SqlParam[] = [customerId];
    if (fromDate) {
      clauses.push('cl.entry_date >= ?');
      params.push(fromDate);
    }
    if (toDate) {
      clauses.push('cl.entry_date <= ?');
      params.push(toDate);
    }

    const rows = this.db.all<CustomerLedgerRow>(
      `SELECT cl.id, cl.customer_id, cl.entry_date, cl.entry_type, cl.reference_type,
              cl.reference_id, cl.reference_number, cl.debit_iqd, cl.credit_iqd,
              cl.balance_after_iqd, cl.notes, u.full_name AS user_full_name, cl.created_at
       FROM customer_ledger_entries cl
       LEFT JOIN users u ON u.id = cl.created_by
       WHERE ${clauses.join(' AND ')}
       ORDER BY cl.entry_date ASC, cl.id ASC;`,
      params
    );

    const entries = rows.map((r) => this.mapLedgerRow(r));
    const totalDebitIqd = entries.reduce((sum, e) => sum + e.debitIqd, 0);
    const totalCreditIqd = entries.reduce((sum, e) => sum + e.creditIqd, 0);
    const closingBalanceInRangeIqd = openingBalanceInRangeIqd + totalDebitIqd - totalCreditIqd;

    return {
      customer,
      fromDate,
      toDate,
      openingBalanceInRangeIqd,
      totalDebitIqd,
      totalCreditIqd,
      closingBalanceInRangeIqd,
      entries,
    };
  }

  public getReceiptById(receiptId: number): CustomerReceiptRecord | null {
    const row = this.db.get<CustomerReceiptRow>(
      `SELECT cr.id, cr.receipt_number, cr.customer_id, c.code AS customer_code,
              c.name_ar AS customer_name_ar, cr.sales_invoice_id,
              si.invoice_number AS sales_invoice_number, cr.cash_session_id,
              cr.amount_iqd, cr.receipt_date, cr.payment_method, cr.reference_number,
              cr.notes, cr.status, cr.actor_name_snapshot, u.full_name AS user_full_name,
              (
                SELECT cl.balance_after_iqd FROM customer_ledger_entries cl
                WHERE cl.reference_type = 'customer_receipt' AND cl.reference_id = cr.id
                ORDER BY cl.id DESC LIMIT 1
              ) AS balance_after_iqd,
              cr.created_at
       FROM customer_receipts cr
       INNER JOIN customers c ON c.id = cr.customer_id
       LEFT JOIN sales_invoices si ON si.id = cr.sales_invoice_id
       LEFT JOIN users u ON u.id = cr.created_by
       WHERE cr.id = ? LIMIT 1;`,
      [receiptId]
    );
    return row ? this.mapReceiptRow(row) : null;
  }

  public listReceipts(filters?: {
    customerId?: number;
    paymentMethod?: 'all' | CustomerReceiptMethod;
    fromDate?: string;
    toDate?: string;
    limit?: number;
  }): CustomerReceiptRecord[] {
    const clauses: string[] = [];
    const params: SqlParam[] = [];

    if (filters?.customerId) {
      clauses.push('cr.customer_id = ?');
      params.push(filters.customerId);
    }
    if (filters?.paymentMethod && filters.paymentMethod !== 'all') {
      clauses.push('cr.payment_method = ?');
      params.push(filters.paymentMethod);
    }
    if (filters?.fromDate) {
      clauses.push('cr.receipt_date >= ?');
      params.push(filters.fromDate);
    }
    if (filters?.toDate) {
      clauses.push('cr.receipt_date <= ?');
      params.push(filters.toDate);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(200, Math.max(1, filters?.limit ?? 100));
    params.push(limit);

    const rows = this.db.all<CustomerReceiptRow>(
      `SELECT cr.id, cr.receipt_number, cr.customer_id, c.code AS customer_code,
              c.name_ar AS customer_name_ar, cr.sales_invoice_id,
              si.invoice_number AS sales_invoice_number, cr.cash_session_id,
              cr.amount_iqd, cr.receipt_date, cr.payment_method, cr.reference_number,
              cr.notes, cr.status, cr.actor_name_snapshot, u.full_name AS user_full_name,
              (
                SELECT cl.balance_after_iqd FROM customer_ledger_entries cl
                WHERE cl.reference_type = 'customer_receipt' AND cl.reference_id = cr.id
                ORDER BY cl.id DESC LIMIT 1
              ) AS balance_after_iqd,
              cr.created_at
       FROM customer_receipts cr
       INNER JOIN customers c ON c.id = cr.customer_id
       LEFT JOIN sales_invoices si ON si.id = cr.sales_invoice_id
       LEFT JOIN users u ON u.id = cr.created_by
       ${where}
       ORDER BY cr.id DESC
       LIMIT ?;`,
      params
    );

    return rows.map((row) => this.mapReceiptRow(row));
  }

  /**
   * Records a full or partial customer payment inside ONE SQLite transaction:
   * - Idempotent via optional idempotencyKey.
   * - Updates linked invoice (or allocates FIFO across unpaid invoices).
   * - Updates customer balance & writes immutable customer_ledger_entries row.
   * - Posts cash receipt to open cash register session ONLY when paymentMethod === 'cash'.
   */
  public recordReceipt(
    input: CreateCustomerReceiptInput,
    actor: UserProfile
  ): { receipt: CustomerReceiptRecord; deduplicated: boolean } {
    return this.db.transaction(() => {
      if (input.idempotencyKey) {
        const existing = this.db.get<{ id: number }>(
          'SELECT id FROM customer_receipts WHERE idempotency_key = ? LIMIT 1;',
          [input.idempotencyKey]
        );
        if (existing) {
          return {
            receipt: this.getReceiptById(Number(existing.id))!,
            deduplicated: true,
          };
        }
      }

      const customer = this.findById(input.customerId);
      if (!customer) {
        throw new AuthServiceError('العميل المحدد غير موجود.', 404, 'CUSTOMER_NOT_FOUND');
      }

      const amount = Math.max(0, Math.trunc(input.amountIqd));
      if (amount <= 0) {
        throw new AuthServiceError('مبلغ الدفعة يجب أن يكون أكبر من صفر.', 400, 'INVALID_AMOUNT');
      }

      const now = new Date().toISOString();
      const receiptDate = input.receiptDate || todayBaghdadIso();
      let linkedInvoiceNumber: string | null = null;

      if (input.salesInvoiceId) {
        const inv = this.db.get<{
          id: number;
          invoice_number: string;
          customer_id: number | null;
          status: string;
          total_iqd: number;
          paid_iqd: number;
          balance_due_iqd: number;
        }>(
          `SELECT id, invoice_number, customer_id, status, total_iqd, paid_iqd, balance_due_iqd
           FROM sales_invoices WHERE id = ? LIMIT 1;`,
          [input.salesInvoiceId]
        );
        if (!inv || Number(inv.customer_id) !== customer.id) {
          throw new AuthServiceError(
            'الفاتورة المحددة غير مرتبطة بهذا العميل.',
            404,
            'INVOICE_NOT_FOUND'
          );
        }
        if (inv.status !== 'completed') {
          throw new AuthServiceError(
            'يمكن تسجيل الدفعات على الفواتير المكتملة فقط.',
            409,
            'INVOICE_NOT_COMPLETED'
          );
        }
        const due = Number(inv.balance_due_iqd);
        if (due <= 0) {
          throw new AuthServiceError(
            'هذه الفاتورة مسددة بالكامل مسبقاً.',
            409,
            'INVOICE_ALREADY_PAID'
          );
        }
        if (amount > due) {
          throw new AuthServiceError(
            `مبلغ الدفعة يتجاوز المتبقي على الفاتورة (${due} د.ع).`,
            400,
            'OVERPAYMENT_EXCEEDS_INVOICE_DUE'
          );
        }

        const nextPaid = Number(inv.paid_iqd) + amount;
        const nextDue = due - amount;
        const nextPaymentStatus = nextDue === 0 ? 'paid' : 'partially_paid';

        this.db.run(
          `UPDATE sales_invoices
           SET paid_iqd = ?, balance_due_iqd = ?, payment_status = ?, updated_by = ?, updated_at = ?
           WHERE id = ?;`,
          [nextPaid, nextDue, nextPaymentStatus, actor.id, now, inv.id]
        );
        linkedInvoiceNumber = inv.invoice_number;
      } else {
        // Allocate FIFO across customer's oldest unpaid completed invoices
        const unpaidInvoices = this.db.all<{
          id: number;
          paid_iqd: number;
          balance_due_iqd: number;
        }>(
          `SELECT id, paid_iqd, balance_due_iqd
           FROM sales_invoices
           WHERE customer_id = ? AND status = 'completed' AND balance_due_iqd > 0
           ORDER BY invoice_date ASC, id ASC;`,
          [customer.id]
        );

        let remainingToAllocate = amount;
        for (const inv of unpaidInvoices) {
          if (remainingToAllocate <= 0) break;
          const due = Number(inv.balance_due_iqd);
          const applied = Math.min(due, remainingToAllocate);
          const nextPaid = Number(inv.paid_iqd) + applied;
          const nextDue = due - applied;
          const nextPaymentStatus = nextDue === 0 ? 'paid' : 'partially_paid';
          this.db.run(
            `UPDATE sales_invoices
             SET paid_iqd = ?, balance_due_iqd = ?, payment_status = ?, updated_by = ?, updated_at = ?
             WHERE id = ?;`,
            [nextPaid, nextDue, nextPaymentStatus, actor.id, now, inv.id]
          );
          remainingToAllocate -= applied;
        }
      }

      const openCashSessionId =
        input.paymentMethod === 'cash'
          ? this.cashRegisterRepo.findActiveOpenSessionId(actor.id)
          : null;

      const receiptNumber = this.sequenceRepo.next('customer_receipt', 'CRC', 6).formatted;

      const inserted = this.db.run(
        `INSERT INTO customer_receipts (
          receipt_number, customer_id, sales_invoice_id, cash_session_id,
          amount_iqd, receipt_date, payment_method, reference_number,
          notes, status, idempotency_key, created_by, actor_name_snapshot,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?);`,
        [
          receiptNumber,
          customer.id,
          input.salesInvoiceId ?? null,
          openCashSessionId,
          amount,
          receiptDate,
          input.paymentMethod,
          input.referenceNumber ?? null,
          input.notes ?? null,
          input.idempotencyKey ?? null,
          actor.id,
          actor.fullName,
          now,
          now,
        ]
      );

      const receiptId = Number(inserted.lastInsertRowid);

      // Update customer balance & immutable ledger
      this.postLedgerEntry(
        {
          customerId: customer.id,
          entryDate: receiptDate,
          entryType: 'receipt',
          referenceType: 'customer_receipt',
          referenceId: receiptId,
          referenceNumber: receiptNumber,
          debitIqd: 0,
          creditIqd: amount,
          notes: linkedInvoiceNumber
            ? `سند قبض ${receiptNumber} — سداد فاتورة ${linkedInvoiceNumber}`
            : input.notes || `سند قبض ${receiptNumber} على الحساب`,
        },
        actor
      );

      // Record physical cash receipt in active open cash session ONLY for cash payments
      if (input.paymentMethod === 'cash' && openCashSessionId) {
        this.cashRegisterRepo.postMovementToOpenSession(
          {
            cashSessionId: openCashSessionId,
            movementType: 'customer_receipt',
            amountIqd: amount,
            referenceType: 'customer_receipt',
            referenceId: receiptId,
            referenceNumber: receiptNumber,
            notes: `مقبوضات نقدية من العميل "${customer.nameAr}" (${receiptNumber})`,
          },
          actor
        );
      }

      return {
        receipt: this.getReceiptById(receiptId)!,
        deduplicated: false,
      };
    });
  }

  /**
   * Atomically updates customer balance and writes an immutable customer_ledger_entries row.
   * Convention: positive balance = customer owes the store; negative = credit in customer's favor.
   * debitIqd increases receivable (e.g. credit sale); creditIqd reduces receivable (e.g. return credit / receipt).
   */
  public postLedgerEntry(
    input: {
      customerId: number;
      entryDate: string;
      entryType:
        | 'opening'
        | 'credit_sale'
        | 'sale_void_reversal'
        | 'return_credit'
        | 'receipt'
        | 'adjustment';
      referenceType?: string | null;
      referenceId?: number | null;
      referenceNumber?: string | null;
      debitIqd?: number;
      creditIqd?: number;
      notes?: string | null;
    },
    actor: UserProfile
  ): { balanceAfterIqd: number } {
    return this.db.transaction(() => {
      const customer = this.findById(input.customerId);
      if (!customer) {
        throw new AuthServiceError('العميل المحدد غير موجود.', 404, 'CUSTOMER_NOT_FOUND');
      }

      const debit = Math.max(0, Math.trunc(input.debitIqd ?? 0));
      const credit = Math.max(0, Math.trunc(input.creditIqd ?? 0));
      const nextBalance = customer.currentBalanceIqd + debit - credit;
      const now = new Date().toISOString();

      this.db.run(
        `UPDATE customers
         SET current_balance_iqd = ?, updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [nextBalance, actor.id, now, customer.id]
      );

      this.db.run(
        `INSERT INTO customer_ledger_entries (
          customer_id, entry_date, entry_type, reference_type, reference_id,
          reference_number, debit_iqd, credit_iqd, balance_after_iqd,
          notes, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          customer.id,
          input.entryDate,
          input.entryType,
          input.referenceType ?? null,
          input.referenceId ?? null,
          input.referenceNumber ?? null,
          debit,
          credit,
          nextBalance,
          input.notes?.trim() || null,
          actor.id,
          now,
        ]
      );

      return { balanceAfterIqd: nextBalance };
    });
  }
}
