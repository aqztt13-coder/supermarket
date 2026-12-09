import {
  SUPPLIER_LEDGER_ENTRY_LABELS_AR,
  type SupplierLedgerEntryRecord,
  type SupplierLedgerEntryType,
  type SupplierListItem,
  type SupplierStatementResponse,
} from '../../shared/types/purchasing';
import type { UserProfile } from '../../shared/types/domain';
import { DEFAULT_TIMEZONE } from '../../shared/utils/formatters';
import type {
  CreateSupplierInput,
  UpdateSupplierInput,
} from '../../shared/validation/purchasing.schema';
import type { DatabaseAdapter, SqlParam } from '../database/types';
import { AuthServiceError } from '../services/auth.service';
import { SequenceRepository } from './sequence.repository';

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

interface SupplierRow {
  id: number;
  code: string;
  name_ar: string;
  company_name: string | null;
  contact_person: string | null;
  phone: string | null;
  secondary_phone: string | null;
  address: string | null;
  tax_number: string | null;
  notes: string | null;
  opening_balance_iqd: number;
  current_balance_iqd: number;
  is_active: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  total_purchases_iqd: number;
  total_returns_iqd: number;
  total_payments_iqd: number;
  invoices_count: number;
}

interface LedgerRow {
  id: number;
  supplier_id: number;
  entry_date: string;
  entry_type: SupplierLedgerEntryType;
  reference_number: string | null;
  reference_type: string | null;
  reference_id: number | null;
  debit_iqd: number;
  credit_iqd: number;
  balance_after_iqd: number;
  description_ar: string;
  actor_name: string | null;
  created_at: string;
}

export interface SupplierListFilters {
  search?: string;
  status?: 'active' | 'archived' | 'all';
  balance?: 'all' | 'owed' | 'credit' | 'settled';
}

export class SupplierRepository {
  private readonly sequenceRepo: SequenceRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.sequenceRepo = new SequenceRepository(db);
  }

  private mapSupplierRow(row: SupplierRow): SupplierListItem {
    return {
      id: Number(row.id),
      code: row.code,
      nameAr: row.name_ar,
      companyName: row.company_name,
      contactPerson: row.contact_person,
      phone: row.phone,
      secondaryPhone: row.secondary_phone,
      address: row.address,
      taxNumber: row.tax_number,
      notes: row.notes,
      openingBalanceIqd: Number(row.opening_balance_iqd),
      currentBalanceIqd: Number(row.current_balance_iqd),
      totalPurchasesIqd: Number(row.total_purchases_iqd ?? 0),
      totalReturnsIqd: Number(row.total_returns_iqd ?? 0),
      totalPaymentsIqd: Number(row.total_payments_iqd ?? 0),
      invoicesCount: Number(row.invoices_count ?? 0),
      isActive: Number(row.is_active) === 1,
      archivedAt: row.archived_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapLedgerRow(row: LedgerRow): SupplierLedgerEntryRecord {
    return {
      id: Number(row.id),
      supplierId: Number(row.supplier_id),
      entryDate: row.entry_date,
      entryType: row.entry_type,
      entryTypeLabelAr: SUPPLIER_LEDGER_ENTRY_LABELS_AR[row.entry_type] ?? row.entry_type,
      referenceNumber: row.reference_number,
      referenceType: row.reference_type,
      referenceId: row.reference_id === null ? null : Number(row.reference_id),
      debitIqd: Number(row.debit_iqd),
      creditIqd: Number(row.credit_iqd),
      balanceAfterIqd: Number(row.balance_after_iqd),
      descriptionAr: row.description_ar,
      actorName: row.actor_name ?? 'النظام',
      createdAt: row.created_at,
    };
  }

  private baseSelectSql(): string {
    return `
      SELECT
        s.id, s.code, s.name_ar, s.company_name, s.contact_person,
        s.phone, s.secondary_phone, s.address, s.tax_number, s.notes,
        s.opening_balance_iqd, s.current_balance_iqd,
        s.is_active, s.archived_at, s.created_at, s.updated_at,
        COALESCE((
          SELECT SUM(pi.total_iqd) FROM purchase_invoices pi
          WHERE pi.supplier_id = s.id AND pi.status = 'posted'
        ), 0) AS total_purchases_iqd,
        COALESCE((
          SELECT SUM(pr.total_iqd) FROM purchase_returns pr
          WHERE pr.supplier_id = s.id AND pr.status = 'posted'
        ), 0) AS total_returns_iqd,
        COALESCE((
          SELECT SUM(sp.amount_iqd) FROM supplier_payments sp
          WHERE sp.supplier_id = s.id AND sp.status = 'posted'
        ), 0) AS total_payments_iqd,
        COALESCE((
          SELECT COUNT(*) FROM purchase_invoices pi
          WHERE pi.supplier_id = s.id AND pi.status = 'posted'
        ), 0) AS invoices_count
      FROM suppliers s
    `;
  }

  public list(filters: SupplierListFilters = {}): SupplierListItem[] {
    const clauses: string[] = [];
    const params: SqlParam[] = [];

    if (filters.status === 'active') {
      clauses.push('s.is_active = 1 AND s.archived_at IS NULL');
    } else if (filters.status === 'archived') {
      clauses.push('(s.is_active = 0 OR s.archived_at IS NOT NULL)');
    }

    if (filters.balance === 'owed') {
      clauses.push('s.current_balance_iqd > 0');
    } else if (filters.balance === 'credit') {
      clauses.push('s.current_balance_iqd < 0');
    } else if (filters.balance === 'settled') {
      clauses.push('s.current_balance_iqd = 0');
    }

    if (filters.search?.trim()) {
      const pattern = `%${filters.search.trim()}%`;
      clauses.push(
        `(s.name_ar LIKE ? OR s.code LIKE ? OR COALESCE(s.company_name, '') LIKE ? OR COALESCE(s.contact_person, '') LIKE ? OR COALESCE(s.phone, '') LIKE ? OR COALESCE(s.secondary_phone, '') LIKE ?)`
      );
      params.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.all<SupplierRow>(
      `${this.baseSelectSql()} ${whereSql} ORDER BY s.name_ar ASC;`,
      params
    );
    return rows.map((row) => this.mapSupplierRow(row));
  }

  public findById(id: number): SupplierListItem | null {
    const row = this.db.get<SupplierRow>(`${this.baseSelectSql()} WHERE s.id = ? LIMIT 1;`, [id]);
    return row ? this.mapSupplierRow(row) : null;
  }

  public create(input: CreateSupplierInput, actor: UserProfile): SupplierListItem {
    return this.db.transaction(() => {
      const now = new Date().toISOString();
      const code =
        input.code?.trim() || this.sequenceRepo.next('supplier_code', 'SUP', 4).formatted;

      const existingCode = this.db.get<{ id: number }>(
        'SELECT id FROM suppliers WHERE code = ? LIMIT 1;',
        [code]
      );
      if (existingCode) {
        throw new AuthServiceError(
          `رمز المورد "${code}" مستخدم مسبقاً لمورد آخر.`,
          409,
          'DUPLICATE_SUPPLIER_CODE'
        );
      }

      const openingBalance = Math.trunc(input.openingBalanceIqd ?? 0);

      const insertRes = this.db.run(
        `INSERT INTO suppliers (
          code, name_ar, company_name, contact_person, phone, secondary_phone,
          address, tax_number, notes, opening_balance_iqd, current_balance_iqd,
          is_active, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?);`,
        [
          code,
          input.nameAr.trim(),
          input.companyName?.trim() || null,
          input.contactPerson?.trim() || null,
          input.phone?.trim() || null,
          input.secondaryPhone?.trim() || null,
          input.address?.trim() || null,
          input.taxNumber?.trim() || null,
          input.notes?.trim() || null,
          openingBalance,
          actor.id,
          actor.id,
          now,
          now,
        ]
      );

      const supplierId = Number(insertRes.lastInsertRowid);

      if (openingBalance !== 0) {
        this.postLedgerEntry({
          supplierId,
          entryDate: todayBaghdadIso(),
          entryType: 'opening',
          referenceNumber: code,
          referenceType: 'supplier',
          referenceId: supplierId,
          creditIqd: openingBalance > 0 ? openingBalance : 0,
          debitIqd: openingBalance < 0 ? Math.abs(openingBalance) : 0,
          descriptionAr:
            openingBalance > 0
              ? 'رصيد افتتاحي مستحق للمورد'
              : 'رصيد افتتاحي دائن للمتجر لدى المورد',
          actorId: actor.id,
        });
      }

      return this.findById(supplierId)!;
    });
  }

  public update(id: number, input: UpdateSupplierInput, actor: UserProfile): SupplierListItem {
    return this.db.transaction(() => {
      const existing = this.findById(id);
      if (!existing) {
        throw new AuthServiceError('المورد غير موجود.', 404, 'SUPPLIER_NOT_FOUND');
      }

      const nextCode = input.code?.trim() || existing.code;
      if (nextCode !== existing.code) {
        const dup = this.db.get<{ id: number }>(
          'SELECT id FROM suppliers WHERE code = ? AND id != ? LIMIT 1;',
          [nextCode, id]
        );
        if (dup) {
          throw new AuthServiceError(
            `رمز المورد "${nextCode}" مستخدم مسبقاً لمورد آخر.`,
            409,
            'DUPLICATE_SUPPLIER_CODE'
          );
        }
      }

      const now = new Date().toISOString();
      const nextActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0;

      this.db.run(
        `UPDATE suppliers
         SET code = ?,
             name_ar = ?,
             company_name = ?,
             contact_person = ?,
             phone = ?,
             secondary_phone = ?,
             address = ?,
             tax_number = ?,
             notes = ?,
             is_active = ?,
             archived_at = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(archived_at, ?) END,
             updated_by = ?,
             updated_at = ?
         WHERE id = ?;`,
        [
          nextCode,
          input.nameAr.trim(),
          input.companyName?.trim() || null,
          input.contactPerson?.trim() || null,
          input.phone?.trim() || null,
          input.secondaryPhone?.trim() || null,
          input.address?.trim() || null,
          input.taxNumber?.trim() || null,
          input.notes?.trim() || null,
          nextActive,
          nextActive,
          now,
          actor.id,
          now,
          id,
        ]
      );

      return this.findById(id)!;
    });
  }

  public setArchived(id: number, archived: boolean, actor: UserProfile): SupplierListItem {
    const existing = this.findById(id);
    if (!existing) {
      throw new AuthServiceError('المورد غير موجود.', 404, 'SUPPLIER_NOT_FOUND');
    }
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE suppliers
       SET is_active = ?, archived_at = ?, updated_by = ?, updated_at = ?
       WHERE id = ?;`,
      [archived ? 0 : 1, archived ? now : null, actor.id, now, id]
    );
    return this.findById(id)!;
  }

  /**
   * Authoritative supplier payable sub-ledger posting.
   * creditIqd increases balance owed to supplier; debitIqd reduces balance owed to supplier.
   */
  public postLedgerEntry(input: {
    supplierId: number;
    entryDate: string;
    entryType: SupplierLedgerEntryType;
    referenceNumber?: string | null;
    referenceType?: string | null;
    referenceId?: number | null;
    debitIqd?: number;
    creditIqd?: number;
    descriptionAr: string;
    actorId: number | null;
  }): SupplierLedgerEntryRecord {
    return this.db.transaction(() => {
      const currentRow = this.db.get<{ current_balance_iqd: number }>(
        'SELECT current_balance_iqd FROM suppliers WHERE id = ? LIMIT 1;',
        [input.supplierId]
      );
      if (!currentRow) {
        throw new AuthServiceError('المورد غير موجود.', 404, 'SUPPLIER_NOT_FOUND');
      }

      const debit = Math.max(0, Math.trunc(input.debitIqd ?? 0));
      const credit = Math.max(0, Math.trunc(input.creditIqd ?? 0));
      const nextBalance = Number(currentRow.current_balance_iqd) + credit - debit;
      const now = new Date().toISOString();

      this.db.run(
        'UPDATE suppliers SET current_balance_iqd = ?, updated_at = ? WHERE id = ?;',
        [nextBalance, now, input.supplierId]
      );

      const inserted = this.db.run(
        `INSERT INTO supplier_ledger_entries (
          supplier_id, entry_date, entry_type, reference_number, reference_type, reference_id,
          debit_iqd, credit_iqd, balance_after_iqd, description_ar, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          input.supplierId,
          input.entryDate,
          input.entryType,
          input.referenceNumber ?? null,
          input.referenceType ?? null,
          input.referenceId ?? null,
          debit,
          credit,
          nextBalance,
          input.descriptionAr,
          input.actorId,
          now,
        ]
      );

      const row = this.db.get<LedgerRow>(
        `SELECT e.*, u.full_name AS actor_name
         FROM supplier_ledger_entries e
         LEFT JOIN users u ON u.id = e.created_by
         WHERE e.id = ? LIMIT 1;`,
        [Number(inserted.lastInsertRowid)]
      )!;
      return this.mapLedgerRow(row);
    });
  }

  public listLedger(supplierId: number, limit = 100): SupplierLedgerEntryRecord[] {
    const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
    const rows = this.db.all<LedgerRow>(
      `SELECT e.*, u.full_name AS actor_name
       FROM supplier_ledger_entries e
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.supplier_id = ?
       ORDER BY e.entry_date DESC, e.id DESC
       LIMIT ?;`,
      [supplierId, safeLimit]
    );
    return rows.map((r) => this.mapLedgerRow(r));
  }

  public getStatement(
    supplierId: number,
    options?: { fromDate?: string; toDate?: string }
  ): SupplierStatementResponse {
    const supplier = this.findById(supplierId);
    if (!supplier) {
      throw new AuthServiceError('المورد غير موجود.', 404, 'SUPPLIER_NOT_FOUND');
    }

    const fromDate = options?.fromDate?.trim() || null;
    const toDate = options?.toDate?.trim() || null;

    let openingBalancePeriodIqd = 0;
    if (fromDate) {
      const prior = this.db.get<{ net: number }>(
        `SELECT COALESCE(SUM(credit_iqd - debit_iqd), 0) AS net
         FROM supplier_ledger_entries
         WHERE supplier_id = ? AND entry_date < ?;`,
        [supplierId, fromDate]
      );
      openingBalancePeriodIqd = Number(prior?.net ?? 0);
    }

    const clauses: string[] = ['e.supplier_id = ?'];
    const params: SqlParam[] = [supplierId];
    if (fromDate) {
      clauses.push('e.entry_date >= ?');
      params.push(fromDate);
    }
    if (toDate) {
      clauses.push('e.entry_date <= ?');
      params.push(toDate);
    }

    const rows = this.db.all<LedgerRow>(
      `SELECT e.*, u.full_name AS actor_name
       FROM supplier_ledger_entries e
       LEFT JOIN users u ON u.id = e.created_by
       WHERE ${clauses.join(' AND ')}
       ORDER BY e.entry_date ASC, e.id ASC;`,
      params
    );

    const entries = rows.map((r) => this.mapLedgerRow(r));
    const totalCreditIqd = entries.reduce((sum, e) => sum + e.creditIqd, 0);
    const totalDebitIqd = entries.reduce((sum, e) => sum + e.debitIqd, 0);
    const closingBalanceIqd = openingBalancePeriodIqd + totalCreditIqd - totalDebitIqd;

    return {
      supplier,
      fromDate,
      toDate,
      openingBalancePeriodIqd,
      totalCreditIqd,
      totalDebitIqd,
      closingBalanceIqd,
      entries,
    };
  }
}
