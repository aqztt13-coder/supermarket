import type { MigrationDefinition } from '../types';

export const migration005CashCustomersExpensesAccounting: MigrationDefinition = {
  version: 5,
  name: '005_cash_customers_expenses_accounting',
  sql: `
-- ============================================================================
-- Migration 005: Cash Register Reconciliation & Reopen Controls,
-- Customers & Receipts, Expense Categories & Attachments, Operational Accounting
-- ============================================================================

-- 1. Extend cash_sessions with cashier snapshot, closing notes, and authorized reopen tracking
ALTER TABLE cash_sessions ADD COLUMN cashier_name_snapshot TEXT;
ALTER TABLE cash_sessions ADD COLUMN closing_notes TEXT;
ALTER TABLE cash_sessions ADD COLUMN reopened_at TEXT;
ALTER TABLE cash_sessions ADD COLUMN reopened_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cash_sessions ADD COLUMN reopen_reason TEXT;
ALTER TABLE cash_sessions ADD COLUMN reopen_count INTEGER NOT NULL DEFAULT 0 CHECK (reopen_count >= 0);

CREATE INDEX IF NOT EXISTS idx_cash_sessions_opened_by
  ON cash_sessions(opened_by);
CREATE INDEX IF NOT EXISTS idx_cash_sessions_closed_at
  ON cash_sessions(closed_at);

-- 2. Extend cash_movements with human-readable reference number and actor snapshot
ALTER TABLE cash_movements ADD COLUMN reference_number TEXT;
ALTER TABLE cash_movements ADD COLUMN actor_name_snapshot TEXT;

CREATE INDEX IF NOT EXISTS idx_cash_movements_type
  ON cash_movements(movement_type);
CREATE INDEX IF NOT EXISTS idx_cash_movements_created_at
  ON cash_movements(created_at);

-- 3. Extend customer_receipts with reference number, reversal status, idempotency & actor snapshot
ALTER TABLE customer_receipts ADD COLUMN reference_number TEXT;
ALTER TABLE customer_receipts ADD COLUMN status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed'));
ALTER TABLE customer_receipts ADD COLUMN idempotency_key TEXT;
ALTER TABLE customer_receipts ADD COLUMN actor_name_snapshot TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_receipts_idempotency_unique
  ON customer_receipts(idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_customer_receipts_date
  ON customer_receipts(receipt_date);
CREATE INDEX IF NOT EXISTS idx_customer_receipts_method
  ON customer_receipts(payment_method, status);

-- 4. Expense Categories (default system categories + custom user categories)
CREATE TABLE IF NOT EXISTS expense_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE,
  name_ar TEXT NOT NULL UNIQUE,
  description_ar TEXT,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_by INTEGER,
  updated_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 5. Extend expenses with category FK, description, reference, local attachment metadata & void tracking
ALTER TABLE expenses ADD COLUMN category_id INTEGER REFERENCES expense_categories(id) ON DELETE SET NULL;
ALTER TABLE expenses ADD COLUMN description_ar TEXT;
ALTER TABLE expenses ADD COLUMN reference_number TEXT;
ALTER TABLE expenses ADD COLUMN attachment_filename TEXT;
ALTER TABLE expenses ADD COLUMN attachment_original_name TEXT;
ALTER TABLE expenses ADD COLUMN attachment_mime_type TEXT;
ALTER TABLE expenses ADD COLUMN status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'void'));
ALTER TABLE expenses ADD COLUMN voided_at TEXT;
ALTER TABLE expenses ADD COLUMN voided_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE expenses ADD COLUMN void_reason_ar TEXT;
ALTER TABLE expenses ADD COLUMN actor_name_snapshot TEXT;

CREATE INDEX IF NOT EXISTS idx_expenses_category_id
  ON expenses(category_id);
CREATE INDEX IF NOT EXISTS idx_expenses_status
  ON expenses(status);
CREATE INDEX IF NOT EXISTS idx_expenses_payment_method
  ON expenses(payment_method);
`,
};
