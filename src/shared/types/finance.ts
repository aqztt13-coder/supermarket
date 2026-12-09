export type CashSessionStatus = 'open' | 'closed';

export type CashReconciliationStatus = 'balanced' | 'surplus' | 'shortage' | 'open';

export type CashMovementType =
  | 'in'
  | 'out'
  | 'sale'
  | 'refund'
  | 'expense'
  | 'supplier_payment'
  | 'customer_receipt';

export const CASH_MOVEMENT_TYPE_LABELS_AR: Record<CashMovementType, string> = {
  sale: 'مبيعات نقدية',
  customer_receipt: 'مقبوضات عملاء نقدية',
  in: 'إيداع نقدي إضافي',
  refund: 'مرتجع / استرداد نقدي',
  expense: 'مصروف نقدي',
  out: 'سحب نقدي',
  supplier_payment: 'دفعة مورد نقدية',
};

export const CASH_RECONCILIATION_LABELS_AR: Record<CashReconciliationStatus, string> = {
  open: 'وردية مفتوحة',
  balanced: 'مطابق تماماً',
  surplus: 'زيادة في الصندوق',
  shortage: 'عجز في الصندوق',
};

export type CustomerReceiptMethod = 'cash' | 'card' | 'wallet' | 'transfer';

export const CUSTOMER_RECEIPT_METHOD_LABELS_AR: Record<CustomerReceiptMethod, string> = {
  cash: 'نقدي',
  card: 'بطاقة مصرفية',
  wallet: 'دفع إلكتروني',
  transfer: 'تحويل مصرفي',
};

export type CustomerLedgerEntryType =
  | 'opening'
  | 'credit_sale'
  | 'sale_void_reversal'
  | 'return_credit'
  | 'receipt'
  | 'adjustment';

export const CUSTOMER_LEDGER_TYPE_LABELS_AR: Record<CustomerLedgerEntryType, string> = {
  opening: 'رصيد افتتاحي',
  credit_sale: 'فاتورة مبيعات آجلة',
  sale_void_reversal: 'عكس إلغاء فاتورة',
  return_credit: 'مرتجع مبيعات على الحساب',
  receipt: 'سند قبض من عميل',
  adjustment: 'تسوية رصيد',
};

export type ExpensePaymentMethod = 'cash' | 'transfer' | 'card';

export const EXPENSE_PAYMENT_METHOD_LABELS_AR: Record<ExpensePaymentMethod, string> = {
  cash: 'نقدي من الصندوق',
  transfer: 'تحويل مصرفي',
  card: 'بطاقة مصرفية',
};

export interface CashSessionTotalsBreakdown {
  openingBalanceIqd: number;
  cashSalesIqd: number;
  cashReceiptsIqd: number;
  cashDepositsIqd: number;
  cashRefundsIqd: number;
  cashExpensesIqd: number;
  cashWithdrawalsIqd: number;
  cashSupplierPaymentsIqd: number;
  totalInflowsIqd: number;
  totalOutflowsIqd: number;
  expectedClosingIqd: number;
  actualClosingIqd: number | null;
  varianceIqd: number | null;
  reconciliationStatus: CashReconciliationStatus;
  reconciliationLabelAr: string;
}

export interface CashMovementRecord {
  id: number;
  cashSessionId: number;
  sessionNumber: string;
  movementType: CashMovementType;
  movementTypeLabelAr: string;
  direction: 'in' | 'out';
  amountIqd: number;
  referenceType: string | null;
  referenceId: number | null;
  referenceNumber: string | null;
  notes: string | null;
  actorNameAr: string;
  createdAt: string;
}

export interface CashSessionSummary {
  id: number;
  sessionNumber: string;
  status: CashSessionStatus;
  statusLabelAr: string;
  openedBy: number;
  openedByNameAr: string;
  closedBy: number | null;
  closedByNameAr: string | null;
  reopenedBy: number | null;
  reopenedByNameAr: string | null;
  openedAt: string;
  closedAt: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
  reopenCount: number;
  notes: string | null;
  closingNotes: string | null;
  movementsCount: number;
  breakdown: CashSessionTotalsBreakdown;
}

export interface CashSessionDetail extends CashSessionSummary {
  movements: CashMovementRecord[];
  nonCashSalesSummary: {
    cardIqd: number;
    walletIqd: number;
    transferIqd: number;
    creditIqd: number;
    totalNonCashIqd: number;
  };
  canWithdraw: boolean;
  canReopen: boolean;
}

export interface CashRegisterOverviewResponse {
  activeSession: CashSessionDetail | null;
  recentSessions: CashSessionSummary[];
  canWithdraw: boolean;
  canReopen: boolean;
}

export interface CustomerListRecord {
  id: number;
  code: string;
  nameAr: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  creditLimitIqd: number;
  openingBalanceIqd: number;
  currentBalanceIqd: number;
  totalSalesIqd: number;
  totalPaymentsIqd: number;
  outstandingInvoicesCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface CustomerOutstandingInvoiceItem {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  totalIqd: number;
  paidIqd: number;
  balanceDueIqd: number;
  paymentStatus: 'unpaid' | 'partially_paid' | 'paid';
}

export interface CustomerReceiptRecord {
  id: number;
  receiptNumber: string;
  customerId: number;
  customerCode: string;
  customerNameAr: string;
  salesInvoiceId: number | null;
  salesInvoiceNumber: string | null;
  cashSessionId: number | null;
  amountIqd: number;
  receiptDate: string;
  paymentMethod: CustomerReceiptMethod;
  paymentMethodLabelAr: string;
  referenceNumber: string | null;
  notes: string | null;
  status: 'posted' | 'reversed';
  actorNameAr: string;
  customerBalanceAfterIqd: number | null;
  createdAt: string;
}

export interface CustomerLedgerEntryRecord {
  id: number;
  customerId: number;
  entryDate: string;
  entryType: CustomerLedgerEntryType;
  entryTypeLabelAr: string;
  referenceType: string | null;
  referenceId: number | null;
  referenceNumber: string | null;
  debitIqd: number;
  creditIqd: number;
  balanceAfterIqd: number;
  notes: string | null;
  actorNameAr: string;
  createdAt: string;
}

export interface CustomerDetailRecord extends CustomerListRecord {
  outstandingInvoices: CustomerOutstandingInvoiceItem[];
  recentSales: Array<{
    id: number;
    invoiceNumber: string;
    invoiceDate: string;
    totalIqd: number;
    paidIqd: number;
    balanceDueIqd: number;
    status: string;
    paymentStatus: string;
  }>;
  recentReceipts: CustomerReceiptRecord[];
  ledger: CustomerLedgerEntryRecord[];
}

export interface CustomerStatementResponse {
  customer: CustomerListRecord;
  fromDate: string | null;
  toDate: string | null;
  openingBalanceInRangeIqd: number;
  totalDebitIqd: number;
  totalCreditIqd: number;
  closingBalanceInRangeIqd: number;
  entries: CustomerLedgerEntryRecord[];
}

export interface ExpenseCategoryRecord {
  id: number;
  code: string | null;
  nameAr: string;
  descriptionAr: string | null;
  isSystem: boolean;
  isActive: boolean;
  expensesCount: number;
  totalAmountIqd: number;
}

export interface ExpenseRecord {
  id: number;
  expenseNumber: string;
  categoryId: number | null;
  categoryNameAr: string;
  descriptionAr: string;
  amountIqd: number;
  expenseDate: string;
  cashSessionId: number | null;
  cashSessionNumber: string | null;
  paymentMethod: ExpensePaymentMethod;
  paymentMethodLabelAr: string;
  referenceNumber: string | null;
  notes: string | null;
  attachmentUrl: string | null;
  attachmentOriginalName: string | null;
  attachmentMimeType: string | null;
  status: 'posted' | 'void';
  voidReasonAr: string | null;
  actorNameAr: string;
  createdAt: string;
}

export interface OperationalAccountingReport {
  fromDate: string;
  toDate: string;
  profitAndLoss: {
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
    completedInvoicesCount: number;
    returnsCount: number;
    expensesCount: number;
  };
  inventoryPurchasesSeparation: {
    postedPurchasesTotalIqd: number;
    purchaseReturnsTotalIqd: number;
    netInventoryPurchasesIqd: number;
    supplierPaymentsTotalIqd: number;
    supplierCashPaymentsIqd: number;
    supplierNonCashPaymentsIqd: number;
    currentInventoryValuationIqd: number;
  };
  cashFlowSummary: {
    physicalCashInflowsIqd: number;
    physicalCashOutflowsIqd: number;
    netPhysicalCashFlowIqd: number;
    bankAndElectronicInflowsIqd: number;
    bankAndElectronicOutflowsIqd: number;
    netBankAndElectronicFlowIqd: number;
    totalNetCashAndBankFlowIqd: number;
    openCashDrawersExpectedIqd: number;
    openCashSessionsCount: number;
  };
  balancesSummary: {
    totalCustomerReceivablesIqd: number;
    customersWithBalanceCount: number;
    totalSupplierPayablesIqd: number;
    suppliersWithBalanceCount: number;
    netReceivablesMinusPayablesIqd: number;
  };
  paymentMethodSummary: Array<{
    method: string;
    labelAr: string;
    channel: 'cash' | 'bank_electronic' | 'credit';
    salesInflowIqd: number;
    customerReceiptsInflowIqd: number;
    refundsOutflowIqd: number;
    expensesOutflowIqd: number;
    supplierPaymentsOutflowIqd: number;
    netFlowIqd: number;
  }>;
  expensesByCategory: Array<{
    categoryId: number | null;
    categoryNameAr: string;
    count: number;
    totalAmountIqd: number;
    sharePercent: number;
  }>;
  dailyCashMovements: Array<{
    date: string;
    cashInIqd: number;
    cashOutIqd: number;
    netCashIqd: number;
    salesRevenueIqd: number;
    operatingExpensesIqd: number;
    grossProfitIqd: number;
    operatingProfitIqd: number;
  }>;
  customerBalances: Array<{
    id: number;
    code: string;
    nameAr: string;
    phone: string | null;
    creditLimitIqd: number;
    currentBalanceIqd: number;
    outstandingInvoicesCount: number;
  }>;
  supplierBalances: Array<{
    id: number;
    code: string;
    nameAr: string;
    phone: string | null;
    currentBalanceIqd: number;
    totalPurchasesIqd: number;
    totalPaymentsIqd: number;
  }>;
  cashRegisterSessions: CashSessionSummary[];
}
