import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { DatabaseAdapter, IntegrityCheckResult, RunResult, SqlParam } from '../types';

export class NodeSqliteDriver implements DatabaseAdapter {
  public readonly driverName: string;
  public readonly isInMemory: boolean;
  public filePath: string;
  private db: DatabaseSync;
  private isClosed = false;
  private inTransaction = false;

  constructor(filePath: string, driverLabel = 'node-sqlite') {
    this.driverName = driverLabel;
    this.filePath = filePath;
    this.isInMemory = filePath === ':memory:';
    this.db = new DatabaseSync(filePath);
    this.configurePragmas();
  }

  private configurePragmas(): void {
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    if (!this.isInMemory) {
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA synchronous = NORMAL;');
    }
  }

  private toInputValues(params?: SqlParam[]): SQLInputValue[] {
    if (!params || params.length === 0) {
      return [];
    }
    return params as unknown as SQLInputValue[];
  }

  public exec(sql: string): void {
    this.db.exec(sql);
  }

  public get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | undefined {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...this.toInputValues(params));
    if (row === undefined) {
      return undefined;
    }
    return { ...(row as Record<string, unknown>) } as T;
  }

  public all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[] {
    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...this.toInputValues(params));
    return rows.map((row) => ({ ...(row as Record<string, unknown>) }) as T);
  }

  public run(sql: string, params?: SqlParam[]): RunResult {
    const stmt = this.db.prepare(sql);
    const result = stmt.run(...this.toInputValues(params));
    return {
      changes: Number(result.changes ?? 0),
      lastInsertRowid: result.lastInsertRowid ?? 0,
    };
  }

  public transaction<T>(fn: () => T): T {
    if (this.inTransaction) {
      return fn();
    }
    this.inTransaction = true;
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback errors if connection already reset
      }
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }

  public checkIntegrity(): IntegrityCheckResult {
    const integrityRows = this.all<{ integrity_check: string }>('PRAGMA integrity_check;');
    const messages = integrityRows.map((r) => String(r.integrity_check));
    const fkCheckRows = this.all<Record<string, unknown>>('PRAGMA foreign_key_check;');
    const fkEnabledRow = this.get<{ foreign_keys: number }>('PRAGMA foreign_keys;');
    const journalRow = this.get<{ journal_mode: string }>('PRAGMA journal_mode;');

    const ok =
      messages.length === 1 &&
      messages[0].toLowerCase() === 'ok' &&
      fkCheckRows.length === 0;

    return {
      ok,
      messages,
      foreignKeyViolations: fkCheckRows.length,
      foreignKeysEnabled: Number(fkEnabledRow?.foreign_keys ?? 0) === 1,
      journalMode: String(journalRow?.journal_mode ?? 'memory'),
    };
  }

  /**
   * Produces a 100% consistent standalone SQLite snapshot even under active WAL mode.
   * Flushes WAL frames via checkpoint and executes SQLite's transactional VACUUM INTO
   * to a temporary sibling file before atomically renaming into place.
   */
  public backupToFile(destFilePath: string): void {
    const resolvedDest = path.resolve(destFilePath);
    fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
    const tmpPath = `${resolvedDest}.tmp-${process.pid}-${Date.now()}`;

    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }

    try {
      if (!this.isInMemory) {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      }
      const escapedPath = tmpPath.replace(/'/g, "''");
      this.db.exec(`VACUUM INTO '${escapedPath}';`);
      fs.renameSync(tmpPath, resolvedDest);
    } catch (error) {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // Ignore cleanup failure
        }
      }
      throw error;
    }
  }

  public reopen(nextFilePath?: string): void {
    if (!this.isClosed) {
      try {
        this.db.close();
      } catch {
        // Ignore if already closed
      }
      this.isClosed = true;
    }
    this.inTransaction = false;
    this.filePath = nextFilePath ?? this.filePath;
    this.db = new DatabaseSync(this.filePath);
    this.isClosed = false;
    this.configurePragmas();
  }

  public close(): void {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;
    this.inTransaction = false;
    this.db.close();
  }
}
