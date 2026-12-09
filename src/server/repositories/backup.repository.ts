import fs from 'node:fs';
import type {
  BackupRecord,
  BackupStatus,
  BackupTriggerType,
} from '../../shared/types/settingsBackup';
import type { DatabaseAdapter } from '../database/types';

interface BackupRow {
  id: number;
  filename: string;
  file_path: string;
  trigger_type: string;
  size_bytes: number;
  sha256: string;
  schema_version: number;
  status: string;
  verified_at: string | null;
  notes_ar: string | null;
  created_by: number | null;
  created_by_name: string;
  created_at: string;
}

export class BackupRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  public createRecord(input: {
    filename: string;
    filePath: string;
    triggerType: BackupTriggerType;
    sizeBytes: number;
    sha256: string;
    schemaVersion: number;
    status: BackupStatus;
    verifiedAt: string | null;
    notesAr: string | null;
    createdBy: number | null;
    createdByName: string;
  }): BackupRecord {
    const now = new Date().toISOString();
    const res = this.db.run(
      `INSERT INTO backup_records (
         filename, file_path, trigger_type, size_bytes, sha256, schema_version,
         status, verified_at, notes_ar, created_by, created_by_name, created_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        input.filename,
        input.filePath,
        input.triggerType,
        input.sizeBytes,
        input.sha256,
        input.schemaVersion,
        input.status,
        input.verifiedAt,
        input.notesAr,
        input.createdBy,
        input.createdByName,
        now,
      ]
    );
    return this.findById(Number(res.lastInsertRowid))!;
  }

  public findById(id: number): BackupRecord | null {
    const row = this.db.get<BackupRow>(
      `SELECT id, filename, file_path, trigger_type, size_bytes, sha256, schema_version,
              status, verified_at, notes_ar, created_by, created_by_name, created_at
       FROM backup_records
       WHERE id = ?
       LIMIT 1;`,
      [id]
    );
    return row ? this.mapRow(row) : null;
  }

  public listAll(limit = 100): BackupRecord[] {
    const rows = this.db.all<BackupRow>(
      `SELECT id, filename, file_path, trigger_type, size_bytes, sha256, schema_version,
              status, verified_at, notes_ar, created_by, created_by_name, created_at
       FROM backup_records
       ORDER BY created_at DESC, id DESC
       LIMIT ?;`,
      [limit]
    );
    return rows.map((row) => this.mapRow(row));
  }

  public updateStatus(id: number, status: BackupStatus, verifiedAt: string | null): BackupRecord | null {
    this.db.run(
      `UPDATE backup_records
       SET status = ?,
           verified_at = COALESCE(?, verified_at)
       WHERE id = ?;`,
      [status, verifiedAt, id]
    );
    return this.findById(id);
  }

  public deleteRecord(id: number): void {
    this.db.run('DELETE FROM backup_records WHERE id = ?;', [id]);
  }

  public listExcessScheduled(keepCount: number): BackupRecord[] {
    const rows = this.db.all<BackupRow>(
      `SELECT id, filename, file_path, trigger_type, size_bytes, sha256, schema_version,
              status, verified_at, notes_ar, created_by, created_by_name, created_at
       FROM backup_records
       WHERE trigger_type = 'scheduled'
       ORDER BY created_at DESC, id DESC
       LIMIT -1 OFFSET ?;`,
      [keepCount]
    );
    return rows.map((row) => this.mapRow(row));
  }

  private mapRow(row: BackupRow): BackupRecord {
    const exists = fs.existsSync(row.file_path);
    const derivedStatus: BackupStatus =
      !exists && row.status !== 'corrupted' ? 'missing' : (row.status as BackupStatus);
    return {
      id: Number(row.id),
      filename: row.filename,
      filePath: row.file_path,
      triggerType: row.trigger_type as BackupTriggerType,
      sizeBytes: Number(row.size_bytes),
      sha256: row.sha256,
      schemaVersion: Number(row.schema_version),
      status: derivedStatus,
      verifiedAt: row.verified_at,
      notesAr: row.notes_ar,
      createdBy: row.created_by !== null ? Number(row.created_by) : null,
      createdByName: row.created_by_name,
      createdAt: row.created_at,
      fileExists: exists,
    };
  }
}
