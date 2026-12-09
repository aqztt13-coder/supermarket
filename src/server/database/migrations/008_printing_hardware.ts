import type { MigrationDefinition } from '../types';

export const migration008PrintingHardware: MigrationDefinition = {
  version: 8,
  name: '008_printing_hardware',
  sql: `
-- ============================================================================
-- Migration 008: Thermal Receipt Printing, Barcode Labels & Hardware Integration
-- ============================================================================

CREATE TABLE IF NOT EXISTS printing_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  receipt_printer_name TEXT,
  label_printer_name TEXT,
  paper_width TEXT NOT NULL DEFAULT '80mm' CHECK (paper_width IN ('58mm', '80mm', 'a4')),
  margin_top_mm REAL NOT NULL DEFAULT 2 CHECK (margin_top_mm >= 0 AND margin_top_mm <= 25),
  margin_bottom_mm REAL NOT NULL DEFAULT 4 CHECK (margin_bottom_mm >= 0 AND margin_bottom_mm <= 25),
  margin_left_mm REAL NOT NULL DEFAULT 2 CHECK (margin_left_mm >= 0 AND margin_left_mm <= 25),
  margin_right_mm REAL NOT NULL DEFAULT 2 CHECK (margin_right_mm >= 0 AND margin_right_mm <= 25),
  font_size TEXT NOT NULL DEFAULT 'normal' CHECK (font_size IN ('small', 'normal', 'large')),
  auto_print_after_sale INTEGER NOT NULL DEFAULT 0 CHECK (auto_print_after_sale IN (0, 1)),
  auto_cut_paper INTEGER NOT NULL DEFAULT 1 CHECK (auto_cut_paper IN (0, 1)),
  cut_mode TEXT NOT NULL DEFAULT 'partial' CHECK (cut_mode IN ('partial', 'full')),
  copies_count INTEGER NOT NULL DEFAULT 1 CHECK (copies_count >= 1 AND copies_count <= 5),
  show_logo INTEGER NOT NULL DEFAULT 1 CHECK (show_logo IN (0, 1)),
  show_store_address INTEGER NOT NULL DEFAULT 1 CHECK (show_store_address IN (0, 1)),
  show_store_phone INTEGER NOT NULL DEFAULT 1 CHECK (show_store_phone IN (0, 1)),
  show_cashier INTEGER NOT NULL DEFAULT 1 CHECK (show_cashier IN (0, 1)),
  show_customer INTEGER NOT NULL DEFAULT 1 CHECK (show_customer IN (0, 1)),
  show_item_discounts INTEGER NOT NULL DEFAULT 1 CHECK (show_item_discounts IN (0, 1)),
  show_tax_breakdown INTEGER NOT NULL DEFAULT 1 CHECK (show_tax_breakdown IN (0, 1)),
  show_invoice_barcode INTEGER NOT NULL DEFAULT 1 CHECK (show_invoice_barcode IN (0, 1)),
  duplicate_badge_text_ar TEXT NOT NULL DEFAULT 'نسخة مكررة — إعادة طباعة',
  cash_drawer_enabled INTEGER NOT NULL DEFAULT 0 CHECK (cash_drawer_enabled IN (0, 1)),
  cash_drawer_trigger TEXT NOT NULL DEFAULT 'on_cash_sale' CHECK (cash_drawer_trigger IN ('on_cash_sale', 'manual_only', 'disabled')),
  cash_drawer_pin INTEGER NOT NULL DEFAULT 2 CHECK (cash_drawer_pin IN (2, 5)),
  cash_drawer_pulse_ms INTEGER NOT NULL DEFAULT 100 CHECK (cash_drawer_pulse_ms >= 20 AND cash_drawer_pulse_ms <= 500),
  scanner_enabled INTEGER NOT NULL DEFAULT 1 CHECK (scanner_enabled IN (0, 1)),
  scanner_suffix TEXT NOT NULL DEFAULT 'Enter' CHECK (scanner_suffix IN ('Enter', 'Tab')),
  scanner_max_interval_ms INTEGER NOT NULL DEFAULT 60 CHECK (scanner_max_interval_ms >= 15 AND scanner_max_interval_ms <= 250),
  label_width_mm REAL NOT NULL DEFAULT 50 CHECK (label_width_mm >= 20 AND label_width_mm <= 120),
  label_height_mm REAL NOT NULL DEFAULT 25 CHECK (label_height_mm >= 12 AND label_height_mm <= 100),
  label_columns INTEGER NOT NULL DEFAULT 2 CHECK (label_columns >= 1 AND label_columns <= 6),
  label_gap_mm REAL NOT NULL DEFAULT 3 CHECK (label_gap_mm >= 0 AND label_gap_mm <= 15),
  label_show_store_name INTEGER NOT NULL DEFAULT 1 CHECK (label_show_store_name IN (0, 1)),
  label_show_product_name INTEGER NOT NULL DEFAULT 1 CHECK (label_show_product_name IN (0, 1)),
  label_show_price INTEGER NOT NULL DEFAULT 1 CHECK (label_show_price IN (0, 1)),
  label_show_barcode_number INTEGER NOT NULL DEFAULT 1 CHECK (label_show_barcode_number IN (0, 1)),
  default_barcode_format TEXT NOT NULL DEFAULT 'EAN13' CHECK (default_barcode_format IN ('EAN13', 'EAN8', 'CODE128')),
  internal_barcode_prefix TEXT NOT NULL DEFAULT '200',
  updated_by INTEGER,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

INSERT OR IGNORE INTO printing_settings (id) VALUES (1);

CREATE TABLE IF NOT EXISTS print_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_type TEXT NOT NULL CHECK (job_type IN ('receipt', 'return_receipt', 'barcode_label', 'test_page', 'cash_drawer')),
  reference_type TEXT,
  reference_id INTEGER,
  reference_number TEXT,
  printer_name TEXT,
  paper_width TEXT,
  copies INTEGER NOT NULL DEFAULT 1 CHECK (copies >= 1 AND copies <= 500),
  is_duplicate INTEGER NOT NULL DEFAULT 0 CHECK (is_duplicate IN (0, 1)),
  copy_sequence INTEGER NOT NULL DEFAULT 1 CHECK (copy_sequence >= 1),
  mode TEXT NOT NULL DEFAULT 'browser_preview' CHECK (mode IN ('electron_silent', 'electron_escpos', 'browser_print', 'browser_preview')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'previewed', 'failed')),
  error_code TEXT,
  error_message_ar TEXT,
  created_by INTEGER,
  created_by_name TEXT NOT NULL DEFAULT 'النظام',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_print_jobs_ref ON print_jobs(reference_type, reference_id);
CREATE INDEX IF NOT EXISTS idx_print_jobs_created_at ON print_jobs(created_at DESC);

CREATE TABLE IF NOT EXISTS hardware_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_type TEXT NOT NULL CHECK (device_type IN ('receipt_printer', 'label_printer', 'barcode_scanner', 'cash_drawer', 'electron_bridge')),
  device_name TEXT,
  severity TEXT NOT NULL DEFAULT 'error' CHECK (severity IN ('info', 'warning', 'error')),
  event_code TEXT NOT NULL,
  message_ar TEXT NOT NULL,
  details_json TEXT,
  related_invoice_number TEXT,
  created_by INTEGER,
  created_by_name TEXT NOT NULL DEFAULT 'النظام',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_hardware_logs_created_at ON hardware_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hardware_logs_severity ON hardware_logs(severity);
`,
};
