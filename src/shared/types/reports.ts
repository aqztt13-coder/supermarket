import type { OperationalAccountingReport } from './finance';

export type ReportDatePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'prev_month'
  | 'this_year'
  | 'custom';

export type SalesGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type ReportTabId = 'sales' | 'inventory' | 'profit' | 'purchases' | 'financial';

export const REPORT_DATE_PRESET_LABELS_AR: Record<ReportDatePreset, string> = {
  today: 'اليوم',
  yesterday: 'أمس',
  this_week: 'هذا الأسبوع',
  this_month: 'هذا الشهر',
  prev_month: 'الشهر السابق',
  this_year: 'هذه السنة',
  custom: 'فترة مخصصة',
};

export const SALES_GRANULARITY_LABELS_AR: Record<SalesGranularity, string> = {
  daily: 'يومي',
  weekly: 'أسبوعي',
  monthly: 'شهري',
  yearly: 'سنوي',
};

export interface ReportFilterParams {
  preset?: ReportDatePreset;
  fromDate?: string;
  toDate?: string;
  granularity?: SalesGranularity;
  productId?: number;
  categoryId?: number;
  supplierId?: number;
  customerId?: number;
  cashierId?: number;
  paymentMethod?: string;
}

export interface ReportFilterOptionsResponse {
  products: Array<{ id: number; nameAr: string; sku: string }>;
  categories: Array<{ id: number; nameAr: string }>;
  suppliers: Array<{ id: number; nameAr: string; code: string }>;
  customers: Array<{ id: number; nameAr: string; code: string }>;
  cashiers: Array<{ id: number; fullName: string; roleNameAr: string }>;
  paymentMethods: Array<{ value: string; labelAr: string }>;
}

export interface SalesAnalyticsBIReport {
  fromDate: string;
  toDate: string;
  granularity: SalesGranularity;
  summary: {
    completedInvoicesCount: number;
    cancelledInvoicesCount: number;
    returnsCount: number;
    grossSalesBeforeDiscountsIqd: number;
    totalDiscountsIqd: number;
    salesTaxIqd: number;
    grossSalesAfterDiscountsIqd: number;
    salesReturnsIqd: number;
    netSalesIqd: number;
    cashReceivedIqd: number;
    nonCashReceivedIqd: number;
    unpaidCreditIqd: number;
    averageInvoiceValueIqd: number;
    itemsSoldQty: number;
    reconciledInvoiceTotalIqd: number;
  };
  timeSeries: Array<{
    periodKey: string;
    labelAr: string;
    invoicesCount: number;
    grossSalesIqd: number;
    discountsIqd: number;
    returnsIqd: number;
    netSalesIqd: number;
  }>;
  byProduct: Array<{
    productId: number;
    sku: string;
    productNameAr: string;
    categoryNameAr: string;
    quantitySold: number;
    returnedQty: number;
    netQty: number;
    grossSalesIqd: number;
    discountsIqd: number;
    returnsIqd: number;
    netSalesIqd: number;
  }>;
  byCategory: Array<{
    categoryId: number | null;
    categoryNameAr: string;
    invoicesCount: number;
    quantitySold: number;
    netSalesIqd: number;
    sharePercent: number;
  }>;
  byCashier: Array<{
    cashierId: number | null;
    cashierNameAr: string;
    invoicesCount: number;
    grossSalesIqd: number;
    discountsIqd: number;
    returnsIqd: number;
    netSalesIqd: number;
    averageInvoiceIqd: number;
  }>;
  byPaymentMethod: Array<{
    method: string;
    labelAr: string;
    transactionsCount: number;
    amountIqd: number;
    isCashReceived: boolean;
    sharePercent: number;
  }>;
}

export interface InventoryAnalyticsBIReport {
  fromDate: string;
  toDate: string;
  summary: {
    totalTrackedProducts: number;
    totalStockUnits: number;
    totalInventoryValuationIqd: number;
    potentialRetailValueIqd: number;
    lowStockCount: number;
    outOfStockCount: number;
    expiredBatchesCount: number;
    expiringSoonBatchesCount: number;
    fastMovingCount: number;
    slowMovingCount: number;
    deadStockCount: number;
  };
  currentStock: Array<{
    productId: number;
    sku: string;
    productNameAr: string;
    categoryNameAr: string;
    unitSymbolAr: string;
    currentStockQty: number;
    minStockQty: number;
    costPriceIqd: number;
    salePriceIqd: number;
    valuationIqd: number;
    soldQtyInRange: number;
    velocityStatus: 'fast' | 'normal' | 'slow' | 'dead';
    velocityLabelAr: string;
    stockStatus: 'ok' | 'low' | 'out';
    stockStatusLabelAr: string;
  }>;
  lowStockProducts: Array<{
    productId: number;
    sku: string;
    productNameAr: string;
    categoryNameAr: string;
    currentStockQty: number;
    minStockQty: number;
    shortageQty: number;
    unitSymbolAr: string;
  }>;
  outOfStockProducts: Array<{
    productId: number;
    sku: string;
    productNameAr: string;
    categoryNameAr: string;
    minStockQty: number;
    unitSymbolAr: string;
  }>;
  expiredBatches: Array<{
    batchId: number;
    productId: number;
    productNameAr: string;
    batchNumber: string;
    expiryDate: string;
    quantityRemaining: number;
    unitCostIqd: number;
    valueAtRiskIqd: number;
  }>;
  expiringSoonBatches: Array<{
    batchId: number;
    productId: number;
    productNameAr: string;
    batchNumber: string;
    expiryDate: string;
    daysRemaining: number;
    quantityRemaining: number;
    unitCostIqd: number;
    valueAtRiskIqd: number;
  }>;
  fastMovingProducts: Array<{
    productId: number;
    sku: string;
    productNameAr: string;
    categoryNameAr: string;
    soldQty: number;
    netSalesIqd: number;
    currentStockQty: number;
  }>;
  slowMovingProducts: Array<{
    productId: number;
    sku: string;
    productNameAr: string;
    categoryNameAr: string;
    soldQty: number;
    currentStockQty: number;
    valuationIqd: number;
  }>;
  deadStockProducts: Array<{
    productId: number;
    sku: string;
    productNameAr: string;
    categoryNameAr: string;
    currentStockQty: number;
    valuationIqd: number;
    lastMovementAt: string | null;
  }>;
  movementHistory: Array<{
    id: number;
    createdAt: string;
    productNameAr: string;
    sku: string;
    movementType: string;
    movementTypeLabelAr: string;
    quantityDelta: number;
    balanceAfter: number;
    unitCostIqd: number;
    referenceNumber: string | null;
    actorNameAr: string;
  }>;
}

export interface ProfitBIReport {
  fromDate: string;
  toDate: string;
  summary: {
    grossSalesBeforeDiscountsIqd: number;
    salesDiscountsIqd: number;
    salesReturnsIqd: number;
    netSalesIqd: number;
    grossHistoricalCogsIqd: number;
    resalableReturnedCogsIqd: number;
    damagedReturnedCogsIqd: number;
    netCostOfGoodsSoldIqd: number;
    grossProfitIqd: number;
    grossMarginPercent: number;
    operatingExpensesIqd: number;
    operatingProfitIqd: number;
    operatingMarginPercent: number;
  };
  byDate: Array<{
    date: string;
    netSalesIqd: number;
    cogsIqd: number;
    grossProfitIqd: number;
    operatingExpensesIqd: number;
    operatingProfitIqd: number;
    grossMarginPercent: number;
  }>;
  byProduct: Array<{
    productId: number;
    sku: string;
    productNameAr: string;
    categoryNameAr: string;
    netQtySold: number;
    netSalesIqd: number;
    historicalCogsIqd: number;
    grossProfitIqd: number;
    marginPercent: number;
  }>;
  byCategory: Array<{
    categoryId: number | null;
    categoryNameAr: string;
    netSalesIqd: number;
    historicalCogsIqd: number;
    grossProfitIqd: number;
    marginPercent: number;
    shareOfProfitPercent: number;
  }>;
}

export interface PurchaseBIReport {
  fromDate: string;
  toDate: string;
  summary: {
    postedInvoicesCount: number;
    cancelledInvoicesCount: number;
    returnsCount: number;
    grossPurchasesSubtotalIqd: number;
    discountsIqd: number;
    taxIqd: number;
    additionalCostsIqd: number;
    totalPurchasesIqd: number;
    purchaseReturnsIqd: number;
    netPurchasesIqd: number;
    supplierPaymentsTotalIqd: number;
    outstandingPurchasesDueIqd: number;
  };
  byDate: Array<{
    date: string;
    invoicesCount: number;
    purchasesTotalIqd: number;
    additionalCostsIqd: number;
    returnsTotalIqd: number;
    netPurchasesIqd: number;
    paymentsTotalIqd: number;
  }>;
  bySupplier: Array<{
    supplierId: number;
    supplierCode: string;
    supplierNameAr: string;
    invoicesCount: number;
    purchasesTotalIqd: number;
    returnsTotalIqd: number;
    netPurchasesIqd: number;
    paymentsInRangeIqd: number;
    currentBalanceIqd: number;
  }>;
  purchaseReturns: Array<{
    id: number;
    returnNumber: string;
    returnDate: string;
    supplierNameAr: string;
    purchaseInvoiceNumber: string;
    totalIqd: number;
    settlementTypeLabelAr: string;
    reason: string | null;
  }>;
  supplierPayments: Array<{
    id: number;
    paymentNumber: string;
    paymentDate: string;
    supplierNameAr: string;
    invoiceNumber: string | null;
    amountIqd: number;
    paymentMethod: string;
    paymentMethodLabelAr: string;
    referenceNumber: string | null;
    actorNameAr: string;
  }>;
}

export interface FinancialBIReport extends OperationalAccountingReport {
  paymentMethodDistribution: Array<{
    method: string;
    labelAr: string;
    inflowIqd: number;
    sharePercent: number;
  }>;
}

export interface ExportableReportDocument {
  reportTitleAr: string;
  reportSubtitleAr?: string;
  storeName: string;
  storePhone?: string | null;
  storeAddress?: string | null;
  fromDate: string;
  toDate: string;
  generatedAtIso: string;
  currencySymbolAr: string;
  filterSummaryAr?: string;
  summaryPairs: Array<{ labelAr: string; valueText: string }>;
  columns: Array<{ key: string; headerAr: string; isNumeric?: boolean }>;
  rows: Array<Record<string, string | number>>;
  totalsRow?: Record<string, string | number>;
}
