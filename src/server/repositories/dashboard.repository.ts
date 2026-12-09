import { TABLE_LABELS_AR } from '../../shared/constants/modules';
import type {
  DailyFlowPoint,
  DashboardMetrics,
  SystemHealthSummary,
  TableCountEntry,
} from '../../shared/types/domain';
import { calculateOperationalProfit } from '../../shared/utils/financeMath';
import { DEFAULT_TIMEZONE } from '../../shared/utils/formatters';
import { resolveDateRangePreset } from '../../shared/utils/reportsMath';
import { WINDOWS_PRODUCTION_DATA_TEMPLATE } from '../config/paths';
import type { DatabaseAdapter } from '../database/types';

const ALLOWED_DOMAIN_TABLES = Object.keys(TABLE_LABELS_AR);

function getBaghdadDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function getArabicWeekdayShort(date: Date): string {
  return new Intl.DateTimeFormat('ar-IQ', {
    calendar: 'gregory',
    timeZone: DEFAULT_TIMEZONE,
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    numberingSystem: 'latn',
  }).format(date);
}

export class DashboardRepository {
  constructor(
    private readonly db: DatabaseAdapter,
    private readonly schemaVersion: number
  ) {}

  public getMetrics(): DashboardMetrics {
    const now = new Date();
    const todayKey = getBaghdadDateKey(now);
    const { fromDate: monthStart, toDate: monthEnd } = resolveDateRangePreset('this_month', {
      now,
    });

    // Today's net sales (gross after discounts minus today's returns; excluding void/draft)
    const todaySalesRow = this.db.get<{ gross_after_disc: number; count: number }>(
      `SELECT
         COALESCE(SUM(subtotal_iqd - line_discount_total_iqd - discount_iqd), 0) AS gross_after_disc,
         COUNT(*) AS count
       FROM sales_invoices
       WHERE status IN ('completed', 'returned') AND substr(invoice_date, 1, 10) = ?;`,
      [todayKey]
    );
    const todayReturnsRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(refund_total_iqd), 0) AS total
       FROM sales_returns
       WHERE status = 'completed' AND substr(return_date, 1, 10) = ?;`,
      [todayKey]
    );

    // Monthly sales, returns, historical COGS & expenses for executive dashboard KPIs
    const monthSalesRow = this.db.get<{
      count: number;
      subtotal: number;
      line_disc: number;
      inv_disc: number;
      tax: number;
      cogs: number;
    }>(
      `SELECT
         COUNT(*) AS count,
         COALESCE(SUM(subtotal_iqd), 0) AS subtotal,
         COALESCE(SUM(line_discount_total_iqd), 0) AS line_disc,
         COALESCE(SUM(discount_iqd), 0) AS inv_disc,
         COALESCE(SUM(tax_iqd), 0) AS tax,
         COALESCE(SUM(total_cost_iqd), 0) AS cogs
       FROM sales_invoices
       WHERE status IN ('completed', 'returned')
         AND substr(invoice_date, 1, 10) >= ?
         AND substr(invoice_date, 1, 10) <= ?;`,
      [monthStart, monthEnd]
    );

    const monthReturnsRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(refund_total_iqd), 0) AS total
       FROM sales_returns
       WHERE status = 'completed'
         AND substr(return_date, 1, 10) >= ?
         AND substr(return_date, 1, 10) <= ?;`,
      [monthStart, monthEnd]
    );

    const monthReturnCogsRow = this.db.get<{ resalable: number; damaged: number }>(
      `SELECT
         COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.total_cost_iqd ELSE 0 END), 0) AS resalable,
         COALESCE(SUM(CASE WHEN sri.item_condition = 'damaged' THEN sri.total_cost_iqd ELSE 0 END), 0) AS damaged
       FROM sales_return_items sri
       INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
       WHERE sr.status = 'completed'
         AND substr(sr.return_date, 1, 10) >= ?
         AND substr(sr.return_date, 1, 10) <= ?;`,
      [monthStart, monthEnd]
    );

    const monthExpensesRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(amount_iqd), 0) AS total
       FROM expenses
       WHERE status = 'posted'
         AND substr(expense_date, 1, 10) >= ?
         AND substr(expense_date, 1, 10) <= ?;`,
      [monthStart, monthEnd]
    );

    const monthPurchasesRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(total_iqd), 0) AS total
       FROM purchase_invoices
       WHERE status = 'posted'
         AND substr(invoice_date, 1, 10) >= ?
         AND substr(invoice_date, 1, 10) <= ?;`,
      [monthStart, monthEnd]
    );
    const monthPurchaseReturnsRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(total_iqd), 0) AS total
       FROM purchase_returns
       WHERE status = 'posted'
         AND substr(return_date, 1, 10) >= ?
         AND substr(return_date, 1, 10) <= ?;`,
      [monthStart, monthEnd]
    );

    const monthProfit = calculateOperationalProfit({
      grossSalesBeforeDiscountsIqd: Number(monthSalesRow?.subtotal ?? 0),
      salesDiscountsIqd:
        Number(monthSalesRow?.line_disc ?? 0) + Number(monthSalesRow?.inv_disc ?? 0),
      salesTaxCollectedIqd: Number(monthSalesRow?.tax ?? 0),
      salesReturnsIqd: Number(monthReturnsRow?.total ?? 0),
      grossCogsIqd: Number(monthSalesRow?.cogs ?? 0),
      resalableReturnedCogsIqd: Number(monthReturnCogsRow?.resalable ?? 0),
      damagedReturnedCogsIqd: Number(monthReturnCogsRow?.damaged ?? 0),
      operatingExpensesIqd: Number(monthExpensesRow?.total ?? 0),
    });

    const productsRow = this.db.get<{ count: number; inventory_val: number }>(
      `SELECT
         COUNT(*) AS count,
         COALESCE(SUM(CASE WHEN track_inventory = 1 AND current_stock_qty > 0 THEN ROUND(current_stock_qty * (CASE WHEN weighted_avg_cost_iqd > 0 THEN weighted_avg_cost_iqd ELSE cost_price_iqd END)) ELSE 0 END), 0) AS inventory_val
       FROM products
       WHERE is_active = 1;`
    );

    const lowStockRow = this.db.get<{ count: number }>(
      `SELECT COUNT(*) AS count
       FROM products
       WHERE is_active = 1 AND track_inventory = 1 AND current_stock_qty <= min_stock_qty;`
    );

    const openSessionsRow = this.db.get<{ count: number; expected: number }>(
      `SELECT COUNT(*) AS count, COALESCE(SUM(expected_closing_iqd), 0) AS expected
       FROM cash_sessions
       WHERE status = 'open';`
    );

    const customersRow = this.db.get<{ count: number; receivables: number }>(
      `SELECT
         COUNT(*) AS count,
         COALESCE(SUM(CASE WHEN current_balance_iqd > 0 THEN current_balance_iqd ELSE 0 END), 0) AS receivables
       FROM customers
       WHERE is_active = 1;`
    );

    const suppliersRow = this.db.get<{ count: number; payables: number }>(
      `SELECT
         COUNT(*) AS count,
         COALESCE(SUM(CASE WHEN current_balance_iqd > 0 THEN current_balance_iqd ELSE 0 END), 0) AS payables
       FROM suppliers
       WHERE is_active = 1;`
    );

    const todayExpensesRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(amount_iqd), 0) AS total
       FROM expenses
       WHERE status = 'posted' AND substr(expense_date, 1, 10) = ?;`,
      [todayKey]
    );

    const todayPurchasesRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(total_iqd), 0) AS total
       FROM purchase_invoices
       WHERE status = 'posted' AND substr(invoice_date, 1, 10) = ?;`,
      [todayKey]
    );

    const todaySalesNet =
      Number(todaySalesRow?.gross_after_disc ?? 0) - Number(todayReturnsRow?.total ?? 0);

    return {
      todaySalesTotal: todaySalesNet,
      todaySalesCount: Number(todaySalesRow?.count ?? 0),
      monthlySalesTotal: monthProfit.netSalesIqd,
      monthlySalesCount: Number(monthSalesRow?.count ?? 0),
      monthlyGrossProfit: monthProfit.grossProfitIqd,
      monthlyOperatingProfit: monthProfit.operatingProfitIqd,
      monthlyPurchasesTotal: Math.max(
        0,
        Number(monthPurchasesRow?.total ?? 0) - Number(monthPurchaseReturnsRow?.total ?? 0)
      ),
      monthlyExpensesTotal: monthProfit.operatingExpensesIqd,
      outstandingCustomerBalances: Number(customersRow?.receivables ?? 0),
      outstandingSupplierBalances: Number(suppliersRow?.payables ?? 0),
      currentInventoryValue: Number(productsRow?.inventory_val ?? 0),
      activeProductsCount: Number(productsRow?.count ?? 0),
      activeCashBalance: Number(openSessionsRow?.expected ?? 0),
      openCashSessionsCount: Number(openSessionsRow?.count ?? 0),
      customersCount: Number(customersRow?.count ?? 0),
      suppliersCount: Number(suppliersRow?.count ?? 0),
      lowStockCount: Number(lowStockRow?.count ?? 0),
      todayExpensesTotal: Number(todayExpensesRow?.total ?? 0),
      todayPurchasesTotal: Number(todayPurchasesRow?.total ?? 0),
    };
  }

  public getWeeklyFlow(): DailyFlowPoint[] {
    const now = new Date();
    const points: DailyFlowPoint[] = [];

    for (let offset = 6; offset >= 0; offset -= 1) {
      const target = new Date(now.getTime() - offset * 24 * 60 * 60 * 1000);
      const dateKey = getBaghdadDateKey(target);

      const salesRow = this.db.get<{ total: number }>(
        `SELECT COALESCE(SUM(subtotal_iqd - line_discount_total_iqd - discount_iqd), 0) AS total
         FROM sales_invoices
         WHERE status IN ('completed', 'returned') AND substr(invoice_date, 1, 10) = ?;`,
        [dateKey]
      );

      const returnsRow = this.db.get<{ total: number }>(
        `SELECT COALESCE(SUM(refund_total_iqd), 0) AS total
         FROM sales_returns
         WHERE status = 'completed' AND substr(return_date, 1, 10) = ?;`,
        [dateKey]
      );

      const purchasesRow = this.db.get<{ total: number }>(
        `SELECT COALESCE(SUM(total_iqd), 0) AS total
         FROM purchase_invoices
         WHERE status = 'posted' AND substr(invoice_date, 1, 10) = ?;`,
        [dateKey]
      );

      const expensesRow = this.db.get<{ total: number }>(
        `SELECT COALESCE(SUM(amount_iqd), 0) AS total
         FROM expenses
         WHERE status = 'posted' AND substr(expense_date, 1, 10) = ?;`,
        [dateKey]
      );

      points.push({
        dateIso: dateKey,
        labelAr: getArabicWeekdayShort(target),
        salesTotal: Number(salesRow?.total ?? 0) - Number(returnsRow?.total ?? 0),
        purchasesTotal: Number(purchasesRow?.total ?? 0),
        expensesTotal: Number(expensesRow?.total ?? 0),
      });
    }

    return points;
  }

  public getSystemHealth(): SystemHealthSummary {
    const integrity = this.db.checkIntegrity();

    const tableCounts: TableCountEntry[] = ALLOWED_DOMAIN_TABLES.map((tableName) => {
      const row = this.db.get<{ count: number }>(`SELECT COUNT(*) AS count FROM "${tableName}";`);
      return {
        tableName,
        labelAr: TABLE_LABELS_AR[tableName] ?? tableName,
        rowCount: Number(row?.count ?? 0),
      };
    });

    const countOf = (name: string): number =>
      tableCounts.find((entry) => entry.tableName === name)?.rowCount ?? 0;

    return {
      driverName: this.db.driverName,
      schemaVersion: this.schemaVersion,
      integrityStatus: integrity.ok ? 'ok' : 'error',
      foreignKeysEnabled: integrity.foreignKeysEnabled,
      journalMode: integrity.journalMode,
      dataDirectoryDisplay: WINDOWS_PRODUCTION_DATA_TEMPLATE,
      totalTablesCount: tableCounts.length,
      rolesCount: countOf('roles'),
      unitsCount: countOf('units'),
      sequencesCount: countOf('document_sequences'),
      auditLogsCount: countOf('audit_logs'),
      tableCounts,
    };
  }
}
