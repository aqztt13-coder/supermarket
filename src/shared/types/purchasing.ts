export type PurchasePaymentMethod = 'cash' | 'transfer' | 'card' | 'credit';
export type SupplierPaymentMethod = 'cash' | 'transfer' | 'card';
export type PurchaseLifecycleStatus = 'draft' | 'posted' | 'void';
export type PurchasePaymentStatus = 'unpaid' | 'partially_paid' | 'paid';
export type PurchaseDisplayStatus =
  | 'draft'
  | 'confirmed'
  | 'partially_paid'
  | 'paid'
  | 'cancelled';

export type PurchaseReturnSettlementType = 'credit_balance' | 'cash_refund' | 'transfer_refund';

export type SupplierLedgerEntryType =
  | 'opening'
  | 'purchase_invoice'
  | 'purchase_cancellation'
  | 'purchase_return'
  | 'supplier_payment'
  | 'payment_reversal';

export interface SupplierListItem {
  id: number;
  code: string;
  nameAr: string;
  companyName: string | null;
  contactPerson: string | null;
  phone: string | null;
  secondaryPhone: string | null;
  address: string | null;
  taxNumber: string | null;
  notes: string | null;
  openingBalanceIqd: number;
  currentBalanceIqd: number;
  totalPurchasesIqd: number;
  totalReturnsIqd: number;
  totalPaymentsIqd: number;
  invoicesCount: number;
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierLedgerEntryRecord {
  id: number;
  supplierId: number;
  entryDate: string;
  entryType: SupplierLedgerEntryType;
  entryTypeLabelAr: string;
  referenceNumber: string | null;
  referenceType: string | null;
  referenceId: number | null;
  debitIqd: number;
  creditIqd: number;
  balanceAfterIqd: number;
  descriptionAr: string;
  actorName: string;
  createdAt: string;
}

export interface SupplierPaymentRecord {
  id: number;
  paymentNumber: string;
  supplierId: number;
  supplierNameAr: string;
  supplierCode: string;
  purchaseInvoiceId: number | null;
  purchaseInvoiceNumber: string | null;
  amountIqd: number;
  paymentDate: string;
  paymentMethod: SupplierPaymentMethod;
  paymentMethodLabelAr: string;
  referenceNumber: string | null;
  notes: string | null;
  status: 'posted' | 'reversed';
  actorName: string;
  createdAt: string;
}

export interface PurchaseInvoiceListItem {
  id: number;
  invoiceNumber: string;
  supplierInvoiceNumber: string | null;
  supplierId: number;
  supplierNameAr: string;
  supplierCode: string;
  invoiceDate: string;
  lifecycleStatus: PurchaseLifecycleStatus;
  paymentStatus: PurchasePaymentStatus;
  displayStatus: PurchaseDisplayStatus;
  displayStatusLabelAr: string;
  itemsCount: number;
  subtotalIqd: number;
  lineDiscountTotalIqd: number;
  discountIqd: number;
  taxRateBps: number;
  taxIqd: number;
  additionalCostsIqd: number;
  totalIqd: number;
  paidIqd: number;
  returnedTotalIqd: number;
  balanceDueIqd: number;
  paymentMethod: PurchasePaymentMethod;
  paymentMethodLabelAr: string;
  notes: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancellationReasonAr: string | null;
  actorName: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseInvoiceItemRecord {
  id: number;
  purchaseInvoiceId: number;
  productId: number;
  productSku: string;
  productNameAr: string;
  unitId: number;
  unitNameAr: string;
  unitSymbolAr: string;
  baseUnitSymbolAr: string;
  conversionFactor: number;
  quantity: number;
  baseQuantity: number;
  returnedBaseQty: number;
  returnableBaseQty: number;
  unitCostIqd: number;
  effectiveUnitCostIqd: number;
  discountIqd: number;
  taxIqd: number;
  lineTotalIqd: number;
  batchId: number | null;
  batchNumber: string | null;
  expiryDate: string | null;
}

export interface PurchaseReturnItemRecord {
  id: number;
  purchaseReturnId: number;
  purchaseItemId: number;
  productId: number;
  productSku: string;
  productNameAr: string;
  batchId: number | null;
  batchNumber: string | null;
  unitId: number | null;
  unitSymbolAr: string;
  baseUnitSymbolAr: string;
  conversionFactor: number;
  enteredQuantity: number;
  baseQuantity: number;
  unitCostIqd: number;
  lineTotalIqd: number;
}

export interface PurchaseReturnRecord {
  id: number;
  returnNumber: string;
  purchaseInvoiceId: number;
  purchaseInvoiceNumber: string;
  supplierId: number;
  supplierNameAr: string;
  returnDate: string;
  settlementType: PurchaseReturnSettlementType;
  settlementLabelAr: string;
  totalIqd: number;
  reasonAr: string;
  notes: string | null;
  status: 'posted' | 'void';
  actorName: string;
  createdAt: string;
  items: PurchaseReturnItemRecord[];
}

export interface PurchaseInvoiceDetailRecord extends PurchaseInvoiceListItem {
  supplierPhone: string | null;
  supplierAddress: string | null;
  supplierCompanyName: string | null;
  items: PurchaseInvoiceItemRecord[];
  payments: SupplierPaymentRecord[];
  returns: PurchaseReturnRecord[];
}

export interface SupplierDetailRecord extends SupplierListItem {
  recentInvoices: PurchaseInvoiceListItem[];
  recentPayments: SupplierPaymentRecord[];
  recentReturns: PurchaseReturnRecord[];
  ledger: SupplierLedgerEntryRecord[];
}

export interface SupplierStatementResponse {
  supplier: SupplierListItem;
  fromDate: string | null;
  toDate: string | null;
  openingBalancePeriodIqd: number;
  totalCreditIqd: number;
  totalDebitIqd: number;
  closingBalanceIqd: number;
  entries: SupplierLedgerEntryRecord[];
}

export interface PurchaseSummaryReport {
  fromDate: string | null;
  toDate: string | null;
  confirmedInvoicesCount: number;
  draftInvoicesCount: number;
  cancelledInvoicesCount: number;
  totalPurchasedIqd: number;
  totalPaidIqd: number;
  totalOutstandingInvoicesIqd: number;
  totalSupplierBalanceIqd: number;
  totalReturnsIqd: number;
  totalPaymentsRecordedIqd: number;
  bySupplier: Array<{
    supplierId: number;
    supplierCode: string;
    supplierNameAr: string;
    invoicesCount: number;
    totalPurchasesIqd: number;
    totalReturnsIqd: number;
    totalPaymentsIqd: number;
    currentBalanceIqd: number;
  }>;
  byDate: Array<{
    dateIso: string;
    invoicesCount: number;
    totalIqd: number;
    paidIqd: number;
  }>;
}

export interface ProductPurchasePriceHistoryItem {
  purchaseItemId: number;
  purchaseInvoiceId: number;
  invoiceNumber: string;
  invoiceDate: string;
  supplierId: number;
  supplierNameAr: string;
  productId: number;
  productSku: string;
  productNameAr: string;
  unitSymbolAr: string;
  baseUnitSymbolAr: string;
  quantity: number;
  baseQuantity: number;
  unitCostIqd: number;
  effectiveUnitCostIqd: number;
  lineTotalIqd: number;
  batchNumber: string | null;
  expiryDate: string | null;
}

export const PURCHASE_PAYMENT_METHOD_LABELS_AR: Record<PurchasePaymentMethod, string> = {
  cash: 'نقدي',
  transfer: 'تحويل مصرفي',
  card: 'بطاقة دفع',
  credit: 'آجل (على الحساب)',
};

export const SUPPLIER_PAYMENT_METHOD_LABELS_AR: Record<SupplierPaymentMethod, string> = {
  cash: 'نقدي',
  transfer: 'تحويل مصرفي',
  card: 'بطاقة دفع',
};

export const PURCHASE_DISPLAY_STATUS_LABELS_AR: Record<PurchaseDisplayStatus, string> = {
  draft: 'مسودة',
  confirmed: 'مؤكدة (غير مدفوعة)',
  partially_paid: 'مدفوعة جزئياً',
  paid: 'مدفوعة بالكامل',
  cancelled: 'ملغاة / معكوسة',
};

export const PURCHASE_RETURN_SETTLEMENT_LABELS_AR: Record<PurchaseReturnSettlementType, string> = {
  credit_balance: 'خصم من رصيد المورد (رصيد دائن)',
  cash_refund: 'استرداد نقدي من المورد',
  transfer_refund: 'استرداد بتحويل مصرفي',
};

export const SUPPLIER_LEDGER_ENTRY_LABELS_AR: Record<SupplierLedgerEntryType, string> = {
  opening: 'رصيد افتتاحي',
  purchase_invoice: 'فاتورة مشتريات',
  purchase_cancellation: 'إلغاء وعكس فاتورة مشتريات',
  purchase_return: 'مرتجع مشتريات',
  supplier_payment: 'سند دفع لمورد',
  payment_reversal: 'عكس دفعة مورد',
};
