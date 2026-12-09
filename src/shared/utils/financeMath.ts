import {
  CASH_RECONCILIATION_LABELS_AR,
  type CashReconciliationStatus,
  type CashSessionTotalsBreakdown,
} from '../types/finance';

export interface CashReconciliationInput {
  openingBalanceIqd: number;
  cashSalesIqd: number;
  cashReceiptsIqd: number;
  cashDepositsIqd: number;
  cashRefundsIqd: number;
  cashExpensesIqd: number;
  cashWithdrawalsIqd: number;
  cashSupplierPaymentsIqd?: number;
  actualClosingIqd?: number | null;
  status: 'open' | 'closed';
}

/**
 * Pure Cash Drawer Reconciliation formula:
 * Expected Closing Cash = Opening Cash + Cash Sales + Cash Receipts + Cash Deposits
 *                         - Cash Refunds - Cash Expenses - Cash Withdrawals (- Cash Supplier Payments if drawn from drawer)
 * Card, electronic wallet, bank transfer, and credit transactions are strictly excluded from physical cash drawer math.
 */
export function calculateCashReconciliation(
  input: CashReconciliationInput
): CashSessionTotalsBreakdown {
  const openingBalanceIqd = Math.max(0, Math.trunc(input.openingBalanceIqd || 0));
  const cashSalesIqd = Math.max(0, Math.trunc(input.cashSalesIqd || 0));
  const cashReceiptsIqd = Math.max(0, Math.trunc(input.cashReceiptsIqd || 0));
  const cashDepositsIqd = Math.max(0, Math.trunc(input.cashDepositsIqd || 0));
  const cashRefundsIqd = Math.max(0, Math.trunc(input.cashRefundsIqd || 0));
  const cashExpensesIqd = Math.max(0, Math.trunc(input.cashExpensesIqd || 0));
  const cashWithdrawalsIqd = Math.max(0, Math.trunc(input.cashWithdrawalsIqd || 0));
  const cashSupplierPaymentsIqd = Math.max(0, Math.trunc(input.cashSupplierPaymentsIqd || 0));

  const totalInflowsIqd = cashSalesIqd + cashReceiptsIqd + cashDepositsIqd;
  const totalOutflowsIqd =
    cashRefundsIqd + cashExpensesIqd + cashWithdrawalsIqd + cashSupplierPaymentsIqd;

  const expectedClosingIqd = openingBalanceIqd + totalInflowsIqd - totalOutflowsIqd;

  const actualClosingIqd =
    input.actualClosingIqd !== undefined && input.actualClosingIqd !== null
      ? Math.max(0, Math.trunc(input.actualClosingIqd))
      : null;

  let varianceIqd: number | null = null;
  let reconciliationStatus: CashReconciliationStatus = 'open';

  if (input.status === 'closed' && actualClosingIqd !== null) {
    varianceIqd = actualClosingIqd - expectedClosingIqd;
    if (varianceIqd === 0) {
      reconciliationStatus = 'balanced';
    } else if (varianceIqd > 0) {
      reconciliationStatus = 'surplus';
    } else {
      reconciliationStatus = 'shortage';
    }
  } else if (actualClosingIqd !== null) {
    // Live preview during closing dialog before submitting
    varianceIqd = actualClosingIqd - expectedClosingIqd;
    reconciliationStatus =
      varianceIqd === 0 ? 'balanced' : varianceIqd > 0 ? 'surplus' : 'shortage';
  }

  return {
    openingBalanceIqd,
    cashSalesIqd,
    cashReceiptsIqd,
    cashDepositsIqd,
    cashRefundsIqd,
    cashExpensesIqd,
    cashWithdrawalsIqd,
    cashSupplierPaymentsIqd,
    totalInflowsIqd,
    totalOutflowsIqd,
    expectedClosingIqd,
    actualClosingIqd,
    varianceIqd,
    reconciliationStatus,
    reconciliationLabelAr: CASH_RECONCILIATION_LABELS_AR[reconciliationStatus],
  };
}

export interface OperationalProfitInput {
  grossSalesBeforeDiscountsIqd: number;
  salesDiscountsIqd: number;
  salesTaxCollectedIqd: number;
  salesReturnsIqd: number;
  grossCogsIqd: number;
  resalableReturnedCogsIqd: number;
  damagedReturnedCogsIqd: number;
  operatingExpensesIqd: number;
}

export interface OperationalProfitResult {
  grossSalesBeforeDiscountsIqd: number;
  salesDiscountsIqd: number;
  salesTaxCollectedIqd: number;
  netSalesBeforeReturnsIqd: number;
  salesReturnsIqd: number;
  netSalesIqd: number;
  grossCogsIqd: number;
  resalableReturnedCogsIqd: number;
  damagedReturnedCogsIqd: number;
  netCostOfGoodsSoldIqd: number;
  grossProfitIqd: number;
  grossMarginPercent: number;
  operatingExpensesIqd: number;
  operatingProfitIqd: number;
  operatingMarginPercent: number;
}

/**
 * Pure Operational Accounting Profit Calculation:
 * Net Sales = (Gross Sales - Sales Discounts) - Sales Returns
 * Net Historical COGS = Historical Sales COGS - Resalable Returned Historical COGS
 *   (Damaged returned items remain in economic COGS since they cannot be resold)
 * Gross Profit = Net Sales - Net Historical COGS
 * Operating Profit = Gross Profit - Operating Expenses
 *
 * Inventory purchases are strictly excluded from Operating Expenses.
 */
export function calculateOperationalProfit(
  input: OperationalProfitInput
): OperationalProfitResult {
  const grossSalesBeforeDiscountsIqd = Math.max(
    0,
    Math.trunc(input.grossSalesBeforeDiscountsIqd || 0)
  );
  const salesDiscountsIqd = Math.max(0, Math.trunc(input.salesDiscountsIqd || 0));
  const salesTaxCollectedIqd = Math.max(0, Math.trunc(input.salesTaxCollectedIqd || 0));
  const salesReturnsIqd = Math.max(0, Math.trunc(input.salesReturnsIqd || 0));
  const grossCogsIqd = Math.max(0, Math.trunc(input.grossCogsIqd || 0));
  const resalableReturnedCogsIqd = Math.max(0, Math.trunc(input.resalableReturnedCogsIqd || 0));
  const damagedReturnedCogsIqd = Math.max(0, Math.trunc(input.damagedReturnedCogsIqd || 0));
  const operatingExpensesIqd = Math.max(0, Math.trunc(input.operatingExpensesIqd || 0));

  const netSalesBeforeReturnsIqd = Math.max(0, grossSalesBeforeDiscountsIqd - salesDiscountsIqd);
  const netSalesIqd = netSalesBeforeReturnsIqd - salesReturnsIqd;
  const netCostOfGoodsSoldIqd = Math.max(0, grossCogsIqd - resalableReturnedCogsIqd);
  const grossProfitIqd = netSalesIqd - netCostOfGoodsSoldIqd;
  const operatingProfitIqd = grossProfitIqd - operatingExpensesIqd;

  const grossMarginPercent =
    netSalesIqd > 0 ? Math.round((grossProfitIqd / netSalesIqd) * 1000) / 10 : 0;
  const operatingMarginPercent =
    netSalesIqd > 0 ? Math.round((operatingProfitIqd / netSalesIqd) * 1000) / 10 : 0;

  return {
    grossSalesBeforeDiscountsIqd,
    salesDiscountsIqd,
    salesTaxCollectedIqd,
    netSalesBeforeReturnsIqd,
    salesReturnsIqd,
    netSalesIqd,
    grossCogsIqd,
    resalableReturnedCogsIqd,
    damagedReturnedCogsIqd,
    netCostOfGoodsSoldIqd,
    grossProfitIqd,
    grossMarginPercent,
    operatingExpensesIqd,
    operatingProfitIqd,
    operatingMarginPercent,
  };
}
