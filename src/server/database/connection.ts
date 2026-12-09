import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { assertConfinedPath, ensureDataDirectories, resolveDataPaths, type DataPaths } from '../config/paths';
import { BetterSqlite3Driver } from './drivers/better-sqlite3.driver';
import { NodeSqliteDriver } from './drivers/node-sqlite.driver';
import { PreviewSqliteDriver } from './drivers/preview.driver';
import { getMigrationPlan, runMigrations } from './migrations';
import { seedSystemDefaults } from './seed';
import type { DatabaseAdapter } from './types';

export interface DatabaseContext {
  adapter: DatabaseAdapter;
  paths: DataPaths;
  schemaVersion: number;
  preMigrationBackupPath?: string | null;
}

let singletonContext: DatabaseContext | null = null;

function createVerifiedPreMigrationBackup(
  adapter: DatabaseAdapter,
  paths: DataPaths,
  fromVersion: number,
  toVersion: number
): string {
  fs.mkdirSync(paths.backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `pre_migration_v${fromVersion}_to_v${toVersion}_${stamp}.sqlite`;
  const targetPath = assertConfinedPath(paths.backupsDir, filename);

  // Flush WAL frames and create a consistent SQLite snapshot using VACUUM INTO
  try {
    adapter.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Proceed cleanly even if journal mode is non-WAL
  }

  const escapedPath = targetPath.replace(/'/g, "''");
  adapter.exec(`VACUUM INTO '${escapedPath}';`);

  // Independently verify the snapshot passes integrity_check & foreign_key_check before proceeding
  const verifyDb = new DatabaseSync(targetPath, { readOnly: true });
  try {
    const integrityRow = verifyDb.prepare('PRAGMA integrity_check;').get() as
      | { integrity_check?: string }
      | undefined;
    const fkViolations = verifyDb.prepare('PRAGMA foreign_key_check;').all() as unknown[];
    if (integrityRow?.integrity_check !== 'ok' || fkViolations.length > 0) {
      throw new Error(
        `فشل التحقق من سلامة النسخة الاحتياطية قبل التحديث (integrity=${String(integrityRow?.integrity_check)}, fk=${fkViolations.length})`
      );
    }
  } finally {
    verifyDb.close();
  }

  return targetPath;
}

export function createDatabaseAdapter(options?: {
  driver?: string;
  filePath?: string;
}): { adapter: DatabaseAdapter; paths: DataPaths } {
  const paths = resolveDataPaths();
  const requestedDriver = (
    options?.driver ||
    process.env.MARKET_PRO_DB_DRIVER ||
    'node-sqlite'
  ).toLowerCase();

  if (requestedDriver === 'preview-memory') {
    return { adapter: new PreviewSqliteDriver(), paths };
  }

  const targetFile = options?.filePath || paths.databaseFile;
  if (targetFile !== ':memory:') {
    ensureDataDirectories(paths);
  }

  if (requestedDriver === 'better-sqlite3') {
    try {
      return { adapter: new BetterSqlite3Driver(targetFile), paths };
    } catch {
      // Fallback cleanly to Node built-in SQLite if native Electron binary is not installed in dev preview
      return { adapter: new NodeSqliteDriver(targetFile, 'node-sqlite-fallback'), paths };
    }
  }

  return { adapter: new NodeSqliteDriver(targetFile, 'node-sqlite'), paths };
}

export function initializeDatabase(options?: {
  driver?: string;
  filePath?: string;
}): DatabaseContext {
  const { adapter, paths } = createDatabaseAdapter(options);
  const plan = getMigrationPlan(adapter);
  let preMigrationBackupPath: string | null = null;

  // Update safety: whenever upgrading an existing on-disk database to a newer schema version,
  // create and independently verify a backup BEFORE applying migrations.
  const isOnDisk = adapter.filePath !== ':memory:' && fs.existsSync(adapter.filePath);
  if (isOnDisk && plan.currentVersion > 0 && plan.pending.length > 0) {
    preMigrationBackupPath = createVerifiedPreMigrationBackup(
      adapter,
      paths,
      plan.currentVersion,
      plan.targetVersion
    );
  }

  let currentVersion: number;
  try {
    const result = runMigrations(adapter);
    currentVersion = result.currentVersion;
  } catch (err) {
    const backupNotice = preMigrationBackupPath
      ? ` تم الاحتفاظ بنسخة احتياطية سليمة قبل التحديث في: ${path.basename(preMigrationBackupPath)}`
      : '';
    throw new Error(
      `فشل تنفيذ ترحيل قاعدة البيانات دون إتلاف بياناتك.${backupNotice} التفاصيل: ${
        err instanceof Error ? err.message : 'خطأ غير معروف'
      }`
    );
  }

  seedSystemDefaults(adapter);
  const integrity = adapter.checkIntegrity();

  if (!integrity.ok) {
    throw new Error(`فشل فحص سلامة قاعدة البيانات: ${integrity.messages.join(' | ')}`);
  }

  return {
    adapter,
    paths,
    schemaVersion: currentVersion,
    preMigrationBackupPath,
  };
}

export function getDatabaseContext(): DatabaseContext {
  if (!singletonContext) {
    singletonContext = initializeDatabase();
  }
  return singletonContext;
}

export function closeDatabase(): void {
  if (singletonContext) {
    singletonContext.adapter.close();
    singletonContext = null;
  }
}
