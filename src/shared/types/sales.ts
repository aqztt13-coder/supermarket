export type SaleInvoiceStatus = 'draft' | 'completed' | 'void' | 'returned';
export type SalePaymentStatus = 'unpaid' | 'partially_paid' | 'paid';
export type SalePaymentMethod = 'cash' | 'card' | 'wallet' | 'credit';
export type SaleRefundMethod = 'cash' | 'card' | 'wallet' | 'customer_credit';
export type SaleReturnCondition = 'resalable' | 'damaged';
export type SaleReturnStatus = 'completed' | 'void';

export const SALE_STATUS_LABELS_AR: Record<SaleInvoiceStatus, string> = {
  draft: 'مسودة',
  completed: 'مكتملة',
  void: 'ملغاة / معكوسة',
  returned: 'مرتجعة بالكامل',
};

export const SALE_PAYMENT_STATUS_LABELS_AR: Record<SalePaymentStatus, string> = {
  unpaid: 'غير مدفوعة',
  partially_paid: 'مدفوعة جزئياً',
  paid: 'مدفوعة بالكامل',
};

export const SALE_PAYMENT_METHOD_LABELS_AR: Record<SalePaymentMethod, string> = {
  cash: 'نقدي',
  card: 'بطاقة مصرفية',
  wallet: 'دفع إلكتروني',
  credit: 'حساب العميل (آجل)',
};

export const SALE_REFUND_METHOD_LABELS_AR: Record<SaleRefundMethod, string> = {
  cash: 'استرداد نقدي',
  card: 'استرداد إلى البطاقة',
  wallet: 'استرداد إلكتروني',
  customer_credit: 'إضافة إلى رصيد العميل',
};

export const SALE_RETURN_CONDITION_LABELS_AR: Record<SaleReturnCondition, string> = {
  resalable: 'قابل لإعادة البيع',
  damaged: 'تالف (لا يُعاد للمخزون)',
};

export interface PosUnitOption {
  unitId: number;
  unitNameAr: string;
  unitSymbolAr: string;
  factorToBase: number;
  salePriceIqd: number;
  allowsDecimal: boolean;
  isBase: boolean;
}

export interface PosProductCard {
  id: number;
  sku: string;
  nameAr: string;
  categoryId: number | null;
  categoryNameAr: string | null;
  primaryBarcode: string | null;
  imageUrl: string | null;
  baseUnitId: number;
  baseUnitNameAr: string;
  baseUnitSymbolAr: string;
  isWeighted: boolean;
  allowsDecimal: boolean;
  trackInventory: boolean;
  currentStockQty: number;
  minStockQty: number;
  salePriceIqd: number;
  wholesalePriceIqd: number | null;
  weightedAvgCostIqd: number;
  soldCount: number;
  unitOptions: PosUnitOption[];
}

export interface PosBarcodeLookupResponse {
  found: boolean;
  barcode: string;
  product: PosProductCard | null;
  matchedUnitId: number | null;
  matchedUnitSymbolAr: string | null;
  matchedConversionFactor: number;
  matchedUnitPriceIqd: number;
  messageAr?: string;
}

export interface CustomerSummaryRecord {
  id: number;
  code: string;
  nameAr: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  creditLimitIqd: number;
  openingBalanceIqd: number;
  currentBalanceIqd: number;
  isActive: boolean;
  createdAt: string;
}

export interface PosBootstrapResponse {
  nextInvoicePreview: string;
  defaultTaxRateBps: number;
  canApplyDiscount: boolean;
  canVoidSale: boolean;
  categories: Array<{ id: number; nameAr: string; productsCount: number }>;
  frequentProducts: PosProductCard[];
  products: PosProductCard[];
  customers: CustomerSummaryRecord[];
  heldCount: number;
  draftCount: number;
}

export interface SaleBatchAllocationRecord {
  batchId: number | null;
  batchNumber: string | null;
  baseQty: number;
  unitCostIqd: number;
}

export interface SaleInvoiceItemRecord {
  id: number;
  productId: number;
  productNameAr: string;
  productSku: string;
  barcodeSnapshot: string | null;
  unitId: number | null;
  unitSymbolAr: string;
  conversionFactor: number;
  quantity: number;
  baseQuantity: number;
  returnedBaseQty: number;
  returnableBaseQty: number;
  unitPriceIqd: number;
  unitCostIqd: number;
  totalCostIqd: number;
  discountIqd: number;
  taxIqd: number;
  lineTotalIqd: number;
  isWeighted: boolean;
  allowsDecimal: boolean;
  allocations: SaleBatchAllocationRecord[];
}

export interface SalePaymentRecord {
  id: number;
  paymentMethod: SalePaymentMethod;
  paymentMethodLabelAr: string;
  amountIqd: number;
  referenceNumber: string | null;
  status: 'posted' | 'reversed';
  notes: string | null;
  paidAt: string;
}

export interface SaleInvoiceSummary {
  id: number;
  invoiceNumber: string;
  customerId: number | null;
  customerNameAr: string;
  invoiceDate: string;
  status: SaleInvoiceStatus;
  statusLabelAr: string;
  isHeld: boolean;
  holdLabel: string | null;
  paymentStatus: SalePaymentStatus;
  paymentStatusLabelAr: string;
  subtotalIqd: number;
  lineDiscountTotalIqd: number;
  discountIqd: number;
  taxRateBps: number;
  taxIqd: number;
  totalIqd: number;
  paidIqd: number;
  tenderedIqd: number;
  changeIqd: number;
  balanceDueIqd: number;
  totalCostIqd: number;
  grossProfitIqd: number;
  itemsCount: number;
  paymentMethodsSummaryAr: string;
  cashierId: number | null;
  cashierNameAr: string;
  notes: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancellationReasonAr: string | null;
  createdAt: string;
}

export interface SalesReturnItemRecord {
  id: number;
  salesItemId: number | null;
  productId: number;
  productNameAr: string;
  barcodeSnapshot: string | null;
  unitId: number | null;
  unitSymbolAr: string;
  conversionFactor: number;
  quantity: number;
  baseQuantity: number;
  unitPriceIqd: number;
  unitCostIqd: number;
  totalCostIqd: number;
  lineTotalIqd: number;
  restockFlag: boolean;
  itemCondition: SaleReturnCondition;
  itemConditionLabelAr: string;
}

export interface SalesReturnRecord {
  id: number;
  returnNumber: string;
  salesInvoiceId: number;
  salesInvoiceNumber: string;
  customerId: number | null;
  customerNameAr: string;
  returnDate: string;
  refundMethod: SaleRefundMethod;
  refundMethodLabelAr: string;
  status: SaleReturnStatus;
  refundTotalIqd: number;
  totalCostIqd: number;
  reason: string | null;
  notes: string | null;
  cashierNameAr: string;
  itemsCount: number;
  resalableItemsCount: number;
  damagedItemsCount: number;
  createdAt: string;
  items: SalesReturnItemRecord[];
}

export interface SaleInvoiceDetail extends SaleInvoiceSummary {
  items: SaleInvoiceItemRecord[];
  payments: SalePaymentRecord[];
  returns: SalesReturnRecord[];
  hasReturns: boolean;
  canReturn: boolean;
  canCancel: boolean;
}

export interface SalesReportByDateRow {
  date: string;
  invoicesCount: number;
  grossSalesIqd: number;
  discountsIqd: number;
  returnsIqd: number;
  netSalesIqd: number;
  cogsIqd: number;
  grossProfitIqd: number;
}

export interface SalesReportByCashierRow {
  cashierId: number | null;
  cashierNameAr: string;
  invoicesCount: number;
  grossSalesIqd: number;
  discountsIqd: number;
  returnsIqd: number;
  netSalesIqd: number;
  grossProfitIqd: number;
}

export interface SalesReportByProductRow {
  productId: number;
  productSku: string;
  productNameAr: string;
  categoryNameAr: string;
  unitSymbolAr: string;
  soldBaseQty: number;
  returnedBaseQty: number;
  netBaseQty: number;
  grossRevenueIqd: number;
  discountsIqd: number;
  netRevenueIqd: number;
  cogsIqd: number;
  grossProfitIqd: number;
}

export interface SalesReportByCategoryRow {
  categoryId: number | null;
  categoryNameAr: string;
  itemsSoldCount: number;
  netRevenueIqd: number;
  cogsIqd: number;
  grossProfitIqd: number;
}

export interface SalesReportByPaymentMethodRow {
  paymentMethod: SalePaymentMethod;
  paymentMethodLabelAr: string;
  transactionsCount: number;
  totalAmountIqd: number;
}

export interface SalesAnalyticsReport {
  fromDate: string;
  toDate: string;
  summary: {
    completedInvoicesCount: number;
    voidInvoicesCount: number;
    grossSalesIqd: number;
    lineDiscountsIqd: number;
    invoiceDiscountsIqd: number;
    totalDiscountsIqd: number;
    totalTaxIqd: number;
    returnsCount: number;
    returnsTotalIqd: number;
    resalableReturnValueIqd: number;
    damagedReturnValueIqd: number;
    netSalesIqd: number;
    totalCogsIqd: number;
    netCogsIqd: number;
    grossProfitIqd: number;
    averageBasketIqd: number;
  };
  byDate: SalesReportByDateRow[];
  byCashier: SalesReportByCashierRow[];
  byProduct: SalesReportByProductRow[];
  byCategory: SalesReportByCategoryRow[];
  byPaymentMethod: SalesReportByPaymentMethodRow[];
  cashiers: Array<{ id: number; fullName: string }>;
}
