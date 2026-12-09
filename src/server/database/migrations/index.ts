import crypto from 'node:crypto';
import type { DatabaseAdapter, MigrationDefinition } from '../types';
import { migration001InitialSchema } from './001_initial_schema';
import { migration002ProductsInventory } from './002_products_inventory_extensions';
import { migration003SuppliersPurchases } from './003_suppliers_purchases_extensions';
import { migration004PosSalesReturns } from './004_pos_sales_returns_extensions';
import { migration005CashCustomersExpensesAccounting } from './005_cash_customers_expenses_accounting';
import { migration006RbacSecurityAudit } from './006_rbac_security_audit_enhancements';
import { migration007SettingsBackupPortability } from './007_settings_backup_portability';
import { migration008PrintingHardware } from './008_printing_hardware';
import { migration009PerformanceAndIntegrityIndexes } from './009_performance_and_integrity_indexes';
import { migration010RepairCashierSalesIndex } from './010_repair_cashier_sales_index';

export const ALL_MIGRATIONS: MigrationDefinition[] = [
  migration001InitialSchema,
  migration002ProductsInventory,
  migration003SuppliersPurchases,
  migration004PosSalesReturns,
  migration005CashCustomersExpensesAccounting,
  migration006RbacSecurityAudit,
  migration007SettingsBackupPortability,
  migration008PrintingHardware,
  migration009PerformanceAndIntegrityIndexes,
  migration010RepairCashierSalesIndex,
];

function computeChecksum(sql: string): string {
  return crypto.createHash('sha256').update(sql).digest('hex').slice(0, 16);
}

function ensureMigrationsTable(db: DatabaseAdapter): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
}

export function getMigrationPlan(db: DatabaseAdapter): {
  currentVersion: number;
  targetVersion: number;
  pending: MigrationDefinition[];
} {
  ensureMigrationsTable(db);
  const appliedRows = db.all<{ version: number; checksum: string }>(
    'SELECT version, checksum FROM schema_migrations ORDER BY version ASC;'
  );
  const appliedSet = new Set(appliedRows.map((row) => Number(row.version)));
  const currentVersion =
    appliedRows.length > 0 ? Math.max(...appliedRows.map((r) => Number(r.version))) : 0;
  const targetVersion =
    ALL_MIGRATIONS.length > 0 ? ALL_MIGRATIONS[ALL_MIGRATIONS.length - 1].version : 0;
  const pending = ALL_MIGRATIONS.filter((m) => !appliedSet.has(m.version));
  return { currentVersion, targetVersion, pending };
}

export function runMigrations(db: DatabaseAdapter): { currentVersion: number; appliedCount: number } {
  ensureMigrationsTable(db);

  const appliedRows = db.all<{ version: number; checksum: string }>(
    'SELECT version, checksum FROM schema_migrations ORDER BY version ASC;'
  );
  const appliedMap = new Map(appliedRows.map((row) => [Number(row.version), row.checksum]));

  let appliedCount = 0;

  for (const migration of ALL_MIGRATIONS) {
    const checksum = computeChecksum(migration.sql);
    const existingChecksum = appliedMap.get(migration.version);
    if (existingChecksum) {
      continue;
    }

    db.transaction(() => {
      db.exec(migration.sql);
      db.run(
        'INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?);',
        [migration.version, migration.name, checksum]
      );
    });

    appliedCount += 1;
  }

  const latest = db.get<{ version: number }>(
    'SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations;'
  );

  return {
    currentVersion: Number(latest?.version ?? 0),
    appliedCount,
  };
}
