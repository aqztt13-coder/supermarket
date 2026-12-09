import type { OperationalAccountingReport } from '../../shared/types/finance';
import { calculateOperationalProfit } from '../../shared/utils/financeMath';
import { DEFAULT_TIMEZONE } from '../../shared/utils/formatters';
import type { DatabaseAdapter } from '../database/types';
import { CashRegisterRepository } from './cashRegister.repository';

function baghdadIsoDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export class AccountingRepository {
  private readonly cashRegisterRepo: CashRegisterRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.cashRegisterRepo = new CashRegisterRepository(db);
  }

  public getOperationalReport(options?: {
    fromDate?: string;
    toDate?: string;
  }): OperationalAccountingReport {
    const now = new Date();
    const defaultTo = baghdadIsoDate(now);
    const defaultFrom = baghdadIsoDate(new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000));

    const fromDate = options?.fromDate || defaultFrom;
    const toDate = options?.toDate || defaultTo;

    // 1. Sales Revenue, Discounts, Tax & Historical COGS (strictly from immutable sales_invoices & sales_items snapshots)
    const salesAgg = this.db.get<{
      completed_count: number;
      subtotal_iqd: number;
      line_discounts_iqd: number;
      invoice_discounts_iqd: number;
      tax_iqd: number;
      total_cogs_iqd: number;
    }>(
      `SELECT
         COUNT(*) AS completed_count,
         COALESCE(SUM(subtotal_iqd), 0) AS subtotal_iqd,
         COALESCE(SUM(line_discount_total_iqd), 0) AS line_discounts_iqd,
         COALESCE(SUM(discount_iqd), 0) AS invoice_discounts_iqd,
         COALESCE(SUM(tax_iqd), 0) AS tax_iqd,
         COALESCE(SUM(total_cost_iqd), 0) AS total_cogs_iqd
       FROM sales_invoices
       WHERE status IN ('completed', 'returned')
         AND substr(invoice_date, 1, 10) >= ?
         AND substr(invoice_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    // 2. Sales Returns & Historical Returned COGS (separating resalable vs damaged)
    const returnsAgg = this.db.get<{
      returns_count: number;
      refund_total_iqd: number;
    }>(
      `SELECT
         COUNT(*) AS returns_count,
         COALESCE(SUM(refund_total_iqd), 0) AS refund_total_iqd
       FROM sales_returns
       WHERE status = 'completed'
         AND substr(return_date, 1, 10) >= ?
         AND substr(return_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    const returnCogsAgg = this.db.get<{
      resalable_cogs_iqd: number;
      damaged_cogs_iqd: number;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN sri.item_condition = 'resalable' THEN sri.total_cost_iqd ELSE 0 END), 0) AS resalable_cogs_iqd,
         COALESCE(SUM(CASE WHEN sri.item_condition = 'damaged' THEN sri.total_cost_iqd ELSE 0 END), 0) AS damaged_cogs_iqd
       FROM sales_return_items sri
       INNER JOIN sales_returns sr ON sr.id = sri.sales_return_id
       WHERE sr.status = 'completed'
         AND substr(sr.return_date, 1, 10) >= ?
         AND substr(sr.return_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    // 3. Operating Expenses (STRICTLY from expenses table; NEVER includes inventory purchases!)
    const expensesAgg = this.db.get<{
      expenses_count: number;
      total_expenses_iqd: number;
    }>(
      `SELECT COUNT(*) AS expenses_count, COALESCE(SUM(amount_iqd), 0) AS total_expenses_iqd
       FROM expenses
       WHERE status = 'posted'
         AND substr(expense_date, 1, 10) >= ?
         AND substr(expense_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    const profitCalc = calculateOperationalProfit({
      grossSalesBeforeDiscountsIqd: Number(salesAgg?.subtotal_iqd ?? 0),
      salesDiscountsIqd:
        Number(salesAgg?.line_discounts_iqd ?? 0) + Number(salesAgg?.invoice_discounts_iqd ?? 0),
      salesTaxCollectedIqd: Number(salesAgg?.tax_iqd ?? 0),
      salesReturnsIqd: Number(returnsAgg?.refund_total_iqd ?? 0),
      grossCogsIqd: Number(salesAgg?.total_cogs_iqd ?? 0),
      resalableReturnedCogsIqd: Number(returnCogsAgg?.resalable_cogs_iqd ?? 0),
      damagedReturnedCogsIqd: Number(returnCogsAgg?.damaged_cogs_iqd ?? 0),
      operatingExpensesIqd: Number(expensesAgg?.total_expenses_iqd ?? 0),
    });

    // 4. Inventory Purchases Separation (Asset Acquisition — distinct from Operating Expenses)
    const purchasesAgg = this.db.get<{ total_iqd: number }>(
      `SELECT COALESCE(SUM(total_iqd), 0) AS total_iqd
       FROM purchase_invoices
       WHERE status = 'posted'
         AND substr(invoice_date, 1, 10) >= ?
         AND substr(invoice_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    const purchaseReturnsAgg = this.db.get<{ total_iqd: number }>(
      `SELECT COALESCE(SUM(total_iqd), 0) AS total_iqd
       FROM purchase_returns
       WHERE status = 'posted'
         AND substr(return_date, 1, 10) >= ?
         AND substr(return_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    const supplierPaymentsByMethod = this.db.all<{ payment_method: string; total_iqd: number }>(
      `SELECT payment_method, COALESCE(SUM(amount_iqd), 0) AS total_iqd
       FROM supplier_payments
       WHERE status = 'posted'
         AND substr(payment_date, 1, 10) >= ?
         AND substr(payment_date, 1, 10) <= ?
       GROUP BY payment_method;`,
      [fromDate, toDate]
    );

    const invValRow = this.db.get<{ val: number }>(
      `SELECT COALESCE(SUM(ROUND(current_stock_qty * (CASE WHEN weighted_avg_cost_iqd > 0 THEN weighted_avg_cost_iqd ELSE cost_price_iqd END))), 0) AS val
       FROM products
       WHERE is_active = 1 AND track_inventory = 1 AND current_stock_qty > 0;`
    );

    const supplierPayMap = new Map<string, number>();
    for (const r of supplierPaymentsByMethod) {
      supplierPayMap.set(r.payment_method, Number(r.total_iqd ?? 0));
    }
    const supplierCashPaymentsIqd = supplierPayMap.get('cash') ?? 0;
    const supplierNonCashPaymentsIqd =
      (supplierPayMap.get('transfer') ?? 0) +
      (supplierPayMap.get('card') ?? 0) +
      (supplierPayMap.get('wallet') ?? 0);
    const supplierPaymentsTotalIqd = supplierCashPaymentsIqd + supplierNonCashPaymentsIqd;

    const postedPurchasesTotalIqd = Number(purchasesAgg?.total_iqd ?? 0);
    const purchaseReturnsTotalIqd = Number(purchaseReturnsAgg?.total_iqd ?? 0);

    // 5. Payment Method Flows across Sales, Customer Receipts, Refunds, Expenses, Supplier Payments
    const salesPaymentsRows = this.db.all<{ payment_method: string; total_iqd: number }>(
      `SELECT sp.payment_method, COALESCE(SUM(sp.amount_iqd), 0) AS total_iqd
       FROM sales_payments sp
       INNER JOIN sales_invoices si ON si.id = sp.sales_invoice_id
       WHERE si.status IN ('completed', 'returned') AND sp.status = 'posted'
         AND substr(si.invoice_date, 1, 10) >= ?
         AND substr(si.invoice_date, 1, 10) <= ?
       GROUP BY sp.payment_method;`,
      [fromDate, toDate]
    );
    const salesPayMap = new Map<string, number>();
    for (const r of salesPaymentsRows) {
      salesPayMap.set(r.payment_method, Number(r.total_iqd ?? 0));
    }
    // Credit balance due on completed/returned invoices
    const creditSalesRow = this.db.get<{ total_iqd: number }>(
      `SELECT COALESCE(SUM(balance_due_iqd), 0) AS total_iqd
       FROM sales_invoices
       WHERE status IN ('completed', 'returned') AND balance_due_iqd > 0
         AND substr(invoice_date, 1, 10) >= ?
         AND substr(invoice_date, 1, 10) <= ?;`,
      [fromDate, toDate]
    );

    const custReceiptsRows = this.db.all<{ payment_method: string; total_iqd: number }>(
      `SELECT payment_method, COALESCE(SUM(amount_iqd), 0) AS total_iqd
       FROM customer_receipts
       WHERE status = 'posted'
         AND substr(receipt_date, 1, 10) >= ?
         AND substr(receipt_date, 1, 10) <= ?
       GROUP BY payment_method;`,
      [fromDate, toDate]
    );
    const custReceiptsMap = new Map<string, number>();
    for (const r of custReceiptsRows) {
      custReceiptsMap.set(r.payment_method, Number(r.total_iqd ?? 0));
    }

    const refundsByMethodRows = this.db.all<{ refund_method: string; total_iqd: number }>(
      `SELECT refund_method, COALESCE(SUM(refund_total_iqd), 0) AS total_iqd
       FROM sales_returns
       WHERE status = 'completed'
         AND substr(return_date, 1, 10) >= ?
         AND substr(return_date, 1, 10) <= ?
       GROUP BY refund_method;`,
      [fromDate, toDate]
    );
    const refundsMap = new Map<string, number>();
    for (const r of refundsByMethodRows) {
      refundsMap.set(r.refund_method, Number(r.total_iqd ?? 0));
    }

    const expensesByMethodRows = this.db.all<{ payment_method: string; total_iqd: number }>(
      `SELECT payment_method, COALESCE(SUM(amount_iqd), 0) AS total_iqd
       FROM expenses
       WHERE status = 'posted'
         AND substr(expense_date, 1, 10) >= ?
         AND substr(expense_date, 1, 10) <= ?
       GROUP BY payment_method;`,
      [fromDate, toDate]
    );
    const expensesMethodMap = new Map<string, number>();
    for (const r of expensesByMethodRows) {
      expensesMethodMap.set(r.payment_method, Number(r.total_iqd ?? 0));
    }

    // Manual cash deposits & withdrawals from cash_movements in date range
    const manualCashRows = this.db.all<{ movement_type: string; total_iqd: number }>(
      `SELECT movement_type, COALESCE(SUM(amount_iqd), 0) AS total_iqd
       FROM cash_movements
       WHERE movement_type IN ('in', 'out')
         AND substr(created_at, 1, 10) >= ?
         AND substr(created_at, 1, 10) <= ?
       GROUP BY movement_type;`,
      [fromDate, toDate]
    );
    let manualCashIn = 0;
    let manualCashOut = 0;
    for (const r of manualCashRows) {
      if (r.movement_type === 'in') manualCashIn = Number(r.total_iqd ?? 0);
      else if (r.movement_type === 'out') manualCashOut = Number(r.total_iqd ?? 0);
    }

    const methodDefs: Array<{
      method: string;
      labelAr: string;
      channel: 'cash' | 'bank_electronic' | 'credit';
      refundKey: string;
    }> = [
      { method: 'cash', labelAr: 'نقدي (الصندوق الفعلي)', channel: 'cash', refundKey: 'cash' },
      { method: 'card', labelAr: 'بطاقة مصرفية', channel: 'bank_electronic', refundKey: 'card' },
      { method: 'wallet', labelAr: 'دفع إلكتروني / محفظة', channel: 'bank_electronic', refundKey: 'wallet' },
      { method: 'transfer', labelAr: 'تحويل مصرفي', channel: 'bank_electronic', refundKey: 'transfer' },
      { method: 'credit', labelAr: 'آجل (حسابات العملاء)', channel: 'credit', refundKey: 'customer_credit' },
    ];

    const paymentMethodSummary = methodDefs.map((def) => {
      const salesInflowIqd =
        def.method === 'credit'
          ? Math.max(salesPayMap.get('credit') ?? 0, Number(creditSalesRow?.total_iqd ?? 0))
          : (salesPayMap.get(def.method) ?? 0);
      const customerReceiptsInflowIqd = custReceiptsMap.get(def.method) ?? 0;
      const refundsOutflowIqd = refundsMap.get(def.refundKey) ?? 0;
      const expensesOutflowIqd = expensesMethodMap.get(def.method) ?? 0;
      const supplierPaymentsOutflowIqd = supplierPayMap.get(def.method) ?? 0;
      const netFlowIqd =
        salesInflowIqd +
        customerReceiptsInflowIqd -
        refundsOutflowIqd -
        expensesOutflowIqd -
        supplierPaymentsOutflowIqd;

      return {
        method: def.method,
        labelAr: def.labelAr,
        channel: def.channel,
        salesInflowIqd,
        customerReceiptsInflowIqd,
        refundsOutflowIqd,
        expensesOutflowIqd,
        supplierPaymentsOutflowIqd,
        netFlowIqd,
      };
    });

    const cashMethodRow = paymentMethodSummary.find((m) => m.method === 'cash')!;
    const physicalCashInflowsIqd =
      cashMethodRow.salesInflowIqd + cashMethodRow.customerReceiptsInflowIqd + manualCashIn;
    const physicalCashOutflowsIqd =
      cashMethodRow.refundsOutflowIqd +
      cashMethodRow.expensesOutflowIqd +
      cashMethodRow.supplierPaymentsOutflowIqd +
      manualCashOut;
    const netPhysicalCashFlowIqd = physicalCashInflowsIqd - physicalCashOutflowsIqd;

    const bankRows = paymentMethodSummary.filter((m) => m.channel === 'bank_electronic');
    const bankAndElectronicInflowsIqd = bankRows.reduce(
      (s, r) => s + r.salesInflowIqd + r.customerReceiptsInflowIqd,
      0
    );
    const bankAndElectronicOutflowsIqd = bankRows.reduce(
      (s, r) => s + r.refundsOutflowIqd + r.expensesOutflowIqd + r.supplierPaymentsOutflowIqd,
      0
    );
    const netBankAndElectronicFlowIqd = bankAndElectronicInflowsIqd - bankAndElectronicOutflowsIqd;

    const openSessionsRow = this.db.get<{ cnt: number; expected: number }>(
      `SELECT COUNT(*) AS cnt, COALESCE(SUM(expected_closing_iqd), 0) AS expected
       FROM cash_sessions WHERE status = 'open';`
    );

    // 6. Expenses by Category
    const expCatRows = this.db.all<{
      category_id: number | null;
      category_name_ar: string;
      cnt: number;
      total_iqd: number;
    }>(
      `SELECT category_id, category_name_ar, COUNT(*) AS cnt, COALESCE(SUM(amount_iqd), 0) AS total_iqd
       FROM expenses
       WHERE status = 'posted'
         AND substr(expense_date, 1, 10) >= ?
         AND substr(expense_date, 1, 10) <= ?
       GROUP BY category_id, category_name_ar
       ORDER BY total_iqd DESC;`,
      [fromDate, toDate]
    );
    const totalExp = profitCalc.operatingExpensesIqd;
    const expensesByCategory = expCatRows.map((r) => {
      const amt = Number(r.total_iqd ?? 0);
      return {
        categoryId: r.category_id !== null ? Number(r.category_id) : null,
        categoryNameAr: r.category_name_ar,
        count: Number(r.cnt ?? 0),
        totalAmountIqd: amt,
        sharePercent: totalExp > 0 ? Math.round((amt / totalExp) * 1000) / 10 : 0,
      };
    });

    // 7. Daily Cash Movement & Profit Trend
    const dailyMap = new Map<
      string,
      {
        cashInIqd: number;
        cashOutIqd: number;
        salesRevenueIqd: number;
        cogsIqd: number;
        operatingExpensesIqd: number;
      }
    >();
    const ensureDay = (day: string) => {
      let entry = dailyMap.get(day);
      if (!entry) {
        entry = {
          cashInIqd: 0,
          cashOutIqd: 0,
          salesRevenueIqd: 0,
          cogsIqd: 0,
          operatingExpensesIqd: 0,
        };
        dailyMap.set(day, entry);
      }
      return entry;
    };

    const dailySalesRows = this.db.all<{ day: string; net_sales: number; cogs: number }>(
      `SELECT substr(invoice_date, 1, 10) AS day,
              COALESCE(SUM(subtotal_iqd - line_discount_total_iqd - discount_iqd), 0) AS net_sales,
              COALESCE(SUM(total_cost_iqd), 0) AS cogs
       FROM sales_invoices
       WHERE status IN ('completed', 'returned')
         AND substr(invoice_date, 1, 10) >= ?
         AND substr(invoice_date, 1, 10) <= ?
       GROUP BY day;`,
      [fromDate, toDate]
    );
    for (const r of dailySalesRows) {
      const d = ensureDay(r.day);
      d.salesRevenueIqd += Number(r.net_sales ?? 0);
      d.cogsIqd += Number(r.cogs ?? 0);
    }

    const dailyReturnRows = this.db.all<{ day: string; refund: number; resalable_cogs: number }>(
      `SELECT substr(sr.return_date, 1, 10) AS day,
              COALESCE(SUM(sr.refund_total_iqd), 0) AS refund,
              COALESCE((
                SELECT SUM(sri.total_cost_iqd) FROM sales_return_items sri
                WHERE sri.sales_return_id = sr.id AND sri.item_condition = 'resalable'
              ), 0) AS resalable_cogs
       FROM sales_returns sr
       WHERE sr.status = 'completed'
         AND substr(sr.return_date, 1, 10) >= ?
         AND substr(sr.return_date, 1, 10) <= ?
       GROUP BY day;`,
      [fromDate, toDate]
    );
    for (const r of dailyReturnRows) {
      const d = ensureDay(r.day);
      d.salesRevenueIqd -= Number(r.refund ?? 0);
      d.cogsIqd = Math.max(0, d.cogsIqd - Number(r.resalable_cogs ?? 0));
    }

    const dailyExpenseRows = this.db.all<{ day: string; total_iqd: number }>(
      `SELECT substr(expense_date, 1, 10) AS day, COALESCE(SUM(amount_iqd), 0) AS total_iqd
       FROM expenses
       WHERE status = 'posted'
         AND substr(expense_date, 1, 10) >= ?
         AND substr(expense_date, 1, 10) <= ?
       GROUP BY day;`,
      [fromDate, toDate]
    );
    for (const r of dailyExpenseRows) {
      const d = ensureDay(r.day);
      d.operatingExpensesIqd += Number(r.total_iqd ?? 0);
    }

    const dailyCashMovementRows = this.db.all<{
      day: string;
      movement_type: string;
      total_iqd: number;
    }>(
      `SELECT substr(created_at, 1, 10) AS day, movement_type, COALESCE(SUM(amount_iqd), 0) AS total_iqd
       FROM cash_movements
       WHERE substr(created_at, 1, 10) >= ?
         AND substr(created_at, 1, 10) <= ?
       GROUP BY day, movement_type;`,
      [fromDate, toDate]
    );
    for (const r of dailyCashMovementRows) {
      const d = ensureDay(r.day);
      if (r.movement_type === 'sale' || r.movement_type === 'customer_receipt' || r.movement_type === 'in') {
        d.cashInIqd += Number(r.total_iqd ?? 0);
      } else {
        d.cashOutIqd += Number(r.total_iqd ?? 0);
      }
    }

    const dailyCashMovements = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, val]) => {
        const grossProfitIqd = val.salesRevenueIqd - val.cogsIqd;
        const operatingProfitIqd = grossProfitIqd - val.operatingExpensesIqd;
        return {
          date,
          cashInIqd: val.cashInIqd,
          cashOutIqd: val.cashOutIqd,
          netCashIqd: val.cashInIqd - val.cashOutIqd,
          salesRevenueIqd: val.salesRevenueIqd,
          operatingExpensesIqd: val.operatingExpensesIqd,
          grossProfitIqd,
          operatingProfitIqd,
        };
      });

    // 8. Customer Balances & Supplier Balances
    const customerBalancesRows = this.db.all<{
      id: number;
      code: string;
      name_ar: string;
      phone: string | null;
      credit_limit_iqd: number;
      current_balance_iqd: number;
      outstanding_invoices_count: number;
    }>(
      `SELECT c.id, c.code, c.name_ar, c.phone, c.credit_limit_iqd, c.current_balance_iqd,
              COALESCE((
                SELECT COUNT(*) FROM sales_invoices si
                WHERE si.customer_id = c.id AND si.status = 'completed' AND si.balance_due_iqd > 0
              ), 0) AS outstanding_invoices_count
       FROM customers c
       WHERE c.is_active = 1 AND c.current_balance_iqd != 0
       ORDER BY c.current_balance_iqd DESC
       LIMIT 100;`
    );

    const customerBalances = customerBalancesRows.map((c) => ({
      id: Number(c.id),
      code: c.code,
      nameAr: c.name_ar,
      phone: c.phone,
      creditLimitIqd: Number(c.credit_limit_iqd),
      currentBalanceIqd: Number(c.current_balance_iqd),
      outstandingInvoicesCount: Number(c.outstanding_invoices_count ?? 0),
    }));

    const supplierBalancesRows = this.db.all<{
      id: number;
      code: string;
      name_ar: string;
      phone: string | null;
      current_balance_iqd: number;
      total_purchases_iqd: number;
      total_payments_iqd: number;
    }>(
      `SELECT s.id, s.code, s.name_ar, s.phone, s.current_balance_iqd,
              COALESCE((
                SELECT SUM(pi.total_iqd) FROM purchase_invoices pi
                WHERE pi.supplier_id = s.id AND pi.status = 'posted'
              ), 0) AS total_purchases_iqd,
              COALESCE((
                SELECT SUM(sp.amount_iqd) FROM supplier_payments sp
                WHERE sp.supplier_id = s.id AND sp.status = 'posted'
              ), 0) AS total_payments_iqd
       FROM suppliers s
       WHERE s.is_active = 1 AND s.current_balance_iqd != 0
       ORDER BY s.current_balance_iqd DESC
       LIMIT 100;`
    );

    const supplierBalances = supplierBalancesRows.map((s) => ({
      id: Number(s.id),
      code: s.code,
      nameAr: s.name_ar,
      phone: s.phone,
      currentBalanceIqd: Number(s.current_balance_iqd),
      totalPurchasesIqd: Number(s.total_purchases_iqd ?? 0),
      totalPaymentsIqd: Number(s.total_payments_iqd ?? 0),
    }));

    const totalCustRecRow = this.db.get<{ total: number; cnt: number }>(
      `SELECT COALESCE(SUM(CASE WHEN current_balance_iqd > 0 THEN current_balance_iqd ELSE 0 END), 0) AS total,
              SUM(CASE WHEN current_balance_iqd > 0 THEN 1 ELSE 0 END) AS cnt
       FROM customers WHERE is_active = 1;`
    );
    const totalSupPayRow = this.db.get<{ total: number; cnt: number }>(
      `SELECT COALESCE(SUM(CASE WHEN current_balance_iqd > 0 THEN current_balance_iqd ELSE 0 END), 0) AS total,
              SUM(CASE WHEN current_balance_iqd > 0 THEN 1 ELSE 0 END) AS cnt
       FROM suppliers WHERE is_active = 1;`
    );

    const totalCustomerReceivablesIqd = Number(totalCustRecRow?.total ?? 0);
    const totalSupplierPayablesIqd = Number(totalSupPayRow?.total ?? 0);

    const cashRegisterSessions = this.cashRegisterRepo.listSessions({
      fromDate,
      toDate,
      limit: 50,
    });

    return {
      fromDate,
      toDate,
      profitAndLoss: {
        ...profitCalc,
        completedInvoicesCount: Number(salesAgg?.completed_count ?? 0),
        returnsCount: Number(returnsAgg?.returns_count ?? 0),
        expensesCount: Number(expensesAgg?.expenses_count ?? 0),
      },
      inventoryPurchasesSeparation: {
        postedPurchasesTotalIqd,
        purchaseReturnsTotalIqd,
        netInventoryPurchasesIqd: postedPurchasesTotalIqd - purchaseReturnsTotalIqd,
        supplierPaymentsTotalIqd,
        supplierCashPaymentsIqd,
        supplierNonCashPaymentsIqd,
        currentInventoryValuationIqd: Number(invValRow?.val ?? 0),
      },
      cashFlowSummary: {
        physicalCashInflowsIqd,
        physicalCashOutflowsIqd,
        netPhysicalCashFlowIqd,
        bankAndElectronicInflowsIqd,
        bankAndElectronicOutflowsIqd,
        netBankAndElectronicFlowIqd,
        totalNetCashAndBankFlowIqd: netPhysicalCashFlowIqd + netBankAndElectronicFlowIqd,
        openCashDrawersExpectedIqd: Number(openSessionsRow?.expected ?? 0),
        openCashSessionsCount: Number(openSessionsRow?.cnt ?? 0),
      },
      balancesSummary: {
        totalCustomerReceivablesIqd,
        customersWithBalanceCount: Number(totalCustRecRow?.cnt ?? 0),
        totalSupplierPayablesIqd,
        suppliersWithBalanceCount: Number(totalSupPayRow?.cnt ?? 0),
        netReceivablesMinusPayablesIqd: totalCustomerReceivablesIqd - totalSupplierPayablesIqd,
      },
      paymentMethodSummary,
      expensesByCategory,
      dailyCashMovements,
      customerBalances,
      supplierBalances,
      cashRegisterSessions,
    };
  }
}
