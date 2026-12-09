export type DocumentSequenceResetPolicy = 'never' | 'yearly' | 'monthly';

export interface DocumentSequenceRecord {
  id: number;
  docType: string;
  labelAr: string;
  prefix: string;
  currentNumber: number;
  paddingLength: number;
  resetPolicy: DocumentSequenceResetPolicy;
  nextPreview: string;
  updatedAt: string;
}

export interface StorageProtectionInfo {
  dataDir: string;
  databaseFile: string;
  defaultBackupsDir: string;
  activeBackupsDir: string;
  mediaStoreDir: string;
  windowsProductionTemplate: string;
  databaseSizeBytes: number;
  schemaVersion: number;
  driverName: string;
  journalMode: string;
  foreignKeysEnabled: boolean;
  integrityOk: boolean;
}

export type BackupTriggerType = 'manual' | 'scheduled' | 'pre_restore';
export type BackupStatus = 'created' | 'verified' | 'corrupted' | 'missing';

export interface BackupRecord {
  id: number;
  filename: string;
  filePath: string;
  triggerType: BackupTriggerType;
  sizeBytes: number;
  sha256: string;
  schemaVersion: number;
  status: BackupStatus;
  verifiedAt: string | null;
  notesAr: string | null;
  createdBy: number | null;
  createdByName: string;
  createdAt: string;
  fileExists: boolean;
}

export interface BackupInspectionSummary {
  valid: boolean;
  filename: string;
  sizeBytes: number;
  sha256: string;
  integrityOk: boolean;
  integrityMessages: string[];
  foreignKeyViolations: number;
  schemaVersion: number;
  storeName: string | null;
  missingRequiredTables: string[];
  counts: {
    products: number;
    categories: number;
    salesInvoices: number;
    purchaseInvoices: number;
    customers: number;
    suppliers: number;
    users: number;
  };
  errorAr: string | null;
}

export interface BackupOverviewResponse {
  activeBackupsDir: string;
  defaultBackupsDir: string;
  autoBackupEnabled: boolean;
  autoBackupIntervalMinutes: number;
  autoBackupRetentionCount: number;
  lastAutoBackupAt: string | null;
  backups: BackupRecord[];
  storageInfo: StorageProtectionInfo;
}

export interface RestoreBackupResult {
  ok: boolean;
  restoredFromFilename: string;
  safetyBackup: BackupRecord;
  postRestoreIntegrityOk: boolean;
  schemaVersion: number;
  storeName: string;
  restoredAt: string;
}

// ============================================================================
// Data Portability (Import / Export)
// ============================================================================
export type ImportEntityType =
  | 'categories'
  | 'products'
  | 'suppliers'
  | 'customers'
  | 'opening_inventory';

export type ExportEntityType =
  | 'products'
  | 'inventory'
  | 'sales'
  | 'purchases'
  | 'customers'
  | 'suppliers'
  | 'expenses'
  | 'reports';

export type PortabilityFileFormat = 'xlsx' | 'csv';
export type ImportDuplicateMode = 'skip' | 'update';

export interface ImportFieldSpec {
  key: string;
  labelAr: string;
  required: boolean;
  exampleAr: string;
  aliases: string[];
}

export interface ParsedImportFileResponse {
  entityType: ImportEntityType;
  filename: string;
  fileFormat: PortabilityFileFormat;
  headers: string[];
  totalRows: number;
  sampleRows: Array<Record<string, string>>;
  suggestedMapping: Record<string, string>;
  fields: ImportFieldSpec[];
}

export interface ImportRowValidationItem {
  rowNumber: number;
  status: 'valid' | 'duplicate' | 'error';
  actionAr: string;
  duplicateReasonAr: string | null;
  errorsAr: string[];
  summaryAr: string;
  mappedValues: Record<string, string>;
}

export interface ImportPreviewResponse {
  entityType: ImportEntityType;
  duplicateMode: ImportDuplicateMode;
  totalRows: number;
  validCount: number;
  duplicateCount: number;
  errorCount: number;
  rows: ImportRowValidationItem[];
}

export interface ImportCommitResponse {
  entityType: ImportEntityType;
  sourceFilename: string;
  fileFormat: PortabilityFileFormat;
  duplicateMode: ImportDuplicateMode;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  errorReport: Array<{
    rowNumber: number;
    summaryAr: string;
    errorsAr: string[];
  }>;
}

export interface DataImportLogRecord {
  id: number;
  entityType: ImportEntityType;
  sourceFilename: string;
  fileFormat: PortabilityFileFormat;
  duplicateMode: ImportDuplicateMode;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  createdByName: string;
  createdAt: string;
}

export const DOCUMENT_SEQUENCE_LABELS_AR: Record<string, string> = {
  sales_invoice: 'فاتورة مبيعات',
  sales_return: 'مرتجع مبيعات',
  purchase_invoice: 'فاتورة مشتريات',
  purchase_return: 'مرتجع مشتريات',
  supplier_payment: 'سند دفع لمورد',
  customer_receipt: 'سند قبض من عميل',
  cash_session: 'وردية صندوق',
  stock_count: 'جلسة جرد مخزني',
  expense: 'سند مصروف',
  supplier: 'رمز المورد',
  customer: 'رمز العميل',
};

export const IMPORT_ENTITY_LABELS_AR: Record<ImportEntityType, string> = {
  categories: 'التصنيفات',
  products: 'المنتجات والأصناف',
  suppliers: 'الموردون',
  customers: 'العملاء',
  opening_inventory: 'الأرصدة الافتتاحية للمخزون',
};

export const EXPORT_ENTITY_LABELS_AR: Record<ExportEntityType, string> = {
  products: 'المنتجات والأسعار',
  inventory: 'المخزون والدفعات',
  sales: 'فواتير المبيعات',
  purchases: 'فواتير المشتريات',
  customers: 'العملاء والأرصدة',
  suppliers: 'الموردون والأرصدة',
  expenses: 'المصروفات التشغيلية',
  reports: 'ملخص التقارير التنفيذية',
};

export const BACKUP_TRIGGER_LABELS_AR: Record<BackupTriggerType, string> = {
  manual: 'يدوي',
  scheduled: 'تلقائي مجدول',
  pre_restore: 'أمان قبل الاستعادة',
};
