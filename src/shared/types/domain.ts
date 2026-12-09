export type ModuleId =
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'categories'
  | 'inventory'
  | 'purchases'
  | 'suppliers'
  | 'customers'
  | 'sales'
  | 'returns'
  | 'cash_register'
  | 'expenses'
  | 'accounting'
  | 'reports'
  | 'employees'
  | 'printing'
  | 'backup'
  | 'settings';

export type ModuleGroupId =
  | 'core'
  | 'catalog'
  | 'commercial'
  | 'finance'
  | 'administration';

export interface ModuleDefinition {
  id: ModuleId;
  groupId: ModuleGroupId;
  titleAr: string;
  shortTitleAr: string;
  descriptionAr: string;
  phaseStatus: 'active' | 'foundation_ready';
  relatedTables: string[];
  requiredPermission: string;
  requiredAnyPermissions?: string[];
}

export interface ModuleGroupDefinition {
  id: ModuleGroupId;
  labelAr: string;
}

export interface UserProfile {
  id: number;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  roleId: number;
  roleCode: string;
  roleNameAr: string;
  isActive: boolean;
  mustChangePassword?: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  permissions: string[];
}

export type PaymentMethodKey = 'cash' | 'card' | 'wallet' | 'credit';
export type NegativeStockPolicy = 'block' | 'warn_override' | 'allow';
export type ReceiptPaperWidth = '80mm' | '58mm' | 'a4';
export type DateFormatOption = 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'DD-MM-YYYY';
export type TimeFormatOption = '12h' | '24h';

export interface StoreSettings {
  id: number;
  storeName: string;
  legalName: string | null;
  commercialRegister: string | null;
  taxNumber: string | null;
  phone: string | null;
  secondaryPhone: string | null;
  email: string | null;
  logoFilename: string | null;
  logoUrl: string | null;
  address: string | null;
  city: string | null;
  currencyCode: string;
  currencySymbolAr: string;
  currencySmallestUnitFactor: number;
  timezone: string;
  calendarType: 'gregorian';
  dateFormat: DateFormatOption;
  timeFormat: TimeFormatOption;
  defaultTaxRateBps: number;
  receiptHeader: string | null;
  receiptFooter: string | null;
  lowStockThresholdDefault: number;
  negativeStockPolicy: NegativeStockPolicy;
  expiryWarningDays: number;
  expiryCriticalDays: number;
  maxDiscountPercent: number;
  requireDiscountPermission: boolean;
  enabledPaymentMethods: PaymentMethodKey[];
  defaultPaymentMethod: PaymentMethodKey;
  receiptPaperWidth: ReceiptPaperWidth;
  receiptShowLogo: boolean;
  receiptShowBarcode: boolean;
  receiptShowCashier: boolean;
  receiptAutoPrint: boolean;
  cashRequireOpenShift: boolean;
  cashDefaultOpeningFloatIqd: number;
  cashVarianceAlertThresholdIqd: number;
  defaultTheme: 'light' | 'dark';
  backupCustomDir: string | null;
  autoBackupEnabled: boolean;
  autoBackupIntervalMinutes: number;
  autoBackupRetentionCount: number;
  lastAutoBackupAt: string | null;
  updatedAt: string;
}

export interface AuthStatusResponse {
  needsInitialSetup: boolean;
  storeName: string;
  databaseReady: boolean;
  driverName: string;
}

export interface AuthSessionResponse {
  token: string;
  expiresAt: string;
  user: UserProfile;
  store: StoreSettings;
  recoveryKey?: string;
}

export interface DashboardMetrics {
  todaySalesTotal: number;
  todaySalesCount: number;
  monthlySalesTotal: number;
  monthlySalesCount: number;
  monthlyGrossProfit: number;
  monthlyOperatingProfit: number;
  monthlyPurchasesTotal: number;
  monthlyExpensesTotal: number;
  outstandingCustomerBalances: number;
  outstandingSupplierBalances: number;
  currentInventoryValue: number;
  activeProductsCount: number;
  activeCashBalance: number;
  openCashSessionsCount: number;
  customersCount: number;
  suppliersCount: number;
  lowStockCount: number;
  todayExpensesTotal: number;
  todayPurchasesTotal: number;
}

export interface DailyFlowPoint {
  dateIso: string;
  labelAr: string;
  salesTotal: number;
  purchasesTotal: number;
  expensesTotal: number;
}

export interface AuditLogEntry {
  id: number;
  userId: number | null;
  actorName: string;
  actionCode: string;
  actionLabelAr: string;
  entityType: string;
  entityId: string | null;
  summaryAr: string;
  createdAt: string;
}

export interface TableCountEntry {
  tableName: string;
  labelAr: string;
  rowCount: number;
}

export interface SystemHealthSummary {
  driverName: string;
  schemaVersion: number;
  integrityStatus: 'ok' | 'error';
  foreignKeysEnabled: boolean;
  journalMode: string;
  dataDirectoryDisplay: string;
  totalTablesCount: number;
  rolesCount: number;
  unitsCount: number;
  sequencesCount: number;
  auditLogsCount: number;
  tableCounts: TableCountEntry[];
}

export interface DashboardSummaryResponse {
  metrics: DashboardMetrics;
  weeklyFlow: DailyFlowPoint[];
  recentAuditLogs: AuditLogEntry[];
  systemHealth: SystemHealthSummary;
}

export interface NotificationItem {
  id: string;
  severity: 'info' | 'warning' | 'success';
  titleAr: string;
  messageAr: string;
  targetModule?: ModuleId;
  createdAt: string;
}

export interface SearchResultItem {
  id: string;
  category: 'module' | 'product' | 'customer' | 'supplier' | 'invoice';
  categoryLabelAr: string;
  titleAr: string;
  subtitleAr: string;
  targetModule: ModuleId;
}

export interface ApiErrorPayload {
  error: string;
  code?: string;
  details?: Record<string, string>;
}
