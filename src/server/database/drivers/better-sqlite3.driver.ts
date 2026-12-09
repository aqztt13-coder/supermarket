import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseAdapter, IntegrityCheckResult, RunResult, SqlParam } from '../types';

interface BetterSqlite3Statement {
  get(...params: SqlParam[]): unknown;
  all(...params: SqlParam[]): unknown[];
  run(...params: SqlParam[]): { changes: number; lastInsertRowid: number | bigint };
}

interface BetterSqlite3Database {
  pragma(source: string, options?: { simple?: boolean }): unknown;
  exec(sql: string): unknown;
  prepare(sql: string): BetterSqlite3Statement;
  transaction<T>(fn: () => T): () => T;
  close(): void;
}

type BetterSqlite3Constructor = new (filename: string) => BetterSqlite3Database;

/**
 * Production desktop adapter targeting better-sqlite3 for packaged Windows Electron builds.
 * Dynamically resolved only when explicitly selected via MARKET_PRO_DB_DRIVER=better-sqlite3.
 */
export class BetterSqlite3Driver implements DatabaseAdapter {
  public readonly driverName = 'better-sqlite3';
  public readonly isInMemory: boolean;
  public filePath: string;
  private readonly BetterSqlite3Ctor: BetterSqlite3Constructor;
  private db: BetterSqlite3Database;
  private isClosed = false;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.isInMemory = filePath === ':memory:';
    const require = createRequire(import.meta.url);
    this.BetterSqlite3Ctor = require('better-sqlite3') as BetterSqlite3Constructor;
    this.db = new this.BetterSqlite3Ctor(filePath);
    this.configurePragmas();
  }

  private configurePragmas(): void {
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    if (!this.isInMemory) {
      this.db.pragma('journal_mode = WAL');
      this.db.pragma('synchronous = NORMAL');
    }
  }

  public exec(sql: string): void {
    this.db.exec(sql);
  }

  public get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | undefined {
    const stmt = this.db.prepare(sql);
    const row = params && params.length > 0 ? stmt.get(...params) : stmt.get();
    return row as T | undefined;
  }

  public all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[] {
    const stmt = this.db.prepare(sql);
    const rows = params && params.length > 0 ? stmt.all(...params) : stmt.all();
    return rows as T[];
  }

  public run(sql: string, params?: SqlParam[]): RunResult {
    const stmt = this.db.prepare(sql);
    const res = params && params.length > 0 ? stmt.run(...params) : stmt.run();
    return {
      changes: Number(res.changes ?? 0),
      lastInsertRowid: res.lastInsertRowid ?? 0,
    };
  }

  public transaction<T>(fn: () => T): T {
    const wrapped = this.db.transaction(fn);
    return wrapped();
  }

  public checkIntegrity(): IntegrityCheckResult {
    const integrityRows = this.all<{ integrity_check: string }>('PRAGMA integrity_check;');
    const messages = integrityRows.map((r) => String(r.integrity_check));
    const fkCheckRows = this.all<Record<string, unknown>>('PRAGMA foreign_key_check;');
    const fkEnabled = Number(this.db.pragma('foreign_keys', { simple: true }) ?? 0) === 1;
    const journalMode = String(this.db.pragma('journal_mode', { simple: true }) ?? 'memory');

    return {
      ok:
        messages.length === 1 &&
        messages[0].toLowerCase() === 'ok' &&
        fkCheckRows.length === 0,
      messages,
      foreignKeyViolations: fkCheckRows.length,
      foreignKeysEnabled: fkEnabled,
      journalMode,
    };
  }

  public backupToFile(destFilePath: string): void {
    const resolvedDest = path.resolve(destFilePath);
    fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
    const tmpPath = `${resolvedDest}.tmp-${process.pid}-${Date.now()}`;

    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }

    try {
      if (!this.isInMemory) {
        this.db.pragma('wal_checkpoint(TRUNCATE)');
      }
      const escapedPath = tmpPath.replace(/'/g, "''");
      this.db.exec(`VACUUM INTO '${escapedPath}';`);
      fs.renameSync(tmpPath, resolvedDest);
    } catch (error) {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // Ignore cleanup error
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
    this.filePath = nextFilePath ?? this.filePath;
    this.db = new this.BetterSqlite3Ctor(this.filePath);
    this.isClosed = false;
    this.configurePragmas();
  }

  public close(): void {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;
    this.db.close();
  }
}
