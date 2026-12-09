import type { MigrationDefinition } from '../types';

export const migration004PosSalesReturns: MigrationDefinition = {
  version: 4,
  name: '004_pos_sales_returns_extensions',
  sql: `
-- ============================================================================
-- Migration 004: POS, Sales Invoices, Split Payments, Returns & Customer Ledger
-- Extends existing tables cleanly without dropping foreign-key parents.
-- ============================================================================

-- 1. Extend sales_invoices for held/draft carts, payment statuses, split-payment settlement,
--    tax rate snapshots, COGS tracking, idempotency protection, and controlled cancellations.
ALTER TABLE sales_invoices ADD COLUMN is_held INTEGER NOT NULL DEFAULT 0 CHECK (is_held IN (0, 1));
ALTER TABLE sales_invoices ADD COLUMN hold_label TEXT;
ALTER TABLE sales_invoices ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partially_paid', 'paid'));
ALTER TABLE sales_invoices ADD COLUMN line_discount_total_iqd INTEGER NOT NULL DEFAULT 0 CHECK (line_discount_total_iqd >= 0);
ALTER TABLE sales_invoices ADD COLUMN tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0 AND tax_rate_bps <= 10000);
ALTER TABLE sales_invoices ADD COLUMN tendered_iqd INTEGER NOT NULL DEFAULT 0 CHECK (tendered_iqd >= 0);
ALTER TABLE sales_invoices ADD COLUMN change_iqd INTEGER NOT NULL DEFAULT 0 CHECK (change_iqd >= 0);
ALTER TABLE sales_invoices ADD COLUMN total_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_iqd >= 0);
ALTER TABLE sales_invoices ADD COLUMN cashier_name_snapshot TEXT;
ALTER TABLE sales_invoices ADD COLUMN customer_name_snapshot TEXT;
ALTER TABLE sales_invoices ADD COLUMN idempotency_key TEXT;
ALTER TABLE sales_invoices ADD COLUMN completed_at TEXT;
ALTER TABLE sales_invoices ADD COLUMN cancelled_at TEXT;
ALTER TABLE sales_invoices ADD COLUMN cancelled_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE sales_invoices ADD COLUMN cancellation_reason_ar TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_invoices_idempotency_unique
  ON sales_invoices(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sales_invoices_status_held
  ON sales_invoices(status, is_held);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_payment_status
  ON sales_invoices(payment_status);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_created_by
  ON sales_invoices(created_by);

-- 2. Extend sales_items with immutable historical snapshots, unit conversion,
--    return tracking, exact FEFO COGS, and deterministic batch allocation JSON.
ALTER TABLE sales_items ADD COLUMN product_name_snapshot TEXT;
ALTER TABLE sales_items ADD COLUMN product_sku_snapshot TEXT;
ALTER TABLE sales_items ADD COLUMN barcode_snapshot TEXT;
ALTER TABLE sales_items ADD COLUMN unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL;
ALTER TABLE sales_items ADD COLUMN unit_symbol_snapshot TEXT;
ALTER TABLE sales_items ADD COLUMN conversion_factor REAL NOT NULL DEFAULT 1.0 CHECK (conversion_factor > 0);
ALTER TABLE sales_items ADD COLUMN base_quantity REAL NOT NULL DEFAULT 0 CHECK (base_quantity >= 0);
ALTER TABLE sales_items ADD COLUMN returned_base_qty REAL NOT NULL DEFAULT 0 CHECK (returned_base_qty >= 0);
ALTER TABLE sales_items ADD COLUMN total_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_iqd >= 0);
ALTER TABLE sales_items ADD COLUMN allocations_json TEXT;

-- 3. Extend sales_payments with reversal status and notes
ALTER TABLE sales_payments ADD COLUMN status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed'));
ALTER TABLE sales_payments ADD COLUMN notes TEXT;

CREATE INDEX IF NOT EXISTS idx_sales_payments_method_status
  ON sales_payments(payment_method, status);

-- 4. Extend sales_returns with refund method, status, cost tracking, and notes
ALTER TABLE sales_returns ADD COLUMN refund_method TEXT NOT NULL DEFAULT 'cash' CHECK (refund_method IN ('cash', 'card', 'wallet', 'customer_credit'));
ALTER TABLE sales_returns ADD COLUMN status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'void'));
ALTER TABLE sales_returns ADD COLUMN total_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_iqd >= 0);
ALTER TABLE sales_returns ADD COLUMN notes TEXT;

CREATE INDEX IF NOT EXISTS idx_sales_returns_date
  ON sales_returns(return_date);

-- 5. Extend sales_return_items with unit snapshot, COGS preservation, and resalable/damaged condition
ALTER TABLE sales_return_items ADD COLUMN unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL;
ALTER TABLE sales_return_items ADD COLUMN unit_symbol_snapshot TEXT;
ALTER TABLE sales_return_items ADD COLUMN conversion_factor REAL NOT NULL DEFAULT 1.0 CHECK (conversion_factor > 0);
ALTER TABLE sales_return_items ADD COLUMN base_quantity REAL NOT NULL DEFAULT 0 CHECK (base_quantity >= 0);
ALTER TABLE sales_return_items ADD COLUMN unit_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_iqd >= 0);
ALTER TABLE sales_return_items ADD COLUMN total_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_iqd >= 0);
ALTER TABLE sales_return_items ADD COLUMN item_condition TEXT NOT NULL DEFAULT 'resalable' CHECK (item_condition IN ('resalable', 'damaged'));
ALTER TABLE sales_return_items ADD COLUMN product_name_snapshot TEXT;
ALTER TABLE sales_return_items ADD COLUMN barcode_snapshot TEXT;

-- 6. Customer Ledger Entries (immutable credit / receivable statement trail)
CREATE TABLE IF NOT EXISTS customer_ledger_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  entry_date TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('opening', 'credit_sale', 'sale_void_reversal', 'return_credit', 'receipt', 'adjustment')),
  reference_type TEXT,
  reference_id INTEGER,
  reference_number TEXT,
  debit_iqd INTEGER NOT NULL DEFAULT 0 CHECK (debit_iqd >= 0),
  credit_iqd INTEGER NOT NULL DEFAULT 0 CHECK (credit_iqd >= 0),
  balance_after_iqd INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_customer_ledger_customer_id
  ON customer_ledger_entries(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_ledger_date
  ON customer_ledger_entries(entry_date);

-- 7. Case-insensitive index for rapid POS barcode lookups
CREATE INDEX IF NOT EXISTS idx_product_barcodes_lower
  ON product_barcodes(LOWER(barcode));
`,
};
