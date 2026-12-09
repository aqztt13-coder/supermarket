import type { MigrationDefinition } from '../types';

export const migration009PerformanceAndIntegrityIndexes: MigrationDefinition = {
  version: 9,
  name: '009_performance_and_integrity_indexes',
  sql: `
-- ============================================================================
-- Migration 009: Production Performance & Query Optimization Indexes
-- Purely additive CREATE INDEX IF NOT EXISTS statements; preserves 100% of data.
-- ============================================================================

-- Fast case-insensitive barcode scan lookup for POS & product validation
CREATE INDEX IF NOT EXISTS idx_product_barcodes_lower_barcode
  ON product_barcodes(LOWER(barcode));

-- Fast product catalog filtering & low-stock dashboard queries
CREATE INDEX IF NOT EXISTS idx_products_active_category_name
  ON products(is_active, category_id, name_ar);

CREATE INDEX IF NOT EXISTS idx_products_stock_alert
  ON products(is_active, track_inventory, current_stock_qty, min_stock_qty);

-- Fast sales analytics, dashboard KPIs, and invoice archive filtering
CREATE INDEX IF NOT EXISTS idx_sales_invoices_status_date
  ON sales_invoices(status, invoice_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_cashier_date
  ON sales_invoices(cashier_id, invoice_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_items_product_invoice
  ON sales_items(product_id, sales_invoice_id);

CREATE INDEX IF NOT EXISTS idx_sales_payments_method_status
  ON sales_payments(payment_method, status);

-- Fast purchase invoice archive & supplier analytics
CREATE INDEX IF NOT EXISTS idx_purchase_invoices_status_date
  ON purchase_invoices(status, invoice_date DESC);

-- Fast inventory movement history & FEFO batch allocation lookups
CREATE INDEX IF NOT EXISTS idx_stock_movements_product_created
  ON stock_movements(product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_batches_product_status_expiry
  ON product_batches(product_id, status, expiry_date);

-- Fast expense reports & operating profit calculations
CREATE INDEX IF NOT EXISTS idx_expenses_status_date
  ON expenses(status, expense_date DESC);

-- Fast customer & supplier ledger statements
CREATE INDEX IF NOT EXISTS idx_customer_ledger_customer_date
  ON customer_ledger_entries(customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_supplier_ledger_supplier_date
  ON supplier_ledger_entries(supplier_id, created_at DESC);

-- Fast audit log filtering by module and recency
CREATE INDEX IF NOT EXISTS idx_audit_logs_module_created
  ON audit_logs(module_code, created_at DESC);
`,
};
