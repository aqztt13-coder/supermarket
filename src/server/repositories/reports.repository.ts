import { EXPENSE_PAYMENT_METHOD_LABELS_AR } from '../../shared/types/finance';
import type {
  FinancialBIReport,
  InventoryAnalyticsBIReport,
  ProfitBIReport,
  PurchaseBIReport,
  ReportFilterOptionsResponse,
  ReportFilterParams,
  SalesAnalyticsBIReport,
  SalesGranularity,
} from '../../shared/types/reports';
import { calculateOperationalProfit } from '../../shared/utils/financeMath';
import { DEFAULT_TIMEZONE } from '../../shared/utils/formatters';
import {
  classifyInventoryVelocity,
  computeAverageInvoiceValue,
  resolveDateRangePreset,
} from '../../shared/utils/reportsMath';
import type { DatabaseAdapter, SqlParam } from '../database/types';
import { AccountingRepository } from './accounting.repository';

const PAYMENT_METHOD_LABELS_AR: Record<string, string> = {
  cash: 'نقدي',
  card: 'بطاقة مصرفية',
  wallet: 'دفع إلكتروني / محفظة',
  transfer: 'تحويل مصرفي',
  credit: 'آجل (ذمم عملاء)',
};

const STOCK_MOVEMENT_LABELS_AR: Record<string, string> = {
  purchase: 'مشتريات واردة',
  sale: 'مبيعات صادرة',
  return: 'مرتجع',
  adjustment_in: 'تسوية زيادة',
  adjustment_out: 'تسوية نقص',
  count_variance: 'فارق جرد',
  opening: 'رصيد افتتاحي',
};

const PURCHASE_RETURN_SETTLEMENT_LABELS_AR: Record<string, string> = {
  credit_balance: 'خصم من رصيد المورد',
  cash_refund: 'استرداد نقدي',
  transfer_refund: 'استرداد بتحويل مصرفي',
};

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

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + days));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1 || 2026, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2 || 2026, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000));
}

function roundQty(val: number): number {
  return Math.round((val + Number.EPSILON) * 1000) / 1000;
}

function periodKeyFromDate(isoDate: string, granularity: SalesGranularity): string {
  const day = isoDate.slice(0, 10);
  if (granularity === 'daily') return day;
  if (granularity === 'monthly') return day.slice(0, 7);
  if (granularity === 'yearly') return day.slice(0, 4);
  // Weekly: group by Saturday start of week
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const daysSinceSat = (dt.getUTCDay() + 1) % 7;
  return addDaysIso(day, -daysSinceSat);
}

function formatPeriodLabelAr(periodKey: string, granularity: SalesGranularity): string {
  if (granularity === 'yearly') return `سنة ${periodKey}`;
  if (granularity === 'monthly') return periodKey;
  if (granularity === 'weekly') return `أسبوع ${periodKey}`;
  return periodKey;
}

export class ReportsRepository {
  private readonly accountingRepo: AccountingRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.accountingRepo = new AccountingRepository(db);
  }

  private resolveRange(filters?: ReportFilterParams): { fromDate: string; toDate: string } {
    if (filters?.preset && filters.preset !== 'custom') {
      return resolveDateRangePreset(filters.preset);
    }
    if (filters?.fromDate || filters?.toDate) {
      return resolveDateRangePreset('custom', {
        customFrom: filters.fromDate,
        customTo: filters.toDate,
      });
    }
    return resolveDateRangePreset('this_month');
  }

  public getFilterOptions(): ReportFilterOptionsResponse {
    const products = this.db
      .all<{ id: number; name_ar: string; sku: string }>(
        `SELECT id, name_ar, sku FROM products WHERE is_active = 1 ORDER BY name_ar ASC LIMIT 500;`
      )
      .map((r) => ({ id: Number(r.id), nameAr: r.name_ar, sku: r.sku }));

    const categories = this.db
      .all<{ id: number; name_ar: string }>(
        `SELECT id, name_ar FROM categories WHERE is_active = 1 ORDER BY name_ar ASC LIMIT 200;`
      )
      .map((r) => ({ id: Number(r.id), nameAr: r.name_ar }));

    const suppliers = this.db
      .all<{ id: number; name_ar: string; code: string }>(
        `SELECT id, name_ar, code FROM suppliers WHERE is_active = 1 ORDER BY name_ar ASC LIMIT 200;`
      )
      .map((r) => ({ id: Number(r.id), nameAr: r.name_ar, code: r.code }));

    const customers = this.db
      .all<{ id: number; name_ar: string; code: string }>(
        `SELECT id, name_ar, code FROM customers WHERE is_active = 1 ORDER BY name_ar ASC LIMIT 300;`
      )
      .map((r) => ({ id: Number(r.id), nameAr: r.name_ar, code: r.code }));

    const cashiers = this.db
      .all<{ id: number; full_name: string; role_name_ar: string }>(
        `SELECT u.id, u.full_name, r.name_ar AS role_name_ar
         FROM users u
         INNER JOIN roles r ON r.id = u.role_id
         ORDER BY u.full_name ASC;`
      )
      .map((r) => ({ id: Number(r.id), fullName: r.full_name, roleNameAr: r.role_name_ar }));

    return {
      products,
      categories,
      suppliers,
      customers,
      cashiers,
      paymentMethods: [
        { value: 'cash', labelAr: 'نقدي' },
        { value: 'card', labelAr: 'بطاقة مصرفية' },
        { value: 'wallet', labelAr: 'دفع إلكتروني / محفظة' },
        { value: 'transfer', labelAr: 'تحويل مصرفي' },
        { value: 'credit', labelAr: 'آجل (ذمم عملاء)' },
      ],
    };
  }

  /**
   * Builds reusable SQL filter clause for finalized sales invoices (alias `inv`).
   * Strictly excludes 'draft' and 'void' invoices so cancelled invoices NEVER inflate active sales.
   */
  private buildSalesInvoiceWhere(
    fromDate: string,
    toDate: string,
    filters?: ReportFilterParams,
    alias = 'inv'
  ): { whereSql: string; params: SqlParam[] } {
    const clauses: string[] = [
      `${alias}.status IN ('completed', 'returned')`,
      `substr(${alias}.invoice_date, 1, 10) >= ?`,
      `substr(${alias}.invoice_date, 1, 10) <= ?`,
    ];
    const params: SqlParam[] = [fromDate, toDate];

    if (filters?.customerId) {
      clauses.push(`${alias}.customer_id = ?`);
      params.push(filters.customerId);
    }
    if (filters?.cashierId) {
      clauses.push(`${alias}.created_by = ?`);
      params.push(filters.cashierId);
    }
    if (filters?.paymentMethod && filters.paymentMethod !== 'all') {
      if (filters.paymentMethod === 'credit') {
        clauses.push(
          `(${alias}.balance_due_iqd > 0 OR EXISTS (SELECT 1 FROM sales_payments spf WHERE spf.sales_invoice_id = ${alias}.id AND spf.status = 'posted' AND spf.payment_method = 'credit'))`
        );
      } else {
        clauses.push(
          `EXISTS (SELECT 1 FROM sales_payments spf WHERE spf.sales_invoice_id = ${alias}.id AND spf.status = 'posted' AND spf.payment_method = ?)`
        );
        params.push(filters.paymentMethod);
      }
    }
    if (filters?.productId) {
      clauses.push(
        `EXISTS (SELECT 1 FROM sales_items sif WHERE sif.sales_invoice_id = ${alias}.id AND sif.product_id = ?)`
      );
      params.push(filters.productId);
    }
    if (filters?.categoryId) {
      clauses.push(
        `EXISTS (SELECT 1 FROM sales_items sif INNER JOIN products pf ON pf.id = sif.product_id WHERE sif.sales_invoice_id = ${alias}.id AND pf.category_id = ?)`
      );
      params.push(filters.categoryId);
    }

    return { whereSql: clauses.join(' AND '), params };
  }

  private buildSalesReturnWhere(
    fromDate: string,
    toDate: string,
    filters?: ReportFilterParams,
    srAlias = 'sr',
    invAlias = 'inv'
  ): { whereSql: string; params: SqlParam[] } {
    const clauses: string[] = [
      `${srAlias}.status = 'completed'`,
      `substr(${srAlias}.return_date, 1, 10) >= ?`,
      `substr(${srAlias}.return_date, 1, 10) <= ?`,
    ];
    const params: SqlParam[] = [fromDate, toDate];

    if (filters?.customerId) {
      clauses.push(`${srAlias}.customer_id = ?`);
      params.push(filters.customerId);
    }
    if (filters?.cashierId) {
      clauses.push(`${invAlias}.created_by = ?`);
      params.push(filters.cashierId);
    }
    if (filters?.paymentMethod && filters.paymentMethod !== 'all') {
      if (filters.paymentMethod === 'credit') {
        clauses.push(`${srAlias}.refund_method = 'customer_credit'`);
      } else {
        clauses.push(`${srAlias}.refund_method = ?`);
        params.push(filters.paymentMethod);
      }
    }
    if (filters?.productId) {
      clauses.push(
        `EXISTS (SELECT 1 FROM sales_return_items srif WHERE srif.sales_return_id = ${srAlias}.id AND srif.product_id = ?)`
      );
      params.push(filters.productId);
    }
    if (filters?.categoryId) {
      clauses.push(
        `EXISTS (SELECT 1 FROM sales_return_items srif INNER JOIN products pf ON pf.id = srif.product_id WHERE srif.sales_return_id = ${srAlias}.id AND pf.category_id = ?)`
      );
      params.push(filters.categoryId);
    }

    return { whereSql: clauses.join(' AND '), params };
  }

  // ============================================================================
  // 1. SALES ANALYTICS BI
  // ============================================================================
  public getSalesAnalytics(filters?: ReportFilterParams): SalesAnalyticsBIReport {
    const { fromDate, toDate } = this.resolveRange(filters);
    const granularity: SalesGranularity = filters?.granularity ?? 'daily';
    const invFilter = this.buildSalesInvoiceWhere(fromDate, toDate, filters, 'inv');
    const retFilter = this.buildSalesReturnWhere(fromDate, toDate, filters, 'sr', 'inv');
    const isLineScoped = Boolean(filters?.productId || filters?.categoryId);

    // Count cancelled/void invoices separately (strictly excluded from active sales totals)
    const cancelledRow = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM sales_invoices inv
       WHERE inv.status = 'void'
         AND substr(inv.invoice_date, 1, 10) >= ?
         AND substr(inv.invoice_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    // Invoice-level totals (guaranteed zero double-counting because no 1:N join)
    const invTotals = this.db.get<{
      cnt: number;
      subtotal: number;
      line_disc: number;
      inv_disc: number;
      tax: number;
      total: number;
      unpaid: number;
    }>(
      `SELECT
         COUNT(*) AS cnt,
         COALESCE(SUM(inv.subtotal_iqd), 0) AS subtotal,
         COALESCE(SUM(inv.line_discount_total_iqd), 0) AS line_disc,
         COALESCE(SUM(inv.discount_iqd), 0) AS inv_disc,
         COALESCE(SUM(inv.tax_iqd), 0) AS tax,
         COALESCE(SUM(inv.total_iqd), 0) AS total,
         COALESCE(SUM(inv.balance_due_iqd), 0) AS unpaid
       FROM sales_invoices inv
       WHERE ${invFilter.whereSql};`,
      invFilter.params
    );

    // Line-scoped totals if product or category filter is active
    const lineItemClauses: string[] = [];
    const lineItemParams: SqlParam[] = [...invFilter.params];
    if (filters?.productId) {
      lineItemClauses.push('si.product_id = ?');
      lineItemParams.push(filters.productId);
    }
    if (filters?.categoryId) {
      lineItemClauses.push('p.category_id = ?');
      lineItemParams.push(filters.categoryId);
    }
    const extraLineWhere = lineItemClauses.length > 0 ? `AND ${lineItemClauses.join(' AND ')}` : '';

    const itemsTotals = this.db.get<{
      qty: number;
      gross: number;
      disc: number;
      net_lines: number;
    }>(
      `SELECT
         COALESCE(SUM(si.base_quantity), 0) AS qty,
         COALESCE(SUM(si.line_total_iqd + si.discount_iqd), 0) AS gross,
         COALESCE(SUM(si.discount_iqd), 0) AS disc,
         COALESCE(SUM(si.line_total_iqd), 0) AS net_lines
       FROM sales_items si
       INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
       INNER JOIN products p ON p.id = si.product_id
       WHERE ${invFilter.whereSql} ${extraLineWhere};`,
      lineItemParams
    );

    // Returns total (invoice-level vs line-scoped)
    const retTotals = this.db.get<{ cnt: number; refund_total: number }>(
      `SELECT COUNT(*) AS cnt, COALESCE(SUM(sr.refund_total_iqd), 0) AS refund_total
       FROM sales_returns sr
       INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
       WHERE ${retFilter.whereSql};`,
      retFilter.params
    );

    const retLineClauses: string[] = [];
    const retLineParams: SqlParam[] = [...retFilter.params];
    if (filters?.productId) {
      retLineClauses.push('sri.product_id = ?');
      retLineParams.push(filters.productId);
    }
    if (filters?.categoryId) {
      retLineClauses.push('p.category_id = ?');
      retLineParams.push(filters.categoryId);
    }
    const extraRetLineWhere =
      retLineClauses.length > 0 ? `AND ${retLineClauses.join(' AND ')}` : '';

    const retItemsTotals = this.db.get<{ refund_lines: number }>(
      `SELECT COALESCE(SUM(sri.line_total_iqd), 0) AS refund_lines
       FROM sales_return_items sri
       INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
       INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
       INNER JOIN products p ON p.id = sri.product_id
       WHERE ${retFilter.whereSql} ${extraRetLineWhere};`,
      retLineParams
    );

    // Payment method breakdown strictly from posted sales_payments on matched invoices (excluding unpaid balance from cash received)
    const paymentRows = this.db.all<{ method: string; cnt: number; total: number }>(
      `SELECT sp.payment_method AS method, COUNT(*) AS cnt, COALESCE(SUM(sp.amount_iqd), 0) AS total
       FROM sales_payments sp
       INNER JOIN sales_invoices inv ON inv.id = sp.sales_invoice_id
       WHERE sp.status = 'posted' AND ${invFilter.whereSql}
       GROUP BY sp.payment_method
       ORDER BY total DESC;`,
      invFilter.params
    );

    let cashReceivedIqd = 0;
    let nonCashReceivedIqd = 0;
    let creditRecordedPayments = 0;
    const payMap = new Map<string, { cnt: number; amount: number }>();
    for (const r of paymentRows) {
      const amt = Number(r.total ?? 0);
      payMap.set(r.method, { cnt: Number(r.cnt ?? 0), amount: amt });
      if (r.method === 'cash') cashReceivedIqd += amt;
      else if (r.method === 'card' || r.method === 'wallet' || r.method === 'transfer') {
        nonCashReceivedIqd += amt;
      } else if (r.method === 'credit') {
        creditRecordedPayments += amt;
      }
    }
    const unpaidCreditIqd = Math.max(creditRecordedPayments, Number(invTotals?.unpaid ?? 0));
    if (unpaidCreditIqd > 0) {
      const unpaidCntRow = this.db.get<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM sales_invoices inv WHERE inv.balance_due_iqd > 0 AND ${invFilter.whereSql};`,
        invFilter.params
      );
      payMap.set('credit', {
        cnt: Math.max(payMap.get('credit')?.cnt ?? 0, Number(unpaidCntRow?.cnt ?? 0)),
        amount: unpaidCreditIqd,
      });
    }

    const totalPayAmt = Array.from(payMap.values()).reduce((s, v) => s + v.amount, 0);
    const byPaymentMethod = ['cash', 'card', 'wallet', 'transfer', 'credit']
      .map((method) => {
        const entry = payMap.get(method) ?? { cnt: 0, amount: 0 };
        return {
          method,
          labelAr: PAYMENT_METHOD_LABELS_AR[method] ?? method,
          transactionsCount: entry.cnt,
          amountIqd: entry.amount,
          isCashReceived: method === 'cash',
          sharePercent: totalPayAmt > 0 ? Math.round((entry.amount / totalPayAmt) * 1000) / 10 : 0,
        };
      })
      .filter((m) => m.amountIqd > 0 || m.transactionsCount > 0);

    const completedInvoicesCount = Number(invTotals?.cnt ?? 0);
    const grossSalesBeforeDiscountsIqd = isLineScoped
      ? Number(itemsTotals?.gross ?? 0)
      : Number(invTotals?.subtotal ?? 0);
    const totalDiscountsIqd = isLineScoped
      ? Number(itemsTotals?.disc ?? 0)
      : Number(invTotals?.line_disc ?? 0) + Number(invTotals?.inv_disc ?? 0);
    const salesTaxIqd = isLineScoped ? 0 : Number(invTotals?.tax ?? 0);
    const grossSalesAfterDiscountsIqd = Math.max(
      0,
      grossSalesBeforeDiscountsIqd - totalDiscountsIqd
    );
    const salesReturnsIqd = isLineScoped
      ? Number(retItemsTotals?.refund_lines ?? 0)
      : Number(retTotals?.refund_total ?? 0);
    const netSalesIqd = grossSalesAfterDiscountsIqd - salesReturnsIqd;

    // Time series grouped by requested granularity (daily, weekly, monthly, yearly)
    const periodMap = new Map<
      string,
      { invoicesCount: number; grossSalesIqd: number; discountsIqd: number; returnsIqd: number }
    >();
    const ensurePeriod = (key: string) => {
      let p = periodMap.get(key);
      if (!p) {
        p = { invoicesCount: 0, grossSalesIqd: 0, discountsIqd: 0, returnsIqd: 0 };
        periodMap.set(key, p);
      }
      return p;
    };

    const dailyInvRows = isLineScoped
      ? this.db.all<{ day: string; cnt: number; gross: number; disc: number }>(
          `SELECT substr(inv.invoice_date, 1, 10) AS day,
                  COUNT(DISTINCT inv.id) AS cnt,
                  COALESCE(SUM(si.line_total_iqd + si.discount_iqd), 0) AS gross,
                  COALESCE(SUM(si.discount_iqd), 0) AS disc
           FROM sales_items si
           INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
           INNER JOIN products p ON p.id = si.product_id
           WHERE ${invFilter.whereSql} ${extraLineWhere}
           GROUP BY day;`,
          lineItemParams
        )
      : this.db.all<{ day: string; cnt: number; gross: number; disc: number }>(
          `SELECT substr(inv.invoice_date, 1, 10) AS day,
                  COUNT(*) AS cnt,
                  COALESCE(SUM(inv.subtotal_iqd), 0) AS gross,
                  COALESCE(SUM(inv.line_discount_total_iqd + inv.discount_iqd), 0) AS disc
           FROM sales_invoices inv
           WHERE ${invFilter.whereSql}
           GROUP BY day;`,
          invFilter.params
        );

    for (const r of dailyInvRows) {
      const pk = periodKeyFromDate(r.day, granularity);
      const entry = ensurePeriod(pk);
      entry.invoicesCount += Number(r.cnt ?? 0);
      entry.grossSalesIqd += Number(r.gross ?? 0);
      entry.discountsIqd += Number(r.disc ?? 0);
    }

    const dailyRetRows = isLineScoped
      ? this.db.all<{ day: string; ret_total: number }>(
          `SELECT substr(sr.return_date, 1, 10) AS day,
                  COALESCE(SUM(sri.line_total_iqd), 0) AS ret_total
           FROM sales_return_items sri
           INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
           INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
           INNER JOIN products p ON p.id = sri.product_id
           WHERE ${retFilter.whereSql} ${extraRetLineWhere}
           GROUP BY day;`,
          retLineParams
        )
      : this.db.all<{ day: string; ret_total: number }>(
          `SELECT substr(sr.return_date, 1, 10) AS day,
                  COALESCE(SUM(sr.refund_total_iqd), 0) AS ret_total
           FROM sales_returns sr
           INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
           WHERE ${retFilter.whereSql}
           GROUP BY day;`,
          retFilter.params
        );

    for (const r of dailyRetRows) {
      const pk = periodKeyFromDate(r.day, granularity);
      const entry = ensurePeriod(pk);
      entry.returnsIqd += Number(r.ret_total ?? 0);
    }

    const timeSeries = Array.from(periodMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([periodKey, v]) => ({
        periodKey,
        labelAr: formatPeriodLabelAr(periodKey, granularity),
        invoicesCount: v.invoicesCount,
        grossSalesIqd: v.grossSalesIqd,
        discountsIqd: v.discountsIqd,
        returnsIqd: v.returnsIqd,
        netSalesIqd: v.grossSalesIqd - v.discountsIqd - v.returnsIqd,
      }));

    // Sales by Product (subtracting returns per product)
    const prodSalesRows = this.db.all<{
      product_id: number;
      sku: string;
      name_ar: string;
      category_name_ar: string | null;
      qty: number;
      gross: number;
      disc: number;
      net_before_ret: number;
    }>(
      `SELECT p.id AS product_id, p.sku, p.name_ar, c.name_ar AS category_name_ar,
              COALESCE(SUM(si.base_quantity), 0) AS qty,
              COALESCE(SUM(si.line_total_iqd + si.discount_iqd), 0) AS gross,
              COALESCE(SUM(si.discount_iqd), 0) AS disc,
              COALESCE(SUM(si.line_total_iqd), 0) AS net_before_ret
       FROM sales_items si
       INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
       INNER JOIN products p ON p.id = si.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${invFilter.whereSql} ${extraLineWhere}
       GROUP BY p.id, p.sku, p.name_ar, c.name_ar
       ORDER BY net_before_ret DESC
       LIMIT 100;`,
      lineItemParams
    );

    const prodRetRows = this.db.all<{ product_id: number; ret_qty: number; ret_amt: number }>(
      `SELECT sri.product_id,
              COALESCE(SUM(sri.base_quantity), 0) AS ret_qty,
              COALESCE(SUM(sri.line_total_iqd), 0) AS ret_amt
       FROM sales_return_items sri
       INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
       INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
       INNER JOIN products p ON p.id = sri.product_id
       WHERE ${retFilter.whereSql} ${extraRetLineWhere}
       GROUP BY sri.product_id;`,
      retLineParams
    );
    const prodRetMap = new Map<number, { qty: number; amt: number }>();
    for (const r of prodRetRows) {
      prodRetMap.set(Number(r.product_id), {
        qty: roundQty(Number(r.ret_qty ?? 0)),
        amt: Number(r.ret_amt ?? 0),
      });
    }

    const byProduct = prodSalesRows
      .map((r) => {
        const ret = prodRetMap.get(Number(r.product_id)) ?? { qty: 0, amt: 0 };
        const qtySold = roundQty(Number(r.qty ?? 0));
        return {
          productId: Number(r.product_id),
          sku: r.sku,
          productNameAr: r.name_ar,
          categoryNameAr: r.category_name_ar || 'غير مصنف',
          quantitySold: qtySold,
          returnedQty: ret.qty,
          netQty: roundQty(Math.max(0, qtySold - ret.qty)),
          grossSalesIqd: Number(r.gross ?? 0),
          discountsIqd: Number(r.disc ?? 0),
          returnsIqd: ret.amt,
          netSalesIqd: Number(r.net_before_ret ?? 0) - ret.amt,
        };
      })
      .sort((a, b) => b.netSalesIqd - a.netSalesIqd);

    // Sales by Category
    const catSalesRows = this.db.all<{
      category_id: number | null;
      category_name_ar: string | null;
      inv_cnt: number;
      qty: number;
      net_before_ret: number;
    }>(
      `SELECT p.category_id, c.name_ar AS category_name_ar,
              COUNT(DISTINCT inv.id) AS inv_cnt,
              COALESCE(SUM(si.base_quantity), 0) AS qty,
              COALESCE(SUM(si.line_total_iqd), 0) AS net_before_ret
       FROM sales_items si
       INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
       INNER JOIN products p ON p.id = si.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${invFilter.whereSql} ${extraLineWhere}
       GROUP BY p.category_id, c.name_ar;`,
      lineItemParams
    );

    const catRetRows = this.db.all<{ category_id: number | null; ret_amt: number }>(
      `SELECT p.category_id, COALESCE(SUM(sri.line_total_iqd), 0) AS ret_amt
       FROM sales_return_items sri
       INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
       INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
       INNER JOIN products p ON p.id = sri.product_id
       WHERE ${retFilter.whereSql} ${extraRetLineWhere}
       GROUP BY p.category_id;`,
      retLineParams
    );
    const catRetMap = new Map<string, number>();
    for (const r of catRetRows) {
      catRetMap.set(String(r.category_id ?? 'null'), Number(r.ret_amt ?? 0));
    }

    const rawByCategory = catSalesRows.map((r) => {
      const key = String(r.category_id ?? 'null');
      const net = Number(r.net_before_ret ?? 0) - (catRetMap.get(key) ?? 0);
      return {
        categoryId: r.category_id !== null ? Number(r.category_id) : null,
        categoryNameAr: r.category_name_ar || 'غير مصنف',
        invoicesCount: Number(r.inv_cnt ?? 0),
        quantitySold: roundQty(Number(r.qty ?? 0)),
        netSalesIqd: net,
      };
    });
    const totalCatNet = rawByCategory.reduce((s, c) => s + Math.max(0, c.netSalesIqd), 0);
    const byCategory = rawByCategory
      .map((c) => ({
        ...c,
        sharePercent:
          totalCatNet > 0 ? Math.round((Math.max(0, c.netSalesIqd) / totalCatNet) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.netSalesIqd - a.netSalesIqd);

    // Sales by Cashier
    const cashierSalesRows = this.db.all<{
      cashier_id: number | null;
      cashier_name: string | null;
      cnt: number;
      gross: number;
      disc: number;
    }>(
      `SELECT inv.created_by AS cashier_id,
              COALESCE(inv.cashier_name_snapshot, u.full_name, 'مستخدم النظام') AS cashier_name,
              COUNT(*) AS cnt,
              COALESCE(SUM(inv.subtotal_iqd), 0) AS gross,
              COALESCE(SUM(inv.line_discount_total_iqd + inv.discount_iqd), 0) AS disc
       FROM sales_invoices inv
       LEFT JOIN users u ON u.id = inv.created_by
       WHERE ${invFilter.whereSql}
       GROUP BY inv.created_by, cashier_name
       ORDER BY gross DESC;`,
      invFilter.params
    );

    const cashierRetRows = this.db.all<{ cashier_id: number | null; ret_amt: number }>(
      `SELECT inv.created_by AS cashier_id, COALESCE(SUM(sr.refund_total_iqd), 0) AS ret_amt
       FROM sales_returns sr
       INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
       WHERE ${retFilter.whereSql}
       GROUP BY inv.created_by;`,
      retFilter.params
    );
    const cashierRetMap = new Map<string, number>();
    for (const r of cashierRetRows) {
      cashierRetMap.set(String(r.cashier_id ?? 'null'), Number(r.ret_amt ?? 0));
    }

    const byCashier = cashierSalesRows.map((r) => {
      const cnt = Number(r.cnt ?? 0);
      const gross = Number(r.gross ?? 0);
      const disc = Number(r.disc ?? 0);
      const ret = cashierRetMap.get(String(r.cashier_id ?? 'null')) ?? 0;
      const net = gross - disc - ret;
      return {
        cashierId: r.cashier_id !== null ? Number(r.cashier_id) : null,
        cashierNameAr: r.cashier_name || 'مستخدم النظام',
        invoicesCount: cnt,
        grossSalesIqd: gross,
        discountsIqd: disc,
        returnsIqd: ret,
        netSalesIqd: net,
        averageInvoiceIqd: computeAverageInvoiceValue(net, cnt),
      };
    });

    return {
      fromDate,
      toDate,
      granularity,
      summary: {
        completedInvoicesCount,
        cancelledInvoicesCount: Number(cancelledRow?.cnt ?? 0),
        returnsCount: Number(retTotals?.cnt ?? 0),
        grossSalesBeforeDiscountsIqd,
        totalDiscountsIqd,
        salesTaxIqd,
        grossSalesAfterDiscountsIqd,
        salesReturnsIqd,
        netSalesIqd,
        cashReceivedIqd,
        nonCashReceivedIqd,
        unpaidCreditIqd,
        averageInvoiceValueIqd: computeAverageInvoiceValue(netSalesIqd, completedInvoicesCount),
        itemsSoldQty: roundQty(Number(itemsTotals?.qty ?? 0)),
        reconciledInvoiceTotalIqd: Number(invTotals?.total ?? 0),
      },
      timeSeries,
      byProduct,
      byCategory,
      byCashier,
      byPaymentMethod,
    };
  }

  // ============================================================================
  // 2. INVENTORY ANALYTICS BI
  // ============================================================================
  public getInventoryAnalytics(filters?: ReportFilterParams): InventoryAnalyticsBIReport {
    const { fromDate, toDate } = this.resolveRange(filters);
    const today = todayBaghdadIso();
    const soonThreshold = addDaysIso(today, 30);

    const prodClauses = ['p.is_active = 1', 'p.track_inventory = 1'];
    const prodParams: SqlParam[] = [];
    if (filters?.productId) {
      prodClauses.push('p.id = ?');
      prodParams.push(filters.productId);
    }
    if (filters?.categoryId) {
      prodClauses.push('p.category_id = ?');
      prodParams.push(filters.categoryId);
    }

    const products = this.db.all<{
      id: number;
      sku: string;
      name_ar: string;
      category_name_ar: string | null;
      unit_symbol_ar: string;
      current_stock_qty: number;
      min_stock_qty: number;
      cost_price_iqd: number;
      weighted_avg_cost_iqd: number;
      sale_price_iqd: number;
      last_movement_at: string | null;
    }>(
      `SELECT p.id, p.sku, p.name_ar, c.name_ar AS category_name_ar,
              u.symbol_ar AS unit_symbol_ar, p.current_stock_qty, p.min_stock_qty,
              p.cost_price_iqd, p.weighted_avg_cost_iqd, p.sale_price_iqd,
              (SELECT MAX(sm.created_at) FROM stock_movements sm WHERE sm.product_id = p.id) AS last_movement_at
       FROM products p
       INNER JOIN units u ON u.id = p.base_unit_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${prodClauses.join(' AND ')}
       ORDER BY p.name_ar ASC;`,
      prodParams
    );

    // Net sold quantity & net sales in reporting period per product (active sales minus returns)
    const soldRows = this.db.all<{ product_id: number; sold_qty: number; net_sales: number }>(
      `SELECT si.product_id,
              COALESCE(SUM(si.base_quantity - si.returned_base_qty), 0) AS sold_qty,
              COALESCE(SUM(si.line_total_iqd), 0) AS net_sales
       FROM sales_items si
       INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
       WHERE inv.status IN ('completed', 'returned')
         AND substr(inv.invoice_date, 1, 10) >= ?
         AND substr(inv.invoice_date, 1, 10) <= ?
       GROUP BY si.product_id;`,
      [fromDate, toDate]
    );
    const soldMap = new Map<number, { qty: number; netSales: number }>();
    for (const r of soldRows) {
      soldMap.set(Number(r.product_id), {
        qty: roundQty(Math.max(0, Number(r.sold_qty ?? 0))),
        netSales: Number(r.net_sales ?? 0),
      });
    }

    let totalStockUnits = 0;
    let totalInventoryValuationIqd = 0;
    let potentialRetailValueIqd = 0;

    const currentStock: InventoryAnalyticsBIReport['currentStock'] = [];
    const lowStockProducts: InventoryAnalyticsBIReport['lowStockProducts'] = [];
    const outOfStockProducts: InventoryAnalyticsBIReport['outOfStockProducts'] = [];
    const fastMovingProducts: InventoryAnalyticsBIReport['fastMovingProducts'] = [];
    const slowMovingProducts: InventoryAnalyticsBIReport['slowMovingProducts'] = [];
    const deadStockProducts: InventoryAnalyticsBIReport['deadStockProducts'] = [];

    for (const p of products) {
      const pid = Number(p.id);
      const stockQty = roundQty(Number(p.current_stock_qty ?? 0));
      const minQty = roundQty(Number(p.min_stock_qty ?? 0));
      const cost =
        Number(p.weighted_avg_cost_iqd ?? 0) > 0
          ? Number(p.weighted_avg_cost_iqd)
          : Number(p.cost_price_iqd ?? 0);
      const sale = Number(p.sale_price_iqd ?? 0);
      const valuation = stockQty > 0 ? Math.round(stockQty * cost) : 0;
      const retailVal = stockQty > 0 ? Math.round(stockQty * sale) : 0;

      totalStockUnits += Math.max(0, stockQty);
      totalInventoryValuationIqd += valuation;
      potentialRetailValueIqd += retailVal;

      const soldInfo = soldMap.get(pid) ?? { qty: 0, netSales: 0 };
      const vel = classifyInventoryVelocity(soldInfo.qty, stockQty);

      const stockStatus: 'ok' | 'low' | 'out' =
        stockQty <= 0 ? 'out' : stockQty <= minQty ? 'low' : 'ok';
      const stockStatusLabelAr =
        stockStatus === 'out'
          ? 'نافد من المخزون'
          : stockStatus === 'low'
            ? 'منخفض المخزون'
            : 'متوفر';

      const catName = p.category_name_ar || 'غير مصنف';

      currentStock.push({
        productId: pid,
        sku: p.sku,
        productNameAr: p.name_ar,
        categoryNameAr: catName,
        unitSymbolAr: p.unit_symbol_ar,
        currentStockQty: stockQty,
        minStockQty: minQty,
        costPriceIqd: cost,
        salePriceIqd: sale,
        valuationIqd: valuation,
        soldQtyInRange: soldInfo.qty,
        velocityStatus: vel.status,
        velocityLabelAr: vel.labelAr,
        stockStatus,
        stockStatusLabelAr,
      });

      if (stockStatus === 'out') {
        outOfStockProducts.push({
          productId: pid,
          sku: p.sku,
          productNameAr: p.name_ar,
          categoryNameAr: catName,
          minStockQty: minQty,
          unitSymbolAr: p.unit_symbol_ar,
        });
      } else if (stockStatus === 'low') {
        lowStockProducts.push({
          productId: pid,
          sku: p.sku,
          productNameAr: p.name_ar,
          categoryNameAr: catName,
          currentStockQty: stockQty,
          minStockQty: minQty,
          shortageQty: roundQty(Math.max(0, minQty - stockQty)),
          unitSymbolAr: p.unit_symbol_ar,
        });
      }

      if (vel.status === 'fast') {
        fastMovingProducts.push({
          productId: pid,
          sku: p.sku,
          productNameAr: p.name_ar,
          categoryNameAr: catName,
          soldQty: soldInfo.qty,
          netSalesIqd: soldInfo.netSales,
          currentStockQty: stockQty,
        });
      } else if (vel.status === 'slow') {
        slowMovingProducts.push({
          productId: pid,
          sku: p.sku,
          productNameAr: p.name_ar,
          categoryNameAr: catName,
          soldQty: soldInfo.qty,
          currentStockQty: stockQty,
          valuationIqd: valuation,
        });
      } else if (vel.status === 'dead') {
        deadStockProducts.push({
          productId: pid,
          sku: p.sku,
          productNameAr: p.name_ar,
          categoryNameAr: catName,
          currentStockQty: stockQty,
          valuationIqd: valuation,
          lastMovementAt: p.last_movement_at,
        });
      }
    }

    fastMovingProducts.sort((a, b) => b.soldQty - a.soldQty);
    slowMovingProducts.sort((a, b) => b.valuationIqd - a.valuationIqd);
    deadStockProducts.sort((a, b) => b.valuationIqd - a.valuationIqd);

    // Expired & Expiring Soon batches
    const batchClauses = ['pb.remaining_qty > 0', 'pb.expiry_date IS NOT NULL', 'p.is_active = 1'];
    const batchParams: SqlParam[] = [];
    if (filters?.productId) {
      batchClauses.push('pb.product_id = ?');
      batchParams.push(filters.productId);
    }
    if (filters?.categoryId) {
      batchClauses.push('p.category_id = ?');
      batchParams.push(filters.categoryId);
    }

    const batches = this.db.all<{
      id: number;
      product_id: number;
      product_name_ar: string;
      batch_number: string | null;
      expiry_date: string;
      remaining_qty: number;
      unit_cost_iqd: number;
    }>(
      `SELECT pb.id, pb.product_id, p.name_ar AS product_name_ar,
              pb.batch_number, pb.expiry_date, pb.remaining_qty, pb.unit_cost_iqd
       FROM product_batches pb
       INNER JOIN products p ON p.id = pb.product_id
       WHERE ${batchClauses.join(' AND ')}
       ORDER BY pb.expiry_date ASC;`,
      batchParams
    );

    const expiredBatches: InventoryAnalyticsBIReport['expiredBatches'] = [];
    const expiringSoonBatches: InventoryAnalyticsBIReport['expiringSoonBatches'] = [];

    for (const b of batches) {
      const remQty = roundQty(Number(b.remaining_qty ?? 0));
      const unitCost = Number(b.unit_cost_iqd ?? 0);
      const valRisk = Math.round(remQty * unitCost);
      const expDay = b.expiry_date.slice(0, 10);

      if (expDay < today) {
        expiredBatches.push({
          batchId: Number(b.id),
          productId: Number(b.product_id),
          productNameAr: b.product_name_ar,
          batchNumber: b.batch_number || `B-${b.id}`,
          expiryDate: expDay,
          quantityRemaining: remQty,
          unitCostIqd: unitCost,
          valueAtRiskIqd: valRisk,
        });
      } else if (expDay <= soonThreshold) {
        expiringSoonBatches.push({
          batchId: Number(b.id),
          productId: Number(b.product_id),
          productNameAr: b.product_name_ar,
          batchNumber: b.batch_number || `B-${b.id}`,
          expiryDate: expDay,
          daysRemaining: Math.max(0, daysBetweenIso(today, expDay)),
          quantityRemaining: remQty,
          unitCostIqd: unitCost,
          valueAtRiskIqd: valRisk,
        });
      }
    }

    // Inventory movement history in date range
    const movClauses = [
      'substr(sm.created_at, 1, 10) >= ?',
      'substr(sm.created_at, 1, 10) <= ?',
    ];
    const movParams: SqlParam[] = [fromDate, toDate];
    if (filters?.productId) {
      movClauses.push('sm.product_id = ?');
      movParams.push(filters.productId);
    }
    if (filters?.categoryId) {
      movClauses.push('p.category_id = ?');
      movParams.push(filters.categoryId);
    }

    const movementRows = this.db.all<{
      id: number;
      created_at: string;
      product_name_ar: string;
      sku: string;
      movement_type: string;
      quantity_delta: number;
      quantity_after: number;
      unit_cost_iqd: number;
      reference_type: string | null;
      reference_id: number | null;
      actor_name: string | null;
    }>(
      `SELECT sm.id, sm.created_at, p.name_ar AS product_name_ar, p.sku,
              sm.movement_type, sm.quantity_delta, sm.quantity_after, sm.unit_cost_iqd,
              sm.reference_type, sm.reference_id, u.full_name AS actor_name
       FROM stock_movements sm
       INNER JOIN products p ON p.id = sm.product_id
       LEFT JOIN users u ON u.id = sm.created_by
       WHERE ${movClauses.join(' AND ')}
       ORDER BY sm.id DESC
       LIMIT 150;`,
      movParams
    );

    const movementHistory = movementRows.map((m) => ({
      id: Number(m.id),
      createdAt: m.created_at,
      productNameAr: m.product_name_ar,
      sku: m.sku,
      movementType: m.movement_type,
      movementTypeLabelAr: STOCK_MOVEMENT_LABELS_AR[m.movement_type] ?? m.movement_type,
      quantityDelta: roundQty(Number(m.quantity_delta ?? 0)),
      balanceAfter: roundQty(Number(m.quantity_after ?? 0)),
      unitCostIqd: Number(m.unit_cost_iqd ?? 0),
      referenceNumber:
        m.reference_type && m.reference_id ? `${m.reference_type}#${m.reference_id}` : null,
      actorNameAr: m.actor_name || 'مستخدم النظام',
    }));

    return {
      fromDate,
      toDate,
      summary: {
        totalTrackedProducts: currentStock.length,
        totalStockUnits: roundQty(totalStockUnits),
        totalInventoryValuationIqd,
        potentialRetailValueIqd,
        lowStockCount: lowStockProducts.length,
        outOfStockCount: outOfStockProducts.length,
        expiredBatchesCount: expiredBatches.length,
        expiringSoonBatchesCount: expiringSoonBatches.length,
        fastMovingCount: fastMovingProducts.length,
        slowMovingCount: slowMovingProducts.length,
        deadStockCount: deadStockProducts.length,
      },
      currentStock,
      lowStockProducts,
      outOfStockProducts,
      expiredBatches,
      expiringSoonBatches,
      fastMovingProducts,
      slowMovingProducts,
      deadStockProducts,
      movementHistory,
    };
  }

  // ============================================================================
  // 3. PROFIT REPORTS BI (Strictly Historical Costing — Immutable Snapshots)
  // ============================================================================
  public getProfitReport(filters?: ReportFilterParams): ProfitBIReport {
    const { fromDate, toDate } = this.resolveRange(filters);
    const invFilter = this.buildSalesInvoiceWhere(fromDate, toDate, filters, 'inv');
    const retFilter = this.buildSalesReturnWhere(fromDate, toDate, filters, 'sr', 'inv');
    const isLineScoped = Boolean(filters?.productId || filters?.categoryId);

    const lineClauses: string[] = [];
    const lineParams: SqlParam[] = [...invFilter.params];
    if (filters?.productId) {
      lineClauses.push('si.product_id = ?');
      lineParams.push(filters.productId);
    }
    if (filters?.categoryId) {
      lineClauses.push('p.category_id = ?');
      lineParams.push(filters.categoryId);
    }
    const extraLineWhere = lineClauses.length > 0 ? `AND ${lineClauses.join(' AND ')}` : '';

    const retLineClauses: string[] = [];
    const retLineParams: SqlParam[] = [...retFilter.params];
    if (filters?.productId) {
      retLineClauses.push('sri.product_id = ?');
      retLineParams.push(filters.productId);
    }
    if (filters?.categoryId) {
      retLineClauses.push('p.category_id = ?');
      retLineParams.push(filters.categoryId);
    }
    const extraRetLineWhere =
      retLineClauses.length > 0 ? `AND ${retLineClauses.join(' AND ')}` : '';

    // Overall summary (strictly using historical sales_invoices.total_cost_iqd / sales_items.total_cost_iqd)
    const invAgg = isLineScoped
      ? this.db.get<{ gross: number; disc: number; tax: number; cogs: number }>(
          `SELECT
             COALESCE(SUM(si.line_total_iqd + si.discount_iqd), 0) AS gross,
             COALESCE(SUM(si.discount_iqd), 0) AS disc,
             0 AS tax,
             COALESCE(SUM(si.total_cost_iqd), 0) AS cogs
           FROM sales_items si
           INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
           INNER JOIN products p ON p.id = si.product_id
           WHERE ${invFilter.whereSql} ${extraLineWhere};`,
          lineParams
        )
      : this.db.get<{ gross: number; disc: number; tax: number; cogs: number }>(
          `SELECT
             COALESCE(SUM(inv.subtotal_iqd), 0) AS gross,
             COALESCE(SUM(inv.line_discount_total_iqd + inv.discount_iqd), 0) AS disc,
             COALESCE(SUM(inv.tax_iqd), 0) AS tax,
             COALESCE(SUM(inv.total_cost_iqd), 0) AS cogs
           FROM sales_invoices inv
           WHERE ${invFilter.whereSql};`,
          invFilter.params
        );

    const retAgg = isLineScoped
      ? this.db.get<{ refund: number; resalable_cogs: number; damaged_cogs: number }>(
          `SELECT
             COALESCE(SUM(sri.line_total_iqd), 0) AS refund,
             COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.total_cost_iqd ELSE 0 END), 0) AS resalable_cogs,
             COALESCE(SUM(CASE WHEN sri.item_condition = 'damaged' THEN sri.total_cost_iqd ELSE 0 END), 0) AS damaged_cogs
           FROM sales_return_items sri
           INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
           INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
           INNER JOIN products p ON p.id = sri.product_id
           WHERE ${retFilter.whereSql} ${extraRetLineWhere};`,
          retLineParams
        )
      : this.db.get<{ refund: number; resalable_cogs: number; damaged_cogs: number }>(
          `SELECT
             COALESCE((
               SELECT SUM(sr2.refund_total_iqd)
               FROM sales_returns sr2
               INNER JOIN sales_invoices inv2 ON inv2.id = sr2.sales_invoice_id
               WHERE sr2.id IN (
                 SELECT sr.id FROM sales_returns sr INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id WHERE ${retFilter.whereSql}
               )
             ), 0) AS refund,
             COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.total_cost_iqd ELSE 0 END), 0) AS resalable_cogs,
             COALESCE(SUM(CASE WHEN sri.item_condition = 'damaged' THEN sri.total_cost_iqd ELSE 0 END), 0) AS damaged_cogs
           FROM sales_return_items sri
           INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
           INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
           WHERE ${retFilter.whereSql};`,
          [...retFilter.params, ...retFilter.params]
        );

    const expRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(amount_iqd), 0) AS total
       FROM expenses
       WHERE status = 'posted'
         AND substr(expense_date, 1, 10) >= ?
         AND substr(expense_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    const profitCalc = calculateOperationalProfit({
      grossSalesBeforeDiscountsIqd: Number(invAgg?.gross ?? 0),
      salesDiscountsIqd: Number(invAgg?.disc ?? 0),
      salesTaxCollectedIqd: Number(invAgg?.tax ?? 0),
      salesReturnsIqd: Number(retAgg?.refund ?? 0),
      grossCogsIqd: Number(invAgg?.cogs ?? 0),
      resalableReturnedCogsIqd: Number(retAgg?.resalable_cogs ?? 0),
      damagedReturnedCogsIqd: Number(retAgg?.damaged_cogs ?? 0),
      operatingExpensesIqd: Number(expRow?.total ?? 0),
    });

    // Profit by Date
    const dayMap = new Map<string, { netSales: number; cogs: number; expenses: number }>();
    const ensureDay = (d: string) => {
      let e = dayMap.get(d);
      if (!e) {
        e = { netSales: 0, cogs: 0, expenses: 0 };
        dayMap.set(d, e);
      }
      return e;
    };

    const dailySales = isLineScoped
      ? this.db.all<{ day: string; net_sales: number; cogs: number }>(
          `SELECT substr(inv.invoice_date, 1, 10) AS day,
                  COALESCE(SUM(si.line_total_iqd), 0) AS net_sales,
                  COALESCE(SUM(si.total_cost_iqd), 0) AS cogs
           FROM sales_items si
           INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
           INNER JOIN products p ON p.id = si.product_id
           WHERE ${invFilter.whereSql} ${extraLineWhere}
           GROUP BY day;`,
          lineParams
        )
      : this.db.all<{ day: string; net_sales: number; cogs: number }>(
          `SELECT substr(inv.invoice_date, 1, 10) AS day,
                  COALESCE(SUM(inv.subtotal_iqd - inv.line_discount_total_iqd - inv.discount_iqd), 0) AS net_sales,
                  COALESCE(SUM(inv.total_cost_iqd), 0) AS cogs
           FROM sales_invoices inv
           WHERE ${invFilter.whereSql}
           GROUP BY day;`,
          invFilter.params
        );
    for (const r of dailySales) {
      const d = ensureDay(r.day);
      d.netSales += Number(r.net_sales ?? 0);
      d.cogs += Number(r.cogs ?? 0);
    }

    const dailyRet = this.db.all<{ day: string; refund: number; resalable_cogs: number }>(
      `SELECT substr(sr.return_date, 1, 10) AS day,
              COALESCE(SUM(sri.line_total_iqd), 0) AS refund,
              COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.total_cost_iqd ELSE 0 END), 0) AS resalable_cogs
       FROM sales_return_items sri
       INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
       INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
       INNER JOIN products p ON p.id = sri.product_id
       WHERE ${retFilter.whereSql} ${extraRetLineWhere}
       GROUP BY day;`,
      retLineParams
    );
    for (const r of dailyRet) {
      const d = ensureDay(r.day);
      d.netSales -= Number(r.refund ?? 0);
      d.cogs = Math.max(0, d.cogs - Number(r.resalable_cogs ?? 0));
    }

    const dailyExp = this.db.all<{ day: string; total: number }>(
      `SELECT substr(expense_date, 1, 10) AS day, COALESCE(SUM(amount_iqd), 0) AS total
       FROM expenses
       WHERE status = 'posted'
         AND substr(expense_date, 1, 10) >= ?
         AND substr(expense_date, 1, 10) <= ?
       GROUP BY day;`,
      [fromDate, toDate]
    );
    for (const r of dailyExp) {
      ensureDay(r.day).expenses += Number(r.total ?? 0);
    }

    const byDate = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => {
        const gp = v.netSales - v.cogs;
        const op = gp - v.expenses;
        return {
          date,
          netSalesIqd: v.netSales,
          cogsIqd: v.cogs,
          grossProfitIqd: gp,
          operatingExpensesIqd: v.expenses,
          operatingProfitIqd: op,
          grossMarginPercent: v.netSales > 0 ? Math.round((gp / v.netSales) * 1000) / 10 : 0,
        };
      });

    // Profit by Product (historical COGS minus resalable returned COGS)
    const prodSales = this.db.all<{
      product_id: number;
      sku: string;
      name_ar: string;
      category_name_ar: string | null;
      qty: number;
      sales: number;
      cogs: number;
    }>(
      `SELECT p.id AS product_id, p.sku, p.name_ar, c.name_ar AS category_name_ar,
              COALESCE(SUM(si.base_quantity), 0) AS qty,
              COALESCE(SUM(si.line_total_iqd), 0) AS sales,
              COALESCE(SUM(si.total_cost_iqd), 0) AS cogs
       FROM sales_items si
       INNER JOIN sales_invoices inv ON inv.id = si.sales_invoice_id
       INNER JOIN products p ON p.id = si.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${invFilter.whereSql} ${extraLineWhere}
       GROUP BY p.id, p.sku, p.name_ar, c.name_ar;`,
      lineParams
    );

    const prodRets = this.db.all<{
      product_id: number;
      ret_qty: number;
      ret_sales: number;
      resalable_cogs: number;
    }>(
      `SELECT sri.product_id,
              COALESCE(SUM(sri.base_quantity), 0) AS ret_qty,
              COALESCE(SUM(sri.line_total_iqd), 0) AS ret_sales,
              COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.total_cost_iqd ELSE 0 END), 0) AS resalable_cogs
       FROM sales_return_items sri
       INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
       INNER JOIN sales_invoices inv ON inv.id = sr.sales_invoice_id
       INNER JOIN products p ON p.id = sri.product_id
       WHERE ${retFilter.whereSql} ${extraRetLineWhere}
       GROUP BY sri.product_id;`,
      retLineParams
    );
    const prodRetMap = new Map<
      number,
      { qty: number; sales: number; resalableCogs: number }
    >();
    for (const r of prodRets) {
      prodRetMap.set(Number(r.product_id), {
        qty: roundQty(Number(r.ret_qty ?? 0)),
        sales: Number(r.ret_sales ?? 0),
        resalableCogs: Number(r.resalable_cogs ?? 0),
      });
    }

    const byProduct = prodSales
      .map((r) => {
        const ret = prodRetMap.get(Number(r.product_id)) ?? {
          qty: 0,
          sales: 0,
          resalableCogs: 0,
        };
        const netQty = roundQty(Math.max(0, Number(r.qty ?? 0) - ret.qty));
        const netSales = Number(r.sales ?? 0) - ret.sales;
        const netCogs = Math.max(0, Number(r.cogs ?? 0) - ret.resalableCogs);
        const gp = netSales - netCogs;
        return {
          productId: Number(r.product_id),
          sku: r.sku,
          productNameAr: r.name_ar,
          categoryNameAr: r.category_name_ar || 'غير مصنف',
          netQtySold: netQty,
          netSalesIqd: netSales,
          historicalCogsIqd: netCogs,
          grossProfitIqd: gp,
          marginPercent: netSales > 0 ? Math.round((gp / netSales) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => b.grossProfitIqd - a.grossProfitIqd);

    // Profit by Category
    const catMap = new Map<
      string,
      { categoryId: number | null; nameAr: string; netSales: number; cogs: number }
    >();
    for (const r of prodSales) {
      const catRow = this.db.get<{ category_id: number | null }>(
        'SELECT category_id FROM products WHERE id = ?;',
        [r.product_id]
      );
      const cid = catRow?.category_id !== null && catRow?.category_id !== undefined ? Number(catRow.category_id) : null;
      const key = String(cid ?? 'null');
      const ret = prodRetMap.get(Number(r.product_id)) ?? { qty: 0, sales: 0, resalableCogs: 0 };
      const cur = catMap.get(key) ?? {
        categoryId: cid,
        nameAr: r.category_name_ar || 'غير مصنف',
        netSales: 0,
        cogs: 0,
      };
      cur.netSales += Number(r.sales ?? 0) - ret.sales;
      cur.cogs += Math.max(0, Number(r.cogs ?? 0) - ret.resalableCogs);
      catMap.set(key, cur);
    }

    const totalPositiveCatProfit = Array.from(catMap.values()).reduce(
      (s, c) => s + Math.max(0, c.netSales - c.cogs),
      0
    );

    const byCategory = Array.from(catMap.values())
      .map((c) => {
        const gp = c.netSales - c.cogs;
        return {
          categoryId: c.categoryId,
          categoryNameAr: c.nameAr,
          netSalesIqd: c.netSales,
          historicalCogsIqd: c.cogs,
          grossProfitIqd: gp,
          marginPercent: c.netSales > 0 ? Math.round((gp / c.netSales) * 1000) / 10 : 0,
          shareOfProfitPercent:
            totalPositiveCatProfit > 0
              ? Math.round((Math.max(0, gp) / totalPositiveCatProfit) * 1000) / 10
              : 0,
        };
      })
      .sort((a, b) => b.grossProfitIqd - a.grossProfitIqd);

    return {
      fromDate,
      toDate,
      summary: {
        grossSalesBeforeDiscountsIqd: profitCalc.grossSalesBeforeDiscountsIqd,
        salesDiscountsIqd: profitCalc.salesDiscountsIqd,
        salesReturnsIqd: profitCalc.salesReturnsIqd,
        netSalesIqd: profitCalc.netSalesIqd,
        grossHistoricalCogsIqd: profitCalc.grossCogsIqd,
        resalableReturnedCogsIqd: profitCalc.resalableReturnedCogsIqd,
        damagedReturnedCogsIqd: profitCalc.damagedReturnedCogsIqd,
        netCostOfGoodsSoldIqd: profitCalc.netCostOfGoodsSoldIqd,
        grossProfitIqd: profitCalc.grossProfitIqd,
        grossMarginPercent: profitCalc.grossMarginPercent,
        operatingExpensesIqd: profitCalc.operatingExpensesIqd,
        operatingProfitIqd: profitCalc.operatingProfitIqd,
        operatingMarginPercent: profitCalc.operatingMarginPercent,
      },
      byDate,
      byProduct,
      byCategory,
    };
  }

  // ============================================================================
  // 4. PURCHASE REPORTS BI
  // ============================================================================
  public getPurchaseReport(filters?: ReportFilterParams): PurchaseBIReport {
    const { fromDate, toDate } = this.resolveRange(filters);

    const piClauses = [
      "pi.status = 'posted'",
      'substr(pi.invoice_date, 1, 10) >= ?',
      'substr(pi.invoice_date, 1, 10) <= ?',
    ];
    const piParams: SqlParam[] = [fromDate, toDate];
    if (filters?.supplierId) {
      piClauses.push('pi.supplier_id = ?');
      piParams.push(filters.supplierId);
    }
    if (filters?.productId) {
      piClauses.push(
        'EXISTS (SELECT 1 FROM purchase_items pif WHERE pif.purchase_invoice_id = pi.id AND pif.product_id = ?)'
      );
      piParams.push(filters.productId);
    }
    if (filters?.categoryId) {
      piClauses.push(
        'EXISTS (SELECT 1 FROM purchase_items pif INNER JOIN products pf ON pf.id = pif.product_id WHERE pif.purchase_invoice_id = pi.id AND pf.category_id = ?)'
      );
      piParams.push(filters.categoryId);
    }
    const piWhere = piClauses.join(' AND ');

    const voidCountRow = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM purchase_invoices pi
       WHERE pi.status = 'void'
         AND substr(pi.invoice_date, 1, 10) >= ?
         AND substr(pi.invoice_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    const piAgg = this.db.get<{
      cnt: number;
      subtotal: number;
      line_disc: number;
      inv_disc: number;
      tax: number;
      add_costs: number;
      total: number;
      due: number;
    }>(
      `SELECT
         COUNT(*) AS cnt,
         COALESCE(SUM(pi.subtotal_iqd), 0) AS subtotal,
         COALESCE(SUM(pi.line_discount_total_iqd), 0) AS line_disc,
         COALESCE(SUM(pi.discount_iqd), 0) AS inv_disc,
         COALESCE(SUM(pi.tax_iqd), 0) AS tax,
         COALESCE(SUM(pi.additional_costs_iqd), 0) AS add_costs,
         COALESCE(SUM(pi.total_iqd), 0) AS total,
         COALESCE(SUM(pi.balance_due_iqd), 0) AS due
       FROM purchase_invoices pi
       WHERE ${piWhere};`,
      piParams
    );

    const prClauses = [
      "pr.status = 'posted'",
      'substr(pr.return_date, 1, 10) >= ?',
      'substr(pr.return_date, 1, 10) <= ?',
    ];
    const prParams: SqlParam[] = [fromDate, toDate];
    if (filters?.supplierId) {
      prClauses.push('pr.supplier_id = ?');
      prParams.push(filters.supplierId);
    }
    const prWhere = prClauses.join(' AND ');

    const prRows = this.db.all<{
      id: number;
      return_number: string;
      return_date: string;
      supplier_name_ar: string;
      invoice_number: string;
      total_iqd: number;
      settlement_type: string;
      reason_ar: string | null;
    }>(
      `SELECT pr.id, pr.return_number, pr.return_date, s.name_ar AS supplier_name_ar,
              pi.invoice_number, pr.total_iqd, pr.settlement_type, pr.reason_ar
       FROM purchase_returns pr
       INNER JOIN suppliers s ON s.id = pr.supplier_id
       INNER JOIN purchase_invoices pi ON pi.id = pr.purchase_invoice_id
       WHERE ${prWhere}
       ORDER BY pr.return_date DESC, pr.id DESC
       LIMIT 100;`,
      prParams
    );

    const spClauses = [
      "sp.status = 'posted'",
      'substr(sp.payment_date, 1, 10) >= ?',
      'substr(sp.payment_date, 1, 10) <= ?',
    ];
    const spParams: SqlParam[] = [fromDate, toDate];
    if (filters?.supplierId) {
      spClauses.push('sp.supplier_id = ?');
      spParams.push(filters.supplierId);
    }
    if (filters?.paymentMethod && filters.paymentMethod !== 'all') {
      spClauses.push('sp.payment_method = ?');
      spParams.push(filters.paymentMethod);
    }
    const spWhere = spClauses.join(' AND ');

    const spRows = this.db.all<{
      id: number;
      payment_number: string;
      payment_date: string;
      supplier_name_ar: string;
      invoice_number: string | null;
      amount_iqd: number;
      payment_method: string;
      reference_number: string | null;
      actor_name: string | null;
    }>(
      `SELECT sp.id, sp.payment_number, sp.payment_date, s.name_ar AS supplier_name_ar,
              pi.invoice_number, sp.amount_iqd, sp.payment_method, sp.reference_number,
              u.full_name AS actor_name
       FROM supplier_payments sp
       INNER JOIN suppliers s ON s.id = sp.supplier_id
       LEFT JOIN purchase_invoices pi ON pi.id = sp.purchase_invoice_id
       LEFT JOIN users u ON u.id = sp.created_by
       WHERE ${spWhere}
       ORDER BY sp.payment_date DESC, sp.id DESC
       LIMIT 150;`,
      spParams
    );

    const purchaseReturnsTotalIqd = prRows.reduce((s, r) => s + Number(r.total_iqd ?? 0), 0);
    const supplierPaymentsTotalIqd = spRows.reduce((s, r) => s + Number(r.amount_iqd ?? 0), 0);
    const totalPurchasesIqd = Number(piAgg?.total ?? 0);

    // Purchases by Date
    const dateMap = new Map<
      string,
      {
        invoicesCount: number;
        purchasesTotalIqd: number;
        additionalCostsIqd: number;
        returnsTotalIqd: number;
        paymentsTotalIqd: number;
      }
    >();
    const ensureDay = (d: string) => {
      let e = dateMap.get(d);
      if (!e) {
        e = {
          invoicesCount: 0,
          purchasesTotalIqd: 0,
          additionalCostsIqd: 0,
          returnsTotalIqd: 0,
          paymentsTotalIqd: 0,
        };
        dateMap.set(d, e);
      }
      return e;
    };

    const piDaily = this.db.all<{ day: string; cnt: number; total: number; add_costs: number }>(
      `SELECT substr(pi.invoice_date, 1, 10) AS day, COUNT(*) AS cnt,
              COALESCE(SUM(pi.total_iqd), 0) AS total,
              COALESCE(SUM(pi.additional_costs_iqd), 0) AS add_costs
       FROM purchase_invoices pi
       WHERE ${piWhere}
       GROUP BY day;`,
      piParams
    );
    for (const r of piDaily) {
      const e = ensureDay(r.day);
      e.invoicesCount += Number(r.cnt ?? 0);
      e.purchasesTotalIqd += Number(r.total ?? 0);
      e.additionalCostsIqd += Number(r.add_costs ?? 0);
    }

    for (const r of prRows) {
      ensureDay(r.return_date.slice(0, 10)).returnsTotalIqd += Number(r.total_iqd ?? 0);
    }
    for (const r of spRows) {
      ensureDay(r.payment_date.slice(0, 10)).paymentsTotalIqd += Number(r.amount_iqd ?? 0);
    }

    const byDate = Array.from(dateMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({
        date,
        invoicesCount: v.invoicesCount,
        purchasesTotalIqd: v.purchasesTotalIqd,
        additionalCostsIqd: v.additionalCostsIqd,
        returnsTotalIqd: v.returnsTotalIqd,
        netPurchasesIqd: v.purchasesTotalIqd - v.returnsTotalIqd,
        paymentsTotalIqd: v.paymentsTotalIqd,
      }));

    // Purchases by Supplier
    const bySupRows = this.db.all<{
      supplier_id: number;
      code: string;
      name_ar: string;
      current_balance_iqd: number;
      cnt: number;
      total: number;
    }>(
      `SELECT s.id AS supplier_id, s.code, s.name_ar, s.current_balance_iqd,
              COUNT(pi.id) AS cnt, COALESCE(SUM(pi.total_iqd), 0) AS total
       FROM purchase_invoices pi
       INNER JOIN suppliers s ON s.id = pi.supplier_id
       WHERE ${piWhere}
       GROUP BY s.id, s.code, s.name_ar, s.current_balance_iqd
       ORDER BY total DESC;`,
      piParams
    );

    const retBySup = this.db.all<{ supplier_id: number; total: number }>(
      `SELECT pr.supplier_id, COALESCE(SUM(pr.total_iqd), 0) AS total
       FROM purchase_returns pr
       WHERE ${prWhere}
       GROUP BY pr.supplier_id;`,
      prParams
    );
    const retSupMap = new Map<number, number>(
      retBySup.map((r) => [Number(r.supplier_id), Number(r.total ?? 0)])
    );

    const payBySup = this.db.all<{ supplier_id: number; total: number }>(
      `SELECT sp.supplier_id, COALESCE(SUM(sp.amount_iqd), 0) AS total
       FROM supplier_payments sp
       WHERE ${spWhere}
       GROUP BY sp.supplier_id;`,
      spParams
    );
    const paySupMap = new Map<number, number>(
      payBySup.map((r) => [Number(r.supplier_id), Number(r.total ?? 0)])
    );

    const bySupplier = bySupRows.map((r) => {
      const sid = Number(r.supplier_id);
      const pur = Number(r.total ?? 0);
      const ret = retSupMap.get(sid) ?? 0;
      return {
        supplierId: sid,
        supplierCode: r.code,
        supplierNameAr: r.name_ar,
        invoicesCount: Number(r.cnt ?? 0),
        purchasesTotalIqd: pur,
        returnsTotalIqd: ret,
        netPurchasesIqd: pur - ret,
        paymentsInRangeIqd: paySupMap.get(sid) ?? 0,
        currentBalanceIqd: Number(r.current_balance_iqd ?? 0),
      };
    });

    return {
      fromDate,
      toDate,
      summary: {
        postedInvoicesCount: Number(piAgg?.cnt ?? 0),
        cancelledInvoicesCount: Number(voidCountRow?.cnt ?? 0),
        returnsCount: prRows.length,
        grossPurchasesSubtotalIqd: Number(piAgg?.subtotal ?? 0),
        discountsIqd: Number(piAgg?.line_disc ?? 0) + Number(piAgg?.inv_disc ?? 0),
        taxIqd: Number(piAgg?.tax ?? 0),
        additionalCostsIqd: Number(piAgg?.add_costs ?? 0),
        totalPurchasesIqd,
        purchaseReturnsIqd: purchaseReturnsTotalIqd,
        netPurchasesIqd: totalPurchasesIqd - purchaseReturnsTotalIqd,
        supplierPaymentsTotalIqd,
        outstandingPurchasesDueIqd: Number(piAgg?.due ?? 0),
      },
      byDate,
      bySupplier,
      purchaseReturns: prRows.map((r) => ({
        id: Number(r.id),
        returnNumber: r.return_number,
        returnDate: r.return_date,
        supplierNameAr: r.supplier_name_ar,
        purchaseInvoiceNumber: r.invoice_number,
        totalIqd: Number(r.total_iqd ?? 0),
        settlementTypeLabelAr:
          PURCHASE_RETURN_SETTLEMENT_LABELS_AR[r.settlement_type] ?? r.settlement_type,
        reason: r.reason_ar,
      })),
      supplierPayments: spRows.map((r) => ({
        id: Number(r.id),
        paymentNumber: r.payment_number,
        paymentDate: r.payment_date,
        supplierNameAr: r.supplier_name_ar,
        invoiceNumber: r.invoice_number,
        amountIqd: Number(r.amount_iqd ?? 0),
        paymentMethod: r.payment_method,
        paymentMethodLabelAr:
          EXPENSE_PAYMENT_METHOD_LABELS_AR[r.payment_method as 'cash' | 'transfer' | 'card'] ??
          PAYMENT_METHOD_LABELS_AR[r.payment_method] ??
          r.payment_method,
        referenceNumber: r.reference_number,
        actorNameAr: r.actor_name || 'مستخدم النظام',
      })),
    };
  }

  // ============================================================================
  // 5. FINANCIAL REPORTS BI (Reuses OperationalAccountingReport + Distribution)
  // ============================================================================
  public getFinancialReport(filters?: ReportFilterParams): FinancialBIReport {
    const { fromDate, toDate } = this.resolveRange(filters);
    const base = this.accountingRepo.getOperationalReport({ fromDate, toDate });

    const totalInflow = base.paymentMethodSummary.reduce(
      (s, m) => s + m.salesInflowIqd + m.customerReceiptsInflowIqd,
      0
    );

    const paymentMethodDistribution = base.paymentMethodSummary
      .map((m) => {
        const inflow = m.salesInflowIqd + m.customerReceiptsInflowIqd;
        return {
          method: m.method,
          labelAr: m.labelAr,
          inflowIqd: inflow,
          sharePercent: totalInflow > 0 ? Math.round((inflow / totalInflow) * 1000) / 10 : 0,
        };
      })
      .filter((m) => m.inflowIqd > 0);

    return {
      ...base,
      paymentMethodDistribution,
    };
  }
}
