import type { MigrationDefinition } from '../types';

export const migration007SettingsBackupPortability: MigrationDefinition = {
  version: 7,
  name: '007_settings_backup_portability',
  sql: `
-- ============================================================================
-- 1. Extended Store Profile, Operational Policies, Receipt & Backup Settings
-- ============================================================================
ALTER TABLE store_settings ADD COLUMN email TEXT;
ALTER TABLE store_settings ADD COLUMN logo_filename TEXT;
ALTER TABLE store_settings ADD COLUMN date_format TEXT NOT NULL DEFAULT 'DD/MM/YYYY';
ALTER TABLE store_settings ADD COLUMN time_format TEXT NOT NULL DEFAULT '12h';
ALTER TABLE store_settings ADD COLUMN negative_stock_policy TEXT NOT NULL DEFAULT 'block';
ALTER TABLE store_settings ADD COLUMN expiry_warning_days INTEGER NOT NULL DEFAULT 30;
ALTER TABLE store_settings ADD COLUMN expiry_critical_days INTEGER NOT NULL DEFAULT 7;
ALTER TABLE store_settings ADD COLUMN max_discount_percent REAL NOT NULL DEFAULT 25;
ALTER TABLE store_settings ADD COLUMN require_discount_permission INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_settings ADD COLUMN enabled_payment_methods_json TEXT NOT NULL DEFAULT '["cash","card","wallet","credit"]';
ALTER TABLE store_settings ADD COLUMN default_payment_method TEXT NOT NULL DEFAULT 'cash';
ALTER TABLE store_settings ADD COLUMN receipt_paper_width TEXT NOT NULL DEFAULT '80mm';
ALTER TABLE store_settings ADD COLUMN receipt_show_logo INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_settings ADD COLUMN receipt_show_barcode INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_settings ADD COLUMN receipt_show_cashier INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_settings ADD COLUMN receipt_auto_print INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_settings ADD COLUMN cash_require_open_shift INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_settings ADD COLUMN cash_default_opening_float_iqd INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_settings ADD COLUMN cash_variance_alert_threshold_iqd INTEGER NOT NULL DEFAULT 5000;
ALTER TABLE store_settings ADD COLUMN default_theme TEXT NOT NULL DEFAULT 'light';
ALTER TABLE store_settings ADD COLUMN backup_custom_dir TEXT;
ALTER TABLE store_settings ADD COLUMN auto_backup_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE store_settings ADD COLUMN auto_backup_interval_minutes INTEGER NOT NULL DEFAULT 360;
ALTER TABLE store_settings ADD COLUMN auto_backup_retention_count INTEGER NOT NULL DEFAULT 15;
ALTER TABLE store_settings ADD COLUMN last_auto_backup_at TEXT;

-- ============================================================================
-- 2. Local Offline Backup History & Integrity Metadata
-- ============================================================================
CREATE TABLE IF NOT EXISTS backup_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  file_path TEXT NOT NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('manual', 'scheduled', 'pre_restore')),
  size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  sha256 TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 7,
  status TEXT NOT NULL DEFAULT 'verified' CHECK (status IN ('created', 'verified', 'corrupted', 'missing')),
  verified_at TEXT,
  notes_ar TEXT,
  created_by INTEGER,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_backup_records_created_at ON backup_records(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_backup_records_trigger_type ON backup_records(trigger_type);

-- ============================================================================
-- 3. Data Import Audit History (Excel / CSV)
-- ============================================================================
CREATE TABLE IF NOT EXISTS data_import_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('categories', 'products', 'suppliers', 'customers', 'opening_inventory')),
  source_filename TEXT NOT NULL,
  file_format TEXT NOT NULL CHECK (file_format IN ('xlsx', 'csv')),
  duplicate_mode TEXT NOT NULL CHECK (duplicate_mode IN ('skip', 'update')),
  total_rows INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_data_import_logs_created_at ON data_import_logs(created_at DESC);
`,
};
