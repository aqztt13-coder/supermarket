import type {
  PurchaseDisplayStatus,
  PurchaseLifecycleStatus,
  PurchasePaymentStatus,
} from '../types/purchasing';
import { convertToBaseQuantity, roundQty } from './inventoryMath';

export interface PurchaseLineInputCalc {
  quantity: number;
  factorToBase: number;
  unitCostIqd: number;
  discountIqd: number;
}

export interface ComputedPurchaseLine {
  quantity: number;
  factorToBase: number;
  baseQuantity: number;
  grossIqd: number;
  discountIqd: number;
  netBeforeInvoiceAdjustmentsIqd: number;
  allocatedTaxIqd: number;
  effectiveUnitCostIqd: number;
}

export interface ComputedPurchaseInvoice {
  lines: ComputedPurchaseLine[];
  grossSubtotalIqd: number;
  lineDiscountTotalIqd: number;
  netSubtotalAfterLineDiscountsIqd: number;
  invoiceDiscountIqd: number;
  taxableBaseIqd: number;
  taxRateBps: number;
  taxIqd: number;
  additionalCostsIqd: number;
  grandTotalIqd: number;
}

/**
 * Computes exact integer IQD totals for a purchase invoice and distributes
 * invoice-level discount, tax, and additional landed costs proportionally across
 * lines so each batch receives an accurate landed base-unit cost for weighted average valuation.
 */
export function calculatePurchaseInvoiceTotals(input: {
  lines: PurchaseLineInputCalc[];
  invoiceDiscountIqd?: number;
  taxRateBps?: number;
  additionalCostsIqd?: number;
}): ComputedPurchaseInvoice {
  const safeInvoiceDiscount = Math.max(0, Math.trunc(input.invoiceDiscountIqd ?? 0));
  const safeTaxRateBps = Math.max(0, Math.min(5000, Math.trunc(input.taxRateBps ?? 0)));
  const safeAdditionalCosts = Math.max(0, Math.trunc(input.additionalCostsIqd ?? 0));

  let grossSubtotalIqd = 0;
  let lineDiscountTotalIqd = 0;
  let netSubtotalAfterLineDiscountsIqd = 0;

  const prelim = input.lines.map((line) => {
    const qty = roundQty(Math.max(0, line.quantity));
    const factor = roundQty(line.factorToBase > 0 ? line.factorToBase : 1);
    const baseQty = convertToBaseQuantity(qty, factor);
    const unitCost = Math.max(0, Math.trunc(line.unitCostIqd));
    const gross = Math.max(0, Math.round(qty * unitCost));
    const disc = Math.min(gross, Math.max(0, Math.trunc(line.discountIqd || 0)));
    const net = Math.max(0, gross - disc);

    grossSubtotalIqd += gross;
    lineDiscountTotalIqd += disc;
    netSubtotalAfterLineDiscountsIqd += net;

    return {
      quantity: qty,
      factorToBase: factor,
      baseQuantity: baseQty,
      grossIqd: gross,
      discountIqd: disc,
      netBeforeInvoiceAdjustmentsIqd: net,
    };
  });

  const appliedInvoiceDiscount = Math.min(netSubtotalAfterLineDiscountsIqd, safeInvoiceDiscount);
  const taxableBaseIqd = Math.max(0, netSubtotalAfterLineDiscountsIqd - appliedInvoiceDiscount);
  const taxIqd = Math.max(0, Math.round((taxableBaseIqd * safeTaxRateBps) / 10000));
  const grandTotalIqd = Math.max(0, taxableBaseIqd + taxIqd + safeAdditionalCosts);

  const lines: ComputedPurchaseLine[] = prelim.map((row) => {
    const weight =
      netSubtotalAfterLineDiscountsIqd > 0
        ? row.netBeforeInvoiceAdjustmentsIqd / netSubtotalAfterLineDiscountsIqd
        : 0;
    const allocatedDiscount = Math.round(appliedInvoiceDiscount * weight);
    const allocatedTaxIqd = Math.round(taxIqd * weight);
    const allocatedAdditional = Math.round(safeAdditionalCosts * weight);
    const landedLineTotal = Math.max(
      0,
      row.netBeforeInvoiceAdjustmentsIqd - allocatedDiscount + allocatedTaxIqd + allocatedAdditional
    );
    const effectiveUnitCostIqd =
      row.baseQuantity > 0 ? Math.max(0, Math.round(landedLineTotal / row.baseQuantity)) : 0;

    return {
      ...row,
      allocatedTaxIqd,
      effectiveUnitCostIqd,
    };
  });

  return {
    lines,
    grossSubtotalIqd,
    lineDiscountTotalIqd,
    netSubtotalAfterLineDiscountsIqd,
    invoiceDiscountIqd: appliedInvoiceDiscount,
    taxableBaseIqd,
    taxRateBps: safeTaxRateBps,
    taxIqd,
    additionalCostsIqd: safeAdditionalCosts,
    grandTotalIqd,
  };
}

export function derivePaymentStatus(
  totalIqd: number,
  paidIqd: number,
  returnedTotalIqd = 0
): { paymentStatus: PurchasePaymentStatus; balanceDueIqd: number } {
  const effectiveDueBase = Math.max(0, Math.trunc(totalIqd) - Math.trunc(returnedTotalIqd));
  const safePaid = Math.max(0, Math.trunc(paidIqd));
  const balanceDueIqd = Math.max(0, effectiveDueBase - safePaid);

  if (effectiveDueBase === 0 || balanceDueIqd === 0) {
    return { paymentStatus: 'paid', balanceDueIqd: 0 };
  }
  if (safePaid > 0) {
    return { paymentStatus: 'partially_paid', balanceDueIqd };
  }
  return { paymentStatus: 'unpaid', balanceDueIqd };
}

export function deriveDisplayStatus(
  lifecycleStatus: PurchaseLifecycleStatus,
  paymentStatus: PurchasePaymentStatus
): PurchaseDisplayStatus {
  if (lifecycleStatus === 'draft') return 'draft';
  if (lifecycleStatus === 'void') return 'cancelled';
  if (paymentStatus === 'paid') return 'paid';
  if (paymentStatus === 'partially_paid') return 'partially_paid';
  return 'confirmed';
}

export function calculateReturnableBaseQty(purchasedBaseQty: number, returnedBaseQty: number): number {
  return roundQty(Math.max(0, roundQty(purchasedBaseQty) - roundQty(returnedBaseQty)));
}
