export type SqlParam = string | number | bigint | null | Uint8Array;

export interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface IntegrityCheckResult {
  ok: boolean;
  messages: string[];
  foreignKeyViolations: number;
  foreignKeysEnabled: boolean;
  journalMode: string;
}

export interface MigrationDefinition {
  version: number;
  name: string;
  sql: string;
}

/**
 * Database abstraction layer isolating business repositories from the concrete SQLite driver.
 * Supports Node built-in SQLite, Electron better-sqlite3, and in-memory preview/test adapters.
 */
export interface DatabaseAdapter {
  readonly driverName: string;
  readonly isInMemory: boolean;
  readonly filePath: string;
  exec(sql: string): void;
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | undefined;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[];
  run(sql: string, params?: SqlParam[]): RunResult;
  transaction<T>(fn: () => T): T;
  checkIntegrity(): IntegrityCheckResult;
  backupToFile(destFilePath: string): void;
  reopen(filePath?: string): void;
  close(): void;
}
