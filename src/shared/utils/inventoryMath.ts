/**
 * Pure domain calculations for Product Pricing, Unit Conversions,
 * Weighted Average Cost Valuation, FEFO Batch Allocation, Expiry Classification,
 * and Internal EAN-13 Barcode Generation.
 */

export interface ProfitMarginSummary {
  profitIqd: number;
  marginPercent: number;
  markupPercent: number;
}

export function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function convertToBaseQuantity(enteredQty: number, factorToBase: number): number {
  if (!Number.isFinite(enteredQty) || !Number.isFinite(factorToBase) || factorToBase <= 0) {
    return 0;
  }
  return roundQty(enteredQty * factorToBase);
}

export function convertFromBaseQuantity(baseQty: number, factorToBase: number): number {
  if (!Number.isFinite(baseQty) || !Number.isFinite(factorToBase) || factorToBase <= 0) {
    return 0;
  }
  return roundQty(baseQty / factorToBase);
}

export function calculateProfitMargin(
  costPriceIqd: number,
  salePriceIqd: number
): ProfitMarginSummary {
  const cost = Math.max(0, Math.trunc(costPriceIqd));
  const sale = Math.max(0, Math.trunc(salePriceIqd));
  const profitIqd = sale - cost;
  const marginPercent = sale > 0 ? Math.round((profitIqd / sale) * 10000) / 100 : 0;
  const markupPercent = cost > 0 ? Math.round((profitIqd / cost) * 10000) / 100 : 0;
  return { profitIqd, marginPercent, markupPercent };
}

/**
 * Computes new weighted average unit cost (integer IQD) when stock enters inventory.
 * Never alters historical sales costs.
 */
export function calculateWeightedAverageCost(
  currentStockQty: number,
  currentAvgCostIqd: number,
  incomingQty: number,
  incomingUnitCostIqd: number
): number {
  if (!Number.isFinite(incomingQty) || incomingQty <= 0) {
    return Math.max(0, Math.round(currentAvgCostIqd));
  }
  const safeIncomingCost = Math.max(0, Math.round(incomingUnitCostIqd));
  if (!Number.isFinite(currentStockQty) || currentStockQty <= 0) {
    return safeIncomingCost;
  }
  const safeCurrentCost = Math.max(0, Math.round(currentAvgCostIqd));
  const totalValue = currentStockQty * safeCurrentCost + incomingQty * safeIncomingCost;
  const totalQty = currentStockQty + incomingQty;
  if (totalQty <= 0) {
    return safeIncomingCost;
  }
  return Math.max(0, Math.round(totalValue / totalQty));
}

export interface BatchCandidate {
  id: number;
  batchNumber: string | null;
  purchaseDate: string;
  expiryDate: string | null;
  remainingQty: number;
  unitCostIqd: number;
}

export interface FefoAllocationLine {
  batchId: number;
  batchNumber: string | null;
  expiryDate: string | null;
  allocatedQty: number;
  remainingAfter: number;
  unitCostIqd: number;
}

export interface FefoAllocationResult {
  allocations: FefoAllocationLine[];
  totalAllocated: number;
  shortfallQty: number;
  weightedUnitCostIqd: number;
}

/**
 * FEFO (First Expired, First Out) batch allocator.
 * Batches with earliest expiry date are consumed first; batches without an expiry date
 * follow in purchase date / ID order.
 */
export function allocateBatchesFEFO(
  batches: BatchCandidate[],
  requestedQty: number
): FefoAllocationResult {
  const target = roundQty(Math.max(0, requestedQty));
  if (target === 0) {
    return {
      allocations: [],
      totalAllocated: 0,
      shortfallQty: 0,
      weightedUnitCostIqd: 0,
    };
  }

  const eligible = batches
    .filter((b) => roundQty(b.remainingQty) > 0)
    .slice()
    .sort((a, b) => {
      if (a.expiryDate && b.expiryDate) {
        const cmp = a.expiryDate.localeCompare(b.expiryDate);
        if (cmp !== 0) return cmp;
      } else if (a.expiryDate && !b.expiryDate) {
        return -1;
      } else if (!a.expiryDate && b.expiryDate) {
        return 1;
      }
      const purchaseCmp = (a.purchaseDate || '').localeCompare(b.purchaseDate || '');
      if (purchaseCmp !== 0) return purchaseCmp;
      return a.id - b.id;
    });

  const allocations: FefoAllocationLine[] = [];
  let remainingToAllocate = target;
  let totalCostWeighted = 0;

  for (const batch of eligible) {
    if (remainingToAllocate <= 1e-9) break;
    const avail = roundQty(batch.remainingQty);
    const take = roundQty(Math.min(avail, remainingToAllocate));
    if (take <= 0) continue;

    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expiryDate: batch.expiryDate,
      allocatedQty: take,
      remainingAfter: roundQty(avail - take),
      unitCostIqd: batch.unitCostIqd,
    });

    totalCostWeighted += take * batch.unitCostIqd;
    remainingToAllocate = roundQty(remainingToAllocate - take);
  }

  const totalAllocated = roundQty(target - remainingToAllocate);
  const weightedUnitCostIqd =
    totalAllocated > 0 ? Math.round(totalCostWeighted / totalAllocated) : 0;

  return {
    allocations,
    totalAllocated,
    shortfallQty: roundQty(Math.max(0, remainingToAllocate)),
    weightedUnitCostIqd,
  };
}

export type ExpiryClassification = 'expired' | 'expiring_soon' | 'valid' | 'no_expiry';

export interface ExpiryStatusResult {
  status: ExpiryClassification;
  daysRemaining: number | null;
}

export function classifyExpiryStatus(
  expiryDateIso: string | null | undefined,
  referenceDateIso: string,
  warningDays = 30
): ExpiryStatusResult {
  if (!expiryDateIso) {
    return { status: 'no_expiry', daysRemaining: null };
  }
  const expDay = expiryDateIso.slice(0, 10);
  const refDay = referenceDateIso.slice(0, 10);
  const expMs = Date.parse(`${expDay}T00:00:00Z`);
  const refMs = Date.parse(`${refDay}T00:00:00Z`);
  if (Number.isNaN(expMs) || Number.isNaN(refMs)) {
    return { status: 'no_expiry', daysRemaining: null };
  }
  const daysRemaining = Math.floor((expMs - refMs) / (24 * 60 * 60 * 1000));
  if (daysRemaining < 0) {
    return { status: 'expired', daysRemaining };
  }
  if (daysRemaining <= warningDays) {
    return { status: 'expiring_soon', daysRemaining };
  }
  return { status: 'valid', daysRemaining };
}

/**
 * Computes EAN-13 check digit for a 12-digit numeric string.
 */
export function computeEan13CheckDigit(twelveDigits: string): string {
  if (!/^\d{12}$/.test(twelveDigits)) {
    throw new Error('EAN-13 base must be exactly 12 digits');
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(twelveDigits[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return String(check);
}

/**
 * Generates an internal EAN-13 barcode in the GS1 in-store private range (prefix 200).
 */
export function generateInternalEan13(sequenceNumber: number): string {
  const safeSeq = Math.max(1, Math.trunc(sequenceNumber));
  const body = `200${String(safeSeq).padStart(9, '0')}`.slice(0, 12);
  return `${body}${computeEan13CheckDigit(body)}`;
}
