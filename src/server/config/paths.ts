import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface DataPaths {
  dataDir: string;
  databaseFile: string;
  backupsDir: string;
  tempDir: string;
  mediaProductsDir: string;
  mediaExpensesDir: string;
  mediaStoreDir: string;
  windowsProductionTemplate: string;
}

export const WINDOWS_PRODUCTION_DATA_TEMPLATE = '%LOCALAPPDATA%/MarketPro/data/';

/**
 * Resolves the local offline data directory outside the application installation directory.
 * On Windows desktop installs, defaults to %LOCALAPPDATA%/MarketPro/data/.
 */
export function resolveDataPaths(): DataPaths {
  const explicitDir = process.env.MARKET_PRO_DATA_DIR?.trim();
  let dataDir: string;

  if (explicitDir) {
    dataDir = path.resolve(explicitDir);
  } else if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    dataDir = path.resolve(localAppData, 'MarketPro', 'data');
  } else {
    dataDir = path.resolve(process.cwd(), 'data');
  }

  const backupsDir = path.resolve(dataDir, 'backups');
  const tempDir = path.resolve(dataDir, 'temp');
  const mediaProductsDir = path.resolve(dataDir, 'media', 'products');
  const mediaExpensesDir = path.resolve(dataDir, 'media', 'expenses');
  const mediaStoreDir = path.resolve(dataDir, 'media', 'store');
  const databaseFile = path.resolve(dataDir, 'market_pro.sqlite');

  return {
    dataDir,
    databaseFile,
    backupsDir,
    tempDir,
    mediaProductsDir,
    mediaExpensesDir,
    mediaStoreDir,
    windowsProductionTemplate: WINDOWS_PRODUCTION_DATA_TEMPLATE,
  };
}

export function ensureDataDirectories(paths: DataPaths): void {
  fs.mkdirSync(paths.dataDir, { recursive: true });
  fs.mkdirSync(paths.backupsDir, { recursive: true });
  fs.mkdirSync(paths.tempDir, { recursive: true });
  fs.mkdirSync(paths.mediaProductsDir, { recursive: true });
  fs.mkdirSync(paths.mediaExpensesDir, { recursive: true });
  fs.mkdirSync(paths.mediaStoreDir, { recursive: true });
}

/**
 * Verifies a target file path stays strictly confined inside baseDir to prevent path traversal.
 */
export function assertConfinedPath(baseDir: string, targetRelativePath: string): string {
  const normalizedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(normalizedBase, targetRelativePath);
  if (
    resolvedTarget !== normalizedBase &&
    !resolvedTarget.startsWith(normalizedBase + path.sep)
  ) {
    throw new Error('مسار الملف خارج مجلد البيانات المسموح به');
  }
  return resolvedTarget;
}
