import type { MigrationDefinition } from '../types';

export const migration010RepairCashierSalesIndex: MigrationDefinition = {
  version: 10,
  name: '010_repair_cashier_sales_index',
  sql: `
-- Repair the cashier/date index for databases that may already have recorded
-- migration 009 before the source column typo was corrected.
DROP INDEX IF EXISTS idx_sales_invoices_cashier_date;

CREATE INDEX IF NOT EXISTS idx_sales_invoices_cashier_date
  ON sales_invoices(created_by, invoice_date DESC);
`,
};
