import type { MigrationDefinition } from '../types';

export const migration003SuppliersPurchases: MigrationDefinition = {
  version: 3,
  name: '003_suppliers_purchases_extensions',
  sql: `
-- ============================================================================
-- 1. Extend suppliers with secondary phone, company info, tax number & archive
-- ============================================================================
ALTER TABLE suppliers ADD COLUMN secondary_phone TEXT;
ALTER TABLE suppliers ADD COLUMN company_name TEXT;
ALTER TABLE suppliers ADD COLUMN tax_number TEXT;
ALTER TABLE suppliers ADD COLUMN archived_at TEXT;

CREATE INDEX IF NOT EXISTS idx_suppliers_is_active ON suppliers(is_active);
CREATE INDEX IF NOT EXISTS idx_suppliers_phone ON suppliers(phone);

-- ============================================================================
-- 2. Extend purchase_invoices with payment status, discounts, tax rate,
--    additional purchase costs, confirmation/cancellation audit & duplicate guard
-- ============================================================================
ALTER TABLE purchase_invoices ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partially_paid', 'paid'));
ALTER TABLE purchase_invoices ADD COLUMN line_discount_total_iqd INTEGER NOT NULL DEFAULT 0 CHECK (line_discount_total_iqd >= 0);
ALTER TABLE purchase_invoices ADD COLUMN tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0 AND tax_rate_bps <= 5000);
ALTER TABLE purchase_invoices ADD COLUMN additional_costs_iqd INTEGER NOT NULL DEFAULT 0 CHECK (additional_costs_iqd >= 0);
ALTER TABLE purchase_invoices ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'credit' CHECK (payment_method IN ('cash', 'transfer', 'card', 'credit'));
ALTER TABLE purchase_invoices ADD COLUMN confirmed_at TEXT;
ALTER TABLE purchase_invoices ADD COLUMN confirmed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE purchase_invoices ADD COLUMN cancelled_at TEXT;
ALTER TABLE purchase_invoices ADD COLUMN cancelled_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE purchase_invoices ADD COLUMN cancellation_reason_ar TEXT;

CREATE INDEX IF NOT EXISTS idx_purchase_invoices_status ON purchase_invoices(status, payment_status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_invoices_supplier_ref_unique
  ON purchase_invoices(supplier_id, supplier_invoice_number)
  WHERE supplier_invoice_number IS NOT NULL AND trim(supplier_invoice_number) != '' AND status != 'void';

-- ============================================================================
-- 3. Extend purchase_items with unit conversion, base qty, returned qty,
--    effective landed base cost & created batch reference
-- ============================================================================
ALTER TABLE purchase_items ADD COLUMN unit_id INTEGER REFERENCES units(id) ON DELETE RESTRICT;
ALTER TABLE purchase_items ADD COLUMN conversion_factor REAL NOT NULL DEFAULT 1.0 CHECK (conversion_factor > 0);
ALTER TABLE purchase_items ADD COLUMN base_quantity REAL NOT NULL DEFAULT 0 CHECK (base_quantity >= 0);
ALTER TABLE purchase_items ADD COLUMN returned_base_qty REAL NOT NULL DEFAULT 0 CHECK (returned_base_qty >= 0);
ALTER TABLE purchase_items ADD COLUMN effective_unit_cost_iqd INTEGER NOT NULL DEFAULT 0 CHECK (effective_unit_cost_iqd >= 0);
ALTER TABLE purchase_items ADD COLUMN batch_id INTEGER REFERENCES product_batches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_purchase_items_invoice_id ON purchase_items(purchase_invoice_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_product_id ON purchase_items(product_id);

-- ============================================================================
-- 4. Extend supplier_payments with reference number, status & duplicate guard
-- ============================================================================
ALTER TABLE supplier_payments ADD COLUMN reference_number TEXT;
ALTER TABLE supplier_payments ADD COLUMN status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed'));
ALTER TABLE supplier_payments ADD COLUMN idempotency_key TEXT;
ALTER TABLE supplier_payments ADD COLUMN reversed_at TEXT;
ALTER TABLE supplier_payments ADD COLUMN reversed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_supplier_payments_invoice_id ON supplier_payments(purchase_invoice_id);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_date ON supplier_payments(payment_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_supplier_payments_idempotency
  ON supplier_payments(idempotency_key)
  WHERE idempotency_key IS NOT NULL AND trim(idempotency_key) != '';

-- ============================================================================
-- 5. Purchase Returns & Purchase Return Items
-- ============================================================================
CREATE TABLE IF NOT EXISTS purchase_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  return_number TEXT NOT NULL UNIQUE,
  purchase_invoice_id INTEGER NOT NULL,
  supplier_id INTEGER NOT NULL,
  return_date TEXT NOT NULL,
  settlement_type TEXT NOT NULL DEFAULT 'credit_balance' CHECK (settlement_type IN ('credit_balance', 'cash_refund', 'transfer_refund')),
  total_iqd INTEGER NOT NULL CHECK (total_iqd > 0),
  reason_ar TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'void')),
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (purchase_invoice_id) REFERENCES purchase_invoices(id) ON DELETE RESTRICT,
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_purchase_returns_invoice_id ON purchase_returns(purchase_invoice_id);
CREATE INDEX IF NOT EXISTS idx_purchase_returns_supplier_id ON purchase_returns(supplier_id);
CREATE INDEX IF NOT EXISTS idx_purchase_returns_date ON purchase_returns(return_date);

CREATE TABLE IF NOT EXISTS purchase_return_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_return_id INTEGER NOT NULL,
  purchase_item_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  batch_id INTEGER,
  unit_id INTEGER,
  conversion_factor REAL NOT NULL DEFAULT 1.0 CHECK (conversion_factor > 0),
  entered_quantity REAL NOT NULL CHECK (entered_quantity > 0),
  base_quantity REAL NOT NULL CHECK (base_quantity > 0),
  unit_cost_iqd INTEGER NOT NULL CHECK (unit_cost_iqd >= 0),
  line_total_iqd INTEGER NOT NULL CHECK (line_total_iqd >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (purchase_return_id) REFERENCES purchase_returns(id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_item_id) REFERENCES purchase_items(id) ON DELETE RESTRICT,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
  FOREIGN KEY (batch_id) REFERENCES product_batches(id) ON DELETE SET NULL,
  FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_purchase_return_items_return_id ON purchase_return_items(purchase_return_id);
CREATE INDEX IF NOT EXISTS idx_purchase_return_items_purchase_item_id ON purchase_return_items(purchase_item_id);

-- ============================================================================
-- 6. Supplier Ledger Entries (Traceable Accounts Payable sub-ledger)
--    credit_iqd increases payable owed to supplier; debit_iqd reduces payable.
-- ============================================================================
CREATE TABLE IF NOT EXISTS supplier_ledger_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL,
  entry_date TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (
    entry_type IN (
      'opening',
      'purchase_invoice',
      'purchase_cancellation',
      'purchase_return',
      'supplier_payment',
      'payment_reversal'
    )
  ),
  reference_number TEXT,
  reference_type TEXT,
  reference_id INTEGER,
  debit_iqd INTEGER NOT NULL DEFAULT 0 CHECK (debit_iqd >= 0),
  credit_iqd INTEGER NOT NULL DEFAULT 0 CHECK (credit_iqd >= 0),
  balance_after_iqd INTEGER NOT NULL,
  description_ar TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_supplier_ledger_supplier_date ON supplier_ledger_entries(supplier_id, entry_date, id);
`,
};
