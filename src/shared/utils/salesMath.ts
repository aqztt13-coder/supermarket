import type { SalePaymentMethod, SalePaymentStatus } from '../types/sales';
import { roundQty } from './inventoryMath';

export interface SaleMathLineInput {
  quantity: number;
  unitPriceIqd: number;
  discountIqd?: number;
}

export interface CalculatedSaleLine {
  grossIqd: number;
  discountIqd: number;
  netBeforeInvoiceDiscountIqd: number;
  taxIqd: number;
  lineTotalIqd: number;
}

export interface CalculatedSaleTotals {
  lines: CalculatedSaleLine[];
  subtotalIqd: number;
  lineDiscountTotalIqd: number;
  invoiceDiscountIqd: number;
  taxableBaseIqd: number;
  taxRateBps: number;
  taxIqd: number;
  grandTotalIqd: number;
}

/**
 * Pure deterministic integer-IQD calculator for POS & Sales Invoices.
 * - Line gross = Math.round(quantity * unitPriceIqd) to support decimal weights (e.g., 1.250 kg).
 * - Line discount cannot exceed line gross.
 * - Invoice discount cannot exceed subtotal after line discounts.
 * - Tax is computed on the net taxable base (subtotal - line discounts - invoice discount) in basis points.
 */
export function calculateSalesInvoiceTotals(input: {
  lines: SaleMathLineInput[];
  invoiceDiscountIqd?: number;
  taxRateBps?: number;
}): CalculatedSaleTotals {
  const safeTaxBps = Math.max(0, Math.min(10000, Math.trunc(input.taxRateBps ?? 0)));
  let subtotalIqd = 0;
  let lineDiscountTotalIqd = 0;

  const preliminary = input.lines.map((line) => {
    const qty = Math.max(0, roundQty(line.quantity));
    const unitPrice = Math.max(0, Math.trunc(line.unitPriceIqd));
    const grossIqd = Math.round(qty * unitPrice);
    const rawDiscount = Math.max(0, Math.trunc(line.discountIqd ?? 0));
    const discountIqd = Math.min(grossIqd, rawDiscount);
    const netBeforeInvoiceDiscountIqd = Math.max(0, grossIqd - discountIqd);

    subtotalIqd += grossIqd;
    lineDiscountTotalIqd += discountIqd;

    return {
      grossIqd,
      discountIqd,
      netBeforeInvoiceDiscountIqd,
    };
  });

  const netAfterLineDiscounts = Math.max(0, subtotalIqd - lineDiscountTotalIqd);
  const rawInvoiceDiscount = Math.max(0, Math.trunc(input.invoiceDiscountIqd ?? 0));
  const invoiceDiscountIqd = Math.min(netAfterLineDiscounts, rawInvoiceDiscount);
  const taxableBaseIqd = Math.max(0, netAfterLineDiscounts - invoiceDiscountIqd);
  const taxIqd = Math.round((taxableBaseIqd * safeTaxBps) / 10000);
  const grandTotalIqd = taxableBaseIqd + taxIqd;

  // Allocate tax proportionally across lines for per-line reporting & return refund accuracy
  let allocatedTaxSum = 0;
  const lines: CalculatedSaleLine[] = preliminary.map((item, idx) => {
    let lineTax = 0;
    if (taxIqd > 0 && netAfterLineDiscounts > 0) {
      if (idx === preliminary.length - 1) {
        lineTax = Math.max(0, taxIqd - allocatedTaxSum);
      } else {
        lineTax = Math.round((taxIqd * item.netBeforeInvoiceDiscountIqd) / netAfterLineDiscounts);
        allocatedTaxSum += lineTax;
      }
    }
    return {
      ...item,
      taxIqd: lineTax,
      lineTotalIqd: item.netBeforeInvoiceDiscountIqd + lineTax,
    };
  });

  return {
    lines,
    subtotalIqd,
    lineDiscountTotalIqd,
    invoiceDiscountIqd,
    taxableBaseIqd,
    taxRateBps: safeTaxBps,
    taxIqd,
    grandTotalIqd,
  };
}

export interface SalePaymentMathInput {
  paymentMethod: SalePaymentMethod;
  amountIqd: number;
}

export interface CalculatedPaymentSettlement {
  grandTotalIqd: number;
  cashTenderedIqd: number;
  electronicTenderedIqd: number;
  creditAmountIqd: number;
  tenderedIqd: number;
  appliedPaidIqd: number;
  balanceDueIqd: number;
  changeIqd: number;
  paymentStatus: SalePaymentStatus;
}

/**
 * Pure deterministic settlement calculator supporting single & split payments:
 * - Cash, card, and wallet count as immediate payments received.
 * - Credit counts as customer account receivable (NOT immediately paid cash!).
 * - Change due is ONLY generated from cash tendered above the remaining non-credit invoice amount.
 * - Strict rule: Never marks paymentStatus = 'paid' when balanceDueIqd > 0.
 */
export function calculatePaymentSettlement(input: {
  grandTotalIqd: number;
  payments: SalePaymentMathInput[];
}): CalculatedPaymentSettlement {
  const grandTotalIqd = Math.max(0, Math.trunc(input.grandTotalIqd));

  let cashTenderedIqd = 0;
  let electronicTenderedIqd = 0;
  let creditAmountIqd = 0;

  for (const p of input.payments) {
    const amount = Math.max(0, Math.trunc(p.amountIqd));
    if (amount === 0) continue;
    if (p.paymentMethod === 'cash') {
      cashTenderedIqd += amount;
    } else if (p.paymentMethod === 'card' || p.paymentMethod === 'wallet') {
      electronicTenderedIqd += amount;
    } else if (p.paymentMethod === 'credit') {
      creditAmountIqd += amount;
    }
  }

  const tenderedIqd = cashTenderedIqd + electronicTenderedIqd;
  const appliedElectronic = Math.min(grandTotalIqd, electronicTenderedIqd);
  const remainingAfterElectronic = Math.max(0, grandTotalIqd - appliedElectronic);
  const appliedCash = Math.min(remainingAfterElectronic, cashTenderedIqd);
  const changeIqd = Math.max(0, cashTenderedIqd - appliedCash);

  const appliedPaidIqd = appliedElectronic + appliedCash;
  const balanceDueIqd = Math.max(0, grandTotalIqd - appliedPaidIqd);

  let paymentStatus: SalePaymentStatus;
  if (grandTotalIqd === 0) {
    paymentStatus = 'paid';
  } else if (balanceDueIqd === 0) {
    paymentStatus = 'paid';
  } else if (appliedPaidIqd > 0) {
    paymentStatus = 'partially_paid';
  } else {
    paymentStatus = 'unpaid';
  }

  return {
    grandTotalIqd,
    cashTenderedIqd,
    electronicTenderedIqd,
    creditAmountIqd,
    tenderedIqd,
    appliedPaidIqd,
    balanceDueIqd,
    changeIqd,
    paymentStatus,
  };
}

/**
 * Computes remaining returnable base quantity for a sales line.
 */
export function calculateSaleReturnableBaseQty(
  soldBaseQty: number,
  returnedBaseQty: number
): number {
  return Math.max(0, roundQty(soldBaseQty - returnedBaseQty));
}

/**
 * Computes exact refund amount for a returned portion of a sales line,
 * preserving original net price (after line discount & proportional tax).
 */
export function calculateSaleReturnLineRefund(input: {
  returnQty: number;
  originalQty: number;
  originalLineNetTotalIqd: number;
}): number {
  const safeOrigQty = Math.max(0.000001, roundQty(input.originalQty));
  const safeRetQty = Math.max(0, Math.min(safeOrigQty, roundQty(input.returnQty)));
  if (Math.abs(safeRetQty - safeOrigQty) <= 1e-6) {
    return Math.max(0, Math.trunc(input.originalLineNetTotalIqd));
  }
  return Math.max(
    0,
    Math.round((Math.trunc(input.originalLineNetTotalIqd) * safeRetQty) / safeOrigQty)
  );
}
